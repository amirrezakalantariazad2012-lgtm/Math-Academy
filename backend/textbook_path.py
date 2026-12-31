"""مسیر یادگیری «آموزش کتب درسی» — موتور دوئولینگویی روی درسنامهٔ کتاب‌های رسمی.

بخش دوم مسیر یادگیری، دقیقاً بر اساس کتاب‌های ریاضی هفتم/هشتم/نهم (چاپ ۱۴۰۴):
هر فصل = یک واحدِ فصلی، هر درس = درسنامهٔ کامل + تمرین دوئولینگویی، آخر هر فصل آزمون.

پیمایش «درس بعدی»: درسِ بعدیِ همین فصل (ریزدرس‌های …-sN هم در فهرست درس‌های فصل
هستند) → بعد از آخرین درس، آزمون همان فصل → بعد از قبولی آزمون فصل، اولین درسِ فصل بعدی.

پیشرفت داخل blob «learning» ذخیره می‌شود (کلیدهای textbook / textbookTests)
تا با همان خط همگام‌سازی state بین دستگاه‌ها جابه‌جا شود.
"""
from __future__ import annotations

import datetime as _dt
import random
import re

from backend import textbook_content as _content
from backend.learning_path import (
    extract_learning_state,
    gamification_snapshot,
    register_activity_xp,
    update_quest_progress,
    _apply_elo_results,
    _update_skill_mastery,
    _as_learning,
    _normalize_learning,
    _today,
)

TB_LESSON_XP = 15      # base XP for a textbook lesson run
TB_PERFECT_BONUS = 5
TB_FIRST_CLEAR_BONUS = 10
TB_TEST_XP = 40
TB_TEST_FIRST_PASS_BONUS = 20
CHAPTER_TEST_QUESTIONS = 8
CHAPTER_TEST_PASS = 0.7


def _tb_progress(learning: dict) -> dict:
    tb = learning.get("textbook")
    if not isinstance(tb, dict):
        tb = {}
        learning["textbook"] = tb
    return tb


def _tb_tests(learning: dict) -> dict:
    tb = learning.get("textbookTests")
    if not isinstance(tb, dict):
        tb = {}
        learning["textbookTests"] = tb
    return tb


def resolve_textbook_grade(grade: str | None) -> str | None:
    grade = str(grade or "").strip()
    return grade if grade in _content.grades() else None


def get_textbook_path(state: dict, grade: str) -> dict:
    """کتاب پایهٔ داده‌شده + وضعیت قفل/پیشرفت هر درس (سرور-محور)."""
    learning = extract_learning_state(state)
    book = _content.get_book(grade)
    if not book:
        return {"grade": grade, "chapters": [], "totalLessons": 0, "completedLessons": 0}
    progress = _tb_progress(learning)
    tests = _tb_tests(learning)

    chapters_out = []
    prev_chapter_done = True  # فصل ۱ همیشه باز است
    total = done = 0
    for ch in book["chapters"]:
        lessons_out = []
        prev_done = True
        ch_done = 0
        for lesson in ch["lessons"]:
            p = progress.get(lesson["id"]) or {}
            completed = bool(p.get("completed"))
            if completed:
                st = "done"
            elif prev_done and prev_chapter_done:
                st = "active"
            else:
                st = "locked"
            lessons_out.append({
                "id": lesson["id"],
                "num": lesson.get("num"),
                "title": lesson["title"],
                "icon": lesson.get("icon") or "📘",
                "pages": lesson.get("pages") or "",
                "summary": lesson.get("summary") or "",
                "xp": TB_LESSON_XP,
                "exerciseCount": len(lesson.get("exercises") or []),
                "state": st,
                "stars": int(p.get("stars", 0)),
                "bestAccuracy": p.get("bestAccuracy"),
                "hasTheory": bool(lesson.get("sections")),
                # راند ۷: ریزدرس‌های خوشه‌ای — گروهِ درسِ کتاب برای سرصفحه‌های مسیر
                "group": lesson.get("group") or "",
                "kind": lesson.get("kind") or "core",
            })
            total += 1
            if completed:
                ch_done += 1
                done += 1
                prev_done = True
            else:
                prev_done = False

        test_p = tests.get(ch["id"]) or {}
        pool_size = sum(len(l.get("exercises") or []) for l in ch["lessons"])
        chapter_state = "done" if (ch_done == len(ch["lessons"]) and ch["lessons"]) else (
            "active" if prev_chapter_done else "locked"
        )
        chapters_out.append({
            "id": ch["id"],
            "num": ch.get("num"),
            "title": ch["title"],
            "icon": ch.get("icon") or "📗",
            "color": ch.get("color") or "#7ab648",
            "pages": ch.get("pages") or "",
            "intro": ch.get("intro") or "",
            "state": chapter_state,
            "lessons": lessons_out,
            "doneCount": ch_done,
            "lessonCount": len(ch["lessons"]),
            "test": {
                "id": ch["id"],
                "title": f"آزمون پایان فصل {ch.get('num')}: {ch['title']}",
                "questionCount": max(1, min(CHAPTER_TEST_QUESTIONS, pool_size)),
                "passed": bool(test_p.get("passed")),
                "bestAccuracy": test_p.get("bestAccuracy"),
            },
        })
        prev_chapter_done = prev_chapter_done and (ch_done == len(ch["lessons"]) and bool(ch["lessons"]))

    return {
        "grade": grade,
        "bookTitle": book["title"],
        "sourceNote": book["sourceNote"],
        "chapters": chapters_out,
        "totalLessons": total,
        "completedLessons": done,
        **gamification_snapshot(learning),
    }


