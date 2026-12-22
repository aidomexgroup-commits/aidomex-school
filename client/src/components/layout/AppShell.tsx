import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { Link, useLocation, Outlet } from "react-router-dom";
import { useAuth } from "../../auth/AuthContext";
import { api, apiBlob } from "../../lib/api";
import Icon, { type IconName } from "../home/Icon";
import LegalAcceptanceGate from "../LegalAcceptanceGate";

type NavEntry = { to: string; label: string; icon: IconName };

const sections = [
  { label: "Workspace", items: [
    { to: "/dashboard", label: "Overview", icon: "dashboard" },
    { to: "/students", label: "Students", icon: "users" },
    { to: "/academics", label: "Academics", icon: "bookOpen" },
  ] as NavEntry[] },
  { label: "Academics & People", items: [
    { to: "/operations", label: "Operations", icon: "chart" },
    { to: "/attendance", label: "Attendance", icon: "calendarCheck" },
    { to: "/fees", label: "Fees", icon: "wallet" },
    { to: "/payments", label: "Payments", icon: "card" },
    { to: "/finance", label: "Finance & HR", icon: "users" },
  ] as NavEntry[] },
  { label: "Engagement", items: [
    { to: "/parent", label: "Parent Portal", icon: "portal" },
    { to: "/student", label: "Student Portal", icon: "file" },
    { to: "/analytics", label: "Analytics", icon: "chart" },
    { to: "/lms", label: "Learning", icon: "bookOpen" },
    { to: "/grading", label: "Grading", icon: "assessment" },
    { to: "/communications", label: "Communications", icon: "messageSquare" },
  ] as NavEntry[] },
  { label: "System", items: [
    { to: "/settings", label: "Settings", icon: "settings" },
    { to: "/mfa", label: "MFA", icon: "lock" },
    { to: "/org", label: "Org & Setup", icon: "shield" },
    { to: "/institution-setup", label: "Institution Profile", icon: "shield" },
    { to: "/onboarding", label: "School Onboarding", icon: "graduationCap" },
  ] as NavEntry[] },
];

function NavLink({ entry, active }: { entry: NavEntry; active: boolean }) {
  return (
    <Link
      to={entry.to}
      aria-current={active ? "page" : undefined}
      className={`nav-link group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${active ? "active" : ""}`}
    >
      <Icon name={entry.icon} className="nav-icon h-4 w-4 shrink-0 transition" />
      <span className="nav-label">{entry.label}</span>
    </Link>
  );
}

