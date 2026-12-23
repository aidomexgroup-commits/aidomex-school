import { Hono } from "hono";
import { z } from "zod";
import type { Env, AppVariables } from "../types";
import { all, first, now, run } from "../lib/db";
import { audit } from "../lib/audit";
import { clientIp, hashIdentifier, rateLimit } from "../lib/otp";
import { platformCan } from "../lib/platform";
import { removeTwoStep } from "../lib/mfa";
import { APPEALABLE, REQUEST_DAYS, act, actionFromKey, appealPath, decideAppeal, refuseRequest, requestSchoolSuspension, type Kind, type TargetType } from "../lib/moderation";

type App = { Bindings: Env; Variables: AppVariables };
const noStore = async (c: any, next: any) => { await next(); c.header("Cache-Control", "private, no-store"); };
const reason = z.string().trim().min(5).max(500);
const me = (c: any): string => c.get("user").id;

/** Users and schools for platform staff. Mounted under /api/command. */
const app = new Hono<App>();

const search = (value: string | undefined) => {
  const q = (value || "").trim().slice(0, 100);
  return { q, like: `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` };
};
const LAST_SIGN_IN = "(SELECT MAX(s.created_at) FROM auth_sessions s WHERE s.user_id = u.id)";

const history = (db: D1Database, type: TargetType, id: string) =>
  all<any>(
    db,
    `SELECT m.id, m.kind, m.reason, m.status, m.created_at AS createdAt, m.lifted_at AS liftedAt, a.full_name AS actor, b.full_name AS confirmedBy, p.status AS appeal
       FROM moderation_actions m LEFT JOIN platform_users a ON a.id = m.actor_id LEFT JOIN platform_users b ON b.id = m.confirmed_by
       LEFT JOIN moderation_appeals p ON p.action_id = m.id
      WHERE m.target_type = ? AND m.target_id = ? ORDER BY m.created_at DESC, m.rowid DESC LIMIT 100`,
    [type, id],
  );
const manages = (db: D1Database, schoolId: string, userId: string) =>
  first(db, "SELECT id FROM memberships WHERE tenant_id = ? AND user_id = ? AND status = 'active'", [schoolId, userId]);
const soleOwner = async (db: D1Database) =>
  (await first<any>(db, "SELECT COUNT(*) AS n FROM platform_staff p JOIN platform_users u ON u.id = p.user_id WHERE p.role = 'owner' AND p.status = 'active' AND u.status = 'active'"))!.n === 1;

app.get("/users", async (c) => {
  const { q, like } = search(c.req.query("q"));
  // A search is needed: nobody pages through all accounts.
  if (q.length < 3) return c.json({ users: [], more: false });
  const rows = await all<any>(
    c.env.DB,
    `SELECT u.id, u.full_name AS name, u.email, u.status, u.limited_at IS NOT NULL AS limited, u.created_at AS registeredAt, ${LAST_SIGN_IN} AS lastSignIn
       FROM platform_users u WHERE u.full_name LIKE ? ESCAPE '\\' OR u.email LIKE ? ESCAPE '\\' ORDER BY u.full_name, u.id LIMIT 51`,
    [like, like],
  );
  return c.json({ users: rows.slice(0, 50).map((r) => ({ ...r, limited: !!r.limited })), more: rows.length > 50 });
});

app.get("/users/:id", async (c) => {
  const id = c.req.param("id");
  const user = await first<any>(
    c.env.DB,
    `SELECT u.id, u.full_name AS name, u.email, u.status, u.limited_at IS NOT NULL AS limited, u.created_at AS registeredAt, ${LAST_SIGN_IN} AS lastSignIn,
            u.mfa_enabled AS twoStep, EXISTS (SELECT 1 FROM platform_staff p WHERE p.user_id = u.id AND p.status <> 'removed') AS isStaff
       FROM platform_users u WHERE u.id = ?`,
    [id],
  );
  if (!user) return c.json({ error: "not found" }, 404);
  const [memberships, actions] = await Promise.all([
    all<any>(c.env.DB, "SELECT t.id AS schoolId, t.name AS school, m.role, m.status FROM memberships m JOIN tenants t ON t.id = m.tenant_id WHERE m.user_id = ? ORDER BY t.name LIMIT 100", [id]),
    history(c.env.DB, "user", id),
  ]);
  return c.json({ user: { ...user, limited: !!user.limited, twoStep: !!user.twoStep, isStaff: !!user.isStaff }, memberships, actions });
});

