"""When Postgres or Redis is down, the API should answer fast with a clear 503,
not hang or return a bare 500."""

import redis
from sqlalchemy.exc import OperationalError

from app.main import app
from app.redis_client import get_redis


class BrokenRedis:
    """Pretends Redis is not running: every command fails to connect."""

    def __getattr__(self, name):
        def fail(*args, **kwargs):
            raise redis.ConnectionError("Connection refused")

        return fail


def test_health_ok(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["database"] == "ok" and r.json()["redis"] == "ok"


def test_health_reports_redis_down(client):
    app.dependency_overrides[get_redis] = lambda: BrokenRedis()
    r = client.get("/api/health")
    assert r.status_code == 503
    assert r.json()["redis"] == "unreachable"
    assert "docker compose up -d" in r.json()["hint"]


def test_cart_returns_503_when_redis_down(client):
    app.dependency_overrides[get_redis] = lambda: BrokenRedis()
    r = client.get("/api/cart")
    assert r.status_code == 503
    assert "not reachable" in r.json()["detail"]


def test_api_returns_503_when_database_down(client, db, monkeypatch):
    def fail(*args, **kwargs):
        raise OperationalError("SELECT 1", {}, Exception("connection timeout expired"))

    monkeypatch.setattr(db, "scalars", fail)
    r = client.get("/api/categories")
    assert r.status_code == 503
    assert "database" in r.json()["detail"]
