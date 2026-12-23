import { useEffect } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import Card from "../components/ui/Card";
import { MEASURE } from "./Monitoring";
import { FLAGS } from "./Registrations";
import { ActionLine, LoadState, useLoad, when } from "./pages";
import { PLATFORM_ROLE_NAMES, type Me } from "./shared";

/** The server sends only the parts this role may see, so a missing part is not shown. */
export default function Start({ me }: { me: Me }) {
  const { data, error, reload } = useLoad<any>("/command/overview");
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === "visible") void reload(); }, 60_000); return () => clearInterval(t); }, [reload]);
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-text">Welcome, {me.name}</h1>
        <p className="mt-1 text-sm text-text-muted">{PLATFORM_ROLE_NAMES[me.role]}. This session closes after 30 minutes without use, and at {when(me.expiresAt)} at the latest.</p>
      </div>
      {!data ? <LoadState error={error} onRetry={() => void reload()} /> : (
        <>
          {error && <p role="alert" className="text-sm text-red-600">These numbers are from {when(data.at)}. New ones could not be loaded.</p>}
          {data.tickets?.unreadableSafety > 0 && (
            <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800"><strong>{data.tickets.unreadableSafety === 1 ? "1 child-safety report waits" : `${data.tickets.unreadableSafety} child-safety reports wait`} and nobody may open it.</strong> <Link to="/command/support-settings" className="font-semibold underline">Name a reader now</Link></p>
          )}
          {data.health && <Health h={data.health} />}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {data.tickets && (
              <Part title="Urgent and overdue tickets" part={data.tickets} to="/command/tickets" link="All tickets" note={`${data.tickets.urgent} urgent, ${data.tickets.overdue} overdue, ${data.tickets.open} open in total`} empty="Nothing is urgent or overdue."
                rows={(data.tickets.first || []).map((t: any) => ({
                  key: t.id, to: `/command/tickets?ticket=${encodeURIComponent(t.id)}`, name: `${t.number}. ${t.subject}`,
                  detail: [t.category === "child_safety" ? "Child safety" : t.priority === "urgent" ? "Urgent" : "", t.overdue ? "Overdue" : "", t.dueAt ? `answer by ${when(t.dueAt)}` : ""].filter(Boolean).join(", "), strong: t.overdue || t.category === "child_safety",
                }))} />
            )}
            {data.listings && (
              <Part title="Listings to approve" part={data.listings} to="/command/listings" link="All listings" note={`${data.listings.count} waiting`} empty="No school is waiting."
                rows={(data.listings.oldest || []).map((l: any) => ({ key: l.id, to: "/command/listings", name: l.name, detail: `Sent ${when(l.requestedAt)}` }))} />
            )}
            {data.registrations && (
              <Part title="New registrations" part={data.registrations} to="/command/schools" link="All schools" empty="No school registered in the last 7 days."
                note={data.registrations.failed ? "" : `Schools: ${data.registrations.schools.day} in 24 hours, ${data.registrations.schools.week} in 7 days. Accounts: ${data.registrations.accounts.day} in 24 hours, ${data.registrations.accounts.week} in 7 days`}
                rows={(data.registrations.newest || []).map((s: any) => ({ key: s.id, name: s.name, detail: `Registered ${when(s.registeredAt)}. ${s.review === "approved" ? "Public" : s.review === "pending" ? "Waiting for approval" : "Not public"}` }))} />
            )}
            {data.signups && (
              <Part title="Suspicious sign-ups" part={data.signups} to="/command/signups" link="All sign-ups to check" note={`${data.signups.count} to check`} empty="No sign-up needs a check."
                rows={(data.signups.newest || []).map((s: any) => ({ key: s.id, to: "/command/signups", name: s.schoolName || s.name, detail: `${FLAGS[s.reason] || s.reason}. ${when(s.createdAt)}` }))} />
            )}
          </div>
          {data.activity && (
            <Card>
              <Head title="Recent staff actions" to="/command/activity" link="All activity" />
              {data.activity.failed ? <Failed /> : data.activity.length === 0 ? <p className="p-4 text-sm text-text-muted">Nothing has been recorded yet.</p> : (
                <ol>{data.activity.map((r: any) => <li key={r.id} className="border-b border-border px-4 py-3 text-sm last:border-0"><ActionLine r={r} /><p className="text-text-muted">{when(r.createdAt)}</p></li>)}</ol>
              )}
            </Card>
          )}
        </>
      )}
    </div>
  );
}

const Failed = () => <p role="alert" className="p-4 text-sm text-red-600">This part could not be loaded.</p>;
function Head({ title, to, link }: { title: string; to: string; link: string }) {
  return <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border px-4 py-3"><h2 className="font-semibold text-text">{title}</h2><Link to={to} className="text-sm font-medium text-brand hover:underline">{link}</Link></div>;
}

type Row = { key: string; to?: string; name: ReactNode; detail: string; strong?: boolean };
function Part({ title, part, to, link, note, rows, empty }: { title: string; part: any; to: string; link: string; note: string; rows: Row[]; empty: string }) {
  return (
    <Card className="min-w-0">
      <Head title={title} to={to} link={link} />
      {part.failed ? <Failed /> : (
        <>
          <p className="px-4 pt-3 text-sm font-medium text-text">{note}</p>
          {rows.length === 0 ? <p className="px-4 pb-4 pt-1 text-sm text-text-muted">{empty}</p> : (
            <ul className="pb-2">{rows.map((r) => (
              <li key={r.key} className="px-4 py-2 text-sm">
                <p className="break-words font-medium">{r.to ? <Link to={r.to} className="text-brand hover:underline">{r.name}</Link> : r.name}</p>
                <p className={r.strong ? "font-medium text-red-700" : "text-text-muted"}>{r.detail}</p>
              </li>
            ))}</ul>
          )}
        </>
      )}
    </Card>
  );
}

function Health({ h }: { h: any }) {
  if (h.failed) return <Card><Head title="System health" to="/command/monitoring" link="Monitoring" /><Failed /></Card>;
  const over = h.enough ? h.measures.filter((m: any) => m.value !== null && m.value > m.max) : [];
  const [text, tone] = !h.on ? ["Measuring is off, so the health of the site is not known.", "text-text"]
    : h.checksLate ? ["▲ The automatic check has not run for more than 30 minutes.", "font-semibold text-red-700"]
      : over.length ? [`▲ ${over.length === 1 ? "1 value is" : `${over.length} values are`} over the limit.`, "font-semibold text-red-700"]
        : !h.enough ? [`Not enough visits to judge: ${h.views} measured in the last hour, ${h.minViews} needed.`, "text-text"]
          : ["✓ Everything is within the limits.", "font-semibold text-green-800"];
  return (
    <Card>
      <Head title="System health" to="/command/monitoring" link="Monitoring" />
      <div className="p-4">
        <p className={`text-sm ${tone}`}>{text}</p>
        {h.on && (
          <dl className="mt-3 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {h.measures.map((m: any) => {
              const bad = over.includes(m);
              return <div key={m.measure} className="min-w-0"><dt className="text-sm text-text-muted">{MEASURE[m.measure].name}</dt><dd className="text-lg font-bold text-text">{MEASURE[m.measure].show(m.value)}</dd><dd className={`text-sm ${bad ? "font-semibold text-red-700" : "text-text-muted"}`}>{bad ? "▲ Over the limit of " : "Limit "}{MEASURE[m.measure].show(m.max)}</dd></div>;
            })}
          </dl>
        )}
        {h.on && <p className="mt-3 text-sm text-text-muted">The last hour, {h.views} measured page views.</p>}
      </div>
    </Card>
  );
}
