"""Auth endpoints: /api/auth/signup, /login, /admin/login, /logout, /me."""

import redis
from fastapi import APIRouter, Cookie, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import CART_COOKIE, get_current_user, parse_cart_id
from app.models import User, UserRole
from app.redis_client import get_redis
from app.schemas.auth import LoginRequest, MessageOut, SignupRequest, UserOut
from app.services import auth_service, cart_service
from app.services.security import ACCESS_TOKEN_COOKIE, create_access_token

router = APIRouter(prefix="/api/auth", tags=["auth"])


def set_login_cookie(response: Response, user: User) -> None:
    """Put the JWT in an httpOnly cookie.

    httponly  -> JavaScript can't read it (protects against XSS token theft)
    samesite  -> "lax": the browser won't send it on cross-site POSTs (basic CSRF protection)
    secure    -> HTTPS only (enabled in production through COOKIE_SECURE=true)
    """
    response.set_cookie(
        key=ACCESS_TOKEN_COOKIE,
        value=create_access_token(user.id),
        max_age=settings.jwt_expire_minutes * 60,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        path="/",
    )


def merge_guest_cart(
    response: Response, db: Session, r: redis.Redis, user: User, raw_cart_id: str | None
) -> None:
    """Move whatever the guest put in their cart into the user's cart, then drop the guest cookie."""
    cart_id = parse_cart_id(raw_cart_id)
    if cart_id:
        cart_service.merge_guest_cart(db, r, cart_id, user.id)
    response.delete_cookie(CART_COOKIE, path="/", httponly=True, samesite="lax", secure=settings.cookie_secure)


@router.post("/signup", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def signup(
    data: SignupRequest,
    response: Response,
    db: Session = Depends(get_db),
    r: redis.Redis = Depends(get_redis),
    cart_id: str | None = Cookie(default=None, alias=CART_COOKIE),
):
    """Create an account (always role 'user') and log in right away."""
    try:
        user = auth_service.create_user(db, data.email, data.password, data.full_name)
    except auth_service.EmailAlreadyRegisteredError:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Email is already registered")
    set_login_cookie(response, user)
    merge_guest_cart(response, db, r, user, cart_id)
    return user


@router.post("/login", response_model=UserOut)
def login(
    data: LoginRequest,
    response: Response,
    db: Session = Depends(get_db),
    r: redis.Redis = Depends(get_redis),
    cart_id: str | None = Cookie(default=None, alias=CART_COOKIE),
):
    user = auth_service.authenticate(db, data.email, data.password)
    if user is None:
        # Same message for "no such email" and "wrong password", so attackers
        # can't use this form to find out which emails have accounts.
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    set_login_cookie(response, user)
    merge_guest_cart(response, db, r, user, cart_id)
    return user


@router.post("/admin/login", response_model=UserOut)
def admin_login(data: LoginRequest, response: Response, db: Session = Depends(get_db)):
    """Login for the admin page. Only admin accounts get in.

    A correct password for a normal user still gets the generic error, so
    this form doesn't reveal which emails belong to customers.
    """
    user = auth_service.authenticate(db, data.email, data.password)
    if user is None or user.role != UserRole.ADMIN:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    set_login_cookie(response, user)
    return user


@router.post("/logout", response_model=MessageOut)
def logout(response: Response):
    """Log out. The user's cart stays saved in Redis for their next login."""
    response.delete_cookie(
        ACCESS_TOKEN_COOKIE, path="/", httponly=True, samesite="lax", secure=settings.cookie_secure
    )
    return {"message": "Logged out"}


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    """Who am I? The frontend calls this to know if someone is logged in."""
    return user
