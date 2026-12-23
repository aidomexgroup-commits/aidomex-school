import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Env, AppVariables } from "../types";
import { first, newId, run } from "./db";
import { randomToken, hashToken } from "./workforce";

/**
 * Platform staff: people who run BigSchools itself. Their roles have nothing to
 * do with school memberships and give no access to any school's records.
 */
export const PLATFORM_ROLES = ["owner", "support", "moderator", "monitoring"] as const;
export type PlatformRole = (typeof PLATFORM_ROLES)[number];

/** A role holds exactly what is listed here. Anything else is refused. */
const PERMISSIONS: Record<PlatformRole, readonly string[]> = {
  owner: ["command.open", "schools.read", "schools.manage", "accounts.read", "accounts.moderate", "registrations.moderate", "tickets.manage", "monitoring.read", "staff.manage", "activity.read", "curriculum.manage", "legal.read"],
  support: ["command.open", "schools.read", "accounts.read", "tickets.manage", "monitoring.read"],
  moderator: ["command.open", "schools.read", "accounts.read", "accounts.moderate", "registrations.moderate"],
  monitoring: ["command.open", "monitoring.read"],
};

export type Platform = { userId: string; role: PlatformRole; openedAt: number; expiresAt: string };

export function platformCan(platform: Platform | null, permission: string): boolean {
  return !!platform && Object.hasOwn(PERMISSIONS, platform.role) && PERMISSIONS[platform.role].includes(permission);
}

const COMMAND_MENU = [
  { to: "/command", label: "Start", permission: "command.open" },
  { to: "/command/tickets", label: "Tickets", permission: "tickets.manage" },
  { to: "/command/users", label: "Users", permission: "accounts.read" },
  { to: "/command/schools", label: "Schools", permission: "accounts.read" },
  { to: "/command/appeals", label: "Appeals", permission: "accounts.moderate" },
  { to: "/command/listings", label: "Listings to approve", permission: "registrations.moderate" },
  { to: "/command/signups", label: "Sign-ups to check", permission: "registrations.moderate" },
  { to: "/command/monitoring", label: "Monitoring", permission: "monitoring.read" },
  { to: "/command/staff", label: "Platform staff", permission: "staff.manage" },
  { to: "/command/support-settings", label: "Support settings", permission: "staff.manage" },
  { to: "/command/activity", label: "Activity", permission: "activity.read" },
];
export function commandMenu(platform: Platform) {
  return COMMAND_MENU.filter((i) => platformCan(platform, i.permission)).map(({ to, label }) => ({ to, label }));
}

/** The browser refuses this name unless the cookie is Secure and for this host only. */
const COOKIE = "__Host-bs_command";
export const COMMAND_IDLE_MS = 30 * 60 * 1000;
export const COMMAND_MAX_MS = 8 * 60 * 60 * 1000;
/** Serious actions need a full sign-in no older than this. */
export const FRESH_MS = 10 * 60 * 1000;
/** The first step of the sign-in must be this recent when the second is given. */
export const FIRST_STEP_MS = 15 * 60 * 1000;

type Ctx = Context<{ Bindings: Env; Variables: AppVariables }>;

/**
 * Reads the command session behind the cookie. Everything is checked again on
 * every request: role, account, two-step, the sign-in it belongs to, idle time.
 */
export async function loadPlatform(c: Ctx): Promise<(Platform & { authSessionId: string }) | null> {
  const cookie = getCookie(c, COOKIE);
  if (!cookie) return null;
  const id = await hashToken(cookie);
  const now = new Date();
  const row = await first<any>(
    c.env.DB,
    `SELECT s.user_id, s.auth_session_id, s.created_at, s.last_seen_at, s.expires_at, p.role
       FROM command_sessions s
       JOIN platform_staff p ON p.user_id = s.user_id AND p.status = 'active'
       JOIN platform_users u ON u.id = s.user_id AND u.status = 'active' AND u.mfa_enabled = 1
       JOIN auth_sessions a ON a.id = s.auth_session_id AND a.user_id = s.user_id AND a.revoked_at IS NULL AND a.expires_at > ?
      WHERE s.id = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND s.last_seen_at > ?`,
    [now.toISOString(), id, now.toISOString(), new Date(now.getTime() - COMMAND_IDLE_MS).toISOString()],
  );
  if (!row) return null;
  if (now.getTime() - Date.parse(row.last_seen_at) > 60_000) {
    await run(c.env.DB, "UPDATE command_sessions SET last_seen_at = ? WHERE id = ? AND revoked_at IS NULL", [now.toISOString(), id]);
  }
  return { userId: row.user_id, role: row.role, openedAt: Date.parse(row.created_at), expiresAt: row.expires_at, authSessionId: row.auth_session_id };
}

export async function openCommandSession(c: Ctx, userId: string, authSessionId: string): Promise<void> {
  const token = randomToken();
  const now = new Date();
  // One command session per person: opening a new one ends the others.
  await revokeCommandSessions(c.env.DB, userId);
  await run(
    c.env.DB,
    "INSERT INTO command_sessions (id, user_id, auth_session_id, created_at, last_seen_at, expires_at) VALUES (?,?,?,?,?,?)",
    [await hashToken(token), userId, authSessionId, now.toISOString(), now.toISOString(), new Date(now.getTime() + COMMAND_MAX_MS).toISOString()],
  );
  setCookie(c, COOKIE, token, { path: "/", secure: true, httpOnly: true, sameSite: "Strict", maxAge: COMMAND_MAX_MS / 1000 });
}

export async function revokeCommandSessions(db: D1Database, userId: string): Promise<void> {
  await run(db, "UPDATE command_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", [new Date().toISOString(), userId]);
}

export function clearCommandCookie(c: Ctx): void {
  deleteCookie(c, COOKIE, { path: "/", secure: true });
}

/**
 * Makes one change and records it, together or not at all. Returns false, and
 * records nothing, when the change matched no row.
 */
export async function changeWithAudit(
  env: Env,
  change: { sql: string; params: any[] },
  log: { actorUserId: string; action: string; targetType: string; targetId: string; tenantId?: string | null; metadata?: unknown },
): Promise<boolean> {
  const [result] = await env.DB.batch([
    env.DB.prepare(change.sql).bind(...change.params),
    env.DB.prepare(
      `INSERT INTO audit_logs (id, tenant_id, actor_user_id, action, target_type, target_id, metadata_json)
       SELECT ?,?,?,?,?,?,? WHERE changes() > 0`,
    ).bind(newId("aud"), log.tenantId || null, log.actorUserId, log.action, log.targetType, log.targetId, log.metadata ? JSON.stringify(log.metadata) : null),
  ]);
  return !!result.meta?.changes;
}
