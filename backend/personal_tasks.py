# -*- coding: utf-8 -*-
"""
backend/personal_tasks.py — تسک‌های شخصی و برنامه‌ریز هوشمند دانش‌آموز/کاربر (جدا از تکالیف معلم)
"""
from __future__ import annotations

import json
import logging
import re
from datetime import datetime, timezone

from flask import Blueprint, jsonify, request

from backend.auth_session import current_user_id
from backend.database import get_db, get_serial_primary_key

logger = logging.getLogger(__name__)

personal_tasks_bp = Blueprint("personal_tasks", __name__)

_SCHEMA_READY = False


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def ensure_personal_tasks_schema() -> None:
    global _SCHEMA_READY
    if _SCHEMA_READY:
        return
    conn = get_db()
    try:
        pk = get_serial_primary_key(conn)
        conn.execute(
            f"""
            CREATE TABLE IF NOT EXISTS personal_tasks (
                id {pk},
                user_id INTEGER NOT NULL,
                title TEXT NOT NULL,
                description TEXT DEFAULT '',
                grade TEXT DEFAULT '8',
                estimated_pomodoros INTEGER DEFAULT 1,
                completed_pomodoros INTEGER DEFAULT 0,
                focus_minutes INTEGER DEFAULT 25,
                priority TEXT DEFAULT 'normal',
                status TEXT DEFAULT 'todo',
                ai_generated INTEGER DEFAULT 0,
                created_at TEXT DEFAULT '',
                completed_at TEXT DEFAULT ''
            )
            """
        )
        conn.commit()
        _SCHEMA_READY = True
    finally:
        conn.close()


def _session_user_id() -> int:
    try:
        uid = int(current_user_id() or 0)
        return uid if uid > 0 else 0
    except Exception:
        return 0


def _row_to_dict(row) -> dict:
    keys = (
        "id",
        "user_id",
        "title",
        "description",
        "grade",
        "estimated_pomodoros",
        "completed_pomodoros",
        "focus_minutes",
        "priority",
        "status",
        "ai_generated",
        "created_at",
        "completed_at",
    )
    if isinstance(row, dict):
        return {k: row.get(k) for k in keys}
    try:
        return {k: row[k] for k in keys}
    except (KeyError, TypeError, IndexError):
        return {k: row[i] for i, k in enumerate(keys)}


@personal_tasks_bp.route("/api/personal-tasks", methods=["GET"])
def list_personal_tasks():
    ensure_personal_tasks_schema()
    uid = _session_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست معتبر لازم است"}), 401

    conn = get_db()
    try:
        rows = conn.execute(
            """
            SELECT id, user_id, title, description, grade,
                   estimated_pomodoros, completed_pomodoros, focus_minutes,
                   priority, status, ai_generated, created_at, completed_at
            FROM personal_tasks
            WHERE user_id = %s
            ORDER BY id DESC
            """,
            (uid,),
        ).fetchall()
        tasks = [_row_to_dict(r) for r in rows]
        tasks.sort(key=lambda t: (1 if t.get("status") == "done" else 0, -(int(t.get("id") or 0))))
        return jsonify({"success": True, "tasks": tasks})
    finally:
        conn.close()


@personal_tasks_bp.route("/api/personal-tasks", methods=["POST"])
def create_personal_task():
    ensure_personal_tasks_schema()
    uid = _session_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست معتبر لازم است"}), 401

    data = request.json or {}
    items = data.get("tasks") if isinstance(data.get("tasks"), list) else [data]
    created = []
    conn = get_db()
    try:
        now = _now_iso()
        for item in items[:10]:
            if not isinstance(item, dict):
                continue
            title = str(item.get("title") or "").strip()[:160]
            if not title:
                continue
            description = str(item.get("description") or "").strip()[:600]
            grade = str(item.get("grade") or "").strip()[:16]
            if not grade:
                # FIX: پایهٔ واقعی کاربر از DB — نه عدد ثابت ۸
                try:
                    grow = conn.execute(
                        "SELECT grade FROM users WHERE id = %s", (uid,)
                    ).fetchone()
                    grade = str((grow.get("grade") if grow else None) or "8").strip()[:16]
                except Exception:
                    grade = "8"
            est = max(1, min(12, int(item.get("estimated_pomodoros") or 1)))
            focus_min = max(5, min(180, int(item.get("focus_minutes") or 25)))
            priority = str(item.get("priority") or "normal").strip()
            if priority not in ("high", "normal", "low"):
                priority = "normal"
            ai_gen = 1 if item.get("ai_generated") else 0

            conn.execute(
                "INSERT INTO personal_tasks "
                "(user_id, title, description, grade, estimated_pomodoros, "
                "completed_pomodoros, focus_minutes, priority, status, ai_generated, created_at, completed_at) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                (uid, title, description, grade, est, 0, focus_min, priority, "todo", ai_gen, now, ""),
            )
            row_id = conn.execute("SELECT MAX(id) AS id FROM personal_tasks WHERE user_id = %s", (uid,)).fetchone()
            new_id = row_id["id"] if isinstance(row_id, dict) or hasattr(row_id, "keys") else row_id[0]
            created.append({
                "id": new_id,
                "user_id": uid,
                "title": title,
                "description": description,
                "grade": grade,
                "estimated_pomodoros": est,
                "completed_pomodoros": 0,
                "focus_minutes": focus_min,
                "priority": priority,
                "status": "todo",
                "ai_generated": ai_gen,
                "created_at": now,
                "completed_at": "",
            })
        conn.commit()
        if not created:
            return jsonify({"success": False, "error": "عنوان تسک نمی‌تواند خالی باشد"}), 400
        return jsonify({"success": True, "tasks": created, "task": created[0]})
    finally:
        conn.close()


