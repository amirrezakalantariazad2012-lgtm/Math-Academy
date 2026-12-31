"""LMS — سیستم آموزش آنلاین کامل (راند ۴): معلم، کلاس، تکلیف، نمره، گزارش.

خودکفا: جدول‌ها (پیشوند ``lms_``، مهاجرت افزایشی، SQLite + PostgreSQL)،
مسیرها و کنترل دسترسی نقش‌محور (admin / teacher / student) در همین فایل‌اند.

اتصال به برنامه (یک خط در backend/app.py، کنار بقیهٔ blueprintها)::

    from backend.lms import register_lms; register_lms(app)

یا دستی::

    from backend.lms import lms_bp, ensure_lms_schema
    app.register_blueprint(lms_bp); ensure_lms_schema()

امنیت: هویت فقط از نشست سرور (auth_session)؛ معلم فقط کلاس‌های خودش،
دانش‌آموز فقط دادهٔ خودش (ضد IDOR روی تک‌تک مسیرها)؛ ورودی‌ها اعتبارسنجی
می‌شوند؛ هیچ رمزی در پاسخ‌ها برنمی‌گردد (به‌جز رمز موقتِ ریست که ادمین
همان لحظه می‌بیند و باید به معلم تحویل دهد).
"""
from __future__ import annotations

import json
import logging
import secrets
import string
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request

from backend.auth_session import current_user_id, destroy_user_sessions, resolve_session
from backend.database import (
    _ensure_column_exists,
    get_admin_username,
    get_db,
    get_insert_id,
    get_serial_primary_key,
    hash_password,
)
from backend.username_rules import validate_fullname, validate_username

logger = logging.getLogger("app.lms")

lms_bp = Blueprint("lms", __name__)

_SCHEMA_READY = False
_GRADES = ("7", "8", "9")
_FA_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_CODE_ALPHABET = "".join(c for c in string.ascii_uppercase + string.digits if c not in "0O1IL")


# ───────────────────────── schema ─────────────────────────
def ensure_lms_schema() -> None:
    global _SCHEMA_READY
    if _SCHEMA_READY:
        return
    conn = get_db()
    try:
        pk = get_serial_primary_key(conn)
        stmts = [
            f"""CREATE TABLE IF NOT EXISTS lms_teachers(
                user_id INTEGER PRIMARY KEY,
                subject TEXT DEFAULT '', bio TEXT DEFAULT '',
                is_active INTEGER DEFAULT 1,
                created_by INTEGER, created_at TEXT NOT NULL)""",
            f"""CREATE TABLE IF NOT EXISTS lms_classes(
                id {pk}, name TEXT NOT NULL, grade TEXT NOT NULL,
                subject TEXT DEFAULT 'ریاضی', description TEXT DEFAULT '',
                code TEXT UNIQUE NOT NULL, owner_teacher_id INTEGER,
                created_by INTEGER, active INTEGER DEFAULT 1,
                created_at TEXT NOT NULL)""",
            """CREATE TABLE IF NOT EXISTS lms_class_teachers(
                class_id INTEGER NOT NULL, teacher_id INTEGER NOT NULL,
                role_in_class TEXT DEFAULT 'teacher', added_at TEXT NOT NULL,
                PRIMARY KEY(class_id, teacher_id))""",
            """CREATE TABLE IF NOT EXISTS lms_enrollments(
                class_id INTEGER NOT NULL, student_id INTEGER NOT NULL,
                status TEXT DEFAULT 'active', joined_via TEXT DEFAULT 'code',
                joined_at TEXT NOT NULL,
                PRIMARY KEY(class_id, student_id))""",
            f"""CREATE TABLE IF NOT EXISTS lms_assignments(
                id {pk}, class_id INTEGER NOT NULL, teacher_id INTEGER NOT NULL,
                title TEXT NOT NULL, description TEXT DEFAULT '',
                kind TEXT DEFAULT 'homework', ref_type TEXT DEFAULT '',
                ref_id TEXT DEFAULT '', due_at TEXT DEFAULT '',
                max_score REAL DEFAULT 20, allow_late INTEGER DEFAULT 1,
                published INTEGER DEFAULT 1, created_at TEXT NOT NULL)""",
            f"""CREATE TABLE IF NOT EXISTS lms_submissions(
                id {pk}, assignment_id INTEGER NOT NULL, student_id INTEGER NOT NULL,
                answer_text TEXT DEFAULT '', answers_json TEXT DEFAULT '{{}}',
                status TEXT DEFAULT 'submitted', score REAL,
                feedback TEXT DEFAULT '', late INTEGER DEFAULT 0,
                submitted_at TEXT NOT NULL, graded_at TEXT, graded_by INTEGER,
                UNIQUE(assignment_id, student_id))""",
            f"""CREATE TABLE IF NOT EXISTS lms_announcements(
                id {pk}, class_id INTEGER NOT NULL, author_id INTEGER NOT NULL,
                title TEXT NOT NULL, body TEXT DEFAULT '',
                pinned INTEGER DEFAULT 0, created_at TEXT NOT NULL)""",
            f"""CREATE TABLE IF NOT EXISTS lms_sessions(
                id {pk}, class_id INTEGER NOT NULL, title TEXT NOT NULL,
                starts_at TEXT NOT NULL, ends_at TEXT DEFAULT '',
                location TEXT DEFAULT '', notes TEXT DEFAULT '',
                created_by INTEGER, created_at TEXT NOT NULL)""",
            "CREATE INDEX IF NOT EXISTS ix_lms_ct_teacher ON lms_class_teachers(teacher_id)",
            "CREATE INDEX IF NOT EXISTS ix_lms_enr_student ON lms_enrollments(student_id, status)",
            "CREATE INDEX IF NOT EXISTS ix_lms_asg_class ON lms_assignments(class_id, published)",
            "CREATE INDEX IF NOT EXISTS ix_lms_sub_asg ON lms_submissions(assignment_id)",
            "CREATE INDEX IF NOT EXISTS ix_lms_sub_student ON lms_submissions(student_id)",
            "CREATE INDEX IF NOT EXISTS ix_lms_ann_class ON lms_announcements(class_id)",
            "CREATE INDEX IF NOT EXISTS ix_lms_ses_class ON lms_sessions(class_id, starts_at)",
        ]
        for sql in stmts:
            conn.execute(sql)
        # ستون نقش روی دیتابیس‌های خیلی قدیمی (افزایشی، بی‌خطر)
        _ensure_column_exists(conn, "users", "role", "TEXT DEFAULT 'user'")
        _ensure_column_exists(conn, "users", "access_blocked", "INTEGER DEFAULT 0")
        conn.commit()
        _SCHEMA_READY = True
    except Exception:
        logger.exception("ensure_lms_schema failed")
        try:
            conn.rollback()
        except Exception:
            pass
        raise
    finally:
        conn.close()


def register_lms(app) -> None:
    """یک خط اتصال: ``register_lms(app)`` — blueprint + ساخت جدول‌ها."""
    if "lms" not in app.blueprints:
        app.register_blueprint(lms_bp)
    ensure_lms_schema()


# ───────────────────────── helpers ─────────────────────────
def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _err(msg: str, code: int = 400):
    return jsonify({"success": False, "error": msg}), code


def _body() -> dict:
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else {}


def _txt(value, limit: int) -> str:
    return str(value or "").strip()[:limit]


def _grade(value) -> str | None:
    g = str(value or "").strip().translate(_FA_DIGITS)
    return g if g in _GRADES else None


def _parse_dt(value) -> str | None:
    """ISO date/datetime → رشتهٔ ISO نرمال؛ خالی → ''؛ نامعتبر → None."""
    raw = _txt(value, 40)
    if not raw:
        return ""
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat()


