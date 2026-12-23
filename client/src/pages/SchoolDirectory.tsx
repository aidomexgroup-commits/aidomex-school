import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import BrandLogo from "../components/BrandLogo";

interface School {
  id: string;
  slug: string;
  name: string;
  shortName?: string | null;
  tagline?: string | null;
  branding: { logoUrl?: string; primaryColor?: string };
  description: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  address: string | null;
  country: string | null;
  region: string | null;
  district: string | null;
  institutionType: string;
  institutionCategory?: string;
  admissionsOpen: boolean;
}

const INSTITUTION_TYPES = [
  { value: "", label: "All education levels" },
  { value: "nursery", label: "Nursery / Pre-primary" },
  { value: "primary", label: "Primary school" },
  { value: "secondary", label: "Secondary school" },
  { value: "college", label: "College" },
  { value: "university", label: "University" },
  { value: "technical", label: "Technical institution" },
  { value: "vocational", label: "Vocational institution" },
  { value: "teacher_training", label: "Teacher training" },
  { value: "nursing", label: "Nursing / Midwifery" },
  { value: "tertiary", label: "Tertiary institution" },
  { value: "other", label: "Other education provider" },
];

const INSTITUTION_CATEGORIES = [
  { value: "", label: "All institution categories" },
  { value: "school", label: "Schools" },
  { value: "college", label: "Colleges" },
  { value: "university", label: "Universities" },
  { value: "technical_institute", label: "Technical institutes" },
  { value: "vocational_institute", label: "Vocational institutes" },
  { value: "teacher_training_institute", label: "Teacher training institutes" },
  { value: "nursing_institute", label: "Nursing and midwifery institutes" },
  { value: "other", label: "Other institutions" },
];

const inputCls = "w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm text-text placeholder:text-slate-400 focus:border-brand focus:outline-none";

function labelForType(value: string): string {
  return INSTITUTION_TYPES.find((t) => t.value === value)?.label || value.replace(/_/g, " ");
}

