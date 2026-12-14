# -*- coding: utf-8 -*-
"""راند ۳۳ — گارد زبان فارسی برای همهٔ خروجی‌های AI معلم.

مشکل گزارش‌شده توسط کاربر: «حالت معلم به صورت انگلیسی پیشنهاد میده».
ریشه: پرامپت‌ها فارسی بودند ولی الزام صریحِ «فقط فارسی» نداشتند و مدلِ
چندزبانه گاهی جمله یا کل آیتم را انگلیسی برمی‌گرداند.

راهکار (سه لایه):
۱) PERSIAN_RULE — جملهٔ الزام که به «همهٔ» پرامپت‌های معلم الصاق می‌شود.
۲) looks_english() — تشخیص این‌که متن عمدتاً انگلیسی است (نه چند واژهٔ فنی).
۳) strip_english_items() — حذف آیتم‌های انگلیسی از لیست‌ها (تا فالبک فارسی بماند).

این ماژول فقط ابزار است؛ سیاستِ retry/فالبک هر caller خودش تعیین می‌کند.
"""
from __future__ import annotations

import re

# جملهٔ الزام — به انتهای هر system prompt معلم الصاق می‌شود
PERSIAN_RULE = (
    "قانون مهم زبان: پاسخ تو باید «کاملاً به زبان فارسی» باشد — حتی یک کلمهٔ انگلیسی در متن‌ها ننویس. "
    "نام علمی لازم است؟ معادل فارسی را بنویس و در پرانتز حداکثر یک واژهٔ لاتین. "
    "اعداد را با ارقام فارسی (۱۲۳) بنویس. ایموجی مجاز است.\n"
    "زنجیرهٔ فکر، تحلیل دستور یا مقدمهٔ آماده‌سازی ممنوع — مستقیم پاسخ نهایی فارسی را از همان خط اول بنویس."
)

# واژه‌های فنیِ مجاز که نباید متن را «انگلیسی» حساب کنند
_LATIN_OK = {
    "x", "y", "n", "pi", "cm", "mm", "km", "xp", "ok",
}

_WORD_RE = re.compile(r"[A-Za-z]{2,}")
_TOTAL_WORD_RE = re.compile(r"[\u0600-\u06FF]{2,}|[A-Za-z]{2,}")


def latin_ratio(text: str) -> float:
    """نسبت واژه‌های لاتین به کل واژه‌ها (فارسی + لاتین). ۰..۱"""
    if not text:
        return 0.0
    words = _TOTAL_WORD_RE.findall(str(text))
    if not words:
        return 0.0
    latin = [w for w in words if w.isascii() and w.lower() not in _LATIN_OK]
    return len(latin) / len(words)


def looks_english(text: str, threshold: float = 0.5) -> bool:
    """متن عمدتاً انگلیسی است؟ (نصف یا بیشتر واژه‌ها لاتینِ غیرمجاز)"""
    return latin_ratio(text) >= threshold


# نمادهای ابتدای پاسخ مدل (markdown و …) که نباید «شروعِ انگلیسی» حساب شوند
_LEAD_NOISE_RE = re.compile(r"^[\s#>*`~\-–—•▪0-9.()\[\]\"']+")


def _has_persian_sentence(text: str) -> bool:
    """حداقل یک جملهٔ فارسی معنادار (۳+ واژهٔ پیوسته فارسی)؟"""
    return bool(re.search(r"[\u0600-\u06FF]{3,}(?:[\s\u200c]+[\u0600-\u06FF]{2,}){2,}", text or ""))


def _starts_persian(text: str) -> bool:
    """متن (پس از حذف نمادهای ابتدای خط) با حروف فارسی شروع می‌شود؟"""
    s = _LEAD_NOISE_RE.sub("", str(text or ""))
    return bool(s) and "\u0600" <= s[0] <= "\u06FF"


def strip_non_persian_preamble(text: str, *, max_cut: int = 2500) -> str:
    """راند ۳۳ — حذف پیش‌درآمدِ غیرفارسی (نشتِ زنجیرهٔ فکر مدل).

    مدل گاهی خروجی را با «Here's a thinking process: ...» یا چند خط
    انگلیسیِ تحلیلی شروع می‌کند و بعد متن فارسی اصلی می‌آید. این تابع
    تا اولین جملهٔ فارسی معنادار را حذف می‌کند (سقف برداشت: max_cut).
    اگر متن از اول فارسی بود، دست‌نخورده برمی‌گردد.
    """
    if not text:
        return text
    s = str(text).lstrip()
    if not s:
        return s
    # خروجی JSON (نقش example و …) هرگز بریده نشود — پاسخ ساختاریافته است
    if s[0] in "{[" or s.startswith("```"):
        return s
    # اگر متن از همان ابتدا فارسی است، نیازی به برش نیست
    if _starts_persian(s):
        return s
    m = re.search(r"[\u0600-\u06FF]{3,}(?:[\s\u200c]+[\u0600-\u06FF]{2,}){2,}", s)
    if not m or m.start() > max_cut:
        return s
    # برشِ خط‌محور: از ابتدای «خطِ» اولین جملهٔ فارسی — تا سلام‌ها و
    # عبارت‌های کوتاه فارسیِ همان خط (مثل «سلام! امروز…») هم حفظ شوند؛
    # اما اگر پیش از فارسیِ همان خط، انگلیسیِ چرب‌ورط زیاد بود، از خودِ
    # اولین حرف فارسی ببُر.
    line_start = s.rfind("\n", 0, m.start()) + 1
    line_prefix = s[line_start:m.start()]
    if len(re.findall(r"[A-Za-z]", line_prefix)) > 12:
        return s[m.start():].lstrip()
    return s[line_start:].lstrip()


