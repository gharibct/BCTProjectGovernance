"""Load the Oracle man-month data (previous month by default) from a local file or the BCT FTP server.

Captures the month BEFORE today (e.g. run in Sep-2026 -> Aug, stored as
"Aug-26"), or the month named with --month (three letters, e.g. APR, MAY),
loads every row into integration_man_month, then updates
oracle_employee_master, oracle_project_master (with its Region / GEO resolved
from Project Geo), oracle_project_allocation and oracle_project_month_allocation.

Two sources (see app/services/man_month_import.py):
* a local file - the .xlsx "BCT Man Month Report" (month columns APR..MAR) or a
  .csv export;
* --from-ftp - BCTGovOne_intg.csv on the BCT FTP server (MAN_MONTH_FTP_* in
  backend/.env). It has no month columns, so the month's man-month is
  calculated from the allocation % and dates. The download goes to a temporary
  folder and is deleted afterwards. When the month's latest successful load was
  this same file (same SHA-256) the run is skipped - pass --force to reload.
  This is what the cron job runs (scripts/cron_import_man_month.sh).

Run from backend/:
    python -m scripts.import_man_month "<file.xlsx|file.csv>"           # dry run
    python -m scripts.import_man_month "<file.xlsx>" --apply            # commit
    python -m scripts.import_man_month --from-ftp                       # dry run from FTP
    python -m scripts.import_man_month --from-ftp --apply               # load now
    python -m scripts.import_man_month --from-ftp --month=OCT --apply   # backfill a month
    python -m scripts.import_man_month "<file>" --as-of=2026-09-24

A dry run does the whole load inside a transaction and rolls it back, so the
counts it prints are exactly what --apply would write. --as-of overrides
"today". --month picks that month's most recent occurrence not after the
current month (run in Sep-2026, APR -> Apr-26, OCT -> Oct-25). Re-running a
month replaces that month's rows; other months are untouched.

Every --apply run (loaded, skipped or failed) is logged to the Integration
Monitor (integration_runs, Admin -> Integration Monitor) as ORACLE_MAN_MONTH;
--trigger=scheduled marks the cron's runs. Dry runs are not logged.

Exit code 0 = loaded (or nothing new to load), 1 = failed.
"""

import argparse
import asyncio
import sys
import tempfile
import traceback
from dataclasses import dataclass
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

from sqlalchemy.engine import make_url

from app.core.config import settings
from app.core.db import AsyncSessionLocal
from app.services.integration_runs import (
    ORACLE_MAN_MONTH,
    STATUS_FAILED,
    STATUS_SKIPPED,
    STATUS_SUCCESS,
    TRIGGER_MANUAL,
    TRIGGER_SCHEDULED,
    log_integration_run,
)
from app.services.man_month_ftp import ManMonthFtpError, fetch_man_month_file
from app.services.man_month_import import (
    FTP_SOURCE_NAME,
    MONTH_ABBR,
    SOURCE_NAME,
    LoadSummary,
    ManMonthFileError,
    ParseResult,
    TargetMonth,
    latest_success_is,
    load_man_month,
    parse_file,
    record_failed_run,
    resolve_target_month,
)

_SHOW = 10  # how many skips / warnings / conflicts to print
_LOG_ITEMS = 25  # how many skips / warnings to keep in the Integration Monitor's run details


@dataclass
class _Source:
    path: Path
    name: str  # stored as integration_load_run.source_file
    source_name: str
    checksum: str | None = None
    modified_at: datetime | None = None


@dataclass
class _Outcome:
    status: str  # SUCCESS | FAILED | SKIPPED
    message: str
    month: TargetMonth
    source: str | None = None
    error: str | None = None
    error_details: str | None = None
    parsed: ParseResult | None = None
    summary: LoadSummary | None = None
    file_info: dict[str, Any] | None = None

    @property
    def exit_code(self) -> int:
        return 1 if self.status == STATUS_FAILED else 0


def _print_examples(title: str, items: list[str]) -> None:
    if not items:
        return
    print(f"\n{title}: {len(items)}")
    for line in items[:_SHOW]:
        print(f"  - {line}")
    if len(items) > _SHOW:
        print(f"  ... and {len(items) - _SHOW} more")


def _conflict_lines(conflicts: dict) -> list[str]:
    return [
        f"{key}: " + "; ".join(f"{attr} = {sorted(map(str, vals))}" for attr, vals in per_attr.items())
        for key, per_attr in conflicts.items()
    ]


