"""ai_memory.py — راند ۴۹: حافظهٔ مشترکِ همهٔ هوش‌های مصنوعی برنامه.

هر AI (چت‌بات طوطی، مرور آزمون، برنامه‌ریز هوشمند، دستیار زندهٔ جمنای،
بریفینگ خانه و …) برای هر کاربر به همین یک حافظه می‌نویسد و از همین یک
حافظه می‌خواند؛ به این ترتیب هر هوشی که جلو بیاید، «ادامهٔ» هوش قبلی است و
حافظه‌اش یکسان است.

جدول: ai_memory(id, user_id, kind, actor, content, context, importance, expires_at, created_at)
  kind     = دستهٔ خاطره (weak_topic | strength | preference | goal | mistake_pattern | note | insight | event)
  actor    = کدام هوش این را نوشته است (chat / quiz_review / planner / live_assistant / briefing / system)
  content  = متن خاطره
  context  = JSON رشته‌ای؛ اطلاعات جانبی (مبحث، پایه، منبع)
  importance = 1..5 (5 = خیلی مهم، دیر فراموش می‌شود)
  expires_at = خاطره‌های کم‌اهمیت بعد از N روز خودکار حذف می‌شوند (NULL = همیشه بماند)

API:
  POST /api/ai/memory            {kind, content, context?, importance?, actor?} → ثبت
  GET  /api/ai/memory            ?limit=  → خواندن خاطره‌های فعال کاربر جاری
  GET  /api/ai/memory/context    → بلوک متن آماده برای تزریق به system prompt هر AI
  DELETE /api/ai/memory/<id>     → حذف یک خاطره
"""

from __future__ import annotations

import json
import time
import uuid
from typing import Any

from flask import Blueprint, jsonify, request

from backend.auth_session import current_user_id
from backend.database import get_db

bp = Blueprint("ai_memory", __name__, url_prefix="/api/ai/memory")

_KINDS = {
    "weak_topic", "strength", "preference", "goal",
    "mistake_pattern", "note", "insight", "event",
}
_ACTORS = {
    "chat", "quiz_review", "planner", "live_assistant",
    "briefing", "system", "teacher", "student",
}
MAX_CONTENT = 500          # خاطره‌ها کوتاه‌اند؛ بلندترین حافظه در context ذخیره می‌شود
MAX_CONTEXT = 2000
DEFAULT_LIMIT = 40
ABSOLUTE_LIMIT = 120

_SCHEMA_READY = False

KIND_FA = {
    "weak_topic": "نقطهٔ ضعف",
    "strength": "نقطهٔ قوت",
    "preference": "ترجیح دانش‌آموز",
    "goal": "هدف",
    "mistake_pattern": "الگوی خطا",
    "note": "یادداشت",
    "insight": "بینش",
    "event": "رویداد",
}


