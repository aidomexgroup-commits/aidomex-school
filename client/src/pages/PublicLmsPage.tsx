import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../lib/api";

interface Course {
  id: string;
  title: string;
  description: string | null;
  resources: { id: string; title: string; resourceType: string; url: string | null }[];
}

interface School {
  name: string;
  slug: string;
}

export default function PublicLmsPage() {
  const { slug } = useParams<{ slug: string }>();
  const [school, setSchool] = useState<School | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    let active = true;
    (async () => {
      try {
        const [s, c] = await Promise.all([
          api(`/public/schools/${slug}`),
          api(`/public/schools/${slug}/courses`),
        ]);
        if (!active) return;
        setSchool(s.school);
        setCourses(c.courses || []);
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
        <div className="max-w-5xl mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-2">
          <Link to="/" className="text-xl font-bold text-brand">Big Schools</Link>
          <nav aria-label="School links" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <Link to={`/schools/${school.slug}`} className="text-gray-600 hover:text-gray-900">School profile</Link>
            <Link to={`/schools/${school.slug}/request-access`} className="text-gray-600 hover:text-gray-900">Request parent access</Link>
            <Link to={`/schools/${school.slug}/login`} className="font-semibold text-brand hover:underline">Sign in</Link>
          </nav>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-8">
        <div className="mb-6">
          <h1 className="text-3xl font-bold text-gray-900">{school.name} · Public LMS</h1>
          <p className="text-gray-600 mt-1">Browse the courses and learning resources this school has shared with the public.</p>
        </div>

        {courses.length === 0 ? (
          <div className="bg-white rounded-[var(--radius-card)] shadow p-8 text-gray-600">
            This school has not published public courses yet.
          </div>
        ) : (
          <div className="grid gap-5 md:grid-cols-2">
            {courses.map((c) => (
              <article key={c.id} className="bg-white rounded-[var(--radius-card)] shadow p-6">
                <h2 className="text-lg font-semibold text-brand">{c.title}</h2>
                {c.description && <p className="text-sm text-text-muted mt-2">{c.description}</p>}
                {c.resources.length > 0 && (
                  <div className="mt-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Resources</h3>
                    <ul className="mt-2 space-y-1.5">
                      {c.resources.map((r) => (
                        <li key={r.id} className="text-sm">
                          {r.url ? (
                            <a href={r.url} target="_blank" rel="noreferrer noopener" className="text-brand hover:underline">
                              {r.title}
                            </a>
                          ) : (
                            <span>{r.title}</span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
