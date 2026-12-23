import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { clientIp, hashIdentifier, rateLimit } from "../lib/otp";
import { z } from "zod";
import { buildProfile, streamAsset } from "./institution";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

async function findPublicTenant(c: any, slug: string) {
  return first<any>(
    c.env.DB,
    "SELECT * FROM tenants WHERE slug = ? AND is_public_listing = 1 AND public_page_status = 'published' AND status NOT IN ('suspended','cancelled')",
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

function publicAsset(a: any) {
  return {
    id: a.id,
    kind: a.kind,
    url: `/api/public/media/${a.id}`,
    fileName: a.file_name,
    mimeType: a.mime_type,
    sizeBytes: a.size_bytes,
    width: a.width,
    height: a.height,
    category: a.category,
    caption: a.caption,
    description: a.description,
    altText: a.alt_text,
    sortOrder: a.sort_order,
    isCover: a.is_cover === 1,
  };
}

export async function loadPublicMedia(db: D1Database, tenantId: string) {
  const rows = await all<any>(
    db,
    "SELECT * FROM tenant_media_assets WHERE tenant_id = ? ORDER BY CASE WHEN kind = 'gallery' THEN 1 ELSE 0 END, sort_order, created_at",
    [tenantId],
  );
  return rows.map(publicAsset);
}

export function publicSchool(row: any, media: any[], announcements: any[] = []) {
  const profile = buildProfile(row, []);
  const byKind = (kind: string) => media.find((m) => m.kind === kind) || null;
  const gallery = media.filter((m) => m.kind === "gallery");
  const admissions = profile.admissions;
  const applyUrl = row.admissions_open === 1 ? `/schools/${row.slug}/apply` : null;
  const externalApply = admissions.applicationUrl || null;
  let cta: { type: string; label: string; href: string | null } = { type: "none", label: "", href: null };
  if (admissions.ctaType === "apply") {
    const href = applyUrl || externalApply;
    cta = { type: "apply", label: admissions.ctaLabel || "Apply for admission", href };
  } else if (admissions.ctaType === "request_info" || admissions.ctaType === "contact_admissions") {
    cta = {
      type: admissions.ctaType,
      label: admissions.ctaLabel || (admissions.ctaType === "request_info" ? "Request information" : "Contact admissions"),
      href: "#enquiry",
    };
  } else if (admissions.ctaType === "visit") {
    cta = { type: "visit", label: admissions.ctaLabel || "Visit our institution", href: admissions.ctaUrl || "#contact" };
  }

  const logo = byKind("logo");
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    shortName: row.short_name || null,
    tagline: row.brand_tagline || null,
    motto: row.brand_motto || null,
    branding: {
      tagline: row.brand_tagline || "",
      motto: row.brand_motto || "",
      primaryColor: profile.branding.primaryColor,
      secondaryColor: profile.branding.secondaryColor,
      accentColor: profile.branding.accentColor,
      fontPreference: profile.branding.fontPreference,
      logoPresentation: profile.branding.logoPresentation,
      headerStyle: profile.branding.headerStyle,
      logo: byKind("logo"),
      altLogo: byKind("alt_logo"),
      emblem: byKind("emblem"),
      favicon: byKind("favicon"),
      cover: byKind("cover"),
      background: byKind("background"),
      logoUrl: logo?.url || null,
    },
    general: profile.general,
    about: profile.about,
    academics: profile.academics,
    admissions: { ...admissions, prospectus: byKind("prospectus") },
    social: profile.social,
    gallery,
    page: {
      status: profile.page.status,
      sections: profile.page.sections,
      hiddenSections: profile.page.hiddenSections,
      publishedAt: profile.page.publishedAt,
      customDomain: row.custom_domain || null,
    },
    cta,
    // Backwards-compatible fields used by the directory and older clients.
    customDomain: row.custom_domain || null,
    description: profile.about.shortIntro || row.public_description || null,
    contactEmail: row.official_email || row.public_contact_email || null,
    contactPhone: row.official_phone || row.public_contact_phone || null,
    address: row.physical_address || row.public_address || null,
    country: row.public_country || null,
    region: row.public_region || null,
    district: row.public_district || null,
    institutionType: row.institution_type || "other",
    institutionCategory: row.institution_category || "school",
    admissionsOpen: row.admissions_open === 1,
    announcements,
  };
}

// Public institution search — only published, opted-in institutions.
app.get("/schools", async (c) => {
  const q = (c.req.query("q") || "").trim();
  const type = c.req.query("type") || "";
  const category = c.req.query("category") || "";
  const country = c.req.query("country") || "";
  const region = c.req.query("region") || "";
  const district = c.req.query("district") || "";
  const admissionsOpen = c.req.query("admissionsOpen");

  let sql = "SELECT * FROM tenants WHERE is_public_listing = 1 AND public_page_status = 'published' AND status NOT IN ('suspended','cancelled')";
  const params: any[] = [];

  if (q) {
    sql += " AND (name LIKE ? OR short_name LIKE ? OR public_description LIKE ?)";
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (type) {
    sql += " AND institution_type = ?";
    params.push(type);
  }
  if (category) {
    sql += " AND institution_category = ?";
    params.push(category);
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
  let logoRows: any[] = [];
  if (rows.length) {
    const placeholders = rows.map(() => "?").join(",");
    logoRows = await all<any>(
      c.env.DB,
      `SELECT id, tenant_id FROM tenant_media_assets WHERE kind = 'logo' AND tenant_id IN (${placeholders})`,
      rows.map((r) => r.id),
    );
  }
  const logoByTenant = new Map(logoRows.map((r) => [r.tenant_id, `/api/public/media/${r.id}`]));

  const schools = rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    shortName: r.short_name || null,
    tagline: r.brand_tagline || null,
    branding: {
      primaryColor: r.brand_primary || "#092C70",
      secondaryColor: r.brand_secondary || "#0753C8",
      accentColor: r.brand_accent || "#F9B900",
      logoUrl: logoByTenant.get(r.id) || null,
    },
    description: r.public_description,
    contactEmail: r.official_email || r.public_contact_email,
    contactPhone: r.official_phone || r.public_contact_phone,
    address: r.physical_address || r.public_address,
    country: r.public_country,
    region: r.public_region,
    district: r.public_district,
    institutionType: r.institution_type,
    institutionCategory: r.institution_category || "school",
    admissionsOpen: r.admissions_open === 1,
  }));

  return c.json({ schools });
});

