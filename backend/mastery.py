# -*- coding: utf-8 -*-
"""Mastery + SM-2 — راند ۵۴ (موتور یادگیری: تکرار فاصله‌دار + تسلط).

دو بخش خالص و بدون وابستگی به دیتابیس (قابل تست واحد):

۱) زمان‌بندی SM-2 (الگوریتم کلاسیک SuperMemo-2 با سازگاری مدرسه‌ای):
   - کیفیت پاسخ q ∈ [0..5]؛ q<3 یعنی «فراموشی» (lapse).
   - ضریب سهولت ease از ۲٫۵ شروع می‌شود، کف ۱٫۳ و سقف ۲٫۸ دارد.
   - فاصله‌ها: مرور موفق اول ۱ روز، دوم ۶ روز، بعد interval×ease
     (سقف ۶۰ روز تا کارت برای همیشه گم نشود).
   - فراموشی: repetitions صفر، کارت همان جلسه دوباره سررسید می‌شود
     (due = now) تا دانش‌آموز همان‌جا دوباره تلاش کند؛ ease کم می‌شود.

۲) تسلط per-topic از روی تلاش‌های واقعی (topicMastery: elo/attempts/correct)
   و per-lesson از skillMastery (عدد ۰..۱۰۰ — فرمت واقعی learning_path؛
   فرمت dict قدیمی هم تحمل می‌شود):
   - شروع نشده: هیچ تلاشی ثبت نشده.
   - مسلط: تلاش کافی + دقت و امتیاز ترکیبی بالا.
   - در حال یادگیری: بقیه.
   امتیاز ترکیبی = ۰٫۶×دقت هموارشدهٔ بیزی + ۰٫۴×Elo نرمال‌شده، تا
   «۲ از ۲» با «۴۰ از ۵۰» هم‌وزن نشود.
"""
from __future__ import annotations

import time

# ── SM-2 ──
EASE_DEFAULT = 2.5
EASE_MIN = 1.3
EASE_MAX = 2.8
INTERVAL_FIRST_DAYS = 1.0
INTERVAL_SECOND_DAYS = 6.0
INTERVAL_MAX_DAYS = 60.0
PASS_QUALITY = 3  # q >= 3 یعنی پاسخ درست/قابل قبول

# کیفیت‌ها: غلط=۱، درستِ سخت=۳، درست=۴، درستِ آسان=۵
QUALITY_WRONG = 1
QUALITY_HARD = 3
QUALITY_GOOD = 4
QUALITY_EASY = 5


def sm2_update(ease: float, interval_days: float, repetitions: int,
               quality: int, now: float | None = None) -> dict:
    """یک گام SM-2. خروجی: {ease, interval_days, repetitions, due_at, passed}.

    ورودی‌های خراب/بیرون از بازه به‌صورت امن clamp می‌شوند؛ هرگز exception نمی‌دهد.
    """
    now = time.time() if now is None else float(now)
    try:
        ease = float(ease)
    except (TypeError, ValueError):
        ease = EASE_DEFAULT
    ease = min(EASE_MAX, max(EASE_MIN, ease))
    try:
        interval_days = float(interval_days)
    except (TypeError, ValueError):
        interval_days = 0.0
    interval_days = max(0.0, interval_days)
    try:
        repetitions = int(repetitions)
    except (TypeError, ValueError):
        repetitions = 0
    repetitions = max(0, repetitions)
    try:
        quality = int(quality)
    except (TypeError, ValueError):
        quality = QUALITY_WRONG
    quality = min(5, max(0, quality))

    # به‌روزرسانی ease در هر دو حالت (فرمول اصلی SM-2)
    ease = ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))
    ease = round(min(EASE_MAX, max(EASE_MIN, ease)), 3)

    if quality < PASS_QUALITY:
        # فراموشی: از اول، ولی همان جلسه دوباره در صف (تلاش مجدد فوری)
        return {
            "ease": ease,
            "interval_days": 0.0,
            "repetitions": 0,
            "due_at": now,
            "passed": False,
        }

    if repetitions == 0:
        interval = INTERVAL_FIRST_DAYS
    elif repetitions == 1:
        interval = INTERVAL_SECOND_DAYS
    else:
        base = interval_days if interval_days > 0 else INTERVAL_SECOND_DAYS
        interval = base * ease
    interval = round(min(INTERVAL_MAX_DAYS, max(INTERVAL_FIRST_DAYS, interval)), 2)
    return {
        "ease": ease,
        "interval_days": interval,
        "repetitions": repetitions + 1,
        "due_at": now + interval * 86400.0,
        "passed": True,
    }


