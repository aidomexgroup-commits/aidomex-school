-- 0034: real user monitoring.
-- Undo: docs/command/undo/0034_monitoring.undo.sql

-- One row for each page view, slow or failed request, or error. No names, no
-- accounts, no schools, no internet addresses, no page contents. Rows are
-- deleted after 30 days.
CREATE TABLE IF NOT EXISTS rum_events (
  id INTEGER PRIMARY KEY,
  at TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('view','api','error')),
  page TEXT NOT NULL,
  -- Random, made by the browser and replaced every day.
  visitor TEXT,
  release TEXT NOT NULL,
  device TEXT NOT NULL,
  browser TEXT NOT NULL,
  country TEXT NOT NULL,
  load_ms INTEGER,
  lcp_ms INTEGER,
  inp_ms INTEGER,
  cls REAL,
  calls INTEGER,
  route TEXT,
  status INTEGER,
  duration_ms INTEGER,
  ref TEXT,
  name TEXT,
  message TEXT,
  source TEXT,
  -- 1: sent with a support ticket, so it is not part of the sample.
  reported INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_rum_events_kind ON rum_events (kind, at);
CREATE INDEX IF NOT EXISTS idx_rum_events_at ON rum_events (at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_rum_events_ref ON rum_events (ref) WHERE ref IS NOT NULL;

-- One row. Off until an owner turns it on, after the policy texts are updated.
CREATE TABLE IF NOT EXISTS monitor_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  is_on INTEGER NOT NULL DEFAULT 0,
  sample_percent INTEGER NOT NULL DEFAULT 50 CHECK (sample_percent BETWEEN 1 AND 100),
  max_lcp_ms INTEGER NOT NULL DEFAULT 4000,
  max_inp_ms INTEGER NOT NULL DEFAULT 500,
  max_error_percent REAL NOT NULL DEFAULT 5,
  max_api_fail_percent REAL NOT NULL DEFAULT 2,
  min_views INTEGER NOT NULL DEFAULT 20,
  checked_at TEXT
);
INSERT OR IGNORE INTO monitor_settings (id) VALUES (1);

CREATE TABLE IF NOT EXISTS monitor_alerts (
  id TEXT PRIMARY KEY,
  measure TEXT NOT NULL CHECK (measure IN ('lcp','inp','errors','api')),
  value REAL NOT NULL,
  max_value REAL NOT NULL,
  views INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_monitor_alerts_open ON monitor_alerts (measure) WHERE ended_at IS NULL;

ALTER TABLE support_tickets ADD COLUMN error_ref TEXT;
