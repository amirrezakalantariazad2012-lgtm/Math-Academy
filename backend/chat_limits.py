"""Chat message rate limits.

Limit scope (per user request):
- Follows the ACCOUNT across every device it logs in from.
- Is also shared per-DEVICE: a different account created/used on the same
  device inherits the same running counter.

So a message counts toward the limit when it belongs to the same account
(``conversations.user_id``) OR was sent from the same physical device
(``chat_messages.device_id``). Admin is unlimited.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from backend.database import get_db

WINDOW_HOURS = 3
WINDOW_MAX = 30
DAILY_MAX = 100
LOCAL_TZ = ZoneInfo("Asia/Tehran")


def _is_admin_user(user_id: int) -> bool:
    if not user_id or user_id <= 0:
        return False
    conn = get_db()
    row = conn.execute("SELECT username FROM users WHERE id = %s", (user_id,)).fetchone()
    conn.close()
    return bool(row and str(row["username"]).lower() == "admin")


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


def _empty_usage() -> dict:
    return {
        "window_hours": WINDOW_HOURS,
        "window_count": 0,
        "window_max": WINDOW_MAX,
        "window_remaining": WINDOW_MAX,
        "daily_count": 0,
        "daily_max": DAILY_MAX,
        "daily_remaining": DAILY_MAX,
        "bonus_window": 0,
        "bonus_daily": 0,
        "account_scoped": True,
        "unlimited": False,
    }


def _admin_unlimited_usage() -> dict:
    return {
        "window_hours": WINDOW_HOURS,
        "window_count": 0,
        "window_max": None,
        "window_remaining": None,
        "daily_count": 0,
        "daily_max": None,
        "daily_remaining": None,
        "account_scoped": True,
        "unlimited": True,
    }


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _day_start_utc() -> datetime:
    """Start of calendar day in Iran, as UTC for comparison."""
    local_now = datetime.now(LOCAL_TZ)
    local_midnight = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    return local_midnight.astimezone(timezone.utc)


def resolve_effective_device_id(user_id: int, device_id: str | None = None) -> str:
    """Device fingerprint used to tag messages and share limits per device."""
    del user_id
    fp = (device_id or "").strip()
    return fp[:128] if fp else ""


def _count_messages_since(user_id: int, device_id: str, since: datetime) -> int:
    """Count user messages tied to this account OR this device since `since`."""
    conditions: list[str] = []
    params: list[object] = []
    if user_id and user_id > 0:
        conditions.append("c.user_id = %s")
        params.append(user_id)
    fp = (device_id or "").strip()
    if fp:
        conditions.append("m.device_id = %s")
        params.append(fp)
    if not conditions:
        return 0

    where = " OR ".join(conditions)
    conn = get_db()
    rows = conn.execute(
        f"""
        SELECT m.created_at
        FROM chat_messages m
        JOIN chat_conversations c ON c.id = m.conversation_id
        WHERE m.role = 'user' AND ({where})
        """,
        params,
    ).fetchall()
    conn.close()

    count = 0
    for row in rows:
        ts = _parse_ts(row["created_at"])
        if ts and ts >= since:
            count += 1
    return count


def get_chat_usage(user_id: int, device_id: str | None = None) -> dict:
    fp = (device_id or "").strip()
    if (not user_id or user_id <= 0) and not fp:
        return _empty_usage()

    from backend.chat_limit_credits import get_user_limit_bonus

    bonus = get_user_limit_bonus(user_id) if user_id and user_id > 0 else {"window": 0, "daily": 0}
    window_max = WINDOW_MAX + bonus["window"]
    daily_max = DAILY_MAX + bonus["daily"]

    now = _now_utc()
    window_count = _count_messages_since(user_id, fp, now - timedelta(hours=WINDOW_HOURS))
    daily_count = _count_messages_since(user_id, fp, _day_start_utc())
    return {
        "window_hours": WINDOW_HOURS,
        "window_count": window_count,
        "window_max": window_max,
        "window_remaining": max(0, window_max - window_count),
        "daily_count": daily_count,
        "daily_max": daily_max,
        "daily_remaining": max(0, daily_max - daily_count),
        "bonus_window": bonus["window"],
        "bonus_daily": bonus["daily"],
        "account_scoped": True,
        "device_id": fp,
        "unlimited": False,
    }


def get_chat_usage_for_user(user_id: int, device_id: str | None = None) -> dict:
    if user_id and _is_admin_user(user_id):
        return _admin_unlimited_usage()
    return get_chat_usage(user_id, device_id)


def get_user_chat_usage(user_id: int) -> dict:
    """Usage for the in-app admin panel — follows the account (plus its last device)."""
    if _is_admin_user(user_id):
        return _admin_unlimited_usage()
    from backend.user_device import device_id_for_user

    device_id = device_id_for_user(user_id)
    return get_chat_usage(user_id, device_id)


def check_chat_rate_limit(user_id: int, device_id: str | None = None) -> tuple[bool, str | None, str | None]:
    """Return (allowed, user_message, limit_kind). limit_kind: window|daily."""
    if _is_admin_user(user_id):
        return True, None, None

    fp = resolve_effective_device_id(user_id, device_id)
    if (not user_id or user_id <= 0) and not fp:
        return True, None, None

    usage = get_chat_usage(user_id, fp)
    daily_max = usage["daily_max"]
    window_max = usage["window_max"]
    if usage["daily_count"] >= daily_max:
        return (
            False,
            f"سقف روزانهٔ این حساب ({daily_max} پیام) تمام شده است. فردا دوباره تلاش کنید یا از مدیر بخواهید اعتبار اضافه کند.",
            "daily",
        )
    if usage["window_count"] >= window_max:
        return (
            False,
            f"در {WINDOW_HOURS} ساعت گذشته بیش از {window_max} پیام فرستاده‌اید. کمی بعد دوباره تلاش کنید یا از مدیر بخواهید اعتبار اضافه کند.",
            "window",
        )
    return True, None, None
