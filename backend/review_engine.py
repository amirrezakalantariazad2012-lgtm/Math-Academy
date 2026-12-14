# -*- coding: utf-8 -*-
"""Review Engine — راند ۳۲ (فاز ۱۵ — موتور مرور شخصی‌سازی‌شده).

تا اینجا «مرور» فقط یک لیست پیشنهادی فصل بود (adaptive_engine.suggest_review).
این ماژول جلسه‌ی مرورِ واقعی می‌سازد:

  دانش‌آموز قوی   → مرور کوتاه (۸ سؤال، سطح متوسط/سخت، بدون درسنامه)
  دانش‌آموز متوسط → مرور استاندارد (۱۰ سؤال، ترکیبی)
  دانش‌آموز ضعیف  → مرور عمیق (۱۲ سؤال، ساده‌محور + کارت‌های درسنامه)

منابع انتخاب سؤال (به ترتیب اولویت):
  ۱) mistakeLog — اشتباهات سررسیدشده (spaced repetition از mistake_log)
  ۲) skillMastery — مهارت‌های ضعیف (mastery < 0.6)
  ۳) topicMastery — مبحث‌های کهنه (بیش از ۱۴ روز از آخرین تمرین)
  ۴) fallback — تمرین‌های درس‌های نیمه‌کاره (اگر هیچ‌کدام نبود)

جریان کامل:
  build_review_plan(user_id)  → نقشه‌ی مرور + پروفایل قدرتمندی + دلایل فارسی
  start_review_session(uid)   → ترکیب سؤال‌ها (+ کارت درسنامه برای ضعیف‌ها)
  complete_review_session(…)  → رفع اشتباه + Elo + skillMastery + XP + reviewLog

هر تابع هرگز exception به بیرون نمی‌دهد.
"""
from __future__ import annotations

import logging
import random
import time
from datetime import datetime, timezone

from backend.mistake_log import due_mistakes, resolve_review, resolve_review_by_id, mistake_stats

logger = logging.getLogger("review_engine")

# ── تنظیمات ──
WEAK_SKILL_THRESHOLD = 0.6     # mastery مهارت زیر ۶۰٪ = ضعیف
STALE_TOPIC_DAYS = 14           # بیش از ۱۴ روز بدون تمرین = کهنه
SIZING = {                      # اندازه‌ی جلسه بر اساس پروفایل
    "weak":   {"total": 12, "easy": 0.6, "theory": True},
    "medium": {"total": 10, "easy": 0.4, "theory": False},
    "strong": {"total": 8,  "easy": 0.2, "theory": False},
}
_MAX_PER_LESSON = 3             # از هر درس حداکثر ۳ سؤال در یک جلسه


# ───────────────────────── helpers: state ─────────────────────────

def _load_state(user_id: int):
    try:
        from backend.gamification import _load_state
        return _load_state(user_id)
    except Exception:
        return None


def _save_state(user_id: int, state: dict) -> None:
    try:
        from backend.gamification import _save_state
        _save_state(user_id, state)
    except Exception:
        logger.exception("review_engine: save state failed")


def _learning_of(state: dict) -> dict:
    learning = (state or {}).get("learning") or {}
    return learning if isinstance(learning, dict) else {}


def _profile_of(user_id: int) -> dict:
    try:
        from backend.user_state import get_user_profile
        return get_user_profile(user_id) or {}
    except Exception:
        return {}


def _resolve_grade(user_id: int) -> str:
    try:
        from backend.learning_content import resolve_grade
        prof = _profile_of(user_id)
        return resolve_grade(prof.get("grade")) or "8"
    except Exception:
        return "8"


# ───────────────────────── helpers: content ─────────────────────────