def _ensure_schema() -> None:
    global _SCHEMA_READY
    if _SCHEMA_READY:
        return
    conn = get_db()
    try:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS ai_memory(
                id TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                kind TEXT NOT NULL,
                actor TEXT NOT NULL DEFAULT 'system',
                content TEXT NOT NULL,
                context TEXT DEFAULT '{}',
                importance INTEGER DEFAULT 3,
                expires_at REAL,
                created_at REAL
            )
            """
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_ai_memory_user ON ai_memory(user_id, created_at)")
        try:
            conn.commit()
        except Exception:
            pass
    finally:
        conn.close()          # راند ۴۹: نشتی اتصال pool
    _SCHEMA_READY = True


def _now() -> float:
    return time.time()


def _uid() -> str:
    return uuid.uuid4().hex


def _ttl_for(kind: str, importance: int) -> float | None:
    """خاطره‌های کم‌اهمیت عمر کوتاه دارند؛ مهم‌ها می‌مانند."""
    if importance >= 5:
        return None
    if kind in ("weak_topic", "mistake_pattern"):
        return 60 * 86400 if importance >= 4 else 30 * 86400   # ضعف‌ها: ۳۰–۶۰ روز
    if kind == "event":
        return 14 * 86400
    if kind == "note":
        return None if importance >= 4 else 45 * 86400
    if kind == "insight":
        return 90 * 86400
    return 60 * 86400


def remember(
    user_id: int,
    kind: str,
    content: str,
    context: dict | None = None,
    importance: int = 3,
    actor: str = "system",
    conn=None,
) -> dict:
    """ثبت یک خاطره — همهٔ ماژول‌های AI از همین تابع استفاده می‌کنند."""
    _ensure_schema()
    own = conn is None
    c = conn or get_db()
    try:
        content = str(content or "").strip()[:MAX_CONTENT]
        if not content:
            return {"ok": False, "error": "متن خاطره خالی است."}
        kind = kind if kind in _KINDS else "note"
        actor = actor if actor in _ACTORS else "system"
        importance = max(1, min(5, int(importance or 3)))
        ctx = json.dumps(context or {}, ensure_ascii=False)[:MAX_CONTEXT]
        expires = _ttl_for(kind, importance)
        row_id = _uid()
        c.execute(
            "INSERT INTO ai_memory(id,user_id,kind,actor,content,context,importance,expires_at,created_at)"
            " VALUES(?,?,?,?,?,?,?,?,?)",
            (
                row_id, int(user_id), kind, actor, content, ctx,
                importance, (_now() + expires) if expires else None, _now(),
            ),
        )
        if own:
            try:
                c.commit()
            except Exception:
                pass
            finally:
                c.close()     # راند ۴۹: نشتی اتصال pool
        return {"ok": True, "id": row_id}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _prune_expired(user_id: int) -> None:
    """حذف خاطره‌های منقضی (اکنون یا موقع خواندن)."""
    try:
        conn = get_db()
        try:
            conn.execute(
                "DELETE FROM ai_memory WHERE user_id=? AND expires_at IS NOT NULL AND expires_at<?",
                (int(user_id), _now()),
            )
            try:
                conn.commit()
            except Exception:
                pass
        finally:
            conn.close()      # راند ۴۹: نشتی اتصال pool
        conn = None
    except Exception:
        pass


def recall(user_id: int, limit: int = DEFAULT_LIMIT) -> list[dict]:
    """خاطره‌های فعال کاربر، جدیدترین اول."""
    _ensure_schema()
    _prune_expired(user_id)
    limit = max(1, min(ABSOLUTE_LIMIT, int(limit or DEFAULT_LIMIT)))
    conn = get_db()
    try:
        rows = conn.execute(
            "SELECT id,kind,actor,content,context,importance,created_at FROM ai_memory"
            " WHERE user_id=? ORDER BY importance DESC, created_at DESC LIMIT ?",
            (int(user_id), limit),
        ).fetchall()
    finally:
        conn.close()          # راند ۴۹: نشتی اتصال pool
    out = []
    for r in rows:
        d = dict(r) if not isinstance(r, dict) else r   # psycopg: dict؛ sqlite: tuple
        try:
            ctx = json.loads(d.get("context") or "{}")
        except Exception:
            ctx = {}
        out.append({
            "id": d.get("id"), "kind": d.get("kind"), "actor": d.get("actor"),
            "content": d.get("content"), "context": ctx,
            "importance": d.get("importance"), "created_at": d.get("created_at"),
        })
    return out


def recall_block(user_id: int, limit: int = DEFAULT_LIMIT) -> str:
    """بلوکِ متن آماده برای system prompt — هر AIای که جلو آمد همین را می‌بیند."""
    if not user_id or int(user_id) <= 0:
        return ""
    items = recall(user_id, limit)
    if not items:
        return ""
    by_actor = {
        "chat": "گفتگو با طوطی", "quiz_review": "مرور آزمون", "planner": "برنامه‌ریز",
        "live_assistant": "دستیار زنده", "briefing": "بریفینگ خانه", "system": "سیستم",
        "teacher": "معلم", "student": "خود دانش‌آموز",
    }
    lines = [
        "═══ حافظهٔ مشترک برنامه (همهٔ هوش‌ها این را می‌بینند) ═══",
        "این خاطره‌ها توسط هوش‌های مختلف برنامه دربارهٔ همین دانش‌آموز ثبت شده است؛",
        "پاسخ‌هایت باید با این حافظه هم‌خوان باشد و اگر لازم شد به آن ارجاع بده.",
    ]
    for it in items:
        tag = KIND_FA.get(it["kind"], it["kind"])
        who = by_actor.get(it["actor"], it["actor"])
        star = "★" * max(1, min(5, it["importance"]))
        lines.append(f"• [{tag} | {who} | {star}] {it['content']}")
    return "\n".join(lines)


def forget(user_id: int, memory_id: str) -> bool:
    try:
        conn = get_db()
        try:
            conn.execute(
                "DELETE FROM ai_memory WHERE id=? AND user_id=?",
                (str(memory_id), int(user_id)),
            )
            try:
                conn.commit()
            except Exception:
                pass
        finally:
            conn.close()      # راند ۴۹: نشتی اتصال pool
        return True
    except Exception:
        return False


# ─── روتهای API ───────────────────────────────────────────────

def _uid_of_request() -> int | None:
    uid = current_user_id()
    try:
        return int(uid) if uid else None
    except Exception:
        return None


@bp.route("", methods=["POST"])
def api_remember():
    uid = _uid_of_request()
    if not uid:
        return jsonify({"success": False, "error": "ابتدا وارد حساب شوید."}), 401
    data = request.get_json(silent=True) or {}
    res = remember(
        uid,
        data.get("kind") or "note",
        data.get("content") or "",
        context=data.get("context") or {},
        importance=data.get("importance") or 3,
        actor=data.get("actor") or "system",
    )
    if not res.get("ok"):
        return jsonify({"success": False, "error": res.get("error")}), 400
    return jsonify({"success": True, "id": res["id"]})


@bp.route("", methods=["GET"])
def api_recall():
    uid = _uid_of_request()
    if not uid:
        return jsonify({"success": False, "error": "ابتدا وارد حساب شوید."}), 401
    try:
        limit = int(request.args.get("limit", DEFAULT_LIMIT))
    except Exception:
        limit = DEFAULT_LIMIT
    return jsonify({"success": True, "items": recall(uid, limit)})


@bp.route("/context", methods=["GET"])
def api_recall_block():
    uid = _uid_of_request()
    if not uid:
        return jsonify({"success": False, "error": "ابتدا وارد حساب شوید."}), 401
    try:
        limit = int(request.args.get("limit", DEFAULT_LIMIT))
    except Exception:
        limit = DEFAULT_LIMIT
    return jsonify({"success": True, "block": recall_block(uid, limit)})


@bp.route("/<memory_id>", methods=["DELETE"])
def api_forget(memory_id: str):
    uid = _uid_of_request()
    if not uid:
        return jsonify({"success": False, "error": "ابتدا وارد حساب شوید."}), 401
    ok = forget(uid, memory_id)
    return jsonify({"success": ok})
