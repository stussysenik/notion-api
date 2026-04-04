import { Client } from "@notionhq/client";
import { readFile, stat, mkdir, writeFile } from "node:fs/promises";
import { join, basename } from "node:path";
import { tmpdir } from "node:os";
import { lookup } from "mime-types";
import { MymindCard, ManifestEntry } from "./types.js";
import { withRetry } from "./notion.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * Describes the resolved source of a media asset attached to a card.
 */
export interface MediaSource {
  type: "local" | "data_url" | "remote" | "none";
  path?: string;
  url?: string;
  mimeType?: string;
  sizeBytes?: number;
}

/** Result of an upload operation. */
export interface UploadResult {
  fileUrl: string;
  status: "success" | "skipped" | "failed";
  error?: string;
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Default workspace upload limit (20 MiB) used when the API doesn't expose one. */
const DEFAULT_UPLOAD_LIMIT_BYTES = 20 * 1024 * 1024;

// ---------------------------------------------------------------------------
// resolveMediaSource
// ---------------------------------------------------------------------------

/**
 * Resolve the best available media source for a card.
 *
 * Priority order:
 *  1. Local file via deterministic match on `card.id`
 *  2. Inline data URL (`image_url` starts with `"data:"`)
 *  3. Remote URL (`image_url` starts with `"https://"`)
 *  4. None — no media available
 */
export function resolveMediaSource(
  card: MymindCard,
  localMediaIndex: Map<string, string>,
): MediaSource {
  // 1. Local deterministic match
  const localPath = localMediaIndex.get(card.id);
  if (localPath) {
    const mimeType = lookup(localPath) || undefined;
    return {
      type: "local",
      path: localPath,
      mimeType: mimeType || undefined,
    };
  }

  const imageUrl = card.image_url ?? "";

  // 2. Inline data URL
  if (imageUrl.startsWith("data:")) {
    return {
      type: "data_url",
      url: imageUrl,
      mimeType: extractMimeTypeFromDataUrl(imageUrl) || undefined,
    };
  }

  // 3. Remote URL
  if (imageUrl.startsWith("https://")) {
    return {
      type: "remote",
      url: imageUrl,
      mimeType: undefined,
    };
  }

  // 4. Nothing available
  return { type: "none" };
}

// ---------------------------------------------------------------------------
// getWorkspaceUploadLimit
// ---------------------------------------------------------------------------

/**
 * Attempt to read the workspace file-upload limit via the Notion API.
 *
 * Falls back to 20 MiB when the information isn't available.
 */
export async function getWorkspaceUploadLimit(
  client: Client,
): Promise<number> {
  try {
    const me = await withRetry(() => client.users.me({}));

    // The Notion API may expose workspace limits through the bot user object.
    // Structure varies; attempt a safe nested read.
    const limits = (me as any)?.workspace_limits;
    if (limits) {
      const maxBytes =
        limits.upload_file_size_limit_bytes ??
        limits.uploadFileSizeLimitBytes ??
        limits.max_file_size_bytes ??
        null;

      if (typeof maxBytes === "number" && maxBytes > 0) {
        return maxBytes;
      }
    }

    // Older API versions may surface it at a different path.
    const maxBytesAlt = (me as any)?.max_file_upload_size_bytes;
    if (typeof maxBytesAlt === "number" && maxBytesAlt > 0) {
      return maxBytesAlt;
    }
  } catch {
    // Silently fall back to default — this is best-effort.
  }

  return DEFAULT_UPLOAD_LIMIT_BYTES;
}

// ---------------------------------------------------------------------------
// uploadMedia
// ---------------------------------------------------------------------------

/**
 * Upload (or reference) a media source in the context of a Notion page.
 *
 * - **remote** → reference the external URL directly (no upload).
 * - **local**  → upload the file, respecting `workspaceLimit`.
 * - **data_url** → decode to a temp file, then upload like local.
 * - **none**    → skip.
 *
 * When `dryRun` is true no API calls are made; the function only reports what
 * *would* happen.
 */
export async function uploadMedia(
  client: Client,
  source: MediaSource,
  workspaceLimit: number,
  dryRun: boolean,
  verbose: boolean,
): Promise<UploadResult> {
  // --- none ---------------------------------------------------------------
  if (source.type === "none") {
    if (verbose) {
      console.log("[media] No media to upload.");
    }
    return { fileUrl: "", status: "skipped" };
  }

  // --- remote -------------------------------------------------------------
  if (source.type === "remote") {
    const url = source.url!;
    if (verbose) {
      console.log(`[media] Referencing remote URL: ${url}`);
    }

    if (dryRun) {
      console.log(`[media] (dry-run) Would reference external URL: ${url}`);
      return { fileUrl: url, status: "success" };
    }

    // Remote URLs are referenced, not uploaded. The URL itself becomes the
    // file reference in the Notion block.
    return { fileUrl: url, status: "success" };
  }

  // --- data_url -----------------------------------------------------------
  if (source.type === "data_url") {
    const dataUrl = source.url!;
    if (verbose) {
      console.log(
        `[media] Decoding data URL (${dataUrl.length} chars) to temp file…`,
      );
    }

    if (dryRun) {
      console.log("[media] (dry-run) Would decode data URL and upload temp file.");
      return { fileUrl: "<data-url>", status: "success" };
    }

    try {
      const { filePath, mimeType } = await decodeDataUrl(dataUrl);

      // Build a local-like MediaSource and delegate.
      const localSource: MediaSource = {
        type: "local",
        path: filePath,
        mimeType,
      };
      const result = await uploadLocalFile(
        client,
        localSource,
        workspaceLimit,
        verbose,
      );

      return result;
    } catch (err: any) {
      return {
        fileUrl: "",
        status: "failed",
        error: err?.message ?? String(err),
      };
    }
  }

  // --- local --------------------------------------------------------------
  if (source.type === "local") {
    if (dryRun) {
      console.log(
        `[media] (dry-run) Would upload local file: ${source.path}`,
      );
      return { fileUrl: source.path ?? "<local>", status: "success" };
    }

    return uploadLocalFile(client, source, workspaceLimit, verbose);
  }

  // Should be unreachable
  return { fileUrl: "", status: "skipped", error: "Unknown media source type" };
}

// ---------------------------------------------------------------------------
// decodeDataUrl
// ---------------------------------------------------------------------------

/**
 * Decode a `data:` URL to a temporary file on disk.
 *
 * @returns The file path and detected MIME type.
 */
export async function decodeDataUrl(
  dataUrl: string,
): Promise<{ filePath: string; mimeType: string }> {
  // data:[<mediatype>][;base64],<data>
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) {
    throw new Error("Invalid data URL: no comma separator found.");
  }

