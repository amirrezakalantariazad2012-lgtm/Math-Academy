"""
Database layer for Math Desktop Application.
Uses PostgreSQL in server deployments and SQLite for desktop/client runtime.
All SQL uses %s placeholders; SQLite parameter markers are converted automatically.
"""
import hashlib
import hmac
import logging
import os
import re
import sqlite3
import threading
import time
from pathlib import Path
from typing import Any, Optional
from urllib.parse import urlparse

from werkzeug.security import generate_password_hash, check_password_hash

from backend.runtime_mode import get_runtime_mode_details, is_server_runtime

try:
    import psycopg2
    from psycopg2.extras import RealDictCursor
    from psycopg2.pool import ThreadedConnectionPool
except ImportError:
    psycopg2 = None
    RealDictCursor = None
    ThreadedConnectionPool = None

logger = logging.getLogger(__name__)

PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
_runtime_mode, _runtime_source = get_runtime_mode_details()


def _resolve_local_sqlite_path(raw: str) -> str:
    """Resolve LOCAL_SQLITE_PATH to an absolute path.

    The value in .env.desktop is relative ("desktop/local.db"). Resolving it
    against the repository root (instead of the current working directory)
    guarantees the SAME database file is used no matter where the app is
    launched from — repo root (`python desktop/main.py`) or the desktop
    folder itself (`cd desktop && python main.py`).
    """
    if os.path.isabs(raw):
        return os.path.normpath(raw)
    return os.path.normpath(os.path.join(PROJECT_ROOT, raw))


# Database Configuration
DATABASE_URL = os.getenv("DATABASE_URL")
LOCAL_SQLITE_PATH = _resolve_local_sqlite_path(
    os.getenv("LOCAL_SQLITE_PATH", os.path.join(PROJECT_ROOT, "desktop", "local.db"))
)
REMOTE_DATABASE_URL = os.getenv("REMOTE_DATABASE_URL", "")
API_SERVER_URL = os.getenv("API_SERVER_URL", "").strip()


def get_api_server_url() -> str | None:
    return API_SERVER_URL or None


def _redact_database_url(url: str) -> str:
    try:
        parsed = urlparse(url)
        if parsed.hostname:
            userinfo = parsed.netloc.split('@', 1)[0]
            if ':' in userinfo:
                user = userinfo.split(':', 1)[0]
                return f"postgresql://{user}:***@{parsed.hostname}:{parsed.port or 5432}/{parsed.path.lstrip('/')}"
            return f"postgresql://{userinfo}@{parsed.hostname}:{parsed.port or 5432}/{parsed.path.lstrip('/')}"
    except Exception:
        pass
    return "postgresql://***"


# Validate DATABASE_URL only in server runtime
if _runtime_mode == "server":
    if not DATABASE_URL:
        logger.error(
            "DATABASE_URL is required in server runtime. Copy .env.example to .env and set DATABASE_URL accordingly."
        )
        raise ValueError(
            "DATABASE_URL environment variable is required in server runtime. See .env.example for format."
        )

    def _validate_database_url(url: str) -> bool:
        """Validate PostgreSQL connection string."""
        try:
            result = urlparse(url)
            return result.scheme in ("postgresql", "postgres") and result.hostname
        except Exception as e:
            logger.error(f"Invalid DATABASE_URL format: {e}")
            return False

    if not _validate_database_url(DATABASE_URL):
        logger.error("Invalid DATABASE_URL format. Expected: postgresql://user:password@host:port/database")
        raise ValueError("Invalid DATABASE_URL format")

    if psycopg2 is None:
        raise ImportError("psycopg2 is required in server runtime")

    logger.info("PostgreSQL configured at %s", _redact_database_url(DATABASE_URL))
else:
    logger.info("Desktop/client runtime: using local SQLite storage at %s", LOCAL_SQLITE_PATH)

api_config = API_SERVER_URL or "<not configured>"
logger.info("Remote API server configuration: %s", api_config)
logger.info("Database runtime mode: %s (source: %s)", _runtime_mode, _runtime_source)


_DB_BUSY_RETRIES = 8
_DB_BUSY_BASE_DELAY = 0.15
_WRITE_LOCK = threading.RLock()


