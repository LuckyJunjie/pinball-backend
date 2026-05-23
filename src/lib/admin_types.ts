import type { LeaderboardEntry, Profile } from "./types.ts";
import type { Replay } from "./replay_types.ts";
import type { SaveGetResponse } from "./save_types.ts";
import type { GdprDeleteStatusResponse } from "./gdpr_types.ts";

export type AdminRole =
  | "viewer"
  | "support"
  | "moderator"
  | "liveops"
  | "developer"
  | "super_admin";

export interface AdminUser {
  id: string;
  auth_user_id: string;
  role: AdminRole;
  created_at: string;
}

export interface AdminAuditLogEntry {
  id: string;
  admin_id: string | null;
  action: string;
  target_type: string;
  target_id: string;
  before_value: Record<string, unknown> | null;
  after_value: Record<string, unknown> | null;
  reason: string | null;
  created_at: string;
}

export interface AdminDashboardMetrics {
  total_users: number;
  total_leaderboard_entries: number;
  total_replays: number;
  pending_gdpr_deletions: number;
  open_abuse_reports: number;
}

export interface AdminPlayerSummary {
  user_id: string;
  email: string;
  display_name: string | null;
  created_at: string;
  email_verified: boolean;
}

export interface AdminPlayerDetail {
  user: AdminPlayerSummary;
  profile: Profile | null;
  save: SaveGetResponse;
  recent_entries: LeaderboardEntry[];
  replay_count: number;
  gdpr_status: GdprDeleteStatusResponse | null;
}

export interface AdminBoardEntriesResponse {
  board_id: string;
  entries: LeaderboardEntry[];
  pagination: { limit: number; offset: number; total: number };
}

export interface AdminReplayDetailResponse {
  replay: Omit<Replay, "storage_key">;
  download_available: boolean;
}

export interface AdminAuditLogResponse {
  entries: AdminAuditLogEntry[];
  pagination: { limit: number; offset: number; total: number };
}

const ROLE_RANK: Record<AdminRole, number> = {
  viewer: 1,
  support: 2,
  moderator: 3,
  liveops: 4,
  developer: 4,
  super_admin: 5,
};

export function adminRoleAtLeast(role: AdminRole, minimum: AdminRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}
