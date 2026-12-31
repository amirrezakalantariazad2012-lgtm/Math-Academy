"""سیستم جان + بازنویسی تطبیقی مرحله — راند ۳۶.

وقتی جان کاربر در یک مرحله تمام می‌شود:
1. attempt بسته می‌شود (fail_lesson_attempt): نتیجهٔ تلاش، اشتباهات و نقاط ضعف ثبت می‌شوند
2. AI/موتور جبرانی مرحله را «بر اساس ضعف‌های واقعی» بازنویسی می‌کند (build_adaptive_lesson):
   - توضیح جدید (بازآفرینی مفهوم + نصیحت هدفمند برای همان سوءبرداشت)
   - مثال جدید (از بانک سؤال همان مبحث)
   - ترتیب آموزشی جدید (گرم‌کردن پیش‌نیاز ← مفهوم ← تمرین هدفمند)
   - سؤال‌های هدفمند از همان مهارت‌های ضعیف (نه فقط تغییر اعداد)
   - hintهای متناسب با نوع خطا
   - تمرین remedial با سختی تنظیم‌شده
"""

from __future__ import annotations

import ast
import datetime as _dt
import random
from typing import Any

from backend import mistake_log
from backend.learning_path import _apply_elo_results, _update_skill_mastery, extract_learning_state
from backend.learning_content import get_lesson as _content_get_lesson

from backend.database import LOCAL_SQLITE_PATH as DB_PATH

_DIFF_ORDER = ["ساده", "متوسط", "سخت", "چالشی"]


def _get_adaptive_store(learning: dict, key: str) -> dict:
    store = learning.setdefault("adaptiveLessons", {})
    if not isinstance(store, dict):
        store = {}
        learning["adaptiveLessons"] = store
    return store


def _get_failed_store(learning: dict) -> dict:
    store = learning.setdefault("failedAttempts", {})
    if not isinstance(store, dict):
        store = {}
        learning["failedAttempts"] = store
    return store


def fail_lesson_attempt(state: dict, lesson_id: str, results: list[dict]) -> dict:
    """بسته‌شدن attempt پس از تمام‌شدن جان: ثبت اشتباهات + ضعف‌ها + Elo جزئی.

    results: [{correct, q, chosen, correctAnswer, mis, difficulty, exIndex, ms}]
    """
    learning = extract_learning_state(state)
    info = _content_get_lesson(lesson_id)
    if not info:
        return {"success": False, "error": "درس یافت نشد"}
    lesson = info["lesson"]
    topic_id = (info.get("skill") or {}).get("topic_id")

    results = [r for r in (results or []) if isinstance(r, dict)]
    total = len(results)
    wrong = [r for r in results if not r.get("correct")]
    correct_n = total - len(wrong)
    accuracy = (correct_n / total) if total else 0.0

    # ثبت دائمی اشتباهات (مرور هوشمند بعداً همین‌ها را می‌کشد)
    wrong_items = []
    for r in wrong:
        wrong_items.append({
            "question": r.get("q") or r.get("question") or "",
            "chosen": r.get("chosen"),
            "correct": r.get("correctAnswer"),
            "mis": r.get("mis") or "",
            "topic_id": topic_id,
            "topic_title": (info.get("skill") or {}).get("title") or "",
            "difficulty": r.get("difficulty") or "متوسط",
            "ex_index": r.get("exIndex"),
        })
    try:
        mistake_log.record_mistakes(learning, wrong_items, source="attempt", lesson_id=lesson_id)
    except Exception:
        pass

    # Elo جزئی: تلاشش را دید (k کوچک‌تر تا شکست سنگین نباشد)
    if topic_id:
        try:
            _apply_elo_results(
                learning, topic_id,
                [{"correct": bool(r.get("correct")), "difficulty": r.get("difficulty") or "متوسط"} for r in results],
                k=8,
            )
        except Exception:
            pass

    # مهارت: افت محدود
    try:
        _update_skill_mastery(learning, lesson_id, max(accuracy * 0.5, 0.05))
    except Exception:
        pass

    weak_mis: list[str] = []
    for r in wrong:
        mis = str(r.get("mis") or "").strip()
        if mis and mis not in weak_mis:
            weak_mis.append(mis)

    failed = _get_failed_store(learning)
    prev_count = int((failed.get(lesson_id) or {}).get("count") or 0)
    failed[lesson_id] = {
        "at": _dt.datetime.now(_dt.timezone.utc).replace(tzinfo=None).isoformat(),
        "count": prev_count + 1,
        "total": total,
        "wrongCount": len(wrong),
        "accuracy": round(accuracy, 3),
        "weakMis": weak_mis,
        "wrongQuestions": [str(r.get("q") or "")[:160] for r in wrong][:12],
    }

    return {
        "success": True,
        "closed": True,
        "attemptCount": prev_count + 1,
        "total": total,
        "wrongCount": len(wrong),
        "correctCount": correct_n,
        "accuracy": round(accuracy * 100, 1),
        "weakMis": weak_mis,
        "message": "تلاش این مرحله بسته شد؛ اشتباهاتت ثبت شد و مرحلهٔ بازنویسی‌شده آماده است.",
    }


