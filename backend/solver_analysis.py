"""راند ۳۸ — تحلیل‌گر سؤال (Question Analyzer)
================================================
مرحلهٔ اول معماری Hybrid Solver:
  Normalize → Grade Detection → Topic Detection → Question Type Detection → Difficulty

همهٔ الگوها پایه‌محورند: الگوی تشخیصِ هر مبحث فقط در پایه‌هایی که سرفصل کتابند
فعال است (TOPIC_GRADES) — پس مثلاً «معادلهٔ درجهٔ دوم» هرگز برای پایهٔ ۷ تشخیص
داده نمی‌شود، حتی اگر متنش شبیه معادله باشد.
"""
from __future__ import annotations

import re
from functools import lru_cache

from backend.grade_policy import TOPIC_GRADES, normalize_grade

# ── نرمال‌سازی متن فارسی/عربی ──
_FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹"
_AR_DIGITS = "٠١٢٣٤٥٦٧٨٩"
_DIACRITICS = re.compile(r"[\u064B-\u065F\u0670\u06D6-\u06ED]")
_SPACES = re.compile(r"\s+")


def normalize_text(text) -> str:
    """ارقام فارسی/عربی → لاتین، یکسان‌سازی ی/ک، حذف اعراب، فاصلهٔ تمیز.
    خروجی مبنای تشخیص و کلید کش است — دو متن با این نرمال‌سازی برابر،
    یک سؤال واحد شمرده می‌شوند.
    راند ۴۳: ممیز فارسی «٫» (U+066B) → نقطه، جداکنندهٔ هزارگان «٬» حذف،
    منفی ریاضی «−» (U+2212) → خط تیره — قبلاً «۱٫۵ درصد از ۲۰۰» به‌جای ۳،
    عدد ۰٫۰۵ می‌داد (۱٫۵ به ۱ و ۵ می‌شکست)."""
    s = str(text or "")
    s = s.translate(str.maketrans(_FA_DIGITS + _AR_DIGITS, "0123456789" * 2))
    s = s.translate(str.maketrans("يك٠١٢٣٤٥٦٧٨٩،؛٪٫٬−", "یک٠١٢٣٤٥٦٧٨٩,;٪.,-"))
    s = s.translate(str.maketrans(",;", ",,"))
    s = re.sub(r"(?<=\d),(?=\d{3}(?!\d))", "", s)  # جداکنندهٔ هزارگان: 1,000 → 1000
    s = _DIACRITICS.sub("", s)
    s = s.replace("ـ", "")
    s = _SPACES.sub(" ", s).strip()
    return s


def _has(text: str, *words: str) -> bool:
    return any(w in text for w in words)


