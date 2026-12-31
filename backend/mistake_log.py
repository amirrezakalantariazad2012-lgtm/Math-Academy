# -*- coding: utf-8 -*-
"""Mistake Log — راند ۳۲ (فاز ۹ مکمل + پایه‌ی فاز ۱۵).

اشتباهات دانش‌آموز تا اینجا فقط به‌صورت «گذرا» diagnose می‌شدند (آخرین
گزارش در learning.lastErrorReport) و بعد از آن گم می‌شدند. این ماژول یک
لاگ دائمیِ per-question می‌سازد که:

  ۱) موتور مرور هوشمند (review_engine) از آن سؤال‌های سررسید‌شده را
     با تکرار فاصله‌دار (spaced repetition: ۱/۳/۷/۱۴ روز) برمی‌دارد.
  ۲) معلم AI (ai_tutor) از آن «اشتباهات اخیر» را به‌عنوان کانتکست
     می‌گیرد تا تحلیل خطا شخصی شود.
  ۳) تشخیص «اشتباه تکراری» (wrongCount > 1) ممکن می‌شود.

ساختار ذخیره (داخل learning، blob کاربر — بدون تغییر schema دیتابیس):

  learning.mistakeLog = [
      {
        "id": "m-<hash8>",          # id پایدار بر اساس متن سؤال
        "at": "ISO",                # اولین بار
        "lastAt": "ISO",            # آخرین بار
        "source": "lesson|textbook|quiz|unit-test|tb-test",
        "lessonId": "g8-u1-l2",     # یا None
        "exIndex": 3,               # ایندکس تمرین داخل درس (برای مرور دوباره)
        "topicId": 912,
        "topicTitle": "...",
        "question": "...",          # حداکثر ۳۰۰ کاراکتر
        "chosen": "...",            # پاسخ دانش‌آموز (اختیاری)
        "correct": "...",           # پاسخ درست (اختیاری)
        "explanation": "...",       # توضیح پاسخ درست (راند ۵۴ — دفتر اشتباه‌ها)
        "options": ["الف) ..."],    # گزینه‌ها اگر سؤال چندگزینه‌ای بود (راند ۵۴)
        "difficulty": "متوسط",
        "mis": "...",               # برچسب خطای مفهومی (اختیاری)
        "wrongCount": 2,            # دفعات اشتباه
        "reviewCount": 0,           # مرورهای موفق
        "nextReviewAt": 1750000000, # epoch ثانیه
      }, ...
  ]

قوانین:
- سقف ۲۰۰ ورودی (کهنه‌ترین حل‌شده‌ها اول حذف می‌شوند).
- هر ورودی بعد از ۲ مرور موفق «حل‌شده» تلقی و از صف مرور خارج می‌شود.
- هیچ تابعی exception به بیرون نمی‌دهد (الگوی بقیه‌ی موتورها).
"""
from __future__ import annotations

import hashlib
import time
from datetime import datetime, timezone

# ── تنظیمات ──
MAX_ENTRIES = 200
QUESTION_MAX_CHARS = 300
# تکرار فاصله‌دار: فاصله‌ی بعد از هر مرورِ موفق (روز) — مرورِ اول همان\u200cروز در دسترس است
SPACED_INTERVALS_DAYS = [1, 3, 7, 14]
# بعد از این تعداد مرور موفـق، اشتباه «حل‌شده» است
RESOLVE_AFTER_REVIEWS = 2

_MIS_FA = {
    "sign": "خطای علامت",
    "order": "خطای ترتیب عمل‌ها",
    "arithmetic": "خطای محاسباتی",
    "concept": "خطای مفهومی",
    "copy": "خطای بازنویسی داده‌ها",
    "unit": "خطای یکا",
    "unknown": "نامشخص",
}


def _now() -> float:
    return time.time()


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _norm_question(text: str) -> str:
    """نرمال‌سازی سبک برای شناسه‌ی پایدار: ارقام فارسی/عربی→لاتین + حذف فاصله‌ها."""
    s = str(text or "")
    for i, ch in enumerate("۰۱۲۳۴۵۶۷۸۹"):
        s = s.replace(ch, str(i))
    for i, ch in enumerate("٠١٢٣٤٥٦٩"):
        s = s.replace(ch, str(i))
    return "".join(s.split()).lower()


def mistake_id(question: str) -> str:
    h = hashlib.md5(_norm_question(question).encode("utf-8")).hexdigest()[:8]
    return f"m-{h}"


EXPLANATION_MAX_CHARS = 800
OPTION_MAX_CHARS = 300
MAX_OPTIONS = 6


def _clean_options(raw) -> list | None:
    """گزینه‌های سؤال چندگزینه‌ای — فقط لیست رشته‌های کوتاه و معتبر."""
    if not isinstance(raw, list):
        return None
    out = [str(o).strip()[:OPTION_MAX_CHARS] for o in raw[:MAX_OPTIONS]
           if isinstance(o, (str, int, float)) and str(o).strip()]
    return out if len(out) >= 2 else None


