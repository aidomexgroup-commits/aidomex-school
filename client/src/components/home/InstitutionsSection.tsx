import { SectionHeading } from "./primitives";

const institutions = [
  { title: "Nursery and pre-primary", desc: "Early-years centres that need simple learner records, attendance and parent communication." },
  { title: "Primary schools", desc: "Schools managing classes, assessments, report cards, fees and growing parent engagement." },
  { title: "Secondary schools", desc: "Institutions running admissions, timetables, grading, finance and multi-role staff teams." },
  { title: "Vocational and technical", desc: "Training centres that organise courses, practical assessments and learner portfolios." },
  { title: "Colleges and universities", desc: "Tertiary institutions that need structured faculties, programmes and student records." },
  { title: "Multi-campus groups", desc: "School groups that need separate, isolated workspaces for each campus under one group." },
];

export default function InstitutionsSection() {
  return (
    <section id="institutions" className="bg-ivory py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          eyebrow="Institutions"
          title="Built for every stage of education"
          intro="Each school gets its own secure, branded workspace. One platform supports many types of institutions."
          align="center"
        />
        <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {institutions.map((i) => (
            <div key={i.title} className="rounded-[var(--radius-card)] border border-border/70 bg-surface p-6 shadow-[var(--shadow-card)]">
              <h3 className="text-base font-bold text-brand">{i.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-text-muted">{i.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
