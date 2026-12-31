"""راند ۳۸ — سیاست مرکزی پایه‌ها (Grade Policy — منبع واحد حقیقت)
=====================================================================
قانون پروژه: سیستم فقط سه پایه دارد — ۷، ۸ و ۹. هیچ پایهٔ دیگری وجود ندارد.

این ماژول تنها مرجعِ تصمیم‌گیری دربارهٔ پایه در کل برنامه است:
  • normalize_grade   — هر ورودی خام (فارسی/عربی/int/str) → '7'/'8'/'9' یا None
  • require_grade     — مثل بالا ولی ValueError می‌دهد (هیچ فالبکی به پایهٔ دیگر!)
  • action_allowed    — گیت ابزارهای حل‌گر (قبلاً در math_api بود)
  • TOPIC_GRADES      — نقشهٔ پایهٔ مباحث بانک سؤال (قبلاً در user_questions بود)

قرارداد سخت‌گیرانه (ضد نشت محتوا):
  ۱. هیچ تابعی در این ماژول «پایهٔ پیش‌فرض» دیگری را برنمی‌گرداند —
     پایهٔ نامعتبر یعنی None یا خطا، نه پایهٔ ۸!
  ۲. هر جا محتوای پایه‌ای سرو می‌شود، باید از همین ماژول گیت بگیرد.
  ۳. کلیدِ کش و فایلِ دانشِ محلی همیشه شامل خودِ پایه است.
"""
from __future__ import annotations

# ── تنها پایه‌های مجاز در کل سیستم ──
VALID_GRADES: tuple[str, ...] = ("7", "8", "9")
_GRADE_FA = {"۷": "7", "۸": "8", "۹": "9"}
_GRADE_AR = {"٧": "7", "٨": "8", "٩": "9"}
_GRADE_NAMES_FA = {"7": "هفتم", "8": "هشتم", "9": "نهم"}


def normalize_grade(raw) -> str | None:
    """هر ورودی خام → '7'/'8'/'9' یا None (بدون هیچ فالبک به پایهٔ دیگر)."""
    if raw is None:
        return None
    g = str(raw).strip()
    g = _GRADE_FA.get(g, _GRADE_AR.get(g, g))
    if g.endswith(".0"):
        g = g[:-2]
    return g if g in VALID_GRADES else None


def require_grade(raw) -> str:
    """پایهٔ الزامی — پایهٔ نامعتبر خطا می‌دهد (هرگز به پایهٔ دیگری فالبک نمی‌شود)."""
    g = normalize_grade(raw)
    if g is None:
        raise ValueError("پایهٔ تحصیلی نامعتبر است — فقط پایه‌های هفتم، هشتم و نهم پشتیبانی می‌شوند.")
    return g


def grade_name_fa(grade: str) -> str:
    """نام فارسی پایه — برای پیام‌های UI."""
    g = normalize_grade(grade)
    return _GRADE_NAMES_FA.get(g or "", "")


def grade_label_fa(grade: str) -> str:
    g = normalize_grade(grade)
    return f"پایهٔ {_GRADE_NAMES_FA.get(g or '', '')}" if g else ""


