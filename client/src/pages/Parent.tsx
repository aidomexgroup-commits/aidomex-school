import type { ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Badge from "../components/ui/Badge";
import Card from "../components/ui/Card";
import WeekTable from "../components/WeekTable";
import { Loaded, PageTitle, SELECT, money, showDay, today, useLoad } from "../lib/load";

const ATTENDANCE: Record<string, { label: string; tone: "success" | "danger" | "warning" | "neutral" }> = {
  present: { label: "Present", tone: "success" }, absent: { label: "Absent", tone: "danger" }, late: { label: "Late", tone: "warning" }, excused: { label: "Excused", tone: "neutral" },
};
const INVOICE: Record<string, string> = { issued: "To pay", partially_paid: "Partly paid", paid: "Paid", overdue: "Overdue", cancelled: "Cancelled" };
const CHANNEL: Record<string, string> = { mtn_momo: "MTN MoMo", airtel_money: "Airtel Money", card: "Card", bank: "Bank", manual: "School office" };
const full = (k: any) => `${k.first_name} ${k.last_name}`;
const Mark = ({ status }: { status: string }) => <Badge tone={ATTENDANCE[status]?.tone || "neutral"}>{ATTENDANCE[status]?.label || status}</Badge>;

export function ParentOverview() {
  const from = useLoad(`/portal/parent/overview?date=${today()}`);
  const news = useLoad("/comm/announcements");
  const latest = (news.data?.announcements || []).slice(0, 3);
  return (
    <div className="space-y-5">
      <PageTitle title="Overview">{showDay(today())}</PageTitle>
      <Loaded from={from} empty={from.data?.children.length === 0 && "No child is connected to your account."}>
        <div className="grid gap-4 lg:grid-cols-2">
          {from.data?.children.map((k: any) => (
            <Card key={k.id} className="p-5 text-sm">
              <h2 className="text-lg font-semibold text-text">{k.firstName} {k.lastName}</h2>
              <p className="text-text-muted">{k.className || "No class yet"}</p>
              <dl className="mt-4 space-y-3">
                <Fact name="Attendance today" to={`/parent/attendance?child=${k.id}`}>{k.today ? <Mark status={k.today} /> : "Not recorded yet"}</Fact>
                <Fact name="Fees to pay" to="/parent/fees">{k.owed.length ? k.owed.map((o: any) => money(o.amount, o.currency)).join(", ") : "Nothing"}</Fact>
                <Fact name="Published report cards" to={`/parent/reports?child=${k.id}`}>{k.reports}</Fact>
                <Fact name="Homework due" to={`/parent/homework?child=${k.id}`}>
                  {k.homework.length === 0 ? "Nothing" : <ul>{k.homework.slice(0, 3).map((h: any) => <li key={h.id}>{h.title}, {showDay(h.dueDate)}</li>)}{k.homework.length > 3 && <li>and {k.homework.length - 3} more</li>}</ul>}
                </Fact>
              </dl>
            </Card>
          ))}
        </div>
      </Loaded>
      <Card className="p-5 text-sm">
        <div className="flex items-center justify-between gap-3"><h2 className="font-semibold text-text">Latest announcements</h2><Link to="/announcements" className="font-medium text-brand hover:underline">All announcements</Link></div>
        <div className="mt-2">
          <Loaded from={news} empty={!latest.length && "There are no announcements."}>
            <ul className="divide-y divide-border">{latest.map((a: any) => <li key={a.id} className="py-2"><p className="font-medium text-text">{a.title}</p><p className="text-text-muted">{showDay(a.published_at)}</p></li>)}</ul>
          </Loaded>
        </div>
      </Card>
    </div>
  );
}
function Fact({ name, to, children }: { name: string; to: string; children: ReactNode }) {
  return <div className="flex flex-wrap justify-between gap-x-4 gap-y-1"><dt><Link to={to} className="font-medium text-brand hover:underline">{name}</Link></dt><dd className="text-text">{children}</dd></div>;
}

export function ParentChildren() {
  const from = useLoad("/portal/parent/children");
  return (
    <div className="space-y-5">
      <PageTitle title="My Children">Children the school connected to your account. Ask the school office if something is wrong.</PageTitle>
      <Loaded from={from} empty={from.data?.children.length === 0 && "No child is connected to your account."}>
        <div className="grid gap-4 lg:grid-cols-2">
          {from.data?.children.map((k: any) => (
            <Card key={k.id} className="p-5 text-sm">
              <h2 className="text-lg font-semibold text-text">{full(k)}</h2>
              <dl className="mt-3 grid grid-cols-2 gap-3">
                {[["Class", k.class_name || "No class yet"], ["Admission number", k.admission_no || "None"], ["Date of birth", showDay(k.date_of_birth) || "Not recorded"], ["You are", k.relationship || "Guardian"]].map(([n, v]) => <div key={n}><dt className="text-text-muted">{n}</dt><dd className="break-words font-medium text-text first-letter:uppercase">{v}</dd></div>)}
              </dl>
              <h3 className="mt-4 font-semibold text-text">Subjects and teachers</h3>
              {k.subjects.length ? <ul className="mt-1 space-y-1">{k.subjects.map((s: any) => <li key={s.subject} className="flex justify-between gap-3"><span>{s.subject}</span><span className="text-text-muted">{s.teacher || "No teacher yet"}</span></li>)}</ul> : <p className="mt-1 text-text-muted">The school has not listed them yet.</p>}
            </Card>
          ))}
        </div>
      </Loaded>
    </div>
  );
}

/** Chooses the child for a page. The address is only a wish: the server refuses any child that is not connected. */
function ForChild({ title, path, children }: { title: string; path: (id: string) => string; children: (data: any) => ReactNode }) {
  const [params, setParams] = useSearchParams();
  const kids = useLoad("/portal/parent/children");
  const list: any[] = kids.data?.children || [];
  const id = params.get("child") || list[0]?.id || null;
  const from = useLoad(id && kids.data ? path(encodeURIComponent(id)) : null);
  const known = list.some((k) => k.id === id);
  return (
    <div className="space-y-5">
      <PageTitle title={title} />
      <Loaded from={kids} empty={list.length === 0 && "No child is connected to your account."}>
        {(list.length > 1 || !known) && (
          <label className="block max-w-xs text-sm font-medium text-text">Child
            <select className={SELECT} value={known ? id! : ""} onChange={(e) => setParams({ child: e.target.value })}>
              {!known && <option value="" disabled>Choose a child</option>}
              {list.map((k) => <option key={k.id} value={k.id}>{full(k)}</option>)}
            </select>
          </label>
        )}
        {list.length === 1 && known && <p className="text-sm font-medium text-text">{full(list[0])}{list[0].class_name && `, ${list[0].class_name}`}</p>}
        {known ? <Loaded from={from}>{from.data && children(from.data)}</Loaded> : <p role="alert" className="text-sm text-red-600">This child is not connected to your account.</p>}
      </Loaded>
    </div>
  );
}

export function ParentAttendance() {
  return (
    <ForChild title="Attendance" path={(id) => `/portal/students/${id}/attendance`}>
      {({ attendance }) => attendance.length === 0 ? <p className="text-sm text-text-muted">No attendance is recorded yet.</p> : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Object.entries(ATTENDANCE).map(([key, a]) => <Card key={key} className="p-4"><p className="text-sm text-text-muted">{a.label}</p><p className="text-2xl font-bold text-text">{attendance.filter((x: any) => x.status === key).length}</p></Card>)}
          </div>
          <p className="text-sm text-text-muted">{attendance.length === 100 ? "The last 100 school days recorded." : `${attendance.length} school ${attendance.length === 1 ? "day" : "days"} recorded.`}</p>
          <Card className="px-4 text-sm"><ul className="divide-y divide-border">{attendance.map((a: any) => <li key={a.id} className="flex items-center justify-between gap-3 py-3"><span>{showDay(a.date)}</span><Mark status={a.status} /></li>)}</ul></Card>
        </>
      )}
    </ForChild>
  );
}

