-- Passwordless email authentication: hashed email OTP challenges, rate limits
-- and revocable server-side sessions.
--
-- Additive only. Existing accounts, memberships, invitations and school records
-- are untouched; password sign-in keeps working for every existing user.

ALTER TABLE platform_users ADD COLUMN email_verified_at TEXT;
ALTER TABLE platform_users ADD COLUMN last_login_at TEXT;

-- One row per delivered one-time code. The code itself is never stored: only an
-- HMAC of (challenge id, code) keyed with the server secret.
CREATE TABLE IF NOT EXISTS email_otp_challenges (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,                       -- normalised (lowercased)
  purpose TEXT NOT NULL DEFAULT 'login',     -- login | invitation
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL,
  request_ip_hash TEXT
);
CREATE INDEX IF NOT EXISTS idx_otp_email_created ON email_otp_challenges(email, created_at);
CREATE INDEX IF NOT EXISTS idx_otp_expires ON email_otp_challenges(expires_at);

-- Fixed-window counters. Keys are HMAC hashes so email addresses and IPs are
-- not stored in this table.
CREATE TABLE IF NOT EXISTS auth_rate_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0
);

-- Every passwordless sign-in gets its own revocable session, so logout and
-- administrative revocation take effect immediately instead of waiting for the
-- JWT to expire.
CREATE TABLE IF NOT EXISTS auth_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  user_agent_hash TEXT,
  ip_hash TEXT
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_expires ON auth_sessions(expires_at);

-- Audit trail of authentication events. Codes and tokens are never written here.
CREATE TABLE IF NOT EXISTS auth_events (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  email_hash TEXT,
  event TEXT NOT NULL,        -- otp_requested, otp_verified, otp_failed, otp_locked,
                              -- otp_rate_limited, session_revoked, invitation_accepted
  ip_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_auth_events_created ON auth_events(created_at);
