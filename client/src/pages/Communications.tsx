import { useCallback, useEffect, useMemo, useState } from "react";
import { api, apiBlob } from "../lib/api";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";

type Overview = {
  domain: string;
  emailSlug: string | null;
  permissions: { manage: boolean; canSend: boolean; departments: string[] };
  departments: { id: string; code: string; displayName: string }[];
  addresses: {
    id: string;
    address: string;
    displayName: string;
    status: string;
    departmentId: string | null;
    departmentCode: string | null;
    replyTo: string | null;
  }[];
  unread: number;
};

type MessageRow = {
  id: string;
  direction: "inbound" | "outbound";
  fromAddress: string;
  fromName: string | null;
  subject: string | null;
  snippet: string | null;
  status: string;
  readAt: string | null;
  receivedAt: string;
  departmentId: string | null;
};

type MessageDetail = {
  message: MessageRow & { to: string[]; bodyText: string | null; departmentCode: string | null };
  thread: { id: string; direction: string; fromAddress: string; bodyText: string | null; receivedAt: string }[];
  attachments: { id: string; filename: string; sizeBytes: number; url: string }[];
  events: { event: string; reason: string | null; createdAt: string }[];
};

const fmt = (iso: string) => new Date(iso).toLocaleString();

export default function Communications() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [selected, setSelected] = useState<MessageDetail | null>(null);
  const [departmentId, setDepartmentId] = useState("");
  const [direction, setDirection] = useState<"all" | "inbound" | "outbound">("inbound");
  const [query, setQuery] = useState("");
  const [reply, setReply] = useState("");
  const [compose, setCompose] = useState({ addressId: "", to: "", subject: "", text: "" });
  const [err, setErr] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [memberEmail, setMemberEmail] = useState("");
  const [memberDept, setMemberDept] = useState("");
  const [inquiries, setInquiries] = useState<any[]>([]);

  const loadOverview = useCallback(async () => {
    const data = await api("/school-email/overview");
    setOverview(data);
    if (!compose.addressId && data.addresses[0]) {
      setCompose((c) => ({ ...c, addressId: data.addresses[0].id }));
    }
    if (!memberDept && data.departments[0]) setMemberDept(data.departments[0].id);
  }, [compose.addressId, memberDept]);

  const loadMessages = useCallback(async () => {
    const params = new URLSearchParams();
    if (departmentId) params.set("departmentId", departmentId);
    if (direction !== "all") params.set("direction", direction);
    if (query.trim()) params.set("q", query.trim());
    params.set("limit", "50");
    const data = await api(`/school-email/messages?${params.toString()}`);
    setMessages(data.messages || []);
  }, [departmentId, direction, query]);

  const loadInquiries = useCallback(async () => {
    const data = await api("/comm/inquiries").catch(() => ({ inquiries: [] }));
    setInquiries(data.inquiries || []);
  }, []);

  const setInquiryStatus = async (id: string, status: string) => {
    try {
      await api(`/comm/inquiries/${id}/status`, { method: "PUT", body: JSON.stringify({ status }) });
      await loadInquiries();
    } catch (e: any) { setErr(e.message); }
  };

  useEffect(() => {
    Promise.all([loadOverview(), loadMessages(), loadInquiries()]).catch((e: any) => setErr(e.message));
  }, [loadOverview, loadMessages, loadInquiries]);

  // Attachments need the sign-in header, so they are fetched rather than linked.
  const openAttachment = async (a: { filename: string; url: string }) => {
    setErr("");
    try {
      const url = URL.createObjectURL(await apiBlob(a.url));
      const link = document.createElement("a");
      link.href = url; link.download = a.filename; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e: any) { setErr(e.message); }
  };

  const openMessage = async (id: string) => {
    setErr("");
    try {
      const data = await api(`/school-email/messages/${id}`);
      setSelected(data);
      await api(`/school-email/messages/${id}/read`, { method: "POST" });
      await loadOverview();
      await loadMessages();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const sendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setErr("");
    setBusy(true);
    try {
      await api(`/school-email/messages/${selected.message.id}/reply`, {
        method: "POST",
        body: JSON.stringify({ text: reply }),
      });
      setReply("");
      setNotice("Reply sent.");
      await openMessage(selected.message.id);
    } catch (e: any) {
      setErr(e.message === "Email delivery failed. The message was not sent." ? e.message : e.message);
    } finally {
      setBusy(false);
    }
  };

  const sendNew = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setNotice("");
    setBusy(true);
    try {
      await api("/school-email/send", { method: "POST", body: JSON.stringify(compose) });
      setNotice("Message sent.");
      setCompose((c) => ({ ...c, to: "", subject: "", text: "" }));
      await loadMessages();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleAddress = async (id: string, status: string) => {
    setErr("");
    try {
      await api(`/school-email/addresses/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: status === "active" ? "inactive" : "active" }),
      });
      await loadOverview();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const syncAddresses = async () => {
    setErr("");
    try {
      const data = await api("/school-email/addresses/sync", { method: "POST", body: "{}" });
      setNotice(`Provisioned ${data.addresses.length} departmental addresses.`);
      await loadOverview();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const addMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    setNotice("");
    try {
      await api(`/school-email/departments/${memberDept}/members`, {
        method: "POST",
        body: JSON.stringify({ email: memberEmail, canSend: true }),
      });
      setMemberEmail("");
      setNotice("Department access granted.");
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const departments = overview?.departments || [];
  const deptName = useMemo(() => {
    const map = new Map(departments.map((d) => [d.id, d.displayName]));
    return (id: string | null) => (id ? map.get(id) || "—" : "—");
  }, [departments]);

  return (
    <div className="p-4 md:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-brand">Communications</h1>
          <p className="text-sm text-text-muted">
            School mailboxes on <span className="font-medium">{overview?.domain || "bigschools.space"}</span>
            {overview?.emailSlug ? ` · ${overview.emailSlug}` : ""} · {overview?.unread ?? 0} unread
          </p>
        </div>
        {overview?.permissions.manage && (
          <Button variant="secondary" size="sm" onClick={syncAddresses}>Sync addresses</Button>
        )}
      </div>

      {err && <p className="text-sm text-red-600">{err}</p>}
      {notice && <p className="text-sm text-brand">{notice}</p>}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-4 lg:col-span-2">
          <div className="flex flex-wrap gap-2 items-center mb-3">
            <select
              className="rounded-lg border border-border bg-white px-3 py-2 text-sm"
              value={departmentId}
              onChange={(e) => setDepartmentId(e.target.value)}
            >
              <option value="">All departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>{d.displayName}</option>
              ))}
            </select>
            <select
              className="rounded-lg border border-border bg-white px-3 py-2 text-sm"
              value={direction}
              onChange={(e) => setDirection(e.target.value as any)}
            >
              <option value="inbound">Inbox</option>
              <option value="outbound">Sent</option>
              <option value="all">All</option>
            </select>
            <Input placeholder="Search subject, sender, text" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>

          {messages.length === 0 ? (
            <p className="text-sm text-text-muted py-6">
              No messages yet. Mail sent to your school addresses appears here.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {messages.map((m) => (
                <li key={m.id}>
                  <button
                    onClick={() => openMessage(m.id)}
                    className={`w-full text-left py-3 px-1 hover:bg-brand-soft rounded-lg ${selected?.message.id === m.id ? "bg-brand-soft" : ""}`}
                  >
                    <div className="flex justify-between gap-3">
                      <span className={`text-sm ${m.readAt ? "text-text-muted" : "font-semibold text-text"}`}>
                        {m.direction === "outbound" ? `Sent from ${m.fromAddress}` : (m.fromName || m.fromAddress)}
                      </span>
                      <span className="text-xs text-text-muted whitespace-nowrap">{fmt(m.receivedAt)}</span>
                    </div>
                    <div className="text-sm text-text truncate">{m.subject || "(no subject)"}</div>
                    <div className="text-xs text-text-muted truncate">
                      {deptName(m.departmentId)} · {m.snippet}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-4">
          <h2 className="text-sm font-semibold text-brand mb-2">Your addresses</h2>
          <ul className="space-y-2">
            {(overview?.addresses || []).map((a) => (
              <li key={a.id} className="text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate">{a.address}</span>
                  <span className={`text-xs ${a.status === "active" ? "text-brand" : "text-red-600"}`}>{a.status}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-text-muted">{a.departmentCode || "—"}</span>
                  {overview?.permissions.manage && (
                    <button className="text-xs text-brand hover:underline" onClick={() => toggleAddress(a.id, a.status)}>
                      {a.status === "active" ? "Deactivate" : "Activate"}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>

          {overview?.permissions.manage && (
            <form onSubmit={addMember} className="mt-4 space-y-2 border-t border-border pt-3">
              <h3 className="text-sm font-semibold text-brand">Department access</h3>
              <select
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
                value={memberDept}
                onChange={(e) => setMemberDept(e.target.value)}
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.displayName}</option>
                ))}
              </select>
              <Input
                type="email"
                placeholder="Staff email"
                value={memberEmail}
                onChange={(e) => setMemberEmail(e.target.value)}
                required
              />
              <Button size="sm" className="w-full">Grant access</Button>
            </form>
          )}
        </Card>
      </div>

      {selected && (
        <Card className="p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-text">{selected.message.subject || "(no subject)"}</h2>
              <p className="text-xs text-text-muted">
                {selected.message.fromAddress} · {deptName(selected.message.departmentId)} · {fmt(selected.message.receivedAt)}
              </p>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setSelected(null)}>Close</Button>
          </div>

          <div className="mt-4 space-y-3">
            {selected.thread.map((t) => (
              <div key={t.id} className="rounded-lg border border-border p-3">
                <div className="text-xs text-text-muted">
                  {t.direction === "inbound" ? t.fromAddress : "Sent"} · {fmt(t.receivedAt)}
                </div>
                <pre className="whitespace-pre-wrap text-sm text-text mt-1 font-sans">{t.bodyText || "(empty)"}</pre>
              </div>
            ))}
          </div>

          {selected.attachments.length > 0 && (
            <div className="mt-3">
              <h3 className="text-sm font-semibold text-brand">Attachments</h3>
              <ul className="text-sm">
                {selected.attachments.map((a) => (
                  <li key={a.id}>
                    <button type="button" className="text-brand hover:underline" onClick={() => openAttachment(a)}>{a.filename}</button>{" "}
                    <span className="text-xs text-text-muted">{Math.round(a.sizeBytes / 1024)} KB</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {overview?.permissions.canSend && selected.message.direction === "inbound" && (
            <form onSubmit={sendReply} className="mt-4 space-y-2">
              <textarea
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm"
                rows={3}
                placeholder="Write a reply…"
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                required
              />
              <Button size="sm" disabled={busy}>Send reply</Button>
            </form>
          )}

          <p className="mt-3 text-xs text-text-muted">
            Delivery history: {selected.events.map((e) => e.event).join(" → ") || "—"}
          </p>
        </Card>
      )}

      <Card className="p-4">
        <h2 className="text-sm font-semibold text-brand mb-2">Public inquiries</h2>
        {inquiries.length === 0 ? (
          <p className="text-sm text-text-muted">No public inquiries yet.</p>
        ) : (
          <ul className="divide-y divide-border">
            {inquiries.map((q: any) => (
              <li key={q.id} className="py-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-text">{q.subject || "General inquiry"}</span>
                  <span className="text-xs text-text-muted">{q.status} · {fmt(q.created_at)}</span>
                </div>
                <p className="text-xs text-text-muted mt-1">
                  {q.name}{q.email ? ` · ${q.email}` : ""}{q.phone ? ` · ${q.phone}` : ""}
                </p>
                <p className="mt-1 whitespace-pre-wrap text-text">{q.message}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {["read", "replied", "closed"].map((s) => (
                    <button key={s} type="button" onClick={() => setInquiryStatus(q.id, s)} className="text-xs text-brand hover:underline">
                      Mark {s}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {overview?.permissions.canSend && (
        <Card className="p-4">
          <h2 className="text-sm font-semibold text-brand mb-2">New message</h2>
          <form onSubmit={sendNew} className="grid gap-2 md:grid-cols-2">
            <select
              className="rounded-lg border border-border bg-white px-3 py-2 text-sm"
              value={compose.addressId}
              onChange={(e) => setCompose({ ...compose, addressId: e.target.value })}
              required
            >
              {(overview?.addresses || []).filter((a) => a.status === "active").map((a) => (
                <option key={a.id} value={a.id}>{a.address}</option>
              ))}
            </select>
            <Input
              type="email"
              placeholder="Recipient"
              value={compose.to}
              onChange={(e) => setCompose({ ...compose, to: e.target.value })}
              required
            />
            <Input
              placeholder="Subject"
              value={compose.subject}
              onChange={(e) => setCompose({ ...compose, subject: e.target.value })}
              required
            />
            <textarea
              className="rounded-lg border border-border bg-white px-3 py-2 text-sm md:col-span-2"
              rows={3}
              placeholder="Message"
              value={compose.text}
              onChange={(e) => setCompose({ ...compose, text: e.target.value })}
              required
            />
            <div className="md:col-span-2">
              <Button size="sm" disabled={busy}>Send</Button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}
