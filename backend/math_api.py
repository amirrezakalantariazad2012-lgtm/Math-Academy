"""REST API for Smart Math Dashboard — uses secure math_engine (no eval)."""

from __future__ import annotations

from flask import Blueprint, jsonify, request
import html
import logging
import re

math_bp = Blueprint("math_api", __name__)

SEQUENCE_AI_ACTIONS = frozenset({"sequence_formula", "sequence_nth"})
_ENGINE = None


def _engine():
    global _ENGINE
    if _ENGINE is None:
        from backend.local_solvers import engine_compat
        _ENGINE = engine_compat
    return _ENGINE


def _nums(raw: str):
    return _engine().parse_number_list(raw)


def _safe_user_id(raw) -> int:
    """تبدیل امنِ user_id — هرگز ۵۰۰ نمی‌دهد («many»، رشتهٔ فارسی، float، None → ۰)."""
    if isinstance(raw, bool):
        return 0
    if isinstance(raw, int):
        return max(0, raw)
    if isinstance(raw, float):
        return max(0, int(raw)) if raw == raw and abs(raw) != float("inf") else 0
    try:
        s = str(raw).strip().translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789"))
        return max(0, int(float(s)))
    except (ValueError, TypeError, OverflowError):
        return 0


def _session_user_id() -> int | None:
    """user_id از نشست سرور (کوکی HttpOnly) — مرجع هویت؛ هرگز به user_id کلاینت اعتماد نمی‌شود."""
    try:
        from backend.auth_session import current_user_id
        uid = current_user_id()
        if uid:
            return int(uid)
        return None  # نشستی نیست → مهمان؛ مقدار کلاینت پذیرفته نمی‌شود
    except Exception:
        pass
    try:
        # محافظ before_request نصب نبوده (مثلاً بلوپرینت روی اپ دیگر) → خودمان نشست را بخوان
        from backend.auth_session import resolve_session
        uid = resolve_session()
        return int(uid) if uid else None
    except Exception:
        return None


def _request_user_id(data) -> int:
    """هویت درخواست: ۱) نشست سرور؛ ۲) بدون نشست → مهمان (۰).
    فقط وقتی ماژول نشست اصلاً در دسترس نیست، مقدار کلاینتِ تجزیه‌شدهٔ امن
    (بدون خطا) به‌کار می‌رود — هرگز برای پایه‌گیری به‌تنهایی معتمد نیست."""
    uid = _session_user_id()
    if uid:
        return uid
    try:
        import backend.auth_session  # noqa: F401
    except Exception:
        return _safe_user_id((data or {}).get("user_id"))
    return 0


_MISLEADING_AI_BADGE = re.compile(r'<p class="solver-ai-badge">.*?</p>', re.S)


def _honest_ai_badge(ai_html: str) -> str:
    """برچسب صادقانهٔ منبع: پاسخِ هوش مصنوعی «حل گام‌به‌گام» است — چه مسیر اصلی
    (دنباله) چه پس از شکست موتور محلی؛ جملهٔ «الگوریتم داخلی به جواب نرسید»
    برای دانش‌آموز گمراه‌کننده بود (پیش‌فرض: شکستِ ابزار، نه راهنمایی)."""
    badge = '<p class="solver-ai-badge">🤖 حل گام‌به‌گام با هوش مصنوعی</p>'
    if _MISLEADING_AI_BADGE.search(ai_html or ""):
        return _MISLEADING_AI_BADGE.sub(badge, ai_html, count=1)
    return ai_html