def _actor(conn):
    """(user_row, role) — role: admin|teacher|student؛ بدون نشست (None,'')."""
    uid = current_user_id() or resolve_session()
    if not uid:
        return None, ""
    row = conn.execute(
        "SELECT id, fullname, username, grade, xp, role, access_blocked "
        "FROM users WHERE id=%s", (uid,)).fetchone()
    if not row:
        return None, ""
    role = str(row.get("role") or "user").strip().lower()
    if role == "admin" or str(row["username"] or "").lower() == get_admin_username().lower():
        return row, "admin"
    if role == "teacher":
        prof = conn.execute(
            "SELECT is_active FROM lms_teachers WHERE user_id=%s", (uid,)).fetchone()
        if row.get("access_blocked") or (prof is not None and not prof.get("is_active")):
            return row, "deactivated"
        return row, "teacher"
    return row, "student"


def _require(conn, *roles):
    user, role = _actor(conn)
    if user is None:
        return None, "", _err("نشست لازم است؛ وارد شوید", 401)
    if role == "deactivated":
        return None, "", _err("حساب معلم شما غیرفعال شده است؛ با مدیر تماس بگیرید", 403)
    if roles and role not in roles:
        return None, "", _err("دسترسی به این بخش برای نقش شما مجاز نیست", 403)
    return user, role, None


def _class_row(conn, class_id: int):
    return conn.execute("SELECT * FROM lms_classes WHERE id=%s", (class_id,)).fetchone()


def _can_manage(conn, user, role, class_id: int) -> bool:
    if role == "admin":
        return True
    if role != "teacher":
        return False
    return conn.execute(
        "SELECT 1 FROM lms_class_teachers WHERE class_id=%s AND teacher_id=%s",
        (class_id, user["id"])).fetchone() is not None


def _is_enrolled(conn, class_id: int, student_id: int) -> bool:
    return conn.execute(
        "SELECT 1 FROM lms_enrollments WHERE class_id=%s AND student_id=%s AND status='active'",
        (class_id, student_id)).fetchone() is not None


def _can_view(conn, user, role, class_id: int) -> bool:
    return _can_manage(conn, user, role, class_id) or (
        role == "student" and _is_enrolled(conn, class_id, user["id"]))


def _new_code(conn) -> str:
    for _ in range(50):
        code = "".join(secrets.choice(_CODE_ALPHABET) for _ in range(6))
        if not conn.execute("SELECT 1 FROM lms_classes WHERE code=%s", (code,)).fetchone():
            return code
    raise RuntimeError("class code generation failed")


def _insert(conn, sql: str, params: tuple) -> int:
    if not getattr(conn, "_is_sqlite", False):
        sql += " RETURNING id"
    cur = conn.execute(sql, params)
    return int(get_insert_id(cur, conn))


def _class_public(conn, row, user, role) -> dict:
    cid = row["id"]
    counts = conn.execute(
        "SELECT (SELECT COUNT(*) FROM lms_enrollments WHERE class_id=%s AND status='active') AS students,"
        " (SELECT COUNT(*) FROM lms_assignments WHERE class_id=%s AND published=1) AS assignments",
        (cid, cid)).fetchone()
    teachers = conn.execute(
        "SELECT u.id, u.fullname, ct.role_in_class FROM lms_class_teachers ct "
        "JOIN users u ON u.id=ct.teacher_id WHERE ct.class_id=%s ORDER BY ct.added_at",
        (cid,)).fetchall()
    out = {
        "id": cid, "name": row["name"], "grade": row["grade"],
        "subject": row["subject"], "description": row["description"],
        "active": bool(row["active"]), "created_at": row["created_at"],
        "owner_teacher_id": row["owner_teacher_id"],
        "student_count": int(counts["students"]), "assignment_count": int(counts["assignments"]),
        "teachers": [dict(t) for t in teachers],
    }
    # کد ورود فقط برای معلمِ کلاس و ادمین — دانش‌آموز نباید پخشش کند
    if _can_manage(conn, user, role, cid):
        out["code"] = row["code"]
    return out


def _assignment_public(row, submission=None) -> dict:
    out = {k: row[k] for k in (
        "id", "class_id", "teacher_id", "title", "description", "kind",
        "ref_type", "ref_id", "due_at", "max_score", "created_at")}
    out["allow_late"] = bool(row["allow_late"])
    out["published"] = bool(row["published"])
    if submission is not None:
        out["my_submission"] = _submission_public(submission)
    return out


def _submission_public(row) -> dict:
    out = {k: row[k] for k in (
        "id", "assignment_id", "student_id", "answer_text", "status",
        "score", "feedback", "submitted_at", "graded_at")}
    out["late"] = bool(row["late"])
    try:
        out["answers"] = json.loads(row["answers_json"] or "{}")
    except Exception:
        out["answers"] = {}
    for extra in ("student_name", "student_username", "assignment_title", "max_score", "class_id"):
        if extra in row:
            out[extra] = row[extra]
    return out


def _student_stats(conn, student_id: int, class_id: int | None = None) -> dict:
    """تکمیل، میانگین نمره (درصد)، XP و تسلط تقریبی از وضعیت یادگیری."""
    where, params = "a.published=1", []
    if class_id is not None:
        where += " AND a.class_id=%s"
        params.append(class_id)
    else:
        where += (" AND a.class_id IN (SELECT class_id FROM lms_enrollments "
                  "WHERE student_id=%s AND status='active')")
        params.append(student_id)
    total = conn.execute(
        f"SELECT COUNT(*) AS n FROM lms_assignments a WHERE {where}", tuple(params)).fetchone()["n"]
    rows = conn.execute(
        "SELECT s.status, s.score, a.max_score FROM lms_submissions s "
        "JOIN lms_assignments a ON a.id=s.assignment_id "
        f"WHERE s.student_id=%s AND {where}", tuple([student_id] + params)).fetchall()
    graded = [r for r in rows if r["status"] == "graded" and r["score"] is not None]
    pct = [100.0 * float(r["score"]) / float(r["max_score"]) for r in graded if float(r["max_score"] or 0) > 0]
    u = conn.execute("SELECT xp, fullname, username, grade FROM users WHERE id=%s",
                     (student_id,)).fetchone() or {}
    mastery = None
    weak_lessons = []
    try:
        st = conn.execute("SELECT state_json FROM user_app_state WHERE user_id=%s",
                          (student_id,)).fetchone()
        if st and st["state_json"]:
            learning = (json.loads(st["state_json"]) or {}).get("learning") or {}
            vals = []
            for _lid, v in (learning.get("skillMastery") or {}).items():
                _m = float(v.get("mastery", 0)) * 100 if isinstance(v, dict) else float(v)
                vals.append(_m)
                if _m < 60:
                    weak_lessons.append({"lesson_id": str(_lid).removeprefix("tb:"),
                                         "mastery_percent": round(_m, 1)})
            weak_lessons.sort(key=lambda w: w["mastery_percent"])
            weak_lessons = weak_lessons[:8]
            if vals:
                mastery = round(sum(vals) / len(vals), 1)
    except Exception:
        mastery = None
    return {
        "student_id": student_id, "fullname": u.get("fullname"),
        "username": u.get("username"), "grade": u.get("grade"),
        "xp": int(u.get("xp") or 0), "mastery_percent": mastery,
        "assignments_total": int(total), "submitted": len(rows),
        "graded": len(graded),
        "completion_percent": round(100.0 * len(rows) / total, 1) if total else 0.0,
        "average_percent": round(sum(pct) / len(pct), 1) if pct else None,
        "weak_lessons": weak_lessons,
    }


# ───────────────────────── me / dashboards ─────────────────────────
@lms_bp.route("/api/lms/me", methods=["GET"])
def lms_me():
    ensure_lms_schema()
    conn = get_db()
    try:
        user, role, bad = _require(conn)
        if bad:
            return bad
        return jsonify({"success": True, "role": role, "user": {
            "id": user["id"], "fullname": user["fullname"],
            "username": user["username"], "grade": user["grade"], "xp": user["xp"]}})
    finally:
        conn.close()


