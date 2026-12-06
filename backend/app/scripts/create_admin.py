"""Create or update the admin account from ADMIN_EMAIL / ADMIN_PASSWORD in .env.

This is the ONLY way to get an admin. Public signup always creates normal users.

Run from the backend folder:
    uv run python -m app.scripts.create_admin

Safe to run again: if the account exists it is promoted to admin, reactivated,
and its password is set to ADMIN_PASSWORD. The password is never printed.
"""

import sys

from pydantic import ValidationError

from app.config import settings
from app.db import SessionLocal
from app.schemas.auth import SignupRequest
from app.services import auth_service


def main() -> None:
    if not settings.admin_email or not settings.admin_password:
        sys.exit("ADMIN_EMAIL and ADMIN_PASSWORD must be set in the root .env file.")

    # Reuse the signup rules: valid email, password of 8-72 characters, non-empty name.
    try:
        data = SignupRequest(
            email=settings.admin_email,
            password=settings.admin_password,
            full_name=settings.admin_name,
        )
    except ValidationError as e:
        for err in e.errors():
            print(f"- {err['loc'][0]}: {err['msg']}")
        sys.exit("Fix the ADMIN_* values in .env and run again.")

    with SessionLocal() as db:
        user, created = auth_service.ensure_admin(db, data.email, data.password, data.full_name)

    action = "created" if created else "updated"
    print(f"Admin {action}: {user.email}. Log in at http://localhost:8000/admin/login.html")


if __name__ == "__main__":
    main()
