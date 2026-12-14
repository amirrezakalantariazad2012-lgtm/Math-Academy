# -*- coding: utf-8 -*-
"""KB Context for Smart Solver — راند ۳۱ (فاز ۱۲).

این ماژول KB Context Retrieval را به smart solver متصل می‌کند. به‌جای این که
solver فقط با یک SOLVER_FALLBACK_PROMPT ساده به AI بگوید «حل کن»، حالا
context واقعی از کتاب درسی هم فرستاده می‌شود.

دو مسیر استفاده:
1. guided_solver.build_guided_plan(action, params) → اضافه‌کردن فیلد kb_context
   به plan (تا فرانت‌اند بتواند نشان دهد)
2. solver_ai.try_solver_ai_fallback(action, params, error_hint) → اضافه‌کردن
   block «دانش مرتبط» به user_prompt که به AI فرستاده می‌شود

این ماژول هرگز exception نمی‌دهد — اگر KB در دسترس نباشد، خروجی neutral است.
"""
from __future__ import annotations

import logging
import re

logger = logging.getLogger("solver.kb_context")


# نگاشت actionهای solver به مفاهیم کتاب درسی برای retrieval دقیق
# (action → [(grade, kind, chapter_title_keyword, concept_keyword)])
ACTION_TO_CHAPTER = {
    # ─── عدد/اول/تجزیه ───
    "gcd":              [("7", "official", "شمارنده", "ب.م.م"),
                         ("8", "official", "عددهای اول", "ب.م.م"),
                         ("8", "sampad", "عددهای اول", "ب.م.م")],
    "lcm":              [("7", "official", "شمارنده", "ک.م.م"),
                         ("8", "official", "عددهای اول", "ک.م.م"),
                         ("8", "sampad", "عددهای اول", "ک.م.م")],
    "prime_factors":    [("7", "official", "شمارنده", "تجزیه"),
                         ("8", "official", "عددهای اول", "تجزیه")],
    "nearest_prime":    [("7", "official", "شمارنده", "عدد اول"),
                         ("8", "official", "عددهای اول", "عدد اول")],
    "nearest_semiprime":[("8", "sampad", "عددهای اول", "عدد اول")],
    "divisors_full":    [("7", "official", "شمارنده", "شمارنده"),
                         ("8", "official", "عددهای اول", "شمارنده")],
    "primes_between":   [("7", "official", "شمارنده", "عدد اول"),
                         ("8", "official", "عددهای اول", "عدد اول")],
    # ─── کسر ───
    "fraction":         [("7", "official", "عددهای صحیح", "کسر"),
                         ("8", "official", "عددهای صحیح و گویا", "کسر")],
    # ─── معادله ───
    "linear":           [("7", "official", "جبر و معادله", "معادله"),
                         ("8", "official", "جبر و معادله", "معادله"),
                         ("9", "official", "عبارت‌های گویا", "معادله")],
    "quadratic":        [("9", "official", "عبارت‌های گویا", "معادله درجه دوم"),
                         ("9", "sampad", "معادله و نامعادله", "درجه دوم")],
    "poly_factor":      [("8", "official", "جبر و معادله", "تجزیه"),
                         ("9", "official", "عبارت‌های جبری", "تجزیه"),
                         ("8", "sampad", "اتحادها و تجزیه", "تجزیه"),
                         ("9", "sampad", "اتحاد و تجزیه", "تجزیه")],
    # ─── فیثاغورس ───
    "pyth_c":           [("8", "official", "مثلث", "فیثاغورس"),
                         ("9", "sampad", "هندسه و اثبات", "فیثاغورس")],
    "pyth_b":           [("8", "official", "مثلث", "فیثاغورس"),
                         ("9", "sampad", "هندسه و اثبات", "فیثاغورس")],
    # ─── احتمال ───
    "probability":      [("7", "official", "آمار و احتمال", "احتمال"),
                         ("8", "official", "آمار و احتمال", "احتمال"),
                         ("9", "official", "آمار و احتمال", "احتمال"),
                         ("9", "sampad", "احتمال", "احتمال")],
    "comb":             [("9", "sampad", "احتمال", "ترکیب"),
                         ("9", "official", "آمار و احتمال", "ترکیب")],
    "perm":             [("9", "sampad", "احتمال", "جایگشت"),
                         ("9", "official", "آمار و احتمال", "جایگشت")],
    "union_prob":       [("9", "official", "آمار و احتمال", "اجتماع"),
                         ("9", "sampad", "احتمال", "اجتماع")],
    # ─── بردار ───
    "vec_add":          [("7", "official", "بردار و مختصات", "بردار"),
                         ("8", "official", "بردار و مختصات", "بردار")],
    "vec_sub":          [("7", "official", "بردار و مختصات", "بردار"),
                         ("8", "official", "بردار و مختصات", "بردار")],
    "vec_mag":          [("8", "official", "بردار و مختصات", "قدر بردار")],
    "vec_dot":          [("8", "official", "بردار و مختصات", "ضرب داخلی"),
                         ("8", "sampad", "بردار و مختصات", "ضرب داخلی")],
    "vec_angle":        [("8", "sampad", "بردار و مختصات", "زاویه")],
    "vec_scale":        [("7", "official", "بردار و مختصات", "ضرب عدد در بردار")],
    "vec_unit":         [("8", "sampad", "بردار و مختصات", "بردار واحد")],
    "vec_proj":         [("8", "sampad", "بردار و مختصات", "تصویر بردار")],
    "vec_area":         [("8", "sampad", "بردار و مختصات", "مساحت")],
    # ─── مثلث/دایره ───
    "triangle_exists":  [("8", "official", "مثلث", "شرط تشکیل")],
    "triangle_type":    [("8", "official", "مثلث", "نوع مثلث"),
                         ("8", "sampad", "مثلث", "نوع مثلث")],
    "circle_central_to_inscribed": [("9", "sampad", "هندسه و اثبات", "زاویه محاطی")],
    "circle_inscribed_to_central": [("9", "sampad", "هندسه و اثبات", "زاویه مرکزی")],
    "circle_arc":       [("9", "sampad", "هندسه و اثبات", "کمان")],
    "circle_tangent":   [("9", "sampad", "هندسه و اثبات", "زاویه ظلی")],
    "circle_interior":  [("9", "sampad", "هندسه و اثبات", "زاویه داخلی")],
    "circle_exterior":  [("9", "sampad", "هندسه و اثبات", "زاویه خارجی")],
    # ─── توان/جذر/ریشه ───
    "power":            [("7", "official", "توان و جذر", "توان"),
                         ("8", "official", "توان و جذر", "توان"),
                         ("9", "official", "توان و ریشه", "توان")],
    "power_expr":       [("7", "official", "توان و جذر", "عبارت توان‌دار"),
                         ("8", "sampad", "توان و ریشه", "عبارت توان‌دار")],
    "sqrt":             [("7", "official", "توان و جذر", "جذر"),
                         ("8", "official", "توان و جذر", "جذر"),
                         ("9", "official", "توان و ریشه", "ریشه")],
    "nth_root":         [("9", "official", "توان و ریشه", "ریشه nام")],
    # ─── دنباله ───
    "sequence_formula": [("7", "official", "راهبردهای حل مسئله", "الگو"),
                         ("7", "sampad", "راهبردهای حل مسئله", "الگو"),
                         ("8", "sampad", "چندضلعی‌ها", "الگو")],
    "sequence_nth":     [("7", "official", "راهبردهای حل مسئله", "الگو"),
                         ("7", "sampad", "راهبردهای حل مسئله", "الگو")],
    # ─── مختصات ───
    "coords_distance":  [("7", "official", "بردار و مختصات", "فاصلهٔ دو نقطه"),
                         ("8", "official", "بردار و مختصات", "فاصلهٔ دو نقطه")],
    "coords_midpoint":  [("7", "official", "بردار و مختصات", "نقطه میانی"),
                         ("8", "official", "بردار و مختصات", "نقطه میانی")],
    # ─── آمار ───
    "stats_summary":    [("7", "official", "آمار و احتمال", "میانگین"),
                         ("8", "official", "آمار و احتمال", "میانگین"),
                         ("9", "sampad", "آمار پیشرفته", "میانگین")],
    "stats_frequency_table": [("8", "official", "آمار و احتمال", "فراوانی")],
    "percent_change":   [("9", "official", "آمار و احتمال", "درصد")],
    "logarithm":        [("9", "sampad", "معادله و نامعادله", "لگاریتم")],
    # ─── سمپاد مخصوص ───
    "sampad_pattern":   [("7", "sampad", "راهبردهای حل مسئله", "الگو"),
                         ("7", "sampad", "سرآغاز", "ترتیب چهار عمل")],
    "sampad_identity":  [("8", "sampad", "اتحادها و تجزیه", "اتحاد"),
                         ("9", "sampad", "اتحاد و تجزیهٔ پیشرفته", "اتحاد")],
    "sampad_sets":      [("9", "sampad", "مجموعه‌ها", "مجموعه"),
                         ("9", "official", "مجموعه‌ها و احتمال", "مجموعه")],
    "sampad_gcd":       [("7", "sampad", "شمارنده‌ها و اعداد اول", "ب.م.م"),
                         ("8", "sampad", "عددهای اول", "ب.م.م")],
}


