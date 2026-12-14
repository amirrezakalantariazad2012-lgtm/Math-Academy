# -*- coding: utf-8 -*-
"""Hint Engine API — راند ۳۱ (فاز ۱۷).

Endpoints:
- POST /api/hint/get     — Hint در سطح level 1-5 برای یک سؤال
- POST /api/hint/next    — Hint بعدی (level + 1) با حفظ state
- GET  /api/hint/levels  — توضیح سطح‌ها (برای نمایش در UI)
"""
from __future__ import annotations

import logging

from flask import Blueprint, jsonify, request

logger = logging.getLogger("app.hint_routes")

hint_bp = Blueprint("hint_engine", __name__)


def _require_session() -> int | None:
    try:
        from backend.auth_session import current_user_id
        return current_user_id()
    except Exception:
        return None


@hint_bp.route("/api/hint/levels")
def hint_levels():
    """سطح‌های Hint برای نمایش در UI."""
    return jsonify({
        "levels": [
            {"level": 1, "kind": "tiny_nudge",
             "label": "اشارهٔ کوچک",
             "description": "یک اشارهٔ کوتاه برای این که سؤال را دوباره بخوانی."},
            {"level": 2, "kind": "direction",
             "label": "جهت‌دهی",
             "description": "یک سؤال یا بازتاب برای حرکت در مسیر درست."},
            {"level": 3, "kind": "main_idea",
             "label": "ایدهٔ اصلی",
             "description": "نقشهٔ کلی روش حل، از کتاب درسی استخراج می‌شود."},
            {"level": 4, "kind": "next_step",
             "label": "قدم بعدی",
             "description": "یک گامِ مشخص و کوچک بعدی در حل."},
            {"level": 5, "kind": "solution",
             "label": "حل کامل",
             "description": "حل کامل و آموزشی — فقط وقتی Hintها کافی نبودند."},
        ]
    })


@hint_bp.route("/api/hint/get", methods=["POST"])
def hint_get():
    """دریافت Hint در سطح مشخص.

    Body:
        {
            "question": {q, options, type, topicId, ...},
            "level": 1-5,
            "concept": "اختیاری",
            "chapter_num": اختیاری,
            "grade": "7/8/9 اختیاری",
            "kind": "official/sampad اختیاری",
            "attempt_number": 1-,
            "use_ai": true/false  # برای Hint 4 و 5
        }
    """
    uid = _require_session()
    if not uid:
        return jsonify({"error": "نشست لازم است"}), 401
    body = request.get_json(silent=True) or {}
    question = body.get("question") or {}
    if not isinstance(question, dict):
        return jsonify({"error": "question باید dict باشد"}), 400

    try:
        level = int(body.get("level") or 1)
    except (TypeError, ValueError):
        level = 1
    if not 1 <= level <= 5:
        return jsonify({"error": "level باید ۱ تا ۵ باشد"}), 400

    # parse question metadata
    from backend.hint_engine import parse_question_metadata, get_hint
    meta = parse_question_metadata(question)
    concept = body.get("concept") or meta.get("concept")
    chapter_num = body.get("chapter_num") or meta.get("chapter_num")
    grade = body.get("grade") or meta.get("grade")
    kind = body.get("kind") or meta.get("kind") or "official"

    # read user grade + is_sampad from profile (fallback if body None)
    if not grade or not kind:
        try:
            from backend.user_state import get_user_profile
            prof = get_user_profile(uid) or {}
            if not grade:
                grade = prof.get("grade")
            if kind == "official" and prof.get("is_sampad"):
                kind = "sampad"
        except Exception:
            pass

    try:
        attempt_number = int(body.get("attempt_number") or 1)
    except (TypeError, ValueError):
        attempt_number = 1

    use_ai = bool(body.get("use_ai", level >= 4))

    try:
        hint = get_hint(
            level, question,
            concept=concept, chapter_num=chapter_num,
            grade=grade, kind=kind,
            attempt_number=attempt_number,
            use_ai=use_ai, user_id=uid,
            is_sampad=(kind == "sampad"),
        )
    except Exception as exc:
        logger.warning("/api/hint/get failed: %s", exc)
        return jsonify({"error": "خطا در ساخت Hint"}), 500

    return jsonify({
        "level": level,
        "hint": hint,
        "meta": {
            "concept": concept,
            "chapter_num": chapter_num,
            "grade": grade,
            "kind": kind,
            "question_type": meta.get("question_type"),
        },
    })


@hint_bp.route("/api/hint/next", methods=["POST"])
def hint_next():
    """Hint بعدی — اگر در level N بودیم، level N+1 می‌گیریم.

    Body:
        {
            "question": {...},
            "current_level": 1-4 (نه 5 — 5 یعنی solution و دیگر next ندارد)
            ...همانند hint_get
        }
    """
    body = request.get_json(silent=True) or {}
    try:
        current = int(body.get("current_level") or 1)
    except (TypeError, ValueError):
        current = 1
    next_level = min(5, current + 1)
    # copy + replace level
    new_body = dict(body)
    new_body.pop("current_level", None)
    new_body["level"] = next_level
    # delegate to hint_get logic
    request._cached_json = (new_body, new_body)
    return hint_get()
