"""Saved shopping carts of logged-in users.

Guests don't have rows here: a guest's cart lives in their own browser
(Redux + localStorage, see frontend/js/store.js). When a guest logs in or
signs up, the browser sends that cart to POST /api/cart/merge and it lands here.

One row = one shoe variant in one user's cart. Only ids and quantities are
stored; names, prices and stock are always read fresh from the catalog, so the
cart can never show an old price.
"""

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base


class CartItem(Base):
    __tablename__ = "cart_items"
    __table_args__ = (CheckConstraint("quantity > 0", name="quantity_positive"),)

    # The pair (user_id, variant_id) is the primary key: a user can have each
    # variant in their cart only once (adding it again raises the quantity).
    # CASCADE: deleting a user or a variant also removes it from carts.
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    variant_id: Mapped[int] = mapped_column(
        ForeignKey("product_variants.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    quantity: Mapped[int]
    added_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    def __repr__(self) -> str:
        return f"<CartItem user={self.user_id} variant={self.variant_id} x{self.quantity}>"
