# -*- coding: utf-8 -*-
"""راند ۴۱ — نقشهٔ کتاب‌محور (Textbook-Driven Content Map)
=====================================================================
منبع نهایی محتوا = خودِ کتاب‌های درسی (۶ PDF بارگذاری‌شدهٔ کاربر):
    g{7,8,9}_{official,sampad}.json  ← استخراج مستقیم از PDF (راند ۳۰)

این ماژول سه کار می‌کند:
  ۱) «شناسهٔ پایدار معنایی» برای هر گرهٔ محتوا (علاوه بر شناسهٔ فصل‌محور راند ۴۰):

        grade8.math                                  ← درس (Subject)
        grade8.math.algebra                          ← فصل (Chapter)
        grade8.math.algebra.linear_equation          ← مبحث (Topic)
        grade8.math.algebra.l3                       ← درسِ یادگیری (Lesson)
        grade8.math.sampad.topic905.powers_roots     ← مبحث سمپاد (بانک ۹۰۱+)

  ۲) «هم‌ترازی با کتاب»: برای هر فصلِ محتوای یادگیری، فصل متناظر کتاب
     (شماره/عنوان/بازهٔ صفحه/عنوان درس‌ها) با جدول تطبیق «منحنی‌شده» —
     هیچ تطبیقی در زمان اجرا حدس زده نمی‌شود؛ ناهم‌ترازی صادقانه گزارش می‌شود.

  ۳) «جزئیات مبحث» برای AI و UI: تعریف‌ها/اصول/مثال‌ها/تمرین‌ها/پیش‌نیازها
     فقط از محتوای «همان پایه» — قانون سختِ جداسازی پایه‌ها.

منابع ساخت (بدون حدس):
  • backend.textbook_content          → فصل/درس/بخش/اصل/مثال/تمرین (رسمی)
  • backend.learning_content.sampad_g*_book → یونیت‌های سمپاد (bookRef صفحه)
  • backend.knowledge_base.data       → ساختار واقعی PDF هر ۶ کتاب
  • backend.knowledge_base.chapter_manifest → مفاهیم/پیش‌نیاز فصل‌ها
  • عنوان مبحث‌ها: بانک سؤال (۱-۱۱) + TOPIC_TITLES (۱۲-۲۳) + بانک سمپاد (۹۰۱+)
"""
from __future__ import annotations

import json
import re
from functools import lru_cache
from pathlib import Path

_KB_DIR = Path(__file__).resolve().parent / "knowledge_base" / "data"

GRADE_TITLES = {"7": "پایهٔ هفتم", "8": "پایهٔ هشتم", "9": "پایهٔ نهم"}

# ═════════════════════════════ اسلاگ فصل‌ها ═════════════════════════════
# منبع: عناوین واقعی فصل‌های کتاب (KB داده‌شده در راند ۳۰ + محتوای یادگیری راند ۷)

CHAPTER_SLUGS = {
    "7": {1: "problem_solving", 2: "integers", 3: "algebra", 4: "geometry",
          5: "primes", 6: "volume_surface", 7: "powers_roots",
          8: "vectors_coords", 9: "statistics_probability"},
    "8": {1: "rational_numbers", 2: "primes", 3: "polygons", 4: "algebra",
          5: "vectors_coords", 6: "triangles", 7: "powers_roots",
          8: "statistics_probability", 9: "circle"},
    "9": {1: "sets", 2: "real_numbers", 3: "reasoning_geometry",
          4: "powers_radicals", 5: "algebra", 6: "linear_equations",
          7: "rational_expressions", 8: "volume_surface"},
}

# فصل‌های کتاب سمپاد (۰=سرآغاز) — منبع: SAMPAD_CHAPTERS + PDF سمپاد
SAMPAD_CHAPTER_SLUGS = {
    "7": {0: "primer", 1: "problem_solving", 2: "integers", 3: "algebra",
          4: "geometry", 5: "primes", 6: "volume_surface", 7: "powers_roots",
          8: "vectors_coords", 9: "statistics_probability"},
    "8": {0: "primer", 1: "rational_numbers", 2: "primes", 3: "polygons",
          4: "factoring", 5: "powers_roots", 6: "deductive_geometry",
          7: "triangles", 8: "statistics_probability"},
    "9": {0: "primer", 1: "sets", 2: "advanced_factoring", 3: "function",
          4: "probability", 5: "geometry_proof", 6: "equations_inequalities",
          7: "volume_surface", 8: "advanced_statistics"},
}

