import { useEffect, useState } from "react";
import { api } from "../lib/api";
import StatCard from "../components/ui/StatCard";
import Card from "../components/ui/Card";

export default function Platform() {
  const [stats, setStats] = useState<any>(null);
  const [tenants, setTenants] = useState<any[]>([]);

  useEffect(() => {
    api("/platform/stats").then(setStats).catch(()=>{});
    api("/platform/tenants").then(d => setTenants(d.tenants || [])).catch(()=>{});
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-brand">Platform Console</h1>
        <p className="text-sm text-text-muted mt-1">Platform administration and school lifecycle.</p>
      </div>
      {stats && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <StatCard label="Schools" value={stats.tenants} />
          <StatCard label="Students" value={stats.students} />
          <StatCard label="Invoices" value={stats.invoices} />
        </div>
      )}
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted"><tr><th className="p-3 text-left font-medium text-text-muted">Name</th><th className="p-3 text-left font-medium text-text-muted">Slug</th><th className="p-3 text-left font-medium text-text-muted">Status</th><th className="p-3 text-left font-medium text-text-muted">Plan</th></tr></thead>
          <tbody>
            {tenants.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-text-muted">No tenants.</td></tr>}
            {tenants.map(t => <tr key={t.id} className="border-t border-border"><td className="p-3">{t.name}</td><td className="p-3">{t.slug}</td><td className="p-3">{t.status}</td><td className="p-3">{t.plan_name}</td></tr>)}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
