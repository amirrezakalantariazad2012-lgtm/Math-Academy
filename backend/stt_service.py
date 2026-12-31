"""تبدیل گفتار به متن (STT) سمت سرور برای میکروفون «طوطی دانا».

راند ۳: فقط همان مدل واحد Gemini از راه backend/gemini_api.py — هیچ
سرویس گفتاری دومی نیست. بدون کلید یا هنگام خطا ``ok=False`` برمی‌گردد
تا مرورگر به تشخیص صدای خودش برگردد. هیچ صدایی ذخیره نمی‌شود.
"""
from __future__ import annotations

import logging

from backend import gemini_api

logger = logging.getLogger(__name__)

MAX_AUDIO_BYTES = 4 * 1024 * 1024
STT_TIMEOUT_SEC = 25


def _guess_mime(filename: str, blob: bytes) -> str:
    name = (filename or "").lower()
    if name.endswith(".ogg") or name.endswith(".opus"):
        return "audio/ogg"
    if name.endswith(".mp3") or blob[:3] == b"ID3":
        return "audio/mpeg"
    if name.endswith(".wav"):
        return "audio/wav"
    if name.endswith(".m4a"):
        return "audio/mp4"
    return "audio/webm"


def transcribe(blob: bytes, filename: str = "speech.webm") -> dict:
    """برمی‌گرداند: {"ok", "text", "provider", "model", "error"} — هرگز استثنا نمی‌دهد."""
    if not blob:
        return {"ok": False, "text": "", "error": "صدای خالی"}
    if len(blob) > MAX_AUDIO_BYTES:
        return {"ok": False, "text": "", "error": "صدای ضبط‌شده بیش از حد بلند است"}
    if not gemini_api.is_configured():
        return {"ok": False, "text": "", "error": "کلید هوش مصنوعی تنظیم نشده است"}
    try:
        text = gemini_api.transcribe(blob, _guess_mime(filename, blob),
                                     timeout=STT_TIMEOUT_SEC)
    except gemini_api.GeminiError as exc:
        logger.info("STT unavailable (%s); browser fallback", exc.kind)
        return {"ok": False, "text": "", "error": exc.message_fa,
                "provider": "gemini", "model": gemini_api.MODEL}
    except Exception:
        logger.exception("STT unexpected failure; browser fallback")
        return {"ok": False, "text": "", "error": "تشخیص گفتار در دسترس نیست"}
    if not text:
        return {"ok": False, "text": "", "error": "صدا قابل‌فهم نبود",
                "provider": "gemini", "model": gemini_api.MODEL}
    return {"ok": True, "text": text, "provider": "gemini", "model": gemini_api.MODEL}
