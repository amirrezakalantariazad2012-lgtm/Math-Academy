"""
لیگ هفتگی (Weekly League) — سبک دوانگو
========================================
کاربران بر اساس XP واقعی هفته (۷ روز گذشته) در لیگ هفتگی رتبه‌بندی می‌شوند.
- honest: فقط XP واقعاً کسب‌شده شمرده می‌شود؛ هیچ عددی شبیه‌سازی نمی‌شود.
- additive: جدول xp_events از زمان نصب ثبت می‌شود؛ امتیاز چالش‌های تأییدشده‌ی
  هفته‌ی اخیر هم (که خودشان ثبت تاریخی معتبر دارند) به جمع اضافه می‌شود.
- لایه‌های لیگ (راند ۲۲ — ۱۲ لایه):
  برنز ← نقره ← طلا ← پلاتین ← الماس ← یاقوت کبود ← زمرد ← کهربا
  ← استاد ← استاد اعظم ← افسانه ← اسطوره
- منطقه‌ی صعود: ۵ نفر اول؛ منطقه‌ی سقوط: ۵ نفر آخرِ لیگِ همان لایه.
"""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from backend.database import get_db, get_serial_primary_key

logger = logging.getLogger("league")

TIERS = [
    {"id": "bronze",     "label": "برنز",       "emoji": "🥉", "min": 0,    "color": "#cd7f32"},
    {"id": "silver",     "label": "نقره",       "emoji": "🥈", "min": 100,  "color": "#9aa7b1"},
    {"id": "gold",       "label": "طلا",        "emoji": "🥇", "min": 250,  "color": "#ffc800"},
    {"id": "platinum",   "label": "پلاتین",     "emoji": "💎", "min": 450,  "color": "#7dd3fc"},
    {"id": "diamond",    "label": "الماس",      "emoji": "💠", "min": 700,  "color": "#1cb0f6"},
    {"id": "sapphire",   "label": "یاقوت کبود", "emoji": "🧿", "min": 1000, "color": "#2563eb"},
    {"id": "emerald",    "label": "زمرد",       "emoji": "💚", "min": 1300, "color": "#10b981"},
    {"id": "amber",      "label": "کهربا",      "emoji": "🧡", "min": 1650, "color": "#f59e0b"},
    {"id": "master",     "label": "استاد",      "emoji": "🧙", "min": 2000, "color": "#ce82ff"},
    {"id": "grandmaster","label": "استاد اعظم", "emoji": "🔮", "min": 2400, "color": "#a855f7"},
    {"id": "legend",     "label": "افسانه",     "emoji": "🐉", "min": 2900, "color": "#ff9600"},
    {"id": "mythic",     "label": "اسطوره",     "emoji": "👑", "min": 3500, "color": "#ff4d6d"},
]

PROMO_SLOTS = 5   # منطقه‌ی صعود
DEMO_SLOTS = 5    # منطقه‌ی سقوط
_WEEK_DAYS = 7

_SCHEMA_READY = False


