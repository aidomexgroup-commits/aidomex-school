import { useEffect, useState } from "react";
import { api } from "../lib/api";
import Card from "../components/ui/Card";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";

export default function Grading() {
  const [assessments, setAssessments] = useState<any[]>([]);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("continuous");
  const [maxMarks, setMaxMarks] = useState("100");
  const [classId, setClassId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [classes, setClasses] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [error, setError] = useState("");

  const load = async () => {
    try {
      const [a, c, s] = await Promise.all([api("/grading/assessments"), api("/school/classes"), api("/school/subjects")]);
      setAssessments(a.assessments || []); setClasses(c.classes || []); setSubjects(s.subjects || []);
    } catch (e: any) { setError(e.message); }
  };
  useEffect(() => { load(); }, []);

  const create = async () => {
    if (!title) return;
    await api("/grading/assessments", { method: "POST", body: JSON.stringify({ title, category, maxMarks: Number(maxMarks), classId: classId || undefined, subjectId: subjectId || undefined }) });
    setTitle(""); load();
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-text">Grading & Assessment</h1>
      {error && <div className="text-red-600 text-sm">{error}</div>}
      <Card>
        <h2 className="font-semibold mb-3">Create Assessment</h2>
        <div className="flex gap-2 flex-wrap mb-3">
          <Input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Assessment title" />
          <select className="border border-border rounded-lg px-3 py-2 text-sm" value={category} onChange={e=>setCategory(e.target.value)}>
            <option value="continuous">Continuous</option><option value="midterm">Midterm</option><option value="endterm">End-term</option><option value="mock">Mock</option><option value="practical">Practical</option><option value="oral">Oral</option><option value="project">Project</option>
          </select>
          <Input value={maxMarks} onChange={e=>setMaxMarks(e.target.value)} placeholder="Max marks" className="w-24" />
          <select className="border border-border rounded-lg px-3 py-2 text-sm" value={classId} onChange={e=>setClassId(e.target.value)}>
            <option value="">Class</option>{classes.map((c:any)=><option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className="border border-border rounded-lg px-3 py-2 text-sm" value={subjectId} onChange={e=>setSubjectId(e.target.value)}>
            <option value="">Subject</option>{subjects.map((s:any)=><option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <Button onClick={create}>Create</Button>
        </div>
      </Card>
      <Card>
        <h2 className="font-semibold mb-3">Assessments</h2>
        <ul className="text-sm space-y-1">
          {assessments.map((a:any)=><li key={a.id} className="py-1 border-b border-border last:border-0">{a.title} — {a.category} — {a.class_name || "—"} / {a.subject_name || "—"} [{a.status}]</li>)}
          {assessments.length===0 && <li className="text-text-muted">No assessments yet.</li>}
        </ul>
      </Card>
    </div>
  );
}