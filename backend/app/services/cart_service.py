"""Shopping carts stored in Redis.

Why Redis? Carts change constantly and don't need to live forever, so a fast
in-memory store fits better than Postgres. Each cart is a Redis *hash*:

    cart:guest:{uuid}   ->  {"12": "2", "57": "1"}    (variant_id -> quantity), expires after 7 days
    cart:user:{user_id} ->  same shape, no expiry

Redis only stores ids and quantities. Names, prices and stock are always read
fresh from Postgres, so the cart can never show an old price.
"""

from decimal import Decimal

import redis
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models import ProductVariant
from app.schemas.cart import MAX_QTY_PER_ITEM
from app.services.errors import ConflictError, NotFoundError

GUEST_CART_TTL_SECONDS = 7 * 24 * 60 * 60  # 7 days


def guest_key(cart_id: str) -> str:
    return f"cart:guest:{cart_id}"


def user_key(user_id: int) -> str:
    return f"cart:user:{user_id}"


def _touch(r: redis.Redis, key: str) -> None:
    """Guest carts expire 7 days after the last change; user carts never expire."""
    if key.startswith("cart:guest:"):
        r.expire(key, GUEST_CART_TTL_SECONDS)


def get_quantities(r: redis.Redis, key: str) -> dict[int, int]:
    """Read the raw cart: {variant_id: quantity}."""
    return {int(variant_id): int(qty) for variant_id, qty in r.hgetall(key).items()}


def _load_variants(db: Session, variant_ids) -> dict[int, ProductVariant]:
    if not variant_ids:
        return {}
    variants = db.scalars(
        select(ProductVariant)
        .where(ProductVariant.id.in_(list(variant_ids)))
        .options(joinedload(ProductVariant.product))
    )
    return {v.id: v for v in variants}


def _buyable_variant(db: Session, variant_id: int) -> ProductVariant:
    variant = db.scalar(
        select(ProductVariant)
        .where(ProductVariant.id == variant_id)
        .options(joinedload(ProductVariant.product))
    )
    if variant is None or not variant.product.is_active:
        raise NotFoundError("This product is no longer available")
    return variant


def _label(variant: ProductVariant) -> str:
    return f"{variant.product.name} ({variant.size}, {variant.color})"


# ---------------------------------------------------------------------
# Reading the cart
# ---------------------------------------------------------------------


def build_cart(db: Session, r: redis.Redis, key: str) -> dict:
    """The cart with fresh product data, fixing problems as we go.

    - Variant deleted or product hidden -> removed
    - Sold out                          -> removed
    - Fewer left than in the cart       -> quantity lowered
    Each fix adds a message so the customer knows what changed.
    """
    quantities = get_quantities(r, key)
    variants = _load_variants(db, quantities.keys())
    items, messages = [], []

    for variant_id, qty in quantities.items():
        variant = variants.get(variant_id)
        if variant is None or not variant.product.is_active:
            r.hdel(key, variant_id)
            messages.append("An item in your cart is no longer available and was removed.")
            continue
        if variant.stock == 0:
            r.hdel(key, variant_id)
            messages.append(f"{_label(variant)} is sold out and was removed.")
            continue
        allowed = min(variant.stock, MAX_QTY_PER_ITEM)
        if qty > allowed:
            qty = allowed
            r.hset(key, variant_id, qty)
            messages.append(f"Only {variant.stock} left of {_label(variant)}; quantity updated.")

        items.append(
            {
                "variant_id": variant.id,
                "product_id": variant.product.id,
                "product_name": variant.product.name,
                "product_slug": variant.product.slug,
                "image_url": variant.product.image_url,
                "size": variant.size,
                "color": variant.color,
                "sku": variant.sku,
                "unit_price": variant.product.price,
                "quantity": qty,
                "line_total": variant.product.price * qty,
                "stock": variant.stock,
            }
        )

    # Show items in a stable order (by product name, then size).
    items.sort(key=lambda i: (i["product_name"], i["color"], i["size"]))
    return {
        "items": items,
        "item_count": sum(i["quantity"] for i in items),
        "subtotal": sum((i["line_total"] for i in items), Decimal("0.00")),
        "messages": list(dict.fromkeys(messages)),  # remove duplicate messages
    }


# ---------------------------------------------------------------------
# Changing the cart
# ---------------------------------------------------------------------


def add_item(db: Session, r: redis.Redis, key: str, variant_id: int, quantity: int) -> None:
    variant = _buyable_variant(db, variant_id)
    if variant.stock == 0:
        raise ConflictError(f"{_label(variant)} is sold out")

    current = int(r.hget(key, variant_id) or 0)
    new_qty = current + quantity
    allowed = min(variant.stock, MAX_QTY_PER_ITEM)
    if new_qty > allowed:
        if variant.stock <= MAX_QTY_PER_ITEM:
            raise ConflictError(
                f"Only {variant.stock} left in stock"
                + (f" (you already have {current} in your cart)" if current else "")
            )
        raise ConflictError(f"You can add at most {MAX_QTY_PER_ITEM} of one item")

    r.hset(key, variant_id, new_qty)
    _touch(r, key)


def set_quantity(db: Session, r: redis.Redis, key: str, variant_id: int, quantity: int) -> None:
    if not r.hexists(key, variant_id):
        raise NotFoundError("This item is not in your cart")
    if quantity == 0:
        remove_item(r, key, variant_id)
        return
    variant = _buyable_variant(db, variant_id)
    if quantity > variant.stock:
        raise ConflictError(f"Only {variant.stock} left in stock")
    r.hset(key, variant_id, quantity)
    _touch(r, key)


def remove_item(r: redis.Redis, key: str, variant_id: int) -> None:
    r.hdel(key, variant_id)


def clear(r: redis.Redis, key: str) -> None:
    r.delete(key)


def merge_guest_cart(db: Session, r: redis.Redis, cart_id: str, user_id: int) -> None:
    """On login/signup: move the guest cart into the user's cart, then delete it.

    If both carts have the same shoe, the quantities are added together,
    capped at the stock (and the per-item maximum).
    """
    g_key, u_key = guest_key(cart_id), user_key(user_id)
    guest_items = get_quantities(r, g_key)
    if not guest_items:
        r.delete(g_key)
        return

    user_items = get_quantities(r, u_key)
    variants = _load_variants(db, guest_items.keys())

    # A pipeline sends all the commands to Redis in one go (MULTI/EXEC transaction).
    pipe = r.pipeline()
    for variant_id, guest_qty in guest_items.items():
        variant = variants.get(variant_id)
        if variant is None or not variant.product.is_active or variant.stock == 0:
            continue
        merged = min(user_items.get(variant_id, 0) + guest_qty, variant.stock, MAX_QTY_PER_ITEM)
        pipe.hset(u_key, variant_id, merged)
    pipe.delete(g_key)
    pipe.execute()
