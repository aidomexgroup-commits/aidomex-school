import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import SignInForm from "../components/SignInForm";
import { CodeForm, TwoStepSetup } from "../components/TwoStep";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import { api } from "../lib/api";
import { friendlyError, safeNext } from "../lib/nextPath";

type Step = "loading" | "first_step" | "no_access" | "sign_in_again" | "set_up_two_step" | "enter_code" | "open" | "error";

export default function CommandSignIn() {
  const { user, loading, logout, secondStepExtra } = useAuth();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [step, setStep] = useState<Step>("loading");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const wanted = safeNext(params.get("next"));
  const next = wanted && /^\/command(\/|$)/.test(wanted) && !wanted.startsWith("/command/sign-in") ? wanted : "/command";
  // Serious actions send people here for a complete new sign-in.
  const again = params.get("again") === "1";
  const closed = params.get("closed") === "1";
  const [renewed, setRenewed] = useState(false);

  // The code given at the sign-in here also opens this area.
  useEffect(() => { secondStepExtra.current = { command: true }; return () => { secondStepExtra.current = {}; }; }, [secondStepExtra]);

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
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0F1B33] px-4 py-8">
      <Card className="w-full max-w-md p-6">
        <h1 className="mb-1 text-xl font-bold text-text">Staff sign-in</h1>
        <p className="mb-5 text-sm text-text-muted">
          {again && step === "first_step" ? "To protect serious actions, please sign in again." : closed && step !== "open" ? "Your session is closed." : "Two steps: your account, then a code from your phone."}
        </p>
        {step === "loading" || step === "open" ? <p className="text-sm text-text-muted">Loading…</p> : null}
        {step === "first_step" && <SignInForm startWithCode onSignedIn={() => setStep("loading")} />}
        {step === "enter_code" && <CodeForm label="Open" allowRecovery={false} busy={busy} error={err} onSend={(given) => void attempt(async () => { await api("/command/session", { method: "POST", body: JSON.stringify(given) }); setStep("open"); })} />}
        {step === "set_up_two_step" && (
          <div className="space-y-4">
            <p className="text-sm text-text">You need two-step sign-in before you can continue.</p>
            <TwoStepSetup verify={async (code) => (await api("/command/session", { method: "POST", body: JSON.stringify({ code }) })).recoveryCodes} onDone={() => setStep("open")} />
          </div>
        )}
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
