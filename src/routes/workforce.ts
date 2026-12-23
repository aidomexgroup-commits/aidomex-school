import { Hono } from "hono";
import { z } from "zod";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { requireAuth, requireTenant, requirePermission } from "../middleware/auth";
import { getScopeEnvelope, resolveRoleCode, roleMembershipRole } from "../lib/permissions";
import { can as holds, classScope } from "../lib/access";
import { auditGrantRefused, canGrantRole, missingPermissions } from "../lib/grants";
import { endMembership, joinSchool } from "../lib/memberships";
import { rateLimit } from "../lib/otp";
import { computeStaffCompletion, parseCsv, randomToken, hashToken } from "../lib/workforce";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use("*", async (c, next) => {
  const a = requireAuth(c); if (a) return a;
  const t = requireTenant(c); if (t) return t;
  await next();
});

function can(c: any, permission: string): boolean {
  return holds(c.get("access"), permission);
}

/** Refuses giving a role that holds more than the giver does. */
async function refuseGrant(c: any, roleCode: string | null | undefined, targetType: string, targetId?: string) {
  if (!roleCode || (await canGrantRole(c.env.DB, c.get("access")!, roleCode))) return null;
  await auditGrantRefused(c.env, c.get("access")!, targetType, targetId, roleCode);
  return c.json({ error: "you cannot give a role with more rights than your own", code: "grant_refused" }, 403);
}

/** Refuses acting on somebody whose current rights exceed the caller's. */
async function refuseHigher(c: any, staffUserId: string | null | undefined, targetId: string) {
  if (!staffUserId) return null;
  const m = await first<any>(c.env.DB, "SELECT role FROM memberships WHERE tenant_id=? AND user_id=?", [c.get("tenant")!.tenantId, staffUserId]);
  return m ? refuseGrant(c, m.role, "staff", targetId) : null;
}

/** A role's usual reach. Teaching roles start with no class until one is assigned. */
async function defaultScope(db: D1Database, roleCode: string): Promise<string> {
  const row = await first<any>(db, "SELECT default_scope FROM role_catalog WHERE code=?", [roleCode]);
  return row?.default_scope || "tenant";
}

/** Only somebody whose own role reaches the whole school may hand out that reach. */
function refuseScope(c: any, scopeType: string) {
  if (scopeType !== "tenant" || classScope(c.get("access"), "roles.manage", "staff.write") === "all") return null;
  return c.json({ error: "you cannot give access to the whole school", code: "grant_refused" }, 403);
}

async function requireAny(c: any, ...permissions: string[]) {
  if (permissions.some((p) => can(c, p))) return null;
  return c.json({ error: "forbidden" }, 403);
}

// ---------------------------------------------------------------------------
// Role & permission catalogue
// ---------------------------------------------------------------------------
app.get("/catalogue", async (c) => {
  const r = await requireAny(c, "staff.read", "roles.manage"); if (r) return r;
  const [categories, roles, permissions] = await Promise.all([
    all<any>(c.env.DB, "SELECT * FROM role_categories ORDER BY sort_order"),
    all<any>(c.env.DB, "SELECT * FROM role_catalog ORDER BY category_code, sort_order"),
    all<any>(c.env.DB, "SELECT * FROM permission_catalog ORDER BY category, code"),
  ]);
  const mappings = await all<any>(c.env.DB, "SELECT role_code, permission FROM role_catalog_permissions");
  const byRole: Record<string, string[]> = {};
  for (const m of mappings) (byRole[m.role_code] ||= []).push(m.permission);
  return c.json({ categories, roles: roles.map((x) => ({ ...x, permissions: byRole[x.code] || [] })), permissions });
});

app.get("/roles", async (c) => {
  const t = c.get("tenant")!;
  const r = await requireAny(c, "staff.read", "roles.manage"); if (r) return r;
  const [catalog, settings, custom] = await Promise.all([
    all<any>(c.env.DB, "SELECT * FROM role_catalog ORDER BY category_code, sort_order"),
    all<any>(c.env.DB, "SELECT * FROM tenant_role_settings WHERE tenant_id = ?", [t.tenantId]),
    all<any>(c.env.DB, "SELECT * FROM custom_roles WHERE tenant_id = ? ORDER BY name", [t.tenantId]),
  ]);
  const overrides = new Map(settings.map((s: any) => [s.role_code, s]));
  const merged = catalog.map((role: any) => {
    const o: any = overrides.get(role.code);
    return { ...role, display_name: o?.display_name || role.name, is_active: o ? !!o.is_active : true, custom: false };
  });
  for (const cr of custom) {
    merged.push({
      code: cr.code, category_code: cr.category_code, name: cr.name, display_name: cr.name,
      description: "Custom school role", membership_role: "staff", default_scope: "tenant",
      is_system: 0, is_active: !!cr.is_active, custom: true,
      permissions: JSON.parse(cr.permissions_json || "[]"),
    });
  }
  return c.json({ roles: merged });
});

const customRoleSchema = z.object({
  code: z.string().min(2).max(60).regex(/^[a-z][a-z0-9_]*$/),
  name: z.string().min(2).max(120),
  categoryCode: z.string().min(2),
  permissions: z.array(z.string()).default([]),
  defaultScope: z.enum(["tenant", "campus", "department", "class", "self"]).optional(),
});

/** A school role may hold only known permissions that its author holds too. */
async function refusePermissions(c: any, permissions: unknown, code: string) {
  if (!Array.isArray(permissions) || permissions.some((p) => typeof p !== "string")) return c.json({ error: "permissions must be a list" }, 400);
  const known = new Set((await all<any>(c.env.DB, "SELECT code FROM permission_catalog")).map((r) => r.code));
  const unknown = permissions.filter((p) => !known.has(p));
  if (unknown.length) return c.json({ error: `unknown permission ${unknown[0]}` }, 400);
  const missing = missingPermissions(c.get("access")!, permissions);
  if (!missing.length) return null;
  await auditGrantRefused(c.env, c.get("access")!, "custom_role", undefined, code);
  return c.json({ error: "you cannot give permissions you do not hold", code: "grant_refused", missing }, 403);
}

app.post("/roles", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("roles.manage")(c); if (r) return r;
  const parsed = customRoleSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid input", details: parsed.error.flatten() }, 400);
  const d = parsed.data;
  if (await resolveRoleCode(c.env.DB, t.tenantId, d.code)) return c.json({ error: "role code already exists" }, 409);
  // Built-in role names carry built-in permissions, so they cannot be reused.
  if (["owner", "admin", "teacher", "bursar", "staff", "parent", "student", "platform_admin"].includes(d.code)) return c.json({ error: "role code already exists" }, 409);
  const bad = await refusePermissions(c, d.permissions, d.code); if (bad) return bad;
  const category = await first(c.env.DB, "SELECT code FROM role_categories WHERE code = ?", [d.categoryCode]);
  if (!category) return c.json({ error: "unknown category" }, 400);
  const id = newId("role");
  await run(c.env.DB, "INSERT INTO custom_roles (id, tenant_id, code, name, category_code, permissions_json) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, d.code, d.name, d.categoryCode, JSON.stringify(d.permissions)]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "role.custom_created", targetType: "custom_role", targetId: id, metadata: { code: d.code, permissions: d.permissions } });
  return c.json({ id, code: d.code }, 201);
});