# ═════════════════════════ اسلاگ مبحث‌ها ═════════════════════════
# منبع: onvan بانک‌های سؤال (data/question1+2.json) و TOPIC_TITLES (question_gen)

TOPIC_SLUGS = {
    1: "fractions_rational", 2: "linear_quadratic_equations",
    3: "factoring_identities", 4: "pythagoras", 5: "powers_roots",
    6: "statistics_probability", 7: "geometry_circles",
    8: "vectors_coordinates", 9: "algebra_equations",
    10: "triangle_congruence", 11: "roots_extraction", 12: "ratio_percent",
    13: "patterns_sequences", 14: "perimeter_area", 15: "surface_volume",
    16: "parallel_angles", 17: "similarity_scale", 18: "scientific_notation",
    19: "coordinates_line", 20: "problem_solving", 21: "geometry_intro",
    22: "geometry_core", 23: "geometry_advanced",
    24: "sets", 25: "rational_expressions", 26: "primes",
}

# مبحث‌های سمپاد (۹۰۱+) — منبع: عنوان‌های بانک data/questionbank/extra_sampad.json
# مقدار = (پایهٔ اعلام‌شده در عنوان، شمارهٔ فصل اعلام‌شده، اسلاگ معنایی)
SAMPAD_TOPICS = {
    901: ("7", 1, "problem_solving"), 902: ("7", 5, "primes"),
    903: ("7", 4, "geometry_reasoning"), 904: ("8", 4, "algebra_equations"),
    905: ("8", 7, "powers_roots"), 906: ("8", 6, "triangles"),
    907: ("9", 1, "sets"), 908: ("9", 5, "algebra_expressions"),
    909: ("9", 0, "function_probability_bonus"), 910: ("7", 0, "primer_operations"),
    911: ("7", 2, "integers"), 912: ("7", 3, "algebra_equations_appendix"),
    913: ("7", 6, "volume_surface"), 914: ("7", 7, "powers_roots"),
    915: ("7", 8, "vectors_coords"), 916: ("7", 9, "statistics_probability"),
    920: ("8", 1, "rational_integer_numbers"), 921: ("8", 2, "primes"),
    922: ("8", 3, "polygons"), 923: ("8", 5, "vectors_coords"),
    924: ("8", 8, "statistics_probability"), 925: ("8", 9, "circle"),
    930: ("9", 2, "real_numbers"), 931: ("9", 5, "geometry_proof"),
    932: ("9", 4, "powers_roots"), 933: ("9", 6, "linear_equations"),
    934: ("9", 7, "rational_expressions"), 935: ("9", 8, "volume_surface"),
}

# ═══════════════════ هم‌ترازی محتوای یادگیری ↔ کتاب ═══════════════════
# فصلِ محتوای یادگیری (متن‌کلید) → شمارهٔ فصل کتاب PDF (رسمی).
# منبع جدول: مقایسهٔ دستی عناوین واقعی (KB راند ۳۰) — بدون حدس زمان‌اجرای.
# فصلِ بدون مقدار = «مکمل» (در کتاب فصل مستقل ندارد) — صادقانه گزارش می‌شود.
BOOK_MATCH = {
    ("7", "official"): {1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9},
    # کتاب رسمی هشتم ۸ فصل دارد؛ «دایره» (فصل ۹ محتوای یادگیری) مکمل است.
    ("8", "official"): {1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8},
    # نهم: ترتیب کتاب رسمی (مجموعه/حقیقی/توان/جبری/گویا/حجم/آمار/هندسه)
    # با محتوای یادگیری فرق دارد؛ نگاشت صریح است و فصل ۷ کتاب (آمار)
    # در محتوای یادگیری فصل مستقل ندارد — در bookOutline دیده می‌شود.
    ("9", "official"): {1: 1, 2: 2, 3: 8, 4: 3, 5: 4, 6: 5, 7: 5, 8: 6},
}

