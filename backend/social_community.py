"""Social & Community features: Admin Announcements, 1v1 Duels, Friendly Chat.

همهٔ قابلیت‌ها از پنل مدیریت قابل فعال/غیرفعال‌سازی و نظارت هستند.
سازگار با SQLite و PostgreSQL از طریق get_serial_primary_key(conn).
"""
from __future__ import annotations

import json
import logging
import random
import re
import threading
from datetime import datetime, timedelta, timezone

from flask import Blueprint, jsonify, request

from backend.admin_security import log_admin_action
from backend.auth_session import current_user_id
from backend.database import _ensure_column_exists, get_admin_username, get_db, get_serial_primary_key, get_upsert_query

logger = logging.getLogger("app.social_community")

social_bp = Blueprint("social_community", __name__)

_SCHEMA_READY = False
LETTERS = ("الف", "ب", "ج", "د")

FALLBACK_DUEL_QUESTIONS_BY_GRADE: dict[str, list[dict]] = {
    "7": [
        {"text": "حاصل −۱۲ + ۱۷ کدام است؟", "options": ["الف) ۵", "ب) −۵", "ج) ۲۹", "د) −۲۹"], "correct_index": 0},
        {"text": "بزرگ‌ترین شمارندهٔ مشترک (ب.م.م) دو عدد ۲۴ و ۳۶ کدام است؟", "options": ["الف) ۶", "ب) ۱۲", "ج) ۱۸", "د) ۷۲"], "correct_index": 1},
        {"text": "مجموع زاویه‌های داخلی یک مثلث چند درجه است؟", "options": ["الف) ۹۰", "ب) ۱۸۰", "ج) ۳۶۰", "د) ۲۷۰"], "correct_index": 1},
        {"text": "اگر ۳x − ۵ = ۱۰ باشد، مقدار x کدام است؟", "options": ["الف) ۵", "ب) ۳", "ج) ۱۵", "د) ۲"], "correct_index": 0},
        {"text": "مساحت مثلثی با قاعدهٔ ۱۰ و ارتفاع ۶ کدام است؟", "options": ["الف) ۶۰", "ب) ۳۰", "ج) ۱۶", "د) ۲۰"], "correct_index": 1},
        {"text": "حاصل (−۳) × (−۴) + (−۲) کدام است؟", "options": ["الف) ۱۰", "ب) ۱۴", "ج) −۱۴", "د) −۱۰"], "correct_index": 0},
    ],
    "8": [
        {"text": "اگر ۲x − ۵ = ۱۱ باشد، مقدار x کدام است؟", "options": ["الف) ۳", "ب) ۸", "ج) ۶", "د) ۱۶"], "correct_index": 1},
        {"text": "مجموع زاویه‌های داخلی یک پنج‌ضلعی چند درجه است؟", "options": ["الف) ۳۶۰", "ب) ۵۴۰", "ج) ۷۲۰", "د) ۱۸۰"], "correct_index": 1},
        {"text": "در مثلث قائم‌الزاویه با اضلاع قائمهٔ ۶ و ۸، طول وتر کدام است؟", "options": ["الف) ۱۰", "ب) ۱۴", "ج) ۴۸", "د) ۱۲"], "correct_index": 0},
        {"text": "مقدار √۱۴۴ + √۲۵ کدام است؟", "options": ["الف) ۱۷", "ب) ۱۳", "ج) ۱۹", "د) ۱۶۹"], "correct_index": 0},
        {"text": "احتمال آمدن عدد زوج در پرتاب یک تاس سالم کدام است؟", "options": ["الف) ۱/۶", "ب) ۱/۳", "ج) ۱/۲", "د) ۲/۳"], "correct_index": 2},
        {"text": "اندازهٔ هر زاویهٔ خارجی یک شش‌ضلعی منتظم چند درجه است؟", "options": ["الف) ۶۰", "ب) ۱۲۰", "ج) ۹۰", "د) ۴۵"], "correct_index": 0},
    ],
    "9": [
        {"text": "حاصل (x + ۳)² کدام است؟", "options": ["الف) x² + ۹", "ب) x² + ۳x + ۹", "ج) x² + ۶x + ۹", "د) ۲x + ۶"], "correct_index": 2},
        {"text": "تعداد زیرمجموعه‌های یک مجموعهٔ ۴ عضوی کدام است؟", "options": ["الف) ۸", "ب) ۱۲", "ج) ۱۶", "د) ۳۲"], "correct_index": 2},
        {"text": "شیب خط به معادلهٔ y = ۳x − ۷ کدام است؟", "options": ["الف) −۷", "ب) ۳", "ج) ۷", "د) −۳"], "correct_index": 1},
        {"text": "اگر x² − ۲۵ = ۰ باشد، ریشه‌های معادله کدام‌اند؟", "options": ["الف) ۵ فقط", "ب) ۵ و −۵", "ج) ۲۵ و −۲۵", "د) ۰ و ۵"], "correct_index": 1},
        {"text": "حاصل √۵۰ − √۱۸ کدام است؟", "options": ["الف) √۳۲", "ب) ۲√۲", "ج) ۸√۲", "د) ۴"], "correct_index": 1},
        {"text": "در تالس، اگر نسبت اضلاع دو مثلث متشابه ۲ به ۳ باشد، نسبت مساحت آن‌ها کدام است؟", "options": ["الف) ۲ به ۳", "ب) ۴ به ۹", "ج) ۴ به ۶", "د) ۸ به ۲۷"], "correct_index": 1},
    ],
}
FALLBACK_DUEL_QUESTIONS = FALLBACK_DUEL_QUESTIONS_BY_GRADE["8"]