def _solver_ai_response(action: str, p: dict, user_id: int, quiet: bool = False):
    from backend.chat_ai import MSG_AI_GUEST, MSG_AI_INTERNET, get_chat_config
    from backend.solver_ai import try_solver_ai_fallback

    eng = _engine()
    if user_id <= 0:
        return (jsonify({"ok": False, "error": MSG_AI_GUEST}), 403) if quiet else jsonify({"ok": False, "error": MSG_AI_GUEST})

    if not get_chat_config()["configured"]:
        return (jsonify({"ok": False, "error": MSG_AI_INTERNET}), 200) if quiet else jsonify({"ok": False, "error": MSG_AI_INTERNET})

    if action in SEQUENCE_AI_ACTIONS:
        try:
            eng._parse_seq(p.get("text", ""))
            if action == "sequence_nth":
                eng.parse_int(p.get("n", ""))
        except ValueError as exc:
            return jsonify({"ok": False, "error": str(exc)})

    # راند ۳۱ (فاز ۱۲): KB context به solver AI اضافه می‌شود
    ai_html, ai_error_msg, ai_model = try_solver_ai_fallback(action, p, "", user_id=user_id)
    if ai_html:
        ai_html = _honest_ai_badge(ai_html)
        # اضافه‌کردن KB meta (نمایش فصل مرتبط در فرانت‌اند)
        kb_meta: dict = {}
        try:
            from backend.solver_kb_context import build_solver_kb_meta, get_user_grade_and_sampad
            grade, is_sampad = get_user_grade_and_sampad(user_id)
            kb_meta = build_solver_kb_meta(action, p, grade, is_sampad)
        except Exception:
            pass
        return jsonify({
            "ok": True,
            "result": ai_html,
            "format": "html",
            "source": "ai",
            "model": ai_model,
            "kb": kb_meta,
        })
    if ai_error_msg:
        return jsonify({"ok": False, "error": ai_error_msg})
    return jsonify({"ok": False, "error": MSG_AI_INTERNET})


@math_bp.route("/api/math/compute", methods=["POST"])
def compute():
    data = request.get_json(silent=True) or {}
    try:
        logging.getLogger('math.api').info('math.compute called: action=%s user_id=%s use_ai=%s', data.get('action'), data.get('user_id'), data.get('use_ai'))
    except Exception:
        pass
    action = str(data.get("action") or "").strip()
    p = data.get("params") or {}
    if not isinstance(p, dict):
        p = {}
    # هویت از نشست سرور — user_id کلاینت هرگز مبنای پایه/سطح دسترسی نیست (و هرگز ۵۰۰ نمی‌دهد)
    user_id = _request_user_id(data)
    # R5: public + sympy parsing = CPU surface; bound per account/IP.
    from backend.rate_limit import client_ip, rate_limited

    if rate_limited(f"math:u{user_id}" if user_id else f"math:ip{client_ip()}",
                    180 if user_id else 60, 60):
        return jsonify({"ok": False, "error": "درخواست‌ها زیاد شد؛ کمی صبر کن.",
                        "rate_limited": True}), 429
    use_ai = bool(data.get("use_ai"))

    # ═══ راند ۳۷: گیت پایهٔ سرورمحور — ابزار اختصاصی هر پایه فقط برای همان پایه ═══
    # (برای حالت معلم هم همین گیت اعمال می‌شود — نقشهٔ یادگیریِ ابزار پایهٔ دیگر ممنوع است)
    _grade, _is_admin = _resolve_user_grade(user_id)
    if not _action_grade_ok(action, _grade, _is_admin):
        logging.getLogger('math.api').warning(
            'grade gate blocked action=%s user_id=%s grade=%s', action, user_id, _grade)
        return jsonify({
            "ok": False,
            "error": "این ابزار مخصوص پایهٔ دیگری است — فقط ابزارهای سرفصل کتاب پایهٔ خودت فعال است.",
            "gradeBlocked": True,
        }), 403

    # ═══ راند ۱۵ (ایراد داور ۱): حالت معلم — نقشهٔ سقراطی به‌جای جواب آماده ═══
    if data.get("mode") == "guided":
        from backend.guided_solver import build_guided_plan
        try:
            plan = build_guided_plan(action, p)
        except ValueError as exc:
            return jsonify({"ok": False, "error": str(exc)})
        except ZeroDivisionError:
            return jsonify({"ok": False, "error": "تقسیم بر صفر نامعتبر است."})
        except Exception:
            return jsonify({"ok": False, "error": "خطای غیرمنتظره در ساخت نقشهٔ یادگیری."})
        if plan is None:
            # برای این عملیات نقشه‌ای نداریم → جواب سریع عادی برمی‌گردد
            try:
                result, fmt = _dispatch(action, p)
                return jsonify({"ok": True, "result": result, "format": fmt, "source": "engine"})
            except ValueError as exc:
                return jsonify({"ok": False, "error": str(exc)})
        # راند ۳۱ (فاز ۱۲): اضافه‌کردن KB meta به guided plan
        try:
            from backend.solver_kb_context import build_solver_kb_meta, get_user_grade_and_sampad
            grade, is_sampad = get_user_grade_and_sampad(user_id)
            plan["kb"] = build_solver_kb_meta(action, p, grade, is_sampad)
        except Exception:
            plan["kb"] = {}
        return jsonify({"ok": True, "guided": True, "plan": plan})

    if action in SEQUENCE_AI_ACTIONS or use_ai:
        return _solver_ai_response(action, p, user_id)

    # ═══ راند ۳۸: موتور محلی اول (سریع و قطعی) + فالبک خودکار AI ═══
    try:
        result, fmt = _dispatch(action, p)
        return jsonify({"ok": True, "result": result, "format": fmt, "source": "engine", "mode": "local_algorithm"})
    except (ValueError, ZeroDivisionError) as exc:
        # فالبک خودکار به AI — کاربر هرگز خطای خام نمی‌بیند (مگر ورودی غلط صریح)
        auto = _auto_ai_after_local_fail(action, p, user_id, str(exc))
        if auto is not None:
            return auto
        return jsonify({"ok": False, "error": str(exc)})
    except Exception:
        auto = _auto_ai_after_local_fail(action, p, user_id, "خطای غیرمنتظره در محاسبه")
        if auto is not None:
            return auto
        return jsonify({"ok": False, "error": "خطای غیرمنتظره در محاسبه."})


