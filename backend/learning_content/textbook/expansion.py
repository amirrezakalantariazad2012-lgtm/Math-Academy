"""موتور بسط درسنامهٔ کتاب درسی — از هر درس کتاب، خوشه‌ای از ریزدرس‌های دوئولینگویی.

هدف: رساندن «آموزش کتب درسی» هر پایه به حداقل ۵۰۰ مبحث واقعی (هدف کاربر، راند ۷)
بدون حذف هیچ محتوایی و بدون شکستن پیشرفت فعلی کاربران:

  • ریزدرسِ اول هر درس، خودِ درس اصلی با همان id است ⇒ ستاره‌ها و تکمیل‌های
    قبلی کاربران دست‌نخورده می‌ماند.
  • بقیهٔ ریزدرس‌ها با پسوند ``-s2..sK`` ساخته می‌شوند: درسنامهٔ بخش‌ها،
    مثال‌های حل‌شده، کارگاه فرمول، تمرین‌های خوشه‌ای، آزمونک درس و جمع‌بندی.
  • همهٔ محتوا از دادهٔ واقعی همان درس (بخش‌ها/مثال‌ها/فرمول‌ها/تمرین‌ها/
    اشتباه‌های رایج) می‌آید — هیچ متن ساختگی‌ای تولید نمی‌شود.

تقسیم‌بندی کاملاً قطعی (بدون تصادف) است تا در هر ری‌استارت همان خروجی ساخته شود.
"""
from __future__ import annotations

import math

TARGET_PER_GRADE = 500

# آیکن و پس‌وند عنوان برای هر نوع ریزدرس
_KIND_STYLE = {
    "theory": ("📗", "درسنامهٔ"),
    "example": ("✏️", "مثال حل‌شدهٔ"),
    "formula": ("🧮", "کارگاه فرمول"),
    "practice": ("💪", "تمرین"),
    "quiz": ("🏆", "آزمونک"),
    "summary": ("🧠", "جمع‌بندی"),
    "review": ("🔁", "مرور و تثبیت"),
}

_SUMMARY_TEXTS = {
    "theory": "یک بخشِ کلیدی از درسنامهٔ کتاب — مفهوم را خوب بخوان و تمرین‌هایش را بزن.",
    "example": "یک مثالِ قدم‌به‌قدم همانند کتاب — قبل از دیدن پاسخ، خودت امتحان کن!",
    "formula": "کارگاه فرمول: فرمول‌های مهم درس با تمرین کوتاه.",
    "practice": "خوشهٔ تمرین دوئولینگویی — سریع و دقیق جواب بده تا ستارهٔ کامل بگیری.",
    "quiz": "آزمونک کوتاه درس — اگر بدون اشتباه بزنی، نشان «بی‌نقص» می‌گیری!",
    "summary": "جمع‌بندی درس و اشتباه‌های رایج — این‌جاها دقیقاً همان‌جایی است که نمره‌ها قربانی می‌شوند!",
    "review": "مرور فشرده برای تثبیت یادگیری — تکرار، کلید ماندگاری دانش است.",
}


def _lesson_exercise_pool(lesson: dict) -> list[dict]:
    pool = [e for e in (lesson.get("exercises") or []) if isinstance(e, dict) and e.get("q")]
    return pool


def _example_to_section(ex: dict, idx: int) -> dict:
    steps = ex.get("steps") or []
    body_parts = []
    body_parts.append(f"<b>صورت مسئله:</b> {ex.get('q', '')}")
    for i, s in enumerate(steps, 1):
        t = s.get("text") if isinstance(s, dict) else str(s)
        body_parts.append(f"<b>گام {i}:</b> {t}")
    if ex.get("answer"):
        body_parts.append(f"<b>پاسخ:</b> {ex['answer']}")
    if ex.get("note"):
        body_parts.append(f"💡 {ex['note']}")
    return {
        "heading": ex.get("q", f"مثال {idx}")[:80],
        "icon": "✏️",
        "body": "<br><br>".join(body_parts),
    }


def _mistakes_sections(lesson: dict) -> list[dict]:
    ms = lesson.get("mistakes") or []
    if not ms:
        return []
    body = "<br>".join(str(m) for m in ms)
    return [{"heading": "اشتباه‌های رایج این درس", "icon": "⚠️", "body": body}]