def ensure_league_schema() -> None:
    """جدول رویدادهای XP — فقط افزودنی و امن روی SQLite/Postgres."""
    global _SCHEMA_READY
    if _SCHEMA_READY:
        return
    try:
        conn = get_db()
        serial_pk = get_serial_primary_key(conn)
        conn.execute(
            f"""
            CREATE TABLE IF NOT EXISTS xp_events(
                id {serial_pk},
                user_id INTEGER NOT NULL,
                amount INTEGER NOT NULL,
                source TEXT DEFAULT 'app',
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS ix_xp_events_user ON xp_events(user_id, created_at)")
        conn.commit()
        conn.close()
        _SCHEMA_READY = True
    except Exception:
        logger.exception("ensure_league_schema failed")
        try:
            conn.close()
        except Exception:
            pass


def log_xp_event(user_id: int, amount: int, source: str = "app") -> None:
    """ثبت هر رویداد XP — از award_xp صدا زده می‌شود. بی‌صدا در خطا."""
    try:
        amount = int(amount or 0)
        if not user_id or amount <= 0:
            return
        ensure_league_schema()
        conn = get_db()
        conn.execute(
            "INSERT INTO xp_events(user_id, amount, source, created_at) VALUES (%s, %s, %s, %s)",
            (int(user_id), amount, str(source or "app"), datetime.now(timezone.utc).replace(microsecond=0).isoformat()),
        )
        conn.commit()
        conn.close()
    except Exception:
        try:
            conn.close()
        except Exception:
            pass


def _cutoff_iso(days: int) -> str:
    return (datetime.now(timezone.utc) - timedelta(days=days)).replace(microsecond=0).isoformat()


def _tier_for(weekly_xp: int) -> dict:
    tier = TIERS[0]
    for t in TIERS:
        if weekly_xp >= t["min"]:
            tier = t
    return tier


def _next_tier(tier: dict) -> dict | None:
    try:
        idx = TIERS.index(tier)
        return TIERS[idx + 1] if idx + 1 < len(TIERS) else None
    except ValueError:
        return None


def _seconds_to_sunday() -> int:
    """شمارش معکوس تا پایان هفته (یکشنبه ۲۳:۵۹ UTC)."""
    now = datetime.now(timezone.utc)
    days_ahead = (6 - now.weekday()) % 7  # Monday=0 ... Sunday=6
    end = (now + timedelta(days=days_ahead)).replace(hour=23, minute=59, second=59, microsecond=0)
    return max(0, int((end - now).total_seconds()))


def get_weekly_league(user_id: int | None = None) -> dict:
    """رتبه‌بندی هفتگی بر پایه‌ی XP واقعی ثبت‌شده."""
    ensure_league_schema()
    conn = get_db()
    cutoff = _cutoff_iso(_WEEK_DAYS)

    # XP رویدادهای ثبت‌شده‌ی هفته
    weekly: dict[int, int] = {}
    try:
        rows = conn.execute(
            "SELECT user_id, SUM(amount) AS s FROM xp_events WHERE created_at >= %s GROUP BY user_id",
            (cutoff,),
        ).fetchall()
        for r in rows:
            weekly[int(r["user_id"])] = int(r["s"] or 0)
    except Exception:
        logger.exception("xp_events query failed")

    # امتیاز چالش‌های تأییدشده‌ی هفته‌ی اخیر (ثبت تاریخی معتبر)
    try:
        rows = conn.execute(
            """
            SELECT s.user_id, SUM(s.points_awarded) AS p
            FROM challenge_submissions s
            WHERE s.status = 'approved'
              AND COALESCE(s.reviewed_at, s.created_at) >= %s
            GROUP BY s.user_id
            """,
            (cutoff,),
        ).fetchall()
        for r in rows:
            uid = int(r["user_id"])
            weekly[uid] = weekly.get(uid, 0) + int(r["p"] or 0)
    except Exception:
        logger.exception("challenge weekly query failed")

    # اطلاعات کاربران فعال این هفته
    entries: list[dict] = []
    if weekly:
        placeholders = ",".join(str(uid) for uid in weekly.keys())
        try:
            users = conn.execute(
                f"SELECT id, fullname, username, grade FROM users WHERE id IN ({placeholders})"
            ).fetchall()
        except Exception:
            logger.exception("users query failed")
            users = []
        admin = ""
        try:
            from backend.database import get_admin_username
            admin = (get_admin_username() or "").lower()
        except Exception:
            pass
        for u in users:
            if admin and str(u["username"] or "").lower() == admin:
                continue
            entries.append({
                "user_id": int(u["id"]),
                "fullname": u["fullname"] or u["username"],
                # 1.8: no raw @username in student-facing league data
                "grade": u["grade"] or "—",
                "weekly_xp": weekly.get(int(u["id"]), 0),
            })
    conn.close()

    entries.sort(key=lambda e: (-e["weekly_xp"], e["fullname"]))
    for i, e in enumerate(entries, 1):
        e["rank"] = i

    me = None
    my_rank = None
    if user_id:
        for e in entries:
            if int(e["user_id"]) == int(user_id):
                me = e
                my_rank = e["rank"]
                break

    my_xp = me["weekly_xp"] if me else 0
    tier = _tier_for(my_xp)
    nxt = _next_tier(tier)

    # منطقه‌ها فقط وقتی حداقل ۷ نفر هستند معنا دارند
    zone = None
    if me and len(entries) >= 7:
        if my_rank <= PROMO_SLOTS:
            zone = "promo"
        elif my_rank > len(entries) - DEMO_SLOTS:
            zone = "demo"

    return {
        "success": True,
        "tier": tier,
        "nextTier": nxt,
        "nextTierXp": (nxt["min"] - my_xp) if nxt else 0,
        # راند ۲۲: پله‌های کامل لیگ برای نوار پیشرفت
        "ladder": [{"id": t["id"], "label": t["label"], "emoji": t["emoji"], "min": t["min"], "color": t["color"]} for t in TIERS],
        "entries": entries[:100],
        "total": len(entries),
        "me": me,
        "my_rank": my_rank,
        "zone": zone,
        "promoSlots": PROMO_SLOTS if len(entries) >= 7 else 0,
        "demoSlots": DEMO_SLOTS if len(entries) >= 7 else 0,
        "secondsToWeekEnd": _seconds_to_sunday(),
    }
