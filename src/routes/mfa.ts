import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { first, run } from "../lib/db";
import { requireAuth } from "../middleware/auth";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

function base32Encode(buf: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0, output = "";
  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(s: string): Uint8Array {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0, idx = 0;
  const out = new Uint8Array(Math.floor((s.length * 5) / 8));
  for (let i = 0; i < s.length; i++) {
    const c = s.charAt(i).toUpperCase();
    const v = alphabet.indexOf(c);
    if (v === -1) continue;
    value = (value << 5) | v;
    bits += 5;
    if (bits >= 8) {
      out[idx++] = (value >>> (bits - 8)) & 255;
      bits -= 8;
    }
  }
  return out;
}

async function totp(secret: string, time: number): Promise<string> {
  const key = base32Decode(secret);
  const counter = Math.floor(time / 30);
  const buf = new ArrayBuffer(8);
  const view = new DataView(buf);
  view.setUint32(4, counter, false);
  view.setUint32(0, Math.floor(counter / 0x100000000), false);
  const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, buf);
  const bytes = new Uint8Array(sig);
  const offset = bytes[bytes.length - 1] & 0x0f;
  const code = ((bytes[offset] & 0x7f) << 24) | ((bytes[offset + 1] & 0xff) << 16) | ((bytes[offset + 2] & 0xff) << 8) | (bytes[offset + 3] & 0xff);
  return (code % 1000000).toString().padStart(6, "0");
}

app.post("/enroll", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const secret = base32Encode(crypto.getRandomValues(new Uint8Array(20)));
  await run(c.env.DB, "UPDATE platform_users SET mfa_secret=?, mfa_enabled=0 WHERE id=?", [secret, user.id]);
  const issuer = "BIG SCHOOLS";
  const otpauth = `otpauth://totp/${issuer}:${user.email}?secret=${secret}&issuer=${issuer}&digits=6&period=30`;
  return c.json({ secret, otpauth });
});

app.post("/verify", async (c) => {
  const user = c.get("user");
  if (!user) return c.json({ error: "unauthorized" }, 401);
  const body = await c.req.json().catch(() => null);
  const code = body?.code;
  const row = await first<any>(c.env.DB, "SELECT mfa_secret FROM platform_users WHERE id=?", [user.id]);
  if (!row?.mfa_secret) return c.json({ error: "not enrolled" }, 400);
  const now = Math.floor(Date.now() / 1000);
  const expected = await totp(row.mfa_secret, now);
  if (expected !== code) return c.json({ error: "invalid code" }, 401);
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