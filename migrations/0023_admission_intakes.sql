-- Admission intakes (per school, per term/year)
CREATE TABLE IF NOT EXISTS admission_intakes (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  academic_year_id TEXT REFERENCES academic_years(id),
  term TEXT,
  open_date TEXT,
  close_date TEXT,
  capacity INTEGER,
  required_documents TEXT, -- JSON array of document type names
  entry_requirements TEXT, -- JSON object
  admission_fee REAL NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'UGX',
  status TEXT NOT NULL DEFAULT 'draft', -- draft, open, closed
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_admission_intakes_tenant ON admission_intakes(tenant_id);

-- Application documents (uploaded by applicants/parents)
CREATE TABLE IF NOT EXISTS application_documents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  applicant_id TEXT NOT NULL REFERENCES applicants(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  filename TEXT NOT NULL,
  size INTEGER NOT NULL DEFAULT 0,
  mime_type TEXT,
  status TEXT NOT NULL DEFAULT 'uploaded', -- uploaded, verified, rejected
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_application_documents_applicant ON application_documents(applicant_id);
CREATE INDEX IF NOT EXISTS idx_application_documents_tenant ON application_documents(tenant_id);

-- Add intake_id and parent linkage to applicants table
ALTER TABLE applicants ADD COLUMN intake_id TEXT REFERENCES admission_intakes(id);
ALTER TABLE applicants ADD COLUMN parent_user_id TEXT REFERENCES platform_users(id);
ALTER TABLE applicants ADD COLUMN admission_fee_paid INTEGER NOT NULL DEFAULT 0;
ALTER TABLE applicants ADD COLUMN admission_fee_intent_id TEXT REFERENCES payment_intents(id);
ALTER TABLE applicants ADD COLUMN documents_verified INTEGER NOT NULL DEFAULT 0;
ALTER TABLE applicants ADD COLUMN offer_accepted_at TEXT;
ALTER TABLE applicants ADD COLUMN registered_at TEXT;
ALTER TABLE applicants ADD COLUMN declined_reason TEXT;
ALTER TABLE applicants ADD COLUMN waitlisted_at TEXT;

CREATE INDEX IF NOT EXISTS idx_applicants_intake ON applicants(intake_id);
CREATE INDEX IF NOT EXISTS idx_applicants_parent ON applicants(parent_user_id);