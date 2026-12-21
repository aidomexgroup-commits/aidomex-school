import type { Env, TenantContext } from "../types";
import { first, run, newId, now } from "./db";
import { audit } from "./audit";
import {
  PLATFORM, PLANS, ANNUAL_PREPAY_DISCOUNT_PERCENT, canonicalPlanId, modulesForPlan,
  offlineModulesForPlan, planById, quoteSubscription, DEFAULT_OFFLINE_POLICY,
} from "../../shared/domain.js";

export type SignedSnapshot = {
  payload: string;
  signature: string;
  keyId: string;
  algorithm: string;
  publicKey: string;
};

function toBase64(bytes: ArrayBuffer): string {
  const arr = new Uint8Array(bytes);
  let bin = "";
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin);
}

function toPem(label: string, der: ArrayBuffer): string {
  const b64 = toBase64(der).replace(/(.{64})/g, "$1\n");
  return `-----BEGIN ${label}-----\n${b64}\n-----END ${label}-----`;
}

function fromPem(pem: string): ArrayBuffer {
  const b64 = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

async function getSigningKeys(env: Env): Promise<{ keyId: string; publicKey: string; privateKey: CryptoKey }> {
  const existing = await first<any>(env.DB, "SELECT * FROM platform_keys ORDER BY created_at ASC LIMIT 1");
  if (existing) {
    const privateKey = await crypto.subtle.importKey(
      "pkcs8", fromPem(existing.private_key), { name: "RSA-PSS", hash: "SHA-256" }, false, ["sign"],
    );
    return { keyId: existing.id, publicKey: existing.public_key, privateKey };
  }
  const pair = await crypto.subtle.generateKey(
    { name: "RSA-PSS", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  ) as CryptoKeyPair;
  const spki = (await crypto.subtle.exportKey("spki", pair.publicKey)) as ArrayBuffer;
  const pkcs8 = (await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer;
  const keyId = newId("entkey");
  const publicKey = toPem("PUBLIC KEY", spki);
  const privateKeyPem = toPem("PRIVATE KEY", pkcs8);
  await run(env.DB, "INSERT INTO platform_keys (id, public_key, private_key) VALUES (?,?,?)", [keyId, publicKey, privateKeyPem]);
  return { keyId, publicKey, privateKey: pair.privateKey };
}

export async function signedSnapshot(env: Env, tenant: TenantContext | { tenantId: string; slug: string; name: string }): Promise<SignedSnapshot> {
  const snapshot = await buildSnapshot(env, tenant.tenantId);
  const keys = await getSigningKeys(env);
  const payload = btoa(unescape(encodeURIComponent(JSON.stringify(snapshot)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const sig = await crypto.subtle.sign({ name: "RSA-PSS", saltLength: 32 }, keys.privateKey, new TextEncoder().encode(payload));
  return {
    payload,
    signature: toBase64(sig),
    keyId: keys.keyId,
    algorithm: "RSA-PSS-SHA256",
    publicKey: keys.publicKey,
  };
}

async function getSubscriptionRow(env: Env, tenantId: string): Promise<any> {
  let sub = await first<any>(env.DB, "SELECT * FROM subscriptions WHERE tenant_id = ?", [tenantId]);
  if (sub) return sub;
  const id = newId("sub");
  const ts = now();
  await run(
    env.DB,
    "INSERT INTO subscriptions (id, tenant_id, plan_id, status, started_at, expires_at, version, updated_at) VALUES (?,?,?,?,?,?,?,?)",
    [id, tenantId, "plan_basic", "active", ts, new Date(Date.now() + 120 * 86400000).toISOString(), 1, ts],
  );
  sub = await first<any>(env.DB, "SELECT * FROM subscriptions WHERE tenant_id = ?", [tenantId]);
  return sub;
}

export async function buildSnapshot(env: Env, tenantId: string) {
  const sub = await getSubscriptionRow(env, tenantId);
  const planId = canonicalPlanId(sub.plan_id) || "basic";
  const plan = planById(planId) || PLANS.basic;
  const countRow = await first<any>(env.DB, "SELECT COUNT(*) AS c FROM students WHERE tenant_id = ? AND status = 'active'", [tenantId]);
  const studentCount = countRow?.c || 0;
  const startedAt = sub.started_at || now();
  const effectiveAt = new Date(startedAt).toISOString();
  const expiresAt = sub.expires_at
    ? new Date(sub.expires_at).toISOString()
    : new Date(new Date(effectiveAt).getTime() + (sub.billing === "annual" ? 365 : 120) * 86400000).toISOString();
  const status = sub.status === "trial" ? "active" : sub.status;
  return {
    version: sub.version || 1,
    tenantId,
    subscriptionId: sub.id,
    plan: plan.id,
    planName: plan.name,
    modules: modulesForPlan(plan.id),
    offlineModules: offlineModulesForPlan(plan.id),
    status,
    effectiveAt,
    expiresAt,
    billing: sub.billing || "termly",
    pricePerStudentTerm: sub.price_per_student_term ?? plan.pricePerStudentTerm,
    annualPricePerStudent: plan.annualPricePerStudent,
    annualPrepayDiscountPercent: ANNUAL_PREPAY_DISCOUNT_PERCENT,
    currency: plan.currency,
    studentCount,
    offlinePolicy: { ...DEFAULT_OFFLINE_POLICY },
    issuedAt: now(),
    authority: `${PLATFORM.name} (${PLATFORM.owner})`,
  };
}

/**
 * Changes the subscription on the authoritative online server. Offline devices
 * can receive this change through a new signed snapshot but can never submit it.
 */
export async function updateSubscription(
  env: Env,
  tenant: TenantContext,
  input: { plan?: string; billing?: string; terms?: number; discountPercent?: number },
  actorId: string,
) {
  const planId = canonicalPlanId(String(input.plan || ""));
  const plan = planById(planId);
  if (!plan) return { error: "Unknown subscription plan. Use basic, standard or advanced.", status: 400 };
  const billing = input.billing === "annual" ? "annual" : "termly";
  const terms = Math.min(6, Math.max(1, Math.floor(Number(input.terms) || 1)));
  const sub = await getSubscriptionRow(env, tenant.tenantId);
  const countRow = await first<any>(env.DB, "SELECT COUNT(*) AS c FROM students WHERE tenant_id = ? AND status = 'active'", [tenant.tenantId]);
  const studentCount = countRow?.c || 0;
  const quote = quoteSubscription(planId, studentCount, { billing, discountPercent: input.discountPercent });
  if (!quote) return { error: "Unknown subscription plan.", status: 400 };

  const startedAt = now();
  const days = billing === "annual" ? 365 : terms * 120;
  const expiresAt = new Date(Date.now() + days * 86400000).toISOString();
  await run(
    env.DB,
    `UPDATE subscriptions SET plan_id = ?, status = 'active', billing = ?, price_per_student_term = ?, started_at = ?, expires_at = ?,
       version = COALESCE(version, 1) + 1, updated_at = ? WHERE tenant_id = ?`,
    [`plan_${planId}`, billing, plan.pricePerStudentTerm, startedAt, expiresAt, startedAt, tenant.tenantId],
  );
  await audit(env, {
    tenantId: tenant.tenantId,
    actorUserId: actorId,
    action: "subscription.updated",
    targetType: "subscription",
    targetId: sub.id,
    metadata: { plan: planId, billing, studentCount, quote },
  });
  const snapshot = await signedSnapshot(env, tenant);
  return { subscription: { id: sub.id, plan: planId, planName: plan.name, billing, status: "active", studentCount, startedAt, expiresAt, quote }, snapshot };
}
