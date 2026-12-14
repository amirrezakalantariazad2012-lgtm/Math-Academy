# -*- coding: utf-8 -*-
"""راند ۴۰ — نقشهٔ محتوایی پایدار (Stable Content Map)
=====================================================================
سلسله‌مراتب رسمی محتوا بر پایهٔ کتاب‌های درسی:

    Grade → Subject → Chapter → Topic → Subtopic(Lesson) → Tool

هر گره یک «شناسهٔ پایدار» دارد تا AI دقیقاً بفهمد سؤال به کدام بخش کتاب
تعلق دارد و Context Mixing بین پایه‌ها رخ ندهد:

    grade8.math.ch3              ← فصل ۳ ریاضی پایهٔ هشتم
    grade8.math.ch3.algebra      ← مبحث جبر در همان فصل (ابزار/تاپیک)
    grade8.math.ch3.algebra.l2   ← درس/زیرمبحث دوم
    grade8.math.ch3.algebra.tool.quadratic  ← ابزار معین

منابع ساخت (بدون حدس):
  • textbook_content.get_book(grade)   → فصل‌ها + درس‌ها (ساختار کتاب)
  • knowledge_base.chapter_manifest    → مفاهیم/پیش‌نیاز هر فصل
  • topic_teacher.SOLVER_MODULES       → ابزارها و اتصال topicId
قانون سخت: هیچ محتوایی از پایهٔ دیگر وارد نقشهٔ یک پایه نمی‌شود.
"""
from __future__ import annotations

from typing import Any

SUBJECT = {"id": "math", "title": "ریاضی"}

# اتصال فصل کتاب → مفاهیم/پیش‌نیاز از manifest (برای Definition/Prerequisite)
_MANIFEST_INDEX: dict[tuple[str, int], dict] = {}


def _manifest_for(grade: str) -> dict[int, dict]:
    global _MANIFEST_INDEX
    if not _MANIFEST_INDEX:
        try:
            from backend.knowledge_base.chapter_manifest import OFFICIAL_CHAPTERS
            for key, chapters in OFFICIAL_CHAPTERS.items():
                g = str(key).split("_", 1)[0]
                for ch in chapters:
                    _MANIFEST_INDEX[(g, int(ch.get("num") or 0))] = ch
        except Exception:
            _MANIFEST_INDEX = {}
    out = {}
    for (g, num), ch in _MANIFEST_INDEX.items():
        if g == grade:
            out[num] = ch
    return out


def stable_chapter_id(grade: str, ch_num: int) -> str:
    return f"grade{grade}.math.ch{ch_num}"


def slugify(text: str) -> str:
    """اسلاگ انگلیسی امن برای شناسهٔ پایدار (از کاراکترهای مجاز id)."""
    ok = []
    for ch in str(text or "").lower():
        if ch.isascii() and (ch.isalnum() or ch in "_-"):
            ok.append(ch)
        elif ok and ok[-1] != "_":
            ok.append("_")
    slug = "".join(ok).strip("_")
    return slug or "topic"


