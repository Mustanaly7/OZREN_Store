"""Admin catalog management: /api/admin/categories, /products, /variants.

Every route here requires an admin (router-level dependency).
Phase 8 builds the admin dashboard pages on top of these endpoints.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.deps import require_admin
from app.schemas.catalog import (
    AdminProductOut,
    AdminProductPage,
    AdminProductQuery,
    CategoryCreate,
    CategoryOut,
    CategoryUpdate,
    ProductCreate,
    ProductUpdate,
    VariantCreate,
    VariantOut,
    VariantUpdate,
)
from app.services import catalog_service

router = APIRouter(
    prefix="/api/admin", tags=["admin: catalog"], dependencies=[Depends(require_admin)]
)

NO_CONTENT = status.HTTP_204_NO_CONTENT

# ---------- Categories ----------


@router.post("/categories", response_model=CategoryOut, status_code=status.HTTP_201_CREATED)
def create_category(data: CategoryCreate, db: Session = Depends(get_db)):
    return catalog_service.create_category(db, data)


@router.patch("/categories/{category_id}", response_model=CategoryOut)
def update_category(category_id: int, data: CategoryUpdate, db: Session = Depends(get_db)):
    return catalog_service.update_category(db, category_id, data)


@router.delete("/categories/{category_id}", status_code=NO_CONTENT)
def delete_category(category_id: int, db: Session = Depends(get_db)):
    catalog_service.delete_category(db, category_id)
    return Response(status_code=NO_CONTENT)


# ---------- Products ----------


@router.get("/products", response_model=AdminProductPage)
def list_products(params: Annotated[AdminProductQuery, Query()], db: Session = Depends(get_db)):
    """All products, including hidden ones, with the same filters as the shop."""
    return catalog_service.list_products(
        db, params, include_inactive=params.include_inactive, in_stock_only=False
    )


@router.get("/products/{product_id}", response_model=AdminProductOut)
def get_product(product_id: int, db: Session = Depends(get_db)):
    return catalog_service.get_product(db, product_id)


@router.post("/products", response_model=AdminProductOut, status_code=status.HTTP_201_CREATED)
def create_product(data: ProductCreate, db: Session = Depends(get_db)):
    """Create a product, optionally with its variants in the same request."""
    return catalog_service.create_product(db, data)


@router.patch("/products/{product_id}", response_model=AdminProductOut)
def update_product(product_id: int, data: ProductUpdate, db: Session = Depends(get_db)):
    """Change only the fields you send. To hide a product, send {"is_active": false}."""
    return catalog_service.update_product(db, product_id, data)


@router.delete("/products/{product_id}", status_code=NO_CONTENT)
def delete_product(product_id: int, db: Session = Depends(get_db)):
    catalog_service.delete_product(db, product_id)
    return Response(status_code=NO_CONTENT)


@router.post("/products/{product_id}/image", response_model=AdminProductOut)
def upload_product_image(product_id: int, file: UploadFile, db: Session = Depends(get_db)):
    """Upload a JPG/PNG/WEBP photo (max 5 MB). Replaces the old photo.

    A plain `def` (not `async def`) on purpose: the database and file writes below
    are blocking calls. FastAPI runs `def` routes in a worker thread; inside an
    `async def` they would freeze the whole server until they finish.
    """
    # Read at most 1 byte more than the limit, so a huge upload can't fill the memory.
    data = file.file.read(settings.max_upload_mb * 1024 * 1024 + 1)
    return catalog_service.set_product_image(db, product_id, data)


@router.delete("/products/{product_id}/image", response_model=AdminProductOut)
def delete_product_image(product_id: int, db: Session = Depends(get_db)):
    return catalog_service.remove_product_image(db, product_id)


# ---------- Variants ----------


@router.post(
    "/products/{product_id}/variants", response_model=VariantOut, status_code=status.HTTP_201_CREATED
)
def create_variant(product_id: int, data: VariantCreate, db: Session = Depends(get_db)):
    return catalog_service.create_variant(db, product_id, data)


@router.patch("/variants/{variant_id}", response_model=VariantOut)
def update_variant(variant_id: int, data: VariantUpdate, db: Session = Depends(get_db)):
    """Most common use: update stock, e.g. {"stock": 25}."""
    return catalog_service.update_variant(db, variant_id, data)


@router.delete("/variants/{variant_id}", status_code=NO_CONTENT)
def delete_variant(variant_id: int, db: Session = Depends(get_db)):
    catalog_service.delete_variant(db, variant_id)
    return Response(status_code=NO_CONTENT)
