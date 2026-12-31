"""
مسیر یادگیری دوانگو-استایل (Learning Path engine)
====================================================
This module is the gamified learning engine referenced by app.py, gamification.py,
adaptive_quiz.py and score_predictor.py.

Design goals (mapped to the jury feedback):
1. «معلم راهنما» نه «ماشین‌حساب» — lessons teach step-by-step with theory cards,
   worked examples and discovery exercises (see learning_content package).
2. سنجش هوشمند — Elo per topic + per-skill mastery + error diagnosis (error_diagnosis.py)
   with remedial lesson mapping.
3. محتوای متناسب با پایه — curriculum is strictly scoped per grade (۷/۸/۹).
4. ثبت واقعی عملکرد — everything here feeds the honest mastery report (score_predictor.py).

State lives inside the user_app_state blob under key "learning" so it syncs
across devices through the existing state-sync pipeline.
"""
from __future__ import annotations

import datetime as _dt
import json
import random

# --------------------------------------------------------------------------
# Content import (kept in a separate package so this engine stays readable)
# --------------------------------------------------------------------------
from backend.learning_content import (  # noqa: E402
    GRADES,
    _GRADE_TITLES,
    get_grade_entry,
    get_lesson as _content_get_lesson,
    get_path_units,
    get_unit as _content_get_unit,
    iter_all_lessons,
    legacy_test_keys,
    resolve_grade,
)

# --------------------------------------------------------------------------
# XP / Levels
# --------------------------------------------------------------------------

# cumulative XP needed to REACH each level (index 0 => level 1)
_LEVEL_TABLE = [
    0, 100, 250, 450, 700, 1000, 1400, 1900, 2500, 3200, 4000,
    5000, 6200, 7600, 9200, 11000, 13000, 15500, 18500, 22000, 26000,
]

_LEVEL_TITLES = [
    "تازه‌کار", "کاوشگر", "جویای ریاضی", "حل‌کننده", "ریاضی‌دان کوچک",
    "معدن‌کار اعداد", "مهندس معادله", "استاد الگو", "قهرمان هندسه", "نابغه محاسبه",
    "ستاره ریاضی", "افسانه اعداد", "اسطوره ریاضی",
]


def level_for_xp(xp: int) -> dict:
    """Return full level info for a given total XP (authoritative: users.xp)."""
    xp = max(0, int(xp or 0))
    level = 1
    for i, threshold in enumerate(_LEVEL_TABLE):
        if xp >= threshold:
            level = i + 1
    current_start = _LEVEL_TABLE[level - 1] if level <= len(_LEVEL_TABLE) else _LEVEL_TABLE[-1]
    if level < len(_LEVEL_TABLE):
        next_at = _LEVEL_TABLE[level]
    else:
        # beyond the table every level costs +4000 XP
        extra = level - len(_LEVEL_TABLE)
        next_at = _LEVEL_TABLE[-1] + 4000 * (extra + 1)
        current_start = _LEVEL_TABLE[-1] + 4000 * extra if extra else _LEVEL_TABLE[-1]
    span = max(1, next_at - current_start)
    progress = int((xp - current_start) / span * 100)
    title = _LEVEL_TITLES[min(level - 1, len(_LEVEL_TITLES) - 1)]
    return {
        "level": level,
        "title": title,
        "xp": xp,
        "currentLevelXp": current_start,
        "nextLevelXp": next_at,
        "xpToNext": max(0, next_at - xp),
        "progressPct": max(0, min(100, progress)),
    }


# --------------------------------------------------------------------------
# learning-state helpers
# --------------------------------------------------------------------------

def extract_learning_state(state: dict | None) -> dict:
    """Return the normalized "learning" blob of a user_app_state dict.

    سری ۲ fix: اگر blob وجود نداشت، دیکشنری جدید حتماً به state وصل می‌شود
    تا جهش‌های بعدی (streak/XP/progress) هنگام save_state از دست نروند.
    """
    state = state if isinstance(state, dict) else {}
    learning = state.get("learning")
    if not isinstance(learning, dict):
        learning = {}
        state["learning"] = learning
    _normalize_learning(learning)
    return learning


def _as_learning(obj: dict | None) -> dict:
    """Accept EITHER a full state dict or the learning blob itself and return
    a mutable reference to the actual blob (so mutations persist upstream).

    app.py mixes both conventions:
      - state wrapper:  state = _load_state(uid); complete_lesson(state, ...)
      - blob directly:  learning = state.get("learning") or {}; register_activity_xp(learning, ...)
    """
    if obj is None:
        return {}
    if isinstance(obj.get("learning"), (dict, type(None))) and "learning" in obj:
        blob = obj.get("learning")
        if not isinstance(blob, dict):
            blob = {}
            obj["learning"] = blob
        return blob
    return obj


def _normalize_learning(learning: dict) -> None:
    learning.setdefault("topicMastery", {})
    learning.setdefault("skillMastery", {})
    learning.setdefault("progress", {})
    learning.setdefault("gems", 0)
    learning.setdefault("dailyGoal", 30)
    learning.setdefault("dailyXp", {"date": None, "xp": 0})
    learning.setdefault("streak", {"count": 0, "best": 0, "freezes": 0, "lastActiveDate": None})
    learning.setdefault("quests", {})
    if not isinstance(learning.get("topicMastery"), dict):
        learning["topicMastery"] = {}
    if not isinstance(learning.get("skillMastery"), dict):
        learning["skillMastery"] = {}
    if not isinstance(learning.get("progress"), dict):
        learning["progress"] = {}
    # راند ۴۲: تعمیر entry-های progress و quests در «همهٔ مسیرهای خواندن» —
    # entry بولی/رشته‌ای قدیمی دیگر هرگز curriculum/complete را ۵۰۰ نمی‌کند
    try:
        from backend.user_state import sanitize_learning_state
        sanitize_learning_state(learning)
    except Exception:
        pass


def _pentry(progress, key: str) -> dict:
    """راند ۴۲: entry پیشرفت به‌صورت امن — همیشه dict (دادهٔ قدیمی/خراب هم امن است)."""
    v = (progress or {}).get(key)
    if isinstance(v, dict):
        return v
    if isinstance(v, bool):
        return {"completed": bool(v), "passed": bool(v)}
    if isinstance(v, str):
        done = v.strip().lower() in ("done", "true", "completed", "1", "passed")
        return {"completed": done, "passed": done}
    return {}


