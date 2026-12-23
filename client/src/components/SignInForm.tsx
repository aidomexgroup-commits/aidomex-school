import { useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { friendlyError } from "../lib/nextPath";
import Button from "./ui/Button";
import Input from "./ui/Input";

type Props = {
  /** School whose page the person came from. It decides nothing: their membership does. */
  slug?: string;
  startWithCode?: boolean;
  onSignedIn: () => void;
};

/** The one sign-in form: a password, or a code sent by email. */
export default function SignInForm({ slug, startWithCode = false, onSignedIn }: Props) {
  const { login, requestEmailCode, verifyEmailCode } = useAuth();
  const [mode, setMode] = useState<"password" | "code">(startWithCode ? "code" : "password");
  const [codeSent, setCodeSent] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const attempt = async (work: () => Promise<void>) => {
    setErr(""); setBusy(true);
    try { await work(); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  const submit = (work: () => Promise<void>) => (e: FormEvent) => { e.preventDefault(); void attempt(work); };

  const sendCode = async () => {
    await requestEmailCode(email, slug);
    setCodeSent(true);
    setNotice(`A 6-digit code is on its way to ${email}. It expires in 10 minutes.`);
  };
  const reset = (next: "password" | "code") => { setMode(next); setCodeSent(false); setCode(""); setErr(""); setNotice(""); };
  const error = err ? <p role="alert" className="text-sm text-red-600">{err}</p> : null;
  const emailField = (
    <label className="block text-sm font-medium text-text">
      Email address
      <Input className="mt-1" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
    </label>
  );

  return (
    <>
      {mode === "password" ? (
        <form onSubmit={submit(async () => { await login(email, password, slug); onSignedIn(); })} className="space-y-4">
          {emailField}
          <label className="block text-sm font-medium text-text">
            Password
            <Input className="mt-1" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          <Link to={slug ? `/forgot-password?school=${encodeURIComponent(slug)}` : "/forgot-password"} className="block text-sm font-medium text-brand hover:underline">
            Forgot password?
          </Link>
          {error}
          <Button disabled={busy} className="w-full">{busy ? "Signing in…" : "Sign in"}</Button>
        </form>
      ) : !codeSent ? (
        <form onSubmit={submit(sendCode)} className="space-y-4">
          {emailField}
          {error}
          <Button disabled={busy} className="w-full">{busy ? "Sending…" : "Email me a sign-in code"}</Button>
        </form>
      ) : (
        <form onSubmit={submit(async () => { await verifyEmailCode(email, code, slug); onSignedIn(); })} className="space-y-4">
          <p role="status" className="text-sm text-text-muted">{notice}</p>
          <label className="block text-sm font-medium text-text">
            6-digit code
            <Input className="mt-1" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} required />
          </label>
          {error}
          <Button disabled={busy || code.length !== 6} className="w-full">{busy ? "Checking…" : "Sign in"}</Button>
          <div className="flex items-center justify-between text-sm">
            <button type="button" className="text-text-muted hover:underline" onClick={() => reset("code")}>Change email</button>
            <button type="button" disabled={busy} className="font-medium text-brand hover:underline" onClick={() => void attempt(sendCode)}>Send a new code</button>
          </div>
        </form>
      )}
      <div className="mt-5 border-t border-border/60 pt-4 text-center text-sm">
        <button type="button" className="font-medium text-brand hover:underline" onClick={() => reset(mode === "password" ? "code" : "password")}>
          {mode === "password" ? "Sign in with an email code instead" : "Use a password instead"}
        </button>
      </div>
    </>
  );
}
