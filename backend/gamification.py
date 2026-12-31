"""
Gamification core — XP, levels, streaks, gems, daily goal.

XP lives in users.xp (authoritative). Streaks / gems / daily goal / level
progress live inside the user_app_state blob under "learning" (see
learning_path.py) so every device stays in sync through the existing
state sync pipeline.
"""
from __future__ import annotations

import json

from backend.database import get_db
from backend.learning_path import level_for_xp, register_activity_xp, _today


def _sync_score_profile(user_id: int) -> None:
    return None


def add_xp(user_id, score):
    """Legacy helper — score × 10 XP."""
    return award_xp(user_id, score * 10)


def _load_state(user_id: int) -> dict:
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT state_json FROM user_app_state WHERE user_id=%s", (user_id,)
        ).fetchone()
    finally:
        conn.close()   # راند ۵۳: بستن در finally (قانون نشتی pool)
    try:
        state = json.loads(row["state_json"] or "{}") if row else {}
    except Exception:
        state = {}
    # راند ۴۲/۴۳: تعمیر شکل داده هنگام خواندن (state خرابِ قدیمی → امن) —
    # سطح blob تا learning غیر-dict هم تعمیر شود (رجression راند ۴۲)
    try:
        from backend.user_state import sanitize_state_blob
        if isinstance(state, dict):
            sanitize_state_blob(state)
    except Exception:
        pass
    return state


def _save_state(user_id: int, state: dict) -> None:
    from backend.user_state import sanitize_state_blob, state_lock
    if not isinstance(state, dict):
        state = {}
    try:
        sanitize_state_blob(state)
    except Exception:
        pass
    payload = json.dumps(state, ensure_ascii=False)
    conn = get_db()
    try:
        # راند ۴۳: شمارندهٔ version داخل قفل کاربر (ضد نسخهٔ تکراری)
        with state_lock(user_id):
            row = conn.execute(
                "SELECT user_id FROM user_app_state WHERE user_id=%s", (user_id,)
            ).fetchone()
            if row:
                conn.execute(
                    "UPDATE user_app_state SET state_json=%s, updated_at=CURRENT_TIMESTAMP, "
                    "version=COALESCE(version,1)+1 WHERE user_id=%s",
                    (payload, user_id),
                )
            else:
                conn.execute(
                    "INSERT INTO user_app_state(user_id, state_json) VALUES (%s, %s)",
                    (user_id, payload),
                )
            conn.commit()
    finally:
        conn.close()


def award_xp(user_id, amount, update_streak: bool = True):
    """Award XP; optionally register the activity for streak / daily-goal."""
    amount = max(0, int(amount or 0))
    uid = int(user_id) if user_id else 0
    if not uid or amount <= 0:
        conn = get_db()
        try:
            row = conn.execute("SELECT xp FROM users WHERE id=%s", (uid,)).fetchone()
        finally:
            conn.close()
        return int(row["xp"] or 0) if row else 0

    conn = get_db()
    try:
        conn.execute(
            "UPDATE users SET xp = COALESCE(xp, 0) + %s WHERE id = %s",
            (amount, uid),
        )
        conn.commit()
        row = conn.execute("SELECT xp FROM users WHERE id=%s", (uid,)).fetchone()
    finally:
        conn.close()
    new_xp = int(row["xp"] or 0) if row else 0
    _sync_score_profile(uid)

    # سری ۲: ثبت رویداد XP برای لیگ هفتگی (افزودنی — بی‌صدا در خطا)
    try:
        from backend.league import log_xp_event
        log_xp_event(uid, amount, "app")
    except Exception:
        pass

    if update_streak:
        try:
            from backend.user_state import state_lock
            with state_lock(uid):
                state = _load_state(uid)
                register_activity_xp(state, amount)
                _save_state(uid, state)
        except Exception:
            pass
    return new_xp


def get_level_info(user_id) -> dict:
    uid = int(user_id) if user_id else 0
    conn = get_db()
    try:
        row = conn.execute("SELECT xp FROM users WHERE id=%s", (uid,)).fetchone()
    finally:
        conn.close()
    xp = int(row["xp"] or 0) if row else 0
    return level_for_xp(xp)


def get_gamification_summary(user_id) -> dict:
    """Level + streak + gems + daily goal for the sidebar / profile UI."""
    uid = int(user_id) if user_id else 0
    if not uid:
        return {"success": False}
    level = get_level_info(uid)
    state = _load_state(uid)
    learning = state.get("learning") or {}
    streak = learning.get("streak") or {}
    daily = learning.get("dailyXp") or {}
    today = _today()
    daily_xp = int(daily.get("xp", 0)) if daily.get("date") == today else 0
    # راند ۵۳: استریکِ نمایشی از همان منبع پروفایل (روزهای فعال ثبت‌شده + ترمیم state)
    # تا خانه، مسیر یادگیری و پروفایل یک عدد نشان دهند؛ استریک کهنه جاری نیست.
    display_count = int(streak.get("count", 0))
    try:
        from backend.profile_stats import sync_streak_from_events

        display_count, best_synced, day_xp_synced = sync_streak_from_events(uid)
        daily_xp = max(int(daily_xp or 0), int(day_xp_synced or 0))
        streak = dict(streak, best=max(int(streak.get("best", 0)), int(best_synced)))
    except Exception:
        from datetime import date as _date, timedelta as _timedelta

        last_s = str(streak.get("lastActiveDate") or "")
        try:
            yesterday = (_date.fromisoformat(today) - _timedelta(days=1)).isoformat()
        except (ValueError, TypeError):
            yesterday = ""
        if last_s not in (today, yesterday):
            display_count = 0
    return {
        "success": True,
        "level": level,
        "xp": level["xp"],
        "gems": int(learning.get("gems", 0)),
        "streak": {
            "count": display_count,
            "best": int(streak.get("best", 0)),
            "freezes": int(streak.get("freezes", 0)),
            "lastActiveDate": streak.get("lastActiveDate"),
        },
        "dailyGoal": int(learning.get("dailyGoal") or 30),
        "dailyXp": daily_xp,
    }