  const meta = dataUrl.slice(0, commaIdx); // e.g. "data:image/png;base64"
  const encoded = dataUrl.slice(commaIdx + 1);

  // Extract MIME type from the meta prefix.
  const mimeType = extractMimeTypeFromDataUrl(dataUrl) || "application/octet-stream";

  // Determine extension from MIME type.
  const ext = mimeToExtension(mimeType);

  // Ensure the temp directory exists.
  const tmpDir = join(tmpdir(), "notion-import-media");
  await mkdir(tmpDir, { recursive: true });

  // Write decoded content to a temp file.
  const fileName = `data-url-${Date.now()}.${ext}`;
  const filePath = join(tmpDir, fileName);

  // Data URLs are always base64-encoded in the mymind export context.
  const buffer = Buffer.from(encoded, "base64");
  await writeFile(filePath, buffer);

  return { filePath, mimeType };
}

// ---------------------------------------------------------------------------
// resolveMetadataImages
// ---------------------------------------------------------------------------

/**
 * Extract additional image URLs from a card's metadata object.
 *
 * Some mymind cards store multiple images under `metadata.images` or similar
 * fields. This function inspects known paths and returns a flat array of
 * `{ url, source }` objects describing each discovered image.
 */
export function resolveMetadataImages(
  metadata: Record<string, unknown>,
): Array<{ url: string; source: string }> {
  const results: Array<{ url: string; source: string }> = [];

  if (!metadata || typeof metadata !== "object") {
    return results;
  }

  // 1. metadata.images — may be an array of URL strings or objects with a url property.
  const images = metadata["images"];
  if (Array.isArray(images)) {
    for (let i = 0; i < images.length; i++) {
      const entry = images[i];
      if (typeof entry === "string" && entry.length > 0) {
        results.push({ url: entry, source: "metadata.images[]" });
      } else if (entry && typeof entry === "object") {
        const url = (entry as Record<string, unknown>)["url"];
        if (typeof url === "string" && url.length > 0) {
          results.push({ url, source: "metadata.images[].url" });
        }
      }
    }
  }

  // 2. metadata.image — single string or object.
  const image = metadata["image"];
  if (typeof image === "string" && image.length > 0) {
    results.push({ url: image, source: "metadata.image" });
  } else if (image && typeof image === "object" && !Array.isArray(image)) {
    const url = (image as Record<string, unknown>)["url"];
    if (typeof url === "string" && url.length > 0) {
      results.push({ url, source: "metadata.image.url" });
    }
  }

  // 3. metadata.og_image — Open Graph image.
  const ogImage = metadata["og_image"];
  if (typeof ogImage === "string" && ogImage.length > 0) {
    results.push({ url: ogImage, source: "metadata.og_image" });
  }

  // 4. metadata.favicon or metadata.logo — sometimes used as thumbnails.
  const favicon = metadata["favicon"];
  if (typeof favicon === "string" && favicon.length > 0) {
    results.push({ url: favicon, source: "metadata.favicon" });
  }

  const logo = metadata["logo"];
  if (typeof logo === "string" && logo.length > 0) {
    results.push({ url: logo, source: "metadata.logo" });
  }

  return results;
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Upload a local file to Notion via the file upload API.
 */
async function uploadLocalFile(
  client: Client,
  source: MediaSource,
  workspaceLimit: number,
  verbose: boolean,
): Promise<UploadResult> {
  const filePath = source.path!;
  const effectiveMimeType = source.mimeType || lookup(filePath) || "application/octet-stream";

  // Determine file size.
  let fileSize: number;
  try {
    const fileStat = await stat(filePath);
    fileSize = fileStat.size;
  } catch (err: any) {
    return {
      fileUrl: "",
      status: "failed",
      error: `Cannot stat file ${filePath}: ${err.message}`,
    };
  }

  // Enforce workspace upload limit.
  if (fileSize > workspaceLimit) {
    if (verbose) {
      console.warn(
        `[media] File ${filePath} (${formatBytes(fileSize)}) exceeds workspace limit (${formatBytes(workspaceLimit)}). Skipping.`,
      );
    }
    return {
      fileUrl: "",
      status: "skipped",
      error: `File size ${formatBytes(fileSize)} exceeds workspace upload limit of ${formatBytes(workspaceLimit)}`,
    };
  }

  // Read file content.
  let fileData: Buffer;
  try {
    fileData = await readFile(filePath);
  } catch (err: any) {
    return {
      fileUrl: "",
      status: "failed",
      error: `Cannot read file ${filePath}: ${err.message}`,
    };
  }

  const fileName = basename(filePath);

  try {
    // Use the Notion file upload API.
    // The Notion SDK exposes file uploads via `client.files.upload` (API version
    // 2024-XX-XX and later). For older versions we fall back to creating an
    // external file object.
    const result = await withRetry(async () => {
      // Attempt modern file upload first.
      if (typeof (client as any).files?.upload === "function") {
        const uploadResult = await (client as any).files.upload({
          file: {
            data: fileData,
            name: fileName,
            type: effectiveMimeType,
          },
        });
        return uploadResult;
      }

      // Fallback: use the pages API to create a file block referencing the
      // local content. This path is unlikely in practice but keeps the module
      // resilient.
      throw new Error(
        "File upload endpoint not available in this Notion API version.",
      );
    }, 3, verbose);

    const fileUrl =
      result?.url ?? result?.file?.url ?? result?.file_url ?? "";

    if (verbose) {
      console.log(`[media] Uploaded ${fileName} → ${fileUrl}`);
    }

    return { fileUrl, status: "success" };
  } catch (err: any) {
    if (verbose) {
      console.error(`[media] Upload failed for ${fileName}: ${err.message}`);
    }
    return {
      fileUrl: "",
      status: "failed",
      error: err?.message ?? String(err),
    };
  }
}

/**
 * Extract the MIME type from a `data:` URL string.
 */
function extractMimeTypeFromDataUrl(dataUrl: string): string | null {
  // data:[<mediatype>][;base64],<data>
  const match = dataUrl.match(/^data:([^;,]+)/);
  return match ? match[1] : null;
}

/**
 * Map a MIME type to a common file extension.
 */
function mimeToExtension(mimeType: string): string {
  const ext = lookup(mimeType);
  if (ext) {
    // `lookup` from mime-types returns extensions like "png", "jpeg", etc.
    // For compound results, take the first.
    return ext.split(",")[0].trim();
  }

  // Fallback mapping for common types.
  const fallbacks: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/svg+xml": "svg",
    "image/bmp": "bmp",
    "image/tiff": "tiff",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "audio/mpeg": "mp3",
    "audio/ogg": "ogg",
    "application/pdf": "pdf",
  };

  return fallbacks[mimeType] ?? "bin";
}

/**
 * Format a byte count as a human-readable string.
 */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}
