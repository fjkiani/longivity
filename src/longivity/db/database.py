"""Async SQLAlchemy engine + session factory with SQLite fallback."""
from __future__ import annotations

import logging
import os
from contextlib import asynccontextmanager
from typing import AsyncGenerator, Optional

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

logger = logging.getLogger(__name__)


class Base(DeclarativeBase):
    pass


def default_sqlite_fallback_url() -> str:
    """Resolve SQLITE_FALLBACK_URL env or pick a writable local SQLite path."""
    override = (os.getenv("SQLITE_FALLBACK_URL") or "").strip()
    if override:
        return override
    if os.access(".", os.W_OK):
        return "sqlite+aiosqlite:///./longevity_runtime.db"
    return "sqlite+aiosqlite:////tmp/longevity_runtime.db"


# Mutable module alias used by ensure_runtime_engine / configure_engine
SQLITE_FALLBACK_URL = default_sqlite_fallback_url()


def _normalize_db_url(raw: str) -> str:
    url = (raw or "").strip()
    if not url:
        return default_sqlite_fallback_url()
    # Render (and many PaaS providers) inject a postgres:// URL.
    # SQLAlchemy asyncpg driver requires postgresql+asyncpg://.
    if url.startswith("postgres://"):
        url = url.replace("postgres://", "postgresql+asyncpg://", 1)
    elif url.startswith("postgresql://") and "+asyncpg" not in url:
        url = url.replace("postgresql://", "postgresql+asyncpg://", 1)
    return url


def _create_engine(url: str):
    kwargs: dict = {"echo": False, "pool_pre_ping": True}
    if url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
    elif "postgresql+asyncpg" in url or url.startswith("postgresql"):
        # Fail fast on dead/unreachable Postgres (Render cold boot)
        kwargs["connect_args"] = {"timeout": 5}
    return create_async_engine(url, **kwargs)


def configure_engine(url: Optional[str] = None):
    """(Re)configure module-level engine + session factory."""
    global engine, AsyncSessionLocal, DATABASE_URL, SQLITE_FALLBACK_URL
    SQLITE_FALLBACK_URL = default_sqlite_fallback_url()
    DATABASE_URL = _normalize_db_url(url if url is not None else os.getenv("DATABASE_URL", ""))
    engine = _create_engine(DATABASE_URL)
    AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False)
    return engine


# Provisional engine at import time (may be swapped during lifespan)
_raw_env = os.getenv("DATABASE_URL", "")
if not _raw_env:
    DATABASE_URL = default_sqlite_fallback_url()
else:
    DATABASE_URL = _normalize_db_url(_raw_env)

engine = _create_engine(DATABASE_URL)
AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise


async def _probe_engine(eng) -> None:
    from sqlalchemy import text

    async with eng.begin() as conn:
        await conn.execute(text("SELECT 1"))


async def ensure_runtime_engine():
    """
    Ensure a working async engine.

    If DATABASE_URL is unset → SQLite.
    If Postgres URL is set but connection fails → SQLite unless ENV=strict_postgres.
    """
    global engine, AsyncSessionLocal, DATABASE_URL, SQLITE_FALLBACK_URL

    env_mode = (os.getenv("ENV") or "").strip().lower()
    raw = os.getenv("DATABASE_URL", "").strip()
    SQLITE_FALLBACK_URL = default_sqlite_fallback_url()

    if not raw:
        if not DATABASE_URL.startswith("sqlite"):
            logger.warning("DATABASE_URL unset — using SQLite fallback %s", SQLITE_FALLBACK_URL)
            configure_engine(SQLITE_FALLBACK_URL)
        return DATABASE_URL

    # Try configured (usually Postgres) engine
    try:
        await _probe_engine(engine)
        return DATABASE_URL
    except Exception as e:
        if env_mode == "strict_postgres":
            logger.error("Postgres probe failed under ENV=strict_postgres: %s", e)
            raise
        logger.warning(
            "Postgres connection failed (%s) — falling back to SQLite %s",
            e,
            SQLITE_FALLBACK_URL,
        )
        try:
            await engine.dispose()
        except Exception:
            pass
        configure_engine(SQLITE_FALLBACK_URL)
        await _probe_engine(engine)
        return DATABASE_URL


def _ensure_patient_clinical_profile_column(connection) -> None:
    """Idempotent ADD COLUMN for existing DBs (create_all does not alter)."""
    from sqlalchemy import inspect, text

    insp = inspect(connection)
    if "patients" not in insp.get_table_names():
        return
    cols = {c["name"] for c in insp.get_columns("patients")}
    if "clinical_profile" in cols:
        return
    # JSON affinity works for both SQLite and Postgres here
    connection.execute(text("ALTER TABLE patients ADD COLUMN clinical_profile JSON"))
    logger.info("Added patients.clinical_profile column")


@asynccontextmanager
async def lifespan_db():
    """Create all tables on startup (idempotent) after ensuring a live engine."""
    await ensure_runtime_engine()
    from .models import Base as ModelBase  # noqa: F401 — import triggers registration

    async with engine.begin() as conn:
        await conn.run_sync(ModelBase.metadata.create_all)
        await conn.run_sync(_ensure_patient_clinical_profile_column)
    yield
    await engine.dispose()
