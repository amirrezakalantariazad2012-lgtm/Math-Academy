# -*- coding: utf-8 -*-
"""AI Everywhere — راند ۳۹: هوش مصنوعی در تک‌تک بخش‌های برنامه
═══════════════════════════════════════════════════════════════════

هدف: هر صفحهٔ برنامه یک قابلیت هوشمندِ واقعی داشته باشد — نه شعار.
همهٔ مسیرها روی زیرساخت موجود (chat_ai._ai_chat / RunInfra) سوارند و
همان قرارداد پروژه را رعایت می‌کنند:

  • نشست الزامی (کاربر واردشده) — مهمان → ۴۰۱ با پیام فارسی
  • گیت پایه: پایه فقط از پروفایل خوانده می‌شود؛ فقط ۷/۸/۹ —
    هیچ فالبک بین‌پایه‌ای وجود ندارد (قانون راند ۳۸ حفظ می‌شود)
  • خروجی AI همیشه JSON ساخت‌یافته → استخراج → اعتبارسنجی ساختاری →
    گارد زبان فارسی (persian_guard) → در شکست، یک تلاش دوم →
    در نهایت «فالبک قطعی فارسی» از دادهٔ واقعی همان کاربر
  • هیچ‌وقت exception به UI نمی‌رسد؛ هیچ صفحهٔ خطای فنی به دانش‌آموز
    نشان داده نمی‌شود — فقط پیام دوستانه
  • کش کوتاه برای مسیرهای پره‌تماس (briefing / mistake-summary)

مسیرها (۱۰ مسیر کاربر + ۱ مسیر ادمین):
  GET  /api/ai/briefing            — خانه: بریفینگ روزانه هوشمند
  POST /api/ai/exam-report         — آزمون: تحلیل هوشمند نتیجه
  POST /api/ai/prediction-note     — پیش‌بینی: روایت هوشمند گزارش
  POST /api/ai/challenge-feedback  — چالش‌ها: بازخورد هوشمند پاسخ
  POST /api/ai/game-coach          — بازی‌ها: مربی بازی (suggest/feedback)
  POST /api/ai/check-answer        — سؤال‌های من: توضیح تصویری سؤال
  GET  /api/ai/mistake-summary     — پروفایل: خلاصهٔ هوشمند اشتباهات
  POST /api/ai/proof-step          — اثبات‌ها: «چرا این گام؟»
  POST /api/ai/guided-check        — حل‌گر: تحلیل خطای گام حالت معلم
  POST /api/ai/review-note         — یادگیری: جمع‌بندی هوشمند مرور
  GET  /api/admin/ai-insights      — ادمین: بینش مصرف AI پلتفرم
"""
from __future__ import annotations

import json
import logging
import re
import time
from datetime import datetime, timezone, timedelta

from flask import Blueprint, jsonify, request

logger = logging.getLogger("app.ai_everywhere")

ai_everywhere_bp = Blueprint("ai_everywhere", __name__)

# تهران — روزِ آموزشی مثل بقیهٔ برنامه (chat_limits) با تاریخ تهران است
TEHRAN_TZ = timezone(timedelta(hours=3, minutes=30))

_BRIEFING_TTL = 600          # ۱۰ دقیقه کش بریفینگ (بازِ روز = کلید جدا)
_SUMMARY_TTL = 600
_AI_ATTEMPTS = 2             # راند ۳۳: حداکثر دو تلاش برای پاسخ معتبر
_MAX_MSG = 6000              # سقف طول پیام AI
_SERVER_DEADLINE_SEC = 25    # راند ۳۹: ددلاین هر تلاش AI برای کارت‌های محیطی

_FA_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")


def fa_num(n) -> str:
    try:
        return str(int(n)).translate(_FA_DIGITS)
    except (TypeError, ValueError):
        return str(n)


# ═══════════════════ زیرساخت مشترک ═══════════════════

def _require_session() -> int | None:
    try:
        from backend.auth_session import current_user_id
        return current_user_id()
    except Exception:
        return None


def _need_uid():
    uid = _require_session()
    if not uid:
        return None, (jsonify({"success": False, "error": "ابتدا وارد حساب خودت شوید"}), 401)
    return uid, None


def _norm_ws(text: str) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip()


def _grade_of(uid: int) -> str | None:
    """پایهٔ کاربر — فقط از پروفایل؛ None یعنی نامعتبر (نه فالبک!)."""
    try:
        from backend.user_state import get_user_profile
        prof = get_user_profile(uid) or {}
    except Exception:
        return None
    try:
        from backend.grade_policy import normalize_grade
        return normalize_grade(prof.get("grade"))
    except Exception:
        g = str(prof.get("grade") or "").strip()
        return g if g in ("7", "8", "9") else None


def _profile_of(uid: int) -> dict:
    try:
        from backend.user_state import get_user_profile
        return get_user_profile(uid) or {}
    except Exception:
        return {}


def _learning_of(uid: int) -> dict:
    try:
        from backend.gamification import _load_state
        state = _load_state(uid) or {}
        return state.get("learning") or {}
    except Exception:
        return {}


def _extract_json(content: str) -> dict | None:
    """اولین بلوک JSON ممکن — همان الگوی teacher_suggest."""
    if not content:
        return None
    m = re.search(r"\{[\s\S]*\}", str(content))
    if not m:
        return None
    try:
        data = json.loads(m.group(0))
        return data if isinstance(data, dict) else None
    except json.JSONDecodeError:
        return None


