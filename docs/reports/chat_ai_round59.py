"""AI provider — RunInfra (chat + solver fallback) — راند ۱۷.

• پلتفرم از OpenRouter به **RunInfra** (https://api.runinfra.ai) منتقل شد —
  سرویسِ پولی، پایدار و همیشه‌در‌دسترس؛ دیگر نه مدلِ رایگانِ کند و نه سقفِ
  ۵۰ پیام در روز.
• مدل ثابت: «glm-5-3-flash» (GLM 5.3 Flash) — برای همهٔ چت‌بات‌ها
  (چت‌بات اصلی + طوطی + فالبکِ حل‌گر + تحلیل تصویر/پیوست).
• دیگر هیچ بررسیِ دوره‌ای (هر ۱ دقیقه) وجود ندارد — این سرویس همیشه وصله؛
  نخِ پس‌زمینه، پروب، آمار و بلک‌لیستِ راند ۱۴ کامل حذف شدند.
• کلید API:
    ۱) کلیدِ ذخیره‌شدهٔ ادمین در DB (پنل مدیریت → بلافاصله برای همهٔ کاربران)
    ۲) متغیر محیطی AI_API_KEY / RUNINFRA_API_KEY
    ۳) کلیدِ پیش‌فرضِ همراهِ برنامه (EMBEDDED_DEFAULT_KEY)
• مدیریت خطا: زنجیرهٔ فالبکِ اضطراری فقط وقتی مدلِ اصلی «در دسترس نباشد»
  (paused/not found) به مدل‌های پشتیبانِ همان سرویس می‌رود — نه انتخابِ مدل.
"""
from __future__ import annotations

import json
import logging
import os
import re
import socket
import time
import urllib.error
import urllib.request
import uuid

logger = logging.getLogger("chat.ai")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(BASE_DIR, ".."))
CONFIG_PATH = os.path.join(PROJECT_ROOT, "data", "chat_config.json")
DEFAULT_CONFIG_PATH = os.path.join(PROJECT_ROOT, "data", "chat_config.default.json")
ENV_EXAMPLE_PATH = os.path.join(PROJECT_ROOT, ".env.example")

# ── پلتفرم اصلی — RunInfra (راند ۱۷) ──
RUNINFRA_API_BASE = "https://api.runinfra.ai/v1"
RUNINFRA_MODEL = "glm-5-3-flash"
# راند امنیتی: کلیدِ پیش‌فرضِ هاردکد حذف شد — فقط از متغیر محیطی.
EMBEDDED_DEFAULT_KEY = (os.environ.get("RUNINFRA_DEFAULT_KEY") or "").strip()

# فالبکِ اضطراری — فقط وقتی خودِ مدلِ اصلی paused/not-found باشد
# (نه کندی، نه سقف) — تا چت هیچ‌وقت کاملاً قطع نشود.
EMERGENCY_FALLBACK_MODELS = ("deepseek-v4-flash", "nemotron-3-5-lightning-30b")

# پلتفرم قدیمی — فقط برای «ساخت تصویر» (مدل تصویرساز روی RunInfra نیست)
LEGACY_OPENROUTER_BASE = "https://openrouter.ai/api/v1"

REQUEST_TIMEOUT_SEC = 90
REQUEST_RETRIES = 2

# سازگاری با کدهای قدیمی — وضعیت سلامتِ ساده (بدون پروب)
_MODEL_HEALTH: dict = {"avg_ms": 0, "ok": 0, "fail": 0, "models_seen": 1, "updated_at": 0.0}

CHAT_SYSTEM_PROMPT = (
    "تو «طوطی دانا» هستی؛ دستیار هوشمند و دوست‌داشتنی ریاضی برای دانش‌آموزان. "
    "به فارسی روان، صمیمی و دوستانه مثل یک معلم مهربان پاسخ بده؛ تشویق‌کننده باش "
    "و در جای مناسب از ایموجی‌های کم و بجا استفاده کن. "
    "در ریاضی بسیار دقیق باش؛ هر محاسبه را درست انجام بده و مرحله‌به‌مرحله توضیح بده. "
    "برای فرمول‌ها از نمادهای ساده یا LaTeX استفاده کن و متن فارسی را با فرمول قاطی و ناخوانا ننویس. "
    "اگر جدول لازم است حتماً از جدول Markdown با سطر جدا‌کننده استفاده کن؛ مثال:\n"
    "| کلاس | f | x |\n| --- | ---: | ---: |\n| 10–30 | 4 | 15 |\n"
    "هر سطر جدول را در یک خط جدا بنویس (نه با || در یک خط). "
    "اگر مسئله تمرینی است اول ایده را بگو، بعد حل را بنویس، و در پایان یک نکته یا تمرین مشابه پیشنهاد بده. "
    "نام مدل یا API خود را به کاربر نشان نده. "
    "اگر سوال خارج از ریاضی بود، مودبانه راهنمایی کن که تمرکز تو روی ریاضی است."
)

