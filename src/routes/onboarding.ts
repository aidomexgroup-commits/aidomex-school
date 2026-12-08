import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { requireAuth, requireTenant } from "../middleware/auth";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.use("*", async (c, next) => { const r = requireAuth(c); if (r) return r; const t = requireTenant(c); if (t) return t; await next(); });

app.get("/session", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const row = await first<any>(c.env.DB, "SELECT * FROM onboarding_sessions WHERE tenant_id=? AND user_id=?", [t.tenantId, user.id]);
  return c.json({ session: row || null });
});

app.put("/session", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const body = await c.req.json().catch(() => null);
  const existing = await first<any>(c.env.DB, "SELECT id FROM onboarding_sessions WHERE tenant_id=? AND user_id=?", [t.tenantId, user.id]);
  if (existing) {
    await run(c.env.DB, "UPDATE onboarding_sessions SET current_step=?, completed_steps=?, readiness_pct=?, updated_at=? WHERE tenant_id=? AND user_id=?",
      [body?.currentStep || null, body?.completedSteps ? JSON.stringify(body.completedSteps) : null, body?.readinessPct ?? 0, new Date().toISOString(), t.tenantId, user.id]);
  } else {
    await run(c.env.DB, "INSERT INTO onboarding_sessions (id, tenant_id, user_id, current_step, completed_steps, readiness_pct) VALUES (?,?,?,?,?,?)",
      [newId("ons"), t.tenantId, user.id, body?.currentStep || null, body?.completedSteps ? JSON.stringify(body.completedSteps) : null, body?.readinessPct ?? 0]);
  }
  return c.json({ ok: true });
});

app.get("/tasks", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM onboarding_tasks WHERE tenant_id=? ORDER BY created_at", [t.tenantId]);
  return c.json({ tasks: rows });
});

app.post("/tasks", async (c) => {
  const t = c.get("tenant")!;
  const body = await c.req.json().catch(() => null);
  const id = newId("ont");
  await run(c.env.DB, "INSERT INTO onboarding_tasks (id, tenant_id, title, description, required, module) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, body?.title || "Task", body?.description || null, body?.required ? 1 : 0, body?.module || null]);
  return c.json({ id }, 201);
});

app.put("/tasks/:id", async (c) => {
  const t = c.get("tenant")!;
  const body = await c.req.json().catch(() => null);
  await run(c.env.DB, "UPDATE onboarding_tasks SET status=? WHERE tenant_id=? AND id=?", [body?.status || "done", t.tenantId, c.req.param("id")]);
  return c.json({ ok: true });
});

export default app;