def _ai_text(system_prompt: str, user_msg: str, *, effort: str = "low") -> str | None:
    """یک پاسخ متنیِ فارسیِ تمیز از AI؛ در ناموفق بودن None (نه exception).

    راند ۳۹: ددلاین ۲۵ ثانیه‌ای — کارت‌های محیطی نباید معطل زنجیرهٔ
    کندِ AI بمانند؛ در گذر از ددلاین، فالبک قطعی فارسی جواب می‌دهد.
    """
    from backend.persian_guard import (
        enforce as enforce_persian,
        extract_final_persian_answer,
        looks_english,
        looks_foreign_start,
    )
    sys_prompt = enforce_persian(system_prompt)
    messages = [
        {"role": "system", "content": sys_prompt},
        {"role": "user", "content": user_msg[:_MAX_MSG]},
    ]
    last_err = ""
    for _attempt in range(_AI_ATTEMPTS):
        try:
            from backend.chat_ai import _ai_chat
            text, err, _model = _ai_chat(
                messages, reasoning_effort=effort,
                timeout=_SERVER_DEADLINE_SEC, retries=1,
                max_tokens=1200,  # راند ۴۰: کارت‌های محیطی پاسخ کوتاه می‌خواهند
            )
        except Exception:
            logger.exception("ai_everywhere: chat call failed")
            return None
        if err == "not_configured":
            return None
        if err:
            last_err = str(err)
            return None  # خطای شبکه/سرویس — فوراً فالبک (بدون معطلی دوم)
        cleaned = extract_final_persian_answer(text or "") or (text or "")
        cleaned = cleaned.strip()
        if not cleaned:
            continue
        s = cleaned.lstrip()
        if s and (s[0] in "{[" or s.startswith("```")):
            return cleaned  # JSON ساخت‌یافته — کلیدهای لاتین مشکلی ندارند
        if looks_english(cleaned) or looks_foreign_start(cleaned):
            messages.append({"role": "user", "content":
                             "پاسخت انگلیسی بود. فقط فارسیِ روان بنویس — بدون مقدمه، مستقیم پاسخ."})
            continue
        return cleaned
    if last_err:
        logger.debug("ai_everywhere text attempt failed: %s", last_err)
    return None


def _ai_json(system_prompt: str, user_msg: str, required: list[str],
             *, effort: str = "low") -> dict | None:
    """پاسخ JSON ساخت‌یافته؛ کلیدهای required باید غیرخالی باشند."""
    from backend.persian_guard import enforce as enforce_persian
    raw = _ai_text(
        enforce_persian(system_prompt)
        + "\nپاسخ را فقط به‌صورت JSON معتبر بده — بدون هیچ توضیح اضافه، بدون بلوک کد.",
        user_msg, effort=effort,
    )
    if not raw:
        return None
    obj = _extract_json(raw)
    if not obj:
        return None
    for key in required:
        val = obj.get(key)
        if isinstance(val, str) and not val.strip():
            return None
        if val is None:
            return None
    return obj


# ═══════════════════ کانتکست دانش‌آموز ═══════════════════

def _mistake_brief(uid: int) -> dict:
    """اشتباهات اخیر + آمار — ورودی هر دو مسیر briefing و mistake-summary."""
    learning = _learning_of(uid)
    out = {"recent": [], "due": 0, "total": 0, "resolved": 0}
    try:
        from backend.mistake_log import recent_mistakes, mistake_stats, due_mistakes
        import time as _t
        recent = recent_mistakes(learning, n=6) or []
        out["recent"] = [
            {
                "topic": _norm_ws(m.get("topic_title") or m.get("topic") or "")[:60],
                "question": _norm_ws(m.get("question") or "")[:90],
                "count": int(m.get("count") or 1),
            }
            for m in recent
        ]
        stats = mistake_stats(learning) or {}
        out["total"] = int(stats.get("total") or 0)
        out["resolved"] = int(stats.get("resolved") or 0)
        out["due"] = len(due_mistakes(learning, now=_t.time(), limit=20) or [])
    except Exception:
        logger.debug("mistake brief failed", exc_info=True)
    return out


def _skill_brief(uid: int) -> list[dict]:
    """مهارت‌های ضعیف از نقشهٔ مرور — برای توصیهٔ واقعی نه حدسی."""
    try:
        from backend.review_engine import build_review_plan
        plan = build_review_plan(uid) or {}
        weak = plan.get("weakSkills") or []
        out = []
        for w in weak[:5]:
            title = _norm_ws(w.get("title") or w.get("lessonId") or "")
            if title:
                out.append({"title": title, "mastery": int(w.get("mastery") or 0)})
        return out
    except Exception:
        return []


def _gamification_brief(uid: int) -> dict:
    xp_val = 0
    try:
        from backend.database import get_db
        conn = get_db()
        try:
            row = conn.execute("SELECT xp FROM users WHERE id = %s", (int(uid),)).fetchone()
            if row:
                xp_val = int((row["xp"] if isinstance(row, dict) else row[0]) or 0)
        finally:
            conn.close()
    except Exception:
        pass
    try:
        from backend.gamification import get_gamification_summary
        g = get_gamification_summary(uid) or {}
        # راند ۵۳: g["streak"] یک dict است؛ int(dict) خطا می‌داد و همهٔ آمار صفر می‌شد
        _streak_obj = g.get("streak") if isinstance(g.get("streak"), dict) else {}
        return {
            "streak": int(_streak_obj.get("count") or 0),
            "dailyXp": int(g.get("dailyXp") or 0),
            "goal": int(g.get("dailyGoal") or g.get("goal") or 0),
            "xp": max(xp_val, int(g.get("xp") or 0)),
        }
    except Exception:
        return {"streak": 0, "dailyXp": 0, "goal": 0, "xp": xp_val}


_GRADE_FA = {"7": "هفتم", "8": "هشتم", "9": "نهم"}


def _safe_student_name(raw: object) -> str:
    from backend.username_rules import safe_prompt_name
    return safe_prompt_name(raw, default="")


def _student_line(uid: int) -> str:
    prof = _profile_of(uid)
    grade = _grade_of(uid) or ""
    name = _safe_student_name(prof.get("fullname"))
    gam = _gamification_brief(uid)
    mistakes = _mistake_brief(uid)
    skills = _skill_brief(uid)
    parts = [f"نام: {name or 'دانش‌آموز'}"]
    if grade:
        parts.append(f"پایه: {grade} ({_GRADE_FA.get(grade, grade)})")
    parts.append(f"XP کل: {fa_num(gam['xp'])} · زنجیرهٔ روزانه: {fa_num(gam['streak'])} روز · "
                 f"XP امروز: {fa_num(gam['dailyXp'])} از هدف {fa_num(gam['goal'])}")
    parts.append(f"اشتباهات ثبت‌شده: {fa_num(mistakes['total'])} (سررسید مرور: {fa_num(mistakes['due'])})")
    if mistakes["recent"]:
        tops = "؛ ".join(
            f"{m['topic'] or 'بدون مبحث'} ({fa_num(m['count'])}بار)" for m in mistakes["recent"][:4]
        )
        parts.append(f"آخرین اشتباه‌ها: {tops}")
    if skills:
        sk = "؛ ".join(f"{s['title']} (تسلط {fa_num(s['mastery'])}٪)" for s in skills[:4])
        parts.append(f"مهارت‌های نیازمند تمرین: {sk}")
    try:
        from backend.ai_brain import build_unified_ai_context
        unified = build_unified_ai_context(uid, "home_briefing")
        if unified:
            parts.append("--- حافظهٔ واحد AI ---\n" + unified)
    except Exception:
        pass
    return "\n".join(parts)