app.get("/schools", async (c) => {
  const { q, like } = search(c.req.query("q"));
  const offset = Math.min(100_000, Math.max(0, Math.floor(Number(c.req.query("offset")) || 0)));
  const rows = await all<any>(
    c.env.DB,
    `SELECT t.id, t.name, t.slug, t.status, t.limited_at IS NOT NULL AS limited, t.listing_review AS listing, t.is_public_listing AS isPublic, t.created_at AS registeredAt
       FROM tenants t WHERE t.name LIKE ? ESCAPE '\\' OR t.slug LIKE ? ESCAPE '\\' ORDER BY t.created_at DESC, t.id LIMIT 51 OFFSET ?`,
    [like, like, offset],
  );
  return c.json({ schools: rows.slice(0, 50).map((r) => ({ ...r, limited: !!r.limited, isPublic: !!r.isPublic })), more: rows.length > 50, q });
});

app.get("/schools/:id", async (c) => {
  const id = c.req.param("id");
  const school = await first<any>(
    c.env.DB,
    `SELECT t.id, t.name, t.slug, t.status, t.limited_at IS NOT NULL AS limited, t.listing_review AS listing, t.is_public_listing AS isPublic, t.created_at AS registeredAt,
            (SELECT MAX(s.created_at) FROM auth_sessions s JOIN memberships m ON m.user_id = s.user_id WHERE m.tenant_id = t.id) AS lastSignIn
       FROM tenants t WHERE t.id = ?`,
    [id],
  );
  if (!school) return c.json({ error: "not found" }, 404);
  const [people, counts, actions] = await Promise.all([
    all<any>(c.env.DB, "SELECT u.id, u.full_name AS name, u.email, m.role, m.status FROM memberships m JOIN platform_users u ON u.id = m.user_id WHERE m.tenant_id = ? AND m.role IN ('owner','admin') ORDER BY m.created_at LIMIT 50", [id]),
    all<any>(c.env.DB, "SELECT role, COUNT(*) AS n FROM memberships WHERE tenant_id = ? AND status = 'active' GROUP BY role ORDER BY role", [id]),
    history(c.env.DB, "school", id),
  ]);
  return c.json({
    school: { ...school, limited: !!school.limited, isPublic: !!school.isPublic }, people, counts, actions,
    // Whether this person can suspend the school alone.
    suspendAlone: c.get("platform")!.role === "owner" && (await soleOwner(c.env.DB)),
  });
});

const actionSchema = z.object({ action: z.enum(["warn", "limit", "suspend", "reinstate", "sign_out", "listing_hidden"]), reason });
const nothing = (c: any) => c.json({ error: "This is not possible in the current state. Reload the page.", code: "no_change" }, 409);

app.post("/users/:id/actions", async (c) => {
  const parsed = actionSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || parsed.data.action === "listing_hidden") return c.json({ error: "choose an action and give a reason of at least 5 characters" }, 400);
  const id = c.req.param("id");
  const target = await first<any>(c.env.DB, "SELECT u.id, (SELECT status FROM platform_staff p WHERE p.user_id = u.id) AS staff FROM platform_users u WHERE u.id = ?", [id]);
  if (!target) return c.json({ error: "not found" }, 404);
  if (target.staff && target.staff !== "removed") return c.json({ error: "This person is platform staff. An owner changes their access under Platform staff.", code: "platform_staff" }, 409);
  const done = await act(c.env, { type: "user", id, kind: parsed.data.action, reason: parsed.data.reason, actorId: me(c) });
  return done ? c.json({ ok: true }) : nothing(c);
});

