-- Undo for migrations/0035_two_step.sql.
-- 1. Back up the database first.
-- 2. Put the previous Worker version back BEFORE running this file.
-- What is lost: recovery codes, unfinished sign-ins and the time left for setup.
-- What stays: two-step itself (mfa_enabled, mfa_secret). The previous program does not
-- ask for the code at the school sign-in, so accounts are LESS protected after this.
DROP TABLE IF EXISTS mfa_grace;
DROP TABLE IF EXISTS mfa_challenges;
DROP TABLE IF EXISTS mfa_recovery_codes;
ALTER TABLE sync_devices DROP COLUMN two_step_at;
ALTER TABLE auth_sessions DROP COLUMN mfa_method;
ALTER TABLE platform_users DROP COLUMN mfa_pending_secret;
DELETE FROM d1_migrations WHERE name = '0035_two_step.sql';
