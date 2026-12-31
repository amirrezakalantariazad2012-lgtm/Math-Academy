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
    return {
        "grade": grade if grade in ("7", "8", "9") else "",
        "section": section if section in SECTIONS else "",
        "lesson": lesson,
    }


_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "reply": {"type": "STRING"},
        "action_type": {"type": "STRING", "enum": list(ACTION_TYPES)},
        "target": {"type": "STRING"},
    },
    "required": ["reply", "action_type", "target"],
}


def ask_parrot(text: str, context: dict | None = None) -> dict:
    """هستهٔ طوطی — جدا از Flask تا تست‌پذیر باشد."""
    clean = str(text or "").strip()[:2000]
    ctx = _sanitize_context(context)
    if not clean:
        return {"reply": "چیزی نشنیدم؛ دوباره بگو؟ 🦜",
                "action": {"type": "none", "target": ""}, "source": "command"}
    cmd = deterministic_command(clean)
    if cmd:
        return {**cmd, "action": validate_action(cmd["action"]["type"], cmd["action"]["target"]),
                "source": "command"}
    if not gemini_api.is_configured():
        return {"reply": gemini_api.MSG_NO_KEY,
                "action": {"type": "none", "target": ""}, "source": "offline"}

    ctx_lines = []
    if ctx["grade"]:
        ctx_lines.append(f"پایهٔ دانش‌آموز: {ctx['grade']}")
    if ctx["section"]:
        ctx_lines.append(f"بخش فعلی برنامه: {ctx['section']} ({_SECTION_FA[ctx['section']]})")
    if ctx["lesson"]:
        ctx_lines.append(f"درس فعلی: {ctx['lesson']}")
    system = (
        "تو «طوطی دانا» هستی، دستیار صوتی «آموزشگاه ریاضی هوشمند» برای پایه‌های هفتم تا نهم. "
        "فقط فارسی، کوتاه و مناسب خواندن با صدای بلند جواب بده (حداکثر حدود ۸۰ کلمه، بدون جدول و فهرست طولانی). "
        "در ریاضی دقیق باش و متناسب با سرفصل همان پایه راهنمایی کن؛ روش سقراطی: اول راهنمای کوچک بده، "
        "جواب کامل فقط اگر دانش‌آموز گیر کرده یا صریحاً خواست. "
        "اگر کاربر خواست به بخشی برود یا کاری شروع شود، action مناسب انتخاب کن؛ وگرنه action=answer. "
        f"بخش‌های مجاز برای navigate: {', '.join(SECTIONS)}. "
        "برای start_quiz/start_lesson اگر موضوع/درس مشخصی گفته شد target همان شناسهٔ کوتاه لاتین باشد، وگرنه quiz/learn. "
        "هرگز اطلاعات شخصی حدس نزن و نام مدل را نگو.\n"
        + ("\n".join(ctx_lines) if ctx_lines else "کانتکست خاصی داده نشده است.")
    )
    try:
        data = gemini_api.generate_json(
            [{"role": "system", "content": system},
             {"role": "user", "content": clean}],
            schema=_SCHEMA, feature="parrot", max_output_tokens=700,
            timeout=25, retries=1,
        )
    except gemini_api.GeminiError as exc:
        return {"reply": exc.message_fa,
                "action": {"type": "none", "target": ""}, "source": "offline"}
    if not isinstance(data, dict):
        return {"reply": "متوجه نشدم؛ دوباره می‌گی؟ 🦜",
                "action": {"type": "none", "target": ""}, "source": "ai"}
    reply = re.sub(r"\s+", " ", str(data.get("reply") or "")).strip()[:1200]
    action = validate_action(str(data.get("action_type") or "answer"),
                             str(data.get("target") or ""))
    if not reply:
        reply = "حتماً! 🦜" if action["type"] != "none" else "متوجه نشدم؛ دوباره می‌گی؟ 🦜"
    return {"reply": reply, "action": action, "source": "ai"}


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
        key = f"parrot:u{uid}" if uid else f"parrot:ip{request.remote_addr or 'unknown'}"
        if rate_limited(key, 60 if uid else 20, 60.0):
            return jsonify({"success": False, "rate_limited": True,
                            "error": "درخواست‌ها پشت سر هم زیاد شد؛ کمی صبر کن.",
                            "reply": "یه کم صبر کن، بعد دوباره بپرس. 🦜",
                            "action": {"type": "none", "target": ""}}), 429
    except Exception:
        pass
    result = ask_parrot(text, data.get("context"))
    return jsonify({"success": True, "configured": gemini_api.is_configured(), **result})
