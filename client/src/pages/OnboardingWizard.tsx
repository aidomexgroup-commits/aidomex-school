import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import Card from "../components/ui/Card";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";
import Badge from "../components/ui/Badge";

type Field = { key: string; label: string; type?: "text" | "number" | "textarea" | "select" | "checkbox"; options?: string[]; placeholder?: string; help?: string };
type Section = { key: string; title: string; weight: number; requiredFields: string[] };

const FIELDS: Record<string, Field[]> = {
  identity: [
    { key: "legalName", label: "Registered school name" },
    { key: "schoolType", label: "School type", type: "select", options: ["Day", "Boarding", "Day & Boarding", "Online"] },
    { key: "yearFounded", label: "Year founded", type: "number" },
    { key: "motto", label: "Motto" },
  ],
  ownership: [
    { key: "ownerName", label: "Owner / proprietorship" },
    { key: "registrationNumber", label: "Registration / licence number" },
    { key: "ownershipType", label: "Ownership type", type: "select", options: ["Private", "Faith-based", "Government-aided", "Community", "Company"] },
  ],
  classification: [
    { key: "classification", label: "Classification", type: "select", options: ["Nursery", "Primary", "Secondary", "Tertiary", "Vocational", "Special needs", "Mixed"] },
    { key: "genderPolicy", label: "Gender policy", type: "select", options: ["Mixed", "Boys only", "Girls only"] },
    { key: "boardingStatus", label: "Boarding status", type: "select", options: ["Day only", "Boarding only", "Both"] },
  ],
  levels: [
    { key: "levels", label: "Education levels (comma separated)", placeholder: "Nursery, Primary, O-Level, A-Level" },
    { key: "curriculum", label: "Curricula", placeholder: "National curriculum, Cambridge" },
  ],
  campuses: [
    { key: "mainCampus", label: "Main campus name" },
    { key: "campusList", label: "All campuses (one per line)", type: "textarea", help: "Activation creates any campuses that do not exist yet." },
  ],
  governance: [
    { key: "headTeacher", label: "Head teacher / principal" },
    { key: "boardChair", label: "Board chair" },
    { key: "governanceModel", label: "Governance model", type: "select", options: ["Board", "Owner-managed", "Trust", "Government"] },
  ],
  departments: [
    { key: "departments", label: "Departments (one per line)", type: "textarea", help: "Activation creates these departments and hierarchy nodes." },
  ],
  academic: [
    { key: "ayName", label: "Current academic year", placeholder: "2026" },
    { key: "ayStart", label: "Academic year start", type: "text", placeholder: "2026-01-05" },
    { key: "ayEnd", label: "Academic year end", type: "text", placeholder: "2026-12-05" },
    { key: "terms", label: "Terms (one per line)", type: "textarea" },
    { key: "classes", label: "Classes / grades (one per line)", type: "textarea" },
  ],
  finance: [
    { key: "currency", label: "Currency", type: "select", options: ["UGX", "KES", "TZS", "USD", "EUR", "GBP"] },
    { key: "feePolicy", label: "Fee policy", type: "select", options: ["Termly", "Monthly", "Annual", "Instalments"] },
    { key: "paymentChannels", label: "How families pay the school", placeholder: "Cash at the school office" },
  ],
  hr: [
    { key: "employmentTypes", label: "Employment types", placeholder: "Permanent, Contract, Part-time" },
    { key: "payrollCycle", label: "Payroll cycle", type: "select", options: ["Monthly", "Bi-weekly", "Weekly"] },
    { key: "staffCategories", label: "Staff categories in use", placeholder: "Teaching, Finance, Support" },
  ],
  facilities: [
    { key: "facilities", label: "Facilities (one per line)", type: "textarea", placeholder: "Library\nLaboratory\nSports field" },
    { key: "transport", label: "Transport arrangements" },
    { key: "boarding", label: "Boarding arrangements" },
  ],
  policies: [
    { key: "policies", label: "Adopted policies (one per line)", type: "textarea", placeholder: "Child protection\nFees\nAttendance\nDiscipline" },
    { key: "safeguardingPolicy", label: "Safeguarding policy reference" },
  ],
  administration: [
    { key: "adminContact", label: "System administrator contact" },
    { key: "dataProtectionOfficer", label: "Data protection contact" },
    { key: "mfaRequired", label: "Require MFA for privileged accounts", type: "checkbox" },
  ],
  review: [
    { key: "confirmed", label: "I confirm the information above is accurate", type: "checkbox" },
    { key: "notes", label: "Activation notes", type: "textarea" },
  ],
};

