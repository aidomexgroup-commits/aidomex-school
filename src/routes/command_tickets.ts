import { Hono } from "hono";
import { z } from "zod";
import type { Env, AppVariables } from "../types";
import { all, first, newId, now } from "../lib/db";
import { audit } from "../lib/audit";
import { changeWithAudit } from "../lib/platform";
import { errorByRef } from "./monitoring";
import { CATEGORIES, PRIORITIES, STATUSES, conversation, notifyRequester, saveFile, sendFile, ticketById, type Ticket } from "../lib/support";

/** Tickets for support agents and owners. Mounted under /api/command. */
const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
const DONE = "('resolved','closed')";
const me = (c: any): string => c.get("user").id;

export const isSafetyReader = async (c: any, userId = me(c)) => !!(await first(c.env.DB, "SELECT user_id FROM child_safety_readers WHERE user_id = ?", [userId]));

/** Staff who are not named get the same "not found" for a child-safety report as for no ticket. */
async function openable(c: any): Promise<Ticket | null> {
  const t = await ticketById(c.env.DB, c.req.param("id"));
  if (!t) return null;
  return t.category !== "child_safety" || (await isSafetyReader(c)) ? t : null;
}
const log = (c: any, t: Ticket, action: string, metadata: object = {}) => ({
  actorUserId: me(c), action: `command.${action}`, targetType: "support_ticket", targetId: t.id, metadata: { number: t.number, ...metadata },
});

export const LIST = `
  FROM support_tickets t
  JOIN support_reply_times r ON r.kind = CASE WHEN t.category = 'child_safety' THEN 'child_safety' ELSE t.priority END
  LEFT JOIN platform_users u ON u.id = t.user_id
  LEFT JOIN tenants s ON s.id = t.tenant_id
  LEFT JOIN platform_users a ON a.id = t.assignee_id`;
export const COLUMNS = `t.id, t.number, t.subject, t.category, t.priority, t.status, t.created_at AS createdAt, t.updated_at AS updatedAt,
  COALESCE(u.full_name, t.visitor_name) AS person, s.name AS schoolName, a.full_name AS assignee,
  CASE WHEN t.waiting_since IS NULL THEN NULL ELSE strftime('%Y-%m-%dT%H:%M:%SZ', t.waiting_since, '+' || r.hours || ' hours') END AS dueAt`;
export const OVERDUE = `(t.waiting_since IS NOT NULL AND t.status NOT IN ${DONE} AND julianday(t.waiting_since) + r.hours / 24.0 < julianday('now'))`;

export const VIEWS: Record<string, string> = {
  open: `t.status NOT IN ${DONE} AND t.category <> 'child_safety'`,
  mine: `t.assignee_id = ?2 AND t.status NOT IN ${DONE}`,
  overdue: OVERDUE,
  safety: `t.category = 'child_safety' AND t.status NOT IN ${DONE}`,
  done: `t.status IN ${DONE}`,
};

