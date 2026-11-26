"""Admin -> Employee Master: read-only view of oracle_employee_master.

Rows are written only by the Oracle man-month integration
(services/man_month_import.py); this router never writes. Admin only.
"""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import PaginationParams, pagination_params, require_role
from app.core.db import get_db
from app.models.oracle_man_month import OracleEmployeeMaster
from app.schemas.common import Page
from app.schemas.enums import RoleCode
from app.schemas.oracle_employees import OracleEmployeeFilterOptions, OracleEmployeeRead

router = APIRouter(
    prefix="/oracle-employees",
    tags=["Employee Master"],
    dependencies=[Depends(require_role(RoleCode.ADMIN))],
)

# Free-text search matches any of these (case-insensitive, substring).
_SEARCH_COLUMNS = (
    OracleEmployeeMaster.employee_number,
    OracleEmployeeMaster.name,
    OracleEmployeeMaster.email,
    OracleEmployeeMaster.designation,
    OracleEmployeeMaster.grade,
    OracleEmployeeMaster.department,
    OracleEmployeeMaster.employee_geo,
    OracleEmployeeMaster.location,
)


def _like(search: str) -> str:
    escaped = search.strip().lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


async def _distinct(db: AsyncSession, column) -> list[str]:
    rows = await db.execute(select(column).where(column.is_not(None), column != "").distinct().order_by(column))
    return list(rows.scalars().all())


@router.get("/filter-options", response_model=OracleEmployeeFilterOptions)
async def filter_options(db: AsyncSession = Depends(get_db)):
    """Distinct values for the Location / Employee Geo / Grade filter combos."""
    return OracleEmployeeFilterOptions(
        locations=await _distinct(db, OracleEmployeeMaster.location),
        employee_geos=await _distinct(db, OracleEmployeeMaster.employee_geo),
        grades=await _distinct(db, OracleEmployeeMaster.grade),
    )


@router.get("", response_model=Page[OracleEmployeeRead])
async def list_employees(
    search: str | None = Query(default=None, max_length=200),
    location: str | None = Query(default=None, max_length=200),
    employee_geo: str | None = Query(default=None, max_length=200),
    grade: str | None = Query(default=None, max_length=200),
    pagination: PaginationParams = Depends(pagination_params),
    db: AsyncSession = Depends(get_db),
):
    """Ordered by name, then employee number. The filters are exact matches and
    combine (AND) with the free-text search."""
    conditions = []
    if search and search.strip():
        pattern = _like(search)
        conditions.append(or_(*(func.lower(col).like(pattern, escape="\\") for col in _SEARCH_COLUMNS)))
    if location:
        conditions.append(OracleEmployeeMaster.location == location)
    if employee_geo:
        conditions.append(OracleEmployeeMaster.employee_geo == employee_geo)
    if grade:
        conditions.append(OracleEmployeeMaster.grade == grade)
    total = (
        await db.execute(select(func.count()).select_from(OracleEmployeeMaster).where(*conditions))
    ).scalar_one()
    items = (
        (
            await db.execute(
                select(OracleEmployeeMaster)
                .where(*conditions)
                .order_by(OracleEmployeeMaster.name.asc().nulls_last(), OracleEmployeeMaster.employee_number)
                .offset(pagination.skip)
                .limit(pagination.limit)
            )
        )
        .scalars()
        .all()
    )
    return Page(items=list(items), total=total, skip=pagination.skip, limit=pagination.limit)


@router.get("/{employee_id}", response_model=OracleEmployeeRead)
async def get_employee(employee_id: UUID, db: AsyncSession = Depends(get_db)):
    employee = await db.get(OracleEmployeeMaster, employee_id)
    if employee is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Employee not found")
    return employee
