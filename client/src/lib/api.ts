import { watchedFetch } from "./faults";

const BASE = "/api";

export function getToken(): string | null {
  return localStorage.getItem("aidomex_token");
}
export function setToken(t: string | null) {
  if (t) localStorage.setItem("aidomex_token", t);
  else localStorage.removeItem("aidomex_token");
}
/**
 * The active school belongs to this browser tab. Another tab may work in another
 * school, and must not change where this one reads and writes.
 */
let activeSlug: string | null = sessionStorage.getItem("aidomex_tenant") ?? localStorage.getItem("aidomex_tenant");
export function getTenantSlug(): string | null {
  return activeSlug || null;
}
export function setTenantSlug(s: string | null) {
  activeSlug = s;
  sessionStorage.setItem("aidomex_tenant", s || "");
  // Remembered for the next tab.
  if (s) localStorage.setItem("aidomex_tenant", s);
  else localStorage.removeItem("aidomex_tenant");
}

/** Sent when the server no longer accepts the session, so the app can ask to sign in again. */
export const SESSION_ENDED = "bigschools:session-ended";

export async function api(path: string, opts: RequestInit = {}) {
  const headers: Record<string, string> = { "Content-Type": "application/json", ...(opts.headers as any) };
  const tok = getToken();
  if (tok) headers.Authorization = `Bearer ${tok}`;
  const tenant = getTenantSlug();
  if (tenant) headers["X-Tenant-Slug"] = tenant;
  const res = await watchedFetch(BASE + path, { ...opts, headers });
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
      data?: any;
    };
    err.status = res.status;
    err.code = data?.code;
    err.retryAfter = data?.retryAfter;
    err.data = data;
    if (res.status === 401 && data?.error === "unauthorized" && tok && tok === getToken()) {
      setToken(null);
      window.dispatchEvent(new Event(SESSION_ENDED));
    }
    throw err;
  }
  return data;
}

/**
 * For pages that show several sections at once: a section this person may not
 * see is simply empty, instead of failing the whole page. Other errors still show.
 */
export async function apiAllowed(path: string): Promise<any> {
  try { return await api(path); }
  catch (e: any) { if (e?.status === 403) return {}; throw e; }
}

export async function apiForm(path: string, form: FormData) {
  const headers: Record<string, string> = {};
  const tok = getToken();
  if (tok) headers.Authorization = `Bearer ${tok}`;
  const tenant = getTenantSlug();
  if (tenant) headers["X-Tenant-Slug"] = tenant;
  const res = await watchedFetch(BASE + path, { method: "POST", body: form, headers });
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
  const res = await watchedFetch(BASE + path, { headers });
  if (!res.ok) throw new Error("Could not load media");
  return res.blob();
}