@lms_bp.route("/api/lms/teacher/dashboard", methods=["GET"])
def teacher_dashboard():
    ensure_lms_schema()
    conn = get_db()
    try:
        user, role, bad = _require(conn, "teacher", "admin")
        if bad:
            return bad
        classes = _my_classes(conn, user, role)
        pending = conn.execute(
            "SELECT COUNT(*) AS n FROM lms_submissions s "
            "JOIN lms_assignments a ON a.id=s.assignment_id "
            "JOIN lms_class_teachers ct ON ct.class_id=a.class_id AND ct.teacher_id=%s "
            "WHERE s.status='submitted'", (user["id"],)).fetchone()["n"] if role == "teacher" else \
            conn.execute("SELECT COUNT(*) AS n FROM lms_submissions WHERE status='submitted'"
                         ).fetchone()["n"]
        recent = conn.execute(
            "SELECT s.*, u.fullname AS student_name, a.title AS assignment_title, "
            "a.max_score, a.class_id FROM lms_submissions s "
            "JOIN users u ON u.id=s.student_id JOIN lms_assignments a ON a.id=s.assignment_id "
            + ("JOIN lms_class_teachers ct ON ct.class_id=a.class_id AND ct.teacher_id=%s "
               if role == "teacher" else "")
            + "ORDER BY s.submitted_at DESC LIMIT 15",
            (user["id"],) if role == "teacher" else ()).fetchall()
        # راند ۵ (موج ۲): KPI معلم — دانش‌آموز، جلسهٔ پیش‌رو، تکلیف سررسیدگذشته
        students_total = overdue = 0
        upcoming = []
        try:
            if role == "teacher":
                students_total = conn.execute(
                    "SELECT COUNT(DISTINCT e.student_id) AS n FROM lms_enrollments e "
                    "JOIN lms_class_teachers ct ON ct.class_id=e.class_id AND ct.teacher_id=%s "
                    "WHERE e.status='active'", (user["id"],)).fetchone()["n"]
                overdue = conn.execute(
                    "SELECT COUNT(*) AS n FROM lms_assignments a "
                    "JOIN lms_class_teachers ct ON ct.class_id=a.class_id AND ct.teacher_id=%s "
                    "WHERE a.published=1 AND a.due_at IS NOT NULL AND a.due_at <> '' AND a.due_at < %s",
                    (user["id"], _now())).fetchone()["n"]
                upcoming = [dict(r) for r in conn.execute(
                    "SELECT s.id, s.title, s.starts_at, s.location, c.name AS class_name "
                    "FROM lms_sessions s JOIN lms_classes c ON c.id=s.class_id "
                    "JOIN lms_class_teachers ct ON ct.class_id=s.class_id AND ct.teacher_id=%s "
                    "WHERE s.starts_at >= %s ORDER BY s.starts_at LIMIT 5",
                    (user["id"], _now())).fetchall()]
            else:
                students_total = conn.execute(
                    "SELECT COUNT(DISTINCT student_id) AS n FROM lms_enrollments "
                    "WHERE status='active'").fetchone()["n"]
                overdue = conn.execute(
                    "SELECT COUNT(*) AS n FROM lms_assignments WHERE published=1 "
                    "AND due_at IS NOT NULL AND due_at <> '' AND due_at < %s", (_now(),)).fetchone()["n"]
                upcoming = [dict(r) for r in conn.execute(
                    "SELECT s.id, s.title, s.starts_at, s.location, c.name AS class_name "
                    "FROM lms_sessions s JOIN lms_classes c ON c.id=s.class_id "
                    "WHERE s.starts_at >= %s ORDER BY s.starts_at LIMIT 5",
                    (_now(),)).fetchall()]
        except Exception:
            pass
        return jsonify({"success": True, "classes": classes,
                        "pending_grading": int(pending),
                        "students_total": int(students_total),
                        "overdue_assignments": int(overdue),
                        "upcoming_sessions": upcoming,
                        "recent_submissions": [_submission_public(r) for r in recent]})
    finally:
        conn.close()


def _my_classes(conn, user, role) -> list[dict]:
    if role == "admin":
        rows = conn.execute("SELECT * FROM lms_classes ORDER BY id DESC").fetchall()
    elif role == "teacher":
        rows = conn.execute(
            "SELECT c.* FROM lms_classes c JOIN lms_class_teachers ct ON ct.class_id=c.id "
            "WHERE ct.teacher_id=%s ORDER BY c.id DESC", (user["id"],)).fetchall()
    else:
        rows = conn.execute(
            "SELECT c.* FROM lms_classes c JOIN lms_enrollments e ON e.class_id=c.id "
            "WHERE e.student_id=%s AND e.status='active' ORDER BY c.id DESC",
            (user["id"],)).fetchall()
    return [_class_public(conn, r, user, role) for r in rows]


# ───────────────────────── admin: teachers ─────────────────────────
def _teacher_public(conn, row) -> dict:
    classes = conn.execute(
        "SELECT COUNT(*) AS n FROM lms_class_teachers WHERE teacher_id=%s",
        (row["id"],)).fetchone()["n"]
    return {
        "id": row["id"], "fullname": row["fullname"], "username": row["username"],
        "grade": row["grade"], "xp": row["xp"],
        "subject": row.get("subject") or "", "bio": row.get("bio") or "",
        "is_active": bool(row["is_active"]) if row.get("is_active") is not None
                     else not bool(row.get("access_blocked")),
        "class_count": int(classes), "created_at": row.get("created_at"),
    }


_TEACHER_SELECT = (
    "SELECT u.id, u.fullname, u.username, u.grade, u.xp, u.access_blocked, "
    "t.subject, t.bio, t.is_active, t.created_at FROM users u "
    "LEFT JOIN lms_teachers t ON t.user_id=u.id WHERE u.role='teacher'")


@lms_bp.route("/api/lms/admin/overview", methods=["GET"])
def admin_overview():
    ensure_lms_schema()
    conn = get_db()
    try:
        user, role, bad = _require(conn, "admin")
        if bad:
            return bad
        def n(sql):
            return int(conn.execute(sql).fetchone()["n"])
        return jsonify({"success": True, "stats": {
            "teachers": n("SELECT COUNT(*) n FROM users WHERE role='teacher'"),
            "teachers_active": n("SELECT COUNT(*) n FROM lms_teachers WHERE is_active=1"),
            "classes": n("SELECT COUNT(*) n FROM lms_classes WHERE active=1"),
            "students_enrolled": n("SELECT COUNT(DISTINCT student_id) n FROM lms_enrollments WHERE status='active'"),
            "assignments": n("SELECT COUNT(*) n FROM lms_assignments WHERE published=1"),
            "submissions": n("SELECT COUNT(*) n FROM lms_submissions"),
            "pending_grading": n("SELECT COUNT(*) n FROM lms_submissions WHERE status='submitted'"),
            "announcements": n("SELECT COUNT(*) n FROM lms_announcements"),
            "sessions": n("SELECT COUNT(*) n FROM lms_sessions"),
        }, "classes": _my_classes(conn, user, role)})
    finally:
        conn.close()


@lms_bp.route("/api/lms/admin/teachers", methods=["GET"])
def admin_list_teachers():
    ensure_lms_schema()
    conn = get_db()
    try:
        _, _, bad = _require(conn, "admin")
        if bad:
            return bad
        rows = conn.execute(_TEACHER_SELECT + " ORDER BY u.id DESC").fetchall()
        return jsonify({"success": True,
                        "teachers": [_teacher_public(conn, r) for r in rows]})
    finally:
        conn.close()


