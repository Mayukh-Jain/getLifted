"""Database engine and RLS-scoped session helpers."""

from collections.abc import Iterator
from functools import lru_cache
import json
import uuid

from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.config import get_settings


@lru_cache
def get_engine(database_url: str) -> Engine:
    """Return a cached SQLAlchemy engine for the configured database URL."""
    return create_engine(database_url, pool_pre_ping=True)


def get_rls_session(user_id: uuid.UUID) -> Iterator[Session]:
    """Yield a transactional SQLAlchemy session scoped to the authenticated user via RLS."""
    settings = get_settings()
    engine = get_engine(settings.database_url)
    session_factory = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)

    with session_factory() as session:
        with session.begin():
            session.execute(text("SET LOCAL ROLE authenticated"))
            session.execute(
                text("SELECT set_config('request.jwt.claim.sub', :sub, true)"),
                {"sub": str(user_id)},
            )
            session.execute(
                text("SELECT set_config('request.jwt.claims', :claims, true)"),
                {"claims": json.dumps({"sub": str(user_id), "role": "authenticated"})},
            )
            yield session
