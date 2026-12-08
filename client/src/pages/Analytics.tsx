import { useEffect, useState } from "react";
import { api } from "../lib/api";
import Card from "../components/ui/Card";
import StatCard from "../components/ui/StatCard";

export default function Analytics() {
  const [s, setS] = useState<any>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api("/analytics/summary").then(d => setS(d.summary)).catch(e => setError(e.message));
  }, []);
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-text">Analytics</h1>
      {error && <div className="text-red-600 text-sm">{error}</div>}
      {s && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard label="Students" value={s.students} />
          <StatCard label="Staff" value={s.staff} />
          <StatCard label="Classes" value={s.classes} />
          <StatCard label="Attendance today" value={s.attendanceToday} />
          <StatCard label="Invoices" value={s.invoices} />
          <StatCard label="Fees billed" value={s.feesBilled} />
          <StatCard label="Fees collected" value={s.feesCollected} />
          <StatCard label="Outstanding" value={s.outstanding} />
          <StatCard label="Library books" value={s.libraryBooks} />
          <StatCard label="Discipline incidents" value={s.disciplineIncidents} />
        </div>
      )}
      {!s && !error && <Card><p className="text-text-muted text-sm">Loading…</p></Card>}
    </div>
  );
}