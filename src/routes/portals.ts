import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first } from "../lib/db";
import { requireAuth, requireTenant } from "../middleware/auth";
import { classScope } from "../lib/access";
import { loadReport, pdfResponse } from "../lib/report-card";
import { ENROLLED, readerDay } from "../lib/teaching";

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
  const links = await all<any>(c.env.DB, "SELECT student_id, relationship FROM guardians WHERE tenant_id = ? AND user_id = ? AND link_status = 'approved'", [t.tenantId, c.get("user")!.id]);
  const teachers = await all<any>(
    c.env.DB,
    `SELECT cs.class_id, su.name AS subject, u.full_name AS teacher FROM class_subjects cs JOIN subjects su ON su.id = cs.subject_id
       LEFT JOIN memberships m ON m.tenant_id = cs.tenant_id AND m.user_id = cs.teacher_user_id AND m.status = 'active' LEFT JOIN platform_users u ON u.id = m.user_id
      WHERE cs.tenant_id = ? AND cs.class_id IN (SELECT value FROM json_each(?)) ORDER BY su.name`,
    [t.tenantId, JSON.stringify(rows.map((r: any) => r.class_id).filter(Boolean))],
  );
  return c.json({
    children: rows.map((r: any) => ({
      ...r,
      relationship: links.find((l) => l.student_id === r.id)?.relationship || null,
      subjects: teachers.filter((x) => x.class_id === r.class_id).map(({ subject, teacher }) => ({ subject, teacher })),
    })),
  });
});

/** The approved child named in the address, or null. Always answer 403 for null. */
function child(c: any): string | null {
  const id = c.req.query("studentId");
  return id && linkedStudents(c).includes(id) ? id : null;
}

// Parent: what matters today, per child
app.get("/parent/overview", async (c) => {
  const t = c.get("tenant")!;
  const day = readerDay(c.req.query("date"));
  const ids = JSON.stringify(linkedStudents(c));
  const [children, balances, homework] = await Promise.all([
    all<any>(
      c.env.DB,
      `SELECT s.id, s.first_name AS firstName, s.last_name AS lastName, cl.name AS className,
              (SELECT status FROM attendance a WHERE a.tenant_id = s.tenant_id AND a.student_id = s.id AND a.date = ?) AS today,
              (SELECT COUNT(*) FROM report_cards rc WHERE rc.tenant_id = s.tenant_id AND rc.student_id = s.id AND rc.status = 'published') AS reports
         FROM students s LEFT JOIN classes cl ON cl.id = s.class_id AND cl.tenant_id = s.tenant_id
        WHERE s.tenant_id = ? AND s.id IN (SELECT value FROM json_each(?)) ORDER BY s.first_name`,
      [day, t.tenantId, ids],
    ),
    invoicesOf(c),
    all<any>(c.env.DB, `${HOMEWORK} AND substr(a.due_date, 1, 10) >= ? ORDER BY a.due_date LIMIT 50`, [t.tenantId, ids, day]),
  ]);
  return c.json({
    day,
    children: children.map((k) => {
      const owed: Record<string, number> = {};
      for (const i of balances) if (i.student_id === k.id && i.balance > 0) owed[i.currency] = (owed[i.currency] || 0) + i.balance;
      return { ...k, owed: Object.entries(owed).map(([currency, amount]) => ({ currency, amount })), homework: homework.filter((h) => h.studentId === k.id).map(({ id, title, subject, dueDate }) => ({ id, title, subject, dueDate })) };
    }),
  });
});

/** Homework of the child's present class, and homework set for the whole school. */
const HOMEWORK = `SELECT a.id, s.id AS studentId, a.title, a.description, a.due_date AS dueDate, a.max_score AS maxScore, su.name AS subject, x.id IS NOT NULL AS handedIn, x.score, x.feedback
   FROM students s JOIN courses co ON co.tenant_id = s.tenant_id AND (co.class_id = s.class_id OR co.class_id IS NULL) JOIN assignments a ON a.course_id = co.id AND a.tenant_id = co.tenant_id
   LEFT JOIN subjects su ON su.id = co.subject_id
   LEFT JOIN assignment_submissions x ON x.id = (SELECT id FROM assignment_submissions WHERE tenant_id = s.tenant_id AND assignment_id = a.id AND student_id = s.id ORDER BY submitted_at DESC, id LIMIT 1)
  WHERE s.tenant_id = ? AND s.id IN (SELECT value FROM json_each(?)) AND ${ENROLLED("s")}`;

app.get("/parent/homework", async (c) => {
  const id = child(c);
  if (!id) return c.json({ error: "forbidden" }, 403);
  const rows = await all<any>(c.env.DB, `${HOMEWORK} ORDER BY COALESCE(a.due_date, a.created_at) DESC LIMIT 100`, [c.get("tenant")!.tenantId, JSON.stringify([id])]);
  return c.json({ homework: rows.map(({ studentId: _child, ...h }) => ({ ...h, handedIn: !!h.handedIn })) });
});

app.get("/parent/timetable", async (c) => {
  const id = child(c);
  if (!id) return c.json({ error: "forbidden" }, 403);
  const lessons = await all<any>(
    c.env.DB,
    `SELECT tt.id, tt.day_of_week AS day, tt.period, tt.start_time AS startTime, tt.end_time AS endTime, tt.room, su.name AS subjectName, tt.is_break AS isBreak, tt.is_assembly AS isAssembly
       FROM timetables tt JOIN students s ON s.class_id = tt.class_id AND s.tenant_id = tt.tenant_id LEFT JOIN subjects su ON su.id = tt.subject_id
      WHERE tt.tenant_id = ? AND s.id = ? AND ${ENROLLED("s")} ORDER BY tt.day_of_week, tt.period`,
    [c.get("tenant")!.tenantId, id],
  );
  return c.json({ lessons });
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
  return c.json({ invoices: await invoicesOf(c) });
});