def _report(parsed: ParseResult, summary: LoadSummary, applied: bool) -> None:
    m = summary.month
    print(f"\nMonth: {m.label}   Man-month: {parsed.man_month_basis}   Mode: {'APPLIED' if applied else 'DRY RUN (rolled back)'}")
    print(f"Rows read: {summary.rows_read}   loaded: {summary.rows_loaded}   skipped: {summary.rows_skipped}")
    print(f"Employees: {summary.employees_inserted} new, {summary.employees_updated} updated")
    print(f"Projects:  {summary.projects_inserted} new, {summary.projects_updated} updated")
    print(
        f"Project allocations: {summary.project_allocations_inserted} new, "
        f"{summary.project_allocations_updated} updated"
    )
    print(f"Month allocations: {summary.allocations_written} written ({summary.allocations_removed} replaced)")
    # Layout drift: a column the importer knows that the file no longer has, or a
    # new column it doesn't map (kept in integration_man_month.extra_columns).
    _print_examples("Known columns not in the file (left blank)", parsed.missing_columns)
    _print_examples("File columns not mapped (kept in extra_columns)", parsed.unmapped_columns)
    _print_examples(
        "Project Geo with no matching Region (Region / GEO left blank)",
        [f"{geo}: {count} project(s)" for geo, count in sorted(summary.unmapped_project_geos.items())],
    )
    _print_examples("Skipped rows", parsed.skipped)
    _print_examples("Warnings", parsed.warnings)
    _print_examples("Employee attribute conflicts (last non-blank value kept)", _conflict_lines(summary.employee_conflicts))
    _print_examples("Project attribute conflicts (last non-blank value kept)", _conflict_lines(summary.project_conflicts))


def _month_arg(value: str) -> str:
    if value.strip().upper() not in (a.upper() for a in MONTH_ABBR):
        raise argparse.ArgumentTypeError(f"{value!r} is not a three-letter month (APR, MAY, JUN, ...)")
    return value.strip().upper()


async def _record_failure(month: TargetMonth, source: _Source | None, source_name: str, file_name: str, error: str) -> None:
    """The man-month specific FAILED row (integration_load_run); the generic
    monitor row is written by main()."""
    async with AsyncSessionLocal() as db:
        try:
            await record_failed_run(
                db,
                month,
                file_name,
                error,
                source_name=source_name,
                source_checksum=source.checksum if source else None,
                source_modified_at=source.modified_at if source else None,
            )
        except Exception:
            await db.rollback()  # e.g. the tables don't exist yet - the real error is printed by the caller


async def _load(source: _Source, today: date, apply: bool, month_name: str | None, force: bool) -> _Outcome:
    month = resolve_target_month(today, month_name)
    file_info = {
        "file": source.name,
        "sha256": source.checksum,
        "file_modified_at": source.modified_at.isoformat() if source.modified_at else None,
    }
    try:
        parsed = parse_file(source.path, today, month_name)
    except ManMonthFileError as exc:
        print(str(exc), file=sys.stderr)
        if apply:
            await _record_failure(month, source, source.source_name, source.name, str(exc))
        return _Outcome(STATUS_FAILED, f"{month.label}: the file could not be used", month, source.name, error=str(exc), file_info=file_info)

    async with AsyncSessionLocal() as db:
        if source.checksum and not force and await latest_success_is(db, month.month_start, source.source_name, source.checksum):
            message = f"{month.label} already loaded from this same file - nothing new to load"
            print(f"Month {month.label}: already loaded from this same file ({source.checksum[:12]}...). Nothing to do; --force reloads.")
            return _Outcome(STATUS_SKIPPED, message, month, source.name, parsed=parsed, file_info=file_info)
        try:
            summary = await load_man_month(
                db,
                parsed,
                source_file=source.name,
                source_name=source.source_name,
                source_checksum=source.checksum,
                source_modified_at=source.modified_at,
            )
            if apply:
                await db.commit()
            else:
                await db.rollback()
        except Exception as exc:
            details = traceback.format_exc()
            await db.rollback()
            await _record_failure(month, source, source.source_name, source.name, f"{type(exc).__name__}: {exc}")
            print(f"Load failed and was rolled back: {exc}", file=sys.stderr)
            return _Outcome(
                STATUS_FAILED,
                f"{month.label}: load failed and was rolled back",
                month,
                source.name,
                error=f"{type(exc).__name__}: {exc}",
                error_details=details,
                parsed=parsed,
                file_info=file_info,
            )

    _report(parsed, summary, applied=apply)
    message = (
        f"Loaded {month.label}: {summary.rows_loaded} rows, {summary.allocations_written} month allocations "
        f"({parsed.man_month_basis.lower()} man-months)"
    )
    return _Outcome(STATUS_SUCCESS, message, month, source.name, parsed=parsed, summary=summary, file_info=file_info)


async def _run_local(path: str, today: date, apply: bool, month_name: str | None) -> _Outcome:
    source = _Source(path=Path(path), name=path.replace("\\", "/").split("/")[-1], source_name=SOURCE_NAME)
    return await _load(source, today, apply, month_name, force=True)


async def _run_ftp(today: date, apply: bool, month_name: str | None, force: bool) -> _Outcome:
    month = resolve_target_month(today, month_name)
    # The CSV holds employee personal data: keep it only for the length of the run.
    with tempfile.TemporaryDirectory(prefix="man_month_") as tmp:
        try:
            fetched = await asyncio.to_thread(fetch_man_month_file, tmp)
        except ManMonthFtpError as exc:
            print(str(exc), file=sys.stderr)
            if apply:
                await _record_failure(month, None, FTP_SOURCE_NAME, "(ftp)", str(exc))
            return _Outcome(STATUS_FAILED, "FTP download failed", month, "FTP", error=str(exc))
        modified = fetched.modified_at.isoformat() if fetched.modified_at else "unknown"
        print(f"Fetched {fetched.remote_name} from FTP: {fetched.size} bytes, last modified {modified}")
        source = _Source(
            path=fetched.path,
            name=fetched.remote_name,
            source_name=FTP_SOURCE_NAME,
            checksum=fetched.sha256,
            modified_at=fetched.modified_at,
        )
        return await _load(source, today, apply, month_name, force)