def ensure_social_schema() -> None:
    global _SCHEMA_READY
    if _SCHEMA_READY:
        return
    conn = get_db()
    try:
        pk = get_serial_primary_key(conn)
        conn.execute(
            f"""
            CREATE TABLE IF NOT EXISTS announcements (
                id {pk},
                author_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                body TEXT NOT NULL,
                level TEXT DEFAULT 'info',
                pinned INTEGER DEFAULT 1,
                active INTEGER DEFAULT 1,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute(
            f"""
            CREATE TABLE IF NOT EXISTS duels (
                id {pk},
                grade TEXT NOT NULL,
                title TEXT DEFAULT 'دوئل ریاضی ۱ به ۱',
                creator_id INTEGER NOT NULL,
                opponent_id INTEGER,
                status TEXT DEFAULT 'open',
                questions_json TEXT NOT NULL,
                creator_answers_json TEXT DEFAULT '[]',
                opponent_answers_json TEXT DEFAULT '[]',
                creator_score INTEGER,
                opponent_score INTEGER,
                winner_id INTEGER,
                created_at TEXT NOT NULL,
                finished_at TEXT
            )
            """
        )
        conn.execute(
            f"""
            CREATE TABLE IF NOT EXISTS friend_messages (
                id {pk},
                user_id INTEGER NOT NULL,
                grade TEXT DEFAULT 'all',
                message TEXT NOT NULL,
                deleted INTEGER DEFAULT 0,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS ix_duels_status ON duels(status, grade)")
        conn.execute("CREATE INDEX IF NOT EXISTS ix_friend_msg_created ON friend_messages(deleted, id)")
        # نظارت معلم: جدول گزارش‌های دانش‌آموزان + زمان خاموش‌بودن کاربر
        conn.execute(
            f"""
            CREATE TABLE IF NOT EXISTS social_reports (
                id {pk},
                message_id INTEGER NOT NULL,
                reporter_id INTEGER NOT NULL,
                reason TEXT DEFAULT '',
                created_at TEXT NOT NULL
            )
            """
        )
        try:
            conn.execute(
                "CREATE UNIQUE INDEX IF NOT EXISTS ux_social_reports ON social_reports(message_id, reporter_id)"
            )
        except Exception:
            logger.debug("ux_social_reports exists", exc_info=True)
        _ensure_column_exists(conn, "users", "social_muted_until", "TEXT")
        conn.commit()
        _SCHEMA_READY = True
    except Exception:
        logger.exception("ensure_social_schema failed")
        try:
            conn.rollback()
        except Exception:
            pass
    finally:
        conn.close()


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _get_flag(key: str, default: bool = True) -> bool:
    conn = get_db()
    try:
        row = conn.execute("SELECT value FROM app_settings WHERE key = %s", (key,)).fetchone()
        if not row or row["value"] is None:
            return default
        return str(row["value"]).strip() not in ("0", "false", "no", "off")
    except Exception:
        return default
    finally:
        conn.close()


def _set_flag(key: str, enabled: bool) -> None:
    conn = get_db()
    try:
        q = get_upsert_query(
            conn,
            "INSERT OR REPLACE INTO app_settings(key, value) VALUES (%s, %s)",
            "INSERT INTO app_settings(key, value) VALUES (%s, %s) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        conn.execute(q, (key, "1" if enabled else "0"))
        conn.commit()
    finally:
        conn.close()


def get_community_flags() -> dict:
    return {
        "duels_enabled": _get_flag("feature_duels_enabled", True),
        "social_chat_enabled": _get_flag("feature_social_chat_enabled", True),
        "announcements_enabled": _get_flag("feature_announcements_enabled", True),
    }


def _is_admin(uid: int) -> bool:
    conn = get_db()
    try:
        row = conn.execute("SELECT username, role FROM users WHERE id = %s", (uid,)).fetchone()
    finally:
        conn.close()
    if not row:
        return False
    role = str(row["role"] or "").strip().lower()
    uname = str(row["username"] or "").strip().lower()
    return role == "admin" or uname == get_admin_username().lower()


def _user_info(uid: int) -> dict:
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT id, username, fullname, grade, COALESCE(chat_blocked, 0) AS chat_blocked, COALESCE(access_blocked, 0) AS access_blocked FROM users WHERE id = %s",
            (uid,),
        ).fetchone()
    finally:
        conn.close()
    if not row:
        return {"id": uid, "username": "", "fullname": "", "grade": "8", "chat_blocked": False, "access_blocked": False}
    return {
        "id": int(row["id"]),
        "username": row["username"] or "",
        "fullname": row["fullname"] or row["username"] or "",
        "grade": str(row["grade"] or "8"),
        "chat_blocked": bool(row["chat_blocked"]),
        "access_blocked": bool(row["access_blocked"]),
    }


def _correct_to_index(correct_val: str, options: list[str]) -> int:
    c = (correct_val or "").strip()
    for idx, letter in enumerate(LETTERS):
        if c == letter or c.startswith(letter + ")") or c.startswith(letter):
            return idx
    for idx, opt in enumerate(options):
        if c and c in str(opt):
            return idx
    return 0


def _pick_duel_questions(count: int = 5, grade: str = "8") -> list[dict]:
    g = str(grade or "8").strip()
    if g not in ("7", "8", "9"):
        g = "8"
    conn = get_db()
    rows = []
    try:
        if g == "7":
            rows = conn.execute(
                "SELECT id, text, options, correct FROM questions WHERE topic_id BETWEEN 700 AND 799 ORDER BY RANDOM() LIMIT %s",
                (count * 3,),
            ).fetchall()
        elif g == "9":
            rows = conn.execute(
                "SELECT id, text, options, correct FROM questions WHERE topic_id BETWEEN 900 AND 999 ORDER BY RANDOM() LIMIT %s",
                (count * 3,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, text, options, correct FROM questions WHERE topic_id BETWEEN 1 AND 99 OR topic_id BETWEEN 800 AND 899 ORDER BY RANDOM() LIMIT %s",
                (count * 3,),
            ).fetchall()
    except Exception:
        rows = []
    finally:
        conn.close()

    picked = []
    for r in rows:
        try:
            opts = json.loads(r["options"]) if isinstance(r["options"], str) else list(r["options"] or [])
        except Exception:
            opts = []
        if not opts or len(opts) < 2:
            continue
        picked.append({
            "text": r["text"],
            "options": [str(o) for o in opts],
            "correct_index": _correct_to_index(str(r["correct"] or ""), opts),
        })
        if len(picked) >= count:
            break

    if len(picked) < count:
        pool = list(FALLBACK_DUEL_QUESTIONS_BY_GRADE.get(g, FALLBACK_DUEL_QUESTIONS))
        random.shuffle(pool)
        for q in pool:
            if len(picked) >= count:
                break
            picked.append(dict(q))
    return picked[:count]


# ─── اطلاع‌رسانی ادمین ────────────────────────────────────────────────────

@social_bp.route("/api/announcements", methods=["GET"])
def get_announcements():
    ensure_social_schema()
    flags = get_community_flags()
    if not flags["announcements_enabled"]:
        return jsonify({"success": True, "announcements": [], "flags": flags})
    conn = get_db()
    try:
        rows = conn.execute(
            """
            SELECT a.id, a.title, a.body, a.level, a.pinned, a.created_at,
                   u.fullname AS author_name, u.username AS author_username
            FROM announcements a
            LEFT JOIN users u ON u.id = a.author_id
            WHERE COALESCE(a.active, 1) = 1
            ORDER BY a.pinned DESC, a.id DESC
            LIMIT 10
            """
        ).fetchall()
    finally:
        conn.close()
    return jsonify({
        "success": True,
        "announcements": [dict(r) for r in rows],
        "flags": flags,
    })


@social_bp.route("/api/admin/announcements", methods=["POST"])
def create_announcement():
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    if not _is_admin(uid):
        return jsonify({"success": False, "error": "فقط ادمین"}), 403
    ensure_social_schema()
    data = request.get_json(silent=True) or {}
    title = str(data.get("title") or "").strip()[:140]
    body = str(data.get("body") or "").strip()[:1200]
    level = str(data.get("level") or "info").strip().lower()
    if level not in ("info", "warn", "success"):
        level = "info"
    pinned = 1 if data.get("pinned", True) else 0
    if not title or not body:
        return jsonify({"success": False, "error": "عنوان و متن اطلاعیه الزامی است"}), 400
    conn = get_db()
    try:
        conn.execute(
            """
            INSERT INTO announcements (author_id, title, body, level, pinned, active, created_at)
            VALUES (%s, %s, %s, %s, %s, 1, %s)
            """,
            (uid, title, body, level, pinned, _now_iso()),
        )
        conn.commit()
    finally:
        conn.close()
    return jsonify({"success": True, "message": "اطلاعیه منتشر شد ✅"})


@social_bp.route("/api/admin/announcements/<int:ann_id>", methods=["DELETE"])
def delete_announcement(ann_id: int):
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    if not _is_admin(uid):
        return jsonify({"success": False, "error": "فقط ادمین"}), 403
    ensure_social_schema()
    conn = get_db()
    try:
        conn.execute("UPDATE announcements SET active = 0 WHERE id = %s", (ann_id,))
        conn.commit()
    finally:
        conn.close()
    return jsonify({"success": True, "message": "اطلاعیه حذف شد."})


@social_bp.route("/api/admin/community-settings", methods=["GET"])
def get_community_settings():
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    if not _is_admin(uid):
        return jsonify({"success": False, "error": "فقط ادمین"}), 403
    return jsonify({"success": True, "settings": get_community_flags()})


@social_bp.route("/api/admin/community-settings", methods=["POST"])
def update_community_settings():
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    if not _is_admin(uid):
        return jsonify({"success": False, "error": "فقط ادمین"}), 403
    data = request.get_json(silent=True) or {}
    if "duels_enabled" in data:
        _set_flag("feature_duels_enabled", bool(data["duels_enabled"]))
    if "social_chat_enabled" in data:
        _set_flag("feature_social_chat_enabled", bool(data["social_chat_enabled"]))
    if "announcements_enabled" in data:
        _set_flag("feature_announcements_enabled", bool(data["announcements_enabled"]))
    return jsonify({"success": True, "settings": get_community_flags(), "message": "تنظیمات جامعه ذخیره شد ✅"})


# ─── دوئل ۱ به ۱ ──────────────────────────────────────────────────────────

@social_bp.route("/api/duels", methods=["GET"])
def list_duels():
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    ensure_social_schema()
    flags = get_community_flags()
    if not flags["duels_enabled"]:
        return jsonify({"success": True, "enabled": False, "duels": []})

    conn = get_db()
    try:
        rows = conn.execute(
            """
            SELECT d.id, d.grade, d.title, d.creator_id, d.opponent_id, d.status,
                   d.creator_score, d.opponent_score, d.winner_id, d.created_at, d.finished_at,
                   d.questions_json, d.creator_answers_json, d.opponent_answers_json,
                   uc.fullname AS creator_name, uc.username AS creator_username,
                   uo.fullname AS opponent_name, uo.username AS opponent_username
            FROM duels d
            LEFT JOIN users uc ON uc.id = d.creator_id
            LEFT JOIN users uo ON uo.id = d.opponent_id
            ORDER BY d.id DESC
            LIMIT 30
            """
        ).fetchall()
    finally:
        conn.close()

    out = []
    for r in rows:
        is_participant = int(r["creator_id"]) == uid or (r["opponent_id"] is not None and int(r["opponent_id"]) == uid)
        try:
            qs = json.loads(r["questions_json"] or "[]")
        except Exception:
            qs = []
        # فقط اگر کاربر شرکت‌کننده باشد و هنوز جواب نداده، متن و گزینه‌ها (بدون کلید) را بده
        safe_qs = [{"text": q["text"], "options": q["options"]} for q in qs] if is_participant else []
        try:
            c_ans = json.loads(r["creator_answers_json"] or "[]")
            o_ans = json.loads(r["opponent_answers_json"] or "[]")
        except Exception:
            c_ans, o_ans = [], []

        out.append({
            "id": int(r["id"]),
            "grade": r["grade"],
            "title": r["title"],
            "creator_id": int(r["creator_id"]),
            "creator_name": r["creator_name"] or r["creator_username"] or "کاربر",
            "opponent_id": int(r["opponent_id"]) if r["opponent_id"] is not None else None,
            "opponent_name": (r["opponent_name"] or r["opponent_username"]) if r["opponent_id"] else None,
            "status": r["status"],
            "creator_score": r["creator_score"],
            "opponent_score": r["opponent_score"],
            "winner_id": int(r["winner_id"]) if r["winner_id"] is not None else None,
            "created_at": r["created_at"],
            "finished_at": r["finished_at"],
            "is_participant": is_participant,
            "my_submitted": (bool(c_ans) if int(r["creator_id"]) == uid else bool(o_ans)) if is_participant else False,
            "questions": safe_qs,
            "question_count": len(qs),
        })
    return jsonify({"success": True, "enabled": True, "duels": out})


@social_bp.route("/api/duels/create", methods=["POST"])
def create_duel():
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    ensure_social_schema()
    if not get_community_flags()["duels_enabled"]:
        return jsonify({"success": False, "error": "دوئل موقتاً توسط ادمین غیرفعال است"}), 403
    info = _user_info(uid)
    data = request.get_json(silent=True) or {}
    grade = str(data.get("grade") or info["grade"] or "8").strip()
    if grade not in ("7", "8", "9"):
        grade = "8"
    title = str(data.get("title") or f"دوئل سریع پایهٔ {grade}").strip()[:100]
    qs = _pick_duel_questions(5, grade=grade)

    conn = get_db()
    try:
        conn.execute(
            """
            INSERT INTO duels (grade, title, creator_id, status, questions_json, created_at)
            VALUES (%s, %s, %s, 'open', %s, %s)
            """,
            (grade, title, uid, json.dumps(qs, ensure_ascii=False), _now_iso()),
        )
        conn.commit()
    finally:
        conn.close()
    return jsonify({"success": True, "message": "دوئل ساخته شد! منتظر حریف بمان یا هم‌اکنون شروع کن ⚔️"})


@social_bp.route("/api/duels/<int:duel_id>/join", methods=["POST"])
def join_duel(duel_id: int):
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    ensure_social_schema()
    if not get_community_flags()["duels_enabled"]:
        return jsonify({"success": False, "error": "دوئل موقتاً غیرفعال است"}), 403

    conn = get_db()
    try:
        row = conn.execute("SELECT * FROM duels WHERE id = %s", (duel_id,)).fetchone()
        if not row:
            return jsonify({"success": False, "error": "دوئل یافت نشد"}), 404
        if int(row["creator_id"]) == uid:
            return jsonify({"success": True, "message": "شما سازندهٔ این دوئل هستید."})
        if row["opponent_id"] is not None:
            if int(row["opponent_id"]) == uid:
                return jsonify({"success": True, "message": "شما قبلاً وارد این دوئل شده‌اید."})
            return jsonify({"success": False, "error": "ظرفیت این دوئل تکمیل شده است"}), 400
        conn.execute(
            "UPDATE duels SET opponent_id = %s, status = 'active' WHERE id = %s",
            (uid, duel_id),
        )
        conn.commit()
    finally:
        conn.close()
    return jsonify({"success": True, "message": "وارد دوئل شدید! ۵ سؤال را حل کنید ⚔️"})


@social_bp.route("/api/duels/<int:duel_id>/submit", methods=["POST"])
def submit_duel(duel_id: int):
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    ensure_social_schema()
    data = request.get_json(silent=True) or {}
    answers = data.get("answers") or []
    if not isinstance(answers, list) or len(answers) == 0:
        return jsonify({"success": False, "error": "فرمت پاسخ‌ها نامعتبر است"}), 400

    conn = get_db()
    winner_xp_uid = None
    draw_uids: list[int] = []
    try:
        row = conn.execute("SELECT * FROM duels WHERE id = %s", (duel_id,)).fetchone()
        if not row:
            return jsonify({"success": False, "error": "دوئل یافت نشد"}), 404
        is_creator = int(row["creator_id"]) == uid
        is_opponent = row["opponent_id"] is not None and int(row["opponent_id"]) == uid
        if not is_creator and not is_opponent:
            return jsonify({"success": False, "error": "شما در این دوئل عضو نیستید"}), 403

        qs = json.loads(row["questions_json"] or "[]")
        score = 0
        for i, q in enumerate(qs):
            try:
                ans_idx = int(answers[i]) if i < len(answers) else -1
            except (TypeError, ValueError):
                ans_idx = -1
            if ans_idx == int(q.get("correct_index", -1)):
                score += 1

        if is_creator:
            if row["creator_score"] is not None:
                return jsonify({"success": False, "error": "پاسخ شما قبلاً ثبت شده است"}), 400
            conn.execute(
                "UPDATE duels SET creator_answers_json = %s, creator_score = %s WHERE id = %s",
                (json.dumps(answers), score, duel_id),
            )
            other_score = row["opponent_score"]
            other_id = row["opponent_id"]
        else:
            if row["opponent_score"] is not None:
                return jsonify({"success": False, "error": "پاسخ شما قبلاً ثبت شده است"}), 400
            conn.execute(
                "UPDATE duels SET opponent_answers_json = %s, opponent_score = %s WHERE id = %s",
                (json.dumps(answers), score, duel_id),
            )
            other_score = row["creator_score"]
            other_id = row["creator_id"]

        # اگر هر دو بازیکن ثبت کرده‌اند، برنده را مشخص کن
        if other_score is not None and other_id is not None:
            c_sc = score if is_creator else int(other_score)
            o_sc = int(other_score) if is_creator else score
            c_id = int(row["creator_id"])
            o_id = int(row["opponent_id"])
            if c_sc > o_sc:
                winner_id = c_id
                winner_xp_uid = c_id
            elif o_sc > c_sc:
                winner_id = o_id
                winner_xp_uid = o_id
            else:
                winner_id = 0
                draw_uids = [c_id, o_id]
            conn.execute(
                "UPDATE duels SET status = 'finished', winner_id = %s, finished_at = %s WHERE id = %s",
                (winner_id if winner_id else None, _now_iso(), duel_id),
            )
        conn.commit()
    finally:
        conn.close()

    try:
        from backend.gamification import award_xp
        award_xp(uid, 15 + score * 4, update_streak=True)
        if winner_xp_uid:
            award_xp(winner_xp_uid, 25, update_streak=False)
        for duid in draw_uids:
            award_xp(duid, 10, update_streak=False)
    except Exception:
        logger.debug("duel award_xp failed", exc_info=True)

    return jsonify({
        "success": True,
        "score": score,
        "total": len(qs),
        "message": f"امتیاز شما در دوئل: {score} از {len(qs)} ⚔️",
    })


# ─── چت دوستانه ────────────────────────────────────────────────────────────

@social_bp.route("/api/social/chat", methods=["GET"])
def get_social_chat():
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    ensure_social_schema()
    flags = get_community_flags()
    if not flags["social_chat_enabled"]:
        return jsonify({"success": True, "enabled": False, "messages": []})
    grade = (request.args.get("grade") or "all").strip()
    if grade not in ("all", "7", "8", "9"):
        grade = "all"

    conn = get_db()
    try:
        if grade == "all":
            rows = conn.execute(
                """
                SELECT m.id, m.user_id, m.grade, m.message, m.created_at,
                       u.fullname, u.username, u.role
                FROM friend_messages m
                JOIN users u ON u.id = m.user_id
                WHERE COALESCE(m.deleted, 0) = 0
                ORDER BY m.id DESC
                LIMIT 60
                """
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT m.id, m.user_id, m.grade, m.message, m.created_at,
                       u.fullname, u.username, u.role
                FROM friend_messages m
                JOIN users u ON u.id = m.user_id
                WHERE COALESCE(m.deleted, 0) = 0 AND (m.grade = %s OR m.grade = 'all')
                ORDER BY m.id DESC
                LIMIT 60
                """,
                (grade,),
            ).fetchall()
    finally:
        conn.close()

    msgs = [
        {
            "id": int(r["id"]),
            "user_id": int(r["user_id"]),
            "author": r["fullname"] or r["username"] or "کاربر",
            "username": r["username"] or "",
            "role": r["role"] or "user",
            "grade": r["grade"] or "all",
            "message": r["message"],
            "created_at": r["created_at"],
        }
        for r in reversed(rows)
    ]
    mute_row = _muted_row(uid)
    return jsonify({
        "success": True,
        "enabled": True,
        "messages": msgs,
        "can_moderate": _is_teacher_or_admin(uid),
        "i_am_muted": bool(mute_row),
        "muted_until": str(mute_row["muted_until"]) if mute_row else "",
        "min_interval_sec": CHAT_MIN_GAP_SECONDS,
        "max_len": CHAT_MAX_LEN,
    })


def _muted_row(uid: int) -> dict | None:
    """اگر کاربر الان خاموش است، ردیف او را برمی‌گرداند؛ در غیر این صورت None."""
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT id, COALESCE(social_muted_until, '') AS muted_until FROM users WHERE id = %s",
            (uid,),
        ).fetchone()
    finally:
        conn.close()
    if row and str(row["muted_until"] or "") > _now_iso():
        return row
    return None


# ─── قواعد گفت‌وگو: فیلتر بی‌ادبی، شماره تلفن/لینک، محدودیت ارسال ──────────────
# این بخش سمت سرور اجرا می‌شود؛ دور زدن آن از مرورگر ممکن نیست.
CHAT_MAX_LEN = 400
CHAT_MAX_PER_MINUTE = 5
CHAT_MIN_GAP_SECONDS = 3
CHAT_REPORT_MAX_PER_MINUTE = 10
MUTE_DEFAULT_MINUTES = 10
MUTE_MAX_MINUTES = 24 * 60
_CHAT_LOCK = threading.Lock()

# فهرست واژه‌های بی‌ادبانه (قابل تنظیم). تطبیق: واژهٔ کامل + پسوندهای رایج فارسی
# (ها، های، تر، تو، م، …) تا «احمق‌ها» و «احمق‌تو» هم گرفته شود اما «خرید» و «مخرج» نه.
PROFANITY_WORDS: tuple[str, ...] = (
    "احمق", "ابله", "بیشرف", "پدرسگ", "ننهسگ", "پسرسگ", "جاکش", "جنده",
    "حرامزاد", "حرامی", "خارکصده", "خر", "خنگ", "عوضی", "پفیوز", "همجنسباز",
    "کسش", "کسکش", "کسکن", "کص", "کصکش", "کصش", "کیر", "کونی", "کونکش", "مادرجنده", "لاشی",
    "fuck", "fucker", "fucking", "shit", "bitch", "asshole", "motherfucker",
    "dickhead", "cunt", "kiram", "koskesh", "jende", "kooni",
)
# عبارت‌های چندواژه‌ای که با حذف فاصله هم گرفته می‌شوند (مثل «مادر تو» → «مادرتو»)
PROFANITY_PHRASES: tuple[str, ...] = (
    "مادرتو", "کیرتو", "خارکصده", "مادرجنده", "مادرقهوه‌ای", "کسکشم", "کصکشم",
)
# «ی» (احمقی/ابلهی)، «ۀ» (احمقهٔ) و «ات» هم پسوند در نظر گرفته می‌شوند.
# واژهٔ تنها (مثل «خر» به‌تنهایی) هم گرفته می‌شود — این انتخاب آگاهانهٔ این فهرست است؛
# اما «سگ» به‌تنهایی در فهرست نیست و فقط ترکیب‌های توهین‌آمیز آن (پدرسگ و …) مسدود می‌شوند.
_PERSIAN_SUFFIX = r"(?:های|هایی|ترین|تر|ها|ات|مان|مون|تون|مو|تو|ای|ی|ۀ|ش|م|ت|و|ه)?"
_EN_SUFFIX = r"(?:s|es|er|ers|ing|ed)?"
_PHONE_RE = re.compile(r"(?<!\d)(?:\+?98|0098|0)?9\d{9}(?!\d)|(?<!\d)0\d{10}(?!\d)")
_URL_RE = re.compile(
    r"(?:https?://|www\.|(?:[a-z0-9-]+\.)+(?:com|ir|net|org|me|io|co|info)\b|(?<![\w])@\s*[\w.]{3,})"
)
_CONTACT_RE = re.compile(
    r"(?:telegram|whatsapp|instagram|تل\s?گرام|تلگ\s?رام|تل\s?گرم|واتس\s?اپ|اینستاگرام|اینگستاگرام|اینستا)"
)
_HTML_TAG_RE = re.compile(r"</?[a-zA-Z!][^>]*>")
_DIGIT_MAP = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_PROFANITY_CACHE: list[re.Pattern] = []


def _norm_chat_text(text) -> str:
    """یکنواخت‌سازی متن: ی/ک عربی، ارقام فارسی، نیم‌فاصله و تکرار بیش از حد حروف."""
    t = str(text or "")
    for src, dst in (("ي", "ی"), ("ك", "ک"), ("أ", "ا"), ("إ", "ا"), ("ى", "ی"), ("آ", "ا")):
        t = t.replace(src, dst)
    t = t.translate(_DIGIT_MAP)
    t = t.replace("‌", "").replace("‏", "").replace("‎", "")
    t = t.replace("ـ", "")  # کشیده (U+0640): «ایـنـسـتاگرام» → «اینستاگرام»
    t = re.sub(r"(\w)\1{2,}", r"\1", t)
    return t.lower()


def _profanity_patterns() -> list[re.Pattern]:
    if not _PROFANITY_CACHE:
        for word in PROFANITY_WORDS:
            if re.fullmatch(r"[a-z]+", word):
                _PROFANITY_CACHE.append(re.compile(r"(?<![a-z])" + re.escape(word) + _EN_SUFFIX + r"(?![a-z])"))
            else:
                _PROFANITY_CACHE.append(re.compile(r"(?<!\w)" + re.escape(word) + _PERSIAN_SUFFIX + r"(?!\w)"))
    return _PROFANITY_CACHE


def strip_chat_html(text) -> str:
    """تگ‌های HTML را برمی‌دارد؛ متن ذخیره‌شده همیشه متن ساده است."""
    return _HTML_TAG_RE.sub("", str(text or "")).replace("<", "‹").replace(">", "›")


def chat_rule_violation(text) -> str | None:
    """متن پیام را با قواعد گفت‌وگو می‌سنجد؛ در صورت تخلف پیام خطا و در حالت سالم None."""
    norm = _norm_chat_text(text)
    rude = "این پیام با قواعد گفت‌وگوی محترمانه هم‌خوان نیست؛ لطفاً با ادب بنویس"
    for pat in _profanity_patterns():
        if pat.search(norm):
            return rude
    compact = re.sub(r"\s+", "", norm)
    for phrase in PROFANITY_PHRASES:
        if phrase in compact:
            return rude
    contact = "اشتراک شماره تلفن، لینک یا راه ارتباطی خارج از برنامه در گفت‌وگو مجاز نیست"
    digits = re.sub(r"[\s\-–_()./,،]", "", norm)
    if _PHONE_RE.search(digits):
        return contact
    if _URL_RE.search(norm) or _CONTACT_RE.search(norm):
        return contact
    return None


def _chat_rate_error(conn, uid: int, now: datetime) -> str | None:
    """محدودیت ارسال برای هر کاربر: حداکثر ۵ پیام در دقیقه و ۳ ثانیه فاصله."""
    since = (now - timedelta(seconds=60)).isoformat()
    row = conn.execute(
        """
        SELECT COUNT(*) AS n, MAX(created_at) AS last_at
        FROM friend_messages WHERE user_id = %s AND created_at >= %s
        """,
        (uid, since),
    ).fetchone()
    n = int((row or {}).get("n") or 0)
    last_at = str((row or {}).get("last_at") or "")
    if n >= CHAT_MAX_PER_MINUTE:
        return f"در یک دقیقه بیشتر از {CHAT_MAX_PER_MINUTE} پیام نمی‌توانی بفرستی؛ کمی صبر کن و دوباره بنویس"
    if last_at and last_at > (now - timedelta(seconds=CHAT_MIN_GAP_SECONDS)).isoformat():
        return "آرام‌تر بنویس؛ بین پیام‌ها چند ثانیه فاصله بگذار"
    return None


def _is_teacher_or_admin(uid: int) -> bool:
    conn = get_db()
    try:
        row = conn.execute("SELECT username, role FROM users WHERE id = %s", (uid,)).fetchone()
    finally:
        conn.close()
    if not row:
        return False
    role = str(row["role"] or "").strip().lower()
    uname = str(row["username"] or "").strip().lower()
    return role in ("teacher", "admin") or uname == get_admin_username().lower()


def _client_ip() -> str:
    # R5: first XFF entry is client-supplied/spoofable — use shared helper.
    try:
        from backend.rate_limit import client_ip

        return client_ip()
    except Exception:
        return ""


@social_bp.route("/api/social/chat", methods=["POST"])
def post_social_chat():
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    ensure_social_schema()
    if not get_community_flags()["social_chat_enabled"]:
        return jsonify({"success": False, "error": "چت دوستانه موقتاً توسط ادمین غیرفعال شده است"}), 403
    info = _user_info(uid)
    if info["access_blocked"] or info["chat_blocked"]:
        return jsonify({"success": False, "error": "دسترسی ارسال پیام برای حساب شما محدود شده است"}), 403
    data = request.get_json(silent=True) or {}
    msg = strip_chat_html(data.get("message")).strip()
    if not msg:
        return jsonify({"success": False, "error": "متن پیام خالی است"}), 400
    if len(msg) > CHAT_MAX_LEN:
        return jsonify({"success": False, "error": f"پیام نمی‌تواند بیشتر از {CHAT_MAX_LEN} نویسه باشد"}), 400
    violation = chat_rule_violation(msg)
    if violation:
        return jsonify({"success": False, "error": violation}), 400
    grade = str(data.get("grade") or info["grade"] or "all").strip()
    if grade not in ("all", "7", "8", "9"):
        grade = "all"

    now = datetime.now(timezone.utc).replace(microsecond=0)
    with _CHAT_LOCK:
        conn = get_db()
        try:
            mrow = conn.execute(
                "SELECT COALESCE(social_muted_until, '') AS mu FROM users WHERE id = %s", (uid,)
            ).fetchone()
            if mrow and str(mrow["mu"] or "") > _now_iso():
                return jsonify({"success": False, "error": "توسط معلم خاموش شده‌ای"}), 403
            rate_err = _chat_rate_error(conn, uid, now)
            if rate_err:
                return jsonify({"success": False, "error": rate_err}), 429
            conn.execute(
                """
                INSERT INTO friend_messages (user_id, grade, message, deleted, created_at)
                VALUES (%s, %s, %s, 0, %s)
                """,
                (uid, grade, msg, now.isoformat()),
            )
            conn.commit()
        finally:
            conn.close()
    return jsonify({"success": True, "message": "پیام ارسال شد"})


@social_bp.route("/api/admin/social/chat/<int:msg_id>", methods=["DELETE"])
def moderate_social_chat(msg_id: int):
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    if not _is_admin(uid):
        return jsonify({"success": False, "error": "فقط ادمین"}), 403
    ensure_social_schema()
    conn = get_db()
    try:
        conn.execute("UPDATE friend_messages SET deleted = 1 WHERE id = %s", (msg_id,))
        conn.commit()
    finally:
        conn.close()
    return jsonify({"success": True, "message": "پیام حذف شد."})


@social_bp.route("/api/admin/social/moderate", methods=["POST", "DELETE"])
def moderate_social_chat_action():
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    if not _is_admin(uid):
        return jsonify({"success": False, "error": "فقط ادمین"}), 403
    ensure_social_schema()
    data = request.get_json(silent=True) or {}
    try:
        msg_id = int(data.get("msg_id") or request.args.get("msg_id") or 0)
    except (TypeError, ValueError):
        msg_id = 0
    if not msg_id:
        return jsonify({"success": False, "error": "شناسهٔ پیام الزامی است"}), 400
    action = str(data.get("action") or "delete").strip().lower()
    deleted_val = 0 if action == "restore" else 1
    conn = get_db()
    try:
        conn.execute("UPDATE friend_messages SET deleted = %s WHERE id = %s", (deleted_val, msg_id))
        conn.commit()
    finally:
        conn.close()
    return jsonify({"success": True, "message": "پیام بازیابی شد." if deleted_val == 0 else "پیام حذف شد."})


# ─── نظارت معلم: حذف/بازیابی/خاموش‌کردن و فهرست پیام‌ها ───────────────────────
_MOD_ACTIONS = ("delete", "restore", "mute", "unmute")


def _require_moderator():
    uid = current_user_id()
    if not uid:
        return None, (jsonify({"success": False, "error": "نشست لازم است"}), 401)
    if not _is_teacher_or_admin(uid):
        return None, (jsonify({"success": False, "error": "فقط معلم یا ادمین می‌تواند گفت‌وگو را مدیریت کند"}), 403)
    return uid, None


def _assert_moderable(conn, target_uid: int, mod_uid: int) -> None:
    """معلم فقط پیام دانش‌آموزان را مدیریت می‌کند؛ دست‌زدن به حساب معلم/ادمین دیگر ممنوع است."""
    if not target_uid or int(target_uid) == int(mod_uid):
        return
    row = conn.execute("SELECT username, role FROM users WHERE id = %s", (target_uid,)).fetchone()
    if not row:
        raise PermissionError("کاربر یافت نشد")
    role = str(row["role"] or "").strip().lower()
    uname = str(row["username"] or "").strip().lower()
    if role in ("teacher", "admin") or uname == get_admin_username().lower():
        raise PermissionError("معلم‌ها فقط پیام دانش‌آموزان را می‌توانند مدیریت کنند")


@social_bp.route("/api/social/moderate", methods=["POST"])
def social_moderate():
    mod_uid, err = _require_moderator()
    if err:
        return err
    ensure_social_schema()
    data = request.get_json(silent=True) or {}
    action = str(data.get("action") or "").strip().lower()
    if action not in _MOD_ACTIONS:
        return jsonify({"success": False, "error": "عملیات نامعتبر است (delete، restore، mute یا unmute)"}), 400
    try:
        msg_id = int(data.get("message_id") or 0)
    except (TypeError, ValueError):
        msg_id = 0
    try:
        target_uid = int(data.get("user_id") or 0)
    except (TypeError, ValueError):
        target_uid = 0
    try:
        minutes = int(data.get("minutes") or MUTE_DEFAULT_MINUTES)
    except (TypeError, ValueError):
        minutes = MUTE_DEFAULT_MINUTES
    minutes = max(1, min(MUTE_MAX_MINUTES, minutes))

    target = msg_id if action in ("delete", "restore") else target_uid
    message = ""
    conn = get_db()
    try:
        if action in ("delete", "restore"):
            if not msg_id:
                conn.close()
                return jsonify({"success": False, "error": "شناسهٔ پیام الزامی است"}), 400
            mrow = conn.execute("SELECT user_id FROM friend_messages WHERE id = %s", (msg_id,)).fetchone()
            if not mrow:
                conn.close()
                return jsonify({"success": False, "error": "پیام یافت نشد"}), 404
            _assert_moderable(conn, mrow["user_id"], mod_uid)
            conn.execute(
                "UPDATE friend_messages SET deleted = %s WHERE id = %s", (1 if action == "delete" else 0, msg_id)
            )
            message = "پیام حذف شد." if action == "delete" else "پیام بازیابی شد."
        else:
            if not target_uid and msg_id:
                mrow = conn.execute("SELECT user_id FROM friend_messages WHERE id = %s", (msg_id,)).fetchone()
                target_uid = int(mrow["user_id"]) if mrow else 0
                target = target_uid
            if not target_uid:
                conn.close()
                return jsonify({"success": False, "error": "شناسهٔ کاربر یا پیام الزامی است"}), 400
            urow = conn.execute("SELECT id FROM users WHERE id = %s", (target_uid,)).fetchone()
            if not urow:
                conn.close()
                return jsonify({"success": False, "error": "کاربر یافت نشد"}), 404
            _assert_moderable(conn, target_uid, mod_uid)
            if action == "mute":
                until = (datetime.now(timezone.utc) + timedelta(minutes=minutes)).replace(microsecond=0).isoformat()
                conn.execute("UPDATE users SET social_muted_until = %s WHERE id = %s", (until, target_uid))
                message = f"این دانش‌آموز تا تاریخ {until[:10].replace('-', '/')} در گفت‌وگو خاموش شد"
            else:
                conn.execute("UPDATE users SET social_muted_until = '' WHERE id = %s", (target_uid,))
                message = "خاموش‌بودن این دانش‌آموز برداشته شد"
        conn.commit()
    except PermissionError as exc:
        try:
            conn.rollback()
        except Exception:
            pass
        conn.close()
        return jsonify({"success": False, "error": str(exc)}), 403
    finally:
        try:
            conn.close()
        except Exception:
            pass
    log_admin_action(mod_uid, f"social_{action}", str(target), message, ip=_client_ip())
    return jsonify({"success": True, "message": message})


@social_bp.route("/api/social/moderation", methods=["GET"])
def social_moderation_list():
    mod_uid, err = _require_moderator()
    if err:
        return err
    ensure_social_schema()
    q = str(request.args.get("q") or "").strip()[:100]
    grade = str(request.args.get("grade") or "all").strip()
    if grade not in ("all", "7", "8", "9"):
        grade = "all"
    where, params = [], []
    if q:
        where.append("m.message LIKE %s")
        params.append(f"%{q}%")
    if grade != "all":
        where.append("(m.grade = %s OR m.grade = 'all')")
        params.append(grade)
    where_sql = ("WHERE " + " AND ".join(where)) if where else ""
    now = _now_iso()
    conn = get_db()
    try:
        rows = conn.execute(
            " ".join(
                f"""
                SELECT m.id, m.user_id, m.grade, m.message, m.deleted, m.created_at,
                       u.fullname, u.username, u.role,
                       COALESCE(u.social_muted_until, '') AS muted_until
                FROM friend_messages m
                JOIN users u ON u.id = m.user_id
                {where_sql}
                ORDER BY m.id DESC
                LIMIT 100
                """.split()
            ),
            tuple(params),
        ).fetchall()
        rep_rows = conn.execute(
            "SELECT message_id, COUNT(*) AS n FROM social_reports GROUP BY message_id"
        ).fetchall()
        muted_rows = conn.execute(
            """
            SELECT id, fullname, username, grade, social_muted_until
            FROM users WHERE COALESCE(social_muted_until, '') > %s
            ORDER BY social_muted_until ASC LIMIT 100
            """,
            (now,),
        ).fetchall()
    finally:
        conn.close()
    report_counts = {int(r["message_id"]): int(r["n"]) for r in rep_rows}
    messages = [
        {
            "id": int(r["id"]),
            "user_id": int(r["user_id"]),
            "author": r["fullname"] or r["username"] or "کاربر",
            "username": r["username"] or "",
            "role": r["role"] or "user",
            "grade": r["grade"] or "all",
            "message": r["message"],
            "created_at": r["created_at"],
            "deleted": bool(r["deleted"]),
            "muted": bool(r["muted_until"]) and str(r["muted_until"]) > now,
            "muted_until": r["muted_until"] or "",
            "reports": report_counts.get(int(r["id"]), 0),
        }
        for r in rows
    ]
    muted_users = [
        {
            "id": int(r["id"]),
            "fullname": r["fullname"] or r["username"] or "",
            "username": r["username"] or "",
            "grade": r["grade"] or "8",
            "muted_until": r["social_muted_until"] or "",
        }
        for r in muted_rows
    ]
    return jsonify({"success": True, "messages": messages, "muted_users": muted_users, "q": q, "grade": grade})


@social_bp.route("/api/social/report", methods=["POST"])
def social_report():
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست لازم است"}), 401
    ensure_social_schema()
    data = request.get_json(silent=True) or {}
    try:
        msg_id = int(data.get("message_id") or 0)
    except (TypeError, ValueError):
        msg_id = 0
    if not msg_id:
        return jsonify({"success": False, "error": "شناسهٔ پیام الزامی است"}), 400
    reason = strip_chat_html(data.get("reason")).strip()[:200]
    now = datetime.now(timezone.utc).replace(microsecond=0)
    conn = get_db()
    try:
        mrow = conn.execute(
            "SELECT user_id FROM friend_messages WHERE id = %s", (msg_id,)
        ).fetchone()
        if not mrow:
            return jsonify({"success": False, "error": "پیام یافت نشد"}), 404
        if int(mrow["user_id"]) == int(uid):
            return jsonify({"success": False, "error": "نمی‌توانی پیام خودت را گزارش کنی"}), 400
        dup = conn.execute(
            "SELECT 1 AS x FROM social_reports WHERE message_id = %s AND reporter_id = %s",
            (msg_id, uid),
        ).fetchone()
        if dup:
            return jsonify({"success": False, "error": "این پیام را قبلاً گزارش کرده‌ای"}), 409
        recent = conn.execute(
            "SELECT COUNT(*) AS n FROM social_reports WHERE reporter_id = %s AND created_at >= %s",
            (uid, (now - timedelta(seconds=60)).isoformat()),
        ).fetchone()
        if int((recent or {}).get("n") or 0) >= CHAT_REPORT_MAX_PER_MINUTE:
            return jsonify({"success": False, "error": "گزارش‌های زیادی در یک دقیقه فرستاده‌ای؛ کمی صبر کن"}), 429
        conn.execute(
            """
            INSERT INTO social_reports (message_id, reporter_id, reason, created_at)
            VALUES (%s, %s, %s, %s)
            """,
            (msg_id, uid, reason, now.isoformat()),
        )
        conn.commit()
    except Exception:
        logger.exception("social_report failed")
        try:
            conn.rollback()
        except Exception:
            pass
        return jsonify({"success": False, "error": "این پیام را قبلاً گزارش کرده‌ای"}), 409
    finally:
        conn.close()
    return jsonify({"success": True, "message": "گزارشت برای معلم ارسال شد؛ ممنون که به قواعد توجه داری"})
