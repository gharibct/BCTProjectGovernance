#!/usr/bin/env bash
# Cron entry point for the Oracle man-month FTP feed.
#   - fetches BCTGovOne_intg.csv from the BCT FTP server (MAN_MONTH_FTP_* in backend/.env)
#   - loads the previous month (skipped when that month was already loaded from the same file)
#   - appends everything to backend/logs/man_month_import.log; each run is also
#     shown on Admin -> Integration Monitor (integration_runs)
# A second copy started while one is still running exits straight away.
#
# Install (EC2, as the user that runs the backend):
#   chmod +x /path/to/backend/scripts/cron_import_man_month.sh
#   crontab -e
#   30 6 * * * /path/to/backend/scripts/cron_import_man_month.sh
# Extra arguments are passed through, e.g. a backfill: cron_import_man_month.sh --month=OCT
set -uo pipefail

BACKEND_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$BACKEND_DIR" || exit 1
mkdir -p logs
LOG="logs/man_month_import.log"
PYTHON="${MAN_MONTH_PYTHON:-$BACKEND_DIR/.venv/bin/python}"

exec 9>"$BACKEND_DIR/logs/.man_month_import.lock"
if ! flock -n 9; then
  echo "$(date '+%F %T') another man-month import is still running; skipped" >>"$LOG"
  exit 0
fi

{
  echo "===== $(date '+%F %T') man-month FTP import ====="
  "$PYTHON" -m scripts.import_man_month --from-ftp --apply --trigger=scheduled "$@"
  status=$?
  echo "===== exit $status ====="
} >>"$LOG" 2>&1
exit "${status:-1}"
