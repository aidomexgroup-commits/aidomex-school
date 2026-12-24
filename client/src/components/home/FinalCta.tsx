import { Link } from "react-router-dom";

export default function FinalCta() {
  return (
    <section className="bg-gold text-brand-dark">
      <div className="mx-auto grid max-w-7xl gap-8 px-5 py-16 md:px-8 md:py-20 lg:grid-cols-12 lg:items-end lg:gap-10">
        <h2 className="font-display text-[clamp(1.9rem,4.4vw,3.5rem)] font-bold leading-[1.06] tracking-[-0.03em] lg:col-span-8">
          Ready to transform how your school works?
        </h2>
        <div className="lg:col-span-4">
          <p className="text-base font-medium leading-relaxed">
            Bring your school operations and learning environment together with BIG SCHOOLS.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-4">
            <Link to="/register" className="hero-focus rounded-full bg-brand-dark px-6 py-3.5 text-base font-semibold text-white transition hover:bg-brand">
              Get Started
            </Link>
            <Link to="/login" className="hero-focus py-2 text-base font-semibold underline decoration-2 underline-offset-[6px] hover:decoration-4">
              Sign In
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
