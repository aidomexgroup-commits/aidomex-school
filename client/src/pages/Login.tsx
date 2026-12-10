import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";

export default function Login() {
  const { login, requestEmailCode, verifyEmailCode } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [tenant, setTenant] = useState("");
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);

  // Passwordless email code flow
  const [mode, setMode] = useState<"password" | "code">("password");
  const [step, setStep] = useState<"email" | "code">("email");
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(""); setLoading(true);
    try {
      await login(email, password, tenant || undefined);
      nav("/dashboard");
    } catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  };

  const sendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(""); setLoading(true);
    try {
      await requestEmailCode(email, tenant || undefined);
      setStep("code");
      setNotice(`If an account exists for ${email}, a 6-digit sign-in code is on its way. It expires in 10 minutes.`);
    } catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(""); setLoading(true);
    try {
      await verifyEmailCode(email, code.trim(), tenant || undefined);
      nav("/dashboard");
    } catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  };

  const switchMode = (next: "password" | "code") => {
    setMode(next); setErr(""); setNotice(""); setStep("email"); setCode("");
  };

  return (
    <div className="min-h-screen bg-muted flex items-center justify-center px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-6">
          <h1 className="text-2xl font-bold text-brand">School Login</h1>
          <p className="text-sm text-text-muted mt-1">Access your school workspace</p>
        </div>
        <Card className="p-6">
          {mode === "password" ? (
            <form onSubmit={submit} className="space-y-4">
              <Input type="email" placeholder="Email address" value={email} onChange={e=>setEmail(e.target.value)} required />
              <Input type="password" placeholder="Password" value={password} onChange={e=>setPassword(e.target.value)} required />
              <div className="flex items-center justify-between text-sm">
                <Link to="/forgot-password" className="text-brand font-medium hover:underline">
                  Forgot password?
                </Link>
                <span className="text-text-muted">School slug optional</span>
              </div>
              <Input placeholder="School slug (optional)" value={tenant} onChange={e=>setTenant(e.target.value)} />
              {err && <p className="text-red-600 text-sm">{err}</p>}
              <Button disabled={loading} className="w-full">{loading ? "Signing in…" : "Sign In"}</Button>
            </form>
          ) : step === "email" ? (
            <form onSubmit={sendCode} className="space-y-4">
              <Input type="email" placeholder="Email address" value={email} onChange={e=>setEmail(e.target.value)} required />
              <Input placeholder="School slug (optional)" value={tenant} onChange={e=>setTenant(e.target.value)} />
              {err && <p className="text-red-600 text-sm">{err}</p>}
              <Button disabled={loading} className="w-full">{loading ? "Sending…" : "Email me a sign-in code"}</Button>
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
                onChange={e=>setCode(e.target.value.replace(/\D/g, ""))}
                required
              />
              {err && <p className="text-red-600 text-sm">{err}</p>}
              <Button disabled={loading || code.length !== 6} className="w-full">{loading ? "Verifying…" : "Verify code"}</Button>
              <div className="flex items-center justify-between text-sm text-text-muted">
                <button type="button" className="hover:underline" onClick={() => { setStep("email"); setCode(""); setErr(""); setNotice(""); }}>
                  Change email
                </button>
                <button
                  type="button"
                  className="text-brand font-medium hover:underline"
                  onClick={async () => {
                    setErr(""); setLoading(true);
                    try { await requestEmailCode(email, tenant || undefined); setNotice("A new code is on its way."); }
                    catch (e: any) { setErr(e.message); }
                    finally { setLoading(false); }
                  }}
                >
                  Resend code
                </button>
              </div>
            </form>
          )}

          <div className="mt-5 border-t border-border/60 pt-4 text-center text-sm text-text-muted">
            {mode === "password" ? (
              <button type="button" className="text-brand font-medium hover:underline" onClick={() => switchMode("code")}>
                Sign in with an email code instead
              </button>
            ) : (
              <button type="button" className="text-brand font-medium hover:underline" onClick={() => switchMode("password")}>
                Use a password instead
              </button>
            )}
          </div>

          <div className="mt-4 text-center text-sm text-text-muted">
            New school? <Link to="/register" className="text-brand font-medium hover:underline">Register here</Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