@personal_tasks_bp.route("/api/personal-tasks/<int:task_id>", methods=["PATCH"])
def update_personal_task(task_id: int):
    ensure_personal_tasks_schema()
    uid = _session_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست معتبر لازم است"}), 401

    data = request.json or {}
    conn = get_db()
    try:
        row = conn.execute(
            """
            SELECT id, user_id, title, description, grade,
                   estimated_pomodoros, completed_pomodoros, focus_minutes,
                   priority, status, ai_generated, created_at, completed_at
            FROM personal_tasks WHERE id = %s AND user_id = %s
            """,
            (task_id, uid),
        ).fetchone()
        if not row:
            return jsonify({"success": False, "error": "تسک پیدا نشد"}), 404
        cur_task = _row_to_dict(row)

        title = str(data.get("title") if "title" in data else cur_task["title"]).strip()[:160] or cur_task["title"]
        description = str(data.get("description") if "description" in data else cur_task["description"]).strip()[:600]
        status = str(data.get("status") if "status" in data else cur_task["status"]).strip()
        if status not in ("todo", "in_progress", "done"):
            status = cur_task["status"]
        focus_minutes = max(5, min(180, int(data.get("focus_minutes") if "focus_minutes" in data else cur_task["focus_minutes"])))
        est = max(1, min(12, int(data.get("estimated_pomodoros") if "estimated_pomodoros" in data else cur_task["estimated_pomodoros"])))
        comp = max(0, min(99, int(data.get("completed_pomodoros") if "completed_pomodoros" in data else cur_task["completed_pomodoros"])))
        completed_at = _now_iso() if status == "done" and not cur_task["completed_at"] else ("" if status != "done" else cur_task["completed_at"])

        conn.execute(
            """
            UPDATE personal_tasks
            SET title = %s, description = %s, status = %s, focus_minutes = %s,
                estimated_pomodoros = %s, completed_pomodoros = %s, completed_at = %s
            WHERE id = %s AND user_id = %s
            """,
            (title, description, status, focus_minutes, est, comp, completed_at, task_id, uid),
        )
        conn.commit()
        cur_task.update({
            "title": title,
            "description": description,
            "status": status,
            "focus_minutes": focus_minutes,
            "estimated_pomodoros": est,
            "completed_pomodoros": comp,
            "completed_at": completed_at,
        })
        return jsonify({"success": True, "task": cur_task})
    finally:
        conn.close()


@personal_tasks_bp.route("/api/personal-tasks/<int:task_id>/pomodoro-complete", methods=["POST"])
def complete_personal_task_pomodoro(task_id: int):
    ensure_personal_tasks_schema()
    uid = _session_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست معتبر لازم است"}), 401

    conn = get_db()
    try:
        row = conn.execute(
            """
            SELECT id, user_id, title, description, grade,
                   estimated_pomodoros, completed_pomodoros, focus_minutes,
                   priority, status, ai_generated, created_at, completed_at
            FROM personal_tasks WHERE id = %s AND user_id = %s
            """,
            (task_id, uid),
        ).fetchone()
        if not row:
            return jsonify({"success": False, "error": "تسک پیدا نشد"}), 404
        task = _row_to_dict(row)
        new_comp = int(task["completed_pomodoros"] or 0) + 1
        est = max(1, int(task["estimated_pomodoros"] or 1))
        new_status = "done" if new_comp >= est else "in_progress"
        completed_at = _now_iso() if new_status == "done" else (task["completed_at"] or "")
        conn.execute(
            """
            UPDATE personal_tasks
            SET completed_pomodoros = %s, status = %s, completed_at = %s
            WHERE id = %s AND user_id = %s
            """,
            (new_comp, new_status, completed_at, task_id, uid),
        )
        conn.commit()
        task.update({
            "completed_pomodoros": new_comp,
            "status": new_status,
            "completed_at": completed_at,
        })
        return jsonify({"success": True, "task": task})
    finally:
        conn.close()


