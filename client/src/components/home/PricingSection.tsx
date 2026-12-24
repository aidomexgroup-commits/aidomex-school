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
    <section id="pricing" className="scroll-mt-16 bg-surface py-16 md:py-24 lg:scroll-mt-20">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <h2 className="font-display text-[clamp(1.9rem,4vw,3.25rem)] font-bold leading-[1.08] tracking-[-0.03em] text-brand-dark">
          Simple per-student pricing
        </h2>
        <p className="mt-5 max-w-xl text-base leading-relaxed text-text-muted">
          Pay for active pupils or students each term. There are three terms in a year. Pay for the full year in advance and save 5%.
        </p>
        {/* One fee sheet with three columns, not three separate cards. */}
        <div className="mt-12 grid divide-y divide-brand-dark/20 overflow-hidden rounded-[var(--radius-card)] border-2 border-brand-dark lg:grid-cols-3 lg:divide-x lg:divide-y-0">
          {plans.map((p) => (
            <div key={p.name} className={`flex flex-col p-6 md:p-8 ${p.featured ? "bg-gold-soft" : ""}`}>
              <h3 className="font-display text-2xl font-semibold text-brand-dark">{p.name}</h3>
              <p className="mt-2 text-[15px] leading-relaxed text-text-muted lg:min-h-12">{p.desc}</p>
              <p className="mt-6 flex items-baseline gap-2 text-brand-dark">
                <span className="text-base font-semibold">UGX</span>
                <span className="font-display text-5xl font-bold tracking-[-0.03em]">{p.term}</span>
              </p>
              <p className="mt-2 text-[15px] font-medium text-text">per pupil / student, per term</p>
              <p className="mt-1 text-sm text-text-muted">
                UGX {p.year} per pupil / student, per year before the 5% prepay discount
              </p>
              <ul className="mt-6 flex-1 divide-y divide-brand-dark/10 border-t border-brand-dark/10 text-[15px] text-text">
                {p.items.map((i) => (
                  <li key={i} className="py-2.5">{i}</li>
                ))}
              </ul>
              <a
                href={p.action === "Contact Sales" ? "mailto:sales@bigschools.space" : "/register"}
                className={`mt-8 inline-flex items-center justify-center rounded-full border-2 border-brand-dark px-6 py-3 text-base font-semibold transition ${
                  p.featured ? "bg-brand-dark text-white hover:bg-brand" : "text-brand-dark hover:bg-brand-soft"
                }`}
              >
                {p.action}
              </a>
            </div>
          ))}
        </div>
        <p className="mt-6 text-sm text-text-muted">
          All prices are in Ugandan Shillings and apply only to active pupils or students. There are no per-user fees.
        </p>
      </div>
    </section>
  );
}
