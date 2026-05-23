export type ValidationStatus = "pending" | "accepted" | "rejected" | "suspicious";

export interface Profile {
  id: string;
  display_name: string;
  tos_version: string | null;
  privacy_version: string | null;
  is_banned?: boolean;
  ban_reason?: string | null;
  banned_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeaderboardBoard {
  id: string;
  alias: string | null;
  name: string;
  map_id: string | null;
  mode: string;
  replay_required: boolean;
  opens_at: string;
  closes_at: string | null;
}

export interface LeaderboardEntry {
  id: string;
  board_id: string;
  user_id: string;
  run_id: string;
  initials: string;
  score: number;
  character_key: string;
  map_id: string;
  replay_id: string | null;
  replay_required: boolean;
  validation_status: ValidationStatus;
  submitted_at: string;
}

export interface FeatureFlag {
  key: string;
  enabled: boolean;
  value: unknown;
  updated_at: string;
}

export interface ServerConfigEntry {
  key: string;
  value: unknown;
  updated_at: string;
}

export interface ScoreValidationRule {
  map_id: string;
  mode: string;
  max_score: number;
  replay_required: boolean;
  updated_at: string;
}

export interface ClientVersionPolicy {
  min_supported_client_version: string;
  recommended_client_version: string;
  blocked_client_versions: string[];
  updated_at: string;
}

export interface AuthUser {
  id: string;
  email: string;
  email_verified: boolean;
}

export interface AuthSession {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user: AuthUser;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export interface HealthResponse {
  status: "ok" | "degraded";
  version: string;
  environment: string;
  checks: {
    database: "ok" | "error";
    storage: "ok" | "skipped";
  };
}

export interface PublicConfigResponse {
  feature_flags: Record<string, boolean>;
  client_version_policy: ClientVersionPolicy;
  maintenance_mode: boolean;
  legal: {
    tos_url: string;
    privacy_url: string;
    current_tos_version: string;
    current_privacy_version: string;
  };
}

export interface BoardListResponse {
  boards: LeaderboardBoard[];
}

export interface BoardTopResponse {
  board_id: string;
  entries: Array<{
    rank: number;
    initials: string;
    score: number;
    character_key: string;
    map_id: string;
    submitted_at: string;
  }>;
  pagination: {
    limit: number;
    offset: number;
    total: number;
  };
}

export interface AuthSessionResponse {
  session: AuthSession;
}

export interface AuthMeResponse {
  user: AuthUser;
  profile: Profile | null;
}
