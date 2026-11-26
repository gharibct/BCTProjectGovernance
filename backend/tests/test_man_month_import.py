import csv
import uuid
from datetime import UTC, date, datetime
from decimal import Decimal

import openpyxl
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.db import Base
from app.models.oracle_man_month import (
    IntegrationLoadRun,
    IntegrationManMonth,
    OracleEmployeeMaster,
    OracleProjectAllocation,
    OracleProjectMaster,
    OracleProjectMonthAllocation,
)
from app.models.reference_data import Geo, Region
from app.services.man_month_import import (
    BASIS_CALCULATED,
    FTP_SOURCE_NAME,
    ManMonthFileError,
    ManMonthRow,
    collapse_allocations,
    collapse_by_key,
    _clean_date,
    latest_success_is,
    load_man_month,
    parse_file,
    parse_workbook,
    prorated_man_month,
    record_failed_run,
    resolve_target_month,
)

HEADERS = [
    "Employee Geo", "Operating Unit", "Account",
    "Employee Number", "Name", "Employment Type", "Designation", "Grade", "Department",
    "Role",
    "Project Number", "Project Name", "Project Type", "Project OU", "Project Geo",
    "Project Start Date", "Project End Date", "Project SBU Code", "Project SBU Name", "Project Practice",
    "Percentage Allocation", "Allocation Start Date", "Allocation End Date",
    "DOJ", "Termination Date", "Location",
    "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC", "JAN", "FEB", "MAR",
]  # fmt: skip


def _row(
    emp, name, proj, aug, *, pname=None, grade="G2", alloc_start=date(2026, 8, 2),
    alloc_end=date(2027, 3, 31), pct="100", termination=None, account="Acme", pgeo="BCT US",
):  # fmt: skip
    d = date(2026, 1, 1)
    return [
        "BCT INDIA", "BCT Consulting", account,
        emp, name, "Regular", "Engineer", grade, "COE",
        "Team Member",
        proj, pname or f"Project {proj}", "T&M", "BCT Digital", pgeo,
        d, date(2027, 3, 31), "236", "SBU - KPO", "COE - KPO",
        pct, alloc_start, alloc_end,
        date(2025, 9, 8), termination, "Chennai",
        None, None, None, None, aug, 1, 1, 1, 1, 1, 1, 1,
    ]  # fmt: skip


def _write(path, rows, headers=HEADERS):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(headers)
    for r in rows:
        ws.append(r)
    wb.save(path)
    return path


@pytest.fixture
async def db():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:")
    tables = [
        Geo.__table__,
        Region.__table__,
        IntegrationLoadRun.__table__,
        IntegrationManMonth.__table__,
        OracleEmployeeMaster.__table__,
        OracleProjectMaster.__table__,
        OracleProjectAllocation.__table__,
        OracleProjectMonthAllocation.__table__,
    ]
    async with engine.begin() as conn:
        await conn.run_sync(lambda c: Base.metadata.create_all(c, tables=tables))
    async with async_sessionmaker(engine, expire_on_commit=False)() as session:
        yield session
    await engine.dispose()


async def _count(db, model):
    return (await db.execute(select(func.count()).select_from(model))).scalar_one()


async def _load(db, tmp_path, rows, today=date(2026, 9, 24), name="f.xlsx"):
    parsed = parse_workbook(_write(tmp_path / name, rows), today)
    return await load_man_month(db, parsed, name)


# --- month rule -------------------------------------------------------------


@pytest.mark.parametrize(
    ("today", "column", "label", "month_start"),
    [
        (date(2026, 9, 24), "AUG", "Aug-26", date(2026, 8, 1)),
        (date(2026, 9, 1), "AUG", "Aug-26", date(2026, 8, 1)),
        (date(2027, 1, 15), "DEC", "Dec-26", date(2026, 12, 1)),  # January -> previous year's December
        (date(2026, 4, 30), "MAR", "Mar-26", date(2026, 3, 1)),
        (date(2026, 3, 31), "FEB", "Feb-26", date(2026, 2, 1)),
    ],
)
def test_target_month_is_the_previous_calendar_month(today, column, label, month_start):
    m = resolve_target_month(today)
    assert (m.column, m.label, m.month_start) == (column, label, month_start)


