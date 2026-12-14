# -*- coding: utf-8 -*-
"""Adaptive Engine — راند ۳۱ (فاز ۱۰-۱۳).

این ماژول موتور تطبیقی پروژه است که با KB prerequisite graph کار می‌کند.
اگر دانش‌آموز در یک فصل/مبحث ضعیف است، به‌جای تکرار همان فصل، به‌عقب برمی‌گردد
و پیش‌نیازهای ضعیف را پیدا می‌کند — همان منطق remedial path.

فازها:
- فاز ۱۰: next topic/question/difficulty بر اساس mastery
- فاز ۱۱: تشخیص ضعف در skill-level (نه فقط topic-level)
- فاز ۱۲: Prerequisite Graph (از راند ۳۰ موجود است)
- فاز ۱۳: Remedial Path — مسیر جبرانی

استراتژی:
1. compute_weak_prereqs(user_id, grade, kind):
   از mastery کاربر، فصل‌های ضعیف + پیش‌نیازهای ضعیف آن‌ها را پیدا کن
2. suggest_remedial_path(user_id, grade, kind):
   مسیر جبرانی: weak_prereqs → مثال → تمرین ساده → تمرین متوسط → mastery check
3. suggest_next_topic(user_id, grade, kind):
   فصل بعدی پیشنهادی — اگر در prereq ضعیف است، remedial؛ وگرنه فصل بعدی
4. suggest_review(user_id, grade, kind):
   فصل‌هایی که زمان زیادی از مرورشان گذشته و need review دارند

هر تابع هرگز exception نمی‌دهد.
"""
from __future__ import annotations

import logging
import time
from typing import Any

logger = logging.getLogger("adaptive_engine")


# آستانه‌های ضعف
WEAK_ACCURACY_THRESHOLD = 0.5  # دقت زیر ۵۰٪ = ضعیف
WEAK_ELO_THRESHOLD = 1000      # Elo زیر ۱۰۰۰ = ضعیف
NEW_TOPIC_THRESHOLD = 3        # کمتر از ۳ تلاش = «بکر» (هنوز ارزیابی نشده)
REVIEW_TIME_DAYS = 14          # پس از ۱۴ روز، نیاز به مرور


def _safe_kb():
    try:
        from backend.knowledge_base import get_kb
        return get_kb()
    except Exception:
        return None


def _get_user_mastery(user_id: int) -> dict:
    """خواندن mastery کاربر از user_app_state.

    خروجی: {topic_id (str): {attempts, correct, elo, last_seen}}
    """
    if not user_id or user_id <= 0:
        return {}
    try:
        from backend.user_state import get_user_state
        state = get_user_state(user_id) or {}
        learning = state.get("learning") or {}
        return learning.get("topicMastery") or {}
    except Exception:
        return {}


def _chapter_mastery(chapter: dict, mastery: dict) -> dict:
    """محاسبه mastery یک فصل از روی topicId.

    خروجی: {attempts, correct, accuracy, elo, weak, fresh}
    """
    topic_id = chapter.get("topic_id")
    if topic_id is None:
        return {"attempts": 0, "correct": 0, "accuracy": None, "elo": None,
                "weak": True, "fresh": True, "status": "no_topic_id"}
    row = mastery.get(str(topic_id)) or {}
    try:
        attempts = int(row.get("attempts", 0) or 0)
        correct = int(row.get("correct", 0) or 0)
    except (TypeError, ValueError):
        attempts, correct = 0, 0
    accuracy = (correct / attempts) if attempts else None
    elo = None
    try:
        elo = float(row.get("elo") or 0)
    except (TypeError, ValueError):
        pass

    weak = False
    if attempts == 0:
        weak = False  # بکر = نه ضعیف نه قوی
    elif accuracy is not None and accuracy < WEAK_ACCURACY_THRESHOLD:
        weak = True
    elif elo is not None and elo > 0 and elo < WEAK_ELO_THRESHOLD:
        weak = True
    fresh = attempts < NEW_TOPIC_THRESHOLD

    status = "fresh" if fresh else ("weak" if weak else "ok")
    return {
        "attempts": attempts, "correct": correct,
        "accuracy": accuracy, "elo": elo,
        "weak": weak, "fresh": fresh, "status": status,
    }


