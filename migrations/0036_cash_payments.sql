-- Cash payments recorded by the school, their receipts and their reversals.
--
-- Additive: nothing is dropped or renamed. Undo: docs/iam/undo/0036_cash_payments.undo.sql.
--
-- A cash payment is a payment_intents row with channel 'cash' and status 'successful'.
-- A reversal is a second row with the negative amount that names the first one, so every
-- existing sum of successful payments stays right and the first row never changes.

ALTER TABLE payment_intents ADD COLUMN reversal_of TEXT;
ALTER TABLE payment_intents ADD COLUMN reason TEXT;
ALTER TABLE payment_intents ADD COLUMN recorded_by TEXT;
ALTER TABLE payment_intents ADD COLUMN received_on TEXT;
ALTER TABLE payment_intents ADD COLUMN payer_name TEXT;

-- One reversal for each payment, and one payment for each submitted form.
CREATE UNIQUE INDEX IF NOT EXISTS ux_payment_reversal ON payment_intents(reversal_of) WHERE reversal_of IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_cash_submission ON payment_intents(tenant_id, idempotency_key) WHERE channel = 'cash';
CREATE INDEX IF NOT EXISTS idx_payment_intents_invoice ON payment_intents(tenant_id, invoice_id);
CREATE INDEX IF NOT EXISTS idx_receipts_intent ON receipts(payment_intent_id);

-- The last number used by each school. Increased in the same transaction as the payment.
CREATE TABLE IF NOT EXISTS receipt_counters (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  last_no INTEGER NOT NULL
);

-- Recorded cash is final, whatever program writes to this database.
CREATE TRIGGER IF NOT EXISTS cash_payment_no_update BEFORE UPDATE ON payment_intents WHEN OLD.channel = 'cash'
BEGIN
  SELECT RAISE(ABORT, 'a recorded cash payment cannot be changed');
END;
CREATE TRIGGER IF NOT EXISTS cash_payment_no_delete BEFORE DELETE ON payment_intents WHEN OLD.channel = 'cash'
BEGIN
  SELECT RAISE(ABORT, 'a recorded cash payment cannot be deleted');
END;
CREATE TRIGGER IF NOT EXISTS cash_receipt_no_update BEFORE UPDATE ON receipts WHEN EXISTS (SELECT 1 FROM payment_intents p WHERE p.id = OLD.payment_intent_id AND p.channel = 'cash')
BEGIN
  SELECT RAISE(ABORT, 'a cash receipt cannot be changed');
END;
CREATE TRIGGER IF NOT EXISTS cash_receipt_no_delete BEFORE DELETE ON receipts WHEN EXISTS (SELECT 1 FROM payment_intents p WHERE p.id = OLD.payment_intent_id AND p.channel = 'cash')
BEGIN
  SELECT RAISE(ABORT, 'a cash receipt cannot be deleted');
END;
CREATE TRIGGER IF NOT EXISTS cash_ledger_no_update BEFORE UPDATE ON ledger_entries WHEN EXISTS (SELECT 1 FROM payment_intents p WHERE p.id = OLD.payment_intent_id AND p.channel = 'cash')
BEGIN
  SELECT RAISE(ABORT, 'a cash ledger entry cannot be changed');
END;
CREATE TRIGGER IF NOT EXISTS cash_ledger_no_delete BEFORE DELETE ON ledger_entries WHEN EXISTS (SELECT 1 FROM payment_intents p WHERE p.id = OLD.payment_intent_id AND p.channel = 'cash')
BEGIN
  SELECT RAISE(ABORT, 'a cash ledger entry cannot be deleted');
END;

-- Own permissions: 'invoices.write' is also held by roles that never handle money.
INSERT OR IGNORE INTO permission_catalog (code, category, description, sensitive) VALUES
  ('payments.cash.write','Finance','Record cash payments and issue receipts',1),
  ('payments.cash.reverse','Finance','Reverse a cash payment, with a reason',1);
INSERT OR IGNORE INTO role_permissions (role, permission) VALUES
  ('owner','payments.cash.write'),('owner','payments.cash.reverse'),
  ('admin','payments.cash.write'),('admin','payments.cash.reverse'),
  ('bursar','payments.cash.write'),('bursar','payments.cash.reverse');
INSERT OR IGNORE INTO role_catalog_permissions (role_code, permission) VALUES
  ('bursar','payments.cash.write'),('bursar','payments.cash.reverse'),
  ('accountant','payments.cash.write'),('accountant','payments.cash.reverse'),
  ('finance_officer','payments.cash.write'),('finance_officer','payments.cash.reverse'),
  -- They could not open the invoices they record payments for.
  ('accountant','fees.read'),('finance_officer','fees.read');