app.put("/roles/:code", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("roles.manage")(c); if (r) return r;
  const code = c.req.param("code");
  const body = await c.req.json().catch(() => null) || {};
  const custom = await first<any>(c.env.DB, "SELECT * FROM custom_roles WHERE tenant_id = ? AND code = ?", [t.tenantId, code]);
  const system = custom ? null : await first(c.env.DB, "SELECT code FROM role_catalog WHERE code = ?", [code]);
  if (!custom && !system) return c.json({ error: "not found" }, 404);

  const higher = await refuseGrant(c, code, "role", code); if (higher) return higher;
  if (custom && body.permissions !== undefined) {
    const bad = await refusePermissions(c, body.permissions, code); if (bad) return bad;
  }

  if (custom) {
    const fields: string[] = []; const vals: any[] = [];
    if (body.name !== undefined) { fields.push("name=?"); vals.push(body.name); }
    if (body.permissions !== undefined) { fields.push("permissions_json=?"); vals.push(JSON.stringify(body.permissions)); }
    if (body.isActive !== undefined) { fields.push("is_active=?"); vals.push(body.isActive ? 1 : 0); }
    if (fields.length) { vals.push(t.tenantId, code); await run(c.env.DB, `UPDATE custom_roles SET ${fields.join(",")} WHERE tenant_id=? AND code=?`, vals); }
  } else {
    await run(c.env.DB,
      `INSERT INTO tenant_role_settings (tenant_id, role_code, display_name, is_active)
       VALUES (?,?,?,?)
       ON CONFLICT(tenant_id, role_code) DO UPDATE SET display_name=excluded.display_name, is_active=excluded.is_active, updated_at=datetime('now')`,
      [t.tenantId, code, body.displayName ?? null, body.isActive === false ? 0 : 1]);
  }
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: custom ? "role.custom_updated" : "role.configured", targetType: "role", targetId: code, metadata: { permissions: custom ? body.permissions : undefined, isActive: body.isActive } });
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Organisational units / hierarchy
// ---------------------------------------------------------------------------
app.get("/org-units", async (c) => {
  const t = c.get("tenant")!;
  const r = await requireAny(c, "org.read", "staff.read"); if (r) return r;
  const [units, departments, campuses] = await Promise.all([
    all<any>(c.env.DB, "SELECT * FROM org_units WHERE tenant_id = ? ORDER BY unit_type, name", [t.tenantId]),
    all<any>(c.env.DB, "SELECT * FROM departments WHERE tenant_id = ? ORDER BY name", [t.tenantId]),
    all<any>(c.env.DB, "SELECT * FROM campuses WHERE tenant_id = ? ORDER BY name", [t.tenantId]),
  ]);
  return c.json({ units, departments, campuses });
});

const orgUnitSchema = z.object({
  name: z.string().min(1).max(160),
  unitType: z.enum(["campus", "department", "section", "unit"]),
  parentId: z.string().optional().nullable(),
  campusId: z.string().optional().nullable(),
  code: z.string().optional().nullable(),
  headStaffId: z.string().optional().nullable(),
});

app.post("/org-units", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("org.write")(c); if (r) return r;
  const parsed = orgUnitSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid input", details: parsed.error.flatten() }, 400);
  const d = parsed.data;
  if (d.parentId) {
    const parent = await first(c.env.DB, "SELECT id FROM org_units WHERE tenant_id = ? AND id = ?", [t.tenantId, d.parentId]);
    if (!parent) return c.json({ error: "invalid parent" }, 400);
  }
  const id = newId("unit");
  await run(c.env.DB, "INSERT INTO org_units (id, tenant_id, campus_id, parent_id, unit_type, name, code, head_staff_id) VALUES (?,?,?,?,?,?,?,?)",
    [id, t.tenantId, d.campusId || null, d.parentId || null, d.unitType, d.name, d.code || null, d.headStaffId || null]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "org_unit.created", targetType: "org_unit", targetId: id });
  return c.json({ id }, 201);
});

app.put("/org-units/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("org.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null) || {};
  const id = c.req.param("id");
  const existing = await first(c.env.DB, "SELECT id FROM org_units WHERE tenant_id = ? AND id = ?", [t.tenantId, id]);
  if (!existing) return c.json({ error: "not found" }, 404);
  const fields: string[] = []; const vals: any[] = [];
  for (const [k, col] of [["name", "name"], ["code", "code"], ["campusId", "campus_id"], ["parentId", "parent_id"], ["headStaffId", "head_staff_id"]] as const) {
    if (body[k] !== undefined) { fields.push(`${col}=?`); vals.push(body[k] || null); }
  }
  if (fields.length) { vals.push(t.tenantId, id); await run(c.env.DB, `UPDATE org_units SET ${fields.join(",")} WHERE tenant_id=? AND id=?`, vals); }
  return c.json({ ok: true });
});

