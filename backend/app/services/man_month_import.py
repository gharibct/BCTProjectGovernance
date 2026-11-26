"""Load the Oracle "BCT Man Month Report" - the .xlsx report or the CSV feed on the BCT FTP server.

One month is captured per load: the month *before* the load date, taken from
the matching APR..MAR column ("Aug-26" when run in September 2026). Every
source row is written to `integration_man_month`; four tables are then derived
from those rows:

* `oracle_employee_master` / `oracle_project_master` - one row per employee / project;
* `oracle_project_allocation` - one row per allocation period (employee + project +
  allocation start date, carrying the percentage and end date); kept as history
  when a row later drops out of the report;
* `oracle_project_month_allocation` - the target month's man-month of each allocation.

The two sources differ in layout (see FIELD_ALIASES): the .xlsx has a column per
month (APR..MAR) holding each row's man-month; the FTP CSV has none, so the
month's value is calculated from the allocation % and dates (`prorated_man_month`).

`parse_file` / `parse_workbook` / `parse_csv` are pure (file in, rows out) and `load_man_month` does all the
writes without committing, so the caller decides between commit and rollback
(the CLI's dry run rolls back).
"""

from __future__ import annotations

import csv
import io
import re
import uuid
from calendar import monthrange
from collections import defaultdict
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from pathlib import Path
from typing import Any

import openpyxl
from sqlalchemy import delete, insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.oracle_man_month import (
    IntegrationLoadRun,
    IntegrationManMonth,
    OracleEmployeeMaster,
    OracleProjectAllocation,
    OracleProjectMaster,
    OracleProjectMonthAllocation,
)
from app.services.oracle_project_profile import load_active_regions, match_region

SOURCE_NAME = "BCT_MAN_MONTH"  # the .xlsx report, loaded by hand
FTP_SOURCE_NAME = "BCT_MAN_MONTH_FTP"  # the CSV fetched from the BCT FTP server (scripts/import_man_month.py --from-ftp)

# How the man-month value of a row was obtained (integration_load_run.man_month_basis).
BASIS_REPORTED = "REPORTED"  # read from the file's month column (APR..MAR)
BASIS_CALCULATED = "CALCULATED"  # no month column: percentage x share of the month's days allocated

# Fixed English abbreviations (not locale-dependent): index = month number - 1.
MONTH_ABBR = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")

# Field -> accepted column headers, compared after `_norm_header` (lower case,
# every run of non-alphanumerics -> one space, so "EMP_GEO" == "Emp Geo").
# The first alias is the name used in messages. The source layout is expected to
# change over time: a renamed column only needs its new name added here, and a
# column no alias knows is not an error - its values are kept per row in
# integration_man_month.extra_columns.
FIELD_ALIASES: dict[str, tuple[str, ...]] = {
    "employee_geo": ("employee geo", "emp geo"),
    "operating_unit": ("operating unit", "ou"),
    "account_name": ("account", "customer", "account name", "customer name"),
    "employee_number": ("employee number", "emp number", "employee no", "emp no"),
    "name": ("name", "employee name"),
    "email": ("email address", "email", "email id", "employee email", "official email"),
    # "EMPLOYEEMENT_TYPE" is how the FTP CSV spells it.
    "employment_type": ("employment type", "employeement type", "emp type"),
    "designation": ("designation",),
    "grade": ("grade",),
    "department": ("department",),
    "location": ("location",),
    "project_number": ("project number", "project no"),
    "project_name": ("project name",),
    "project_type": ("project type",),
    "project_ou": ("project ou",),
    "project_geo": ("project geo",),
    "project_sbu_code": ("project sbu code",),
    "project_sbu_name": ("project sbu name", "project sbu"),
    "project_practice": ("project practice",),
    "role": ("role",),
    "doj": ("doj", "date of joining"),
    "termination_date": ("termination date", "lwd", "last working day"),
    "project_start_date": ("project start date",),
    "project_end_date": ("project end date",),
    "allocation_start_date": ("allocation start date",),
    "allocation_end_date": ("allocation end date",),
    "percentage_allocation": ("percentage allocation", "allocation percentage"),
}
_DATE_FIELDS = frozenset(
    ("doj", "termination_date", "project_start_date", "project_end_date", "allocation_start_date", "allocation_end_date")
)
_DECIMAL_FIELDS = frozenset(("percentage_allocation",))
_TEXT_FIELDS = tuple(f for f in FIELD_ALIASES if f not in _DATE_FIELDS | _DECIMAL_FIELDS)

