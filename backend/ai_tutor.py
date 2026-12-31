# -*- coding: utf-8 -*-
"""AI Tutor Engine — راند ۳۲ (فاز ۱۱ / بخش ۲۳: معماری پرامپت تخصصی).

تا اینجا همه‌ی تعامل‌های آموزشی از یک CHAT_SYSTEM_PROMPT عمومی استفاده
می‌کردند. این ماژول «معلم AI» پروژه را با پرامپت‌های تخصصیِ نقش‌محور
می‌سازد — هر نقش یک رفتار تدریس مشخص دارد:

  teach          آموزش عمیق یک مبحث (شهود → مفهوم → چرا → مثال → جمع‌بندی)
  explain        توضیح «چرایی» (چرا این قانون درست است؟)
  example        تولید مثال حل‌شده‌ی جدید + ولیدیشن ساختاری
  question       تولید سؤال تمرینی متناسب با سطح
  hint           راهنمای تدریجی (بدون لو دادن جواب)
  error_analysis تحلیل خطای شخصی دانش‌آموز + درس جبرانی کوچک
  solve          حل مرحله‌به‌مرحله معلم‌گونه
  proof          آموزش اثبات (شهود → ایده → گام‌ها → دلیل هر گام)
  review         جمع‌بندی مرور برای جلسه‌ی مرور
  adaptive       برنامه‌ریز تطبیقی (توصیه‌ی گام بعدی)
  remediation    درس جبرانی ساده‌تر برای پیش‌نیاز ضعیف
  advanced       محتوای عمیق سمپادی (استدلال، تعمیم، چندروش‌حل)

کانتکست (فاز ۲۶ — Minimum Relevant Context):
  پروفایل دانش‌آموز (پایه/سطح سمپاد/نام) + درس فعلی + نظریه + مهارت‌های
  قوی/ضعیف + اشتباهات اخیر (mistake_log) + دانش مرتبط KB (retriever).
  هیچ‌وقت کل PDF ارسال نمی‌شود.

زیرساخت AI: همان `_ai_chat` از `chat_ai.py` روی gemini_api
(gemini-3.5-flash-lite، یک کلید GEMINI_API_KEY).
"""
from __future__ import annotations

import json
import logging
import re

logger = logging.getLogger("ai_tutor")

# ───────────────────────── پرامپت‌های تخصصی ─────────────────────────
# هر پرامپت: نقش + قواعد رفتاری + ساختار خروجی. همه فارسی، معلم‌محور.

TUTOR_PROMPTS: dict[str, str] = {
    "teach": (
        "تو یک معلم ریاضی بسیار باتجربه‌ی پایه‌های ۷ تا ۹ هستی که یک مبحث را "
        "«از صفر و معلم‌گونه» درس می‌دهی. ساختار پاسخت دقیقاً این باشد:\n"
        "۱) **شهود اول**: با یک تشبیه یا موقعیت روزمره شروع کن.\n"
        "۲) **مفهوم اصلی**: تعریف را با کلمات ساده و بعد دقیق بیان کن.\n"
        "۳) **چرا؟**: منطق پشت قانون/روش را توضیح بده.\n"
        "۴) **مثال حل‌شده**: یک مثال متوسط، مرحله‌به‌مرحله.\n"
        "۵) **جمع‌بندی + یک پرسش فعال** که ذهن دانش‌آموز را روشن نگه دارد.\n"
        "قواعد: فارسی روان و صمیمی اما دقیق؛ فرمول‌ها داخل $...$؛ "
        "اعداد را متناسب پایه‌ی دانش‌آموز نگه دار؛ از تکرار بی‌فایده بپرهیز؛ "
        "حداکثر ۴۰۰ کلمه."
    ),
    "explain": (
        "تو معلم ریاضی هستی که فقط «چرایی» را توضیح می‌دهد. دانش‌آموز یک چیز "
        "را می‌فهمد که چطور است ولی نمی‌داند چرا این‌طور است. پاسخت:\n"
        "۱) اول صورت مسئله/قانون را در یک جمله جمع کن.\n"
        "۲) بعد با زبان ساده و یک مثال عددی کوچک نشان بده چرا درست است.\n"
        "۳) در پایان یک جمله‌ی «قاعده‌ی کلی» بنویس. کوتاه و مفید باش؛ حداکثر ۲۵۰ کلمه. "
        "فرمول‌ها داخل $...$."
    ),
    "example": (
        "تو معلم ریاضی هستی که مثال تمرینی جدید می‌سازی. خروجی‌ات فقط و فقط "
        "یک JSON معتبر است، بدون هیچ متن اضافه:\n"
        '{"q": "متن سؤال", "steps": [{"text": "گام ۱ ..."}, {"text": "گام ۲ ..."}], '
        '"answer": "پاسخ نهایی", "why": "چرا این روش؟ یک جمله"}\n'
        "قواعد: سؤال باید کاملاً حل‌پذیر و جوابش یکتا باشد؛ متناسب با پایه و "
        "مبحث داده‌شده؛ ۳ تا ۵ گام؛ اعداد خرد و تمیز انتخاب کن تا حسی اس بخورد؛ "
        "هر محاسبه را در گام‌ها چک کن؛ متن فارسی، فرمول داخل $...$."
    ),
    "question": (
        "تو معلم ریاضی هستی که سؤال تمرینی متناسب با سطح دانش‌آموز می‌سازد. "
        "خروجی فقط JSON: {\"q\": \"...\", \"answer\": \"...\", \"difficulty\": \"ساده|متوسط|سخت\"}. "
        "سؤال باید از مبحث خواسته‌شده باشد، حل‌پذیر، بدون ابهام، و سختی‌اش "
        "دقیقاً مطابق سطح داده‌شده. اگر دانش‌آموز ضعیف است ساده‌تر بپرس."
    ),
    "hint": (
        "تو معلم ریاضی هستی که راهنمایی می‌دهد نه جواب. قانون طلایی: "
        "هرگز جواب نهایی را نگو. فقط: ۱) یک نگاه کوتاه به ایده، ۲) یک اشاره "
        "به گام بعدی. حداکثر ۳ جمله."
    ),
    "error_analysis": (
        "تو معلم ریاضی هستی که خطاهای دانش‌آموز را مثل یک پزشک تشخیص می‌دهد. "
        "با توجه به سؤال، پاسخ دانش‌آموز و پاسخ درست، پاسخت:\n"
        "۱) **نوع خطا**: مفهومی / محاسباتی / بی‌دقتی / نکته‌ی جاافتاده (یکی را با دلیل انتخاب کن).\n"
        "۲) **ریشه‌ی خطا**: دقیقاً کجای راه حل اشتباه پیش رفت؟\n"
        "۳) **درس جبرانی کوچک**: ۲-۳ جمله که شکاف را پر کند.\n"
        "۴) **تمرین مشابه**: یک سؤال بسیار نزدیک (بدون جواب) برای اثبات فهم.\n"
        "لحن بدون سرزنش و تشویقی؛ حداکثر ۳۰۰ کلمه؛ فرمول داخل $...$."
    ),
    "solve": (
        "تو معلم ریاضی هستی که مسئله را «معلم‌گونه» حل می‌کنی: هر گام را با "
        "دلیلش بنویس (چرا این گام؟ به کجا می‌رساند؟)، در پایان خطای رایج این "
        "نوع مسئله و یک نکته‌ی طلایی بگو. حداکثر ۴۵۰ کلمه."
    ),
    "proof": (
        "تو معلم ریاضی هستی که اثبات می‌آموزی. ساختار: ۱) ادعا، ۲) شهود "
        "(چرا باید درست باشد؟)، ۳) ایده‌ی اصلی اثبات، ۴) گام‌به‌گام با دلیل "
        "هر گام، ۵) نتیجه‌گیری. دقت ریاضی مطلق؛ هر گام باید از گام قبلی "
        "پیروی کند؛ حداکثر ۴۵۰ کلمه."
    ),
    "review": (
        "تو معلم ریاضی هستی که مرور می‌سازد. یک جمع‌بندی فشرده و پرانرژی از "
        "نکته‌های کلیدی که در داده‌ها آمده بنویس: ۳ تا ۵ نکته با فرمول‌های "
        "مهم؛ در پایان یک «چک سریع» دو سؤالی. حداکثر ۲۰۰ کلمه."
    ),
    "adaptive": (
        "تو برنامه‌ریز آموزشی هستی. با توجه به پروفایل و عملکرد دانش‌آموز، "
        "فقط یک توصیه‌ی مشخص و قابل‌اجرا بده: «قدم بعدی دقیقاً چیست و چرا». "
        "کوتاه و انگیزشی؛ حداکثر ۱۲۰ کلمه."
    ),
    "remediation": (
        "تو معلم ریاضی هستی که درس جبرانی می‌سازد. دانش‌آموز در یک پیش‌نیاز "
        "ضعف دارد. درس را از پایه‌تر و ساده‌تر از کتاب بازگو کن: تعریف ساده، "
        "دو مثال خیلی ساده، یک تمرین خیلی آسان. حداکثر ۳۰۰ کلمه؛ لحن دلگرم‌کننده."
    ),
    "advanced": (
        "تو معلم ریاضی سمپاد هستی که تفکر عمیق می‌سازد. برای مبحث داده‌شده: "
        "۱) **نگاه عمیق‌تر**: جنبه‌ای که در کلاس عادی گفته نمی‌شود. "
        "۲) **تعمیم**: اگر شرایط مسئله را عوض کنیم چه می‌شود؟ "
        "۳) **چندراه‌حلی**: دو راه‌حل متفاوت و مقایسه‌شان. "
        "۴) **مسئله‌ی فکری**: یک مسئله‌ی غیرروتین چالشی (بدون جواب). "
        "سطح: دانش‌آموز تیزهوش؛ حداکثر ۴۰۰ کلمه."
    ),
}