@personal_tasks_bp.route("/api/personal-tasks/<int:task_id>", methods=["DELETE"])
def delete_personal_task(task_id: int):
    ensure_personal_tasks_schema()
    uid = _session_user_id()
    if not uid:
        return jsonify({"success": False, "error": "نشست معتبر لازم است"}), 401

    conn = get_db()
    try:
        conn.execute("DELETE FROM personal_tasks WHERE id = %s AND user_id = %s", (task_id, uid))
        conn.commit()
        return jsonify({"success": True})
    finally:
        conn.close()


def _fallback_personal_plan(goal: str, grade: str, total_minutes: int) -> list[dict]:
    topic = goal or f"مرور ریاضی پایه {grade}"
    if total_minutes <= 30:
        return [
            {
                "title": f"مرور نکات کلیدی: {topic[:60]}",
                "description": "خلاصه‌برداری سریع فرمول‌ها و تعریف‌های اصلی از کتاب درسی.",
                "estimated_pomodoros": 1,
                "focus_minutes": max(15, min(30, total_minutes)),
                "priority": "high",
            }
        ]
    unit = 25 if total_minutes >= 50 else 20
    return [
        {
            "title": f"۱) درک مفاهیم و مثال‌های کتاب: {topic[:45]}",
            "description": "خواندن درسنامه و حل ۲ مثال حل‌شده روی کاغذ بدون نگاه کردن به پاسخ.",
            "estimated_pomodoros": 1,
            "focus_minutes": unit,
            "priority": "high",
        },
        {
            "title": f"۲) تمرین هدفمند و رفع اشکال: {topic[:45]}",
            "description": "حل ۵ تمرین متنوع (از ساده به چالشی) و بررسی اشتباهات با حل‌گر هوشمند.",
            "estimated_pomodoros": 1 if total_minutes < 75 else 2,
            "focus_minutes": unit,
            "priority": "normal",
        },
        {
            "title": f"۳) خودآزمایی نهایی و جمع‌بندی: {topic[:45]}",
            "description": "شرکت در یک آزمون کوتاه یا اثبات تعاملی برای تثبیت یادگیری.",
            "estimated_pomodoros": 1,
            "focus_minutes": 15 if total_minutes <= 70 else unit,
            "priority": "normal",
        },
    ]


def _extract_json_array(raw_text: str) -> list | None:
    """استخراج تمیز آرایه JSON حتی اگر دور آن markdown یا متن اضافه باشد."""
    if not raw_text:
        return None
    txt = str(raw_text).strip()
    m = re.search(r"```(?:json)?\s*(\[[\s\S]*?\])\s*```", txt, re.IGNORECASE)
    if m:
        try:
            obj = json.loads(m.group(1))
            if isinstance(obj, list):
                return obj
        except json.JSONDecodeError:
            pass
    # تلاش برای یافتن طولانی‌ترین آرایهٔ معتبر بین [ و ]
    decoder = json.JSONDecoder()
    for i, ch in enumerate(txt):
        if ch == "[":
            try:
                obj, _ = decoder.raw_decode(txt[i:])
                if isinstance(obj, list):
                    return obj
            except json.JSONDecodeError:
                continue
    return None


