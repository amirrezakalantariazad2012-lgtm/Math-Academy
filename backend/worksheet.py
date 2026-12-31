# -*- coding: utf-8 -*-
"""کاربرگ/آزمون چاپی (راند ۵ — Stream D) — مکمل آزمون آنلاین exam_service.

آزمون موجود (exam_service/exam_lock) آنلاین و تطبیقی است و خروجی چاپی ندارد؛
این ماژول همان بانک سؤال را به کاربرگ A4 قابل چاپ تبدیل می‌کند، بدون تکرار
منطق آزمون آنلاین:

  GET  /api/worksheet/topics    مباحث مجاز پایهٔ کاربر (+ سمپاد اگر سمپاد باشد)
  POST /api/worksheet/generate  {grade?, topic_ids, count, difficulty?, seed?, title?}
                                → {questions (بدون پاسخ), answer_key (جداگانه)}

قوانین:
  • احراز هویت الزامی است؛ پایهٔ درخواستی باید پایهٔ خود کاربر باشد
    (مدیر/معلم مستثنا) — نشت محتوای پایهٔ دیگر و IDOR ممکن نیست، چون
    هیچ رکورد ذخیره‌شده‌ای با شناسهٔ قابل حدس وجود ندارد (stateless).
  • مباحث سمپاد (۹۰۱+) فقط برای دانش‌آموز سمپاد/مدیر.
  • سؤال‌ها یکتا (بدون تکرار متن)، توزیع تقریباً برابر بین مباحث انتخابی،
    و کلید پاسخ دقیقاً متناظر با همان سؤال‌ها و همان ترتیب است.
  • مباحث ۲۴/۲۵/۲۶ (مجموعه‌ها/عبارت‌های گویا/عددهای اول) تا پیش از ثبت در
    grade_policy/seed هم از فایل بانک extra_r5_gaps.json خوانده می‌شوند و
    پس از seed شدن، با حذف تکراری بر اساس متن، دوباره شمرده نمی‌شوند.
"""
from __future__ import annotations

import json
import logging
import os
import random
import re

from flask import Blueprint, jsonify, request

logger = logging.getLogger("backend.worksheet")

worksheet_bp = Blueprint("worksheet", __name__)

LETTERS = ("الف", "ب", "ج", "د")
MIN_COUNT, MAX_COUNT = 1, 50
MAX_TOPICS = 12

# مباحث تازهٔ راند ۵ — پس از ثبت رسمی در grade_policy.TOPIC_GRADES این
# نگاشت پشتیبان بی‌اثر می‌شود (مقادیر رسمی اولویت دارند).
_EXTRA_TOPIC_GRADES = {24: ["9"], 25: ["9"], 26: ["7", "8"]}
_EXTRA_TOPIC_TITLES = {
    24: "مجموعه‌ها (پایهٔ نهم)",
    25: "عبارت‌های گویا (پایهٔ نهم)",
    26: "عددهای اول و شمارنده‌ها",
}
_EXTRA_BANK_PATH = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "..",
    "data", "questionbank", "extra_r5_gaps.json",
)

_DIFFICULTY_ALIASES = {
    "easy": "easy", "آسان": "easy", "خیلی آسان": "easy",
    "medium": "medium", "متوسط": "medium",
    "hard": "hard", "سخت": "hard", "خیلی سخت": "hard",
    "mixed": None, "ترکیبی": None, "": None, None: None,
}
_BUCKET_FA = {"easy": "آسان", "medium": "متوسط", "hard": "سخت"}


def _topic_grades() -> dict[int, list[str]]:
    from backend.grade_policy import TOPIC_GRADES
    merged = dict(_EXTRA_TOPIC_GRADES)
    merged.update(TOPIC_GRADES)  # رسمی اولویت دارد
    return merged


def _session_user() -> dict | None:
    try:
        from backend.auth_session import current_user_id
        from backend.database import get_user_by_id
        uid = current_user_id()
        if not uid:
            return None
        row = get_user_by_id(int(uid))
        if not row:
            return None
        from backend.grade_policy import normalize_grade
        u = dict(row)
        u["id"] = int(u["id"])
        u["grade"] = normalize_grade(u.get("grade"))
        u["is_sampad"] = bool(int(u.get("is_sampad") or 0))
        u["is_staff"] = str(u.get("role") or "user").strip().lower() in (
            "admin", "teacher")
        return u
    except Exception:
        logger.exception("worksheet session lookup failed")
        return None


