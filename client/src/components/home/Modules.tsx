import { IconBadge, SectionHeading } from "./primitives";

const modules = [
  { n: "Admissions", d: "Applications, review workflows, offers and conversion to learner records." },
  { n: "Student Information", d: "Profiles, guardians, enrolment history and tracking." },
  { n: "Academics", d: "Academic years, classes, subjects, timetables and teacher allocation." },
  { n: "Attendance", d: "Fast registers for web and mobile, with bulk entry and audit trails." },
  { n: "Finance & Payments", d: "Fee schedules, invoices, receipts and reconciliation." },
  { n: "Curriculum & Competencies", d: "Versioned frameworks, outcomes, rubrics and learner portfolios." },
  { n: "Assessment & Reporting", d: "Formative tasks, examinations, moderation and report cards." },
  { n: "Parent & Learner Portals", d: "Progress, attendance, invoices and notices in one place." },
  { n: "Staff Management", d: "Roles, departments and access for every school user." },
  { n: "Communications", d: "Messages, notifications and collaboration for every role." },
];

export default function Modules() {
  return (
    <section id="features" className="bg-muted py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          eyebrow="Features"
          title="Major Modules, Elegantly Organised"
          intro="Clear hierarchy and concise descriptions instead of crowded feature lists."
          align="center"
        />
        <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {modules.map((m) => (
            <div key={m.n} className="flex flex-col rounded-[var(--radius-card)] border border-border/70 bg-surface p-6 shadow-[var(--shadow-card)] transition hover:-translate-y-1 hover:shadow-xl">
              <IconBadge name="file" tone="brand" />
              <h3 className="mt-4 text-base font-semibold text-brand">{m.n}</h3>
              <p className="mt-2 text-sm leading-relaxed text-text-muted">{m.d}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
