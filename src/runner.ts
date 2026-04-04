/**
 * Main import execution orchestrator.
 *
 * Coordinates all modules to implement the full import pipeline, a schema
 * preview, and a manifest-based report.
 */

import { Client } from "@notionhq/client";
import type { AppConfig } from "./config.js";
import type {
  MymindCard,
  ImportManifest,
  ImportStatus,
  ImportReport,
} from "./types.js";
import { ImportStatus as ImportStatusEnum } from "./types.js";
import { createNotionClient, withRetry } from "./notion.js";
import { loadExport, buildLocalMediaIndex } from "./parser.js";
import {
  resolveTarget,
  ensureSchema,
  type ResolvedTarget,
} from "./resolver.js";
import {
  preloadExistingPages,
  upsertPage,
  mapCardToProperties,
  buildPropertyPayload,
} from "./upserter.js";
import {
  resolveMediaSource,
  uploadMedia,
  getWorkspaceUploadLimit,
  resolveMetadataImages,
} from "./media.js";
import {
  createManifest,
  loadManifest,
  saveManifest,
  getOrCreateEntry,
  updateEntry,
  buildReport,
  printReport,
  resolvePendingCount,
} from "./manifest.js";

// ---------------------------------------------------------------------------
// runImport
// ---------------------------------------------------------------------------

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
export async function runImport(config: AppConfig): Promise<ImportReport> {
  // ── Step 1: Load source data ──────────────────────────────────────────
  if (config.verbose) {
    console.log("[runner] Loading export data…");
  }

  const cards: MymindCard[] = await loadExport(config.exportDir);

  if (config.verbose) {
    console.log(`[runner] Loaded ${cards.length} card(s) from export.`);
  }

  const localMediaIndex: Map<string, string> = await buildLocalMediaIndex(
    config.exportDir,
  );

  // ── Step 2: Initialise Notion client ──────────────────────────────────
  const client: Client = createNotionClient(config.notionToken);

  // ── Step 3: Resolve target ────────────────────────────────────────────
  if (config.verbose) {
    console.log("[runner] Resolving target database…");
  }

  const target: ResolvedTarget = await resolveTarget(config, client);

  if (config.verbose) {
    console.log(
      `[runner] Target resolved — database: ${target.databaseId}, data source: ${target.dataSourceId}`,
    );
  }

  // ── Step 4: Ensure schema ─────────────────────────────────────────────
  if (config.verbose) {
    console.log("[runner] Ensuring database schema…");
  }

  const addedProps = await ensureSchema(
    target.databaseId,
    client,
    config.dryRun,
    config.verbose,
  );

  if (addedProps.length > 0 && config.verbose) {
    console.log(
      `[runner] Schema: added ${addedProps.length} property/properties — ${addedProps.join(", ")}`,
    );
  }

  // ── Step 5: Load / create manifest ────────────────────────────────────
  let manifest: ImportManifest;

  if (config.resume) {
    if (config.verbose) {
      console.log(
        `[runner] Resume mode — loading manifest from "${config.manifestPath}"…`,
      );
    }
    manifest = await loadManifest(config.manifestPath);
  } else {
    if (config.verbose) {
      console.log("[runner] Starting fresh import — creating new manifest.");
    }
    manifest = createManifest();
  }

  // ── Step 6: Pre-load existing pages for idempotency ───────────────────
  if (config.verbose) {
    console.log("[runner] Pre-loading existing pages…");
  }

  const existingPages: Map<string, string> = await preloadExistingPages(
    target,
    client,
    config.verbose,
  );

  // ── Step 7: Get workspace upload limit ────────────────────────────────
  const workspaceLimit: number = await getWorkspaceUploadLimit(client);

  if (config.verbose) {
    console.log(
      `[runner] Workspace upload limit: ${(workspaceLimit / (1024 * 1024)).toFixed(2)} MiB`,
    );
  }

  // ── Step 8: Process cards in bounded batches ──────────────────────────
  // Determine which cards to process.
  let cardsToProcess: MymindCard[];

  if (config.resume) {
    // In resume mode, skip cards that are already completed successfully.
    cardsToProcess = cards.filter((card) => {
      const entry = manifest.entries[card.id];
      if (!entry) return true;
      return (
        entry.status === ImportStatusEnum.PENDING ||
        entry.status === ImportStatusEnum.FAILED
      );
    });

    if (config.verbose) {
      const pending = resolvePendingCount(manifest);
      console.log(
        `[runner] Resume: ${pending} pending/failed entries, ${cardsToProcess.length} cards to process.`,
      );
    }
  } else {
    cardsToProcess = cards;
  }

  // Apply batch size limit.
  const batch = cardsToProcess.slice(0, config.batchSize);

  if (config.verbose) {
    console.log(
      `[runner] Processing ${batch.length} card(s) (batch limit: ${config.batchSize}).`,
    );
  }

  let processedCount = 0;

  for (const card of batch) {
    // a. Get or create manifest entry.
    const entry = getOrCreateEntry(manifest, card.id);

    try {
      // b. Resolve media source.
      const mediaSource = resolveMediaSource(card, localMediaIndex);

      entry.mediaResolution = mediaSource.type;
      entry.lastStep = "upserting";

      // c. Determine the action label before upsert.
      const existingPageId = existingPages.get(card.id);
      const isUpdate = existingPageId !== undefined;
      entry.status = (isUpdate
        ? ImportStatusEnum.UPDATING
        : ImportStatusEnum.CREATING) as ImportStatus;

      // d. Upsert the page.
      const result = await upsertPage(
        target,
        client,
        card,
        existingPageId,
        config.dryRun,
        config.verbose,
      );

      // e. Upload media if present.
      if (mediaSource.type !== "none") {
        entry.lastStep = "uploading_media";

        const uploadResult = await uploadMedia(
          client,
          mediaSource,
          workspaceLimit,
          config.dryRun,
          config.verbose,
        );

        entry.mediaResults = [
          ...(entry.mediaResults ?? []),
          {
            source: mediaSource.type,
            status: uploadResult.status,
            error: uploadResult.error,
          },
        ];
      }

      // Also handle metadata images.
      const metadataImages = resolveMetadataImages(card.metadata ?? {});
      for (const img of metadataImages) {
        const metaUploadResult = await uploadMedia(
          client,
          { type: "remote", url: img.url },
          workspaceLimit,
          config.dryRun,
          config.verbose,
        );

        entry.mediaResults = [
          ...(entry.mediaResults ?? []),
          {
            source: img.source,
            status: metaUploadResult.status,
            error: metaUploadResult.error,
          },
        ];
      }

      // f. Update manifest entry with result.
      const finalStatus: ImportStatus =
        result.action === "created"
          ? ImportStatusEnum.CREATED
          : ImportStatusEnum.UPDATED;

      updateEntry(manifest, card.id, {
        status: finalStatus,
        notionPageId: result.pageId,
        lastStep: "done",
        lastError: undefined,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);

      if (config.verbose) {
        console.error(
          `[runner] Failed to process card ${card.id}: ${message}`,
        );
      }

      updateEntry(manifest, card.id, {
        status: ImportStatusEnum.FAILED,
        lastStep: entry.lastStep ?? "unknown",
        lastError: message,
      });
    }

    processedCount++;

    // g. Save manifest periodically (every 10 cards).
    if (processedCount % 10 === 0) {
      await saveManifest(manifest, config.manifestPath);

      if (config.verbose) {
        console.log(
          `[runner] Progress: ${processedCount}/${batch.length} cards processed.`,
        );
      }
    }
  }

  // ── Step 9: Final manifest save and report ────────────────────────────
  await saveManifest(manifest, config.manifestPath);

  if (config.verbose) {
    console.log("[runner] Import complete. Building report…");
  }

  const report = buildReport(manifest);

  // Count resumed entries for the report.
  if (config.resume) {
    const entries = Object.values(manifest.entries);
    report.resumed = entries.filter(
      (e) =>
        e.status !== ImportStatusEnum.PENDING &&
        e.status !== ImportStatusEnum.FAILED,
    ).length;
  }

  printReport(report);

  return report;
}

// ---------------------------------------------------------------------------
// runSchema
// ---------------------------------------------------------------------------

/**
 * Show the schema plan — returns a list of property names that would be added
 * (or have been added, if not in dry-run mode) to the target database.
 */
export async function runSchema(config: AppConfig): Promise<string[]> {
  // Initialise client.
  const client: Client = createNotionClient(config.notionToken);

  // Resolve target.
  const target: ResolvedTarget = await resolveTarget(config, client);

  // Return ensureSchema result.
  return ensureSchema(
    target.databaseId,
    client,
    config.dryRun,
    config.verbose,
  );
}

// ---------------------------------------------------------------------------
// runReport
// ---------------------------------------------------------------------------

/**
 * Read the manifest and return an import report without executing any import
 * operations.
 */
export async function runReport(config: AppConfig): Promise<ImportReport> {
  const manifest: ImportManifest = await loadManifest(config.manifestPath);

  const report = buildReport(manifest);

  printReport(report);

  return report;
}
