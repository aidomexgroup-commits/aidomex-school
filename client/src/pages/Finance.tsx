import { useEffect, useState } from "react";
import { api, apiAllowed } from "../lib/api";
import Card from "../components/ui/Card";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";

export default function Finance() {
  const [tab, setTab] = useState<"refunds"|"suppliers"|"expenditures"|"leave"|"payroll">("refunds");
  const [refunds, setRefunds] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [expenditures, setExpenditures] = useState<any[]>([]);
  const [leave, setLeave] = useState<any[]>([]);
  const [payroll, setPayroll] = useState<any[]>([]);
  const [staff, setStaff] = useState<any[]>([]);
  const [error, setError] = useState("");

  const [supName, setSupName] = useState("");
  const [expCat, setExpCat] = useState("");
  const [expAmt, setExpAmt] = useState("");
  const [expDesc, setExpDesc] = useState("");
  const [lvStaff, setLvStaff] = useState("");
  const [lvType, setLvType] = useState("annual");
  const [lvStart, setLvStart] = useState("");
  const [lvEnd, setLvEnd] = useState("");
  const [pyPeriod, setPyPeriod] = useState("");

  const load = async () => {
    try {
      const [r, s, e, l, p, st] = await Promise.all([
        apiAllowed("/finance/refunds"), apiAllowed("/finance/suppliers"), apiAllowed("/finance/expenditures"),
        apiAllowed("/finance/leave"), apiAllowed("/finance/payroll"), apiAllowed("/school/staff"),
      ]);
      setRefunds(r.refunds||[]); setSuppliers(s.suppliers||[]); setExpenditures(e.expenditures||[]);
      setLeave(l.leave||[]); setPayroll(p.runs||[]); setStaff(st.staff||[]);
    } catch (err:any){ setError(err.message); }
  };
  useEffect(()=>{ load(); }, []);

  const createSupplier = async () => { if (!supName) return; await api("/finance/suppliers", { method:"POST", body: JSON.stringify({ name: supName }) }); setSupName(""); load(); };
  const createExp = async () => { if (!expCat || !expAmt) return; await api("/finance/expenditures", { method:"POST", body: JSON.stringify({ category: expCat, amount: Number(expAmt), description: expDesc }) }); setExpCat(""); setExpAmt(""); setExpDesc(""); load(); };
  const createLeave = async () => { if (!lvStaff || !lvStart || !lvEnd) return; await api("/finance/leave", { method:"POST", body: JSON.stringify({ staffId: lvStaff, leaveType: lvType, startDate: lvStart, endDate: lvEnd }) }); setLvStart(""); setLvEnd(""); load(); };
  const createPayroll = async () => { if (!pyPeriod) return; await api("/finance/payroll", { method:"POST", body: JSON.stringify({ period: pyPeriod }) }); setPyPeriod(""); load(); };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-text">Finance & HR</h1>
      {error && <div className="text-red-600 text-sm">{error}</div>}
      <div className="flex gap-2 flex-wrap">
        {(["refunds","suppliers","expenditures","leave","payroll"] as const).map(k => (
          <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-lg text-sm font-medium ${tab===k ? "bg-brand text-white" : "bg-white border border-border"}`}>{k.charAt(0).toUpperCase()+k.slice(1)}</button>
        ))}
      </div>

      {tab === "refunds" && (
        <Card><h2 className="font-semibold mb-3">Refunds</h2>
          <ul className="text-sm space-y-1">{refunds.map((r:any)=><li key={r.id} className="py-1 border-b border-border last:border-0">{r.amount} {r.currency} — {r.status} {r.reason?`(${r.reason})`:""}</li>)}{refunds.length===0 && <li className="text-text-muted">No refunds.</li>}</ul>
        </Card>
      )}
      {tab === "suppliers" && (
        <Card><h2 className="font-semibold mb-3">Suppliers</h2>
          <div className="flex gap-2 mb-3"><Input value={supName} onChange={e=>setSupName(e.target.value)} placeholder="Supplier name" /><Button onClick={createSupplier}>Add</Button></div>
          <ul className="text-sm space-y-1">{suppliers.map((s:any)=><li key={s.id} className="py-1 border-b border-border last:border-0">{s.name}</li>)}{suppliers.length===0 && <li className="text-text-muted">No suppliers.</li>}</ul>
        </Card>
      )}
      {tab === "expenditures" && (
        <Card><h2 className="font-semibold mb-3">Expenditures</h2>
          <div className="flex gap-2 flex-wrap mb-3">
            <Input value={expCat} onChange={e=>setExpCat(e.target.value)} placeholder="Category" />
            <Input value={expAmt} onChange={e=>setExpAmt(e.target.value)} placeholder="Amount" />
            <Input value={expDesc} onChange={e=>setExpDesc(e.target.value)} placeholder="Description" />
            <Button onClick={createExp}>Add</Button>
          </div>
          <ul className="text-sm space-y-1">{expenditures.map((e:any)=><li key={e.id} className="py-1 border-b border-border last:border-0">{e.category} — {e.amount} {e.currency} [{e.status}]</li>)}{expenditures.length===0 && <li className="text-text-muted">No expenditures.</li>}</ul>
        </Card>
      )}
      {tab === "leave" && (
        <Card><h2 className="font-semibold mb-3">Staff Leave</h2>
          <div className="flex gap-2 flex-wrap mb-3">
            <select className="border border-border rounded-lg px-3 py-2 text-sm" value={lvStaff} onChange={e=>setLvStaff(e.target.value)}>
              <option value="">Staff</option>{staff.map((s:any)=><option key={s.id} value={s.id}>{s.full_name}</option>)}
            </select>
            <select className="border border-border rounded-lg px-3 py-2 text-sm" value={lvType} onChange={e=>setLvType(e.target.value)}>
              <option value="annual">Annual</option><option value="sick">Sick</option><option value="maternity">Maternity</option><option value="other">Other</option>
            </select>
            <Input type="date" value={lvStart} onChange={e=>setLvStart(e.target.value)} />
            <Input type="date" value={lvEnd} onChange={e=>setLvEnd(e.target.value)} />
            <Button onClick={createLeave}>Request</Button>
          </div>
          <ul className="text-sm space-y-1">{leave.map((l:any)=><li key={l.id} className="py-1 border-b border-border last:border-0">{l.full_name} — {l.leave_type} [{l.status}]</li>)}{leave.length===0 && <li className="text-text-muted">No leave requests.</li>}</ul>
        </Card>
      )}
      {tab === "payroll" && (
        <Card><h2 className="font-semibold mb-3">Payroll Runs</h2>
          <div className="flex gap-2 mb-3"><Input value={pyPeriod} onChange={e=>setPyPeriod(e.target.value)} placeholder="Period e.g. 2026-01" /><Button onClick={createPayroll}>Create run</Button></div>
          <ul className="text-sm space-y-1">{payroll.map((p:any)=><li key={p.id} className="py-1 border-b border-border last:border-0">{p.period} — {p.status} — {p.total_gross}</li>)}{payroll.length===0 && <li className="text-text-muted">No payroll runs.</li>}</ul>
        </Card>
      )}
    </div>
  );
}