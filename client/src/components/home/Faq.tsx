import { useState } from "react";
import { SectionHeading } from "./primitives";

const faqs = [
  { q: "How does a school register?", a: "Schools register through the public registration flow and receive a tenant, branding and workspace configuration." },
  { q: "Does the platform support multiple schools?", a: "Yes. Every school is a fully isolated tenant with its own identities, records, permissions and configuration." },
  { q: "What are the user roles?", a: "Roles such as School Owner, Head Teacher, Teacher, Bursar, Parent, Learner, Admissions Officer and Platform Administrator control which data and actions each user can see." },
  { q: "How are student onboarding handled?", a: "Newly admitted learners are converted from admissions records into student records with enrollment history, profiles and role-appropriate portals." },
  { q: "Can parents access learner information?", a: "Parents get role-appropriate access to progress, attendance and relevant financial information for their own child." },
  { q: "How is curriculum configuration handled?", a: "Curriculum frameworks are versioned, sourced and configurable per school; Uganda's competency-based education support is built in." },
  { q: "What subscription plans are available?", a: "Starter, Growth and Enterprise plans are available; pricing details are provided by the sales team." },
  { q: "Is my school's data secure?", a: "The platform applies tenant isolation, role-based access control, audit trails, encrypted secrets and MFA for privileged roles." },
];

export default function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section id="faq" className="bg-muted py-20 md:py-28">
      <div className="mx-auto max-w-3xl px-5 md:px-8">
        <SectionHeading
          eyebrow="FAQ"
          title="Frequently Asked Questions"
          align="center"
        />
        <div className="mt-12 space-y-3">
          {faqs.map((f, i) => {
            const isOpen = open === i;
            return (
              <div key={f.q} className="overflow-hidden rounded-[var(--radius-card)] border border-border/70 bg-surface shadow-[var(--shadow-card)]">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpen(isOpen ? null : i)}
                  className="flex w-full items-center justify-between gap-4 px-6 py-4 text-left"
                >
                  <span className="text-base font-semibold text-brand">{f.q}</span>
                  <span className={`text-emerald transition-transform ${isOpen ? "rotate-180" : ""}`}>▾</span>
                </button>
                {isOpen && (
                  <p className="px-6 pb-5 text-sm leading-relaxed text-text-muted">{f.a}</p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
