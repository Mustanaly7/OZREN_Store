"""Errors that services raise. main.py turns them into HTTP responses.

Services don't know about HTTP; they just say "not found" or "conflict".
That keeps route handlers short (no try/except in every route).
"""


class NotFoundError(Exception):
    """Becomes HTTP 404."""


class ConflictError(Exception):
    """Becomes HTTP 409, e.g. a duplicate slug or SKU, or deleting a category that has products."""


class BadRequestError(Exception):
    """Becomes HTTP 400, e.g. an uploaded file that isn't an image."""
