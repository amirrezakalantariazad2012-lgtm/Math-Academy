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
    """قدرت کلی دانش‌آموز: از تسلط درس‌ها + Elo میانگین.

    راند ۵۴: skillMastery در واقع عدد ۰..۱۰۰ است
    (learning_path._update_skill_mastery) نه dict — نسخهٔ قبلی فقط dict
    می‌خواند، پس پروفایل همیشه از Elo حدس زده می‌شد و مهارت ضعیف هرگز
    پیدا نمی‌شد. حالا هر دو فرمت خوانده می‌شود (backend.mastery).
    """
    from backend.mastery import skill_mastery_value

    skill = learning.get("skillMastery") or {}
    values = [v for v in (skill_mastery_value(raw) for raw in skill.values())
              if v is not None]
    if not values:
        # سابقه‌ای نیست — از Elo مباحث
        tm = learning.get("topicMastery") or {}
        elos = []
        for v in tm.values():
            if isinstance(v, dict):
                try:
                    elos.append(float(v.get("elo") or 0))
                except (TypeError, ValueError):
                    continue
        if not elos:
            return "medium"
        avg_elo = sum(elos) / len(elos)
        return "strong" if avg_elo >= 1250 else ("weak" if avg_elo < 1000 else "medium")
    avg = sum(values) / len(values)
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

        # ۲) مهارت‌های ضعیف (skill = lesson) — راند ۵۴: فرمت عددی واقعی
        from backend.mastery import skill_mastery_value

        weak_skills = []
        for lid, raw in (learning.get("skillMastery") or {}).items():
            mastery = skill_mastery_value(raw)
            if mastery is None:
                continue
            if mastery < WEAK_SKILL_THRESHOLD:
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
        # راند ۵۴: سقف + حذف تکراری — جلسهٔ واقعی حداکثر ۱۲ سؤال است؛
        # ارسال صدها نتیجهٔ «درست» نباید XP بسازد (ضد فارم XP).
        _seen_keys = set()
        _deduped = []
        for r in results[:30]:
            if not isinstance(r, dict):
                continue
            key = str(r.get("mistakeId") or r.get("question") or id(r))[:300]
            if key in _seen_keys:
                continue
            _seen_keys.add(key)
            _deduped.append(r)
        results = _deduped
        if not results:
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
        # (سقف ۳۰ — جلسهٔ واقعی ۸ تا ۱۲ سؤال است)
        xp_award = min(30, correct * 2 + (total - correct) + (5 if resolved_now > 0 else 0))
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


# ══════════════════════════════════════════════════════════════════════
# راند ۵۴ — دفتر اشتباه‌ها + صف مرور SM-2 + تسلط (API واقعی، نمره‌دهی سروری)
#
# تا اینجا مرور فقط جلسه‌ای بود که کلاینت درستی پاسخ‌ها را اعلام می‌کرد و
# اشتباه‌ها فقط داخل blob کاربر (learning.mistakeLog) با فاصله‌های ثابت
# ۱/۳/۷/۱۴ روز زندگی می‌کردند؛ توضیح پاسخ و گزینه‌ها هم ذخیره نمی‌شد.
# این بخش کارت‌های مرور را در جدول افزودنی review_cards مادی می‌کند:
#
#   mistakeLog (blob، از آزمون/درس/کتاب پر می‌شود)
#        │  sync تنبل و idempotent هنگام خواندن صف/دفتر
#        ▼
#   review_cards (ease/interval/repetitions/lapses/due_at — SM-2 واقعی)
#        │  پاسخ دانش‌آموز سمت سرور نمره می‌گیرد (نه اعلام کلاینت)
#        ▼
#   review_answer_log (تلاش‌ها + سقف XP روزانه) + به‌روزرسانی Elo/دفتر
#
# امنیت: user_id فقط از نشست (current_user_id) می‌آید؛ هر کارت با
# (id, user_id) خوانده می‌شود پس کارت کاربر دیگر ۴۰۴ است (ضد IDOR).
# پاسخ درست/توضیح در صف مرور فاش نمی‌شود؛ فقط بعد از پاسخ برمی‌گردد.
# XP فقط برای پاسخ درستِ سرور-تأییدشده و سررسیدشده، با سقف روزانه —
# پاسخ دوباره به کارتِ سررسیدنشده ۴۰۹ می‌گیرد (ضد فارم XP).
# مسیرها زیر /api/review/ هستند تا قفل ضدتقلب حین آزمون (app.py) شاملشان شود.
# ══════════════════════════════════════════════════════════════════════