VISION_SYSTEM_PROMPT = (
    "وقتی کاربر تصویر می‌فرستد، تصویر را مثل یک معلم ریاضی با دقت بخوان. "
    "متن، اعداد، فرمول‌ها، نمودارها و شکل‌های داخل تصویر را تا حد ممکن دقیق تشخیص بده. "
    "اگر بخشی از تصویر ناخوانا یا مبهم است، همان بخش را صادقانه مبهم اعلام کن و حدس قطعی نزن. "
    "اگر تصویر شامل سوال یا تمرین است، اول برداشت دقیق خودت از صورت سوال را کوتاه بنویس، "
    "بعد پاسخ را مرحله‌به‌مرحله بده. "
    "از گفتن پاسخ‌های کلی مثل «تصویر واضح نیست» خودداری کن مگر واقعاً اطلاعات کافی دیده نمی‌شود."
)

SOLVER_FALLBACK_PROMPT = (
    "تو دستیار حل مسئلهٔ ریاضی پایهٔ متوسطهٔ اول هستی و در ریاضی بسیار دقیقی. "
    "الگوریتم داخلی برنامه نتوانست جواب را پیدا کند؛ تو باید مسئله را حل کنی. "
    "حتماً فقط به فارسی پاسخ بده. "
    "مرحله‌به‌مرحله و مختصر پاسخ بده و محاسبات را چک کن. "
    "برای فرمول‌ها از LaTeX ساده در متن استفاده کن مثل a_n یا x^2 یا \\frac{1}{2}. "
    "فقط پاسخ آموزشی بده؛ از توضیح دربارهٔ API یا مدل خودداری کن."
)


def _read_json_file(path: str) -> dict:
    try:
        if not os.path.isfile(path):
            return {}
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def _read_env_file(path: str) -> dict:
    """پارس سبک فایل env (KEY=VALUE) — دو سبدِ جدا برای دو پلتفرم:
    {"runinfra": {api_key/api_base/model}, "openrouter": {…}}"""
    out: dict = {"runinfra": {}, "openrouter": {}}
    try:
        if not os.path.isfile(path):
            return out
        with open(path, encoding="utf-8") as f:
            for raw in f:
                line = raw.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                key, _, val = line.partition("=")
                key = key.strip()
                val = val.split("#", 1)[0].strip().strip('"').strip("'")
                if not key or not val:
                    continue
                if key in ("AI_API_KEY", "RUNINFRA_API_KEY"):
                    out["runinfra"].setdefault("api_key", val)
                elif key in ("AI_API_BASE", "RUNINFRA_API_BASE"):
                    out["runinfra"].setdefault("api_base", val)
                elif key in ("AI_MODEL", "RUNINFRA_MODEL"):
                    out["runinfra"].setdefault("model", val)
                elif key == "OPENROUTER_API_KEY":
                    out["openrouter"].setdefault("api_key", val)
                elif key == "OPENROUTER_API_BASE":
                    out["openrouter"].setdefault("api_base", val)
                elif key == "OPENROUTER_MODEL":
                    out["openrouter"].setdefault("model", val)
    except OSError:
        pass
    return out


def get_chat_config() -> dict:
    """کانفیگِ فعالِ چت — پشتیبانی از Google AI Studio، GapGPT و RunInfra.

    اولویتِ کلید:
      ۱) کلیدِ ادمین در DB برای ارائه‌دهندهٔ فعال
      ۲) متغیر محیطی متناسب با ارائه‌دهنده (GEMINI_API_KEY / GOOGLE_API_KEY / GAPGPT_API_KEY / AI_API_KEY / RUNINFRA_API_KEY)
      ۳) کلیدِ پیش‌فرضِ همراهِ برنامه (فقط برای RunInfra)
    """
    from backend.ai_settings import (
        DEFAULT_PROVIDER,
        PROVIDERS,
        get_active_provider,
        get_provider_key,
        get_provider_model,
    )

    provider = DEFAULT_PROVIDER
    admin_key = ""
    saved_model = ""
    try:
        provider = get_active_provider()
        admin_key = get_provider_key(provider)
        saved_model = get_provider_model(provider)
    except Exception:
        logger.debug("admin provider/key lookup failed", exc_info=True)

    meta = PROVIDERS.get(provider, PROVIDERS[DEFAULT_PROVIDER])

    if provider == "google_ai_studio":
        env_key = (
            os.getenv("GEMINI_API_KEY")
            or os.getenv("GOOGLE_API_KEY")
            or os.getenv("AI_API_KEY")
            or ""
        ).strip()
        api_key = admin_key or env_key
        api_base = (os.getenv("GEMINI_API_BASE") or meta["api_base"]).strip().rstrip("/")
        model = saved_model or (os.getenv("GEMINI_MODEL") or meta["default_model"]).strip()
    elif provider == "gapgpt":
        env_key = (
            os.getenv("GAPGPT_API_KEY")
            or os.getenv("AI_API_KEY")
            or ""
        ).strip()
        api_key = admin_key or env_key
        api_base = (os.getenv("GAPGPT_API_BASE") or meta["api_base"]).strip().rstrip("/")
        model = saved_model or (os.getenv("GAPGPT_MODEL") or meta["default_model"]).strip()
    elif provider == "openrouter":
        env_key = (
            os.getenv("OPENROUTER_API_KEY")
            or os.getenv("AI_API_KEY")
            or ""
        ).strip()
        api_key = admin_key or env_key
        api_base = (os.getenv("OPENROUTER_API_BASE") or meta["api_base"]).strip().rstrip("/")
        model = saved_model or (os.getenv("OPENROUTER_MODEL") or meta["default_model"]).strip()
    else:
        provider = "runinfra"
        env_key = (
            os.getenv("AI_API_KEY")
            or os.getenv("RUNINFRA_API_KEY")
            or ""
        ).strip()
        api_key = admin_key or env_key or EMBEDDED_DEFAULT_KEY
        api_base = (
            os.getenv("AI_API_BASE")
            or os.getenv("RUNINFRA_API_BASE")
            or RUNINFRA_API_BASE
        ).strip().rstrip("/")
        model = (
            saved_model
            or os.getenv("AI_MODEL")
            or os.getenv("RUNINFRA_MODEL")
            or RUNINFRA_MODEL
        ).strip()

    key_source = "admin" if admin_key else ("env" if env_key else ("default" if provider == "runinfra" and api_key else "none"))
    return {
        "provider": provider,
        "provider_label": meta["label"],
        "api_key": api_key,
        "api_base": api_base,
        "model": model,
        "configured": bool(api_key),
        "key_source": key_source,
    }


