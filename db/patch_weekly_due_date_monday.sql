-- One-off patch: weekly report deadline moves from Tuesday to Monday.
-- Shifts due_date by -1 day for Weekly periods whose end_date is after today.
-- NOT idempotent: run exactly once (re-running shifts another day).
-- Guard: only rows currently on a Tuesday are touched, so a re-run is a no-op.

BEGIN;

UPDATE reporting_periods
SET due_date = due_date - 1
WHERE period_type = 'Weekly'
  AND end_date > CURRENT_DATE
  AND due_date IS NOT NULL
  AND EXTRACT(ISODOW FROM due_date) = 2;   -- Tuesday

COMMIT;
