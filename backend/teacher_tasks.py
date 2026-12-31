"""Teacher Panel & Student Tasks — تکالیف و تسک‌های درسی (پایه ۷، ۸، ۹).

امکانات:
  - معلم و ادمین می‌توانند تسک‌های مطالعه، تمرین یا اثبات برای هر پایه و فصل بسازند.
  - دانش‌آموزان تسک‌های پایهٔ خود را می‌بینند، مطالعه و حل می‌کنند و XP می‌گیرند.
  - معلم و ادمین پیشرفت و پاسخ‌های دانش‌آموزان را می‌بینند.
  - سازگار با SQLite و PostgreSQL از طریق get_serial_primary_key(conn).
"""
from __future__ import annotations

import json
import logging
import os
from datetime import datetime, timedelta, timezone

from flask import Blueprint, jsonify, request

from backend.auth_session import current_user_id
from backend.config import Config
from backend.database import _ensure_column_exists, get_db, get_insert_id, get_serial_primary_key
from backend.upload_guard import (
    ALLOWED_TASK_EXTS,
    UploadError,
    ISO_DATE_RE,
    build_file_response,
    is_legacy_stored_name,
    is_safe_stored_name,
    read_upload,
    safe_basename,
    storage_basename,
    tehran_today_str,
)

_ATTACH_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "task_attachments")
_SUBMISSION_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "task_submissions")

# سقف حجم فایل: پیوست معلم ۱۰ مگابایت — فایل تحویل دانش‌آموز ۵ مگابایت
TEACHER_UPLOAD_MAX_BYTES = 10 * 1024 * 1024
STUDENT_UPLOAD_MAX_BYTES = 5 * 1024 * 1024
# مهلت خودکار پاک‌شدن فایل‌های آپلودشده‌ای که به تحویلی وصل نشده‌اند
_PENDING_UPLOAD_TTL_SEC = 24 * 3600
_MAX_HISTORY_ENTRIES = 10

SUB_STATUS_PENDING = "pending"
SUB_STATUS_CORRECT = "correct"
SUB_STATUS_WRONG = "wrong"
SUB_STATUS_REVIEW = "needs_review"
SUB_STATUSES = (SUB_STATUS_PENDING, SUB_STATUS_CORRECT, SUB_STATUS_WRONG, SUB_STATUS_REVIEW)

logger = logging.getLogger("app.teacher_tasks")

teacher_tasks_bp = Blueprint("teacher_tasks", __name__)

_SCHEMA_READY = False


def ensure_teacher_tasks_schema() -> None:
    global _SCHEMA_READY
    if _SCHEMA_READY:
        return
    conn = get_db()
    try:
        pk = get_serial_primary_key(conn)
        conn.execute(
            f"""
            CREATE TABLE IF NOT EXISTS teacher_tasks (
                id {pk},
                teacher_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                description TEXT DEFAULT '',
                grade TEXT NOT NULL,
                chapter TEXT DEFAULT '',
                task_type TEXT DEFAULT 'study',
                question TEXT DEFAULT '',
                options_json TEXT DEFAULT '[]',
                correct_index INTEGER DEFAULT -1,
                xp_reward INTEGER DEFAULT 25,
                due_date TEXT DEFAULT '',
                attachment_name TEXT DEFAULT '',
                attachment_path TEXT DEFAULT '',
                active INTEGER DEFAULT 1,
                created_at TEXT NOT NULL
            )
            """
        )
        # مهاجرت امن جدول موجود (SQLite و PostgreSQL)
        for col_sql in (
            "ALTER TABLE teacher_tasks ADD COLUMN attachment_name TEXT DEFAULT ''",
            "ALTER TABLE teacher_tasks ADD COLUMN attachment_path TEXT DEFAULT ''",
        ):
            if not getattr(conn, "_is_sqlite", False):
                conn.execute("SAVEPOINT sp_tt_col")
                try:
                    conn.execute(col_sql)
                    conn.execute("RELEASE SAVEPOINT sp_tt_col")
                except Exception:
                    conn.execute("ROLLBACK TO SAVEPOINT sp_tt_col")
            else:
                try:
                    conn.execute(col_sql)
                except Exception:
                    pass
        conn.execute(
            f"""
            CREATE TABLE IF NOT EXISTS teacher_task_submissions (
                id {pk},
                task_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                answer_text TEXT DEFAULT '',
                selected_index INTEGER DEFAULT -1,
                is_correct INTEGER DEFAULT 0,
                xp_awarded INTEGER DEFAULT 0,
                submitted_at TEXT NOT NULL,
                UNIQUE(task_id, user_id)
            )
            """
        )
        # راند ۴۴: وضعیت بررسی، بازخورد معلم، فایل تحویل و امکان ارسال دوباره
        for col, definition in (
            ("file_path", "TEXT DEFAULT ''"),
            ("file_name", "TEXT DEFAULT ''"),
            ("file_size", "INTEGER DEFAULT 0"),
            ("file_token", "TEXT DEFAULT ''"),
            ("status", "TEXT DEFAULT 'pending'"),
            ("feedback", "TEXT DEFAULT ''"),
            ("score", "INTEGER DEFAULT -1"),
            ("reviewed_at", "TEXT"),
            ("reviewed_by", "INTEGER"),
            ("late", "INTEGER DEFAULT 1"),
            ("attempt", "INTEGER DEFAULT 1"),
            ("history_json", "TEXT DEFAULT '[]'"),
            ("resubmit_allowed", "INTEGER DEFAULT 0"),
        ):
            _ensure_column_exists(conn, "teacher_task_submissions", col, definition)
        for col, definition in (
            ("attachment_owner", "INTEGER"),
            ("attachment_size", "INTEGER DEFAULT 0"),
        ):
            _ensure_column_exists(conn, "teacher_tasks", col, definition)
        try:
            # توکن خالی ردیف‌های قدیمی در یکتایی لحاظ نشود (ایندکس جزئی)
            conn.execute(
                "CREATE UNIQUE INDEX IF NOT EXISTS ix_tt_submission_file_token "
                "ON teacher_task_submissions(file_token) WHERE file_token <> ''"
            )
        except Exception:
            logger.debug("file_token index skipped", exc_info=True)
        # ثبت آپلودهای معلم: مالکیت فایل پیوست فقط از این جدول خوانده می‌شود
        conn.execute(
            f"""
            CREATE TABLE IF NOT EXISTS teacher_task_uploads (
                id {pk},
                uploader_id INTEGER NOT NULL,
                stored_name TEXT NOT NULL,
                orig_name TEXT DEFAULT '',
                size_bytes INTEGER DEFAULT 0,
                task_id INTEGER,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS ix_tt_uploads_stored ON teacher_task_uploads(stored_name)")
        # فایل‌های تحویلِ هنوز ثبت‌نشده (دانش‌آموز اول فایل را می‌فرستد، بعد پاسخ را ثبت می‌کند)
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS teacher_task_pending_files (
                token TEXT PRIMARY KEY,
                task_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                file_path TEXT NOT NULL,
                file_name TEXT DEFAULT '',
                file_size INTEGER DEFAULT 0,
                created_at TEXT NOT NULL
            )
            """
        )
        # ردیف‌های قدیمی (قبل از بررسی معلم): تستی خودکار تصحیح شده بود؛ تشریحی XP گرفته و «درست» بوده
        conn.execute(
            """
            UPDATE teacher_task_submissions
            SET status = CASE
                WHEN selected_index >= 0 AND is_correct = 1 THEN 'correct'
                WHEN selected_index >= 0 AND is_correct = 0 THEN 'wrong'
                WHEN COALESCE(xp_awarded, 0) > 0 THEN 'correct'
                ELSE 'needs_review'
            END,
            late = 0
            WHERE status = 'pending' AND reviewed_at IS NULL
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS ix_teacher_tasks_grade ON teacher_tasks(grade, active)")
        conn.execute("CREATE INDEX IF NOT EXISTS ix_task_sub_user ON teacher_task_submissions(user_id, task_id)")
        conn.commit()
        _SCHEMA_READY = True
    except Exception:
        logger.exception("ensure_teacher_tasks_schema failed")
        try:
            conn.rollback()
        except Exception:
            pass
    finally:
        conn.close()


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _user_role_and_grade(uid: int) -> tuple[str, str]:
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT username, role, grade FROM users WHERE id = %s", (uid,)
        ).fetchone()
    finally:
        conn.close()
    if not row:
        return "user", "8"
    from backend.database import get_admin_username

    role = str(row["role"] or "user").strip().lower()
    if str(row["username"] or "").strip().lower() == get_admin_username().lower():
        role = "admin"
    if role not in ("admin", "teacher"):
        role = "user"
    grade = str(row["grade"] or "8").strip()
    if grade not in ("7", "8", "9"):
        grade = "8"
    return role, grade


def _require_teacher_or_admin() -> tuple[int | None, str]:
    uid = current_user_id()
    if not uid:
        return None, ""
    role, _ = _user_role_and_grade(uid)
    if role not in ("teacher", "admin"):
        return uid, ""
    return uid, role


@teacher_tasks_bp.route("/api/tasks", methods=["GET"])
def list_student_tasks():
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    ensure_teacher_tasks_schema()
    role, user_grade = _user_role_and_grade(uid)
    grade_param = (request.args.get("grade") or "").strip()
    target_grade = grade_param if grade_param in ("7", "8", "9") else user_grade

    conn = get_db()
    try:
        if role in ("teacher", "admin") and grade_param == "all":
            rows = conn.execute(
                """
                SELECT t.*, u.fullname AS teacher_name, u.username AS teacher_username
                FROM teacher_tasks t
                LEFT JOIN users u ON u.id = t.teacher_id
                WHERE COALESCE(t.active, 1) = 1
                ORDER BY t.id DESC
                """
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT t.*, u.fullname AS teacher_name, u.username AS teacher_username
                FROM teacher_tasks t
                LEFT JOIN users u ON u.id = t.teacher_id
                WHERE COALESCE(t.active, 1) = 1 AND (t.grade = %s OR t.grade = 'all')
                ORDER BY t.id DESC
                """,
                (target_grade,),
            ).fetchall()

        sub_rows = conn.execute(
            "SELECT * FROM teacher_task_submissions WHERE user_id = %s",
            (uid,),
        ).fetchall()
        subs = {int(r["task_id"]): dict(r) for r in sub_rows}
    finally:
        conn.close()

    tasks = []
    for r in rows:
        tid = int(r["id"])
        try:
            opts = json.loads(r["options_json"] or "[]")
            if not isinstance(opts, list):
                opts = []
        except Exception:
            opts = []
        sub = _submission_public(subs.get(tid), viewer_uid=uid)
        tasks.append({
            "id": tid,
            "title": r["title"],
            "description": r["description"] or "",
            "grade": r["grade"],
            "chapter": r["chapter"] or "",
            "task_type": r["task_type"] or "study",
            "question": r["question"] or "",
            "options": opts,
            "xp_reward": int(r["xp_reward"] or 25),
            "due_date": r["due_date"] or "",
            "attachment_name": r.get("attachment_name") if isinstance(r, dict) else (r["attachment_name"] if "attachment_name" in r.keys() else ""),
            "attachment_url": (f"/api/tasks/attachment/{r['attachment_path']}" if (r.get("attachment_path") if isinstance(r, dict) else (r["attachment_path"] if "attachment_path" in r.keys() else "")) else ""),
            "teacher_name": r["teacher_name"] or r["teacher_username"] or "معلم",
            "created_at": r["created_at"],
            "submitted": bool(sub),
            "submission": sub,
        })
    return jsonify({"success": True, "tasks": tasks, "grade": target_grade})


