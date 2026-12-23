import { pagePattern } from "../../../shared/rum.js";
import { deviceInfo, watch } from "./faults";
import { choice, dailyId, heldFor, isHeld, onChoice } from "./measureChoice";

/**
 * Measures page speed and faults. Loaded only after the page is ready and only
 * for people who agreed. Every step may fail without the page noticing.
 */
const SLOW_CALL_MS = 3000;
const MAX_EVENTS = 50;
type Event = Record<string, unknown>;

let started = false;
export function startMeasuring() {
  if (started) return;
  started = true;
  let queue: Event[] = [];
  let page = pagePattern(location.pathname);
  let firstPage = true;
  let lcp: number | null = null;
  let lcpDone = false;
  let calls = 0;
  let shifts: { value: number; at: number }[] = [];
  let cls = 0;
  const interactions = new Map<number, number>();
  // A page opened in a background tab is drawn late, which says nothing about speed.
  const hiddenAtStart = performance.getEntriesByType("visibility-state" as any).some((e: any) => e.name === "hidden" && e.startTime < 1000) || document.visibilityState === "hidden";

  const observe = (type: string, options: object, fn: (e: any) => void) => {
    try { new PerformanceObserver((list) => { try { list.getEntries().forEach(fn); } catch { /* skip */ } }).observe({ type, buffered: true, ...options } as any); } catch { /* not in this browser */ }
  };
  observe("largest-contentful-paint", {}, (e) => { if (!lcpDone) lcp = e.startTime; });
  // Movements count together while less than 1 second apart, for 5 seconds at most.
  observe("layout-shift", {}, (e) => {
    if (e.hadRecentInput) return;
    if (shifts.length && (e.startTime - shifts[shifts.length - 1].at > 1000 || e.startTime - shifts[0].at > 5000)) shifts = [];
    shifts.push({ value: e.value, at: e.startTime });
    cls = Math.max(cls, shifts.reduce((sum, s) => sum + s.value, 0));
  });
  const interaction = (e: any) => { if (e.interactionId) interactions.set(e.interactionId, Math.max(interactions.get(e.interactionId) || 0, e.duration)); };
  observe("event", { durationThreshold: 16 }, interaction);
  observe("first-input", {}, interaction);
  for (const type of ["keydown", "pointerdown"]) addEventListener(type, () => { lcpDone = true; }, { once: true, capture: true });

  const allowed = () => choice() === "yes" && heldFor() !== "student";
  const add = (event: Event) => { if (allowed() && event.page !== "other" && queue.length < 200) queue.push(event); };
  onChoice(() => { if (!allowed()) queue = []; });
  /** One row for the page that is being left, also when its tab is hidden and shown again. */
  let counted = false;
  const finishPage = () => {
    if (counted) return;
    counted = true;
    const slowest = [...interactions.values()].sort((a, b) => b - a);
    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    add({
      kind: "view", page, calls,
      inp: slowest.length ? slowest[Math.min(slowest.length - 1, Math.floor(slowest.length / 50))] : null,
      cls,
      // These belong to the first page only: later pages are drawn inside the same document.
      ...(firstPage && !hiddenAtStart ? { load: nav?.loadEventEnd || null, lcp } : {}),
    });
    firstPage = false; calls = 0; cls = 0; shifts = []; interactions.clear(); lcpDone = true;
  };
  const send = () => {
    if (!allowed()) { queue = []; return; }
    if (isHeld()) return;
    const events = queue.splice(0, MAX_EVENTS);
    if (!events.length) return;
    // No sign-in and no cookies travel with it.
    fetch("/api/public/rum", { method: "POST", keepalive: true, credentials: "omit", referrerPolicy: "no-referrer", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...deviceInfo(), visitor: dailyId(), events }) }).catch(() => { /* lost */ });
  };
  const safely = (fn: () => void) => () => { try { fn(); } catch { /* measuring must not disturb the page */ } };

  const leave = safely(() => { finishPage(); send(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") leave(); });
  addEventListener("pagehide", leave);

  watch({
    call: (call) => {
      calls++;
      if (call.status === 0 || call.status >= 500 || call.duration > SLOW_CALL_MS) add({ kind: "api", ...call });
    },
    fault: (event) => add(event),
  });
  setInterval(safely(send), 30_000);

  // The app calls this after each change of page.
  return safely(() => {
    const next = pagePattern(location.pathname);
    if (next === page) return;
    finishPage();
    page = next;
    counted = false;
  });
}
