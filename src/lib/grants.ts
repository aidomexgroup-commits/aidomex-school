import type { Env } from "../types";
import { first } from "./db";
import { audit } from "./audit";
import { can, isSelfPermission, loadAccess, permissionsForRoles, type Access } from "./access";
import { roleMembershipRole } from "./permissions";

/** Everything a person would hold after being given this role. */
export async function rolePermissions(db: D1Database, tenantId: string, roleCode: string): Promise<Set<string>> {
  const membershipRole = await roleMembershipRole(db, tenantId, roleCode);
  const map = await permissionsForRoles(db, tenantId, [...new Set([roleCode, membershipRole])]);
  return new Set([...map.values()].flatMap((s) => [...s]));
}

/** Permissions in the list that the giver does not hold. Empty means it may be given. */
export function missingPermissions(access: Access, permissions: Iterable<string>): string[] {
  return [...permissions].filter((p) => p === "*" || (!isSelfPermission(p) && !can(access, p)));
}

/** Nobody may give a role that holds more than they do. */
export async function canGrantRole(db: D1Database, access: Access, roleCode: string): Promise<boolean> {
  return missingPermissions(access, await rolePermissions(db, access.tenantId, roleCode)).length === 0;
}

/** The same rule for somebody who acted earlier, such as the sender of an invitation. */
export async function userCanGrantRole(db: D1Database, tenantId: string, userId: string | null, roleCode: string): Promise<boolean> {
  if (!userId) return false;
  const m = await first<any>(
    db,
    `SELECT m.role FROM memberships m JOIN platform_users u ON u.id = m.user_id
      WHERE m.tenant_id = ? AND m.user_id = ? AND m.status = 'active' AND u.status = 'active'`,
    [tenantId, userId],
  );
  if (!m) return false;
  return canGrantRole(db, await loadAccess(db, tenantId, userId, m.role), roleCode);
}

export async function auditGrantRefused(env: Env, access: Access, targetType: string, targetId: string | undefined, role: string) {
  await audit(env, { tenantId: access.tenantId, actorUserId: access.userId, action: "access.grant_refused", targetType, targetId, metadata: { role } });
}
