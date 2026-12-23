import { all } from "./db";

/**
 * What one person may do in one school. Built on the server for every request
 * from the database, so a role change or suspension applies at the next request.
 * Nothing here is ever read from the browser.
 */
export type ClassScope = "all" | string[];

export type RoleGrant = {
  code: string;
  permissions: Set<string>;
  /** Which classes' learners the permissions of this role reach. */
  classes: ClassScope;
};

export type Access = {
  tenantId: string;
  userId: string;
  membershipRole: string;
  grants: RoleGrant[];
  /** Students this person is linked to and the school has approved. */
  linkedStudentIds: string[];
};

export const OWNER_PERMISSION = "members.owners";

/** Permissions about the holder's own record. They open nobody else's data. */
export function isSelfPermission(permission: string): boolean {
  return permission === "self.read" || permission.startsWith("portal.");
}

/** "*" survives in custom roles made before this check existed. It never covers owners. */
function covers(permissions: Set<string>, permission: string): boolean {
  if (permissions.has(permission)) return true;
  return permissions.has("*") && permission !== OWNER_PERMISSION && !isSelfPermission(permission);
}

export function can(access: Access | null | undefined, ...anyOf: string[]): boolean {
  if (!access) return false;
  return anyOf.some((permission) => {
    // Being a parent is a fact about approved children, not a role to pick, so a
    // teacher with a child at the school needs no second membership.
    if (permission === "portal.parent" && access.membershipRole !== "student" && access.linkedStudentIds.length) return true;
    return access.grants.some((g) => covers(g.permissions, permission));
  });
}

/** Classes reached by the roles that grant any of these permissions. */
export function classScope(access: Access | null | undefined, ...anyOf: string[]): ClassScope {
  const ids = new Set<string>();
  for (const grant of access?.grants || []) {
    if (!anyOf.some((p) => covers(grant.permissions, p))) continue;
    if (grant.classes === "all") return "all";
    for (const id of grant.classes) ids.add(id);
  }
  return [...ids];
}

export function inClassScope(scope: ClassScope, classId: string | null | undefined): boolean {
  return scope === "all" || (!!classId && scope.includes(classId));
}

/** SQL limiting `column` to the scope. One bound parameter, whatever the number of classes. */
export function scopeSql(scope: ClassScope, column: string): { sql: string; params: any[] } {
  if (scope === "all") return { sql: "", params: [] };
  return { sql: ` AND ${column} IN (SELECT value FROM json_each(?))`, params: [JSON.stringify(scope)] };
}

/** Same, for a column holding a student id. */
export function studentScopeSql(scope: ClassScope, tenantId: string, column: string): { sql: string; params: any[] } {
  if (scope === "all") return { sql: "", params: [] };
  return {
    sql: ` AND ${column} IN (SELECT id FROM students WHERE tenant_id = ? AND class_id IN (SELECT value FROM json_each(?)))`,
    params: [tenantId, JSON.stringify(scope)],
  };
}

export async function permissionsForRoles(db: D1Database, tenantId: string, codes: string[]): Promise<Map<string, Set<string>>> {
  const map = new Map<string, Set<string>>(codes.map((c) => [c, new Set<string>()]));
  if (!codes.length) return map;
  const list = JSON.stringify(codes);
  const [rows, custom] = await Promise.all([
    all<any>(
      db,
      `SELECT role, permission FROM role_permissions WHERE role IN (SELECT value FROM json_each(?))
       UNION SELECT role_code, permission FROM role_catalog_permissions WHERE role_code IN (SELECT value FROM json_each(?))`,
      [list, list],
    ),
    all<any>(
      db,
      "SELECT code, permissions_json FROM custom_roles WHERE tenant_id = ? AND is_active = 1 AND code IN (SELECT value FROM json_each(?))",
      [tenantId, list],
    ),
  ]);
  for (const r of rows) map.get(r.role)?.add(r.permission);
  for (const r of custom) {
    try {
      const perms = JSON.parse(r.permissions_json || "[]");
      if (Array.isArray(perms)) for (const p of perms) if (typeof p === "string") map.get(r.code)?.add(p);
    } catch { /* an unreadable role grants nothing */ }
  }
  return map;
}

