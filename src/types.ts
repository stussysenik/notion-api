/**
 * Type definitions for the mymind → Notion importer.
 */

// ---------------------------------------------------------------------------
// mymind export types
// ---------------------------------------------------------------------------

export interface MymindCard {
  id: string;
  user_id: string;
  type: string;
  title: string;
  content: string;
  url: string;
  image_url: string;
  metadata: Record<string, unknown>;
  tags: string[];
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  archived_at: string | null;
}

export interface MymindExport {
  "public.cards": MymindCard[];
}

// ---------------------------------------------------------------------------
// Import status tracking
// ---------------------------------------------------------------------------

export enum ImportStatus {
  PENDING = "PENDING",
  CREATING = "CREATING",
  CREATED = "CREATED",
  UPDATING = "UPDATING",
  UPDATED = "UPDATED",
  SKIPPING = "SKIPPING",
  SKIPPED = "SKIPPED",
  FAILED = "FAILED",
}

export interface ManifestEntry {
  sourceId: string;
  notionPageId?: string;
  status: ImportStatus;
  mediaResolution?: string;
  mediaResults?: Array<{
    source: string;
    status: string;
    error?: string;
  }>;
  lastError?: string;
  lastStep?: string;
  updatedAt: string;
}

export interface ImportManifest {
  version: number;
  createdAt: string;
  updatedAt: string;
  entries: Record<string, ManifestEntry>;
}

// ---------------------------------------------------------------------------
// Reporting
// ---------------------------------------------------------------------------

export interface ImportReport {
  total: number;
  created: number;
  updated: number;
  skipped: number;
  resumed: number;
  failed: number;
  mediaFailures: number;
}
