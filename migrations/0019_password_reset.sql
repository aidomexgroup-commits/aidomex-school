-- Password recovery: single-use, short-lived reset tokens and an explicit
-- account status column. Additive only; existing users and hashes are untouched.

ALTER TABLE platform_users ADD COLUMN status TEXT NOT NULL DEFAULT 'active';

-- Only a SHA-256 hash of the reset token is stored. The raw token exists once,
-- in the email link, and is never logged.
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  requested_ip_hash TEXT
);
CREATE INDEX IF NOT EXISTS idx_password_reset_user ON password_reset_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_password_reset_expires ON password_reset_tokens(expires_at);
