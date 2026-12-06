"""Tests for admin orders, dashboard stats and product image upload."""

import pytest

from app.config import settings
from app.services import admin_service, auth_service

SHIPPING = {
    "shipping_name": "Ali Khan",
    "shipping_address": "1 Main St",
    "shipping_city": "Lahore",
    "shipping_postal_code": "54000",
    "shipping_country": "Pakistan",
}
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 100
JPG = b"\xff\xd8\xff\xe0" + b"\x00" * 100


@pytest.fixture
def order_id(client, shop, db):
    """A customer places an order for 2 pairs, then the client logs in as admin."""
    client.post("/api/auth/signup", json={"email": "c@example.com", "password": "secret123", "full_name": "Cust"})
    client.post("/api/cart/items", json={"variant_id": shop["cheap"].variants[0].id, "quantity": 2})
    oid = client.post("/api/orders", json=SHIPPING).json()["id"]
    client.post("/api/auth/logout")
    auth_service.ensure_admin(db, "boss@example.com", "secret123", "Boss")
    client.post("/api/auth/admin/login", json={"email": "boss@example.com", "password": "secret123"})
    return oid


@pytest.fixture
def media_tmp(tmp_path, monkeypatch):
    """Save uploads to a temporary folder instead of the real media/ folder."""
    monkeypatch.setattr(settings, "media_dir", tmp_path)
    return tmp_path


def test_admin_endpoints_are_protected(client):
    for url in ["/api/admin/stats", "/api/admin/orders", "/api/admin/orders/1"]:
        assert client.get(url).status_code == 401
    client.post("/api/auth/signup", json={"email": "u@example.com", "password": "secret123", "full_name": "U"})
    assert client.get("/api/admin/orders").status_code == 403
    assert client.patch("/api/admin/orders/1/status", json={"status": "paid"}).status_code == 403


def test_admin_lists_and_searches_orders(client, order_id):
    body = client.get("/api/admin/orders").json()
    assert order_id in [o["id"] for o in body["items"]]
    row = next(o for o in body["items"] if o["id"] == order_id)
    assert row["user"]["email"] == "c@example.com" and row["item_count"] == 2

    assert [o["id"] for o in client.get("/api/admin/orders", params={"q": "c@example"}).json()["items"]] == [order_id]
    assert [o["id"] for o in client.get("/api/admin/orders", params={"q": f"#{order_id}"}).json()["items"]] == [order_id]
    pending = client.get("/api/admin/orders", params={"status": "pending"}).json()["items"]
    assert order_id in [o["id"] for o in pending]
    shipped = client.get("/api/admin/orders", params={"status": "shipped"}).json()["items"]
    assert order_id not in [o["id"] for o in shipped]


def test_admin_order_detail(client, order_id):
    r = client.get(f"/api/admin/orders/{order_id}")
    assert r.status_code == 200
    assert r.json()["user"]["full_name"] == "Cust" and len(r.json()["items"]) == 1


def test_admin_status_flow_and_restock(client, order_id, shop, db):
    variant = shop["cheap"].variants[0]
    db.refresh(variant)
    assert variant.stock == 3

    assert client.patch(f"/api/admin/orders/{order_id}/status", json={"status": "shipped"}).status_code == 409
    r = client.patch(f"/api/admin/orders/{order_id}/status", json={"status": "paid"})
    assert r.json()["status"] == "paid" and r.json()["paid_at"]
    r = client.patch(f"/api/admin/orders/{order_id}/status", json={"status": "cancelled"})
    assert r.json()["status"] == "cancelled"
    db.refresh(variant)
    assert variant.stock == 5  # restocked
    assert client.patch(f"/api/admin/orders/{order_id}/status", json={"status": "paid"}).status_code == 409
    assert client.patch(f"/api/admin/orders/{order_id}/status", json={"status": "bogus"}).status_code == 422


def test_dashboard_stats(client, order_id, db):
    stats = client.get("/api/admin/stats").json()
    assert stats["orders_by_status"]["pending"] >= 1
    assert stats["orders_total"] >= 1
    assert stats["customers"] >= 1
    assert any(o["id"] == order_id for o in stats["recent_orders"])
    assert len(stats["low_stock"]) <= 10

    # zz-cheap 42/Black now has 3 left -> low stock. (The API shows only the 10
    # lowest, and seeded shoes may fill those, so ask the service for more.)
    full = admin_service.dashboard_stats(db, low_stock_limit=1000)
    assert any(i["sku"] == "ZZ-C-42-BLK" for i in full["low_stock"])

    revenue_before = float(stats["revenue"])
    client.patch(f"/api/admin/orders/{order_id}/status", json={"status": "paid"})
    assert float(client.get("/api/admin/stats").json()["revenue"]) == revenue_before + 100


def test_image_upload_replace_and_delete(admin_client, shop, media_tmp):
    pid = shop["cheap"].id
    r = admin_client.post(f"/api/admin/products/{pid}/image", files={"file": ("shoe.png", PNG, "image/png")})
    assert r.status_code == 200, r.text
    first_url = r.json()["image_url"]
    assert first_url.startswith("/media/products/") and first_url.endswith(".png")
    first_file = media_tmp / "products" / first_url.rsplit("/", 1)[1]
    assert first_file.read_bytes() == PNG

    # Replacing deletes the old file
    r = admin_client.post(f"/api/admin/products/{pid}/image", files={"file": ("x.jpg", JPG, "image/jpeg")})
    assert r.json()["image_url"].endswith(".jpg")
    assert not first_file.exists()

    # Removing clears the URL and the file
    second_file = media_tmp / "products" / r.json()["image_url"].rsplit("/", 1)[1]
    r = admin_client.delete(f"/api/admin/products/{pid}/image")
    assert r.json()["image_url"] is None and not second_file.exists()


def test_image_upload_rejects_non_images(admin_client, shop, media_tmp):
    pid = shop["cheap"].id
    # A script renamed to .png, with a lying content type, is still rejected
    fake = admin_client.post(f"/api/admin/products/{pid}/image",
                             files={"file": ("evil.png", b"<script>alert(1)</script>", "image/png")})
    assert fake.status_code == 400 and "Only JPG, PNG or WEBP" in fake.json()["detail"]
    empty = admin_client.post(f"/api/admin/products/{pid}/image", files={"file": ("e.png", b"", "image/png")})
    assert empty.status_code == 400


def test_image_upload_size_limit(admin_client, shop, media_tmp, monkeypatch):
    monkeypatch.setattr(settings, "max_upload_mb", 1)
    big = PNG + b"\x00" * (1024 * 1024)
    r = admin_client.post(f"/api/admin/products/{shop['cheap'].id}/image", files={"file": ("big.png", big, "image/png")})
    assert r.status_code == 400 and "too large" in r.json()["detail"]


def test_security_headers(client):
    r = client.get("/api/health")
    assert r.headers["x-content-type-options"] == "nosniff"
    assert r.headers["x-frame-options"] == "DENY"
