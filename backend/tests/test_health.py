"""When Postgres is down, the API should answer fast with a clear 503,
not hang or return a bare 500."""

from sqlalchemy.exc import OperationalError


def test_health_ok(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["database"] == "ok"


def test_health_reports_database_down(client, db, monkeypatch):
    def fail(*args, **kwargs):
        raise OperationalError("SELECT 1", {}, Exception("connection refused"))

    monkeypatch.setattr(db, "execute", fail)
    r = client.get("/api/health")
    assert r.status_code == 503
    assert r.json()["database"] == "unreachable"
    assert "docker compose up -d" in r.json()["hint"]


def test_api_returns_503_when_database_down(client, db, monkeypatch):
    def fail(*args, **kwargs):
        raise OperationalError("SELECT 1", {}, Exception("connection timeout expired"))

    monkeypatch.setattr(db, "scalars", fail)
    r = client.get("/api/categories")
    assert r.status_code == 503
    assert "database" in r.json()["detail"]
