import { Client } from "@notionhq/client";
import type { AppConfig } from "./config.js";
export interface ResolvedTarget {
    dataSourceId: string;
    databaseId: string;
}
export declare function resolveTarget(config: AppConfig, client: Client): Promise<ResolvedTarget>;
export declare const IMPORT_PROPERTIES: Record<string, Record<string, any>>;
export declare function ensureSchema(databaseId: string, client: Client, dryRun: boolean, verbose: boolean): Promise<string[]>;
