"""Admin-only endpoints: profile, dashboard stats and orders.
(Catalog management lives in admin_catalog.py.)

`dependencies=[Depends(require_admin)]` on the router protects EVERY route
in this file, so a future route can't accidentally be left unprotected.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import require_admin
from app.models import OrderStatus, User
from app.schemas.admin import DashboardStats
from app.schemas.auth import UserOut
from app.schemas.order import AdminOrderOut, AdminOrderPage, OrderStatusUpdate
from app.services import admin_service, order_service

router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(require_admin)])


@router.get("/whoami", response_model=UserOut)
def admin_whoami(admin: User = Depends(require_admin)):
    """Returns the admin's own profile. Useful for testing that roles work."""
    return admin


@router.get("/stats", response_model=DashboardStats)
def stats(db: Session = Depends(get_db)):
    """Numbers for the dashboard: revenue, orders, low stock, recent orders."""
    return admin_service.dashboard_stats(db)


@router.get("/orders", response_model=AdminOrderPage)
def list_orders(
    status: OrderStatus | None = None,
    q: Annotated[str | None, Query(max_length=100, description="Order #, email or name")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    db: Session = Depends(get_db),
):
    return order_service.list_orders(db, status, q, page, page_size)


@router.get("/orders/{order_id}", response_model=AdminOrderOut)
def get_order(order_id: int, db: Session = Depends(get_db)):
    return order_service.get_order(db, order_id)


@router.patch("/orders/{order_id}/status", response_model=AdminOrderOut)
def update_order_status(order_id: int, data: OrderStatusUpdate, db: Session = Depends(get_db)):
    """pending -> paid/cancelled, paid -> shipped/cancelled. Cancelling restocks the pairs."""
    return order_service.admin_set_status(db, order_id, data.status)