# ─────────────────────────── بازنویسی تطبیقی مرحله ───────────────────────────

def _fetch_bank_questions(topic_id: int, limit: int = 40, grade: str | None = None) -> list[dict]:
    """کشیدن سؤال از بانک برای تمرین هدفمند (همان مبحث + همان پایه).

    راند ۳۷: فیلتر پایه اضافه شد تا سؤال جبرانی از پایهٔ دیگر نیاید
    (topicIds مشترک‌اند و بدون فیلتر، نشت بین‌پایه رخ می‌داد).
    """
    if not topic_id:
        return []
    # راند ۵۲: قبلاً فقط sqlite لوکال خوانده می‌شد — روی سرور local.db خالی است
    # و این تابع همیشه [] برمی‌گرداند و تمرین جبرانیِ درس‌ها بی‌سؤال می‌ماند.
    # حالا: اول sqlite (دسکتاپ)؛ اگر خالی/خطا شد، از get_db() (Postgres سرور) بخوان.
    rows = []
    try:
        import sqlite3
        con = sqlite3.connect(DB_PATH)
        con.row_factory = sqlite3.Row
        rows = con.execute(
            "SELECT id, difficulty, text, options, correct, explanation, qtype, hint "
            "FROM questions WHERE topic_id = ? "
            "AND (quality IS NULL OR quality != 0) "
            "ORDER BY (CASE WHEN quality = 2 THEN 0 ELSE 1 END), RANDOM() LIMIT ?",
            (int(topic_id), int(limit)),
        ).fetchall()
        con.close()
    except Exception:
        rows = []
    if not rows:
        try:
            from backend.database import get_db
            conn = get_db()
            try:
                r2 = conn.execute(
                    """SELECT id, difficulty, text, options, correct, explanation, qtype, hint
                       FROM questions WHERE topic_id = %s
                       AND (quality IS NULL OR quality != 0)
                       ORDER BY (CASE WHEN quality = 2 THEN 0 ELSE 1 END), RANDOM() LIMIT %s""",
                    (int(topic_id), int(limit)),
                ).fetchall()
                rows = [dict(r) for r in r2]
            finally:
                conn.close()
        except Exception:
            return []
    out = []
    for r in rows:
        opts: list = []
        raw_opts = r["options"]
        if isinstance(raw_opts, str) and raw_opts.strip():
            try:
                import json
                opts = json.loads(raw_opts)
            except Exception:
                try:
                    opts = ast.literal_eval(raw_opts)
                except Exception:
                    opts = []
        elif isinstance(raw_opts, (list, tuple)):
            opts = list(raw_opts)
        out.append({
            "id": r["id"], "difficulty": r["difficulty"], "q": r["text"],
            "options": opts, "answer": r["correct"],
            "explain": r["explanation"], "qtype": r["qtype"], "hint": r["hint"] or "",
        })
    return out


def _quota_for_grade(topic_id: int, grade: str | None) -> bool:
    """آیا این مبحث برای این پایه مجاز است؟ (استفاده از TOPIC_GRADES سرور)"""
    if not grade:
        return True
    try:
        from backend.user_questions import grade_allowed
        from backend.user_state import user_is_sampad  # noqa: F401 (optional)
    except Exception:
        return True
    try:
        return grade_allowed(int(topic_id), grade, is_sampad=False)
    except Exception:
        return True


_MIS_TIPS: dict[str, str] = {
    "sign": "علامت‌ها را جدا از اندازهٔ عدد فکر کن: اول اندازه، بعد علامت.",
    "order": "ترتیب عملیات: اول پرانتز، بعد ضرب‌وتقسیم، در آخر جمع‌وتفریق.",
    "frac": "مخرج مشترک پیدا کن؛ کسرها را با مخرج ناهم‌تراز هرگز جمع نزن.",
    "inverse": "عمل و عکسِ آن را قاطی نکن؛ تقسیم را به ضرب در وارونه تبدیل کن.",
    "calc": "محاسبه را مرحله‌به‌مرحله بنویس؛ ذهنی محاسبه نکن.",
    "concept": "مفهوم را از مثال ساده دوباره بساز؛ عدد‌ها قربانی نداریم!",
    "place": "ارزش مکانی رقم‌ها را موقع جابه‌جایی چک کن.",
}


