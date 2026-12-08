import { Hono } from "hono";
import type { Env, AppVariables } from "../types";
import { all, first, run, newId } from "../lib/db";
import { z } from "zod";
import { requireAuth, requireTenant, requireRole } from "../middleware/auth";
import { audit } from "../lib/audit";

const app = new Hono<{ Bindings: Env; Variables: AppVariables }>();

// Webhook endpoint (no tenant resolution required; verified by provider signature)
app.post("/webhook/:provider", async (c) => {
  const provider = c.req.param("provider");
  const raw = await c.req.text();
  let payload: any;
  try { payload = JSON.parse(raw); } catch { return c.json({ error: "invalid json" }, 400); }

  // Provider signature verification placeholder
  const sig = c.req.header("x-webhook-signature") || "";
  // TODO: verify HMAC signature per provider. For now require non-empty sig in production.
  if (c.env.ENVIRONMENT === "production" && !sig) return c.json({ error: "missing signature" }, 401);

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
    [newId("ptx"), tenantId, intentId, provider, eventId, amount, currency, status, raw, sig ? 1 : 0]);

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
  }
  return c.json({ ok: true });
});

// Authenticated routes
app.use("/intents*", async (c, next) => {
  const r = requireAuth(c); if (r) return r;
  const t = requireTenant(c); if (t) return t;
  await next();
});

const intentSchema = z.object({
  invoiceId: z.string(),
  amount: z.number().positive(),
  channel: z.enum(["mtn_momo","airtel_money","card","bank","manual"]),
  currency: z.string().default("UGX"),
});

app.post("/intents", async (c) => {
  const t = c.get("tenant")!;
  const r = requireRole("owner","admin","bursar","parent")(c); if (r) return r;
  const body = await c.req.json().catch(() => null);
  const parsed = intentSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: "invalid input" }, 400);
  const d = parsed.data;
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
  const row = await first(c.env.DB, "SELECT * FROM payment_intents WHERE tenant_id=? AND id=?", [t.tenantId, c.req.param("id")]);
  if (!row) return c.json({ error: "not found" }, 404);
  const receipt = await first(c.env.DB, "SELECT * FROM receipts WHERE tenant_id=? AND payment_intent_id=?", [t.tenantId, c.req.param("id")]);
  return c.json({ intent: row, receipt });
});

app.get("/receipts", async (c) => {
  const t = c.get("tenant")!;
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