@pytest.mark.parametrize(
    ("today", "name", "label", "month_start"),
    [
        (date(2026, 9, 24), "APR", "Apr-26", date(2026, 4, 1)),
        (date(2026, 9, 24), "may", "May-26", date(2026, 5, 1)),  # case-insensitive
        (date(2026, 9, 24), "SEP", "Sep-26", date(2026, 9, 1)),
        (date(2026, 9, 24), "OCT", "Oct-25", date(2025, 10, 1)),  # not yet reached this year
        (date(2026, 1, 10), "DEC", "Dec-25", date(2025, 12, 1)),
    ],
)
def test_named_month_overrides_the_default(today, name, label, month_start):
    m = resolve_target_month(today, name)
    assert (m.column, m.label, m.month_start) == (name.upper(), label, month_start)


def test_named_month_must_be_a_three_letter_month():
    with pytest.raises(ValueError):
        resolve_target_month(date(2026, 9, 24), "AUGUST")


def test_parse_reads_the_named_month_column(tmp_path):
    path = _write(tmp_path / "f.xlsx", [_row("100", "A", "P1", 0.84)])
    parsed = parse_workbook(path, date(2026, 9, 24), "SEP")
    assert parsed.month.label == "Sep-26"
    assert parsed.rows[0].man_month == Decimal("1")


# --- parsing ----------------------------------------------------------------


def test_parse_picks_only_the_previous_month_column(tmp_path):
    path = _write(tmp_path / "f.xlsx", [_row("100", "A", "P1", 0.84)])
    parsed = parse_workbook(path, date(2026, 9, 24))
    assert parsed.month.label == "Aug-26"
    assert parsed.rows[0].man_month == Decimal("0.8400")  # AUG, not the SEP value of 1
    assert parsed.rows[0].percentage_allocation == Decimal("100.00")


def test_parse_reads_the_employee_and_project_columns(tmp_path):
    path = _write(tmp_path / "f.xlsx", [_row("100", "A", "P1", 1, termination=date(2026, 9, 30))])
    row = parse_workbook(path, date(2026, 9, 24)).rows[0]
    assert (row.employee_geo, row.operating_unit, row.location) == ("BCT INDIA", "BCT Consulting", "Chennai")
    assert (row.doj, row.termination_date) == (date(2025, 9, 8), date(2026, 9, 30))
    assert (row.account_name, row.project_ou) == ("Acme", "BCT Digital")
    assert (row.project_sbu_code, row.project_sbu_name, row.project_practice) == ("236", "SBU - KPO", "COE - KPO")


def test_parse_keeps_numeric_ids_as_text_and_blank_month_as_none(tmp_path):
    path = _write(tmp_path / "f.xlsx", [_row(150562.0, "A", 52047, None)])
    row = parse_workbook(path, date(2026, 9, 24)).rows[0]
    assert (row.employee_number, row.project_number) == ("150562", "52047")
    assert row.man_month is None


def test_parse_skips_rows_missing_a_key_and_reports_them(tmp_path):
    path = _write(tmp_path / "f.xlsx", [_row(None, "A", "P1", 1), _row("2", "B", None, 1), _row("3", "C", "P1", 1)])
    parsed = parse_workbook(path, date(2026, 9, 24))
    assert [r.employee_number for r in parsed.rows] == ["3"]
    assert parsed.rows_read == 3 and len(parsed.skipped) == 2


def test_parse_blanks_a_bad_optional_value_but_skips_a_bad_month_value(tmp_path):
    bad_date = _row("1", "A", "P1", 1)
    bad_date[HEADERS.index("Allocation Start Date")] = "not a date"
    bad_month = _row("2", "B", "P1", "n/a")
    parsed = parse_workbook(_write(tmp_path / "f.xlsx", [bad_date, bad_month]), date(2026, 9, 24))
    assert [r.employee_number for r in parsed.rows] == ["1"]
    assert parsed.rows[0].allocation_start_date is None
    assert len(parsed.warnings) == 1 and len(parsed.skipped) == 1  # one warning per row, not two


def test_parse_warns_when_the_allocation_start_date_is_blank(tmp_path):
    parsed = parse_workbook(_write(tmp_path / "f.xlsx", [_row("1", "A", "P1", 1, alloc_start=None)]), date(2026, 9, 24))
    assert len(parsed.rows) == 1
    assert len(parsed.warnings) == 1 and "allocation start date" in parsed.warnings[0]


