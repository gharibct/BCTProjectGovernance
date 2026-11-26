from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/project_governance"
    api_key: str = "change-me-local-dev-key"
    cors_origins: str = "http://localhost:3000"
    document_storage_dir: str = "./storage/documents"
    # Hand-formatted Excel import templates ("<slug>-template.xlsx"); a screen
    # falls back to its auto-generated template when the file is absent.
    import_template_dir: str = "./import_templates"

    # "no_password" (dev-only identifier lookup), "password" (identifier + a
    # local scrypt-hashed password, see app/core/security.py), or "entra"
    # (Microsoft Entra ID OIDC SSO).
    auth_type: str = "no_password"
    session_secret: str = "change-me-session-secret"
    session_ttl_minutes: int = 480
    # False on plain-HTTP internal envs; set True once served over HTTPS.
    session_cookie_secure: bool = False
    frontend_base_url: str = "http://localhost:3000"

    # Background notification scans (overdue assessments / report defaulters /
    # actions due). The APScheduler job runs from main.py's lifespan, which
    # httpx.ASGITransport does not fire — so this is effectively off under pytest.
    enable_scheduler: bool = True
    notification_scan_hour: int = 7  # local server hour for the daily run

    # Project Documents links must be folders on this SharePoint host + site
    # (see app/services/sharepoint_link.py).
    sharepoint_host: str = "bahwancybertek.sharepoint.com"
    sharepoint_site: str = "BCT_Finance"

    # Oracle man-month CSV on the BCT FTP server, fetched by the cron job
    # (scripts/cron_import_man_month.sh -> scripts.import_man_month --from-ftp).
    # FTPS (explicit TLS on port 21). Keep the credentials in backend/.env only.
    man_month_ftp_host: str = ""
    man_month_ftp_port: int = 21
    man_month_ftp_user: str = ""
    man_month_ftp_password: str = ""
    man_month_ftp_file: str = "BCTGovOne_intg.csv"  # path on the server, relative to the login folder
    man_month_ftp_timeout_seconds: int = 60
    # Verify the server's TLS certificate and host name. Turn off only if the
    # server's certificate can't be validated (the connection is still encrypted).
    man_month_ftp_verify_tls: bool = True

    # Only required when auth_type=entra.
    entra_tenant_id: str = ""
    entra_client_id: str = ""
    entra_client_secret: str = ""
    entra_redirect_uri: str = ""

    @property
    def entra_authority(self) -> str:
        return f"https://login.microsoftonline.com/{self.entra_tenant_id}"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
