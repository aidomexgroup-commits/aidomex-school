-- Admissions
CREATE TABLE IF NOT EXISTS applicants (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  date_of_birth TEXT,
  gender TEXT,
  applying_for_class TEXT,
  guardian_name TEXT,
  guardian_phone TEXT,
  guardian_email TEXT,
  status TEXT NOT NULL DEFAULT 'submitted', -- submitted, under_review, offered, accepted, rejected, enrolled
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Curriculum engine (versioned, no hardcoded content)
CREATE TABLE IF NOT EXISTS curriculum_jurisdictions (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE, -- e.g. UG
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS curriculum_frameworks (
  id TEXT PRIMARY KEY,
  jurisdiction_id TEXT NOT NULL REFERENCES curriculum_jurisdictions(id),
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  effective_from TEXT,
  source_org TEXT,
  source_title TEXT,
  source_url TEXT,
  approval_status TEXT NOT NULL DEFAULT 'draft', -- draft, approved, deprecated
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(jurisdiction_id, name, version)
);

CREATE TABLE IF NOT EXISTS curriculum_levels (
  id TEXT PRIMARY KEY,
  framework_id TEXT NOT NULL REFERENCES curriculum_frameworks(id) ON DELETE CASCADE,
  code TEXT NOT NULL, -- P1, S1, etc.
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS curriculum_subjects (
  id TEXT PRIMARY KEY,
  framework_id TEXT NOT NULL REFERENCES curriculum_frameworks(id) ON DELETE CASCADE,
  level_id TEXT REFERENCES curriculum_levels(id),
  name TEXT NOT NULL,
  code TEXT
);

CREATE TABLE IF NOT EXISTS curriculum_strands (
  id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL REFERENCES curriculum_subjects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS curriculum_outcomes (
  id TEXT PRIMARY KEY,
  strand_id TEXT NOT NULL REFERENCES curriculum_strands(id) ON DELETE CASCADE,
  code TEXT,
  description TEXT NOT NULL,
  outcome_type TEXT NOT NULL DEFAULT 'knowledge' -- knowledge, skill, competency, value
);

CREATE TABLE IF NOT EXISTS curriculum_competencies (
  id TEXT PRIMARY KEY,
  framework_id TEXT NOT NULL REFERENCES curriculum_frameworks(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  definition TEXT
);

CREATE TABLE IF NOT EXISTS outcome_competencies (
  outcome_id TEXT NOT NULL REFERENCES curriculum_outcomes(id) ON DELETE CASCADE,
  competency_id TEXT NOT NULL REFERENCES curriculum_competencies(id) ON DELETE CASCADE,
  PRIMARY KEY(outcome_id, competency_id)
);

-- School-specific curriculum mapping
CREATE TABLE IF NOT EXISTS school_curriculum_maps (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  framework_id TEXT NOT NULL REFERENCES curriculum_frameworks(id),
  class_id TEXT REFERENCES classes(id),
  subject_id TEXT REFERENCES subjects(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Learner competency evidence (portfolio foundation)
CREATE TABLE IF NOT EXISTS learner_competency_evidence (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  outcome_id TEXT NOT NULL REFERENCES curriculum_outcomes(id),
  evidence_type TEXT NOT NULL, -- observation, project, test, practical, portfolio
  description TEXT,
  rating TEXT,
  assessor_user_id TEXT REFERENCES platform_users(id),
  recorded_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_applicants_tenant ON applicants(tenant_id);
CREATE INDEX IF NOT EXISTS idx_lce_tenant ON learner_competency_evidence(tenant_id);
CREATE INDEX IF NOT EXISTS idx_lce_student ON learner_competency_evidence(student_id);
CREATE INDEX IF NOT EXISTS idx_scm_tenant ON school_curriculum_maps(tenant_id);

-- Seed Uganda jurisdiction (no curriculum content)
INSERT OR IGNORE INTO curriculum_jurisdictions (id, code, name) VALUES ('jur_ug', 'UG', 'Uganda');