def _int_or(value, default: int) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _submission_public(sub: dict | None, viewer_uid: int | None = None) -> dict | None:
    """شکل امنِ یک تحویل برای خروجی API (بدون مسیر دیسک)."""
    if not sub:
        return None
    status = str(sub.get("status") or SUB_STATUS_PENDING)
    if status not in SUB_STATUSES:
        status = SUB_STATUS_PENDING
    is_mcq = _int_or(sub.get("selected_index"), -1) >= 0
    returned = bool(_int_or(sub.get("resubmit_allowed"), 0)) and status != SUB_STATUS_CORRECT
    token = str(sub.get("file_token") or "")
    has_file = bool(token and sub.get("file_path"))
    return {
        "id": sub.get("id"),
        "user_id": sub.get("user_id"),
        "answer_text": sub.get("answer_text") or "",
        "selected_index": _int_or(sub.get("selected_index"), -1),
        "is_correct": bool(_int_or(sub.get("is_correct"), 0)),
        "xp_awarded": _int_or(sub.get("xp_awarded"), 0),
        "submitted_at": sub.get("submitted_at"),
        "attempt": max(1, _int_or(sub.get("attempt"), 1)),
        "status": status,
        "is_mcq": is_mcq,
        "feedback": sub.get("feedback") or "",
        "score": _int_or(sub.get("score"), -1),
        "reviewed_at": sub.get("reviewed_at"),
        "late": bool(_int_or(sub.get("late"), 0)),
        "returned": returned,
        "can_resubmit": returned,
        "has_file": has_file,
        "file_name": sub.get("file_name") or "" if has_file else "",
        "file_size": _int_or(sub.get("file_size"), 0) if has_file else 0,
        "file_url": f"/api/tasks/submission/file/{token}" if has_file else "",
        "can_view_file": bool(has_file),
    }


def _is_late(due_date: str) -> bool:
    """مهلت فقط به شکل تاریخ میلادی (yyyy-mm-dd) معتبر است؛ بعد از پایان روز مهلت = تأخیر."""
    due = str(due_date or "").strip()
    if not ISO_DATE_RE.match(due):
        return False
    return tehran_today_str() > due


def _task_grade_allows(task_grade: str, user_grade: str) -> bool:
    return str(task_grade or "all") == "all" or str(task_grade) == str(user_grade)


def _take_pending_file(conn, uid: int, task_id: int, upload_token: str) -> dict | None:
    """فایل آپلودشدهٔ همین کاربر برای همین تکلیف را به این تحویل وصل می‌کند (یک‌بار مصرف)."""
    token = str(upload_token or "").strip()
    if not token or len(token) > 80:
        return None
    row = conn.execute(
        "SELECT * FROM teacher_task_pending_files WHERE token = %s AND user_id = %s AND task_id = %s",
        (token, uid, task_id),
    ).fetchone()
    if not row:
        raise ValueError("فایل پیوست یافت نشد؛ دوباره آپلود کنید")
    conn.execute("DELETE FROM teacher_task_pending_files WHERE token = %s", (token,))
    return {
        "file_path": row["file_path"],
        "file_name": row["file_name"] or "",
        "file_size": int(row["file_size"] or 0),
        "file_token": token,
    }


