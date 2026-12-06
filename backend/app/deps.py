"""Reusable FastAPI dependencies for "who is calling?" checks.

Add one to a route and FastAPI runs it before the handler:
    def my_route(user: User = Depends(get_current_user)): ...
    def admin_route(admin: User = Depends(require_admin)): ...
"""

import uuid

from fastapi import Cookie, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.models import User, UserRole
from app.services import cart_service
from app.services.security import ACCESS_TOKEN_COOKIE, decode_access_token

CART_COOKIE = "cart_id"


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


def parse_cart_id(value: str | None) -> str | None:
    """Accept only a real UUID, so a hand-edited cookie can't point at another Redis key."""
    if not value:
        return None
    try:
        return str(uuid.UUID(value))
    except ValueError:
        return None


def get_cart_key(
    response: Response,
    user: User | None = Depends(get_current_user_optional),
    cart_id: str | None = Cookie(default=None, alias=CART_COOKIE),
) -> str:
    """Which Redis cart belongs to this visitor?

    Logged in -> cart:user:{id}. Guest -> cart:guest:{uuid from the cart_id cookie};
    a new guest gets a fresh UUID cookie (httpOnly, 7 days).
    """
    if user is not None:
        return cart_service.user_key(user.id)

    cart_id = parse_cart_id(cart_id)
    if cart_id is None:
        cart_id = str(uuid.uuid4())
        response.set_cookie(
            CART_COOKIE,
            cart_id,
            max_age=cart_service.GUEST_CART_TTL_SECONDS,
            httponly=True,
            samesite="lax",
            secure=settings.cookie_secure,
            path="/",
        )
    return cart_service.guest_key(cart_id)
