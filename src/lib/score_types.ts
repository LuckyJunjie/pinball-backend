import type { ValidationStatus } from "./types.ts";

export interface ScoreSubmitInput {
  run_id: string;
  replay_id: string;
  initials: string;
  score: number;
  score_hash: string;
  character_key: string;
  map_id: string;
  mode: string;
  client_build?: string;
}

export interface ScoreSubmitResponse {
  entry_id: string;
  rank: number | null;
  validation_status: ValidationStatus;
}
