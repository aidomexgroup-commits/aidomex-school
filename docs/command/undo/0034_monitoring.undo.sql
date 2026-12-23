-- Undo for migrations/0034_monitoring.sql.
-- 1. Back up the database first.
-- 2. Put the previous Worker version back BEFORE running this file.
-- What is lost: all measurements, alerts, limits and the error references of tickets.
ALTER TABLE support_tickets DROP COLUMN error_ref;
DROP TABLE IF EXISTS monitor_alerts;
DROP TABLE IF EXISTS monitor_settings;
DROP TABLE IF EXISTS rum_events;
DELETE FROM d1_migrations WHERE name = '0034_monitoring.sql';