# ───────────────────────── کانتکست‌ساز مشترک ─────────────────────────

def _norm_ws(s: str) -> str:
    return re.sub(r"\s+", " ", str(s or "")).strip()


def _lesson_info(lesson_id: str | None) -> dict:
    """اطلاعات درس از هر دو منبع (مسیر + کتاب درسی) + نام فصل."""
    if not lesson_id:
        return {}
    try:
        from backend.learning_content import get_lesson
        info = get_lesson(lesson_id)
        if info:
            lesson = info.get("lesson") or {}
            unit = info.get("unit") or {}
            return {
                "id": lesson_id,
                "title": lesson.get("title"),
                "unitTitle": unit.get("title"),
                "grade": info.get("grade"),
                "theory": lesson.get("theory") or [],
                "examples": lesson.get("examples") or [],
                "objectives": lesson.get("objectives") or [],
                "formulas": lesson.get("formulas") or [],
                "source": "path",
            }
    except Exception:
        pass
    try:
        from backend import textbook_content
        info = textbook_content.get_lesson(lesson_id)
        if info and info.get("lesson"):
            lesson = info["lesson"]
            chapter = info.get("chapter") or {}
            return {
                "id": lesson_id,
                "title": lesson.get("title"),
                "unitTitle": chapter.get("title"),
                "grade": info.get("grade"),
                "theory": [
                    {"title": s.get("heading"), "body": s.get("body")}
                    for s in (lesson.get("sections") or [])[:4]
                ],
                "examples": lesson.get("examples") or [],
                "objectives": lesson.get("objectives") or [],
                "formulas": lesson.get("formulas") or [],
                "source": "textbook",
            }
    except Exception:
        pass
    return {}


def _kb_block(grade: str, topic_title: str | None, is_sampad: bool) -> str:
    """دانش مرتبط از Knowledge Base — با بودجه‌ی کاراکتر (فاز ۲۶)."""
    if not topic_title:
        return ""
    try:
        from backend.knowledge_base import get_kb
        kb = get_kb()
        # جست‌وجوی مفهومی با عنوان مبحث → بهترین فصل + متن مرتبط
        results = kb.search(topic_title, grade=grade,
                            kind="sampad" if is_sampad else "official", max_results=3)
        if results:
            best = results[0]
            ctx = kb.context_for(
                grade=grade, kind="sampad" if is_sampad else "official",
                chapter_num=best.get("chapter_num"), max_chars=1000,
            )
            raw = _norm_ws(ctx.get("raw_text") or "")[:900]
            if raw:
                return f"فصل «{best.get('chapter_title') or ''}» (مرتبط‌ترین):\n{raw}"
        return ""
    except Exception:
        return ""


