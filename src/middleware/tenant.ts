import type { Context } from "hono";
import type { Env, AppVariables, TenantContext } from "../types";
import { first } from "../lib/db";

export async function resolveTenant(c: Context<{ Bindings: Env; Variables: AppVariables }>): Promise<TenantContext | null> {
  const host = c.req.header("host") || "";
  // subdomain extraction: schoolslug.bigschools.space or schoolslug.localhost; www is no school
  let slug: string | null = null;
  const parts = host.split(".");
  if (parts.length >= 3) {
    slug = parts[0];
  }
  // Explicit tenant selection is always honoured. It is safe in production because
  // accessControl refuses every school route unless the signed-in user holds an
  // active membership here; an outsider cannot read another tenant.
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

  const row = await first<any>(c.env.DB, "SELECT id, slug, name, status, limited_at FROM tenants WHERE slug = ?", [slug]);
  if (!row) return null;
  return { tenantId: row.id, slug: row.slug, name: row.name, status: row.status, limited: !!row.limited_at };
}

export async function tenantMiddleware(c: Context<{ Bindings: Env; Variables: AppVariables }>, next: any) {
  const tenant = await resolveTenant(c);
  c.set("tenant", tenant);
  await next();
}
