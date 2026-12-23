-- Undo for migrations/0028_access_foundation.sql.
--
-- 1. Back up the database first.
-- 2. Put the previous Worker version back BEFORE running this file: the Stage 2
--    code needs these columns.
-- 3. Run this file once against the same database.
--
-- What is lost: approvals of guardian links and the reasons recorded for
-- membership status changes. No school, person, student or result is touched.
-- WARNING: the old code treats a matching guardian email as permission to see a
-- child, so undoing this reopens the holes listed in docs/iam/01-findings.md.

INSERT OR IGNORE INTO role_permissions (role, permission)
SELECT role, permission FROM iam_0028_changes WHERE change = 'removed' AND source = 'role_permissions';
INSERT OR IGNORE INTO role_catalog_permissions (role_code, permission)
SELECT role, permission FROM iam_0028_changes WHERE change = 'removed' AND source = 'role_catalog_permissions';

DELETE FROM role_permissions WHERE EXISTS (
  SELECT 1 FROM iam_0028_changes c WHERE c.change = 'added' AND c.source = 'role_permissions'
     AND c.role = role_permissions.role AND c.permission = role_permissions.permission);
DELETE FROM role_catalog_permissions WHERE EXISTS (
  SELECT 1 FROM iam_0028_changes c WHERE c.change = 'added' AND c.source = 'role_catalog_permissions'
     AND c.role = role_catalog_permissions.role_code AND c.permission = role_catalog_permissions.permission);
DELETE FROM permission_catalog WHERE code IN (
  SELECT permission FROM iam_0028_changes WHERE change = 'added' AND source = 'permission_catalog');

DROP INDEX IF EXISTS idx_guardians_user_link;
DROP INDEX IF EXISTS idx_class_subjects_teacher;
ALTER TABLE guardians DROP COLUMN link_reason;
ALTER TABLE guardians DROP COLUMN link_decided_at;
ALTER TABLE guardians DROP COLUMN link_decided_by;
ALTER TABLE guardians DROP COLUMN link_status;
ALTER TABLE memberships DROP COLUMN status_changed_at;
ALTER TABLE memberships DROP COLUMN status_changed_by;
ALTER TABLE memberships DROP COLUMN status_reason;
DROP TABLE iam_0028_changes;

-- Lets Wrangler apply 0028 again later. Skip this line if the table is absent.
DELETE FROM d1_migrations WHERE name = '0028_access_foundation.sql';
