"""راند ۳۸ — کش هوشمند حل‌گر (Smart Solver Cache)
===================================================
برای کاهش مصرف API و سرعت: سؤال تکراری → پاسخ کش‌شده (بدون تماس AI).

قانون ضد نشت پایه:
  • کلید کش = sha256(grade + topic + متن نرمال‌شده) — پایه بخشی از کلید است.
  • جدول DB ستون grade دارد و خواندن همیشه WHERE grade = ? — حتی اگر
    کلید برخورد کند، ردیف پایهٔ دیگر بازنمی‌گردد.
  • کش درون-حافظه (LRU) هم کلیدش شامل پایه است.

فقط نتیجه‌های تأییدشده (ai معتبر / local_algorithm / local_database) کش می‌شوند؛
جواب guidance هرگز کش نمی‌شود.
"""
from __future__ import annotations

import hashlib
import json
import logging
import time
from collections import OrderedDict

logger = logging.getLogger("solver.cache")

_MEM_MAX = 512
_MEM_TTL_SEC = 60 * 60 * 6          # کش حافظه: ۶ ساعت
_DB_TTL_SEC = 60 * 60 * 24 * 30     # کش DB: ۳۰ روز

_mem: OrderedDict = OrderedDict()   # key -> (ts, result_dict)
_stats = {"hits": 0, "misses": 0, "db_hits": 0, "writes": 0}


def cache_key(grade, topic: str | None, norm_text: str) -> str:
    """کلید یکتا — پایه اجزای جدایی‌ناپذیر کلید است."""
    g = str(grade or "")
    raw = f"{g}|{topic or ''}|{(norm_text or '').strip().lower()}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _mem_get(key: str):
    item = _mem.get(key)
    if not item:
        return None
    ts, res = item
    if time.time() - ts > _MEM_TTL_SEC:
        _mem.pop(key, None)
        return None
    _mem.move_to_end(key)
    return res


def _mem_put(key: str, result: dict) -> None:
    _mem[key] = (time.time(), result)
    _mem.move_to_end(key)
    while len(_mem) > _MEM_MAX:
        _mem.popitem(last=False)


_table_checked: bool | None = None


def _table_ready() -> bool:
    global _table_checked
    if _table_checked is None:
        try:
            from backend.database import get_db, is_sqlite
            conn = get_db()
            try:
                if is_sqlite(conn):
                    row = conn.execute(
                        "SELECT name FROM sqlite_master WHERE type='table' AND name='solver_cache'"
                    ).fetchone()
                else:
                    row = conn.execute(
                        "SELECT to_regclass('solver_cache') AS exists_flag"
                    ).fetchone()
                r = dict(row) if row and not isinstance(row, dict) else row
                _table_checked = bool(r)
            finally:
                conn.close()
        except Exception:
            _table_checked = False
    return _table_checked


def get(grade, key: str) -> dict | None:
    """نتیجهٔ کش‌شده — همیشه با گیت پایه. پایهٔ نامعتبر → None."""
    g = str(grade or "")
    if g not in ("7", "8", "9"):
        return None
    # ۱) حافظه
    hit = _mem_get(key)
    if hit is not None:
        if str(hit.get("grade")) == g:      # دفاع دوم
            _stats["hits"] += 1
            out = dict(hit)
            out["mode"] = "cache"
            out["cached"] = True
            return out
        return None
    # ۲) دیتابیس
    if not _table_ready():
        _stats["misses"] += 1
        return None
    try:
        from backend.database import get_db
        conn = get_db()
        row = conn.execute(
            "SELECT response_json, created_at FROM solver_cache "
            "WHERE grade = %s AND q_hash = %s",
            (g, key),
        ).fetchone()
        conn.close()
        if not row:
            _stats["misses"] += 1
            return None
        r = dict(row) if not isinstance(row, dict) else row
        created = r.get("created_at")
        if created and time.time() - _to_epoch(created) > _DB_TTL_SEC:
            return None
        result = json.loads(r.get("response_json") or "{}")
        if str(result.get("grade")) != g:
            _stats["misses"] += 1
            return None
        _stats["db_hits"] += 1
        _mem_put(key, result)
        out = dict(result)
        out["mode"] = "cache"
        out["cached"] = True
        return out
    except Exception:
        logger.exception("solver cache read failed")
        _stats["misses"] += 1
        return None


def put(grade, key: str, topic: str | None, question_type: str | None,
        result: dict) -> None:
    """ذخیرهٔ نتیجهٔ تأییدشده — guidance و پایهٔ نامعتبر کش نمی‌شوند."""
    g = str(grade or "")
    if g not in ("7", "8", "9"):
        return
    mode = str(result.get("mode") or result.get("source") or "")
    if mode in ("guidance", "cache"):
        return
    payload = {k: v for k, v in result.items() if k not in ("cached", "mode")}
    _mem_put(key, payload)
    _stats["writes"] += 1
    if not _table_ready():
        return
    try:
        from backend.database import get_db, is_sqlite
        conn = get_db()
        try:
            conn.execute(
                "DELETE FROM solver_cache WHERE grade = %s AND q_hash = %s", (g, key))
            created = "NOW()" if not is_sqlite(conn) else "CURRENT_TIMESTAMP"
            conn.execute(
                f"INSERT INTO solver_cache (grade, topic, question_type, q_hash, "
                f"response_json, created_at) VALUES (%s, %s, %s, %s, %s, {created})",
                (g, topic or "", question_type or "", key,
                 json.dumps(payload, ensure_ascii=False)),
            )
            conn.commit()
        finally:
            conn.close()
    except Exception:
        logger.exception("solver cache write failed")


def stats() -> dict:
    return dict(_stats)


def _to_epoch(val) -> float:
    if isinstance(val, (int, float)):
        return float(val)
    try:
        from datetime import datetime
        if isinstance(val, str):
            val = val.replace("T", " ").split(".")[0]
            return datetime.fromisoformat(val).timestamp()
        return val.timestamp()
    except Exception:
        return time.time()