def _allowed_topics(grade: str, is_sampad: bool, is_staff: bool) -> list[int]:
    return sorted(
        tid for tid, grades in _topic_grades().items()
        if grade in grades and (tid < 901 or is_sampad or is_staff)
    )


def _clean_option(opt: str) -> str:
    # پیشوند گزینه در بانک یکدست نیست: «الف)»، «(الف)»، «الف -»، «الف.»
    return re.sub(
        r"^\s*\(?\s*(?:الف|[بجد])\s*\)?\s*[).\-ـ:]\s*",
        "", str(opt or "")).strip()


def _clean_text(text: str) -> str:
    """شمارهٔ پیشوندی بانک («۱. …»/«1) …») حذف می‌شود تا شماره فقط یک بار
    (از رندر کاربرگ/کلید) بیاید و «۱. ۱» ساخته نشود."""
    return re.sub(
        r"^\s*(?:سؤال|سوال)?\s*[0-9۰-۹]+\s*[.)\-ـ:]\s*",
        "", str(text or "")).strip()


def _norm_text(s: str) -> str:
    return re.sub(r"\s+", "", str(s or ""))


def _valid_question(q: dict) -> bool:
    opts = q.get("options") or []
    if len(opts) != 4 or q.get("correct") not in LETTERS:
        return False
    cleaned = [_norm_text(_clean_option(o)) for o in opts]
    return bool(q.get("text")) and len(set(cleaned)) == 4 and all(cleaned)


def _load_pool(topic_ids: list[int]) -> list[dict]:
    """سؤال‌های سالم مباحث از دیتابیس + فایل بانک راند ۵ (بدون تکرار متن)."""
    pool: list[dict] = []
    seen: set[str] = set()

    def _add(q: dict) -> None:
        key = _norm_text(q.get("text"))
        if key and key not in seen and _valid_question(q):
            seen.add(key)
            pool.append(q)

    try:
        from backend.database import get_db
        conn = get_db()
        try:
            marks = ",".join(["%s"] * len(topic_ids))
            rows = conn.execute(
                f"""SELECT q.id, q.topic_id, q.difficulty, q.text, q.options,
                           q.correct, q.explanation, t.title AS topic_title
                    FROM questions q JOIN topics t ON t.id = q.topic_id
                    WHERE q.topic_id IN ({marks})
                      AND COALESCE(q.quality, 1) != 0""",
                tuple(topic_ids),
            ).fetchall()
        finally:
            conn.close()
        for r in rows:
            d = dict(r)
            try:
                options = json.loads(d.get("options") or "[]")
            except (TypeError, ValueError):
                continue
            _add({
                "id": d["id"], "topic_id": int(d["topic_id"]),
                "topic_title": d.get("topic_title") or "",
                "difficulty": d.get("difficulty") or "",
                "text": d.get("text") or "", "options": options,
                "correct": str(d.get("correct") or "").strip(),
                "explanation": d.get("explanation") or "",
            })
    except Exception:
        logger.exception("worksheet DB pool load failed")

    # فایل بانک مباحث تازه (پیش/پس از seed — تکراری‌ها با متن حذف می‌شوند)
    wanted = set(topic_ids) & set(_EXTRA_TOPIC_TITLES)
    if wanted:
        try:
            with open(_EXTRA_BANK_PATH, encoding="utf-8") as fh:
                bank = json.load(fh)
            for topic in bank.get("mabahith", []):
                tid = int(topic.get("id") or 0)
                if tid not in wanted:
                    continue
                for q in topic.get("soalat") or []:
                    _add({
                        "id": f"bank-{tid}-{q.get('shomareh')}",
                        "topic_id": tid,
                        "topic_title": topic.get("onvan") or _EXTRA_TOPIC_TITLES[tid],
                        "difficulty": q.get("sakhtgi") or "",
                        "text": q.get("matn") or "",
                        "options": list(q.get("gozineha") or []),
                        "correct": str(q.get("gozine_sahih") or "").strip(),
                        "explanation": q.get("pasaakh_tashrihi") or "",
                    })
        except (OSError, ValueError):
            logger.exception("worksheet extra bank load failed")
    return pool


