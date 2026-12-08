import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "../lib/api";
import Card from "../components/ui/Card";

export default function ReportCard() {
  const { id } = useParams();
  const print = () => { if (id) window.open(`/api/grading/report-cards/${id}/html`, "_blank"); };
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!id) return;
    api(`/grading/report-cards/${id}/data`).then(setData).catch(e => setError(e.message));
  }, [id]);

  if (error) return <div className="text-red-600 text-sm">{error}</div>;
  if (!data) return <Card><p className="text-text-muted text-sm">Loading…</p></Card>;

  const rc = data.reportCard;
  return (
    <div className="space-y-6 max-w-3xl mx-auto">
      <div className="text-center">
        <h1 className="text-2xl font-bold text-text">{rc?.first_name} {rc?.last_name}</h1>
        <p className="text-text-muted text-sm">{rc?.class_name} · {rc?.status}</p>
        <button onClick={print} className="mt-2 px-3 py-1.5 rounded-lg bg-brand text-white text-sm">Print / Save as PDF</button>
      </div>
      <Card>
        <h2 className="font-semibold mb-2">Assessments</h2>
        <table className="w-full text-sm">
          <thead><tr className="border-b border-border"><th className="text-left py-1">Assessment</th><th className="text-right py-1">Mark</th><th className="text-right py-1">%</th><th className="text-right py-1">Grade</th></tr></thead>
          <tbody>
            {data.assessments.map((a:any, i:number) => (
              <tr key={i} className="border-b border-border last:border-0">
                <td className="py-1">{a.title}</td>
                <td className="text-right py-1">{a.raw_mark ?? "—"}</td>
                <td className="text-right py-1">{a.percentage != null ? a.percentage.toFixed(1) : "—"}</td>
                <td className="text-right py-1">{a.grade ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card>
        <h2 className="font-semibold mb-2">Competency Evidence</h2>
        <ul className="text-sm space-y-1">
          {data.competencyEvidence.map((e:any) => <li key={e.id} className="py-1 border-b border-border last:border-0">{e.outcome_description || e.outcome_id} — {e.rating || "—"} ({e.evidence_type})</li>)}
          {data.competencyEvidence.length===0 && <li className="text-text-muted">No competency evidence.</li>}
        </ul>
      </Card>
      <Card>
        <h2 className="font-semibold mb-2">Attendance</h2>
        <p className="text-sm">Present {data.attendance?.present || 0} of {data.attendance?.total || 0}</p>
      </Card>
    </div>
  );
}