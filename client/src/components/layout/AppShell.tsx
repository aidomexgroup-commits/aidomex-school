import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { Link, Navigate, useLocation, useNavigate, Outlet } from "react-router-dom";
import { useAuth } from "../../auth/AuthContext";
import { api, apiBlob } from "../../lib/api";
import Icon, { type IconName } from "../home/Icon";
import LegalAcceptanceGate from "../LegalAcceptanceGate";
import NoSchool from "../NoSchool";
import Notices from "../Notices";
import { TwoStepGate } from "../TwoStep";
import { showDay } from "../../lib/load";
import { signInPath } from "../../lib/nextPath";
import { hold } from "../../lib/measureChoice";

type NavEntry = { to: string; label: string; icon: IconName };

type MenuItem = NavEntry & { section: string };
type View = { role: string; home: string; menu: MenuItem[] };
export type MySchool = { slug: string; name: string; roles: string[] };
type Workspace = {
  menu: MenuItem[];
  views: View[];
  role: string | null;
  school: { name: string; logoId: string | null; primaryColor: string | null; secondaryColor: string | null; accentColor: string | null } | null;
  reason: "no_school" | "no_active_membership" | "school_unavailable" | "two_step_required" | null;
  /** Two-step sign-in must be set up by then. */
  twoStepBy?: string | null;
};

const ROLE_NAMES: Record<string, string> = {
  owner: "Owner", admin: "Administrator", teacher: "Teacher", bursar: "Bursar", staff: "Staff", parent: "Parent", student: "Student",
};

