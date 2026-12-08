from pathlib import Path
from typing import Literal

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Project root = D:\OZREN_Store (two levels above this file's folder)
ROOT_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """All settings come from the .env file in the project root."""

    database_url: str
    # Seconds to wait for Postgres before giving up (see db.py for why this matters).
    db_connect_timeout: int = 3
    jwt_secret: str
    jwt_expire_minutes: int = 60 * 24 * 7  # 7 days
    # Secure cookies are only sent over HTTPS. Keep False for local http://localhost,
    # set True in production.
    cookie_secure: bool = False
    # SameSite rule for our cookies.
    #   "lax"  -> frontend and API on the same site (localhost, or ozren.com + api.ozren.com).
    #             Safest choice: keep it whenever you can.
    #   "none" -> frontend and API on completely different domains
    #             (e.g. ozren.netlify.app + ozren-api.onrender.com). Requires COOKIE_SECURE=true,
    #             and some browsers block such "third-party" cookies anyway.
    cookie_samesite: Literal["lax", "strict", "none"] = "lax"

    # Websites allowed to call this API from the browser (CORS). The frontend
    # runs separately with VS Code's Live Server, which uses port 5500.
    # In .env, write it as JSON: CORS_ORIGINS=["http://127.0.0.1:5500","http://localhost:5500"]
    cors_origins: list[str] = ["http://127.0.0.1:5500", "http://localhost:5500"]

    # The admin account. `uv run python -m app.scripts.create_admin` creates or
    # updates this account. The admin then logs in at /admin/login.html.
    admin_email: str | None = None
    admin_password: str | None = None
    admin_name: str = "OZREN Admin"

    # Where uploaded product photos are saved (served at /media/...).
    media_dir: Path = ROOT_DIR / "media"
    max_upload_mb: int = 5

    # extra="ignore": a leftover line in .env that we no longer use (e.g. the old
    # REDIS_URL) is skipped instead of stopping the server at startup.
    model_config = SettingsConfigDict(env_file=ROOT_DIR / ".env", extra="ignore")

    @model_validator(mode="after")
    def samesite_none_needs_https(self):
        # Browsers silently drop SameSite=None cookies that aren't Secure,
        # so fail loudly at startup instead of having logins mysteriously not stick.
        if self.cookie_samesite == "none" and not self.cookie_secure:
            raise ValueError("COOKIE_SAMESITE=none requires COOKIE_SECURE=true (HTTPS)")
        return self


settings = Settings()
