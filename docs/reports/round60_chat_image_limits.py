"""Daily image generation limits — per device (shared across users on same device)."""
from __future__ import annotations

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from backend.database import get_db, get_serial_primary_key, get_table_columns

IMAGE_DAILY_MAX = 5
# راند ۶۰: تصویرساز هم از Google AI Studio می‌رود (OpenRouter حذف شد) —
# شناسهٔ رسمی مدل تصویر گوگل (Nano Banana) بدون پیشوند openrouter.
IMAGE_MODEL_ID = "gemini-2.5-flash-image"
LOCAL_TZ = ZoneInfo("Asia/Tehran")


def _day_start_utc() -> datetime:
    local_now = datetime.now(LOCAL_TZ)
    local_midnight = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    return local_midnight.astimezone(timezone.utc)


def _parse_ts(value: str) -> datetime | None:
    if not value:
        return None
    raw = str(value).strip()
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None


def _is_admin_user(user_id: int) -> bool:
    if not user_id or user_id <= 0:
        return False
    conn = get_db()
    row = conn.execute("SELECT username FROM users WHERE id = %s", (user_id,)).fetchone()
    conn.close()
    return bool(row and str(row["username"]).lower() == "admin")


def count_device_images_today(device_id: str) -> int:
    fp = (device_id or "").strip()
    if not fp:
        return 0
    since = _day_start_utc().isoformat()
    conn = get_db()
    row = conn.execute(
        """
        SELECT COUNT(*) AS c FROM chat_image_log
        WHERE device_id = %s AND created_at >= %s
        """,
        (fp, since),
    ).fetchone()
    conn.close()
    return int(row["c"] or 0) if row else 0


def get_image_usage(user_id: int, device_id: str | None = None) -> dict:
    if _is_admin_user(user_id):
        return {
            "image_daily_max": None,
            "image_daily_count": 0,
            "image_daily_remaining": None,
            "image_model": IMAGE_MODEL_ID,
            "bonus_image": 0,
            "unlimited": True,
        }
    fp = (device_id or "").strip()
    count = count_device_images_today(fp) if fp else 0
    from backend.chat_limit_credits import get_user_limit_bonus

    bonus = get_user_limit_bonus(user_id) if user_id and user_id > 0 else {"image": 0}
    daily_max = IMAGE_DAILY_MAX + bonus["image"]
    return {
        "image_daily_max": daily_max,
        "image_daily_count": count,
        "image_daily_remaining": max(0, daily_max - count),
        "image_model": IMAGE_MODEL_ID,
        "bonus_image": bonus["image"],
        "unlimited": False,
        "device_scoped": True,
    }


def check_image_rate_limit(user_id: int, device_id: str | None = None) -> tuple[bool, str | None]:
    if _is_admin_user(user_id):
        return True, None
    fp = (device_id or "").strip()
    if not fp:
        return False, "شناسه دستگاه برای ساخت تصویر یافت نشد."
    usage = get_image_usage(user_id, fp)
    daily_max = usage["image_daily_max"]
    if usage["image_daily_count"] >= daily_max:
        return (
            False,
            f"سقف روزانهٔ ساخت تصویر ({daily_max} تصویر) تمام شده است. فردا دوباره تلاش کنید یا از مدیر بخواهید اعتبار اضافه کند.",
        )
    return True, None


def log_image_generation(device_id: str, user_id: int | None = None) -> None:
    fp = (device_id or "").strip()
    if not fp:
        return
    ts = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    conn = get_db()
    conn.execute(
        """
        INSERT INTO chat_image_log(device_id, user_id, model, created_at)
        VALUES (%s, %s, %s, %s)
        """,
        (fp, user_id, IMAGE_MODEL_ID, ts),
    )
    conn.commit()
    conn.close()


def ensure_chat_image_schema() -> None:
    conn = get_db()
    serial_pk = get_serial_primary_key(conn)
    conn.execute(f"""
    CREATE TABLE IF NOT EXISTS chat_image_log(
        id {serial_pk},
        device_id TEXT NOT NULL,
        user_id INTEGER,
        model TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
    """)
    conn.execute("""
    CREATE INDEX IF NOT EXISTS idx_chat_image_log_device_day
    ON chat_image_log(device_id, created_at)
    """)
    conv_cols = get_table_columns(conn, "chat_conversations")
    if "pending_image_context" not in conv_cols:
        conn.execute("ALTER TABLE chat_conversations ADD COLUMN pending_image_context TEXT")
    
    from backend.runtime_mode import is_server_runtime
    if is_server_runtime():
        msg_cols = [r["column_name"] for r in conn.execute(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema='public' AND table_name=%s",
            ("chat_messages",)
        ).fetchall()]
    else:
        msg_cols = get_table_columns(conn, "chat_messages")
    
    if "attachment" not in msg_cols:
        conn.execute("ALTER TABLE chat_messages ADD COLUMN attachment TEXT")
    if "meta_json" not in msg_cols:
        conn.execute("ALTER TABLE chat_messages ADD COLUMN meta_json TEXT")
    conn.commit()
    conn.close()
