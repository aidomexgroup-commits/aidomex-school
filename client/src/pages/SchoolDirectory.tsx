import React, { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";

interface School {
  id: string;
  slug: string;
  name: string;
  branding: { logoUrl?: string; primaryColor?: string };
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

const INSTITUTION_TYPES = [
  { value: "", label: "All Types" },
  { value: "nursery", label: "Nursery / Pre-primary" },
  { value: "primary", label: "Primary School" },
  { value: "secondary", label: "Secondary School" },
  { value: "vocational", label: "Vocational / Technical" },
  { value: "tertiary", label: "College / University" },
  { value: "other", label: "Other" },
];

export default function SchoolDirectory() {
  const [schools, setSchools] = useState<School[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  const [country, setCountry] = useState("");
  // removed unused region state
  const [district, setDistrict] = useState("");
  const [admissionsOpenOnly, setAdmissionsOpenOnly] = useState(false);

  const fetchSchools = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (type) params.set("type", type);
      if (country) params.set("country", country);

      if (district) params.set("district", district);
      if (admissionsOpenOnly) params.set("admissionsOpen", "1");
      const res = await api(`/api/public/schools?${params.toString()}`);
      setSchools(res?.schools || []);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSchools();
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchSchools();
  };

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white shadow-sm">
        <div className="max-w-7xl mx-auto px-4 py-4 flex items-center justify-between">
          <Link to="/" className="text-xl font-bold text-primary">Big Schools</Link>
          <div className="space-x-4">
            <Link to="/login" className="text-sm text-gray-600 hover:text-gray-900">Login</Link>
            <Link to="/register" className="text-sm text-gray-600 hover:text-gray-900">Register School</Link>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-8">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">Find a School</h1>
        <p className="text-gray-600 mb-6">Search for schools that are accepting applications.</p>

        <form onSubmit={handleSubmit} className="bg-white rounded-lg shadow p-4 mb-8 grid grid-cols-1 md:grid-cols-4 gap-4">
          <input
            type="text"
            placeholder="Search by name…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="border rounded px-3 py-2 w-full"
          />
          <select value={type} onChange={(e) => setType(e.target.value)} className="border rounded px-3 py-2 w-full">
            {INSTITUTION_TYPES.map((t) => (
              <option key={t.value} value={t.value}>{t.label}</option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Country"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            className="border rounded px-3 py-2 w-full"
          />
          <input
            type="text"
            placeholder="District"
            value={district}
            onChange={(e) => setDistrict(e.target.value)}
            className="border rounded px-3 py-2 w-full"
          />
          <label className="flex items-center gap-2 col-span-1 md:col-span-2">
            <input
              type="checkbox"
              checked={admissionsOpenOnly}
              onChange={(e) => setAdmissionsOpenOnly(e.target.checked)}
            />
            <span className="text-sm">Admissions open only</span>
          </label>
          <button type="submit" className="bg-primary text-white rounded px-4 py-2 md:col-span-2">
            Search
          </button>
        </form>

        {loading ? (
          <div className="text-center py-12 text-gray-500">Loading schools…</div>
        ) : schools.length === 0 ? (
          <div className="text-center py-12 text-gray-500">No schools found.</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {schools.map((s) => (
              <Link
                key={s.id}
                to={`/schools/${s.slug}`}
                className="bg-white rounded-lg shadow hover:shadow-md transition p-6 block"
              >
                <div className="flex items-center gap-3 mb-3">
                  {s.branding?.logoUrl && (
                    <img src={s.branding.logoUrl} alt={s.name} className="w-12 h-12 object-contain" />
                  )}
                  <h2 className="text-lg font-semibold text-gray-900">{s.name}</h2>
                </div>
                {s.description && <p className="text-sm text-gray-600 mb-2 line-clamp-2">{s.description}</p>}
                <div className="text-xs text-gray-500 space-y-1">
                  {s.district && <div>{s.district}, {s.region}</div>}
                  {s.country && <div>{s.country}</div>}
                  {s.admissionsOpen && (
                    <span className="inline-block bg-green-100 text-green-800 px-2 py-1 rounded text-xs font-medium">
                      Admissions Open
                    </span>
                  )}
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}