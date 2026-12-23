import type { Context } from "hono";
import type { Env, AppVariables } from "../types";
import { can, loadAccess, type Access } from "./access";
import { all, first, newId, now, run } from "./db";
import { hashIdentifier, rateLimit, recordAuthEvent } from "./otp";
import { revokeCommandSessions } from "./platform";
import { matchTotpStep, useTotp } from "./totp";
import { hashToken, randomToken } from "./workforce";

type Ctx = Context<{ Bindings: Env; Variables: AppVariables }>;
export type SecondStep = "totp" | "recovery";

export const CHALLENGE_TTL_MS = 10 * 60 * 1000;
export const CHALLENGE_ATTEMPTS = 5;
export const GRACE_MS = 14 * 24 * 60 * 60 * 1000;
export const RECOVERY_CODES = 10;

/** Holding one of these is running the school or handling its money. */
const NEEDS_TWO_STEP = [
  "tenant.write", "roles.manage", "guardians.write",
  "payments.cash.write", "payments.cash.reverse", "payments.refund", "payments.config",
  "finance.write", "finance.approve", "payroll.write", "payroll.prepare",
];
export function needsTwoStep(access: Access | null | undefined): boolean {
  return !!access && (["owner", "admin", "bursar"].includes(access.membershipRole) || can(access, ...NEEDS_TWO_STEP));
}

/** The same question for the person as a whole: any of their schools, or platform staff. */
export async function personNeedsTwoStep(db: D1Database, userId: string): Promise<boolean> {
  if (await first(db, "SELECT 1 AS x FROM platform_staff WHERE user_id = ? AND status <> 'removed'", [userId])) return true;
  for (const m of await all<any>(db, "SELECT tenant_id, role FROM memberships WHERE user_id = ? AND status = 'active'", [userId])) {
    if (needsTwoStep(await loadAccess(db, m.tenant_id, userId, m.role))) return true;
  }
  return false;
}

/**
 * When somebody who needs two-step must have it. Null: they have it or do not
 * need it. People who worked here before it was required get two weeks, counted
 * from the first time it matters; everybody else sets it up first.
 */
export async function setupDeadline(db: D1Database, user: { id: string; twoStep: boolean }, access: Access | null): Promise<string | null> {
  if (user.twoStep || !needsTwoStep(access)) return null;
  const row = await first<any>(db, "SELECT ends_at FROM mfa_grace WHERE user_id = ?", [user.id]);
  if (!row) return "1970-01-01T00:00:00.000Z";
  if (row.ends_at) return row.ends_at;
  const ends = new Date(Date.now() + GRACE_MS).toISOString();
  await run(db, "UPDATE mfa_grace SET ends_at = ? WHERE user_id = ? AND ends_at IS NULL", [ends, user.id]);
  return ends;
}

export const SETUP_REQUIRED = { error: "Set up two-step sign-in to continue. Your role needs it.", code: "two_step_setup_required" };

// ---------- Recovery codes ----------

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 letters, none that look alike
const cleanCode = (value: unknown) => (typeof value === "string" ? value.toUpperCase().replace(/[^A-Z0-9]/g, "") : "");
const hashCode = (env: Env, userId: string, code: string) => hashIdentifier(env.JWT_SECRET, "mfa-recovery", `${userId}:${code}`);