def test_parse_calculates_the_month_when_the_file_has_no_month_column(tmp_path):
    rows = [_row("1", "A", "P1", None, alloc_start=date(2026, 8, 17), pct="50")]
    path = _write(tmp_path / "f.xlsx", [r[:-12] for r in rows], headers=HEADERS[:-12])
    parsed = parse_workbook(path, date(2026, 9, 24))
    assert parsed.man_month_basis == BASIS_CALCULATED
    assert parsed.rows[0].man_month == Decimal("0.24")  # 50% x 15 of 31 days


def test_parse_rejects_a_file_with_neither_the_month_column_nor_a_percentage(tmp_path):
    headers = [h for h in HEADERS if h not in ("AUG", "Percentage Allocation")]
    with pytest.raises(ManMonthFileError, match="aug"):
        parse_workbook(_write(tmp_path / "f.xlsx", [], headers=headers), date(2026, 9, 24))


@pytest.mark.parametrize("header", ["Employee Number", "Project Number", "Project Name", "Allocation Start Date"])
def test_parse_rejects_a_file_missing_a_required_column(tmp_path, header):
    path = _write(tmp_path / "f.xlsx", [], headers=[h for h in HEADERS if h != header])
    with pytest.raises(ManMonthFileError, match=header.lower()):
        parse_workbook(path, date(2026, 9, 24))


@pytest.mark.parametrize("header", ["Account", "DOJ", "Project SBU Code"])
def test_parse_tolerates_a_missing_optional_column_and_reports_it(tmp_path, header):
    ix = HEADERS.index(header)
    row = _row("1", "A", "P1", 1)
    path = _write(tmp_path / "f.xlsx", [row[:ix] + row[ix + 1 :]], headers=HEADERS[:ix] + HEADERS[ix + 1 :])
    parsed = parse_workbook(path, date(2026, 9, 24))
    assert len(parsed.rows) == 1
    assert header.lower() in parsed.missing_columns


# --- CSV feed (FTP) ---------------------------------------------------------

CSV_HEADERS = [
    "EMP_GEO", "OU", "CUSTOMER", "EMPLOYEE_NUMBER", "NAME", "EMAIL_ADDRESS", "EMPLOYEEMENT_TYPE",
    "DESIGNATION", "GRADE", "DEPARTMENT", "OTL_STATUS", "ROLE", "PROJECT_NUMBER", "PROJECT_NAME",
    "PROJECT_TYPE", "BILLABILITY_TYPE", "PROJECT_OU", "PROJECT_GEO", "PROJECT_START_DATE",
    "PROJECT_END_DATE", "PROJECT_SBU_CODE", "PROJECT_SBU", "PARENT_PROJECT", "PARENT_SBU",
    "PROJECT_PRACTICE", "DEPLOYEMENT_CATEGORY", "PERCENTAGE_ALLOCATION", "ALLOCATION_START_DATE",
    "ALLOCATION_END_DATE", "DOJ", "LWD", "OTL_APPROVER_ID", "OTL_APPROVER", "CALENDAR_ID", "LOCATION",
]  # fmt: skip


def _csv_row(emp, proj, *, pct="100", start="02-08-26", end="31-03-27", email="a@x.com", lwd=""):
    return [
        "BCT INDIA", "BCT Consulting", "Acme", emp, f"Emp {emp}", email, "Regular",
        "Engineer", "G2", "COE", "YES", "Developer", proj, f"Project {proj}",
        "T&M", "BILLABLE", "BCT Digital", "BCT US", "01-01-24",
        "31-03-27", "236", "SBU - KPO", "", "",
        "COE - KPO", "Project Deployed", pct, start,
        end, "16-09-24", lwd, "9", "Boss", "CALID1", "Chennai",
    ]  # fmt: skip


def _write_csv(path, rows, headers=CSV_HEADERS):
    with open(path, "w", newline="", encoding="utf-8") as f:
        csv.writer(f).writerows([headers, *rows])
    return path


def test_csv_maps_renamed_columns_and_reads_day_first_dates(tmp_path):
    path = _write_csv(tmp_path / "f.csv", [_csv_row("150562", "P1", lwd="19-06-26")])
    parsed = parse_file(path, date(2026, 9, 24))
    row = parsed.rows[0]
    assert parsed.man_month_basis == BASIS_CALCULATED
    assert (row.employee_number, row.account_name, row.employment_type, row.project_sbu_name) == (
        "150562", "Acme", "Regular", "SBU - KPO",
    )  # fmt: skip
    assert row.doj == date(2024, 9, 16) and row.termination_date == date(2026, 6, 19)
    assert row.allocation_start_date == date(2026, 8, 2) and row.percentage_allocation == Decimal("100.00")
    assert row.man_month == Decimal("0.97")  # 30 of 31 August days
    assert parsed.missing_columns == []


