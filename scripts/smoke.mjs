// Production smoke test for BIG SCHOOLS.
// Usage: node scripts/smoke.mjs [baseUrl]
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

const BASE = process.argv[2] || "https://bigschools-production.aidomex.workers.dev";
const WEBHOOK_SECRET =
  process.env.PAYMENT_WEBHOOK_SECRET || (() => {
    try { return readFileSync(".secrets/payment-webhook.txt", "utf8").trim(); } catch { return ""; }
  })();

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
}

async function call(path, { method = "GET", token, tenant, body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (tenant) headers["X-Tenant-Slug"] = tenant;
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: res.status, json };
}

async function registerSchool(label) {
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const r = await call("/api/auth/register-school", {
    method: "POST",
    body: {
      schoolName: `Smoke ${label} ${stamp}`,
      adminName: "Smoke Admin",
      email: `smoke-${label}-${stamp}@example.test`,
      password: "SmokeTest123!",
    },
  });
  return { ...r, email: `smoke-${label}-${stamp}@example.test` };
}

const run = async () => {
  const health = await call("/api/health");
  record("health endpoint", health.status === 200 && health.json?.ok === true, `env=${health.json?.env}`);

  const frontend = await fetch(BASE + "/");
  const html = await frontend.text();
  record("frontend serves SPA", frontend.status === 200 && html.includes("<div id=\"root\""));

  const a = await registerSchool("a");
  record("school A registration", a.status === 201 && !!a.json?.token, `slug=${a.json?.tenant?.slug}`);
  const schoolA = a.json?.tenant?.slug;
  const tokenA = a.json?.token;

  const b = await registerSchool("b");
  record("school B registration", b.status === 201 && !!b.json?.token, `slug=${b.json?.tenant?.slug}`);
  const schoolB = b.json?.tenant?.slug;
  const tokenB = b.json?.token;

  const login = await call("/api/auth/login", {
    method: "POST",
    body: { email: a.email, password: "SmokeTest123!" },
  });
  record("login", login.status === 200 && !!login.json?.token, `tenant=${login.json?.tenantSlug}`);

  const noAuth = await call("/api/students", { tenant: schoolA });
  record("unauthenticated students blocked", noAuth.status === 401, `status=${noAuth.status}`);

  const created = await call("/api/students", {
    method: "POST",
    token: tokenA,
    tenant: schoolA,
    body: { firstName: "Test", lastName: "Pupil", admissionNo: "SMK-001" },
  });
  record("student creation in A", created.status === 201 && !!created.json?.id, `id=${created.json?.id}`);

  const listA = await call("/api/students", { token: tokenA, tenant: schoolA });
  record("student visible in A", listA.status === 200 && listA.json?.students?.length === 1);

  const crossTenant = await call("/api/students", { token: tokenB, tenant: schoolA });
  record(
    "cross-tenant read blocked",
    (crossTenant.status === 403 || (crossTenant.status === 200 && crossTenant.json?.students?.length === 0)),
    `status=${crossTenant.status} rows=${crossTenant.json?.students?.length}`
  );

  const listB = await call("/api/students", { token: tokenB, tenant: schoolB });
  record("B sees only its own data", listB.status === 200 && listB.json?.students?.length === 0);

  const sched = await call("/api/fees/schedules", {
    method: "POST",
    token: tokenA,
    tenant: schoolA,
    body: { name: "Term 1 Tuition", amount: 250000, currency: "UGX" },
  });
  record("fee schedule creation", sched.status === 201 && !!sched.json?.id);

  const schedules = await call("/api/fees/schedules", { token: tokenA, tenant: schoolA });
  record("fee schedule persisted", schedules.status === 200 && schedules.json?.schedules?.length === 1);

  const badToken = await call("/api/students", { token: "not-a-jwt", tenant: schoolA });
  record("invalid token rejected", badToken.status === 401);

  // --- Finance: invoice, partial payment, duplicate-webhook idempotency ---
  const studentId = created.json?.id;
  const invoice = await call("/api/fees/invoices", {
    method: "POST", token: tokenA, tenant: schoolA,
    body: { studentId, amount: 100000, currency: "UGX" },
  });
  record("invoice creation", invoice.status === 201 && !!invoice.json?.id);
  const invoiceId = invoice.json?.id;

  const sendWebhook = async (eventId, intentId, amount) => {
    const body = JSON.stringify({ tenantSlug: schoolA, eventId, intentId, amount, currency: "UGX", status: "success" });
    const sig = createHmac("sha256", WEBHOOK_SECRET).update(body).digest("hex");
    const res = await fetch(`${BASE}/api/payments/webhook/mtn`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Webhook-Signature": sig },
      body,
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  };

  const unsigned = await fetch(`${BASE}/api/payments/webhook/mtn`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ tenantSlug: schoolA, eventId: "unsigned-1", amount: 1, status: "success" }),
  });
  record("unsigned webhook rejected", unsigned.status === 401, `status=${unsigned.status}`);

  const intent1 = await call("/api/payments/intents", {
    method: "POST", token: tokenA, tenant: schoolA,
    body: { invoiceId, amount: 40000, channel: "mtn_momo" },
  });
  record("payment intent creation", intent1.status === 201 && !!intent1.json?.id);

  const hook1 = await sendWebhook("evt-partial-1", intent1.json?.id, 40000);
  record("signed webhook accepted", hook1.status === 200);

  const afterPartial = await call(`/api/fees/invoices/${invoiceId}`, { token: tokenA, tenant: schoolA });
  record("partial payment recorded", afterPartial.json?.invoice?.status === "partially_paid", `status=${afterPartial.json?.invoice?.status}`);

  const dup = await sendWebhook("evt-partial-1", intent1.json?.id, 40000);
  const receipts = await call("/api/payments/receipts", { token: tokenA, tenant: schoolA });
  const matching = (receipts.json?.receipts || []).filter((r) => r.payment_intent_id === intent1.json?.id);
  record("duplicate webhook is idempotent", dup.json?.duplicate === true && matching.length === 1, `receipts=${matching.length}`);

  const intent2 = await call("/api/payments/intents", {
    method: "POST", token: tokenA, tenant: schoolA,
    body: { invoiceId, amount: 60000, channel: "mtn_momo" },
  });
  await sendWebhook("evt-final-1", intent2.json?.id, 60000);
  const settled = await call(`/api/fees/invoices/${invoiceId}`, { token: tokenA, tenant: schoolA });
  record("invoice settled after balance payment", settled.json?.invoice?.status === "paid", `status=${settled.json?.invoice?.status}`);

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length) process.exitCode = 1;
};

run().catch((e) => {
  console.error("SMOKE RUN ERROR", e);
  process.exitCode = 1;
});
