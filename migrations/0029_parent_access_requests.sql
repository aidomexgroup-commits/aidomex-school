-- 0029: requests from parents to be linked to a child.
-- A request grants nothing. The school decides each one (Stage 4).
-- The child reference is stored as typed; it is never checked while the parent
-- waits, so the reply cannot tell whether the child exists.
-- Undo: docs/iam/undo/0029_parent_access_requests.undo.sql

CREATE TABLE IF NOT EXISTS parent_access_requests (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
  child_reference TEXT NOT NULL,
  child_name TEXT NOT NULL,
  parent_name TEXT NOT NULL,
  relationship TEXT NOT NULL,
  phone TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  guardian_id TEXT,
  decided_by TEXT,
  decided_at TEXT,
  decision_reason TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_parent_requests_school ON parent_access_requests (tenant_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_parent_requests_user ON parent_access_requests (user_id, created_at);
-- Sending the same request twice keeps one waiting row.
CREATE UNIQUE INDEX IF NOT EXISTS idx_parent_requests_waiting
  ON parent_access_requests (tenant_id, user_id, child_reference COLLATE NOCASE) WHERE status = 'pending';