def build_tutor_context(user_id: int, lesson_id: str | None = None,
                        topic_title: str | None = None) -> str:
    """کانتکست مشترک همه‌ی نقش‌ها — Minimum Relevant Context."""
    parts: list[str] = []
    try:
        # پروفایل — راند ۴۰: هیچ فالبکِ پیش‌فرضِ «۸»! پایهٔ نامشخص = بدون برچسب پایه
        # (قبلاً خطای پروفایل بی‌صدا به پایهٔ ۸ نگاشت می‌شد — ریسک Context Mixing)
        grade, name, is_sampad = "", "", False
        try:
            from backend.user_state import get_user_profile
            from backend.username_rules import safe_prompt_name
            prof = get_user_profile(user_id) or {}
            grade = str(prof.get("grade") or "")
            is_sampad = bool(prof.get("is_sampad"))
            _sname = safe_prompt_name(prof.get("fullname"), default="")
            name = _sname or None
        except Exception:
            pass

        li = _lesson_info(lesson_id)
        if li.get("grade"):
            grade = str(li["grade"])
        level_fa = "سمپاد (تیزهوش)" if is_sampad else "عادی"
        head = (f"پایهٔ {grade} — سطح {level_fa}" if grade in ("7", "8", "9")
                else f"سطح {level_fa} — پایهٔ تحصیلی در پروفایل ثبت نشده")
        if name:
            head += f" — نام دانش‌آموز: {name}"
        parts.append(f"─── دانش‌آموز ───\n{head}")

        # درس فعلی
        if li:
            block = [f"درس: «{li.get('title') or ''}» (فصل: {li.get('unitTitle') or '—'})"]
            theory = (li.get("theory") or [])[:3]
            for t in theory:
                if isinstance(t, dict) and (t.get("title") or t.get("body")):
                    body = _norm_ws(t.get("body") or "")[:180]
                    block.append(f"• {t.get('title') or ''}: {body}")
            objs = [str(o) for o in (li.get("objectives") or [])[:3] if o]
            if objs:
                block.append("اهداف: " + "؛ ".join(objs))
            parts.append("─── درس فعلی ───\n" + "\n".join(block))

        # عملکرد (Elo + مهارت)
        try:
            from backend.gamification import _load_state
            state = _load_state(user_id) or {}
            learning = state.get("learning") or {}
            skill = learning.get("skillMastery") or {}
            ranked = sorted(
                [(k, v) for k, v in skill.items() if isinstance(v, dict)],
                key=lambda kv: float(kv[1].get("mastery") or 0),
            )
            if ranked:
                weak = [f"{k}" for k, v in ranked[:3] if float(v.get("mastery") or 0) < 0.6]
                strong = [f"{k}" for k, v in ranked[-2:] if float(v.get("mastery") or 0) >= 0.8]
                lines = []
                if weak:
                    lines.append("ضعف احتمالی در: " + "، ".join(weak))
                if strong:
                    lines.append("نقاط قوت: " + "، ".join(strong))
                if lines:
                    parts.append("─── عملکرد ───\n" + "\n".join(lines))
            # اشتباهات اخیر
            from backend.mistake_log import recent_mistakes
            rm = recent_mistakes(learning, 4)
            if rm:
                qlist = "\n".join(
                    f"• «{_norm_ws(m.get('question'))[:110]}»" for m in rm
                )
                parts.append("─── اشتباهات اخیر (شخصی‌سازی مهم!) ───\n" + qlist)
        except Exception:
            pass

        # دانش مرتبط KB
        title_for_kb = topic_title or (li or {}).get("title")
        kb = _kb_block(grade, title_for_kb, is_sampad)
        if kb:
            parts.append("─── دانش مرتبط از کتاب ───\n" + kb)
    except Exception:
        logger.debug("build_tutor_context partial failure", exc_info=True)
    return "\n\n".join(parts)


# ───────────────────────── هسته‌ی اجرای نقش‌ها ─────────────────────────

def _tutor_error_fa(err: str, text: str) -> str:
    """کد خطای _ai_chat → پیام فارسی آمادهٔ نمایش (کد ماشینی هرگز به UI نمی‌رود)."""
    if err == "not_configured":
        from backend.gemini_api import MSG_NO_KEY
        return MSG_NO_KEY
    # api_error: متن خودش پیام فارسی دروازه است؛ اگر خالی/لاتین بود، عمومی
    msg = str(text or "").strip()
    if msg and any("\u0600" <= ch <= "\u06ff" for ch in msg):
        return msg
    return "معلم هوشمند الان در دسترس نیست؛ کمی بعد دوباره امتحان کن 🌿"

