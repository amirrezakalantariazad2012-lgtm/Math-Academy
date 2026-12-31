"""راند ۲۱ — هستهٔ امن پنل ادمین.

* ستون role + گاوصندوق رمز عبور (رمزنگاری دوطرفهٔ Fernet — کلید بیرون از دیتابیس)
* لاگ فعالیت کاربران + ردیابی حضور (مدت زمان آنلاین بودن)
* ردِ حسابرسی (audit) برای تک‌تک اقدامات ادمین

نکات امنیتی:
- گاوصندوق رمز (نمایش رمز دانش‌آموز به ادمین) به‌صورت پیش‌فرض خاموش است:
  ذخیرهٔ برگشت‌پذیر رمز یعنی لو رفتن هم‌زمان دیتابیس و کلید، یا هک شدن
  حساب ادمین، رمز همهٔ دانش‌آموزان را لو می‌دهد (و بچه‌ها همان رمز را
  جای دیگر هم استفاده می‌کنند). برای فعال‌سازی آگاهانه:
  PASSWORD_VAULT_ENABLED=1 (و ترجیحاً PASSWORD_VAULT_KEY از محیط، نه فایل).
- کلید Fernet در data/secret.key نگهداری می‌شود (خارج از دیتابیس، gitignore شده)
  یا از متغیر محیطی PASSWORD_VAULT_KEY خوانده می‌شود.
- گشایش رمز فقط برای پنل ادمین و با ثبت رد در audit است.
- هیچ کوئری‌ای رشته‌سازی مستقیم ندارد؛ همه با پارامتر (%s).
"""
from __future__ import annotations

import logging
import os
import time
from datetime import datetime, timedelta, timezone

from backend.database import get_db

logger = logging.getLogger(__name__)

# ─── ستون‌ها و جدول‌ها ────────────────────────────────────────────────────
_schema_done = False


def ensure_admin_security_schema() -> None:
    """Migration یک‌بارِ هر پروسه: role، password_enc، created_at + جدول‌های لاگ."""
    global _schema_done
    if _schema_done:
        return
    from backend.database import _ensure_column_exists, get_serial_primary_key

    conn = get_db()
    try:
        _ensure_column_exists(conn, "users", "role", "TEXT DEFAULT 'user'")
        _ensure_column_exists(conn, "users", "password_enc", "TEXT")
        _ensure_column_exists(conn, "users", "created_at", "TEXT")
        # برای کاربران قدیمی که created_at ندارند، اولین ورودِ موفق به عنوان
        # مبدأ ثبت می‌شود (در login بک‌فیل می‌شود) — اینجا خالی می‌ماند.

        serial_pk = get_serial_primary_key(conn)
        conn.execute(f"""
        CREATE TABLE IF NOT EXISTS activity_log(
            id {serial_pk},
            user_id INTEGER,
            action TEXT NOT NULL,
            detail TEXT DEFAULT '',
            path TEXT DEFAULT '',
            ip TEXT DEFAULT '',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
        """)
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_activity_user ON activity_log(user_id, created_at)"
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_log(created_at)"
        )

        conn.execute("""
        CREATE TABLE IF NOT EXISTS presence_log(
            user_id INTEGER NOT NULL,
            day TEXT NOT NULL,
            seconds INTEGER DEFAULT 0,
            PRIMARY KEY (user_id, day),
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
        """)
        conn.commit()
        _schema_done = True
    except Exception:
        logger.exception("ensure_admin_security_schema failed")
    finally:
        conn.close()


# ─── گاوصندوق رمز عبور (Fernet — قابل بازگشایی فقط با کلید سرور) ─────────
_vault_path = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "secret.key"
)
_fernet_inst = None
_fernet_tried = False


def vault_enabled() -> bool:
    """Reversible password storage is opt-in (see module docstring)."""
    return os.getenv("PASSWORD_VAULT_ENABLED", "").strip().lower() in ("1", "true", "yes")


