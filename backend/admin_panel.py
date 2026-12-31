"""Admin user management API helpers (web panel)."""
from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone

from backend.chat_access import (
    ensure_access_schema,
    get_global_chat_enabled,
    set_global_chat_enabled,
    set_user_access_blocked,
    set_user_chat_only_blocked,
    _blocked_flag,
)
from backend.chat_limit_credits import add_user_limit_bonus, get_user_limit_bonus
from backend.chat_limits import get_user_chat_usage
from backend.database import get_db
from backend.user_delete import delete_user_account
from backend.user_device import device_id_for_user

logger = logging.getLogger(__name__)


def _json_ts(value) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        dt = value
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat()
    text = str(value).strip()
    return text or None


def list_admin_users() -> list[dict]:
    from backend.chat_limit_credits import ensure_limit_credits_schema

    ensure_access_schema()
    ensure_limit_credits_schema()
    conn = get_db()
    try:
        rows = conn.execute(
            """
            SELECT id, fullname, username, grade, xp, COALESCE(challenge_points, 0) AS challenge_points,
                   chat_blocked, access_blocked,
                   last_ip, last_os, last_seen_at,
                   COALESCE(chat_bonus_window, 0) AS chat_bonus_window,
                   COALESCE(chat_bonus_daily, 0) AS chat_bonus_daily,
                   COALESCE(chat_bonus_image, 0) AS chat_bonus_image
            FROM users
            ORDER BY id ASC
            """
        ).fetchall()
    except Exception:
        logger.exception("list_admin_users query failed")
        raise
    finally:
        conn.close()

    out = []
    for row in rows:
        uid = int(row["id"])
        usage = get_user_chat_usage(uid)
        device_id = device_id_for_user(uid)
        from backend.chat_image_limits import get_image_usage
        image_usage = get_image_usage(uid, device_id)
        bonus = get_user_limit_bonus(uid)
        out.append({
            "id": uid,
            "fullname": row["fullname"],
            "username": row["username"],
            "grade": row["grade"],
            "xp": int(row["xp"] or 0),
            "challenge_points": int(row["challenge_points"] or 0),
            "chat_blocked": _blocked_flag(row["chat_blocked"]),
            "access_blocked": _blocked_flag(row["access_blocked"]),
            "last_ip": row["last_ip"],
            "last_os": row["last_os"],
            "last_seen_at": _json_ts(row["last_seen_at"]),
            "chat_usage": usage,
            "image_usage": image_usage,
            "limit_bonus": bonus,
        })
    return out


def admin_user_action(
    action: str,
    target: str,
    *,
    limit_window: int = 0,
    limit_daily: int = 0,
    limit_image: int = 0,
) -> tuple[bool, str]:
    action = (action or "").strip().lower()
    target = (target or "").strip()
    needs_target = action not in ("chat_on", "chat_off")
    if needs_target and not target:
        return False, "شناسه یا نام کاربری الزامی است."

    try:
        if action == "block":
            ok, msg, _u = set_user_access_blocked(target, True)
            logger.info("admin action block target=%s ok=%s", target, ok)
            return ok, msg
        if action == "unblock":
            ok, msg, _u = set_user_access_blocked(target, False)
            logger.info("admin action unblock target=%s ok=%s", target, ok)
            return ok, msg
        if action == "chat_block":
            ok, msg, _u = set_user_chat_only_blocked(target, True)
            logger.info("admin action chat_block target=%s ok=%s", target, ok)
            return ok, msg
        if action == "chat_unblock":
            ok, msg, _u = set_user_chat_only_blocked(target, False)
            logger.info("admin action chat_unblock target=%s ok=%s", target, ok)
            return ok, msg
        if action == "delete":
            ok, msg, _u = delete_user_account(target)
            logger.info("admin action delete target=%s ok=%s", target, ok)
            return ok, msg
        if action == "chat_on":
            set_global_chat_enabled(True)
            return True, "چت بات برای همه فعال شد."
        if action == "chat_off":
            set_global_chat_enabled(False)
            return True, "چت بات برای همه غیرفعال شد."
        if action == "limit_add":
            ok, msg, _user = add_user_limit_bonus(
                target,
                window=limit_window,
                daily=limit_daily,
                image=limit_image,
            )
            return ok, msg
        if action == "limit_window_10":
            ok, msg, _user = add_user_limit_bonus(target, window=10)
            return ok, msg
        if action == "limit_daily_20":
            ok, msg, _user = add_user_limit_bonus(target, daily=20)
            return ok, msg
        if action == "limit_image_3":
            ok, msg, _user = add_user_limit_bonus(target, image=3)
            return ok, msg
        return False, "عملیات نامعتبر است."
    except Exception:
        logger.exception("admin_user_action failed action=%s target=%s", action, target)
        return False, "خطای داخلی در انجام عملیات مدیریت."


