import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { first } from "../lib/db";
import { requireAuth, requireTenant } from "../middleware/auth";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.use("*", async (c, next) => { const r = requireAuth(c); if (r) return r; const t = requireTenant(c); if (t) return t; await next(); });

app.get("/summary", async (c) => {
  const t = c.get("tenant")!;
  const db = c.env.DB;
  const students = await first<any>(db, "SELECT COUNT(*) as c FROM students WHERE tenant_id=?", [t.tenantId]);
  const staff = await first<any>(db, "SELECT COUNT(*) as c FROM staff WHERE tenant_id=?", [t.tenantId]);
  const classes = await first<any>(db, "SELECT COUNT(*) as c FROM classes WHERE tenant_id=?", [t.tenantId]);
  const invoices = await first<any>(db, "SELECT COUNT(*) as c, COALESCE(SUM(amount),0) as total FROM invoices WHERE tenant_id=?", [t.tenantId]);
  const paid = await first<any>(db, "SELECT COALESCE(SUM(amount),0) as total FROM invoices WHERE tenant_id=? AND status='paid'", [t.tenantId]);
  const outstanding = await first<any>(db, "SELECT COALESCE(SUM(amount),0) as total FROM invoices WHERE tenant_id=? AND status IN ('issued','partially_paid','overdue')", [t.tenantId]);
  const attendanceToday = await first<any>(db, "SELECT COUNT(*) as c FROM attendance WHERE tenant_id=? AND date=? AND status='present'", [t.tenantId, new Date().toISOString().slice(0,10)]);
  const books = await first<any>(db, "SELECT COUNT(*) as c FROM library_books WHERE tenant_id=?", [t.tenantId]);
  const incidents = await first<any>(db, "SELECT COUNT(*) as c FROM discipline_incidents WHERE tenant_id=?", [t.tenantId]);
  return c.json({
    summary: {
      students: students?.c || 0,
      staff: staff?.c || 0,
      classes: classes?.c || 0,
      invoices: invoices?.c || 0,
      feesBilled: invoices?.total || 0,
      feesCollected: paid?.total || 0,
      outstanding: outstanding?.total || 0,
      attendanceToday: attendanceToday?.c || 0,
      libraryBooks: books?.c || 0,
      disciplineIncidents: incidents?.c || 0,
    },
  });
});

export default app;