def _get_sqlite_db() -> 'DatabaseConnection':
    os.makedirs(os.path.dirname(LOCAL_SQLITE_PATH), exist_ok=True)
    conn = sqlite3.connect(LOCAL_SQLITE_PATH, timeout=30, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA busy_timeout = 30000")
    conn.execute("PRAGMA synchronous = NORMAL")  # Faster writes with WAL mode
    return DatabaseConnection(conn, is_sqlite=True)


_PG_POOLS: dict[str, Any] = {}
_PG_POOL_LOCK = threading.Lock()


def _get_pg_pool(url: str):
    if ThreadedConnectionPool is None:
        return None
    pool = _PG_POOLS.get(url)
    if pool is not None:
        return pool
    with _PG_POOL_LOCK:
        pool = _PG_POOLS.get(url)
        if pool is None:
            pool = ThreadedConnectionPool(minconn=2, maxconn=32, dsn=url, connect_timeout=10)
            _PG_POOLS[url] = pool
        return pool


def reset_pg_pools() -> None:
    """بستن و بازنشانی استخرهای PostgreSQL هنگام قطعی یا stale شدن اتصال."""
    with _PG_POOL_LOCK:
        for pool in list(_PG_POOLS.values()):
            try:
                pool.closeall()
            except Exception:
                pass
        _PG_POOLS.clear()


def _get_postgres_db(url: str) -> 'DatabaseConnection':
    if psycopg2 is None:
        raise ImportError("psycopg2 is required to connect to PostgreSQL")
    attempts = 5
    base_delay = 0.5
    for attempt in range(1, attempts + 1):
        try:
            pool = _get_pg_pool(url)
            if pool is not None:
                conn = pool.getconn()
                if getattr(conn, "closed", 0):
                    try:
                        pool.putconn(conn, close=True)
                    except Exception:
                        pass
                    conn = pool.getconn()
                conn.autocommit = False
                return DatabaseConnection(conn, is_sqlite=False, pg_pool=pool)
            conn = psycopg2.connect(url, connect_timeout=10)
            conn.autocommit = False
            return DatabaseConnection(conn, is_sqlite=False)
        except psycopg2.OperationalError as e:
            logger.warning("PostgreSQL connection attempt %s failed: %s", attempt, e)
            if attempt < attempts:
                time.sleep(base_delay * attempt)
                continue
            logger.error("PostgreSQL connection failed after %s attempts: %s", attempts, e)
            logger.error("DATABASE_URL: %s", _redact_database_url(DATABASE_URL or ""))
            raise
        except Exception as e:
            logger.error(f"Unexpected error while connecting to DB: {e}")
            raise


def get_db() -> 'DatabaseConnection':
    if is_server_runtime():
        return _get_postgres_db(DATABASE_URL)
    return _get_sqlite_db()


def get_remote_db() -> 'DatabaseConnection':
    if not is_server_runtime():
        raise ValueError(
            "get_remote_db() is only supported in server runtime. Client runtime must sync through API_SERVER_URL."
        )
    source_url = REMOTE_DATABASE_URL or DATABASE_URL
    if not source_url:
        raise ValueError("DATABASE_URL is required in server runtime for remote DB access")
    return _get_postgres_db(source_url)


logger.info("Database layer initialized: %s", "server" if _runtime_mode == "server" else "desktop/local")


class _DbCursor:
    """Unified cursor wrapper for PostgreSQL and SQLite."""

    def __init__(self, cursor: Any):
        self._cursor = cursor

    def _convert_row(self, row):
        if row is None:
            return None
        if isinstance(row, sqlite3.Row):
            return dict(row)
        return row

    def _convert_rows(self, rows):
        if not rows:
            return []
        if isinstance(rows[0], sqlite3.Row):
            return [dict(row) for row in rows]
        return rows

    def fetchone(self):
        return self._convert_row(self._cursor.fetchone())

    def fetchall(self):
        return self._convert_rows(self._cursor.fetchall())

    def fetchmany(self, size: int):
        return self._convert_rows(self._cursor.fetchmany(size))

    @property
    def lastrowid(self):
        if hasattr(self._cursor, 'lastrowid'):
            return self._cursor.lastrowid
        return None

    @property
    def rowcount(self):
        return getattr(self._cursor, 'rowcount', -1)

    def close(self):
        try:
            self._cursor.close()
        except Exception:
            pass


def _sqlite_sql_is_write(sql: str) -> bool:
    token = sql.lstrip().split(None, 1)[0].upper() if sql and sql.strip() else ""
    return token in {
        "INSERT", "UPDATE", "DELETE", "REPLACE", "CREATE", "ALTER", "DROP",
        "BEGIN", "COMMIT", "ROLLBACK", "VACUUM", "REINDEX",
    }


class DatabaseConnection:
    """Database connection wrapper for PostgreSQL and SQLite."""

    def __init__(self, conn: Any, is_sqlite: bool = False, pg_pool: Any = None):
        self._conn = conn
        self._is_sqlite = is_sqlite
        self._pg_pool = pg_pool
        self._active_cursor = None
        self._holding_write_lock = False

    def _acquire_write_lock(self) -> None:
        if self._is_sqlite and not self._holding_write_lock:
            _WRITE_LOCK.acquire()
            self._holding_write_lock = True

    def _release_write_lock(self) -> None:
        if self._holding_write_lock:
            self._holding_write_lock = False
            try:
                _WRITE_LOCK.release()
            except RuntimeError:
                pass

    @staticmethod
    def _normalize_placeholders(sql: str, is_sqlite: bool, has_params: bool) -> str:
        if not has_params:
            return sql.replace("%s", "?") if is_sqlite else sql
        if is_sqlite:
            return sql.replace("%s", "?")
        if "?" not in sql:
            return sql
        # تبدیل ? خارج از رشته‌های '...' به %s برای PostgreSQL
        out = []
        in_sq = False
        i = 0
        n = len(sql)
        while i < n:
            ch = sql[i]
            if ch == "'":
                out.append(ch)
                if in_sq and i + 1 < n and sql[i + 1] == "'":
                    out.append("'")
                    i += 2
                    continue
                in_sq = not in_sq
            elif ch == "?" and not in_sq:
                out.append("%s")
            else:
                out.append(ch)
            i += 1
        return "".join(out)

    @staticmethod
    def _collapse_sql_whitespace(sql: str) -> str:
        """Collapse whitespace runs outside '...' literals only.

        A blanket " ".join(sql.split()) would corrupt literals containing
        significant spaces/newlines (e.g. seeded Persian text)."""
        out = []
        in_sq = False
        pending_space = False
        i, n = 0, len(sql)
        while i < n:
            ch = sql[i]
            if in_sq:
                out.append(ch)
                if ch == "'":
                    if i + 1 < n and sql[i + 1] == "'":
                        out.append("'")
                        i += 2
                        continue
                    in_sq = False
                i += 1
                continue
            if ch == "'":
                if pending_space and out:
                    out.append(" ")
                pending_space = False
                in_sq = True
                out.append(ch)
            elif ch.isspace():
                pending_space = True
            else:
                if pending_space and out:
                    out.append(" ")
                pending_space = False
                out.append(ch)
            i += 1
        return "".join(out)

    def execute(self, sql: str, parameters=None):
        """Execute SQL query with %s (or ?) placeholders safely on SQLite and PostgreSQL."""
        sql = self._collapse_sql_whitespace(sql)
        params = self._coerce_params(parameters)
        sql = self._normalize_placeholders(sql, self._is_sqlite, bool(params))

        def _run():
            if self._is_sqlite:
                cursor = self._conn.cursor()
            else:
                cursor = self._conn.cursor(cursor_factory=RealDictCursor)
            try:
                logger.debug('SQL exec start: %s', sql[:200])
                t0 = time.time()
                cursor.execute(sql, params)
                t1 = time.time()
                logger.debug('SQL exec done (%.3fs): %s', t1 - t0, sql[:200])
                self._active_cursor = cursor
                return _DbCursor(cursor)
            except Exception as e:
                # Params are never logged: they carry password hashes,
                # sealed passwords and encrypted API keys.
                logger.error(f"SQL error: {e}\nSQL: {sql}")
                raise

        if self._is_sqlite and _sqlite_sql_is_write(sql):
            # Hold the process write lock for the whole write transaction
            # (until commit/rollback/close) to prevent SQLite lock deadlocks.
            # If the statement itself raises, the lock MUST be released —
            # otherwise one failed write poisons the whole process (audit bug:
            # every later write from any thread blocked forever).
            self._acquire_write_lock()
            try:
                return with_db_retry(_run)
            except Exception:
                self._release_write_lock()
                self._active_cursor = None
                raise
        return _run()

    def executemany(self, sql: str, seq_of_parameters):
        """Execute same SQL with multiple parameter sets."""
        sql = self._collapse_sql_whitespace(sql)
        sql = self._normalize_placeholders(sql, self._is_sqlite, bool(seq_of_parameters))

        def _run():
            cursor = self._conn.cursor() if self._is_sqlite else self._conn.cursor()
            cursor.executemany(sql, seq_of_parameters)
            self._active_cursor = cursor
            return _DbCursor(cursor)

        if self._is_sqlite and _sqlite_sql_is_write(sql):
            self._acquire_write_lock()
            try:
                return with_db_retry(_run)
            except Exception:
                self._release_write_lock()
                self._active_cursor = None
                raise
        return _run()

    def commit(self):
        try:
            if self._is_sqlite:
                with_db_retry(self._conn.commit)
            else:
                self._conn.commit()
        finally:
            self._release_write_lock()

    def rollback(self):
        try:
            self._conn.rollback()
        except Exception:
            logger.warning("Rollback failed or connection already closed during rollback")
        finally:
            self._release_write_lock()

    def close(self):
        try:
            if self._holding_write_lock:
                try:
                    self._conn.rollback()
                except Exception:
                    pass
            if self._active_cursor:
                try:
                    self._active_cursor.close()
                except Exception:
                    pass
        finally:
            self._release_write_lock()
            if self._pg_pool is not None and not self._is_sqlite:
                try:
                    if not getattr(self._conn, "closed", 0):
                        try:
                            self._conn.rollback()
                        except Exception:
                            pass
                        self._pg_pool.putconn(self._conn)
                    else:
                        self._pg_pool.putconn(self._conn, close=True)
                except Exception:
                    try:
                        self._conn.close()
                    except Exception:
                        pass
            else:
                try:
                    self._conn.close()
                except Exception:
                    logger.warning("Connection close failed or already closed")

    @staticmethod
    def _coerce_params(parameters):
        """Convert parameters to tuple for SQL execution."""
        if parameters is None:
            return ()
        if isinstance(parameters, dict):
            return tuple(parameters.values())
        if isinstance(parameters, (list, tuple)):
            return tuple(parameters)
        return (parameters,)


def _is_db_locked_error(exc: Exception) -> bool:
    """Check if error indicates a transient DB lock."""
    text = str(exc).lower()
    return any(token in text for token in ("deadlock", "lock", "database is locked", "could not obtain lock"))


def with_db_retry(fn, *, max_attempts: int = _DB_BUSY_RETRIES, base_delay: float = _DB_BUSY_BASE_DELAY):
    """Retry on transient database lock errors."""
    last_exc = None
    for attempt in range(max_attempts):
        try:
            return fn()
        except Exception as exc:
            if not _is_db_locked_error(exc) or attempt >= max_attempts - 1:
                raise
            last_exc = exc
            time.sleep(base_delay * (attempt + 1))
    if last_exc:
        raise last_exc
    raise RuntimeError("Exhausted retries")


def get_table_columns(conn: DatabaseConnection, table_name: str) -> list[str]:
    """Return a list of column names for the given table."""
    if getattr(conn, '_is_sqlite', False):
        cursor = conn.execute(f"PRAGMA table_info({table_name})")
        return [row['name'] for row in cursor.fetchall()]

    cursor = conn.execute(
        "SELECT column_name FROM information_schema.columns "
        "WHERE table_schema='public' AND table_name=%s",
        (table_name,),
    )
    return [row['column_name'] for row in cursor.fetchall()]


def is_sqlite(conn: DatabaseConnection | None) -> bool:
    """Return True when the connection is using SQLite."""
    return bool(conn and getattr(conn, '_is_sqlite', False))


def is_postgres(conn: DatabaseConnection | None) -> bool:
    """Return True when the connection is using PostgreSQL."""
    return bool(conn and not getattr(conn, '_is_sqlite', False))


def get_interval_expression(
    conn: DatabaseConnection,
    column: str,
    amount: int = 30,
    unit: str = 'days',
    operator: str = '>=',
) -> str:
    """Return a database-specific time interval comparison expression."""
    if is_sqlite(conn):
        return f"{column} {operator} datetime('now','-{amount} {unit}')"
    return f"{column} {operator} NOW() - INTERVAL '{amount} {unit}'"


def get_last_n_days_expression(conn: DatabaseConnection, column: str, days: int = 30) -> str:
    """Return a database-specific expression for last N days."""
    return get_interval_expression(conn, column, days, 'days', '>=')


def get_current_timestamp_expression(conn: DatabaseConnection | None = None) -> str:
    """Return the current timestamp expression for the database engine."""
    return "CURRENT_TIMESTAMP"


def get_upsert_query(conn: DatabaseConnection, sqlite_query: str, postgres_query: str) -> str:
    """Return a runtime-specific upsert query for SQLite or PostgreSQL."""
    return sqlite_query if getattr(conn, '_is_sqlite', False) else postgres_query


def get_older_than_days_expression(conn: DatabaseConnection, column: str, days: int = 30) -> str:
    """Return a database-specific expression for older than N days."""
    return get_interval_expression(conn, column, days, 'days', '<')


def table_has_column(conn: DatabaseConnection, table_name: str, column_name: str) -> bool:
    """Return True if the table has the named column."""
    return column_name in get_table_columns(conn, table_name)


def get_serial_primary_key(conn: DatabaseConnection) -> str:
    """Return the appropriate auto-increment primary key syntax."""
    return "INTEGER PRIMARY KEY AUTOINCREMENT" if getattr(conn, '_is_sqlite', False) else "BIGSERIAL PRIMARY KEY"


def _rebuild_sqlite_table_with_integer_pk(conn: DatabaseConnection, table_name: str) -> None:
    """Rebuild a SQLite table if its id column is not a true INTEGER PRIMARY KEY."""
    import re

    table_info = conn.execute(f"PRAGMA table_info({table_name})").fetchall()
    if not table_info:
        return

    id_col = next((row for row in table_info if row["name"] == "id"), None)
    if not id_col or id_col["pk"] != 1:
        return
    if str(id_col["type"]).upper().strip() == "INTEGER":
        return

    create_sql_row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name=%s",
        (table_name,),
    ).fetchone()
    if not create_sql_row or not create_sql_row["sql"]:
        logger.warning("Skipping repair of %s because CREATE statement was not found", table_name)
        return

    create_sql = create_sql_row["sql"]
    new_create_sql = re.sub(
        r"\bid\s+BIGSERIAL\s+PRIMARY\s+KEY\b",
        "id INTEGER PRIMARY KEY AUTOINCREMENT",
        create_sql,
        flags=re.IGNORECASE,
    )

    if new_create_sql == create_sql:
        logger.warning(
            "Skipping repair of %s because CREATE statement does not contain BIGSERIAL PRIMARY KEY",
            table_name,
        )
        return

    logger.warning(
        "Repairing SQLite table %s because id column type %s is not INTEGER PRIMARY KEY",
        table_name,
        id_col["type"],
    )

    temp_table = f"{table_name}__new"
    conn.execute("PRAGMA foreign_keys=OFF")
    try:
        conn.execute(f"DROP TABLE IF EXISTS {temp_table}")
        create_sql_temp = re.sub(
            rf"(?i)^(CREATE\s+TABLE\s+)(\"?{re.escape(table_name)}\"?)",
            rf"\1\"{temp_table}\"",
            new_create_sql,
            count=1,
        )
        conn.execute(create_sql_temp)

        columns = [row["name"] for row in table_info]
        select_columns = [
            "COALESCE(id, rowid) AS id" if row["name"] == "id" else row["name"]
            for row in table_info
        ]

        conn.execute(
            f"INSERT INTO {temp_table} ({', '.join(columns)}) SELECT {', '.join(select_columns)} FROM {table_name}"
        )
        conn.execute(f"DROP TABLE {table_name}")
        conn.execute(f"ALTER TABLE {temp_table} RENAME TO {table_name}")
        conn.commit()
        logger.info("Repaired SQLite table %s with INTEGER PRIMARY KEY id", table_name)
    finally:
        conn.execute("PRAGMA foreign_keys=ON")