def build_content_map(grade: str, is_sampad: bool = False) -> dict:
    """نقشهٔ کامل Grade→Subject→Chapter→Topic→Subtopic→Tool برای «یک» پایه.

    راند ۴۱: هر گره علاوه بر شناسهٔ فصل‌محور، شناسهٔ معنایی (semanticId)،
    هم‌ترازی کتاب (book) و مبحث‌های درجه‌یک (topics) دارد — همه از
    textbook_map (کتاب‌های واقعی) بدون هیچ محتوای بین‌پایه‌ای.
    """
    grade = str(grade)
    if grade not in ("7", "8", "9"):
        grade = "8"
    manifest = _manifest_for(grade)

    # ── فصل‌های کتاب همان پایه (تنها منبع فصل‌بندی) ──
    chapters_raw: list[dict] = []
    try:
        from backend.textbook_content import get_book as tb_get_book
        book = tb_get_book(grade) or {}
        chapters_raw = list(book.get("chapters") or [])
    except Exception:
        chapters_raw = []

    # ── ابزارها (SOLVER_MODULES) با اتصال topicId ──
    modules: list[dict] = []
    try:
        from backend.topic_teacher import SOLVER_MODULES
        modules = [m for m in SOLVER_MODULES
                   if grade in (m.get("grades") or [])
                   and (is_sampad or not m.get("sampad"))]
    except Exception:
        modules = []

    from backend.textbook_map import (
        book_outline,
        chapter_book_info,
        semantic_chapter_id,
        semantic_lesson_id,
        semantic_topic_id,
        topic_title,
    )

    used_module_ids: set[str] = set()
    chapters_out: list[dict] = []
    for ch_i, ch in enumerate(chapters_raw, start=1):
        ch_num = int(ch.get("num") or ch_i)
        ch_tids = set(ch.get("topicIds") or [])
        man = manifest.get(ch_num) or {}
        base_id = stable_chapter_id(grade, ch_num)
        # راند ۴۱ — نکتهٔ مهم: فصل‌های نقشه از textbook_content (کتاب رسمی) می‌آیند؛
        # پس شناسهٔ معنایی و هم‌ترازی کتاب نیز باید «رسمی» بماند تا محتوا
        # برچسب درست بخورد. محتوای سمپاد (یونیت‌ها/مبحث‌های ۹۰۱+) در فضای
        # نام جداگانهٔ grade{g}.math.sampad.* زندگی می‌کند.
        sem_id = semantic_chapter_id(grade, ch_num, False)

        # ابزارهای این فصل (بر اساس اشتراک topicId — نه حدس نام)
        tools = []
        for m in modules:
            if m["id"] in used_module_ids:
                continue
            if ch_tids & set(m.get("quizTopicIds") or []):
                used_module_ids.add(m["id"])
                tools.append({
                    "toolId": m["id"],
                    "title": m.get("title") or m["id"],
                    "icon": m.get("icon") or "🧰",
                    "desc": m.get("desc") or "",
                    "stableId": f"{base_id}.{slugify(m['id'])}",
                    "actions": m.get("actions") or [],
                    "aiOnly": bool(m.get("aiOnly")),
                    "sampad": bool(m.get("sampad")),
                })

        # زیرمبحث‌ها (درس‌های همان فصل کتاب)
        subtopics = []
        for l_i, les in enumerate(ch.get("lessons") or [], start=1):
            topic_slug = tools[0]["toolId"] if tools else slugify(ch.get("title"))
            subtopics.append({
                "id": les.get("id") or f"{base_id}.l{l_i}",
                "title": les.get("title") or "",
                "stableId": f"{base_id}.{topic_slug}.l{l_i}",
                "semanticId": semantic_lesson_id(grade, ch_num, l_i, is_sampad),
                "exerciseCount": len(les.get("exercises") or []),
            })

        # مبحث‌های درجه‌یک فصل (راند ۴۱) — شناسهٔ معنایی مثل
        # grade8.math.algebra.linear_equation
        topics = []
        for tid in sorted(ch_tids):
            topics.append({
                "topicId": tid,
                "title": topic_title(tid),
                "stableId": semantic_topic_id(grade, ch_num, tid),
            })

        chapters_out.append({
            "id": ch.get("id") or f"ch{ch_num}",
            "stableId": base_id,
            "semanticId": sem_id,
            "num": ch_num,
            "title": ch.get("title") or "",
            "icon": ch.get("icon") or "📖",
            "concepts": man.get("concepts") or ch.get("concepts") or [],
            "prerequisite": man.get("prereq") or [],
            "prerequisiteLabels": [
                f"فصل {p}" for p in (man.get("prereq") or [])
            ],
            "topicIds": sorted(ch_tids),
            "topics": topics,
            "book": chapter_book_info(grade, ch_num, "official"),
            "tools": tools,
            "subtopics": subtopics,
            "lessonCount": len(subtopics),
        })

    # ── ابزارهای بدون فصل (مثلاً سمپاد) — جدا نمایش داده می‌شوند ──
    orphan_tools = []
    for m in modules:
        if m["id"] in used_module_ids:
            continue
        used_module_ids.add(m["id"])
        orphan_tools.append({
            "toolId": m["id"],
            "title": m.get("title") or m["id"],
            "icon": m.get("icon") or "🧰",
            "desc": m.get("desc") or "",
            "stableId": f"grade{grade}.math.extra.{slugify(m['id'])}",
            "actions": m.get("actions") or [],
            "aiOnly": bool(m.get("aiOnly")),
            "sampad": bool(m.get("sampad")),
        })

    from backend.textbook_map import book_outline
    return {
        "success": True,
        "grade": grade,
        "gradeTitle": {"7": "پایهٔ هفتم", "8": "پایهٔ هشتم", "9": "پایهٔ نهم"}.get(grade, ""),
        "subject": {
            "id": f"grade{grade}.{SUBJECT['id']}",
            "title": SUBJECT["title"],
        },
        "chapters": chapters_out,
        "extraTools": orphan_tools,
        # راند ۴۱ — ساختار واقعی کتاب همان پایه (PDF مبنا)
        "bookOutline": book_outline(grade, "sampad" if is_sampad else "official"),
        "counts": {
            "chapters": len(chapters_out),
            "tools": sum(len(c["tools"]) for c in chapters_out) + len(orphan_tools),
            "subtopics": sum(c["lessonCount"] for c in chapters_out),
            "topics": sum(len(c["topics"]) for c in chapters_out),
        },
    }


