from decimal import Decimal

import fakeredis
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.db import engine, get_db
from app.main import app
from app.models import Category, Product, ProductVariant
from app.redis_client import get_redis
from app.services import auth_service


@pytest.fixture
def db():
    """A session whose changes are always rolled back after the test.

    We open a transaction on a connection, hand the test a session bound
    to it, and roll everything back at the end, so tests never leave junk
    in the database. `join_transaction_mode="create_savepoint"` means even
    `db.commit()` inside our services only commits a savepoint, which
    the final rollback still undoes.
    """
    connection = engine.connect()
    transaction = connection.begin()
    session = Session(
        bind=connection, join_transaction_mode="create_savepoint", expire_on_commit=False
    )
    try:
        yield session
    finally:
        session.close()
        transaction.rollback()
        connection.close()


CAT = "zz-test"


@pytest.fixture
def shop(db):
    """Three test products: two visible, one hidden. One is fully sold out."""
    category = Category(name="ZZ Test", slug=CAT)
    cheap = Product(category=category, name="ZZ Cheap Runner", slug="zz-cheap", price=Decimal("50.00"),
                    description="light mesh")
    pricey = Product(category=category, name="ZZ Pricey Boot", slug="zz-pricey", price=Decimal("200.00"))
    hidden = Product(category=category, name="ZZ Hidden", slug="zz-hidden", price=Decimal("10.00"),
                     is_active=False)
    cheap.variants = [
        ProductVariant(size="42", color="Black", stock=5, sku="ZZ-C-42-BLK"),
        ProductVariant(size="43", color="White", stock=0, sku="ZZ-C-43-WHT"),  # sold out
    ]
    pricey.variants = [ProductVariant(size="44", color="Brown", stock=0, sku="ZZ-P-44-BRN")]
    hidden.variants = [ProductVariant(size="42", color="Black", stock=9, sku="ZZ-H-42-BLK")]
    db.add_all([cheap, pricey, hidden])
    db.flush()
    return {"category": category, "cheap": cheap, "pricey": pricey, "hidden": hidden}


@pytest.fixture
def admin_client(client, db):
    """The test client, logged in as an admin."""
    auth_service.ensure_admin(db, "boss@example.com", "secret123", "Boss")
    r = client.post("/api/auth/admin/login", json={"email": "boss@example.com", "password": "secret123"})
    assert r.status_code == 200
    return client


@pytest.fixture
def fake_redis():
    """An in-memory Redis just for this test, so real carts are never touched."""
    r = fakeredis.FakeRedis(decode_responses=True)
    yield r
    r.flushall()


@pytest.fixture
def client(db, fake_redis):
    """An HTTP test client using the rolled-back `db` session and the fake Redis."""
    app.dependency_overrides[get_db] = lambda: db
    app.dependency_overrides[get_redis] = lambda: fake_redis
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
