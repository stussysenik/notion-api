/**
 * Source data normalization module.
 *
 * Reads the mymind export, validates its structure, normalises individual
 * cards, builds a local-media index from the optional CSV export, and
 * provides text utilities for preparing content destined for Notion.
 */
import type { MymindCard } from "./types.js";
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
/**
 * Reads `<exportDir>/public/public-tables.json`, parses it as a
 * {@link MymindExport}, validates the structure, and returns the
 * `"public.cards"` array.
 *
 * @throws Error with a descriptive message if the file cannot be read,
 *         the JSON is invalid, or the expected structure is missing.
 */
export declare function loadExport(exportDir: string): Promise<MymindCard[]>;
/**
 * Converts a raw {@link MymindCard} into a clean, consistently-typed object.
 *
 * - Empty strings are converted to `undefined`.
 * - `null` / `undefined` values are normalised to `undefined`.
 * - Keys are converted from snake_case to camelCase.
 */
export declare function normalizeCard(card: MymindCard): NormalizedCard;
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
export declare function buildLocalMediaIndex(exportDir: string): Promise<Map<string, string>>;
/**
 * Splits `text` into one or more chunks, each no longer than `maxLength`.
 *
 * The function prefers to break on sentence boundaries (`.` `!` `?`),
 * then on whitespace, and finally falls back to a hard split at
 * `maxLength`.
 */
export declare function chunkText(text: string, maxLength?: number): string[];
/**
 * Strips control characters (C0 and C1 ranges) and null bytes from `text`
 * so it can safely be sent to the Notion API.
 */
export declare function sanitizeForNotion(text: string): string;