_LESSON_TITLE_RE = re.compile(
    r"درس\s+(?:[۰-۹0-9]+|اول|دوم|سوم|چهارم|پنجم|ششم|هفتم|هشتم|نهم|دهم)\s*[:：]\s*([^\n.]{3,70})"
)


def normalize_fa(text: str) -> str:
    """یکسان‌سازی نویسه‌های فارسی برای مقایسهٔ عناوین (بدون تغییر محتوا)."""
    t = str(text or "")
    t = t.replace("\u200c", " ").replace("ي", "ی").replace("ك", "ک")
    t = t.replace("ٔ", "").replace("ً", "").replace("ٍ", "").replace("ٌ", "")
    t = re.sub(r"\s+", " ", t).strip()
    return t


# ═══════════════════════ ساختار واقعی کتاب (PDF) ═══════════════════════

@lru_cache(maxsize=16)
def book_outline(grade: str, kind: str) -> list[dict]:
    """فصل‌بندی واقعی کتاب از روی PDF استخراج‌شده (KB راند ۳۰).

    خروجی: [{num, title, pages: [s, e], bookLessons: [عنوان درس‌ها]}]
    برای هر پایه فقط کتابِ همان پایه خوانده می‌شود (جداسازی مطلق).
    """
    g, k = str(grade), str(kind)
    if g not in ("7", "8", "9") or k not in ("official", "sampad"):
        return []
    path = _KB_DIR / f"g{g}_{k}.json"
    if not path.is_file():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return []
    out = []
    for ch in data.get("chapters") or []:
        num = ch.get("num")
        if num is None:
            continue
        raw = str(ch.get("raw_text") or "")
        snippets = " ".join(str(s.get("snippet") or "")
                            for s in (ch.get("subtopics") or []))
        # عنوان درس‌ها: از خطوط فهرست («درس دوم: ...») — فقط توصیفی
        found: list[str] = []
        for m in _LESSON_TITLE_RE.finditer(raw[:6000] + " " + snippets[:6000]):
            title = normalize_fa(m.group(1)).strip(" .…-")
            if title and title not in found:
                found.append(title)
            if len(found) >= 12:
                break
        out.append({
            "num": int(num),
            "title": ch.get("title") or "",
            "pages": [ch.get("page_start"), ch.get("page_end")],
            "bookLessons": found,
        })
    out.sort(key=lambda c: c["num"])
    return out


@lru_cache(maxsize=64)
def chapter_book_info(grade: str, ch_num: int, kind: str = "official") -> dict:
    """اطلاعات کتابِ متناظر یک فصلِ محتوای یادگیری (+ وضعیت هم‌ترازی صادقانه)."""
    g, k = str(grade), str(kind)
    outline = book_outline(g, k)
    if not outline:
        return {}
    if k == "sampad":
        # سمپاد: شمارهٔ فصل محتوای سمپاد با شمارهٔ فصل کتاب یکی است (۰=سرآغاز)
        book_ch = ch_num
    else:
        book_ch = (BOOK_MATCH.get((g, "official")) or {}).get(int(ch_num))
    if book_ch is None:
        return {"match": "supplement", "note": "این فصل مکمل است و در کتاب فصل مستقل ندارد."}
    for c in outline:
        if c["num"] == int(book_ch):
            info = {
                "match": "aligned",
                "bookChapter": c["num"],
                "bookTitle": c["title"],
                "bookPages": c["pages"],
                "bookLessons": c["bookLessons"],
            }
            return info
    return {"match": "unknown"}


# ═══════════════════════ شناسه‌های پایدار معنایی ═══════════════════════

def semantic_chapter_id(grade: str, ch_num: int, is_sampad: bool = False) -> str:
    g = str(grade)
    if is_sampad:
        slug = (SAMPAD_CHAPTER_SLUGS.get(g) or {}).get(int(ch_num))
        if slug:
            return f"grade{g}.math.sampad.ch{int(ch_num)}.{slug}"
        return f"grade{g}.math.sampad.ch{int(ch_num)}"
    slug = (CHAPTER_SLUGS.get(g) or {}).get(int(ch_num)) or f"ch{int(ch_num)}"
    return f"grade{g}.math.{slug}"


