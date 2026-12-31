"""AI provider settings — admin-managed API keys & models.

راند ۶۰ (سفارش صاحب پروژه): فقط Google AI Studio (Gemini).
  • چند کلید گوگل پشتیبانی می‌شود (چرخش خودکار هنگام خطای هر کلید).
  • providerهای قبلی (gapgpt/runinfra/openrouter) حذف شدند.

تغییرات در جدول app_settings ذخیره می‌شوند و بلافاصله برای همهٔ کاربران اعمال می‌شوند.

امنیت کلیدها (راند امنیتی):
  • کلیدها با Fernet در دیتابیس رمزنگاری می‌شوند (پیشوند enc:v1:)؛ کلیدِ رمز
    در data/ai_keys.key (0600) نگهداری می‌شود. مقادیر قدیمیِ plaintext در اولین
    خواندن به‌صورت شفاف مهاجرت می‌شوند.
"""
from __future__ import annotations

import json
import logging
import os
import time
import urllib.request
from datetime import datetime, timezone

from backend.database import get_db, get_upsert_query

logger = logging.getLogger("chat.ai_settings")

KEY_ADMIN_API_KEY = "ai_api_key"
KEY_ADMIN_KEY_UPDATED_AT = "ai_api_key_updated_at"
KEY_ACTIVE_PROVIDER = "ai_active_provider"

# راند امنیتی: کلیدِ پیش‌فرضِ هاردکد حذف شد — فقط از محیط خوانده می‌شود.
EMBEDDED_DEFAULT_KEY = (os.environ.get("RUNINFRA_DEFAULT_KEY") or "").strip()

# راند ۵۹: پروژه گوگل‌تنهاست (تصمیم صاحب پروژه) — گوگل، پیش‌فرضِ فعال
DEFAULT_PROVIDER = "google_ai_studio"

PROVIDERS: dict[str, dict] = {
    "google_ai_studio": {
        "id": "google_ai_studio",
        "label": "Google AI Studio (Gemini)",
        "api_base": "https://generativelanguage.googleapis.com/v1beta/openai",
        # راند ۵۹ — فقط مدل‌هایی که خودِ API گوگل در تست زنده تایید کرد (۲۰۲۶-۱۲-۱۳):
        # خانوادهٔ 2.5 برای کاربران جدید 404 «no longer available» می‌دهد؛ گوگل در
        # همان پیام جایگزین را معرفی کرد: fast → gemini-3.5-flash-lite،
        # smart → gemini-3.8-flash. هر دو معتبرند و فقط پشت دیوار location/billing اند.
        # سریع (چت)  = gemini-3.5-flash-lite → fallback: gemini-3.8-flash
        # باهوش (حل‌گر) = gemini-3.8-flash → fallback: gemini-3.5-flash-lite
        "default_model": "gemini-3.5-flash-lite",
        "smart_model": "gemini-3.8-flash",
        "models": [
            "gemini-3.5-flash-lite",
            "gemini-3.8-flash",
        ],
        "placeholder": "AIzaSy... / AQ...",
    },
    # راند ۶۰ (سفارش صاحب پروژه): فقط گوگل — GapGPT/RunInfra/OpenRouter حذف شدند.
    # کلیدهای قدیمیِ ذخیره‌شدهٔ آن providerها معتبر نماندند (RunInfra از سرویس خودش
    # «Invalid API key» می‌داد) و در UI فقط Google AI Studio نمایش داده می‌شود.
}

# راند ۵۸ — رلهٔ Gemini: اگر GEMINI_API_BASE ست شده باشد (مثلاً Cloudflare
# Worker که مسیرهای googleapis را عیناً بازمی‌تاباند)، همهٔ فراخوانی‌های گوگل
# از آن می‌روند؛ کلید، مسیرها و قالب پاسخ دقیقاً مثل قبل می‌مانند.
_GEMINI_RELAY = (os.environ.get("GEMINI_API_BASE") or "").strip().rstrip("/")
if _GEMINI_RELAY:
    PROVIDERS["google_ai_studio"]["api_base"] = _GEMINI_RELAY + "/v1beta/openai"

# ─── رمزنگاری کلیدها در دیتابیس (Fernet) ────────────────────────────────
ENC_PREFIX = "enc:v1:"
_KEY_FILE = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "ai_keys.key"
)
_fernet_inst = None


