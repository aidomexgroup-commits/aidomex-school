import { useCallback, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import ReasonForm from "../components/ReasonForm";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import { api } from "../lib/api";
import { friendlyError } from "../lib/nextPath";

const TABS = [["requests", "Parent requests"], ["links", "Parent links"], ["members", "Members"]] as const;
const ROLE: Record<string, string> = { owner: "Owner", admin: "Administrator", teacher: "Teacher", bursar: "Bursar", staff: "Staff", parent: "Parent", student: "Student" };
const STATUS: Record<string, string> = { active: "Active", pending: "Waiting", invited: "Invited", suspended: "Suspended", revoked: "Access ended" };
const day = (iso: string | null) => (iso ? new Date(/Z|\+/.test(iso) ? iso : iso.replace(" ", "T") + "Z").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "");

function useList(path: string) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    setError("");
    try { setData(await api(path)); } catch (e) { setData(null); setError(friendlyError(e)); }
  }, [path]);
  useEffect(() => { void load(); }, [load]);
  return { data, load, error };
}
/** Sends a decision, then shows the new state of the list. */
function useDecide(load: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [err, setErr] = useState("");
  const decide = async (path: string, body: object, done: string) => {
    setBusy(true); setErr(""); setNotice("");
    try { await api(path, { method: "POST", body: JSON.stringify(body) }); setNotice(done); await load(); return null; }
    catch (e: any) { setErr(friendlyError(e)); return (e?.code as string) || "error"; }
    finally { setBusy(false); }
  };
  const messages = (
    <>
      {notice && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
      {err && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{err}</p>}
    </>
  );
  return { busy, decide, messages };
}
function State({ data, error, load, empty, children }: { data: any[] | undefined; error: string; load: () => Promise<void>; empty: string; children: ReactNode }) {
  if (error) return <p role="alert" className="text-sm text-red-600">{error} <button className="font-medium text-brand hover:underline" onClick={() => void load()}>Try again</button></p>;
  if (!data) return <p className="text-sm text-text-muted">Loading…</p>;
  return data.length ? <>{children}</> : <p className="text-sm text-text-muted">{empty}</p>;
}
function Search({ label, onSearch }: { label: string; onSearch: (q: string) => void }) {
  const [q, setQ] = useState("");
  return <form className="flex max-w-md gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); onSearch(q.trim()); }}><Input aria-label={label} placeholder={label} value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} /><Button variant="secondary" className="shrink-0">Search</Button></form>;
}

export default function People() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find(([key]) => key === params.get("tab"))?.[0] || "requests";
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-text">Parents & Access</h1>
        <p className="mt-1 text-sm text-text-muted">Decide who may see a child and who keeps access to the school. Teachers and staff join by <Link to="/workforce" className="font-medium text-brand hover:underline">invitation</Link>.</p>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Lists">
        {TABS.map(([key, label]) => <button key={key} aria-pressed={tab === key} onClick={() => setParams(key === "requests" ? {} : { tab: key })} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${tab === key ? "bg-brand text-white" : "border border-border bg-white text-text hover:text-brand"}`}>{label}</button>)}
      </div>
      {tab === "requests" ? <Requests /> : tab === "links" ? <Links /> : <Members />}
    </div>
  );
}

function Requests() {
  const [decided, setDecided] = useState(false);
  const { data, error, load } = useList(`/people/requests${decided ? "?status=decided" : ""}`);
  const { busy, decide, messages } = useDecide(load);
  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 text-sm text-text"><input type="checkbox" checked={decided} onChange={(e) => setDecided(e.target.checked)} />Show decided requests</label>
      {messages}
      <State data={data?.requests} error={error} load={load} empty={decided ? "Nothing was decided yet." : "No parent is waiting."}>
        {data?.requests.map((r: any) => r.status === "pending"
          ? <Request key={r.id} r={r} busy={busy} onDecide={(body, done) => decide(`/people/requests/${r.id}`, body, done)} />
          : (
            <Card key={r.id} className="p-4 text-sm">
              <p className="font-semibold text-text">{r.parentName}, for {r.childName} ({r.childReference})</p>
              <p className="text-text-muted">{r.status === "approved" ? "Approved" : r.status === "rejected" ? "Not approved" : "Cancelled"} {day(r.decidedAt)}{r.decidedBy ? ` by ${r.decidedBy}` : ""}. {r.reason}</p>
            </Card>
          ))}
      </State>
    </div>
  );
}

type Student = { id: string; name: string; admissionNo: string | null; status: string; className: string | null; contacts: string | null };
function Request({ r, busy, onDecide }: { r: any; busy: boolean; onDecide: (body: object, done: string) => Promise<string | null> }) {
  // Nothing is chosen in advance: the administrator compares and picks.
  const [child, setChild] = useState<Student | null>(null);
  const [found, setFound] = useState<Student[] | null>(null);
  const [searchError, setSearchError] = useState("");
  const [asking, setAsking] = useState<"approve" | "reject" | null>(null);
  const list: Student[] = found || r.matches;
  const search = async (q: string) => {
    setChild(null); setAsking(null); setSearchError("");
    if (!q) { setFound(null); return; }
    try { setFound((await api(`/people/students?q=${encodeURIComponent(q)}`)).students); } catch (e) { setSearchError(friendlyError(e)); }
  };
  return (
    <Card className="p-4 text-sm">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="min-w-0">
          <h2 className="font-semibold text-text">{r.parentName}</h2>
          <p className="break-all text-text">{r.email}{r.phone ? `, ${r.phone}` : ""}</p>
          <p className="text-text-muted">Says: {r.relationship} of <strong className="text-text">{r.childName}</strong>, reference <strong className="text-text">{r.childReference}</strong></p>
          <p className="text-text-muted">Sent {day(r.createdAt)}.{r.currentRole && r.currentRole !== "parent" ? ` Already ${ROLE[r.currentRole] || r.currentRole} here.` : ""}</p>
          {!r.emailConfirmed && <p className="mt-1 font-medium text-amber-800">The email address is not confirmed yet.</p>}
        </div>
        <fieldset className="min-w-0">
          <legend className="font-semibold text-text">{found ? "Children found" : "Child with this reference"}</legend>
          {list.length === 0 && <p className="text-text-muted">No child found. Search by name or number.</p>}
          {list.map((s) => (
            <label key={s.id} className={`mt-2 flex cursor-pointer items-start gap-2 rounded-lg border p-2 ${child?.id === s.id ? "border-brand bg-brand-soft" : "border-border"}`}>
              <input type="radio" name={`child-${r.id}`} className="mt-1" checked={child?.id === s.id} onChange={() => setChild(s)} />
              <span className="min-w-0 break-words"><strong>{s.name}</strong>{s.className ? `, ${s.className}` : ""}{s.admissionNo ? `, ${s.admissionNo}` : ""}{s.status !== "active" ? ` (${s.status})` : ""}<span className="block text-text-muted">{s.contacts ? `Contacts on record: ${s.contacts}` : "No contacts on record."}</span></span>
            </label>
          ))}
          <div className="mt-2"><Search label="Find another child" onSearch={(q) => void search(q)} /></div>
          {searchError && <p role="alert" className="mt-1 text-red-600">{searchError}</p>}
        </fieldset>
      </div>
      {asking ? (
        <ReasonForm key={asking} busy={busy} label={asking === "approve" ? "How did you check that this is the parent?" : "Reason. Only the school sees it."} onCancel={() => setAsking(null)}
          onSend={(reason) => void onDecide(asking === "approve" ? { decision: "approve", studentId: child!.id, reason } : { decision: "reject", reason }, asking === "approve" ? `${r.parentName} can now see ${child!.name}.` : `The request of ${r.parentName} was not approved.`)}>
          {asking === "approve" && <p className="mb-2 text-text">{r.parentName} will see the records of <strong>{child!.name}</strong>.</p>}
        </ReasonForm>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={!child || busy} onClick={() => setAsking("approve")}>Approve</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => setAsking("reject")}>Do not approve</Button>
          {!child && <span className="text-text-muted">Choose the child first.</span>}
        </div>
      )}
    </Card>
  );
}

const LISTS = [["waiting", "Waiting"], ["approved", "Approved"], ["closed", "Not approved or removed"]] as const;
const LINK_STATUS: Record<string, [string, "success" | "warning" | "danger"]> = { pending: ["Waiting", "warning"], approved: ["Approved", "success"], rejected: ["Not approved", "danger"], revoked: ["Removed", "danger"] };
const CHECK = "How did you check that this is the parent?";

function Links() {
  const [q, setQ] = useState("");
  const [list, setList] = useState<(typeof LISTS)[number][0]>("waiting");
  const { data, error, load } = useList(`/people/links?status=${list}&q=${encodeURIComponent(q)}`);
  const { busy, decide, messages } = useDecide(load);
  const [asking, setAsking] = useState<{ id: string; action: "approve" | "remove" } | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  // Nothing is ticked in advance, and there is no "all": every parent is chosen by a person.
  const [ticked, setTicked] = useState<string[]>([]);
  const [together, setTogether] = useState(false);
  const [result, setResult] = useState<{ approved: number; failed: { name: string; error: string }[] } | null>(null);
  const [failed, setFailed] = useState("");
  const [sending, setSending] = useState(false);
  const links: any[] = data?.links || [];
  const chosen = links.filter((l) => ticked.includes(l.id));
  const reset = () => { setTicked([]); setTogether(false); setAsking(null); setHistory(null); setResult(null); setFailed(""); };
  const approveTogether = async (reason: string) => {
    setSending(true); setFailed("");
    try {
      const r = await api("/people/links/approve", { method: "POST", body: JSON.stringify({ ids: chosen.map((l) => l.id), reason }) });
      setResult({ approved: r.approved, failed: r.results.filter((x: any) => !x.ok).map((x: any) => ({ name: chosen.find((l) => l.id === x.id)?.parentName || "", error: x.error })) });
      setTicked([]); setTogether(false);
      await load();
    } catch (e) { setFailed(friendlyError(e)); }
    finally { setSending(false); }
  };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Status">
        {LISTS.map(([key, label]) => <button key={key} aria-pressed={list === key} onClick={() => { reset(); setList(key); }} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${list === key ? "bg-brand-soft text-brand" : "text-text-muted hover:text-brand"}`}>{label}{data?.counts ? ` (${data.counts[key]})` : ""}</button>)}
      </div>
      <Search label="Parent, child or number" onSearch={(v) => { reset(); setQ(v); }} />
      {messages}
      {result && <div role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{result.approved} approved.{result.failed.length > 0 && <ul className="mt-1 list-disc pl-5 text-red-700">{result.failed.map((f, i) => <li key={i}>{f.name}: {f.error}</li>)}</ul>}</div>}
      {failed && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{failed}</p>}
      <State data={data?.links} error={error} load={load} empty={q ? "Nothing was found." : list === "waiting" ? "No parent is waiting for a decision." : "There is nothing here yet."}>
        {list === "waiting" && (together && chosen.length > 0 ? (
          <Card className="p-4 text-sm">
            <p className="font-semibold text-text">{chosen.length === 1 ? "This parent will see this child:" : "These parents will see these children:"}</p>
            <ul className="mt-2 list-disc pl-5 text-text">{chosen.map((l) => <li key={l.id}>{l.parentName}: {l.childName}</li>)}</ul>
            <ReasonForm busy={sending} label={CHECK} onCancel={() => setTogether(false)} onSend={(reason) => void approveTogether(reason)} />
          </Card>
        ) : (
          <div className="flex flex-wrap items-center gap-3 text-sm text-text-muted"><Button size="sm" disabled={!chosen.length || busy} onClick={() => { setAsking(null); setResult(null); setTogether(true); }}>Approve selected ({chosen.length})</Button>Tick only parents you have checked. Up to 50 at a time.</div>
        ))}
        <Card>
          <ul>
            {links.map((l: any) => (
              <li key={l.id} className="border-b border-border p-4 text-sm last:border-0">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    {l.status === "pending" && <input type="checkbox" className="mt-1 h-4 w-4 shrink-0" aria-label={`Select ${l.parentName} for ${l.childName}`} disabled={together || !l.emailConfirmed || (ticked.length >= 50 && !ticked.includes(l.id))} checked={ticked.includes(l.id)} onChange={(e) => setTicked(e.target.checked ? [...ticked, l.id] : ticked.filter((x) => x !== l.id))} />}
                    <div className="min-w-0">
                      <p className="font-semibold text-text">{l.childName}{l.className ? `, ${l.className}` : ""}{l.admissionNo ? `, ${l.admissionNo}` : ""}{l.childStatus !== "active" ? ` (${l.childStatus})` : ""} <Badge tone={LINK_STATUS[l.status][1]}>{LINK_STATUS[l.status][0]}</Badge></p>
                      <p className="text-text [overflow-wrap:anywhere]">{l.parentName}{l.relationship ? ` (${l.relationship})` : ""}, {l.email}{l.phone ? `, ${l.phone}` : ""}</p>
                      {l.accountName && l.accountName !== l.parentName && <p className="text-text-muted">Name on the account: {l.accountName}</p>}
                      {l.status === "pending" ? (!l.emailConfirmed && <p className="font-medium text-amber-800">The email address is not confirmed yet. The parent has to sign in with an email code first.</p>)
                        : <p className="text-text-muted">{day(l.decidedAt)}{l.decidedBy ? ` by ${l.decidedBy}` : ""}. {l.reason}</p>}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    {l.status === "pending" && <Button size="sm" disabled={busy || together || !l.emailConfirmed} onClick={() => setAsking({ id: l.id, action: "approve" })}>Approve</Button>}
                    {["pending", "approved"].includes(l.status) && <Button size="sm" variant="secondary" disabled={busy || together} onClick={() => setAsking({ id: l.id, action: "remove" })}>{l.status === "pending" ? "Do not approve" : "Remove"}</Button>}
                    <Button size="sm" variant="ghost" aria-expanded={history === l.id} onClick={() => setHistory(history === l.id ? null : l.id)}>History</Button>
                  </div>
                </div>
                {history === l.id && <History id={l.id} />}
                {asking?.id === l.id && <ReasonForm key={asking!.action} busy={busy} label={asking!.action === "approve" ? CHECK : "Reason. Only the school sees it."} onCancel={() => setAsking(null)}
                  onSend={(reason) => void decide(`/people/links/${l.id}`, { action: asking!.action, reason }, asking!.action === "approve" ? `${l.parentName} can now see ${l.childName}.` : `${l.parentName} cannot see ${l.childName}.`).then((no) => { if (!no) setAsking(null); })} />}
              </li>
            ))}
          </ul>
        </Card>
      </State>
      {data?.counts?.noAccount > 0 && <p className="text-sm text-text-muted">{data.counts.noAccount} {data.counts.noAccount === 1 ? "contact has" : "contacts have"} no BigSchools account. They see nothing, and there is nothing to decide.</p>}
    </div>
  );
}
const EVENT: Record<string, string> = { "parent_link.approved": "Approved", "parent_link.rejected": "Not approved", "parent_link.revoked": "Removed", "guardian.created": "Contact added" };
function History({ id }: { id: string }) {
  const { data, error, load } = useList(`/people/links/${id}/history`);
  return <div className="mt-3 rounded-lg bg-muted p-3"><State data={data?.history} error={error} load={load} empty="Nothing was decided yet."><ul className="space-y-1">{data?.history.map((h: any, i: number) => <li key={i} className="text-text">{day(h.at)}: {EVENT[h.action] || h.action}{h.by ? ` by ${h.by}` : ""}{h.reason ? `. ${h.reason}` : ""}</li>)}</ul></State></div>;
}

