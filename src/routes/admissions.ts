import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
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
  const status = c.req.query("status");
  let sql = "SELECT * FROM applicants WHERE tenant_id=?";
  const params: any[] = [t.tenantId];
  if (status) { sql += " AND status=?"; params.push(status); }
  sql += " ORDER BY created_at DESC LIMIT 200";
  const rows = await all(c.env.DB, sql, params);
  return c.json({ applicants: rows });
});

const schema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  dateOfBirth: z.string().optional(),
  gender: z.string().optional(),
  applyingForClass: z.string().optional(),
  guardianName: z.string().optional(),
  guardianPhone: z.string().optional(),
  guardianEmail: z.string().optional(),
  notes: z.string().optional(),
});

app.post("/", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input", details: parsed.error.flatten() }, 400);
  const d = parsed.data;
  // Duplicate detection: same child (first+last+DOB) in same school
  const existing = await first<any>(c.env.DB,
    "SELECT id FROM applicants WHERE tenant_id=? AND first_name=? AND last_name=? AND (date_of_birth IS ? OR date_of_birth = ?)",
    [t.tenantId, d.firstName, d.lastName, d.dateOfBirth || null, d.dateOfBirth || null]);
  if (existing) {
    return c.json({ error: "duplicate application detected", existingId: existing.id }, 409);
  }
  const id = newId("app");
  await run(c.env.DB, "INSERT INTO applicants (id, tenant_id, first_name, last_name, date_of_birth, gender, applying_for_class, guardian_name, guardian_phone, guardian_email, notes) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, d.firstName, d.lastName, d.dateOfBirth || null, d.gender || null, d.applyingForClass || null, d.guardianName || null, d.guardianPhone || null, d.guardianEmail || null, d.notes || null]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "applicant.created", targetType: "applicant", targetId: id });
  return c.json({ id }, 201);
});

app.get("/:id", async (c) => {
  const t = c.get("tenant")!;
  const row = await first(c.env.DB, "SELECT * FROM applicants WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  if (!row) return c.json({ error: "not found" }, 404);
  return c.json({ applicant: row });
});

app.put("/:id/status", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const status = body?.status;
  const allowed = ["submitted","under_review","offered","declined","accepted","rejected","waitlisted","registered","enrolled"];
  if (!allowed.includes(status)) return c.json({ error: "invalid status" }, 400);
  await run(c.env.DB, "UPDATE applicants SET status=?, updated_at=? WHERE tenant_id=? AND id=?", [status, new Date().toISOString(), t.tenantId, c.req.param("id")]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "applicant.status_changed", targetType: "applicant", targetId: c.req.param("id"), metadata: { status } });
  return c.json({ ok: true });
});

// Convert accepted applicant to student
app.post("/:id/enrol", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const applicant = await first<any>(c.env.DB, "SELECT * FROM applicants WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  if (!applicant) return c.json({ error: "not found" }, 404);
  if (applicant.status !== "accepted") return c.json({ error: "applicant not accepted" }, 400);
  const id = newId("stu");
  // The class was typed on a public form, so it may be a name, or an id from
  // anywhere. Use it only when it is a class of this school.
  const cls = applicant.applying_for_class
    ? await first<any>(c.env.DB, "SELECT id FROM classes WHERE tenant_id=? AND (id=? OR lower(name)=lower(?)) LIMIT 1", [t.tenantId, applicant.applying_for_class, applicant.applying_for_class])
    : null;
  await run(c.env.DB, "INSERT INTO students (id, tenant_id, first_name, last_name, date_of_birth, gender, class_id) VALUES (?,?,?,?,?,?,?)",
    [id, t.tenantId, applicant.first_name, applicant.last_name, applicant.date_of_birth, applicant.gender, cls?.id || null]);
  // link guardian if present
  if (applicant.guardian_name) {
    await run(c.env.DB, "INSERT INTO guardians (id, tenant_id, student_id, full_name, phone, email) VALUES (?,?,?,?,?,?)",
      [newId("grd"), t.tenantId, id, applicant.guardian_name, applicant.guardian_phone || null, applicant.guardian_email || null]);
  }
  await run(c.env.DB, "UPDATE applicants SET status='registered', registered_at=?, updated_at=? WHERE tenant_id=? AND id=?", [new Date().toISOString(), new Date().toISOString(), t.tenantId, c.req.param("id")]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "applicant.enrolled", targetType: "student", targetId: id });
  return c.json({ studentId: id }, 201);
});

export default app;
