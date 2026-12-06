"""Catalog logic: browsing products for the shop, and editing them for admins."""

import math
import re

from sqlalchemy import Select, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models import Category, Product, ProductVariant
from app.models.catalog import sort_sizes
from app.schemas.catalog import (
    CategoryCreate,
    CategoryUpdate,
    ProductCreate,
    ProductQuery,
    ProductUpdate,
    VariantCreate,
    VariantUpdate,
)
from app.services import media_service
from app.services.errors import ConflictError, NotFoundError

# =====================================================================
# Helpers
# =====================================================================


def slugify(text: str) -> str:
    """'OZREN Trail X!' -> 'ozren-trail-x'"""
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug or "item"


def _unique_slug(db: Session, model, base: str, exclude_id: int | None = None) -> str:
    """Return `base`, or `base-2`, `base-3`... if it's already taken."""
    slug, n = base, 2
    while True:
        query = select(model.id).where(model.slug == slug)
        if exclude_id is not None:
            query = query.where(model.id != exclude_id)
        if db.scalar(query) is None:
            return slug
        slug, n = f"{base}-{n}", n + 1


def _ensure_slug_free(db: Session, model, slug: str, exclude_id: int | None = None) -> None:
    """Admin typed a slug on purpose: if it's taken, say so instead of renaming it."""
    query = select(model.id).where(model.slug == slug)
    if exclude_id is not None:
        query = query.where(model.id != exclude_id)
    if db.scalar(query) is not None:
        raise ConflictError(f"Slug '{slug}' is already used")


def _commit(db: Session, conflict_message: str) -> None:
    """Commit, turning database 'unique/foreign key violated' errors into a ConflictError.

    We check most things in Python first for friendly messages, but the
    database constraint is the final safety net (e.g. two admins saving at once).
    """
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise ConflictError(conflict_message)


def _generate_sku(product: Product, size: str, color: str) -> str:
    """e.g. product 'ozren-aero', 42, Black -> 'OZ-OZREN-AERO-42-BLA'"""
    code = re.sub(r"[^A-Z0-9]+", "-", product.slug.upper()).strip("-")[:20]
    color_code = re.sub(r"[^A-Z0-9]", "", color.upper())[:3] or "X"
    return f"OZ-{code}-{size}-{color_code}"


# =====================================================================
# Public: categories and products
# =====================================================================


def list_categories(db: Session) -> list[Category]:
    return list(db.scalars(select(Category).order_by(Category.name)))


def _variant_filter(size: str | None, color: str | None, in_stock_only: bool):
    """Condition: 'the product has a variant matching size/color (with stock)'."""
    conditions = [ProductVariant.product_id == Product.id]
    if size:
        conditions.append(ProductVariant.size == size)
    if color:
        conditions.append(func.lower(ProductVariant.color) == color.lower())
    if in_stock_only:
        conditions.append(ProductVariant.stock > 0)
    return select(ProductVariant.id).where(*conditions).exists()


def _apply_filters(query: Select, params: ProductQuery, in_stock_only: bool) -> Select:
    if params.category:
        query = query.join(Product.category).where(Category.slug == params.category)
    if params.q:
        pattern = f"%{params.q.strip()}%"
        query = query.where(or_(Product.name.ilike(pattern), Product.description.ilike(pattern)))
    if params.size or params.color:
        query = query.where(_variant_filter(params.size, params.color, in_stock_only))
    if params.min_price is not None:
        query = query.where(Product.price >= params.min_price)
    if params.max_price is not None:
        query = query.where(Product.price <= params.max_price)
    return query


SORT_ORDER = {
    "newest": (Product.created_at.desc(), Product.id.desc()),
    "price_asc": (Product.price.asc(), Product.id),
    "price_desc": (Product.price.desc(), Product.id),
    "name": (Product.name.asc(), Product.id),
}


