"""
ریشه‌یابی خطای دانش‌آموز (Error / Misconception Diagnosis)
===========================================================
When a student answers wrong, we do NOT just say "غلط بود".
We try to answer the jury question: «علت کج‌فهمی او چیست؟»

Every lesson exercise carries an optional `mis` (misconception) tag.
Quiz questions are matched to misconception patterns through keyword rules.
diagnose_wrong_answers() groups the mistakes, ranks the biggest misconceptions
and proposes the exact remedial lesson from the learning path.
"""
from __future__ import annotations

import re
from collections import defaultdict

# ---------------------------------------------------------------------------
# Misconception registry: mis_id -> metadata + remedial lesson
# (remedy lesson ids must exist in backend/learning_content)
# ---------------------------------------------------------------------------

MISCONCEPTIONS: dict[str, dict] = {
    # --- کسر و اعداد گویا ---
    "frac-common-denom": {
        "title": "جمع/تفریق کسرها با مخرج نابرابر",
        "hint": "صورت‌ها را مستقیم جمع می‌کنی، در حالی که اول باید مخرج‌ها را یکی کنی.",
        "advice": "قبل از جمع یا تفریق، کسرها را به مخرج مشترک ببر؛ بعد فقط صورت‌ها را جمع کن.",
        "remedyLesson": "g7-u3-l2",
    },
    "frac-mult-vs-add": {
        "title": "اشتباه ضرب با جمع کسر",
        "hint": "در ضرب کسرها نیازی به مخرج مشترک نیست؛ صورت در صورت، مخرج در مخرج.",
        "advice": "قانون را مرور کن: جمع ← مخرج مشترک؛ ضرب ← مستقیم. این دو را با هم قاطی نکن.",
        "remedyLesson": "g7-u3-l3",
    },
    "frac-divide-invert": {
        "title": "تقسیم کسرها (وارون کردن)",
        "hint": "در تقسیم کسر، باید در وارونِ کسر دوم ضرب کنی.",
        "advice": "تقسیم بر کسر = ضرب در وارون آن. تمرین «بُر گردان» را دیدهای؟",
        "remedyLesson": "g7-u3-l3",
    },
    "frac-simplify": {
        "title": "ساده‌سازی و ترتیب کسرها",
        "hint": "می‌توانی صورت و مخرج را بر عدد مشترک تقسیم کنی تا ساده‌تر شود.",
        "advice": "همیشه قبل از مقایسه، کسر را ساده کن؛ بعد با مخرج مشترک مقایسه کن.",
        "remedyLesson": "g7-u3-l1",
    },
    # --- عددهای صحیح ---
    "int-sign": {
        "title": "خطای علامت در عددهای منفی",
        "hint": "علامت‌های منفی را جابه‌جا یا حذف کرده‌ای.",
        "advice": "قانون علامت‌ها را تمرین کن: منفی × منفی = مثبت؛ تفریق عدد منفی یعنی جمع با مثبت آن.",
        "remedyLesson": "g8-u1-l1",
    },
    "int-order": {
        "title": "مقایسه عددهای صحیح",
        "hint": "عدد منفی با قدر مطلق بزرگ‌تر، خودش کوچک‌تر است.",
        "advice": "روی محور فکر کن: هر چه از صفر به سمت چپ برویم، عدد کوچک‌تر است.",
        "remedyLesson": "g8-u1-l1",
    },
    # --- ترتیب عملیات ---
    "op-order": {
        "title": "ترتیب انجام عملیات",
        "hint": "اول توان، بعد ضرب/تقسیم، بعد جمع/تفریق؛ پرانتز همیشه اول.",
        "advice": "دستور «پ.ت.ض.ج» را به کار ببر: پرانتز، توان، ضرب و تقسیم، جمع و تفریق.",
        "remedyLesson": "g8-u1-l3",
    },
    # --- جبر ---
    "alg-like-terms": {
        "title": "جمع جملات غیرمتشابه",
        "hint": "فقط جملات متشابه (هم‌متغیر و هم‌توان) با هم جمع می‌شوند.",
        "advice": "جمله‌های مشابه را با رنگ جدا کن؛ ۳x و ۳x² با هم جمع نمی‌شوند!",
        "remedyLesson": "g8-u4-l1",
    },
    "alg-distribute-sign": {
        "title": "پخش کردن علامت منفی",
        "hint": "وقتی پرانتز با علامت منفی باز می‌شود، علامت همه جمله‌ها عوض می‌شود.",
        "advice": "منفی پشت پرانتز را روی «همه» جمله‌های داخل پرانتز پخش کن.",
        "remedyLesson": "g8-u4-l1",
    },
    "alg-identity": {
        "title": "اتحادها و باز کردن مربع",
        "hint": "مربع یک جمله دو جمله‌ای برابر مجموع مربع‌ها نیست!",
        "advice": "اتحاد مربع دو جمله‌ای: (a+b)² = a² + 2ab + b² — جمله وسطی فراموش نشود.",
        "remedyLesson": "g8-u4-l3",
    },
    "alg-equation-balance": {
        "title": "حفظ تعادل معادله",
        "hint": "هر عملیتی روی یک طرف معادله انجام دادی، باید دقیقاً روی طرف دیگر هم انجام شود.",
        "advice": "معادله را مثل ترازو ببین؛ هر جابه‌جایی باید در هر دو کفه انجام شود.",
        "remedyLesson": "g8-u4-l2",
    },
    "alg-eq2": {
        "title": "معادله درجه دوم (دو جواب)",
        "hint": "معادله درجه دوم معمولاً دو جواب دارد؛ هر دو را بررسی کن.",
        "advice": "بعد از تجزیه هر عامل را صفر قرار بده؛ جواب‌های به‌دست‌آمده را در سوال تست کن.",
        "remedyLesson": "g9-u3-l3",
    },
    # --- توان و جذر ---
    "exp-add": {
        "title": "قانون ضرب توان‌ها",
        "hint": "در ضرب دو توان از یک پایه، توان‌ها «جمع» می‌شوند نه ضرب.",
        "advice": "a^m × a^n = a^(m+n) — توان‌ها در ضرب جمع می‌شوند.",
        "remedyLesson": "g8-u7-l1",
    },
    "exp-power": {
        "title": "توانِ توان",
        "hint": "(a^m)^n = a^(m×n) — توان‌ها در توان، ضرب می‌شوند.",
        "advice": "توان روی توان را ضرب کن، نه جمع.",
        "remedyLesson": "g8-u7-l1",
    },
    "exp-negative": {
        "title": "توان منفی",
        "hint": "توان منفی یعنی وارون، نه عدد منفی!",
        "advice": "a^(-n) = 1/a^n — توان منفی عدد را منفی نمی‌کند.",
        "remedyLesson": "g8-u7-l2",
    },
    "root-meaning": {
        "title": "معنی جذر",
        "hint": "جذر عدد، عددی است که اگر در خودش ضرب شود، آن عدد را می‌دهد.",
        "advice": "برای جذرگیری، مربع‌های کامل را بشناس: ۱،۴،۹،۱۶،۲۵،۳۶،۴۹،۶۴،۸۱،۱۰۰.",
        "remedyLesson": "g8-u7-l4",
    },
    # --- فیثاغورس ---
    "pyth-hyp": {
        "title": "تشخیص وتر در رابطه فیثاغورس",
        "hint": "وتر همیشه بزرگ‌ترین ضلع و روبه‌روی زاویه ۹۰ درجه است.",
        "advice": "اول وتر را پیدا کن؛ وتر به تنهایی در یک طرف تساوی است: a²+b²=c².",
        "remedyLesson": "g8-u6-l2",
    },
    "pyth-apply": {
        "title": "کاربرد رابطه فیثاغورس",
        "hint": "در مسائل، قبل از جای‌گذاری، مشخص کن دنبال ساق هستی یا وتر.",
        "advice": "اگر دنبال ساق هستی: c²−b²=a². اگر دنبال وتر هستی: a²+b²=c².",
        "remedyLesson": "g8-u6-l3",
    },
    # --- هندسه: زوایا و خطوط ---
    "geo-angle-sum": {
        "title": "مجموع زوایای چندضلعی/مثلث",
        "hint": "مجموع زوایای داخلی مثلث ۱۸۰° و چهارضلعی ۳۶۰° است.",
        "advice": "برای چندضلعی از فرمول (n−2)×180° استفاده کن.",
        "remedyLesson": "g8-u3-l3",
    },
    "geo-parallel": {
        "title": "زوایای خطوط موازی و قاطع",
        "hint": "زوایای متناظر و متبادل داخلی برابرند؛ زوایای متحاذی مکمل‌اند.",
        "advice": "قبل از حل، روی شکل زوایای متناظر را علامت بزن؛ قاعده درست را انتخاب کن.",
        "remedyLesson": "g8-u5-l3",
    },
    "geo-congruence": {
        "title": "انتخاب حالت هم‌نهشتی مثلث‌ها",
        "hint": "فقط سه حالت خاص (ض‌ض‌ض، ض‌ض‌زا، زا‌ض‌زا) هم‌نهشتی را تضمین می‌کند.",
        "advice": "داده‌های دو مثلث را بنویس؛ ببین کدام حالت هم‌نهشتی کامل است. «زازا» کافی نیست!",
        "remedyLesson": "g9-u5-l2",
    },
    "geo-circle-angle": {
        "title": "زاویه مرکزی و محاطی",
        "hint": "زاویه محاطی نصف زاویه مرکزی هم قوس است.",
        "advice": "همیشه قوس مشترک را پیدا کن؛ بعد نسبت مرکزی/محاطی را بنویس.",
        "remedyLesson": "g8-u9-l2",
    },
    "geo-poly-area": {
        "title": "مساحت و محیط چندضلعی‌ها",
        "hint": "فرمول‌های مساحت را با شکل متناسبش قاطی نکن.",
        "advice": "برای هر شکل، ارتفاع متناسب با همان قاعده را پیدا کن؛ واحدها را یکسان کن.",
        "remedyLesson": "g8-u3-l1",
    },
    # --- آمار و احتمال ---
    "stat-mean": {
        "title": "میانگین و شاخص‌های آماری",
        "hint": "میانگین = مجموع داده‌ها تقسیم بر تعداد آن‌ها.",
        "advice": "قبل از محاسبه، تعداد داده‌ها را دقیق بشمار؛ داده تکراری را هم بشمار.",
        "remedyLesson": "g8-u8-l1",
    },
    "prob-space": {
        "title": "فضای نمونه در احتمال",
        "hint": "احتمال = موارد مطلوب تقسیم بر کل موارد ممکن (نه موارد نامطلوب).",
        "advice": "اول فضای نمونه را کامل بنویس، بعد بشمار؛ در پرتاب دو سکه ۴ حالت داریم نه ۳.",
        "remedyLesson": "g8-u8-l3",
    },
    # --- بردار و مختصات ---
    "coord-order": {
        "title": "ترتیب مختصات (طول، عرض)",
        "hint": "اول طول (x) و بعد عرض (y) نوشته می‌شود.",
        "advice": "برای یافتن مختصات، اول افقی (x) حرکت کن، بعد عمودی (y).",
        "remedyLesson": "g8-u5-l1",
    },
    "vec-dir": {
        "title": "جهت و اندازه بردار",
        "hint": "بردار هم اندازه دارد هم جهت؛ علامت مؤلفه‌ها جهت را تعیین می‌کند.",
        "advice": "هر مؤلفه را جدا حساب کن: منفی یعنی خلاف جهت محور.",
        "remedyLesson": "g8-u5-l2",
    },
    # --- مسئله کلامی ---
    "wp-model": {
        "title": "مدل‌سازی مسئله کلامی",
        "hint": "از متن مسئله، رابطه ریاضی درستی ساخته نشده است.",
        "advice": "مجهول را x بگیر، جمله‌به‌جمله متن را به معادله ترجمه کن، بعد حل کن.",
        "remedyLesson": "g8-u4-l4",
    },
    "wp-unit": {
        "title": "واحدها و تبدیل آن‌ها",
        "hint": "واحدها را یکسان کن؛ کیلومتر با متر جمع نمی‌شود!",
        "advice": "قبل از هر محاسبه‌ای همه کمیت‌ها را به یک واحد تبدیل کن.",
        "remedyLesson": "g7-u6-l1",
    },
    # --- تشابه ---
    "sim-ratio": {
        "title": "نسبت اضلاع در مثلث‌های متشابه",
        "hint": "اضلاع متناظر باید به یک نسبت باشند؛ متناظرها را درست جفت کن.",
        "advice": "اضلاع متناظر را با ترتیب رأس‌های متناظر پیدا کن، بعد نسبت بگیر.",
        "remedyLesson": "g9-u6-l1",
    },
    # --- تابع و تناسب خطی ---
    "func-linear": {
        "title": "تابع خطی و شیب",
        "hint": "شیب = تغییر y تقسیم بر تغییر x؛ در تابع خطی ثابت است.",
        "advice": "دو نقطه از نمودار را بردار و شیب را حساب کن؛ بعد b را از y=ax+b پیدا کن.",
        "remedyLesson": "g9-u4-l2",
    },
    # --- اعشار و درصد ---
    "dec-place": {
        "title": "ارزش مکانی در عددهای اعشاری",
        "hint": "جاگذاری ممیز و ارقام را دقیق بررسی کن.",
        "advice": "اعداد را زیر هم بنویس و ممیزها را روبه‌روی هم بگذار.",
        "remedyLesson": "g7-u4-l1",
    },
    "pct-meaning": {
        "title": "درصد به عنوان کسر از صد",
        "hint": "درصد یعنی «از هر ۱۰۰»؛ ۲۵٪ یعنی ۲۵ از ۱۰۰.",
        "advice": "درصد را به کسر یا اعشار تبدیل کن، بعد در کل ضرب کن.",
        "remedyLesson": "g7-u6-l3",
    },
}

