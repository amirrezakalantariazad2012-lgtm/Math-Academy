# -*- coding: utf-8 -*-
"""Tutor + Review API Routes — راند ۳۲.

Endpoints:
  POST /api/tutor/teach     {lesson_id, focus?}        — آموزش عمیق معلم‌گونه
  POST /api/tutor/explain   {lesson_id?, question}     — توضیح چرایی
  POST /api/tutor/example   {lesson_id, difficulty?}   — مثال جدید + ولیدیشن
  POST /api/tutor/mistake   {lesson_id?, question, chosen?, correct?} — تحلیل خطا
  POST /api/tutor/advanced  {lesson_id}                — عمق سمپادی
  POST /api/tutor/remediation {topic_title, lesson_id?} — درس جبرانی
  POST /api/tutor/next-step {topic_title?}             — توصیه‌ی گام بعدی

  GET  /api/review/plan                                — نقشه‌ی مرور
  POST /api/review/start                               — شروع جلسه‌ی مرور
  POST /api/review/complete   {results}                — ثبت پایان جلسه

همه‌ی endpointها نشست لازم دارند. جریان AI روی همان زیرساخت
Gemini واحد برنامه (chat_ai._ai_chat → gemini_api) است.
"""
from __future__ import annotations

import logging

from flask import Blueprint, jsonify, request

logger = logging.getLogger("app.tutor_routes")

tutor_bp = Blueprint("ai_tutor", __name__)
review_bp = Blueprint("review_engine", __name__)


def _require_session() -> int | None:
    try:
        from backend.auth_session import current_user_id
        return current_user_id()
    except Exception:
        return None


def _need_uid():
    uid = _require_session()
    if not uid:
        return None, (jsonify({"success": False, "error": "ابتدا وارد حساب خودت شوید"}), 401)
    return uid, None


# ───────────────────────── tutor ─────────────────────────

@tutor_bp.route("/api/tutor/teach", methods=["POST"])
def tutor_teach_route():
    uid, err = _need_uid()
    if err:
        return err
    data = request.json or {}
    lesson_id = (data.get("lesson_id") or "").strip()
    if not lesson_id:
        return jsonify({"success": False, "error": "شناسه‌ی درس لازم است"}), 400
    focus = (data.get("focus") or "").strip() or None
    from backend.ai_tutor import tutor_teach
    out = tutor_teach(uid, lesson_id, focus)
    return jsonify(out), (200 if out.get("success") else 502)


@tutor_bp.route("/api/tutor/explain", methods=["POST"])
def tutor_explain_route():
    uid, err = _need_uid()
    if err:
        return err
    data = request.json or {}
    question = (data.get("question") or "").strip()
    if not question:
        return jsonify({"success": False, "error": "سؤال یا نکته‌ای برای توضیح لازم است"}), 400
    lesson_id = (data.get("lesson_id") or "").strip() or None
    from backend.ai_tutor import tutor_explain
    out = tutor_explain(uid, lesson_id, question)
    return jsonify(out), (200 if out.get("success") else 502)


@tutor_bp.route("/api/tutor/socratic", methods=["POST"])
def tutor_socratic_route():
    """راند ۵۴: نردبان سقراطی — جواب کامل فقط بعد از ۳ تلاش (در کد enforce)."""
    uid, err = _need_uid()
    if err:
        return err
    data = request.json or {}
    question = (data.get("question") or "").strip()
    if not question:
        return jsonify({"success": False, "error": "سؤال لازم است"}), 400
    if len(question) > 2000:
        return jsonify({"success": False, "error": "سؤال بیش از حد طولانی است"}), 400
    try:
        attempt_count = max(0, min(10, int(data.get("attempt_count") or 0)))
    except (TypeError, ValueError):
        attempt_count = 0
    lesson_id = (data.get("lesson_id") or "").strip() or None
    student_attempt = (data.get("student_attempt") or "").strip()[:1000] or None
    from backend.ai_tutor import tutor_socratic
    out = tutor_socratic(uid, question, attempt_count, lesson_id, student_attempt)
    return jsonify(out), (200 if out.get("success") else 502)


