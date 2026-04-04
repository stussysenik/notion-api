#!/usr/bin/env node

import { Command } from "commander";

const program = new Command();

program
  .name("notion-import")
  .description("Import mymind exports into Notion")
  .option("--dry-run", "skip writes, only log what would happen")
  .option("--batch <number>", "limit rows per run", "50")
  .option("--resume", "resume from manifest")
  .option("--manifest <path>", "manifest file path", "import.manifest.json")
  .option("--verbose", "verbose logging");

program
  .command("import")
  .description("Run the import pipeline")
  .action(async (options) => {
    const opts = program.opts();
    console.log("[import] Running import pipeline");
    console.log(`  dry-run:   ${opts.dryRun ?? false}`);
    console.log(`  batch:     ${opts.batch}`);
    console.log(`  resume:    ${opts.resume ?? false}`);
    console.log(`  manifest:  ${opts.manifest}`);
    console.log(`  verbose:   ${opts.verbose ?? false}`);
    console.log("[import] TODO: implement import pipeline");
  });

program
  .command("schema")
  .description("Show target schema plan (dry-run only)")
  .action(async () => {
    const opts = program.opts();
    console.log("[schema] Target schema plan:");
    console.log("  Properties:");
    console.log("    - Title          (title)");
    console.log("    - Type           (select)");
    console.log("    - URL            (url)");
    console.log("    - Content        (rich_text)");
    console.log("    - Image URL      (url)");
    console.log("    - Tags           (multi_select)");
    console.log("    - Created At     (date)");
    console.log("    - Updated At     (date)");
    console.log("    - Deleted At     (date)");
    console.log("    - Archived At    (date)");
    console.log("    - Source ID      (rich_text)");
    console.log(`  dry-run:   ${opts.dryRun ?? false}`);
    console.log("[schema] TODO: implement schema creation");
  });

program
  .command("report")
  .description("Read manifest and print summary")
  .action(async () => {
    const opts = program.opts();
    console.log("[report] Reading manifest...");
    console.log(`  manifest:  ${opts.manifest}`);
    console.log("[report] TODO: implement manifest report");
  });

program.parse();
