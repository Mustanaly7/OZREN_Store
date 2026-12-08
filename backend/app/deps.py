"""Reusable FastAPI dependencies for "who is calling?" checks.

Add one to a route and FastAPI runs it before the handler:
    def my_route(user: User = Depends(get_current_user)): ...
    def admin_route(admin: User = Depends(require_admin)): ...
"""

from fastapi import Cookie, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import User, UserRole
from app.services.security import ACCESS_TOKEN_COOKIE, decode_access_token


def get_current_user_optional(
    db: Session = Depends(get_db),
    access_token: str | None = Cookie(default=None, alias=ACCESS_TOKEN_COOKIE),
) -> User | None:
    """The logged-in user, or None for guests. Never raises.

    We load the user from the database on every request instead of trusting
    data inside the token. That way a deactivated user or a changed role
    takes effect immediately.
    """
    if not access_token:
        return None
    user_id = decode_access_token(access_token)
    if user_id is None:
        return None
    user = db.get(User, user_id)
    if user is None or not user.is_active:
        return None
    return user


def get_current_user(user: User | None = Depends(get_current_user_optional)) -> User:
    """Require a logged-in user, otherwise 401 Unauthorized."""
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Not logged in")
    return user


def require_admin(user: User = Depends(get_current_user)) -> User:
    """Require an admin, otherwise 403 Forbidden.

    This server-side check is what really protects admin data. Hiding
    admin links in the frontend is just cosmetic.
    """
    if user.role != UserRole.ADMIN:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Admins only")
    return user
