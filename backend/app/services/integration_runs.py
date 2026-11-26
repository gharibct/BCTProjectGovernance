"""Integration Monitor: the generic run log every external-data integration writes to.

Adding an integration touch point:
1. add an `IntegrationDef` to `INTEGRATIONS` (it then appears in the screen's
   Integration Name combo, even before its first run, and is flagged Overdue if
   it stops running);
2. at the end of each run call `log_integration_run(...)` (own session + commit,
   never raises) - or `record_integration_run(db, ...)` inside a session you manage.

Status: SUCCESS (data loaded), FAILED (error - fill `error_message`, and
`error_details` with the traceback), SKIPPED (ran fine, nothing new to load).
Anything specific to one integration goes in `details` (JSON); the drawer on the
screen renders it generically.
"""

from __future__ import annotations

import socket
import sys
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integrations import IntegrationRun

STATUS_SUCCESS = "SUCCESS"
STATUS_FAILED = "FAILED"
STATUS_SKIPPED = "SKIPPED"
STATUSES = (STATUS_SUCCESS, STATUS_FAILED, STATUS_SKIPPED)
TRIGGER_SCHEDULED = "SCHEDULED"
TRIGGER_MANUAL = "MANUAL"

_MAX_TEXT = 20000  # cap on error_details / message so one bad run can't bloat the table


@dataclass(frozen=True)
class IntegrationDef:
    code: str
    name: str
    description: str
    # A scheduled integration that hasn't logged a run for this many hours is
    # shown as Overdue (cron stopped, server down, ...). None = no schedule.
    overdue_after_hours: int | None = None


ORACLE_MAN_MONTH = "ORACLE_MAN_MONTH"

INTEGRATIONS: dict[str, IntegrationDef] = {
    d.code: d
    for d in (
        IntegrationDef(
            code=ORACLE_MAN_MONTH,
            name="Oracle Man-Month",
            description="BCT man-month data: CSV from the BCT FTP server (daily cron) or the .xlsx report loaded by hand.",
            overdue_after_hours=36,  # daily cron + 12h grace
        ),
    )
}


def integration_name(code: str) -> str:
    known = INTEGRATIONS.get(code)
    return known.name if known else code


def _clip(text: str | None) -> str | None:
    if text is None:
        return None
    return text if len(text) <= _MAX_TEXT else text[:_MAX_TEXT] + "\n... (truncated)"


async def record_integration_run(
    db: AsyncSession,
    *,
    code: str,
    status: str,
    started_at: datetime,
    finished_at: datetime | None = None,
    trigger: str = TRIGGER_MANUAL,
    source: str | None = None,
    records_read: int | None = None,
    records_loaded: int | None = None,
    records_skipped: int | None = None,
    message: str | None = None,
    error_message: str | None = None,
    error_details: str | None = None,
    details: dict[str, Any] | None = None,
) -> IntegrationRun:
    """Add one run row. Flushes; the caller commits."""
    if status not in STATUSES:
        raise ValueError(f"Unknown integration run status {status!r}")
    run = IntegrationRun(
        id=uuid.uuid4(),
        integration_code=code,
        integration_name=integration_name(code),
        status=status,
        trigger_type=trigger,
        source=source,
        started_at=started_at,
        finished_at=finished_at or datetime.now(UTC),
        records_read=records_read,
        records_loaded=records_loaded,
        records_skipped=records_skipped,
        message=_clip(message),
        error_message=_clip(error_message),
        error_details=_clip(error_details),
        details=details,
        host=socket.gethostname(),
        created_at=datetime.now(UTC),
    )
    db.add(run)
    await db.flush()
    return run


async def log_integration_run(**kwargs: Any) -> bool:
    """`record_integration_run` in its own session, committed. Never raises: a
    logging failure (e.g. the database is down) is printed to stderr and the
    integration's own outcome stands - the screen then shows it as Overdue."""
    from app.core.db import AsyncSessionLocal  # local: keeps this module importable without a DB engine

    try:
        async with AsyncSessionLocal() as db:
            await record_integration_run(db, **kwargs)
            await db.commit()
        return True
    except Exception as exc:  # pragma: no cover - depends on the DB being unavailable
        print(f"Could not write the integration run log: {type(exc).__name__}: {exc}", file=sys.stderr)
        return False