app.delete("/org-units/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("org.write")(c); if (r) return r;
  await run(c.env.DB, "DELETE FROM org_units WHERE tenant_id = ? AND id = ?", [t.tenantId, c.req.param("id")]);
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Staff directory & onboarding
// ---------------------------------------------------------------------------
function scopedStaffWhere(env: Awaited<ReturnType<typeof getScopeEnvelope>>, userId: string, tenantId: string, alias = "s") {
  const clauses: string[] = [];
  const params: any[] = [];
  if (!env.tenantWide) {
    const parts: string[] = [];
    if (env.campuses.length) { parts.push(`${alias}.campus_id IN (${env.campuses.map(() => "?").join(",")})`); params.push(...env.campuses); }
    if (env.departments.length) { parts.push(`${alias}.department_id IN (${env.departments.map(() => "?").join(",")})`); params.push(...env.departments); }
    if (!parts.length) { parts.push(`${alias}.user_id = ?`); params.push(userId); }
    clauses.push(`(${parts.join(" OR ")})`);
  }
  clauses.push(`${alias}.tenant_id = ?`);
  params.push(tenantId);
  return { sql: clauses.join(" AND "), params };
}

app.get("/staff", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const membership = c.get("membership")!;
  const r = await requireAny(c, "staff.read", "staff.write"); if (r) return r;
  const env = await getScopeEnvelope(c.env.DB, t.tenantId, user.id, membership.role);
  const where = scopedStaffWhere(env, user.id, t.tenantId);
  const clauses = [where.sql];
  const params = [...where.params];
  const q = c.req.query("q");
  if (q) { clauses.push("(s.full_name LIKE ? OR s.email LIKE ? OR s.employee_no LIKE ?)"); const like = `%${q}%`; params.push(like, like, like); }
  for (const [name, col] of [["category", "category_code"], ["campusId", "campus_id"], ["departmentId", "department_id"], ["status", "status"], ["onboardingStatus", "onboarding_status"]] as const) {
    const v = c.req.query(name);
    if (v) { clauses.push(`s.${col} = ?`); params.push(v); }
  }
  const rows = await all<any>(c.env.DB,
    `SELECT s.id, s.full_name, s.email, s.phone, s.employee_no, s.role, s.category_code, s.campus_id,
            s.department_id, s.employment_type, s.status, s.onboarding_status, s.onboarding_pct, s.created_at,
            c.name AS campus_name, d.name AS department_name,
            (SELECT group_concat(ra.role_code, ',') FROM staff_role_assignments ra WHERE ra.staff_id = s.id AND ra.status = 'active') AS role_codes
       FROM staff s
       LEFT JOIN campuses c ON c.id = s.campus_id AND c.tenant_id = s.tenant_id
       LEFT JOIN departments d ON d.id = s.department_id AND d.tenant_id = s.tenant_id
      WHERE ${clauses.join(" AND ")}
      ORDER BY s.full_name LIMIT 500`, params);
  return c.json({ staff: rows.map((s) => ({ ...s, role_codes: s.role_codes ? s.role_codes.split(",") : [] })) });
});

app.get("/staff/:id", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const membership = c.get("membership")!;
  const r = await requireAny(c, "staff.read", "staff.write", "self.read"); if (r) return r;
  const id = c.req.param("id");
  const staff = await first<any>(c.env.DB, "SELECT * FROM staff WHERE tenant_id = ? AND id = ?", [t.tenantId, id]);
  if (!staff) return c.json({ error: "not found" }, 404);
  const env = await getScopeEnvelope(c.env.DB, t.tenantId, user.id, membership.role);
  const self = staff.user_id === user.id;
  // Without a staff permission people may open their own record and no other.
  if (!self && !can(c, "staff.read") && !can(c, "staff.write")) return c.json({ error: "not found" }, 404);
  if (!env.tenantWide && !self) {
    const allowed = (staff.campus_id && env.campuses.includes(staff.campus_id)) ||
      (staff.department_id && env.departments.includes(staff.department_id));
    if (!allowed) return c.json({ error: "forbidden" }, 403);
  }
  const [roles, quals, docs, emergency, appointments, contracts] = await Promise.all([
    all<any>(c.env.DB, "SELECT * FROM staff_role_assignments WHERE tenant_id = ? AND staff_id = ? ORDER BY created_at", [t.tenantId, id]),
    all<any>(c.env.DB, "SELECT * FROM staff_qualifications WHERE tenant_id = ? AND staff_id = ? ORDER BY created_at DESC", [t.tenantId, id]),
    all<any>(c.env.DB, "SELECT id, doc_type, file_name, content_type, size_bytes, status, verified_at, created_at FROM staff_documents WHERE tenant_id = ? AND staff_id = ? ORDER BY created_at DESC", [t.tenantId, id]),
    all<any>(c.env.DB, "SELECT * FROM staff_emergency_contacts WHERE tenant_id = ? AND staff_id = ?", [t.tenantId, id]),
    all<any>(c.env.DB, "SELECT a.*, p.name AS position_name FROM staff_appointments a JOIN positions p ON p.id = a.position_id WHERE a.tenant_id = ? AND a.staff_id = ?", [t.tenantId, id]),
    all<any>(c.env.DB, "SELECT * FROM staff_contracts WHERE tenant_id = ? AND staff_id = ? ORDER BY created_at DESC", [t.tenantId, id]),
  ]);
  const sensitive = self || can(c, "documents.read");
  const result = { ...staff };
  if (!sensitive) { delete result.national_id; delete result.address; delete result.date_of_birth; }
  return c.json({ staff: result, roles, qualifications: quals, documents: docs, emergencyContacts: emergency, appointments, contracts });
});

const staffSchema = z.object({
  fullName: z.string().min(2).max(160),
  email: z.string().email().optional(),
  phone: z.string().optional(),
  employeeNo: z.string().optional(),
  categoryCode: z.string().min(2),
  roleCode: z.string().min(2).optional(),
  positionId: z.string().optional(),
  campusId: z.string().optional(),
  departmentId: z.string().optional(),
  supervisorStaffId: z.string().optional(),
  dateOfBirth: z.string().optional(),
  gender: z.string().optional(),
  nationalId: z.string().optional(),
  address: z.string().optional(),
  employmentType: z.enum(["permanent", "contract", "temporary", "part_time", "volunteer"]).default("permanent"),
  startDate: z.string().optional(),
  notes: z.string().optional(),
  roles: z.array(z.object({
    roleCode: z.string().min(2),
    scopeType: z.enum(["tenant", "campus", "department", "class", "subject", "self"]).optional(),
    scopeId: z.string().optional().nullable(),
    details: z.record(z.any()).optional(),
    expiresOn: z.string().optional().nullable(),
  })).default([]),
  qualifications: z.array(z.object({
    qualification: z.string().min(1),
    institution: z.string().optional(),
    yearCompleted: z.number().optional(),
    registrationBody: z.string().optional(),
    registrationNo: z.string().optional(),
    expiresOn: z.string().optional(),
  })).default([]),
  emergencyContacts: z.array(z.object({ fullName: z.string().min(1), relationship: z.string().optional(), phone: z.string().min(1), email: z.string().optional() })).default([]),
});

