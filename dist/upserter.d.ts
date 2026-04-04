/**
 * Upsert logic — maps mymind cards to Notion pages.
 *
 * Responsible for:
 *  - Translating card fields to Notion property values.
 *  - Building block children for page body content.
 *  - Pre-loading existing pages for idempotency.
 *  - Creating or updating pages via the Notion API.
 */
import { Client } from "@notionhq/client";
import type { MymindCard } from "./types.js";
import type { ResolvedTarget } from "./resolver.js";
/**
 * Flat object holding the Notion property values for a single card.
 */
export interface NotionPageValues {
    name: string;
    sourceId: string;
    type: string;
    sourceUrl: string;
    tags: string[];
    createdAt: string;
    updatedAt: string;
    platform: string;
    deleted: boolean;
    archived: boolean;
}
/**
 * Maps a raw {@link MymindCard} into a flat {@link NotionPageValues} object.
 *
 * Text values are sanitised for Notion compatibility, dates are normalised
 * to ISO format, and tags are carried as-is (they will later be mapped to
 * `multi_select` options by {@link buildPropertyPayload}).
 */
export declare function mapCardToProperties(card: MymindCard): NotionPageValues;
/**
 * Converts {@link NotionPageValues} into the property format expected by the
 * Notion Pages API.
 */
export declare function buildPropertyPayload(values: NotionPageValues): Record<string, any>;
/**
 * Builds Notion block children for the page body.
 *
 * - If `content` exists, it is split into paragraph blocks (chunked to stay
 *   within Notion's 2 000 character rich_text limit).
 * - If the card's metadata includes a `"summary"`, a callout block is added.
 * - A divider separates text content from raw metadata.
 * - If the metadata object is non-trivial (has more than just a summary or
 *   very simple fields), a code block with sanitised JSON is appended.
 */
export declare function buildPageBody(card: MymindCard): any[];
/**
 * Queries all existing pages in the data source's database and returns a
 * `Map<sourceId, pageId>` for idempotency lookups.
 *
 * Uses {@link safePaginate} to handle cursor-based pagination with retries.
 */
export declare function preloadExistingPages(target: ResolvedTarget, client: Client, verbose: boolean): Promise<Map<string, string>>;
/**
 * Core upsert function.
 *
 * - If `existingPageId` is provided, the page is **updated** (properties +
 *   body blocks).
 * - Otherwise a **new** page is created under the parent `data_source_id`.
 *
 * All API calls are wrapped in {@link withRetry}.
 *
 * In dry-run mode a fake page ID is returned without making any API calls.
 */
export declare function upsertPage(target: ResolvedTarget, client: Client, card: MymindCard, existingPageId: string | undefined, dryRun: boolean, verbose: boolean): Promise<{
    pageId: string;
    action: "created" | "updated";
}>;
