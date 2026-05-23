import type { ValidationStatus } from "./types.ts";

export type ReplayVisibility = "public" | "unlisted" | "private";

export interface Replay {
  id: string;
  user_id: string;
  run_id: string;
  storage_key: string;
  size_bytes: number;
  map_id: string;
  duration_ms: number;
  engine_version: string | null;
  content_version: string | null;
  score_claim: number | null;
  input_hash: string | null;
  canonical_hash: string | null;
  validation_status: ValidationStatus;
  visibility: ReplayVisibility;
  share_token: string | null;
  created_at: string;
}

export interface ReplayInitInput {
  run_id: string;
  map_id: string;
  size_bytes: number;
  content_version: string;
  engine_version: string;
}

export interface ReplayInitResponse {
  replay_id: string;
  upload_url: string;
  required_headers: Record<string, string>;
  expires_at: string;
}

export interface ReplayCompleteInput {
  canonical_hash: string;
  input_hash: string;
  duration_ms: number;
  score_claim: number;
}

export interface ReplayCompleteResponse {
  replay_id: string;
  validation_status: ValidationStatus;
  share_url: string;
}

export interface ReplayDownloadResponse {
  download_url: string;
  expires_at: string;
}

export interface ReplayMetaResponse {
  replay: Omit<Replay, "storage_key">;
}