# ═══════════════════ ۱) بریفینگ روزانه — خانه ═══════════════════

_BRIEFING_CACHE: dict = {}

_BRIEF_SYSTEM = (
    "تو مربی صمیمی ریاضی برنامهٔ «آموزشگاه ریاضی هوشمند» برای دانش‌آموزان پایهٔ هفتم تا نهم ایرانی هستی. "
    "هر روز یک «بریفینگ» کوتاه، واقعی و مبتنی بر آمار دقیق دانش‌آموز می‌سازی. "
    "هرگز جملات کلیشه‌ای و تخیلی نگو (مثلاً اگر XP دانش‌آموز بیشتر از صفر است نگو «برای کسب اولین امتیازها»!). "
    "حتماً به مبحث ضعیف واقعی، اشتباه اخیر یا XP واقعی دانش‌آموز در دادهٔ ورودی اشاره کن و فقط مباحث پایهٔ خودش را بگو. "
    "خروجی فقط JSON با این ساختار:\n"
    '{"greeting":"سلام صمیمی با نام دانش‌آموز — حداکثر ۱۲ کلمه",'
    '"focus":"یک مبحث مشخص از داده‌های واقعی که امروز باید سراغش برود",'
    '"why":"دلیل دقیق با ذکر عدد یا مبحث از دادهٔ واقعی دانش‌آموز — یک جمله",'
    '"micro_goal":"یک هدف کوچک قابل‌انجام امروز متناسب با هدف XP یا اشتباه‌ها — یک جمله",'
    '"tip":"یک نکته/ترفند کاربردی کوتاه دقیقاً مربوط به همان مبحث"}'
)


def _briefing_fallback(uid: int) -> dict:
    prof = _profile_of(uid)
    name = (_safe_student_name(prof.get("fullname")).split(" ")[0] or "") or "دانش‌آموز"
    grade = _grade_of(uid)
    gam = _gamification_brief(uid)
    mistakes = _mistake_brief(uid)
    skills = _skill_brief(uid)
    focus = skills[0]["title"] if skills else (mistakes["recent"][0]["topic"] if mistakes["recent"] else "")
    if focus:
        why = (f"چون تسلطت در «{focus}» پایین‌تر از بقیه است"
               if skills else f"چون در «{focus}» اخیراً اشتباه داشتی")
    else:
        focus = "مسیر یادگیری"
        why = "برای اینکه با پشتکار ادامه بدهی و شواهد بیشتری برای گزارش‌هایت بسازی"
    if gam["goal"] and gam["dailyXp"] < gam["goal"]:
        left = max(0, gam["goal"] - gam["dailyXp"])
        micro = f"فقط {fa_num(left)} XP دیگر تا کامل‌شدن هدف امروز — با دو تمرین کوتاه می‌رسدی"
    else:
        micro = "دو تمرین کوتاه از مبحث امروز بزن تا زنجیره‌ات زنده بماند"
    return {
        "greeting": f"سلام {name}! آمادهٔ یک روز پربار دیگری هستی؟",
        "focus": focus,
        "why": why,
        "micro_goal": micro,
        "tip": "قبل از حل، صورت مسئله را دو بار بلند بخوان — نیمی از خطاها همین‌جا حل می‌شود.",
        "dueMistakes": mistakes["due"],
    }


@ai_everywhere_bp.route("/api/ai/briefing", methods=["GET"])
def ai_briefing():
    uid, err = _need_uid()
    if err:
        return err
    now = time.time()
    today = datetime.now(TEHRAN_TZ).strftime("%Y-%m-%d")
    key = (int(uid), today)
    force_refresh = str(request.args.get("refresh") or "").strip() in ("1", "true", "yes")
    hit = None if force_refresh else _BRIEFING_CACHE.get(key)
    if hit and hit[0] > now:
        return jsonify(hit[1])

    gam = _gamification_brief(uid)
    mistakes = _mistake_brief(uid)
    skills = _skill_brief(uid)
    pending_tasks = 0
    try:
        from backend.database import get_db
        conn = get_db()
        try:
            row = conn.execute(
                "SELECT COUNT(*) FROM personal_tasks WHERE user_id = %s AND status != 'done'",
                (int(uid),),
            ).fetchone()
            pending_tasks = int((row[0] if not isinstance(row, dict) else list(row.values())[0]) or 0) if row else 0
        finally:
            conn.close()
    except Exception:
        pass

    student = _student_line(uid)
    data = _ai_json(
        _BRIEF_SYSTEM,
        f"دادهٔ واقعی دانش‌آموز:\n{student}\n\nبریفینگ امروز را JSON بده.",
        ["greeting", "focus", "why", "micro_goal", "tip"],
    )
    if data:
        brief = {
            "greeting": _norm_ws(data["greeting"])[:140],
            "focus": _norm_ws(data["focus"])[:80],
            "why": _norm_ws(data["why"])[:200],
            "micro_goal": _norm_ws(data["micro_goal"])[:180],
            "tip": _norm_ws(data["tip"])[:200],
        }
        mode = "ai"
    else:
        brief = _briefing_fallback(uid)
        mode = "local"
    brief["stats"] = {
        "xp": gam["xp"],
        "streak": gam["streak"],
        "dailyXp": gam["dailyXp"],
        "dailyGoal": gam["goal"],
        "dueMistakes": mistakes["due"],
        "totalMistakes": mistakes["total"],
        "weakTopic": skills[0]["title"] if skills else (mistakes["recent"][0]["topic"] if mistakes["recent"] else ""),
        "weakMastery": skills[0]["mastery"] if skills else None,
        "pendingTasks": pending_tasks,
    }
    out = {"success": True, "mode": mode, "briefing": brief}
    _BRIEFING_CACHE[key] = (now + _BRIEFING_TTL, out)
    # پاک‌سازی کلیدهای کهنه (روز قبل)
    for k in [k for k in _BRIEFING_CACHE if k[0] == uid and k[1] != today]:
        _BRIEFING_CACHE.pop(k, None)
    return jsonify(out)