def _auto_ai_after_local_fail(action: str, p: dict, user_id: int, local_error: str):
    """راند ۳۸ — وقتی موتور الگوریتمی محلی به جواب نرسید، خودکار و بی‌سروصدا
    AI امتحان می‌شود؛ اگر AI هم نشد، بانک دانش محلی. خروجی None یعنی
    «مسیَر فالبک نتیجه نداد — پیام محلی اصلی برمی‌گردد».
    خطای ورودی صریح (مثل «ضریب a نمی‌تواند صفر باشد») فالبک نمی‌شود —
    این‌ها پیام‌های آموزشی خودشان را دارند."""
    if user_id and int(user_id) > 0:
        ai_resp = _solver_ai_response(action, p, user_id, quiet=True)
        payload = ai_resp[0].get_json(silent=True) if isinstance(ai_resp, tuple) else ai_resp.get_json(silent=True)
        if payload and payload.get("ok"):
            return ai_resp
    # بانک دانش محلی — فقط برای actionهای قابل نگاشت
    try:
        from backend.hybrid_solver import solve_question
        from backend.solver_analysis import normalize_text
        text = _describe_action_as_text(action, p)
        if text:
            result = solve_question(int(user_id or 0), None, text, allow_ai=False)
            if result and result.get("answer"):
                # متنِ بانک دانش هم مثل متن AI: escape شده — هرگز HTML خام به فرانت نمی‌رود
                ans_html = html.escape(str(result.get("answer") or ""))
                steps_html = "<br>".join(
                    f"• {html.escape(str(s))}" for s in (result.get("steps") or [])[:6]
                )
                html_out = (
                    '<div class="solver-ai-body" style="direction:rtl">'
                    f"<b>جواب:</b> {ans_html}<br>"
                    f"{steps_html}</div>"
                )
                return jsonify({
                    "ok": True,
                    "result": html_out,
                    "format": "html",
                    "source": "local_database",
                    "mode": "local_database",
                })
    except Exception:
        pass
    return None


