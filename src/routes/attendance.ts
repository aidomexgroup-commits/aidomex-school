import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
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
  sql += " ORDER BY a.date DESC LIMIT 500";
  const rows = await all(c.env.DB, sql, params);
  return c.json({ attendance: rows });
});

const markSchema = z.object({
  studentId: z.string(),
  classId: z.string().optional(),
  date: z.string(),
  status: z.enum(["present","absent","late","excused"]),
});

app.post("/", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin","teacher")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const parsed = markSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const d = parsed.data;
  const user = c.get("user")!;
  // upsert
  const existing = await first(c.env.DB, "SELECT id FROM attendance WHERE tenant_id=? AND student_id=? AND date=?", [t.tenantId, d.studentId, d.date]);
  if (existing) {
    await run(c.env.DB, "UPDATE attendance SET status=?, class_id=?, recorded_by=? WHERE tenant_id=? AND id=?", [d.status, d.classId || null, user.id, t.tenantId, existing.id]);
  } else {
    await run(c.env.DB, "INSERT INTO attendance (id, tenant_id, student_id, class_id, date, status, recorded_by) VALUES (?,?,?,?,?,?,?)",
      [newId("att"), t.tenantId, d.studentId, d.classId || null, d.date, d.status, user.id]);
  }
  return c.json({ ok: true });
});

// bulk mark
const bulkSchema = z.object({
  classId: z.string().optional(),
  date: z.string(),
  records: z.array(z.object({ studentId: z.string(), status: z.enum(["present","absent","late","excused"]) })),
});

app.post("/bulk", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin","teacher")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const parsed = bulkSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const d = parsed.data;
  const user = c.get("user")!;
  for (const rec of d.records) {
    const existing = await first(c.env.DB, "SELECT id FROM attendance WHERE tenant_id=? AND student_id=? AND date=?", [t.tenantId, rec.studentId, d.date]);
    if (existing) {
      await run(c.env.DB, "UPDATE attendance SET status=?, class_id=?, recorded_by=? WHERE tenant_id=? AND id=?", [rec.status, d.classId || null, user.id, t.tenantId, existing.id]);
    } else {
      await run(c.env.DB, "INSERT INTO attendance (id, tenant_id, student_id, class_id, date, status, recorded_by) VALUES (?,?,?,?,?,?,?)",
        [newId("att"), t.tenantId, rec.studentId, d.classId || null, d.date, rec.status, user.id]);
    }
  }
  return c.json({ ok: true, count: d.records.length });
});

export default app;
