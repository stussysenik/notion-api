## Context

The current workspace is empty, so this change can define the import tool from scratch. The source data and current Notion API impose several concrete constraints:

- `public-tables.json` currently contains `2576` card rows and `1` space row.
- `2294` cards have a non-null `image_url`; `2285` are public HTTP URLs and `9` are inline `data:` URLs.
- `705` cards expose multiple images in metadata, with up to `20` images on a single card.
- `212` card `content` values exceed Notion's `2000` character rich-text property limit.
- Local legacy exports contain `1146` files, with `12` files larger than `20 MiB`, which requires multi-part upload when sent directly to Notion.
- The legacy `cards.csv` and the newer `public-tables.json` only partially overlap, so local media matching must be conservative to avoid attaching the wrong asset to a page.

Relevant Notion API behavior verified from the current docs on April 4, 2026:

- The latest documented Notion API version is `2026-03-11`.
- New pages in databases/data sources should be created under `parent.data_source_id`.
- The File Upload API supports `single_part`, `multi_part`, and `external_url` modes.
- Notion's average rate limit is `3` requests per second per integration, with `429` retries expected.
- File uploads are limited by workspace plan, and files above `20 MiB` must use multi-part upload.

## Goals / Non-Goals

**Goals:**

- Build a repeatable CLI import workflow for the provided mymind exports.
- Preserve stable identifiers, URLs, tags, timestamps, long-form text, and media where possible.
- Make reruns safe by using idempotent upserts and a local manifest/checkpoint.
- Allow iterative import passes so the target Notion workspace can be validated in small batches.
- Keep the target schema predictable without deleting or renaming unrelated user fields.

**Non-Goals:**

- Managing Notion view layout, filters, or manual UI styling.
- Implementing fuzzy media matching that can attach the wrong local file.
- Building a general-purpose mymind sync service or a bi-directional integration.
- Deleting arbitrary existing Notion pages that were not created or claimed by the importer.

## Decisions

### 1. Use a Node/TypeScript CLI with the Notion JavaScript SDK

The tool will be built as a local CLI in Node/TypeScript, using `@notionhq/client` pinned to a version that supports Notion API `2026-03-11`.

Why:

- The repo is empty, so there is no existing stack to preserve.
- The official SDK already supports data source APIs and file uploads on the current API version.
- TypeScript makes the importer safer around partial records, upload modes, and manifest shape.

Alternatives considered:

- Raw `fetch` only: rejected because it adds unnecessary boilerplate around pagination, retries, and typed request construction.
- Python CLI: viable, but not materially better for this repo and less aligned with the official SDK examples.

### 2. Resolve the Notion target in a strict order

The importer will accept:

- `NOTION_DATA_SOURCE_ID`
- or `NOTION_DATABASE_ID` / `NOTION_DATABASE_URL`

Resolution order:

1. Use `NOTION_DATA_SOURCE_ID` directly when provided.
2. Otherwise retrieve the database identified by `NOTION_DATABASE_ID` or parsed from `NOTION_DATABASE_URL`.
3. If the database exposes exactly one data source, use it.
4. If multiple data sources exist, fail and require explicit selection.
5. If the target is only a linked view and the original source cannot be resolved through the API, fail with instructions to share the original database/data source.

Why:

- The user supplied a Notion URL, so the tool should support URL-first setup.
- Current Notion APIs create rows under data sources, not the older database-only model.
- Failing early on ambiguous or linked targets is safer than writing to the wrong place.

Alternatives considered:

- Require only `NOTION_DATA_SOURCE_ID`: simpler, but less ergonomic and unnecessary given the supplied Notion URL.

### 3. Keep properties compact and move long content into page blocks

The importer will ensure a compact import schema with fields such as:

- `Name` (title)
- `Source ID`
- `Type`
- `Source URL`
- `Tags`
- `Created At`
- `Updated At`
- `Platform`
- `Deleted`
- `Archived`
- `Media`
- `Import Status`
- `Last Import Error`

Long content, summaries, and expanded metadata will be written into the page body, chunked into Notion-safe blocks.

Why:

- Notion rich-text property content is capped at `2000` characters, and source content exceeds that for hundreds of rows.
- A compact schema keeps the database usable in the UI while preserving full context in the page body.
- Large inline binary values, especially `data:` URLs, should not be copied verbatim into properties.

Alternatives considered:

- Store all content in rich-text properties: rejected due to size limits and poor row usability.
- Store the full raw JSON unmodified on every page: rejected because inline binary fields can be several megabytes and would bloat the workspace.

### 4. Use deterministic, priority-based media resolution

Media resolution order will be:

1. Exact local export match from `mymind-original-exports` when the match is deterministic.
2. Decoded inline `data:` URL.
3. Public HTTPS media URL import via `external_url`.
4. No media, with a recorded warning.

The local resolver will only accept high-confidence matches, such as explicit export IDs or exact URL/date correlations. It will not use fuzzy title/tag matching.

Why:

- Wrong media attachments are worse than missing media.
- The newer JSON export and the legacy local export do not appear to be a complete 1:1 mirror.
- Remote URL import is already sufficient for most cards and keeps the fallback path simple.

Alternatives considered:

- Aggressive heuristic matching against titles and tags: rejected because it risks silent data corruption.
- Ignore local exports entirely: rejected because some inline or private media may only be available locally.

### 5. Choose upload mode from source type, file size, and workspace limit

For each asset:

- Use `external_url` when the source is a public HTTPS asset that does not need local preprocessing.
- Use `single_part` for local or decoded files at or below `20 MiB`, subject to the workspace upload limit.
- Use `multi_part` for local or decoded files above `20 MiB`, again subject to workspace upload limit.
- Skip and record a non-fatal error when the file exceeds the bot workspace limit.

The importer will fetch the bot user's `workspace_limits.max_file_upload_size_in_bytes` before media work starts.

Why:

- The Notion docs explicitly distinguish upload mode by size and source type.
- Free workspaces can cap uploads at `5 MiB`, so file size logic must be workspace-aware.

Alternatives considered:

- Always download remote media and re-upload locally: rejected because `external_url` already supports migration workflows and avoids unnecessary temp-file work.

### 6. Make imports idempotent and resumable

The importer will use `Source ID` as the canonical idempotency key and persist a local manifest that records:

- Source card ID
- Notion page ID
- Create/update status
- Media resolution source
- Media upload results
- Last error
- Last completed step

On startup, the importer will preload existing rows from the target data source keyed by `Source ID`, then reconcile them with the local manifest to decide whether to create, update, skip, or resume.

Why:

- Large imports will take time and may hit retries, partial failures, or operator stop/resume cycles.
- The user explicitly asked for iterative seeding.

Alternatives considered:

- Query Notion for every row on demand: rejected because it wastes requests and worsens rate-limit pressure.
- Stateless append-only import: rejected because it creates duplicates and makes recovery expensive.

## Risks / Trade-offs

- [Linked or ambiguous Notion target] -> Fail fast with explicit instructions to provide/share the original data source.
- [Free-workspace file limits block some media] -> Query workspace limits up front, skip oversize media non-fatally, and report each skipped asset.
- [Legacy local export does not fully line up with the newer JSON] -> Use only deterministic local matches and fall back to remote imports.
- [Rate limits slow down large imports] -> Queue requests, honor `Retry-After`, and support bounded batches plus resume.
- [Long content or metadata can exceed request limits] -> Chunk text into page blocks and cap block payload size per request.

## Migration Plan

1. Create the local CLI project and configuration.
2. Add a `.env.example` that documents the Notion token and target identifiers.
3. Run a dry-run against a small sample batch.
4. Run a real import for a small batch and verify schema, text rendering, and media attachment in Notion.
5. Continue with full import in bounded batches until the manifest reports completion.
6. If rollback is needed, use the manifest's stored `page_id` values to archive or clean up importer-created rows.

## Open Questions

- Should rows with `deleted_at` set be imported as visible rows with a flag, or skipped by default unless an `--include-deleted` flag is passed?
- Should the importer set the first image as a page cover, or keep media only in the `Media` property/page body for the first implementation?
- Does the target database already contain user-managed columns that we must preserve exactly, or is the importer free to add the full recommended schema?
- For long metadata, do we want a summarized view only, or a fuller sanitized JSON block in the page body?
