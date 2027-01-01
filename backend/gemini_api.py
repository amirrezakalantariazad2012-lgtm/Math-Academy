"""backend/gemini_api.py — تنها دروازهٔ هوش مصنوعی «آموزشگاه ریاضی هوشمند».

تصمیم صاحب پروژه (راند ۳): همهٔ قابلیت‌های AI برنامه — چت طوطی، معلم
سقراطی، حل‌گر، هینت، تولید سؤال، توضیح پیش‌بینی، STT و دستیار زنده —
فقط از همین فایل و فقط با یک مدل و یک کلید کار می‌کنند:

  * مدل: ``gemini-3.5-flash-lite`` (Google Gemini API)
  * کلید: فقط متغیر محیطی ``GEMINI_API_KEY`` — هیچ کلید دیگری، هیچ
    گاوصندوق/پنل کلید، هیچ provider دوم و هیچ مدل جایگزینی وجود ندارد.

نکتهٔ نام‌گذاری: صاحب پروژه فایل را «gemini-api.py» خواست، ولی نام با
خط تیره در پایتون قابل import نیست؛ پس فایل ``gemini_api.py`` است.

پیاده‌سازی: REST ساده با ``requests`` روی
``POST /v1beta/models/gemini-3.5-flash-lite:generateContent`` و هدر
``x-goog-api-key`` (کلید هرگز در URL یا لاگ نمی‌آید). SDK جداگانه لازم
نیست. این مدل temperature/topP/topK و جریمه‌ها را پشتیبانی نمی‌کند و
با آن‌ها خطا می‌دهد، پس اصلاً فرستاده نمی‌شوند؛ کنترل عمق فکر با
``thinkingConfig.thinkingLevel`` است (minimal/low/medium/high).

بدون کلید: ``generate`` خطای ``not_configured`` می‌دهد و هر قابلیت
پیام فارسی روشن یا فالبک قطعی خودش را نشان می‌دهد؛ بقیهٔ برنامه سالم
کار می‌کند. اگر سرور به googleapis دسترسی مستقیم ندارد (محدودیت
منطقه‌ای)، پروکسی استاندارد ``HTTPS_PROXY`` را ست کنید — requests
خودش آن را می‌خواند. راه دوم (راند ۵): رلهٔ Cloudflare Worker —
``GEMINI_API_BASE`` (آدرس رله) + ``GEMINI_RELAY_SECRET`` (رمز مشترک،
فقط هدر ``X-Relay-Secret``، هرگز لاگ نمی‌شود)؛ راهنما:
``docs/GEMINI_RELAY_SETUP.md``. بدون این دو، رفتار مستقیم قبلی است.

محافظ هزینه/نرخ (درون‌فرایندی): سقف درخواست در دقیقه و در روز
(``GEMINI_MAX_RPM`` / ``GEMINI_MAX_RPD``، اختیاری)، سقف توکن خروجی و
طول ورودی، کش TTL برای فراخوانی‌های قطعی (حل‌گر/هینت) و retry فقط
روی خطاهای گذرا (429/5xx/شبکه) با backoff.
"""
from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import re
import threading
import time
from dataclasses import dataclass, field

import requests

logger = logging.getLogger("gemini.api")

MODEL = "gemini-3.5-flash-lite"
IMAGE_MODEL = "gemini-2.5-flash-image"  # فقط ساخت شکل/تصویر چت (راند ۵)
PROVIDER_LABEL = "Google Gemini"
API_BASE = "https://generativelanguage.googleapis.com/v1beta"

MSG_NO_KEY = (
    "هوش مصنوعی هنوز فعال نشده است (کلید Gemini روی سرور تنظیم نشده). "
    "بقیهٔ بخش‌های برنامه — درس‌ها، آزمون‌ها، مرور و حل‌گر داخلی — "
    "بدون آن هم کامل کار می‌کنند. 🦜"
)

THINKING_LEVELS = ("minimal", "low", "medium", "high")
# سطح فکر پیش‌فرض هر قابلیت؛ فراخوان می‌تواند صریح override کند.
FEATURE_THINKING = {
    "parrot": "low",        # پاسخ صوتی سریع + قصد/اکشن
    "chat": "medium",       # گفت‌وگوی آموزشی طوطی
    "tutor": "medium",      # معلم سقراطی
    "solver": "high",       # حل مسئله؛ دقت مهم‌تر از سرعت
    "hint": "low",          # هینت یک‌قدمی
    "quiz_gen": "medium",   # تولید سؤال با جواب بررسی‌شده
    "explain": "low",       # توضیح پیش‌بینی/کارت‌های محیطی
    "stt": "minimal",       # رونویسی صدا
    "vision": "medium",     # خواندن تصویر سؤال
    "admin": "low",
    "ping": "minimal",
}

