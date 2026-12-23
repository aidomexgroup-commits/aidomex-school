-- Access foundation for the school portals (Stage 2).
--
-- Additive: no table or column is dropped or renamed. Undo steps are in
-- docs/iam/undo/0028_access_foundation.undo.sql. That file must stay outside
-- migrations/, because every .sql file in this folder is applied.

-- 1. Membership: who changed the status, when and why.
--    status is one of: invited, pending, active, suspended, revoked.
ALTER TABLE memberships ADD COLUMN status_reason TEXT;
ALTER TABLE memberships ADD COLUMN status_changed_by TEXT;
ALTER TABLE memberships ADD COLUMN status_changed_at TEXT;

-- 2. Guardian links must be approved by the school before they open anything.
--    Every existing link starts as 'pending': until now an email match was enough.
--    link_status is one of: pending, approved, rejected, revoked.
ALTER TABLE guardians ADD COLUMN link_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE guardians ADD COLUMN link_decided_by TEXT;
ALTER TABLE guardians ADD COLUMN link_decided_at TEXT;
ALTER TABLE guardians ADD COLUMN link_reason TEXT;
CREATE INDEX IF NOT EXISTS idx_guardians_user_link ON guardians(tenant_id, user_id, link_status);
CREATE INDEX IF NOT EXISTS idx_class_subjects_teacher ON class_subjects(tenant_id, teacher_user_id);

-- 3. Permissions. Every row added or removed is recorded here first, so the
--    undo restores exactly what was there before.
CREATE TABLE IF NOT EXISTS iam_0028_changes (
  change TEXT NOT NULL,
  source TEXT NOT NULL,
  role TEXT NOT NULL,
  permission TEXT NOT NULL,
  PRIMARY KEY (source, role, permission)
);

INSERT INTO iam_0028_changes (change, source, role, permission)
WITH wanted(code) AS (VALUES
    ('academics.classes.write'),
    ('subjects.write'),
    ('timetable.write'),
    ('curriculum.map.write'),
    ('academics.read'),
    ('lessons.write'),
    ('attendance.read'),
    ('attendance.correct'),
    ('attendance.approve'),
    ('grading.read'),
    ('assessment.publish'),
    ('students.class.write'),
    ('students.delete'),
    ('guardians.read'),
    ('guardians.write'),
    ('admissions.read'),
    ('admissions.write'),
    ('discipline.read'),
    ('discipline.write'),
    ('welfare.read'),
    ('welfare.write'),
    ('studentlife.read'),
    ('studentlife.write'),
    ('library.write'),
    ('transport.write'),
    ('boarding.write'),
    ('health.write'),
    ('fees.read'),
    ('fees.schedule.write'),
    ('invoices.write'),
    ('payments.refund'),
    ('payments.config'),
    ('finance.approve'),
    ('payroll.prepare'),
    ('hr.read'),
    ('hr.write'),
    ('announcements.write'),
    ('announcements.manage'),
    ('messages.send'),
    ('analytics.read'),
    ('legal.manage'),
    ('tenant.branding.write'),
    ('members.owners'),
    ('portal.parent'),
    ('portal.student')
)
SELECT 'added', 'permission_catalog', '', code FROM wanted
 WHERE code NOT IN (SELECT code FROM permission_catalog);

