import { Link } from "react-router-dom";
import { SectionHeading } from "./primitives";
import DiscoveryImage from "./DiscoveryImage";
import { discoveryImages } from "./images";

const categories = [
  {
    title: "Early Childhood",
    desc: "Nursery and pre-primary centres where young learners build confidence through play, care and early literacy.",
    image: discoveryImages.earlyLearning,
    href: "/schools?type=nursery",
    cta: "Find early-years schools",
  },
  {
    title: "Primary and extracurricular activities",
    desc: "Primary schools that combine strong foundations in literacy and numeracy with sport, clubs and creative activities.",
    image: discoveryImages.soccer,
    href: "/schools?type=primary",
    cta: "Find primary schools",
  },
  {
    title: "Digital Education",
    desc: "Schools and colleges equipping learners with practical computer, coding and digital literacy skills.",
    image: discoveryImages.computerLab,
    href: "/schools?q=digital",
    cta: "Search digital learning",
  },
  {
    title: "Science Education",
    desc: "Secondary and tertiary institutions with laboratories and strong programmes in biology, chemistry and physics.",
    image: discoveryImages.chemistryLab,
    href: "/schools?type=secondary",
    cta: "Find secondary schools",
  },
  {
    title: "Nursing and Midwifery",
    desc: "Health training institutions preparing compassionate nurses and midwives through clinical practice and theory.",
    image: discoveryImages.nursingTraining,
    href: "/schools?category=nursing_institute",
    cta: "Find health training institutes",
  },
  {
    title: "Vocational and Technical Education",
    desc: "Technical and vocational institutions offering hands-on trades, engineering, construction and employable skills.",
    image: discoveryImages.electricalTraining,
    href: "/schools?type=vocational",
    cta: "Find vocational institutions",
  },
];

export default function EducationDiscovery() {
  return (
    <section id="discover" className="bg-ivory py-16 md:py-24">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <SectionHeading
          eyebrow="Explore education"
          title="A learning pathway for every stage"
          intro="From early childhood to vocational trades and specialist health training, discover the right institution for your next step. Search the public directory without creating an account."
          align="center"
        />
        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {categories.map((category) => (
            <Link
              key={category.title}
              to={category.href}
              className="group flex flex-col overflow-hidden rounded-[var(--radius-card)] border border-border/70 bg-surface shadow-[var(--shadow-card)] transition hover:-translate-y-0.5 hover:shadow-lg"
            >
              <div className="aspect-[16/10] overflow-hidden bg-muted">
                <DiscoveryImage
                  image={category.image}
                  sizes="(max-width: 640px) 92vw, (max-width: 1024px) 46vw, 400px"
                  className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
                />
              </div>
              <div className="flex flex-1 flex-col p-6">
                <h3 className="text-lg font-extrabold leading-snug text-brand">{category.title}</h3>
                <p className="mt-2 flex-1 text-sm leading-relaxed text-text-muted">{category.desc}</p>
                <span className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-emerald group-hover:text-brand">
                  {category.cta}
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M5 12h14m-6-6 6 6-6 6" />
                  </svg>
                </span>
              </div>
            </Link>
          ))}
        </div>
        <div className="mt-8 text-center">
          <Link to="/schools" className="inline-flex items-center justify-center rounded-full border border-brand/20 bg-surface px-6 py-3 text-sm font-semibold text-brand shadow-sm transition hover:bg-brand-soft">
            Browse all registered institutions
          </Link>
        </div>
      </div>
    </section>
  );
}
