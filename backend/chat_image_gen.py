"""ساخت شکل/تصویر آموزشی در چت با gemini-2.5-flash-image (راند ۵).

بازگردانی ``chat_image_gen`` قدیمی روی دروازهٔ واحد فعلی: همان کلید و
همان مسیر مستقیم/رلهٔ ``backend/gemini_api.py`` — نه OpenRouter و نه
کانفیگ جدا. سهمیه (روزی ۵ تصویر هر دستگاه، روز تهران) در
``chat_image_limits`` رزرو می‌شود و اگر ساخت شکست خورد آزاد می‌شود.
خروجی data-URL حداکثر ۸ مگابایت است تا داخل خود پیام ذخیره و آفلاین
هم نمایش داده شود؛ تصویر بزرگ‌تر/غیرتصویر در دروازه رد می‌شود.
"""
from __future__ import annotations

import logging

from backend.chat_image_limits import (
    get_image_usage,
    release_image_slot,
    try_reserve_image_slot,
)
from backend.gemini_api import IMAGE_MODEL, GeminiError, generate_image

logger = logging.getLogger("chat.image_gen")

_MAX_TOPIC_LEN = 600


def build_image_prompt(topic: str, *, pending_context: str | None = None) -> str:
    """پرامپت شکل آموزشی؛ متن داخل تصویر فقط عدد/نماد/برچسب کوتاه لاتین."""
    subject = " ".join(str(topic or "").split())[:_MAX_TOPIC_LEN]
    context = " ".join(str(pending_context or "").split())[:300]
    if context and context not in subject:
        subject = f"{context} — {subject}" if subject else context
    return (
        "Create ONE clean educational math figure for a school student "
        f"(grades 7-9) about: {subject}. "
        "White background, clear bold lines, simple geometric shapes, axes "
        "or diagrams as needed, generous spacing, no clutter. "
        "Use only numbers, math symbols and short Latin labels (A, B, x, y) "
        "inside the image; do NOT put Persian, Arabic or long sentence "
        "text in the image. Make every label large and legible."
    )


def generate_chat_image(user_id: int, device_id: str | None, topic: str,
                        *, pending_context: str | None = None) -> dict:
    """تلاش ساخت تصویر با سهمیه. همیشه dict برمی‌گرداند، exception نه.

    موفق: ``{ok, data_url, image_model, image_usage}``
    ناموفق: ``{ok: False, error (فارسی), error_kind, image_usage}``
    که error_kind یکی از quota|not_configured|timeout|network|blocked|
    image_too_large|bad_response|auth|server است تا فرانت حالت درست
    (سقف تمام‌شده/خطا/دوباره تلاش) را نشان دهد.
    """
    allowed, quota_msg, reservation_id = try_reserve_image_slot(user_id, device_id)
    if not allowed:
        return {"ok": False, "error": quota_msg, "error_kind": "quota",
                "image_usage": get_image_usage(user_id, device_id)}
    try:
        result = generate_image(build_image_prompt(topic, pending_context=pending_context))
    except GeminiError as exc:
        release_image_slot(reservation_id)
        logger.warning("chat image failed kind=%s", exc.kind)
        return {"ok": False, "error": exc.message_fa, "error_kind": exc.kind,
                "image_usage": get_image_usage(user_id, device_id)}
    except Exception:
        release_image_slot(reservation_id)
        logger.exception("chat image generation crashed")
        return {"ok": False,
                "error": "ساخت تصویر ناموفق بود؛ چند لحظه بعد دوباره تلاش کن. 🦜",
                "error_kind": "server",
                "image_usage": get_image_usage(user_id, device_id)}
    return {"ok": True, "data_url": result.data_url, "mime_type": result.mime_type,
            "caption": result.text, "image_model": IMAGE_MODEL,
            "image_usage": get_image_usage(user_id, device_id)}
