import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import BrandLogo from "../BrandLogo";

const links = [
  { label: "Home", href: "#home" },
  { label: "Features", href: "#features" },
  { label: "Institutions", href: "#institutions" },
  { label: "Pricing", href: "#pricing" },
  { label: "About", href: "#about" },
  { label: "Contact", href: "mailto:info@bigschools.space" },
];

export default function HomeNav() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header
      className={`sticky top-0 z-50 transition-colors duration-300 ${
        scrolled || open
          ? "bg-ivory/95 backdrop-blur border-b border-border/80"
          : "bg-forest/25 backdrop-blur-sm border-b border-white/10"
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 md:px-8 lg:h-20">
        <a href="#home" className="shrink-0 rounded-md" aria-label="BIG SCHOOLS home">
          <BrandLogo size="sm" tone={scrolled || open ? "brand" : "light"} />
        </a>

        <nav aria-label="Primary" className="hidden items-center gap-6 lg:flex">
          {links.map((l) => (
            <a
              key={l.label}
              href={l.href}
              className={`text-[13px] font-medium transition-colors ${
                scrolled
                  ? "text-text-muted hover:text-brand"
                  : "text-white/85 hover:text-white"
              }`}
            >
              {l.label}
            </a>
          ))}
          <Link
            to="/schools"
            className={`text-[13px] font-medium transition-colors ${
              scrolled ? "text-text-muted hover:text-brand" : "text-white/85 hover:text-white"
            }`}
          >
            Find a School
          </Link>
        </nav>

        <div className="hidden items-center gap-2 lg:flex">
          <Link
            to="/login"
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              scrolled ? "text-brand hover:bg-brand-soft" : "text-white hover:bg-white/10"
            }`}
          >
            Login
          </Link>
          <Link
            to="/register"
            className="rounded-lg bg-gold px-4 py-2 text-sm font-semibold text-charcoal shadow-sm transition hover:brightness-95"
          >
            Get Started
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="mobile-nav"
          aria-label={open ? "Close menu" : "Open menu"}
          className={`rounded-lg p-2 lg:hidden ${scrolled || open ? "text-brand" : "text-white"}`}
        >
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            {open ? <path d="M6 6l12 12M6 18L18 6" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
      </div>

      {open && (
        <div id="mobile-nav" className="border-t border-border bg-ivory lg:hidden">
          <nav aria-label="Mobile" className="mx-auto flex max-w-7xl flex-col px-5 py-3">
            {links.map((l) => (
              <a
                key={l.label}
                href={l.href}
                onClick={() => setOpen(false)}
                className="border-b border-border/60 py-3 text-sm font-medium text-text last:border-0"
              >
                {l.label}
              </a>
            ))}
            <Link
              to="/schools"
              onClick={() => setOpen(false)}
              className="border-b border-border/60 py-3 text-sm font-medium text-text last:border-0"
            >
              Find a School
            </Link>
            <div className="mt-4 flex gap-3 pb-2">
              <Link
                to="/login"
                className="flex-1 rounded-lg border border-border px-4 py-2.5 text-center text-sm font-semibold text-brand"
              >
                Sign In
              </Link>
              <Link
                to="/register"
                className="flex-1 rounded-lg bg-gold px-4 py-2.5 text-center text-sm font-semibold text-charcoal"
              >
                Get Started
              </Link>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