# ═══ نقشهٔ پایهٔ مباحث بانک سؤال — از user_questions منتقل شد (منبع واحد) ═══
TOPIC_GRADES: dict[int, list[str]] = {
    1: ["7", "8", "9"],   # محاسبات اعداد گویا و کسرها
    2: ["8", "9"],        # معادلات درجه اول و دوم
    3: ["8", "9"],        # تجزیه و اتحادها
    4: ["8"],             # فیثاغورس
    5: ["7", "8", "9"],   # توان و ریشه
    6: ["7", "8", "9"],   # آمار و احتمال
    7: ["8", "9"],        # هندسه و دایره‌ها
    8: ["7", "8"],        # بردار و مختصات
    9: ["7", "8", "9"],   # جبر و معادله
    10: ["8", "9"],       # هم‌نهشتی مثلث‌ها
    11: ["7", "8", "9"],  # ریشه‌گیری
    12: ["7", "8"],       # تناسب و درصد
    13: ["7"],            # الگوها و دنباله‌ها
    14: ["7", "8"],       # محیط و مساحت
    15: ["7", "9"],       # حجم و مساحت سطح
    16: ["7", "8"],       # زوایای خطوط موازی
    17: ["9"],            # تشابه و مقیاس
    18: ["9"],            # نماد علمی و توان صحیح
    19: ["8", "9"],       # مختصات و خط
    20: ["7", "8", "9"],  # استدلال و حل مسئله
    # هندسهٔ پایه‌ای — هر پایه فقط هندسهٔ خودش
    21: ["7"],            # هندسهٔ پایهٔ هفتم
    22: ["8"],            # هندسهٔ پایهٔ هشتم
    23: ["9"],            # هندسهٔ پایهٔ نهم
    24: ["9"],            # مجموعه‌ها
    25: ["9"],            # عبارت‌های گویا
    26: ["7", "8"],       # عددهای اول و شمارنده‌ها
    # مباحث ویژهٔ سمپاد (۹۰۱+) — انحصاراً دانش‌آموز سمپاد
    901: ["7"], 902: ["7"], 903: ["7"],
    904: ["8"], 905: ["8"], 906: ["8"],
    907: ["9"], 908: ["9"], 909: ["9"],
    910: ["7"], 911: ["7"], 912: ["7"], 913: ["7"], 914: ["7"], 915: ["7"], 916: ["7"],
    920: ["8"], 921: ["8"], 922: ["8"], 923: ["8"], 924: ["8"], 925: ["8"],
    930: ["9"], 931: ["9"], 932: ["9"], 933: ["9"], 934: ["9"], 935: ["9"],
}

# ═══ ابزارهای انحصاری هر پایه در حل‌گر — از math_api منتقل شد ═══
GRADE_EXCLUSIVE_ACTIONS: dict[str, tuple[str, ...]] = {
    # ابزارهای اختصاصی پایهٔ ۷
    "integers_arith": ("7",),
    "proportion": ("7",),
    "perimeter_area": ("7",),
    "order_of_ops": ("7",),
    "integer_analysis": ("7",),
    "coordinate_point": ("7",),
    # ابزارهای اختصاصی پایهٔ ۹
    "similarity_ratio": ("9",),
    "similarity_missing": ("9",),
    "linear_func": ("9",),
    "sys_linear": ("9",),
    "congruence_triangles": ("9",),
    "identities": ("9",),
    "rational_simplify": ("9",),
    "line_slope_equation": ("9",),
}

