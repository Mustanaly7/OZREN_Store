from decimal import Decimal

from pydantic import BaseModel, Field

# Most pairs of one variant allowed in a cart (also stops silly numbers like 99999).
MAX_QTY_PER_ITEM = 10


class CartItemAdd(BaseModel):
    variant_id: int
    quantity: int = Field(default=1, ge=1, le=MAX_QTY_PER_ITEM)


class CartItemUpdate(BaseModel):
    quantity: int = Field(ge=0, le=MAX_QTY_PER_ITEM, description="0 removes the item")


class CartItemOut(BaseModel):
    variant_id: int
    product_id: int
    product_name: str
    product_slug: str
    image_url: str | None
    size: str
    color: str
    sku: str
    unit_price: Decimal
    quantity: int
    line_total: Decimal
    stock: int  # so the page can limit the quantity picker


class CartOut(BaseModel):
    items: list[CartItemOut]
    item_count: int  # total pairs, shown on the header badge
    subtotal: Decimal
    # Things we fixed automatically, e.g. "OZREN Aero (42, Black) is sold out and was removed."
    messages: list[str] = []