def _all_lessons_index() -> dict[str, dict]:
    """lesson_id → lesson dict — شامل درس‌های مسیر + کتاب درسی + سمپاد."""
    index: dict[str, dict] = {}
    try:
        from backend.learning_content import iter_all_lessons
        for l in iter_all_lessons():
            if isinstance(l, dict) and l.get("id"):
                index[str(l["id"])] = l
    except Exception:
        pass
    try:  # کتاب درسی (فصل‌محور)
        from backend import textbook_content
        for lid in textbook_content.lesson_ids():
            info = textbook_content.get_lesson(lid)
            if info and info.get("lesson"):
                index[str(lid)] = info["lesson"]
    except Exception:
        pass
    return index


def _difficulty_mix(profile: str, count: int) -> list[str]:
    """ترکیب سختی بر اساس پروفایل: ['easy'|'medium'|'hard'] به تعداد count."""
    easy_share = SIZING[profile]["easy"]
    n_easy = round(count * easy_share)
    n_hard = round((count - n_easy) * (0.2 if profile == "strong" else 0.0))
    n_medium = count - n_easy - n_hard
    mix = ["easy"] * n_easy + ["medium"] * n_medium + ["hard"] * max(0, n_hard)
    return (mix + ["medium"] * count)[:count]


def _lesson_by_skill_key(lessons: dict, skill_key: str) -> dict | None:
    """یافتن درس از کلید skillMastery — درس‌های کتاب درسی با پیشوند «tb:» ذخیره می‌شوند."""
    if not skill_key:
        return None
    lid = str(skill_key)
    if lid.startswith("tb:"):
        lid = lid[3:]
    return lessons.get(lid) or (lessons.get(str(skill_key)) if str(skill_key) in lessons else None)


def _pick_exercises(lesson: dict, difficulties: list[str], rng: random.Random,
                    used_texts: set) -> list[dict]:
    """انتخاب تمرین از یک درس با ترجیح سختی‌های خواسته‌شده."""
    pool = [e for e in (lesson.get("exercises") or []) if isinstance(e, dict) and e.get("q")]
    picked: list[dict] = []
    for dif in difficulties:
        candidates = [
            e for e in pool
            if (e.get("difficulty") or "متوسط") == dif and e.get("q") not in used_texts
        ]
        if not candidates:  # سختی خواسته‌شده نبود — هر چیزی که مانده
            candidates = [e for e in pool if e.get("q") not in used_texts]
        if not candidates:
            break
        ex = rng.choice(candidates)
        used_texts.add(ex["q"])
        picked.append(ex)
        if len(picked) >= _MAX_PER_LESSON:
            break
    return picked


def _bank_questions(topic_id: int, limit: int, rng: random.Random,
                    used_texts: set) -> list[dict]:
    """سؤال MCQ از بانک سؤال دیتابیس برای یک مبحث."""
    try:
        from backend.database import get_db
        conn = get_db()
        try:
            rows = conn.execute(
                "SELECT q.id, q.text, q.options, q.correct, q.explanation, q.hint, "
                "q.difficulty, q.topic_id, t.title AS topic_title "
                "FROM questions q JOIN topics t ON t.id = q.topic_id "
                "WHERE q.topic_id = %s ORDER BY RANDOM() LIMIT %s",
                (int(topic_id), int(limit) * 3),
            ).fetchall()
        finally:
            conn.close()
        import json as _json
        out = []
        for r in rows or []:
            try:
                text = (r["text"] or "").strip()
                if not text or text in used_texts:
                    continue
                options = _json.loads(r["options"] or "[]")
                if not isinstance(options, list) or len(options) < 2:
                    continue
                used_texts.add(text)
                out.append({
                    "type": "mcq",
                    "q": text,
                    "options": options,
                    "answer": r["correct"],
                    "explain": (r["explanation"] or "").strip(),
                    "hint": (r["hint"] or "").strip() or None,
                    "difficulty": r["difficulty"] or "متوسط",
                    "topicId": r["topic_id"],
                    "topicTitle": r["topic_title"],
                })
                if len(out) >= limit:
                    break
            except Exception:
                continue
        return out
    except Exception:
        return []


