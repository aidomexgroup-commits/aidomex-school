import { SectionHeading } from "./primitives";
import { fallbackSrc, roles, srcSet } from "./images";

const cards = [
  { key: "owner", name: "School Owner", desc: "Oversees the whole school, approves plans and manages academic, financial and operational records." },
  { key: "headTeacher", name: "Head Teacher", desc: "Leads teaching and learning, assigns work and supports competency-based education." },
  { key: "teacher", name: "Teacher", desc: "Delivers lessons, records competency evidence and supports each learner." },
  { key: "bursar", name: "Bursar", desc: "Manages fee schedules, invoices, receipts and reconciliation." },
  { key: "parent", name: "Parent", desc: "Follows academic progress, attendance and fees through role-appropriate access." },
  { key: "learner", name: "Learner", desc: "Tracks assignments, progress, portfolios and learning resources." },
  { key: "admissions", name: "Admissions Officer", desc: "Reviews applications, offers and converts learners into student records." },
  { key: "platformAdmin", name: "Platform Administrator", desc: "Configures multi-tenant settings, roles and platform-wide policies." },
];

export default function Roles() {
  return (
    <section id="solutions" className="bg-ivory py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          eyebrow="Solutions"
          title="One School. Every Role. One Connected Experience."
          intro="Each person gets a focused, role-aware workspace with the right data and actions."
          align="center"
        />
        <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map((c) => {
            const img = roles[c.key as keyof typeof roles];
            return (
              <article key={c.key} className="overflow-hidden rounded-[var(--radius-card)] border border-border/70 bg-surface shadow-[var(--shadow-card)] transition hover:-translate-y-1 hover:shadow-xl">
                <img
                  src={fallbackSrc(img)}
                  srcSet={srcSet(img)}
                  sizes="(min-width: 1024px) 25vw, (min-width: 640px) 50vw, 100vw"
                  alt={img.alt}
                  width={640}
                  height={800}
                  loading="lazy"
                  className="aspect-[4/5] w-full object-cover"
                />
                <div className="p-5">
                  <h3 className="text-base font-semibold text-brand">{c.name}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-text-muted">{c.desc}</p>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
