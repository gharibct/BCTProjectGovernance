"""Admin -> Integrations: read-only views of the Oracle man-month tables.

  /oracle-data/projects           oracle_project_master        (Project Master)
  /oracle-data/allocations        oracle_project_allocation    (Project Allocation)
  /oracle-data/month-allocations  oracle_project_month_allocation (Month Allocation)
  /oracle-data/feed-rows          integration_man_month        (Man-Month Feed)

Rows are written only by the Oracle man-month integration
(services/man_month_import.py); this router never writes. Admin only.
Employee Master is served separately by endpoints/oracle_employees.py.
"""

from datetime import date
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import PaginationParams, pagination_params, require_role
from app.core.db import get_db
from app.models.oracle_man_month import (
    IntegrationManMonth,
    OracleEmployeeMaster,
    OracleProjectAllocation,
    OracleProjectMaster,
    OracleProjectMonthAllocation,
)
from app.models.reference_data import Geo, Region
from app.schemas.common import Page
from app.schemas.enums import RoleCode
from app.schemas.oracle_data import (
    MonthOption,
    OracleAllocationRead,
    OracleFeedRowRead,
    OracleMonthAllocationRead,
    OracleMonthFilterOptions,
    OracleProjectFilterOptions,
    OracleProjectGeoFilterOptions,
    OracleProjectRead,
)

router = APIRouter(
    prefix="/oracle-data",
    tags=["Oracle Integration Data"],
    dependencies=[Depends(require_role(RoleCode.ADMIN))],
)

SearchText = Query(default=None, max_length=200)
FilterText = Query(default=None, max_length=200)


def _like(search: str) -> str:
    escaped = search.strip().lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _search(search: str | None, *columns) -> list:
    """Case-insensitive substring match on any of `columns` (empty list when no search)."""
    if not (search and search.strip()):
        return []
    pattern = _like(search)
    return [or_(*(func.lower(col).like(pattern, escape="\\") for col in columns))]


async def _distinct(db: AsyncSession, column) -> list[str]:
    rows = await db.execute(select(column).where(column.is_not(None), column != "").distinct().order_by(column))
    return list(rows.scalars().all())


async def _months(db: AsyncSession, month_start_col, month_col) -> list[MonthOption]:
    rows = await db.execute(
        select(month_start_col, month_col).distinct().order_by(month_start_col.desc())
    )
    return [MonthOption(month_start=ms, month=m) for ms, m in rows.all()]


async def _page(db: AsyncSession, stmt, count_stmt, pagination: PaginationParams):
    total = (await db.execute(count_stmt)).scalar_one()
    rows = (await db.execute(stmt.offset(pagination.skip).limit(pagination.limit))).all()
    return total, rows


def _num(value) -> float | None:
    return None if value is None else float(value)


# --------------------------------------------------------------------------- projects

_PROJECT_SELECT = select(
    OracleProjectMaster,
    Region.name.label("region_name"),
    Geo.name.label("geo_name"),
).outerjoin(Region, Region.id == OracleProjectMaster.region_id).outerjoin(Geo, Geo.id == OracleProjectMaster.geo_id)


def _project_read(row) -> OracleProjectRead:
    project, region_name, geo_name = row
    out = OracleProjectRead.model_validate(project)
    out.region_name, out.geo_name = region_name, geo_name
    return out


@router.get("/projects/filter-options", response_model=OracleProjectFilterOptions)
async def project_filter_options(db: AsyncSession = Depends(get_db)):
    return OracleProjectFilterOptions(
        project_geos=await _distinct(db, OracleProjectMaster.project_geo),
        project_types=await _distinct(db, OracleProjectMaster.project_type),
        practices=await _distinct(db, OracleProjectMaster.project_practice),
    )


@router.get("/projects", response_model=Page[OracleProjectRead])
async def list_projects(
    search: str | None = SearchText,
    project_geo: str | None = FilterText,
    project_type: str | None = FilterText,
    project_practice: str | None = FilterText,
    pagination: PaginationParams = Depends(pagination_params),
    db: AsyncSession = Depends(get_db),
):
    p = OracleProjectMaster
    conditions = _search(
        search, p.project_number, p.project_name, p.account_name, p.project_type, p.project_sbu_name, p.project_practice
    )
    if project_geo:
        conditions.append(p.project_geo == project_geo)
    if project_type:
        conditions.append(p.project_type == project_type)
    if project_practice:
        conditions.append(p.project_practice == project_practice)
    total, rows = await _page(
        db,
        _PROJECT_SELECT.where(*conditions).order_by(p.project_number),
        select(func.count()).select_from(p).where(*conditions),
        pagination,
    )
    return Page(items=[_project_read(r) for r in rows], total=total, skip=pagination.skip, limit=pagination.limit)


@router.get("/projects/{project_id}", response_model=OracleProjectRead)
async def get_project(project_id: UUID, db: AsyncSession = Depends(get_db)):
    row = (await db.execute(_PROJECT_SELECT.where(OracleProjectMaster.id == project_id))).first()
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Project not found")
    return _project_read(row)


# ------------------------------------------------------------------------ allocations

E, P = OracleEmployeeMaster, OracleProjectMaster
_ALLOCATION_SEARCH = (E.employee_number, E.name, P.project_number, P.project_name)


@router.get("/allocations/filter-options", response_model=OracleProjectGeoFilterOptions)
async def allocation_filter_options(db: AsyncSession = Depends(get_db)):
    return OracleProjectGeoFilterOptions(project_geos=await _distinct(db, OracleProjectMaster.project_geo))