# ═══════════════════ ۲) تحلیل هوشمند آزمون — آزمون ═══════════════════

_EXAM_SYSTEM = (
    "تو معلم ریاضیِ برنامهٔ «آموزشگاه ریاضی هوشمند» هستی و تازه نتیجهٔ یک آزمون دانش‌آموز "
    "پایهٔ ۷ تا ۹ را دیدی. تحلیل کوتاه، صادق و اکشن‌محور بنویس. هرگز جواب سؤال‌ها را لو نده؛ "
    "فقط الگوی عملکرد را تحلیل کن. خروجی فقط JSON:\n"
    '{"verdict":"جملهٔ جمع‌بندی صمیمی — حداکثر ۲۰ کلمه",'
    '"strengths":["حداکثر ۲ نقطهٔ قوت مشخص"],'
    '"weaknesses":["حداکثر ۲ نقطهٔ ضعف با نام مبحث"],'
    '"next_actions":["حداکثر ۳ اقدام مشخص برای امروز/این هفته"]}'
)


def _exam_fallback(correct: int, total: int, topics: list[dict]) -> dict:
    pct = round(correct * 100 / total) if total else 0
    if pct >= 80:
        verdict = f"عالی بود! {fa_num(pct)}٪ — این یعنی تسلط واقعی."
    elif pct >= 50:
        verdict = f"{fa_num(pct)}٪ — پایه‌ات خوب است؛ حالا نوبت تثبیت نقاط ضعف است."
    else:
        verdict = f"{fa_num(pct)}٪ — نگران نباش؛ از همین‌جا مسیر رشد شروع می‌شود."
    good = [t["title"] for t in topics if t.get("status") == "correct"][:2]
    bad = [t["title"] for t in topics if t.get("status") == "wrong"][:2]
    acts = []
    for b in bad[:2]:
        acts.append(f"از بخش «مرور خطاها» همان مبحث «{b}» را دوباره ببین")
    if not bad:
        acts.append("سطح بعدی را با یک آزمون سخت‌تر امتحان کن")
    acts.append("جلسهٔ «مرور هوشمند» را برای اشتباه‌های قدیمی شروع کن")
    return {
        "verdict": verdict,
        "strengths": good or ["حضور منظم در آزمون‌ها — همین قدم اول است"],
        "weaknesses": bad or ["نقطهٔ ضعف خاصی دیده نشد"],
        "next_actions": acts[:3],
    }


@ai_everywhere_bp.route("/api/ai/exam-report", methods=["POST"])
def ai_exam_report():
    uid, err = _need_uid()
    if err:
        return err
    body = request.get_json(silent=True) or {}
    try:
        correct = int(body.get("correct") or 0)
        total = int(body.get("total") or 0)
    except (TypeError, ValueError):
        return jsonify({"success": False, "error": "نتیجهٔ آزمون نامعتبر است"}), 400
    if total <= 0 or not (0 <= correct <= total):
        return jsonify({"success": False, "error": "نتیجهٔ آزمون نامعتبر است"}), 400
    topics = []
    for t in (body.get("topics") or [])[:30]:
        if isinstance(t, dict) and t.get("title"):
            topics.append({"title": _norm_ws(t["title"])[:60],
                           "status": "correct" if t.get("status") == "correct" else
                                     ("wrong" if t.get("status") == "wrong" else "skip")})
    hints = 0
    try:
        hints = int(body.get("hints_used") or 0)
    except (TypeError, ValueError):
        pass

    data = _ai_json(
        _EXAM_SYSTEM,
        f"نتیجهٔ آزمون: {fa_num(correct)} از {fa_num(total)} درست"
        + (f" (از {fa_num(hints)} راهنما استفاده کرده)" if hints else "")
        + f".\nمباحث و وضعیت: {json.dumps(topics, ensure_ascii=False) if topics else 'ثبت نشده'}\n"
        "تحلیل JSON بده.",
        ["verdict", "strengths", "weaknesses", "next_actions"],
    )
    if data:
        out = {
            "verdict": _norm_ws(data["verdict"])[:220],
            "strengths": [_norm_ws(s)[:90] for s in (data["strengths"] or [])[:2] if _norm_ws(s)],
            "weaknesses": [_norm_ws(s)[:90] for s in (data["weaknesses"] or [])[:2] if _norm_ws(s)],
            "next_actions": [_norm_ws(s)[:110] for s in (data["next_actions"] or [])[:3] if _norm_ws(s)],
            "mode": "ai",
        }
        if out["strengths"] or out["weaknesses"]:
            return jsonify({"success": True, "report": out})

    return jsonify({"success": True, "report": {**_exam_fallback(correct, total, topics), "mode": "local"}})


# ═══════════════════ ۳) روایت هوشمند پیش‌بینی — پیش‌بینی ═══════════════════

_PRED_SYSTEM = (
    "تو مشاور تحصیلیِ صمیمی برنامهٔ «آموزشگاه ریاضی هوشمند» هستی. گزارشِ «تخمین نمره» "
    "دانش‌آموز پایهٔ ۷ تا ۹ را به روایتی امیدوارکننده و قابل‌اقدام تبدیل می‌کنی. "
    "این تخمین آموزشی است، نه قضاوت — لحن باید به دانش‌آموز حس کنترل بدهد. "
    "خروجی فقط JSON:\n"
    '{"headline":"تیتر کوتاه صمیمی — حداکثر ۱۰ کلمه",'
    '"story":"روایت ۲-۳ جمله‌ای: عددها یعنی چه و کجا در حال رشدی",'
    '"what_if":"اگر همین روند را ادامه بدهی چه می‌شود — یک جملهٔ واقع‌بینانه",'
    '"first_step":"اولین قدم مشخص این هفته"}'
)


def _pred_fallback(report: dict) -> dict:
    est = report.get("estimate") or {}
    rows = report.get("topicBreakdown") or []
    weakest = rows[0]["topic"] if rows else ""
    point = est.get("point")
    band = est.get("bandFa") or ""
    story = (f"تخمین فعلی‌ات {fa_num(point)} از ۲۰ ({band}) است؛ این عدد از "
             f"{fa_num(report.get('evidence', {}).get('answeredQuestions') or 0)} سؤال واقعی تو ساخته شده.")
    if weakest:
        story += f" ضعیف‌ترین مبحثت فعلاً «{weakest}» است — یعنی بیشترین رشد ممکن آنجاست."
    return {
        "headline": "گزارش تو آماده است",
        "story": story,
        "what_if": "با ادامهٔ همین روند، بازهٔ تخمین تنگ‌تر و قابل‌اتکاتر می‌شود.",
        "first_step": f"این هفته روی «{weakest}» تمرکز کن" if weakest
                      else "یک آزمون هوشمند بده تا داده‌ها کامل‌تر شوند",
    }


