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
import type { MymindCard, ManifestEntry, ImportStatus } from "./types.js";
import { withRetry, safePaginate } from "./notion.js";
import { sanitizeForNotion, chunkText } from "./parser.js";
import type { ResolvedTarget } from "./resolver.js";

// ---------------------------------------------------------------------------
// NotionPageValues
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// mapCardToProperties
// ---------------------------------------------------------------------------

/**
 * Maps a raw {@link MymindCard} into a flat {@link NotionPageValues} object.
 *
 * Text values are sanitised for Notion compatibility, dates are normalised
 * to ISO format, and tags are carried as-is (they will later be mapped to
 * `multi_select` options by {@link buildPropertyPayload}).
 */
export function mapCardToProperties(card: MymindCard): NotionPageValues {
        const toStr = (v: string | null | undefined): string => {
                if (v === null || v === undefined || v === "") return "";
                return sanitizeForNotion(String(v));
        };

        const toIsoDate = (v: string | null | undefined): string => {
                if (!v) return "";
                try {
                        return new Date(v).toISOString();
                } catch {
                        return "";
                }
        };

        const platform = derivePlatform(card.type, card.url);

        return {
                name: toStr(card.title) || toStr(card.type) || "Untitled",
                sourceId: sanitizeForNotion(card.id),
                type: toStr(card.type),
                sourceUrl: toStr(card.url),
                tags: Array.isArray(card.tags)
                        ? card.tags.filter(Boolean).map(sanitizeForNotion)
                        : [],
                createdAt: toIsoDate(card.created_at),
                updatedAt: toIsoDate(card.updated_at),
                platform,
                deleted:
                        card.deleted_at !== null &&
                        card.deleted_at !== undefined,
                archived:
                        card.archived_at !== null &&
                        card.archived_at !== undefined,
        };
}

// ---------------------------------------------------------------------------
// buildPropertyPayload
// ---------------------------------------------------------------------------

/**
 * Converts {@link NotionPageValues} into the property format expected by the
 * Notion Pages API.
 */
export function buildPropertyPayload(
        values: NotionPageValues,
): Record<string, any> {
        const props: Record<string, any> = {};

        // "Name" → title rich_text array
        props["Name"] = {
                title: [
                        {
                                type: "text",
                                text: { content: values.name },
                        },
                ],
        };

        // "Source ID" → rich_text array
        props["Source ID"] = {
                rich_text: [
                        {
                                type: "text",
                                text: { content: values.sourceId },
                        },
                ],
        };

        // "Type" → select object
        props["Type"] = values.type
                ? { select: { name: values.type } }
                : { select: null };

        // "Source URL" → url
        props["Source URL"] = {
                url: values.sourceUrl || null,
        };

        // "Tags" → multi_select array
        props["Tags"] = {
                multi_select: values.tags.map((tag) => ({ name: tag })),
        };

        // "Created At" → date object
        props["Created At"] = values.createdAt
                ? { date: { start: values.createdAt } }
                : { date: null };

        // "Updated At" → date object
        props["Updated At"] = values.updatedAt
                ? { date: { start: values.updatedAt } }
                : { date: null };

        // "Platform" → rich_text array
        props["Platform"] = {
                rich_text: [
                        {
                                type: "text",
                                text: { content: values.platform },
                        },
                ],
        };

        // "Deleted" → checkbox
        props["Deleted"] = {
                checkbox: values.deleted,
        };

        // "Archived" → checkbox
        props["Archived"] = {
                checkbox: values.archived,
        };

        return props;
}

