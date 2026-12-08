import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { hashPassword, verifyPassword, signToken } from "../lib/auth";
import { hashToken } from "../lib/workforce";
import { roleMembershipRole } from "../lib/permissions";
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

const acceptInvitationSchema = z.object({
  token: z.string().min(16),
  password: z.string().min(8),
  fullName: z.string().min(2).max(120).optional(),
});

// Public: invitation acceptance. The raw token is only ever known to the invitee.
app.post("/accept-invitation", async (c) => {
  const parsed = acceptInvitationSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid input", details: parsed.error.flatten() }, 400);
  const { token, password, fullName } = parsed.data;
  const tokenHash = await hashToken(token);
  const invite = await first<any>(c.env.DB, "SELECT * FROM staff_invitations WHERE token_hash = ?", [tokenHash]);
  if (!invite) return c.json({ error: "invalid invitation" }, 404);
  if (invite.status !== "pending") return c.json({ error: "invitation is no longer valid" }, 409);
  if (new Date(invite.expires_at).getTime() < Date.now()) {
    await run(c.env.DB, "UPDATE staff_invitations SET status='expired' WHERE id=?", [invite.id]);
    return c.json({ error: "invitation has expired" }, 410);
  }
  const tenant = await first<any>(c.env.DB, "SELECT id, slug, name FROM tenants WHERE id = ?", [invite.tenant_id]);
  if (!tenant) return c.json({ error: "school not found" }, 404);

  let user = await first<any>(c.env.DB, "SELECT id, email, full_name, is_platform_admin FROM platform_users WHERE email = ?", [invite.email.toLowerCase()]);
  if (!user) {
    const userId = newId("usr");
    await run(c.env.DB, "INSERT INTO platform_users (id, email, password_hash, full_name, is_platform_admin) VALUES (?,?,?,?,0)",
      [userId, invite.email.toLowerCase(), await hashPassword(password), fullName || invite.email.split("@")[0]]);
    user = { id: userId, email: invite.email.toLowerCase(), full_name: fullName || invite.email.split("@")[0] };
  } else {
    const ok = await verifyPassword(password, (await first<any>(c.env.DB, "SELECT password_hash FROM platform_users WHERE id = ?", [user.id]))?.password_hash || "");
    if (!ok) return c.json({ error: "an account with this email already exists; sign in with its password" }, 409);
  }

  const membershipRole = invite.role_code
    ? await roleMembershipRole(c.env.DB, invite.tenant_id, invite.role_code)
    : "staff";
  const membership = await first<any>(c.env.DB, "SELECT id FROM memberships WHERE tenant_id=? AND user_id=?", [invite.tenant_id, user.id]);
  if (membership) await run(c.env.DB, "UPDATE memberships SET role=?, status='active' WHERE id=?", [membershipRole, membership.id]);
  else await run(c.env.DB, "INSERT INTO memberships (id, tenant_id, user_id, role, status) VALUES (?,?,?,?,?)", [newId("mem"), invite.tenant_id, user.id, membershipRole, "active"]);

  if (invite.staff_id) {
    await run(c.env.DB, "UPDATE staff SET user_id=?, status='active', onboarding_status='active' WHERE tenant_id=? AND id=?", [user.id, invite.tenant_id, invite.staff_id]);
  }
  await run(c.env.DB, "UPDATE staff_invitations SET status='accepted', accepted_at=? WHERE id=?", [new Date().toISOString(), invite.id]);
  await run(c.env.DB, "INSERT INTO audit_logs (id, tenant_id, actor_user_id, action, target_type, target_id) VALUES (?,?,?,?,?,?)",
    [newId("aud"), invite.tenant_id, user.id, "staff.invitation_accepted", "staff_invitation", invite.id]);

  const jwt = await signToken(c.env, {
    sub: user.id, email: user.email, name: user.full_name,
    platformAdmin: false, tenantId: tenant.slug,
  }, "7d");
  return c.json({ token: jwt, user: { id: user.id, email: user.email, name: user.full_name }, tenant }, 200);
});

app.get("/me", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const tenant = c.get("tenant");
  const membership = c.get("membership");
  return c.json({ user, tenant, membership });
});

export default app;
