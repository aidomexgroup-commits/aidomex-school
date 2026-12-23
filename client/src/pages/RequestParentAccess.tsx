import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import SignInForm from "../components/SignInForm";
import SchoolFrame, { usePublicSchool } from "../components/SchoolFrame";
import LegalChecks, { acceptance, allAccepted, type LegalDoc } from "../components/LegalChecks";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";
import { api } from "../lib/api";
import { friendlyError } from "../lib/nextPath";

type SentRequest = { id: string; schoolSlug: string; childReference: string; childName: string; status: string };
export const REQUEST_STATUS: Record<string, string> = { pending: "Waiting for the school", approved: "Approved", rejected: "Not approved", cancelled: "Cancelled", ended: "Connection ended by the school" };

export default function RequestParentAccess() {
  const { slug = "" } = useParams<{ slug: string }>();
  const { user, loading, logout } = useAuth();
  const school = usePublicSchool(slug);
  const blank = { childReference: "", childName: "", parentName: "", relationship: "mother", phone: "" };
  const [form, setForm] = useState(blank);
  const [sent, setSent] = useState<SentRequest[]>([]);
  const [docs, setDocs] = useState<LegalDoc[]>([]);
  const [agreed, setAgreed] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api("/access/parent-requests");
      setSent((d.requests || []).filter((r: SentRequest) => r.schoolSlug === slug));
      setDocs(d.legalPending || []);
    }
    catch { /* the form still works without the list */ }
  }, [slug]);
  useEffect(() => { if (user) void load(); else setSent([]); }, [user, load]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr(""); setNotice(""); setBusy(true);
    try {
      const d = await api("/access/parent-requests", { method: "POST", body: JSON.stringify({ ...form, phone: form.phone || undefined, schoolSlug: slug, legalAcceptance: docs.length ? acceptance(docs, agreed) : undefined }) });
      setNotice(d.message);
      setForm({ ...blank, parentName: form.parentName, relationship: form.relationship, phone: form.phone });
      await load();
    } catch (e) { setErr(friendlyError(e)); }
    finally { setBusy(false); }
  };
  const field = (key: "childReference" | "childName" | "parentName" | "phone", label: string, hint?: string, extra: object = {}) => (
    <label className="block text-sm font-medium text-text">
      {label}
      <Input className="mt-1" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} required {...extra} />
      {hint ? <span className="mt-1 block text-xs font-normal text-text-muted">{hint}</span> : null}
    </label>
  );

  return (
    <SchoolFrame slug={slug} school={school} title="Request parent access" intro={school ? `Ask ${school.name} to connect you to your child.` : "Ask your school to connect you to your child."}>
      {loading ? (
        <p className="text-sm text-text-muted">Loading…</p>
      ) : !user ? (
        <>
          <p className="mb-4 text-sm text-text-muted">First confirm your email address. If you are new, this also creates your account.</p>
          <SignInForm slug={slug} startWithCode onSignedIn={() => { /* the form below appears */ }} />
        </>
      ) : (
        <>
          <p className="mb-4 text-sm text-text-muted">
            Signed in as <span className="break-all font-medium text-text">{user.email}</span>.{" "}
            <button type="button" className="font-medium text-brand hover:underline" onClick={() => void logout()}>Use another account</button>
          </p>
          <form onSubmit={submit} className="space-y-4">
            {field("childReference", "Child's admission number or school reference", "It is on the report card. You can also ask the school for it.", { maxLength: 60 })}
            {field("childName", "Child's full name", undefined, { maxLength: 120 })}
            {field("parentName", "Your full name", undefined, { autoComplete: "name", maxLength: 120 })}
            <label className="block text-sm font-medium text-text">
              Your relationship to the child
              <select value={form.relationship} onChange={(e) => setForm({ ...form, relationship: e.target.value })} className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm">
                <option value="mother">Mother</option><option value="father">Father</option><option value="guardian">Guardian</option><option value="other">Other</option>
              </select>
            </label>
            {field("phone", "Phone number (optional)", undefined, { type: "tel", autoComplete: "tel", required: false, maxLength: 40 })}
            {docs.length > 0 && <LegalChecks docs={docs} agreed={agreed} onChange={setAgreed} />}
            {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
            {notice && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
            <Button className="w-full" disabled={busy || !allAccepted(docs, agreed)}>{busy ? "Sending…" : "Send request"}</Button>
          </form>
          <p className="mt-3 text-xs text-text-muted">The school checks every request. You see nothing about a child until it approves you. See our <Link to="/legal/privacy" className="underline">Privacy Policy</Link>.</p>
          {sent.length > 0 && (
            <section className="mt-5 border-t border-border/60 pt-4">
              <h2 className="text-sm font-semibold text-text">Your requests</h2>
              <ul className="mt-2 space-y-2 text-sm">
                {sent.map((r) => (
                  <li key={r.id} className="flex justify-between gap-3">
                    <span className="min-w-0 break-words">{r.childName} ({r.childReference})</span>
                    <span className="shrink-0 text-text-muted">{REQUEST_STATUS[r.status] || r.status}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="mt-4 text-center text-sm"><Link to={`/home?school=${encodeURIComponent(slug)}`} className="font-medium text-brand hover:underline">Go to my dashboard</Link></p>
        </>
      )}
    </SchoolFrame>
  );
}