app.get("/tickets", async (c) => {
  const view = c.req.query("view") || "open";
  if (!Object.hasOwn(VIEWS, view)) return c.json({ error: "unknown list" }, 400);
  const reader = await isSafetyReader(c);
  const q = (c.req.query("q") || "").trim().slice(0, 100);
  const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  // A search looks everywhere this person may look, not only in the chosen list.
  const where = q
    ? `(CAST(t.number AS TEXT) = ltrim(?3, '#') OR t.error_ref = upper(?3) OR t.subject LIKE ?4 ESCAPE '\\' OR u.full_name LIKE ?4 ESCAPE '\\' OR u.email LIKE ?4 ESCAPE '\\'
        OR t.visitor_name LIKE ?4 ESCAPE '\\' OR t.visitor_email LIKE ?4 ESCAPE '\\' OR s.name LIKE ?4 ESCAPE '\\'
        OR EXISTS (SELECT 1 FROM support_messages m WHERE m.ticket_id = t.id AND m.body LIKE ?4 ESCAPE '\\'))`
    : VIEWS[view];
  const visible = "(t.category <> 'child_safety' OR ?1 = 1)";
  const params = [reader ? 1 : 0, me(c), q, like];
  const offset = Math.min(10_000, Math.max(0, Math.floor(Number(c.req.query("offset")) || 0)));
  const [rows, counts, waitingSafety, readers] = await Promise.all([
    all<any>(c.env.DB, `SELECT ${COLUMNS}, ${OVERDUE} AS overdue ${LIST} WHERE ${visible} AND ${where} AND (?2 = ?2) AND (?3 = ?3) AND (?4 = ?4)
      ORDER BY ${view === "done" || q ? "t.updated_at DESC" : `(t.category = 'child_safety') DESC, overdue DESC, CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, t.created_at`}
      LIMIT 51 OFFSET ${offset}`, params),
    first<any>(c.env.DB, `SELECT COALESCE(SUM(${VIEWS.open}),0) AS open, COALESCE(SUM(${VIEWS.mine}),0) AS mine, COALESCE(SUM(${OVERDUE}),0) AS overdue,
        COALESCE(SUM(${VIEWS.safety}),0) AS safety ${LIST} WHERE ${visible}`, params.slice(0, 2)),
    first<any>(c.env.DB, `SELECT COUNT(*) AS n FROM support_tickets t WHERE ${VIEWS.safety}`),
    first<any>(c.env.DB, `SELECT COUNT(*) AS n FROM child_safety_readers x JOIN platform_staff p ON p.user_id = x.user_id AND p.status = 'active'`),
  ]);
  return c.json({
    tickets: rows.slice(0, 50).map((r) => ({ ...r, overdue: !!r.overdue })),
    more: rows.length > 50,
    counts,
    safetyReader: reader,
    // An owner must know when reports wait and nobody can open them.
    ...(c.get("platform")!.role === "owner" ? { unreadableSafety: readers.n === 0 ? waitingSafety.n : 0, noSafetyReader: readers.n === 0 } : {}),
  });
});

app.get("/tickets/:id", async (c) => {
  const t = await openable(c);
  if (!t) return c.json({ error: "not found" }, 404);
  const safety = t.category === "child_safety";
  if (safety) await audit(c.env, log(c, t, "safety_report_opened"));
  const same = t.user_id ? ["o.user_id = ?", t.user_id] : ["o.visitor_email = ?", t.visitor_email];
  const reader = await isSafetyReader(c);
  const [row, others, agents, messages] = await Promise.all([
    first<any>(c.env.DB, `SELECT ${COLUMNS}, ${OVERDUE} AS overdue, COALESCE(u.email, t.visitor_email) AS email, t.assignee_id AS assigneeId, t.shared_with_school AS shared,
        t.opened_from AS openedFrom, t.error_ref AS errorRef, (SELECT number FROM support_tickets x WHERE x.id = t.merged_into) AS mergedInto ${LIST} WHERE t.id = ?`, [t.id]),
    all<any>(c.env.DB, `SELECT o.id, o.number, o.subject, o.status, (o.merged_into = ?) AS merged FROM support_tickets o
      WHERE ${same[0]} AND o.id <> ? AND (o.category <> 'child_safety' OR ? = 1) ORDER BY o.updated_at DESC LIMIT 20`, [t.id, same[1], t.id, reader ? 1 : 0]),
    all<any>(c.env.DB, `SELECT p.user_id AS id, x.full_name AS name FROM platform_staff p JOIN platform_users x ON x.id = p.user_id AND x.status = 'active'
      WHERE p.status = 'active' AND p.role IN ('owner','support') AND (? = 0 OR EXISTS (SELECT 1 FROM child_safety_readers r WHERE r.user_id = p.user_id)) ORDER BY x.full_name`, [safety ? 1 : 0]),
    conversation(c.env.DB, t.id, true),
  ]);
  const fault = row.errorRef ? await errorByRef(c.env.DB, row.errorRef) : null;
  return c.json({ fault, ticket: { ...row, overdue: !!row.overdue, shared: !!row.shared, visitor: !t.user_id }, messages, agents, others: others.map((o) => ({ ...o, merged: !!o.merged })) });
});

const messageSchema = z.object({ message: z.string().trim().min(2).max(5000), private: z.boolean().default(false), status: z.enum(["open", "waiting", "resolved"]).default("waiting") });

