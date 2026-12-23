import { useEffect, useState } from "react";
import { api } from "../lib/api";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import Button from "../components/ui/Button";

export default function Students() {
  const [students, setStudents] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [form, setForm] = useState({ firstName: "", lastName: "", admissionNo: "", classId: "" });
  const [err, setErr] = useState("");

  const load = () => {
    api("/students").then(d => setStudents(d.students || [])).catch(e => setErr(e.message));
    api("/school/classes").then(d => setClasses(d.classes || [])).catch(()=>{});
  };
  useEffect(load, []);

  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    try {
      await api("/students", { method: "POST", body: JSON.stringify(form) });
      setForm({ firstName: "", lastName: "", admissionNo: "", classId: "" });
      load();
    } catch (e: any) { setErr(e.message); }
  };

  const classMap = classes.reduce((m, c) => { m[c.id] = c.name; return m; }, {} as Record<string, string>);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-brand">Students</h1>
        <p className="text-sm text-text-muted mt-1">Manage learner records for this school.</p>
      </div>
      <Card className="p-4">
        <form onSubmit={add} className="grid md:grid-cols-5 gap-2">
          <Input placeholder="First name" value={form.firstName} onChange={e=>setForm({...form,firstName:e.target.value})} />
          <Input placeholder="Last name" value={form.lastName} onChange={e=>setForm({...form,lastName:e.target.value})} />
          <Input placeholder="Admission no (auto)" value={form.admissionNo} onChange={e=>setForm({...form,admissionNo:e.target.value})} />
          <select className="rounded-lg border border-border bg-white px-3 py-2 text-sm" value={form.classId} onChange={e=>setForm({...form,classId:e.target.value})}>
            <option value="">Class</option>
            {classes.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <Button>Add</Button>
        </form>
        {err && <p className="text-red-600 text-sm mt-2">{err}</p>}
      </Card>
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted"><tr><th className="p-3 text-left font-medium text-text-muted">Name</th><th className="p-3 text-left font-medium text-text-muted">Admission</th><th className="p-3 text-left font-medium text-text-muted">Class</th><th className="p-3 text-left font-medium text-text-muted">Status</th></tr></thead>
          <tbody>
            {students.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-text-muted">No students yet.</td></tr>}
            {students.map(s => (
              <tr key={s.id} className="border-t border-border"><td className="p-3">{s.first_name} {s.last_name}</td><td className="p-3">{s.admission_no}</td><td className="p-3">{s.class_name || classMap[s.class_id] || s.class_id || "—"}</td><td className="p-3">{s.status}</td></tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
