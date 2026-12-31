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
# R5: guessing must also be bounded when the attacker rotates IPs
# (account-wide) or sprays many usernames from one address (IP-wide).
# Account threshold is deliberately higher: a hard low cap would let
# anyone lock a victim out of their own account (lockout DoS).
MAX_ATTEMPTS_PER_ACCOUNT = 30
MAX_ATTEMPTS_PER_IP = 60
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
            since = (
                f"datetime('now', '-{WINDOW_SEC} seconds')"
                if is_sqlite(conn)
                else f"NOW() - INTERVAL '{WINDOW_SEC} seconds'"
            )
            row = conn.execute(
                "SELECT "
                "SUM(CASE WHEN ip_address = %s AND username = %s THEN 1 ELSE 0 END) AS pair_n, "
                "SUM(CASE WHEN username = %s THEN 1 ELSE 0 END) AS account_n, "
                "SUM(CASE WHEN ip_address = %s THEN 1 ELSE 0 END) AS ip_n "
                f"FROM login_attempts WHERE attempted_at >= {since} "
                "AND (username = %s OR ip_address = %s)",
                (ip_n, user_n, user_n, ip_n, user_n, ip_n),
            ).fetchone()
            conn.commit()
        finally:
            conn.close()
        counts = row or {}
        if (
            int(counts.get("pair_n") or 0) >= MAX_ATTEMPTS
            or int(counts.get("account_n") or 0) >= MAX_ATTEMPTS_PER_ACCOUNT
            or int(counts.get("ip_n") or 0) >= MAX_ATTEMPTS_PER_IP
        ):
            logger.warning(
                "login lockout ip=%s username=%s pair=%s account=%s ip_total=%s",
                ip_n, user_n, counts.get("pair_n"),
                counts.get("account_n"), counts.get("ip_n"),
            )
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


# ─── R5: password policy (register / change / admin reset / teacher) ───
# Existing passwords keep working; the policy only gates *new* passwords.
PASSWORD_MIN_LEN = 8
PASSWORD_MAX_LEN = 128

_COMMON_PASSWORDS = frozenset({
    "12345678", "123456789", "1234567890", "87654321", "11111111",
    "00000000", "password", "password1", "password123", "passw0rd",
    "qwerty123", "qwertyui", "abcd1234", "abc12345", "iloveyou",
    "admin123", "administrator", "letmein123", "welcome1", "football",
    "baseball", "sunshine", "princess", "superman", "trustno1",
    "starwars", "computer", "internet", "samsung1", "pokemon1",
    "naruto123", "minecraft", "roblox123", "fortnite", "lol12345",
    "12341234", "11223344", "12121212", "12344321", "1122334455",
    "aa123456", "a1234567", "123456a", "123456aa", "q1234567",
    "zxcvbnm1", "asdfghjk", "1q2w3e4r", "q1w2e3r4", "p@ssw0rd",
    "ramz1234", "iran1234", "tehran123", "math1234", "school123",
})


def validate_password_strength(password, username: str = "") -> str | None:
    """Return a Persian error message, or None when the password is OK."""
    pw = password if isinstance(password, str) else ""
    if len(pw) < PASSWORD_MIN_LEN:
        return "رمز عبور باید حداقل ۸ کاراکتر باشد"
    if len(pw) > PASSWORD_MAX_LEN:
        return "رمز عبور نباید بیشتر از ۱۲۸ کاراکتر باشد"
    low = pw.strip().lower()
    if low in _COMMON_PASSWORDS:
        return "این رمز عبور خیلی رایج و قابل حدس است؛ رمز دیگری انتخاب کنید"
    if username and low == str(username).strip().lower():
        return "رمز عبور نباید با نام کاربری یکی باشد"
    if len(set(pw)) == 1:
        return "رمز عبور نباید از تکرار یک کاراکتر ساخته شود"
    if pw.isdigit() and (
        pw in "".join(str(i % 10) for i in range(30))
        or pw in "".join(str(9 - i % 10) for i in range(30))
    ):
        return "رمز عبور عددیِ پشت‌سرهم قابل حدس است؛ رمز دیگری انتخاب کنید"
    return None
