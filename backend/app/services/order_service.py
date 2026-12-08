"""Placing, paying for, cancelling and managing orders.

The important part is place_order(): it must never sell a shoe we don't have,
even if two customers click "Place order" for the last pair at the same moment.
"""

import math
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models import Order, OrderItem, OrderStatus, ProductVariant, User
from app.schemas.order import PlaceOrderRequest
from app.services import cart_service
from app.services.errors import ConflictError, NotFoundError

# Which status changes an admin may make. Anything else is refused.
ALLOWED_TRANSITIONS = {
    OrderStatus.PENDING: {OrderStatus.PAID, OrderStatus.CANCELLED},
    OrderStatus.PAID: {OrderStatus.SHIPPED, OrderStatus.CANCELLED},
    OrderStatus.SHIPPED: set(),  # final
    OrderStatus.CANCELLED: set(),  # final
}


# ---------------------------------------------------------------------
# Checkout
# ---------------------------------------------------------------------


def place_order(db: Session, user: User, data: PlaceOrderRequest) -> Order:
    """Turn the user's cart into an order, all in ONE database transaction.

    1. Read the user's saved cart (variant ids + quantities).
    2. Lock those variant rows with SELECT ... FOR UPDATE. Any other checkout
       touching the same rows now waits until we finish, so two people can't
       both buy the last pair.
    3. Re-check stock and read the current prices.
    4. Create the order + items (copying unit_price), decrement stock, and
       empty the cart.
    5. Commit: the order, the stock changes and the empty cart are saved together.
    If anything fails, the whole transaction rolls back: no order, no stock
    change, and the cart is still there.
    """
    quantities = cart_service.get_quantities(db, user)
    if not quantities:
        raise ConflictError("Your cart is empty")

    try:
        # Lock rows in id order: if two checkouts lock the same rows, they do it
        # in the same order, which prevents deadlocks.
        variants = db.scalars(
            select(ProductVariant)
            .where(ProductVariant.id.in_(quantities.keys()))
            .options(joinedload(ProductVariant.product))
            .order_by(ProductVariant.id)
            .with_for_update(of=ProductVariant)
        ).all()
        by_id = {v.id: v for v in variants}

        problems = []
        for variant_id, qty in quantities.items():
            variant = by_id.get(variant_id)
            if variant is None or not variant.product.is_active:
                problems.append("An item in your cart is no longer available.")
            elif variant.stock < qty:
                left = f"only {variant.stock} left" if variant.stock else "sold out"
                problems.append(f"{variant.product.name} ({variant.size}, {variant.color}): {left}.")
        if problems:
            raise ConflictError("Some items changed: " + " ".join(problems) + " Please review your cart.")

        order = Order(
            user_id=user.id,
            status=OrderStatus.PENDING,
            total_amount=Decimal("0.00"),
            shipping_name=data.shipping_name,
            shipping_address=data.shipping_address,
            shipping_city=data.shipping_city,
            shipping_postal_code=data.shipping_postal_code,
            shipping_country=data.shipping_country,
            shipping_phone=data.shipping_phone or None,
        )
        total = Decimal("0.00")
        for variant in variants:
            qty = quantities[variant.id]
            price = variant.product.price  # current price, read under the lock
            order.items.append(
                OrderItem(
                    variant_id=variant.id,
                    product_name=variant.product.name,
                    size=variant.size,
                    color=variant.color,
                    sku=variant.sku,
                    unit_price=price,
                    quantity=qty,
                )
            )
            variant.stock -= qty
            total += price * qty
        order.total_amount = total

        if data.expected_total is not None and data.expected_total != total:
            raise ConflictError(
                "Prices have changed since you opened checkout. Please review your order."
            )

        db.add(order)
        cart_service.clear(db, user, commit=False)
        db.commit()
    except Exception:
        db.rollback()  # undo everything, including the stock changes
        raise

    return get_order(db, order.id)


# ---------------------------------------------------------------------
# Customer actions
# ---------------------------------------------------------------------


def _order_query():
    return select(Order).options(selectinload(Order.items), joinedload(Order.user))


def get_order(db: Session, order_id: int) -> Order:
    order = db.scalar(_order_query().where(Order.id == order_id))
    if order is None:
        raise NotFoundError("Order not found")
    return order


