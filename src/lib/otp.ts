// Passwordless authentication primitives: cryptographically secure one-time
// codes, keyed hashing for storage, and fixed-window rate limiting.
//
// Nothing in this module logs a code. Codes are only ever returned to the email
// builder that delivers them.

export const OTP_LENGTH = 6;
export const OTP_TTL_MS = 10 * 60 * 1000; // ten minutes
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // one minute between sends
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_REQUESTS_PER_HOUR = 5;
export const OTP_REQUEST_IP_PER_HOUR = 60;
export const OTP_VERIFY_PER_10_MIN = 20;

export const OTP_PURPOSE = {
  login: "login",
  invitation: "invitation",
} as const;
export type OtpPurpose = (typeof OTP_PURPOSE)[keyof typeof OTP_PURPOSE];

/**
 * Uniformly random six-digit code. Rejection sampling avoids the modulo bias
 * that `% 10` on a raw byte would introduce.
 */
export function generateOtp(): string {
  const digits: string[] = [];
  const buffer = new Uint8Array(8);
  while (digits.length < OTP_LENGTH) {
    crypto.getRandomValues(buffer);
    for (const byte of buffer) {
      if (byte >= 250) continue; // 250 = 25 * 10, so the rejection window is uniform
      digits.push(String(byte % 10));
      if (digits.length === OTP_LENGTH) break;
    }
  }
  return digits.join("");
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isOtpFormat(value: unknown): value is string {
  return typeof value === "string" && /^\d{6}$/.test(value);
}

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmacHex(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data));
  return toHex(signature);
}

/**
 * Keyed hash of a code. A stolen database cannot be brute-forced offline without
 * the server secret, unlike an unsalted digest of six digits.
 */
export async function hashOtp(secret: string, challengeId: string, code: string): Promise<string> {
  if (!secret) throw new Error("a server secret is required to hash one-time codes");
  return hmacHex(secret, `otp:${challengeId}:${code}`);
}

/** Opaque key for rate limits and audit rows, so raw emails/IPs are not stored. */
export async function hashIdentifier(secret: string, kind: string, value: string): Promise<string> {
  return hmacHex(secret, `${kind}:${value.trim().toLowerCase()}`);
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Best-effort client IP; Cloudflare sets CF-Connecting-IP for every request. */
export function clientIp(request: Request): string {
  return (
    request.headers.get("cf-connecting-ip") ||
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

export type RateLimitResult = { allowed: boolean; retryAfterSeconds: number; count: number };

/**
 * Fixed-window limiter. The upsert is a single statement so concurrent requests
 * cannot both observe a stale count.
 */
export async function rateLimit(
  db: D1Database,
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateLimitResult> {
  const now = Date.now();
  const cutoff = now - windowMs;
  const result = await db
    .prepare(
      `INSERT INTO auth_rate_limits (key, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN auth_rate_limits.window_start < ? THEN 1 ELSE auth_rate_limits.count + 1 END,
         window_start = CASE WHEN auth_rate_limits.window_start < ? THEN ? ELSE auth_rate_limits.window_start END
       RETURNING count, window_start`,
    )
    .bind(key, now, cutoff, cutoff, now)
    .all<{ count: number; window_start: number }>();
  const row = result.results?.[0];
  const count = row?.count ?? 1;
  const windowStart = row?.window_start ?? now;
  const retryAfterSeconds = Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000));
  return { allowed: count <= limit, retryAfterSeconds, count };
}

export async function recordAuthEvent(
  db: D1Database,
  event: {
    event: string;
    userId?: string | null;
    emailHash?: string | null;
    ipHash?: string | null;
  },
): Promise<void> {
  try {
    await db
      .prepare("INSERT INTO auth_events (id, user_id, email_hash, event, ip_hash) VALUES (?,?,?,?,?)")
      .bind(
        `aue_${crypto.randomUUID()}`,
        event.userId || null,
        event.emailHash || null,
        event.event,
        event.ipHash || null,
      )
      .run();
  } catch {
    // Authentication must not fail because an audit row could not be written.
  }
}