_MAX_INPUT_CHARS = 120_000       # ~۳۰هزار توکن؛ مدل 1M کانتکست دارد ولی هزینه را می‌بندیم
_MAX_OUTPUT_TOKENS = 8192
_DEFAULT_TIMEOUT = 45.0


class GeminiError(Exception):
    """خطای دروازه با نوع ماشین‌خوان و پیام فارسی آمادهٔ نمایش."""

    def __init__(self, kind: str, message_fa: str, status: int | None = None):
        super().__init__(message_fa)
        self.kind = kind            # not_configured|auth|quota|rate|network|blocked|bad_response|server
        self.message_fa = message_fa
        self.status = status


@dataclass
class GeminiResult:
    text: str
    model: str = MODEL
    usage: dict = field(default_factory=dict)
    cached: bool = False
    truncated: bool = False  # finishReason=MAX_TOKENS؛ متن ناقص است


def api_key() -> str:
    """تنها کلید AI برنامه — فقط از محیط، در لحظهٔ فراخوانی خوانده می‌شود."""
    return (os.environ.get("GEMINI_API_KEY") or "").strip()


def is_configured() -> bool:
    if api_key():
        return True
    try:
        from backend import ai_providers
        return bool(ai_providers.get_active_entries())
    except Exception:
        return False


def _relay_base() -> str:
    """آدرس رله از ``GEMINI_API_BASE`` (ریشهٔ Worker یا .../v1beta).

    خالی/نامعتبر ⇒ "" یعنی اتصال مستقیم قبلی. فقط https قبول است
    (http فقط برای localhost تست) تا کلید روی مسیر ناامن نرود.
    """
    raw = (os.environ.get("GEMINI_API_BASE") or "").strip().rstrip("/")
    if not raw:
        return ""
    from urllib.parse import urlparse
    parts = urlparse(raw)
    local = parts.hostname in ("localhost", "127.0.0.1", "::1")
    if not parts.hostname or parts.username or parts.password or parts.query or parts.fragment:
        logger.warning("GEMINI_API_BASE نامعتبر است؛ اتصال مستقیم استفاده می‌شود")
        return ""
    if parts.scheme != "https" and not (local and parts.scheme == "http"):
        logger.warning("GEMINI_API_BASE باید https باشد؛ اتصال مستقیم استفاده می‌شود")
        return ""
    if parts.path in ("", "/"):
        return raw + "/v1beta"
    if parts.path.rstrip("/").endswith("/v1beta"):
        return raw
    logger.warning("GEMINI_API_BASE مسیر ناشناخته دارد؛ اتصال مستقیم استفاده می‌شود")
    return ""


def api_base() -> str:
    """پایهٔ مؤثر API: رله اگر ست باشد، وگرنه گوگل مستقیم."""
    return _relay_base() or API_BASE


def _request_headers(key: str) -> dict:
    headers = {"Content-Type": "application/json", "x-goog-api-key": key}
    secret = (os.environ.get("GEMINI_RELAY_SECRET") or "").strip()
    if secret and _relay_base():
        # رمز رله فقط به خود رله می‌رود، هرگز به گوگل مستقیم و هرگز لاگ نمی‌شود
        headers["X-Relay-Secret"] = secret
    return headers


def _scrub(text: str) -> str:
    """کلید/رمز رله اگر در متن خطای بالادست برگشته باشد، پیش از لاگ پاک می‌شود."""
    out = str(text or "")
    for value in (api_key(), (os.environ.get("GEMINI_RELAY_SECRET") or "").strip()):
        if value:
            out = out.replace(value, "***")
    return out


def status() -> dict:
    """وضعیت عمومی AI — بدون هیچ نشانی از خود کلید."""
    try:
        from backend import ai_providers
        entries = ai_providers.get_active_entries()
        primary = entries[0] if entries else None
        return {
            "configured": bool(entries),
            "model": primary["model"] if primary else MODEL,
            "provider": primary["provider"] if primary else "gemini",
            "provider_label": primary["provider_label"] if primary else PROVIDER_LABEL,
            "key_source": primary["source"] if primary else "none",
            "key_count": len(entries),
            "relay": bool(_relay_base()),
            "image_model": IMAGE_MODEL,
        }
    except Exception:
        return {
            "configured": bool(api_key()),
            "model": MODEL,
            "provider": "gemini",
            "provider_label": PROVIDER_LABEL,
            "key_source": "env" if api_key() else "none",
            "relay": bool(_relay_base()),
            "image_model": IMAGE_MODEL,
        }