@ai_everywhere_bp.route("/api/ai/prediction-note", methods=["POST"])
def ai_prediction_note():
    uid, err = _need_uid()
    if err:
        return err
    body = request.get_json(silent=True) or {}
    est = body.get("estimate") if isinstance(body.get("estimate"), dict) else {}
    if not est:
        return jsonify({"success": False, "error": "گزارش پیش‌بینی ارسال نشد"}), 400
    rows = [
        {"topic": _norm_ws(r.get("topic"))[:60], "accuracy": r.get("accuracy")}
        for r in (body.get("topicBreakdown") or [])[:8] if isinstance(r, dict) and r.get("topic")
    ]
    factors = [
        {"label": _norm_ws(f.get("label"))[:60], "value": f.get("value")}
        for f in (body.get("factors") or [])[:4] if isinstance(f, dict) and f.get("label")
    ]
    data = _ai_json(
        _PRED_SYSTEM,
        "گزارش تخمین (خلاصه):\n" + json.dumps(
            {"estimate": {k: est.get(k) for k in ("point", "low", "high", "confidence", "bandFa", "masteryPercent")},
             "topicBreakdown": rows, "factors": factors},
            ensure_ascii=False) + "\n\nروایت JSON بده.",
        ["headline", "story", "what_if", "first_step"],
    )
    if data:
        return jsonify({"success": True, "note": {
            "headline": _norm_ws(data["headline"])[:90],
            "story": _norm_ws(data["story"])[:450],
            "what_if": _norm_ws(data["what_if"])[:220],
            "first_step": _norm_ws(data["first_step"])[:160],
            "mode": "ai",
        }})
    return jsonify({"success": True, "note": {**_pred_fallback({"estimate": est, "topicBreakdown": rows}), "mode": "local"}})


# ═══════════════════ ۴) بازخورد هوشمند چالش — چالش‌ها ═══════════════════

_CH_SYSTEM = (
    "تو مربی ریاضی برنامهٔ «آموزشگاه ریاضی هوشمند» هستی. دانش‌آموز پاسخ چالش را فرستاده و "
    "تأیید نشده. بازخورد کوتاه (۲-۳ جمله) بده: اول تشویق، بعد یک راهبرد مشخص برای بازبینی "
    "پاسخش — اما هرگز جواب نهایی چالش را لو نده. فقط متن فارسی، بدون JSON."
)


def _ch_fallback(status: str) -> str:
    if status == "rejected":
        return ("پاسخت تأیید نشد ولی رها نکن! گام‌به‌گام صورت چالش را دوباره بخوان، "
                "محاسبات وسط را یک‌بار با روش دیگر چک کن و بعد پاسخ بازنویسی‌شده را بفرست — "
                "خیلی از چالش‌ها در تلاش دوم باز می‌شوند.")
    return "پاسخت در صف بررسی است؛ تا تأیید، سراغ تمرین‌های مسیر یادگیری برو تا آمادهٔ چالش بعدی باشی."


@ai_everywhere_bp.route("/api/ai/challenge-feedback", methods=["POST"])
def ai_challenge_feedback():
    uid, err = _need_uid()
    if err:
        return err
    body = request.get_json(silent=True) or {}
    title = _norm_ws(body.get("title"))[:120]
    question = _norm_ws(body.get("question_text"))[:400]
    my_answer = _norm_ws(body.get("my_answer"))[:300]
    status = "rejected" if body.get("status") == "rejected" else "pending"
    if not (title or question):
        return jsonify({"success": False, "error": "اطلاعات چالش ناقص است"}), 400
    text = _ai_text(
        _CH_SYSTEM,
        f"چالش: {title}\nصورت: {question or '(ثبت نشده)'}\nپاسخ دانش‌آموز: {my_answer or '(متنی ثبت نشده)'}\n"
        f"وضعیت: {'رد شده' if status == 'rejected' else 'در انتظار بررسی'}\nبازخورد بنویس.",
    )
    if text:
        return jsonify({"success": True, "text": text[:700], "mode": "ai"})
    return jsonify({"success": True, "text": _ch_fallback(status), "mode": "local"})


# ═══════════════════ ۵) مربی بازی — بازی‌ها ═══════════════════

_GAME_SYSTEM = (
    "تو مربی بازی‌محورِ برنامهٔ «آموزشگاه ریاضی هوشمند» برای پایه‌های ۷ تا ۹ هستی. "
    "پیام‌های کوتاه پرانرژی می‌دهی که بازی را به یادگیری وصل کند. فقط متن فارسی، بدون JSON."
)


def _game_fallback(action: str) -> str:
    if action == "suggest":
        return ("این بازی دقیقاً همان مهارتی را تمرین می‌دهد که هنوز جام نشده — "
                "یک دست کوتاه بزن و ببین سرعتت چقدر بهتر شده!")
    return ("نتیجهٔ خوبی بود! بعد از هر دست، اشتباه‌هایت را مرور کن — "
            "همین تفاوت بین امتیاز متوسط و رکورد جدید است.")


@ai_everywhere_bp.route("/api/ai/game-coach", methods=["POST"])
def ai_game_coach():
    uid, err = _need_uid()
    if err:
        return err
    body = request.get_json(silent=True) or {}
    action = "feedback" if body.get("action") == "feedback" else "suggest"
    weak = [_norm_ws(w)[:60] for w in (body.get("weak_skills") or [])[:4] if _norm_ws(w)]
    games = [_norm_ws(g)[:40] for g in (body.get("games") or [])[:4] if _norm_ws(g)]
    score_line = ""
    if action == "feedback":
        score_line = (f"امتیاز این دست: {fa_num(body.get('score') or 0)} · "
                      f"بهترین رکورد: {fa_num(body.get('best') or 0)} · "
                      f"خطاها: {_norm_ws(body.get('wrong_summary'))[:150] or 'ثبت نشده'}")
    msg = (f"مهارت‌های ضعیف کاربر: {'؛ '.join(weak) if weak else 'دادهٔ کافی نیست'}\n"
           f"بازی‌های پیشنهادی: {'؛ '.join(games) if games else '—'}\n{score_line}\n"
           "یک پیام مربی‌گری کوتاه (۱-۲ جمله) بنویس.")
    text = _ai_text(_GAME_SYSTEM, msg)
    if text:
        return jsonify({"success": True, "text": text[:400], "mode": "ai"})
    return jsonify({"success": True, "text": _game_fallback(action), "mode": "local"})


