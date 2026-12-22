import { SectionHeading } from "./primitives";
import { fallbackSrc, multiSchoolImage, srcSet } from "./images";

export default function MultiSchool() {
  return (
    <section id="multi-school" className="bg-muted py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          eyebrow="Multi-School"
          title="Multi-School SaaS, Strict Isolation"
          intro="Independent schools register and operate on the same platform while maintaining separate identities, records, finances, permissions and configurations."
          align="center"
        />
        <div className="mt-14 grid items-center gap-10 lg:grid-cols-2">
          <div>
            <p className="text-[15px] leading-relaxed text-text-muted">
              Each school has its own workspace, users, configuration, data and operational settings.
              Tenants are isolated at the database, API and permission level.
            </p>
            <ul className="mt-6 space-y-3 text-[15px] text-text-muted">
              {[
                "School identities and branding",
                "Student and staff records",
                "Financial accounts",
                "User permissions",
                "Academic structures",
                "Reports and configurations",
              ].map((x) => (
                <li key={x} className="flex items-center gap-2.5">
                  <span className="text-emerald">✓</span>
                  {x}
                </li>
              ))}
            </ul>
            <a href="#register" className="mt-8 inline-flex items-center gap-2 text-[15px] font-semibold text-brand hover:gap-3 hover:text-emerald transition">
              Register Your School
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 12h15m0 0-6-6m6 6-6 6" /></svg>
            </a>
          </div>
          <figure className="overflow-hidden rounded-[var(--radius-card)] border border-border/70 bg-surface shadow-[var(--shadow-card)]">
            <img
              src={fallbackSrc(multiSchoolImage)}
              srcSet={srcSet(multiSchoolImage)}
              sizes="(min-width: 1024px) 50vw, 100vw"
              alt={multiSchoolImage.alt}
              width={1280}
              height={720}
              loading="lazy"
              className="aspect-[16/9] w-full object-cover"
            />
            <figcaption className="bg-forest px-5 py-3 text-sm font-medium text-white">{multiSchoolImage.alt}</figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
}
