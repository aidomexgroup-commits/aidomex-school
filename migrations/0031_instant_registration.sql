-- 0031: public listings need a moderator, and unusual sign-ups can be reviewed.
-- Undo: docs/command/undo/0031_instant_registration.undo.sql

-- tenants.is_public_listing stays the only switch that makes a page public.
-- From now on it is turned on by approval, not by the school itself.
ALTER TABLE tenants ADD COLUMN listing_review TEXT NOT NULL DEFAULT 'none'
  CHECK (listing_review IN ('none','pending','approved','declined'));
ALTER TABLE tenants ADD COLUMN listing_requested_at TEXT;
ALTER TABLE tenants ADD COLUMN listing_reviewed_at TEXT;
ALTER TABLE tenants ADD COLUMN listing_review_reason TEXT;

-- Schools that are public today stay public.
UPDATE tenants SET listing_review = 'approved' WHERE is_public_listing = 1;
CREATE INDEX IF NOT EXISTS idx_tenants_listing_review ON tenants (listing_review, listing_requested_at);

-- One row per reason. A flag never blocks anybody: a person decides.
CREATE TABLE IF NOT EXISTS signup_flags (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
  tenant_id TEXT REFERENCES tenants(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  detail TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','fine','problem')),
  created_at TEXT NOT NULL,
  decided_by TEXT,
  decided_at TEXT,
  note TEXT
);
CREATE INDEX IF NOT EXISTS idx_signup_flags_status ON signup_flags (status, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_signup_flags_open
  ON signup_flags (user_id, COALESCE(tenant_id, ''), reason) WHERE status = 'open';
