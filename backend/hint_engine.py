# -*- coding: utf-8 -*-
"""Hint Engine — راند ۳۱ (فاز ۱۷).

سیستم Hint چهارلایه — به‌جای فورا جواب دادن، دانش‌آموز را قدم‌به‌قدم هدایت می‌کند:

  Hint 1 → بسیار کوچک (فقط یک اشارهٔ کوتاه)
  Hint 2 → جهت‌دهی (یک سوال/بازتاب برای حرکت)
  Hint 3 → ایده اصلی (نقشه‌ی کلی روش)
  Hint 4 → قدم بعدی (یک گام خاص از حل)
  Solution → جواب کامل (فقط در صورت نیاز)

هدف: Student Thinking نه Answer Delivery.

منابع Hint:
1. سؤال از موضوع/مبحث فعلی کاربر (از KB context)
2. نوع سؤال (mcq, numeric, multi-step, descriptive)
3. اگر کاربر پاسخ غلط داده، Hint را بر اساس نوع اشتباه تنظیم کن

استراتژی تولید Hint:
- Hint 1-2: pure Python (سریع، بدون AI، از KB)
- Hint 3-4: hybrid — ابتدا تلاش با KB metadata، اگر نبود با AI
- Solution: AI با full KB context

هر تابع هرگز exception نمی‌دهد — اگر همه چیز شکست بخورد، Hint ساده برمی‌گردد.
"""
from __future__ import annotations

import logging
import re
from typing import Any

logger = logging.getLogger("hint_engine")


# ─── الگوهای Hint ۱ (اشارهٔ کوچک) ──────────────────────────────────────────────
# این Hintها «generic» هستند — برای هر سؤالی می‌توان استفاده کرد
HINT1_TEMPLATES = {
    "mcq": [
        "یک بار صورت سؤال را دوباره بخوان — دقیقاً چه چیز را می‌خواهند؟",
        "به کلمات کلیدی در صورت سؤال دقت کن: «چند»، «نسبت»، «حاصل»، «بزرگ‌ترین».",
        "هر گزینه را در ذهنت امتحان کن — آیا با شرایط سؤال سازگار است؟",
    ],
    "input": [
        "اول یک تخمین بزن — جواب باید مثبت باشد یا منفی؟ کوچک‌تر از ۱۰ یا بزرگ‌تر؟",
        "واحد جواب را در نظر بگیر — اگر مساحت می‌پرسند، واحد مربع است.",
        "صورت سؤال را خط‌به‌خط بخوان و داده‌ها را یادداشت کن.",
    ],
    "tf": [
        "یک مثال عددی بساز و ببین جمله درست می‌شود یا نه.",
        "به کلمه‌های مطلق دقت کن: «همیشه»، «هرگز»، «همه» — معمولاً در سؤال‌های درست/غلط این‌ها نشانهٔ غلط بودن است.",
    ],
    "order": [
        "اول کاری را پیدا کن که باید قبل از همه چیز انجام شود — بقیه از آن می‌آیند.",
        "آخرین گام را پیدا کن — چیزی که پس از همه چیز انجام می‌شود.",
    ],
    "steps": [
        "یک قدم پیش‌بینی کن — اگر درست بود، ادامه می‌دهیم.",
        "بین گزینه‌ها، آن که با داده‌های فعلی تطابق دارد را انتخاب کن.",
    ],
    "descriptive": [
        "اول یک «فرض» بنویس — چیزی که می‌خواهی ثابت کنی یا پیدا کنی.",
        "داده‌ها را فهرست کن؛ بعد بگو از کدام داده شروع می‌کنی.",
    ],
    "default": [
        "صورت سؤال را یک بار دیگر آرام بخوان و داده‌ها را یادداشت کن.",
        "یک تخمین بزن — جواب باید در چه بازه‌ای باشد؟",
    ],
}


