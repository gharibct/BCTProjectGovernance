-- Additive migration for an already-deployed DB: Oracle man-month FTP feed
-- (backend/scripts/import_man_month.py --from-ftp, run by
-- backend/scripts/cron_import_man_month.sh).
--   integration_load_run.source_checksum     SHA-256 of the loaded file
--   integration_load_run.source_modified_at  file's last-modified time on the FTP server
--   integration_load_run.man_month_basis     REPORTED (month column) | CALCULATED (from % and dates)
--   integration_man_month.extra_columns      unmapped source columns, header -> value
-- Safe to run more than once. Fresh installs get these from tables/55_oracle_man_month.sql.

BEGIN;

ALTER TABLE integration_load_run ADD COLUMN IF NOT EXISTS source_checksum TEXT;
ALTER TABLE integration_load_run ADD COLUMN IF NOT EXISTS source_modified_at TIMESTAMPTZ;
ALTER TABLE integration_load_run ADD COLUMN IF NOT EXISTS man_month_basis TEXT CHECK (man_month_basis IN ('REPORTED', 'CALCULATED'));
ALTER TABLE integration_man_month ADD COLUMN IF NOT EXISTS extra_columns JSONB;

COMMIT;
