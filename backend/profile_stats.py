"""راند ۵۳ — آمار پروفایل کاربر (منبع واحد برای /api/user/profile-stats).

اصلاحات نسبت به نسخهٔ قبلی (داخل app.py):
- استریک: از «روزهای واقعیِ کسب XP» (جدول xp_events) محاسبه می‌شود، نه فقط از
  learning.streak که ممکن است خالی یا کهنه باشد؛ استریکِ کهنه (آخرین فعالیت
  قدیمی‌تر از دیروز) دیگر به‌عنوان استریکِ جاری نشان داده نمی‌شود.
- شمارندهٔ آزمون: از جدول exams (آزمون‌های پایان‌یافته)، نه از quizHistory که
  فقط بخشی از آزمون‌ها را نگه می‌دارد.
- نمودار XP و ساعت فعالیت‌ها: به وقت تهران. قبلاً روزهای UTC با برچسب روزِ
  تهران ترکیب می‌شد و ساعت فعالیت‌ها ۳:۳۰ عقب نشان داده می‌شد.
- رتبه: نسبت به همهٔ کاربرانِ لیدربورد (نه فقط ۵۰ نفر اول).
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from backend.database import get_db

TEHRAN = ZoneInfo("Asia/Tehran")
UTC = timezone.utc

# نام‌های کوتاه روزهای هفته — اندیس ۰ = شنبه
WEEKDAY_SHORT = ["ش", "ی", "د", "س", "چ", "پ", "ج"]
WEEKDAY_LONG = ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه"]
# datetime.weekday(): دوشنبه=۰ … یکشنبه=۶
_PY_WD_TO_FA = [3, 4, 5, 6, 0, 1, 2]

CHART_DAYS = 14


def to_tehran(value) -> datetime | None:
    """رشتهٔ زمانی (ISO، با یا بدون منطقه) → زمانِ تهران.
    مقدار بدون منطقه = UTC (همهٔ نویسنده‌های activityLog با utcnow می‌نویسند)."""
    if not value:
        return None
    try:
        s = str(value).strip().replace("Z", "+00:00")
        dt = datetime.fromisoformat(s)
    except (ValueError, TypeError):
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(TEHRAN)


def streak_from_days(active_days: set[str], today) -> tuple[int, int]:
    """(استریک جاری، طولانی‌ترین استریک) از مجموعهٔ تاریخ‌های فعال (ISO).
    جاری فقط وقتی امروز یا دیروز فعالیت بوده عدد می‌دهد."""
    best = 0
    run = 0
    day = today - timedelta(days=max(len(active_days), 1) + 2)
    for _ in range(max(len(active_days), 1) + 4):
        if day.isoformat() in active_days:
            run += 1
            best = max(best, run)
        else:
            run = 0
        day += timedelta(days=1)
    current = 0
    cursor = today if today.isoformat() in active_days else today - timedelta(days=1)
    while cursor.isoformat() in active_days:
        current += 1
        cursor -= timedelta(days=1)
    return current, best


def _lesson_title(lesson_id: str) -> str:
    try:
        from backend.learning_content import get_lesson as _gl

        info = _gl(str(lesson_id))
        if info and info.get("lesson"):
            return info["lesson"].get("title") or ""
    except Exception:
        pass
    return ""


def humanize_activity_title(title: str) -> str:
    """عنوان‌های قدیمیِ «تکمیل درس g8-u4-l2» را به عنوان واقعی درس تبدیل می‌کند."""
    import re

    t = str(title or "")
    m = re.match(r"^تکمیل درس\s+([A-Za-z0-9\-]+)$", t.strip())
    if not m:
        return t
    name = _lesson_title(m.group(1))
    return f"تکمیل درس «{name}»" if name else t


def build_profile_stats(user_id: int) -> dict | None:
    """آمار کامل پروفایل؛ None اگر کاربر نباشد. هرگز برای دادهٔ ناقص خطا نمی‌دهد."""
    conn = get_db()
    try:
        urow = conn.execute(
            "SELECT id, fullname, username, grade, xp, created_at, is_sampad, role "
            "FROM users WHERE id = %s",
            (user_id,),
        ).fetchone()
        if not urow:
            return None

        xp = int(urow["xp"] or 0)

        # ---- state (activityLog / progress / proofsDone / streak ذخیره‌شده) ----
        parsed: dict = {}
        srow = conn.execute(
            "SELECT state_json AS state FROM user_app_state WHERE user_id = %s", (user_id,)
        ).fetchone()
        if srow and srow["state"]:
            try:
                parsed = json.loads(srow["state"]) if isinstance(srow["state"], str) else (srow["state"] or {})
            except Exception:
                parsed = {}
        if not isinstance(parsed, dict):
            parsed = {}
        alog = parsed.get("activityLog") if isinstance(parsed.get("activityLog"), list) else []
        learning = parsed.get("learning") if isinstance(parsed.get("learning"), dict) else {}
        progress = learning.get("progress") if isinstance(learning.get("progress"), dict) else {}
        proofs_done = learning.get("proofsDone") if isinstance(learning.get("proofsDone"), dict) else {}

        counts = {"quiz": 0, "learn": 0, "solver": 0, "proof": 0, "game": 0, "prediction": 0}
        for it in alog:
            t = (it or {}).get("type")
            if t in counts:
                counts[t] += 1
        counts["learn"] = max(counts["learn"], sum(1 for v in progress.values() if isinstance(v, dict) and v.get("completed")))
        counts["proof"] = max(counts["proof"], len(proofs_done))

        # آزمون‌های پایان‌یافته — منبع رسمی. آزمونِ «رهاشده» (خروج وسط آزمون یا
        # آزمونِ بازِ قدیمی که با شروع آزمون جدید بسته شده) آزمونِ داده‌شده نیست.
        try:
            exams_done = int(conn.execute(
                "SELECT COUNT(*) AS c FROM exams WHERE user_id = %s AND finished_at IS NOT NULL"
                " AND COALESCE(result_json, '') NOT LIKE '%%\"abandoned\": true%%'",
                (user_id,),
            ).fetchone()["c"])
        except Exception:
            exams_done = 0
        counts["quiz"] = max(counts["quiz"], exams_done)

        chat_count = 0
        try:
            chat_count = int(conn.execute(
                """SELECT COUNT(*) AS c FROM chat_messages
                   WHERE role = 'user' AND conversation_id IN (
                       SELECT id FROM chat_conversations WHERE user_id = %s)""",
                (user_id,),
            ).fetchone()["c"])
        except Exception:
            chat_count = 0
        challenges_approved = 0
        try:
            challenges_approved = int(conn.execute(
                "SELECT COUNT(*) AS c FROM challenge_submissions WHERE user_id = %s AND status = 'approved'",
                (user_id,),
            ).fetchone()["c"])
        except Exception:
            challenges_approved = 0

        # ---- رویدادهای XP (زمان UTC) → روزهای تهران ----
        events: list[tuple[datetime, int]] = []
        try:
            rows = conn.execute(
                "SELECT created_at, amount FROM xp_events WHERE user_id = %s ORDER BY id",
                (user_id,),
            ).fetchall()
            for r in rows:
                dt = to_tehran(r["created_at"])
                if dt is not None:
                    events.append((dt, int(r["amount"] or 0)))
        except Exception:
            events = []

        now_tehran = datetime.now(TEHRAN)
        today = now_tehran.date()
        by_day: dict[str, int] = {}
        for dt, amt in events:
            if amt > 0:
                by_day[dt.date().isoformat()] = by_day.get(dt.date().isoformat(), 0) + amt

        xp14 = []
        for i in range(CHART_DAYS - 1, -1, -1):
            day = today - timedelta(days=i)
            key = day.isoformat()
            wd = _PY_WD_TO_FA[day.weekday()]
            xp14.append({
                "day": key,
                "amount": by_day.get(key, 0),
                "wd": WEEKDAY_SHORT[wd],
                "wdLong": WEEKDAY_LONG[wd],
                "label": "امروز" if i == 0 else ("دیروز" if i == 1 else WEEKDAY_LONG[wd]),
            })

        current_days, best_days = streak_from_days(set(by_day), today)

        # استریک: ترکیب روزهای فعالِ ثبت‌شده و مقدار ذخیره‌شده (+ ترمیم state)
        streak, streak_best, _day_xp = sync_streak_from_events(user_id, by_day=by_day, today=today)

        recent = []
        for it in alog[:8]:
            if not isinstance(it, dict):
                continue
            dt = to_tehran(it.get("at"))
            recent.append({
                "type": it.get("type") or "other",
                "title": humanize_activity_title(it.get("title") or ""),
                "at": dt.isoformat() if dt else "",
                "day": dt.date().isoformat() if dt else "",
            })
    finally:
        conn.close()

    # ---- سطح (جدول رسمی learning_path.level_for_xp) ----
    level, level_title, level_progress, level_next_need = 1, "", 0, 0
    try:
        from backend.learning_path import level_for_xp

        lvl = level_for_xp(xp) or {}
        level = int(lvl.get("level") or 1)
        level_progress = int(lvl.get("progressPct") or 0)
        level_title = lvl.get("title") or ""
        level_next_need = max(0, int(lvl.get("xpToNext") or 0))
    except Exception:
        pass

    # ---- رتبه در لیدربورد ----
    rank, total_users = None, 0
    try:
        from backend.challenges import get_leaderboard

        lb = get_leaderboard(5000, user_id)
        total_users = int(lb.get("total_players") or len(lb.get("leaderboard") or lb.get("entries") or []))
        my = lb.get("my_rank")
        if my and my.get("rank"):
            rank = int(my["rank"])
    except Exception:
        rank = None

    created = urow["created_at"]
    member_since = None
    if created:
        # users.created_at با ساعت محلی سرور (تهران) و بدون منطقه ذخیره می‌شود
        if isinstance(created, datetime):
            member_since = created.date().isoformat()
        else:
            member_since = str(created)[:10]

    return {
        "xp": xp,
        "level": level,
        "level_title": level_title,
        "level_progress": level_progress,
        "level_next_need": level_next_need,
        "streak": streak,
        "streak_best": streak_best,
        "streak_active_today": today.isoformat() in by_day,
        "rank": rank,
        "total_in_leaderboard": total_users,
        "counters": counts,
        "chat_messages": chat_count,
        "challenges_approved": challenges_approved,
        "xp14": xp14,
        "recent": recent,
        "member_since": member_since,
        "role": urow["role"] or "user",
        "grade": urow["grade"],
    }


# ═══ راند ۵۳ — هم‌ترازسازی استریک ذخیره‌شده با روزهای فعالِ ثبت‌شده ═══
# learning.streak فقط سرور می‌نویسد (register_activity_xp)، اما PUT کلاینت با
# وضعیت کهنه می‌توانست آن را خالی کند؛ نتیجه: خانه «۰ روز» و پروفایل «۲ روز».
# این تابع مقدار ذخیره‌شده را از xp_events ترمیم می‌کند و یک مقدار نمایشی یکسان
# (استریک جاری، رکورد) به همهٔ پنل‌ها می‌دهد. با کش کوتاه تا در هر صفحه یک بار اجرا شود.

_HEAL_TTL_SEC = 60.0
_heal_seen: dict[int, float] = {}
_heal_lock = __import__("threading").Lock()


def _to_int(value) -> int:
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        return 0


def _xp_by_day(conn, user_id: int) -> dict[str, int]:
    by_day: dict[str, int] = {}
    try:
        rows = conn.execute(
            "SELECT created_at, amount FROM xp_events WHERE user_id = %s ORDER BY id",
            (int(user_id),),
        ).fetchall()
    except Exception:
        return by_day
    for r in rows:
        dt = to_tehran(r["created_at"])
        amt = _to_int(r["amount"])
        if dt is not None and amt > 0:
            by_day[dt.date().isoformat()] = by_day.get(dt.date().isoformat(), 0) + amt
    return by_day


def sync_streak_from_events(user_id: int, by_day: dict | None = None, today=None) -> tuple[int, int, int]:
    """(استریک جاری برای نمایش، رکورد استریک، XP امروز) و در صورت نیاز ترمیم state.

    day_xp_today: مقدار ذخیره‌شدهٔ XP امروز (max با مجموع رویدادهای امروز)."""
    import time

    uid = _to_int(user_id)
    if uid <= 0:
        return 0, 0, 0
    today = today or datetime.now(TEHRAN).date()
    if by_day is None:
        now_monotonic = time.monotonic()
        with _heal_lock:
            cached = _heal_seen.get(uid)
            if cached and now_monotonic - cached[0] < _HEAL_TTL_SEC and cached[3] == today.isoformat():
                return cached[1], cached[2], cached[4]
        conn = get_db()
        try:
            by_day = _xp_by_day(conn, uid)
        finally:
            conn.close()

    current_days, best_days = streak_from_days(set(by_day or {}), today)
    today_s, yesterday_s = today.isoformat(), (today - timedelta(days=1)).isoformat()
    active_today = today_s in (by_day or {})
    day_xp_today = int((by_day or {}).get(today_s, 0))

    try:
        from backend.gamification import _load_state, _save_state

        state = _load_state(uid)
        learning = state.get("learning") if isinstance(state.get("learning"), dict) else None
        if learning is None:
            learning = {}
            state["learning"] = learning
        stored = learning.get("streak") if isinstance(learning.get("streak"), dict) else {}
        stored_count = _to_int(stored.get("count"))
        stored_best = _to_int(stored.get("best"))
        last = str(stored.get("lastActiveDate") or "")
        fresh = last in (today_s, yesterday_s)

        # استریکِ کهنه (آخرین فعالیت قبل از دیروز) جاری نیست؛ فریز در نخستین
        # فعالیت بعدی طبق منطق register_activity_xp اعمال می‌شود، این‌جا فقط نمایش.
        base = stored_count if fresh else 0
        # امروز XP گرفته ولی lastActiveDate هنوز دیروز است → امروز روزِ جدید است
        bump = 1 if (active_today and last == yesterday_s) else 0
        count = max(current_days, base + bump)
        best = max(best_days, stored_best, count)

        need_write = (
            count > stored_count
            or best > stored_best
            or (active_today and last != today_s)
            or (not last and by_day)
        )
        if need_write:
            new_streak = dict(stored)
            new_streak["count"] = count
            new_streak["best"] = best
            if active_today:
                new_streak["lastActiveDate"] = today_s
            elif not last and by_day:
                new_streak["lastActiveDate"] = max(by_day).isoformat()
            learning["streak"] = new_streak
            try:
                _save_state(uid, state)
            except Exception:
                pass
        # XP امروز: اگر رویدادهای امروز بیش از مقدار ذخیره‌شده است، سطل روز را ترمیم کن
        daily = learning.get("dailyXp") if isinstance(learning.get("dailyXp"), dict) else {}
        stored_today = _to_int(daily.get("xp")) if daily.get("date") == today_s else 0
        if day_xp_today > stored_today:
            new_daily = dict(daily) if daily.get("date") == today_s else {"date": today_s, "goalBonusAt": None}
            new_daily["date"] = today_s
            new_daily["xp"] = day_xp_today
            learning["dailyXp"] = new_daily
            try:
                _save_state(uid, state)
            except Exception:
                pass
        day_xp_today = max(day_xp_today, stored_today)
    except Exception:
        pass
    with _heal_lock:
        _heal_seen[uid] = (time.monotonic(), count, best, today_s, day_xp_today)
    return count, best, day_xp_today
