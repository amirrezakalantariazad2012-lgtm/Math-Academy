"""راند ۳۸ — روت‌های حل‌گر هوشمند (Solver Routes)
===================================================
  POST /api/solver/solve      → حل ترکیبی (AI → Local Algorithm → Local DB → Guidance)
  GET  /api/solver/status     → وضعیت دوست‌داشتنی AI (بدون جزئیات فنی)
  GET  /api/solver/proofs/<g> → فهرست اثبات‌های تعاملی آن پایه
  POST /api/solver/proof/start→ شروع جلسهٔ اثبات تعاملی
  POST /api/solver/proof/step → اعتبارسنجی گام + hint + دلیل

همهٔ خروجی‌ها دوست‌داشتنی‌اند — هیچ پیام فنی (500/Timeout/ECONNRESET) به
دانش‌آموز نمی‌رسد.
"""
from __future__ import annotations

import logging

from flask import Blueprint, jsonify, request

logger = logging.getLogger("solver.routes")

solver_bp = Blueprint("solver_api", __name__)


def _session_user_id_or_zero() -> int:
    """هویت از نشست سرور (کوکی HttpOnly). بدون نشست → مهمان (۰): user_id کلاینت
    هرگز مبنای پایه/سطح دسترسی نیست و هرگز با int() خام ۵۰۰ نمی‌دهد."""
    try:
        from backend.auth_session import current_user_id
        uid = current_user_id()
        return int(uid) if uid else 0
    except Exception:
        return 0


@solver_bp.route("/api/solver/solve", methods=["POST"])
def api_solve():
    from backend.hybrid_solver import solve_question

    data = request.get_json(silent=True) or {}
    text = str(data.get("text") or "").strip()
    user_id = _session_user_id_or_zero()
    grade = data.get("grade")

    if not text:
        return jsonify({
            "ok": False,
            "error": "متن سؤال را بنویس تا حلش کنیم.",
        }), 400
    if len(text) > 1200:
        text = text[:1200]

    # پایه: برای کاربر واردشده مرجع = DB؛ مهمان = ورودی (باید ۷/۸/۹ باشد)
    from backend.hybrid_solver import _grade_of_user
    if user_id > 0:
        db_grade = _grade_of_user(user_id)
        if db_grade:
            grade = db_grade  # گیت سرورمحور — پایهٔ کلاینت نادیده گرفته می‌شود

    result = solve_question(user_id, grade, text)
    status = 200 if result.get("ok") else 400
    return jsonify(result), status


@solver_bp.route("/api/solver/status", methods=["GET"])
def api_status():
    """وضعیت برای UI — برای تصمیم سریع فرانت (شبکه/AI) بدون هراس خطا."""
    from backend.hybrid_solver import ai_status
    from backend.solver_cache import stats as cache_stats
    probe = request.args.get("probe") == "1"
    st = ai_status(probe=probe)
    return jsonify({
        "ok": True,
        "ai": st,
        "cache": cache_stats(),
    })


@solver_bp.route("/api/solver/proofs/<grade>", methods=["GET"])
def api_proofs_list(grade):
    from backend.proof_engine import list_proofs
    from backend.grade_policy import normalize_grade
    g = normalize_grade(grade)
    if g is None:
        return jsonify({
            "ok": False,
            "error": "پایهٔ نامعتبر — فقط پایه‌های هفتم، هشتم و نهم اثبات دارند.",
        }), 403
    proofs = list_proofs(g)
    return jsonify({"ok": True, "grade": g, "proofs": proofs})


