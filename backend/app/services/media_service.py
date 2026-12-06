"""Saving and deleting uploaded product photos.

Security notes:
- We never trust the uploaded file name or the browser's "content type".
  We look at the file's first bytes ("magic numbers") to see what it really is.
- We save it under a random name we choose, so nobody can overwrite other
  files or sneak in "../../something" paths.
"""

import uuid
from pathlib import Path

from app.config import settings
from app.services.errors import BadRequestError

PRODUCT_IMAGE_FOLDER = "products"


class InvalidImageError(BadRequestError):
    pass


def detect_image_type(data: bytes) -> str | None:
    """Return 'jpg', 'png' or 'webp' based on the file's first bytes, else None."""
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


def save_product_image(data: bytes) -> str:
    """Validate and save an image. Returns its public URL, e.g. /media/products/ab12....jpg"""
    max_bytes = settings.max_upload_mb * 1024 * 1024
    if len(data) == 0:
        raise InvalidImageError("The file is empty")
    if len(data) > max_bytes:
        raise InvalidImageError(f"Image is too large (max {settings.max_upload_mb} MB)")
    ext = detect_image_type(data)
    if ext is None:
        raise InvalidImageError("Only JPG, PNG or WEBP images are allowed")

    folder = Path(settings.media_dir) / PRODUCT_IMAGE_FOLDER
    folder.mkdir(parents=True, exist_ok=True)
    filename = f"{uuid.uuid4().hex}.{ext}"
    (folder / filename).write_bytes(data)
    return f"/media/{PRODUCT_IMAGE_FOLDER}/{filename}"


def delete_product_image(url: str | None) -> None:
    """Delete a photo we uploaded earlier. Ignores external URLs and missing files."""
    prefix = f"/media/{PRODUCT_IMAGE_FOLDER}/"
    if not url or not url.startswith(prefix):
        return
    name = url.removeprefix(prefix)
    if "/" in name or "\\" in name or name.startswith("."):
        return  # not a plain file name we created
    (Path(settings.media_dir) / PRODUCT_IMAGE_FOLDER / name).unlink(missing_ok=True)
