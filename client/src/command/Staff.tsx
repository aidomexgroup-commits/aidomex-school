import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import { api } from "../lib/api";
import { friendlyError } from "../lib/nextPath";
import { PLATFORM_ROLE_NAMES, type Me } from "./shared";
import { LoadState, useLoad, when } from "./pages";

type Member = { userId: string; name: string; email: string; role: string; status: string; twoStep: boolean; lastOpenedAt: string | null };
type Change = { label: string; member: Member; path: string; method: string; body: object; done: string };
const select = "mt-1 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm";
const roles = Object.entries(PLATFORM_ROLE_NAMES).map(([v, l]) => <option key={v} value={v}>{l}</option>);

export default function Staff({ me }: { me: Me }) {
  const nav = useNavigate();
  const { data, error, reload } = useLoad<{ staff: Member[] }>("/command/staff");
  const [form, setForm] = useState({ email: "", role: "support", reason: "" });
  const [change, setChange] = useState<Change | null>(null);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async (path: string, method: string, body: object, done: string) => {
    setErr(""); setNotice(""); setBusy(true);
    try {
      await api(path, { method, body: JSON.stringify(body) });
      setNotice(done); setChange(null); setReason("");
      await reload();
      return true;
    } catch (e: any) {
      if (e?.code === "fresh_sign_in_required") nav("/command/sign-in?again=1&next=/command/staff");
      else setErr(friendlyError(e));
      return false;
    } finally { setBusy(false); }
  };
  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (await send("/command/staff", "POST", form, `${form.email} was added. Ask them to open /command, sign in with an email code and set up two-step sign-in.`)) setForm({ email: "", role: "support", reason: "" });
  };
  const start = (c: Change) => { setChange(c); setReason(""); setErr(""); setNotice(""); };
  const put = (member: Member, label: string, body: object, done: string): Change => ({ label, member, path: `/command/staff/${member.userId}`, method: "PUT", body, done });

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-text">Platform staff</h1>
      {new Date(me.freshUntil).getTime() < Date.now() && (
        <p className="rounded-lg border border-border bg-white p-3 text-sm text-text">
          Changes need a sign-in from the last 10 minutes.{" "}
          <button className="font-medium text-brand hover:underline" onClick={() => nav("/command/sign-in?again=1&next=/command/staff")}>Sign in again</button>
        </p>
      )}
      {notice && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
      {err && !change && <p role="alert" className="text-sm text-red-600">{err}</p>}

      {!data ? <LoadState error={error} onRetry={() => void reload()} /> : (
        <Card>
          <ul>
            {data.staff.map((m) => (
              <li key={m.userId} className="border-b border-border p-4 text-sm last:border-0">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-text">{m.name}{m.userId === me.userId ? " (you)" : ""}</p>
                    <p className="break-all text-text-muted">{m.email}</p>
                    <p className="text-text-muted">{PLATFORM_ROLE_NAMES[m.role]}, {m.status}. Two-step sign-in {m.twoStep ? "on" : "not set up"}. Last opened: {when(m.lastOpenedAt)}.</p>
                  </div>
                  {m.userId !== me.userId && m.status !== "removed" && (
                    <div className="flex flex-wrap items-center gap-2">
                      <select aria-label={`Role of ${m.name}`} value={m.role} className="rounded-lg border border-border bg-white px-2 py-1.5 text-sm"
                        onChange={(e) => start(put(m, `Change the role of ${m.name} to ${PLATFORM_ROLE_NAMES[e.target.value]}`, { role: e.target.value }, "The role was changed."))}>{roles}</select>
                      {m.status === "active"
                        ? <Button size="sm" variant="secondary" onClick={() => start(put(m, `Suspend ${m.name}`, { status: "suspended" }, "Access was suspended."))}>Suspend</Button>
                        : <Button size="sm" variant="secondary" onClick={() => start(put(m, `Reinstate ${m.name}`, { status: "active" }, "Access was restored."))}>Reinstate</Button>}
                      <Button size="sm" variant="secondary" onClick={() => start({ label: `Reset two-step sign-in for ${m.name}`, member: m, path: `/command/staff/${m.userId}/reset-two-step`, method: "POST", body: {}, done: "Two-step sign-in was reset." })}>Reset two-step</Button>
                      <Button size="sm" variant="secondary" onClick={() => start(put(m, `Remove ${m.name} from platform staff`, { status: "removed" }, "The person was removed."))}>Remove</Button>
                    </div>
                  )}
                </div>
                {change?.member.userId === m.userId && (
                  <form className="mt-3 rounded-lg bg-muted p-3" onSubmit={(e) => { e.preventDefault(); void send(change.path, change.method, { ...change.body, reason }, change.done); }}>
                    <p className="font-medium text-text">{change.label}</p>
                    <label className="mt-2 block font-medium text-text">Reason<Input className="mt-1" value={reason} onChange={(e) => setReason(e.target.value)} minLength={5} maxLength={500} required autoFocus /></label>
                    {err && <p role="alert" className="mt-2 text-red-600">{err}</p>}
                    <div className="mt-3 flex gap-2"><Button size="sm" disabled={busy}>Confirm</Button><Button size="sm" type="button" variant="secondary" onClick={() => { setChange(null); setErr(""); }}>Cancel</Button></div>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="p-5">
        <h2 className="font-semibold text-text">Add platform staff</h2>
        <p className="mt-1 text-sm text-text-muted">If the person already has an account, its password and two-step sign-in are reset and it is signed out everywhere.</p>
        <form onSubmit={add} className="mt-4 grid gap-4 md:grid-cols-3">
          <label className="block text-sm font-medium text-text">Email address<Input className="mt-1" type="email" autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></label>
          <label className="block text-sm font-medium text-text">Role<select className={select} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>{roles}</select></label>
          <label className="block text-sm font-medium text-text">Reason<Input className="mt-1" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} minLength={5} maxLength={500} required /></label>
          <div className="md:col-span-3"><Button disabled={busy}>{busy ? "Working…" : "Add"}</Button></div>
        </form>
      </Card>
    </div>
  );
}
