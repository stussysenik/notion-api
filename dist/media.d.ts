import { Client } from "@notionhq/client";
import { MymindCard } from "./types.js";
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
/**
 * Resolve the best available media source for a card.
 *
 * Priority order:
 *  1. Local file via deterministic match on `card.id`
 *  2. Inline data URL (`image_url` starts with `"data:"`)
 *  3. Remote URL (`image_url` starts with `"https://"`)
 *  4. None — no media available
 */
export declare function resolveMediaSource(card: MymindCard, localMediaIndex: Map<string, string>): MediaSource;
/**
 * Attempt to read the workspace file-upload limit via the Notion API.
 *
 * Falls back to 20 MiB when the information isn't available.
 */
export declare function getWorkspaceUploadLimit(client: Client): Promise<number>;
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
export declare function uploadMedia(client: Client, source: MediaSource, workspaceLimit: number, dryRun: boolean, verbose: boolean): Promise<UploadResult>;
/**
 * Decode a `data:` URL to a temporary file on disk.
 *
 * @returns The file path and detected MIME type.
 */
export declare function decodeDataUrl(dataUrl: string): Promise<{
    filePath: string;
    mimeType: string;
}>;
/**
 * Extract additional image URLs from a card's metadata object.
 *
 * Some mymind cards store multiple images under `metadata.images` or similar
 * fields. This function inspects known paths and returns a flat array of
 * `{ url, source }` objects describing each discovered image.
 */
export declare function resolveMetadataImages(metadata: Record<string, unknown>): Array<{
    url: string;
    source: string;
}>;
