import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import WeekTable, { LessonLine } from "../components/WeekTable";
import { Loaded, PageTitle, SELECT, showDay, today, useLoad, useSave } from "../lib/load";

const NO_CLASS = "The school has not assigned a class to you yet. Ask an administrator.";
const people = (n: number) => `${n} ${n === 1 ? "learner" : "learners"}`;

export function TeacherOverview() {
  const from = useLoad(`/teacher/overview?date=${today()}`);
  const d = from.data;
  return (
    <div className="space-y-5">
      <PageTitle title="Overview">{showDay(today())}</PageTitle>
      <Loaded from={from} empty={d?.registers.length === 0 && NO_CLASS}>
        {d && (
          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="p-5 text-sm">
              <h2 className="font-semibold text-text">Registers today</h2>
              <ul className="mt-2 divide-y divide-border">{d.registers.map((r: any) => <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span><span className="font-medium text-text">{r.name}</span> <span className="text-text-muted">{people(r.learners)}</span></span>{r.learners > 0 && r.marked >= r.learners ? <Badge tone="success">Done</Badge> : r.learners === 0 ? <span className="text-text-muted">No learners</span> : <Link to={`/teacher/attendance?class=${r.id}`} className="font-medium text-brand hover:underline">{r.marked ? `${r.marked} marked, continue` : "Take register"}</Link>}</li>)}</ul>
            </Card>
            <Card className="p-5 text-sm">
              <h2 className="font-semibold text-text">Lessons today</h2>
              {d.lessons.length ? <ul className="mt-1 divide-y divide-border">{d.lessons.map((l: any) => <LessonLine key={l.id} l={l} />)}</ul> : <p className="mt-2 text-text-muted">No lessons are planned for today.</p>}
            </Card>
            <Card className="p-5 text-sm">
              <h2 className="font-semibold text-text">Marks to enter</h2>
              {d.toMark.length ? <ul className="mt-1 divide-y divide-border">{d.toMark.map((a: any) => <li key={a.id} className="py-2"><Link to={`/teacher/assessments?open=${a.id}`} className="font-medium text-brand hover:underline">{a.title}</Link><span className="block text-text-muted">{[a.className, a.subjectName].filter(Boolean).join(", ")}</span></li>)}</ul> : <p className="mt-2 text-text-muted">Nothing is waiting.</p>}
            </Card>
            <Card className="p-5 text-sm">
              <h2 className="font-semibold text-text">Homework due next</h2>
              {d.homework.length ? <ul className="mt-1 divide-y divide-border">{d.homework.map((a: any) => <li key={a.id} className="py-2"><Link to={`/teacher/assignments?open=${a.id}`} className="font-medium text-brand hover:underline">{a.title}</Link><span className="block text-text-muted">{[a.className, showDay(a.dueDate)].filter(Boolean).join(", ")}</span></li>)}</ul> : <p className="mt-2 text-text-muted">No homework is due.</p>}
            </Card>
          </div>
        )}
      </Loaded>
    </div>
  );
}

export function TeacherClasses() {
  const from = useLoad("/teacher/classes");
  return (
    <div className="space-y-5">
      <PageTitle title="My Classes" />
      <Loaded from={from} empty={from.data?.classes.length === 0 && NO_CLASS}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {from.data?.classes.map((k: any) => (
            <Card key={k.id} className="p-5 text-sm">
              <h2 className="text-lg font-semibold text-text">{k.name}</h2>
              <p className="text-text-muted">{people(k.learners)}</p>
              <p className="mt-3">{k.subjects.length ? k.subjects.map((s: any) => s.name).join(", ") : "No subject assigned: you can take the register, but not enter marks."}</p>
              <div className="mt-4 flex flex-wrap gap-4"><Link to={`/teacher/students?class=${k.id}`} className="font-medium text-brand hover:underline">Learners</Link><Link to={`/teacher/attendance?class=${k.id}`} className="font-medium text-brand hover:underline">Register</Link></div>
            </Card>
          ))}
        </div>
      </Loaded>
    </div>
  );
}

/** The class comes from the address; the server decides whether it is one of theirs. */
function useClasses() {
  const [params, setParams] = useSearchParams();
  const from = useLoad("/teacher/classes");
  return { from, classes: (from.data?.classes || []) as any[], wanted: params.get("class") || "", choose: (id: string) => setParams(id ? { class: id } : {}) };
}

