"""Math illustration images — via OpenRouter image model (راند ۱۱).

راند ۱۷: چتِ اصلی به RunInfra منتقل شد؛ اما مدلِ تصویرساز روی RunInfra
وجود ندارد — پس «فقط ساختِ تصویر» همچنان از OpenRouter با کانفیگِ جدا
(get_openrouter_config) می‌رود. اگر OpenRouter در دسترس نبود، فقط همین
قابلیت با پیام مناسب خطا می‌دهد و به چت اصلی آسیبی نمی‌زند."""
from __future__ import annotations

import base64
import json
import logging
import re
import ipaddress
import socket
import urllib.error
import urllib.parse
import urllib.request

from backend.chat_ai import (
    get_openrouter_config,
    _persian_ai_error,
    _ai_chat,
    _api_post_json,
    _exc_detail,
    REQUEST_TIMEOUT_SEC,
)
from backend.chat_image_limits import IMAGE_MODEL_ID

logger = logging.getLogger("chat.image_gen")


def _is_safe_public_https_url(url: str) -> bool:
    """SSRF guard: only https URLs resolving to public IPs may be fetched."""
    try:
        parts = urllib.parse.urlparse(url)
        if parts.scheme != "https" or not parts.hostname:
            return False
        host = parts.hostname.lower()
        if host in {"localhost"} or host.endswith(".local"):
            return False
        infos = socket.getaddrinfo(host, 443, proto=socket.IPPROTO_TCP)
        for info in infos:
            ip = ipaddress.ip_address(info[4][0])
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
                return False
        return bool(infos)
    except Exception:
        return False

_MAX_PROMPT_LEN = 800
# Embed downloaded images up to this size as base64 data URLs so they always
# render in the chat and persist offline (z-image PNGs are typically ~1.5MB).
_MAX_EMBED_BYTES = 8_000_000


def _validate_image_model(model: str) -> None:
    if model != IMAGE_MODEL_ID:
        raise ValueError(f"فقط مدل {IMAGE_MODEL_ID} مجاز است.")


def _pick_image_value(item: dict) -> tuple[str | None, str | None]:
    """Return (kind, value) from common OpenAI-compatible image response shapes."""
    if not isinstance(item, dict):
        return None, None
    for key in ("b64_json", "base64", "image_base64"):
        value = item.get(key)
        if value:
            return "base64", str(value)
    for key in ("url", "image_url", "output_url"):
        value = item.get(key)
        if isinstance(value, dict):
            value = value.get("url")
        if value:
            return "url", str(value)
    image = item.get("image")
    if isinstance(image, dict):
        return _pick_image_value(image)
    if isinstance(image, str) and image:
        return ("base64", image) if len(image) > 200 and not image.startswith("http") else ("url", image)
    return None, None


def _normalize_data_url(raw: str) -> str:
    value = (raw or "").strip()
    if value.startswith("data:image"):
        return value
    value = re.sub(r"\s+", "", value)
    return f"data:image/png;base64,{value}"


def build_image_prompt_from_context(
    history: list[dict],
    user_message: str,
    *,
    pending_context: str | None = None,
) -> str:
    """Craft a safe English visual prompt for z-image — NOT the user's raw text."""
    convo_lines = []
    for item in (history or [])[-8:]:
        role = item.get("role")
        content = (item.get("content") or "").strip()
        if role in ("user", "assistant") and content:
            label = "Student" if role == "user" else "Tutor"
            convo_lines.append(f"{label}: {content[:400]}")
    if pending_context:
        convo_lines.append(f"Visual topic: {pending_context[:400]}")
    convo_lines.append(f"Latest student message: {(user_message or '')[:300]}")
    context_block = "\n".join(convo_lines)

    system = (
        "You write concise English prompts for an educational math diagram generator. "
        "Output ONLY the prompt text, no quotes, no markdown. "
        "Describe a clear, labeled, school-friendly illustration for grade-8 math: "
        "simple shapes, axes, fractions, geometry, graphs — white background, clean lines, "
        "Use only numbers, math symbols, and short Latin labels like A, B, x, y. "
        "Do not put Persian, Arabic, or long sentence text inside the image."
    )
    user = (
        "Based on this tutoring conversation, write ONE image prompt (max 120 words):\n\n"
        f"{context_block}"
    )
    text, err, _model = _ai_chat([
        {"role": "system", "content": system},
        {"role": "user", "content": user},
    ])
    if err or not (text or "").strip():
        fallback = pending_context or user_message or "grade 8 math educational diagram"
        return (
            "Clean grade-8 math educational diagram about: "
            f"{fallback[:300]}. White background, clear geometry/graph shapes, "
            "numbers and math symbols only, no Persian or Arabic text in the image."
        )[:_MAX_PROMPT_LEN]
    cleaned = re.sub(r"^[\"'`]+|[\"'`]+$", "", text.strip())
    if "no Persian" not in cleaned and "Persian" not in cleaned:
        cleaned += " No Persian or Arabic text in the image; use only numbers, math symbols, and short Latin labels."
    return cleaned[:_MAX_PROMPT_LEN]


