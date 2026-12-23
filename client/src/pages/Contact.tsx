import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { Messages, ReplyForm, SafetyNotice } from "../components/Conversation";
import { useAttachedFault } from "../components/Measuring";
import { HiddenField } from "../components/LegalChecks";
import SchoolFrame from "../components/SchoolFrame";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";
import { api } from "../lib/api";
import { withHumanCheck } from "../lib/humanCheck";
import { friendlyError } from "../lib/nextPath";
import { CATEGORY, STATUS, type Message, type Ticket } from "../lib/support";

const field = "mt-1 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm";

/** The form for people without an account. */
export default function Contact() {
  const { user } = useAuth();
  const [form, setForm] = useState({ name: "", email: "", category: "question", subject: "", message: "", website: "" });
  const fault = useAttachedFault();
  const [sent, setSent] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try { setSent((await withHumanCheck((humanToken) => api("/public/support", { method: "POST", body: JSON.stringify({ ...form, humanToken, fault: fault.value }) }))).message); fault.sent(); }
    catch (e) { setErr(friendlyError(e)); }
    finally { setBusy(false); }
  };
  const input = (key: "name" | "email" | "subject", label: string, extra: object) => (
    <label className="block text-sm font-medium text-text">{label}<Input className="mt-1" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} required {...extra} /></label>
  );
  return (
    <SchoolFrame school={null} title="Contact support" intro="Write to the BigSchools team.">
      {sent ? <p role="status" className="text-sm text-text">{sent}</p> : (
        <>
          {user && <p className="mb-4 text-sm text-text">You are signed in. <Link to="/support?new=1" className="font-medium text-brand underline">Open a ticket in your account</Link> to follow it there.</p>}
          <form onSubmit={submit} className="space-y-4">
            {input("name", "Your name", { autoComplete: "name", minLength: 2, maxLength: 120 })}
            {input("email", "Email address", { type: "email", autoComplete: "email" })}
            <label className="block text-sm font-medium text-text">What is it about?
              <select className={field} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{Object.entries(CATEGORY).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            </label>
            {form.category === "child_safety" && <SafetyNotice />}
            {input("subject", "Subject", { minLength: 3, maxLength: 150 })}
            <label className="block text-sm font-medium text-text">Message
              <textarea className={field} rows={5} minLength={2} maxLength={5000} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} required />
              <span className="mt-1 block text-xs font-normal text-text-muted">Never send passwords or codes. For a question about your child, contact the school.</span>
            </label>
            {fault.field}
            <HiddenField value={form.website} onChange={(website) => setForm({ ...form, website })} />
            {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
            <Button className="w-full" disabled={busy}>{busy ? "Sending…" : "Send"}</Button>
          </form>
          <p className="mt-3 text-xs text-text-muted">We use these details only to answer you. See our <Link to="/legal/privacy" className="underline">Privacy Policy</Link>.</p>
        </>
      )}
    </SchoolFrame>
  );
}

/** Opened from the link in a visitor's email. The key is after the #, so it is not sent in the page address. */
export function VisitorTicket() {
  const key = useLocation().hash.slice(1);
  const [data, setData] = useState<{ ticket: Ticket; messages: Message[] } | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try { setData(await api("/public/support/open", { method: "POST", body: JSON.stringify({ key }) })); setErr(""); }
    catch (e) { setErr(friendlyError(e)); }
  }, [key]);
  useEffect(() => { void load(); }, [load]);
  const t = data?.ticket;
  return (
    <SchoolFrame school={null} title="Your support ticket" intro="Do not share this private link.">
      {err ? <p role="alert" className="text-sm text-red-600">{err} <Link to="/contact" className="underline">Write to us again</Link></p> : !t ? <p className="text-sm text-text-muted">Loading…</p> : (
        <>
          <h2 className="break-words font-semibold text-text">{t.subject}</h2>
          <p className="mb-4 text-sm text-text-muted">Ticket {t.number}. {STATUS[t.status]}.{t.mergedInto ? ` We answer you in ticket ${t.mergedInto}.` : ""}</p>
          <Messages messages={data!.messages} />
          {t.status === "closed" ? <p className="mt-4 text-sm text-text-muted">This ticket is closed. <Link to="/contact" className="underline">Write to us again</Link> if you need more help.</p>
            : <ReplyForm withFiles={false} onSend={async (message) => { await api("/public/support/reply", { method: "POST", body: JSON.stringify({ key, message }) }); await load(); }} />}
        </>
      )}
    </SchoolFrame>
  );
}