def semantic_topic_id(grade: str, ch_num: int, topic_id: int) -> str:
    """grade8.math.algebra.linear_equation — مبحثِ درون فصلِ همان پایه."""
    g = str(grade)
    ch_slug = (CHAPTER_SLUGS.get(g) or {}).get(int(ch_num)) or f"ch{int(ch_num)}"
    t_slug = TOPIC_SLUGS.get(int(topic_id)) or f"topic{int(topic_id)}"
    return f"grade{g}.math.{ch_slug}.{t_slug}"


def semantic_sampad_topic_id(grade: str, topic_id: int) -> str | None:
    g = str(grade)
    declared = SAMPAD_TOPICS.get(int(topic_id))
    if not declared or declared[0] != g:
        return None
    return f"grade{g}.math.sampad.topic{int(topic_id)}.{declared[2]}"


def semantic_lesson_id(grade: str, ch_num: int, lesson_num: int,
                       is_sampad: bool = False) -> str:
    return f"{semantic_chapter_id(grade, ch_num, is_sampad)}.l{int(lesson_num)}"


# ═══════════════════════ عنوان مبحث‌ها (بدون حدس) ═══════════════════════

@lru_cache(maxsize=1)
def topic_titles() -> dict[int, str]:
    """عنوان فارسی مبحث‌ها از بانک‌های سؤال (۱-۱۱) + TOPIC_TITLES (۱۲-۲۳)."""
    titles: dict[int, str] = {}
    try:
        from backend.question_gen import TOPIC_TITLES as _TT
        for tid, title in (_TT or {}).items():
            titles[int(tid)] = title
    except Exception:
        pass
    try:
        import sys as _sys
        sys_path = str(Path(__file__).resolve().parent.parent)
        if _sys.path[0] != sys_path:
            _sys.path.insert(0, sys_path)
        raw1 = (_KB_DIR.parent.parent.parent / "data" / "question1.json").read_text(encoding="utf-8")
        import json as _json
        try:
            d1 = _json.loads(raw1)
        except Exception:
            d1 = _json.loads(re.sub(r"\}\s*\n\s*\]\s*\n\}\s*\n,\s*\n", "},\n    ", raw1))
        for t in d1.get("mabahith", []):
            tid, title = int(t["id"]), (t.get("onvan") or "")
            if tid not in titles and title:
                titles[tid] = title
    except Exception:
        pass
    return titles


def topic_title(topic_id: int) -> str:
    return topic_titles().get(int(topic_id)) or f"مبحث {topic_id}"


# ═══════════════════ زنجیرهٔ پیش‌نیاز (Prerequisite) ═══════════════════

def chapter_prereq_ids(grade: str, ch_num: int, is_sampad: bool = False) -> list[str]:
    """پیش‌نیاز فصل از manifest (گراف واقعی کتاب) — شناسهٔ معنایی."""
    g = str(grade)
    try:
        from backend.knowledge_base.chapter_manifest import get_chapters
        chs = get_chapters(g, "sampad" if is_sampad else "official") or []
        for ch in chs:
            if int(ch.get("num") or -1) == int(ch_num):
                out = []
                for p in ch.get("prereq") or []:
                    try:
                        out.append(semantic_chapter_id(g, int(p), is_sampad))
                    except (TypeError, ValueError):
                        continue
                return out
    except Exception:
        pass
    return []


def lesson_prereq_ids(grade: str, ch_num: int, lesson_num: int,
                      is_sampad: bool = False) -> list[str]:
    """پیش‌نیاز درس: درس قبلیِ همان فصل + (برای درس اول) پیش‌نیاز فصل."""
    out: list[str] = []
    if int(lesson_num) > 1:
        out.append(semantic_lesson_id(grade, ch_num, int(lesson_num) - 1, is_sampad))
    else:
        out.extend(chapter_prereq_ids(grade, ch_num, is_sampad))
    return out


# ═══════════════════════ جزئیات گره (Topic Detail) ═══════════════════════

_ID_RE = re.compile(r"^grade([789])\.math(?:\.(sampad))?(.*)$")


