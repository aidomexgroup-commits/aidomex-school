import type { Env } from "../types";
import { all, first, newId, now } from "./db";
import { hashIdentifier, timingSafeEqualHex } from "./otp";

export type TargetType = "user" | "school";
export type Kind = "warn" | "limit" | "suspend" | "reinstate" | "sign_out" | "listing_hidden" | "listing_approved";
export const APPEALABLE: Kind[] = ["warn", "limit", "suspend", "sign_out", "listing_hidden"];
/** A request for a second person is valid this long. */
export const REQUEST_DAYS = 7;

/** Platform staff are handled under "Platform staff", which protects the last owner. */
const NOT_STAFF = "NOT EXISTS (SELECT 1 FROM platform_staff p WHERE p.user_id = platform_users.id AND p.status <> 'removed')";
const OPEN = "status NOT IN ('suspended','cancelled')";
const RESTORE = "status = CASE WHEN status = 'suspended' THEN COALESCE(status_before_suspension, 'active') ELSE status END, status_before_suspension = NULL";

type Change = { sql: string; params: any[] };
/** The change itself. It matches no row when it does not apply, and then nothing is recorded. */
function changeFor(type: TargetType, id: string, kind: Kind, reason: string, ts: string): Change {
  if (type === "user") {
    switch (kind) {
      case "limit": return { sql: `UPDATE platform_users SET limited_at = ? WHERE id = ? AND status = 'active' AND limited_at IS NULL AND ${NOT_STAFF}`, params: [ts, id] };
      case "suspend": return { sql: `UPDATE platform_users SET status = 'suspended' WHERE id = ? AND status = 'active' AND ${NOT_STAFF}`, params: [id] };
      case "reinstate": return { sql: "UPDATE platform_users SET status = 'active', limited_at = NULL WHERE id = ? AND (status = 'suspended' OR limited_at IS NOT NULL)", params: [id] };
      default: return { sql: `UPDATE platform_users SET id = id WHERE id = ? AND ${NOT_STAFF}`, params: [id] };
    }
  }
  switch (kind) {
    case "limit": return { sql: `UPDATE tenants SET limited_at = ?, updated_at = ? WHERE id = ? AND ${OPEN} AND limited_at IS NULL`, params: [ts, ts, id] };
    case "suspend": return { sql: `UPDATE tenants SET status_before_suspension = status, status = 'suspended', updated_at = ? WHERE id = ? AND ${OPEN}`, params: [ts, id] };
    case "reinstate": return { sql: `UPDATE tenants SET ${RESTORE}, limited_at = NULL, updated_at = ? WHERE id = ? AND (status = 'suspended' OR limited_at IS NOT NULL)`, params: [ts, id] };
    case "listing_hidden": return {
      sql: `UPDATE tenants SET listing_review = 'declined', is_public_listing = 0, public_page_status = 'unpublished',
              listing_reviewed_at = ?, listing_review_reason = ?, updated_at = ? WHERE id = ? AND listing_review IN ('pending','approved')`,
      params: [ts, reason, ts, id],
    };
    default: return { sql: "UPDATE tenants SET id = id WHERE id = ?", params: [id] };
  }
}
/** Ends only the action that was appealed: a separate limit stays. */
function reversalFor(type: TargetType, id: string, kind: Kind, ts: string): Change | null {
  if (type === "user") {
    if (kind === "limit") return { sql: "UPDATE platform_users SET limited_at = NULL WHERE id = ?", params: [id] };
    if (kind === "suspend") return { sql: "UPDATE platform_users SET status = 'active' WHERE id = ? AND status = 'suspended'", params: [id] };
    return null;
  }
  if (kind === "limit") return { sql: "UPDATE tenants SET limited_at = NULL, updated_at = ? WHERE id = ?", params: [ts, id] };
  if (kind === "suspend") return { sql: `UPDATE tenants SET ${RESTORE}, updated_at = ? WHERE id = ? AND status = 'suspended'`, params: [ts, id] };
  // The page may have changed since, so it is looked at once more before it is public.
  if (kind === "listing_hidden") return { sql: "UPDATE tenants SET listing_review = 'pending', public_page_status = 'in_review', listing_requested_at = ?, updated_at = ? WHERE id = ? AND listing_review = 'declined'", params: [ts, ts, id] };
  return null;
}

