import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";

type PendingDoc = { id: string; title: string; version: string; url: string };

export default function LegalAcceptanceGate({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<PendingDoc[] | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const res = await api("/legal/status");
      setPending(res.pending || []);
    } catch {
      setPending([]);
    }
  };

  useEffect(() => { load(); }, []);

  async function accept() {
    if (!pending?.length) return;
    setBusy(true);
    setError("");
    try {
      await api("/legal/accept", {
        method: "POST",
        body: JSON.stringify({
          legalAcceptance: {
            accepted: true,
            documents: pending.map((d) => ({ id: d.id, version: d.version })),
          },
        }),
      });
      setChecked({});
      await load();
    } catch (e: any) {
      setError(e.message || "Could not record acceptance.");
    } finally {
      setBusy(false);
    }
  }

  if (pending === null) {
    return <div className="p-8 text-sm text-text-muted">Checking legal acceptance…</div>;
  }
  if (pending.length === 0) return <>{children}</>;

  const allChecked = pending.every((d) => checked[d.id]);

  return (
    <div className="mx-auto max-w-xl p-6">
      <div className="rounded-[var(--radius-card)] border border-border bg-white p-8 shadow-[var(--shadow-card)]">
        <h1 className="text-xl font-bold text-brand">Updated legal documents</h1>
        <p className="mt-2 text-sm text-text-muted">
          Review and accept the following documents to continue using BIG SCHOOLS. Acceptance is required.
        </p>
        <ul className="mt-5 space-y-3">
          {pending.map((d) => (
            <li key={d.id} className="rounded-lg border border-border p-3">
              <label className="flex items-start gap-3 text-sm">
                <input
                  type="checkbox"
                  checked={!!checked[d.id]}
                  onChange={(e) => setChecked({ ...checked, [d.id]: e.target.checked })}
                  className="mt-1"
                />
                <span>
                  <Link to={d.url} target="_blank" className="font-semibold text-brand underline">
                    {d.title}
                  </Link>{" "}
                  <span className="text-text-muted">version {d.version}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        {error && <p className="mt-4 text-sm text-red-600">{error}</p>}
        <button
          type="button"
          disabled={!allChecked || busy}
          onClick={accept}
          className="mt-6 w-full rounded-lg bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50"
        >
          {busy ? "Recording acceptance…" : "Accept and continue"}
        </button>
        <p className="mt-3 text-xs text-text-muted">
          Your acceptance is recorded with the document version, your account, the school and a server timestamp in UTC.
        </p>
      </div>
    </div>
  );
}
