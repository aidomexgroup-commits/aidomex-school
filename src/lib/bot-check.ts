import type { Context } from "hono";
import type { Env, AppVariables } from "../types";
import { clientIp } from "./otp";

type Ctx = Context<{ Bindings: Env; Variables: AppVariables }>;

/**
 * Cloudflare Turnstile. It works only when both keys are set, because the
 * browser cannot answer without the site key. Rate limits apply either way.
 *
 * Returns the refusal, or null when the visitor may go on. The browser shows
 * the check only after this refusal, so most people never see it.
 */
export async function refuseBots(c: Ctx, token: unknown): Promise<Response | null> {
  const { TURNSTILE_SECRET: secret, TURNSTILE_SITE_KEY: siteKey } = c.env;
  if (!secret || !siteKey) return null;
  if (typeof token === "string" && token && token.length <= 2048) {
    try {
      const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret, response: token, remoteip: clientIp(c.req.raw) }),
      });
      if (((await res.json()) as { success?: boolean }).success) return null;
    } catch { /* treated as not passed; the person can try again */ }
  }
  return c.json({ error: "Please confirm that you are not a robot.", code: "human_check_required", siteKey }, 403);
}

/**
 * Work that happens only for some addresses must not make the reply slower, or
 * the time would tell whether an account exists. It runs after the reply.
 */
export async function afterReply(c: Ctx, work: () => Promise<void>): Promise<void> {
  const job = work().catch((error) => console.error("work after the reply failed", { name: error?.name || "unknown" }));
  let ctx: { waitUntil(p: Promise<unknown>): void } | null = null;
  try { ctx = c.executionCtx; } catch { /* called without one, as in tests */ }
  if (ctx) ctx.waitUntil(job); else await job;
}