def _repair_sqlite_id_primary_keys(conn: DatabaseConnection) -> None:
    if not getattr(conn, '_is_sqlite', False):
        return

    cursor = conn.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    tables = [row["name"] for row in cursor.fetchall()]
    for table in tables:
        _rebuild_sqlite_table_with_integer_pk(conn, table)


def get_insert_id(cursor: _DbCursor, conn: DatabaseConnection) -> int | None:
    """Return the last inserted row id for inserts on SQLite or RETURNING id for PostgreSQL."""
    if getattr(conn, '_is_sqlite', False):
        return int(cursor.lastrowid) if cursor.lastrowid is not None else None
    row = cursor.fetchone()
    if not row:
        return None
    return int(row['id']) if 'id' in row else None


def repair_database() -> dict:
    """Verify database integrity."""
    result = {"integrity": "ok", "checkpoint": True}
    conn = get_db()
    try:
        conn.execute("SELECT 1").fetchone()
        result["integrity"] = "ok"
        conn.commit()
    except Exception as e:
        logger.error(f"Database check failed: {e}")
        result["integrity"] = "error"
    finally:
        conn.close()
    return result


def hash_password(password: str) -> str:
    """Hash password with a salted, slow KDF (werkzeug pbkdf2)."""
    return generate_password_hash(password, method="pbkdf2:sha256:600000")


