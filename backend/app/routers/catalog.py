"""Public catalog endpoints: anyone (even guests) can browse the shop."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db import get_db
from app.schemas.catalog import (
    CatalogFilters,
    CategoryOut,
    ProductDetail,
    ProductPage,
    ProductQuery,
)
from app.services import catalog_service

router = APIRouter(prefix="/api", tags=["catalog"])


@router.get("/categories", response_model=list[CategoryOut])
def list_categories(db: Session = Depends(get_db)):
    return catalog_service.list_categories(db)


@router.get("/products", response_model=ProductPage)
def list_products(params: Annotated[ProductQuery, Query()], db: Session = Depends(get_db)):
    """Shop grid. Example: /api/products?category=running&size=42&sort=price_asc&page=2"""
    return catalog_service.list_products(db, params)


# This route must come BEFORE /products/{slug}, otherwise "filters" would be read as a slug.
@router.get("/products/filters", response_model=CatalogFilters)
def get_filters(db: Session = Depends(get_db)):
    """Colors, sizes and price range for the filter sidebar."""
    return catalog_service.get_filters(db)


@router.get("/products/{slug}", response_model=ProductDetail)
def get_product(slug: str, db: Session = Depends(get_db)):
    """Product page with all variants (size, color, stock)."""
    return catalog_service.get_product_by_slug(db, slug)
