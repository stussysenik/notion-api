import { readFile, writeFile, access } from "node:fs/promises";
import { constants } from "node:fs";
import { ImportStatus, } from "./types.js";
export function createManifest() {
    const now = new Date().toISOString();
    return {
        version: 1,
        createdAt: now,
        updatedAt: now,
        entries: {},
    };
}
export async function loadManifest(path) {
    try {
        await access(path, constants.F_OK);
        const data = await readFile(path, "utf-8");
        return JSON.parse(data);
    }
    catch {
        return createManifest();
    }
}
export async function saveManifest(manifest, path) {
    manifest.updatedAt = new Date().toISOString();
    await writeFile(path, JSON.stringify(manifest, null, 2), "utf-8");
}
export function getOrCreateEntry(manifest, sourceId) {
    if (manifest.entries[sourceId]) {
        return manifest.entries[sourceId];
    }
    const entry = {
        sourceId,
        status: ImportStatus.PENDING,
        updatedAt: new Date().toISOString(),
    };
    manifest.entries[sourceId] = entry;
    return entry;
}
export function updateEntry(manifest, sourceId, updates) {
    const entry = manifest.entries[sourceId];
    if (!entry) {
        return;
    }
    Object.assign(entry, updates, { updatedAt: new Date().toISOString() });
}
export function buildReport(manifest) {
    const entries = Object.values(manifest.entries);
    const report = {
        total: entries.length,
        created: 0,
        updated: 0,
        skipped: 0,
        resumed: 0,
        failed: 0,
        mediaFailures: 0,
    };
    for (const entry of entries) {
        switch (entry.status) {
            case ImportStatus.CREATED:
                report.created++;
                break;
            case ImportStatus.UPDATED:
                report.updated++;
                break;
            case ImportStatus.SKIPPED:
                report.skipped++;
                break;
            case ImportStatus.FAILED:
                report.failed++;
                break;
        }
        if (entry.mediaResults) {
            for (const media of entry.mediaResults) {
                if (media.status === "FAILED" || media.error) {
                    report.mediaFailures++;
                }
            }
        }
    }
    return report;
}
export function printReport(report) {
    console.log("=== Import Report ===");
    console.log(`Total entries:    ${report.total}`);
    console.log(`Created:          ${report.created}`);
    console.log(`Updated:          ${report.updated}`);
    console.log(`Skipped:          ${report.skipped}`);
    console.log(`Resumed:          ${report.resumed}`);
    console.log(`Failed:           ${report.failed}`);
    console.log(`Media failures:   ${report.mediaFailures}`);
    console.log("=====================");
}
export function resolvePendingCount(manifest) {
    const entries = Object.values(manifest.entries);
    return entries.filter((e) => e.status === ImportStatus.PENDING || e.status === ImportStatus.FAILED).length;
}
export function getExistingSourceIds(manifest) {
    const result = new Set();
    for (const [sourceId, entry] of Object.entries(manifest.entries)) {
        if (entry.status !== ImportStatus.PENDING &&
            entry.status !== ImportStatus.FAILED &&
            entry.notionPageId) {
            result.add(sourceId);
        }
    }
    return result;
}
//# sourceMappingURL=manifest.js.map