function lines(v: string | undefined): string[] {
  return (v || "").split("\n").map((x) => x.trim()).filter(Boolean);
}

export default function OnboardingWizard() {
  const [sections, setSections] = useState<Section[]>([]);
  const [meta, setMeta] = useState<any>(null);
  const [data, setData] = useState<Record<string, any>>({});
  const [index, setIndex] = useState(0);
  const [readiness, setReadiness] = useState(0);
  const [status, setStatus] = useState("in_progress");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = async () => {
    try {
      const d = await api("/onboarding/school");
      setSections(d.sections || []);
      setMeta(d.onboarding || null);
      setStatus(d.onboarding?.status || "in_progress");
      setReadiness(d.readiness ?? d.onboarding?.readiness_pct ?? 0);
      const s = d.onboarding?.sections || {};
      const flat: Record<string, any> = {};
      for (const [key, value] of Object.entries<any>(s)) {
        if (key === "campuses") { flat.campusList = (value.list || []).map((c: any) => typeof c === "string" ? c : c.name).join("\n"); }
        else if (key === "departments") { flat.departments = (value.list || []).map((c: any) => typeof c === "string" ? c : c.name).join("\n"); }
        else if (key === "academic") {
          flat.ayName = value.academicYear?.name || "";
          flat.ayStart = value.academicYear?.startDate || "";
          flat.ayEnd = value.academicYear?.endDate || "";
          flat.terms = (value.terms || []).map((x: any) => typeof x === "string" ? x : x.name).join("\n");
          flat.classes = (value.classes || []).map((x: any) => typeof x === "string" ? x : x.name).join("\n");
        } else Object.assign(flat, value || {});
      }
      setData(flat);
      const current = d.onboarding?.current_section;
      const idx = (d.sections || []).findIndex((x: Section) => x.key === current);
      if (idx >= 0) setIndex(idx);
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const current = sections[index];
  const fields = current ? FIELDS[current.key] || [] : [];
  const setVal = (k: string, v: any) => setData({ ...data, [k]: v });

  const serialize = (): any => {
    if (!current) return {};
    const value: any = {};
    if (current.key === "campuses") {
      value.mainCampus = data.mainCampus || "";
      value.list = lines(data.campusList);
      return value;
    }
    if (current.key === "departments") return { list: lines(data.departments) };
    if (current.key === "academic") {
      return {
        academicYear: data.ayName ? { name: data.ayName, startDate: data.ayStart, endDate: data.ayEnd } : null,
        terms: lines(data.terms), classes: lines(data.classes),
      };
    }
    for (const f of fields) value[f.key] = data[f.key] ?? (f.type === "checkbox" ? false : "");
    return value;
  };

  const save = async (move = true) => {
    if (!current) return;
    setSaving(true); setError(""); setMessage("");
    try {
      const d = await api("/onboarding/school", { method: "PUT", body: JSON.stringify({ section: current.key, data: serialize(), currentSection: current.key }) });
      setReadiness(d.readiness);
      setMessage("Progress saved.");
      if (move && index < sections.length - 1) setIndex(index + 1);
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  const submit = async () => {
    setSaving(true); setError(""); setMessage("");
    try {
      await save(false);
      const d = await api("/onboarding/school/submit", { method: "POST", body: "{}" });
      setStatus("submitted"); setReadiness(d.readiness); setMessage("Onboarding submitted for activation review.");
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  const activate = async () => {
    setSaving(true); setError(""); setMessage("");
    try {
      const d = await api("/onboarding/school/activate", { method: "POST", body: "{}" });
      setStatus("active");
      setMessage(`School activated. Campuses: ${d.applied.campuses}, departments: ${d.applied.departments}, classes: ${d.applied.classes}.`);
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  const progress = useMemo(() => Math.max(0, Math.min(100, Math.round(readiness))), [readiness]);
  if (loading) return <div className="p-8 text-center text-text-muted">Loading onboarding…</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-text">School Onboarding</h1>
          <p className="text-sm text-text-muted">Guided institutional setup. Progress is saved automatically as you move between sections.</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={status === "active" ? "success" : status === "submitted" ? "warning" : "brand"}>{status.replace("_", " ")}</Badge>
          <span className="text-sm text-text-muted">{progress}% complete</span>
        </div>
      </div>

      <Card className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
        <div>
          <p className="font-semibold text-brand">Institution profile and public landing page</p>
          <p className="text-sm text-text-muted">Add your institution identity, logo, campus photos, programmes and admissions information. You can do this now or later; it is optional for activation.</p>
        </div>
        <a href="/institution-setup" className="inline-flex shrink-0 items-center justify-center rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white">Open institution profile</a>
      </Card>

      <Card className="p-4">
        <div className="w-full h-2 bg-muted rounded-full overflow-hidden">
          <div className="h-full bg-brand transition-all" style={{ width: `${progress}%` }} />
        </div>
        <div className="mt-3 grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2 text-xs">
          {sections.map((s, i) => (
            <button key={s.key} onClick={() => setIndex(i)}
              className={`text-left px-2 py-1.5 rounded border ${i === index ? "border-brand bg-brand-soft text-brand" : "border-border text-text-muted hover:border-brand"}`}>
              {i + 1}. {s.title}
            </button>
          ))}
        </div>
      </Card>

      {error && <div className="text-sm text-red-600">{error}</div>}
      {message && <div className="text-sm text-emerald-700">{message}</div>}

      {current && (
        <Card className="p-5 space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-text">{index + 1}. {current.title}</h2>
            <p className="text-xs text-text-muted">Required: {current.requiredFields.join(", ")}</p>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            {fields.map((f) => (
              <div key={f.key} className={f.type === "textarea" ? "md:col-span-2" : ""}>
                <label className="block text-sm font-medium text-text mb-1">{f.label}</label>
                {f.type === "textarea" ? (
                  <textarea className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm min-h-24"
                    value={data[f.key] || ""} placeholder={f.placeholder} onChange={(e) => setVal(f.key, e.target.value)} />
                ) : f.type === "select" ? (
                  <select className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
                    value={data[f.key] || ""} onChange={(e) => setVal(f.key, e.target.value)}>
                    <option value="">Select…</option>
                    {f.options?.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : f.type === "checkbox" ? (
                  <label className="flex items-center gap-2 text-sm text-text-muted">
                    <input type="checkbox" checked={!!data[f.key]} onChange={(e) => setVal(f.key, e.target.checked)} />
                    {f.help || "Enabled"}
                  </label>
                ) : (
                  <Input type={f.type || "text"} value={data[f.key] ?? ""} placeholder={f.placeholder} onChange={(e) => setVal(f.key, e.target.value)} />
                )}
                {f.help && f.type !== "checkbox" && <p className="text-xs text-text-muted mt-1">{f.help}</p>}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2 justify-between pt-2 border-t border-border">
            <Button variant="secondary" disabled={index === 0} onClick={() => setIndex(index - 1)}>Back</Button>
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" disabled={saving} onClick={() => save(false)}>Save progress</Button>
              <Button variant="secondary" onClick={() => setIndex(Math.min(sections.length - 1, index + 1))}>Skip</Button>
              {index < sections.length - 1
                ? <Button disabled={saving} onClick={() => save(true)}>{saving ? "Saving…" : "Save & continue"}</Button>
                : <Button disabled={saving} onClick={submit}>{saving ? "Submitting…" : "Submit for activation"}</Button>}
            </div>
          </div>
        </Card>
      )}

      <Card className="p-5">
        <h2 className="font-semibold text-text">Activation</h2>
        <p className="text-sm text-text-muted mt-1">
          Submitting validates every required section. Activation sets the school live and applies campuses, departments, the academic year and classes configured above.
          {status === "active" && " This school is active; you can still update configuration."}
        </p>
        <div className="flex flex-wrap gap-2 mt-3">
          <Button disabled={saving || status === "active"} onClick={submit}>Submit for activation</Button>
          <Button variant="secondary" disabled={saving} onClick={activate}>{status === "active" ? "Re-apply configuration" : "Approve & activate school"}</Button>
        </div>
        {meta?.activated_at && <p className="text-xs text-text-muted mt-2">Activated at {meta.activated_at}</p>}
      </Card>
    </div>
  );
}