app.post("/staff", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = await requirePermission("staff.write")(c); if (r) return r;
  const parsed = staffSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid input", details: parsed.error.flatten() }, 400);
  const d = parsed.data;

  if (d.categoryCode && !(await first(c.env.DB, "SELECT code FROM role_categories WHERE code = ?", [d.categoryCode]))) {
    return c.json({ error: "unknown staff category" }, 400);
  }
  for (const role of d.roles) {
    if (!(await resolveRoleCode(c.env.DB, t.tenantId, role.roleCode))) return c.json({ error: `unknown role ${role.roleCode}` }, 400);
  }
  if (d.roleCode && !(await resolveRoleCode(c.env.DB, t.tenantId, d.roleCode))) return c.json({ error: "unknown primary role" }, 400);
  for (const code of new Set([d.roleCode, ...d.roles.map((x) => x.roleCode)])) {
    const refused = await refuseGrant(c, code, "staff"); if (refused) return refused;
  }

  if (d.email) {
    const dup = await first(c.env.DB, "SELECT id FROM staff WHERE tenant_id = ? AND lower(email) = lower(?)", [t.tenantId, d.email]);
    if (dup) return c.json({ error: "a staff member with this email already exists" }, 409);
  }
  if (d.employeeNo) {
    const dup = await first(c.env.DB, "SELECT id FROM staff WHERE tenant_id = ? AND employee_no = ?", [t.tenantId, d.employeeNo]);
    if (dup) return c.json({ error: "employee number already in use" }, 409);
  }

  type RoleInput = Omit<(typeof d.roles)[number], "scopeType"> & { scopeType?: string };
  const wanted: RoleInput[] = d.roles.length ? d.roles : d.roleCode ? [{ roleCode: d.roleCode }] : [];
  const roleList: (RoleInput & { scopeType: string })[] = [];
  for (const role of wanted) {
    const scopeType = role.scopeType || (await defaultScope(c.env.DB, role.roleCode));
    const refused = refuseScope(c, scopeType); if (refused) return refused;
    roleList.push({ ...role, scopeType });
  }

  const id = newId("stf");
  const completion = computeStaffCompletion({ ...d, full_name: d.fullName, email: d.email, phone: d.phone, date_of_birth: d.dateOfBirth, national_id: d.nationalId, category_code: d.categoryCode, employment_type: d.employmentType, start_date: d.startDate, campus_id: d.campusId, department_id: d.departmentId, employee_no: d.employeeNo });
  await run(c.env.DB,
    `INSERT INTO staff (id, tenant_id, employee_no, full_name, role, department, email, phone, date_of_birth, gender,
       national_id, address, category_code, campus_id, department_id, employment_type, start_date, status,
       onboarding_status, onboarding_pct, supervisor_staff_id, notes)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [id, t.tenantId, d.employeeNo || null, d.fullName, d.roleCode || null, d.departmentId || null, d.email || null,
      d.phone || null, d.dateOfBirth || null, d.gender || null, d.nationalId || null, d.address || null,
      d.categoryCode, d.campusId || null, d.departmentId || null, d.employmentType, d.startDate || null,
      "pending_approval", "pending_approval", completion, d.supervisorStaffId || null, d.notes || null]);

  for (const role of roleList) {
    await run(c.env.DB,
      "INSERT INTO staff_role_assignments (id, tenant_id, staff_id, role_code, scope_type, scope_id, details_json, expires_on, assigned_by) VALUES (?,?,?,?,?,?,?,?,?)",
      [newId("sra"), t.tenantId, id, role.roleCode, role.scopeType, role.scopeId || null,
        role.details ? JSON.stringify(role.details) : null, role.expiresOn || null, user.id]);
  }
  if (d.positionId) {
    await run(c.env.DB, "INSERT INTO staff_appointments (id, tenant_id, staff_id, position_id, is_primary, start_date, status) VALUES (?,?,?,?,?,?,?)",
      [newId("appt"), t.tenantId, id, d.positionId, 1, d.startDate || null, "active"]);
  }
  for (const q of d.qualifications) {
    await run(c.env.DB,
      "INSERT INTO staff_qualifications (id, tenant_id, staff_id, qualification, institution, year_completed, registration_body, registration_no, expires_on) VALUES (?,?,?,?,?,?,?,?,?)",
      [newId("qual"), t.tenantId, id, q.qualification, q.institution || null, q.yearCompleted || null, q.registrationBody || null, q.registrationNo || null, q.expiresOn || null]);
  }
  for (const ec of d.emergencyContacts) {
    await run(c.env.DB,
      "INSERT INTO staff_emergency_contacts (id, tenant_id, staff_id, full_name, relationship, phone, email) VALUES (?,?,?,?,?,?,?)",
      [newId("emc"), t.tenantId, id, ec.fullName, ec.relationship || null, ec.phone, ec.email || null]);
  }

  const roleApproval = newId("apr");
  await run(c.env.DB, "INSERT INTO onboarding_approvals (id, tenant_id, subject_type, subject_id, stage, created_by) VALUES (?,?,?,?,?,?)",
    [roleApproval, t.tenantId, "staff", id, "role_approval", user.id]);
  await run(c.env.DB, "INSERT INTO onboarding_approvals (id, tenant_id, subject_type, subject_id, stage, created_by) VALUES (?,?,?,?,?,?)",
    [newId("apr"), t.tenantId, "staff", id, "document_verification", user.id]);

  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "staff.onboarded", targetType: "staff", targetId: id, metadata: { roles: roleList.map((x) => x.roleCode), category: d.categoryCode } });
  return c.json({ id, onboardingPct: completion, approvalId: roleApproval }, 201);
});

app.put("/staff/:id", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = await requirePermission("staff.write")(c); if (r) return r;
  const id = c.req.param("id");
  const existing = await first<any>(c.env.DB, "SELECT * FROM staff WHERE tenant_id = ? AND id = ?", [t.tenantId, id]);
  if (!existing) return c.json({ error: "not found" }, 404);
  const refused = await refuseHigher(c, existing.user_id, id); if (refused) return refused;
  const body = await c.req.json().catch(() => null) || {};
  const map: Record<string, string> = {
    fullName: "full_name", email: "email", phone: "phone", employeeNo: "employee_no", categoryCode: "category_code",
    campusId: "campus_id", departmentId: "department_id", dateOfBirth: "date_of_birth", gender: "gender",
    nationalId: "national_id", address: "address", employmentType: "employment_type", startDate: "start_date",
    status: "status", supervisorStaffId: "supervisor_staff_id", notes: "notes",
  };
  const fields: string[] = []; const vals: any[] = [];
  for (const [key, col] of Object.entries(map)) {
    if (body[key] !== undefined) { fields.push(`${col}=?`); vals.push(body[key] || null); }
  }
  if (fields.length) {
    const next = { ...existing, ...Object.fromEntries(Object.entries(map).map(([k, col]) => [col, body[k] ?? existing[col]])) };
    fields.push("onboarding_pct=?"); vals.push(computeStaffCompletion(next));
    fields.push("updated_at=?"); vals.push(new Date().toISOString());
    vals.push(t.tenantId, id);
    await run(c.env.DB, `UPDATE staff SET ${fields.join(",")} WHERE tenant_id=? AND id=?`, vals);
  }
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "staff.updated", targetType: "staff", targetId: id, metadata: { fields: Object.keys(body) } });
  return c.json({ ok: true });
});

app.post("/staff/:id/roles", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = await requirePermission("roles.manage")(c); if (r) return r;
  const body = await c.req.json().catch(() => null) || {};
  const staff = await first<any>(c.env.DB, "SELECT id, user_id FROM staff WHERE tenant_id = ? AND id = ?", [t.tenantId, c.req.param("id")]);
  if (!staff) return c.json({ error: "not found" }, 404);
  if (!body.roleCode || !(await resolveRoleCode(c.env.DB, t.tenantId, body.roleCode))) return c.json({ error: "unknown role" }, 400);
  const refused = await refuseGrant(c, body.roleCode, "staff", staff.id) || await refuseHigher(c, staff.user_id, staff.id);
  if (refused) return refused;
  const scopeType = body.scopeType || (await defaultScope(c.env.DB, body.roleCode));
  if (!["tenant", "campus", "department", "class", "subject", "self"].includes(scopeType)) return c.json({ error: "invalid scope" }, 400);
  const tooWide = refuseScope(c, scopeType); if (tooWide) return tooWide;
  const id = newId("sra");
  await run(c.env.DB,
    "INSERT INTO staff_role_assignments (id, tenant_id, staff_id, role_code, scope_type, scope_id, details_json, starts_on, expires_on, assigned_by) VALUES (?,?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, c.req.param("id"), body.roleCode, scopeType, body.scopeId || null,
      body.details ? JSON.stringify(body.details) : null, body.startsOn || null, body.expiresOn || null, user.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "staff.role_assigned", targetType: "staff", targetId: c.req.param("id"), metadata: { role: body.roleCode, scope: scopeType, scopeId: body.scopeId || null } });
  return c.json({ id }, 201);
});

app.delete("/staff/:id/roles/:assignmentId", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = await requirePermission("roles.manage")(c); if (r) return r;
  const staff = await first<any>(c.env.DB, "SELECT id, user_id FROM staff WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  if (!staff) return c.json({ error: "not found" }, 404);
  const refused = await refuseHigher(c, staff.user_id, staff.id); if (refused) return refused;
  await run(c.env.DB, "UPDATE staff_role_assignments SET status='revoked' WHERE tenant_id=? AND staff_id=? AND id=?",
    [t.tenantId, c.req.param("id"), c.req.param("assignmentId")]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "staff.role_revoked", targetType: "staff", targetId: c.req.param("id"), metadata: { assignmentId: c.req.param("assignmentId") } });
  return c.json({ ok: true });
});

app.post("/staff/:id/qualifications", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("staff.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null) || {};
  if (!(await first(c.env.DB, "SELECT id FROM staff WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]))) return c.json({ error: "not found" }, 404);
  if (!body.qualification) return c.json({ error: "qualification required" }, 400);
  const id = newId("qual");
  await run(c.env.DB,
    "INSERT INTO staff_qualifications (id, tenant_id, staff_id, qualification, institution, year_completed, registration_body, registration_no, expires_on) VALUES (?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, c.req.param("id"), body.qualification, body.institution || null, body.yearCompleted || null, body.registrationBody || null, body.registrationNo || null, body.expiresOn || null]);
  return c.json({ id }, 201);
});

// ---------------------------------------------------------------------------
// Private document storage (R2, no public access)
// ---------------------------------------------------------------------------
app.post("/staff/:id/documents", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = await requirePermission("staff.write")(c); if (r) return r;
  const staff = await first(c.env.DB, "SELECT id FROM staff WHERE tenant_id = ? AND id = ?", [t.tenantId, c.req.param("id")]);
  if (!staff) return c.json({ error: "not found" }, 404);
  const form = await c.req.formData().catch(() => null);
  if (!form) return c.json({ error: "multipart form data required" }, 400);
  const file = form.get("file") as unknown as File | null;
  const docType = (form.get("docType") as string) || "identity";
  if (!file || typeof file.arrayBuffer !== "function") return c.json({ error: "file required" }, 400);
  if (file.size > 10 * 1024 * 1024) return c.json({ error: "file exceeds 10MB limit" }, 413);
  const safeName = (file.name || "document").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
  const key = `tenants/${t.tenantId}/staff/${c.req.param("id")}/${newId("doc")}-${safeName}`;
  await c.env.FILES.put(key, await file.arrayBuffer(), {
    httpMetadata: { contentType: file.type || "application/octet-stream" },
    customMetadata: { tenantId: t.tenantId, staffId: c.req.param("id"), docType },
  });
  const id = newId("doc");
  await run(c.env.DB,
    "INSERT INTO staff_documents (id, tenant_id, staff_id, doc_type, r2_key, file_name, content_type, size_bytes, uploaded_by) VALUES (?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, c.req.param("id"), docType, key, file.name || safeName, file.type || null, file.size, user.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "staff.document_uploaded", targetType: "staff_document", targetId: id, metadata: { staffId: c.req.param("id"), docType } });
  return c.json({ id, status: "pending" }, 201);
});

app.get("/documents/:id", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const doc = await first<any>(c.env.DB,
    "SELECT d.*, s.user_id AS staff_user_id FROM staff_documents d JOIN staff s ON s.id = d.staff_id WHERE d.tenant_id = ? AND d.id = ?",
    [t.tenantId, c.req.param("id")]);
  if (!doc) return c.json({ error: "not found" }, 404);
  const self = doc.staff_user_id === user.id;
  if (!self && !can(c, "documents.read")) {
    await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "staff.document_access_denied", targetType: "staff_document", targetId: doc.id });
    return c.json({ error: "forbidden" }, 403);
  }
  const obj = await c.env.FILES.get(doc.r2_key);
  if (!obj) return c.json({ error: "file missing" }, 404);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "staff.document_downloaded", targetType: "staff_document", targetId: doc.id });
  return new Response(obj.body, {
    headers: {
      "Content-Type": doc.content_type || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${(doc.file_name || "document").replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

app.post("/documents/:id/verify", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = await requirePermission("documents.verify")(c); if (r) return r;
  const body = await c.req.json().catch(() => null) || {};
  const status = body.status === "rejected" ? "rejected" : "verified";
  const doc = await first(c.env.DB, "SELECT id FROM staff_documents WHERE tenant_id = ? AND id = ?", [t.tenantId, c.req.param("id")]);
  if (!doc) return c.json({ error: "not found" }, 404);
  await run(c.env.DB, "UPDATE staff_documents SET status=?, verified_by=?, verified_at=?, rejection_reason=? WHERE tenant_id=? AND id=?",
    [status, user.id, new Date().toISOString(), status === "rejected" ? body.reason || null : null, t.tenantId, c.req.param("id")]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: `staff.document_${status}`, targetType: "staff_document", targetId: c.req.param("id") });
  return c.json({ ok: true, status });
});

// ---------------------------------------------------------------------------
// Approvals
// ---------------------------------------------------------------------------
app.get("/approvals", async (c) => {
  const t = c.get("tenant")!;
  const r = await requireAny(c, "approvals.decide", "staff.read"); if (r) return r;
  const status = c.req.query("status") || "pending";
  const rows = await all<any>(c.env.DB,
    `SELECT a.*, s.full_name AS staff_name, u.full_name AS decided_by_name
       FROM onboarding_approvals a
       LEFT JOIN staff s ON s.id = a.subject_id AND a.subject_type = 'staff'
       LEFT JOIN platform_users u ON u.id = a.decided_by
      WHERE a.tenant_id = ? AND a.status = ? ORDER BY a.created_at DESC`,
    [t.tenantId, status]);
  return c.json({ approvals: rows });
});

app.post("/approvals/:id", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = await requirePermission("approvals.decide")(c); if (r) return r;
  const body = await c.req.json().catch(() => null) || {};
  if (!["approved", "rejected"].includes(body.decision)) return c.json({ error: "choose approved or rejected" }, 400);
  const decision: string = body.decision;
  if (decision === "rejected" && String(body.notes || "").trim().length < 5) return c.json({ error: "Please write a reason of at least 5 characters." }, 400);
  const approval = await first<any>(c.env.DB, "SELECT * FROM onboarding_approvals WHERE tenant_id = ? AND id = ?", [t.tenantId, c.req.param("id")]);
  if (!approval) return c.json({ error: "not found" }, 404);
  if (approval.status !== "pending") return c.json({ error: "already decided" }, 409);

  const activates = approval.subject_type === "staff" && decision === "approved" && approval.stage === "role_approval";
  const staff = activates
    ? await first<any>(c.env.DB, "SELECT * FROM staff WHERE tenant_id = ? AND id = ?", [t.tenantId, approval.subject_id])
    : null;
  if (staff) {
    if (staff.user_id === user.id) return c.json({ error: "somebody else must approve your own role", code: "own_approval" }, 403);
    const assigned = await all<any>(c.env.DB, "SELECT DISTINCT role_code FROM staff_role_assignments WHERE tenant_id=? AND staff_id=? AND status='active'", [t.tenantId, staff.id]);
    for (const a of assigned) {
      const refused = await refuseGrant(c, a.role_code, "staff", staff.id); if (refused) return refused;
    }
    if (staff.user_id) {
      const primary = await first<any>(c.env.DB, "SELECT role_code FROM staff_role_assignments WHERE tenant_id=? AND staff_id=? AND status='active' ORDER BY created_at LIMIT 1", [t.tenantId, staff.id]);
      const role = primary ? await roleMembershipRole(c.env.DB, t.tenantId, primary.role_code) : "staff";
      const joined = await joinSchool({ env: c.env, tenantId: t.tenantId, userId: staff.user_id, actorUserId: user.id, role, reason: "onboarding approved" });
      if (!joined.ok) return c.json({ error: "this person's access was suspended; restore it before approving", code: joined.code }, 409);
    }
  }
  await run(c.env.DB, "UPDATE onboarding_approvals SET status=?, notes=?, decided_by=?, decided_at=? WHERE tenant_id=? AND id=?",
    [decision, body.notes || null, user.id, new Date().toISOString(), t.tenantId, approval.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: `onboarding.approval_${decision}`, targetType: "onboarding_approval", targetId: approval.id, metadata: { subjectType: approval.subject_type, subjectId: approval.subject_id, stage: approval.stage } });

  if (staff) {
    await run(c.env.DB, "UPDATE staff SET status='active', onboarding_status='approved', updated_at=? WHERE tenant_id=? AND id=?",
      [new Date().toISOString(), t.tenantId, staff.id]);
  }
  return c.json({ ok: true, status: decision });
});

// ---------------------------------------------------------------------------
// Invitations
// ---------------------------------------------------------------------------
app.get("/invitations", async (c) => {
  const t = c.get("tenant")!;
  const r = await requireAny(c, "invitations.manage", "staff.read"); if (r) return r;
  const rows = await all<any>(c.env.DB,
    "SELECT id, staff_id, email, phone, role_code, status, expires_at, accepted_at, created_at FROM staff_invitations WHERE tenant_id = ? ORDER BY created_at DESC",
    [t.tenantId]);
  return c.json({ invitations: rows });
});

/** Gives the invitation a new single-use link, valid for 7 days, and emails it. The link before stops working. */
async function sendInvitation(c: any, invite: { id: string; email: string; roleCode: string | null }): Promise<string> {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const token = randomToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  await run(c.env.DB, "UPDATE staff_invitations SET token_hash=?, expires_at=?, status='pending', invited_by=? WHERE tenant_id=? AND id=? AND status IN ('pending','expired')",
    [await hashToken(token), expiresAt, user.id, t.tenantId, invite.id]);
  const roleRow = invite.roleCode ? await first<any>(c.env.DB, "SELECT name FROM role_catalog WHERE code = ?", [invite.roleCode]) : null;
  // The queue consumer builds the email. The body carries the link, so it is never logged.
  await c.env.NOTIFICATIONS.send({
    type: "staff_invitation", tenantId: t.tenantId, email: invite.email, invitationId: invite.id, expiresAt, token,
    schoolName: t.name, inviterName: user.fullName, roleName: roleRow?.name || invite.roleCode || null,
  });
  return expiresAt;
}

app.post("/invitations/:id/resend", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("invitations.manage")(c); if (r) return r;
  const invite = await first<any>(c.env.DB, "SELECT id, staff_id, email, role_code, status FROM staff_invitations WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  if (!invite) return c.json({ error: "not found" }, 404);
  if (!["pending", "expired"].includes(invite.status)) return c.json({ error: "This invitation was used or cancelled. Please create a new one." }, 409);
  // An older invitation must not come back beside a newer one for the same person.
  const newer = await first(c.env.DB, "SELECT id FROM staff_invitations WHERE tenant_id=? AND email=? AND status='pending' AND id<>?", [t.tenantId, invite.email, invite.id]);
  if (newer) return c.json({ error: "There is a newer invitation for this address. Send that one again." }, 409);
  const assigned = invite.staff_id
    ? await all<any>(c.env.DB, "SELECT DISTINCT role_code FROM staff_role_assignments WHERE tenant_id=? AND staff_id=? AND status='active'", [t.tenantId, invite.staff_id])
    : [];
  for (const code of new Set([invite.role_code || "staff", ...assigned.map((a) => a.role_code)])) {
    const refused = await refuseGrant(c, code, "staff_invitation", invite.id); if (refused) return refused;
  }
  const limit = await rateLimit(c.env.DB, `invitation:resend:${invite.id}`, 5, 24 * 60 * 60 * 1000);
  if (!limit.allowed) return c.json({ error: "This invitation was sent many times today. Please try again tomorrow." }, 429);
  const expiresAt = await sendInvitation(c, { id: invite.id, email: invite.email, roleCode: invite.role_code });
  await audit(c.env, { tenantId: t.tenantId, actorUserId: c.get("user")!.id, action: "staff.invitation_resent", targetType: "staff_invitation", targetId: invite.id });
  return c.json({ expiresAt, sentTo: invite.email });
});

app.post("/invitations", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = await requirePermission("invitations.manage")(c); if (r) return r;
  const body = await c.req.json().catch(() => null) || {};
  if (!body.email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email)) return c.json({ error: "valid email required" }, 400);
  if (body.roleCode && !(await resolveRoleCode(c.env.DB, t.tenantId, body.roleCode))) return c.json({ error: "unknown role" }, 400);
  if (body.roleCode && ["parent", "student"].includes(await roleMembershipRole(c.env.DB, t.tenantId, body.roleCode))) {
    return c.json({ error: "Invitations are for staff. Parents ask for access on the school's page.", code: "not_a_staff_role" }, 400);
  }
  const staff = body.staffId ? await first<any>(c.env.DB, "SELECT id, user_id FROM staff WHERE tenant_id = ? AND id = ?", [t.tenantId, body.staffId]) : null;
  if (body.staffId && !staff) return c.json({ error: "staff not found" }, 404);
  const assigned = staff
    ? await all<any>(c.env.DB, "SELECT DISTINCT role_code FROM staff_role_assignments WHERE tenant_id=? AND staff_id=? AND status='active'", [t.tenantId, staff.id])
    : [];
  for (const code of new Set([body.roleCode || "staff", ...assigned.map((a) => a.role_code)])) {
    const refused = await refuseGrant(c, code, "staff_invitation"); if (refused) return refused;
  }
  if (staff?.user_id) return c.json({ error: "this staff record already has an account" }, 409);
  const id = newId("inv");
  const email = body.email.trim().toLowerCase();
  // One open invitation for each address: a new one replaces the old link.
  await run(c.env.DB, "UPDATE staff_invitations SET status='revoked' WHERE tenant_id=? AND email=? AND status='pending'", [t.tenantId, email]);
  await run(c.env.DB,
    "INSERT INTO staff_invitations (id, tenant_id, staff_id, email, phone, role_code, token_hash, expires_at, invited_by) VALUES (?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body.staffId || null, email, body.phone || null, body.roleCode || null, "", new Date(0).toISOString(), user.id]);
  const expiresAt = await sendInvitation(c, { id, email, roleCode: body.roleCode || null });
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "staff.invited", targetType: "staff_invitation", targetId: id, metadata: { role: body.roleCode || null, staffId: body.staffId || null } });
  // The link goes only to the invited address. Showing it here would let the
  // sender join as somebody else.
  return c.json({ id, expiresAt, sentTo: email }, 201);
});

app.post("/invitations/:id/revoke", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = await requirePermission("invitations.manage")(c); if (r) return r;
  const res = await run(c.env.DB, "UPDATE staff_invitations SET status='revoked' WHERE tenant_id=? AND id=? AND status='pending'", [t.tenantId, c.req.param("id")]);
  if (!res.meta?.changes) return c.json({ error: "no pending invitation found" }, 404);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "staff.invitation_revoked", targetType: "staff_invitation", targetId: c.req.param("id") });
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Bulk import with duplicate detection
// ---------------------------------------------------------------------------
app.post("/import", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = await requirePermission("staff.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null) || {};
  if (!body.csv || typeof body.csv !== "string") return c.json({ error: "csv text required" }, 400);
  const rows = parseCsv(body.csv).slice(0, 1000);
  const created: string[] = [];
  const skipped: any[] = [];
  for (const [index, row] of rows.entries()) {
    const fullName = row.full_name || row.name;
    const email = (row.email || "").toLowerCase();
    if (!fullName) { skipped.push({ row: index + 2, reason: "missing full_name" }); continue; }
    if (email) {
      const dup = await first(c.env.DB, "SELECT id FROM staff WHERE tenant_id = ? AND lower(email) = ?", [t.tenantId, email]);
      if (dup) { skipped.push({ row: index + 2, reason: "duplicate email", email }); continue; }
    }
    const employeeNo = row.employee_no || null;
    if (employeeNo) {
      const dup = await first(c.env.DB, "SELECT id FROM staff WHERE tenant_id = ? AND employee_no = ?", [t.tenantId, employeeNo]);
      if (dup) { skipped.push({ row: index + 2, reason: "duplicate employee number", employeeNo }); continue; }
    }
    const category = row.category_code || "teaching";
    const roleCode = row.role_code || null;
    if (roleCode && !(await resolveRoleCode(c.env.DB, t.tenantId, roleCode))) {
      skipped.push({ row: index + 2, reason: `unknown role ${roleCode}` }); continue;
    }
    if (roleCode && !(await canGrantRole(c.env.DB, c.get("access")!, roleCode))) {
      skipped.push({ row: index + 2, reason: `you cannot give the role ${roleCode}` }); continue;
    }
    if (row.campus_id && !(await first(c.env.DB, "SELECT id FROM campuses WHERE tenant_id = ? AND id = ?", [t.tenantId, row.campus_id]))) {
      skipped.push({ row: index + 2, reason: "unknown campus_id" }); continue;
    }
    if (row.department_id && !(await first(c.env.DB, "SELECT id FROM departments WHERE tenant_id = ? AND id = ?", [t.tenantId, row.department_id]))) {
      skipped.push({ row: index + 2, reason: "unknown department_id" }); continue;
    }
    const scopeType = roleCode ? await defaultScope(c.env.DB, roleCode) : "self";
    if (roleCode && refuseScope(c, scopeType)) {
      skipped.push({ row: index + 2, reason: `you cannot give the role ${roleCode} for the whole school` }); continue;
    }
    const id = newId("stf");
    await run(c.env.DB,
      `INSERT INTO staff (id, tenant_id, employee_no, full_name, role, email, phone, category_code, campus_id, department_id, employment_type, status, onboarding_status, onboarding_pct)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [id, t.tenantId, employeeNo, fullName, roleCode, email || null, row.phone || null, category,
        row.campus_id || null, row.department_id || null, row.employment_type || "permanent", "pending_approval", "imported", 40]);
    if (roleCode) {
      await run(c.env.DB, "INSERT INTO staff_role_assignments (id, tenant_id, staff_id, role_code, scope_type, assigned_by) VALUES (?,?,?,?,?,?)",
        [newId("sra"), t.tenantId, id, roleCode, scopeType, user.id]);
    }
    created.push(id);
  }
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "staff.bulk_imported", targetType: "staff", metadata: { created: created.length, skipped: skipped.length } });
  return c.json({ created: created.length, skipped, ids: created });
});

