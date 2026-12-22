import { useState, useEffect } from "react";
import type { FormEvent } from "react";
import { useParams, Link } from "react-router-dom";
import { api } from "../lib/api";

interface Announcement {
  id: string;
  title: string;
  body: string;
  published_at: string;
}

interface School {
  id: string;
  slug: string;
  name: string;
  branding: { logoUrl?: string; primaryColor?: string };
  customDomain: string | null;
  description: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  address: string | null;
  country: string | null;
  region: string | null;
  district: string | null;
  institutionType: string;
  admissionsOpen: boolean;
  announcements?: Announcement[];
}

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

export default function SchoolProfile() {
  const { slug } = useParams<{ slug: string }>();
  const [school, setSchool] = useState<School | null>(null);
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
    (async () => {
      try {
        const res = await api(`/public/schools/${slug}`);
        if (!active) return;
        setSchool(res.school || null);
        const [intakeRes, courseRes] = await Promise.all([
          api(`/public/schools/${slug}/intakes`).catch(() => ({ intakes: [] })),
          api(`/public/schools/${slug}/courses`).catch(() => ({ courses: [] })),
        ]);
        if (!active) return;
        setIntakes(intakeRes.intakes || []);
        setCourses(courseRes.courses || []);
      } catch (e: any) {
        if (active) setError(e?.message || "School not found");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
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
      setInquiryMsg("Your message was sent to the school.");
    } catch (err: any) {
      setInquiryErr(err?.message || "Could not send your message.");
    } finally {
      setSending(false);
    }
  }

  if (loading) return <div className="min-h-screen flex items-center justify-center">Loading…</div>;
  if (error || !school) return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="text-center">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">School Not Found</h1>
        <p className="text-gray-600 mb-4">{error}</p>
        <Link to="/schools" className="text-primary hover:underline">Back to directory</Link>
      </div>
    </div>
  );

  const location = [school.district, school.region, school.country].filter(Boolean).join(", ");

  return (
    <div className="min-h-screen bg-[var(--color-ivory)]">
      <header className="bg-white shadow-sm">
        <div className="max-w-7xl mx-auto px-4 py-4 flex items-center justify-between">
          <Link to="/" className="text-xl font-bold text-brand">Big Schools</Link>
          <div className="space-x-4">
            <Link to="/schools" className="text-sm text-gray-600 hover:text-gray-900">Directory</Link>
            <Link to="/login" className="text-sm text-gray-600 hover:text-gray-900">Login</Link>
            <Link to="/register" className="text-sm text-gray-600 hover:text-gray-900">Register School</Link>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-8 space-y-6">
        <div className="bg-white rounded-[var(--radius-card)] shadow p-8">
          <div className="flex items-center gap-4 mb-6">
            {school.branding?.logoUrl && (
              <img src={school.branding.logoUrl} alt={school.name} className="w-20 h-20 object-contain" />
            )}
            <div>
              <h1 className="text-3xl font-bold text-gray-900">{school.name}</h1>
              <p className="text-gray-500 capitalize">{school.institutionType.replace("_", " ")}</p>
            </div>
          </div>

          {school.description && <p className="text-gray-700 mb-6">{school.description}</p>}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
            {school.address && (
              <div>
                <h3 className="text-sm font-semibold text-gray-500 uppercase mb-1">Address</h3>
                <p className="text-gray-900">{school.address}</p>
              </div>
            )}
            {location && (
              <div>
                <h3 className="text-sm font-semibold text-gray-500 uppercase mb-1">Location</h3>
                <p className="text-gray-900">{location}</p>
              </div>
            )}
            {school.contactEmail && (
              <div>
                <h3 className="text-sm font-semibold text-gray-500 uppercase mb-1">Email</h3>
                <a href={`mailto:${school.contactEmail}`} className="text-brand hover:underline">{school.contactEmail}</a>
              </div>
            )}
            {school.contactPhone && (
              <div>
                <h3 className="text-sm font-semibold text-gray-500 uppercase mb-1">Phone</h3>
                <a href={`tel:${school.contactPhone}`} className="text-brand hover:underline">{school.contactPhone}</a>
              </div>
            )}
          </div>
        </div>

        <div className="bg-white rounded-[var(--radius-card)] shadow p-8">
          <h2 className="text-xl font-semibold text-gray-900 mb-3">Admissions</h2>
          {school.admissionsOpen ? (
            <>
              <p className="text-gray-600 mb-4">This school is currently accepting applications.</p>
              {intakes.length > 0 && (
                <div className="space-y-3 mb-5">
                  {intakes.map((i) => (
                    <div key={i.id} className="rounded-lg border border-border p-4">
                      <p className="font-semibold text-text">{i.name}{i.term ? ` · ${i.term}` : ""}</p>
                      {i.admissionFee > 0 && (
                        <p className="text-sm text-text-muted mt-1">Admission fee: {i.currency} {i.admissionFee.toLocaleString()}</p>
                      )}
                      {(i.openDate || i.closeDate) && (
                        <p className="text-sm text-text-muted mt-1">
                          {i.openDate ? `Opens ${i.openDate}` : ""}{i.openDate && i.closeDate ? " · " : ""}{i.closeDate ? `Closes ${i.closeDate}` : ""}
                        </p>
                      )}
                      {i.requiredDocuments.length > 0 && (
                        <p className="text-sm text-text-muted mt-1">Documents: {i.requiredDocuments.join(", ")}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <Link
                to={`/schools/${school.slug}/apply`}
                className="inline-block bg-brand text-white rounded-lg px-6 py-2.5 font-medium hover:bg-brand-dark"
              >
                Apply Now
              </Link>
            </>
          ) : (
            <p className="text-gray-600">This school is not accepting online applications right now.</p>
          )}
        </div>

        <div className="bg-white rounded-[var(--radius-card)] shadow p-8">
          <div className="flex items-center justify-between gap-3 mb-3">
            <h2 className="text-xl font-semibold text-gray-900">Public courses and learning</h2>
            <Link to={`/schools/${school.slug}/lms`} className="text-sm text-brand hover:underline">
              Open public LMS
            </Link>
          </div>
          {courses.length === 0 ? (
            <p className="text-gray-600">This school has not published public courses yet.</p>
          ) : (
            <ul className="space-y-3">
              {courses.slice(0, 4).map((c) => (
                <li key={c.id} className="rounded-lg border border-border p-4">
                  <p className="font-semibold text-text">{c.title}</p>
                  {c.description && <p className="text-sm text-text-muted mt-1">{c.description}</p>}
                  {c.resources && c.resources.length > 0 && (
                    <p className="text-xs text-text-muted mt-1">{c.resources.length} public resource(s)</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {(school.announcements?.length ?? 0) > 0 && (
          <div className="bg-white rounded-[var(--radius-card)] shadow p-8">
            <h2 className="text-xl font-semibold text-gray-900 mb-3">School announcements</h2>
            <ul className="space-y-4">
              {school.announcements!.map((a) => (
                <li key={a.id} className="border-b border-border pb-3 last:border-0 last:pb-0">
                  <p className="font-semibold text-text">{a.title}</p>
                  <p className="text-sm text-text-muted whitespace-pre-wrap mt-1">{a.body}</p>
                  <p className="text-xs text-text-muted mt-1">{new Date(a.published_at).toLocaleDateString()}</p>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="bg-white rounded-[var(--radius-card)] shadow p-8">
          <h2 className="text-xl font-semibold text-gray-900 mb-1">Contact the school</h2>
          <p className="text-sm text-gray-600 mb-4">Send a general enquiry to the school office.</p>
          {inquiryMsg && <div className="mb-3 rounded-lg bg-green-50 text-green-800 px-3 py-2 text-sm">{inquiryMsg}</div>}
          {inquiryErr && <div className="mb-3 rounded-lg bg-red-50 text-red-700 px-3 py-2 text-sm">{inquiryErr}</div>}
          <form onSubmit={submitInquiry} className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input required placeholder="Your name" value={inquiry.name} onChange={(e) => setInquiry({ ...inquiry, name: e.target.value })} className="border rounded-lg px-3 py-2 w-full" />
            <input type="email" placeholder="Email address" value={inquiry.email} onChange={(e) => setInquiry({ ...inquiry, email: e.target.value })} className="border rounded-lg px-3 py-2 w-full" />
            <input placeholder="Phone number" value={inquiry.phone} onChange={(e) => setInquiry({ ...inquiry, phone: e.target.value })} className="border rounded-lg px-3 py-2 w-full" />
            <input placeholder="Subject" value={inquiry.subject} onChange={(e) => setInquiry({ ...inquiry, subject: e.target.value })} className="border rounded-lg px-3 py-2 w-full" />
            <textarea required rows={4} placeholder="Your message" value={inquiry.message} onChange={(e) => setInquiry({ ...inquiry, message: e.target.value })} className="border rounded-lg px-3 py-2 w-full md:col-span-2" />
            <div className="md:col-span-2">
              <button type="submit" disabled={sending} className="bg-brand text-white rounded-lg px-6 py-2.5 font-medium hover:bg-brand-dark disabled:opacity-50">
                {sending ? "Sending…" : "Send message"}
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}