INSERT OR IGNORE INTO permission_catalog (code, category, description, sensitive) VALUES
  ('academics.classes.write','Academics','Create classes, streams and calendar events, and assign teachers to classes',0),
  ('subjects.write','Academics','Create and change subjects',0),
  ('timetable.write','Academics','Create and change the timetable',0),
  ('curriculum.map.write','Academics','Map curricula to classes',0),
  ('academics.read','Academics','View classes, subjects, timetable and teaching assignments',0),
  ('lessons.write','Teaching','Plan lessons and schemes of work for assigned classes',0),
  ('attendance.read','Teaching','View attendance',0),
  ('attendance.correct','Teaching','Correct attendance',0),
  ('attendance.approve','Teaching','Approve attendance',0),
  ('grading.read','Teaching','View assessments, results and report cards',0),
  ('assessment.publish','Teaching','Approve, publish and correct results',1),
  ('students.class.write','Students','Add and update learners in assigned classes only',0),
  ('students.delete','Students','Remove learner records',1),
  ('guardians.read','Students','View guardian contacts and links',1),
  ('guardians.write','Students','Add and remove guardians',1),
  ('admissions.read','Admissions','View applications and enquiries',1),
  ('admissions.write','Admissions','Process applications and enquiries',1),
  ('discipline.read','Student life','View discipline records',1),
  ('discipline.write','Student life','Record discipline incidents',1),
  ('welfare.read','Student life','View welfare referrals',1),
  ('welfare.write','Student life','Make welfare referrals',1),
  ('studentlife.read','Student life','View prefects, sports and clubs',0),
  ('studentlife.write','Student life','Manage prefects, sports and clubs',0),
  ('library.write','Library','Manage books and loans',0),
  ('transport.write','Transport','Manage vehicles, routes and allocations',0),
  ('boarding.write','Boarding','Manage houses, rooms and beds',0),
  ('health.write','Health','Record health visits and conditions',1),
  ('fees.read','Finance','View fees, invoices and receipts',1),
  ('fees.schedule.write','Finance','Create fee schedules',1),
  ('invoices.write','Finance','Create invoices and payment requests',1),
  ('payments.refund','Finance','Request refunds',1),
  ('payments.config','Finance','Configure payment collection',1),
  ('finance.approve','Finance','Approve refunds and expenditure',1),
  ('payroll.prepare','Finance','Prepare payroll',1),
  ('hr.read','Workforce','View contracts and leave',1),
  ('hr.write','Workforce','Manage contracts and leave',1),
  ('announcements.write','Communication','Publish announcements',0),
  ('announcements.manage','Communication','Remove announcements',0),
  ('messages.send','Communication','Send messages',0),
  ('analytics.read','Analytics','View whole-school figures',1),
  ('legal.manage','Platform','View legal acceptances and request consents',1),
  ('tenant.branding.write','Platform','Update school branding',0),
  ('members.owners','Organisation','Appoint, change or remove school owners',1),
  ('portal.parent','Portal','View own approved children',0),
  ('portal.student','Portal','View own student record',0);

-- Owners hold every school permission; administrators all but appointing owners.
-- This matches what their routes already allowed. Portal permissions are for the
-- person's own children or own record, so they are not part of it.
INSERT INTO iam_0028_changes (change, source, role, permission)
SELECT 'added', 'role_permissions', r.role, p.code
  FROM permission_catalog p
  JOIN (SELECT 'owner' AS role UNION ALL SELECT 'admin') r
 WHERE p.code NOT LIKE 'portal.%'
   AND NOT (r.role = 'admin' AND p.code = 'members.owners')
   AND NOT EXISTS (SELECT 1 FROM role_permissions x WHERE x.role = r.role AND x.permission = p.code);

INSERT INTO iam_0028_changes (change, source, role, permission)
WITH wanted(role, permission) AS (VALUES
    ('teacher','academics.read'),
    ('teacher','lessons.write'),
    ('teacher','attendance.read'),
    ('teacher','grading.read'),
    ('teacher','students.class.write'),
    ('teacher','announcements.write'),
    ('teacher','discipline.read'),
    ('teacher','discipline.write'),
    ('teacher','welfare.write'),
    ('teacher','studentlife.read'),
    ('teacher','studentlife.write'),
    ('teacher','library.read'),
    ('bursar','academics.read'),
    ('bursar','analytics.read'),
    ('bursar','fees.read'),
    ('bursar','fees.schedule.write'),
    ('parent','portal.parent'),
    ('student','portal.student')
)
SELECT 'added', 'role_permissions', w.role, w.permission FROM wanted w
 WHERE NOT EXISTS (SELECT 1 FROM role_permissions x WHERE x.role = w.role AND x.permission = w.permission);

