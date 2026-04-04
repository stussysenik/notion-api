export interface AppConfig {
    notionToken: string;
    notionDataSourceId?: string;
    notionDatabaseId?: string;
    notionDatabaseUrl?: string;
    exportDir: string;
    dryRun: boolean;
    batchSize: number;
    resume: boolean;
    manifestPath: string;
    verbose: boolean;
}
export declare const NOTION_API_VERSION = "2026-03-11";
export declare function loadConfig(cliOverrides?: Partial<AppConfig>): AppConfig;