def _tehran_now():
    """راند ۴۳: زمان مرجع = تهران — قبلاً date.today() سرور (UTC) بود و
    استریک/هدف روزانه/مأموریت‌ها ساعت ۰۳:۳۰ به‌وقت دانش‌آموز می‌چرخید."""
    try:
        from zoneinfo import ZoneInfo
        return _dt.datetime.now(ZoneInfo("Asia/Tehran"))
    except Exception:
        return _dt.datetime.now()


def _today() -> str:
    return _tehran_now().date().isoformat()


# --------------------------------------------------------------------------
# Elo (adaptive difficulty per topic) — used by adaptive_quiz.py
# --------------------------------------------------------------------------

ELO_DEFAULT = 1150.0
ELO_MIN = 750.0
ELO_MAX = 1650.0


def get_elo(learning: dict, topic_id) -> float:
    mastery = (learning or {}).get("topicMastery") or {}
    row = mastery.get(str(topic_id))
    # راند ۴۳: دفاع — مقدار عددی/خراب → پیش‌فرض (قبلاً AttributeError → ۵۰۰)
    if not isinstance(row, dict):
        return ELO_DEFAULT
    try:
        elo = float(row.get("elo", ELO_DEFAULT))
    except (TypeError, ValueError):
        elo = ELO_DEFAULT
    return max(ELO_MIN, min(ELO_MAX, elo))


def _apply_elo_results(learning: dict, topic_id, results: list[dict], k: float = 24.0) -> None:
    """Update the user's Elo for a topic from graded answers.

    results: [{"correct": bool, "difficulty": "ساده|متوسط|سخت"}, ...]
    """
    from backend.adaptive_quiz import DIFFICULTY_ELO  # local import avoids cycle

    if topic_id is None or not results:
        return
    learning = _as_learning(learning)
    mastery = learning.setdefault("topicMastery", {})
    key = str(topic_id)
    row = mastery.get(key)
    # راند ۴۳: دفاع نوع — مقدار عددی/خراب → از نو شروع (قبلاً row.update کرش می‌کرد)
    if not isinstance(row, dict):
        row = {"elo": ELO_DEFAULT, "attempts": 0, "correct": 0}
    elo = float(row.get("elo", ELO_DEFAULT))
    attempts = int(row.get("attempts", 0))
    correct = int(row.get("correct", 0))

    for r in results:
        diff = r.get("difficulty") or "متوسط"
        q_elo = DIFFICULTY_ELO.get(diff, 1150)
        expected = 1.0 / (1.0 + 10 ** ((q_elo - elo) / 400.0))
        score = 1.0 if r.get("correct") else 0.0
        elo += k * (score - expected)
        attempts += 1
        if r.get("correct"):
            correct += 1

    row.update({
        "elo": round(max(ELO_MIN, min(ELO_MAX, elo)), 1),
        "attempts": attempts,
        "correct": correct,
        "lastAt": _dt.datetime.now(_dt.timezone.utc).replace(tzinfo=None).isoformat(),
    })
    mastery[key] = row


# --------------------------------------------------------------------------
# Streak / daily goal / XP activity
# --------------------------------------------------------------------------

GOAL_OPTIONS = (20, 30, 50, 80, 120)
FREEZE_COST_GEMS = 200
GOAL_BONUS_GEMS = 5


def register_activity_xp(learning: dict, xp_gain: int) -> dict:
    """Register real XP earned today: updates streak + daily goal + quests.

    Called by server routes with SERVER-COMPUTED xp only (never client trust).
    Returns a gamification snapshot for the route response.
    """
    learning = _as_learning(learning)
    _normalize_learning(learning)
    today = _today()

    # ---- daily XP bucket ----
    daily = learning.get("dailyXp") or {}
    if daily.get("date") != today:
        daily = {"date": today, "xp": 0, "goalBonusAt": None}
    daily["xp"] = int(daily.get("xp", 0)) + max(0, int(xp_gain or 0))
    learning["dailyXp"] = daily

    # ---- streak ----
    streak = learning.get("streak") or {}
    last = streak.get("lastActiveDate")
    if last != today:
        yesterday = (_tehran_now().date() - _dt.timedelta(days=1)).isoformat()
        if last == yesterday:
            streak["count"] = int(streak.get("count", 0)) + 1
        elif last is None:
            streak["count"] = 1
        else:
            # راند ۴۳ — فریز واقعاً مصرف می‌شود:
            # قبلاً فریز خریداری می‌شد ولی هرگز مصرف نمی‌شد (فقط سنگ جواهر بود) و
            # استریک با یک روز فاصله همیشه صفر می‌شد.
            freezes = int(streak.get("freezes", 0) or 0)
            if last and freezes > 0:
                streak["freezes"] = freezes - 1
                streak["frozenDays"] = int(streak.get("frozenDays", 0) or 0) + 1
                # شمارندهٔ استریک حفظ می‌شود (نه افزایش) — روزِ ازدست‌رفته با فریز پوشیده شد
            else:
                streak["count"] = 1
        streak["lastActiveDate"] = today
        streak["best"] = max(int(streak.get("best", 0)), int(streak.get("count", 0)))

    # ---- daily goal bonus (once per day) ----
    goal_met = daily["xp"] >= int(learning.get("dailyGoal", 30))
    if goal_met and not daily.get("goalBonusAt"):
        daily["goalBonusAt"] = today
        learning["gems"] = int(learning.get("gems", 0)) + GOAL_BONUS_GEMS

    # ---- daily quests (xp quest auto-progress) ----
    _ensure_quests_for_today(learning)
    if xp_gain:
        quests = learning["quests"]
        progress = quests.setdefault("progress", {})
        for q in quests.get("ids", []):
            if q.startswith("xp"):
                progress[q] = min(
                    _QUEST_DEFS[q]["target"],
                    int(progress.get(q, 0)) + max(0, int(xp_gain or 0)),
                )

    return gamification_snapshot(learning)


def gamification_snapshot(learning: dict) -> dict:
    daily = learning.get("dailyXp") or {}
    streak = learning.get("streak") or {}
    goal = int(learning.get("dailyGoal", 30))
    return {
        "gems": int(learning.get("gems", 0)),
        "streak": {
            "count": int(streak.get("count", 0)),
            "best": int(streak.get("best", 0)),
            "freezes": int(streak.get("freezes", 0)),
            "lastActiveDate": streak.get("lastActiveDate"),
        },
        "dailyXp": int(daily.get("xp", 0)),
        "dailyGoal": goal,
        "goalMet": int(daily.get("xp", 0)) >= goal,
    }