def parse_stable_id(stable_id: str) -> dict | None:
    """تجزیهٔ امن شناسهٔ پایدار — بدون هیچ مسیر بین‌پایه‌ای."""
    m = _ID_RE.match(str(stable_id or "").strip())
    if not m:
        return None
    return {
        "grade": m.group(1),
        "sampad": bool(m.group(2)),
        "rest": m.group(3).strip("."),
    }


def _lesson_public(les: dict) -> dict:
    """نمای عمومی یک درسِ یادگیری (همهٔ محتوای آموزشی همان درس)."""
    return {
        "id": les.get("id") or "",
        "num": les.get("num"),
        "title": les.get("title") or "",
        "summary": les.get("summary") or "",
        "objectives": les.get("objectives") or [],
        "sections": [
            {"heading": s.get("heading") or "", "body": s.get("body") or ""}
            for s in (les.get("sections") or []) if isinstance(s, dict)
        ],
        "formulas": [
            {"title": f.get("title") or "", "latex": f.get("latex") or ""}
            for f in (les.get("formulas") or []) if isinstance(f, dict)
        ],
        "examples": [
            {"q": e.get("q") or "", "steps": e.get("steps") or [],
             "answer": e.get("answer") or "", "note": e.get("note") or ""}
            for e in (les.get("examples") or []) if isinstance(e, dict)
        ],
        "mistakes": [str(m) for m in (les.get("mistakes") or [])],
        "exercises": [
            {"type": e.get("type") or "mcq", "q": e.get("q") or "",
             "options": e.get("options") or [], "answer": e.get("answer") or "",
             "hint": e.get("hint") or "", "explain": e.get("explain") or "",
             "difficulty": e.get("difficulty") or ""}
            for e in (les.get("exercises") or []) if isinstance(e, dict)
        ],
        "counts": {
            "sections": len(les.get("sections") or []),
            "formulas": len(les.get("formulas") or []),
            "examples": len(les.get("examples") or []),
            "exercises": len(les.get("exercises") or []),
        },
    }


