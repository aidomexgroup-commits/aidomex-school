import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { hashPassword, verifyPassword } from "../lib/auth";
import { hashToken, randomToken } from "../lib/workforce";
import { roleMembershipRole } from "../lib/permissions";
import { userCanGrantRole } from "../lib/grants";
import { joinSchool } from "../lib/memberships";
import { audit } from "../lib/audit";
import { sendOtpEmail, sendPasswordResetEmail, EmailDeliveryError, classifyResendFailure } from "../lib/email";
import { provisionSchoolEmail } from "../lib/school-email";
import { createSession, revokeSession, SESSION_TTL_SECONDS } from "../lib/session";
import { cancelChallenges, checkSecondStep, consumeChallenge, refuseSecondStep, startChallenge, tellAboutTwoStep, tryChallenge, type SecondStep } from "../lib/mfa";
import { openCommandSession } from "../lib/platform";
import {
  OTP_MAX_ATTEMPTS,
  OTP_REQUESTS_PER_HOUR,
  OTP_REQUEST_IP_PER_HOUR,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  OTP_VERIFY_PER_10_MIN,
  clientIp,
  generateOtp,
  hashIdentifier,
  hashOtp,
  normalizeEmail,
  rateLimit,
  recordAuthEvent,
  timingSafeEqualHex,
} from "../lib/otp";
import { z } from "zod";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

import { normalizeSlug, isReserved } from "../lib/slug";
import { afterReply, refuseBots } from "../lib/bot-check";
import { createSchool, flagSignup, freeSlug, isThrowaway, similarSchools } from "../lib/registration";
import {
  INSTITUTION_REQUIRED_DOCS,
  USER_REQUIRED_DOCS,
  validateLegalAcceptance,
  recordLegalAcceptance,
  pendingLegalDocs,
} from "../lib/legal";

// Passwords are always PBKDF2 strings. This sentinel can never verify, so a
// passwordless account cannot be signed into through the password route.
const UNUSABLE_PASSWORD_HASH = "!passwordless";

function otpSecret(env: Env): string {
  return env.JWT_SECRET;
}

const PASSWORD_RESET_TTL_MS = 30 * 60 * 1000; // 30 minutes
const PASSWORD_RESET_REQUESTS_PER_HOUR = 5;
const PASSWORD_RESET_IP_PER_HOUR = 20;

function appUrl(env: Env): string {
  return (env.APP_URL || "https://www.bigschools.space").replace(/\/$/, "");
}

function retryAfter(c: any, seconds: number, message: string) {
  c.header("Retry-After", String(seconds));
  return c.json({ error: message, retryAfter: seconds }, 429);
}

/** Compared when there is no password to check, so the reply takes the same time. */
const NO_PASSWORD_HASH = `pbkdf2$100000$${"0".repeat(32)}$${"0".repeat(64)}`;

/** Accounts made without proof of the address may not create anything yet. */
async function emailIsConfirmed(db: D1Database, userId: string): Promise<boolean> {
  return !!(await first<any>(db, "SELECT email_verified_at FROM platform_users WHERE id = ?", [userId]))?.email_verified_at;
}

const registerSchema = z.object({
  schoolName: z.string().min(2).max(120),
  adminName: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8),
});

/**
 * Deprecated. Superseded by POST /api/auth/otp/request followed by
 * POST /api/auth/school/register.
 *
 * The endpoint still provisions the school and account for a new address, but
 * nobody has proved that address yet. So it never issues a session and the
 * password sent here is not used: the owner gets in with an email code, which
 * confirms the address, and can then choose a password. It answers the same,
 * and as fast, whether or not the address is already registered.
 */
app.post("/register-school", async (c) => {
  c.header("Deprecation", "true");
  c.header("Link", '</api/auth/otp/request>; rel="successor-version"');
  c.header("Cache-Control", "no-store");

  const ipHash = await hashIdentifier(otpSecret(c.env), "ip", clientIp(c.req.raw));
  const limit = await rateLimit(c.env.DB, `register:ip:${ipHash}`, 10, 60 * 60 * 1000);
  if (!limit.allowed) {
    await recordAuthEvent(c.env.DB, { event: "otp_rate_limited", ipHash });
    return retryAfter(c, limit.retryAfterSeconds, "too many attempts");
  }

  const body = await c.req.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input", details: parsed.error.flatten() }, 400);
  const { schoolName, adminName } = parsed.data;
  const email = normalizeEmail(parsed.data.email);
  const legal = validateLegalAcceptance(body, INSTITUTION_REQUIRED_DOCS);
  if (!legal.ok) {
    return c.json({ error: legal.error, code: "LEGAL_ACCEPTANCE_REQUIRED", missing: legal.missing }, 400);
  }

  if (isReserved(normalizeSlug(schoolName))) return c.json({ error: "school name reserved" }, 400);

  await afterReply(c, async () => {
    const existing = await first(c.env.DB, "SELECT id FROM platform_users WHERE lower(email) = ?", [email]);
    if (existing) return;
    const similar = await similarSchools(c.env.DB, schoolName);
    const slug = await freeSlug(c.env.DB, normalizeSlug(schoolName));

    const tenantId = newId("ten");
    const userId = newId("usr");

    await run(c.env.DB, "INSERT INTO tenants (id, slug, name, status) VALUES (?,?,?,?)", [tenantId, slug, schoolName, "trial"]);
    await run(c.env.DB, "INSERT INTO platform_users (id, email, password_hash, full_name, is_platform_admin) VALUES (?,?,?,?,0)", [userId, email, UNUSABLE_PASSWORD_HASH, adminName]);
    await run(c.env.DB, "INSERT INTO memberships (id, tenant_id, user_id, role, status) VALUES (?,?,?,?,?)", [newId("mem"), tenantId, userId, "owner", "active"]);
    // trial subscription on starter plan
    await run(c.env.DB, "INSERT INTO subscriptions (id, tenant_id, plan_id, status) VALUES (?,?,?,?)", [newId("sub"), tenantId, "plan_starter", "trial"]);

    // Centralized multi-tenant email identities for the new school. A failure
    // here must not lose the registration: the school can re-run provisioning
    // from the Communications screen.
    try {
      await provisionSchoolEmail(c.env, { tenantId, planId: "plan_starter" });
    } catch (error: any) {
      console.error("school email provisioning failed", { code: error?.code || "unknown" });
    }

    await recordLegalAcceptance(c.env.DB, {
      userId,
      tenantId,
      documents: legal.accepted,
      method: "institution_registration",
      consentReference: tenantId,
      metadata: { legacy: true },
    });
    await audit(c.env, {
      tenantId,
      actorUserId: userId,
      action: "school.registered",
      targetType: "tenant",
      targetId: tenantId,
      metadata: { method: "legacy_password_registration" },
    });
    await flagSignup(c.env.DB, userId, tenantId, "email_not_confirmed");
    if (similar.length) await flagSignup(c.env.DB, userId, tenantId, "similar_school", similar.map((s) => s.slug).join(", "));
    await recordAuthEvent(c.env.DB, { event: "school_provisioned", userId, ipHash });
  });

  return c.json(
    {
      ok: true,
      status: "sign_in_required",
      message: "Sign in with an email code to confirm your address and continue.",
    },
    202,
  );
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  tenantSlug: z.string().optional(),
});

