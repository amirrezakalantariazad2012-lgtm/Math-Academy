"""
محتوای آموزشی مسیر یادگیری — پایه‌های ۷، ۸ و ۹
=================================================
Every grade is STRICTLY scoped to its own textbook chapters (jury issue #3):
no lesson/proof crosses a grade boundary. Lesson ids follow `g<grade>-u<unit>-l<n>`.

مسیر هر پایه = دقیقاً فصل‌های کتاب درسی به ترتیب کتاب (chapters.py: پایه‌های ۷ و ۸
نه فصل، پایهٔ ۹ هشت فصل). هر فصل یک واحدِ فصلی با شناسهٔ `g<grade>-c<n>` است؛ درس‌هایش
همان درس‌های قبلی (با همان شناسه — پیشرفت حفظ می‌شود) به‌علاوهٔ درس‌های «کتاب درسی» هستند.

  «تمرین و بازی‌های تکمیلی» — واحدهای بازی/تمرینیِ خارج از فصل‌ها با پرچم `extra`
                   بعد از فصل‌ها می‌آیند و فصل‌ها را قفل نمی‌کنند.
  مسیر سمپاد          — همان فصل‌ها؛ درس‌های سمپادِ هر فصل (پرچم `sampad` روی درس)
                   بالای درس‌های عادیِ همان فصل می‌آیند (نگاشت chapters.SAMPAD).
  پنهان               — واحدهای خارج از برنامهٔ درسی پایه (`chapters.HIDDEN`) نمایش
                   داده نمی‌شوند.

شناسهٔ واحدهای قدیمی (مثل g7-u13) در پیشرفت ذخیره‌شدهٔ کاربران قدیمی هنوز معتبر است:
`unit_alias` آن را به واحدِ فصل نگاشت می‌دهد و `legacy_test_keys` کلیدهای آزمونِ قدیمیِ
همان فصل را برمی‌گرداند (در learning_path هنگام خواندن پیشرفت اعمال می‌شود).

Exercise types rendered by learn.js:
  mcq   — multiple choice (options with الف)/ب)… prefix, answer = letter)
  tf    — true/false
  input — short numeric/text answer (accept = equivalent forms)
  order — arrange steps (items stored in CORRECT order; client shuffles)
  steps — Socratic multi-step: student picks the next step themselves
"""
from __future__ import annotations

import json
import os
import re
import threading as _threading

from backend.learning_content.grade7 import UNITS as UNITS_7
from backend.learning_content.grade8 import UNITS as UNITS_8
from backend.learning_content.grade9 import UNITS as UNITS_9
# راند ۲۴ — واحدهای ویژهٔ سمپاد (تیزهوشان)
from backend.learning_content.sampad_g7 import UNITS as SAMPAD_7
from backend.learning_content.sampad_g8 import UNITS as SAMPAD_8
from backend.learning_content.sampad_g9 import UNITS as SAMPAD_9
from backend.learning_content import chapters as _chapters

GRADES = ["7", "8", "9"]

_GRADE_TITLES = {
    "7": "پایه هفتم",
    "8": "پایه هشتم",
    "9": "پایه نهم",
}

_GENERATED_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "generated")


def _load_generated_units(grade: str) -> list[dict]:
    """Load generated units (additive — handwritten units always come first).

    راند ۷: علاوه بر ``g{grade}.json``، هر ``g{grade}_*.json`` دیگری (مثل
    ``g7_topup.json``) هم به‌ترتیب نام فایل اضافه می‌شود تا بستهٔ محتوایی
    تکمیلی بدون دست‌زدن به فایل اصلی قابل افزودن باشد.
    """
    import glob as _glob
    from pathlib import Path as _Path
    units: list[dict] = []
    seen_ids: set[str] = set()
    gen_dir = _Path(_GENERATED_DIR)
    paths = sorted(gen_dir.glob(f"g{grade}*.json"), key=lambda p: p.name)
    # g{grade}.json اول؛ بقیه (topup/extra) بعدش
    paths.sort(key=lambda p: (0 if p.name == f"g{grade}.json" else 1, p.name))
    for path in paths:
        try:
            with open(path, "r", encoding="utf-8") as fh:
                payload = json.load(fh)
            for u in (payload.get("units") or []):
                if not isinstance(u, dict) or not u.get("id") or u["id"] in seen_ids:
                    continue
                u.setdefault("topicIds", u.pop("topics", []) or [])
                seen_ids.add(u["id"])
                units.append(u)
        except (json.JSONDecodeError, OSError):
            continue
    return units


