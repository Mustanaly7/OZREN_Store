"""Request and response shapes for auth endpoints.

Pydantic checks incoming data automatically: a bad email or a short
password returns a 422 error before our code even runs.
"""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from app.models import UserRole


def _check_password_bytes(password: str) -> str:
    # bcrypt only supports up to 72 *bytes* (emoji/accents use several bytes each).
    if len(password.encode("utf-8")) > 72:
        raise ValueError("Password is too long (max 72 bytes).")
    return password


class SignupRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)
    full_name: str = Field(min_length=1, max_length=120)

    _password_bytes = field_validator("password")(_check_password_bytes)

    @field_validator("full_name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Name cannot be empty.")
        return value


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=72)


class UserOut(BaseModel):
    """What we send back about a user. Note: no password_hash!"""

    # from_attributes lets Pydantic read fields straight off a SQLAlchemy User object.
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    full_name: str
    role: UserRole
    created_at: datetime


class MessageOut(BaseModel):
    message: str
