import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Card from "../components/ui/Card";
import { api } from "../lib/api";
import { friendlyError } from "../lib/nextPath";
import { PLATFORM_ROLE_NAMES, type Me } from "./shared";

/** Loads one address and keeps loading, error and data apart. */
export function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => {
    setError("");
    try { setData(await api(path)); } catch (e) { setError(friendlyError(e)); }
  }, [path]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, reload };
}
export function LoadState({ error, onRetry }: { error: string; onRetry: () => void }) {
  return error
    ? <p role="alert" className="text-sm text-red-600">{error} <button className="font-medium text-brand hover:underline" onClick={onRetry}>Try again</button></p>
    : <p className="text-sm text-text-muted">Loading…</p>;
}
export const when = (iso: string | null) => (iso ? new Date(/Z|\+/.test(iso) ? iso : iso.replace(" ", "T") + "Z").toLocaleString() : "Never");

export function Start({ me }: { me: Me }) {
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-text">Welcome, {me.name}</h1>
      <Card className="p-5 text-sm text-text">
        <p>Your platform role is <strong>{PLATFORM_ROLE_NAMES[me.role]}</strong>. This session closes after 30 minutes without use, and at {when(me.expiresAt)} at the latest.</p>
        {me.menu.length > 1 ? (
          <ul className="mt-4 space-y-2">
            {me.menu.filter((i) => i.to !== "/command").map((i) => <li key={i.to}><Link to={i.to} className="font-medium text-brand hover:underline">{i.label}</Link></li>)}
          </ul>
        ) : <p className="mt-3 text-text-muted">There is nothing else for this role to open yet.</p>}
      </Card>
    </div>
  );
}

export function Schools() {
  const { data, error, reload } = useLoad<{ tenants: any[] }>("/platform/tenants");
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-text">Schools</h1>
      {!data ? <LoadState error={error} onRetry={() => void reload()} /> : data.tenants.length === 0 ? <p className="text-sm text-text-muted">No schools are registered.</p> : (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted text-text-muted"><tr>{["Name", "Address", "Status", "Plan", "Public page", "Registered"].map((h) => <th key={h} className="p-3 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {data.tenants.map((t) => (
                <tr key={t.id} className="border-t border-border">
                  <td className="p-3 font-medium">{t.name}</td><td className="p-3">{t.slug}</td><td className="p-3">{t.status}</td>
                  <td className="p-3">{t.plan_name || "None"}</td><td className="p-3">{t.is_public_listing ? "Listed" : "Hidden"}</td><td className="whitespace-nowrap p-3">{when(t.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}

const ACTIONS: Record<string, string> = {
  "command.signed_in": "opened the command center",
  "command.sign_in_refused": "was refused at the command center",
  "command.staff_added": "added platform staff",
  "command.staff_changed": "changed the access of",
  "command.two_step_reset": "reset two-step sign-in for",
  "command.first_owner_created": "created the first owner",
  "command.owner_recovered": "reset two-step sign-in for the owner",
  "command.listing_approved": "approved the public page of",
  "command.listing_declined": "declined or hid the public page of",
  "command.signup_checked": "checked the sign-up of",
  "command.ticket_answered": "answered ticket",
  "command.ticket_note_added": "added a private note to ticket",
  "command.ticket_changed": "changed ticket",
  "command.ticket_merged": "merged ticket",
  "command.safety_report_opened": "opened child-safety report",
  "command.reply_times_changed": "changed the answer times",
  "command.safety_reader_added": "allowed child-safety reports for",
  "command.safety_reader_removed": "removed child-safety reports from",
  "platform.tenant_status_changed": "changed the status of",
  "platform.email_slug_assigned": "changed the email name of",
};
const REFUSALS: Record<string, string> = { no_platform_role: "no platform role", wrong_code: "wrong code", too_many_codes: "too many codes" };
function describe(d: any): string {
  const parts: string[] = [];
  if (d.from && d.to) parts.push(`${d.from.role}, ${d.from.status} → ${d.to.role}, ${d.to.status}`);
  else if (d.role) parts.push(PLATFORM_ROLE_NAMES[d.role] || d.role);
  if (d.status) parts.push(d.status);
  if (d.outcome) parts.push(d.outcome === "fine" ? "Looks fine" : "A problem");
  if (d.reason) parts.push(REFUSALS[d.reason] || `Reason: ${d.reason}`);
  return parts.join(". ");
}

export function Activity() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async (before?: string) => {
    setError("");
    try {
      const d = await api(`/command/activity${before ? `?before=${encodeURIComponent(before)}` : ""}`);
      setRows((r) => (before ? [...(r || []), ...d.activity] : d.activity)); setNext(d.nextBefore);
    } catch (e) { setError(friendlyError(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-text">Activity</h1>
      {!rows ? <LoadState error={error} onRetry={() => void load()} /> : rows.length === 0 ? <p className="text-sm text-text-muted">Nothing has been recorded yet.</p> : (
        <Card>
          <ol>
            {rows.map((r) => (
              <li key={r.id} className="border-b border-border px-4 py-3 text-sm last:border-0">
                <p><strong>{r.actorName}</strong> {ACTIONS[r.action] || r.action} {r.details.number ? <strong>{r.details.number}</strong> : null} {r.targetName !== r.actorName && (r.targetName || r.schoolName) ? <strong>{r.targetName || r.schoolName}</strong> : null}</p>
                <p className="text-text-muted">{when(r.createdAt)}{describe(r.details) ? `. ${describe(r.details)}` : ""}</p>
              </li>
            ))}
          </ol>
        </Card>
      )}
      {rows && error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {next && <button onClick={() => void load(next)} className="font-medium text-brand hover:underline">Show older</button>}
    </div>
  );
}
