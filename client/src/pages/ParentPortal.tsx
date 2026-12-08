import { useEffect, useState } from "react";
import { api } from "../lib/api";
import Card from "../components/ui/Card";

export default function ParentPortal() {
  const [children, setChildren] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const [c, i, a] = await Promise.all([api("/portal/parent/children"), api("/portal/parent/invoices"), api("/comm/announcements")]);
        setChildren(c.children || []); setInvoices(i.invoices || []); setAnnouncements(a.announcements || []);
      } catch (e: any) { setError(e.message); }
    })();
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-text">Parent Portal</h1>
      {error && <div className="text-red-600 text-sm">{error}</div>}
      <Card>
        <h2 className="font-semibold mb-2">My Children</h2>
        <ul className="text-sm">{children.map((c:any)=><li key={c.id} className="py-1">{c.first_name} {c.last_name}</li>)}{children.length===0 && <li className="text-text-muted">No linked children.</li>}</ul>
      </Card>
      <Card>
        <h2 className="font-semibold mb-2">Invoices</h2>
        <ul className="text-sm">{invoices.map((i:any)=><li key={i.id} className="py-1">{i.reference} — {i.amount} {i.currency} [{i.status}]</li>)}{invoices.length===0 && <li className="text-text-muted">No invoices.</li>}</ul>
      </Card>
      <Card>
        <h2 className="font-semibold mb-2">Announcements</h2>
        <ul className="text-sm">{announcements.map((a:any)=><li key={a.id} className="py-1"><strong>{a.title}</strong>: {a.body}</li>)}{announcements.length===0 && <li className="text-text-muted">No announcements.</li>}</ul>
      </Card>
    </div>
  );
}