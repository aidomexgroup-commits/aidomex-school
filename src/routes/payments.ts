import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { z } from "zod";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";
import { can } from "../lib/access";
import { audit } from "../lib/audit";
import { recordCash, reverseCash } from "../lib/cash";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// Webhook endpoint (no tenant resolution required; verified by provider signature)
app.post("/webhook/:provider", async (c) => {
  const provider = c.req.param("provider");
  const raw = await c.req.text();
  let payload: any;
  try { payload = JSON.parse(raw); } catch { return c.json({ error: "invalid json" }, 400); }

  // Provider signature verification: HMAC-SHA256 over the raw body. Fails closed
  // when the secret is not configured, so an unsigned payload is never trusted.
  const signingSecret = c.env.PAYMENT_WEBHOOK_SECRET;
  const sig = (c.req.header("x-webhook-signature") || "").replace(/^sha256=/i, "").trim();
  if (!signingSecret) return c.json({ error: "webhook not configured" }, 503);
  if (!sig) return c.json({ error: "missing signature" }, 401);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(signingSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)));
  const expected = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  let diff = sig.length === expected.length ? 0 : 1;
  for (let i = 0; i < expected.length; i++) diff |= (sig.charCodeAt(i) || 0) ^ expected.charCodeAt(i);
  if (diff !== 0) return c.json({ error: "invalid signature" }, 401);

  // Idempotency: provider event id
  const eventId = payload?.eventId || payload?.id || crypto.randomUUID();
  const tenantSlug = payload?.tenantSlug || c.req.query("tenant");
  let tenantId: string | null = null;
  if (tenantSlug) {
    const t = await first<any>(c.env.DB, "SELECT id FROM tenants WHERE slug=?", [tenantSlug]);
    tenantId = t?.id || null;
  }
  if (!tenantId) return c.json({ error: "tenant not resolved" }, 400);

  // duplicate check
  const dup = await first(c.env.DB, "SELECT id FROM provider_transactions WHERE tenant_id=? AND provider=? AND provider_event_id=?", [tenantId, provider, eventId]);
  if (dup) return c.json({ ok: true, duplicate: true });

  const amount = Number(payload?.amount || 0);
  const currency = payload?.currency || "UGX";
  const status = payload?.status === "success" ? "successful" : (payload?.status || "pending");
  const intentId = payload?.intentId || null;

  await run(c.env.DB, "INSERT INTO provider_transactions (id, tenant_id, payment_intent_id, provider, provider_event_id, amount, currency, status, raw_payload, verified) VALUES (?,?,?,?,?,?,?,?,?,?)",
    [newId("ptx"), tenantId, intentId, provider, eventId, amount, currency, status, raw, 1]);

  // If successful and intent linked, post ledger + receipt + update invoice
  if (status === "successful" && intentId) {
    const intent = await first<any>(c.env.DB, "SELECT * FROM payment_intents WHERE tenant_id=? AND id=?", [tenantId, intentId]);
    if (intent) {
      // idempotency: check if already posted
      const already = await first(c.env.DB, "SELECT id FROM ledger_entries WHERE tenant_id=? AND payment_intent_id=? AND credit>0", [tenantId, intentId]);
      if (!already) {
        await run(c.env.DB, "UPDATE payment_intents SET status='successful', updated_at=? WHERE tenant_id=? AND id=?", [new Date().toISOString(), tenantId, intentId]);
        // ledger entries (balanced)
        await run(c.env.DB, "INSERT INTO ledger_entries (id, tenant_id, invoice_id, payment_intent_id, debit, credit, account, description) VALUES (?,?,?,?,?,?,?,?)",
          [newId("led"), tenantId, intent.invoice_id, intentId, 0, amount, "cash", "Payment received"]);
        await run(c.env.DB, "INSERT INTO ledger_entries (id, tenant_id, invoice_id, payment_intent_id, debit, credit, account, description) VALUES (?,?,?,?,?,?,?,?)",
          [newId("led"), tenantId, intent.invoice_id, intentId, amount, 0, "accounts_receivable", "Invoice settled"]);
        // receipt
        const receiptNo = `RCP-${Date.now().toString(36).toUpperCase()}`;
        await run(c.env.DB, "INSERT INTO receipts (id, tenant_id, payment_intent_id, receipt_no, amount, currency) VALUES (?,?,?,?,?,?)",
          [newId("rcp"), tenantId, intentId, receiptNo, amount, currency]);
        // update invoice status
        const inv = await first<any>(c.env.DB, "SELECT amount FROM invoices WHERE tenant_id=? AND id=?", [tenantId, intent.invoice_id]);
        const paid = await all<any>(c.env.DB, "SELECT COALESCE(SUM(amount),0) as s FROM payment_intents WHERE tenant_id=? AND invoice_id=? AND status='successful'", [tenantId, intent.invoice_id]);
        const totalPaid = paid[0]?.s || 0;
        if (inv && totalPaid >= inv.amount) {
          await run(c.env.DB, "UPDATE invoices SET status='paid' WHERE tenant_id=? AND id=?", [tenantId, intent.invoice_id]);
        } else {
          await run(c.env.DB, "UPDATE invoices SET status='partially_paid' WHERE tenant_id=? AND id=?", [tenantId, intent.invoice_id]);
        }
        // notify
        try { await c.env.NOTIFICATIONS.send({ type: "payment_confirmed", tenantId, intentId, amount, currency }); } catch {}
      }
    }
    // If this payment intent is linked to an applicant (admission fee),
    // mark the applicant's fee as paid
    if (intentId && tenantId) {
      const linkedApplicant = await first<any>(c.env.DB, "SELECT * FROM applicants WHERE tenant_id=? AND admission_fee_intent_id=?", [tenantId, intentId]);
      if (linkedApplicant) {
        await run(c.env.DB, "UPDATE applicants SET admission_fee_paid=1, updated_at=? WHERE id=?", [new Date().toISOString(), linkedApplicant.id]);
        await audit(c.env, { tenantId, actorUserId: null, action: "applicant.admission_fee_paid", targetType: "applicant", targetId: linkedApplicant.id, metadata: { intentId, amount, currency } });
      }
    }
  }
  return c.json({ ok: true });
});

