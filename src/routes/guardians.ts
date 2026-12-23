import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { pauseParent } from "../lib/memberships";
import { z } from "zod";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use("*", async (c, next) => {
  const r = requireAuth(c); if (r) return r;
  const t = requireTenant(c); if (t) return t;
  await next();
});

app.get("/", async (c) => {
  const t = c.get("tenant")!;
  const studentId = c.req.query("studentId");
  let sql = "SELECT * FROM guardians WHERE tenant_id=?";
  const params: any[] = [t.tenantId];
  if (studentId) { sql += " AND student_id=?"; params.push(studentId); }
  const rows = await all(c.env.DB, sql, params);
  return c.json({ guardians: rows });
});

const schema = z.object({
  studentId: z.string(),
  fullName: z.string().min(1),
  relationship: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
});

app.post("/", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const d = parsed.data;
  const id = newId("grd");
  await run(c.env.DB, "INSERT INTO guardians (id, tenant_id, student_id, full_name, relationship, phone, email) VALUES (?,?,?,?,?,?,?)",
    [id, t.tenantId, d.studentId, d.fullName, d.relationship || null, d.phone || null, d.email || null]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "guardian.created", targetType: "guardian", targetId: id });
  return c.json({ id }, 201);
});

app.delete("/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const link = await first<any>(c.env.DB, "SELECT * FROM guardians WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  const res = await run(c.env.DB, "DELETE FROM guardians WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  if (!res.meta?.changes) return c.json({ error: "not found" }, 404);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: c.get("user")!.id, action: "guardian.deleted", targetType: "guardian", targetId: c.req.param("id"),
    // The row is gone, so the decision it held is kept here.
    metadata: { studentId: link?.student_id, userId: link?.user_id, linkStatus: link?.link_status, decidedBy: link?.link_decided_by, decidedAt: link?.link_decided_at, reason: link?.link_reason } });
  if (link?.user_id) await pauseParent({ env: c.env, tenantId: t.tenantId, userId: link.user_id, actorUserId: c.get("user")!.id });
  return c.json({ ok: true });
});

export default app;
