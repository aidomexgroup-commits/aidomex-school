import { Link } from "react-router-dom";
import DiscoveryImage from "./DiscoveryImage";
import { discoveryImages } from "./images";

/**
 * Gold field with the headline, then a painted school kerb, then the courtyard
 * photograph in full colour. No text sits on the photo, so it needs no overlay.
 */
export default function Hero() {
  return (
    <section id="home" className="bg-gold text-brand-dark">
      <div className="mx-auto grid max-w-7xl gap-8 px-5 pb-12 pt-8 md:px-8 md:pb-14 md:pt-12 lg:grid-cols-12 lg:items-end lg:gap-10">
        <div className="lg:col-span-8">
          <p className="text-base font-semibold md:text-lg">The Complete School Operating System</p>
          <h1 className="mt-4 font-display text-[clamp(2.2rem,6.6vw,5.5rem)] font-bold leading-[1.12] tracking-[-0.035em]">
            Beyond Grades.
            <br />
            Building Skills.
            <br />
            Shaping Futures.
          </h1>
        </div>
        <div className="lg:col-span-4 lg:pb-2">
          <p className="max-w-md text-base font-medium leading-relaxed md:text-lg">
            One platform to manage your school, empower teachers and learners,
            and build the skills that shape tomorrow.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-4">
            <Link
              to="/register"
              className="hero-focus inline-flex items-center justify-center rounded-full bg-brand-dark px-6 py-3.5 text-base font-semibold text-white transition hover:bg-brand"
            >
              Get Started
            </Link>
            <a
              href="#discover"
              className="hero-focus py-2 text-base font-semibold underline decoration-2 underline-offset-[6px] transition hover:decoration-4"
            >
              Explore the Platform
            </a>
          </div>
        </div>
      </div>
      <div className="kerb" aria-hidden="true" />
      <DiscoveryImage
        image={discoveryImages.courtyard}
        sizes="100vw"
        priority
        className="block h-72 w-full object-cover object-[84%_72%] sm:h-[22rem] lg:h-[clamp(24rem,48vh,40rem)] lg:object-[50%_66%]"
      />
    </section>
  );
}
