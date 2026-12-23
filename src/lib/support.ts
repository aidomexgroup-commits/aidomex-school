import type { Context } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, newId, now, run } from "./db";
import { hashIdentifier, rateLimit, timingSafeEqualHex } from "./otp";
import { magicMatches } from "../routes/institution";

type Ctx = Context<{ Bindings: Env; Variables: AppVariables }>;

export const CATEGORIES = ["account", "school_setup", "billing", "fault", "question", "child_safety"] as const;
export const PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export const STATUSES = ["new", "open", "waiting", "resolved", "closed"] as const;

export type Ticket = {
  id: string; number: number; subject: string; category: string; priority: string; status: string;
  user_id: string | null; visitor_name: string | null; visitor_email: string | null; tenant_id: string | null;
  shared_with_school: number; assignee_id: string | null; merged_into: string | null; opened_from: string | null;
  waiting_since: string | null; created_at: string; updated_at: string;
};
export const ticketById = (db: D1Database, id: string) => first<Ticket>(db, "SELECT * FROM support_tickets WHERE id = ?", [id]);

export type NewTicket = {
  subject: string; category: string; priority: string; body: string;
  userId?: string | null; visitorName?: string | null; visitorEmail?: string | null;
  tenantId?: string | null; share?: boolean; openedFrom?: string | null; errorRef?: string | null;
};