# ─── الگوهای Hint ۲ (جهت‌دهی با سؤال باز) ────────────────────────────────────
HINT2_TEMPLATES = {
    "mcq": [
        "دو گزینه را که احتمالاً غلط‌اند حذف کن. بین بقیه کدام با فرمول/قاعده سازگار است؟",
        "اگر مقدار دقیق را نمی‌دانی، یک عدد ساده را امتحان کن — آیا گزینه‌ها از آن می‌آیند؟",
        "به مفهوم پشت سؤال فکر کن: این سؤال دربارهٔ {concept} است. چه فرمولی به آن ربط دارد؟",
    ],
    "input": [
        "ابتدا فرمول را بنویس؛ بعد مقادیر را در آن قرار بده.",
        "آیا پیش‌نیاز این محاسبه را یادآوری کرده‌ای؟ مثلاً {concept}.",
        "یک تخمین: جواب نهایی نزدیک به چیست؟ اگر خیلی دور است، بازخوانی کن.",
    ],
    "tf": [
        "یک مثال بساز و بنویس — آیا مطابق گفته است؟",
        "نقض‌مثال: می‌توانی عددی پیدا کنی که جمله را غلط کند؟",
        "این جمله دربارهٔ {concept} است — چه خاصیتی از آن می‌دانی؟",
    ],
    "order": [
        "اول کاری را پیدا کن که وابسته به چیزی نیست (پیش‌نیاز ندارد) — آن اول است.",
        "بعد از آن، کدام گام با نتیجهٔ گام اول انجام می‌شود؟",
    ],
    "steps": [
        "گزینه‌ای را انتخاب که گام بعدیِ منطقی است — نه آن که «جواب نهایی» است.",
        "به این فکر کن: اگر این گام را انجام دهم، چه اطلاعاتی به دست می‌آید؟",
    ],
    "descriptive": [
        "نقشه را در ذهن بساز: ۱) داده‌ها، ۲) فرمول/قاعده، ۳) محاسبه، ۴) جواب.",
        "برای {concept}، چه تعریف/فرمولی یادگرفته‌ای؟ آن را بنویس.",
    ],
    "default": [
        "اول داده‌ها را فهرست کن؛ بعد بپرس هر کدام چه اطلاعاتی می‌دهند.",
        "به چه مفهومی از کتاب درسی این سؤال ربط دارد؟",
    ],
}


# ─── Hint ۳ (ایده اصلی) — منبع: KB context ──────────────────────────────────
# این Hint از KB context استخراج می‌شود؛ اگر KB نباشد، generic می‌شود.

HINT3_GENERIC = {
    "mcq": "روش حل: ۱) داده‌ها را جدا کن، ۲) فرمول مناسب را پیدا کن، ۳) جایگذاری کن، ۴) جواب را با گزینه‌ها مقایسه کن.",
    "input": "روش: ۱) فرمول را بنویس، ۲) مقادیر را در آن قرار بده، ۳) حساب کن، ۴) ساده‌سازی کن.",
    "tf": "روش: یک مثال بساز، گفته را روی آن امتحان کن، اگر نقض شد → غلط، وگرنه → درست (با اثبات).",
    "order": "روش: وابستگی گام‌ها را پیدا کن — کدام گام نتیجه‌ی کدام است. از مستقل‌ترین شروع کن.",
    "steps": "روش: هر گام باید نتیجه‌ی گام قبلی را استفاده کند. پیش‌بینی: «اگر این کار را بکنم، بعد چی می‌شود؟»",
    "descriptive": "روش: ۱) تعریف/فرمول را بنویس، ۲) داده‌ها را بگذار، ۳) مرحله‌به‌مرحله استدلال کن، ۴) نتیجه را مشخص کن.",
    "default": "روش کلی: داده‌ها → فرمول → محاسبه → جواب. هر مرحله را جدا انجام بده.",
}


