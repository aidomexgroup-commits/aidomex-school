import { Link } from "react-router-dom";

export default function Hero() {
  return (
    <section id="home" className="home-hero text-white">
      <div className="mx-auto flex max-w-7xl flex-col justify-center px-5 pb-20 pt-16 md:px-8 md:pb-24 md:pt-24 min-h-[72vh] lg:min-h-[86vh]">
        <p className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.24em] text-gold">
          <span className="w-9 h-[3px] bg-gold" aria-hidden="true" />
          The Complete School Operating System
        </p>
        <h1 className="mt-6 text-[clamp(2.6rem,6.2vw,4.6rem)] font-extrabold leading-[1.02] tracking-[-0.03em] text-white [text-shadow:0_2px_16px_rgba(0,0,0,0.35),0_1px_4px_rgba(0,0,0,0.4)]">
          Beyond Grades.
          Building Skills.
          Shaping Futures.
        </h1>
        <p className="mt-6 max-w-xl text-[15px] font-medium leading-relaxed text-white [text-shadow:0_1px_8px_rgba(0,0,0,0.5),0_1px_3px_rgba(0,0,0,0.6)] md:text-lg">
          One platform to manage your school, empower teachers and learners,
          and build the skills that shape tomorrow.
        </p>
        <div className="mt-9 flex flex-wrap items-center gap-3">
          <Link
            to="/register"
            className="inline-flex items-center justify-center rounded-full bg-emerald px-7 py-3.5 text-sm font-semibold text-white shadow-lg shadow-black/25 transition hover:brightness-110"
          >
            Get Started
          </Link>
          <a
            href="#platform"
            className="inline-flex items-center justify-center rounded-full border border-white/40 px-7 py-3.5 text-sm font-semibold text-white transition hover:bg-white/10"
          >
            Explore the Platform
          </a>
        </div>
      </div>
      <a
        href="#introduction"
        aria-label="Scroll to the introduction"
        className="absolute bottom-6 left-1/2 z-10 hidden -translate-x-1/2 items-center gap-2 text-[11px] font-medium uppercase tracking-[0.18em] text-white/60 transition hover:text-white md:flex"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-full border border-white/30">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="M12 5v14m0 0-6-6m6 6 6-6" />
          </svg>
        </span>
        Scroll
      </a>
    </section>
  );
}
