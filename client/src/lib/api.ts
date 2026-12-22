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
  if (!res.ok) {
    // Carry the machine-readable reason so callers can give actionable advice
    // without parsing prose.
    const err = new Error(data?.error || res.statusText) as Error & {
      status?: number;
      code?: string;
      retryAfter?: number;
    };
    err.status = res.status;
    err.code = data?.code;
    err.retryAfter = data?.retryAfter;
    throw err;
  }
  return data;
}

export async function apiForm(path: string, form: FormData) {
  const headers: Record<string, string> = {};
  const tok = getToken();
  if (tok) headers.Authorization = `Bearer ${tok}`;
  const tenant = getTenantSlug();
  if (tenant) headers["X-Tenant-Slug"] = tenant;
  const res = await fetch(BASE + path, { method: "POST", body: form, headers });
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const err = new Error(data?.error || res.statusText) as Error & { status?: number; code?: string };
    err.status = res.status;
    err.code = data?.code;
    throw err;
  }
  return data;
}

export async function apiBlob(path: string): Promise<Blob> {
  const headers: Record<string, string> = {};
  const tok = getToken();
  if (tok) headers.Authorization = `Bearer ${tok}`;
  const tenant = getTenantSlug();
  if (tenant) headers["X-Tenant-Slug"] = tenant;
  const res = await fetch(BASE + path, { headers });
  if (!res.ok) throw new Error("Could not load media");
  return res.blob();
}
