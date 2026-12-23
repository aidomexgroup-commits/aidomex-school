import { Hono } from "hono";
import { z } from "zod";
import type { Env, AppVariables } from "../types";
import { all, first, now, run } from "../lib/db";
import { audit } from "../lib/audit";
import { refuseBots } from "../lib/bot-check";
import { faultSchema, store } from "../lib/monitoring";
import { countryOf } from "./monitoring";
import { clientIp, hashIdentifier, normalizeEmail, rateLimit } from "../lib/otp";
import {
  CATEGORIES, addPersonMessage, conversation, createTicket, notifyRequester, saveFile, sendFile, ticketById, ticketForPerson, ticketFromKey, type Ticket,
} from "../lib/support";

type App = { Bindings: Env; Variables: AppVariables };
const DAY = 24 * 60 * 60 * 1000;
const noStore = async (c: any, next: any) => { await next(); c.header("Cache-Control", "private, no-store"); };

async function tooMany(c: any, key: string, max: number, windowMs: number): Promise<Response | null> {
  const limit = await rateLimit(c.env.DB, key, max, windowMs);
  if (limit.allowed) return null;
  c.header("Retry-After", String(limit.retryAfterSeconds));
  return c.json({ error: "too many attempts", retryAfter: limit.retryAfterSeconds }, 429);
}

/** Saves the error that the person attached. A wrong one is left out: the message matters more. */
async function attachedError(c: any, fault: unknown): Promise<string | null> {
  const parsed = faultSchema.safeParse(fault);
  if (!parsed.success) return null;
  await store(c.env, { ...parsed.data, visitor: null }, [parsed.data.event], countryOf(c), true);
  return parsed.data.event.ref;
}

const text = z.string().trim().min(2).max(5000);
const base = { subject: z.string().trim().min(3).max(150), category: z.enum(CATEGORIES), message: text, fault: z.unknown().optional() };

// ---------- Signed-in people ----------

const app = new Hono<App>();
app.use("*", noStore);

/** Another person's ticket is "not found", the same as one that does not exist. */
async function ownTicket(c: any): Promise<Ticket | null> {
  const t = await ticketById(c.env.DB, c.req.param("id"));
  return t && t.user_id === c.get("user").id ? t : null;
}
const details = async (c: any, t: Ticket) => {
  const [school, merged] = await Promise.all([
    t.tenant_id ? first<any>(c.env.DB, "SELECT name FROM tenants WHERE id = ?", [t.tenant_id]) : null,
    t.merged_into ? first<any>(c.env.DB, "SELECT number FROM support_tickets WHERE id = ?", [t.merged_into]) : null,
  ]);
  return { ticket: ticketForPerson(t, { schoolName: school?.name, mergedNumber: merged?.number }), messages: await conversation(c.env.DB, t.id, false) };
};

app.get("/tickets", async (c) => {
  const rows = await all<any>(
    c.env.DB,
    "SELECT t.*, s.name AS school_name FROM support_tickets t LEFT JOIN tenants s ON s.id = t.tenant_id WHERE t.user_id = ? ORDER BY t.updated_at DESC LIMIT 100",
    [c.get("user")!.id],
  );
  return c.json({ tickets: rows.map((r) => ticketForPerson(r, { schoolName: r.school_name })) });
});

const createSchema = z.object({
  ...base,
  priority: z.enum(["low", "normal", "high"]).default("normal"),
  aboutSchool: z.boolean().default(false),
  shareWithSchool: z.boolean().default(false),
  from: z.string().max(200).optional(),
});

app.post("/tickets", async (c) => {
  const user = c.get("user")!;
  const parsed = createSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Please fill in the subject and the message." }, 400);
  const d = parsed.data;
  const refused = await tooMany(c, `support:new:${user.id}`, 15, DAY); if (refused) return refused;
  // The school is the active one, and only for an active member of it.
  const tenantId = d.aboutSchool && c.get("access") ? c.get("tenant")!.tenantId : null;
  const made = await createTicket(c.env, {
    ...d, body: d.message, userId: user.id, tenantId, share: d.shareWithSchool, errorRef: await attachedError(c, d.fault), openedFrom: /^\/[a-z-]{1,40}/.exec(d.from || "")?.[0],
  });
  // Not in the school's own audit log: that would show tickets nobody shared.
  await audit(c.env, { tenantId: null, actorUserId: user.id, action: "support.ticket_opened", targetType: "support_ticket", targetId: made.id });
  return c.json(made, 201);
});

app.get("/tickets/:id", async (c) => {
  const t = await ownTicket(c);
  return t ? c.json(await details(c, t)) : c.json({ error: "not found" }, 404);
});