# ═══ الگوهای تشخیص مبحث — هر الگو فقط برای پایه‌های خودش ═══
# (topic, keyword-group) — topic باید در TOPIC_GRADES پایهٔ جاری مجاز باشد
_TOPIC_PATTERNS: dict[str, tuple] = {
    "fraction": ("کسر", "مخرج", "صورت کسر", "جمع کسر", "تفریق کسر", "دو سوم", "سه چهارم", "یک دوم", "یک پنجم", "نصف", "ثلث", "ربع"),
    "gcd_lcm": ("ب.م.م", "ب م م", "ک.م.م", "ک م م", "بزرگ‌ترین مقسوم", "کوچک‌ترین مضرب", "بمم", "کمم"),
    "primes": ("عدد اول", "اعداد اول", "عوامل اول", "تجزیه", "عامل اول"),
    "arithmetic": ("جمع", "تفریق", "ضرب", "تقسیم", "حاصل", "محاسبه کن", "چند می‌شود", "چند است"),
    "integer_ops": ("عدد صحیح", "اعداد صحیح", "منفی", "علامت دار", "قدر مطلق"),
    "proportion": ("تناسب", "نسبت", "متناسب", "ضربدرعرضی", "مقیاس"),
    "percent": ("درصد", "٪", "%", "تخفیف", "سود", "ضرر", "بیست درصد", "درصدی", "چند درصد"),
    "equation_linear": ("معادله", "حل کن", "مجهول", "x=", "3x", "4x", "5x", "عددی", "آن عدد"),
    "equation_quadratic": ("درجه دوم", "دلتا", "ریشه‌های معادله", "x^2", "x²", "مبیّن", "مبین"),
    "identities_factor": ("اتحاد", "تجزیه کن", "مربع کامل", "مزدوج", "فاکتور", "تفاضل مربع"),
    "power_root": ("توان", "به قوت", "جذر", "ریشه", "رادیکال", "توان صحیح", "نماد علمی", "مجذور", "مکعب"),
    "sequence": ("الگو", "دنباله", "جمله n", "جمله عمومی", "بعدی", "امتداد"),
    "pythagoras": ("فیثاغورس", "وتر", "ضلع مثلث قائم", "قائم‌الزاویه", "قائم الزاویه", "قائم"),
    "geometry_area": ("مساحت", "محیط", "مربع", "مستطیل", "مثلث", "ذوزنقه", "متوازی‌الاضلاع", "لوزی", "دایره", "شعاع", "قطر", "قطاع"),
    "geometry_angle": ("زاویه", "زاویه‌ها", "زوایای", "مکمل", "متمم", "موازی", "زاویه محاطی", "زاویه مرکزی", "زاویه حاده", "چندضلعی", "چند ضلعی", "پنج‌ضلعی", "پنج ضلعی", "شش‌ضلعی", "شش ضلعی", "هفت‌ضلعی", "هفت ضلعی", "هشت‌ضلعی", "هشت ضلعی"),
    "vectors": ("بردار", "ضرب داخلی", "قدر بردار", "جمع بردار"),
    "similarity": ("تشابه", "متشابه", "تالس", "نسبت تشابه"),
    "congruence": ("هم‌نهشتی", "هم نهشتی", "ض‌ض‌ض", "ض‌ز‌ض", "ز‌ض‌ز"),
    "linear_function": ("تابع خطی", "شیب", "عرض مبدأ", "معادله خط", "خط y=", "شیب خط"),
    "system_linear": ("سیستم معادلات", "دو معادله", "دو مجهول", "روش حذف", "روش جای‌گذاری"),
    "probability": ("احتمال", "تاس", "سکه", "شیر یا خط", "ترکیب", "جایگشت", "شانس"),
    "statistics": ("میانگین", "جدول فراوانی", "مد", "میانه", "دامنه", "فراوانی", "آمار", "نمودار"),
    "solid_volume": ("حجم", "مساحت سطح", "منشور", "استوانه", "هرم", "مخروط", "کره"),
    "rational_expr": ("عبارت گویا", "کسر جبری", "ساده کن", "عبارت جبری"),
    "coordinates": ("مختصات", "صفحه مختصات", "فاصله دو نقطه", "نقطه میانی", "محور طول‌ها", "محور عرض‌ها"),
    "set_theory": ("مجموعه", "اجتماع", "اشتراک", "ون", "فرمول شمول", "زیرمجموعه"),
    "word_problem": ("مسئله", "کلاس", "دانش‌آموز", "تعداد", "سالی", "سن", "پول", "قیمت", "لعیتر", "کیلومتر", "متر"),
}

# نگاشت topic → نوع سؤال پیش‌فرض
_TOPIC_TYPE = {
    "equation_linear": "equation",
    "equation_quadratic": "equation",
    "system_linear": "equation",
    "pythagoras": "geometry",
    "geometry_area": "geometry",
    "geometry_angle": "geometry",
    "similarity": "geometry",
    "congruence": "geometry",
    "solid_volume": "geometry",
    "vectors": "graph",
    "linear_function": "graph",
    "coordinates": "graph",
    "sequence": "pattern",
    "probability": "numeric",
    "statistics": "numeric",
    "percent": "numeric",
    "proportion": "numeric",
    "gcd_lcm": "numeric",
    "primes": "numeric",
    "fraction": "numeric",
    "arithmetic": "numeric",
    "integer_ops": "numeric",
    "power_root": "numeric",
    "identities_factor": "equation",
    "rational_expr": "equation",
    "set_theory": "numeric",
    "word_problem": "word_problem",
}

