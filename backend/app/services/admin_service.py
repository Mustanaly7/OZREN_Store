"""Numbers for the admin dashboard."""

from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models import Order, OrderStatus, Product, ProductVariant, User, UserRole

LOW_STOCK_THRESHOLD = 3


def dashboard_stats(db: Session, low_stock_limit: int = 10) -> dict:
    # Revenue = money from orders that were actually paid (paid or already shipped).
    revenue = db.scalar(
        select(func.coalesce(func.sum(Order.total_amount), 0)).where(
            Order.status.in_([OrderStatus.PAID, OrderStatus.SHIPPED])
        )
    )

    counts = dict(db.execute(select(Order.status, func.count()).group_by(Order.status)).all())
    orders_by_status = {s.value: counts.get(s, 0) for s in OrderStatus}

    low_stock = db.scalars(
        select(ProductVariant)
        .join(ProductVariant.product)
        .where(ProductVariant.stock <= LOW_STOCK_THRESHOLD, Product.is_active.is_(True))
        .options(joinedload(ProductVariant.product))
        .order_by(ProductVariant.stock, Product.name, ProductVariant.size)
        .limit(low_stock_limit)
    ).all()

    recent_orders = db.scalars(
        select(Order)
        .options(selectinload(Order.items), joinedload(Order.user))
        .order_by(Order.created_at.desc(), Order.id.desc())
        .limit(5)
    ).all()

    return {
        "revenue": Decimal(revenue),
        "orders_total": sum(orders_by_status.values()),
        "orders_by_status": orders_by_status,
        "products_active": db.scalar(select(func.count()).where(Product.is_active.is_(True))),
        "products_total": db.scalar(select(func.count()).select_from(Product)),
        "customers": db.scalar(select(func.count()).where(User.role == UserRole.USER)),
        "low_stock": [
            {
                "variant_id": v.id,
                "product_id": v.product.id,
                "product_name": v.product.name,
                "size": v.size,
                "color": v.color,
                "sku": v.sku,
                "stock": v.stock,
            }
            for v in low_stock
        ],
        "recent_orders": recent_orders,
    }
