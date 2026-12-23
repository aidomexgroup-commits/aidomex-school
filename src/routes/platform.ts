import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { requireAuth } from "../middleware/auth";
import { audit } from "../lib/audit";
import { changeWithAudit } from "../lib/platform";
import { claimEmailSlug, DEFAULT_DEPARTMENTS } from "../lib/school-email";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use("*", async (c, next) => {
  const r = requireAuth(c); if (r) return r;
  // Which role may do what is decided in lib/access-policy.ts.
  if (!c.get("platform")) return c.json({ error: "forbidden" }, 403);
  await next();
});

app.get("/tenants", async (c) => {
  const rows = await all(c.env.DB, "SELECT t.id, t.name, t.slug, t.status, t.created_at, t.is_public_listing, s.status as sub_status, p.name as plan_name FROM tenants t LEFT JOIN subscriptions s ON s.tenant_id=t.id LEFT JOIN platform_plans p ON p.id=s.plan_id ORDER BY t.created_at DESC");
  return c.json({ tenants: rows });
});

/**
 * Manual reassignment of a school's permanent email slug. The slug is what all
 * departmental identities are built from, so it is validated, reserved-word
 * checked and unique. Existing addresses keep working until provisioning runs.
 */
app.post("/tenants/:id/email-slug", async (c) => {
  const body = await c.req.json().catch(() => null);
  const tenantId = c.req.param("id");
  const tenant = await first<any>(c.env.DB, "SELECT id, email_slug FROM tenants WHERE id = ?", [tenantId]);
  if (!tenant) return c.json({ error: "not found" }, 404);

  try {
    const slug = await claimEmailSlug(c.env.DB, tenantId, String(body?.slug || ""));
    const user = c.get("user")!;
    await audit(c.env, {
      tenantId,
      actorUserId: user.id,
      action: "platform.email_slug_assigned",
      targetType: "tenant",
      targetId: tenantId,
      metadata: { previous: tenant.email_slug, slug },
    });
    return c.json({ slug });
  } catch (error: any) {
    if (error?.code) return c.json({ error: error.code, code: error.code }, error.status || 400);
    throw error;
  }
});

/** Which departmental addresses each subscription plan may provision. */
app.put("/email-plans/:planId", async (c) => {
  const body = await c.req.json().catch(() => null);
  const codes = Array.isArray(body?.departments) ? body.departments : null;
  if (!codes) return c.json({ error: "invalid input" }, 400);
  const allowed = new Set(DEFAULT_DEPARTMENTS.map((d) => d.code as string));
  const clean: string[] = [...new Set<string>((codes as any[]).map((v) => String(v)))].filter((v) => allowed.has(v));

  await run(c.env.DB, "DELETE FROM school_email_plan_departments WHERE plan_id = ?", [c.req.param("planId")]);
  for (const code of clean) {
    await run(c.env.DB, "INSERT INTO school_email_plan_departments (plan_id, department_code) VALUES (?,?)", [
      c.req.param("planId"),
      code,
    ]);
  }
  return c.json({ planId: c.req.param("planId"), departments: clean });
});

app.get("/plans", async (c) => {
  const rows = await all(c.env.DB, "SELECT * FROM platform_plans ORDER BY price");
  return c.json({ plans: rows });
});

app.get("/stats", async (c) => {
  const tenants = await first<any>(c.env.DB, "SELECT COUNT(*) as c FROM tenants");
  return c.json({ tenants: tenants?.c || 0 });
});

app.post("/tenants/:id/status", async (c) => {
  // Suspending needs two people and tells the school: see routes/moderation.ts.
  const body = await c.req.json().catch(() => null);
  const status = body?.status;
  if (!["trial","active"].includes(status)) return c.json({ error: "invalid status" }, 400);
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  if (reason.length < 5) return c.json({ error: "give a reason of at least 5 characters" }, 400);
  const id = c.req.param("id");
  const changed = await changeWithAudit(
    c.env,
    { sql: "UPDATE tenants SET status=?, updated_at=? WHERE id=? AND status IN ('trial','active')", params: [status, new Date().toISOString(), id] },
    { actorUserId: c.get("user")!.id, action: "platform.tenant_status_changed", targetType: "tenant", targetId: id, metadata: { status, reason } },
  );
  return changed ? c.json({ ok: true }) : c.json({ error: "not found" }, 404);
});

export default app;