/** Invoices with what was paid on them. A cancelled or paid invoice has nothing left to pay. */
async function invoicesOf(c: any): Promise<any[]> {
  const rows = await all<any>(
    c.env.DB,
    `SELECT i.id, i.student_id, i.reference, i.amount, i.currency, i.status, i.issued_at, i.due_date, s.first_name, s.last_name,
            COALESCE((SELECT SUM(p.amount) FROM payment_intents p WHERE p.tenant_id = i.tenant_id AND p.invoice_id = i.id AND p.status = 'successful'), 0) AS paid
       FROM invoices i JOIN students s ON s.id = i.student_id AND s.tenant_id = i.tenant_id
      WHERE i.tenant_id = ? AND i.student_id IN (SELECT value FROM json_each(?)) ORDER BY i.issued_at DESC`,
    [c.get("tenant")!.tenantId, JSON.stringify(linkedStudents(c))],
  );
  return rows.map((i) => ({ ...i, balance: ["paid", "cancelled"].includes(i.status) ? 0 : Math.max(0, Math.round((i.amount - i.paid) * 100) / 100) }));
}

app.get("/parent/receipts", async (c) => {
  const rows = await all<any>(
    c.env.DB,
    `SELECT r.id, r.receipt_no AS receiptNo, r.amount, r.currency, r.issued_at AS issuedAt, p.channel, p.reversal_of IS NOT NULL AS isReversal, EXISTS (SELECT 1 FROM payment_intents x WHERE x.reversal_of = p.id) AS isReversed, i.reference, s.first_name AS firstName, s.last_name AS lastName
       FROM receipts r JOIN payment_intents p ON p.id = r.payment_intent_id AND p.tenant_id = r.tenant_id JOIN invoices i ON i.id = p.invoice_id AND i.tenant_id = r.tenant_id
       JOIN students s ON s.id = i.student_id AND s.tenant_id = i.tenant_id
      WHERE r.tenant_id = ? AND i.student_id IN (SELECT value FROM json_each(?)) ORDER BY r.issued_at DESC`,
    [c.get("tenant")!.tenantId, JSON.stringify(linkedStudents(c))],
  );
  return c.json({ receipts: rows.map((r) => ({ ...r, isReversal: !!r.isReversal, isReversed: !!r.isReversed })) });
});

/** A published report card of a linked student. Anything else does not exist for the family. */
async function familyReport(c: any) {
  const report = await loadReport(c.env.DB, c.get("tenant")!.tenantId, c.req.param("id"), true);
  return report && linkedStudents(c).includes(report.reportCard.student_id) ? report : null;
}
app.get("/reports/:id", async (c) => {
  const report = await familyReport(c);
  return report ? c.json(report) : c.json({ error: "not found" }, 404);
});
app.get("/reports/:id/pdf", async (c) => {
  const report = await familyReport(c);
  return report ? pdfResponse(report) : c.json({ error: "not found" }, 404);
});

// Anybody: own details in this school
app.get("/profile", async (c) => {
  const access = c.get("access")!;
  const [person, member, classes, children] = await Promise.all([
    first<any>(c.env.DB, "SELECT full_name AS name, email, mfa_enabled AS twoStep FROM platform_users WHERE id = ?", [access.userId]),
    first<any>(c.env.DB, "SELECT role, created_at AS since FROM memberships WHERE tenant_id = ? AND user_id = ?", [access.tenantId, access.userId]),
    all<any>(
      c.env.DB,
      `SELECT cl.id, cl.name, (SELECT group_concat(su.name, ', ') FROM class_subjects cs JOIN subjects su ON su.id = cs.subject_id WHERE cs.tenant_id = cl.tenant_id AND cs.class_id = cl.id AND cs.teacher_user_id = ?) AS subjects
         FROM classes cl WHERE cl.tenant_id = ? AND cl.id IN (SELECT value FROM json_each(?)) ORDER BY cl.name`,
      [access.userId, access.tenantId, JSON.stringify(access.membershipRole === "teacher" ? [classScope(access, "students.read")].flat().filter((x) => x !== "all") : [])],
    ),
    all<any>(
      c.env.DB,
      `SELECT DISTINCT s.id, s.first_name AS firstName, s.last_name AS lastName, g.relationship FROM guardians g JOIN students s ON s.id = g.student_id AND s.tenant_id = g.tenant_id
        WHERE g.tenant_id = ? AND g.user_id = ? AND g.link_status = 'approved' ORDER BY s.first_name`,
      [access.tenantId, access.userId],
    ),
  ]);
  return c.json({ person: { ...person, twoStep: !!person?.twoStep }, role: member?.role, since: member?.since, school: c.get("tenant")!.name, classes, children });
});

const REPORTS = `SELECT rc.id, rc.student_id, rc.term_id, rc.status, rc.generated_at, s.first_name, s.last_name, te.name AS term_name, cl.name AS class_name
  FROM report_cards rc JOIN students s ON s.id = rc.student_id LEFT JOIN terms te ON te.id = rc.term_id LEFT JOIN classes cl ON cl.id = COALESCE(rc.class_id, s.class_id)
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
