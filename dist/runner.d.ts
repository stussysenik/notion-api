/**
 * Main import execution orchestrator.
 *
 * Coordinates all modules to implement the full import pipeline, a schema
 * preview, and a manifest-based report.
 */
import type { AppConfig } from "./config.js";
import type { ImportReport } from "./types.js";
/**
 * Execute the full import pipeline.
 *
 *  1. Load source data (cards + local media index).
 *  2. Initialise the Notion client.
 *  3. Resolve the target database / data source.
 *  4. Ensure the database schema contains all required properties.
 *  5. Load or create the import manifest.
 *  6. Pre-load existing pages for idempotent upserts.
 *  7. Determine the workspace file-upload limit.
 *  8. Process cards in bounded batches.
 *  9. Finalise the manifest and return a report.
 */
export declare function runImport(config: AppConfig): Promise<ImportReport>;
/**
 * Show the schema plan — returns a list of property names that would be added
 * (or have been added, if not in dry-run mode) to the target database.
 */
export declare function runSchema(config: AppConfig): Promise<string[]>;
/**
 * Read the manifest and return an import report without executing any import
 * operations.
 */
export declare function runReport(config: AppConfig): Promise<ImportReport>;