def quality_for(correct: bool, self_rating: str | None = None) -> int:
    """نگاشت نتیجهٔ نمره‌دهی سرور (+ خودارزیابی اختیاری) به کیفیت SM-2."""
    if not correct:
        return QUALITY_WRONG
    rating = str(self_rating or "").strip().lower()
    if rating in ("easy", "آسان"):
        return QUALITY_EASY
    if rating in ("hard", "سخت"):
        return QUALITY_HARD
    return QUALITY_GOOD


# ── تسلط ──
LEVEL_NOT_STARTED = "شروع نشده"
LEVEL_LEARNING = "در حال یادگیری"
LEVEL_MASTERED = "مسلط"

ELO_MIN_NORM = 700.0
ELO_MAX_NORM = 1650.0
MASTERY_MIN_ATTEMPTS = 10
MASTERY_MIN_SCORE = 0.8
MASTERY_MIN_ACCURACY = 0.8


def topic_mastery(attempts, correct, elo=None) -> dict:
    """تسلط یک مبحث از تلاش‌های واقعی آزمون/مرور.

    خروجی: {level, score (۰..۱), accuracy (۰..۱ یا None), attempts, correct}
    """
    try:
        attempts = max(0, int(attempts or 0))
    except (TypeError, ValueError):
        attempts = 0
    try:
        correct = max(0, int(correct or 0))
    except (TypeError, ValueError):
        correct = 0
    correct = min(correct, attempts)
    if attempts == 0:
        return {"level": LEVEL_NOT_STARTED, "score": 0.0, "accuracy": None,
                "attempts": 0, "correct": 0}
    accuracy = correct / attempts
    # دقت هموارشدهٔ بیزی: نمونهٔ کم، امتیاز را به سمت ۰٫۵ می‌کشد
    smoothed = (correct + 1.0) / (attempts + 2.0)
    try:
        elo_v = float(elo) if elo is not None else None
    except (TypeError, ValueError):
        elo_v = None
    if elo_v is None:
        score = smoothed
    else:
        elo_norm = (elo_v - ELO_MIN_NORM) / (ELO_MAX_NORM - ELO_MIN_NORM)
        elo_norm = min(1.0, max(0.0, elo_norm))
        score = 0.6 * smoothed + 0.4 * elo_norm
    score = round(min(1.0, max(0.0, score)), 3)
    if (attempts >= MASTERY_MIN_ATTEMPTS and score >= MASTERY_MIN_SCORE
            and accuracy >= MASTERY_MIN_ACCURACY):
        level = LEVEL_MASTERED
    else:
        level = LEVEL_LEARNING
    return {"level": level, "score": score, "accuracy": round(accuracy, 3),
            "attempts": attempts, "correct": correct}


def skill_mastery_value(raw) -> float | None:
    """خواندن skillMastery در هر دو فرمت واقعی و قدیمی → ۰..۱ یا None.

    فرمت واقعی (learning_path._update_skill_mastery): عدد ۰..۱۰۰.
    فرمت قدیمی/فرضی review_engine: {"mastery": ۰..۱, "attempts": n}.
    """
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        return min(1.0, max(0.0, float(raw) / 100.0))
    if isinstance(raw, dict):
        try:
            attempts = int(raw.get("attempts") or 0)
        except (TypeError, ValueError):
            attempts = 0
        if attempts <= 0 and raw.get("mastery") is None:
            return None
        try:
            v = float(raw.get("mastery") or 0)
        except (TypeError, ValueError):
            return None
        if v > 1.0:  # بعضی مسیرها ۰..۱۰۰ ذخیره کرده‌اند
            v = v / 100.0
        return min(1.0, max(0.0, v))
    return None


