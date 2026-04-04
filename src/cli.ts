#!/usr/bin/env node

import { Command } from "commander";
import { loadConfig } from "./config.js";
import { runImport, runSchema, runReport } from "./runner.js";
import { printReport } from "./manifest.js";

const program = new Command();

program.name("notion-import")
        .description("Import mymind exports into Notion")
        .option("--dry-run", "skip writes, only log what would happen")
        .option("--batch <number>", "limit rows per run", "50")
        .option("--resume", "resume from manifest")
        .option(
                "--manifest <path>",
                "manifest file path",
                "import.manifest.json",
        )
        .option("--verbose", "verbose logging")
        .option("--export-dir <path>", "override EXPORT_DIR from env")
        .option("--token <string>", "override NOTION_TOKEN from env")
        .option(
                "--data-source-id <string>",
                "override NOTION_DATA_SOURCE_ID from env",
        )
        .option(
                "--database-id <string>",
                "override NOTION_DATABASE_ID from env",
        )
        .option(
                "--database-url <string>",
                "override NOTION_DATABASE_URL from env",
        );

program.command("import")
        .description("Run the full import pipeline")
        .action(async () => {
                try {
                        const opts = program.opts();
                        const config = loadConfig({
                                dryRun: opts.dryRun ?? false,
                                batchSize: parseInt(opts.batch, 10) || 50,
                                resume: opts.resume ?? false,
                                manifestPath: opts.manifest,
                                verbose: opts.verbose ?? false,
                                exportDir: opts.exportDir,
                                notionToken: opts.token,
                                notionDataSourceId: opts.dataSourceId,
                                notionDatabaseId: opts.databaseId,
                                notionDatabaseUrl: opts.databaseUrl,
                        });

                        console.log("[import] Starting import pipeline");
                        console.log(`  dry-run:   ${config.dryRun}`);
                        console.log(`  batch:     ${config.batchSize}`);
                        console.log(`  resume:    ${config.resume}`);
                        console.log(`  manifest:  ${config.manifestPath}`);
                        console.log(`  verbose:   ${config.verbose}`);
                        console.log(`  exportDir: ${config.exportDir}`);
                        console.log();

                        const report = await runImport(config);
                        console.log();
                        printReport(report);
                } catch (err: any) {
                        console.error(
                                "[import] Fatal error:",
                                err.message || err,
                        );
                        if (err.stack && program.opts().verbose) {
                                console.error(err.stack);
                        }
                        process.exit(1);
                }
        });

program.command("schema")
        .description("Show target schema plan (always dry-run)")
        .action(async () => {
                try {
                        const opts = program.opts();
                        const config = loadConfig({
                                dryRun: true,
                                verbose: opts.verbose ?? false,
                                manifestPath: opts.manifest,
                                exportDir: opts.exportDir,
                                notionToken: opts.token,
                                notionDataSourceId: opts.dataSourceId,
                                notionDatabaseId: opts.databaseId,
                                notionDatabaseUrl: opts.databaseUrl,
                        });

                        console.log(
                                "[schema] Resolving target and checking schema...",
                        );
                        const missing = await runSchema(config);

                        if (missing.length === 0) {
                                console.log(
                                        "[schema] ✅ All required properties already exist.",
                                );
                        } else {
                                console.log(
                                        "[schema] Properties that would be added:",
                                );
                                for (const name of missing) {
                                        console.log(`  + ${name}`);
                                }
                        }
                } catch (err: any) {
                        console.error("[schema] Error:", err.message || err);
                        if (err.stack && program.opts().verbose) {
                                console.error(err.stack);
                        }
                        process.exit(1);
                }
        });

program.command("report")
        .description("Read manifest and print summary")
        .action(async () => {
                try {
                        const opts = program.opts();
                        const config = loadConfig({
                                manifestPath: opts.manifest,
                                verbose: opts.verbose ?? false,
                                exportDir: opts.exportDir || "__skip__",
                                notionToken: opts.token || "__skip__",
                        });

                        console.log("[report] Reading manifest...");
                        const report = await runReport(config);
                        console.log();
                        printReport(report);
                } catch (err: any) {
                        console.error("[report] Error:", err.message || err);
                        if (err.stack && program.opts().verbose) {
                                console.error(err.stack);
                        }
                        process.exit(1);
                }
        });

program.parse();
