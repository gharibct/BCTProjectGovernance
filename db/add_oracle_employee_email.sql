-- Additive migration for an already-deployed DB: employee email from the Oracle
-- man-month feed (EMAIL_ADDRESS column), previously kept only in
-- integration_man_month.extra_columns.
--   integration_man_month.email     per source row
--   oracle_employee_master.email    latest email per employee (stored lower case)
-- Existing masters are back-filled from the most recent loaded row that carries
-- an email (in extra_columns). Safe to run more than once.
-- Fresh installs get the columns from tables/55_oracle_man_month.sql.

BEGIN;

ALTER TABLE integration_man_month ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE oracle_employee_master ADD COLUMN IF NOT EXISTS email TEXT;
CREATE INDEX IF NOT EXISTS idx_oracle_employee_master_email ON oracle_employee_master(lower(email));

UPDATE integration_man_month
SET email = lower(trim(extra_columns ->> 'EMAIL_ADDRESS'))
WHERE email IS NULL
  AND nullif(trim(extra_columns ->> 'EMAIL_ADDRESS'), '') IS NOT NULL;

UPDATE oracle_employee_master e
SET email = latest.email
FROM (
    SELECT DISTINCT ON (employee_number) employee_number, email
    FROM integration_man_month
    WHERE email IS NOT NULL
    ORDER BY employee_number, month_start DESC, created_at DESC
) latest
WHERE latest.employee_number = e.employee_number
  AND e.email IS NULL;

COMMIT;