def get_tb_lesson(lesson_id: str):
    info = _content.get_lesson(lesson_id)
    if not info:
        return None
    lesson = info["lesson"]
    ch = info["chapter"]
    return {
        "lesson": lesson,
        "chapter": {"id": ch["id"], "num": ch.get("num"), "title": ch["title"], "topicIds": ch.get("topicIds") or []},
        "grade": info["grade"],
    }


def complete_tb_lesson(state: dict, lesson_id: str, results: list[dict], hearts_left: int) -> dict:
    """ثبت نتیجهٔ تمرین یک درس کتاب درسی: ستاره، XP، جواهر، تسلط، مأموریت روزانه."""
    learning = extract_learning_state(state)
    info = get_tb_lesson(lesson_id)
    if not info:
        return {"success": False, "error": "درس یافت نشد"}

    total = len(results)
    correct = sum(1 for r in results if r.get("correct"))
    accuracy = (correct / total) if total else 0.0

    topic_ids = info["chapter"].get("topicIds") or []
    if topic_ids:
        chunk = max(1, len(results) // len(topic_ids))
        remaining = list(results)
        for t in topic_ids:
            part, remaining = remaining[:chunk], remaining[chunk:]
            if part:
                _apply_elo_results(
                    learning, t,
                    [{"correct": bool(r.get("correct")), "difficulty": r.get("difficulty") or "متوسط"} for r in part],
                    k=12,
                )

    if int(hearts_left or 0) <= 0 and accuracy < 0.5:
        update_quest_progress(learning, "quiz")
        return {
            "success": False,
            "error": "hearts",
            "message": "قلب‌هایت تمام شد! درسنامه را یک بار دیگر بخوان و برگرد 💪",
            "accuracy": round(accuracy * 100, 1),
        }

    progress = _tb_progress(learning)
    prev = progress.get(lesson_id) or {}
    first_time = not prev.get("completed")

    stars = 3 if accuracy >= 0.95 else (2 if accuracy >= 0.7 else (1 if accuracy >= 0.4 else 0))
    best = max(float(prev.get("bestAccuracy") or 0), accuracy)

    xp_award = TB_LESSON_XP
    if accuracy >= 0.95:
        xp_award += TB_PERFECT_BONUS
    if first_time:
        xp_award += TB_FIRST_CLEAR_BONUS
    gems_award = 2 if first_time else 0
    # راند ۴۵: جواهرِ درس کتاب درسی قبلاً محاسبه می‌شد ولی به کیف وصل نمی‌شد
    if gems_award:
        learning["gems"] = int(learning.get("gems", 0) or 0) + gems_award

    progress[lesson_id] = {
        "completed": True,
        "completedAt": _dt.datetime.now(_dt.timezone.utc).replace(tzinfo=None).isoformat(),
        "stars": max(stars, int(prev.get("stars", 0))),
        "bestAccuracy": round(best, 3),
        "attempts": int(prev.get("attempts", 0)) + 1,
    }
    # آینهٔ پیشرفت در مسیرِ فصلی (همان درس با همان شناسه در مسیر یادگیری هم هست)
    if not isinstance(learning.get("progress"), dict):
        learning["progress"] = {}
    learning["progress"][lesson_id] = dict(progress[lesson_id], nextReviewDays=_review_days_of(accuracy))

    _update_skill_mastery(learning, f"tb:{lesson_id}", accuracy)
    update_quest_progress(learning, "lesson")
    if accuracy >= 1.0:
        update_quest_progress(learning, "perfect")

    streak_increased = (learning.get("streak") or {}).get("lastActiveDate") != _today()
    gam = register_activity_xp(learning, xp_award)
    gam["streakIncreased"] = streak_increased

    # درس بعدی همین فصل؛ اگر آخرین درس بود، آزمون فصل
    # get_tb_lesson فقط خلاصهٔ فصل را برمی‌گرداند؛ فهرست درس‌ها از خودِ فصل کتاب خوانده می‌شود
    ch_lessons = (_content.get_chapter(info["chapter"]["id"]) or {}).get("lessons") or []
    next_id = None
    for i, l in enumerate(ch_lessons):
        if l["id"] == lesson_id and i + 1 < len(ch_lessons):
            next_id = ch_lessons[i + 1]["id"]
            break
    if next_id is None:
        next_id = f"test:{info['chapter']['id']}"

    return {
        "success": True,
        "completed": True,
        "xpAward": xp_award,
        "gemsAward": gems_award,
        "accuracy": round(accuracy * 100, 1),
        "correct": correct,
        "total": total,
        "stars": stars,
        "firstTime": first_time,
        "nextLessonId": next_id,
        **gam,
    }


def build_chapter_test(chapter_id: str):
    ch = _content.get_chapter(chapter_id)
    if not ch:
        return None
    pool = []
    for l in ch.get("lessons", []):
        for ex in l.get("exercises", []):
            pool.append(ex)
    rng = random.Random(str(chapter_id))
    rng.shuffle(pool)
    questions = pool[:CHAPTER_TEST_QUESTIONS]
    if not questions:
        return None
    return {
        "chapterId": ch["id"],
        "title": f"آزمون پایان فصل {ch.get('num')}: {ch['title']}",
        "xpReward": TB_TEST_XP,
        "questions": questions,
    }


def _review_days_of(accuracy: float) -> int:
    return 1 if accuracy < 0.7 else (3 if accuracy < 0.9 else 4)


def _next_chapter_first_lesson(grade: str, num: int) -> str | None:
    """اولین درسِ فصل بعدی کتاب — برای دکمهٔ «درس بعدی» بعد از آزمون فصل."""
    nxt = _content.get_chapter(f"tb-g{grade}-c{num + 1}")
    lessons = (nxt or {}).get("lessons") or []
    return lessons[0]["id"] if lessons else None


def complete_chapter_test(state: dict, chapter_id: str, results: list[dict]) -> dict:
    learning = extract_learning_state(state)
    ch = _content.get_chapter(chapter_id)
    if not ch:
        return {"success": False, "error": "آزمون فصل یافت نشد"}

    total = len(results)
    correct = sum(1 for r in results if r.get("correct"))
    accuracy = (correct / total) if total else 0.0
    passed = accuracy >= CHAPTER_TEST_PASS

    tests = _tb_tests(learning)
    prev = tests.get(chapter_id) or {}
    first_pass = passed and not prev.get("passed")

    xp_award = TB_TEST_XP if passed else 5
    if first_pass:
        xp_award += TB_TEST_FIRST_PASS_BONUS

    tests[chapter_id] = {
        "passed": bool(passed) or bool(prev.get("passed")),
        "bestAccuracy": round(max(float(prev.get("bestAccuracy") or 0), accuracy), 3),
        "completedAt": _dt.datetime.now(_dt.timezone.utc).replace(tzinfo=None).isoformat(),
    }

    topic_ids = ch.get("topicIds") or []
    if topic_ids:
        per = max(1, len(results) // len(topic_ids))
        remaining = list(results)
        for t in topic_ids:
            part, remaining = remaining[:per], remaining[per:]
            if part:
                _apply_elo_results(
                    learning, t,
                    [{"correct": bool(r.get("correct")), "difficulty": r.get("difficulty") or "متوسط"} for r in part],
                    k=16,
                )

    update_quest_progress(learning, "quiz")
    gam = register_activity_xp(learning, xp_award)

    # راند ۴۵: پیمایش «درس بعدی» — بعد از قبولی آزمون فصل، اولین درس فصل بعدی
    next_id = None
    try:
        m = re.match(r"tb-g([789])-c(\d+)$", str(chapter_id))
        if m and passed:
            next_id = _next_chapter_first_lesson(m.group(1), int(m.group(2)))
    except Exception:
        next_id = None

    return {
        "success": True,
        "passed": passed,
        "nextLessonId": next_id,
        "xpAward": xp_award,
        "message": (
            "فصل تمام شد! آفرین قهرمان 🎉" if passed
            else "برای قبولی به ۷۰٪ نیاز داری — درسنامه‌های فصل را دوباره مرور کن 💪"
        ),
        **gam,
    }


def textbook_stats() -> dict:
    """گزارش سلامت محتوا: تعداد فصل/درس هر پایه."""
    out = {}
    for g in _content.grades():
        book = _content.get_book(g) or {}
        out[g] = {
            "chapters": len(book.get("chapters", [])),
            "lessons": sum(len(c.get("lessons", [])) for c in book.get("chapters", [])),
        }
    return out
