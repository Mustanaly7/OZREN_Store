"""Fill the database with sample OZREN categories, products and variants.

Run from the backend folder:
    uv run python -m app.scripts.seed

It is safe to run more than once: rows are matched by slug or SKU, so
running it again adds whatever is missing and never duplicates anything.
It does NOT create users. Admins come from `app.scripts.create_admin` (Phase 3).

Product photos: the originals live in `backend/seed_images/<product-slug>.webp`
(committed to git, because `media/` is not). The seed copies each one into
`media/products/` and stores its link (e.g. "/media/products/ozren-aero.webp")
in the product's `image_url` column. A product that already has a photo, for
example one an admin uploaded, is left alone.
"""

import shutil
from decimal import Decimal
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.db import SessionLocal
from app.models import Category, Product, ProductVariant
from app.services.media_service import PRODUCT_IMAGE_FOLDER

# backend/seed_images/: sample product photos, named after each product's slug.
SEED_IMAGES_DIR = Path(__file__).resolve().parents[2] / "seed_images"

CATEGORIES = [
    {"name": "Running", "slug": "running", "description": "Lightweight shoes built for distance and speed."},
    {"name": "Casual", "slug": "casual", "description": "Everyday sneakers that go with everything."},
    {"name": "Boots", "slug": "boots", "description": "Tough, weather-ready boots for city and trail."},
    {"name": "Formal", "slug": "formal", "description": "Leather shoes for the office and special occasions."},
]

# Each color gets a short code used inside the SKU, e.g. OZ-AERO-42-BLK
COLOR_CODES = {
    "Black": "BLK",
    "White": "WHT",
    "Grey": "GRY",
    "Navy": "NVY",
    "Brown": "BRN",
    "Tan": "TAN",
    "Olive": "OLV",
}

PRODUCTS = [
    {
        "category": "running", "name": "OZREN Aero", "slug": "ozren-aero", "code": "AERO",
        "price": "129.99", "colors": ["Black", "White"], "sizes": range(39, 46),
        "description": "Our lightest racer, with a breathable mesh upper and responsive foam.",
    },
    {
        "category": "running", "name": "OZREN Stride", "slug": "ozren-stride", "code": "STRD",
        "price": "109.00", "colors": ["Grey", "Navy"], "sizes": range(38, 46),
        "description": "A cushioned daily trainer for easy miles and long runs.",
    },
    {
        "category": "running", "name": "OZREN Trail X", "slug": "ozren-trail-x", "code": "TRLX",
        "price": "139.50", "colors": ["Olive"], "sizes": range(40, 47),
        "description": "Grippy outsole and a rock plate for rough trails.",
    },
    {
        "category": "casual", "name": "OZREN Classic Low", "slug": "ozren-classic-low", "code": "CLSL",
        "price": "79.99", "colors": ["White", "Black"], "sizes": range(36, 46),
        "description": "A clean leather low-top. The OZREN everyday staple.",
    },
    {
        "category": "casual", "name": "OZREN Canvas Slip-On", "slug": "ozren-canvas-slip-on", "code": "CNVS",
        "price": "54.00", "colors": ["Navy", "Grey"], "sizes": range(36, 45),
        "description": "Easy on, easy off. Durable canvas with a soft footbed.",
    },
    {
        "category": "boots", "name": "OZREN Ridge Boot", "slug": "ozren-ridge-boot", "code": "RDGB",
        "price": "169.00", "colors": ["Brown", "Black"], "sizes": range(39, 47),
        "description": "Waterproof leather boot with a lug sole for winter days.",
    },
    {
        "category": "boots", "name": "OZREN Chelsea", "slug": "ozren-chelsea", "code": "CHLS",
        "price": "149.00", "colors": ["Tan", "Black"], "sizes": range(38, 46),
        "description": "Suede Chelsea boot with elastic side panels.",
    },
    {
        "category": "formal", "name": "OZREN Oxford", "slug": "ozren-oxford", "code": "OXFD",
        "price": "159.99", "colors": ["Black", "Brown"], "sizes": range(39, 46),
        "description": "Hand-finished leather Oxford with a Goodyear-welted sole.",
    },
]


def stock_for(size: int, color_index: int) -> int:
    """Deterministic 'random-looking' stock, so every run gives the same numbers.

    Middle sizes get more stock, and a few variants are 0 (sold out),
    which is useful for testing the "out of stock" UI and checkout checks later.
    """
    base = 12 - abs(size - 42) * 2  # 12 at size 42, less towards the edges
    value = base + color_index * 3 - (size % 3)
    return max(value, 0)


def get_or_create_category(db: Session, data: dict) -> Category:
    category = db.scalar(select(Category).where(Category.slug == data["slug"]))
    if category is None:
        category = Category(**data)
        db.add(category)
        db.flush()  # sends the INSERT now so category.id gets a value
        print(f"  + category {category.name}")
    return category


def seed_product(db: Session, data: dict, category: Category) -> None:
    product = db.scalar(select(Product).where(Product.slug == data["slug"]))
    if product is None:
        product = Product(
            category=category,
            name=data["name"],
            slug=data["slug"],
            description=data["description"],
            price=Decimal(data["price"]),
        )
        db.add(product)
        print(f"  + product  {product.name}")

    existing_skus = {v.sku for v in product.variants}
    added = 0
    for color_index, color in enumerate(data["colors"]):
        for size in data["sizes"]:
            sku = f"OZ-{data['code']}-{size}-{COLOR_CODES[color]}"
            if sku in existing_skus:
                continue
            product.variants.append(
                ProductVariant(
                    size=str(size),
                    color=color,
                    stock=stock_for(size, color_index),
                    sku=sku,
                )
            )
            added += 1
    if added:
        print(f"      {added} variants")

    attach_seed_image(product)


def attach_seed_image(product: Product) -> None:
    """Give the product its sample photo, if it has none yet.

    The database stores only the link; the file itself goes into the media
    folder, which the API serves at /media/... (the same place admin uploads go).
    """
    if product.image_url:
        return  # keep whatever photo the product already has
    source = SEED_IMAGES_DIR / f"{product.slug}.webp"
    if not source.exists():
        return  # no sample photo for this product; the shop shows a placeholder

    folder = Path(settings.media_dir) / PRODUCT_IMAGE_FOLDER
    folder.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, folder / source.name)
    product.image_url = f"/media/{PRODUCT_IMAGE_FOLDER}/{source.name}"
    print(f"      photo {product.image_url}")


def main() -> None:
    print("Seeding OZREN catalog...")
    # `with` closes the session; `db.begin()` commits at the end,
    # or rolls back everything if any error happens halfway.
    with SessionLocal() as db, db.begin():
        categories = {c["slug"]: get_or_create_category(db, c) for c in CATEGORIES}
        for product_data in PRODUCTS:
            seed_product(db, product_data, categories[product_data["category"]])

    with SessionLocal() as db:
        n_cat = len(db.scalars(select(Category)).all())
        n_prod = len(db.scalars(select(Product)).all())
        n_var = len(db.scalars(select(ProductVariant)).all())
    print(f"Done. Database now has {n_cat} categories, {n_prod} products, {n_var} variants.")


if __name__ == "__main__":
    main()
