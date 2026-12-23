import { Component, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { pagePattern } from "../../../shared/rum.js";
import { getToken } from "../lib/api";
import { deviceInfo, forgetFault, lastFault, recordError } from "../lib/faults";
import { choice, choose, heldFor, isHeld, onChoice, refusedByBrowser } from "../lib/measureChoice";
import Button from "./ui/Button";

type Config = { on: boolean; sample: number };
let config: Promise<Config> | null = null;
/** Asked once, when the page has nothing better to do. */
const loadConfig = () => (config ||= fetch("/api/public/rum", { credentials: "omit" }).then((r) => (r.ok ? r.json() : { on: false, sample: 0 })).catch(() => ({ on: false, sample: 0 })));
const inSample = Math.random() * 100;
const whenIdle = (fn: () => void) => {
  const go = () => (window.requestIdleCallback ? window.requestIdleCallback(fn, { timeout: 5000 }) : setTimeout(fn, 1500));
  if (document.readyState === "complete") go(); else addEventListener("load", go, { once: true });
};
const useChoice = () => useSyncExternalStore(onChoice, () => `${choice()}|${isHeld()}`);

/** Asks once, and measures only after a yes. Staff pages and unknown pages are never measured. */
export default function Measuring() {
  const { pathname } = useLocation();
  const staff = pagePattern(pathname) === "other";
  const state = useChoice();
  const [on, setOn] = useState<Config | null>(null);
  const pageChanged = useRef<(() => void) | null>(null);
  useEffect(() => { if (!staff && !refusedByBrowser() && !on) whenIdle(() => void loadConfig().then(setOn)); }, [staff, on]);
  const agreed = state.startsWith("yes") && !!on?.on && inSample < on.sample && !staff;
  useEffect(() => {
    if (agreed && !pageChanged.current) import("../lib/measure").then((m) => { pageChanged.current ||= m.startMeasuring() || null; }).catch(() => { /* not measured */ });
  }, [agreed]);
  useEffect(() => { pageChanged.current?.(); }, [pathname]);

  if (staff || !on?.on || state !== "null|false") return null;
  return (
    <section aria-label="Privacy question" className="fixed inset-x-3 bottom-3 z-40 mx-auto max-w-2xl rounded-lg border border-border bg-white p-4 text-sm text-text shadow-lg print:hidden">
      <p>May we measure how fast our pages are and which errors happen? We do not record your name, what you type or what you see. <Link to="/legal/cookie" className="font-medium text-brand underline">Read more</Link></p>
      <div className="mt-3 flex gap-2"><Button size="sm" variant="secondary" onClick={() => choose("yes")}>Yes, measure</Button><Button size="sm" variant="secondary" onClick={() => choose("no")}>No</Button></div>
    </section>
  );
}

/** Shown with the Cookie Policy, so that the answer can be changed at any time. */
export function MeasuringChoice() {
  const state = useChoice();
  const [on, setOn] = useState(false);
  useEffect(() => { void loadConfig().then((c) => setOn(c.on)); }, []);
  if (!on || heldFor() === "student") return null;
  const now = state.split("|")[0];
  return (
    <section className="mb-6 rounded-lg border border-border bg-muted p-4 text-sm text-text">
      <h2 className="font-semibold">Measuring speed and errors</h2>
      {refusedByBrowser() ? <p className="mt-1">Your browser asks sites not to track you, so we do not measure anything.</p> : (
        <>
          <p className="mt-1">With your permission we record the kind of page (not its full address), how fast it was, errors, the kind of device and browser, the country and the version of our site. A random number that changes every day counts devices. We delete these records after 30 days. Signed-in students are never measured.</p>
          <p className="mt-2 font-medium">{now === "yes" ? "You allowed this." : now === "no" ? "You refused this." : "You have not decided yet."}</p>
          <div className="mt-2 flex gap-2">
            {now !== "yes" && <Button size="sm" variant="secondary" onClick={() => choose("yes")}>Allow</Button>}
            {now !== "no" && <Button size="sm" variant="secondary" onClick={() => choose("no")}>Do not allow</Button>}
          </div>
        </>
      )}
    </section>
  );
}

/** Replaces an empty screen when a page breaks. */
export class ErrorScreen extends Component<{ children: ReactNode; at: string }, { broken: boolean; ref: string }> {
  state = { broken: false, ref: "" };
  static getDerivedStateFromError() { return { broken: true }; }
  componentDidCatch(error: unknown) { this.setState({ ref: recordError(error) }); }
  componentDidUpdate(before: { at: string }) { if (this.state.broken && before.at !== this.props.at) this.setState({ broken: false, ref: "" }); }
  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <main className="mx-auto max-w-lg p-8 text-center" role="alert">
        <h1 className="text-xl font-bold text-brand">This page has a problem</h1>
        <p className="mt-2 text-sm text-text">Your saved work is safe. Try again, or tell us about it.{this.state.ref ? ` The error reference is ${this.state.ref}.` : ""}</p>
        <div className="mt-5 flex justify-center gap-3">
          <Button onClick={() => location.reload()}>Try again</Button>
{pagePattern(location.pathname) !== "other" && <Link to={getToken() ? "/support?new=1" : "/contact"} className="self-center font-medium text-brand underline">Tell us about it</Link>}
        </div>
      </main>
    );
  }
}
export function PageErrors({ children }: { children: ReactNode }) {
  return <ErrorScreen at={useLocation().key}>{children}</ErrorScreen>;
}

/** Lets a ticket carry the reference of the last error. `value` is what goes into the request. */
export function useAttachedFault() {
  const [fault] = useState(lastFault);
  const [wanted, setWanted] = useState(true);
  return {
    value: fault && wanted ? { ...deviceInfo(), event: fault.event } : undefined,
    sent: forgetFault,
    field: fault && (
      <label className="flex items-start gap-2 text-sm text-text">
        <input type="checkbox" className="mt-1" checked={wanted} onChange={(e) => setWanted(e.target.checked)} />
        <span>Add the technical details of the last error ({fault.event.ref}). They show the kind of page, your browser and where our program failed, not what was on the page.</span>
      </label>
    ),
  };
}
