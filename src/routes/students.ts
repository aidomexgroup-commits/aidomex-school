import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { z } from "zod";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";
import { classScope, inClassScope, scopeSql } from "../lib/access";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
const WRITE = ["students.write", "students.class.write"];

app.use("*", async (c, next) => {
  const r = requireAuth(c); if (r) return r;
  const t = requireTenant(c); if (t) return t;
  await next();
});

app.get("/", async (c) => {
  const t = c.get("tenant")!;
  const q = c.req.query("q");
  const classId = c.req.query("classId");
  let sql = "SELECT s.*, c.name AS class_name FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.tenant_id = ?";
  const params: any[] = [t.tenantId];
  // Teachers and other scoped roles only see learners in their assigned classes.
  const limit = scopeSql(classScope(c.get("access"), "students.read"), "s.class_id");
  sql += limit.sql; params.push(...limit.params);
  if (classId) { sql += " AND s.class_id = ?"; params.push(classId); }
  if (q) { sql += " AND (s.first_name LIKE ? OR s.last_name LIKE ? OR s.admission_no LIKE ?)"; const like = `%${q}%`; params.push(like, like, like); }
  const total = await first<any>(c.env.DB, sql.replace("s.*, c.name AS class_name", "COUNT(*) AS n"), params);
  sql += " ORDER BY s.last_name, s.first_name LIMIT 200";
  const rows = await all(c.env.DB, sql, params);
  return c.json({ students: rows, total: total?.n || 0 });
});

app.get("/:id", async (c) => {
  const t = c.get("tenant")!;
  const row = await first<any>(c.env.DB, "SELECT * FROM students WHERE tenant_id = ? AND id = ?", [t.tenantId, c.req.param("id")]);
  if (!row) return c.json({ error: "not found" }, 404);
  if (!inClassScope(classScope(c.get("access"), "students.read"), row.class_id)) return c.json({ error: "forbidden" }, 403);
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
  if (classScope(c.get("access"), ...WRITE) !== "all" && !d.classId) {
    return c.json({ error: "choose one of your classes for this learner" }, 400);
  }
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
  const existing = await first<any>(c.env.DB, "SELECT id, class_id FROM students WHERE tenant_id=? AND id=?", [t.tenantId, id]);
  if (!existing) return c.json({ error: "not found" }, 404);
  const scope = classScope(c.get("access"), ...WRITE);
  if (!inClassScope(scope, existing.class_id)) return c.json({ error: "forbidden" }, 403);
  // Leaving a class or changing enrolment status is the school's decision.
  if (scope !== "all" && (body?.status || (body?.classId !== undefined && !body.classId))) {
    return c.json({ error: "only an administrator can change enrolment" }, 403);
  }
  const fields: string[] = [];
  const vals: any[] = [];
  if (body?.firstName) { fields.push("first_name=?"); vals.push(body.firstName); }
  if (body?.lastName) { fields.push("last_name=?"); vals.push(body.lastName); }
  if (body?.classId !== undefined) { fields.push("class_id=?"); vals.push(body.classId || null); }
  if (body?.status) { fields.push("status=?"); vals.push(body.status); }
  if (fields.length) {
    vals.push(t.tenantId, id);
    await run(c.env.DB, `UPDATE students SET ${fields.join(",")} WHERE tenant_id=? AND id=?`, vals);
    await audit(c.env, { tenantId: t.tenantId, actorUserId: c.get("user")!.id, action: "student.updated", targetType: "student", targetId: id, metadata: { fields: fields.map((x) => x.replace("=?", "")) } });
  }
  return c.json({ ok: true });
});

app.delete("/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  // Deleting a learner deletes the invoices too, and with them the record of money received.
  const paid = await first(c.env.DB, "SELECT 1 AS x FROM invoices i JOIN payment_intents p ON p.invoice_id = i.id JOIN receipts r ON r.payment_intent_id = p.id WHERE i.tenant_id = ? AND i.student_id = ? LIMIT 1", [t.tenantId, c.req.param("id")]);
  if (paid) return c.json({ error: "This learner has receipts, which must be kept. Change the status to inactive instead.", code: "has_receipts" }, 409);
  await run(c.env.DB, "DELETE FROM students WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "student.deleted", targetType: "student", targetId: c.req.param("id") });
  return c.json({ ok: true });
});

export default app;