# ─── محافظ نرخ/هزینه ────────────────────────────────────────────────────
_LOCK = threading.Lock()
_CALL_TIMES: list[float] = []       # timestamps ۶۰ ثانیهٔ اخیر
_DAY = {"date": "", "count": 0}
_CACHE: dict[str, tuple[float, GeminiResult]] = {}
_CACHE_MAX = 256


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name) or default)
    except (TypeError, ValueError):
        return default


def _check_budget() -> None:
    now = time.time()
    rpm = _env_int("GEMINI_MAX_RPM", 60)
    rpd = _env_int("GEMINI_MAX_RPD", 5000)
    with _LOCK:
        _CALL_TIMES[:] = [t for t in _CALL_TIMES if now - t < 60]
        if rpm > 0 and len(_CALL_TIMES) >= rpm:
            raise GeminiError("rate", "تعداد درخواست‌های هوش مصنوعی زیاد شده؛ یک دقیقه صبر کن و دوباره تلاش کن. 🙏")
        today = time.strftime("%Y-%m-%d", time.gmtime(now))
        if _DAY["date"] != today:
            _DAY.update(date=today, count=0)
        if rpd > 0 and _DAY["count"] >= rpd:
            raise GeminiError("quota", "سقف روزانهٔ استفاده از هوش مصنوعی تمام شده است؛ فردا دوباره در خدمتم. 🦜")
        _CALL_TIMES.append(now)
        _DAY["count"] += 1


def _cache_get(key: str) -> GeminiResult | None:
    with _LOCK:
        hit = _CACHE.get(key)
        if hit and hit[0] > time.time():
            r = hit[1]
            return GeminiResult(text=r.text, model=r.model, usage=dict(r.usage), cached=True)
        if hit:
            _CACHE.pop(key, None)
    return None


def _cache_put(key: str, result: GeminiResult, ttl: float) -> None:
    with _LOCK:
        if len(_CACHE) >= _CACHE_MAX:
            _CACHE.pop(next(iter(_CACHE)), None)
        _CACHE[key] = (time.time() + ttl, result)


def clear_cache() -> None:
    with _LOCK:
        _CACHE.clear()


# ─── ساخت payload ───────────────────────────────────────────────────────
_DATA_URL_RE = re.compile(r"^data:([^;,]+);base64,(.+)$", re.S)


def _part_from_content_item(item) -> dict | None:
    """یک تکه از محتوای پیام (متن/تصویر data-URL) → part بومی Gemini."""
    if isinstance(item, str):
        return {"text": item} if item else None
    if not isinstance(item, dict):
        return None
    kind = item.get("type")
    if kind == "text":
        text = str(item.get("text") or "")
        return {"text": text} if text else None
    if kind in ("image_url", "image"):
        url = item.get("image_url") or item.get("url") or ""
        if isinstance(url, dict):
            url = url.get("url") or ""
        m = _DATA_URL_RE.match(str(url).strip())
        if m:
            return {"inlineData": {"mimeType": m.group(1), "data": m.group(2)}}
        return None  # URL خارجی را مدل نمی‌خواند؛ بی‌صدا حذف می‌شود
    if kind == "inline_data":  # {"type":"inline_data","mime_type":..,"data":b64}
        data = str(item.get("data") or "")
        if data:
            return {"inlineData": {"mimeType": str(item.get("mime_type") or "application/octet-stream"),
                                   "data": data}}
    return None


