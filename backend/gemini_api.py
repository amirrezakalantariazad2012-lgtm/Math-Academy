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
خودش آن را می‌خواند؛ هیچ env اختصاصی دیگری برای AI لازم نیست.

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


def api_key() -> str:
    """تنها کلید AI برنامه — فقط از محیط، در لحظهٔ فراخوانی خوانده می‌شود."""
    return (os.environ.get("GEMINI_API_KEY") or "").strip()


def is_configured() -> bool:
    return bool(api_key())


def status() -> dict:
    """وضعیت عمومی AI — بدون هیچ نشانی از خود کلید."""
    return {
        "configured": is_configured(),
        "model": MODEL,
        "provider": "gemini",
        "provider_label": PROVIDER_LABEL,
        "key_source": "env" if is_configured() else "none",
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
    """پیام‌های سبک chat (system/user/assistant) → بدنهٔ generateContent."""
    system_texts: list[str] = []
    contents: list[dict] = []
    budget = _MAX_INPUT_CHARS
    for msg in messages or []:
        if not isinstance(msg, dict):
            continue
        role = str(msg.get("role") or "user").lower()
        content = msg.get("content")
        items = content if isinstance(content, list) else [content]
        parts: list[dict] = []
        for item in items:
            part = _part_from_content_item(item)
            if not part:
                continue
            if "text" in part:
                if budget <= 0:
                    continue
                part = {"text": part["text"][:budget]}
                budget -= len(part["text"])
            parts.append(part)
        if not parts:
            continue
        if role == "system":
            system_texts.extend(p["text"] for p in parts if "text" in p)
            # systemِ تصویری معنا ندارد؛ فقط متن نگه داشته می‌شود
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
    return GeminiResult(text=text, usage=usage if isinstance(usage, dict) else {})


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
    if not key:
        raise GeminiError("not_configured", MSG_NO_KEY)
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

    _check_budget()
    url = f"{API_BASE}/models/{MODEL}:generateContent"
    headers = {"Content-Type": "application/json", "x-goog-api-key": key}
    attempts = max(0, int(retries)) + 1
    last_exc: GeminiError | None = None
    for attempt in range(attempts):
        try:
            resp = requests.post(url, json=payload, headers=headers,
                                 timeout=max(3.0, float(timeout)))
        except requests.RequestException as exc:
            last_exc = GeminiError(
                "network",
                "اتصال سرور به هوش مصنوعی برقرار نشد؛ چند لحظه بعد دوباره تلاش کن.")
            logger.warning("gemini %s network error attempt %s/%s: %s",
                           feature, attempt + 1, attempts, type(exc).__name__)
            if attempt < attempts - 1:
                time.sleep(min(4.0, 0.8 * (2 ** attempt)))
                continue
            raise last_exc from exc
        if resp.status_code >= 400:
            detail = ""
            try:
                err = (resp.json() or {}).get("error") or {}
                detail = str(err.get("message") or err.get("status") or "")
            except Exception:
                detail = (resp.text or "")[:200]
            last_exc = _persian_error(resp.status_code, detail)
            logger.warning("gemini %s HTTP %s attempt %s/%s: %s",
                           feature, resp.status_code, attempt + 1, attempts, detail[:160])
            if resp.status_code in (429, 500, 502, 503, 504) and attempt < attempts - 1:
                time.sleep(min(4.0, 0.8 * (2 ** attempt)))
                continue
            raise last_exc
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


def parse_json_text(text: str):
    """JSON مدل را امن بیرون می‌کشد (فنس ``` و متن اضافه تحمل می‌شود)."""
    raw = (text or "").strip()
    if raw.startswith("```"):
        raw = re.sub(r"^```[a-zA-Z]*\s*", "", raw)
        raw = re.sub(r"\s*```$", "", raw).strip()
    try:
        return json.loads(raw)
    except (json.JSONDecodeError, ValueError):
        pass
    for opener, closer in (("{", "}"), ("[", "]")):
        start, end = raw.find(opener), raw.rfind(closer)
        if 0 <= start < end:
            try:
                return json.loads(raw[start:end + 1])
            except (json.JSONDecodeError, ValueError):
                continue
    return None


def generate_json(messages: list[dict], *, schema: dict, **kwargs):
    """generate با خروجی ساخت‌یافته؛ خروجی parse‌شده یا GeminiError."""
    result = generate(messages, json_schema=schema, **kwargs)
    data = parse_json_text(result.text)
    if data is None:
        raise GeminiError("bad_response", "پاسخ ساخت‌یافتهٔ هوش مصنوعی خوانا نبود؛ دوباره تلاش کن.")
    return data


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