@lms_bp.route("/api/lms/admin/teachers", methods=["POST"])
def admin_create_teacher():
    """ساخت حساب معلم جدید، یا ارتقای کاربر موجود با existing_username."""
    ensure_lms_schema()
    data = _body()
    subject, bio = _txt(data.get("subject"), 80), _txt(data.get("bio"), 500)
    conn = get_db()
    try:
        admin, _, bad = _require(conn, "admin")
        if bad:
            return bad
        existing = _txt(data.get("existing_username"), 32)
        if existing:
            row = conn.execute(
                "SELECT id, role FROM users WHERE LOWER(username)=LOWER(%s)",
                (existing,)).fetchone()
            if not row:
                return _err("کاربری با این نام کاربری پیدا نشد", 404)
            if str(row["role"] or "").lower() == "admin":
                return _err("مدیر سیستم را نمی‌توان معلم کرد")
            tid = row["id"]
            conn.execute("UPDATE users SET role='teacher', access_blocked=0 WHERE id=%s", (tid,))
        else:
            fullname, ferr = validate_fullname(data.get("fullname"))
            if ferr:
                return _err(ferr)
            username = _txt(data.get("username"), 32)
            ok, uerr = validate_username(username, check_reserved=True)
            if not ok:
                return _err(uerr)
            password = str(data.get("password") or "")
            from backend.security import validate_password_strength

            pw_err = validate_password_strength(password, username)
            if pw_err:
                return _err(pw_err)
            grade = _grade(data.get("grade")) or "8"
            if conn.execute("SELECT 1 FROM users WHERE LOWER(username)=LOWER(%s)",
                            (username,)).fetchone():
                return _err("این نام کاربری قبلاً ثبت شده است", 409)
            pw_hash = hash_password(password)
            tid = _insert(
                conn,
                "INSERT INTO users(fullname, username, password, password_hash, grade, xp, role) "
                "VALUES(%s,%s,%s,%s,%s,0,'teacher')",
                (fullname, username, pw_hash, pw_hash, grade))
        conn.execute(
            "INSERT INTO lms_teachers(user_id, subject, bio, is_active, created_by, created_at) "
            "VALUES(%s,%s,%s,1,%s,%s) ON CONFLICT(user_id) DO UPDATE SET "
            "subject=excluded.subject, bio=excluded.bio, is_active=1",
            (tid, subject, bio, admin["id"], _now()))
        conn.commit()
        row = conn.execute(_TEACHER_SELECT + " AND u.id=%s", (tid,)).fetchone()
        return jsonify({"success": True, "teacher": _teacher_public(conn, row)}), 201
    finally:
        conn.close()


def _admin_teacher_or_404(conn, teacher_id: int):
    row = conn.execute(_TEACHER_SELECT + " AND u.id=%s", (teacher_id,)).fetchone()
    return row


@lms_bp.route("/api/lms/admin/teachers/<int:teacher_id>", methods=["PATCH"])
def admin_update_teacher(teacher_id: int):
    ensure_lms_schema()
    data = _body()
    conn = get_db()
    try:
        admin, _, bad = _require(conn, "admin")
        if bad:
            return bad
        if not _admin_teacher_or_404(conn, teacher_id):
            return _err("معلم پیدا نشد", 404)
        if "fullname" in data:
            fullname, ferr = validate_fullname(data.get("fullname"))
            if ferr:
                return _err(ferr)
            conn.execute("UPDATE users SET fullname=%s WHERE id=%s", (fullname, teacher_id))
        if "grade" in data:
            grade = _grade(data.get("grade"))
            if not grade:
                return _err("پایه باید ۷، ۸ یا ۹ باشد")
            conn.execute("UPDATE users SET grade=%s WHERE id=%s", (grade, teacher_id))
        conn.execute(
            "INSERT INTO lms_teachers(user_id, subject, bio, is_active, created_by, created_at) "
            "VALUES(%s,%s,%s,1,%s,%s) ON CONFLICT(user_id) DO UPDATE SET "
            "subject=excluded.subject, bio=excluded.bio",
            (teacher_id, _txt(data.get("subject"), 80), _txt(data.get("bio"), 500),
             admin["id"], _now()))
        conn.commit()
        row = _admin_teacher_or_404(conn, teacher_id)
        return jsonify({"success": True, "teacher": _teacher_public(conn, row)})
    finally:
        conn.close()


@lms_bp.route("/api/lms/admin/teachers/<int:teacher_id>/<action>", methods=["POST"])
def admin_teacher_action(teacher_id: int, action: str):
    """deactivate | activate | reset-password | demote"""
    ensure_lms_schema()
    if action not in ("deactivate", "activate", "reset-password", "demote"):
        return _err("عملیات نامعتبر", 404)
    conn = get_db()
    try:
        admin, _, bad = _require(conn, "admin")
        if bad:
            return bad
        if not _admin_teacher_or_404(conn, teacher_id):
            return _err("معلم پیدا نشد", 404)
        extra = {}
        if action == "deactivate":
            conn.execute("UPDATE lms_teachers SET is_active=0 WHERE user_id=%s", (teacher_id,))
            conn.execute("UPDATE users SET access_blocked=1 WHERE id=%s", (teacher_id,))
            conn.commit()
            destroy_user_sessions(teacher_id, keep_current=False)
        elif action == "activate":
            conn.execute(
                "INSERT INTO lms_teachers(user_id, is_active, created_by, created_at) "
                "VALUES(%s,1,%s,%s) ON CONFLICT(user_id) DO UPDATE SET is_active=1",
                (teacher_id, admin["id"], _now()))
            conn.execute("UPDATE users SET access_blocked=0 WHERE id=%s", (teacher_id,))
            conn.commit()
        elif action == "demote":
            conn.execute("UPDATE users SET role='user' WHERE id=%s", (teacher_id,))
            conn.execute("DELETE FROM lms_class_teachers WHERE teacher_id=%s", (teacher_id,))
            conn.commit()
        else:  # reset-password
            password = str(_body().get("password") or "")
            if password:
                from backend.security import validate_password_strength

                pw_err = validate_password_strength(password)
                if pw_err:
                    return _err(pw_err)
            if not password:
                password = "Tch-" + "".join(
                    secrets.choice(string.ascii_letters + string.digits) for _ in range(10))
                extra["temp_password"] = password  # فقط همین یک بار به ادمین نشان داده می‌شود
            pw_hash = hash_password(password)
            conn.execute("UPDATE users SET password=%s, password_hash=%s WHERE id=%s",
                         (pw_hash, pw_hash, teacher_id))
            conn.commit()
            destroy_user_sessions(teacher_id, keep_current=False)
        row = _admin_teacher_or_404(conn, teacher_id)
        try:
            from backend.admin_security import log_admin_action
            from backend.rate_limit import client_ip

            log_admin_action(admin["id"], f"lms_teacher_{action}",
                             target=f"teacher#{teacher_id}", ip=client_ip())
        except Exception:
            pass
        return jsonify({"success": True,
                        "teacher": _teacher_public(conn, row) if row else None, **extra})
    finally:
        conn.close()


# ───────────────────────── classes ─────────────────────────
@lms_bp.route("/api/lms/classes", methods=["GET"])
def list_classes():
    ensure_lms_schema()
    conn = get_db()
    try:
        user, role, bad = _require(conn)
        if bad:
            return bad
        return jsonify({"success": True, "role": role,
                        "classes": _my_classes(conn, user, role)})
    finally:
        conn.close()


@lms_bp.route("/api/lms/classes", methods=["POST"])
def create_class():
    """معلم کلاس خودش را می‌سازد؛ ادمین می‌تواند teacher_id هم بدهد."""
    ensure_lms_schema()
    data = _body()
    name = _txt(data.get("name"), 120)
    grade = _grade(data.get("grade"))
    conn = get_db()
    try:
        user, role, bad = _require(conn, "teacher", "admin")
        if bad:
            return bad
        if len(name) < 2:
            return _err("نام کلاس لازم است")
        if not grade:
            return _err("پایه باید ۷، ۸ یا ۹ باشد")
        owner_id = user["id"] if role == "teacher" else data.get("teacher_id")
        if role == "admin" and owner_id is not None:
            t = conn.execute("SELECT id FROM users WHERE id=%s AND role='teacher'",
                             (owner_id,)).fetchone()
            if not t:
                return _err("معلم انتخاب‌شده پیدا نشد", 404)
        code = _new_code(conn)
        cid = _insert(
            conn,
            "INSERT INTO lms_classes(name, grade, subject, description, code, "
            "owner_teacher_id, created_by, active, created_at) VALUES(%s,%s,%s,%s,%s,%s,%s,1,%s)",
            (name, grade, _txt(data.get("subject"), 80) or "ریاضی",
             _txt(data.get("description"), 1000), code,
             int(owner_id) if owner_id else None, user["id"], _now()))
        if owner_id:
            conn.execute(
                "INSERT INTO lms_class_teachers(class_id, teacher_id, role_in_class, added_at) "
                "VALUES(%s,%s,'owner',%s)", (cid, int(owner_id), _now()))
        conn.commit()
        row = _class_row(conn, cid)
        return jsonify({"success": True,
                        "class": _class_public(conn, row, user, role)}), 201
    finally:
        conn.close()