function Members() {
  const [q, setQ] = useState("");
  const { data, error, load } = useList(`/people/members?q=${encodeURIComponent(q)}`);
  const { busy, decide, messages } = useDecide(load);
  const [asking, setAsking] = useState<{ id: string; action: string } | null>(null);
  const [teaching, setTeaching] = useState<string | null>(null);
  const LABEL: Record<string, string> = { suspend: "Reason for pausing this person's access", revoke: "Reason for ending this person's access", twostep: "How did you check that it is this person who lost the phone?", restore: "Reason for giving access back", parent: "Reason for giving access back, only as a parent" };
  return (
    <div className="space-y-4">
      <Search label="Name or email" onSearch={setQ} />
      {messages}
      <State data={data?.members} error={error} load={load} empty="Nobody was found.">
        <Card>
          <ul>
            {data?.members.map((m: any) => {
              const staff = !["parent", "student"].includes(m.role);
              const ask = (action: string) => { setTeaching(null); setAsking({ id: m.id, action }); };
              return (
                <li key={m.id} className="border-b border-border p-4 text-sm last:border-0">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-text">{m.name || m.email}{m.you ? " (you)" : ""} <Badge tone={m.status === "active" ? "success" : m.status === "pending" || m.status === "invited" ? "warning" : "danger"}>{STATUS[m.status] || m.status}</Badge></p>
                      <p className="break-all text-text">{m.email}</p>
                      <p className="text-text-muted">{ROLE[m.role] || m.role}{m.classes ? `, ${m.classes} ${m.classes === 1 ? "class" : "classes"}` : ""}{m.children ? `, ${m.children} ${m.children === 1 ? "child" : "children"} connected` : ""}{m.status === "pending" && m.role === "parent" ? ". Waits until a child is approved" : ""}</p>
                      {["suspended", "revoked"].includes(m.status) && <p className="text-text-muted">{day(m.changedAt)}{m.changedBy ? ` by ${m.changedBy}` : ""}. {m.reason}</p>}
                    </div>
                    {!m.you && (
                      <div className="flex flex-wrap gap-2">
                        {m.status === "active" && staff && <Button size="sm" variant="secondary" onClick={() => { setAsking(null); setTeaching(teaching === m.id ? null : m.id); }}>Classes</Button>}
                        {m.status === "active" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => ask("suspend")}>Pause</Button>}
                        {["suspended", "revoked"].includes(m.status) && <Button size="sm" disabled={busy} onClick={() => ask("restore")}>Give access back</Button>}
                        {["suspended", "revoked"].includes(m.status) && staff && <Button size="sm" variant="secondary" disabled={busy} onClick={() => ask("parent")}>Only as a parent</Button>}
                        {m.status === "active" && m.twoStep && <Button size="sm" variant="secondary" disabled={busy} onClick={() => ask("twostep")}>Lost phone</Button>}
                        {m.status !== "revoked" && <Button size="sm" variant="secondary" disabled={busy} onClick={() => ask("revoke")}>End access</Button>}
                      </div>
                    )}
                    {m.you && m.status === "active" && staff && <Button size="sm" variant="secondary" onClick={() => setTeaching(teaching === m.id ? null : m.id)}>Classes</Button>}
                  </div>
                  {asking?.id === m.id && <ReasonForm key={asking!.action} busy={busy} label={LABEL[asking!.action]} onCancel={() => setAsking(null)}
                    onSend={(reason) => void (asking!.action === "twostep" ? decide(`/people/members/${m.id}/reset-two-step`, { reason }, `Two-step sign-in of ${m.name || m.email} was reset. They were signed out and got an email.`) : decide(`/people/members/${m.id}/status`, { action: asking!.action === "parent" ? "restore" : asking!.action, asParent: asking!.action === "parent" || undefined, reason }, `The access of ${m.name || m.email} was changed.`)).then((failed) => { if (!failed) setAsking(null); })} />}
                  {teaching === m.id && <Classes id={m.id} onChanged={load} />}
                </li>
              );
            })}
          </ul>
        </Card>
      </State>
    </div>
  );
}