def topic_detail(grade: str, stable_id: str, is_sampad: bool = False) -> dict:
    """جزئیات کامل یک گرهٔ محتوا — فقط از محتوای «همان پایه».

    گره‌های پشتیبانی‌شده:
      grade{g}.math                     → نمای کل درس
      grade{g}.math.{chslug}            → فصل (topics + درس‌ها + کتاب + پیش‌نیاز)
      grade{g}.math.{chslug}.l{n}       → درس کامل (بخش/اصل/مثال/تمرین)
      grade{g}.math.{chslug}.{tslug}    → مبحث (تعریف/ابزار/کتاب/پیش‌نیاز)
      grade{g}.math.sampad.topic{tid}.* → مبحث سمپاد از بانک ۹۰۱+
    خطاها همیشه دوست‌داشتنی است و هیچ محتوایی از پایهٔ دیگر برنمی‌گردد.
    """
    g = str(grade)
    parsed = parse_stable_id(stable_id)
    if not parsed:
        return {"ok": False, "error": "شناسهٔ محتوا معتبر نیست."}
    if parsed["grade"] != g:
        return {"ok": False,
                "error": "این محتوا مال پایهٔ تو نیست — فقط محتوای پایهٔ خودت در دسترس است."}
    if parsed["sampad"] and not is_sampad:
        return {"ok": False,
                "error": "محتوای سمپاد فقط برای دانش‌آموزان سمپاد فعال است."}

    # ── نمای کل درس (Subject) ──
    rest = (parsed["rest"] or "").strip(".")
    if not rest:
        from backend.textbook_content import get_book
        book = get_book(g) or {}
        chs = []
        for ch in book.get("chapters") or []:
            chs.append({
                "stableId": semantic_chapter_id(g, ch["num"]),
                "num": ch.get("num"),
                "title": ch.get("title") or "",
                "lessonCount": len(ch.get("lessons") or []),
            })
        return {"ok": True, "kind": "subject", "grade": g,
                "title": f"ریاضی {GRADE_TITLES.get(g, '')}",
                "chapters": chs,
                "bookOutline": book_outline(g, "official")}

    parts = [p for p in rest.split(".") if p]

    # ── مبحث سمپاد ──
    if parsed["sampad"]:
        m = re.match(r"^topic(\d+)", parts[0] if parts else "")
        if not m:
            return {"ok": False, "error": "شناسهٔ مبحث سمپاد معتبر نیست."}
        tid = int(m.group(1))
        declared = SAMPAD_TOPICS.get(tid)
        bank = _sampad_bank_topics().get(tid)
        if not declared or declared[0] != g:
            return {"ok": False,
                    "error": "این مبحث سمپاد به پایهٔ تو تعلق ندارد."}
        # هم‌ترازی با کتاب سمپاد: با تطبیق عنوان (شمارهٔ بانک قابل‌اتکا نیست)
        book_info = sampad_topic_book_info(g, tid)
        # پیش‌نیاز از فصلِ هم‌ترازشده (وگرنه بدون پیش‌نیاز — بدون حدس)
        prereq: list[str] = []
        if book_info.get("match") in ("aligned", "partial"):
            prereq = chapter_prereq_ids(g, int(book_info["bookChapter"]), is_sampad=True)
        # یونیت سمپاد: با تطبیق عنوانِ مبحث (شمارهٔ فصلِ یونیت‌ها با کتاب یکی نیست)
        unit = _sampad_unit_by_title(g, (bank or {}).get("title") or "")
        return {
            "ok": True, "kind": "sampad_topic", "grade": g,
            "topicId": tid,
            "stableId": semantic_sampad_topic_id(g, tid),
            "title": sampad_topic_title(tid),
            "declaredChapter": (bank or {}).get("chapter", declared[1]),
            "unit": unit,
            "book": book_info,
            "prerequisite": prereq,
        }

    ch_slug = parts[0] if parts else ""
    ch_num = _chapter_num_by_slug(g, ch_slug, is_sampad=False)
    if ch_num is None:
        return {"ok": False, "error": "فصل موردنظر در این پایه پیدا نشد."}

    from backend.textbook_content import get_book
    book = get_book(g) or {}
    ch = next((c for c in book.get("chapters") or []
               if int(c.get("num") or -1) == int(ch_num)), None)
    if ch is None:
        return {"ok": False, "error": "فصل موردنظر در این پایه پیدا نشد."}

    # ── درسِ یادگیری (l{n}) ──
    if len(parts) >= 2 and re.match(r"^l\d+$", parts[1]):
        ln = int(parts[1][1:])
        les = next((x for x in ch.get("lessons") or []
                    if int(x.get("num") or -1) == ln), None)
        if les is None:
            return {"ok": False, "error": "درس موردنظر در این فصل پیدا نشد."}
        node = _lesson_public(les)
        node.update({
            "ok": True, "kind": "lesson", "grade": g,
            "stableId": semantic_lesson_id(g, ch_num, ln),
            "chapter": {"num": ch_num, "title": ch.get("title") or ""},
            "book": chapter_book_info(g, ch_num),
            "prerequisite": lesson_prereq_ids(g, ch_num, ln),
        })
        return node

    # ── مبحث (topic slug) ──
    if len(parts) >= 2:
        slug = parts[1]
        tid = _topic_id_by_slug(slug)
        chapter_topic_ids = sorted(set(ch.get("topicIds") or []))
        if tid is None or tid not in chapter_topic_ids:
            return {"ok": False,
                    "error": "این مبحث به این فصل تعلق ندارد (بدون حدس)."}
        tools = []
        try:
            from backend.topic_teacher import SOLVER_MODULES
            for mod in SOLVER_MODULES:
                if tid in set(mod.get("quizTopicIds") or []) and g in (mod.get("grades") or []):
                    tools.append({"toolId": mod.get("id"), "title": mod.get("title") or ""})
        except Exception:
            tools = []
        lessons_preview = [
            {"stableId": semantic_lesson_id(g, ch_num, int(l.get("num") or i)),
             "title": l.get("title") or ""}
            for i, l in enumerate(ch.get("lessons") or [], start=1)
            if int(l.get("num") or i) <= 6
        ]
        return {
            "ok": True, "kind": "topic", "grade": g,
            "topicId": tid,
            "stableId": semantic_topic_id(g, ch_num, tid),
            "title": topic_title(tid),
            "chapter": {"num": ch_num, "title": ch.get("title") or "",
                        "stableId": semantic_chapter_id(g, ch_num)},
            "concepts": (ch.get("concepts") or [])[:12],
            "prerequisite": chapter_prereq_ids(g, ch_num),
            "book": chapter_book_info(g, ch_num),
            "tools": tools,
            "lessonCount": len(ch.get("lessons") or []),
            "lessonsPreview": lessons_preview,
        }

    # ── فصل ──
    topics = []
    for tid in sorted(set(ch.get("topicIds") or [])):
        topics.append({
            "topicId": tid,
            "title": topic_title(tid),
            "stableId": semantic_topic_id(g, ch_num, tid),
        })
    lessons = []
    for i, l in enumerate(ch.get("lessons") or [], start=1):
        ln = int(l.get("num") or i)
        lessons.append({
            "stableId": semantic_lesson_id(g, ch_num, ln),
            "num": ln,
            "title": l.get("title") or "",
            "counts": {
                "sections": len(l.get("sections") or []),
                "formulas": len(l.get("formulas") or []),
                "examples": len(l.get("examples") or []),
                "exercises": len(l.get("exercises") or []),
            },
        })
    return {
        "ok": True, "kind": "chapter", "grade": g,
        "stableId": semantic_chapter_id(g, ch_num),
        "num": ch_num, "title": ch.get("title") or "",
        "intro": ch.get("intro") or "",
        "concepts": ch.get("concepts") or [],
        "prerequisite": chapter_prereq_ids(g, ch_num),
        "book": chapter_book_info(g, ch_num),
        "topics": topics,
        "lessonCount": len(lessons),
        "lessons": lessons[:40],
    }


