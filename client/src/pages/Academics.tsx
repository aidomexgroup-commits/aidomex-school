import { useEffect, useState } from "react";
import { api, apiAllowed } from "../lib/api";
import Card from "../components/ui/Card";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";

export default function Academics() {
  const [tab, setTab] = useState<"alloc"|"tt"|"schemes"|"lessons">("alloc");
  const [allocations, setAllocations] = useState<any[]>([]);
  const [timetable, setTimetable] = useState<any[]>([]);
  const [schemes, setSchemes] = useState<any[]>([]);
  const [lessons, setLessons] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [staff, setStaff] = useState<any[]>([]);
  const [error, setError] = useState("");

  // allocation form
  const [aClass, setAClass] = useState("");
  const [aSubject, setASubject] = useState("");
  const [aTeacher, setATeacher] = useState("");
  // timetable form
  const [tClass, setTClass] = useState("");
  const [tDay, setTDay] = useState("0");
  const [tPeriod, setTPeriod] = useState("1");
  const [tSubject, setTSubject] = useState("");
  const [tRoom, setTRoom] = useState("");
  // scheme form
  const [sTitle, setSTitle] = useState("");
  const [sClass, setSClass] = useState("");
  const [sSubject, setSSubject] = useState("");
  // lesson form
  const [lTitle, setLTitle] = useState("");
  const [lScheme, setLScheme] = useState("");
  const [lClass, setLClass] = useState("");
  const [lSubject, setLSubject] = useState("");

  const load = async () => {
    try {
      const [al, tt, sc, ls, cl, su, st] = await Promise.all([
        apiAllowed("/academic/allocations"), apiAllowed("/academic/timetable"), apiAllowed("/academic/schemes"),
        apiAllowed("/academic/lessons"), apiAllowed("/school/classes"), apiAllowed("/school/subjects"), apiAllowed("/school/staff"),
      ]);
      setAllocations(al.allocations || []);
      setTimetable(tt.timetable || []);
      setSchemes(sc.schemes || []);
      setLessons(ls.lessons || []);
      setClasses(cl.classes || []);
      setSubjects(su.subjects || []);
      setStaff(st.staff || []);
    } catch (e: any) { setError(e.message); }
  };
  useEffect(() => { load(); }, []);

  const createAlloc = async () => {
    await api("/academic/allocations", { method: "POST", body: JSON.stringify({ classId: aClass, subjectId: aSubject || undefined, teacherUserId: aTeacher || undefined }) });
    setAClass(""); setASubject(""); setATeacher(""); load();
  };
  const createTT = async () => {
    await api("/academic/timetable", { method: "POST", body: JSON.stringify({ classId: tClass, dayOfWeek: Number(tDay), period: Number(tPeriod), subjectId: tSubject || undefined, room: tRoom || undefined }) });
    setTClass(""); setTRoom(""); load();
  };
  const createScheme = async () => {
    if (!sTitle) return;
    await api("/academic/schemes", { method: "POST", body: JSON.stringify({ title: sTitle, classId: sClass || undefined, subjectId: sSubject || undefined }) });
    setSTitle(""); load();
  };
  const createLesson = async () => {
    if (!lTitle) return;
    await api("/academic/lessons", { method: "POST", body: JSON.stringify({ title: lTitle, schemeId: lScheme || undefined, classId: lClass || undefined, subjectId: lSubject || undefined }) });
    setLTitle(""); load();
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-text">Academics</h1>
      {error && <div className="text-red-600 text-sm">{error}</div>}
      <div className="flex gap-2 flex-wrap">
        {(["alloc","tt","schemes","lessons"] as const).map(k => (
          <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-lg text-sm font-medium ${tab===k ? "bg-brand text-white" : "bg-white border border-border"}`}>
            {k === "alloc" ? "Teacher Allocation" : k === "tt" ? "Timetable" : k === "schemes" ? "Schemes of Work" : "Lesson Plans"}
          </button>
        ))}
      </div>

      {tab === "alloc" && (
        <Card>
          <h2 className="font-semibold mb-3">Teacher Allocation</h2>
          <div className="flex gap-2 flex-wrap mb-3">
            <select className="border border-border rounded-lg px-3 py-2 text-sm" value={aClass} onChange={e=>setAClass(e.target.value)}>
              <option value="">Class</option>{classes.map((c:any)=><option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select className="border border-border rounded-lg px-3 py-2 text-sm" value={aSubject} onChange={e=>setASubject(e.target.value)}>
              <option value="">Subject</option>{subjects.map((s:any)=><option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <select className="border border-border rounded-lg px-3 py-2 text-sm" value={aTeacher} onChange={e=>setATeacher(e.target.value)}>
              <option value="">Teacher</option>{staff.map((s:any)=><option key={s.id} value={s.user_id||s.id}>{s.full_name}</option>)}
            </select>
            <Button onClick={createAlloc}>Allocate</Button>
          </div>
          <ul className="text-sm space-y-1">
            {allocations.map((a:any) => <li key={a.id} className="py-1 border-b border-border last:border-0">{a.class_name} — {a.subject_name || "—"} — {a.teacher_email || "unassigned"}</li>)}
            {allocations.length===0 && <li className="text-text-muted">No allocations yet.</li>}
          </ul>
        </Card>
      )}

      {tab === "tt" && (
        <Card>
          <h2 className="font-semibold mb-3">Timetable</h2>
          <div className="flex gap-2 flex-wrap mb-3">
            <select className="border border-border rounded-lg px-3 py-2 text-sm" value={tClass} onChange={e=>setTClass(e.target.value)}>
              <option value="">Class</option>{classes.map((c:any)=><option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select className="border border-border rounded-lg px-3 py-2 text-sm" value={tDay} onChange={e=>setTDay(e.target.value)}>
              {["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map((d,i)=><option key={i} value={i}>{d}</option>)}
            </select>
            <Input value={tPeriod} onChange={e=>setTPeriod(e.target.value)} placeholder="Period" className="w-20" />
            <select className="border border-border rounded-lg px-3 py-2 text-sm" value={tSubject} onChange={e=>setTSubject(e.target.value)}>
              <option value="">Subject</option>{subjects.map((s:any)=><option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <Input value={tRoom} onChange={e=>setTRoom(e.target.value)} placeholder="Room" />
            <Button onClick={createTT}>Add slot</Button>
          </div>
          <ul className="text-sm space-y-1">
            {timetable.map((t:any) => <li key={t.id} className="py-1 border-b border-border last:border-0">Day {t.day_of_week} P{t.period} — {t.class_name} — {t.subject_name || "—"} {t.room ? `(${t.room})` : ""}</li>)}
            {timetable.length===0 && <li className="text-text-muted">No timetable slots yet.</li>}
          </ul>
        </Card>
      )}

      {tab === "schemes" && (
        <Card>
          <h2 className="font-semibold mb-3">Schemes of Work</h2>
          <div className="flex gap-2 flex-wrap mb-3">
            <Input value={sTitle} onChange={e=>setSTitle(e.target.value)} placeholder="Scheme title" />
            <select className="border border-border rounded-lg px-3 py-2 text-sm" value={sClass} onChange={e=>setSClass(e.target.value)}>
              <option value="">Class</option>{classes.map((c:any)=><option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select className="border border-border rounded-lg px-3 py-2 text-sm" value={sSubject} onChange={e=>setSSubject(e.target.value)}>
              <option value="">Subject</option>{subjects.map((s:any)=><option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <Button onClick={createScheme}>Add</Button>
          </div>
          <ul className="text-sm space-y-1">
            {schemes.map((s:any) => <li key={s.id} className="py-1 border-b border-border last:border-0">{s.title} — {s.class_name || "—"} / {s.subject_name || "—"}</li>)}
            {schemes.length===0 && <li className="text-text-muted">No schemes yet.</li>}
          </ul>
        </Card>
      )}

      {tab === "lessons" && (
        <Card>
          <h2 className="font-semibold mb-3">Lesson Plans</h2>
          <div className="flex gap-2 flex-wrap mb-3">
            <Input value={lTitle} onChange={e=>setLTitle(e.target.value)} placeholder="Lesson title" />
            <select className="border border-border rounded-lg px-3 py-2 text-sm" value={lScheme} onChange={e=>setLScheme(e.target.value)}>
              <option value="">Scheme</option>{schemes.map((s:any)=><option key={s.id} value={s.id}>{s.title}</option>)}
            </select>
            <select className="border border-border rounded-lg px-3 py-2 text-sm" value={lClass} onChange={e=>setLClass(e.target.value)}>
              <option value="">Class</option>{classes.map((c:any)=><option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select className="border border-border rounded-lg px-3 py-2 text-sm" value={lSubject} onChange={e=>setLSubject(e.target.value)}>
              <option value="">Subject</option>{subjects.map((s:any)=><option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <Button onClick={createLesson}>Add</Button>
          </div>
          <ul className="text-sm space-y-1">
            {lessons.map((l:any) => <li key={l.id} className="py-1 border-b border-border last:border-0">{l.title} — {l.class_name || "—"} / {l.subject_name || "—"} [{l.status}]</li>)}
            {lessons.length===0 && <li className="text-text-muted">No lesson plans yet.</li>}
          </ul>
        </Card>
      )}
    </div>
  );
}