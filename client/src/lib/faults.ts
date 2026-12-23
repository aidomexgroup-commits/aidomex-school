import { pagePattern, scrubMessage, scrubSource } from "../../../shared/rum.js";
import { choice } from "./measureChoice";

declare const __RELEASE__: string;
export const RELEASE = typeof __RELEASE__ === "string" ? __RELEASE__ : "dev";

/**
 * Remembers the last error of this tab, so that a person can add its reference
 * to a ticket. It leaves the device only with that ticket, or when the person
 * agreed to measuring.
 */
export type FaultEvent =
  | { kind: "error"; page: string; name: string; message: string; source: string; ref: string }
  | { kind: "api"; page: string; route: string; status: number; duration: number; ref: string };
export type Fault = { at: number; event: FaultEvent };
const KEY = "bs_last_error";

type Watcher = { fault: (event: FaultEvent) => void; call: (call: Call & { page: string; ref?: string }) => void };
let watcher: Watcher | null = null;
// Measuring loads after the page. What happens before that waits here, and only
// for people who agreed.
let early: ((w: Watcher) => void)[] = [];
export function watch(w: Watcher) { watcher = w; early.splice(0).forEach((tell) => tell(w)); }
function report(tell: (w: Watcher) => void) {
  if (watcher) tell(watcher); else if (early.length < 100 && choice() === "yes") early.push(tell);
}

const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const newRef = () => `E-${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => LETTERS[b % 32]).join("")}`;

function keep(event: FaultEvent) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), event } satisfies Fault)); } catch { /* full or blocked */ }
  report((w) => w.fault(event));
}
export function lastFault(): Fault | null {
  try {
    const f = JSON.parse(sessionStorage.getItem(KEY) || "null") as Fault | null;
    return f && Date.now() - f.at < 60 * 60 * 1000 ? f : null;
  } catch { return null; }
}
export function forgetFault() { try { sessionStorage.removeItem(KEY); } catch { /* nothing to forget */ } }

let recent = "";
let count = 0;
/** Returns the reference, or "" when this is not a fault of the program. */
export function recordError(error: unknown): string {
  try {
    const e = error as any;
    // Refused and failed requests are ordinary answers, counted where they happen.
    if (!e || typeof e !== "object" || typeof e.status === "number" || e.name === "AbortError" || /failed to fetch|networkerror|load failed/i.test(String(e.message))) return "";
    const name = String(e.name || "Error");
    const page = pagePattern(location.pathname);
    if (page === "other") return "";
    const event = { kind: "error" as const, page, name, message: scrubMessage(name, e.message), source: scrubSource(e.stack), ref: newRef() };
    // An error in a loop is one error.
    const same = `${event.page}|${name}|${event.message}|${event.source}`;
    if (same === recent) return lastFault()?.event.ref || "";
    if (++count > 20) return "";
    recent = same;
    keep(event);
    return event.ref;
  } catch { return ""; }
}

export type Call = { route: string; status: number; duration: number };

/** fetch, and a note of how it went. It never changes the answer or the error. */
export async function watchedFetch(url: string, init: RequestInit): Promise<Response> {
  const start = performance.now();
  const note = (status: number, route: string | null) => {
    try {
      const method = (init.method || "GET").toUpperCase();
      const call: Call = { route: route || `${method} /api/${url.split("/")[2]?.split(/[?#]/)[0] || ""}`, status, duration: Math.round(performance.now() - start) };
      const failed = status === 0 || status >= 500;
      const ref = failed ? newRef() : undefined;
      if (failed) keepCall(call, ref!);
      const page = pagePattern(location.pathname);
      report((w) => w.call({ ...call, page, ref }));
    } catch { /* measuring must not disturb the page */ }
  };
  try {
    const res = await fetch(url, init);
    note(res.status, res.headers.get("X-Route"));
    return res;
  } catch (error) {
    // Without a connection, or when the page is being left, this says nothing about us.
    if (navigator.onLine && document.visibilityState === "visible" && (error as any)?.name !== "AbortError") note(0, null);
    throw error;
  }
}
function keepCall(call: Call, ref: string) {
  const page = pagePattern(location.pathname);
  if (page === "other") return;
  // The person may be reading the reference of an error on the screen. A failed request must not replace it.
  const shown = lastFault();
  if (shown?.event.kind === "error" && Date.now() - shown.at < 5 * 60 * 1000) return;
  try { sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), event: { kind: "api", page, ...call, ref } } satisfies Fault)); } catch { /* full or blocked */ }
}

export function watchErrors() {
  window.addEventListener("error", (e) => { if (e.error) recordError(e.error); });
  window.addEventListener("unhandledrejection", (e) => { recordError(e.reason); });
}

/** Kind of device and browser family. Not the exact version or model. */
export function deviceInfo() {
  const ua = navigator.userAgent;
  const small = Math.min(screen.width, screen.height);
  const touch = navigator.maxTouchPoints > 0;
  const browser = /Edg/.test(ua) ? "Edge" : /OPR|Opera/.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox|FxiOS/.test(ua) ? "Firefox"
    : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "Other";
  return { release: RELEASE, browser, device: touch && small < 600 ? "phone" : touch && small < 1100 && /iPad|Android|Macintosh/.test(ua) ? "tablet" : "computer" };
}
