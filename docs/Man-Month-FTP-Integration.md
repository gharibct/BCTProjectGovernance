# Oracle Man-Month — FTP feed (cron)

Oracle drops `BCTGovOne_intg.csv` on the BCT FTP server. A cron job on the backend
server fetches it, calculates the previous month's man-months and loads them into
the same tables the manual `.xlsx` import fills, so Create Project, Resource
Allocation and Project Health → Oracle Projects pick it up unchanged.

## Pieces

| Piece | Where |
|---|---|
| FTP download (FTPS, TLS session reuse) | `backend/app/services/man_month_ftp.py` |
| CSV / XLSX parsing, column aliases, man-month calculation, load | `backend/app/services/man_month_import.py` |
| CLI (`--from-ftp`, `--force`, `--month`, `--apply`) | `backend/scripts/import_man_month.py` |
| Cron wrapper (lock + log) | `backend/scripts/cron_import_man_month.sh` |
| DB columns | `db/add_man_month_ftp_columns.sql`, `db/add_oracle_employee_email.sql` (EMAIL_ADDRESS → `oracle_employee_master.email`, lower case) (fresh installs: `db/tables/55_oracle_man_month.sql`) |
| Employees viewable on **Admin → Employee Master** | `GET /api/v1/oracle-employees` (`backend/app/api/v1/endpoints/oracle_employees.py`) |
| Run log shown on **Admin → Integration Monitor** | `integration_runs` table (`db/add_integration_runs.sql`), written via `backend/app/services/integration_runs.py` |

## How a run works

1. Download `MAN_MONTH_FTP_FILE` over FTPS into a temporary folder (deleted after the run — the file holds employee personal data).
2. Target month = the month before today (`--month=OCT` to backfill).
3. If the month's latest successful load was this same file (SHA-256), stop — nothing new. `--force` reloads.
4. Parse: columns are found by name via `FIELD_ALIASES` (case / `_` / spaces ignored).
5. Man-month: the CSV has no month columns, so it is **calculated**:
   `percentage / 100 × (days of the month inside the allocation ÷ days in the month)`, 2 decimals.
   This matched 98.1% of the Oracle `.xlsx` report's monthly figures (the rest were re-dated allocations).
   If a future file carries the month column (e.g. `OCT`), that value is used instead.
6. Load as the `.xlsx` import does: raw rows → employee / project masters → allocations → that month's man-months (replaced).
7. A row is written to `integration_load_run` (SUCCESS or FAILED, with checksum, FTP timestamp and `man_month_basis`).
8. With `--apply`, every run — loaded, skipped (same file) or failed, including FTP and unexpected errors — is also logged to `integration_runs` and shows on **Admin → Integration Monitor** with its error and traceback. Dry runs are not logged.

## When the file layout changes

- **Renamed column:** the run fails only if it's one of the required columns (Employee Number, Project Number, Project Name, Allocation Start Date, plus either the month column or Percentage Allocation). Add the new name to `FIELD_ALIASES`.
- **Removed optional column:** the load goes ahead and the column is left blank (a blank never overwrites a stored value). It is listed under *Known columns not in the file* in the log.
- **New column:** kept per row in `integration_man_month.extra_columns` (JSON) and listed under *File columns not mapped*. Nothing is lost; map it in `FIELD_ALIASES` when it's needed.
- **Dates:** day-first `DD-MM-YY`, `DD-MM-YYYY`, `DD/MM/YYYY`, `DD-MON-YY`, ISO and real Excel dates are accepted.
- **Delimiter / encoding:** `,` `;` tab or `|`; UTF-8 (with or without BOM), falling back to Windows-1252.

## Setup on EC2

1. Apply the DB changes (from the repo root):
   `psql -h 127.0.0.1 -U postgres -d project_governance -v ON_ERROR_STOP=1 -f db/add_man_month_ftp_columns.sql`
   `psql -h 127.0.0.1 -U postgres -d project_governance -v ON_ERROR_STOP=1 -f db/add_integration_runs.sql`
   `psql -h 127.0.0.1 -U postgres -d project_governance -v ON_ERROR_STOP=1 -f db/add_oracle_employee_email.sql`
2. Add to `backend/.env` (never commit):
   ```
   MAN_MONTH_FTP_HOST=ftpexternal.bahwancybertek.com
   MAN_MONTH_FTP_USER=<user>
   MAN_MONTH_FTP_PASSWORD=<password>
   MAN_MONTH_FTP_FILE=BCTGovOne_intg.csv
   MAN_MONTH_FTP_VERIFY_TLS=true
   ```
   **The FTP server's certificate expired on 10 Feb 2026** (Let's Encrypt, CN `ftpexternal.bahwancybertek.com`), so verified connections fail with `certificate has expired`. Ask IT to renew it. Until then the only way to connect is `MAN_MONTH_FTP_VERIFY_TLS=false`, which still encrypts but no longer proves the server's identity — a decision for whoever owns the server and data.
3. Check network access from EC2 (port 21 plus passive data ports to 103.249.83.75):
   `cd backend && .venv/bin/python -m scripts.import_man_month --from-ftp` (dry run — fetches, parses, loads and rolls back).
4. Install the cron job:
   ```
   chmod +x backend/scripts/cron_import_man_month.sh
   crontab -e
   30 6 * * * /home/<user>/ProjectGovernance/backend/scripts/cron_import_man_month.sh
   ```
   Daily is fine: unchanged files are skipped, and on the 1st of a month the new previous month is loaded.
5. Check it on **Admin → Integration Monitor** (Integration Name = Oracle Man-Month). Raw log: `backend/logs/man_month_import.log`.

## Manual runs

```
cd backend
.venv/bin/python -m scripts.import_man_month --from-ftp                       # dry run
.venv/bin/python -m scripts.import_man_month --from-ftp --apply               # load now
.venv/bin/python -m scripts.import_man_month --from-ftp --month=OCT --apply   # backfill a month
.venv/bin/python -m scripts.import_man_month --from-ftp --apply --force       # reload the same file
.venv/bin/python -m scripts.import_man_month "./integration/BCT Man Month Report.xlsx" --apply   # old .xlsx path
```

Backfilling earlier months from the CSV only works for allocations the current file still lists; allocations that ended and dropped out of the feed won't be counted.

## Integration Monitor (Admin)

`/admin/integration-monitor` shows, per integration (Integration Name combo) and period:

- **Alerts** — an integration is *Overdue* when no run was logged within its `overdue_after_hours` (36 h for the daily man-month cron: cron stopped, server down, venv broken...), and a red alert when its latest run failed.
- **KPI tiles** — Last Run, Total, Successful, Failed, Skipped (ran, nothing new), Success Rate (successful ÷ successful + failed). The count tiles filter the grid.
- **Runs grid** — newest first, error message inline, Excel export; clicking a run opens a drawer with the full error, traceback and the integration's own details.

### Adding another integration

1. Add an `IntegrationDef(code, name, description, overdue_after_hours)` to `INTEGRATIONS` in `backend/app/services/integration_runs.py` — it appears in the combo at once (and shows Overdue until its first run if it has a schedule).
2. At the end of each run call `await log_integration_run(code=..., status="SUCCESS" | "FAILED" | "SKIPPED", started_at=..., trigger=..., source=..., records_read=..., records_loaded=..., records_skipped=..., message=..., error_message=..., error_details=traceback.format_exc(), details={...})`. It commits on its own session and never raises.
3. Put anything specific to that integration in `details`; the drawer renders it generically. No screen or table change is needed.
