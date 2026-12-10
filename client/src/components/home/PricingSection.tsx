import { SectionHeading } from "./primitives";

const plans = [
  { name: "Starter", desc: "For small schools beginning their digital journey.", items: ["Core SIS", "Attendance", "Fee invoicing", "Basic reports"], action: "Get Started" },
  { name: "Growth", desc: "For schools expanding teaching and finance capabilities.", items: ["Everything in Starter", "Curriculum mapping", "Assessments", "Parent portal"], action: "Get Started" },
  { name: "Enterprise", desc: "For multi-campus and advanced operational needs.", items: ["Everything in Growth", "Advanced analytics", "Integrations", "Priority support"], action: "Contact Sales" },
];

export default function PricingSection() {
  return (
    <section id="pricing" className="bg-muted py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          eyebrow="Pricing"
          title="Subscription Plans"
          intro="Entitlement-based plans that scale with your school. Contact us for current pricing and onboarding."
          align="center"
        />
        <div className="mt-14 grid gap-6 lg:grid-cols-3">
          {plans.map((p) => (
            <div key={p.name} className="flex flex-col rounded-[var(--radius-card)] border border-border/70 bg-surface p-8 shadow-[var(--shadow-card)]">
              <h3 className="text-xl font-bold text-brand">{p.name}</h3>
              <p className="mt-2 text-sm text-text-muted">{p.desc}</p>
              <ul className="mt-6 flex-1 space-y-2.5">
                {p.items.map((i) => (
                  <li key={i} className="flex items-start gap-2 text-[13.5px] text-text-muted">
                    <span className="mt-0.5 text-emerald">✓</span>
                    {i}
                  </li>
                ))}
              </ul>
              <a
                href={p.action === "Contact Sales" ? "mailto:sales@bigschools.space" : "/register"}
                className="mt-8 inline-flex items-center justify-center rounded-full bg-brand px-6 py-3 text-sm font-semibold text-white transition hover:bg-brand-dark"
              >
                {p.action}
              </a>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