/** The last way back in, for example for the only owner of a school who lost the phone and the codes. */
app.post("/users/:id/reset-two-step", async (c) => {
  const parsed = z.object({ reason: z.string().trim().min(20).max(500) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "write in at least 20 characters how you checked who this person is" }, 400);
  const id = c.req.param("id");
  if (id === me(c)) return c.json({ error: "Somebody else must do this for you.", code: "own_access" }, 409);
  const target = await first<any>(c.env.DB, "SELECT u.id, (SELECT status FROM platform_staff p WHERE p.user_id = u.id) AS staff FROM platform_users u WHERE u.id = ?", [id]);
  if (!target) return c.json({ error: "not found" }, 404);
  if (target.staff && target.staff !== "removed") return c.json({ error: "This person is platform staff. An owner resets their two-step sign-in under Platform staff.", code: "platform_staff" }, 409);
  const done = await removeTwoStep(c.env, { userId: id, actorUserId: me(c), action: "mfa.reset_by_platform", reason: parsed.data.reason });
  return done ? c.json({ ok: true }) : nothing(c);
});

app.post("/schools/:id/actions", async (c) => {
  const parsed = actionSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "choose an action and give a reason of at least 5 characters" }, 400);
  const { action, reason: why } = parsed.data;
  const id = c.req.param("id");
  if (!(await first(c.env.DB, "SELECT id FROM tenants WHERE id = ?", [id]))) return c.json({ error: "not found" }, 404);
  if (await manages(c.env.DB, id, me(c))) return c.json({ error: "Somebody else must do this, because you belong to this school.", code: "own_school" }, 409);
  const owner = platformCan(c.get("platform"), "schools.manage");
  if (action === "reinstate" && !owner) return c.json({ error: "Only an owner can reinstate a school.", code: "owner_only" }, 403);
  if (action === "suspend" && !(owner && (await soleOwner(c.env.DB)))) {
    return (await requestSchoolSuspension(c.env, id, why, me(c)))
      ? c.json({ ok: true, waiting: true }, 202)
      : c.json({ error: "This school is already suspended, or a request is waiting.", code: "no_change" }, 409);
  }
  if (action === "suspend" && why.length < 20) return c.json({ error: "You decide this alone, so write a full reason of at least 20 characters.", code: "longer_reason" }, 400);
  return (await act(c.env, { type: "school", id, kind: action, reason: why, actorId: me(c) })) ? c.json({ ok: true }) : nothing(c);
});

// ---------- Appeals and requests for a second person ----------

const TARGET_NAME = "CASE m.target_type WHEN 'user' THEN (SELECT full_name FROM platform_users WHERE id = m.target_id) ELSE (SELECT name FROM tenants WHERE id = m.target_id) END";
const valid = () => new Date(Date.now() - REQUEST_DAYS * 86400_000).toISOString();

