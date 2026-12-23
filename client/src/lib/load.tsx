import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { api } from "./api";
import { friendlyError } from "./nextPath";

/** Loads one address. Data of an earlier address is never shown for a new one. */
export function useLoad<T = any>(path: string | null) {
  const [state, setState] = useState<{ path: string; data: T | null; error: string } | null>(null);
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!path) return;
    let active = true;
    setState((s) => (s?.path === path ? { ...s, error: "" } : null));
    api(path).then((data) => { if (active) setState({ path, data, error: "" }); })
      .catch((e) => { if (active) setState({ path, data: null, error: friendlyError(e) }); });
    return () => { active = false; };
  }, [path, again]);
  const reload = useCallback(() => setAgain((n) => n + 1), []);
  const mine = state && state.path === path ? state : null;
  return { data: mine?.data ?? null, error: mine?.error || "", reload };
}

/** Error, waiting, empty or the content: each page shows exactly one of them. */
export function Loaded({ from, empty, children }: { from: { data: any; error: string; reload: () => void }; empty?: string | false; children: ReactNode }) {
  if (from.error) return <p role="alert" className="text-sm text-red-600">{from.error} <button className="font-medium text-brand hover:underline" onClick={from.reload}>Try again</button></p>;
  if (!from.data) return <p className="text-sm text-text-muted">Loading…</p>;
  return empty ? <p className="text-sm text-text-muted">{empty}</p> : <>{children}</>;
}

/** Messages after saving something. */
export function useSave() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const save = async (path: string, method: string, body: object | undefined, done: string, onError?: (e: any) => void): Promise<any | null> => {
    setBusy(true); setNotice(""); setError("");
    try { const r = await api(path, { method, body: body && JSON.stringify(body) }); setNotice(done); return r ?? {}; }
    catch (e) { setError(friendlyError(e)); onError?.(e); return null; }
    finally { setBusy(false); }
  };
  const messages = (
    <>
      {notice && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    </>
  );
  return { busy, save, messages, setError, clear: () => { setNotice(""); setError(""); } };
}

/** The calendar day where the reader is, as 2026-01-31. */
export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
/** Plain days are shown as written, never moved by the time zone. */
export function showDay(value: string | null | undefined): string {
  if (!value) return "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(/Z|\+/.test(value) ? value : value.replace(" ", "T") + "Z");
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}
export const money = (amount: number, currency: string) => `${currency} ${Number(amount).toLocaleString()}`;

export function PageTitle({ title, children }: { title: string; children?: ReactNode }) {
  return <div><h1 className="text-2xl font-bold text-text">{title}</h1>{children && <p className="mt-1 text-sm text-text-muted">{children}</p>}</div>;
}
export const SELECT = "mt-1 block w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text";