def admin_overview_extra() -> dict:
    return {"global_chat_enabled": get_global_chat_enabled()}


# ─── راند ۲۱ — پنل ادمین کامل (داشبورد/کاربران/فعالیت/امنیت) ─────────────

def _ensure_r21_schema() -> None:
    from backend.admin_security import ensure_admin_security_schema

    ensure_admin_security_schema()


def _seconds_map(extra_where: str = "", params: tuple = ()) -> dict[int, int]:
    """نقشهٔ user_id → مجموع ثانیه‌های حضور (کلی یا امروز)."""
    conn = get_db()
    try:
        rows = conn.execute(
            f"SELECT user_id, SUM(seconds) AS s FROM presence_log {extra_where} GROUP BY user_id",
            params,
        ).fetchall()
        return {int(r["user_id"]): int(r["s"] or 0) for r in rows if r["user_id"] is not None}
    except Exception:
        return {}
    finally:
        conn.close()


def _role_value(row) -> str:
    try:
        role = row["role"]
    except (KeyError, IndexError):
        return "user"
    role = (str(role) or "user").strip().lower() if role else "user"
    return role or "user"


def list_admin_users_rich(q: str = "", role: str = "", status: str = "") -> list[dict]:
    """فهرست غنی کاربران برای پنل — شامل رمزِ گشایش‌شده و مدت زمان آنلاین."""
    from backend.admin_security import is_recently_online, open_password
    from backend.database import get_admin_username

    _ensure_r21_schema()
    conn = get_db()
    try:
        where, params = [], []
        if q.strip():
            like = f"%{q.strip().lower()}%"
            where.append("(LOWER(username) LIKE %s OR LOWER(fullname) LIKE %s)")
            params.extend([like, like])
        if role in ("admin", "teacher", "user"):
            if role == "admin":
                where.append("(LOWER(role)='admin' OR LOWER(username)=LOWER(%s))")
                params.append(get_admin_username())
            elif role == "teacher":
                where.append("(LOWER(role)='teacher' AND LOWER(username)<>LOWER(%s))")
                params.append(get_admin_username())
            else:
                where.append("(COALESCE(role,'user') NOT IN ('admin','teacher') AND LOWER(username)<>LOWER(%s))")
                params.append(get_admin_username())
        if status == "blocked":
            where.append("COALESCE(access_blocked,0)=1")
        elif status == "chat_blocked":
            where.append("COALESCE(chat_blocked,0)=1")
        elif status == "online":
            where.append("last_seen_at IS NOT NULL")
        sql = """
            SELECT id, fullname, username, grade, xp, role, password_enc,
                   chat_blocked, access_blocked, last_ip, last_os, last_seen_at,
                   created_at, COALESCE(is_sampad, 0) AS is_sampad,
                   COALESCE(challenge_points, 0) AS challenge_points
            FROM users
        """
        if where:
            sql += " WHERE " + " AND ".join(where)
        sql += " ORDER BY id ASC"
        rows = conn.execute(sql, params).fetchall()
    finally:
        conn.close()

    all_total = _seconds_map()
    today = datetime.now(_tehran_tz).strftime("%Y-%m-%d")
    today_map = _seconds_map("WHERE day = %s", (today,))

    out = []
    for row in rows:
        uid = int(row["id"])
        role = _role_value(row)
        is_primary = str(row["username"]).strip().lower() == get_admin_username().lower()
        if is_primary:
            role = "admin"
        last_seen = _json_ts(row["last_seen_at"])
        out.append({
            "id": uid,
            "fullname": row["fullname"],
            "username": row["username"],
            "grade": row["grade"],
            "xp": int(row["xp"] or 0),
            "challenge_points": int(row["challenge_points"] or 0),
            "role": role,
            "is_primary_admin": is_primary,
            "is_sampad": bool(int(row["is_sampad"] or 0)),
            "chat_blocked": _blocked_flag(row["chat_blocked"]),
            "access_blocked": _blocked_flag(row["access_blocked"]),
            "last_ip": row["last_ip"],
            "last_os": row["last_os"],
            "last_seen_at": last_seen,
            "online_now": is_recently_online(row["last_seen_at"]),
            "online_seconds_total": all_total.get(uid, 0),
            "online_seconds_today": today_map.get(uid, 0),
            "has_password": bool(row["password_enc"]),
            "created_at": _json_ts(row["created_at"]),
        })
    return out


