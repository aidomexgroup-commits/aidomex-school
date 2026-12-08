-- Grading, assessment and reporting foundation

CREATE TABLE IF NOT EXISTS grading_schemes (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  education_level TEXT,
  effective_from TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_gradeschemes_tenant ON grading_schemes(tenant_id);

CREATE TABLE IF NOT EXISTS grade_boundaries (
  id TEXT PRIMARY KEY,
  scheme_id TEXT NOT NULL REFERENCES grading_schemes(id) ON DELETE CASCADE,
  min_score REAL NOT NULL,
  max_score REAL NOT NULL,
  grade TEXT NOT NULL,
  descriptor TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS assessments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  academic_year_id TEXT REFERENCES academic_years(id),
  term_id TEXT REFERENCES terms(id),
  class_id TEXT REFERENCES classes(id),
  stream_id TEXT REFERENCES streams(id),
  subject_id TEXT REFERENCES subjects(id),
  teacher_user_id TEXT REFERENCES platform_users(id),
  curriculum_framework_id TEXT REFERENCES curriculum_frameworks(id),
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'continuous', -- continuous, midterm, endterm, mock, practical, oral, project, etc.
  max_marks REAL NOT NULL DEFAULT 100,
  weight REAL NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft', -- draft, open, submitted, approved, published
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_assessments_tenant ON assessments(tenant_id);

CREATE TABLE IF NOT EXISTS assessment_results (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  assessment_id TEXT NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  raw_mark REAL,
  percentage REAL,
  grade TEXT,
  status TEXT NOT NULL DEFAULT 'draft', -- draft, submitted, approved, published
  teacher_comment TEXT,
  recorded_by TEXT REFERENCES platform_users(id),
  recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, assessment_id, student_id)
);
CREATE INDEX IF NOT EXISTS idx_results_tenant ON assessment_results(tenant_id);

CREATE TABLE IF NOT EXISTS result_approvals (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  assessment_id TEXT REFERENCES assessments(id) ON DELETE CASCADE,
  report_card_id TEXT,
  stage TEXT NOT NULL, -- teacher, hod, dos, headteacher
  status TEXT NOT NULL DEFAULT 'pending', -- pending, approved, rejected
  approver_user_id TEXT REFERENCES platform_users(id),
  comments TEXT,
  approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_approvals_tenant ON result_approvals(tenant_id);

CREATE TABLE IF NOT EXISTS report_cards (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  academic_year_id TEXT REFERENCES academic_years(id),
  term_id TEXT REFERENCES terms(id),
  class_id TEXT REFERENCES classes(id),
  grading_scheme_id TEXT REFERENCES grading_schemes(id),
  status TEXT NOT NULL DEFAULT 'draft', -- draft, approved, published
  generated_at TEXT NOT NULL DEFAULT (datetime('now')),
  generated_by TEXT REFERENCES platform_users(id),
  template_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_reportcards_tenant ON report_cards(tenant_id);

CREATE TABLE IF NOT EXISTS student_progression (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  from_class_id TEXT REFERENCES classes(id),
  to_class_id TEXT REFERENCES classes(id),
  academic_year_id TEXT REFERENCES academic_years(id),
  decision TEXT NOT NULL DEFAULT 'pending', -- promoted, repeated, transferred, pending
  approved_by TEXT REFERENCES platform_users(id),
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_progression_tenant ON student_progression(tenant_id);

-- Exam management
CREATE TABLE IF NOT EXISTS exam_timetables (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  academic_year_id TEXT REFERENCES academic_years(id),
  term_id TEXT REFERENCES terms(id),
  title TEXT NOT NULL,
  start_date TEXT,
  end_date TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_examtt_tenant ON exam_timetables(tenant_id);

CREATE TABLE IF NOT EXISTS exam_entries (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  exam_timetable_id TEXT NOT NULL REFERENCES exam_timetables(id) ON DELETE CASCADE,
  class_id TEXT REFERENCES classes(id),
  subject_id TEXT REFERENCES subjects(id),
  date TEXT,
  start_time TEXT,
  end_time TEXT,
  room TEXT,
  invigilator_user_id TEXT REFERENCES platform_users(id)
);
CREATE INDEX IF NOT EXISTS idx_examentries_tenant ON exam_entries(tenant_id);