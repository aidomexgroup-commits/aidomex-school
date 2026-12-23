import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { audit } from "../lib/audit";
import { run } from "../lib/db";
import {
  checkSecondStep, confirmAuthenticator, personNeedsTwoStep, recoveryCodesLeft, refuseSecondStep, removeTwoStep, replaceRecoveryCodes, setupDeadline, tellAboutTwoStep,
} from "../lib/mfa";
import { rateLimit, recordAuthEvent } from "../lib/otp";
import { base32Encode } from "../lib/totp";

/** The person's own two-step sign-in. Every change of a working second step needs a code. */
const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();
app.use("*", async (c, next) => { await next(); c.header("Cache-Control", "private, no-store"); });
const given = async (c: any): Promise<any> => (await c.req.json().catch(() => null)) || {};

app.get("/status", async (c) => {
  const user = c.get("user")!;
  const [required, setupBy, left] = await Promise.all([
    personNeedsTwoStep(c.env.DB, user.id), setupDeadline(c.env.DB, user, c.get("access")), user.twoStep ? recoveryCodesLeft(c.env.DB, user.id) : 0,
  ]);
  return c.json({ enabled: user.twoStep, required, setupBy, recoveryCodesLeft: left });
});

/** Makes a key for a new authenticator app. Nothing changes until its first code is confirmed. */
app.post("/enroll", async (c) => {
  const user = c.get("user")!;
  if (user.twoStep) {
    const body = await given(c);
    // A borrowed session must not be able to replace a working second factor.
    if (!body.code && !body.recoveryCode) return c.json({ error: "Two-step sign-in is already on. Enter a code to change the app.", code: "mfa_already_enabled" }, 409);
    const checked = await checkSecondStep(c.env, user.id, body);
    if (!checked.ok) return refuseSecondStep(c, checked);
  }
  const secret = base32Encode(crypto.getRandomValues(new Uint8Array(20)));
  await run(c.env.DB, "UPDATE platform_users SET mfa_pending_secret = ? WHERE id = ?", [secret, user.id]);
  await recordAuthEvent(c.env.DB, { event: "mfa_setup_started", userId: user.id });
  const issuer = encodeURIComponent("BIG SCHOOLS");
  return c.json({ secret, otpauth: `otpauth://totp/${issuer}:${encodeURIComponent(user.email)}?secret=${secret}&issuer=${issuer}&digits=6&period=30` });
});

/** Confirms the new app. The answer holds the recovery codes, shown this one time. */
app.post("/verify", async (c) => {
  const user = c.get("user")!;
  const limit = await rateLimit(c.env.DB, `mfa:setup:${user.id}`, 10, 10 * 60 * 1000);
  if (!limit.allowed) {
    c.header("Retry-After", String(limit.retryAfterSeconds));
    return c.json({ error: "too many attempts", retryAfter: limit.retryAfterSeconds }, 429);
  }
  const recoveryCodes = await confirmAuthenticator(c.env, user.id, c.get("sessionId"), (await given(c)).code);
  if (!recoveryCodes) return c.json({ error: "That code is not valid. Check the key in the app, wait for the next code and try again.", code: "wrong_code" }, 400);
  return c.json({ ok: true, recoveryCodes });
});

app.post("/recovery-codes", async (c) => {
  const user = c.get("user")!;
  if (!user.twoStep) return c.json({ error: "Set up two-step sign-in first.", code: "not_enabled" }, 409);
  const checked = await checkSecondStep(c.env, user.id, await given(c));
  if (!checked.ok) return refuseSecondStep(c, checked);
  const recoveryCodes = await replaceRecoveryCodes(c.env, user.id);
  await recordAuthEvent(c.env.DB, { event: "mfa_recovery_codes_created", userId: user.id });
  await audit(c.env, { actorUserId: user.id, action: "mfa.recovery_codes_created", targetType: "platform_user", targetId: user.id });
  await tellAboutTwoStep(c.env, user.id, "recovery_codes_new");
  return c.json({ recoveryCodes });
});

app.post("/disable", async (c) => {
  const user = c.get("user")!;
  if (!user.twoStep) return c.json({ error: "Two-step sign-in is off already.", code: "not_enabled" }, 409);
  if (await personNeedsTwoStep(c.env.DB, user.id)) return c.json({ error: "Your role needs two-step sign-in, so it cannot be turned off.", code: "two_step_required" }, 409);
  const checked = await checkSecondStep(c.env, user.id, await given(c));
  if (!checked.ok) return refuseSecondStep(c, checked);
  await removeTwoStep(c.env, { userId: user.id, actorUserId: user.id, action: "mfa.disabled", keepSession: c.get("sessionId") });
  return c.json({ ok: true });
});

export default app;
