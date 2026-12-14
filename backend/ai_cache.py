# -*- coding: utf-8 -*-
"""راند ۴۰ — کش پاسخ‌های AI (per grade + question)
=====================================================================
سؤال‌های تکراری (مثلاً یک مسئلهٔ مشهور که چند دانش‌آموز می‌پرسد) نباید
هر بار توکن بسوزانند. این کش در حافظه است؛ کلید = (نوع درخواست، پایه،
هشِ متن نرمال‌شده). TTL پیش‌فرض ۶ ساعت، LRU ۲۵۶.

قانون: کلید همیشه شامل پایه است (Grade-Aware — مثل solver_cache).
"""
from __future__ import annotations

import hashlib
import re
import time
from collections import OrderedDict

_MAX_ENTRIES = 256
_TTL_SEC = 6 * 3600

_CACHE: "OrderedDict[str, tuple[float, dict]]" = OrderedDict()


def _norm_text(text: str) -> str:
    s = str(text or "")
    s = s.translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "0123456789" * 2))
    s = re.sub(r"[\u200c\s]+", " ", s).strip().lower()
    return s


def cache_key(kind: str, grade: str | None, text: str) -> str:
    g = str(grade or "-")
    h = hashlib.sha256(_norm_text(text).encode("utf-8")).hexdigest()[:24]
    return f"{kind}|{g}|{h}"


def get(key: str) -> dict | None:
    ent = _CACHE.get(key)
    if not ent:
        return None
    ts, val = ent
    if time.time() - ts > _TTL_SEC:
        _CACHE.pop(key, None)
        return None
    _CACHE.move_to_end(key)
    return val


def put(key: str, value: dict) -> None:
    try:
        _CACHE[key] = (time.time(), value)
        _CACHE.move_to_end(key)
        while len(_CACHE) > _MAX_ENTRIES:
            _CACHE.popitem(last=False)
    except Exception:
        pass


def stats() -> dict:
    return {"entries": len(_CACHE), "ttl_sec": _TTL_SEC, "max": _MAX_ENTRIES}
