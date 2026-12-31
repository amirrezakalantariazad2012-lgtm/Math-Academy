"""طوطی دانا — دستیار یکپارچهٔ برنامه (راند ۳).

قرارداد با کلاینت صوتی:
    POST /api/parrot/ask   {"text": "...", "context": {"grade": "8",
                            "section": "learn", "lesson": "…"}}
    → {"success": true, "reply": "…",
       "action": {"type": "navigate|start_lesson|start_quiz|start_review|
                            open_lab|read_aloud|answer|none",
                  "target": "…"},
       "source": "command|ai|offline", "configured": bool}

امنیت: اکشن‌ها فقط از whitelist همین فایل می‌آیند؛ هر خروجی مدل قبل
از برگشت اعتبارسنجی می‌شود و اکشن/هدف ناشناخته به ``none`` فرو
می‌ریزد. کانتکست کلاینت فقط پایه/بخش/عنوان درس (پاک‌سازی‌شده) است —
هیچ دادهٔ کاربر دیگری وارد پرامپت نمی‌شود. دستورهای سادهٔ فارسی
(«برو به آزمون»، «مرور رو شروع کن»…) قطعی و بدون کلید هم کار
می‌کنند؛ سؤال‌های واقعی از gemini_api با خروجی ساخت‌یافته می‌روند و
بدون کلید پیام فارسی روشن برمی‌گردد.
"""
from __future__ import annotations

import logging
import re

from flask import Blueprint, jsonify, request

from backend import gemini_api

logger = logging.getLogger("parrot")

parrot_bp = Blueprint("parrot", __name__)

# بخش‌های واقعی برنامه (هم‌نام با نقشهٔ ai_brain + مرور/آزمایشگاه راند ۲)
SECTIONS = (
    "home", "learn", "quiz", "review", "lab", "proofs", "solver",
    "prediction", "challenges", "games", "game", "tasks", "myplanner",
    "others", "help", "about",
)
ACTION_TYPES = (
    "navigate", "start_lesson", "start_quiz", "start_review",
    "open_lab", "read_aloud", "answer", "none",
)
_TARGET_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")

_SECTION_FA = {
    "home": "صفحهٔ اصلی", "learn": "مسیر یادگیری", "quiz": "آزمون",
    "review": "مرور", "lab": "آزمایشگاه ریاضی", "proofs": "اثبات‌ها",
    "solver": "حل‌گر هوشمند", "prediction": "گزارش تسلط",
    "challenges": "چالش و لیدربورد", "games": "بازی‌ها",
    "game": "چت با طوطی", "tasks": "تکالیف معلم",
    "myplanner": "تسک‌های من", "others": "سایر بخش‌ها",
    "help": "راهنما", "about": "دربارهٔ ما",
}
# مترادف‌های فارسی هر بخش برای دستور قطعی
_SECTION_WORDS: dict[str, tuple[str, ...]] = {
    "home": ("صفحه اصلی", "خانه", "داشبورد"),
    "learn": ("یادگیری", "درس ها", "درسها", "مسیر یادگیری", "کلاس", "درس"),
    "quiz": ("آزمون", "تست", "امتحان"),
    "review": ("مرور", "فلش کارت", "اشتباهات", "دفتر اشتباه"),
    "lab": ("آزمایشگاه", "لب", "نمودار", "رسم"),
    "proofs": ("اثبات",),
    "solver": ("حل گر", "حلگر", "ماشین حساب", "حل مسئله"),
    "prediction": ("پیش بینی", "گزارش تسلط", "تسلط", "پیشرفت"),
    "challenges": ("چالش", "لیدربورد", "رتبه بندی", "لیگ"),
    "games": ("بازی",),
    "game": ("چت", "گفتگو"),
    "tasks": ("تکالیف", "تکلیف معلم"),
    "myplanner": ("تسک", "برنامه ریزی", "پومودورو", "تایمر"),
    "help": ("راهنما", "کمک", "تور"),
    "about": ("درباره",),
}
_NAV_VERBS = ("برو", "باز کن", "بازکن", "نشون بده", "نشان بده", "بیار", "ببر", "وارد")
_START_WORDS = ("شروع", "بزن بریم", "آغاز", "میخوام", "می خواهم", "بده", "بساز")


