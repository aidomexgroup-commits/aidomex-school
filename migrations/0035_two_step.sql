-- Two-step sign-in for school accounts.
--
-- Additive: nothing is dropped or renamed. Undo: docs/iam/undo/0035_two_step.undo.sql.

-- A new authenticator waits here until its first code is confirmed, so the one in
-- use keeps working until then.
ALTER TABLE platform_users ADD COLUMN mfa_pending_secret TEXT;
-- How the second step of this sign-in was given: totp or recovery. Empty: it was not.
ALTER TABLE auth_sessions ADD COLUMN mfa_method TEXT;
-- Set when the device was connected from a sign-in with a second step.
ALTER TABLE sync_devices ADD COLUMN two_step_at TEXT;

-- Only keyed hashes. The codes themselves are shown once.
CREATE TABLE IF NOT EXISTS mfa_recovery_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  used_at TEXT,
  UNIQUE (user_id, code_hash)
);

-- A sign-in whose first step is done. It is not a session and opens nothing.
CREATE TABLE IF NOT EXISTS mfa_challenges (
  id TEXT PRIMARY KEY,             -- SHA-256 of the token held by the browser
  user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
  first_step TEXT NOT NULL,        -- password, email_code
  tenant_slug TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_mfa_challenges_user ON mfa_challenges(user_id);

-- Time to set up two-step for people who were working here before it was required.
-- The time starts at their first request that needs it (ends_at is empty until then).
-- Somebody without a row must set it up before the first school page opens.
CREATE TABLE IF NOT EXISTS mfa_grace (
  user_id TEXT PRIMARY KEY REFERENCES platform_users(id) ON DELETE CASCADE,
  ends_at TEXT
);
INSERT OR IGNORE INTO mfa_grace (user_id)
  SELECT DISTINCT user_id FROM memberships WHERE role NOT IN ('parent','student') AND status = 'active';
