from datetime import datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.models import OrderStatus


def _text(max_length: int, min_length: int = 1):
    return Annotated[str, StringConstraints(strip_whitespace=True, min_length=min_length, max_length=max_length)]


class PlaceOrderRequest(BaseModel):
    """What the checkout form sends."""

    shipping_name: _text(120)
    shipping_address: _text(255)
    shipping_city: _text(100)
    shipping_postal_code: _text(20)
    shipping_country: _text(100)
    shipping_phone: _text(30, min_length=0) | None = None
    # The total the customer saw on the checkout page. If prices changed since,
    # we refuse the order instead of charging a different amount by surprise.
    expected_total: Decimal | None = Field(default=None, ge=0)


class OrderItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    variant_id: int | None
    product_name: str
    size: str
    color: str
    sku: str
    unit_price: Decimal
    quantity: int
    line_total: Decimal


class OrderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    status: OrderStatus
    total_amount: Decimal
    shipping_name: str
    shipping_address: str
    shipping_city: str
    shipping_postal_code: str
    shipping_country: str
    shipping_phone: str | None
    created_at: datetime
    paid_at: datetime | None
    items: list[OrderItemOut]


class OrderSummary(BaseModel):
    """One row in "My orders" (no item details)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    status: OrderStatus
    total_amount: Decimal
    created_at: datetime
    item_count: int


# ---------- Admin ----------


class OrderCustomer(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: str
    full_name: str


class AdminOrderOut(OrderOut):
    user: OrderCustomer


class AdminOrderSummary(OrderSummary):
    user: OrderCustomer


class AdminOrderPage(BaseModel):
    items: list[AdminOrderSummary]
    total: int
    page: int
    page_size: int
    pages: int


class OrderStatusUpdate(BaseModel):
    status: OrderStatus
