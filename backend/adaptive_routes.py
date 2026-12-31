# -*- coding: utf-8 -*-
"""Adaptive Engine API — راند ۳۱ (فاز ۱۰-۱۳).

Endpoints:
- GET  /api/adaptive/weak-prereqs?grade=&kind=  — فصل‌های ضعیف + پیش‌نیازهای ضعیف
- GET  /api/adaptive/remedial-path?grade=&kind=&chapter_num=  — مسیر جبرانی
- GET  /api/adaptive/next-topic?grade=&kind=    — فصل بعدی پیشنهادی
- GET  /api/adaptive/review?grade=&kind=        — فصل‌های نیازمند مرور
- GET  /api/adaptive/difficulty?topic_id=        — پیشنهاد difficulty
- GET  /api/adaptive/overview?grade=&kind=       — خلاصهٔ کامل برای داشبورد

همه‌ی endpointها نشست لازم دارند (به‌جز levels که برای UI عمومی است).
"""
from __future__ import annotations

import logging

from flask import Blueprint, jsonify, request

logger = logging.getLogger("app.adaptive_routes")

adaptive_bp = Blueprint("adaptive_engine", __name__)


def _require_session() -> int | None:
    try:
        from backend.auth_session import current_user_id
        return current_user_id()
    except Exception:
        return None


def _resolve_grade_kind(body_grade: str | None = None,
                         body_kind: str | None = None) -> tuple[str | None, str]:
    """اگر body نبود، از پروفایل کاربر بخوان."""
    uid = _require_session()
    grade, kind = body_grade, body_kind or "official"
    if (not grade or not body_kind) and uid:
        try:
            from backend.user_state import get_user_profile
            prof = get_user_profile(uid) or {}
            if not grade:
                grade = prof.get("grade")
            if not body_kind and prof.get("is_sampad"):
                kind = "sampad"
        except Exception:
            pass
    return grade, kind


@adaptive_bp.route("/api/adaptive/weak-prereqs")
def adaptive_weak_prereqs():
    uid = _require_session()
    if not uid:
        return jsonify({"error": "نشست لازم است"}), 401
    grade = (request.args.get("grade") or "").strip() or None
    kind = (request.args.get("kind") or "").strip() or None
    grade, kind = _resolve_grade_kind(grade, kind)
    if grade not in ("7", "8", "9"):
        return jsonify({"error": "grade باید ۷، ۸ یا ۹ باشد"}), 400
    from backend.adaptive_engine import compute_weak_prereqs
    try:
        out = compute_weak_prereqs(uid, grade, kind)
    except Exception as exc:
        logger.warning("/api/adaptive/weak-prereqs failed: %s", exc)
        return jsonify({"error": "خطای داخلی سرور"}), 500
    return jsonify(out)


@adaptive_bp.route("/api/adaptive/remedial-path")
def adaptive_remedial_path():
    uid = _require_session()
    if not uid:
        return jsonify({"error": "نشست لازم است"}), 401
    grade = (request.args.get("grade") or "").strip() or None
    kind = (request.args.get("kind") or "").strip() or None
    chapter_num = request.args.get("chapter_num")
    if chapter_num:
        try:
            chapter_num = int(chapter_num)
        except ValueError:
            chapter_num = None
    grade, kind = _resolve_grade_kind(grade, kind)
    if grade not in ("7", "8", "9"):
        return jsonify({"error": "grade باید ۷، ۸ یا ۹ باشد"}), 400
    from backend.adaptive_engine import suggest_remedial_path
    try:
        out = suggest_remedial_path(uid, grade, kind, chapter_num)
    except Exception as exc:
        logger.warning("/api/adaptive/remedial-path failed: %s", exc)
        return jsonify({"error": "خطای داخلی سرور"}), 500
    return jsonify(out)


@adaptive_bp.route("/api/adaptive/next-topic")
def adaptive_next_topic():
    uid = _require_session()
    if not uid:
        return jsonify({"error": "نشست لازم است"}), 401
    grade = (request.args.get("grade") or "").strip() or None
    kind = (request.args.get("kind") or "").strip() or None
    grade, kind = _resolve_grade_kind(grade, kind)
    if grade not in ("7", "8", "9"):
        return jsonify({"error": "grade باید ۷، ۸ یا ۹ باشد"}), 400
    from backend.adaptive_engine import suggest_next_topic
    try:
        out = suggest_next_topic(uid, grade, kind)
    except Exception as exc:
        logger.warning("/api/adaptive/next-topic failed: %s", exc)
        return jsonify({"error": "خطای داخلی سرور"}), 500
    return jsonify(out)


@adaptive_bp.route("/api/adaptive/review")
def adaptive_review():
    uid = _require_session()
    if not uid:
        return jsonify({"error": "نشست لازم است"}), 401
    grade = (request.args.get("grade") or "").strip() or None
    kind = (request.args.get("kind") or "").strip() or None
    grade, kind = _resolve_grade_kind(grade, kind)
    if grade not in ("7", "8", "9"):
        return jsonify({"error": "grade باید ۷، ۸ یا ۹ باشد"}), 400
    from backend.adaptive_engine import suggest_review
    try:
        out = suggest_review(uid, grade, kind)
    except Exception as exc:
        logger.warning("/api/adaptive/review failed: %s", exc)
        return jsonify({"error": "خطای داخلی سرور"}), 500
    return jsonify(out)


@adaptive_bp.route("/api/adaptive/difficulty")
def adaptive_difficulty():
    uid = _require_session()
    if not uid:
        return jsonify({"error": "نشست لازم است"}), 401
    try:
        topic_id = int(request.args.get("topic_id") or 0)
    except (TypeError, ValueError):
        return jsonify({"error": "topic_id باید عدد باشد"}), 400
    if not topic_id:
        return jsonify({"error": "topic_id لازم است"}), 400
    from backend.adaptive_engine import suggest_difficulty_adjustment
    try:
        out = suggest_difficulty_adjustment(uid, topic_id)
    except Exception as exc:
        logger.warning("/api/adaptive/difficulty failed: %s", exc)
        return jsonify({"error": "خطای داخلی سرور"}), 500
    return jsonify(out)


@adaptive_bp.route("/api/adaptive/overview")
def adaptive_overview():
    """خلاصهٔ کامل — برای داشبورد کاربر."""
    uid = _require_session()
    if not uid:
        return jsonify({"error": "نشست لازم است"}), 401
    grade = (request.args.get("grade") or "").strip() or None
    kind = (request.args.get("kind") or "").strip() or None
    grade, kind = _resolve_grade_kind(grade, kind)
    if grade not in ("7", "8", "9"):
        return jsonify({"error": "grade باید ۷، ۸ یا ۹ باشد"}), 400
    from backend.adaptive_engine import (
        compute_weak_prereqs, suggest_remedial_path, suggest_next_topic,
        suggest_review,
    )
    try:
        weak = compute_weak_prereqs(uid, grade, kind)
        remedial = suggest_remedial_path(uid, grade, kind)
        next_t = suggest_next_topic(uid, grade, kind)
        review = suggest_review(uid, grade, kind)
        return jsonify({
            "grade": grade, "kind": kind,
            "weak_prereqs": weak,
            "remedial_path": remedial,
            "next_topic": next_t,
            "review": review,
        })
    except Exception as exc:
        logger.warning("/api/adaptive/overview failed: %s", exc)
        return jsonify({"error": "خطای داخلی سرور"}), 500