export async function createTicket(env: Env, t: NewTicket): Promise<{ id: string; number: number; messageId: string }> {
  const [id, messageId, ts] = [newId("tkt"), newId("msg"), now()];
  const safety = t.category === "child_safety";
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO support_tickets (id, number, subject, category, priority, user_id, visitor_name, visitor_email, tenant_id, shared_with_school, opened_from, error_ref, waiting_since, created_at, updated_at)
       SELECT ?, COALESCE(MAX(number), 1000) + 1, ?,?,?,?,?,?,?,?,?,?,?,?,? FROM support_tickets`,
    ).bind(id, t.subject, t.category, safety ? "urgent" : t.priority, t.userId || null, t.visitorName || null, t.visitorEmail || null,
      t.tenantId || null, t.share && t.tenantId && !safety ? 1 : 0, t.openedFrom || null, t.errorRef || null, ts, ts, ts),
    env.DB.prepare("INSERT INTO support_messages (id, ticket_id, author_id, body, created_at) VALUES (?,?,?,?,?)").bind(messageId, id, t.userId || null, t.body, ts),
  ]);
  const row = await first<any>(env.DB, "SELECT number FROM support_tickets WHERE id = ?", [id]);
  if (safety) await tellSafetyReaders(env, row.number);
  return { id, number: row.number, messageId };
}

/** The person writes again. A waiting or resolved ticket opens again. Null when it is closed. */
export async function addPersonMessage(env: Env, ticket: Ticket, authorId: string | null, body: string): Promise<string | null> {
  const [id, ts] = [newId("msg"), now()];
  const [saved] = await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO support_messages (id, ticket_id, author_id, body, created_at) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM support_tickets WHERE id = ? AND status <> 'closed')",
    ).bind(id, ticket.id, authorId, body, ts, ticket.id),
    env.DB.prepare(
      `UPDATE support_tickets SET status = CASE WHEN status = 'new' THEN 'new' ELSE 'open' END,
         waiting_since = COALESCE(waiting_since, ?), updated_at = ? WHERE id = ? AND status <> 'closed'`,
    ).bind(ts, ts, ticket.id),
  ]);
  if (!saved.meta?.changes) return null;
  if (ticket.category === "child_safety") await tellSafetyReaders(env, ticket.number);
  else if (ticket.assignee_id) {
    const agent = await first<any>(env.DB, "SELECT email FROM platform_users WHERE id = ? AND status = 'active'", [ticket.assignee_id]);
    if (agent) await notify(env, { to: agent.email, kind: "agent", number: ticket.number, path: "/command/tickets" });
  }
  return id;
}

/** Messages and files. Private notes are left out unless staff ask for them. */
export async function conversation(db: D1Database, ticketId: string, withPrivate: boolean) {
  const hide = withPrivate ? "" : " AND m.is_private = 0";
  const [messages, files] = await Promise.all([
    all<any>(
      db,
      `SELECT m.id, m.from_staff, m.is_private, m.body, m.created_at AS createdAt, u.full_name AS author
         FROM support_messages m LEFT JOIN platform_users u ON u.id = m.author_id
        WHERE m.ticket_id = ?${hide} ORDER BY m.created_at, m.rowid LIMIT 500`,
      [ticketId],
    ),
    all<any>(
      db,
      `SELECT f.id, f.message_id AS messageId, f.file_name AS name, f.size_bytes AS size
         FROM support_files f JOIN support_messages m ON m.id = f.message_id WHERE f.ticket_id = ?${hide} ORDER BY f.created_at`,
      [ticketId],
    ),
  ]);
  return messages.map((m) => ({
    id: m.id,
    fromStaff: !!m.from_staff,
    private: !!m.is_private,
    // People outside the command center do not learn which staff member answered.
    author: m.from_staff && !withPrivate ? "BigSchools support" : m.author || null,
    body: m.body,
    createdAt: m.createdAt,
    files: files.filter((f) => f.messageId === m.id).map(({ id, name, size }) => ({ id, name, size })),
  }));
}

/** What the person who wrote the ticket, or their school, may see of it. */
export function ticketForPerson(t: Ticket, extra: { schoolName?: string | null; mergedNumber?: number | null } = {}) {
  return {
    id: t.id, number: t.number, subject: t.subject, category: t.category, priority: t.priority, status: t.status,
    schoolName: extra.schoolName || null, shared: t.shared_with_school === 1, mergedInto: extra.mergedNumber || null,
    createdAt: t.created_at, updatedAt: t.updated_at,
  };
}

// ---------- Files ----------

const FILE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
export const FILE_LIMIT = 5 * 1024 * 1024;

/** Saves one file with a message the caller wrote a moment ago. */
export async function saveFile(c: Ctx, ticket: Ticket, authorId: string): Promise<Response> {
  if (Number(c.req.header("content-length") || 0) > FILE_LIMIT + 100_000) return c.json({ error: "Each file can be 5 MB at most." }, 413);
  const limit = await rateLimit(c.env.DB, `support:file:${authorId}`, 40, 24 * 60 * 60 * 1000);
  if (!limit.allowed) { c.header("Retry-After", String(limit.retryAfterSeconds)); return c.json({ error: "too many files", retryAfter: limit.retryAfterSeconds }, 429); }
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file") as unknown as File | null;
  if (!file || typeof file.arrayBuffer !== "function") return c.json({ error: "Choose a file." }, 400);
  const mime = String(file.type || "").toLowerCase();
  if (!Object.hasOwn(FILE_TYPES, mime)) return c.json({ error: "Only JPEG, PNG and WebP pictures and PDF files can be attached." }, 415);
  if (file.size > FILE_LIMIT) return c.json({ error: "Each file can be 5 MB at most." }, 413);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!magicMatches(mime, bytes)) return c.json({ error: "The contents of this file do not match its type." }, 415);
  const message = await first<any>(
    c.env.DB,
    `SELECT id, (SELECT COUNT(*) FROM support_files f WHERE f.message_id = support_messages.id) AS files
       FROM support_messages WHERE id = ? AND ticket_id = ? AND author_id = ? AND created_at > ?`,
    [String(form!.get("messageId") || ""), ticket.id, authorId, new Date(Date.now() - 15 * 60 * 1000).toISOString()],
  );
  if (!message) return c.json({ error: "message not found" }, 404);
  if (message.files >= 5) return c.json({ error: "A message can have 5 files at most." }, 409);

  const id = newId("sfl");
  const key = `support/${ticket.id}/${id}.${FILE_TYPES[mime]}`;
  const name = (file.name || "file").replace(/[\u0000-\u001f\u007f"\\/<>:|?*]/g, "_").slice(0, 120);
  await c.env.FILES.put(key, bytes, { httpMetadata: { contentType: mime } });
  try {
    await run(c.env.DB, "INSERT INTO support_files (id, ticket_id, message_id, r2_key, file_name, mime_type, size_bytes, created_at) VALUES (?,?,?,?,?,?,?,?)",
      [id, ticket.id, message.id, key, name, mime, bytes.byteLength, now()]);
  } catch (error) {
    await c.env.FILES.delete(key);
    throw error;
  }
  return c.json({ id, name }, 201);
}

/** Call only after checking that the caller may open the ticket. */
export async function sendFile(c: Ctx, ticketId: string, fileId: string, withPrivate: boolean): Promise<Response> {
  const row = await first<any>(
    c.env.DB,
    `SELECT f.* FROM support_files f JOIN support_messages m ON m.id = f.message_id WHERE f.id = ? AND f.ticket_id = ?${withPrivate ? "" : " AND m.is_private = 0"}`,
    [fileId, ticketId],
  );
  const object = row && (await c.env.FILES.get(row.r2_key));
  if (!object) return c.json({ error: "not found" }, 404);
  return new Response(object.body as any, {
    headers: {
      "Content-Type": row.mime_type,
      "Content-Disposition": `attachment; filename="${row.file_name.replace(/[^a-zA-Z0-9._ -]/g, "_")}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

// ---------- Visitors ----------

/**
 * A visitor has no account. The link in their email carries this key, which
 * proves that they can read the address they gave.
 */
export const visitorKey = async (env: Env, ticketId: string) => `${ticketId}.${await hashIdentifier(env.JWT_SECRET, "support-ticket", ticketId)}`;

export async function ticketFromKey(env: Env, key: unknown): Promise<Ticket | null> {
  if (typeof key !== "string" || key.length > 200) return null;
  const id = key.split(".")[0];
  if (!timingSafeEqualHex(await visitorKey(env, id), key)) return null;
  const ticket = await ticketById(env.DB, id);
  return ticket?.visitor_email ? ticket : null;
}

// ---------- Email ----------

export type SupportNotice = { to: string; kind: "received" | "reply" | "resolved" | "agent" | "child_safety"; number: number; path: string };

/** Only a number and a link are sent: never the subject, the text or the kind of problem. */
export async function notify(env: Env, notice: SupportNotice): Promise<void> {
  try { await env.NOTIFICATIONS.send({ type: "support_update", ...notice }); }
  catch (error: any) { console.error("support email not queued", { kind: notice.kind, name: error?.name || "unknown" }); }
}

/** Tells whoever wrote the ticket. A visitor's link contains their key after the #, which browsers do not send. */
export async function notifyRequester(env: Env, t: Ticket, kind: "received" | "reply" | "resolved"): Promise<void> {
  if (t.visitor_email) return notify(env, { to: t.visitor_email, kind, number: t.number, path: `/contact/ticket#${await visitorKey(env, t.id)}` });
  const user = t.user_id && (await first<any>(env.DB, "SELECT email FROM platform_users WHERE id = ? AND status = 'active'", [t.user_id]));
  if (user) await notify(env, { to: user.email, kind, number: t.number, path: `/support?ticket=${t.id}` });
}

async function tellSafetyReaders(env: Env, number: number): Promise<void> {
  const readers = await all<any>(
    env.DB,
    `SELECT u.email FROM child_safety_readers r JOIN platform_staff s ON s.user_id = r.user_id AND s.status = 'active' AND s.role IN ('owner','support')
       JOIN platform_users u ON u.id = r.user_id AND u.status = 'active'`,
  );
  for (const r of readers) await notify(env, { to: r.email, kind: "child_safety", number, path: "/command/tickets" });
}
