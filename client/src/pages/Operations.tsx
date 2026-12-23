import { useEffect, useState } from "react";
import { api, apiAllowed } from "../lib/api";
import Card from "../components/ui/Card";
import Button from "../components/ui/Button";
import Input from "../components/ui/Input";

export default function Operations() {
  const [tab, setTab] = useState<"library"|"discipline"|"welfare"|"prefects">("library");
  const [sections, setSections] = useState<any[]>([]);
  const [books, setBooks] = useState<any[]>([]);
  const [incidents, setIncidents] = useState<any[]>([]);
  const [referrals, setReferrals] = useState<any[]>([]);
  const [prefects, setPrefects] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [error, setError] = useState("");

  const [secName, setSecName] = useState("");
  const [bookTitle, setBookTitle] = useState("");
  const [bookAuthor, setBookAuthor] = useState("");
  const [incStudent, setIncStudent] = useState("");
  const [incType, setIncType] = useState("");
  const [incDesc, setIncDesc] = useState("");
  const [refStudent, setRefStudent] = useState("");
  const [refCat, setRefCat] = useState("counselling");
  const [refSummary, setRefSummary] = useState("");
  const [prefStudent, setPrefStudent] = useState("");
  const [prefPos, setPrefPos] = useState("");

  const load = async () => {
    try {
      const [s, b, d, w, p, st] = await Promise.all([
        apiAllowed("/ops/library/sections"), apiAllowed("/ops/library/books"), apiAllowed("/ops/discipline"),
        apiAllowed("/ops/welfare"), apiAllowed("/ops/prefects"), apiAllowed("/students"),
      ]);
      setSections(s.sections || []); setBooks(b.books || []); setIncidents(d.incidents || []);
      setReferrals(w.referrals || []); setPrefects(p.prefects || []); setStudents(st.students || []);
    } catch (e: any) { setError(e.message); }
  };
  useEffect(() => { load(); }, []);

  const createSection = async () => { if (!secName) return; await api("/ops/library/sections", { method: "POST", body: JSON.stringify({ name: secName }) }); setSecName(""); load(); };
  const createBook = async () => { if (!bookTitle) return; await api("/ops/library/books", { method: "POST", body: JSON.stringify({ title: bookTitle, author: bookAuthor }) }); setBookTitle(""); setBookAuthor(""); load(); };
  const createIncident = async () => { if (!incStudent || !incType) return; await api("/ops/discipline", { method: "POST", body: JSON.stringify({ studentId: incStudent, incidentType: incType, description: incDesc }) }); setIncType(""); setIncDesc(""); load(); };
  const createReferral = async () => { if (!refStudent) return; await api("/ops/welfare", { method: "POST", body: JSON.stringify({ studentId: refStudent, category: refCat, summary: refSummary }) }); setRefSummary(""); load(); };
  const createPrefect = async () => { if (!prefStudent || !prefPos) return; await api("/ops/prefects", { method: "POST", body: JSON.stringify({ studentId: prefStudent, position: prefPos }) }); setPrefPos(""); load(); };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-text">School Operations</h1>
      {error && <div className="text-red-600 text-sm">{error}</div>}
      <div className="flex gap-2 flex-wrap">
        {(["library","discipline","welfare","prefects"] as const).map(k => (
          <button key={k} onClick={() => setTab(k)} className={`px-3 py-1.5 rounded-lg text-sm font-medium ${tab===k ? "bg-brand text-white" : "bg-white border border-border"}`}>{k.charAt(0).toUpperCase()+k.slice(1)}</button>
        ))}
      </div>

      {tab === "library" && (
        <Card>
          <h2 className="font-semibold mb-3">Library</h2>
          <div className="flex gap-2 mb-3"><Input value={secName} onChange={e=>setSecName(e.target.value)} placeholder="Section name" /><Button onClick={createSection}>Add section</Button></div>
          <div className="flex gap-2 mb-3"><Input value={bookTitle} onChange={e=>setBookTitle(e.target.value)} placeholder="Book title" /><Input value={bookAuthor} onChange={e=>setBookAuthor(e.target.value)} placeholder="Author" /><Button onClick={createBook}>Add book</Button></div>
          <p className="text-sm text-text-muted mb-2">Sections: {sections.map((s:any)=>s.name).join(", ") || "none"}</p>
          <ul className="text-sm space-y-1">{books.map((b:any)=><li key={b.id} className="py-1 border-b border-border last:border-0">{b.title} {b.author?`— ${b.author}`:""}</li>)}{books.length===0 && <li className="text-text-muted">No books yet.</li>}</ul>
        </Card>
      )}

      {tab === "discipline" && (
        <Card>
          <h2 className="font-semibold mb-3">Discipline Incidents</h2>
          <div className="flex gap-2 flex-wrap mb-3">
            <select className="border border-border rounded-lg px-3 py-2 text-sm" value={incStudent} onChange={e=>setIncStudent(e.target.value)}>
              <option value="">Student</option>{students.map((s:any)=><option key={s.id} value={s.id}>{s.first_name} {s.last_name}</option>)}
            </select>
            <Input value={incType} onChange={e=>setIncType(e.target.value)} placeholder="Incident type" />
            <Input value={incDesc} onChange={e=>setIncDesc(e.target.value)} placeholder="Description" />
            <Button onClick={createIncident}>Report</Button>
          </div>
          <ul className="text-sm space-y-1">{incidents.map((i:any)=><li key={i.id} className="py-1 border-b border-border last:border-0">{i.first_name} {i.last_name} — {i.incident_type} [{i.severity}/{i.status}]</li>)}{incidents.length===0 && <li className="text-text-muted">No incidents.</li>}</ul>
        </Card>
      )}

      {tab === "welfare" && (
        <Card>
          <h2 className="font-semibold mb-3">Welfare Referrals</h2>
          <div className="flex gap-2 flex-wrap mb-3">
            <select className="border border-border rounded-lg px-3 py-2 text-sm" value={refStudent} onChange={e=>setRefStudent(e.target.value)}>
              <option value="">Student</option>{students.map((s:any)=><option key={s.id} value={s.id}>{s.first_name} {s.last_name}</option>)}
            </select>
            <select className="border border-border rounded-lg px-3 py-2 text-sm" value={refCat} onChange={e=>setRefCat(e.target.value)}>
              <option value="counselling">Counselling</option><option value="health">Health</option><option value="safeguarding">Safeguarding</option><option value="academic">Academic</option>
            </select>
            <Input value={refSummary} onChange={e=>setRefSummary(e.target.value)} placeholder="Summary" />
            <Button onClick={createReferral}>Refer</Button>
          </div>
          <ul className="text-sm space-y-1">{referrals.map((r:any)=><li key={r.id} className="py-1 border-b border-border last:border-0">{r.first_name} {r.last_name} — {r.category} [{r.status}]</li>)}{referrals.length===0 && <li className="text-text-muted">No referrals.</li>}</ul>
        </Card>
      )}

      {tab === "prefects" && (
        <Card>
          <h2 className="font-semibold mb-3">Prefect Appointments</h2>
          <div className="flex gap-2 flex-wrap mb-3">
            <select className="border border-border rounded-lg px-3 py-2 text-sm" value={prefStudent} onChange={e=>setPrefStudent(e.target.value)}>
              <option value="">Student</option>{students.map((s:any)=><option key={s.id} value={s.id}>{s.first_name} {s.last_name}</option>)}
            </select>
            <Input value={prefPos} onChange={e=>setPrefPos(e.target.value)} placeholder="Position" />
            <Button onClick={createPrefect}>Appoint</Button>
          </div>
          <ul className="text-sm space-y-1">{prefects.map((p:any)=><li key={p.id} className="py-1 border-b border-border last:border-0">{p.first_name} {p.last_name} — {p.position} [{p.status}]</li>)}{prefects.length===0 && <li className="text-text-muted">No prefects.</li>}</ul>
        </Card>
      )}
    </div>
  );
}