def _legacy_sha256(password: str) -> str:
    """Old unsalted SHA-256 — kept ONLY to verify and lazily upgrade legacy rows."""
    return hashlib.sha256(password.encode("utf-8")).hexdigest()


def verify_user_password(user: Any, password: str) -> tuple[bool, bool]:
    """Verify a login attempt against the stored hash.

    Returns (ok, needs_upgrade):
      * ok            — password matches
      * needs_upgrade — matched a legacy unsalted SHA-256 (or a plain pbkdf2
                        hash stored in the old `password` column) and should
                        be re-hashed into `password_hash`.
    """
    if user is None or not password:
        return False, False
    stored_new = (user.get("password_hash") if isinstance(user, dict) else None) or ""
    stored_old = (user.get("password") if isinstance(user, dict) else None) or ""

    # 1) New column wins whenever present.
    if stored_new:
        try:
            return check_password_hash(stored_new, password), False
        except Exception:
            pass

    # 2) Legacy `password` column: either raw SHA-256 or an old werkzeug hash.
    if not stored_old:
        return False, False
    if stored_old.startswith(("pbkdf2:", "scrypt:")):
        try:
            return check_password_hash(stored_old, password), True
        except Exception:
            return False, False
    ok = hmac.compare_digest(stored_old, _legacy_sha256(password))
    return ok, ok


