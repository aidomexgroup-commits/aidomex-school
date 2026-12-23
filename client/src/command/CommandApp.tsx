import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { api } from "../lib/api";
import CommandSignIn from "./CommandSignIn";
import { Activity } from "./pages";
import Start from "./Start";
import { Appeals, Schools, Users } from "./Accounts";
import Staff from "./Staff";
import { Listings, Signups } from "./Registrations";
import { SupportSettings, Tickets } from "./Tickets";
import { Monitoring } from "./Monitoring";
import { PLATFORM_ROLE_NAMES, type Me } from "./shared";


export default function CommandApp() {
  useEffect(() => { const before = document.title; document.title = "Command center"; return () => { document.title = before; }; }, []);
  return (
    <Routes>
      <Route path="sign-in" element={<CommandSignIn />} />
      <Route path="*" element={<Shell />} />
    </Routes>
  );
}

function Shell() {
  const { user, loading } = useAuth();
  const { pathname } = useLocation();
  const nav = useNavigate();
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<"loading" | "sign-in" | "error">("loading");

  const load = useCallback(async () => {
    setState("loading");
    try { setMe(await api("/command/me")); }
    catch (e: any) { setMe(null); setState(e?.status === 401 || e?.status === 403 ? "sign-in" : "error"); }
  }, []);
  // Asked again on every page, so an ended session is noticed at once.
  useEffect(() => { if (!loading && user) void load(); }, [loading, user, load, pathname]);

  if (!loading && !user) return <Navigate to={`/command/sign-in?next=${encodeURIComponent(pathname)}`} replace />;
  if (state === "sign-in") return <Navigate to={`/command/sign-in?next=${encodeURIComponent(pathname)}`} replace />;
  if (state === "error" && !me) {
    return (
      <main className="p-8 text-center">
        <p role="alert" className="text-sm text-text">The command center could not be loaded. Check your connection.</p>
        <button onClick={() => void load()} className="mt-3 font-medium text-brand hover:underline">Try again</button>
      </main>
    );
  }
  if (!me) return <p className="p-8 text-center text-sm text-text-muted">Loading…</p>;

  const close = async () => {
    try { await api("/command/session", { method: "DELETE" }); } catch { /* it ends by itself */ }
    nav("/command/sign-in?closed=1");
  };
  const here = pathname.replace(/\/$/, "") || "/command";
  const allowed = me.menu.some((i) => i.to === here);

  return (
    <div className="min-h-screen bg-muted">
      <header className="bg-[#0F1B33] text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3">
          <div>
            <p className="text-sm font-bold">BIG SCHOOLS command center</p>
            <p className="text-xs text-white/70">{me.name}, {PLATFORM_ROLE_NAMES[me.role] || me.role}</p>
          </div>
          <button onClick={() => void close()} className="rounded-lg border border-white/40 px-3 py-1.5 text-sm hover:bg-white/10">Close session</button>
        </div>
        <nav aria-label="Command center" className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-3">
          {me.menu.map((i) => (
            <Link key={i.to} to={i.to} aria-current={i.to === here ? "page" : undefined}
              className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${i.to === here ? "border-[#F9B900]" : "border-transparent text-white/75 hover:text-white"}`}>
              {i.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-6xl p-4 md:p-6">
        {!allowed ? (
          <div className="rounded-lg border border-border bg-white p-6">
            <h1 className="text-xl font-bold text-text">You cannot open this page</h1>
            <p className="mt-2 text-sm text-text-muted">Your platform role does not include it, or the address is wrong.</p>
            <Link to="/command" className="mt-4 inline-block font-medium text-brand hover:underline">Back to the start</Link>
          </div>
        ) : (
          <Routes>
            <Route index element={<Start me={me} />} />
            <Route path="users" element={<Users me={me} />} />
            <Route path="schools" element={<Schools me={me} />} />
            <Route path="appeals" element={<Appeals />} />
            <Route path="tickets" element={<Tickets me={me} />} />
            <Route path="support-settings" element={<SupportSettings />} />
            <Route path="listings" element={<Listings />} />
            <Route path="signups" element={<Signups />} />
            <Route path="monitoring" element={<Monitoring me={me} />} />
            <Route path="staff" element={<Staff me={me} />} />
            <Route path="activity" element={<Activity />} />
          </Routes>
        )}
      </main>
    </div>
  );
}