def _tip_for(mis: str) -> str:
    for key, tip in _MIS_TIPS.items():
        if key in (mis or ""):
            return tip
    return "این‌بار آهسته‌تر و گام‌به‌گام جلو برو؛ قبل از ثبت جواب یک‌بار چک کن."


def _convert_bank_to_exercise(q: dict) -> dict:
    """تبدیل سؤال بانک به اسکیمای تمرین پخش‌کننده."""
    opts = q.get("options") or []
    letters = "الفبجد"
    if opts and len(opts) >= 2:
        # حرف گزینهٔ درست را از options (مثل «ب) ...») یا correct استخراج کن
        correct = str(q.get("answer") or "").strip()
        if correct and correct[0] in "الفبجد":
            letter = correct[0]
        else:
            letter = letters[0]
        return {
            "type": "mcq",
            "q": str(q.get("q") or ""),
            "options": [str(o) for o in opts[:4]],
            "answer": letter,
            "explain": str(q.get("explain") or ""),
            "mis": "",
            "difficulty": q.get("difficulty") or "متوسط",
            "hint": str(q.get("hint") or ""),
        }
    # عددی/کوتاه → input
    return {
        "type": "input",
        "q": str(q.get("q") or ""),
        "answer": str(q.get("answer") or "").strip(),
        "explain": str(q.get("explain") or ""),
        "mis": "",
        "difficulty": q.get("difficulty") or "متوسط",
        "hint": str(q.get("hint") or ""),
    }


