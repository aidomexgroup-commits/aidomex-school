import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { z } from "zod";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";
import { audit } from "../lib/audit";
import { BALANCE, PAID } from "../lib/cash";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use("*", async (c, next) => {
  const r = requireAuth(c); if (r) return r;
  const t = requireTenant(c); if (t) return t;
  await next();
});

// Fee schedules
app.get("/schedules", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM fee_schedules WHERE tenant_id=? ORDER BY created_at DESC", [t.tenantId]);
  return c.json({ schedules: rows });
});

const schedSchema = z.object({
  name: z.string().min(1),
  classId: z.string().optional(),
  termId: z.string().optional(),
  amount: z.number().positive(),
  currency: z.string().default("UGX"),
  dueDate: z.string().optional(),
});

app.post("/schedules", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin","bursar")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const parsed = schedSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const d = parsed.data;
  const id = newId("fs");
  await run(c.env.DB, "INSERT INTO fee_schedules (id, tenant_id, name, class_id, term_id, amount, currency, due_date) VALUES (?,?,?,?,?,?,?,?)",
    [id, t.tenantId, d.name, d.classId || null, d.termId || null, d.amount, d.currency, d.dueDate || null]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "fee_schedule.created", targetType: "fee_schedule", targetId: id });
  return c.json({ id }, 201);
});

// Invoices
app.get("/invoices", async (c) => {
  const t = c.get("tenant")!;
  const status = c.req.query("status");
  const studentId = c.req.query("studentId");
  let sql = `SELECT i.*, ${PAID} AS paid, ${BALANCE} AS balance, s.first_name, s.last_name, s.admission_no FROM invoices i JOIN students s ON s.id=i.student_id AND s.tenant_id=i.tenant_id WHERE i.tenant_id=?`;
  const params: any[] = [t.tenantId];
  if (status) { sql += " AND i.status=?"; params.push(status); }
  if (studentId) { sql += " AND i.student_id=?"; params.push(studentId); }
  const q = (c.req.query("q") || "").trim().slice(0, 80);
  if (q) { sql += " AND instr(lower(i.reference || ' ' || s.first_name || ' ' || s.last_name || ' ' || COALESCE(s.admission_no, '')), lower(?))"; params.push(q); }
  if (c.req.query("open") === "1") sql += ` AND ${BALANCE} > 0`;
  sql += " ORDER BY i.issued_at DESC LIMIT 200";
  const rows = await all(c.env.DB, sql, params);
  return c.json({ invoices: rows });
});

const invSchema = z.object({
  studentId: z.string(),
  feeScheduleId: z.string().optional(),
  amount: z.number().positive(),
  currency: z.string().default("UGX"),
  dueDate: z.string().optional(),
});

app.post("/invoices", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin","bursar")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const parsed = invSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const d = parsed.data;
  const id = newId("inv");
  const ref = `INV-${Date.now().toString(36).toUpperCase()}`;
  await run(c.env.DB, "INSERT INTO invoices (id, tenant_id, student_id, fee_schedule_id, reference, amount, currency, due_date) VALUES (?,?,?,?,?,?,?,?)",
    [id, t.tenantId, d.studentId, d.feeScheduleId || null, ref, d.amount, d.currency, d.dueDate || null]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "invoice.created", targetType: "invoice", targetId: id });
  return c.json({ id, reference: ref }, 201);
});

app.get("/invoices/:id", async (c) => {
  const t = c.get("tenant")!;
  const row = await first(c.env.DB, "SELECT i.*, s.first_name, s.last_name FROM invoices i JOIN students s ON s.id=i.student_id WHERE i.tenant_id=? AND i.id=?", [t.tenantId, c.req.param("id")]);
  if (!row) return c.json({ error: "not found" }, 404);
  const payments = await all(c.env.DB, "SELECT * FROM payment_intents WHERE tenant_id=? AND invoice_id=?", [t.tenantId, c.req.param("id")]);
  return c.json({ invoice: row, payments });
});

export default app;
