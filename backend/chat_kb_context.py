# -*- coding: utf-8 -*-
"""Knowledge Base Context Builder — راند ۳۰.

این ماژول یک block از «دانش مرتبط از کتاب درسی» می‌سازد که به system prompt
چت‌بات اضافه می‌شود. به‌این‌ترتیب AI به‌جای بازنویسی متن PDF، از روی Knowledge
Base ساختاریافته پاسخ می‌دهد.

استراتژی:
1. parse_page_context(page_context): استخراج grade/chapter/lesson از توضیح
   صفحهٔ فعلی کاربر (مثل «درسنامهٔ «تجزیه عبارت‌های جبری» (فصل: جبر و معادله)»)
2. parse_grade_from_text(text): یافتن «پایهٔ هفتم/هشتم/نهم» → 7/8/9
3. match_chapter_by_title(title, grade, kind): یافتن شماره‌ی فصل از manifest
4. build_kb_context_block(page_context, user_message, grade, is_sampad):
   - اگر chapter found: retrieve concepts + short snippet
   - اگر نه: search KB with user_message → top 2 hits
   - اگر هم نه: block خالی (KB context is opt-in, no failure)

مهم: این ماژول هرگز exception نمی‌دهد — اگر KB در دسترس نباشد، خروجی ""
برمی‌گرداند تا چت‌بات بدون Knowledge Base هم کار کند.
"""
from __future__ import annotations

import logging
import re

logger = logging.getLogger("chat.kb_context")

# الگوهای پارس page_context (ساختارِ صریح در mascot.js:describeUserLocation)
_RE_GRADE = re.compile(
    r"پایهٔ?\s*(هفتم|هشتم|نهم|۷|۸|۹|7|8|9)"
)
_GRADE_WORDS = {
    "هفتم": "7", "هشتم": "8", "نهم": "9",
    "۷": "7", "۸": "8", "۹": "9",
    "7": "7", "8": "8", "9": "9",
}
_RE_CHAPTER = re.compile(r"فصل[:\s]*([^\)）]+?)(?:\)|）|$)")
_RE_LESSON_TITLE = re.compile(r"درسنامهٔ?\s*[«\u00ab]([^»\u00bb]+?)[»\u00bb]")
_RE_PROOF_TITLE = re.compile(r"اثبات\s*(?:تعاملی\s*)?[«\u00ab]([^»\u00bb]+?)[»\u00bb]")
_RE_SOLVER_TITLE = re.compile(r"حل\s*گام‌به‌گام\s*[«\u00ab]([^»\u00bb]+?)[»\u00bb]")


def parse_grade_from_text(text: str) -> str | None:
    """از یک متن، «پایهٔ X» را استخراج می‌کند و 7/8/9 برمی‌گرداند."""
    if not text:
        return None
    m = _RE_GRADE.search(text)
    if not m:
        return None
    word = m.group(1).strip()
    return _GRADE_WORDS.get(word)


def parse_page_context(page_context: str) -> dict:
    """از page_context (string)، grade/chapter_title/lesson_title را برمی‌گرداند.

    خروجی: dict با grade (str|None), chapter_title (str|None),
            lesson_title (str|None), proof_title (str|None)
    """
    out = {
        "grade": None,
        "chapter_title": None,
        "lesson_title": None,
        "proof_title": None,
        "solver_title": None,
    }
    if not page_context:
        return out
    out["grade"] = parse_grade_from_text(page_context)
    m = _RE_CHAPTER.search(page_context)
    if m:
        out["chapter_title"] = m.group(1).strip().rstrip("—").rstrip("-").strip()
    m = _RE_LESSON_TITLE.search(page_context)
    if m:
        out["lesson_title"] = m.group(1).strip()
    m = _RE_PROOF_TITLE.search(page_context)
    if m:
        out["proof_title"] = m.group(1).strip()
    m = _RE_SOLVER_TITLE.search(page_context)
    if m:
        out["solver_title"] = m.group(1).strip()
    return out


