import { Hono } from "hono";
import { z } from "zod";
import type { Env, AppVariables } from "../types";
import { all, first, newId, now, run } from "../lib/db";
import { audit } from "../lib/audit";
import { classScope } from "../lib/access";
import { ENROLLED, MY_LESSON, isDay, readerDay, taughtClasses, teachesSubject, weekday } from "../lib/teaching";

/**
 * What a teacher works with, limited to the classes the school assigned.
 * Registers and marks are saved through /attendance and /grading, which apply
 * the same limits.
 */
const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.use("*", async (c, next) => { c.header("Cache-Control", "private, no-store"); await next(); });

app.get("/overview", async (c) => {
  const access = c.get("access")!;
  const day = readerDay(c.req.query("date"));
  const classes = JSON.stringify(await taughtClasses(c.env, access));
  const t = access.tenantId, me = access.userId;
  const [registers, lessons, toMark, homework] = await Promise.all([
    all<any>(
      c.env.DB,
      `SELECT cl.id, cl.name, (SELECT COUNT(*) FROM students s WHERE s.tenant_id = cl.tenant_id AND s.class_id = cl.id AND ${ENROLLED("s")}) AS learners,
              (SELECT COUNT(*) FROM attendance a JOIN students s ON s.id = a.student_id WHERE a.tenant_id = cl.tenant_id AND s.class_id = cl.id AND a.date = ? AND ${ENROLLED("s")}) AS marked
         FROM classes cl WHERE cl.tenant_id = ? AND cl.id IN (SELECT value FROM json_each(?)) ORDER BY cl.name`,
      [day, t, classes],
    ),
    all<any>(
      c.env.DB,
      `SELECT tt.id, tt.period, tt.start_time AS startTime, tt.end_time AS endTime, tt.room, cl.name AS className, su.name AS subjectName
         FROM timetables tt JOIN classes cl ON cl.id = tt.class_id LEFT JOIN subjects su ON su.id = tt.subject_id
        WHERE tt.tenant_id = ? AND tt.day_of_week = ? AND ${MY_LESSON} ORDER BY tt.period`,
      [t, weekday(day), me, me],
    ),
    all<any>(
      c.env.DB,
      `SELECT a.id, a.title, cl.name AS className, su.name AS subjectName FROM assessments a JOIN classes cl ON cl.id = a.class_id LEFT JOIN subjects su ON su.id = a.subject_id
        WHERE a.tenant_id = ? AND a.status IN ('draft','open') AND a.class_id IN (SELECT value FROM json_each(?))
          AND (a.teacher_user_id = ? OR EXISTS (SELECT 1 FROM class_subjects cs WHERE cs.tenant_id = a.tenant_id AND cs.class_id = a.class_id AND cs.subject_id = a.subject_id AND cs.teacher_user_id = ?))
        ORDER BY a.created_at DESC LIMIT 5`,
      [t, classes, me, me],
    ),
    all<any>(
      c.env.DB,
      `SELECT a.id, a.title, a.due_date AS dueDate, cl.name AS className FROM assignments a JOIN courses co ON co.id = a.course_id AND co.tenant_id = a.tenant_id LEFT JOIN classes cl ON cl.id = co.class_id
        WHERE a.tenant_id = ? AND substr(a.due_date, 1, 10) >= ? AND ${MINE} ORDER BY a.due_date LIMIT 5`,
      [t, day, me, me, me],
    ),
  ]);
  return c.json({ day, registers, lessons, toMark, homework });
});

app.get("/classes", async (c) => {
  const access = c.get("access")!;
  const classes = JSON.stringify(await taughtClasses(c.env, access));
  const [rows, subjects] = await Promise.all([
    all<any>(
      c.env.DB,
      `SELECT cl.id, cl.name, cl.level, (SELECT COUNT(*) FROM students s WHERE s.tenant_id = cl.tenant_id AND s.class_id = cl.id AND ${ENROLLED("s")}) AS learners
         FROM classes cl WHERE cl.tenant_id = ? AND cl.id IN (SELECT value FROM json_each(?)) ORDER BY cl.name`,
      [access.tenantId, classes],
    ),
    all<any>(
      c.env.DB,
      `SELECT cs.class_id, su.id, su.name FROM class_subjects cs JOIN subjects su ON su.id = cs.subject_id
        WHERE cs.tenant_id = ? AND cs.teacher_user_id = ? ORDER BY su.name`,
      [access.tenantId, access.userId],
    ),
  ]);
  return c.json({ classes: rows.map((r) => ({ ...r, subjects: subjects.filter((s) => s.class_id === r.id).map(({ id, name }) => ({ id, name })) })) });
});

