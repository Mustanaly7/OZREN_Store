"""Redis connection, used for shopping carts.

decode_responses=True makes Redis return normal Python strings
instead of raw bytes, so we don't have to .decode() everything.
"""

import redis

from app.config import settings

# Timeouts (seconds) so a stopped or stuck Redis makes requests fail fast
# with a 503 instead of hanging.
redis_client = redis.Redis.from_url(
    settings.redis_url,
    decode_responses=True,
    socket_connect_timeout=3,
    socket_timeout=5,
)


def get_redis() -> redis.Redis:
    """FastAPI dependency. Tests replace it with an in-memory fake Redis."""
    return redis_client