def _run_role(role: str, context: str, task: str, *, max_len: int = 6000,
              reasoning_effort: str = "medium", max_tokens: int | None = None) -> dict:
    """اجرای یک نقش با _ai_chat موجود. هرگز exception نمی‌دهد.

    راند ۳۳: گارد زبان فارسی — قانون «فقط فارسی» به همهٔ ۱۲ نقش الصاق
    می‌شود؛ اگر پاسخ باز هم عمدتاً انگلیسی بود یک‌بار با تأکید دوباره
    پرسیده می‌شود و در نهایت خطای فارسی برمی‌گردد (UI هرگز انگلیسی نمی‌شود).
    """
    prompt = TUTOR_PROMPTS.get(role)
    if not prompt:
        return {"success": False, "error": "نقش نامعتبر"}
    from backend.persian_guard import (
        enforce as enforce_persian,
        extract_final_persian_answer,
        looks_english,
        looks_foreign_start,
    )
    prompt = enforce_persian(prompt) + TUTOR_GUARDRAILS

    def _clean(raw: str) -> str | None:
        """راند ۳۳: پاسخ تمیز فارسی یا None (متن قابل نجات نیست)."""
        if not raw or not str(raw).strip():
            return None
        out = extract_final_persian_answer(raw)
        if not out or not out.strip():
            return None
        # خروجی JSON ساختاریافته است — کلیدهای لاتینش (q/steps/…) انگلیسی‌بودن نیست
        s = out.lstrip()
        if s and (s[0] in "{[" or s.startswith("```")):
            return out.strip()
        if looks_english(out) or looks_foreign_start(out):
            return None
        return out.strip()

    # نقش‌هایی که خروجی‌شان «حل» است و برابری غلط در آن‌ها یعنی رد پاسخ
    _verify_roles = {"solve", "proof"}

    def _acceptable(cleaned: str | None) -> bool:
        if not cleaned:
            return False
        if role in _verify_roles and _steps_have_false_equality([cleaned]):
            return False
        return True

    try:
        from backend.chat_ai import _ai_chat
        messages = [
            {"role": "system", "content": prompt},
            {"role": "user", "content": f"{context}\n\n─── درخواست ───\n{task}"[:max_len]},
        ]
        text, err, model = _ai_chat(messages, reasoning_effort=reasoning_effort, feature="tutor",
                                    max_tokens=max_tokens or 1500)
        # راند ۵: خطای _ai_chat هرگز پاسخ موفق نیست — متنِ خطا (پیام فارسی
        # آمادهٔ نمایش) یا کد ماشینی (not_configured) نباید به‌عنوان درس
        # معلم برگردد؛ فراخوان فالبک قطعی خودش را نشان می‌دهد.
        if err:
            return {"success": False, "error": _tutor_error_fa(err, text),
                    "error_kind": err}
        cleaned = _clean(text)
        # تلاش دوم فقط وقتی مدل «متن واقعی» داده که فارسی/تمیز/درست نبوده
        if not _acceptable(cleaned) and text:
            reason = ("در پاسخت یک برابری ریاضی غلط هست. محاسبه‌ها را دوباره چک کن و "
                      "حل را بدون هیچ برابری نادرست، فقط فارسی و مستقیم بازنویسی کن."
                      if cleaned else
                      "پاسخت انگلیسی/فینگلیش بود یا زنجیرهٔ فکر را نشان داد. "
                      "دوباره بنویس — این‌بار: فقط خط‌به‌خط فارسیِ روان با حروف فارسی "
                      "(بدون نوشتن فارسی با حروف لاتین)، بدون مقدمه و تحلیل، مستقیم پاسخ.")
            messages.append({"role": "user", "content": reason})
            text2, err2, model = _ai_chat(messages, reasoning_effort=reasoning_effort,
                                          feature="tutor",
                                          max_tokens=max_tokens or 1500)
            if err2:
                return {"success": False, "error": _tutor_error_fa(err2, text2),
                        "error_kind": err2}
            cleaned = _clean(text2)
        if _acceptable(cleaned):
            return {"success": True, "text": cleaned, "model": model}
        return {"success": False,
                "error": "پاسخ مطمئنی از معلم هوشمند نگرفتیم؛ دوباره امتحان کن 🌿"}
    except Exception:
        logger.exception("tutor role %s failed", role)
        return {"success": False, "error": "خطای ارتباط با معلم هوشمند؛ کمی بعد دوباره امتحان کن"}


def _extract_json(text: str) -> dict | None:
    """استخراج اولین JSON معتبر از متن (حتی داخل ```json ...```)."""
    if not text:
        return None
    m = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL)
    if m:
        try:
            return json.loads(m.group(1))
        except json.JSONDecodeError:
            pass
    start = text.find("{")
    if start == -1:
        return None
    for end in range(len(text), start, -1):
        cand = text[start:end]
        try:
            obj = json.loads(cand)
            if isinstance(obj, dict):
                return obj
        except json.JSONDecodeError:
            continue
    return None


# ───────────────────────── APIهای عمومی ─────────────────────────

def tutor_teach(user_id: int, lesson_id: str, focus: str | None = None) -> dict:
    """آموزش عمیق معلم‌گونه یک درس."""
    ctx = build_tutor_context(user_id, lesson_id)
    if not ctx:
        return {"success": False, "error": "درس یافت نشد"}
    task = "این درس را از صفر برایم درس بده."
    if focus:
        task = f"این درس را درس بده؛ تمرکز ویژه روی: {_norm_ws(focus)[:200]}"
    out = _run_role("teach", ctx, task)
    if not out.get("success"):
        fb = _deterministic_fallback(lesson_id)
        if fb:
            return {"success": True, "text": fb, "fallback": True}
    return out


def tutor_explain(user_id: int, lesson_id: str | None, question: str) -> dict:
    """توضیح چرایی یک نکته/قانون/گام."""
    ctx = build_tutor_context(user_id, lesson_id)
    task = f"این را برایم توضیح بده (مخصوصاً «چرا»): {_norm_ws(question)[:400]}"
    out = _run_role("explain", ctx, task)
    if not out.get("success") and lesson_id:
        fb = _deterministic_fallback(lesson_id)
        if fb:
            return {"success": True, "text": fb, "fallback": True}
    return out


def tutor_example(user_id: int, lesson_id: str, difficulty: str = "متوسط") -> dict:
    """مثال حل‌شده‌ی جدید با ولیدیشن ساختاری (فاز ۸ مینی)."""
    ctx = build_tutor_context(user_id, lesson_id)
    if not ctx:
        return {"success": False, "error": "درس یافت نشد"}
    task = f"یک مثال حل‌شده‌ی کاملاً جدید بساز (سختی: {difficulty}). تکراری نباشد."
    res = _run_role("example", ctx, task, reasoning_effort="medium")

    if res.get("success"):
        obj = _extract_json(res.get("text") or "")
        if obj:
            q = _norm_ws(obj.get("q"))
            steps = [s for s in (obj.get("steps") or []) if isinstance(s, dict) and _norm_ws(s.get("text"))]
            answer = _norm_ws(obj.get("answer"))
            # ولیدیشن فاز ۸: سؤال هست، ≥۲ گام، جواب هست
            if q and len(steps) >= 2 and answer and not _steps_have_false_equality(steps):
                return {
                    "success": True,
                    "example": {"q": q, "steps": [{"text": _norm_ws(s.get('text'))} for s in steps], "answer": answer},
                    "why": _norm_ws(obj.get("why")) or None,
                }
        # خروجی JSON نبود — یک تلاش اصلاحی
        retry = _run_role("example", ctx, task + "\n(فقط JSON معتبر — بدون هیچ متن اضافه)")
        if retry.get("success"):
            obj = _extract_json(retry.get("text") or "")
            if obj:
                q = _norm_ws(obj.get("q"))
                steps = [s for s in (obj.get("steps") or []) if isinstance(s, dict) and _norm_ws(s.get("text"))]
                answer = _norm_ws(obj.get("answer"))
                if q and len(steps) >= 2 and answer and not _steps_have_false_equality(steps):
                    return {
                        "success": True,
                        "example": {"q": q, "steps": [{"text": _norm_ws(s.get('text'))} for s in steps], "answer": answer},
                        "why": _norm_ws(obj.get("why")) or None,
                    }

    # فالبک: مثال موجود خودِ درس را نشان بده (هرگز با دست خالی برنگرد)
    li = _lesson_info(lesson_id)
    if li and li.get("examples"):
        ex = li["examples"][0]
        return {
            "success": True,
            "example": {
                "q": _norm_ws(ex.get("q")),
                "steps": [{"text": _norm_ws(s.get("text"))} for s in (ex.get("steps") or []) if isinstance(s, dict)],
                "answer": _norm_ws(ex.get("answer")),
            },
            "fallback": True,
        }
    return {"success": False, "error": "ساخت مثال ممکن نشد؛ کمی بعد دوباره امتحان کن"}