_GRADE_UNITS = {"7": UNITS_7, "8": UNITS_8, "9": UNITS_9}
# round-3 mega bank: 500 lessons per grade (handwritten + generated, nothing deleted)
for _g in GRADES:
    _GRADE_UNITS[_g] = list(_GRADE_UNITS[_g]) + _load_generated_units(_g)

# راند ۲۴ — تزریق واحدهای سمپاد (با فلگ sampad: True در خود واحد)
_SAMPAD_UNITS = {"7": list(SAMPAD_7), "8": list(SAMPAD_8), "9": list(SAMPAD_9)}
for _g in GRADES:
    for _u in _SAMPAD_UNITS[_g]:
        _u["sampad"] = True
    _GRADE_UNITS[_g] = _GRADE_UNITS[_g] + _SAMPAD_UNITS[_g]


def is_sampad_unit(unit: dict) -> bool:
    return bool(unit.get("sampad"))


def filter_units_for(units: list[dict], include_sampad: bool) -> list[dict]:
    """واحدهای سمپاد فقط برای دانش‌آموز سمپاد نمایش داده می‌شوند."""
    if include_sampad:
        return units
    return [u for u in units if not u.get("sampad")]


# ══════════════════════════════════════════════════════════════════════
# نمای مسیر: فصل‌های کتاب درسی + بخش «تمرین و بازی‌های تکمیلی» + سمپاد
# ══════════════════════════════════════════════════════════════════════
_SUB_ID = re.compile(r"-s\d+$")


def _is_bonus(cfg: dict, src_uid: str | None, unit_title: str, lesson: dict) -> bool:
    """پرچم «مفهوم ویژهٔ جشنواره» برای یک درس (قواعد chapters.py)."""
    if cfg.get("bonusAll"):
        return True
    if src_uid and src_uid in (cfg.get("bonusUnits") or []):
        return True
    text = f"{lesson.get('title') or ''} {lesson.get('subtitle') or ''}"
    if lesson.get("tb"):
        rx = cfg.get("bonusTb")
        return bool(rx and re.search(rx, text))
    rx = cfg.get("bonus")
    if rx and re.search(rx, text):
        return True
    return bool(rx and cfg.get("bonusUnitTitle") and re.search(rx, unit_title or ""))


def _tb_lesson_to_path(lesson: dict) -> dict:
    """درسِ کتاب درسی → قالب درسِ مسیر یادگیری (شناسه ثابت می‌ماند)."""
    def _txt(s):
        return s.get("text") if isinstance(s, dict) else ("" if s is None else str(s))

    theory = [
        {"icon": s.get("icon") or "📖", "title": s.get("heading") or "", "body": s.get("body") or ""}
        for s in (lesson.get("sections") or [])
        if isinstance(s, dict) and str(s.get("body") or "").strip()
    ]
    if not theory and lesson.get("summary"):
        theory = [{"icon": "💡", "title": "خلاصهٔ درس", "body": lesson["summary"]}]
    examples = [
        {
            "q": e.get("q") or "",
            "steps": [{"text": _txt(s)} for s in (e.get("steps") or [])],
            "answer": e.get("answer") or "",
        }
        for e in (lesson.get("examples") or [])
        if isinstance(e, dict) and e.get("q")
    ]
    exercises = [
        dict(e) for e in (lesson.get("exercises") or [])
        if isinstance(e, dict) and e.get("type") in _chapters.PATH_EX_TYPES and e.get("q")
    ]
    return {
        "id": lesson["id"],
        "title": lesson.get("title") or lesson["id"],
        "subtitle": lesson.get("summary") or "",
        "icon": lesson.get("icon") or "📘",
        "xp": 15,
        "theory": theory,
        "examples": examples,
        "exercises": exercises,
        "tb": True,
        "pages": lesson.get("pages") or "",
        "group": lesson.get("group") or "",
        "kind": lesson.get("kind") or "",
    }


