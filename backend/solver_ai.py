"""AI fallback for smart math solver when local algorithms fail."""
from __future__ import annotations

import html
import json
import re

from smart_math_dashboard import math_engine as me

from backend.chat_ai import get_chat_config

ACTION_LABELS = {
    "gcd": "ب.م.م",
    "lcm": "ک.م.م",
    "prime_factors": "تجزیه به عوامل اول",
    "nearest_prime": "نزدیک‌ترین عدد اول",
    "nearest_semiprime": "نزدیک‌ترین عدد تقریباً اول",
    "fraction": "محاسبه کسر",
    "linear": "معادله خطی",
    "quadratic": "معادله درجه دوم",
    "poly_factor": "تجزیه چندجمله‌ای",
    "pyth_c": "وتر (فیثاغورس)",
    "pyth_b": "ضلع (فیثاغورس)",
    "probability": "احتمال",
    "comb": "ترکیب",
    "perm": "جایگشت",
    "union_prob": "احتمال اجتماع",
    "vec_add": "جمع بردار",
    "vec_sub": "تفاضل بردار",
    "vec_mag": "قدر بردار",
    "vec_dot": "ضرب داخلی",
    "vec_angle": "زاویه بردارها",
    "vec_scale": "ضرب بردار در عدد",
    "vec_unit": "بردار واحد",
    "vec_proj": "تصویر بردار",
    "vec_area": "مساحت متوازی‌الاضلاع",
    "vec_perp": "عمود بودن بردارها",
    "vec_para": "موازی بودن بردارها",
    "triangle_exists": "وجود مثلث",
    "triangle_type": "نوع مثلث",
    "circle_central_to_inscribed": "زاویه محاطی",
    "circle_inscribed_to_central": "زاویه مرکزی",
    "circle_arc": "طول کمان",
    "circle_tangent": "زاویه ظلی",
    "circle_interior": "زاویه داخلی دایره",
    "circle_exterior": "زاویه خارجی دایره",
    "power": "توان",
    "power_expr": "عبارت توان‌دار",
    "sqrt": "جذر",
    "nth_root": "ریشه nام",
    "sequence_formula": "فرمول دنباله",
    "sequence_nth": "جمله nام دنباله",
    "coords_distance": "فاصله دو نقطه",
    "coords_midpoint": "نقطه میانی",
    "stats_summary": "آمار توصیفی",
    "stats_frequency_table": "جدول فراوانی",
    "percent_change": "درصد تغییر",
    "logarithm": "لگاریتم",
    "divisors_full": "مقسوم‌علیه‌ها",
    "primes_between": "اعداد اول در بازه",
    # راند ۲۴ — ابزارهای ویژهٔ سمپاد
    "sampad_pattern": "سمپاد: الگو و استدلال",
    "sampad_identity": "سمپاد: اتحاد و توان",
    "sampad_sets": "سمپاد: مجموعه و تابع",
    "sampad_gcd": "سمپاد: ب.م.م و ک.م.م پیشرفته",
}