def _fernet():
    global _fernet_inst, _fernet_tried
    if not vault_enabled():
        return None
    if _fernet_inst is not None:
        return _fernet_inst
    if _fernet_tried:
        return None
    _fernet_tried = True
    try:
        from cryptography.fernet import Fernet

        env_key = (os.getenv("PASSWORD_VAULT_KEY") or "").strip()
        if env_key:
            _fernet_inst = Fernet(env_key.encode("ascii"))
            return _fernet_inst
        os.makedirs(os.path.dirname(_vault_path), exist_ok=True)
        if os.path.exists(_vault_path):
            with open(_vault_path, "rb") as f:
                key = f.read().strip()
        else:
            key = Fernet.generate_key()
            fd = os.open(_vault_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "wb") as f:
                f.write(key)
        _fernet_inst = Fernet(key)
    except Exception:
        logger.exception("password vault init failed — رمزها بدون رمزنگاریِ دوم ذخیره نمی‌شوند")
        _fernet_inst = None
    return _fernet_inst


def seal_password(plain: str) -> str | None:
    """رمزنگاری رمز عبور با Fernet (برای نمایش به ادمین در پنل)."""
    f = _fernet()
    if not f or not plain:
        return None
    try:
        return f.encrypt(plain.encode("utf-8")).decode("ascii")
    except Exception:
        logger.exception("seal_password failed")
        return None


def open_password(token: str | None) -> str | None:
    """بازگشایی رمز — فقط برای پنل ادمین (هر فراخوانی باید audit شود)."""
    f = _fernet()
    if not f or not token:
        return None
    try:
        return f.decrypt(token.encode("ascii")).decode("utf-8")
    except Exception:
        return None


def store_password_enc(user_id: int, plain: str) -> None:
    """ذخیرهٔ نسخهٔ رمزنگاری‌شدهٔ رمز (best-effort؛ هرگز جریان اصلی را نمی‌شکند)."""
    sealed = seal_password(plain)
    if not sealed:
        return
    try:
        conn = get_db()
        try:
            conn.execute(
                "UPDATE users SET password_enc = %s WHERE id = %s",
                (sealed, int(user_id)),
            )
            conn.commit()
        finally:
            conn.close()
    except Exception:
        logger.exception("store_password_enc failed for user %s", user_id)


# ─── لاگ فعالیت ──────────────────────────────────────────────────────────
def log_activity(
    user_id: int | None,
    action: str,
    detail: str = "",
    path: str = "",
    ip: str = "",
) -> None:
    """ثبت یک رد فعالیت — best-effort، هرگز جریان درخواست را نمی‌شکند."""
    try:
        ensure_admin_security_schema()
        conn = get_db()
        try:
            conn.execute(
                "INSERT INTO activity_log(user_id, action, detail, path, ip) "
                "VALUES (%s, %s, %s, %s, %s)",
                (
                    int(user_id) if user_id else None,
                    (action or "api")[:60],
                    (detail or "")[:300],
                    (path or "")[:160],
                    (ip or "")[:60],
                ),
            )
            conn.commit()
        finally:
            conn.close()
    except Exception:
        logger.debug("log_activity failed (non-fatal)", exc_info=True)


def log_admin_action(
    admin_user_id: int,
    action: str,
    target: str = "",
    detail: str = "",
    ip: str = "",
) -> None:
    """ردِ حسابرسی ادمین — با پیشوند audit در همان activity_log (فیلترپذیر)."""
    log_activity(
        admin_user_id,
        f"audit:{action}",
        detail=detail,
        path=f"target={target}" if target else "",
        ip=ip or "",
    )


# ─── حضور و مدت زمان آنلاین ──────────────────────────────────────────────
_PRESENCE_FLUSH_SEC = 45      # حداکثر یک نوشتنِ حضور در ۴۵ ثانیه برای هر کاربر
_PRESENCE_WINDOW_SEC = 240    # گپ‌های بزرگ‌تر = کاربر غایب بوده و شمرده نمی‌شود
_online_flush: dict[int, float] = {}


