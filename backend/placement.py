"""تعیین سطح (Placement Test) — راند ۳۶.

آزمون تعیین سطح واقعی برای هر پایه:
- پوشش مباحث پایه (از فصل‌های کتاب همان پایه — تفکیک کامل پایه‌ها)
- تحلیل چندبعدی: دقت، سختی، زمان پاسخ، نوع خطا (مفهومی/روندی/بی‌دقتی)،
  استفاده از راهنما، تسلط هر فصل، پیش‌نیازهای ضعیف
- خروجی: سطح فعلی (۱-۵) + موضوعات قوی/ضعیف + پیشنهاد شروع + قابلیت تغییر توسط کاربر
"""

from __future__ import annotations

import datetime as _dt
import random
from typing import Any

from backend.learning_path import get_curriculum

# سقف سؤال هر واحد و کل آزمون
_MAX_PER_UNIT = 2
_MAX_TOTAL = 16
_GRADABLE = ("mcq", "tf", "input")

LEVELS = {
    1: "مبتدی — نیاز به تقویت پایه",
    2: "در حال رشد — با تمرین بیشتر",
    3: "متوسط — آمادهٔ ادامهٔ مسیر",
    4: "خوب — کمی جلوتر از مسیر",
    5: "عالی — آمادهٔ چالش",
}

_DIFFICULTY_WEIGHT = {"ساده": 1.0, "متوسط": 1.3, "سخت": 1.6, "چالشی": 1.9}
_FAST_MS = 7000      # سریع‌تر از این + غلط = سرنخ بی‌دقتی
_SLOW_MS = 45000     # کندی شدید = سرنخ عدم تسلط مفهومی


def _fa_units(grade: str) -> list[dict]:
    """فصل‌های کتاب درسیِ همان پایه (بدون سمپاد — تعیین سطح رسمی است)."""
    from backend.learning_content import chapter_units
    return chapter_units(str(grade))


def build_placement_test(grade: str, seed: int | None = None,
                         include_answers: bool = False) -> dict:
    """ساخت آزمون تعیین سطح از تمرین‌های خودِ پایه (بدون نشت پایهٔ دیگر).

    راند ۵۴: پاسخ/توضیح به مرورگر نمی‌رود (تقلب آسان بود)؛ نمره‌دهی سمت
    سرور با grade_placement_results و همان seed انجام می‌شود.
    """
    if str(grade) not in ("7", "8", "9"):
        raise ValueError("پایهٔ نامعتبر است.")
    seed = seed if seed is not None else _dt.date.today().toordinal()
    rng = random.Random(seed)
    questions: list[dict] = []
    units = _fa_units(str(grade))
    for unit in units:
        pool: list[dict] = []
        for lesson in unit.get("lessons") or []:
            for idx, ex in enumerate(lesson.get("exercises") or []):
                if ex.get("type") not in _GRADABLE:
                    continue
                pool.append({
                    "unitId": unit.get("id"),
                    "unitTitle": unit.get("title"),
                    "lessonId": lesson.get("id"),
                    "lessonTitle": lesson.get("title"),
                    "exIndex": idx,
                    "type": ex.get("type"),
                    "q": ex.get("q"),
                    "options": ex.get("options") or [],
                    "answer": ex.get("answer"),
                    "explain": ex.get("explain") or "",
                    "mis": ex.get("mis") or "",
                    "difficulty": ex.get("difficulty") or "متوسط",
                })
        if not pool:
            continue
        # یک ساده + یکی متوسط/سخت (اگر موجود) از هر واحد
        easy = [q for q in pool if q["difficulty"] == "ساده"]
        harder = [q for q in pool if q["difficulty"] != "ساده"]
        rng.shuffle(easy)
        rng.shuffle(harder)
        picked = (easy[:1] + harder[:1])[:_MAX_PER_UNIT]
        questions.extend(picked)
        if len(questions) >= _MAX_TOTAL:
            break
    questions = questions[:_MAX_TOTAL]
    if not questions:
        raise ValueError("برای این پایه تمرین قابل‌استفاده‌ای برای تعیین سطح پیدا نشد.")
    if not include_answers:
        questions = [
            {k: v for k, v in q.items() if k not in ("answer", "explain", "mis")}
            for q in questions
        ]
    return {
        "grade": str(grade),
        "seed": seed,
        "count": len(questions),
        "units": [
            {"id": u.get("id"), "title": u.get("title"), "lessonCount": len(u.get("lessons") or [])}
            for u in units
        ],
        "questions": questions,
    }



_FA_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
_OPTION_LETTERS = ("الف", "ب", "ج", "د")