app.post("/tickets/:id/messages", async (c) => {
  const t = await openable(c);
  if (!t) return c.json({ error: "not found" }, 404);
  const parsed = messageSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Write a message." }, 400);
  const d = parsed.data;
  if (t.status === "closed" && !d.private) return c.json({ error: "Open the ticket again before you reply.", code: "closed" }, 409);
  const [id, ts] = [newId("msg"), now()];
  const statements = [
    c.env.DB.prepare("INSERT INTO support_messages (id, ticket_id, from_staff, author_id, is_private, body, created_at) VALUES (?,?,1,?,?,?,?)").bind(id, t.id, me(c), d.private ? 1 : 0, d.message, ts),
  ];
  // A note changes nothing for the person. An answer stops the clock.
  if (!d.private) {
    statements.push(c.env.DB.prepare("UPDATE support_tickets SET status = ?, waiting_since = NULL, assignee_id = COALESCE(assignee_id, ?), updated_at = ? WHERE id = ?").bind(d.status, me(c), ts, t.id));
  }
  await c.env.DB.batch(statements);
  await audit(c.env, log(c, t, d.private ? "ticket_note_added" : "ticket_answered"));
  if (!d.private) await notifyRequester(c.env, t, d.status === "resolved" ? "resolved" : "reply");
  return c.json({ messageId: id }, 201);
});

const changeSchema = z.object({
  status: z.enum(STATUSES).exclude(["new"]).optional(),
  priority: z.enum(PRIORITIES).optional(),
  category: z.enum(CATEGORIES).optional(),
  assigneeId: z.string().max(100).nullable().optional(),
});

app.put("/tickets/:id", async (c) => {
  const t = await openable(c);
  if (!t) return c.json({ error: "not found" }, 404);
  const parsed = changeSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const d = parsed.data;
  if (t.merged_into && d.status) return c.json({ error: "This ticket was merged. Continue in the other one.", code: "merged" }, 409);
  const next = {
    status: d.status ?? t.status, priority: d.priority ?? t.priority, category: d.category ?? t.category,
    assignee: d.assigneeId === undefined ? t.assignee_id : d.assigneeId,
  };
  const safety = next.category === "child_safety";
  if (safety) next.priority = "urgent";
  if (next.assignee && next.assignee !== t.assignee_id) {
    const agent = await first(c.env.DB, "SELECT user_id FROM platform_staff WHERE user_id = ? AND status = 'active' AND role IN ('owner','support')", [next.assignee]);
    if (!agent || (safety && !(await isSafetyReader(c, next.assignee)))) return c.json({ error: "This person cannot open this ticket.", code: "cannot_assign" }, 409);
  } else if (next.assignee && safety && !(await isSafetyReader(c, next.assignee))) next.assignee = null;
  const reopened = ["resolved", "closed"].includes(t.status) && next.status === "open";
  const changed = Object.fromEntries(Object.entries({ status: [t.status, next.status], priority: [t.priority, next.priority], category: [t.category, next.category], assigned: [t.assignee_id, next.assignee] })
    .filter(([, [a, b]]) => a !== b).map(([k, [, b]]) => [k, k === "assigned" ? !!b : b]));
  if (!Object.keys(changed).length) return c.json({ ok: true });
  const ts = now();
  const done = await changeWithAudit(
    c.env,
    {
      sql: `UPDATE support_tickets SET status = ?, priority = ?, category = ?, assignee_id = ?, updated_at = ?,
              shared_with_school = CASE WHEN ? = 1 THEN 0 ELSE shared_with_school END,
              waiting_since = CASE WHEN ? IN ('waiting','resolved','closed') THEN NULL WHEN ? = 1 THEN ? ELSE waiting_since END
            WHERE id = ? AND status = ? AND category = ?`,
      params: [next.status, next.priority, next.category, next.assignee, ts, safety ? 1 : 0, next.status, reopened ? 1 : 0, ts, t.id, t.status, t.category],
    },
    log(c, t, "ticket_changed", changed),
  );
  if (!done) return c.json({ error: "Somebody else changed this ticket. Reload it.", code: "changed" }, 409);
  if (next.status === "resolved" && t.status !== "resolved") await notifyRequester(c.env, t, "resolved");
  return c.json({ ok: true, stillOpenable: !safety || (await isSafetyReader(c)) });
});

/**
 * Closes a duplicate and points to the ticket that goes on. Only tickets of the
 * same person can be merged, and no text moves, so nobody sees a conversation
 * that was not already theirs.
 */
