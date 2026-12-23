import type { Env } from "../types";
import { first, newId, now } from "./db";

/**
 * Cash received by the school. A payment, its receipt number, the ledger, the
 * invoice status and the audit entry are written in one transaction: all of it
 * or nothing. A recorded payment never changes (the database refuses it); a
 * mistake is corrected with a reversal, which is a payment of its own with the
 * negative amount.
 */
type Actor = { tenantId: string; userId: string };

/** What was paid on invoice `i`, reversals included. */
export const PAID = "COALESCE((SELECT SUM(p.amount) FROM payment_intents p WHERE p.tenant_id = i.tenant_id AND p.invoice_id = i.id AND p.status = 'successful'), 0)";
/** What is left to pay on invoice `i`. A paid or cancelled invoice has nothing left. */
export const BALANCE = `CASE WHEN i.status IN ('paid','cancelled') THEN 0 ELSE MAX(0, ROUND(i.amount - ${PAID}, 2)) END`;

const DUPLICATE_WINDOW_MS = 10 * 60 * 1000;

/** Everything that follows from the payment row `id`. Each statement does nothing when that row was not written. */
function follow(env: Env, a: Actor, id: string, ts: string, kind: "RCT" | "REV", action: string, metadata: object) {
  const db = env.DB;
  const written = "p.id = ? AND p.tenant_id = ?";
  const [cash, owed] = kind === "RCT" ? ["Cash received", "Invoice settled"] : ["Cash payment reversed", "Invoice opened again"];
  // The ledger keeps the sides the older payment code uses for the same accounts.
  const ledger = (account: string, description: string, debit: string, credit: string) =>
    db.prepare(
      `INSERT INTO ledger_entries (id, tenant_id, invoice_id, payment_intent_id, debit, credit, account, description, created_at)
       SELECT ?, p.tenant_id, p.invoice_id, p.id, ${debit}, ${credit}, ?, ?, ? FROM payment_intents p WHERE ${written}`,
    ).bind(newId("led"), account, description, ts, id, a.tenantId);
  return [
    db.prepare(
      `INSERT INTO receipt_counters (tenant_id, last_no) SELECT p.tenant_id, 1 FROM payment_intents p WHERE ${written}
       ON CONFLICT (tenant_id) DO UPDATE SET last_no = last_no + 1`,
    ).bind(id, a.tenantId),
    db.prepare(
      `INSERT INTO receipts (id, tenant_id, payment_intent_id, receipt_no, amount, currency, issued_at)
       SELECT ?, p.tenant_id, p.id, ? || printf('%06d', n.last_no), p.amount, p.currency, ? FROM payment_intents p JOIN receipt_counters n ON n.tenant_id = p.tenant_id WHERE ${written}`,
    ).bind(newId("rcp"), `${kind}-`, ts, id, a.tenantId),
    ledger("cash", cash, "MAX(0, -p.amount)", "MAX(0, p.amount)"),
    ledger("accounts_receivable", owed, "MAX(0, p.amount)", "MAX(0, -p.amount)"),
    db.prepare(
      `UPDATE invoices AS i SET status = CASE WHEN ROUND(i.amount - ${PAID}, 2) <= 0 THEN 'paid' WHEN ROUND(${PAID}, 2) > 0 THEN 'partially_paid' ELSE 'issued' END
        WHERE i.tenant_id = ?2 AND i.id = (SELECT p.invoice_id FROM payment_intents p WHERE p.id = ?1 AND p.tenant_id = ?2)`,
    ).bind(id, a.tenantId),
    db.prepare(
      `INSERT INTO audit_logs (id, tenant_id, actor_user_id, action, target_type, target_id, metadata_json)
       SELECT ?, p.tenant_id, ?, ?, 'payment_intent', p.id, json_patch(?, json_object('receiptNo', r.receipt_no, 'invoiceId', p.invoice_id, 'amount', p.amount, 'currency', p.currency))
         FROM payment_intents p JOIN receipts r ON r.payment_intent_id = p.id WHERE ${written}`,
    ).bind(newId("aud"), a.userId, action, JSON.stringify(metadata), id, a.tenantId),
  ];
}

export type Refusal = { ok: false; status: 404 | 409; code: string; error: string; [more: string]: unknown };
type Written = { ok: true; id: string; receiptId: string; receiptNo: string; repeated: boolean };
const refuse = (status: 404 | 409, code: string, error: string, more: object = {}): Refusal => ({ ok: false, status, code, error, ...more });
const receiptOf = (db: D1Database, tenantId: string, paymentId: string) =>
  first<any>(db, "SELECT id, receipt_no FROM receipts WHERE tenant_id = ? AND payment_intent_id = ?", [tenantId, paymentId]);

export type CashInput = { invoiceId: string; amount: number; receivedOn: string; payerName: string | null; key: string; confirmDuplicate: boolean };

