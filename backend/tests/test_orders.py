"""Tests for checkout, mock payment, cancelling and order history."""

import threading
from decimal import Decimal

import pytest
from sqlalchemy import delete

from app.db import SessionLocal
from app.models import CartItem, Category, Order, OrderStatus, Product, ProductVariant, User
from app.schemas.order import PlaceOrderRequest
from app.services import auth_service, order_service
from app.services.errors import ConflictError

SHIPPING = {
    "shipping_name": "Ali Khan",
    "shipping_address": "1 Main St",
    "shipping_city": "Lahore",
    "shipping_postal_code": "54000",
    "shipping_country": "Pakistan",
}
SIGNUP = {"email": "buyer@example.com", "password": "secret123", "full_name": "Buyer"}


@pytest.fixture
def buyer(client):
    """The client, logged in as a normal customer."""
    assert client.post("/api/auth/signup", json=SIGNUP).status_code == 201
    return client


def add(client, variant, qty):
    r = client.post("/api/cart/items", json={"variant_id": variant.id, "quantity": qty})
    assert r.status_code == 200, r.text


def test_checkout_requires_login(client, shop):
    assert client.post("/api/orders", json=SHIPPING).status_code == 401
    assert client.get("/api/orders").status_code == 401


def test_empty_cart_cannot_check_out(buyer):
    r = buyer.post("/api/orders", json=SHIPPING)
    assert r.status_code == 409 and "empty" in r.json()["detail"]


def test_place_order_happy_path(buyer, shop, db):
    variant = shop["cheap"].variants[0]  # $50, stock 5
    add(buyer, variant, 2)

    r = buyer.post("/api/orders", json={**SHIPPING, "expected_total": "100.00"})
    assert r.status_code == 201, r.text
    order = r.json()
    assert order["status"] == "pending"
    assert order["total_amount"] == "100.00"
    assert order["items"][0]["unit_price"] == "50.00" and order["items"][0]["quantity"] == 2
    assert order["shipping_city"] == "Lahore"

    db.refresh(variant)
    assert variant.stock == 3  # decremented
    assert buyer.get("/api/cart").json()["items"] == []  # cart cleared


def test_unit_price_is_copied_not_linked(buyer, shop, db):
    variant = shop["cheap"].variants[0]
    add(buyer, variant, 1)
    order_id = buyer.post("/api/orders", json=SHIPPING).json()["id"]
    shop["cheap"].price = 999
    db.commit()
    assert buyer.get(f"/api/orders/{order_id}").json()["items"][0]["unit_price"] == "50.00"


def test_not_enough_stock_rolls_everything_back(buyer, shop, db):
    variant = shop["cheap"].variants[0]
    add(buyer, variant, 4)
    variant.stock = 2  # someone else bought some meanwhile
    db.commit()

    r = buyer.post("/api/orders", json=SHIPPING)
    assert r.status_code == 409 and "only 2 left" in r.json()["detail"]
    db.refresh(variant)
    assert variant.stock == 2  # unchanged
    assert buyer.get("/api/orders").json() == []  # no order created


def test_price_change_is_detected(buyer, shop):
    add(buyer, shop["cheap"].variants[0], 1)
    r = buyer.post("/api/orders", json={**SHIPPING, "expected_total": "40.00"})
    assert r.status_code == 409 and "Prices have changed" in r.json()["detail"]


def test_shipping_validation(buyer, shop):
    add(buyer, shop["cheap"].variants[0], 1)
    assert buyer.post("/api/orders", json={**SHIPPING, "shipping_city": "  "}).status_code == 422


def test_pay_order_once(buyer, shop):
    add(buyer, shop["cheap"].variants[0], 1)
    order_id = buyer.post("/api/orders", json=SHIPPING).json()["id"]
    r = buyer.post(f"/api/orders/{order_id}/pay")
    assert r.status_code == 200
    assert r.json()["status"] == "paid" and r.json()["paid_at"] is not None
    assert buyer.post(f"/api/orders/{order_id}/pay").status_code == 409  # can't pay twice


def test_cancel_returns_stock(buyer, shop, db):
    variant = shop["cheap"].variants[0]
    add(buyer, variant, 3)
    order_id = buyer.post("/api/orders", json=SHIPPING).json()["id"]
    db.refresh(variant)
    assert variant.stock == 2

    r = buyer.post(f"/api/orders/{order_id}/cancel")
    assert r.status_code == 200 and r.json()["status"] == "cancelled"
    db.refresh(variant)
    assert variant.stock == 5
    assert buyer.post(f"/api/orders/{order_id}/pay").status_code == 409


