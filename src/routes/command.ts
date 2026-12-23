import { Hono } from "hono";
import { z } from "zod";
import type { Env, AppVariables } from "../types";
import { all, first, newId, now, run } from "../lib/db";
import { audit } from "../lib/audit";
import { rateLimit, normalizeEmail } from "../lib/otp";
import { loadPublicMedia, publicSchool } from "./public";
import { streamAsset } from "./institution";
import { hashToken } from "../lib/workforce";
import { useTotp } from "../lib/totp";
import { confirmAuthenticator, removeTwoStep } from "../lib/mfa";
import { act } from "../lib/moderation";
import {
  FIRST_STEP_MS, FRESH_MS, PLATFORM_ROLES, changeWithAudit, clearCommandCookie, commandMenu, openCommandSession, revokeCommandSessions,
} from "../lib/platform";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.use("*", async (c, next) => { await next(); c.header("Cache-Control", "private, no-store"); });

const activeRole = (c: any) =>
  first<any>(c.env.DB, "SELECT role FROM platform_staff WHERE user_id = ? AND status = 'active'", [c.get("user").id]);

/**
 * True when the first step of this sign-in (password or email code) is recent
 * and has not opened a command session before. So a new code alone never renews
 * a session: that always takes a complete new sign-in.
 */
async function firstStepIsRecent(c: any): Promise<boolean> {
  const row = await first<any>(c.env.DB, "SELECT CAST(strftime('%s','now') AS INTEGER) - CAST(strftime('%s', created_at) AS INTEGER) AS age FROM auth_sessions a WHERE a.id = ? AND NOT EXISTS (SELECT 1 FROM command_sessions s WHERE s.auth_session_id = a.id)", [c.get("sessionId")]);
  return !!row && row.age * 1000 <= FIRST_STEP_MS;
}

/** Tells the sign-in page which step comes next. Says nothing to other people. */
app.get("/session", async (c) => {
  if (c.get("platform")) return c.json({ step: "open" });
  if (!(await activeRole(c))) return c.json({ step: "no_access" });
  if (!(await firstStepIsRecent(c))) return c.json({ step: "sign_in_again" });
  const user = await first<any>(c.env.DB, "SELECT mfa_enabled FROM platform_users WHERE id = ?", [c.get("user")!.id]);
  return c.json({ step: user?.mfa_enabled ? "enter_code" : "set_up_two_step" });
});

/** Second step. A person who is setting up two-step confirms it with the same call. */
app.post("/session", async (c) => {
  const user = c.get("user")!;
  const refused = (reason: string) => audit(c.env, { actorUserId: user.id, action: "command.sign_in_refused", targetType: "platform_user", targetId: user.id, metadata: { reason } });
  if (!(await activeRole(c))) {
    await refused("no_platform_role");
    return c.json({ error: "this account cannot open the command center", code: "no_access" }, 403);
  }
  if (!(await firstStepIsRecent(c))) return c.json({ error: "please sign in again", code: "sign_in_again" }, 403);
  const limit = await rateLimit(c.env.DB, `command:code:${user.id}`, 6, 10 * 60 * 1000);
  if (!limit.allowed) {
    await refused("too_many_codes");
    c.header("Retry-After", String(limit.retryAfterSeconds));
    return c.json({ error: "too many attempts", retryAfter: limit.retryAfterSeconds }, 429);
  }
  const body = await c.req.json().catch(() => null);
  // Somebody setting up two-step confirms the new app here and gets recovery codes.
  const recoveryCodes = user.twoStep ? null : await confirmAuthenticator(c.env, user.id, c.get("sessionId"), body?.code);
  if (user.twoStep ? !(await useTotp(c.env.DB, user.id, body?.code)) : !recoveryCodes) {
    await refused("wrong_code");
    return c.json({ error: "That code is not valid. Wait for the next one and try again.", code: "wrong_code" }, 403);
  }
  await openCommandSession(c, user.id, c.get("sessionId")!);
  await audit(c.env, { actorUserId: user.id, action: "command.signed_in", targetType: "platform_user", targetId: user.id });
  return c.json({ ok: true, ...(recoveryCodes ? { recoveryCodes } : {}) });
});