def admin_user_detail(uid: int, admin_id: int) -> dict | None:
    """جزئیات کامل یک کاربر: پروفایل + رمز + حضور + فعالیت + دستگاه‌ها."""
    from backend.admin_security import is_recently_online, log_activity, open_password

    _ensure_r21_schema()
    conn = get_db()
    try:
        row = conn.execute(
            """
            SELECT id, fullname, username, grade, xp, role, avatar, password_enc,
                   chat_blocked, access_blocked, last_ip, last_os, last_hostname,
                   last_seen_at, created_at,
                   COALESCE(challenge_points, 0) AS challenge_points
            FROM users WHERE id = %s
            """,
            (uid,),
        ).fetchone()
        if not row:
            return None

        activity_rows = conn.execute(
            """
            SELECT action, detail, path, ip, created_at
            FROM activity_log WHERE user_id = %s
            ORDER BY id DESC LIMIT 120
            """,
            (uid,),
        ).fetchall()

        presence_rows = conn.execute(
            "SELECT day, seconds FROM presence_log WHERE user_id = %s ORDER BY day DESC LIMIT 14",
            (uid,),
        ).fetchall()

        session_rows = conn.execute(
            """
            SELECT event_type, ip_address, os_name, user_agent, created_at
            FROM user_sessions WHERE user_id = %s
            ORDER BY id DESC LIMIT 10
            """,
            (uid,),
        ).fetchall()

        live_sessions = conn.execute(
            "SELECT COUNT(*) AS c FROM auth_sessions WHERE user_id = %s", (uid,)
        ).fetchone()
    finally:
        conn.close()

    # حسابرسی: هر مشاهدهٔ جزئیات (و به‌خصوص رمز) ثبت می‌شود
    revealed = open_password(row["password_enc"])
    log_activity(
        admin_id,
        "audit:view_user",
        detail=f"مشاهدهٔ جزئیات کاربر {row['username']}" + (" (+ رمز عبور)" if revealed else ""),
        path=f"target={uid}",
    )

    from backend.chat_limit_credits import get_user_limit_bonus
    from backend.chat_limits import get_user_chat_usage

    today = datetime.now(_tehran_tz).strftime("%Y-%m-%d")
    # مجموع کامل حضور (نه فقط ۱۴ روز اخیر)
    all_map = _seconds_map()
    device_id = device_id_for_user(uid)

    return {
        "id": uid,
        "fullname": row["fullname"],
        "username": row["username"],
        "grade": row["grade"],
        "xp": int(row["xp"] or 0),
        "challenge_points": int(row["challenge_points"] or 0),
        "role": _role_value(row),
        "is_primary_admin": str(row["username"]).strip().lower()
        == get_admin_username_safe(),
        "avatar": row["avatar"],
        "chat_blocked": _blocked_flag(row["chat_blocked"]),
        "access_blocked": _blocked_flag(row["access_blocked"]),
        "last_ip": row["last_ip"],
        "last_os": row["last_os"],
        "last_hostname": row["last_hostname"],
        "last_seen_at": _json_ts(row["last_seen_at"]),
        "online_now": is_recently_online(row["last_seen_at"]),
        "created_at": _json_ts(row["created_at"]),
        "password_plain": revealed,
        "online_seconds_total": all_map.get(uid, 0),
        "online_seconds_today": next(
            (int(r["seconds"] or 0) for r in presence_rows if r["day"] == today), 0
        ),
        "presence": [
            {"day": r["day"], "seconds": int(r["seconds"] or 0)} for r in presence_rows
        ],
        "activity": [
            {
                "action": r["action"],
                "detail": r["detail"],
                "path": r["path"],
                "ip": r["ip"],
                "created_at": _json_ts(r["created_at"]),
            }
            for r in activity_rows
        ],
        "sessions": [
            {
                "event_type": r["event_type"],
                "ip": r["ip_address"],
                "os": r["os_name"],
                "user_agent": (r["user_agent"] or "")[:120],
                "created_at": _json_ts(r["created_at"]),
            }
            for r in session_rows
        ],
        "live_sessions": int(live_sessions["c"] if live_sessions else 0),
        "chat_usage": get_user_chat_usage(uid),
        "limit_bonus": get_user_limit_bonus(uid),
        "device_id": device_id,
    }


