import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import { Loaded, PageTitle, useLoad } from "../lib/load";
import { friendlyError } from "../lib/nextPath";
import { saveToDevice } from "../lib/support";

/** For a family the server answers only with a published report card of an approved child. */
export default function ReportCard({ family = false }: { family?: boolean }) {
  const { id = "" } = useParams();
  const base = family ? `/portal/reports/${encodeURIComponent(id)}` : `/grading/report-cards/${encodeURIComponent(id)}`;
  const from = useLoad(family ? base : `${base}/data`);
  const [error, setError] = useState("");
  const d = from.data, rc = d?.reportCard;
  const save = async () => { setError(""); try { await saveToDevice(`${base}/pdf`, "report-card.pdf"); } catch (e) { setError(friendlyError(e)); } };
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link to={family ? `/parent/reports${rc ? `?child=${rc.student_id}` : ""}` : "/grading?tab=reports"} className="text-sm font-medium text-brand hover:underline">All report cards</Link>
      <Loaded from={from}>
        {d && (
          <>
            <div className="flex flex-wrap items-start justify-between gap-3"><PageTitle title={`${rc.first_name} ${rc.last_name}`}>{[rc.class_name, rc.term_name, !family && rc.status !== "published" && "not published"].filter(Boolean).join(", ")}</PageTitle><Button onClick={() => void save()}>Save as PDF</Button></div>
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            <Card className="p-5 text-sm">
              <h2 className="font-semibold text-text">Marks</h2>
              {d.assessments.length === 0 ? <p className="mt-2 text-text-muted">No marks {family ? "are published" : "belong to this class and term"} yet.</p> : (
                <ul className="mt-2 divide-y divide-border">{d.assessments.map((a: any) => (
                  <li key={a.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2"><span><span className="font-medium text-text">{a.subject_name || a.title}</span>{a.subject_name && <span className="block text-text-muted">{a.title}</span>}{a.teacher_comment && <span className="block break-words text-text-muted">{a.teacher_comment}</span>}</span><span className="text-right font-medium text-text">{a.raw_mark == null ? "No mark" : `${a.raw_mark} of ${a.max_marks}`}{a.grade && <span className="block">Grade {a.grade}</span>}</span></li>
                ))}</ul>
              )}
            </Card>
            {d.competencyEvidence.length > 0 && <Card className="p-5 text-sm"><h2 className="font-semibold text-text">Skills</h2><ul className="mt-2 divide-y divide-border">{d.competencyEvidence.map((e: any) => <li key={e.id} className="flex justify-between gap-3 py-2"><span>{e.outcome_description || e.outcome_id}</span><span className="font-medium">{e.rating || "Not rated"}</span></li>)}</ul></Card>}
            <Card className="p-5 text-sm"><h2 className="font-semibold text-text">Attendance</h2><p className="mt-2">{d.attendance.total ? `At school on ${d.attendance.present} of ${d.attendance.total} recorded days.` : "No attendance is recorded."}</p></Card>
          </>
        )}
      </Loaded>
    </div>
  );
}