# ═══════════════════ ۶) توضیح سؤالِ من — سؤال‌های من (vision) ═══════════════════

_MYQ_SYSTEM = (
    "تو معلم ریاضیِ صبور برنامهٔ «آموزشگاه ریاضی هوشمند» برای پایه‌های ۷ تا ۹ هستی. "
    "دانش‌آموز تصویر یک سؤال چهارگزینه‌ای خودش را فرستاده و گزینهٔ درستش مشخص است. "
    "حل کامل و آموزشی گام‌به‌گام به فارسیِ روان بنویس: اول صورت مسئله را با کلمات خودت بازگو کن، "
    "بعد هر گام با دلیل، و در پایان توضیح بده چرا گزینهٔ درست درست است. "
    "از LaTeX برای فرمول‌ها استفاده کن (مثل $x^2$). فقط متن فارسی — بدون JSON."
)
_MYQ_MAX_BYTES = 7_000_000  # ~۷ مگابایت برای data URL


def _validate_data_image(raw) -> str | None:
    if not isinstance(raw, str) or not raw.startswith("data:image/"):
        return None
    if len(raw) > _MYQ_MAX_BYTES:
        return None
    return raw


@ai_everywhere_bp.route("/api/ai/check-answer", methods=["POST"])
def ai_check_answer():
    uid, err = _need_uid()
    if err:
        return err
    body = request.get_json(silent=True) or {}
    q_img = _validate_data_image(body.get("question_image"))
    if not q_img:
        return jsonify({"success": False,
                        "error": "تصویر سؤال لازم است (حجم کمتر از ۷ مگابایت)"}), 400
    letter = _norm_ws(body.get("correct_letter"))[:2]
    if letter not in ("الف", "ب", "ج", "د", "الف)", "ب)", "ج)", "د)"):
        letter = ""
    try:
        from backend.chat_ai import _ai_chat, _runinfra_headers  # noqa: F401 — فقط بررسی پیکربندی
        from backend.chat_ai import get_chat_config
        if not get_chat_config()["configured"]:
            return jsonify({
                "success": True, "mode": "local",
                "text": ("توضیح هوشمند این سؤال به اینترنت و سرویس هوش مصنوعی نیاز دارد. "
                         "الان در دسترس نیست — بعداً دوباره امتحان کن، یا همین تصویر را در "
                         "گفتگو با معلم هوشمند بفرست."),
            })
    except Exception:
        return jsonify({"success": True, "mode": "local",
                        "text": "سرویس هوش مصنوعی فعلاً در دسترس نیست؛ کمی بعد دوباره امتحان کن."})

    user_content = [
        {"type": "text",
         "text": ("تصویر سؤال ریاضی را ببین و حل کامل آموزشی گام‌به‌گام بنویس."
                  + (f" گزینهٔ درست ثبت‌شده: «{letter}» — در پایان توضیح بده چرا این گزینه درست است."
                     if letter else " گزینهٔ درست خودت را هم اعلام کن."))},
        {"type": "image_url", "image_url": {"url": q_img}},
    ]
    exp_img = _validate_data_image(body.get("explanation_image"))
    if exp_img:
        user_content.append({"type": "image_url", "image_url": {"url": exp_img}})
    try:
        from backend.chat_ai import _ai_chat
        text, cerr, _model = _ai_chat(
            [{"role": "system", "content": _MYQ_SYSTEM},
             {"role": "user", "content": user_content}],
            reasoning_effort="low",
            timeout=40, retries=1,  # راند ۳۹: vision کندتر است — کلاینت ۴۵ ثانیه صبر می‌کند
        )
    except Exception:
        logger.exception("ai_everywhere: check-answer failed")
        cerr = "api_error"
        text = ""
    if not cerr and text and text.strip():
        return jsonify({"success": True, "text": text.strip()[:6000], "mode": "ai"})
    return jsonify({
        "success": True, "mode": "local",
        "text": ("الان نتوانستیم توضیح هوشمند بسازیم (احتمالاً اتصال ناپایدار است). "
                 "چند لحظه دیگر دوباره امتحان کن — یا تصویر سؤال را در گفتگو با معلم هوشمند بفرست."),
    })


# ═══════════════════ ۷) خلاصهٔ هوشمند اشتباهات — پروفایل ═══════════════════

_MISTAKE_SYSTEM = (
    "تو مربی یادگیریِ برنامهٔ «آموزشگاه ریاضی هوشمند» هستی. الگوی اشتباهات اخیر دانش‌آموز "
    "پایهٔ ۷ تا ۹ را تحلیل می‌کنی. صادق اما مهربان باش؛ اشتباه را فرصت یادگیری نشان بده. "
    "خروجی فقط JSON:\n"
    '{"headline":"یک جملهٔ جمع‌بندی صمیمی",'
    '"patterns":["حداکثر ۳ الگوی اشتباه مشخص با نام مبحث"],'
    '"advice":["حداکثر ۳ توصیهٔ مشخص و قابل‌انجام"]}'
)

_SUMMARY_CACHE: dict = {}


def _mistake_fallback(mistakes: dict) -> dict:
    total = mistakes["total"]
    resolved = mistakes["resolved"]
    tops: dict = {}
    for m in mistakes["recent"]:
        t = m["topic"] or "بدون مبحث"
        tops[t] = tops.get(t, 0) + m["count"]
    ranked = sorted(tops.items(), key=lambda kv: -kv[1])[:3]
    patterns = [f"«{t}» — {fa_num(c)} بار اشتباه اخیر" for t, c in ranked] or \
               ["هنوز اشتباه ثبت‌شده‌ای نداری — با تمرین فعال، داده‌های تحلیل ساخته می‌شوند"]
    advice = []
    if mistakes["due"]:
        advice.append(f"{fa_num(mistakes['due'])} اشتباه سررسید مرور دارد — جلسهٔ «مرور هوشمند» را شروع کن")
    if ranked:
        advice.append(f"یک تمرین کوتاه از «{ranked[0][0]}» بزن و توضیح هر گام را کامل بخوان")
    if resolved and total:
        advice.append(f"تا حالا {fa_num(resolved)} اشتباه را جبران کرده‌ای — همین مسیر را ادامه بده")
    if not advice:
        advice.append("بعد از هر پاسخ غلط، توضیح را کامل بخوان — سریع‌ترین راه رشد است")
    return {"headline": f"{fa_num(total)} اشتباه ثبت‌شده، {fa_num(resolved)} جبران‌شده",
            "patterns": patterns, "advice": advice[:3]}


