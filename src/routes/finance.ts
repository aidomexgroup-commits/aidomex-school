import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { z } from "zod";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.use("*", async (c, next) => { const r = requireAuth(c); if (r) return r; const t = requireTenant(c); if (t) return t; await next(); });
const manage = (c: any) => requireRole("owner","admin","bursar","staff")(c);
const hr = (c: any) => requireRole("owner","admin","staff")(c);

// Payment plans
app.get("/payment-plans", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM payment_plans WHERE tenant_id=? ORDER BY created_at DESC", [t.tenantId]);
  return c.json({ plans: rows });
});
app.post("/payment-plans", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("pp");
  await run(c.env.DB, "INSERT INTO payment_plans (id, tenant_id, invoice_id, instalments, frequency, start_date, status) VALUES (?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.invoiceId, body?.instalments || 1, body?.frequency || "monthly", body?.startDate || null, "active"]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "payment_plan.created", targetType: "payment_plan", targetId: id });
  return c.json({ id }, 201);
});

// Refunds
app.get("/refunds", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM refunds WHERE tenant_id=? ORDER BY created_at DESC", [t.tenantId]);
  return c.json({ refunds: rows });
});
app.post("/refunds", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("ref");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO refunds (id, tenant_id, payment_intent_id, amount, reason, status, requested_by) VALUES (?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.paymentIntentId, body?.amount || 0, body?.reason || null, "pending", user.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "refund.requested", targetType: "refund", targetId: id });
  return c.json({ id }, 201);
});
app.put("/refunds/:id/status", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const user = c.get("user")!;
  await run(c.env.DB, "UPDATE refunds SET status=?, approved_by=? WHERE tenant_id=? AND id=?", [body?.status || "approved", user.id, t.tenantId, c.req.param("id")]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: c.get("user")!.id, action: "refund.decided", targetType: "refund", targetId: c.req.param("id"), metadata: { status: body?.status || "approved" } });
  return c.json({ ok: true });
});

// Suppliers
app.get("/suppliers", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM suppliers WHERE tenant_id=? ORDER BY name", [t.tenantId]);
  return c.json({ suppliers: rows });
});
app.post("/suppliers", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("sup");
  await run(c.env.DB, "INSERT INTO suppliers (id, tenant_id, name, contact, phone, email) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, body?.name || "Supplier", body?.contact || null, body?.phone || null, body?.email || null]);
  return c.json({ id }, 201);
});

// Expenditures
app.get("/expenditures", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT e.*, s.name as supplier_name FROM expenditures e LEFT JOIN suppliers s ON s.id=e.supplier_id WHERE e.tenant_id=? ORDER BY e.incurred_on DESC", [t.tenantId]);
  return c.json({ expenditures: rows });
});
app.post("/expenditures", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("exp");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO expenditures (id, tenant_id, supplier_id, category, description, amount, currency, status, incurred_on, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.supplierId || null, body?.category || "general", body?.description || null, body?.amount || 0, body?.currency || "UGX", "pending", body?.incurredOn || new Date().toISOString().slice(0,10), user.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "expenditure.created", targetType: "expenditure", targetId: id });
  return c.json({ id }, 201);
});
app.put("/expenditures/:id/status", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  await run(c.env.DB, "UPDATE expenditures SET status=? WHERE tenant_id=? AND id=?", [body?.status || "approved", t.tenantId, c.req.param("id")]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: c.get("user")!.id, action: "expenditure.decided", targetType: "expenditure", targetId: c.req.param("id"), metadata: { status: body?.status || "approved" } });
  return c.json({ ok: true });
});

// Staff contracts
app.get("/contracts", async (c) => {
  const t = c.get("tenant")!;
  const staffId = c.req.query("staffId");
  let sql = "SELECT * FROM staff_contracts WHERE tenant_id=?";
  const params: any[] = [t.tenantId];
  if (staffId) { sql += " AND staff_id=?"; params.push(staffId); }
  const rows = await all(c.env.DB, sql, params);
  return c.json({ contracts: rows });
});
app.post("/contracts", async (c) => {
  const t = c.get("tenant")!;
  const r = hr(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("ctr");
  await run(c.env.DB, "INSERT INTO staff_contracts (id, tenant_id, staff_id, contract_type, start_date, end_date, salary, currency, status) VALUES (?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.staffId, body?.contractType || "permanent", body?.startDate, body?.endDate || null, body?.salary || null, body?.currency || "UGX", "active"]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "contract.created", targetType: "staff_contract", targetId: id });
  return c.json({ id }, 201);
});

// Staff leave
app.get("/leave", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT lr.*, s.full_name FROM staff_leave_requests lr JOIN staff s ON s.id=lr.staff_id WHERE lr.tenant_id=? ORDER BY lr.created_at DESC", [t.tenantId]);
  return c.json({ leave: rows });
});
app.post("/leave", async (c) => {
  const t = c.get("tenant")!;
  const r = hr(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("lv");
  await run(c.env.DB, "INSERT INTO staff_leave_requests (id, tenant_id, staff_id, leave_type, start_date, end_date, days, status, reason) VALUES (?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.staffId, body?.leaveType || "annual", body?.startDate, body?.endDate, body?.days || 1, "pending", body?.reason || null]);
  return c.json({ id }, 201);
});
app.put("/leave/:id/status", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const user = c.get("user")!;
  await run(c.env.DB, "UPDATE staff_leave_requests SET status=?, approved_by=? WHERE tenant_id=? AND id=?", [body?.status || "approved", user.id, t.tenantId, c.req.param("id")]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: c.get("user")!.id, action: "leave.decided", targetType: "staff_leave_request", targetId: c.req.param("id"), metadata: { status: body?.status || "approved" } });
  return c.json({ ok: true });
});

// Payroll runs
app.get("/payroll", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM payroll_runs WHERE tenant_id=? ORDER BY created_at DESC", [t.tenantId]);
  return c.json({ runs: rows });
});
app.post("/payroll", async (c) => {
  const t = c.get("tenant")!;
  const r = hr(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("pay");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO payroll_runs (id, tenant_id, period, status, total_gross, created_by) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, body?.period || "2026-01", "draft", body?.totalGross || 0, user.id]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "payroll.run_created", targetType: "payroll_run", targetId: id });
  return c.json({ id }, 201);
});

export default app;