# ─── Hint ۴ (قدم بعدی) — منبع: KB context یا AI ──────────────────────────────
HINT4_GENERIC = {
    "mcq": "حالا گزینه‌ها را با جوابت امتحان کن — کدام تطابق دارد؟",
    "input": "حالا محاسبه را تمام کن و عدد نهایی را بنویس.",
    "tf": "حالا یک مثال عددی برای تأیید/رد بساز.",
    "order": "حالا گام دوم را بعد از گام اول انتخاب کن.",
    "steps": "حالا گام بعدی منطقی را انتخاب کن.",
    "descriptive": "حالا نتیجه را در یک جمله بنویس.",
    "default": "حالا گام بعدی را انجام بده.",
}


def _ai_text_ok(text: str) -> str | None:
    """متن AI قابل نمایش یا None: فارسی تمیز + بدون برابری قطعاً غلط."""
    if not text or not str(text).strip():
        return None
    try:
        from backend.persian_guard import (
            extract_final_persian_answer, looks_english, looks_foreign_start)
        out = (extract_final_persian_answer(text) or "").strip()
        if not out or looks_english(out) or looks_foreign_start(out):
            return None
    except Exception:
        out = str(text).strip()
    try:
        from backend.ai_tutor import _steps_have_false_equality
        if _steps_have_false_equality([out]):
            return None
    except Exception:
        pass
    return out


def _pick(items: list[str], idx: int) -> str:
    """انتخاب قطعی از لیست بر اساس index (تکراری اگر idx > len)."""
    if not items:
        return ""
    return items[idx % len(items)]


def _classify_question_type(q: dict) -> str:
    """تشخیص نوع سؤال از dict سؤال (exercice یا question bank)."""
    if not isinstance(q, dict):
        return "default"
    qt = (q.get("type") or q.get("question_type") or "").lower()
    if qt in ("mcq", "multiple_choice", "تک‌گزینه"):
        return "mcq"
    if qt in ("tf", "true_false", "صحیح/غلط"):
        return "tf"
    if qt in ("input", "numeric", "short_answer", "کوتاه"):
        return "input"
    if qt in ("order", "ordering", "مرتب‌سازی"):
        return "order"
    if qt in ("steps", "multi_step", "multi-step", "چندمرحله"):
        return "steps"
    if qt in ("descriptive", "توصیفی"):
        return "descriptive"
    return "default"


def hint_1(question: dict, concept: str | None = None, *,
           attempt_number: int = 1) -> dict:
    """Hint 1: اشارهٔ بسیار کوچک. همیشه بدون AI، pure Python."""
    qt = _classify_question_type(question)
    msg = _pick(HINT1_TEMPLATES.get(qt) or HINT1_TEMPLATES["default"],
                attempt_number - 1)
    return {
        "level": 1,
        "kind": "tiny_nudge",
        "message": msg,
        "uses_ai": False,
        "concept": concept,
    }


def hint_2(question: dict, concept: str | None = None,
           attempt_number: int = 1) -> dict:
    """Hint 2: جهت‌دهی با سؤال باز. بدون AI، از templates."""
    qt = _classify_question_type(question)
    template = _pick(HINT2_TEMPLATES.get(qt) or HINT2_TEMPLATES["default"],
                    attempt_number - 1)
    # {concept} هرگز خام به دانش‌آموز نمی‌رسد؛ بدون مفهوم، عبارت عمومی
    msg = template.replace("{concept}", concept or "مفهوم اصلی این سؤال")
    return {
        "level": 2,
        "kind": "direction",
        "message": msg,
        "uses_ai": False,
        "concept": concept,
    }