/** Statements that replace all recovery codes, and the new codes to show once. */
async function newCodes(env: Env, userId: string, onlyIf = "1 = 1", params: any[] = []) {
  const codes = Array.from({ length: RECOVERY_CODES }, () => [...crypto.getRandomValues(new Uint8Array(10))].map((b) => LETTERS[b & 31]).join(""));
  const statements = [env.DB.prepare(`DELETE FROM mfa_recovery_codes WHERE user_id = ? AND ${onlyIf}`).bind(userId, ...params)];
  for (const code of codes) {
    statements.push(env.DB.prepare(`INSERT INTO mfa_recovery_codes (id, user_id, code_hash, created_at) SELECT ?,?,?,? WHERE ${onlyIf}`)
      .bind(newId("mrc"), userId, await hashCode(env, userId, code), now(), ...params));
  }
  return { statements, codes: codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`) };
}
export async function replaceRecoveryCodes(env: Env, userId: string): Promise<string[]> {
  const { statements, codes } = await newCodes(env, userId);
  await env.DB.batch(statements);
  return codes;
}
export async function recoveryCodesLeft(db: D1Database, userId: string): Promise<number> {
  return (await first<any>(db, "SELECT COUNT(*) AS n FROM mfa_recovery_codes WHERE user_id = ? AND used_at IS NULL", [userId]))?.n || 0;
}
async function useRecoveryCode(env: Env, userId: string, value: unknown): Promise<boolean> {
  const code = cleanCode(value);
  if (code.length !== 10) return false;
  const used = await run(env.DB, "UPDATE mfa_recovery_codes SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL", [now(), userId, await hashCode(env, userId, code)]);
  return !!used.meta?.changes;
}

// ---------- Checking a second step ----------

type Checked = { ok: true; method: SecondStep } | { ok: false; status: 401 | 429; code: string; error: string; retryAfter?: number };

/** Uses up one app code or one recovery code. Tries are counted for the person, wherever they are made. */
export async function checkSecondStep(env: Env, userId: string, given: { code?: unknown; recoveryCode?: unknown }): Promise<Checked> {
  const recovery = given.recoveryCode !== undefined && given.recoveryCode !== null && given.recoveryCode !== "";
  // Six digits can be guessed with patience, so there is also a limit for the day.
  const limits: [string, number, number][] = recovery
    ? [[`mfa:recovery:${userId}`, 10, 10 * 60 * 1000]]
    : [[`mfa:code:${userId}`, 10, 10 * 60 * 1000], [`mfa:code:day:${userId}`, 60, 24 * 60 * 60 * 1000]];
  for (const [key, max, window] of limits) {
    const limit = await rateLimit(env.DB, key, max, window);
    if (limit.allowed) continue;
    await recordAuthEvent(env.DB, { event: "mfa_rate_limited", userId });
    return { ok: false, status: 429, code: "too_many_attempts", error: "too many attempts", retryAfter: limit.retryAfterSeconds };
  }
  if (recovery ? await useRecoveryCode(env, userId, given.recoveryCode) : await useTotp(env.DB, userId, given.code)) {
    if (recovery) await recordAuthEvent(env.DB, { event: "mfa_recovery_code_used", userId });
    return { ok: true, method: recovery ? "recovery" : "totp" };
  }
  await recordAuthEvent(env.DB, { event: recovery ? "mfa_recovery_code_failed" : "mfa_failed", userId });
  return { ok: false, status: 401, code: "wrong_code", error: recovery ? "That recovery code is not valid, or was used before." : "That code is not valid. Wait for the next one and try again." };
}
export function refuseSecondStep(c: Ctx, r: Extract<Checked, { ok: false }>) {
  if (r.retryAfter) c.header("Retry-After", String(r.retryAfter));
  return c.json({ error: r.error, code: r.code, retryAfter: r.retryAfter }, r.status);
}

// ---------- Between the two steps of a sign-in ----------

/** Remembers that the first step was right. The answer opens nothing by itself. */
export async function startChallenge(env: Env, userId: string, firstStep: "password" | "email_code", tenantSlug: string | null) {
  const token = randomToken();
  const ts = now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM mfa_challenges WHERE user_id = ? AND expires_at < ?").bind(userId, ts),
    env.DB.prepare("INSERT INTO mfa_challenges (id, user_id, first_step, tenant_slug, created_at, expires_at) VALUES (?,?,?,?,?,?)")
      .bind(await hashToken(token), userId, firstStep, tenantSlug, ts, new Date(Date.now() + CHALLENGE_TTL_MS).toISOString()),
  ]);
  await recordAuthEvent(env.DB, { event: "mfa_challenge_started", userId });
  return { mfaRequired: true as const, challenge: token, expiresInSeconds: CHALLENGE_TTL_MS / 1000 };
}

/** Counts a try before anything is compared, so parallel guesses cannot pass the limit. */
export async function tryChallenge(env: Env, token: string): Promise<{ id: string; userId: string; tenantSlug: string | null } | null> {
  const id = await hashToken(token);
  const ts = now();
  const res = await run(env.DB, "UPDATE mfa_challenges SET attempts = attempts + 1 WHERE id = ? AND consumed_at IS NULL AND expires_at > ? AND attempts < ?", [id, ts, CHALLENGE_ATTEMPTS]);
  if (!res.meta?.changes) return null;
  const row = await first<any>(env.DB, "SELECT user_id, tenant_slug FROM mfa_challenges WHERE id = ?", [id]);
  return row && { id, userId: row.user_id, tenantSlug: row.tenant_slug };
}
export async function consumeChallenge(env: Env, id: string): Promise<boolean> {
  return !!(await run(env.DB, "UPDATE mfa_challenges SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL", [now(), id])).meta?.changes;
}
export function cancelChallenges(db: D1Database, userId: string) {
  return run(db, "UPDATE mfa_challenges SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL", [now(), userId]);
}

// ---------- Turning on, off and resetting ----------

/**
 * Confirms the waiting authenticator with its first code. Only now does two-step
 * start: the recovery codes are made in the same transaction, this session
 * counts as complete, and every other session ends.
 */
export async function confirmAuthenticator(env: Env, userId: string, sessionId: string | null, code: unknown): Promise<string[] | null> {
  const row = await first<any>(env.DB, "SELECT mfa_pending_secret AS secret, mfa_enabled AS enabled FROM platform_users WHERE id = ?", [userId]);
  const step = row?.secret ? await matchTotpStep(row.secret, code) : null;
  if (step === null) { await recordAuthEvent(env.DB, { event: "mfa_setup_failed", userId }); return null; }
  const ts = now();
  const mine = "EXISTS (SELECT 1 FROM platform_users WHERE id = ? AND mfa_secret = ? AND mfa_last_step = ?)";
  const mark = [userId, row.secret, step];
  const { statements, codes } = await newCodes(env, userId, mine, mark);
  const [won] = await env.DB.batch([
    env.DB.prepare("UPDATE platform_users SET mfa_secret = mfa_pending_secret, mfa_pending_secret = NULL, mfa_enabled = 1, mfa_last_step = ? WHERE id = ? AND mfa_pending_secret = ?").bind(step, userId, row.secret),
    ...statements,
    env.DB.prepare(`UPDATE auth_sessions SET mfa_method = 'totp' WHERE id = ? AND user_id = ? AND ${mine}`).bind(sessionId, userId, ...mark),
    env.DB.prepare(`UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND id <> ? AND revoked_at IS NULL AND ${mine}`).bind(ts, userId, sessionId || "", ...mark),
    env.DB.prepare(`INSERT INTO audit_logs (id, actor_user_id, action, target_type, target_id) SELECT ?,?,?,'platform_user',? WHERE ${mine}`)
      .bind(newId("aud"), userId, row.enabled ? "mfa.replaced" : "mfa.enabled", userId, ...mark),
  ]);
  if (!won.meta?.changes) return null;
  await recordAuthEvent(env.DB, { event: row.enabled ? "mfa_replaced" : "mfa_enabled", userId });
  await tellAboutTwoStep(env, userId, row.enabled ? "two_step_replaced" : "two_step_on");
  return codes;
}

/**
 * Removes the second step. For the person themselves, or for somebody who
 * checked who they are. After a reset everything is signed out and nothing of
 * the setup time is left, so a role that needs two-step sets it up at once.
 */
export async function removeTwoStep(env: Env, o: { userId: string; actorUserId: string; tenantId?: string | null; action: string; reason?: string; keepSession?: string | null }): Promise<boolean> {
  const ts = now();
  const [, done] = await env.DB.batch([
    env.DB.prepare("DELETE FROM mfa_recovery_codes WHERE user_id = ? AND EXISTS (SELECT 1 FROM platform_users WHERE id = ? AND mfa_enabled = 1)").bind(o.userId, o.userId),
    env.DB.prepare("UPDATE platform_users SET mfa_secret = NULL, mfa_pending_secret = NULL, mfa_enabled = 0, mfa_last_step = NULL WHERE id = ? AND mfa_enabled = 1").bind(o.userId),
    env.DB.prepare("INSERT INTO audit_logs (id, tenant_id, actor_user_id, action, target_type, target_id, metadata_json) SELECT ?,?,?,?,'platform_user',?,? WHERE changes() > 0")
      .bind(newId("aud"), o.tenantId || null, o.actorUserId, o.action, o.userId, JSON.stringify({ reason: o.reason || null })),
  ]);
  if (!done.meta?.changes) return false;
  await env.DB.batch([
    env.DB.prepare("DELETE FROM mfa_grace WHERE user_id = ?").bind(o.userId),
    env.DB.prepare("UPDATE mfa_challenges SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL").bind(ts, o.userId),
    env.DB.prepare("UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND id <> ? AND revoked_at IS NULL").bind(ts, o.userId, o.keepSession || ""),
  ]);
  await revokeCommandSessions(env.DB, o.userId);
  const own = o.userId === o.actorUserId;
  await recordAuthEvent(env.DB, { event: own ? "mfa_disabled" : "mfa_reset", userId: o.userId });
  await tellAboutTwoStep(env, o.userId, own ? "two_step_off" : "two_step_reset");
  return true;
}

/** Somebody who did not make the change must hear about it. Never delays or fails the change. */
export async function tellAboutTwoStep(env: Env, userId: string, kind: string) {
  try {
    const to = (await first<any>(env.DB, "SELECT email FROM platform_users WHERE id = ?", [userId]))?.email;
    if (to) await env.NOTIFICATIONS.send({ type: "security_notice", to, kind });
  } catch (error: any) { console.error("security email not queued", { kind, name: error?.name || "unknown" }); }
}
