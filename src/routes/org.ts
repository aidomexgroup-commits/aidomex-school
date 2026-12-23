import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { z } from "zod";
import { requireAuth, requireTenant, requireRole, requirePermission } from "../middleware/auth";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use("*", async (c, next) => {
  const r = requireAuth(c); if (r) return r;
  const t = requireTenant(c); if (t) return t;
  await next();
});

// ---------- Departments ----------
app.get("/departments", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM departments WHERE tenant_id=? ORDER BY name", [t.tenantId]);
  return c.json({ departments: rows });
});
app.post("/departments", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("staff.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("dep");
  await run(c.env.DB, "INSERT INTO departments (id, tenant_id, name, parent_department_id, description) VALUES (?,?,?,?,?)",
    [id, t.tenantId, body?.name || "Department", body?.parentDepartmentId || null, body?.description || null]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "department.created", targetType: "department", targetId: id });
  return c.json({ id }, 201);
});
app.put("/departments/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("staff.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = c.req.param("id");
  const existing = await first(c.env.DB, "SELECT id FROM departments WHERE tenant_id=? AND id=?", [t.tenantId, id]);
  if (!existing) return c.json({ error: "not found" }, 404);
  const fields: string[] = []; const vals: any[] = [];
  if (body?.name) { fields.push("name=?"); vals.push(body.name); }
  if (body?.description !== undefined) { fields.push("description=?"); vals.push(body.description); }
  if (body?.parentDepartmentId !== undefined) { fields.push("parent_department_id=?"); vals.push(body.parentDepartmentId || null); }
  if (fields.length) { vals.push(t.tenantId, id); await run(c.env.DB, `UPDATE departments SET ${fields.join(",")} WHERE tenant_id=? AND id=?`, vals); }
  return c.json({ ok: true });
});
app.delete("/departments/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("staff.write")(c); if (r) return r;
  await run(c.env.DB, "DELETE FROM departments WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  return c.json({ ok: true });
});

// ---------- Positions ----------
app.get("/positions", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT p.*, d.name as department_name FROM positions p LEFT JOIN departments d ON d.id=p.department_id WHERE p.tenant_id=? ORDER BY p.name", [t.tenantId]);
  return c.json({ positions: rows });
});
app.post("/positions", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("staff.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("pos");
  await run(c.env.DB, "INSERT INTO positions (id, tenant_id, department_id, name, description) VALUES (?,?,?,?,?)",
    [id, t.tenantId, body?.departmentId || null, body?.name || "Position", body?.description || null]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "position.created", targetType: "position", targetId: id });
  return c.json({ id }, 201);
});
app.delete("/positions/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("staff.write")(c); if (r) return r;
  await run(c.env.DB, "DELETE FROM positions WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  return c.json({ ok: true });
});

// ---------- Staff appointments ----------
app.get("/staff/:staffId/appointments", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT a.*, p.name as position_name, d.name as department_name FROM staff_appointments a JOIN positions p ON p.id=a.position_id LEFT JOIN departments d ON d.id=p.department_id WHERE a.tenant_id=? AND a.staff_id=? ORDER BY a.is_primary DESC, a.created_at", [t.tenantId, c.req.param("staffId")]);
  return c.json({ appointments: rows });
});
app.post("/staff/:staffId/appointments", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("staff.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  if (!(await first(c.env.DB, "SELECT id FROM staff WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("staffId")]))) return c.json({ error: "not found" }, 404);
  if (!body?.positionId) return c.json({ error: "positionId required" }, 400);
  const id = newId("appt");
  await run(c.env.DB, "INSERT INTO staff_appointments (id, tenant_id, staff_id, position_id, is_primary, start_date, end_date, status) VALUES (?,?,?,?,?,?,?,?)",
    [id, t.tenantId, c.req.param("staffId"), body?.positionId, body?.isPrimary ? 1 : 0, body?.startDate || null, body?.endDate || null, body?.status || "active"]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "staff.appointment_created", targetType: "staff_appointment", targetId: id });
  return c.json({ id }, 201);
});
app.put("/appointments/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("staff.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = c.req.param("id");
  const existing = await first(c.env.DB, "SELECT id FROM staff_appointments WHERE tenant_id=? AND id=?", [t.tenantId, id]);
  if (!existing) return c.json({ error: "not found" }, 404);
  const fields: string[] = []; const vals: any[] = [];
  if (body?.status) { fields.push("status=?"); vals.push(body.status); }
  if (body?.endDate !== undefined) { fields.push("end_date=?"); vals.push(body.endDate || null); }
  if (body?.isPrimary !== undefined) { fields.push("is_primary=?"); vals.push(body.isPrimary ? 1 : 0); }
  if (fields.length) { vals.push(t.tenantId, id); await run(c.env.DB, `UPDATE staff_appointments SET ${fields.join(",")} WHERE tenant_id=? AND id=?`, vals); }
  return c.json({ ok: true });
});

