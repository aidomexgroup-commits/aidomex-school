-- Phase 2 academic operations

CREATE TABLE IF NOT EXISTS timetables (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  day_of_week INTEGER NOT NULL, -- 0=Mon..6=Sun
  period INTEGER NOT NULL,
  subject_id TEXT REFERENCES subjects(id),
  teacher_user_id TEXT REFERENCES platform_users(id),
  room TEXT,
  start_time TEXT,
  end_time TEXT,
  is_break INTEGER NOT NULL DEFAULT 0,
  is_assembly INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_timetables_tenant ON timetables(tenant_id);
CREATE INDEX IF NOT EXISTS idx_timetables_class ON timetables(class_id);

CREATE TABLE IF NOT EXISTS schemes_of_work (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  class_id TEXT REFERENCES classes(id),
  subject_id TEXT REFERENCES subjects(id),
  term_id TEXT REFERENCES terms(id),
  academic_year_id TEXT REFERENCES academic_years(id),
  title TEXT NOT NULL,
  description TEXT,
  created_by TEXT REFERENCES platform_users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_schemes_tenant ON schemes_of_work(tenant_id);

CREATE TABLE IF NOT EXISTS lesson_plans (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  scheme_id TEXT REFERENCES schemes_of_work(id) ON DELETE CASCADE,
  class_id TEXT REFERENCES classes(id),
  subject_id TEXT REFERENCES subjects(id),
  teacher_user_id TEXT REFERENCES platform_users(id),
  title TEXT NOT NULL,
  topic TEXT,
  subtopic TEXT,
  objectives TEXT,
  competencies TEXT,
  resources TEXT,
  activities TEXT,
  planned_date TEXT,
  status TEXT NOT NULL DEFAULT 'draft', -- draft, approved, completed
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_lessons_tenant ON lesson_plans(tenant_id);
CREATE INDEX IF NOT EXISTS idx_lessons_scheme ON lesson_plans(scheme_id);

CREATE TABLE IF NOT EXISTS lesson_completions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lesson_plan_id TEXT NOT NULL REFERENCES lesson_plans(id) ON DELETE CASCADE,
  completed_date TEXT NOT NULL,
  notes TEXT,
  recorded_by TEXT REFERENCES platform_users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_lessoncomp_tenant ON lesson_completions(tenant_id);

CREATE TABLE IF NOT EXISTS lesson_attendance (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  lesson_plan_id TEXT NOT NULL REFERENCES lesson_plans(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  status TEXT NOT NULL, -- present, absent, late, excused
  recorded_by TEXT REFERENCES platform_users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(tenant_id, lesson_plan_id, student_id, date)
);
CREATE INDEX IF NOT EXISTS idx_lessonatt_tenant ON lesson_attendance(tenant_id);