def _get_fernet():
    """نمونهٔ Fernet — کلید از data/ai_keys.key (0600)؛ در نبودِ فایل ساخته می‌شود."""
    global _fernet_inst
    if _fernet_inst is not None:
        return _fernet_inst
    from cryptography.fernet import Fernet

    # کلید می‌تواند از محیط بیاید تا بیرون از مخزن/دیسک داده بماند.
    env_key = (os.environ.get("AI_KEYS_FERNET_KEY") or "").strip()
    if env_key:
        _fernet_inst = Fernet(env_key.encode("ascii"))
        return _fernet_inst
    path = _KEY_FILE
    key: bytes | None = None
    try:
        with open(path, "rb") as f:
            key = f.read().strip()
        Fernet(key)  # اعتبارسنجی
    except FileNotFoundError:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        key = Fernet.generate_key()
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            os.write(fd, key)
        finally:
            os.close(fd)
        logger.info("created new AI key file %s", path)
    except Exception:
        # فایل موجود ولی خوانا نیست: هرگز رویش ننویس — کلیدهای رمزنگاری‌شدهٔ
        # دیتابیس با کلید جدید برای همیشه از دست می‌روند. خطا را بلند اعلام
        # کن تا مدیر کلید درست را برگرداند یا کلیدهای AI را دوباره وارد کند.
        logger.error(
            "AI key file %s exists but is invalid; refusing to overwrite it. "
            "Restore the original key or re-enter AI keys in the admin panel.",
            path, exc_info=True,
        )
        raise
    _fernet_inst = Fernet(key)
    return _fernet_inst


def encrypt_key(raw: str) -> str:
    """رمزنگاری مقدار کلید برای ذخیره در دیتابیس — همیشه با پیشوند enc:v1:."""
    raw = (raw or "").strip()
    if not raw:
        return ""
    token = _get_fernet().encrypt(raw.encode("utf-8")).decode("ascii")
    return ENC_PREFIX + token


def decrypt_key(val: str) -> str:
    """بازگشایی مقدار ذخیره‌شده. مقادیر بدون پیشوند plaintext قدیمی‌اند و
    همانطور برمی‌گردند تا فراخواننده مهاجرتِ درجا انجام دهد."""
    val = (val or "").strip()
    if not val:
        return ""
    if not val.startswith(ENC_PREFIX):
        return val
    try:
        return _get_fernet().decrypt(val[len(ENC_PREFIX):].encode("ascii")).decode("utf-8")
    except Exception:
        logger.error("AI key decryption failed — returning empty", exc_info=True)
        return ""


def normalize_provider(provider: str | None) -> str:
    # راند ۶۰: پروژه گوگل‌تنهاست (سفارش صاحب پروژه) — هر ورودی غیر گوگل به
    # google_ai_studio فرو می‌ریزد؛ providerهای قدیمی (gapgpt/runinfra/openrouter)
    # دیگر در پنل و در زنجیرهٔ تلاش وجود ندارند.
    p = (provider or "").strip().lower()
    if p in ("google", "gemini", "google_ai_studio", "aistudio"):
        return "google_ai_studio"
    return DEFAULT_PROVIDER


def _get_setting(key: str, default: str = "") -> str:
    try:
        conn = get_db()
        try:
            row = conn.execute(
                "SELECT value FROM app_settings WHERE key = %s", (key,)
            ).fetchone()
        finally:
            conn.close()
        return (row["value"] if row else default) or default
    except Exception:
        logger.debug("app_settings read failed for key=%s", key, exc_info=True)
        return default