def build_payload(messages: list[dict], *, thinking: str,
                  max_output_tokens: int,
                  json_schema: dict | None = None) -> dict:
    """پیام‌های سبک chat (system/user/assistant) → بدنهٔ generateContent.

    بودجهٔ ورودی: system و آخرین پیام کاربر هرگز قربانی تاریخچه نمی‌شوند؛
    اگر مجموع از سقف گذشت، اول پیام‌های قدیمی‌تر تاریخچه کوتاه/حذف
    می‌شوند (قبلاً برش ترتیبی، سؤال آخر را بی‌صدا می‌برید).
    """
    # مرحلهٔ ۱: نرمال‌سازی بدون برش
    entries: list[tuple[str, list[dict]]] = []  # (role, parts)
    for msg in messages or []:
        if not isinstance(msg, dict):
            continue
        role = str(msg.get("role") or "user").lower()
        content = msg.get("content")
        items = content if isinstance(content, list) else [content]
        parts = [pt for pt in (_part_from_content_item(i) for i in items) if pt]
        if parts:
            entries.append((role, parts))

    def _text_len(parts: list[dict]) -> int:
        return sum(len(pt.get("text") or "") for pt in parts)

    total = sum(_text_len(parts) for _, parts in entries)
    if total > _MAX_INPUT_CHARS and len(entries) > 1:
        # محافظت‌شده: همهٔ systemها + آخرین ورودی غیر-system
        last_idx = max(i for i, (r, _) in enumerate(entries) if r != "system")
        protected = {i for i, (r, _) in enumerate(entries) if r == "system"} | {last_idx}
        overflow = total - _MAX_INPUT_CHARS
        for i, (role, parts) in enumerate(entries):
            if overflow <= 0:
                break
            if i in protected:
                continue
            for part in parts:
                if overflow <= 0:
                    break
                text = part.get("text") or ""
                if not text:
                    continue
                cut = min(len(text), overflow)
                # از سرِ پیام قدیمی ببر؛ تهِ آن به گفت‌وگو نزدیک‌تر است
                part["text"] = text[cut:]
                overflow -= cut
            entries[i] = (role, [pt for pt in parts
                                 if "text" not in pt or pt["text"]])
        entries = [(r, parts) for r, parts in entries if parts]
        # اگر باز هم زیاد بود (system/پیام آخر غول‌پیکر)، سقف سخت اعمال می‌شود
        total = sum(_text_len(parts) for _, parts in entries)
        if total > _MAX_INPUT_CHARS:
            budget = _MAX_INPUT_CHARS
            for role, parts in entries:
                for part in parts:
                    if "text" in part:
                        part["text"] = part["text"][:max(0, budget)]
                        budget -= len(part["text"])
            entries = [(r, [pt for pt in parts if "text" not in pt or pt["text"]])
                       for r, parts in entries]
            entries = [(r, parts) for r, parts in entries if parts]

    system_texts: list[str] = []
    contents: list[dict] = []
    for role, parts in entries:
        if role == "system":
            system_texts.extend(pt["text"] for pt in parts if "text" in pt)
            continue
        contents.append({
            "role": "model" if role in ("assistant", "model") else "user",
            "parts": parts,
        })
    if not contents:
        contents = [{"role": "user", "parts": [{"text": "سلام"}]}]

    gen: dict = {
        "maxOutputTokens": max(16, min(int(max_output_tokens or 2048), _MAX_OUTPUT_TOKENS)),
        "thinkingConfig": {"thinkingLevel": thinking},
    }
    if json_schema is not None:
        gen["responseMimeType"] = "application/json"
        gen["responseSchema"] = json_schema
    payload: dict = {"contents": contents, "generationConfig": gen}
    if system_texts:
        payload["systemInstruction"] = {"parts": [{"text": "\n\n".join(system_texts)}]}
    return payload


def _persian_error(status_code: int | None, detail: str = "") -> GeminiError:
    text = (detail or "").lower()
    if status_code in (401, 403) or "api key" in text or "permission" in text:
        return GeminiError("auth",
                           "کلید هوش مصنوعی روی سرور معتبر نیست یا دسترسی ندارد؛ "
                           "ادمین باید GEMINI_API_KEY را بررسی کند. بقیهٔ برنامه سالم است.",
                           status_code)
    if status_code == 429 or "quota" in text or "resource_exhausted" in text:
        return GeminiError("quota",
                           "سهمیهٔ هوش مصنوعی موقتاً تمام شده؛ کمی بعد دوباره تلاش کن. 🙏",
                           status_code)
    if status_code == 400:
        return GeminiError("bad_response",
                           "درخواست به هوش مصنوعی پذیرفته نشد؛ دوباره تلاش کن.",
                           status_code)
    if status_code and status_code >= 500:
        return GeminiError("server",
                           "سرویس هوش مصنوعی موقتاً در دسترس نیست؛ چند لحظه بعد دوباره تلاش کن.",
                           status_code)
    return GeminiError("server", "خطای سرویس هوش مصنوعی؛ دوباره تلاش کن.", status_code)


