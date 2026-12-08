import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first } from "../lib/db";
import { requireAuth, requireTenant } from "../middleware/auth";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use("*", async (c, next) => {
  const r = requireAuth(c); if (r) return r;
  const t = requireTenant(c); if (t) return t;
  await next();
});

// Parent: list linked children via guardians.user_id or email match
app.get("/parent/children", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const rows = await all(c.env.DB, "SELECT s.* FROM guardians g JOIN students s ON s.id=g.student_id AND s.tenant_id=g.tenant_id WHERE g.tenant_id=? AND (g.user_id=? OR g.email=?)", [t.tenantId, user.id, user.email]);
  return c.json({ children: rows });
});

// Parent/Student: attendance for a student
app.get("/students/:id/attendance", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM attendance WHERE tenant_id=? AND student_id=? ORDER BY date DESC LIMIT 100", [t.tenantId, c.req.param("id")]);
  return c.json({ attendance: rows });
});

// Student: own profile by linked user
app.get("/student/me", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const row = await first(c.env.DB, "SELECT s.* FROM students s JOIN guardians g ON g.student_id=s.id WHERE s.tenant_id=? AND g.user_id=? LIMIT 1", [t.tenantId, user.id]);
  // fallback: student whose guardian email matches
  if (!row) {
    const row2 = await first(c.env.DB, "SELECT s.* FROM students s WHERE s.tenant_id=? AND s.id IN (SELECT student_id FROM guardians WHERE tenant_id=? AND email=?) LIMIT 1", [t.tenantId, t.tenantId, user.email]);
    return c.json({ student: row2 });
  }
  return c.json({ student: row });
});

// Parent: invoices for children
app.get("/parent/invoices", async (c) => {
  const t = c.get("tenant")!;
  const user = c.get("user")!;
  const rows = await all(c.env.DB, "SELECT i.* FROM invoices i JOIN guardians g ON g.student_id=i.student_id AND g.tenant_id=i.tenant_id WHERE i.tenant_id=? AND (g.user_id=? OR g.email=?) ORDER BY i.issued_at DESC", [t.tenantId, user.id, user.email]);
  return c.json({ invoices: rows });
});

export default app;
