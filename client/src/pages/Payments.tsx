import { useEffect, useState } from "react";
import { api } from "../lib/api";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import Button from "../components/ui/Button";

export default function Payments() {
  const [invoices, setInvoices] = useState<any[]>([]);
  const [receipts, setReceipts] = useState<any[]>([]);
  const [selected, setSelected] = useState("");
  const [amount, setAmount] = useState("");
  const [channel, setChannel] = useState("mtn_momo");
  const [msg, setMsg] = useState("");

  const load = () => {
    api("/fees/invoices").then(d => setInvoices(d.invoices || [])).catch(()=>{});
    api("/payments/receipts").then(d => setReceipts(d.receipts || [])).catch(()=>{});
  };
  useEffect(load, []);

  const createIntent = async () => {
    setMsg("");
    try {
      const d = await api("/payments/intents", { method: "POST", body: JSON.stringify({ invoiceId: selected, amount: Number(amount), channel }) });
      setMsg(`Intent created: ${d.id}`);
      load();
    } catch (e:any) { setMsg(e.message); }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-brand">Payments</h1>
        <p className="text-sm text-text-muted mt-1">Create payment intents and view receipts.</p>
      </div>
      {msg && <p className="text-sm text-success">{msg}</p>}
      <Card className="p-4">
        <h3 className="font-semibold text-brand mb-3">Create payment intent</h3>
        <div className="flex flex-wrap gap-2">
          <select className="rounded-lg border border-border bg-white px-3 py-2 text-sm" value={selected} onChange={e=>setSelected(e.target.value)}>
            <option value="">Invoice</option>
            {invoices.map(i => <option key={i.id} value={i.id}>{i.reference} — {i.amount}</option>)}
          </select>
          <Input className="w-28" placeholder="Amount" value={amount} onChange={e=>setAmount(e.target.value)} />
          <select className="rounded-lg border border-border bg-white px-3 py-2 text-sm" value={channel} onChange={e=>setChannel(e.target.value)}>
            <option value="mtn_momo">MTN MoMo</option>
            <option value="airtel_money">Airtel Money</option>
            <option value="card">Card</option>
            <option value="bank">Bank</option>
          </select>
          <Button onClick={createIntent}>Create</Button>
        </div>
      </Card>
      <Card className="p-4">
        <h3 className="font-semibold text-brand mb-3">Receipts</h3>
        {receipts.length === 0 && <p className="text-sm text-text-muted">No receipts yet.</p>}
        <ul className="text-sm divide-y divide-border">
          {receipts.map(r => <li key={r.id} className="py-2">{r.receipt_no} — {r.amount} {r.currency} ({r.channel})</li>)}
        </ul>
      </Card>
    </div>
  );
}