def set_daily_goal(state: dict, goal: int) -> dict:
    learning = _as_learning(state)
    _normalize_learning(learning)
    goal = int(goal or 30)
    if goal not in GOAL_OPTIONS:
        goal = min(GOAL_OPTIONS, key=lambda g: abs(g - goal))
    learning["dailyGoal"] = goal
    return {"success": True, "dailyGoal": goal, **gamification_snapshot(learning)}


def purchase_streak_freeze(state: dict) -> dict:
    """Spend gems to buy a streak freeze (max 2 stocked)."""
    learning = _as_learning(state)
    _normalize_learning(learning)
    streak = learning.get("streak") or {}
    if int(streak.get("freezes", 0)) >= 2:
        return {"success": False, "error": "حداکثر ۲ فریز می‌توانی داشته باشی.", **gamification_snapshot(learning)}
    gems = int(learning.get("gems", 0))
    if gems < FREEZE_COST_GEMS:
        return {
            "success": False,
            "error": "جواهر کافی نداری؛ فریز استریک "
                     + str(FREEZE_COST_GEMS).translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹"))
                     + " جواهر می‌خواهد و الان "
                     + str(gems).translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹"))
                     + " جواهر داری ❄️",
            **gamification_snapshot(learning),
        }
    learning["gems"] = gems - FREEZE_COST_GEMS
    streak["freezes"] = int(streak.get("freezes", 0)) + 1
    learning["streak"] = streak
    return {
        "success": True,
        "message": "فریز استریک خریداری شد! ❄️",
        **gamification_snapshot(learning),
    }


# --------------------------------------------------------------------------
# Daily quests
# --------------------------------------------------------------------------

_QUEST_DEFS = {
    "lesson1": {"title": "یک درس را کامل کن", "icon": "📖", "target": 1, "gems": 10, "metric": "lesson"},
    "lesson2": {"title": "دو درس را کامل کن", "icon": "📚", "target": 2, "gems": 15, "metric": "lesson"},
    "quiz1": {"title": "یک آزمون برگزار کن", "icon": "📝", "target": 1, "gems": 10, "metric": "quiz"},
    "correct8": {"title": "۸ پاسخ درست در تمرین تطبیقی بده", "icon": "🎯", "target": 8, "gems": 15, "metric": "correct"},
    "xp30": {"title": "امروز ۳۰ XP کسب کن", "icon": "⚡", "target": 30, "gems": 10, "metric": "xp"},
    "xp60": {"title": "امروز ۶۰ XP کسب کن", "icon": "🔥", "target": 60, "gems": 20, "metric": "xp"},
    "perfect1": {"title": "یک درس را بدون غلط تمام کن", "icon": "💎", "target": 1, "gems": 20, "metric": "perfect"},
}

_QUEST_POOL = ["lesson1", "quiz1", "xp30", "correct8", "lesson2", "xp60", "perfect1"]


def _ensure_quests_for_today(learning: dict) -> None:
    today = _today()
    quests = learning.get("quests") or {}
    if quests.get("date") == today and quests.get("ids"):
        return
    # deterministic per (date) so all devices agree; seed rotates through the pool
    seed = int(today.replace("-", ""))
    rng = random.Random(seed)
    # راند ۵ (موج ۲): از هر متریک حداکثر یک مأموریت — قبلاً xp30+xp60 یا
    # lesson1+lesson2 با هم می‌آمدند و فهرست تکراری به نظر می‌رسید.
    pool = _QUEST_POOL[:]
    rng.shuffle(pool)
    ids, seen_metrics = [], set()
    for qid in pool:
        metric = _QUEST_DEFS[qid]["metric"]
        if metric in seen_metrics:
            continue
        seen_metrics.add(metric)
        ids.append(qid)
        if len(ids) == 3:
            break
    learning["quests"] = {"date": today, "ids": ids, "progress": {}, "claimed": []}


def get_daily_quests(learning: dict) -> list[dict]:
    learning = _as_learning(learning)
    _normalize_learning(learning)
    _ensure_quests_for_today(learning)
    today = _today()
    utc_today = _dt.datetime.now(_dt.timezone.utc).replace(tzinfo=None).date().isoformat()
    daily = learning.get("dailyXp") or {}
    daily_xp = int(daily.get("xp", 0)) if daily.get("date") == today else 0

    # Derive today's completed lessons / perfect lessons from progress as a safety net
    today_lessons = 0
    today_perfect = 0
    for entry in (learning.get("progress") or {}).values():
        if not isinstance(entry, dict) or not entry.get("completed"):
            continue
        cat = str(entry.get("completedAt") or "")
        if cat.startswith(today) or cat.startswith(utc_today):
            today_lessons += 1
            if float(entry.get("bestAccuracy") or 0) >= 1.0:
                today_perfect += 1

    quests = learning["quests"]
    progress = quests.get("progress") or {}
    claimed = set(quests.get("claimed") or [])
    out = []
    for qid in quests["ids"]:
        d = _QUEST_DEFS[qid]
        if d["metric"] == "xp":
            prog = daily_xp
        elif d["metric"] == "lesson":
            prog = max(int(progress.get(qid, 0)), today_lessons)
        elif d["metric"] == "perfect":
            prog = max(int(progress.get(qid, 0)), today_perfect)
        else:
            prog = int(progress.get(qid, 0))
        done = prog >= d["target"]
        out.append({
            "id": qid,
            "title": d["title"],
            "icon": d["icon"],
            "target": d["target"],
            "progress": min(prog, d["target"]),
            "gems": d["gems"],
            "done": done,
            "claimed": qid in claimed,
        })
    return out


def update_quest_progress(learning: dict, metric: str, amount: int = 1) -> None:
    """Advance daily quests for a server-trusted metric: lesson|quiz|correct|perfect."""
    learning = _as_learning(learning)
    _normalize_learning(learning)
    _ensure_quests_for_today(learning)
    progress = learning["quests"].setdefault("progress", {})
    for qid in learning["quests"].get("ids", []):
        if _QUEST_DEFS[qid]["metric"] == metric:
            progress[qid] = min(_QUEST_DEFS[qid]["target"], int(progress.get(qid, 0)) + amount)