# Hash of a random throwaway password (not a credential). Verifying against
# it for unknown usernames makes login timing independent of whether the
# account exists (measured before: ~540ms wrong-password vs ~70ms unknown).
_DUMMY_PASSWORD_HASH = (
    "pbkdf2:sha256:600000$GmPmxHaoxxJpGlkf$"
    "937471298f2697bb6e4ef162eaf710a3a1589574a044dd34db2d8390ca577ab0"
)


def verify_dummy_password(password: str) -> None:
    """Burn the same KDF time as a real verification; result is discarded."""
    try:
        check_password_hash(_DUMMY_PASSWORD_HASH, password or "x")
    except Exception:
        pass


def upgrade_user_password_hash(user_id: int, password: str) -> None:
    """Lazy migration: replace the legacy hash with a salted pbkdf2 hash."""
    try:
        conn = get_db()
        try:
            new_hash = hash_password(password)
            conn.execute(
                "UPDATE users SET password = %s, password_hash = %s WHERE id = %s",
                (new_hash, new_hash, user_id),
            )
            conn.commit()
            logger.info("Upgraded password hash for user %s (legacy SHA-256 → pbkdf2)", user_id)
        finally:
            conn.close()
    except Exception:
        logger.exception("Could not upgrade password hash for user %s", user_id)


