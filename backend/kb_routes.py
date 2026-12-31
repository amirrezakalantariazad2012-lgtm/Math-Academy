# -*- coding: utf-8 -*-
"""Knowledge Base API Blueprint — راند ۳۰.

Endpointهای فقط-خواندنی برای نمایش Knowledge Base در پنل ادمین و ابزار
دیباگ. همه‌ی endpointها نیاز به نشست معتبر دارند (به‌جز /api/kb/stats که
public-ish است برای نمایش در پنل ادمین).

Endpointها:
- GET  /api/kb/stats                       — آمار کلی
- GET  /api/kb/chapters?grade=8&kind=official — لیست فصل‌ها
- GET  /api/kb/chapter/<grade>/<kind>/<num> — جزئیات یک فصل
- GET  /api/kb/search?q=...&grade=...&kind=... — جست‌وجوی آزاد
- POST /api/kb/context                       — Context Retrieval برای AI
- GET  /api/kb/prereq/<grade>/<kind>/<num>  — زنجیره‌ی پیش‌نیاز
- GET  /api/kb/insights                      — pre-onboarding برای UI کاربر
"""
from __future__ import annotations

import logging

from flask import Blueprint, jsonify, request

logger = logging.getLogger("app.kb_routes")

kb_bp = Blueprint("kb", __name__)


def _safe_kb():
    try:
        from backend.knowledge_base import get_kb
        return get_kb()
    except Exception:
        return None


def _require_session() -> int | None:
    """بررسی نشست — برمی‌گرداند user_id یا None."""
    try:
        from backend.auth_session import current_user_id
        return current_user_id()
    except Exception:
        return None


@kb_bp.route("/api/kb/stats")
def kb_stats():
    kb = _safe_kb()
    if not kb:
        return jsonify({
            "available": False,
            "reason": "knowledge_base_module_unavailable",
        })
    try:
        stats = kb.stats()
        return jsonify({"available": True, **stats})
    except Exception as exc:
        logger.warning("/api/kb/stats failed: %s", exc)
        return jsonify({"available": False, "reason": "knowledge_base_unavailable"}), 500


@kb_bp.route("/api/kb/chapters")
def kb_chapters():
    grade = (request.args.get("grade") or "").strip()
    kind = (request.args.get("kind") or "official").strip()
    if grade not in ("7", "8", "9"):
        return jsonify({"error": "grade باید 7، 8 یا 9 باشد"}), 400
    if kind not in ("official", "sampad"):
        return jsonify({"error": "kind باید official یا sampad باشد"}), 400
    kb = _safe_kb()
    if not kb:
        return jsonify({"error": "knowledge_base_unavailable"}), 503
    chapters = kb.chapters(grade, kind)
    return jsonify({
        "grade": grade,
        "kind": kind,
        "chapters": [
            {
                "num": c["num"],
                "title": c["title"],
                "pages": c.get("pages"),
                "concepts": c.get("concepts") or [],
                "prereq": c.get("prereq") or [],
            }
            for c in chapters
        ],
    })


@kb_bp.route("/api/kb/chapter/<grade>/<kind>/<int:num>")
def kb_chapter_detail(grade: str, kind: str, num: int):
    if grade not in ("7", "8", "9"):
        return jsonify({"error": "grade نامعتبر"}), 400
    if kind not in ("official", "sampad"):
        return jsonify({"error": "kind نامعتبر"}), 400
    kb = _safe_kb()
    if not kb:
        return jsonify({"error": "knowledge_base_unavailable"}), 503
    ch = kb.chapter(grade, kind, num)
    if not ch:
        return jsonify({"error": "chapter_not_found"}), 404
    raw_text = kb.raw_text(grade, kind, num)
    # محدود کردن raw_text در API (تا ۳۰۰۰ کاراکتر برای نمایش)
    return jsonify({
        "grade": grade,
        "kind": kind,
        "chapter": {
            "num": ch["num"],
            "title": ch["title"],
            "pages": ch.get("pages"),
            "concepts": ch.get("concepts") or [],
            "prereq": ch.get("prereq") or [],
        },
        "raw_text_preview": (raw_text[:3000] + "…") if len(raw_text) > 3000 else raw_text,
        "raw_text_length": len(raw_text),
        "prereq_chain": kb.prereq_chain(grade, kind, num),
    })


