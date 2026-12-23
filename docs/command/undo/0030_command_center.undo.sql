-- Undo for migrations/0030_command_center.sql.
-- 1. Back up the database first.
-- 2. Put the previous Worker version back BEFORE running this file.
-- What is lost: the list of platform staff and open command center sessions.
-- The audit log keeps every action. The published password of the seeded
-- administrator is deliberately NOT restored.
DROP TABLE IF EXISTS command_sessions;
DROP TABLE IF EXISTS platform_staff;
DROP INDEX IF EXISTS idx_audit_logs_action;
ALTER TABLE platform_users DROP COLUMN mfa_last_step;
DELETE FROM d1_migrations WHERE name = '0030_command_center.sql';