@solver_bp.route("/api/solver/content-map", methods=["GET"])
def api_content_map():
    """راند ۴۰ — نقشهٔ محتوایی پایدار یک پایه (Grade→Subject→Chapter→Topic→Subtopic→Tool).

    شناسه‌های پایدار مثل grade8.math.ch3.algebra به AI و UI اجازه می‌دهند
    Context دقیق بسازند؛ محتوای پایه‌های دیگر هرگز در این نقشه نیست.
    """
    from backend.content_map import build_content_map
    from backend.grade_policy import normalize_grade

    grade = request.args.get("grade")
    # پایه فقط از نشست سرور خوانده می‌شود — user_idِ کلاینت برای پایه معتمد نیست
    user_id = _session_user_id_or_zero()
    if user_id > 0:
        from backend.hybrid_solver import _grade_of_user
        db_grade = _grade_of_user(user_id)
        if db_grade:
            grade = db_grade  # منبع حقیقت = DB (مثل مسیر solve)
    g = normalize_grade(grade)
    if g is None:
        return jsonify({
            "ok": False,
            "error": "پایهٔ تحصیلی مشخص نیست — هفتم، هشتم یا نهم را انتخاب کن.",
        }), 403
    is_sampad = False
    if user_id > 0:
        from backend.user_state import user_is_sampad
        is_sampad = user_is_sampad(user_id)
    return jsonify(build_content_map(g, is_sampad=is_sampad))


@solver_bp.route("/api/solver/proof/start", methods=["POST"])
def api_proof_start():
    from backend.proof_engine import start_proof
    data = request.get_json(silent=True) or {}
    proof_id = str(data.get("proof_id") or "")
    try:
        out = start_proof(data.get("grade"), proof_id)
    except ValueError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 403
    return jsonify(out), (200 if out.get("ok") else 404)


@solver_bp.route("/api/solver/proof/step", methods=["POST"])
def api_proof_step():
    from backend.proof_engine import check_step
    data = request.get_json(silent=True) or {}
    proof_id = str(data.get("proof_id") or "")
    statement = str(data.get("statement") or "")
    try:
        step_index = int(data.get("step_index") or 0)
    except (TypeError, ValueError):
        return jsonify({"ok": False, "error": "شمارهٔ گام نامعتبر است."}), 400
    try:
        out = check_step(data.get("grade"), proof_id, step_index, statement)
    except ValueError as exc:
        return jsonify({"ok": False, "error": str(exc)}), 403
    return jsonify(out), (200 if out.get("ok") else 404)


@solver_bp.route("/api/content/topic", methods=["GET"])
def api_content_topic():
    """راند ۴۱ — جزئیات کامل یک گرهٔ محتوای کتاب‌محور.

    ?grade=8&id=grade8.math.algebra.l3[&user_id=]
    گیت‌های سخت: پایه فقط از DB کاربر (کاربر واردشده)؛ شناسهٔ باید متعلق
    به همان پایه باشد؛ محتوای سمپاد فقط برای سمپاد — خطاها دوست‌داشتنی.
    """
    from backend.textbook_map import topic_detail

    grade = request.args.get("grade")
    stable_id = str(request.args.get("id") or "").strip()
    if not stable_id:
        return jsonify({"ok": False, "error": "شناسهٔ محتوا را بفرست (id)."}), 400
    # هویت/پایه فقط از نشست سرور — user_idِ کلاینت پذیرفته نمی‌شود
    user_id = _session_user_id_or_zero()
    if user_id > 0:
        from backend.hybrid_solver import _grade_of_user
        db_grade = _grade_of_user(user_id)
        if db_grade:
            grade = db_grade  # منبع حقیقت = DB
    from backend.grade_policy import normalize_grade
    g = normalize_grade(grade)
    if g is None:
        return jsonify({"ok": False,
                        "error": "پایهٔ تحصیلی مشخص نیست — هفتم، هشتم یا نهم را انتخاب کن."}), 403
    is_sampad = False
    if user_id > 0:
        from backend.user_state import user_is_sampad
        is_sampad = bool(user_is_sampad(user_id))
    out = topic_detail(g, stable_id, is_sampad=is_sampad)
    if not out.get("ok"):
        # خطای دوست‌داشتنی — بدون جزئیات فنی
        return jsonify(out), 403
    return jsonify(out)
