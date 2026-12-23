import type { Platform } from "./lib/platform";
import type { Access } from "./lib/access";

export type Env = {
  DB: D1Database;
  FILES: R2Bucket;
  NOTIFICATIONS: Queue;
  EMAIL?: SendEmail;
  ENVIRONMENT: string;
  JWT_ISSUER: string;
  JWT_SECRET: string;
  /** Protected Worker secret. Never place this in wrangler "vars". */
  RESEND_API_KEY?: string;
  APP_URL?: string;
  PAYMENT_WEBHOOK_SECRET?: string;
  /** Bot check for sign-ups. Both must be set, or the check is off. The site key is public. */
  TURNSTILE_SECRET?: string;
  TURNSTILE_SITE_KEY?: string;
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
  status: string;
  /** Read only, decided by platform staff. */
  limited: boolean;
};

export type AuthUser = {
  id: string;
  email: string;
  fullName: string;
  /** True only during an open command center session. The old database flag gives nothing. */
  isPlatformAdmin: boolean;
  /** Read only, decided by platform staff. */
  limited: boolean;
  /** Two-step sign-in is on. A session without the second step is never accepted then. */
  twoStep: boolean;
};

export type Membership = {
  tenantId: string;
  role: Role;
};

export type AppVariables = {
  tenant: TenantContext | null;
  user: AuthUser | null;
  /** Set only while the membership is active and the school is open. */
  membership: Membership | null;
  /** Roles, permissions and class limits behind that membership. */
  access: Access | null;
  /** Server-side session id carried by the JWT, used for immediate logout. */
  sessionId: string | null;
  /** The second step of this sign-in, if one was given. */
  mfaMethod: "totp" | "recovery" | null;
  /** Set only during an open command center session of active platform staff. */
  platform: Platform | null;
};
