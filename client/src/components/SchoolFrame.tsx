import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import Card from "./ui/Card";

export type PublicSchool = { name: string; logo: string | null };

/** Name and logo of a school with a public page. An unlisted school stays unnamed. */
export function usePublicSchool(slug: string | undefined): PublicSchool | null {
  const [school, setSchool] = useState<PublicSchool | null>(null);
  useEffect(() => {
    let active = true;
    setSchool(null);
    if (slug) {
      api(`/public/schools/${encodeURIComponent(slug)}`)
        .then((d) => { if (active && d.school) setSchool({ name: d.school.name, logo: d.school.branding?.logo?.url || null }); })
        .catch(() => { /* unlisted, or offline: the form still works */ });
    }
    return () => { active = false; };
  }, [slug]);
  return school;
}

/** The small centred page used for signing in and asking for access. */
export default function SchoolFrame({ slug, school, title, intro, children }: { slug?: string; school: PublicSchool | null; title: string; intro: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted px-4 py-8">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          {school?.logo ? <img src={school.logo} alt={`${school.name} logo`} className="mx-auto mb-3 h-16 w-16 rounded-lg bg-white object-contain p-1" /> : null}
          <h1 className="text-2xl font-bold text-brand">{title}</h1>
          <p className="mt-1 text-sm text-text-muted">{intro}</p>
        </div>
        <Card className="p-6">{children}</Card>
        <p className="mt-4 text-center text-sm">
          <Link to={slug && school ? `/schools/${slug}` : "/"} className="text-text-muted hover:underline">
            {slug && school ? `Back to ${school.name}` : "Back to BIG SCHOOLS"}
          </Link>
          {title !== "Contact support" && <>{" · "}<Link to="/contact" className="text-text-muted hover:underline">Contact support</Link></>}
        </p>
      </div>
    </main>
  );
}
