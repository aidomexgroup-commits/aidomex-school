import type { Context } from "hono";
import type { Env, AppVariables, AuthUser, Membership } from "../types";
import { verifyToken } from "../lib/auth";
import { isSessionActive } from "../lib/session";
import { first } from "../lib/db";
import { effectiveRoleCodes, hasAnyPermission } from "../lib/permissions";

export async function hasPermission(db: D1Database, role: string, permission: string): Promise<boolean> {
  const row = await first(db, "SELECT 1 as ok FROM role_permissions WHERE role=? AND permission=?", [role, permission]);
  return !!row;
}

export function requirePermission(...perms: string[]) {
  return async (c: Context<{ Bindings: Env; Variables: AppVariables }>) => {
    const user = c.get("user");
    const membership = c.get("membership");
    const tenant = c.get("tenant");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    if (user.isPlatformAdmin && !tenant) return null;
    if (!membership) return c.json({ error: "forbidden" }, 403);
    const roles = await effectiveRoleCodes(c.env.DB, membership.tenantId, user.id, membership.role);
    for (const p of perms) {
      if (await hasAnyPermission(c.env.DB, membership.tenantId, roles, p)) return null;
    }
    if (user.isPlatformAdmin) return null;
    return c.json({ error: "forbidden" }, 403);
  };
}

export async function authMiddleware(c: Context<{ Bindings: Env; Variables: AppVariables }>, next: any) {
  const auth = c.req.header("authorization");
  if (!auth || !auth.startsWith("Bearer ")) {
    c.set("user", null);
    c.set("membership", null);
    c.set("sessionId", null);
    await next();
    return;
  }
  const token = auth.slice(7);
  const payload = await verifyToken(c.env, token);
  if (!payload) {
    c.set("user", null);
    c.set("membership", null);
    c.set("sessionId", null);
    await next();
    return;
  }

  // Tokens issued by passwordless sign-in carry a session id. A revoked or
  // expired session stops working even though the JWT itself is still valid.
  // Legacy password tokens have no session id and keep working until they expire.
  const sid = typeof payload.sid === "string" && payload.sid ? payload.sid : null;
  if (sid && !(await isSessionActive(c.env, sid))) {
    c.set("user", null);
    c.set("membership", null);
    c.set("sessionId", null);
    await next();
    return;
  }
  c.set("sessionId", sid);

  const user: AuthUser = {
    id: payload.sub as string,
    email: payload.email as string,
    fullName: payload.name as string,
    isPlatformAdmin: !!payload.platformAdmin,
  };
  c.set("user", user);

  const tenant = c.get("tenant");
  if (tenant && !user.isPlatformAdmin) {
    const m = await first<any>(c.env.DB, "SELECT role FROM memberships WHERE tenant_id = ? AND user_id = ? AND status='active'", [tenant.tenantId, user.id]);
    if (m) {
      c.set("membership", { tenantId: tenant.tenantId, role: m.role });
    } else {
      c.set("membership", null);
      // Tenant-scoped access requires an active membership. This is the single
      // choke point that prevents any authenticated user from reading another
      // school's data by setting X-Tenant-Slug. The parent/student portal is the
      // one exception: it authorises each record through guardian linkage.
      if (!c.req.path.startsWith("/api/portal")) {
        return c.json({ error: "forbidden: no active membership for this school" }, 403);
      }
    }
  } else {
    c.set("membership", null);
  }
  await next();
}

export function requireAuth(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  return null;
}

export function requireRole(...roles: string[]) {
  return (c: Context<{ Bindings: Env; Variables: AppVariables }>) => {
    const user = c.get("user");
    const membership = c.get("membership");
    const tenant = c.get("tenant");
    if (!user) return c.json({ error: "unauthorized" }, 401);
    if (user.isPlatformAdmin && !tenant) return null; // platform scope
    if (!membership) return c.json({ error: "forbidden" }, 403);
    if (!roles.includes(membership.role) && !user.isPlatformAdmin) return c.json({ error: "forbidden" }, 403);
    return null;
  };
}

export function requireTenant(c: Context<{ Bindings: Env; Variables: AppVariables }>) {
  const tenant = c.get("tenant");
  if (!tenant) return c.json({ error: "tenant not resolved" }, 400);
  return null;
}
