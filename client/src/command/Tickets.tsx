import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { FilePicker, Messages } from "../components/Conversation";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import { api } from "../lib/api";
import { friendlyError } from "../lib/nextPath";
import { CATEGORY, PRIORITY, STATUS, sendFiles, when } from "../lib/support";
import { ErrorFacts } from "./Monitoring";
import type { Me } from "./shared";
import { LoadState, useLoad } from "./pages";

const STAFF_STATUS: Record<string, string> = { ...STATUS, waiting: "Waiting for user" };
const small = "rounded-lg border border-border bg-white px-2 py-1.5 text-sm";

export function Tickets({ me }: { me: Me }) {
  const [params, setParams] = useSearchParams();
  const id = params.get("ticket");
  const view = params.get("view") || "open";
  const q = params.get("q") || "";
  const [typed, setTyped] = useState(q);
  const [offset, setOffset] = useState(0);
  const { data, error, reload } = useLoad<any>(`/command/tickets?view=${encodeURIComponent(view)}&q=${encodeURIComponent(q)}&offset=${offset}`);
  if (id) return <TicketView key={id} id={id} me={me} onOpen={(next) => setParams({ view, q, ticket: next })} onBack={() => { setParams({ view, q }); void reload(); }} />;
  const go = (next: string) => { setOffset(0); setTyped(""); setParams({ view: next }); };
  const tabs = [["open", "Open"], ["mine", "Mine"], ["overdue", "Overdue"], ...(data?.safetyReader ? [["safety", "Child safety"]] : []), ["done", "Finished"]];
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-text">Tickets</h1>
      {data?.unreadableSafety > 0 ? (
        <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm font-medium text-red-900">{data.unreadableSafety} child-safety report(s) wait and nobody may open them. Name a person in Support settings now.</p>
      ) : data?.noSafetyReader ? <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Nobody may open child-safety reports yet. Name a person in Support settings.</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Lists">
          {tabs.map(([key, label]) => (
            <button key={key} aria-pressed={!q && view === key} onClick={() => go(key)} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${!q && view === key ? "bg-brand text-white" : "bg-white text-text hover:bg-brand-soft"}`}>
              {label}{data?.counts[key] ? ` (${data.counts[key]})` : ""}
            </button>
          ))}
        </div>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setOffset(0); setParams({ view, q: typed.trim() }); }}>
          <Input aria-label="Search tickets" placeholder="Number, person, school or words" value={typed} onChange={(e) => setTyped(e.target.value)} maxLength={100} />
          <Button size="sm" variant="secondary">Search</Button>
        </form>
      </div>
      {!data ? <LoadState error={error} onRetry={() => void reload()} /> : data.tickets.length === 0 ? <p className="text-sm text-text-muted">{q ? "Nothing was found." : "This list is empty."}</p> : (
        <Card>
          <ul>
            {data.tickets.map((t: any) => (
              <li key={t.id} className="border-b border-border last:border-0">
                <button className="block w-full p-4 text-left text-sm hover:bg-muted" onClick={() => setParams({ view, q, ticket: t.id })}>
                  <span className="flex flex-wrap items-center gap-2">
                    <strong className="break-words text-text">{t.subject}</strong>
                    {t.overdue && <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-semibold text-red-800">Overdue</span>}
                    {t.priority !== "normal" && <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-semibold text-text">{PRIORITY[t.priority]}</span>}
                  </span>
                  <span className="mt-0.5 block text-text-muted">
                    {t.number}. {t.person || "Deleted account"}{t.schoolName ? `, ${t.schoolName}` : ""}. {CATEGORY[t.category]}. {STAFF_STATUS[t.status]}. {t.assignee ? `With ${t.assignee}` : "Not assigned"}.{t.dueAt ? ` Answer by ${when(t.dueAt)}.` : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {data && (offset > 0 || data.more) && (
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" disabled={offset === 0} onClick={() => setOffset(offset - 50)}>Previous</Button>
          <Button size="sm" variant="secondary" disabled={!data.more} onClick={() => setOffset(offset + 50)}>Next</Button>
        </div>
      )}
    </div>
  );
}

function TicketView({ id, me, onOpen, onBack }: { id: string; me: Me; onOpen: (id: string) => void; onBack: () => void }) {
  const path = `/command/tickets/${encodeURIComponent(id)}`;
  const { data, error, reload } = useLoad<any>(path);
  const [message, setMessage] = useState("");
  const [note, setNote] = useState(false);
  const [status, setStatus] = useState("waiting");
  const [files, setFiles] = useState<File[]>([]);
  const [round, setRound] = useState(0);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const act = useCallback(async (work: () => Promise<string | void>) => {
    setErr(""); setBusy(true);
    try { const warning = await work(); await reload(); if (warning) setErr(warning); } catch (e) { setErr(friendlyError(e)); } finally { setBusy(false); }
  }, [reload]);
  const put = (body: object) => {
    if ((body as any).category === "child_safety" && !window.confirm("Only the people named for child safety can open this ticket afterwards. Go on?")) return;
    void act(async () => { const r = await api(path, { method: "PUT", body: JSON.stringify(body) }); if (r.stillOpenable === false) onBack(); });
  };
  const send = (e: FormEvent) => {
    e.preventDefault();
    void act(async () => {
      const { messageId } = await api(`${path}/messages`, { method: "POST", body: JSON.stringify({ message, private: note, status }) });
      const warning = await sendFiles(`${path}/files`, messageId, files);
      setMessage(""); setFiles([]); setRound((n) => n + 1);
      return warning;
    });
  };
  const t = data?.ticket;
  return (
    <div className="space-y-4">
      <button className="text-sm font-medium text-brand hover:underline" onClick={onBack}>Back to the list</button>
      {!t ? <LoadState error={error} onRetry={() => void reload()} /> : (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="min-w-0 space-y-4 lg:col-span-2">
            <h1 className="break-words text-2xl font-bold text-text">{t.subject}</h1>
            <Messages messages={data.messages} filePath={`${path}/files`} you={t.person || "User"} />
            {t.mergedInto ? <p className="text-sm text-text">This is a duplicate. Continue in ticket {t.mergedInto}.</p> : (
              <Card className="p-4">
                <form onSubmit={send} className="space-y-3">
                  <div className="flex flex-wrap gap-4 text-sm text-text">
                    <label className="flex items-center gap-2"><input type="radio" name="kind" checked={!note} onChange={() => setNote(false)} />Answer to the person</label>
                    <label className="flex items-center gap-2"><input type="radio" name="kind" checked={note} onChange={() => setNote(true)} />Private note for staff</label>
                  </div>
                  <textarea aria-label={note ? "Private note" : "Answer"} rows={5} minLength={2} maxLength={5000} value={message} onChange={(e) => setMessage(e.target.value)} required className={`w-full rounded-lg border border-border px-3 py-2 text-sm ${note ? "bg-amber-50" : "bg-white"}`} />
                  <FilePicker key={round} files={files} onChange={setFiles} />
                  {!note && (
                    <label className="block text-sm text-text">After this answer the ticket is{" "}
                      <select className={small} value={status} onChange={(e) => setStatus(e.target.value)}><option value="waiting">waiting for the user</option><option value="open">still open</option><option value="resolved">resolved</option></select>
                    </label>
                  )}
                  <Button disabled={busy || (!note && t.status === "closed")}>{note ? "Save note" : "Send answer"}</Button>
                </form>
              </Card>
            )}
            {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
          </div>
          <Card className="h-fit space-y-4 p-4 text-sm text-text">
            <div>
              <p className="font-semibold">Ticket {t.number}{t.overdue ? <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-xs text-red-800">Overdue</span> : null}</p>
              <p className="break-words">{t.person || "Deleted account"}{t.visitor ? " (visitor)" : ""}</p>
              <p className="break-all text-text-muted">{t.email}</p>
              <p className="text-text-muted">{t.schoolName || "No school"}{t.shared ? ". The school can read this" : ""}</p>
              {t.openedFrom && <p className="text-text-muted">Opened from {t.openedFrom}</p>}
              <p className="text-text-muted">Opened {when(t.createdAt)}</p>
              {t.dueAt && <p className="text-text-muted">Answer by {when(t.dueAt)}</p>}
            </div>
            {([
              ["Status", "status", t.status, Object.entries(STAFF_STATUS).filter(([v]) => v !== "new" || t.status === "new")],
              ["Priority", "priority", t.priority, Object.entries(PRIORITY)],
              ["Category", "category", t.category, Object.entries(CATEGORY)],
              ["Assigned to", "assigneeId", t.assigneeId || "", [["", "Nobody"], ...data.agents.map((a: any) => [a.id, a.name])]],
            ] as [string, string, string, [string, string][]][]).map(([label, key, value, options]) => (
              <label key={key} className="block font-medium">{label}
                <select className={`${small} mt-1 w-full font-normal`} disabled={busy || (key === "status" && !!t.mergedInto) || (key === "priority" && t.category === "child_safety")} value={value} onChange={(e) => put({ [key]: e.target.value || null })}>
                  {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
            ))}
            {t.assigneeId !== me.userId && <Button size="sm" variant="secondary" disabled={busy} onClick={() => put({ assigneeId: me.userId })}>Assign to me</Button>}
            {t.errorRef && <div className="border-t border-border pt-3"><p className="mb-2 font-medium">Attached error</p>{data.fault ? <ErrorFacts e={data.fault} /> : <p className="text-text-muted">{t.errorRef}. The details were deleted after 30 days.</p>}</div>}
            {data.others.length > 0 && (
              <div>
                <p className="font-medium">Other tickets of this person</p>
                <ul className="mt-1 space-y-2">
                  {data.others.map((o: any) => (
                    <li key={o.id}>
                      <button className="text-left text-brand underline" onClick={() => onOpen(o.id)}>{o.number}: {o.subject}</button>
                      <span className="block text-text-muted">{o.merged ? "Merged into this ticket" : STAFF_STATUS[o.status]}</span>
                      {!o.merged && !t.mergedInto && o.status !== "closed" && t.status !== "closed" && (
                        <button className="text-xs underline" disabled={busy} onClick={() => { if (window.confirm(`Close this ticket as a duplicate of ${o.number}?`)) void act(async () => { await api(`${path}/merge`, { method: "POST", body: JSON.stringify({ into: o.number }) }); }); }}>This is a duplicate of it</button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}

const TIMES: [string, string][] = [["child_safety", "Child safety"], ["urgent", "Urgent"], ["high", "High"], ["normal", "Normal"], ["low", "Low"]];

export function SupportSettings() {
  const nav = useNavigate();
  const { data, error, reload } = useLoad<any>("/command/support-settings");
  const [times, setTimes] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState<any>(null);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => { if (data) setTimes(Object.fromEntries(Object.entries(data.times).map(([k, v]) => [k, String(v)]))); }, [data]);
  const save = async (path: string, body: object, done: string) => {
    setErr(""); setNotice("");
    try { await api(path, { method: "PUT", body: JSON.stringify(body) }); setAsking(null); setNotice(done); await reload(); }
    catch (e: any) { if (e?.code === "fresh_sign_in_required") nav("/command/sign-in?again=1&next=/command/support-settings"); else setErr(friendlyError(e)); }
  };
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-text">Support settings</h1>
      {notice && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      {!data ? <LoadState error={error} onRetry={() => void reload()} /> : (
        <>
          <Card className="p-5">
            <h2 className="font-semibold text-text">Child-safety reports</h2>
            <p className="mt-1 text-sm text-text-muted">Only the people you name here can open these reports. Name at least two. They get an email for each report.</p>
            <ul className="mt-3">
              {data.people.map((p: any) => (
                <li key={p.userId} className="border-t border-border py-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-all"><strong>{p.name}</strong>, {p.email}: {p.allowed ? "can open reports" : "cannot open reports"}</span>
                    <Button size="sm" variant="secondary" onClick={() => { setAsking(p); setReason(""); setErr(""); }}>{p.allowed ? "Remove" : "Allow"}</Button>
                  </div>
                  {asking?.userId === p.userId && (
                    <form className="mt-2 rounded-lg bg-muted p-3" onSubmit={(e) => { e.preventDefault(); void save(`/command/support-settings/readers/${p.userId}`, { allowed: !p.allowed, reason }, "Saved."); }}>
                      <label className="block font-medium">Reason<Input className="mt-1" value={reason} onChange={(e) => setReason(e.target.value)} minLength={5} maxLength={500} required autoFocus /></label>
                      <div className="mt-2 flex gap-2"><Button size="sm">Confirm</Button><Button size="sm" type="button" variant="secondary" onClick={() => setAsking(null)}>Cancel</Button></div>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          </Card>
          <Card className="p-5">
            <h2 className="font-semibold text-text">Answer times</h2>
            <p className="mt-1 text-sm text-text-muted">A ticket is overdue when a person waits longer than this. Users do not see these times.</p>
            <form className="mt-3 grid gap-3 sm:grid-cols-5" onSubmit={(e) => { e.preventDefault(); void save("/command/support-settings/times", Object.fromEntries(TIMES.map(([k]) => [k, Number(times[k])])), "The answer times were saved."); }}>
              {TIMES.map(([k, label]) => <label key={k} className="block text-sm font-medium text-text">{label} (hours)<Input className="mt-1" type="number" min={1} max={720} required value={times[k] || ""} onChange={(e) => setTimes({ ...times, [k]: e.target.value })} /></label>)}
              <div className="sm:col-span-5"><Button>Save times</Button></div>
            </form>
          </Card>
        </>
      )}
    </div>
  );
}
