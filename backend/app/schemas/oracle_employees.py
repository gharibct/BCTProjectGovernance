from datetime import date
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class OracleEmployeeRead(BaseModel):
    """Admin -> Employee Master row. Load bookkeeping (first/last seen month, load
    run, timestamps) and termination_date are deliberately left out."""

    model_config = ConfigDict(from_attributes=True)
    id: UUID  # row key for the grid / drawer only - never shown
    employee_number: str
    name: str | None = None
    email: str | None = None
    employment_type: str | None = None
    designation: str | None = None
    grade: str | None = None
    department: str | None = None
    employee_geo: str | None = None
    operating_unit: str | None = None
    doj: date | None = None
    location: str | None = None


class OracleEmployeeFilterOptions(BaseModel):
    locations: list[str]
    employee_geos: list[str]
    grades: list[str]