export function TeacherStudents() {
  const { from: classesFrom, classes, wanted, choose } = useClasses();
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const from = useLoad(`/teacher/students?classId=${encodeURIComponent(wanted)}&q=${encodeURIComponent(search)}`);
  const list: any[] = from.data?.students || [];
  return (
    <div className="space-y-5">
      <PageTitle title="My Students">Learners of the classes assigned to you.</PageTitle>
      <Loaded from={classesFrom} empty={!classes.length && NO_CLASS}>
        <form className="flex flex-wrap items-end gap-3 text-sm" onSubmit={(e: FormEvent) => { e.preventDefault(); setSearch(q.trim()); }}>
          <label className="w-full font-medium text-text sm:w-48">Class<select className={SELECT} value={wanted} onChange={(e) => choose(e.target.value)}><option value="">All my classes</option>{classes.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
          <label className="min-w-0 flex-1 font-medium text-text sm:max-w-xs">Name or number<Input className="mt-1" value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} /></label>
          <Button variant="secondary">Search</Button>
        </form>
        <Loaded from={from} empty={!list.length && "No learner was found."}>
          <p className="text-sm text-text-muted">{people(list.length)}</p>
          <Card className="px-4 text-sm"><ul className="divide-y divide-border">{list.map((s) => <li key={s.id} className="flex flex-wrap justify-between gap-x-4 py-3"><span className="font-medium text-text">{s.lastName}, {s.firstName}</span><span className="text-text-muted">{[s.className, s.admissionNo].filter(Boolean).join(", ")}</span></li>)}</ul></Card>
        </Loaded>
      </Loaded>
    </div>
  );
}

const MARKS = [["present", "Present"], ["absent", "Absent"], ["late", "Late"], ["excused", "Excused"]];