def _describe_action_as_text(action: str, p: dict) -> str:
    """تبدیل ورودی ابزار به متن سؤال برای بانک دانش (فقط برای فالبک)."""
    p = p or {}
    if action == "gcd":
        return f"ب.م.م عددهای {p.get('text', '')} چقدر است؟"
    if action == "lcm":
        return f"ک.م.م عددهای {p.get('text', '')} چقدر است؟"
    if action == "prime_factors":
        return f"عدد {p.get('text', '')} را به عوامل اول تجزیه کن."
    if action == "percent_change":
        return f"درصد تغییر از {p.get('old', '')} به {p.get('new', '')} چقدر است؟"
    if action == "pyth_c":
        return f"وتر مثلث قائم‌الزاویه با ساق‌های {p.get('a', '')} و {p.get('b', '')} چقدر است؟"
    if action == "pyth_b":
        return f"ضلع مثلث قائم‌الزاویه با وتر {p.get('c', '')} و ساق {p.get('a', '')} چقدر است؟"
    return ""


def _h(html: str) -> tuple[str, str]:
    return html, "html"


def _fa(label: str) -> tuple[str, str]:
    eng = _engine()
    return _h(eng._solver_answer(fa=label))


def _split(label: str, math: str) -> tuple[str, str]:
    eng = _engine()
    return _h(eng._solver_answer(label, eng._html_m(math)))


def _math_only(math: str) -> tuple[str, str]:
    eng = _engine()
    return _h(eng._solver_math(eng._html_m(math)))