const AUDIT_NAME: Partial<Record<Kind, string>> = { listing_hidden: "listing_declined", listing_approved: "listing_approved" };
const auditRow = (env: Env, actorId: string, action: string, type: TargetType, id: string, metadata: object, tenantId: string | null) =>
  env.DB.prepare(
    `INSERT INTO audit_logs (id, tenant_id, actor_user_id, action, target_type, target_id, metadata_json) SELECT ?,?,?,?,?,?,? WHERE changes() > 0`,
  ).bind(newId("aud"), tenantId, actorId, `command.${action}`, type === "user" ? "platform_user" : "tenant", id, JSON.stringify(metadata));

export type Act = {
  type: TargetType; id: string; kind: Kind; reason: string; actorId: string;
  /** Replaces the standard change, for approvals that depend on the version seen. */
  change?: Change;
  /** The waiting request that this confirms. */
  requestId?: string;
};

/**
 * The only way staff act on an account or a school. The change, its record and
 * the audit entry are saved together or not at all; then the person is told.
 * Returns the id of the action, or null when nothing could be changed.
 */
export async function act(env: Env, a: Act): Promise<string | null> {
  const ts = now();
  const id = a.requestId || newId("mod");
  const change = a.change || changeFor(a.type, a.id, a.kind, a.reason, ts);
  const oldest = new Date(Date.now() - REQUEST_DAYS * 86400_000).toISOString();
  const statements = [
    a.requestId
      ? env.DB.prepare(`${change.sql} AND EXISTS (SELECT 1 FROM moderation_actions r WHERE r.id = ? AND r.status = 'requested' AND r.actor_id <> ? AND r.created_at > ?)`).bind(...change.params, id, a.actorId, oldest)
      : env.DB.prepare(change.sql).bind(...change.params),
    a.requestId
      ? env.DB.prepare("UPDATE moderation_actions SET status = 'done', confirmed_by = ?, decided_at = ? WHERE id = ? AND status = 'requested' AND changes() > 0").bind(a.actorId, ts, id)
      : env.DB.prepare("INSERT INTO moderation_actions (id, target_type, target_id, kind, reason, actor_id, created_at, decided_at) SELECT ?,?,?,?,?,?,?,? WHERE changes() > 0").bind(id, a.type, a.id, a.kind, a.reason, a.actorId, ts, ts),
    auditRow(env, a.actorId, AUDIT_NAME[a.kind] || `${a.type}_${a.kind}`, a.type, a.id, { reason: a.reason }, AUDIT_NAME[a.kind] ? a.id : null),
  ];
  // These run only when the action was recorded.
  const recorded = "EXISTS (SELECT 1 FROM moderation_actions x WHERE x.id = ? AND x.status = 'done')";
  const lifts = a.kind === "reinstate" ? ["limit", "suspend"] : a.kind === "listing_approved" ? ["listing_hidden"] : [];
  if (lifts.length) {
    statements.push(env.DB.prepare(
      `UPDATE moderation_actions SET lifted_at = ? WHERE target_type = ? AND target_id = ? AND lifted_at IS NULL AND status = 'done' AND kind IN (SELECT value FROM json_each(?)) AND ${recorded}`,
    ).bind(ts, a.type, a.id, JSON.stringify(lifts), id));
  }
  if (a.kind === "sign_out" || (a.kind === "suspend" && a.type === "user")) {
    const people = a.type === "user" ? "user_id = ?" : "user_id IN (SELECT user_id FROM memberships WHERE tenant_id = ? AND status = 'active')";
    statements.push(
      env.DB.prepare(`UPDATE auth_sessions SET revoked_at = ? WHERE ${people} AND revoked_at IS NULL AND ${recorded}`).bind(ts, a.id, id),
      env.DB.prepare(`UPDATE sync_devices SET status = 'revoked', revoked_at = ? WHERE ${a.type === "user" ? "user_id" : "tenant_id"} = ? AND status = 'active' AND ${recorded}`).bind(ts, a.id, id),
    );
  }
  const [changed] = await env.DB.batch(statements);
  if (!changed.meta?.changes) return null;
  await tell(env, { id, type: a.type, targetId: a.id }, a.kind);
  return id;
}

