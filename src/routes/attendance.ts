import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { isDay } from "../lib/teaching";
import { z } from "zod";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";
import { classScope, studentScopeSql } from "../lib/access";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use("*", async (c, next) => {
  const r = requireAuth(c); if (r) return r;
  const t = requireTenant(c); if (t) return t;
  await next();
});

app.get("/", async (c) => {
  const t = c.get("tenant")!;
  const date = c.req.query("date");
  const classId = c.req.query("classId");
  let sql = "SELECT a.*, s.first_name, s.last_name FROM attendance a JOIN students s ON s.id=a.student_id AND s.tenant_id=a.tenant_id WHERE a.tenant_id=?";
  const params: any[] = [t.tenantId];
  if (date) { sql += " AND a.date=?"; params.push(date); }
  if (classId) { sql += " AND a.class_id=?"; params.push(classId); }
  const limit = studentScopeSql(classScope(c.get("access"), "attendance.read"), t.tenantId, "a.student_id");
  sql += limit.sql; params.push(...limit.params);
  // One day of a whole school is complete; without a day it is a recent extract.
  sql += ` ORDER BY a.date DESC LIMIT ${date ? 10000 : 500}`;
  const rows = await all(c.env.DB, sql, params);
  return c.json({ attendance: rows });
});

const STATUS = z.enum(["present","absent","late","excused"]);
/** A register can be taken for today or an earlier day. One day ahead allows for the reader's clock. */
const day = z.string().refine((d) => isDay(d) && Date.parse(d) <= Date.now() + 86_400_000, "choose today or an earlier day");
const markSchema = z.object({ studentId: z.string(), classId: z.string().optional(), date: day, status: STATUS });
const bulkSchema = z.object({
  classId: z.string().optional(),
  date: day,
  records: z.array(z.object({ studentId: z.string(), status: STATUS })).min(1).max(500),
});

/** The central check has confirmed class and learners belong to the caller. */
async function save(c: any, classId: string | undefined, date: string, records: { studentId: string; status: string }[]) {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const at = new Date().toISOString();
  await c.env.DB.batch(records.map((r) => c.env.DB.prepare(
    `INSERT INTO attendance (id, tenant_id, student_id, class_id, date, status, recorded_by, updated_at)
     SELECT ?, s.tenant_id, s.id, COALESCE(?, s.class_id), ?, ?, ?, ? FROM students s WHERE s.tenant_id=? AND s.id=?
     ON CONFLICT(tenant_id, student_id, date) DO UPDATE SET status=excluded.status, class_id=excluded.class_id, recorded_by=excluded.recorded_by, updated_at=excluded.updated_at, version=attendance.version+1
     WHERE attendance.status<>excluded.status OR attendance.class_id IS NOT excluded.class_id`,
  ).bind(newId("att"), classId || null, date, r.status, user.id, at, t.tenantId, r.studentId)));
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "attendance.marked", targetType: classId ? "class" : "attendance", targetId: classId, metadata: { date, count: records.length } });
}

app.post("/", async (c) => {
  const r = requireRole("owner","admin","teacher")(c); if (r) return r;
  const parsed = markSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || "invalid input" }, 400);
  const d = parsed.data;
  await save(c, d.classId, d.date, [d]);
  return c.json({ ok: true });
});

app.post("/bulk", async (c) => {
  const r = requireRole("owner","admin","teacher")(c); if (r) return r;
  const parsed = bulkSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message || "invalid input" }, 400);
  const d = parsed.data;
  await save(c, d.classId, d.date, d.records);
  return c.json({ ok: true, count: d.records.length });
});

export default app;
