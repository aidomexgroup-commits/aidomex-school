import { useCallback, useEffect, useRef, useState } from "react";
import {
  OfflineStore, SyncEngine, createTauriSqlDriver, deriveOfflineCredential, isTauriRuntime,
  registerDevice, secureStoreGet, secureStoreSet,
} from "../offline";
import type { OfflineEntitlement, OfflineSession, SyncPhase, SyncStatus } from "../offline";

type Tab = "overview" | "students" | "attendance" | "marks" | "fees" | "sync";

const DEFAULT_SERVER = "https://www.bigschools.space";
const card = "rounded-2xl bg-surface border border-border p-4 shadow-sm";
const input = "w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-text outline-none focus:border-gold";
const btn = "rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50";
const btnGhost = "rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-text hover:bg-muted disabled:opacity-50";

function today() {
  return new Date().toISOString().slice(0, 10);
}

function tauriInvoke(cmd: string, args?: Record<string, unknown>): Promise<any> {
  const invoke = (globalThis as any).__TAURI__?.core?.invoke;
  if (typeof invoke !== "function") return Promise.resolve(null);
  return invoke(cmd, args);
}

function phaseLabel(phase: SyncPhase | string): string {
  switch (phase) {
    case "synced": return "All changes synchronised";
    case "syncing": return "Synchronising…";
    case "sync_pending": return "Synchronisation pending";
    case "sync_failed": return "Synchronisation failed";
    case "offline": return "Offline — working on local data";
    case "revoked": return "Device revoked — sign in online again";
    default: return "Not connected yet";
  }
}

function StatusPill({ phase }: { phase: SyncPhase | string }) {
  const tone = phase === "synced" ? "bg-emerald-soft text-emerald" : phase === "revoked" || phase === "sync_failed" ? "bg-red-50 text-red-700" : phase === "syncing" ? "bg-gold-soft text-brand" : phase === "offline" ? "bg-muted text-text-muted" : "bg-gold-soft text-brand";
  return <span className={`rounded-full px-3 py-1 text-xs font-semibold ${tone}`}>{phaseLabel(phase)}</span>;
}

