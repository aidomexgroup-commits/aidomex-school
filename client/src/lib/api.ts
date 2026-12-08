const BASE = "/api";

export function getToken(): string | null {
  return localStorage.getItem("aidomex_token");
}
export function setToken(t: string | null) {
  if (t) localStorage.setItem("aidomex_token", t);
  else localStorage.removeItem("aidomex_token");
}
export function getTenantSlug(): string | null {
  return localStorage.getItem("aidomex_tenant");
}
export function setTenantSlug(s: string | null) {
  if (s) localStorage.setItem("aidomex_tenant", s);
  else localStorage.removeItem("aidomex_tenant");
}

export async function api(path: string, opts: RequestInit = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json", ...(opts.headers as any) };
  const tok = getToken();
  if (tok) headers.Authorization = `Bearer ${tok}`;
  const tenant = getTenantSlug();
  if (tenant) headers["X-Tenant-Slug"] = tenant;
  const res = await fetch(BASE + path, { ...opts, headers });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error(data?.error || res.statusText);
  return data;
}