# ───────────────────────── plan ─────────────────────────

def _topic_last_ts(v: dict) -> float | None:
    """آخرین تمرین مبحث — «lastAt» (ISO) یا «last_seen» (epoch). None = هرگز."""
    if not isinstance(v, dict):
        return None
    raw = str(v.get("lastAt") or "").strip()
    if raw:
        try:
            from datetime import datetime, timezone as _tz
            dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=_tz.utc)  # lastAt با utcnow نوشته می‌شود
            return dt.timestamp()
        except (ValueError, TypeError):
            pass
    raw2 = v.get("last_seen")
    if raw2:
        try:
            return float(raw2)
        except (TypeError, ValueError):
            return None
    return None


def _student_profile(learning: dict) -> str:
    """قدرت کلی دانش‌آموز: از دقت درس‌های اخیر + Elo میانگین."""
    skill = learning.get("skillMastery") or {}
    recent = sorted(
        [v for v in skill.values() if isinstance(v, dict) and v.get("attempts")],
        key=lambda v: str(v.get("lastAt") or ""),
        reverse=True,
    )[:8]
    if not recent:
        # سابقه‌ای نیست — از Elo مباحث
        tm = learning.get("topicMastery") or {}
        elos = [float(v.get("elo") or 0) for v in tm.values() if isinstance(v, dict)]
        if not elos:
            return "medium"
        avg_elo = sum(elos) / len(elos)
        return "strong" if avg_elo >= 1250 else ("weak" if avg_elo < 1000 else "medium")
    accuracies = []
    for v in recent:
        try:
            acc = float(v.get("mastery") or 0)
        except (TypeError, ValueError):
            acc = 0.0
        accuracies.append(min(1.0, max(0.0, acc)))
    avg = sum(accuracies) / len(accuracies)
    return "strong" if avg >= 0.8 else ("weak" if avg < 0.5 else "medium")


def build_review_plan(user_id: int) -> dict:
    """نقشه‌ی مرور — چه چیزهایی چرا باید مرور شوند (بدون سؤال)."""
    try:
        state = _load_state(user_id)
        if not state:
            return {"available": False, "reason": "no_state"}
        learning = _learning_of(state)
        grade = _resolve_grade(user_id)
        profile = _student_profile(learning)

        # ۱) اشتباهات سررسیدشده
        due = due_mistakes(learning, limit=10)
        mistake_section = [
            {
                "question": e.get("question"),
                "topicTitle": e.get("topicTitle"),
                "lessonId": e.get("lessonId"),
                "wrongCount": e.get("wrongCount", 1),
            }
            for e in due
        ]

        # ۲) مهارت‌های ضعیف (skill = lesson)
        weak_skills = []
        for lid, v in (learning.get("skillMastery") or {}).items():
            if not isinstance(v, dict):
                continue
            try:
                attempts = int(v.get("attempts") or 0)
                mastery = float(v.get("mastery") or 0)
            except (TypeError, ValueError):
                continue
            if attempts > 0 and mastery < WEAK_SKILL_THRESHOLD:
                weak_skills.append({"lessonId": lid, "mastery": round(mastery, 2)})
        weak_skills.sort(key=lambda s: s["mastery"])
        weak_skills = weak_skills[:6]

        # ۳) مباحث کهنه (بیش از ۱۴ روز)
        stale_topics = []
        now = time.time()
        for tid, v in (learning.get("topicMastery") or {}).items():
            if not isinstance(v, dict):
                continue
            last_ts = _topic_last_ts(v)
            if last_ts is None:
                continue  # تاریخ معتبر نیست → کهنه فرض نکن
            days = (now - last_ts) / 86400
            if days >= STALE_TOPIC_DAYS and int(v.get("attempts") or 0) > 0:
                stale_topics.append({
                    "topicId": int(tid) if str(tid).isdigit() else tid,
                    "daysSince": int(days),
                })
        stale_topics.sort(key=lambda s: -s["daysSince"])
        stale_topics = stale_topics[:4]

        stats = mistake_stats(learning)
        total_planned = (
            min(len(mistake_section), 6)
            + min(len(weak_skills), 3)
            + min(len(stale_topics), 2)
        )
        available = total_planned > 0
        summary = ""
        if available:
            parts = []
            if mistake_section:
                parts.append(f"{len(mistake_section)} اشتباه قدیمی")
            if weak_skills:
                parts.append(f"{len(weak_skills)} مهارت ضعیف")
            if stale_topics:
                parts.append(f"{len(stale_topics)} مبحث کهنه")
            summary = "مرور هوشمند آماده است: " + "، ".join(parts) + "."
        else:
            summary = "الان چیزی برای مرور فوری نداری — عالی! 🎉 درس بعدی را جلو بزن."

        return {
            "available": available,
            "grade": grade,
            "profile": profile,
            "mistakes": mistake_section,
            "weakSkills": weak_skills,
            "staleTopics": stale_topics,
            "stats": stats,
            "sessionSize": SIZING[profile]["total"],
            "summary": summary,
        }
    except Exception:
        logger.exception("build_review_plan failed")
        return {"available": False, "reason": "error"}