import json as _json
import threading as _threading

REVIEW_XP_PER_CORRECT = 3
REVIEW_XP_DAILY_CAP = 30
_DUE_GRACE_SEC = 60.0
_SCHEMA_LOCK = _threading.Lock()
_SCHEMA_READY = False


def ensure_review_schema(force: bool = False) -> None:
    """ساخت جدول‌های افزودنی مرور (SQLite + Postgres، CREATE IF NOT EXISTS)."""
    global _SCHEMA_READY
    if _SCHEMA_READY and not force:
        return
    with _SCHEMA_LOCK:
        if _SCHEMA_READY and not force:
            return
        from backend.database import get_db, get_serial_primary_key

        conn = get_db()
        try:
            serial_pk = get_serial_primary_key(conn)
            # REAL در Postgres float4 است و epoch را خراب می‌کند؛ DOUBLE لازم است
            real = "REAL" if getattr(conn, "_is_sqlite", False) else "DOUBLE PRECISION"
            conn.execute(f"""
            CREATE TABLE IF NOT EXISTS review_cards(
                id {serial_pk},
                user_id INTEGER NOT NULL,
                card_key TEXT NOT NULL,
                question TEXT NOT NULL,
                options_json TEXT,
                correct_answer TEXT,
                explanation TEXT,
                last_chosen TEXT,
                topic_id INTEGER,
                topic_title TEXT,
                lesson_id TEXT,
                source TEXT,
                difficulty TEXT,
                wrong_count INTEGER DEFAULT 1,
                synced_wrong_count INTEGER DEFAULT 0,
                ease {real} DEFAULT 2.5,
                interval_days {real} DEFAULT 0,
                repetitions INTEGER DEFAULT 0,
                lapses INTEGER DEFAULT 0,
                due_at {real} NOT NULL,
                last_answered_at {real},
                created_at TEXT,
                updated_at TEXT,
                UNIQUE(user_id, card_key)
            )
            """)
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_review_cards_due "
                "ON review_cards(user_id, due_at)")
            conn.execute(f"""
            CREATE TABLE IF NOT EXISTS review_answer_log(
                id {serial_pk},
                user_id INTEGER NOT NULL,
                card_id INTEGER NOT NULL,
                correct INTEGER NOT NULL,
                quality INTEGER NOT NULL,
                xp INTEGER DEFAULT 0,
                answered_at {real} NOT NULL
            )
            """)
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_review_log_user_time "
                "ON review_answer_log(user_id, answered_at)")
            conn.commit()
            _SCHEMA_READY = True
        finally:
            conn.close()


def _card_row_to_dict(row: dict, *, reveal: bool) -> dict:
    options = None
    if row.get("options_json"):
        try:
            parsed = _json.loads(row["options_json"])
            if isinstance(parsed, list) and len(parsed) >= 2:
                options = [str(o) for o in parsed]
        except (ValueError, TypeError):
            options = None
    out = {
        "id": int(row["id"]),
        "question": row.get("question") or "",
        "options": options,
        "topicId": row.get("topic_id"),
        "topicTitle": row.get("topic_title"),
        "lessonId": row.get("lesson_id"),
        "source": row.get("source"),
        "difficulty": row.get("difficulty"),
        "wrongCount": int(row.get("wrong_count") or 0),
        "repetitions": int(row.get("repetitions") or 0),
        "lapses": int(row.get("lapses") or 0),
        "intervalDays": float(row.get("interval_days") or 0),
        "ease": float(row.get("ease") or 2.5),
        "dueAt": float(row.get("due_at") or 0),
    }
    if reveal:  # دفتر اشتباه‌ها — پاسخ و توضیح عمداً دیده می‌شود
        out["correctAnswer"] = row.get("correct_answer")
        out["explanation"] = row.get("explanation")
        out["lastChosen"] = row.get("last_chosen")
        out["mastered"] = out["repetitions"] >= 3 and out["intervalDays"] >= 21
    return out


_LESSONS_INDEX_CACHE: dict = {"at": 0.0, "index": None}