app.delete("/session", async (c) => {
  await revokeCommandSessions(c.env.DB, c.get("user")!.id);
  clearCommandCookie(c);
  return c.json({ ok: true });
});

app.get("/me", (c) => {
  const platform = c.get("platform")!;
  const user = c.get("user")!;
  return c.json({
    name: user.fullName,
    email: user.email,
    userId: user.id,
    role: platform.role,
    menu: commandMenu(platform),
    freshUntil: new Date(platform.openedAt + FRESH_MS).toISOString(),
    expiresAt: platform.expiresAt,
  });
});

// ---------- Platform staff ----------

app.get("/staff", async (c) => {
  const staff = await all<any>(
    c.env.DB,
    `SELECT p.user_id AS userId, u.full_name AS name, u.email, p.role, p.status, u.mfa_enabled AS twoStep, p.granted_at AS grantedAt,
            (SELECT MAX(s.created_at) FROM command_sessions s WHERE s.user_id = p.user_id) AS lastOpenedAt
       FROM platform_staff p JOIN platform_users u ON u.id = p.user_id
      ORDER BY CASE p.status WHEN 'active' THEN 0 WHEN 'suspended' THEN 1 ELSE 2 END, u.full_name`,
  );
  return c.json({ staff: staff.map((s) => ({ ...s, twoStep: !!s.twoStep })) });
});

const reason = z.string().trim().min(5).max(500);
const addSchema = z.object({ email: z.string().email().max(254), role: z.enum(PLATFORM_ROLES), reason });

/**
 * Accounts can exist before their owner proves the email address, with a password
 * or second factor chosen by somebody else. Becoming platform staff therefore
 * starts clean: sign in with an email code, then set up two-step again.
 */
async function startClean(db: D1Database, userId: string) {
  const ts = now();
  await run(db, "UPDATE platform_users SET password_hash = '!passwordless', mfa_secret = NULL, mfa_pending_secret = NULL, mfa_enabled = 0, mfa_last_step = NULL WHERE id = ?", [userId]);
  await run(db, "DELETE FROM mfa_recovery_codes WHERE user_id = ?", [userId]);
  await run(db, "UPDATE mfa_challenges SET consumed_at = ? WHERE user_id = ? AND consumed_at IS NULL", [ts, userId]);
  await run(db, "UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", [ts, userId]);
  await run(db, "UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL", [ts, userId]);
  await revokeCommandSessions(db, userId);
}

app.post("/staff", async (c) => {
  const parsed = addSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "enter an email address, a role and a reason of at least 5 characters" }, 400);
  const { role } = parsed.data;
  const email = normalizeEmail(parsed.data.email);
  const actor = c.get("user")!.id;
  await run(
    c.env.DB,
    `INSERT INTO platform_users (id, email, password_hash, full_name, is_platform_admin)
     SELECT ?,?,'!passwordless',?,0 WHERE NOT EXISTS (SELECT 1 FROM platform_users WHERE lower(email) = ?)`,
    [newId("usr"), email, email.split("@")[0], email],
  );
  const user = await first<any>(c.env.DB, "SELECT id, status, limited_at FROM platform_users WHERE lower(email) = ?", [email]);
  if (!user || user.status !== "active" || user.limited_at) return c.json({ error: "this account is suspended or limited", code: "account_unavailable" }, 409);
  const current = await first<any>(c.env.DB, "SELECT status FROM platform_staff WHERE user_id = ?", [user.id]);
  if (current && current.status !== "removed") return c.json({ error: "this person is already platform staff", code: "already_staff" }, 409);

  await startClean(c.env.DB, user.id);
  const added = await changeWithAudit(
    c.env,
    {
      sql: `INSERT INTO platform_staff (user_id, role, status, granted_by, granted_at) VALUES (?,?,'active',?,?)
            ON CONFLICT (user_id) DO UPDATE SET role = excluded.role, status = 'active', granted_by = excluded.granted_by, granted_at = excluded.granted_at
              WHERE platform_staff.status = 'removed'`,
      params: [user.id, role, actor, now()],
    },
    { actorUserId: actor, action: "command.staff_added", targetType: "platform_user", targetId: user.id, metadata: { role, reason: parsed.data.reason } },
  );
  return added ? c.json({ userId: user.id }, 201) : c.json({ error: "this person is already platform staff", code: "already_staff" }, 409);
});