def _set_setting(key: str, value: str) -> None:
    conn = get_db()
    try:
        query = get_upsert_query(
            conn,
            "INSERT OR REPLACE INTO app_settings(key, value) VALUES (%s, %s)",
            "INSERT INTO app_settings(key, value) VALUES (%s, %s) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        conn.execute(query, (key, value))
        conn.commit()
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        raise
    finally:
        conn.close()


def _get_secret_setting(key: str, default: str = "") -> str:
    """خواندن مقدار رمز — مقادیر plaintext قدیمی درجا به enc:v1 مهاجرت می‌شوند."""
    raw = _get_setting(key, default)
    if not raw:
        return default or ""
    val = decrypt_key(raw)
    if val and not raw.startswith(ENC_PREFIX):
        try:
            _set_setting(key, encrypt_key(val))
            logger.info("migrated legacy plaintext setting %s to encrypted", key)
        except Exception:
            logger.warning("legacy migration failed for %s", key, exc_info=True)
    return val


def _set_secret_setting(key: str, value: str) -> None:
    """نوشتن مقدار رمز — همیشه رمزنگاری‌شده ذخیره می‌شود."""
    _set_setting(key, encrypt_key(value))


def _touch_updated_at() -> str:
    stamp = datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    _set_setting(KEY_ADMIN_KEY_UPDATED_AT, stamp)
    return stamp


def get_active_provider() -> str:
    raw = _get_setting(KEY_ACTIVE_PROVIDER, "")
    if raw:
        return normalize_provider(raw)
    return DEFAULT_PROVIDER


def set_active_provider(provider: str) -> str:
    norm = normalize_provider(provider)
    _set_setting(KEY_ACTIVE_PROVIDER, norm)
    _touch_updated_at()
    logger.info("Admin switched active AI provider to %s", norm)
    return norm


def get_provider_key(provider: str | None = None) -> str:
    p = normalize_provider(provider or get_active_provider())
    return _get_secret_setting(f"ai_provider_key_{p}", "").strip()


def set_provider_key(provider: str, key: str) -> None:
    p = normalize_provider(provider)
    clean = (key or "").strip()
    if not clean:
        raise ValueError("کلید API خالی است.")
    _set_secret_setting(f"ai_provider_key_{p}", clean)
    _touch_updated_at()
    logger.info("Admin updated AI API key for provider=%s", p)


def clear_provider_key(provider: str | None = None) -> None:
    p = normalize_provider(provider or get_active_provider())
    _set_secret_setting(f"ai_provider_key_{p}", "")
    _touch_updated_at()


# ─── راند ۶۰: چند کلید گوگل با چرخش خودکار ──────────────────────────────
# سفارش صاحب پروژه: چند کلید Google AI Studio ذخیره می‌شود؛ وقتی یکی
# خطا داد (سهمیه/۴۲۹/۴۰۳) درخواست خودکار با کلید بعدی تکرار می‌شود.
# ذخیره‌سازی: app_settings با کلیدهای ai_google_key_1..N (رمزشده، enc:v1)
KEY_GOOGLE_KEYS = "ai_google_keys_json"
MAX_GOOGLE_KEYS = 8


def get_google_keys() -> list[str]:
    """همهٔ کلیدهای گوگل به‌ترتیب ذخیره — کلید اصلی (فعلی) همیشه اول است.

    خروجی: لیست کلیدهای تمیز و غیرخالی؛ اگر لیست خالی بود، کلید اصلی
    ارائه‌دهنده (ai_provider_key_google_ai_studio) به‌عنوان تنها کلید برمی‌گردد
    تا سازگاری با داده‌های راند‌های قبل حفظ شود."""
    primary = _get_secret_setting("ai_provider_key_google_ai_studio", "").strip()
    extras: list[str] = []
    raw = _get_setting(KEY_GOOGLE_KEYS, "")
    if raw:
        try:
            data = json.loads(raw)
            if isinstance(data, list):
                # کلیدها رمزشده ذخیره می‌شوند (لیستِ enc:v1:…)
                for item in data:
                    val = decrypt_key(str(item)).strip()
                    if val and val != primary and val not in extras:
                        extras.append(val)
        except (json.JSONDecodeError, TypeError, ValueError):
            logger.warning("google keys list unreadable — ignoring", exc_info=True)
    keys = ([primary] if primary else []) + extras
    if not keys:
        env_key = (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "").strip()
        keys = [env_key] if env_key else []
    return keys


def add_google_key(key: str) -> list[str]:
    """افزودن یک کلید گوگل به لیست چرخش. تکراری‌ها نادیده گرفته می‌شوند."""
    clean = (key or "").strip()
    if not clean:
        raise ValueError("کلید API خالی است.")
    keys = get_google_keys()
    if clean not in keys:
        if not keys:
            # اولین کلید = کلید اصلی ارائه‌دهنده (در همهٔ مسیرهای قدیمی دیده می‌شود)
            set_provider_key("google_ai_studio", clean)
        elif len(keys) >= MAX_GOOGLE_KEYS:
            raise ValueError(f"حداکثر {MAX_GOOGLE_KEYS} کلید گوگل می‌توانید ذخیره کنید.")
        else:
            keys.append(clean)
            _save_google_keys(keys)
    _touch_updated_at()
    return keys


def remove_google_key(key: str) -> list[str]:
    """حذف یک کلید از لیست چرخش — با مقدار کامل یا ماسک (مثل «AQ.A…xyz»).

    آخرین کلید باقی‌مانده حذف نمی‌شود (پنل به‌جای آن از «پاک‌کردن کلید» استفاده می‌کند)."""
    keys = get_google_keys()
    target = (key or "").strip()
    if not target or len(keys) <= 1:
        return keys
    # تطبیق دقیق؛ اگر با ماسک آمد، با head…tail همان کلید پیدا شود
    remaining = [k for k in keys if k != target and mask_key(k) != target]
    if remaining == keys:
        return keys
    _save_google_keys(remaining)
    if keys[0] != remaining[0]:
        # کلید اول (اصلی) عوض شد — در همهٔ مسیرهای قدیمی به‌روز شود
        set_provider_key("google_ai_studio", remaining[0])
    _touch_updated_at()
    return remaining


def _save_google_keys(keys: list[str]) -> None:
    """ذخیرهٔ لیست کلیدها به‌صورت JSON رمزشده — هر آیتم enc:v1."""
    enc = [encrypt_key(k) for k in keys if k.strip()]
    _set_setting(KEY_GOOGLE_KEYS, json.dumps(enc, ensure_ascii=False))


def get_google_keys_masked() -> list[dict]:
    """برای پنل ادمین: لیست ماسک‌شدهٔ کلیدها + وضعیت هر کدام."""
    out = []
    for i, k in enumerate(get_google_keys()):
        out.append({
            "index": i,
            "masked_key": mask_key(k),
            "is_primary": i == 0,
        })
    return out


def get_provider_model(provider: str | None = None) -> str:
    p = normalize_provider(provider or get_active_provider())
    meta = PROVIDERS[p]
    saved = _get_setting(f"ai_provider_model_{p}", "").strip()
    return saved or meta["default_model"]


def set_provider_model(provider: str, model: str) -> str:
    p = normalize_provider(provider)
    clean = (model or "").strip() or PROVIDERS[p]["default_model"]
    _set_setting(f"ai_provider_model_{p}", clean)
    _touch_updated_at()
    return clean


def get_admin_api_key() -> str:
    """کلیدِ ذخیره‌شدهٔ ادمین برای ارائه‌دهندهٔ فعال — یا رشتهٔ خالی."""
    return get_provider_key(get_active_provider())


def get_admin_key_updated_at() -> str:
    return _get_setting(KEY_ADMIN_KEY_UPDATED_AT, "")


def set_admin_api_key(key: str) -> None:
    """ذخیرهٔ کلید جدید برای ارائه‌دهندهٔ فعال."""
    set_provider_key(get_active_provider(), key)


def clear_admin_api_key() -> None:
    """پاک کردن کلید سفارشی ارائه‌دهندهٔ فعال."""
    clear_provider_key(get_active_provider())


def mask_key(key: str) -> str:
    """نمایش ماسک‌شدهٔ کلید در پنل ادمین — rp_h5ra…7ak"""
    k = (key or "").strip()
    if not k:
        return ""
    if len(k) <= 10:
        return k[:3] + "…"
    return k[:7] + "…" + k[-4:]


# ─── راند ۶۰: کشف مدل OpenRouter حذف شد (provider حذف شده) — مدل‌ها
# استاتیک از PROVIDERS["google_ai_studio"]["models"] می‌آیند. ──────────────


def suggest_model(provider: str | None = None) -> str:
    """پیشنهاد مدل برای ارائه‌دهنده — با حذف openrouter، مدلِ ذخیره‌شده استاتیک."""
    p = normalize_provider(provider or get_active_provider())
    return get_provider_model(p)


def get_all_provider_configs() -> dict:
    active = get_active_provider()
    providers_out = {}
    for pid, meta in PROVIDERS.items():
        saved_key = get_provider_key(pid)
        providers_out[pid] = {
            "id": pid,
            "label": meta["label"],
            "api_base": meta["api_base"],
            "default_model": meta["default_model"],
            "models": list(meta["models"]),
            "placeholder": meta["placeholder"],
            "selected_model": get_provider_model(pid),
            "has_key": bool(saved_key),
            "masked_key": mask_key(saved_key),
        }
    return {
        "active_provider": active,
        "providers": providers_out,
        "suggest_model": suggest_model(active),
        "updated_at": get_admin_key_updated_at() or None,
        # راند ۶۰: لیست کلیدهای گوگل برای پنل ادمین
        "google_keys": get_google_keys_masked(),
    }
