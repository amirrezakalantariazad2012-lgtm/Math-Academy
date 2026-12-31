"""Shared validation for user-uploaded files (task attachments, student submissions).

هدف: هیچ فایلی بدون بررسی حجم، پسوند و امضای باینری روی دیسک ذخیره نشود و
نام فایل سمت سرور همیشه تصادفی (UUID) باشد — نام کلاینت فقط به‌صورت «نام نمایشی
ASCII» نگه داشته می‌شود.
"""
from __future__ import annotations

import os
import re
import unicodedata

_TEHRAN_OFFSET_SECONDS = 3 * 3600 + 30 * 60

# پسوندهای مجاز (حروف کوچک)
ALLOWED_TASK_EXTS: frozenset[str] = frozenset({"pdf", "png", "jpg", "jpeg", "webp", "heic", "doc", "docx", "zip"})
IMAGE_EXTS: frozenset[str] = frozenset({"png", "jpg", "jpeg", "webp", "heic"})
# انواعی که مرورگر می‌تواند با امنیت inline نشان دهد (بقیه → attachment)
INLINE_EXTS: frozenset[str] = frozenset({"pdf", "png", "jpg", "jpeg", "webp"})

_EXT_LABEL = "PDF، PNG، JPG، WEBP، HEIC، DOC، DOCX یا ZIP"

CONTENT_TYPES: dict[str, str] = {
    "pdf": "application/pdf",
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "webp": "image/webp",
    "heic": "image/heic",
    "doc": "application/msword",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "zip": "application/zip",
}

_HEIF_BRANDS = (b"heic", b"heix", b"hevc", b"hevx", b"heim", b"heis", b"hevm", b"hevs", b"mif1", b"msf1", b"avif")

_SAFE_STORED_RE = re.compile(r"^[0-9a-f]{32}\.(pdf|png|jpg|jpeg|webp|heic|doc|docx|zip)$")
# قالب قدیمی (قبل از این تغییرات): <12hex>_<secure_filename>
_LEGACY_STORED_RE = re.compile(r"^[0-9a-f]{12}_[A-Za-z0-9_.\-]{1,200}$")
_ASCII_NAME_RE = re.compile(r"[^A-Za-z0-9._\-]+")


class UploadError(ValueError):
    """خطای اعتبارسنجی فایل — متن آن مستقیم به کاربر نشان داده می‌شود."""


def sniff_image_ext(head: bytes) -> str | None:
    """پسوند واقعی تصویر را از بایت‌های ابتدای فایل تشخیص می‌دهد (یا None)."""
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if head.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "webp"
    if head[4:8] == b"ftyp" and head[8:12] in _HEIF_BRANDS:
        return "heic"
    return None


