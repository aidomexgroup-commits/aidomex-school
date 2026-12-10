import type { Context } from "hono";
import type { Env, AppVariables, TenantContext } from "../types";
import { first } from "../lib/db";

export async function resolveTenant(c: Context<{ Bindings: Env; Variables: AppVariables }>): Promise<TenantContext | null> {
  const host = c.req.header("host") || "";
  // subdomain extraction: schoolslug.aidomex.com or schoolslug.localhost
  let slug: string | null = null;
  const parts = host.split(".");
  if (parts.length >= 3) {
    slug = parts[0];
  }
  // Explicit tenant selection is always honoured. It is safe in production because
  // authMiddleware still verifies an active membership for the authenticated user
  // before any tenant-scoped data is returned; an outsider cannot read another tenant.
  const headerSlug = c.req.header("x-tenant-slug");
  if (headerSlug) slug = headerSlug;
  const querySlug = c.env.ENVIRONMENT === "production" ? undefined : c.req.query("tenant");
  if (querySlug) slug = querySlug;

  if (!slug || slug === "www" || slug === "api" || slug === "admin") {
    // platform scope: maybe tenant from auth later; return null
    // but allow explicit slug via header/query only
    if (!headerSlug && !querySlug) return null;
  }
  if (!slug) return null;

  const row = await first<any>(c.env.DB, "SELECT id, slug, name, branding_json, custom_domain FROM tenants WHERE slug = ?", [slug]);
  if (!row) return null;
  return { tenantId: row.id, slug: row.slug, name: row.name };
}

export async function tenantMiddleware(c: Context<{ Bindings: Env; Variables: AppVariables }>, next: any) {
  const tenant = await resolveTenant(c);
  c.set("tenant", tenant);
  await next();
}
