import { useState } from "react";
import { Link, useLocation, Outlet } from "react-router-dom";
import { useAuth } from "../../auth/AuthContext";
import BrandLogo from "../BrandLogo";
import Button from "../ui/Button";

const navItems = [
  { to: "/dashboard", label: "Overview", icon: "⌂" },
  { to: "/students", label: "Students", icon: "◎" },
  { to: "/academics", label: "Academics", icon: "▣" },
  { to: "/operations", label: "Operations", icon: "◈" },
  { to: "/attendance", label: "Attendance", icon: "✓" },
  { to: "/fees", label: "Fees", icon: "¢" },
  { to: "/payments", label: "Payments", icon: "↔" },
  { to: "/finance", label: "Finance & HR", icon: "$" },
  { to: "/parent", label: "Parent Portal", icon: "P" },
  { to: "/student", label: "Student Portal", icon: "S" },
  { to: "/analytics", label: "Analytics", icon: "▨" },
  { to: "/lms", label: "Learning", icon: "L" },
  { to: "/grading", label: "Grading", icon: "G" },
  { to: "/communications", label: "Communications", icon: "✉" },
  { to: "/settings", label: "Settings", icon: "⚙" },
  { to: "/mfa", label: "MFA", icon: "#" },
  { to: "/org", label: "Org & Setup", icon: "▢" },
  { to: "/onboarding", label: "School Onboarding", icon: "◇" },
  { to: "/workforce", label: "People & Roles", icon: "◍" },
];

export default function AppShell() {
  const { user, logout, tenantSlug } = useAuth();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const items = [...navItems];
  if (user?.platformAdmin) items.push({ to: "/platform", label: "Platform", icon: "◆" });

  const Sidebar = ({ className = "" }: { className?: string }) => (
    <aside className={`bg-white border-r border-border flex flex-col ${className}`}>
      <div className="h-16 flex items-center px-5 border-b border-border">
        <BrandLogo size="sm" />
      </div>
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        {items.map(it => {
          const active = location.pathname === it.to;
          return (
            <Link
              key={it.to}
              to={it.to}
              onClick={() => setMobileOpen(false)}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition ${active ? "bg-brand text-white" : "text-text-muted hover:bg-brand-soft hover:text-brand"}`}
            >
              <span className="w-5 text-center">{it.icon}</span>
              {it.label}
            </Link>
          );
        })}
      </nav>
      <div className="p-3 border-t border-border">
        <div className="px-3 py-2 text-xs text-text-muted truncate">{user?.name}{tenantSlug ? ` · ${tenantSlug}` : ""}</div>
        <Button variant="ghost" size="sm" className="w-full justify-start" onClick={logout}>Sign out</Button>
      </div>
    </aside>
  );

  return (
    <div className="min-h-screen bg-muted flex">
      <div className="hidden md:block w-64 shrink-0"><Sidebar /></div>
      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-40 flex">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
          <div className="relative w-64"><Sidebar /></div>
        </div>
      )}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-border flex items-center justify-between px-4 md:px-6">
          <button className="md:hidden p-2 rounded-lg hover:bg-brand-soft" onClick={() => setMobileOpen(true)} aria-label="Open menu">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
          </button>
          <div className="hidden md:block">
            <h1 className="text-base font-semibold text-brand">School Workspace</h1>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden sm:block text-sm text-text-muted">{tenantSlug || "platform"}</div>
            <div className="w-9 h-9 rounded-full bg-brand-soft text-brand flex items-center justify-center font-semibold text-sm">
              {user?.name?.charAt(0)?.toUpperCase() || "U"}
            </div>
          </div>
        </header>
        <main className="flex-1 p-4 md:p-6 overflow-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
