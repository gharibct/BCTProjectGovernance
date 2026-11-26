-- Additive migration for an already-deployed DB: the Integration Monitor run log
-- (Admin -> Integration Monitor). Same DDL as tables/61_integration_runs.sql
-- (idempotent). Run with psql from the repo root:
--   psql -h 127.0.0.1 -U postgres -d project_governance -v ON_ERROR_STOP=1 -f db/add_integration_runs.sql

\ir tables/61_integration_runs.sql