def _parse_response(body: dict) -> GeminiResult:
    feedback = body.get("promptFeedback") or {}
    if feedback.get("blockReason"):
        raise GeminiError("blocked", "این درخواست را نمی‌توانم پردازش کنم؛ جور دیگری بپرس. 🦜")
    candidates = body.get("candidates") or []
    if not candidates:
        raise GeminiError("bad_response", "پاسخی از هوش مصنوعی دریافت نشد؛ دوباره تلاش کن.")
    cand = candidates[0] or {}
    if str(cand.get("finishReason") or "").upper() in ("SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST"):
        raise GeminiError("blocked", "این پاسخ را نمی‌توانم بدهم؛ سؤال ریاضی دیگری بپرس. 🦜")
    parts = ((cand.get("content") or {}).get("parts")) or []
    text = "".join(str(p.get("text") or "") for p in parts if isinstance(p, dict)).strip()
    if not text:
        raise GeminiError("bad_response", "پاسخ هوش مصنوعی خالی بود؛ دوباره تلاش کن.")
    # پاک‌سازی نویسه‌های بیگانه‌ای که گاهی وسط فارسی می‌نشینند
    text = re.sub(r"([؀-ۿ])[İıĞğŞşçÇöÖüÜ一-鿿]+(?=[؀-ۿ])", r"\1", text)
    text = re.sub(r"[İıĞğŞş一-鿿]+", "", text)
    usage = body.get("usageMetadata") or {}
    truncated = str(cand.get("finishReason") or "").upper() == "MAX_TOKENS"
    return GeminiResult(text=text, usage=usage if isinstance(usage, dict) else {},
                        truncated=truncated)