const changeSchema = z.object({
  role: z.enum(PLATFORM_ROLES).optional(),
  status: z.enum(["active", "suspended", "removed"]).optional(),
  reason,
}).refine((d) => d.role || d.status);

/** True inside the UPDATE while another owner can still open the command center. */
const OTHER_OWNER = `EXISTS (SELECT 1 FROM platform_staff o JOIN platform_users ou ON ou.id = o.user_id
  WHERE o.user_id <> platform_staff.user_id AND o.role = 'owner' AND o.status = 'active' AND ou.status = 'active')`;

app.put("/staff/:userId", async (c) => {
  const parsed = changeSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "choose a change and give a reason of at least 5 characters" }, 400);
  const actor = c.get("user")!.id;
  const userId = c.req.param("userId");
  if (userId === actor) return c.json({ error: "another owner must change your own access", code: "own_access" }, 409);
  const before = await first<any>(c.env.DB, "SELECT role, status FROM platform_staff WHERE user_id = ?", [userId]);
  if (!before) return c.json({ error: "not found" }, 404);
  // Coming back after removal goes through "add", which makes the account start clean.
  if (before.status === "removed") return c.json({ error: "add this person again instead", code: "removed" }, 409);
  const role = parsed.data.role || before.role;
  const status = parsed.data.status || before.status;
  if (role === before.role && status === before.status) return c.json({ ok: true });

  const changed = await changeWithAudit(
    c.env,
    {
      sql: `UPDATE platform_staff SET role = ?, status = ?, changed_by = ?, changed_at = ?
             WHERE user_id = ? AND role = ? AND status = ?
               AND (? = 1 OR role <> 'owner' OR status <> 'active' OR ${OTHER_OWNER})`,
      params: [role, status, actor, now(), userId, before.role, before.status, role === "owner" && status === "active" ? 1 : 0],
    },
    { actorUserId: actor, action: "command.staff_changed", targetType: "platform_user", targetId: userId, metadata: { from: before, to: { role, status }, reason: parsed.data.reason } },
  );
  if (!changed) return c.json({ error: "the command center must keep at least one active owner", code: "last_owner" }, 409);
  await revokeCommandSessions(c.env.DB, userId);
  // Their tickets go back to the queue, and coming back later does not restore
  // the right to read child-safety reports.
  if (status !== "active" || !["owner", "support"].includes(role)) {
    await run(c.env.DB, "DELETE FROM child_safety_readers WHERE user_id = ?", [userId]);
    await run(c.env.DB, "UPDATE support_tickets SET assignee_id = NULL WHERE assignee_id = ? AND status NOT IN ('resolved','closed')", [userId]);
  }
  return c.json({ ok: true });
});

/** For somebody who lost their phone. They sign in by email code and set up two-step again. */
app.post("/staff/:userId/reset-two-step", async (c) => {
  const parsed = z.object({ reason }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "give a reason of at least 5 characters" }, 400);
  const actor = c.get("user")!.id;
  const userId = c.req.param("userId");
  if (userId === actor) return c.json({ error: "another owner must do this for you", code: "own_access" }, 409);
  const done = await changeWithAudit(
    c.env,
    {
      sql: `UPDATE platform_users SET mfa_secret = NULL, mfa_enabled = 0, mfa_last_step = NULL
             WHERE id = ? AND EXISTS (SELECT 1 FROM platform_staff WHERE user_id = platform_users.id AND status <> 'removed')`,
      params: [userId],
    },
    { actorUserId: actor, action: "command.two_step_reset", targetType: "platform_user", targetId: userId, metadata: { reason: parsed.data.reason } },
  );
  if (!done) return c.json({ error: "not found" }, 404);
  await startClean(c.env.DB, userId);
  return c.json({ ok: true });
});

// ---------- Listings and sign-ups ----------

/** Changes whenever the school edits what the public would see. */
const versionOf = (row: any, media: any[]) => hashToken(JSON.stringify(publicSchool(row, media)));

