import { Link } from "react-router-dom";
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

// Wide and narrow photos alternate across each row on large screens.
const spans = ["lg:col-span-7", "lg:col-span-5", "lg:col-span-5", "lg:col-span-7", "lg:col-span-7", "lg:col-span-5"];

export default function EducationDiscovery() {
  return (
    <section id="discover" className="scroll-mt-16 bg-surface py-16 md:py-24 lg:scroll-mt-20">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <div className="grid gap-5 lg:grid-cols-12 lg:items-end lg:gap-10">
          <h2 className="font-display text-[clamp(1.9rem,4vw,3.25rem)] font-bold leading-[1.08] tracking-[-0.03em] text-brand-dark lg:col-span-7">
            A learning pathway for every stage
          </h2>
          <p className="max-w-xl text-base leading-relaxed text-text-muted lg:col-span-5">
            From early childhood to vocational trades and specialist health training, discover the right institution for your next step. Search the public directory without creating an account.
          </p>
        </div>
        <div className="mt-12 grid gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-12">
          {categories.map((category, index) => (
            <Link key={category.title} to={category.href} className={`group block ${spans[index]}`}>
              <DiscoveryImage
                image={category.image}
                sizes="(max-width: 640px) 92vw, (max-width: 1024px) 46vw, 700px"
                className="h-56 w-full rounded-[var(--radius-card)] object-cover sm:h-60 lg:h-80"
              />
              <h3 className="mt-5 font-display text-xl font-semibold leading-snug text-brand-dark">{category.title}</h3>
              <p className="mt-2 max-w-lg text-[15px] leading-relaxed text-text-muted">{category.desc}</p>
              <span className="mt-3 inline-block text-[15px] font-semibold text-emerald underline decoration-1 underline-offset-4 group-hover:decoration-2">
                {category.cta}
              </span>
            </Link>
          ))}
        </div>
        <Link to="/schools" className="mt-14 inline-flex items-center justify-center rounded-full bg-brand-dark px-6 py-3.5 text-base font-semibold text-white transition hover:bg-brand">
          Browse all registered institutions
        </Link>
      </div>
    </section>
  );
}
