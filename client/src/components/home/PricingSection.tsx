import { SectionHeading } from "./primitives";

const plans = [
  {
    name: "Basic",
    term: "350",
    year: "1,050",
    desc: "For small schools beginning their digital journey.",
    items: ["Students and staff records", "Attendance", "Assessments and reports", "Fee invoicing"],
    action: "Get Started",
    featured: false,
  },
  {
    name: "Standard",
    term: "700",
    year: "2,100",
    desc: "For schools expanding admissions, teaching and finance.",
    items: [
      "Everything in Basic",
      "Online admissions",
      "Grading, finance and communications",
      "Official school email",
    ],
    action: "Get Started",
    featured: true,
  },
  {
    name: "Advanced",
    term: "1,000",
    year: "3,000",
    desc: "For schools that need the full platform.",
    items: [
      "Everything in Standard",
      "LMS and e-learning",
      "Library, transport and timetable",
      "Analytics, SMS and WhatsApp",
    ],
    action: "Contact Sales",
    featured: false,
  },
];

export default function PricingSection() {
  return (
    <section id="pricing" className="bg-muted py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          eyebrow="Pricing"
          title="Simple per-student pricing"
          intro="Pay for active pupils or students each term. There are three terms in a year. Pay for the full year in advance and save 5%."
          align="center"
        />
        <div className="mt-14 grid gap-6 lg:grid-cols-3">
          {plans.map((p) => (
            <div
              key={p.name}
              className={`flex flex-col rounded-[var(--radius-card)] border bg-surface p-8 shadow-[var(--shadow-card)] ${
                p.featured ? "border-gold ring-2 ring-gold/30" : "border-border/70"
              }`}
            >
              <h3 className="text-xl font-bold text-brand">{p.name}</h3>
              <p className="mt-2 text-sm text-text-muted">{p.desc}</p>
              <div className="mt-6">
                <p className="flex items-baseline gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-text-muted">UGX</span>
                  <span className="text-4xl font-extrabold tracking-tight text-brand">{p.term}</span>
                </p>
                <p className="mt-1 text-sm font-medium text-text">per pupil / student, per term</p>
                <p className="mt-1 text-xs text-text-muted">
                  UGX {p.year} per pupil / student, per year before the 5% prepay discount
                </p>
              </div>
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
                className={`mt-8 inline-flex items-center justify-center rounded-full px-6 py-3 text-sm font-semibold transition ${
                  p.featured
                    ? "bg-gold text-charcoal hover:brightness-95"
                    : "bg-brand text-white hover:bg-brand-dark"
                }`}
              >
                {p.action}
              </a>
            </div>
          ))}
        </div>
        <p className="mt-8 text-center text-xs text-text-muted">
          All prices are in Ugandan Shillings and apply only to active pupils or students. There are no per-user fees.
        </p>
      </div>
    </section>
  );
}
