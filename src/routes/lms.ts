import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";
import { can, classScope, inClassScope, studentScopeSql } from "../lib/access";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.use("*", async (c, next) => { const r = requireAuth(c); if (r) return r; const t = requireTenant(c); if (t) return t; await next(); });
const manage = (c: any) => requireRole("owner","admin","teacher")(c);

/**
 * Courses the caller may see: every course for whole-school roles, otherwise
 * courses of their own classes, of their children's classes, courses they teach
 * and courses meant for the whole school (no class).
 */
function visibleCourses(c: any): { sql: string; params: any[] } {
  const access = c.get("access")!;
  const scope = can(access, "lms.read") ? classScope(access, "lms.read") : [];
  if (scope === "all") return { sql: "", params: [] };
  return {
    sql: ` AND (co.class_id IS NULL OR co.teacher_user_id = ? OR co.class_id IN (SELECT value FROM json_each(?))
             OR co.class_id IN (SELECT class_id FROM students WHERE tenant_id = co.tenant_id AND id IN (SELECT value FROM json_each(?))))`,
    params: [access.userId, JSON.stringify(scope), JSON.stringify(access.linkedStudentIds)],
  };
}

/** Whether the caller may change this course and what hangs below it. */
async function mayTeach(c: any, courseId: string | null | undefined): Promise<boolean> {
  const course = await first<any>(c.env.DB, "SELECT class_id, teacher_user_id FROM courses WHERE tenant_id=? AND id=?", [c.get("tenant")!.tenantId, courseId || ""]);
  if (!course) return false;
  const scope = classScope(c.get("access"), "lms.write");
  if (scope === "all") return true;
  return course.class_id ? inClassScope(scope, course.class_id) : course.teacher_user_id === c.get("user")!.id;
}

app.get("/courses", async (c) => {
  const t = c.get("tenant")!;
  const limit = visibleCourses(c);
  const rows = await all(c.env.DB, `SELECT co.* FROM courses co WHERE co.tenant_id=?${limit.sql} ORDER BY co.created_at DESC`, [t.tenantId, ...limit.params]);
  return c.json({ courses: rows });
});
app.post("/courses", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const limited = classScope(c.get("access"), "lms.write") !== "all";
  if (limited && !body?.classId) return c.json({ error: "choose one of your classes" }, 400);
  const id = newId("crs");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO courses (id, tenant_id, title, description, class_id, subject_id, teacher_user_id, is_public) VALUES (?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.title || "Course", body?.description || null, body?.classId || null, body?.subjectId || null, (!limited && body?.teacherUserId) || user.id, body?.isPublic ? 1 : 0]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "course.created", targetType: "course", targetId: id });
  return c.json({ id }, 201);
});
app.patch("/courses/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const user = c.get("user")!;
  if (!(await mayTeach(c, c.req.param("id")))) return c.json({ error: "course not found or not yours" }, 403);
  const updates: string[] = [];
  const params: any[] = [];
  if (typeof body?.title === "string") { updates.push("title=?"); params.push(body.title); }
  if (typeof body?.description === "string") { updates.push("description=?"); params.push(body.description); }
  if (body?.isPublic !== undefined) { updates.push("is_public=?"); params.push(body.isPublic ? 1 : 0); }
  if (updates.length === 0) return c.json({ error: "nothing to update" }, 400);
  params.push(t.tenantId, c.req.param("id"));
  await run(c.env.DB, `UPDATE courses SET ${updates.join(", ")} WHERE tenant_id=? AND id=?`, params);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "course.updated", targetType: "course", targetId: c.req.param("id") });
  return c.json({ ok: true });
});

app.get("/resources", async (c) => {
  const t = c.get("tenant")!;
  const courseId = c.req.query("courseId");
  const limit = visibleCourses(c);
  let sql = `SELECT x.* FROM course_resources x JOIN courses co ON co.id=x.course_id AND co.tenant_id=x.tenant_id WHERE x.tenant_id=?${limit.sql}`;
  const params: any[] = [t.tenantId, ...limit.params];
  if (courseId) { sql += " AND x.course_id=?"; params.push(courseId); }
  const rows = await all(c.env.DB, sql, params);
  return c.json({ resources: rows });
});
app.post("/resources", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  if (!(await mayTeach(c, body?.courseId))) return c.json({ error: "course not found or not yours" }, 403);
  const id = newId("res");
  await run(c.env.DB, "INSERT INTO course_resources (id, tenant_id, course_id, title, resource_type, url, file_key, is_public) VALUES (?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.courseId, body?.title || "Resource", body?.resourceType || "link", body?.url || null, body?.fileKey || null, body?.isPublic ? 1 : 0]);
  return c.json({ id }, 201);
});