_TOPIC_FA = {
    "fraction": "کسرها", "gcd_lcm": "ب.م.م و ک.م.م", "primes": "اعداد اول",
    "arithmetic": "محاسبات عددی", "integer_ops": "اعداد صحیح", "proportion": "تناسب و نسبت",
    "percent": "درصد", "equation_linear": "معادله خطی", "equation_quadratic": "معادله درجه دوم",
    "identities_factor": "اتحاد و تجزیه", "power_root": "توان و ریشه", "sequence": "الگو و دنباله",
    "pythagoras": "فیثاغورس", "geometry_area": "محیط و مساحت", "geometry_angle": "زاویه و خطوط",
    "vectors": "بردارها", "similarity": "تشابه", "congruence": "هم‌نهشتی",
    "linear_function": "تابع خطی", "system_linear": "سیستم معادلات", "probability": "احتمال",
    "statistics": "آمار", "solid_volume": "حجم و مساحت سطح", "rational_expr": "عبارت‌های گویا",
    "coordinates": "مختصات", "set_theory": "مجموعه‌ها", "word_problem": "مسئلهٔ متنی",
}


# پل بین اسلاگ‌های تحلیل‌گر و شناسه‌های عددی مبحث‌ها (TOPIC_GRADES)
# راند ۴۱: به سطح ماژول آمد تا resolve_context/content-map هم از آن استفاده کنند.
TOPIC_TO_IDS = {
    "fraction": (1,), "gcd_lcm": (1,), "primes": (1, 2), "arithmetic": (1,),
    "integer_ops": (1,), "proportion": (12,), "percent": (12,),
    "equation_linear": (2, 9), "equation_quadratic": (2,), "identities_factor": (3,),
    "power_root": (5, 11, 18), "sequence": (13,), "pythagoras": (4,),
    "geometry_area": (14, 15, 21, 22, 23), "geometry_angle": (16, 21, 22),
    "vectors": (8, 23), "similarity": (17, 23), "congruence": (10,),
    "linear_function": (9, 19, 33), "system_linear": (2, 9), "probability": (6,),
    "statistics": (6,), "solid_volume": (15, 23, 35), "rational_expr": (9, 34),
    "coordinates": (8, 19), "set_theory": (20,), "word_problem": (20,),
}


def _topic_allowed_in_grade(topic: str, grade: str) -> bool:
    """مبحث فقط وقتی برای این پایه قابل تشخیص است که سرفصل کتاب همان پایه باشد."""
    grade_topics = {tid for tid, gs in TOPIC_GRADES.items() if grade in gs}
    return any(tid in grade_topics for tid in TOPIC_TO_IDS.get(topic, ()))


_EQUATION_TOPICS = ("equation_linear", "equation_quadratic", "system_linear")


def detect_topic(text: str, grade: str) -> tuple[str | None, str | None]:
    """تشخیص مبحث — فقط از الگوهای مجاز همان پایه. خروجی: (topic, topic_fa)
    هیچ الگوی پایهٔ دیگری به کار نمی‌رود.
    راند ۴۳: تشخیص ساختاری معادله — ۱) مبحث معادله‌ای بدون «=» حذف (ضد دزدی
    سؤال هندسی مثل «ضلع مجهول»)؛ ۲) x^2 → درجهٔ دوم؛ ۳) الگوی «2x+3=11» بی‌کلیدواژه
    هم معادلهٔ خطی شناخته می‌شود."""
    g = normalize_grade(grade)
    if g is None:
        return None, None
    t = text or ""
    best, best_score = None, 0
    # تشخیص ساختاری درجهٔ دوم — اولویت بر کلیدواژه‌ها («x^2-5x+6=0» وگرنه «5x»
    # آن را با امتیاز برابر، خطی می‌کند)
    if re.search(r"x\^2|x²|x\*\*2", t) and "=" in t and _topic_allowed_in_grade("equation_quadratic", g):
        return "equation_quadratic", _TOPIC_FA["equation_quadratic"]
    # تشخیص ساختاری درصد — «۲۵% از ۸۰» (عدد چسبیده به ٪/%) بدون رقابت با «چند است»
    if re.search(r"\d\s*(?:٪|%)", t) and _topic_allowed_in_grade("percent", g):
        return "percent", _TOPIC_FA["percent"]
    _is_word_eq = bool(
        re.search(r"(?:عددی|یک\s+عدد|آن\s+عدد|نصفش|برابرش)", t)
        and re.search(r"(?:برابر|مساوی|شود|شده\s+است)", t)
    )
    if _is_word_eq and _topic_allowed_in_grade("equation_linear", g):
        return "equation_linear", _TOPIC_FA["equation_linear"]
    for topic, words in _TOPIC_PATTERNS.items():
        if not _topic_allowed_in_grade(topic, g):
            continue
        if topic in _EQUATION_TOPICS and "=" not in t and not (topic == "equation_linear" and _is_word_eq):
            continue  # مبحث معادله بدون علامت مساوی معنا ندارد (ضد «مجهولِ» هندسی)
        score = sum(2 for w in words if w in t)
        if score > best_score:
            best, best_score = topic, score
    # تشخیص ساختاری — بعد از کلیدواژه‌ها، فقط وقتی چیزی بهتر پیدا نشد:
    if best in (None, "arithmetic") and "=" in t and "x" in t and any(c.isdigit() for c in t):
        if re.search(r"x\^2|x²|x\*\*2", t) and _topic_allowed_in_grade("equation_quadratic", g):
            best = "equation_quadratic"
        elif re.search(r"\d\s*x|x\s*[+\-*/^]|(^|\s)x\s*[=+\-]", t) and _topic_allowed_in_grade("equation_linear", g):
            best = "equation_linear"
    if best is None:
        # حداقل: مسئلهٔ متنی یا محاسباتی عمومی (اگر سرفصل پایه اجازه دهد)
        if _has(t, "مسئله") and _topic_allowed_in_grade("word_problem", g):
            return "word_problem", _TOPIC_FA["word_problem"]
        if _topic_allowed_in_grade("arithmetic", g):
            return "arithmetic", _TOPIC_FA["arithmetic"]
        return None, None
    return best, _TOPIC_FA.get(best)