def normalize_fa(text: str) -> str:
    s = str(text or "")
    s = s.replace("ي", "ی").replace("ك", "ک").replace("‌", " ")
    s = s.translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789"))
    s = re.sub(r"[؟?!.,،؛:«»\"'()\[\]]", " ", s)
    return re.sub(r"\s+", " ", s).strip().lower()


def validate_action(action_type: str, target: str) -> dict:
    """هر اکشن (مدل یا دستور) فقط از این دروازه رد می‌شود."""
    kind = str(action_type or "none").strip().lower()
    tgt = str(target or "").strip().lower()
    if kind not in ACTION_TYPES:
        return {"type": "none", "target": ""}
    if kind == "navigate":
        return {"type": kind, "target": tgt} if tgt in SECTIONS else {"type": "none", "target": ""}
    if kind == "start_lesson":
        if tgt in ("", "learn"):
            return {"type": kind, "target": "learn"}
        return {"type": kind, "target": tgt} if _TARGET_RE.match(tgt) else {"type": "start_lesson", "target": "learn"}
    if kind == "start_quiz":
        if tgt in ("", "quiz"):
            return {"type": kind, "target": "quiz"}
        return {"type": kind, "target": tgt} if _TARGET_RE.match(tgt) else {"type": "start_quiz", "target": "quiz"}
    if kind == "start_review":
        return {"type": kind, "target": "review"}
    if kind == "open_lab":
        return {"type": kind, "target": tgt if tgt in ("lab", "proofs") else "lab"}
    if kind == "read_aloud":
        return {"type": kind, "target": tgt if tgt in SECTIONS else ""}
    return {"type": kind, "target": ""}  # answer / none


def _find_section(norm: str) -> str | None:
    # طولانی‌ترین مترادف اول تا «تکلیف معلم» قبل از «تسک» دیده شود
    best: tuple[int, str] | None = None
    for section, words in _SECTION_WORDS.items():
        for w in words:
            if w in norm and (best is None or len(w) > best[0]):
                best = (len(w), section)
    return best[1] if best else None


def deterministic_command(text: str) -> dict | None:
    """دستور سادهٔ فارسی → {reply, action} بدون AI؛ وگرنه None."""
    norm = normalize_fa(text)
    if not norm:
        return None
    if norm in ("سلام", "درود", "سلام طوطی", "هی", "های"):
        return {"reply": "سلام! 🦜 من طوطی دانام. بگو کجا بریم یا چه سؤالی داری؟",
                "action": {"type": "answer", "target": ""}}
    if any(w in norm for w in ("بلند بخوان", "بلند بخون", "بخوانش", "بخونش", "صدا کن", "با صدا بخوان")):
        return {"reply": "حتماً، بلند می‌خوانم. 🔊",
                "action": {"type": "read_aloud", "target": ""}}
    section = _find_section(norm)
    wants_start = any(w in norm for w in _START_WORDS)
    wants_nav = any(w in norm for w in _NAV_VERBS)
    # «آزمون چیه؟» سؤال است نه دستور جابه‌جایی — بدون فعل حرکت/شروع، به AI برود
    if not wants_nav and not wants_start and any(
            w in norm for w in ("چیه", "چیست", "یعنی", "چرا", "چطور", "چگونه",
                                "توضیح", "یاد بده", "فرق")):
        return None
    if section == "quiz" and (wants_start or wants_nav):
        return {"reply": "بریم سراغ آزمون! 📝 موفق باشی.",
                "action": {"type": "start_quiz", "target": "quiz"}}
    if section == "review" and (wants_start or wants_nav):
        return {"reply": "مرور رو شروع می‌کنیم؛ اشتباه‌های قبلی رو شکست می‌دیم! 🔁",
                "action": {"type": "start_review", "target": "review"}}
    if section == "learn" and wants_start:
        return {"reply": "درس رو شروع می‌کنیم! 🚀",
                "action": {"type": "start_lesson", "target": "learn"}}
    if section in ("lab", "proofs") and (wants_nav or wants_start or "باز" in norm):
        return {"reply": f"بریم {_SECTION_FA[section]}! 🧪",
                "action": {"type": "open_lab", "target": section}}
    if section and wants_nav:
        return {"reply": f"چشم، می‌ریم بخش {_SECTION_FA[section]}. 🦜",
                "action": {"type": "navigate", "target": section}}
    if section and len(norm.split()) <= 3:
        return {"reply": f"می‌ریم بخش {_SECTION_FA[section]}. 🦜",
                "action": {"type": "navigate", "target": section}}
    return None