# A row can't be placed without these; a file lacking one of the columns is rejected.
_KEY_FIELDS = ("employee_number", "project_number", "project_name")
# Columns the file must have: the keys plus the allocation start date (part of an
# allocation's identity). Any other known column may be absent - it's reported
# and left blank, and a blank never overwrites a stored value. The man-month
# needs either the target month's column or `percentage_allocation`.
_REQUIRED_FIELDS = (*_KEY_FIELDS, "allocation_start_date")

# Day-first text dates as Oracle exports them ("16-09-24", "01-APR-26"); ISO dates
# and real Excel dates are handled before these are tried.
_DATE_FORMATS = ("%d-%m-%y", "%d-%m-%Y", "%d/%m/%y", "%d/%m/%Y", "%d.%m.%Y", "%d-%b-%y", "%d-%b-%Y", "%d %b %Y")

EMPLOYEE_ATTRS = (
    "name",
    "email",
    "employment_type",
    "designation",
    "grade",
    "department",
    "employee_geo",
    "operating_unit",
    "doj",
    "termination_date",
    "location",
)
PROJECT_ATTRS = (
    "project_name",
    "account_name",
    "project_type",
    "project_ou",
    "project_geo",
    "project_start_date",
    "project_end_date",
    "project_sbu_code",
    "project_sbu_name",
    "project_practice",
)
ALLOCATION_ATTRS = ("percentage_allocation", "allocation_end_date")

_CHUNK = 500


@dataclass(frozen=True)
class TargetMonth:
    month_start: date  # 2026-08-01
    column: str  # "AUG" — the workbook column holding this month's values
    label: str  # "Aug-26"

    @property
    def month_end(self) -> date:
        return self.month_start.replace(day=monthrange(self.month_start.year, self.month_start.month)[1])


def resolve_target_month(today: date, month_name: str | None = None) -> TargetMonth:
    """The month before `today`, whatever the day (a January run gives December).

    `month_name` (a three-letter month such as "APR") picks that month instead: its most
    recent occurrence not after the month of `today` (run in Sep-2026, "MAR" gives Mar-26
    and "OCT" gives Oct-25).
    """
    if month_name is None:
        prev = today.replace(day=1) - timedelta(days=1)
    else:
        abbrs = [a.upper() for a in MONTH_ABBR]
        key = month_name.strip().upper()
        if key not in abbrs:
            raise ValueError(f"Unknown month {month_name!r}; use a three-letter month such as APR, MAY, JUN.")
        number = abbrs.index(key) + 1
        prev = date(today.year if number <= today.month else today.year - 1, number, 1)
    abbr = MONTH_ABBR[prev.month - 1]
    return TargetMonth(
        month_start=prev.replace(day=1),
        column=abbr.upper(),
        label=f"{abbr}-{prev.year % 100:02d}",
    )


@dataclass
class ManMonthRow:
    source_row_no: int
    employee_number: str
    project_number: str
    project_name: str
    man_month: Decimal | None = None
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
    project_type: str | None = None
    project_ou: str | None = None
    project_geo: str | None = None
    project_start_date: date | None = None
    project_end_date: date | None = None
    project_sbu_code: str | None = None
    project_sbu_name: str | None = None
    project_practice: str | None = None
    role: str | None = None
    percentage_allocation: Decimal | None = None
    allocation_start_date: date | None = None
    allocation_end_date: date | None = None
    # Columns of the file no FIELD_ALIASES entry knows: original header -> text value
    # (blank values left out). None when there are none.
    extra: dict[str, str] | None = None


@dataclass
class ParseResult:
    month: TargetMonth
    rows: list[ManMonthRow] = field(default_factory=list)
    rows_read: int = 0
    skipped: list[str] = field(default_factory=list)  # human-readable reasons
    warnings: list[str] = field(default_factory=list)
    man_month_basis: str = BASIS_REPORTED
    # Known columns the file doesn't have (left blank) and file columns kept only
    # in extra_columns - both shown in the run report so a layout change is noticed.
    missing_columns: list[str] = field(default_factory=list)
    unmapped_columns: list[str] = field(default_factory=list)


