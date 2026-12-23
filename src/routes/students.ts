import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { z } from "zod";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";
import { getScopeEnvelope } from "../lib/permissions";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use("*", async (c, next) => {
  const r = requireAuth(c); if (r) return r;
  const t = requireTenant(c); if (t) return t;
  await next();
});

app.get("/", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const membership = c.get("membership")!;
  const q = c.req.query("q");
  const classId = c.req.query("classId");
  let sql = "SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.tenant_id = ?";
  const params: any[] = [t.tenantId];
  // Teachers and other scoped roles only see learners in their assigned classes.
  const scope = await getScopeEnvelope(c.env.DB, t.tenantId, user.id, membership.role);
  if (!scope.tenantWide) {
    if (!scope.classes.length) return c.json({ students: [] });
    sql += ` AND s.class_id IN (${scope.classes.map(() => "?").join(",")})`;
    params.push(...scope.classes);
  }
  if (classId) { sql += " AND s.class_id = ?"; params.push(classId); }
  if (q) { sql += " AND (s.first_name LIKE ? OR s.last_name LIKE ? OR s.admission_no LIKE ?)"; const like = `%${q}%`; params.push(like, like, like); }
  sql += " ORDER BY s.last_name, s.first_name LIMIT 200";
  const rows = await all(c.env.DB, sql, params);
  return c.json({ students: rows });
});

app.get("/:id", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const membership = c.get("membership")!;
  const row = await first<any>(c.env.DB, "SELECT * FROM students WHERE tenant_id = ? AND id = ?", [t.tenantId, c.req.param("id")]);
  if (!row) return c.json({ error: "not found" }, 404);
  const scope = await getScopeEnvelope(c.env.DB, t.tenantId, user.id, membership.role);
  if (!scope.tenantWide && !(row.class_id && scope.classes.includes(row.class_id))) return c.json({ error: "forbidden" }, 403);
  const guardians = await all(c.env.DB, "SELECT * FROM guardians WHERE tenant_id = ? AND student_id = ?", [t.tenantId, c.req.param("id")]);
  return c.json({ student: row, guardians });
});

const createSchema = z.object({
  firstName: z.string().min(1),
  lastName: z.string().min(1),
  admissionNo: z.string().optional(),
  dateOfBirth: z.string().optional(),
  gender: z.string().optional(),
  classId: z.string().optional(),
});

app.post("/", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin","teacher")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input", details: parsed.error.flatten() }, 400);
  const d = parsed.data;
  const id = newId("stu");
  const admissionNo = d.admissionNo?.trim() || null;
  const rest = [d.firstName, d.lastName, d.dateOfBirth || null, d.gender || null, d.classId || null];
  if (admissionNo) {
    await run(c.env.DB, "INSERT INTO students (id, tenant_id, admission_no, first_name, last_name, date_of_birth, gender, class_id) VALUES (?,?,?,?,?,?,?,?)",
      [id, t.tenantId, admissionNo, ...rest]);
  } else {
    // Auto-generate as B<school initial><serial><yy>. The serial follows the highest
    // one in use (not the row count, which repeats numbers after a deletion), and is
    // computed inside the INSERT so concurrent requests cannot pick the same number.
    const prefix = `B${(t.name || "").trim().charAt(0).toUpperCase() || "X"}`;
    const year = String(new Date().getFullYear()).slice(-2);
    await run(c.env.DB, `INSERT INTO students (id, tenant_id, admission_no, first_name, last_name, date_of_birth, gender, class_id)
      SELECT ?, ?, ? || printf('%03d', COALESCE(MAX(CAST(serial AS INTEGER)), 0) + 1) || ?, ?, ?, ?, ?, ?
      FROM (
        SELECT substr(admission_no, 3, length(admission_no) - 4) AS serial FROM students
        WHERE tenant_id = ? AND length(admission_no) > 4 AND upper(substr(admission_no, 1, 2)) = ? AND substr(admission_no, -2) = ?
      ) WHERE serial NOT GLOB '*[^0-9]*'`,
      [id, t.tenantId, prefix, year, ...rest, t.tenantId, prefix, year]);
  }
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "student.created", targetType: "student", targetId: id });
  return c.json({ id }, 201);
});

app.put("/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin","teacher")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = c.req.param("id");
  const existing = await first(c.env.DB, "SELECT id FROM students WHERE tenant_id=? AND id=?", [t.tenantId, id]);
  if (!existing) return c.json({ error: "not found" }, 404);
  const fields: string[] = [];
  const vals: any[] = [];
  if (body?.firstName) { fields.push("first_name=?"); vals.push(body.firstName); }
  if (body?.lastName) { fields.push("last_name=?"); vals.push(body.lastName); }
  if (body?.classId !== undefined) { fields.push("class_id=?"); vals.push(body.classId || null); }
  if (body?.status) { fields.push("status=?"); vals.push(body.status); }
  if (fields.length) {
    vals.push(t.tenantId, id);
    await run(c.env.DB, `UPDATE students SET ${fields.join(",")} WHERE tenant_id=? AND id=?`, vals);
  }
  return c.json({ ok: true });
});

app.delete("/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  await run(c.env.DB, "DELETE FROM students WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "student.deleted", targetType: "student", targetId: c.req.param("id") });
  return c.json({ ok: true });
});

export default app;
