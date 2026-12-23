// Cash: one payment, one number, and a mistake is reversed, never edited.
import { beforeEach, describe, expect, it } from "vitest";
import { addTeacher, count, createTestEnv, provisionSchool, workerFetch } from "./harness";

let env: any, db: any, A: any, B: any, bursar: any;
const q = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).run();
const one = (sql: string, ...p: any[]) => env.DB.prepare(sql).bind(...p).first();
async function call(who: any, method: string, path: string, body?: any) {
  const res = await workerFetch(env, `http://localhost/api${path}`, {
    method, headers: { "Content-Type": "application/json", Authorization: `Bearer ${who.token}`, "X-Tenant-Slug": who.slug || "alpha" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = text;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text };
}
const form = (more: object = {}) => ({ invoiceId: "inv1", amount: 200, receivedOn: "2026-12-01", payerName: "Pat Parent", key: crypto.randomUUID(), ...more });
const pay = (more: object = {}, who = bursar) => call(who, "POST", "/payments/cash", form(more));
const reverse = (id: string, reason = "wrong learner", who = bursar) => call(who, "POST", `/payments/cash/${id}/reverse`, { reason });
const invoice = async (id = "inv1") => (await call(bursar, "GET", "/fees/invoices")).json.invoices.find((i: any) => i.id === id);
const state = async () => { const i = await invoice(); return [i.paid, i.balance, i.status]; };
const numbers = () => db.prepare("SELECT receipt_no FROM receipts WHERE tenant_id=? ORDER BY rowid").all(A.tenantId).map((r: any) => r.receipt_no);
const written = () => ["payment_intents", "receipts", "ledger_entries", "receipt_counters"].map((t) => count(db, `SELECT COUNT(*) AS c FROM ${t}`));

beforeEach(async () => {
  const t = await createTestEnv();
  env = t.env; db = t.d1._raw;
  A = await provisionSchool(env, { name: "Alpha", slug: "alpha", email: "owner-a@test.local" });
  B = await provisionSchool(env, { name: "Beta", slug: "beta", email: "owner-b@test.local" });
  bursar = await addTeacher(env, A, "bur@test.local", "bursar");
  for (const [p, s] of [["", A], ["b", B]] as const) {
    await q("INSERT INTO students (id,tenant_id,first_name,last_name,admission_no) VALUES (?,?,'Real','Child','N-001')", `${p}kid1`, s.tenantId);
    await q("INSERT INTO invoices (id,tenant_id,student_id,reference,amount,currency,status) VALUES (?,?,?,'INV-1',500,'UGX','issued')", `${p}inv1`, s.tenantId, `${p}kid1`);
  }
});

describe("recording cash", () => {
  it("writes the payment, receipt, ledger, balance and record together", async () => {
    const res = await pay();
    expect(res.status, res.text).toBe(201);
    expect(res.json).toMatchObject({ receiptNo: "RCT-000001", repeated: false });
    expect(await state()).toEqual([200, 300, "partially_paid"]);
    expect(db.prepare("SELECT account, debit, credit FROM ledger_entries ORDER BY rowid").all()).toEqual([{ account: "cash", debit: 0, credit: 200 }, { account: "accounts_receivable", debit: 200, credit: 0 }]);
    const log = await one("SELECT actor_user_id AS by, target_id AS id, metadata_json AS m FROM audit_logs WHERE action='cash_payment.recorded'");
    expect(log).toMatchObject({ by: bursar.userId, id: res.json.id });
    expect(JSON.parse(log.m)).toMatchObject({ receiptNo: "RCT-000001", amount: 200, currency: "UGX", invoiceId: "inv1", receivedOn: "2026-12-01" });
    expect((await pay({ amount: 300 })).json.receiptNo).toBe("RCT-000002");
    expect(await state()).toEqual([500, 0, "paid"]);
    const { receipt, school } = (await call(bursar, "GET", `/payments/receipts/${res.json.receiptId}`)).json;
    expect(school).toBe("Alpha");
    expect(receipt).toMatchObject({ receiptNo: "RCT-000001", amount: 200, channel: "cash", studentName: "Real Child", admissionNo: "N-001", reference: "INV-1", payerName: "Pat Parent", receivedOn: "2026-12-01", isReversal: false });
    expect(count(db, "SELECT COUNT(*) AS c FROM audit_logs WHERE action='receipt.viewed'")).toBe(1);
  });

  it("records a form sent twice once, also at the same moment", async () => {
    const body = form();
    const all = await Promise.all([1, 2, 3].map(() => call(bursar, "POST", "/payments/cash", body)));
    expect(all.map((r) => r.status).sort()).toEqual([200, 200, 201]);
    expect(new Set(all.map((r) => r.json.receiptNo))).toEqual(new Set(["RCT-000001"]));
    expect(await state()).toEqual([200, 300, "partially_paid"]);
    expect((await call(bursar, "POST", "/payments/cash", { ...body, amount: 100 })).json.code).toBe("form_already_used");
    // The same amount in a new form needs a clear yes.
    expect((await pay()).json.code).toBe("possible_duplicate");
    expect((await pay({ confirmDuplicate: true })).status).toBe(201);
    expect(numbers()).toEqual(["RCT-000001", "RCT-000002"]);
  });

  it("numbers without gaps or repeats, for each school by itself", async () => {
    const all = await Promise.all(Array.from({ length: 20 }, (_, i) => pay({ amount: i + 1 })));
    expect(all.every((r) => r.status === 201)).toBe(true);
    await pay({ amount: 9999 }); // refused, uses no number
    await pay({ amount: 30 });
    expect(numbers().sort()).toEqual(Array.from({ length: 21 }, (_, i) => `RCT-${String(i + 1).padStart(6, "0")}`));
    expect((await pay({ invoiceId: "binv1" }, B)).json.receiptNo).toBe("RCT-000001");
  });

  it("never takes more than is owed, also from two people at once", async () => {
    expect((await pay({ amount: 501 })).json).toMatchObject({ code: "more_than_owed", balance: 500 });
    const two = await Promise.all([pay({ amount: 300 }), pay({ amount: 299 })]);
    expect(two.map((r) => r.status).sort()).toEqual([201, 409]);
    await q("UPDATE invoices SET status='cancelled'");
    expect((await pay({ amount: 1 })).json.code).toBe("nothing_to_pay");
  });

  it("refuses wrong input and writes nothing", async () => {
    const before = written();
    for (const bad of [{ amount: 0 }, { amount: -5 }, { amount: "200" }, { amount: 1.234 }, { receivedOn: "2026-02-31" }, { receivedOn: "2099-01-01" }, { key: "x" }, { invoiceId: "" }]) expect((await pay(bad)).status, JSON.stringify(bad)).toBe(400);
    for (const id of ["nothing", "binv1"]) expect((await pay({ invoiceId: id })).status).toBe(404);
    expect(written()).toEqual(before);
  });

  it("leaves nothing behind when one part fails", async () => {
    const before = written();
    db.exec("CREATE TRIGGER broken BEFORE INSERT ON audit_logs WHEN NEW.action='cash_payment.recorded' BEGIN SELECT RAISE(ABORT,'broken'); END");
    expect((await pay()).status).toBe(500);
    expect(written()).toEqual(before);
    expect(await state()).toEqual([0, 500, "issued"]);
  });
});

describe("a reversal", () => {
  it("opens the balance again and keeps both records, linked", async () => {
    const { id, receiptId } = (await pay({ amount: 500 })).json;
    const before = await one("SELECT * FROM payment_intents WHERE id=?", id);
    expect((await reverse(id, "")).status).toBe(400);
    const res = await reverse(id);
    expect(res.json.receiptNo).toBe("REV-000002");
    expect(await state()).toEqual([0, 500, "issued"]);
    expect(await one("SELECT * FROM payment_intents WHERE id=?", id)).toEqual(before);
    const [r, o] = await Promise.all([res.json.receiptId, receiptId].map(async (x) => (await call(bursar, "GET", `/payments/receipts/${x}`)).json.receipt));
    expect(r).toMatchObject({ isReversal: true, amount: -500, reason: "wrong learner", reversesReceiptNo: "RCT-000001" });
    expect(o).toMatchObject({ isReversal: false, amount: 500, reversedByReceiptNo: "REV-000002" });
    expect(await one("SELECT SUM(debit) - SUM(credit) AS x FROM ledger_entries WHERE account='cash'")).toEqual({ x: 0 });
    expect(JSON.parse((await one("SELECT metadata_json AS m FROM audit_logs WHERE action='cash_payment.reversed'")).m)).toMatchObject({ reason: "wrong learner", reversalOf: id });
    expect((await pay({ amount: 500 })).status).toBe(201); // recorded correctly now, no duplicate warning
  });

  it("happens once, and only to cash of this school", async () => {
    const { id } = (await pay()).json;
    const two = await Promise.all([reverse(id), reverse(id)]);
    expect(two.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await reverse(two.find((r) => r.status === 201)!.json.id)).json.code).toBe("is_reversal");
    await q("INSERT INTO payment_intents (id,tenant_id,invoice_id,amount,channel,status) VALUES ('card1',?,'inv1',50,'card','successful')", A.tenantId);
    expect((await reverse("card1")).status).toBe(404);
    const other = (await pay({ invoiceId: "binv1" }, B)).json;
    expect((await reverse(other.id)).status).toBe(404);
    expect((await call(bursar, "GET", `/payments/receipts/${other.receiptId}`)).status).toBe(404);
  });
});

describe("a recorded payment", () => {
  it("cannot be changed or deleted, not even in the database", async () => {
    const { id, receiptId } = (await pay()).json;
    for (const sql of ["UPDATE payment_intents SET amount=1 WHERE id=?", "UPDATE payment_intents SET status='failed' WHERE id=?", "DELETE FROM payment_intents WHERE id=?", "DELETE FROM receipts WHERE payment_intent_id=?", "UPDATE receipts SET amount=1 WHERE payment_intent_id=?", "UPDATE ledger_entries SET credit=1 WHERE payment_intent_id=?", "DELETE FROM ledger_entries WHERE payment_intent_id=?"]) await expect(q(sql, id), sql).rejects.toThrow(/cannot be/);
    for (const method of ["PUT", "PATCH", "DELETE"]) for (const path of [`/payments/cash/${id}`, `/payments/receipts/${receiptId}`, `/payments/intents/${id}`]) expect([403, 404, 405], `${method} ${path}`).toContain((await call(A, method, path, {})).status);
    expect((await call(A, "DELETE", "/students/kid1")).json.code).toBe("has_receipts");
    expect(await one("SELECT id FROM students WHERE id='kid1'")).toBeTruthy();
  });

  it("is for owners, administrators and finance staff only", async () => {
    const { id } = (await pay()).json;
    const roles: [string, string | null, boolean][] = [["admin", null, true], ["teacher", null, false], ["parent", null, false], ["student", null, false], ["staff", null, false], ["staff", "accountant", true], ["staff", "hr_officer", false], ["teacher", "head_teacher", false]];
    for (const [role, job, may] of roles) {
      const p = await addTeacher(env, A, `${role}-${job}@roles.test`, role);
      if (job) {
        await q("INSERT INTO staff (id,tenant_id,full_name,user_id) VALUES (?,?,'Colleague',?)", `st-${p.userId}`, A.tenantId, p.userId);
        await q("INSERT INTO staff_role_assignments (id,tenant_id,staff_id,role_code) VALUES (?,?,?,?)", `ra-${p.userId}`, A.tenantId, `st-${p.userId}`, job);
      }
      const got = [(await pay({ amount: 7, confirmDuplicate: true }, p)).status, (await reverse("nothing", "wrong learner", p)).status];
      if (job === "accountant") for (const path of ["/payments/receipts", "/fees/invoices?open=1"]) expect((await call(p, "GET", path)).status, path).toBe(200);
      expect(got, `${role} ${job}`).toEqual(may ? [201, 404] : [403, 403]);
    }
    expect((await reverse(id, "wrong learner", { ...B, slug: "beta" })).status).toBe(404);
    expect((await call({ ...B, slug: "alpha" }, "POST", "/payments/cash", form())).status).toBe(403);
  });

  it("is seen by the family of the child only, without the school's note", async () => {
    const parent = await addTeacher(env, A, "pat@test.local", "parent"), other = await addTeacher(env, A, "oth@test.local", "parent");
    await q("INSERT INTO guardians (id,tenant_id,student_id,full_name,user_id,link_status) VALUES ('g1',?,'kid1','Pat',?,'approved')", A.tenantId, parent.userId);
    const { id } = (await pay()).json;
    const rev = (await reverse(id)).json;
    const res = await call(parent, "GET", `/payments/receipts/${rev.receiptId}`);
    expect(res.json).toMatchObject({ receipt: { receiptNo: "REV-000002", reason: null }, mayReverse: false });
    expect((await call(other, "GET", `/payments/receipts/${rev.receiptId}`)).status).toBe(404);
    expect((await call(parent, "GET", "/portal/parent/receipts")).json.receipts.map((r: any) => [r.isReversal, r.isReversed])).toEqual(expect.arrayContaining([[true, false], [false, true]]));
    expect((await call(parent, "GET", "/payments/receipts")).status).toBe(403);
  });
});

it("invoices and receipts can be searched", async () => {
  await pay();
  expect((await call(bursar, "GET", "/fees/invoices?open=1&q=real")).json.invoices).toHaveLength(1);
  expect((await call(bursar, "GET", "/fees/invoices?q=nobody")).json.invoices).toHaveLength(0);
  expect((await call(bursar, "GET", "/payments/receipts?q=000001")).json).toMatchObject({ receipts: [{ receiptNo: "RCT-000001" }], may: { record: true, reverse: true } });
  await pay({ amount: 300 });
  expect((await call(bursar, "GET", "/fees/invoices?open=1")).json.invoices).toHaveLength(0);
});