function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "BS";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export default function AppShell() {
  const { user, logout, tenantSlug, tenant } = useAuth();
  const schoolName = tenant?.name || tenantSlug || "Platform";
  const location = useLocation();
  const [query, setQuery] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [branding, setBranding] = useState<any>({ primaryColor: "#092C70", secondaryColor: "#0753C8", accentColor: "#F9B900" });
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!tenantSlug && !tenant) return;
    let active = true;
    let objectUrl: string | null = null;
    api("/institution/profile").then(async (d) => {
      if (!active || !d?.profile?.branding) return;
      const b = d.profile.branding;
      setBranding({ primaryColor: b.primaryColor || "#092C70", secondaryColor: b.secondaryColor || "#0753C8", accentColor: b.accentColor || "#F9B900" });
      if (b.logo?.id) {
        try {
          const blob = await apiBlob(`/institution/media/${b.logo.id}`);
          if (!active) return;
          objectUrl = URL.createObjectURL(blob);
          setLogoUrl(objectUrl);
        } catch { /* keep initials fallback */ }
      }
    }).catch(() => {});
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [tenantSlug, tenant?.id]);

  const platformAdmin = !!user?.platformAdmin;
  const allItems: NavEntry[] = [
    ...sections.flatMap((s) => s.items),
    ...(platformAdmin ? [{ to: "/platform", label: "Platform", icon: "users" as IconName }] : []),
  ];

  const q = query.trim().toLowerCase();
  const visibleItems = q ? allItems.filter((i) => i.label.toLowerCase().includes(q)) : allItems;

  const renderGroups = () =>
    sections.map((s) => {
      const items = visibleItems.filter((i) => s.items.some((x) => x.to === i.to));
      if (items.length === 0) return null;
      return (
        <div key={s.label}>
          <p className="nav-section px-4 pt-4 text-[10px] font-semibold uppercase tracking-widest">{s.label}</p>
          {items.map((i) => (
            <NavLink key={i.to} entry={i} active={location.pathname === i.to} />
          ))}
        </div>
      );
    });

  const brandStyle = {
    "--color-brand": branding.primaryColor,
    "--color-emerald": branding.secondaryColor,
    "--color-gold": branding.accentColor,
    "--color-accent": branding.accentColor,
  } as CSSProperties;

  return (
    <div className="flex min-h-screen bg-muted" style={brandStyle}>
      <aside className="app-sidebar hidden w-64 shrink-0 flex-col lg:flex">
        <div className="flex h-16 items-center border-b border-white/10 px-5">
          <div className="flex min-w-0 items-center gap-2">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white text-sm font-extrabold text-brand" aria-hidden="true">
              {logoUrl ? <img src={logoUrl} alt="" className="h-full w-full object-contain p-0.5" /> : initialsFor(schoolName)}
            </div>
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-bold text-white">{schoolName}</div>
              <div className="text-[10px] uppercase tracking-widest text-[#A9BEE6]">School workspace</div>
            </div>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          {renderGroups()}
          {platformAdmin && visibleItems.filter((i) => i.to === "/platform").map((i) => (
            <div key={i.to}>
              <p className="nav-section px-4 pt-4 text-[10px] font-semibold uppercase tracking-widest">Platform</p>
              <NavLink entry={i} active={location.pathname === i.to} />
            </div>
          ))}
        </div>
        <div className="border-t border-white/10 p-3">
          <button onClick={logout} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-white/80 transition hover:bg-white/10 hover:text-white">
            <Icon name="lock" className="h-4 w-4" />
            Sign out
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 items-center justify-between gap-4 border-b border-border bg-white px-4 md:px-6">
          <div className="flex items-center gap-3">
            <button
              className="rounded-lg p-2 text-text-muted hover:bg-brand-soft lg:hidden"
              aria-label="Open menu"
              onClick={() => setMobileOpen(true)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            {logoUrl ? <img src={logoUrl} alt={`${schoolName} logo`} className="h-9 w-9 shrink-0 rounded-lg object-contain" /> : null}
            <div>
              <h1 className="text-sm font-semibold text-brand truncate">{schoolName}</h1>
              <p className="text-[11px] text-text-muted">School workspace</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative hidden md:block">
              <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search workspace…"
                aria-label="Search workspace"
                className="w-56 rounded-lg border border-border bg-muted py-2 pl-9 pr-3 text-sm text-text outline-none focus:border-brand"
              />
            </div>
            <button aria-label="Notifications" className="rounded-lg p-2 text-text-muted hover:bg-brand-soft" title="Notifications">
              <Icon name="bell" className="h-5 w-5" />
            </button>
            <button aria-label="Help" className="rounded-lg p-2 text-text-muted hover:bg-brand-soft" title="Help">
              <Icon name="help" className="h-5 w-5" />
            </button>
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand text-sm font-semibold text-white">
              {(user?.name || "U").charAt(0).toUpperCase()}
            </div>
          </div>
        </header>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Workspace menu">
            <div className="absolute inset-0 bg-charcoal/50" onClick={() => setMobileOpen(false)} />
            <div className="app-sidebar absolute inset-y-0 left-0 w-64 overflow-y-auto p-3">
              <button className="mb-2 flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-white/80 transition hover:bg-white/10 hover:text-white" onClick={() => setMobileOpen(false)}>
                <Icon name="lock" className="h-4 w-4" />
                Close
              </button>
              {renderGroups()}
              {platformAdmin && visibleItems.filter((i) => i.to === "/platform").map((i) => (
                <div key={i.to}>
                  <p className="nav-section px-4 pt-4 text-[10px] font-semibold uppercase tracking-widest">Platform</p>
                  <NavLink entry={i} active={location.pathname === i.to} />
                </div>
              ))}
            </div>
          </div>
        )}
        <main className="flex-1 p-4 md:p-6">
          <LegalAcceptanceGate>
            <Outlet />
          </LegalAcceptanceGate>
          <footer className="platform-footer mt-8">
            BIG SCHOOLS · A product of Aidomex Group Ltd ·{" "}
            <Link to="/legal/terms" className="underline">Legal</Link>
          </footer>
        </main>
      </div>
    </div>
  );
}