INSERT INTO iam_0028_changes (change, source, role, permission)
WITH wanted(role, permission) AS (VALUES
    ('hod','academics.read'),
    ('hod','lessons.write'),
    ('hod','attendance.read'),
    ('hod','grading.read'),
    ('hod','students.class.write'),
    ('subject_coordinator','academics.read'),
    ('subject_coordinator','lessons.write'),
    ('subject_coordinator','attendance.read'),
    ('subject_coordinator','grading.read'),
    ('subject_coordinator','students.class.write'),
    ('class_teacher','academics.read'),
    ('class_teacher','lessons.write'),
    ('class_teacher','attendance.read'),
    ('class_teacher','grading.read'),
    ('class_teacher','students.class.write'),
    ('assistant_teacher','academics.read'),
    ('assistant_teacher','lessons.write'),
    ('assistant_teacher','attendance.read'),
    ('assistant_teacher','grading.read'),
    ('assistant_teacher','students.class.write'),
    ('guardian','portal.parent'),
    ('librarian','library.write'),
    ('library_assistant','library.write'),
    ('nurse','health.write'),
    ('medical_officer','health.write'),
    ('transport_officer','transport.write'),
    ('boarding_master','boarding.write'),
    ('counsellor','welfare.read'),
    ('counsellor','welfare.write'),
    ('counsellor','discipline.read'),
    ('student_affairs_officer','boarding.write'),
    ('student_affairs_officer','studentlife.read'),
    ('student_affairs_officer','studentlife.write'),
    ('student_affairs_officer','discipline.read'),
    ('student_affairs_officer','discipline.write'),
    ('sports_coach','studentlife.read'),
    ('sports_coach','studentlife.write'),
    ('clubs_coordinator','studentlife.read'),
    ('clubs_coordinator','studentlife.write'),
    ('front_desk','admissions.read'),
    ('external_auditor','fees.read')
)
SELECT 'added', 'role_catalog_permissions', w.role, w.permission FROM wanted w
 WHERE EXISTS (SELECT 1 FROM role_catalog c WHERE c.code = w.role)
   AND NOT EXISTS (SELECT 1 FROM role_catalog_permissions x WHERE x.role_code = w.role AND x.permission = w.permission);

-- Teachers could assign themselves to any class and edit any timetable, and
-- parents and students held whole-school read permissions.
INSERT INTO iam_0028_changes (change, source, role, permission)
SELECT 'removed', 'role_permissions', role, permission FROM role_permissions
 WHERE (role = 'teacher' AND permission IN ('academics.classes.write','timetable.write'))
    OR (role IN ('parent','student') AND permission IN ('students.read','reports.view'));

INSERT INTO iam_0028_changes (change, source, role, permission)
SELECT 'removed', 'role_catalog_permissions', role_code, permission FROM role_catalog_permissions
 WHERE (role_code IN ('teacher','hod','subject_coordinator','class_teacher','assistant_teacher') AND permission IN ('academics.classes.write','timetable.write'))
    OR (role_code IN ('parent','guardian','student') AND permission IN ('students.read','reports.view'));

INSERT INTO role_permissions (role, permission)
SELECT role, permission FROM iam_0028_changes WHERE change = 'added' AND source = 'role_permissions';
INSERT INTO role_catalog_permissions (role_code, permission)
SELECT role, permission FROM iam_0028_changes WHERE change = 'added' AND source = 'role_catalog_permissions';
DELETE FROM role_permissions WHERE EXISTS (
  SELECT 1 FROM iam_0028_changes c WHERE c.change = 'removed' AND c.source = 'role_permissions'
     AND c.role = role_permissions.role AND c.permission = role_permissions.permission);
DELETE FROM role_catalog_permissions WHERE EXISTS (
  SELECT 1 FROM iam_0028_changes c WHERE c.change = 'removed' AND c.source = 'role_catalog_permissions'
     AND c.role = role_catalog_permissions.role_code AND c.permission = role_catalog_permissions.permission);
