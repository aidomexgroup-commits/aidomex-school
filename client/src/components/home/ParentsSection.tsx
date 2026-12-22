import { SectionHeading } from "./primitives";
import { fallbackSrc, parentImage, portfolioImage, srcSet } from "./images";

export default function ParentsSection() {
  return (
    <section id="parents" className="bg-muted py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          eyebrow="Parents & Learners"
          title="A Stronger Connection between School and Home"
          intro="Clear entry points for parents and learners with role-appropriate access to progress, attendance, fees and learning information."
          align="center"
        />
        <div className="mt-14 grid items-center gap-10 lg:grid-cols-2">
          <figure className="overflow-hidden rounded-[var(--radius-card)] border border-border/70 bg-surface shadow-[var(--shadow-card)]">
            <img
              src={fallbackSrc(parentImage)}
              srcSet={srcSet(parentImage)}
              sizes="(min-width: 1024px) 50vw, 100vw"
              alt={parentImage.alt}
              width={640}
              height={800}
              loading="lazy"
              className="aspect-[4/5] w-full object-cover"
            />
            <figcaption className="p-5 text-sm text-text-muted">{parentImage.alt}</figcaption>
          </figure>
          <div>
            <p className="text-[15px] leading-relaxed text-text-muted">
              Parents and learners get portal access to academic updates, attendance, invoices and
              learning information — with permissions tuned per role.
            </p>
            <ul className="mt-6 space-y-3 text-[15px] text-text-muted">
              {[
                "Academic progress and report cards",
                "Attendance and fees visibility",
                "Learning resources and assignments",
                "Role-appropriate access only",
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
        </div>
        <figure className="mt-10 overflow-hidden rounded-[var(--radius-card)] border border-border/70 bg-surface shadow-[var(--shadow-card)] lg:max-w-md">
          <img
            src={fallbackSrc(portfolioImage)}
            srcSet={srcSet(portfolioImage)}
            sizes="(min-width: 1024px) 448px, 100vw"
            alt={portfolioImage.alt}
            width={640}
            height={800}
            loading="lazy"
            className="aspect-[4/5] w-full object-cover"
          />
          <figcaption className="p-5 text-sm text-text-muted">{portfolioImage.alt}</figcaption>
        </figure>
      </div>
    </section>
  );
}