// A single, deliberately generic message: it must not reveal whether the email
// exists, whether the account is passwordless, or which part failed.
const INVALID_LOGIN_MESSAGE =
  "Unable to sign in with those details. Check your credentials or reset your password.";
const ACCOUNT_UNAVAILABLE_MESSAGE =
  "This account is suspended. We sent you an email with the reason and a link to appeal. You can also write to us on the Contact support page.";

app.post("/login", async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);

  const email = normalizeEmail(parsed.data.email);
  const { password, tenantSlug } = parsed.data;

  // Counted before the account is looked up, so the limit says nothing about
  // whether the address exists.
  const limits: [string, number][] = [
    [`login:email:${await hashIdentifier(otpSecret(c.env), "email", email)}`, 10],
    [`login:ip:${await hashIdentifier(otpSecret(c.env), "ip", clientIp(c.req.raw))}`, 60],
  ];
  for (const [key, max] of limits) {
    const limit = await rateLimit(c.env.DB, key, max, 10 * 60 * 1000);
    if (!limit.allowed) return retryAfter(c, limit.retryAfterSeconds, "too many attempts");
  }

  const user = await first<any>(
    c.env.DB,
    "SELECT id, email, password_hash, full_name, status, mfa_enabled FROM platform_users WHERE lower(email) = ?",
    [email],
  );

  // Passwordless accounts carry a sentinel that can never verify. They must use
  // an email code or complete a password reset before password sign-in works.
  // The same work is done when there is no account at all.
  const usable = !!user?.password_hash?.startsWith("pbkdf2$");
  const matches = await verifyPassword(password, usable ? user.password_hash : NO_PASSWORD_HASH);
  if (!usable || !matches) return c.json({ error: INVALID_LOGIN_MESSAGE, code: "invalid_credentials" }, 401);
  // Only somebody who knows the password learns that the account is suspended.
  if (user.status && user.status !== "active") {
    return c.json({ error: ACCOUNT_UNAVAILABLE_MESSAGE, code: "account_unavailable" }, 403);
  }

  c.header("Cache-Control", "no-store");
  if (user.mfa_enabled) return c.json(await startChallenge(c.env, user.id, "password", tenantSlug || null));
  const { sid: _sid, membership: _membership, ...signedIn } = await finishSignIn(c, user, tenantSlug || null, null, "password_sign_in");
  return c.json(signedIn);
});

/** The person's own active school. A requested school counts only with a membership in it. */
async function schoolFor(db: D1Database, userId: string, slug: string | null) {
  return first<any>(
    db,
    `SELECT m.role, t.id AS tenant_id, t.slug, t.name
       FROM memberships m JOIN tenants t ON t.id = m.tenant_id
      WHERE m.user_id = ? AND m.status = 'active' AND t.status NOT IN ('suspended','cancelled')
        AND (? IS NULL OR t.slug = ?)
      ORDER BY m.created_at LIMIT 1`,
    [userId, slug, slug],
  );
}

/**
 * The only place where a sign-in becomes a session. Callers have checked every
 * step: `mfa` must be set for an account with two-step sign-in. Without a
 * membership the person is signed in, but attached to no school.
 */
async function finishSignIn(c: any, user: { id: string; email: string; full_name: string; mfa_enabled?: number }, slug: string | null, mfa: SecondStep | null, event: string) {
  if (user.mfa_enabled && !mfa) throw new Error("the second step is missing");
  const membership = await schoolFor(c.env.DB, user.id, slug);
  const session = await createSession(
    c.env,
    { id: user.id, email: user.email, fullName: user.full_name, isPlatformAdmin: false },
    { tenantSlug: membership?.slug || null, request: c.req.raw, mfa },
  );
  await run(c.env.DB, "UPDATE platform_users SET last_login_at = ? WHERE id = ?", [new Date().toISOString(), user.id]);
  await recordAuthEvent(c.env.DB, { event, userId: user.id, emailHash: await hashIdentifier(otpSecret(c.env), "email", user.email) });
  return {
    sid: session.sid,
    token: session.token,
    expiresAt: session.expiresAt,
    expiresInSeconds: SESSION_TTL_SECONDS,
    user: { id: user.id, email: user.email, name: user.full_name },
    tenantSlug: (membership?.slug || null) as string | null,
    membership: membership ? { tenantId: membership.tenant_id, slug: membership.slug, name: membership.name, role: membership.role } : null,
  };
}

const secondStepSchema = z.object({
  challenge: z.string().min(20).max(200),
  code: z.string().max(20).optional(),
  recoveryCode: z.string().max(40).optional(),
  /** Asked for by the staff sign-in page: open the command center with the same code. */
  command: z.boolean().optional(),
});