def claim_quest_reward(state: dict, quest_id: str) -> dict:
    learning = _as_learning(state)
    _normalize_learning(learning)
    _ensure_quests_for_today(learning)
    quests = learning["quests"]
    if quest_id not in quests.get("ids", []):
        return {"success": False, "error": "این مأموریت امروز وجود ندارد."}
    if quest_id in (quests.get("claimed") or []):
        return {"success": False, "error": "جایزه‌ی این مأموریت قبلاً دریافت شده است."}
    d = _QUEST_DEFS[quest_id]
    daily = learning.get("dailyXp") or {}
    today = _today()
    daily_xp = int(daily.get("xp", 0)) if daily.get("date") == today else 0
    prog = daily_xp if d["metric"] == "xp" else int((quests.get("progress") or {}).get(quest_id, 0))
    if d["metric"] in ("lesson", "perfect") and prog < d["target"]:
        synced = {q["id"]: q for q in get_daily_quests(learning)}
        if quest_id in synced:
            prog = int(synced[quest_id]["progress"])
    if prog < d["target"]:
        return {"success": False, "error": "هنوز کامل نشده! اول مأموریت را انجام بده."}
    quests.setdefault("claimed", []).append(quest_id)
    learning["gems"] = int(learning.get("gems", 0)) + d["gems"]
    return {
        "success": True,
        "message": f"+{d['gems']} جواهر گرفتی! 💎",
        "gems": learning["gems"],
        "reward": {"gems": d["gems"]},
        **gamification_snapshot(learning),
    }


# --------------------------------------------------------------------------
# Curriculum / path / progress
# --------------------------------------------------------------------------

def get_curriculum(grade: str | None = None, include_sampad: bool = False) -> dict:
    """Return curriculum skeleton; `grade` filters to a single grade."""
    if grade:
        entry = get_grade_entry(str(grade), include_sampad=include_sampad)
        return {"grades": [entry]}
    return {"grades": [get_grade_entry(g, include_sampad=include_sampad) for g in GRADES]}


def _lesson_state(learning: dict, lesson: dict, prev_done: bool, unit_open: bool = True) -> str:
    """راند ۴۰: درسِ داخل واحدِ قفل همیشه قفل است (رفع over-unlock).

    قبلاً prev_done در هر واحد True می‌شد و درسِ اول واحدِ قفل «active"
    (کلیک‌پذیر) رندر می‌شد؛ حالا unit_open هم شرط است.
    """
    if _pentry(learning.get("progress"), lesson["id"]).get("completed"):
        return "done"
    return "active" if (prev_done and unit_open) else "locked"


def _unit_test_done(learning: dict, unit: dict) -> bool:
    """آزمونِ یک فصل/بخش قبول شده است؟

    کلید فعلی ``unit:<id>`` و کلیدهای قدیمیِ آزمونِ واحدهای منبعِ همان فصل
    (``unit:g7-u13`` و مانند آن، از دورانِ چیدمان واحدمحور) هر دو خوانده می‌شوند
    تا پیشرفت قبلی دانش‌آموز بعد از چیدمان فصل‌محور از دست نرود.
    """
    progress = learning.get("progress") or {}
    cur = _pentry(progress, f"unit:{unit['id']}")
    if cur.get("passed") or cur.get("completed"):
        return True
    if not unit.get("extra"):
        for key in legacy_test_keys(unit):
            if _pentry(progress, key).get("passed"):
                return True
    return False


def _track_of(info: dict) -> str:
    """مسیری که یک درس در آن دیده می‌شود: درس‌های سمپاد فقط در مسیر سمپاد."""
    return "sampad" if (info.get("unit") or {}).get("sampad") else "main"


def _locate_in_track(grade: str, track: str, unit_id: str | None, lesson_id: str):
    """("units", index, unit) — واحدِ نمایشِ یک درس در مسیر داده‌شده.

    درس‌های سمپاد در ایندکس محتوا به واحدِ سمپادِ اصلی وصل‌اند، ولی در مسیر سمپاد
    داخل نمای فصلِ خودشان دیده می‌شوند؛ برای همین اول شناسهٔ واحد و بعد شناسهٔ درس
    جست‌وجو می‌شود. اگر درس در این مسیر نبود (None, None, None).
    """
    units = get_path_units(grade, track)
    for i, u in enumerate(units):
        if unit_id and u.get("id") == unit_id:
            return units, i, u
    for i, u in enumerate(units):
        if any(l.get("id") == lesson_id for l in u.get("lessons") or []):
            return units, i, u
    return units, None, None


def _resolve_start_unit(cand, track_units):
    """راند ۴۵: شناسهٔ ذخیره‌شده در تعیین سطح ممکن است واحدِ قدیمیِ «g7-u13» باشد
    (قبل از چیدمان فصل‌محور) — به واحدِ فصلِ همان درس‌ها نگاشت می‌شود."""
    from backend.learning_content import unit_alias
    ids = {u.get("id") for u in track_units}
    if cand in ids:
        return cand
    try:
        alt = unit_alias(cand)
    except Exception:
        alt = None
    return alt if alt in ids else None


def _start_index_of(learning: dict, track_units: list) -> int:
    """شمارهٔ واحدِ نقطهٔ شروعِ تعیین سطح (با نگاشت شناسهٔ قدیمی)."""
    start_unit = (learning.get("placement") or {}).get("recommendedStartUnit")
    if not start_unit:
        return 0
    start_unit = _resolve_start_unit(start_unit, track_units)
    return next((i for i, u in enumerate(track_units) if u.get("id") == start_unit), 0)