def hint_3(question: dict, *, concept: str | None = None,
           chapter_num: int | None = None,
           grade: str | None = None,
           kind: str = "official",
           use_ai: bool = False) -> dict:
    """Hint 3: ایده اصلی. ابتدا از KB context، اگر نبود و use_ai، از AI."""
    qt = _classify_question_type(question)
    # تلاش با KB
    if concept and chapter_num and grade:
        try:
            from backend.knowledge_base import get_kb
            kb = get_kb()
            ctx = kb.context_for(
                grade=grade, kind=kind, chapter_num=chapter_num,
                topic=concept, max_chars=400,
            )
            raw = ctx.get("raw_text") or ""
            if raw and len(raw) > 50:
                # استخراج پاراگراف اول به‌عنوان «ایده اصلی»
                paragraph = raw.split("\n\n")[0]
                # اگر خیلی بلند است، برش بزن
                if len(paragraph) > 350:
                    paragraph = paragraph[:350] + "…"
                msg = f"ایدهٔ اصلی این سؤال از فصل «{ctx.get('chapter', {}).get('title', '')}»: {paragraph}"
                return {
                    "level": 3,
                    "kind": "main_idea",
                    "message": msg,
                    "uses_ai": False,
                    "concept": concept,
                    "source": "knowledge_base",
                    "chapter": ctx.get("chapter"),
                }
        except Exception:
            pass

    # fallback به generic template
    msg = HINT3_GENERIC.get(qt, HINT3_GENERIC["default"])
    if concept:
        msg += f" (مفهوم: {concept})"
    return {
        "level": 3,
        "kind": "main_idea",
        "message": msg,
        "uses_ai": False,
        "concept": concept,
        "source": "template",
    }


def hint_4(question: dict, *, concept: str | None = None,
           chapter_num: int | None = None,
           grade: str | None = None,
           kind: str = "official",
           use_ai: bool = False,
           user_id: int = 0) -> dict:
    """Hint 4: قدم بعدی. اگر use_ai و اطلاعات کافی، با AI؛ وگرنه generic."""
    qt = _classify_question_type(question)
    question_text = ""
    if isinstance(question, dict):
        question_text = (question.get("q") or question.get("question") or
                       question.get("text") or "")

    if use_ai and question_text and len(question_text) > 10:
        try:
            from backend.chat_ai import _ai_chat
            from backend.persian_guard import enforce as enforce_persian, looks_english
            # ساخت system prompt مخصوص Hint 4 (راند ۳۳: گارد فارسی)
            system = enforce_persian(
                "تو معلم ریاضی هستی که یک قدم بعدی به دانش‌آموز می‌دهی — نه جواب کامل. "
                "یک گامِ کوچک و مشخص که دانش‌آموز باید بعد از این انجام دهد؛ جواب نهایی را هرگز نگو. "
                "مختصر (۱-۲ جمله) و فقط به فارسی پاسخ بده. هیچ توضیح اضافه نده."
            )
            user_msg = f"سؤال: {question_text}\n"
            if concept:
                user_msg += f"مفهوم مرتبط: {concept}\n"
            user_msg += "یک قدم بعدی به دانش‌آموز بده (Hint 4)."
            text, err, _ = _ai_chat(
                [{"role": "system", "content": system},
                 {"role": "user", "content": user_msg}],
                reasoning_effort="low", feature="hint", cache_ttl=1800,
                max_tokens=700,  # راند ۴۰: هینتِ یک‌قدمی کوچک است
            )
            clean = _ai_text_ok(text) if not err else None
            if clean:
                return {
                    "level": 4,
                    "kind": "next_step",
                    "message": clean,
                    "uses_ai": True,
                    "concept": concept,
                    "source": "ai",
                }
        except Exception:
            pass

    # fallback به generic
    msg = HINT4_GENERIC.get(qt, HINT4_GENERIC["default"])
    return {
        "level": 4,
        "kind": "next_step",
        "message": msg,
        "uses_ai": False,
        "concept": concept,
        "source": "template",
    }


