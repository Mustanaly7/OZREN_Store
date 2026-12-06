"""Catalog tables: Category -> Product -> ProductVariant.

A *product* is a shoe model (e.g. "OZREN Runner"), with a name, description and price.
A *variant* is one buyable item of that product: a specific size + color,
with its own stock count and SKU. Carts and orders point at variants,
because you can't buy "a Runner"; you buy "a Runner, size 42, black".
"""

from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


class Category(Base):
    __tablename__ = "categories"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True)
    # The slug is the URL-friendly name, e.g. "running" in /shop.html?category=running
    slug: Mapped[str] = mapped_column(String(100), unique=True, index=True)
    description: Mapped[str | None] = mapped_column(Text)

    products: Mapped[list["Product"]] = relationship(back_populates="category")

    def __repr__(self) -> str:
        return f"<Category {self.slug}>"


class Product(Base):
    __tablename__ = "products"
    __table_args__ = (CheckConstraint("price >= 0", name="price_non_negative"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    # RESTRICT: you can't delete a category that still has products in it.
    category_id: Mapped[int] = mapped_column(
        ForeignKey("categories.id", ondelete="RESTRICT"), index=True
    )
    name: Mapped[str] = mapped_column(String(150))
    slug: Mapped[str] = mapped_column(String(150), unique=True, index=True)
    description: Mapped[str | None] = mapped_column(Text)
    # Numeric (not float) so money is exact: 0.1 + 0.2 really is 0.3.
    price: Mapped[Decimal] = mapped_column(Numeric(10, 2))
    # Path of the main image, e.g. "/media/runner.jpg". Uploads come in Phase 8.
    image_url: Mapped[str | None] = mapped_column(String(500))
    # Admins can hide a product without deleting it (old orders still reference it).
    is_active: Mapped[bool] = mapped_column(default=True, server_default="true")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    category: Mapped[Category] = relationship(back_populates="products")
    # cascade="all, delete-orphan": deleting a product also deletes its variants.
    variants: Mapped[list["ProductVariant"]] = relationship(
        back_populates="product",
        cascade="all, delete-orphan",
        order_by="ProductVariant.id",
    )

    # --- Handy computed values (plain Python, not database columns) ---
    # Pydantic schemas read these just like real columns.

    @property
    def colors(self) -> list[str]:
        """All colors this product comes in, in a stable order."""
        return sorted({v.color for v in self.variants})

    @property
    def sizes(self) -> list[str]:
        """All sizes with stock, sorted by number ("39", "40", "42.5"...)."""
        return sort_sizes({v.size for v in self.variants if v.stock > 0})

    @property
    def in_stock(self) -> bool:
        return any(v.stock > 0 for v in self.variants)

    def __repr__(self) -> str:
        return f"<Product {self.slug} ${self.price}>"


def sort_sizes(sizes) -> list[str]:
    """Sort shoe sizes numerically when possible ("9" before "10"), text otherwise."""

    def key(size: str):
        try:
            return (0, float(size), size)
        except ValueError:
            return (1, 0.0, size)

    return sorted(sizes, key=key)


class ProductVariant(Base):
    __tablename__ = "product_variants"
    __table_args__ = (
        # The same product can't have two "42 / Black" rows.
        UniqueConstraint("product_id", "size", "color", name="uq_variant_product_size_color"),
        # Stock can never go below zero, even if the code has a bug.
        CheckConstraint("stock >= 0", name="stock_non_negative"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), index=True
    )
    size: Mapped[str] = mapped_column(String(10))  # EU size as text, e.g. "42" or "42.5"
    color: Mapped[str] = mapped_column(String(50))
    stock: Mapped[int] = mapped_column(default=0, server_default="0")
    # SKU = Stock Keeping Unit, a unique code for warehouse/inventory.
    sku: Mapped[str] = mapped_column(String(64), unique=True, index=True)

    product: Mapped[Product] = relationship(back_populates="variants")

    def __repr__(self) -> str:
        return f"<Variant {self.sku} stock={self.stock}>"