def _norm_text(v) -> str:
    return str(v if v is not None else "").translate(_FA_DIGITS).strip().lower()


def _letter_of_answer(ans: str):
    a = _norm_text(ans)
    for letter in _OPTION_LETTERS:
        if a == letter or a.startswith(letter + ")") or a.startswith(letter + "."):
            return letter
    return None


def _parse_tf(v):
    if isinstance(v, bool):
        return v
    t = _norm_text(v)
    if t in ("درست", "صحیح", "true", "1", "بله"):
        return True
    if t in ("غلط", "نادرست", "false", "0", "خیر"):
        return False
    return None


def _numeric_value(t: str):
    t = _norm_text(t).replace("٫", ".").replace(",", "")
    try:
        if "/" in t:
            num, den = t.split("/", 1)
            den_v = float(den)
            return float(num) / den_v if den_v else None
        return float(t)
    except (TypeError, ValueError):
        return None


def _is_correct(q: dict, chosen) -> bool:
    """همان منطق چندلایهٔ کلاینت (حرف/اندیس/متن، درست‌غلط، ورودی عددی)."""
    qtype = q.get("type")
    ans = q.get("answer")
    if qtype == "mcq":
        if not isinstance(chosen, int) or isinstance(chosen, bool):
            return False
        ans_s = str(ans if ans is not None else "").strip()
        picked_letter = _OPTION_LETTERS[chosen] if 0 <= chosen < 4 else None
        ans_letter = _letter_of_answer(ans_s)
        if picked_letter and ans_letter:
            return ans_letter == picked_letter
        if ans_s.isdigit():
            return int(ans_s) == chosen
        opts = q.get("options") or []
        if 0 <= chosen < len(opts):
            return _norm_text(opts[chosen]) == _norm_text(ans_s)
        return False
    if qtype == "tf":
        ans_v, pick_v = _parse_tf(ans), _parse_tf(chosen)
        if ans_v is not None and pick_v is not None:
            return ans_v == pick_v
        return bool(ans) == bool(chosen)
    if qtype == "input":
        given = _norm_text(chosen)
        if given and given == _norm_text(ans):
            return True
        gv, av = _numeric_value(given), _numeric_value(str(ans or ""))
        return gv is not None and av is not None and abs(av - gv) < 1e-9
    return False


def grade_placement_results(grade: str, seed, results: list[dict]) -> list[dict]:
    """نمره‌دهی سروری تعیین سطح: آزمون با همان seed بازسازی و هر نتیجه
    با پاسخ واقعی سنجیده می‌شود؛ correct/difficulty/mis از سرور می‌آید."""
    try:
        seed_i = int(seed)
    except (TypeError, ValueError):
        seed_i = None
    test = build_placement_test(grade, seed=seed_i, include_answers=True)
    questions = test["questions"]
    graded = []
    for r in results or []:
        if not isinstance(r, dict):
            continue
        idx = r.get("index")
        if not isinstance(idx, int) or not (0 <= idx < len(questions)):
            continue
        q = questions[idx]
        graded.append({
            "lessonId": q.get("lessonId"), "unitId": q.get("unitId"),
            "unitTitle": q.get("unitTitle"),
            "correct": _is_correct(q, r.get("chosen")),
            "difficulty": q.get("difficulty") or "متوسط",
            "ms": r.get("ms") or 0, "hints": r.get("hints") or 0,
            "mis": q.get("mis") or "", "q": q.get("q") or "",
        })
    if not graded:
        raise ValueError("نتیجه‌ای برای تحلیل ارسال نشد.")
    return graded


def _classify_mistake(item: dict) -> str:
    """نوع خطا: مفهومی / روندی / بی‌دقتی — از mis + زمان پاسخ."""
    mis = str(item.get("mis") or "")
    ms = float(item.get("ms") or 0)
    correct = bool(item.get("correct"))
    if correct:
        return ""
    if ms and ms < _FAST_MS:
        return "بی‌دقتی"
    # برچسب‌های مفهومی رایج
    if any(k in mis for k in ("order", "concept", "meaning", "sign", "inverse", "place", "mixture")):
        return "مفهومی"
    if ms and ms > _SLOW_MS:
        return "مفهومی"
    if any(k in mis for k in ("calc", "arith", "step", "procedure")):
        return "روندی"
    if mis:
        return "مفهومی"
    return "روندی"