def _clean_answer_text(raw) -> str | None:
    """پاسخ درست/انتخابی به متن خوانا — True/False تمرین درست‌غلط فارسی می‌شود."""
    if raw is None:
        return None
    if isinstance(raw, bool):
        return "درست" if raw else "غلط"
    text = str(raw).strip()[:300]
    # هوک درس در app.py پاسخ بولی را str() می‌کند ("True"/"False")
    if text.lower() == "true":
        return "درست"
    if text.lower() == "false":
        return "غلط"
    return text or None


def _clean_explanation(item: dict) -> str | None:
    raw = item.get("explanation") or item.get("explain") or ""
    text = str(raw).strip()[:EXPLANATION_MAX_CHARS]
    return text or None


def _get_log(learning: dict) -> list:
    log = learning.setdefault("mistakeLog", [])
    if not isinstance(log, list):
        log = []
        learning["mistakeLog"] = log
    return log


def record_mistakes(
    learning: dict,
    wrong_items: list[dict],
    source: str = "lesson",
    lesson_id: str | None = None,
) -> int:
    """ثبت دائمی اشتباهات — از /api/learn/complete و quiz/submit-results صدا زده می‌شود.

    wrong_items: هر آیتم می‌تواند داشته باشد:
      question, chosen, correct, mis, topic_id, topic_title, difficulty, ex_index

    خروجی: تعداد ورودی‌های جدید/به‌روزشده.
    """
    if not isinstance(learning, dict) or not wrong_items:
        return 0
    log = _get_log(learning)
    by_id = {e.get("id"): e for e in log if isinstance(e, dict)}
    now_iso = _iso_now()
    touched = 0

    for item in wrong_items:
        try:
            if not isinstance(item, dict):
                continue
            question = str(item.get("question") or item.get("question_text") or "").strip()
            if not question:
                continue
            mid = mistake_id(question)
            entry = by_id.get(mid)
            if entry is None:
                entry = {
                    "id": mid,
                    "at": now_iso,
                    "lastAt": now_iso,
                    "source": str(source or "lesson")[:20],
                    "lessonId": item.get("lesson_id") or lesson_id,
                    "exIndex": item.get("ex_index"),
                    "topicId": item.get("topic_id"),
                    "topicTitle": str(item.get("topic_title") or "")[:80] or None,
                    "question": question[:QUESTION_MAX_CHARS],
                    "chosen": _clean_answer_text(item["chosen"] if item.get("chosen") is not None else item.get("selected_letter")),
                    "correct": _clean_answer_text(item["correct"] if item.get("correct") is not None else item.get("correct_letter")),
                    # راند ۵۴: توضیح + گزینه‌ها برای دفتر اشتباه‌ها و کارت مرور
                    # (قبلاً دور ریخته می‌شدند و مرور بدون «چرا» بود)
                    "explanation": _clean_explanation(item),
                    "options": _clean_options(item.get("options")),
                    "difficulty": (str(item.get("difficulty") or "")[:20] or None),
                    "mis": (str(item.get("mis") or "")[:40] or None),
                    "wrongCount": 1,
                    "reviewCount": 0,
                    # مرورِ اول همان\u200cروز در دسترس است (تلاش مجدد)؛
                    # بعد از مرور موفق، فاصله\u200cگذاری ۱/۳/۷/۱۴ روزه فعال می\u200cشود
                    "nextReviewAt": _now(),
                }
                log.append(entry)
                by_id[mid] = entry
            else:
                # اشتباه تکراری — شمارش و در دسترسِ فوری برای تلاش مجدد
                entry["wrongCount"] = int(entry.get("wrongCount", 1) or 1) + 1
                entry["lastAt"] = now_iso
                entry["reviewCount"] = 0  # ریست — دوباره باید اثبات شود
                entry["nextReviewAt"] = _now()
                if lesson_id and not entry.get("lessonId"):
                    entry["lessonId"] = lesson_id
                if item.get("ex_index") is not None and entry.get("exIndex") is None:
                    entry["exIndex"] = item.get("ex_index")
                if item.get("chosen") or item.get("selected_letter"):
                    entry["chosen"] = _clean_answer_text(item["chosen"] if item.get("chosen") is not None else item.get("selected_letter"))
                if item.get("correct") or item.get("correct_letter"):
                    entry["correct"] = _clean_answer_text(item["correct"] if item.get("correct") is not None else item.get("correct_letter"))
                # راند ۵۴: توضیح/گزینه اگر این بار رسید، ورودی قدیمی را کامل کن
                expl = _clean_explanation(item)
                if expl and not entry.get("explanation"):
                    entry["explanation"] = expl
                opts = _clean_options(item.get("options"))
                if opts and not entry.get("options"):
                    entry["options"] = opts
                if item.get("difficulty") and not entry.get("difficulty"):
                    entry["difficulty"] = str(item.get("difficulty"))[:20]
                if item.get("topic_title") and not entry.get("topicTitle"):
                    entry["topicTitle"] = str(item.get("topic_title"))[:80]
                if item.get("topic_id") and not entry.get("topicId"):
                    entry["topicId"] = item.get("topic_id")
            touched += 1
        except Exception:
            continue

    _trim(log)
    return touched


