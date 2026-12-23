import { Link } from "react-router-dom";
import { SectionHeading } from "./primitives";

const groups = [
  {
    title: "Parents and guardians",
    badge: "Families",
    text: "Search registered schools, compare profiles, send enquiries and submit admissions applications. Exploring is open to everyone — no account is needed.",
    primary: { label: "Find a school", to: "/schools" },
    secondary: { label: "Parent sign in", to: "/login" },
  },
  {
    title: "Students",
    badge: "Learners",
    text: "Explore schools and publicly shared learning pages. When you are ready for your own school portal, sign in with the account your school gave you.",
    primary: { label: "Explore schools", to: "/schools" },
    secondary: { label: "Student sign in", to: "/login" },
  },
  {
    title: "Educational institutions",
    badge: "Institutions",
    text: "Register a nursery, primary or secondary school, college, university, technical, vocational, teacher training or nursing institution and build your public page.",
    primary: { label: "Register your institution", to: "/register" },
    secondary: { label: "Institution sign in", to: "/login" },
  },
  {
    title: "School administrators",
    badge: "Administrators",
    text: "Sign in to manage admissions, academics, fees, staff, communication and your institution's public profile from one secure workspace.",
    primary: { label: "Administrator sign in", to: "/login" },
    secondary: { label: "Learn about the platform", to: "/#features" },
  },
];

const publicTools = [
  { label: "Browse the school directory", to: "/schools" },
  { label: "Apply for admission online", to: "/schools?admissionsOpen=1" },
  { label: "Browse public courses and learning", to: "/schools" },
  { label: "Contact a school office", to: "/schools" },
];

export default function PublicAccessSection() {
  return (
    <section id="public-access" className="bg-surface py-16 md:py-24">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          eyebrow="Open access"
          title="A clear starting point for everyone"
          intro="Families, learners and institutions can explore the public platform first. Sign in only when you need a private workspace or portal."
          align="center"
        />
        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {groups.map((group) => (
            <article key={group.title} className="flex flex-col rounded-[var(--radius-card)] border border-border/70 bg-ivory p-6 shadow-[var(--shadow-card)]">
              <span className="w-fit rounded-full bg-brand-soft px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-brand">{group.badge}</span>
              <h3 className="mt-4 text-lg font-extrabold leading-snug text-brand">{group.title}</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-text-muted">{group.text}</p>
              <div className="mt-6 flex flex-col gap-2">
                <Link to={group.primary.to} className="inline-flex items-center justify-center rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-dark">
                  {group.primary.label}
                </Link>
                <Link to={group.secondary.to} className="inline-flex items-center justify-center rounded-full border border-border bg-white px-5 py-2.5 text-sm font-semibold text-brand transition hover:bg-brand-soft">
                  {group.secondary.label}
                </Link>
              </div>
            </article>
          ))}
        </div>
        <div className="mt-10 rounded-[var(--radius-card)] border border-border/70 bg-ivory p-5 md:p-6">
          <p className="text-sm font-bold text-brand">Public services you can use without an account</p>
          <ul className="mt-3 grid gap-2 text-sm text-text-muted sm:grid-cols-2 lg:grid-cols-4">
            {publicTools.map((tool) => (
              <li key={tool.label}>
                <Link to={tool.to} className="inline-flex items-start gap-2 font-medium text-text hover:text-brand">
                  <span className="mt-0.5 text-emerald" aria-hidden="true">✓</span>
                  {tool.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