def get_path_with_progress(state: dict, grade: str | None = None, is_sampad: bool = False, track: str = "main") -> dict:
    """مسیر یادگیری یک پایه — فصل‌های کتاب درسی به ترتیب کتاب + بخش تکمیلی.

    track='main'   → فصل‌ها با درس‌های عادی (برای همه)
    track='sampad' → همان فصل‌ها؛ درس‌های 🏅 سمپادِ هر فصل بالای درس‌های عادی آن
                     (فقط برای دانش‌آموز سمپاد؛ گیت در روتر)
    """
    learning = extract_learning_state(state)
    grade = resolve_grade(grade, learning)
    progress = learning.get("progress") or {}
    track_units = get_path_units(grade, "sampad" if track == "sampad" else "main")

    # ═══ راند ۳۷: نقطهٔ شروعِ تعیین سطح واقعاً باز می‌شود ═══
    # پیشنهاد تعیین سطح (یا جای‌گزینی کاربر) تعیین می‌کند از کدام فصل
    # مسیر باز شود؛ فصل‌های قبلش «گذرانده/پرش» محسوب می‌شوند تا کاربر
    # مستقیماً از نقطهٔ ضعف‌گرایش شروع کند (نتیجهٔ سطح کاری بی‌اثر نباشد).
    # شناسهٔ قدیمیِ ذخیره‌شده (واحدِ قبل از چیدمان فصل‌محور) هم نگاشت می‌شود.
    start_unit = None
    try:
        pl = learning.get("placement") or {}
        # report ذخیره‌شدهٔ analyze_placement کلید done ندارد؛ recommendedStartUnit کافی است
        if pl.get("recommendedStartUnit"):
            start_unit = _resolve_start_unit(pl["recommendedStartUnit"], track_units)
    except Exception:
        start_unit = None

    units_out = []
    prev_unit_passed = True  # first unit of each track is always unlocked
    _start_idx = next((i for i, u in enumerate(track_units) if u.get("id") == start_unit), 0) if start_unit else 0
    for _u_i, unit in enumerate(track_units):
        lessons_out = []
        prev_done = True
        # راند ۳۷: فصل‌های قبل از نقطهٔ شروعِ تعیین سطح، از مسیر «پرش» می‌شوند
        is_extra = bool(unit.get("extra"))
        placed_passed_unit = bool(start_unit) and _u_i < _start_idx and not is_extra
        unit_is_start = bool(start_unit) and _u_i == _start_idx
        # راند ۴۰: وضعیت فصل «قبل» از درس‌ها محاسبه می‌شود تا درسِ فصلِ
        # قفل هرگز active (کلیک‌پذیر) رندر نشود — رفع over-unlock
        test_progress = _pentry(progress, f"unit:{unit['id']}")
        test_done = _unit_test_done(learning, unit)
        # بخش «تمرین و بازی‌های تکمیلی» همیشه باز است و فصل‌ها را قفل نمی‌کند
        unit_open = True if is_extra else bool(prev_unit_passed or test_done or unit_is_start)
        for lesson in unit["lessons"]:
            st = _lesson_state(learning, lesson, prev_done, unit_open)
            p = progress.get(lesson["id"]) or {}
            # اگر فصل قبل از نقطهٔ شروع باشد → همهٔ درس‌هایش «گذرانده» دیده می‌شوند
            if placed_passed_unit:
                st = "done"
            lessons_out.append({
                "id": lesson["id"],
                "title": lesson["title"],
                "subtitle": lesson.get("subtitle") or "",
                "icon": lesson.get("icon") or "📘",
                "xp": lesson.get("xp", 15),
                "exerciseCount": len(lesson.get("exercises") or []),
                "state": st,
                # راند ۴۰: stateCode استاندارد چهارحالته + شرط‌ها + گرهٔ بعدی
                "stateCode": (
                    "COMPLETED" if st == "done"
                    else ("IN_PROGRESS" if (st == "active" and (p.get("attempts") or 0) > 0)
                          else ("AVAILABLE" if st == "active" else "LOCKED"))
                ),
                "stars": 0 if placed_passed_unit else int(p.get("stars", 0)),
                "bestAccuracy": None if placed_passed_unit else p.get("bestAccuracy"),
                "prerequisite": None,
                "unlockCondition": (
                    "همیشه باز — تمرین و بازی تکمیلی" if is_extra
                    else ("تکمیل درس قبل در همین فصل" if not placed_passed_unit else "پرش با تعیین سطح")
                ),
                "completionCondition": "پاسخ درست به تمرین‌های درس (قلب‌ها تمام نشود)",
                "placedOut": placed_passed_unit,
                # پرچم «مفهوم ویژهٔ جشنواره» — نشان ⭐ در مسیر
                "bonus": bool(lesson.get("bonus")),
                # پرچم «درس کتاب درسی» و «درس ویژهٔ سمپاد»
                "tb": bool(lesson.get("tb")),
                "sampad": bool(lesson.get("sampad")),
            })
            if st == "done":
                prev_done = True
            elif st == "active":
                prev_done = False

        test_cfg = unit.get("test") or {}
        test_qcount = len(test_cfg.get("questions") or [])
        if not test_qcount:
            test_qcount = min(8, sum(len(l.get("exercises") or []) for l in unit.get("lessons", [])))
        # once the unit's test is passed the unit counts as finished
        unit_state = "done" if (test_done or placed_passed_unit) else ("active" if unit_open else "locked")
        # راند ۴۰: stateCode استاندارد + شرط‌های unlock/تکمیل + گرهٔ بعدی برای هر گره
        prev_unit_id = track_units[_u_i - 1]["id"] if _u_i > 0 else None
        prev_is_extra = bool(track_units[_u_i - 1].get("extra")) if _u_i else False
        unit_state_code = (
            "COMPLETED" if (test_done or placed_passed_unit)
            else ("IN_PROGRESS" if (unit_open and any(l["state"] == "done" for l in lessons_out))
                  else ("AVAILABLE" if unit_open else "LOCKED"))
        )
        is_chapter = not is_extra
        units_out.append({
            "id": unit["id"],
            "title": unit["title"],
            "subtitle": unit.get("subtitle") or "",
            "icon": unit.get("icon") or "📗",
            "color": unit.get("color") or "#7ab648",
            "topicIds": unit.get("topicIds") or [],
            "sampad": bool(unit.get("sampad")),
            "sampadTitle": "🏅 ویژهٔ سمپاد" if unit.get("sampad") else "",
            "sampadLessonCount": int(unit.get("sampadLessons") or 0) or None,
            "bookRef": unit.get("bookRef") or None,
            "state": unit_state,
            "stateCode": unit_state_code,
            "prerequisite": (f"unit:{prev_unit_id}" if (prev_unit_id and not prev_is_extra) else None),
            "unlockCondition": (
                "همیشه باز — تمرین و بازی تکمیلی" if is_extra
                else ("شروع مسیر" if (unit_is_start or _u_i == 0)
                      else f"قبولی آزمون فصل «{track_units[_u_i - 1]['title']}» (حداقل ۷۰٪)")
            ),
            "completionCondition": "قبولی آزمون فصل با حداقل ۷۰٪ درست",
            "scoreRequirement": 0.7,
            "placedOut": placed_passed_unit or None,
            "isStart": unit_is_start or None,
            "extra": is_extra or None,
            "chapter": unit.get("chapter") or None,
            "lessons": lessons_out,
            "test": {
                "id": f"unit:{unit['id']}",
                "title": f"آزمون فصل: {unit['title']}" if is_chapter else f"آزمون بخش: {unit['title']}",
                "questionCount": test_qcount,
                "passed": test_done,
                "bestAccuracy": test_progress.get("bestAccuracy"),
            },
            "doneCount": sum(1 for l in lessons_out if l["state"] == "done"),
            "lessonCount": len(lessons_out),
        })
        # بخش تکمیلی فصل‌ها را قفل نمی‌کند
        if is_extra:
            prev_unit_passed = prev_unit_passed or True if _u_i == 0 else prev_unit_passed
        elif test_done or unit_is_start or placed_passed_unit:
            prev_unit_passed = True
        else:
            prev_unit_passed = False

    completed = sum(
        1 for p in progress.values()
        if isinstance(p, dict) and p.get("completed")
    )
    return {
        "grade": grade,
        "gradeTitle": _GRADE_TITLES.get(grade, f"پایهٔ {grade}"),
        "track": "sampad" if track == "sampad" else "main",
        "units": [u for u in units_out if not u["extra"]],
        # «تمرین و بازی‌های تکمیلی» — بعد از فصل‌های کتاب، همیشه باز
        "extraUnits": [u for u in units_out if u["extra"]],
        "totalLessons": sum(u["lessonCount"] for u in units_out),
        "completedLessons": sum(
            1 for u in units_out for l in u["lessons"] if l["state"] == "done"
        ),
        "gems": int(learning.get("gems", 0)),
        "summary": {"completedLessonsAllGrades": completed},
    }