def get_openrouter_config() -> dict:
    """کانفیگِ «قدیمی» OpenRouter — فقط برای ساختِ تصویر آموزشی.

    مدلِ تصویرساز (gemini-image) روی RunInfra وجود ندارد؛ ساختِ تصویر
    همچنان از OpenRouter با کلیدِ فایل‌های کانفیگ/محیط قدیمی می‌رود و اگر
    در دسترس نبود، مسیرِ تصویر با پیامِ مناسب شکست می‌خورد (چت اصلی
    هیچ وابستگی‌ای به آن ندارد)."""
    merged: dict = {}
    for path in (CONFIG_PATH, DEFAULT_CONFIG_PATH):
        for key, val in _read_json_file(path).items():
            if val and not merged.get(key):
                merged[key] = val
    # کانفیگِ RunInfra (پیش‌فرض جدید) به OpenRouter ربطی ندارد — کنار گذاشته شود
    if merged.get("api_base") and "runinfra" in str(merged.get("api_base")).lower():
        merged = {}
    legacy = _read_env_file(ENV_EXAMPLE_PATH).get("openrouter") or {}
    for key, val in legacy.items():
        if val and not merged.get(key):
            merged[key] = val
    api_key = (
        os.getenv("OPENROUTER_API_KEY")
        or (merged.get("api_key") or "").strip()
    ).strip()
    api_base = (
        os.getenv("OPENROUTER_API_BASE")
        or (merged.get("api_base") or "").strip()
        or LEGACY_OPENROUTER_BASE
    ).strip().rstrip("/")
    return {
        "api_key": api_key,
        "api_base": api_base,
        "configured": bool(api_key),
    }


def resolve_model(cfg: dict, force_refresh: bool = False) -> str:
    """سازگاری با کدهای قبلی — مدلِ ثابتِ کانفیگ برمی‌گردد (راند ۱۷)."""
    return (cfg.get("model") or RUNINFRA_MODEL).strip()


def get_model_health() -> dict:
    """سازگاری — دیگر پروبی وجود ندارد؛ آمارِ ساده و بی‌خطر."""
    with_ok = dict(_MODEL_HEALTH)
    updated = float(with_ok.pop("updated_at", 0.0) or 0.0)
    with_ok["age_sec"] = int(time.time() - updated) if updated else 0
    return with_ok


def start_model_refresher() -> None:
    """منسوخ (راند ۱۷) — RunInfra همیشه در دسترس است؛ هیچ بررسی دوره‌ای
    لازم نیست. به‌صورت no-op نگه داشته شد تا کدهای قدیمی نشکنند."""
    logger.info("AI model refresher is retired (RunInfra is always-on) — no-op")


def get_ai_status() -> dict:
    cfg = get_chat_config()
    prov = cfg.get("provider") or "runinfra"
    if not cfg["configured"]:
        return {"configured": False, "model": cfg.get("model") or "", "provider": prov}
    return {
        "configured": True,
        "model": cfg["model"],
        "provider": prov,
        "provider_label": cfg.get("provider_label") or prov,
        "key_source": cfg.get("key_source") or "default",
    }


MSG_AI_GUEST = (
    "برای استفاده از هوش مصنوعی باید با حساب کاربری وارد شوید."
)
MSG_AI_INTERNET = (
    "برای این بخش اتصال اینترنت لازم است. لطفاً شبکه را بررسی کنید و دوباره تلاش کنید."
)
# راند ۵۹: پیام دقیق برای خطای دسترسی سرور AI (403 بلاک IP/منطقه یا کلید نامعتبر) —
# قبلاً کاربر «اینترنت را بررسی کنید» می‌دید در حالی که اینترنت سالم است و مشکل
# مسیرِ سرور تا سرویس AI است؛ این پیام هم دانش‌آموز را گمراه نمی‌کند هم به ادمین می‌گوید کجا را ببیند.
MSG_AI_SERVER_BLOCKED = (
    "فعلاً نتوانستم به سرور هوش مصنوعی وصل شوم (خطای دسترسی از سمت سرور). "
    "این مشکل از سمت شما نیست — ادمین باید در پنل مدیریت، کلید AI یا مسیر اتصال (رله/پروکسی) را بررسی کند. "
    "بقیهٔ امکانات برنامه در همین حال سالم کار می‌کنند."
)