class ManMonthFileError(Exception):
    """The file can't be used (unreadable, or a required column is missing)."""


def _norm_header(value: Any) -> str:
    return re.sub(r"[^a-z0-9]+", " ", str(value).lower()).strip()


def _clean_text(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, float) and value.is_integer():
        value = int(value)  # an Excel-numeric id like 150562.0 must stay "150562"
    text = str(value).strip()
    return text or None


def _clean_date(value: Any) -> date | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    text = str(value).strip()
    if not text:
        return None
    if re.match(r"^\d{4}-\d{2}-\d{2}", text):
        try:
            return date.fromisoformat(text[:10])
        except ValueError:
            raise ValueError(f"not a date: {value!r}") from None
    day_part = text.split()[0] if re.match(r"^\d{1,2}[-/.]", text) else text  # drop a trailing time
    for fmt in _DATE_FORMATS:
        try:
            return datetime.strptime(day_part, fmt).date()
        except ValueError:
            continue
    raise ValueError(f"not a date: {value!r}")


def _clean_decimal(value: Any, places: str) -> Decimal | None:
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    text = str(value).strip().rstrip("%").strip()
    try:
        return Decimal(text).quantize(Decimal(places))
    except InvalidOperation:
        raise ValueError(f"not a number: {value!r}") from None


def prorated_man_month(
    percentage: Decimal | None, start: date | None, end: date | None, month: TargetMonth
) -> Decimal | None:
    """Man-month of an allocation in `month` when the source gives no month value:
    percentage / 100 x (days of the month inside the allocation / days in the month),
    to 2 decimals. Matches the Oracle report's own monthly figures (checked against
    the BCT Man Month Report: 98% of cells equal, the rest re-dated allocations).
    None when the allocation doesn't touch the month or a value is missing.
    """
    if percentage is None or start is None:
        return None
    first = max(start, month.month_start)
    last = min(end or month.month_end, month.month_end)
    if first > last:
        return None
    share = Decimal((last - first).days + 1) / Decimal(month.month_end.day)
    return (percentage / Decimal(100) * share).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


@dataclass
class _Columns:
    fields: dict[str, int]  # field -> column index
    month_ix: int | None
    extra: list[tuple[int, str]]  # (column index, original header) of unknown columns


def _resolve_columns(header_row: tuple, month: TargetMonth, result: ParseResult) -> _Columns:
    by_header: dict[str, int] = {}
    original: dict[int, str] = {}
    for i, h in enumerate(header_row):
        if h is None or not str(h).strip():
            continue
        by_header.setdefault(_norm_header(h), i)  # a repeated header: the first one wins
        original[i] = str(h).strip()

    fields: dict[str, int] = {}
    for attr, aliases in FIELD_ALIASES.items():
        ix = next((by_header[a] for a in aliases if a in by_header), None)
        if ix is not None:
            fields[attr] = ix

    missing_required = [FIELD_ALIASES[f][0] for f in _REQUIRED_FIELDS if f not in fields]
    yy = f"{month.month_start.year % 100:02d}"
    month_key = month.column.lower()
    month_ix = next((by_header[k] for k in (month_key, f"{month_key} {yy}") if k in by_header), None)
    if month_ix is None and "percentage_allocation" not in fields:
        missing_required.append(f"{month_key} (or percentage allocation, to calculate it)")
    if missing_required:
        raise ManMonthFileError(f"Missing column(s) in the file: {', '.join(missing_required)}")

    result.man_month_basis = BASIS_REPORTED if month_ix is not None else BASIS_CALCULATED
    result.missing_columns = [FIELD_ALIASES[f][0] for f in FIELD_ALIASES if f not in fields]

    month_headers = {m.lower() for m in MONTH_ABBR}
    used = set(fields.values()) | ({month_ix} if month_ix is not None else set())
    extra = [
        (i, name)
        for i, name in original.items()
        if i not in used and _norm_header(name).split(" ")[0] not in month_headers
    ]
    result.unmapped_columns = [name for _, name in extra]
    return _Columns(fields=fields, month_ix=month_ix, extra=extra)