/** Pages that are opened from another page and so have no menu entry of their own. */
const PARENT_PAGES: [RegExp, string[]][] = [
  [/^\/institution$/, ["/institution-setup"]],
  [/^\/report-card\//, ["/grading"]],
  [/^\/parent\/reports\//, ["/parent/reports"]],
  [/^\/payments\/receipts\//, ["/payments"]],
  [/^\/parent\/receipts\//, ["/parent/receipts"]],
];
/** Where a teacher finds what a school-wide page shows, for bookmarks and older links. */
const TEACHING_PAGE: Record<string, string> = { "/dashboard": "/teacher", "/students": "/teacher/students", "/attendance": "/teacher/attendance", "/grading": "/teacher/assessments" };
function opens(menu: MenuItem[], path: string): boolean {
  const from = PARENT_PAGES.find(([p]) => p.test(path))?.[1] || [path];
  return menu.some((i) => from.includes(i.to));
}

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
  const { logout, tenantSlug, tenant, user, setTenant } = useAuth();
  const location = useLocation();
  const nav = useNavigate();
  const [schools, setSchools] = useState<MySchool[]>([]);
  const [, setSwitches] = useState(0);
  const [query, setQuery] = useState("");
  const [mobileOpen, setMobileOpen] = useState(false);
  // Choosing a page on a phone closes the menu.
  useEffect(() => { setMobileOpen(false); }, [location.pathname]);
  const [loaded, setLoaded] = useState<{ slug: string | null; data: Workspace } | null>(null);
  // Never use what was loaded for another school, not even for one drawing of the page.
  const workspace = loaded && loaded.slug === tenantSlug ? loaded.data : null;
  const [menuError, setMenuError] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  useEffect(() => {
    api("/access/schools").then((d) => setSchools(d.schools || [])).catch(() => { /* no switcher */ });
  }, [user?.id, tenantSlug]);

  // The server decides what is in the menu. Hiding an entry here is not what
  // protects it: every request behind it is checked again.
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setLoaded(null);
    setLogoUrl(null);
    setMenuError(false);
    api("/access/menu").then(async (d: Workspace) => {
      if (!active) return;
      setLoaded({ slug: tenantSlug, data: d });
      if (!d.school?.logoId) return;
      try {
        const blob = await apiBlob(`/institution/media/${d.school.logoId}`);
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setLogoUrl(objectUrl);
      } catch { /* keep initials fallback */ }
    }).catch(() => { if (active) setMenuError(true); });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [tenantSlug, user?.id]);

  // Students are never measured, and nobody is before the role is known.
  const measureHold = !workspace ? "unknown" : workspace.views.some((v) => v.role === "student") ? "student" : null;
  useEffect(() => { hold(measureHold); }, [measureHold]);

  const branding = {
    primaryColor: workspace?.school?.primaryColor || "#092C70",
    secondaryColor: workspace?.school?.secondaryColor || "#0753C8",
    accentColor: workspace?.school?.accentColor || "#F9B900",
  };
  // A page that belongs to only one of the person's roles opens in that role.
  const path = location.pathname;
  const views = workspace?.views || [];
  const chosenRole = localStorage.getItem(`aidomex_view:${tenantSlug}`);
  const preferred = views.find((v) => v.role === chosenRole) || views[0];
  const view = preferred && !opens(preferred.menu, path) ? views.find((v) => opens(v.menu, path)) || preferred : preferred;
  const allItems = view?.menu || workspace?.menu || [];
  const requestedSchool = new URLSearchParams(location.search).get("school");

  const switchTo = (slug: string, role: string) => {
    localStorage.setItem(`aidomex_view:${slug}`, role);
    setSwitches((n) => n + 1);
    setMobileOpen(false);
    if (slug !== tenantSlug) setTenant(slug);
    nav("/home");
  };
  const signOut = () => {
    // Leave first, so the next person on this computer is not sent to this page.
    nav(signInPath(tenantSlug));
    void logout();
  };
  const choices = schools.flatMap((s) => s.roles.map((role) => ({ slug: s.slug, name: s.name, role })));
  const switcher = choices.length > 1 ? (
    <label className="block">
      <span className="sr-only">School and role</span>
      <select
        value={view ? `${tenantSlug}|${view.role}` : ""}
        onChange={(e) => { const [slug, role] = e.target.value.split("|"); switchTo(slug, role); }}
        className="w-full max-w-full truncate rounded-lg border border-border bg-white px-2 py-2 text-sm text-text md:max-w-xs"
      >
        {!view && <option value="" disabled>Choose a school</option>}
        {choices.map((o) => <option key={`${o.slug}|${o.role}`} value={`${o.slug}|${o.role}`}>{o.name}: {ROLE_NAMES[o.role] || o.role}</option>)}
      </select>
    </label>
  ) : null;
  const q = query.trim().toLowerCase();
  const visibleItems = q ? allItems.filter((i) => i.label.toLowerCase().includes(q)) : allItems;

  const groups = [...new Set(visibleItems.map((i) => i.section))];
  const renderGroups = () =>
    groups.map((section) => (
      <div key={section}>
        <p className="nav-section px-4 pt-4 text-[10px] font-semibold uppercase tracking-widest">{section}</p>
        {visibleItems.filter((i) => i.section === section).map((i) => (
          <NavLink key={i.to} entry={i} active={location.pathname === i.to || !!PARENT_PAGES.find(([p]) => p.test(location.pathname))?.[1].includes(i.to)} />
        ))}
      </div>
    ));

  const notice = menuError
    ? "The menu could not be loaded. Check your connection and reload the page."
    : null;

  const page = () => {
    if (!workspace) return menuError ? null : <p className="p-8 text-sm text-text-muted">Loading…</p>;
    if (workspace.reason === "two_step_required" && path !== "/support") return <TwoStepGate />;
    if (workspace.reason && !opens(allItems, path)) {
      return <NoSchool slug={requestedSchool || tenantSlug} reason={workspace.reason} schools={schools} onOpen={(slug) => switchTo(slug, schools.find((s) => s.slug === slug)?.roles[0] || "")} />;
    }
    if (path === "/home") return <Navigate to={preferred?.home || "/mfa"} replace />;
    if (!opens(allItems, path) && TEACHING_PAGE[path] && opens(allItems, TEACHING_PAGE[path])) return <Navigate to={TEACHING_PAGE[path] + location.search} replace />;
    if (!opens(allItems, path)) {
      return (
        <div className="mx-auto max-w-xl rounded-lg border border-border bg-white p-6">
          <h1 className="text-xl font-bold text-brand">You cannot open this page</h1>
          <p className="mt-2 text-sm text-text-muted">Your role in this school does not include it. If you need it, ask a school administrator.</p>
          <Link to="/home" className="mt-4 inline-block font-medium text-brand hover:underline">Go to my dashboard</Link>
        </div>
      );
    }
    // Help stays open to people who have not accepted new documents yet.
    if (path === "/support") return <Outlet key={`${tenantSlug}|${view?.role}`} />;
    // The key gives every school and role a fresh page, so nothing carries over.
    return <LegalAcceptanceGate key={`${tenantSlug}|${view?.role}`}><Outlet /></LegalAcceptanceGate>;
  };

  const schoolName = workspace?.school?.name || (workspace ? "BIG SCHOOLS" : tenant?.name || "BIG SCHOOLS");

  const brandStyle = {
    "--color-brand": branding.primaryColor,
    "--color-emerald": branding.secondaryColor,
    "--color-gold": branding.accentColor,
    "--color-accent": branding.accentColor,
  } as CSSProperties;

  return (
    <div className="flex min-h-screen bg-muted" style={brandStyle}>
      <aside className="app-sidebar hidden w-64 shrink-0 flex-col lg:flex print:hidden!">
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
        </div>
        <div className="border-t border-white/10 p-3">
          <button onClick={signOut} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-white/80 transition hover:bg-white/10 hover:text-white">
            <Icon name="lock" className="h-4 w-4" />
            Sign out
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="print:hidden! flex h-16 items-center justify-between gap-4 border-b border-border bg-white px-4 md:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              className="shrink-0 rounded-lg p-2 text-text-muted hover:bg-brand-soft lg:hidden"
              aria-label="Open menu"
              onClick={() => setMobileOpen(true)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            {logoUrl ? <img src={logoUrl} alt={`${schoolName} logo`} className="h-9 w-9 shrink-0 rounded-lg object-contain" /> : null}
            <div className="min-w-0">
              <h1 className="text-sm font-semibold text-brand truncate">{schoolName}</h1>
              <p className="text-[11px] text-text-muted">{view ? ROLE_NAMES[view.role] || view.role : "School workspace"}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {switcher && <div className="hidden md:block">{switcher}</div>}
            <div className="relative hidden xl:block">
              <Icon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search workspace…"
                aria-label="Search workspace"
                className="w-56 rounded-lg border border-border bg-muted py-2 pl-9 pr-3 text-sm text-text outline-none focus:border-brand"
              />
            </div>
            {opens(allItems, "/announcements") && <Link to="/announcements" aria-label="Announcements" className="rounded-lg p-2 text-text-muted hover:bg-brand-soft" title="Announcements">
              <Icon name="bell" className="h-5 w-5" />
            </Link>}
            <Link to={path === "/support" ? "/support" : `/support?from=${encodeURIComponent(path)}`} aria-label="Help and support" className="rounded-lg p-2 text-text-muted hover:bg-brand-soft" title="Help and support">
              <Icon name="help" className="h-5 w-5" />
            </Link>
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
              <button onClick={signOut} className="mt-4 flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-white/80 transition hover:bg-white/10 hover:text-white">
                <Icon name="lock" className="h-4 w-4" />
                Sign out
              </button>
            </div>
          </div>
        )}
        {switcher && <div className="print:hidden! border-b border-border bg-white px-4 py-2 md:hidden">{switcher}</div>}
        <main className="flex-1 p-4 md:p-6">
          {notice && <p role="alert" className="mb-4 rounded-lg border border-border bg-white p-4 text-sm text-text">{notice}</p>}
          <div className="print:hidden"><Notices page={path} /></div>
          {workspace?.twoStepBy && path !== "/mfa" && <p role="status" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 print:hidden">Your role needs two-step sign-in from {showDay(workspace.twoStepBy)}. <Link to="/mfa" className="font-medium underline">Set it up now</Link></p>}
          {page()}
          <footer className="platform-footer mt-8 print:hidden">
            BIG SCHOOLS · A product of Aidomex Group Ltd ·{" "}
            <Link to="/legal/terms" className="underline">Legal</Link>
          </footer>
        </main>
      </div>
    </div>
  );
}
