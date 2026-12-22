import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.use("*", async (c, next) => { const r = requireAuth(c); if (r) return r; const t = requireTenant(c); if (t) return t; await next(); });

// Announcements
app.get("/announcements", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM announcements WHERE tenant_id=? ORDER BY published_at DESC", [t.tenantId]);
  return c.json({ announcements: rows });
});
app.post("/announcements", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin","teacher")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("ann");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO announcements (id, tenant_id, title, body, audience, published_by) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, body?.title || "Announcement", body?.body || "", body?.audience || "all", user.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "announcement.published", targetType: "announcement", targetId: id });
  return c.json({ id }, 201);
});
app.delete("/announcements/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  await run(c.env.DB, "DELETE FROM announcements WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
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