@lms_bp.route("/api/lms/classes/join", methods=["POST"])
def join_class():
    ensure_lms_schema()
    code = _txt(_body().get("code"), 12).upper().replace("-", "").replace(" ", "")
    if not code:
        return _err("کد کلاس لازم است")
    # R5: class codes are short by design (kids type them) — bound guessing.
    from backend.rate_limit import client_ip, rate_limited

    _join_uid = current_user_id()
    if rate_limited(f"lms-join:u{_join_uid}", 10, 600) or rate_limited(
        f"lms-join:ip{client_ip()}", 30, 600
    ):
        return _err("تلاش‌های زیاد برای کد کلاس؛ کمی بعد دوباره امتحان کنید", 429)
    conn = get_db()
    try:
        user, role, bad = _require(conn, "student")
        if bad:
            return bad
        row = conn.execute(
            "SELECT * FROM lms_classes WHERE code=%s AND active=1", (code,)).fetchone()
        if not row:
            return _err("کلاسی با این کد پیدا نشد", 404)
        conn.execute(
            "INSERT INTO lms_enrollments(class_id, student_id, status, joined_via, joined_at) "
            "VALUES(%s,%s,'active','code',%s) ON CONFLICT(class_id, student_id) "
            "DO UPDATE SET status='active', joined_via='code'",
            (row["id"], user["id"], _now()))
        conn.commit()
        return jsonify({"success": True,
                        "class": _class_public(conn, row, user, role)})
    finally:
        conn.close()


@lms_bp.route("/api/lms/classes/<int:class_id>", methods=["GET"])
def class_detail(class_id: int):
    ensure_lms_schema()
    conn = get_db()
    try:
        user, role, bad = _require(conn)
        if bad:
            return bad
        row = _class_row(conn, class_id)
        if not row or not _can_view(conn, user, role, class_id):
            return _err("کلاس پیدا نشد یا دسترسی ندارید", 404)
        manage = _can_manage(conn, user, role, class_id)
        students = conn.execute(
            "SELECT u.id, u.fullname, u.username, u.grade, u.xp, e.joined_via, e.joined_at "
            "FROM lms_enrollments e JOIN users u ON u.id=e.student_id "
            "WHERE e.class_id=%s AND e.status='active' ORDER BY u.fullname",
            (class_id,)).fetchall()
        if not manage:  # دانش‌آموز فقط نام هم‌کلاسی‌ها را می‌بیند
            students = [{"id": s["id"], "fullname": s["fullname"]} for s in students]
        else:
            students = [dict(s) for s in students]
        assignments = conn.execute(
            "SELECT * FROM lms_assignments WHERE class_id=%s AND published=1 "
            "ORDER BY due_at='' , due_at, id DESC", (class_id,)).fetchall()
        asg_out = []
        for a in assignments:
            sub = None
            if role == "student":
                sub = conn.execute(
                    "SELECT * FROM lms_submissions WHERE assignment_id=%s AND student_id=%s",
                    (a["id"], user["id"])).fetchone()
            item = _assignment_public(a, sub)
            if manage:
                item["submission_count"] = int(conn.execute(
                    "SELECT COUNT(*) n FROM lms_submissions WHERE assignment_id=%s",
                    (a["id"],)).fetchone()["n"])
            asg_out.append(item)
        announcements = conn.execute(
            "SELECT an.*, u.fullname AS author_name FROM lms_announcements an "
            "JOIN users u ON u.id=an.author_id WHERE an.class_id=%s "
            "ORDER BY an.pinned DESC, an.id DESC LIMIT 50", (class_id,)).fetchall()
        sessions = conn.execute(
            "SELECT * FROM lms_sessions WHERE class_id=%s ORDER BY starts_at",
            (class_id,)).fetchall()
        return jsonify({"success": True, "can_manage": manage,
                        "class": _class_public(conn, row, user, role),
                        "students": students, "assignments": asg_out,
                        "announcements": [dict(a) for a in announcements],
                        "sessions": [dict(s) for s in sessions]})
    finally:
        conn.close()


@lms_bp.route("/api/lms/classes/<int:class_id>", methods=["PATCH"])
def update_class(class_id: int):
    ensure_lms_schema()
    data = _body()
    conn = get_db()
    try:
        user, role, bad = _require(conn, "teacher", "admin")
        if bad:
            return bad
        row = _class_row(conn, class_id)
        if not row or not _can_manage(conn, user, role, class_id):
            return _err("کلاس پیدا نشد یا دسترسی ندارید", 404)
        if "name" in data:
            name = _txt(data.get("name"), 120)
            if len(name) < 2:
                return _err("نام کلاس لازم است")
            conn.execute("UPDATE lms_classes SET name=%s WHERE id=%s", (name, class_id))
        if "grade" in data:
            grade = _grade(data.get("grade"))
            if not grade:
                return _err("پایه باید ۷، ۸ یا ۹ باشد")
            conn.execute("UPDATE lms_classes SET grade=%s WHERE id=%s", (grade, class_id))
        if "subject" in data:
            conn.execute("UPDATE lms_classes SET subject=%s WHERE id=%s",
                         (_txt(data.get("subject"), 80), class_id))
        if "description" in data:
            conn.execute("UPDATE lms_classes SET description=%s WHERE id=%s",
                         (_txt(data.get("description"), 1000), class_id))
        if "active" in data:
            conn.execute("UPDATE lms_classes SET active=%s WHERE id=%s",
                         (1 if data.get("active") else 0, class_id))
        if data.get("regenerate_code"):
            conn.execute("UPDATE lms_classes SET code=%s WHERE id=%s",
                         (_new_code(conn), class_id))
        conn.commit()
        return jsonify({"success": True, "class": _class_public(
            conn, _class_row(conn, class_id), user, role)})
    finally:
        conn.close()


@lms_bp.route("/api/lms/classes/<int:class_id>/teachers", methods=["POST"])
def assign_teacher(class_id: int):
    """ادمین (یا معلم مالک) معلم دیگری را به کلاس اضافه/حذف می‌کند."""
    ensure_lms_schema()
    data = _body()
    conn = get_db()
    try:
        user, role, bad = _require(conn, "teacher", "admin")
        if bad:
            return bad
        if not _class_row(conn, class_id) or not _can_manage(conn, user, role, class_id):
            return _err("کلاس پیدا نشد یا دسترسی ندارید", 404)
        teacher_id = data.get("teacher_id")
        if not teacher_id and data.get("username"):
            t = conn.execute(
                "SELECT id FROM users WHERE LOWER(username)=LOWER(%s) AND role='teacher'",
                (_txt(data.get("username"), 32),)).fetchone()
            teacher_id = t["id"] if t else None
        if not teacher_id or not conn.execute(
                "SELECT 1 FROM users WHERE id=%s AND role='teacher'",
                (teacher_id,)).fetchone():
            return _err("معلم پیدا نشد", 404)
        if data.get("remove"):
            conn.execute(
                "DELETE FROM lms_class_teachers WHERE class_id=%s AND teacher_id=%s",
                (class_id, int(teacher_id)))
        else:
            conn.execute(
                "INSERT INTO lms_class_teachers(class_id, teacher_id, role_in_class, added_at) "
                "VALUES(%s,%s,'teacher',%s) ON CONFLICT(class_id, teacher_id) DO NOTHING",
                (class_id, int(teacher_id), _now()))
        conn.commit()
        return jsonify({"success": True, "class": _class_public(
            conn, _class_row(conn, class_id), user, role)})
    finally:
        conn.close()


