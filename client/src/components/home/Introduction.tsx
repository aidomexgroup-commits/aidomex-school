import { SectionHeading } from "./primitives";

export default function Introduction() {
  return (
    <section id="introduction" className="bg-ivory py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          eyebrow="Introduction"
          title={<>One Platform. Every Part of School Life.</>}
          intro="BIG SCHOOLS brings school administration, academic management, finance, communication and digital learning into one integrated, secure platform."
        />
        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { n: "1", t: "Admissions", d: "Applications, review workflows, offers and conversion to learner records." },
            { n: "2", t: "Academics", d: "Years, classes, subjects, timetables and teacher allocation." },
            { n: "3", t: "Finance", d: "Fee schedules, invoices, receipts and reconciliation." },
            { n: "4", t: "Communication", d: "In-app messaging, portals and notifications for every role." },
          ].map((x) => (
            <div key={x.n} className="rounded-[var(--radius-card)] border border-border/70 bg-surface p-6 shadow-[var(--shadow-card)]">
              <span className="text-[12px] font-bold text-emerald">{x.n}</span>
              <h3 className="mt-2 text-base font-semibold text-brand">{x.t}</h3>
              <p className="mt-2 text-sm leading-relaxed text-text-muted">{x.d}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
