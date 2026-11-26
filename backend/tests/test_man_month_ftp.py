from datetime import UTC, datetime

import pytest

from app.services import man_month_ftp
from app.services.man_month_ftp import ManMonthFtpError, _parse_mdtm, fetch_man_month_file


def test_parse_mdtm_reads_utc_timestamps():
    assert _parse_mdtm("213 20261112140103") == datetime(2026, 11, 12, 14, 1, 3, tzinfo=UTC)
    assert _parse_mdtm("213 20261112140103.123") == datetime(2026, 11, 12, 14, 1, 3, tzinfo=UTC)
    assert _parse_mdtm("213") is None
    assert _parse_mdtm("213 not-a-time") is None


def test_fetch_refuses_to_run_without_credentials(tmp_path, monkeypatch):
    monkeypatch.setattr(man_month_ftp.settings, "man_month_ftp_host", "")
    with pytest.raises(ManMonthFtpError, match="MAN_MONTH_FTP_HOST"):
        fetch_man_month_file(tmp_path)


async def test_cli_logs_a_failed_ftp_run_to_the_integration_monitor(monkeypatch):
    import argparse
    from datetime import date

    from scripts import import_man_month as cli

    logged: list[dict] = []

    async def fake_log(**kwargs):
        logged.append(kwargs)
        return True

    async def no_db_write(*args, **kwargs):
        return None

    monkeypatch.setattr(man_month_ftp.settings, "man_month_ftp_host", "")
    monkeypatch.setattr(cli, "log_integration_run", fake_log)
    monkeypatch.setattr(cli, "_record_failure", no_db_write)
    args = argparse.Namespace(
        file=None, from_ftp=True, force=False, apply=True, as_of=date(2026, 11, 25), month=None, trigger="scheduled"
    )
    assert await cli._main(args) == 1
    [run] = logged
    assert run["status"] == "FAILED" and run["trigger"] == "SCHEDULED"
    assert "MAN_MONTH_FTP_HOST" in run["error_message"]
    assert run["details"]["month"] == "Oct-26"


async def test_cli_dry_run_is_not_logged(monkeypatch):
    import argparse
    from datetime import date

    from scripts import import_man_month as cli

    logged: list[dict] = []

    async def fake_log(**kwargs):
        logged.append(kwargs)
        return True

    monkeypatch.setattr(man_month_ftp.settings, "man_month_ftp_host", "")
    monkeypatch.setattr(cli, "log_integration_run", fake_log)
    args = argparse.Namespace(
        file=None, from_ftp=True, force=False, apply=False, as_of=date(2026, 11, 25), month=None, trigger="manual"
    )
    assert await cli._main(args) == 1
    assert logged == []
