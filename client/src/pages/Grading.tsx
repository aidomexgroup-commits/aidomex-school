import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import ReasonForm from "../components/ReasonForm";
import Badge from "../components/ui/Badge";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import { Loaded, PageTitle, SELECT, showDay, useLoad, useSave } from "../lib/load";

const KINDS: Record<string, string> = { continuous: "Continuous", midterm: "Midterm", endterm: "End of term", mock: "Mock", practical: "Practical", oral: "Oral", project: "Project" };
const STATUS: Record<string, { label: string; tone: "neutral" | "brand" | "success" | "warning" }> = {
  draft: { label: "Being entered", tone: "neutral" }, open: { label: "Being entered", tone: "neutral" }, submitted: { label: "Sent to the school", tone: "warning" }, closed: { label: "Closed", tone: "neutral" },
  approved: { label: "Approved", tone: "brand" }, published: { label: "Published", tone: "success" }, corrected: { label: "Corrected", tone: "brand" },
};
const State = ({ status }: { status: string }) => <Badge tone={STATUS[status]?.tone || "neutral"}>{STATUS[status]?.label || status}</Badge>;

/** Used by teachers for their classes and by the school leadership for all of them. */
export default function Grading({ teacher = false }: { teacher?: boolean }) {
  const [params, setParams] = useSearchParams();
  const open = params.get("open");
  const tab = params.get("tab") === "reports" && !teacher ? "reports" : "marks";
  if (open) return <Sheet key={open} id={open} onClose={() => setParams({})} />;
  return (
    <div className="space-y-5">
      <PageTitle title={teacher ? "Assessments" : "Grading"}>{teacher ? "Enter marks for your classes and send them to the school. Published marks change only through a correction by the school." : "Check and publish marks, then prepare report cards."}</PageTitle>
      {!teacher && <div className="flex flex-wrap gap-2" role="group" aria-label="Sections">{[["marks", "Assessments"], ["reports", "Report cards"]].map(([key, label]) => <button key={key} aria-pressed={tab === key} onClick={() => setParams(key === "marks" ? {} : { tab: key })} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${tab === key ? "bg-brand text-white" : "border border-border bg-white text-text hover:text-brand"}`}>{label}</button>)}</div>}
      {tab === "reports" ? <ReportCards /> : <Assessments teacher={teacher} onOpen={(id) => setParams({ open: id })} />}
    </div>
  );
}

function Assessments({ teacher, onOpen }: { teacher: boolean; onOpen: (id: string) => void }) {
  const from = useLoad("/grading/assessments");
  const [adding, setAdding] = useState(false);
  const list: any[] = (from.data?.assessments || []).filter((a: any) => !teacher || a.mine);
  return (
    <>
      {adding ? <NewAssessment teacher={teacher} onCancel={() => setAdding(false)} onDone={(id) => { setAdding(false); onOpen(id); }} /> : <Button onClick={() => setAdding(true)}>New assessment</Button>}
      <Loaded from={from} empty={!list.length && "There are no assessments yet."}>
        <Card className="px-4 text-sm"><ul className="divide-y divide-border">{list.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
            <span><button className="text-left font-medium text-brand hover:underline" onClick={() => onOpen(a.id)}>{a.title}</button><span className="block text-text-muted">{[a.class_name, a.subject_name, a.term_name, KINDS[a.category] || a.category].filter(Boolean).join(", ")}</span></span>
            <span className="flex items-center gap-3"><span className="text-text-muted">{a.class_id ? `${a.marked} of ${a.learners} marked` : `${a.marked} marked`}</span><State status={a.status} /></span>
          </li>
        ))}</ul></Card>
      </Loaded>
    </>
  );
}

function NewAssessment({ teacher, onDone, onCancel }: { teacher: boolean; onDone: (id: string) => void; onCancel: () => void }) {
  const mine = useLoad(teacher ? "/teacher/classes" : null);
  const allClasses = useLoad(teacher ? null : "/school/classes");
  const allSubjects = useLoad(teacher ? null : "/school/subjects");
  const terms = useLoad("/school/terms");
  const [v, setV] = useState({ title: "", category: "continuous", maxMarks: "100", classId: "", subjectId: "", termId: "" });
  const { busy, save, messages } = useSave();
  const classes: any[] = teacher ? (mine.data?.classes || []).filter((k: any) => k.subjects.length) : allClasses.data?.classes || [];
  const subjects: any[] = teacher ? classes.find((k) => k.id === v.classId)?.subjects || [] : allSubjects.data?.subjects || [];
  const set = (part: Partial<typeof v>) => setV((x) => ({ ...x, ...part }));
  const source = teacher ? mine : allClasses.data ? allSubjects : allClasses;
  return (
    <Card className="p-5 text-sm">
      <Loaded from={source} empty={!classes.length && (teacher ? "The school has not assigned a class and subject to you yet." : "Add a class first.")}>
        <form className="space-y-4" onSubmit={async (e: FormEvent) => { e.preventDefault(); const r = await save("/grading/assessments", "POST", { ...v, termId: v.termId || undefined, maxMarks: Number(v.maxMarks) }, ""); if (r?.id) onDone(r.id); }}>
          {messages}
          <label className="block font-medium text-text">Title<Input className="mt-1" value={v.title} onChange={(e) => set({ title: e.target.value })} maxLength={200} required /></label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block font-medium text-text">Class<select className={SELECT} value={v.classId} required onChange={(e) => set({ classId: e.target.value, ...(teacher ? { subjectId: "" } : {}) })}><option value="">Choose</option>{classes.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
            <label className="block font-medium text-text">Subject<select className={SELECT} value={v.subjectId} required onChange={(e) => set({ subjectId: e.target.value })}><option value="">Choose</option>{subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <label className="block font-medium text-text">Term<select className={SELECT} value={v.termId} onChange={(e) => set({ termId: e.target.value })}><option value="">No term</option>{(terms.data?.terms || []).map((t: any) => <option key={t.id} value={t.id}>{t.name}, {t.year_name}</option>)}</select></label>
            <label className="block font-medium text-text">Kind<select className={SELECT} value={v.category} onChange={(e) => set({ category: e.target.value })}>{Object.entries(KINDS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
            <label className="block font-medium text-text">Highest mark<Input type="number" className="mt-1" min={1} max={1000} step="any" value={v.maxMarks} onChange={(e) => set({ maxMarks: e.target.value })} required /></label>
          </div>
          <p className="text-text-muted">A report card shows the assessments of its class and term.</p>
          <div className="flex gap-2"><Button disabled={busy}>Save</Button><Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button></div>
        </form>
      </Loaded>
    </Card>
  );
}

type Row = { mark: string; grade: string; comment: string };
const LOCKED = ["approved", "published", "corrected"];
function Sheet({ id, onClose }: { id: string; onClose: () => void }) {
  const from = useLoad(`/grading/assessments/${encodeURIComponent(id)}/sheet`);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [changed, setChanged] = useState(false);
  const [ask, setAsk] = useState<"submitted" | "approved" | "published" | null>(null);
  const [fixing, setFixing] = useState<string | null>(null);
  const { busy, save, messages, clear } = useSave();
  useEffect(() => { if (from.data) { setRows(Object.fromEntries(from.data.learners.map((l: any) => [l.id, { mark: l.raw_mark ?? "", grade: l.grade || "", comment: l.teacher_comment || "" }]))); setChanged(false); } }, [from.data]);
  const d = from.data, a = d?.assessment;
  const learners: any[] = d?.learners || [];
  const locked = (l: any) => !d?.editable || LOCKED.includes(l.status);
  const set = (key: string, part: Partial<Row>) => { clear(); setChanged(true); setRows((r) => ({ ...r, [key]: { ...r[key], ...part } })); };
  const open = learners.filter((l) => !locked(l));
  const missing = learners.filter((l) => (rows[l.id]?.mark ?? "") === "").length;
  const store = (status: string) => save("/grading/results", "POST", {
    assessmentId: id, records: open.map((l) => { const r = rows[l.id]; return { studentId: l.id, rawMark: r.mark === "" ? null : Number(r.mark), grade: r.grade.trim() || null, comment: r.comment.trim() || null, status }; }),
  }, "The marks are saved.");
  const move = async (status: string, done: string) => {
    setAsk(null);
    if (d.editable && open.length && !(await store("submitted"))) return;
    if (await save(`/grading/assessments/${encodeURIComponent(id)}/status`, "PUT", { status }, done)) from.reload();
  };
  const ASK: Record<string, [string, string]> = {
    submitted: ["Send these marks to the school? You can still change them until the school approves them.", "The marks were sent to the school."],
    approved: ["Approve these marks? After that they change only through a correction with a reason.", "The marks are approved."],
    published: ["Publish these marks? Parents see them on published report cards, and they change only through a correction with a reason.", "The marks are published."],
  };
  return (
    <div className="space-y-5">
      <button className="text-sm font-medium text-brand hover:underline" onClick={onClose}>All assessments</button>
      <Loaded from={from}>
        {a && (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <PageTitle title={a.title}>{[a.class_name, a.subject_name, a.term_name, `highest mark ${a.max_marks}`].filter(Boolean).join(", ")}</PageTitle><State status={a.status} />
            </div>
            {messages}
            {LOCKED.includes(a.status) && !d.canPublish && <p className="rounded-lg border border-border bg-white p-3 text-sm text-text">These marks are locked. If one is wrong, ask a school administrator to correct it. They write the reason, and both values are kept.</p>}
            {learners.length === 0 ? <p className="text-sm text-text-muted">This class has no learners yet.</p> : (
              <form className="space-y-4" onSubmit={async (e: FormEvent) => { e.preventDefault(); if (await store("draft")) from.reload(); }}>
                <Card className="px-4 text-sm"><ul className="divide-y divide-border">{learners.map((l) => { const r = rows[l.id]; const name = `${l.first_name} ${l.last_name}`; return r && (
                  <li key={l.id} className="py-3">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                      <span className="w-full font-medium text-text sm:w-48">{l.last_name}, {l.first_name}</span>
                      {locked(l) ? (
                        <>
                          <span>{l.raw_mark == null ? "No mark" : `${l.raw_mark} of ${a.max_marks}`}</span>{l.grade && <span>Grade {l.grade}</span>}{l.teacher_comment && <span className="break-words text-text-muted">{l.teacher_comment}</span>}{l.status === "corrected" && <State status="corrected" />}
                          {d.canPublish && l.result_id && LOCKED.includes(l.status) && fixing !== l.id && <button type="button" className="ml-auto font-medium text-brand hover:underline" onClick={() => { clear(); setFixing(l.id); }}>Correct</button>}
                        </>
                      ) : (
                        <>
                          <Input type="number" aria-label={`Mark for ${name}`} placeholder="Mark" className="!w-24" min={0} max={a.max_marks} step="any" value={r.mark} onChange={(e) => set(l.id, { mark: e.target.value })} />
                          <Input aria-label={`Grade for ${name}`} placeholder="Grade" className="!w-20" maxLength={10} value={r.grade} onChange={(e) => set(l.id, { grade: e.target.value })} />
                          <Input aria-label={`Comment for ${name}`} placeholder="Comment" className="sm:!w-64" maxLength={500} value={r.comment} onChange={(e) => set(l.id, { comment: e.target.value })} />
                        </>
                      )}
                    </div>
                  </li>
                ); })}</ul></Card>
                {d.editable && open.length > 0 && !ask && <Button disabled={busy}>Save marks</Button>}
              </form>
            )}
            {fixing && <Correction key={fixing} learner={learners.find((l) => l.id === fixing)} max={a.max_marks} busy={busy} onCancel={() => setFixing(null)} onSend={async (resultId, body) => { if (await save(`/grading/results/${resultId}/correct`, "POST", body, "The mark is corrected. The old value is kept.")) { setFixing(null); from.reload(); } }} />}
            {learners.length > 0 && (ask ? (
              <Card className="p-4 text-sm"><p>{ASK[ask][0]}{missing > 0 && <strong className="block">{missing} {missing === 1 ? "learner has" : "learners have"} no mark.</strong>}</p><div className="mt-3 flex gap-2"><Button size="sm" disabled={busy} onClick={() => void move(ask, ASK[ask][1])}>Confirm</Button><Button size="sm" variant="secondary" onClick={() => setAsk(null)}>Cancel</Button></div></Card>
            ) : (
              <div className="flex flex-wrap gap-2">
                {d.editable && !d.canPublish && (a.status !== "submitted" || changed) && <Button variant="secondary" disabled={busy} onClick={() => setAsk("submitted")}>Send to the school</Button>}
                {d.canPublish && !LOCKED.includes(a.status) && <Button variant="secondary" disabled={busy} onClick={() => setAsk("approved")}>Approve</Button>}
                {d.canPublish && a.status !== "published" && <Button variant="secondary" disabled={busy} onClick={() => setAsk("published")}>Publish</Button>}
              </div>
            ))}
          </>
        )}
      </Loaded>
    </div>
  );
}

function Correction({ learner, max, busy, onSend, onCancel }: { learner: any; max: number; busy: boolean; onSend: (resultId: string, body: object) => void; onCancel: () => void }) {
  const [mark, setMark] = useState(String(learner.raw_mark ?? ""));
  const [grade, setGrade] = useState(learner.grade || "");
  return (
    <Card className="p-4 text-sm">
      <h2 className="font-semibold text-text">Correct the mark of {learner.first_name} {learner.last_name}</h2>
      <ReasonForm label="Reason. It is kept with the old and the new mark." busy={busy} onCancel={onCancel} onSend={(reason) => onSend(learner.result_id, { rawMark: mark === "" ? null : Number(mark), grade: grade.trim() || null, reason })}>
        <div className="mb-3 flex gap-3"><label className="font-medium text-text">New mark<Input type="number" className="mt-1" min={0} max={max} step="any" value={mark} onChange={(e) => setMark(e.target.value)} /></label><label className="font-medium text-text">Grade<Input className="mt-1" maxLength={10} value={grade} onChange={(e) => setGrade(e.target.value)} /></label></div>
      </ReasonForm>
    </Card>
  );
}

function ReportCards() {
  const classes = useLoad("/school/classes");
  const terms = useLoad("/school/terms");
  const [classId, setClassId] = useState("");
  const [termId, setTermId] = useState("");
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState(false);
  const cards = useLoad(classId ? `/grading/report-cards?classId=${encodeURIComponent(classId)}&termId=${encodeURIComponent(termId || "none")}` : null);
  const { busy, save, messages, clear } = useSave();
  const list: any[] = cards.data?.reportCards || [];
  const waiting = list.filter((r) => r.status !== "published").length;
  const cardsFor = (n: number) => `${n} report ${n === 1 ? "card" : "cards"}`;
  const act = async (action: "prepare" | "publish") => {
    setAsking(false);
    const r = await save("/grading/report-cards/class", "POST", { classId, termId: termId || null, action }, action === "prepare" ? "Report cards are ready to check." : "The report cards are published. Parents can see them now.");
    if (r) cards.reload();
  };
  const pick = (f: () => void) => { clear(); setAsking(false); f(); };
  return (
    <Loaded from={classes} empty={classes.data?.classes.length === 0 && "Add a class first."}>
      {messages}
      <div className="flex flex-wrap items-end gap-3 text-sm">
        <label className="w-full font-medium text-text sm:w-48">Class<select className={SELECT} value={classId} onChange={(e) => pick(() => setClassId(e.target.value))}><option value="">Choose</option>{(classes.data?.classes || []).map((k: any) => <option key={k.id} value={k.id}>{k.name}</option>)}</select></label>
        <label className="w-full font-medium text-text sm:w-56">Term<select className={SELECT} value={termId} onChange={(e) => pick(() => setTermId(e.target.value))}><option value="">No term</option>{(terms.data?.terms || []).map((t: any) => <option key={t.id} value={t.id}>{t.name}, {t.year_name}</option>)}</select></label>
        <Button variant="secondary" onClick={() => setAdding(!adding)}>Add a term</Button>
      </div>
      {adding && <NewTerm busy={busy} onCancel={() => setAdding(false)} onSend={async (v) => { const r = await save("/school/terms", "POST", v, "The term is added."); if (r?.id) { setAdding(false); terms.reload(); setTermId(r.id); } }} />}
      {!classId ? <p className="text-sm text-text-muted">Choose a class to see its report cards.</p> : (
        <Loaded from={cards}>
          <div className="flex flex-wrap gap-2"><Button variant={list.length ? "secondary" : "primary"} disabled={busy} onClick={() => void act("prepare")}>{list.length ? "Prepare missing report cards" : "Prepare report cards"}</Button>{waiting > 0 && !asking && <Button disabled={busy} onClick={() => setAsking(true)}>Publish {cardsFor(waiting)}</Button>}</div>
          {asking && <Card className="p-4 text-sm"><p>Publish {cardsFor(waiting)}? Parents see them at once. Marks that are not published yet are left out.</p><div className="mt-3 flex gap-2"><Button size="sm" disabled={busy} onClick={() => void act("publish")}>Confirm</Button><Button size="sm" variant="secondary" onClick={() => setAsking(false)}>Cancel</Button></div></Card>}
          {list.length === 0 ? <p className="text-sm text-text-muted">There are no report cards for this class and term yet.</p> : (
            <Card className="px-4 text-sm"><ul className="divide-y divide-border">{list.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><span><Link to={`/report-card/${r.id}`} className="font-medium text-brand hover:underline">{r.last_name}, {r.first_name}</Link><span className="block text-text-muted">{showDay(r.generated_at)}</span></span>
                <span className="flex items-center gap-3">{r.status === "published" ? <><Badge tone="success">Published</Badge><button className="font-medium text-brand hover:underline" disabled={busy} onClick={async () => { if (await save(`/grading/report-cards/${r.id}/status`, "PUT", { status: "draft" }, "The report card is hidden from parents.")) cards.reload(); }}>Take back</button></> : <Badge>Not published</Badge>}</span></li>
            ))}</ul></Card>
          )}
        </Loaded>
      )}
    </Loaded>
  );
}

function NewTerm({ busy, onSend, onCancel }: { busy: boolean; onSend: (v: object) => void; onCancel: () => void }) {
  const [v, setV] = useState({ name: "", startDate: "", endDate: "" });
  return (
    <Card className="p-4 text-sm">
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e: FormEvent) => { e.preventDefault(); onSend(v); }}>
        <label className="font-medium text-text">Name<Input className="mt-1" placeholder="Term 1" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} maxLength={60} required /></label>
        <label className="font-medium text-text">First day<Input type="date" className="mt-1" value={v.startDate} onChange={(e) => setV({ ...v, startDate: e.target.value })} required /></label>
        <label className="font-medium text-text">Last day<Input type="date" className="mt-1" value={v.endDate} onChange={(e) => setV({ ...v, endDate: e.target.value })} required /></label>
        <Button disabled={busy}>Save term</Button><Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
      </form>
    </Card>
  );
}