// Everything except the signed provider webhook above needs a signed-in user and
// a school. Listing paths one by one is how /receipts was once left public.
const signedIn = async (c: any, next: any) => {
  const r = requireAuth(c); if (r) return r;
  const t = requireTenant(c); if (t) return t;
  await next();
};
for (const path of ["/intents", "/intents/*", "/receipts", "/receipts/*", "/cash/*", "/config"]) app.use(path, signedIn);

async function isOwnInvoice(c: any, invoiceId: string | null): Promise<boolean> {
  const row = await first<any>(c.env.DB, "SELECT student_id FROM invoices WHERE tenant_id=? AND id=?", [c.get("tenant")!.tenantId, invoiceId || ""]);
  return !!row && c.get("access")!.linkedStudentIds.includes(row.student_id);
}

const intentSchema = z.object({
  invoiceId: z.string(),
  amount: z.number().positive(),
  channel: z.enum(["mtn_momo","airtel_money","card","bank","manual"]),
  currency: z.string().default("UGX"),
});

app.post("/intents", async (c) => {
  const t = c.get("tenant")!;
  const body = await c.req.json().catch(() => null);
  const parsed = intentSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const d = parsed.data;
  // The central check has confirmed the invoice belongs to this school. A parent
  // may only pay for an approved child.
  if (!can(c.get("access"), "invoices.write") && !(await isOwnInvoice(c, d.invoiceId))) return c.json({ error: "forbidden" }, 403);
  const id = newId("pi");
  const idem = crypto.randomUUID();
  await run(c.env.DB, "INSERT INTO payment_intents (id, tenant_id, invoice_id, amount, currency, channel, idempotency_key) VALUES (?,?,?,?,?,?,?)",
    [id, t.tenantId, d.invoiceId, d.amount, d.currency, d.channel, idem]);
  const user = c.get("user")!;
  await audit(c.env, { tenantId: t.tenantId, actorUserId: user.id, action: "payment_intent.created", targetType: "payment_intent", targetId: id });
  // provider adapter: return checkout instructions (mock)
  return c.json({ id, idempotencyKey: idem, checkout: { provider: d.channel, status: "initiated", message: "Redirect to provider checkout (sandbox)" } }, 201);
});