def full_solution(question: dict, *, concept: str | None = None,
                   chapter_num: int | None = None,
                   grade: str | None = None,
                   kind: str = "official",
                   user_id: int = 0,
                   is_sampad: bool = False) -> dict:
    """حل کامل — فقط وقتی دانش‌آموز Hint ۴ را هم دید و نتوانست.

    اینجا AI با full KB context یک حل کامل آموزشی می‌دهد.
    """
    qt = _classify_question_type(question)
    question_text = ""
    options_text = ""
    if isinstance(question, dict):
        question_text = (question.get("q") or question.get("question") or
                       question.get("text") or "")
        opts = question.get("options") or []
        if opts:
            options_text = "گزینه‌ها: " + " | ".join(str(o) for o in opts)

    # ساخت KB block
    kb_block = ""
    if concept and chapter_num and grade:
        try:
            from backend.knowledge_base import get_kb
            kb = get_kb()
            ctx = kb.context_for(
                grade=grade, kind=kind, chapter_num=chapter_num,
                topic=concept, max_chars=600,
            )
            raw = ctx.get("raw_text") or ""
            if raw:
                kb_block = f"\nدانش مرتبط: {raw[:500]}"
        except Exception:
            pass

    if not question_text:
        return {
            "level": 5,
            "kind": "solution",
            "message": "متأسفم، متن سؤال دریافت نشد. لطفاً سؤال را دوباره بخوان.",
            "uses_ai": False,
            "source": "fallback",
        }

    try:
        from backend.chat_ai import _ai_chat
        from backend.persian_guard import enforce as enforce_persian, looks_english
        # راند ۴۰: کش پاسخ — سؤال تکراری دوباره توکن نمی‌سوزاند (کلید شامل پایه)
        from backend.ai_cache import cache_key as _ck, get as _cget, put as _cput
        ck = _ck("hint5", grade, f"{question_text}|{options_text}")
        cached = _cget(ck)
        if cached:
            return dict(cached, source="ai_cache")
        system = enforce_persian(
            "تو معلم ریاضی هستی. دانش‌آموز Hintها را دید و نتوانست حل کند؛ حالا یک "
            "حل کامل و آموزشی به او بده. مرحله‌به‌مرحله، با توضیح هر گام، و در پایان "
            "جواب نهایی را مشخص کن. فقط به فارسی پاسخ بده."
        )
        user_msg = f"سؤال: {question_text}\n"
        if options_text:
            user_msg += options_text + "\n"
        if concept:
            user_msg += f"مفهوم: {concept}\n"
        if kb_block:
            user_msg += kb_block
        user_msg += "\nحل کامل آموزشی بنویس."
        text, err, model = _ai_chat(
            [{"role": "system", "content": system},
             {"role": "user", "content": user_msg}],
            reasoning_effort="high", feature="solver",
            max_tokens=900,  # راند ۴۰: حل آموزشی متمرکز — نه مقاله
        )
        clean = _ai_text_ok(text) if not err else None
        if clean:
            out = {
                "level": 5,
                "kind": "solution",
                "message": clean,
                "uses_ai": True,
                "concept": concept,
                "source": "ai",
                "model": model,
            }
            try: _cput(ck, out)
            except Exception: pass
            return out
    except Exception:
        pass

    # fallback قطعی (بدون کلید AI): نقشهٔ روش + مفهوم، نه فقط ارجاع خالی
    method = HINT3_GENERIC.get(qt, HINT3_GENERIC["default"])
    concept_line = f"مفهوم کلیدی این سؤال: {concept}\n" if concept else ""
    return {
        "level": 5,
        "kind": "solution",
        "message": (
            "معلم هوشمند الان در دسترس نیست، ولی با این نقشه خودت می‌توانی حلش کنی:\n"
            + concept_line + method
            + "\nهر گام را روی کاغذ بنویس و در پایان جوابت را با صورت سؤال چک کن. "
              "درسنامهٔ همین فصل در مسیر یادگیری هم مثال مشابه دارد."
        ),
        "uses_ai": False,
        "source": "fallback",
    }