def _sanitize_context(raw) -> dict:
    ctx = raw if isinstance(raw, dict) else {}
    grade = str(ctx.get("grade") or "").translate(
        str.maketrans("۰۱۲۳۴۵۶۷۸۹", "0123456789")).strip()
    section = str(ctx.get("section") or "").strip().lower()
    lesson = re.sub(r"\s+", " ", str(ctx.get("lesson") or "")).strip()[:120]
    # متن صفحه/درس برای «خلاصه‌سازی» — سقف‌دار؛ هرگز عیناً به کاربر برنمی‌گردد
    lesson_text = str(ctx.get("lesson_text") or ctx.get("page_text") or "").strip()[:3000]
    return {
        "grade": grade if grade in ("7", "8", "9") else "",
        "section": section if section in SECTIONS else "",
        "lesson": lesson,
        "lesson_text": lesson_text,
    }



# ═══════════ فرمت پاسخ طوطی (راند ۴) ═══════════
# اسکرین‌شات کاربر: پنل طوطی فهرست خام درس‌ها را مثل دیوار متن می‌ریخت.
# سه لایهٔ دفاع: (۱) پرامپت ساخت‌یافته، (۲) رندر سرور از JSON ساخت‌یافته،
# (۳) ضد-دیوار قطعی روی هر متن خام (حتی فالبک کانتکست صفحه).

LESSON_CHIPS = ["این درس رو خلاصه کن", "از این درس یک سوال بده",
                "کدام قسمتش مهم‌تره؟", "تمرین عملی از همین درس بده"]
GENERAL_CHIPS = ["یک مثال دیگر بده", "ساده‌تر توضیح بده", "از من سؤال بپرس"]

_LESSON_INTENT_WORDS = ("خلاصه", "این درس", "همین درس", "مهم تر", "مهمتر",
                        "قسمتش", "تمرین عملی", "یک سوال بده", "سوال بده")
_OUTLINE_MARKERS = ("کارگاه", "داستان استدلال", "مثال حل شده", "حل شده مثال",
                    "فصل:", "زنجیره دلیل", "آزمون فصل", "سوال طلایی")


def is_lesson_intent(text: str, ctx: dict | None = None) -> bool:
    norm = normalize_fa(text)
    if any(w in norm for w in _LESSON_INTENT_WORDS):
        return True
    return bool(ctx and ctx.get("lesson") and
                any(w in norm for w in ("توضیح", "یاد بده", "چیه", "یعنی چه")))


def _clean_lines(text: str) -> list[str]:
    lines, seen = [], set()
    for raw in str(text or "").replace("\r", "\n").split("\n"):
        line = re.sub(r"\s+", " ", raw).strip(" •-–—\t")
        if len(line) < 3 or line in seen:
            continue
        seen.add(line)
        lines.append(line)
    return lines


def is_text_wall(text: str) -> bool:
    """دیوار متن = خط‌های زیادِ بی‌جمله (فهرست خام درس/صفحه)، نه حل ریاضی."""
    raw = str(text or "")
    if "```" in raw or raw.count("$") >= 4:
        return False  # حل/فرمول را دست نمی‌زنیم
    lines = _clean_lines(raw)
    if len(lines) >= 7:
        short = sum(1 for l in lines if len(l) <= 70 and not l.endswith(("。", ".", "؟", "!", "؛")))
        markers = sum(1 for l in lines if any(m in l for m in _OUTLINE_MARKERS))
        if short >= len(lines) * 0.7 or markers >= 2:
            return True
    # یک پاراگراف غول‌پیکر بدون شکست و بدون جمله‌بندی هم دیوار است
    return len(raw) > 900 and raw.count("\n") < 2 and raw.count("۔") + raw.count(".") < 3