# ---------------------------------------------------------------------------
# Keyword rules: map question text -> likely misconception (used when the
# question itself carries no explicit `mis` tag — e.g. DB quiz questions).
# ---------------------------------------------------------------------------

_KEYWORD_RULES: list[tuple[tuple[str, ...], str]] = [
    (("مخرج", "کسر"), "frac-common-denom"),
    (("وارون", "تقسیم"), "frac-divide-invert"),
    (("منفی", "علامت"), "int-sign"),
    (("توان",), "exp-add"),
    (("جذر", "ریشه"), "root-meaning"),
    (("اتحاد", "مربع"), "alg-identity"),
    (("معادله",), "alg-equation-balance"),
    (("فیثاغورس", "وتر"), "pyth-hyp"),
    (("موازی", "قاطع"), "geo-parallel"),
    (("هم‌نهشتی", "هم نهشتی", "مثلث"), "geo-congruence"),
    (("محاطی", "مرکزی", "دایره"), "geo-circle-angle"),
    (("میانگین", "میانه"), "stat-mean"),
    (("احتمال", "سکه", "تاس"), "prob-space"),
    (("بردار",), "vec-dir"),
    (("مختصات",), "coord-order"),
    (("درصد",), "pct-meaning"),
    (("تشابه", "متشابه"), "sim-ratio"),
    (("شیب", "تابع"), "func-linear"),
]

