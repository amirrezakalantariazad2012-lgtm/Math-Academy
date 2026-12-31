"""Username and fullname validation & sanitization rules."""
from __future__ import annotations

import re

_PERSIAN_ARABIC = re.compile(
    r"[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]"
)
_USERNAME_PATTERN = re.compile(r"^[a-zA-Z0-9_.-]{3,32}$")
_FA_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")

RESERVED_USERNAMES = frozenset({
    "admin", "administrator", "root", "guest", "teacher", "moderator",
    "مدیر", "معلم", "مهمان",
})

_CTRL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]")
_BIDI_CONTROLS_RE = re.compile(r"[\u202a-\u202e\u2066-\u2069]")
_ZERO_WIDTH_RE = re.compile(r"[\u200b\u200d\ufeff]")
_INVISIBLE_PROMPT_RE = re.compile(r"[\u200b\u200d\u200e\u200f\ufeff\u202a-\u202e\u2066-\u2069]")
_FULLWIDTH_BRACKETS_TRANS = str.maketrans("\uff1c\uff1e\uff3b\uff3d", "<>[]")
_FORBIDDEN_FULLNAME_CHARS_RE = re.compile(r"[<>\"'`${}\uff1c\uff1e\uff3b\uff3d]|\[\[|\]\]")
_PROMPT_INJECTION_RE = re.compile(
    r"(?:ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?|"
    r"disregard\s+(?:all\s+)?(?:previous|prior)|"
    r"forget\s+everything|"
    r"override\s+(?:all\s+|previous\s+|prior\s+)?instructions?|"
    r"new\s+instructions?\s*:|"
    r"(?:^|\s)(?:system|assistant|developer)\s*:|"
    r"\[/?inst\]|<\|/?(?:im_start|im_end|system|user|assistant)\|>|"
    r"\[\[(?:action|nav|card|proof)\s*:|"
    r"(?:دستورات|دستورهای|قوانین)\s+(?:قبلی|پیشین)\s+را\s+(?:نادیده\s+بگیر|فراموش\s+کن)|"
    r"نقش\s+سیستم)",
    re.IGNORECASE,
)


def normalize_username(raw) -> str:
    return str(raw or "").strip().replace("\u200c", "").translate(_FA_DIGITS)


def validate_username(username: str, *, check_reserved: bool = False) -> tuple[bool, str]:
    raw = normalize_username(username)
    if not raw:
        return False, "نام کاربری الزامی است"
    if _PERSIAN_ARABIC.search(raw):
        return False, "نام کاربری باید انگلیسی باشد (فقط حروف لاتین، اعداد و _)"
    if " " in raw:
        return False, "نام کاربری نباید فاصله داشته باشد"
    if not _USERNAME_PATTERN.match(raw):
        return (
            False,
            "نام کاربری فقط حروف انگلیسی، اعداد، نقطه، خط تیره و _ مجاز است (۳ تا ۳۲ کاراکتر)",
        )
    if check_reserved and (raw.lower() in RESERVED_USERNAMES or is_admin_username(raw)):
        return False, "این نام کاربری رزرو شده است؛ نام دیگری انتخاب کنید"
    return True, ""


def validate_fullname(raw) -> tuple[str | None, str | None]:
    """Validate and clean user fullname against HTML/LaTeX/prompt injection.

    Returns (cleaned_fullname, error_message).
    """
    text = str(raw or "")
    if "\n" in text or "\r" in text or _CTRL_CHARS_RE.search(text) or _BIDI_CONTROLS_RE.search(text):
        return None, "نام و نام خانوادگی نمی‌تواند شامل سرخط یا کاراکتر کنترلی باشد"
    text = _ZERO_WIDTH_RE.sub("", text)
    cleaned = re.sub(r"\s+", " ", text).strip()
    if not cleaned:
        return None, "نام و نام خانوادگی الزامی است"
    if len(cleaned) < 2:
        return None, "نام و نام خانوادگی باید حداقل ۲ کاراکتر باشد"
    if len(cleaned) > 80:
        return None, "نام و نام خانوادگی نباید بیشتر از ۸۰ کاراکتر باشد"
    if _FORBIDDEN_FULLNAME_CHARS_RE.search(cleaned):
        return None, "نام و نام خانوادگی شامل کاراکترهای غیرمجاز است"
    probe = re.sub(r"[\u200c\u200e\u200f]", "", cleaned)
    if _PROMPT_INJECTION_RE.search(cleaned) or _PROMPT_INJECTION_RE.search(probe):
        return None, "نام و نام خانوادگی معتبر نیست"
    return cleaned, None


def safe_prompt_name(raw, default: str = "دانش‌آموز") -> str:
    """Sanitize a stored display name before injecting it into any AI prompt."""
    s = str(raw or "")
    s = _CTRL_CHARS_RE.sub(" ", s)
    s = _INVISIBLE_PROMPT_RE.sub("", s)
    s = s.translate(_FULLWIDTH_BRACKETS_TRANS)
    s = re.sub(r"<[^>]*>?", "", s)
    s = re.sub(r"\[\[[^\]]*\]\]", "", s)
    s = _PROMPT_INJECTION_RE.sub("", s)
    s = re.sub(r"[<>\"'`${}\[\]\\|*~#\uff1c\uff1e\uff3b\uff3d]", "", s)
    s = re.sub(r"\s+", " ", s).strip()[:40]
    return s or default


def is_admin_username(username: str) -> bool:
    from backend.database import get_admin_username

    return (username or "").strip().lower() == get_admin_username().lower()
