-- One-off patch: move a project from "Under Amendment" back to "Approved"
-- without going through Submit -> DE Approve.
--
-- Mirrors what the DE "Approve" decision does (de_approval.py submit_decision):
--   * projects.project_status       -> 'Approved'
--   * projects.de_review_status     -> 'Approved'
--   * projects.lifecycle_status     -> 'Ongoing' only if it is NULL
--   * open project_amendments row   -> 'Completed' + completed_at
--
-- Whatever data was edited during the amendment is KEPT as-is (the
-- pre-amendment snapshot in project_amendment_snapshots is audit-only and is
-- not restored).
--
-- Usage: replace 'PRJ-CODE-HERE' (two places) with the project_code.
-- Safe to re-run: only touches a project that is still Under Amendment.

BEGIN;

-- 1. Preview — should return exactly one row.
SELECT id, project_code, project_name, project_status, de_review_status, lifecycle_status
FROM projects
WHERE project_code = 'PRJ-CODE-HERE'
  AND project_status = 'Under Amendment';

-- 2. Close the open amendment cycle (must run before the project update below,
--    since it keys off the project still being Under Amendment).
UPDATE project_amendments a
SET status       = 'Completed',
    completed_at = now(),
    updated_at   = now()
FROM projects p
WHERE a.project_id = p.id
  AND p.project_code = 'PRJ-CODE-HERE'
  AND p.project_status = 'Under Amendment'
  AND a.status IN ('In Progress', 'Submitted');

-- 3. Flip the project back to Approved.
UPDATE projects
SET project_status   = 'Approved',
    de_review_status = 'Approved',
    de_reviewed_at   = now(),
    de_review_remarks = 'Amendment closed via DB patch',
    lifecycle_status = COALESCE(lifecycle_status, 'Ongoing'),
    updated_at       = now()
WHERE project_code = 'PRJ-CODE-HERE'
  AND project_status = 'Under Amendment';

-- 4. Verify, then COMMIT (or ROLLBACK if anything looks wrong).
SELECT p.project_code, p.project_status, p.de_review_status, p.lifecycle_status,
       a.status AS amendment_status, a.completed_at
FROM projects p
LEFT JOIN project_amendments a ON a.project_id = p.id
WHERE p.project_code = 'PRJ-CODE-HERE'
ORDER BY a.initiated_at DESC;

COMMIT;
