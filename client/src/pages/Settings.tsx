import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import Button from "../components/ui/Button";

const INSTITUTION_TYPES = [
  { value: "nursery", label: "Nursery / Pre-primary" },
  { value: "primary", label: "Primary School" },
  { value: "secondary", label: "Secondary School" },
  { value: "vocational", label: "Vocational / Technical" },
  { value: "tertiary", label: "College / University" },
  { value: "other", label: "Other" },
];

export default function Settings() {
  const [tenant, setTenant] = useState<any>(null);
  const [classes, setClasses] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [className, setClassName] = useState("");
  const [subjectName, setSubjectName] = useState("");
  const [payCfg, setPayCfg] = useState({ provider: "mtn", merchantId: "", settlementAccount: "", enabledChannels: ["mtn_momo"] });
  const [pub, setPub] = useState({
    isPublicListing: false,
    admissionsOpen: false,
    publicDescription: "",
    publicContactEmail: "",
    publicContactPhone: "",
    publicAddress: "",
    publicCountry: "",
    publicRegion: "",
    publicDistrict: "",
    institutionType: "other",
  });
  const [msg, setMsg] = useState("");
  const [consents, setConsents] = useState<any[]>([]);
  const [consentForm, setConsentForm] = useState({ guardianName: "", guardianEmail: "", guardianPhone: "", studentId: "" });
  const [consentMsg, setConsentMsg] = useState("");
  const [acceptances, setAcceptances] = useState<any[]>([]);

  const load = () => {
    api("/school").then(d => {
      setTenant(d.tenant);
      if (d.tenant) {
        setPub({
          isPublicListing: ["published", "in_review"].includes(d.tenant.public_page_status),
          admissionsOpen: !!d.tenant.admissions_open,
          publicDescription: d.tenant.public_description || "",
          publicContactEmail: d.tenant.public_contact_email || "",
          publicContactPhone: d.tenant.public_contact_phone || "",
          publicAddress: d.tenant.public_address || "",
          publicCountry: d.tenant.public_country || "",
          publicRegion: d.tenant.public_region || "",
          publicDistrict: d.tenant.public_district || "",
          institutionType: d.tenant.institution_type || "other",
        });
      }
    }).catch(()=>{});
    api("/school/classes").then(d => setClasses(d.classes || [])).catch(()=>{});
    api("/school/subjects").then(d => setSubjects(d.subjects || [])).catch(()=>{});
    api("/payments/config").then(d => { if (d.config) setPayCfg({ provider: d.config.provider, merchantId: d.config.merchant_id || "", settlementAccount: d.config.settlement_account || "", enabledChannels: JSON.parse(d.config.enabled_channels || "[]") }); }).catch(()=>{});
    api("/legal/consents").then(d => setConsents(d.consents || [])).catch(()=>{});
    api("/legal/acceptances").then(d => setAcceptances(d.acceptances || [])).catch(()=>{});
  };
  useEffect(load, []);

  const addClass = async (e: React.FormEvent) => { e.preventDefault(); try { await api("/school/classes", { method: "POST", body: JSON.stringify({ name: className }) }); setClassName(""); load(); } catch (e:any){ setMsg(e.message);} };
  const addSubject = async (e: React.FormEvent) => { e.preventDefault(); try { await api("/school/subjects", { method: "POST", body: JSON.stringify({ name: subjectName }) }); setSubjectName(""); load(); } catch (e:any){ setMsg(e.message);} };
  const savePay = async (e: React.FormEvent) => { e.preventDefault(); try { await api("/payments/config", { method: "PUT", body: JSON.stringify(payCfg) }); setMsg("Payment config saved."); } catch (e:any){ setMsg(e.message);} };
  const requestConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    setConsentMsg("");
    try {
      const res = await api("/legal/consents/request", { method: "POST", body: JSON.stringify(consentForm) });
      const url = `${window.location.origin}${res.consentUrl}`;
      setConsentMsg(`Consent request created. Share this link with the guardian: ${url}`);
      setConsentForm({ guardianName: "", guardianEmail: "", guardianPhone: "", studentId: "" });
      load();
    } catch (e: any) { setConsentMsg(e.message); }
  };
  const savePublic = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const saved = await api("/school/public-listing", { method: "PUT", body: JSON.stringify(pub) });
      setMsg(saved.status === "in_review" ? "Saved. Your page stays hidden until BigSchools approves it." : "Public listing saved.");
      load();
    } catch (e:any) { setMsg(e.message); }
  };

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

      <Card className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
        <div>
          <h3 className="font-semibold text-brand">Institution profile, branding and public page</h3>
          <p className="text-sm text-text-muted mt-1">Manage general information, logo and cover images, campus gallery, academic offerings, admissions, social links and your public landing page in one place.</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Link to="/institution-setup" className="inline-flex items-center justify-center rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white">Manage institution profile</Link>
          {tenant?.slug && <Link to={`/schools/${tenant.slug}`} target="_blank" className="inline-flex items-center justify-center rounded-lg border border-border bg-white px-4 py-2 text-sm font-semibold text-brand">View public page</Link>}
        </div>
      </Card>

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
        <h3 className="font-semibold text-brand mb-1">Public listing and online admissions</h3>
        <p className="text-sm text-text-muted mb-4">
          Publish your school profile, open online admissions, share public courses and receive public inquiries.
        </p>
        <form onSubmit={savePublic} className="grid md:grid-cols-2 gap-3">
          <label className="flex items-center gap-2 text-sm md:col-span-2">
            <input type="checkbox" checked={pub.isPublicListing} onChange={e=>setPub({...pub, isPublicListing: e.target.checked})} />
            List this school in the public school directory{tenant?.public_page_status === "in_review" ? " (waiting for approval)" : ""}
          </label>
          <label className="flex items-center gap-2 text-sm md:col-span-2">
            <input type="checkbox" checked={pub.admissionsOpen} onChange={e=>setPub({...pub, admissionsOpen: e.target.checked})} />
            Accept online admission applications
          </label>
          <select value={pub.institutionType} onChange={e=>setPub({...pub, institutionType: e.target.value})} className="rounded-lg border border-border bg-white px-3 py-2 text-sm">
            {INSTITUTION_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          <Input placeholder="Public contact email" type="email" value={pub.publicContactEmail} onChange={e=>setPub({...pub, publicContactEmail: e.target.value})} />
          <Input placeholder="Public contact phone" value={pub.publicContactPhone} onChange={e=>setPub({...pub, publicContactPhone: e.target.value})} />
          <Input placeholder="Public address" value={pub.publicAddress} onChange={e=>setPub({...pub, publicAddress: e.target.value})} />
          <Input placeholder="Country" value={pub.publicCountry} onChange={e=>setPub({...pub, publicCountry: e.target.value})} />
          <Input placeholder="Region" value={pub.publicRegion} onChange={e=>setPub({...pub, publicRegion: e.target.value})} />
          <Input placeholder="District" value={pub.publicDistrict} onChange={e=>setPub({...pub, publicDistrict: e.target.value})} />
          <textarea placeholder="Public description of your school" rows={3} value={pub.publicDescription} onChange={e=>setPub({...pub, publicDescription: e.target.value})} className="md:col-span-2 rounded-lg border border-border bg-white px-3 py-2 text-sm" />
          <div className="md:col-span-2">
            <Button>Save public listing</Button>
          </div>
        </form>
      </Card>

      <Card className="p-4">
        <h3 className="font-semibold text-brand mb-1">Guardian data consent</h3>
        <p className="text-sm text-text-muted mb-3">Create a consent request for a parent or guardian. The school administrator's acceptance is not parent consent.</p>
        {consentMsg && <p className="text-sm text-brand mb-2 break-all">{consentMsg}</p>}
        <form onSubmit={requestConsent} className="grid md:grid-cols-2 gap-2">
          <Input placeholder="Guardian name" value={consentForm.guardianName} onChange={e=>setConsentForm({...consentForm, guardianName: e.target.value})} required />
          <Input placeholder="Guardian email" type="email" value={consentForm.guardianEmail} onChange={e=>setConsentForm({...consentForm, guardianEmail: e.target.value})} />
          <Input placeholder="Guardian phone" value={consentForm.guardianPhone} onChange={e=>setConsentForm({...consentForm, guardianPhone: e.target.value})} />
          <Input placeholder="Student ID (optional)" value={consentForm.studentId} onChange={e=>setConsentForm({...consentForm, studentId: e.target.value})} />
          <div className="md:col-span-2"><Button size="sm">Create consent request</Button></div>
        </form>
        {consents.length > 0 && (
          <ul className="mt-4 divide-y divide-border text-sm">
            {consents.map((c: any) => (
              <li key={c.id} className="py-2 flex flex-wrap justify-between gap-2">
                <span>{c.guardian_name}{c.guardian_email ? ` · ${c.guardian_email}` : ""}</span>
                <span className="text-xs text-text-muted">{c.status} · v{c.document_version}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-4">
        <h3 className="font-semibold text-brand mb-3">Legal acceptance history</h3>
        {acceptances.length === 0 ? (
          <p className="text-sm text-text-muted">No legal acceptance records yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs uppercase text-text-muted"><th className="py-1">User</th><th className="py-1">Document</th><th className="py-1">Version</th><th className="py-1">Accepted (UTC)</th></tr></thead>
              <tbody>
                {acceptances.map((a: any) => (
                  <tr key={a.id} className="border-t border-border">
                    <td className="py-1.5">{a.user_name || a.user_email}</td>
                    <td className="py-1.5">{a.document_id}</td>
                    <td className="py-1.5">{a.document_version}</td>
                    <td className="py-1.5">{a.accepted_at}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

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