def test_csv_maps_email_lower_case(tmp_path):
    parsed = parse_file(_write_csv(tmp_path / "f.csv", [_csv_row("1", "P1", email=" A.B@X.com ")]), date(2026, 9, 24))
    assert parsed.rows[0].email == "a.b@x.com"


def test_csv_keeps_unmapped_columns_per_row(tmp_path):
    parsed = parse_file(_write_csv(tmp_path / "f.csv", [_csv_row("1", "P1")]), date(2026, 9, 24))
    assert "CALENDAR_ID" in parsed.unmapped_columns and "EMAIL_ADDRESS" not in parsed.unmapped_columns
    extra = parsed.rows[0].extra
    assert extra["OTL_STATUS"] == "YES" and "EMAIL_ADDRESS" not in extra
    assert "PARENT_PROJECT" not in extra  # blank values are left out


def test_csv_skips_an_exact_duplicate_row_but_keeps_a_second_allocation(tmp_path):
    rows = [_csv_row("1", "P1"), _csv_row("1", "P1"), _csv_row("1", "P1", pct="20", start="01-08-26")]
    parsed = parse_file(_write_csv(tmp_path / "f.csv", rows), date(2026, 9, 24))
    assert len(parsed.rows) == 2
    assert parsed.skipped == ["row 3: exact duplicate of an earlier row"]


def test_csv_accepts_semicolons_a_bom_and_a_new_unknown_column(tmp_path):
    path = tmp_path / "f.csv"
    headers = [*CSV_HEADERS, "SOMETHING_NEW"]
    with open(path, "w", newline="", encoding="utf-8-sig") as f:
        csv.writer(f, delimiter=";").writerows([headers, [*_csv_row("1", "P1"), "v"]])
    parsed = parse_file(path, date(2026, 9, 24))
    assert parsed.rows[0].employee_number == "1"
    assert parsed.rows[0].extra["SOMETHING_NEW"] == "v"


@pytest.mark.parametrize(
    ("pct", "start", "end", "expected"),
    [
        ("100", date(2026, 1, 1), None, Decimal("1.00")),  # open-ended, whole month
        ("100", date(2026, 8, 17), None, Decimal("0.48")),  # 15 of 31 days
        ("100", date(2026, 7, 1), date(2026, 8, 10), Decimal("0.32")),  # ends 10 Aug
        ("2", date(2026, 8, 10), date(2027, 3, 31), Decimal("0.01")),
        ("100", date(2026, 9, 1), None, None),  # starts after the month
        ("100", date(2026, 1, 1), date(2026, 7, 31), None),  # ended before the month
        (None, date(2026, 1, 1), None, None),
    ],
)
def test_prorated_man_month(pct, start, end, expected):
    month = resolve_target_month(date(2026, 9, 24))
    assert prorated_man_month(Decimal(pct) if pct else None, start, end, month) == expected


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("16-09-24", date(2024, 9, 16)),
        ("16-09-2024", date(2024, 9, 16)),
        ("16/09/2024", date(2024, 9, 16)),
        ("01-APR-26", date(2026, 4, 1)),
        ("2026-04-01", date(2026, 4, 1)),
        ("2026-04-01 00:00:00", date(2026, 4, 1)),
        ("16-09-2024 10:30", date(2024, 9, 16)),
    ],
)
def test_text_dates_in_the_feed_formats(text, expected):
    assert _clean_date(text) == expected