/** Second step of a sign-in: a code from the app, or a recovery code. */
app.post("/mfa/verify", async (c) => {
  c.header("Cache-Control", "no-store");
  const parsed = secondStepSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success || (!parsed.data.code && !parsed.data.recoveryCode)) return c.json({ error: "invalid input" }, 400);
  const ipHash = await hashIdentifier(otpSecret(c.env), "ip", clientIp(c.req.raw));
  const fromHere = await rateLimit(c.env.DB, `mfa:ip:${ipHash}`, 100, 10 * 60 * 1000);
  if (!fromHere.allowed) return retryAfter(c, fromHere.retryAfterSeconds, "too many attempts");

  const again = () => c.json({ error: "This sign-in took too long or had too many wrong codes. Please sign in again.", code: "sign_in_again" }, 401);
  const challenge = await tryChallenge(c.env, parsed.data.challenge);
  if (!challenge) return again();
  const user = await first<any>(c.env.DB, "SELECT id, email, full_name, status, mfa_enabled FROM platform_users WHERE id = ?", [challenge.userId]);
  if (!user || user.status !== "active" || !user.mfa_enabled) return again();
  const checked = await checkSecondStep(c.env, user.id, parsed.data);
  if (!checked.ok) return refuseSecondStep(c, checked);
  // Single use: of two requests with two right codes, one signs in.
  if (!(await consumeChallenge(c.env, challenge.id))) return again();

  const { sid, ...signedIn } = await finishSignIn(c, user, challenge.tenantSlug, checked.method, "mfa_verified");
  await audit(c.env, {
    tenantId: signedIn.membership?.tenantId || null, actorUserId: user.id, action: "auth.two_step_sign_in", targetType: "platform_user", targetId: user.id, metadata: { method: checked.method },
  });
  if (checked.method === "recovery") await tellAboutTwoStep(c.env, user.id, "recovery_code_used");
  // A recovery code opens the school pages, never the command center.
  if (parsed.data.command && checked.method === "totp" && (await first(c.env.DB, "SELECT 1 AS x FROM platform_staff WHERE user_id = ? AND status = 'active'", [user.id]))) {
    await openCommandSession(c, user.id, sid);
    await audit(c.env, { actorUserId: user.id, action: "command.signed_in", targetType: "platform_user", targetId: user.id });
  }
  return c.json(signedIn);
});

// ---------------------------------------------------------------------------
// Password recovery
// ---------------------------------------------------------------------------

const forgotPasswordSchema = z.object({ email: z.string().email().max(254), tenantSlug: z.string().regex(/^[a-z0-9-]{1,63}$/).optional() });

/**
 * Starts a password reset. The response is always the same generic message so
 * the endpoint cannot be used to enumerate registered addresses.
 */