@kb_bp.route("/api/kb/search")
def kb_search():
    q = (request.args.get("q") or "").strip()[:200]
    grade = (request.args.get("grade") or "").strip() or None
    kind = (request.args.get("kind") or "").strip() or None
    if len(q) < 2:
        return jsonify({"error": "query خیلی کوتاه"}), 400
    if grade and grade not in ("7", "8", "9"):
        return jsonify({"error": "grade نامعتبر"}), 400
    if kind and kind not in ("official", "sampad"):
        return jsonify({"error": "kind نامعتبر"}), 400
    kb = _safe_kb()
    if not kb:
        return jsonify({"error": "knowledge_base_unavailable"}), 503
    try:
        hits = kb.search(q, grade=grade, kind=kind, max_results=20)
    except Exception as exc:
        logger.warning("/api/kb/search failed: %s", exc)
        return jsonify({"error": "خطای داخلی سرور"}), 500
    return jsonify({"query": q, "hits": hits, "count": len(hits)})


@kb_bp.route("/api/kb/context", methods=["POST"])
def kb_context():
    """POST: {grade, kind, chapter_num, topic, query, max_chars} → Context Retrieval."""
    body = request.get_json(silent=True) or {}
    grade = (body.get("grade") or "").strip()
    kind = (body.get("kind") or "official").strip()
    chapter_num = body.get("chapter_num")
    topic = body.get("topic")
    query = body.get("query")
    try:
        max_chars = max(200, min(8000, int(body.get("max_chars") or 2000)))
    except (TypeError, ValueError):
        max_chars = 2000
    if grade not in ("7", "8", "9"):
        return jsonify({"error": "grade نامعتبر"}), 400
    if kind not in ("official", "sampad"):
        return jsonify({"error": "kind نامعتبر"}), 400
    kb = _safe_kb()
    if not kb:
        return jsonify({"error": "knowledge_base_unavailable"}), 503
    if chapter_num is not None:
        try:
            chapter_num = int(chapter_num)
        except (TypeError, ValueError):
            return jsonify({"error": "chapter_num باید عدد باشد"}), 400
    try:
        ctx = kb.context_for(
            grade=grade, kind=kind,
            chapter_num=chapter_num, topic=topic, query=query,
            max_chars=max_chars,
        )
    except Exception as exc:
        logger.warning("/api/kb/context failed: %s", exc)
        return jsonify({"error": "خطای داخلی سرور"}), 500
    return jsonify(ctx)


@kb_bp.route("/api/kb/prereq/<grade>/<kind>/<int:num>")
def kb_prereq(grade: str, kind: str, num: int):
    if grade not in ("7", "8", "9"):
        return jsonify({"error": "grade نامعتبر"}), 400
    if kind not in ("official", "sampad"):
        return jsonify({"error": "kind نامعتبر"}), 400
    kb = _safe_kb()
    if not kb:
        return jsonify({"error": "knowledge_base_unavailable"}), 503
    chain = kb.prereq_chain(grade, kind, num)
    # عنوان‌های فصل‌های chain
    chapters_info = []
    for ch_num in chain:
        ch = kb.chapter(grade, kind, ch_num)
        if ch:
            chapters_info.append({
                "num": ch["num"],
                "title": ch["title"],
                "concepts": ch.get("concepts") or [],
            })
    return jsonify({
        "grade": grade,
        "kind": kind,
        "chapter_num": num,
        "prereq_chain": chain,
        "chapters_info": chapters_info,
    })


@kb_bp.route("/api/kb/insights")
def kb_insights():
    """پیشنهاد فصل مرور برای کاربر فعلی — UI کاربر برای نمایش بانه «مرور»."""
    uid = _require_session()
    if not uid or uid <= 0:
        return jsonify({"error": "نشست نامعتبر"}), 401
    grade = (request.args.get("grade") or "").strip() or None
    is_sampad = (request.args.get("is_sampad") or "").lower() in ("1", "true", "yes")
    if not grade:
        # try from profile
        try:
            from backend.user_state import get_user_profile
            prof = get_user_profile(uid) or {}
            grade = prof.get("grade")
            is_sampad = bool(prof.get("is_sampad"))
        except Exception:
            grade = None
    try:
        from backend.chat_kb_context import get_kb_insights_for_user
        out = get_kb_insights_for_user(uid, grade=grade, is_sampad=is_sampad)
    except Exception as exc:
        logger.warning("/api/kb/insights failed: %s", exc)
        return jsonify({"available": False, "reason": "knowledge_base_unavailable"}), 500
    return jsonify(out)
