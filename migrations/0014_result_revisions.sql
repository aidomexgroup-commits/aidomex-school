CREATE TABLE IF NOT EXISTS result_revisions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  result_id TEXT NOT NULL REFERENCES assessment_results(id) ON DELETE CASCADE,
  original_raw_mark REAL,
  original_percentage REAL,
  original_grade TEXT,
  original_comment TEXT,
  corrected_raw_mark REAL,
  corrected_percentage REAL,
  corrected_grade TEXT,
  corrected_comment TEXT,
  reason TEXT NOT NULL,
  corrected_by TEXT REFERENCES platform_users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_resultrev_tenant ON result_revisions(tenant_id);