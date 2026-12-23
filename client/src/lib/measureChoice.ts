/** The person's answer to "may we measure?", kept on this device. */
const KEY = "bs_measure";
type Saved = { choice: "yes" | "no"; id?: string; day?: string };

const read = (): Saved | null => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } };
const write = (s: Saved) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* asked again next time */ } };
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((fn) => fn());
export function onChoice(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; }

/** The browser's own "do not track" settings count as no. */
export const refusedByBrowser = () => (navigator as any).globalPrivacyControl === true || navigator.doNotTrack === "1";
export const choice = (): "yes" | "no" | null => (refusedByBrowser() ? "no" : read()?.choice || null);
export function choose(answer: "yes" | "no") { write({ choice: answer }); changed(); }

/** A random number that is replaced every day, so days cannot be connected. */
export function dailyId(): string {
  const day = new Date().toISOString().slice(0, 10);
  const saved = read();
  if (saved?.id && saved.day === day) return saved.id;
  const id = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("");
  write({ choice: "yes", id, day });
  return id;
}

/**
 * Students are never asked and never measured. While the role is unknown,
 * nothing is sent; when it turns out to be a student, what waited is deleted.
 */
export type Hold = "unknown" | "student" | null;
const signedIn = () => { try { return !!localStorage.getItem("aidomex_token"); } catch { return false; } };
// On a public page the role of a signed-in person is not known.
let held: Hold = signedIn() ? "unknown" : null;
export function hold(value: Hold) { if (held !== value) { held = value; changed(); } }
export const heldFor = () => held;
export const isHeld = () => held !== null;
