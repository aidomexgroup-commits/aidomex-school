-- Undo for migrations/0032_support_tickets.sql.
-- 1. Back up the database first: this deletes every ticket and message.
-- 2. Put the previous Worker version back BEFORE running this file.
-- Attached files stay in the R2 bucket under support/ and can be removed there.
DROP TABLE IF EXISTS child_safety_readers;
DROP TABLE IF EXISTS support_reply_times;
DROP TABLE IF EXISTS support_files;
DROP TABLE IF EXISTS support_messages;
DROP TABLE IF EXISTS support_tickets;
DELETE FROM d1_migrations WHERE name = '0032_support_tickets.sql';
