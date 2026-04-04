## ADDED Requirements

### Requirement: Importer resolves the source dataset and a writable Notion data source

The importer SHALL accept the provided mymind export paths plus Notion credentials, load rows from `public.cards`, and resolve a writable `data_source_id` before any write operation occurs.

#### Scenario: Explicit data source id is provided

- **WHEN** the operator provides `NOTION_DATA_SOURCE_ID`
- **THEN** the importer retrieves that data source, validates access, and uses it as the page parent

#### Scenario: Database URL or database id is provided

- **WHEN** the operator provides a Notion database URL or database ID and the database exposes exactly one data source
- **THEN** the importer resolves that data source and uses it as the page parent

#### Scenario: Target is ambiguous or inaccessible

- **WHEN** the target database is not shared, refers only to a linked source the API cannot resolve, or exposes multiple data sources without an explicit selection
- **THEN** the importer MUST stop before writing and MUST report the exact follow-up needed from the operator

### Requirement: Importer preserves a stable import schema without damaging unrelated properties

The importer SHALL ensure that the target data source contains the properties required for the import contract and SHALL add missing properties without renaming, deleting, or changing unrelated user-managed properties.

#### Scenario: Required properties are missing

- **WHEN** the target data source does not yet contain one or more importer properties
- **THEN** the importer adds only the missing properties needed for the import

#### Scenario: Unrelated user properties already exist

- **WHEN** the target data source contains existing properties that are not part of the importer contract
- **THEN** the importer leaves those properties unchanged

### Requirement: Importer upserts one page per source card using Source ID

The importer SHALL create or update exactly one Notion page per normalized source card and SHALL use `Source ID` as the canonical idempotency key.

#### Scenario: Matching page does not exist

- **WHEN** no existing page in the target data source has the same `Source ID` as the source card
- **THEN** the importer creates a new page for that card

#### Scenario: Matching page already exists

- **WHEN** an existing page in the target data source has the same `Source ID` as the source card
- **THEN** the importer updates that page instead of creating a duplicate

### Requirement: Importer maps long-form source content safely into Notion

The importer SHALL map compact fields into page properties and SHALL move long-form content or metadata into page content blocks whenever a value would exceed Notion property or request limits.

#### Scenario: Source content fits within property limits

- **WHEN** a source field fits within the applicable Notion property limit
- **THEN** the importer stores it in the corresponding page property

#### Scenario: Source content exceeds property limits

- **WHEN** a source field or serialized metadata exceeds a Notion property limit
- **THEN** the importer stores a concise value in properties and writes the expanded content into chunked page blocks

#### Scenario: Row contains lifecycle flags

- **WHEN** a source card contains deletion or archive markers
- **THEN** the importer preserves those markers in the imported page state rather than discarding them
