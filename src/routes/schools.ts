import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { z } from "zod";
import { isDay } from "../lib/teaching";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";
import { audit } from "../lib/audit";
import { requestListing, withdrawListing } from "../lib/registration";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.use("*", async (c, next) => {
  const r = requireAuth(c); if (r) return r;
  const t = requireTenant(c); if (t) return t;
  await next();
});

// Tenant info
app.get("/", async (c) => {
  const t = c.get("tenant")!;
  const row = await first(c.env.DB, "SELECT id, slug, name, branding_json, custom_domain, status, is_public_listing, public_page_status, admissions_open, public_description, public_contact_email, public_contact_phone, public_address, public_country, public_region, public_district, institution_type FROM tenants WHERE id=?", [t.tenantId]);
  return c.json({ tenant: row });
});

// Update public listing settings (compatibility endpoint used by older screens).
app.put("/public-listing", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const now = new Date().toISOString();
  const publish = !!body?.isPublicListing;
  await run(c.env.DB, "UPDATE tenants SET admissions_open=?, public_description=?, public_contact_email=?, official_email=COALESCE(?, official_email), public_contact_phone=?, official_phone=COALESCE(?, official_phone), public_address=?, physical_address=COALESCE(?, physical_address), public_country=?, public_region=?, public_district=?, institution_type=?, updated_at=? WHERE id=?",
    [body?.admissionsOpen ? 1 : 0, body?.publicDescription || null, body?.publicContactEmail || null, body?.publicContactEmail || null, body?.publicContactPhone || null, body?.publicContactPhone || null, body?.publicAddress || null, body?.publicAddress || null, body?.publicCountry || null, body?.publicRegion || null, body?.publicDistrict || null, body?.institutionType || null, now, t.tenantId]);
  const before = await first<any>(c.env.DB, "SELECT public_page_status FROM tenants WHERE id=?", [t.tenantId]);
  let status: string = before?.public_page_status || "draft";
  if (publish) status = await requestListing(c.env.DB, t.tenantId);
  else if (status !== "draft") { await withdrawListing(c.env.DB, t.tenantId); status = "unpublished"; }
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "tenant.public_listing_updated", targetType: "tenant", targetId: t.tenantId });
  return c.json({ ok: true, status });
});

app.put("/branding", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  await run(c.env.DB, "UPDATE tenants SET branding_json=?, updated_at=? WHERE id=?", [JSON.stringify(body || {}), new Date().toISOString(), t.tenantId]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "tenant.branding_updated", targetType: "tenant", targetId: t.tenantId });
  return c.json({ ok: true });
});

// Campuses
app.get("/campuses", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM campuses WHERE tenant_id=?", [t.tenantId]);
  return c.json({ campuses: rows });
});
app.post("/campuses", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("cmp");
  await run(c.env.DB, "INSERT INTO campuses (id, tenant_id, name, address) VALUES (?,?,?,?)", [id, t.tenantId, body?.name || "Main", body?.address || null]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "campus.created", targetType: "campus", targetId: id });
  return c.json({ id }, 201);
});

// Classes
app.get("/classes", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM classes WHERE tenant_id=? ORDER BY name", [t.tenantId]);
  return c.json({ classes: rows });
});
const classSchema = z.object({ name: z.string().min(1), level: z.string().optional(), campusId: z.string().optional(), academicYearId: z.string().optional() });
app.post("/classes", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const parsed = classSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const d = parsed.data;
  const id = newId("cls");
  await run(c.env.DB, "INSERT INTO classes (id, tenant_id, campus_id, academic_year_id, name, level) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, d.campusId || null, d.academicYearId || null, d.name, d.level || null]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "class.created", targetType: "class", targetId: id });
  return c.json({ id }, 201);
});

// Subjects
app.get("/subjects", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM subjects WHERE tenant_id=? ORDER BY name", [t.tenantId]);
  return c.json({ subjects: rows });
});
app.post("/subjects", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("sub");
  await run(c.env.DB, "INSERT INTO subjects (id, tenant_id, name, code) VALUES (?,?,?,?)", [id, t.tenantId, body?.name || "Subject", body?.code || null]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "subject.created", targetType: "subject", targetId: id });
  return c.json({ id }, 201);
});

// Academic years
app.get("/academic-years", async (c) => {
  const t = c.get("tenant")!;
  const rows = await all(c.env.DB, "SELECT * FROM academic_years WHERE tenant_id=? ORDER BY start_date DESC", [t.tenantId]);
  return c.json({ academicYears: rows });
});
app.post("/academic-years", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("ay");
  await run(c.env.DB, "INSERT INTO academic_years (id, tenant_id, name, start_date, end_date, is_current) VALUES (?,?,?,?,?,?)",
    [id, t.tenantId, body?.name || "2026", body?.startDate || "2026-01-01", body?.endDate || "2026-12-31", body?.isCurrent ? 1 : 0]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "academic_year.created", targetType: "academic_year", targetId: id });
  return c.json({ id }, 201);
});

// Terms, for assessments and report cards
app.get("/terms", async (c) => {
  const rows = await all(c.env.DB, `SELECT te.id, te.name, te.start_date, te.end_date, te.academic_year_id, ay.name AS year_name FROM terms te
     JOIN academic_years ay ON ay.id = te.academic_year_id WHERE te.tenant_id=? ORDER BY te.start_date DESC`, [c.get("tenant")!.tenantId]);
  return c.json({ terms: rows });
});
app.post("/terms", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 60) : "";
  if (!name || !isDay(body?.startDate) || !isDay(body?.endDate) || body.endDate <= body.startDate) return c.json({ error: "Give the term a name, a first day and a later last day." }, 400);
  // The academic year is the one that contains the first day, and is made when it is missing.
  let year = await first<any>(c.env.DB, "SELECT id FROM academic_years WHERE tenant_id=? AND ? BETWEEN start_date AND end_date ORDER BY is_current DESC LIMIT 1", [t.tenantId, body.startDate]);
  if (!year) {
    const y = body.startDate.slice(0, 4);
    year = { id: newId("ay") };
    await run(c.env.DB, "INSERT INTO academic_years (id, tenant_id, name, start_date, end_date) VALUES (?,?,?,?,?)", [year.id, t.tenantId, y, `${y}-01-01`, `${y}-12-31`]);
  }
  const id = newId("term");
  await run(c.env.DB, "INSERT INTO terms (id, tenant_id, academic_year_id, name, start_date, end_date) VALUES (?,?,?,?,?,?)", [id, t.tenantId, year.id, name, body.startDate, body.endDate]);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: c.get("user")!.id, action: "term.created", targetType: "term", targetId: id });
  return c.json({ id }, 201);
});

// Staff
app.get("/staff", async (c) => {
  const t = c.get("tenant")!;
  // Directory fields only. Identity numbers and addresses stay in /workforce/staff/:id.
  const rows = await all(c.env.DB, "SELECT id, tenant_id, user_id, employee_no, full_name, role, department, category_code, campus_id, department_id, email, phone, status, created_at FROM staff WHERE tenant_id=? ORDER BY full_name", [t.tenantId]);
  return c.json({ staff: rows });
});
app.post("/staff", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const id = newId("stf");
  await run(c.env.DB, "INSERT INTO staff (id, tenant_id, full_name, role, department) VALUES (?,?,?,?,?)",
    [id, t.tenantId, body?.fullName || "Staff", body?.role || null, body?.department || null]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "staff.created", targetType: "staff", targetId: id });
  return c.json({ id }, 201);
});

export default app;