def _parse_rows(header_row: tuple | None, rows: Iterable[tuple], month: TargetMonth) -> ParseResult:
    """Shared by the .xlsx and .csv readers: rows are tuples of cell values, the
    first data row being file row 2."""
    if header_row is None:
        raise ManMonthFileError("The file is empty.")
    result = ParseResult(month=month)
    cols = _resolve_columns(header_row, month, result)
    seen: set[tuple] = set()
    for row_no, raw in enumerate(rows, start=2):
        if raw is None or not any(c is not None and str(c).strip() for c in raw):
            continue  # a fully blank row is not a data row
        result.rows_read += 1
        if result.man_month_basis == BASIS_CALCULATED:
            # A calculated value comes from the row alone, so an exact repeat of a
            # row would count the same allocation twice.
            fingerprint = tuple(str(c).strip() if c is not None else "" for c in raw)
            if fingerprint in seen:
                result.skipped.append(f"row {row_no}: exact duplicate of an earlier row")
                continue
            seen.add(fingerprint)
        parsed = _parse_row(row_no, raw, cols, month, result)
        if parsed is not None:
            result.rows.append(parsed)
    return result


def parse_workbook(path: str | Path, today: date, month_name: str | None = None) -> ParseResult:
    """Read the first sheet of an .xlsx for the month before `today` (or for `month_name`, e.g. "APR")."""
    month = resolve_target_month(today, month_name)
    try:
        wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    except Exception as exc:  # openpyxl raises a wide range of errors for bad files
        raise ManMonthFileError(f"Couldn't read {path}: {exc}") from exc
    try:
        sheet_rows = wb.worksheets[0].iter_rows(values_only=True)
        return _parse_rows(next(sheet_rows, None), sheet_rows, month)
    finally:
        wb.close()


def parse_csv(path: str | Path, today: date, month_name: str | None = None) -> ParseResult:
    """Read a delimited text export (the FTP feed) for the month before `today` (or `month_name`).

    UTF-8 (with or without BOM), falling back to Windows-1252; the delimiter is
    sniffed from , ; tab and |.
    """
    month = resolve_target_month(today, month_name)
    try:
        raw = Path(path).read_bytes()
    except OSError as exc:
        raise ManMonthFileError(f"Couldn't read {path}: {exc}") from exc
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw.decode("cp1252", errors="replace")
    try:
        dialect: Any = csv.Sniffer().sniff(text[:20000], delimiters=",;\t|")
    except csv.Error:
        dialect = csv.excel
    reader = csv.reader(io.StringIO(text, newline=""), dialect)
    return _parse_rows(next(reader, None), (tuple(r) for r in reader), month)


def parse_file(path: str | Path, today: date, month_name: str | None = None) -> ParseResult:
    """.csv / .txt -> parse_csv, anything else -> parse_workbook."""
    if Path(path).suffix.lower() in (".csv", ".txt"):
        return parse_csv(path, today, month_name)
    return parse_workbook(path, today, month_name)


