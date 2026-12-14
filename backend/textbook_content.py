"""بارگذاری محتوای درسنامهٔ کتب درسی (textbook lesson-notes).

Files: backend/learning_content/textbook/textbook_g{7,8,9}*.py — pure data modules
with GRADE / BOOK_TITLE / SOURCE_NOTE / CHAPTERS constants. Parts (…_b.py, …_c.py)
are concatenated per grade in file-name order, so the loader never needs edits.

راند ۷ — غنی‌سازی:
  • فایل‌های ``textbook_g*_x*.py`` می‌توانند به‌جای CHAPTERS یک ``EXTRA`` داشته باشند:
    ``EXTRA = {lesson_id: {"sections": [...], "examples": [...], "exercises": [...],
    "formulas": [...], "mistakes": [...]}}`` — همهٔ فهرست‌ها به درسِ همان id اضافه
    می‌شوند (هیچ‌چیز جایگزین یا حذف نمی‌شود).
  • پس از merge، موتور ``expansion`` هر درس را به خوشهٔ ریزدرس‌های دوئولینگویی
    می‌شکند تا «آموزش کتب درسی» هر پایه به ≥۵۰۰ مبحث واقعی برسد؛ id درس اصلی
    حفظ می‌شود تا پیشرفت قبلی کاربران از دست نرود.

Shapes:
chapter = {id, num, title, icon, color, pages, intro, topicIds, lessons: [...]}
lesson  = {id, num, title, icon, pages, summary, objectives, sections, formulas,
           examples, mistakes, exercises}
"""
from __future__ import annotations

import importlib.util
import logging
from pathlib import Path

logger = logging.getLogger(__name__)

_DIR = Path(__file__).resolve().parent / "learning_content" / "textbook"

BOOKS: dict[str, dict] = {}
_LESSON_INDEX: dict[str, dict] = {}   # lesson_id -> {"lesson","chapter","grade"}
_CHAPTER_INDEX: dict[str, dict] = {}  # chapter_id -> chapter

_EXTRA_KEYS = ("sections", "examples", "exercises", "formulas", "mistakes", "objectives")


def _load_file(path: Path):
    try:
        spec = importlib.util.spec_from_file_location(f"tb_{path.stem}", path)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod
    except Exception:  # noqa: BLE001 — one broken part must not kill the app
        logger.exception("textbook content file failed to load: %s", path.name)
        return None


def _merge_extra(extra: dict) -> int:
    """EXTRAهای فایل‌های _x را داخل درس‌های ایندکس‌شده می‌ریزد. تعداد درس تغییریافته."""
    touched = 0
    for lesson_id, patch in (extra or {}).items():
        info = _LESSON_INDEX.get(str(lesson_id))
        if not info or not isinstance(patch, dict):
            continue
        lesson = info["lesson"]
        for key in _EXTRA_KEYS:
            add = patch.get(key)
            if isinstance(add, list) and add:
                lesson.setdefault(key, [])
                lesson[key].extend(a for a in add if a not in lesson[key])
        touched += 1
    return touched


def _build() -> None:
    for path in sorted(_DIR.glob("textbook_g*.py")):
        grade = path.stem.split("_")[1].lstrip("g")
        mod = _load_file(path)
        if mod is None:
            continue
        chapters = getattr(mod, "CHAPTERS", None)
        if not chapters:
            continue
        book = BOOKS.setdefault(grade, {
            "grade": grade,
            "title": getattr(mod, "BOOK_TITLE", f"ریاضی پایهٔ {grade}"),
            "sourceNote": getattr(mod, "SOURCE_NOTE", ""),
            "chapters": [],
        })
        # راند ۷: اگر فایلی همان فصل را دوباره تعریف کند (همان id)، درس‌هایش merge
        # می‌شوند و فصل تکراری ساخته نمی‌شود.
        existing = {c["id"]: c for c in book["chapters"]}
        for ch in chapters:
            if not isinstance(ch, dict) or not ch.get("id"):
                continue
            target = existing.get(ch["id"])
            if target is None:
                book["chapters"].append(ch)
                existing[ch["id"]] = ch
            else:
                target.setdefault("lessons", []).extend(ch.get("lessons") or [])

    # ایندکس فصل‌ها/درس‌ها
    for grade, book in BOOKS.items():
        book["chapters"].sort(key=lambda c: c.get("num", 0))
        for ch in book["chapters"]:
            ch.setdefault("grade", grade)
            ch.setdefault("lessons", [])
            _CHAPTER_INDEX[ch["id"]] = ch
            for lesson in ch["lessons"]:
                lesson.setdefault("grade", grade)
                _LESSON_INDEX[lesson["id"]] = {
                    "lesson": lesson,
                    "chapter": ch,
                    "grade": grade,
                }

    # راند ۷: merge بخش‌های EXTRA (فایل‌های _x*.py با ثابت EXTRA)
    for path in sorted(_DIR.glob("textbook_g*_x*.py")):
        mod = _load_file(path)
        if mod is None:
            continue
        extra = getattr(mod, "EXTRA", None)
        if isinstance(extra, dict) and extra:
            n = _merge_extra(extra)
            logger.info("textbook EXTRA merged from %s: %s lessons enriched", path.name, n)

    # راند ۷: بسط هر کتاب به ≥۵۰۰ ریزدرس واقعی (id درس اصلی حفظ می‌شود)
    try:
        from backend.learning_content.textbook.expansion import expand_book
        for book in BOOKS.values():
            expand_book(book)
    except Exception:  # noqa: BLE001 — بدون بسط هم اپ باید بالا بیاید
        logger.exception("textbook expansion failed — serving base lessons")

    # ایندکس نهایی پس از بسط
    _LESSON_INDEX.clear()
    _CHAPTER_INDEX.clear()
    for grade, book in BOOKS.items():
        for ch in book["chapters"]:
            _CHAPTER_INDEX[ch["id"]] = ch
            for lesson in ch["lessons"]:
                lesson.setdefault("grade", grade)
                _LESSON_INDEX[lesson["id"]] = {
                    "lesson": lesson,
                    "chapter": ch,
                    "grade": grade,
                }


_build()


def grades() -> list[str]:
    return sorted(BOOKS.keys())


def get_book(grade: str) -> dict | None:
    return BOOKS.get(str(grade))


def get_lesson(lesson_id: str) -> dict | None:
    return _LESSON_INDEX.get(str(lesson_id))


def get_chapter(chapter_id: str) -> dict | None:
    return _CHAPTER_INDEX.get(str(chapter_id))


def lesson_ids() -> list[str]:
    return list(_LESSON_INDEX.keys())
