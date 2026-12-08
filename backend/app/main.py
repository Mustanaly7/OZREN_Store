import logging
import mimetypes

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import OperationalError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.config import settings
from app.db import get_db
from app.routers import admin, admin_catalog, auth, cart, catalog, orders
from app.services.errors import BadRequestError, ConflictError, NotFoundError

logger = logging.getLogger("ozren")

app = FastAPI(title="OZREN Store API")

# The frontend is a separate website (VS Code Live Server, http://127.0.0.1:5500)
# and this API runs on http://127.0.0.1:8000. Browsers block a page from reading
# answers from another origin unless the API says it's allowed: that's CORS.
# allow_credentials=True lets the browser send our httpOnly login cookie.
# Only the origins listed in settings may do this, never "*".
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Content-Type"],
)

app.include_router(auth.router)
app.include_router(catalog.router)
app.include_router(cart.router)
app.include_router(orders.router)
app.include_router(admin.router)
app.include_router(admin_catalog.router)


# Services raise these errors; here we turn them into HTTP responses once,
# instead of writing try/except in every route.
@app.exception_handler(NotFoundError)
def handle_not_found(request: Request, exc: NotFoundError):
    return JSONResponse(status_code=404, content={"detail": str(exc) or "Not found"})


@app.exception_handler(ConflictError)
def handle_conflict(request: Request, exc: ConflictError):
    return JSONResponse(status_code=409, content={"detail": str(exc) or "Conflict"})


@app.exception_handler(BadRequestError)
def handle_bad_request(request: Request, exc: BadRequestError):
    return JSONResponse(status_code=400, content={"detail": str(exc) or "Bad request"})


# Postgres can't be reached (usually: Docker isn't running).
# Answer 503 "Service Unavailable" with a hint, instead of a bare 500.
@app.exception_handler(OperationalError)
def handle_database_down(request: Request, exc: OperationalError):
    logger.error("Database unavailable: %s", exc)
    return JSONResponse(
        status_code=503,
        content={"detail": "The store database is not reachable right now. Please try again in a moment."},
    )


@app.middleware("http")
async def security_headers(request: Request, call_next):
    """A few cheap browser protections on every response."""
    response = await call_next(request)
    # Don't let the browser guess file types (e.g. run an "image" as a script).
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    # Don't let other sites put our pages in a frame (clickjacking).
    response.headers.setdefault("X-Frame-Options", "DENY")
    # Don't leak full URLs to other sites.
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response


@app.get("/api/health")
def health(db: Session = Depends(get_db)):
    """Check that the server is running and can reach Postgres.

    Returns 503 if the database is down, so it's obvious at a glance (and to monitoring).
    """
    try:
        db.execute(text("SELECT 1"))
        database = "ok"
    except SQLAlchemyError:
        database = "unreachable"

    healthy = database == "ok"
    body = {"status": "ok" if healthy else "degraded", "store": "OZREN", "database": database}
    if not healthy:
        body["hint"] = "Start Postgres with: docker compose up -d"
    return JSONResponse(status_code=200 if healthy else 503, content=body)


@app.get("/", include_in_schema=False)
def root():
    """This server is only the API. The shop itself runs with VS Code Live Server."""
    return {"store": "OZREN", "message": "This is the OZREN API. Open the shop with Live Server.", "docs": "/docs"}


@app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
def api_not_found(path: str):
    """Unknown /api/... URLs get a clear JSON 404."""
    return JSONResponse(status_code=404, content={"detail": "API endpoint not found"})


# Uploaded product photos: /media/products/<name>.jpg
# (The frontend is NOT served here any more; Live Server serves it.)
# Python guesses a file's type from the OS, and some Windows machines don't know
# ".webp". The file would then be sent as "application/octet-stream", which
# browsers refuse to show as an image (we send `nosniff`). So we name the types.
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("image/jpeg", ".jpg")
mimetypes.add_type("image/png", ".png")
settings.media_dir.mkdir(parents=True, exist_ok=True)
app.mount("/media", StaticFiles(directory=settings.media_dir), name="media")