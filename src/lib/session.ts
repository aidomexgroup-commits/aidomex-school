import type { Env } from "../types";
import { first, run } from "./db";
import { signToken } from "./auth";
import { hashIdentifier } from "./otp";

export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // matches the 7 day JWT
const SESSION_TTL_JWT = "7d";

export type SessionUser = {
  id: string;
  email: string;
  fullName: string;
  isPlatformAdmin: boolean;
};

export type CreatedSession = { sid: string; token: string; expiresAt: string };

/**
 * Issues a fresh server-side session plus its JWT. A new session id is always
 * generated here, so a caller can never fix or reuse a session (fixation).
 */
export async function createSession(
  env: Env,
  user: SessionUser,
  opts: { tenantSlug?: string | null; request?: Request } = {},
): Promise<CreatedSession> {
  const sid = `sess_${crypto.randomUUID()}`;
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000).toISOString();

  let userAgentHash: string | null = null;
  let ipHash: string | null = null;
  if (env.JWT_SECRET && opts.request) {
    const ua = opts.request.headers.get("user-agent");
    const ip = opts.request.headers.get("cf-connecting-ip") ||
      opts.request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (ua) userAgentHash = await hashIdentifier(env.JWT_SECRET, "ua", ua);
    if (ip) ipHash = await hashIdentifier(env.JWT_SECRET, "ip", ip);
  }

  await run(
    env.DB,
    `INSERT INTO auth_sessions (id, user_id, expires_at, user_agent_hash, ip_hash)
     VALUES (?,?,?,?,?)`,
    [sid, user.id, expiresAt, userAgentHash, ipHash],
  );

  const token = await signToken(
    env,
    {
      sub: user.id,
      email: user.email,
      name: user.fullName,
      platformAdmin: user.isPlatformAdmin,
      tenantId: opts.tenantSlug || null,
      sid,
    },
    SESSION_TTL_JWT,
  );

  return { sid, token, expiresAt };
}

/** A session is only valid while it exists, is unexpired and has not been revoked. */
export async function isSessionActive(env: Env, sid: string): Promise<boolean> {
  const row = await first<any>(
    env.DB,
    `SELECT id FROM auth_sessions
      WHERE id = ? AND revoked_at IS NULL AND expires_at > ?`,
    [sid, new Date().toISOString()],
  );
  return !!row;
}

export async function revokeSession(env: Env, sid: string): Promise<void> {
  await run(env.DB, "UPDATE auth_sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", [
    new Date().toISOString(),
    sid,
  ]);
}