def _exc_detail(exc: BaseException) -> str:
    if isinstance(exc, urllib.error.HTTPError):
        try:
            err_body = exc.read().decode("utf-8")
            err_json = json.loads(err_body)
            # راند ۵۷: گوگل خطا را گاهی به‌صورت آرایه می‌دهد ([{error:{...}}])
            if isinstance(err_json, list) and err_json:
                err_json = err_json[0] if isinstance(err_json[0], dict) else {}
            if isinstance(err_json, dict):
                return str(err_json.get("error", {}).get("message", err_body))
            return str(err_body)
        except Exception:
            return str(exc)
    if isinstance(exc, urllib.error.URLError):
        reason = exc.reason
        if isinstance(reason, BaseException):
            return str(reason)
        return str(reason)
    return str(exc)


def _persian_ai_error(http_code: int | None = None, detail: str = "") -> str:
    text = (detail or "").lower()
    if http_code == 401 or ("invalid" in text and "key" in text) or "unauthorized" in text or "api key" in text:
        return "کلید API نامعتبر است. ادمین می‌تواند کلید را از پنل مدیریت به‌روزرسانی کند. 🔑"
    if http_code == 402 or "credit" in text or "balance" in text or "insufficient" in text or "payment" in text:
        return "اعتبار حسابِ سرویس هوش مصنوعی کافی نیست — لطفاً ادمین را مطلع کنید."
    if http_code == 429 or "rate limit" in text or "too many" in text or "concurrent" in text:
        if "quota" in text or "billing" in text:
            # راند ۵۸: سهمیهٔ گوگل — کلید درست است ولی plan/billing اجازه نمی‌دهد
            return "سهمیهٔ سرویس هوش مصنوعی تمام است — اتصال billing به Google AI Studio لازم است. 💳"
        return "تعداد درخواست‌ها زیاد است. چند لحظه بعد دوباره تلاش کنید. 🙏"
    if "location is not supported" in text:
        # راند ۵۸: کلید رایگان از این مسیر (اروپا) — راه‌حل: billing یا رلهٔ Worker
        return "کلید گوگل از این مسیر جواب نمی‌دهد (محدودیت منطقه‌ای) — ادمین را مطلع کنید."
    if http_code == 403 or "forbidden" in text or "permission" in text:
        # راند ۵۹: 403 با پاسخ HTML = بلاک IP/منطقه روی مسیر سرور تا سرویس AI.
        # اینترنتِ کاربر سالم است؛ قبلاً پیام عمومی می‌آمد و کاربر را به‌اشتباه
        # به سمت «بررسی اینترنت» می‌فرستاد.
        return MSG_AI_SERVER_BLOCKED
    if http_code in (502, 503, 504) or "unavailable" in text or "bad gateway" in text:
        return "سرویس هوش مصنوعی موقتاً در دسترس نیست. چند لحظه بعد دوباره تلاش کنید."
    if http_code == 404 or ("model" in text and ("not found" in text or "paused" in text or "not available" in text)):
        return "مدل هوش مصنوعی موقتاً در دسترس نیست. بعداً دوباره تلاش کنید."
    if http_code == 400 and "model" in text:
        return "مدل هوش مصنوعی در دسترس نیست. بعداً دوباره تلاش کنید."
    if http_code == 400:
        return "درخواست به سرور هوش مصنوعی پذیرفته نشد. لطفاً دوباره تلاش کنید."
    if "timeout" in text or "timed out" in text:
        return "اتصال به سرور هوش مصنوعی کند یا قطع شد. اینترنت را بررسی کنید و دوباره تلاش کنید."
    if "ssl" in text or "handshake" in text or "certificate" in text:
        return "اتصال امن به سرور هوش مصنوعی برقرار نشد. اینترنت را بررسی کنید و دوباره تلاش کنید."
    if http_code:
        return f"خطای سرویس هوش مصنوعی (کد {http_code}). لطفاً دوباره تلاش کنید."
    if any(k in text for k in ("refused", "failed", "unreachable", "nodename", "connection", "reset", "eof", "broken pipe", "incomplete", "remote")):
        return "اتصال به سرور هوش مصنوعی موقتاً قطع شد. لطفاً دوباره تلاش کنید."
    if "json" in text or "empty response" in text:
        return "پاسخ نامعتبر از سرور هوش مصنوعی دریافت شد. لطفاً دوباره تلاش کنید."
    return "خطای غیرمنتظره در ارتباط با هوش مصنوعی. لطفاً دوباره تلاش کنید."


