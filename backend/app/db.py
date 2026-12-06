"""Database connection setup.

- `engine` knows how to talk to PostgreSQL.
- `SessionLocal` creates a new session (a "unit of work") for each request.
- `Base` is the parent class every model inherits from, so Alembic can
  discover all tables through `Base.metadata`.
"""

from collections.abc import Generator

from sqlalchemy import MetaData, create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.config import settings

# A naming convention gives every constraint/index a predictable name.
# Without it, Alembic can't reliably drop or rename constraints later.
NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


# pool_pre_ping checks a connection is alive before using it,
# which avoids errors after Postgres restarts.
engine = create_engine(settings.database_url, pool_pre_ping=True)

# expire_on_commit=False keeps objects usable after commit
# (handy when returning them from an API route).
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency: open a session per request and always close it."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
