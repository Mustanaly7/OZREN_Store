"""Request/response shapes for the catalog.

Money is a Decimal, so it is sent to the browser as a string ("129.99")
to stay exact. In JavaScript, use Number(product.price) to do math with it.
"""

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

# Reusable field types
Price = Annotated[Decimal, Field(ge=0, max_digits=10, decimal_places=2)]
Stock = Annotated[int, Field(ge=0)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)]
Slug = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=150, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$"),
]
Size = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=10)]
Color = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]
Sku = Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, min_length=1, max_length=64)]


class ORMModel(BaseModel):
    """Base for response schemas: lets Pydantic read SQLAlchemy objects."""

    model_config = ConfigDict(from_attributes=True)


# ---------- Public responses ----------


class CategoryOut(ORMModel):
    id: int
    name: str
    slug: str
    description: str | None


class VariantOut(ORMModel):
    id: int
    size: str
    color: str
    stock: int
    sku: str


class ProductListItem(ORMModel):
    """A product card in the shop grid (no variant details)."""

    id: int
    name: str
    slug: str
    price: Decimal
    image_url: str | None
    category: CategoryOut
    colors: list[str]
    sizes: list[str]  # only sizes that are in stock
    in_stock: bool


class ProductDetail(ProductListItem):
    """The full product page: everything above plus description and variants."""

    description: str | None
    variants: list[VariantOut]


class ProductPage(BaseModel):
    """One page of results, plus the info needed to draw pagination buttons."""

    items: list[ProductListItem]
    total: int
    page: int
    page_size: int
    pages: int


class CatalogFilters(BaseModel):
    """Options for the shop's filter sidebar."""

    colors: list[str]
    sizes: list[str]
    min_price: Decimal | None
    max_price: Decimal | None


class ProductQuery(BaseModel):
    """Query string for GET /api/products, e.g. ?category=running&size=42&sort=price_asc"""

    category: str | None = Field(default=None, description="Category slug")
    q: str | None = Field(default=None, max_length=100, description="Search in name and description")
    size: str | None = Field(default=None, description="Only products with this size in stock")
    color: str | None = Field(default=None, description="Only products with this color in stock")
    min_price: Decimal | None = Field(default=None, ge=0)
    max_price: Decimal | None = Field(default=None, ge=0)
    sort: Literal["newest", "price_asc", "price_desc", "name"] = "newest"
    page: int = Field(default=1, ge=1)
    page_size: int = Field(default=12, ge=1, le=48)


# ---------- Admin requests ----------


class CategoryCreate(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    slug: Slug | None = Field(default=None, description="Leave empty to generate from the name")
    description: str | None = None


class CategoryUpdate(BaseModel):
    """PATCH: only the fields you send are changed."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)] | None = None
    slug: Slug | None = None
    description: str | None = None


class VariantCreate(BaseModel):
    size: Size
    color: Color
    stock: Stock = 0
    sku: Sku | None = Field(default=None, description="Leave empty to generate one")


class VariantUpdate(BaseModel):
    size: Size | None = None
    color: Color | None = None
    stock: Stock | None = None
    sku: Sku | None = None


class ProductCreate(BaseModel):
    category_id: int
    name: Name
    slug: Slug | None = Field(default=None, description="Leave empty to generate from the name")
    description: str | None = None
    price: Price
    image_url: str | None = Field(default=None, max_length=500)
    is_active: bool = True
    variants: list[VariantCreate] = []


class ProductUpdate(BaseModel):
    category_id: int | None = None
    name: Name | None = None
    slug: Slug | None = None
    description: str | None = None
    price: Price | None = None
    image_url: str | None = Field(default=None, max_length=500)
    is_active: bool | None = None


# ---------- Admin responses ----------


class AdminProductOut(ProductDetail):
    """Like ProductDetail, plus fields only admins need."""

    category_id: int
    is_active: bool
    created_at: datetime
    updated_at: datetime


class AdminProductPage(BaseModel):
    items: list[AdminProductOut]
    total: int
    page: int
    page_size: int
    pages: int


class AdminProductQuery(ProductQuery):
    """Admin list: same filters as the shop, plus hidden products."""

    include_inactive: bool = True
    # Note: in the admin, size/color filters also match sold-out variants
    # (see catalog_service.list_products, in_stock_only=False).
