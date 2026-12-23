-- How many schools and parents wait for a decision about parent access.
-- READ ONLY: two SELECT statements. They change nothing and show no names.
--
-- guardians        one row for each contact of a learner (guardians.student_id -> students.id)
-- platform_users   the account of a contact: guardians.user_id, or for older contacts that
--                  nobody decided about, the account with the same email address
-- link_status      pending, approved, rejected, revoked (column added by migration 0028)

-- 1. All schools together.
WITH links AS (
  SELECT g.id, g.tenant_id, g.link_status,
         s.id IS NOT NULL AS has_learner,
         (SELECT COUNT(*) FROM platform_users u WHERE u.id = g.user_id OR (g.user_id IS NULL AND g.link_status = 'pending' AND u.email = lower(trim(g.email)))) > 0 AS has_account
    FROM guardians g
    LEFT JOIN students s ON s.id = g.student_id AND s.tenant_id = g.tenant_id
)
SELECT COUNT(*)                                                                                          AS total_contacts,
       COALESCE(SUM(has_account AND has_learner), 0)                                                     AS total_links,
       COALESCE(SUM(link_status = 'pending' AND has_account AND has_learner), 0)                         AS waiting_for_a_decision,
       COALESCE(SUM(link_status = 'approved'), 0)                                                        AS approved,
       COALESCE(SUM(link_status = 'rejected'), 0)                                                        AS rejected,
       COALESCE(SUM(link_status = 'revoked'), 0)                                                         AS removed_later,
       COALESCE(SUM(NOT has_learner), 0)                                                                 AS invalid_without_learner,
       COALESCE(SUM(link_status = 'pending' AND NOT has_account), 0)                                     AS contacts_without_account,
       COUNT(DISTINCT CASE WHEN link_status = 'pending' AND has_account AND has_learner THEN tenant_id END) AS affected_schools
  FROM links;

-- 2. Each school that has something to decide. The id stands for the school; no name is shown.
SELECT g.tenant_id AS school_id, COUNT(DISTINCT g.id) AS waiting_for_a_decision
  FROM guardians g
  JOIN students s ON s.id = g.student_id AND s.tenant_id = g.tenant_id
  JOIN platform_users u ON u.id = g.user_id OR (g.user_id IS NULL AND u.email = lower(trim(g.email)))
 WHERE g.link_status = 'pending'
 GROUP BY g.tenant_id
 ORDER BY waiting_for_a_decision DESC, school_id;
