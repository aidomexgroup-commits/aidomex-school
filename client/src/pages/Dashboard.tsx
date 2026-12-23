import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { api } from "../lib/api";
import { today } from "../lib/load";
import Icon from "../components/home/Icon";
import StatCard from "../components/ui/StatCard";
import Card from "../components/ui/Card";
import Button from "../components/ui/Button";

export default function Dashboard() {
  const { user, tenantSlug } = useAuth();
  const [students, setStudents] = useState<number | null>(null);
  const [waiting, setWaiting] = useState(0);
  const [invoiceCount, setInvoiceCount] = useState<number | null>(null);
  const [marked, setMarked] = useState<number | null>(null);

  useEffect(() => {
    api("/students").then(d => setStudents(d.total)).catch(()=>{});
    api("/people/summary").then(d => setWaiting(d.waiting || 0)).catch(()=>{ /* not for this role */ });
    api(`/attendance?date=${today()}`).then(d => setMarked((d.attendance || []).length)).catch(()=>{ /* not for this role */ });
    api("/fees/invoices").then(d => setInvoiceCount(d.invoices?.length || 0)).catch(()=>{});
  }, []);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl md:text-3xl font-bold text-brand">Welcome back, {user?.name}</h1>
        <p className="text-text-muted text-sm mt-1">{tenantSlug ? `Workspace: ${tenantSlug}` : "Platform workspace"}</p>
      </div>

      {waiting > 0 && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{waiting === 1 ? "1 parent is" : `${waiting} parents are`} waiting for access to a child. <Link to="/people" className="font-semibold underline">Check now</Link></p>}

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {students !== null && <StatCard label="Students" value={students} hint="Learners on record" icon={<Icon name="graduationCap" className="h-5 w-5" />} />}
        {invoiceCount !== null && <StatCard label="Invoices" value={invoiceCount} hint="Issued invoices" icon={<Icon name="wallet" className="h-5 w-5" />} />}
        {marked !== null && <StatCard label="Attendance" value={marked} hint="Learners marked today" icon={<Icon name="calendarCheck" className="h-5 w-5" />} />}
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <Card className="p-6">
          <h2 className="font-semibold text-brand mb-4">Quick actions</h2>
          <div className="grid sm:grid-cols-2 gap-3">
            <Link to="/students"><Button variant="secondary" className="w-full justify-start">Manage students</Button></Link>
            <Link to="/attendance"><Button variant="secondary" className="w-full justify-start">Take attendance</Button></Link>
            <Link to="/fees"><Button variant="secondary" className="w-full justify-start">Issue invoices</Button></Link>
            <Link to="/settings"><Button variant="secondary" className="w-full justify-start">School settings</Button></Link>
          </div>
        </Card>
        <Card className="p-6">
          <h2 className="font-semibold text-brand mb-4">Getting started</h2>
          <ol className="space-y-2 text-sm text-text-muted list-decimal list-inside">
            <li>Configure academic year, classes and subjects in Settings.</li>
            <li>Add students and guardians.</li>
            <li>Set up fee schedules and issue invoices.</li>
            <li>Invite staff and assign roles.</li>
          </ol>
        </Card>
      </div>
    </div>
  );
}
