"""Customer order endpoints. All require login."""

import redis
from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models import User
from app.redis_client import get_redis
from app.schemas.order import OrderOut, OrderSummary, PlaceOrderRequest
from app.services import order_service

router = APIRouter(prefix="/api/orders", tags=["orders"])


@router.post("", response_model=OrderOut, status_code=status.HTTP_201_CREATED)
def place_order(
    data: PlaceOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    r: redis.Redis = Depends(get_redis),
):
    """Checkout: turn the cart into a 'pending' order and reserve the stock."""
    return order_service.place_order(db, r, user, data)


@router.get("", response_model=list[OrderSummary])
def my_orders(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return order_service.list_user_orders(db, user)


@router.get("/{order_id}", response_model=OrderOut)
def get_order(order_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return order_service.get_user_order(db, user, order_id)


@router.post("/{order_id}/pay", response_model=OrderOut)
def pay_order(order_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Mock payment (no real money). Marks a pending order as paid."""
    return order_service.pay_order(db, user, order_id)


@router.post("/{order_id}/cancel", response_model=OrderOut)
def cancel_order(order_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Cancel an unpaid order; its pairs go back into stock."""
    return order_service.cancel_order(db, user, order_id)
