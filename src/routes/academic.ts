import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { z } from "zod";
import { requireAuth, requireTenant, requireRole, requirePermission } from "../middleware/auth";
import { classScope, inClassScope, scopeSql, studentScopeSql } from "../lib/access";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
const readScope = (c: any) => classScope(c.get("access"), "academics.read");
const planScope = (c: any) => classScope(c.get("access"), "lessons.write");

/** Loads a lesson plan or scheme the caller may change, or the refusal to send. */
async function editable(c: any, table: "lesson_plans" | "schemes_of_work", id: string) {
  const row = await first<any>(c.env.DB, `SELECT * FROM ${table} WHERE tenant_id=? AND id=?`, [c.get("tenant")!.tenantId, id]);
  if (!row) return { refused: c.json({ error: "not found" }, 404) };
  if (!inClassScope(planScope(c), row.class_id)) return { refused: c.json({ error: "forbidden" }, 403) };
  return { row };
}

app.use("*", async (c, next) => {
  const r = requireAuth(c); if (r) return r;
  const t = requireTenant(c); if (t) return t;
  await next();
});

// ---------- Teacher allocation (class_subjects) ----------
app.get("/allocations", async (c) => {
  const t = c.get("tenant")!;
  const limit = scopeSql(readScope(c), "cs.class_id");
  const rows = await all(c.env.DB, "SELECT cs.*, c.name as class_name, s.name as subject_name, u.email as teacher_email FROM class_subjects cs JOIN classes c ON c.id=cs.class_id LEFT JOIN subjects s ON s.id=cs.subject_id LEFT JOIN platform_users u ON u.id=cs.teacher_user_id WHERE cs.tenant_id=?" + limit.sql + " ORDER BY c.name, s.name", [t.tenantId, ...limit.params]);
  return c.json({ allocations: rows });
});
app.post("/allocations", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("academics.classes.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  if (!body?.classId || !body?.subjectId) return c.json({ error: "Choose a class and a subject." }, 400);
  if (await first(c.env.DB, "SELECT id FROM class_subjects WHERE tenant_id=? AND class_id=? AND subject_id=?", [t.tenantId, body.classId, body.subjectId])) {
    return c.json({ error: "This class already has this subject. Change its teacher under Parents & Access, Members." }, 409);
  }
  const id = newId("cs");
  await run(c.env.DB, "INSERT INTO class_subjects (id, tenant_id, class_id, subject_id, teacher_user_id) VALUES (?,?,?,?,?)",
    [id, t.tenantId, body?.classId, body?.subjectId || null, body?.teacherUserId || null]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "teacher.allocated", targetType: "class_subject", targetId: id, metadata: { classId: body.classId, subjectId: body.subjectId || null, teacherUserId: body.teacherUserId || null } });
  return c.json({ id }, 201);
});
app.delete("/allocations/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("academics.classes.write")(c); if (r) return r;
  await run(c.env.DB, "DELETE FROM class_subjects WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: c.get("user")!.id, action: "teacher.allocation_removed", targetType: "class_subject", targetId: c.req.param("id") });
  return c.json({ ok: true });
});

