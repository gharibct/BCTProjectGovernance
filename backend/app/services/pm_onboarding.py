"""Onboarding a Project Manager from the Oracle employee master.

Create Project lets an Account Head / Geo Head pick a PM who is not yet a
Governance One user: they search oracle_employee_master, and an employee with an
email and no app user is created as a PROJECT_MANAGER. Employees and users are
joined on lower-cased email (there is no FK between the two tables).
"""

from datetime import date
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.oracle_man_month import OracleEmployeeMaster
from app.models.users import Role, User
from app.schemas.enums import RoleCode

# Roles the Create Project PM combo accepts (frontend PM_CANDIDATE_ROLES).
PM_CANDIDATE_ROLES: frozenset[RoleCode] = frozenset(
    {RoleCode.PROJECT_MANAGER, RoleCode.ACCOUNT_MANAGER, RoleCode.GEO_HEAD}
)


def normalise_email(email: str | None) -> str | None:
    value = (email or "").strip().lower()
    return value or None


def is_terminated(employee: OracleEmployeeMaster, today: date | None = None) -> bool:
    end = employee.termination_date
    return end is not None and end < (today or date.today())


def classify(employee: OracleEmployeeMaster, user: User | None, role: Role | None) -> dict:
    """The popup status for one employee, given the app user sharing its email."""
    if user is not None:
        eligible = role is not None and role.code in PM_CANDIDATE_ROLES
        return {
            "status": "existing_eligible" if eligible else "existing_blocked",
            "user_id": user.id,
            "user_is_active": user.is_active,
            "role_label": role.name if role is not None else None,
        }
    if normalise_email(employee.email) is None:
        return {"status": "no_email"}
    return {"status": "available"}


async def user_by_email(db: AsyncSession, email: str) -> tuple[User, Role | None] | None:
    row = (
        await db.execute(
            select(User, Role)
            .outerjoin(Role, Role.id == User.role_id)
            .where(func.lower(User.email) == email)
        )
    ).first()
    return (row[0], row[1]) if row is not None else None


async def pm_candidate_blocker(db: AsyncSession, user_id: UUID | None) -> str | None:
    """Why `user_id` can't be a project's PM, or None when it can (or is unset)."""
    if user_id is None:
        return None
    user = await db.get(User, user_id)
    if user is None:
        return "The selected Project Manager does not exist."
    if not user.is_active:
        return f"{user.full_name} is an inactive user."
    role = await db.get(Role, user.role_id)
    if role is None or role.code not in PM_CANDIDATE_ROLES:
        return f"{user.full_name} does not have a role that can manage a project."
    return None
