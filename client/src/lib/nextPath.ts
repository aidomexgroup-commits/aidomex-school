/**
 * Where to go after signing in. The address comes from the page's own URL, so
 * anybody can write anything in it: only a path inside BigSchools is accepted.
 */
export function safeNext(value: string | null | undefined): string | null {
  if (!value || value.length > 500 || !value.startsWith("/")) return null;
  // Browsers read "\" as "/" and drop tabs and line breaks, which can hide "//other.site".
  for (const ch of value) if (ch === "\\" || ch.charCodeAt(0) < 32) return null;
  const base = "https://inside.invalid";
  let url: URL;
  try { url = new URL(value, base); } catch { return null; }
  if (url.origin !== base || url.pathname.startsWith("//")) return null;
  // Returning to a sign-in page would only go round in a circle.
  if (/^\/(login|forgot-password|reset-password|api)(\/|$)|^\/schools\/[^/]+\/login\/?$/.test(url.pathname)) return null;
  return url.pathname + url.search + url.hash;
}

/** The sign-in page of a school, or the general one, remembering the page asked for. */
export function signInPath(slug: string | null | undefined, next?: string | null): string {
  const path = slug ? `/schools/${encodeURIComponent(slug)}/login` : "/login";
  const back = safeNext(next);
  return back && back !== "/home" ? `${path}?next=${encodeURIComponent(back)}` : path;
}

/** Turns a refused sign-in into something a person can act on. */
export function friendlyError(e: any): string {
  if (e?.status === 429 && e.retryAfter) {
    const minutes = Math.ceil(e.retryAfter / 60);
    return e.retryAfter <= 90
      ? `Please wait ${e.retryAfter} seconds, then try again.`
      : `Too many attempts. Please try again in about ${minutes >= 90 ? `${Math.round(minutes / 60)} hours` : `${minutes} minutes`}.`;
  }
  return e?.message || "Something went wrong. Please try again.";
}
