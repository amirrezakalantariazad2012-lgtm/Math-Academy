"""Exam AI-lock — راند ۱۱.

حین برگزاری آزمون، دسترسی به هوش مصنوعی برای جلوگیری از تقلب قطع می‌شود.
رجیستری درون‌حافظه‌ای با TTL خودکار: اگر مرورگر حین آزمون بسته شد، قفل بعد از
مهلت آزمون به‌صورت خودکار باز می‌شود (بدون نیاز به رکورد دیتابیس).
"""
from __future__ import annotations

import threading
import time

_LOCK = threading.Lock()
_ACTIVE: dict[int, float] = {}  # user_id → expires_at (monotonic)

# حداکثر مدت اعتبار قفل (یک آزمون کامل + حاشیهٔ امن)
EXAM_LOCK_TTL_SEC = 75 * 60


def set_exam_active(user_id: int | None, active: bool) -> None:
    """قفل/بازکردن دسترسی AI برای کاربر حین آزمون."""
    if not user_id or user_id <= 0:
        return
    with _LOCK:
        if active:
            _ACTIVE[int(user_id)] = time.monotonic() + EXAM_LOCK_TTL_SEC
        else:
            _ACTIVE.pop(int(user_id), None)


def is_exam_active(user_id: int | None) -> bool:
    if not user_id or user_id <= 0:
        return False
    now = time.monotonic()
    with _LOCK:
        exp = _ACTIVE.get(int(user_id))
        if exp is None:
            return False
        if exp <= now:
            _ACTIVE.pop(int(user_id), None)
            return False
        return True


def purge_expired() -> None:
    now = time.monotonic()
    with _LOCK:
        expired = [uid for uid, exp in _ACTIVE.items() if exp <= now]
        for uid in expired:
            _ACTIVE.pop(uid, None)


# ═══ راند ۴۵ — گیت سروری «آزمون فعال» برای مسیرهای AI ═══
# منبع حقیقت: جدول exams (finished_at NULL و started_at ≤ ۲ ساعت)؛
# قفل درون‌حافظه‌ای بالا مکمل است (جریان‌های قدیمی). این تابع برای
# روت‌های /api/ai/*، /api/chat، /api/solve*، /api/math/compute، /api/hint* صدا زده می‌شود.

EXAM_ACTIVE_WINDOW_HOURS = 2


def has_active_exam_in_db(user_id: int | None) -> bool:
    """آیا کاربر آزمونِ در جریان (شروع ≤ ۲ ساعت، پایان‌نیافته) دارد؟"""
    if not user_id or int(user_id) <= 0:
        return False
    try:
        from backend.database import get_db, is_sqlite
        conn = get_db()
        try:
            if is_sqlite(conn):
                row = conn.execute(
                    "SELECT 1 FROM exams WHERE user_id = %s AND finished_at IS NULL "
                    "AND started_at >= datetime('now', '-2 hours') LIMIT 1",
                    (int(user_id),),
                ).fetchone()
            else:
                row = conn.execute(
                    "SELECT 1 FROM exams WHERE user_id = %s AND finished_at IS NULL "
                    "AND started_at >= NOW() - INTERVAL '2 hours' LIMIT 1",
                    (int(user_id),),
                ).fetchone()
            return row is not None
        finally:
            conn.close()
    except Exception:
        # جدول exams هنوز نساخته شده یا خطای گذرا — قفل درون‌حافظه‌ای تصمیم می‌گیرد
        return is_exam_active(user_id)


def require_no_active_exam(user_id: int | None):
    """گیت ضدتقلب: (True, None) اگر آزاد؛ (False, (json, 403)) اگر آزمون در جریان است.

    حین آزمونِ در جریان، دسترسی به هوش مصنوعی/حل‌گر قطع می‌شود.
    """
    uid = int(user_id) if user_id else None
    if uid and (is_exam_active(uid) or has_active_exam_in_db(uid)):
        from flask import jsonify
        return False, (jsonify({
            "success": False,
            "error": "در طول آزمون، کمک هوش مصنوعی غیرفعال است",
            "exam_locked": True,
        }), 403)
    return True, None