export function ParentReports() {
  return (
    <ForChild title="Report Cards" path={(id) => `/portal/parent/reports?studentId=${id}`}>
      {({ reports }) => reports.length === 0 ? <p className="text-sm text-text-muted">The school has not published a report card yet.</p> : (
        <Card className="px-4 text-sm"><ul className="divide-y divide-border">{reports.map((r: any) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3"><span><span className="font-medium text-text">{r.term_name || "Report card"}</span><span className="block text-text-muted">{[r.class_name, showDay(r.generated_at)].filter(Boolean).join(", ")}</span></span><Link to={`/parent/reports/${r.id}`} className="font-medium text-brand hover:underline">Open</Link></li>)}</ul></Card>
      )}
    </ForChild>
  );
}

export function ParentHomework() {
  return (
    <ForChild title="Homework" path={(id) => `/portal/parent/homework?studentId=${id}`}>
      {({ homework }) => homework.length === 0 ? <p className="text-sm text-text-muted">No homework has been set.</p> : (
        <ul className="space-y-3">
          {homework.map((h: any) => (
            <li key={h.id}><Card className="p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><h2 className="font-semibold text-text">{h.title}</h2><p className="text-text-muted">{[h.subject, h.dueDate && `due ${showDay(h.dueDate)}`].filter(Boolean).join(", ")}</p></div>
                {h.handedIn ? <Badge tone="success">Handed in</Badge> : h.dueDate && h.dueDate.slice(0, 10) < today() ? <Badge tone="warning">Not recorded as handed in</Badge> : <Badge>Open</Badge>}
              </div>
              {h.description && <p className="mt-2 whitespace-pre-wrap break-words">{h.description}</p>}
              {h.score != null && <p className="mt-2 font-medium text-text">Mark: {h.score}{h.maxScore ? ` of ${h.maxScore}` : ""}</p>}
              {h.feedback && <p className="mt-1 whitespace-pre-wrap break-words text-text-muted">Teacher: {h.feedback}</p>}
            </Card></li>
          ))}
        </ul>
      )}
    </ForChild>
  );
}

export function ParentTimetable() {
  return (
    <ForChild title="Timetable" path={(id) => `/portal/parent/timetable?studentId=${id}`}>
      {({ lessons }) => (lessons.length ? <WeekTable lessons={lessons} /> : <p className="text-sm text-text-muted">The school has not entered a timetable for this class.</p>)}
    </ForChild>
  );
}

export function ParentFees() {
  const from = useLoad("/portal/parent/invoices");
  const list: any[] = from.data?.invoices || [];
  return (
    <div className="space-y-5">
      <PageTitle title="Fees">Ask the school office how to pay. Payments show here once the school has received them.</PageTitle>
      <Loaded from={from} empty={!list.length && "There are no invoices."}>
        <ul className="space-y-3">
          {list.map((i) => (
            <li key={i.id}><Card className="p-4 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="font-semibold text-text">{full(i)}</p><p className="break-all text-text-muted">Invoice {i.reference}, {showDay(i.issued_at)}</p></div>
                <Badge tone={i.balance === 0 ? "success" : i.status === "overdue" || (i.due_date && i.due_date.slice(0, 10) < today()) ? "danger" : "warning"}>{i.balance > 0 && i.due_date && i.due_date.slice(0, 10) < today() ? "Overdue" : INVOICE[i.status] || i.status}</Badge>
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-3">{[["Amount", i.amount], ["Paid", i.paid], ["To pay", i.balance]].map(([n, v]) => <div key={n}><dt className="text-text-muted">{n}</dt><dd className="font-medium text-text">{money(v, i.currency)}</dd></div>)}</dl>
              {i.due_date && i.balance > 0 && <p className="mt-2 text-text-muted">Pay by {showDay(i.due_date)}</p>}
            </Card></li>
          ))}
        </ul>
      </Loaded>
    </div>
  );
}

export function ParentReceipts() {
  const from = useLoad("/portal/parent/receipts");
  const list: any[] = from.data?.receipts || [];
  return (
    <div className="space-y-5">
      <PageTitle title="Receipts">Payments the school has received for your children.</PageTitle>
      <Loaded from={from} empty={!list.length && "There are no receipts."}>
        <Card className="px-4 text-sm"><ul className="divide-y divide-border">{list.map((r) => <li key={r.id} className="flex flex-wrap items-start justify-between gap-2 py-3"><span><span className="block font-medium text-text">{r.receiptNo}</span><span className="text-text-muted">{r.firstName} {r.lastName}, invoice {r.reference}</span></span><span className="sm:text-right"><span className="block font-medium text-text">{money(r.amount, r.currency)}</span><span className="text-text-muted">{[CHANNEL[r.channel] || r.channel, showDay(r.issuedAt)].join(", ")}</span></span></li>)}</ul></Card>
      </Loaded>
    </div>
  );
}
