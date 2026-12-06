"""Business logic for accounts: signing up and checking a login.

Routers call these functions; they don't touch the database directly.
"""

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import User, UserRole
from app.services.security import hash_password, verify_dummy_password, verify_password


class EmailAlreadyRegisteredError(Exception):
    pass


def normalize_email(email: str) -> str:
    """Emails are compared lowercase, so 'Ali@X.com' and 'ali@x.com' are one account."""
    return email.strip().lower()


def get_user_by_email(db: Session, email: str) -> User | None:
    return db.scalar(select(User).where(User.email == normalize_email(email)))


def create_user(
    db: Session,
    email: str,
    password: str,
    full_name: str,
    role: UserRole = UserRole.USER,
) -> User:
    """Create and save a user. Public signup always uses the default role USER."""
    if get_user_by_email(db, email) is not None:
        raise EmailAlreadyRegisteredError(email)

    user = User(
        email=normalize_email(email),
        password_hash=hash_password(password),
        full_name=full_name,
        role=role,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def ensure_admin(db: Session, email: str, password: str, full_name: str) -> tuple[User, bool]:
    """Make sure an admin account with this email and password exists.

    - No account yet: create it as admin.
    - Account exists: promote it to admin, set the password to the given one
      and reactivate it. So changing ADMIN_PASSWORD in .env and re-running
      the script is how you change the admin password.

    Returns (user, created).
    """
    user = get_user_by_email(db, email)
    if user is None:
        return create_user(db, email, password, full_name, role=UserRole.ADMIN), True

    user.role = UserRole.ADMIN
    user.is_active = True
    if not verify_password(password, user.password_hash):
        user.password_hash = hash_password(password)
    db.commit()
    db.refresh(user)
    return user, False


def authenticate(db: Session, email: str, password: str) -> User | None:
    """Return the user if email + password are correct and the account is active."""
    user = get_user_by_email(db, email)
    if user is None:
        verify_dummy_password(password)
        return None
    if not verify_password(password, user.password_hash):
        return None
    if not user.is_active:
        return None
    return user
