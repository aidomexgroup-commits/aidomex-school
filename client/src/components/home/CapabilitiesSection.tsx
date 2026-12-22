import Icon, { type IconName } from "./Icon";
import { SectionHeading } from "./primitives";

const capabilities: { icon: IconName; title: string; desc: string }[] = [
  {
    icon: "dashboard",
    title: "School administration",
    desc: "Manage institutional profiles, campuses, classes, staff roles and day-to-day operations from one workspace.",
  },
  {
    icon: "users",
    title: "Admissions and student records",
    desc: "Run online admissions, review applications, issue offers and keep one secure record for every learner.",
  },
  {
    icon: "bookOpen",
    title: "Academics and assessment",
    desc: "Plan lessons, manage curriculum frameworks, record assessments and produce clear report cards.",
  },
  {
    icon: "wallet",
    title: "Finance and fees",
    desc: "Create fee schedules, raise invoices, record payments, issue receipts and track school finances.",
  },
  {
    icon: "messageSquare",
    title: "Communication",
    desc: "Keep parents, teachers and administrators connected with portals, announcements and school email.",
  },
  {
    icon: "chart",
    title: "Analytics and oversight",
    desc: "Monitor attendance, performance, finance and school activity with practical reports for leaders.",
  },
];

export default function CapabilitiesSection() {
  return (
    <section id="features" className="bg-surface py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          eyebrow="Capabilities"
          title="Everything your school needs in one place"
          intro="Six connected areas that cover the daily work of running a modern educational institution."
          align="center"
        />
        <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {capabilities.map((c) => (
            <article key={c.title} className="rounded-[var(--radius-card)] border border-border/70 bg-ivory p-7 shadow-[var(--shadow-card)]">
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-brand-soft text-brand">
                <Icon name={c.icon} className="h-5 w-5" />
              </span>
              <h3 className="mt-4 text-base font-bold text-brand">{c.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-text-muted">{c.desc}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
