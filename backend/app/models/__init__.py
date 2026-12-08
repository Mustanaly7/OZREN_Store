"""Import every model here.

Alembic (and SQLAlchemy relationships that refer to each other by name)
only know about models that have been imported, so `import app.models`
is enough to register all tables on Base.metadata.
"""

from app.models.cart import CartItem
from app.models.catalog import Category, Product, ProductVariant
from app.models.order import Order, OrderItem, OrderStatus
from app.models.user import User, UserRole

__all__ = [
    "CartItem",
    "Category",
    "Order",
    "OrderItem",
    "OrderStatus",
    "Product",
    "ProductVariant",
    "User",
    "UserRole",
]