def get_lesson(lesson_id: str):
    """Return {lesson, skill, unit, grade} for a lesson id (or None)."""
    info = _content_get_lesson(lesson_id)
    if not info:
        return None
    # راند ۵۲: تزریق سؤال‌های باکیفیتِ همان مبحث به تمرین‌های درس —
    # تمام مسیرهای سروینگ درس (app.py) از این wrapper می‌گذرند.
    try:
        from backend.lesson_quality_inject import inject_quality_exercises
        inject_quality_exercises(info)
    except Exception:
        pass
    return info


def _update_skill_mastery(learning: dict, lesson_id: str, accuracy: float) -> float:
    """Mastery 0-100 per lesson; keeps the best result (repeat = practice)."""
    mastery = learning.setdefault("skillMastery", {})
    value = int(round(max(0.0, min(1.0, accuracy)) * 100))
    old = int(mastery.get(lesson_id, 0))
    # a repeat can raise mastery but only slightly lower it (decay-resistant)
    new_value = max(old, value) if value >= old else int(old * 0.9 + value * 0.1)
    mastery[lesson_id] = new_value
    return new_value


def _prereq_ok_for_lesson(learning: dict, lesson_id: str, info: dict, track: str | None = None) -> bool:
    """راند ۴۳ — اعتبارسنجی زنجیرهٔ بازشدن سمت سرور (قانون عمومی، بدون هاردکد).

    قبلاً زنجیره فقط سمت کلاینت بود: POST مستقیم /api/learn/complete برای درسِ
    قفل ۲۰۰ می‌گرفت و XP/ستارهٔ درسِ قفل ثبت می‌شد (skip-ahead).
    قواعد: ۱) درس‌های قبلی همان فصل/بخش کامل باشند؛ ۲) فصل‌های قبل از فصلِ درس
    قبول‌شده باشند — به‌جز فصل‌های قبل از نقطهٔ شروعِ تعیین سطح (پرش رسمی).
    تکرارِ درسی که قبلاً کامل شده همیشه مجاز است (مرور).

    زنجیره در «نمای مسیری» سنجیده می‌شود که درس در آن دیده می‌شود (main یا
    sampad) — یعنی همان فهرستی که دانش‌آموز در مسیر می‌بیند."""
    try:
        grade = str(info.get("grade") or "")
        unit = info.get("unit") or {}
        track = track or _track_of(info)
        track_units, u_idx, view = _locate_in_track(grade, track, unit.get("id"), lesson_id)
        if u_idx is None:
            return True  # محتوای بیرون از این مسیر — گیت دیگر (پایه/سمپاد) جواب می‌دهد
        progress = learning.get("progress") or {}
        # ۱) درس‌های قبلی همین فصل/بخش (در نمای مسیر)
        for l in view.get("lessons", []):
            if l.get("id") == lesson_id:
                break
            if not _pentry(progress, l.get("id")).get("completed"):
                return False
        # ۲) فصل‌های قبل (با احتساب پرشِ تعیین سطح) — بخش تکمیلی همیشه باز است
        if view.get("extra"):
            return True
        start_idx = _start_index_of(learning, track_units)
        for i, u in enumerate(track_units):
            if i >= u_idx:
                break
            if i < start_idx or u.get("extra"):
                continue  # قبل از نقطهٔ شروع تعیین سطح — پرش رسمی
            if not _unit_test_done(learning, u):
                return False
        return True
    except Exception:
        # خطای ساختار محتوا — هرگز مسیر تکمیل را به‌خاطر باگ داخلی قفل نکن
        return True


def _next_lesson_id(info: dict, lesson_id: str, track: str | None = None) -> str | None:
    """درسِ بعدی در نمای مسیر (همان فصل/بخش)؛ اگر آخرین درس بود → آزمون همان فصل/بخش."""
    grade = str(info.get("grade") or "")
    unit = info.get("unit") or {}
    track = track or _track_of(info)
    _units, _idx, view = _locate_in_track(grade, track, unit.get("id"), lesson_id)
    lessons = (view or {}).get("lessons") or unit.get("lessons") or []
    for i, l in enumerate(lessons):
        if l.get("id") == lesson_id:
            if i + 1 < len(lessons):
                return lessons[i + 1]["id"]
            return f"unit:{(view or unit).get('id')}" if lessons else None
    return None


