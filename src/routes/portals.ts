import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first } from "../lib/db";
import { requireAuth, requireTenant } from "../middleware/auth";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use("*", async (c, next) => {
  const r = requireAuth(c); if (r) return r;
  const t = requireTenant(c); if (t) return t;
  await next();
});

/**
 * Only links the school has approved count, and only through the account they
 * were approved for. A matching email address opens nothing.
 */
function linkedStudents(c: any): string[] {
  return c.get("access")!.linkedStudentIds;
}

// Parent: approved children
app.get("/parent/children", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(
    c.env.DB,
    `SELECT s.id, s.admission_no, s.first_name, s.last_name, s.date_of_birth, s.gender, s.class_id, s.status, cl.name AS class_name
       FROM students s LEFT JOIN classes cl ON cl.id = s.class_id AND cl.tenant_id = s.tenant_id
      WHERE s.tenant_id = ? AND s.id IN (SELECT value FROM json_each(?)) ORDER BY s.first_name`,
    [t.tenantId, JSON.stringify(linkedStudents(c))],
  );
  return c.json({ children: rows });
});

// Parent or student: attendance of a linked student, whatever other role they hold
app.get("/students/:id/attendance", async (c) => {
  const t = c.get("tenant")!;
  const studentId = c.req.param("id");
  if (!linkedStudents(c).includes(studentId)) return c.json({ error: "forbidden" }, 403);
  const rows = await all(c.env.DB, "SELECT id, student_id, class_id, date, status FROM attendance WHERE tenant_id=? AND student_id=? ORDER BY date DESC LIMIT 100", [t.tenantId, studentId]);
  return c.json({ attendance: rows });
});

// Student: own profile
app.get("/student/me", async (c) => {
  const t = c.get("tenant")!;
  const id = linkedStudents(c)[0];
  const row = id
    ? await first(
        c.env.DB,
        `SELECT s.id, s.admission_no, s.first_name, s.last_name, s.date_of_birth, s.gender, s.class_id, s.status, cl.name AS class_name
           FROM students s LEFT JOIN classes cl ON cl.id = s.class_id AND cl.tenant_id = s.tenant_id
          WHERE s.tenant_id = ? AND s.id = ?`,
        [t.tenantId, id],
      )
    : null;
  return c.json({ student: row });
});

// Parent: invoices for approved children
app.get("/parent/invoices", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(
    c.env.DB,
    "SELECT * FROM invoices WHERE tenant_id = ? AND student_id IN (SELECT value FROM json_each(?)) ORDER BY issued_at DESC",
    [t.tenantId, JSON.stringify(linkedStudents(c))],
  );
  return c.json({ invoices: rows });
});

const REPORTS = `SELECT rc.*, s.first_name, s.last_name FROM report_cards rc JOIN students s ON s.id = rc.student_id
  WHERE rc.tenant_id = ? AND rc.student_id = ? AND rc.status = 'published' ORDER BY rc.generated_at DESC`;

// Parent: published report cards of an approved child
app.get("/parent/reports", async (c) => {
  const t = c.get("tenant")!;
  const studentId = c.req.query("studentId");
  if (!studentId) return c.json({ error: "studentId required" }, 400);
  if (!linkedStudents(c).includes(studentId)) return c.json({ error: "forbidden" }, 403);
  return c.json({ reports: await all(c.env.DB, REPORTS, [t.tenantId, studentId]) });
});

// Student: own published report cards
app.get("/student/reports", async (c) => {
  const t = c.get("tenant")!;
  const id = linkedStudents(c)[0];
  return c.json({ reports: id ? await all(c.env.DB, REPORTS, [t.tenantId, id]) : [] });
});

export default app;
