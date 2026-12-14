from __future__ import annotations

import os
import threading
from contextlib import contextmanager
from typing import Iterator, Any

import psycopg2
import psycopg2.extras
from psycopg2.pool import ThreadedConnectionPool

_DATABASE_URL = os.getenv("DATABASE_URL")
_POOL: ThreadedConnectionPool | None = None
_POOL_LOCK = threading.Lock()


def _init_pool() -> ThreadedConnectionPool:
    global _POOL
    if _POOL is None:
        with _POOL_LOCK:
            if _POOL is None:
                if not _DATABASE_URL:
                    raise ValueError(
                        "DATABASE_URL environment variable is required by backend/postgres_db.py."
                    )
                _POOL = ThreadedConnectionPool(minconn=1, maxconn=10, dsn=_DATABASE_URL)
    return _POOL


@contextmanager
def get_postgres_connection() -> Iterator[psycopg2.extensions.connection]:
    pool = _init_pool()
    conn = pool.getconn()
    try:
        conn.autocommit = False
        yield conn
    finally:
        pool.putconn(conn)


def get_db():
    from backend.database import get_db as legacy_get_db
    return legacy_get_db()
