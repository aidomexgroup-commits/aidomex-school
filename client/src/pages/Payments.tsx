import { useState } from "react";
import type { FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import ReasonForm from "../components/ReasonForm";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import { Loaded, money, PageTitle, SELECT, showDay, today, useLoad, useSave } from "../lib/load";

/** How the money came in. The older names stay for payments recorded earlier. */
const CHANNEL: Record<string, string> = { cash: "Cash", mtn_momo: "MTN MoMo", airtel_money: "Airtel Money", card: "Card", bank: "Bank", manual: "School office" };

function Search({ label, onSearch }: { label: string; onSearch: (q: string) => void }) {
  const [q, setQ] = useState("");
  return <form className="flex gap-2" onSubmit={(e: FormEvent) => { e.preventDefault(); onSearch(q.trim()); }}><Input aria-label={label} placeholder={label} value={q} maxLength={80} onChange={(e) => setQ(e.target.value)} /><Button variant="secondary" className="shrink-0">Search</Button></form>;
}

function RecordCash({ onRecorded }: { onRecorded: () => void }) {
  const [q, setQ] = useState("");
  const open = useLoad(`/fees/invoices?open=1&q=${encodeURIComponent(q)}`);
  const empty = { invoiceId: "", amount: "", receivedOn: today(), payerName: "" };
  const [form, setForm] = useState(empty);
  // One key for one filled-in form: pressing twice, or again after a lost connection, records once.
  const [key, setKey] = useState(() => crypto.randomUUID());
  const [twice, setTwice] = useState(false);
  const [sure, setSure] = useState(false);
  const [done, setDone] = useState<{ receiptId: string; receiptNo: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { save, messages, clear } = useSave();
  const list: any[] = open.data?.invoices || [];
  const chosen = list.find((i) => i.id === form.invoiceId);
  const change = (more: Partial<typeof form>) => { setForm({ ...form, ...more }); setTwice(false); setSure(false); setKey(crypto.randomUUID()); setDone(null); clear(); };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const r = await save("/payments/cash", "POST", { ...form, amount: Number(form.amount), key, confirmDuplicate: sure || undefined }, "", (err) => { if (err?.code === "possible_duplicate") setTwice(true); });
    setBusy(false);
    if (!r) return;
    setForm(empty); setKey(crypto.randomUUID()); setTwice(false); setSure(false); setDone(r);
    open.reload(); onRecorded();
  };
  return (
    <Card className="space-y-4 p-4 text-sm">
      <h2 className="font-semibold text-text">Record cash</h2>
      {done && <p role="status" className="rounded-lg bg-green-50 p-3 text-green-800">Saved with receipt {done.receiptNo}. <Link className="font-medium underline" to={`/payments/receipts/${done.receiptId}`}>Open and print it</Link></p>}
      <Search label="Learner, number or invoice" onSearch={(v) => { setQ(v); change({ invoiceId: "", amount: "" }); }} />
      <Loaded from={open} empty={!list.length && (q ? "No unpaid invoice was found." : "There are no unpaid invoices.")}>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => void submit(e)}>
          <label className="font-medium text-text sm:col-span-2">Invoice
            <select className={SELECT} required value={form.invoiceId} onChange={(e) => { const i = list.find((x) => x.id === e.target.value); change({ invoiceId: e.target.value, amount: i ? String(i.balance) : "" }); }}>
              <option value="">Choose</option>{list.map((i) => <option key={i.id} value={i.id}>{i.first_name} {i.last_name}{i.admission_no ? ` (${i.admission_no})` : ""}, {i.reference}: {money(i.balance, i.currency)} to pay</option>)}
            </select>
          </label>
          <label className="font-medium text-text">Amount received{chosen ? ` (${chosen.currency})` : ""}<Input className="mt-1" type="number" inputMode="decimal" min="0.01" step="0.01" max={chosen?.balance} required value={form.amount} onChange={(e) => change({ amount: e.target.value })} /></label>
          <label className="font-medium text-text">Day received<Input className="mt-1" type="date" required max={today()} value={form.receivedOn} onChange={(e) => change({ receivedOn: e.target.value })} /></label>
          <label className="font-medium text-text sm:col-span-2">Received from (optional)<Input className="mt-1" maxLength={120} value={form.payerName} onChange={(e) => change({ payerName: e.target.value })} /></label>
          {twice && <label className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-amber-900 sm:col-span-2"><input type="checkbox" className="mt-0.5" checked={sure} onChange={(e) => setSure(e.target.checked)} />This is a second payment of the same amount</label>}
          <div className="space-y-3 sm:col-span-2">{messages}<Button disabled={busy || (twice && !sure)}>{busy ? "Saving…" : "Record and make a receipt"}</Button><p className="text-text-muted">A saved payment cannot be edited. A mistake is corrected with a reversal.</p></div>
        </form>
      </Loaded>
    </Card>
  );
}

export default function Payments() {
  const [q, setQ] = useState("");
  const from = useLoad(`/payments/receipts?q=${encodeURIComponent(q)}`);
  const list: any[] = from.data?.receipts || [];
  // Kept while the list loads again, so the message about a saved payment stays.
  const [mayRecord, setMayRecord] = useState(false);
  if (from.data?.may?.record && !mayRecord) setMayRecord(true);
  return (
    <div className="space-y-5">
      <PageTitle title="Payments">Cash received by the school, and all receipts.</PageTitle>
      {mayRecord && <RecordCash onRecorded={from.reload} />}
      <Card className="space-y-4 p-4 text-sm">
        <h2 className="font-semibold text-text">Receipts</h2>
        <Search label="Receipt, learner or invoice" onSearch={setQ} />
        <Loaded from={from} empty={!list.length && (q ? "No receipt was found." : "There are no receipts yet.")}>
          <ul className="divide-y divide-border">{list.map((r) => <ReceiptRow key={r.id} r={r} to={`/payments/receipts/${r.id}`} />)}</ul>
        </Loaded>
      </Card>
    </div>
  );
}

/** One line of a list of receipts, for the school and for families. */
export function ReceiptRow({ r, to }: { r: any; to: string }) {
  const name = r.studentName || `${r.firstName} ${r.lastName}`;
  return (
    <li className="flex flex-wrap items-start justify-between gap-2 py-3 text-sm">
      <span className="min-w-0"><Link to={to} className="font-medium text-brand hover:underline">{r.receiptNo}</Link>{" "}{r.isReversal ? <Badge tone="warning">Reversal</Badge> : (r.reversedByReceiptNo || r.isReversed) && <Badge tone="danger">Reversed</Badge>}
        <span className="block break-words text-text-muted">{name}, invoice {r.reference}</span></span>
      <span className="sm:text-right"><span className="block font-medium text-text">{money(r.amount, r.currency)}</span><span className="text-text-muted">{[CHANNEL[r.channel] || r.channel, showDay(r.receivedOn || r.issuedAt)].join(", ")}</span></span>
    </li>
  );
}

/** One receipt on a page of its own, ready to print. */
export function Receipt({ family = false }: { family?: boolean }) {
  const { id = "" } = useParams();
  const from = useLoad(`/payments/receipts/${encodeURIComponent(id)}`);
  const [asking, setAsking] = useState(false);
  const { busy, save, messages } = useSave();
  const list = family ? "/parent/receipts" : "/payments";
  const base = family ? "/parent/receipts" : "/payments/receipts";
  const r = from.data?.receipt;
  const facts: [string, any][] = !r ? [] : [
    ["Learner", r.studentName], ["Admission number", r.admissionNo], ["Invoice", r.reference], ["Paid with", CHANNEL[r.channel] || r.channel],
    ["Received on", showDay(r.receivedOn || r.issuedAt)], ["Received from", r.payerName], ["Recorded by", r.recordedBy], ["Reason", r.reason],
  ];
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Link to={list} className="text-sm font-medium text-brand hover:underline print:hidden">Back to the receipts</Link>
      <div className="print:hidden">{messages}</div>
      <Loaded from={from}>{r && (
        <>
          <Card className="p-6 text-sm print:border-0 print:shadow-none">
            <p className="text-lg font-bold text-text">{from.data.school}</p>
            <h1 className="mt-1 text-xl font-bold text-text">{r.isReversal ? "Reversal" : "Receipt"} {r.receiptNo}</h1>
            <p className="mt-4 text-3xl font-bold text-text">{money(r.amount, r.currency)}</p>
            {r.reversedByReceiptNo && <p className="mt-2 font-medium text-red-700">This payment was reversed. See <Link className="underline" to={`${base}/${r.reversedByReceiptId}`}>{r.reversedByReceiptNo}</Link>.</p>}
            {r.isReversal && <p className="mt-2 text-text">This corrects receipt <Link className="font-medium text-brand underline" to={`${base}/${r.reversesReceiptId}`}>{r.reversesReceiptNo}</Link>. The amount is to pay again.</p>}
            <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">{facts.filter(([, v]) => v).map(([n, v]) => <div key={n} className="contents"><dt className="text-text-muted">{n}</dt><dd className="min-w-0 break-words font-medium text-text">{v}</dd></div>)}</dl>
            <p className="mt-6 text-xs text-text-muted">Issued {showDay(r.issuedAt)}. The school keeps this receipt in BIG SCHOOLS.</p>
          </Card>
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button onClick={() => window.print()}>Print</Button>
            {from.data.mayReverse && r.channel === "cash" && !r.isReversal && !r.reversedByReceiptNo && !asking && <Button variant="secondary" onClick={() => setAsking(true)}>Reverse this payment</Button>}
          </div>
          {asking && <ReasonForm busy={busy} label="Why is this payment reversed?" onCancel={() => setAsking(false)} onSend={(reason) => void save(`/payments/cash/${r.paymentId}/reverse`, "POST", { reason }, "The payment was reversed.").then((ok) => { if (ok) { setAsking(false); from.reload(); } })}>
            <p className="mb-2 text-text">{money(r.amount, r.currency)} is added to what {r.studentName} has to pay. Both records stay.</p>
          </ReasonForm>}
        </>
      )}</Loaded>
    </div>
  );
}
