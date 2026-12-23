import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { friendlyError } from "../lib/nextPath";
import Button from "./ui/Button";
import Input from "./ui/Input";

/** Asks for a code from the app, or a recovery code. */
export function CodeForm({ label, busy, error, onSend, allowRecovery = true, autoFocus = true }: { label: string; busy: boolean; error: string; onSend: (given: { code: string } | { recoveryCode: string }) => void; allowRecovery?: boolean; autoFocus?: boolean }) {
  const [recovery, setRecovery] = useState(false);
  const [value, setValue] = useState("");
  const ready = recovery ? value.replace(/[^a-z0-9]/gi, "").length === 10 : value.length === 6;
  return (
    <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); onSend(recovery ? { recoveryCode: value } : { code: value }); setValue(""); }}>
      <label className="block text-sm font-medium text-text">
        {recovery ? "Recovery code" : "6-digit code from your authenticator app"}
        {recovery
          ? <Input key="r" className="mt-1 font-mono" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="ABCDE-FGHJK" maxLength={20} value={value} onChange={(e) => setValue(e.target.value)} required autoFocus />
          : <Input key="c" className="mt-1" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))} required autoFocus={autoFocus} />}
      </label>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <Button className="w-full" disabled={busy || !ready}>{busy ? "Checking…" : label}</Button>
      {allowRecovery && <button type="button" className="text-sm font-medium text-brand hover:underline" onClick={() => { setRecovery(!recovery); setValue(""); }}>{recovery ? "Use the authenticator app instead" : "I do not have my phone"}</button>}
      {recovery && <p className="text-sm text-text-muted">No recovery code either? Ask an administrator of your school to reset your two-step sign-in, or <a href="/contact" className="font-medium text-brand hover:underline">contact support</a>.</p>}
    </form>
  );
}

/** Covers the page while a sign-in waits for its second step. Nobody is signed in yet. */
export function SecondStepDialog({ onSend, onCancel }: { onSend: (given: object) => Promise<string | null>; onCancel: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); return () => d?.close(); }, []);
  const send = async (given: object) => { setBusy(true); setError(""); const no = await onSend(given); if (no !== null) { setError(no); setBusy(false); } };
  return (
    <dialog ref={ref} aria-labelledby="second-step" onCancel={(e) => { e.preventDefault(); onCancel(); }} className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-border bg-white p-6 backdrop:bg-[#0F1B33]/70">
      <h2 id="second-step" className="text-xl font-bold text-text">Second step</h2>
      <p className="mb-4 mt-1 text-sm text-text-muted">Your account is protected with two-step sign-in.</p>
      <CodeForm label="Sign in" busy={busy} error={error} onSend={(g) => void send(g)} />
      <button type="button" className="mt-4 text-sm text-text-muted hover:underline" onClick={onCancel}>Cancel</button>
    </dialog>
  );
}

/** The only time these codes are shown. The person says that they are kept before going on. */
export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [kept, setKept] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = `BIG SCHOOLS recovery codes\nEach code works once. Keep them away from your phone.\n\n${codes.join("\n")}\n`;
  return (
    <div className="space-y-4 text-sm">
      <h2 className="text-lg font-semibold text-text">Keep your recovery codes</h2>
      <p className="text-text">If you lose your phone, one of these codes signs you in. Each works once. They are shown only now: print them, or write them down.</p>
      <ul aria-label="Recovery codes" className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-3 font-mono text-text">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
      <div className="flex flex-wrap gap-2 print:hidden">
        <Button type="button" size="sm" variant="secondary" onClick={() => { void navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => { /* the codes stay on the page */ }); }}>{copied ? "Copied" : "Copy"}</Button>
        <a download="bigschools-recovery-codes.txt" href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`} className="inline-flex items-center rounded-lg border border-border bg-white px-3 py-1.5 font-medium text-brand hover:bg-brand-soft">Save as a file</a>
        <Button type="button" size="sm" variant="secondary" onClick={() => window.print()}>Print</Button>
      </div>
      <label className="flex items-start gap-2 text-text print:hidden"><input type="checkbox" className="mt-0.5" checked={kept} onChange={(e) => setKept(e.target.checked)} />I have kept these codes in a safe place</label>
      <Button className="w-full print:hidden" disabled={!kept} onClick={onDone}>Continue</Button>
    </div>
  );
}

/** Setting up an authenticator app, step by step. Nothing changes before the first right code. */
export function TwoStepSetup({ start: made, verify, onDone }: {
  /** The new key, when the page asked for it with a code because an app is in use. */
  start?: { secret: string; otpauth: string };
  verify?: (code: string) => Promise<string[]>;
  onDone: () => void;
}) {
  const [key, setKey] = useState<{ secret: string; otpauth: string } | null>(made || null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const attempt = async (work: () => Promise<void>) => { setBusy(true); setError(""); try { await work(); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); } };
  const start = () => attempt(async () => setKey(await api("/mfa/enroll", { method: "POST" })));
  if (codes) return <RecoveryCodes codes={codes} onDone={onDone} />;
  if (!key) return (
    <div className="space-y-4 text-sm">
      <p className="text-text">You need a phone with an authenticator app, for example Google Authenticator, Microsoft Authenticator or 2FAS. They are free and work without internet.</p>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      <Button disabled={busy} onClick={() => void start()}>{busy ? "Please wait…" : "Start"}</Button>
    </div>
  );
  return (
    <div className="space-y-4 text-sm">
      <ol className="list-decimal space-y-3 pl-5 text-text">
        <li>Open the authenticator app and add an account. Choose “Enter a setup key”.</li>
        <li>Enter this key and keep the type “time based”. Do not share the key.
          <span className="mt-2 block break-all rounded-lg bg-muted p-3 font-mono">{key.secret.match(/.{1,4}/g)?.join(" ")}</span>
          <a href={key.otpauth} className="mt-2 inline-block font-medium text-brand hover:underline">On your phone now? Open the app with this key</a>
        </li>
        <li>Enter the code that the app shows.</li>
      </ol>
      <CodeForm label="Turn on two-step sign-in" allowRecovery={false} autoFocus={false} busy={busy} error={error}
        onSend={(g) => void attempt(async () => { const code = (g as { code: string }).code; setCodes(verify ? await verify(code) : (await api("/mfa/verify", { method: "POST", body: JSON.stringify({ code }) })).recoveryCodes); })} />
    </div>
  );
}

/** Shown in place of the school pages to somebody whose role needs two-step sign-in. */
export function TwoStepGate() {
  return (
    <div className="mx-auto max-w-lg rounded-lg border border-border bg-white p-6">
      <h1 className="text-xl font-bold text-text">Set up two-step sign-in</h1>
      <p className="mb-4 mt-1 text-sm text-text-muted">Your role works with money or personal records, so it needs a second step when signing in. This takes about two minutes. Then you can go on.</p>
      <TwoStepSetup onDone={() => window.location.reload()} />
      <p className="mt-4 text-sm text-text-muted">Problems? <Link to="/support" className="font-medium text-brand hover:underline">Ask for help</Link>.</p>
    </div>
  );
}