@router.get("/allocations", response_model=Page[OracleAllocationRead])
async def list_allocations(
    search: str | None = SearchText,
    project_geo: str | None = FilterText,
    state: str | None = Query(default=None, pattern="^(active|ended)$"),
    pagination: PaginationParams = Depends(pagination_params),
    db: AsyncSession = Depends(get_db),
):
    """`state`: active = no end date or ending today or later; ended = ended before today."""
    a = OracleProjectAllocation
    conditions = _search(search, *_ALLOCATION_SEARCH)
    if project_geo:
        conditions.append(P.project_geo == project_geo)
    today = date.today()
    if state == "active":
        conditions.append(or_(a.allocation_end_date.is_(None), a.allocation_end_date >= today))
    elif state == "ended":
        conditions.append(a.allocation_end_date < today)
    joined = select(a, E, P).join(E, E.id == a.employee_id).join(P, P.id == a.project_id)
    total, rows = await _page(
        db,
        joined.where(*conditions).order_by(
            E.name.asc().nulls_last(), E.employee_number, P.project_number, a.allocation_start_date
        ),
        select(func.count())
        .select_from(a)
        .join(E, E.id == a.employee_id)
        .join(P, P.id == a.project_id)
        .where(*conditions),
        pagination,
    )
    items = [
        OracleAllocationRead(
            id=alloc.id,
            employee_number=emp.employee_number,
            employee_name=emp.name,
            project_number=proj.project_number,
            project_name=proj.project_name,
            project_geo=proj.project_geo,
            percentage_allocation=_num(alloc.percentage_allocation),
            allocation_start_date=alloc.allocation_start_date,
            allocation_end_date=alloc.allocation_end_date,
        )
        for alloc, emp, proj in rows
    ]
    return Page(items=items, total=total, skip=pagination.skip, limit=pagination.limit)


# ------------------------------------------------------------------ month allocations


@router.get("/month-allocations/filter-options", response_model=OracleMonthFilterOptions)
async def month_allocation_filter_options(db: AsyncSession = Depends(get_db)):
    m = OracleProjectMonthAllocation
    return OracleMonthFilterOptions(
        months=await _months(db, m.month_start, m.month),
        project_geos=await _distinct(db, OracleProjectMaster.project_geo),
        employee_geos=await _distinct(db, OracleEmployeeMaster.employee_geo),
    )


@router.get("/month-allocations", response_model=Page[OracleMonthAllocationRead])
async def list_month_allocations(
    search: str | None = SearchText,
    month_start: date | None = None,
    project_geo: str | None = FilterText,
    employee_geo: str | None = FilterText,
    pagination: PaginationParams = Depends(pagination_params),
    db: AsyncSession = Depends(get_db),
):
    m, a = OracleProjectMonthAllocation, OracleProjectAllocation
    conditions = _search(search, *_ALLOCATION_SEARCH)
    if month_start:
        conditions.append(m.month_start == month_start)
    if project_geo:
        conditions.append(P.project_geo == project_geo)
    if employee_geo:
        conditions.append(E.employee_geo == employee_geo)

    def joins(stmt):
        return (
            stmt.join(a, a.id == m.allocation_id).join(E, E.id == m.employee_id).join(P, P.id == m.project_id)
        )

    total, rows = await _page(
        db,
        joins(select(m, a, E, P)).where(*conditions).order_by(
            m.month_start.desc(), E.name.asc().nulls_last(), E.employee_number, P.project_number
        ),
        joins(select(func.count()).select_from(m)).where(*conditions),
        pagination,
    )
    items = [
        OracleMonthAllocationRead(
            id=month.id,
            month=month.month,
            employee_number=emp.employee_number,
            employee_name=emp.name,
            project_number=proj.project_number,
            project_name=proj.project_name,
            project_geo=proj.project_geo,
            man_month=float(month.man_month),
            percentage_allocation=_num(alloc.percentage_allocation),
            allocation_start_date=alloc.allocation_start_date,
            allocation_end_date=alloc.allocation_end_date,
        )
        for month, alloc, emp, proj in rows
    ]
    return Page(items=items, total=total, skip=pagination.skip, limit=pagination.limit)


# ------------------------------------------------------------------------- feed rows


@router.get("/feed-rows/filter-options", response_model=OracleMonthFilterOptions)
async def feed_row_filter_options(db: AsyncSession = Depends(get_db)):
    f = IntegrationManMonth
    return OracleMonthFilterOptions(
        months=await _months(db, f.month_start, f.month),
        project_geos=await _distinct(db, f.project_geo),
        employee_geos=await _distinct(db, f.employee_geo),
    )


@router.get("/feed-rows", response_model=Page[OracleFeedRowRead])
async def list_feed_rows(
    search: str | None = SearchText,
    month_start: date | None = None,
    project_geo: str | None = FilterText,
    employee_geo: str | None = FilterText,
    pagination: PaginationParams = Depends(pagination_params),
    db: AsyncSession = Depends(get_db),
):
    f = IntegrationManMonth
    conditions = _search(
        search, f.employee_number, f.name, f.email, f.project_number, f.project_name, f.account_name
    )
    if month_start:
        conditions.append(f.month_start == month_start)
    if project_geo:
        conditions.append(f.project_geo == project_geo)
    if employee_geo:
        conditions.append(f.employee_geo == employee_geo)
    total, rows = await _page(
        db,
        select(f).where(*conditions).order_by(
            f.month_start.desc(), f.employee_number, f.project_number, f.allocation_start_date
        ),
        select(func.count()).select_from(f).where(*conditions),
        pagination,
    )
    items = [OracleFeedRowRead.model_validate(r) for (r,) in rows]
    return Page(items=items, total=total, skip=pagination.skip, limit=pagination.limit)
