import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, setToken, setTenantSlug } from "../lib/api";
import { useAuth } from "../auth/AuthContext";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";

export default function AcceptInvitation() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const { requestEmailCode, verifyEmailCode, applyInvitation } = useAuth();
  const token = params.get("token") || "";
  const [mode, setMode] = useState<"password" | "code">("password");
  const [form, setForm] = useState({ fullName: "", password: "" });
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [agreed, setAgreed] = useState({ terms: false, privacy: false });
  const allAgreed = agreed.terms && agreed.privacy;
  const legalAcceptance = {
    accepted: allAgreed,
    documents: [
      ...(agreed.terms ? [{ id: "terms", version: "1.0" }] : []),
      ...(agreed.privacy ? [{ id: "privacy", version: "1.0" }] : []),
    ],
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(""); setLoading(true);
    try {
      const d = await api("/auth/accept-invitation", {
        method: "POST",
        body: JSON.stringify({ token, password: form.password, fullName: form.fullName || undefined, legalAcceptance }),
      });
      setToken(d.token);
      setTenantSlug(d.tenant.slug);
      nav("/workforce");
    } catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  };

  const sendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(""); setLoading(true);
    try {
      await requestEmailCode(email);
      setStep("code");
      setNotice(`If this email has a pending invitation, a 6-digit code is on its way to ${email}.`);
    } catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(""); setLoading(true);
    try {
      await verifyEmailCode(email, code.trim());
      await applyInvitation(token, legalAcceptance);
      nav("/workforce");
    } catch (err: any) { setError(err.message); }
    finally { setLoading(false); }
  };

  return (
    <div className="min-h-screen bg-muted flex items-center justify-center px-4">
      <div className="w-full max-w-md">
        <h1 className="text-2xl font-bold text-brand text-center mb-1">Accept your invitation</h1>
        <p className="text-sm text-text-muted text-center mb-5">Join your school workspace on BIG SCHOOLS.</p>
        <Card className="p-6">
          {token && (
            <div className="mb-4 rounded-lg border border-border p-3 space-y-2">
              <p className="text-xs font-semibold text-text">Required legal documents</p>
              <label className="flex items-start gap-2 text-xs text-text-muted">
                <input type="checkbox" checked={agreed.terms} onChange={(e) => setAgreed({ ...agreed, terms: e.target.checked })} className="mt-0.5" />
                <span>I have read and accept the <Link to="/legal/terms" target="_blank" className="text-brand underline">Terms and Conditions</Link> (version 1.0).</span>
              </label>
              <label className="flex items-start gap-2 text-xs text-text-muted">
                <input type="checkbox" checked={agreed.privacy} onChange={(e) => setAgreed({ ...agreed, privacy: e.target.checked })} className="mt-0.5" />
                <span>I have read and accept the <Link to="/legal/privacy" target="_blank" className="text-brand underline">Privacy Policy</Link> (version 1.0).</span>
              </label>
            </div>
          )}
          {!token ? (
            <p className="text-sm text-red-600">This link is missing its invitation token.</p>
          ) : mode === "password" ? (
            <form onSubmit={submit} className="space-y-4">
              <Input placeholder="Your full name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
              <Input type="password" placeholder="Choose a password (min 8)" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
              {error && <p className="text-sm text-red-600">{error}</p>}
              <Button className="w-full" disabled={loading || !allAgreed}>{loading ? "Joining…" : allAgreed ? "Join school" : "Accept legal documents to continue"}</Button>
            </form>
          ) : step === "email" ? (
            <form onSubmit={sendCode} className="space-y-4">
              <p className="text-sm text-text-muted">Use the email address this invitation was sent to. We will email you a one-time code.</p>
              <Input type="email" placeholder="Invited email address" value={email} onChange={(e) => setEmail(e.target.value)} required />
              {error && <p className="text-sm text-red-600">{error}</p>}
              <Button className="w-full" disabled={loading}>{loading ? "Sending…" : "Email me a code"}</Button>
            </form>
          ) : (
            <form onSubmit={verify} className="space-y-4">
              {notice && <p className="text-sm text-text-muted">{notice}</p>}
              <Input
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="6-digit code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                required
              />
              {error && <p className="text-sm text-red-600">{error}</p>}
              <Button className="w-full" disabled={loading || code.length !== 6 || !allAgreed}>{loading ? "Joining…" : "Verify and join"}</Button>
              <button type="button" className="text-sm text-text-muted hover:underline" onClick={() => { setStep("email"); setCode(""); setError(""); setNotice(""); }}>
                Change email
              </button>
            </form>
          )}

          {token && (
            <div className="mt-5 border-t border-border/60 pt-4 text-center text-sm text-text-muted">
              {mode === "password" ? (
                <button type="button" className="text-brand font-medium hover:underline" onClick={() => { setMode("code"); setError(""); }}>
                  Join with an email code instead
                </button>
              ) : (
                <button type="button" className="text-brand font-medium hover:underline" onClick={() => { setMode("password"); setError(""); }}>
                  Set a password instead
                </button>
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