def complete_lesson(state: dict, lesson_id: str, results: list[dict], hearts_left: int, track: str | None = None) -> dict:
    """Grade a finished lesson run: progress, mastery, gems, quests, streak.

    ``track`` ("main" | "sampad" | None) فقط برای یافتن «درس بعدی» و سنجش زنجیرهٔ
    بازشدن در نمای همان مسیر است؛ None یعنی مسیرِ طبیعیِ خودِ درس (درس‌های سمپاد
    فقط در مسیر سمپاد دیده می‌شوند).
    """
    learning = extract_learning_state(state)
    info = _content_get_lesson(lesson_id)
    if not info:
        return {"success": False, "error": "درس یافت نشد"}

    lesson = info["lesson"]
    total = len(results)
    correct = sum(1 for r in results if r.get("correct"))
    accuracy = (correct / total) if total else 0.0

    progress = learning.setdefault("progress", {})
    prev = _pentry(progress, lesson_id)
    first_time = not prev.get("completed")

    # راند ۴۳: گیت زنجیره — اولین تکمیل یک درسِ قفل رد می‌شود (تکرار/مرور آزاد است)
    if first_time and not _prereq_ok_for_lesson(learning, lesson_id, info, track):
        return {
            "success": False,
            "error": "locked",
            "message": "این مرحله هنوز باز نشده! اول درس‌های قبلی را کامل کن، بعد بیا سراغش 🔒",
            "accuracy": round(accuracy * 100, 1),
        }

    # راند ۴۳: تکمیل بدون هیچ پاسخ درست ثبت نمی‌شود — قبلاً درس با دقت ۰٪
    # COMPLETED و درس بعدی باز می‌شد (معنای «تکمیل» را می‌شکست)
    if total and correct == 0:
        return {
            "success": False,
            "error": "no_correct",
            "message": "برای کامل شدن مرحله حداقل یک پاسخ درست لازم است — راهنماهای هر سوال را بخوان و دوباره تلاش کن 💪",
            "accuracy": 0.0,
        }

    # Elo update on the lesson's practice topic (server-graded evidence)
    topic_id = (info.get("skill") or {}).get("topic_id")
    if topic_id:
        _apply_elo_results(
            learning, topic_id,
            [{"correct": bool(r.get("correct")), "difficulty": r.get("difficulty") or "متوسط"} for r in results],
            k=12,
        )

    # out of hearts AND weak performance → lesson failed (Duolingo behavior)
    if int(hearts_left or 0) <= 0 and accuracy < 0.5:
        update_quest_progress(learning, "quiz")  # effort still counts as practice
        return {
            "success": False,
            "error": "hearts",
            "message": "قلب‌هایت تمام شد! دوباره تلاش کن — این بار راهنماهای هر سوال را بخوان 💪",
            "accuracy": round(accuracy * 100, 1),
        }

    stars = 3 if accuracy >= 0.95 else (2 if accuracy >= 0.7 else (1 if accuracy >= 0.4 else 0))
    prev_best = prev.get("bestAccuracy") or 0
    best = max(float(prev_best), accuracy)

    if first_time:
        xp_award = int(lesson.get("xp", 15)) + 10  # first-clear bonus
        if accuracy >= 0.95:
            xp_award += 5  # perfect bonus
    else:
        # مرور درسِ کامل‌شده پاداش کوچک دارد؛ قبلاً هر تکرار XP کامل
        # (۱۵ تا ۲۰) می‌داد و فارم سطح/لیگ ممکن بود.
        xp_award = 5 if accuracy >= 0.7 else 2
    gems_award = 2 if first_time else 0
    if gems_award:
        learning["gems"] = int(learning.get("gems", 0) or 0) + gems_award

    attempts = int(prev.get("attempts", 0) or 0) + 1
    review_days = 1 if accuracy < 0.7 else (3 if accuracy < 0.9 else min(14, 4 * attempts))
    progress_entry = {
        "completed": True,
        "completedAt": _tehran_now().isoformat(),
        "stars": max(stars, int(prev.get("stars", 0) or 0)),
        "bestAccuracy": round(best, 3),
        "attempts": attempts,
        "nextReviewDays": review_days,
    }
    progress[lesson_id] = progress_entry
    # درسِ کتابِ درسی که از مسیرِ فصلی کامل شده، در تب «کتاب درسی» هم کامل دیده شود
    if str(lesson_id).startswith("tb-"):
        if not isinstance(learning.get("textbook"), dict):
            learning["textbook"] = {}
        learning["textbook"][lesson_id] = dict(progress_entry)

    skill_id = lesson_id
    _update_skill_mastery(learning, skill_id, accuracy)

    # daily quests: lesson + perfect
    update_quest_progress(learning, "lesson")
    if accuracy >= 1.0:
        update_quest_progress(learning, "perfect")

    # streak registers the real XP earned
    streak_increased = (learning.get("streak") or {}).get("lastActiveDate") != _today()
    gam = register_activity_xp(learning, xp_award)
    gam["streakIncreased"] = streak_increased

    # next lesson in the same chapter/section (in the track view the student sees)
    next_id = _next_lesson_id(info, lesson_id, track)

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
        "skillMastery": learning["skillMastery"].get(skill_id),
        # راند ۴۰: دلتای پیشرفت برای mirror کلاینت — جلوگیری از clobber با PUT کهنه
        "progressEntry": {"learning": {"progress": {lesson_id: progress_entry}}},
        **gam,
    }


# --------------------------------------------------------------------------
# Chapter tests (checkpoint) — «آزمون فصل» / «آزمون بخش»
# --------------------------------------------------------------------------

