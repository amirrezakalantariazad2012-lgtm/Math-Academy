"""راند ۵۷ — تبدیل گفتار به متن (STT) سمت سرور برای میکروفون «طوطیِ دانا».

قبلاً میکروفونِ بخش زنده فقط از SpeechRecognition مرورگر استفاده می‌کرد که در
خیلی از مرورگرها (فایرفاکس، و برخی کروم‌های منطقه‌بسته) کار نمی‌کند. این ماژول
صدای ضبط‌شده (webm/opus) را به ارائه‌دهندهٔ فعال AI می‌فرستد:

  ۱) Google AI Studio  → مدل چندوجهیِ فعال با ورودی صوت (inline_data)
  ۲) GapGPT / RunInfra → مسیر سازگار با OpenAI  `{api_base}/audio/transcriptions`
  ۳) در دسترس نبودن هیچ‌کدام → `ok=False` و مرورگر به تشخیص خودش برمی‌گردد

هیچ صدایی ذخیره نمی‌شود؛ فقط متن برگشتی به فراخوان روت داده می‌شود.
"""

from __future__ import annotations

import json
import logging
import os
import socket
import urllib.error
import urllib.request
import uuid

logger = logging.getLogger(__name__)

MAX_AUDIO_BYTES = 4 * 1024 * 1024          # ۲۰ ثانیه webm خیلی کوچک‌تر از این است
STT_TIMEOUT_SEC = 20

_STT_INSTRUCTION = (
    "این صدای فارسی یک دانش‌آموز است. فقط همین‌طور که شنیده‌ای بنویس، "
    "بدون ترجمه، بدون توضیح و بدون علائم نقل‌قول. اگر صدا قابل‌فهم نیست، "
    "رشتهٔ خالی برگردان."
)


def _proxy_for(url: str) -> str | None:
    """پروکسی برای دامنه‌های AI (همان قاعدهٔ chat_ai._api_post_json — راند ۵۷)."""
    proxy_url = (os.environ.get("AI_PROXY_URL") or "").strip()
    # راند ۶۰: فقط googleapis (runinfra حذف شد)؛ رلهٔ Worker (GEMINI_API_BASE)
    # خودش از Cloudflare می‌آید و پروکسی لازم ندارد.
    if proxy_url and "googleapis.com" in url:
        return proxy_url
    return None


def _relay_secret(url: str) -> dict:
    """راند ۶۰: هدر رمز رلهٔ Worker — اگر GEMINI_RELAY_SECRET ست شده باشد
    و درخواست از رله برود (نه مستقیم googleapis) اضافه می‌شود."""
    secret = (os.environ.get("GEMINI_RELAY_SECRET") or "").strip()
    if secret and "googleapis.com" not in url:
        return {"X-Relay-Secret": secret}
    return {}


def _guess_mime(filename: str, blob: bytes) -> str:
    name = (filename or "").lower()
    if name.endswith(".webm") or blob[:4] == b"\x1a\x45\xdf\xa3":
        return "audio/webm"
    if name.endswith(".ogg") or name.endswith(".opus"):
        return "audio/ogg"
    if name.endswith(".mp3") or blob[:3] == b"ID3":
        return "audio/mpeg"
    if name.endswith(".wav"):
        return "audio/wav"
    if name.endswith(".m4a"):
        return "audio/mp4"
    return "audio/webm"


def _clean(text: str) -> str:
    return " ".join(str(text or "").split()).strip()


def _google_transcribe(api_key: str, api_base: str, model: str, blob: bytes, mime: str) -> str | None:
    """Google AI Studio (REST مستقیم) — مدل چندوجهیِ فعال، صوت به‌صورت inline_data."""
    base = (api_base or "").rstrip("/")
    # api_base کانفیگ به شکل OpenAI- سازگار است («…/v1beta/openai»)؛ REST بومی مسیر دیگری دارد
    if "/openai" in base:
        base = base.split("/openai", 1)[0]
    elif not base.endswith("/v1beta"):
        base = base + "/v1beta"
    url = f"{base}/models/{model}:generateContent"
    payload = {
        "contents": [{
            "role": "user",
            "parts": [
                {"text": _STT_INSTRUCTION},
                {"inline_data": {"mime_type": mime, "data": _b64(blob)}},
            ],
        }],
        "generationConfig": {"temperature": 0, "maxOutputTokens": 400},
    }
    req = urllib.request.Request(
        f"{url}?key={api_key}",
        data=json.dumps(payload).encode("utf-8"),
        headers={**_relay_secret(url), "Content-Type": "application/json", "x-goog-api-client": "smart-math/57", "User-Agent": "Mozilla/5.0 (compatible; SmartMathAcademy/1.0)"},
        method="POST",
    )
    proxy = _proxy_for(url)
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({"http": proxy, "https": proxy})
    ) if proxy else urllib.request.build_opener()
    with opener.open(req, timeout=STT_TIMEOUT_SEC) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    parts = (((data.get("candidates") or [{}])[0].get("content") or {}).get("parts")) or []
    return _clean("".join(str(p.get("text") or "") for p in parts)) or None