def _tb_pick(ch: dict) -> list[dict]:
    """درس‌های کتابِ درسیِ یک فصل: درس‌های اصلی + ریزدرس‌های درسنامه/مثال (تا سقف)."""
    all_l = [l for l in (ch.get("lessons") or []) if isinstance(l, dict)]
    good = [l for l in all_l if (l.get("kind") or "") not in ("practice", "quiz", "summary")]
    good = [l for l in good if l.get("exercises") and (l.get("sections") or l.get("examples"))]
    if len(good) > _chapters.TB_MAX_PER_CHAPTER:
        base = [l for l in good if not _SUB_ID.search(l["id"])]
        subs = [l for l in good if _SUB_ID.search(l["id"])]
        good = (base + subs)[:_chapters.TB_MAX_PER_CHAPTER]
    return good


def _tb_chapter(grade: str, n: int):
    """فصل n کتاب درسیِ یک پایه (یا None)."""
    from backend import textbook_content as _tb
    return _tb.get_chapter(f"tb-g{grade}-c{n}")


# هشدارهای ساخت مسیر (فصل کتابِ ناموجود و مانند آن) — verify_path.py آن‌ها را بررسی می‌کند
PATH_WARNINGS: list[str] = []


def _build_path_units(grade: str) -> list[dict]:
    """فصل‌های کتاب درسی (درس‌های دست‌نویس + کتاب درسی) + واحدهای تکمیلی."""
    raw = [u for u in _GRADE_UNITS[grade] if not u.get("sampad")]
    by_id = {u["id"]: u for u in raw}
    cfgs = _chapters.CHAPTERS[grade]
    hidden = set(_chapters.HIDDEN.get(grade) or [])
    listed: set[str] = set()
    # درس‌های هر واحد → شمارهٔ فصل مقصد (قواعد lessonRules می‌توانند یک واحد را بین دو فصل تقسیم کنند)
    dest: dict[int, list[tuple[dict, str]]] = {}
    listed_units: dict[int, list[str]] = {}
    for n, cfg in enumerate(cfgs, 1):
        for uid in cfg.get("units") or []:
            if uid not in by_id:
                raise ValueError(f"chapters.py: unit '{uid}' (grade {grade}) not found")
            if uid in hidden:
                raise ValueError(f"chapters.py: unit '{uid}' (grade {grade}) is both a chapter source and hidden")
            listed.add(uid)
            listed_units.setdefault(n, []).append(uid)
            for lesson in by_id[uid].get("lessons") or []:
                tgt = n
                for rx, target in cfg.get("lessonRules") or []:
                    if re.search(rx, f"{lesson.get('title') or ''} {lesson.get('subtitle') or ''}"):
                        tgt = int(target)
                        break
                if not 1 <= tgt <= len(cfgs):
                    raise ValueError(f"chapters.py: lessonRules target {tgt} out of range (grade {grade})")
                dest.setdefault(tgt, []).append((lesson, uid))
    for hid in hidden:
        if hid not in by_id:
            raise ValueError(f"chapters.py: hidden unit '{hid}' (grade {grade}) not found")

    view: list[dict] = []
    for n, cfg in enumerate(cfgs, 1):
        # واحدهای منبع: واحدهای فهرست‌شدهٔ خود فصل + واحدهایی که درسی از آن‌ها به این فصل رسیده است
        hand = dest.get(n, [])
        src_units = sorted(set(listed_units.get(n, [])) | {uid for _, uid in hand})
        src_titles = [by_id[uid].get("title") or "" for uid in src_units]
        # topicIds: همهٔ مباحث واحدهای منبع این فصل و فصل کتاب درسی (برای Elo و آزمون فصل)
        topic_ids: list = []
        for uid in src_units:
            for t in by_id[uid].get("topicIds") or []:
                if t not in topic_ids:
                    topic_ids.append(t)

        tb_lessons: list[dict] = []
        tb_intro = ""
        for tb_n in cfg.get("tb") or []:
            ch = _tb_chapter(grade, int(tb_n))
            if not ch:
                # فصل کتاب درسی در محتوای کتاب نیست — هشدار ثبت می‌شود و بررسیِ verify_path.py
                # آن را می‌گیرد (ساختِ مسیر هیچ‌وقت به‌خاطر یک فصل کتاب نمی‌پاشد)
                PATH_WARNINGS.append(f"textbook chapter tb-g{grade}-c{tb_n} not found")
                continue
            tb_intro = tb_intro or (ch.get("intro") or "")
            for t in ch.get("topicIds") or []:
                if t not in topic_ids:
                    topic_ids.append(t)
            for lesson in _tb_pick(ch):
                pl = _tb_lesson_to_path(lesson)
                pl["bonus"] = _is_bonus(cfg, None, "", pl)
                tb_lessons.append(pl)

        hand_lessons: list[dict] = []
        for lesson, uid in hand:
            item = dict(lesson)
            item["bonus"] = bool(_is_bonus(cfg, uid, by_id[uid].get("title") or "", lesson))
            hand_lessons.append(item)

        # ترتیب درس‌ها: اول درس‌های تمرینی/دست‌نویس، بعد درس‌های کتاب درسی
        lessons = hand_lessons + tb_lessons
        for lesson in lessons:
            if not (lesson.get("theory") or lesson.get("examples") or lesson.get("exercises")):
                raise ValueError(f"chapter lesson without content: {lesson['id']}")
        if len(lessons) < _chapters.MIN_LESSONS_PER_CHAPTER:
            raise ValueError(
                f"chapters.py: chapter {n} of grade {grade} has only {len(lessons)} lessons "
                f"(minimum {_chapters.MIN_LESSONS_PER_CHAPTER})"
            )
        subtitle = tb_intro or " · ".join(t for t in src_titles if t)
        view.append({
            "id": f"g{grade}-c{n}",
            "title": cfg["title"],
            "subtitle": str(subtitle).strip()[:140],
            "icon": cfg.get("icon") or "📘",
            "color": cfg.get("color") or "#7ab648",
            "grade": grade,
            "chapter": n,
            "bookRef": {"chapter": n},
            "topicIds": topic_ids,
            "sourceUnits": src_units,
            "lessons": lessons,
        })
    # بخش «تمرین و بازی‌های تکمیلی» — واحدهای پایه که در فصل‌ها نیامدند (شناسهٔ ثابت)
    for u in raw:
        if u["id"] in listed or u["id"] in hidden:
            continue
        u["extra"] = True
        view.append(u)
    return view