// ---------------------------------------------------------------------------
// Transfers & exit
// ---------------------------------------------------------------------------
app.post("/staff/:id/transfer", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = await requirePermission("staff.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null) || {};
  const staff = await first<any>(c.env.DB, "SELECT * FROM staff WHERE tenant_id = ? AND id = ?", [t.tenantId, c.req.param("id")]);
  if (!staff) return c.json({ error: "not found" }, 404);
  if (!body.effectiveDate) return c.json({ error: "effectiveDate required" }, 400);
  const id = newId("trf");
  await run(c.env.DB,
    "INSERT INTO staff_transfers (id, tenant_id, staff_id, from_campus_id, to_campus_id, from_department_id, to_department_id, effective_date, reason, requested_by) VALUES (?,?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, staff.id, staff.campus_id || null, body.toCampusId || null, staff.department_id || null, body.toDepartmentId || null, body.effectiveDate, body.reason || null, user.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "staff.transfer_requested", targetType: "staff_transfer", targetId: id, metadata: { staffId: staff.id } });
  return c.json({ id }, 201);
});

app.post("/transfers/:id/decide", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = await requirePermission("approvals.decide")(c); if (r) return r;
  const body = await c.req.json().catch(() => null) || {};
  const trf = await first<any>(c.env.DB, "SELECT * FROM staff_transfers WHERE tenant_id = ? AND id = ?", [t.tenantId, c.req.param("id")]);
  if (!trf) return c.json({ error: "not found" }, 404);
  if (body.decision === "rejected") {
    await run(c.env.DB, "UPDATE staff_transfers SET status='cancelled', approved_by=? WHERE tenant_id=? AND id=?", [user.id, t.tenantId, trf.id]);
    return c.json({ ok: true, status: "cancelled" });
  }
  await run(c.env.DB, "UPDATE staff_transfers SET status='completed', approved_by=? WHERE tenant_id=? AND id=?", [user.id, t.tenantId, trf.id]);
  await run(c.env.DB, "UPDATE staff SET campus_id=COALESCE(?, campus_id), department_id=COALESCE(?, department_id), updated_at=? WHERE tenant_id=? AND id=?",
    [trf.to_campus_id, trf.to_department_id, new Date().toISOString(), t.tenantId, trf.staff_id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "staff.transferred", targetType: "staff", targetId: trf.staff_id, metadata: { transferId: trf.id } });
  return c.json({ ok: true, status: "completed" });
});