// ---------------------------------------------------------------------------
// buildPageBody
// ---------------------------------------------------------------------------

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
export function buildPageBody(card: MymindCard): any[] {
        const blocks: any[] = [];

        // --- Content paragraphs ---
        if (card.content && card.content.trim().length > 0) {
                const sanitized = sanitizeForNotion(card.content);
                const chunks = chunkText(sanitized);

                for (const chunk of chunks) {
                        blocks.push({
                                object: "block",
                                type: "paragraph",
                                paragraph: {
                                        rich_text: [
                                                {
                                                        type: "text",
                                                        text: {
                                                                content: chunk,
                                                        },
                                                },
                                        ],
                                },
                        });
                }
        }

        // --- Summary callout ---
        const metadata = card.metadata ?? {};
        if (
                metadata.summary &&
                typeof metadata.summary === "string" &&
                metadata.summary.trim().length > 0
        ) {
                const summaryText = sanitizeForNotion(
                        metadata.summary as string,
                );
                const summaryChunks = chunkText(summaryText);

                // Use the first chunk for the callout; add remaining as paragraphs after.
                blocks.push({
                        object: "block",
                        type: "callout",
                        callout: {
                                rich_text: [
                                        {
                                                type: "text",
                                                text: {
                                                        content: summaryChunks[0],
                                                },
                                        },
                                ],
                                icon: { type: "emoji", emoji: "💡" },
                        },
                });

                for (let i = 1; i < summaryChunks.length; i++) {
                        blocks.push({
                                object: "block",
                                type: "paragraph",
                                paragraph: {
                                        rich_text: [
                                                {
                                                        type: "text",
                                                        text: {
                                                                content: summaryChunks[
                                                                        i
                                                                ],
                                                        },
                                                },
                                        ],
                                },
                        });
                }
        }

        // --- Divider ---
        if (blocks.length > 0) {
                blocks.push({
                        object: "block",
                        type: "divider",
                        divider: {},
                });
        }

        // --- Metadata code block (non-trivial metadata only) ---
        if (isNonTrivialMetadata(metadata)) {
                const jsonStr = sanitizeForNotion(
                        JSON.stringify(metadata, null, 2),
                );

                // Notion code blocks have a 2 000 char limit on rich_text content.
                // Chunk if necessary — but for metadata JSON it's usually fine.
                const chunks = chunkText(jsonStr);

                for (const chunk of chunks) {
                        blocks.push({
                                object: "block",
                                type: "code",
                                code: {
                                        rich_text: [
                                                {
                                                        type: "text",
                                                        text: {
                                                                content: chunk,
                                                        },
                                                },
                                        ],
                                        language: "json",
                                },
                        });
                }
        }

        return blocks;
}

// ---------------------------------------------------------------------------
// preloadExistingPages
// ---------------------------------------------------------------------------

/**
 * Queries all existing pages in the data source's database and returns a
 * `Map<sourceId, pageId>` for idempotency lookups.
 *
 * Uses {@link safePaginate} to handle cursor-based pagination with retries.
 */
export async function preloadExistingPages(
        target: ResolvedTarget,
        client: Client,
        verbose: boolean,
): Promise<Map<string, string>> {
        const mapping = new Map<string, string>();

        if (verbose) {
                console.log(
                        `[upserter] Pre-loading existing pages from database ${target.databaseId}…`,
                );
        }

        const pages = await safePaginate<any>(client, (cursor) =>
                (client.databases as any).query({
                        database_id: target.databaseId,
                        start_cursor: cursor ?? undefined,
                        page_size: 100,
                }),
        );

        for (const page of pages) {
                const sourceIdProp = page.properties?.["Source ID"];
                if (!sourceIdProp) continue;

                // Extract plain text from the rich_text property.
                const richTexts: any[] =
                        sourceIdProp.rich_text ?? sourceIdProp.title ?? [];
                const sourceId = richTexts
                        .map((rt: any) => rt.plain_text ?? "")
                        .join("");

                if (sourceId) {
                        mapping.set(sourceId, page.id);
                }
        }

        if (verbose) {
                console.log(
                        `[upserter] Found ${mapping.size} existing page(s).`,
                );
        }

        return mapping;
}