def build_unit_test(unit_id: str):
    unit = _content_get_unit(unit_id)
    if not unit:
        return None
    test = unit.get("test") or {}
    raw_questions = list(test.get("questions") or [])
    lessons_by_id = {str(l.get("id")): l for l in (unit.get("lessons") or []) if isinstance(l, dict)}
    questions = []
    for item in raw_questions:
        if isinstance(item, dict) and "ref" in item:
            ref = item.get("ref")
            if isinstance(ref, (list, tuple)) and len(ref) >= 2:
                lid, idx = str(ref[0]), int(ref[1])
                lesson = lessons_by_id.get(lid)
                if not lesson:
                    info = _content_get_lesson(lid)
                    lesson = (info or {}).get("lesson") if isinstance(info, dict) else None
                exs = (lesson or {}).get("exercises") or []
                if 0 <= idx < len(exs) and isinstance(exs[idx], dict):
                    resolved = dict(exs[idx])
                    for k, v in item.items():
                        if k != "ref":
                            resolved[k] = v
                    questions.append(resolved)
        elif isinstance(item, dict):
            questions.append(item)
    if not questions:
        # fallback: draw exercises from the unit's lessons
        pool = []
        for l in unit.get("lessons", []):
            pool.extend(l.get("exercises") or [])
        rng = random.Random(unit_id)
        questions = rng.sample(pool, min(8, len(pool)))
    label = "آزمون بخش" if unit.get("extra") else "آزمون فصل"
    return {
        "unitId": unit["id"],
        "title": f"{label}: {unit['title']}",
        "xpReward": int((test.get("xpReward")) or 40),
        "questions": questions,
    }


def _unit_test_gate(learning: dict, unit: dict, unit_id: str, track: str | None) -> dict | None:
    """قفلِ آزمون یک فصل/بخش — پیام خطا یا None (باز است).

    قبولی آزمونِ فصلِ قفل (و باز شدن فصل بعد) فقط وقتی معنا دارد که درس‌های همان
    فصل و فصل‌های قبلش تمام شده باشند. قبلاً POST مستقیم برای فصل ۵ (با فصل‌های
    ۲ تا ۴ قفل) پاس می‌شد."""
    try:
        grade = str(unit.get("grade") or "")
        tk = track or ("sampad" if unit.get("sampad") else "main")
        track_units, u_idx, view = _locate_in_track(grade, tk, unit_id, None)
        if u_idx is None:
            return None
        view = view or unit
        progress0 = learning.get("progress") or {}
        missing_lesson = next(
            (l.get("title") or l.get("id") for l in view.get("lessons", [])
             if not _pentry(progress0, l.get("id")).get("completed")),
            None,
        )
        start_idx = _start_index_of(learning, track_units)
        missing_prev_unit = None
        for i, u in enumerate(track_units):
            if i >= u_idx:
                break
            if i < start_idx or (u.get("extra") and not view.get("extra")):
                continue
            if not _unit_test_done(learning, u):
                missing_prev_unit = u.get("title") or u.get("id")
                break
        if missing_lesson or missing_prev_unit:
            reason = (
                f"اول درس «{missing_lesson}» را کامل کن."
                if missing_lesson
                else f"اول آزمون فصل «{missing_prev_unit}» را قبول شو."
            )
            what = "بخش" if view.get("extra") else "فصل"
            return {
                "success": False,
                "error": "locked",
                "message": f"آزمون این {what} هنوز باز نشده! {reason} 🔒",
            }
    except Exception:
        return None  # خطای ساختار — گیت‌های دیگر (پایه/سمپاد) برقرارند
    return None


def complete_unit_test(state: dict, unit_id: str, results: list[dict], track: str | None = None) -> dict:
    learning = extract_learning_state(state)
    unit = _content_get_unit(unit_id)
    if not unit:
        return {"success": False, "error": "آزمون این فصل یافت نشد"}

    total = len(results)
    correct = sum(1 for r in results if r.get("correct"))
    accuracy = (correct / total) if total else 0.0
    passed = accuracy >= 0.7

    # راند ۴۳: گیت زنجیره برای آزمون فصل/بخش (در نمای مسیری که دانش‌آموز می‌بیند)
    gate = _unit_test_gate(learning, unit, unit_id, track)
    if gate:
        gate["accuracy"] = round(accuracy * 100, 1)
        return gate

    progress = learning.setdefault("progress", {})
    key = f"unit:{unit_id}"
    prev = _pentry(progress, key)
    first_pass = passed and not (prev.get("passed") or _unit_test_done(learning, unit))

    xp_award = int((unit.get("test") or {}).get("xpReward") or 40)
    gems_award = 5 if first_pass else 0
    if first_pass:
        xp_award += 20
        learning["gems"] = int(learning.get("gems", 0) or 0) + gems_award
    elif not passed:
        xp_award = 5

    progress_entry = {
        "passed": bool(passed) or bool(prev.get("passed")),
        "bestAccuracy": round(max(float(prev.get("bestAccuracy") or 0), accuracy), 3),
        "completedAt": _tehran_now().isoformat(),
    }
    progress[key] = progress_entry

    # Elo: unit test results are strong evidence (distribute all results round-robin)
    topic_ids = unit.get("topicIds") or []
    if topic_ids and results:
        buckets: dict = {t: [] for t in topic_ids}
        for idx, r in enumerate(results):
            buckets[topic_ids[idx % len(topic_ids)]].append(
                {"correct": bool(r.get("correct")), "difficulty": r.get("difficulty") or "متوسط"}
            )
        for t in topic_ids:
            if buckets[t]:
                _apply_elo_results(learning, t, buckets[t], k=16)

    update_quest_progress(learning, "quiz")
    gam = register_activity_xp(learning, xp_award)

    unit_title = unit.get("title") or unit_id
    return {
        "success": True,
        "unitTitle": unit_title,
        "passed": passed,
        "accuracy": round(accuracy * 100, 1),
        "correct": correct,
        "total": total,
        "xpAward": xp_award,
        "gemsAward": gems_award,
        "passThreshold": 0.7,
        "unlockedNextUnit": passed,
        "progressEntry": {"learning": {"progress": {key: progress_entry}}},
        "message": (
            ("آفرین! بخش تکمیلی تمام شد 🎉" if unit.get("extra") else "آفرین! فصل بعدی باز شد 🎉") if passed
            else "برای باز شدن فصل بعدی به ۷۰٪ نیاز داری — درس‌ها را یک بار دیگر مرور کن 💪"
        ),
        **gam,
    }


# --------------------------------------------------------------------------
# Stats helpers used by score_predictor / admin
# --------------------------------------------------------------------------

def curriculum_stats() -> dict:
    """Small integrity report: lessons count per grade (used in health checks)."""
    out = {}
    for g in GRADES:
        entry = get_grade_entry(g)
        out[g] = {
            "units": len(entry["units"]),
            "lessons": sum(len(u["lessons"]) for u in entry["units"]),
        }
    return out


def all_lesson_ids() -> list[str]:
    return [l["id"] for l in iter_all_lessons()]
