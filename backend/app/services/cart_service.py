"""Shopping carts.

There are two kinds of cart, stored in two different places:

- A **guest** cart lives in the guest's own browser (Redux + localStorage, see
  frontend/js/store.js). The server stores nothing for guests. The browser sends
  the cart's {variant_id: quantity} pairs to POST /api/cart/preview, and we answer
  with names, prices and stock (preview_cart below).
- A **logged-in user's** cart is saved in Postgres, in the `cart_items` table, so it
  follows them to any device. On login or signup the browser sends its guest cart
  to POST /api/cart/merge (merge_guest_cart below) and then forgets it.

Either way, only ids and quantities are stored. Names, prices and stock are always
read fresh from the catalog, so a cart can never show an old price.
"""

from decimal import Decimal

from sqlalchemy import delete, select
from sqlalchemy.orm import Session, joinedload

from app.models import CartItem, ProductVariant, User
from app.schemas.cart import MAX_QTY_PER_ITEM
from app.services.errors import ConflictError, NotFoundError

# ---------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------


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


def _row(db: Session, user: User, variant_id: int) -> CartItem | None:
    return db.get(CartItem, (user.id, variant_id))


def get_quantities(db: Session, user: User) -> dict[int, int]:
    """A user's saved cart as {variant_id: quantity}."""
    rows = db.scalars(select(CartItem).where(CartItem.user_id == user.id))
    return {row.variant_id: row.quantity for row in rows}


# ---------------------------------------------------------------------
# Reading a cart
# ---------------------------------------------------------------------


def _price_cart(db: Session, quantities: dict[int, int]) -> tuple[dict, dict[int, int]]:
    """Turn {variant_id: quantity} into a full cart with fresh product data.

    Problems are fixed as we go, each with a message for the customer:
    - Variant deleted or product hidden -> removed
    - Sold out                          -> removed
    - Fewer left than in the cart       -> quantity lowered

    Returns (cart, fixes). `fixes` is {variant_id: new quantity}, where 0 means
    "removed", so the caller can save the corrections.
    """
    variants = _load_variants(db, quantities.keys())
    items, messages, fixes = [], [], {}

    for variant_id, qty in quantities.items():
        variant = variants.get(variant_id)
        if variant is None or not variant.product.is_active:
            fixes[variant_id] = 0
            messages.append("An item in your cart is no longer available and was removed.")
            continue
        if variant.stock == 0:
            fixes[variant_id] = 0
            messages.append(f"{_label(variant)} is sold out and was removed.")
            continue
        allowed = min(variant.stock, MAX_QTY_PER_ITEM)
        if qty > allowed:
            qty = fixes[variant_id] = allowed
            if variant.stock <= MAX_QTY_PER_ITEM:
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

    # Show items in a stable order (by product name, then color and size).
    items.sort(key=lambda i: (i["product_name"], i["color"], i["size"]))
    cart = {
        "items": items,
        "item_count": sum(i["quantity"] for i in items),
        "subtotal": sum((i["line_total"] for i in items), Decimal("0.00")),
        "messages": list(dict.fromkeys(messages)),  # remove duplicate messages
    }
    return cart, fixes


def preview_cart(db: Session, quantities: dict[int, int]) -> dict:
    """A guest's cart (sent by the browser) with names, prices and stock.

    Nothing is saved: the browser stores the corrected quantities itself.
    """
    cart, _fixes = _price_cart(db, quantities)
    return cart


def get_cart(db: Session, user: User) -> dict:
    """A user's saved cart, with any sold-out or hidden items fixed in the database too."""
    cart, fixes = _price_cart(db, get_quantities(db, user))
    if fixes:
        for variant_id, new_qty in fixes.items():
            row = _row(db, user, variant_id)
            if row is None:
                continue
            if new_qty == 0:
                db.delete(row)
            else:
                row.quantity = new_qty
        db.commit()
    return cart


# ---------------------------------------------------------------------
# Changing a user's cart
# ---------------------------------------------------------------------


def add_item(db: Session, user: User, variant_id: int, quantity: int) -> None:
    """Add pairs of a variant (on top of what's already in the cart)."""
    variant = _buyable_variant(db, variant_id)
    if variant.stock == 0:
        raise ConflictError(f"{_label(variant)} is sold out")

    row = _row(db, user, variant_id)
    current = row.quantity if row else 0
    new_qty = current + quantity
    allowed = min(variant.stock, MAX_QTY_PER_ITEM)
    if new_qty > allowed:
        if variant.stock <= MAX_QTY_PER_ITEM:
            raise ConflictError(
                f"Only {variant.stock} left in stock"
                + (f" (you already have {current} in your cart)" if current else "")
            )
        raise ConflictError(f"You can add at most {MAX_QTY_PER_ITEM} of one item")

    if row is None:
        db.add(CartItem(user_id=user.id, variant_id=variant_id, quantity=new_qty))
    else:
        row.quantity = new_qty
    db.commit()


def set_quantity(db: Session, user: User, variant_id: int, quantity: int) -> None:
    """Set the exact quantity. 0 removes the item."""
    row = _row(db, user, variant_id)
    if row is None:
        raise NotFoundError("This item is not in your cart")
    if quantity == 0:
        db.delete(row)
        db.commit()
        return
    variant = _buyable_variant(db, variant_id)
    if quantity > variant.stock:
        raise ConflictError(f"Only {variant.stock} left in stock")
    row.quantity = quantity
    db.commit()


def remove_item(db: Session, user: User, variant_id: int) -> None:
    db.execute(delete(CartItem).where(CartItem.user_id == user.id, CartItem.variant_id == variant_id))
    db.commit()


def clear(db: Session, user: User, *, commit: bool = True) -> None:
    """Empty the cart. place_order() passes commit=False so emptying the cart
    is part of its own transaction: the order and the empty cart are saved together."""
    db.execute(delete(CartItem).where(CartItem.user_id == user.id))
    if commit:
        db.commit()


def merge_guest_cart(db: Session, user: User, guest_quantities: dict[int, int]) -> None:
    """On login/signup: add the browser's guest cart into the user's saved cart.

    If both carts have the same shoe, the quantities are added together,
    capped at the stock (and the per-item maximum). Sold-out, hidden or
    unknown shoes are skipped.
    """
    if not guest_quantities:
        return
    variants = _load_variants(db, guest_quantities.keys())
    saved = {row.variant_id: row for row in db.scalars(select(CartItem).where(CartItem.user_id == user.id))}

    for variant_id, guest_qty in guest_quantities.items():
        variant = variants.get(variant_id)
        if variant is None or not variant.product.is_active or variant.stock == 0:
            continue
        row = saved.get(variant_id)
        merged = min((row.quantity if row else 0) + guest_qty, variant.stock, MAX_QTY_PER_ITEM)
        if row is None:
            db.add(CartItem(user_id=user.id, variant_id=variant_id, quantity=merged))
        else:
            row.quantity = merged
    db.commit()
