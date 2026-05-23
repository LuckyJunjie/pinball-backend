import type { AuthUser, LeaderboardEntry, Profile } from "./types.ts";
import type { Replay } from "./replay_types.ts";
import type { SaveGetResponse } from "./save_types.ts";

export type GdprDeleteStatus = "pending_soft" | "cancelled" | "completed";

export interface GdprExportResponse {
  exported_at: string;
  user: AuthUser;
  profile: Profile | null;
  save: SaveGetResponse;
  leaderboard_entries: LeaderboardEntry[];
  replays: Array<Omit<Replay, "storage_key">>;
}

export interface GdprDeleteRequestInput {
  confirm: boolean;
  reason?: string;
}

export interface GdprDeleteRequestResponse {
  ok: true;
  status: GdprDeleteStatus;
  requested_at: string;
  scheduled_hard_delete_at: string;
  message: string;
}

export interface GdprDeleteStatusResponse {
  status: GdprDeleteStatus;
  requested_at: string;
  scheduled_hard_delete_at: string | null;
  cancelled_at: string | null;
  completed_at: string | null;
}

export const GDPR_SOFT_DELETE_DAYS = 7;

export const GDPR_DELETE_SCHEDULED_MESSAGE =
  "Account scheduled for deletion in 7 days. POST /v1/me/delete/cancel to abort before the deadline.";

export function scheduledHardDeleteAt(from: Date = new Date()): string {
  const scheduled = new Date(from.getTime() + GDPR_SOFT_DELETE_DAYS * 24 * 60 * 60 * 1000);
  return scheduled.toISOString();
}
