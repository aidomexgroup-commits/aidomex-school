import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { z } from "zod";
import { all, first, newId, now, run } from "../lib/db";
import { audit } from "../lib/audit";
import { clientIp, hashIdentifier, rateLimit } from "../lib/otp";
import { pendingLegalDocs, recordLegalAcceptance, validateLegalAcceptance, type AcceptanceInput } from "../lib/legal";
import { menuFor, viewsFor } from "../lib/menu";
import { setupDeadline } from "../lib/mfa";
import { mailboxAccess } from "../lib/school-email";
import { schoolIsClosed } from "../middleware/auth";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

/**
 * Menu, role and school branding for the signed-in person. Without an active
 * membership no school detail is returned, not even that the school exists.
 */
app.get("/menu", async (c) => {
  const user = c.get("user")!;
  const tenant = c.get("tenant");
  const access = c.get("access");
  c.header("Cache-Control", "private, no-store");
  if (!tenant || !access) {
    const reason = !tenant ? "no_school" : schoolIsClosed(tenant.status) ? "school_unavailable" : "no_active_membership";
    return c.json({ menu: menuFor(null, { mailbox: false }), role: null, views: [], school: null, reason });
  }
  const setupBy = await setupDeadline(c.env.DB, user, access);
  if (setupBy && setupBy <= now()) return c.json({ menu: menuFor(null, { mailbox: false }), role: null, views: [], school: null, reason: "two_step_required" });
  const [mail, row, logo] = await Promise.all([
    mailboxAccess(c.env.DB, user.id, tenant.tenantId, access.membershipRole),
    first<any>(c.env.DB, "SELECT branding_json, brand_primary, brand_secondary, brand_accent FROM tenants WHERE id = ?", [tenant.tenantId]),
    first<any>(c.env.DB, "SELECT id FROM tenant_media_assets WHERE tenant_id = ? AND kind = 'logo' LIMIT 1", [tenant.tenantId]),
  ]);
  let legacy: any = {};
  try { legacy = JSON.parse(row?.branding_json || "{}") || {}; } catch { /* keep defaults */ }
  const facts = { mailbox: mail.manage || mail.departmentIds.size > 0 };
  return c.json({
    menu: menuFor(access, facts),
    views: viewsFor(access, facts),
    role: access.membershipRole,
    school: {
      name: tenant.name,
      slug: tenant.slug,
      logoId: logo?.id || null,
      primaryColor: row?.brand_primary || legacy.primaryColor || null,
      secondaryColor: row?.brand_secondary || legacy.secondaryColor || null,
      accentColor: row?.brand_accent || legacy.accentColor || null,
    },
    // Until when two-step sign-in must be set up. Empty when there is nothing to do.
    twoStepBy: setupBy,
    reason: null,
  });
});

/** The caller's own schools, for the switcher. Only active memberships of open schools. */
app.get("/schools", async (c) => {
  const rows = await all<any>(
    c.env.DB,
    `SELECT t.slug, t.name, m.role,
            EXISTS (SELECT 1 FROM guardians g WHERE g.tenant_id = m.tenant_id AND g.user_id = m.user_id AND g.link_status = 'approved') AS has_child
       FROM memberships m JOIN tenants t ON t.id = m.tenant_id
      WHERE m.user_id = ? AND m.status = 'active' AND t.status NOT IN ('suspended','cancelled')
      ORDER BY t.name`,
    [c.get("user")!.id],
  );
  c.header("Cache-Control", "private, no-store");
  return c.json({
    schools: rows.map((r) => ({
      slug: r.slug,
      name: r.name,
      roles: r.has_child && !["parent", "student"].includes(r.role) ? [r.role, "parent"] : [r.role],
    })),
  });
});

/** At most one email a day for each school, whatever the number of requests. */
async function tellAdministrators(env: Env, school: { id: string; name: string }) {
  if (!(await rateLimit(env.DB, `parent-request:mail:${school.id}`, 1, 24 * 60 * 60 * 1000)).allowed) return;
  const admins = await all<any>(
    env.DB,
    "SELECT u.email FROM memberships m JOIN platform_users u ON u.id = m.user_id WHERE m.tenant_id = ? AND m.role IN ('owner','admin') AND m.status = 'active' AND u.status = 'active' LIMIT 5",
    [school.id],
  );
  for (const { email } of admins) {
    try { await env.NOTIFICATIONS.send({ type: "access_update", to: email, kind: "request_waiting", schoolName: school.name, path: "/people" }); }
    catch (error: any) { console.error("access email not queued", { kind: "request_waiting", name: error?.name || "unknown" }); }
  }
}