def generate(messages: list[dict], *, feature: str = "chat",
             thinking: str | None = None, max_output_tokens: int = 2048,
             timeout: float = _DEFAULT_TIMEOUT, retries: int = 1,
             json_schema: dict | None = None,
             cache_ttl: float = 0) -> GeminiResult:
    """تنها مسیر صدا زدن مدل در کل برنامه.

    ``retries`` = تعداد تلاش اضافه روی خطای گذرا. ``cache_ttl>0`` فقط
    برای فراخوانی‌های قطعی (همان ورودی ⇒ همان خروجی قابل قبول) است.
    خطا همیشه ``GeminiError`` با پیام فارسی است؛ کلید هرگز لاگ نمی‌شود.
    """
    key = api_key()
    alt_entries = []
    try:
        from backend import ai_providers
        alt_entries = ai_providers.get_active_entries()
    except Exception:
        alt_entries = []
    if not key and not alt_entries:
        raise GeminiError("not_configured", MSG_NO_KEY)

    # اگر کلید Gemini (از محیط یا پنل) نیست ولی ارائه‌دهندهٔ دیگری (OpenAI/OpenRouter/Groq/Claude) تنظیم است:
    gemini_panel = [e for e in alt_entries if e.get("protocol") == "gemini" and e.get("source") == "panel"]
    if not key and gemini_panel:
        key = gemini_panel[0]["key"]

    def _try_non_gemini_fallbacks(skip_error: GeminiError | None = None) -> GeminiResult:
        non_gemini = [e for e in alt_entries if e.get("protocol") != "gemini"]
        if not non_gemini:
            raise skip_error or GeminiError("not_configured", MSG_NO_KEY)
        last_fb_err: Exception | None = None
        for entry in non_gemini:
            _check_budget()
            try:
                if entry["protocol"] == "anthropic":
                    text, usage, truncated = ai_providers.call_anthropic(
                        entry, messages, max_output_tokens=max_output_tokens, timeout=timeout)
                else:
                    text, usage, truncated = ai_providers.call_openai_compatible(
                        entry, messages, max_output_tokens=max_output_tokens, timeout=timeout)
                res_obj = GeminiResult(text=text, model=entry["model"], usage=usage, truncated=truncated)
                try:
                    from backend.health_monitor import record_ok
                    record_ok("ai_chat", detail=f"{entry['provider']} / {entry['model']}")
                except Exception:
                    pass
                return res_obj
            except Exception as fb_exc:
                last_fb_err = fb_exc
                logger.warning("ai fallback %s/%s failed: %s", entry.get("provider"), entry.get("model"), fb_exc)
        if skip_error:
            raise skip_error
        raise GeminiError("server", f"هیچ‌یک از کلیدهای هوش مصنوعی پاسخ ندادند ({type(last_fb_err).__name__}).")

    if not key:
        return _try_non_gemini_fallbacks()

    level = (thinking or FEATURE_THINKING.get(feature) or "low").lower()
    if level not in THINKING_LEVELS:
        level = "low"
    payload = build_payload(messages, thinking=level,
                            max_output_tokens=max_output_tokens,
                            json_schema=json_schema)

    cache_key = ""
    if cache_ttl and cache_ttl > 0:
        cache_key = hashlib.sha256(
            json.dumps(payload, ensure_ascii=False, sort_keys=True).encode("utf-8")
        ).hexdigest()
        hit = _cache_get(cache_key)
        if hit:
            return hit

    url = f"{api_base()}/models/{MODEL}:generateContent"
    headers = _request_headers(key)
    attempts = max(0, int(retries)) + 1
    last_exc: GeminiError | None = None
    for attempt in range(attempts):
        _check_budget()  # هر تلاش واقعی سهمیه می‌سوزاند، نه فقط اولی
        try:
            resp = requests.post(url, json=payload, headers=headers,
                                 timeout=max(3.0, float(timeout)))
        except requests.Timeout as exc:
            last_exc = GeminiError(
                "timeout",
                "پاسخ هوش مصنوعی بیش از حد طول کشید؛ دوباره تلاش کن. 🙏")
            logger.warning("gemini %s timeout attempt %s/%s",
                           feature, attempt + 1, attempts)
            if attempt < attempts - 1:
                time.sleep(min(4.0, 0.8 * (2 ** attempt)))
                continue
            return _try_non_gemini_fallbacks(last_exc)
        except requests.RequestException as exc:
            last_exc = GeminiError(
                "network",
                "اتصال سرور به هوش مصنوعی برقرار نشد؛ چند لحظه بعد دوباره تلاش کن.")
            logger.warning("gemini %s network error attempt %s/%s: %s",
                           feature, attempt + 1, attempts, type(exc).__name__)
            if attempt < attempts - 1:
                time.sleep(min(4.0, 0.8 * (2 ** attempt)))
                continue
            return _try_non_gemini_fallbacks(last_exc)
        if resp.status_code >= 400:
            detail = ""
            try:
                err = (resp.json() or {}).get("error") or {}
                detail = _scrub(str(err.get("message") or err.get("status") or ""))
            except Exception:
                detail = _scrub((resp.text or "")[:200])
            last_exc = _persian_error(resp.status_code, detail)
            logger.warning("gemini %s HTTP %s attempt %s/%s: %s",
                           feature, resp.status_code, attempt + 1, attempts, detail[:160])
            if resp.status_code in (429, 500, 502, 503, 504) and attempt < attempts - 1:
                delay = min(4.0, 0.8 * (2 ** attempt))
                retry_after = _retry_after_seconds(resp)
                if retry_after is not None:
                    if retry_after > 10:
                        return _try_non_gemini_fallbacks(last_exc)
                    delay = max(delay, retry_after)
                time.sleep(delay)
                continue
            return _try_non_gemini_fallbacks(last_exc)
        try:
            body = resp.json()
        except ValueError as exc:
            raise GeminiError("bad_response",
                              "پاسخ نامعتبر از هوش مصنوعی دریافت شد؛ دوباره تلاش کن.") from exc
        result = _parse_response(body if isinstance(body, dict) else {})
        if cache_key:
            _cache_put(cache_key, result, float(cache_ttl))
        try:
            from backend.health_monitor import record_ok
            record_ok("ai_chat", detail=f"gemini / {MODEL}")
        except Exception:
            pass
        return result
    raise last_exc or GeminiError("server", "خطای سرویس هوش مصنوعی؛ دوباره تلاش کن.")


def _retry_after_seconds(resp) -> float | None:
    """Retry-After سرور (ثانیه) اگر عددی بود؛ وگرنه None."""
    try:
        raw = (resp.headers or {}).get("Retry-After")
        return max(0.0, float(raw)) if raw is not None else None
    except (TypeError, ValueError, AttributeError):
        return None


def parse_json_text(text: str):
    """JSON مدل را امن بیرون می‌کشد (فنس ``` و متن اضافه تحمل می‌شود).

    اسکن آکولادِ متوازن با درنظرگرفتن رشته‌ها — متن اضافهٔ بعد از JSON
    (حتی اگر خودش } داشته باشد) دیگر استخراج را خراب نمی‌کند.
    """
    raw = (text or "").strip()
    if raw.startswith("```"):
        raw = re.sub(r"^```[a-zA-Z]*\s*", "", raw)
        raw = re.sub(r"\s*```$", "", raw).strip()
    try:
        return json.loads(raw)
    except (json.JSONDecodeError, ValueError):
        pass
    for start, ch in enumerate(raw):
        if ch not in "{[":
            continue
        closer = "}" if ch == "{" else "]"
        depth, in_str, esc = 0, False, False
        for i in range(start, len(raw)):
            c = raw[i]
            if in_str:
                if esc:
                    esc = False
                elif c == "\\":
                    esc = True
                elif c == '"':
                    in_str = False
                continue
            if c == '"':
                in_str = True
            elif c == ch:
                depth += 1
            elif c == closer:
                depth -= 1
                if depth == 0:
                    try:
                        return json.loads(raw[start:i + 1])
                    except (json.JSONDecodeError, ValueError):
                        break
    return None


