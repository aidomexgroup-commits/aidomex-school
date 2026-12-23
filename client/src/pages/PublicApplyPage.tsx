import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { withHumanCheck } from "../lib/humanCheck";

interface School {
  name: string;
  slug: string;
  admissionsOpen: boolean;
}

interface Intake {
  id: string;
  name: string;
  term: string | null;
  admissionFee: number;
  currency: string;
}

export default function PublicApplyPage() {
  const { slug } = useParams<{ slug: string }>();
  const [school, setSchool] = useState<School | null>(null);
  const [intakes, setIntakes] = useState<Intake[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    intakeId: "",
    firstName: "",
    lastName: "",
    dateOfBirth: "",
    gender: "",
    applyingForClass: "",
    guardianName: "",
    guardianPhone: "",
    guardianEmail: "",
    notes: "",
  });
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState<{ id: string } | null>(null);
  const [submitErr, setSubmitErr] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    let active = true;
    (async () => {
      try {
        const s = await api(`/public/schools/${slug}`);
        if (!active) return;
        setSchool(s.school);
        const i = await api(`/public/schools/${slug}/intakes`).catch(() => ({ intakes: [] }));
        if (!active) return;
        setIntakes(i.intakes || []);
        if (i.intakes?.[0]) setForm((f) => ({ ...f, intakeId: i.intakes[0].id }));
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

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!slug) return;
    setSubmitErr(null);
    setBusy(true);
    try {
      const res = await withHumanCheck((turnstileToken) => api("/public/admissions", {
        method: "POST",
        body: JSON.stringify({
          ...form,
          schoolSlug: slug,
          intakeId: form.intakeId || undefined,
          turnstileToken,
        }),
      }));
      setSuccess({ id: res.id });
    } catch (err: any) {
      if (err?.status === 409) {
        setSubmitErr("An application for this child already exists.");
      } else {
        setSubmitErr(err?.message || "Could not submit the application.");
      }
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="min-h-screen flex items-center justify-center">Loading…</div>;
  if (error || !school) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-2">School Not Found</h1>
          <p className="text-text-muted mb-4">{error}</p>
          <Link to="/schools" className="text-brand hover:underline">Back to directory</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--color-ivory)]">
      <header className="bg-white shadow-sm">
        <div className="max-w-4xl mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-2">
          <Link to="/" className="text-xl font-bold text-brand">Big Schools</Link>
          <nav aria-label="School links" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <Link to={`/schools/${school.slug}`} className="text-gray-600 hover:text-gray-900">School profile</Link>
            <Link to={`/schools/${school.slug}/request-access`} className="text-gray-600 hover:text-gray-900">Request parent access</Link>
            <Link to={`/schools/${school.slug}/login`} className="font-semibold text-brand hover:underline">Sign in</Link>
          </nav>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-8">
        <div className="bg-white rounded-[var(--radius-card)] shadow p-8">
          <h1 className="text-2xl font-bold text-gray-900 mb-1">Apply to {school.name}</h1>
          <p className="text-sm text-gray-600 mb-6">Complete this form to submit an online admission application.</p>

          {!school.admissionsOpen && (
            <div className="rounded-lg bg-amber-50 text-amber-800 px-4 py-3 text-sm mb-4">
              This school is not accepting online applications right now.
            </div>
          )}

          {success && (
            <div className="rounded-lg bg-green-50 text-green-800 px-4 py-4 mb-4">
              <p className="font-semibold">Application received.</p>
              <p className="text-sm mt-1">Keep this reference: <strong>{success.id}</strong></p>
              <p className="text-sm mt-1">The school will contact you about the next steps.</p>
            </div>
          )}

          {submitErr && (
            <div className="rounded-lg bg-red-50 text-red-700 px-4 py-3 text-sm mb-4">
              {submitErr}
            </div>
          )}

          {!success && (
            <form onSubmit={submit} className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {intakes.length > 0 && (
                <div className="md:col-span-2">
                  <label className="block text-sm font-medium mb-1">Intake</label>
                  <select
                    value={form.intakeId}
                    onChange={(e) => setForm({ ...form, intakeId: e.target.value })}
                    className="border rounded-lg px-3 py-2 w-full"
                  >
                    <option value="">Choose an intake</option>
                    {intakes.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}{i.term ? ` · ${i.term}` : ""}{i.admissionFee > 0 ? ` · fee ${i.currency} ${i.admissionFee.toLocaleString()}` : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-sm font-medium mb-1">First name</label>
                <input required value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} className="border rounded-lg px-3 py-2 w-full" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Last name</label>
                <input required value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} className="border rounded-lg px-3 py-2 w-full" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Date of birth</label>
                <input type="date" value={form.dateOfBirth} onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })} className="border rounded-lg px-3 py-2 w-full" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Gender</label>
                <select value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} className="border rounded-lg px-3 py-2 w-full">
                  <option value="">Select</option>
                  <option value="male">Male</option>
                  <option value="female">Female</option>
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium mb-1">Class applied for</label>
                <input value={form.applyingForClass} onChange={(e) => setForm({ ...form, applyingForClass: e.target.value })} className="border rounded-lg px-3 py-2 w-full" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Parent / guardian name</label>
                <input value={form.guardianName} onChange={(e) => setForm({ ...form, guardianName: e.target.value })} className="border rounded-lg px-3 py-2 w-full" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">Parent / guardian phone</label>
                <input value={form.guardianPhone} onChange={(e) => setForm({ ...form, guardianPhone: e.target.value })} className="border rounded-lg px-3 py-2 w-full" />
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium mb-1">Parent / guardian email</label>
                <input type="email" value={form.guardianEmail} onChange={(e) => setForm({ ...form, guardianEmail: e.target.value })} className="border rounded-lg px-3 py-2 w-full" />
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium mb-1">Notes</label>
                <textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="border rounded-lg px-3 py-2 w-full" />
              </div>
              <div className="md:col-span-2">
                <button type="submit" disabled={busy || !school.admissionsOpen} className="bg-brand text-white rounded-lg px-6 py-2.5 font-medium hover:bg-brand-dark disabled:opacity-50">
                  {busy ? "Submitting…" : "Submit application"}
                </button>
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
