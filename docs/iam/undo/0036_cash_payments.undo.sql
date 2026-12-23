-- Undo for migrations/0036_cash_payments.sql.
--
-- ONLY while no cash payment was recorded. Check first; both numbers must be 0:
--   SELECT (SELECT COUNT(*) FROM payment_intents WHERE channel = 'cash') AS payments,
--          (SELECT COUNT(*) FROM receipt_counters) AS schools_with_receipts;
-- If they are not 0, do NOT run this file. It would remove the link between payments and
-- their reversals. Keep the tables: the previous program works with them.
--
-- 1. Back up the database first.
-- 2. Put the previous Worker version back BEFORE running this file.
DROP TRIGGER IF EXISTS cash_payment_no_update;
DROP TRIGGER IF EXISTS cash_payment_no_delete;
DROP TRIGGER IF EXISTS cash_receipt_no_update;
DROP TRIGGER IF EXISTS cash_receipt_no_delete;
DROP TRIGGER IF EXISTS cash_ledger_no_update;
DROP TRIGGER IF EXISTS cash_ledger_no_delete;
DELETE FROM role_catalog_permissions WHERE permission IN ('payments.cash.write','payments.cash.reverse');
DELETE FROM role_catalog_permissions WHERE permission = 'fees.read' AND role_code IN ('accountant','finance_officer');
DELETE FROM role_permissions WHERE permission IN ('payments.cash.write','payments.cash.reverse');
DELETE FROM permission_catalog WHERE code IN ('payments.cash.write','payments.cash.reverse');
DROP TABLE IF EXISTS receipt_counters;
DROP INDEX IF EXISTS idx_receipts_intent;
DROP INDEX IF EXISTS idx_payment_intents_invoice;
DROP INDEX IF EXISTS ux_cash_submission;
DROP INDEX IF EXISTS ux_payment_reversal;
ALTER TABLE payment_intents DROP COLUMN payer_name;
ALTER TABLE payment_intents DROP COLUMN received_on;
ALTER TABLE payment_intents DROP COLUMN recorded_by;
ALTER TABLE payment_intents DROP COLUMN reason;
ALTER TABLE payment_intents DROP COLUMN reversal_of;
DELETE FROM d1_migrations WHERE name = '0036_cash_payments.sql';
