import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { friendlyError, signInPath } from "../lib/nextPath";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";

export default function ForgotPassword() {
  const [params] = useSearchParams();
  const school = params.get("school") || undefined;
  const [email, setEmail] = useState("");
  const [err, setErr] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setLoading(true);
    try {
      await api("/auth/forgot-password", { method: "POST", body: JSON.stringify({ email, tenantSlug: school }) });
      setSent(true);
    } catch (e: any) {
      setErr(friendlyError(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-muted flex items-center justify-center px-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-6">
          <h1 className="text-2xl font-bold text-brand">Reset your password</h1>
          <p className="text-sm text-text-muted mt-1">
            We will email you a secure link to create a new password.
          </p>
        </div>
        <Card className="p-6">
          {sent ? (
            <div className="space-y-4">
              <p className="text-sm text-text">
                If an account exists for this email address, password reset instructions will be sent.
              </p>
              <Link to={signInPath(school)} className="block text-center text-brand font-medium hover:underline">
                Back to sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <Input
                type="email"
                autoComplete="email"
                placeholder="Email address"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              {err && <p className="text-red-600 text-sm">{err}</p>}
              <Button disabled={loading} className="w-full">
                {loading ? "Sending…" : "Send reset link"}
              </Button>
              <div className="text-center text-sm text-text-muted">
                <Link to={signInPath(school)} className="text-brand font-medium hover:underline">
                  Back to sign in
                </Link>
              </div>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
