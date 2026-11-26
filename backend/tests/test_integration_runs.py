from datetime import UTC, datetime, timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.deps import PaginationParams
from app.api.v1.endpoints import integration_runs as api
from app.core.db import Base
from app.models.integrations import IntegrationRun
from app.services.integration_runs import (
    ORACLE_MAN_MONTH,
    STATUS_FAILED,
    STATUS_SKIPPED,
    STATUS_SUCCESS,
    TRIGGER_SCHEDULED,
    list_integrations,
    record_integration_run,
    run_summary,
)

NOW = datetime(2026, 11, 25, 9, 0, tzinfo=UTC)


@pytest.fixture
async def db():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    async with engine.begin() as conn:
        await conn.run_sync(lambda c: Base.metadata.create_all(c, tables=[IntegrationRun.__table__]))
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        yield session
    await engine.dispose()


async def _run(db, status, hours_ago, code=ORACLE_MAN_MONTH, **kw):
    started = NOW - timedelta(hours=hours_ago)
    return await record_integration_run(
        db, code=code, status=status, started_at=started, finished_at=started + timedelta(seconds=40), **kw
    )


async def test_record_fills_the_name_host_and_finish_time(db):
    run = await _run(db, STATUS_FAILED, 1, trigger=TRIGGER_SCHEDULED, error_message="boom", details={"month": "Oct-26"})
    assert run.integration_name == "Oracle Man-Month"
    assert run.trigger_type == TRIGGER_SCHEDULED
    assert run.host and run.details == {"month": "Oct-26"}


async def test_record_rejects_an_unknown_status(db):
    with pytest.raises(ValueError):
        await _run(db, "RUNNING", 1)


async def test_record_truncates_a_huge_error(db):
    run = await _run(db, STATUS_FAILED, 1, error_details="x" * 50000)
    assert len(run.error_details) < 21000 and run.error_details.endswith("(truncated)")


async def test_summary_counts_and_success_rate_ignore_skipped_runs(db):
    await _run(db, STATUS_SUCCESS, 50)
    await _run(db, STATUS_SUCCESS, 26)
    await _run(db, STATUS_FAILED, 25)
    await _run(db, STATUS_SKIPPED, 2)
    s = await run_summary(db, ORACLE_MAN_MONTH, None)
    assert (s.total, s.success, s.failed, s.skipped) == (4, 2, 1, 1)
    assert s.success_rate == 66.7
    assert s.last_run.status == STATUS_SKIPPED
    assert s.last_failure_at == NOW - timedelta(hours=25)


async def test_summary_respects_the_period_and_integration(db):
    await _run(db, STATUS_FAILED, 24 * 40)  # outside a 30-day window
    await _run(db, STATUS_SUCCESS, 1, code="OTHER_FEED")
    s = await run_summary(db, ORACLE_MAN_MONTH, NOW - timedelta(days=30))
    assert s.total == 0 and s.success_rate is None and s.last_run is None
    assert (await run_summary(db, None, NOW - timedelta(days=30))).total == 1


async def test_integrations_lists_known_ones_before_any_run_as_overdue(db):
    [info] = await list_integrations(db, now=NOW)
    assert info.code == ORACLE_MAN_MONTH and info.last_run_at is None and info.overdue


async def test_integrations_overdue_follows_the_last_run_and_includes_unknown_codes(db):
    await _run(db, STATUS_SUCCESS, 30)
    await _run(db, STATUS_FAILED, 3, code="NEW_FEED")
    infos = {i.code: i for i in await list_integrations(db, now=NOW)}
    assert not infos[ORACLE_MAN_MONTH].overdue  # 30h ago, allowed 36h
    assert infos[ORACLE_MAN_MONTH].last_success_at == NOW - timedelta(hours=30)
    assert infos["NEW_FEED"].last_status == STATUS_FAILED and not infos["NEW_FEED"].overdue  # no schedule known
    assert not (await list_integrations(db, now=NOW + timedelta(hours=5)))[0].overdue
    assert (await list_integrations(db, now=NOW + timedelta(hours=7)))[0].overdue


async def test_list_endpoint_filters_by_status_newest_first_and_pages(db, monkeypatch):
    monkeypatch.setattr(api, "_since", lambda days: None)
    for hours in (5, 4, 3):
        await _run(db, STATUS_SUCCESS, hours)
    await _run(db, STATUS_FAILED, 1)
    page = await api.list_runs(
        integration_code=ORACLE_MAN_MONTH, run_status=STATUS_SUCCESS, days=30,
        pagination=PaginationParams(skip=0, limit=2), db=db,
    )  # fmt: skip
    assert page.total == 3 and len(page.items) == 2
    assert page.items[0].started_at > page.items[1].started_at


async def test_detail_endpoint_returns_the_run_or_404(db):
    run = await _run(db, STATUS_FAILED, 1, error_details="Traceback ...")
    assert (await api.get_run(run.id, db)).error_details == "Traceback ..."
    with pytest.raises(HTTPException) as exc:
        await api.get_run(__import__("uuid").uuid4(), db)
    assert exc.value.status_code == 404


async def test_endpoints_need_a_signed_in_admin(client):
    response = await client.get("/api/v1/integration-runs/summary")
    assert response.status_code in (401, 403)