def has_english_contamination(text: str, threshold: float = 0.3) -> bool:
    """آلودگی جزئی: حتی یک‌سوم لاتین برای متن فارسی دانش‌آموز زیاد است."""
    return latin_ratio(text) >= threshold


# ───────────────── راند ۳۳: مدیریت نشتِ زنجیرهٔ فکر (reasoning leak) ─────────────────
# وقتی مدل content خالی بدهد و پاسخ در فیلد reasoning بیاید، متن با
# «Here's a thinking process:» یا «- User says: ...» شروع می‌شود.
# این امضاها فقط در ۶۰۰ کاراکتر اول جست‌وجو می‌شوند.

_THINKING_SIGS = (
    "here's a thinking", "thinking process", "let me think", "user says:",
    "1. **analyze", "- user says", "**analysis**", "now i'll", "let me now",
    "let's start by", "wait, let me", "okay, the user",
)

# مارکرهای «پاسخ نهایی» — بعد از آخرین موردِ معتبر می‌بُریم
_FINAL_MARK_RE = re.compile(
    r"(?:\*{0,3}\s*(?:final answer|answer|پاسخ نهایی|جواب نهایی|پاسخ کامل)\s*[:：]\s*\*{0,3})",
    re.IGNORECASE,
)


def looks_like_reasoning_trace(text: str) -> bool:
    """شروعِ متن، امضای زنجیرهٔ فکر دارد؟ (نه پاسخِ تمیز)"""
    head = str(text or "")[:600].lower()
    return any(sig in head for sig in _THINKING_SIGS)


def looks_foreign_start(text: str, *, window: int = 120) -> bool:
    """راند ۳۳ — آغازِ متن فارسی نیست (لاتین/فینگلیش غالب است؟)

    مدل گاهی پاسخ را با «فینگلیش» شروع می‌کند (Shohud-e aval …) —
    آغازِ پاسخِ سالم فارسی‌غالب است؛ اینجا نسبت ۱۲۰ کاراکتر اول را
    می‌سنجیم (اعداد و نمادها بی‌طرف‌اند).
    """
    s = _LEAD_NOISE_RE.sub("", str(text or "").lstrip())
    head = s[:window]
    if not head:
        return False
    fa_chars = len(re.findall(r"[\u0600-\u06FF]", head))
    latin_chars = len(re.findall(r"[A-Za-z]", head))
    if latin_chars == 0:
        return False
    return latin_chars > fa_chars


def extract_final_persian_answer(text: str, *, max_cut: int = 5000) -> str | None:
    """از متنِ آلوده به زنجیرهٔ فکر، فقط پاسخ نهایی فارسی را بیرون می‌کشد.

    برگرداندن None یعنی متن قابل نجات نیست (تمام reasoning است).
    """
    if not text:
        return None
    s = str(text).lstrip()

    # ۱) اگر از اول فارسی و بدون امضای تفکر است → همان متن (برش پیش‌درآمد انگلیسی)
    if not looks_like_reasoning_trace(s):
        return strip_non_persian_preamble(s, max_cut=max_cut)

    # ۲) آخرین مارکرِ «پاسخ نهایی» که بعدش متن فارسی معنادار دارد
    best = None
    for m in _FINAL_MARK_RE.finditer(s):
        tail = s[m.end():].lstrip()
        if _has_persian_sentence(tail[:400]):
            best = m
    if best:
        return s[best.end():].lstrip()

    # ۳) درس ساختاریافته: آخرین «شروعِ بخش ۱» مثل «۱)» یا «**۱**» که بعدش
    # متن فارسی طولانی می‌آید — درس کامل از همان‌جا شروع می‌شود
    for m in re.finditer(r"(?m)^[ \t>*-]{0,4}(\*\*)?\s*[۱1][)\.\-،:]", s):
        tail = s[m.start():]
        if _has_persian_sentence(tail[:300]) and len(tail) > 150:
            return tail.lstrip()

    # ۴) آخرین پاراگرافی که با فارسی شروع می‌شود و جملهٔ فارسی دارد
    paras = re.split(r"\n\s*\n", s)
    for p in reversed(paras):
        pl = p.lstrip()
        if _starts_persian(pl) and _has_persian_sentence(pl[:400]) and len(pl) > 120:
            return pl
    return None


def strip_english_items(items: list, *, fields: tuple = ("title", "body")) -> list:
    """از لیستِ dict ها، آیتم‌هایی که فیلدهایشان انگلیسی‌اند حذف می‌شوند."""
    kept = []
    for it in items or []:
        if not isinstance(it, dict):
            continue
        texts = [str(it.get(f) or "") for f in fields]
        joined = " ".join(texts)
        if looks_english(joined, 0.5):
            continue
        kept.append(it)
    return kept


def enforce(system_prompt: str) -> str:
    """الزام فارسی را به system prompt الصاق می‌کند (یک‌بار، idempotent)."""
    if "قانون مهم زبان" in (system_prompt or ""):
        return system_prompt
    return (system_prompt or "").rstrip() + "\n\n" + PERSIAN_RULE