def _trim(log: list) -> None:
    """حفظ سقف: اول حل‌شده‌های قدیمی، بعد کهنه‌ترین‌ها."""
    if len(log) <= MAX_ENTRIES:
        return

    def _sort_key(e: dict):
        solved = int(e.get("reviewCount", 0) or 0) >= RESOLVE_AFTER_REVIEWS
        try:
            last = float(e.get("_lastTs") or 0)
        except (TypeError, ValueError):
            last = 0
        return (0 if solved else 1, last)

    # مهر زمانی عددی برای مرتب‌سازی
    for e in log:
        try:
            ts = datetime.fromisoformat(str(e.get("lastAt") or e.get("at") or "")).timestamp()
        except (ValueError, TypeError):
            ts = 0
        e["_lastTs"] = ts
    log.sort(key=_sort_key)  # حذف‌شدنی‌ها اول
    del log[: len(log) - MAX_ENTRIES]
    for e in log:
        e.pop("_lastTs", None)


def due_mistakes(learning: dict, now: float | None = None, limit: int = 10) -> list[dict]:
    """اشتباه‌هایی که زمان مرورشان رسیده (spaced repetition)."""
    try:
        log = _get_log(learning)
        now = now if now is not None else _now()
        due = [
            e for e in log
            if isinstance(e, dict)
            and int(e.get("reviewCount", 0) or 0) < RESOLVE_AFTER_REVIEWS
            and float(e.get("nextReviewAt") or 0) <= now
        ]
        due.sort(key=lambda e: float(e.get("nextReviewAt") or 0))
        return due[:limit]
    except Exception:
        return []


def resolve_review(learning: dict, question: str, was_correct: bool) -> bool:
    """بعد از یک مرور: اگر درست بود به فاصله‌ی بعدی برو (یا حل شو)، وگرنه فردا دوباره.

    خروجی: True اگر ورودی مربوطه پیدا و به‌روزرسانی شد."""
    try:
        if not question:
            return False
        return resolve_review_by_id(learning, mistake_id(question), was_correct)
    except Exception:
        return False


def resolve_review_by_id(learning: dict, mid: str, was_correct: bool) -> bool:
    """حل/تنظیم اشتباه با id پایدار (مسیر ترجیحی از جلسه‌ی مرور)."""
    try:
        if not mid:
            return False
        log = _get_log(learning)
        for e in log:
            if isinstance(e, dict) and e.get("id") == mid:
                if was_correct:
                    rc = int(e.get("reviewCount", 0) or 0) + 1
                    e["reviewCount"] = rc
                    if rc >= RESOLVE_AFTER_REVIEWS:
                        e["nextReviewAt"] = None  # حل‌شده — دیگر صف مرور نیست
                    else:
                        days = SPACED_INTERVALS_DAYS[min(rc, len(SPACED_INTERVALS_DAYS) - 1)]
                        e["nextReviewAt"] = _now() + days * 86400
                    e["lastAt"] = _iso_now()
                else:
                    e["wrongCount"] = int(e.get("wrongCount", 1) or 1) + 1
                    e["nextReviewAt"] = _now()  # ناموفق → دوباره همین\u200cجا در دسترس
                    e["lastAt"] = _iso_now()
                return True
        return False
    except Exception:
        return False


def recent_mistakes(learning: dict, n: int = 5) -> list[dict]:
    """آخرین اشتباهات (برای کانتکست معلم AI)."""
    try:
        log = _get_log(learning)
        items = [e for e in log if isinstance(e, dict)]
        items.sort(key=lambda e: str(e.get("lastAt") or ""), reverse=True)
        return items[:n]
    except Exception:
        return []


def mistake_stats(learning: dict) -> dict:
    """خلاصه برای داشبورد/برنامه‌ریز مرور."""
    try:
        log = _get_log(learning)
        total = len(log)
        solved = sum(
            1 for e in log
            if isinstance(e, dict) and int(e.get("reviewCount", 0) or 0) >= RESOLVE_AFTER_REVIEWS
        )
        repeated = sum(
            1 for e in log
            if isinstance(e, dict) and int(e.get("wrongCount", 0) or 0) > 1
        )
        due = len(due_mistakes(learning, limit=MAX_ENTRIES))
        top_mis: dict[str, int] = {}
        for e in log:
            if not isinstance(e, dict):
                continue
            mis = str(e.get("mis") or "").strip() or "unknown"
            top_mis[mis] = top_mis.get(mis, 0) + 1
        ranked = sorted(top_mis.items(), key=lambda kv: -kv[1])[:3]
        return {
            "total": total,
            "solved": solved,
            "repeated": repeated,
            "due": due,
            "topMisconceptions": [
                {"key": k, "title": _MIS_FA.get(k, _MIS_FA.get("unknown")), "count": v}
                for k, v in ranked
            ],
        }
    except Exception:
        return {"total": 0, "solved": 0, "repeated": 0, "due": 0, "topMisconceptions": []}