def _container_ok(ext: str, head: bytes) -> bool:
    """بررسی سبک ظرفِ فایل‌های غیرتصویری (PDF/ZIP/DOC) برای جلوگیری از تغییر پسوند."""
    if ext == "pdf":
        return head.startswith(b"%PDF-")
    if ext in ("zip", "docx"):
        return head[:4] in (b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08")
    if ext == "doc":
        return head[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
    return True


def split_extension(filename: str) -> str:
    base = os.path.basename(str(filename or "").strip())
    _, dot, ext = base.rpartition(".")
    return ext.lower() if dot else ""


def ascii_display_name(filename: str, fallback: str = "file", limit: int = 120) -> str:
    """نام نمایشی امن: فقط حروف/ارقام لاتین و . _ - ؛ بقیهٔ نویسه‌ها با _ جایگزین می‌شوند."""
    base = os.path.basename(str(filename or "").strip())
    base = unicodedata.normalize("NFKD", base).encode("ascii", "ignore").decode("ascii")
    base = _ASCII_NAME_RE.sub("_", base).strip("._")
    if not base or base == "_":
        return fallback
    return base[:limit]


def read_upload(f, *, max_bytes: int, allowed: frozenset[str] = ALLOWED_TASK_EXTS,
                label: str = "فایل") -> tuple[bytes, str, str]:
    """فایل را تا سقف max_bytes می‌خواند و حجم/پسوند/امضا را بررسی می‌کند.

    خروجی: (محتوا, پسوند ذخیره‌سازی, نام نمایشی ASCII)
    """
    if f is None or not getattr(f, "filename", ""):
        raise UploadError("هیچ فایلی انتخاب نشده است")

    display = ascii_display_name(f.filename, fallback="file")
    ext = split_extension(f.filename)
    if ext == "jpeg":
        ext = "jpg"
    if ext not in allowed:
        raise UploadError(f"قالب فایل مجاز نیست؛ فقط {_EXT_LABEL} قابل ارسال است")

    chunks: list[bytes] = []
    total = 0
    limit = max_bytes + 1
    while True:
        chunk = f.stream.read(256 * 1024) if hasattr(f, "stream") else f.read(256 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > limit:
            raise UploadError(_too_big_msg(max_bytes))
        chunks.append(chunk)
    data = b"".join(chunks)
    if not data:
        raise UploadError("فایل خالی است")
    if len(data) > max_bytes:
        raise UploadError(_too_big_msg(max_bytes))

    head = data[:16]
    if ext in IMAGE_EXTS:
        real = sniff_image_ext(head)
        if real is None:
            raise UploadError("محتوای فایل با پسوند تصویری آن هم‌خوان نیست؛ فایل سالم نیست")
        if real != ext:
            # jpg/jpeg یکی هستند؛ در بقیهٔ موارد پسوند واقعیِ فایل ذخیره می‌شود
            if {real, ext} != {"jpg", "jpeg"}:
                ext = real
    elif not _container_ok(ext, head):
        raise UploadError("محتوای فایل با پسوند آن هم‌خوان نیست؛ فایل سالم نیست")

    if ext not in allowed:
        raise UploadError(f"قالب فایل مجاز نیست؛ فقط {_EXT_LABEL} قابل ارسال است")
    return data, ext, display


def _too_big_msg(max_bytes: int) -> str:
    mb = max(1, int(round(max_bytes / (1024 * 1024))))
    return f"حجم فایل بیش از حد مجاز است (حداکثر {mb} مگابایت)"


def is_safe_stored_name(name: str) -> bool:
    """نام فایل ذخیره‌شده روی دیسک باید فقط UUID + پسوند باشد."""
    return bool(_SAFE_STORED_RE.match(str(name or "")))


def is_legacy_stored_name(name: str) -> bool:
    return bool(_LEGACY_STORED_RE.match(str(name or "")))


def safe_basename(name: str) -> str:
    return os.path.basename(str(name or "").strip())


def storage_basename(ext: str) -> str:
    import uuid

    return f"{uuid.uuid4().hex}.{ext}"


def build_file_response(path: str, stored_name: str, display_name: str):
    """پاسخ دانلود امن: Content-Type از پسوند ذخیره‌شده، nosniff و Content-Disposition."""
    from flask import send_file

    ext = split_extension(stored_name)
    ctype = CONTENT_TYPES.get(ext, "application/octet-stream")
    inline = ext in INLINE_EXTS
    download = display_name if (display_name and _ASCII_NAME_RE.sub("_", display_name) == display_name) else "file"
    if split_extension(download) != ext:
        download = f"{download.rsplit('.', 1)[0] if '.' in download else download}.{ext}"
    resp = send_file(
        path,
        mimetype=ctype,
        as_attachment=not inline,
        download_name=download,
        conditional=False,
        max_age=0,
    )
    resp.headers["Content-Type"] = ctype
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Content-Disposition"] = (
        f"{'inline' if inline else 'attachment'}; filename=\"{download}\""
    )
    resp.headers["Cache-Control"] = "private, no-store"
    # R5: user files render in a sandbox — a polyglot PDF/HTML must never
    # execute script in the app origin (after_request preserves this CSP).
    resp.headers["Content-Security-Policy"] = "default-src 'none'; sandbox"
    return resp


def tehran_today_str() -> str:
    """تاریخ امروز به میلادی (yyyy-mm-dd) با منطقهٔ زمانی ایران (UTC+3:30، بدون ساعت تابستانی)."""
    from datetime import datetime, timedelta, timezone

    return datetime.now(timezone(timedelta(seconds=_TEHRAN_OFFSET_SECONDS))).strftime("%Y-%m-%d")


ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