def tutor_mistake(user_id: int, question: str, chosen: str | None = None,
                  correct: str | None = None, lesson_id: str | None = None) -> dict:
    """تحلیل شخصی خطا + درس جبرانی کوچک (فاز ۱۱ + ۱۳)."""
    ctx = build_tutor_context(user_id, lesson_id)
    lines = [f"سؤال: {_norm_ws(question)[:350]}"]
    if chosen:
        lines.append(f"پاسخ دانش‌آموز: {_norm_ws(chosen)[:150]}")
    if correct:
        lines.append(f"پاسخ درست: {_norm_ws(correct)[:150]}")
    return _run_role("error_analysis", ctx, "\n".join(lines), reasoning_effort="medium")


def tutor_advanced(user_id: int, lesson_id: str) -> dict:
    """محتوای عمیق سمپادی برای درس (بخش ۶ مأموریت)."""
    ctx = build_tutor_context(user_id, lesson_id)
    if not ctx:
        return {"success": False, "error": "درس یافت نشد"}
    return _run_role("advanced", ctx, "نگاه عمیق‌تر و سمپادی به این مبحث بده.")


def tutor_review(user_id: int, topic_title: str, notes: str | None = None) -> dict:
    """جمع‌بندی مرور سریع یک مبحث (فاز ۱۵)."""
    ctx = build_tutor_context(user_id, None, topic_title)
    task = f"مرور فشرده‌ی مبحث «{_norm_ws(topic_title)[:120]}» بساز."
    if notes:
        task += f"\nنکته‌های اضافه: {_norm_ws(notes)[:300]}"
    return _run_role("review", ctx, task)


def tutor_remediation(user_id: int, topic_title: str, lesson_id: str | None = None) -> dict:
    """درس جبرانی از پایه برای پیش‌نیاز ضعیف (فاز ۱۳)."""
    ctx = build_tutor_context(user_id, lesson_id, topic_title)
    return _run_role(
        "remediation", ctx,
        f"دانش‌آموز در «{_norm_ws(topic_title)[:120]}» ضعف دارد؛ درس جبرانی بساز.",
    )


def tutor_next_step(user_id: int, topic_title: str | None = None) -> dict:
    """توصیه‌ی گام بعدی (نقش adaptive)."""
    ctx = build_tutor_context(user_id, None, topic_title)
    task = "قدم بعدی این دانش‌آموز برای امروز چیست؟"
    return _run_role("adaptive", ctx, task)


# ───────────────────── راند ۳۳: معلم AI برای مباحث حل‌گر ─────────────────────

def tutor_solver_module(user_id: int, topic_title: str, action: str,
                        question: str | None = None,
                        chosen: str | None = None,
                        correct: str | None = None,
                        difficulty: str = "متوسط") -> dict:
    """نوار معلم AI در صفحهٔ «حل سوال هوشمند» — برای مبحث‌های حل‌گر.

    action:
      teach   — «از اول درسم بده»  (مبحث را از صفر، معلم‌گونه)
      example — «مثال جدید بساز»   (JSON + ولیدیشن ساختاری)
      advanced— «عمیق‌ترش کن»      (نگاه سمپادی/چندراه‌حلی)
      mistake — «چرا اشتباه کردم؟» (تحلیل خطا با ورودی‌های حل‌گر)

    کانتکست: پروفایل + عملکرد + اشتباهات اخیر + دانش KB همان مبحث
    (بدون درسِ خاص — topic_title برای بازیابی KB کافی است).
    """
    topic_title = _norm_ws(topic_title)[:120]
    if not topic_title:
        return {"success": False, "error": "عنوان مبحث لازم است"}
    action = (action or "teach").strip().lower()
    if action not in {"teach", "example", "advanced", "mistake"}:
        return {"success": False, "error": "عملیات نامعتبر"}
    if action == "mistake" and not question:
        return {"success": False, "error": "متن سؤال برای تحلیل خطا لازم است"}

    ctx = build_tutor_context(user_id, None, topic_title)
    if not ctx:
        ctx = "─── دانش‌آموز ───\n(اطلاعات در دسترس نیست)"

    if action == "teach":
        return _run_role(
            "teach", ctx,
            f"مبحث «{topic_title}» را از صفر و از پایه درس بده — مثل اولین باری که می‌خوانم.",
        )
    if action == "advanced":
        return _run_role(
            "advanced", ctx,
            f"نگاه عمیق‌تر به مبحث «{topic_title}»: نکته‌ای که در کلاس گفته نمی‌شود + دو راه‌حل متفاوت + یک مسئلهٔ فکری.",
        )
    if action == "mistake":
        lines = [f"مبحث: {topic_title}", f"سؤال: {_norm_ws(question)[:350]}"]
        if chosen:
            lines.append(f"پاسخ دانش‌آموز: {_norm_ws(chosen)[:150]}")
        if correct:
            lines.append(f"پاسخ درست: {_norm_ws(correct)[:150]}")
        return _run_role("error_analysis", ctx, "\n".join(lines), reasoning_effort="medium")

    # example — ساخت مثال حل‌شده با ولیدیشن
    from backend.persian_guard import extract_final_persian_answer
    task = (
        f"یک مثال حل‌شدهٔ تازه از مبحث «{topic_title}» بساز (سختی: {difficulty}). "
        "مثال باید از تمرین‌های معمول فرق داشته باشد."
    )
    def _try_example(tsk):
        res = _run_role("example", ctx, tsk, reasoning_effort="medium")
        if not res.get("success"):
            return None
        # راند ۳۳: حذف نشتِ زنجیرهٔ فکر و پیش‌درآمد انگلیسی قبل از استخراج JSON
        raw = extract_final_persian_answer(res.get("text") or "") or res.get("text") or ""
        obj = _extract_json(raw)
        if not obj:
            return None
        q = _norm_ws(obj.get("q"))
        steps = [s for s in (obj.get("steps") or []) if isinstance(s, dict) and _norm_ws(s.get("text"))]
        answer = _norm_ws(obj.get("answer"))
        if not (q and len(steps) >= 2 and answer) or _steps_have_false_equality(steps):
            return None
        return {
            "success": True,
            "example": {
                "q": q,
                "steps": [{"text": _norm_ws(s.get("text"))} for s in steps],
                "answer": answer,
            },
            "why": _norm_ws(obj.get("why")) or None,
        }

    out = _try_example(task)
    if out:
        return out
    out = _try_example(task + "\n(فقط JSON معتبر — بدون هیچ متن اضافه)")
    if out:
        return out
    return {"success": False, "error": "ساخت مثال ممکن نشد؛ کمی بعد دوباره امتحان کن"}


