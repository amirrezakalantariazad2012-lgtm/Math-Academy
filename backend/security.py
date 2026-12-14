"""Login brute-force protection — persisted in the database (4.2).

The previous implementation kept counters in a process-local dict, so every
restart wiped the lock and multiple workers never shared it. Attempts are now
stored in the `login_attempts` table (works on both SQLite and PostgreSQL)
with periodic cleanup of rows older than the sliding window.
"""
from __future__ import annotations

import logging
import threading
import time

logger = logging.getLogger(__name__)

WINDOW_SEC = 900
MAX_ATTEMPTS = 12
_schema_ready = False
_schema_lock = threading.Lock()


def _ensure_schema() -> None:
    global _schema_ready
    if _schema_ready:
        return
    with _schema_lock:
        if _schema_ready:
            return
        try:
            from backend.database import get_db, get_serial_primary_key

            conn = get_db()
            try:
                serial_pk = get_serial_primary_key(conn)
                conn.execute(f"""
                CREATE TABLE IF NOT EXISTS login_attempts(
                    id {serial_pk},
                    ip_address TEXT NOT NULL,
                    username TEXT NOT NULL,
                    attempted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                )
                """)
                conn.execute(
                    "CREATE INDEX IF NOT EXISTS idx_login_attempts_key "
                    "ON login_attempts(ip_address, username, attempted_at)"
                )
                conn.commit()
            finally:
                conn.close()
            _schema_ready = True
        except Exception:
            logger.exception("could not ensure login_attempts schema")


def _cleanup(conn) -> None:
    """Drop rows older than the window (cheap, runs with each check)."""
    try:
        from backend.database import is_sqlite

        if is_sqlite(conn):
            conn.execute(
                f"DELETE FROM login_attempts WHERE attempted_at < datetime('now', '-{WINDOW_SEC} seconds')"
            )
        else:
            conn.execute(
                f"DELETE FROM login_attempts WHERE attempted_at < NOW() - INTERVAL '{WINDOW_SEC} seconds'"
            )
    except Exception:
        logger.debug("login_attempts cleanup skipped", exc_info=True)


def _client_key(ip: str, username: str) -> tuple[str, str]:
    return (ip or "", (username or "").lower())


def check_login_allowed(ip: str, username: str) -> tuple[bool, str | None]:
    _ensure_schema()
    ip_n, user_n = _client_key(ip, username)
    try:
        from backend.database import get_db, is_sqlite

        conn = get_db()
        try:
            _cleanup(conn)
            if is_sqlite(conn):
                row = conn.execute(
                    f"SELECT COUNT(*) AS n FROM login_attempts "
                    f"WHERE ip_address = %s AND username = %s "
                    f"AND attempted_at >= datetime('now', '-{WINDOW_SEC} seconds')",
                    (ip_n, user_n),
                ).fetchone()
            else:
                row = conn.execute(
                    f"SELECT COUNT(*) AS n FROM login_attempts "
                    f"WHERE ip_address = %s AND username = %s "
                    f"AND attempted_at >= NOW() - INTERVAL '{WINDOW_SEC} seconds'",
                    (ip_n, user_n),
                ).fetchone()
            conn.commit()
        finally:
            conn.close()
        if row and int(row.get("n") or 0) >= MAX_ATTEMPTS:
            return False, "تلاش‌های زیاد. ۱۵ دقیقه بعد دوباره امتحان کنید."
    except Exception:
        # fail open: DB problems must never permanently lock users out,
        # but log loudly so the issue is visible
        logger.exception("check_login_allowed failed; failing open")
    return True, None


def record_login_failure(ip: str, username: str) -> None:
    _ensure_schema()
    ip_n, user_n = _client_key(ip, username)
    try:
        from backend.database import get_db

        conn = get_db()
        try:
            conn.execute(
                "INSERT INTO login_attempts(ip_address, username) VALUES (%s, %s)",
                (ip_n, user_n),
            )
            conn.commit()
        finally:
            conn.close()
    except Exception:
        logger.exception("record_login_failure failed")


def clear_login_attempts(ip: str, username: str) -> None:
    _ensure_schema()
    ip_n, user_n = _client_key(ip, username)
    try:
        from backend.database import get_db

        conn = get_db()
        try:
            conn.execute(
                "DELETE FROM login_attempts WHERE ip_address = %s AND username = %s",
                (ip_n, user_n),
            )
            conn.commit()
        finally:
            conn.close()
    except Exception:
        logger.exception("clear_login_attempts failed")


def purge_old_attempts() -> None:
    """Periodic maintenance hook — prune everything older than the window."""
    _ensure_schema()
    try:
        from backend.database import get_db

        conn = get_db()
        try:
            _cleanup(conn)
            conn.commit()
        finally:
            conn.close()
    except Exception:
        logger.exception("purge_old_attempts failed")