def compute_weak_prereqs(user_id: int, grade: str, kind: str = "official") -> dict:
    """تشخیص فصل‌های ضعیف + پیش‌نیازهای ضعیف آن‌ها.

    خروجی: {
        "grade": str, "kind": str,
        "weak_chapters": [{"num","title","mastery","weak_prereqs":[...]}],
        "remedial_chapters": [{"num","title","for_chapter": num, "weak_prereqs":[...]}],
        "summary": str (پیام فارسی برای کاربر)
    }
    """
    kb = _safe_kb()
    if not kb:
        return {"available": False, "reason": "knowledge_base_unavailable"}
    chapters = kb.chapters(grade, kind)
    if not chapters:
        return {"available": False, "reason": "no_chapters"}
    mastery = _get_user_mastery(user_id)

    weak_chapters = []
    remedial_chapters: list[dict] = []
    for ch in chapters:
        m = _chapter_mastery(ch, mastery)
        if not m["weak"]:
            continue
        weak_chapters.append({
            "num": ch["num"],
            "title": ch["title"],
            "mastery": m,
            "weak_prereqs": [],  # fill بعداً
        })
        # پیدا کردن prereqهای ضعیف برای این فصل
        prereqs = ch.get("prereq") or []
        weak_prereq_nums = []
        for p in prereqs:
            ch_p = kb.chapter(grade, kind, p)
            if ch_p:
                m_p = _chapter_mastery(ch_p, mastery)
                if m_p["weak"] or m_p["fresh"]:
                    weak_prereq_nums.append({
                        "num": p, "title": ch_p["title"],
                        "status": m_p["status"],
                    })
        if weak_prereq_nums:
            remedial_chapters.append({
                "num": ch["num"], "title": ch["title"],
                "for_chapter": ch["num"],
                "weak_prereqs": weak_prereq_nums,
            })

    # merge — weak_chapters را هم weak_prereqs پر کن
    for w in weak_chapters:
        matching = next((r for r in remedial_chapters if r["num"] == w["num"]), None)
        if matching:
            w["weak_prereqs"] = matching["weak_prereqs"]

    summary = ""
    if not weak_chapters:
        # تشخیص: آیا هیچ تلاشی ثبت شده یا همه فصل‌ها بکر هستند؟
        any_attempts = any(
            (m := _chapter_mastery(ch, mastery)) and m["attempts"] > 0
            for ch in chapters
        )
        if not any_attempts:
            summary = "هنوز تلاشی نکرده‌اید؛ از فصل اول شروع کنید — سیستم با شما سازگار می‌شود."
        else:
            summary = "وضعیت شما در این پایه خوب است؛ همهٔ فصل‌ها ارزیابی شده‌اند."
    elif remedial_chapters:
        first = remedial_chapters[0]
        prereq_titles = [p["title"] for p in first["weak_prereqs"][:2]]
        summary = (f"در فصل «{first['title']}» ضعیف‌تر از حد انتظار هستید؛ "
                   f"احتمالاً به‌خاطر ضعف در پیش‌نیازها: {', '.join(prereq_titles)}. "
                   "پیشنهاد می‌کنیم اول این پیش‌نیازها را مرور کنید.")
    else:
        titles = [w["title"] for w in weak_chapters[:3]]
        summary = f"در فصل‌های «{', '.join(titles)}» جای رشد دارید. تمرین‌های این فصل را ادامه دهید."

    return {
        "available": True,
        "grade": grade, "kind": kind,
        "weak_chapters": weak_chapters,
        "remedial_chapters": remedial_chapters,
        "summary": summary,
    }


