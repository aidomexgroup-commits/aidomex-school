import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { audit } from "../lib/audit";
import { z } from "zod";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";
import { classScope, studentScopeSql } from "../lib/access";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.use("*", async (c, next) => { const r = requireAuth(c); if (r) return r; const t = requireTenant(c); if (t) return t; await next(); });

const manage = (c: any) => requireRole("owner","admin","teacher","staff")(c);

// ---------- Library sections ----------
app.get("/library/sections", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM library_sections WHERE tenant_id=? ORDER BY name", [t.tenantId]);
  return c.json({ sections: rows });
});
app.post("/library/sections", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("lsec");
  await run(c.env.DB, "INSERT INTO library_sections (id, tenant_id, name, description) VALUES (?,?,?,?)", [id, t.tenantId, body?.name || "Section", body?.description || null]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "library.section_created", targetType: "library_section", targetId: id });
  return c.json({ id }, 201);
});

// ---------- Library books ----------
app.get("/library/books", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT b.*, s.name as section_name FROM library_books b LEFT JOIN library_sections s ON s.id=b.section_id WHERE b.tenant_id=? ORDER BY b.title", [t.tenantId]);
  return c.json({ books: rows });
});
app.post("/library/books", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("lbk");
  await run(c.env.DB, "INSERT INTO library_books (id, tenant_id, section_id, title, author, isbn, publisher, category, total_copies, available_copies) VALUES (?,?,?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.sectionId || null, body?.title || "Book", body?.author || null, body?.isbn || null, body?.publisher || null, body?.category || null, body?.totalCopies || 1, body?.totalCopies || 1]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "library.book_created", targetType: "library_book", targetId: id });
  return c.json({ id }, 201);
});

// ---------- Library copies ----------
app.get("/library/copies", async (c) => {
  const t = c.get("tenant")!;
  const bookId = c.req.query("bookId");
  let sql = "SELECT * FROM library_copies WHERE tenant_id=?";
  const params: any[] = [t.tenantId];
  if (bookId) { sql += " AND book_id=?"; params.push(bookId); }
  const rows = await all(c.env.DB, sql, params);
  return c.json({ copies: rows });
});
app.post("/library/copies", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("lcp");
  await run(c.env.DB, "INSERT INTO library_copies (id, tenant_id, book_id, accession_no, condition, status) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, body?.bookId, body?.accessionNo || `ACC-${Date.now()}`, body?.condition || "good", "available"]);
  return c.json({ id }, 201);
});

// ---------- Circulation ----------
app.get("/library/loans", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT l.*, c.accession_no, b.title FROM library_loans l JOIN library_copies c ON c.id=l.copy_id JOIN library_books b ON b.id=c.book_id WHERE l.tenant_id=? ORDER BY l.issued_at DESC", [t.tenantId]);
  return c.json({ loans: rows });
});
app.post("/library/loans", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("lloan");
  await run(c.env.DB, "INSERT INTO library_loans (id, tenant_id, copy_id, borrower_type, borrower_id, due_date) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, body?.copyId, body?.borrowerType || "student", body?.borrowerId, body?.dueDate]);
  await run(c.env.DB, "UPDATE library_copies SET status='issued' WHERE tenant_id=? AND id=?", [t.tenantId, body?.copyId]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "library.book_issued", targetType: "library_loan", targetId: id });
  return c.json({ id }, 201);
});
app.post("/library/loans/:id/return", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const id = c.req.param("id");
  const loan = await first<any>(c.env.DB, "SELECT * FROM library_loans WHERE tenant_id=? AND id=?", [t.tenantId, id]);
  if (!loan) return c.json({ error: "not found" }, 404);
  await run(c.env.DB, "UPDATE library_loans SET status='returned', returned_at=? WHERE tenant_id=? AND id=?", [new Date().toISOString(), t.tenantId, id]);
  await run(c.env.DB, "UPDATE library_copies SET status='available' WHERE tenant_id=? AND id=?", [t.tenantId, loan.copy_id]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "library.book_returned", targetType: "library_loan", targetId: id });
  return c.json({ ok: true });
});

