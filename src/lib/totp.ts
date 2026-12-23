import { first, run } from "./db";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_SECONDS = 30;

export function base32Encode(buf: Uint8Array): string {
  let bits = 0, value = 0, output = "";
  for (const byte of buf) {
    value = ((value << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) { output += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) output += ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(s: string): Uint8Array {
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of s.toUpperCase()) {
    const v = ALPHABET.indexOf(ch);
    if (v === -1) continue;
    value = ((value << 5) | v) & 0xffff;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}

export async function totp(secret: string, step: number): Promise<string> {
  const view = new DataView(new ArrayBuffer(8));
  view.setUint32(0, Math.floor(step / 0x100000000), false);
  view.setUint32(4, step >>> 0, false);
  const key = await crypto.subtle.importKey("raw", base32Decode(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, view.buffer));
  const offset = bytes[bytes.length - 1] & 0x0f;
  const code = ((bytes[offset] & 0x7f) << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
  return (code % 1000000).toString().padStart(6, "0");
}

/** The time window a code belongs to, or null. Neighbours count, for clocks that are slightly off. */
export async function matchTotpStep(secret: string, code: unknown): Promise<number | null> {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return null;
  const now = Math.floor(Date.now() / 1000 / STEP_SECONDS);
  for (const step of [now, now - 1, now + 1]) if ((await totp(secret, step)) === code) return step;
  return null;
}

/**
 * Checks a two-step code and uses it up. The neighbouring windows are accepted
 * for clocks that are slightly off; a code can never be used twice.
 */
export async function useTotp(db: D1Database, userId: string, code: unknown): Promise<boolean> {
  const row = await first<any>(db, "SELECT mfa_secret FROM platform_users WHERE id = ?", [userId]);
  if (!row?.mfa_secret) return false;
  const step = await matchTotpStep(row.mfa_secret, code);
  if (step === null) return false;
  const used = await run(
    db,
    "UPDATE platform_users SET mfa_last_step = ? WHERE id = ? AND mfa_secret = ? AND (mfa_last_step IS NULL OR mfa_last_step < ?)",
    [step, userId, row.mfa_secret, step],
  );
  return !!used.meta?.changes;
}
