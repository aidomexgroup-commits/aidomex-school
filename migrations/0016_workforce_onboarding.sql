-- BIG SCHOOLS workforce, roles and institutional onboarding
-- Global catalogues are platform-managed; tenant tables hold per-school configuration.

-- ---------------------------------------------------------------------------
-- Global role catalogue
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS role_categories (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS role_catalog (
  code TEXT PRIMARY KEY,
  category_code TEXT NOT NULL REFERENCES role_categories(code),
  name TEXT NOT NULL,
  description TEXT,
  membership_role TEXT NOT NULL DEFAULT 'staff', -- maps to memberships.role for legacy RBAC
  default_scope TEXT NOT NULL DEFAULT 'tenant', -- tenant, campus, department, class, self
  is_system INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS permission_catalog (
  code TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  sensitive INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS role_catalog_permissions (
  role_code TEXT NOT NULL REFERENCES role_catalog(code) ON DELETE CASCADE,
  permission TEXT NOT NULL,
  PRIMARY KEY (role_code, permission)
);

-- ---------------------------------------------------------------------------
-- Tenant configuration: renames, deactivations and custom roles / job titles
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tenant_role_settings (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  role_code TEXT NOT NULL,
  display_name TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (tenant_id, role_code)
);

CREATE TABLE IF NOT EXISTS custom_roles (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  category_code TEXT NOT NULL REFERENCES role_categories(code),
  permissions_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (tenant_id, code)
);
CREATE INDEX IF NOT EXISTS idx_custom_roles_tenant ON custom_roles(tenant_id);

-- ---------------------------------------------------------------------------
-- Organisational units (campus > department > section > unit)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS org_units (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  campus_id TEXT REFERENCES campuses(id) ON DELETE SET NULL,
  parent_id TEXT REFERENCES org_units(id) ON DELETE CASCADE,
  unit_type TEXT NOT NULL DEFAULT 'department', -- campus, department, section, unit
  name TEXT NOT NULL,
  code TEXT,
  head_staff_id TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_org_units_tenant ON org_units(tenant_id);
CREATE INDEX IF NOT EXISTS idx_org_units_parent ON org_units(parent_id);

-- ---------------------------------------------------------------------------
-- Staff profile extensions
-- ---------------------------------------------------------------------------
ALTER TABLE staff ADD COLUMN category_code TEXT;
ALTER TABLE staff ADD COLUMN campus_id TEXT REFERENCES campuses(id);
ALTER TABLE staff ADD COLUMN department_id TEXT REFERENCES departments(id);
ALTER TABLE staff ADD COLUMN email TEXT;
ALTER TABLE staff ADD COLUMN phone TEXT;
ALTER TABLE staff ADD COLUMN date_of_birth TEXT;
ALTER TABLE staff ADD COLUMN gender TEXT;
ALTER TABLE staff ADD COLUMN national_id TEXT;
ALTER TABLE staff ADD COLUMN address TEXT;
ALTER TABLE staff ADD COLUMN photo_key TEXT;
ALTER TABLE staff ADD COLUMN employment_type TEXT NOT NULL DEFAULT 'permanent';
ALTER TABLE staff ADD COLUMN start_date TEXT;
ALTER TABLE staff ADD COLUMN end_date TEXT;
ALTER TABLE staff ADD COLUMN status TEXT NOT NULL DEFAULT 'active'; -- draft, pending_approval, active, suspended, exited
ALTER TABLE staff ADD COLUMN onboarding_status TEXT NOT NULL DEFAULT 'draft';
ALTER TABLE staff ADD COLUMN onboarding_pct REAL NOT NULL DEFAULT 0;
ALTER TABLE staff ADD COLUMN supervisor_staff_id TEXT REFERENCES staff(id);
ALTER TABLE staff ADD COLUMN notes TEXT;
ALTER TABLE staff ADD COLUMN updated_at TEXT NOT NULL DEFAULT (datetime('now'));

CREATE INDEX IF NOT EXISTS idx_staff_tenant_status ON staff(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_staff_tenant_campus ON staff(tenant_id, campus_id);
CREATE INDEX IF NOT EXISTS idx_staff_email ON staff(tenant_id, email);

CREATE TABLE IF NOT EXISTS staff_qualifications (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  qualification TEXT NOT NULL,
  institution TEXT,
  year_completed INTEGER,
  registration_body TEXT,
  registration_no TEXT,
  expires_on TEXT,
  verified INTEGER NOT NULL DEFAULT 0,
  verified_by TEXT REFERENCES platform_users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_staff_quals_tenant ON staff_qualifications(tenant_id);
CREATE INDEX IF NOT EXISTS idx_staff_quals_staff ON staff_qualifications(staff_id);

CREATE TABLE IF NOT EXISTS staff_emergency_contacts (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  relationship TEXT,
  phone TEXT NOT NULL,
  email TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_staff_emergency_tenant ON staff_emergency_contacts(tenant_id);

-- Private documents: R2 objects are never public; downloads go through the API.
CREATE TABLE IF NOT EXISTS staff_documents (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  file_name TEXT,
  content_type TEXT,
  size_bytes INTEGER,
  status TEXT NOT NULL DEFAULT 'pending', -- pending, verified, rejected
  verified_by TEXT REFERENCES platform_users(id),
  verified_at TEXT,
  rejection_reason TEXT,
  uploaded_by TEXT REFERENCES platform_users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_staff_docs_tenant ON staff_documents(tenant_id);
CREATE INDEX IF NOT EXISTS idx_staff_docs_staff ON staff_documents(staff_id);

-- Multiple system roles per person, scoped and time-bound.
CREATE TABLE IF NOT EXISTS staff_role_assignments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  role_code TEXT NOT NULL,
  scope_type TEXT NOT NULL DEFAULT 'tenant', -- tenant, campus, department, class, subject, self
  scope_id TEXT,
  details_json TEXT,
  starts_on TEXT,
  expires_on TEXT,
  status TEXT NOT NULL DEFAULT 'active', -- active, expired, revoked
  assigned_by TEXT REFERENCES platform_users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_staff_roles_tenant ON staff_role_assignments(tenant_id);
CREATE INDEX IF NOT EXISTS idx_staff_roles_staff ON staff_role_assignments(staff_id);
CREATE INDEX IF NOT EXISTS idx_staff_roles_code ON staff_role_assignments(tenant_id, role_code);

CREATE TABLE IF NOT EXISTS staff_invitations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id TEXT REFERENCES staff(id) ON DELETE SET NULL,
  email TEXT NOT NULL,
  phone TEXT,
  role_code TEXT,
  token_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending, accepted, revoked, expired
  invited_by TEXT REFERENCES platform_users(id),
  expires_at TEXT NOT NULL,
  accepted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_staff_invites_tenant ON staff_invitations(tenant_id);
CREATE INDEX IF NOT EXISTS idx_staff_invites_email ON staff_invitations(email);

CREATE TABLE IF NOT EXISTS onboarding_approvals (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  subject_type TEXT NOT NULL, -- staff, student, guardian, school
  subject_id TEXT NOT NULL,
  stage TEXT NOT NULL, -- document_verification, role_approval, final
  status TEXT NOT NULL DEFAULT 'pending', -- pending, approved, rejected
  notes TEXT,
  decided_by TEXT REFERENCES platform_users(id),
  decided_at TEXT,
  created_by TEXT REFERENCES platform_users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_approvals_tenant ON onboarding_approvals(tenant_id, status);

CREATE TABLE IF NOT EXISTS staff_transfers (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  staff_id TEXT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  from_campus_id TEXT,
  to_campus_id TEXT,
  from_department_id TEXT,
  to_department_id TEXT,
  effective_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending, approved, completed, cancelled
  reason TEXT,
  requested_by TEXT REFERENCES platform_users(id),
  approved_by TEXT REFERENCES platform_users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_transfers_tenant ON staff_transfers(tenant_id);

-- ---------------------------------------------------------------------------
-- Institutional onboarding wizard (save & resume)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS school_onboarding (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  current_section TEXT,
  sections_json TEXT NOT NULL DEFAULT '{}',
  readiness_pct REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'in_progress', -- in_progress, submitted, active
  submitted_at TEXT,
  activated_at TEXT,
  updated_by TEXT REFERENCES platform_users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ---------------------------------------------------------------------------
-- Seed: 26 standard role categories
-- ---------------------------------------------------------------------------
INSERT OR IGNORE INTO role_categories (code, name, sort_order) VALUES
  ('ownership','Ownership & Proprietorship',1),
  ('board','Board Governance',2),
  ('executive','Executive Leadership',3),
  ('administration','School Administration',4),
  ('academic_leadership','Academic Leadership',5),
  ('teaching','Teaching Personnel',6),
  ('student_affairs','Student Affairs & Welfare',7),
  ('guidance','Guidance, Counselling & Safeguarding',8),
  ('finance','Finance & Accounting',9),
  ('procurement','Procurement & Stores',10),
  ('hr','Human Resources',11),
  ('ict','ICT & Digital Operations',12),
  ('library','Library Services',13),
  ('laboratory','Laboratory & Workshop',14),
  ('medical','Medical & Health',15),
  ('boarding','Boarding & Accommodation',16),
  ('catering','Catering & Nutrition',17),
  ('transport','Transport & Logistics',18),
  ('security','Security & Facilities',19),
  ('maintenance','Maintenance & Sanitation',20),
  ('sports','Sports & Extracurricular',21),
  ('students','Students & Learners',22),
  ('parents','Parents & Guardians',23),
  ('alumni','Alumni',24),
  ('external','External Education Stakeholders',25),
  ('contractors','Contractors & Service Providers',26);

-- ---------------------------------------------------------------------------
-- Seed: standard role definitions
-- ---------------------------------------------------------------------------
INSERT OR IGNORE INTO role_catalog (code, category_code, name, description, membership_role, default_scope, sort_order) VALUES
  ('proprietor','ownership','Proprietor / School Owner','Ultimate owner of the institution.','owner','tenant',1),
  ('co_owner','ownership','Co-Owner / Shareholder','Part-owner or shareholder.','owner','tenant',2),
  ('board_chair','board','Board Chair','Leads the governing board.','owner','tenant',3),
  ('board_member','board','Board Member','Member of the governing board.','admin','tenant',4),
  ('board_secretary','board','Board Secretary','Secretary to the governing board.','admin','tenant',5),
  ('director','executive','Director / CEO','Executive head of the institution group.','owner','tenant',6),
  ('head_teacher','executive','Head Teacher / Principal','Executive head of the school.','admin','tenant',7),
  ('deputy_head','executive','Deputy Head Teacher','Deputy to the head teacher.','admin','tenant',8),
  ('school_administrator','administration','School Administrator','Runs day-to-day administration.','admin','tenant',9),
  ('registrar','administration','Registrar','Owns enrolment records and admissions.','admin','tenant',10),
  ('front_desk','administration','Front Desk Officer','Reception and enquiries.','staff','tenant',11),
  ('academic_director','academic_leadership','Director of Studies','Leads academic programmes.','admin','tenant',12),
  ('hod','academic_leadership','Head of Department','Leads a teaching department.','teacher','department',13),
  ('subject_coordinator','academic_leadership','Subject Coordinator','Coordinates a subject across classes.','teacher','department',14),
  ('teacher','teaching','Teacher','Teaches assigned classes and subjects.','teacher','class',15),
  ('class_teacher','teaching','Class Teacher','Responsible for an assigned class.','teacher','class',16),
  ('assistant_teacher','teaching','Assistant Teacher','Supports teaching assignments.','teacher','class',17),
  ('student_affairs_officer','student_affairs','Student Affairs Officer','Student welfare and conduct.','staff','tenant',18),
  ('career_advisor','guidance','Career Advisor','Career and higher-education guidance.','staff','tenant',19),
  ('counsellor','guidance','Counsellor','Guidance and counselling.','staff','tenant',20),
  ('safeguarding_lead','guidance','Safeguarding Lead','Child protection and safeguarding.','admin','tenant',21),
  ('bursar','finance','Bursar','Heads the finance office.','bursar','tenant',22),
  ('accountant','finance','Accountant','Accounting and reconciliation.','bursar','tenant',23),
  ('finance_officer','finance','Finance Officer','Fees and payments operations.','bursar','tenant',24),
  ('procurement_officer','procurement','Procurement Officer','Purchasing and supplier management.','staff','tenant',25),
  ('storekeeper','procurement','Storekeeper','Stores and inventory.','staff','tenant',26),
  ('hr_officer','hr','HR Officer','Human resources operations.','admin','tenant',27),
  ('ict_officer','ict','ICT Officer','ICT support and systems.','staff','tenant',28),
  ('system_administrator','ict','System Administrator','Administers school systems.','admin','tenant',29),
  ('librarian','library','Librarian','Library services and circulation.','staff','tenant',30),
  ('library_assistant','library','Library Assistant','Supports library operations.','staff','tenant',31),
  ('lab_technician','laboratory','Laboratory Technician','Laboratory and workshop support.','staff','tenant',32),
  ('nurse','medical','School Nurse','Clinical and health services.','staff','tenant',33),
  ('medical_officer','medical','Medical Officer','Clinical oversight.','staff','tenant',34),
  ('boarding_master','boarding','Boarding Master/Mistress','Heads boarding services.','staff','campus',35),
  ('dormitory_supervisor','boarding','Dormitory Supervisor','Supervises a boarding house.','staff','campus',36),
  ('catering_officer','catering','Catering Officer','Catering and nutrition.','staff','tenant',37),
  ('transport_officer','transport','Transport Officer','Transport operations.','staff','tenant',38),
  ('driver','transport','Driver','Vehicle and route assignment.','staff','self',39),
  ('security_officer','security','Security Officer','Security operations.','staff','campus',40),
  ('facilities_officer','security','Facilities Officer','Facilities management.','staff','tenant',41),
  ('maintenance_worker','maintenance','Maintenance Worker','Repairs and maintenance.','staff','campus',42),
  ('cleaner','maintenance','Cleaner / Sanitation','Sanitation and cleaning.','staff','campus',43),
  ('sports_coach','sports','Sports Coach','Sports and extracurricular coaching.','staff','tenant',44),
  ('clubs_coordinator','sports','Clubs Coordinator','Clubs and extracurricular activities.','staff','tenant',45),
  ('student','students','Student / Learner','Enrolled learner.','student','self',46),
  ('parent','parents','Parent','Parent of a learner.','parent','self',47),
  ('guardian','parents','Guardian','Legal or appointed guardian.','parent','self',48),
  ('alumnus','alumni','Alumni Member','Former student.','staff','self',49),
  ('education_official','external','Education Official','Ministry or regulator representative.','staff','tenant',50),
  ('external_auditor','external','External Auditor','Independent financial auditor.','staff','tenant',51),
  ('contractor','contractors','Contractor','External service provider.','staff','campus',52),
  ('vendor','contractors','Vendor','Goods or services supplier.','staff','self',53);

-- ---------------------------------------------------------------------------
-- Seed: permission catalogue
-- ---------------------------------------------------------------------------
INSERT OR IGNORE INTO permission_catalog (code, category, description, sensitive) VALUES
  ('tenant.read','Platform','View school profile',0),
  ('tenant.write','Platform','Update school profile and branding',0),
  ('org.read','Organisation','View organisational structure',0),
  ('org.write','Organisation','Manage campuses, departments, sections and units',0),
  ('roles.manage','Organisation','Create and configure roles and job titles',1),
  ('staff.read','Workforce','View staff directory and profiles',0),
  ('staff.write','Workforce','Create and update staff records',0),
  ('staff.delete','Workforce','Remove staff records',1),
  ('documents.read','Workforce','Download staff documents',1),
  ('documents.verify','Workforce','Verify or reject submitted documents',1),
  ('invitations.manage','Workforce','Invite and revoke staff access',0),
  ('approvals.decide','Workforce','Approve or reject onboarding',1),
  ('audit.read','Workforce','View administrative audit trails',1),
  ('students.read','Students','View learner records',0),
  ('students.write','Students','Create and update learner records',0),
  ('students.sensitive','Students','View confidential learner and health data',1),
  ('attendance.mark','Teaching','Mark attendance',0),
  ('assessment.enter','Teaching','Enter assessment results',0),
  ('assessment.moderate','Teaching','Moderate results',0),
  ('finance.read','Finance','View finance records',1),
  ('finance.write','Finance','Create invoices and record payments',1),
  ('payroll.read','Finance','View payroll',1),
  ('payroll.write','Finance','Prepare payroll',1),
  ('reports.view','Analytics','View reports and dashboards',0),
  ('reports.export','Analytics','Export reports',0),
  ('health.read','Health','Access restricted health records',1),
  ('boarding.read','Boarding','Access boarding records',0),
  ('transport.read','Transport','Access transport records',0),
  ('library.read','Library','Access library operations',0),
  ('lms.read','Learning','Access learning content',0),
  ('lms.write','Learning','Manage learning content',0),
  ('self.read','Self','View own profile and assignments',0),
  ('onboarding.manage','Onboarding','Run institutional onboarding',1);

-- Base permissions for every role.
INSERT OR IGNORE INTO role_catalog_permissions (role_code, permission)
  SELECT code, 'self.read' FROM role_catalog;

-- Legacy membership roles retain their existing permissions.
INSERT OR IGNORE INTO role_catalog_permissions (role_code, permission)
  SELECT r.code, rp.permission FROM role_catalog r JOIN role_permissions rp ON rp.role = r.membership_role;

-- Standard, non-sensitive operational permissions by role.
INSERT OR IGNORE INTO role_catalog_permissions (role_code, permission) VALUES
  ('proprietor','tenant.read'),('proprietor','org.read'),('proprietor','staff.read'),('proprietor','documents.read'),
  ('proprietor','students.read'),('proprietor','finance.read'),('proprietor','reports.view'),('proprietor','reports.export'),
  ('proprietor','roles.manage'),('proprietor','onboarding.manage'),('proprietor','approvals.decide'),
  ('co_owner','tenant.read'),('co_owner','org.read'),('co_owner','staff.read'),('co_owner','finance.read'),('co_owner','reports.view'),
  ('board_chair','tenant.read'),('board_chair','org.read'),('board_chair','staff.read'),('board_chair','finance.read'),('board_chair','reports.view'),
  ('board_member','tenant.read'),('board_member','org.read'),('board_member','reports.view'),
  ('board_secretary','tenant.read'),('board_secretary','org.read'),('board_secretary','reports.view'),
  ('director','tenant.read'),('director','tenant.write'),('director','org.read'),('director','org.write'),('director','staff.read'),('director','staff.write'),
  ('director','documents.read'),('director','documents.verify'),('director','approvals.decide'),('director','roles.manage'),('director','onboarding.manage'),
  ('director','students.read'),('director','students.sensitive'),('director','finance.read'),('director','reports.view'),('director','reports.export'),
  ('head_teacher','tenant.read'),('head_teacher','tenant.write'),('head_teacher','org.read'),('head_teacher','org.write'),('head_teacher','staff.read'),
  ('head_teacher','staff.write'),('head_teacher','documents.read'),('head_teacher','documents.verify'),('head_teacher','approvals.decide'),
  ('head_teacher','roles.manage'),('head_teacher','onboarding.manage'),('head_teacher','students.read'),('head_teacher','students.sensitive'),
  ('head_teacher','finance.read'),('head_teacher','reports.view'),('head_teacher','reports.export'),
  ('deputy_head','tenant.read'),('deputy_head','org.read'),('deputy_head','staff.read'),('deputy_head','staff.write'),('deputy_head','documents.read'),
  ('deputy_head','documents.verify'),('deputy_head','approvals.decide'),('deputy_head','students.read'),('deputy_head','reports.view'),
  ('school_administrator','tenant.read'),('school_administrator','org.read'),('school_administrator','org.write'),('school_administrator','staff.read'),
  ('school_administrator','staff.write'),('school_administrator','invitations.manage'),('school_administrator','documents.read'),('school_administrator','students.read'),
  ('registrar','tenant.read'),('registrar','org.read'),('registrar','students.read'),('registrar','students.write'),('registrar','documents.read'),
  ('front_desk','tenant.read'),('front_desk','students.read'),
  ('academic_director','tenant.read'),('academic_director','org.read'),('academic_director','staff.read'),('academic_director','students.read'),
  ('academic_director','assessment.moderate'),('academic_director','reports.view'),('academic_director','lms.read'),
  ('hod','staff.read'),('hod','students.read'),('hod','assessment.enter'),('hod','assessment.moderate'),('hod','reports.view'),('hod','lms.read'),
  ('subject_coordinator','students.read'),('subject_coordinator','assessment.enter'),('subject_coordinator','assessment.moderate'),('subject_coordinator','reports.view'),
  ('teacher','students.read'),('teacher','attendance.mark'),('teacher','assessment.enter'),('teacher','reports.view'),('teacher','lms.read'),('teacher','lms.write'),
  ('class_teacher','students.read'),('class_teacher','attendance.mark'),('class_teacher','assessment.enter'),('class_teacher','reports.view'),('class_teacher','lms.read'),
  ('assistant_teacher','students.read'),('assistant_teacher','attendance.mark'),('assistant_teacher','assessment.enter'),
  ('student_affairs_officer','students.read'),('student_affairs_officer','students.write'),('student_affairs_officer','boarding.read'),
  ('career_advisor','students.read'),('counsellor','students.read'),('counsellor','students.sensitive'),('safeguarding_lead','students.read'),
  ('safeguarding_lead','students.sensitive'),('safeguarding_lead','documents.read'),
  ('bursar','finance.read'),('bursar','finance.write'),('bursar','payroll.read'),('bursar','payroll.write'),('bursar','reports.view'),('bursar','reports.export'),
  ('accountant','finance.read'),('accountant','finance.write'),('accountant','reports.view'),
  ('finance_officer','finance.read'),('finance_officer','finance.write'),
  ('procurement_officer','finance.read'),('storekeeper','finance.read'),
  ('hr_officer','staff.read'),('hr_officer','staff.write'),('hr_officer','documents.read'),('hr_officer','invitations.manage'),('hr_officer','reports.view'),
  ('ict_officer','tenant.read'),('ict_officer','staff.read'),('system_administrator','tenant.read'),('system_administrator','staff.read'),('system_administrator','roles.manage'),
  ('librarian','library.read'),('librarian','students.read'),('library_assistant','library.read'),
  ('lab_technician','students.read'),('nurse','health.read'),('nurse','students.read'),('nurse','students.sensitive'),
  ('medical_officer','health.read'),('medical_officer','students.read'),('medical_officer','students.sensitive'),
  ('boarding_master','boarding.read'),('boarding_master','students.read'),('boarding_master','staff.read'),
  ('dormitory_supervisor','boarding.read'),('dormitory_supervisor','students.read'),
  ('catering_officer','boarding.read'),('transport_officer','transport.read'),('transport_officer','students.read'),('driver','transport.read'),
  ('security_officer','students.read'),('facilities_officer','org.read'),('maintenance_worker','org.read'),('cleaner','org.read'),
  ('sports_coach','students.read'),('clubs_coordinator','students.read'),
  ('education_official','org.read'),('external_auditor','finance.read');

-- ---------------------------------------------------------------------------
-- Grant the standard management permissions to the legacy roles.
-- ---------------------------------------------------------------------------
INSERT OR IGNORE INTO role_permissions (role, permission) VALUES
  ('owner','onboarding.manage'),('owner','roles.manage'),('owner','approvals.decide'),
  ('owner','documents.read'),('owner','documents.verify'),('owner','invitations.manage'),
  ('owner','org.write'),('owner','audit.read'),
  ('admin','onboarding.manage'),('admin','roles.manage'),('admin','approvals.decide'),
  ('admin','documents.read'),('admin','documents.verify'),('admin','invitations.manage'),
  ('admin','org.write'),('admin','audit.read'),
  ('teacher','self.read'),('bursar','self.read'),('staff','self.read'),('parent','self.read'),('student','self.read'),
  ('owner','students.sensitive'),('admin','students.sensitive'),('owner','health.read'),('admin','health.read');