def resolve_context(grade: str, text: str) -> dict:
    """تشخیص سبکِ Context برای AI: سؤالِ متنی → نزدیک‌ترین مبحثِ «همان پایه».

    خروجی: {stableId, semanticId, chapter, topic, title} یا {} (اگر تطابق
    معتبری نبود — هیچ‌گاه از پایهٔ دیگر فصل برنمی‌گردانیم).
    """
    from backend.solver_analysis import analyze_cached, TOPIC_TO_IDS
    try:
        an = analyze_cached(grade, text) or {}
    except Exception:
        return {}
    topic = (an or {}).get("topic")
    if not topic:
        return {}
    g = str(grade)
    # مبحثِ تحلیل‌گر اسلاگ متنی است؛ با پل TOPIC_TO_IDS به شناسه‌های عددی
    # همان پایه می‌رسیم (هیچ شناسه‌ای که گیت پایه را رد نکند استفاده نمی‌شود).
    try:
        from backend.grade_policy import TOPIC_GRADES
        grade_topics = {tid for tid, gs in TOPIC_GRADES.items() if g in gs}
    except Exception:
        return {}
    candidate_ids = [tid for tid in TOPIC_TO_IDS.get(topic, ()) if tid in grade_topics]
    if not candidate_ids:
        return {}
    from backend.textbook_content import get_book as tb_get_book
    book = tb_get_book(g) or {}
    from backend.textbook_map import semantic_topic_id
    for ch_i, ch in enumerate(book.get("chapters") or [], start=1):
        ch_tids = set(ch.get("topicIds") or [])
        matched = [tid for tid in candidate_ids if tid in ch_tids]
        if matched:
            num = int(ch.get("num") or ch_i)
            base = stable_chapter_id(g, num)
            sem_topic = semantic_topic_id(g, num, matched[0])
            return {
                "stableId": base,
                "semanticId": sem_topic,
                "chapterNum": num,
                "chapterTitle": ch.get("title") or "",
                "topic": topic,
                "title": f"ریاضی پایهٔ {g} — فصل {num}: {ch.get('title') or ''}",
            }
    return {}
