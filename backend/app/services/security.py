"""Password hashing and JWT tokens. The only file that touches crypto.

Passwords: we store a bcrypt *hash*, never the password itself. bcrypt is
deliberately slow, so stolen hashes are very expensive to crack.

JWT: after login we give the browser a signed token saying "this is user 7".
The signature (made with JWT_SECRET) means nobody can edit the token
without us noticing. The token lives in an httpOnly cookie, so JavaScript
on the page (including injected malicious scripts) can't read it.
"""

from datetime import UTC, datetime, timedelta

import jwt
from pwdlib import PasswordHash
from pwdlib.hashers.bcrypt import BcryptHasher

from app.config import settings

ACCESS_TOKEN_COOKIE = "access_token"
JWT_ALGORITHM = "HS256"

_password_hash = PasswordHash((BcryptHasher(),))

# Used when someone logs in with an unknown email: we still run a bcrypt check,
# so the response takes the same time and attackers can't tell which emails exist.
_DUMMY_HASH = _password_hash.hash("dummy-password-for-timing")


def hash_password(password: str) -> str:
    return _password_hash.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    return _password_hash.verify(password, password_hash)


def verify_dummy_password(password: str) -> None:
    """Burn the same CPU time as a real check (see _DUMMY_HASH)."""
    _password_hash.verify(password, _DUMMY_HASH)


def create_access_token(user_id: int) -> str:
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),  # "subject": who the token is about (JWT wants a string)
        "iat": now,  # issued at
        "exp": now + timedelta(minutes=settings.jwt_expire_minutes),  # expires
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=JWT_ALGORITHM)


def decode_access_token(token: str) -> int | None:
    """Return the user id from a valid token, or None if it's invalid/expired/tampered."""
    try:
        payload = jwt.decode(token, settings.jwt_secret, algorithms=[JWT_ALGORITHM])
        return int(payload["sub"])
    except (jwt.PyJWTError, KeyError, ValueError):
        return None