def structure_wall(text: str, title: str = "") -> str:
    """دیوار خام → کارت ساخت‌یافته: عنوان + حداکثر ۵ نکته + قدم بعدی."""
    lines = _clean_lines(text)
    # خط‌های فهرستیِ تکراریِ «کارگاه/داستان» را فشرده کن؛ مفهوم‌ها را نگه دار
    concepts = [l for l in lines if not any(m in l for m in _OUTLINE_MARKERS)]
    picked = (concepts or lines)[:5]
    head = title.strip() or "خلاصهٔ این بخش"
    out = [f"## 🦜 {head}", "", "**نکته‌های کلیدی:**"]
    out += [f"- {l[:110]}" for l in picked]
    if len(lines) > len(picked):
        out += ["", f"این بخش {len(lines)} زیرمبحث دارد؛ مهم‌ترین‌ها را بالا آوردم تا شلوغ نشود."]
    out += ["", "**قدم بعدی:** بگو کدام نکته را با مثال باز کنم، یا «از این درس یک سوال بده» را بزن."]
    return "\n".join(out)


def format_reply_markdown(text: str, title: str = "") -> str:
    """هر پاسخ طوطی قبل از نمایش از اینجا رد می‌شود: مارک‌داون تمیز، بی‌دیوار."""
    raw = str(text or "").strip()
    if not raw:
        return raw
    if is_text_wall(raw):
        return structure_wall(raw, title)
    # شماره‌گذاری چسبیده در یک خط («۱) … ۲) …») → فهرست واقعی
    raw = re.sub(r"\s+(?=[۰-۹0-9]{1,2}[).]\s)", "\n", raw)
    # پاراگراف بلندِ بی‌شکست → پاراگراف‌های جمله‌ای خوانا
    blocks = []
    for block in re.split(r"\n{2,}", raw):
        block = block.strip()
        if len(block) > 420 and "\n" not in block and not block.startswith(("#", "-", "*", ">")):
            sentences = re.split(r"(?<=[.!؟])\s+", block)
            chunk = ""
            for sent in sentences:
                if len(chunk) + len(sent) > 300 and chunk:
                    blocks.append(chunk.strip())
                    chunk = sent
                else:
                    chunk = f"{chunk} {sent}".strip()
            if chunk:
                blocks.append(chunk.strip())
        elif block:
            blocks.append(block)
    return "\n\n".join(blocks)[:4000]


def structured_to_markdown(structured: dict) -> str:
    """JSON ساخت‌یافتهٔ مدل → مارک‌داون زیبا (عنوان/نکته/مثال/قدم بعدی)."""
    title = _one_line(structured.get("title"), 90)
    points = [_one_line(p, 220) for p in (structured.get("key_points") or [])][:5]
    points = [p for p in points if p]
    example = str(structured.get("example") or "").strip()[:600]
    intro = _one_line(structured.get("intro"), 300)
    out = []
    if title:
        out += [f"## 🦜 {title}", ""]
    if intro:
        out += [intro, ""]
    if points:
        out += ["**نکته‌های کلیدی:**"] + [f"- {p}" for p in points] + [""]
    if example:
        out += ["**مثال:**", example, ""]
    return "\n".join(out).strip()


def _one_line(value, limit: int) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()[:limit]


def speakable_text(markdown_text: str) -> str:
    """نسخهٔ صوتی: بدون نشانه‌های مارک‌داون/ایموجیِ تیتر."""
    s = str(markdown_text or "")
    s = re.sub(r"^#{1,6}\s*", "", s, flags=re.M)
    s = s.replace("**", "").replace("🦜", "")
    s = re.sub(r"^\s*[-*•]\s+", "", s, flags=re.M)
    s = re.sub(r"\$([^$]+)\$", r"\1", s)
    return re.sub(r"\s+", " ", s).strip()[:1200]


OFFLINE_CHIPS = ["برو به آزمون", "مرور رو شروع کن", "درس رو شروع کن",
                 "آزمایشگاه رو باز کن"]