def get_admin_username_safe() -> str:
    from backend.database import get_admin_username

    return get_admin_username().lower()


def admin_panel_action(
    admin_id: int,
    uid: int,
    action: str,
    *,
    new_password: str = "",
    grade: str = "",
    limit_window: int = 0,
    limit_daily: int = 0,
    limit_image: int = 0,
    ip: str = "",
) -> tuple[bool, str]:
    """اقدامات ادمین روی یک کاربر — با محافظت‌های امنیتی + audit."""
    from backend.admin_security import log_admin_action
    from backend.database import get_admin_username, hash_password, get_db

    _ensure_r21_schema()
    action = (action or "").strip().lower()

    conn = get_db()
    try:
        target = conn.execute(
            "SELECT id, username, role, access_blocked FROM users WHERE id = %s", (uid,)
        ).fetchone()
    finally:
        conn.close()
    if not target:
        return False, "کاربر یافت نشد."

    target_username = str(target["username"])
    is_primary = target_username.strip().lower() == get_admin_username().lower()
    target_role = _role_value(target)

    # ── محافظت‌های امنیتی ──
    if uid == int(admin_id) and action in ("delete", "block", "demote"):
        return False, "انجام این عملیات روی حساب خودتان مجاز نیست."
    if is_primary and action in ("delete", "block", "demote", "chat_block", "force_logout"):
        return False, "مدیر اصلی از این عملیات مصون است."

    ok, msg = False, "عملیات نامعتبر است."
    if action == "block":
        ok, msg, _u = set_user_access_blocked(target_username, True)
    elif action == "unblock":
        ok, msg, _u = set_user_access_blocked(target_username, False)
    elif action == "chat_block":
        ok, msg, _u = set_user_chat_only_blocked(target_username, True)
    elif action == "chat_unblock":
        ok, msg, _u = set_user_chat_only_blocked(target_username, False)
    elif action == "delete":
        ok, msg, _u = delete_user_account(target_username)
    elif action == "promote":
        conn = get_db()
        try:
            conn.execute("UPDATE users SET role='admin' WHERE id=%s", (uid,))
            conn.commit()
            ok, msg = True, f"«{target_username}» ادمین شد."
        finally:
            conn.close()
    elif action == "demote":
        if target_role != "admin":
            ok, msg = False, "این کاربر ادمین نیست."
        else:
            conn = get_db()
            try:
                conn.execute("UPDATE users SET role='user' WHERE id=%s", (uid,))
                conn.commit()
                ok, msg = True, f"ادمینِ «{target_username}» سلب شد."
            finally:
                conn.close()
    elif action == "promote_teacher":
        if is_primary:
            ok, msg = False, "مدیر اصلی را نمی‌توان به معلم تغییر داد."
        else:
            conn = get_db()
            try:
                conn.execute("UPDATE users SET role='teacher' WHERE id=%s", (uid,))
                conn.commit()
                ok, msg = True, f"«{target_username}» معلم شد."
            finally:
                conn.close()
    elif action == "demote_teacher":
        if target_role != "teacher":
            ok, msg = False, "این کاربر معلم نیست."
        else:
            conn = get_db()
            try:
                conn.execute("UPDATE users SET role='user' WHERE id=%s", (uid,))
                conn.commit()
                ok, msg = True, f"نقش معلمِ «{target_username}» برداشته شد."
            finally:
                conn.close()
    elif action == "reset_password":
        new_password = (new_password or "").strip()
        from backend.security import validate_password_strength

        pw_err = validate_password_strength(new_password, target_username)
        if pw_err:
            return False, pw_err
        new_hash = hash_password(new_password)
        conn = get_db()
        try:
            conn.execute(
                "UPDATE users SET password=%s, password_hash=%s, password_enc=%s WHERE id=%s",
                (new_hash, new_hash, seal_for(new_password), uid),
            )
            conn.execute("DELETE FROM auth_sessions WHERE user_id=%s", (uid,))
            conn.commit()
            ok, msg = True, f"رمز «{target_username}» عوض شد و نشست‌هایش بسته شد."
        finally:
            conn.close()
    elif action == "set_grade":
        grade = (grade or "").strip()
        if grade not in ("7", "8", "9"):
            return False, "پایه باید ۷، ۸ یا ۹ باشد."
        conn = get_db()
        try:
            conn.execute("UPDATE users SET grade=%s WHERE id=%s", (grade, uid))
            conn.commit()
            ok, msg = True, f"پایهٔ «{target_username}» به {grade} تغییر کرد."
        finally:
            conn.close()
    elif action == "set_sampad":
        # راند ۲۴: تغییر وضعیت سمپاد دانش‌آموز
        flag = 1 if str(new_password or "").strip() in ("1", "true", "on", "yes") else 0
        conn = get_db()
        try:
            conn.execute("UPDATE users SET is_sampad=%s WHERE id=%s", (flag, uid))
            conn.commit()
            ok, msg = True, (
                f"«{target_username}» سمپادی علامت خورد."
                if flag else f"علامت سمپادِ «{target_username}» برداشته شد."
            )
        finally:
            conn.close()
    elif action == "force_logout":
        conn = get_db()
        try:
            conn.execute("DELETE FROM auth_sessions WHERE user_id=%s", (uid,))
            conn.commit()
            ok, msg = True, f"همهٔ نشست‌های «{target_username}» بسته شد."
        finally:
            conn.close()
    elif action == "add_limits":
        ok, msg = add_user_limit_bonus(
            target_username,
            window=int(limit_window or 0),
            daily=int(limit_daily or 0),
            image=int(limit_image or 0),
        )
    else:
        return False, "عملیات نامعتبر است."

    if ok:
        log_admin_action(
            admin_id,
            action,
            target=f"{target_username}(#{uid})",
            detail=msg,
            ip=ip,
        )
    return ok, msg


