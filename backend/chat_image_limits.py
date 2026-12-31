"""سهمیهٔ روزانهٔ ساخت تصویر چت — روزی ۵ تصویر برای هر دستگاه (راند ۵).

بازگردانی ``chat_image_limits`` قدیمی با دو اصلاح:
  * روز تقویمی آسیا/تهران صریح در ستون ``day`` ذخیره می‌شود (نه مقایسهٔ
    رشته‌ای timestamp) تا رول‌اور نیمه‌شب تهران دقیق و تست‌پذیر باشد.
  * رزرو-اول: سطر سهمیه پیش از صدا زدن مدل درج می‌شود و اگر ساخت تصویر
    شکست خورد آزاد می‌شود؛ پس درخواست‌های هم‌زمان سقف را رد نمی‌کنند و
    شکست هم سهمیه نمی‌سوزاند.

شناسهٔ دستگاه همان ``getDeviceId()`` پایدار فرانت (localStorage) است که
بقیهٔ چت هم استفاده می‌کند. اگر دستگاهی شناسه نفرستد، سهمیه روی حساب
کاربر بسته می‌شود (``user-<id>``) تا راه دور زدن سقف نباشد. ادمین
نامحدود است ولی ساخت‌هایش ثبت می‌شود. اعتبار اضافهٔ ادمین
(``chat_bonus_image``) روی سقف پایه اضافه می‌شود.
"""
from __future__ import annotations

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from backend.database import get_db, get_insert_id, get_serial_primary_key, get_table_columns
from backend.gemini_api import IMAGE_MODEL

IMAGE_DAILY_MAX = 5
IMAGE_MODEL_ID = IMAGE_MODEL
LOCAL_TZ = ZoneInfo("Asia/Tehran")

MSG_QUOTA_FA = (
    "سقف امروز ساخت تصویر برای این دستگاه تمام شده است "
    "(روزی ۵ تصویر). فردا دوباره می‌توانم شکل بکشم. 🦜"
)

_SCHEMA_READY = False


def tehran_day(now: datetime | None = None) -> str:
    """تاریخ تقویمی امروز به وقت تهران (YYYY-MM-DD)."""
    moment = now or datetime.now(timezone.utc)
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.astimezone(LOCAL_TZ).strftime("%Y-%m-%d")


def ensure_chat_image_schema() -> None:
    """مهاجرت افزایشی جدول سهمیه (SQLite و PostgreSQL) — idempotent."""
    global _SCHEMA_READY
    if _SCHEMA_READY:
        return
    conn = get_db()
    try:
        serial_pk = get_serial_primary_key(conn)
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
        cols = get_table_columns(conn, "chat_image_log")
        for col, ddl in (("day", "TEXT"), ("user_id", "INTEGER"),
                         ("model", "TEXT"), ("created_at", "TEXT")):
            if col not in cols:
                conn.execute(f"ALTER TABLE chat_image_log ADD COLUMN {col} {ddl}")
        conn.execute("""
        CREATE INDEX IF NOT EXISTS idx_chat_image_log_device_day
        ON chat_image_log(device_id, day)
        """)
        # ستون کانتکست معلق تصویر که chat_service می‌خواند (روی دیتابیس
        # تازه وجود نداشت و ارسال پیام را می‌شکست)
        conv_cols = get_table_columns(conn, "chat_conversations")
        if conv_cols and "pending_image_context" not in conv_cols:
            conn.execute(
                "ALTER TABLE chat_conversations ADD COLUMN pending_image_context TEXT")
        conn.commit()
        _SCHEMA_READY = True
    finally:
        conn.close()


def effective_device_id(user_id: int, device_id: str | None = None) -> str:
    fp = (device_id or "").strip()[:128]
    if fp:
        return fp
    return f"user-{int(user_id)}" if user_id and int(user_id) > 0 else ""


def _is_admin_user(user_id: int) -> bool:
    if not user_id or user_id <= 0:
        return False
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT username FROM users WHERE id = %s", (user_id,)).fetchone()
    finally:
        conn.close()
    return bool(row and str(row["username"]).lower() == "admin")