def _parse_row(row_no: int, raw: tuple, cols: _Columns, month: TargetMonth, result: ParseResult) -> ManMonthRow | None:
    def cell(ix: int | None) -> Any:
        return raw[ix] if ix is not None and ix < len(raw) else None

    values: dict[str, Any] = {attr: _clean_text(cell(cols.fields.get(attr))) for attr in _TEXT_FIELDS}

    # Emails are matched case-insensitively elsewhere (users.email): store lower case.
    if values["email"] is not None:
        values["email"] = values["email"].lower()

    for required in _KEY_FIELDS:
        if values[required] is None:
            result.skipped.append(f"row {row_no}: blank {required.replace('_', ' ')}")
            return None

    # Every other column is descriptive: a bad value is blanked and reported
    # rather than losing an otherwise good row.
    bad: set[str] = set()
    for attr in sorted(_DATE_FIELDS):
        try:
            values[attr] = _clean_date(cell(cols.fields.get(attr)))
        except ValueError as exc:
            values[attr] = None
            bad.add(attr)
            result.warnings.append(f"row {row_no}: {FIELD_ALIASES[attr][0]} {exc} (left blank)")
    for attr in _DECIMAL_FIELDS:
        try:
            values[attr] = _clean_decimal(cell(cols.fields.get(attr)), "0.01")
        except ValueError as exc:
            values[attr] = None
            bad.add(attr)
            result.warnings.append(f"row {row_no}: {FIELD_ALIASES[attr][0]} {exc} (left blank)")

    if cols.month_ix is not None:
        # The month value is what the load is for, so an unreadable one drops the row.
        try:
            values["man_month"] = _clean_decimal(cell(cols.month_ix), "0.0001")
        except ValueError as exc:
            result.skipped.append(f"row {row_no}: month value {exc}")
            return None
    else:
        values["man_month"] = prorated_man_month(
            values["percentage_allocation"], values["allocation_start_date"], values["allocation_end_date"], month
        )
        if values["percentage_allocation"] is None and "percentage_allocation" not in bad:
            result.warnings.append(f"row {row_no}: blank percentage allocation (no man-month calculated)")

    # The start date is part of an allocation's identity: without one the row
    # still feeds the masters, but no allocation row can be made for it.
    if values["allocation_start_date"] is None and "allocation_start_date" not in bad:
        result.warnings.append(f"row {row_no}: blank allocation start date (no allocation row created)")

    extra = {name: text for ix, name in cols.extra if (text := _clean_text(cell(ix))) is not None}
    return ManMonthRow(source_row_no=row_no, extra=extra or None, **values)


# --- derivation -------------------------------------------------------------


def collapse_by_key(
    rows: Iterable[ManMonthRow], key_attr: str, attrs: tuple[str, ...]
) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, set]]]:
    """One record per key: each attribute takes its last non-blank value in file order.

    Also returns the keys whose attribute had more than one distinct non-blank
    value (e.g. an employee's name spelled two ways), for the run report.
    """
    merged: dict[str, dict[str, Any]] = {}
    seen: dict[str, dict[str, set]] = defaultdict(lambda: defaultdict(set))
    for row in rows:
        key = getattr(row, key_attr)
        record = merged.setdefault(key, {a: None for a in attrs})
        for attr in attrs:
            value = getattr(row, attr)
            if value is not None:
                record[attr] = value
                seen[key][attr].add(value)
    conflicts = {
        key: {a: vals for a, vals in per_attr.items() if len(vals) > 1}
        for key, per_attr in seen.items()
        if any(len(vals) > 1 for vals in per_attr.values())
    }
    return merged, conflicts


AllocationKey = tuple[str, str, date]  # (employee number, project number, allocation start date)


@dataclass
class CollapsedAllocation:
    percentage_allocation: Decimal | None = None
    allocation_end_date: date | None = None
    # Sum of the target month's value over the source rows behind this allocation
    # (normally exactly one). None = the report is blank for the month, so there is
    # no month allocation; an explicit 0 is kept.
    man_month: Decimal | None = None
    source_row_count: int = 0


def collapse_allocations(rows: Iterable[ManMonthRow]) -> dict[AllocationKey, CollapsedAllocation]:
    """One record per allocation period. Rows with no allocation start date are left out.

    Like the masters, each attribute takes its last non-blank value in file order.
    """
    merged: dict[AllocationKey, CollapsedAllocation] = {}
    for row in rows:
        if row.allocation_start_date is None:
            continue
        record = merged.setdefault(
            (row.employee_number, row.project_number, row.allocation_start_date), CollapsedAllocation()
        )
        record.source_row_count += 1
        for attr in ALLOCATION_ATTRS:
            value = getattr(row, attr)
            if value is not None:
                setattr(record, attr, value)
        if row.man_month is not None:
            record.man_month = (record.man_month or Decimal("0")) + row.man_month
    return merged


def _chunks(items: list, size: int = _CHUNK) -> Iterator[list]:
    for i in range(0, len(items), size):
        yield items[i : i + size]


# --- loading ----------------------------------------------------------------


@dataclass
class LoadSummary:
    run_id: uuid.UUID
    month: TargetMonth
    rows_read: int
    rows_loaded: int
    rows_skipped: int
    employees_inserted: int = 0
    employees_updated: int = 0
    projects_inserted: int = 0
    projects_updated: int = 0
    project_allocations_inserted: int = 0
    project_allocations_updated: int = 0
    allocations_written: int = 0  # month allocations
    allocations_removed: int = 0  # month allocations
    employee_conflicts: dict[str, dict[str, set]] = field(default_factory=dict)
    project_conflicts: dict[str, dict[str, set]] = field(default_factory=dict)
    # Project Geo value -> number of projects whose Region / GEO couldn't be resolved from it.
    unmapped_project_geos: dict[str, int] = field(default_factory=dict)


