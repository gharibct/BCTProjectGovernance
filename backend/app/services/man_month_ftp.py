"""Fetch the Oracle man-month CSV from the BCT FTP server (MAN_MONTH_FTP_* settings).

The server speaks FTPS (explicit TLS on port 21) and requires the data connection
to reuse the control connection's TLS session ("522 SSL connection failed:
session reuse required"), which Python's ftplib doesn't do by itself - hence
`_SessionReuseFTPS`.

Only downloads: nothing on the server is changed. The caller passes a folder
(normally a temporary one) and is responsible for removing the file, which holds
employee personal data.
"""

from __future__ import annotations

import ftplib
import hashlib
import ssl
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path, PurePosixPath

from app.core.config import settings


class ManMonthFtpError(Exception):
    """The file couldn't be fetched (settings missing, connection, login or transfer failed)."""


@dataclass(frozen=True)
class FetchedFile:
    path: Path  # local copy
    remote_name: str
    size: int
    modified_at: datetime | None  # server's last-modified time (UTC), None if it doesn't say
    sha256: str


class _SessionReuseFTPS(ftplib.FTP_TLS):
    """FTP_TLS whose data connections resume the control connection's TLS session."""

    def ntransfercmd(self, cmd, rest=None):
        conn, size = ftplib.FTP.ntransfercmd(self, cmd, rest)
        if self._prot_p:
            conn = self.context.wrap_socket(conn, server_hostname=self.host, session=self.sock.session)
        return conn, size


def _tls_context() -> ssl.SSLContext:
    if settings.man_month_ftp_verify_tls:
        return ssl.create_default_context()
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    return ctx


def _parse_mdtm(reply: str) -> datetime | None:
    """'213 20261112140103' -> 2026-11-12 14:01:03 UTC (MDTM is UTC by RFC 3659)."""
    parts = reply.split()
    if len(parts) < 2:
        return None
    try:
        return datetime.strptime(parts[1][:14], "%Y%m%d%H%M%S").replace(tzinfo=UTC)
    except ValueError:
        return None


def fetch_man_month_file(dest_dir: str | Path) -> FetchedFile:
    """Download MAN_MONTH_FTP_FILE into `dest_dir` and return where it landed."""
    host, user, password = settings.man_month_ftp_host, settings.man_month_ftp_user, settings.man_month_ftp_password
    if not (host and user and password):
        raise ManMonthFtpError("MAN_MONTH_FTP_HOST, MAN_MONTH_FTP_USER and MAN_MONTH_FTP_PASSWORD must be set in backend/.env.")
    remote = settings.man_month_ftp_file.strip()
    if not remote:
        raise ManMonthFtpError("MAN_MONTH_FTP_FILE is empty.")
    local = Path(dest_dir) / PurePosixPath(remote).name  # never let the remote path escape dest_dir

    ftp = _SessionReuseFTPS(context=_tls_context(), timeout=settings.man_month_ftp_timeout_seconds)
    try:
        ftp.connect(host, settings.man_month_ftp_port)
        ftp.login(user, password)  # FTP_TLS.login switches to TLS (AUTH TLS) first
        ftp.prot_p()
        try:
            expected_size = ftp.size(remote)
        except ftplib.error_perm as exc:
            raise ManMonthFtpError(f"{remote} is not on the FTP server ({exc}).") from exc
        try:
            modified_at = _parse_mdtm(ftp.sendcmd(f"MDTM {remote}"))
        except ftplib.error_perm:
            modified_at = None

        digest = hashlib.sha256()
        with open(local, "wb") as out:

            def write(chunk: bytes) -> None:
                out.write(chunk)
                digest.update(chunk)

            ftp.retrbinary(f"RETR {remote}", write)
    except ManMonthFtpError:
        raise
    except (*ftplib.all_errors, ssl.SSLError) as exc:
        raise ManMonthFtpError(f"FTP download from {host} failed: {type(exc).__name__}: {exc}") from exc
    finally:
        try:
            ftp.quit()
        except Exception:
            ftp.close()

    size = local.stat().st_size
    if expected_size is not None and size != expected_size:
        raise ManMonthFtpError(f"Incomplete download of {remote}: got {size} of {expected_size} bytes.")
    return FetchedFile(path=local, remote_name=remote, size=size, modified_at=modified_at, sha256=digest.hexdigest())
