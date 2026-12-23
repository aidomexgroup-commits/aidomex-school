import { SectionHeading } from "./primitives";

const steps = [
  "Record cash at the office",
  "Numbered receipts",
  "Balances updated at once",
  "Corrections that keep the original",
];

export default function FinanceSection() {
  return (
    <section id="finance" className="bg-ivory py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          eyebrow="Finance & Payments"
          title="Transparent School Finance and Payments"
          intro="Fee schedules, invoices, cash payments, receipts and balances. Families pay the school directly."
          align="center"
        />
        <div className="mt-14 grid gap-6 lg:grid-cols-2">
          <div className="rounded-[var(--radius-card)] border border-border/70 bg-surface p-8 shadow-[var(--shadow-card)]">
            <h3 className="text-xl font-bold text-brand">Payments at the school</h3>
            <p className="mt-2 text-sm text-text-muted">The finance office records cash and gives a receipt. Families see it in their account.</p>
            <ul className="mt-6 grid gap-3 sm:grid-cols-2">
              {steps.map((c) => (
                <li key={c} className="flex items-center gap-2.5 rounded-xl border border-border/70 p-4 text-sm font-medium text-brand">{c}</li>
              ))}
            </ul>
          </div>
          <div className="rounded-[var(--radius-card)] border border-border/70 bg-surface p-8 shadow-[var(--shadow-card)]">
            <h3 className="text-xl font-bold text-brand">Reconciliation</h3>
            <p className="mt-2 text-sm text-text-muted">Match fee schedules against invoices and receipts to produce accurate balances and reconciliation reports.</p>
            <ul className="mt-6 grid gap-2.5 sm:grid-cols-2">
              {["Fee schedules", "Invoices and receipts", "Balances", "Reconciliation reports"].map((x) => (
                <li key={x} className="flex items-start gap-2.5 text-[13.5px] leading-relaxed text-text-muted">
                  <span className="mt-0.5 text-emerald">✓</span>
                  {x}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
