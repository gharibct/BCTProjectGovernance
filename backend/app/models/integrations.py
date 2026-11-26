import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base
from app.models.mixins import TimestampColumns, UUIDPrimaryKey
from app.models.types import PortableJSON


class IntegrationConnection(Base, UUIDPrimaryKey, TimestampColumns):
    __tablename__ = "integration_connections"

    integration_name: Mapped[str] = mapped_column(unique=True)
    connection_status: Mapped[str]  # Connected, Error, Not Configured
    last_sync_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    config: Mapped[dict | None] = mapped_column(PortableJSON)
    updated_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))


class BackupRestoreLog(Base, UUIDPrimaryKey):
    __tablename__ = "backup_restore_log"

    action: Mapped[str]  # Backup, Restore
    status: Mapped[str]  # In Progress, Completed, Failed
    triggered_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    details: Mapped[str | None]


class IntegrationRun(Base, UUIDPrimaryKey):
    """One run of an external-data integration (Admin -> Integration Monitor).

    Written by the integration through services.integration_runs; generic across
    integrations - anything specific to one goes in `details`."""

    __tablename__ = "integration_runs"

    integration_code: Mapped[str]
    integration_name: Mapped[str]
    status: Mapped[str]  # SUCCESS | FAILED | SKIPPED
    trigger_type: Mapped[str] = mapped_column(default="MANUAL")  # SCHEDULED | MANUAL
    source: Mapped[str | None] = mapped_column(default=None)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), default=None)
    records_read: Mapped[int | None] = mapped_column(default=None)
    records_loaded: Mapped[int | None] = mapped_column(default=None)
    records_skipped: Mapped[int | None] = mapped_column(default=None)
    message: Mapped[str | None] = mapped_column(default=None)
    error_message: Mapped[str | None] = mapped_column(default=None)
    error_details: Mapped[str | None] = mapped_column(default=None)
    details: Mapped[dict | None] = mapped_column(PortableJSON, default=None)
    host: Mapped[str | None] = mapped_column(default=None)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
