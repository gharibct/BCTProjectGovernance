-- Integration Monitor (Admin -> Integration Monitor): one row per run of any
-- external-data integration (the Oracle man-month FTP feed today; new touch
-- points log here too). Written by the integration itself through
-- backend/app/services/integration_runs.py - never by the screen, which only reads.
-- Integration-specific counters and diagnostics go in `details` (JSON) so the
-- table stays generic.
-- Safe to re-run (IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS integration_runs (
    id UUID PRIMARY KEY,
    integration_code TEXT NOT NULL,      -- stable key, e.g. ORACLE_MAN_MONTH (see INTEGRATIONS in the service)
    integration_name TEXT NOT NULL,      -- display name at the time of the run
    status TEXT NOT NULL CHECK (status IN ('SUCCESS', 'FAILED', 'SKIPPED')), -- SKIPPED = ran, nothing new to load
    trigger_type TEXT NOT NULL DEFAULT 'MANUAL' CHECK (trigger_type IN ('SCHEDULED', 'MANUAL')),
    source TEXT,                         -- file / endpoint the data came from
    started_at TIMESTAMPTZ NOT NULL,
    finished_at TIMESTAMPTZ,
    records_read INTEGER,
    records_loaded INTEGER,
    records_skipped INTEGER,
    message TEXT,                        -- one-line outcome shown in the grid
    error_message TEXT,                  -- short error, shown in the grid
    error_details TEXT,                  -- traceback / full error, shown in the run drawer
    details JSONB,                       -- integration-specific counters, warnings, etc.
    host TEXT,                           -- machine the run executed on
    created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_integration_runs_code_started ON integration_runs(integration_code, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_integration_runs_started ON integration_runs(started_at DESC);