app.get("/appeals", async (c) => {
  const id = me(c);
  const own = "(m.target_type = 'school' AND EXISTS (SELECT 1 FROM memberships o WHERE o.tenant_id = m.target_id AND o.user_id = ? AND o.status = 'active'))";
  const [appeals, requests] = await Promise.all([
    all<any>(
      c.env.DB,
      `SELECT m.id, m.kind, m.reason, m.target_type AS targetType, m.target_id AS targetId, ${TARGET_NAME} AS target, m.created_at AS actedAt, m.lifted_at AS liftedAt,
              a.full_name AS actor, p.message, p.created_at AS createdAt, (m.actor_id = ? OR COALESCE(m.confirmed_by,'') = ? OR ${own}) AS involved
         FROM moderation_appeals p JOIN moderation_actions m ON m.id = p.action_id LEFT JOIN platform_users a ON a.id = m.actor_id
        WHERE p.status = 'open' ORDER BY p.created_at LIMIT 200`,
      [id, id, id],
    ),
    all<any>(
      c.env.DB,
      `SELECT m.id, m.reason, m.target_id AS targetId, ${TARGET_NAME} AS target, a.full_name AS actor, m.created_at AS createdAt, m.actor_id = ? AS mine, ${own} AS own
         FROM moderation_actions m LEFT JOIN platform_users a ON a.id = m.actor_id WHERE m.status = 'requested' AND m.created_at > ? ORDER BY m.created_at LIMIT 200`,
      [id, id, valid()],
    ),
  ]);
  const owner = platformCan(c.get("platform"), "schools.manage");
  return c.json({
    appeals: appeals.map(({ involved, ...a }) => ({ ...a, canDecide: !involved })),
    requests: requests.map(({ own: member, mine, ...r }) => ({ ...r, mine: !!mine, canConfirm: owner && !mine && !member })),
  });
});

app.post("/appeals/:id", async (c) => {
  const parsed = z.object({ decision: z.enum(["accept", "refuse"]), answer: reason }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "choose a decision and write an answer of at least 5 characters" }, 400);
  const action = await first<any>(c.env.DB, "SELECT m.* FROM moderation_actions m JOIN moderation_appeals p ON p.action_id = m.id WHERE m.id = ?", [c.req.param("id")]);
  if (!action) return c.json({ error: "not found" }, 404);
  if ([action.actor_id, action.confirmed_by].includes(me(c)) || (action.target_type === "school" && (await manages(c.env.DB, action.target_id, me(c))))) {
    return c.json({ error: "Somebody who was not involved must review this appeal.", code: "involved" }, 409);
  }
  return (await decideAppeal(c.env, action, me(c), parsed.data.decision === "accept", parsed.data.answer))
    ? c.json({ ok: true }) : c.json({ error: "Somebody already decided this appeal.", code: "already_decided" }, 409);
});

app.post("/requests/:id", async (c) => {
  const parsed = z.discriminatedUnion("decision", [z.object({ decision: z.literal("confirm") }), z.object({ decision: z.literal("refuse"), reason })]).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "choose a decision; refusing needs a reason of at least 5 characters" }, 400);
  const request = await first<any>(c.env.DB, "SELECT * FROM moderation_actions WHERE id = ? AND status = 'requested' AND created_at > ?", [c.req.param("id"), valid()]);
  if (!request) return c.json({ error: "This request does not exist any more.", code: "gone" }, 404);
  const mine = request.actor_id === me(c);
  const owner = platformCan(c.get("platform"), "schools.manage");
  if (await manages(c.env.DB, request.target_id, me(c))) return c.json({ error: "Somebody else must decide, because you belong to this school.", code: "own_school" }, 409);
  if (parsed.data.decision === "refuse") {
    if (!mine && !owner) return c.json({ error: "Only an owner or the person who asked can do this.", code: "owner_only" }, 403);
    return (await refuseRequest(c.env, request, me(c), parsed.data.reason)) ? c.json({ ok: true }) : nothing(c);
  }
  if (!owner) return c.json({ error: "An owner must confirm this.", code: "owner_only" }, 403);
  if (mine) return c.json({ error: "A second person must confirm your request.", code: "second_person" }, 409);
  return (await act(c.env, { type: "school", id: request.target_id, kind: "suspend", reason: request.reason, actorId: me(c), requestId: request.id })) ? c.json({ ok: true }) : nothing(c);
});

export default app;

// ---------- The people concerned ----------

export const accountNotices = new Hono<App>();
accountNotices.use("*", noStore);