def _tehran_now() -> datetime:
    """ایران از ۱۴۰۱ دی‌ساعت ندارد → همیشه UTC+3:30."""
    return datetime.now(timezone.utc).replace(tzinfo=None) + timedelta(hours=3, minutes=30)


def _parse_last_seen(raw) -> datetime | None:
    if not raw:
        return None
    text = str(raw).strip()
    for candidate in (text, text.replace("T", " ").split(".")[0]):
        try:
            dt = datetime.fromisoformat(candidate)
            return dt if dt.tzinfo is None else dt.replace(tzinfo=None)
        except ValueError:
            continue
    return None


def touch_presence(user_id: int) -> None:
    """انباشتِ ثانیه‌های آنلاین بر اساس فاصلهٔ دو درخواستِ پشت‌سرهم."""
    try:
        now_epoch = time.time()
        last_flush = _online_flush.get(int(user_id))
        if last_flush is not None and (now_epoch - last_flush) < _PRESENCE_FLUSH_SEC:
            return
        _online_flush[int(user_id)] = now_epoch

        ensure_admin_security_schema()
        conn = get_db()
        try:
            row = conn.execute(
                "SELECT last_seen_at FROM users WHERE id = %s", (int(user_id),)
            ).fetchone()
            prev = _parse_last_seen(row.get("last_seen_at") if row else None)
            now = datetime.now(timezone.utc).replace(tzinfo=None)
            delta = 0
            if prev is not None:
                gap = (now - prev).total_seconds()
                if 0 < gap <= _PRESENCE_WINDOW_SEC:
                    delta = int(gap)
            if prev is None or (now - prev).total_seconds() >= _PRESENCE_FLUSH_SEC:
                conn.execute(
                    "UPDATE users SET last_seen_at = %s WHERE id = %s",
                    (now.isoformat(sep=" ", timespec="seconds"), int(user_id)),
                )
            if delta >= 5:
                day = _tehran_now().strftime("%Y-%m-%d")
                if getattr(conn, "_is_sqlite", False):
                    conn.execute(
                        "INSERT INTO presence_log(user_id, day, seconds) VALUES (%s, %s, %s) "
                        "ON CONFLICT(user_id, day) DO UPDATE SET seconds = seconds + excluded.seconds",
                        (int(user_id), day, delta),
                    )
                else:
                    conn.execute(
                        "INSERT INTO presence_log(user_id, day, seconds) VALUES (%s, %s, %s) "
                        "ON CONFLICT (user_id, day) DO UPDATE SET seconds = presence_log.seconds + EXCLUDED.seconds",
                        (int(user_id), day, delta),
                    )
            conn.commit()
        finally:
            conn.close()
    except Exception:
        logger.debug("touch_presence failed (non-fatal)", exc_info=True)


# ─── محافظ ضدهرزِ لاگِ خودکار API ────────────────────────────────────────
_api_log_recent: dict[tuple[int, str], float] = {}
_API_DEDUP_SEC = 20
_API_LOG_MAX = 4000


def should_log_api_call(user_id: int, path: str) -> bool:
    """هر (کاربر، مسیر) حداکثر هر ۲۰ ثانیه یک‌بار لاگ می‌شود."""
    global _api_log_recent
    key = (int(user_id), path)
    now = time.time()
    last = _api_log_recent.get(key)
    if last is not None and (now - last) < _API_DEDUP_SEC:
        return False
    if len(_api_log_recent) > _API_LOG_MAX:
        cutoff = now - _API_DEDUP_SEC * 3
        _api_log_recent = {k: v for k, v in _api_log_recent.items() if v > cutoff}
    _api_log_recent[key] = now
    return True


def is_recently_online(last_seen_raw) -> bool:
    """آنلاینِ همین لحظه = دیده‌شدن در ۳ دقیقهٔ اخیر."""
    prev = _parse_last_seen(last_seen_raw)
    if prev is None:
        return False
    return (datetime.now(timezone.utc).replace(tzinfo=None) - prev).total_seconds() <= 180