# --- reads for the Integration Monitor screen --------------------------------


@dataclass
class IntegrationInfo:
    code: str
    name: str
    description: str | None
    overdue_after_hours: int | None
    last_run_at: datetime | None
    last_status: str | None
    last_success_at: datetime | None
    overdue: bool


def _aware(value: datetime | None) -> datetime | None:
    # SQLite (tests) hands back naive datetimes; Postgres TIMESTAMPTZ is aware.
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value


async def list_integrations(db: AsyncSession, now: datetime | None = None) -> list[IntegrationInfo]:
    """Every known integration plus any code found only in the log, with its latest run."""
    now = now or datetime.now(UTC)
    codes = list(INTEGRATIONS)
    logged = (await db.execute(select(IntegrationRun.integration_code).distinct())).scalars().all()
    codes += sorted(c for c in logged if c not in INTEGRATIONS)

    out: list[IntegrationInfo] = []
    for code in codes:
        latest = (
            await db.execute(
                select(IntegrationRun)
                .where(IntegrationRun.integration_code == code)
                .order_by(IntegrationRun.started_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        last_success = (
            await db.execute(
                select(func.max(IntegrationRun.started_at)).where(
                    IntegrationRun.integration_code == code, IntegrationRun.status == STATUS_SUCCESS
                )
            )
        ).scalar_one()
        known = INTEGRATIONS.get(code)
        hours = known.overdue_after_hours if known else None
        last_run_at = _aware(latest.started_at) if latest else None
        overdue = hours is not None and (last_run_at is None or now - last_run_at > timedelta(hours=hours))
        out.append(
            IntegrationInfo(
                code=code,
                name=known.name if known else (latest.integration_name if latest else code),
                description=known.description if known else None,
                overdue_after_hours=hours,
                last_run_at=last_run_at,
                last_status=latest.status if latest else None,
                last_success_at=_aware(last_success),
                overdue=overdue,
            )
        )
    return out


def run_filters(code: str | None, since: datetime | None, status: str | None = None) -> list:
    conditions = []
    if code:
        conditions.append(IntegrationRun.integration_code == code)
    if since is not None:
        conditions.append(IntegrationRun.started_at >= since)
    if status:
        conditions.append(IntegrationRun.status == status)
    return conditions


@dataclass
class RunSummary:
    total: int
    success: int
    failed: int
    skipped: int
    success_rate: float | None  # success / (success + failed) x 100; skipped runs don't count either way
    last_run: IntegrationRun | None
    last_success_at: datetime | None
    last_failure_at: datetime | None


async def run_summary(db: AsyncSession, code: str | None, since: datetime | None) -> RunSummary:
    conditions = run_filters(code, since)
    counts = dict(
        (
            await db.execute(
                select(IntegrationRun.status, func.count()).where(*conditions).group_by(IntegrationRun.status)
            )
        ).all()
    )
    success, failed, skipped = (counts.get(s, 0) for s in STATUSES)
    last_run = (
        await db.execute(
            select(IntegrationRun).where(*conditions).order_by(IntegrationRun.started_at.desc()).limit(1)
        )
    ).scalar_one_or_none()

    async def last_at(status: str) -> datetime | None:
        value = (
            await db.execute(select(func.max(IntegrationRun.started_at)).where(*conditions, IntegrationRun.status == status))
        ).scalar_one()
        return _aware(value)

    decided = success + failed
    return RunSummary(
        total=success + failed + skipped,
        success=success,
        failed=failed,
        skipped=skipped,
        success_rate=round(success * 100 / decided, 1) if decided else None,
        last_run=last_run,
        last_success_at=await last_at(STATUS_SUCCESS),
        last_failure_at=await last_at(STATUS_FAILED),
    )
