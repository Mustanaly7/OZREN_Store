from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# Project root = D:\OZREN_Store (two levels above this file's folder)
ROOT_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """All settings come from the .env file in the project root."""

    database_url: str
    # Seconds to wait for Postgres before giving up (see db.py for why this matters).
    db_connect_timeout: int = 3
    redis_url: str = "redis://localhost:6379/0"
    jwt_secret: str
    jwt_expire_minutes: int = 60 * 24 * 7  # 7 days
    # Secure cookies are only sent over HTTPS. Keep False for local http://localhost,
    # set True in production.
    cookie_secure: bool = False

    # The admin account. `uv run python -m app.scripts.create_admin` creates or
    # updates this account. The admin then logs in at /admin/login.html.
    admin_email: str | None = None
    admin_password: str | None = None
    admin_name: str = "OZREN Admin"

    # Where uploaded product photos are saved (served at /media/...).
    media_dir: Path = ROOT_DIR / "media"
    max_upload_mb: int = 5

    model_config = SettingsConfigDict(env_file=ROOT_DIR / ".env")


settings = Settings()
