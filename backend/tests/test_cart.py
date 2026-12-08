"""Tests for carts.

- Guests: the cart lives in the browser; the API only prices it (POST /api/cart/preview).
- Logged-in users: the cart is saved in the `cart_items` table.
- On login/signup the browser sends its guest cart to POST /api/cart/merge.
"""

from sqlalchemy import select

from app.models import CartItem

SIGNUP = {"email": "cart@example.com", "password": "secret123", "full_name": "Cart Tester"}


def variant_id(shop, product="cheap", index=0) -> int:
    return shop[product].variants[index].id


def signup(client):
    assert client.post("/api/auth/signup", json=SIGNUP).status_code == 201


# ---------------------------------------------------------------------
# Guest carts (priced by the server, stored in the browser)
# ---------------------------------------------------------------------


def test_empty_preview(client):
    r = client.post("/api/cart/preview", json={"items": []})
    assert r.status_code == 200
    assert r.json() == {"items": [], "item_count": 0, "subtotal": "0.00", "messages": []}


def test_preview_prices_a_guest_cart_and_saves_nothing(client, shop, db):
    vid = variant_id(shop)
    r = client.post("/api/cart/preview", json={"items": [{"variant_id": vid, "quantity": 2}]})
    assert r.status_code == 200
    body = r.json()
    assert body["item_count"] == 2 and body["subtotal"] == "100.00"
    item = body["items"][0]
    assert item["product_name"] == "ZZ Cheap Runner" and item["size"] == "42" and item["line_total"] == "100.00"
    assert item["stock"] == 5
    # No cookie, no database rows: the browser keeps the guest cart.
    assert "set-cookie" not in r.headers
    assert db.scalars(select(CartItem)).first() is None


def test_preview_fixes_sold_out_hidden_missing_and_too_many(client, shop):
    items = [
        {"variant_id": variant_id(shop), "quantity": 9},  # only 5 in stock -> lowered
        {"variant_id": variant_id(shop, index=1), "quantity": 1},  # sold out -> dropped
        {"variant_id": variant_id(shop, "hidden"), "quantity": 1},  # hidden -> dropped
        {"variant_id": 999999, "quantity": 1},  # doesn't exist -> dropped
    ]
    body = client.post("/api/cart/preview", json={"items": items}).json()
    assert [i["quantity"] for i in body["items"]] == [5]
    text = " ".join(body["messages"])
    assert "Only 5 left" in text and "sold out" in text and "no longer available" in text


def test_preview_rejects_bad_input(client, shop):
    vid = variant_id(shop)
    assert client.post("/api/cart/preview", json={"items": [{"variant_id": vid, "quantity": 0}]}).status_code == 422
    assert client.post("/api/cart/preview", json={"items": [{"variant_id": vid, "quantity": 11}]}).status_code == 422
    too_many = [{"variant_id": i, "quantity": 1} for i in range(51)]
    assert client.post("/api/cart/preview", json={"items": too_many}).status_code == 422


def test_saved_cart_endpoints_need_login(client, shop):
    assert client.get("/api/cart").status_code == 401
    assert client.post("/api/cart/items", json={"variant_id": variant_id(shop)}).status_code == 401
    assert client.post("/api/cart/merge", json={"items": []}).status_code == 401


# ---------------------------------------------------------------------
# Logged-in carts (saved in Postgres)
# ---------------------------------------------------------------------


def test_add_and_view_user_cart(client, shop, db):
    signup(client)
    vid = variant_id(shop)
    body = client.post("/api/cart/items", json={"variant_id": vid, "quantity": 2}).json()
    assert body["item_count"] == 2 and body["subtotal"] == "100.00"

    user_id = client.get("/api/auth/me").json()["id"]
    row = db.get(CartItem, (user_id, vid))
    assert row is not None and row.quantity == 2


def test_adding_twice_adds_up_but_not_above_stock(client, shop):
    signup(client)
    vid = variant_id(shop)  # stock 5
    client.post("/api/cart/items", json={"variant_id": vid, "quantity": 3})
    r = client.post("/api/cart/items", json={"variant_id": vid, "quantity": 3})
    assert r.status_code == 409
    assert "Only 5 left" in r.json()["detail"]
    r = client.post("/api/cart/items", json={"variant_id": vid, "quantity": 2})
    assert r.json()["item_count"] == 5


def test_cannot_add_sold_out_hidden_or_missing(client, shop):
    signup(client)
    assert client.post("/api/cart/items", json={"variant_id": variant_id(shop, index=1)}).status_code == 409
    assert client.post("/api/cart/items", json={"variant_id": variant_id(shop, "hidden")}).status_code == 404
    assert client.post("/api/cart/items", json={"variant_id": 999999}).status_code == 404
    assert client.post("/api/cart/items", json={"variant_id": variant_id(shop), "quantity": 0}).status_code == 422


def test_update_remove_and_clear(client, shop):
    signup(client)
    vid = variant_id(shop)
    client.post("/api/cart/items", json={"variant_id": vid, "quantity": 1})
    assert client.patch(f"/api/cart/items/{vid}", json={"quantity": 4}).json()["item_count"] == 4
    assert client.patch(f"/api/cart/items/{vid}", json={"quantity": 6}).status_code == 409  # stock 5
    assert client.patch(f"/api/cart/items/{vid}", json={"quantity": 0}).json()["items"] == []
    assert client.patch(f"/api/cart/items/{vid}", json={"quantity": 1}).status_code == 404  # not in cart
    client.post("/api/cart/items", json={"variant_id": vid, "quantity": 1})
    assert client.delete(f"/api/cart/items/{vid}").json()["item_count"] == 0
    client.post("/api/cart/items", json={"variant_id": vid, "quantity": 1})
    assert client.delete("/api/cart").json()["item_count"] == 0


def test_cart_fixes_itself_when_stock_changes(client, shop, db):
    signup(client)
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
    # The fix was saved: the row is gone from the database.
    user_id = client.get("/api/auth/me").json()["id"]
    assert db.get(CartItem, (user_id, vid)) is None


def test_cart_is_kept_after_logout(client, shop):
    signup(client)
    client.post("/api/cart/items", json={"variant_id": variant_id(shop), "quantity": 1})
    client.post("/api/auth/logout")
    client.post("/api/auth/login", json={"email": SIGNUP["email"], "password": SIGNUP["password"]})
    assert client.get("/api/cart").json()["item_count"] == 1


# ---------------------------------------------------------------------
# Merging the guest cart on login / signup
# ---------------------------------------------------------------------


def test_guest_cart_merges_into_saved_cart(client, shop):
    vid = variant_id(shop)  # stock 5
    # The user already has 3 in their saved cart
    signup(client)
    client.post("/api/cart/items", json={"variant_id": vid, "quantity": 3})

    # Their browser had 4 more as a guest. 3 + 4 = 7, capped at stock 5.
    # Unavailable shoes from the guest cart are skipped.
    guest = {
        "items": [
            {"variant_id": vid, "quantity": 4},
            {"variant_id": variant_id(shop, index=1), "quantity": 1},  # sold out
            {"variant_id": variant_id(shop, "hidden"), "quantity": 1},  # hidden
        ]
    }
    body = client.post("/api/cart/merge", json=guest).json()
    assert body["item_count"] == 5
    assert [i["variant_id"] for i in body["items"]] == [vid]


def test_guest_cart_merges_on_signup(client, shop):
    signup(client)
    body = client.post("/api/cart/merge", json={"items": [{"variant_id": variant_id(shop), "quantity": 2}]}).json()
    assert body["item_count"] == 2
    assert client.get("/api/cart").json()["item_count"] == 2
