import type { Context } from "hono";
import type { Env, AppVariables } from "../types";
import { verifyToken } from "../lib/auth";
import { first } from "../lib/db";
import { can, loadAccess } from "../lib/access";
import { loadPlatform } from "../lib/platform";

type Ctx = Context<{ Bindings: Env; Variables: AppVariables }>;

/** Schools in these states are closed to their members until reopened. */
const CLOSED_SCHOOL = new Set(["suspended", "cancelled"]);
export function schoolIsClosed(status: string | null | undefined): boolean {
  return CLOSED_SCHOOL.has(String(status || ""));
}

/**
 * Works out who is calling. It never refuses a request: `accessControl` does
 * that, from one list of rules. Everything except the user id comes from the
 * database, so a disabled account, an ended session, a role change or a
 * suspension takes effect at the next request.
 */
export async function authMiddleware(c: Ctx, next: any) {
  c.set("user", null);
  c.set("membership", null);
  c.set("access", null);
  c.set("sessionId", null);
  c.set("mfaMethod", null);
  c.set("platform", null);

  const auth = c.req.header("authorization");
  const payload = auth?.startsWith("Bearer ") ? await verifyToken(c.env, auth.slice(7)) : null;
  // A token without a session id cannot be revoked, so it is not accepted.
  const sid = payload && typeof payload.sid === "string" ? payload.sid : null;
  if (!payload || !sid) return next();

  const row = await first<any>(
    c.env.DB,
    `SELECT u.id, u.email, u.full_name, u.limited_at, u.mfa_enabled, s.mfa_method
       FROM auth_sessions s JOIN platform_users u ON u.id = s.user_id
      WHERE s.id = ? AND s.user_id = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND u.status = 'active'`,
    [sid, payload.sub as string, new Date().toISOString()],
  );
  if (!row) return next();
  // The second layer behind the sign-in: with two-step on, a session that never
  // had the second step is no session.
  if (row.mfa_enabled && !row.mfa_method) return next();
  c.set("sessionId", sid);
  c.set("mfaMethod", row.mfa_method || null);
  // The cookie counts only together with the sign-in it was opened from.
  const platform = await loadPlatform(c);
  if (platform && platform.userId === row.id && platform.authSessionId === sid) c.set("platform", platform);
  c.set("user", { id: row.id, email: row.email, fullName: row.full_name, isPlatformAdmin: !!c.get("platform"), limited: !!row.limited_at, twoStep: !!row.mfa_enabled });

  const tenant = c.get("tenant");
  if (tenant && !schoolIsClosed(tenant.status)) {
    const m = await first<any>(
      c.env.DB,
      "SELECT role FROM memberships WHERE tenant_id = ? AND user_id = ? AND status = 'active'",
      [tenant.tenantId, row.id],
    );
    if (m) {
      c.set("membership", { tenantId: tenant.tenantId, role: m.role });
      c.set("access", await loadAccess(c.env.DB, tenant.tenantId, row.id, m.role));
    }
  }
  await next();
}

export function requireAuth(c: Ctx) {
  return c.get("user") ? null : c.json({ error: "unauthorized" }, 401);
}

export function requireTenant(c: Ctx) {
  return c.get("tenant") ? null : c.json({ error: "tenant not resolved" }, 400);
}

/** Second layer behind `accessControl`, kept next to the code it protects. */
export function requirePermission(...perms: string[]) {
  return async (c: Ctx) => {
    if (!c.get("user")) return c.json({ error: "unauthorized" }, 401);
    return can(c.get("access"), ...perms) ? null : c.json({ error: "forbidden" }, 403);
  };
}

export function requireRole(...roles: string[]) {
  return (c: Ctx) => {
    if (!c.get("user")) return c.json({ error: "unauthorized" }, 401);
    const membership = c.get("membership");
    return membership && roles.includes(membership.role) ? null : c.json({ error: "forbidden" }, 403);
  };
}