def _build_sampad_track(grade: str) -> list[dict]:
    """مسیر سمپاد: همان فصل‌ها، با درس‌های سمپادِ هر فصل بالای درس‌های عادی آن.

    شناسهٔ فصل‌ها و درس‌ها تغییر نمی‌کند؛ فقط درس‌های سمپاد پرچم `sampad` می‌گیرند.
    واحد سمپادی که به فصلی نگاشت نشده باشد (سرآغاز/بونوس) در بخش تکمیلی می‌آید.
    """
    smap = _chapters.SAMPAD.get(grade) or {}
    sampad_units = {u["id"]: u for u in _SAMPAD_UNITS[grade]}
    for suid in smap:
        if suid not in sampad_units:
            raise ValueError(f"chapters.py: sampad unit '{suid}' (grade {grade}) not found")
        if not 1 <= int(smap[suid]) <= len(_chapters.CHAPTERS[grade]):
            raise ValueError(f"chapters.py: sampad unit '{suid}' (grade {grade}) maps to an unknown chapter")
    out: list[dict] = []
    for unit in _PATH_UNITS[grade]:
        if unit.get("extra"):
            out.append(unit)
            continue
        n = unit["chapter"]
        s_lessons: list[dict] = []
        s_topics: list = []
        cfg = _chapters.CHAPTERS[grade][n - 1]
        for suid, target in smap.items():
            if int(target) != n:
                continue
            su = sampad_units[suid]
            for t in su.get("topicIds") or []:
                if t not in s_topics:
                    s_topics.append(t)
            for lesson in su.get("lessons") or []:
                item = dict(lesson)
                item["sampad"] = True
                item["bonus"] = bool(_is_bonus(cfg, None, "", lesson))
                s_lessons.append(item)
        if not s_lessons:
            out.append(unit)
            continue
        view = dict(unit)
        view["lessons"] = s_lessons + list(unit["lessons"])
        view["topicIds"] = list(unit.get("topicIds") or []) + s_topics
        view["sampadLessons"] = len(s_lessons)
        out.append(view)
    for su in _SAMPAD_UNITS[grade]:
        if su["id"] in smap:
            continue
        view = dict(su)
        view["extra"] = True
        out.append(view)
    return out


