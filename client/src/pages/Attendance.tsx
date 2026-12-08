import { useEffect, useState } from "react";
import { api } from "../lib/api";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import Button from "../components/ui/Button";

export default function Attendance() {
  const [date, setDate] = useState(new Date().toISOString().slice(0,10));
  const [students, setStudents] = useState<any[]>([]);
  const [status, setStatus] = useState<Record<string,string>>({});
  const [msg, setMsg] = useState("");

  useEffect(() => {
    api("/students").then(d => {
      setStudents(d.students || []);
      const init: Record<string,string> = {};
      (d.students||[]).forEach((s:any)=> init[s.id]="present");
      setStatus(init);
    }).catch(()=>{});
  }, []);

  const submit = async () => {
    setMsg("");
    const records = students.map(s => ({ studentId: s.id, status: status[s.id] || "present" }));
    try {
      await api("/attendance/bulk", { method: "POST", body: JSON.stringify({ date, records }) });
      setMsg("Attendance saved.");
    } catch (e:any) { setMsg(e.message); }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-brand">Attendance</h1>
        <p className="text-sm text-text-muted mt-1">Record daily attendance for your classes.</p>
      </div>
      <Card className="p-4 flex flex-wrap gap-3 items-center">
        <label className="text-sm text-text-muted">Date</label>
        <Input type="date" className="w-auto" value={date} onChange={e=>setDate(e.target.value)} />
        <Button onClick={submit}>Save attendance</Button>
        {msg && <span className="text-sm text-success">{msg}</span>}
      </Card>
      <Card>
        {students.length === 0 && <div className="p-6 text-center text-text-muted">No students to mark.</div>}
        {students.map(s => (
          <div key={s.id} className="flex items-center justify-between p-3 border-b border-border last:border-b-0">
            <span className="text-sm">{s.first_name} {s.last_name}</span>
            <select className="rounded-lg border border-border bg-white px-2 py-1 text-sm" value={status[s.id]} onChange={e=>setStatus({...status,[s.id]:e.target.value})}>
              <option value="present">Present</option>
              <option value="absent">Absent</option>
              <option value="late">Late</option>
              <option value="excused">Excused</option>
            </select>
          </div>
        ))}
      </Card>
    </div>
  );
}
