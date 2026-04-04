/**
 * Source data normalization module.
 *
 * Reads the mymind export, validates its structure, normalises individual
 * cards, builds a local-media index from the optional CSV export, and
 * provides text utilities for preparing content destined for Notion.
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { MymindCard, MymindExport } from "./types.js";

// ---------------------------------------------------------------------------
// Normalised card type
// ---------------------------------------------------------------------------

/** A cleaned-up representation of a mymind card. */
export interface NormalizedCard {
  id: string;
  userId: string;
  type: string;
  title: string | undefined;
  content: string | undefined;
  url: string | undefined;
  imageUrl: string | undefined;
  metadata: Record<string, unknown>;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  deletedAt: string | undefined;
  archivedAt: string | undefined;
}

// ---------------------------------------------------------------------------
// loadExport
// ---------------------------------------------------------------------------

/**
 * Reads `<exportDir>/public/public-tables.json`, parses it as a
 * {@link MymindExport}, validates the structure, and returns the
 * `"public.cards"` array.
 *
 * @throws Error with a descriptive message if the file cannot be read,
 *         the JSON is invalid, or the expected structure is missing.
 */
export async function loadExport(exportDir: string): Promise<MymindCard[]> {
  const filePath = join(exportDir, "public", "public-tables.json");

  let raw: string;
  try {
    raw = await readFile(filePath, "utf-8");
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Failed to read export file at "${filePath}": ${message}`
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(
      `Failed to parse JSON from "${filePath}". The file may be corrupted.`
    );
  }

  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(
      `Invalid export structure in "${filePath}": expected a JSON object at the top level.`
    );
  }

  const exportObj = parsed as Record<string, unknown>;

  if (!("public.cards" in exportObj)) {
    throw new Error(
      `Invalid export structure in "${filePath}": missing required key "public.cards". ` +
        `Available keys: ${Object.keys(exportObj).join(", ")}`
    );
  }

  const cards = exportObj["public.cards"];

  if (!Array.isArray(cards)) {
    throw new Error(
      `Invalid export structure in "${filePath}": "public.cards" must be an array, got ${typeof cards}.`
    );
  }

  return cards as MymindCard[];
}

// ---------------------------------------------------------------------------
// normalizeCard
// ---------------------------------------------------------------------------

/**
 * Converts a raw {@link MymindCard} into a clean, consistently-typed object.
 *
 * - Empty strings are converted to `undefined`.
 * - `null` / `undefined` values are normalised to `undefined`.
 * - Keys are converted from snake_case to camelCase.
 */
export function normalizeCard(card: MymindCard): NormalizedCard {
  const toOptional = (value: string | null | undefined): string | undefined => {
    if (value === null || value === undefined || value === "") return undefined;
    return value;
  };

  return {
    id: card.id,
    userId: card.user_id,
    type: card.type,
    title: toOptional(card.title),
    content: toOptional(card.content),
    url: toOptional(card.url),
    imageUrl: toOptional(card.image_url),
    metadata: card.metadata ?? {},
    tags: Array.isArray(card.tags) ? card.tags.filter(Boolean) : [],
    createdAt: card.created_at,
    updatedAt: card.updated_at,
    deletedAt: toOptional(card.deleted_at),
    archivedAt: toOptional(card.archived_at),
  };
}

// ---------------------------------------------------------------------------
// buildLocalMediaIndex
// ---------------------------------------------------------------------------

/**
 * Attempts to read `mymind-original-exports/mymind/cards.csv` relative to
 * `exportDir` and builds a `Map<cardId, localFilePath>`.
 *
 * If the CSV file is not found the function returns an empty `Map` and
 * emits a `console.warn`.
 *
 * The CSV parsing is intentionally simple — it splits by comma while
 * respecting basic double-quote quoting.
 */
export async function buildLocalMediaIndex(
  exportDir: string
): Promise<Map<string, string>> {
  const csvPath = join(
    exportDir,
    "mymind-original-exports",
    "mymind",
    "cards.csv"
  );

  let raw: string;
  try {
    raw = await readFile(csvPath, "utf-8");
  } catch {
    console.warn(
      `[parser] Local media CSV not found at "${csvPath}". ` +
        `Proceeding without local media index.`
    );
    return new Map<string, string>();
  }

  const lines = raw.split(/\r?\n/);
  if (lines.length === 0) {
    return new Map<string, string>();
  }

  // Determine column indices from the header row.
  const header = parseCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const idIdx = header.indexOf("id");
  const pathIdx = header.indexOf("path");

  if (idIdx === -1 || pathIdx === -1) {
    console.warn(
      `[parser] CSV at "${csvPath}" is missing required "id" and/or "path" columns. ` +
        `Found columns: ${header.join(", ")}`
    );
    return new Map<string, string>();
  }

  const index = new Map<string, string>();

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line === "") continue;

    const fields = parseCsvLine(line);
    const id = fields[idIdx]?.trim();
    const localPath = fields[pathIdx]?.trim();

    if (id && localPath) {
      index.set(id, localPath);
    }
  }

  return index;
}

/**
 * Parses a single CSV line, respecting double-quoted fields.
 */
function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];

    if (inQuotes) {
      if (ch === '"') {
        // Look ahead — doubled quote is an escaped quote inside the field.
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        fields.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
  }

  // Push the last field.
  fields.push(current);

  return fields;
}

// ---------------------------------------------------------------------------
// chunkText
// ---------------------------------------------------------------------------

/**
 * Splits `text` into one or more chunks, each no longer than `maxLength`.
 *
 * The function prefers to break on sentence boundaries (`.` `!` `?`),
 * then on whitespace, and finally falls back to a hard split at
 * `maxLength`.
 */
export function chunkText(text: string, maxLength = 1900): string[] {
  if (text.length <= maxLength) {
    return [text];
  }

  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > 0) {
    if (remaining.length <= maxLength) {
      chunks.push(remaining);
      break;
    }

    // Try to find a sentence boundary within the window.
    let splitAt = -1;
    const sentenceEnders = [".", "!", "?"];
    for (let i = maxLength - 1; i >= Math.floor(maxLength * 0.5); i--) {
      if (sentenceEnders.includes(remaining[i])) {
        // Include the punctuation mark in the current chunk.
        splitAt = i + 1;
        break;
      }
    }

    // Fall back to whitespace boundary.
    if (splitAt === -1) {
      for (let i = maxLength - 1; i >= Math.floor(maxLength * 0.3); i--) {
        if (/\s/.test(remaining[i])) {
          splitAt = i + 1;
          break;
        }
      }
    }

    // Last resort: hard split.
    if (splitAt === -1 || splitAt === 0) {
      splitAt = maxLength;
    }

    chunks.push(remaining.slice(0, splitAt));
    remaining = remaining.slice(splitAt);
  }

  return chunks;
}

// ---------------------------------------------------------------------------
// sanitizeForNotion
// ---------------------------------------------------------------------------

/**
 * Strips control characters (C0 and C1 ranges) and null bytes from `text`
 * so it can safely be sent to the Notion API.
 */
export function sanitizeForNotion(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/g, "");
}