def socratic_level(attempt_count: int) -> int:
    """سطح نردبان سقراطی بر اساس تلاش‌های دانش‌آموز: ۰→۱، ۱→۲، ۲→۴، ۳+→۵.

    حل کامل (۵) فقط بعد از دست‌کم ۳ تلاش خود دانش‌آموز باز می‌شود.
    """
    try:
        n = int(attempt_count)
    except (TypeError, ValueError):
        n = 0
    return (1, 2, 4, 5)[max(0, min(n, 3))]


def get_hint(level: int, question: dict, *, concept: str | None = None,
              chapter_num: int | None = None, grade: str | None = None,
              kind: str = "official", attempt_number: int = 1,
              use_ai: bool = False, user_id: int = 0,
              is_sampad: bool = False,
              attempts: int | None = None) -> dict:
    """تابع اصلی — Hint در سطح level مشخص (1-5).

    1 → Hint 1 (tiny nudge)
    2 → Hint 2 (direction)
    3 → Hint 3 (main idea)
    4 → Hint 4 (next step)
    5 → Solution (full)

    attempts (اختیاری، راند ۲): اگر تعداد تلاش‌های دانش‌آموز داده شود و
    کمتر از ۳ باشد، درخواست حل کامل (۵) به «قدم بعدی» (۴) محدود می‌شود و
    ladder_capped=True برمی‌گردد. بدون attempts رفتار قبلی حفظ می‌شود.
    """
    if attempts is not None and level >= 5 and int(attempts or 0) < 3:
        capped = hint_4(question, concept=concept, chapter_num=chapter_num,
                        grade=grade, kind=kind, use_ai=use_ai, user_id=user_id)
        capped["requested_level"] = level
        capped["ladder_capped"] = True
        capped["message"] = (
            capped.get("message", "")
            + "\n(حل کامل بعد از چند تلاش خودت باز می‌شود؛ اول این قدم را امتحان کن 💪)"
        )
        return capped
    if level <= 1:
        return hint_1(question, concept, attempt_number=attempt_number)
    if level == 2:
        return hint_2(question, concept, attempt_number=attempt_number)
    if level == 3:
        return hint_3(question, concept=concept, chapter_num=chapter_num,
                     grade=grade, kind=kind, use_ai=use_ai)
    if level == 4:
        return hint_4(question, concept=concept, chapter_num=chapter_num,
                      grade=grade, kind=kind, use_ai=use_ai, user_id=user_id)
    return full_solution(question, concept=concept, chapter_num=chapter_num,
                         grade=grade, kind=kind, user_id=user_id,
                         is_sampad=is_sampad)


def parse_question_metadata(question: dict) -> dict:
    """استخراج concept/chapter/grade از یک سؤال.

    اگر سؤال «topicId» دارد، می‌توان از DB topicId → chapter mapping ساخت.
    اگر نه، از عنوان یا tags.
    خروجی: {concept, chapter_num, grade, kind, question_type}
    """
    out = {
        "concept": None,
        "chapter_num": None,
        "grade": None,
        "kind": "official",
        "question_type": _classify_question_type(question),
    }
    if not isinstance(question, dict):
        return out

    # استخراج concept از فیلدهای رایج
    concept = (question.get("concept") or question.get("topic") or
              question.get("skill") or "")
    if concept:
        out["concept"] = str(concept)

    # استخراج grade از فیلد grade یا topicId
    grade = question.get("grade")
    if grade:
        out["grade"] = str(grade)

    # استخراج chapter از topicId (اگر در DB مپ شده)
    topic_id = question.get("topicId") or question.get("topic_id")
    if topic_id and not out["chapter_num"]:
        # نگاشت topicId → chapter از manifest
        try:
            from backend.knowledge_base import get_kb
            from backend.knowledge_base.chapter_manifest import all_chapters_iter
            for g, k, ch in all_chapters_iter():
                if ch.get("topic_id") == int(topic_id):
                    out["chapter_num"] = ch["num"]
                    out["grade"] = g
                    out["kind"] = k
                    if not out["concept"]:
                        out["concept"] = ch.get("title")
                    break
        except Exception:
            pass

    return out