def _lessons_index_cached() -> dict:
    """ایندکس درس‌ها با کش ۱۰ دقیقه‌ای (محتوا در زمان اجرا عوض نمی‌شود)."""
    now = time.time()
    if _LESSONS_INDEX_CACHE["index"] is None or now - _LESSONS_INDEX_CACHE["at"] > 600:
        _LESSONS_INDEX_CACHE["index"] = _all_lessons_index()
        _LESSONS_INDEX_CACHE["at"] = now
    return _LESSONS_INDEX_CACHE["index"]


def _enrich_entry_from_lesson(entry: dict, lessons_cache: dict) -> dict:
    """کامل‌کردن گزینه/توضیح/پاسخ از محتوای درس.

    هوک‌های app.py برای درس و کتاب درسی گزینه و توضیح نمی‌فرستند؛ بدون این
    غنی‌سازی کارت مرور درسی بدون گزینه و دفتر بدون «چرا» می‌ماند. ایندکس
    درس‌ها فقط وقتی ساخته می‌شود که واقعاً لازم باشد (lessons_cache).
    """
    lesson_id = entry.get("lessonId")
    if not lesson_id:
        return entry
    if entry.get("options") and entry.get("explanation") and entry.get("correct"):
        return entry
    if "index" not in lessons_cache:
        lessons_cache["index"] = _lessons_index_cached()
    lesson = lessons_cache["index"].get(str(lesson_id))
    if not lesson:
        return entry
    pool = lesson.get("exercises") or []
    ex = None
    idx = entry.get("exIndex")
    if isinstance(idx, int) and 0 <= idx < len(pool) and isinstance(pool[idx], dict):
        ex = pool[idx]
    else:
        q = str(entry.get("question") or "")[:80]
        for cand in pool:
            if isinstance(cand, dict) and str(cand.get("q") or "")[:80] == q:
                ex = cand
                break
    if not ex:
        return entry
    out = dict(entry)
    if not out.get("options") and isinstance(ex.get("options"), list):
        out["options"] = ex["options"]
    if not out.get("explanation") and ex.get("explain"):
        out["explanation"] = ex["explain"]
    if not out.get("correct") and ex.get("answer") is not None:
        ans = ex["answer"]
        out["correct"] = "درست" if ans is True else ("غلط" if ans is False else str(ans))
    return out