def list_products(
    db: Session,
    params: ProductQuery,
    include_inactive: bool = False,
    in_stock_only: bool = True,
) -> dict:
    """Filtered, sorted, paginated product list.

    Shop: hides inactive products, size/color filters only match in-stock variants.
    Admin: passes include_inactive=True, in_stock_only=False.
    """
    base = select(Product)
    if not include_inactive:
        base = base.where(Product.is_active.is_(True))
    base = _apply_filters(base, params, in_stock_only)

    # Count all matches (for "Showing 1-12 of 37"), then fetch just one page.
    total = db.scalar(select(func.count()).select_from(base.subquery()))

    page_query = (
        base.options(joinedload(Product.category), selectinload(Product.variants))
        .order_by(*SORT_ORDER[params.sort])
        .offset((params.page - 1) * params.page_size)
        .limit(params.page_size)
    )
    # selectinload loads all variants in one extra query instead of one per product.
    items = list(db.scalars(page_query).unique())

    return {
        "items": items,
        "total": total,
        "page": params.page,
        "page_size": params.page_size,
        "pages": math.ceil(total / params.page_size) if total else 0,
    }


def get_product_by_slug(db: Session, slug: str) -> Product:
    """A visible product for the shop's product page."""
    product = db.scalar(
        select(Product)
        .where(Product.slug == slug, Product.is_active.is_(True))
        .options(joinedload(Product.category), selectinload(Product.variants))
    )
    if product is None:
        raise NotFoundError("Product not found")
    return product


def get_filters(db: Session) -> dict:
    """Colors, sizes and price range that exist in the visible catalog."""
    visible = Product.is_active.is_(True)
    variant_rows = db.execute(
        select(ProductVariant.color, ProductVariant.size)
        .join(ProductVariant.product)
        .where(visible, ProductVariant.stock > 0)
        .distinct()
    ).all()
    min_price, max_price = db.execute(
        select(func.min(Product.price), func.max(Product.price)).where(visible)
    ).one()
    return {
        "colors": sorted({row.color for row in variant_rows}),
        "sizes": sort_sizes({row.size for row in variant_rows}),
        "min_price": min_price,
        "max_price": max_price,
    }


# =====================================================================
# Admin: categories
# =====================================================================


def get_category(db: Session, category_id: int) -> Category:
    category = db.get(Category, category_id)
    if category is None:
        raise NotFoundError("Category not found")
    return category


def create_category(db: Session, data: CategoryCreate) -> Category:
    if data.slug:
        _ensure_slug_free(db, Category, data.slug)
        slug = data.slug
    else:
        slug = _unique_slug(db, Category, slugify(data.name))
    category = Category(name=data.name, slug=slug, description=data.description)
    db.add(category)
    _commit(db, "A category with this name or slug already exists")
    return category


def update_category(db: Session, category_id: int, data: CategoryUpdate) -> Category:
    category = get_category(db, category_id)
    changes = data.model_dump(exclude_unset=True)  # only fields the admin actually sent
    if changes.get("slug"):
        _ensure_slug_free(db, Category, changes["slug"], exclude_id=category.id)
    for field, value in changes.items():
        if value is not None or field == "description":
            setattr(category, field, value)
    _commit(db, "A category with this name or slug already exists")
    return category


def delete_category(db: Session, category_id: int) -> None:
    category = get_category(db, category_id)
    has_products = db.scalar(select(Product.id).where(Product.category_id == category.id).limit(1))
    if has_products:
        raise ConflictError("Category still has products. Move or delete them first.")
    db.delete(category)
    db.commit()


# =====================================================================
# Admin: products
# =====================================================================


def get_product(db: Session, product_id: int) -> Product:
    """Any product by id, including hidden ones (admin)."""
    product = db.scalar(
        select(Product)
        .where(Product.id == product_id)
        .options(joinedload(Product.category), selectinload(Product.variants))
    )
    if product is None:
        raise NotFoundError("Product not found")
    return product