def generate_json(messages: list[dict], *, schema: dict, **kwargs):
    """generate با خروجی ساخت‌یافته؛ خروجی parse‌شده یا GeminiError."""
    result = generate(messages, json_schema=schema, **kwargs)
    if result.truncated:
        raise GeminiError("bad_response",
                          "پاسخ هوش مصنوعی ناقص ماند؛ دوباره تلاش کن.")
    data = parse_json_text(result.text)
    if data is None:
        raise GeminiError("bad_response", "پاسخ ساخت‌یافتهٔ هوش مصنوعی خوانا نبود؛ دوباره تلاش کن.")
    return data


@dataclass
class GeminiImageResult:
    data_url: str            # data:image/...;base64,... آمادهٔ ذخیره/نمایش آفلاین
    mime_type: str
    model: str = IMAGE_MODEL
    text: str = ""           # متن همراه احتمالی مدل


_IMAGE_MIMES = {"image/png": b"\x89PNG\r\n\x1a\n", "image/jpeg": b"\xff\xd8\xff"}
_MAX_IMAGE_BYTES = 8 * 1024 * 1024  # سقف ذخیرهٔ base64 در پیام چت


def _validate_image_bytes(mime: str, raw: bytes) -> str:
    """mime نرمال‌شده را برمی‌گرداند یا GeminiError؛ غیرتصویر/بزرگ رد می‌شود."""
    mime = (mime or "").strip().lower()
    if mime == "image/jpg":
        mime = "image/jpeg"
    if len(raw) > _MAX_IMAGE_BYTES:
        raise GeminiError("image_too_large",
                          "تصویر ساخته‌شده بیش از حد بزرگ بود و ذخیره نشد؛ دوباره تلاش کن. 🙏")
    if mime in _IMAGE_MIMES:
        if not raw.startswith(_IMAGE_MIMES[mime]):
            raise GeminiError("bad_response", "پاسخ تصویرساز معتبر نبود؛ دوباره تلاش کن.")
    elif mime == "image/webp":
        if not (raw[:4] == b"RIFF" and raw[8:12] == b"WEBP"):
            raise GeminiError("bad_response", "پاسخ تصویرساز معتبر نبود؛ دوباره تلاش کن.")
    elif mime == "image/gif":
        if not raw.startswith((b"GIF87a", b"GIF89a")):
            raise GeminiError("bad_response", "پاسخ تصویرساز معتبر نبود؛ دوباره تلاش کن.")
    else:
        raise GeminiError("bad_response", "پاسخ تصویرساز تصویر نبود؛ دوباره تلاش کن.")
    return mime


