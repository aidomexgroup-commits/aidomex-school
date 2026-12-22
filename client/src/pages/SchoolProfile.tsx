import { useState, useEffect } from "react";
import type { FormEvent } from "react";
import { useParams, Link } from "react-router-dom";
import { api } from "../lib/api";
import InstitutionSite from "../components/institution/InstitutionSite";

interface Intake {
  id: string;
  name: string;
  term: string | null;
  openDate: string | null;
  closeDate: string | null;
  admissionFee: number;
  currency: string;
  requiredDocuments: string[];
  entryRequirements: Record<string, unknown>;
}

interface Course {
  id: string;
  title: string;
  description: string | null;
  resources?: { id: string; title: string; resourceType: string; url: string | null }[];
}

function setMeta(attr: "name" | "property", key: string, content: string) {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

function updateSeo(school: any) {
  const name = school.name || "Institution";
  const description = (school.description || school.about?.shortIntro || school.tagline || `Learn more about ${name} on BIG SCHOOLS.`).slice(0, 180);
  const base = window.location.origin;
  const canonical = `${base}/schools/${school.slug}`;
  const image = school.branding?.cover?.url ? `${base}${school.branding.cover.url}` : school.branding?.logo?.url ? `${base}${school.branding.logo.url}` : "";
  document.title = `${name} — ${school.institutionCategory ? String(school.institutionCategory).replace(/_/g, " ") : "Institution"}`;
  setMeta("name", "description", description);
  setMeta("property", "og:title", `${name} | BIG SCHOOLS`);
  setMeta("property", "og:description", description);
  setMeta("property", "og:type", "website");
  setMeta("property", "og:url", canonical);
  setMeta("property", "og:site_name", name);
  if (image) setMeta("property", "og:image", image);
  setMeta("name", "twitter:card", "summary_large_image");
  setMeta("name", "twitter:title", name);
  setMeta("name", "twitter:description", description);
  if (image) setMeta("name", "twitter:image", image);
  let link = document.head.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
  if (!link) {
    link = document.createElement("link");
    link.rel = "canonical";
    document.head.appendChild(link);
  }
  link.href = canonical;

  let ld = document.getElementById("institution-jsonld") as HTMLScriptElement | null;
  if (!ld) {
    ld = document.createElement("script");
    ld.id = "institution-jsonld";
    ld.type = "application/ld+json";
    document.head.appendChild(ld);
  }
  const data: any = {
    "@context": "https://schema.org",
    "@type": school.institutionType === "university" || school.institutionType === "college" ? "CollegeOrUniversity" : "EducationalOrganization",
    name,
    url: canonical,
    description,
    logo: school.branding?.logo?.url ? `${base}${school.branding.logo.url}` : undefined,
    image: image || undefined,
    email: school.contactEmail || undefined,
    telephone: school.contactPhone || undefined,
    address: [school.address, school.district, school.region, school.country].filter(Boolean).join(", ") || undefined,
    sameAs: Object.values(school.social || {}).flat().filter((v: any) => typeof v === "string" && v.startsWith("http")),
  };
  ld.textContent = JSON.stringify(data);
}

export default function SchoolProfile() {
  const { slug } = useParams<{ slug: string }>();
  const [school, setSchool] = useState<any>(null);
  const [intakes, setIntakes] = useState<Intake[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inquiry, setInquiry] = useState({ name: "", email: "", phone: "", subject: "", message: "" });
  const [inquiryMsg, setInquiryMsg] = useState<string | null>(null);
  const [inquiryErr, setInquiryErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!slug) return;
    let active = true;
    setLoading(true);
    setError(null);
    setSchool(null);
    (async () => {
      try {
        const res = await api(`/public/schools/${slug}`);
        if (!active) return;
        const loaded = res.school || null;
        const [intakeRes, courseRes] = await Promise.all([
          api(`/public/schools/${slug}/intakes`).catch(() => ({ intakes: [] })),
          api(`/public/schools/${slug}/courses`).catch(() => ({ courses: [] })),
        ]);
        if (!active) return;
        const loadedIntakes = intakeRes.intakes || [];
        setSchool(loaded);
        setIntakes(loadedIntakes);
        setCourses(courseRes.courses || []);
        if (loaded) updateSeo({ ...loaded, intakes: loadedIntakes });
      } catch (e: any) {
        if (active) setError(e?.message || "School not found");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, [slug]);

  async function submitInquiry(e: FormEvent) {
    e.preventDefault();
    if (!slug) return;
    setInquiryErr(null);
    setInquiryMsg(null);
    setSending(true);
    try {
      await api(`/public/schools/${slug}/inquiries`, {
        method: "POST",
        body: JSON.stringify(inquiry),
      });
      setInquiry({ name: "", email: "", phone: "", subject: "", message: "" });
      setInquiryMsg("Your message was sent to the institution.");
    } catch (err: any) {
      setInquiryErr(err?.message || "Could not send your message.");
    } finally {
      setSending(false);
    }
  }

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center bg-[#F5F8FD] text-slate-600">Loading institution…</div>;
  }
  if (error || !school) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F5F8FD] px-4">
        <div className="max-w-md text-center">
          <h1 className="text-2xl font-extrabold text-slate-900 mb-2">Institution page not found</h1>
          <p className="text-slate-600 mb-5">This institution page is not published or the address has changed.</p>
          <Link to="/schools" className="inline-flex rounded-lg bg-brand px-5 py-3 text-sm font-semibold text-white">Back to the institution directory</Link>
        </div>
      </div>
    );
  }

  const primary = school.branding?.primaryColor || "#092C70";

  const inquirySlot = (
    <div>
      <h3 className="text-lg font-bold text-slate-900">Send an enquiry</h3>
      <p className="mt-1 text-sm text-slate-600">Send a general message to the institution office.</p>
      {inquiryMsg ? <div className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{inquiryMsg}</div> : null}
      {inquiryErr ? <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{inquiryErr}</div> : null}
      <form onSubmit={submitInquiry} className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
        <input required aria-label="Your name" placeholder="Your name" value={inquiry.name} onChange={(e) => setInquiry({ ...inquiry, name: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900" />
        <input type="email" aria-label="Email address" placeholder="Email address" value={inquiry.email} onChange={(e) => setInquiry({ ...inquiry, email: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900" />
        <input aria-label="Phone number" placeholder="Phone number" value={inquiry.phone} onChange={(e) => setInquiry({ ...inquiry, phone: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900" />
        <input aria-label="Subject" placeholder="Subject" value={inquiry.subject} onChange={(e) => setInquiry({ ...inquiry, subject: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900" />
        <textarea required rows={4} aria-label="Your message" placeholder="Your message" value={inquiry.message} onChange={(e) => setInquiry({ ...inquiry, message: e.target.value })} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 md:col-span-2" />
        <div className="md:col-span-2">
          <button type="submit" disabled={sending} className="rounded-lg px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-50" style={{ background: primary }}>
            {sending ? "Sending…" : "Send message"}
          </button>
        </div>
      </form>
    </div>
  );

  return (
    <InstitutionSite
      school={{ ...school, intakes }}
      courses={courses}
      resolveMedia={(asset) => asset?.url || ""}
      inquirySlot={inquirySlot}
    />
  );
}
