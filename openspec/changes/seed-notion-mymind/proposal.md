## Why

We need a repeatable way to seed the target Notion workspace from the mymind exports without losing structure, media, or progress tracking. Doing this manually would be slow, error-prone, and brittle against the current Notion API model, which now centers page creation on `data_source_id` parents and uses the File Upload API for durable media imports.

## What Changes

- Add a Node/TypeScript import CLI that reads `public-tables.json`, normalizes `public.cards`, and seeds a target Notion data source idempotently.
- Resolve the target from a Notion URL, database ID, or explicit data source ID, then validate permissions and the current API contract before any writes.
- Ensure the target data source has the required import properties, while leaving unrelated user-defined properties untouched.
- Map card metadata into Notion row properties plus page content blocks so long content and metadata survive Notion property size limits.
- Import media iteratively using the correct Notion upload mode for each asset: direct upload, multi-part upload, or external URL import.
- Add dry-run, batching, retry/backoff, checkpointing, and manifest output so the import can be run in small verified passes.

## Capabilities

### New Capabilities
- `notion-card-import`: Resolve the target data source, ensure schema, and upsert Notion pages from normalized mymind cards.
- `notion-media-ingest`: Resolve local/inline/remote media sources and attach durable Notion media to imported pages.
- `notion-import-operations`: Support iterative execution with dry-run, batching, resume, retry, and reporting.

### Modified Capabilities

None.

## Impact

- New application code for the Notion import CLI, data normalization, media resolution, checkpointing, and reporting.
- New runtime dependencies for the Notion SDK, CLI/env parsing, MIME detection, and controlled concurrency.
- New operator setup requirements: a Notion integration token, shared access to the target database/data source, and local access to the mymind export paths.