app.get("/students", async (c) => {
  const access = c.get("access")!;
  const classes = JSON.stringify(await taughtClasses(c.env, access));
  const q = (c.req.query("q") || "").trim().slice(0, 80).replace(/[\\%_]/g, "\\$&");
  const like = `%${q}%`;
  const rows = await all<any>(
    c.env.DB,
    `SELECT s.id, s.admission_no AS admissionNo, s.first_name AS firstName, s.last_name AS lastName, s.gender, s.class_id AS classId, cl.name AS className
       FROM students s JOIN classes cl ON cl.id = s.class_id
      WHERE s.tenant_id = ? AND s.class_id IN (SELECT value FROM json_each(?)) AND (? = '' OR s.class_id = ?) AND ${ENROLLED("s")}
        AND (s.first_name || ' ' || s.last_name LIKE ? ESCAPE '\\' OR COALESCE(s.admission_no, '') LIKE ? ESCAPE '\\')
      ORDER BY cl.name, s.last_name, s.first_name LIMIT 1000`,
    [access.tenantId, classes, c.req.query("classId") || "", c.req.query("classId") || "", like, like],
  );
  return c.json({ students: rows });
});

app.get("/timetable", async (c) => {
  const access = c.get("access")!;
  const rows = await all<any>(
    c.env.DB,
    `SELECT tt.id, tt.day_of_week AS day, tt.period, tt.start_time AS startTime, tt.end_time AS endTime, tt.room, cl.name AS className, su.name AS subjectName
       FROM timetables tt JOIN classes cl ON cl.id = tt.class_id LEFT JOIN subjects su ON su.id = tt.subject_id
      WHERE tt.tenant_id = ? AND ${MY_LESSON} ORDER BY tt.day_of_week, tt.period`,
    [access.tenantId, access.userId, access.userId],
  );
  return c.json({ lessons: rows });
});

// ---------- Homework ----------
/** Homework this person set, or for a course or subject they teach. Binds the user three times. */
const MINE = `(a.created_by = ? OR co.teacher_user_id = ? OR EXISTS (
  SELECT 1 FROM class_subjects cs WHERE cs.tenant_id = co.tenant_id AND cs.class_id = co.class_id AND cs.subject_id = co.subject_id AND cs.teacher_user_id = ?))`;

/** Homework the caller may change: their own, and still for a class they are assigned to. */
async function own(c: any, id: string): Promise<any | null> {
  const access = c.get("access")!;
  const classes = await taughtClasses(c.env, access);
  const row = await first<any>(
    c.env.DB,
    `SELECT a.id, a.title, a.description, a.due_date AS dueDate, a.max_score AS maxScore, co.class_id AS classId, cl.name AS className, su.name AS subjectName
       FROM assignments a JOIN courses co ON co.id = a.course_id AND co.tenant_id = a.tenant_id LEFT JOIN classes cl ON cl.id = co.class_id LEFT JOIN subjects su ON su.id = co.subject_id
      WHERE a.tenant_id = ? AND a.id = ? AND ${MINE}`,
    [access.tenantId, id, access.userId, access.userId, access.userId],
  );
  return row && row.classId && classes.includes(row.classId) ? row : null;
}
const notFound = (c: any) => c.json({ error: "This homework was not found among yours." }, 404);

app.get("/assignments", async (c) => {
  const access = c.get("access")!;
  const classes = JSON.stringify(await taughtClasses(c.env, access));
  const rows = await all<any>(
    c.env.DB,
    `SELECT a.id, a.title, a.due_date AS dueDate, a.max_score AS maxScore, cl.name AS className, su.name AS subjectName,
            (SELECT COUNT(DISTINCT x.student_id) FROM assignment_submissions x WHERE x.assignment_id = a.id) AS handedIn,
            (SELECT COUNT(*) FROM students s WHERE s.tenant_id = a.tenant_id AND s.class_id = co.class_id AND ${ENROLLED("s")}) AS learners
       FROM assignments a JOIN courses co ON co.id = a.course_id AND co.tenant_id = a.tenant_id JOIN classes cl ON cl.id = co.class_id LEFT JOIN subjects su ON su.id = co.subject_id
      WHERE a.tenant_id = ? AND co.class_id IN (SELECT value FROM json_each(?)) AND ${MINE} ORDER BY COALESCE(a.due_date, a.created_at) DESC LIMIT 200`,
    [access.tenantId, classes, access.userId, access.userId, access.userId],
  );
  return c.json({ assignments: rows });
});

