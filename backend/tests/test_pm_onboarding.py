"""Create Project -> "+ New Project Manager": /pm-onboarding and the PM
eligibility rule (services/pm_onboarding.py)."""

from datetime import date, timedelta
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.api.deps import get_current_user, get_db
from app.core.config import settings
from app.main import app
from app.models.oracle_man_month import OracleEmployeeMaster
from app.models.users import Role, User
from app.schemas.enums import RoleCode
from app.services.pm_onboarding import classify, pm_candidate_blocker

pytestmark = pytest.mark.asyncio

_PM_ROLE = SimpleNamespace(id=uuid4(), code=RoleCode.PROJECT_MANAGER, name="Project Manager")


def _employee(**overrides):
    defaults = dict(
        id=uuid4(),
        employee_number="E100",
        name="Ravi Kumar",
        email=" Ravi.Kumar@Example.com ",
        designation="Lead",
        department="Delivery",
        location="Chennai",
        termination_date=None,
    )
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


def _user(role, **overrides):
    defaults = dict(id=uuid4(), full_name="Ravi Kumar", email="ravi.kumar@example.com", is_active=True, role_id=role.id)
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


# --- classify / pm_candidate_blocker ---------------------------------------


async def test_classify_statuses():
    dev = SimpleNamespace(id=uuid4(), code=RoleCode.TEAM_MEMBER, name="Team Member")
    assert classify(_employee(), None, None) == {"status": "available"}
    assert classify(_employee(email="  "), None, None) == {"status": "no_email"}
    eligible = classify(_employee(), _user(_PM_ROLE), _PM_ROLE)
    assert eligible["status"] == "existing_eligible" and eligible["user_is_active"] is True
    blocked = classify(_employee(), _user(dev), dev)
    assert blocked == {**blocked, "status": "existing_blocked", "role_label": "Team Member"}


class _GetDB:
    def __init__(self, mapping):
        self._mapping = mapping

    async def get(self, model, pk):
        return self._mapping.get((model, pk))


async def test_pm_candidate_blocker():
    dev = SimpleNamespace(id=uuid4(), code=RoleCode.TEAM_MEMBER, name="Team Member")
    pm, inactive, developer = _user(_PM_ROLE), _user(_PM_ROLE, is_active=False), _user(dev)
    db = _GetDB(
        {
            (User, pm.id): pm,
            (User, inactive.id): inactive,
            (User, developer.id): developer,
            (Role, _PM_ROLE.id): _PM_ROLE,
            (Role, dev.id): dev,
        }
    )
    assert await pm_candidate_blocker(db, None) is None
    assert await pm_candidate_blocker(db, pm.id) is None
    assert "inactive" in await pm_candidate_blocker(db, inactive.id)
    assert "role" in await pm_candidate_blocker(db, developer.id)
    assert "does not exist" in await pm_candidate_blocker(db, uuid4())


# --- endpoints ---------------------------------------------------------------


class _Result:
    def __init__(self, rows):
        self._rows = rows

    def first(self):
        return self._rows[0] if self._rows else None

    def all(self):
        return self._rows

    def scalar_one_or_none(self):
        return self._rows[0] if self._rows else None


class _FakeDB:
    """Caller role for require_role; the employee via get(); execute() answers
    by what the statement selects."""

    def __init__(self, caller_role, employee=None, existing_user=None, employee_rows=()):
        self.caller_role = SimpleNamespace(id=uuid4(), code=caller_role, name=caller_role)
        self.employee = employee
        self.existing_user = existing_user
        self.employee_rows = list(employee_rows)
        self.added = []

    async def get(self, model, pk):
        if model is Role:
            return self.caller_role
        if model is OracleEmployeeMaster and self.employee is not None and self.employee.id == pk:
            return self.employee
        return None

    async def execute(self, stmt):
        sql = str(stmt)
        if "FROM oracle_employee_master" in sql:
            return _Result(self.employee_rows)
        if "roles.code =" in sql and "FROM roles" in sql and "users" not in sql:
            return _Result([_PM_ROLE])
        if "users" in sql:
            return _Result([self.existing_user] if self.existing_user is not None else [])
        return _Result([])

    def add(self, obj):
        self.added.append(obj)

    async def flush(self):
        pass

    async def refresh(self, obj):
        pass

    async def rollback(self):
        pass


@pytest.fixture
def use_db():
    def _apply(db):
        caller = SimpleNamespace(id=uuid4(), role_id=db.caller_role.id)
        app.dependency_overrides[get_current_user] = lambda: caller
        app.dependency_overrides[get_db] = lambda: db
        return {"X-API-Key": settings.api_key}

    yield _apply
    app.dependency_overrides.clear()


async def test_endpoints_reject_other_roles(client, use_db):
    for role in (RoleCode.PROJECT_MANAGER, RoleCode.DELIVERY_EXCELLENCE):
        headers = use_db(_FakeDB(role))
        assert (await client.get("/api/v1/pm-onboarding/employees", headers=headers)).status_code == 403
        response = await client.post(
            "/api/v1/pm-onboarding/users", json={"oracle_employee_id": str(uuid4())}, headers=headers
        )
        assert response.status_code == 403


async def test_search_returns_status(client, use_db):
    employee = _employee()
    headers = use_db(_FakeDB(RoleCode.ACCOUNT_MANAGER, employee_rows=[(employee, None, None)]))
    response = await client.get("/api/v1/pm-onboarding/employees?search=ravi", headers=headers)
    assert response.status_code == 200, response.text
    (row,) = response.json()
    assert row["status"] == "available"
    assert row["email"] == "ravi.kumar@example.com"


async def test_create_pm_user(client, use_db):
    employee = _employee()
    db = _FakeDB(RoleCode.GEO_HEAD, employee=employee)
    headers = use_db(db)
    response = await client.post(
        "/api/v1/pm-onboarding/users", json={"oracle_employee_id": str(employee.id)}, headers=headers
    )
    assert response.status_code == 201, response.text
    assert response.json()["email"] == "ravi.kumar@example.com"
    (created,) = db.added
    assert created.email == created.ldap_username == "ravi.kumar@example.com"
    assert created.role_id == _PM_ROLE.id and created.is_active is True


async def test_create_pm_user_conflicts_with_existing_user(client, use_db):
    employee = _employee()
    headers = use_db(
        _FakeDB(RoleCode.ADMIN, employee=employee, existing_user=(_user(_PM_ROLE), _PM_ROLE))
    )
    response = await client.post(
        "/api/v1/pm-onboarding/users", json={"oracle_employee_id": str(employee.id)}, headers=headers
    )
    assert response.status_code == 409


async def test_create_pm_user_rejects_no_email_and_terminated(client, use_db):
    for employee in (_employee(email=None), _employee(termination_date=date.today() - timedelta(days=1))):
        headers = use_db(_FakeDB(RoleCode.ACCOUNT_MANAGER, employee=employee))
        response = await client.post(
            "/api/v1/pm-onboarding/users", json={"oracle_employee_id": str(employee.id)}, headers=headers
        )
        assert response.status_code == 422
