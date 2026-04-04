import { Client } from "@notionhq/client";
import type { AppConfig } from "./config.js";
import { withRetry, createNotionClient } from "./notion.js";

// ---------------------------------------------------------------------------
// ResolvedTarget
// ---------------------------------------------------------------------------

export interface ResolvedTarget {
        dataSourceId: string;
        databaseId: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Format a 32-character hex string into a dashed UUID.
 */
function formatUuid(hex: string): string {
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Extract a Notion database ID from a URL or return it as-is when it is
 * already a valid ID.
 *
 * Supported URL patterns:
 *   https://www.notion.so/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx?v=yyy
 *   https://www.notion.so/Title-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx?v=yyy
 *   https://www.notion.so/workspace/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
 *   https://notion.so/xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
 */
function extractDatabaseId(input: string): string {
        const uuidRe =
                /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const bareHexRe = /^[0-9a-f]{32}$/i;

        // Already a UUID with dashes.
        if (uuidRe.test(input)) return input;

        // 32-char hex (UUID without dashes).
        if (bareHexRe.test(input)) return formatUuid(input);

        // Attempt URL parsing.
        let url: URL;
        try {
                url = new URL(input);
        } catch {
                throw new Error(`Invalid database ID or URL: "${input}"`);
        }

        const path = url.pathname.replace(/^\/+/, "").replace(/\/+$/, "");
        const segments = path.split("/").filter(Boolean);
        const last = segments[segments.length - 1] ?? "";

        // Try to find a 32-char hex blob at the end of the last segment
        // (Notion URLs often look like .../TitleText-abcdef0123456789abcdef012345678).
        const hexMatch = last.match(/([0-9a-f]{32})/i);
        if (hexMatch) return formatUuid(hexMatch[1]);

        // Maybe the last segment is already a UUID.
        if (uuidRe.test(last)) return last;

        throw new Error(
                `Could not extract database ID from URL: "${input}". ` +
                        `Provide the database ID directly via NOTION_DATABASE_ID instead.`,
        );
}

// ---------------------------------------------------------------------------
// resolveTarget
// ---------------------------------------------------------------------------

export async function resolveTarget(
        config: AppConfig,
        client: Client,
): Promise<ResolvedTarget> {
        // ------ Case 1: explicit data source ID ------
        if (config.notionDataSourceId) {
                let ds: any;
                try {
                        ds = await withRetry(() =>
                                (client as any).dataSources.get({
                                        data_source_id:
                                                config.notionDataSourceId,
                                }),
                        );
                } catch (err: any) {
                        throw new Error(
                                `Failed to validate data source "${config.notionDataSourceId}": ${err?.message ?? err}`,
                        );
                }

                const databaseId: string | undefined =
                        ds?.database_id ?? ds?.parent?.database_id;

                if (!databaseId) {
                        throw new Error(
                                `Data source "${config.notionDataSourceId}" exists but is not associated ` +
                                        `with a database. Please also provide NOTION_DATABASE_ID.`,
                        );
                }

                return { dataSourceId: config.notionDataSourceId, databaseId };
        }

        // ------ Case 2: database ID or URL ------
        let databaseId = config.notionDatabaseId;
        if (!databaseId && config.notionDatabaseUrl) {
                databaseId = extractDatabaseId(config.notionDatabaseUrl);
        }

        if (!databaseId) {
                throw new Error(
                        "No target specified. Provide one of: NOTION_DATA_SOURCE_ID, " +
                                "NOTION_DATABASE_ID, or NOTION_DATABASE_URL.",
                );
        }

        // Validate that the database exists and is accessible.
        try {
                await withRetry(() =>
                        client.databases.retrieve({ database_id: databaseId! }),
                );
        } catch (err: any) {
                throw new Error(
                        `Database "${databaseId}" could not be retrieved: ${err?.message ?? err}`,
                );
        }

        // Discover data sources attached to this database.
        let response: any;
        try {
                response = await withRetry(() =>
                        (client as any).dataSources.list({
                                filter: { database_id: databaseId },
                        }),
                );
        } catch (err: any) {
                throw new Error(
                        `Failed to list data sources for database "${databaseId}": ${err?.message ?? err}`,
                );
        }

        const sourceList: any[] = response?.results ?? response ?? [];

        if (!Array.isArray(sourceList) || sourceList.length === 0) {
                throw new Error(
                        `No data sources found for database "${databaseId}". ` +
                                `Create a data source in Notion first, or provide NOTION_DATA_SOURCE_ID directly.`,
                );
        }

        if (sourceList.length > 1) {
                const ids = sourceList.map((s: any) => s.id).join(", ");
                throw new Error(
                        `Multiple data sources found for database "${databaseId}": ${ids}. ` +
                                `Please specify NOTION_DATA_SOURCE_ID to disambiguate.`,
                );
        }

        const dataSourceId: string = sourceList[0].id;

        return { dataSourceId, databaseId };
}

// ---------------------------------------------------------------------------
// IMPORT_PROPERTIES – schema the importer expects
// ---------------------------------------------------------------------------

export const IMPORT_PROPERTIES: Record<string, Record<string, any>> = {
        Name: { title: {} },
        "Source ID": { rich_text: {} },
        Type: { select: { options: [] } },
        "Source URL": { url: {} },
        Tags: { multi_select: { options: [] } },
        "Created At": { date: {} },
        "Updated At": { date: {} },
        Platform: { rich_text: {} },
        Deleted: { checkbox: {} },
        Archived: { checkbox: {} },
        Media: { files: {} },
        "Import Status": {
                select: {
                        options: [
                                { name: "pending", color: "default" },
                                { name: "created", color: "green" },
                                { name: "updated", color: "blue" },
                                { name: "failed", color: "red" },
                        ],
                },
        },
        "Last Import Error": { rich_text: {} },
};

// ---------------------------------------------------------------------------
// ensureSchema
// ---------------------------------------------------------------------------

export async function ensureSchema(
        databaseId: string,
        client: Client,
        dryRun: boolean,
        verbose: boolean,
): Promise<string[]> {
        // Retrieve current database schema.
        const database = await withRetry(() =>
                client.databases.retrieve({ database_id: databaseId }),
        );

        const existingProps: Record<string, any> =
                (database as any).properties ?? {};
        const existingNames = new Set(Object.keys(existingProps));

        // Determine which required properties are missing.
        const missing: string[] = [];
        for (const name of Object.keys(IMPORT_PROPERTIES)) {
                if (!existingNames.has(name)) {
                        missing.push(name);
                }
        }

        if (missing.length === 0) {
                if (verbose) {
                        console.log(
                                "[schema] All required properties already exist.",
                        );
                }
                return [];
        }

        if (dryRun) {
                if (verbose) {
                        console.log(
                                `[schema] Would add ${missing.length} properties: ${missing.join(", ")}`,
                        );
                }
                return missing;
        }

        // Build the update payload with only the missing properties.
        const newProps: Record<string, any> = {};
        for (const name of missing) {
                newProps[name] = IMPORT_PROPERTIES[name];
        }

        await withRetry(() =>
                client.databases.update({
                        database_id: databaseId,
                        properties: newProps,
                } as any),
        );

        if (verbose) {
                console.log(
                        `[schema] Added ${missing.length} properties: ${missing.join(", ")}`,
                );
        }

        return missing;
}