_FA_LETTERS = ("الف", "ب", "ج", "د")


def _normalize(text: str) -> str:
    return (text or "").replace("ی", "ی").replace("ك", "ک").strip()


def _guess_mis(item: dict) -> str | None:
    """Explicit tag wins; otherwise keyword heuristics on question/explanation."""
    mis = (item.get("mis") or "").strip()
    if mis in MISCONCEPTIONS:
        return mis
    hay = _normalize(" ".join([
        str(item.get("question_text") or ""),
        str(item.get("explanation") or ""),
        str(item.get("topic_title") or ""),
    ]))
    for keywords, mis_id in _KEYWORD_RULES:
        if any(k in hay for k in keywords):
            return mis_id
    return None


def diagnose_wrong_answers(wrong_items: list[dict], learning_state: dict | None = None) -> dict:
    """Build the «چرا اشتباه کردی؟» report from a list of wrong answers.

    wrong_items: [{"question_text","selected_letter","correct_letter",
                   "explanation","topic_id","topic_title","difficulty","mis"}, ...]
    learning_state: full state or learning blob (used to link remedy lessons).
    """
    wrong_items = wrong_items or []
    if not wrong_items:
        return {
            "summary": "در این اجرا هیچ پاسخ اشتباهی نداشتی — عالی بود! 🌟",
            "issues": [],
            "generalAdvice": "همین روند را حفظ کن؛ برای چالش بیشتر سراغ سطح «سخت» برو.",
            "severity": "none",
        }

    groups: dict[str, list[dict]] = defaultdict(list)
    untagged: list[dict] = []
    for item in wrong_items:
        mis = _guess_mis(item)
        if mis:
            groups[mis].append(item)
        else:
            untagged.append(item)

    total = len(wrong_items)
    issues = []
    for mis_id, items in groups.items():
        meta = MISCONCEPTIONS[mis_id]
        sample = items[0]
        issues.append({
            "mis": mis_id,
            "title": meta["title"],
            "count": len(items),
            "percent": round(len(items) / total * 100),
            "hint": meta["hint"],
            "advice": meta["advice"],
            "exampleQuestion": (sample.get("question_text") or "")[:180],
            "remedyLesson": meta.get("remedyLesson"),
        })
    issues.sort(key=lambda x: (-x["count"], x["title"]))

    # general advice from the biggest issue
    general = (
        f"بزرگ‌ترین الگوی خطای تو «{issues[0]['title']}» است "
        f"({issues[0]['count']} خطا از {total} خطا). "
        "درس جبرانی پیشنهادی را انجام بده و بعد دوباره تمرین کن — این دقیقاً همان روشی است "
        "که قهرمانان ریاضی استفاده می‌کنند: خطا را ریشه‌یابی کن، نه اینکه فقط جواب را عوض کنی!"
        if issues else "خطاها پراکنده‌اند؛ یک مرور کلی از درس‌های مرتبط انجام بده."
    )

    if untagged:
        issues.append({
            "mis": "misc",
            "title": "خطاهای متفرقه",
            "count": len(untagged),
            "percent": round(len(untagged) / total * 100),
            "hint": "این خطاها الگوی مشخصی ندارند.",
            "advice": "دقت محاسباتی را بالا ببر: مرحله‌به‌مرحله بنویس و در آخر جای‌گذاری را چک کن.",
            "exampleQuestion": (untagged[0].get("question_text") or "")[:180],
            "remedyLesson": None,
        })

    severity = "high" if total >= 5 or (issues and issues[0].get("percent", 0) >= 60) else (
        "medium" if total >= 2 else "low"
    )

    return {
        "summary": f"در {total} پاسخ اشتباه، {len(groups)} الگوی کج‌فهمی شناسایی شد.",
        "issues": issues,
        "generalAdvice": general,
        "severity": severity,
        "remedialPath": [
            {"lessonId": i["remedyLesson"], "why": i["title"]}
            for i in issues if i.get("remedyLesson")
        ][:3],
    }