async def _resolve_project_regions(
    db: AsyncSession, projects: dict[str, dict[str, Any]]
) -> dict[str, int]:
    """Add `region_id` / `geo_id` to each collapsed project record, from its `project_geo`.

    "BCT US" resolves to the US region and that region's GEO. A project geo that
    matches no active region (or several) leaves both None - a None never
    overwrites a stored value on upsert. Returns the unresolved project geos with
    their project counts, for the run report.
    """
    regions = await load_active_regions(db)
    unmapped: dict[str, int] = defaultdict(int)
    for values in projects.values():
        matches = match_region(values.get("project_geo"), regions)
        if len(matches) == 1:
            values["region_id"] = matches[0].id
            values["geo_id"] = matches[0].geo_id
        else:
            values["region_id"] = values["geo_id"] = None
            if values.get("project_geo"):
                unmapped[values["project_geo"]] += 1
    return dict(unmapped)


async def _upsert_master(
    db: AsyncSession,
    model: type,
    key_attr: str,
    attrs: tuple[str, ...],
    collapsed: dict[str, dict[str, Any]],
    month_start: date,
    run_id: uuid.UUID,
    now: datetime,
) -> tuple[dict[str, uuid.UUID], int, int]:
    """Insert new masters and refresh existing ones. Returns (key -> id, inserted, updated).

    A blank value never overwrites a stored one, and a load of an older month
    can't clobber attributes from a newer one (it only widens first/last seen).
    """
    existing: dict[str, Any] = {}
    keys = list(collapsed)
    for chunk in _chunks(keys):
        found = await db.execute(select(model).where(getattr(model, key_attr).in_(chunk)))
        for obj in found.scalars():
            existing[getattr(obj, key_attr)] = obj

    ids: dict[str, uuid.UUID] = {}
    inserted = updated = 0
    for key, values in collapsed.items():
        obj = existing.get(key)
        if obj is None:
            obj = model(
                id=uuid.uuid4(),
                **{key_attr: key},
                **values,
                first_seen_month=month_start,
                last_seen_month=month_start,
                last_load_run_id=run_id,
                created_at=now,
                updated_at=now,
            )
            db.add(obj)
            inserted += 1
        else:
            obj.first_seen_month = min(obj.first_seen_month, month_start)
            if month_start >= obj.last_seen_month:
                changed = False
                for attr, value in values.items():
                    if value is not None and getattr(obj, attr) != value:
                        setattr(obj, attr, value)
                        changed = True
                obj.last_seen_month = month_start
                obj.last_load_run_id = run_id
                if changed:
                    obj.updated_at = now
                    updated += 1
        ids[key] = obj.id
    await db.flush()
    return ids, inserted, updated


