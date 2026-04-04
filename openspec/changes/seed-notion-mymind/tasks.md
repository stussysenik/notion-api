## 1. Project Bootstrap

- [ ] 1.1 Initialize a Node/TypeScript CLI project with `@notionhq/client` and the runtime dependencies needed for env parsing, MIME handling, and bounded concurrency.
- [ ] 1.2 Add configuration loading for the source export paths, Notion token, and target identifiers (`data_source_id`, database ID, or database URL).
- [ ] 1.3 Add a Notion API wrapper that pins `Notion-Version: 2026-03-11`, centralizes retry/backoff, and surfaces actionable errors.

## 2. Source Normalization

- [ ] 2.1 Parse `public-tables.json` and normalize `public.cards` into a typed import model.
- [ ] 2.2 Build a deterministic local-media index from `mymind-original-exports/mymind/cards.csv` and the adjacent exported files.
- [ ] 2.3 Add serializers that split long text and sanitized metadata into Notion-safe page content blocks.

## 3. Target Resolution And Schema

- [ ] 3.1 Resolve the target data source from `NOTION_DATA_SOURCE_ID` or a database ID/URL, and fail clearly on ambiguous or linked targets.
- [ ] 3.2 Retrieve the target schema and add any missing importer properties without mutating unrelated properties.
- [ ] 3.3 Preload existing pages by `Source ID` so create/update decisions are idempotent.

## 4. Page Upsert Flow

- [ ] 4.1 Map normalized mymind cards into Notion property payloads and page-body content blocks.
- [ ] 4.2 Implement create/update logic keyed by `Source ID`.
- [ ] 4.3 Preserve import-side status fields such as import result, last error, and timestamps needed for auditing.

## 5. Media Import Flow

- [ ] 5.1 Implement media resolution priority: deterministic local file, inline data URL, remote HTTPS URL, or no media.
- [ ] 5.2 Implement Notion file uploads for `single_part`, `multi_part`, and `external_url` modes, including workspace size-limit checks.
- [ ] 5.3 Attach ordered media to the target page and record partial media failures without failing the whole row import.

## 6. Iterative Execution

- [ ] 6.1 Add CLI flags for `--dry-run`, bounded batches, and resume/checkpoint behavior.
- [ ] 6.2 Persist a local manifest containing source IDs, Notion page IDs, media decisions, status, and last errors.
- [ ] 6.3 Emit a final report with counts for created, updated, skipped, resumed, and failed rows plus media failures.

## 7. Verification

- [ ] 7.1 Run a dry-run sample to verify target resolution and schema planning without writes.
- [ ] 7.2 Run a small real import batch and confirm row properties, long-form content, and media behavior in Notion.
- [ ] 7.3 Document the operator workflow for full import, reruns, and cleanup using the manifest.
