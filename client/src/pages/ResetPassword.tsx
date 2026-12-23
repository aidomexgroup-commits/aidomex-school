import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { friendlyError, signInPath } from "../lib/nextPath";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";

const MIN_LENGTH = 8;

function ensureNoReferrer() {
  let meta = document.querySelector('meta[name="referrer"]');
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute("name", "referrer");
    document.head.appendChild(meta);
  }
  meta.setAttribute("content", "no-referrer");
}

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get("token") || "";
  const school = params.get("school");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  // A reset URL contains a secret; never leak it through the Referer header.
  useEffect(() => {
    ensureNoReferrer();
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    if (password.length < MIN_LENGTH) {
      setErr(`Use at least ${MIN_LENGTH} characters.`);
      return;
    }
    if (password !== confirm) {
      setErr("The two passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      await api("/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ token, password }),
      });
      setDone(true);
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
          <h1 className="text-2xl font-bold text-brand">Create a new password</h1>
          <p className="text-sm text-text-muted mt-1">Choose a strong password for your account.</p>
        </div>
        <Card className="p-6">
          {!token ? (
            <div className="space-y-4">
              <p className="text-sm text-red-600">
                This password reset link is invalid or has already been used.
              </p>
              <Link to={school ? `/forgot-password?school=${encodeURIComponent(school)}` : "/forgot-password"} className="block text-center text-brand font-medium hover:underline">
                Request a new reset link
              </Link>
            </div>
          ) : done ? (
            <div className="space-y-4">
              <p className="text-sm text-text">
                Your password has been updated. You can now sign in with your new password.
              </p>
              <Link to={signInPath(school)} className="block text-center text-brand font-medium hover:underline">
                Sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <Input
                type="password"
                autoComplete="new-password"
                placeholder="New password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <Input
                type="password"
                autoComplete="new-password"
                placeholder="Confirm new password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                required
              />
              <ul className="space-y-1 text-xs text-text-muted">
                <li className={password.length >= MIN_LENGTH ? "text-emerald" : ""}>
                  At least {MIN_LENGTH} characters
                </li>
                <li className={confirm && password === confirm ? "text-emerald" : ""}>
                  Both passwords match
                </li>
              </ul>
              {err && <p className="text-red-600 text-sm">{err}</p>}
              <Button disabled={loading} className="w-full">
                {loading ? "Updating…" : "Update password"}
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
