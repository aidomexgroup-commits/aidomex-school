import { useEffect, useState } from "react";
import { api } from "../lib/api";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import Button from "../components/ui/Button";

export default function Fees() {
  const [schedules, setSchedules] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [schedForm, setSchedForm] = useState({ name: "", amount: "", currency: "UGX" });
  const [invForm, setInvForm] = useState({ studentId: "", amount: "", currency: "UGX" });
  const [msg, setMsg] = useState("");

  const load = () => {
    api("/fees/schedules").then(d => setSchedules(d.schedules || [])).catch(()=>{});
    api("/fees/invoices").then(d => setInvoices(d.invoices || [])).catch(()=>{});
    api("/students").then(d => setStudents(d.students || [])).catch(()=>{});
  };
  useEffect(load, []);

  const addSched = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api("/fees/schedules", { method: "POST", body: JSON.stringify({ ...schedForm, amount: Number(schedForm.amount) }) }); setSchedForm({ name: "", amount: "", currency: "UGX" }); load(); }
    catch (e:any) { setMsg(e.message); }
  };
  const addInv = async (e: React.FormEvent) => {
    e.preventDefault();
    try { await api("/fees/invoices", { method: "POST", body: JSON.stringify({ ...invForm, amount: Number(invForm.amount) }) }); setInvForm({ studentId: "", amount: "", currency: "UGX" }); load(); }
    catch (e:any) { setMsg(e.message); }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-brand">Fees & Invoices</h1>
        <p className="text-sm text-text-muted mt-1">Manage fee structures and issue invoices.</p>
      </div>
      {msg && <p className="text-red-600 text-sm">{msg}</p>}
      <div className="grid md:grid-cols-2 gap-6">
        <Card className="p-4">
          <h3 className="font-semibold text-brand mb-3">Fee schedules</h3>
          <form onSubmit={addSched} className="flex gap-2 mb-3">
            <Input placeholder="Name" value={schedForm.name} onChange={e=>setSchedForm({...schedForm,name:e.target.value})} />
            <Input className="w-24" placeholder="Amount" value={schedForm.amount} onChange={e=>setSchedForm({...schedForm,amount:e.target.value})} />
            <Button>Add</Button>
          </form>
          <ul className="text-sm divide-y divide-border">
            {schedules.map(s => <li key={s.id} className="py-2">{s.name} — {s.amount} {s.currency}</li>)}
            {schedules.length === 0 && <li className="py-2 text-text-muted">No fee schedules yet.</li>}
          </ul>
        </Card>
        <Card className="p-4">
          <h3 className="font-semibold text-brand mb-3">Issue invoice</h3>
          <form onSubmit={addInv} className="space-y-2">
            <select className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm" value={invForm.studentId} onChange={e=>setInvForm({...invForm,studentId:e.target.value})}>
              <option value="">Student</option>
              {students.map(s => <option key={s.id} value={s.id}>{s.first_name} {s.last_name}</option>)}
            </select>
            <Input placeholder="Amount" value={invForm.amount} onChange={e=>setInvForm({...invForm,amount:e.target.value})} />
            <Button>Issue</Button>
          </form>
        </Card>
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted"><tr><th className="p-3 text-left font-medium text-text-muted">Ref</th><th className="p-3 text-left font-medium text-text-muted">Student</th><th className="p-3 text-left font-medium text-text-muted">Amount</th><th className="p-3 text-left font-medium text-text-muted">Paid</th><th className="p-3 text-left font-medium text-text-muted">To pay</th><th className="p-3 text-left font-medium text-text-muted">Status</th></tr></thead>
          <tbody>
            {invoices.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-text-muted">No invoices yet.</td></tr>}
            {invoices.map(i => <tr key={i.id} className="border-t border-border"><td className="p-3">{i.reference}</td><td className="p-3">{i.first_name} {i.last_name}</td><td className="p-3">{i.amount} {i.currency}</td><td className="p-3">{i.paid}</td><td className="p-3">{i.balance}</td><td className="p-3">{i.status}</td></tr>)}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
