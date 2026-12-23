import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { first, run } from "../lib/db";
import { rateLimit } from "../lib/otp";
import { base32Encode, useTotp } from "../lib/totp";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

app.post("/enroll", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  // A borrowed session must not be able to replace a working second factor.
  const current = await first<any>(c.env.DB, "SELECT mfa_enabled FROM platform_users WHERE id=?", [user.id]);
  if (current?.mfa_enabled) return c.json({ error: "MFA is already on for this account", code: "mfa_already_enabled" }, 409);
  const secret = base32Encode(crypto.getRandomValues(new Uint8Array(20)));
  await run(c.env.DB, "UPDATE platform_users SET mfa_secret=?, mfa_enabled=0, mfa_last_step=NULL WHERE id=?", [secret, user.id]);
  const issuer = "BIG SCHOOLS";
  const otpauth = `otpauth://totp/${issuer}:${user.email}?secret=${secret}&issuer=${issuer}&digits=6&period=30`;
  return c.json({ secret, otpauth });
});

app.post("/verify", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const body = await c.req.json().catch(() => null);
  const row = await first<any>(c.env.DB, "SELECT mfa_secret FROM platform_users WHERE id=?", [user.id]);
  if (!row?.mfa_secret) return c.json({ error: "not enrolled" }, 400);
  const limit = await rateLimit(c.env.DB, `mfa:verify:${user.id}`, 10, 10 * 60 * 1000);
  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSeconds));
    return c.json({ error: "too many attempts", retryAfter: limit.retryAfterSeconds }, 429);
  }
  if (!(await useTotp(c.env.DB, user.id, body?.code))) return c.json({ error: "invalid code" }, 401);
  await run(c.env.DB, "UPDATE platform_users SET mfa_enabled=1 WHERE id=?", [user.id]);
  return c.json({ ok: true });
});

app.get("/status", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const row = await first<any>(c.env.DB, "SELECT mfa_enabled FROM platform_users WHERE id=?", [user.id]);
  return c.json({ enabled: !!row?.mfa_enabled });
});

export default app;