def generate_image(prompt: str, *, timeout: float = 90.0) -> GeminiImageResult:
    """ساخت شکل/تصویر آموزشی با ``gemini-2.5-flash-image`` از همان دروازه.

    همان کلید و همان مسیر (مستقیم/رله) مدل متنی؛ retry ندارد تا هزینهٔ
    تصویر دوبار نسوزد. خروجی فقط data-URL معتبرِ حداکثر ۸ مگابایت است.
    """
    key = api_key()
    if not key:
        raise GeminiError("not_configured", MSG_NO_KEY)
    text_prompt = " ".join(str(prompt or "").split())[:2000]
    if not text_prompt:
        raise GeminiError("bad_response", "برای ساخت تصویر، موضوع شکل را بنویس. 🦜")
    payload = {
        "contents": [{"role": "user", "parts": [{"text": text_prompt}]}],
        "generationConfig": {"responseModalities": ["TEXT", "IMAGE"]},
    }
    url = f"{api_base()}/models/{IMAGE_MODEL}:generateContent"
    _check_budget()
    try:
        resp = requests.post(url, json=payload, headers=_request_headers(key),
                             timeout=max(5.0, float(timeout)))
    except requests.Timeout as exc:
        logger.warning("gemini image timeout")
        raise GeminiError("timeout",
                          "ساخت تصویر بیش از حد طول کشید؛ دوباره تلاش کن. 🙏") from exc
    except requests.RequestException as exc:
        logger.warning("gemini image network error: %s", type(exc).__name__)
        raise GeminiError("network",
                          "اتصال سرور به تصویرساز برقرار نشد؛ چند لحظه بعد دوباره تلاش کن.") from exc
    if resp.status_code >= 400:
        detail = ""
        try:
            err = (resp.json() or {}).get("error") or {}
            detail = _scrub(str(err.get("message") or err.get("status") or ""))
        except Exception:
            detail = _scrub((resp.text or "")[:200])
        logger.warning("gemini image HTTP %s: %s", resp.status_code, detail[:160])
        raise _persian_error(resp.status_code, detail)
    try:
        body = resp.json()
    except ValueError as exc:
        raise GeminiError("bad_response",
                          "پاسخ نامعتبر از تصویرساز دریافت شد؛ دوباره تلاش کن.") from exc
    body = body if isinstance(body, dict) else {}
    if (body.get("promptFeedback") or {}).get("blockReason"):
        raise GeminiError("blocked", "این تصویر را نمی‌توانم بسازم؛ موضوع دیگری بگو. 🦜")
    candidates = body.get("candidates") or []
    cand = candidates[0] if candidates and isinstance(candidates[0], dict) else {}
    if str(cand.get("finishReason") or "").upper() in ("SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST"):
        raise GeminiError("blocked", "این تصویر را نمی‌توانم بسازم؛ موضوع دیگری بگو. 🦜")
    parts = ((cand.get("content") or {}).get("parts")) or []
    caption = "".join(str(p.get("text") or "") for p in parts if isinstance(p, dict)).strip()
    for part in parts:
        if not isinstance(part, dict):
            continue
        inline = part.get("inlineData") or part.get("inline_data") or {}
        if not isinstance(inline, dict) or not inline.get("data"):
            continue
        data = str(inline["data"]).strip()
        # سقف پیش از decode: base64 حدود ۴/۳ حجم خام است
        if len(data) > (_MAX_IMAGE_BYTES * 4 // 3) + 1024:
            raise GeminiError("image_too_large",
                              "تصویر ساخته‌شده بیش از حد بزرگ بود و ذخیره نشد؛ دوباره تلاش کن. 🙏")
        try:
            raw = base64.b64decode(data, validate=True)
        except Exception as exc:
            raise GeminiError("bad_response", "پاسخ تصویرساز معتبر نبود؛ دوباره تلاش کن.") from exc
        mime = _validate_image_bytes(
            str(inline.get("mimeType") or inline.get("mime_type") or ""), raw)
        return GeminiImageResult(
            data_url=f"data:{mime};base64,{base64.b64encode(raw).decode('ascii')}",
            mime_type=mime, text=caption[:500])
    raise GeminiError("bad_response", "تصویری از تصویرساز دریافت نشد؛ دوباره تلاش کن. 🦜")


def transcribe(blob: bytes, mime_type: str = "audio/webm", *,
               timeout: float = 25.0) -> str:
    """رونویسی صدای فارسی با همان مدل واحد (ورودی صوتی inline)."""
    messages = [{
        "role": "user",
        "content": [
            {"type": "text", "text": (
                "این صدای فارسی یک دانش‌آموز است. فقط همان‌طور که شنیده‌ای بنویس، "
                "بدون ترجمه، بدون توضیح و بدون علائم نقل‌قول. "
                "اگر صدا قابل‌فهم نیست، فقط بنویس: [نامفهوم]")},
            {"type": "inline_data", "mime_type": mime_type,
             "data": base64.b64encode(blob).decode("ascii")},
        ],
    }]
    result = generate(messages, feature="stt", max_output_tokens=400,
                      timeout=timeout, retries=0)
    text = " ".join(result.text.split()).strip()
    return "" if text == "[نامفهوم]" else text


def ping(timeout: float = 15.0) -> tuple[bool, str]:
    """تست زندهٔ ارزان برای پنل سلامت — (سالم؟، پیام فارسی)."""
    if not is_configured():
        return False, "کلید GEMINI_API_KEY روی سرور تنظیم نشده است."
    try:
        generate([{"role": "user", "content": "سلام"}],
                 feature="ping", max_output_tokens=16, timeout=timeout, retries=0)
        return True, f"Gemini ({MODEL}) پاسخ داد ✅"
    except GeminiError as exc:
        return False, exc.message_fa