async def test_csv_load_writes_calculated_month_allocations_and_extra_columns(db, tmp_path):
    rows = [_csv_row("1", "P1"), _csv_row("2", "P1", start="01-10-26")]
    parsed = parse_file(_write_csv(tmp_path / "f.csv", rows), date(2026, 9, 24))
    summary = await load_man_month(db, parsed, "f.csv", source_name=FTP_SOURCE_NAME, source_checksum="abc")
    assert summary.allocations_written == 1  # employee 2 starts in October: no August value
    assert summary.project_allocations_inserted == 2
    run = (await db.execute(select(IntegrationLoadRun))).scalar_one()
    assert (run.source_name, run.source_checksum, run.man_month_basis) == (FTP_SOURCE_NAME, "abc", BASIS_CALCULATED)
    base = (
        await db.execute(select(IntegrationManMonth).where(IntegrationManMonth.employee_number == "1"))
    ).scalar_one()
    assert base.email == "a@x.com" and base.extra_columns["OTL_STATUS"] == "YES"
    employee = (
        await db.execute(select(OracleEmployeeMaster).where(OracleEmployeeMaster.employee_number == "1"))
    ).scalar_one()
    assert employee.email == "a@x.com"


async def test_latest_success_is_matches_only_the_same_source_and_file(db, tmp_path):
    month = resolve_target_month(date(2026, 9, 24))
    parsed = parse_file(_write_csv(tmp_path / "f.csv", [_csv_row("1", "P1")]), date(2026, 9, 24))
    assert not await latest_success_is(db, month.month_start, FTP_SOURCE_NAME, "abc")
    await load_man_month(db, parsed, "f.csv", source_name=FTP_SOURCE_NAME, source_checksum="abc")
    assert await latest_success_is(db, month.month_start, FTP_SOURCE_NAME, "abc")
    assert not await latest_success_is(db, month.month_start, FTP_SOURCE_NAME, "changed")
    # A later manual .xlsx load of the month means the next FTP run must reload.
    await _load(db, tmp_path, [_row("1", "A", "P1", 1)])
    assert not await latest_success_is(db, month.month_start, FTP_SOURCE_NAME, "abc")


# --- derivation -------------------------------------------------------------


def test_collapse_takes_last_non_blank_and_reports_conflicts():
    rows = [
        ManMonthRow(1, "E1", "P1", "N", name="Mr. Harish Elati", grade="G2"),
        ManMonthRow(2, "E1", "P2", "N", name="Harish Elati", grade=None),
        ManMonthRow(3, "E1", "P3", "N", name=None),
    ]
    merged, conflicts = collapse_by_key(rows, "employee_number", ("name", "grade"))
    assert merged["E1"] == {"name": "Harish Elati", "grade": "G2"}
    assert conflicts == {"E1": {"name": {"Mr. Harish Elati", "Harish Elati"}}}


def test_allocations_are_keyed_by_start_date_skip_rows_without_one_and_keep_zero():
    aug2, feb2 = date(2026, 8, 2), date(2026, 2, 2)
    rows = [
        ManMonthRow(1, "E1", "P1", "N", man_month=Decimal("0.97"), allocation_start_date=aug2),
        ManMonthRow(2, "E1", "P1", "N", man_month=Decimal("0.03"), allocation_start_date=feb2),
        ManMonthRow(3, "E1", "P2", "N", man_month=None, allocation_start_date=aug2),
        ManMonthRow(4, "E2", "P1", "N", man_month=Decimal("0"), allocation_start_date=aug2),
        ManMonthRow(5, "E3", "P1", "N", man_month=Decimal("1"), allocation_start_date=None),
    ]
    merged = collapse_allocations(rows)
    assert {k: v.man_month for k, v in merged.items()} == {
        ("E1", "P1", aug2): Decimal("0.97"),
        ("E1", "P1", feb2): Decimal("0.03"),  # the split stays attributable to its own period
        ("E1", "P2", aug2): None,
        ("E2", "P1", aug2): Decimal("0"),
    }


def test_allocation_takes_last_non_blank_end_date_and_percentage():
    start = date(2026, 8, 2)
    rows = [
        ManMonthRow(1, "E1", "P1", "N", allocation_start_date=start, percentage_allocation=Decimal("50"),
                    allocation_end_date=date(2026, 12, 31)),
        ManMonthRow(2, "E1", "P1", "N", allocation_start_date=start),
    ]  # fmt: skip
    record = collapse_allocations(rows)[("E1", "P1", start)]
    assert (record.percentage_allocation, record.allocation_end_date) == (Decimal("50"), date(2026, 12, 31))
    assert record.source_row_count == 2


# --- load -------------------------------------------------------------------