def _dispatch(action: str, p: dict) -> tuple[str, str]:
    eng = _engine()
    if action == "gcd":
        return _split("ب.م.م", str(eng.gcd_list(_nums(p["text"]))))
    if action == "lcm":
        return _split("ک.م.م", str(eng.lcm_list(_nums(p["text"]))))
    if action == "prime_factors":
        nums = _nums(p["text"])
        if len(nums) != 1:
            raise ValueError("برای تجزیه فقط یک عدد وارد کنید.")
        factors = eng.prime_factors(nums[0])
        return _split("عوامل اول", " × ".join(map(str, factors)))
    if action == "nearest_prime":
        n = eng.parse_int(p["n"])
        return _split(f"نزدیک‌ترین عدد اول به {n}", str(eng.nearest_prime(n)))
    if action == "nearest_semiprime":
        n = eng.parse_int(p["n"])
        return _split(f"نزدیک‌ترین عدد تقریباً اول به {n}", str(eng.nearest_semiprime(n)))
    if action == "divisors_full":
        return _h(eng.divisors_full_html(eng.parse_int(p["n"])))
    if action == "primes_between":
        return _h(eng.primes_between_html(eng.parse_int(p["x"]), eng.parse_int(p["y"])))
    if action == "fraction":
        val = eng.evaluate_fraction_expression(p["expr"])
        return _split("نتیجه", f"{val}  ≈  {float(val):.8g}")

    if action == "linear":
        a, b, c = eng.parse_float(p["a"]), eng.parse_float(p["b"]), eng.parse_float(p["c"])
        return _h(eng.solve_linear_html(a, b, c))
    if action == "quadratic":
        a, b, c = eng.parse_float(p["a"]), eng.parse_float(p["b"]), eng.parse_float(p["c"])
        return _h(eng.solve_quadratic_html(a, b, c))
    if action == "poly_factor":
        a, b, c = eng.parse_float(p["a"]), eng.parse_float(p["b"]), eng.parse_float(p["c"])
        return _h(eng.factor_polynomial_html(a, b, c))

    if action == "pyth_c":
        val = eng.pythagorean_c(eng.parse_float(p["a"]), eng.parse_float(p["b"]))
        return _split("وتر", f"c = {val:.8g}")
    if action == "pyth_b":
        val = eng.pythagorean_b(eng.parse_float(p["a"]), eng.parse_float(p["c"]))
        return _split("ضلع b", f"b = {val:.8g}")

    if action == "probability":
        fav, total = eng.parse_int(p["fav"]), eng.parse_int(p["total"])
        eng.simple_probability(fav, total)
        p_val = fav / total
        return _split("احتمال", f"{p_val:.6g}  ({p_val * 100:.2f}%)")
    if action == "comb":
        return _split("ترکیب", f"nCr = {eng.combination(eng.parse_int(p['n']), eng.parse_int(p['r']))}")
    if action == "perm":
        return _split("جایگشت", f"nPr = {eng.permutation(eng.parse_int(p['n']), eng.parse_int(p['r']))}")
    if action == "union_prob":
        pa, pb, pab = eng.parse_float(p["pa"]), eng.parse_float(p["pb"]), eng.parse_float(p["pab"])
        return _split("احتمال اجتماع", eng.union_probability(pa, pb, pab))

    if action == "vec_add":
        v1, v2 = _vec2(p)
        r = eng.vector_add(v1, v2)
        return _split("جمع بردارها", f"v₁ + v₂ = ({r[0]:.6g}, {r[1]:.6g})")
    if action == "vec_sub":
        v1, v2 = _vec2(p)
        r = eng.vector_sub(v1, v2)
        return _split("تفاضل بردارها", f"v₁ − v₂ = ({r[0]:.6g}, {r[1]:.6g})")
    if action == "vec_mag":
        v1, v2 = _vec2(p)
        return _split(
            "قدر بردارها",
            f"|v₁| = {eng.vector_mag(v1):.6g}  ,  |v₂| = {eng.vector_mag(v2):.6g}",
        )
    if action == "vec_dot":
        v1, v2 = _vec2(p)
        return _split("ضرب داخلی", f"v₁ · v₂ = {eng.dot_product(v1, v2):.6g}")
    if action == "vec_angle":
        v1, v2 = _vec2(p)
        return _split("زاویه", f"{eng.angle_degrees(v1, v2):.4f}°")
    if action == "vec_scale":
        v1, _ = _vec2(p)
        k = eng.parse_float(p["k"])
        r = eng.scale_vector(v1, k)
        return _split("ضرب در عدد", f"k·v₁ = ({r[0]:.6g}, {r[1]:.6g})")
    if action == "vec_unit":
        v1, _ = _vec2(p)
        u = eng.unit_vector(v1)
        return _split("بردار واحد", f"û(v₁) = ({u[0]:.6g}, {u[1]:.6g})")
    if action == "vec_proj":
        v1, v2 = _vec2(p)
        r = eng.project_v1_on_v2(v1, v2)
        return _split("تصویر بردار", f"proj(v₁→v₂) = ({r[0]:.6g}, {r[1]:.6g})")
    if action == "vec_area":
        v1, v2 = _vec2(p)
        return _split("مساحت", f"{eng.parallelogram_area(v1, v2):.6g}")
    if action == "vec_perp":
        v1, v2 = _vec2(p)
        ok = eng.are_perpendicular(v1, v2)
        return _fa("بردارها عمود بر هم هستند ✓" if ok else "بردارها عمود نیستند.")
    if action == "vec_para":
        v1, v2 = _vec2(p)
        ok = eng.are_parallel(v1, v2)
        return _fa("بردارها موازی هستند ✓" if ok else "بردارها موازی نیستند.")

    if action == "triangle_exists":
        a, b, c = _abc(p)
        ok = eng.can_form_triangle(a, b, c)
        return _fa("این اضلاع می‌توانند مثلث بسازند ✓" if ok else "با این اضلاع مثلث تشکیل نمی‌شود.")
    if action == "triangle_type":
        a, b, c = _abc(p)
        return _fa(eng.triangle_type(a, b, c))
    if action == "circle_central_to_inscribed":
        ang = eng.parse_float(p["v1"])
        return _split("زاویه محاطی", f"{eng.central_to_inscribed(ang):.6g}°")
    if action == "circle_inscribed_to_central":
        ang = eng.parse_float(p["v1"])
        return _split("زاویه مرکزی", f"{eng.inscribed_to_central(ang):.6g}°")
    if action == "circle_arc":
        r = eng.parse_float(p["v1"])
        ang = eng.parse_float(p["v2"])
        return _split("طول کمان", f"{eng.arc_length(r, ang):.6g}")
    if action == "circle_tangent":
        arc = eng.parse_float(p["v1"])
        return _split("زاویه ظلی", f"{eng.tangent_chord_angle(arc):.6g}°")
    if action == "circle_interior":
        a1, a2 = eng.parse_float(p["v1"]), eng.parse_float(p["v2"])
        return _split("زاویه داخلی", f"{eng.interior_chord_angle(a1, a2):.6g}°")
    if action == "circle_exterior":
        a1, a2 = eng.parse_float(p["v1"]), eng.parse_float(p["v2"])
        return _split("زاویه خارجی", f"{eng.exterior_chord_angle(a1, a2):.6g}°")

    if action == "power":
        base = eng.parse_float(p["base"])
        exp = eng.parse_float(p["exp"])
        return _h(eng.power_html(base, exp))
    if action == "power_expr":
        return _h(eng.evaluate_power_expression(p["expr"]))
    if action == "sqrt":
        x = eng.parse_float(p["x"])
        return _h(eng.sqrt_html(x))
    if action == "nth_root":
        x = eng.parse_float(p["x"])
        n = eng.parse_int(p["n"])
        return _h(eng.nth_root_html(x, n))

    if action == "sequence_formula":
        return _h(eng.sequence_formula(p["text"]))
    if action == "sequence_nth":
        return _h(eng.sequence_nth_term(p["text"], eng.parse_int(p["n"])))

    if action == "coords_distance":
        return _h(eng.distance_points(
            eng.parse_float(p["x1"]), eng.parse_float(p["y1"]),
            eng.parse_float(p["x2"]), eng.parse_float(p["y2"]),
        ))
    if action == "coords_midpoint":
        return _h(eng.midpoint_points(
            eng.parse_float(p["x1"]), eng.parse_float(p["y1"]),
            eng.parse_float(p["x2"]), eng.parse_float(p["y2"]),
        ))
    if action == "stats_summary":
        return _h(eng.stats_summary(p["text"]))
    if action == "stats_frequency_table":
        return _h(eng.frequency_table_html(
            p.get("rows") or [],
            mean_hint=p.get("mean"),
            sum_f_hint=p.get("sum_f"),
            sum_fx_hint=p.get("sum_fx"),
        ))
    if action == "percent_change":
        return _h(eng.percent_change(eng.parse_float(p["old"]), eng.parse_float(p["new"])))
    # راند ۱۵ (ایراد داور ۳): عملیات «لگاریتم» حذف شد — خارج از سرفصل پایه‌های ۷ تا ۹

    # ═══ راند ۳۶: ابزارهای اختصاصی پایهٔ ۷ و ۹ (تفکیک واقعی پایه‌ها) ═══
    if action == "integers_arith":
        return _h(eng.integers_arith_html(p.get("expr") or ""))
    if action == "proportion":
        return _h(eng.proportion_html(p.get("a"), p.get("b"), p.get("c"), p.get("d")))
    if action == "perimeter_area":
        return _h(eng.perimeter_area_html(p.get("shape") or "", p))
    if action == "similarity_ratio":
        return _h(eng.similarity_html("ratio", p))
    if action == "similarity_missing":
        return _h(eng.similarity_html("missing", p))
    if action == "linear_func":
        return _h(eng.linear_function_html(p.get("x1"), p.get("y1"), p.get("x2"), p.get("y2")))
    if action == "sys_linear":
        return _h(eng.system_linear_html(
            p.get("a1"), p.get("b1"), p.get("c1"), p.get("a2"), p.get("b2"), p.get("c2")))
    if action == "triangle_angles":
        return _h(eng.triangle_angles_html(p.get("a"), p.get("b"), p.get("c")))

    # ═══ راند ۳۷: ابزارهای نو پایهٔ ۷ (ترتیب عملیات / تحلیل عدد صحیح / تقارن) ═══
    if action == "order_of_ops":
        return _h(eng.order_of_ops_html(p.get("expr") or ""))
    if action == "integer_analysis":
        return _h(eng.integer_analysis_html(p.get("n")))
    if action == "coordinate_point":
        return _h(eng.coordinate_point_html(p.get("shape") or "", p))

    # ═══ راند ۳۷: ابزارهای نو پایهٔ ۹ (هم‌نهشتی / اتحاد / عبارت گویا / شیب خط) ═══
    if action == "congruence_triangles":
        return _h(eng.congruence_triangles_html(p.get("case") or "", p))
    if action == "identities":
        return _h(eng.identities_html(p.get("a"), p.get("shape") or "square"))
    if action == "rational_simplify":
        return _h(eng.rational_simplify_html(
            p.get("p_num"), p.get("p_den"), p.get("q_num"), p.get("q_den"), p.get("op") or "+"))
    if action == "line_slope_equation":
        return _h(eng.line_slope_equation_html(p.get("shape") or "slope", p))

    raise ValueError("عملیات ناشناخته.")


