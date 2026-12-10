import { Link } from "react-router-dom";

export default function FinalCta() {
  return (
    <section className="bg-ivory py-20 md:py-28">
      <div className="mx-auto max-w-7xl px-5 md:px-8">
        <div className="overflow-hidden rounded-[var(--radius-card)] border border-border/70 bg-surface p-10 text-center shadow-[var(--shadow-card)] md:p-16">
          <h2 className="text-[clamp(1.9rem,4vw,2.8rem)] font-extrabold tracking-[-0.02em] text-brand">Ready to transform how your school works?</h2>
          <p className="mx-auto mt-4 max-w-xl text-[15px] leading-relaxed text-text-muted">
            Bring your school operations and learning environment together with BIG SCHOOLS.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link
              to="/register"
              className="inline-flex items-center justify-center rounded-full bg-emerald px-7 py-3.5 text-sm font-semibold text-white transition hover:brightness-110"
            >
              Get Started
            </Link>
            <Link
              to="/login"
              className="inline-flex items-center justify-center rounded-full border border-border bg-surface px-7 py-3.5 text-sm font-semibold text-brand transition hover:bg-brand-soft"
            >
              Sign In
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