def get_user_order(db: Session, user: User, order_id: int) -> Order:
    """A customer's own order. Someone else's order looks exactly like a missing one (404)."""
    order = db.scalar(_order_query().where(Order.id == order_id, Order.user_id == user.id))
    if order is None:
        raise NotFoundError("Order not found")
    return order


def list_user_orders(db: Session, user: User) -> list[Order]:
    return list(
        db.scalars(
            select(Order)
            .where(Order.user_id == user.id)
            .options(selectinload(Order.items))
            .order_by(Order.created_at.desc(), Order.id.desc())
        )
    )


def _lock_order(db: Session, order_id: int, user: User | None = None) -> Order:
    """Load and lock an order row, so two clicks on "Pay" can't both go through."""
    query = select(Order).where(Order.id == order_id).with_for_update()
    if user is not None:
        query = query.where(Order.user_id == user.id)
    order = db.scalar(query)
    if order is None:
        raise NotFoundError("Order not found")
    return order


def _restock(db: Session, order: Order) -> None:
    """Put the pairs from a cancelled order back in stock."""
    variant_ids = [item.variant_id for item in order.items if item.variant_id is not None]
    variants = {
        v.id: v
        for v in db.scalars(
            select(ProductVariant)
            .where(ProductVariant.id.in_(variant_ids))
            .order_by(ProductVariant.id)
            .with_for_update()
        )
    }
    for item in order.items:
        variant = variants.get(item.variant_id)
        if variant is not None:  # the variant may have been deleted since
            variant.stock += item.quantity


def pay_order(db: Session, user: User, order_id: int) -> Order:
    """Mock payment: no real money moves; we just mark the order as paid."""
    order = _lock_order(db, order_id, user)
    if order.status != OrderStatus.PENDING:
        db.rollback()
        raise ConflictError(f"This order is already {order.status.value}")
    order.status = OrderStatus.PAID
    order.paid_at = datetime.now(UTC)
    db.commit()
    return get_order(db, order.id)


def cancel_order(db: Session, user: User, order_id: int) -> Order:
    """Customers may cancel an order until it's paid. The stock is returned."""
    order = _lock_order(db, order_id, user)
    if order.status != OrderStatus.PENDING:
        db.rollback()
        raise ConflictError("Only unpaid orders can be cancelled. Contact us for a refund.")
    _restock(db, order)
    order.status = OrderStatus.CANCELLED
    db.commit()
    return get_order(db, order.id)


# ---------------------------------------------------------------------
# Admin
# ---------------------------------------------------------------------


def list_orders(
    db: Session, status: OrderStatus | None, q: str | None, page: int, page_size: int
) -> dict:
    base = select(Order).join(Order.user)
    if status is not None:
        base = base.where(Order.status == status)
    if q:
        q = q.strip()
        conditions = [User.email.ilike(f"%{q}%"), Order.shipping_name.ilike(f"%{q}%")]
        if q.lstrip("#").isdigit():
            conditions.append(Order.id == int(q.lstrip("#")))
        base = base.where(or_(*conditions))

    total = db.scalar(select(func.count()).select_from(base.subquery()))
    items = db.scalars(
        base.options(selectinload(Order.items), joinedload(Order.user))
        .order_by(Order.created_at.desc(), Order.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).unique()
    return {
        "items": list(items),
        "total": total,
        "page": page,
        "page_size": page_size,
        "pages": math.ceil(total / page_size) if total else 0,
    }


def admin_set_status(db: Session, order_id: int, new_status: OrderStatus) -> Order:
    """Move an order along: pending -> paid -> shipped, or cancel it.

    Cancelling (from pending or paid) returns the pairs to stock.
    """
    order = _lock_order(db, order_id)
    if new_status == order.status:
        db.rollback()
        return get_order(db, order_id)
    if new_status not in ALLOWED_TRANSITIONS[order.status]:
        db.rollback()
        raise ConflictError(f"Can't change an order from {order.status.value} to {new_status.value}")

    if new_status == OrderStatus.CANCELLED:
        _restock(db, order)
    if new_status == OrderStatus.PAID and order.paid_at is None:
        order.paid_at = datetime.now(UTC)
    order.status = new_status
    db.commit()
    return get_order(db, order.id)
