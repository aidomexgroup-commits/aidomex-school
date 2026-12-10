import { FeatureLine, IconBadge, SectionHeading } from "./primitives";

const ops = [
  "Admissions and enrolment",
  "Student information",
  "Staff and human resources",
  "Attendance",
  "Fees and financial management",
  "Reporting and analytics",
  "Administration",
  "Communication",
];

const teaching = [
  "Curriculum management",
  "Competency-based learning",
  "Lesson planning",
  "Assessments and examinations",
  "Report cards",
  "Digital classrooms",
  "Learner development portfolios",
  "Parent engagement",
];

export default function Pillars() {
  return (
    <section id="platform" className="bg-muted py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          eyebrow="Platform"
          title="One Platform. Two Connected Pillars."
          intro="BIG SCHOOLS brings school operations and teaching and learning into a single coherent workspace."
          align="center"
        />
        <div className="mt-14 grid gap-6 lg:grid-cols-2">
          <div className="rounded-[var(--radius-card)] border border-border/70 bg-surface p-8 shadow-[var(--shadow-card)]">
            <div className="flex items-center gap-4">
              <IconBadge name="students" tone="brand" />
              <h3 className="text-2xl font-bold text-brand">School Operations</h3>
            </div>
            <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
              {ops.map((o) => (
                <FeatureLine key={o}>{o}</FeatureLine>
              ))}
            </ul>
          </div>
          <div className="rounded-[var(--radius-card)] border border-border/70 bg-surface p-8 shadow-[var(--shadow-card)]">
            <div className="flex items-center gap-4">
              <IconBadge name="curriculum" tone="gold" />
              <h3 className="text-2xl font-bold text-brand">Teaching &amp; Learning</h3>
            </div>
            <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
              {teaching.map((o) => (
                <FeatureLine key={o}>{o}</FeatureLine>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