// ---------- Discipline ----------
app.get("/discipline", async (c) => {
  const t = c.get("tenant")!;
  const limit = studentScopeSql(classScope(c.get("access"), "discipline.read"), t.tenantId, "d.student_id");
  const rows = await all(c.env.DB, `SELECT d.*, s.first_name, s.last_name FROM discipline_incidents d JOIN students s ON s.id=d.student_id WHERE d.tenant_id=?${limit.sql} ORDER BY d.occurred_at DESC`, [t.tenantId, ...limit.params]);
  return c.json({ incidents: rows });
});
app.post("/discipline", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  if (!body?.studentId) return c.json({ error: "studentId required" }, 400);
  const id = newId("disc");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO discipline_incidents (id, tenant_id, student_id, reported_by, incident_type, description, severity, status) VALUES (?,?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.studentId, user.id, body?.incidentType || "Incident", body?.description || null, body?.severity || "minor", "reported"]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "discipline.incident_created", targetType: "discipline_incident", targetId: id });
  return c.json({ id }, 201);
});
app.put("/discipline/:id/status", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const limit = studentScopeSql(classScope(c.get("access"), "discipline.write"), t.tenantId, "student_id");
  const res = await run(c.env.DB, `UPDATE discipline_incidents SET status=? WHERE tenant_id=? AND id=?${limit.sql}`, [body?.status || "resolved", t.tenantId, c.req.param("id"), ...limit.params]);
  if (!res.meta?.changes) return c.json({ error: "not found" }, 404);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: c.get("user")!.id, action: "discipline.status_changed", targetType: "discipline_incident", targetId: c.req.param("id"), metadata: { status: body?.status || "resolved" } });
  return c.json({ ok: true });
});

// ---------- Welfare ----------
app.get("/welfare", async (c) => {
  const t = c.get("tenant")!;
  const limit = studentScopeSql(classScope(c.get("access"), "welfare.read"), t.tenantId, "w.student_id");
  const rows = await all(c.env.DB, `SELECT w.*, s.first_name, s.last_name FROM welfare_referrals w JOIN students s ON s.id=w.student_id WHERE w.tenant_id=?${limit.sql} ORDER BY w.created_at DESC`, [t.tenantId, ...limit.params]);
  return c.json({ referrals: rows });
});
app.post("/welfare", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  if (!body?.studentId) return c.json({ error: "studentId required" }, 400);
  const id = newId("welf");
  const user = c.get("user")!;
  await run(c.env.DB, "INSERT INTO welfare_referrals (id, tenant_id, student_id, referred_by, category, summary, status) VALUES (?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.studentId, user.id, body?.category || "counselling", body?.summary || null, "open"]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "welfare.referral_created", targetType: "welfare_referral", targetId: id });
  return c.json({ id }, 201);
});

// ---------- Prefects ----------
app.get("/prefects", async (c) => {
  const t = c.get("tenant")!;
  const limit = studentScopeSql(classScope(c.get("access"), "studentlife.read"), t.tenantId, "p.student_id");
  const rows = await all(c.env.DB, `SELECT p.*, s.first_name, s.last_name FROM prefect_appointments p JOIN students s ON s.id=p.student_id WHERE p.tenant_id=?${limit.sql} ORDER BY p.appointed_at DESC`, [t.tenantId, ...limit.params]);
  return c.json({ prefects: rows });
});
app.post("/prefects", async (c) => {
  const t = c.get("tenant")!;
  const r = manage(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  if (!body?.studentId) return c.json({ error: "studentId required" }, 400);
  const id = newId("pref");
  await run(c.env.DB, "INSERT INTO prefect_appointments (id, tenant_id, student_id, position, term_id, academic_year_id, status) VALUES (?,?,?,?,?,?,?)",
    [id, t.tenantId, body?.studentId, body?.position || "Prefect", body?.termId || null, body?.academicYearId || null, "active"]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "prefect.appointed", targetType: "prefect_appointment", targetId: id });
  return c.json({ id }, 201);
});

export default app;