app.get("/assignments", async (c) => {
  const t = c.get("tenant")!;
  const courseId = c.req.query("courseId");
  const limit = visibleCourses(c);
  let sql = `SELECT x.* FROM assignments x JOIN courses co ON co.id=x.course_id AND co.tenant_id=x.tenant_id WHERE x.tenant_id=?${limit.sql}`;
  const params: any[] = [t.tenantId, ...limit.params];
  if (courseId) { sql += " AND x.course_id=?"; params.push(courseId); }
  sql += " ORDER BY x.created_at DESC";
  const rows = await all(c.env.DB, sql, params);
  return c.json({ assignments: rows });
});
app.post("/assignments", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  if (!(await mayTeach(c, body?.courseId))) return c.json({ error: "course not found or not yours" }, 403);
  const id = newId("asn");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO assignments (id, tenant_id, course_id, title, description, due_date, max_score, created_by) VALUES (?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.courseId, body?.title || "Assignment", body?.description || null, body?.dueDate || null, body?.maxScore || null, user.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "assignment.created", targetType: "assignment", targetId: id });
  return c.json({ id }, 201);
});

app.get("/submissions", async (c) => {
  const t = c.get("tenant")!;
  const assignmentId = c.req.query("assignmentId");
  const limit = visibleCourses(c);
  const pupils = studentScopeSql(classScope(c.get("access"), "lms.read"), t.tenantId, "s.student_id");
  let sql = `SELECT s.*, st.first_name, st.last_name FROM assignment_submissions s JOIN students st ON st.id=s.student_id
     JOIN assignments a ON a.id=s.assignment_id JOIN courses co ON co.id=a.course_id WHERE s.tenant_id=?${limit.sql}${pupils.sql}`;
  const params: any[] = [t.tenantId, ...limit.params, ...pupils.params];
  if (assignmentId) { sql += " AND s.assignment_id=?"; params.push(assignmentId); }
  const rows = await all(c.env.DB, sql, params);
  return c.json({ submissions: rows });
});
app.post("/submissions", async (c) => {
  const t = c.get("tenant")!;
  const body = await c.req.json().catch(() => null);
  if (!body?.studentId || !body?.assignmentId) return c.json({ error: "assignmentId and studentId required" }, 400);
  // The central check limits the student to the caller's class or own children.
  const limit = visibleCourses(c);
  const assignment = await first(c.env.DB, `SELECT a.id FROM assignments a JOIN courses co ON co.id=a.course_id AND co.tenant_id=a.tenant_id WHERE a.tenant_id=? AND a.id=?${limit.sql}`, [t.tenantId, body.assignmentId, ...limit.params]);
  if (!assignment) return c.json({ error: "assignment not found" }, 404);
  const id = newId("subm");
  await run(c.env.DB, "INSERT INTO assignment_submissions (id, tenant_id, assignment_id, student_id, content, status) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, body?.assignmentId, body?.studentId, body?.content || null, "submitted"]);
  return c.json({ id }, 201);
});
app.put("/submissions/:id/grade", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const user = c.get("user")!;
  const sub = await first<any>(c.env.DB, "SELECT a.course_id FROM assignment_submissions s JOIN assignments a ON a.id=s.assignment_id WHERE s.tenant_id=? AND s.id=?", [t.tenantId, c.req.param("id")]);
  if (!sub) return c.json({ error: "not found" }, 404);
  if (!(await mayTeach(c, sub.course_id))) return c.json({ error: "forbidden" }, 403);
  await run(c.env.DB, "UPDATE assignment_submissions SET score=?, feedback=?, status='graded', graded_by=? WHERE tenant_id=? AND id=?",
    [body?.score ?? null, body?.feedback || null, user.id, t.tenantId, c.req.param("id")]);
  return c.json({ ok: true });
});

export default app;