def _chips_for(text: str, ctx: dict, structured: dict | None = None,
               source: str = "") -> list[str]:
    if source == "offline":
        # بدون کلید، فرمان‌های قطعی که واقعاً کار می‌کنند جلو می‌آیند؛
        # چیپ درسی (قرارداد راند ۴) آخر می‌ماند تا با فعال‌شدن AI آماده باشد.
        chips = list(OFFLINE_CHIPS[:3])
        chips.append("این درس رو خلاصه کن"
                     if is_lesson_intent(text, ctx) else OFFLINE_CHIPS[3])
        return chips
    chips = []
    for c in ((structured or {}).get("next_steps") or []):
        c = _one_line(c, 60)
        if c and c not in chips:
            chips.append(c)
    pool = LESSON_CHIPS if (is_lesson_intent(text, ctx) or ctx.get("section") == "learn") else GENERAL_CHIPS
    for c in pool:
        if len(chips) >= 4:
            break
        if c not in chips:
            chips.append(c)
    return chips[:4]


_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "reply": {"type": "STRING"},
        "title": {"type": "STRING"},
        "key_points": {"type": "ARRAY", "items": {"type": "STRING"}},
        "example": {"type": "STRING"},
        "next_steps": {"type": "ARRAY", "items": {"type": "STRING"}},
        "action_type": {"type": "STRING", "enum": list(ACTION_TYPES)},
        "target": {"type": "STRING"},
    },
    "required": ["reply", "action_type", "target"],
}


def _result(reply: str, action: dict, source: str, *, text: str = "",
            ctx: dict | None = None, structured: dict | None = None) -> dict:
    ctx = ctx or {}
    md = format_reply_markdown(reply, title=(structured or {}).get("title") or ctx.get("lesson") or "")
    return {
        "reply": md,
        "speak_text": speakable_text(md),
        "structured": structured or {},
        "chips": _chips_for(text, ctx, structured, source=source),
        "action": action,
        "source": source,
    }