// ---------- Timetables ----------
app.get("/timetable", async (c) => {
  const t = c.get("tenant")!;
  const classId = c.req.query("classId");
  let sql = "SELECT tt.*, s.name as subject_name, c.name as class_name FROM timetables tt LEFT JOIN subjects s ON s.id=tt.subject_id LEFT JOIN classes c ON c.id=tt.class_id WHERE tt.tenant_id=?";
  const params: any[] = [t.tenantId];
  if (classId) { sql += " AND tt.class_id=?"; params.push(classId); }
  const limit = scopeSql(readScope(c), "tt.class_id");
  sql += limit.sql; params.push(...limit.params);
  sql += " ORDER BY tt.day_of_week, tt.period";
  const rows = await all(c.env.DB, sql, params);
  return c.json({ timetable: rows });
});
const ttSchema = z.object({
  classId: z.string(),
  dayOfWeek: z.number().min(0).max(6),
  period: z.number().positive(),
  subjectId: z.string().optional(),
  teacherUserId: z.string().optional(),
  room: z.string().optional(),
  startTime: z.string().optional(),
  endTime: z.string().optional(),
  isBreak: z.boolean().optional(),
  isAssembly: z.boolean().optional(),
  notes: z.string().optional(),
});
app.post("/timetable", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("timetable.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const parsed = ttSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const d = parsed.data;
  const id = newId("tt");
  await run(c.env.DB, "INSERT INTO timetables (id, tenant_id, class_id, day_of_week, period, subject_id, teacher_user_id, room, start_time, end_time, is_break, is_assembly, notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, d.classId, d.dayOfWeek, d.period, d.subjectId || null, d.teacherUserId || null, d.room || null, d.startTime || null, d.endTime || null, d.isBreak ? 1 : 0, d.isAssembly ? 1 : 0, d.notes || null]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "timetable.created", targetType: "timetable", targetId: id });
  return c.json({ id }, 201);
});
app.delete("/timetable/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("timetable.write")(c); if (r) return r;
  await run(c.env.DB, "DELETE FROM timetables WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  return c.json({ ok: true });
});

// ---------- Schemes of work ----------
app.get("/schemes", async (c) => {
  const t = c.get("tenant")!;
  const limit = scopeSql(readScope(c), "s.class_id");
  const rows = await all(c.env.DB, "SELECT s.*, c.name as class_name, sub.name as subject_name FROM schemes_of_work s LEFT JOIN classes c ON c.id=s.class_id LEFT JOIN subjects sub ON sub.id=s.subject_id WHERE s.tenant_id=?" + limit.sql + " ORDER BY s.created_at DESC", [t.tenantId, ...limit.params]);
  return c.json({ schemes: rows });
});
app.post("/schemes", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("lessons.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  if (planScope(c) !== "all" && !body?.classId) return c.json({ error: "choose one of your classes" }, 400);
  const id = newId("sch");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO schemes_of_work (id, tenant_id, class_id, subject_id, term_id, academic_year_id, title, description, created_by) VALUES (?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.classId || null, body?.subjectId || null, body?.termId || null, body?.academicYearId || null, body?.title || "Scheme", body?.description || null, user.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "scheme.created", targetType: "scheme", targetId: id });
  return c.json({ id }, 201);
});
app.delete("/schemes/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("lessons.write")(c); if (r) return r;
  const target = await editable(c, "schemes_of_work", c.req.param("id"));
  if (target.refused) return target.refused;
  await run(c.env.DB, "DELETE FROM schemes_of_work WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  return c.json({ ok: true });
});

// ---------- Lesson plans ----------
app.get("/lessons", async (c) => {
  const t = c.get("tenant")!;
  const schemeId = c.req.query("schemeId");
  let sql = "SELECT lp.*, c.name as class_name, s.name as subject_name FROM lesson_plans lp LEFT JOIN classes c ON c.id=lp.class_id LEFT JOIN subjects s ON s.id=lp.subject_id WHERE lp.tenant_id=?";
  const params: any[] = [t.tenantId];
  if (schemeId) { sql += " AND lp.scheme_id=?"; params.push(schemeId); }
  const limit = scopeSql(readScope(c), "lp.class_id");
  sql += limit.sql; params.push(...limit.params);
  sql += " ORDER BY lp.planned_date, lp.created_at";
  const rows = await all(c.env.DB, sql, params);
  return c.json({ lessons: rows });
});
app.post("/lessons", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("lessons.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  if (planScope(c) !== "all" && !body?.classId) return c.json({ error: "choose one of your classes" }, 400);
  const id = newId("lsn");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO lesson_plans (id, tenant_id, scheme_id, class_id, subject_id, teacher_user_id, title, topic, subtopic, objectives, competencies, resources, activities, planned_date, status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.schemeId || null, body?.classId || null, body?.subjectId || null, (planScope(c) === "all" && body?.teacherUserId) || user.id, body?.title || "Lesson", body?.topic || null, body?.subtopic || null, body?.objectives || null, body?.competencies || null, body?.resources || null, body?.activities || null, body?.plannedDate || null, body?.status || "draft"]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "lesson.created", targetType: "lesson_plan", targetId: id });
  return c.json({ id }, 201);
});
app.put("/lessons/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("lessons.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = c.req.param("id");
  const target = await editable(c, "lesson_plans", id);
  if (target.refused) return target.refused;
  const fields: string[] = []; const vals: any[] = [];
  if (body?.title) { fields.push("title=?"); vals.push(body.title); }
  if (body?.status) { fields.push("status=?"); vals.push(body.status); }
  if (body?.plannedDate !== undefined) { fields.push("planned_date=?"); vals.push(body.plannedDate || null); }
  if (body?.objectives !== undefined) { fields.push("objectives=?"); vals.push(body.objectives); }
  if (body?.activities !== undefined) { fields.push("activities=?"); vals.push(body.activities); }
  if (fields.length) {
    vals.push(new Date().toISOString(), t.tenantId, id);
    await run(c.env.DB, `UPDATE lesson_plans SET ${fields.join(",")}, updated_at=? WHERE tenant_id=? AND id=?`, vals);
  }
  return c.json({ ok: true });
});
app.delete("/lessons/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("lessons.write")(c); if (r) return r;
  const target = await editable(c, "lesson_plans", c.req.param("id"));
  if (target.refused) return target.refused;
  await run(c.env.DB, "DELETE FROM lesson_plans WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  return c.json({ ok: true });
});

