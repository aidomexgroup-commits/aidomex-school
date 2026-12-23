// Cash and two-step on the real database engine (workerd), where a batch is one transaction.
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { hashPassword } from "../../src/lib/auth";
import { totp } from "../../src/lib/totp";
import { registerSchool, type TestSession } from "./support";

const DB = (env as any).DB as D1Database;
async function call(s: TestSession | null, method: string, path: string, body?: unknown) {
  const res = await SELF.fetch(`http://localhost/api${path}`, {
    method, headers: { "Content-Type": "application/json", ...(s ? { Authorization: `Bearer ${s.token}`, "X-Tenant-Slug": s.slug } : {}) }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text.startsWith("{") ? JSON.parse(text) as any : null };
}
async function school() {
  const s = await registerSchool("cash");
  const { json: st } = await call(s, "POST", "/students", { firstName: "Real", lastName: "Child" });
  const { json: inv } = await call(s, "POST", "/fees/invoices", { studentId: st.id, amount: 1000 });
  return { s, studentId: st.id as string, invoiceId: inv.id as string };
}
const form = (invoiceId: string, amount: number) => ({ invoiceId, amount, receivedOn: "2026-12-01", key: crypto.randomUUID() });

describe("cash on D1", () => {
  it("records, repeats, numbers and reverses", async () => {
    const { s, invoiceId, studentId } = await school();
    const body = form(invoiceId, 400);
    const same = await Promise.all([1, 2, 3].map(() => call(s, "POST", "/payments/cash", body)));
    expect(same.map((r) => r.status).sort()).toEqual([200, 200, 201]);
    const many = await Promise.all([10, 20, 30, 40, 50].map((n) => call(s, "POST", "/payments/cash", form(invoiceId, n))));
    expect(many.map((r) => r.json.receiptNo).sort()).toEqual(["RCT-000002", "RCT-000003", "RCT-000004", "RCT-000005", "RCT-000006"]);
    const over = await Promise.all([1, 2].map(() => call(s, "POST", "/payments/cash", { ...form(invoiceId, 450), confirmDuplicate: true })));
    expect(over.map((r) => r.status).sort()).toEqual([201, 409]);
    const id = same.find((r) => r.status === 201)!.json.id;
    const rev = await Promise.all([1, 2].map(() => call(s, "POST", `/payments/cash/${id}/reverse`, { reason: "wrong learner" })));
    expect(rev.map((r) => r.status).sort()).toEqual([201, 409]);
    const { json } = await call(s, "GET", "/fees/invoices");
    expect(json.invoices[0]).toMatchObject({ paid: 600, balance: 400, status: "partially_paid" });
    for (const sql of ["UPDATE payment_intents SET amount = 1 WHERE id = ?", "DELETE FROM payment_intents WHERE id = ?", "DELETE FROM receipts WHERE payment_intent_id = ?"]) await expect(DB.prepare(sql).bind(id).run()).rejects.toThrow(/cannot be/);
    expect((await call(s, "DELETE", `/students/${studentId}`)).status).toBe(409);
  });

  it("writes nothing when one part of the batch fails", async () => {
    const { s, invoiceId } = await school();
    await DB.prepare("CREATE TRIGGER broken BEFORE INSERT ON audit_logs WHEN NEW.action = 'cash_payment.recorded' BEGIN SELECT RAISE(ABORT, 'broken'); END").run();
    try { expect((await call(s, "POST", "/payments/cash", form(invoiceId, 400))).status).toBe(500); }
    finally { await DB.prepare("DROP TRIGGER broken").run(); }
    const n = await DB.prepare("SELECT (SELECT COUNT(*) FROM payment_intents WHERE invoice_id = ?1) AS p, (SELECT COUNT(*) FROM ledger_entries WHERE invoice_id = ?1) AS l").bind(invoiceId).first();
    expect(n).toEqual({ p: 0, l: 0 });
    expect((await call(s, "POST", "/payments/cash", form(invoiceId, 400))).json.receiptNo).toBe("RCT-000001");
  });
});

it("two-step sign-in on D1: setup, codes, one use, reset", async () => {
  const s = await registerSchool("mfa");
  const user = await DB.prepare("SELECT id FROM platform_users WHERE email = ?").bind(s.email).first<any>();
  await DB.prepare("UPDATE platform_users SET mfa_secret = NULL, mfa_enabled = 0, email_verified_at = '2026-01-01', password_hash = ? WHERE id = ?").bind(await hashPassword("Pass12345!"), user.id).run();
  const now = () => Math.floor(Date.now() / 30000);
  expect((await call(s, "GET", "/students")).json.code).toBe("two_step_setup_required");
  const { json: made } = await call(s, "POST", "/mfa/enroll");
  const { json: done } = await call(s, "POST", "/mfa/verify", { code: await totp(made.secret, now()) });
  expect(done.recoveryCodes).toHaveLength(10);
  expect((await call(s, "GET", "/students")).status).toBe(200);
  const login = () => call(null, "POST", "/auth/login", { email: s.email, password: "Pass12345!" });
  const first = (await login()).json;
  expect(first).toMatchObject({ mfaRequired: true }); expect(first.token).toBeUndefined();
  const two = await Promise.all([1, 2].map(() => call(null, "POST", "/auth/mfa/verify", { challenge: first.challenge, recoveryCode: done.recoveryCodes[0] })));
  expect(two.map((r) => r.status).sort()).toEqual([200, 401]);
  expect((await call(null, "POST", "/auth/mfa/verify", { challenge: (await login()).json.challenge, recoveryCode: done.recoveryCodes[0] })).status).toBe(401);
});