/** About the caller, or about a school the caller manages, even while that school is closed. */
const MINE = `m.status = 'done' AND ((m.target_type = 'user' AND m.target_id = ?) OR (m.target_type = 'school' AND EXISTS
  (SELECT 1 FROM memberships o WHERE o.tenant_id = m.target_id AND o.user_id = ? AND o.role IN ('owner','admin') AND o.status = 'active')))`;

accountNotices.get("/notices", async (c) => {
  const rows = await all<any>(
    c.env.DB,
    `SELECT m.id, m.kind, m.target_type AS about, t.name AS schoolName, m.created_at AS createdAt FROM moderation_actions m LEFT JOIN tenants t ON m.target_type = 'school' AND t.id = m.target_id
      WHERE ${MINE} AND m.lifted_at IS NULL AND (m.kind IN ('limit','suspend') OR (m.kind IN ('warn','listing_hidden') AND m.seen_at IS NULL)) ORDER BY m.created_at DESC LIMIT 10`,
    [me(c), me(c)],
  );
  return c.json({ notices: await Promise.all(rows.map(async (r) => ({ ...r, path: await appealPath(c.env, r.id) }))) });
});
accountNotices.post("/notices/:id/seen", async (c) => {
  await run(c.env.DB, `UPDATE moderation_actions AS m SET seen_at = ? WHERE m.id = ? AND m.kind IN ('warn','listing_hidden') AND m.seen_at IS NULL AND ${MINE}`, [now(), c.req.param("id"), me(c), me(c)]);
  return c.json({ ok: true });
});

export const appeals = new Hono<App>();
appeals.use("*", noStore);
appeals.use("*", async (c, next) => {
  const limit = await rateLimit(c.env.DB, `appeal:ip:${await hashIdentifier(c.env.JWT_SECRET, "ip", clientIp(c.req.raw))}`, 60, 60 * 60 * 1000);
  if (!limit.allowed) { c.header("Retry-After", String(limit.retryAfterSeconds)); return c.json({ error: "too many attempts", retryAfter: limit.retryAfterSeconds }, 429); }
  await next();
});
const BAD_LINK = "This link is not valid.";

appeals.post("/open", async (c) => {
  const a = await actionFromKey(c.env, (await c.req.json().catch(() => null))?.key);
  if (!a) return c.json({ error: BAD_LINK }, 404);
  const [appeal, school] = await Promise.all([
    first<any>(c.env.DB, "SELECT message, status, answer, created_at AS createdAt FROM moderation_appeals WHERE action_id = ?", [a.id]),
    a.target_type === "school" ? first<any>(c.env.DB, "SELECT name FROM tenants WHERE id = ?", [a.target_id]) : null,
  ]);
  return c.json({ kind: a.kind, about: a.target_type, schoolName: school?.name || null, reason: a.reason, createdAt: a.decided_at || a.created_at, ended: !!a.lifted_at, canAppeal: !appeal && !a.lifted_at && APPEALABLE.includes(a.kind as Kind), appeal });
});
appeals.post("/", async (c) => {
  const body = await c.req.json().catch(() => null);
  const a = await actionFromKey(c.env, body?.key);
  if (!a) return c.json({ error: BAD_LINK }, 404);
  const message = z.string().trim().min(10).max(3000).safeParse(body?.message);
  if (!message.success) return c.json({ error: "Please explain in at least 10 characters why we should change this." }, 400);
  if (a.lifted_at || !APPEALABLE.includes(a.kind)) return c.json({ error: "This has already ended, so there is nothing to appeal.", code: "ended" }, 409);
  const res = await run(c.env.DB, "INSERT OR IGNORE INTO moderation_appeals (action_id, message, created_at) VALUES (?,?,?)", [a.id, message.data, now()]);
  if (!res.meta?.changes) return c.json({ error: "You already sent an appeal.", code: "already_sent" }, 409);
  await audit(c.env, { action: "moderation.appeal_sent", targetType: a.target_type === "user" ? "platform_user" : "tenant", targetId: a.target_id });
  return c.json({ ok: true }, 201);
});
