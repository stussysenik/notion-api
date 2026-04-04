import { Client } from "@notionhq/client";
import { NOTION_API_VERSION } from "./config.js";

/**
 * Create a configured Notion API client.
 */
export function createNotionClient(token: string): Client {
  return new Client({
    auth: token,
    notionVersion: NOTION_API_VERSION,
  });
}

/**
 * Generic retry wrapper with rate-limit awareness.
 *
 * - 429 responses honour the `retry-after` header (seconds).
 * - 5xx responses use exponential backoff starting at 1 s.
 * - All other errors propagate immediately.
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 3,
  verbose = false,
): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;

      const status =
        (err as any)?.status ?? (err as any)?.response?.status ?? 0;
      const headers =
        (err as any)?.headers ??
        (err as any)?.response?.headers ??
        {};

      // Only retry on 429 and 5xx
      const retriable =
        status === 429 ||
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 504;

      if (!retriable || attempt === maxRetries) {
        throw err;
      }

      let delayMs: number;

      if (status === 429) {
        const retryAfter = Number(headers["retry-after"] ?? 1);
        delayMs = retryAfter * 1000;

        if (verbose) {
          console.warn(
            `[withRetry] Rate-limited (429). Waiting ${retryAfter}s before retry ${attempt + 1}/${maxRetries}…`,
          );
        }
      } else {
        delayMs = 1000 * Math.pow(2, attempt);

        if (verbose) {
          console.warn(
            `[withRetry] Server error (${status}). Waiting ${delayMs}ms before retry ${attempt + 1}/${maxRetries}…`,
          );
        }
      }

      await sleep(delayMs);
    }
  }

  // Should be unreachable, but satisfy the type checker.
  throw lastError;
}

/**
 * Cursor-based pagination helper that retries each page request.
 *
 * @param client  The Notion Client instance (used only for retry context).
 * @param fn      A function that accepts a cursor and returns one page of
 *                results together with the next cursor.
 * @returns       All results concatenated across pages.
 */
export async function safePaginate<T>(
  client: Client,
  fn: (
    cursor: string | undefined,
  ) => Promise<{ results: T[]; next_cursor: string | null }>,
): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined = undefined;

  // eslint-disable-next-line no-constant-condition
  while (true) {
    const page = await withRetry(() => fn(cursor));
    all.push(...page.results);

    if (!page.next_cursor) {
      break;
    }
    cursor = page.next_cursor;
  }

  return all;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
