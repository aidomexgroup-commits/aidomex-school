import { useEffect, useState } from "react";
import { api, apiAllowed } from "../lib/api";
import Card from "../components/ui/Card";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";

type Dept = { id: string; name: string; description?: string };
type Pos = { id: string; name: string; department_name?: string };
type Stream = { id: string; name: string; class_id?: string; capacity?: number };
type Evt = { id: string; title: string; event_type: string; start_date: string; end_date?: string };

export default function Org() {
  const [departments, setDepartments] = useState<Dept[]>([]);
  const [positions, setPositions] = useState<Pos[]>([]);
  const [streams, setStreams] = useState<Stream[]>([]);
  const [events, setEvents] = useState<Evt[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [deptName, setDeptName] = useState("");
  const [posName, setPosName] = useState("");
  const [posDept, setPosDept] = useState("");
  const [streamName, setStreamName] = useState("");
  const [streamClass, setStreamClass] = useState("");
  const [evtTitle, setEvtTitle] = useState("");
  const [evtType, setEvtType] = useState("event");
  const [evtStart, setEvtStart] = useState("");
  const [evtEnd, setEvtEnd] = useState("");
  const [error, setError] = useState("");

  const load = async () => {
    try {
      const [d, p, s, e, c] = await Promise.all([
        apiAllowed("/org/departments"), apiAllowed("/org/positions"), apiAllowed("/org/streams"),
        apiAllowed("/org/calendar-events"), apiAllowed("/school/classes"),
      ]);
      setDepartments(d.departments || []);
      setPositions(p.positions || []);
      setStreams(s.streams || []);
      setEvents(e.events || []);
      setClasses(c.classes || []);
    } catch (err: any) { setError(err.message); }
  };
  useEffect(() => { load(); }, []);

  const createDept = async () => {
    if (!deptName) return;
    await api("/org/departments", { method: "POST", body: JSON.stringify({ name: deptName }) });
    setDeptName(""); load();
  };
  const createPos = async () => {
    if (!posName) return;
    await api("/org/positions", { method: "POST", body: JSON.stringify({ name: posName, departmentId: posDept || undefined }) });
    setPosName(""); load();
  };
  const createStream = async () => {
    if (!streamName) return;
    await api("/org/streams", { method: "POST", body: JSON.stringify({ name: streamName, classId: streamClass || undefined }) });
    setStreamName(""); load();
  };
  const createEvt = async () => {
    if (!evtTitle || !evtStart) return;
    await api("/org/calendar-events", { method: "POST", body: JSON.stringify({ title: evtTitle, eventType: evtType, startDate: evtStart, endDate: evtEnd || undefined }) });
    setEvtTitle(""); setEvtStart(""); setEvtEnd(""); load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-text">School Setup & Organisation</h1>
        <p className="text-text-muted text-sm">Departments, positions, streams and academic calendar.</p>
      </div>
      {error && <div className="text-red-600 text-sm">{error}</div>}

      <Card>
        <h2 className="font-semibold text-text mb-3">Departments</h2>
        <div className="flex gap-2 mb-3">
          <Input value={deptName} onChange={(e) => setDeptName(e.target.value)} placeholder="Department name" />
          <Button onClick={createDept}>Add</Button>
        </div>
        <ul className="text-sm space-y-1">
          {departments.map(d => <li key={d.id} className="py-1 border-b border-border last:border-0">{d.name}{d.description ? ` — ${d.description}` : ""}</li>)}
          {departments.length === 0 && <li className="text-text-muted">No departments yet.</li>}
        </ul>
      </Card>

      <Card>
        <h2 className="font-semibold text-text mb-3">Positions / Job Titles</h2>
        <div className="flex gap-2 mb-3 flex-wrap">
          <Input value={posName} onChange={(e) => setPosName(e.target.value)} placeholder="Position name" />
          <select className="border border-border rounded-lg px-3 py-2 text-sm" value={posDept} onChange={(e) => setPosDept(e.target.value)}>
            <option value="">No department</option>
            {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <Button onClick={createPos}>Add</Button>
        </div>
        <ul className="text-sm space-y-1">
          {positions.map(p => <li key={p.id} className="py-1 border-b border-border last:border-0">{p.name}{p.department_name ? ` (${p.department_name})` : ""}</li>)}
          {positions.length === 0 && <li className="text-text-muted">No positions yet.</li>}
        </ul>
      </Card>

      <Card>
        <h2 className="font-semibold text-text mb-3">Streams</h2>
        <div className="flex gap-2 mb-3 flex-wrap">
          <Input value={streamName} onChange={(e) => setStreamName(e.target.value)} placeholder="Stream name" />
          <select className="border border-border rounded-lg px-3 py-2 text-sm" value={streamClass} onChange={(e) => setStreamClass(e.target.value)}>
            <option value="">No class</option>
            {classes.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <Button onClick={createStream}>Add</Button>
        </div>
        <ul className="text-sm space-y-1">
          {streams.map(s => <li key={s.id} className="py-1 border-b border-border last:border-0">{s.name}</li>)}
          {streams.length === 0 && <li className="text-text-muted">No streams yet.</li>}
        </ul>
      </Card>

      <Card>
        <h2 className="font-semibold text-text mb-3">Academic Calendar Events</h2>
        <div className="flex gap-2 mb-3 flex-wrap">
          <Input value={evtTitle} onChange={(e) => setEvtTitle(e.target.value)} placeholder="Event title" />
          <select className="border border-border rounded-lg px-3 py-2 text-sm" value={evtType} onChange={(e) => setEvtType(e.target.value)}>
            <option value="event">Event</option>
            <option value="holiday">Holiday</option>
            <option value="exam">Exam</option>
            <option value="meeting">Meeting</option>
            <option value="assembly">Assembly</option>
            <option value="sports">Sports</option>
          </select>
          <Input type="date" value={evtStart} onChange={(e) => setEvtStart(e.target.value)} />
          <Input type="date" value={evtEnd} onChange={(e) => setEvtEnd(e.target.value)} />
          <Button onClick={createEvt}>Add</Button>
        </div>
        <ul className="text-sm space-y-1">
          {events.map(e => <li key={e.id} className="py-1 border-b border-border last:border-0">{e.title} ({e.event_type}) — {e.start_date}{e.end_date ? ` to ${e.end_date}` : ""}</li>)}
          {events.length === 0 && <li className="text-text-muted">No events yet.</li>}
        </ul>
      </Card>
    </div>
  );
}