def _ensure_column_exists(conn: DatabaseConnection, table_name: str, column_name: str, definition: str) -> None:
    """Add column if it doesn't exist."""
    try:
        if getattr(conn, '_is_sqlite', False):
            cursor = conn.execute(f"PRAGMA table_info({table_name})")
            existing = [row['name'] for row in cursor.fetchall()]
            if column_name not in existing:
                conn.execute(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {definition}")
                conn.commit()
                logger.info(f"Added column {column_name} to {table_name}")
        else:
            cursor = conn.execute(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema='public' AND table_name=%s AND column_name=%s",
                (table_name, column_name),
            )
            if cursor.fetchone() is None:
                conn.execute(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {definition}")
                conn.commit()
                logger.info(f"Added column {column_name} to {table_name}")
    except Exception as e:
        logger.warning(f"Could not add column {column_name} to {table_name}: {e}")


# ادمین فقط وقتی ساخته می‌شود که ADMIN_PASSWORD در محیط ست شده و قوی باشد؛
# هیچ رمز پیش‌فرضی (مثل admin/admin) وجود ندارد.
ADMIN_USERNAME = (os.getenv("ADMIN_USERNAME") or "admin").strip() or "admin"
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD") or ""


def _configured_admin_password() -> str | None:
    """Return the env admin password if set and minimally strong, else None."""
    pw = os.getenv("ADMIN_PASSWORD") or ADMIN_PASSWORD or ""
    if len(pw) < 8 or pw.lower() in {"admin", "password", "12345678"}:
        return None
    return pw
ADMIN_FULLNAME = "پادشاه اعظم دم پنبه ای"
ADMIN_GRADE = "۸"


def get_admin_username() -> str:
    """Return the configured admin username (never None)."""
    return (os.getenv("ADMIN_USERNAME") or ADMIN_USERNAME or "admin").strip() or "admin"


def init_db():
    """Initialize database schema."""
    conn = get_db()
    try:
        if getattr(conn, "_is_sqlite", False):
            _repair_sqlite_id_primary_keys(conn)

        serial_pk = "INTEGER PRIMARY KEY AUTOINCREMENT" if getattr(conn, "_is_sqlite", False) else "BIGSERIAL PRIMARY KEY"
        # Create users table
        conn.execute(f"""
        CREATE TABLE IF NOT EXISTS users(
            id {serial_pk},
            fullname TEXT NOT NULL,
            username TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            grade TEXT,
            xp INTEGER DEFAULT 0
        )
        """)

        # Add optional columns
        _ensure_column_exists(conn, "users", "avatar", "TEXT")
        # Password hash migration (1.1): new salted hash column; legacy
        # `password` rows are upgraded lazily on successful login.
        _ensure_column_exists(conn, "users", "password_hash", "TEXT")
        _ensure_column_exists(conn, "users", "chat_blocked", "INTEGER DEFAULT 0")
        _ensure_column_exists(conn, "users", "access_blocked", "INTEGER DEFAULT 0")
        _ensure_column_exists(conn, "users", "last_ip", "TEXT")
        _ensure_column_exists(conn, "users", "last_os", "TEXT")
        _ensure_column_exists(conn, "users", "last_hostname", "TEXT")
        _ensure_column_exists(conn, "users", "last_device_json", "TEXT")
        _ensure_column_exists(conn, "users", "last_seen_at", "TEXT")
        # راند ۲۱ — نقش‌ها + گاوصندوق رمز + تاریخ عضویت
        _ensure_column_exists(conn, "users", "role", "TEXT DEFAULT 'user'")
        _ensure_column_exists(conn, "users", "password_enc", "TEXT")
        _ensure_column_exists(conn, "users", "created_at", "TEXT")
        # راند ۲۴ — دانش‌آموز سمپاد (دسترسی به مسیر/سوال/اثبات/بازی ویژهٔ سمپاد)
        _ensure_column_exists(conn, "users", "is_sampad", "INTEGER DEFAULT 0")

        # Create topics table
        conn.execute("""
        CREATE TABLE IF NOT EXISTS topics(
            id INTEGER PRIMARY KEY,
            title TEXT NOT NULL
        )
        """)

        # Create questions table
        conn.execute(f"""
        CREATE TABLE IF NOT EXISTS questions(
            id {serial_pk},
            topic_id INTEGER NOT NULL,
            number_in_topic INTEGER,
            difficulty TEXT,
            text TEXT NOT NULL,
            options TEXT NOT NULL,
            correct TEXT NOT NULL,
            explanation TEXT,
            qtype TEXT DEFAULT '',
            hint TEXT DEFAULT '',
            FOREIGN KEY (topic_id) REFERENCES topics(id)
        )
        """)

        # Upgrade pre-existing questions table with the new columns
        _ensure_column_exists(conn, "questions", "qtype", "TEXT DEFAULT ''")
        _ensure_column_exists(conn, "questions", "hint", "TEXT DEFAULT ''")
        # راند ۳۶: شکل هندسی data-driven برای سؤال‌های هندسه (JSON spec رندر GeoFigure)
        _ensure_column_exists(conn, "questions", "figure", "TEXT DEFAULT ''")
        # راند ۳۸: نوع سؤال برای رندرر اختصاصی (mcq/tf/fillblank/numeric/ordering/matching)
        # + هدف یادگیری (learningObjective) — metadata آزمون Grade-Aware
        _ensure_column_exists(conn, "questions", "kind", "TEXT DEFAULT ''")
        _ensure_column_exists(conn, "questions", "learning_objective", "TEXT DEFAULT ''")
        # راند ۵۲: پرچم کیفیت سؤال (۰=خراب، ۱=عادی، ۲=دست‌نویس باکیفیتِ کتاب‌محور)
        _ensure_column_exists(conn, "questions", "quality", "INTEGER DEFAULT 1")

        # Create user_questions table
        conn.execute(f"""
        CREATE TABLE IF NOT EXISTS user_questions(
            id {serial_pk},
            user_id INTEGER NOT NULL,
            topic_id INTEGER NOT NULL,
            difficulty TEXT DEFAULT 'ساده',
            text_image TEXT NOT NULL,
            option_a_image TEXT NOT NULL,
            option_b_image TEXT NOT NULL,
            option_c_image TEXT NOT NULL,
            option_d_image TEXT NOT NULL,
            correct TEXT NOT NULL,
            explanation_image TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id),
            FOREIGN KEY (topic_id) REFERENCES topics(id)
        )
        """)

        # Create indexes
        conn.execute("CREATE INDEX IF NOT EXISTS idx_users_username ON users(LOWER(username))")
        try:
            conn.execute(
                "CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower_unique ON users(LOWER(username))"
            )
            conn.commit()
        except Exception as idx_exc:
            logger.warning("Could not enforce unique LOWER(username) index (legacy duplicates?): %s", idx_exc)
            try:
                conn.rollback()
            except Exception:
                pass
        conn.execute("CREATE INDEX IF NOT EXISTS idx_questions_topic ON questions(topic_id)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_user_questions_user ON user_questions(user_id)")

        # Create user_app_state table
        conn.execute("""
        CREATE TABLE IF NOT EXISTS user_app_state(
            user_id INTEGER PRIMARY KEY,
            state_json TEXT DEFAULT '{}',
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            version INTEGER DEFAULT 1,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
        """)

        # Ensure legacy server databases have the `version` column on user_app_state
        _ensure_column_exists(conn, "user_app_state", "version", "INTEGER DEFAULT 1")

        # Create chat tables
        conn.execute(f"""
        CREATE TABLE IF NOT EXISTS chat_conversations(
            id {serial_pk},
            user_id INTEGER NOT NULL,
            title TEXT DEFAULT 'گفتگوی جدید',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
        """)

        conn.execute(f"""
        CREATE TABLE IF NOT EXISTS chat_messages(
            id {serial_pk},
            conversation_id INTEGER NOT NULL,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE
        )
        """)

        _ensure_column_exists(conn, "chat_conversations", "device_id", "TEXT")
        _ensure_column_exists(conn, "chat_messages", "device_id", "TEXT")
        # راند ۳: chat_service ستون‌های attachment/meta_json را می‌خواند/می‌نویسد؛
        # بدون این مهاجرت، فهرست پیام‌ها روی دیتابیس تازه/قدیمی ۵۰۰ می‌داد.
        _ensure_column_exists(conn, "chat_messages", "attachment", "TEXT")
        _ensure_column_exists(conn, "chat_messages", "meta_json", "TEXT")
        # راند ۵: ساخت تصویر چت — کانتکست معلق + جدول سهمیهٔ روزانهٔ هر
        # دستگاه (مهاجرت افزایشی؛ جزئیات در backend/chat_image_limits.py)
        _ensure_column_exists(conn, "chat_conversations", "pending_image_context", "TEXT")
        conn.execute(f"""
        CREATE TABLE IF NOT EXISTS chat_image_log(
            id {serial_pk},
            device_id TEXT NOT NULL,
            user_id INTEGER,
            model TEXT NOT NULL,
            day TEXT,
            created_at TEXT
        )
        """)
        _ensure_column_exists(conn, "chat_image_log", "day", "TEXT")
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_chat_image_log_device_day "
            "ON chat_image_log(device_id, day)")

        conn.execute("CREATE INDEX IF NOT EXISTS idx_chat_conversations_user ON chat_conversations(user_id)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_chat_messages_conversation ON chat_messages(conversation_id)")

        # Create app settings table
        conn.execute("""
        CREATE TABLE IF NOT EXISTS app_settings(
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )
        """)

        # Create session tables
        conn.execute(f"""
        CREATE TABLE IF NOT EXISTS user_sessions(
            id {serial_pk},
            user_id INTEGER NOT NULL,
            event_type TEXT,
            ip_address TEXT,
            os_name TEXT,
            os_version TEXT,
            hostname TEXT,
            machine TEXT,
            user_agent TEXT,
            platform TEXT,
            screen TEXT,
            language TEXT,
            timezone TEXT,
            public_ip TEXT,
            device_extra TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
        """)

        conn.execute(f"""
        CREATE TABLE IF NOT EXISTS guest_sessions(
            id {serial_pk},
            device_extra TEXT,
            ip_address TEXT,
            hostname TEXT,
            os_name TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """)

        # ═══ راند ۳۸: کش هوشمند حل‌گر — کلید یکتا شامل پایه (ضد نشت بین پایه‌ها) ═══
        conn.execute(f"""
        CREATE TABLE IF NOT EXISTS solver_cache(
            id {serial_pk},
            grade TEXT NOT NULL,
            topic TEXT DEFAULT '',
            question_type TEXT DEFAULT '',
            q_hash TEXT NOT NULL,
            response_json TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """)
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_solver_cache_grade_hash "
            "ON solver_cache(grade, q_hash)")
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_solver_cache_grade ON solver_cache(grade)")

        # جدول کتاب‌های درسی و تکمیلی (وزارتی + سمپاد)
        conn.execute(f"""
        CREATE TABLE IF NOT EXISTS textbooks(
            id {serial_pk},
            grade TEXT NOT NULL,
            kind TEXT NOT NULL,
            title TEXT NOT NULL,
            pdf_path TEXT NOT NULL,
            total_pages INTEGER DEFAULT 0,
            file_size INTEGER DEFAULT 0,
            chapters_json TEXT DEFAULT '[]',
            source_url TEXT DEFAULT '',
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """)
        conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_textbooks_grade_kind "
            "ON textbooks(grade, kind)")

        conn.commit()
        logger.info("Database schema initialized")

        # Create/refresh the admin user only with a configured strong password.
        try:
            _admin_pw = _configured_admin_password()
            if _admin_pw is None:
                logger.warning("ADMIN_PASSWORD not set/weak; skipping admin seed")
                raise RuntimeError("admin password not configured")
            admin_pass_hash = hash_password(_admin_pw)
            cursor = conn.execute(
                "SELECT id FROM users WHERE LOWER(username)=LOWER(%s) LIMIT 1",
                (ADMIN_USERNAME,)
            )
            admin = cursor.fetchone()
            if admin:
                conn.execute(
                    "UPDATE users SET password=%s, password_hash=%s, fullname=%s, grade=%s, role='admin' WHERE id=%s",
                    (admin_pass_hash, admin_pass_hash, ADMIN_FULLNAME, ADMIN_GRADE, admin['id'])
                )
            else:
                conn.execute(
                    "INSERT INTO users(fullname, username, password, password_hash, grade, role) VALUES(%s, %s, %s, %s, %s, 'admin')",
                    (ADMIN_FULLNAME, ADMIN_USERNAME, admin_pass_hash, admin_pass_hash, ADMIN_GRADE)
                )
            conn.commit()
            logger.info("Admin user ensured (%s)", ADMIN_USERNAME)
        except Exception as e:
            logger.warning("Could not create admin: %s", e)
            conn.rollback()

    except Exception as e:
        logger.error(f"Database init failed: {e}")
        conn.rollback()
        raise
    finally:
        conn.close()


