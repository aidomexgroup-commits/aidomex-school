import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { requireAuth } from "../middleware/auth";
import { audit } from "../lib/audit";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use("*", async (c, next) => {
  const r = requireAuth(c); if (r) return r;
  const user = c.get("user")!;
  if (!user.isPlatformAdmin) return c.json({ error: "forbidden" }, 403);
  await next();
});

app.get("/tenants", async (c) => {
  const rows = await all(c.env.DB, "SELECT t.*, s.status as sub_status, p.name as plan_name FROM tenants t LEFT JOIN subscriptions s ON s.tenant_id=t.id LEFT JOIN platform_plans p ON p.id=s.plan_id ORDER BY t.created_at DESC");
  return c.json({ tenants: rows });
});

app.get("/plans", async (c) => {
  const rows = await all(c.env.DB, "SELECT * FROM platform_plans ORDER BY price");
  return c.json({ plans: rows });
});

app.get("/stats", async (c) => {
  const tenants = await first<any>(c.env.DB, "SELECT COUNT(*) as c FROM tenants");
  const students = await first<any>(c.env.DB, "SELECT COUNT(*) as c FROM students");
  const invoices = await first<any>(c.env.DB, "SELECT COUNT(*) as c FROM invoices");
  return c.json({ tenants: tenants?.c || 0, students: students?.c || 0, invoices: invoices?.c || 0 });
});

app.post("/tenants/:id/status", async (c) => {
  const body = await c.req.json().catch(() => null);
  const status = body?.status;
  if (!["trial","active","suspended","cancelled"].includes(status)) return c.json({ error: "invalid status" }, 400);
  await run(c.env.DB, "UPDATE tenants SET status=?, updated_at=? WHERE id=?", [status, new Date().toISOString(), c.req.param("id")]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: null, actorUserId: user.id, action: "platform.tenant_status_changed", targetType: "tenant", targetId: c.req.param("id"), metadata: { status } });
  return c.json({ ok: true });
});

export default app;
