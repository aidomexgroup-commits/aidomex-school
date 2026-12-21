import { useState, useEffect } from "react";
import { useParams, Link } from "react-router-dom";
import { api } from "../lib/api";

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
}

export default function SchoolProfile() {
  const { slug } = useParams<{ slug: string }>();
  const [school, setSchool] = useState<School | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    (async () => {
      try {
        const res = await api(`/api/public/schools/${slug}`);
        setSchool(res.data?.school || null);
      } catch (e: any) {
        setError(e?.response?.data?.error || "School not found");
      } finally {
        setLoading(false);
      }
    })();
  }, [slug]);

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

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white shadow-sm">
        <div className="max-w-7xl mx-auto px-4 py-4 flex items-center justify-between">
          <Link to="/" className="text-xl font-bold text-primary">Big Schools</Link>
          <div className="space-x-4">
            <Link to="/schools" className="text-sm text-gray-600 hover:text-gray-900">Directory</Link>
            <Link to="/login" className="text-sm text-gray-600 hover:text-gray-900">Login</Link>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-8">
        <div className="bg-white rounded-lg shadow p-8">
          <div className="flex items-center gap-4 mb-6">
            {school.branding?.logoUrl && (
              <img src={school.branding.logoUrl} alt={school.name} className="w-20 h-20 object-contain" />
            )}
            <div>
              <h1 className="text-3xl font-bold text-gray-900">{school.name}</h1>
              <p className="text-gray-500 capitalize">{school.institutionType.replace("_", " ")}</p>
            </div>
          </div>

          {school.description && (
            <p className="text-gray-700 mb-6">{school.description}</p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
            {school.address && (
              <div>
                <h3 className="text-sm font-semibold text-gray-500 uppercase mb-1">Address</h3>
                <p className="text-gray-900">{school.address}</p>
              </div>
            )}
            {(school.district || school.region || school.country) && (
              <div>
                <h3 className="text-sm font-semibold text-gray-500 uppercase mb-1">Location</h3>
                <p className="text-gray-900">
                  {[school.district, school.region, school.country].filter(Boolean).join(", ")}
                </p>
              </div>
            )}
            {school.contactEmail && (
              <div>
                <h3 className="text-sm font-semibold text-gray-500 uppercase mb-1">Email</h3>
                <p className="text-gray-900">{school.contactEmail}</p>
              </div>
            )}
            {school.contactPhone && (
              <div>
                <h3 className="text-sm font-semibold text-gray-500 uppercase mb-1">Phone</h3>
                <p className="text-gray-900">{school.contactPhone}</p>
              </div>
            )}
          </div>

          {school.admissionsOpen && (
            <div className="border-t pt-6">
              <h2 className="text-xl font-semibold text-gray-900 mb-3">Admissions</h2>
              <p className="text-gray-600 mb-4">This school is currently accepting applications.</p>
              <Link
                to={`/schools/${school.slug}/apply`}
                className="inline-block bg-primary text-white rounded px-6 py-2 font-medium hover:bg-primary-dark"
              >
                Apply Now
              </Link>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}