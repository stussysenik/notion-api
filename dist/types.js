/**
 * Type definitions for the mymind → Notion importer.
 */
// ---------------------------------------------------------------------------
// Import status tracking
// ---------------------------------------------------------------------------
export var ImportStatus;
(function (ImportStatus) {
    ImportStatus["PENDING"] = "PENDING";
    ImportStatus["CREATING"] = "CREATING";
    ImportStatus["CREATED"] = "CREATED";
    ImportStatus["UPDATING"] = "UPDATING";
    ImportStatus["UPDATED"] = "UPDATED";
    ImportStatus["SKIPPING"] = "SKIPPING";
    ImportStatus["SKIPPED"] = "SKIPPED";
    ImportStatus["FAILED"] = "FAILED";
})(ImportStatus || (ImportStatus = {}));
//# sourceMappingURL=types.js.map