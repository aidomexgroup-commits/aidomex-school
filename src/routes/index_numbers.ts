import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { z } from "zod";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";
import { classScope, studentScopeSql } from "../lib/access";
import { isValidIndexNumber } from "../../shared/domain";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use("*", async (c, next) => {
  const r = requireAuth(c); if (r) return r;
  const t = requireTenant(c); if (t) return t;
  await next();
});

// List index numbers for a student
app.get("/student/:studentId", async (c) => {
  const t = c.get("tenant")!;
  const limit = studentScopeSql(classScope(c.get("access"), "students.read"), t.tenantId, "student_id");
  const rows = await all(c.env.DB, `SELECT * FROM index_numbers WHERE tenant_id=? AND student_id=?${limit.sql}`, [t.tenantId, c.req.param("studentId"), ...limit.params]);
  return c.json({ indexNumbers: rows });
});

// Create index number
const schema = z.object({
  studentId: z.string().min(1),
  examBody: z.string().min(1),
  examType: z.string().min(1),
  year: z.number().int().positive(),
  centreNumber: z.string().optional(),
  indexNumber: z.string().min(1),
  source: z.string().optional(),
});

app.post("/", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input", details: parsed.error.flatten() }, 400);
  const d = parsed.data;

  if (!isValidIndexNumber(d.examBody, d.examType, d.indexNumber)) {
    return c.json({ error: "invalid index number format" }, 400);
  }

  const id = newId("idx");
  await run(c.env.DB, "INSERT INTO index_numbers (id, tenant_id, student_id, exam_body, exam_type, year, centre_number, index_number, source) VALUES (?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, d.studentId, d.examBody, d.examType, d.year, d.centreNumber || null, d.indexNumber, d.source || "manual"]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "index_number.created", targetType: "index_number", targetId: id });
  return c.json({ id }, 201);
});

// Update index number status
app.put("/:id/status", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const status = body?.status;
  const allowed = ["pending","verified","released"];
  if (!allowed.includes(status)) return c.json({ error: "invalid status" }, 400);
  await run(c.env.DB, "UPDATE index_numbers SET status=?, verified_at=?, verified_by_user_id=?, updated_at=? WHERE tenant_id=? AND id=?",
    [status, status === "verified" ? new Date().toISOString() : null, status === "verified" ? c.get("user")!.id : null, new Date().toISOString(), t.tenantId, c.req.param("id")]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "index_number.status_changed", targetType: "index_number", targetId: c.req.param("id"), metadata: { status } });
  return c.json({ ok: true });
});

// Delete index number
app.delete("/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  await run(c.env.DB, "DELETE FROM index_numbers WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "index_number.deleted", targetType: "index_number", targetId: c.req.param("id") });
  return c.json({ ok: true });
});

export default app;