// ---------- Lesson completion ----------
app.post("/lessons/:id/complete", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("lessons.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const target = await editable(c, "lesson_plans", c.req.param("id"));
  if (target.refused) return target.refused;
  const id = newId("lcomp");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO lesson_completions (id, tenant_id, lesson_plan_id, completed_date, notes, recorded_by) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, c.req.param("id"), body?.completedDate || new Date().toISOString().slice(0,10), body?.notes || null, user.id]);
  await run(c.env.DB, "UPDATE lesson_plans SET status='completed', updated_at=? WHERE tenant_id=? AND id=?", [new Date().toISOString(), t.tenantId, c.req.param("id")]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "lesson.completed", targetType: "lesson_plan", targetId: c.req.param("id") });
  return c.json({ id }, 201);
});

// ---------- Lesson attendance ----------
app.get("/lesson-attendance", async (c) => {
  const t = c.get("tenant")!;
  const lessonId = c.req.query("lessonId");
  if (!lessonId) return c.json({ error: "lessonId required" }, 400);
  const limit = studentScopeSql(classScope(c.get("access"), "attendance.read"), t.tenantId, "la.student_id");
  const rows = await all(c.env.DB, "SELECT la.*, s.first_name, s.last_name FROM lesson_attendance la JOIN students s ON s.id=la.student_id WHERE la.tenant_id=? AND la.lesson_plan_id=?" + limit.sql + " ORDER BY s.last_name", [t.tenantId, lessonId, ...limit.params]);
  return c.json({ attendance: rows });
});
app.post("/lesson-attendance", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("attendance.mark")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const user = c.get("user")!;
  const records = Array.isArray(body?.records) ? body.records : [];
  if (!body?.lessonId) return c.json({ error: "lessonId required" }, 400);
  const date = body?.date || new Date().toISOString().slice(0,10);
  for (const rec of records) {
    const existing = await first(c.env.DB, "SELECT id FROM lesson_attendance WHERE tenant_id=? AND lesson_plan_id=? AND student_id=? AND date=?", [t.tenantId, body.lessonId, rec.studentId, date]);
    if (existing) {
      await run(c.env.DB, "UPDATE lesson_attendance SET status=?, recorded_by=? WHERE tenant_id=? AND id=?", [rec.status, user.id, t.tenantId, existing.id]);
    } else {
      await run(c.env.DB, "INSERT INTO lesson_attendance (id, tenant_id, lesson_plan_id, student_id, date, status, recorded_by) VALUES (?,?,?,?,?,?,?)",
        [newId("latt"), t.tenantId, body.lessonId, rec.studentId, date, rec.status, user.id]);
    }
  }
  return c.json({ ok: true, count: records.length });
});

export default app;