export function TeacherRegister() {
  const { from, classes, wanted, choose } = useClasses();
  const [date, setDate] = useState(today());
  const id = wanted || classes[0]?.id || "";
  return (
    <div className="space-y-5">
      <PageTitle title="Attendance">Choose a class and a day, mark each learner and save.</PageTitle>
      <Loaded from={from} empty={!classes.length && NO_CLASS}>
        <div className="flex flex-wrap gap-3 text-sm">
          <label className="w-full font-medium text-text sm:w-48">Class<select className={SELECT} value={id} onChange={(e) => choose(e.target.value)}>{!classes.some((k) => k.id === id) && <option value={id} disabled>Choose a class</option>}{classes.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
          <label className="font-medium text-text">Day<Input type="date" className="mt-1" value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        </div>
        {classes.some((k) => k.id === id) ? <Register key={`${id}|${date}`} classId={id} date={date} /> : <p role="alert" className="text-sm text-red-600">This class is not assigned to you.</p>}
      </Loaded>
    </div>
  );
}

function Register({ classId, date }: { classId: string; date: string }) {
  const list = useLoad(`/teacher/students?classId=${encodeURIComponent(classId)}`);
  const saved = useLoad(`/attendance?date=${date}`);
  const [marks, setMarks] = useState<Record<string, string>>({});
  const { busy, save, messages, clear } = useSave();
  // Nobody is marked in advance: an unmarked learner stays visible as unmarked.
  useEffect(() => { if (saved.data) setMarks(Object.fromEntries(saved.data.attendance.map((a: any) => [a.student_id, a.status]))); }, [saved.data]);
  const learners: any[] = list.data?.students || [];
  const open = learners.filter((s) => !marks[s.id]);
  const set = (ids: string[], status: string) => { clear(); setMarks((m) => ({ ...m, ...Object.fromEntries(ids.map((i) => [i, status])) })); };
  const submit = () => save("/attendance/bulk", "POST", { classId, date, records: learners.filter((s) => marks[s.id]).map((s) => ({ studentId: s.id, status: marks[s.id] })) },
    open.length ? `Saved. ${people(open.length)} not marked yet.` : "The register is saved.");
  return (
    <Loaded from={list.data ? saved : list} empty={!learners.length && "This class has no learners yet."}>
      {messages}
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => void submit()} disabled={busy || open.length === learners.length}>Save register</Button>
        {open.length > 0 && <Button variant="secondary" onClick={() => set(open.map((s) => s.id), "present")}>Mark the others present</Button>}
        <span className="text-sm text-text-muted">{open.length ? `${open.length} of ${learners.length} not marked` : "Everyone is marked"}</span>
      </div>
      <Card className="px-4 text-sm">
        <ul className="divide-y divide-border">
          {learners.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
              <span className="font-medium text-text">{s.lastName}, {s.firstName}</span>
              <span className="flex flex-wrap gap-1" role="group" aria-label={`${s.firstName} ${s.lastName}`}>
                {MARKS.map(([key, label]) => <button key={key} type="button" aria-pressed={marks[s.id] === key} onClick={() => set([s.id], key)} className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium ${marks[s.id] === key ? "border-brand bg-brand text-white" : "border-border bg-white text-text hover:text-brand"}`}>{label}</button>)}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </Loaded>
  );
}

export function TeacherTimetable() {
  const from = useLoad("/teacher/timetable");
  return (
    <div className="space-y-5">
      <PageTitle title="Timetable">Your own lessons.</PageTitle>
      <Loaded from={from} empty={from.data?.lessons.length === 0 && "The school has not entered lessons for you yet."}><WeekTable lessons={from.data?.lessons || []} /></Loaded>
    </div>
  );
}

export function TeacherAssignments() {
  const [params, setParams] = useSearchParams();
  const open = params.get("open");
  const close = () => setParams({});
  if (open) return <Assignment key={open} id={open} onClose={close} />;
  return <AssignmentList onOpen={(id) => setParams({ open: id })} />;
}

function AssignmentList({ onOpen }: { onOpen: (id: string) => void }) {
  const from = useLoad("/teacher/assignments");
  const classes = useLoad("/teacher/classes");
  const [adding, setAdding] = useState(false);
  const { busy, save, messages } = useSave();
  const options = (classes.data?.classes || []).flatMap((k: any) => k.subjects.map((s: any) => ({ key: `${k.id}|${s.id}`, label: `${k.name}: ${s.name}` })));
  const list: any[] = from.data?.assignments || [];
  const add = async (values: any, where: string) => {
    const [classId, subjectId] = where.split("|");
    if (await save("/teacher/assignments", "POST", { ...values, classId, subjectId }, "The homework is set. Parents can see it now.")) { setAdding(false); from.reload(); }
  };
  return (
    <div className="space-y-5">
      <PageTitle title="Assignments">Homework for your classes. Parents see it at once.</PageTitle>
      {messages}
      <Loaded from={classes} empty={!options.length && "You can set homework once the school has assigned a class and subject to you."}>
        {adding ? <AssignmentForm options={options} busy={busy} onSend={add} onCancel={() => setAdding(false)} /> : <Button onClick={() => setAdding(true)}>Set homework</Button>}
      </Loaded>
      <Loaded from={from} empty={!list.length && "You have not set homework yet."}>
        <Card className="px-4 text-sm"><ul className="divide-y divide-border">{list.map((a) => <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><span><button className="text-left font-medium text-brand hover:underline" onClick={() => onOpen(a.id)}>{a.title}</button><span className="block text-text-muted">{[a.className, a.subjectName, a.dueDate && `due ${showDay(a.dueDate)}`].filter(Boolean).join(", ")}</span></span><span className="text-text-muted">{a.handedIn} of {a.learners} handed in</span></li>)}</ul></Card>
      </Loaded>
    </div>
  );
}

function AssignmentForm({ options, first, busy, onSend, onCancel }: { options?: { key: string; label: string }[]; first?: any; busy: boolean; onSend: (values: any, where: string) => void; onCancel: () => void }) {
  const [where, setWhere] = useState(options?.[0]?.key || "");
  const [title, setTitle] = useState(first?.title || "");
  const [description, setDescription] = useState(first?.description || "");
  const [dueDate, setDueDate] = useState(first?.dueDate?.slice(0, 10) || "");
  const [maxScore, setMaxScore] = useState(first?.maxScore ? String(first.maxScore) : "");
  return (
    <Card className="p-5 text-sm">
      <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); onSend({ title, description, dueDate, maxScore: maxScore ? Number(maxScore) : null }, where); }}>
        {options && <label className="block font-medium text-text">Class and subject<select className={SELECT} value={where} onChange={(e) => setWhere(e.target.value)}>{options.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}</select></label>}
        <label className="block font-medium text-text">Title<Input className="mt-1" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required /></label>
        <label className="block font-medium text-text">Instructions<textarea className={SELECT} rows={4} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} /></label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block font-medium text-text">Due on<Input type="date" className="mt-1" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required /></label>
          <label className="block font-medium text-text">Highest mark (optional)<Input type="number" className="mt-1" min={1} max={1000} step="any" value={maxScore} onChange={(e) => setMaxScore(e.target.value)} /></label>
        </div>
        <div className="flex gap-2"><Button disabled={busy}>Save</Button><Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button></div>
      </form>
    </Card>
  );
}

type Work = { handedIn: boolean; score: string; feedback: string };
function Assignment({ id, onClose }: { id: string; onClose: () => void }) {
  const from = useLoad(`/teacher/assignments/${encodeURIComponent(id)}`);
  const [work, setWork] = useState<Record<string, Work>>({});
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const { busy, save, messages } = useSave();
  useEffect(() => { if (from.data) setWork(Object.fromEntries(from.data.learners.map((l: any) => [l.id, { handedIn: l.handedIn, score: l.score ?? "", feedback: l.feedback || "" }]))); }, [from.data]);
  const a = from.data?.assignment;
  const learners: any[] = from.data?.learners || [];
  const change = (key: string, part: Partial<Work>) => setWork((w) => ({ ...w, [key]: { ...w[key], ...part } }));
  const path = `/teacher/assignments/${encodeURIComponent(id)}`;
  const saveMarks = async (e: FormEvent) => {
    e.preventDefault();
    const records = learners.map((l) => { const w = work[l.id]; return { studentId: l.id, handedIn: w.handedIn, score: w.handedIn && w.score !== "" ? Number(w.score) : null, feedback: w.handedIn ? w.feedback : null }; });
    if (await save(`${path}/marks`, "POST", { records }, "Saved.")) from.reload();
  };
  return (
    <div className="space-y-5">
      <button className="text-sm font-medium text-brand hover:underline" onClick={onClose}>All homework</button>
      {messages}
      <Loaded from={from}>
        {a && (editing ? <AssignmentForm first={a} busy={busy} onCancel={() => setEditing(false)} onSend={async (values) => { if (await save(path, "PUT", values, "The homework was changed.")) { setEditing(false); from.reload(); } }} /> : (
          <Card className="p-5 text-sm">
            <h1 className="text-xl font-bold text-text">{a.title}</h1>
            <p className="text-text-muted">{[a.className, a.subjectName, a.dueDate && `due ${showDay(a.dueDate)}`, a.maxScore && `highest mark ${a.maxScore}`].filter(Boolean).join(", ")}</p>
            {a.description && <p className="mt-3 whitespace-pre-wrap break-words">{a.description}</p>}
            {removing ? (
              <div className="mt-4 rounded-lg bg-muted p-3"><p>Delete this homework? Parents will no longer see it.</p><div className="mt-2 flex gap-2"><Button size="sm" disabled={busy} onClick={async () => { if (await save(path, "DELETE", undefined, "")) onClose(); else setRemoving(false); }}>Delete</Button><Button size="sm" variant="secondary" onClick={() => setRemoving(false)}>Keep</Button></div></div>
            ) : <div className="mt-4 flex gap-2"><Button size="sm" variant="secondary" onClick={() => setEditing(true)}>Change</Button><Button size="sm" variant="secondary" onClick={() => setRemoving(true)}>Delete</Button></div>}
          </Card>
        ))}
        {learners.length === 0 ? <p className="text-sm text-text-muted">This class has no learners yet.</p> : (
          <form onSubmit={(e) => void saveMarks(e)} className="space-y-4">
            <Card className="px-4 text-sm"><ul className="divide-y divide-border">{learners.map((l) => { const w = work[l.id]; const name = `${l.firstName} ${l.lastName}`; return w && (
              <li key={l.id} className="space-y-2 py-3">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <label className="flex min-w-0 flex-1 items-center gap-2 font-medium text-text"><input type="checkbox" checked={w.handedIn} disabled={!!l.content} onChange={(e) => change(l.id, { handedIn: e.target.checked })} />{l.lastName}, {l.firstName}</label>
                  {w.handedIn && <><Input type="number" aria-label={`Mark for ${name}`} placeholder="Mark" className="!w-24" min={0} max={a?.maxScore || undefined} step="any" value={w.score} onChange={(e) => change(l.id, { score: e.target.value })} /><Input aria-label={`Comment for ${name}`} placeholder="Comment" className="sm:!w-64" maxLength={1000} value={w.feedback} onChange={(e) => change(l.id, { feedback: e.target.value })} /></>}
                </div>
                {l.content && <p className="whitespace-pre-wrap break-words rounded-lg bg-muted p-2">{l.content}</p>}
              </li>
            ); })}</ul></Card>
            <Button disabled={busy}>Save</Button>
          </form>
        )}
      </Loaded>
    </div>
  );
}
