-- BL-005d: GDPR account deletion requests (7-day soft delete window)

CREATE TABLE IF NOT EXISTS gdpr_delete_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending_soft'
    CHECK (status IN ('pending_soft', 'cancelled', 'completed')),
  reason TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  scheduled_hard_delete_at TIMESTAMPTZ NOT NULL,
  cancelled_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_gdpr_delete_pending_user
  ON gdpr_delete_requests (user_id)
  WHERE status = 'pending_soft';

CREATE INDEX IF NOT EXISTS idx_gdpr_delete_scheduled
  ON gdpr_delete_requests (scheduled_hard_delete_at)
  WHERE status = 'pending_soft';