def _openai_transcribe(api_key: str, api_base: str, model: str, blob: bytes, mime: str,
                       filename: str) -> str | None:
    """مسیر سازگار با OpenAI: multipart به `{api_base}/audio/transcriptions`."""
    boundary = "----smartmath" + uuid.uuid4().hex
    field_name = "file"
    fn = (filename or "speech.webm").replace('"', "")
    body = bytearray()
    body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"model\"\r\n\r\n{model}\r\n".encode()
    body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"response_format\"\r\n\r\njson\r\n".encode()
    body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"language\"\r\n\r\nfa\r\n".encode()
    body += (
        f"--{boundary}\r\nContent-Disposition: form-data; name=\"{field_name}\"; "
        f"filename=\"{fn}\"\r\nContent-Type: {mime}\r\n\r\n"
    ).encode() + blob + f"\r\n--{boundary}--\r\n".encode()
    req = urllib.request.Request(
        f"{api_base.rstrip('/')}/audio/transcriptions",
        data=bytes(body),
        headers={**_relay_secret(api_base), "User-Agent": "Mozilla/5.0 (compatible; SmartMathAcademy/1.0)", "Authorization": f"Bearer {api_key}", "Content-Type": f"multipart/form-data; boundary={boundary}"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=STT_TIMEOUT_SEC) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return _clean(data.get("text")) or None


def _b64(blob: bytes) -> str:
    import base64
    return base64.b64encode(blob).decode("ascii")


def transcribe(blob: bytes, filename: str = "speech.webm") -> dict:
    """برمی‌گرداند: {"ok", "text", "provider", "model", "error"} — هرگز استثنا نمی‌دهد."""
    if not blob:
        return {"ok": False, "text": "", "error": "صدای خالی"}
    if len(blob) > MAX_AUDIO_BYTES:
        return {"ok": False, "text": "", "error": "صدای ضبط‌شده بیش از حد بلند است"}

    from backend.chat_ai import get_chat_config

    cfg = get_chat_config()
    if not cfg.get("configured"):
        return {"ok": False, "text": "", "error": "کلید هوش مصنوعی ثبت نشده است"}

    provider = cfg.get("provider") or "runinfra"
    model = (os.environ.get("STT_MODEL") or cfg.get("model") or "").strip()
    mime = _guess_mime(filename, blob)
    errors: list[str] = []

    if provider == "google_ai_studio":
        try:
            text = _google_transcribe(cfg["api_key"], cfg["api_base"], model, blob, mime)
            if text:
                return {"ok": True, "text": text, "provider": provider, "model": model}
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, socket.timeout, OSError,
                ValueError) as exc:
            errors.append(f"google:{getattr(exc, 'code', type(exc).__name__)}")

    # GapGPT / RunInfra / هر ارائه‌دهندهٔ سازگار با OpenAI
    try:
        text = _openai_transcribe(cfg["api_key"], cfg["api_base"], model, blob, mime, filename)
        if text:
            return {"ok": True, "text": text, "provider": provider, "model": model}
    except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, socket.timeout, OSError,
            ValueError) as exc:
        errors.append(f"openai_compat:{getattr(exc, 'code', type(exc).__name__)}")

    # مدلی که کاربر انتخاب کرده شاید صوت نپذیرد؛ یک‌بار با مدل گفتاریِ ثابت امتحان کن
    speech_model = (os.environ.get("STT_FALLBACK_MODEL") or "whisper-1").strip()
    if speech_model and speech_model != model:
        try:
            text = _openai_transcribe(cfg["api_key"], cfg["api_base"], speech_model, blob, mime, filename)
            if text:
                return {"ok": True, "text": text, "provider": provider, "model": speech_model}
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError, socket.timeout, OSError,
                ValueError) as exc:
            errors.append(f"fallback:{getattr(exc, 'code', type(exc).__name__)}")

    logger.info("STT unavailable via %s (%s); browser fallback", provider, ", ".join(errors))
    return {"ok": False, "text": "", "error": "، ".join(errors) or "در دسترس نیست", "provider": provider}