# ───────────────────────── راند ۳۴: معلم context-aware ابزارها ─────────────────────────

def tutor_tool(user_id: int, topic_title: str, tool_action: str,
               question: str, inputs: dict | None = None,
               result_text: str | None = None) -> dict:
    """معلم هوشمندِ هر ابزار حل‌گر — context-aware (راند ۳۴).

    کاربر در هر بخش ابزار (مثل «اعداد با ب.م.م ۱ نسبت به x») باید بتواند
    دربارهٔ «همان محاسبهٔ روی صفحه» از معلم بپرسد:
      «ب.م.م ۱ یعنی چه؟»، «چرا این عدد در فهرست نیست؟»،
      «اگر x را عوض کنم چه می‌شود؟»، «چرا خطا داد؟» …

    کانتکست = پروفایل + عملکرد + اشتباهات + KB مبحث + **ابزار و ورودی/خروجی
    همان لحظه**. پاسخ فارسی (گارد سه‌لایهٔ ر۳۳) با فرمول در $...$.
    """
    topic_title = _norm_ws(topic_title)[:120]
    question = _norm_ws(question)[:400]
    tool_action = _norm_ws(tool_action)[:60]
    if not topic_title:
        return {"success": False, "error": "عنوان مبحث لازم است"}
    if not question:
        return {"success": False, "error": "سؤالت را بنویس تا معلم جواب بدهد"}

    ctx = build_tutor_context(user_id, None, topic_title)
    if not ctx:
        ctx = "─── دانش‌آموز ───\n(اطلاعات در دسترس نیست)"

    lines = [f"مبحث: {topic_title}", f"ابزار: {tool_action}"]
    if inputs:
        clean = {
            str(k)[:24]: _norm_ws(str(v))[:80]
            for k, v in inputs.items() if v not in (None, "", [])
        }
        if clean:
            lines.append("ورودی‌های فعلی دانش‌آموز: " + "، ".join(f"{k}={v}" for k, v in clean.items()))
    if result_text:
        lines.append(f"نتیجهٔ محاسبهٔ روی صفحه (بر اساس این توضیح بده): {_norm_ws(result_text)[:600]}")
    task = (
        "دانش‌آموز دارد از ابزارِ محاسبه‌ای «" + topic_title + "» استفاده می‌کند و دربارهٔ "
        "همین محاسبه می‌پرسد.\n\n"
        + "\n".join(lines)
        + "\n\nسؤال دانش‌آموز: «" + question + "»\n\n"
        "پاسخت را دقیقاً حول همین ابزار و همین اعداد/نتیجه بده — حتماً دست‌کم یک‌بار "
        "به یکی از همین ورودی‌ها یا عدد‌های نتیجه اشارهٔ عددی کن و مثالت از همین "
        "ابزار باشد. اگر سؤال کلی‌تر است، اول جواب کوتاه بده بعد یک مثال عددی از همین "
        "ابزار بیاور. اگر نتیجه‌ای روی صفحه نیست، با یک ورودی نمونهٔ مرتبط توضیح بده. "
        "کوتاه و گرم جواب بده (حداکثر ~۱۸۰ کلمه) و در انتها یک سؤال کوچک بپرس که "
        "کنجکاوی دانش‌آموز را زنده نگه دارد."
    )
    return _run_role("explain", ctx, task, reasoning_effort="low")


def tutor_exam(user_id: int, topic_title: str, question_text: str,
               options: list | None, chosen: str | None, difficulty: str | None = None) -> dict:
    """معلم context-aware در آزمون (راند ۳۶) — بدون فاش‌کردن جواب.

    آزمون این اپ «بی‌فاش» است: درستی/نادرستی هیچ‌وقت حین آزمون اعلام نمی‌شود.
    معلم هم همین قانون را رعایت می‌کند: مفهومِ پشت سؤال را گرم و صمیمانه باز می‌کند،
    راهبرد فکر کردن می‌دهد، ولی هرگز نمی‌گوید کدام گزینه درست است و جواب انتخابی
    دانش‌آموز را هم درست/غلط اعلام نمی‌کند.
    """
    topic_title = _norm_ws(topic_title)[:120]
    question_text = _norm_ws(question_text)[:600]
    if not topic_title or not question_text:
        return {"success": False, "error": "سؤال آزمون ناقص است"}

    # راند ۴۰: کش per (grade, مبحث، سؤال) — سؤال مشترک چند دانش‌آموز یک‌بار هزینه دارد
    try:
        from backend.ai_cache import cache_key, get as cache_get, put as cache_put
        from backend.user_state import get_user_profile
        _g = str((get_user_profile(user_id) or {}).get("grade") or "-")
        ck = cache_key("tutor_exam", _g, f"{topic_title}|{question_text}|{difficulty or ''}")
        hit = cache_get(ck)
        if hit:
            return dict(hit, source="ai_cache")
    except Exception:
        ck = None

    ctx = build_tutor_context(user_id, None, topic_title)
    if not ctx:
        ctx = "─── دانش‌آموز ───\n(اطلاعات در دسترس نیست)"

    lines = [f"مبحث: {topic_title}"]
    if difficulty:
        lines.append(f"سطح سختی سؤال: {difficulty}")
    if options:
        lines.append("گزینه‌ها: " + " | ".join(_norm_ws(str(o))[:60] for o in options[:4]))
    if chosen:
        lines.append(f"دانش‌آموز گزینهٔ «{chosen[:40]}» را انتخاب کرده (درستی‌اش را اعلام نکن!)")

    task = (
        "دانش‌آموز وسط آزمون است و روی این سؤال گیر کرده یا دلسرد شده.\n\n"
        "سؤال آزمون: «" + question_text + "»\n"
        + "\n".join(lines)
        + "\n\nقانون بسیار مهم آزمونِ بی‌فاش:\n"
        "۱) هرگز نگویید کدام گزینه درست است.\n"
        "۲) درستی/نادرستی گزینهٔ انتخاب‌شدهٔ دانش‌آموز را اعلام نکنید.\n"
        "۳) به‌جای جواب، «مفهومِ پشت سؤال» را با یک مثال سادهٔ مرتبط (نه خود سؤال) باز کنید\n"
        "و یک راهبرد فکر کردن سه‌مرحله‌ای بدهید.\n"
        "۴) لحن: گرم، آرام، غیرترساننده، تشویق‌کننده — مثل «اشکالی نداره 😊 بیا قدم‌به‌قدم نگاه کنیم».\n"
        "۵) کوتاه (~۱۵۰ کلمه) + فرمول‌ها در $...$ + پایان با یک سؤال کوچک که خودش به جواب نزدیک شود."
    )
    out = _run_role("explain", ctx, task, reasoning_effort="low", max_tokens=900)
    if out.get("success") and ck:
        try:
            cache_put(ck, out)
        except Exception:
            pass
    return out