async def test_load_populates_all_four_tables_and_the_base_table(db, tmp_path):
    rows = [
        _row("100", "Mr. A", "P1", 0.97),
        _row("100", "Mr. A", "P1", 0.03, alloc_start=date(2026, 2, 2), alloc_end=date(2026, 8, 1)),  # same pair, earlier period
        _row("100", "Mr. A", "P2", None),  # no value this month -> allocation but no month allocation
        _row("200", "B", "P1", 1, termination=date(2026, 12, 31)),
    ]
    summary = await _load(db, tmp_path, rows)

    assert (summary.employees_inserted, summary.projects_inserted) == (2, 2)
    assert summary.project_allocations_inserted == 4
    assert summary.allocations_written == 3
    assert await _count(db, IntegrationManMonth) == 4  # every source row is kept
    base = (await db.execute(select(IntegrationManMonth).limit(1))).scalar_one()
    assert (base.month, base.month_start) == ("Aug-26", date(2026, 8, 1))
    assert (base.account_name, base.location, base.project_sbu_name) == ("Acme", "Chennai", "SBU - KPO")

    emp = (await db.execute(select(OracleEmployeeMaster).where(OracleEmployeeMaster.employee_number == "200"))).scalar_one()
    assert (emp.employee_geo, emp.operating_unit, emp.location) == ("BCT INDIA", "BCT Consulting", "Chennai")
    assert (emp.doj, emp.termination_date) == (date(2025, 9, 8), date(2026, 12, 31))
    proj = (await db.execute(select(OracleProjectMaster).where(OracleProjectMaster.project_number == "P1"))).scalar_one()
    assert (proj.account_name, proj.project_ou, proj.project_sbu_code, proj.project_practice) == (
        "Acme", "BCT Digital", "236", "COE - KPO",
    )  # fmt: skip

    allocs = (
        await db.execute(
            select(OracleProjectAllocation, OracleEmployeeMaster.employee_number, OracleProjectMaster.project_number)
            .join(OracleEmployeeMaster, OracleEmployeeMaster.id == OracleProjectAllocation.employee_id)
            .join(OracleProjectMaster, OracleProjectMaster.id == OracleProjectAllocation.project_id)
        )
    ).all()
    by_key = {(e, p, a.allocation_start_date): a for a, e, p in allocs}
    aug = by_key[("100", "P1", date(2026, 8, 2))]
    assert (aug.percentage_allocation, aug.allocation_end_date) == (Decimal("100.00"), date(2027, 3, 31))
    assert by_key[("100", "P1", date(2026, 2, 2))].allocation_end_date == date(2026, 8, 1)
    assert ("100", "P2", date(2026, 8, 2)) in by_key

    # Each month allocation hangs off its own allocation period.
    months = {
        m.allocation_id: m.man_month for m in (await db.execute(select(OracleProjectMonthAllocation))).scalars()
    }
    assert months[aug.id] == Decimal("0.9700")
    assert months[by_key[("100", "P1", date(2026, 2, 2))].id] == Decimal("0.0300")
    assert by_key[("100", "P2", date(2026, 8, 2))].id not in months


async def test_reloading_the_same_month_is_idempotent(db, tmp_path):
    rows = [_row("100", "A", "P1", 1), _row("200", "B", "P1", 1)]
    await _load(db, tmp_path, rows)
    second = await _load(db, tmp_path, rows)

    assert (second.employees_inserted, second.employees_updated) == (0, 0)
    assert (second.project_allocations_inserted, second.project_allocations_updated) == (0, 0)
    assert second.allocations_removed == 2 and second.allocations_written == 2
    assert await _count(db, IntegrationManMonth) == 2
    assert await _count(db, OracleEmployeeMaster) == 2
    assert await _count(db, OracleProjectAllocation) == 2
    assert await _count(db, OracleProjectMonthAllocation) == 2
    assert await _count(db, IntegrationLoadRun) == 2  # one audit row per run


