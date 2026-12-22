import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { z } from "zod";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

const PUBLIC_TENANT_COLUMNS = `id, slug, name, branding_json, custom_domain, public_description, public_contact_email, public_contact_phone, public_address, public_country, public_region, public_district, institution_type, admissions_open, is_public_listing`;

async function findPublicTenant(c: any, slug: string) {
  return first<any>(
    c.env.DB,
    `SELECT ${PUBLIC_TENANT_COLUMNS} FROM tenants WHERE slug = ? AND is_public_listing = 1`,
    [slug],
  );
}

const inquirySchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  subject: z.string().trim().max(160).optional().or(z.literal("")),
  message: z.string().trim().min(2).max(4000),
});

// Public school search — only returns opted-in schools
app.get("/schools", async (c) => {
  const q = (c.req.query("q") || "").trim();
  const type = c.req.query("type") || "";
  const level = c.req.query("level") || "";
  const country = c.req.query("country") || "";
  const region = c.req.query("region") || "";
  const district = c.req.query("district") || "";
  const admissionsOpen = c.req.query("admissionsOpen");

  let sql = `SELECT ${PUBLIC_TENANT_COLUMNS} FROM tenants WHERE is_public_listing = 1`;
  const params: any[] = [];

  if (q) {
    sql += " AND (name LIKE ? OR public_description LIKE ?)";
    params.push(`%${q}%`, `%${q}%`);
  }
  if (type) {
    sql += " AND institution_type = ?";
    params.push(type);
  }
  if (country) {
    sql += " AND public_country = ?";
    params.push(country);
  }
  if (region) {
    sql += " AND public_region = ?";
    params.push(region);
  }
  if (district) {
    sql += " AND public_district = ?";
    params.push(district);
  }
  if (admissionsOpen === "1") {
    sql += " AND admissions_open = 1";
  }

  sql += " ORDER BY name LIMIT 100";
  const rows = await all<any>(c.env.DB, sql, params);

  const schools = rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    branding: r.branding_json ? JSON.parse(r.branding_json) : {},
    description: r.public_description,
    contactEmail: r.public_contact_email,
    contactPhone: r.public_contact_phone,
    address: r.public_address,
    country: r.public_country,
    region: r.public_region,
    district: r.public_district,
    institutionType: r.institution_type,
    admissionsOpen: r.admissions_open === 1,
  }));

  return c.json({ schools });
});

// Public school profile — only returns opted-in schools
app.get("/schools/:slug", async (c) => {
  const slug = c.req.param("slug");
  const row = await findPublicTenant(c, slug);
  if (!row) return c.json({ error: "not found" }, 404);

  const announcements = await all<any>(
    c.env.DB,
    "SELECT id, title, body, audience, published_at FROM announcements WHERE tenant_id = ? AND audience = 'public' ORDER BY published_at DESC LIMIT 10",
    [row.id],
  );

  const school = {
    id: row.id,
    slug: row.slug,
    name: row.name,
    branding: row.branding_json ? JSON.parse(row.branding_json) : {},
    customDomain: row.custom_domain,
    description: row.public_description,
    contactEmail: row.public_contact_email,
    contactPhone: row.public_contact_phone,
    address: row.public_address,
    country: row.public_country,
    region: row.public_region,
    district: row.public_district,
    institutionType: row.institution_type,
    admissionsOpen: row.admissions_open === 1,
    announcements,
  };

  return c.json({ school });
});

// Public admission intakes for a school
app.get("/schools/:slug/intakes", async (c) => {
  const tenant = await findPublicTenant(c, c.req.param("slug"));
  if (!tenant) return c.json({ error: "not found" }, 404);

  const rows = await all<any>(
    c.env.DB,
    `SELECT id, name, term, open_date, close_date, capacity, required_documents,
            entry_requirements, admission_fee, currency, status
       FROM admission_intakes
      WHERE tenant_id = ? AND status = 'open'
      ORDER BY open_date IS NULL, open_date, name`,
    [tenant.id],
  );

  const intakes = rows.map((r) => ({
    id: r.id,
    name: r.name,
    term: r.term,
    openDate: r.open_date,
    closeDate: r.close_date,
    capacity: r.capacity,
    requiredDocuments: r.required_documents ? safeJson(r.required_documents, []) : [],
    entryRequirements: r.entry_requirements ? safeJson(r.entry_requirements, {}) : {},
    admissionFee: Number(r.admission_fee || 0),
    currency: r.currency || "UGX",
    status: r.status,
  }));

  return c.json({ intakes, admissionsOpen: tenant.admissions_open === 1 });
});

// Public LMS course catalogue for a school. Only courses and resources the
// school has marked as public are visible.
app.get("/schools/:slug/courses", async (c) => {
  const tenant = await findPublicTenant(c, c.req.param("slug"));
  if (!tenant) return c.json({ error: "not found" }, 404);

  const courseRows = await all<any>(
    c.env.DB,
    "SELECT id, title, description, created_at FROM courses WHERE tenant_id = ? AND is_public = 1 ORDER BY created_at DESC",
    [tenant.id],
  );
  const resourceRows = await all<any>(
    c.env.DB,
    `SELECT r.id, r.course_id, r.title, r.resource_type, r.url, r.created_at
       FROM course_resources r
       JOIN courses c ON c.id = r.course_id AND c.tenant_id = r.tenant_id
      WHERE r.tenant_id = ? AND c.is_public = 1 AND r.is_public = 1
      ORDER BY r.created_at`,
    [tenant.id],
  );
  const byCourse = new Map<string, any[]>();
  for (const r of resourceRows) {
    const list = byCourse.get(r.course_id) || [];
    list.push({
      id: r.id,
      title: r.title,
      resourceType: r.resource_type,
      url: r.url,
      createdAt: r.created_at,
    });
    byCourse.set(r.course_id, list);
  }

  const courses = courseRows.map((r) => ({
    id: r.id,
    title: r.title,
    description: r.description,
    createdAt: r.created_at,
    resources: byCourse.get(r.id) || [],
  }));

  return c.json({ courses });
});

// Public inquiry to a school (general public engagement).
app.post("/schools/:slug/inquiries", async (c) => {
  const tenant = await findPublicTenant(c, c.req.param("slug"));
  if (!tenant) return c.json({ error: "not found" }, 404);

  const parsed = inquirySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return c.json({ error: "invalid input", details: parsed.error.flatten() }, 400);
  }
  const d = parsed.data;
  if (!d.email && !d.phone) {
    return c.json({ error: "Provide an email address or phone number so the school can reply." }, 400);
  }

  const id = newId("inq");
  const now = new Date().toISOString();
  await run(
    c.env.DB,
    "INSERT INTO public_inquiries (id, tenant_id, name, email, phone, subject, message, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    [id, tenant.id, d.name, d.email || null, d.phone || null, d.subject || null, d.message, "new", now, now],
  );

  return c.json({ id, ok: true }, 201);
});

function safeJson(value: string, fallback: any) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

export default app;
