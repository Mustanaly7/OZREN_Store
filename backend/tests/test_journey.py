"""The whole story in one test: a guest shops, signs up, checks out, pays,
and the admin ships the order. If this passes, the main features work together."""

SHIPPING = {
    "shipping_name": "Sara Ahmed",
    "shipping_address": "22 Canal Road",
    "shipping_city": "Karachi",
    "shipping_postal_code": "75500",
    "shipping_country": "Pakistan",
    "shipping_phone": "+92 300 0000000",
}


def test_full_customer_journey(client, shop, db):
    variant = shop["cheap"].variants[0]  # ZZ Cheap Runner, 42 / Black, $50, stock 5

    # 1. A guest browses and finds the shoe
    assert client.get("/api/categories").status_code == 200
    product = client.get("/api/products/zz-cheap").json()
    assert any(v["id"] == variant.id for v in product["variants"])

    # 2. The guest adds 2 pairs to the cart. A guest cart lives in the browser
    #    (Redux + localStorage); the cart page asks the API to price it.
    guest_cart = {"items": [{"variant_id": variant.id, "quantity": 2}]}
    cart = client.post("/api/cart/preview", json=guest_cart).json()
    assert cart["item_count"] == 2

    # 3. Checkout as a guest is refused (the page redirects to login)
    assert client.post("/api/orders", json=SHIPPING).status_code == 401

    # 4. The guest signs up, and the browser sends its cart along to be saved
    client.post("/api/auth/signup", json={"email": "sara@example.com", "password": "secret123", "full_name": "Sara Ahmed"})
    client.post("/api/cart/merge", json=guest_cart)
    cart = client.get("/api/cart").json()
    assert cart["item_count"] == 2 and cart["subtotal"] == "100.00"

    # 5. Place the order (with the total the customer saw)
    order = client.post("/api/orders", json={**SHIPPING, "expected_total": cart["subtotal"]}).json()
    assert order["status"] == "pending" and order["total_amount"] == "100.00"
    assert client.get("/api/cart").json()["item_count"] == 0
    db.refresh(variant)
    assert variant.stock == 3

    # 6. Mock payment
    assert client.post(f"/api/orders/{order['id']}/pay").json()["status"] == "paid"
    assert client.get("/api/orders").json()[0]["status"] == "paid"

    # 7. The customer can't reach the admin
    assert client.get("/api/admin/orders").status_code == 403

    # 8. The admin logs in and ships it
    from app.services import auth_service

    client.post("/api/auth/logout")
    auth_service.ensure_admin(db, "boss@example.com", "secret123", "Boss")
    client.post("/api/auth/admin/login", json={"email": "boss@example.com", "password": "secret123"})
    shipped = client.patch(f"/api/admin/orders/{order['id']}/status", json={"status": "shipped"}).json()
    assert shipped["status"] == "shipped" and shipped["user"]["email"] == "sara@example.com"
