import Icon from "./Icon";
import { SectionHeading } from "./primitives";

const advantages = [
  { icon: "shield" as const, title: "Strict school isolation", desc: "Each school has its own workspace, users, records and settings, with access controlled per role." },
  { icon: "graduationCap" as const, title: "Branded school documents", desc: "Report cards, receipts and letters carry your school name, emblem and details." },
  { icon: "file" as const, title: "Clear records and audit trail", desc: "Important actions are recorded so administrators can see who changed what and when." },
  { icon: "portal" as const, title: "Built for every role", desc: "Owners, head teachers, bursars, teachers and parents each get a focused view of what they need." },
  { icon: "bookOpen" as const, title: "Learning and public access", desc: "Publish admissions, public courses and school contact details so families can engage online." },
  { icon: "chart" as const, title: "Works across devices", desc: "Use the web app on desktop, tablet or phone with a consistent, responsive layout." },
];

export default function AdvantagesSection() {
  return (
    <section id="platform" className="bg-surface py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          eyebrow="Why BIG SCHOOLS"
          title="Key platform advantages"
          intro="Practical strengths that help schools work with confidence."
          align="center"
        />
        <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {advantages.map((a) => (
            <div key={a.title} className="flex gap-4 rounded-[var(--radius-card)] border border-border/70 bg-ivory p-6 shadow-[var(--shadow-card)]">
              <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold-soft text-brand">
                <Icon name={a.icon} className="h-5 w-5" />
              </span>
              <div>
                <h3 className="text-base font-bold text-brand">{a.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-text-muted">{a.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