def seal_for(plain: str) -> str | None:
    from backend.admin_security import seal_password

    return seal_password(plain)


def admin_overview_stats() -> dict:
    """آمار کلی داشبورد ادمین."""
    from backend.admin_security import ensure_admin_security_schema, is_recently_online
    from backend.database import get_admin_username

    ensure_admin_security_schema()
    conn = get_db()
    try:
        users_rows = conn.execute(
            "SELECT id, username, role, grade, access_blocked, xp, last_seen_at, created_at FROM users"
        ).fetchall()
        counts = conn.execute("SELECT COUNT(*) AS c FROM questions").fetchone()
        chats = conn.execute("SELECT COUNT(*) AS c FROM chat_messages").fetchone()
        convs = conn.execute("SELECT COUNT(*) AS c FROM chat_conversations").fetchone()
        activity_today = conn.execute(
            "SELECT COUNT(*) AS c FROM activity_log WHERE created_at >= CURRENT_TIMESTAMP - INTERVAL '1 day'"
            if not getattr(conn, "_is_sqlite", False)
            else "SELECT COUNT(*) AS c FROM activity_log WHERE created_at >= datetime('now', '-1 day')"
        ).fetchone()
        logins_today = conn.execute(
            "SELECT COUNT(*) AS c FROM activity_log WHERE action='login' AND created_at >= CURRENT_TIMESTAMP - INTERVAL '1 day'"
            if not getattr(conn, "_is_sqlite", False)
            else "SELECT COUNT(*) AS c FROM activity_log WHERE action='login' AND created_at >= datetime('now', '-1 day')"
        ).fetchone()
        live_sessions = conn.execute("SELECT COUNT(*) AS c FROM auth_sessions").fetchone()
    finally:
        conn.close()

    admin_name = get_admin_username().lower()
    total = len(users_rows)
    admins = 0
    teachers = 0
    grade_dist = {"7": 0, "8": 0, "9": 0, "other": 0}
    blocked = 0
    online_now = 0
    xp_total = 0
    week_ago = (datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=7)).isoformat(sep=" ")
    new_week = 0
    for row in users_rows:
        uname = str(row["username"] or "").lower()
        role = _role_value(row)
        if role == "admin" or uname == admin_name:
            admins += 1
        elif role == "teacher":
            teachers += 1
        _g = str(row["grade"] or "").strip().translate(str.maketrans("۷۸۹", "789"))
        grade_dist[_g if _g in grade_dist else "other"] += 1
        if row["access_blocked"]:
            blocked += 1
        if is_recently_online(row["last_seen_at"]):
            online_now += 1
        xp_total += int(row["xp"] or 0)
        created = _parse_dt(row["created_at"])
        if created and created.isoformat(sep=" ") >= week_ago:
            new_week += 1

    today = datetime.now(_tehran_tz).strftime("%Y-%m-%d")
    today_map = _seconds_map("WHERE day = %s", (today,))

    # راند ۲۲: سری ۱۴روزهٔ کاربران فعال (برای نمودار داشبورد) — اتصال تازه
    activity_14d: list[dict] = []
    try:
        start_day = (datetime.now(_tehran_tz) - timedelta(days=13)).strftime("%Y-%m-%d")
        conn2 = get_db()
        try:
            rows_14 = conn2.execute(
                "SELECT day, COUNT(DISTINCT user_id) AS c, SUM(seconds) AS s FROM presence_log WHERE day >= %s GROUP BY day ORDER BY day",
                (start_day,),
            ).fetchall()
        finally:
            conn2.close()
        by_day = {str(r["day"]): (int(r["c"] or 0), int(r["s"] or 0) // 60) for r in rows_14}
        for i in range(14):
            d = (datetime.now(_tehran_tz) - timedelta(days=13 - i)).strftime("%Y-%m-%d")
            c, mins = by_day.get(d, (0, 0))
            activity_14d.append({"day": d, "users": c, "minutes": mins})
    except Exception:
        activity_14d = []

    # راند ۲۲: چالش‌های فعال و در انتظار بررسی — اتصال تازه
    challenges_active = 0
    challenges_pending = 0
    try:
        conn3 = get_db()
        try:
            row_ca = conn3.execute("SELECT COUNT(*) AS c FROM challenges WHERE active = 1").fetchone()
            challenges_active = int(row_ca["c"] if row_ca else 0)
            row_cp = conn3.execute("SELECT COUNT(*) AS c FROM challenge_submissions WHERE status = 'pending'").fetchone()
            challenges_pending = int(row_cp["c"] if row_cp else 0)
        finally:
            conn3.close()
    except Exception:
        pass

    # راند ۵ (موج ۲): نمای مدرسه در داشبورد — جدول‌های LMS ممکن است هنوز
    # ساخته نشده باشند؛ خطا یعنی صفر، نه شکست داشبورد.
    lms_stats = {"classes_total": 0, "classes_active": 0,
                 "students_enrolled": 0, "pending_grading": 0, "assignments_total": 0}
    try:
        conn4 = get_db()
        try:
            for key, sql in (
                ("classes_total", "SELECT COUNT(*) AS c FROM lms_classes"),
                ("classes_active", "SELECT COUNT(*) AS c FROM lms_classes WHERE active=1"),
                ("students_enrolled",
                 "SELECT COUNT(DISTINCT student_id) AS c FROM lms_enrollments WHERE status='active'"),
                ("pending_grading",
                 "SELECT COUNT(*) AS c FROM lms_submissions WHERE status='submitted'"),
                ("assignments_total", "SELECT COUNT(*) AS c FROM lms_assignments WHERE published=1"),
            ):
                try:
                    r = conn4.execute(sql).fetchone()
                    lms_stats[key] = int(r["c"] if r else 0)
                except Exception:
                    pass
        finally:
            conn4.close()
    except Exception:
        pass

    return {
        "users_total": total,
        "teachers_total": teachers,
        "grade_distribution": grade_dist,
        **lms_stats,
        "admins_total": admins,
        "blocked_total": blocked,
        "online_now": online_now,
        "active_today": len(today_map),
        "new_this_week": new_week,
        "questions_total": int(counts["c"] if counts else 0),
        "chats_total": int(chats["c"] if chats else 0),
        "conversations_total": int(convs["c"] if convs else 0),
        "xp_total": xp_total,
        "activity_today": int(activity_today["c"] if activity_today else 0),
        "logins_today": int(logins_today["c"] if logins_today else 0),
        "live_sessions": int(live_sessions["c"] if live_sessions else 0),
        "online_minutes_today": sum(today_map.values()) // 60,
        "global_chat_enabled": get_global_chat_enabled(),
        # راند ۲۲
        "activity_14d": activity_14d,
        "challenges_active": challenges_active,
        "challenges_pending": challenges_pending,
    }


def _parse_dt(raw) -> datetime | None:
    if not raw:
        return None
    text = str(raw).strip()
    try:
        return datetime.fromisoformat(text)
    except ValueError:
        try:
            return datetime.strptime(text[:19], "%Y-%m-%d %H:%M:%S")
        except ValueError:
            return None


_tehran_tz = timezone(timedelta(hours=3, minutes=30))


def admin_activity_feed(limit: int = 120, user_id: int | None = None, action_prefix: str = "") -> list[dict]:
    """فید فعالیت — همهٔ کاربران یا یک کاربر؛ فیلتر پیشوندِ اقدام."""
    _ensure_r21_schema()
    limit = max(1, min(int(limit or 120), 300))
    where, params = [], []
    if user_id:
        where.append("a.user_id = %s")
        params.append(int(user_id))
    if action_prefix:
        where.append("a.action LIKE %s")
        params.append(f"{action_prefix}%")
    # ردِ audit ادمین فقط در تب امنیت نشان داده می‌شود
    if not action_prefix:
        where.append("a.action NOT LIKE %s")
        params.append("audit:%")
    sql = """
        SELECT a.id, a.user_id, a.action, a.detail, a.path, a.ip, a.created_at,
               u.username, u.fullname
        FROM activity_log a LEFT JOIN users u ON u.id = a.user_id
    """
    if where:
        sql += " WHERE " + " AND ".join(where)
    sql += " ORDER BY a.id DESC LIMIT %s"
    params.append(limit)

    conn = get_db()
    try:
        rows = conn.execute(sql, params).fetchall()
        if action_prefix == "register" and not rows and not user_id:
            try:
                users_rows = conn.execute(
                    "SELECT id, grade, is_sampad, created_at FROM users ORDER BY id DESC LIMIT %s",
                    (limit,),
                ).fetchall()
                for ur in users_rows:
                    uid_u = int(ur["id"] if isinstance(ur, dict) else ur[0])
                    gr_u = (ur["grade"] if isinstance(ur, dict) else ur[1]) or "8"
                    sp_u = bool(ur["is_sampad"] if isinstance(ur, dict) else ur[2])
                    cat_u = ur["created_at"] if isinstance(ur, dict) else ur[3]
                    det = f"ثبت‌نام پایه {gr_u}" + (" (سمپاد)" if sp_u else "")
                    conn.execute(
                        "INSERT INTO activity_log(user_id, action, detail, path, ip, created_at) "
                        "VALUES (%s, 'register', %s, '/register', '', COALESCE(%s, CURRENT_TIMESTAMP))",
                        (uid_u, det, cat_u),
                    )
                conn.commit()
                rows = conn.execute(sql, params).fetchall()
            except Exception:
                pass
    finally:
        conn.close()
    return [
        {
            "id": int(r["id"]),
            "user_id": r["user_id"],
            "username": r["username"],
            "fullname": r["fullname"],
            "action": r["action"],
            "detail": r["detail"],
            "path": r["path"],
            "ip": r["ip"],
            "created_at": _json_ts(r["created_at"]),
        }
        for r in rows
    ]


def admin_audit_feed(limit: int = 120) -> list[dict]:
    """ردِ حسابرسی — فقط اقدامات ادمین‌ها."""
    return admin_activity_feed(limit=limit, action_prefix="audit:")


def purge_expired_activity(days: int = 30) -> int:
    """پاک‌سازی لاگ‌های قدیمی‌تر از N روز (بهداشت بانک اطلاعاتی)."""
    _ensure_r21_schema()
    conn = get_db()
    try:
        if getattr(conn, "_is_sqlite", False):
            cur = conn.execute(
                "DELETE FROM activity_log WHERE created_at < datetime('now', ?)",
                (f"-{int(days)} day",),
            )
        else:
            cur = conn.execute(
                "DELETE FROM activity_log WHERE created_at < CURRENT_TIMESTAMP - (%s)::interval",
                (f"{int(days)} days",),
            )
        conn.commit()
        return cur.rowcount or 0
    finally:
        conn.close()
