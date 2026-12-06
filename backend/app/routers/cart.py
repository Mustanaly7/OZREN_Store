"""Cart endpoints. Work for guests (cookie cart) and logged-in users."""

import redis
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_cart_key
from app.redis_client import get_redis
from app.schemas.cart import CartItemAdd, CartItemUpdate, CartOut
from app.services import cart_service

router = APIRouter(prefix="/api/cart", tags=["cart"])


@router.get("", response_model=CartOut)
def get_cart(
    key: str = Depends(get_cart_key),
    db: Session = Depends(get_db),
    r: redis.Redis = Depends(get_redis),
):
    return cart_service.build_cart(db, r, key)


@router.post("/items", response_model=CartOut)
def add_item(
    data: CartItemAdd,
    key: str = Depends(get_cart_key),
    db: Session = Depends(get_db),
    r: redis.Redis = Depends(get_redis),
):
    """Add pairs of a variant (adds to what's already in the cart)."""
    cart_service.add_item(db, r, key, data.variant_id, data.quantity)
    return cart_service.build_cart(db, r, key)


@router.patch("/items/{variant_id}", response_model=CartOut)
def update_item(
    variant_id: int,
    data: CartItemUpdate,
    key: str = Depends(get_cart_key),
    db: Session = Depends(get_db),
    r: redis.Redis = Depends(get_redis),
):
    """Set the exact quantity. 0 removes the item."""
    cart_service.set_quantity(db, r, key, variant_id, data.quantity)
    return cart_service.build_cart(db, r, key)


@router.delete("/items/{variant_id}", response_model=CartOut)
def remove_item(
    variant_id: int,
    key: str = Depends(get_cart_key),
    db: Session = Depends(get_db),
    r: redis.Redis = Depends(get_redis),
):
    cart_service.remove_item(r, key, variant_id)
    return cart_service.build_cart(db, r, key)


@router.delete("", response_model=CartOut)
def clear_cart(
    key: str = Depends(get_cart_key),
    db: Session = Depends(get_db),
    r: redis.Redis = Depends(get_redis),
):
    cart_service.clear(r, key)
    return cart_service.build_cart(db, r, key)