@lms_bp.route("/api/lms/classes/<int:class_id>/enroll", methods=["POST"])
def enroll_student(class_id: int):
    """ثبت‌نام دانش‌آموز توسط ادمین/معلم کلاس با نام کاربری یا شناسه."""
    ensure_lms_schema()
    data = _body()
    conn = get_db()
    try:
        user, role, bad = _require(conn, "teacher", "admin")
        if bad:
            return bad
        if not _class_row(conn, class_id) or not _can_manage(conn, user, role, class_id):
            return _err("کلاس پیدا نشد یا دسترسی ندارید", 404)
        student = None
        if data.get("student_id"):
            student = conn.execute("SELECT id, role FROM users WHERE id=%s",
                                   (data["student_id"],)).fetchone()
        elif data.get("username"):
            student = conn.execute(
                "SELECT id, role FROM users WHERE LOWER(username)=LOWER(%s)",
                (_txt(data.get("username"), 32),)).fetchone()
        if not student:
            return _err("دانش‌آموز پیدا نشد", 404)
        if str(student["role"] or "user").lower() in ("teacher", "admin"):
            return _err("این حساب دانش‌آموز نیست")
        conn.execute(
            "INSERT INTO lms_enrollments(class_id, student_id, status, joined_via, joined_at) "
            "VALUES(%s,%s,'active',%s,%s) ON CONFLICT(class_id, student_id) "
            "DO UPDATE SET status='active'",
            (class_id, student["id"], role, _now()))
        conn.commit()
        return jsonify({"success": True, "student_id": student["id"]})
    finally:
        conn.close()


@lms_bp.route("/api/lms/classes/<int:class_id>/students/<int:student_id>",
              methods=["DELETE"])
def remove_student(class_id: int, student_id: int):
    ensure_lms_schema()
    conn = get_db()
    try:
        user, role, bad = _require(conn, "teacher", "admin")
        if bad:
            return bad
        if not _can_manage(conn, user, role, class_id):
            return _err("دسترسی ندارید", 403)
        conn.execute(
            "UPDATE lms_enrollments SET status='removed' WHERE class_id=%s AND student_id=%s",
            (class_id, student_id))
        conn.commit()
        return jsonify({"success": True})
    finally:
        conn.close()


# ───────────────────────── assignments & submissions ─────────────────────────
@lms_bp.route("/api/lms/classes/<int:class_id>/assignments", methods=["POST"])
def create_assignment(class_id: int):
    ensure_lms_schema()
    data = _body()
    title = _txt(data.get("title"), 200)
    if len(title) < 2:
        return _err("عنوان تکلیف لازم است")
    kind = _txt(data.get("kind"), 20) or "homework"
    if kind not in ("homework", "quiz", "lesson", "exam"):
        return _err("نوع تکلیف نامعتبر است")
    due_at = _parse_dt(data.get("due_at"))
    if due_at is None:
        return _err("تاریخ تحویل نامعتبر است")
    try:
        max_score = float(data.get("max_score", 20))
    except (TypeError, ValueError):
        return _err("نمرهٔ کامل نامعتبر است")
    if not (0 < max_score <= 1000):
        return _err("نمرهٔ کامل باید بین ۰ تا ۱۰۰۰ باشد")
    conn = get_db()
    try:
        user, role, bad = _require(conn, "teacher", "admin")
        if bad:
            return bad
        if not _class_row(conn, class_id) or not _can_manage(conn, user, role, class_id):
            return _err("کلاس پیدا نشد یا دسترسی ندارید", 404)
        aid = _insert(
            conn,
            "INSERT INTO lms_assignments(class_id, teacher_id, title, description, kind, "
            "ref_type, ref_id, due_at, max_score, allow_late, published, created_at) "
            "VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (class_id, user["id"], title, _txt(data.get("description"), 5000), kind,
             _txt(data.get("ref_type"), 30), _txt(data.get("ref_id"), 120),
             due_at, max_score, 1 if data.get("allow_late", True) else 0,
             0 if data.get("published") is False else 1, _now()))
        conn.commit()
        row = conn.execute("SELECT * FROM lms_assignments WHERE id=%s", (aid,)).fetchone()
        return jsonify({"success": True, "assignment": _assignment_public(row)}), 201
    finally:
        conn.close()


def _assignment_or_none(conn, assignment_id: int):
    return conn.execute("SELECT * FROM lms_assignments WHERE id=%s",
                        (assignment_id,)).fetchone()


@lms_bp.route("/api/lms/assignments/<int:assignment_id>", methods=["GET", "PATCH", "DELETE"])
def assignment_detail(assignment_id: int):
    ensure_lms_schema()
    conn = get_db()
    try:
        user, role, bad = _require(conn)
        if bad:
            return bad
        row = _assignment_or_none(conn, assignment_id)
        if not row or not _can_view(conn, user, role, row["class_id"]):
            return _err("تکلیف پیدا نشد یا دسترسی ندارید", 404)
        manage = _can_manage(conn, user, role, row["class_id"])
        if request.method == "GET":
            sub = None
            if role == "student":
                sub = conn.execute(
                    "SELECT * FROM lms_submissions WHERE assignment_id=%s AND student_id=%s",
                    (assignment_id, user["id"])).fetchone()
            return jsonify({"success": True, "can_manage": manage,
                            "assignment": _assignment_public(row, sub)})
        if not manage:
            return _err("فقط معلم کلاس می‌تواند تکلیف را تغییر دهد", 403)
        if request.method == "DELETE":
            conn.execute("DELETE FROM lms_submissions WHERE assignment_id=%s", (assignment_id,))
            conn.execute("DELETE FROM lms_assignments WHERE id=%s", (assignment_id,))
            conn.commit()
            return jsonify({"success": True})
        data = _body()
        if "title" in data:
            title = _txt(data.get("title"), 200)
            if len(title) < 2:
                return _err("عنوان تکلیف لازم است")
            conn.execute("UPDATE lms_assignments SET title=%s WHERE id=%s",
                         (title, assignment_id))
        if "description" in data:
            conn.execute("UPDATE lms_assignments SET description=%s WHERE id=%s",
                         (_txt(data.get("description"), 5000), assignment_id))
        if "due_at" in data:
            due_at = _parse_dt(data.get("due_at"))
            if due_at is None:
                return _err("تاریخ تحویل نامعتبر است")
            conn.execute("UPDATE lms_assignments SET due_at=%s WHERE id=%s",
                         (due_at, assignment_id))
        if "max_score" in data:
            try:
                max_score = float(data["max_score"])
            except (TypeError, ValueError):
                return _err("نمرهٔ کامل نامعتبر است")
            if not (0 < max_score <= 1000):
                return _err("نمرهٔ کامل باید بین ۰ تا ۱۰۰۰ باشد")
            conn.execute("UPDATE lms_assignments SET max_score=%s WHERE id=%s",
                         (max_score, assignment_id))
        if "published" in data:
            conn.execute("UPDATE lms_assignments SET published=%s WHERE id=%s",
                         (1 if data.get("published") else 0, assignment_id))
        if "allow_late" in data:
            conn.execute("UPDATE lms_assignments SET allow_late=%s WHERE id=%s",
                         (1 if data.get("allow_late") else 0, assignment_id))
        conn.commit()
        row = _assignment_or_none(conn, assignment_id)
        return jsonify({"success": True, "assignment": _assignment_public(row)})
    finally:
        conn.close()