@tutor_bp.route("/api/tutor/example", methods=["POST"])
def tutor_example_route():
    uid, err = _need_uid()
    if err:
        return err
    data = request.json or {}
    lesson_id = (data.get("lesson_id") or "").strip()
    if not lesson_id:
        return jsonify({"success": False, "error": "شناسه‌ی درس لازم است"}), 400
    difficulty = (data.get("difficulty") or "متوسط").strip()
    from backend.ai_tutor import tutor_example
    out = tutor_example(uid, lesson_id, difficulty)
    return jsonify(out), (200 if out.get("success") else 502)


@tutor_bp.route("/api/tutor/mistake", methods=["POST"])
def tutor_mistake_route():
    uid, err = _need_uid()
    if err:
        return err
    data = request.json or {}
    question = (data.get("question") or "").strip()
    if not question:
        return jsonify({"success": False, "error": "متن سؤال لازم است"}), 400
    from backend.ai_tutor import tutor_mistake
    out = tutor_mistake(
        uid, question,
        chosen=(data.get("chosen") or None),
        correct=(data.get("correct") or None),
        lesson_id=(data.get("lesson_id") or "").strip() or None,
    )
    return jsonify(out), (200 if out.get("success") else 502)


@tutor_bp.route("/api/tutor/advanced", methods=["POST"])
def tutor_advanced_route():
    uid, err = _need_uid()
    if err:
        return err
    data = request.json or {}
    lesson_id = (data.get("lesson_id") or "").strip()
    if not lesson_id:
        return jsonify({"success": False, "error": "شناسه‌ی درس لازم است"}), 400
    from backend.ai_tutor import tutor_advanced
    out = tutor_advanced(uid, lesson_id)
    return jsonify(out), (200 if out.get("success") else 502)


@tutor_bp.route("/api/tutor/remediation", methods=["POST"])
def tutor_remediation_route():
    uid, err = _need_uid()
    if err:
        return err
    data = request.json or {}
    topic_title = (data.get("topic_title") or "").strip()
    if not topic_title:
        return jsonify({"success": False, "error": "عنوان مبحث لازم است"}), 400
    from backend.ai_tutor import tutor_remediation
    out = tutor_remediation(uid, topic_title, (data.get("lesson_id") or "").strip() or None)
    return jsonify(out), (200 if out.get("success") else 502)


@tutor_bp.route("/api/tutor/next-step", methods=["POST"])
def tutor_next_step_route():
    uid, err = _need_uid()
    if err:
        return err
    data = request.json or {}
    from backend.ai_tutor import tutor_next_step
    out = tutor_next_step(uid, (data.get("topic_title") or "").strip() or None)
    return jsonify(out), (200 if out.get("success") else 502)


@tutor_bp.route("/api/tutor/solver", methods=["POST"])
def tutor_solver_route():
    """راند ۳۳ — نوار معلم AI در صفحهٔ حل سوال هوشمند.

    body: {topic_title, action: teach|example|advanced|mistake,
           question?, chosen?, correct?, difficulty?}
    """
    uid, err = _need_uid()
    if err:
        return err
    data = request.json or {}
    topic_title = (data.get("topic_title") or "").strip()
    if not topic_title:
        return jsonify({"success": False, "error": "عنوان مبحث لازم است"}), 400
    from backend.ai_tutor import tutor_solver_module
    out = tutor_solver_module(
        uid, topic_title, (data.get("action") or "teach"),
        question=(data.get("question") or "").strip() or None,
        chosen=(data.get("chosen") or "").strip() or None,
        correct=(data.get("correct") or "").strip() or None,
        difficulty=(data.get("difficulty") or "متوسط").strip(),
    )
    return jsonify(out), (200 if out.get("success") else 502)


@tutor_bp.route("/api/tutor/tool", methods=["POST"])
def tutor_tool_route():
    """راند ۳۴ — معلم context-aware برای تک‌تک ابزارهای حل‌گر.

    body: {topic_title, tool_action, question,
           inputs?: {x: 10, y: 50}, result_text?: 'خلاصهٔ خروجی همان لحظه'}
    """
    uid, err = _need_uid()
    if err:
        return err
    data = request.json or {}
    topic_title = (data.get("topic_title") or "").strip()
    tool_action = (data.get("tool_action") or "").strip()
    question = (data.get("question") or "").strip()
    if not topic_title:
        return jsonify({"success": False, "error": "عنوان مبحث لازم است"}), 400
    if not question:
        return jsonify({"success": False, "error": "سؤالت را بنویس"}), 400
    inputs = data.get("inputs") if isinstance(data.get("inputs"), dict) else None
    from backend.ai_tutor import tutor_tool
    out = tutor_tool(
        uid, topic_title, tool_action, question,
        inputs=inputs,
        result_text=(data.get("result_text") or "").strip() or None,
    )
    return jsonify(out), (200 if out.get("success") else 502)