def test_paid_order_cannot_be_cancelled_by_customer(buyer, shop):
    add(buyer, shop["cheap"].variants[0], 1)
    order_id = buyer.post("/api/orders", json=SHIPPING).json()["id"]
    buyer.post(f"/api/orders/{order_id}/pay")
    assert buyer.post(f"/api/orders/{order_id}/cancel").status_code == 409


def test_users_cannot_see_each_others_orders(buyer, shop, db):
    add(buyer, shop["cheap"].variants[0], 1)
    order_id = buyer.post("/api/orders", json=SHIPPING).json()["id"]
    assert len(buyer.get("/api/orders").json()) == 1

    buyer.post("/api/auth/logout")
    buyer.post("/api/auth/signup", json={**SIGNUP, "email": "other@example.com"})
    assert buyer.get(f"/api/orders/{order_id}").status_code == 404
    assert buyer.post(f"/api/orders/{order_id}/pay").status_code == 404
    assert buyer.get("/api/orders").json() == []


def test_order_list_summary(buyer, shop):
    add(buyer, shop["cheap"].variants[0], 2)
    buyer.post("/api/orders", json=SHIPPING)
    summary = buyer.get("/api/orders").json()[0]
    assert summary["item_count"] == 2 and summary["total_amount"] == "100.00"


def test_status_transitions(db, shop):
    """Admin status rules: pending -> paid -> shipped; cancelled/shipped are final."""
    user = auth_service.create_user(db, "t@example.com", "secret123", "T")
    variant = shop["cheap"].variants[0]
    db.add(CartItem(user_id=user.id, variant_id=variant.id, quantity=2))
    db.flush()

    order = order_service.place_order(db, user, PlaceOrderRequest(**SHIPPING))
    order = order_service.admin_set_status(db, order.id, OrderStatus.PAID)
    assert order.paid_at is not None
    order = order_service.admin_set_status(db, order.id, OrderStatus.SHIPPED)
    with pytest.raises(ConflictError):
        order_service.admin_set_status(db, order.id, OrderStatus.CANCELLED)


def test_two_buyers_cannot_both_get_the_last_pair():
    """The real race: two checkouts at the same moment, on separate DB connections.

    This test commits real rows (it must, so the two connections can see them),
    then deletes them again in `finally`.
    """
    setup = SessionLocal()
    category = Category(name="ZZ Race", slug="zz-race")
    product = Product(category=category, name="ZZ Last Pair", slug="zz-last-pair", price=Decimal("10.00"))
    product.variants = [ProductVariant(size="42", color="Black", stock=1, sku="ZZ-RACE-42")]
    users = [
        auth_service.create_user(setup, f"racer{i}@example.com", "secret123", f"Racer {i}") for i in (1, 2)
    ]
    setup.add(product)
    setup.commit()
    variant_id, user_ids = product.variants[0].id, [u.id for u in users]

    # Both users have the last pair in their saved cart.
    setup.add_all([CartItem(user_id=uid, variant_id=variant_id, quantity=1) for uid in user_ids])
    setup.commit()

    start = threading.Barrier(2)
    results = []

    def checkout(user_id):
        with SessionLocal() as db:
            user = db.get(User, user_id)
            start.wait()  # both threads go at the same instant
            try:
                order_service.place_order(db, user, PlaceOrderRequest(**SHIPPING))
                results.append("ok")
            except ConflictError:
                results.append("conflict")

    try:
        threads = [threading.Thread(target=checkout, args=(uid,)) for uid in user_ids]
        for t in threads:
            t.start()
        for t in threads:
            t.join(timeout=30)

        assert sorted(results) == ["conflict", "ok"]
        setup.expire_all()
        assert setup.get(ProductVariant, variant_id).stock == 0  # never negative
    finally:
        setup.rollback()
        setup.execute(delete(Order).where(Order.user_id.in_(user_ids)))
        setup.execute(delete(CartItem).where(CartItem.user_id.in_(user_ids)))
        setup.execute(delete(Product).where(Product.slug == "zz-last-pair"))
        setup.execute(delete(Category).where(Category.slug == "zz-race"))
        setup.execute(delete(User).where(User.id.in_(user_ids)))
        setup.commit()
        setup.close()
