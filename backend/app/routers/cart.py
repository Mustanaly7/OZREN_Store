"""Cart endpoints.

Guests: their cart lives in the browser (Redux + localStorage). They only use
`POST /api/cart/preview` to get names, prices and stock for it.

Logged-in users: their cart is saved in the database. Every change returns the
whole updated cart, so the page can simply redraw. `POST /api/cart/merge` adds
the guest cart into the user's cart right after login or signup.
"""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db import get_db
from app.deps import get_current_user
from app.models import User
from app.schemas.cart import CartItemAdd, CartItemUpdate, CartOut, GuestCartIn
from app.services import cart_service

router = APIRouter(prefix="/api/cart", tags=["cart"])


# ---- Guests (no login needed) ----


@router.post("/preview", response_model=CartOut)
def preview_guest_cart(data: GuestCartIn, db: Session = Depends(get_db)):
    """Price a guest's cart. Nothing is saved; sold-out items are dropped and
    quantities are lowered to the stock, with a message for each fix."""
    return cart_service.preview_cart(db, data.quantities())


# ---- Logged-in users ----


@router.post("/merge", response_model=CartOut)
def merge_guest_cart(
    data: GuestCartIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)
):
    """Add the browser's guest cart into this user's saved cart (capped at stock)."""
    cart_service.merge_guest_cart(db, user, data.quantities())
    return cart_service.get_cart(db, user)


@router.get("", response_model=CartOut)
def get_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return cart_service.get_cart(db, user)


@router.post("/items", response_model=CartOut)
def add_item(data: CartItemAdd, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Add pairs of a variant (adds to what's already in the cart)."""
    cart_service.add_item(db, user, data.variant_id, data.quantity)
    return cart_service.get_cart(db, user)


@router.patch("/items/{variant_id}", response_model=CartOut)
def update_item(
    variant_id: int,
    data: CartItemUpdate,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Set the exact quantity. 0 removes the item."""
    cart_service.set_quantity(db, user, variant_id, data.quantity)
    return cart_service.get_cart(db, user)


@router.delete("/items/{variant_id}", response_model=CartOut)
def remove_item(variant_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cart_service.remove_item(db, user, variant_id)
    return cart_service.get_cart(db, user)


@router.delete("", response_model=CartOut)
def clear_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cart_service.clear(db, user)
    return cart_service.get_cart(db, user)
