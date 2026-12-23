import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import SchoolFrame from "../components/SchoolFrame";
import Button from "../components/ui/Button";
import { api } from "../lib/api";
import { friendlyError } from "../lib/nextPath";
import { noticeTitle } from "../lib/notices";
import { when } from "../lib/support";

/** Works without signing in, because a suspended person cannot. The key is after the #. */
export default function Appeal() {
  const key = useLocation().hash.slice(1);
  const [data, setData] = useState<any>(null);
  const [message, setMessage] = useState("");
  const [loadErr, setLoadErr] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setData(await api("/public/appeals/open", { method: "POST", body: JSON.stringify({ key }) })); setLoadErr(""); }
    catch (e) { setLoadErr(friendlyError(e)); }
  }, [key]);
  useEffect(() => { void load(); }, [load]);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try { await api("/public/appeals", { method: "POST", body: JSON.stringify({ key, message }) }); await load(); }
    catch (e) { setErr(friendlyError(e)); }
    finally { setBusy(false); }
  };
  const a = data?.appeal;
  return (
    <SchoolFrame school={null} title="A decision by BigSchools" intro="Do not share this private link.">
      {loadErr ? <p role="alert" className="text-sm text-red-600">{loadErr} <Link to="/contact" className="underline">Write to us</Link></p> : !data ? <p className="text-sm text-text-muted">Loading…</p> : (
        <div className="space-y-4 text-sm text-text">
          <h2 className="break-words text-base font-semibold">{noticeTitle(data.kind, data.about, data.schoolName)}</h2>
          <div><p className="text-text-muted">Reason, {when(data.createdAt)}</p><p className="whitespace-pre-wrap break-words">{data.reason}</p></div>
          {data.kind === "suspend" && !data.ended && <p>Your information was not deleted.</p>}
          {data.ended && <p className="font-medium text-green-800">This has ended.</p>}
          {a && (
            <div className="space-y-3 border-t border-border pt-4">
              <div><p className="text-text-muted">Your appeal, {when(a.createdAt)}</p><p className="whitespace-pre-wrap break-words">{a.message}</p></div>
              {a.status === "open" ? <p role="status" className="rounded-lg bg-brand-soft p-3">We received your appeal. Somebody who was not involved will review it. We will email you.</p>
                : <div><p className="font-semibold">{a.status === "accepted" ? "We accepted your appeal." : "The decision stays."}</p><p className="whitespace-pre-wrap break-words">{a.answer}</p></div>}
            </div>
          )}
          {data.canAppeal && (
            <form onSubmit={submit} className="space-y-3 border-t border-border pt-4">
              <label className="block font-medium">Do you think this is wrong? Tell us why.
                <textarea className="mt-1 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm font-normal" rows={5} minLength={10} maxLength={3000} value={message} onChange={(e) => setMessage(e.target.value)} required />
                <span className="mt-1 block text-xs font-normal text-text-muted">You can appeal once. Somebody who was not involved will review it.</span>
              </label>
              {err && <p role="alert" className="text-red-600">{err}</p>}
              <Button className="w-full" disabled={busy}>{busy ? "Sending…" : "Send appeal"}</Button>
            </form>
          )}
        </div>
      )}
    </SchoolFrame>
  );
}