# ساختِ مسیر «تنبل» است: backend.textbook_content هنگام import ماژولِ بسط (expansion)
# بستهٔ learning_content را import می‌کند؛ اگر مسیر همان‌جا ساخته شود، فصل‌های کتاب
# هنوز آماده نیستند و درس‌های کتاب از مسیر جا می‌مانند. پس مسیر در نخستین استفاده
# (بعد از کامل‌شدن همهٔ importها) ساخته می‌شود — در هر ترتیبِ import درست است.
_PATH_UNITS: dict[str, list[dict]] | None = None
_SAMPAD_TRACK_UNITS: dict[str, list[dict]] | None = None
_BUILD_LOCK = _threading.Lock()

# map: learning-path units -> quiz topic ids in the questions DB (for Elo)
_INDEX: dict[str, dict] = {}      # lesson_id -> {"lesson":…, "unit":…, "grade":…}
_UNITS_INDEX: dict[str, dict] = {}  # unit_id -> unit


def _build_index() -> None:
    _INDEX.clear()
    _UNITS_INDEX.clear()
    for grade in GRADES:
        # یادداشت: درس‌های سمپاد در ایندکس به واحدِ سمپادِ اصلی وصل‌اند (نه به نمای فصل)
        # تا گیت دسترسیِ روترها (info["unit"]["sampad"]) بدون تغییر کار کند.
        for unit in _PATH_UNITS[grade] + list(_SAMPAD_UNITS[grade]):
            unit["grade"] = grade
            _UNITS_INDEX[unit["id"]] = unit
            for lesson in unit.get("lessons", []):
                _INDEX[lesson["id"]] = {
                    "lesson": lesson,
                    "unit": unit,
                    "grade": grade,
                }


def _ensure_built() -> None:
    """ساخت مسیر و ایندکس‌ها در نخستین استفاده (مقاوم در برابر importهای هم‌زمان)."""
    global _PATH_UNITS, _SAMPAD_TRACK_UNITS
    if _PATH_UNITS is not None:
        return
    with _BUILD_LOCK:
        if _PATH_UNITS is not None:
            return
        _PATH_UNITS = {g: _build_path_units(g) for g in GRADES}
        _SAMPAD_TRACK_UNITS = {g: _build_sampad_track(g) for g in GRADES}
        _build_index()


def get_path_units(grade: str, track: str = "main") -> list[dict]:
    """واحدهای یک مسیر: فصل‌ها (به ترتیب کتاب) و بعد بخش تکمیلی.

    track='main'   → فصل‌ها با درس‌های عادی
    track='sampad' → همان فصل‌ها با درس‌های سمپاد + بخش تکمیلی (واحدهای سمپادِ بدون فصل)
    """
    _ensure_built()
    grade = resolve_grade(grade)
    units = _SAMPAD_TRACK_UNITS[grade] if track == "sampad" else _PATH_UNITS[grade]
    return list(units)


def chapter_units(grade: str, track: str = "main") -> list[dict]:
    """فصل‌های کتاب درسی به ترتیب (بدون بخش تکمیلی)."""
    return [u for u in get_path_units(grade, track) if not u.get("extra")]