def suggest_remedial_path(user_id: int, grade: str, kind: str = "official",
                          chapter_num: int | None = None) -> dict:
    """مسیر جبرانی برای یک فصل (یا فصل اول ضعیف اگر chapter_num داده نشد).

    خروجی: {
        "target_chapter": {num, title},
        "prereq_path": [{num, title, status, step}],
        "remedial_steps": [{step, action, description}],
        "summary": str
    }
    """
    kb = _safe_kb()
    if not kb:
        return {"available": False, "reason": "knowledge_base_unavailable"}
    chapters = kb.chapters(grade, kind)
    if not chapters:
        return {"available": False, "reason": "no_chapters"}
    mastery = _get_user_mastery(user_id)

    # انتخاب فصل هدف
    target = None
    if chapter_num is not None:
        target = kb.chapter(grade, kind, chapter_num)
    if not target:
        # پیدا کردن اولین فصل ضعیف با prereq ضعیف
        weak = compute_weak_prereqs(user_id, grade, kind)
        for r in weak.get("remedial_chapters", []):
            target = kb.chapter(grade, kind, r["num"])
            break
    if not target:
        # هیچ فصل ضعیف با prereq ضعیف نیست — first weak
        weak = compute_weak_prereqs(user_id, grade, kind)
        if weak.get("weak_chapters"):
            target = kb.chapter(grade, kind, weak["weak_chapters"][0]["num"])
    if not target:
        return {"available": True, "summary": "ضعفی برای مسیر جبرانی پیدا نشد. مسیر اصلی را ادامه دهید.",
                "target_chapter": None, "prereq_path": [], "remedial_steps": []}

    # زنجیره‌ی prereq کامل
    from backend.knowledge_base.graph import prereq_chain
    chain = prereq_chain(chapters, target["num"])
    prereq_path = []
    for n in chain:
        ch = kb.chapter(grade, kind, n)
        if not ch:
            continue
        m = _chapter_mastery(ch, mastery)
        prereq_path.append({
            "num": n,
            "title": ch["title"],
            "status": m["status"],
            "step": len(prereq_path) + 1,
        })

    # remedial steps — قدم‌های مشخص برای مسیر جبرانی
    remedial_steps = [
        {"step": 1, "action": "review",
         "description": f"درسنامهٔ فصل «{prereq_path[0]['title'] if prereq_path else target['title']}» را در مسیر یادگیری بخوان."},
        {"step": 2, "action": "example",
         "description": "مثال‌های حل‌شدهٔ همین فصل را مرور کن؛ نکته‌های کلیدی را یادداشت کن."},
        {"step": 3, "action": "easy_practice",
         "description": "۳ تمرین ساده از همین فصل را حل کن (آزمون تطبیقی، سطح easy)."},
        {"step": 4, "action": "medium_practice",
         "description": "۳ تمرین متوسط حل کن — اگر پاسخ نادرست بود، Hint ۱ بگیر و دوباره سعی کن."},
        {"step": 5, "action": "mastery_check",
         "description": "آزمون mastery check از همین فصل بده — اگر دقت ≥ ۸۰٪ بود، به گام بعدی برو."},
        {"step": 6, "action": "return",
         "description": f"حالا به فصل «{target['title']}» برگرد و تمرین‌های آن را امتحان کن."},
    ]

    summary = (f"مسیر جبرانی برای فصل «{target['title']}»: "
               f"ابتدا {len(prereq_path)} فصل پیش‌نیاز را مرور کن، بعد به فصل اصلی برگرد.")
    return {
        "available": True,
        "target_chapter": {"num": target["num"], "title": target["title"]},
        "prereq_path": prereq_path,
        "remedial_steps": remedial_steps,
        "summary": summary,
    }


def suggest_next_topic(user_id: int, grade: str, kind: str = "official") -> dict:
    """فصل بعدی پیشنهادی — اگر weak_prereqs دارد، remedial؛ وگرنه فصل بعدی ردیف یا ضعیف‌ترین.

    خروجی: {"suggested_chapter": {...}, "reason": str, "is_remedial": bool}
    """
    kb = _safe_kb()
    if not kb:
        return {"available": False, "reason": "knowledge_base_unavailable"}
    chapters = kb.chapters(grade, kind)
    if not chapters:
        return {"available": False, "reason": "no_chapters"}
    mastery = _get_user_mastery(user_id)

    # ۱) اگر فصلی با prereq ضعیف داریم → remedial
    weak = compute_weak_prereqs(user_id, grade, kind)
    if weak.get("remedial_chapters"):
        first = weak["remedial_chapters"][0]
        first_prereq = first["weak_prereqs"][0]
        return {
            "available": True,
            "suggested_chapter": {
                "num": first_prereq["num"],
                "title": first_prereq["title"],
                "kind": "remedial_prereq",
            },
            "reason": (f"به‌نظر می‌رسد مشکل از فصل «{first_prereq['title']}» است — پیش‌نیاز "
                       f"فصل «{first['title']}» که در آن ضعیف هستید."),
            "is_remedial": True,
            "for_chapter": first["num"],
        }

    # ۲) weakest chapter (با دقت پایین‌تر یا fresh با تعداد کم)
    weakest = None
    weakest_score = float("inf")
    for ch in chapters:
        m = _chapter_mastery(ch, mastery)
        if m["status"] == "no_topic_id":
            continue
        # score: (accuracy or 0.5) + (elo or 1000) / 2000 — کمتر یعنی ضعیف‌تر
        acc_score = m["accuracy"] if m["accuracy"] is not None else 0.5
        elo_score = (m["elo"] or 1000) / 2000
        # fresh chapters get priority to be tried first (low score)
        if m["fresh"]:
            score = acc_score + elo_score - 0.5
        else:
            score = acc_score + elo_score
        if score < weakest_score:
            weakest_score = score
            weakest = ch

    if weakest:
        m = _chapter_mastery(weakest, mastery)
        reason = "این فصل هنوز به‌خوبی ارزیابی نشده — امتحانش کن." if m["fresh"] \
            else "در این فصل ضعیف‌تر از حد انتظار هستید — تمرین‌های بیشتری حل کن."
        return {
            "available": True,
            "suggested_chapter": {
                "num": weakest["num"],
                "title": weakest["title"],
                "kind": "weakest" if not m["fresh"] else "fresh",
            },
            "reason": reason,
            "is_remedial": False,
        }

    return {"available": False, "reason": "no_chapters_with_mastery"}


