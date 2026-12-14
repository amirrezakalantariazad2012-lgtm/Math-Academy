"""Notification centre (Duolingo-style) + PWA static routes.

Endpoints (session user only — the id comes from the auth guard, never from the client):
    GET  /api/notifications        -> {success, items: [{id, type, title, body, time, level, link, unread}]}
    GET  /api/notifications/count  -> {success, count}
    POST /api/notifications/read   -> {success}   (marks everything as read)

PWA (the dashboard SW must have scope "/", which needs the Service-Worker-Allowed header,
so these two files are served from here instead of the plain /assets static route):
    GET  /sw.js                   -> frontend/assets/sw.js
    GET  /manifest.webmanifest    -> frontend/assets/manifest.webmanifest

Every database problem degrades to an empty list — this module never returns a 500.
"""
from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
from datetime import date, datetime, timedelta, timezone

from flask import Blueprint, jsonify, request, send_file

from backend.auth_session import current_user_id
from backend.database import get_db, get_table_columns, get_upsert_query

logger = logging.getLogger("app.notifications")

notifications_bp = Blueprint("notifications", __name__)

_ASSETS_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "frontend", "assets")

XP_GOAL_DEFAULT = 60          # daily XP goal when the user state has no `dailyGoal`
NEW_TASK_DAYS = 14
DUE_SOON_DAYS = 3
REVIEW_RESULT_DAYS = 30
_CACHE_TTL_SEC = 15
_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}")

_cache_lock = threading.Lock()
_cache: dict[int, tuple[float, list]] = {}


# ─── time helpers ───────────────────────────────────────────────────────

def _tehran_tz():
    try:
        from zoneinfo import ZoneInfo
        return ZoneInfo("Asia/Tehran")
    except Exception:  # noqa: BLE001
        return timezone(timedelta(hours=3, minutes=30))