def _chapter_num_by_slug(grade: str, slug: str, is_sampad: bool = False) -> int | None:
    table = (SAMPAD_CHAPTER_SLUGS if is_sampad else CHAPTER_SLUGS).get(str(grade)) or {}
    for num, s in table.items():
        if s == slug:
            return int(num)
    m = re.match(r"^ch(\d+)$", str(slug or ""))
    return int(m.group(1)) if m else None


def _topic_id_by_slug(slug: str) -> int | None:
    for tid, s in TOPIC_SLUGS.items():
        if s == slug:
            return tid
    m = re.match(r"^topic(\d+)$", str(slug or ""))
    return int(m.group(1)) if m else None


@lru_cache(maxsize=1)
def _sampad_bank_topics() -> dict[int, dict]:
    """مبحث‌های سمپاد از خود بانک (۹۰۱+) — پایه/فصل اعلام‌شده/عنوان واقعی."""
    path = Path(__file__).resolve().parent.parent / "data" / "questionbank" / "extra_sampad.json"
    out: dict[int, dict] = {}
    try:
        raw = path.read_text(encoding="utf-8")
        import json as _json
        try:
            d = _json.loads(raw)
        except Exception:
            d = _json.loads(re.sub(r"\}\s*\n\s*\]\s*\n\}\s*\n,\s*\n", "},\n    ", raw))
        for t in d.get("mabahith", []):
            tid = int(t["id"])
            title = str(t.get("onvan") or "")
            m = re.search(
                r"سمپاد\s*(هفتم|هشتم|نهم)\s*[—\-–]*\s*"
                r"(?:فصل\s*(صفر|\d+|اول|دوم|سوم|چهارم|پنجم|ششم|هفتم|هشتم|نهم|دهم)\s*[:：]?\s*)?"
                r"(.*)$", title)
            if not m:
                continue
            g = {"هفتم": "7", "هشتم": "8", "نهم": "9"}.get(m.group(1), "")
            _word_ch = {"صفر": 0, "اول": 1, "دوم": 2, "سوم": 3, "چهارم": 4,
                        "پنجم": 5, "ششم": 6, "هفتم": 7, "هشتم": 8,
                        "نهم": 9, "دهم": 10}
            raw_ch = m.group(2)
            if raw_ch is None:
                ch = None          # بونوس/بدون فصل — صادقانه None
            elif raw_ch in _word_ch:
                ch = _word_ch[raw_ch]
            else:
                ch = int(raw_ch)
            topic_title_fa = (m.group(3) or "").strip(" —-") or title
            out[tid] = {"grade": g, "chapter": ch, "title": topic_title_fa, "rawTitle": title}
    except Exception:
        return out
    return out


