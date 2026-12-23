-- 0033: warnings, limits, suspensions and appeals for accounts and schools.
-- Undo: docs/command/undo/0033_moderation.undo.sql

-- Limited means read only: signing in and reading work, changes are refused.
ALTER TABLE platform_users ADD COLUMN limited_at TEXT;
ALTER TABLE tenants ADD COLUMN limited_at TEXT;
-- What a suspended school goes back to (trial or active).
ALTER TABLE tenants ADD COLUMN status_before_suspension TEXT;

-- Everything staff did to an account or a school. Rows are never deleted.
CREATE TABLE IF NOT EXISTS moderation_actions (
  id TEXT PRIMARY KEY,
  target_type TEXT NOT NULL CHECK (target_type IN ('user','school')),
  target_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('warn','limit','suspend','reinstate','sign_out','listing_hidden','listing_approved')),
  -- The person or school concerned reads this.
  reason TEXT NOT NULL,
  -- 'requested' waits for a second person and has no effect yet.
  status TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('requested','done','refused')),
  actor_id TEXT NOT NULL,
  confirmed_by TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  -- Set when a limit, suspension or hidden page no longer applies.
  lifted_at TEXT,
  seen_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_moderation_target ON moderation_actions (target_type, target_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_moderation_requested ON moderation_actions (target_type, target_id, kind) WHERE status = 'requested';

-- One appeal for each action.
CREATE TABLE IF NOT EXISTS moderation_appeals (
  action_id TEXT PRIMARY KEY REFERENCES moderation_actions(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted','refused')),
  answer TEXT,
  decided_by TEXT,
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_moderation_appeals_status ON moderation_appeals (status, created_at);