def _run_details(outcome: _Outcome) -> dict[str, Any]:
    """What the Integration Monitor's run drawer shows for a man-month run."""
    details: dict[str, Any] = {"month": outcome.month.label}
    if outcome.file_info:
        details.update({k: v for k, v in outcome.file_info.items() if v})
    parsed, summary = outcome.parsed, outcome.summary
    if parsed is not None:
        details["man_month_basis"] = parsed.man_month_basis
        if parsed.missing_columns:
            details["known_columns_not_in_file"] = parsed.missing_columns
        if parsed.unmapped_columns:
            details["file_columns_not_mapped"] = parsed.unmapped_columns
        if parsed.skipped:
            details["skipped_rows"] = parsed.skipped[:_LOG_ITEMS] + (
                [f"... and {len(parsed.skipped) - _LOG_ITEMS} more"] if len(parsed.skipped) > _LOG_ITEMS else []
            )
        if parsed.warnings:
            details["warning_count"] = len(parsed.warnings)
            details["warnings"] = parsed.warnings[:_LOG_ITEMS]
    if summary is not None:
        details.update(
            {
                "employees_new": summary.employees_inserted,
                "employees_updated": summary.employees_updated,
                "projects_new": summary.projects_inserted,
                "projects_updated": summary.projects_updated,
                "allocations_new": summary.project_allocations_inserted,
                "allocations_updated": summary.project_allocations_updated,
                "month_allocations_written": summary.allocations_written,
                "month_allocations_replaced": summary.allocations_removed,
            }
        )
        if summary.unmapped_project_geos:
            details["project_geo_without_region"] = {geo: n for geo, n in sorted(summary.unmapped_project_geos.items())}
    return details


async def _main(args: argparse.Namespace) -> int:
    today = args.as_of or date.today()
    started = datetime.now(UTC)
    try:
        if args.from_ftp:
            outcome = await _run_ftp(today, args.apply, args.month, args.force)
        else:
            outcome = await _run_local(args.file, today, args.apply, args.month)
    except Exception as exc:  # anything unexpected still lands on the monitor as FAILED
        print(f"Unexpected error: {type(exc).__name__}: {exc}", file=sys.stderr)
        outcome = _Outcome(
            STATUS_FAILED,
            "Unexpected error",
            resolve_target_month(today, args.month),
            "FTP" if args.from_ftp else args.file,
            error=f"{type(exc).__name__}: {exc}",
            error_details=traceback.format_exc(),
        )

    if args.apply:
        parsed, summary = outcome.parsed, outcome.summary
        await log_integration_run(
            code=ORACLE_MAN_MONTH,
            status=outcome.status,
            started_at=started,
            trigger=TRIGGER_SCHEDULED if args.trigger == "scheduled" else TRIGGER_MANUAL,
            source=f"FTP: {outcome.source}" if args.from_ftp and outcome.source not in (None, "FTP") else outcome.source,
            records_read=parsed.rows_read if parsed else None,
            records_loaded=summary.rows_loaded if summary else None,
            records_skipped=len(parsed.skipped) if parsed else None,
            message=outcome.message,
            error_message=outcome.error,
            error_details=outcome.error_details,
            details=_run_details(outcome),
        )
    return outcome.exit_code


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Load the Oracle man-month data (previous month unless --month is given)."
    )
    parser.add_argument("file", nargs="?", help="path to the .xlsx / .csv file (omit with --from-ftp)")
    parser.add_argument("--from-ftp", action="store_true", help="fetch the CSV from the BCT FTP server (MAN_MONTH_FTP_* settings)")
    parser.add_argument("--force", action="store_true", help="with --from-ftp: reload even if this same file was already loaded")
    parser.add_argument("--apply", action="store_true", help="commit (default is a dry run)")
    parser.add_argument("--as-of", type=date.fromisoformat, default=None, help="treat this YYYY-MM-DD as today")
    parser.add_argument(
        "--month",
        type=_month_arg,
        default=None,
        help="three-letter month to load instead of the previous month, e.g. APR, MAY (case-insensitive)",
    )
    parser.add_argument(
        "--trigger",
        choices=("manual", "scheduled"),
        default="manual",
        help="how the run was started, shown on the Integration Monitor (the cron wrapper passes scheduled)",
    )
    args = parser.parse_args()
    if bool(args.file) == args.from_ftp:
        parser.error("give either a file path or --from-ftp (not both)")
    # Confirm the target database before anything is read or written (password masked).
    print(f"DATABASE_URL = {make_url(settings.database_url).render_as_string(hide_password=True)}", flush=True)
    sys.exit(asyncio.run(_main(args)))


if __name__ == "__main__":
    main()