# ───────────────────────── session ─────────────────────────

def start_review_session(user_id: int) -> dict:
    """ساخت جلسه‌ی مرور واقعی — ترکیب سؤال‌ها + متا."""
    try:
        plan = build_review_plan(user_id)
        if not plan.get("available"):
            return {"success": False, "error": plan.get("summary") or "چیزی برای مرور نیست",
                    "plan": plan}
        profile = plan["profile"]
        cfg = SIZING[profile]
        total = cfg["total"]
        rng = random.Random(f"review-{user_id}-{int(time.time())}")

        lessons = _all_lessons_index()
        used_texts: set[str] = set()
        exercises: list[dict] = []
        sections_used: set[str] = set()

        # ── ۱) اشتباهات سررسیدشده (حداکثر ۶ سؤال) ──
        due = due_mistakes(learning=_learning_of(_load_state(user_id) or {}), limit=6)
        for m in due:
            ex = None
            lesson = lessons.get(str(m.get("lessonId") or ""))
            if lesson:
                idx = m.get("exIndex")
                pool = lesson.get("exercises") or []
                if isinstance(idx, int) and 0 <= idx < len(pool):
                    ex = pool[idx]
                else:  # ایندکس نبود — جست‌وجو با متن
                    for cand in pool:
                        if isinstance(cand, dict) and cand.get("q", "").strip()[:80] == (m.get("question") or "")[:80]:
                            ex = cand
                            break
            if ex is None:
                # از بانک سؤال همان مبحث
                if m.get("topicId"):
                    bank = _bank_questions(int(m["topicId"]), 1, rng, used_texts)
                    if bank:
                        ex = bank[0]
            if ex and ex.get("q") and ex["q"] not in used_texts:
                used_texts.add(ex["q"])
                item = dict(ex)
                item["_reviewWhy"] = "mistake"
                item["_reviewReason"] = f"قبلاً در این سؤال اشتباه کردی ({m.get('wrongCount', 1)} بار)"
                item["_lessonId"] = m.get("lessonId")
                item["_topicId"] = m.get("topicId")
                item["_mistakeId"] = m.get("id")  # حل با id پایدار (راند ۳۲)
                exercises.append(item)
                sections_used.add("mistake")
            if len(exercises) >= 6:
                break

        # ── ۲) مهارت‌های ضعیف ──
        weak_budget = 3 if len(exercises) < total - 2 else 1
        for ws in plan.get("weakSkills", []):
            lesson = _lesson_by_skill_key(lessons, str(ws.get("lessonId")))
            if not lesson:
                continue
            n = min(_MAX_PER_LESSON, max(1, weak_budget))
            difs = _difficulty_mix(profile, n)
            for ex in _pick_exercises(lesson, difs, rng, used_texts):
                item = dict(ex)
                item["_reviewWhy"] = "weak_skill"
                item["_reviewReason"] = f"در «{lesson.get('title') or 'این مهارت'}» هنوز جای پیشرفت داری"
                item["_lessonId"] = lesson.get("id")
                item["_topicId"] = None
                exercises.append(item)
                sections_used.add("weak_skill")
            if len(exercises) >= total - 2:
                break

        # ── ۳) مباحث کهنه ──
        for st in plan.get("staleTopics", []):
            bank = _bank_questions(int(st.get("topicId")), 2, rng, used_texts)
            for ex in bank[:2]:
                item = dict(ex)
                item["_reviewWhy"] = "stale"
                item["_reviewReason"] = f"{st.get('daysSince')} روز است این مبحث را تمرین نکرده‌ای"
                item["_lessonId"] = None
                item["_topicId"] = st.get("topicId")
                exercises.append(item)
                sections_used.add("stale")
            if len(exercises) >= total:
                break

        # ── ۴) fallback: درس‌های نیمه‌کاره ──
        if len(exercises) < total:
            state = _load_state(user_id) or {}
            learning = _learning_of(state)
            progress = learning.get("progress") or {}
            for lid, p in progress.items():
                if len(exercises) >= total:
                    break
                if not isinstance(p, dict) or not p.get("completed"):
                    continue
                lesson = lessons.get(str(lid))
                if not lesson:
                    continue
                difs = _difficulty_mix(profile, 2)
                for ex in _pick_exercises(lesson, difs, rng, used_texts):
                    item = dict(ex)
                    item["_reviewWhy"] = "practice"
                    item["_reviewReason"] = "تمرین تکمیلی برای محکم‌کاری"
                    item["_lessonId"] = lid
                    exercises.append(item)

        if not exercises:
            return {"success": False, "error": "سؤالی برای مرور پیدا نشد", "plan": plan}

        exercises = exercises[: total]
        rng.shuffle(exercises)

        # کارت‌های درسنامه فقط برای دانش‌آموز ضعیف — از اولین مهارت ضعیف
        theory: list[dict] = []
        if cfg["theory"] and plan.get("weakSkills"):
            lesson = _lesson_by_skill_key(lessons, str(plan["weakSkills"][0].get("lessonId")))
            if lesson:
                theory = [
                    {"icon": "📘", "title": lesson.get("title") or "مرور مفهوم",
                     "body": t.get("body") or t.get("title") or ""}
                    for t in (lesson.get("theory") or [])[:3]
                    if isinstance(t, dict)
                ]

        return {
            "success": True,
            "title": "مرور هوشمند 🔁",
            "profile": profile,
            "theory": theory,
            "exercises": exercises,
            "xpReward": 15 + len(exercises),
            "sections": sorted(sections_used),
            "plan": {
                "summary": plan.get("summary"),
                "stats": plan.get("stats"),
            },
        }
    except Exception:
        logger.exception("start_review_session failed")
        return {"success": False, "error": "خطای داخلی در ساخت جلسه‌ی مرور"}


