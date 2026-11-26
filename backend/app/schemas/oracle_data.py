"""Admin -> Integrations read-only screens over the Oracle man-month tables
(oracle_project_master, oracle_project_allocation, oracle_project_month_allocation,
integration_man_month). Like Employee Master, load bookkeeping (first/last seen
month, load run, source row number, timestamps) is deliberately left out; `id`
is the grid / drawer row key only and is never shown."""

from datetime import date
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict


class OracleProjectRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    project_number: str
    project_name: str
    account_name: str | None = None
    project_type: str | None = None
    project_ou: str | None = None
    project_geo: str | None = None
    region_name: str | None = None  # Region the import resolved project_geo to
    geo_name: str | None = None
    project_start_date: date | None = None
    project_end_date: date | None = None
    project_sbu_code: str | None = None
    project_sbu_name: str | None = None
    project_practice: str | None = None


class OracleProjectFilterOptions(BaseModel):
    project_geos: list[str]
    project_types: list[str]
    practices: list[str]


class OracleAllocationRead(BaseModel):
    id: UUID
    employee_number: str
    employee_name: str | None = None
    project_number: str
    project_name: str
    project_geo: str | None = None
    percentage_allocation: float | None = None
    allocation_start_date: date
    allocation_end_date: date | None = None


class OracleMonthAllocationRead(BaseModel):
    id: UUID
    month: str
    employee_number: str
    employee_name: str | None = None
    project_number: str
    project_name: str
    project_geo: str | None = None
    man_month: float
    percentage_allocation: float | None = None
    allocation_start_date: date
    allocation_end_date: date | None = None


class OracleFeedRowRead(BaseModel):
    """One row of the man-month feed exactly as loaded (integration_man_month)."""

    model_config = ConfigDict(from_attributes=True)
    id: UUID
    month: str
    man_month: float | None = None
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
    termination_date: date | None = None
    location: str | None = None
    account_name: str | None = None
    project_number: str
    project_name: str
    project_type: str | None = None
    project_ou: str | None = None
    project_geo: str | None = None
    project_start_date: date | None = None
    project_end_date: date | None = None
    project_sbu_code: str | None = None
    project_sbu_name: str | None = None
    project_practice: str | None = None
    role: str | None = None
    percentage_allocation: float | None = None
    allocation_start_date: date | None = None
    allocation_end_date: date | None = None
    # Feed columns the importer doesn't map, header -> value.
    extra_columns: dict[str, Any] | None = None


class MonthOption(BaseModel):
    month_start: date
    month: str  # "Aug-26"


class OracleProjectGeoFilterOptions(BaseModel):
    """Allocation screen filters."""

    project_geos: list[str]


class OracleMonthFilterOptions(BaseModel):
    """Month Allocation / Man-Month Feed filters. Months newest first."""

    months: list[MonthOption]
    project_geos: list[str]
    employee_geos: list[str]
