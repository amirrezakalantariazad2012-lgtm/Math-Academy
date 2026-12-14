"""Username validation — Latin only, no Persian/Arabic script."""
from __future__ import annotations

import re

_PERSIAN_ARABIC = re.compile(
    r"[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]"
)
_USERNAME_PATTERN = re.compile(r"^[a-zA-Z0-9_.-]{3,32}$")


def validate_username(username: str) -> tuple[bool, str]:
    raw = (username or "").strip()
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
    return True, ""


def is_admin_username(username: str) -> bool:
    from backend.database import get_admin_username

    return (username or "").strip().lower() == get_admin_username().lower()