# ═══ گیت پایهٔ سرورمحور — راند ۳۸: منطق منتقل شد به grade_policy (منبع واحد) ═══
# قانون پروژه: محتوای اختصاصی هر پایه فقط برای همان پایه (هرگز cross-grade).
from backend.grade_policy import (  # noqa: F401 — بازصادری برای سازگاری قبلی
    GRADE_EXCLUSIVE_ACTIONS as _GRADE_EXCLUSIVE_ACTIONS,
    GRADE_SHARED_ACTIONS as _GRADE_SHARED_ACTIONS,
)


def _action_grade_ok(action: str, grade: str | None, is_admin: bool) -> bool:
    """آیا این عملیات برای پایهٔ کاربر مجاز است؟ (منبع حقیقت: grade_policy)"""
    from backend.grade_policy import action_allowed
    return action_allowed(action, grade, is_admin)


def _resolve_user_grade(user_id: int) -> tuple[str | None, bool]:
    """پایه و ادمین‌بودن کاربر را امن از دیتابیس می‌خواند (بدون اعتماد به کلاینت)."""
    if not user_id or user_id <= 0:
        return None, False
    try:
        from backend.database import get_db
        from backend.security import is_admin_username  # may not exist → fallback
    except Exception:
        is_admin_username = None
    grade = None
    is_admin = False
    try:
        conn = get_db()
        row = conn.execute(
            "SELECT username, grade FROM users WHERE id = %s", (int(user_id),)
        ).fetchone()
        conn.close()
        if row:
            raw_grade = row["grade"] if not isinstance(row, dict) else row.get("grade")
            username = row["username"] if not isinstance(row, dict) else row.get("username")
            grade = {"۷": "7", "۸": "8", "۹": "9"}.get(str(raw_grade), str(raw_grade))
            if grade not in ("7", "8", "9"):
                grade = None
            if is_admin_username and username:
                is_admin = bool(is_admin_username(username))
    except Exception:
        grade, is_admin = None, False
    return grade, is_admin


def _vec2(p: dict):
    eng = _engine()
    return (
        eng.parse_float(p["x1"]),
        eng.parse_float(p["y1"]),
    ), (
        eng.parse_float(p["x2"]),
        eng.parse_float(p["y2"]),
    )


def _abc(p: dict):
    eng = _engine()
    return eng.parse_float(p["a"]), eng.parse_float(p["b"]), eng.parse_float(p["c"])