def sampad_topic_title(topic_id: int) -> str:
    info = _sampad_bank_topics().get(int(topic_id))
    return (info or {}).get("title") or f"مبحث سمپاد {topic_id}"


_STOPWORDS = {"و", "در", "های", "به", "از", "با"}


def _title_tokens(text: str) -> set[str]:
    return {t for t in normalize_fa(text).split(" ") if len(t) > 2 and t not in _STOPWORDS}


def sampad_topic_book_info(grade: str, topic_id: int) -> dict:
    """هم‌ترازی مبحث سمپاد با کتاب سمپادِ همان پایه — بر اساس تطبیق عنوان.

    شمارهٔ فصلِ اعلام‌شده در بانک (راند ۲۴) با فصل‌بندی واقعی کتاب سمپاد
    یکی نیست؛ پس هم‌ترازی فقط با تطبیق عنوان انجام می‌شود و در نبودِ تطابق
    معتبر، صادقانه گزارش می‌شود (بدون حدس و بدون محتوای بین‌پایه‌ای).
    """
    info = _sampad_bank_topics().get(int(topic_id))
    if not info or info.get("grade") != str(grade):
        return {}
    declared_ch = info.get("chapter")
    toks = _title_tokens(info.get("title") or "")
    best, best_score = None, 0
    for ch in book_outline(str(grade), "sampad"):
        btoks = _title_tokens(ch.get("title") or "")
        score = len(toks & btoks)
        if score > best_score:
            best, best_score = ch, score
    if best is None or best_score == 0:
        return {"match": "unmatched", "declaredChapter": declared_ch,
                "note": "شمارهٔ فصلِ اعلام‌شده با فصل‌بندی واقعی کتاب سمپاد یکی نیست — هم‌ترازی عنوان یافت نشد."}
    return {
        "match": "aligned" if best_score >= 2 else "partial",
        "matchedBy": "title",
        "bookChapter": best["num"],
        "bookTitle": best["title"],
        "bookPages": best["pages"],
        "bookLessons": best["bookLessons"],
        "declaredChapter": declared_ch,
    }


@lru_cache(maxsize=32)
def _sampad_unit_by_title(grade: str, topic_title: str) -> dict | None:
    """یونیت سمپادِ متناظر مبحث — فقط با تطبیق عنوان (بدون حدس شمارهٔ فصل).

    یونیت‌های راند ۲۵ با شماره‌گذاری سبکِ کتاب رسمی ساخته شده‌اند که با
    فصل‌بندی واقعی کتاب سمپاد یکی نیست؛ پس تطبیق فقط عنوان‌به‌عنوان است و
    در نبودِ تطابق معتبر، None برمی‌گردد (صادقانه — نه محتوای نامرتبط).
    """
    if not str(topic_title or "").strip():
        return None
    try:
        import importlib.util
        path = Path(__file__).resolve().parent / "learning_content" / f"sampad_g{grade}_book.py"
        if not path.is_file():
            return None
        spec = importlib.util.spec_from_file_location(f"sampad_book_g{grade}", path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        toks = _title_tokens(topic_title)
        best, best_score = None, 0
        for unit in getattr(mod, "UNITS_BOOK", []) or []:
            u_title = re.sub(r"^فصل\s*\S+\s*[—\-–]\s*", "", str(unit.get("title") or ""))
            score = len(toks & _title_tokens(u_title))
            if score > best_score:
                best, best_score = unit, score
        if best is None or best_score == 0:
            return None
        return {
            "id": best.get("id") or "",
            "title": best.get("title") or "",
            "subtitle": best.get("subtitle") or "",
            "bookRef": best.get("bookRef") or {},
            "lessonCount": len(best.get("lessons") or []),
            "lessonTitles": [l.get("title") or "" for l in (best.get("lessons") or [])][:20],
            "matchedBy": "title",
        }
    except Exception:
        return None
