-- Undo for migrations/0029_parent_access_requests.sql.
-- 1. Back up the database first.
-- 2. Put the previous Worker version back before running this file.
-- What is lost: parent access requests. Links already approved stay in guardians.
DROP TABLE IF EXISTS parent_access_requests;
DELETE FROM d1_migrations WHERE name = '0029_parent_access_requests.sql';