def sync_cards_from_mistakes(user_id: int, learning: dict | None = None) -> int:
    """مادی‌کردن اشتباه‌های mistakeLog به کارت SM-2 (idempotent).

    - کارت جدید: سررسید از nextReviewAt دفتر؛ حل‌شده‌ها ۱۴ روز بعد.
    - اشتباه تکراری تازه (wrongCount بیشتر از آخرین همگام‌سازی): کارت
      دوباره همین حالا سررسید می‌شود و تکرارهایش صفر می‌شود.
    - توضیح/گزینه/پاسخ اگر تازه رسیده باشد، کارت قدیمی کامل می‌شود.
    خروجی: تعداد کارت‌های ساخته/به‌روزشده.
    """
    ensure_review_schema()
    if learning is None:
        state = _load_state(user_id) or {}
        learning = _learning_of(state)
    entries = [e for e in (learning.get("mistakeLog") or []) if isinstance(e, dict)]
    if not entries:
        return 0
    from backend.database import get_db
    from backend.mastery import EASE_DEFAULT

    now = time.time()
    now_iso = datetime.now(timezone.utc).isoformat()
    touched = 0
    lessons_cache: dict = {}
    conn = get_db()
    try:
        for raw_entry in entries:
            e = _enrich_entry_from_lesson(raw_entry, lessons_cache)
            key = str(e.get("id") or "").strip()
            question = str(e.get("question") or "").strip()
            if not key or not question:
                continue
            try:
                wrong_count = max(1, int(e.get("wrongCount") or 1))
            except (TypeError, ValueError):
                wrong_count = 1
            try:
                review_count = int(e.get("reviewCount") or 0)
            except (TypeError, ValueError):
                review_count = 0
            options = e.get("options") if isinstance(e.get("options"), list) else None
            options_json = _json.dumps(options, ensure_ascii=False) if options else None
            topic_id = e.get("topicId")
            try:
                topic_id = int(topic_id) if topic_id is not None else None
            except (TypeError, ValueError):
                topic_id = None
            row = conn.execute(
                "SELECT * FROM review_cards WHERE user_id=%s AND card_key=%s",
                (int(user_id), key),
            ).fetchone()
            if row is None:
                nxt = e.get("nextReviewAt")
                if review_count >= 2 or nxt is None:
                    due_at, reps, interval = now + 14 * 86400, 2, 14.0
                else:
                    try:
                        due_at = float(nxt)
                    except (TypeError, ValueError):
                        due_at = now
                    reps, interval = 0, 0.0
                conn.execute(
                    "INSERT INTO review_cards(user_id, card_key, question, options_json, "
                    "correct_answer, explanation, last_chosen, topic_id, topic_title, "
                    "lesson_id, source, difficulty, wrong_count, synced_wrong_count, "
                    "ease, interval_days, repetitions, lapses, due_at, created_at, updated_at) "
                    "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                    (int(user_id), key, question[:600], options_json,
                     (str(e["correct"])[:300] if e.get("correct") else None),
                     (str(e["explanation"])[:800] if e.get("explanation") else None),
                     (str(e["chosen"])[:300] if e.get("chosen") else None),
                     topic_id,
                     (str(e["topicTitle"])[:120] if e.get("topicTitle") else None),
                     (str(e["lessonId"])[:80] if e.get("lessonId") else None),
                     (str(e["source"])[:20] if e.get("source") else None),
                     (str(e["difficulty"])[:20] if e.get("difficulty") else None),
                     wrong_count, wrong_count, EASE_DEFAULT, interval, reps, 0,
                     due_at, now_iso, now_iso),
                )
                touched += 1
                continue
            # کارت موجود: کامل‌کردن دادهٔ ناقص + رسیدگی به اشتباه تکراری تازه
            updates, params = [], []
            if options_json and not row.get("options_json"):
                updates.append("options_json=%s"); params.append(options_json)
            if e.get("explanation") and not row.get("explanation"):
                updates.append("explanation=%s"); params.append(str(e["explanation"])[:800])
            if e.get("correct") and not row.get("correct_answer"):
                updates.append("correct_answer=%s"); params.append(str(e["correct"])[:300])
            if topic_id and not row.get("topic_id"):
                updates.append("topic_id=%s"); params.append(topic_id)
            if e.get("topicTitle") and not row.get("topic_title"):
                updates.append("topic_title=%s"); params.append(str(e["topicTitle"])[:120])
            synced = int(row.get("synced_wrong_count") or 0)
            if wrong_count > synced:
                # دوباره در آزمون/درس اشتباه کرده — کارت برمی‌گردد به صف امروز
                updates += ["due_at=%s", "repetitions=0", "interval_days=0",
                            "lapses=%s", "wrong_count=%s", "synced_wrong_count=%s"]
                params += [min(float(row.get("due_at") or now), now),
                           int(row.get("lapses") or 0) + (wrong_count - synced),
                           wrong_count, wrong_count]
                if e.get("chosen"):
                    updates.append("last_chosen=%s"); params.append(str(e["chosen"])[:300])
            if updates:
                updates.append("updated_at=%s"); params.append(now_iso)
                params += [int(user_id), key]
                conn.execute(
                    f"UPDATE review_cards SET {', '.join(updates)} "
                    "WHERE user_id=%s AND card_key=%s", tuple(params))
                touched += 1
        conn.commit()
    finally:
        conn.close()
    return touched


# ── نمره‌دهی سروری پاسخ ──
_LETTERS_FA = ["الف", "ب", "ج", "د", "ه", "و"]
_LETTERS_EN = ["a", "b", "c", "d", "e", "f"]


def _norm_answer(s) -> str:
    text = str(s if s is not None else "")
    for i, ch in enumerate("۰۱۲۳۴۵۶۷۸۹"):
        text = text.replace(ch, str(i))
    for i, ch in enumerate("٠١٢٣٤٥٦٧٨٩"):
        text = text.replace(ch, str(i))
    text = text.replace("ي", "ی").replace("ك", "ک").replace("−", "-")
    text = text.replace("$", "").replace("\\", "")
    return "".join(text.split()).strip(".)").lower()


def _letter_of(text) -> str | None:
    """حرف گزینه از متن‌هایی مثل «ب) $9$» یا خودِ «ب»."""
    t = str(text or "").strip()
    for letter in _LETTERS_FA:
        if t == letter or t.startswith(letter + ")") or t.startswith(letter + "ـ"):
            return letter
    low = t.lower()
    for i, letter in enumerate(_LETTERS_EN):
        if low == letter or low.startswith(letter + ")"):
            return _LETTERS_FA[i]
    return None