const text = z.object({
  title: z.string().trim().min(1, "Write a title.").max(200),
  description: z.string().trim().max(4000).optional(),
  dueDate: z.string().refine(isDay, "Choose the day it is due."),
  maxScore: z.number().positive().max(1000).nullish(),
});
const created = text.extend({ classId: z.string().min(1), subjectId: z.string().min(1) });
const problem = (c: any, error: z.ZodError) => c.json({ error: error.issues[0]?.message || "Check the form.", code: "invalid_input" }, 400);

app.post("/assignments", async (c) => {
  const access = c.get("access")!;
  const parsed = created.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return problem(c, parsed.error);
  const d = parsed.data;
  // Class and subject are confirmed to be of this school by the central check.
  if (classScope(access, "lms.write") !== "all" && !(await teachesSubject(c.env, access, d.classId, d.subjectId))) {
    return c.json({ error: "You are not assigned to this class and subject.", code: "not_assigned" }, 403);
  }
  // Homework hangs below a course. Each class and subject gets one the first time.
  const find = () => first<any>(c.env.DB, "SELECT id FROM courses WHERE tenant_id = ? AND class_id = ? AND subject_id = ? ORDER BY (teacher_user_id IS ?) DESC, created_at LIMIT 1", [access.tenantId, d.classId, d.subjectId, access.userId]);
  let course = await find();
  if (!course) {
    await run(
      c.env.DB,
      `INSERT INTO courses (id, tenant_id, title, class_id, subject_id, teacher_user_id, is_public)
       SELECT ?, ?, su.name || ' ' || cl.name, cl.id, su.id, ?, 0 FROM classes cl, subjects su WHERE cl.id = ? AND su.id = ?`,
      [newId("crs"), access.tenantId, access.userId, d.classId, d.subjectId],
    );
    course = await find();
  }
  const id = newId("asn");
  await run(c.env.DB, "INSERT INTO assignments (id, tenant_id, course_id, title, description, due_date, max_score, created_by) VALUES (?,?,?,?,?,?,?,?)",
    [id, access.tenantId, course.id, d.title, d.description || null, d.dueDate, d.maxScore ?? null, access.userId]);
  await audit(c.env, { tenantId: access.tenantId, actorUserId: access.userId, action: "assignment.created", targetType: "assignment", targetId: id, metadata: { classId: d.classId, subjectId: d.subjectId } });
  return c.json({ id }, 201);
});

app.get("/assignments/:id", async (c) => {
  const row = await own(c, c.req.param("id"));
  if (!row) return notFound(c);
  const t = c.get("access")!.tenantId;
  const learners = await all<any>(
    c.env.DB,
    `SELECT s.id, s.first_name AS firstName, s.last_name AS lastName, x.id IS NOT NULL AS handedIn, x.content, x.score, x.feedback
       FROM students s LEFT JOIN assignment_submissions x ON x.id = (SELECT id FROM assignment_submissions WHERE tenant_id = s.tenant_id AND assignment_id = ? AND student_id = s.id ORDER BY submitted_at DESC, id LIMIT 1)
      WHERE s.tenant_id = ? AND s.class_id = ? AND ${ENROLLED("s")} ORDER BY s.last_name, s.first_name`,
    [row.id, t, row.classId],
  );
  return c.json({ assignment: row, learners: learners.map((l) => ({ ...l, handedIn: !!l.handedIn })) });
});