def match_chapter_by_title(kb, title: str, grade: str, kind: str) -> int | None:
    """match عنوان فصل با فصل‌های manifest یک (grade, kind) —
    خروجی: chapter_num یا None.
    """
    if not title:
        return None
    chapters = kb.chapters(grade, kind)
    if not chapters:
        return None
    # ۱) تطبیق دقیق
    for ch in chapters:
        if ch.get("title") == title:
            return ch.get("num")
    # ۲) تطبیق شامل (title در ch_title یا برعکس)
    t = title.replace("\u200c", "")
    for ch in chapters:
        ct = (ch.get("title") or "").replace("\u200c", "")
        if t in ct or ct in t:
            return ch.get("num")
    # ۳) تطبیق واژه‌ای — حداقل ۲ واژه‌ی مشترک
    title_words = set(t.split())
    best_ch: int | None = None
    best_overlap = 0
    for ch in chapters:
        ct = (ch.get("title") or "").replace("\u200c", "")
        ch_words = set(ct.split())
        overlap = len(title_words & ch_words)
        if overlap > best_overlap:
            best_overlap = overlap
            best_ch = ch.get("num")
    if best_overlap >= 2:
        return best_ch
    return None


def _safe_kb():
    """دانش‌نامه را به‌صورت امن load کن — اگر شکست، None برمی‌گرداند."""
    try:
        from backend.knowledge_base import get_kb
        return get_kb()
    except Exception:
        logger.debug("KB not available", exc_info=True)
        return None


def build_kb_context_block(
    *,
    page_context: str | None = None,
    user_message: str | None = None,
    grade: str | None = None,
    is_sampad: bool = False,
    max_chars: int = 1400,
) -> str:
    """ساخت block «دانش مرتبط» برای اضافه‌شدن به system prompt.

    همیشه string برمی‌گرداند (هرگز exception نمی‌دهد).
    """
    kb = _safe_kb()
    if not kb:
        return ""

    # parse grade — اول از page_context، بعد از ورودی
    parsed = parse_page_context(page_context or "")
    if not grade:
        grade = parsed.get("grade")
    if not grade:
        # اگر باز هم نبود، جست‌وجو در user_message
        grade = parse_grade_from_text(user_message or "")
    if grade not in ("7", "8", "9"):
        # بدون grade مشخص، KB نمی‌تواند دقیق باشد — بگذار خالی باشد
        return ""

    kind = "sampad" if is_sampad else "official"

    # ۱) اگر chapter_title از page_context استخراج شد، retrieve direct
    chapter_num = None
    chapter_title = parsed.get("chapter_title")
    if chapter_title:
        chapter_num = match_chapter_by_title(kb, chapter_title, grade, kind)
        # اگر در kind فعلی نبود، در kind دیگر هم بگرد
        if chapter_num is None and kind == "sampad":
            chapter_num = match_chapter_by_title(kb, chapter_title, grade, "official")
        if chapter_num is None and kind == "official":
            chapter_num = match_chapter_by_title(kb, chapter_title, grade, "sampad")

    # ۲) اگر lesson_title داشتیم ولی chapter نداشتیم، جست‌وجو در concepts
    if not chapter_num and parsed.get("lesson_title"):
        lesson = parsed["lesson_title"]
        # جست‌وجو در concepts هر فصل
        for ch in kb.chapters(grade, kind):
            for concept in ch.get("concepts") or []:
                if lesson.replace("\u200c", "") in concept.replace("\u200c", "") \
                   or concept.replace("\u200c", "") in lesson.replace("\u200c", ""):
                    chapter_num = ch.get("num")
                    chapter_title = ch.get("title")
                    break
            if chapter_num:
                break

    # ۳) اگر هنوز پیدا نشد، جست‌وجو با user_message
    if not chapter_num and user_message and len(user_message) >= 4:
        hits = kb.search(user_message, grade=grade, kind=kind, max_results=3)
        # گسترش به kind دیگر اگر هیچ hit نبود
        if not hits:
            hits = kb.search(user_message, grade=grade, max_results=3)
        if hits:
            top = hits[0]
            chapter_num = top.get("chapter_num")
            chapter_title = top.get("chapter_title")
            # score پایین → احتمالاً تطابق ضعیف — بگذار
            if top.get("score", 0) < 3:
                chapter_num = None
                chapter_title = None

    if not chapter_num:
        return ""  # هیچ دانش مرتبطی پیدا نشد

    # retrieve context
    try:
        ctx = kb.context_for(
            grade=grade, kind=kind,
            chapter_num=chapter_num,
            topic=parsed.get("lesson_title"),
            query=user_message,
            max_chars=max_chars,
        )
    except Exception:
        logger.debug("KB context_for failed", exc_info=True)
        return ""

    if not ctx.get("chapter"):
        return ""

    chapter = ctx["chapter"]
    concepts = ctx.get("concepts") or []
    raw_text = ctx.get("raw_text") or ""
    prereq = ctx.get("prereq_chain") or []
    keywords = ctx.get("keywords") or []

    # ساخت block — فارسی، مختصر، actionable
    lines = []
    lines.append("─── دانش مرتبط از کتاب درسی (Knowledge Base) ───")
    lines.append(f"پایهٔ {grade} ({'سمپاد' if kind == 'sampad' else 'رسمی'}) — فصل {chapter.get('num')}: «{chapter.get('title')}»")
    if concepts:
        lines.append("مفاهیم کلیدی این فصل: " + "، ".join(concepts[:6]) + ".")
    if prereq:
        lines.append(f"پیش‌نیاز: فصل‌های {prereq}.")
    if raw_text:
        # cut to max 800 chars for prompt efficiency
        snippet = raw_text[:800]
        if len(raw_text) > 800:
            snippet += "…"
        lines.append("\nخلاصه‌ای از متن این فصل (برای پاسخ دقیق):")
        lines.append(snippet)
    # این context را فقط برای پاسخ به این مکالمه استفاده کن، نه ذخیره‌شده
    lines.append("↑ اگر دانش‌آموز دربارهٔ همین فصل/مفهوم پرسید، از این متن استفاده کن و به زبان فارسی پاسخ بده. "
                 "این context مرجع است؛ فقط فرمول/تعریف/مثال را از آن بگیر و ساده‌سازی کن.")
    return "\n".join(lines)