export async function recordCash(env: Env, a: Actor, d: CashInput): Promise<Written | Refusal> {
  const id = newId("pi");
  const ts = now();
  const recent = new Date(Date.now() - DUPLICATE_WINDOW_MS).toISOString();
  const twin = `SELECT p.id FROM payment_intents p WHERE p.tenant_id = ?2 AND p.invoice_id = ?3 AND p.channel = 'cash' AND p.amount = ?4 AND p.reversal_of IS NULL AND p.created_at > ?5
    AND NOT EXISTS (SELECT 1 FROM payment_intents x WHERE x.reversal_of = p.id)`;
  // The conditions are inside the statement, so two people paying in at the same
  // moment cannot pay more than is owed.
  const [added] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO payment_intents (id, tenant_id, invoice_id, amount, currency, channel, status, idempotency_key, recorded_by, received_on, payer_name, created_at, updated_at)
       SELECT ?1, i.tenant_id, i.id, ?4, i.currency, 'cash', 'successful', ?6, ?7, ?8, ?9, ?10, ?10 FROM invoices i
        WHERE i.tenant_id = ?2 AND i.id = ?3 AND ${BALANCE} >= ?4 AND (?11 = 1 OR NOT EXISTS (${twin}))
       ON CONFLICT DO NOTHING`,
    ).bind(id, a.tenantId, d.invoiceId, d.amount, recent, d.key, a.userId, d.receivedOn, d.payerName, ts, d.confirmDuplicate ? 1 : 0),
    ...follow(env, a, id, ts, "RCT", "cash_payment.recorded", { receivedOn: d.receivedOn }),
  ]);
  if (added.meta?.changes) {
    const r = await receiptOf(env.DB, a.tenantId, id);
    return { ok: true, id, receiptId: r.id, receiptNo: r.receipt_no, repeated: false };
  }

  // The same form sent again gets the first answer, not a second payment.
  const same = await first<any>(env.DB, "SELECT id, invoice_id, amount FROM payment_intents WHERE tenant_id = ? AND channel = 'cash' AND idempotency_key = ?", [a.tenantId, d.key]);
  if (same) {
    if (same.invoice_id !== d.invoiceId || same.amount !== d.amount) return refuse(409, "form_already_used", "This form was already sent with other details. Reload the page and look at the receipts.");
    const r = await receiptOf(env.DB, a.tenantId, same.id);
    return { ok: true, id: same.id, receiptId: r.id, receiptNo: r.receipt_no, repeated: true };
  }
  const invoice = await first<any>(env.DB, `SELECT i.status, i.currency, ${BALANCE} AS balance FROM invoices i WHERE i.tenant_id = ? AND i.id = ?`, [a.tenantId, d.invoiceId]);
  if (!invoice) return refuse(404, "invoice_not_found", "This invoice was not found.");
  if (invoice.balance <= 0) return refuse(409, "nothing_to_pay", invoice.status === "cancelled" ? "This invoice is cancelled." : "This invoice is already paid.");
  if (d.amount > invoice.balance) return refuse(409, "more_than_owed", `Only ${invoice.currency} ${Number(invoice.balance).toLocaleString("en")} is left to pay on this invoice.`, { balance: invoice.balance });
  return refuse(409, "possible_duplicate", "The same amount was recorded for this invoice a few minutes ago. Record it again only if the parent really paid twice.");
}

export async function reverseCash(env: Env, a: Actor, paymentId: string, reason: string): Promise<Written | Refusal> {
  const id = newId("pi");
  const ts = now();
  const [added] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO payment_intents (id, tenant_id, invoice_id, amount, currency, channel, status, idempotency_key, reversal_of, reason, recorded_by, received_on, payer_name, created_at, updated_at)
       SELECT ?1, o.tenant_id, o.invoice_id, -o.amount, o.currency, 'cash', 'successful', ?1, o.id, ?4, ?5, substr(?6, 1, 10), o.payer_name, ?6, ?6 FROM payment_intents o
        WHERE o.tenant_id = ?2 AND o.id = ?3 AND o.channel = 'cash' AND o.status = 'successful' AND o.reversal_of IS NULL
       ON CONFLICT DO NOTHING`,
    ).bind(id, a.tenantId, paymentId, reason, a.userId, ts),
    ...follow(env, a, id, ts, "REV", "cash_payment.reversed", { reason, reversalOf: paymentId }),
  ]);
  if (added.meta?.changes) {
    const r = await receiptOf(env.DB, a.tenantId, id);
    return { ok: true, id, receiptId: r.id, receiptNo: r.receipt_no, repeated: false };
  }
  const o = await first<any>(env.DB, "SELECT channel, reversal_of FROM payment_intents WHERE tenant_id = ? AND id = ?", [a.tenantId, paymentId]);
  if (!o || o.channel !== "cash") return refuse(404, "not_found", "This cash payment was not found.");
  return o.reversal_of ? refuse(409, "is_reversal", "A reversal cannot be reversed. Record the payment again.") : refuse(409, "already_reversed", "This payment was already reversed.");
}
