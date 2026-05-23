-- BL-002: Initial schema for Pinball Backend v1
-- Reference: pinball-experience/docs/backend/server-design.md §4.2

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Profiles (extends auth.users)
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name VARCHAR(20) NOT NULL,
  tos_version VARCHAR(32),
  privacy_version VARCHAR(32),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Leaderboard boards
CREATE TABLE IF NOT EXISTS leaderboard_boards (
  id VARCHAR(64) PRIMARY KEY,
  alias VARCHAR(64),
  name VARCHAR(128) NOT NULL,
  map_id VARCHAR(64),
  mode VARCHAR(32) NOT NULL DEFAULT 'classic',
  replay_required BOOLEAN NOT NULL DEFAULT false,
  opens_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closes_at TIMESTAMPTZ
);

-- Leaderboard entries
CREATE TABLE IF NOT EXISTS leaderboard_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  board_id VARCHAR(64) NOT NULL REFERENCES leaderboard_boards(id),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  run_id UUID NOT NULL,
  initials CHAR(3) NOT NULL,
  score BIGINT NOT NULL,
  character_key VARCHAR(32) NOT NULL,
  map_id VARCHAR(64) NOT NULL,
  replay_id UUID,
  replay_required BOOLEAN NOT NULL DEFAULT false,
  score_hash TEXT,
  client_build TEXT,
  content_hash TEXT,
  validation_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (validation_status IN ('pending', 'accepted', 'rejected', 'suspicious')),
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, board_id, run_id)
);

CREATE INDEX IF NOT EXISTS idx_lb_board_score
  ON leaderboard_entries (board_id, score DESC, submitted_at ASC);
CREATE INDEX IF NOT EXISTS idx_lb_user
  ON leaderboard_entries (user_id, submitted_at DESC);

-- Replays metadata
CREATE TABLE IF NOT EXISTS replays (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  run_id UUID NOT NULL,
  storage_key TEXT NOT NULL,
  size_bytes INT NOT NULL DEFAULT 0,
  map_id VARCHAR(64) NOT NULL,
  duration_ms INT NOT NULL DEFAULT 0,
  engine_version VARCHAR(32),
  content_version VARCHAR(32),
  score_claim BIGINT,
  input_hash TEXT,
  canonical_hash TEXT,
  validation_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (validation_status IN ('pending', 'accepted', 'rejected', 'suspicious')),
  visibility TEXT NOT NULL DEFAULT 'private'
    CHECK (visibility IN ('public', 'unlisted', 'private')),
  share_token VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_replays_user ON replays (user_id, created_at DESC);

-- Cloud saves
CREATE TABLE IF NOT EXISTS player_saves (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  schema_version INT NOT NULL DEFAULT 1,
  save_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  revision BIGINT NOT NULL DEFAULT 1,
  etag VARCHAR(64) NOT NULL DEFAULT 'rev-1',
  device_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS save_revisions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  revision BIGINT NOT NULL,
  save_data JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_save_revisions_user
  ON save_revisions (user_id, created_at DESC);

-- Admin / LiveOps (BL-011a, BL-018)
CREATE TABLE IF NOT EXISTS admin_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  role VARCHAR(32) NOT NULL DEFAULT 'viewer',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS admin_roles (
  role VARCHAR(32) PRIMARY KEY,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID REFERENCES admin_users(id),
  action VARCHAR(64) NOT NULL,
  target_type VARCHAR(32) NOT NULL,
  target_id VARCHAR(128) NOT NULL,
  before_value JSONB,
  after_value JSONB,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS feature_flags (
  key VARCHAR(128) PRIMARY KEY,
  enabled BOOLEAN NOT NULL DEFAULT false,
  value JSONB,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS server_config (
  key VARCHAR(128) PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS score_validation_rules (
  map_id VARCHAR(64) PRIMARY KEY,
  mode VARCHAR(32) NOT NULL DEFAULT 'classic',
  max_score BIGINT NOT NULL,
  replay_required BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS client_version_policy (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  min_supported_client_version VARCHAR(32) NOT NULL DEFAULT '1.0.0',
  recommended_client_version VARCHAR(32) NOT NULL DEFAULT '1.1.0',
  blocked_client_versions JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS abuse_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  target_type VARCHAR(32) NOT NULL,
  target_id VARCHAR(128) NOT NULL,
  reason_code VARCHAR(32) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'open',
  assigned_admin_id UUID REFERENCES admin_users(id),
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS moderation_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id UUID REFERENCES admin_users(id),
  target_type VARCHAR(32) NOT NULL,
  target_id VARCHAR(128) NOT NULL,
  action VARCHAR(32) NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Rate limit buckets (BL-011a)
CREATE TABLE IF NOT EXISTS rate_limit_buckets (
  bucket_key TEXT PRIMARY KEY,
  count INT NOT NULL DEFAULT 0,
  window_start TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO admin_roles (role, description) VALUES
  ('viewer', 'Read-only dashboards'),
  ('support', 'Password reset and GDPR export'),
  ('moderator', 'Ban and content moderation'),
  ('liveops', 'Feature flags and config'),
  ('developer', 'Staging logs read-only'),
  ('super_admin', 'Destructive admin actions')
ON CONFLICT (role) DO NOTHING;

INSERT INTO client_version_policy (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