@ai_everywhere_bp.route("/api/ai/mistake-summary", methods=["GET"])
def ai_mistake_summary():
    uid, err = _need_uid()
    if err:
        return err
    now = time.time()
    hit = _SUMMARY_CACHE.get(int(uid))
    if hit and hit[0] > now:
        return jsonify(hit[1])

    mistakes = _mistake_brief(uid)
    student = _student_line(uid)
    data = _ai_json(
        _MISTAKE_SYSTEM,
        f"دادهٔ دانش‌آموز:\n{student}\n\nتحلیل JSON بده.",
        ["headline", "patterns", "advice"],
    )
    if data:
        out = {
            "headline": _norm_ws(data["headline"])[:150],
            "patterns": [_norm_ws(p)[:110] for p in (data["patterns"] or [])[:3] if _norm_ws(p)],
            "advice": [_norm_ws(a)[:130] for a in (data["advice"] or [])[:3] if _norm_ws(a)],
            "dueMistakes": mistakes["due"],
            "mode": "ai",
        }
        if out["patterns"]:
            _SUMMARY_CACHE[int(uid)] = (now + _SUMMARY_TTL, out)
            return jsonify({"success": True, **out})
    out = {**_mistake_fallback(mistakes), "dueMistakes": mistakes["due"], "mode": "local"}
    _SUMMARY_CACHE[int(uid)] = (now + _SUMMARY_TTL, out)
    return jsonify({"success": True, **out})


# ═══════════════════ ۸) «چرا این گام؟» — اثبات‌ها ═══════════════════

_PROOF_SYSTEM_BASE = (
    "تو معلم ریاضیِ برنامهٔ «آموزشگاه ریاضی هوشمند» هستی و درس اثبات می‌دهی. "
    "دانش‌آموز یک گام از اثبات را دیده و می‌خواهد «چرایی»اش را عمیق‌تر بفهمد. "
    "توضیح بده: شهودِ پشت گام + یک مثال کوچک عددی + چرا گام بعدی بدون این گام نمی‌شود. "
    "زبان ساده و کوتاه (۴-۶ جمله). فقط متن فارسی — بدون JSON.\n"
)


@ai_everywhere_bp.route("/api/ai/proof-step", methods=["POST"])
def ai_proof_step():
    uid, err = _need_uid()
    if err:
        return err
    body = request.get_json(silent=True) or {}
    grade = None
    try:
        from backend.grade_policy import normalize_grade
        grade = normalize_grade(body.get("grade"))
    except Exception:
        grade = None
    if not grade:
        # گیت پایه — رد صریح، بدون هیچ فالبک به پایهٔ دیگر (قانون راند ۳۸)
        return jsonify({"success": False,
                        "error": "پایهٔ معتبر لازم است (۷ یا ۸ یا ۹)"}), 400
    rule = _norm_ws(body.get("rule_title"))[:100]
    statement = _norm_ws(body.get("statement"))[:250]
    reason = _norm_ws(body.get("reason"))[:200]
    if not statement:
        return jsonify({"success": False, "error": "متن گام لازم است"}), 400
    prof_grade = _grade_of(uid)
    grade_note = ""
    if prof_grade and prof_grade != grade:
        grade_note = f"\n(توجه: اثبات متعلق به پایهٔ {grade} است؛ فقط محتوای همین پایه را توضیح بده.)"
    text = _ai_text(
        _PROOF_SYSTEM_BASE + f"این اثبات برای پایهٔ {grade} ({_GRADE_FA[grade]}) است — "
        "فقط از دانش و اصطلاحات همان پایه استفاده کن.",
        f"عنوان قاعده: {rule or '—'}\nگام: {statement}\nدلیل ثبت‌شده: {reason or '—'}{grade_note}\n"
        "چرایی این گام را توضیح بده.",
    )
    if text:
        return jsonify({"success": True, "text": text[:900], "mode": "ai"})
    return jsonify({
        "success": True, "mode": "local",
        "text": (f"دلیل ثبت‌شدهٔ این گام: {reason or '—'} "
                 "برای فهم عمیق‌تر، یک عدد کوچک جای نمادها بگذار و گام را با عدد دوباره اجرا کن — "
                 "الگوی گام‌ها همان می‌ماند و چرایی‌اش روشن می‌شود."),
    })


# ═══════════════════ ۹) تحلیل خطای گام حالت معلم — حل‌گر ═══════════════════

_GUIDED_SYSTEM = (
    "تو معلم ریاضیِ برنامهٔ «آموزشگاه ریاضی هوشمند» هستی. در «حالت معلمِ» حل‌گر، دانش‌آموز "
    "یک گام را اشتباه جواب داده. تشخیص بده کجا دچار سوءبرداشت شده و مسیر فکری درست را "
    "با یک سؤال راهنما باز کن — اما جواب نهایی را لو نده (خودِ برنامه بعداً نشان می‌دهد). "
    "۲-۴ جملهٔ فارسیِ صمیمی. فقط متن — بدون JSON."
)


def _guided_fallback(topic: str) -> str:
    t = f" در «{topic}»" if topic else ""
    return (f"پاسخت با گام درست یکی نیست{t}. علامت‌ها و ترتیب عملیات را دوباره چک کن و "
            "ببین دادهٔ مسئله کدام عدد را می‌خواهد — معمولاً خطای این‌جاهاست، نه مفهوم اصلی.")