# ابزارهای مشترک چندپایه — پایهٔ کاربر باید در فهرست باشد
GRADE_SHARED_ACTIONS: dict[str, tuple[str, ...]] = {
    # ── راند ۴۰: ابزارهایی که قبلاً بدون گیت بودند — اکنون طبق سرفصل کتاب‌ها قفل شدند ──
    "gcd": ("7", "8"),            # ب.م.م — هفتم (شمارنده‌ها) و هشتم (عددهای اول)
    "lcm": ("7", "8"),
    "prime_factors": ("7", "8"),
    "divisors_full": ("7", "8"),
    "primes_between": ("7", "8"),
    "nearest_prime": ("7", "8"),
    "fraction": ("7", "8"),       # کسر — فصل کسر هفتم/هشتم
    "linear": ("7", "8", "9"),    # معادلهٔ خطی — جبر هفتم/هشتم/نهم
    "quadratic": ("8", "9"),      # درجهٔ دوم — کتاب هفتم ندارد
    "poly_factor": ("8", "9"),    # تجزیه — اتحادها (۸/۹)
    "probability": ("7", "8", "9"),
    "union_prob": ("7", "8", "9"),
    "comb": ("9",),               # ترکیب/جایگشت — رسمی از نهم
    "perm": ("9",),
    "triangle_exists": ("8", "9"),
    "triangle_type": ("8", "9"),
    "power": ("7", "8", "9"),     # توان — هفتم (فصل ۷) به بعد
    "power_expr": ("7", "8", "9"),
    "sqrt": ("7", "8", "9"),      # جذر
    "nth_root": ("8", "9"),       # ریشهٔ n-ام — هشتم/نهم
    "sequence_formula": ("7", "9"),
    "sequence_nth": ("7", "9"),
    # ── گیت‌های موجود از راند‌های قبل ──
    "pyth_c": ("8", "9"),
    "pyth_b": ("8", "9"),
    "vec_add": ("7", "8"),
    "vec_sub": ("7", "8"),
    "vec_mag": ("7", "8"),
    "vec_dot": ("8",),
    "vec_angle": ("8",),
    "vec_scale": ("8",),
    "vec_unit": ("8",),
    "vec_proj": ("8",),
    "vec_area": ("8",),
    "vec_perp": ("8",),
    "vec_para": ("8",),
    "triangle_angles": ("8", "9"),
    "circle_central_to_inscribed": ("8", "9"),
    "circle_inscribed_to_central": ("8", "9"),
    "circle_arc": ("8", "9"),
    "circle_tangent": ("9",),
    "circle_interior": ("9",),
    "circle_exterior": ("9",),
    "coords_distance": ("8", "9"),
    "coords_midpoint": ("8", "9"),
    "stats_summary": ("7", "8", "9"),
    "stats_frequency_table": ("7", "8", "9"),
    "percent_change": ("7",),
    "nearest_semiprime": ("8",),
}

# سرفصل کتاب هر پایه — برچسب curriculum برای خروجی استاندارد حل‌گر
CURRICULUM = {
    "7": "ریاضیات پایهٔ هفتم — فصل‌ها: عددهای طبیعی، کسر، اعداد اعشاری، تقارن و مختصات، "
         "مقدارهای تقریبی، اعداد صحیح، متناسب بودن، آمار و احتمال، جبر، هندسه و استدلال",
    "8": "ریاضیات پایهٔ هشتم — فصل‌ها: عددهای صحیح و گویا، عددهای اول، توان و جذر، "
         "اتحادها و تجزیه، بردار و مختصات، چندضلعی‌ها، خطوط و زوایا، معادله، فیثاغورس، آمار و احتمال، دایره",
    "9": "ریاضیات پایهٔ نهم — فصل‌ها: عددهای حقیقی، استدلال و اثبات، خط و معادلهٔ خطی، "
         "مانده‌ها، تشابه، توان و ریشه، عبارت‌های جبری، معادلهٔ خطی، تابع خطی، آمار و احتمال، دایره، حجم و مساحت",
}


def topic_allowed(topic_id: int, grade, is_sampad: bool = False) -> bool:
    """آیا مبحث بانک سؤال برای این پایه مجاز است؟ (گیت سرورمحور)"""
    g = normalize_grade(grade)
    tid = int(topic_id)
    if tid >= 901 and not is_sampad:
        return False
    if g is None:
        return True
    allowed = TOPIC_GRADES.get(tid)
    return True if allowed is None else g in allowed


def action_allowed(action: str, grade, is_admin: bool = False) -> bool:
    """آیا ابزار حل‌گر برای این پایه مجاز است؟ (ادمین همیشه مجاز)"""
    if is_admin:
        return True
    g = normalize_grade(grade)
    if g is None:
        return True
    if action in GRADE_EXCLUSIVE_ACTIONS:
        return g in GRADE_EXCLUSIVE_ACTIONS[action]
    if action in GRADE_SHARED_ACTIONS:
        return g in GRADE_SHARED_ACTIONS[action]
    return True


def topics_for_grade(grade) -> list[int]:
    """شناسهٔ همهٔ مباحث مجاز این پایه — هرگز پایهٔ دیگر در آن نیست."""
    g = normalize_grade(grade)
    if g is None:
        return []
    return [tid for tid, grades in TOPIC_GRADES.items() if g in grades]