async def _upsert_allocations(
    db: AsyncSession,
    collapsed: dict[AllocationKey, CollapsedAllocation],
    employee_ids: dict[str, uuid.UUID],
    project_ids: dict[str, uuid.UUID],
    month_start: date,
    run_id: uuid.UUID,
    now: datetime,
) -> tuple[dict[AllocationKey, uuid.UUID], int, int]:
    """Insert new allocation periods and refresh existing ones. Returns (key -> id, inserted, updated).

    Same rules as the masters: a blank value never overwrites a stored one and an
    older month can't clobber a newer one. Allocations missing from the file are
    left alone (history).
    """
    existing: dict[tuple[uuid.UUID, uuid.UUID, date], OracleProjectAllocation] = {}
    for chunk in _chunks(list({employee_ids[emp] for emp, _, _ in collapsed})):
        found = await db.execute(
            select(OracleProjectAllocation).where(OracleProjectAllocation.employee_id.in_(chunk))
        )
        for obj in found.scalars():
            existing[(obj.employee_id, obj.project_id, obj.allocation_start_date)] = obj

    ids: dict[AllocationKey, uuid.UUID] = {}
    inserted = updated = 0
    for key, record in collapsed.items():
        emp, proj, start = key
        db_key = (employee_ids[emp], project_ids[proj], start)
        values = {attr: getattr(record, attr) for attr in ALLOCATION_ATTRS}
        obj = existing.get(db_key)
        if obj is None:
            obj = OracleProjectAllocation(
                id=uuid.uuid4(),
                employee_id=db_key[0],
                project_id=db_key[1],
                allocation_start_date=start,
                **values,
                first_seen_month=month_start,
                last_seen_month=month_start,
                last_load_run_id=run_id,
                created_at=now,
                updated_at=now,
            )
            db.add(obj)
            inserted += 1
        else:
            obj.first_seen_month = min(obj.first_seen_month, month_start)
            if month_start >= obj.last_seen_month:
                changed = False
                for attr, value in values.items():
                    if value is not None and getattr(obj, attr) != value:
                        setattr(obj, attr, value)
                        changed = True
                obj.last_seen_month = month_start
                obj.last_load_run_id = run_id
                if changed:
                    obj.updated_at = now
                    updated += 1
        ids[key] = obj.id
    await db.flush()
    return ids, inserted, updated


