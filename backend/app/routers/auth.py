"""Auth endpoints: /api/auth/signup, /login, /admin/login, /logout, /me."""

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import get_current_user_optional
from app.models import User, UserRole
from app.schemas.auth import LoginRequest, MessageOut, SignupRequest, UserOut
from app.services import auth_service
from app.services.security import ACCESS_TOKEN_COOKIE, create_access_token

router = APIRouter(prefix="/api/auth", tags=["auth"])


def set_login_cookie(response: Response, user: User) -> None:
    """Put the JWT in an httpOnly cookie.

    httponly  -> JavaScript can't read it (protects against XSS token theft)
    samesite  -> "lax" by default: not sent on cross-site POSTs (basic CSRF protection).
                 Set by COOKIE_SAMESITE; see config.py for when to use "none".
    secure    -> HTTPS only (enabled in production through COOKIE_SECURE=true)
    """
    response.set_cookie(
        key=ACCESS_TOKEN_COOKIE,
        value=create_access_token(user.id),
        max_age=settings.jwt_expire_minutes * 60,
        httponly=True,
        samesite=settings.cookie_samesite,
        secure=settings.cookie_secure,
        path="/",
    )


@router.post("/signup", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def signup(
    data: SignupRequest,
    response: Response,
    db: Session = Depends(get_db),
):
    """Create an account (always role 'user') and log in right away.

    The guest's cart lives in the browser; the frontend sends it to
    POST /api/cart/merge right after this succeeds.
    """
    try:
        user = auth_service.create_user(db, data.email, data.password, data.full_name)
    except auth_service.EmailAlreadyRegisteredError:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Email is already registered")
    set_login_cookie(response, user)
    return user


@router.post("/login", response_model=UserOut)
def login(
    data: LoginRequest,
    response: Response,
    db: Session = Depends(get_db),
):
    user = auth_service.authenticate(db, data.email, data.password)
    if user is None:
        # Same message for "no such email" and "wrong password", so attackers
        # can't use this form to find out which emails have accounts.
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    set_login_cookie(response, user)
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
    """Log out. The user's cart stays saved in the database for their next login."""
    response.delete_cookie(
        ACCESS_TOKEN_COOKIE, path="/", httponly=True, samesite=settings.cookie_samesite, secure=settings.cookie_secure
    )
    return {"message": "Logged out"}


@router.get("/me", response_model=UserOut | None)
def me(user: User | None = Depends(get_current_user_optional)):
    """Who am I? The frontend calls this on every page to know if someone is logged in.

    Guests get `null` (200 OK) rather than a 401 error: being logged out is a normal
    answer here, and a 401 would show up as a red error in the browser console on
    every page. Endpoints that really need a login still return 401.
    """
    return user