def detect_question_type(text: str, topic: str | None) -> str:
    """نوع سؤال: numeric | equation | geometry | graph | pattern | word_problem | proof | general"""
    t = text or ""
    if _has(t, "اثبات کن", "ثابت کن", "اثبات کنید", "ثابت کنید", "قضیهٔ فیثاغورس را"):
        return "proof"
    if topic and topic in _TOPIC_TYPE:
        return _TOPIC_TYPE[topic]
    if _has(t, "رسم کن", "نمودار", "رسم کنید"):
        return "graph"
    return "general"


def detect_difficulty(text: str) -> str:
    """سه سطح — برای بانک دانش و برچسب خروجی."""
    t = text or ""
    big_nums = bool(re.search(r"\d{4,}", t))
    steps_like = _has(t, "سپس", "بعد از آن", "نصف", "دو برابر", "اگر و اگر", "هم‌زمان")
    proof_like = _has(t, "اثبات", "ثابت کن")
    multi = len([w for w in t.split() if w == "و"]) >= 4 or t.count("،") >= 3
    if proof_like or (big_nums and steps_like):
        return "hard"
    if steps_like or multi or big_nums:
        return "medium"
    return "easy"


def analyze(grade, text: str) -> dict:
    """پروفایل کامل سؤال — ورودی اصلی انتخاب مسیر حل در Hybrid Solver."""
    g = normalize_grade(grade)
    norm = normalize_text(text)
    topic, topic_fa = detect_topic(norm, g or "")
    qtype = detect_question_type(norm, topic)
    difficulty = detect_difficulty(norm)
    return {
        "grade": g,
        "text": norm,
        "topic": topic,
        "topicFa": topic_fa or "ریاضی عمومی",
        "questionType": qtype,
        "difficulty": difficulty,
    }


# ── کش تحلیل — همان متن + همان پایه دوباره تحلیل نمی‌شود (memoization) ──
@lru_cache(maxsize=1024)
def _analyze_cached(grade: str, norm_text: str) -> tuple:
    topic, topic_fa = detect_topic(norm_text, grade or "")
    qtype = detect_question_type(norm_text, topic)
    difficulty = detect_difficulty(norm_text)
    return (topic, topic_fa or "ریاضی عمومی", qtype, difficulty)


def analyze_cached(grade, text: str) -> dict:
    g = normalize_grade(grade)
    norm = normalize_text(text)
    topic, topic_fa, qtype, difficulty = _analyze_cached(g or "", norm)
    return {
        "grade": g,
        "text": norm,
        "topic": topic,
        "topicFa": topic_fa or "ریاضی عمومی",
        "questionType": qtype,
        "difficulty": difficulty,
    }
