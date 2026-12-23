-- Undo for migrations/0033_moderation.sql.
-- 1. Back up the database first.
-- 2. Put the previous Worker version back BEFORE running this file.
-- What is lost: the history of actions, all appeals and all limits (limited
-- accounts and schools can make changes again). Suspended accounts and schools
-- stay suspended. The audit log keeps its entries.
DROP TABLE IF EXISTS moderation_appeals;
DROP TABLE IF EXISTS moderation_actions;
ALTER TABLE tenants DROP COLUMN status_before_suspension;
ALTER TABLE tenants DROP COLUMN limited_at;
ALTER TABLE platform_users DROP COLUMN limited_at;
DELETE FROM d1_migrations WHERE name = '0033_moderation.sql';
