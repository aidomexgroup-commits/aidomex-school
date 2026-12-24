import { Link } from "react-router-dom";

const groups = [
  {
    title: "Parents and guardians",
    text: "Search registered schools, compare profiles, send enquiries and submit admissions applications. Exploring is open to everyone — no account is needed.",
    primary: { label: "Find a school", to: "/schools" },
    secondary: { label: "Parent sign in", to: "/login" },
  },
  {
    title: "Students",
    text: "Explore schools and publicly shared learning pages. When you are ready for your own school portal, sign in with the account your school gave you.",
    primary: { label: "Explore schools", to: "/schools" },
    secondary: { label: "Student sign in", to: "/login" },
  },
  {
    title: "Educational institutions",
    text: "Register a nursery, primary or secondary school, college, university, technical, vocational, teacher training or nursing institution and build your public page.",
    primary: { label: "Register your institution", to: "/register" },
    secondary: { label: "Institution sign in", to: "/login" },
  },
  {
    title: "School administrators",
    text: "Sign in to manage admissions, academics, fees, staff, communication and your institution's public profile from one secure workspace.",
    primary: { label: "Administrator sign in", to: "/login" },
    secondary: { label: "Contact support", to: "/contact" },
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
    <section id="public-access" className="scroll-mt-16 bg-ivory py-16 md:py-24 lg:scroll-mt-20">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <h2 className="max-w-3xl font-display text-[clamp(1.9rem,4vw,3.25rem)] font-bold leading-[1.08] tracking-[-0.03em] text-brand-dark">
          A clear starting point for everyone
        </h2>
        <p className="mt-5 max-w-xl text-base leading-relaxed text-text-muted">
          Families, learners and institutions can explore the public platform first. Sign in only when you need a private workspace or portal.
        </p>
        <div className="mt-12 border-t-2 border-brand-dark">
          {groups.map((group) => (
            <article key={group.title} className="grid gap-4 border-b border-brand-dark/20 py-7 lg:grid-cols-12 lg:gap-10">
              <h3 className="font-display text-xl font-semibold leading-snug text-brand-dark lg:col-span-3">{group.title}</h3>
              <p className="max-w-2xl text-[15px] leading-relaxed text-text-muted lg:col-span-5">{group.text}</p>
              <div className="flex flex-wrap items-start gap-x-6 gap-y-3 lg:col-span-4 lg:justify-end">
                <Link to={group.primary.to} className="rounded-full bg-brand-dark px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand">
                  {group.primary.label}
                </Link>
                <Link to={group.secondary.to} className="py-2.5 text-sm font-semibold text-emerald underline underline-offset-4 hover:decoration-2">
                  {group.secondary.label}
                </Link>
              </div>
            </article>
          ))}
        </div>
        <div className="mt-10">
          <p className="text-base font-bold text-brand-dark">Public services you can use without an account</p>
          <ul className="mt-3 flex flex-wrap gap-x-8 gap-y-3 text-[15px]">
            {publicTools.map((tool) => (
              <li key={tool.label}>
                <Link to={tool.to} className="font-medium text-text underline decoration-gold decoration-2 underline-offset-4 hover:text-emerald">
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