def grade_card_answer(card: dict, chosen=None, chosen_index=None) -> bool | None:
    """نمره‌دهی سروری. None یعنی پاسخ درست معلوم نیست (خودارزیابی لازم است).

    card: ردیف review_cards (dict). chosen: متن پاسخ/گزینه؛
    chosen_index: ایندکس گزینهٔ انتخاب‌شده در options.
    """
    correct_raw = card.get("correct_answer")
    if correct_raw is None or str(correct_raw).strip() == "":
        return None
    options = None
    if card.get("options_json"):
        try:
            parsed = _json.loads(card["options_json"])
            if isinstance(parsed, list):
                options = [str(o) for o in parsed]
        except (ValueError, TypeError):
            options = None
    chosen_text = None if chosen is None else str(chosen)
    chosen_letter = None
    if isinstance(chosen_index, int) and not isinstance(chosen_index, bool) \
            and options and 0 <= chosen_index < len(options):
        chosen_text = options[chosen_index]
        if chosen_index < len(_LETTERS_FA):
            chosen_letter = _LETTERS_FA[chosen_index]
    if chosen_text is None or chosen_text.strip() == "":
        return None
    if chosen_letter is None:
        chosen_letter = _letter_of(chosen_text)

    correct_letter = _letter_of(correct_raw)
    if correct_letter and _norm_answer(correct_raw) == _norm_answer(correct_letter):
        # پاسخ درست فقط حرف گزینه است (فرمت درس‌ها و بانک سؤال)
        return bool(chosen_letter and chosen_letter == correct_letter)

    # درست/غلط
    tf_map = {"درست": True, "true": True, "غلط": False, "false": False, "نادرست": False}
    c_norm, ch_norm = _norm_answer(correct_raw), _norm_answer(chosen_text)
    if c_norm in tf_map and ch_norm in tf_map:
        return tf_map[c_norm] == tf_map[ch_norm]
    if c_norm and c_norm == ch_norm:
        return True
    # مقایسهٔ عددی (۹٫۰ == 9 ، ۱٬۰۰۰ == 1000)
    def _num(s):
        try:
            return float(s.replace(",", "").replace("٬", "").replace("٫", ".").rstrip("%٪"))
        except (TypeError, ValueError):
            return None
    cn, chn = _num(c_norm), _num(ch_norm)
    if cn is not None and chn is not None:
        return abs(cn - chn) < 1e-9
    return False


def _tehran_day_start_epoch(now: float) -> float:
    try:
        from zoneinfo import ZoneInfo
        tz = ZoneInfo("Asia/Tehran")
        dt = datetime.fromtimestamp(now, tz=tz).replace(
            hour=0, minute=0, second=0, microsecond=0)
        return dt.timestamp()
    except Exception:
        return now - (now % 86400)


def due_queue(user_id: int, limit: int = 20, now: float | None = None) -> dict:
    """صف مرور امروز: سررسیدشده‌ها، قدیمی‌ترین سررسید اول."""
    ensure_review_schema()
    sync_cards_from_mistakes(user_id)
    now = time.time() if now is None else float(now)
    limit = max(1, min(50, int(limit or 20)))
    from backend.database import get_db

    conn = get_db()
    try:
        rows = conn.execute(
            "SELECT * FROM review_cards WHERE user_id=%s AND due_at<=%s "
            "ORDER BY due_at ASC, wrong_count DESC, id ASC LIMIT %s",
            (int(user_id), now, limit),
        ).fetchall() or []
        total_due = conn.execute(
            "SELECT COUNT(*) AS n FROM review_cards WHERE user_id=%s AND due_at<=%s",
            (int(user_id), now),
        ).fetchone()
        nxt = conn.execute(
            "SELECT MIN(due_at) AS d FROM review_cards WHERE user_id=%s AND due_at>%s",
            (int(user_id), now),
        ).fetchone()
        agg = conn.execute(
            "SELECT COUNT(*) AS total, "
            "SUM(CASE WHEN repetitions>=3 AND interval_days>=21 THEN 1 ELSE 0 END) AS mastered "
            "FROM review_cards WHERE user_id=%s",
            (int(user_id),),
        ).fetchone()
        xp_today = conn.execute(
            "SELECT COALESCE(SUM(xp),0) AS x FROM review_answer_log "
            "WHERE user_id=%s AND answered_at>=%s",
            (int(user_id), _tehran_day_start_epoch(now)),
        ).fetchone()
    finally:
        conn.close()
    return {
        "cards": [_card_row_to_dict(r, reveal=False) for r in rows],
        "dueCount": int((total_due or {}).get("n") or 0),
        "nextDueAt": (float(nxt["d"]) if nxt and nxt.get("d") is not None else None),
        "totalCards": int((agg or {}).get("total") or 0),
        "masteredCards": int((agg or {}).get("mastered") or 0),
        "xpToday": int((xp_today or {}).get("x") or 0),
        "xpDailyCap": REVIEW_XP_DAILY_CAP,
    }