export default function DesktopApp() {
  const storeRef = useRef<OfflineStore | null>(null);
  const [booting, setBooting] = useState(true);
  const [fatal, setFatal] = useState<string | null>(null);
  const [session, setSession] = useState<OfflineSession | null>(null);
  const [tenant, setTenant] = useState<{ id: string; slug: string; name: string; branding: any } | null>(null);
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [entitlement, setEntitlement] = useState<OfflineEntitlement | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [serverUrl, setServerUrl] = useState(DEFAULT_SERVER);
  const [online, setOnline] = useState<boolean>(typeof navigator !== "undefined" ? navigator.onLine : true);

  // Setup form
  const [schoolCode, setSchoolCode] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Set while the server waits for the code from the authenticator app.
  const [challenge, setChallenge] = useState("");
  const [secondCode, setSecondCode] = useState("");
  const [deviceName, setDeviceName] = useState("School Office PC");

  // Data
  const [students, setStudents] = useState<any[]>([]);
  const [attendanceRows, setAttendanceRows] = useState<any[]>([]);
  const [assessments, setAssessments] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [conflicts, setConflicts] = useState<any[]>([]);
  const [outbox, setOutbox] = useState<any[]>([]);
  const [backups, setBackups] = useState<any[]>([]);
  const [cachedUsers, setCachedUsers] = useState<any[]>([]);
  const [attDate, setAttDate] = useState(today());

  // Forms
  const [studentForm, setStudentForm] = useState({ admissionNo: "", firstName: "", lastName: "", gender: "", className: "", guardian: "" });
  const [markForm, setMarkForm] = useState({ studentId: "", subject: "", title: "", score: "", maxScore: "100", term: "Term 1", academicYear: String(new Date().getFullYear()) });
  const [payForm, setPayForm] = useState({ studentId: "", amount: "", method: "cash", reference: "" });
  const [account, setAccount] = useState<any | null>(null);

  const engine = useCallback((onPhase?: (p: SyncPhase) => void) => {
    const store = storeRef.current;
    if (!store) throw new Error("Local database is not open.");
    return new SyncEngine({ store, baseUrl: serverUrl, onPhase });
  }, [serverUrl]);

  const reload = useCallback(async () => {
    const store = storeRef.current;
    if (!store) return;
    setTenant(await store.getTenant());
    setEntitlement(await store.getEntitlement());
    setStudents(await store.listStudents());
    setAttendanceRows(await store.listAttendance(attDate));
    setAssessments(await store.listAssessments());
    setPayments(await store.listPayments());
    setConflicts(await store.listConflicts());
    setOutbox(await store.listOutbox());
    setCachedUsers(await store.listCachedUsers());
    setStatus(await engine().status());
    const manifest = await tauriInvoke("read_backup_manifest");
    setBackups(Array.isArray(manifest) ? manifest : []);
  }, [attDate, engine]);

  useEffect(() => {
    (async () => {
      try {
        if (!isTauriRuntime()) {
          setFatal("This offline application runs inside the Big Schools desktop app. Open it from the installed desktop program, not a web browser.");
          return;
        }
        const store = await OfflineStore.open(createTauriSqlDriver());
        storeRef.current = store;
        const savedServer = await secureStoreGet("server_url");
        if (savedServer) setServerUrl(savedServer);
        setTenant(await store.getTenant());
        setEntitlement(await store.getEntitlement());
        setCachedUsers(await store.listCachedUsers());
        const existing = await store.getOfflineSession();
        if (existing) {
          setSession(existing);
          await reload();
        }
      } catch (err: any) {
        setFatal(err?.message || "Could not open the local database.");
      } finally {
        setBooting(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, []);

  useEffect(() => {
    if (!session) return;
    const timer = window.setInterval(() => {
      if (navigator.onLine) void runSync(true);
    }, 60000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, serverUrl]);

  async function runSync(silent = false) {
    const store = storeRef.current;
    if (!store) return;
    if (!silent) { setBusy(true); setError(null); setNotice(null); }
    try {
      const result = await engine((p) => setStatus((prev) => (prev ? { ...prev, phase: p } : prev))).syncNow();
      if (!result.ok && !silent) setNotice(result.error || "Could not synchronise. Your changes are safe on this device.");
      else if (result.ok && !silent) setNotice("Synchronisation finished.");
      if (result.phase === "revoked" && storeRef.current) {
        const s = await store.getOfflineSession();
        if (!s) setSession(null);
      }
      await reload();
    } catch (err: any) {
      if (!silent) setError(err?.message || "Synchronisation failed.");
    } finally {
      if (!silent) setBusy(false);
    }
  }

  async function connectOnline(e: React.FormEvent) {
    e.preventDefault();
    const store = storeRef.current;
    if (!store) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const base = serverUrl.replace(/\/$/, "");
      const digits = secondCode.replace(/\s/g, "");
      const second = /^\d{6}$/.test(digits) ? { code: digits } : { recoveryCode: secondCode.trim() };
      const res = await fetch(`${base}/api/auth/${challenge ? "mfa/verify" : "login"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Tenant-Slug": schoolCode.trim() },
        body: JSON.stringify(challenge ? { challenge, ...second } : { email: email.trim(), password, tenantSlug: schoolCode.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      setSecondCode("");
      if (data.mfaRequired) { setChallenge(data.challenge); return; }
      if (res.ok || data.code === "sign_in_again") setChallenge("");
      if (!res.ok) throw new Error(data.error || "Online sign in failed. Check the school code, email and password.");
      const credential = await deriveOfflineCredential(password);
      const existingKey = await secureStoreGet("device_key");
      const deviceKey = existingKey || `desktop-${crypto.randomUUID()}`;
      await secureStoreSet("device_key", deviceKey);
      await secureStoreSet("server_url", base);
      setServerUrl(base);
      await registerDevice({
        store, baseUrl: base, sessionToken: data.token, tenantSlug: schoolCode.trim(), deviceKey,
        name: deviceName.trim() || "Office PC", platform: "desktop", appVersion: "2.0.0", credential,
      });
      const result = await new SyncEngine({ store, baseUrl: base }).syncNow();
      if (!result.ok) throw new Error(result.error || "The device registered, but the first synchronisation did not finish. Try Sync now once you are online.");
      const user = data.user || {};
      await store.cacheUser({ id: user.id || user.email || email, email: email.trim(), name: user.fullName || user.name || email.trim(), role: user.role || "staff", credential });
      const offlineSession = await store.loginOffline(email.trim(), password);
      setSession(offlineSession);
      setPassword("");
      setNotice("This device is connected. You can now work without internet.");
      await reload();
    } catch (err: any) {
      setError(err?.message || "Could not connect this device.");
    } finally {
      setBusy(false);
    }
  }

  async function connectOffline(e: React.FormEvent) {
    e.preventDefault();
    const store = storeRef.current;
    if (!store) return;
    setBusy(true); setError(null);
    try {
      const offlineSession = await store.loginOffline(email.trim(), password);
      setSession(offlineSession);
      setPassword("");
      await reload();
    } catch (err: any) {
      setError(err?.message || "Offline sign in failed.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    const store = storeRef.current;
    if (store) await store.logoutOffline();
    setSession(null);
    setCachedUsers(store ? await store.listCachedUsers() : []);
    setTab("overview");
  }

  function guard(fn: () => Promise<void>) {
    return async (e?: React.FormEvent) => {
      e?.preventDefault();
      setBusy(true); setError(null); setNotice(null);
      try { await fn(); await reload(); } catch (err: any) { setError(err?.message || "The action failed."); } finally { setBusy(false); }
    };
  }

  const addStudent = guard(async () => {
    await storeRef.current!.createStudent(studentForm);
    setStudentForm({ admissionNo: "", firstName: "", lastName: "", gender: "", className: "", guardian: "" });
    setNotice("Student saved on this device and queued for synchronisation.");
  });

  const addMark = guard(async () => {
    await storeRef.current!.recordAssessment({
      studentId: markForm.studentId || students[0]?.id, subject: markForm.subject, title: markForm.title,
      score: markForm.score === "" ? null : Number(markForm.score), maxScore: Number(markForm.maxScore) || 100,
      term: markForm.term, academicYear: markForm.academicYear,
    });
    setMarkForm({ ...markForm, subject: "", title: "", score: "" });
    setNotice("Mark saved on this device.");
  });

  const addPayment = guard(async () => {
    const p = await storeRef.current!.recordPayment({
      studentId: payForm.studentId || students[0]?.id, amount: Number(payForm.amount), method: payForm.method, reference: payForm.reference,
    });
    setPayForm({ ...payForm, amount: "", reference: "" });
    setAccount(await storeRef.current!.studentAccount(p.studentId));
    setNotice(`Provisional receipt ${p.receiptNo} issued. It becomes reconciled after online verification.`);
  });

  async function setAttendance(studentId: string, status: string) {
    await guard(async () => {
      await storeRef.current!.recordAttendance({ studentId, date: attDate, status });
      setNotice(`Attendance marked ${status} for ${attDate}.`);
    })();
  }

  async function backupNow() {
    setBusy(true); setError(null); setNotice(null);
    try {
      const name = `big-schools-${new Date().toISOString().replace(/[:.]/g, "-")}.db`;
      const result = await storeRef.current!.backupTo(name);
      setNotice(`Backup saved: ${result.destination}. Integrity: ${result.integrity}.`);
      await reload();
    } catch (err: any) { setError(err?.message || "Backup failed."); } finally { setBusy(false); }
  }

  async function inspectAccount(studentId: string) {
    if (!studentId) { setAccount(null); return; }
    setAccount(await storeRef.current!.studentAccount(studentId));
  }

  if (booting) return <div className="min-h-screen bg-muted p-10 text-center text-text-muted">Opening local school database…</div>;
  if (fatal) return <div className="min-h-screen bg-muted p-10"><div className={`${card} mx-auto max-w-xl`}><h1 className="text-lg font-bold text-brand">Big Schools desktop</h1><p className="mt-2 text-sm text-text-muted">{fatal}</p></div></div>;

  // ---------------- Auth screen ----------------
  if (!session) {
    const lastEmail = cachedUsers[0]?.email || "";
    return (
      <div className="min-h-screen bg-muted px-4 py-10">
        <div className="mx-auto max-w-lg">
          <div className="mb-6 text-center">
            <div className="text-2xl font-extrabold tracking-tight text-brand">BIG SCHOOLS</div>
            <div className="text-xs uppercase tracking-[0.2em] text-text-muted">Offline desktop</div>
          </div>
          <div className={card}>
            <h1 className="text-lg font-bold text-text">{tenant ? tenant.name : "Connect this device"}</h1>
            <p className="mt-1 text-sm text-text-muted">Sign in online once to authorise this device and download your school records. After that you can work without internet.</p>
            <form onSubmit={connectOnline} className="mt-4 space-y-3">
              <label className="block text-xs font-semibold text-text-muted">Server address<input className={`${input} mt-1`} value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} required /></label>
              <label className="block text-xs font-semibold text-text-muted">School code<input className={`${input} mt-1`} value={schoolCode} onChange={(e) => setSchoolCode(e.target.value)} placeholder="e.g. mulanda" required /></label>
              <label className="block text-xs font-semibold text-text-muted">Email<input className={`${input} mt-1`} type="email" value={email} onChange={(e) => { setEmail(e.target.value); setChallenge(""); }} placeholder={lastEmail} required /></label>
              <label className="block text-xs font-semibold text-text-muted">Password<input className={`${input} mt-1`} type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
              <label className="block text-xs font-semibold text-text-muted">Device name<input className={`${input} mt-1`} value={deviceName} onChange={(e) => setDeviceName(e.target.value)} /></label>
              {challenge && <label className="block text-xs font-semibold text-text-muted">Code from your authenticator app, or a recovery code<input className={`${input} mt-1`} value={secondCode} onChange={(e) => setSecondCode(e.target.value)} autoComplete="one-time-code" required autoFocus /></label>}
              <button className={btn} disabled={busy}>{busy ? "Please wait…" : challenge ? "Continue" : "Connect device and download school data"}</button>
            </form>
            {cachedUsers.length > 0 && (
              <form onSubmit={connectOffline} className="mt-6 border-t border-border pt-4">
                <div className="text-sm font-semibold text-text">Work offline on this device</div>
                <p className="mt-1 text-xs text-text-muted">Use an account that was signed in on this device before.</p>
                <label className="mt-3 block text-xs font-semibold text-text-muted">Email<input className={`${input} mt-1`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={lastEmail} required /></label>
                <label className="mt-2 block text-xs font-semibold text-text-muted">Password<input className={`${input} mt-1`} type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
                <button className={`${btnGhost} mt-3`} disabled={busy}>Sign in offline</button>
              </form>
            )}
            {error && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
            {notice && <p className="mt-3 rounded-lg bg-emerald-soft p-2 text-sm text-emerald">{notice}</p>}
          </div>
          <p className="mt-4 text-center text-xs text-text-muted">Powered by Big Schools</p>
        </div>
      </div>
    );
  }

  const phase = status?.phase || "offline";
  const tabs: Array<{ id: Tab; label: string }> = [
    { id: "overview", label: "Overview" }, { id: "students", label: "Students" }, { id: "attendance", label: "Attendance" },
    { id: "marks", label: "Marks" }, { id: "fees", label: "Fees" }, { id: "sync", label: "Sync & backup" },
  ];
  const selectStudent = (key: "studentId", value: string, setter: (v: any) => void, form: any) => setter({ ...form, [key]: value });

  return (
    <div className="min-h-screen bg-muted">
      <header className="border-b border-border bg-brand px-5 py-3 text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div>
            <div className="text-base font-extrabold">{tenant?.name || "Big Schools"}</div>
            <div className="text-[11px] uppercase tracking-widest text-white/70">Offline desktop · {session.name}</div>
          </div>
          <div className="flex items-center gap-2">
            <span className={`rounded-full px-3 py-1 text-xs font-semibold ${online ? "bg-white/15" : "bg-gold text-brand"}`}>{online ? "Internet available" : "No internet"}</span>
            <StatusPill phase={phase} />
            <button onClick={logout} className="rounded-lg border border-white/30 px-3 py-1 text-xs font-semibold text-white">Sign out</button>
          </div>
        </div>
      </header>

      <nav className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4">
          {tabs.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)} className={`border-b-2 px-4 py-3 text-sm font-semibold ${tab === t.id ? "border-gold text-brand" : "border-transparent text-text-muted hover:text-text"}`}>{t.label}</button>
          ))}
        </div>
      </nav>

      <main className="mx-auto max-w-6xl space-y-4 px-4 py-5">
        {error && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}
        {notice && <div className="rounded-lg bg-emerald-soft p-3 text-sm text-emerald">{notice}</div>}
        {status?.updateRequired && <div className="rounded-lg bg-gold-soft p-3 text-sm text-brand">A newer desktop version is required for safe synchronisation. Your local data is kept. Please install the update.</div>}
        {entitlement && (entitlement.state === "expired" || entitlement.state === "suspended") && <div className="rounded-lg bg-gold-soft p-3 text-sm text-brand">Subscription {entitlement.state}. Existing records stay available for reading, but new changes are locked until the school renews online.</div>}

        {tab === "overview" && (
          <div className="grid gap-4 md:grid-cols-3">
            <div className={card}>
              <div className="text-xs font-semibold uppercase tracking-wide text-text-muted">Subscription</div>
              <div className="mt-1 text-xl font-bold text-brand">{entitlement?.snapshot ? `${entitlement.snapshot.planName} plan` : "Unknown"}</div>
              <div className="mt-1 text-sm text-text-muted">Status: {entitlement?.state || "unknown"}{entitlement?.state === "grace" ? ` (${entitlement.graceDaysRemaining} grace day(s) left)` : ""}</div>
              <div className="mt-1 text-sm text-text-muted">Valid until {entitlement?.snapshot ? new Date(entitlement.snapshot.expiresAt).toLocaleDateString() : "—"}</div>
              <div className="mt-2 flex flex-wrap gap-1">
                {(entitlement?.snapshot?.offlineModules || []).map((m) => <span key={m} className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold capitalize text-brand">{m}</span>)}
              </div>
            </div>
            <div className={card}>
              <div className="text-xs font-semibold uppercase tracking-wide text-text-muted">Synchronisation</div>
              <div className="mt-1"><StatusPill phase={phase} /></div>
              <div className="mt-2 text-sm text-text-muted">Last success: {status?.lastSyncAt ? new Date(status.lastSyncAt).toLocaleString() : "never"}</div>
              <div className="mt-1 text-sm text-text-muted">Pending: {status?.pending ?? 0} · Failed: {status?.failed ?? 0} · Conflicts: {status?.conflicts ?? 0}</div>
              <button className={`${btn} mt-3`} onClick={() => void runSync()} disabled={busy}>{busy ? "Please wait…" : "Sync now"}</button>
            </div>
            <div className={card}>
              <div className="text-xs font-semibold uppercase tracking-wide text-text-muted">Local database</div>
              <div className="mt-1 text-sm text-text">Students: {students.length}</div>
              <div className="text-sm text-text">Attendance records ({attDate}): {attendanceRows.length}</div>
              <div className="text-sm text-text">Marks: {assessments.length}</div>
              <div className="text-sm text-text">Payments: {payments.length}</div>
              <div className="mt-2 flex gap-2">
                <button className={btnGhost} onClick={() => void reload()}>Refresh</button>
                <button className={btnGhost} onClick={() => void backupNow()} disabled={busy}>Backup now</button>
              </div>
            </div>
          </div>
        )}

        {tab === "students" && (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className={card}>
              <h2 className="text-sm font-bold text-text">Add or update a student offline</h2>
              <form onSubmit={addStudent} className="mt-3 space-y-2">
                <input className={input} placeholder="Admission no." value={studentForm.admissionNo} onChange={(e) => setStudentForm({ ...studentForm, admissionNo: e.target.value })} />
                <div className="grid grid-cols-2 gap-2">
                  <input className={input} placeholder="First name" value={studentForm.firstName} onChange={(e) => setStudentForm({ ...studentForm, firstName: e.target.value })} required />
                  <input className={input} placeholder="Last name" value={studentForm.lastName} onChange={(e) => setStudentForm({ ...studentForm, lastName: e.target.value })} required />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input className={input} placeholder="Class" value={studentForm.className} onChange={(e) => setStudentForm({ ...studentForm, className: e.target.value })} />
                  <select className={input} value={studentForm.gender} onChange={(e) => setStudentForm({ ...studentForm, gender: e.target.value })}>
                    <option value="">Gender</option><option value="female">Female</option><option value="male">Male</option>
                  </select>
                </div>
                <input className={input} placeholder="Guardian" value={studentForm.guardian} onChange={(e) => setStudentForm({ ...studentForm, guardian: e.target.value })} />
                <button className={btn} disabled={busy}>Save student</button>
              </form>
            </div>
            <div className={`${card} lg:col-span-2`}>
              <h2 className="text-sm font-bold text-text">Students ({students.length})</h2>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase text-text-muted"><tr><th className="py-2">Admission</th><th className="py-2">Name</th><th className="py-2">Class</th><th className="py-2">Status</th><th className="py-2">Actions</th></tr></thead>
                  <tbody>
                    {students.map((s) => (
                      <tr key={s.id} className="border-t border-border">
                        <td className="py-2 text-text-muted">{s.admissionNo || "—"}</td>
                        <td className="py-2 font-semibold text-text">{s.firstName} {s.lastName}</td>
                        <td className="py-2">{s.className || "—"}</td>
                        <td className="py-2 capitalize">{s.status}</td>
                        <td className="py-2">{s.status === "active" && <button className={btnGhost} disabled={busy} onClick={() => guard(async () => { await storeRef.current!.withdrawStudent(s.id); setNotice("Student withdrawn offline. Queued for synchronisation."); })()}>Withdraw</button>}</td>
                      </tr>
                    ))}
                    {students.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-text-muted">No students on this device yet. Add one above or synchronise.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === "attendance" && (
          <div className={card}>
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div><h2 className="text-sm font-bold text-text">Take attendance</h2><p className="text-xs text-text-muted">Saved immediately on this device. Works with no internet.</p></div>
              <label className="text-xs font-semibold text-text-muted">Date<input type="date" className={`${input} mt-1`} value={attDate} onChange={(e) => setAttDate(e.target.value)} /></label>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs uppercase text-text-muted"><tr><th className="py-2">Student</th><th className="py-2">Class</th><th className="py-2">Marked</th><th className="py-2">Set status</th></tr></thead>
                <tbody>
                  {students.filter((s) => s.status === "active").map((s) => {
                    const current = attendanceRows.find((a) => a.studentId === s.id && a.date === attDate);
                    return (
                      <tr key={s.id} className="border-t border-border">
                        <td className="py-2 font-semibold text-text">{s.firstName} {s.lastName}</td>
                        <td className="py-2">{s.className || "—"}</td>
                        <td className="py-2 capitalize">{current ? current.status : "—"}</td>
                        <td className="py-2">
                          <div className="flex flex-wrap gap-1">
                            {["present", "absent", "late", "excused"].map((st) => (
                              <button key={st} disabled={busy} onClick={() => void setAttendance(s.id, st)} className={`rounded-lg px-2 py-1 text-xs font-semibold capitalize ${current?.status === st ? "bg-brand text-white" : "border border-border text-text hover:bg-muted"}`}>{st}</button>
                            ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {students.length === 0 && <tr><td colSpan={4} className="py-6 text-center text-text-muted">Add students first.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "marks" && (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className={card}>
              <h2 className="text-sm font-bold text-text">Enter a mark offline</h2>
              <form onSubmit={addMark} className="mt-3 space-y-2">
                <select className={input} value={markForm.studentId} onChange={(e) => selectStudent("studentId", e.target.value, setMarkForm, markForm)} required>
                  <option value="">Choose student</option>
                  {students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>)}
                </select>
                <input className={input} placeholder="Subject" value={markForm.subject} onChange={(e) => setMarkForm({ ...markForm, subject: e.target.value })} required />
                <input className={input} placeholder="Assessment title" value={markForm.title} onChange={(e) => setMarkForm({ ...markForm, title: e.target.value })} required />
                <div className="grid grid-cols-2 gap-2">
                  <input className={input} type="number" placeholder="Score" value={markForm.score} onChange={(e) => setMarkForm({ ...markForm, score: e.target.value })} required />
                  <input className={input} type="number" placeholder="Out of" value={markForm.maxScore} onChange={(e) => setMarkForm({ ...markForm, maxScore: e.target.value })} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input className={input} placeholder="Term" value={markForm.term} onChange={(e) => setMarkForm({ ...markForm, term: e.target.value })} />
                  <input className={input} placeholder="Year" value={markForm.academicYear} onChange={(e) => setMarkForm({ ...markForm, academicYear: e.target.value })} />
                </div>
                <button className={btn} disabled={busy}>Save mark</button>
              </form>
            </div>
            <div className={`${card} lg:col-span-2`}>
              <h2 className="text-sm font-bold text-text">Recent marks</h2>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase text-text-muted"><tr><th className="py-2">Student</th><th className="py-2">Subject</th><th className="py-2">Assessment</th><th className="py-2">Score</th><th className="py-2">Grade</th></tr></thead>
                  <tbody>
                    {assessments.slice(0, 25).map((a) => {
                      const s = students.find((x) => x.id === a.studentId);
                      return <tr key={a.id} className="border-t border-border"><td className="py-2 font-semibold text-text">{s ? `${s.firstName} ${s.lastName}` : a.studentId}</td><td className="py-2">{a.subject}</td><td className="py-2">{a.title} · {a.term}</td><td className="py-2">{a.score ?? "—"} / {a.maxScore ?? "—"}</td><td className="py-2">{a.grade || "—"}</td></tr>;
                    })}
                    {assessments.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-text-muted">No marks recorded yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === "fees" && (
          <div className="grid gap-4 lg:grid-cols-3">
            <div className={card}>
              <h2 className="text-sm font-bold text-text">Record a fee payment offline</h2>
              <p className="mt-1 text-xs text-text-muted">Offline payments are provisional receipts. They are verified online before they count as reconciled.</p>
              <form onSubmit={addPayment} className="mt-3 space-y-2">
                <select className={input} value={payForm.studentId} onChange={(e) => { selectStudent("studentId", e.target.value, setPayForm, payForm); void inspectAccount(e.target.value); }} required>
                  <option value="">Choose student</option>
                  {students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName}</option>)}
                </select>
                <input className={input} type="number" min="1" placeholder="Amount (UGX)" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} required />
                <select className={input} value={payForm.method} onChange={(e) => setPayForm({ ...payForm, method: e.target.value })}>
                  <option value="cash">Cash</option><option value="bank">Bank deposit</option><option value="mobile_money">Mobile money reference</option><option value="cheque">Cheque</option>
                </select>
                <input className={input} placeholder="Reference (optional)" value={payForm.reference} onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })} />
                <button className={btn} disabled={busy}>Record payment & issue provisional receipt</button>
              </form>
              {account && (
                <div className="mt-4 rounded-xl bg-muted p-3 text-sm">
                  <div className="flex justify-between"><span>Assessed fees</span><span className="font-semibold">{account.assessed.toLocaleString()} {account.currency}</span></div>
                  <div className="flex justify-between"><span>Reconciled payments</span><span className="font-semibold">{account.paid.toLocaleString()}</span></div>
                  <div className="flex justify-between"><span>Provisional payments</span><span className="font-semibold">{account.provisional.toLocaleString()}</span></div>
                  <div className="mt-1 flex justify-between border-t border-border pt-1 font-bold text-brand"><span>Balance</span><span>{account.balance.toLocaleString()} {account.currency}</span></div>
                </div>
              )}
            </div>
            <div className={`${card} lg:col-span-2`}>
              <h2 className="text-sm font-bold text-text">Payments ({payments.length})</h2>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs uppercase text-text-muted"><tr><th className="py-2">Receipt</th><th className="py-2">Student</th><th className="py-2">Amount</th><th className="py-2">Method</th><th className="py-2">Status</th></tr></thead>
                  <tbody>
                    {payments.slice(0, 30).map((p) => {
                      const s = students.find((x) => x.id === p.studentId);
                      return <tr key={p.id} className="border-t border-border"><td className="py-2 text-xs text-text-muted">{p.receiptNo}</td><td className="py-2 font-semibold text-text">{s ? `${s.firstName} ${s.lastName}` : p.studentId}</td><td className="py-2">{Number(p.amount).toLocaleString()} {p.currency}</td><td className="py-2 capitalize">{p.method.replace("_", " ")}</td><td className="py-2 capitalize">{p.status}</td></tr>;
                    })}
                    {payments.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-text-muted">No payments recorded yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === "sync" && (
          <div className="grid gap-4 lg:grid-cols-2">
            <div className={card}>
              <h2 className="text-sm font-bold text-text">Synchronisation</h2>
              <div className="mt-2 text-sm text-text-muted">Last success: {status?.lastSyncAt ? new Date(status.lastSyncAt).toLocaleString() : "never"}</div>
              {status?.lastError && <div className="mt-2 rounded-lg bg-red-50 p-2 text-xs text-red-700">{status.lastError}</div>}
              <div className="mt-3 grid grid-cols-3 gap-2 text-center text-sm">
                <div className="rounded-xl bg-muted p-2"><div className="text-lg font-bold text-brand">{status?.pending ?? 0}</div><div className="text-xs text-text-muted">Pending</div></div>
                <div className="rounded-xl bg-muted p-2"><div className="text-lg font-bold text-brand">{status?.failed ?? 0}</div><div className="text-xs text-text-muted">Failed</div></div>
                <div className="rounded-xl bg-muted p-2"><div className="text-lg font-bold text-brand">{status?.conflicts ?? 0}</div><div className="text-xs text-text-muted">Conflicts</div></div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button className={btn} onClick={() => void runSync()} disabled={busy}>Sync now</button>
                <button className={btnGhost} onClick={guard(async () => { const n = await storeRef.current!.retryFailed(); setNotice(`${n} failed change(s) queued for retry.`); })} disabled={busy}>Retry failed</button>
                <button className={btnGhost} onClick={guard(async () => { await engine().fullReconcile(); setNotice("Full reconciliation finished."); })} disabled={busy}>Full reconcile</button>
              </div>
            </div>
            <div className={card}>
              <h2 className="text-sm font-bold text-text">Backup & recovery</h2>
              <p className="mt-1 text-xs text-text-muted">Backups are stored in the application's own backups folder. They include changes that are still waiting to synchronise.</p>
              <button className={`${btn} mt-3`} onClick={() => void backupNow()} disabled={busy}>Create backup now</button>
              <ul className="mt-3 space-y-1 text-sm">
                {backups.slice(0, 8).map((b) => <li key={b.name} className="flex justify-between border-t border-border py-1"><span className="text-text">{b.name}</span><span className="text-xs text-text-muted">{Math.round(Number(b.bytes) / 1024)} KB</span></li>)}
                {backups.length === 0 && <li className="py-2 text-text-muted">No backups yet.</li>}
              </ul>
            </div>
            <div className={card}>
              <h2 className="text-sm font-bold text-text">Changes waiting to sync</h2>
              <div className="mt-2 max-h-72 overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead className="uppercase text-text-muted"><tr><th className="py-1">Type</th><th className="py-1">Record</th><th className="py-1">Status</th><th className="py-1">Note</th></tr></thead>
                  <tbody>
                    {outbox.slice(-40).reverse().map((o) => (
                      <tr key={o.event_id} className="border-t border-border"><td className="py-1 capitalize">{o.entity_type}</td><td className="py-1 text-text-muted">{o.entity_id.slice(0, 14)}…</td><td className="py-1 capitalize">{o.status}</td><td className="py-1 text-red-700">{o.last_error || ""}</td></tr>
                    ))}
                    {outbox.length === 0 && <tr><td colSpan={4} className="py-3 text-center text-text-muted">Nothing queued.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
            <div className={card}>
              <h2 className="text-sm font-bold text-text">Conflicts needing review</h2>
              <p className="mt-1 text-xs text-text-muted">A school administrator resolves conflicts online in the web app. This device receives the decision at the next sync.</p>
              <ul className="mt-2 space-y-2 text-xs">
                {conflicts.map((c) => <li key={c.id} className="rounded-lg bg-muted p-2"><div className="font-semibold capitalize text-text">{c.entity_type} · {c.status}</div><div className="text-text-muted">{c.reason}</div></li>)}
                {conflicts.length === 0 && <li className="py-2 text-text-muted">No conflicts.</li>}
              </ul>
            </div>
          </div>
        )}
      </main>
      <footer className="py-6 text-center text-xs text-text-muted">Powered by Big Schools</footer>
    </div>
  );
}