def _topic_last_seen_ts(row: dict) -> float | None:
    """آخرین تمرین مبحث — راند ۳۲: «lastAt» (ISO، نوشته‌شده توسط _apply_elo_results)
    یا «last_seen» (epoch قدیمی). None = تاریخ معتبر نیست."""
    if not isinstance(row, dict):
        return None
    raw = str(row.get("lastAt") or "").strip()
    if raw:
        try:
            from datetime import datetime, timezone as _tz
            dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=_tz.utc)  # lastAt با utcnow نوشته می‌شود
            return dt.timestamp()
        except (ValueError, TypeError):
            pass
    raw2 = row.get("last_seen")
    if raw2:
        try:
            return float(raw2)
        except (TypeError, ValueError):
            return None
    return None


def suggest_review(user_id: int, grade: str, kind: str = "official") -> dict:
    """فصل‌هایی که زمان زیادی از مرورشان گذشته (با تاریخ آخرین تمرین).

    خروجی: {"review_chapters": [{"num","title","days_since"}], "summary": str}
    """
    kb = _safe_kb()
    if not kb:
        return {"available": False, "reason": "knowledge_base_unavailable"}
    chapters = kb.chapters(grade, kind)
    mastery = _get_user_mastery(user_id)
    now = time.time()

    review_list = []
    for ch in chapters:
        topic_id = ch.get("topic_id")
        if topic_id is None:
            continue
        row = mastery.get(str(topic_id)) or {}
        last_ts = _topic_last_seen_ts(row)
        if last_ts is None:
            continue
        days = (now - last_ts) / 86400
        if days >= REVIEW_TIME_DAYS:
            review_list.append({
                "num": ch["num"],
                "title": ch["title"],
                "days_since": int(days),
            })

    review_list.sort(key=lambda d: -d["days_since"])
    review_list = review_list[:5]

    if not review_list:
        return {"available": True, "review_chapters": [],
                "summary": "هیچ فصلی نیاز به مرور ندارد."}

    titles = [r["title"] for r in review_list[:3]]
    summary = f"این فصل‌ها مدت‌هاست مرور نشده‌اند: {', '.join(titles)}. مرور کوتاه توصیه می‌شود."
    return {"available": True, "review_chapters": review_list, "summary": summary}


def suggest_difficulty_adjustment(user_id: int, topic_id: int) -> dict:
    """برای یک مبحث مشخص، افزایش یا کاهش difficulty را پیشنهاد بده.

    خروجی: {"current_level": str, "suggested_level": str, "reason": str}
    levels: easy, medium, hard, challenge
    """
    mastery = _get_user_mastery(user_id)
    row = mastery.get(str(topic_id)) or {}
    try:
        attempts = int(row.get("attempts", 0) or 0)
        correct = int(row.get("correct", 0) or 0)
    except (TypeError, ValueError):
        attempts, correct = 0, 0
    accuracy = (correct / attempts) if attempts else None
    try:
        elo = float(row.get("elo") or 0)
    except (TypeError, ValueError):
        elo = 0

    if attempts == 0:
        return {"current_level": "easy", "suggested_level": "easy",
                "reason": "هنوز تلاش نکرده‌اید؛ از ساده شروع کنید."}
    if accuracy is None or attempts < 3:
        return {"current_level": "easy", "suggested_level": "easy",
                "reason": "تلاش‌هایتان کم است؛ چند تمرین ساده‌تر حل کنید تا سنجش دقیق‌تر شود."}

    if accuracy >= 0.85 and elo >= 1300:
        return {"current_level": "medium", "suggested_level": "hard",
                "reason": f"دقت {int(accuracy*100)}٪ و Elo {int(elo)} — وقت Challenge است!"}
    if accuracy >= 0.7:
        return {"current_level": "easy", "suggested_level": "medium",
                "reason": f"دقت {int(accuracy*100)}٪ — خوب است؛ تمرین‌های متوسط را امتحان کنید."}
    if accuracy >= 0.5:
        return {"current_level": "medium", "suggested_level": "easy",
                "reason": f"دقت {int(accuracy*100)}٪ — به تمرین‌های ساده‌تر برگردید و پایه را محکم کنید."}
    return {"current_level": "easy", "suggested_level": "easy",
            "reason": f"دقت {int(accuracy*100)}٪ — پیش‌نیازها را مرور کنید و بعد ادامه دهید."}