// ---------------------------------------------------------------------------
// upsertPage
// ---------------------------------------------------------------------------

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
export async function upsertPage(
        target: ResolvedTarget,
        client: Client,
        card: MymindCard,
        existingPageId: string | undefined,
        dryRun: boolean,
        verbose: boolean,
): Promise<{ pageId: string; action: "created" | "updated" }> {
        const values = mapCardToProperties(card);
        const properties = buildPropertyPayload(values);
        const children = buildPageBody(card);

        // --- Dry-run mode ---
        if (dryRun) {
                const fakeId = existingPageId ?? `dry-run-${card.id}`;
                const action = existingPageId ? "updated" : "created";

                if (verbose) {
                        console.log(
                                `[upserter] [dry-run] Would ${action} page for card ${card.id} (${values.name}).`,
                        );
                }

                return { pageId: fakeId, action };
        }

        // --- Update existing page ---
        if (existingPageId) {
                if (verbose) {
                        console.log(
                                `[upserter] Updating page ${existingPageId} for card ${card.id} (${values.name}).`,
                        );
                }

                await withRetry(
                        () =>
                                client.pages.update({
                                        page_id: existingPageId,
                                        properties,
                                }),
                        3,
                        verbose,
                );

                // Append body blocks if there are any.
                if (children.length > 0) {
                        await withRetry(
                                () =>
                                        client.blocks.children.append({
                                                block_id: existingPageId,
                                                children,
                                        }),
                                3,
                                verbose,
                        );
                }

                return { pageId: existingPageId, action: "updated" };
        }

        // --- Create new page ---
        if (verbose) {
                console.log(
                        `[upserter] Creating page for card ${card.id} (${values.name}) under data source ${target.dataSourceId}.`,
                );
        }

        const page: any = await withRetry(
                () =>
                        (client as any).pages.create({
                                parent: { data_source_id: target.dataSourceId },
                                properties,
                        }),
                3,
                verbose,
        );

        const newPageId: string = page.id;

        // Append body blocks separately (Notion's pages.create can be unreliable
        // with inline children for large payloads).
        if (children.length > 0) {
                await withRetry(
                        () =>
                                client.blocks.children.append({
                                        block_id: newPageId,
                                        children,
                                }),
                        3,
                        verbose,
                );
        }

        return { pageId: newPageId, action: "created" };
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Derives a platform string from the card type and/or URL.
 */
function derivePlatform(type: string, url: string | undefined | null): string {
        if (url) {
                try {
                        const hostname = new URL(url).hostname.toLowerCase();
                        if (
                                hostname.includes("twitter.com") ||
                                hostname.includes("x.com")
                        )
                                return "Twitter/X";
                        if (hostname.includes("instagram.com"))
                                return "Instagram";
                        if (
                                hostname.includes("youtube.com") ||
                                hostname.includes("youtu.be")
                        )
                                return "YouTube";
                        if (hostname.includes("pinterest.com"))
                                return "Pinterest";
                        if (hostname.includes("reddit.com")) return "Reddit";
                        if (hostname.includes("github.com")) return "GitHub";
                        if (hostname.includes("medium.com")) return "Medium";
                        if (hostname.includes("tiktok.com")) return "TikTok";
                        if (hostname.includes("linkedin.com"))
                                return "LinkedIn";
                        if (hostname.includes("dribbble.com"))
                                return "Dribbble";
                        if (hostname.includes("behance.net")) return "Behance";
                        return hostname;
                } catch {
                        // URL parsing failed — fall through.
                }
        }

        // Fallback: infer from type.
        const lower = (type ?? "").toLowerCase();
        if (lower.includes("tweet")) return "Twitter/X";
        if (lower.includes("instagram")) return "Instagram";
        if (lower.includes("video")) return "Video";
        if (lower.includes("image") || lower.includes("photo")) return "Image";
        if (lower.includes("article")) return "Article";
        if (lower.includes("note") || lower.includes("text")) return "mymind";

        return type || "mymind";
}

/**
 * Returns `true` when the metadata object has enough complexity to warrant
 * embedding it as a JSON code block on the Notion page.
 *
 * Metadata is considered trivial when it is empty, has only a `summary`
 * field, or has only a `summary` plus one additional simple field.
 */
function isNonTrivialMetadata(metadata: Record<string, unknown>): boolean {
        const keys = Object.keys(metadata);
        if (keys.length === 0) return false;
        if (keys.length === 1 && keys[0] === "summary") return false;
        if (
                keys.length === 2 &&
                keys.includes("summary") &&
                keys.every((k) => typeof metadata[k] === "string")
        ) {
                return false;
        }
        return true;
}
