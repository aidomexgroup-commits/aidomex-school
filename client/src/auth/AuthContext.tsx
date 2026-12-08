import { createContext, useContext, useState, useEffect } from "react";
import type { ReactNode } from "react";
import { api, setToken, setTenantSlug, getToken, getTenantSlug } from "../lib/api";

type User = { id: string; email: string; name: string; platformAdmin?: boolean };
type Tenant = { id: string; slug: string; name: string } | null;

type Ctx = {
  user: User | null;
  tenant: Tenant;
  tenantSlug: string | null;
  loading: boolean;
  login: (email: string, password: string, tenantSlug?: string) => Promise<void>;
  registerSchool: (data: any) => Promise<void>;
  logout: () => void;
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

  const login = async (email: string, password: string, ts?: string) => {
    const d = await api("/auth/login", { method: "POST", body: JSON.stringify({ email, password, tenantSlug: ts }) });
    setToken(d.token);
    setUser(d.user);
    setTenantSlug(d.tenantSlug);
    setTenantSlugState(d.tenantSlug);
  };

  const registerSchool = async (data: any) => {
    const d = await api("/auth/register-school", { method: "POST", body: JSON.stringify(data) });
    setToken(d.token);
    setUser(d.user);
    setTenantSlug(d.tenant.slug);
    setTenantSlugState(d.tenant.slug);
    setTenantState(d.tenant);
  };

  const logout = () => { setToken(null); setTenantSlug(null); setUser(null); setTenantState(null); setTenantSlugState(null); };
  const setTenant = (s: string | null) => { setTenantSlug(s); setTenantSlugState(s); };

  return (
    <AuthContext.Provider value={{ user, tenant, tenantSlug, loading, login, registerSchool, logout, setTenant }}>
      {children}
    </AuthContext.Provider>
  );
}
