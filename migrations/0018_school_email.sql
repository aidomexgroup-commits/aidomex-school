-- Centralized multi-tenant email for BIG SCHOOLS.
--
-- Every school owns departmental identities under the single central domain
-- (admissions.cleverbrains@bigschools.space) rather than a Cloudflare email
-- domain or DNS zone per school. All school-owned rows carry school_id so the
-- API can scope every read and write to the authenticated tenant.
--
-- This migration is additive: no existing table, column or row is modified
-- destructively.

-- Permanent, immutable email slug. Display names may change; this may not.
ALTER TABLE tenants ADD COLUMN email_slug TEXT;

UPDATE tenants SET email_slug = slug WHERE email_slug IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tenants_email_slug ON tenants(email_slug);

CREATE TABLE IF NOT EXISTS school_email_departments (
  id            TEXT PRIMARY KEY,
  school_id     TEXT NOT NULL REFERENCES tenants(id),
  code          TEXT NOT NULL,
  display_name  TEXT NOT NULL,
  description   TEXT,
  sort_order    INTEGER NOT NULL DEFAULT 0,
  enabled       INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (school_id, code)
);

CREATE TABLE IF NOT EXISTS school_email_addresses (
  id            TEXT PRIMARY KEY,
  school_id     TEXT NOT NULL REFERENCES tenants(id),
  department_id TEXT REFERENCES school_email_departments(id),
  local_part    TEXT NOT NULL,
  address       TEXT NOT NULL,
  display_name  TEXT NOT NULL,
  reply_to      TEXT,
  status        TEXT NOT NULL DEFAULT 'active',
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (address),
  UNIQUE (school_id, local_part)
);

CREATE INDEX IF NOT EXISTS idx_school_email_addresses_school
  ON school_email_addresses(school_id, status);

CREATE TABLE IF NOT EXISTS school_email_messages (
  id                TEXT PRIMARY KEY,
  school_id         TEXT NOT NULL REFERENCES tenants(id),
  address_id        TEXT REFERENCES school_email_addresses(id),
  department_id     TEXT REFERENCES school_email_departments(id),
  direction         TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
  thread_id         TEXT NOT NULL,
  provider_message_id TEXT,
  rfc_message_id    TEXT,
  in_reply_to       TEXT,
  references_json   TEXT,
  from_address      TEXT NOT NULL,
  from_name         TEXT,
  to_json           TEXT NOT NULL,
  cc_json           TEXT,
  subject           TEXT,
  snippet           TEXT,
  body_text         TEXT,
  body_html         TEXT,
  status            TEXT NOT NULL DEFAULT 'new',
  assigned_user_id  TEXT REFERENCES platform_users(id),
  read_at           TEXT,
  received_at       TEXT NOT NULL DEFAULT (datetime('now')),
  sent_at           TEXT,
  created_at        TEXT NOT NULL DEFAULT (datetime('now')),
  -- Idempotency: the same provider delivery must never be stored twice.
  dedupe_key        TEXT NOT NULL UNIQUE
);

CREATE INDEX IF NOT EXISTS idx_school_email_messages_inbox
  ON school_email_messages(school_id, direction, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_school_email_messages_thread
  ON school_email_messages(school_id, thread_id, received_at);
CREATE INDEX IF NOT EXISTS idx_school_email_messages_department
  ON school_email_messages(school_id, department_id, direction);

CREATE TABLE IF NOT EXISTS school_email_attachments (
  id           TEXT PRIMARY KEY,
  school_id    TEXT NOT NULL REFERENCES tenants(id),
  message_id   TEXT NOT NULL REFERENCES school_email_messages(id),
  filename     TEXT NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes   INTEGER NOT NULL DEFAULT 0,
  r2_key       TEXT NOT NULL,
  content_id   TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (r2_key)
);

CREATE INDEX IF NOT EXISTS idx_school_email_attachments_message
  ON school_email_attachments(school_id, message_id);

CREATE TABLE IF NOT EXISTS school_email_delivery_events (
  id                  TEXT PRIMARY KEY,
  school_id           TEXT NOT NULL REFERENCES tenants(id),
  message_id          TEXT REFERENCES school_email_messages(id),
  provider_message_id TEXT,
  event               TEXT NOT NULL,
  reason              TEXT,
  created_at          TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_school_email_delivery_events_message
  ON school_email_delivery_events(school_id, message_id, created_at);

CREATE TABLE IF NOT EXISTS school_email_forwarding_rules (
  id          TEXT PRIMARY KEY,
  school_id   TEXT NOT NULL REFERENCES tenants(id),
  address_id  TEXT NOT NULL REFERENCES school_email_addresses(id),
  to_email    TEXT NOT NULL,
  enabled     INTEGER NOT NULL DEFAULT 1,
  created_by  TEXT REFERENCES platform_users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (address_id, to_email)
);

-- Staff explicitly granted access to a department's correspondence.
CREATE TABLE IF NOT EXISTS school_email_department_members (
  id            TEXT PRIMARY KEY,
  school_id     TEXT NOT NULL REFERENCES tenants(id),
  department_id TEXT NOT NULL REFERENCES school_email_departments(id),
  user_id       TEXT NOT NULL REFERENCES platform_users(id),
  can_send      INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (school_id, department_id, user_id)
);

-- Which departmental addresses a subscription plan may provision.
CREATE TABLE IF NOT EXISTS school_email_plan_departments (
  plan_id         TEXT NOT NULL,
  department_code TEXT NOT NULL,
  PRIMARY KEY (plan_id, department_code)
);

INSERT OR IGNORE INTO school_email_plan_departments (plan_id, department_code) VALUES
  ('plan_starter', 'info'),
  ('plan_starter', 'admissions'),
  ('plan_starter', 'accounts'),
  ('plan_starter', 'support'),
  ('plan_standard', 'info'),
  ('plan_standard', 'admissions'),
  ('plan_standard', 'accounts'),
  ('plan_standard', 'support'),
  ('plan_standard', 'headteacher'),
  ('plan_standard', 'hr'),
  ('plan_standard', 'academics'),
  ('plan_premium', 'info'),
  ('plan_premium', 'admissions'),
  ('plan_premium', 'accounts'),
  ('plan_premium', 'support'),
  ('plan_premium', 'headteacher'),
  ('plan_premium', 'hr'),
  ('plan_premium', 'academics'),
  ('plan_premium', 'exams');
