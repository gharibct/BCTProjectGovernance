from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict

IntegrationRunStatus = Literal["SUCCESS", "FAILED", "SKIPPED"]


class IntegrationInfoRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    code: str
    name: str
    description: str | None = None
    overdue_after_hours: int | None = None
    last_run_at: datetime | None = None
    last_status: IntegrationRunStatus | None = None
    last_success_at: datetime | None = None
    # A scheduled integration with no run logged in overdue_after_hours.
    overdue: bool = False


class IntegrationRunRead(BaseModel):
    """A grid row - the long fields (error_details, details) are left to the detail read."""

    model_config = ConfigDict(from_attributes=True)
    id: UUID
    integration_code: str
    integration_name: str
    status: IntegrationRunStatus
    trigger_type: str
    source: str | None = None
    started_at: datetime
    finished_at: datetime | None = None
    records_read: int | None = None
    records_loaded: int | None = None
    records_skipped: int | None = None
    message: str | None = None
    error_message: str | None = None
    host: str | None = None


class IntegrationRunDetail(IntegrationRunRead):
    error_details: str | None = None
    details: dict[str, Any] | None = None


class IntegrationRunSummary(BaseModel):
    total: int
    success: int
    failed: int
    skipped: int
    success_rate: float | None = None  # % of success over success + failed; None when neither
    last_run: IntegrationRunRead | None = None
    last_success_at: datetime | None = None
    last_failure_at: datetime | None = None
