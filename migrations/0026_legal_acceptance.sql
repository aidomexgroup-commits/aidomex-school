-- Legal document versions, electronic acceptance audit trail and guardian consents.

CREATE TABLE IF NOT EXISTS legal_document_versions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL,
  version TEXT NOT NULL,
  effective_date TEXT NOT NULL,
  title TEXT NOT NULL,
  is_current INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(document_id, version)
);

CREATE INDEX IF NOT EXISTS idx_legal_doc_versions_doc ON legal_document_versions(document_id, is_current);

CREATE TABLE IF NOT EXISTS legal_acceptances (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES platform_users(id) ON DELETE CASCADE,
  tenant_id TEXT REFERENCES tenants(id) ON DELETE SET NULL,
  document_id TEXT NOT NULL,
  document_version TEXT NOT NULL,
  accepted_at TEXT NOT NULL,
  acceptance_method TEXT NOT NULL DEFAULT 'web_checkbox',
  consent_reference TEXT,
  session_id TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_legal_accept_user ON legal_acceptances(user_id, document_id);
CREATE INDEX IF NOT EXISTS idx_legal_accept_tenant ON legal_acceptances(tenant_id, document_id);

-- Institution-controlled parental/guardian consent requests for learner data.
CREATE TABLE IF NOT EXISTS guardian_consents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id TEXT REFERENCES students(id) ON DELETE SET NULL,
  guardian_name TEXT NOT NULL,
  guardian_email TEXT,
  guardian_phone TEXT,
  token_hash TEXT NOT NULL,
  document_id TEXT NOT NULL DEFAULT 'child_data',
  document_version TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending, granted, declined, revoked
  consent_reference TEXT,
  requested_by TEXT REFERENCES platform_users(id),
  accepted_at TEXT,
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_guardian_consents_tenant ON guardian_consents(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_guardian_consents_token ON guardian_consents(token_hash);

INSERT OR IGNORE INTO legal_document_versions (id, document_id, version, effective_date, title, is_current) VALUES
  ('ldv_terms_1_0', 'terms', '1.0', '2026-12-22', 'Terms and Conditions', 1),
  ('ldv_privacy_1_0', 'privacy', '1.0', '2026-12-22', 'Privacy Policy', 1),
  ('ldv_service_1_0', 'service_agreement', '1.0', '2026-12-22', 'School Service Agreement', 1),
  ('ldv_dpa_1_0', 'dpa', '1.0', '2026-12-22', 'Data Processing Agreement', 1),
  ('ldv_use_1_0', 'acceptable_use', '1.0', '2026-12-22', 'Acceptable Use Policy', 1),
  ('ldv_child_1_0', 'child_data', '1.0', '2026-12-22', 'Child and Learner Data Protection Notice', 1),
  ('ldv_cookie_1_0', 'cookie', '1.0', '2026-12-22', 'Cookie Policy', 1),
  ('ldv_support_1_0', 'support', '1.0', '2026-12-22', 'Support and Service Availability Policy', 1);