def mistake_notebook(user_id: int, status: str = "all", limit: int = 50,
                     offset: int = 0, now: float | None = None) -> dict:
    """دفتر اشتباه‌ها: همهٔ کارت‌ها با پاسخ درست و توضیح."""
    ensure_review_schema()
    sync_cards_from_mistakes(user_id)
    now = time.time() if now is None else float(now)
    limit = max(1, min(100, int(limit or 50)))
    offset = max(0, int(offset or 0))
    where, params = "user_id=%s", [int(user_id)]
    if status == "due":
        where += " AND due_at<=%s"; params.append(now)
    elif status == "mastered":
        where += " AND repetitions>=3 AND interval_days>=21"
    elif status == "learning":
        where += " AND NOT (repetitions>=3 AND interval_days>=21)"
    from backend.database import get_db

    conn = get_db()
    try:
        total = conn.execute(
            f"SELECT COUNT(*) AS n FROM review_cards WHERE {where}", tuple(params)
        ).fetchone()
        rows = conn.execute(
            f"SELECT * FROM review_cards WHERE {where} "
            "ORDER BY due_at ASC, wrong_count DESC, id ASC LIMIT %s OFFSET %s",
            tuple(params + [limit, offset]),
        ).fetchall() or []
    finally:
        conn.close()
    items = []
    for r in rows:
        item = _card_row_to_dict(r, reveal=True)
        item["due"] = item["dueAt"] <= now
        items.append(item)
    return {"items": items, "total": int((total or {}).get("n") or 0),
            "limit": limit, "offset": offset}


