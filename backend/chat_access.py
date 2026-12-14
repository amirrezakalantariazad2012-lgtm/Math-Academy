"""User access control — chat block vs full app block."""
from __future__ import annotations

import logging

from backend.chat_limits import get_user_chat_usage
from backend.database import get_admin_username, get_db, get_table_columns, get_upsert_query
from backend.runtime_mode import is_server_runtime

logger = logging.getLogger(__name__)

KEY_CHAT_GLOBAL = "chat_globally_enabled"

# Soft cache for same-process UI hints only. Access checks always hit the DB so
# multi-worker Gunicorn (and other processes) see committed admin changes.
_access_block_cache: dict[int, bool] = {}


def _get_setting(key: str, default: str = "") -> str:
    conn = get_db()
    try:
        row = conn.execute("SELECT value FROM app_settings WHERE key = %s", (key,)).fetchone()
    finally:
        conn.close()
    return row["value"] if row else default


def _set_setting(key: str, value: str) -> None:
    conn = get_db()
    try:
        query = get_upsert_query(
            conn,
            "INSERT OR REPLACE INTO app_settings(key, value) VALUES (%s, %s)",
            "INSERT INTO app_settings(key, value) VALUES (%s, %s) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        conn.execute(query, (key, value))
        conn.commit()
    except Exception:
        logger.exception("Failed to persist app_settings key=%s", key)
        try:
            conn.rollback()
        except Exception:
            pass
        raise
    finally:
        conn.close()


def get_global_chat_enabled() -> bool:
    raw = _get_setting(KEY_CHAT_GLOBAL, "true")
    return raw.strip().lower() in ("1", "true", "yes", "on")


def set_global_chat_enabled(enabled: bool) -> None:
    _set_setting(KEY_CHAT_GLOBAL, "true" if enabled else "false")


def ensure_access_schema() -> None:
    conn = get_db()
    try:
        conn.execute("""
        CREATE TABLE IF NOT EXISTS app_settings(
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )
        """)
        cols = get_table_columns(conn, "users")
        if "chat_blocked" not in cols:
            conn.execute("ALTER TABLE users ADD COLUMN chat_blocked INTEGER NOT NULL DEFAULT 0")
        if "access_blocked" not in cols:
            conn.execute("ALTER TABLE users ADD COLUMN access_blocked INTEGER NOT NULL DEFAULT 0")
        conn.commit()
    except Exception:
        logger.exception("ensure_access_schema failed")
        try:
            conn.rollback()
        except Exception:
            pass
        raise
    finally:
        conn.close()


def warm_access_block_cache() -> None:
    """Load access block flags from database into in-memory hint cache."""
    conn = get_db()
    try:
        rows = conn.execute("SELECT id, access_blocked FROM users").fetchall()
    except Exception as e:
        logger.warning("Failed to load access block cache: %s", e)
        return
    finally:
        conn.close()

    for row in rows:
        try:
            user_id = row.get("id") if hasattr(row, "get") else row["id"]
            if user_id is None:
                logger.warning("Skipping user row with NULL id in warm_access_block_cache")
                continue
            _access_block_cache[int(user_id)] = _blocked_flag(
                row.get("access_blocked") if hasattr(row, "get") else row["access_blocked"]
            )
        except (TypeError, ValueError, KeyError) as e:
            logger.warning("Malformed user row in warm_access_block_cache: %r, error: %s", row, e)
            continue


def _blocked_flag(value) -> bool:
    if value is None:
        return False
    if isinstance(value, bool):
        return value
    try:
        return int(value) == 1
    except (TypeError, ValueError):
        return str(value).strip().lower() in {"1", "true", "yes", "on"}


def _user_flags(user_id: int) -> tuple[bool, bool] | None:
    ensure_access_schema()
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT chat_blocked, access_blocked, username FROM users WHERE id = %s",
            (user_id,),
        ).fetchone()
    finally:
        conn.close()
    if not row:
        return None
    return _blocked_flag(row["chat_blocked"]), _blocked_flag(row["access_blocked"])


def is_user_access_blocked(user_id: int) -> bool:
    flags = _user_flags(user_id)
    return True if flags is None else flags[1]


def is_user_chat_blocked(user_id: int) -> bool:
    flags = _user_flags(user_id)
    return True if flags is None else flags[0]


