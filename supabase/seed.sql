-- Staging seed data (BL-002)

INSERT INTO leaderboard_boards (id, alias, name, map_id, mode, replay_required, opens_at)
VALUES
  ('global_classic', NULL, 'Global Classic', 'classic_default', 'classic', true, now()),
  ('global_level', NULL, 'Global Level Mode', NULL, 'level', true, now()),
  ('weekly_2026_w20', NULL, 'Weekly Classic 2026 W20', 'classic_default', 'classic', true, now())
ON CONFLICT (id) DO NOTHING;

INSERT INTO feature_flags (key, enabled, value) VALUES
  ('leaderboard_submit_enabled', false, 'null'::jsonb),
  ('replay_upload_enabled', false, 'null'::jsonb),
  ('cloud_save_upload_enabled', true, 'null'::jsonb),
  ('cloud_save_download_enabled', true, 'null'::jsonb),
  ('registration_enabled', true, 'null'::jsonb),
  ('maintenance_mode', false, 'null'::jsonb),
  ('email_verification_enforced', false, 'null'::jsonb),
  ('password_reset_enabled', true, 'null'::jsonb),
  ('gdpr_export_enabled', true, 'null'::jsonb),
  ('gdpr_delete_enabled', true, 'null'::jsonb),
  ('admin_api_enabled', true, 'null'::jsonb),
  ('admin_mutations_enabled', false, 'null'::jsonb),
  ('privacy_consent_enforced', true, 'null'::jsonb)
ON CONFLICT (key) DO NOTHING;

INSERT INTO server_config (key, value) VALUES
  ('max_replays_per_user', '50'::jsonb),
  ('max_replay_size_kb', '512'::jsonb),
  ('score_submit_rate_limit_per_hour', '10'::jsonb),
  ('replay_upload_rate_limit_per_hour', '20'::jsonb),
  ('score_hash_pepper', '"staging-dev-pepper-change-in-prod"'::jsonb),
  ('save_upload_rate_limit_per_hour', '60'::jsonb),
  ('password_reset_rate_limit_per_hour', '3'::jsonb),
  ('environment', '"staging"'::jsonb),
  ('ops_gate_checklist', (SELECT jsonb_agg(x) FROM (
    SELECT jsonb_build_object(
      'id', 'audit_log_enforced',
      'label', 'Audit log enforced on admin mutations',
      'required', true,
      'completed', true,
      'completed_at', null,
      'completed_by', null,
      'notes', 'Shipped with BL-013b'
    ) AS x
  ) t)),
  ('current_tos_version', '"2026-05-01"'::jsonb),
  ('current_privacy_version', '"2026-05-01"'::jsonb),
  ('tos_url', '"https://pinball.example/tos"'::jsonb),
  ('privacy_url', '"https://pinball.example/privacy"'::jsonb),
  ('current_weekly_board_id', '"weekly_2026_w20"'::jsonb)
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

INSERT INTO score_validation_rules (map_id, mode, max_score, replay_required) VALUES
  ('classic_default', 'classic', 99999999, true)
ON CONFLICT (map_id) DO NOTHING;

UPDATE client_version_policy SET
  min_supported_client_version = '1.1.0',
  recommended_client_version = '1.2.0',
  blocked_client_versions = '[]'::jsonb,
  updated_at = now()
WHERE id = 1;
