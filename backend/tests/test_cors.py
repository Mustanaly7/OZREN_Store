"""The frontend runs on Live Server (port 5500) and calls this API on port 8000.
CORS must allow exactly that website, with cookies, and nobody else."""

LIVE_SERVER = "http://127.0.0.1:5500"


def test_live_server_may_call_the_api_with_cookies(client):
    # Before a JSON POST, the browser first asks permission with an OPTIONS "preflight".
    response = client.options(
        "/api/cart/items",
        headers={
            "Origin": LIVE_SERVER,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == LIVE_SERVER
    assert response.headers["access-control-allow-credentials"] == "true"


def test_simple_requests_get_the_cors_header(client):
    response = client.get("/api/categories", headers={"Origin": LIVE_SERVER})
    assert response.headers["access-control-allow-origin"] == LIVE_SERVER


def test_other_websites_are_not_allowed(client):
    response = client.get("/api/categories", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in response.headers


def test_the_backend_no_longer_serves_the_shop_pages(client):
    assert client.get("/shop.html").status_code == 404
    assert client.get("/").json()["docs"] == "/docs"


# ---- Cookies when frontend and API are deployed separately ----

import pytest
from pydantic import ValidationError

from app.config import Settings, settings


def _signup_cookie_header(client):
    response = client.post(
        "/api/auth/signup",
        json={"email": "cookie@example.com", "password": "secret123", "full_name": "Cookie Test"},
    )
    assert response.status_code == 201
    return response.headers["set-cookie"].lower()


def test_cookies_are_samesite_lax_by_default(client):
    assert "samesite=lax" in _signup_cookie_header(client)


def test_cross_site_deploy_uses_samesite_none_and_secure(client, monkeypatch):
    # e.g. frontend on ozren.netlify.app, API on ozren-api.onrender.com
    monkeypatch.setattr(settings, "cookie_samesite", "none")
    monkeypatch.setattr(settings, "cookie_secure", True)
    header = _signup_cookie_header(client)
    assert "samesite=none" in header
    assert "secure" in header


def test_samesite_none_without_https_is_refused_at_startup():
    with pytest.raises(ValidationError, match="COOKIE_SECURE"):
        Settings(cookie_samesite="none", cookie_secure=False)
