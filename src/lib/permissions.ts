import { all, first } from "./db";

export type ScopeEnvelope = {
  tenantWide: boolean;
  campuses: string[];
  departments: string[];
  classes: string[];
  selfOnly: boolean;
};

const TENANT_WIDE_MEMBERSHIP_ROLES = new Set(["owner", "admin"]);

/** Role codes that apply to a user: their membership role plus assigned system roles. */
export async function effectiveRoleCodes(
  db: D1Database,
  tenantId: string,
  userId: string,
  membershipRole: string | null,
): Promise<string[]> {
  const roles = new Set<string>();
  if (membershipRole) roles.add(membershipRole);

  const assignments = await all<any>(
    db,
    `SELECT ra.role_code
       FROM staff_role_assignments ra
       JOIN staff s ON s.id = ra.staff_id
      WHERE ra.tenant_id = ? AND s.user_id = ? AND ra.status = 'active'
        AND (ra.expires_on IS NULL OR ra.expires_on >= date('now'))`,
    [tenantId, userId],
  );
  for (const a of assignments) roles.add(a.role_code);

  const disabled = await all<any>(
    db,
    "SELECT role_code FROM tenant_role_settings WHERE tenant_id = ? AND is_active = 0",
    [tenantId],
  );
  for (const d of disabled) roles.delete(d.role_code);

  return [...roles];
}

export async function hasAnyPermission(
  db: D1Database,
  tenantId: string,
  roles: string[],
  permission: string,
): Promise<boolean> {
  if (!roles.length) return false;
  const placeholders = roles.map(() => "?").join(",");
  const legacy = await first<any>(
    db,
    `SELECT 1 AS ok FROM role_permissions WHERE role IN (${placeholders}) AND permission = ? LIMIT 1`,
    [...roles, permission],
  );
  if (legacy) return true;

  const catalog = await first<any>(
    db,
    `SELECT 1 AS ok FROM role_catalog_permissions WHERE role_code IN (${placeholders}) AND permission = ? LIMIT 1`,
    [...roles, permission],
  );
  if (catalog) return true;

  const custom = await all<any>(
    db,
    `SELECT permissions_json FROM custom_roles WHERE tenant_id = ? AND code IN (${placeholders}) AND is_active = 1`,
    [tenantId, ...roles],
  );
  return custom.some((r) => {
    try {
      const perms = JSON.parse(r.permissions_json || "[]");
      return Array.isArray(perms) && (perms.includes(permission) || perms.includes("*"));
    } catch {
      return false;
    }
  });
}

/** Resolve the intersection of allowed campus/department/class scopes for a user. */
export async function getScopeEnvelope(
  db: D1Database,
  tenantId: string,
  userId: string,
  membershipRole: string | null,
): Promise<ScopeEnvelope> {
  const assignments = await all<any>(
    db,
    `SELECT ra.scope_type, ra.scope_id
       FROM staff_role_assignments ra
       JOIN staff s ON s.id = ra.staff_id
      WHERE ra.tenant_id = ? AND s.user_id = ? AND ra.status = 'active'
        AND (ra.expires_on IS NULL OR ra.expires_on >= date('now'))`,
    [tenantId, userId],
  );

  const env: ScopeEnvelope = { tenantWide: false, campuses: [], departments: [], classes: [], selfOnly: false };
  const staff = await first<any>(db, "SELECT id, role FROM staff WHERE tenant_id = ? AND user_id = ?", [tenantId, userId]);
  const roleIsBroad = membershipRole ? TENANT_WIDE_MEMBERSHIP_ROLES.has(membershipRole) : false;

  if (roleIsBroad || assignments.some((a) => a.scope_type === "tenant" && !a.scope_id)) {
    env.tenantWide = true;
  }

  for (const a of assignments) {
    if (!a.scope_id) continue;
    if (a.scope_type === "campus") env.campuses.push(a.scope_id);
    if (a.scope_type === "department") env.departments.push(a.scope_id);
    if (a.scope_type === "class") env.classes.push(a.scope_id);
  }

  // A teacher/class teacher without explicit tenant-wide scope is limited to assigned classes.
  if (staff && membershipRole && !roleIsBroad && !env.tenantWide && !env.campuses.length && !env.departments.length && !env.classes.length) {
    const taught = await all<any>(db, "SELECT class_id FROM class_subjects WHERE tenant_id = ? AND teacher_user_id = ?", [tenantId, userId]);
    env.classes.push(...taught.map((r) => r.class_id).filter(Boolean));
    if (!env.classes.length) env.selfOnly = true;
  }

  return env;
}

export function scopeAllowsCampus(env: ScopeEnvelope, campusId: string | null | undefined): boolean {
  if (env.tenantWide) return true;
  if (!campusId) return env.campuses.length === 0 && env.departments.length === 0;
  return env.campuses.includes(campusId);
}

export function scopeAllowsDepartment(env: ScopeEnvelope, departmentId: string | null | undefined): boolean {
  if (env.tenantWide) return true;
  if (!departmentId) return env.departments.length === 0 && env.campuses.length === 0;
  return env.departments.includes(departmentId);
}

/** Validates that a role is either in the global catalogue, a tenant custom role, or a legacy role. */
export async function resolveRoleCode(db: D1Database, tenantId: string, code: string): Promise<boolean> {
  const catalog = await first(db, "SELECT code FROM role_catalog WHERE code = ?", [code]);
  if (catalog) return true;
  const custom = await first(db, "SELECT id FROM custom_roles WHERE tenant_id = ? AND code = ? AND is_active = 1", [tenantId, code]);
  return !!custom;
}

export async function roleMembershipRole(db: D1Database, tenantId: string, code: string): Promise<string> {
  const catalog = await first<any>(db, "SELECT membership_role FROM role_catalog WHERE code = ?", [code]);
  if (catalog) return catalog.membership_role;
  const legacy = await first(db, "SELECT role FROM role_permissions WHERE role = ? LIMIT 1", [code]);
  if (legacy) return code;
  return "staff";
}