app.get("/listings", async (c) => {
  const listings = await all<any>(
    c.env.DB,
    `SELECT t.id, t.name, t.slug, t.institution_type AS type, t.public_country AS country, t.public_region AS region,
            t.listing_requested_at AS requestedAt, t.created_at AS registeredAt,
            (SELECT COUNT(*) FROM signup_flags f WHERE f.tenant_id = t.id AND f.status = 'open') AS openFlags
       FROM tenants t WHERE t.listing_review = 'pending' AND t.status NOT IN ('suspended','cancelled')
      ORDER BY t.listing_requested_at LIMIT 200`,
  );
  return c.json({ listings });
});

/** A school's page as the public would see it. Drafts nobody sent in stay private. */
const reviewable = (c: any) =>
  first<any>(c.env.DB, "SELECT * FROM tenants WHERE id = ? AND listing_review IN ('pending','approved')", [c.req.param("tenantId")]);

app.get("/listings/:tenantId", async (c) => {
  const row = await reviewable(c);
  if (!row) return c.json({ error: "not found" }, 404);
  const [media, founder, flags] = await Promise.all([
    loadPublicMedia(c.env.DB, row.id),
    first<any>(
      c.env.DB,
      `SELECT u.full_name AS name, u.email, u.email_verified_at AS confirmedAt FROM memberships m JOIN platform_users u ON u.id = m.user_id
        WHERE m.tenant_id = ? AND m.role IN ('owner','admin') ORDER BY m.created_at LIMIT 1`,
      [row.id],
    ),
    all<any>(c.env.DB, "SELECT id, reason, detail FROM signup_flags WHERE tenant_id = ? AND status = 'open'", [row.id]),
  ]);
  return c.json({
    school: publicSchool(row, media),
    review: row.listing_review,
    registrationNumber: row.registration_number || null,
    registeredAt: row.created_at,
    founder: founder ? { name: founder.name, email: founder.email, emailConfirmed: !!founder.confirmedAt } : null,
    flags,
    version: await versionOf(row, media),
  });
});

app.get("/listings/:tenantId/media/:mediaId", async (c) => {
  const row = await reviewable(c);
  const asset = row && (await first<any>(c.env.DB, "SELECT * FROM tenant_media_assets WHERE id = ? AND tenant_id = ?", [c.req.param("mediaId"), row.id]));
  const file = asset && (await c.env.FILES.get(asset.r2_key));
  return file ? streamAsset(asset, file, false) : c.json({ error: "not found" }, 404);
});

app.post("/listings/:tenantId", async (c) => {
  const parsed = z.discriminatedUnion("decision", [
    z.object({ decision: z.literal("approve"), version: z.string().max(100), reason }),
    z.object({ decision: z.literal("decline"), reason }),
  ]).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "choose a decision and give a reason of at least 5 characters" }, 400);
  const actor = c.get("user")!.id;
  const row = await reviewable(c);
  if (!row) return c.json({ error: "not found" }, 404);
  const ts = now();
  const d = parsed.data;
  const target = { type: "school" as const, id: row.id, reason: d.reason, actorId: actor };
  if (d.decision === "decline") {
    const done = await act(c.env, { ...target, kind: "listing_hidden" });
    return done ? c.json({ ok: true }) : c.json({ error: "this listing was already decided", code: "already_decided" }, 409);
  }
  const manages = await first(c.env.DB, "SELECT id FROM memberships WHERE tenant_id = ? AND user_id = ? AND status = 'active'", [row.id, actor]);
  if (manages) return c.json({ error: "somebody else must approve your own school", code: "own_school" }, 409);
  if (d.version !== await versionOf(row, await loadPublicMedia(c.env.DB, row.id))) {
    return c.json({ error: "The school changed its page. Look at it again before you approve.", code: "changed" }, 409);
  }
  const done = await act(c.env, {
    ...target,
    kind: "listing_approved",
    change: {
      sql: `UPDATE tenants SET listing_review = 'approved', is_public_listing = 1, public_page_status = 'published',
              public_page_json = json_set(COALESCE(public_page_json,'{}'), '$.publishedAt', ?),
              listing_reviewed_at = ?, listing_review_reason = NULL, updated_at = ?
            WHERE id = ? AND listing_review = 'pending' AND updated_at IS ? AND status NOT IN ('suspended','cancelled')`,
      params: [ts, ts, ts, row.id, row.updated_at],
    },
  });
  return done ? c.json({ ok: true }) : c.json({ error: "this listing was already decided or has changed", code: "already_decided" }, 409);
});