def _safe_kb():
    try:
        from backend.knowledge_base import get_kb
        return get_kb()
    except Exception:
        return None


def find_relevant_chapter(kb, action: str, user_grade: str | None = None,
                          user_is_sampad: bool = False) -> dict | None:
    """برای یک action، فصل مرتبط KB را پیدا کن.

    راند ۴۰ — گیت سختِ پایه: اگر user_grade داده شود، فصل پایهٔ دیگر هرگز
    برنمی‌گردد (قبلاً فالبکِ «اولین match» می‌توانست متنِ پایهٔ دیگر را وارد
    پرامپت کند — نشت Context بین پایه‌ها).
    خروجی: dict با grade, kind, chapter_num, chapter_title, concepts, raw_text
    یا None اگر در پایهٔ کاربر پیدا نشد.
    """
    if not kb:
        return None
    candidates = ACTION_TO_CHAPTER.get(action)
    if not candidates:
        return None

    # مرتب‌سازی بر اساس user_grade و is_sampad (اولویت با پایه‌ی کاربر)
    def priority(c):
        g, kind, _, _ = c
        score = 0
        if user_grade and g == user_grade:
            score += 100
        if user_is_sampad and kind == "sampad":
            score += 50
        elif not user_is_sampad and kind == "official":
            score += 30
        return -score  # برای مرتب‌سازی صعودی

    candidates_sorted = sorted(candidates, key=priority)
    for grade, kind, ch_kw, concept_kw in candidates_sorted:
        # راند ۴۰: فیلتر سخت — هیچ فصلی از پایهٔ دیگر وارد نمی‌شود
        if user_grade and grade != user_grade:
            continue
        chapters = kb.chapters(grade, kind)
        for ch in chapters:
            title = (ch.get("title") or "").replace("\u200c", "")
            if ch_kw.replace("\u200c", "") in title:
                # retrieve context
                try:
                    ctx = kb.context_for(
                        grade=grade, kind=kind,
                        chapter_num=ch["num"],
                        topic=concept_kw,
                        max_chars=600,
                    )
                    if ctx.get("chapter"):
                        return {
                            "grade": grade,
                            "kind": kind,
                            "chapter_num": ch["num"],
                            "chapter_title": ch["title"],
                            "concepts": ctx.get("concepts") or [],
                            "prereq_chain": ctx.get("prereq_chain") or [],
                            "raw_text_snippet": ctx.get("raw_text") or "",
                            "matched_concept": concept_kw,
                        }
                except Exception:
                    continue
    return None


