import logging

import redis
from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.exc import OperationalError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.config import ROOT_DIR, settings
from app.db import get_db
from app.redis_client import get_redis
from app.routers import admin, admin_catalog, auth, cart, catalog, orders
from app.services.errors import BadRequestError, ConflictError, NotFoundError

FRONTEND_DIR = ROOT_DIR / "frontend"
logger = logging.getLogger("ozren")

app = FastAPI(title="OZREN Store API")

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


# Postgres or Redis can't be reached (usually: Docker isn't running).
# Answer 503 "Service Unavailable" with a hint, instead of a bare 500.
@app.exception_handler(OperationalError)
def handle_database_down(request: Request, exc: OperationalError):
    logger.error("Database unavailable: %s", exc)
    return JSONResponse(
        status_code=503,
        content={"detail": "The store database is not reachable right now. Please try again in a moment."},
    )


@app.exception_handler(redis.ConnectionError)
@app.exception_handler(redis.TimeoutError)
def handle_redis_down(request: Request, exc: redis.RedisError):
    logger.error("Redis unavailable: %s", exc)
    return JSONResponse(
        status_code=503,
        content={"detail": "The cart service is not reachable right now. Please try again in a moment."},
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
def health(db: Session = Depends(get_db), r: redis.Redis = Depends(get_redis)):
    """Check that the server is running and can reach Postgres and Redis.

    Returns 503 if either is down, so it's obvious at a glance (and to monitoring).
    """
    try:
        db.execute(text("SELECT 1"))
        database = "ok"
    except SQLAlchemyError:
        database = "unreachable"
    try:
        r.ping()
        redis_status = "ok"
    except redis.RedisError:
        redis_status = "unreachable"

    healthy = database == "ok" and redis_status == "ok"
    body = {"status": "ok" if healthy else "degraded", "store": "OZREN", "database": database, "redis": redis_status}
    if not healthy:
        body["hint"] = "Start Postgres and Redis with: docker compose up -d"
    return JSONResponse(status_code=200 if healthy else 503, content=body)


@app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
def api_not_found(path: str):
    """Unknown /api/... URLs get a JSON 404 (not the HTML 404 page below)."""
    return JSONResponse(status_code=404, content={"detail": "API endpoint not found"})


# ---- Static files (must come LAST: "/" would otherwise catch every URL) ----
# /media/...  -> uploaded product images
# /...        -> the frontend (html=True serves index.html for "/" and 404.html for unknown pages)
settings.media_dir.mkdir(parents=True, exist_ok=True)
app.mount("/media", StaticFiles(directory=settings.media_dir), name="media")
app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="frontend")
