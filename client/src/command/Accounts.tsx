import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import { api } from "../lib/api";
import { friendlyError } from "../lib/nextPath";
import { ReasonForm } from "./Registrations";
import { LoadState, useLoad, when } from "./pages";
import type { Me } from "./shared";

const KIND: Record<string, string> = {
  warn: "Warning", limit: "Limited to reading", suspend: "Suspended", reinstate: "Reinstated", sign_out: "Signed out everywhere",
  listing_hidden: "Public page declined or hidden", listing_approved: "Public page approved",
};
const APPEAL: Record<string, string> = { open: "Appeal waiting", accepted: "Appeal accepted", refused: "Appeal refused" };
const ROLE: Record<string, string> = { owner: "Owner", admin: "Administrator", teacher: "Teacher", bursar: "Bursar", staff: "Staff", parent: "Parent", student: "Student" };
const LISTING: Record<string, string> = { none: "Not requested", pending: "Waiting for approval", approved: "Approved", declined: "Declined or hidden" };
const canModerate = (me: Me) => ["owner", "moderator"].includes(me.role);

export function Status({ status, limited }: { status: string; limited: boolean }) {
  const bad = ["suspended", "cancelled"].includes(status);
  const text = bad ? status[0].toUpperCase() + status.slice(1) : limited ? "Limited" : status === "trial" ? "Trial" : "Active";
  return <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${bad ? "bg-red-100 text-red-800" : limited ? "bg-amber-100 text-amber-900" : "bg-green-100 text-green-800"}`}>{text}</span>;
}

/** Sends a serious change. After a long time it leads to a new sign-in and back. */
function useSerious(back: string, reload: () => Promise<void>) {
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const send = async (path: string, body: object, done: string | ((r: any) => string)): Promise<boolean> => {
    setErr(""); setNotice(""); setBusy(true);
    try {
      const r = await api(path, { method: "POST", body: JSON.stringify(body) });
      setNotice(typeof done === "string" ? done : done(r));
      await reload();
      return true;
    } catch (e: any) {
      if (e?.code === "fresh_sign_in_required") nav(`/command/sign-in?again=1&next=${encodeURIComponent(back)}`);
      else setErr(friendlyError(e));
      return false;
    } finally { setBusy(false); }
  };
  const messages = (
    <>
      {notice && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
    </>
  );
  return { busy, send, messages };
}

function Facts({ items }: { items: [string, React.ReactNode][] }) {
  return <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">{items.map(([k, v]) => <div key={k}><dt className="text-text-muted">{k}</dt><dd className="break-words font-medium text-text">{v}</dd></div>)}</dl>;
}

function History({ actions }: { actions: any[] }) {
  return (
    <Card>
      <h2 className="border-b border-border px-4 py-3 font-semibold text-text">Past actions</h2>
      {actions.length === 0 ? <p className="p-4 text-sm text-text-muted">Nothing has been done here.</p> : (
        <ol>
          {actions.map((a) => (
            <li key={a.id} className="border-b border-border px-4 py-3 text-sm last:border-0">
              <p className="font-semibold text-text">{KIND[a.kind]}{a.status === "requested" ? " (asked for, not confirmed)" : a.status === "refused" ? " (asked for, refused)" : ""}</p>
              <p className="break-words text-text">{a.reason}</p>
              <p className="text-text-muted">{when(a.createdAt)}, by {a.actor || "a former colleague"}{a.confirmedBy ? ` and ${a.confirmedBy}` : ""}.{a.liftedAt ? ` Ended ${when(a.liftedAt)}.` : ""}{a.appeal ? ` ${APPEAL[a.appeal]}.` : ""}</p>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

type Choice = { action: string; label: string; explain: string };
function Actions({ choices, busy, onSend }: { choices: Choice[]; busy: boolean; onSend: (action: string, reason: string) => Promise<boolean> }) {
  const [open, setOpen] = useState<Choice | null>(null);
  return (
    <Card className="p-4">
      <h2 className="font-semibold text-text">Actions</h2>
      <p className="mt-1 text-sm text-text-muted">People are told by email. They can read your reason and appeal.</p>
      <div className="mt-3 flex flex-wrap gap-2">{choices.map((c) => <Button key={c.action} size="sm" variant={open?.action === c.action ? "primary" : "secondary"} onClick={() => setOpen(c)}>{c.label}</Button>)}</div>
      {open && (
        <>
          <p className="mt-3 text-sm text-text">{open.explain}</p>
          <ReasonForm key={open.action} label="Reason. The person or school will read it." busy={busy} onCancel={() => setOpen(null)} onSend={(reason) => void onSend(open.action, reason).then((ok) => { if (ok) setOpen(null); })} />
        </>
      )}
    </Card>
  );
}

function SearchBox({ label, value, onSearch, min }: { label: string; value: string; onSearch: (q: string) => void; min?: number }) {
  const [typed, setTyped] = useState(value);
  return (
    <form className="flex max-w-lg gap-2" onSubmit={(e) => { e.preventDefault(); onSearch(typed.trim()); }}>
      <Input aria-label={label} placeholder={label} value={typed} minLength={min} maxLength={100} onChange={(e) => setTyped(e.target.value)} />
      <Button variant="secondary">Search</Button>
    </form>
  );
}
const row = "flex w-full flex-wrap items-center justify-between gap-2 p-4 text-left text-sm hover:bg-muted";

export function Users({ me }: { me: Me }) {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") || "";
  const id = params.get("id");
  const { data, error, reload } = useLoad<any>(`/command/users?q=${encodeURIComponent(q)}`);
  if (id) return <UserView key={id} id={id} me={me} onBack={() => { setParams(q ? { q } : {}); void reload(); }} />;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-text">Users</h1>
      <SearchBox label="Name or email address" min={3} value={q} onSearch={(next) => setParams({ q: next })} />
      {q.length < 3 ? <p className="text-sm text-text-muted">Enter at least 3 letters.</p> : !data ? <LoadState error={error} onRetry={() => void reload()} /> : data.users.length === 0 ? <p className="text-sm text-text-muted">Nobody was found.</p> : (
        <>
          <Card><ul>{data.users.map((u: any) => (
            <li key={u.id} className="border-b border-border last:border-0">
              <button className={row} onClick={() => setParams({ q, id: u.id })}>
                <span className="min-w-0"><strong className="text-text">{u.name}</strong><span className="block break-all text-text-muted">{u.email}. Last sign-in: {when(u.lastSignIn)}</span></span>
                <Status {...u} />
              </button>
            </li>
          ))}</ul></Card>
          {data.more && <p className="text-sm text-text-muted">Only the first 50 are shown. Search more exactly.</p>}
        </>
      )}
    </div>
  );
}

function UserView({ id, me, onBack }: { id: string; me: Me; onBack: () => void }) {
  const nav = useNavigate();
  const path = `/command/users/${encodeURIComponent(id)}`;
  const { data, error, reload } = useLoad<any>(path);
  const { busy, send, messages } = useSerious(`/command/users?id=${encodeURIComponent(id)}`, reload);
  const u = data?.user;
  const choices: Choice[] = !u ? [] : [
    { action: "warn", label: "Warn", explain: "They see a notice. Nothing is blocked." },
    ...(u.status === "active" && !u.limited ? [{ action: "limit", label: "Limit", explain: "They can sign in and read, but not change anything. They can still ask for help and appeal." }] : []),
    ...(u.status === "active" ? [{ action: "sign_out", label: "Sign out everywhere", explain: "All their browsers and devices are signed out. They can sign in again." }, { action: "suspend", label: "Suspend", explain: "They lose access to every school at once. If they are the only administrator of a school, nobody else can manage it. Nothing is deleted." }] : []),
    ...(u.status === "suspended" || u.limited ? [{ action: "reinstate", label: "Reinstate", explain: "This ends the limit and the suspension." }] : []),
  ];
  return (
    <div className="space-y-4">
      <button className="text-sm font-medium text-brand hover:underline" onClick={onBack}>Back to the search</button>
      {messages}
      {!u ? <LoadState error={error} onRetry={() => void reload()} /> : (
        <>
          <h1 className="flex flex-wrap items-center gap-3 text-2xl font-bold text-text">{u.name} <Status {...u} /></h1>
          <Card className="p-4"><Facts items={[["Email address", u.email], ["Registered", when(u.registeredAt)], ["Last sign-in", when(u.lastSignIn)]]} /></Card>
          <Card>
            <h2 className="border-b border-border px-4 py-3 font-semibold text-text">Schools</h2>
            {data.memberships.length === 0 ? <p className="p-4 text-sm text-text-muted">This person belongs to no school.</p> : (
              <ul>{data.memberships.map((m: any) => (
                <li key={m.schoolId} className="border-b border-border px-4 py-3 text-sm last:border-0"><button className="font-medium text-brand underline" onClick={() => nav(`/command/schools?id=${encodeURIComponent(m.schoolId)}`)}>{m.school}</button>: {ROLE[m.role] || m.role}, {m.status}</li>
              ))}</ul>
            )}
          </Card>
          {u.isStaff ? <p className="text-sm text-text">This person is platform staff. An owner changes their access under Platform staff.</p>
            : canModerate(me) && <Actions choices={choices} busy={busy} onSend={(action, reason) => send(`${path}/actions`, { action, reason }, `${KIND[action]}: saved.`)} />}
          {canModerate(me) && !u.isStaff && u.twoStep && <ResetTwoStep busy={busy} onSend={(reason) => send(`${path}/reset-two-step`, { reason }, "Two-step sign-in was reset. The person was signed out and got an email.")} />}
          <History actions={data.actions} />
        </>
      )}
    </div>
  );
}

/** The last way back in for somebody who lost the phone and the recovery codes. */
function ResetTwoStep({ busy, onSend }: { busy: boolean; onSend: (reason: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <Card className="p-4 text-sm">
      <h2 className="font-semibold text-text">Lost phone</h2>
      <p className="mt-1 text-text-muted">First ask for a recovery code, or for an administrator of their school. Reset it here only after you checked who the person is.</p>
      {!open ? <Button size="sm" variant="secondary" className="mt-3" onClick={() => setOpen(true)}>Reset two-step sign-in</Button> : (
        <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); void onSend(reason).then((ok) => { if (ok) { setOpen(false); setReason(""); } }); }}>
          <label className="block font-medium text-text">How did you check who this is?<textarea className="mt-1 block w-full rounded-lg border border-border bg-white px-3 py-2" rows={3} minLength={20} maxLength={500} required value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          <div className="flex gap-2"><Button size="sm" disabled={busy}>Reset</Button><Button size="sm" type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button></div>
        </form>
      )}
    </Card>
  );
}

export function Schools({ me }: { me: Me }) {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") || "";
  const id = params.get("id");
  const [offset, setOffset] = useState(0);
  const { data, error, reload } = useLoad<any>(`/command/schools?q=${encodeURIComponent(q)}&offset=${offset}`);
  if (id) return <SchoolView key={id} id={id} me={me} onBack={() => { setParams(q ? { q } : {}); void reload(); }} />;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-text">Schools</h1>
      <SearchBox label="School name or address" value={q} onSearch={(next) => { setOffset(0); setParams(next ? { q: next } : {}); }} />
      {!data ? <LoadState error={error} onRetry={() => void reload()} /> : data.schools.length === 0 ? <p className="text-sm text-text-muted">{q ? "No school was found." : "No schools are registered."}</p> : (
        <Card><ul>{data.schools.map((s: any) => (
          <li key={s.id} className="border-b border-border last:border-0">
            <button className={row} onClick={() => setParams({ ...(q ? { q } : {}), id: s.id })}>
              <span className="min-w-0"><strong className="text-text">{s.name}</strong><span className="block break-words text-text-muted">/schools/{s.slug}. Public page: {s.isPublic ? "visible" : LISTING[s.listing].toLowerCase()}. Registered {when(s.registeredAt)}</span></span>
              <Status {...s} />
            </button>
          </li>
        ))}</ul></Card>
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

function SchoolView({ id, me, onBack }: { id: string; me: Me; onBack: () => void }) {
  const nav = useNavigate();
  const path = `/command/schools/${encodeURIComponent(id)}`;
  const { data, error, reload } = useLoad<any>(path);
  const { busy, send, messages } = useSerious(`/command/schools?id=${encodeURIComponent(id)}`, reload);
  const s = data?.school;
  const closed = s && ["suspended", "cancelled"].includes(s.status);
  const choices: Choice[] = !s ? [] : [
    { action: "warn", label: "Warn", explain: "The school's administrators see a notice. Nothing is blocked." },
    ...(["pending", "approved"].includes(s.listing) ? [{ action: "listing_hidden", label: s.listing === "pending" ? "Decline the public page" : "Hide the public page", explain: "The school's workspace goes on working." }] : []),
    ...(!closed && !s.limited ? [{ action: "limit", label: "Limit", explain: "Everybody at the school can read, but nobody can change anything, not even attendance or payments. New applications are stopped." }] : []),
    { action: "sign_out", label: "Sign everybody out", explain: "Everybody at the school must sign in again, on every device." },
    ...(!closed ? [{ action: "suspend", label: data.suspendAlone ? "Suspend" : "Ask to suspend", explain: `Nobody at the school can use it and its public page disappears. Nothing is deleted. ${data.suspendAlone ? "You are the only owner, so you decide alone. Write a full reason of at least 20 characters." : "It starts only when a second person, an owner, confirms it."}` }] : []),
    ...((s.status === "suspended" || s.limited) && me.role === "owner" ? [{ action: "reinstate", label: "Reinstate", explain: "This ends the limit and the suspension." }] : []),
  ];
  return (
    <div className="space-y-4">
      <button className="text-sm font-medium text-brand hover:underline" onClick={onBack}>Back to the list</button>
      {messages}
      {!s ? <LoadState error={error} onRetry={() => void reload()} /> : (
        <>
          <h1 className="flex flex-wrap items-center gap-3 text-2xl font-bold text-text">{s.name} <Status {...s} /></h1>
          <Card className="p-4">
            <Facts items={[
              ["Page address", `/schools/${s.slug}`], ["Public page", s.isPublic ? "Visible" : LISTING[s.listing]],
              ["Registered", when(s.registeredAt)], ["Last sign-in of a member", when(s.lastSignIn)],
              ["Active members", data.counts.map((c: any) => `${ROLE[c.role] || c.role}: ${c.n}`).join(", ") || "None"],
            ]} />
            {s.listing === "pending" && canModerate(me) && !closed && <Button size="sm" className="mt-4" onClick={() => nav("/command/listings")}>Check the public page</Button>}
          </Card>
          <Card>
            <h2 className="border-b border-border px-4 py-3 font-semibold text-text">Administrators</h2>
            {data.people.length === 0 ? <p className="p-4 text-sm text-text-muted">This school has no administrator.</p> : (
              <ul>{data.people.map((p: any) => (
                <li key={p.id} className="break-all border-b border-border px-4 py-3 text-sm last:border-0"><button className="font-medium text-brand underline" onClick={() => nav(`/command/users?id=${encodeURIComponent(p.id)}`)}>{p.name}</button>, {p.email}: {ROLE[p.role]}, {p.status}</li>
              ))}</ul>
            )}
          </Card>
          {canModerate(me) && <Actions choices={choices} busy={busy} onSend={(action, reason) => send(`${path}/actions`, { action, reason }, (r) => (r.waiting ? "Your request was saved. An owner must confirm it under Appeals." : `${KIND[action]}: saved.`))} />}
          <History actions={data.actions} />
        </>
      )}
    </div>
  );
}

export function Appeals() {
  const { data, error, reload } = useLoad<any>("/command/appeals");
  const { busy, send, messages } = useSerious("/command/appeals", reload);
  const [asking, setAsking] = useState<{ id: string; decision: string } | null>(null);
  const done = (ok: boolean) => { if (ok) setAsking(null); };
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-text">Appeals</h1>
      {messages}
      {!data ? <LoadState error={error} onRetry={() => void reload()} /> : (
        <>
          <Card>
            <h2 className="border-b border-border px-4 py-3 font-semibold text-text">Suspensions that need a second person</h2>
            {data.requests.length === 0 ? <p className="p-4 text-sm text-text-muted">No request is waiting.</p> : <ul>{data.requests.map((r: any) => (
              <li key={r.id} className="border-b border-border p-4 text-sm last:border-0">
                <p className="font-semibold text-text">Suspend {r.target}</p>
                <p className="break-words text-text">{r.reason}</p>
                <p className="text-text-muted">{r.actor} asked on {when(r.createdAt)}. A request ends after 7 days.</p>
                {asking?.id === r.id ? <ReasonForm label={r.mine ? "Why do you take it back?" : "Why do you refuse?"} busy={busy} onCancel={() => setAsking(null)} onSend={(reason) => void send(`/command/requests/${r.id}`, { decision: "refuse", reason }, "The school was not suspended.").then(done)} /> : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {r.canConfirm && <Button size="sm" disabled={busy} onClick={() => { if (window.confirm(`Suspend ${r.target} now?`)) void send(`/command/requests/${r.id}`, { decision: "confirm" }, `${r.target} is suspended.`); }}>Confirm and suspend</Button>}
                    {(r.canConfirm || r.mine) && <Button size="sm" variant="secondary" onClick={() => setAsking({ id: r.id, decision: "refuse" })}>{r.mine ? "Take back" : "Refuse"}</Button>}
                    {!r.canConfirm && <p className="text-text-muted">An owner who is not involved must confirm this.</p>}
                  </div>
                )}
              </li>
            ))}</ul>}
          </Card>
          <Card>
            <h2 className="border-b border-border px-4 py-3 font-semibold text-text">Appeals to review</h2>
            {data.appeals.length === 0 ? <p className="p-4 text-sm text-text-muted">No appeal is waiting.</p> : <ul>{data.appeals.map((a: any) => (
              <li key={a.id} className="border-b border-border p-4 text-sm last:border-0">
                <p className="font-semibold text-text">{a.target}: {KIND[a.kind]}</p>
                <p className="break-words text-text"><span className="text-text-muted">Reason by {a.actor || "a former colleague"}, {when(a.actedAt)}:</span> {a.reason}</p>
                <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-text">{a.message}</p>
                <p className="mt-1 text-text-muted">Sent {when(a.createdAt)}.{a.liftedAt ? " The action has already ended." : ""}</p>
                {!a.canDecide ? <p className="mt-2 font-medium text-amber-700">You were involved, so somebody else must review this. If there is nobody, an owner must add a moderator.</p>
                  : asking?.id === a.id ? <ReasonForm label="Your answer. The person or school will read it." busy={busy} onCancel={() => setAsking(null)} onSend={(answer) => void send(`/command/appeals/${a.id}`, { decision: asking!.decision, answer }, "Your answer was sent.").then(done)} />
                  : <div className="mt-2 flex gap-2"><Button size="sm" variant="secondary" onClick={() => setAsking({ id: a.id, decision: "accept" })}>{["warn", "sign_out"].includes(a.kind) ? "Accept" : "Accept and undo"}</Button><Button size="sm" variant="secondary" onClick={() => setAsking({ id: a.id, decision: "refuse" })}>Refuse</Button></div>}
              </li>
            ))}</ul>}
          </Card>
        </>
      )}
    </div>
  );
}
