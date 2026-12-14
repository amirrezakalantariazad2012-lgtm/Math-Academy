"""Admin-granted extra chat / image limits (persisted on users row)."""
from __future__ import annotations

from datetime import datetime, timezone

from backend.chat_access import find_user_for_block
from backend.database import get_admin_username, get_db, get_table_columns


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def ensure_limit_credits_schema() -> None:
    conn = get_db()
    cols = set(get_table_columns(conn, "users"))
    if "chat_bonus_window" not in cols:
        conn.execute(
            "ALTER TABLE users ADD COLUMN chat_bonus_window INTEGER NOT NULL DEFAULT 0"
        )
    if "chat_bonus_daily" not in cols:
        conn.execute(
            "ALTER TABLE users ADD COLUMN chat_bonus_daily INTEGER NOT NULL DEFAULT 0"
        )
    if "chat_bonus_image" not in cols:
        conn.execute(
            "ALTER TABLE users ADD COLUMN chat_bonus_image INTEGER NOT NULL DEFAULT 0"
        )
    if "chat_bonus_updated_at" not in cols:
        conn.execute("ALTER TABLE users ADD COLUMN chat_bonus_updated_at TEXT")
    conn.commit()
    conn.close()


def get_user_limit_bonus(user_id: int) -> dict:
    if not user_id or user_id <= 0:
        return {"window": 0, "daily": 0, "image": 0}
    ensure_limit_credits_schema()
    conn = get_db()
    row = conn.execute(
        """
        SELECT chat_bonus_window, chat_bonus_daily, chat_bonus_image
        FROM users WHERE id = %s
        """,
        (user_id,),
    ).fetchone()
    conn.close()
    if not row:
        return {"window": 0, "daily": 0, "image": 0}
    return {
        "window": max(0, int(row["chat_bonus_window"] or 0)),
        "daily": max(0, int(row["chat_bonus_daily"] or 0)),
        "image": max(0, int(row["chat_bonus_image"] or 0)),
    }


def add_user_limit_bonus(
    identifier: str,
    *,
    window: int = 0,
    daily: int = 0,
    image: int = 0,
) -> tuple[bool, str, dict | None]:
    """Add extra message/image quota for a user (admin action)."""
    window = max(0, int(window or 0))
    daily = max(0, int(daily or 0))
    image = max(0, int(image or 0))
    if window == 0 and daily == 0 and image == 0:
        return False, "حداقل یک مقدار بزرگ‌تر از صفر وارد کنید.", None

    user = find_user_for_block(identifier)
    if not user:
        return False, f"کاربر «{identifier}» یافت نشد.", None
    if str(user["username"]).lower() == get_admin_username().lower():
        return False, "ادمین از قبل نامحدود است.", None

    ensure_limit_credits_schema()
    conn = get_db()
    conn.execute(
        """
        UPDATE users SET
            chat_bonus_window = COALESCE(chat_bonus_window, 0) + %s,
            chat_bonus_daily = COALESCE(chat_bonus_daily, 0) + %s,
            chat_bonus_image = COALESCE(chat_bonus_image, 0) + %s,
            chat_bonus_updated_at = %s
        WHERE id = %s
        """,
        (window, daily, image, _now_iso(), user["id"]),
    )
    conn.commit()
    row = conn.execute(
        """
        SELECT chat_bonus_window, chat_bonus_daily, chat_bonus_image
        FROM users WHERE id = %s
        """,
        (user["id"],),
    ).fetchone()
    conn.close()

    bonus = {
        "window": int(row["chat_bonus_window"] or 0),
        "daily": int(row["chat_bonus_daily"] or 0),
        "image": int(row["chat_bonus_image"] or 0),
    }
    parts = []
    if window:
        parts.append(f"+{window} سه‌ساعته")
    if daily:
        parts.append(f"+{daily} روزانه")
    if image:
        parts.append(f"+{image} تصویر")
    msg = (
        f"اعتبار اضافه شد برای {user['fullname']} (@{user['username']})\n"
        f"{' · '.join(parts)}\n"
        f"جمع bonus — ۳س: {bonus['window']} | روز: {bonus['daily']} | تصویر: {bonus['image']}"
    )
    return True, msg, {**user, "bonus": bonus}


def format_user_limit_status(user_id: int, usage: dict, image_usage: dict | None = None) -> str:
    bonus = get_user_limit_bonus(user_id)
    lines = []
    if usage.get("unlimited"):
        return "اعتبار چت: نامحدود ∞"
    lines.append(
        f"۳س: {usage.get('window_count', 0)}/{usage.get('window_max')} "
        f"(باقی {usage.get('window_remaining')})"
    )
    lines.append(
        f"روز: {usage.get('daily_count', 0)}/{usage.get('daily_max')} "
        f"(باقی {usage.get('daily_remaining')})"
    )
    if bonus["window"] or bonus["daily"] or bonus["image"]:
        lines.append(
            f"bonus — ۳س:+{bonus['window']} روز:+{bonus['daily']} "
            f"تصویر:+{bonus['image']}"
        )
    if image_usage and not image_usage.get("unlimited"):
        lines.append(
            f"تصویر: {image_usage.get('image_daily_count', 0)}/"
            f"{image_usage.get('image_daily_max')} "
            f"(باقی {image_usage.get('image_daily_remaining')})"
        )
    return "\n".join(lines)
