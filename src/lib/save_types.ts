export interface SaveGetResponse {
  save_data: Record<string, unknown>;
  revision: number;
  etag: string;
}

export interface SavePutInput {
  schema_version: number;
  save_data: Record<string, unknown>;
  device_id?: string;
}

export interface SavePutResponse {
  revision: number;
  etag: string;
}

export interface SaveMergePreviewInput {
  local_save: Record<string, unknown>;
  remote_save: Record<string, unknown>;
}

export interface SaveMergePreviewResponse {
  merged_save: Record<string, unknown>;
  notes: string[];
}

export interface PlayerSaveRecord {
  user_id: string;
  schema_version: number;
  save_data: Record<string, unknown>;
  revision: number;
  etag: string;
  device_id: string | null;
  updated_at: string;
}

export function etagForRevision(revision: number): string {
  return `rev-${revision}`;
}

export function parseIfMatchRevision(header: string | null): number | null {
  if (!header) {
    return null;
  }
  const trimmed = header.trim();
  const revMatch = trimmed.match(/^rev-(\d+)$/i);
  if (revMatch) {
    return Number.parseInt(revMatch[1], 10);
  }
  const num = Number.parseInt(trimmed, 10);
  return Number.isFinite(num) ? num : null;
}

export class SaveRevisionConflictError extends Error {
  readonly status = 409;
  readonly code = "revision_conflict";

  constructor(public readonly serverSave: SaveGetResponse) {
    super("Save revision conflict");
    this.name = "SaveRevisionConflictError";
  }

  toBody() {
    return {
      error: {
        code: this.code,
        message: this.message,
        details: this.serverSave,
      },
    };
  }
}
