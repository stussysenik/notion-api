import { config as dotenvConfig } from "dotenv";

dotenvConfig();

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

export const NOTION_API_VERSION = "2026-03-11";

export function loadConfig(cliOverrides: Partial<AppConfig> = {}): AppConfig {
  const config: AppConfig = {
    notionToken: cliOverrides.notionToken ?? process.env.NOTION_TOKEN ?? "",
    notionDataSourceId:
      cliOverrides.notionDataSourceId ?? process.env.NOTION_DATA_SOURCE_ID,
    notionDatabaseId:
      cliOverrides.notionDatabaseId ?? process.env.NOTION_DATABASE_ID,
    notionDatabaseUrl:
      cliOverrides.notionDatabaseUrl ?? process.env.NOTION_DATABASE_URL,
    exportDir: cliOverrides.exportDir ?? process.env.EXPORT_DIR ?? "",
    dryRun: cliOverrides.dryRun ?? false,
    batchSize: cliOverrides.batchSize ?? 50,
    resume: cliOverrides.resume ?? false,
    manifestPath: cliOverrides.manifestPath ?? "import.manifest.json",
    verbose: cliOverrides.verbose ?? false,
  };

  if (!config.notionToken) {
    throw new Error(
      "NOTION_TOKEN is required. Set it in .env or via environment variables."
    );
  }

  if (!config.exportDir) {
    throw new Error(
      "EXPORT_DIR is required. Set it in .env or via environment variables."
    );
  }

  return config;
}