def ask_parrot(text: str, context: dict | None = None) -> dict:
    """هستهٔ طوطی — جدا از Flask تا تست‌پذیر باشد."""
    clean = str(text or "").strip()[:2000]
    ctx = _sanitize_context(context)
    if not clean:
        return _result("چیزی نشنیدم؛ دوباره بگو؟ 🦜",
                       {"type": "none", "target": ""}, "command", ctx=ctx)
    cmd = deterministic_command(clean)
    if cmd:
        return _result(cmd["reply"],
                       validate_action(cmd["action"]["type"], cmd["action"]["target"]),
                       "command", text=clean, ctx=ctx)
    if not gemini_api.is_configured():
        return _result(gemini_api.MSG_NO_KEY,
                       {"type": "none", "target": ""}, "offline", text=clean, ctx=ctx)

    ctx_lines = []
    if ctx["grade"]:
        ctx_lines.append(f"پایهٔ دانش‌آموز: {ctx['grade']}")
    if ctx["section"]:
        ctx_lines.append(f"بخش فعلی برنامه: {ctx['section']} ({_SECTION_FA[ctx['section']]})")
    if ctx["lesson"]:
        ctx_lines.append(f"درس فعلی: {ctx['lesson']}")
    lesson_block = ""
    if ctx["lesson_text"]:
        lesson_block = (
            "\n\n--- متن درس/صفحهٔ فعلی (فقط برای خلاصه‌سازی و فهم؛ "
            "هرگز عین متن یا فهرست سرفصل‌ها را کپی نکن) ---\n"
            + ctx["lesson_text"] + "\n--- پایان متن درس ---")
    system = (
        "تو «طوطی دانا» هستی، دستیار «آموزشگاه ریاضی هوشمند» برای پایه‌های هفتم تا نهم. "
        "فقط فارسیِ روان و صمیمی جواب بده. پاسخ همیشه ساخت‌یافته است، نه دیوار متن: "
        "title کوتاه، reply یک مقدمهٔ یک‌جمله‌ای، key_points حداکثر ۴ نکتهٔ کوتاه و مشخص، "
        "example یک مثال عددی کوچک با LaTeX داخل $...$ (اگر سؤال مفهومی/درسی است)، "
        "next_steps حداکثر ۳ پیشنهاد کوتاه به‌صورت چیپ (مثل «یک مثال دیگر بده»). "
        "اگر کاربر خلاصهٔ درس خواست: مفهوم اصلی + نکته‌های کلیدی + یک مثال؛ "
        "فهرست خام سرفصل‌ها/کارگاه‌ها را هرگز ردیف نکن. "
        "در ریاضی دقیق باش و متناسب با سرفصل همان پایه راهنمایی کن؛ روش سقراطی: اول راهنمای کوچک بده، "
        "جواب کامل فقط اگر دانش‌آموز گیر کرده یا صریحاً خواست. "
        "برای دستور جابه‌جایی/شروع، key_points و example را خالی بگذار و reply کوتاه باشد. "
        "اگر کاربر خواست به بخشی برود یا کاری شروع شود، action مناسب انتخاب کن؛ وگرنه action=answer. "
        f"بخش‌های مجاز برای navigate: {', '.join(SECTIONS)}. "
        "برای start_quiz/start_lesson اگر موضوع/درس مشخصی گفته شد target همان شناسهٔ کوتاه لاتین باشد، وگرنه quiz/learn. "
        "هرگز اطلاعات شخصی حدس نزن و نام مدل را نگو.\n"
        + ("\n".join(ctx_lines) if ctx_lines else "کانتکست خاصی داده نشده است.")
        + lesson_block
    )
    try:
        data = gemini_api.generate_json(
            [{"role": "system", "content": system},
             {"role": "user", "content": clean}],
            schema=_SCHEMA, feature="parrot", max_output_tokens=1100,
            timeout=25, retries=1,
        )
    except gemini_api.GeminiError as exc:
        return _result(exc.message_fa, {"type": "none", "target": ""},
                       "offline", text=clean, ctx=ctx)
    if not isinstance(data, dict):
        return _result("متوجه نشدم؛ دوباره می‌گی؟ 🦜",
                       {"type": "answer", "target": ""}, "ai", text=clean, ctx=ctx)
    action = validate_action(str(data.get("action_type") or "answer"),
                             str(data.get("target") or ""))
    def _math_ok(item: str) -> bool:
        try:
            from backend.ai_tutor import _steps_have_false_equality
            return not _steps_have_false_equality([item])
        except Exception:
            return True

    example = str(data.get("example") or "").strip()[:600]
    structured = {
        "title": _one_line(data.get("title"), 90),
        "intro": _one_line(data.get("reply"), 400),
        # نکته/مثالی با برابری قطعاً غلط (چک sympy) نشان داده نمی‌شود
        "key_points": [p for p in (_one_line(x, 220)
                                   for x in (data.get("key_points") or [])[:5])
                       if p and _math_ok(p)],
        "example": example if _math_ok(example) else "",
        "next_steps": [c for c in (_one_line(x, 60)
                                   for x in (data.get("next_steps") or [])[:3]) if c],
    }
    if structured["key_points"] or structured["example"]:
        reply_md = structured_to_markdown(structured)
    else:
        reply_md = str(data.get("reply") or "").strip()
    if not reply_md:
        reply_md = "حتماً! 🦜" if action["type"] != "none" else "متوجه نشدم؛ دوباره می‌گی؟ 🦜"
        structured = {}
    return _result(reply_md, action, "ai", text=clean, ctx=ctx,
                   structured=structured if structured.get("key_points") else None)


@parrot_bp.route("/api/parrot/ask", methods=["POST"])
def parrot_ask_route():
    data = request.get_json(silent=True) or {}
    text = str(data.get("text") or "").strip()
    if not text:
        return jsonify({"success": False, "error": "متن خالی است",
                        "reply": "چیزی نشنیدم؛ دوباره بگو؟ 🦜",
                        "action": {"type": "none", "target": ""}}), 400
    # ریت‌لیمیت سبک به‌ازای کاربر/آی‌پی (همان زیرساخت بقیهٔ AI)
    try:
        from backend.auth_session import current_user_id
        from backend.rate_limit import rate_limited
        uid = current_user_id()
        from backend.rate_limit import client_ip as _cip

        key = f"parrot:u{uid}" if uid else f"parrot:ip{_cip()}"
        if rate_limited(key, 60 if uid else 20, 60.0):
            return jsonify({"success": False, "rate_limited": True,
                            "error": "درخواست‌ها پشت سر هم زیاد شد؛ کمی صبر کن.",
                            "reply": "یه کم صبر کن، بعد دوباره بپرس. 🦜",
                            "action": {"type": "none", "target": ""}}), 429
    except Exception:
        pass
    result = ask_parrot(text, data.get("context"))
    return jsonify({"success": True, "configured": gemini_api.is_configured(), **result})