/** Builds the access of an ACTIVE member. Callers check the membership status first. */
export async function loadAccess(db: D1Database, tenantId: string, userId: string, membershipRole: string): Promise<Access> {
  const [assignments, disabled, taught, links] = await Promise.all([
    all<any>(
      db,
      `SELECT ra.role_code, ra.scope_type, ra.scope_id, rc.default_scope
         FROM staff_role_assignments ra
         JOIN staff s ON s.id = ra.staff_id AND s.tenant_id = ra.tenant_id
         LEFT JOIN role_catalog rc ON rc.code = ra.role_code
        WHERE ra.tenant_id = ? AND s.user_id = ? AND ra.status = 'active' AND s.status <> 'exited'
          AND (ra.starts_on IS NULL OR ra.starts_on <= date('now'))
          AND (ra.expires_on IS NULL OR ra.expires_on >= date('now'))`,
      [tenantId, userId],
    ),
    all<any>(db, "SELECT role_code FROM tenant_role_settings WHERE tenant_id = ? AND is_active = 0", [tenantId]),
    all<any>(db, "SELECT DISTINCT class_id FROM class_subjects WHERE tenant_id = ? AND teacher_user_id = ?", [tenantId, userId]),
    all<any>(
      db,
      `SELECT DISTINCT g.student_id FROM guardians g JOIN students s ON s.id = g.student_id AND s.tenant_id = g.tenant_id
        WHERE g.tenant_id = ? AND g.user_id = ? AND g.link_status = 'approved'`,
      [tenantId, userId],
    ),
  ]);

  const off = new Set(disabled.map((d) => d.role_code));
  const taughtClasses: string[] = taught.map((r) => r.class_id).filter(Boolean);

  const campusIds = assignments.filter((a) => a.scope_type === "campus" && a.scope_id).map((a) => a.scope_id);
  const campusClasses = campusIds.length
    ? await all<any>(db, "SELECT id, campus_id FROM classes WHERE tenant_id = ? AND campus_id IN (SELECT value FROM json_each(?))", [tenantId, JSON.stringify(campusIds)])
    : [];

  const scopes: { code: string; classes: ClassScope }[] = [];
  if (!off.has(membershipRole)) {
    // Teaching reaches assigned classes only. Parents and students reach nobody's
    // class: they use their own approved links.
    const classes: ClassScope = membershipRole === "teacher" ? taughtClasses
      : membershipRole === "parent" || membershipRole === "student" ? [] : "all";
    scopes.push({ code: membershipRole, classes });
  }
  for (const a of assignments) {
    if (off.has(a.role_code)) continue;
    let classes: ClassScope;
    if (a.scope_type === "class" && a.scope_id) classes = [a.scope_id, ...taughtClasses];
    // Teaching roles were stored with the whole school as scope unless somebody
    // chose otherwise, so that value alone must not open every class.
    else if (["class", "department", "self"].includes(a.default_scope)) classes = taughtClasses;
    else if (a.scope_type === "campus" && a.scope_id) classes = campusClasses.filter((c) => c.campus_id === a.scope_id).map((c) => c.id);
    else if (a.scope_type === "tenant") classes = "all";
    else classes = taughtClasses;
    scopes.push({ code: a.role_code, classes });
  }
  // A teacher given a class through their staff record needs no subject
  // allocation to see it. Only teaching roles count: a librarian role limited to
  // a campus must not widen what the same person sees as a teacher.
  if (membershipRole === "teacher" && scopes[0]?.code === "teacher") {
    const assigned = assignments
      .filter((a) => a.scope_type === "class" && a.scope_id && ["class", "department"].includes(a.default_scope) && !off.has(a.role_code))
      .map((a) => a.scope_id as string);
    scopes[0].classes = [...new Set([...taughtClasses, ...assigned])];
  }

  const permissions = await permissionsForRoles(db, tenantId, [...new Set(scopes.map((s) => s.code))]);
  return {
    tenantId,
    userId,
    membershipRole,
    grants: scopes.map((s) => ({ ...s, permissions: permissions.get(s.code) || new Set() })),
    linkedStudentIds: links.map((l) => l.student_id),
  };
}
