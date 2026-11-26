"""Create Project -> "+ New Project Manager" popup (see endpoints/pm_onboarding.py)."""

from typing import Literal
from uuid import UUID

from pydantic import BaseModel

# no_email          -> Oracle has no email for the employee; no user can be made
# available         -> no app user with that email; can be created as PM
# existing_eligible -> already a user with a PM-candidate role; select directly
# existing_blocked  -> already a user with another role; Admin must change it
PmEmployeeStatus = Literal["no_email", "available", "existing_eligible", "existing_blocked"]


class PmEmployeeOption(BaseModel):
    id: UUID
    employee_number: str
    name: str | None = None
    email: str | None = None
    designation: str | None = None
    department: str | None = None
    location: str | None = None
    status: PmEmployeeStatus
    user_id: UUID | None = None
    user_is_active: bool | None = None
    role_label: str | None = None


class PmUserCreate(BaseModel):
    oracle_employee_id: UUID


class PmUserCreated(BaseModel):
    id: UUID
    full_name: str
    email: str
