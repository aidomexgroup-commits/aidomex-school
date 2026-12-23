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
    const added = await run(
      a.env.DB,
      `INSERT INTO memberships (id, tenant_id, user_id, role, status, status_reason, status_changed_by, status_changed_at)
       VALUES (?,?,?,?,'active',?,?,?) ON CONFLICT DO NOTHING`,
      [newId("mem"), a.tenantId, a.userId, a.role, a.reason || null, a.actorUserId, ts],
    );
    // Somebody added this person a moment ago: apply the rules for a member.
    if (!added.meta?.changes) return joinSchool(a);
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
  await audit(a.env, { tenantId: a.tenantId, actorUserId: a.actorUserId, action: `membership.${a.status}`, targetType: "platform_user", targetId: a.userId, metadata: { reason: a.reason || null } });
  return true;
}

const HAS_CHILD = "EXISTS (SELECT 1 FROM guardians g WHERE g.tenant_id = memberships.tenant_id AND g.user_id = memberships.user_id AND g.link_status = 'approved')";

/** A parent without an approved child waits outside, until the school approves one. */
export async function pauseParent(a: Actor): Promise<void> {
  const res = await run(
    a.env.DB,
    `UPDATE memberships SET status = 'pending', status_reason = 'no approved child', status_changed_by = ?, status_changed_at = ?
      WHERE tenant_id = ? AND user_id = ? AND role = 'parent' AND status = 'active' AND NOT ${HAS_CHILD}`,
    [a.actorUserId, now(), a.tenantId, a.userId],
  );
  if (res.meta?.changes) await audit(a.env, { tenantId: a.tenantId, actorUserId: a.actorUserId, action: "membership.pending", targetType: "platform_user", targetId: a.userId });
}

/** An administrator's decision to let somebody back in. `from` must still be the current status. */
export async function restoreMembership(a: Actor & { from: string; role: string }): Promise<"active" | "pending" | null> {
  const res = await run(
    a.env.DB,
    `UPDATE memberships SET role = ?1, status = CASE WHEN ?1 = 'parent' AND NOT ${HAS_CHILD} THEN 'pending' ELSE 'active' END,
            status_reason = ?2, status_changed_by = ?3, status_changed_at = ?4
      WHERE tenant_id = ?5 AND user_id = ?6 AND status = ?7`,
    [a.role, a.reason || null, a.actorUserId, now(), a.tenantId, a.userId, a.from],
  );
  if (!res.meta?.changes) return null;
  const row = await first<any>(a.env.DB, "SELECT status FROM memberships WHERE tenant_id = ? AND user_id = ?", [a.tenantId, a.userId]);
  await audit(a.env, { tenantId: a.tenantId, actorUserId: a.actorUserId, action: "membership.restored", targetType: "platform_user", targetId: a.userId, metadata: { role: a.role, from: a.from, to: row?.status, reason: a.reason } });
  return row?.status === "active" ? "active" : "pending";
}