def select_worksheet(pool: list[dict], topic_ids: list[int], count: int,
                     difficulty: str | None = None,
                     seed: int | None = None) -> list[dict]:
    """انتخاب یکتا و متوازن بین مباحث؛ خالص و قابل تست.

    برمی‌گرداند دقیقاً count سؤال، یا کمتر اگر استخر کافی نباشد
    (تصمیم خطا با صداکننده است). گزینه‌ها جابه‌جا نمی‌شوند تا کلید
    پاسخ بانک عیناً معتبر بماند.
    """
    from backend.exam_service import difficulty_bucket
    rng = random.Random(seed)
    by_topic: dict[int, list[dict]] = {tid: [] for tid in topic_ids}
    seen: set[str] = set()
    for q in pool:
        tid = int(q["topic_id"])
        if tid not in by_topic:
            continue
        if difficulty and difficulty_bucket(q.get("difficulty")) != difficulty:
            continue
        key = _norm_text(q.get("text"))
        if not key or key in seen or not _valid_question(q):
            continue
        seen.add(key)
        by_topic[tid].append(q)
    for tid in by_topic:
        rng.shuffle(by_topic[tid])
    picked: list[dict] = []
    # round-robin: سهم مباحث حداکثر یک سؤال اختلاف دارد (تا وقتی استخر هست)
    while len(picked) < count:
        progressed = False
        for tid in topic_ids:
            if len(picked) >= count:
                break
            if by_topic[tid]:
                picked.append(by_topic[tid].pop())
                progressed = True
        if not progressed:
            break
    return picked


def _resolve_grade(user: dict, raw_grade) -> tuple[str | None, tuple | None]:
    """پایهٔ نهایی یا (None, پاسخ خطا). دانش‌آموز فقط پایهٔ خودش."""
    from backend.grade_policy import normalize_grade
    if raw_grade is None or str(raw_grade).strip() == "":
        grade = user.get("grade")
    else:
        grade = normalize_grade(raw_grade)
        if grade is None:
            return None, (jsonify({"success": False,
                                    "error": "پایهٔ تحصیلی نامعتبر است."}), 400)
    if grade is None:
        return None, (jsonify({"success": False,
                                "error": "پایهٔ تحصیلی کاربر مشخص نیست."}), 400)
    if not user["is_staff"] and grade != user.get("grade"):
        return None, (jsonify({"success": False,
                                "error": "فقط برای پایهٔ خودت می‌توانی کاربرگ بسازی."}), 403)
    return grade, None


@worksheet_bp.route("/api/worksheet/topics", methods=["GET"])
def worksheet_topics():
    user = _session_user()
    if not user:
        return jsonify({"success": False, "error": "ابتدا وارد شوید."}), 401
    grade, err = _resolve_grade(user, request.args.get("grade"))
    if err:
        return err
    allowed = _allowed_topics(grade, user["is_sampad"], user["is_staff"])
    titles = dict(_EXTRA_TOPIC_TITLES)
    counts: dict[int, int] = {}
    try:
        from backend.database import get_db
        conn = get_db()
        try:
            for r in conn.execute(
                    "SELECT t.id, t.title, COUNT(q.id) AS c FROM topics t "
                    "LEFT JOIN questions q ON q.topic_id = t.id "
                    "AND COALESCE(q.quality, 1) != 0 GROUP BY t.id, t.title").fetchall():
                d = dict(r)
                titles[int(d["id"])] = d["title"]
                counts[int(d["id"])] = int(d["c"] or 0)
        finally:
            conn.close()
    except Exception:
        logger.exception("worksheet topics load failed")
    # شمارش مباحث تازه از فایل بانک، اگر هنوز seed نشده‌اند
    pool_extra = _load_pool([t for t in allowed if t in _EXTRA_TOPIC_TITLES])
    extra_counts: dict[int, int] = {}
    for q in pool_extra:
        extra_counts[q["topic_id"]] = extra_counts.get(q["topic_id"], 0) + 1
    for tid, c in extra_counts.items():
        # اگر هنوز seed نشده، شمارش فایل بانک؛ وگرنه شمارش دیتابیس (بدون دوباره‌شماری)
        counts[tid] = max(counts.get(tid, 0), c)
    from backend.grade_policy import grade_name_fa
    return jsonify({
        "success": True, "grade": grade, "grade_name": grade_name_fa(grade),
        "topics": [{"id": tid, "title": titles.get(tid, f"مبحث {tid}"),
                    "question_count": counts.get(tid, 0)} for tid in allowed],
    })