app.post("/tickets/:id/merge", async (c) => {
  const t = await openable(c);
  if (!t) return c.json({ error: "not found" }, 404);
  const into = Number((await c.req.json().catch(() => null))?.into);
  const target = Number.isSafeInteger(into) ? await first<Ticket>(c.env.DB, "SELECT * FROM support_tickets WHERE number = ?", [into]) : null;
  const same = target && (t.user_id ? target.user_id === t.user_id : !target.user_id && target.visitor_email === t.visitor_email);
  if (!target || !same || target.id === t.id || target.merged_into || target.status === "closed" || (target.category === "child_safety") !== (t.category === "child_safety")) {
    return c.json({ error: "Choose another open ticket of the same person.", code: "cannot_merge" }, 409);
  }
  const done = await changeWithAudit(
    c.env,
    { sql: "UPDATE support_tickets SET merged_into = ?, status = 'closed', waiting_since = NULL, updated_at = ? WHERE id = ? AND merged_into IS NULL AND NOT EXISTS (SELECT 1 FROM support_tickets d WHERE d.merged_into = support_tickets.id)", params: [target.id, now(), t.id] },
    log(c, t, "ticket_merged", { into }),
  );
  return done ? c.json({ ok: true, id: target.id }) : c.json({ error: "This ticket already has or is a duplicate.", code: "cannot_merge" }, 409);
});

app.post("/tickets/:id/files", async (c) => {
  const t = await openable(c);
  return t ? saveFile(c, t, me(c)) : c.json({ error: "not found" }, 404);
});
app.get("/tickets/:id/files/:fileId", async (c) => {
  const t = await openable(c);
  return t ? sendFile(c, t.id, c.req.param("fileId"), true) : c.json({ error: "not found" }, 404);
});

// ---------- Settings (owners) ----------

app.get("/support-settings", async (c) => {
  const [times, people] = await Promise.all([
    all<any>(c.env.DB, "SELECT kind, hours FROM support_reply_times"),
    all<any>(c.env.DB, `SELECT p.user_id AS userId, u.full_name AS name, u.email, EXISTS (SELECT 1 FROM child_safety_readers r WHERE r.user_id = p.user_id) AS allowed
      FROM platform_staff p JOIN platform_users u ON u.id = p.user_id WHERE p.status = 'active' AND p.role IN ('owner','support') ORDER BY u.full_name`),
  ]);
  return c.json({ times: Object.fromEntries(times.map((t) => [t.kind, t.hours])), people: people.map((p) => ({ ...p, allowed: !!p.allowed })) });
});

const hours = z.number().int().min(1).max(720);
app.put("/support-settings/times", async (c) => {
  const parsed = z.object({ low: hours, normal: hours, high: hours, urgent: hours, child_safety: hours }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Each time must be between 1 and 720 hours." }, 400);
  await changeWithAudit(
    c.env,
    { sql: "UPDATE support_reply_times SET hours = json_extract(?, '$.' || kind)", params: [JSON.stringify(parsed.data)] },
    { actorUserId: me(c), action: "command.reply_times_changed", targetType: "support_settings", targetId: "reply_times", metadata: { hours: parsed.data } },
  );
  return c.json({ ok: true });
});

app.put("/support-settings/readers/:userId", async (c) => {
  const parsed = z.object({ allowed: z.boolean(), reason: z.string().trim().min(5).max(500) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "give a reason of at least 5 characters" }, 400);
  const userId = c.req.param("userId");
  const { allowed, reason } = parsed.data;
  const done = await changeWithAudit(
    c.env,
    allowed
      ? { sql: "INSERT OR IGNORE INTO child_safety_readers (user_id, added_by, added_at) SELECT user_id, ?, ? FROM platform_staff WHERE user_id = ? AND status = 'active' AND role IN ('owner','support')", params: [me(c), now(), userId] }
      : { sql: "DELETE FROM child_safety_readers WHERE user_id = ?", params: [userId] },
    { actorUserId: me(c), action: allowed ? "command.safety_reader_added" : "command.safety_reader_removed", targetType: "platform_user", targetId: userId, metadata: { reason } },
  );
  if (done && !allowed) await c.env.DB.prepare("UPDATE support_tickets SET assignee_id = NULL WHERE assignee_id = ? AND category = 'child_safety'").bind(userId).run();
  return done ? c.json({ ok: true }) : c.json({ error: "nothing to change", code: "no_change" }, 409);
});

export default app;
