import { Client } from "@notionhq/client";
/**
 * Create a configured Notion API client.
 */
export declare function createNotionClient(token: string): Client;
/**
 * Generic retry wrapper with rate-limit awareness.
 *
 * - 429 responses honour the `retry-after` header (seconds).
 * - 5xx responses use exponential backoff starting at 1 s.
 * - All other errors propagate immediately.
 */
export declare function withRetry<T>(fn: () => Promise<T>, maxRetries?: number, verbose?: boolean): Promise<T>;
/**
 * Cursor-based pagination helper that retries each page request.
 *
 * @param client  The Notion Client instance (used only for retry context).
 * @param fn      A function that accepts a cursor and returns one page of
 *                results together with the next cursor.
 * @returns       All results concatenated across pages.
 */
export declare function safePaginate<T>(client: Client, fn: (cursor: string | undefined) => Promise<{
    results: T[];
    next_cursor: string | null;
}>): Promise<T[]>;