@lms_bp.route("/api/lms/assignments/<int:assignment_id>/submit", methods=["POST"])
def submit_assignment(assignment_id: int):
    ensure_lms_schema()
    data = _body()
    answer = _txt(data.get("answer_text"), 20000)
    answers = data.get("answers") if isinstance(data.get("answers"), dict) else {}
    if not answer and not answers:
        return _err("پاسخ تکلیف را بنویسید")
    if len(json.dumps(answers, ensure_ascii=False)) > 20000:
        return _err("پاسخ بیش از حد طولانی است")
    conn = get_db()
    try:
        user, role, bad = _require(conn, "student")
        if bad:
            return bad
        row = _assignment_or_none(conn, assignment_id)
        if not row or not row["published"] or not _is_enrolled(conn, row["class_id"], user["id"]):
            return _err("تکلیف پیدا نشد یا عضو این کلاس نیستید", 404)
        prev = conn.execute(
            "SELECT * FROM lms_submissions WHERE assignment_id=%s AND student_id=%s",
            (assignment_id, user["id"])).fetchone()
        if prev and prev["status"] == "graded":
            return _err("این تکلیف نمره گرفته و قابل ارسال دوباره نیست", 409)
        late = bool(row["due_at"] and _now() > row["due_at"])
        if late and not row["allow_late"]:
            return _err("مهلت تحویل این تکلیف تمام شده است", 409)
        conn.execute(
            "INSERT INTO lms_submissions(assignment_id, student_id, answer_text, answers_json, "
            "status, late, submitted_at) VALUES(%s,%s,%s,%s,'submitted',%s,%s) "
            "ON CONFLICT(assignment_id, student_id) DO UPDATE SET "
            "answer_text=excluded.answer_text, answers_json=excluded.answers_json, "
            "status='submitted', late=excluded.late, submitted_at=excluded.submitted_at, "
            "score=NULL, feedback=''",
            (assignment_id, user["id"], answer,
             json.dumps(answers, ensure_ascii=False), 1 if late else 0, _now()))
        conn.commit()
        sub = conn.execute(
            "SELECT * FROM lms_submissions WHERE assignment_id=%s AND student_id=%s",
            (assignment_id, user["id"])).fetchone()
        return jsonify({"success": True, "submission": _submission_public(sub)})
    finally:
        conn.close()


@lms_bp.route("/api/lms/assignments/<int:assignment_id>/submissions", methods=["GET"])
def list_submissions(assignment_id: int):
    ensure_lms_schema()
    conn = get_db()
    try:
        user, role, bad = _require(conn, "teacher", "admin")
        if bad:
            return bad
        row = _assignment_or_none(conn, assignment_id)
        if not row or not _can_manage(conn, user, role, row["class_id"]):
            return _err("تکلیف پیدا نشد یا دسترسی ندارید", 404)
        subs = conn.execute(
            "SELECT s.*, u.fullname AS student_name, u.username AS student_username "
            "FROM lms_submissions s JOIN users u ON u.id=s.student_id "
            "WHERE s.assignment_id=%s ORDER BY s.submitted_at", (assignment_id,)).fetchall()
        missing = conn.execute(
            "SELECT u.id, u.fullname, u.username FROM lms_enrollments e "
            "JOIN users u ON u.id=e.student_id WHERE e.class_id=%s AND e.status='active' "
            "AND u.id NOT IN (SELECT student_id FROM lms_submissions WHERE assignment_id=%s) "
            "ORDER BY u.fullname", (row["class_id"], assignment_id)).fetchall()
        return jsonify({"success": True, "assignment": _assignment_public(row),
                        "submissions": [_submission_public(s) for s in subs],
                        "not_submitted": [dict(m) for m in missing]})
    finally:
        conn.close()


@lms_bp.route("/api/lms/submissions/<int:submission_id>/grade", methods=["POST"])
def grade_submission(submission_id: int):
    ensure_lms_schema()
    data = _body()
    status = _txt(data.get("status"), 20) or "graded"
    if status not in ("graded", "returned"):
        return _err("وضعیت نامعتبر است")
    conn = get_db()
    try:
        user, role, bad = _require(conn, "teacher", "admin")
        if bad:
            return bad
        sub = conn.execute(
            "SELECT s.*, a.class_id, a.max_score FROM lms_submissions s "
            "JOIN lms_assignments a ON a.id=s.assignment_id WHERE s.id=%s",
            (submission_id,)).fetchone()
        if not sub or not _can_manage(conn, user, role, sub["class_id"]):
            return _err("تحویل پیدا نشد یا دسترسی ندارید", 404)
        score = None
        if status == "graded":
            try:
                score = float(data.get("score"))
            except (TypeError, ValueError):
                return _err("نمره لازم است")
            if not (0 <= score <= float(sub["max_score"])):
                return _err(f"نمره باید بین ۰ تا {sub['max_score']} باشد")
        conn.execute(
            "UPDATE lms_submissions SET status=%s, score=%s, feedback=%s, "
            "graded_at=%s, graded_by=%s WHERE id=%s",
            (status, score, _txt(data.get("feedback"), 2000), _now(),
             user["id"], submission_id))
        conn.commit()
        row = conn.execute("SELECT * FROM lms_submissions WHERE id=%s",
                           (submission_id,)).fetchone()
        return jsonify({"success": True, "submission": _submission_public(row)})
    finally:
        conn.close()


@lms_bp.route("/api/lms/my/assignments", methods=["GET"])
def my_assignments():
    ensure_lms_schema()
    conn = get_db()
    try:
        user, role, bad = _require(conn, "student")
        if bad:
            return bad
        rows = conn.execute(
            "SELECT a.*, c.name AS class_name FROM lms_assignments a "
            "JOIN lms_classes c ON c.id=a.class_id "
            "JOIN lms_enrollments e ON e.class_id=a.class_id AND e.student_id=%s "
            "AND e.status='active' WHERE a.published=1 "
            "ORDER BY a.due_at='' , a.due_at, a.id DESC", (user["id"],)).fetchall()
        out = []
        for a in rows:
            sub = conn.execute(
                "SELECT * FROM lms_submissions WHERE assignment_id=%s AND student_id=%s",
                (a["id"], user["id"])).fetchone()
            item = _assignment_public(a, sub)
            item["class_name"] = a["class_name"]
            out.append(item)
        return jsonify({"success": True, "assignments": out,
                        "report": _student_stats(conn, user["id"])})
    finally:
        conn.close()


# ───────────────────────── announcements & schedule ─────────────────────────
@lms_bp.route("/api/lms/classes/<int:class_id>/announcements",
              methods=["GET", "POST"])
def announcements(class_id: int):
    ensure_lms_schema()
    conn = get_db()
    try:
        user, role, bad = _require(conn)
        if bad:
            return bad
        if not _class_row(conn, class_id) or not _can_view(conn, user, role, class_id):
            return _err("کلاس پیدا نشد یا دسترسی ندارید", 404)
        if request.method == "GET":
            rows = conn.execute(
                "SELECT an.*, u.fullname AS author_name FROM lms_announcements an "
                "JOIN users u ON u.id=an.author_id WHERE an.class_id=%s "
                "ORDER BY an.pinned DESC, an.id DESC LIMIT 100", (class_id,)).fetchall()
            return jsonify({"success": True, "announcements": [dict(r) for r in rows]})
        if not _can_manage(conn, user, role, class_id):
            return _err("فقط معلم کلاس می‌تواند اطلاعیه بگذارد", 403)
        data = _body()
        title = _txt(data.get("title"), 200)
        if len(title) < 2:
            return _err("عنوان اطلاعیه لازم است")
        aid = _insert(
            conn,
            "INSERT INTO lms_announcements(class_id, author_id, title, body, pinned, created_at) "
            "VALUES(%s,%s,%s,%s,%s,%s)",
            (class_id, user["id"], title, _txt(data.get("body"), 5000),
             1 if data.get("pinned") else 0, _now()))
        conn.commit()
        row = conn.execute("SELECT * FROM lms_announcements WHERE id=%s", (aid,)).fetchone()
        return jsonify({"success": True, "announcement": dict(row)}), 201
    finally:
        conn.close()