def analyze_placement(learning: dict, grade: str, results: list[dict]) -> dict:
    """تحلیل نتایج تعیین سطح و ذخیرهٔ آن در learning.placement.

    results: [{lessonId, unitId, unitTitle, correct, difficulty, ms, hints, mis, q}]
    """
    results = [r for r in (results or []) if isinstance(r, dict)]
    if not results:
        raise ValueError("نتیجه‌ای برای تحلیل ارسال نشد.")

    total = len(results)
    correct_n = sum(1 for r in results if r.get("correct"))
    accuracy = correct_n / total

    # امتیاز وزنی با سختی
    weight_sum = 0.0
    score_sum = 0.0
    for r in results:
        w = _DIFFICULTY_WEIGHT.get(str(r.get("difficulty") or "متوسط"), 1.2)
        weight_sum += w
        if r.get("correct"):
            score_sum += w
    weighted = (score_sum / weight_sum) if weight_sum else 0.0

    # زمان
    times = [float(r.get("ms") or 0) for r in results if r.get("ms")]
    avg_ms = (sum(times) / len(times)) if times else 0.0
    hints_used = sum(int(r.get("hints") or 0) for r in results)

    # هر واحد
    unit_acc: dict[str, dict] = {}
    for r in results:
        uid = str(r.get("unitId") or "")
        if not uid:
            continue
        rec = unit_acc.setdefault(uid, {
            "unitId": uid, "unitTitle": r.get("unitTitle") or "", "correct": 0, "total": 0,
        })
        rec["total"] += 1
        if r.get("correct"):
            rec["correct"] += 1
    units_order: list[str] = []
    unit_meta = {str(u.get("id")): u for u in _fa_units(str(grade))}
    units_order = list(unit_meta.keys())
    unit_rows = []
    for uid in units_order:
        if uid not in unit_acc:
            continue
        rec = unit_acc[uid]
        acc = rec["correct"] / rec["total"] if rec["total"] else 0.0
        rec["accuracy"] = round(acc, 3)
        unit_rows.append(rec)

    strong = [u for u in unit_rows if u["accuracy"] >= 0.75]
    weak = [u for u in unit_rows if u["accuracy"] < 0.5]
    medium = [u for u in unit_rows if 0.5 <= u["accuracy"] < 0.75]

    # ترکیب خطا
    mix = {"مفهومی": 0, "روندی": 0, "بی‌دقتی": 0}
    for r in results:
        kind = _classify_mistake(r)
        if kind:
            mix[kind] = mix.get(kind, 0) + 1

    # سطح ۱-۵ از امتیاز وزنی + تعدیل‌ها
    level = 1
    for lv, bound in ((5, 0.85), (4, 0.7), (3, 0.55), (2, 0.4)):
        if weighted >= bound:
            level = lv
            break
    if avg_ms and avg_ms > _SLOW_MS and level > 1:
        level -= 1  # دقت بالا ولی خیلی کند → سطح مفهومی پایین‌تر
    if mix.get("بی‌دقتی", 0) >= max(2, total // 3) and level < 5:
        pass  # بی‌دقتی سطح را کم نمی‌کند؛ فقط توصیه می‌آورد

    # پیش‌نیازهای ضعیف: واحد‌های زودترِ ضعیف/متوسط که واحد ضعیف بعدی روی آن‌ها بنا شده
    prereq_gaps: list[dict] = []
    weak_ids = {u["unitId"] for u in weak} | {u["unitId"] for u in medium}
    for u in weak:
        idx = units_order.index(u["unitId"]) if u["unitId"] in units_order else 0
        for pid in units_order[:idx]:
            if pid in weak_ids and pid not in [g["unitId"] for g in prereq_gaps]:
                meta = unit_meta.get(pid) or {}
                prereq_gaps.append({
                    "unitId": pid,
                    "unitTitle": meta.get("title") or pid,
                    "reason": f"پیش‌نیازِ فصل ضعیف «{u['unitTitle']}» — خودش هم تضعیف شده",
                })

    # پیشنهاد شروع: اولین واحد ضعیف به ترتیب کتاب؛ اگر همه قوی → شروع از ابتدا با سطح بالا
    start_unit = None
    for uid in units_order:
        if uid in {u["unitId"] for u in weak}:
            start_unit = uid
            break
    if start_unit is None and medium:
        start_unit = medium[0]["unitId"]
    start_unit_title = (unit_meta.get(start_unit) or {}).get("title") if start_unit else ""

    report = {
        "grade": str(grade),
        "at": _dt.datetime.now(_dt.timezone.utc).replace(tzinfo=None).isoformat(),
        "totalQuestions": total,
        "correct": correct_n,
        "accuracy": round(accuracy, 3),
        "weightedScore": round(weighted, 3),
        "avgTimeMs": round(avg_ms),
        "hintsUsed": hints_used,
        "level": level,
        "levelTitle": LEVELS.get(level, ""),
        "units": unit_rows,
        "strongUnits": [{"unitId": u["unitId"], "unitTitle": u["unitTitle"]} for u in strong],
        "weakUnits": [{"unitId": u["unitId"], "unitTitle": u["unitTitle"], "accuracy": u["accuracy"]} for u in weak],
        "mediumUnits": [{"unitId": u["unitId"], "unitTitle": u["unitTitle"]} for u in medium],
        "prereqGaps": prereq_gaps[:3],
        "mistakeMix": mix,
        "recommendedStartUnit": start_unit,
        "recommendedStartUnitTitle": start_unit_title,
        "advice": _advice(level, mix, prereq_gaps, hints_used),
    }
    learning["placement"] = report
    return report


def _advice(level: int, mix: dict, prereq_gaps: list[dict], hints_used: int) -> str:
    parts: list[str] = []
    if level <= 2:
        parts.append("قدم‌به‌قدم جلو برو؛ اول فصل‌های پیشنهادی را محکم کن، سرعت مهم نیست.")
    elif level == 3:
        parts.append("پایه‌ات قابل‌قبول است؛ روی فصل‌های ضعیف تمرین هدفمند انجام بده.")
    else:
        parts.append("عالی! می‌توانی از فصل پیشنهادی شروع کنی و به سؤال‌های چالشی هم سر بزنی.")
    top = max(mix.items(), key=lambda kv: kv[1]) if mix else ("", 0)
    if top[1] > 0:
        if top[0] == "بی‌دقتی":
            parts.append("بخش زیادی از خطاها بی‌دقتی است: قبل از ثبت جواب، یک‌بار دیگر صورت سؤال را بخوان.")
        elif top[0] == "مفهومی":
            parts.append("خطاها بیشتر مفهومی‌اند: قبل از تمرین بعدی، درسنامهٔ همان مبحث را با معلم AI مرور کن.")
        else:
            parts.append("خطاها بیشتر روندی‌اند: مراحل حل را بنویس و گام‌به‌گام چک کن.")
    if prereq_gaps:
        parts.append(f"مهارت پایه‌ای «{prereq_gaps[0]['unitTitle']}» اول تقویت شود.")
    if hints_used >= 3:
        parts.append("استفادهٔ زیاد از راهنما یعنی درسنامه‌ها را یک دور مرور کن.")
    return " ".join(parts[:4])


def override_start(learning: dict, grade: str, unit_id: str) -> dict:
    """کاربر می‌تواند نقطهٔ شروع پیشنهادی را عوض کند.

    شناسهٔ قدیمیِ واحد (قبل از چیدمان فصل‌محور، مثل g7-u13) هم پذیرفته می‌شود و به
    فصلِ همان درس‌ها نگاشت می‌شود."""
    placement = learning.get("placement") or {}
    if not placement:
        raise ValueError("اول تعیین سطح را انجام بده.")
    from backend.learning_content import unit_alias
    unit_id = unit_alias(unit_id) or unit_id
    units = _fa_units(str(grade))
    unit = next((u for u in units if u.get("id") == unit_id), None)
    if not unit:
        raise ValueError("این فصل برای پایهٔ تو معتبر نیست.")
    placement["recommendedStartUnit"] = unit_id
    placement["recommendedStartUnitTitle"] = unit.get("title") or ""
    placement["startOverridden"] = True
    learning["placement"] = placement
    return placement


def placement_summary(learning: dict) -> dict:
    """وضعیت تعیین سطح برای کارت مسیر یادگیری."""
    p = learning.get("placement")
    if not p:
        return {"done": False}
    # شناسهٔ قدیمیِ نقطهٔ شروع (واحدِ قبل از چیدمان فصل‌محور) → فصلِ همان درس‌ها
    start_unit = p.get("recommendedStartUnit")
    start_title = p.get("recommendedStartUnitTitle")
    try:
        from backend.learning_content import get_unit, unit_alias
        aliased = unit_alias(start_unit) if start_unit else None
        if aliased and aliased != start_unit:
            start_unit = aliased
            start_title = (get_unit(aliased) or {}).get("title") or start_title
    except Exception:
        pass
    return {
        "done": True,
        "level": p.get("level"),
        "levelTitle": p.get("levelTitle"),
        "accuracy": p.get("accuracy"),
        "recommendedStartUnit": start_unit,
        "recommendedStartUnitTitle": start_title,
        "strongCount": len(p.get("strongUnits") or []),
        "weakCount": len(p.get("weakUnits") or []),
        "at": p.get("at"),
        "startOverridden": bool(p.get("startOverridden")),
    }