def answer_card(user_id: int, card_id, chosen=None, chosen_index=None,
                self_rating=None, self_correct=None,
                now: float | None = None) -> tuple[dict, int]:
    """ثبت پاسخ یک کارت مرور با نمره‌دهی سروری و به‌روزرسانی SM-2 + XP.

    خروجی (payload, http_status). کارت کاربر دیگر = ۴۰۴؛ کارت
    سررسیدنشده = ۴۰۹ (تلاش مجدد بعد از فراموشی همان جلسه مجاز است
    چون فراموشی کارت را فوراً سررسید می‌کند).
    """
    ensure_review_schema()
    now = time.time() if now is None else float(now)
    if isinstance(card_id, bool) or not isinstance(card_id, int) or card_id <= 0:
        return {"success": False, "error": "شناسهٔ کارت نامعتبر است"}, 400
    if chosen is not None and not isinstance(chosen, (str, int, float)):
        return {"success": False, "error": "پاسخ نامعتبر است"}, 400
    if chosen_index is not None and (isinstance(chosen_index, bool)
                                     or not isinstance(chosen_index, int)
                                     or not 0 <= chosen_index <= 10):
        return {"success": False, "error": "گزینهٔ انتخابی نامعتبر است"}, 400
    if self_correct is not None and not isinstance(self_correct, bool):
        return {"success": False, "error": "خودارزیابی نامعتبر است"}, 400

    from backend.database import get_db
    from backend.mastery import quality_for, sm2_update

    conn = get_db()
    try:
        card = conn.execute(
            "SELECT * FROM review_cards WHERE id=%s AND user_id=%s",
            (card_id, int(user_id)),
        ).fetchone()
        if not card:
            return {"success": False, "error": "کارت مرور یافت نشد"}, 404
        if float(card.get("due_at") or 0) > now + _DUE_GRACE_SEC:
            return {"success": False, "error": "هنوز موعد مرور این کارت نرسیده است",
                    "nextDueAt": float(card["due_at"])}, 409

        graded = grade_card_answer(card, chosen=chosen, chosen_index=chosen_index)
        if graded is None:
            if self_correct is None:
                return {"success": False,
                        "error": "برای این کارت پاسخ را خودت ارزیابی کن"}, 400
            correct, verified = bool(self_correct), False
        else:
            correct, verified = bool(graded), True

        quality = quality_for(correct, self_rating)
        sched = sm2_update(card.get("ease"), card.get("interval_days"),
                           card.get("repetitions"), quality, now=now)
        lapses = int(card.get("lapses") or 0) + (0 if sched["passed"] else 1)
        wrong_count = int(card.get("wrong_count") or 0) + (0 if correct else 1)

        xp = 0
        if correct and verified:
            row = conn.execute(
                "SELECT COALESCE(SUM(xp),0) AS x FROM review_answer_log "
                "WHERE user_id=%s AND answered_at>=%s",
                (int(user_id), _tehran_day_start_epoch(now)),
            ).fetchone()
            earned_today = int((row or {}).get("x") or 0)
            xp = max(0, min(REVIEW_XP_PER_CORRECT, REVIEW_XP_DAILY_CAP - earned_today))

        now_iso = datetime.now(timezone.utc).isoformat()
        conn.execute(
            "UPDATE review_cards SET ease=%s, interval_days=%s, repetitions=%s, "
            "lapses=%s, wrong_count=%s, due_at=%s, last_answered_at=%s, "
            "last_chosen=%s, updated_at=%s WHERE id=%s AND user_id=%s",
            (sched["ease"], sched["interval_days"], sched["repetitions"], lapses,
             wrong_count, sched["due_at"], now,
             (str(chosen)[:300] if chosen is not None else card.get("last_chosen")),
             now_iso, card_id, int(user_id)),
        )
        conn.execute(
            "INSERT INTO review_answer_log(user_id, card_id, correct, quality, xp, answered_at) "
            "VALUES (%s,%s,%s,%s,%s,%s)",
            (int(user_id), card_id, 1 if correct else 0, quality, xp, now),
        )
        conn.commit()
    finally:
        conn.close()

    # همگام‌سازی دفتر blob + Elo مبحث + XP واقعی (بهترین تلاش، خطا جلسه را نمی‌کشد)
    gam, new_xp = {}, None
    try:
        from backend.user_state import state_lock
        from backend.mistake_log import resolve_review_by_id

        with state_lock(user_id):
            state = _load_state(user_id) or {}
            learning = _learning_of(state)
            resolve_review_by_id(learning, card.get("card_key"), correct)
            # شمارش اشتباه دفتر را به کارت برگردان تا sync بعدی آن را
            # «اشتباه تازه» نبیند و زمان‌بندی SM-2 را ریست نکند
            entry_wrong = None
            for e in learning.get("mistakeLog") or []:
                if isinstance(e, dict) and e.get("id") == card.get("card_key"):
                    entry_wrong = int(e.get("wrongCount") or wrong_count)
                    break
            if card.get("topic_id"):
                try:
                    from backend.learning_path import _apply_elo_results
                    _apply_elo_results(
                        learning, int(card["topic_id"]),
                        [{"correct": correct,
                          "difficulty": card.get("difficulty") or "متوسط"}], k=10)
                except Exception:
                    logger.debug("review elo update failed", exc_info=True)
            if xp > 0:
                try:
                    from backend.learning_path import register_activity_xp
                    gam = register_activity_xp(learning, xp)
                except Exception:
                    gam = {}
            state["learning"] = learning
            _save_state(user_id, state)
        if entry_wrong is not None:
            conn = get_db()
            try:
                conn.execute(
                    "UPDATE review_cards SET synced_wrong_count=%s "
                    "WHERE id=%s AND user_id=%s",
                    (entry_wrong, card_id, int(user_id)))
                conn.commit()
            finally:
                conn.close()
        if xp > 0:
            from backend.gamification import award_xp
            new_xp = award_xp(user_id, xp, update_streak=False)
    except Exception:
        logger.exception("answer_card: state/xp sync failed")

    return {
        "success": True,
        "correct": correct,
        "verified": verified,
        "correctAnswer": card.get("correct_answer"),
        "explanation": card.get("explanation"),
        "quality": quality,
        "ease": sched["ease"],
        "intervalDays": sched["interval_days"],
        "repetitions": sched["repetitions"],
        "nextDueAt": sched["due_at"],
        "xpAward": xp,
        "xp": new_xp,
        "streak": gam.get("streak") if isinstance(gam, dict) else None,
        "dailyXp": gam.get("dailyXp") if isinstance(gam, dict) else None,
    }, 200