// ---------- Streams ----------
app.get("/streams", async (c) => {
  const t = c.get("tenant")!;
  const classId = c.req.query("classId");
  let sql = "SELECT * FROM streams WHERE tenant_id=?";
  const params: any[] = [t.tenantId];
  if (classId) { sql += " AND class_id=?"; params.push(classId); }
  sql += " ORDER BY name";
  const rows = await all(c.env.DB, sql, params);
  return c.json({ streams: rows });
});
app.post("/streams", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("academics.classes.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("strm");
  await run(c.env.DB, "INSERT INTO streams (id, tenant_id, class_id, name, capacity) VALUES (?,?,?,?,?)",
    [id, t.tenantId, body?.classId || null, body?.name || "Stream", body?.capacity || null]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "stream.created", targetType: "stream", targetId: id });
  return c.json({ id }, 201);
});
app.delete("/streams/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("academics.classes.write")(c); if (r) return r;
  await run(c.env.DB, "DELETE FROM streams WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  return c.json({ ok: true });
});

// ---------- Academic calendar events ----------
app.get("/calendar-events", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM academic_calendar_events WHERE tenant_id=? ORDER BY start_date", [t.tenantId]);
  return c.json({ events: rows });
});
app.post("/calendar-events", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("academics.classes.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("evt");
  await run(c.env.DB, "INSERT INTO academic_calendar_events (id, tenant_id, academic_year_id, term_id, title, event_type, start_date, end_date, description) VALUES (?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.academicYearId || null, body?.termId || null, body?.title || "Event", body?.eventType || "event", body?.startDate, body?.endDate || null, body?.description || null]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "calendar_event.created", targetType: "calendar_event", targetId: id });
  return c.json({ id }, 201);
});
app.delete("/calendar-events/:id", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("academics.classes.write")(c); if (r) return r;
  await run(c.env.DB, "DELETE FROM academic_calendar_events WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  return c.json({ ok: true });
});

// ---------- Role permissions (read) ----------
app.get("/permissions", async (c) => {
  const rows = await all(c.env.DB, "SELECT * FROM role_permissions ORDER BY role, permission");
  return c.json({ permissions: rows });
});

// ---------- Student status transitions ----------
app.post("/students/:id/status", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("students.write")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = c.req.param("id");
  const existing = await first<any>(c.env.DB, "SELECT status FROM students WHERE tenant_id=? AND id=?", [t.tenantId, id]);
  if (!existing) return c.json({ error: "not found" }, 404);
  const toStatus = body?.status;
  const allowed = ["active","promoted","repeated","transferred","withdrawn","graduated","suspended"];
  if (!allowed.includes(toStatus)) return c.json({ error: "invalid status" }, 400);
  const user = c.get("user")!;
  await run(c.env.DB, "UPDATE students SET status=?, status_changed_at=? WHERE tenant_id=? AND id=?", [toStatus, new Date().toISOString(), t.tenantId, id]);
  await run(c.env.DB, "INSERT INTO student_status_history (id, tenant_id, student_id, from_status, to_status, reason, changed_by) VALUES (?,?,?,?,?,?,?)",
    [newId("ssh"), t.tenantId, id, existing.status, toStatus, body?.reason || null, user.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "student.status_changed", targetType: "student", targetId: id, metadata: { from: existing.status, to: toStatus } });
  return c.json({ ok: true });
});

// ---------- Student medical records (restricted) ----------
app.get("/students/:id/medical", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("health.read", "students.sensitive")(c); if (r) return r;
  const rows = await all(c.env.DB, "SELECT * FROM student_medical_records WHERE tenant_id=? AND student_id=? ORDER BY created_at DESC", [t.tenantId, c.req.param("id")]);
  return c.json({ records: rows });
});
app.post("/students/:id/medical", async (c) => {
  const t = c.get("tenant")!;
  const r = await requirePermission("health.write", "students.sensitive")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  if (!(await first(c.env.DB, "SELECT id FROM students WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]))) return c.json({ error: "not found" }, 404);
  const id = newId("med");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO student_medical_records (id, tenant_id, student_id, condition, notes, recorded_by) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, c.req.param("id"), body?.condition || "Condition", body?.notes || null, user.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "student.medical_record_created", targetType: "student_medical_record", targetId: id });
  return c.json({ id }, 201);
});

export default app;