def find_user_for_block(identifier: str) -> dict | None:
    raw = (identifier or "").strip().lstrip("@")
    if not raw:
        return None
    ensure_access_schema()
    conn = get_db()
    try:
        row = None
        if raw.isdigit():
            row = conn.execute(
                """
                SELECT id, fullname, username, chat_blocked, access_blocked
                FROM users WHERE id = %s
                """,
                (int(raw),),
            ).fetchone()
        if not row:
            row = conn.execute(
                """
                SELECT id, fullname, username, chat_blocked, access_blocked
                FROM users WHERE username = %s
                """,
                (raw,),
            ).fetchone()
        if not row:
            row = conn.execute(
                """
                SELECT id, fullname, username, chat_blocked, access_blocked
                FROM users WHERE LOWER(username) = LOWER(%s)
                """,
                (raw,),
            ).fetchone()
        if not row:
            row = conn.execute(
                """
                SELECT id, fullname, username, chat_blocked, access_blocked
                FROM users WHERE username LIKE %s OR fullname LIKE %s
                LIMIT 1
                """,
                (f"%{raw}%", f"%{raw}%"),
            ).fetchone()
    finally:
        conn.close()
    if not row:
        return None
    return dict(row)


def set_user_access_blocked(identifier: str, blocked: bool) -> tuple[bool, str, dict | None]:
    user = find_user_for_block(identifier)
    if not user:
        return False, f"کاربر «{identifier}» یافت نشد.", None
    admin_name = get_admin_username().lower()
    if blocked and str(user["username"]).lower() == admin_name:
        return False, "امکان مسدود کردن حساب ادمین وجود ندارد.", None

    conn = get_db()
    try:
        conn.execute(
            """
            UPDATE users
            SET access_blocked = %s, chat_blocked = %s
            WHERE id = %s
            """,
            (1 if blocked else 0, 1 if blocked else 0, user["id"]),
        )
        conn.commit()
        verified = conn.execute(
            "SELECT access_blocked, chat_blocked, fullname, username FROM users WHERE id = %s",
            (user["id"],),
        ).fetchone()
    except Exception:
        logger.exception(
            "set_user_access_blocked failed identifier=%s blocked=%s user_id=%s",
            identifier,
            blocked,
            user.get("id"),
        )
        try:
            conn.rollback()
        except Exception:
            pass
        return False, "خطا در ذخیره وضعیت دسترسی.", None
    finally:
        conn.close()

    if not verified:
        return False, "خطا در ذخیره وضعیت.", None

    access_on = _blocked_flag(verified["access_blocked"])
    if blocked and not access_on:
        logger.error("access block not persisted user_id=%s", user["id"])
        return False, f"خطا: مسدودسازی ذخیره نشد (ID:{user['id']}).", None
    if not blocked and access_on:
        logger.error("access unblock not persisted user_id=%s", user["id"])
        return False, f"خطا: آزادسازی ذخیره نشد (ID:{user['id']}).", None

    action = "قطع شد" if blocked else "آزاد شد"
    msg = (
        f"کاربر {verified['fullname']} (@{verified['username']}) — ID:{user['id']}\n"
        f"دسترسی اپ + چت: {action}\n"
        f"تأیید DB: access={int(access_on)}, chat={int(_blocked_flag(verified['chat_blocked']))}"
    )
    user["access_blocked"] = access_on
    user["chat_blocked"] = _blocked_flag(verified["chat_blocked"])
    _access_block_cache[int(user["id"])] = access_on
    logger.info(
        "access_blocked updated user_id=%s username=%s blocked=%s server=%s",
        user["id"],
        verified["username"],
        access_on,
        is_server_runtime(),
    )
    return True, msg, user


def set_user_chat_only_blocked(identifier: str, blocked: bool) -> tuple[bool, str, dict | None]:
    """Block/unblock chat bot only — app login stays allowed."""
    user = find_user_for_block(identifier)
    if not user:
        return False, f"کاربر «{identifier}» یافت نشد.", None
    admin_name = get_admin_username().lower()
    if blocked and str(user["username"]).lower() == admin_name:
        return False, "امکان قطع چت ادمین وجود ندارد.", None

    conn = get_db()
    try:
        conn.execute(
            "UPDATE users SET chat_blocked = %s WHERE id = %s",
            (1 if blocked else 0, user["id"]),
        )
        conn.commit()
        verified = conn.execute(
            "SELECT chat_blocked, fullname, username FROM users WHERE id = %s",
            (user["id"],),
        ).fetchone()
    except Exception:
        logger.exception(
            "set_user_chat_only_blocked failed identifier=%s blocked=%s user_id=%s",
            identifier,
            blocked,
            user.get("id"),
        )
        try:
            conn.rollback()
        except Exception:
            pass
        return False, "خطا در ذخیره وضعیت چت.", None
    finally:
        conn.close()
    if not verified:
        return False, "خطا در ذخیره وضعیت چت.", None

    on = _blocked_flag(verified["chat_blocked"])
    if blocked and not on:
        logger.error("chat block not persisted user_id=%s", user["id"])
        return False, f"خطا: قطع چت ذخیره نشد (ID:{user['id']}).", None
    if not blocked and on:
        logger.error("chat unblock not persisted user_id=%s", user["id"])
        return False, f"خطا: آزادسازی چت ذخیره نشد (ID:{user['id']}).", None

    action = "قطع شد" if blocked else "آزاد شد"
    msg = (
        f"چت بات کاربر {verified['fullname']} (@{verified['username']}) — ID:{user['id']}\n"
        f"دسترسی چت: {action}"
    )
    user["chat_blocked"] = on
    logger.info(
        "chat_blocked updated user_id=%s username=%s blocked=%s",
        user["id"],
        verified["username"],
        on,
    )
    return True, msg, user


