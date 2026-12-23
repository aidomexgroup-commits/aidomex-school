import { all, first } from "./db";

export type ScopeEnvelope = {
  tenantWide: boolean;
  campuses: string[];
  departments: string[];
};

const TENANT_WIDE_MEMBERSHIP_ROLES = new Set(["owner", "admin"]);

/** Campuses and departments whose STAFF a user may see. Learners use lib/access.ts. */
export async function getScopeEnvelope(
  db: D1Database,
  tenantId: string,
  userId: string,
  membershipRole: string | null,
): Promise<ScopeEnvelope> {
  const assignments = await all<any>(
    db,
    `SELECT ra.scope_type, ra.scope_id, rc.default_scope
       FROM staff_role_assignments ra
       JOIN staff s ON s.id = ra.staff_id
       LEFT JOIN role_catalog rc ON rc.code = ra.role_code
      WHERE ra.tenant_id = ? AND s.user_id = ? AND ra.status = 'active'
        AND (ra.expires_on IS NULL OR ra.expires_on >= date('now'))`,
    [tenantId, userId],
  );

  const env: ScopeEnvelope = { tenantWide: false, campuses: [], departments: [] };
  // Teaching roles were stored with the whole school as scope by default, so for
  // them that value does not open the whole staff directory.
  const wide = assignments.some((a) => a.scope_type === "tenant" && !a.scope_id && !["class", "department", "self"].includes(a.default_scope));
  if (wide || (membershipRole && TENANT_WIDE_MEMBERSHIP_ROLES.has(membershipRole))) env.tenantWide = true;

  for (const a of assignments) {
    if (!a.scope_id) continue;
    if (a.scope_type === "campus") env.campuses.push(a.scope_id);
    if (a.scope_type === "department") env.departments.push(a.scope_id);
  }

  return env;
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
  // A school's own role never decides the membership role, whatever its code is.
  const custom = await first(db, "SELECT id FROM custom_roles WHERE tenant_id = ? AND code = ?", [tenantId, code]);
  if (custom) return "staff";
  const legacy = await first(db, "SELECT role FROM role_permissions WHERE role = ? LIMIT 1", [code]);
  if (legacy) return code;
  return "staff";
}