def complete_review_session(user_id: int, results: list[dict]) -> dict:
    """پایان جلسه‌ی مرور: رفع اشتباه + Elo + مهارت + XP + تاریخچه.

    results: [{question, correct, why, lessonId, topicId, difficulty}]
    """
    try:
        state = _load_state(user_id)
        if not state:
            return {"success": False, "error": "کاربر یافت نشد"}
        learning = _learning_of(state)
        if not isinstance(results, list) or not results:
            return {"success": False, "error": "نتیجه‌ای ارسال نشد"}

        total = len(results)
        correct = sum(1 for r in results if r.get("correct"))
        mistake_correct = 0
        _log = learning.get("mistakeLog") or []
        solved_before = sum(
            1 for e in _log
            if isinstance(e, dict) and e.get("nextReviewAt") is None
        )

        # ۱) رفع/تنظیم اشتباهات مرورشده
        by_topic: dict[int, list] = {}
        by_lesson: dict[str, list] = {}
        for r in results:
            q = str(r.get("question") or "")[:300]
            why = r.get("why") or ""
            if why == "mistake":
                was_correct = bool(r.get("correct"))
                # اول با id پایدار (مسیر اصلی)، بعد با متن (فالبک)
                hit = resolve_review_by_id(learning, r.get("mistakeId"), was_correct)
                if not hit and q:
                    hit = resolve_review(learning, q, was_correct)
                if was_correct and hit:
                    mistake_correct += 1
            tid = r.get("topicId")
            if isinstance(tid, int) and tid > 0:
                by_topic.setdefault(tid, []).append(
                    {"correct": bool(r.get("correct")), "difficulty": r.get("difficulty") or "متوسط"}
                )
            lid = r.get("lessonId")
            if lid:
                by_lesson.setdefault(str(lid), []).append(bool(r.get("correct")))

        # شمارش اشتباه‌هایی که همین حالا حل شدند
        _log_after = learning.get("mistakeLog") or []
        solved_after = sum(
            1 for e in _log_after
            if isinstance(e, dict) and e.get("nextReviewAt") is None
        )
        resolved_now = max(0, solved_after - solved_before)

        # ۲) Elo به‌ازای هر مبحث
        try:
            from backend.learning_path import _apply_elo_results, _update_skill_mastery
            for tid, items in by_topic.items():
                _apply_elo_results(learning, tid, items, k=10)
            # ۳) skillMastery برای درس‌های مرورشده
            for lid, flags in by_lesson.items():
                acc = (sum(1 for f in flags if f) / len(flags)) if flags else 0.0
                _update_skill_mastery(learning, lid, acc)
        except Exception:
            logger.debug("elo/skill update in review failed", exc_info=True)

        # ۴) XP: ۲ به‌ازای هر درست + ۱ به‌ازای هر تلاش + پاداش رفع اشتباه
        xp_award = correct * 2 + (total - correct) + (5 if resolved_now > 0 else 0)
        try:
            from backend.learning_path import register_activity_xp, update_quest_progress
            update_quest_progress(learning, "quiz")
            gam = register_activity_xp(learning, xp_award)
        except Exception:
            gam = {}

        # ۵) تاریخچه‌ی مرور (۲۰ جلسه‌ی آخر)
        log = learning.setdefault("reviewLog", [])
        if isinstance(log, list):
            log.append({
                "at": datetime.now(timezone.utc).isoformat(),
                "total": total,
                "correct": correct,
                "profile": (results[0] or {}).get("_profile") or None,
            })
            del log[:-20]

        accuracy = round(correct / total * 100, 1) if total else 0.0
        stars = 3 if accuracy >= 90 else (2 if accuracy >= 70 else (1 if accuracy >= 40 else 0))
        remaining = len([
            e for e in learning.get("mistakeLog") or []
            if isinstance(e, dict) and e.get("nextReviewAt") is not None
        ])

        # ذخیره‌ی state (mistakeLog + Elo + skillMastery + reviewLog)
        state["learning"] = learning
        _save_state(user_id, state)

        return {
            "success": True,
            "total": total,
            "correct": correct,
            "accuracy": accuracy,
            "stars": stars,
            "xpAward": xp_award,
            "resolvedMistakes": resolved_now,
            "mistakeCorrect": mistake_correct,
            "remainingDue": remaining,
            "gam": gam,
        }
    except Exception:
        logger.exception("complete_review_session failed")
        return {"success": False, "error": "خطای داخلی در ثبت جلسه‌ی مرور"}
