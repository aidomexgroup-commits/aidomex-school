import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { MeasuringChoice } from "../components/Measuring";

const DOCS = [
  { id: "terms", title: "Terms and Conditions" },
  { id: "privacy", title: "Privacy Policy" },
  { id: "service_agreement", title: "School Service Agreement" },
  { id: "dpa", title: "Data Processing Agreement" },
  { id: "acceptable_use", title: "Acceptable Use Policy" },
  { id: "child_data", title: "Child and Learner Data Protection Notice" },
  { id: "cookie", title: "Cookie Policy" },
  { id: "support", title: "Support and Service Availability Policy" },
];

function renderMarkdown(md: string) {
  const lines = md.replace(/\r/g, "").split("\n");
  const out: React.ReactNode[] = [];
  let list: string[] = [];
  let para: string[] = [];
  let key = 0;

  const flushPara = () => {
    if (para.length) {
      out.push(<p key={key++} className="text-sm leading-relaxed text-text-muted">{para.join(" ")}</p>);
      para = [];
    }
  };
  const flushList = () => {
    if (list.length) {
      out.push(
        <ul key={key++} className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-text-muted">
          {list.map((li, i) => <li key={i}>{li}</li>)}
        </ul>,
      );
      list = [];
    }
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (line.startsWith("### ")) {
      flushPara(); flushList();
      out.push(<h3 key={key++} className="mt-5 text-base font-semibold text-brand">{line.slice(4)}</h3>);
    } else if (line.startsWith("## ")) {
      flushPara(); flushList();
      out.push(<h2 key={key++} className="mt-7 text-lg font-bold text-brand">{line.slice(3)}</h2>);
    } else if (line.startsWith("# ")) {
      flushPara(); flushList();
      out.push(<h1 key={key++} className="text-2xl font-bold text-brand">{line.slice(2)}</h1>);
    } else if (line.startsWith("> ")) {
      flushPara(); flushList();
      out.push(<blockquote key={key++} className="rounded-lg border-l-4 border-gold bg-gold-soft px-4 py-3 text-sm text-text">{line.slice(2).replace(/\*\*/g, "")}</blockquote>);
    } else if (line.startsWith("- ")) {
      flushPara();
      list.push(line.slice(2).replace(/\*\*/g, ""));
    } else if (line.trim() === "") {
      flushPara(); flushList();
    } else {
      flushList();
      para.push(line.replace(/\*\*/g, ""));
    }
  }
  flushPara(); flushList();
  return out;
}

export default function LegalPage() {
  const { docId } = useParams<{ docId: string }>();
  const current = DOCS.find((d) => d.id === docId);
  const [content, setContent] = useState("");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!current) { setErr("Document not found."); setLoading(false); return; }
    setLoading(true);
    fetch(`/legal/${current.id}.md`)
      .then((r) => { if (!r.ok) throw new Error("Document not found."); return r.text(); })
      .then((t) => { setContent(t); setErr(""); })
      .catch((e: any) => setErr(e.message || "Could not load document."))
      .finally(() => setLoading(false));
  }, [docId]);

  return (
    <div className="min-h-screen bg-ivory">
      <header className="border-b border-border bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
          <Link to="/" className="text-xl font-bold text-brand">BIG SCHOOLS</Link>
          <div className="flex gap-4 text-sm">
            <Link to="/schools" className="text-text-muted hover:text-brand">Find a School</Link>
            <Link to="/login" className="text-text-muted hover:text-brand">Login</Link>
          </div>
        </div>
      </header>
      <main className="mx-auto grid max-w-6xl gap-6 px-4 py-8 lg:grid-cols-[240px_1fr]">
        <aside className="h-fit rounded-[var(--radius-card)] border border-border bg-white p-4">
          <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-text-muted">Legal documents</h2>
          <nav className="space-y-1">
            {DOCS.map((d) => (
              <Link
                key={d.id}
                to={`/legal/${d.id}`}
                className={`block rounded-lg px-2.5 py-2 text-sm ${d.id === docId ? "bg-brand-soft font-semibold text-brand" : "text-text-muted hover:bg-muted"}`}
              >
                {d.title}
              </Link>
            ))}
          </nav>
        </aside>
        <article className="rounded-[var(--radius-card)] border border-border bg-white p-6 shadow-[var(--shadow-card)] md:p-10">
          {loading ? (
            <p className="text-text-muted">Loading document…</p>
          ) : err ? (
            <p className="text-red-600">{err}</p>
          ) : (
            <>
              {docId === "cookie" && <MeasuringChoice />}
              <div className="space-y-4">{renderMarkdown(content)}</div>
              <div className="mt-8 border-t border-border pt-4 text-sm">
                <a href={`/legal/${current?.id}.md`} download className="text-brand hover:underline">Download this document (.md)</a>
                <p className="mt-2 text-xs text-text-muted">
                  BIG SCHOOLS is a product of Aidomex Group Ltd · info@bigschools.space
                </p>
              </div>
            </>
          )}
        </article>
      </main>
    </div>
  );
}