async def test_reload_updates_changed_attributes_and_keeps_vanished_allocations_as_history(db, tmp_path):
    await _load(db, tmp_path, [_row("100", "A", "P1", 1), _row("200", "B", "P1", 1)], name="a.xlsx")

    second_rows = [_row("100", "A", "P1", 1, grade="G3", pname="Renamed", alloc_end=date(2027, 9, 30), pct="50")]
    summary = await _load(db, tmp_path, second_rows, name="b.xlsx")

    assert (summary.employees_updated, summary.projects_updated) == (1, 1)
    assert (summary.project_allocations_inserted, summary.project_allocations_updated) == (0, 1)
    assert await _count(db, IntegrationManMonth) == 1
    emp = (await db.execute(select(OracleEmployeeMaster).where(OracleEmployeeMaster.employee_number == "100"))).scalar_one()
    proj = (await db.execute(select(OracleProjectMaster))).scalar_one()
    assert (emp.grade, proj.project_name) == ("G3", "Renamed")
    assert await _count(db, OracleEmployeeMaster) == 2  # 200 stays in the master (history)

    assert await _count(db, OracleProjectAllocation) == 2  # 200's allocation stays too
    changed = (
        await db.execute(
            select(OracleProjectAllocation)
            .join(OracleEmployeeMaster, OracleEmployeeMaster.id == OracleProjectAllocation.employee_id)
            .where(OracleEmployeeMaster.employee_number == "100")
        )
    ).scalar_one()
    assert (changed.allocation_end_date, changed.percentage_allocation) == (date(2027, 9, 30), Decimal("50.00"))
    assert await _count(db, OracleProjectMonthAllocation) == 1  # this month's set was replaced: only 100's is left


async def test_allocation_without_a_start_date_still_feeds_the_masters_but_gets_no_allocation(db, tmp_path):
    summary = await _load(db, tmp_path, [_row("100", "A", "P1", 1, alloc_start=None)])
    assert (summary.employees_inserted, summary.projects_inserted) == (1, 1)
    assert summary.project_allocations_inserted == 0 and summary.allocations_written == 0
    assert await _count(db, IntegrationManMonth) == 1
    assert await _count(db, OracleProjectAllocation) == 0


async def test_blank_value_does_not_overwrite_and_older_month_does_not_clobber(db, tmp_path):
    await _load(db, tmp_path, [_row("100", "New Name", "P1", 1, grade="G4", alloc_end=date(2028, 1, 31))],
                today=date(2026, 10, 5), name="s.xlsx")  # Sep-26  # fmt: skip

    aug_rows = [_row("100", "Old Name", "P1", 1, grade="G1", alloc_end=date(2027, 3, 31))]
    await _load(db, tmp_path, aug_rows, today=date(2026, 9, 5), name="a.xlsx")  # Aug-26, loaded later

    emp = (await db.execute(select(OracleEmployeeMaster))).scalar_one()
    assert (emp.name, emp.grade) == ("New Name", "G4")  # newer month's attributes win
    assert (emp.first_seen_month, emp.last_seen_month) == (date(2026, 8, 1), date(2026, 9, 1))
    alloc = (await db.execute(select(OracleProjectAllocation))).scalar_one()  # same period seen in both months
    assert alloc.allocation_end_date == date(2028, 1, 31)
    assert (alloc.first_seen_month, alloc.last_seen_month) == (date(2026, 8, 1), date(2026, 9, 1))
    assert await _count(db, OracleProjectMonthAllocation) == 2  # one per month


async def test_months_accumulate_in_the_base_table(db, tmp_path):
    rows = [_row("100", "A", "P1", 1)]
    await _load(db, tmp_path, rows, today=date(2026, 9, 5), name="1.xlsx")
    await _load(db, tmp_path, rows, today=date(2026, 10, 5), name="2.xlsx")
    assert await _count(db, IntegrationManMonth) == 2


async def test_record_failed_run_persists_a_failed_row(db):
    await record_failed_run(db, resolve_target_month(date(2026, 9, 24)), "f.xlsx", "boom")
    run = (await db.execute(select(IntegrationLoadRun))).scalar_one()
    assert (run.status, run.error, run.month) == ("FAILED", "boom", "Aug-26")


# --- region / geo -----------------------------------------------------------


async def _seed_regions(db):
    now = datetime.now(UTC)
    us_geo = Geo(id=uuid.uuid4(), code="US", name="United States", is_active=True, created_at=now, updated_at=now)
    mea_geo = Geo(id=uuid.uuid4(), code="MEA", name="Middle East", is_active=True, created_at=now, updated_at=now)
    db.add_all([us_geo, mea_geo])
    await db.flush()
    us = Region(id=uuid.uuid4(), geo_id=us_geo.id, code="US", name="United States", is_active=True, created_at=now, updated_at=now)
    oman = Region(id=uuid.uuid4(), geo_id=mea_geo.id, code="OMAN", name="Oman", is_active=True, created_at=now, updated_at=now)
    db.add_all([us, oman])
    await db.flush()
    return us, oman