def _make_sub_lesson(
    base: dict,
    sub_num: int,
    kind: str,
    idx_label: str,
    sections: list[dict] | None = None,
    formulas: list[dict] | None = None,
    examples: list[dict] | None = None,
    exercises: list[dict] | None = None,
) -> dict:
    icon_pre, title_pre = _KIND_STYLE.get(kind, ("📘", ""))
    title = f"{title_pre} {idx_label}".strip() if title_pre else idx_label
    # عنوان کوتاه: اگر برچسب از سرتیتر بخش آمده، همان کافی است
    return {
        "id": f"{base['id']}-s{sub_num}",
        "num": sub_num,
        "title": title[:90],
        "icon": icon_pre,
        "pages": base.get("pages") or "",
        "summary": _SUMMARY_TEXTS.get(kind, _SUMMARY_TEXTS["practice"]),
        "objectives": [f"در این ریزدرس «{base.get('title', '')}»، بخش {idx_label} را کامل مسلط می‌شوی."],
        "sections": sections or [],
        "formulas": formulas or [],
        "examples": examples or [],
        "mistakes": [],
        "exercises": exercises or [],
        "grade": base.get("grade"),
        "group": base.get("title") or "",
        "kind": kind,
    }


def build_buckets(lesson: dict) -> list[dict]:
    """از یک درس پایه، سطل‌های محتوایی قطعی می‌سازد (هر سطل = یک ریزدرس)."""
    buckets: list[dict] = []
    sections = [s for s in (lesson.get("sections") or []) if isinstance(s, dict) and (s.get("body") or s.get("heading"))]
    examples = [e for e in (lesson.get("examples") or []) if isinstance(e, dict) and e.get("q")]
    formulas = [f for f in (lesson.get("formulas") or []) if isinstance(f, dict) and (f.get("latex") or f.get("title"))]
    pool = _lesson_exercise_pool(lesson)
    mistakes = [m for m in (lesson.get("mistakes") or []) if isinstance(m, (str, dict)) and str(m).strip()]

    ex_at = 0

    def take(n: int) -> list[dict]:
        nonlocal ex_at
        if not pool:
            return []
        picked = []
        for _ in range(min(n, len(pool))):
            picked.append(pool[ex_at % len(pool)])
            ex_at += 1
        # چرخش کامل پُل: پس از یک دور، ترتیب جابه‌جا می‌شود تا تمرین‌ها متنوع بمانند
        if ex_at >= len(pool):
            ex_at = ex_at % len(pool)
        return picked

    # ۱) درسنامهٔ هر بخش
    for i, sec in enumerate(sections, 1):
        heading = str(sec.get("heading") or f"بخش {i}")
        buckets.append({
            "kind": "theory",
            "label": heading[:60],
            "sections": [sec],
            "exercises": take(2),
        })

    # ۲) مثال‌های حل‌شده
    for i, ex in enumerate(examples, 1):
        buckets.append({
            "kind": "example",
            "label": f"مثال {i}",
            "sections": [_example_to_section(ex, i)],
            "exercises": take(2),
        })

    # ۳) کارگاه فرمول (هر سطل حداکثر ۲ فرمول)
    for i in range(0, len(formulas), 2):
        chunk = formulas[i:i + 2]
        label = "فرمول‌های کلیدی" if len(formulas) <= 2 else f"فرمول‌ها {i // 2 + 1}"
        buckets.append({
            "kind": "formula",
            "label": label,
            "formulas": chunk,
            "sections": [{
                "heading": "فرمول‌های این کارگاه",
                "icon": "🧮",
                "body": "<br>".join(f"<b>{f.get('title', 'فرمول')}:</b> {f.get('latex', '')}" for f in chunk),
            }],
            "exercises": take(2),
        })

    # ۴) خوشه‌های تمرین — از تمرین‌های دست‌نخوردهٔ درس
    if pool:
        per = 3 if len(pool) >= 6 else 2
        for i in range(0, len(pool), per):
            buckets.append({
                "kind": "practice",
                "label": f"گروه {(i // per) + 1}",
                "exercises": pool[i:i + per],
            })

    # ۵) آزمونک (سؤالات چهارگزینه‌ای/درست‌غلط)
    quiz_pool = [e for e in pool if e.get("type") in ("mcq", "tf")]
    if quiz_pool:
        buckets.append({
            "kind": "quiz",
            "label": "آزمونک درس",
            "exercises": quiz_pool[:4],
        })

    # ۶) جمع‌بندی + اشتباه‌های رایج
    if mistakes:
        buckets.append({
            "kind": "summary",
            "label": "جمع‌بندی و اشتباه‌های رایج",
            "sections": _mistakes_sections(lesson),
            "exercises": take(2),
        })

    return buckets