@tutor_bp.route("/api/tutor/exam", methods=["POST"])
def tutor_exam_route():
    """راند ۳۶ — معلم context-aware در آزمون (بدون فاش‌کردن جواب).

    body: {topic_title, question, options?: [...], chosen?: 'الف)', difficulty?: 'متوسط'}
    """
    uid, err = _need_uid()
    if err:
        return err
    data = request.json or {}
    topic_title = (data.get("topic_title") or "").strip()
    question = (data.get("question") or "").strip()
    if not topic_title or not question:
        return jsonify({"success": False, "error": "سؤال آزمون ناقص است"}), 400
    options = data.get("options") if isinstance(data.get("options"), list) else None
    from backend.ai_tutor import tutor_exam
    out = tutor_exam(
        uid, topic_title, question,
        options=options,
        chosen=(data.get("chosen") or "").strip() or None,
        difficulty=(data.get("difficulty") or "").strip() or None,
    )
    return jsonify(out), (200 if out.get("success") else 502)


# ───────────────────────── review ─────────────────────────

@review_bp.route("/api/review/plan", methods=["GET"])
def review_plan_route():
    uid, err = _need_uid()
    if err:
        return err
    from backend.review_engine import build_review_plan
    return jsonify({"success": True, "plan": build_review_plan(uid)})


@review_bp.route("/api/review/start", methods=["POST"])
def review_start_route():
    uid, err = _need_uid()
    if err:
        return err
    from backend.review_engine import start_review_session
    out = start_review_session(uid)
    if not out.get("success"):
        # صف مرور خالی خطا نیست (راند ۳ / QA P2-4): ۲۰۰ با empty تا UI
        # پیام دوستانه نشان دهد، نه ۴۰۰ بی‌بازخورد در کنسول.
        plan = out.get("plan") or {}
        if not plan.get("available"):
            return jsonify({
                **out,
                "success": False,
                "empty": True,
                "exercises": [],
                "error": out.get("error") or "الان چیزی برای مرور فوری نداری — عالی! 🎉",
            }), 200
    return jsonify(out), (200 if out.get("success") else 400)


@review_bp.route("/api/review/complete", methods=["POST"])
def review_complete_route():
    uid, err = _need_uid()
    if err:
        return err
    data = request.json or {}
    results = data.get("results")
    if not isinstance(results, list) or not results:
        return jsonify({"success": False, "error": "نتایج ارسال نشد"}), 400
    from backend.review_engine import complete_review_session
    out = complete_review_session(uid, results)
    if not out.get("success"):
        return jsonify(out), 400
    # XP سمت سرور — داخل قفل کاربر؛ اول ذخیرهٔ state، سپس ثبت XP
    try:
        from backend.gamification import award_xp, _load_state, _save_state
        from backend.learning_path import register_activity_xp
        from backend.user_state import state_lock
        xp_award = int(out.get("xpAward", 0) or 0)
        with state_lock(uid):
            state = _load_state(uid)
            learning = state.get("learning") or {}
            gam = register_activity_xp(learning, xp_award)
            state["learning"] = learning
            _save_state(uid, state)
            new_xp = award_xp(uid, xp_award, update_streak=False)
        out["xp"] = new_xp
        out["streak"] = gam.get("streak")
        out["dailyXp"] = gam.get("dailyXp")
        out["goalMet"] = gam.get("goalMet")
        try:
            from backend.learning_path import level_for_xp
            before = level_for_xp(max(0, new_xp - xp_award))
            after = level_for_xp(new_xp)
            out["levelUp"] = bool(after["level"] > before["level"])
            out["levelInfo"] = after
        except Exception:
            out["levelUp"] = False
    except Exception:
        logger.exception("review complete: xp award failed")
    return jsonify(out)
