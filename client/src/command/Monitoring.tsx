import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import Button from "../components/ui/Button";
import Card from "../components/ui/Card";
import Input from "../components/ui/Input";
import { api } from "../lib/api";
import { friendlyError } from "../lib/nextPath";
import { LoadState, useLoad, when } from "./pages";
import type { Me } from "./shared";

const seconds = (v: number | null) => (v === null ? "No data" : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
const share = (v: number | null) => (v === null ? "No data" : `${v}%`);
export const MEASURE: Record<string, { name: string; explain: string; show: (v: number | null) => string }> = {
  lcp: { name: "Main content shown", explain: "LCP, 75th percentile", show: seconds },
  inp: { name: "Reaction to a tap", explain: "INP, 75th percentile", show: seconds },
  errors: { name: "People who met an error", explain: "Share of measured people", show: share },
  api: { name: "Failed requests", explain: "Share of measured requests", show: share },
};
const RANGES: [string, string][] = [["24h", "24 hours"], ["7d", "7 days"], ["30d", "30 days"]];
const ERROR_TITLE = (e: any) => [e.name, e.message].filter(Boolean).join(": ");

export function Monitoring({ me }: { me: Me }) {
  const [params, setParams] = useSearchParams();
  const range = params.get("range") || "24h";
  const view = params.get("view");
  const { data, error, reload } = useLoad<any>(`/command/monitoring?range=${encodeURIComponent(range)}`);
  // "Live" means at most one minute old.
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === "visible") void reload(); }, 60_000); return () => clearInterval(t); }, [reload]);
  if (view === "settings" && me.role === "owner") return <Settings onBack={() => { setParams({ range }); void reload(); }} />;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-text">Monitoring</h1>
        {me.role === "owner" && <Button size="sm" variant="secondary" onClick={() => setParams({ range, view: "settings" })}>Settings and limits</Button>}
      </div>
      {!data ? <LoadState error={error} onRetry={() => void reload()} /> : (
        <>
          {error && <p role="alert" className="text-sm text-red-600">The newest numbers could not be loaded. {error}</p>}
          {!data.on && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Measuring is off, so no new data arrives. {me.role === "owner" ? "Update the policy texts first, then turn it on under Settings and limits." : "An owner can turn it on."}</p>}
          <Health data={data} />
          <ErrorSearch />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex gap-1" role="group" aria-label="Time range">
              {RANGES.map(([key, label]) => <button key={key} aria-pressed={range === key} onClick={() => setParams({ range: key })} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${range === key ? "bg-brand text-white" : "bg-white text-text hover:bg-brand-soft"}`}>{label}</button>)}
            </div>
            <p className="text-sm text-text-muted">{data.total ? `${data.total.views} page views by ${data.total.people} people since ${when(data.from)}.` : `No data since ${when(data.from)}.`} Only people who agreed are measured, and of them {data.samplePercent}%. A person counts once a day on each device.</p>
          </div>
          {data.total && <Details data={data} />}
          <Alerts alerts={data.alerts} />
        </>
      )}
    </div>
  );
}

function Health({ data }: { data: any }) {
  const h = data.health;
  return (
    <Card className="p-4">
      <h2 className="font-semibold text-text">Now</h2>
      <p className="text-sm text-text-muted">The last hour, {h.views} measured page views. {data.checkedAt ? `Limits last checked ${when(data.checkedAt)}.` : "Limits have not been checked yet."}</p>
      {!h.enough && <p className="mt-2 text-sm text-text">There are too few page views to judge. At least {data.minViews} are needed.</p>}
      <dl className="mt-3 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {h.measures.map((m: any) => {
          const over = h.enough && m.value !== null && m.value > m.max;
          return (
            <div key={m.measure} className="min-w-0">
              <dt className="text-sm text-text-muted">{MEASURE[m.measure].name}</dt>
              <dd className="text-xl font-bold text-text">{MEASURE[m.measure].show(m.value)}</dd>
              <dd className={`text-sm ${over ? "font-semibold text-red-700" : "text-text-muted"}`}>{over ? "▲ Over the limit of " : h.enough && m.value !== null ? "✓ Within " : "Limit "}{MEASURE[m.measure].show(m.max)}</dd>
            </div>
          );
        })}
      </dl>
    </Card>
  );
}

function Details({ data }: { data: any }) {
  const label = (key: string) => (data.bucket === "hour" ? new Date(`${key}:00:00Z`).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : new Date(`${key}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" }));
  // Every hour or day is listed, so that a time without data is a gap and not a line.
  const step = data.bucket === "hour" ? 3600_000 : 86400_000;
  const keys: string[] = [];
  for (let t = Math.floor(Date.parse(data.from) / step) * step; t <= Date.now(); t += step) keys.push(new Date(t).toISOString().slice(0, data.bucket === "hour" ? 13 : 10));
  const points = (field: string) => keys.map((k) => { const r = data.trend.find((x: any) => x.key === k); return { label: label(k), value: r?.[field] ?? null, views: r?.views || 0 }; });
  const max = Object.fromEntries(data.health.measures.map((m: any) => [m.measure, m.max]));
  const t = data.total;
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-2">
        <Trend title="Main content shown (75th percentile)" points={points("lcp")} max={max.lcp} show={seconds} />
        <Trend title="People who met an error" points={points("errorPercent")} max={max.errors} show={share} />
      </div>
      <Card className="p-4">
        <h2 className="font-semibold text-text">Whole time range</h2>
        <dl className="mt-3 grid grid-cols-2 gap-4 text-sm sm:grid-cols-3 lg:grid-cols-6">
          {[["Page loaded", seconds(t.load)], ["Main content (LCP)", seconds(t.lcp)], ["Reaction (INP)", seconds(t.inp)], ["Movement (CLS)", t.cls === null ? "No data" : t.cls.toFixed(2)], ["Failed requests", `${t.apiFailed} of ${t.calls}`], ["People with errors", `${t.errorPeople} of ${t.people}`]].map(([k, v]) => <div key={k}><dt className="text-text-muted">{k}</dt><dd className="text-lg font-bold text-text">{v}</dd></div>)}
        </dl>
        <p className="mt-3 text-sm text-text-muted">Times are 75th percentiles: three of four page views were at least this fast.</p>
      </Card>
      <Table title="Top errors" empty="No errors were measured." head={["Error", "Page", "People", "Times", "Last"]}
        rows={data.errors.map((e: any) => [<><strong className="break-words">{ERROR_TITLE(e)}</strong><span className="block break-all text-text-muted">{e.source || "Place unknown"}. Version {e.release}{e.ref ? `. ${e.ref}` : ""}</span></>, e.page, e.people, e.times, when(e.lastAt)])} />
      <Table title="Slow or failed requests" empty="No slow or failed requests were measured." note="Slow means longer than 3 seconds." head={["Request", "Failed", "Slow", "People", "Longest"]}
        rows={data.routes.map((r: any) => [<span className="break-all">{r.route}</span>, r.failed, r.slow, r.people, seconds(r.longest)])} />
      <Table title="Slowest pages" empty="No page has enough data yet." note="Pages with at least 5 measured openings." head={["Page", "Main content", "Openings", "People with errors"]}
        rows={data.slowPages.map((p: any) => [<span className="break-all">{p.key}</span>, seconds(p.lcp), p.lcpViews, p.errorPeople])} />
      <div className="grid gap-4 lg:grid-cols-2">
        {([["Devices", data.devices], ["Browsers", data.browsers], ["Countries", data.countries], ["Versions", data.releases]] as [string, any[]][]).map(([title, rows]) => (
          <Table key={title} title={title} empty="No data." head={["", "Views", "Main content", "People with errors"]} rows={rows.map((r) => [title === "Countries" ? countryName(r.key) : r.key, r.views, seconds(r.lcp), r.errorPeople])} />
        ))}
      </div>
    </>
  );
}
function countryName(code: string) {
  if (code === "??") return "Unknown";
  try { return new Intl.DisplayNames(undefined, { type: "region" }).of(code) || code; } catch { return code; }
}

function Table({ title, head, rows, empty, note }: { title: string; head: string[]; rows: React.ReactNode[][]; empty: string; note?: string }) {
  return (
    <Card className="min-w-0">
      <h2 className="px-4 pt-3 font-semibold text-text">{title}</h2>
      {note && <p className="px-4 text-sm text-text-muted">{note}</p>}
      {rows.length === 0 ? <p className="p-4 text-sm text-text-muted">{empty}</p> : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-y border-border text-text-muted"><tr>{head.map((h, i) => <th key={i} className={`px-4 py-2 font-medium ${i ? "whitespace-nowrap" : ""}`}>{h || <span className="sr-only">Name</span>}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i} className="border-b border-border last:border-0">{r.map((c, j) => <td key={j} className={`px-4 py-2 align-top ${j ? "whitespace-nowrap tabular-nums" : "min-w-40"}`}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

type Point = { label: string; value: number | null; views: number };
/** One line on one scale. Times without data stay empty. */
function Trend({ title, points, max, show }: { title: string; points: Point[]; max: number; show: (v: number | null) => string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);
  const H = 170, L = 48, R = 12, T = 12, B = 26;
  const top = Math.max(max, ...points.map((p) => p.value ?? 0)) * 1.1;
  const x = (i: number) => L + (i * Math.max(0, width - L - R)) / Math.max(1, points.length - 1);
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const parts: number[][] = [];
  points.forEach((p, i) => { if (p.value === null) return; if (i && points[i - 1].value !== null) parts[parts.length - 1].push(i); else parts.push([i]); });
  const ticks = width < 420 ? 3 : 5;
  const shown = at === null ? null : points[at];
  return (
    <Card className="min-w-0 p-4">
      <h2 className="font-semibold text-text">{title}</h2>
      <p className="h-5 text-sm text-text-muted" aria-live="polite">{shown ? `${shown.label}: ${show(shown.value)}, ${shown.views} page views` : "Point at the chart to read a value."}</p>
      <div ref={box} className="mt-1">
        {width > 0 && (
          <svg width={width} height={H} role="img" aria-label={`${title}. The table below has the same numbers.`} className="block touch-pan-y"
            onPointerMove={(e) => { const px = e.clientX - e.currentTarget.getBoundingClientRect().left; setAt(Math.min(points.length - 1, Math.max(0, Math.round(((px - L) / Math.max(1, width - L - R)) * (points.length - 1))))); }} onPointerLeave={() => setAt(null)}>
            {[0, top / 2].map((v) => <g key={v}><line x1={L} x2={width - R} y1={y(v)} y2={y(v)} stroke="#e5e7eb" /><text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="#6b7280">{v ? show(Math.round(v * 10) / 10) : "0"}</text></g>)}
            <line x1={L} x2={width - R} y1={y(max)} y2={y(max)} stroke="#6b7280" strokeDasharray="4 4" /><text x={L + 4} y={y(max) - 4} fontSize="11" fill="#374151">Limit {show(max)}</text>
            {Array.from({ length: ticks }, (_, i) => Math.round((i * (points.length - 1)) / (ticks - 1))).map((i, n) => <text key={i} x={x(i)} y={H - 8} textAnchor={n === 0 ? "start" : n === ticks - 1 ? "end" : "middle"} fontSize="11" fill="#6b7280">{points[i].label}</text>)}
            {at !== null && <line x1={x(at)} x2={x(at)} y1={T} y2={H - B} stroke="#9ca3af" />}
            {parts.map((part) => <polyline key={part[0]} points={part.map((i) => `${x(i)},${y(points[i].value!)}`).join(" ")} fill="none" stroke="#0753C8" strokeWidth="2" strokeLinejoin="round" />)}
            {points.map((p, i) => p.value !== null && (i === at || parts.some((s) => s.length === 1 && s[0] === i)) ? <circle key={i} cx={x(i)} cy={y(p.value)} r="4.5" fill="#0753C8" stroke="#fff" strokeWidth="2" /> : null)}
          </svg>
        )}
      </div>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer font-medium text-brand">Show as a table</summary>
        <table className="mt-2 w-full text-left"><tbody>{points.filter((p) => p.views).map((p, i) => <tr key={i} className="border-t border-border"><td className="py-1">{p.label}</td><td className="py-1 tabular-nums">{show(p.value)}</td><td className="py-1 tabular-nums">{p.views} views</td></tr>)}</tbody></table>
      </details>
    </Card>
  );
}

function Alerts({ alerts }: { alerts: any[] }) {
  return (
    <Card>
      <h2 className="border-b border-border px-4 py-3 font-semibold text-text">Alerts</h2>
      {alerts.length === 0 ? <p className="p-4 text-sm text-text-muted">No limit has been passed.</p> : (
        <ul>{alerts.map((a) => (
          <li key={a.id} className="border-b border-border px-4 py-3 text-sm last:border-0">
            <p className="font-semibold text-text">{MEASURE[a.measure].name}: {MEASURE[a.measure].show(a.value)}{a.endedAt ? "" : <span className="ml-2 rounded bg-red-100 px-1.5 py-0.5 text-xs text-red-800">Still over the limit</span>}</p>
            <p className="text-text-muted">The limit was {MEASURE[a.measure].show(a.max)}, with {a.views} page views. Started {when(a.startedAt)}{a.endedAt ? `, ended ${when(a.endedAt)}` : ""}.</p>
          </li>
        ))}</ul>
      )}
    </Card>
  );
}

/** Also used inside a ticket. */
export function ErrorFacts({ e }: { e: any }) {
  const facts: [string, string][] = [
    ["Reference", e.ref], ["When", when(e.at)], ["Page", e.page],
    ...(e.kind === "api" ? [["Request", e.route], ["Answer", e.status ? `HTTP ${e.status}` : "No answer"], ["Time", seconds(e.duration)]] : [["Error", ERROR_TITLE(e)], ["Place in the program", e.source || "Unknown"]]) as [string, string][],
    ["Version", e.release], ["Device", `${e.device}, ${e.browser}, ${countryName(e.country)}`],
  ];
  return <dl className="space-y-2 text-sm">{facts.map(([k, v]) => <div key={k}><dt className="text-text-muted">{k}</dt><dd className="break-all text-text">{v}</dd></div>)}</dl>;
}
function ErrorSearch() {
  const [ref, setRef] = useState("");
  const [found, setFound] = useState<any>(null);
  const [err, setErr] = useState("");
  const search = async (e: FormEvent) => {
    e.preventDefault(); setErr(""); setFound(null);
    try { setFound((await api(`/command/monitoring/errors/${encodeURIComponent(ref.trim())}`)).error); } catch (e) { setErr(friendlyError(e)); }
  };
  return (
    <div>
      <form onSubmit={search} className="flex max-w-sm gap-2"><Input aria-label="Error reference" placeholder="E-ABCD2345" value={ref} onChange={(e) => setRef(e.target.value)} required maxLength={20} /><Button variant="secondary" className="shrink-0">Find an error</Button></form>
      {err && <p role="alert" className="mt-2 text-sm text-red-600">{err}</p>}
      {found && <Card className="mt-3 max-w-xl p-4"><ErrorFacts e={found} /></Card>}
    </div>
  );
}

const FIELDS: [string, string, number, number, number][] = [
  ["sample", "How many visits are measured (%)", 1, 100, 1], ["minViews", "Page views needed in an hour to judge", 5, 100000, 1],
  ["lcp", "Main content shown, limit (ms)", 500, 60000, 1], ["inp", "Reaction to a tap, limit (ms)", 50, 10000, 1],
  ["errors", "People who met an error, limit (%)", 0.1, 100, 0.1], ["api", "Failed requests, limit (%)", 0.1, 100, 0.1],
];
function Settings({ onBack }: { onBack: () => void }) {
  const nav = useNavigate();
  const { data, error, reload } = useLoad<any>("/command/monitoring/settings");
  const [form, setForm] = useState<any>(null);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => { if (data) setForm(Object.fromEntries(Object.entries(data).map(([k, v]) => [k, k === "on" ? v : String(v)]))); }, [data]);
  const save = async (e: FormEvent) => {
    e.preventDefault(); setErr(""); setSaved(false);
    try { await api("/command/monitoring/settings", { method: "PUT", body: JSON.stringify({ on: form.on, ...Object.fromEntries(FIELDS.map(([k]) => [k, Number(form[k])])) }) }); setSaved(true); }
    catch (e: any) { if (e?.code === "fresh_sign_in_required") nav("/command/sign-in?again=1&next=/command/monitoring"); else setErr(friendlyError(e)); }
  };
  return (
    <div className="space-y-4">
      <button className="text-sm font-medium text-brand hover:underline" onClick={onBack}>Back to monitoring</button>
      <h1 className="text-2xl font-bold text-text">Monitoring settings</h1>
      {!form ? <LoadState error={error} onRetry={() => void reload()} /> : (
        <Card className="max-w-2xl p-5">
          <form onSubmit={save} className="space-y-4">
            <label className="flex items-start gap-2 text-sm text-text"><input type="checkbox" className="mt-1" checked={form.on} onChange={(e) => setForm({ ...form, on: e.target.checked })} /><span><strong>Measure visits.</strong> People are asked first. Turn this on only after the Cookie Policy and the Privacy Policy describe it.</span></label>
            <div className="grid gap-4 sm:grid-cols-2">{FIELDS.map(([k, label, min, max, step]) => <label key={k} className="block text-sm font-medium text-text">{label}<Input className="mt-1" type="number" min={min} max={max} step={step} required value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></label>)}</div>
            <p className="text-sm text-text-muted">When the last hour passes a limit, owners and monitoring staff get one email. Browsers follow a change within about 10 minutes.</p>
            {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
            {saved && <p role="status" className="text-sm text-green-800">Saved.</p>}
            <Button>Save</Button>
          </form>
        </Card>
      )}
    </div>
  );
}