def mastery_report(user_id: int, now: float | None = None) -> dict:
    """گزارش تسلط مباحث/درس‌ها (شروع نشده/در حال یادگیری/مسلط)."""
    ensure_review_schema()
    sync_cards_from_mistakes(user_id)
    now = time.time() if now is None else float(now)
    from backend.database import get_db
    from backend.mastery import build_mastery_report

    conn = get_db()
    try:
        card_rows = conn.execute(
            "SELECT topic_id, COUNT(*) AS cards, "
            "SUM(CASE WHEN due_at<=%s THEN 1 ELSE 0 END) AS due, "
            "SUM(CASE WHEN repetitions>=3 AND interval_days>=21 THEN 1 ELSE 0 END) AS mastered "
            "FROM review_cards WHERE user_id=%s AND topic_id IS NOT NULL "
            "GROUP BY topic_id",
            (now, int(user_id)),
        ).fetchall() or []
        topic_rows = conn.execute("SELECT id, title FROM topics").fetchall() or []
    finally:
        conn.close()
    card_stats = {
        int(r["topic_id"]): {"cards": int(r.get("cards") or 0),
                              "due": int(r.get("due") or 0),
                              "masteredCards": int(r.get("mastered") or 0)}
        for r in card_rows if r.get("topic_id") is not None
    }
    titles = {int(r["id"]): r["title"] for r in topic_rows if r.get("id") is not None}
    state = _load_state(user_id) or {}
    return build_mastery_report(_learning_of(state), titles, card_stats)


# ── Blueprint ──
try:
    from flask import Blueprint, jsonify, request

    srs_bp = Blueprint("review_srs", __name__)

    def _srs_uid():
        try:
            from backend.auth_session import current_user_id
            return current_user_id()
        except Exception:
            return None

    def _srs_guard(limit: int):
        """(uid, error_response) — نشست لازم + سقف نرخ per-user."""
        uid = _srs_uid()
        if not uid:
            return None, (jsonify({"success": False,
                                    "error": "ابتدا وارد حساب خودت شوید"}), 401)
        try:
            from backend.rate_limit import rate_limited
            if rate_limited(f"review-srs:{uid}", limit, 60.0):
                return None, (jsonify({"success": False,
                                        "error": "درخواست‌ها زیاد شد؛ کمی صبر کن"}), 429)
        except Exception:
            pass
        return int(uid), None

    @srs_bp.route("/api/review/due", methods=["GET"])
    def review_due_route():
        uid, err = _srs_guard(120)
        if err:
            return err
        try:
            limit = int(request.args.get("limit") or 20)
        except (TypeError, ValueError):
            return jsonify({"success": False, "error": "limit نامعتبر است"}), 400
        return jsonify({"success": True, **due_queue(uid, limit=limit)})

    @srs_bp.route("/api/review/answer", methods=["POST"])
    def review_answer_route():
        uid, err = _srs_guard(90)
        if err:
            return err
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            return jsonify({"success": False, "error": "بدنهٔ درخواست نامعتبر است"}), 400
        # user_id بدنه عمداً نادیده گرفته می‌شود — هویت فقط از نشست است
        payload, status = answer_card(
            uid,
            data.get("card_id"),
            chosen=data.get("chosen"),
            chosen_index=data.get("chosen_index"),
            self_rating=data.get("self_rating"),
            self_correct=data.get("self_correct"),
        )
        return jsonify(payload), status

    @srs_bp.route("/api/review/mistakes", methods=["GET"])
    def review_mistakes_route():
        uid, err = _srs_guard(120)
        if err:
            return err
        status = str(request.args.get("status") or "all")
        if status not in ("all", "due", "learning", "mastered"):
            return jsonify({"success": False, "error": "status نامعتبر است"}), 400
        try:
            limit = int(request.args.get("limit") or 50)
            offset = int(request.args.get("offset") or 0)
        except (TypeError, ValueError):
            return jsonify({"success": False, "error": "صفحه‌بندی نامعتبر است"}), 400
        return jsonify({"success": True,
                        **mistake_notebook(uid, status=status, limit=limit, offset=offset)})

    @srs_bp.route("/api/review/mastery", methods=["GET"])
    def review_mastery_route():
        uid, err = _srs_guard(120)
        if err:
            return err
        return jsonify({"success": True, **mastery_report(uid)})

except Exception:  # pragma: no cover - Flask همیشه در این پروژه هست
    srs_bp = None