app.get("/intents/:id", async (c) => {
  const t = c.get("tenant")!;
  const row = await first<any>(c.env.DB, "SELECT * FROM payment_intents WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  if (!row) return c.json({ error: "not found" }, 404);
  if (!can(c.get("access"), "fees.read") && !(await isOwnInvoice(c, row.invoice_id))) return c.json({ error: "not found" }, 404);
  const receipt = await first(c.env.DB, "SELECT * FROM receipts WHERE tenant_id=? AND payment_intent_id=?", [t.tenantId, c.req.param("id")]);
  return c.json({ intent: row, receipt });
});

// ---------- Cash ----------

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d));
const cashSchema = z.object({
  invoiceId: z.string().min(1).max(100),
  amount: z.number().positive().max(1e12).refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-4),
  receivedOn: day,
  payerName: z.string().trim().max(120).optional(),
  /** Made once by the form, so that sending it twice records one payment. */
  key: z.string().uuid(),
  confirmDuplicate: z.boolean().optional(),
});
app.post("/cash", async (c) => {
  const parsed = cashSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Choose an invoice and enter an amount and the day the cash was received." }, 400);
  const d = parsed.data;
  // One day ahead is allowed, because the school may be ahead of the server's clock.
  if (Date.parse(d.receivedOn) > Date.now() + 24 * 60 * 60 * 1000) return c.json({ error: "The day cannot be in the future." }, 400);
  const res = await recordCash(c.env, { tenantId: c.get("tenant")!.tenantId, userId: c.get("user")!.id }, {
    ...d, amount: Math.round(d.amount * 100) / 100, payerName: d.payerName || null, confirmDuplicate: !!d.confirmDuplicate,
  });
  if (!res.ok) { const { ok: _ok, status, ...body } = res; return c.json(body, status); }
  return c.json({ id: res.id, receiptId: res.receiptId, receiptNo: res.receiptNo, repeated: res.repeated }, res.repeated ? 200 : 201);
});