def _submission_file_path(task_id: int, stored_basename: str) -> str:
    return os.path.join(_SUBMISSION_DIR, str(int(task_id)), stored_basename)


def _remove_submission_file(task_id: int, stored_basename: str) -> None:
    """حذف امنِ فایل تحویل (فقط نام‌های UUID داخل پوشهٔ همین تکلیف)."""
    name = safe_basename(stored_basename)
    if not name or not is_safe_stored_name(name):
        return
    try:
        full = _submission_file_path(task_id, name)
        if os.path.isfile(full):
            os.remove(full)
    except Exception:
        logger.debug("could not remove submission file", exc_info=True)


def _award_task_xp(uid: int, amount: int) -> None:
    if amount <= 0:
        return
    from backend.gamification import award_xp

    award_xp(uid, amount, update_streak=True)


@teacher_tasks_bp.route("/api/tasks/<int:task_id>/submit", methods=["POST"])
def submit_student_task(task_id: int):
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    ensure_teacher_tasks_schema()
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify({"success": False, "error": "درخواست نامعتبر است"}), 400
    answer_text = str(data.get("answer_text") or "").strip()[:1000]
    try:
        selected_index = int(data.get("selected_index", -1))
    except (TypeError, ValueError):
        selected_index = -1
    upload_token = str(data.get("upload_token") or "").strip()

    conn = get_db()
    try:
        task = conn.execute(
            "SELECT * FROM teacher_tasks WHERE id = %s AND COALESCE(active, 1) = 1",
            (task_id,),
        ).fetchone()
        if not task:
            return jsonify({"success": False, "error": "تکلیف یافت نشد"}), 404

        _, user_grade = _user_role_and_grade(uid)
        if not _task_grade_allows(task["grade"], user_grade):
            return jsonify({"success": False, "error": "این تکلیف برای پایهٔ دیگری تعریف شده است"}), 403

        correct_idx = int(task["correct_index"] if task["correct_index"] is not None else -1)
        if not correct_idx >= 0 and not answer_text and not upload_token:
            return jsonify({"success": False, "error": "پاسخ خالی است"}), 400
        if correct_idx >= 0 and selected_index < 0:
            return jsonify({"success": False, "error": "پاسخ خالی است"}), 400

        existing = conn.execute(
            "SELECT * FROM teacher_task_submissions WHERE task_id = %s AND user_id = %s",
            (task_id, uid),
        ).fetchone()
        resubmit = False
        if existing:
            if not _int_or(existing.get("resubmit_allowed"), 0) or str(existing.get("status") or "") == SUB_STATUS_CORRECT:
                if str(existing.get("status") or "") == SUB_STATUS_CORRECT:
                    return jsonify({"success": False, "error": "این تکلیف قبلاً تأیید شده است"}), 400
                return jsonify({"success": False, "error": "این تکلیف قبلاً ثبت شده است؛ منتظر بررسی معلم بمانید"}), 400
            resubmit = True

        file_info = _take_pending_file(conn, uid, task_id, upload_token) if upload_token else None
        if resubmit and not file_info:
            # اگر فایل جدیدی نیامده، فایل قبلی حفظ می‌شود
            file_info = {
                "file_path": existing.get("file_path") or "",
                "file_name": existing.get("file_name") or "",
                "file_size": int(existing.get("file_size") or 0),
                "file_token": existing.get("file_token") or "",
            }

        late = 1 if _is_late(task["due_date"]) else 0
        xp_reward = int(task["xp_reward"] or 25)
        if correct_idx >= 0:
            is_correct = 1 if selected_index == correct_idx else 0
            status = SUB_STATUS_CORRECT if is_correct else SUB_STATUS_WRONG
            score = 100 if is_correct else 0
            xp_total = xp_reward if is_correct else max(5, xp_reward // 4)
        else:
            is_correct = 0
            status = SUB_STATUS_REVIEW
            score = -1
            xp_total = 0
        # در ارسال دوباره فقط «اختلاف» با XP قبلاً گرفته‌شده پرداخت می‌شود
        already = _int_or(existing.get("xp_awarded"), 0) if (resubmit and existing) else 0
        xp_to_give = max(0, xp_total - already)
        old_file_path = (existing.get("file_path") or "") if (resubmit and existing and file_info
                                                             and file_info.get("file_path") != existing.get("file_path")) else ""

        now_iso = _now_iso()
        if resubmit:
            try:
                history = json.loads(existing.get("history_json") or "[]")
            except Exception:
                history = []
            if not isinstance(history, list):
                history = []
            history.append({
                "answer_text": existing.get("answer_text") or "",
                "selected_index": _int_or(existing.get("selected_index"), -1),
                "file_name": existing.get("file_name") or "",
                "status": existing.get("status") or "",
                "feedback": existing.get("feedback") or "",
                "score": _int_or(existing.get("score"), -1),
                "submitted_at": existing.get("submitted_at"),
            })
            history = history[-_MAX_HISTORY_ENTRIES:]
            cur = conn.execute(
                """
                UPDATE teacher_task_submissions
                SET answer_text = %s, selected_index = %s, is_correct = %s, status = %s, score = %s,
                    feedback = '', reviewed_at = NULL, reviewed_by = NULL, resubmit_allowed = 0,
                    late = %s, submitted_at = %s, attempt = COALESCE(attempt, 1) + 1, history_json = %s,
                    file_path = %s, file_name = %s, file_size = %s, file_token = %s,
                    xp_awarded = COALESCE(xp_awarded, 0) + %s
                WHERE id = %s AND COALESCE(resubmit_allowed, 0) = 1
                """,
                (
                    answer_text, selected_index, is_correct, status, score,
                    late, now_iso, json.dumps(history, ensure_ascii=False),
                    file_info["file_path"], file_info["file_name"], file_info["file_size"], file_info["file_token"],
                    xp_to_give,
                    existing["id"],
                ),
            )
            if not cur.rowcount:
                conn.rollback()
                return jsonify({"success": False, "error": "این پاسخ همین حالا ثبت شده است"}), 409
            if old_file_path:
                _remove_submission_file(task_id, old_file_path)
        else:
            conn.execute(
                """
                INSERT INTO teacher_task_submissions
                    (task_id, user_id, answer_text, selected_index, is_correct, xp_awarded, submitted_at,
                     status, score, late, attempt, history_json, file_path, file_name, file_size, file_token)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 1, '[]', %s, %s, %s, %s)
                """,
                (
                    task_id, uid, answer_text, selected_index, is_correct, xp_to_give, now_iso,
                    status, score, late,
                    file_info["file_path"] if file_info else "",
                    file_info["file_name"] if file_info else "",
                    file_info["file_size"] if file_info else 0,
                    file_info["file_token"] if file_info else "",
                ),
            )
        conn.commit()
    except ValueError as exc:
        try:
            conn.rollback()
        except Exception:
            pass
        return jsonify({"success": False, "error": str(exc)}), 400
    except Exception:
        logger.exception("task submit failed task=%s user=%s", task_id, uid)
        try:
            conn.rollback()
        except Exception:
            pass
        return jsonify({"success": False, "error": "ثبت پاسخ ناموفق بود؛ دوباره تلاش کنید"}), 500
    finally:
        conn.close()

    if xp_to_give > 0:
        # «فقط یک‌بار»: ردیف اول با xp_awarded علامت می‌خورد، بعد XP اعمال می‌شود؛
        # اگر اعطای XP شکست بخورد علامت برداشته می‌شود تا در بررسی بعدی دوباره داده نشود.
        try:
            _award_task_xp(uid, xp_to_give)
        except Exception:
            logger.debug("award_xp failed for task submission", exc_info=True)
            try:
                conn = get_db()
                try:
                    conn.execute(
                        "UPDATE teacher_task_submissions SET xp_awarded = xp_awarded - %s "
                        "WHERE task_id = %s AND user_id = %s",
                        (xp_to_give, task_id, uid),
                    )
                    conn.commit()
                finally:
                    conn.close()
            except Exception:
                logger.debug("xp_awarded rollback failed", exc_info=True)
            xp_to_give = 0

    attempt_out = 1
    if resubmit and existing:
        attempt_out = _int_or(existing.get("attempt"), 1) + 1
    if correct_idx >= 0:
        message = f"آفرین! +{xp_to_give} XP ثبت شد ✅" if is_correct else f"پاسخ ثبت شد (+{xp_to_give} XP برای تلاش)"
    else:
        message = "تحویل شد؛ منتظر بررسی معلم"
    return jsonify({
        "success": True,
        "is_correct": bool(is_correct),
        "correct_index": correct_idx,
        "xp_awarded": xp_to_give,
        "status": status,
        "late": bool(late),
        "pending_review": status == SUB_STATUS_REVIEW,
        "attempt": attempt_out,
        "message": message,
    })


@teacher_tasks_bp.route("/api/teacher/tasks", methods=["GET"])
def teacher_list_tasks():
    uid, role = _require_teacher_or_admin()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    if not role:
        return jsonify({"success": False, "error": "فقط معلم یا ادمین"}), 403
    ensure_teacher_tasks_schema()

    conn = get_db()
    try:
        rows = conn.execute(
            """
            SELECT t.*, u.fullname AS teacher_name, u.username AS teacher_username,
                   (SELECT COUNT(*) FROM teacher_task_submissions s WHERE s.task_id = t.id) AS submission_count,
                   (SELECT COUNT(*) FROM teacher_task_submissions s WHERE s.task_id = t.id AND s.is_correct = 1) AS correct_count,
                   (SELECT COUNT(*) FROM teacher_task_submissions s WHERE s.task_id = t.id AND COALESCE(s.status, 'pending') IN ('pending', 'needs_review')) AS pending_count
            FROM teacher_tasks t
            LEFT JOIN users u ON u.id = t.teacher_id
            WHERE COALESCE(t.active, 1) = 1
            ORDER BY t.id DESC
            """
        ).fetchall()
    finally:
        conn.close()

    out = []
    for r in rows:
        try:
            opts = json.loads(r["options_json"] or "[]")
        except Exception:
            opts = []
        out.append({
            "id": int(r["id"]),
            "teacher_id": int(r["teacher_id"]),
            "teacher_name": r["teacher_name"] or r["teacher_username"] or "معلم",
            "title": r["title"],
            "description": r["description"] or "",
            "grade": r["grade"],
            "chapter": r["chapter"] or "",
            "task_type": r["task_type"] or "study",
            "question": r["question"] or "",
            "options": opts,
            "correct_index": int(r["correct_index"] if r["correct_index"] is not None else -1),
            "xp_reward": int(r["xp_reward"] or 25),
            "due_date": r["due_date"] or "",
            "submission_count": int(r["submission_count"] or 0),
            "correct_count": int(r["correct_count"] or 0),
            "pending_count": int(r.get("pending_count") or 0) if isinstance(r, dict) else 0,
            "has_attachment": bool(r.get("attachment_path") if isinstance(r, dict) else ""),
            "attachment_name": (r.get("attachment_name") or "") if isinstance(r, dict) else "",
            "created_at": r["created_at"],
        })
    return jsonify({"success": True, "tasks": out})


@teacher_tasks_bp.route("/api/teacher/tasks", methods=["POST"])
def teacher_create_task():
    uid, role = _require_teacher_or_admin()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    if not role:
        return jsonify({"success": False, "error": "فقط معلم یا ادمین"}), 403
    ensure_teacher_tasks_schema()

    data = request.get_json(silent=True) or {}
    title = str(data.get("title") or "").strip()[:160]
    description = str(data.get("description") or "").strip()[:2000]
    grade = str(data.get("grade") or "8").strip()
    if grade not in ("7", "8", "9", "all"):
        grade = "8"
    chapter = str(data.get("chapter") or "").strip()[:120]
    task_type = str(data.get("task_type") or "study").strip().lower()
    if task_type not in ("study", "exercise", "proof"):
        task_type = "study"
    question = str(data.get("question") or "").strip()[:1000]
    raw_opts = data.get("options") or []
    options = [str(o).strip()[:300] for o in raw_opts if str(o).strip()][:6] if isinstance(raw_opts, list) else []
    try:
        correct_index = int(data.get("correct_index", -1))
    except (TypeError, ValueError):
        correct_index = -1
    if not options:
        correct_index = -1
    elif correct_index < 0 or correct_index >= len(options):
        correct_index = 0
    try:
        xp_reward = max(5, min(200, int(data.get("xp_reward") or 25)))
    except (TypeError, ValueError):
        xp_reward = 25
    due_date = str(data.get("due_date") or "").strip()[:40]
    if due_date and not ISO_DATE_RE.match(due_date):
        return jsonify({"success": False, "error": "مهلت تحویل باید به شکل تاریخ میلادی (yyyy-mm-dd) باشد"}), 400
    attachment_name = str(data.get("attachment_name") or "").strip()[:240]
    attachment_path = safe_basename(str(data.get("attachment_path") or "").strip())[:240]

    if not title:
        return jsonify({"success": False, "error": "عنوان تکلیف الزامی است"}), 400

    conn = get_db()
    try:
        attachment_size = 0
        if attachment_path:
            # مالکیت پیوست: فایل باید قبلاً توسط همین معلم/ادمین آپلود شده و هنوز به تکلیفی وصل نشده باشد
            up = conn.execute(
                "SELECT * FROM teacher_task_uploads WHERE stored_name = %s", (attachment_path,)
            ).fetchone()
            if not up or int(up["uploader_id"]) != int(uid) or up["task_id"] is not None:
                return jsonify({"success": False, "error": "فایل پیوست متعلق به حساب شما نیست یا قبلاً استفاده شده؛ دوباره آپلود کنید"}), 400
            attachment_size = int(up["size_bytes"] or 0)

        insert_sql = """
            INSERT INTO teacher_tasks
                (teacher_id, title, description, grade, chapter, task_type, question, options_json, correct_index, xp_reward, due_date, attachment_name, attachment_path, attachment_owner, attachment_size, active, created_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 1, %s)
            """
        if not getattr(conn, "_is_sqlite", False):
            insert_sql += " RETURNING id"
        cur = conn.execute(
            insert_sql,
            (
                uid, title, description, grade, chapter, task_type,
                question, json.dumps(options, ensure_ascii=False),
                correct_index, xp_reward, due_date, attachment_name, attachment_path, uid, attachment_size, _now_iso(),
            ),
        )
        new_task_id = get_insert_id(cur, conn)
        if attachment_path and new_task_id is not None:
            conn.execute("UPDATE teacher_task_uploads SET task_id = %s WHERE stored_name = %s", (new_task_id, attachment_path))
        conn.commit()
    finally:
        conn.close()

    return jsonify({"success": True, "message": "تکلیف با موفقیت ایجاد و برای دانش‌آموزان ارسال شد ✅"})


@teacher_tasks_bp.route("/api/teacher/tasks/<int:task_id>", methods=["DELETE"])
def teacher_delete_task(task_id: int):
    uid, role = _require_teacher_or_admin()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    if not role:
        return jsonify({"success": False, "error": "فقط معلم یا ادمین"}), 403
    ensure_teacher_tasks_schema()

    conn = get_db()
    try:
        if role == "admin":
            conn.execute("UPDATE teacher_tasks SET active = 0 WHERE id = %s", (task_id,))
        else:
            conn.execute("UPDATE teacher_tasks SET active = 0 WHERE id = %s AND teacher_id = %s", (task_id, uid))
        conn.commit()
    finally:
        conn.close()
    return jsonify({"success": True, "message": "تکلیف حذف شد."})


@teacher_tasks_bp.route("/api/teacher/tasks/<int:task_id>/submissions", methods=["GET"])
def teacher_task_submissions(task_id: int):
    uid, role = _require_teacher_or_admin()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    if not role:
        return jsonify({"success": False, "error": "فقط معلم یا ادمین"}), 403
    ensure_teacher_tasks_schema()

    conn = get_db()
    try:
        rows = conn.execute(
            """
            SELECT s.*, u.fullname, u.username, u.grade
            FROM teacher_task_submissions s
            JOIN users u ON u.id = s.user_id
            WHERE s.task_id = %s
            ORDER BY s.submitted_at DESC
            """,
            (task_id,),
        ).fetchall()
    finally:
        conn.close()
    out = []
    for r in rows:
        item = dict(r)
        fname = item.pop("file_path", "")
        item["file_path"] = None
        token = str(item.get("file_token") or "")
        item["has_file"] = bool(token and fname)
        item["file_url"] = f"/api/tasks/submission/file/{token}" if (token and fname) else ""
        try:
            hist = json.loads(item.get("history_json") or "[]")
        except Exception:
            hist = []
        item["history"] = hist if isinstance(hist, list) else []
        item["late"] = bool(_int_or(item.get("late"), 0))
        item["returned"] = bool(_int_or(item.get("resubmit_allowed"), 0))
    return jsonify({"success": True, "submissions": out})


def _require_task_owner(task_id: int):
    """(uid, role, task) — معلم باید سازندهٔ تکلیف باشد؛ ادمین به همهٔ تکلیف‌ها دسترسی دارد."""
    uid, role = _require_teacher_or_admin()
    if not uid:
        return None, "", None, (jsonify({"success": False, "error": "نشست لازم است"}), 401)
    if not role:
        return None, "", None, (jsonify({"success": False, "error": "فقط معلم یا ادمین"}), 403)
    conn = get_db()
    try:
        task = conn.execute("SELECT * FROM teacher_tasks WHERE id = %s", (task_id,)).fetchone()
    finally:
        conn.close()
    if not task:
        return None, "", None, (jsonify({"success": False, "error": "تکلیف یافت نشد"}), 404)
    if role != "admin" and int(task["teacher_id"]) != int(uid):
        return None, "", None, (jsonify({"success": False, "error": "فقط سازندهٔ تکلیف یا ادمین می‌تواند بررسی کند"}), 403)
    return uid, role, task, None


def _log_review(uid: int, action: str, task_id: int, detail: str) -> None:
    try:
        from backend.admin_security import log_admin_action

        log_admin_action(uid, action, f"task={task_id}", detail, ip=request.remote_addr or "")
    except Exception:
        logger.debug("review audit log failed", exc_info=True)


@teacher_tasks_bp.route("/api/teacher/tasks/<int:task_id>/review", methods=["POST"])
def teacher_review_submission(task_id: int):
    """بررسی تحویل دانش‌آموز: correct / wrong / needs_review + نمره و بازخورد.

    XP فقط یک‌بار پرداخت می‌شود (شرط اتمیِ «xp_awarded = 0» در همان UPDATE).
    """
    uid, role, task, err = _require_task_owner(task_id)
    if err:
        return err
    ensure_teacher_tasks_schema()
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify({"success": False, "error": "درخواست نامعتبر است"}), 400
    target_uid = _int_or(data.get("user_id"), 0)
    if target_uid <= 0:
        return jsonify({"success": False, "error": "شناسهٔ دانش‌آموز الزامی است"}), 400
    status = str(data.get("status") or "").strip().lower()
    if status not in (SUB_STATUS_CORRECT, SUB_STATUS_WRONG, SUB_STATUS_REVIEW):
        return jsonify({"success": False, "error": "وضعیت نامعتبر است (درست / غلط / نیازمند بررسی)"}), 400
    feedback = str(data.get("feedback") or "").strip()[:1000]
    score = _int_or(data.get("score"), -1)
    if score != -1 and not (0 <= score <= 100):
        return jsonify({"success": False, "error": "نمره باید بین ۰ تا ۱۰۰ باشد"}), 400
    if status == SUB_STATUS_REVIEW:
        score = -1

    xp_reward = int(task["xp_reward"] or 25)
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT * FROM teacher_task_submissions WHERE task_id = %s AND user_id = %s",
            (task_id, target_uid),
        ).fetchone()
        if not row:
            return jsonify({"success": False, "error": "تحویلی برای این دانش‌آموز ثبت نشده است"}), 404

        already = _int_or(row.get("xp_awarded"), 0)
        xp_total = 0
        if status == SUB_STATUS_CORRECT:
            xp_total = xp_reward if score < 0 else max(5, round(xp_reward * score / 100))
        elif status == SUB_STATUS_WRONG:
            xp_total = max(5, xp_reward // 4)
        # اگر قبلاً XP تلاش گرفته و حالا «درست» می‌شود، فقط اختلاف پرداخت می‌شود
        xp_add = max(0, xp_total - already)
        reviewed_at = _now_iso()
        cur = conn.execute(
            """
            UPDATE teacher_task_submissions
            SET status = %s, score = %s, feedback = %s, reviewed_at = %s, reviewed_by = %s,
                resubmit_allowed = 0, is_correct = %s,
                xp_awarded = COALESCE(xp_awarded, 0) + %s
            WHERE id = %s AND COALESCE(xp_awarded, 0) = %s AND COALESCE(resubmit_allowed, 0) = 0
            """,
            (
                status, score, feedback, reviewed_at, uid,
                1 if status == SUB_STATUS_CORRECT else 0,
                xp_add, row["id"], already,
            ),
        )
        if not cur.rowcount:
            conn.rollback()
            return jsonify({"success": False, "error": "این تحویل همین حالا توسط دیگری بررسی شد؛ صفحه را تازه کنید"}), 409
        conn.commit()
    finally:
        conn.close()

    if xp_add > 0:
        try:
            _award_task_xp(target_uid, xp_add)
        except Exception:
            logger.exception("review award_xp failed task=%s user=%s", task_id, target_uid)
            try:
                conn = get_db()
                try:
                    conn.execute(
                        "UPDATE teacher_task_submissions SET xp_awarded = xp_awarded - %s WHERE id = %s",
                        (xp_add, row["id"]),
                    )
                    conn.commit()
                finally:
                    conn.close()
            except Exception:
                logger.debug("review xp_awarded rollback failed", exc_info=True)
            xp_add = 0
    _log_review(uid, "review_task", task_id, f"user={target_uid} status={status} score={score} xp={xp_add}")
    labels = {SUB_STATUS_CORRECT: "درست", SUB_STATUS_WRONG: "غلط", SUB_STATUS_REVIEW: "نیازمند بررسی"}
    msg = f"بررسی ثبت شد ({labels[status]})" + (f" — +{xp_add} XP" if xp_add > 0 else "")
    return jsonify({"success": True, "message": msg, "status": status, "xp_awarded": xp_add, "score": score})


@teacher_tasks_bp.route("/api/teacher/tasks/<int:task_id>/return", methods=["POST"])
def teacher_return_submission(task_id: int):
    """برگرداندن تحویل برای اصلاح: وضعیت needs_review + اجازهٔ ارسال دوباره."""
    uid, role, task, err = _require_task_owner(task_id)
    if err:
        return err
    ensure_teacher_tasks_schema()
    data = request.get_json(silent=True) or {}
    if not isinstance(data, dict):
        return jsonify({"success": False, "error": "درخواست نامعتبر است"}), 400
    target_uid = _int_or(data.get("user_id"), 0)
    if target_uid <= 0:
        return jsonify({"success": False, "error": "شناسهٔ دانش‌آموز الزامی است"}), 400
    feedback = str(data.get("feedback") or "").strip()[:1000]

    conn = get_db()
    try:
        row = conn.execute(
            "SELECT * FROM teacher_task_submissions WHERE task_id = %s AND user_id = %s",
            (task_id, target_uid),
        ).fetchone()
        if not row:
            return jsonify({"success": False, "error": "تحویلی برای این دانش‌آموز ثبت نشده است"}), 404
        if str(row.get("status") or "") == SUB_STATUS_CORRECT:
            return jsonify({"success": False, "error": "تکلیف تأییدشده را نمی‌توان برای اصلاح برگرداند"}), 400
        cur = conn.execute(
            """
            UPDATE teacher_task_submissions
            SET status = %s, feedback = %s, reviewed_at = %s, reviewed_by = %s, resubmit_allowed = 1, score = -1
            WHERE id = %s
            """,
            (SUB_STATUS_REVIEW, feedback, _now_iso(), uid, row["id"]),
        )
        conn.commit()
    finally:
        conn.close()
    _log_review(uid, "return_task", task_id, f"user={target_uid}")
    return jsonify({"success": True, "message": "تحویل برای اصلاح به دانش‌آموز برگردانده شد"})


@teacher_tasks_bp.route("/api/teacher/students", methods=["GET"])
def teacher_list_students():
    uid, role = _require_teacher_or_admin()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    if not role:
        return jsonify({"success": False, "error": "فقط معلم یا ادمین"}), 403
    ensure_teacher_tasks_schema()

    grade_filter = (request.args.get("grade") or "").strip()
    conn = get_db()
    try:
        if grade_filter in ("7", "8", "9"):
            rows = conn.execute(
                """
                SELECT u.id, u.fullname, u.username, u.grade, COALESCE(u.xp, 0) AS xp,
                       (SELECT COUNT(*) FROM teacher_task_submissions s WHERE s.user_id = u.id) AS tasks_done
                FROM users u
                WHERE COALESCE(u.role, 'user') = 'user' AND u.grade = %s
                ORDER BY COALESCE(u.xp, 0) DESC
                LIMIT 100
                """,
                (grade_filter,),
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT u.id, u.fullname, u.username, u.grade, COALESCE(u.xp, 0) AS xp,
                       (SELECT COUNT(*) FROM teacher_task_submissions s WHERE s.user_id = u.id) AS tasks_done
                FROM users u
                WHERE COALESCE(u.role, 'user') = 'user'
                ORDER BY COALESCE(u.xp, 0) DESC
                LIMIT 100
                """
            ).fetchall()
    finally:
        conn.close()
    return jsonify({"success": True, "students": [dict(r) for r in rows]})


@teacher_tasks_bp.route("/api/teacher/users/role", methods=["POST"])
def teacher_set_user_role():
    """تغییر نقش کاربر (دانش‌آموز / معلم / ادمین) از پنل معلم یا ادمین."""
    uid, role = _require_teacher_or_admin()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    if role != "admin":
        return jsonify({"success": False, "error": "تغییر نقش فقط توسط ادمین مجاز است"}), 403
    data = request.json or {}
    target_id = int(data.get("user_id") or 0)
    new_role = str(data.get("role") or "user").strip().lower()
    if not target_id or new_role not in ("user", "teacher", "admin"):
        return jsonify({"success": False, "error": "پارامترهای نقش نامعتبر است"}), 400
    conn = get_db()
    try:
        conn.execute("UPDATE users SET role = %s WHERE id = %s", (new_role, target_id))
        conn.commit()
    finally:
        conn.close()
    try:  # R5: role changes are security events — audit them
        from backend.admin_security import log_admin_action
        from backend.rate_limit import client_ip

        log_admin_action(uid, "role_change", target=f"user#{target_id}",
                         detail=f"role={new_role}", ip=client_ip())
    except Exception:
        pass
    return jsonify({"success": True, "user_id": target_id, "role": new_role, "message": "نقش کاربر به‌روزرسانی شد."})


@teacher_tasks_bp.route("/api/teacher/tasks/upload", methods=["POST"])
def teacher_upload_task_file():
    """آپلود پیوست تکلیف معلم: حداکثر ۱۰ مگابایت، فهرست پسوند مجاز، بررسی امضای تصویر، نام ذخیره‌سازی UUID."""
    uid, role = _require_teacher_or_admin()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    if not role:
        return jsonify({"success": False, "error": "فقط معلم یا ادمین"}), 403
    ensure_teacher_tasks_schema()
    err = _reject_oversized_request(TEACHER_UPLOAD_MAX_BYTES)
    if err:
        return err
    try:
        data, ext, display = read_upload(
            request.files.get("file"), max_bytes=TEACHER_UPLOAD_MAX_BYTES, label="فایل پیوست"
        )
    except UploadError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400

    os.makedirs(_ATTACH_DIR, exist_ok=True)
    stored_name = storage_basename(ext)
    dest = os.path.join(_ATTACH_DIR, stored_name)
    with open(dest, "wb") as out:
        out.write(data)

    orig_name = str(request.files["file"].filename or "").strip()[:200] or display
    conn = get_db()
    try:
        conn.execute(
            """
            INSERT INTO teacher_task_uploads (uploader_id, stored_name, orig_name, size_bytes, task_id, created_at)
            VALUES (%s, %s, %s, %s, NULL, %s)
            """,
            (uid, stored_name, orig_name, len(data), _now_iso()),
        )
        conn.commit()
    except Exception:
        logger.exception("teacher upload registry failed")
        try:
            os.remove(dest)
        except Exception:
            pass
        return jsonify({"success": False, "error": "ثبت فایل ناموفق بود؛ دوباره تلاش کنید"}), 500
    finally:
        conn.close()
    return jsonify({
        "success": True,
        "attachment_name": orig_name,
        "attachment_path": stored_name,
        "attachment_url": f"/api/tasks/attachment/{stored_name}",
        "size_bytes": len(data),
    })


def _reject_oversized_request(max_bytes: int):
    cl = request.content_length
    if cl is not None and cl > max_bytes + 1024 * 1024:
        return jsonify({"success": False, "error": _size_msg(max_bytes)}), 413
    return None


def _size_msg(max_bytes: int) -> str:
    mb = int(round(max_bytes / (1024 * 1024)))
    return f"حجم فایل بیش از حد مجاز است (حداکثر {mb} مگابایت)"


def _can_read_teacher_attachment(conn, uid: int, role: str, user_grade: str, stored_name: str) -> bool:
    """پیوست معلم: معلم/ادمین، یا دانش‌آموزِ هم‌پایهٔ تکلیف (تکلیف «همه پایه‌ها» برای همه)."""
    if role in ("teacher", "admin"):
        return True
    task = conn.execute(
        "SELECT grade FROM teacher_tasks WHERE attachment_path = %s ORDER BY id DESC LIMIT 1",
        (stored_name,),
    ).fetchone()
    if not task:
        return False  # فایل بدون تکلیف (هنوز وصل نشده یا قدیمی) فقط برای معلم/ادمین
    return _task_grade_allows(task["grade"], user_grade)


def _no_store_headers(resp):
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["Cache-Control"] = "private, no-store"
    resp.headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'; sandbox"
    return resp


@teacher_tasks_bp.route("/api/tasks/attachment/<path:filename>", methods=["GET"])
def serve_task_attachment(filename: str):
    """سرو فایل پیوست تکلیف معلم — فقط با نشست و برای معلم/ادمین یا دانش‌آموز هم‌پایهٔ تکلیف."""
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "برای مشاهدهٔ فایل وارد حساب کاربری شوید"}), 401
    safe = safe_basename(filename)
    if not safe or not (is_safe_stored_name(safe) or is_legacy_stored_name(safe)):
        return jsonify({"success": False, "error": "فایل یافت نشد"}), 404
    full = os.path.realpath(os.path.join(_ATTACH_DIR, safe))
    if not full.startswith(os.path.realpath(_ATTACH_DIR) + os.sep) or not os.path.isfile(full):
        return jsonify({"success": False, "error": "فایل یافت نشد"}), 404

    role, user_grade = _user_role_and_grade(uid)
    conn = get_db()
    try:
        allowed = _can_read_teacher_attachment(conn, uid, role, user_grade, safe)
        up = conn.execute("SELECT orig_name FROM teacher_task_uploads WHERE stored_name = %s", (safe,)).fetchone()
    finally:
        conn.close()
    if not allowed:
        return jsonify({"success": False, "error": "این فایل برای پایهٔ شما قابل مشاهده نیست"}), 403

    display = (up["orig_name"] if up else "") or (safe.split("_", 1)[1] if is_legacy_stored_name(safe) and "_" in safe else "")
    return _no_store_headers(build_file_response(full, safe, display))


@teacher_tasks_bp.route("/api/tasks/<int:task_id>/submission/upload", methods=["POST"])
def student_upload_submission_file(task_id: int):
    """آپلود فایل تحویل دانش‌آموز (حداکثر ۵ مگابایت) — نتیجه یک upload_token است که هنگام ثبت پاسخ فرستاده می‌شود."""
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    ensure_teacher_tasks_schema()
    err = _reject_oversized_request(STUDENT_UPLOAD_MAX_BYTES)
    if err:
        return err
    try:
        data, ext, display = read_upload(
            request.files.get("file"), max_bytes=STUDENT_UPLOAD_MAX_BYTES, label="فایل تحویل"
        )
    except UploadError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400

    conn = get_db()
    try:
        task = conn.execute(
            "SELECT id, grade FROM teacher_tasks WHERE id = %s AND COALESCE(active, 1) = 1", (task_id,)
        ).fetchone()
        if not task:
            return jsonify({"success": False, "error": "تکلیف یافت نشد"}), 404
        _, user_grade = _user_role_and_grade(uid)
        if not _task_grade_allows(task["grade"], user_grade):
            return jsonify({"success": False, "error": "این تکلیف برای پایهٔ دیگری تعریف شده است"}), 403
        existing = conn.execute(
            "SELECT status, resubmit_allowed FROM teacher_task_submissions WHERE task_id = %s AND user_id = %s",
            (task_id, uid),
        ).fetchone()
        if existing and (str(existing["status"] or "") == SUB_STATUS_CORRECT or not _int_or(existing["resubmit_allowed"], 0)):
            return jsonify({"success": False, "error": "برای این تکلیف امکان ارسال فایل جدید نیست"}), 400
    finally:
        conn.close()

    import secrets

    token = secrets.token_urlsafe(24)
    stored_name = storage_basename(ext)
    task_dir = os.path.join(_SUBMISSION_DIR, str(task_id))
    os.makedirs(task_dir, exist_ok=True)
    dest = _submission_file_path(task_id, stored_name)
    with open(dest, "wb") as out:
        out.write(data)

    conn = get_db()
    try:
        # فایل‌های آپلودشده‌ای که ۲۴ ساعت به تحویلی وصل نشده‌اند پاک می‌شوند
        cutoff = (datetime.now(timezone.utc) - timedelta(seconds=_PENDING_UPLOAD_TTL_SEC)).replace(microsecond=0).isoformat()
        stale = conn.execute("SELECT token, task_id, file_path FROM teacher_task_pending_files WHERE created_at < %s", (cutoff,)).fetchall()
        for s in stale:
            _remove_submission_file(s["task_id"], s["file_path"])
            conn.execute("DELETE FROM teacher_task_pending_files WHERE token = %s", (s["token"],))
        conn.execute(
            """
            INSERT INTO teacher_task_pending_files (token, task_id, user_id, file_path, file_name, file_size, created_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            """,
            (token, task_id, uid, stored_name, display, len(data), _now_iso()),
        )
        conn.commit()
    except Exception:
        logger.exception("student submission upload failed")
        try:
            os.remove(dest)
        except Exception:
            pass
        return jsonify({"success": False, "error": "ثبت فایل ناموفق بود؛ دوباره تلاش کنید"}), 500
    finally:
        conn.close()
    return jsonify({
        "success": True,
        "upload_token": token,
        "file_name": display,
        "size_bytes": len(data),
        "message": "فایل پیوست شد؛ حالا پاسخ را ثبت کنید",
    })


@teacher_tasks_bp.route("/api/tasks/submission/file/<token>", methods=["GET"])
def serve_submission_file(token: str):
    """فایل تحویل: فقط خودِ دانش‌آموز، معلم یا ادمین (توکن غیرقابل حدس در مسیر)."""
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    token = str(token or "").strip()
    if not token or len(token) > 80:
        return jsonify({"success": False, "error": "فایل یافت نشد"}), 404
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT task_id, user_id, file_path, file_name FROM teacher_task_submissions WHERE file_token = %s",
            (token,),
        ).fetchone()
        role, _ = _user_role_and_grade(uid)
    finally:
        conn.close()
    if not row or not row["file_path"]:
        return jsonify({"success": False, "error": "فایل یافت نشد"}), 404
    if int(row["user_id"]) != int(uid) and role not in ("teacher", "admin"):
        return jsonify({"success": False, "error": "این فایل برای شما قابل مشاهده نیست"}), 403
    name = safe_basename(row["file_path"])
    if not is_safe_stored_name(name):
        return jsonify({"success": False, "error": "فایل یافت نشد"}), 404
    full = _submission_file_path(row["task_id"], name)
    if not os.path.isfile(full):
        return jsonify({"success": False, "error": "فایل یافت نشد"}), 404
    return _no_store_headers(build_file_response(full, name, row["file_name"] or ""))


@teacher_tasks_bp.route("/api/teacher/tasks/ai-generate", methods=["POST"])
def teacher_ai_generate_task():
    """تولید هوشمند تکلیف و پرسش استاندارد توسط Gemini واحد برنامه با فالبک قطعی."""
    uid, role = _require_teacher_or_admin()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    if not role:
        return jsonify({"success": False, "error": "فقط معلم یا ادمین"}), 403

    data = request.json or {}
    grade = str(data.get("grade") or "8").strip()
    if grade not in ("7", "8", "9", "all"):
        grade = "8"
    task_type = str(data.get("task_type") or "exercise").strip()
    if task_type not in ("study", "exercise", "proof"):
        task_type = "exercise"
    chapter = str(data.get("chapter") or "").strip()
    topic_hint = str(data.get("topic_hint") or "").strip()

    fallback_bank = {
        "7": {
            "title": f"تمرین هدفمند پایه هفتم — {chapter or 'عددهای صحیح و جبر'}",
            "description": "ابتدا خلاصهٔ درسنامه را مرور کنید و سپس مراحل حل را با دقت بنویسید.",
            "chapter": chapter or "فصل ۲ — عددهای صحیح",
            "question": "حاصل عبارت (-۱۲) + (+۷) - (-۵) کدام است؟",
            "options": ["۰", "-۱۰", "+۱۰", "-۲۴"],
            "correct_index": 0,
            "xp_reward": 30,
        },
        "8": {
            "title": f"تمرین و کاوش پایه هشتم — {chapter or 'قضیهٔ فیثاغورس و مثلث'}",
            "description": "رابطهٔ بین اضلاع مثلث قائم‌الزاویه را بررسی کنید و پاسخ را انتخاب نمایید.",
            "chapter": chapter or "فصل ۶ — مثلث",
            "question": "در مثلث قائم‌الزاویه با دو ضلع قائمه ۶ و ۸ سانتی‌متر، طول وتر چند سانتی‌متر است؟",
            "options": ["۱۰ سانتی‌متر", "۱۲ سانتی‌متر", "۱۴ سانتی‌متر", "۴۸ سانتی‌متر"],
            "correct_index": 0,
            "xp_reward": 35,
        },
        "9": {
            "title": f"تمرین و اثبات پایه نهم — {chapter or 'عددهای حقیقی و هندسه'}",
            "description": "با استفاده از قوانین رادیکال‌ها و اتحادها مسئلهٔ زیر را حل کنید.",
            "chapter": chapter or "فصل ۴ — توان و ریشه",
            "question": "حاصل ساده‌شدهٔ √۵۰ + √۱۸ کدام است؟",
            "options": ["۸√۲", "√۶۸", "۴√۲", "۱۶√۲"],
            "correct_index": 0,
            "xp_reward": 40,
        },
    }
    fb = dict(fallback_bank.get(grade if grade in ("7", "8", "9") else "8"))
    if topic_hint:
        fb["title"] = f"{topic_hint} (پایه {grade})"

    try:
        from backend.chat_ai import _ai_chat
        prompt = (
            "فقط یک شیء JSON معتبر (بدون توضیح اضافه و بدون markdown) برای تعریف یک تکلیف ریاضی مدرسه ایران بساز.\n"
            f"پایه: {grade} | نوع: {task_type} | فصل: {chapter or 'تعیین‌شده توسط تو'} | موضوع: {topic_hint or 'متناسب با کتاب درسی'}\n"
            "کلیدهای JSON دقیقاً این‌ها باشند:\n"
            '{"title":"...", "description":"...", "chapter":"...", "question":"...", '
            '"options":["گزینه۱","گزینه۲","گزینه۳","گزینه۴"], "correct_index":0, "xp_reward":35, '
            '"solution_check":"حل کوتاه و بررسی جواب درست"}\n'
            "قبل از خروجی، سؤال را خودت حل کن و مطمئن شو دقیقاً یک گزینه درست است و "
            "correct_index به همان گزینه اشاره می‌کند؛ گزینه‌ها متمایز و هم‌سطح باشند."
        )
        raw, err, model_used = _ai_chat(
            [
                {"role": "system", "content": "تو دستیار طراحی تکلیف ریاضی پایه‌های هفتم تا نهم هستی. خروجی فقط JSON معتبر باشد."},
                {"role": "user", "content": prompt},
            ],
            timeout=25,
            retries=1,
            max_tokens=900,
            feature="quiz_gen",
            json_schema={
                "type": "OBJECT",
                "properties": {
                    "title": {"type": "STRING"},
                    "description": {"type": "STRING"},
                    "chapter": {"type": "STRING"},
                    "question": {"type": "STRING"},
                    "options": {"type": "ARRAY", "items": {"type": "STRING"}},
                    "correct_index": {"type": "INTEGER"},
                    "xp_reward": {"type": "INTEGER"},
                    "solution_check": {"type": "STRING"},
                },
                "required": ["title", "description", "chapter", "question",
                             "options", "correct_index", "xp_reward", "solution_check"],
            },
        )
        if not err and raw:
            txt = raw.strip()
            if "```" in txt:
                txt = txt.split("```")[1]
                if txt.startswith("json"):
                    txt = txt[4:]
            start = txt.find("{")
            end = txt.rfind("}")
            if start >= 0 and end > start:
                parsed = json.loads(txt[start : end + 1])
                opts = parsed.get("options") if isinstance(parsed, dict) and isinstance(parsed.get("options"), list) else []
                opts = [str(o).strip() for o in opts if str(o).strip()]
                try:
                    ci = int(parsed.get("correct_index"))
                except (TypeError, ValueError, AttributeError):
                    ci = -1
                # اعتبارسنجی سخت: ۴ گزینهٔ متمایز + شاخص معتبر + نبود برابری غلط (sympy)
                valid = (
                    isinstance(parsed, dict) and parsed.get("title") and parsed.get("question")
                    and len(opts) == 4 and len(set(opts)) == 4 and 0 <= ci <= 3
                )
                if valid:
                    try:
                        from backend.ai_tutor import _steps_have_false_equality
                        if _steps_have_false_equality([str(parsed.get("solution_check") or "")]):
                            valid = False
                    except Exception:
                        pass
                if valid:
                    return jsonify({
                        "success": True,
                        "source": "ai",
                        "model": model_used,
                        "task": {
                            "title": str(parsed.get("title") or fb["title"])[:140],
                            "description": str(parsed.get("description") or fb["description"])[:600],
                            "chapter": str(parsed.get("chapter") or fb["chapter"])[:100],
                            "question": str(parsed.get("question") or fb["question"])[:600],
                            "options": opts,
                            "correct_index": ci,
                            "xp_reward": max(5, min(200, int(parsed.get("xp_reward") or 35))),
                        },
                    })
    except Exception:
        logger.debug("AI task generation fell back to deterministic template", exc_info=True)

    return jsonify({"success": True, "source": "fallback", "model": "", "task": fb})
