-- Phase 1 foundation additions

-- Streams within classes
CREATE TABLE IF NOT EXISTS streams (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  class_id TEXT REFERENCES classes(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  capacity INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_streams_tenant ON streams(tenant_id);

-- Departments
CREATE TABLE IF NOT EXISTS departments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  parent_department_id TEXT REFERENCES departments(id),
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_departments_tenant ON departments(tenant_id);

-- Positions / job titles
CREATE TABLE IF NOT EXISTS positions (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  department_id TEXT REFERENCES departments(id),
  name TEXT NOT NULL,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_positions_tenant ON positions(tenant_id);

-- Staff appointments (a staff member may hold multiple positions)
CREATE TABLE IF NOT EXISTS staff_appointments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  position_id TEXT NOT NULL REFERENCES positions(id) ON DELETE CASCADE,
  is_primary INTEGER NOT NULL DEFAULT 0,
  start_date TEXT,
  end_date TEXT,
  status TEXT NOT NULL DEFAULT 'active', -- active, ended
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_appointments_tenant ON staff_appointments(tenant_id);
CREATE INDEX IF NOT EXISTS idx_appointments_staff ON staff_appointments(staff_id);

-- Academic calendar events
CREATE TABLE IF NOT EXISTS academic_calendar_events (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  academic_year_id TEXT REFERENCES academic_years(id) ON DELETE CASCADE,
  term_id TEXT REFERENCES terms(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  event_type TEXT NOT NULL DEFAULT 'event', -- holiday, exam, meeting, assembly, sports, other
  start_date TEXT NOT NULL,
  end_date TEXT,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_calendarevents_tenant ON academic_calendar_events(tenant_id);

-- Student status history (transfers/promotions/repeat/withdrawal/graduation)
CREATE TABLE IF NOT EXISTS student_status_history (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  reason TEXT,
  changed_by TEXT REFERENCES platform_users(id),
  changed_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_statushistory_tenant ON student_status_history(tenant_id);
CREATE INDEX IF NOT EXISTS idx_statushistory_student ON student_status_history(student_id);

-- Restricted medical/welfare records
CREATE TABLE IF NOT EXISTS student_medical_records (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  condition TEXT NOT NULL,
  notes TEXT,
  recorded_by TEXT REFERENCES platform_users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_medical_tenant ON student_medical_records(tenant_id);
CREATE INDEX IF NOT EXISTS idx_medical_student ON student_medical_records(student_id);

-- Role permission templates (global, platform-managed)
CREATE TABLE IF NOT EXISTS role_permissions (
  role TEXT NOT NULL,
  permission TEXT NOT NULL,
  PRIMARY KEY (role, permission)
);

-- Seed baseline role permissions
INSERT OR IGNORE INTO role_permissions (role, permission) VALUES
  ('owner','tenant.read'),('owner','tenant.branding.write'),('owner','students.read'),('owner','students.write'),('owner','students.delete'),
  ('owner','attendance.mark'),('owner','attendance.correct'),('owner','attendance.approve'),
  ('owner','fees.schedule.write'),('owner','invoices.write'),('owner','payments.refund'),
  ('owner','academics.classes.write'),('owner','subjects.write'),('owner','timetable.write'),
  ('owner','curriculum.map.write'),('owner','assessment.enter'),('owner','assessment.moderate'),('owner','assessment.publish'),
  ('owner','reports.view'),('owner','reports.export'),('owner','staff.read'),('owner','staff.write'),('owner','payroll.prepare'),
  ('owner','announcements.write'),('owner','messages.send'),
  ('admin','tenant.read'),('admin','students.read'),('admin','students.write'),
  ('admin','attendance.mark'),('admin','attendance.correct'),
  ('admin','invoices.write'),('admin','academics.classes.write'),('admin','subjects.write'),
  ('admin','reports.view'),('admin','staff.read'),('admin','staff.write'),('admin','announcements.write'),
  ('teacher','students.read'),('teacher','attendance.mark'),('teacher','assessment.enter'),('teacher','reports.view'),
  ('bursar','invoices.write'),('bursar','payments.refund'),('bursar','reports.view'),('bursar','reports.export'),
  ('parent','students.read'),('parent','reports.view'),
  ('student','students.read');

-- Enrich students with stream + photo reference
ALTER TABLE students ADD COLUMN stream_id TEXT REFERENCES streams(id);
ALTER TABLE students ADD COLUMN photo_key TEXT;
ALTER TABLE students ADD COLUMN status_changed_at TEXT;

-- Enrich staff with employee number uniqueness helper index
CREATE INDEX IF NOT EXISTS idx_staff_employee_no ON staff(tenant_id, employee_no);