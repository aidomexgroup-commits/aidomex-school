export type Env = {
  DB: D1Database;
  FILES: R2Bucket;
  NOTIFICATIONS: Queue;
  ENVIRONMENT: string;
  JWT_ISSUER: string;
  JWT_SECRET: string;
};

export type Role =
  | "platform_admin"
  | "owner"
  | "admin"
  | "teacher"
  | "bursar"
  | "staff"
  | "parent"
  | "student";

export type TenantContext = {
  tenantId: string;
  slug: string;
  name: string;
};

export type AuthUser = {
  id: string;
  email: string;
  fullName: string;
  isPlatformAdmin: boolean;
};

export type Membership = {
  tenantId: string;
  role: Role;
};

export type AppVariables = {
  tenant: TenantContext | null;
  user: AuthUser | null;
  membership: Membership | null;
};