// Public institution landing page data — published institutions only.
app.get("/schools/:slug", async (c) => {
  const slug = c.req.param("slug");
  const row = await findPublicTenant(c, slug);
  if (!row) return c.json({ error: "not found" }, 404);

  const [media, announcements] = await Promise.all([
    loadPublicMedia(c.env.DB, row.id),
    all<any>(
      c.env.DB,
      "SELECT id, title, body, audience, published_at FROM announcements WHERE tenant_id = ? AND audience = 'public' ORDER BY published_at DESC LIMIT 10",
      [row.id],
    ),
  ]);

  return c.json({ school: publicSchool(row, media, announcements) });
});

// Public media streaming. Draft or unpublished pages never expose their media.
app.get("/media/:id", async (c) => {
  const asset = await first<any>(
    c.env.DB,
    `SELECT a.* FROM tenant_media_assets a
       JOIN tenants t ON t.id = a.tenant_id
      WHERE a.id = ? AND t.is_public_listing = 1 AND t.public_page_status = 'published' AND t.status NOT IN ('suspended','cancelled')`,
    [c.req.param("id")],
  );
  if (!asset) return c.json({ error: "not found" }, 404);
  const obj = await c.env.FILES.get(asset.r2_key);
  if (!obj) return c.json({ error: "not found" }, 404);
  return streamAsset(asset, obj, true);
});

// Public admission intakes for an institution.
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

// Public LMS catalogue for an institution (explicitly marked public only).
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

// Public enquiry to an institution.
app.post("/schools/:slug/inquiries", async (c) => {
  const tenant = await findPublicTenant(c, c.req.param("slug"));
  if (!tenant) return c.json({ error: "not found" }, 404);

  const ip = await hashIdentifier(c.env.JWT_SECRET, "ip", clientIp(c.req.raw));
  const limit = await rateLimit(c.env.DB, `inquiry:ip:${ip}`, 10, 60 * 60 * 1000);
  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSeconds));
    return c.json({ error: "too many attempts", retryAfter: limit.retryAfterSeconds }, 429);
  }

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