@lms_bp.route("/api/lms/announcements/<int:announcement_id>", methods=["DELETE"])
def delete_announcement(announcement_id: int):
    ensure_lms_schema()
    conn = get_db()
    try:
        user, role, bad = _require(conn, "teacher", "admin")
        if bad:
            return bad
        row = conn.execute("SELECT * FROM lms_announcements WHERE id=%s",
                           (announcement_id,)).fetchone()
        if not row or not _can_manage(conn, user, role, row["class_id"]):
            return _err("اطلاعیه پیدا نشد یا دسترسی ندارید", 404)
        conn.execute("DELETE FROM lms_announcements WHERE id=%s", (announcement_id,))
        conn.commit()
        return jsonify({"success": True})
    finally:
        conn.close()


@lms_bp.route("/api/lms/classes/<int:class_id>/sessions", methods=["GET", "POST"])
def class_sessions(class_id: int):
    """برنامهٔ جلسات کلاس (زمان‌بندی کلاس آنلاین/حضوری)."""
    ensure_lms_schema()
    conn = get_db()
    try:
        user, role, bad = _require(conn)
        if bad:
            return bad
        if not _class_row(conn, class_id) or not _can_view(conn, user, role, class_id):
            return _err("کلاس پیدا نشد یا دسترسی ندارید", 404)
        if request.method == "GET":
            rows = conn.execute(
                "SELECT * FROM lms_sessions WHERE class_id=%s ORDER BY starts_at",
                (class_id,)).fetchall()
            return jsonify({"success": True, "sessions": [dict(r) for r in rows]})
        if not _can_manage(conn, user, role, class_id):
            return _err("فقط معلم کلاس می‌تواند جلسه تعریف کند", 403)
        data = _body()
        title = _txt(data.get("title"), 200)
        starts = _parse_dt(data.get("starts_at"))
        ends = _parse_dt(data.get("ends_at"))
        if len(title) < 2:
            return _err("عنوان جلسه لازم است")
        if not starts:
            return _err("زمان شروع جلسه نامعتبر است")
        if ends is None or (ends and ends < starts):
            return _err("زمان پایان جلسه نامعتبر است")
        sid = _insert(
            conn,
            "INSERT INTO lms_sessions(class_id, title, starts_at, ends_at, location, "
            "notes, created_by, created_at) VALUES(%s,%s,%s,%s,%s,%s,%s,%s)",
            (class_id, title, starts, ends or "", _txt(data.get("location"), 500),
             _txt(data.get("notes"), 2000), user["id"], _now()))
        conn.commit()
        row = conn.execute("SELECT * FROM lms_sessions WHERE id=%s", (sid,)).fetchone()
        return jsonify({"success": True, "session": dict(row)}), 201
    finally:
        conn.close()


@lms_bp.route("/api/lms/sessions/<int:session_id>", methods=["DELETE"])
def delete_session(session_id: int):
    ensure_lms_schema()
    conn = get_db()
    try:
        user, role, bad = _require(conn, "teacher", "admin")
        if bad:
            return bad
        row = conn.execute("SELECT * FROM lms_sessions WHERE id=%s", (session_id,)).fetchone()
        if not row or not _can_manage(conn, user, role, row["class_id"]):
            return _err("جلسه پیدا نشد یا دسترسی ندارید", 404)
        conn.execute("DELETE FROM lms_sessions WHERE id=%s", (session_id,))
        conn.commit()
        return jsonify({"success": True})
    finally:
        conn.close()


# ───────────────────────── reports ─────────────────────────
@lms_bp.route("/api/lms/classes/<int:class_id>/report", methods=["GET"])
def class_report(class_id: int):
    ensure_lms_schema()
    conn = get_db()
    try:
        user, role, bad = _require(conn, "teacher", "admin")
        if bad:
            return bad
        row = _class_row(conn, class_id)
        if not row or not _can_manage(conn, user, role, class_id):
            return _err("کلاس پیدا نشد یا دسترسی ندارید", 404)
        students = conn.execute(
            "SELECT student_id FROM lms_enrollments WHERE class_id=%s AND status='active'",
            (class_id,)).fetchall()
        reports = [_student_stats(conn, s["student_id"], class_id) for s in students]
        reports.sort(key=lambda r: (r["average_percent"] is None,
                                    -(r["average_percent"] or 0)))
        avgs = [r["average_percent"] for r in reports if r["average_percent"] is not None]
        comps = [r["completion_percent"] for r in reports]
        asg_stats = []
        for a in conn.execute(
                "SELECT id, title, kind, max_score, due_at FROM lms_assignments "
                "WHERE class_id=%s AND published=1 ORDER BY id", (class_id,)).fetchall():
            subs = conn.execute(
                "SELECT status, score FROM lms_submissions WHERE assignment_id=%s",
                (a["id"],)).fetchall()
            graded = [100.0 * float(x["score"]) / float(a["max_score"])
                      for x in subs if x["status"] == "graded" and x["score"] is not None
                      and float(a["max_score"] or 0) > 0]
            asg_stats.append({
                "id": a["id"], "title": a["title"], "kind": a["kind"],
                "due_at": a["due_at"], "submitted": len(subs),
                "students_total": len(reports),
                "completion_percent": round(100.0 * len(subs) / len(reports), 1) if reports else 0.0,
                "average_percent": round(sum(graded) / len(graded), 1) if graded else None,
                "pending": sum(1 for x in subs if x["status"] == "submitted"),
            })
        return jsonify({"success": True,
                        "class": _class_public(conn, row, user, role),
                        "students": reports,
                        "assignments": asg_stats,
                        "summary": {
                            "student_count": len(reports),
                            "average_percent": round(sum(avgs) / len(avgs), 1) if avgs else None,
                            "completion_percent": round(sum(comps) / len(comps), 1) if comps else 0.0,
                            "pending_grading": int(conn.execute(
                                "SELECT COUNT(*) n FROM lms_submissions s "
                                "JOIN lms_assignments a ON a.id=s.assignment_id "
                                "WHERE a.class_id=%s AND s.status='submitted'",
                                (class_id,)).fetchone()["n"]),
                        }})
    finally:
        conn.close()


@lms_bp.route("/api/lms/students/<int:student_id>/report", methods=["GET"])
def student_report(student_id: int):
    """خود دانش‌آموز، ادمین، یا معلمی که با او کلاس مشترک دارد."""
    ensure_lms_schema()
    conn = get_db()
    try:
        user, role, bad = _require(conn)
        if bad:
            return bad
        allowed = role == "admin" or user["id"] == student_id
        if not allowed and role == "teacher":
            allowed = conn.execute(
                "SELECT 1 FROM lms_enrollments e JOIN lms_class_teachers ct "
                "ON ct.class_id=e.class_id WHERE e.student_id=%s AND e.status='active' "
                "AND ct.teacher_id=%s", (student_id, user["id"])).fetchone() is not None
        if not allowed:
            return _err("دسترسی به گزارش این دانش‌آموز ندارید", 403)
        if not conn.execute("SELECT 1 FROM users WHERE id=%s", (student_id,)).fetchone():
            return _err("دانش‌آموز پیدا نشد", 404)
        classes = conn.execute(
            "SELECT c.id, c.name, c.grade FROM lms_classes c "
            "JOIN lms_enrollments e ON e.class_id=c.id "
            "WHERE e.student_id=%s AND e.status='active'", (student_id,)).fetchall()
        per_class = []
        for c in classes:
            if role == "teacher" and not _can_manage(conn, user, role, c["id"]):
                continue
            per_class.append({"class": dict(c),
                              **_student_stats(conn, student_id, c["id"])})
        return jsonify({"success": True,
                        "report": _student_stats(conn, student_id),
                        "per_class": per_class})
    finally:
        conn.close()