function Classes({ id, onChanged }: { id: string; onChanged: () => Promise<void> }) {
  const { data, error, load } = useList(`/people/members/${id}/classes`);
  const { busy, decide, messages } = useDecide(async () => { await load(); await onChanged(); });
  const [classId, setClassId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [replace, setReplace] = useState(false);
  if (!data) return <State data={undefined} error={error} load={load} empty="">{null}</State>;
  const pick = (label: string, value: string, set: (v: string) => void, options: any[]) => (
    <label className="block font-medium text-text">{label}
      <select value={value} onChange={(e) => { set(e.target.value); setReplace(false); }} className="mt-1 block w-full rounded-lg border border-border bg-white px-3 py-2 font-normal">
        <option value="">Choose</option>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
    </label>
  );
  return (
    <div className="mt-3 space-y-3 rounded-lg border border-border p-3">
      {messages}
      {data.assigned.length === 0 ? <p className="text-text-muted">No class is assigned.</p> : (
        <ul className="space-y-1">{data.assigned.map((a: any) => (
          <li key={a.id}>{a.className}, {a.subjectName} <button className="ml-2 font-medium text-brand hover:underline" onClick={() => { setAdding(false); setRemoving(a.id); }}>Remove</button>
            {removing === a.id && <ReasonForm busy={busy} label="Reason" onCancel={() => setRemoving(null)} onSend={(reason) => void decide(`/people/members/${id}/classes/${a.id}/remove`, { reason }, "The class was removed.").then((failed) => { if (!failed) setRemoving(null); })} />}
          </li>
        ))}</ul>
      )}
      {data.classes.length === 0 || data.subjects.length === 0 ? <p className="text-text-muted">Add classes and subjects under <Link to="/academics" className="font-medium text-brand hover:underline">Academics</Link> first.</p> : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">{pick("Class", classId, setClassId, data.classes)}{pick("Subject", subjectId, setSubjectId, data.subjects)}</div>
          {adding ? <ReasonForm busy={busy} label={replace ? "Reason for replacing the teacher" : "Reason"} onCancel={() => { setAdding(false); setReplace(false); }}
            onSend={(reason) => void decide(`/people/members/${id}/classes`, { classId, subjectId, replace: replace || undefined, reason }, "The class was assigned.").then((failed) => { if (!failed) { setAdding(false); setReplace(false); setSubjectId(""); } else if (failed === "has_teacher") setReplace(true); })}>
            {replace && <p className="mb-2 font-medium text-amber-800">Confirm again to replace that teacher.</p>}
          </ReasonForm> : <Button size="sm" disabled={!classId || !subjectId} onClick={() => { setRemoving(null); setAdding(true); }}>Assign class</Button>}
        </>
      )}
    </div>
  );
}