app.post("/forgot-password", async (c) => {
  const parsed = forgotPasswordSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);

  const email = normalizeEmail(parsed.data.email);
  const secret = otpSecret(c.env);
  const emailHash = await hashIdentifier(secret, "email", email);
  const ipHash = await hashIdentifier(secret, "ip", clientIp(c.req.raw));

  const ipLimit = await rateLimit(
    c.env.DB,
    `reset:req:ip:${ipHash}`,
    PASSWORD_RESET_IP_PER_HOUR,
    60 * 60 * 1000,
  );
  if (!ipLimit.allowed) {
    await recordAuthEvent(c.env.DB, { event: "password_reset_rate_limited", ipHash });
    return retryAfter(c, ipLimit.retryAfterSeconds, "too many requests");
  }
  const emailLimit = await rateLimit(
    c.env.DB,
    `reset:req:email:${emailHash}`,
    PASSWORD_RESET_REQUESTS_PER_HOUR,
    60 * 60 * 1000,
  );
  if (!emailLimit.allowed) {
    await recordAuthEvent(c.env.DB, { event: "password_reset_rate_limited", emailHash, ipHash });
    return retryAfter(c, emailLimit.retryAfterSeconds, "too many requests");
  }

  const generic = {
    ok: true,
    message: "If an account exists for this email address, password reset instructions will be sent.",
  };

  // After the reply: sending an email takes time that would show an account exists.
  await afterReply(c, async () => {
    const user = await first<any>(
      c.env.DB,
      "SELECT id, email, full_name, status, mfa_enabled FROM platform_users WHERE lower(email) = ?",
      [email],
    );
    if (!user || (user.status && user.status !== "active")) return;
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS).toISOString();
    const token = randomToken();
    const tokenHash = await hashToken(token);

    // Only the newest link should work: supersede any outstanding tokens.
    await run(
      c.env.DB,
      "UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL",
      [now, user.id],
    );
    await run(
      c.env.DB,
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at, requested_ip_hash)
       VALUES (?,?,?,?,?,?)`,
      [newId("prt"), user.id, tokenHash, expiresAt, now, ipHash],
    );

    const resetUrl = `${appUrl(c.env)}/reset-password?token=${encodeURIComponent(token)}${parsed.data.tenantSlug ? `&school=${parsed.data.tenantSlug}` : ""}`;
    try {
      await sendPasswordResetEmail(c.env, {
        to: user.email,
        name: user.full_name,
        resetUrl,
        expiresInMinutes: PASSWORD_RESET_TTL_MS / 60000,
      });
    } catch (error) {
      // Never leak provider detail or the token; the generic response stands.
      const reason = error instanceof EmailDeliveryError ? error.code : "email_send_failed";
      console.error("password reset email delivery failed", { code: reason });
    }
    await recordAuthEvent(c.env.DB, { event: "password_reset_requested", userId: user.id, emailHash, ipHash });
  });

  c.header("Cache-Control", "no-store");
  return c.json(generic);
});

const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(8).max(200),
});

/**
 * Completes a password reset. The token is single use and short lived; the new
 * password is hashed with the same PBKDF2 implementation as every other login.
 */
app.post("/reset-password", async (c) => {
  const parsed = resetPasswordSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);

  const ipHash = await hashIdentifier(otpSecret(c.env), "ip", clientIp(c.req.raw));
  const attemptLimit = await rateLimit(c.env.DB, `reset:submit:ip:${ipHash}`, 30, 15 * 60 * 1000);
  if (!attemptLimit.allowed) {
    return retryAfter(c, attemptLimit.retryAfterSeconds, "too many attempts");
  }

  const tokenHash = await hashToken(parsed.data.token);
  const row = await first<any>(
    c.env.DB,
    "SELECT id, user_id, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?",
    [tokenHash],
  );
  if (!row || row.used_at) {
    return c.json(
      { error: "This password reset link is invalid or has already been used.", code: "invalid_token" },
      400,
    );
  }
  if (Date.parse(row.expires_at) <= Date.now()) {
    return c.json(
      { error: "This password reset link has expired. Please request a new one.", code: "expired_token" },
      400,
    );
  }

  const now = new Date().toISOString();
  // Atomic single-use claim: the first request to flip used_at wins.
  const consumed = await run(
    c.env.DB,
    "UPDATE password_reset_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL",
    [now, row.id],
  );
  if (!consumed.meta || consumed.meta.changes === 0) {
    return c.json(
      { error: "This password reset link is invalid or has already been used.", code: "invalid_token" },
      400,
    );
  }

  const passwordHash = await hashPassword(parsed.data.password);
  await run(
    c.env.DB,
    "UPDATE platform_users SET password_hash = ?, email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?",
    [passwordHash, now, row.user_id],
  );
  // A reset invalidates every existing session for the account.
  await run(c.env.DB, "UPDATE auth_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL", [
    now,
    row.user_id,
  ]);
  // A sign-in that was begun with the old password cannot be finished. Two-step stays on.
  await cancelChallenges(c.env.DB, row.user_id);
  await recordAuthEvent(c.env.DB, { event: "password_reset_completed", userId: row.user_id, ipHash });
  await audit(c.env, {
    tenantId: null,
    actorUserId: row.user_id,
    action: "auth.password_reset",
    targetType: "platform_user",
    targetId: row.user_id,
    metadata: {},
  });

  c.header("Cache-Control", "no-store");
  return c.json({
    ok: true,
    message: "Your password has been updated. You can now sign in with your new password.",
  });
});

// ---------------------------------------------------------------------------
// Passwordless email authentication (six-digit one-time code)
// ---------------------------------------------------------------------------

/**
 * Maps a delivery failure onto a status the client can act on. The provider's
 * own code stays in the logs and audit trail; the response only carries a
 * coarse, non-sensitive reason.
 */
function deliveryFailureResponse(c: any, kind: string) {
  if (kind === "plan_restricted") {
    return c.json(
      {
        error: "Email verification is temporarily unavailable. Please contact the platform administrator.",
        code: "email_recipient_restricted",
        retryable: false,
      },
      503,
    );
  }
  if (kind === "configuration") {
    return c.json(
      {
        error: "Email verification is temporarily unavailable. Please contact the platform administrator.",
        code: "email_misconfigured",
        retryable: false,
      },
      503,
    );
  }
  if (kind === "recipient") {
    return c.json(
      {
        error: "We could not deliver to that email address. Please check the address or use a different one. Your details have not been lost.",
        code: "email_recipient_rejected",
        retryable: false,
      },
      422,
    );
  }
  if (kind === "quota" || kind === "rate_limited") {
    c.header("Retry-After", String(60));
    return c.json(
      {
        error: "We could not send your verification email right now because email sending is busy. Your registration details have been saved. Please try again in a minute.",
        code: "email_rate_limited",
        retryable: true,
        retryAfter: 60,
      },
      429,
    );
  }
  if (kind === "unavailable") {
    return c.json(
      {
        error: "We could not send your verification email right now. Your registration details have been saved. Please try again.",
        code: "email_unavailable",
        retryable: true,
      },
      503,
    );
  }
  return c.json(
    {
      error: "We could not send your verification email right now. Your registration details have been saved. Please try again.",
      code: "email_send_failed",
      retryable: true,
    },
    502,
  );
}

const otpRequestSchema = z.object({
  email: z.string().email().max(254),
  tenantSlug: z.string().min(1).max(63).optional(),
  humanToken: z.string().max(2048).optional(),
});

/** Codes one internet address may ask for in an hour before the bot check appears. */
const CODES_BEFORE_BOT_CHECK = 5;

/**
 * Requests a sign-in code. The response is identical whether or not an account
 * exists, and a code is sent either way, so this endpoint cannot be used to
 * enumerate accounts.
 */
app.post("/otp/request", async (c) => {
  const parsed = otpRequestSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);

  const email = normalizeEmail(parsed.data.email);
  const secret = otpSecret(c.env);
  const ip = clientIp(c.req.raw);
  const emailHash = await hashIdentifier(secret, "email", email);
  const ipHash = await hashIdentifier(secret, "ip", ip);

  // Cooldown first: repeated clicks should not burn the hourly quota.
  const previous = await first<any>(
    c.env.DB,
    "SELECT created_at FROM email_otp_challenges WHERE email = ? ORDER BY created_at DESC LIMIT 1",
    [email],
  );
  if (previous) {
    const elapsed = Date.now() - Date.parse(previous.created_at);
    if (elapsed < OTP_RESEND_COOLDOWN_MS) {
      const wait = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsed) / 1000);
      await recordAuthEvent(c.env.DB, { event: "otp_rate_limited", emailHash, ipHash });
      return retryAfter(c, wait, "please wait before requesting another code");
    }
  }

  const ipLimit = await rateLimit(c.env.DB, `otp:req:ip:${ipHash}`, OTP_REQUEST_IP_PER_HOUR, 60 * 60 * 1000);
  if (!ipLimit.allowed) {
    await recordAuthEvent(c.env.DB, { event: "otp_rate_limited", emailHash, ipHash });
    return retryAfter(c, ipLimit.retryAfterSeconds, "too many requests");
  }
  if (ipLimit.count > CODES_BEFORE_BOT_CHECK) {
    const bot = await refuseBots(c, parsed.data.humanToken); if (bot) return bot;
  }
  const emailLimit = await rateLimit(c.env.DB, `otp:req:email:${emailHash}`, OTP_REQUESTS_PER_HOUR, 60 * 60 * 1000);
  if (!emailLimit.allowed) {
    await recordAuthEvent(c.env.DB, { event: "otp_rate_limited", emailHash, ipHash });
    return retryAfter(c, emailLimit.retryAfterSeconds, "too many requests");
  }

  const user = await first<any>(
    c.env.DB,
    "SELECT id, full_name FROM platform_users WHERE lower(email) = ?",
    [email],
  );
  let schoolName: string | null = null;
  if (parsed.data.tenantSlug) {
    const tenant = await first<any>(c.env.DB, "SELECT name FROM tenants WHERE slug = ?", [parsed.data.tenantSlug]);
    schoolName = tenant?.name || null;
  }

  const challengeId = newId("otp");
  const code = generateOtp();
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();
  const codeHash = await hashOtp(secret, challengeId, code);

  // Only the newest code can ever be used.
  await run(
    c.env.DB,
    "UPDATE email_otp_challenges SET consumed_at = ? WHERE email = ? AND purpose = 'login' AND consumed_at IS NULL",
    [now, email],
  );
  await run(
    c.env.DB,
    `INSERT INTO email_otp_challenges (id, email, purpose, code_hash, max_attempts, expires_at, created_at, request_ip_hash)
     VALUES (?,?,?,?,?,?,?,?)`,
    [challengeId, email, "login", codeHash, OTP_MAX_ATTEMPTS, expiresAt, now, ipHash],
  );

  try {
    await sendOtpEmail(c.env, {
      to: email,
      code,
      name: user?.full_name || null,
      schoolName,
      expiresInMinutes: OTP_TTL_MS / 60000,
    });
  } catch (error) {
    // A failed send must not leave a usable challenge behind, nor block an
    // immediate retry with the resend cooldown.
    await run(c.env.DB, "DELETE FROM email_otp_challenges WHERE id = ?", [challengeId]);
    const reason = error instanceof EmailDeliveryError ? error.code : "email_send_failed";
    console.error("otp email delivery failed", { code: reason });
    await recordAuthEvent(c.env.DB, { event: "otp_delivery_failed", userId: user?.id || null, emailHash, ipHash });
    return deliveryFailureResponse(c, classifyResendFailure(error));
  }

  await recordAuthEvent(c.env.DB, { event: "otp_requested", userId: user?.id || null, emailHash, ipHash });
  c.header("Cache-Control", "no-store");
  return c.json({
    ok: true,
    expiresInSeconds: OTP_TTL_MS / 1000,
    resendAfterSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
  });
});

const otpVerifySchema = z.object({
  email: z.string().email().max(254),
  code: z.string().regex(/^\d{6}$/),
  tenantSlug: z.string().min(1).max(63).optional(),
  fullName: z.string().min(2).max(120).optional(),
});

/**
 * Verifies a code and starts a session. New addresses get an account with no
 * memberships or roles; privileged access only ever comes from a school admin's
 * invitation or an explicit school registration.
 */
app.post("/otp/verify", async (c) => {
  const parsed = otpVerifySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);

  const email = normalizeEmail(parsed.data.email);
  const secret = otpSecret(c.env);
  const ip = clientIp(c.req.raw);
  const emailHash = await hashIdentifier(secret, "email", email);
  const ipHash = await hashIdentifier(secret, "ip", ip);

  const verifyLimit = await rateLimit(c.env.DB, `otp:verify:email:${emailHash}`, OTP_VERIFY_PER_10_MIN, 10 * 60 * 1000);
  if (!verifyLimit.allowed) {
    await recordAuthEvent(c.env.DB, { event: "otp_rate_limited", emailHash, ipHash });
    return retryAfter(c, verifyLimit.retryAfterSeconds, "too many attempts");
  }
  const verifyIpLimit = await rateLimit(c.env.DB, `otp:verify:ip:${ipHash}`, OTP_VERIFY_PER_10_MIN * 3, 10 * 60 * 1000);
  if (!verifyIpLimit.allowed) {
    await recordAuthEvent(c.env.DB, { event: "otp_rate_limited", emailHash, ipHash });
    return retryAfter(c, verifyIpLimit.retryAfterSeconds, "too many attempts");
  }

  const invalid = () => c.json({ error: "invalid or expired code" }, 401);

  const challenge = await first<any>(
    c.env.DB,
    `SELECT id, code_hash, attempts, max_attempts, expires_at
       FROM email_otp_challenges
      WHERE email = ? AND purpose = 'login' AND consumed_at IS NULL
      ORDER BY created_at DESC LIMIT 1`,
    [email],
  );
  if (!challenge) return invalid();

  if (Date.parse(challenge.expires_at) <= Date.now() || challenge.attempts >= challenge.max_attempts) {
    await run(c.env.DB, "UPDATE email_otp_challenges SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL", [
      new Date().toISOString(),
      challenge.id,
    ]);
    await recordAuthEvent(c.env.DB, { event: "otp_failed", emailHash, ipHash });
    return invalid();
  }

  const expected = await hashOtp(secret, challenge.id, parsed.data.code);
  const matches = timingSafeEqualHex(expected, challenge.code_hash);
  const attempts = challenge.attempts + 1;

  if (!matches) {
    const locked = attempts >= challenge.max_attempts;
    await run(
      c.env.DB,
      "UPDATE email_otp_challenges SET attempts = ?, consumed_at = CASE WHEN ? THEN ? ELSE consumed_at END WHERE id = ? AND consumed_at IS NULL",
      [attempts, locked ? 1 : 0, new Date().toISOString(), challenge.id],
    );
    await recordAuthEvent(c.env.DB, { event: locked ? "otp_locked" : "otp_failed", emailHash, ipHash });
    return invalid();
  }

  // Single use: only the request that actually flips consumed_at may proceed.
  const consumed = await run(
    c.env.DB,
    "UPDATE email_otp_challenges SET consumed_at = ?, attempts = ? WHERE id = ? AND consumed_at IS NULL",
    [new Date().toISOString(), attempts, challenge.id],
  );
  if (!consumed.meta || consumed.meta.changes === 0) return invalid();

  const now = new Date().toISOString();
  let user = await first<any>(
    c.env.DB,
    "SELECT id, email, full_name, status, mfa_enabled FROM platform_users WHERE lower(email) = ?",
    [email],
  );
  let isNewUser = false;

  if (!user) {
    const userId = newId("usr");
    const fullName = parsed.data.fullName?.trim() || email.split("@")[0];
    try {
      await run(
        c.env.DB,
        `INSERT INTO platform_users (id, email, password_hash, full_name, is_platform_admin, email_verified_at)
         VALUES (?,?,?,?,0,?)`,
        [userId, email, UNUSABLE_PASSWORD_HASH, fullName, now],
      );
      user = { id: userId, email, full_name: fullName, is_platform_admin: 0 };
      isNewUser = true;
    } catch {
      // A concurrent first sign-in won the insert; use that account.
      user = await first<any>(
        c.env.DB,
        "SELECT id, email, full_name, status, mfa_enabled FROM platform_users WHERE lower(email) = ?",
        [email],
      );
      if (!user) return c.json({ error: "unable to create account" }, 500);
    }
  } else if (user.status && user.status !== "active") {
    return c.json({ error: ACCOUNT_UNAVAILABLE_MESSAGE, code: "account_unavailable" }, 403);
  } else {
    await run(
      c.env.DB,
      "UPDATE platform_users SET email_verified_at = COALESCE(email_verified_at, ?) WHERE id = ?",
      [now, user.id],
    );
  }

  c.header("Cache-Control", "no-store");
  if (user.mfa_enabled) return c.json(await startChallenge(c.env, user.id, "email_code", parsed.data.tenantSlug || null));
  const { sid: _sid, ...signedIn } = await finishSignIn(c, user, parsed.data.tenantSlug || null, null, "otp_verified");
  await audit(c.env, {
    tenantId: signedIn.membership?.tenantId || null,
    actorUserId: user.id,
    action: "auth.otp_sign_in",
    targetType: "platform_user",
    targetId: user.id,
    metadata: { isNewUser, tenant: signedIn.tenantSlug },
  });
  return c.json({ ...signedIn, isNewUser });
});

/** Revokes the current session server-side; the token stops working immediately. */
app.post("/logout", async (c) => {
  const sid = c.get("sessionId");
  if (sid) {
    await revokeSession(c.env, sid);
    await recordAuthEvent(c.env.DB, { event: "session_revoked", userId: c.get("user")?.id || null });
  }
  return c.json({ ok: true });
});

/**
 * Accepts a staff invitation for the signed-in account. The invitation must be
 * addressed to the session's email, so a leaked link cannot be redeemed by a
 * different account.
 */
app.post("/invitation/accept", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const inviteBody = await c.req.json().catch(() => null);
  const parsed = z
    .object({ token: z.string().min(16), fullName: z.string().min(2).max(120).optional() })
    .safeParse(inviteBody);
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const legal = validateLegalAcceptance(inviteBody, USER_REQUIRED_DOCS);
  if (!legal.ok) {
    return c.json({ error: legal.error, code: "LEGAL_ACCEPTANCE_REQUIRED", missing: legal.missing }, 400);
  }

  const tokenHash = await hashToken(parsed.data.token);
  const invite = await first<any>(c.env.DB, "SELECT * FROM staff_invitations WHERE token_hash = ?", [tokenHash]);
  if (!invite) return c.json({ error: "invalid invitation" }, 404);
  if (invite.email.toLowerCase() !== user.email.toLowerCase()) {
    return c.json({ error: "this invitation belongs to a different email address" }, 403);
  }
  if (invite.status !== "pending") return c.json({ error: "invitation is no longer valid" }, 409);
  if (Date.parse(invite.expires_at) < Date.now()) {
    await run(c.env.DB, "UPDATE staff_invitations SET status = 'expired' WHERE id = ?", [invite.id]);
    return c.json({ error: "invitation has expired" }, 410);
  }
  const tenant = await first<any>(c.env.DB, "SELECT id, slug, name FROM tenants WHERE id = ?", [invite.tenant_id]);
  if (!tenant) return c.json({ error: "school not found" }, 404);

  const roleCode = invite.role_code || "staff";
  // The sender must still be allowed to give this role: they may have left, or
  // the invitation may be older than this rule.
  // Roles already on the linked staff record come with it, so they count too.
  const assigned = invite.staff_id
    ? await all<any>(c.env.DB, "SELECT DISTINCT role_code FROM staff_role_assignments WHERE tenant_id = ? AND staff_id = ? AND status = 'active'", [invite.tenant_id, invite.staff_id])
    : [];
  let allowed = true;
  for (const code of new Set([roleCode, ...assigned.map((a) => a.role_code as string)])) {
    allowed = allowed && (await userCanGrantRole(c.env.DB, invite.tenant_id, invite.invited_by, code));
  }
  if (!allowed) {
    return c.json({ error: "this invitation can no longer be used; ask the school for a new one", code: "invitation_not_valid" }, 409);
  }
  const blocked = await first(
    c.env.DB,
    "SELECT id FROM memberships WHERE tenant_id = ? AND user_id = ? AND status IN ('suspended','revoked')",
    [invite.tenant_id, user.id],
  );
  if (blocked) {
    return c.json({ error: "your access to this school was ended; please contact the school", code: "membership_suspended" }, 403);
  }

  // Single use: only the request that changes the status may continue.
  const acceptedAt = new Date().toISOString();
  const claimed = await run(
    c.env.DB,
    "UPDATE staff_invitations SET status = 'accepted', accepted_at = ? WHERE id = ? AND status = 'pending' AND expires_at > ?",
    [acceptedAt, invite.id, acceptedAt],
  );
  if (!claimed.meta?.changes) return c.json({ error: "invitation is no longer valid" }, 409);

  if (parsed.data.fullName) {
    await run(c.env.DB, "UPDATE platform_users SET full_name = ? WHERE id = ? AND (full_name = '' OR full_name IS NULL)", [
      parsed.data.fullName,
      user.id,
    ]);
  }

  const joined = await joinSchool({
    env: c.env,
    tenantId: invite.tenant_id,
    userId: user.id,
    actorUserId: user.id,
    role: await roleMembershipRole(c.env.DB, invite.tenant_id, roleCode),
    reason: "invitation accepted",
  });
  if (!joined.ok) return c.json({ error: "your access to this school was ended; please contact the school", code: joined.code }, 403);
  const membershipRole = joined.role;
  if (invite.staff_id) {
    // Never takes over a staff record that already belongs to somebody else.
    await run(
      c.env.DB,
      `UPDATE staff SET user_id = ?, status = 'active', onboarding_status = 'active'
        WHERE tenant_id = ? AND id = ? AND (user_id IS NULL OR user_id = ?)`,
      [user.id, invite.tenant_id, invite.staff_id, user.id],
    );
  }
  await recordLegalAcceptance(c.env.DB, {
    userId: user.id,
    tenantId: invite.tenant_id,
    documents: legal.accepted,
    method: "staff_onboarding",
    consentReference: invite.id,
    sessionId: c.get("sessionId") || null,
    metadata: { invitation: invite.id },
  });
  await audit(c.env, {
    tenantId: invite.tenant_id,
    actorUserId: user.id,
    action: "staff.invitation_accepted",
    targetType: "staff_invitation",
    targetId: invite.id,
    metadata: { method: "email_otp", role: invite.role_code || null },
  });
  await recordAuthEvent(c.env.DB, {
    event: "invitation_accepted",
    userId: user.id,
    emailHash: await hashIdentifier(otpSecret(c.env), "email", user.email),
  });

  // Rotate the session so the JWT carries the newly granted tenant.
  const previousSid = c.get("sessionId");
  if (previousSid) await revokeSession(c.env, previousSid);
  const session = await createSession(
    c.env,
    { id: user.id, email: user.email, fullName: user.fullName, isPlatformAdmin: user.isPlatformAdmin },
    { tenantSlug: tenant.slug, request: c.req.raw, mfa: c.get("mfaMethod") },
  );

  c.header("Cache-Control", "no-store");
  return c.json({
    token: session.token,
    expiresAt: session.expiresAt,
    user: { id: user.id, email: user.email, name: user.fullName },
    tenant,
    role: membershipRole,
  });
});

/**
 * Finishes a parent's own account: their name and their acceptance of the legal
 * documents. It gives access to nothing. A school decides about each child.
 */
app.post("/account/register", async (c) => {
  const user = c.get("user")!;
  const body = await c.req.json().catch(() => null);
  const parsed = z
    .object({ fullName: z.string().trim().min(2).max(120), humanToken: z.string().max(2048).optional(), website: z.string().max(300).optional() })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: "please enter your full name" }, 400);
  const legal = validateLegalAcceptance(body, USER_REQUIRED_DOCS);
  if (!legal.ok) return c.json({ error: legal.error, code: "LEGAL_ACCEPTANCE_REQUIRED", missing: legal.missing }, 400);
  if (!(await emailIsConfirmed(c.env.DB, user.id))) {
    return c.json({ error: "Please confirm your email address first: sign in with an email code.", code: "email_not_confirmed" }, 403);
  }
  const bot = await refuseBots(c, parsed.data.humanToken); if (bot) return bot;
  // Generous, because a school may help many parents from one connection.
  const ipHash = await hashIdentifier(otpSecret(c.env), "ip", clientIp(c.req.raw));
  const fromHere = await rateLimit(c.env.DB, `signup:account:ip:${ipHash}`, 150, 24 * 60 * 60 * 1000);
  if (!fromHere.allowed) return retryAfter(c, fromHere.retryAfterSeconds, "too many attempts");

  await run(c.env.DB, "UPDATE platform_users SET full_name = ? WHERE id = ?", [parsed.data.fullName, user.id]);
  if ((await pendingLegalDocs(c.env.DB, user.id, null)).length) {
    await recordLegalAcceptance(c.env.DB, {
      userId: user.id, tenantId: null, documents: legal.accepted, method: "account_registration", sessionId: c.get("sessionId") || null,
    });
    await audit(c.env, { actorUserId: user.id, action: "account.registered", targetType: "platform_user", targetId: user.id });
  }
  if (fromHere.count > 40) await flagSignup(c.env.DB, user.id, null, "many_from_one_address", `${fromHere.count} accounts in one day`);
  if (isThrowaway(user.email)) await flagSignup(c.env.DB, user.id, null, "throwaway_email");
  if (parsed.data.website) await flagSignup(c.env.DB, user.id, null, "hidden_field_filled");
  return c.json({ user: { id: user.id, email: user.email, name: parsed.data.fullName } }, 201);
});

/**
 * Creates a school for the already verified account. Verification alone never
 * creates a tenant or role; this explicit step does, matching the existing
 * self-service registration semantics.
 */
app.post("/school/register", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);

  const registerBody = await c.req.json().catch(() => null);
  const parsed = z
    .object({
      schoolName: z.string().min(2).max(120),
      adminName: z.string().min(2).max(120).optional(),
      // Catalogue role of the founding member. Only leadership roles may create
      // a school; every other role joins an existing school by invitation.
      roleCode: z.string().min(2).max(64).optional(),
      // Set after the person saw the warning about a similar school.
      notDuplicate: z.boolean().optional(),
      humanToken: z.string().max(2048).optional(),
      // Hidden in the form. People leave it empty; simple bots fill it in.
      website: z.string().max(300).optional(),
    })
    .safeParse(registerBody);
  if (!parsed.success) return c.json({ error: "invalid input", details: parsed.error.flatten() }, 400);
  const { schoolName, roleCode = "proprietor" } = parsed.data;
  const legal = validateLegalAcceptance(registerBody, INSTITUTION_REQUIRED_DOCS);
  if (!legal.ok) {
    return c.json({ error: legal.error, code: "LEGAL_ACCEPTANCE_REQUIRED", missing: legal.missing }, 400);
  }

  const roleRow = await first<any>(
    c.env.DB,
    "SELECT code, name, membership_role, category_code FROM role_catalog WHERE code = ?",
    [roleCode],
  );
  if (!roleRow) return c.json({ error: "unknown role" }, 400);
  if (roleRow.membership_role !== "owner" && roleRow.membership_role !== "admin") {
    return c.json(
      {
        error: "this role joins an existing school through an invitation",
        code: "invitation_required",
      },
      403,
    );
  }

  const owns = await first<any>(
    c.env.DB,
    "SELECT m.id FROM memberships m WHERE m.user_id = ? AND m.role IN ('owner','admin') AND m.status = 'active' LIMIT 1",
    [user.id],
  );
  if (owns) return c.json({ error: "this account already administers a school" }, 409);

  if (isReserved(normalizeSlug(schoolName))) return c.json({ error: "school name reserved" }, 400);
  if (!(await emailIsConfirmed(c.env.DB, user.id))) {
    return c.json({ error: "Please confirm your email address first: sign in with an email code.", code: "email_not_confirmed" }, 403);
  }
  const tries = await rateLimit(c.env.DB, `signup:school:user:${user.id}`, 20, 60 * 60 * 1000);
  if (!tries.allowed) return retryAfter(c, tries.retryAfterSeconds, "too many attempts");

  // A warning, not a refusal: many schools share a name.
  const similar = await similarSchools(c.env.DB, schoolName);
  if (similar.length && !parsed.data.notDuplicate) {
    return c.json({
      error: "A school with a very similar name is already registered.",
      code: "similar_school",
      // Schools that are not public are not named.
      schools: similar.filter((s) => s.isPublic).map(({ name, slug }) => ({ name, slug })),
    }, 409);
  }
  const bot = await refuseBots(c, parsed.data.humanToken); if (bot) return bot;
  const ipHash = await hashIdentifier(otpSecret(c.env), "ip", clientIp(c.req.raw));
  const fromHere = await rateLimit(c.env.DB, `signup:school:ip:${ipHash}`, 20, 24 * 60 * 60 * 1000);
  if (!fromHere.allowed) return retryAfter(c, fromHere.retryAfterSeconds, "too many attempts");

  const school = await createSchool(c.env, user, {
    name: schoolName,
    role: { code: roleCode, membershipRole: roleRow.membership_role, category: roleRow.category_code },
  });
  if (!school) return c.json({ error: "this account already administers a school" }, 409);
  const { tenantId, slug } = school;

  if (similar.length) await flagSignup(c.env.DB, user.id, tenantId, "similar_school", similar.map((s) => s.slug).join(", "));
  if (fromHere.count > 3) await flagSignup(c.env.DB, user.id, tenantId, "many_from_one_address", `${fromHere.count} schools in one day`);
  if (isThrowaway(user.email)) await flagSignup(c.env.DB, user.id, tenantId, "throwaway_email");
  if (parsed.data.website) await flagSignup(c.env.DB, user.id, tenantId, "hidden_field_filled");

  // Provision the school's departmental identities under the central domain.
  // Provisioning is idempotent, so a retry from Communications is always safe.
  try {
    await provisionSchoolEmail(c.env, { tenantId, planId: "plan_starter" });
  } catch (error: any) {
    console.error("school email provisioning failed", { code: error?.code || "unknown" });
  }

  await recordLegalAcceptance(c.env.DB, {
    userId: user.id,
    tenantId,
    documents: legal.accepted,
    method: "institution_registration",
    consentReference: tenantId,
    sessionId: c.get("sessionId") || null,
    metadata: { role: roleCode },
  });

  await audit(c.env, {
    tenantId,
    actorUserId: user.id,
    action: "school.registered",
    targetType: "tenant",
    targetId: tenantId,
    metadata: { method: "email_otp", role: roleCode },
  });

  const previousSid = c.get("sessionId");
  if (previousSid) await revokeSession(c.env, previousSid);
  const session = await createSession(
    c.env,
    { id: user.id, email: user.email, fullName: user.fullName, isPlatformAdmin: user.isPlatformAdmin },
    { tenantSlug: slug, request: c.req.raw, mfa: c.get("mfaMethod") },
  );

  c.header("Cache-Control", "no-store");
  return c.json(
    {
      tenant: { id: tenantId, slug, name: schoolName },
      user: { id: user.id, email: user.email, name: user.fullName },
      role: {
        code: roleCode,
        membershipRole: roleRow.membership_role,
        name: roleRow.name || roleCode,
      },
      token: session.token,
      expiresAt: session.expiresAt,
      url: `${appUrl(c.env)}/schools/${slug}`,
    },
    201,
  );
});

/**
 * Retired. It created an account and a session from the link alone, so anybody
 * holding the link could act as the invited person. The invited person now
 * proves the address with an email code and uses /invitation/accept.
 */
app.post("/accept-invitation", (c) =>
  c.json({ error: "Sign in with a code sent to your email to accept this invitation.", code: "email_code_required" }, 410),
);

app.get("/me", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const tenant = c.get("tenant");
  const membership = c.get("membership");
  return c.json({ user, tenant, membership });
});

export default app;