def _daily_max(user_id: int) -> int:
    bonus = 0
    if user_id and user_id > 0:
        from backend.chat_limit_credits import get_user_limit_bonus
        bonus = int(get_user_limit_bonus(user_id).get("image") or 0)
    return IMAGE_DAILY_MAX + bonus


def count_device_images_today(device_id: str, *, now: datetime | None = None) -> int:
    fp = (device_id or "").strip()
    if not fp:
        return 0
    ensure_chat_image_schema()
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT COUNT(*) AS c FROM chat_image_log WHERE device_id = %s AND day = %s",
            (fp, tehran_day(now)),
        ).fetchone()
    finally:
        conn.close()
    return int(row["c"] or 0) if row else 0


def get_image_usage(user_id: int, device_id: str | None = None,
                    *, now: datetime | None = None) -> dict:
    fp = effective_device_id(user_id, device_id)
    if _is_admin_user(user_id):
        return {"enabled": True, "image_daily_max": None,
                "image_daily_count": count_device_images_today(fp, now=now),
                "image_daily_remaining": None, "image_model": IMAGE_MODEL_ID,
                "unlimited": True, "device_scoped": True}
    daily_max = _daily_max(user_id)
    count = count_device_images_today(fp, now=now)
    return {"enabled": True, "image_daily_max": daily_max,
            "image_daily_count": count,
            "image_daily_remaining": max(0, daily_max - count),
            "image_model": IMAGE_MODEL_ID, "unlimited": False,
            "device_scoped": True}


def try_reserve_image_slot(user_id: int, device_id: str | None = None,
                           *, now: datetime | None = None) -> tuple[bool, str | None, int | None]:
    """(مجاز؟، پیام فارسی، شناسهٔ رزرو). رزرو موفق = یک سهمیه مصرف‌شده."""
    fp = effective_device_id(user_id, device_id)
    if not fp:
        return False, "برای ساخت تصویر اول وارد حساب شو. 🦜", None
    ensure_chat_image_schema()
    day = tehran_day(now)
    ts = (now or datetime.now(timezone.utc)).astimezone(timezone.utc).replace(
        microsecond=0).isoformat()
    conn = get_db()
    try:
        if not _is_admin_user(user_id):
            row = conn.execute(
                "SELECT COUNT(*) AS c FROM chat_image_log "
                "WHERE device_id = %s AND day = %s", (fp, day)).fetchone()
            if int(row["c"] or 0) >= _daily_max(user_id):
                return False, MSG_QUOTA_FA, None
        is_sqlite = getattr(conn, "_is_sqlite", False)
        sql = ("INSERT INTO chat_image_log(device_id, user_id, model, day, created_at) "
               "VALUES (%s, %s, %s, %s, %s)")
        if not is_sqlite:
            sql += " RETURNING id"
        cursor = conn.execute(sql, (fp, user_id or None, IMAGE_MODEL_ID, day, ts))
        reservation_id = get_insert_id(cursor, conn)
        conn.commit()
        return True, None, reservation_id
    finally:
        conn.close()


def release_image_slot(reservation_id: int | None) -> None:
    """آزاد کردن رزرو وقتی ساخت تصویر شکست خورد (سهمیه نمی‌سوزد)."""
    if not reservation_id:
        return
    conn = get_db()
    try:
        conn.execute("DELETE FROM chat_image_log WHERE id = %s", (reservation_id,))
        conn.commit()
    finally:
        conn.close()


def check_image_rate_limit(user_id: int, device_id: str | None = None,
                           *, now: datetime | None = None) -> tuple[bool, str | None]:
    """بررسی بدون مصرف سهمیه (برای نمایش/پیش‌نمایش وضعیت)."""
    usage = get_image_usage(user_id, device_id, now=now)
    if usage["unlimited"]:
        return True, None
    if usage["image_daily_count"] >= usage["image_daily_max"]:
        return False, MSG_QUOTA_FA
    return True, None