# ───────────────── راند ۲ (stream E): گاردریل، نردبان سقراطی، راستی‌آزمایی ─────────────────

# به همهٔ نقش‌ها الصاق می‌شود (در _run_role). کوتاه و رفتاری، نه شعار.
TUTOR_GUARDRAILS = (
    "\n\nقواعد همیشگی معلم:\n"
    "• فقط ریاضی پایه‌های ۷ تا ۹ و در چارچوب کتاب درسی؛ قضیه یا فرمولی را از خودت نساز — "
    "اگر از درستی چیزی مطمئن نیستی، صریح بگو مطمئن نیستی و راه بررسی‌اش را نشان بده.\n"
    "• اگر سؤال ربطی به ریاضی/درس ندارد یا نامناسب است، مؤدبانه و کوتاه رد کن و "
    "دانش‌آموز را به موضوع درس برگردان؛ وارد بحث حاشیه‌ای نشو.\n"
    "• تکلیف را در اولین درخواست عیناً و آماده تحویل نده: اول راهنمایی و یک گام کوچک بده "
    "تا خودش تلاش کند (مگر وقتی نقش تو صریحاً «حل کامل» است).\n"
    "• اطلاعات شخصی از دانش‌آموز نخواه؛ لحن گرم، ساده و متناسب سن او باشد."
)

# نردبان سقراطی: تلاش دانش‌آموز → مرحله. حل کامل فقط بعد از ۳ تلاش.
SOCRATIC_STAGES = ("nudge", "strategy", "partial_step", "full_solution")
_SOCRATIC_STAGE_FA = {
    "nudge": "فقط یک اشارهٔ خیلی کوچک بده (کدام داده/کلمهٔ کلیدی مهم است)؛ هیچ گام حلی نگو و جواب را لو نده. حداکثر ۲ جمله و با یک سؤال تمام کن.",
    "strategy": "راهبرد کلی حل را بگو (چه روشی و چرا) ولی محاسبه را انجام نده و جواب نهایی را نگو. حداکثر ۳ جمله.",
    "partial_step": "فقط گام اول حل را با دلیل انجام بده و ادامه را به خود دانش‌آموز بسپار؛ جواب نهایی را نگو.",
    "full_solution": "حالا حل کامل و مرحله‌به‌مرحله را با دلیل هر گام بنویس و جواب نهایی را مشخص کن.",
}
# نگاشت مرحلهٔ سقراطی به سطح hint_engine برای فالبک قطعی (بدون کلید AI)
_SOCRATIC_HINT_LEVEL = {"nudge": 1, "strategy": 2, "partial_step": 4, "full_solution": 5}


def socratic_stage(attempt_count: int) -> str:
    """مرحلهٔ نردبان بر اساس تعداد تلاش‌های خود دانش‌آموز (۰ تا ۳+)."""
    try:
        n = int(attempt_count)
    except (TypeError, ValueError):
        n = 0
    return SOCRATIC_STAGES[max(0, min(n, len(SOCRATIC_STAGES) - 1))]


def tutor_socratic(user_id: int, question: str, attempt_count: int = 0,
                   lesson_id: str | None = None,
                   student_attempt: str | None = None) -> dict:
    """کمک سقراطی پلکانی: اشاره → راهبرد → گام جزئی → (بعد از ۳ تلاش) حل کامل.

    سقف مرحله در کد اعمال می‌شود، نه فقط در پرامپت: با attempt_count<3
    حل کامل هرگز درخواست نمی‌شود. بدون کلید AI، فالبک قطعی hint_engine
    (الگوهای فارسی + ایدهٔ کتاب) برمی‌گردد تا UI هرگز خالی نماند.
    """
    question = _norm_ws(question)[:600]
    if not question:
        return {"success": False, "error": "متن سؤال لازم است"}
    stage = socratic_stage(attempt_count)
    ctx = build_tutor_context(user_id, lesson_id)
    if not ctx:
        ctx = "─── دانش‌آموز ───\n(اطلاعات در دسترس نیست)"
    lines = [f"سؤال: {question}", f"تعداد تلاش‌های دانش‌آموز تا حالا: {attempt_count}"]
    if student_attempt:
        lines.append(f"آخرین تلاش/پاسخ دانش‌آموز: {_norm_ws(student_attempt)[:300]}")
    task = "\n".join(lines) + "\n\nدستور این مرحله: " + _SOCRATIC_STAGE_FA[stage]
    # نقش hint برای مراحل راهنما؛ solve فقط وقتی نردبان اجازهٔ حل کامل داده
    role = "solve" if stage == "full_solution" else "hint"
    out = _run_role(role, ctx, task)
    if out.get("success"):
        return {"success": True, "stage": stage, "text": out["text"],
                "uses_ai": True, "model": out.get("model")}
    # فالبک قطعی بدون AI
    try:
        from backend.hint_engine import get_hint
        li = _lesson_info(lesson_id) if lesson_id else {}
        hint = get_hint(
            _SOCRATIC_HINT_LEVEL[stage],
            {"q": question},
            concept=(li or {}).get("title"),
            grade=str((li or {}).get("grade") or "") or None,
            attempt_number=max(1, int(attempt_count or 0)),
            use_ai=False, user_id=user_id,
        )
        return {"success": True, "stage": stage, "text": hint.get("message") or "",
                "uses_ai": False, "fallback": True}
    except Exception:
        logger.debug("socratic fallback failed", exc_info=True)
    return {"success": False, "stage": stage,
            "error": "معلم هوشمند الان در دسترس نیست؛ کمی بعد دوباره امتحان کن 🌿"}