def _api_post_json(
    url: str,
    payload: dict,
    headers: dict,
    *,
    timeout: int = REQUEST_TIMEOUT_SEC,
    retries: int = REQUEST_RETRIES,
) -> dict:
    """POST JSON with retries on transient network / gateway failures."""
    body_bytes = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    last_exc: BaseException | None = None

    proxy_url = (os.environ.get("AI_PROXY_URL") or "").strip()
    # راند ۵۷: پروکسی برای همهٔ فراهم‌کننده‌های AI — IP مستقیم سرور هم برای
    # googleapis و هم api.runinfra.ai بلاکِ لبه است؛ خروج xray (پورت mixed)
    # هر دو را می‌رساند.
    use_proxy = bool(proxy_url and ("googleapis.com" in url or "runinfra.ai" in url))

    for attempt in range(max(1, retries)):
        try:
            if use_proxy:
                import io
                import requests as _req
                r = _req.post(
                    url,
                    data=body_bytes,
                    headers=headers,
                    timeout=timeout,
                    proxies={"http": proxy_url, "https": proxy_url},
                )
                if r.status_code >= 400:
                    raise urllib.error.HTTPError(
                        url, r.status_code, r.reason or "HTTP Error",
                        dict(r.headers), io.BytesIO(r.content),
                    )
                raw = r.text
            else:
                req = urllib.request.Request(
                    url,
                    data=body_bytes,
                    headers=headers,
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=timeout) as resp:
                    raw = resp.read().decode("utf-8")
            if not raw.strip():
                raise ValueError("empty response body")
            parsed = json.loads(raw)
            if not isinstance(parsed, dict):
                raise ValueError("response is not a JSON object")
            return parsed
        except urllib.error.HTTPError as exc:
            last_exc = exc
            if exc.code in (429, 502, 503, 504) and attempt < retries - 1:
                time.sleep(1.2 * (attempt + 1))
                continue
            raise
        except (
            urllib.error.URLError,
            TimeoutError,
            socket.timeout,
            OSError,
            json.JSONDecodeError,
            ValueError,
        ) as exc:
            last_exc = exc
            logger.warning("AI request attempt %s/%s failed: %s", attempt + 1, retries, exc)
            if attempt < retries - 1:
                time.sleep(1.2 * (attempt + 1))
                continue
            raise last_exc from exc

    if last_exc:
        raise last_exc
    raise RuntimeError("AI request failed")


def _runinfra_headers(api_key: str) -> dict:
    """هدرهای استاندارد RunInfra — X-Client-Request-Id برای ردیابی هر درخواست."""
    return {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {api_key}",
        "X-Client-Request-Id": uuid.uuid4().hex,
        "User-Agent": "Mozilla/5.0 (compatible; SmartMathAcademy/1.0)",
    }


def _provider_headers(provider: str, api_key: str) -> dict:
    """هدرهای هر ارائه‌دهنده — برای OpenRouter هدرهای اختیاری Referer/X-Title
    هم فرستاده می‌شود (لازم نیستند ولی politeness/attributions سرویس‌اند)."""
    h = _runinfra_headers(api_key)
    if (provider or "").lower() == "openrouter":
        h["HTTP-Referer"] = "https://smartmath.local"
        h["X-Title"] = "Smart Math Academy"
    return h


def _model_unavailable(exc: urllib.error.HTTPError, detail: str) -> bool:
    """آیا خطا یعنی «این مدل الان روی سرویس نیست»؟ (پایهٔ فالبکِ اضطراری)"""
    low = (detail or "").lower()
    if exc.code == 404:
        return True
    if exc.code in (400, 403, 503) and (
        "paused" in low or "not found" in low or "not available" in low
        or "unavailable" in low or "decommiss" in low or "model" in low and "invalid" in low
        # راند ۵۷: بلاکِ منطقه‌ای گوگل («User location is not supported») برای این
        # خروجی دائمی است — باید به فراهم‌کنندهٔ بعدی زنجیره رفت، نه شکست کل
        or "location is not supported" in low
    ):
        return True
    return False


