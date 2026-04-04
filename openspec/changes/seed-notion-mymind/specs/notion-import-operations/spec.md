## ADDED Requirements

### Requirement: Importer supports dry-run and bounded iterative execution

The importer SHALL support dry-run execution and bounded batch controls so the operator can validate and seed the target workspace iteratively.

#### Scenario: Dry-run execution

- **WHEN** the operator runs the importer with `--dry-run`
- **THEN** the importer reports planned schema, page, and media actions without writing to Notion

#### Scenario: Bounded batch execution

- **WHEN** the operator supplies a batch limit or resume cursor
- **THEN** the importer processes only that bounded subset of rows

### Requirement: Importer persists a manifest that enables safe resume

The importer SHALL persist a local manifest that records the source row, target Notion page, completed steps, and last error so a stopped import can resume safely.

#### Scenario: Run stops after partial completion

- **WHEN** an import run is interrupted after some rows or media assets complete
- **THEN** the next run resumes from the saved manifest state instead of recreating completed work

#### Scenario: Existing imported row is encountered on rerun

- **WHEN** a rerun encounters a source row that already has a manifest entry and a matching `Source ID` in Notion
- **THEN** the importer uses that state to update, skip, or resume the existing page rather than creating a new one

### Requirement: Importer respects Notion rate limits and reports actionable outcomes

The importer SHALL queue requests, honor Notion retry instructions, and emit both machine-readable and human-readable run summaries.

#### Scenario: Notion returns a rate limit response

- **WHEN** the Notion API returns HTTP `429` with a `Retry-After` value
- **THEN** the importer waits for the requested interval and retries the request

#### Scenario: Run completes with mixed outcomes

- **WHEN** a run finishes with a mix of successes, skips, retries, or failures
- **THEN** the importer writes a summary containing created, updated, skipped, resumed, failed, and media-failure counts

#### Scenario: Operator needs to audit import behavior

- **WHEN** the operator inspects the persisted manifest after a run
- **THEN** the manifest shows the source ID, Notion page ID, media resolution path, final status, and last error for each processed row
