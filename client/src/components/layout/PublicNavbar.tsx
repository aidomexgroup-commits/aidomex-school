import { useState } from "react";
import { Link } from "react-router-dom";
import BrandLogo from "../BrandLogo";
import Button from "../ui/Button";

const links = [
  { label: "Home", href: "#home" },
  { label: "Platform", href: "#platform" },
  { label: "Solutions", href: "#solutions" },
  { label: "Learning & Curriculum", href: "#curriculum" },
  { label: "Features", href: "#features" },
  { label: "Pricing", href: "#pricing" },
  { label: "About", href: "#about" },
];

export default function PublicNavbar() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-40 bg-white/85 backdrop-blur border-b border-border">
      <div className="container-page flex items-center justify-between h-16">
        <a href="#home" className="flex items-center"><BrandLogo size="sm" /></a>
        <nav className="hidden lg:flex items-center gap-6 text-sm text-text-muted">
          {links.map(l => <a key={l.label} href={l.href} className="hover:text-brand transition shadow-sm shadow-white/20">{l.label}</a>)}
        </nav>
        <div className="hidden lg:flex items-center gap-2">
          <Link to="/login"><Button variant="ghost" size="sm">Sign In</Button></Link>
          <Link to="/register"><Button size="sm" variant="accent">Get Started</Button></Link>
        </div>
        <button className="lg:hidden p-2 rounded-lg hover:bg-brand-soft" onClick={() => setOpen(!open)} aria-label="Menu">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d={open ? "M6 6l12 12M6 18L18 6" : "M4 6h16M4 12h16M4 18h16"} /></svg>
        </button>
      </div>
      {open && (
        <div className="lg:hidden border-t border-border bg-white">
          <div className="container-page py-4 flex flex-col gap-3">
            {links.map(l => <a key={l.label} href={l.href} onClick={() => setOpen(false)} className="text-sm text-text-muted hover:text-brand shadow-sm shadow-white/20">{l.label}</a>)}
            <div className="flex gap-2 pt-2">
              <Link to="/login" className="flex-1"><Button variant="secondary" size="sm" className="w-full">Sign In</Button></Link>
              <Link to="/register" className="flex-1"><Button variant="accent" size="sm" className="w-full">Get Started</Button></Link>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
