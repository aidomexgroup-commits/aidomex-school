-- Phase 3 school operations (library, discipline, welfare)

-- Library sections
CREATE TABLE IF NOT EXISTS library_sections (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_libsections_tenant ON library_sections(tenant_id);

-- Books (catalogue)
CREATE TABLE IF NOT EXISTS library_books (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  section_id TEXT REFERENCES library_sections(id),
  title TEXT NOT NULL,
  author TEXT,
  isbn TEXT,
  publisher TEXT,
  category TEXT,
  total_copies INTEGER NOT NULL DEFAULT 1,
  available_copies INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_libbooks_tenant ON library_books(tenant_id);

-- Book copies
CREATE TABLE IF NOT EXISTS library_copies (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  book_id TEXT NOT NULL REFERENCES library_books(id) ON DELETE CASCADE,
  accession_no TEXT NOT NULL,
  condition TEXT NOT NULL DEFAULT 'good',
  status TEXT NOT NULL DEFAULT 'available', -- available, issued, lost, damaged
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, accession_no)
);
CREATE INDEX IF NOT EXISTS idx_libcopies_tenant ON library_copies(tenant_id);

-- Circulation
CREATE TABLE IF NOT EXISTS library_loans (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  copy_id TEXT NOT NULL REFERENCES library_copies(id) ON DELETE CASCADE,
  borrower_type TEXT NOT NULL, -- student, staff
  borrower_id TEXT NOT NULL,
  issued_at TEXT NOT NULL DEFAULT (datetime('now')),
  due_date TEXT NOT NULL,
  returned_at TEXT,
  fine_amount REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'issued' -- issued, returned, overdue, lost
);
CREATE INDEX IF NOT EXISTS idx_libloans_tenant ON library_loans(tenant_id);

-- Discipline incidents
CREATE TABLE IF NOT EXISTS discipline_incidents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  reported_by TEXT REFERENCES platform_users(id),
  incident_type TEXT NOT NULL,
  description TEXT,
  severity TEXT NOT NULL DEFAULT 'minor', -- minor, major, critical
  status TEXT NOT NULL DEFAULT 'reported', -- reported, under_review, resolved, appealed
  occurred_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_discipline_tenant ON discipline_incidents(tenant_id);

-- Welfare referrals
CREATE TABLE IF NOT EXISTS welfare_referrals (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  referred_by TEXT REFERENCES platform_users(id),
  category TEXT NOT NULL, -- counselling, health, safeguarding, academic
  summary TEXT,
  status TEXT NOT NULL DEFAULT 'open', -- open, in_progress, closed
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_welfare_tenant ON welfare_referrals(tenant_id);

-- Prefect positions
CREATE TABLE IF NOT EXISTS prefect_appointments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  position TEXT NOT NULL,
  term_id TEXT REFERENCES terms(id),
  academic_year_id TEXT REFERENCES academic_years(id),
  status TEXT NOT NULL DEFAULT 'active',
  appointed_at TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_prefects_tenant ON prefect_appointments(tenant_id);