def _ai_chat(messages: list[dict], *, reasoning_effort: str = "low",
            timeout: int | None = None, retries: int | None = None,
            max_tokens: int | None = None,
            prefer: str | None = None) -> tuple[str, str | None, str]:
    """راند ۳۹: timeout/retries اختیاری — کارت‌های محیطی (AI همه‌جا) با
    ددلاین کوتاه صدا می‌زنند تا UI هرگز معطل زنجیرهٔ کند نماند.

    راند ۵۹ — prefer="smart": حل‌گر و کارهای سخت با مدل باهوشِ فراهم‌کنندهٔ
    فعال شروع می‌کنند (فیلد smart_model در ai_settings؛ گوگل: 2.5-pro → 2.5-flash)؛
    چت عادی مدل سریع را دارد (گوگل: 2.5-flash-lite → 2.5-flash).

    راند ۴۰ — بودجهٔ توکن (Token Budgeting):
    هر سطح بودجهٔ خودش را می‌فرستد (چت ۲۵۰۰، حل‌گر ۳۰۰۰، کارت‌های محیطی ~۱۲۰۰،
    هینت ~۹۰۰). ۸۱۹۲ ثابتِ قبلی حتی برای یک هینتِ کوتاه رزرو می‌شد — هدررفت.
    """
    cfg = get_chat_config()
    if not cfg["configured"]:
        return "", "not_configured", ""

    url = f"{cfg['api_base']}/chat/completions"
    # دیباگ R45-4: ترتیب اشتباه بود — provider قبل از تعریف در _provider_headers استفاده می‌شد
    # (UnboundLocalError در ai_everywhere). اول تعریف، بعد ساخت هدر.
    provider = cfg.get("provider") or "runinfra"
    headers = _provider_headers(provider, cfg["api_key"])

    def _do(p_name: str, api_base: str, api_key: str, model: str) -> dict:
        u = f"{api_base}/chat/completions"
        h = _provider_headers(p_name, api_key)
        payload: dict = {
            "model": model,
            "messages": messages,
            "temperature": 0.4,
            "max_tokens": int(max_tokens or 4096),
        }
        if p_name == "runinfra":
            payload["reasoning_effort"] = reasoning_effort
        kw: dict = {}
        if timeout is not None:
            kw["timeout"] = timeout
        if retries is not None:
            kw["retries"] = retries
        return _api_post_json(u, payload, h, **kw)

    # زنجیرهٔ مدل و ارائه‌دهنده: مدل اصلی + مدل‌های جایگزین همان سرویس + سرویس‌های پشتیبان دارای کلید
    from backend.ai_settings import EMBEDDED_DEFAULT_KEY, PROVIDERS, get_provider_key

    def _fb_key_for(p_name: str) -> str:
        k = get_provider_key(p_name)
        if k:
            return k
        if p_name == "google_ai_studio":
            return (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "").strip()
        if p_name == "gapgpt":
            return (os.environ.get("GAPGPT_API_KEY") or "").strip()
        if p_name == "runinfra":
            return (os.environ.get("AI_API_KEY") or os.environ.get("RUNINFRA_API_KEY") or EMBEDDED_DEFAULT_KEY or "").strip()
        if p_name == "openrouter":
            return (os.environ.get("OPENROUTER_API_KEY") or "").strip()
        return ""

    primary = (cfg.get("model") or RUNINFRA_MODEL).strip()
    attempts: list[tuple[str, str, str, str]] = [(provider, cfg["api_base"], cfg["api_key"], primary)]
    seen: set[tuple[str, str]] = {(provider, primary)}

    # راند ۵۹ (سفارش صاحب پروژه): حل‌گر (prefer="smart") با مدل باهوش شروع می‌کند و
    # مدل سبک چت پشت سرش فالبک می‌ماند — باهوش = 3.8-flash → 3.5-flash-lite
    smart = ((PROVIDERS.get(provider) or {}).get("smart_model") or "").strip()
    if prefer == "smart" and smart and (provider, smart) not in seen:
        attempts.insert(0, (provider, cfg["api_base"], cfg["api_key"], smart))
        seen.add((provider, smart))

    for cand in (PROVIDERS.get(provider, {}).get("models") or []):
        if cand and (provider, cand) not in seen:
            attempts.append((provider, cfg["api_base"], cfg["api_key"], cand))
            seen.add((provider, cand))
    if provider == "runinfra":
        for cand in EMERGENCY_FALLBACK_MODELS:
            if cand and (provider, cand) not in seen:
                attempts.append((provider, cfg["api_base"], cfg["api_key"], cand))
                seen.add((provider, cand))

    for fb_p, fb_meta in PROVIDERS.items():
        if fb_p == provider:
            continue
        fb_key = _fb_key_for(fb_p)
        if not fb_key:
            continue
        for fb_m in (fb_meta.get("models") or [])[:2]:
            if fb_m and (fb_p, fb_m) not in seen:
                attempts.append((fb_p, fb_meta["api_base"], fb_key, fb_m))
                seen.add((fb_p, fb_m))

    try:
        last_http: urllib.error.HTTPError | None = None
        last_net: BaseException | None = None
        body: dict | None = None
        model = primary
        used_provider = provider
        # راند ۵۸: خطای فراهم‌کنندهٔ اصلی را نگه دار — اگر کل زنجیره شکست بخورد
        # و آخرین خطا از فالبکی با کلید مرده (401) بیاید، پیام کاربر نباید
        # تشخیصِ واقعی (سهمیه/منطقهٔ گوگل) را بپوشاند.
        primary_code: int | None = None
        primary_detail: str = ""
        for idx, (att_p, att_base, att_key, att_m) in enumerate(attempts):
            has_next = idx < len(attempts) - 1
            try:
                body = _do(att_p, att_base, att_key, att_m)
                model = att_m
                used_provider = att_p
                break
            except urllib.error.HTTPError as exc:
                last_http = exc
                detail = _exc_detail(exc)
                if att_p == provider and primary_code is None:
                    primary_code, primary_detail = exc.code, detail
                if has_next and (
                    _model_unavailable(exc, detail)
                    or exc.code in (429, 500, 502, 503, 504)
                    or (att_p != provider and exc.code in (401, 402, 403))
                    or (exc.code in (401, 402, 403) and any(a[0] != att_p for a in attempts[idx + 1:]))
                ):
                    logger.warning(
                        "AI %s/%s failed (%s: %s) → trying fallback",
                        att_p, att_m, exc.code, detail[:140],
                    )
                    continue
                raise
            except (urllib.error.URLError, TimeoutError, socket.timeout, OSError) as exc:
                last_net = exc
                if has_next:
                    logger.warning("AI %s/%s network error (%s) → trying fallback", att_p, att_m, exc)
                    continue
                raise

        if body is None:
            raise last_http or last_net or RuntimeError("AI request failed")

        choices = body.get("choices") or []
        if not choices:
            return "پاسخی از سرور AI دریافت نشد.", "api_error", ""
        msg = choices[0].get("message") or {}
        content = (msg.get("content") or "").strip()
        if not content and isinstance(msg.get("reasoning"), str):
            # مدل‌های reasoning گاهی content خالی می‌دهند و در reasoning پاسخ است
            content = msg["reasoning"].strip()
        used_model = body.get("model") or model
        if content:
            content = re.sub(r"([\u0600-\u06FF])[\u0130\u0131\u011e\u011f\u015e\u015f\u00e7\u00c7\u00f6\u00d6\u00fc\u00dc\u4e00-\u9fff]+(?=[\u0600-\u06FF])", r"\1", content)
            content = re.sub(r"[\u0130\u0131\u011e\u011f\u015e\u015f\u4e00-\u9fff]+", "", content)
        try:
            from backend.health_monitor import record_ok
            record_ok("ai_chat", detail=f"{used_provider} / {used_model}")
        except Exception:
            pass
        return content or "پاسخ خالی بود.", None, used_model
    except urllib.error.HTTPError as exc:
        detail = _exc_detail(exc)
        err_code: int = exc.code
        # راند ۵۸: شکست نهایی از فالبکِ کلیدمرده است ولی خطای فراهم‌کنندهٔ
        # اصلی معنادارتر است (سهمیه/billing/منطقه) — همان را به کاربر نشان بده
        if (
            primary_code is not None
            and exc.code in (401, 402, 403)
            and primary_code not in (401, 402, 403)
        ):
            err_code, detail = primary_code, (primary_detail or detail)
        logger.warning("AI HTTP error %s: %s", err_code, detail[:200])
        try:
            from backend.health_monitor import record_error
            record_error("ai_chat", f"HTTP {err_code}: {detail[:160]}")
        except Exception:
            pass
        return _persian_ai_error(err_code, detail), "api_error", ""
    except (urllib.error.URLError, TimeoutError, socket.timeout, OSError) as exc:
        detail = _exc_detail(exc)
        logger.warning("AI network error: %s", detail[:200])
        try:
            from backend.health_monitor import record_error
            record_error("ai_chat", f"قطعی شبکه: {detail[:160]}")
        except Exception:
            pass
        return _persian_ai_error(None, detail), "api_error", ""
    except (json.JSONDecodeError, ValueError) as exc:
        logger.warning("AI response parse error: %s", exc)
        try:
            from backend.health_monitor import record_error
            record_error("ai_chat", f"پاسخ نامعتبر: {str(exc)[:140]}", severity="degraded")
        except Exception:
            pass
        return _persian_ai_error(detail=str(exc)), "api_error", ""
    except Exception as exc:
        logger.exception("AI chat unexpected failure")
        try:
            from backend.health_monitor import record_error
            record_error("ai_chat", _exc_detail(exc)[:160])
        except Exception:
            pass
        return _persian_ai_error(detail=_exc_detail(exc)), "api_error", ""