def _parse_ts(value) -> datetime | None:
    """Tolerant parser for TEXT / TIMESTAMP / epoch values -> aware UTC datetime."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)
    if isinstance(value, date):
        return datetime(value.year, value.month, value.day, tzinfo=timezone.utc)
    if isinstance(value, (int, float)):
        try:
            num = float(value)
            if num > 1e11:  # epoch milliseconds
                num /= 1000.0
            return datetime.fromtimestamp(num, tz=timezone.utc)
        except (ValueError, OverflowError, OSError):
            return None
    text = str(value).strip()
    if not text:
        return None
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    for candidate in (text, text.replace(" ", "T", 1)):
        try:
            parsed = datetime.fromisoformat(candidate)
        except ValueError:
            continue
        return parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed.astimezone(timezone.utc)
    for fmt in ("%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%d %H:%M:%S", "%Y/%m/%d %H:%M:%S", "%Y-%m-%d"):
        try:
            return datetime.strptime(text, fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    try:
        return _parse_ts(float(text))
    except ValueError:
        return None


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).isoformat(timespec="seconds")


def _int(value, default: int = 0) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _fa(text) -> str:
    """Latin digits -> Persian digits."""
    return str(text).translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹"))


def _item(item_id, kind, title, body, when, level, page, *, unread_time=None, silent=False, pinned=False):
    return {
        "id": item_id,
        "type": kind,
        "title": title,
        "body": body,
        "time": _iso(when),
        "level": level,
        "link": {"page": page},
        "_unread_time": when if unread_time is None else unread_time,
        "_silent": bool(silent),
        "_pinned": bool(pinned),
    }


def _has_columns(conn, table: str, required: tuple[str, ...]) -> bool:
    try:
        cols = get_table_columns(conn, table)
    except Exception:  # noqa: BLE001
        return False
    return bool(cols) and all(name in cols for name in required)


# ─── sources (each one is optional and independent) ─────────────────────

def _src_task_reviews(conn, ctx: dict) -> None:  # (b)
    if ctx["role"] in ("teacher", "admin"):
        return
    if not _has_columns(conn, "teacher_task_submissions", ("task_id", "user_id", "submitted_at")):
        return
    cols = get_table_columns(conn, "teacher_task_submissions")
    extra = [c for c in ("is_correct", "xp_awarded", "feedback", "status", "reviewed_at") if c in cols]
    sql = (
        "SELECT s.id, s.task_id, s.submitted_at"
        + "".join(f", s.{c}" for c in extra)
        + " FROM teacher_task_submissions s WHERE s.user_id = %s"
        " ORDER BY s.submitted_at DESC, s.id DESC LIMIT 20"
    )
    rows = conn.execute(sql, (ctx["uid"],)).fetchall()
    titles: dict[int, str] = {}
    if _has_columns(conn, "teacher_tasks", ("id", "title")):
        ids = sorted({_int(r.get("task_id")) for r in rows if r.get("task_id") is not None})
        for task_id in ids:
            try:
                t = conn.execute("SELECT title FROM teacher_tasks WHERE id = %s", (task_id,)).fetchone()
                if t:
                    titles[task_id] = str(t.get("title") or "تکلیف")
            except Exception:  # noqa: BLE001
                titles[task_id] = "تکلیف"
    cutoff = ctx["now"] - timedelta(days=REVIEW_RESULT_DAYS)
    for row in rows:
        ctx["submitted_ids"].add(_int(row.get("task_id")))
        status = str(row.get("status") or "").strip().lower()
        if status in ("pending", "waiting", "submitted", "new", "draft"):
            continue  # not reviewed yet
        when = _parse_ts(row.get("reviewed_at")) or _parse_ts(row.get("submitted_at"))
        if not when or when < cutoff:
            continue
        title = titles.get(_int(row.get("task_id")), "تکلیف")
        correct = _int(row.get("is_correct"), 0) == 1
        xp = _int(row.get("xp_awarded"), 0)
        feedback = str(row.get("feedback") or "").strip()
        parts = []
        if correct:
            parts.append("آفرین! پاسخ تو درست بود")
        else:
            parts.append("تکلیف بررسی شد")
        if xp > 0:
            parts.append(f"({_fa(xp)} XP)")
        if feedback:
            parts.append(f"بازخورد معلم: {feedback[:160]}")
        ctx["items"].append(_item(
            f"review-{_int(row.get('id'))}", "review", "نتیجهٔ بررسی تکلیف",
            f"«{title}»: {' — '.join(parts)}", when,
            "success" if correct else "info", "tasks",
        ))


def _src_new_tasks(conn, ctx: dict) -> None:  # (a)
    if ctx["role"] in ("teacher", "admin"):
        return
    if not _has_columns(conn, "teacher_tasks", ("id", "title", "grade", "active", "created_at")):
        return
    rows = conn.execute(
        "SELECT id, title, description, due_date, xp_reward, created_at FROM teacher_tasks"
        " WHERE active = 1 AND grade IN (%s, %s) ORDER BY created_at DESC, id DESC LIMIT 60",
        (ctx["grade"], "all"),
    ).fetchall()
    cutoff = ctx["now"] - timedelta(days=NEW_TASK_DAYS)
    for row in rows:
        task_id = _int(row.get("id"))
        when = _parse_ts(row.get("created_at"))
        if task_id in ctx["submitted_ids"] or not when or when < cutoff:
            continue
        ctx["new_task_ids"].add(task_id)
        xp = _int(row.get("xp_reward"), 0)
        body = str(row.get("title") or "تکلیف جدید")
        if xp > 0:
            body += f" — پاداش {_fa(xp)} XP"
        ctx["items"].append(_item(
            f"task-{task_id}", "task", "تکلیف جدید", body, when, "info", "tasks",
        ))


def _src_due_soon(conn, ctx: dict) -> None:  # (g)
    if ctx["role"] in ("teacher", "admin"):
        return
    if not _has_columns(conn, "teacher_tasks", ("id", "title", "grade", "active", "due_date")):
        return
    rows = conn.execute(
        "SELECT id, title, due_date FROM teacher_tasks"
        " WHERE active = 1 AND grade IN (%s, %s) AND due_date <> '' ORDER BY due_date ASC LIMIT 40",
        (ctx["grade"], "all"),
    ).fetchall()
    today = ctx["today"].date()
    for row in rows:
        task_id = _int(row.get("id"))
        raw = str(row.get("due_date") or "").strip()
        if task_id in ctx["submitted_ids"] or task_id in ctx["new_task_ids"] or not _ISO_DATE_RE.match(raw):
            continue
        try:
            due = date.fromisoformat(raw[:10])
        except ValueError:
            continue
        days = (due - today).days
        if days < 0 or days > DUE_SOON_DAYS:
            continue
        when_txt = "امروز" if days == 0 else ("فردا" if days == 1 else f"{_fa(days)} روز دیگر")
        ctx["items"].append(_item(
            f"due-{task_id}", "due", "مهلت تکلیف نزدیک است",
            f"«{row.get('title')}» تا {when_txt} مهلت دارد", ctx["today"],
            "warning" if days <= 1 else "info", "tasks",
        ))


def _src_challenge_results(conn, ctx: dict) -> None:  # (c)
    if not _has_columns(conn, "challenge_submissions", ("challenge_id", "user_id", "status", "created_at")):
        return
    cols = get_table_columns(conn, "challenge_submissions")
    extra = [c for c in ("reviewed_at", "points_awarded", "xp_awarded") if c in cols]
    sql = (
        "SELECT s.id, s.challenge_id, s.status, s.created_at" + "".join(f", s.{c}" for c in extra)
        + " FROM challenge_submissions s WHERE s.user_id = %s AND s.status IN (%s, %s)"
        " ORDER BY s.id DESC LIMIT 15"
    )
    rows = conn.execute(sql, (ctx["uid"], "approved", "rejected")).fetchall()
    titles: dict[int, str] = {}
    if _has_columns(conn, "challenges", ("id", "title")):
        for cid in sorted({_int(r.get("challenge_id")) for r in rows}):
            try:
                c = conn.execute("SELECT title FROM challenges WHERE id = %s", (cid,)).fetchone()
                if c:
                    titles[cid] = str(c.get("title") or "چالش")
            except Exception:  # noqa: BLE001
                pass
    cutoff = ctx["now"] - timedelta(days=REVIEW_RESULT_DAYS)
    for row in rows:
        when = _parse_ts(row.get("reviewed_at")) or _parse_ts(row.get("created_at"))
        if not when or when < cutoff:
            continue
        approved = str(row.get("status") or "").lower() == "approved"
        title = titles.get(_int(row.get("challenge_id")), "چالش")
        points = _int(row.get("points_awarded"), 0)
        if approved:
            body = f"«{title}» پذیرفته شد"
            if points > 0:
                body += f" — {_fa(points)} امتیاز"
            level = "success"
        else:
            body = f"«{title}» پذیرفته نشد؛ دوباره تلاش کن"
            level = "warning"
        ctx["items"].append(_item(
            f"challenge-{_int(row.get('id'))}", "challenge", "نتیجهٔ چالش", body, when, level, "challenges",
        ))


def _src_announcements(conn, ctx: dict) -> None:  # (d)
    if not _has_columns(conn, "announcements", ("title", "body", "active")):
        return
    rows = conn.execute(
        "SELECT id, title, body, level, pinned, created_at FROM announcements"
        " WHERE active = 1 ORDER BY pinned DESC, id DESC LIMIT 10"
    ).fetchall()
    for row in rows:
        when = _parse_ts(row.get("created_at")) or ctx["now"]
        level_map = {"warn": "warning", "warning": "warning", "success": "success", "error": "warning"}
        ctx["items"].append(_item(
            f"ann-{_int(row.get('id'))}", "announcement",
            str(row.get("title") or "اطلاعیه"), str(row.get("body") or "")[:240], when,
            level_map.get(str(row.get("level") or "").lower(), "info"), "home",
            pinned=_int(row.get("pinned"), 0) == 1,
        ))


def _src_daily_goal(conn, ctx: dict) -> None:  # (e)
    if not _has_columns(conn, "xp_events", ("user_id", "amount", "created_at")):
        return
    rows = conn.execute(
        "SELECT amount, created_at FROM xp_events WHERE user_id = %s ORDER BY created_at DESC LIMIT 200",
        (ctx["uid"],),
    ).fetchall()
    goal = ctx["daily_goal"]
    total = 0
    reached_at = None
    for row in reversed(rows):  # oldest first to find the moment the goal was reached
        when = _parse_ts(row.get("created_at"))
        if not when or when < ctx["today"]:
            continue
        total += max(0, _int(row.get("amount"), 0))
        if reached_at is None and total >= goal:
            reached_at = when
    if total >= goal:
        body = f"هدف امروز را کامل کردی ({_fa(total)} از {_fa(goal)} XP)"
        ctx["items"].append(_item(
            "goal", "goal", "هدف امروز", body, reached_at or ctx["now"], "success", "learn",
        ))
    elif total > 0:
        body = f"{_fa(total)} از {_fa(goal)} XP امروز گرفته‌ای — {_fa(goal - total)} XP مانده"
        ctx["items"].append(_item("goal", "goal", "هدف امروز", body, ctx["today"], "info", "learn"))
    # total == 0 → no item (nothing to report yet today)


def _src_streak_and_review(conn, ctx: dict) -> None:  # (f)
    learning = ctx["learning"]
    if not isinstance(learning, dict):
        return
    today_iso = ctx["today"].astimezone(_tehran_tz()).date().isoformat()
    streak = learning.get("streak") if isinstance(learning.get("streak"), dict) else {}
    count = _int(streak.get("count"), 0)
    last = streak.get("lastActiveDate")
    if count >= 2 and last != today_iso and _int(streak.get("freezes"), 0) <= 0:
        ctx["items"].append(_item(
            "streak", "streak", "زنجیره‌ات در خطر است!",
            f"زنجیرهٔ {_fa(count)} روزه‌ات را امروز با یک تمرین کوتاه حفظ کن", ctx["today"], "warning", "learn",
        ))
    due = 0
    try:
        from backend.mistake_log import due_mistakes
        due = len(due_mistakes(learning, now=time.time(), limit=50))
    except Exception:  # noqa: BLE001
        log = learning.get("mistakeLog")
        if isinstance(log, list):
            now_ts = time.time()
            due = sum(
                1 for e in log if isinstance(e, dict)
                and _int(e.get("reviewCount"), 0) < 2
                and 0 < float(e.get("nextReviewAt") or 0) <= now_ts
            )
    if due > 0:
        ctx["items"].append(_item(
            "reviewdue", "reviewdue", "وقت مرور است",
            f"{_fa(due)} اشتباه برای مرور آماده شده — مرور هوشمند منتظر توست", ctx["today"], "info", "learn",
        ))


_SOURCES = (
    _src_task_reviews,      # fills submitted ids before "new tasks" / "due soon"
    _src_new_tasks,
    _src_due_soon,
    _src_challenge_results,
    _src_announcements,
    _src_daily_goal,
    _src_streak_and_review,
)


# ─── aggregation ────────────────────────────────────────────────────────

def _load_state(conn, uid: int) -> dict:
    if not _has_columns(conn, "user_app_state", ("user_id", "state_json")):
        return {}
    try:
        row = conn.execute("SELECT state_json FROM user_app_state WHERE user_id = %s", (uid,)).fetchone()
    except Exception:  # noqa: BLE001
        return {}
    if not row:
        return {}
    try:
        data = json.loads(row.get("state_json") or "{}")
    except (TypeError, ValueError):
        return {}
    return data if isinstance(data, dict) else {}


def _get_seen(conn, uid: int) -> datetime | None:
    if not _has_columns(conn, "app_settings", ("key", "value")):
        return None
    try:
        row = conn.execute("SELECT value FROM app_settings WHERE key = %s", (f"notif_seen_{uid}",)).fetchone()
    except Exception:  # noqa: BLE001
        return None
    return _parse_ts(row.get("value")) if row else None


def _collect(uid: int) -> list[dict]:
    now = datetime.now(timezone.utc)
    ctx: dict = {
        "uid": uid,
        "now": now,
        "today": datetime.now(_tehran_tz()).replace(hour=0, minute=0, second=0, microsecond=0),
        "grade": "8",
        "role": "student",
        "daily_goal": XP_GOAL_DEFAULT,
        "learning": {},
        "submitted_ids": set(),
        "new_task_ids": set(),
        "items": [],
    }
    conn = get_db()
    try:
        try:
            user = conn.execute("SELECT grade, role FROM users WHERE id = %s", (uid,)).fetchone()
            if user:
                ctx["grade"] = str(user.get("grade") or "8")
                ctx["role"] = str(user.get("role") or "student").lower()
        except Exception:  # noqa: BLE001
            conn.rollback()
        try:
            state = _load_state(conn, uid)
            learning = state.get("learning") if isinstance(state, dict) else None
            ctx["learning"] = learning if isinstance(learning, dict) else {}
            goal = _int(ctx["learning"].get("dailyGoal"), 0)
            if goal > 0:
                ctx["daily_goal"] = goal
        except Exception:  # noqa: BLE001
            conn.rollback()
        for source in _SOURCES:
            try:
                source(conn, ctx)
            except Exception:  # noqa: BLE001
                logger.debug("notification source %s failed", source.__name__, exc_info=True)
                try:
                    conn.rollback()
                except Exception:  # noqa: BLE001
                    pass
        try:
            seen = _get_seen(conn, uid)
        except Exception:  # noqa: BLE001
            seen = None
            conn.rollback()
    finally:
        try:
            conn.close()
        except Exception:  # noqa: BLE001
            pass

    items = ctx["items"]
    for item in items:
        item["unread"] = (not item["_silent"]) and item["_unread_time"] > (seen or datetime.min.replace(tzinfo=timezone.utc))
        del item["_unread_time"]
        del item["_silent"]
    items.sort(key=lambda it: (it["_pinned"], it["time"]), reverse=True)
    for item in items:
        del item["_pinned"]
    return items


def _items_for(uid: int) -> list[dict]:
    now = time.time()
    with _cache_lock:
        hit = _cache.get(uid)
        if hit and now - hit[0] < _CACHE_TTL_SEC:
            return hit[1]
    try:
        items = _collect(uid)
    except Exception:  # noqa: BLE001
        logger.warning("notification aggregation failed", exc_info=True)
        items = []
    with _cache_lock:
        _cache[uid] = (now, items)
    return items


def _unread_count(items: list[dict]) -> int:
    return sum(1 for item in items if item.get("unread"))


# ─── API routes ─────────────────────────────────────────────────────────

@notifications_bp.route("/api/notifications", methods=["GET"])
def api_notifications_list():
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    try:
        items = _items_for(int(uid))
    except Exception:  # noqa: BLE001
        items = []
    return jsonify({"success": True, "items": items, "unread_count": _unread_count(items)})


@notifications_bp.route("/api/notifications/count", methods=["GET"])
def api_notifications_count():
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    try:
        count = _unread_count(_items_for(int(uid)))
    except Exception:  # noqa: BLE001
        count = 0
    return jsonify({"success": True, "count": count})


@notifications_bp.route("/api/notifications/read", methods=["POST"])
def api_notifications_mark_read():
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    seen_now = None
    try:
        seen_now = _iso(datetime.now(timezone.utc))
        conn = get_db()
        try:
            if _has_columns(conn, "app_settings", ("key", "value")):
                conn.execute(
                    get_upsert_query(
                        conn,
                        "INSERT OR REPLACE INTO app_settings(key, value) VALUES (%s, %s)",
                        "INSERT INTO app_settings(key, value) VALUES (%s, %s)"
                        " ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    ),
                    (f"notif_seen_{int(uid)}", seen_now),
                )
                conn.commit()
        finally:
            conn.close()
    except Exception:  # noqa: BLE001
        logger.warning("mark notifications read failed", exc_info=True)
    with _cache_lock:
        _cache.pop(int(uid), None)
    return jsonify({"success": True, "seen_at": seen_now})


# ─── PWA static routes ──────────────────────────────────────────────────

def _send_pwa_file(name: str, mimetype: str, extra_headers: dict) -> tuple:
    path = os.path.join(_ASSETS_DIR, name)
    if not os.path.isfile(path):
        return jsonify({"success": False, "error": "فایل یافت نشد"}), 404
    response = send_file(path, mimetype=mimetype, max_age=0, conditional=True)
    for key, value in extra_headers.items():
        response.headers[key] = value
    return response


@notifications_bp.route("/sw.js", methods=["GET"])
def pwa_service_worker():
    """Service worker with scope "/" (needs Service-Worker-Allowed)."""
    return _send_pwa_file(
        "sw.js", "application/javascript; charset=utf-8",
        {"Service-Worker-Allowed": "/", "Cache-Control": "no-cache"},
    )


@notifications_bp.route("/manifest.webmanifest", methods=["GET"])
def pwa_manifest():
    return _send_pwa_file(
        "manifest.webmanifest", "application/manifest+json; charset=utf-8",
        {"Cache-Control": "no-cache"},
    )
