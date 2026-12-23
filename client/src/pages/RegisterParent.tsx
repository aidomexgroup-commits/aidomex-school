import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import LegalChecks, { HiddenField, USER_DOCS, acceptance, allAccepted } from "../components/LegalChecks";
import SchoolFrame, { usePublicSchool } from "../components/SchoolFrame";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";
import { friendlyError } from "../lib/nextPath";

/** A parent's own account. It shows no child until a school approves the link. */
export default function RegisterParent() {
  const [params] = useSearchParams();
  const asked = params.get("school") || "";
  const slug = /^[a-z0-9-]{1,63}$/.test(asked) ? asked : undefined;
  const school = usePublicSchool(slug);
  const nav = useNavigate();
  const { user, loading, logout, requestEmailCode, verifyEmailCode, registerAccount } = useAuth();
  const [form, setForm] = useState({ fullName: "", email: "", website: "" });
  const [agreed, setAgreed] = useState<Record<string, boolean>>({});
  const [step, setStep] = useState<"details" | "code">("details");
  const [verified, setVerified] = useState(false);
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const next = slug ? `/schools/${slug}/request-access` : "/home";

  const attempt = async (work: () => Promise<void>) => {
    setErr(""); setBusy(true);
    try { await work(); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  };
  const sendCode = async () => { await requestEmailCode(form.email, slug); setCode(""); setStep("code"); };
  const finish = async () => {
    if (!verified) { await verifyEmailCode(form.email, code, slug, form.fullName); setVerified(true); }
    await registerAccount({ fullName: form.fullName, website: form.website, legalAcceptance: acceptance(USER_DOCS, agreed) });
    nav(next, { replace: true });
  };
  const submit = (work: () => Promise<void>) => (e: FormEvent) => { e.preventDefault(); void attempt(work); };
  const error = err ? <p role="alert" className="text-sm text-red-600">{err}</p> : null;

  return (
    <SchoolFrame slug={slug} school={school} title="Create a parent account" intro="Your account opens at once. You see a child only after the school approves you.">
      {loading ? <p className="text-sm text-text-muted">Loading…</p> : user && step === "details" ? (
        <div className="space-y-3">
          <p className="text-sm text-text">You are signed in as <strong className="break-all">{user.email}</strong>.</p>
          <Button className="w-full" onClick={() => nav(next)}>Continue</Button>
          <Button variant="secondary" className="w-full" onClick={() => void logout()}>Use another email address</Button>
        </div>
      ) : step === "details" ? (
        <form onSubmit={submit(sendCode)} className="space-y-4">
          <label className="block text-sm font-medium text-text">Your full name<Input className="mt-1" autoComplete="name" minLength={2} maxLength={120} value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required /></label>
          <label className="block text-sm font-medium text-text">Email address<Input className="mt-1" type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
          <HiddenField value={form.website} onChange={(website) => setForm({ ...form, website })} />
          <LegalChecks docs={USER_DOCS} agreed={agreed} onChange={setAgreed} />
          {error}
          <Button className="w-full" disabled={busy || !allAccepted(USER_DOCS, agreed)}>{busy ? "Sending…" : "Email me a code"}</Button>
        </form>
      ) : (
        <form onSubmit={submit(finish)} className="space-y-4">
          {!verified && (
            <>
              <p role="status" className="text-sm text-text-muted">A 6-digit code is on its way to {form.email}. It expires in 10 minutes.</p>
              <label className="block text-sm font-medium text-text">6-digit code<Input className="mt-1" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} required autoFocus /></label>
            </>
          )}
          {error}
          <Button className="w-full" disabled={busy || (!verified && code.length !== 6)}>{busy ? "Creating…" : "Create my account"}</Button>
          {!verified && (
            <div className="flex items-center justify-between text-sm">
              <button type="button" className="text-text-muted hover:underline" onClick={() => { setStep("details"); setErr(""); }}>Change details</button>
              <button type="button" disabled={busy} className="font-medium text-brand hover:underline" onClick={() => void attempt(sendCode)}>Send a new code</button>
            </div>
          )}
        </form>
      )}
      <p className="mt-4 text-center text-sm text-text-muted">
        Already have an account? <Link to={slug ? `/schools/${slug}/login` : "/login"} className="font-medium text-brand hover:underline">Sign in</Link>
      </p>
    </SchoolFrame>
  );
}