const parentRequestSchema = z.object({
  schoolSlug: z.string().trim().min(1).max(63),
  childReference: z.string().trim().min(2).max(60),
  childName: z.string().trim().min(2).max(120),
  parentName: z.string().trim().min(2).max(120),
  relationship: z.enum(["mother", "father", "guardian", "other"]),
  phone: z.string().trim().max(40).optional(),
});

/**
 * Asks a school to link the caller to a child. The reference is not looked up
 * here: the reply, and the time it takes, is the same whether or not the child
 * exists, is already linked, or was asked for before.
 */
app.post("/parent-requests", async (c) => {
  const user = c.get("user")!;
  const ipHash = await hashIdentifier(c.env.JWT_SECRET, "ip", clientIp(c.req.raw));
  for (const [key, max] of [[`parent-request:user:${user.id}`, 10], [`parent-request:ip:${ipHash}`, 40]] as const) {
    const limit = await rateLimit(c.env.DB, key, max, 24 * 60 * 60 * 1000);
    if (!limit.allowed) {
      c.header("Retry-After", String(limit.retryAfterSeconds));
      return c.json({ error: "too many requests", retryAfter: limit.retryAfterSeconds }, 429);
    }
  }
  const body = await c.req.json().catch(() => null);
  const parsed = parentRequestSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "please fill in every required field" }, 400);
  const d = parsed.data;
  // Somebody new accepts the documents together with the first request.
  const pending = await pendingLegalDocs(c.env.DB, user.id, null);
  let accepted: AcceptanceInput[] = [];
  if (pending.length) {
    const legal = validateLegalAcceptance(body, pending.map((p) => p.id));
    if (!legal.ok) return c.json({ error: legal.error, code: "LEGAL_ACCEPTANCE_REQUIRED", missing: legal.missing }, 400);
    accepted = legal.accepted;
  }
  const school = await first<any>(c.env.DB, "SELECT id, name, status FROM tenants WHERE slug = ?", [d.schoolSlug]);
  if (!school || schoolIsClosed(school.status)) return c.json({ error: "school not found" }, 404);
  if (accepted.length) {
    await recordLegalAcceptance(c.env.DB, { userId: user.id, tenantId: null, documents: accepted, method: "parent_access_request", sessionId: c.get("sessionId") || null });
  }

  const id = newId("par");
  const saved = await run(
    c.env.DB,
    `INSERT INTO parent_access_requests (id, tenant_id, user_id, child_reference, child_name, parent_name, relationship, phone, created_at)
     VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING`,
    [id, school.id, user.id, d.childReference, d.childName, d.parentName, d.relationship, d.phone || null, now()],
  );
  if (saved.meta?.changes) {
    await audit(c.env, { tenantId: school.id, actorUserId: user.id, action: "parent_access.requested", targetType: "parent_access_request", targetId: id });
    await tellAdministrators(c.env, school);
  }
  return c.json({ ok: true, message: "Your request was sent. The school will check it and decide." }, 202);
});

/** The caller's own requests, as they typed them, with the school's decision. */
app.get("/parent-requests", async (c) => {
  const rows = await all<any>(
    c.env.DB,
    `SELECT r.id, t.slug AS schoolSlug, t.name AS schoolName, r.child_reference AS childReference, r.child_name AS childName, r.created_at AS createdAt,
            CASE WHEN r.status = 'approved' AND NOT EXISTS (SELECT 1 FROM guardians g WHERE g.id = r.guardian_id AND g.link_status = 'approved') THEN 'ended' ELSE r.status END AS status
       FROM parent_access_requests r JOIN tenants t ON t.id = r.tenant_id
      WHERE r.user_id = ? ORDER BY r.created_at DESC LIMIT 50`,
    [c.get("user")!.id],
  );
  c.header("Cache-Control", "private, no-store");
  return c.json({ requests: rows, legalPending: await pendingLegalDocs(c.env.DB, c.get("user")!.id, null) });
});

export default app;
