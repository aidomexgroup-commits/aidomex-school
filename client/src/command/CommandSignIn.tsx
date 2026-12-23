import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import SignInForm from "../components/SignInForm";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import { api } from "../lib/api";
import { friendlyError, safeNext } from "../lib/nextPath";

type Step = "loading" | "first_step" | "no_access" | "sign_in_again" | "set_up_two_step" | "enter_code" | "open" | "error";

export default function CommandSignIn() {
  const { user, loading, logout } = useAuth();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [step, setStep] = useState<Step>("loading");
  const [code, setCode] = useState("");
  const [secret, setSecret] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const wanted = safeNext(params.get("next"));
  const next = wanted && /^\/command(\/|$)/.test(wanted) && !wanted.startsWith("/command/sign-in") ? wanted : "/command";
  // Serious actions send people here for a complete new sign-in.
  const again = params.get("again") === "1";
  const closed = params.get("closed") === "1";
  const [renewed, setRenewed] = useState(false);

  const check = useCallback(async () => {
    try { setStep((await api("/command/session")).step); }
    catch (e: any) { setStep(e?.status === 401 ? "first_step" : "error"); }
  }, []);
  useEffect(() => {
    if (loading) return;
    if (!user) { setStep("first_step"); return; }
    if (again && !renewed) { void logout().finally(() => setRenewed(true)); return; }
    void check();
  }, [loading, user, again, renewed, check, logout]);
  useEffect(() => { if (step === "open") nav(next, { replace: true }); }, [step, nav, next]);

  const attempt = async (work: () => Promise<void>) => {
    setErr(""); setBusy(true);
    try { await work(); }
    catch (e: any) { if (e?.code === "sign_in_again") setStep("sign_in_again"); else setErr(friendlyError(e)); }
    finally { setBusy(false); }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void attempt(async () => { await api("/command/session", { method: "POST", body: JSON.stringify({ code }) }); setStep("open"); });
  };
  const error = err ? <p role="alert" className="text-sm text-red-600">{err}</p> : null;
  const codeForm = (
    <form onSubmit={submit} className="space-y-4">
      <label className="block text-sm font-medium text-text">
        6-digit code from your authenticator app
        <Input className="mt-1" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} required autoFocus />
      </label>
      {error}
      <Button className="w-full" disabled={busy || code.length !== 6}>{busy ? "Checking…" : "Open"}</Button>
    </form>
  );

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0F1B33] px-4 py-8">
      <Card className="w-full max-w-md p-6">
        <h1 className="mb-1 text-xl font-bold text-text">Staff sign-in</h1>
        <p className="mb-5 text-sm text-text-muted">
          {again && step === "first_step" ? "To protect serious actions, please sign in again." : closed && step !== "open" ? "Your session is closed." : "Two steps: your account, then a code from your phone."}
        </p>
        {step === "loading" || step === "open" ? <p className="text-sm text-text-muted">Loading…</p> : null}
        {step === "first_step" && <SignInForm startWithCode onSignedIn={() => setStep("loading")} />}
        {step === "enter_code" && codeForm}
        {step === "set_up_two_step" && (!secret ? (
          <div className="space-y-4">
            <p className="text-sm text-text">You need two-step sign-in before you can continue. Install an authenticator app on your phone first.</p>
            {error}
            <Button className="w-full" disabled={busy} onClick={() => void attempt(async () => { setSecret((await api("/mfa/enroll", { method: "POST" })).secret); })}>Set up two-step sign-in</Button>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-text">In the app, choose “Enter a setup key” and type this key. Do not share it.</p>
            <p className="break-all rounded-lg bg-muted p-3 font-mono text-sm">{secret.match(/.{1,4}/g)?.join(" ")}</p>
            {codeForm}
          </div>
        ))}
        {step === "sign_in_again" && (
          <div className="space-y-4">
            <p className="text-sm text-text">Your sign-in is not recent enough. Please sign in again.</p>
            <Button className="w-full" onClick={() => void logout()}>Sign in again</Button>
          </div>
        )}
        {step === "no_access" && (
          <div className="space-y-4">
            <p className="text-sm text-text">This account cannot open this page.</p>
            <Button variant="secondary" className="w-full" onClick={() => void logout()}>Use another account</Button>
          </div>
        )}
        {step === "error" && (
          <div className="space-y-4">
            <p role="alert" className="text-sm text-text">Something went wrong. Check your connection.</p>
            <Button className="w-full" onClick={() => { setStep("loading"); void check(); }}>Try again</Button>
          </div>
        )}
      </Card>
    </main>
  );
}