def unit_alias(unit_id: str) -> str | None:
    """شناسهٔ قدیمیِ واحد (مثل g7-u10، ذخیره‌شده در تعیین سطح) → واحدِ فصل مسیر.

    شناسهٔ خودِ فصل‌ها و واحدهای تکمیلی بدون تغییر برمی‌گردد؛ شناسهٔ ناشناخته → None.
    اگر واحدی میان دو فصل تقسیم شده باشد (lessonRules)، اولین فصلِ دارای درس‌هایش برمی‌گردد.
    """
    unit_id = str(unit_id or "")
    if not unit_id:
        return None
    _ensure_built()
    for grade in GRADES:
        for u in _PATH_UNITS[grade]:
            if u.get("id") == unit_id or unit_id in (u.get("sourceUnits") or []):
                return u["id"]
    return None
def legacy_test_keys(unit: dict) -> list[str]:
    """کلیدهای آزمونِ قدیمیِ یک فصل (قبل از چیدمان فصل‌محور)، با پیشوند ``unit:``.

    آزمونِ واحدهای منبع با کلید ``unit:<شناسهٔ قدیمی>`` در learning.progress ذخیره
    می‌شد. اگر هر کدام قبول شده باشد، آزمون همان فصل در مسیر هم قبول‌شده حساب
    می‌شود (در learning_path هنگام خواندن پیشرفت اعمال می‌شود).
    """
    return [f"unit:{uid}" for uid in unit.get("sourceUnits") or []]


def resolve_grade(grade: str | None, learning: dict | None = None) -> str:
    """Pick a valid grade from argument, user's saved choice, or default 8."""
    grade = str(grade or "").strip()
    if grade in GRADES:
        return grade
    saved = (learning or {}).get("grade")
    if str(saved) in GRADES:
        return str(saved)
    return "8"


def _book_key(u: dict):
    """کلید ترتیب کتاب برای واحدهای سمپاد: شمارهٔ فصل، بعد صفحهٔ شروع."""
    ref = u.get("bookRef") or {}
    ch = str(ref.get("chapter") or "")
    digits = "".join(ch for ch in ch if ch.isdigit() or ch in "۰۱۲۳۴۵۶۷۸۹")
    digits = digits.translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹", "0123456789"))
    ch_no = int(digits) if digits else 999
    pages = str(ref.get("pages") or "")
    pg = "".join(c for c in pages.split("-")[0] if c.isdigit() or c in "۰۱۲۳۴۵۶۷۸۹")
    pg = pg.translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹", "0123456789"))
    return (ch_no, int(pg) if pg else 0, str(u.get("id")))


def get_grade_entry(grade: str, include_sampad: bool = False) -> dict:
    """مسیر یک پایه (قالب قدیمی، برای حالت معلم و گاردها): فصل‌های کتاب (به ترتیب)، بخش تکمیلی،
    و (اختیاری) واحدهای سمپاد به ترتیب کتاب.

    مسیر یادگیری خودِ برنامه از get_path_units(grade, track) استفاده می‌کند."""
    _ensure_built()
    grade = resolve_grade(grade)
    units = list(_PATH_UNITS[grade])
    if include_sampad:
        units = units + sorted(_SAMPAD_UNITS[grade], key=_book_key)
    return {
        "grade": grade,
        "title": _GRADE_TITLES[grade],
        "units": units,
    }


def get_unit(unit_id: str) -> dict | None:
    _ensure_built()
    return _UNITS_INDEX.get(str(unit_id))


def get_lesson(lesson_id: str) -> dict | None:
    _ensure_built()
    info = _INDEX.get(str(lesson_id))
    if not info:
        return None
    unit = info["unit"]
    # راند ۵۳: مبحث درس = مبحث مهارتِ خودش؛ درس‌های دست‌نویس که topicId ندارند
    # به اولین مبحث واحد برمی‌گردند (رفتار قبلی).
    skill_topic = info["lesson"].get("topicId") or (unit.get("topicIds") or [None])[0]
    return {
        "lesson": info["lesson"],
        "unit": unit,
        "grade": info["grade"],
        "skill": {
            "topic_id": skill_topic,
            "title": info["lesson"].get("title") or unit.get("title"),
            "unitId": unit["id"],
            "unitTitle": unit.get("title"),
        },
    }


def iter_all_lessons():
    _ensure_built()
    for info in _INDEX.values():
        yield info["lesson"]