async def latest_success_is(db: AsyncSession, month_start: date, source_name: str, checksum: str) -> bool:
    """True when the most recent successful load of this month (from any source)
    was `source_name` with this exact file - the scheduled FTP run then has
    nothing new to load. A later manual .xlsx load of the month makes it False,
    so the next FTP run reloads."""
    latest = (
        await db.execute(
            select(IntegrationLoadRun)
            .where(IntegrationLoadRun.month_start == month_start, IntegrationLoadRun.status == "SUCCESS")
            .order_by(IntegrationLoadRun.started_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    return latest is not None and latest.source_name == source_name and latest.source_checksum == checksum


async def load_man_month(
    db: AsyncSession,
    parsed: ParseResult,
    source_file: str,
    *,
    source_name: str = SOURCE_NAME,
    source_checksum: str | None = None,
    source_modified_at: datetime | None = None,
) -> LoadSummary:
    """Write one parsed month. Flushes but never commits."""
    month = parsed.month
    now = datetime.now(UTC)
    run = IntegrationLoadRun(
        id=uuid.uuid4(),
        source_name=source_name,
        source_file=source_file,
        source_checksum=source_checksum,
        source_modified_at=source_modified_at,
        man_month_basis=parsed.man_month_basis,
        month=month.label,
        month_start=month.month_start,
        status="SUCCESS",
        rows_read=parsed.rows_read,
        rows_loaded=len(parsed.rows),
        rows_skipped=len(parsed.skipped),
        employees_inserted=0,
        employees_updated=0,
        projects_inserted=0,
        projects_updated=0,
        project_allocations_inserted=0,
        project_allocations_updated=0,
        allocations_written=0,
        allocations_removed=0,
        started_at=now,
    )
    db.add(run)
    await db.flush()

    # 1. Base table: replace this month's rows (re-running a month is safe; other
    #    months stay as history).
    await db.execute(delete(IntegrationManMonth).where(IntegrationManMonth.month_start == month.month_start))
    base_rows = [
        {
            "id": uuid.uuid4(),
            "load_run_id": run.id,
            "source_row_no": r.source_row_no,
            "month": month.label,
            "month_start": month.month_start,
            "man_month": r.man_month,
            "employee_geo": r.employee_geo,
            "operating_unit": r.operating_unit,
            "account_name": r.account_name,
            "employee_number": r.employee_number,
            "name": r.name,
            "email": r.email,
            "employment_type": r.employment_type,
            "designation": r.designation,
            "grade": r.grade,
            "department": r.department,
            "doj": r.doj,
            "termination_date": r.termination_date,
            "location": r.location,
            "project_number": r.project_number,
            "project_name": r.project_name,
            "project_type": r.project_type,
            "project_ou": r.project_ou,
            "project_geo": r.project_geo,
            "project_start_date": r.project_start_date,
            "project_end_date": r.project_end_date,
            "project_sbu_code": r.project_sbu_code,
            "project_sbu_name": r.project_sbu_name,
            "project_practice": r.project_practice,
            "role": r.role,
            "percentage_allocation": r.percentage_allocation,
            "allocation_start_date": r.allocation_start_date,
            "allocation_end_date": r.allocation_end_date,
            "extra_columns": r.extra,
            "created_at": now,
        }
        for r in parsed.rows
    ]
    for chunk in _chunks(base_rows, 200):
        await db.execute(insert(IntegrationManMonth), chunk)

    summary = LoadSummary(
        run_id=run.id,
        month=month,
        rows_read=parsed.rows_read,
        rows_loaded=len(parsed.rows),
        rows_skipped=len(parsed.skipped),
    )

    # 2. Masters.
    employees, summary.employee_conflicts = collapse_by_key(parsed.rows, "employee_number", EMPLOYEE_ATTRS)
    projects, summary.project_conflicts = collapse_by_key(parsed.rows, "project_number", PROJECT_ATTRS)
    summary.unmapped_project_geos = await _resolve_project_regions(db, projects)
    employee_ids, summary.employees_inserted, summary.employees_updated = await _upsert_master(
        db, OracleEmployeeMaster, "employee_number", EMPLOYEE_ATTRS, employees, month.month_start, run.id, now
    )
    project_ids, summary.projects_inserted, summary.projects_updated = await _upsert_master(
        db, OracleProjectMaster, "project_number", PROJECT_ATTRS, projects, month.month_start, run.id, now
    )

    # 3. Allocation periods: upserted; ones missing from the file stay as history.
    collapsed = collapse_allocations(parsed.rows)
    allocation_ids, summary.project_allocations_inserted, summary.project_allocations_updated = (
        await _upsert_allocations(db, collapsed, employee_ids, project_ids, month.month_start, run.id, now)
    )

    # 4. Month allocations: this month's set is replaced wholesale, so an
    #    allocation that has dropped out of the file (or gone blank for the
    #    month) also drops out of the table.
    removed = await db.execute(
        delete(OracleProjectMonthAllocation).where(OracleProjectMonthAllocation.month_start == month.month_start)
    )
    summary.allocations_removed = removed.rowcount or 0
    month_allocations = [
        {
            "id": uuid.uuid4(),
            "allocation_id": allocation_ids[key],
            "employee_id": employee_ids[key[0]],
            "project_id": project_ids[key[1]],
            "month": month.label,
            "month_start": month.month_start,
            "man_month": record.man_month,
            "last_load_run_id": run.id,
            "created_at": now,
            "updated_at": now,
        }
        for key, record in collapsed.items()
        if record.man_month is not None
    ]
    for chunk in _chunks(month_allocations, 200):
        await db.execute(insert(OracleProjectMonthAllocation), chunk)
    summary.allocations_written = len(month_allocations)

    run.employees_inserted = summary.employees_inserted
    run.employees_updated = summary.employees_updated
    run.projects_inserted = summary.projects_inserted
    run.projects_updated = summary.projects_updated
    run.project_allocations_inserted = summary.project_allocations_inserted
    run.project_allocations_updated = summary.project_allocations_updated
    run.allocations_written = summary.allocations_written
    run.allocations_removed = summary.allocations_removed
    run.finished_at = datetime.now(UTC)
    await db.flush()
    return summary


async def record_failed_run(
    db: AsyncSession,
    month: TargetMonth,
    source_file: str,
    error: str,
    *,
    source_name: str = SOURCE_NAME,
    source_checksum: str | None = None,
    source_modified_at: datetime | None = None,
) -> None:
    """Persist a FAILED run row (the failed load itself was rolled back). Commits."""
    now = datetime.now(UTC)
    db.add(
        IntegrationLoadRun(
            id=uuid.uuid4(),
            source_name=source_name,
            source_checksum=source_checksum,
            source_modified_at=source_modified_at,
            source_file=source_file,
            month=month.label,
            month_start=month.month_start,
            status="FAILED",
            rows_read=0,
            rows_loaded=0,
            rows_skipped=0,
            employees_inserted=0,
            employees_updated=0,
            projects_inserted=0,
            projects_updated=0,
            project_allocations_inserted=0,
            project_allocations_updated=0,
            allocations_written=0,
            allocations_removed=0,
            error=error[:2000],
            started_at=now,
            finished_at=now,
        )
    )
    await db.commit()