def _deterministic_fallback(lesson_id: str | None) -> str | None:
    """درسنامهٔ خودِ درس به‌عنوان جایگزین وقتی AI در دسترس نیست (بدون کلید/خطا)."""
    li = _lesson_info(lesson_id) if lesson_id else {}
    if not li:
        return None
    parts = []
    title = li.get("title")
    if title:
        parts.append(f"**{title}**")
    for t in (li.get("theory") or [])[:4]:
        if isinstance(t, dict) and (t.get("body") or t.get("title")):
            head = f"**{t['title']}**\n" if t.get("title") else ""
            parts.append(head + _norm_ws(t.get("body") or "")[:600])
    formulas = [str(f) for f in (li.get("formulas") or [])[:5] if f]
    if formulas:
        parts.append("فرمول‌های کلیدی:\n" + "\n".join(f"• {f}" for f in formulas))
    if not parts:
        return None
    parts.append("_(معلم هوشمند الان در دسترس نیست؛ این خلاصه از درسنامهٔ همین درس است.)_")
    return "\n\n".join(parts)


# ── راستی‌آزمایی برابری ریاضی با sympy (ورودی محدود و امن) ──────────────────

_FA_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_ALLOWED_NAMES = {"sqrt", "abs", "pi", "sin", "cos", "tan"}
_EXPR_OK_RE = re.compile(r"^[0-9a-zA-Z_+\-*/().^\s]+$")


def _normalize_expr(expr: str) -> str | None:
    """نرمال‌سازی و اعتبارسنجی سخت‌گیرانهٔ عبارت؛ None یعنی قابل بررسی نیست."""
    s = str(expr or "").translate(_FA_DIGITS)
    s = (s.replace("$", "").replace("×", "*").replace("÷", "/")
           .replace("−", "-").replace("٫", ".").replace(",", "")
           .replace("^", "**").strip())
    if not s or len(s) > 200 or not _EXPR_OK_RE.match(s.replace("**", "^")):
        return None
    # توانِ تو‌در‌تو (9**9**9) ممنوع — sympy را قفل می‌کند؛ توان‌های جدا مجازند
    if "__" in s or re.search(r"\*\*\s*\(?[^()+\-*/]*\*\*", s):
        return None
    # نام‌های چندحرفی فقط توابع مجاز؛ متغیرها تک‌حرفی‌اند (x, y, a…)
    for name in re.findall(r"[a-zA-Z_][a-zA-Z0-9_]*", s):
        if len(name) > 1 and name not in _ALLOWED_NAMES:
            return None
    # جلوی توان‌های انفجاری (9**9**9 و مانندش)
    for exp in re.findall(r"\*\*\s*\(?\s*(\d+)", s):
        if int(exp) > 12:
            return None
    return s


def verify_equality(lhs: str, rhs: str) -> dict:
    """بررسی ادعای «lhs = rhs» با sympy.

    خروجی: {"verified": True|False|None, "reason": ...}
    None یعنی قابل تصمیم‌گیری قطعی نیست (عبارت نامعتبر/پیچیده) — هرگز
    به‌عنوان «غلط» تفسیرش نکنید.
    """
    left, right = _normalize_expr(lhs), _normalize_expr(rhs)
    if left is None or right is None:
        return {"verified": None, "reason": "unparseable"}
    try:
        import sympy
        from sympy.parsing.sympy_parser import (
            parse_expr, standard_transformations, implicit_multiplication_application,
        )
        local = {"sqrt": sympy.sqrt, "abs": sympy.Abs, "pi": sympy.pi,
                 "sin": sympy.sin, "cos": sympy.cos, "tan": sympy.tan}
        transforms = standard_transformations + (implicit_multiplication_application,)
        a = parse_expr(left, local_dict=local, transformations=transforms, evaluate=True)
        b = parse_expr(right, local_dict=local, transformations=transforms, evaluate=True)
        # «x = 3» انتساب است نه ادعای برابری — نامشخص، نه غلط
        if (isinstance(a, sympy.Symbol) and a not in b.free_symbols) or \
           (isinstance(b, sympy.Symbol) and b not in a.free_symbols):
            return {"verified": None, "reason": "assignment_like"}
        diff = sympy.simplify(a - b)
        if diff == 0:
            return {"verified": True, "reason": "simplifies_to_zero"}
        # معادلهٔ نمادین (2x=6) ادعای «اتحاد» نیست؛ equals=False فقط یعنی
        # برای همهٔ xها برابر نیستند، نه اینکه معادله غلط است. فقط وقتی
        # تفاضل عدد ثابتِ ناصفر است (x+1=x+2 یا 2+2=5) حکم قطعی «غلط» می‌دهیم.
        if diff.is_number and diff != 0:
            return {"verified": False, "reason": "not_equal"}
        if not (a.free_symbols or b.free_symbols):
            eq = a.equals(b)
            if eq is True:
                return {"verified": True, "reason": "equals"}
            if eq is False:
                return {"verified": False, "reason": "not_equal"}
        return {"verified": None, "reason": "undecided"}
    except Exception:
        return {"verified": None, "reason": "parse_error"}


def _steps_have_false_equality(steps: list) -> bool:
    """آیا در گام‌های مثال تولیدی AI برابریِ قطعاً غلطی هست؟ (مثل 2+2=5)

    برابری‌های «عبارت = عبارت» از دل متن فارسی بیرون کشیده می‌شوند و فقط
    حکم قطعی False مثال را رد می‌کند؛ انتساب‌هایی مثل x=3 «نامشخص»‌اند
    و رد نمی‌شوند.
    """
    math = r"[0-9\u06f0-\u06f9a-zA-Z_+\-*/().^\u00d7\u00f7\u2212 ]"
    pattern = re.compile(rf"({math}{{1,60}}?)=({math}{{1,60}})")
    for step in steps or []:
        text = _norm_ws(step.get("text") if isinstance(step, dict) else step)
        for lhs, rhs in pattern.findall(text):
            if not re.search(r"\d|[\u06f0-\u06f9]", lhs):
                continue
            if verify_equality(lhs.strip(" ."), rhs.strip(" ."))["verified"] is False:
                return True
    return False
