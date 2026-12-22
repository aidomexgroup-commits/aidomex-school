import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.use("*", async (c, next) => { const r = requireAuth(c); if (r) return r; const t = requireTenant(c); if (t) return t; await next(); });
const manage = (c: any) => requireRole("owner","admin","teacher")(c);

app.get("/courses", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM courses WHERE tenant_id=? ORDER BY created_at DESC", [t.tenantId]);
  return c.json({ courses: rows });
});
app.post("/courses", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("crs");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO courses (id, tenant_id, title, description, class_id, subject_id, teacher_user_id, is_public) VALUES (?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.title || "Course", body?.description || null, body?.classId || null, body?.subjectId || null, body?.teacherUserId || user.id, body?.isPublic ? 1 : 0]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "course.created", targetType: "course", targetId: id });
  return c.json({ id }, 201);
});
app.patch("/courses/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const user = c.get("user")!;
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
  let sql = "SELECT * FROM course_resources WHERE tenant_id=?";
  const params: any[] = [t.tenantId];
  if (courseId) { sql += " AND course_id=?"; params.push(courseId); }
  const rows = await all(c.env.DB, sql, params);
  return c.json({ resources: rows });
});
app.post("/resources", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("res");
  await run(c.env.DB, "INSERT INTO course_resources (id, tenant_id, course_id, title, resource_type, url, file_key, is_public) VALUES (?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.courseId, body?.title || "Resource", body?.resourceType || "link", body?.url || null, body?.fileKey || null, body?.isPublic ? 1 : 0]);
  return c.json({ id }, 201);
});

app.get("/assignments", async (c) => {
  const t = c.get("tenant")!;
  const courseId = c.req.query("courseId");
  let sql = "SELECT * FROM assignments WHERE tenant_id=?";
  const params: any[] = [t.tenantId];
  if (courseId) { sql += " AND course_id=?"; params.push(courseId); }
  sql += " ORDER BY created_at DESC";
  const rows = await all(c.env.DB, sql, params);
  return c.json({ assignments: rows });
});
app.post("/assignments", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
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
  let sql = "SELECT s.*, st.first_name, st.last_name FROM assignment_submissions s JOIN students st ON st.id=s.student_id WHERE s.tenant_id=?";
  const params: any[] = [t.tenantId];
  if (assignmentId) { sql += " AND s.assignment_id=?"; params.push(assignmentId); }
  const rows = await all(c.env.DB, sql, params);
  return c.json({ submissions: rows });
});
app.post("/submissions", async (c) => {
  const t = c.get("tenant")!;
  const body = await c.req.json().catch(() => null);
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
  await run(c.env.DB, "UPDATE assignment_submissions SET score=?, feedback=?, status='graded', graded_by=? WHERE tenant_id=? AND id=?",
    [body?.score ?? null, body?.feedback || null, user.id, t.tenantId, c.req.param("id")]);
  return c.json({ ok: true });
});

export default app;