def _add_variant(db: Session, product: Product, data: VariantCreate) -> ProductVariant:
    for existing in product.variants:
        if existing.size == data.size and existing.color.lower() == data.color.lower():
            raise ConflictError(f"Variant {data.size} / {data.color} already exists")
    sku = data.sku or _generate_sku(product, data.size, data.color)
    if db.scalar(select(ProductVariant.id).where(ProductVariant.sku == sku)):
        raise ConflictError(f"SKU '{sku}' is already used")
    variant = ProductVariant(size=data.size, color=data.color, stock=data.stock, sku=sku)
    product.variants.append(variant)
    return variant


def create_product(db: Session, data: ProductCreate) -> Product:
    get_category(db, data.category_id)  # 404 if the category doesn't exist
    if data.slug:
        _ensure_slug_free(db, Product, data.slug)
        slug = data.slug
    else:
        slug = _unique_slug(db, Product, slugify(data.name))

    product = Product(
        category_id=data.category_id,
        name=data.name,
        slug=slug,
        description=data.description,
        price=data.price,
        image_url=data.image_url,
        is_active=data.is_active,
    )
    db.add(product)
    for variant_data in data.variants:
        _add_variant(db, product, variant_data)
    _commit(db, "Product slug or a variant SKU is already used")
    return get_product(db, product.id)


def update_product(db: Session, product_id: int, data: ProductUpdate) -> Product:
    product = get_product(db, product_id)
    changes = data.model_dump(exclude_unset=True)
    if changes.get("category_id") is not None:
        get_category(db, changes["category_id"])
    if changes.get("slug"):
        _ensure_slug_free(db, Product, changes["slug"], exclude_id=product.id)

    # These may be cleared by sending null; the others can't be empty.
    nullable_fields = {"description", "image_url"}
    for field, value in changes.items():
        if value is not None or field in nullable_fields:
            setattr(product, field, value)
    _commit(db, "Product slug is already used")
    return get_product(db, product.id)


def delete_product(db: Session, product_id: int) -> None:
    """Delete a product and its variants.

    Past orders are safe: order items keep a copy of the name/size/price,
    and their variant_id just becomes empty. To hide a product but keep it,
    set is_active = false instead.
    """
    product = get_product(db, product_id)
    image_url = product.image_url
    db.delete(product)
    db.commit()
    media_service.delete_product_image(image_url)


def set_product_image(db: Session, product_id: int, data: bytes) -> Product:
    """Save a new photo for the product and delete the old one."""
    product = get_product(db, product_id)
    new_url = media_service.save_product_image(data)  # validates first
    old_url = product.image_url
    product.image_url = new_url
    db.commit()
    media_service.delete_product_image(old_url)
    return get_product(db, product.id)


def remove_product_image(db: Session, product_id: int) -> Product:
    product = get_product(db, product_id)
    old_url = product.image_url
    product.image_url = None
    db.commit()
    media_service.delete_product_image(old_url)
    return get_product(db, product.id)


# =====================================================================
# Admin: variants
# =====================================================================


def get_variant(db: Session, variant_id: int) -> ProductVariant:
    variant = db.get(ProductVariant, variant_id)
    if variant is None:
        raise NotFoundError("Variant not found")
    return variant


def create_variant(db: Session, product_id: int, data: VariantCreate) -> ProductVariant:
    product = get_product(db, product_id)
    variant = _add_variant(db, product, data)
    _commit(db, "This variant or SKU already exists")
    return variant


def update_variant(db: Session, variant_id: int, data: VariantUpdate) -> ProductVariant:
    variant = get_variant(db, variant_id)
    changes = {k: v for k, v in data.model_dump(exclude_unset=True).items() if v is not None}
    if "sku" in changes:
        taken = db.scalar(
            select(ProductVariant.id).where(
                ProductVariant.sku == changes["sku"], ProductVariant.id != variant.id
            )
        )
        if taken:
            raise ConflictError(f"SKU '{changes['sku']}' is already used")
    for field, value in changes.items():
        setattr(variant, field, value)
    _commit(db, "Another variant already has this size/color or SKU")
    return variant


def delete_variant(db: Session, variant_id: int) -> None:
    variant = get_variant(db, variant_id)
    db.delete(variant)
    db.commit()
