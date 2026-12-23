import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import InstitutionSite from "../components/institution/InstitutionSite";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import { api, apiBlob } from "../lib/api";
import { friendlyError } from "../lib/nextPath";
import { LoadState, useLoad, when } from "./pages";

const FLAGS: Record<string, string> = {
  similar_school: "Name very similar to another school",
  many_from_one_address: "Many sign-ups from one internet address",
  throwaway_email: "Throwaway email address",
  hidden_field_filled: "Filled in a field that people cannot see",
  email_not_confirmed: "Registered without confirming the email address",
  name_changed: "Changed its name after approval",
  address_changed: "Changed its page address after approval",
};
const flagText = (f: any) => `${FLAGS[f.reason] || f.reason}${f.detail ? `: ${f.detail}` : ""}`;

export function ReasonForm({ label, busy, onSend, onCancel }: { label: string; busy: boolean; onSend: (reason: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState("");
  return (
    <form className="mt-3 rounded-lg bg-muted p-3 text-sm" onSubmit={(e: FormEvent) => { e.preventDefault(); onSend(reason); }}>
      <label className="block font-medium text-text">{label}<Input className="mt-1" value={reason} onChange={(e) => setReason(e.target.value)} minLength={5} maxLength={500} required autoFocus /></label>
      <div className="mt-3 flex gap-2"><Button size="sm" disabled={busy}>Confirm</Button><Button size="sm" type="button" variant="secondary" onClick={onCancel}>Cancel</Button></div>
    </form>
  );
}

export function Listings() {
  const { data, error, reload } = useLoad<{ listings: any[] }>("/command/listings");
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  if (open) return <Review id={open} onDone={(text) => { setOpen(null); setNotice(text); void reload(); }} />;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-text">Listings to approve</h1>
      <p className="text-sm text-text-muted">These schools already work in their own workspace. Their public page stays hidden until you approve it.</p>
      {notice && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
      {!data ? <LoadState error={error} onRetry={() => void reload()} /> : data.listings.length === 0 ? <p className="text-sm text-text-muted">No school is waiting.</p> : (
        <Card>
          <ul>
            {data.listings.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4 text-sm last:border-0">
                <div className="min-w-0">
                  <p className="font-semibold text-text">{l.name}</p>
                  <p className="text-text-muted">{[l.type, l.region, l.country].filter(Boolean).join(", ")}. Waiting since {when(l.requestedAt)}.</p>
                  {l.openFlags > 0 && <p className="font-medium text-amber-700">{l.openFlags === 1 ? "1 warning" : `${l.openFlags} warnings`}</p>}
                </div>
                <Button size="sm" onClick={() => { setNotice(""); setOpen(l.id); }}>Look at the page</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

function Review({ id, onDone }: { id: string; onDone: (notice: string) => void }) {
  const { data, error, reload } = useLoad<any>(`/command/listings/${id}`);
  const [images, setImages] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState<"approve" | "decline" | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  // The page is not public yet, so its pictures are fetched with the session.
  useEffect(() => {
    if (!data) return;
    let stopped = false;
    const urls: string[] = [];
    const b = data.school.branding;
    for (const m of [b.logo, b.emblem, b.cover, b.background, ...data.school.gallery].filter(Boolean)) {
      apiBlob(`/command/listings/${id}/media/${m.id}`).then((blob) => {
        if (stopped) return;
        const url = URL.createObjectURL(blob);
        urls.push(url);
        setImages((all) => ({ ...all, [m.id]: url }));
      }).catch(() => { /* the preview shows the page without it */ });
    }
    return () => { stopped = true; urls.forEach((u) => URL.revokeObjectURL(u)); };
  }, [data, id]);

  const decide = async (body: object, notice: string) => {
    setErr(""); setBusy(true);
    try { await api(`/command/listings/${id}`, { method: "POST", body: JSON.stringify(body) }); onDone(notice); }
    catch (e: any) { setErr(friendlyError(e)); if (e?.code === "changed") void reload(); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      <button className="text-sm font-medium text-brand hover:underline" onClick={() => onDone("")}>Back to the list</button>
      {!data ? <LoadState error={error} onRetry={() => void reload()} /> : (
        <>
          <h1 className="text-2xl font-bold text-text">{data.school.name}</h1>
          <Card className="p-4 text-sm text-text">
            <dl className="grid gap-x-6 gap-y-2 md:grid-cols-2">
              {[
                ["Registered by", data.founder ? `${data.founder.name}, ${data.founder.email}${data.founder.emailConfirmed ? "" : " (email not confirmed)"}` : "Nobody"],
                ["Registered on", when(data.registeredAt)],
                ["Page address", `/schools/${data.school.slug}`],
                ["Registration number", data.registrationNumber || "Not given"],
                ["Contact", [data.school.contactEmail, data.school.contactPhone].filter(Boolean).join(", ") || "Not given"],
                ["Location", [data.school.address, data.school.district, data.school.region, data.school.country].filter(Boolean).join(", ") || "Not given"],
              ].map(([k, v]) => <div key={k}><dt className="text-text-muted">{k}</dt><dd className="break-words font-medium">{v}</dd></div>)}
            </dl>
            {data.flags.length > 0 && <ul className="mt-4 space-y-1 border-t border-border pt-3 font-medium text-amber-700">{data.flags.map((f: any) => <li key={f.id}>{flagText(f)}</li>)}</ul>}
            {err && <p role="alert" className="mt-3 text-red-600">{err}</p>}
            {asking ? (
              <ReasonForm key={asking} label={asking === "approve" ? "What did you check? The school will read it." : "Reason. The school will read it."} busy={busy} onCancel={() => setAsking(null)}
                onSend={(reason) => void decide(asking === "approve" ? { decision: "approve", version: data.version, reason } : { decision: "decline", reason }, asking === "approve" ? `${data.school.name} is now public.` : `${data.school.name} was declined.`)} />
            ) : (
              <div className="mt-4 flex gap-2">
                {data.review === "pending" && <Button size="sm" disabled={busy} onClick={() => setAsking("approve")}>Approve</Button>}
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => setAsking("decline")}>{data.review === "pending" ? "Decline" : "Hide this page"}</Button>
              </div>
            )}
          </Card>
          <h2 className="font-semibold text-text">How the public would see it</h2>
          <div className="overflow-hidden rounded-lg border border-border bg-white" inert>
            <InstitutionSite school={data.school} preview resolveMedia={(a) => (a ? images[a.id] || "" : "")} />
          </div>
        </>
      )}
    </div>
  );
}

export function Signups() {
  const { data, error, reload } = useLoad<{ signups: any[] }>("/command/signups");
  const [open, setOpen] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ id: string; outcome: "fine" | "problem" } | null>(null);
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  if (open) return <Review id={open} onDone={(text) => { setOpen(null); setNotice(text); void reload(); }} />;
  const send = async (reason: string) => {
    setErr(""); setBusy(true);
    try { await api(`/command/signups/${asking!.id}`, { method: "POST", body: JSON.stringify({ outcome: asking!.outcome, reason }) }); setAsking(null); setNotice("Saved."); await reload(); }
    catch (e) { setErr(friendlyError(e)); }
    finally { setBusy(false); }
  };
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-text">Sign-ups to check</h1>
      <p className="text-sm text-text-muted">A warning is not proof. These people can already use their accounts.</p>
      {notice && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
      {!data ? <LoadState error={error} onRetry={() => void reload()} /> : data.signups.length === 0 ? <p className="text-sm text-text-muted">There is nothing to check.</p> : (
        <Card>
          <ul>
            {data.signups.map((s) => (
              <li key={s.id} className="border-b border-border p-4 text-sm last:border-0">
                <p className="font-semibold text-text">{flagText(s)}</p>
                <p className="break-words text-text-muted">{s.schoolName ? `${s.schoolName}, registered by ` : ""}{s.name}, {s.email}. {when(s.createdAt)}.</p>
                {asking?.id === s.id ? (
                  <>
                    <ReasonForm label={asking!.outcome === "fine" ? "Why is this fine?" : s.schoolName ? "What is wrong? The school's public page goes offline and the school will read this." : "What is wrong?"} busy={busy} onSend={(r) => void send(r)} onCancel={() => { setAsking(null); setErr(""); }} />
                    {err && <p role="alert" className="mt-2 text-red-600">{err}</p>}
                  </>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" onClick={() => { setAsking({ id: s.id, outcome: "fine" }); setNotice(""); }}>Looks fine</Button>
                    <Button size="sm" variant="secondary" onClick={() => { setAsking({ id: s.id, outcome: "problem" }); setNotice(""); }}>This is a problem</Button>
                    {["pending", "approved"].includes(s.review) && <Button size="sm" variant="secondary" onClick={() => setOpen(s.tenantId)}>Look at the page</Button>}
                    <Link to={`/command/users?id=${encodeURIComponent(s.userId)}`} className="self-center font-medium text-brand hover:underline">Open the account</Link>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
