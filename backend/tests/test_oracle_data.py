"""Admin -> Integrations read-only screens (endpoints/oracle_data.py), over tables
filled by the real man-month importer in in-memory SQLite."""

from datetime import date

import pytest

from app.api.deps import PaginationParams
from app.api.v1.endpoints import oracle_data as ep
from tests.test_oracle_resource_allocation import _load, db  # noqa: F401  (db fixture)
from tests.test_man_month_import import _row

PAGE = PaginationParams(skip=0, limit=50)


@pytest.fixture
async def seeded(db, tmp_path):  # noqa: F811
    aug = [
        _row("100", "Anita Rao", "P1", 1),
        _row("200", "Bala Anand", "P2", 0.5, alloc_start=date(2026, 1, 1), alloc_end=date(2026, 3, 31)),
    ]
    await _load(db, tmp_path, aug, date(2026, 9, 24), "aug.xlsx")
    await _load(db, tmp_path, [_row("100", "Anita Rao", "P1", 1)], date(2026, 10, 5), "sep.xlsx")
    return db


async def test_projects_list_and_search(seeded):
    page = await ep.list_projects(None, None, None, None, PAGE, seeded)
    assert [p.project_number for p in page.items] == ["P1", "P2"]
    page = await ep.list_projects("p2", None, None, None, PAGE, seeded)
    assert page.total == 1 and page.items[0].project_number == "P2"


async def test_allocations_join_employee_and_project_and_filter_state(seeded):
    page = await ep.list_allocations(None, None, None, PAGE, seeded)
    assert {(a.employee_number, a.project_number) for a in page.items} == {("100", "P1"), ("200", "P2")}
    ended = await ep.list_allocations(None, None, "ended", PAGE, seeded)
    assert [a.employee_number for a in ended.items] == ["200"]
    active = await ep.list_allocations("anita", None, "active", PAGE, seeded)
    assert [a.employee_name for a in active.items] == ["Anita Rao"]


async def test_month_allocations_filter_by_month(seeded):
    options = await ep.month_allocation_filter_options(seeded)
    assert [m.month for m in options.months][:2] == ["Sep-26", "Aug-26"]
    sep = await ep.list_month_allocations(None, date(2026, 9, 1), None, None, PAGE, seeded)
    assert sep.total == 1 and sep.items[0].employee_number == "100"
    assert isinstance(sep.items[0].man_month, float)


async def test_feed_rows_by_month(seeded):
    aug = await ep.list_feed_rows(None, date(2026, 8, 1), None, None, PAGE, seeded)
    assert aug.total == 2
    everything = await ep.list_feed_rows(None, None, None, None, PAGE, seeded)
    assert everything.total == 3 and everything.items[0].month == "Sep-26"