def generate_math_image(prompt: str) -> tuple[str | None, str | None]:
    """Generate image via OpenRouter (image-capable chat model).
    Returns (data_url_or_url, error_message). خروجی تصویر از chat/completions
    با modalities گرفته می‌شود (choices[0].message.images).
    راند ۱۷: کانفیگِ مستقل از چتِ اصلی (RunInfra)."""
    cfg = get_openrouter_config()
    if not cfg["configured"]:
        return None, "مدل ساخت تصویر پیکربندی نشده است."

    url = f"{cfg['api_base']}/chat/completions"
    clean_prompt = (
        (prompt or "").strip()
        + " No Persian or Arabic text in the image; use only numbers, math symbols, and short Latin labels."
    )[:_MAX_PROMPT_LEN]
    payload = {
        "model": IMAGE_MODEL_ID,
        "modalities": ["image", "text"],
        "messages": [
            {
                "role": "system",
                "content": (
                    "You are an educational math diagram illustrator. "
                    "Generate ONE clean school-friendly illustration for the request. "
                    "White background, clean lines, only numbers/math symbols/short Latin labels."
                ),
            },
            {"role": "user", "content": clean_prompt},
        ],
    }
    try:
        body = _api_post_json(
            url,
            payload,
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {cfg['api_key']}",
                "HTTP-Referer": "https://math-academy.local",
                "X-Title": "Math Academy Desktop",
            },
            timeout=max(REQUEST_TIMEOUT_SEC, 120),
        )
    except urllib.error.HTTPError as exc:
        detail = _exc_detail(exc)
        logger.warning("Image HTTP error %s: %s", exc.code, detail[:200])
        return None, _persian_ai_error(exc.code, detail)
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        detail = _exc_detail(exc)
        logger.warning("Image network error: %s", detail[:200])
        return None, _persian_ai_error(None, detail)
    except (json.JSONDecodeError, ValueError) as exc:
        logger.warning("Image response parse error: %s", exc)
        return None, _persian_ai_error(detail=str(exc))
    except Exception:
        logger.exception("Image generation failed")
        return None, "ساخت تصویر ناموفق بود. بعداً دوباره تلاش کنید."

    # شکل پاسخ OpenRouter: choices[0].message.images = [{image_url:{url}}]
    choice = (body.get("choices") or [{}])[0]
    msg = choice.get("message") or {}
    images = msg.get("images") or []
    if images:
        first = images[0]
        value = first.get("image_url", {}).get("url") if isinstance(first, dict) else None
        if value:
            if value.startswith(("data:image/png", "data:image/jpeg",
                                   "data:image/webp", "data:image/gif")):
                return value, None
            return _normalize_data_url(value), None

    # فالبک: شکل‌های رایج دیگر (data/images/output)
    data = body.get("data") or body.get("images") or body.get("output") or []
    if isinstance(data, dict):
        data = data.get("data") or data.get("images") or [data]
    if not data:
        kind, value = _pick_image_value(body)
        if kind == "base64" and value:
            return _normalize_data_url(value), None
        if kind == "url" and value:
            data = [{"url": value}]
        else:
            logger.warning("Image response without data: %s", str(body)[:300])
            return None, "تصویری از سرور دریافت نشد."

    if not isinstance(data, list):
        return None, "تصویری از سرور دریافت نشد."

    item = data[0]
    kind, value = _pick_image_value(item)
    if kind == "base64" and value:
        return _normalize_data_url(value), None

    img_url = value if kind == "url" else None
    if not img_url:
        logger.warning("Image response item without url/base64: %s", str(item)[:300])
        return None, "آدرس تصویر دریافت نشد."

    if not _is_safe_public_https_url(img_url):
        logger.warning("Blocked non-public image URL (SSRF guard)")
        return None, "آدرس تصویر معتبر نیست."
    class _SafeRedirect(urllib.request.HTTPRedirectHandler):
        # Redirect targets get the same SSRF check as the original URL.
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            if not _is_safe_public_https_url(newurl):
                raise urllib.error.URLError("blocked redirect to non-public URL")
            return super().redirect_request(req, fp, code, msg, headers, newurl)

    try:
        dl = urllib.request.build_opener(_SafeRedirect).open(img_url, timeout=60)
        img_bytes = dl.read(_MAX_EMBED_BYTES + 1)
        ctype = (dl.headers.get("Content-Type") or "").lower()
        # Embed as base64 data URL so the image always renders in the chat
        # (webview may fail to load the remote host, and links can expire).
        if len(img_bytes) > _MAX_EMBED_BYTES:
            return img_url, None
        # Only embed bytes that really are an image (magic bytes), never
        # arbitrary provider-returned content relabelled as image/png.
        from backend.upload_guard import sniff_image_ext
        if sniff_image_ext(img_bytes[:16]) is None:
            logger.warning("Downloaded image bytes failed magic check; returning URL")
            return img_url, None
        b64 = base64.b64encode(img_bytes).decode("ascii")
        mime = "image/png"
        if "jpeg" in ctype or "jpg" in ctype or img_url.lower().endswith((".jpg", ".jpeg")):
            mime = "image/jpeg"
        elif "webp" in ctype or img_url.lower().endswith(".webp"):
            mime = "image/webp"
        return f"data:{mime};base64,{b64}", None
    except Exception:
        logger.warning("Image download/embed failed, returning remote URL")
        return img_url, None