def get_kb_insights_for_user(user_id: int, grade: str | None = None,
                              is_sampad: bool = False) -> dict:
    """خروجی برای UI: «دانش‌نامه چه می‌داند دربارهٔ این کاربر؟»

    - grade کاربر (from user profile)
    - تعداد فصل‌ها در manifest
    - فصل‌های پیش‌نیازی که ضعیف‌اند (از mastery)
    - پیشنهاد فصل بعدی برای مرور
    """
    kb = _safe_kb()
    if not kb:
        return {"available": False}
    if not grade:
        return {"available": False, "reason": "no_grade"}
    kind = "sampad" if is_sampad else "official"
    chapters = kb.chapters(grade, kind)
    if not chapters:
        return {"available": False, "reason": "no_chapters"}

    # mastery کاربر (lazy load — اگربه‌جاست strong耦合 نباشد)
    weak_chapters: list[int] = []
    try:
        from backend.user_state import get_user_state
        from backend.learning_path import get_elo
        state = get_user_state(user_id) or {}
        learning = state.get("learning") or {}
        mastery = learning.get("topicMastery") or {}
        # مپ topic_id → chapter_num از manifest
        for ch in chapters:
            topic_id = ch.get("topic_id")
            if topic_id is None:
                continue
            row = mastery.get(str(topic_id)) or {}
            try:
                attempts = int(row.get("attempts", 0) or 0)
                correct = int(row.get("correct", 0) or 0)
            except (TypeError, ValueError):
                attempts, correct = 0, 0
            if attempts == 0:
                continue  # بکر
            acc = correct / attempts if attempts else 0
            elo = get_elo(learning, topic_id)
            if acc < 0.5 or elo < 1000:
                weak_chapters.append(ch.get("num"))
    except Exception:
        logger.debug("weak_chapters computation failed", exc_info=True)

    # پیشنهاد فصل بعدی برای مرور
    suggested_review: list[int] = []
    try:
        from backend.knowledge_base.graph import detect_weak_prereqs
        # ساخت mastery dummy برای detect_weak_prereqs
        mastery_for_detection = {}
        try:
            from backend.user_state import get_user_state as _gus
            st = _gus(user_id) or {}
            lrn = st.get("learning") or {}
            mast = lrn.get("topicMastery") or {}
            for ch in chapters:
                tid = ch.get("topic_id")
                if tid is None:
                    continue
                row = mast.get(str(tid)) or {}
                a = int(row.get("attempts", 0) or 0)
                c = int(row.get("correct", 0) or 0)
                mastery_for_detection[ch["num"]] = {
                    "accuracy": (c / a) if a else None,
                    "attempts": a,
                }
        except Exception:
            pass
        weak = detect_weak_prereqs(chapters, mastery_for_detection)
        suggested_review = list(weak.keys())[:3]
    except Exception:
        logger.debug("suggested_review failed", exc_info=True)

    return {
        "available": True,
        "grade": grade,
        "kind": kind,
        "chapters_total": len(chapters),
        "chapters": [{"num": c["num"], "title": c["title"]} for c in chapters],
        "weak_chapters": weak_chapters[:5],
        "suggested_review": suggested_review,
    }
