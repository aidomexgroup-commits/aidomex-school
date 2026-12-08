import { useEffect, useState } from "react";
import { api } from "../lib/api";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import Button from "../components/ui/Button";

export default function Settings() {
  const [tenant, setTenant] = useState<any>(null);
  const [classes, setClasses] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [className, setClassName] = useState("");
  const [subjectName, setSubjectName] = useState("");
  const [payCfg, setPayCfg] = useState({ provider: "mtn", merchantId: "", settlementAccount: "", enabledChannels: ["mtn_momo"] });
  const [msg, setMsg] = useState("");

  const load = () => {
    api("/school").then(d => setTenant(d.tenant)).catch(()=>{});
    api("/school/classes").then(d => setClasses(d.classes || [])).catch(()=>{});
    api("/school/subjects").then(d => setSubjects(d.subjects || [])).catch(()=>{});
    api("/payments/config").then(d => { if (d.config) setPayCfg({ provider: d.config.provider, merchantId: d.config.merchant_id || "", settlementAccount: d.config.settlement_account || "", enabledChannels: JSON.parse(d.config.enabled_channels || "[]") }); }).catch(()=>{});
  };
  useEffect(load, []);

  const addClass = async (e: React.FormEvent) => { e.preventDefault(); try { await api("/school/classes", { method: "POST", body: JSON.stringify({ name: className }) }); setClassName(""); load(); } catch (e:any){ setMsg(e.message);} };
  const addSubject = async (e: React.FormEvent) => { e.preventDefault(); try { await api("/school/subjects", { method: "POST", body: JSON.stringify({ name: subjectName }) }); setSubjectName(""); load(); } catch (e:any){ setMsg(e.message);} };
  const savePay = async (e: React.FormEvent) => { e.preventDefault(); try { await api("/payments/config", { method: "PUT", body: JSON.stringify(payCfg) }); setMsg("Payment config saved."); } catch (e:any){ setMsg(e.message);} };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-brand">Settings</h1>
        <p className="text-sm text-text-muted mt-1">Configure your school workspace.</p>
      </div>
      {msg && <p className="text-sm text-success">{msg}</p>}
      {tenant && (
        <Card className="p-4">
          <p className="font-semibold text-brand">{tenant.name}</p>
          <p className="text-sm text-text-muted mt-1">Slug: {tenant.slug} · Status: {tenant.status}</p>
        </Card>
      )}

      <div className="grid md:grid-cols-2 gap-6">
        <Card className="p-4">
          <h3 className="font-semibold text-brand mb-3">Classes</h3>
          <form onSubmit={addClass} className="flex gap-2 mb-3">
            <Input placeholder="Class name" value={className} onChange={e=>setClassName(e.target.value)} />
            <Button>Add</Button>
          </form>
          <ul className="text-sm divide-y divide-border">{classes.map(c => <li key={c.id} className="py-2">{c.name}</li>)}</ul>
        </Card>
        <Card className="p-4">
          <h3 className="font-semibold text-brand mb-3">Subjects</h3>
          <form onSubmit={addSubject} className="flex gap-2 mb-3">
            <Input placeholder="Subject name" value={subjectName} onChange={e=>setSubjectName(e.target.value)} />
            <Button>Add</Button>
          </form>
          <ul className="text-sm divide-y divide-border">{subjects.map(s => <li key={s.id} className="py-2">{s.name}</li>)}</ul>
        </Card>
      </div>

      <Card className="p-4">
        <h3 className="font-semibold text-brand mb-3">Payment gateway (school-owned)</h3>
        <form onSubmit={savePay} className="grid md:grid-cols-2 gap-2">
          <Input placeholder="Provider" value={payCfg.provider} onChange={e=>setPayCfg({...payCfg,provider:e.target.value})} />
          <Input placeholder="Merchant ID" value={payCfg.merchantId} onChange={e=>setPayCfg({...payCfg,merchantId:e.target.value})} />
          <Input placeholder="Settlement account" value={payCfg.settlementAccount} onChange={e=>setPayCfg({...payCfg,settlementAccount:e.target.value})} />
          <Button>Save</Button>
        </form>
      </Card>
    </div>
  );
}
