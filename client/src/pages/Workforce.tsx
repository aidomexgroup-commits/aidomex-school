import { useEffect, useState } from "react";
import { api, getToken, getTenantSlug } from "../lib/api";
import ReasonForm from "../components/ReasonForm";
import Card from "../components/ui/Card";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";
import Badge from "../components/ui/Badge";

const TABS = ["dashboard", "staff", "approvals", "invitations", "roles", "structure"] as const;
type Tab = (typeof TABS)[number];

export default function Workforce() {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [dashboard, setDashboard] = useState<any>(null);
  const [staff, setStaff] = useState<any[]>([]);
  const [catalogue, setCatalogue] = useState<any>({ categories: [], roles: [], permissions: [] });
  const [roles, setRoles] = useState<any[]>([]);
  const [approvals, setApprovals] = useState<any[]>([]);
  const [invitations, setInvitations] = useState<any[]>([]);
  const [org, setOrg] = useState<any>({ units: [], departments: [], campuses: [] });
  const [selected, setSelected] = useState<any>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);

  const safe = async (fn: () => Promise<any>) => { try { return await fn(); } catch (e: any) { setError(e.message); return null; } };

  const load = async () => {
    const [d, s, c, r, a, i, o] = await Promise.all([
      safe(() => api("/workforce/dashboard")),
      safe(() => api(`/workforce/staff${query ? `?q=${encodeURIComponent(query)}` : ""}`)),
      safe(() => api("/workforce/catalogue")),
      safe(() => api("/workforce/roles")),
      safe(() => api("/workforce/approvals")),
      safe(() => api("/workforce/invitations")),
      safe(() => api("/workforce/org-units")),
    ]);
    if (d) setDashboard(d);
    if (s) setStaff(s.staff || []);
    if (c) setCatalogue(c);
    if (r) setRoles(r.roles || []);
    if (a) setApprovals(a.approvals || []);
    if (i) setInvitations(i.invitations || []);
    if (o) setOrg(o);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const openStaff = async (id: string) => {
    const d = await safe(() => api(`/workforce/staff/${id}`));
    if (d) setSelected(d);
  };

  if (loading) return <div className="p-8 text-center text-text-muted">Loading workforce…</div>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-text">People & Onboarding</h1>
          <p className="text-sm text-text-muted">Institutional workforce, role assignments, approvals, invitations and hierarchy.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {TABS.map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium capitalize ${tab === t ? "bg-brand text-white" : "bg-white border border-border text-text-muted hover:text-brand"}`}>
              {t}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="text-sm text-red-600">{error}</div>}
      {notice && <div className="text-sm text-emerald-700">{notice}</div>}

      {tab === "dashboard" && <DashboardView dashboard={dashboard} />}
      {tab === "staff" && (
        <StaffView staff={staff} query={query} setQuery={setQuery} search={load} catalogue={catalogue}
          org={org} onOpen={openStaff} refresh={load} setError={setError} setNotice={setNotice} />
      )}
      {tab === "approvals" && <ApprovalsView approvals={approvals} refresh={load} setError={setError} />}
      {tab === "invitations" && <InvitationsView invitations={invitations} roles={roles} staff={staff} refresh={load} setNotice={setNotice} setError={setError} />}
      {tab === "roles" && <RolesView roles={roles} categories={catalogue.categories} refresh={load} setError={setError} />}
      {tab === "structure" && <StructureView org={org} refresh={load} setError={setError} />}

      {selected && <StaffDetail detail={selected} roles={roles} onClose={() => setSelected(null)} refresh={async () => { await load(); await openStaff(selected.staff.id); }} setError={setError} />}
    </div>
  );
}

function DashboardView({ dashboard }: { dashboard: any }) {
  const cards = [
    ["Registered personnel", dashboard?.totals?.total ?? 0],
    ["Active accounts", dashboard?.totals?.active ?? 0],
    ["Pending onboarding", dashboard?.totals?.pending ?? 0],
    ["Pending approvals", dashboard?.pendingApprovals ?? 0],
    ["Pending documents", dashboard?.pendingDocuments ?? 0],
    ["Pending invitations", dashboard?.pendingInvitations ?? 0],
    ["Incomplete profiles", dashboard?.incompleteProfiles ?? 0],
    ["Expired qualifications", dashboard?.expiredQualifications ?? 0],
    ["Active students", dashboard?.activeStudents ?? 0],
    ["Students with guardians", dashboard?.studentsWithGuardians ?? 0],
  ];
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {cards.map(([label, value]) => (
          <Card key={String(label)} className="p-4">
            <div className="text-2xl font-bold text-brand">{String(value)}</div>
            <div className="text-xs text-text-muted mt-1">{label}</div>
          </Card>
        ))}
      </div>
      <div className="grid md:grid-cols-3 gap-4">
        <Breakdown title="By category" rows={dashboard?.byCategory} labelKey="category_code" />
        <Breakdown title="By campus" rows={dashboard?.byCampus} labelKey="campus" />
        <Breakdown title="By department" rows={dashboard?.byDepartment} labelKey="department" />
      </div>
    </div>
  );
}

function Breakdown({ title, rows = [], labelKey }: { title: string; rows?: any[]; labelKey: string }) {
  return (
    <Card className="p-4">
      <h3 className="font-semibold text-text mb-2">{title}</h3>
      <ul className="space-y-1 text-sm">
        {(rows || []).map((r, i) => (
          <li key={i} className="flex justify-between border-b border-border last:border-0 py-1">
            <span className="text-text-muted">{r[labelKey] || "Unassigned"}</span><span className="font-medium text-text">{r.count}</span>
          </li>
        ))}
        {!rows?.length && <li className="text-text-muted">No data yet.</li>}
      </ul>
    </Card>
  );
}

function StaffView({ staff, query, setQuery, search, catalogue, org, onOpen, refresh, setError, setNotice }: any) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="flex flex-wrap gap-2 items-center">
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, email or employee number" className="max-w-md" />
          <Button variant="secondary" onClick={search}>Search</Button>
          <Button onClick={() => setOpen(!open)}>{open ? "Close form" : "Onboard staff"}</Button>
        </div>
      </Card>
      {open && <StaffForm catalogue={catalogue} org={org} onDone={async () => { setOpen(false); setNotice("Staff member created and sent to approvals."); await refresh(); }} setError={setError} />}
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs uppercase text-text-muted">
            <tr>
              {["Name", "Employee #", "Category", "Campus", "Status", "Onboarding", "Roles"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {staff.map((s: any) => (
              <tr key={s.id} className="border-t border-border hover:bg-brand-soft/40 cursor-pointer" onClick={() => onOpen(s.id)}>
                <td className="px-3 py-2 font-medium text-text">{s.full_name}<div className="text-xs text-text-muted">{s.email || "—"}</div></td>
                <td className="px-3 py-2">{s.employee_no || "—"}</td>
                <td className="px-3 py-2">{s.category_code || "—"}</td>
                <td className="px-3 py-2">{s.campus_name || "—"}</td>
                <td className="px-3 py-2"><Badge tone={s.status === "active" ? "success" : s.status === "exited" ? "danger" : "warning"}>{s.status}</Badge></td>
                <td className="px-3 py-2">{Math.round(s.onboarding_pct || 0)}%</td>
                <td className="px-3 py-2 text-xs text-text-muted">{(s.role_codes || []).join(", ") || "—"}</td>
              </tr>
            ))}
            {!staff.length && <tr><td colSpan={7} className="px-3 py-6 text-center text-text-muted">No staff records yet.</td></tr>}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function StaffForm({ catalogue, org, onDone, setError }: any) {
  const [form, setForm] = useState<any>({
    fullName: "", email: "", phone: "", employeeNo: "", categoryCode: "teaching", roleCode: "teacher",
    campusId: "", departmentId: "", employmentType: "permanent", startDate: "", nationalId: "", dateOfBirth: "",
    address: "", gender: "", emergencyName: "", emergencyPhone: "", qualification: "", registrationNo: "", details: "",
  });
  const [extraRoles, setExtraRoles] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const set = (k: string) => (e: any) => setForm({ ...form, [k]: e.target.value });

  const submit = async () => {
    setSaving(true); setError("");
    try {
      await api("/workforce/staff", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          roles: [
            ...(form.roleCode ? [{ roleCode: form.roleCode, scopeType: form.campusId ? "campus" : "tenant", scopeId: form.campusId || null, details: form.details ? { notes: form.details } : undefined }] : []),
            ...extraRoles,
          ],
          qualifications: form.qualification ? [{ qualification: form.qualification, registrationNo: form.registrationNo || undefined }] : [],
          emergencyContacts: form.emergencyPhone ? [{ fullName: form.emergencyName || "Emergency contact", phone: form.emergencyPhone }] : [],
        }),
      });
      await onDone();
    } catch (e: any) { setError(e.message); }
    finally { setSaving(false); }
  };

  const addRole = () => {
    const code = (document.getElementById("extra-role") as HTMLSelectElement)?.value;
    if (!code) return;
    setExtraRoles([...extraRoles, { roleCode: code, scopeType: "tenant" }]);
  };

  return (
    <Card className="p-5 space-y-4">
      <h2 className="font-semibold text-text">Staff onboarding</h2>
      <div className="grid md:grid-cols-3 gap-3">
        <Input placeholder="Full name *" value={form.fullName} onChange={set("fullName")} />
        <Input placeholder="Email" type="email" value={form.email} onChange={set("email")} />
        <Input placeholder="Phone" value={form.phone} onChange={set("phone")} />
        <Input placeholder="Employee number" value={form.employeeNo} onChange={set("employeeNo")} />
        <select className="border border-border rounded-lg px-3 py-2 text-sm" value={form.categoryCode} onChange={set("categoryCode")}>
          {catalogue.categories.map((c: any) => <option key={c.code} value={c.code}>{c.name}</option>)}
        </select>
        <select className="border border-border rounded-lg px-3 py-2 text-sm" value={form.roleCode} onChange={set("roleCode")}>
          {catalogue.roles.map((r: any) => <option key={r.code} value={r.code}>{r.name} ({r.category_code})</option>)}
        </select>
        <select className="border border-border rounded-lg px-3 py-2 text-sm" value={form.campusId} onChange={set("campusId")}>
          <option value="">No campus</option>
          {org.campuses.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select className="border border-border rounded-lg px-3 py-2 text-sm" value={form.departmentId} onChange={set("departmentId")}>
          <option value="">No department</option>
          {org.departments.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <select className="border border-border rounded-lg px-3 py-2 text-sm" value={form.employmentType} onChange={set("employmentType")}>
          {["permanent", "contract", "temporary", "part_time", "volunteer"].map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
        <Input type="date" value={form.startDate} onChange={set("startDate")} />
        <Input type="date" value={form.dateOfBirth} onChange={set("dateOfBirth")} />
        <Input placeholder="National ID" value={form.nationalId} onChange={set("nationalId")} />
        <Input placeholder="Address" value={form.address} onChange={set("address")} />
        <Input placeholder="Qualification" value={form.qualification} onChange={set("qualification")} />
        <Input placeholder="Professional registration no." value={form.registrationNo} onChange={set("registrationNo")} />
        <Input placeholder="Emergency contact name" value={form.emergencyName} onChange={set("emergencyName")} />
        <Input placeholder="Emergency contact phone" value={form.emergencyPhone} onChange={set("emergencyPhone")} />
      </div>
      <div>
        <label className="text-sm font-medium text-text">Role-specific notes (licence, route, subjects, limits)</label>
        <textarea className="w-full rounded-lg border border-border px-3 py-2 text-sm mt-1 min-h-16" value={form.details} onChange={set("details")} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select id="extra-role" className="border border-border rounded-lg px-3 py-2 text-sm">
          {catalogue.roles.map((r: any) => <option key={r.code} value={r.code}>{r.name}</option>)}
        </select>
        <Button variant="secondary" type="button" onClick={addRole}>Add another role</Button>
        {extraRoles.map((r, i) => (
          <Badge key={i} tone="brand">{r.roleCode} <button className="ml-2" onClick={() => setExtraRoles(extraRoles.filter((_, j) => j !== i))}>×</button></Badge>
        ))}
      </div>
      <div className="flex justify-end">
        <Button disabled={saving || !form.fullName} onClick={submit}>{saving ? "Saving…" : "Create staff record"}</Button>
      </div>
    </Card>
  );
}

function StaffDetail({ detail, roles, onClose, refresh, setError }: any) {
  const s = detail.staff;
  const [roleCode, setRoleCode] = useState("teacher");
  const [scopeType, setScopeType] = useState("tenant");
  const [expiresOn, setExpiresOn] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [docType, setDocType] = useState("identity");
  const [transferCampus, setTransferCampus] = useState("");
  const [message, setMessage] = useState("");

  const assign = async () => {
    setError(""); setMessage("");
    try {
      await api(`/workforce/staff/${s.id}/roles`, { method: "POST", body: JSON.stringify({ roleCode, scopeType, expiresOn: expiresOn || null }) });
      setMessage("Role assigned."); await refresh();
    } catch (e: any) { setError(e.message); }
  };
  const revoke = async (id: string) => {
    try { await api(`/workforce/staff/${s.id}/roles/${id}`, { method: "DELETE" }); await refresh(); } catch (e: any) { setError(e.message); }
  };
  const upload = async () => {
    if (!file) return;
    setError(""); setMessage("");
    try {
      const fd = new FormData();
      fd.append("file", file); fd.append("docType", docType);
      const headers: Record<string, string> = {};
      const token = getToken(); if (token) headers.Authorization = `Bearer ${token}`;
      const tenant = getTenantSlug(); if (tenant) headers["X-Tenant-Slug"] = tenant;
      const res = await fetch(`/api/workforce/staff/${s.id}/documents`, { method: "POST", body: fd, headers });
      if (!res.ok) throw new Error((await res.json())?.error || "upload failed");
      setMessage("Document uploaded for verification."); setFile(null); await refresh();
    } catch (e: any) { setError(e.message); }
  };
  const transfer = async () => {
    try {
      await api(`/workforce/staff/${s.id}/transfer`, { method: "POST", body: JSON.stringify({ toCampusId: transferCampus || null, effectiveDate: new Date().toISOString().slice(0, 10) }) });
      setMessage("Transfer requested. An approver must complete it."); await refresh();
    } catch (e: any) { setError(e.message); }
  };
  const exit = async () => {
    if (!confirm(`Deactivate ${s.full_name}? This revokes roles and suspends their account.`)) return;
    try { await api(`/workforce/staff/${s.id}/exit`, { method: "POST", body: JSON.stringify({ reason: "staff exit" }) }); setMessage("Staff exited."); await refresh(); } catch (e: any) { setError(e.message); }
  };

  return (
    <Card className="p-5 space-y-4 border-brand/40">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-text">{s.full_name}</h2>
          <p className="text-sm text-text-muted">{s.email || "no email"} · {s.employee_no || "no employee number"} · {s.category_code}</p>
        </div>
        <Button variant="ghost" onClick={onClose}>Close</Button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Badge tone={s.status === "active" ? "success" : "warning"}>{s.status}</Badge>
        <Badge tone="brand">Onboarding {Math.round(s.onboarding_pct || 0)}%</Badge>
        {s.national_id && <Badge>ID on file</Badge>}
      </div>
      {message && <div className="text-sm text-emerald-700">{message}</div>}

      <div className="grid md:grid-cols-2 gap-4">
        <div>
          <h3 className="text-sm font-semibold text-text mb-2">Role assignments</h3>
          <ul className="text-sm space-y-1">
            {detail.roles.map((r: any) => (
              <li key={r.id} className="flex items-center justify-between border-b border-border py-1">
                <span>{r.role_code} <span className="text-xs text-text-muted">({r.scope_type}{r.scope_id ? `:${r.scope_id}` : ""})</span></span>
                <span className="flex items-center gap-2">
                  <Badge tone={r.status === "active" ? "success" : "neutral"}>{r.status}</Badge>
                  {r.status === "active" && <button className="text-xs text-red-600" onClick={() => revoke(r.id)}>Revoke</button>}
                </span>
              </li>
            ))}
            {!detail.roles.length && <li className="text-text-muted">No roles assigned.</li>}
          </ul>
          <div className="flex flex-wrap gap-2 mt-3">
            <select className="border border-border rounded-lg px-2 py-1.5 text-xs" value={roleCode} onChange={(e) => setRoleCode(e.target.value)}>
              {roles.map((r: any) => <option key={r.code} value={r.code}>{r.display_name || r.name}</option>)}
            </select>
            <select className="border border-border rounded-lg px-2 py-1.5 text-xs" value={scopeType} onChange={(e) => setScopeType(e.target.value)}>
              {["tenant", "campus", "department", "class", "subject", "self"].map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
            <Input type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} className="max-w-36" />
            <Button size="sm" onClick={assign}>Assign role</Button>
          </div>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-text mb-2">Documents (private)</h3>
          <ul className="text-sm space-y-1">
            {detail.documents.map((d: any) => (
              <li key={d.id} className="flex items-center justify-between border-b border-border py-1">
                <span>{d.file_name} <span className="text-xs text-text-muted">({d.doc_type})</span></span>
                <span className="flex items-center gap-2">
                  <Badge tone={d.status === "verified" ? "success" : d.status === "rejected" ? "danger" : "warning"}>{d.status}</Badge>
                  <a className="text-xs text-brand underline" href={`/api/workforce/documents/${d.id}`}>Download</a>
                </span>
              </li>
            ))}
            {!detail.documents.length && <li className="text-text-muted">No documents uploaded.</li>}
          </ul>
          <div className="flex flex-wrap gap-2 mt-3">
            <select className="border border-border rounded-lg px-2 py-1.5 text-xs" value={docType} onChange={(e) => setDocType(e.target.value)}>
              {["identity", "contract", "qualification", "licence", "police_clearance", "other"].map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
            <input type="file" className="text-xs" onChange={(e) => setFile(e.target.files?.[0] || null)} />
            <Button size="sm" variant="secondary" onClick={upload} disabled={!file}>Upload</Button>
          </div>
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <div>
          <h3 className="text-sm font-semibold text-text mb-2">Qualifications</h3>
          <ul className="text-sm space-y-1">
            {detail.qualifications.map((q: any) => <li key={q.id}>{q.qualification}{q.registration_no ? ` · ${q.registration_no}` : ""}{q.expires_on ? ` · expires ${q.expires_on}` : ""}</li>)}
            {!detail.qualifications.length && <li className="text-text-muted">None recorded.</li>}
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-text mb-2">Emergency contacts</h3>
          <ul className="text-sm space-y-1">
            {detail.emergencyContacts.map((e: any) => <li key={e.id}>{e.full_name} · {e.phone}</li>)}
            {!detail.emergencyContacts.length && <li className="text-text-muted">None recorded.</li>}
          </ul>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-2 pt-2 border-t border-border">
        <div>
          <label className="text-xs text-text-muted">Transfer to campus</label>
          <Input value={transferCampus} onChange={(e) => setTransferCampus(e.target.value)} placeholder="Campus ID" />
        </div>
        <Button size="sm" variant="secondary" onClick={transfer}>Request transfer</Button>
        <Button size="sm" variant="ghost" onClick={exit}>Exit / deactivate</Button>
      </div>
    </Card>
  );
}

function ApprovalsView({ approvals, refresh, setError }: any) {
  const [rejecting, setRejecting] = useState<string | null>(null);
  const decide = async (id: string, decision: string, notes?: string) => {
    setError("");
    try { await api(`/workforce/approvals/${id}`, { method: "POST", body: JSON.stringify({ decision, notes }) }); setRejecting(null); await refresh(); } catch (e: any) { setError(e.message); }
  };
  return (
    <Card className="p-4">
      <h2 className="font-semibold text-text mb-3">Pending approvals</h2>
      <ul className="divide-y divide-border">
        {approvals.map((a: any) => (
          <li key={a.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-medium text-text">{a.staff_name || a.subject_type} · {a.stage.replaceAll("_", " ")}</div>
              <div className="text-xs text-text-muted">Created {a.created_at}</div>
            </div>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => decide(a.id, "approved")}>Approve</Button>
              <Button size="sm" variant="secondary" onClick={() => setRejecting(a.id)}>Reject</Button>
            </div>
            {rejecting === a.id && <div className="w-full"><ReasonForm label="Reason" busy={false} onCancel={() => setRejecting(null)} onSend={(reason) => void decide(a.id, "rejected", reason)} /></div>}
          </li>
        ))}
        {!approvals.length && <li className="py-6 text-center text-text-muted text-sm">No pending approvals.</li>}
      </ul>
    </Card>
  );
}

function InvitationsView({ invitations, roles, staff, refresh, setNotice, setError }: any) {
  const [email, setEmail] = useState("");
  const [roleCode, setRoleCode] = useState("teacher");
  const [staffId, setStaffId] = useState("");
  const create = async () => {
    setError("");
    try {
      const d = await api("/workforce/invitations", { method: "POST", body: JSON.stringify({ email, roleCode, staffId: staffId || undefined }) });
      setEmail(""); setNotice(`Invitation created. The one-time link is being emailed to ${d.sentTo}.`);
      await refresh();
    } catch (e: any) { setError(e.message); }
  };
  const resend = async (id: string) => {
    setError("");
    try { const d = await api(`/workforce/invitations/${id}/resend`, { method: "POST", body: "{}" }); setNotice(`A new link is being emailed to ${d.sentTo}. The old link stopped working.`); await refresh(); } catch (e: any) { setError(e.message); }
  };
  const revoke = async (id: string) => { try { await api(`/workforce/invitations/${id}/revoke`, { method: "POST", body: "{}" }); await refresh(); } catch (e: any) { setError(e.message); } };
  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-3">
        <h2 className="font-semibold text-text">Invite a staff member</h2>
        <div className="flex flex-wrap gap-2">
          <Input placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} className="max-w-xs" />
          <select className="border border-border rounded-lg px-3 py-2 text-sm" value={roleCode} onChange={(e) => setRoleCode(e.target.value)}>
            {roles.filter((r: any) => !["parent", "guardian", "student"].includes(r.code)).map((r: any) => <option key={r.code} value={r.code}>{r.display_name || r.name}</option>)}
          </select>
          <select className="border border-border rounded-lg px-3 py-2 text-sm" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
            <option value="">Link to staff (optional)</option>
            {staff.map((s: any) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
          </select>
          <Button onClick={create} disabled={!email}>Create invitation</Button>
        </div>
      </Card>
      <Card className="p-4">
        <h2 className="font-semibold text-text mb-3">Invitations</h2>
        <ul className="divide-y divide-border text-sm">
          {invitations.map((i: any) => (
            <li key={i.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
              <span>{i.email} <span className="text-xs text-text-muted">· {i.role_code || "no role"} · expires {i.expires_at?.slice(0, 10)}</span></span>
              <span className="flex items-center gap-2">
                <Badge tone={i.status === "accepted" ? "success" : i.status === "pending" ? "warning" : "neutral"}>{i.status}</Badge>
                {["pending", "expired"].includes(i.status) && <button className="text-xs font-medium text-brand" onClick={() => resend(i.id)}>Send again</button>}
                {i.status === "pending" && <button className="text-xs text-red-600" onClick={() => revoke(i.id)}>Cancel</button>}
              </span>
            </li>
          ))}
          {!invitations.length && <li className="py-6 text-center text-text-muted">No invitations yet.</li>}
        </ul>
      </Card>
    </div>
  );
}

function RolesView({ roles, categories, refresh, setError }: any) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [categoryCode, setCategoryCode] = useState("teaching");
  const [permissions, setPermissions] = useState("");
  const create = async () => {
    setError("");
    try {
      await api("/workforce/roles", { method: "POST", body: JSON.stringify({ code, name, categoryCode, permissions: permissions.split(",").map((x) => x.trim()).filter(Boolean) }) });
      setName(""); setCode(""); setPermissions(""); await refresh();
    } catch (e: any) { setError(e.message); }
  };
  const toggle = async (r: any) => {
    try { await api(`/workforce/roles/${r.code}`, { method: "PUT", body: JSON.stringify({ isActive: !r.is_active }) }); await refresh(); } catch (e: any) { setError(e.message); }
  };
  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-3">
        <h2 className="font-semibold text-text">Create a school-specific role / job title</h2>
        <div className="flex flex-wrap gap-2">
          <Input placeholder="Display name" value={name} onChange={(e) => setName(e.target.value)} className="max-w-xs" />
          <Input placeholder="code_like_this" value={code} onChange={(e) => setCode(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"))} className="max-w-xs" />
          <select className="border border-border rounded-lg px-3 py-2 text-sm" value={categoryCode} onChange={(e) => setCategoryCode(e.target.value)}>
            {categories.map((c: any) => <option key={c.code} value={c.code}>{c.name}</option>)}
          </select>
          <Input placeholder="permissions, comma separated" value={permissions} onChange={(e) => setPermissions(e.target.value)} className="max-w-xs" />
          <Button onClick={create} disabled={!name || !code}>Create</Button>
        </div>
      </Card>
      <Card className="p-4">
        <h2 className="font-semibold text-text mb-3">Role catalogue</h2>
        <div className="grid md:grid-cols-2 gap-2 text-sm">
          {roles.map((r: any) => (
            <div key={r.code} className="flex items-center justify-between border border-border rounded-lg px-3 py-2">
              <div>
                <div className="font-medium text-text">{r.display_name || r.name} {r.custom && <span className="text-xs text-brand">custom</span>}</div>
                <div className="text-xs text-text-muted">{r.category_code} · {r.default_scope}</div>
              </div>
              <button className={`text-xs ${r.is_active ? "text-red-600" : "text-emerald-700"}`} onClick={() => toggle(r)}>{r.is_active ? "Deactivate" : "Activate"}</button>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function StructureView({ org, refresh, setError }: any) {
  const [name, setName] = useState("");
  const [unitType, setUnitType] = useState("department");
  const [parentId, setParentId] = useState("");
  const [campusId, setCampusId] = useState("");
  const create = async () => {
    setError("");
    try {
      await api("/workforce/org-units", { method: "POST", body: JSON.stringify({ name, unitType, parentId: parentId || null, campusId: campusId || null }) });
      setName(""); await refresh();
    } catch (e: any) { setError(e.message); }
  };
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <h2 className="font-semibold text-text mb-3">Add organisational unit</h2>
        <div className="flex flex-wrap gap-2">
          <Input placeholder="Unit name" value={name} onChange={(e) => setName(e.target.value)} className="max-w-xs" />
          <select className="border border-border rounded-lg px-3 py-2 text-sm" value={unitType} onChange={(e) => setUnitType(e.target.value)}>
            {["campus", "department", "section", "unit"].map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
          <select className="border border-border rounded-lg px-3 py-2 text-sm" value={campusId} onChange={(e) => setCampusId(e.target.value)}>
            <option value="">No campus</option>
            {org.campuses.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className="border border-border rounded-lg px-3 py-2 text-sm" value={parentId} onChange={(e) => setParentId(e.target.value)}>
            <option value="">No parent</option>
            {org.units.map((u: any) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <Button onClick={create} disabled={!name}>Add unit</Button>
        </div>
      </Card>
      <Card className="p-4">
        <h2 className="font-semibold text-text mb-3">Hierarchy</h2>
        <div className="grid md:grid-cols-3 gap-4 text-sm">
          <div>
            <h3 className="font-medium text-text mb-1">Campuses</h3>
            <ul>{org.campuses.map((c: any) => <li key={c.id} className="py-1 border-b border-border">{c.name}</li>)}</ul>
          </div>
          <div>
            <h3 className="font-medium text-text mb-1">Departments</h3>
            <ul>{org.departments.map((d: any) => <li key={d.id} className="py-1 border-b border-border">{d.name}</li>)}</ul>
          </div>
          <div>
            <h3 className="font-medium text-text mb-1">Units</h3>
            <ul>{org.units.map((u: any) => <li key={u.id} className="py-1 border-b border-border">{u.unit_type}: {u.name}</li>)}</ul>
          </div>
        </div>
      </Card>
    </div>
  );
}