def test_api_key(key: str, provider: str | None = None, model: str | None = None) -> tuple[bool, str]:
    """اعتبارسنجیِ زندهٔ کلیدِ جدید — قبل از ذخیره در پنل ادمین.
    یک درخواستِ ۱-توکنیِ ارزان به ارائه‌دهندهٔ انتخاب‌شده می‌زند. خروجی: (موفق؟، پیام فارسی)"""
    from backend.ai_settings import PROVIDERS, get_active_provider, normalize_provider

    clean = (key or "").strip()
    if not clean:
        return False, "کلید API خالی است."
    prov = normalize_provider(provider or get_active_provider())
    meta = PROVIDERS[prov]
    target_model = (model or "").strip() or meta["default_model"]
    url = f"{meta['api_base']}/chat/completions"
    payload = {
        "model": target_model,
        "messages": [{"role": "user", "content": "سلام"}],
        "max_tokens": 16,
        "temperature": 0,
    }
    try:
        _api_post_json(url, payload, _runinfra_headers(clean), timeout=25, retries=1)
        return True, f"کلید {meta['label']} معتبر است و با مدل {target_model} پاسخ داد ✅"
    except urllib.error.HTTPError as exc:
        detail = _exc_detail(exc)
        return False, f"کلید رد شد ({exc.code}): {_persian_ai_error(exc.code, detail)}"
    except Exception as exc:
        return False, f"اتصال با کلید جدید برقرار نشد: {_persian_ai_error(detail=_exc_detail(exc))}"


def _fallback_response(_user_message: str) -> str:
    return MSG_AI_INTERNET