app.put("/assignments/:id", async (c) => {
  const row = await own(c, c.req.param("id"));
  if (!row) return notFound(c);
  const parsed = text.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return problem(c, parsed.error);
  const d = parsed.data;
  const access = c.get("access")!;
  const best = await first<any>(c.env.DB, "SELECT MAX(score) AS s FROM assignment_submissions WHERE tenant_id = ? AND assignment_id = ?", [access.tenantId, row.id]);
  if (d.maxScore && best?.s > d.maxScore) return c.json({ error: `A learner already has ${best.s} marks. The highest mark cannot be lower.`, code: "max_too_low" }, 409);
  await run(c.env.DB, "UPDATE assignments SET title = ?, description = ?, due_date = ?, max_score = ? WHERE tenant_id = ? AND id = ?", [d.title, d.description || null, d.dueDate, d.maxScore ?? null, access.tenantId, row.id]);
  await audit(c.env, { tenantId: access.tenantId, actorUserId: access.userId, action: "assignment.changed", targetType: "assignment", targetId: row.id });
  return c.json({ ok: true });
});

app.delete("/assignments/:id", async (c) => {
  const row = await own(c, c.req.param("id"));
  if (!row) return notFound(c);
  const access = c.get("access")!;
  const res = await run(c.env.DB, "DELETE FROM assignments WHERE tenant_id = ? AND id = ? AND NOT EXISTS (SELECT 1 FROM assignment_submissions x WHERE x.assignment_id = assignments.id)", [access.tenantId, row.id]);
  if (!res.meta?.changes) return c.json({ error: "Work was already handed in, so this homework stays.", code: "has_work" }, 409);
  await audit(c.env, { tenantId: access.tenantId, actorUserId: access.userId, action: "assignment.deleted", targetType: "assignment", targetId: row.id });
  return c.json({ ok: true });
});

const marks = z.object({
  records: z.array(z.object({
    studentId: z.string(), handedIn: z.boolean(), score: z.number().min(0).nullish(), feedback: z.string().trim().max(1000).nullish(),
  })).min(1).max(500),
});

/** Records who handed work in, with an optional mark and comment. */
app.post("/assignments/:id/marks", async (c) => {
  const row = await own(c, c.req.param("id"));
  if (!row) return notFound(c);
  const parsed = marks.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return problem(c, parsed.error);
  const access = c.get("access")!, t = access.tenantId;
  const records = parsed.data.records;
  if (row.maxScore && records.some((r) => (r.score ?? 0) > row.maxScore)) return c.json({ error: `The highest mark is ${row.maxScore}.`, code: "invalid_input" }, 400);
  const ids = JSON.stringify(records.map((r) => r.studentId));
  const inClass = new Set((await all<any>(c.env.DB, "SELECT id FROM students WHERE tenant_id = ? AND class_id = ? AND id IN (SELECT value FROM json_each(?))", [t, row.classId, ids])).map((s) => s.id));
  if (records.some((r) => !inClass.has(r.studentId))) return c.json({ error: "A learner is not in this class.", code: "invalid_input" }, 400);
  const latest = "(SELECT id FROM assignment_submissions WHERE tenant_id = ? AND assignment_id = ? AND student_id = ? ORDER BY submitted_at DESC, id LIMIT 1)";
  const writes: D1PreparedStatement[] = [];
  for (const r of records) {
    if (r.handedIn) {
      const graded = r.score != null || !!r.feedback;
      writes.push(
        c.env.DB.prepare(`INSERT INTO assignment_submissions (id, tenant_id, assignment_id, student_id, submitted_at, status)
          SELECT ?, ?, ?, ?, ?, 'submitted' WHERE NOT EXISTS (SELECT 1 FROM assignment_submissions WHERE tenant_id = ? AND assignment_id = ? AND student_id = ?)`)
          .bind(newId("subm"), t, row.id, r.studentId, now(), t, row.id, r.studentId),
        c.env.DB.prepare(`UPDATE assignment_submissions SET score = ?, feedback = ?, status = ?, graded_by = ? WHERE id = ${latest}`)
          .bind(r.score ?? null, r.feedback || null, graded ? "graded" : "submitted", graded ? access.userId : null, t, row.id, r.studentId),
      );
    } else {
      // Only a tick can be taken back. Work a family sent in stays.
      writes.push(c.env.DB.prepare("DELETE FROM assignment_submissions WHERE tenant_id = ? AND assignment_id = ? AND student_id = ? AND content IS NULL").bind(t, row.id, r.studentId));
    }
  }
  await c.env.DB.batch(writes);
  await audit(c.env, { tenantId: t, actorUserId: access.userId, action: "assignment.marked", targetType: "assignment", targetId: row.id, metadata: { count: records.length } });
  return c.json({ ok: true });
});

export default app;
