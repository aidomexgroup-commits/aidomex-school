import { useEffect, useState } from "react";
import { api } from "../lib/api";
import Card from "../components/ui/Card";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";

export default function LMS() {
  const [courses, setCourses] = useState<any[]>([]);
  const [assignments, setAssignments] = useState<any[]>([]);
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [isPublic, setIsPublic] = useState(false);
  const [aTitle, setATitle] = useState("");
  const [aCourse, setACourse] = useState("");
  const [error, setError] = useState("");

  const load = async () => {
    try {
      const [c, a] = await Promise.all([api("/lms/courses"), api("/lms/assignments")]);
      setCourses(c.courses || []); setAssignments(a.assignments || []);
    } catch (e: any) { setError(e.message); }
  };
  useEffect(() => { load(); }, []);

  const createCourse = async () => { if (!title) return; await api("/lms/courses", { method: "POST", body: JSON.stringify({ title, description: desc, isPublic }) }); setTitle(""); setDesc(""); setIsPublic(false); load(); };
  const togglePublic = async (course: any) => {
    try {
      await api(`/lms/courses/${course.id}`, { method: "PATCH", body: JSON.stringify({ isPublic: !course.is_public }) });
      load();
    } catch (e: any) { setError(e.message); }
  };
  const createAssignment = async () => { if (!aTitle || !aCourse) return; await api("/lms/assignments", { method: "POST", body: JSON.stringify({ title: aTitle, courseId: aCourse }) }); setATitle(""); load(); };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-text">Learning (LMS)</h1>
      {error && <div className="text-red-600 text-sm">{error}</div>}
      <Card>
        <h2 className="font-semibold mb-3">Courses</h2>
        <div className="flex flex-wrap gap-2 mb-3">
          <Input value={title} onChange={e=>setTitle(e.target.value)} placeholder="Course title" />
          <Input value={desc} onChange={e=>setDesc(e.target.value)} placeholder="Description" />
          <label className="flex items-center gap-2 text-sm whitespace-nowrap">
            <input type="checkbox" checked={isPublic} onChange={e=>setIsPublic(e.target.checked)} />
            Public
          </label>
          <Button onClick={createCourse}>Add</Button>
        </div>
        <ul className="text-sm space-y-1">
          {courses.map((c:any)=><li key={c.id} className="py-1 border-b border-border last:border-0 flex items-center justify-between gap-3">
            <span>{c.title}</span>
            <button type="button" onClick={() => togglePublic(c)} className="text-xs text-brand hover:underline whitespace-nowrap">
              {c.is_public ? "Public · make private" : "Private · make public"}
            </button>
          </li>)}
          {courses.length===0 && <li className="text-text-muted">No courses.</li>}
        </ul>
      </Card>
      <Card>
        <h2 className="font-semibold mb-3">Assignments</h2>
        <div className="flex gap-2 mb-3">
          <Input value={aTitle} onChange={e=>setATitle(e.target.value)} placeholder="Assignment title" />
          <select className="border border-border rounded-lg px-3 py-2 text-sm" value={aCourse} onChange={e=>setACourse(e.target.value)}>
            <option value="">Course</option>{courses.map((c:any)=><option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
          <Button onClick={createAssignment}>Add</Button>
        </div>
        <ul className="text-sm space-y-1">{assignments.map((a:any)=><li key={a.id} className="py-1 border-b border-border last:border-0">{a.title}</li>)}{assignments.length===0 && <li className="text-text-muted">No assignments.</li>}</ul>
      </Card>
    </div>
  );
}