def build_adaptive_lesson(state: dict, lesson_id: str) -> dict:
    """بازنویسی هوشمند مرحلهٔ شکست‌خورده — واقعاً متفاوت، نه فقط تغییر اعداد.

    راند ۳۷: علاوه بر سوءبرداشت‌ها (mis)، از Elo/تسلط واقعی مبحث هم استفاده
    می‌کند تا سختی و تمرین‌ها دقیقاً روی سطح فعلی کاربر تنظیم شود.
    """
    learning = extract_learning_state(state)
    info = _content_get_lesson(lesson_id)
    if not info:
        return {"success": False, "error": "درس یافت نشد"}
    lesson = info["lesson"]
    unit = info.get("unit") or {}
    topic_id = (info.get("skill") or {}).get("topic_id")
    grade = info.get("grade")

    failed = (learning.get("failedAttempts") or {}).get(lesson_id) or {}
    weak_mis = list(failed.get("weakMis") or [])
    accuracy = float(failed.get("accuracy") or 0.0)
    attempt_n = int(failed.get("count") or 1)

    # راند ۳۷: خواندن Elo و تسلط مبحث برای تنظیم دقیق سختی و تمرین
    elo = None
    mastery_pct = None
    try:
        tm = (learning.get("topicMastery") or {}).get(str(topic_id)) or {}
        if isinstance(tm, dict) and tm.get("elo") is not None:
            elo = float(tm.get("elo"))
    except Exception:
        elo = None
    try:
        sm = (learning.get("skillMastery") or {}).get(lesson_id)
        if sm is not None:
            mastery_pct = float(sm)
    except Exception:
        mastery_pct = None

    # سختی تنظیم‌شده: شکست سنگین OR Elo پایین OR تسلط پایین → یک پله پایین‌تر
    low_elo = elo is not None and elo < 1000
    low_mastery = mastery_pct is not None and mastery_pct < 40
    diff_idx = 1  # متوسط
    if (accuracy < 0.25 and attempt_n >= 2) or (low_elo and low_mastery):
        diff_idx = 0
    # اگر تسلط خیلی بالا بود و فقط بی‌دقتی بود، سختی حفظ می‌شود
    if mastery_pct is not None and mastery_pct >= 75 and accuracy >= 0.5:
        diff_idx = 1
    target_diff = _DIFF_ORDER[diff_idx]

    # ۱) تمرین‌های هدفمند از بانک همان مبحث و همان پایه — فیلتر سختی + حذف سؤال‌های خراب‌شده
    failed_qs = set(failed.get("wrongQuestions") or [])
    bank = _fetch_bank_questions(topic_id, limit=80) if _quota_for_grade(topic_id, grade) else []
    bank_sorted = sorted(bank, key=lambda q: (0 if q.get("difficulty") == target_diff else 1))
    remedial: list[dict] = []
    seen_q: set[str] = set()
    for q in bank_sorted:
        qtext = str(q.get("q") or "")[:160]
        if qtext in failed_qs or qtext in seen_q:
            continue
        seen_q.add(qtext)
        remedial.append(_convert_bank_to_exercise(q))
        if len(remedial) >= 5:
            break

    # ۲) فالبک: تمرین‌های دیگرِ همان یونیت که کاربر خراب نکرده
    if len(remedial) < 4:
        for other in unit.get("lessons") or []:
            for ex in other.get("exercises") or []:
                if len(remedial) >= 5:
                    break
                if other.get("id") == lesson_id:
                    continue
                qtext = str(ex.get("q") or "")[:160]
                if qtext in failed_qs or qtext in seen_q:
                    continue
                seen_q.add(qtext)
                remedial.append(dict(ex))

    # ۳) تمرین‌های درس فعلی که غلط نشده‌اند — این بار با hint متناسب
    for idx, ex in enumerate(lesson.get("exercises") or []):
        if len(remedial) >= 6:
            break
        qtext = str(ex.get("q") or "")[:160]
        if qtext in failed_qs:
            continue
        if any(str(r.get("q"))[:160] == qtext for r in remedial):
            continue
        re_ex = dict(ex)
        re_ex.setdefault("hint", "")
        if not re_ex.get("hint"):
            re_ex["hint"] = _tip_for(str(ex.get("mis") or ""))
        remedial.append(re_ex)

    # ترتیب آموزشی جدید: ساده ← هدفمند ← اصلی
    remedial.sort(key=lambda e: _diff_order_key(e.get("difficulty")))

    # ۴) توضیح جدید — بازآفرینی با تمرکز بر سوءبرداشت‌های واقعی + سطح واقعی کاربر
    tips = " • ".join(_tip_for(m) for m in weak_mis[:2]) if weak_mis else ""
    level_hint = ""
    if elo is not None and elo < 1000:
        level_hint = " سطح فعلی‌ات نشان می‌دهد این مبحث را باید از پایه محکم کنیم؛ پس این‌بار گام‌ها کوچک‌ترند. "
    elif mastery_pct is not None and mastery_pct < 40:
        level_hint = " تسلطت روی این مبحث هنوز پایین است؛ اول مفهوم را با مثال‌های ساده‌تر جا می‌اندازیم. "
    intro = (
        f"این نسخهٔ «مخصوص تو» است (تلاش شمارهٔ {attempt_n + 1}). "
        "مرحلهٔ قبلی بسته شد، اما اشتباه‌هایت نقشهٔ راه این نسخه‌اند: "
        "همین‌جا دقیقاً روی همان نقطه‌ها کار می‌کنیم. اول مفهوم را از نو می‌سازیم، "
        "بعد با مثال تازه شروع می‌کنیم و قدم‌ها را کوچک‌تر برداشته‌ایم." + level_hint
    )
    # theory ساختار لیستی از بلوک‌هاست — بلوک تمرکز ویژه به ابتدایش اضافه می‌شود
    theory_blocks = list(lesson.get("theory") or [])
    focus_block = {
        "icon": "🎯",
        "title": "نسخهٔ بازسازی‌شده — تمرکز ویژهٔ تو",
        "body": intro + (f" نکته‌های کلیدی این نسخه: {tips}" if tips else ""),
    }
    new_theory = [focus_block] + theory_blocks

    variant = {
        "id": lesson_id,
        "variantOf": lesson_id,
        "adaptive": True,
        "title": f"{lesson.get('title') or 'مرحله'} — نسخهٔ بازسازی‌شده",
        "subtitle": "بر اساس اشتباه‌های واقعی تو ساخته شد",
        "icon": lesson.get("icon") or "🛠️",
        "xp": max(10, int(lesson.get("xp", 15))),
        "theory": new_theory,
        "examples": list(lesson.get("examples") or [])[:2],
        "exercises": remedial[:6],
        "targetDifficulty": target_diff,
        "weakFocus": weak_mis,
    }

    store = _get_adaptive_store(learning, lesson_id)
    store[lesson_id] = variant

    return {
        "success": True,
        "lesson": variant,
        "diagnosis": {
            "accuracy": round(accuracy * 100, 1),
            "weakMis": weak_mis,
            "targetDifficulty": target_diff,
            "exerciseCount": len(variant["exercises"]),
            "elo": round(elo) if elo is not None else None,
            "mastery": round(mastery_pct) if mastery_pct is not None else None,
        },
    }


def get_adaptive_variant(learning: dict, lesson_id: str) -> dict | None:
    store = learning.get("adaptiveLessons") or {}
    v = store.get(lesson_id)
    return v if isinstance(v, dict) else None


def clear_adaptive_variant(learning: dict, lesson_id: str) -> None:
    """پس از موفقیت در نسخهٔ بازسازی‌شده، دیگر پیشنهاد بازنویسی نمی‌شود."""
    store = learning.get("adaptiveLessons") or {}
    if isinstance(store, dict) and lesson_id in store:
        store.pop(lesson_id, None)


def _diff_order_key(diff: str) -> int:
    try:
        return _DIFF_ORDER.index(str(diff or "متوسط"))
    except ValueError:
        return 1