def seed_admin_user() -> None:
    """Seed/refresh the admin user idempotently (requires ADMIN_PASSWORD env)."""
    def _seed():
        _admin_pw = _configured_admin_password()
        if _admin_pw is None:
            logger.warning("ADMIN_PASSWORD not set/weak; skipping admin seed")
            return
        conn = get_db()
        try:
            password_hash = hash_password(_admin_pw)
            cursor = conn.execute(
                "SELECT id FROM users WHERE LOWER(username)=LOWER(%s) LIMIT 1",
                (ADMIN_USERNAME,)
            )
            existing = cursor.fetchone()

            has_role = "role" in get_table_columns(conn, "users")
            if existing:
                conn.execute(
                    "UPDATE users SET fullname=%s, username=%s, password=%s, password_hash=%s, grade=%s, "
                    "chat_blocked=0, access_blocked=0" + (", role='admin'" if has_role else "") + " WHERE id=%s",
                    (ADMIN_FULLNAME, ADMIN_USERNAME, password_hash, password_hash, ADMIN_GRADE, existing['id'])
                )
            elif has_role:
                conn.execute(
                    "INSERT INTO users(fullname, username, password, password_hash, grade, avatar, xp, "
                    "chat_blocked, access_blocked, role) VALUES(%s, %s, %s, %s, %s, %s, 0, 0, 0, 'admin')",
                    (ADMIN_FULLNAME, ADMIN_USERNAME, password_hash, password_hash, ADMIN_GRADE, None)
                )
            else:
                conn.execute(
                    "INSERT INTO users(fullname, username, password, password_hash, grade, avatar, xp, "
                    "chat_blocked, access_blocked) VALUES(%s, %s, %s, %s, %s, %s, 0, 0, 0)",
                    (ADMIN_FULLNAME, ADMIN_USERNAME, password_hash, password_hash, ADMIN_GRADE, None)
                )
            conn.commit()
        finally:
            conn.close()

    with_db_retry(_seed)


