-- Offline-first foundation: devices, change feed, idempotency, conflicts,
-- signed entitlement snapshots and the provisional offline payment ledger.
-- Extends the existing domain tables instead of duplicating them.

CREATE TABLE IF NOT EXISTS platform_keys (
  id TEXT PRIMARY KEY,
  public_key TEXT NOT NULL,
  private_key TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sync_devices (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT '',
  app_version TEXT NOT NULL DEFAULT '',
  device_key TEXT NOT NULL UNIQUE,
  token_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', -- active, revoked
  last_cursor INTEGER NOT NULL DEFAULT 0,
  registered_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_sync_devices_tenant ON sync_devices(tenant_id);

CREATE TABLE IF NOT EXISTS sync_events (
  cursor INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  operation TEXT NOT NULL DEFAULT 'upsert',
  version INTEGER NOT NULL DEFAULT 1,
  payload TEXT NOT NULL,
  device_id TEXT,
  event_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sync_events_tenant_cursor ON sync_events(tenant_id, cursor);

CREATE TABLE IF NOT EXISTS sync_inbox (
  event_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  device_id TEXT,
  entity_type TEXT,
  entity_id TEXT,
  status TEXT NOT NULL,
  result TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sync_conflicts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  event_id TEXT,
  device_id TEXT,
  status TEXT NOT NULL DEFAULT 'open', -- open, resolved
  fields TEXT,
  reason TEXT,
  local_payload TEXT NOT NULL,
  server_payload TEXT,
  base_payload TEXT,
  resolution TEXT,
  resolved_payload TEXT,
  resolved_by TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_sync_conflicts_tenant ON sync_conflicts(tenant_id, status);

-- Locally collected fee payments. They stay 'provisional' until an authorised
-- user reconciles them; they never modify gateway payment_intents or invoices.
CREATE TABLE IF NOT EXISTS offline_payment_records (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  amount REAL NOT NULL CHECK (amount >= 0),
  currency TEXT NOT NULL DEFAULT 'UGX',
  method TEXT NOT NULL,
  reference TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'provisional', -- provisional, reconciled, reversed
  device_id TEXT,
  received_by TEXT,
  receipt_no TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_offline_payments_ref ON offline_payment_records(tenant_id, reference) WHERE reference <> '';

-- Versioning for conflict detection on existing tables.
ALTER TABLE students ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE students ADD COLUMN updated_at TEXT;
ALTER TABLE students ADD COLUMN sync_device_id TEXT;
ALTER TABLE attendance ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE attendance ADD COLUMN updated_at TEXT;
ALTER TABLE attendance ADD COLUMN device_id TEXT;
ALTER TABLE assessment_results ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE assessment_results ADD COLUMN updated_at TEXT;
ALTER TABLE assessment_results ADD COLUMN device_id TEXT;
ALTER TABLE subscriptions ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE subscriptions ADD COLUMN updated_at TEXT;
ALTER TABLE subscriptions ADD COLUMN billing TEXT NOT NULL DEFAULT 'termly';
ALTER TABLE subscriptions ADD COLUMN price_per_student_term REAL;

-- Three per-student packages (UGX per active student per term). The legacy
-- starter/growth/enterprise rows stay for existing tenants and email plans.
INSERT OR IGNORE INTO platform_plans (id, name, price, currency, max_students, modules) VALUES
  ('plan_basic', 'Basic', 350, 'UGX', NULL, '["students","staff","attendance","assessments","reports","fees"]'),
  ('plan_standard', 'Standard', 700, 'UGX', NULL, '["students","staff","attendance","assessments","reports","fees","admissions","grading","finance","communications","school_email"]'),
  ('plan_advanced', 'Advanced', 1000, 'UGX', NULL, '{"all":true}');