app.post("/staff/:id/exit", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const r = await requirePermission("staff.write")(c); if (r) return r;
  const staff = await first<any>(c.env.DB, "SELECT * FROM staff WHERE tenant_id = ? AND id = ?", [t.tenantId, c.req.param("id")]);
  if (!staff) return c.json({ error: "not found" }, 404);
  const body = await c.req.json().catch(() => null) || {};
  const refused = await refuseHigher(c, staff.user_id, staff.id); if (refused) return refused;
  // Access ends first: if that is refused, nothing else has changed.
  if (staff.user_id && await first(c.env.DB, "SELECT id FROM memberships WHERE tenant_id=? AND user_id=?", [t.tenantId, staff.user_id])) {
    const ended = await endMembership({ env: c.env, tenantId: t.tenantId, userId: staff.user_id, actorUserId: user.id, status: "suspended", reason: body.reason || "staff exit" });
    if (!ended) return c.json({ error: "a school must keep at least one active administrator", code: "last_admin" }, 409);
  }
  await run(c.env.DB, "UPDATE staff SET status='exited', end_date=?, updated_at=? WHERE tenant_id=? AND id=?",
    [body.endDate || new Date().toISOString().slice(0, 10), new Date().toISOString(), t.tenantId, staff.id]);
  await run(c.env.DB, "UPDATE staff_role_assignments SET status='revoked' WHERE tenant_id=? AND staff_id=?", [t.tenantId, staff.id]);
  await run(c.env.DB, "UPDATE staff_appointments SET status='ended', end_date=? WHERE tenant_id=? AND staff_id=?", [body.endDate || new Date().toISOString().slice(0, 10), t.tenantId, staff.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "staff.exited", targetType: "staff", targetId: staff.id, metadata: { reason: body.reason || null } });
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------
app.get("/dashboard", async (c) => {
  const t = c.get("tenant")!;
  const r = await requireAny(c, "staff.read"); if (r) return r;
  const tenantId = t.tenantId;
  const [totals, byCategory, byCampus, byDepartment, pendingDocs, pendingApprovals, invites, expired, incomplete, students, guardians] = await Promise.all([
    first<any>(c.env.DB, "SELECT COUNT(*) AS total, SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) AS active, SUM(CASE WHEN onboarding_status IN ('draft','pending_approval','imported') THEN 1 ELSE 0 END) AS pending FROM staff WHERE tenant_id=?", [tenantId]),
    all<any>(c.env.DB, "SELECT category_code, COUNT(*) AS count FROM staff WHERE tenant_id=? GROUP BY category_code ORDER BY count DESC", [tenantId]),
    all<any>(c.env.DB, "SELECT c.name AS campus, COUNT(s.id) AS count FROM staff s LEFT JOIN campuses c ON c.id=s.campus_id WHERE s.tenant_id=? GROUP BY s.campus_id", [tenantId]),
    all<any>(c.env.DB, "SELECT d.name AS department, COUNT(s.id) AS count FROM staff s LEFT JOIN departments d ON d.id=s.department_id WHERE s.tenant_id=? GROUP BY s.department_id", [tenantId]),
    first<any>(c.env.DB, "SELECT COUNT(*) AS count FROM staff_documents WHERE tenant_id=? AND status='pending'", [tenantId]),
    first<any>(c.env.DB, "SELECT COUNT(*) AS count FROM onboarding_approvals WHERE tenant_id=? AND status='pending'", [tenantId]),
    first<any>(c.env.DB, "SELECT COUNT(*) AS count FROM staff_invitations WHERE tenant_id=? AND status='pending'", [tenantId]),
    first<any>(c.env.DB, "SELECT COUNT(*) AS count FROM staff_qualifications WHERE tenant_id=? AND expires_on IS NOT NULL AND expires_on < date('now')", [tenantId]),
    first<any>(c.env.DB, "SELECT COUNT(*) AS count FROM staff WHERE tenant_id=? AND onboarding_pct < 80", [tenantId]),
    first<any>(c.env.DB, "SELECT COUNT(*) AS count FROM students WHERE tenant_id=? AND status='active'", [tenantId]),
    first<any>(c.env.DB, "SELECT COUNT(DISTINCT student_id) AS count FROM guardians WHERE tenant_id=?", [tenantId]),
  ]);
  return c.json({
    totals: totals || {},
    byCategory, byCampus, byDepartment,
    pendingDocuments: pendingDocs?.count || 0,
    pendingApprovals: pendingApprovals?.count || 0,
    pendingInvitations: invites?.count || 0,
    expiredQualifications: expired?.count || 0,
    incompleteProfiles: incomplete?.count || 0,
    activeStudents: students?.count || 0,
    studentsWithGuardians: guardians?.count || 0,
  });
});

export default app;
