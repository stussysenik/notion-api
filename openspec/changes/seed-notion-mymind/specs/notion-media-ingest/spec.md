## ADDED Requirements

### Requirement: Importer resolves media using a deterministic priority order

The importer SHALL resolve media for each card in the following order: deterministic local export match, inline `data:` media, public HTTPS media URL, or no media.

#### Scenario: Deterministic local match exists

- **WHEN** a source card can be matched to a local exported file using an exact, deterministic rule
- **THEN** the importer uses that local file as the media source

#### Scenario: Inline data URL is present

- **WHEN** a source card contains media as a `data:` URL
- **THEN** the importer decodes it into a temporary local file for upload

#### Scenario: No local match but public media URL exists

- **WHEN** a source card has no deterministic local match and exposes a public HTTPS media URL
- **THEN** the importer uses that URL as the media source

### Requirement: Importer selects the correct Notion upload mode per asset

The importer SHALL choose `single_part`, `multi_part`, or `external_url` upload mode according to the asset source type, file size, and the workspace file-size limit.

#### Scenario: Local or decoded file is within direct-upload limits

- **WHEN** a local or decoded media file is at or below `20 MiB` and within the workspace upload limit
- **THEN** the importer uploads it using `single_part`

#### Scenario: Local or decoded file requires chunked upload

- **WHEN** a local or decoded media file is larger than `20 MiB` and still within the workspace upload limit
- **THEN** the importer uploads it using `multi_part`

#### Scenario: Public hosted asset is used directly

- **WHEN** the media source is a public HTTPS URL that does not require local preprocessing
- **THEN** the importer imports it using `external_url`

#### Scenario: Asset exceeds workspace limits

- **WHEN** an asset is larger than the workspace upload limit available to the bot user
- **THEN** the importer records a non-fatal media error and continues importing the row

### Requirement: Media attachment failures do not block row creation

The importer SHALL create or update the row even if some media attachments fail and SHALL record media results per asset.

#### Scenario: Card contains multiple media assets

- **WHEN** a card resolves to multiple media assets
- **THEN** the importer attaches them in source order to the imported page

#### Scenario: Some media attachments fail

- **WHEN** one or more media assets fail to upload or attach
- **THEN** the importer still completes the row import and records which assets failed and why