@ai_everywhere_bp.route("/api/ai/guided-check", methods=["POST"])
def ai_guided_check():
    uid, err = _need_uid()
    if err:
        return err
    body = request.get_json(silent=True) or {}
    topic = _norm_ws(body.get("topic_title"))[:80]
    question = _norm_ws(body.get("question"))[:250]
    step = _norm_ws(body.get("step_text"))[:200]
    my = _norm_ws(body.get("my_answer"))[:100]
    if not (question or step) or not my:
        return jsonify({"success": False, "error": "اطلاعات گام ناقص است"}), 400
    text = _ai_text(
        _GUIDED_SYSTEM,
        f"مبحث: {topic or '—'}\nمسئله/گام: {question or step}\nگام در حال اجرا: {step or '—'}\n"
        f"پاسخ دانش‌آموز: {my}\nتشخیص سوءبرداشت و یک سؤال راهنما بنویس (بدون لو دادن جواب).",
    )
    if text:
        return jsonify({"success": True, "text": text[:600], "mode": "ai"})
    return jsonify({"success": True, "text": _guided_fallback(topic), "mode": "local"})


# ═══════════════════ ۱۰) جمع‌بندی هوشمند مرور — مسیر یادگیری ═══════════════════

_REVIEW_SYSTEM = (
    "تو معلم ریاضیِ برنامهٔ «آموزشگاه ریاضی هوشمند» هستی. دانش‌آموز تازه یک جلسهٔ «مرور "
    "هوشمند» تمام کرده (مرور اشتباه‌های قدیمی). جمع‌بندی کوتاه و انگیزشی بنویس: "
    "چه چیزی تثبیت شد، چه چیزی هنوز نیاز به تمرین دارد، و قدم بعدی. ۳-۵ جملهٔ فارسی. "
    "فقط متن — بدون JSON."
)


def _review_fallback(correct: int, total: int) -> str:
    pct = round(correct * 100 / total) if total else 0
    if pct >= 80:
        return (f"آفرین! {fa_num(pct)}٪ مرورها را درست جواب دادی — یعنی آن اشتباه‌ها واقعاً "
                "جبران شده‌اند. برای حفظ این تسلط، دفعهٔ بعد سراغ مرور سررسیدهای جدید برو.")
    if pct >= 50:
        return (f"{fa_num(pct)}٪ مرورها درست بود — نیمی از راه را آمده‌ای. اشتباه‌های باقی‌مانده "
                "را یک‌بار دیگر با توضیح کامل ببین و بعد از مسیر یادگیری، دو تمرین از همان مبحث بزن.")
    return (f"{fa_num(pct)}٪ مرورها درست بود — اشکالی ندارد، این یعنی دقیقاً همین‌جاها را باید "
            "با هم کار کنیم. توضیح هر سؤال غلط را کامل بخوان و فردا دوباره مرور را شروع کن؛ "
            "تکرار کوتاه و منظم معجزه می‌کند.")


@ai_everywhere_bp.route("/api/ai/review-note", methods=["POST"])
def ai_review_note():
    uid, err = _need_uid()
    if err:
        return err
    body = request.get_json(silent=True) or {}
    results = body.get("results") or []
    if not isinstance(results, list) or not results:
        return jsonify({"success": False, "error": "نتیجهٔ مرور ارسال نشد"}), 400
    total = len(results[:50])
    correct = sum(1 for r in results[:50] if (r or {}).get("correct"))
    topics = []
    for r in results[:50]:
        if isinstance(r, dict):
            t = _norm_ws(r.get("topic") or r.get("topic_title"))[:60]
            if t and not r.get("correct") and t not in topics:
                topics.append(t)
    text = _ai_text(
        _REVIEW_SYSTEM,
        f"نتیجهٔ جلسهٔ مرور: {fa_num(correct)} از {fa_num(total)} درست.\n"
        + (f"مباحث هنوز ضعیف: {'؛ '.join(topics[:5])}" if topics else "همهٔ موارد این جلسه درست بود.")
        + "\nجمع‌بندی بنویس.",
    )
    if text:
        return jsonify({"success": True, "text": text[:800], "mode": "ai",
                        "correct": correct, "total": total})
    return jsonify({"success": True, "text": _review_fallback(correct, total), "mode": "local",
                    "correct": correct, "total": total})


# ═══════════════════ ۱۱) بینش AI — پنل ادمین ═══════════════════

def _admin_stats() -> dict:
    stats = {}
    try:
        from backend.database import get_db
        conn = get_db()
        try:
            for table, label in (("users", "کاربران"), ("conversations", "گفتگوها"),
                                 ("chat_messages", "پیام‌های چت"), ("chat_images", "تصاویر تولیدشده")):
                try:
                    row = conn.execute(f"SELECT COUNT(*) AS c FROM {table}").fetchone()
                    stats[label] = int(row["c"]) if row else 0
                except Exception:
                    stats[label] = 0
            try:
                row = conn.execute("SELECT COUNT(*) AS c FROM solver_cache").fetchone()
                stats["سؤال‌های کش‌شدهٔ حل‌گر"] = int(row["c"]) if row else 0
            except Exception:
                stats["سؤال‌های کش‌شدهٔ حل‌گر"] = 0
        finally:
            try:
                conn.close()
            except Exception:
                pass
    except Exception:
        logger.debug("admin stats failed", exc_info=True)
    return stats


@ai_everywhere_bp.route("/api/admin/ai-insights", methods=["GET"])
def ai_admin_insights():
    uid, err = _need_uid()
    if err:
        return err
    from backend.challenges import is_admin_user
    if not is_admin_user(int(uid)):
        return jsonify({"success": False, "error": "فقط ادمین"}), 403
    stats = _admin_stats()
    stat_line = "؛ ".join(f"{k}: {fa_num(v)}" for k, v in stats.items()) or "داده‌ای موجود نیست"
    text = _ai_text(
        "تو تحلیلگر محصول برنامهٔ آموزشی «آموزشگاه ریاضی هوشمند» هستی و گزارشِ مصرف را برای "
        "ادمین فارسی خلاصه می‌کنی. ۳-۵ جمله: وضعیت کلی، نکتهٔ قابل‌توجه، و یک توصیهٔ عملی. "
        "فقط متن فارسی — بدون JSON.",
        f"آمار پلتفرم — {stat_line}\nخلاصهٔ مدیریتی بنویس.",
    )
    if text:
        return jsonify({"success": True, "stats": stats, "narrative": text[:900], "mode": "ai"})
    return jsonify({
        "success": True, "stats": stats, "mode": "local",
        "narrative": (f"وضعیت فعلی — {stat_line}. برای رشد تعامل، چالش روزانهٔ فعال را با "
                      "سؤال‌های تازه به‌روز نگه دار و مصرف چت را در بازهٔ ۳ ساعته رصد کن."),
    })