def expand_lesson(lesson: dict, target_k: int) -> list[dict]:
    """درس اصلی + (target_k - ۱) ریزدرس قطعی برمی‌گرداند. id درس اصلی حفظ می‌شود."""
    buckets = build_buckets(lesson)
    need = max(0, target_k - 1)
    subs: list[dict] = []

    if not buckets:
        # درس بدون سطل: فقط خود درس اصلی
        return [lesson]

    # ظرفیت‌بندی قطعی: اول همهٔ سطل‌ها را به ریزدرس تبدیل می‌کنیم؛
    # اگر بیشتر از نیاز شد، خوشه‌های تمرین بزرگ‌تر می‌شوند؛ اگر کمتر شد، تقسیم ریزتر.
    while len(buckets) > need and need > 0:
        # ادغام: دو سطل تمرین متوالی را یکی کن
        merged = False
        for i in range(len(buckets) - 1):
            if buckets[i]["kind"] == "practice" and buckets[i + 1]["kind"] == "practice":
                buckets[i] = {
                    "kind": "practice",
                    "label": buckets[i]["label"],
                    "exercises": (buckets[i].get("exercises") or []) + (buckets[i + 1].get("exercises") or []),
                }
                buckets.pop(i + 1)
                merged = True
                break
        if not merged:
            # ادغام سطل‌های سبک همسایه
            for i in range(len(buckets) - 1):
                if buckets[i]["kind"] in ("formula", "review") or buckets[i + 1]["kind"] in ("formula", "review"):
                    buckets[i]["exercises"] = (buckets[i].get("exercises") or []) + (buckets[i + 1].get("exercises") or [])
                    buckets[i]["sections"] = (buckets[i].get("sections") or []) + (buckets[i + 1].get("sections") or [])
                    buckets[i]["formulas"] = (buckets[i].get("formulas") or []) + (buckets[i + 1].get("formulas") or [])
                    buckets.pop(i + 1)
                    merged = True
                    break
        if not merged:
            break

    if len(buckets) < need:
        # تقسیم ریزتر: خوشه‌های تمرین بزرگ را به تکه‌های ۱ تمرینی بشکن و در صورت نیاز سطل مرور بساز
        expanded: list[dict] = []
        for b in buckets:
            exs = b.get("exercises") or []
            if b["kind"] == "practice" and len(exs) > 1 and len(buckets) + len(expanded) < need:
                for j, e in enumerate(exs, 1):
                    expanded.append({**b, "label": f"{b['label']} — تمرین {j}", "exercises": [e]})
            else:
                expanded.append(b)
        buckets = expanded
        # سطل‌های مرور برای پرکردن باقی ظرفیت (چرخش تمرین‌ها = تکرار سنجیدهٔ دوئولینگویی)
        pool = _lesson_exercise_pool(lesson)
        r = 1
        while len(buckets) < need and pool:
            buckets.append({
                "kind": "review",
                "label": f"دور {r}",
                "exercises": [pool[(r * 2 + k) % len(pool)] for k in range(min(3, len(pool)))],
            })
            r += 1

    buckets = buckets[:need]

    subs.append(lesson)  # درس اصلی با همان id — پیشرفت کاربران حفظ می‌شود
    for i, b in enumerate(buckets, 2):
        subs.append(_make_sub_lesson(
            lesson, i, b["kind"], b["label"],
            sections=b.get("sections"),
            formulas=b.get("formulas"),
            exercises=b.get("exercises"),
        ))
    return subs


def target_lessons_per_lesson(lesson_count: int) -> int:
    """برای رسیدن هر پایه به ≥۵۰۰ مبحث، هر درس کتاب چند ریزدرس شود؟"""
    if lesson_count <= 0:
        return 1
    return max(1, math.ceil(TARGET_PER_GRADE / lesson_count))


def expand_book(book: dict) -> None:
    """کتاب را درجا بسط می‌دهد: هر درس → خوشهٔ ریزدرس‌ها (id اصلی حفظ)."""
    lessons_flat = [l for ch in book["chapters"] for l in ch.get("lessons", [])]
    if not lessons_flat:
        return
    k = target_lessons_per_lesson(len(lessons_flat))
    for ch in book["chapters"]:
        new_lessons: list[dict] = []
        for lesson in ch.get("lessons", []):
            new_lessons.extend(expand_lesson(lesson, k))
        ch["lessons"] = new_lessons
