import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { FilePicker, Messages, ReplyForm, SafetyNotice } from "../components/Conversation";
import { useAttachedFault } from "../components/Measuring";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import { api } from "../lib/api";
import { friendlyError } from "../lib/nextPath";
import { CATEGORY, PRIORITY, STATUS, sendFiles, when, type Message, type Ticket } from "../lib/support";

const field = "mt-1 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm";

export default function Support() {
  const { tenant, tenantSlug } = useAuth();
  const [params, setParams] = useSearchParams();
  const [mine, setMine] = useState<Ticket[] | null>(null);
  const [shared, setShared] = useState<Ticket[] | null>(null);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const open = params.get("ticket");
  const openShared = params.get("shared");
  const show = (next: Record<string, string>) => setParams(next);

  const load = useCallback(async () => {
    setErr("");
    try { setMine((await api("/support/tickets")).tickets); } catch (e) { setErr(friendlyError(e)); }
    // Only school administrators get this list; for everybody else it is refused.
    if (tenantSlug) api("/support/school").then((d) => setShared(d.tickets)).catch(() => setShared(null));
  }, [tenantSlug]);
  useEffect(() => { void load(); }, [load]);

  if (open || openShared) return <TicketPage key={open || openShared} id={(open || openShared)!} readOnly={!open} onBack={() => { show({}); void load(); }} notice={notice} />;
  if (params.get("new")) return <NewTicket from={params.get("from") || ""} inSchool={!!tenantSlug} schoolName={tenant?.name} onCancel={() => show({})} onSent={(id, warning) => { setNotice(warning || "Your ticket was sent. We also email you when we answer."); show({ ticket: id }); }} />;

  const list = (tickets: Ticket[], key: "ticket" | "shared", empty: string) => tickets.length === 0 ? <p className="p-4 text-sm text-text-muted">{empty}</p> : (
    <ul>
      {tickets.map((t) => (
        <li key={t.id} className="border-b border-border last:border-0">
          <button className="block w-full p-4 text-left text-sm hover:bg-muted" onClick={() => { setNotice(""); show({ [key]: t.id }); }}>
            <span className="font-semibold text-text">{t.subject}</span>
            <span className="mt-0.5 block text-text-muted">Ticket {t.number}{t.person ? ` from ${t.person}` : ""}. {STATUS[t.status]}. {when(t.updatedAt)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-brand">Help and support</h1>
        <Button onClick={() => show({ new: "1", ...(params.get("from") ? { from: params.get("from")! } : {}) })}>New ticket</Button>
      </div>
      {err ? <p role="alert" className="text-sm text-red-600">{err} <button className="underline" onClick={() => void load()}>Try again</button></p> : null}
      <Card>
        <h2 className="border-b border-border px-4 py-3 font-semibold text-text">Your tickets</h2>
        {mine ? list(mine, "ticket", "You have no tickets. Open one when you need help.") : !err && <p className="p-4 text-sm text-text-muted">Loading…</p>}
      </Card>
      {shared && (
        <Card>
          <h2 className="border-b border-border px-4 py-3 font-semibold text-text">Shared with your school</h2>
          {list(shared, "shared", "Nobody has shared a ticket with the school.")}
        </Card>
      )}
    </div>
  );
}

function NewTicket({ from, inSchool, schoolName, onCancel, onSent }: { from: string; inSchool: boolean; schoolName?: string; onCancel: () => void; onSent: (id: string, warning: string) => void }) {
  const [form, setForm] = useState({ subject: "", category: "fault", priority: "normal", message: "", aboutSchool: inSchool, shareWithSchool: false });
  const [files, setFiles] = useState<File[]>([]);
  const fault = useAttachedFault();
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const safety = form.category === "child_safety";
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try {
      const made = await api("/support/tickets", { method: "POST", body: JSON.stringify({ ...form, shareWithSchool: form.aboutSchool && form.shareWithSchool && !safety, from, fault: fault.value }) });
      fault.sent();
      onSent(made.id, await sendFiles(`/support/tickets/${made.id}/files`, made.messageId, files));
    } catch (e) { setErr(friendlyError(e)); setBusy(false); }
  };
  return (
    <Card className="mx-auto max-w-2xl p-5">
      <h1 className="text-xl font-bold text-brand">New ticket</h1>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <label className="block text-sm font-medium text-text">What is it about?
          <select className={field} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{Object.entries(CATEGORY).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        {safety ? <SafetyNotice /> : (
          <label className="block text-sm font-medium text-text">How important is it?
            <select className={field} value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>{["low", "normal", "high"].map((v) => <option key={v} value={v}>{v === "high" ? "High: I cannot work" : PRIORITY[v]}</option>)}</select>
          </label>
        )}
        <label className="block text-sm font-medium text-text">Subject<Input className="mt-1" minLength={3} maxLength={150} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} required /></label>
        <label className="block text-sm font-medium text-text">What happened?
          <textarea className={field} rows={6} minLength={2} maxLength={5000} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} required />
          <span className="mt-1 block text-xs font-normal text-text-muted">{safety ? "Tell us what you know." : "Never send passwords or codes. Leave out students' names and marks."}</span>
        </label>
        <FilePicker files={files} onChange={setFiles} />
        {fault.field}
        {inSchool && (
          <div className="space-y-2 text-sm text-text">
            <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={form.aboutSchool} onChange={(e) => setForm({ ...form, aboutSchool: e.target.checked })} />This is about {schoolName || "my current school"}</label>
            {form.aboutSchool && !safety && <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={form.shareWithSchool} onChange={(e) => setForm({ ...form, shareWithSchool: e.target.checked })} />Let the school's administrators read this ticket</label>}
          </div>
        )}
        {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
        <div className="flex gap-2"><Button disabled={busy}>{busy ? "Sending…" : "Send"}</Button><Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button></div>
      </form>
    </Card>
  );
}

function TicketPage({ id, readOnly, notice, onBack }: { id: string; readOnly: boolean; notice: string; onBack: () => void }) {
  const path = `/support/${readOnly ? "school" : "tickets"}/${encodeURIComponent(id)}`;
  const [data, setData] = useState<{ ticket: Ticket; messages: Message[] } | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    setErr("");
    try { setData(await api(path)); } catch (e: any) { setErr(e?.status === 404 ? "This ticket does not exist, or it is not yours." : friendlyError(e)); }
  }, [path]);
  useEffect(() => { void load(); }, [load]);
  const change = async (body: object) => { setErr(""); try { await api(path, { method: "PUT", body: JSON.stringify(body) }); await load(); } catch (e) { setErr(friendlyError(e)); } };
  const t = data?.ticket;
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <button className="text-sm font-medium text-brand hover:underline" onClick={onBack}>Back to all tickets</button>
      {notice && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      {!t ? !err && <p className="text-sm text-text-muted">Loading…</p> : (
        <Card className="p-5">
          <h1 className="break-words text-xl font-bold text-text">{t.subject}</h1>
          <p className="mt-1 text-sm text-text-muted">Ticket {t.number}. {CATEGORY[t.category]}. {STATUS[t.status]}.{t.schoolName ? ` About ${t.schoolName}.` : ""}</p>
          {t.mergedInto && <p className="mt-2 text-sm text-text">We answer you in ticket {t.mergedInto}, which is about the same problem.</p>}
          {!readOnly && t.schoolName && t.category !== "child_safety" && (
            <label className="mt-3 flex items-start gap-2 text-sm text-text"><input type="checkbox" className="mt-1" checked={t.shared} onChange={(e) => void change({ shared: e.target.checked })} />The administrators of {t.schoolName} can read this ticket</label>
          )}
          <div className="mt-4"><Messages messages={data!.messages} filePath={`${path}/files`} /></div>
          {readOnly ? null : t.status === "closed" ? <p className="mt-4 text-sm text-text-muted">This ticket is closed. Open a new one if you need more help.</p> : (
            <>
              <ReplyForm withFiles onSend={async (message, files) => {
                const { messageId } = await api(`${path}/messages`, { method: "POST", body: JSON.stringify({ message }) });
                const warning = await sendFiles(`${path}/files`, messageId, files);
                await load();
                return warning;
              }} />
              {t.category !== "child_safety" && <button className="mt-4 text-sm text-text-muted underline" onClick={() => void change({ close: true })}>I no longer need help. Close this ticket</button>}
            </>
          )}
        </Card>
      )}
    </div>
  );
}