export default function SchoolDirectory() {
  const [params, setParams] = useSearchParams();
  const paramKey = params.toString();
  const [schools, setSchools] = useState<School[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [category, setCategory] = useState("");
  const [country, setCountry] = useState("");
  const [district, setDistrict] = useState("");
  const [admissionsOpenOnly, setAdmissionsOpenOnly] = useState(false);

  useEffect(() => {
    const p = new URLSearchParams(paramKey);
    setQ(p.get("q") || "");
    setType(p.get("type") || "");
    setCategory(p.get("category") || "");
    setCountry(p.get("country") || "");
    setDistrict(p.get("district") || "");
    setAdmissionsOpenOnly(p.get("admissionsOpen") === "1");

    let active = true;
    setLoading(true);
    setError("");
    api(`/public/schools${paramKey ? `?${paramKey}` : ""}`)
      .then((res) => { if (active) setSchools(res?.schools || []); })
      .catch((e: any) => { if (active) { setSchools([]); setError(e?.message || "Could not load schools right now."); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [paramKey]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams();
    if (q.trim()) next.set("q", q.trim());
    if (type) next.set("type", type);
    if (category) next.set("category", category);
    if (country.trim()) next.set("country", country.trim());
    if (district.trim()) next.set("district", district.trim());
    if (admissionsOpenOnly) next.set("admissionsOpen", "1");
    setParams(next);
  };

  const clearFilters = () => {
    setQ(""); setType(""); setCategory(""); setCountry(""); setDistrict(""); setAdmissionsOpenOnly(false);
    setParams(new URLSearchParams());
  };

  const hasFilters = !!(q || type || category || country || district || admissionsOpenOnly);

  return (
    <div className="min-h-screen bg-muted">
      <header className="border-b border-border bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-3.5 md:px-8">
          <Link to="/" className="shrink-0" aria-label="BIG SCHOOLS home">
            <BrandLogo size="sm" tone="brand" />
          </Link>
          <nav aria-label="Directory header" className="flex items-center gap-2 text-sm">
            <Link to="/" className="hidden rounded-lg px-3 py-2 font-medium text-text-muted hover:bg-brand-soft hover:text-brand sm:inline-flex">Home</Link>
            <Link to="/login" className="whitespace-nowrap rounded-lg px-3 py-2 font-medium text-brand hover:bg-brand-soft">Sign in</Link>
            <Link to="/register" className="whitespace-nowrap rounded-lg bg-brand px-4 py-2 font-semibold text-white hover:bg-brand-dark">Register school</Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-8 md:px-8 md:py-12">
        <div className="max-w-3xl">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-emerald">Public school directory</p>
          <h1 className="mt-2 text-[clamp(1.9rem,4vw,2.8rem)] font-extrabold tracking-tight text-brand">Find a school or institution</h1>
          <p className="mt-3 text-sm leading-relaxed text-text-muted md:text-base">
            Search published institutions by name, education level, category and location. Open a profile to see programmes, facilities, admissions information and contact details. No sign-in is needed.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-7 rounded-[var(--radius-card)] border border-border/70 bg-white p-5 shadow-[var(--shadow-card)] md:p-6">
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            <label className="block lg:col-span-2">
              <span className="mb-1 block text-xs font-semibold text-text">School name or keyword</span>
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by school name or keyword" className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-text">Education level</span>
              <select value={type} onChange={(e) => setType(e.target.value)} className={inputCls}>
                {INSTITUTION_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-text">Institution category</span>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
                {INSTITUTION_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-text">Country</span>
              <input value={country} onChange={(e) => setCountry(e.target.value)} placeholder="e.g. Uganda" className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-text">District</span>
              <input value={district} onChange={(e) => setDistrict(e.target.value)} placeholder="e.g. Wakiso" className={inputCls} />
            </label>
            <label className="flex items-center gap-2 self-end rounded-xl border border-border bg-muted/60 px-3 py-2.5 text-sm text-text">
              <input type="checkbox" checked={admissionsOpenOnly} onChange={(e) => setAdmissionsOpenOnly(e.target.checked)} />
              Admissions open only
            </label>
            <div className="flex items-end gap-2">
              <button type="submit" className="flex-1 rounded-xl bg-brand px-5 py-2.5 text-sm font-bold text-white transition hover:bg-brand-dark">Search</button>
              {hasFilters ? <button type="button" onClick={clearFilters} className="rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-brand hover:bg-brand-soft">Clear</button> : null}
            </div>
          </div>
        </form>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-text-muted" aria-live="polite">
            {loading ? "Searching published institutions…" : `${schools.length} published institution${schools.length === 1 ? "" : "s"} found`}
          </p>
          {type || category ? (
            <div className="flex flex-wrap gap-2 text-xs">
              {type ? <span className="rounded-full bg-brand-soft px-3 py-1 font-medium text-brand">{labelForType(type)}</span> : null}
              {category ? <span className="rounded-full bg-brand-soft px-3 py-1 font-medium text-brand">{INSTITUTION_CATEGORIES.find((c) => c.value === category)?.label || category}</span> : null}
            </div>
          ) : null}
        </div>

        {error ? (
          <div className="mt-6 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        ) : loading ? (
          <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-3" aria-hidden="true">
            {[1, 2, 3].map((n) => <div key={n} className="h-48 animate-pulse rounded-[var(--radius-card)] border border-border bg-white" />)}
          </div>
        ) : schools.length === 0 ? (
          <div className="mt-8 rounded-[var(--radius-card)] border border-dashed border-border bg-white px-5 py-12 text-center">
            <h2 className="text-lg font-bold text-brand">No published institutions match your search</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-text-muted">Try a different keyword, education level or location. Only institutions that have published their public page appear here.</p>
            {hasFilters ? <button type="button" onClick={clearFilters} className="mt-5 rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white">Clear filters</button> : null}
            <p className="mt-4 text-xs text-text-muted">Are you a school administrator? <Link to="/register" className="font-semibold text-brand underline">Register and publish your institution</Link>.</p>
          </div>
        ) : (
          <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {schools.map((school) => {
              const location = [school.district, school.region, school.country].filter(Boolean).join(", ");
              return (
                <Link
                  key={school.id}
                  to={`/schools/${school.slug}`}
                  className="group flex flex-col rounded-[var(--radius-card)] border border-border/70 bg-white p-5 shadow-[var(--shadow-card)] transition hover:-translate-y-0.5 hover:shadow-lg md:p-6"
                >
                  <div className="flex items-start gap-3">
                    {school.branding?.logoUrl ? (
                      <img src={school.branding.logoUrl} alt={`${school.name} logo`} width={48} height={48} loading="lazy" className="h-12 w-12 shrink-0 rounded-lg border border-border bg-white object-contain p-1" />
                    ) : (
                      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg text-sm font-extrabold text-white" style={{ background: school.branding?.primaryColor || "#092C70" }} aria-hidden="true">
                        {school.name.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                    <div className="min-w-0">
                      <h2 className="text-base font-extrabold leading-snug text-brand group-hover:underline">{school.name}</h2>
                      {school.tagline ? <p className="mt-0.5 line-clamp-1 text-xs font-medium text-emerald">{school.tagline}</p> : null}
                    </div>
                  </div>
                  {school.description ? <p className="mt-3 line-clamp-3 flex-1 text-sm leading-relaxed text-text-muted">{school.description}</p> : <div className="flex-1" />}
                  <div className="mt-4 space-y-1.5 text-xs text-text-muted">
                    <p className="font-medium text-text">{labelForType(school.institutionType)}</p>
                    {location ? <p>{location}</p> : null}
                  </div>
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                    {school.admissionsOpen ? (
                      <span className="rounded-full bg-green-100 px-2.5 py-1 text-xs font-semibold text-green-800">Admissions open</span>
                    ) : (
                      <span className="text-xs text-text-muted">View profile</span>
                    )}
                    <span className="text-sm font-semibold text-brand group-hover:underline">View institution →</span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