def set_user_chat_blocked_by_username(username: str, blocked: bool) -> tuple[bool, str]:
    ok, msg, _ = set_user_chat_only_blocked(username, blocked)
    return ok, msg


def is_chat_allowed(user_id: int) -> tuple[bool, str | None]:
    if user_id <= 0:
        return False, "ورود لازم است"
    if is_user_access_blocked(user_id):
        return False, "دسترسی شما توسط مدیر قطع شده است"
    if not get_global_chat_enabled():
        return False, "چت بات موقتاً توسط مدیر غیرفعال شده است"
    if is_user_chat_blocked(user_id):
        return False, "دسترسی چت بات شما قطع شده است"
    return True, None


def is_app_access_allowed(user_id: int) -> tuple[bool, str | None]:
    """Always read access_blocked from DB so admin changes apply across workers."""
    if user_id <= 0:
        return True, None
    blocked = is_user_access_blocked(user_id)
    _access_block_cache[user_id] = blocked
    if blocked:
        return False, "دسترسی شما توسط مدیر قطع شده است. با پشتیبانی تماس بگیرید."
    return True, None


def count_user_chat_messages(user_id: int) -> int:
    conn = get_db()
    try:
        row = conn.execute(
            """
            SELECT COUNT(*) AS c
            FROM chat_messages m
            JOIN chat_conversations c ON c.id = m.conversation_id
            WHERE c.user_id = %s AND m.role = 'user'
            """,
            (user_id,),
        ).fetchone()
    finally:
        conn.close()
    return int(row["c"]) if row else 0


def get_users_chat_stats() -> list[dict]:
    ensure_access_schema()
    conn = get_db()
    try:
        rows = conn.execute(
            """
            SELECT u.id, u.fullname, u.username, u.chat_blocked, u.access_blocked,
                   COUNT(m.id) AS message_count
            FROM users u
            LEFT JOIN chat_conversations c ON c.user_id = u.id
            LEFT JOIN chat_messages m ON m.conversation_id = c.id AND m.role = 'user'
            GROUP BY u.id, u.fullname, u.username, u.chat_blocked, u.access_blocked
            ORDER BY message_count DESC, u.fullname ASC
            """
        ).fetchall()
    except Exception:
        logger.exception("get_users_chat_stats failed")
        raise
    finally:
        conn.close()
    return [
        {
            "user_id": r["id"],
            "fullname": r["fullname"],
            "username": r["username"],
            "message_count": int(r["message_count"] or 0),
            "chat_blocked": _blocked_flag(r["chat_blocked"]),
            "access_blocked": _blocked_flag(r["access_blocked"]),
        }
        for r in rows
    ]


def format_chat_stats_message() -> str:
    stats = get_users_chat_stats()
    lines = ["📊 آمار پیام‌های چت بات", ""]
    total = 0
    for s in stats:
        total += s["message_count"]
        usage = get_user_chat_usage(int(s["user_id"]))
        flags = []
        if s["access_blocked"]:
            flags.append("🚫اپ")
        elif s["chat_blocked"]:
            flags.append("🚫چت")
        flag = " " + " ".join(flags) if flags else ""
        lines.append(
            f"• ID{s['user_id']} {s['fullname']} (@{s['username']}): {s['message_count']} پیام{flag}\n"
            f"  ۳ساعت: {usage['window_count']}/{usage['window_max']} | "
            f"امروز: {usage['daily_count']}/{usage['daily_max']}"
        )
    lines.append("")
    lines.append(f"جمع کل: {total} پیام")
    lines.append(f"چت سراسری: {'فعال' if get_global_chat_enabled() else 'غیرفعال'}")
    lines.append("")
    lines.append("برای قطع یک نفر: /block ID یا /block نام‌کاربری")
    return "\n".join(lines)
