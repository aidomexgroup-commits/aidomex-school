-- Undo for migrations/0031_instant_registration.sql.
-- 1. Back up the database first.
-- 2. Put the previous Worker version back BEFORE running this file.
-- What is lost: the review list and the approval state. Pages that are public
-- stay public; pages that wait for approval become drafts again. With the
-- previous version a school can publish itself without approval.
UPDATE tenants SET public_page_status = 'draft' WHERE public_page_status = 'in_review';
DROP TABLE IF EXISTS signup_flags;
DROP INDEX IF EXISTS idx_tenants_listing_review;
ALTER TABLE tenants DROP COLUMN listing_review;
ALTER TABLE tenants DROP COLUMN listing_requested_at;
ALTER TABLE tenants DROP COLUMN listing_reviewed_at;
ALTER TABLE tenants DROP COLUMN listing_review_reason;
DELETE FROM d1_migrations WHERE name = '0031_instant_registration.sql';