app.get("/signups", async (c) => {
  const signups = await all<any>(
    c.env.DB,
    `SELECT f.id, f.reason, f.detail, f.created_at AS createdAt, u.full_name AS name, u.email, f.user_id AS userId, f.tenant_id AS tenantId,
            t.name AS schoolName, t.slug AS schoolSlug, t.listing_review AS review
       FROM signup_flags f JOIN platform_users u ON u.id = f.user_id LEFT JOIN tenants t ON t.id = f.tenant_id
      WHERE f.status = 'open' ORDER BY f.created_at DESC LIMIT 200`,
  );
  return c.json({ signups });
});

/** "problem" also takes the school's page offline. Suspending is a separate action. */
app.post("/signups/:id", async (c) => {
  const parsed = z.object({ outcome: z.enum(["fine", "problem"]), reason }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "choose an outcome and give a reason of at least 5 characters" }, 400);
  const { outcome, reason: note } = parsed.data;
  const actor = c.get("user")!.id;
  const flag = await first<any>(c.env.DB, "SELECT user_id, tenant_id, reason FROM signup_flags WHERE id = ?", [c.req.param("id")]);
  if (!flag) return c.json({ error: "not found" }, 404);
  const ts = now();
  const done = await changeWithAudit(
    c.env,
    { sql: "UPDATE signup_flags SET status = ?, decided_by = ?, decided_at = ?, note = ? WHERE id = ? AND status = 'open'", params: [outcome, actor, ts, note, c.req.param("id")] },
    { actorUserId: actor, action: "command.signup_checked", targetType: flag.tenant_id ? "tenant" : "platform_user", targetId: flag.tenant_id || flag.user_id, tenantId: flag.tenant_id, metadata: { outcome, flag: flag.reason, reason: note } },
  );
  if (!done) return c.json({ error: "somebody already checked this", code: "already_decided" }, 409);
  if (outcome === "problem" && flag.tenant_id) {
    await act(c.env, { type: "school", id: flag.tenant_id, kind: "listing_hidden", reason: note, actorId: actor });
  }
  return c.json({ ok: true });
});

// ---------- Activity ----------

export async function recentActivity(db: D1Database, before: string, beforeId: string, size: number) {
  const rows = await all<any>(
    db,
    `SELECT l.id, l.action, l.target_type AS targetType, l.target_id AS targetId, l.metadata_json, l.created_at AS createdAt,
            a.full_name AS actorName, tu.full_name AS targetName, tt.name AS schoolName
       FROM audit_logs l
       LEFT JOIN platform_users a ON a.id = l.actor_user_id
       LEFT JOIN platform_users tu ON l.target_type = 'platform_user' AND tu.id = l.target_id
       LEFT JOIN tenants tt ON l.target_type = 'tenant' AND tt.id = l.target_id
      WHERE (l.action LIKE 'command.%' OR l.action LIKE 'platform.%') AND (l.created_at < ? OR (l.created_at = ? AND l.id < ?))
      ORDER BY l.created_at DESC, l.id DESC LIMIT ${size + 1}`,
    [before, before, beforeId],
  );
  const page = rows.slice(0, size);
  return {
    activity: page.map(({ metadata_json, ...r }) => {
      let details: any = {};
      try { details = JSON.parse(metadata_json || "{}"); } catch { /* shown without details */ }
      return { ...r, actorName: r.actorName || "One-time command", details };
    }),
    nextBefore: rows.length > size ? `${page[page.length - 1].createdAt}|${page[page.length - 1].id}` : null,
  };
}

app.get("/activity", async (c) => {
  // Several actions can share one second, so the id is part of the position.
  const [before, beforeId = ""] = (c.req.query("before") || "9999").split("|");
  return c.json(await recentActivity(c.env.DB, before, beforeId, 50));
});

export default app;