/** Records a request that has no effect until a second person confirms it. */
export async function requestSchoolSuspension(env: Env, schoolId: string, reason: string, actorId: string): Promise<boolean> {
  const oldest = new Date(Date.now() - REQUEST_DAYS * 86400_000).toISOString();
  const [, saved] = await env.DB.batch([
    env.DB.prepare("UPDATE moderation_actions SET status = 'refused' WHERE target_type = 'school' AND target_id = ? AND status = 'requested' AND created_at <= ?").bind(schoolId, oldest),
    env.DB.prepare(
      `INSERT OR IGNORE INTO moderation_actions (id, target_type, target_id, kind, reason, status, actor_id, created_at)
       SELECT ?,'school',id,'suspend',?,'requested',?,? FROM tenants WHERE id = ? AND ${OPEN}`,
    ).bind(newId("mod"), reason, actorId, now(), schoolId),
    auditRow(env, actorId, "school_suspend_requested", "school", schoolId, { reason }, null),
  ]);
  return !!saved.meta?.changes;
}

export async function refuseRequest(env: Env, request: { id: string; target_id: string }, actorId: string, reason: string): Promise<boolean> {
  const [done] = await env.DB.batch([
    env.DB.prepare("UPDATE moderation_actions SET status = 'refused', confirmed_by = ?, decided_at = ? WHERE id = ? AND status = 'requested'").bind(actorId, now(), request.id),
    auditRow(env, actorId, "school_suspend_refused", "school", request.target_id, { reason }, null),
  ]);
  return !!done.meta?.changes;
}

/** Decides an appeal. Accepting it also ends the action when it still applies. */
export async function decideAppeal(env: Env, action: any, actorId: string, accept: boolean, answer: string): Promise<boolean> {
  const ts = now();
  const status = accept ? "accepted" : "refused";
  const statements = [
    env.DB.prepare(
      `UPDATE moderation_appeals SET status = ?, answer = ?, decided_by = ?, decided_at = ? WHERE action_id = ? AND status = 'open'
         AND EXISTS (SELECT 1 FROM moderation_actions m WHERE m.id = action_id AND m.actor_id <> ? AND COALESCE(m.confirmed_by,'') <> ?)`,
    ).bind(status, answer, actorId, ts, action.id, actorId, actorId),
    auditRow(env, actorId, `appeal_${status}`, action.target_type, action.target_id, { reason: answer }, null),
  ];
  if (accept) {
    const ours = "EXISTS (SELECT 1 FROM moderation_appeals p JOIN moderation_actions m ON m.id = p.action_id WHERE p.action_id = ? AND p.status = 'accepted' AND p.decided_by = ? AND p.decided_at = ? AND m.lifted_at IS NULL)";
    const reversal = reversalFor(action.target_type, action.target_id, action.kind, ts);
    if (reversal) statements.push(env.DB.prepare(`${reversal.sql} AND ${ours}`).bind(...reversal.params, action.id, actorId, ts));
    statements.push(env.DB.prepare(`UPDATE moderation_actions SET lifted_at = ? WHERE id = ? AND ${ours}`).bind(ts, action.id, action.id, actorId, ts));
  }
  const [done] = await env.DB.batch(statements);
  if (!done.meta?.changes) return false;
  await tell(env, { id: action.id, type: action.target_type, targetId: action.target_id }, `appeal_${status}`);
  return true;
}

// ---------- Telling people ----------

/** Opens one action and its appeal without signing in, because a suspended person cannot. */
export const appealKey = async (env: Env, id: string) => `${id}.${await hashIdentifier(env.JWT_SECRET, "moderation-appeal", id)}`;
export const appealPath = async (env: Env, id: string) => `/appeal#${await appealKey(env, id)}`;

export async function actionFromKey(env: Env, key: unknown): Promise<any | null> {
  if (typeof key !== "string" || key.length > 200) return null;
  const id = key.split(".")[0];
  if (!timingSafeEqualHex(await appealKey(env, id), key)) return null;
  return first<any>(env.DB, "SELECT * FROM moderation_actions WHERE id = ? AND status = 'done'", [id]);
}

/** The person, or the school's administrators. The email holds no reason, only a private link to it. */
async function tell(env: Env, a: { id: string; type: TargetType; targetId: string }, kind: string): Promise<void> {
  const people = await all<any>(
    env.DB,
    a.type === "user"
      ? "SELECT email FROM platform_users WHERE id = ?"
      : "SELECT u.email FROM memberships m JOIN platform_users u ON u.id = m.user_id WHERE m.tenant_id = ? AND m.role IN ('owner','admin') AND m.status = 'active' ORDER BY m.created_at LIMIT 20",
    [a.targetId],
  );
  const path = await appealPath(env, a.id);
  for (const { email } of people) {
    try { await env.NOTIFICATIONS.send({ type: "account_notice", to: email, about: a.type, kind, path }); }
    catch (error: any) { console.error("account notice not queued", { kind, name: error?.name || "unknown" }); }
  }
}
