import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";
import { can } from "../lib/access";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.use("*", async (c, next) => { const r = requireAuth(c); if (r) return r; const t = requireTenant(c); if (t) return t; await next(); });

// Announcements
app.get("/announcements", async (c) => {
  const t = c.get("tenant")!;
  // Everyone sees announcements for all; other audiences only reach their readers.
  const access = c.get("access")!;
  const audiences = ["all", access.membershipRole, `${access.membershipRole}s`];
  if (access.linkedStudentIds.length && access.membershipRole !== "student") audiences.push("parent", "parents");
  if (!["parent", "student"].includes(access.membershipRole)) audiences.push("staff");
  const everything = can(access, "announcements.manage");
  const rows = await all(
    c.env.DB,
    `SELECT an.*, u.full_name AS author FROM announcements an LEFT JOIN platform_users u ON u.id=an.published_by WHERE an.tenant_id=?${everything ? "" : " AND lower(COALESCE(an.audience,'all')) IN (SELECT value FROM json_each(?))"} ORDER BY an.published_at DESC LIMIT 200`,
    everything ? [t.tenantId] : [t.tenantId, JSON.stringify(audiences)],
  );
  return c.json({
    announcements: rows,
    canPost: ["owner", "admin", "teacher"].includes(access.membershipRole) && can(access, "announcements.write"),
    canRemove: ["owner", "admin"].includes(access.membershipRole) && everything,
  });
});
app.post("/announcements", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin","teacher")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const title = typeof body?.title === "string" ? body.title.trim() : "";
  const text = typeof body?.body === "string" ? body.body.trim() : "";
  const audience = body?.audience || "all";
  if (!title || title.length > 200 || !text || text.length > 5000) return c.json({ error: "Write a title and a message (5000 letters at most)." }, 400);
  if (!["all", "parents", "students", "staff"].includes(audience)) return c.json({ error: "Choose who may read it." }, 400);
  const id = newId("ann");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO announcements (id, tenant_id, title, body, audience, published_by) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, title, text, audience, user.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "announcement.published", targetType: "announcement", targetId: id });
  return c.json({ id }, 201);
});
app.delete("/announcements/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  await run(c.env.DB, "DELETE FROM announcements WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: c.get("user")!.id, action: "announcement.deleted", targetType: "announcement", targetId: c.req.param("id") });
  return c.json({ ok: true });
});

// Messages
app.get("/messages", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const rows = await all(c.env.DB, "SELECT m.*, su.full_name as sender_name, ru.full_name as recipient_name FROM messages m JOIN platform_users su ON su.id=m.sender_user_id JOIN platform_users ru ON ru.id=m.recipient_user_id WHERE m.tenant_id=? AND (m.sender_user_id=? OR m.recipient_user_id=?) ORDER BY m.created_at DESC", [t.tenantId, user.id, user.id]);
  return c.json({ messages: rows });
});
app.post("/messages", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const body = await c.req.json().catch(() => null);
  if (!body?.recipientUserId) return c.json({ error: "recipientUserId required" }, 400);
  // The central check has confirmed an active member of this school. Families
  // may write to staff, not to each other.
  if (["parent", "student"].includes(c.get("membership")!.role)) {
    const staff = await first(c.env.DB, "SELECT id FROM memberships WHERE tenant_id=? AND user_id=? AND status='active' AND role NOT IN ('parent','student')", [t.tenantId, body.recipientUserId]);
    if (!staff) return c.json({ error: "you can write to school staff only" }, 403);
  }
  const id = newId("msg");
  await run(c.env.DB, "INSERT INTO messages (id, tenant_id, sender_user_id, recipient_user_id, subject, body) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, user.id, body?.recipientUserId, body?.subject || null, body?.body || ""]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "message.sent", targetType: "message", targetId: id });
  return c.json({ id }, 201);
});
app.put("/messages/:id/read", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  await run(c.env.DB, "UPDATE messages SET read_at=? WHERE tenant_id=? AND id=? AND recipient_user_id=?", [new Date().toISOString(), t.tenantId, c.req.param("id"), user.id]);
  return c.json({ ok: true });
});

// Public inquiries submitted from the school's public profile page.
app.get("/inquiries", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM public_inquiries WHERE tenant_id=? ORDER BY created_at DESC LIMIT 200", [t.tenantId]);
  return c.json({ inquiries: rows });
});
app.put("/inquiries/:id/status", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const allowed = ["new", "read", "replied", "closed"];
  if (!allowed.includes(body?.status)) return c.json({ error: "invalid status" }, 400);
  await run(c.env.DB, "UPDATE public_inquiries SET status=?, updated_at=? WHERE tenant_id=? AND id=?", [body.status, new Date().toISOString(), t.tenantId, c.req.param("id")]);
  return c.json({ ok: true });
});

export default app;