app.post("/tickets/:id/messages", async (c) => {
  const user = c.get("user")!;
  const t = await ownTicket(c);
  if (!t) return c.json({ error: "not found" }, 404);
  const parsed = z.object({ message: text }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Please write a message." }, 400);
  const refused = await tooMany(c, `support:message:${user.id}`, 60, 60 * 60 * 1000); if (refused) return refused;
  const messageId = await addPersonMessage(c.env, t, user.id, parsed.data.message);
  return messageId ? c.json({ messageId }, 201) : c.json({ error: "This ticket is closed. Please open a new one.", code: "closed" }, 409);
});

/** The person decides whether the school may read the ticket, and may close it. */
app.put("/tickets/:id", async (c) => {
  const user = c.get("user")!;
  const t = await ownTicket(c);
  if (!t) return c.json({ error: "not found" }, 404);
  const parsed = z.object({ shared: z.boolean().optional(), close: z.literal(true).optional() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const { shared, close } = parsed.data;
  if (shared && (!t.tenant_id || t.category === "child_safety")) return c.json({ error: "This ticket cannot be shared with a school." }, 409);
  if (shared !== undefined) {
    await run(c.env.DB, "UPDATE support_tickets SET shared_with_school = ? WHERE id = ? AND category <> 'child_safety'", [shared ? 1 : 0, t.id]);
    await audit(c.env, { tenantId: t.tenant_id, actorUserId: user.id, action: shared ? "support.ticket_shared" : "support.ticket_unshared", targetType: "support_ticket", targetId: t.id });
  }
  // Somebody may be put under pressure to withdraw a child-safety report.
  if (close && t.category === "child_safety") return c.json({ error: "Only our child-safety team can close this report." }, 409);
  if (close) await run(c.env.DB, "UPDATE support_tickets SET status = 'closed', waiting_since = NULL, updated_at = ? WHERE id = ?", [now(), t.id]);
  return c.json({ ok: true });
});

app.post("/tickets/:id/files", async (c) => {
  const t = await ownTicket(c);
  return t ? saveFile(c, t, c.get("user")!.id) : c.json({ error: "not found" }, 404);
});
app.get("/tickets/:id/files/:fileId", async (c) => {
  const t = await ownTicket(c);
  return t ? sendFile(c, t.id, c.req.param("fileId"), false) : c.json({ error: "not found" }, 404);
});

// ---------- School administrators: only what people chose to share, to read ----------

const sharedTicket = (c: any) =>
  first<Ticket>(
    c.env.DB,
    "SELECT * FROM support_tickets WHERE id = ? AND tenant_id = ? AND shared_with_school = 1 AND category <> 'child_safety'",
    [c.req.param("id"), c.get("tenant").tenantId],
  );

app.get("/school", async (c) => {
  const rows = await all<any>(
    c.env.DB,
    `SELECT t.*, u.full_name AS person FROM support_tickets t LEFT JOIN platform_users u ON u.id = t.user_id
      WHERE t.tenant_id = ? AND t.shared_with_school = 1 AND t.category <> 'child_safety' ORDER BY t.updated_at DESC LIMIT 200`,
    [c.get("tenant")!.tenantId],
  );
  return c.json({ tickets: rows.map((r) => ({ ...ticketForPerson(r), person: r.person })) });
});
app.get("/school/:id", async (c) => {
  const t = await sharedTicket(c);
  return t ? c.json(await details(c, t)) : c.json({ error: "not found" }, 404);
});
app.get("/school/:id/files/:fileId", async (c) => {
  const t = await sharedTicket(c);
  return t ? sendFile(c, t.id, c.req.param("fileId"), false) : c.json({ error: "not found" }, 404);
});

export default app;

// ---------- Visitors ----------

export const visitorSupport = new Hono<App>();
visitorSupport.use("*", noStore);

const visitorSchema = z.object({
  ...base,
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(254),
  humanToken: z.string().max(2048).optional(),
  website: z.string().max(300).optional(),
});

/** The reply says nothing about the address, and the link goes only to that address. */
visitorSupport.post("/", async (c) => {
  const parsed = visitorSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Please fill in every field with valid details." }, 400);
  const d = parsed.data;
  const email = normalizeEmail(d.email);
  const ip = await hashIdentifier(c.env.JWT_SECRET, "ip", clientIp(c.req.raw));
  const byIp = await tooMany(c, `support:visitor:ip:${ip}`, 10, DAY); if (byIp) return byIp;
  const bot = await refuseBots(c, d.humanToken); if (bot) return bot;
  const byEmail = await tooMany(c, `support:visitor:email:${await hashIdentifier(c.env.JWT_SECRET, "email", email)}`, 5, DAY); if (byEmail) return byEmail;
  const reply = { ok: true, message: "We received your message. We sent a link to your email address, where you can read our answer." };
  // A simple bot filled in the hidden field. It gets the same reply.
  if (d.website && d.category !== "child_safety") return c.json(reply, 202);
  const made = await createTicket(c.env, { ...d, priority: "normal", body: d.message, errorRef: await attachedError(c, d.fault), visitorName: d.name, visitorEmail: email });
  await notifyRequester(c.env, (await ticketById(c.env.DB, made.id))!, "received");
  return c.json(reply, 202);
});

const keyLimit = async (c: any) => tooMany(c, `support:key:ip:${await hashIdentifier(c.env.JWT_SECRET, "ip", clientIp(c.req.raw))}`, 120, 60 * 60 * 1000);

visitorSupport.post("/open", async (c) => {
  const refused = await keyLimit(c); if (refused) return refused;
  const t = await ticketFromKey(c.env, (await c.req.json().catch(() => null))?.key);
  return t ? c.json(await details(c, t)) : c.json({ error: "This link is not valid." }, 404);
});
visitorSupport.post("/reply", async (c) => {
  const refused = await keyLimit(c); if (refused) return refused;
  const body = await c.req.json().catch(() => null);
  const t = await ticketFromKey(c.env, body?.key);
  if (!t) return c.json({ error: "This link is not valid." }, 404);
  const message = text.safeParse(body?.message);
  if (!message.success) return c.json({ error: "Please write a message." }, 400);
  const messageId = await addPersonMessage(c.env, t, null, message.data);
  return messageId ? c.json({ messageId }, 201) : c.json({ error: "This ticket is closed. Please send a new message.", code: "closed" }, 409);
});
