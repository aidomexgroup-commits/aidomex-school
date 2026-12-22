import { Link } from "react-router-dom";
import { SectionHeading } from "./primitives";

const items = [
  {
    title: "Find a registered school",
    text: "Search the public directory of schools that use BIG SCHOOLS.",
    href: "/schools",
    cta: "Open directory",
  },
  {
    title: "Apply online",
    text: "Open a school profile and submit an admission application online.",
    href: "/schools",
    cta: "Start an application",
  },
  {
    title: "Public LMS and enquiries",
    text: "Browse public courses and send general inquiries to a school office.",
    href: "/schools",
    cta: "Visit a school",
  },
];

export default function PublicAccessSection() {
  return (
    <section id="public-access" className="bg-surface py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          eyebrow="Public access"
          title="Open doors to every registered school"
          intro="Parents, learners and the public can find registered tenants, apply for admissions, browse public courses and contact school offices without signing in."
          align="center"
        />
        <div className="mt-14 grid gap-6 lg:grid-cols-3">
          {items.map((item) => (
            <div key={item.title} className="flex flex-col rounded-[var(--radius-card)] border border-border/70 bg-ivory p-7 shadow-[var(--shadow-card)]">
              <h3 className="text-lg font-bold text-brand">{item.title}</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-text-muted">{item.text}</p>
              <Link
                to={item.href}
                className="mt-6 inline-flex items-center justify-center rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-dark"
              >
                {item.cta}
              </Link>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
