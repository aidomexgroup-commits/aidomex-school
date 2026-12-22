import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../lib/api";

export default function ConsentPage() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    api(`/legal/consents/${token}`)
      .then(setData)
      .catch((e: any) => setError(e.message || "Consent request not found."))
      .finally(() => setLoading(false));
  }, [token]);

  async function respond(granted: boolean) {
    if (!token) return;
    setBusy(true);
    setError("");
    try {
      const res = await api(`/legal/consents/${token}/respond`, {
        method: "POST",
        body: JSON.stringify({ granted }),
      });
      setResult(res.status);
    } catch (e: any) {
      setError(e.message || "Could not record your response.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="flex min-h-screen items-center justify-center">Loading…</div>;
  if (error && !data) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-center">
        <div>
          <h1 className="text-xl font-bold text-brand">Consent request not found</h1>
          <p className="mt-2 text-sm text-text-muted">{error}</p>
        </div>
      </div>
    );
  }

  const consent = data.consent;
  const done = result || (consent.status !== "pending" ? consent.status : null);

  return (
    <div className="min-h-screen bg-ivory p-6">
      <div className="mx-auto max-w-xl rounded-[var(--radius-card)] border border-border bg-white p-8 shadow-[var(--shadow-card)]">
        <Link to="/" className="text-lg font-bold text-brand">BIG SCHOOLS</Link>
        <h1 className="mt-4 text-2xl font-bold text-brand">Learner data consent</h1>
        <p className="mt-2 text-sm text-text-muted">
          {consent.school_name} requests your consent to process learner personal data under the
          Child and Learner Data Protection Notice (version {consent.document_version}).
        </p>
        <div className="mt-4 rounded-lg bg-muted p-4 text-sm">
          <p><strong>Requested for:</strong> {consent.guardian_name}</p>
          {(consent.first_name || consent.last_name) && (
            <p><strong>Learner:</strong> {consent.first_name} {consent.last_name}</p>
          )}
        </div>
        <p className="mt-4 text-sm text-text-muted">
          Read the <Link to="/legal/child_data" target="_blank" className="text-brand underline">Child and Learner Data Protection Notice</Link> before you decide.
        </p>
        {done ? (
          <div className="mt-6 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800">
            Your response was recorded: <strong>{done}</strong>.
          </div>
        ) : (
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => respond(true)}
              className="rounded-lg bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50"
            >
              I grant consent
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => respond(false)}
              className="rounded-lg border border-border px-5 py-2.5 text-sm font-semibold text-brand hover:bg-brand-soft disabled:opacity-50"
            >
              I decline
            </button>
          </div>
        )}
        {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
      </div>
    </div>
  );
}
