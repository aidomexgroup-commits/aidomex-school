-- 0030: platform staff (separate from school roles) and command center sessions.
-- Undo: docs/command/undo/0030_command_center.undo.sql

CREATE TABLE IF NOT EXISTS platform_staff (
  user_id TEXT PRIMARY KEY REFERENCES platform_users(id),
  role TEXT NOT NULL CHECK (role IN ('owner','support','moderator','monitoring')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','removed')),
  granted_by TEXT NOT NULL,
  granted_at TEXT NOT NULL,
  changed_by TEXT,
  changed_at TEXT
);

-- One row per opened command center session. Only a hash of the cookie is kept.
CREATE TABLE IF NOT EXISTS command_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
  auth_session_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_command_sessions_user ON command_sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs (action, created_at);

-- The last accepted two-step time window, so a code works once.
ALTER TABLE platform_users ADD COLUMN mfa_last_step INTEGER;

-- 0002_seed.sql created an administrator whose password is printed in the source
-- code. If that password was never changed it stops working here. The account
-- stays, and can still sign in with a code sent to its own email address.
UPDATE platform_users SET password_hash = '!passwordless'
 WHERE id = 'usr_superadmin' AND password_hash = 'pbkdf2$100000$c3bb99f35b472c05226b123330599a6b$3559ed1fe10a2916c889690d07cca677ff50d502d521f661721be4203315ed98';
UPDATE auth_sessions SET revoked_at = datetime('now')
 WHERE user_id = 'usr_superadmin' AND revoked_at IS NULL
   AND EXISTS (SELECT 1 FROM platform_users WHERE id = 'usr_superadmin' AND password_hash = '!passwordless');