def lesson_mastery(raw) -> dict:
    """تسلط یک درس از skillMastery خام."""
    v = skill_mastery_value(raw)
    if v is None:
        return {"level": LEVEL_NOT_STARTED, "score": 0.0}
    level = LEVEL_MASTERED if v >= 0.85 else LEVEL_LEARNING
    return {"level": level, "score": round(v, 3)}


def build_mastery_report(learning: dict, topic_titles: dict | None = None,
                         card_stats: dict | None = None) -> dict:
    """گزارش تسلط همهٔ مباحث + درس‌ها از روی learning blob.

    topic_titles: {topic_id: title} (از جدول topics؛ اختیاری)
    card_stats: {topic_id: {"due": n, "cards": n, "masteredCards": n}}
    مباحث ضعیف‌تر اول می‌آیند تا دانش‌آموز بداند کجا تمرکز کند.
    """
    learning = learning if isinstance(learning, dict) else {}
    topic_titles = topic_titles or {}
    card_stats = card_stats or {}

    topics = []
    seen_topic_ids = set()
    for tid_raw, row in (learning.get("topicMastery") or {}).items():
        if not isinstance(row, dict):
            continue
        try:
            tid = int(tid_raw)
        except (TypeError, ValueError):
            continue
        seen_topic_ids.add(tid)
        m = topic_mastery(row.get("attempts"), row.get("correct"), row.get("elo"))
        cs = card_stats.get(tid) or {}
        topics.append({
            "topicId": tid,
            "title": topic_titles.get(tid) or row.get("title") or f"مبحث {tid}",
            "level": m["level"],
            "score": m["score"],
            "accuracy": m["accuracy"],
            "attempts": m["attempts"],
            "correct": m["correct"],
            "elo": row.get("elo"),
            "lastAt": row.get("lastAt"),
            "dueCards": int(cs.get("due") or 0),
            "mistakeCards": int(cs.get("cards") or 0),
            "masteredCards": int(cs.get("masteredCards") or 0),
        })
    # مباحثی که فقط در دفتر اشتباه‌ها هستند (هنوز تلاش آزمونی ندارند)
    for tid, cs in card_stats.items():
        if tid in seen_topic_ids:
            continue
        topics.append({
            "topicId": tid,
            "title": topic_titles.get(tid) or f"مبحث {tid}",
            "level": LEVEL_LEARNING,
            "score": 0.0,
            "accuracy": None,
            "attempts": 0,
            "correct": 0,
            "elo": None,
            "lastAt": None,
            "dueCards": int(cs.get("due") or 0),
            "mistakeCards": int(cs.get("cards") or 0),
            "masteredCards": int(cs.get("masteredCards") or 0),
        })
    topics.sort(key=lambda t: (t["score"], -t["dueCards"], t["topicId"]))

    lessons = []
    for lid, raw in (learning.get("skillMastery") or {}).items():
        m = lesson_mastery(raw)
        if m["level"] == LEVEL_NOT_STARTED:
            continue
        lessons.append({"lessonId": str(lid), "level": m["level"], "score": m["score"]})
    lessons.sort(key=lambda x: x["score"])

    summary = {
        "topicsTotal": len(topics),
        "topicsMastered": sum(1 for t in topics if t["level"] == LEVEL_MASTERED),
        "topicsLearning": sum(1 for t in topics if t["level"] == LEVEL_LEARNING),
        "lessonsTotal": len(lessons),
        "lessonsMastered": sum(1 for x in lessons if x["level"] == LEVEL_MASTERED),
        "dueCards": sum(t["dueCards"] for t in topics),
    }
    return {"topics": topics, "lessons": lessons, "summary": summary}
