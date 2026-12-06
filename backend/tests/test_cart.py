"""Tests for the Redis cart (using fakeredis) and the guest -> user merge on login."""

from app.services import cart_service

SIGNUP = {"email": "cart@example.com", "password": "secret123", "full_name": "Cart Tester"}


def variant_id(shop, product="cheap", index=0) -> int:
    return shop[product].variants[index].id


def test_empty_cart_creates_guest_cookie(client):
    r = client.get("/api/cart")
    assert r.status_code == 200
    assert r.json() == {"items": [], "item_count": 0, "subtotal": "0.00", "messages": []}
    assert "cart_id=" in r.headers["set-cookie"] and "HttpOnly" in r.headers["set-cookie"]


def test_add_and_view_guest_cart(client, shop, fake_redis):
    vid = variant_id(shop)
    r = client.post("/api/cart/items", json={"variant_id": vid, "quantity": 2})
    assert r.status_code == 200
    body = r.json()
    assert body["item_count"] == 2
    assert body["subtotal"] == "100.00"
    item = body["items"][0]
    assert item["product_name"] == "ZZ Cheap Runner" and item["size"] == "42" and item["line_total"] == "100.00"

    # Stored in Redis under the guest key, with a 7-day expiry
    cart_id = client.cookies.get("cart_id")
    key = cart_service.guest_key(cart_id)
    assert fake_redis.hgetall(key) == {str(vid): "2"}
    assert 0 < fake_redis.ttl(key) <= cart_service.GUEST_CART_TTL_SECONDS


def test_adding_twice_adds_up_but_not_above_stock(client, shop):
    vid = variant_id(shop)  # stock 5
    client.post("/api/cart/items", json={"variant_id": vid, "quantity": 3})
    r = client.post("/api/cart/items", json={"variant_id": vid, "quantity": 3})
    assert r.status_code == 409
    assert "Only 5 left" in r.json()["detail"]
    r = client.post("/api/cart/items", json={"variant_id": vid, "quantity": 2})
    assert r.json()["item_count"] == 5


def test_cannot_add_sold_out_hidden_or_missing(client, shop):
    assert client.post("/api/cart/items", json={"variant_id": variant_id(shop, index=1)}).status_code == 409
    assert client.post("/api/cart/items", json={"variant_id": variant_id(shop, "hidden")}).status_code == 404
    assert client.post("/api/cart/items", json={"variant_id": 999999}).status_code == 404
    assert client.post("/api/cart/items", json={"variant_id": variant_id(shop), "quantity": 0}).status_code == 422


def test_update_and_remove(client, shop):
    vid = variant_id(shop)
    client.post("/api/cart/items", json={"variant_id": vid, "quantity": 1})
    assert client.patch(f"/api/cart/items/{vid}", json={"quantity": 4}).json()["item_count"] == 4
    assert client.patch(f"/api/cart/items/{vid}", json={"quantity": 6}).status_code == 409  # stock 5
    assert client.patch(f"/api/cart/items/{vid}", json={"quantity": 0}).json()["items"] == []
    client.post("/api/cart/items", json={"variant_id": vid, "quantity": 1})
    assert client.delete(f"/api/cart/items/{vid}").json()["item_count"] == 0


def test_cart_fixes_itself_when_stock_changes(client, shop, db):
    vid = variant_id(shop)
    client.post("/api/cart/items", json={"variant_id": vid, "quantity": 4})
    shop["cheap"].variants[0].stock = 2
    db.commit()
    body = client.get("/api/cart").json()
    assert body["item_count"] == 2
    assert "Only 2 left" in body["messages"][0]

    shop["cheap"].variants[0].stock = 0
    db.commit()
    body = client.get("/api/cart").json()
    assert body["items"] == [] and "sold out" in body["messages"][0]


def test_bad_cart_cookie_is_replaced(client):
    client.cookies.set("cart_id", "../../evil")
    r = client.get("/api/cart")
    assert r.status_code == 200
    assert "cart_id=" in r.headers["set-cookie"]  # got a fresh, valid UUID


def test_logged_in_user_cart_has_no_expiry(client, shop, fake_redis, db):
    client.post("/api/auth/signup", json=SIGNUP)
    client.post("/api/cart/items", json={"variant_id": variant_id(shop), "quantity": 1})
    user_id = client.get("/api/auth/me").json()["id"]
    key = cart_service.user_key(user_id)
    assert fake_redis.hgetall(key) == {str(variant_id(shop)): "1"}
    assert fake_redis.ttl(key) == -1  # -1 = no expiry


def test_guest_cart_merges_into_user_cart_on_login(client, shop, fake_redis):
    vid = variant_id(shop)  # stock 5
    # The user already has 3 in their saved cart
    client.post("/api/auth/signup", json=SIGNUP)
    client.post("/api/cart/items", json={"variant_id": vid, "quantity": 3})
    client.post("/api/auth/logout")

    # As a guest they add 4 more
    client.post("/api/cart/items", json={"variant_id": vid, "quantity": 4})
    guest_key = cart_service.guest_key(client.cookies.get("cart_id"))
    assert fake_redis.exists(guest_key)

    # Log in: 3 + 4 = 7, capped at stock 5. The guest cart is gone.
    r = client.post("/api/auth/login", json={"email": SIGNUP["email"], "password": SIGNUP["password"]})
    assert r.status_code == 200
    assert not fake_redis.exists(guest_key)
    assert client.get("/api/cart").json()["item_count"] == 5


def test_guest_cart_merges_on_signup(client, shop):
    client.post("/api/cart/items", json={"variant_id": variant_id(shop), "quantity": 2})
    client.post("/api/auth/signup", json=SIGNUP)
    assert client.get("/api/cart").json()["item_count"] == 2
