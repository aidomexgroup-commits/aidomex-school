import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first } from "../lib/db";
import { z } from "zod";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// Public school search — only returns opted-in schools
app.get("/schools", async (c) => {
  const q = (c.req.query("q") || "").trim();
  const type = c.req.query("type") || "";
  const level = c.req.query("level") || "";
  const country = c.req.query("country") || "";
  const region = c.req.query("region") || "";
  const district = c.req.query("district") || "";
  const admissionsOpen = c.req.query("admissionsOpen");

  let sql = `SELECT id, slug, name, branding_json, custom_domain, public_description, public_contact_email, public_contact_phone, public_address, public_country, public_region, public_district, institution_type, admissions_open, is_public_listing FROM tenants WHERE is_public_listing = 1`;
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
  const row = await first<any>(c.env.DB, `SELECT id, slug, name, branding_json, custom_domain, public_description, public_contact_email, public_contact_phone, public_address, public_country, public_region, public_district, institution_type, admissions_open, is_public_listing FROM tenants WHERE slug = ? AND is_public_listing = 1`, [slug]);
  if (!row) return c.json({ error: "not found" }, 404);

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
  };

  return c.json({ school });
});

export default app;