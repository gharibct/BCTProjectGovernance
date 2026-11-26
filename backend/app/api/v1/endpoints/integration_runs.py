"""Admin -> Integration Monitor: read-only view of the integration run log.

Runs are written by the integrations themselves (services/integration_runs.py);
this router never writes. Admin only.
"""

from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import PaginationParams, pagination_params, require_role
from app.core.db import get_db
from app.models.integrations import IntegrationRun
from app.schemas.common import Page
from app.schemas.enums import RoleCode
from app.schemas.integration_runs import (
    IntegrationInfoRead,
    IntegrationRunDetail,
    IntegrationRunRead,
    IntegrationRunStatus,
    IntegrationRunSummary,
)
from app.services import integration_runs as svc

router = APIRouter(
    prefix="/integration-runs",
    tags=["Integration Monitor"],
    dependencies=[Depends(require_role(RoleCode.ADMIN))],
)


def _since(days: int | None) -> datetime | None:
    return datetime.now(UTC) - timedelta(days=days) if days else None


_days_query = Query(default=30, ge=1, le=3650, description="Look back this many days; omit for 30, 3650 = all time.")


@router.get("/integrations", response_model=list[IntegrationInfoRead])
async def list_integrations(db: AsyncSession = Depends(get_db)):
    """Integrations for the Integration Name combo, with their latest run and overdue flag."""
    return await svc.list_integrations(db)


@router.get("/summary", response_model=IntegrationRunSummary)
async def get_summary(
    integration_code: str | None = Query(default=None, description="Omit for every integration."),
    days: int = _days_query,
    db: AsyncSession = Depends(get_db),
):
    summary = await svc.run_summary(db, integration_code, _since(days))
    return IntegrationRunSummary(
        total=summary.total,
        success=summary.success,
        failed=summary.failed,
        skipped=summary.skipped,
        success_rate=summary.success_rate,
        last_run=IntegrationRunRead.model_validate(summary.last_run) if summary.last_run else None,
        last_success_at=summary.last_success_at,
        last_failure_at=summary.last_failure_at,
    )


@router.get("", response_model=Page[IntegrationRunRead])
async def list_runs(
    integration_code: str | None = Query(default=None),
    run_status: IntegrationRunStatus | None = Query(default=None, alias="status"),
    days: int = _days_query,
    pagination: PaginationParams = Depends(pagination_params),
    db: AsyncSession = Depends(get_db),
):
    """Newest first."""
    conditions = svc.run_filters(integration_code, _since(days), run_status)
    total = (await db.execute(select(func.count()).select_from(IntegrationRun).where(*conditions))).scalar_one()
    items = (
        (
            await db.execute(
                select(IntegrationRun)
                .where(*conditions)
                .order_by(IntegrationRun.started_at.desc(), IntegrationRun.id)
                .offset(pagination.skip)
                .limit(pagination.limit)
            )
        )
        .scalars()
        .all()
    )
    return Page(items=list(items), total=total, skip=pagination.skip, limit=pagination.limit)


@router.get("/{run_id}", response_model=IntegrationRunDetail)
async def get_run(run_id: UUID, db: AsyncSession = Depends(get_db)):
    run = await db.get(IntegrationRun, run_id)
    if run is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Integration run not found")
    return run