def describe_solver_problem(action: str, params: dict, error_hint: str = "") -> str:
    params = params or {}
    if action == "sampad_pattern":
        return "\n".join([
            "این یک مسئلهٔ ویژهٔ دانش‌آموز سمپاد پایهٔ هفتم است (الگو، استدلال، تحلیل عوامل اول).",
            f"صورت مسئله: {params.get('text', '')}",
            "قانون را کشف کن، استدلال قدم‌به‌قدم بنویس و جواب نهایی را مشخص کن.",
            "اگر دربارهٔ ب.م.م/ک.م.م است، از تجزیهٔ عوامل اول استفاده کن. فقط به فارسی پاسخ بده.",
        ])
    if action == "sampad_identity":
        return "\n".join([
            "این یک مسئلهٔ ویژهٔ دانش‌آموز سمپاد پایهٔ هشتم است (اتحاد مربع/مزدوج/مکعب و قانون‌های توان).",
            f"صورت مسئله: {params.get('text', '')}",
            "اول اتحاد مناسب را شناسایی کن، بعد مرحله‌به‌مرحله حل کن و جواب نهایی را مشخص کن. فقط به فارسی پاسخ بده.",
        ])
    if action == "sampad_sets":
        return "\n".join([
            "این یک مسئلهٔ ویژهٔ دانش‌آموز سمپاد پایهٔ نهم است (مجموعه‌ها، فرمول شمول، تابع خطی، احتمال).",
            f"صورت مسئله: {params.get('text', '')}",
            "با دیاگرام ون یا فرمول شمول حل کن؛ برای تابع، دامنه را هم بگو. مرحله‌به‌مرحله و فقط به فارسی.",
        ])
    if action == "sampad_gcd":
        return "\n".join([
            "این یک مسئلهٔ ویژهٔ دانش‌آموز سمپاد است (ب.م.م و ک.م.م پیشرفته با تجزیه).",
            f"صورت مسئله: {params.get('text', '')}",
            "با تجزیه به عوامل اول حل کن: ب.م.م از کم‌ترین توان‌های مشترک و ک.م.م از بیش‌ترین توان‌ها. مرحله‌به‌مرحله و فقط به فارسی.",
        ])
    if action == "sequence_formula":
        lines = [
            "این یک مسئلهٔ تشخیص و حل دنباله است.",
            f"جملات داده‌شده: {params.get('text', '')}",
            "نوع دنباله را مشخص کن، فرمول جمله عمومی a_n را بنویس، جمله بعدی را حساب کن.",
            "فقط به فارسی پاسخ بده.",
        ]
        return "\n".join(lines)
    if action == "sequence_nth":
        lines = [
            "این یک مسئلهٔ محاسبهٔ جمله nام دنباله است.",
            f"جملات داده‌شده: {params.get('text', '')}",
            f"شماره جمله درخواستی: n = {params.get('n', '')}",
            "نوع دنباله را تشخیص بده، فرمول را بنویس و مقدار جمله nام را با محاسبه مرحله‌به‌مرحله بده.",
            "فقط به فارسی پاسخ بده.",
        ]
        return "\n".join(lines)

    label = ACTION_LABELS.get(action, action)
    try:
        params_json = json.dumps(params, ensure_ascii=False, indent=2)
    except TypeError:
        params_json = str(params)
    lines = [
        f"عملیات درخواستی: {label}",
        f"ورودی‌ها:\n{params_json}",
    ]
    if error_hint:
        lines.append(f"پیام خطای موتور داخلی: {error_hint}")
    lines.append("مسئله را حل کن و جواب نهایی را با توضیح کوتاه مرحله‌به‌مرحله بنویس.")
    return "\n".join(lines)


_SEQUENCE_ACTIONS = frozenset({"sequence_formula", "sequence_nth"})


def format_ai_solver_html(text: str, model: str = "", *, sequence: bool = False) -> str:
    safe = html.escape((text or "").strip())
    # مارک‌داون سبک مدل (**بولد**، تیتر، فهرست) خام نشان داده نمی‌شود
    import re as _re
    safe = _re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", safe)
    safe = _re.sub(r"(?m)^#{1,4}\s*(.+)$", r"<strong>\1</strong>", safe)
    safe = _re.sub(r"(?m)^\s*[-*•]\s+", "• ", safe)
    body = safe.replace("\n", "<br>")
    model_label = html.escape(model) if model else ""
    model_part = (
        f' (<span class="solver-ai-model">{model_label}</span>)'
        if model_label
        else ""
    )
    # برچسب صادقانه و فارسی برای هر دو حالت (پاسخ از هوش مصنوعی است، نه از موتور داخلی)
    badge = (
        f'<p class="solver-ai-badge">🤖 حل گام‌به‌گام با هوش مصنوعی{model_part} — '
        "الگوریتم داخلی به جواب نرسید</p>"
    )
    return me._solver_block(
        "نتیجه",
        f'{badge}<div class="solver-ai-body">{body}</div>',
    )


def try_solver_ai_fallback(action: str, params: dict, error_hint: str,
                            user_id: int = 0) -> tuple[str | None, str | None, str]:
    from backend.chat_ai import generate_solver_ai_reply, get_chat_config

    if not get_chat_config()["configured"]:
        return None, None, ""
    text, err, model_used = generate_solver_ai_reply(action, params, error_hint,
                                                       user_id=user_id)
    if err:
        return None, text if err == "api_error" else None, ""
    # گارد زبان: پاسخ عمدتاً انگلیسی به دانش‌آموز نمی‌رسد
    try:
        from backend.persian_guard import looks_english, looks_foreign_start
        if looks_english(text) or looks_foreign_start(text):
            return None, "پاسخ هوش مصنوعی فارسی نبود؛ لطفاً دوباره تلاش کنید.", ""
    except Exception:
        pass
    # گارد دقت: برابریِ قطعاً غلط در گام‌ها (چک sympy) یعنی پاسخ نشان داده نمی‌شود
    try:
        from backend.ai_tutor import _steps_have_false_equality
        if _steps_have_false_equality([text]):
            return None, "پاسخ هوش مصنوعی در بررسی محاسبات رد شد؛ لطفاً دوباره تلاش کنید.", ""
    except Exception:
        pass
    return format_ai_solver_html(
        text, model_used, sequence=action in _SEQUENCE_ACTIONS
    ), None, model_used