async def _project(db, number):
    return (await db.execute(select(OracleProjectMaster).where(OracleProjectMaster.project_number == number))).scalar_one()


async def test_load_resolves_each_projects_region_and_geo_from_project_geo(db, tmp_path):
    us, oman = await _seed_regions(db)
    summary = await _load(
        db,
        tmp_path,
        [_row("1", "A", "P1", 1, pgeo="BCT US"), _row("2", "B", "P2", 1, pgeo="BCT OMAN")],
    )
    p1, p2 = await _project(db, "P1"), await _project(db, "P2")
    assert (p1.region_id, p1.geo_id) == (us.id, us.geo_id)
    assert (p2.region_id, p2.geo_id) == (oman.id, oman.geo_id)
    assert summary.unmapped_project_geos == {}


async def test_unmatched_project_geo_leaves_region_and_geo_blank_and_is_reported(db, tmp_path):
    await _seed_regions(db)
    summary = await _load(
        db,
        tmp_path,
        [_row("1", "A", "P1", 1, pgeo="BCT MARS"), _row("2", "B", "P2", 1, pgeo="BCT MARS"), _row("3", "C", "P3", 1, pgeo=None)],
    )
    for number in ("P1", "P2", "P3"):
        project = await _project(db, number)
        assert (project.region_id, project.geo_id) == (None, None)
    assert summary.unmapped_project_geos == {"BCT MARS": 2}  # a blank geo isn't "unmapped"


async def test_reload_fills_region_once_it_exists_and_a_blank_does_not_clear_it(db, tmp_path):
    await _load(db, tmp_path, [_row("1", "A", "P1", 1, pgeo="BCT US")], name="a.xlsx")
    assert (await _project(db, "P1")).region_id is None  # regions not set up yet

    us, _ = await _seed_regions(db)
    await _load(db, tmp_path, [_row("1", "A", "P1", 1, pgeo="BCT US")], name="b.xlsx")
    assert (await _project(db, "P1")).region_id == us.id

    await _load(db, tmp_path, [_row("1", "A", "P1", 1, pgeo=None)], name="c.xlsx")
    assert (await _project(db, "P1")).region_id == us.id


async def test_employee_master_endpoint_searches_and_filters(db, tmp_path):
    from fastapi import HTTPException

    from app.api.deps import PaginationParams
    from app.api.v1.endpoints import oracle_employees as api

    rows = [_csv_row("1", "P1", email="ann@x.com"), _csv_row("2", "P1", email="bob@y.com")]
    parsed = parse_file(_write_csv(tmp_path / "f.csv", rows), date(2026, 9, 24))
    await load_man_month(db, parsed, "f.csv", source_name=FTP_SOURCE_NAME)
    bob = (await db.execute(select(OracleEmployeeMaster).where(OracleEmployeeMaster.employee_number == "2"))).scalar_one()
    bob.location, bob.grade, bob.employee_geo = "Pune", "G3", "BCT US"
    await db.flush()

    async def find(search=None, location=None, employee_geo=None, grade=None):
        page = await api.list_employees(
            search=search, location=location, employee_geo=employee_geo, grade=grade,
            pagination=PaginationParams(skip=0, limit=50), db=db,
        )  # fmt: skip
        return [e.employee_number for e in page.items]

    assert await find() == ["1", "2"]
    assert await find(search="BOB@") == ["2"]
    assert await find(search="emp 1") == ["1"]
    assert await find(search="100%") == []  # % is literal, not a wildcard
    assert await find(search="g3") == ["2"]  # grade is in the free-text search
    assert await find(location="Chennai") == ["1"]
    assert await find(grade="G3", employee_geo="BCT US") == ["2"]
    assert await find(grade="G3", location="Chennai") == []

    options = await api.filter_options(db)
    assert options.locations == ["Chennai", "Pune"]
    assert options.grades == ["G2", "G3"]
    assert options.employee_geos == ["BCT INDIA", "BCT US"]

    ann = (await api.list_employees(
        search="ann", location=None, employee_geo=None, grade=None,
        pagination=PaginationParams(skip=0, limit=50), db=db,
    )).items[0]  # fmt: skip
    assert (await api.get_employee(ann.id, db)).email == "ann@x.com"
    with pytest.raises(HTTPException) as exc:
        await api.get_employee(uuid.uuid4(), db)
    assert exc.value.status_code == 404
