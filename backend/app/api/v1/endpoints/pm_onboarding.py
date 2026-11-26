"""Create Project -> "+ New Project Manager".

The submitters of a project creation request (Account Head / Geo Head / Admin)
search the Oracle employee master and create a missing PM as an app user with
the PROJECT_MANAGER role. Existing users are never modified: one with a
PM-candidate role is simply selected, any other role is blocked (Admin must
change it on Users & Roles). See services/pm_onboarding.py.
"""

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_role
from app.core.db import get_db
from app.crud.users import user_crud
from app.models.oracle_man_month import OracleEmployeeMaster
from app.models.users import Role, User
from app.schemas.enums import RoleCode
from app.schemas.pm_onboarding import PmEmployeeOption, PmUserCreate, PmUserCreated
from app.schemas.users import UserCreate
from app.services.pm_onboarding import classify, is_terminated, normalise_email, user_by_email

router = APIRouter(
    prefix="/pm-onboarding",
    tags=["PM Onboarding"],
    dependencies=[Depends(require_role(RoleCode.ACCOUNT_MANAGER, RoleCode.GEO_HEAD, RoleCode.ADMIN))],
)


def _like(search: str) -> str:
    escaped = search.strip().lower().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


@router.get("/employees", response_model=list[PmEmployeeOption])
async def search_employees(
    search: str | None = Query(default=None, max_length=200),
    limit: int = Query(default=20, ge=1, le=50),
    db: AsyncSession = Depends(get_db),
):
    """Current (not terminated) employees matching name / number / email, each
    with its onboarding status against the users table (joined on email)."""
    conditions = [
        or_(
            OracleEmployeeMaster.termination_date.is_(None),
            OracleEmployeeMaster.termination_date >= func.current_date(),
        )
    ]
    if search and search.strip():
        pattern = _like(search)
        conditions.append(
            or_(
                func.lower(OracleEmployeeMaster.name).like(pattern, escape="\\"),
                func.lower(OracleEmployeeMaster.employee_number).like(pattern, escape="\\"),
                func.lower(OracleEmployeeMaster.email).like(pattern, escape="\\"),
            )
        )
    rows = (
        await db.execute(
            select(OracleEmployeeMaster, User, Role)
            .outerjoin(User, func.lower(User.email) == func.lower(func.trim(OracleEmployeeMaster.email)))
            .outerjoin(Role, Role.id == User.role_id)
            .where(*conditions)
            .order_by(OracleEmployeeMaster.name.asc().nulls_last(), OracleEmployeeMaster.employee_number)
            .limit(limit)
        )
    ).all()
    return [
        PmEmployeeOption(
            id=employee.id,
            employee_number=employee.employee_number,
            name=employee.name,
            email=normalise_email(employee.email),
            designation=employee.designation,
            department=employee.department,
            location=employee.location,
            **classify(employee, user, role),
        )
        for employee, user, role in rows
    ]


@router.post("/users", response_model=PmUserCreated, status_code=status.HTTP_201_CREATED)
async def create_pm_user(payload: PmUserCreate, db: AsyncSession = Depends(get_db)):
    employee = await db.get(OracleEmployeeMaster, payload.oracle_employee_id)
    if employee is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Employee not found.")
    if is_terminated(employee):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "This employee has left the organisation.")
    email = normalise_email(employee.email)
    if email is None:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "This employee has no email in Oracle, so a user cannot be created."
        )
    full_name = (employee.name or "").strip()
    if not full_name:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "This employee has no name in Oracle.")

    existing = await user_by_email(db, email)
    clash = (
        await db.execute(select(User.id).where(func.lower(User.ldap_username) == email))
    ).first()
    if existing is not None or clash is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, f"{email} is already a Governance One user.")

    role = (await db.execute(select(Role).where(Role.code == RoleCode.PROJECT_MANAGER))).scalar_one_or_none()
    if role is None:
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "Project Manager role is not configured.")

    try:
        user = await user_crud.create(
            db, UserCreate(ldap_username=email, full_name=full_name, email=email, role_id=role.id, is_active=True)
        )
    except IntegrityError as exc:  # concurrent create of the same email
        await db.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, f"{email} is already a Governance One user.") from exc
    return PmUserCreated(id=user.id, full_name=user.full_name, email=user.email)
