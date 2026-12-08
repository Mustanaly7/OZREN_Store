"""Tests for signup, login, logout, /me and admin protection."""

from app.models import UserRole
from app.services import auth_service
from app.services.security import ACCESS_TOKEN_COOKIE

SIGNUP = {"email": "Ali@Example.com", "password": "secret123", "full_name": "Ali"}


def test_signup_creates_user_and_logs_in(client):
    r = client.post("/api/auth/signup", json=SIGNUP)
    assert r.status_code == 201
    body = r.json()
    assert body["email"] == "ali@example.com"  # stored lowercase
    assert body["role"] == "user"
    assert "password_hash" not in body
    # The cookie is set and httpOnly
    set_cookie = r.headers["set-cookie"]
    assert f"{ACCESS_TOKEN_COOKIE}=" in set_cookie
    assert "HttpOnly" in set_cookie
    # ...and it works: /me knows who we are
    assert client.get("/api/auth/me").json()["email"] == "ali@example.com"


def test_signup_cannot_choose_admin_role(client):
    r = client.post("/api/auth/signup", json={**SIGNUP, "role": "admin"})
    assert r.status_code == 201
    assert r.json()["role"] == "user"  # extra field ignored


def test_duplicate_email_is_rejected(client):
    client.post("/api/auth/signup", json=SIGNUP)
    r = client.post("/api/auth/signup", json={**SIGNUP, "email": "ali@EXAMPLE.com"})
    assert r.status_code == 409


def test_signup_validates_input(client):
    assert client.post("/api/auth/signup", json={**SIGNUP, "password": "short"}).status_code == 422
    assert client.post("/api/auth/signup", json={**SIGNUP, "email": "nope"}).status_code == 422
    assert client.post("/api/auth/signup", json={**SIGNUP, "password": "é" * 40}).status_code == 422


def test_login_and_logout(client):
    client.post("/api/auth/signup", json=SIGNUP)
    client.post("/api/auth/logout")
    # Logged out: /me answers "nobody" (null), and protected endpoints refuse.
    assert client.get("/api/auth/me").json() is None
    assert client.get("/api/orders").status_code == 401

    r = client.post("/api/auth/login", json={"email": "ali@example.com", "password": "secret123"})
    assert r.status_code == 200
    assert client.get("/api/auth/me").json()["email"] == "ali@example.com"


def test_login_wrong_password_or_unknown_email(client):
    client.post("/api/auth/signup", json=SIGNUP)
    client.post("/api/auth/logout")
    bad_pw = client.post("/api/auth/login", json={"email": SIGNUP["email"], "password": "wrong-pass"})
    no_user = client.post("/api/auth/login", json={"email": "ghost@example.com", "password": "x"})
    assert bad_pw.status_code == no_user.status_code == 401
    assert bad_pw.json() == no_user.json()  # same message, no hint which was wrong


def test_tampered_token_is_rejected(client):
    client.cookies.set(ACCESS_TOKEN_COOKIE, "not.a.real-token")
    assert client.get("/api/auth/me").json() is None
    assert client.get("/api/orders").status_code == 401


def test_admin_route_requires_admin(client, db):
    # Guest -> 401
    assert client.get("/api/admin/whoami").status_code == 401
    # Normal user -> 403
    client.post("/api/auth/signup", json=SIGNUP)
    assert client.get("/api/admin/whoami").status_code == 403
    # Admin -> 200
    auth_service.create_user(db, "boss@example.com", "secret123", "Boss", role=UserRole.ADMIN)
    client.post("/api/auth/login", json={"email": "boss@example.com", "password": "secret123"})
    r = client.get("/api/admin/whoami")
    assert r.status_code == 200
    assert r.json()["role"] == "admin"


def test_admin_login_only_accepts_admins(client, db):
    # A normal customer with a correct password is still refused
    client.post("/api/auth/signup", json=SIGNUP)
    client.post("/api/auth/logout")
    r = client.post("/api/auth/admin/login", json={"email": SIGNUP["email"], "password": "secret123"})
    assert r.status_code == 401
    assert r.json()["detail"] == "Invalid email or password"

    # The admin gets in and can use admin routes
    auth_service.ensure_admin(db, "boss@example.com", "secret123", "Boss")
    r = client.post("/api/auth/admin/login", json={"email": "boss@example.com", "password": "secret123"})
    assert r.status_code == 200
    assert client.get("/api/admin/whoami").status_code == 200


def test_ensure_admin_creates_then_updates(db):
    user, created = auth_service.ensure_admin(db, "Boss@Example.com", "first-pass", "Boss")
    assert created and user.role == UserRole.ADMIN and user.email == "boss@example.com"

    # Re-running with a new password updates the same account
    user.is_active = False
    db.commit()
    again, created = auth_service.ensure_admin(db, "boss@example.com", "second-pass", "Boss")
    assert not created and again.id == user.id and again.is_active
    assert auth_service.authenticate(db, "boss@example.com", "second-pass") is not None
    assert auth_service.authenticate(db, "boss@example.com", "first-pass") is None


def test_ensure_admin_promotes_existing_user(client, db):
    client.post("/api/auth/signup", json=SIGNUP)
    user, created = auth_service.ensure_admin(db, SIGNUP["email"], "new-admin-pass", "Ali")
    assert not created and user.role == UserRole.ADMIN


def test_deactivated_user_loses_access(client, db):
    client.post("/api/auth/signup", json=SIGNUP)
    user = auth_service.get_user_by_email(db, SIGNUP["email"])
    user.is_active = False
    db.commit()
    assert client.get("/api/auth/me").json() is None
    assert client.get("/api/orders").status_code == 401