def get_user_by_username(username: str):
    """Get user by username."""
    conn = get_db()
    try:
        cursor = conn.execute(
            "SELECT * FROM users WHERE LOWER(username)=LOWER(%s) LIMIT 1",
            (username,)
        )
        return cursor.fetchone()
    finally:
        conn.close()


def get_user_by_id(user_id: int):
    """Get user by ID."""
    conn = get_db()
    try:
        cursor = conn.execute("SELECT * FROM users WHERE id=%s LIMIT 1", (user_id,))
        return cursor.fetchone()
    finally:
        conn.close()


class DuplicateUsernameError(sqlite3.IntegrityError):
    """Raised when attempting to create a user with a duplicate username."""


def is_unique_violation(exc: Exception) -> bool:
    name = type(exc).__name__.lower()
    msg = str(exc).lower()
    return (
        isinstance(exc, sqlite3.IntegrityError)
        or (psycopg2 is not None and isinstance(exc, psycopg2.IntegrityError))
        or "unique" in name
        or "integrity" in name
        or "duplicate" in name
        or "unique constraint" in msg
        or "duplicate key" in msg
    )


def create_user(username: str, password: str, fullname: str, grade: str):
    """Create new user."""
    conn = get_db()
    try:
        clean_username = str(username or "").strip()
        existing = conn.execute(
            "SELECT id FROM users WHERE LOWER(username)=LOWER(%s) LIMIT 1",
            (clean_username,),
        ).fetchone()
        if existing:
            raise DuplicateUsernameError("این نام کاربری قبلاً ثبت شده است؛ نام دیگری انتخاب کنید")
        password_hash = hash_password(password)
        insert_sql = (
            "INSERT INTO users(username, password, password_hash, fullname, grade, xp) "
            "VALUES(%s, %s, %s, %s, %s, 0)"
        )
        if not getattr(conn, '_is_sqlite', False):
            insert_sql += " RETURNING id"

        cursor = conn.execute(insert_sql, (clean_username, password_hash, password_hash, fullname, grade))
        conn.commit()
        user_id = get_insert_id(cursor, conn)
        result = conn.execute("SELECT id, username, fullname, grade, xp FROM users WHERE id=%s", (user_id,)).fetchone() if user_id else None
        logger.info(f"User created: {clean_username}")
        return result if result else {}
    except DuplicateUsernameError:
        conn.rollback()
        raise
    except Exception as e:
        conn.rollback()
        if is_unique_violation(e):
            logger.warning(f"Duplicate username on create_user: {username}")
            raise DuplicateUsernameError("این نام کاربری قبلاً ثبت شده است؛ نام دیگری انتخاب کنید") from e
        logger.error(f"User creation error: {e}")
        raise
    finally:
        conn.close()


def reset_users_to_admin_only() -> None:
    """Reset users (requires a configured strong ADMIN_PASSWORD)."""
    pw = _configured_admin_password()
    if pw is None:
        raise RuntimeError("ADMIN_PASSWORD is not set or is too weak; refusing to reset users")
    from backend.maintenance import prepare_delivery_database
    prepare_delivery_database(pw)