def build_solver_kb_block(action: str, params: dict,
                           user_grade: str | None = None,
                           user_is_sampad: bool = False,
                           max_chars: int = 800) -> str:
    """ساخت block «دانش مرتبط از کتاب درسی» برای پرامپت AI solver.

    راند ۴۰: اگر action بدون نگاشت بود ولی «متن سؤال» در params هست، فصل
    همان پایه با جست‌وجوی مفهومی (search_concept با فیلتر سختِ پایه) پیدا
    می‌شود — قبلاً با action="" همیشه "" برمی‌گشت (بلوک مرده).
    خروجی: string فارسی برای اضافه‌شدن به user_prompt.
    اگر KB در دسترس نباشد یا فصل پایه پیدا نشد، "" برمی‌گردد.
    """
    kb = _safe_kb()
    if not kb:
        return ""
    ch = find_relevant_chapter(kb, action, user_grade, user_is_sampad)
    if not ch:
        # راند ۴۰: فالبکِ متنی — فقط در محدودهٔ پایهٔ خود کاربر
        text = str((params or {}).get("text") or "").strip()
        if text and len(text) >= 8 and user_grade:
            try:
                from backend.knowledge_base.retriever import search_concept
                hits = search_concept(kb, text[:200], grade=str(user_grade), max_results=1)
                if hits:
                    top = hits[0]
                    try:
                        ctx = kb.context_for(
                            grade=top["grade"], kind=top["kind"],
                            chapter_num=top["chapter_num"],
                            max_chars=max_chars + 200,
                        )
                        if ctx.get("chapter"):
                            ch = {
                                "grade": top["grade"],
                                "kind": top["kind"],
                                "chapter_num": top["chapter_num"],
                                "chapter_title": top["chapter_title"],
                                "concepts": ctx.get("concepts") or [],
                                "raw_text_snippet": ctx.get("raw_text") or "",
                            }
                    except Exception:
                        ch = None
            except Exception:
                ch = None
    if not ch:
        return ""
    lines = []
    lines.append("─── دانش مرتبط از کتاب درسی (برای حل دقیق) ───")
    lines.append(f"پایهٔ {ch['grade']} ({'سمپاد' if ch['kind'] == 'sampad' else 'رسمی'}) — "
                 f"فصل {ch['chapter_num']}: «{ch['chapter_title']}»")
    if ch.get("concepts"):
        lines.append("مفاهیم مرتبط: " + "، ".join(ch["concepts"][:5]) + ".")
    if ch.get("prereq_chain"):
        lines.append(f"پیش‌نیاز این فصل: فصل‌های {ch['prereq_chain']}.")
    if ch.get("raw_text_snippet"):
        snippet = ch["raw_text_snippet"][:max_chars]
        if len(ch["raw_text_snippet"]) > max_chars:
            snippet += "…"
        lines.append("\nخلاصه‌ای از متن مرتبط:")
        lines.append(snippet)
    lines.append("↑ از این دانش برای حل دقیق استفاده کن. اگر مسئله با این روش حل نمی‌شود، "
                 "روش مناسب را خودت انتخاب کن ولی پاسخ را به زبان فارسی و مرحله‌به‌مرحله بده.")
    return "\n".join(lines)