@worksheet_bp.route("/api/worksheet/generate", methods=["POST"])
def worksheet_generate():
    user = _session_user()
    if not user:
        return jsonify({"success": False, "error": "ابتدا وارد شوید."}), 401
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"success": False, "error": "بدنهٔ درخواست نامعتبر است."}), 400

    grade, err = _resolve_grade(user, payload.get("grade"))
    if err:
        return err

    raw_topics = payload.get("topic_ids")
    if not isinstance(raw_topics, list) or not raw_topics:
        return jsonify({"success": False,
                        "error": "دست‌کم یک مبحث انتخاب کن."}), 400
    if len(raw_topics) > MAX_TOPICS:
        return jsonify({"success": False,
                        "error": f"حداکثر {MAX_TOPICS} مبحث می‌توان انتخاب کرد."}), 400
    topic_ids: list[int] = []
    for raw in raw_topics:
        if isinstance(raw, bool) or not isinstance(raw, (int, str)) \
                or not str(raw).strip().lstrip("-").isdigit():
            return jsonify({"success": False, "error": "شناسهٔ مبحث نامعتبر است."}), 400
        tid = int(raw)
        if tid not in topic_ids:
            topic_ids.append(tid)
    allowed = set(_allowed_topics(grade, user["is_sampad"], user["is_staff"]))
    if any(tid not in allowed for tid in topic_ids):
        return jsonify({"success": False,
                        "error": "مبحث انتخابی برای این پایه مجاز نیست."}), 403

    raw_count = payload.get("count", 10)
    if isinstance(raw_count, bool) or not isinstance(raw_count, (int, str)) \
            or not str(raw_count).strip().isdigit():
        return jsonify({"success": False, "error": "تعداد سؤال نامعتبر است."}), 400
    count = int(raw_count)
    if not MIN_COUNT <= count <= MAX_COUNT:
        return jsonify({"success": False,
                        "error": f"تعداد سؤال باید بین {MIN_COUNT} تا {MAX_COUNT} باشد."}), 400

    raw_diff = payload.get("difficulty")
    if raw_diff is not None and not isinstance(raw_diff, str):
        return jsonify({"success": False, "error": "سطح سختی نامعتبر است."}), 400
    diff_key = raw_diff.strip() if isinstance(raw_diff, str) else raw_diff
    if diff_key not in _DIFFICULTY_ALIASES:
        return jsonify({"success": False, "error": "سطح سختی نامعتبر است."}), 400
    difficulty = _DIFFICULTY_ALIASES[diff_key]

    seed = payload.get("seed")
    if seed is not None and (isinstance(seed, bool) or not isinstance(seed, int)
                             or not 0 <= seed <= 2**31 - 1):
        return jsonify({"success": False, "error": "بذر تصادفی نامعتبر است."}), 400

    title = payload.get("title") or "کاربرگ ریاضی"
    if not isinstance(title, str):
        return jsonify({"success": False, "error": "عنوان نامعتبر است."}), 400
    title = re.sub(r"[<>]", "", title).strip()[:80] or "کاربرگ ریاضی"

    pool = _load_pool(topic_ids)
    picked = select_worksheet(pool, topic_ids, count, difficulty, seed)
    if len(picked) < count:
        return jsonify({
            "success": False,
            "error": "برای این انتخاب سؤال کافی در بانک نیست؛ تعداد را کم کن "
                     "یا مبحث/سختی دیگری انتخاب کن.",
            "available": len(picked),
        }), 422

    from backend.grade_policy import grade_name_fa
    questions, answer_key = [], []
    for i, q in enumerate(picked, start=1):
        options = [_clean_option(o) for o in q["options"]]
        questions.append({
            "n": i, "id": q["id"], "topic_id": q["topic_id"],
            "topic_title": q["topic_title"], "difficulty": q["difficulty"],
            "text": _clean_text(q["text"]), "options": options,
        })
        answer_key.append({
            "n": i, "id": q["id"], "correct": q["correct"],
            "correct_text": options[LETTERS.index(q["correct"])],
            "explanation": _clean_text(q["explanation"]),
        })
    return jsonify({
        "success": True, "title": title, "grade": grade,
        "grade_name": grade_name_fa(grade),
        "difficulty": _BUCKET_FA.get(difficulty, "ترکیبی"),
        "count": len(questions),
        "questions": questions, "answer_key": answer_key,
    })
