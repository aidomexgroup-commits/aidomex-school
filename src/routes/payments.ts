import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { z } from "zod";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";
import { can } from "../lib/access";
import { audit } from "../lib/audit";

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
for (const path of ["/intents", "/intents/*", "/receipts", "/config"]) app.use(path, signedIn);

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

app.get("/receipts", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin","bursar")(c); if (r) return r;
  const rows = await all(c.env.DB, "SELECT r.*, pi.channel FROM receipts r JOIN payment_intents pi ON pi.id=r.payment_intent_id WHERE r.tenant_id=? ORDER BY r.issued_at DESC LIMIT 100", [t.tenantId]);
  return c.json({ receipts: rows });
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
