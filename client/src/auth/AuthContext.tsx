import { createContext, useContext, useRef, useState, useEffect } from "react";
import type { ReactNode, RefObject } from "react";
import { SecondStepDialog } from "../components/TwoStep";
import { withHumanCheck } from "../lib/humanCheck";
import { friendlyError } from "../lib/nextPath";
import { api, setToken, setTenantSlug, getToken, getTenantSlug, SESSION_ENDED } from "../lib/api";

type User = { id: string; email: string; name: string };
type Tenant = { id: string; slug: string; name: string } | null;

type OtpResult = {
  isNewUser?: boolean;
  membership?: { tenantId: string; slug: string; name: string; role: string } | null;
};

type Ctx = {
  user: User | null;
  tenant: Tenant;
  tenantSlug: string | null;
  loading: boolean;
  login: (email: string, password: string, tenantSlug?: string) => Promise<void>;
  createSchool: (data: { schoolName: string; adminName?: string; roleCode?: string; legalAcceptance?: unknown; notDuplicate?: boolean; website?: string }) => Promise<void>;
  registerAccount: (data: { fullName: string; legalAcceptance: unknown; website?: string }) => Promise<void>;
  requestEmailCode: (email: string, tenantSlug?: string) => Promise<{ resendAfterSeconds: number }>;
  verifyEmailCode: (email: string, code: string, tenantSlug?: string, fullName?: string) => Promise<OtpResult>;
  applyInvitation: (inviteToken: string, legalAcceptance?: unknown) => Promise<void>;
  /** What a sign-in page adds to the second step, so that one code is enough for it. */
  secondStepExtra: RefObject<object>;
  logout: () => Promise<void>;
  setTenant: (slug: string | null) => void;
};

const AuthContext = createContext<Ctx>(null as any);
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [tenant, setTenantState] = useState<Tenant>(null);
  const [tenantSlug, setTenantSlugState] = useState<string | null>(getTenantSlug());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const tok = getToken();
    if (!tok) { setLoading(false); return; }
    api("/auth/me").then((d) => {
      setUser({ ...d.user, name: d.user.name || d.user.fullName });
      setTenantState(d.tenant);
      if (d.tenant?.slug) setTenantSlugState(d.tenant.slug);
    }).catch(() => { /* an ended session is handled below; a network failure keeps it */ }).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const ended = () => { setUser(null); setTenantState(null); };
    // Signing in or out in another tab changes who this browser is.
    const changed = (e: StorageEvent) => { if (e.key === "aidomex_token" && e.oldValue !== e.newValue) window.location.reload(); };
    window.addEventListener(SESSION_ENDED, ended);
    window.addEventListener("storage", changed);
    return () => { window.removeEventListener(SESSION_ENDED, ended); window.removeEventListener("storage", changed); };
  }, []);

  const applySession = (token: string, nextUser: User, slug: string | null) => {
    setToken(token);
    setUser(nextUser);
    setTenantSlug(slug);
    setTenantSlugState(slug);
    setTenantState(null);
  };

  const secondStepExtra = useRef<object>({});
  // Some accounts need a second step. The page that started the sign-in simply
  // waits: it goes on when the code is right, or gets the reason why not.
  const [second, setSecond] = useState<{ challenge: string; done: (d: any) => void; fail: (e: Error) => void } | null>(null);
  const complete = (d: any): Promise<any> => (d.mfaRequired ? new Promise((done, fail) => setSecond({ challenge: d.challenge, done, fail })) : Promise.resolve(d));
  const sendSecond = async (given: object): Promise<string | null> => {
    try {
      const d = await api("/auth/mfa/verify", { method: "POST", body: JSON.stringify({ challenge: second!.challenge, ...given, ...secondStepExtra.current }) });
      setSecond(null); second!.done(d);
      return null;
    } catch (e: any) {
      if (e?.code !== "sign_in_again") return friendlyError(e);
      setSecond(null); second!.fail(e);
      return null;
    }
  };

  const login = async (email: string, password: string, ts?: string) => {
    const d = await complete(await api("/auth/login", { method: "POST", body: JSON.stringify({ email, password, tenantSlug: ts }) }));
    applySession(d.token, d.user, d.tenantSlug ?? null);
  };

  // School creation requires a verified session: the caller has already
  // completed the email-code step, which on its own grants no school or role.
  const createSchool = async (data: { schoolName: string; adminName?: string; roleCode?: string; legalAcceptance?: unknown; notDuplicate?: boolean; website?: string }) => {
    const d = await withHumanCheck((humanToken) => api("/auth/school/register", { method: "POST", body: JSON.stringify({ ...data, humanToken }) }));
    applySession(d.token, d.user, d.tenant.slug);
    setTenantState(d.tenant);
  };

  const registerAccount = async (data: { fullName: string; legalAcceptance: unknown; website?: string }) => {
    const d = await withHumanCheck((humanToken) => api("/auth/account/register", { method: "POST", body: JSON.stringify({ ...data, humanToken }) }));
    setUser(d.user);
  };

  const requestEmailCode = async (email: string, ts?: string) => {
    return withHumanCheck((humanToken) => api("/auth/otp/request", {
      method: "POST",
      body: JSON.stringify({ email, tenantSlug: ts || undefined, humanToken }),
    }));
  };

  const verifyEmailCode = async (email: string, code: string, ts?: string, fullName?: string): Promise<OtpResult> => {
    const d = await complete(await api("/auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({ email, code, tenantSlug: ts || undefined, fullName: fullName || undefined }),
    }));
    applySession(d.token, d.user, d.tenantSlug ?? null);
    if (d.membership) setTenantState({ id: d.membership.tenantId, slug: d.membership.slug, name: d.membership.name });
    return { isNewUser: d.isNewUser, membership: d.membership };
  };

  const applyInvitation = async (inviteToken: string, legalAcceptance?: unknown) => {
    const d = await api("/auth/invitation/accept", { method: "POST", body: JSON.stringify({ token: inviteToken, legalAcceptance }) });
    applySession(d.token, d.user, d.tenant.slug);
    setTenantState(d.tenant);
  };

  const logout = async () => {
    // Revoke server-side first so the token cannot be replayed; clear locally
    // even when the network call fails.
    try { await api("/auth/logout", { method: "POST" }); } catch { /* ignore */ }
    setToken(null);
    setTenantSlug(null);
    setUser(null);
    setTenantState(null);
    setTenantSlugState(null);
  };

  const setTenant = (s: string | null) => { setTenantSlug(s); setTenantSlugState(s); setTenantState(null); };

  return (
    <AuthContext.Provider value={{ user, tenant, tenantSlug, loading, login, createSchool, registerAccount, requestEmailCode, verifyEmailCode, applyInvitation, secondStepExtra, logout, setTenant }}>
      {children}
      {second && <SecondStepDialog key={second.challenge} onSend={sendSecond} onCancel={() => { setSecond(null); second.fail(new Error("The sign-in was cancelled.")); }} />}
    </AuthContext.Provider>
  );
}
