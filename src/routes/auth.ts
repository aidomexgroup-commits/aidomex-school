import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { hashPassword, verifyPassword, signToken } from "../lib/auth";
import { z } from "zod";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

import { normalizeSlug, isReserved, uniqueSuffix } from "../lib/slug";

// override: real implementation
async function uniqueSlugDb(db: D1Database, base: string): Promise<string> {
  let slug = base;
  let i = 1;
  while (true) {
    const row = await first(db, "SELECT id FROM tenants WHERE slug = ?", [slug]);
    if (!row) return slug;
    slug = `${base}${i++}`;
  }
}

const registerSchema = z.object({
  schoolName: z.string().min(2).max(120),
  adminName: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8),
});

app.post("/register-school", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input", details: parsed.error.flatten() }, 400);
  const { schoolName, adminName, email, password } = parsed.data;

  const existing = await first(c.env.DB, "SELECT id FROM platform_users WHERE email = ?", [email]);
  if (existing) return c.json({ error: "email already registered" }, 409);

  const base = normalizeSlug(schoolName);
  if (isReserved(base)) return c.json({ error: "school name reserved" }, 400);
  const slug = await uniqueSlugDb(c.env.DB, base);

  const tenantId = newId("ten");
  const userId = newId("usr");
  const pw = await hashPassword(password);

  await run(c.env.DB, "INSERT INTO tenants (id, slug, name, status) VALUES (?,?,?,?)", [tenantId, slug, schoolName, "trial"]);
  await run(c.env.DB, "INSERT INTO platform_users (id, email, password_hash, full_name, is_platform_admin) VALUES (?,?,?,?,0)", [userId, email, pw, adminName]);
  await run(c.env.DB, "INSERT INTO memberships (id, tenant_id, user_id, role, status) VALUES (?,?,?,?,?)", [newId("mem"), tenantId, userId, "owner", "active"]);
  // trial subscription on starter plan
  await run(c.env.DB, "INSERT INTO subscriptions (id, tenant_id, plan_id, status) VALUES (?,?,?,?)", [newId("sub"), tenantId, "plan_starter", "trial"]);

  const token = await signToken(c.env, { sub: userId, email, name: adminName, platformAdmin: false, tenantId: slug }, "7d");
  return c.json({ tenant: { id: tenantId, slug, name: schoolName }, user: { id: userId, email, name: adminName }, token, url: `https://${slug}.aidomex.com` }, 201);
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  tenantSlug: z.string().optional(),
});

app.post("/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const { email, password, tenantSlug } = parsed.data;

  const user = await first<any>(c.env.DB, "SELECT id, email, password_hash, full_name, is_platform_admin FROM platform_users WHERE email = ?", [email]);
  if (!user) return c.json({ error: "invalid credentials" }, 401);
  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) return c.json({ error: "invalid credentials" }, 401);

  let tenantSlugFinal: string | null = tenantSlug || null;
  if (!user.is_platform_admin) {
    // resolve from membership if not provided
    if (!tenantSlugFinal) {
      const m = await first<any>(c.env.DB, "SELECT t.slug FROM memberships m JOIN tenants t ON t.id=m.tenant_id WHERE m.user_id=? AND m.status='active' LIMIT 1", [user.id]);
      if (m) tenantSlugFinal = m.slug;
    }
  }

  const token = await signToken(c.env, {
    sub: user.id, email: user.email, name: user.full_name,
    platformAdmin: !!user.is_platform_admin, tenantId: tenantSlugFinal,
  }, "7d");
  return c.json({ user: { id: user.id, email: user.email, name: user.full_name, platformAdmin: !!user.is_platform_admin }, tenantSlug: tenantSlugFinal, token });
});

app.get("/me", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const tenant = c.get("tenant");
  const membership = c.get("membership");
  return c.json({ user, tenant, membership });
});

export default app;
