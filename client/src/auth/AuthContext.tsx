import { createContext, useContext, useState, useEffect } from "react";
import type { ReactNode } from "react";
import { api, setToken, setTenantSlug, getToken, getTenantSlug } from "../lib/api";

type User = { id: string; email: string; name: string; platformAdmin?: boolean };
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
  createSchool: (data: { schoolName: string; adminName?: string; roleCode?: string; legalAcceptance?: unknown }) => Promise<void>;
  requestEmailCode: (email: string, tenantSlug?: string) => Promise<{ resendAfterSeconds: number }>;
  verifyEmailCode: (email: string, code: string, tenantSlug?: string, fullName?: string) => Promise<OtpResult>;
  applyInvitation: (inviteToken: string, legalAcceptance?: unknown) => Promise<void>;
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
      setUser(d.user);
      setTenantState(d.tenant);
      if (d.tenant?.slug) setTenantSlugState(d.tenant.slug);
    }).catch(() => { setToken(null); }).finally(() => setLoading(false));
  }, []);

  const applySession = (token: string, nextUser: User, slug: string | null) => {
    setToken(token);
    setUser(nextUser);
    setTenantSlug(slug);
    setTenantSlugState(slug);
  };

  const login = async (email: string, password: string, ts?: string) => {
    const d = await api("/auth/login", { method: "POST", body: JSON.stringify({ email, password, tenantSlug: ts }) });
    applySession(d.token, d.user, d.tenantSlug ?? null);
  };

  // School creation requires a verified session: the caller has already
  // completed the email-code step, which on its own grants no school or role.
  const createSchool = async (data: { schoolName: string; adminName?: string; roleCode?: string; legalAcceptance?: unknown }) => {
    const d = await api("/auth/school/register", { method: "POST", body: JSON.stringify(data) });
    applySession(d.token, d.user, d.tenant.slug);
    setTenantState(d.tenant);
  };

  const requestEmailCode = async (email: string, ts?: string) => {
    return api("/auth/otp/request", {
      method: "POST",
      body: JSON.stringify({ email, tenantSlug: ts || undefined }),
    });
  };

  const verifyEmailCode = async (email: string, code: string, ts?: string, fullName?: string): Promise<OtpResult> => {
    const d = await api("/auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({ email, code, tenantSlug: ts || undefined, fullName: fullName || undefined }),
    });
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

  const setTenant = (s: string | null) => { setTenantSlug(s); setTenantSlugState(s); };

  return (
    <AuthContext.Provider value={{ user, tenant, tenantSlug, loading, login, createSchool, requestEmailCode, verifyEmailCode, applyInvitation, logout, setTenant }}>
      {children}
    </AuthContext.Provider>
  );
}