app.post("/cash/:id/reverse", async (c) => {
  const parsed = z.object({ reason: z.string().trim().min(5).max(500) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Please write a reason of at least 5 characters." }, 400);
  const res = await reverseCash(c.env, { tenantId: c.get("tenant")!.tenantId, userId: c.get("user")!.id }, c.req.param("id"), parsed.data.reason);
  if (!res.ok) { const { ok: _ok, status, ...body } = res; return c.json(body, status); }
  return c.json({ id: res.id, receiptId: res.receiptId, receiptNo: res.receiptNo }, 201);
});

// ---------- Receipts ----------

const RECEIPT = `r.id, r.receipt_no AS receiptNo, r.amount, r.currency, r.issued_at AS issuedAt, p.id AS paymentId, p.channel, p.received_on AS receivedOn, p.payer_name AS payerName, p.reason,
    p.reversal_of IS NOT NULL AS isReversal, i.reference, s.first_name || ' ' || s.last_name AS studentName, s.admission_no AS admissionNo, u.full_name AS recordedBy,
    o.id AS reversesReceiptId, o.receipt_no AS reversesReceiptNo, x.id AS reversedByReceiptId, x.receipt_no AS reversedByReceiptNo
  FROM receipts r JOIN payment_intents p ON p.id = r.payment_intent_id AND p.tenant_id = r.tenant_id
  JOIN invoices i ON i.id = p.invoice_id AND i.tenant_id = r.tenant_id JOIN students s ON s.id = i.student_id AND s.tenant_id = i.tenant_id
  LEFT JOIN platform_users u ON u.id = p.recorded_by
  LEFT JOIN receipts o ON o.payment_intent_id = p.reversal_of AND o.tenant_id = r.tenant_id
  LEFT JOIN payment_intents rp ON rp.reversal_of = p.id AND rp.tenant_id = p.tenant_id LEFT JOIN receipts x ON x.payment_intent_id = rp.id`;

app.get("/receipts", async (c) => {
  const t = c.get("tenant")!;
  const q = (c.req.query("q") || "").trim().slice(0, 80);
  const rows = await all<any>(
    c.env.DB,
    `SELECT ${RECEIPT} WHERE r.tenant_id = ?1 AND (?2 = '' OR instr(lower(r.receipt_no || ' ' || i.reference || ' ' || s.first_name || ' ' || s.last_name || ' ' || COALESCE(s.admission_no, '')), lower(?2)))
      ORDER BY r.issued_at DESC, r.rowid DESC LIMIT 100`,
    [t.tenantId, q],
  );
  return c.json({
    receipts: rows.map((x) => ({ ...x, isReversal: !!x.isReversal })),
    may: { record: can(c.get("access"), "payments.cash.write"), reverse: can(c.get("access"), "payments.cash.reverse") },
  });
});

/** One receipt, for reading and printing. A family sees those of its approved children, without the school's own notes. */
app.get("/receipts/:id", async (c) => {
  const t = c.get("tenant")!;
  c.header("Cache-Control", "private, no-store");
  const row = await first<any>(c.env.DB, `SELECT i.id AS invoiceId, i.amount AS invoiceAmount, i.status AS invoiceStatus, ${RECEIPT} WHERE r.tenant_id = ? AND r.id = ?`, [t.tenantId, c.req.param("id")]);
  const staff = can(c.get("access"), "fees.read");
  if (!row || (!staff && !(await isOwnInvoice(c, row.invoiceId)))) return c.json({ error: "not found" }, 404);
  await audit(c.env, { tenantId: t.tenantId, actorUserId: c.get("user")!.id, action: "receipt.viewed", targetType: "receipt", targetId: row.id });
  return c.json({ receipt: { ...row, isReversal: !!row.isReversal, reason: staff ? row.reason : null }, school: t.name, mayReverse: can(c.get("access"), "payments.cash.reverse") });
});

// Payment config per tenant
app.get("/config", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const row = await first(c.env.DB, "SELECT tenant_id, provider, merchant_id, settlement_account, enabled_channels, status FROM tenant_payment_configs WHERE tenant_id=?", [t.tenantId]);
  return c.json({ config: row });
});

const cfgSchema = z.object({
  provider: z.string(),
  merchantId: z.string().optional(),
  settlementAccount: z.string().optional(),
  enabledChannels: z.array(z.string()).optional(),
});

app.put("/config", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const parsed = cfgSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const d = parsed.data;
  const existing = await first(c.env.DB, "SELECT id FROM tenant_payment_configs WHERE tenant_id=?", [t.tenantId]);
  if (existing) {
    await run(c.env.DB, "UPDATE tenant_payment_configs SET provider=?, merchant_id=?, settlement_account=?, enabled_channels=?, status='pending', updated_at=? WHERE tenant_id=?",
      [d.provider, d.merchantId || null, d.settlementAccount || null, JSON.stringify(d.enabledChannels || []), new Date().toISOString(), t.tenantId]);
  } else {
    await run(c.env.DB, "INSERT INTO tenant_payment_configs (id, tenant_id, provider, merchant_id, settlement_account, enabled_channels, status) VALUES (?,?,?,?,?,?,?)",
      [newId("pcfg"), t.tenantId, d.provider, d.merchantId || null, d.settlementAccount || null, JSON.stringify(d.enabledChannels || []), "pending"]);
  }
  return c.json({ ok: true });
});

export default app;
