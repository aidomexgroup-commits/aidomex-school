import type { Env } from "../types";
import { first, newId, now, run } from "./db";
import { audit } from "./audit";

/**
 * One membership per person and school. These helpers are the only code that
 * activates, suspends or changes the role of an existing membership.
 */
export const MEMBERSHIP_STATUSES = ["invited", "pending", "active", "suspended", "revoked"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

const RANK: Record<string, number> = { student: 1, parent: 1, staff: 2, teacher: 3, bursar: 3, admin: 4, owner: 5 };

/** The other active administrators, or none. Used inside the UPDATE so it cannot race. */
const OTHER_ADMIN = `EXISTS (SELECT 1 FROM memberships o JOIN platform_users ou ON ou.id = o.user_id
   WHERE o.tenant_id = memberships.tenant_id AND o.user_id <> memberships.user_id
     AND o.role IN ('owner','admin') AND o.status = 'active' AND ou.status = 'active')`;

type Actor = { env: Env; tenantId: string; userId: string; actorUserId: string | null; reason?: string | null };
export type JoinResult = { ok: true; role: string } | { ok: false; code: "membership_suspended" };

/**
 * Adds somebody or raises their role. Joining never lowers a role (that could
 * remove the last administrator) and never restores a suspended or revoked
 * member: only an administrator's explicit decision may do that.
 */
export async function joinSchool(a: Actor & { role: string }): Promise<JoinResult> {
  const existing = await first<any>(a.env.DB, "SELECT id, role, status FROM memberships WHERE tenant_id = ? AND user_id = ?", [a.tenantId, a.userId]);
  const ts = now();
  if (!existing) {
    await run(
      a.env.DB,
      `INSERT INTO memberships (id, tenant_id, user_id, role, status, status_reason, status_changed_by, status_changed_at)
       VALUES (?,?,?,?,'active',?,?,?)`,
      [newId("mem"), a.tenantId, a.userId, a.role, a.reason || null, a.actorUserId, ts],
    );
    await audit(a.env, { tenantId: a.tenantId, actorUserId: a.actorUserId, action: "membership.activated", targetType: "platform_user", targetId: a.userId, metadata: { role: a.role } });
    return { ok: true, role: a.role };
  }
  if (existing.status === "suspended" || existing.status === "revoked") return { ok: false, code: "membership_suspended" };
  const keep = existing.status === "active" && (RANK[existing.role] || 0) > (RANK[a.role] || 0);
  const role = keep ? existing.role : a.role;
  const res = await run(
    a.env.DB,
    `UPDATE memberships SET role = ?, status = 'active', status_reason = ?, status_changed_by = ?, status_changed_at = ?
      WHERE id = ? AND status = ? AND role = ?`,
    [role, a.reason || null, a.actorUserId, ts, existing.id, existing.status, existing.role],
  );
  // Somebody changed the membership in between. Refuse rather than guess.
  if (!res.meta?.changes) return { ok: false, code: "membership_suspended" };
  if (role !== existing.role || existing.status !== "active") {
    await audit(a.env, { tenantId: a.tenantId, actorUserId: a.actorUserId, action: "membership.role_changed", targetType: "platform_user", targetId: a.userId, metadata: { from: existing.role, to: role, previousStatus: existing.status } });
  }
  return { ok: true, role };
}

/** Suspends or revokes a membership. Returns false when it would leave no active administrator. */
export async function endMembership(a: Actor & { status: "suspended" | "revoked" }): Promise<boolean> {
  const res = await run(
    a.env.DB,
    `UPDATE memberships SET status = ?, status_reason = ?, status_changed_by = ?, status_changed_at = ?
      WHERE tenant_id = ? AND user_id = ?
        AND (role NOT IN ('owner','admin') OR status <> 'active' OR ${OTHER_ADMIN})`,
    [a.status, a.reason || null, a.actorUserId, now(), a.tenantId, a.userId],
  );
  if (!res.meta?.changes) return false;
  await audit(a.env, { tenantId: a.tenantId, actorUserId: a.actorUserId, action: `membership.${a.status}`, targetType: "platform_user", targetId: a.userId });
  return true;
}
