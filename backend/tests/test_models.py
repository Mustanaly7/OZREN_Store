"""Check that the database itself enforces our most important rules."""

from decimal import Decimal

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.models import Category, Product, ProductVariant, User, UserRole


def make_product(db) -> Product:
    category = Category(name="Test Cat", slug="test-cat")
    product = Product(category=category, name="Test Shoe", slug="test-shoe", price=Decimal("10.00"))
    db.add(product)
    db.flush()
    return product


def test_new_user_defaults_to_user_role(db):
    user = User(email="t@example.com", password_hash="x", full_name="Test")
    db.add(user)
    db.flush()
    assert user.role == UserRole.USER
    assert user.is_active is True


def test_invalid_role_is_rejected_by_database(db):
    db.add(User(email="t@example.com", password_hash="x", full_name="Test"))
    db.flush()
    with pytest.raises(IntegrityError):
        with db.begin_nested():
            db.execute(text("UPDATE users SET role = 'superuser' WHERE email = 't@example.com'"))


def test_stock_cannot_go_negative(db):
    product = make_product(db)
    with pytest.raises(IntegrityError):
        with db.begin_nested():
            product.variants.append(ProductVariant(size="42", color="Black", stock=-1, sku="T-42-BLK"))
            db.flush()


def test_duplicate_size_and_color_is_rejected(db):
    product = make_product(db)
    product.variants.append(ProductVariant(size="42", color="Black", stock=1, sku="T-1"))
    db.flush()
    with pytest.raises(IntegrityError):
        with db.begin_nested():
            product.variants.append(ProductVariant(size="42", color="Black", stock=1, sku="T-2"))
            db.flush()


def test_deleting_product_deletes_its_variants(db):
    product = make_product(db)
    product.variants.append(ProductVariant(size="42", color="Black", stock=1, sku="T-1"))
    db.flush()
    db.delete(product)
    db.flush()
    assert db.query(ProductVariant).filter_by(sku="T-1").first() is None