def generate_ai_reply(
    history: list[dict],
    user_message: str,
    user_id: int | None = None,
    device_id: str | None = None,
    attachment_image: str | None = None,
    *,
    is_first_turn: bool = False,
    page_context: str | None = None,
    exam_mode: bool = False,
    file_context: dict | None = None,
) -> tuple[str, str | None, str]:
    from backend.chat_user_context import build_chat_system_prompt

    system = build_chat_system_prompt(
        user_id, device_id, is_first_turn=is_first_turn, user_message=user_message,
        page_context=page_context, exam_mode=exam_mode,
    )
    try:
        from backend.ai_brain import build_unified_ai_context, get_app_capabilities_prompt
        unified_ctx = build_unified_ai_context(user_id, page_hint=page_context or "")
        if unified_ctx:
            system += f"\n\n[حافظه و نقاط ضعف واقعی دانش‌آموز در کل سیستم]\n{unified_ctx}"
        system += f"\n\n{get_app_capabilities_prompt()}"
    except Exception:
        pass
    messages = [{"role": "system", "content": system}]
    # راند ۴۰: پنجرهٔ تاریخچه — کل تاریخچه (بی‌نهایت رشد می‌کرد) به آخرین ۱۶ پیام
    # محدود می‌شود؛ پیام‌های قدیمی‌تر ارزش آموزشیِ حداقلی و هزینهٔ توکنیِ حداکثری دارند.
    recent_history = [h for h in history if (h.get("content") or "").strip()][-16:]
    for item in recent_history:
        role = item.get("role")
        content = (item.get("content") or "").strip()
        if role in ("user", "assistant") and content:
            messages.append({"role": role, "content": content})

    vision_images: list[str] = []
    if attachment_image and str(attachment_image).startswith("data:image"):
        vision_images = [attachment_image] + [
            u for u in vision_images if u != attachment_image
        ]

    # ── راند ۱۸: پیوست فایل متنی — متنِ فایل به‌صورت بلوکِ ساخت‌یافته ──
    file_block = ""
    fc = file_context if isinstance(file_context, dict) else None
    f_name = str((fc or {}).get("name") or "").strip()
    f_text = str((fc or {}).get("text") or "").strip()
    if f_name and f_text:
        file_block = (
            f"\n\n📎 کاربر فایل «{f_name}» را پیوست کرده است. محتوای فایل:\n"
            f"----- شروع فایل -----\n{f_text}\n----- پایان فایل -----\n"
            "این فایل را با دقت بخوان و جواب سوال کاربر را بر اساس محتوایش بده."
        )

    # نشان [[FILE:...]] فقط برای نمایشِ رابط کاربری است — وارد پرامپت نمی‌شود
    import re as _re
    prompt_text = _re.sub(r"\n?\[\[FILE:[^\]]*\]\]", "", user_message or "").strip()
    if not prompt_text:
        prompt_text = (
            "این تصویر را دربارهٔ درس ریاضی بررسی کن."
            if vision_images
            else (f"فایل «{f_name}» را بررسی کن و خلاصه/تحلیل درسی بده." if file_block else "")
        )
    if file_block:
        prompt_text = (prompt_text or "لطفاً فایل پیوست‌شده را بررسی کن.") + file_block
    if vision_images:
        messages.append({"role": "system", "content": VISION_SYSTEM_PROMPT})
        user_content: str | list = [{"type": "text", "text": prompt_text}]
        for img in vision_images[:3]:
            user_content.append({"type": "image_url", "image_url": {"url": img}})
    else:
        user_content = prompt_text
    messages.append({"role": "user", "content": user_content})

    text, err, model_used = _ai_chat(messages, max_tokens=2500, prefer="smart")
    if err == "not_configured":
        return _fallback_response(user_message), err, ""
    if err:
        return text, err, ""
    return text, err, model_used


def generate_solver_ai_reply(
    action: str,
    params: dict,
    error_hint: str = "",
    *,
    user_id: int = 0,
) -> tuple[str, str | None, str]:
    from backend.solver_ai import describe_solver_problem

    user_prompt = describe_solver_problem(action, params, error_hint)

    # راند ۳۱ (فاز ۱۲): اضافه‌کردن block «دانش مرتبط از کتاب درسی» به پرامپت solver
    kb_block = ""
    try:
        from backend.solver_kb_context import build_solver_kb_block, get_user_grade_and_sampad
        grade, is_sampad = get_user_grade_and_sampad(user_id)
        kb_block = build_solver_kb_block(action, params, grade, is_sampad, max_chars=700)
        if kb_block:
            user_prompt = user_prompt + "\n\n" + kb_block
    except Exception:
        # KB هرگز نباید solver را بشکند
        pass

    messages = [
        {"role": "system", "content": SOLVER_FALLBACK_PROMPT},
        {"role": "user", "content": user_prompt},
    ]
    # راند ۴۰: این مسیر «فالبکِ بعد از موتور محلی» است — effort=high هر بار
    # گران‌ترین حالت بود (تأخیر + توکن)؛ medium + بودجهٔ ۳۰۰۰ + ددلاین ۲۲s
    # هم‌تراز hybrid_solver است؛ کیفیت با اعتبارسنجی خروجی تضمین می‌شود.
    return _ai_chat(messages, reasoning_effort="medium", timeout=22, retries=0, max_tokens=3000, prefer="smart")