@personal_tasks_bp.route("/api/personal-tasks/ai-plan", methods=["POST"])
def ai_generate_personal_plan():
    """پیشنهاد برنامهٔ تسک شخصی و زمان‌بندی پومودورو با کمک AI (با فالبک قطعی)."""
    from backend.rate_limit import client_ip, rate_limited
    _uid = _session_user_id()
    if rate_limited(f"ai-plan:u{_uid}" if _uid else f"ai-plan:ip{client_ip()}",
                    30 if _uid else 10, 60):
        return jsonify({
            "success": False,
            "error": "درخواست‌ها پشت سر هم زیاد شد؛ کمی صبر کن و دوباره تلاش کن.",
            "rate_limited": True,
        }), 429
    data = request.json or {}
    goal = re.sub(r"[\x00-\x1f\x7f<>`]", " ", str(data.get("goal") or "")).strip()[:300]
    grade = str(data.get("grade") or "8").strip()
    if grade not in ("7", "8", "9"):
        grade = "8"
    try:
        total_minutes = max(15, min(240, int(data.get("total_minutes") or 60)))
    except (TypeError, ValueError):
        total_minutes = 60

    if not goal:
        return jsonify({"success": False, "error": "لطفاً هدف یا مبحث مورد نظر خود را بنویسید"}), 400

    try:
        from backend.chat_ai import _ai_chat
        from backend.ai_brain import build_unified_ai_context
        from backend.persian_guard import (
            enforce as enforce_persian,
            extract_final_persian_answer,
            looks_english,
            looks_foreign_start,
        )
        uid = _session_user_id()
        unified_ctx = build_unified_ai_context(uid, page_hint="برنامه‌ریز تسک شخصی") if uid else ""
        prompt = (
            "فقط یک آرایه JSON معتبر (بدون markdown و بدون توضیح اضافه) از ۲ تا ۴ تسک مطالعاتی کوچک و قابل اجرا "
            "برای یک دانش‌آموز پایه "
            f"{grade} با هدف زیر و زمان کل حدود {total_minutes} دقیقه بساز.\n"
            + (f"پروفایل و نقاط ضعف دانش‌آموز:\n{unified_ctx}\n" if unified_ctx else "")
            + f"هدف دانش‌آموز: {goal}\n"
            "هر تسک دقیقاً این کلیدها را داشته باشد:\n"
            '[{"title":"...", "description":"...", "estimated_pomodoros":1, "focus_minutes":25, "priority":"high|normal|low"}]'
        )
        sys_prompt = enforce_persian(
            "تو مربی برنامه‌ریزی درسی و تکنیک پومودورو برای ریاضی متوسطه اول هستی. "
            "تمام عنوان‌ها و توضیح‌ها باید به فارسی روان باشند. خروجی فقط JSON array باشد."
        )
        raw, err, model_used = _ai_chat(
            [
                {"role": "system", "content": sys_prompt},
                {"role": "user", "content": prompt},
            ],
            timeout=18,
            retries=1, feature="explain",
            max_tokens=800,
        )
        if not err and raw:
            cleaned = extract_final_persian_answer(raw) or raw
            parsed = _extract_json_array(cleaned)
            if isinstance(parsed, list) and parsed:
                tasks = []
                for item in parsed[:5]:
                    if not isinstance(item, dict) or not item.get("title"):
                        continue
                    title = str(item.get("title")).strip()[:140]
                    desc = str(item.get("description") or "").strip()[:400]
                    if looks_english(title) or looks_foreign_start(title):
                        continue
                    if desc and (looks_english(desc) or looks_foreign_start(desc)):
                        desc = ""
                    pr = str(item.get("priority") or "normal").strip()
                    if pr not in ("high", "normal", "low"):
                        pr = "normal"
                    try:
                        est = max(1, min(6, int(item.get("estimated_pomodoros") or 1)))
                    except (TypeError, ValueError):
                        est = 1
                    try:
                        fmin = max(10, min(60, int(item.get("focus_minutes") or 25)))
                    except (TypeError, ValueError):
                        fmin = 25
                    tasks.append({
                        "title": title,
                        "description": desc,
                        "estimated_pomodoros": est,
                        "focus_minutes": fmin,
                        "priority": pr,
                    })
                if tasks:
                    try:
                        from backend.ai_memory import remember
                        if uid:
                            remember(
                                int(uid), "insight",
                                "برنامه‌ریز هوشمند تسک‌ها را پیشنهاد داد: "
                                + "؛ ".join(t["title"][:60] for t in tasks[:3]),
                                context={"goal": goal, "grade": grade, "source": "planner"},
                                importance=2, actor="planner",
                            )
                    except Exception:
                        pass
                    return jsonify({"success": True, "source": "ai", "model": model_used, "tasks": tasks})
    except Exception:
        logger.debug("Personal AI plan fell back to deterministic template", exc_info=True)

    return jsonify({
        "success": True,
        "source": "fallback",
        "model": "",
        "tasks": _fallback_personal_plan(goal, grade, total_minutes),
    })