def build_solver_kb_meta(action: str, params: dict,
                          user_grade: str | None = None,
                          user_is_sampad: bool = False) -> dict:
    """Metadata کوتاه برای plan-guided (نمایش در فرانت‌اند).

    خروجی: dict با grade, kind, chapter_num, chapter_title, matched_concept — یا {}.
    raw_text در این خروجی نیست (فرانت‌اند نیاز ندارد متن کامل را ببیند).
    """
    kb = _safe_kb()
    if not kb:
        return {}
    ch = find_relevant_chapter(kb, action, user_grade, user_is_sampad)
    if not ch:
        return {}
    return {
        "grade": ch["grade"],
        "kind": ch["kind"],
        "chapter_num": ch["chapter_num"],
        "chapter_title": ch["chapter_title"],
        "matched_concept": ch["matched_concept"],
        "concepts": ch.get("concepts") or [],
        "prereq_chain": ch.get("prereq_chain") or [],
    }


def get_user_grade_and_sampad(user_id: int | None) -> tuple[str | None, bool]:
    """خواندن grade و is_sampad از پروفایل کاربر. اگر نبود یا خطا، (None, False)."""
    if not user_id or user_id <= 0:
        return None, False
    try:
        from backend.user_state import get_user_profile
        prof = get_user_profile(user_id) or {}
        return prof.get("grade"), bool(prof.get("is_sampad"))
    except Exception:
        return None, False
