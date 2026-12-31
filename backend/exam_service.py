"""خدمت آزمون بازطراحی‌شده (راند ۴۵) — سنجش تطبیقی + ریشه‌یابی خطا + مسیر جبرانی
==================================================================================
جریان جدید آزمون — همهٔ تصمیم‌ها سمت سرور:

  POST /api/quiz/exam/start    mode: quick | deep | review | remedy
  GET  /api/quiz/exam/preview  {grade, count, topic_count}
  POST /api/quiz/exam/answer   {exam_id, q_index, answer}
  POST /api/quiz/exam/finish   {exam_id}  → تصحیح سرورمحور + ریشه‌یابی + مسیر جبرانی
  GET  /api/quiz/exam/review/<exam_id>   → مرور سؤال‌به‌سؤال (متن/گزینه/درست/انتخاب/تشریح/شکل)

قوانین کلیدی:
  • تعداد سؤال از پایهٔ کاربر: هفتم ۱۰ / هشتم ۱۲ / نهم ۱۴ (deep = +۶، remedy = ۸)
  • استخر مباحث = فقط مباحث پایهٔ کاربر (TOPIC_GRADES) + سمپاد اگر سمپاد باشد
  • ترکیب سختی ≈ ۳۰٪ آسان / ۴۵٪ متوسط / ۲۵٪ سخت (نگاشت مقاوم برچسب‌های فارسی)
  • گزینه‌ها با seed اختصاصی آزمون سمت سرور بریده/جابجا می‌شوند؛ پاسخ درست
    هرگز پیش از پایان به کلاینت نمی‌رود (فیلد correct/explanation حذف می‌شود)
  • حالت deep تطبیقی است: ۲ غلط پیاپی → سؤال بعدی یک پله آسان‌تر؛ ۳ درست پیاپی
    → یک پله سخت‌تر (تعویضِ سؤالِ بعدیِ سرونشده از همان استخر پایه)
  • کیفیت: سؤال‌های خراب (گزینهٔ تکراری، پاسخ بیرون از بازه) با ستون quality=0
    از انتخاب کنار گذاشته می‌شوند (حذف نمی‌شوند)
"""
from __future__ import annotations

import json

from datetime import datetime as _dt


def _now_iso() -> str:
    return _dt.now(timezone.utc).replace(tzinfo=None).isoformat(sep=" ", timespec="seconds")
import logging
import random
import re
import secrets
import sqlite3
from datetime import datetime, timedelta, timezone

from flask import jsonify, request

from backend.database import get_db, get_serial_primary_key, is_sqlite, _ensure_column_exists
from backend.grade_policy import TOPIC_GRADES, topics_for_grade, normalize_grade, grade_name_fa

logger = logging.getLogger(__name__)

# ═══ پیکربندی تعداد سؤال بر حسب پایه (حالت quick) ═══
GRADE_QUESTION_COUNT = {"7": 10, "8": 12, "9": 14}
DEEP_EXTRA = 6          # حالت عمیق: +۶ سؤال
REMEDY_COUNT = 8        # آزمون جبرانی: ۸ سؤال فقط از مباحث ضعیف

# ترکیب سختی هدف: [آسان، متوسط، سخت]
DIFF_MIX = (0.30, 0.45, 0.25)
# سهم آسانِ مجاز وقتی مبحث بزرگ است (کیفیت: نه همه‌چیز خیلی آسان)
EASY_CAP = 0.30
BIG_TOPIC_THRESHOLD = 12   # مبحث با ≥۱۲ سؤال → «بزرگ»

# ═══ نگاشت مقاوم برچسب سختی → سطل سه‌گانه ═══
_DIFF_EASY = ("خیلی آسان", "آسان", "ساده", "easy", "ساده‌تر")
_DIFF_HARD = ("خیلی سخت", "سخت", "hard", "دشوار", "خیلی دشوار")
DIFF_BUCKET_ORDER = ("easy", "medium", "hard")


def difficulty_bucket(raw) -> str:
    """برچسب سختی بانک (فارسی/انگلیسی/خراب) → 'easy'|'medium'|'hard'."""
    s = str(raw or "").strip().lower()
    for token in _DIFF_EASY:
        if token in s:
            return "easy"
    for token in _DIFF_HARD:
        if token in s:
            return "hard"
    return "medium"      # متوسط + هر برچسب ناشناخته (ازجمله اعداد خردِ بانک)


BUCKET_LABEL_FA = {"easy": "آسان", "medium": "متوسط", "hard": "سخت"}

# ═══ ساخت جدول exams (lazy + idempotent) ═══
_EXAM_SCHEMA_READY = False


def ensure_exam_schema() -> None:
    """ساخت idempotent جدول exams + ستون quality روی questions (اولین استفاده)."""
    global _EXAM_SCHEMA_READY
    if _EXAM_SCHEMA_READY:
        return
    conn = get_db()
    try:
        serial_pk = get_serial_primary_key(conn)
        conn.execute(f"""
        CREATE TABLE IF NOT EXISTS exams(
            id TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL,
            grade TEXT,
            mode TEXT DEFAULT 'quick',
            question_ids TEXT DEFAULT '[]',
            option_orders TEXT DEFAULT '[]',
            served TEXT DEFAULT '[]',
            pending_pool TEXT DEFAULT '[]',
            swaps_count INTEGER DEFAULT 0,
            started_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            finished_at TEXT,
            answers TEXT DEFAULT '[]',
            score REAL,
            result_json TEXT,
            seed INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """)
        conn.execute("CREATE INDEX IF NOT EXISTS idx_exams_user ON exams(user_id)")
        # پرچم کیفیت سؤال (راند ۴۵): 0 = خراب/کنارگذاشته، 1 = خوب (پیش‌فرض)
        _ensure_column_exists(conn, "questions", "quality", "INTEGER DEFAULT 1")
        # شمارندهٔ تعویض‌های تطبیقی (راند ۴۵) — جدول‌های قدیمی هم idempotent اضافه می‌شود
        _ensure_column_exists(conn, "exams", "swaps_count", "INTEGER DEFAULT 0")
        conn.commit()
        _EXAM_SCHEMA_READY = True
        logger.info("exam schema ensured (exams table + questions.quality)")
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        logger.exception("ensure_exam_schema failed")
        raise
    finally:
        conn.close()


# ═══ ابزار: کاربر جاری و مشخصات ═══

def _session_user() -> dict | None:
    """کاربر جاری از نشست + پایه/سمپاد واقعی او."""
    from backend.auth_session import current_user_id
    from backend.database import get_user_by_id
    uid = current_user_id()
    if not uid:
        return None
    user = get_user_by_id(int(uid))
    if not user:
        return None
    u = dict(user)
    u["id"] = int(u["id"])
    # پایهٔ مرجع: users.grade (ثبت‌نام) — نرمال‌سازی ارقام فارسی
    u["grade"] = normalize_grade(u.get("grade")) or "8"
    u["is_sampad"] = bool(int(u.get("is_sampad") or 0))
    return u


def _grade_pool_topics(grade: str, is_sampad: bool) -> list[int]:
    """مباحث مجاز این پایه (+ سمپاد اگر سمپاد باشد)."""
    topics = topics_for_grade(grade)
    if not topics:
        return []
    if not is_sampad:
        topics = [t for t in topics if int(t) < 901]
    return topics


# ═══ انتخاب سؤال ═══

def _clean_option_text(opt: str) -> str:
    """حذف پیشوند «الف)» از متن گزینه (باگ «الف) الف)» بانک)."""
    s = str(opt or "")
    return re.sub(r"^\s*(?:الف|[بجد])\s*\)\s*[\u200e\u200f\u202a-\u202e\u2066-\u2069\u00a0]?\s*", "", s).strip()


def _fetch_question_rows(topic_ids: list[int], exclude_ids: set[int] | None = None) -> list[dict]:
    """همهٔ سؤال‌های سالمِ مباحث داده‌شده (quality!=0، چهارگزینه‌ای، پاسخ در بازه)."""
    if not topic_ids:
        return []
    conn = get_db()
    try:
        marks = ",".join(["%s"] * len(topic_ids))
        rows = conn.execute(
            f"""SELECT q.id, q.topic_id, q.difficulty, q.text, q.options, q.correct,
                       q.explanation, q.qtype, q.figure, q.kind, q.quality, t.title AS topic_title
                FROM questions q JOIN topics t ON t.id = q.topic_id
                WHERE q.topic_id IN ({marks})
                  AND (q.quality IS NULL OR q.quality != 0)
                  AND (q.kind IS NULL OR q.kind = '' OR q.kind = 'mcq')""",
            tuple(int(t) for t in topic_ids),
        ).fetchall()
    finally:
        conn.close()
    out = []
    exclude = exclude_ids or set()
    for r in rows:
        item = dict(r)
        if int(item["id"]) in exclude:
            continue
        try:
            opts = json.loads(item.get("options") or "[]")
        except Exception:
            continue
        if not isinstance(opts, list) or len(opts) < 4:
            continue
        opts = [_clean_option_text(o) for o in opts]
        if len(set(opts)) < 4:            # گزینهٔ تکراری → سؤال خراب
            continue
        correct = item.get("correct")
        if isinstance(correct, str) and correct.strip() in ("الف", "ب", "ج", "د"):
            ci = ("الف", "ب", "ج", "د").index(correct.strip())
        else:
            try:
                ci = int(correct)
            except (TypeError, ValueError):
                continue
            if not (0 <= ci < len(opts)):
                continue
        item["options_list"] = opts
        item["correct_index"] = ci
        item["bucket"] = difficulty_bucket(item.get("difficulty"))
        out.append(item)
    return out


def _select_questions(pool: list[dict], total: int, big_topics: set[int]) -> list[dict]:
    """انتخاب total سؤال: ترکیب سختی هدف + توزیع وزنی بین مباحث + سهمیهٔ آسانِ محدود.

    راند ۴۵ (کیفیت): مبحث بزرگ (≥۱۲ سؤال) حداکثر ~۳۰٪ آسان می‌گیرد تا
    «همه‌چیز خیلی ساده» نشود؛ برای مباحث کوچک سهم آسان آزاد است تا کمبود
    سؤالِ متوسط/سخت، آزمون را خالی نگذارد.
    """
    if not pool:
        return []
    # وزن هر مبحث = تعداد سؤالش (انتخاب وزنی — مباحث بزرگ‌تر سهم بیشتر)
    by_topic: dict[int, list[dict]] = {}
    for q in pool:
        by_topic.setdefault(int(q["topic_id"]), []).append(q)
    topic_weights = {tid: len(qs) for tid, qs in by_topic.items()}

    targets = {
        "easy": max(0, round(total * DIFF_MIX[0])),
        "medium": max(0, round(total * DIFF_MIX[1])),
        "hard": max(0, round(total * DIFF_MIX[2])),
    }
    # جبران گردکردن
    diff = total - sum(targets.values())
    if diff > 0:
        targets["medium"] += diff
    elif diff < 0:
        if targets["hard"] >= -diff:
            targets["hard"] += diff
        else:
            targets["easy"] += diff + targets["hard"]
            targets["hard"] = 0

    rng = random.Random(secrets.randbits(48))
    used: set[int] = set()
    # بانک تولیدی صورت‌های تکراری زیادی دارد؛ یک صورت نباید دوبار در یک آزمون بیاید
    used_texts: set[str] = set()
    picked: list[dict] = []

    def _text_key(q: dict) -> str:
        return " ".join(str(q.get("text") or "").split())

    def _topic_quota_left(tid: int) -> int:
        served_in_topic = sum(1 for q in picked if int(q["topic_id"]) == tid)
        return max(0, topic_weights.get(tid, 0) - served_in_topic)

    def _easy_capped(tid: int) -> bool:
        """مبحث بزرگ: اگر سهم آسانش پر شده، دیگر آسان برندارد."""
        if tid not in big_topics:
            return False
        served = [q for q in picked if int(q["topic_id"]) == tid]
        easy_n = sum(1 for q in served if q["bucket"] == "easy")
        total_topic = len(served) + _topic_quota_left(tid)
        if total_topic <= 0:
            return False
        # فقط وقتی سهم آسانِ بالقوهٔ مبحث از سقف گذشته، آسانِ بعدی ممنوع است
        projected = easy_n / max(1, total_topic)
        return projected >= EASY_CAP and easy_n >= 1

    # راند ۱: هر سطل با وزن مبحث
    for bucket in DIFF_BUCKET_ORDER:
        need = targets[bucket]
        candidates = [q for q in pool if q["bucket"] == bucket and q["id"] not in used]
        # مرتب‌سازی وزنی: مباحث پرترازوه زودتر (stochastic)
        while need > 0 and candidates:
            # راند ۵۲: سؤال‌های باکیفیتِ دست‌نویس (quality=2) وزن ۴ برابر می‌گیرند
            # تا آزمون‌ها به جای قالبی‌ها، از سؤال‌های کتاب‌محور پر شوند.
            weights = [
                topic_weights.get(int(c["topic_id"]), 1) * (25 if c.get("quality") == 2 else 1)
                for c in candidates
            ]
            chosen = rng.choices(candidates, weights=weights, k=1)[0]
            candidates.remove(chosen)
            if chosen["id"] in used or _text_key(chosen) in used_texts:
                continue
            if bucket == "easy" and _easy_capped(int(chosen["topic_id"])):
                continue     # سؤال آسانِ این مبحث بزرگ پر شده — بقیه را امتحان کن
            used.add(chosen["id"])
            used_texts.add(_text_key(chosen))
            picked.append(chosen)
            need -= 1

    # راند ۲: پرکردن باقی‌مانده از هر سطلی (بدون سقف آسان — خلأ نباید بماند)
    remaining = total - len(picked)
    if remaining > 0:
        rest = [q for q in pool if q["id"] not in used]
        # اولویت: سخت > متوسط > آسان (ضد «خیلی ساده»)
        rest.sort(key=lambda q: {"hard": 0, "medium": 1, "easy": 2}[q["bucket"]])
        for q in rest:
            if len(picked) >= total:
                break
            if _text_key(q) in used_texts:
                continue
            used_texts.add(_text_key(q))
            picked.append(q)

    rng.shuffle(picked)
    return picked[:total]


# ═══ جابجایی گزینه‌ها با seed اختصاصی آزمون ═══

def _permute_options(options: list[str], correct_index: int, seed: int) -> tuple[list[str], int, list[int]]:
    """جابجایی سمت سرور گزینه‌ها با seed — خروجی: گزینه‌های جدید، اندیس درست جدید، ترتیب."""
    rng = random.Random(seed)
    order = list(range(len(options)))
    # حداقل یک جابجایی واقعی
    for _attempt in range(8):
        rng.shuffle(order)
        if order != list(range(len(options))):
            break
    new_opts = [options[i] for i in order]
    new_correct = order.index(correct_index)
    return new_opts, new_correct, order


def _question_public_payload(row: dict, new_options: list[str]) -> dict:
    """سؤال برای کلاینت حین آزمون — بدون correct/explanation."""
    figure = None
    raw_fig = row.get("figure") or ""
    if isinstance(raw_fig, str) and raw_fig.strip():
        try:
            figure = json.loads(raw_fig)
        except Exception:
            figure = None
    return {
        "id": int(row["id"]),
        "topic_id": int(row["topic_id"]),
        "topic_title": row.get("topic_title") or "",
        "difficulty": row.get("difficulty") or "متوسط",
        "bucket": row.get("bucket") or "medium",
        "text": row.get("text") or "",
        "options": new_options,
        "qtype": row.get("qtype") or "محاسباتی",
        "figure": figure,
    }


def _question_review_payload(row: dict, new_options: list[str], new_correct: int,
                             selected, is_correct: bool) -> dict:
    """سؤال کامل برای مرور پس از پایان — همهٔ متن‌ها خام؛ کلاینت از quizFormatText رندر می‌کند."""
    pub = _question_public_payload(row, new_options)
    pub.update({
        "correct": new_correct,
        "selected": selected,
        "isCorrect": bool(is_correct),
        "explanation": row.get("explanation") or "",
    })
    return pub


# ═══ حالت‌های آزمون ═══

def _resolve_mode(data: dict, user: dict) -> tuple[str, list[int] | None]:
    """(mode, fixed_topic_ids) — remedy مباحث ضعیف را از body می‌گیرد."""
    mode = str(data.get("mode") or "quick").strip().lower()
    if mode not in ("quick", "deep", "review", "remedy"):
        mode = "quick"
    topics = None
    if mode == "remedy":
        raw = data.get("topic_ids") or []
        try:
            topics = [int(t) for t in raw if str(t).strip().lstrip("-").isdigit()]
        except Exception:
            topics = []
        if not topics:
            mode = "quick"
    return mode, topics


def _exam_total(grade: str, mode: str) -> int:
    base = GRADE_QUESTION_COUNT.get(grade, 12)
    if mode == "deep":
        return base + DEEP_EXTRA
    if mode == "remedy":
        return REMEDY_COUNT
    return base


# ═══ ذخیره/خواندن آزمون ═══

def _load_exam(exam_id: str) -> dict | None:
    conn = get_db()
    try:
        row = conn.execute("SELECT * FROM exams WHERE id = %s", (exam_id,)).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def _save_exam_fields(exam_id: str, fields: dict, raw: dict | None = None) -> None:
    """raw: ستون‌هایی با مقدار SQL خام (مثل CURRENT_TIMESTAMP) — راند ۵۳."""
    conn = get_db()
    try:
        sets = ", ".join([f"{k} = %s" for k in fields] + [f"{k} = {v}" for k, v in (raw or {}).items()])
        conn.execute(f"UPDATE exams SET {sets} WHERE id = %s",
                     tuple(fields.values()) + (exam_id,))
        conn.commit()
    finally:
        conn.close()


def _abandon_open_exams(conn, user_id: int) -> int:
    """راند ۵۳: آزمونِ بازِ قبلی همین کاربر را «رهاشده» می‌بندد.

    شروع آزمون جدید یعنی آزمون قبلی رها شده؛ اگر بسته نشود، ردیف باز می‌ماند و
    گیت ضدتقلب (exams.finished_at IS NULL) هوش مصنوعی کاربر را تا ۲ ساعت قفل می‌کند.
    زمان پایان با ساعت خود دیتابیس نوشته می‌شود — هم‌ساعتِ started_at (قبلاً
    finished_at به UTC و started_at به وقت سرور بود و «پایان قبل از شروع» ثبت می‌شد)."""
    try:
        cur = conn.execute(
            "UPDATE exams SET finished_at = CURRENT_TIMESTAMP, score = 0, result_json = %s"
            " WHERE user_id = %s AND finished_at IS NULL",
            (json.dumps({"abandoned": True, "superseded": True, "total": 0, "correct": 0, "percent": 0}),
             int(user_id)),
        )
        return int(cur.rowcount or 0)
    except Exception:
        logger.exception("abandon stale exams failed")
        return 0


def _rows_by_id(ids: list[int]) -> dict[int, dict]:
    """سطرهای کامل سؤال بر اساس id (برای تصحیح نهایی)."""
    if not ids:
        return {}
    conn = get_db()
    try:
        marks = ",".join(["%s"] * len(ids))
        rows = conn.execute(
            f"""SELECT q.*, t.title AS topic_title FROM questions q
                JOIN topics t ON t.id = q.topic_id WHERE q.id IN ({marks})""",
            tuple(int(i) for i in ids),
        ).fetchall()
    finally:
        conn.close()
    out = {}
    for r in rows:
        item = dict(r)
        try:
            item["options_list"] = [_clean_option_text(o) for o in json.loads(item.get("options") or "[]")]
        except Exception:
            item["options_list"] = []
        corr = item.get("correct")
        if isinstance(corr, str) and corr.strip() in ("الف", "ب", "ج", "د"):
            item["correct_index"] = ("الف", "ب", "ج", "د").index(corr.strip())
        else:
            try:
                item["correct_index"] = int(corr)
            except (TypeError, ValueError):
                item["correct_index"] = -1
        item["bucket"] = difficulty_bucket(item.get("difficulty"))
        out[int(item["id"])] = item
    return out


# ═════════════════════════ روت‌ها ═════════════════════════

def register_exam_routes(app) -> None:
    """ثبت روت‌های /api/quiz/exam/* روی اپ (جدا از app.py تا کوچک بماند)."""

    # ── پیش‌نمایش سبک: پایه/تعداد/مباحث برای کارت شروع ──
    @app.route("/api/quiz/exam/preview", methods=["GET"])
    def exam_preview():
        user = _session_user()
        if not user:
            return jsonify({"success": False, "error": "ابتدا وارد حساب شوید."}), 401
        try:
            ensure_exam_schema()
        except Exception:
            pass
        grade = user["grade"]
        topics = _grade_pool_topics(grade, user["is_sampad"])
        count = _exam_total(grade, "quick")
        return jsonify({
            "success": True,
            "grade": grade,
            "grade_name": grade_name_fa(grade),
            "is_sampad": user["is_sampad"],
            "count": count,
            "deep_count": _exam_total(grade, "deep"),
            "topic_count": len(topics),
        })

    # ── شروع آزمون: سرور همه‌چیز را تعیین می‌کند ──
    @app.route("/api/quiz/exam/start", methods=["POST"])
    def exam_start():
        user = _session_user()
        if not user:
            return jsonify({"success": False, "error": "ابتدا وارد حساب شوید."}), 401
        try:
            ensure_exam_schema()
        except Exception as exc:
            return jsonify({"success": False, "error": f"خطای ساخت جدول آزمون: {exc}"}), 500

        data = request.get_json(silent=True) or {}
        mode, fixed_topics = _resolve_mode(data, user)
        grade = user["grade"]
        total = _exam_total(grade, mode)

        topic_ids = fixed_topics or _grade_pool_topics(grade, user["is_sampad"])
        if not topic_ids:
            return jsonify({"success": False, "error": "مبحثی برای پایهٔ شما یافت نشد."}), 400

        pool = _fetch_question_rows(topic_ids)
        if len(pool) < 4:
            return jsonify({"success": False, "error": "بانک سؤال این پایه فعلاً سؤال کافی ندارد."}), 400

        # مباحث بزرگ (≥۱۲ سؤال) → سقف سهم آسان (ضد «خیلی ساده»)
        topic_sizes: dict[int, int] = {}
        for q in pool:
            topic_sizes[int(q["topic_id"])] = topic_sizes.get(int(q["topic_id"]), 0) + 1
        big_topics = {tid for tid, n in topic_sizes.items() if n >= BIG_TOPIC_THRESHOLD}

        picked = _select_questions(pool, min(total, len(pool)), big_topics)
        if not picked:
            return jsonify({"success": False, "error": "سؤال مناسبی پیدا نشد."}), 400

        exam_id = secrets.token_hex(10)
        seed = secrets.randbits(31)

        # جابجایی گزینه‌ها برای هر سؤال (seed اختصاصی آزمون + اندیس سؤال)
        option_orders: list[list[int]] = []
        public_questions: list[dict] = []
        for qi, row in enumerate(picked):
            new_opts, _nc, order = _permute_options(row["options_list"], row["correct_index"], seed + qi)
            option_orders.append(order)
            public_questions.append(_question_public_payload(row, new_opts))

        # استخر تطبیقی (deep): کل سؤال‌های باقی‌ماندهٔ پایه برای تعویض‌های بعدی
        used_ids = {int(q["id"]) for q in picked}
        if mode == "deep":
            pending = pool[:]
            random.Random(seed).shuffle(pending)
            pending = [q for q in pending if int(q["id"]) not in used_ids]
        else:
            pending = []

        conn = get_db()
        try:
            closed = _abandon_open_exams(conn, user["id"])
            if closed:
                logger.info("exam_start: closed %s stale exam(s) of user %s", closed, user["id"])
            conn.execute(
                """INSERT INTO exams(id, user_id, grade, mode, question_ids, option_orders,
                     served, pending_pool, started_at, answers, seed, created_at)
                   VALUES(%s, %s, %s, %s, %s, %s, %s, %s, CURRENT_TIMESTAMP, '[]', %s, CURRENT_TIMESTAMP)""",
                (exam_id, user["id"], grade, mode,
                 json.dumps([int(q["id"]) for q in picked]),
                 json.dumps(option_orders),
                 json.dumps([{"qid": int(q["id"]), "order": option_orders[qi]} for qi, q in enumerate(picked)]),
                 json.dumps([int(q["id"]) for q in pending]),
                 seed),
            )
            conn.commit()
        except Exception as exc:
            try:
                conn.rollback()
            except Exception:
                pass
            logger.exception("exam_start insert failed")
            return jsonify({"success": False, "error": "خطا در ثبت آزمون"}), 500
        finally:
            conn.close()

        # قفل ضدتقلب AI (راند ۱۱ — هم‌راستا با جریان قدیم)
        try:
            from backend.exam_lock import set_exam_active
            set_exam_active(user["id"], True)
        except Exception:
            pass

        return jsonify({
            "success": True,
            "exam_id": exam_id,
            "mode": mode,
            "grade": grade,
            "total": len(public_questions),
            "adaptive": mode == "deep",
            "questions": public_questions,
        })

    # ── ثبت پاسخ یک سؤال ──
    @app.route("/api/quiz/exam/answer", methods=["POST"])
    def exam_answer():
        user = _session_user()
        if not user:
            return jsonify({"success": False, "error": "ابتدا وارد حساب شوید."}), 401
        data = request.get_json(silent=True) or {}
        exam_id = str(data.get("exam_id") or "")
        try:
            q_index = int(data.get("q_index"))
        except (TypeError, ValueError):
            return jsonify({"success": False, "error": "شمارهٔ سؤال نامعتبر است"}), 400
        answer = data.get("answer")
        if answer is not None:
            try:
                answer = int(answer)
            except (TypeError, ValueError):
                return jsonify({"success": False, "error": "پاسخ نامعتبر است"}), 400

        exam = _load_exam(exam_id)
        if not exam or int(exam["user_id"]) != user["id"]:
            return jsonify({"success": False, "error": "آزمون یافت نشد"}), 404
        if exam.get("finished_at"):
            return jsonify({"success": False, "error": "این آزمون پایان یافته است"}), 400

        served = json.loads(exam.get("served") or "[]")
        if q_index < 0 or q_index >= len(served):
            return jsonify({"success": False, "error": "شمارهٔ سؤال خارج از بازه است"}), 400

        answers = json.loads(exam.get("answers") or "[]")
        while len(answers) <= q_index:
            answers.append(None)
        answers[q_index] = answer
        _save_exam_fields(exam_id, {"answers": json.dumps(answers)})

        # ═══ سنجش تطبیقی (فقط deep): تعویض سؤالِ بعدیِ سرونشده ═══
        swap_note = None
        if exam.get("mode") == "deep" and q_index + 1 < len(served) and (q_index + 1) not in _answered_indexes(answers):
            note = _maybe_adaptive_swap(exam, exam_id, answers, q_index)
            swap_note = note

        return jsonify({"success": True, "adaptive_swap": swap_note})

    # ── پایان + تصحیح سرورمحور + ریشه‌یابی + مسیر جبرانی ──
    @app.route("/api/quiz/exam/finish", methods=["POST"])
    def exam_finish():
        user = _session_user()
        if not user:
            return jsonify({"success": False, "error": "ابتدا وارد حساب شوید."}), 401
        data = request.get_json(silent=True) or {}
        exam_id = str(data.get("exam_id") or "")
        exam = _load_exam(exam_id)
        if not exam or int(exam["user_id"]) != user["id"]:
            return jsonify({"success": False, "error": "آزمون یافت نشد"}), 404
        if exam.get("finished_at"):
            # پایان‌یافته → نتیجهٔ ذخیره‌شده را برگردان (idempotent)
            stored = exam.get("result_json")
            if stored:
                try:
                    return jsonify({"success": True, **json.loads(stored)})
                except Exception:
                    pass
            return jsonify({"success": False, "error": "این آزمون قبلاً تصحیح شده است"}), 400

        result = _grade_and_store(user, exam, client_elapsed=data.get("elapsed_sec"))
        try:
            _remember_exam_in_shared_memory(user, exam, result)
        except Exception:
            pass   # حافظه هرگز تصحیح آزمون را نشکند
        return jsonify({"success": True, **result})

    # ── راند ۴۹: رهاکردن آزمون (خروج وسط آزمون / بستن مرورگر) ──
    # بدون این، آزمون روی سرور باز می‌ماند و گیت ضدتقلب AI کاربر را
    # برای همیشه قفل می‌کند («آزمون زومبی»).
    @app.route("/api/quiz/exam/abandon", methods=["POST"])
    def exam_abandon():
        user = _session_user()
        if not user:
            return jsonify({"success": False, "error": "ابتدا وارد حساب شوید."}), 401
        data = request.get_json(silent=True) or {}
        exam_id = str(data.get("exam_id") or "")
        exam = _load_exam(exam_id)
        if not exam or int(exam["user_id"]) != user["id"]:
            return jsonify({"success": False, "error": "آزمون یافت نشد"}), 404
        if exam.get("finished_at"):
            return jsonify({"success": True, "already": True})
        try:
            conn = get_db()
            try:
                conn.execute(
                    "UPDATE exams SET finished_at = CURRENT_TIMESTAMP, score = 0, result_json = %s"
                    " WHERE id = %s AND user_id = %s AND finished_at IS NULL",
                    (
                        json.dumps({"abandoned": True, "total": 0, "correct": 0, "percent": 0}),
                        exam_id, user["id"],
                    ),
                )
                conn.commit()
            finally:
                conn.close()
        except Exception as exc:
            return jsonify({"success": False, "error": f"خطا در بستن آزمون: {exc}"}), 500
        # راند ۴۹: آزادسازی قفل درون‌حافظه‌ای هم‌زمان با بستن رکورد؛
        # وگرنه قفل تا TTL (۷۵ دقیقه) می‌ماند و AI کاربر بسته است.
        try:
            from backend.exam_lock import set_exam_active
            set_exam_active(user["id"], False)
        except Exception:
            pass
        return jsonify({"success": True})

    # ── مرور سؤال‌به‌سؤال آزمون پایان‌یافته ──
    @app.route("/api/quiz/exam/review/<exam_id>")
    def exam_review(exam_id: str):
        user = _session_user()
        if not user:
            return jsonify({"success": False, "error": "ابتدا وارد حساب شوید."}), 401
        exam = _load_exam(str(exam_id))
        if not exam or int(exam["user_id"]) != user["id"]:
            return jsonify({"success": False, "error": "آزمون یافت نشد"}), 404
        if not exam.get("finished_at"):
            return jsonify({"success": False, "error": "مرور فقط پس از پایان آزمون ممکن است"}), 400
        stored = exam.get("result_json")
        if not stored:
            return jsonify({"success": False, "error": "نتیجهٔ این آزمون موجود نیست"}), 404
        try:
            payload = json.loads(stored)
        except Exception:
            return jsonify({"success": False, "error": "نتیجهٔ آزمون خراب است"}), 500
        return jsonify({"success": True, "exam_id": exam["id"], "questions": payload.get("details") or []})

    # ── مرور آزمون با هوش مصنوعی (راند ۴۵) ──
    @app.route("/api/ai/exam-review", methods=["POST"])
    def ai_exam_review():
        user = _session_user()
        if not user:
            return jsonify({"success": False, "error": "ابتدا وارد حساب شوید."}), 401
        data = request.get_json(silent=True) or {}
        exam_id = str(data.get("exam_id") or "")
        exam = _load_exam(exam_id)
        if not exam or int(exam["user_id"]) != user["id"]:
            return jsonify({"success": False, "error": "آزمون یافت نشد"}), 404
        # قانون: AI هرگز آزمونِ در جریان را نمی‌بیند
        if not exam.get("finished_at"):
            return jsonify({"success": False,
                            "error": "در طول آزمون، کمک هوش مصنوعی غیرفعال است"}), 403
        stored = exam.get("result_json")
        try:
            result = json.loads(stored or "{}")
        except Exception:
            result = {}

        review_text, source = _ai_exam_review_text(user, exam, result)
        try:
            _remember_ai_review_in_shared_memory(user, exam, result, review_text[:240])
        except Exception:
            pass
        return jsonify({"success": True, "source": source, "review": review_text})


# ═══ متن مرور AI (یا فالبک معلم‌سبکِ بدون AI) ═══

def _ai_exam_review_text(user: dict, exam: dict, result: dict) -> tuple[str, str]:
    """مرور معلم‌سبک فارسی از نتیجهٔ ذخیره‌شده — AI اگر کلید باشد، وگرنه قالب ایستا."""
    weak = result.get("weak_topics") or []
    topics = result.get("topics") or []
    total = int(result.get("total") or 0)
    correct = int(result.get("correct") or 0)
    score20 = result.get("score20") or 0
    mode = exam.get("mode") or "quick"
    grade = exam.get("grade") or user["grade"]
    adaptive = result.get("adaptive") or {}

    weak_lines = []
    for w in weak[:4]:
        types = "، ".join(f"{e.get('fa') or e.get('type')} ({e.get('count')})" for e in (w.get("error_types") or [])[:2])
        weak_lines.append(f"- {w.get('title')} (مبحث {w.get('topic_id')}): {w.get('wrong')} غلط از {w.get('total')}"
                          + (f" — نوع خطا: {types}" if types else ""))
    weak_block = "\n".join(weak_lines) if weak_lines else "- مبحث ضعیف مشخصی پیدا نشد — عملکرد شما متعادل بود."
    topic_lines = [f"- {t.get('title')}: {t.get('correct')} از {t.get('total')} درست ({t.get('percent')}٪)"
                   for t in topics[:8]]
    topic_block = "\n".join(topic_lines) if topic_lines else "-"

    system_prompt = (
        "تو یک معلم ریاضی فارسی‌زبان و باتجربه برای دانش‌آموزان پایهٔ هفتم تا نهم هستی. "
        "بر اساس کارنامهٔ آزمون، یک مرور مهربان و انگیزشی بنویس: ۱) جمع‌بندی عملکرد، "
        "۲) ریشه‌یابی خطاها (نوع خطا + مبحث)، ۳) دو-سه توصیهٔ مشخص و قابل انجام، "
        "۴) مسیر جبرانی پیشنهادی. لحن صمیمی، بدون سرزنش، با امضا در انتها. حداکثر ۲۵۰ کلمه."
    )
    user_msg = (
        f"کارنامهٔ آزمون ریاضی (پایهٔ {grade_name_fa(grade)}، حالت {mode}):\n"
        f"- تعداد سؤال: {total} — درست: {correct} — نمره از ۲۰: {score20}\n"
        f"- تحلیل مبحث‌به‌مبحث:\n{topic_block}\n"
        f"- مباحث ضعیف و نوع خطاها:\n{weak_block}\n"
        + (f"- آزمون تطبیقی بود: {adaptive.get('swaps')} تعویض سؤال، سطح پایانی {adaptive.get('final_level')}\n" if adaptive else "")
    )

    try:
        from backend.chat_ai import _ai_chat, get_chat_config
        cfg = get_chat_config()
        if cfg.get("configured"):
            content, err, _model = _ai_chat(
                [{"role": "system", "content": system_prompt},
                 {"role": "user", "content": user_msg}],
                reasoning_effort="low", feature="explain", timeout=25, retries=0, max_tokens=1200,
            )
            if content and not err:
                return content, "ai"
    except Exception:
        logger.exception("AI exam review failed — falling back to static template")

    # ── فالبک ایستا (بدون کلید/آفلاین) — با دادهٔ واقعی کار می‌کند ──
    pct = result.get("percent") or 0
    if pct >= 80:
        head = f"آفرین! با {pct}٪ درست ({correct} از {total}) این آزمون را عالی جلو رفتی. 🎉"
    elif pct >= 50:
        head = f"عملکرد قابل قبول: {pct}٪ ({correct} از {total}). جای رشد داری ولی مسیر درستی را می‌روی. 💪"
    else:
        head = f"این آزمون {pct}٪ ({correct} از {total}) شد — نگران نباش؛ ریشه‌یابی کردم و مسیر جبرانی آماده است. 🌱"

    advice_lines = []
    for w in weak[:3]:
        top_err = (w.get("error_types") or [{}])[0]
        err_fa = top_err.get("fa") or ""
        advice = "مفهوم اصلی مبحث را یک بار از درس‌نامه مرور کن و بعد تمرین‌های جبرانی را حل کن."
        if "علامت" in err_fa:
            advice = "در محاسبات، علامت منفی را با دقت جابه‌جا کن — هر مرحله یک بار بازبینی کن."
        elif "یک واحد" in err_fa or "off" in err_fa:
            advice = "در جمع و تفریق، یک‌واحدی‌ها را با خط‌کش عددی چک کن تا خطای ±۱ از بین برود."
        elif "هیچکدام" in err_fa:
            advice = "قبل از انتخاب «هیچ‌کدام»، محاسبه را تا انتها انجام بده؛ این گزینه آخرین انتخاب است نه اولین."
        advice_lines.append(f"- **{w.get('title')}** {w.get('wrong')} غلط از {w.get('total')}"
                            + (f" ({err_fa})" if err_fa else "") + f": {advice}")
    advice_block = "\n".join(advice_lines) if advice_lines else "- خطای الگوداری پیدا نشد — ادامه بده!"

    remedy = result.get("remedy") or []
    remedy_lines = []
    for r in remedy[:3]:
        lessons = " و ".join(l.get("title") or "" for l in (r.get("lessons") or [])[:2])
        remedy_lines.append(f"- {r.get('title')}: درس‌های «{lessons}»" if lessons else f"- {r.get('title')}")
    remedy_block = "\n".join(remedy_lines) if remedy_lines else "- همین مسیر را ادامه بده؛ مبحث ضعیف خاصی نیست."

    fallback = (
        f"## مرور آزمون شما 🧑‍🏫\n\n{head}\n\n"
        f"### ریشه‌یابی خطاها\n{advice_block}\n\n"
        f"### مسیر جبرانی پیشنهادی\n{remedy_block}\n\n"
        f"### گام بعدی\nاز دکمهٔ «شروع تمرین جبرانی» در همین صفحه استفاده کن تا آزمونی "
        f"فقط از مباحث ضعیفت ساخته شود. هر روز ۱۵ دقیقه تمرین هدفمند، بهتر از دو ساعت بی‌برنامه است. ✍️"
    )
    return fallback, "fallback"


# ═══ کمکی‌های تطبیقی ═══

def _answered_indexes(answers: list) -> set[int]:
    return {i for i, a in enumerate(answers) if a is not None}


def _maybe_adaptive_swap(exam: dict, exam_id: str, answers: list, just_answered: int) -> dict | None:
    """قانون دوخطا/سه‌درست: ۲ غلط پیاپی → سؤال بعدی یک پله آسان‌تر؛ ۳ درست پیاپی → یک پله سخت‌تر.

    سؤال بعدیِ «سرونشده» (بدون پاسخ) از pending pool با سختی هدف عوض می‌شود؛
    سقف: هر مبحث باید حداقل یک سؤالِ سروشده نگه دارد.
    خروجی: یادداشت تعویض {index, direction} یا None.
    """
    try:
        served = json.loads(exam.get("served") or "[]")
        pending_ids = [int(i) for i in json.loads(exam.get("pending_pool") or "[]")]
    except Exception:
        return None
    if not pending_ids or just_answered + 1 >= len(served):
        return None
    next_idx = just_answered + 1
    if next_idx in _answered_indexes(answers):
        return None     # بعدی جواب داده شده — تعویض بی‌معناست

    # نتیجهٔ سؤال‌های پاسخ‌دادهٔ متوالی از آخر
    graded: list[bool] = []
    rows = _rows_by_id([int(s.get("qid")) for s in served if s.get("qid")])
    for i in range(len(served) - 1, -1, -1):
        a = answers[i] if i < len(answers) else None
        if a is None:
            if len(graded) >= 2:
                break
            continue
        s = served[i]
        row = rows.get(int(s.get("qid")))
        if not row:
            continue
        order = s.get("order") or []
        try:
            perm = list(range(len(row["options_list"])))
            for pos, src in enumerate(order):
                if src < len(perm):
                    perm[pos] = src
            # معکوس جابجایی: گزینهٔ انتخاب‌شدهٔ کاربر → اندیس اصلی
            correct_after = perm.index(row["correct_index"]) if row["correct_index"] in perm else -1
        except Exception:
            correct_after = row["correct_index"]
        graded.append(a == correct_after)
        if len(graded) >= 3:
            break

    direction = None
    if len(graded) >= 2 and not graded[0] and not graded[1]:
        direction = -1          # دو غلط پیاپی → آسان‌تر
    elif len(graded) >= 3 and graded[0] and graded[1] and graded[2]:
        direction = +1          # سه درست پیاپی → سخت‌تر
    if direction is None:
        return None

    served_rows = rows
    target_row = served_rows.get(int(served[next_idx].get("qid")))
    if not target_row:
        return None
    current_bucket = target_row.get("bucket") or "medium"
    ci = DIFF_BUCKET_ORDER.index(current_bucket)
    want = DIFF_BUCKET_ORDER[min(len(DIFF_BUCKET_ORDER) - 1, max(0, ci + direction))]
    if want == current_bucket:
        return None

    # سقف: مبحثِ سؤالِ بعدی نباید بدون سؤالِ سروشده بماند
    topic_of_next = int(target_row["topic_id"])
    served_topics = [int(served_rows.get(int(s.get("qid")) or 0, {}).get("topic_id") or 0) for s in served]
    if served_topics.count(topic_of_next) <= 1:
        return None

    pending_rows = _rows_by_id(pending_ids)
    candidates = [r for r in pending_rows.values()
                  if r.get("bucket") == want and int(r["topic_id"]) == topic_of_next]
    if not candidates:
        return None

    new_row = random.choice(candidates)
    seed = int(exam.get("seed") or 0)
    new_opts, _nc, new_order = _permute_options(new_row["options_list"], new_row["correct_index"], seed + next_idx)

    # جایگزینی در served / question_ids / option_orders / pending
    conn = get_db()
    try:
        row = conn.execute("SELECT question_ids, option_orders, served, pending_pool FROM exams WHERE id = %s",
                           (exam_id,)).fetchone()
        if not row:
            return None
        q_ids = json.loads(row["question_ids"] or "[]")
        orders = json.loads(row["option_orders"] or "[]")
        served = json.loads(row["served"] or "[]")
        pending = json.loads(row["pending_pool"] or "[]")
        if next_idx >= len(served) or next_idx >= len(q_ids):
            return None
        old_qid = int(q_ids[next_idx])
        q_ids[next_idx] = int(new_row["id"])
        if next_idx < len(orders):
            orders[next_idx] = new_order
        served[next_idx] = {"qid": int(new_row["id"]), "order": new_order}
        if old_qid not in pending:
            pending.append(old_qid)
        if int(new_row["id"]) in pending:
            pending.remove(int(new_row["id"]))
        conn.execute(
            "UPDATE exams SET question_ids=%s, option_orders=%s, served=%s, pending_pool=%s, "
            "swaps_count = COALESCE(swaps_count, 0) + 1 WHERE id=%s",
            (json.dumps(q_ids), json.dumps(orders), json.dumps(served), json.dumps(pending), exam_id),
        )
        conn.commit()
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        logger.exception("adaptive swap failed")
        return None
    finally:
        conn.close()

    return {"index": next_idx, "direction": "easier" if direction < 0 else "harder",
            "question": _question_public_payload(new_row, new_opts)}


# ═══ تصحیح نهایی + ریشه‌یابی + مسیر جبرانی ═══

def _error_type_heuristic(row: dict, chosen_index: int | None, options: list[str]) -> str:
    """ریشه‌یابی خطا از دادهٔ سؤال — برچسب نوع خطا برای هر پاسخ غلط.

    • off_by_one  → پاسخ عددیِ انتخابی، یکی بیشتر/کمتر از پاسخ درست است
    • sign_flip   → قرینهٔ علامتِ پاسخ عددی درست (−x به‌جای x)
    • none_option → گزینهٔ «هیچ‌کدام» انتخاب شده
    • concept     → خطای مفهومی (پیش‌فرض)
    """
    if chosen_index is None:
        return "skipped"
    try:
        correct_text = str(options[row["correct_index"]] if 0 <= row["correct_index"] < len(options) else "")
        chosen_text = str(options[chosen_index] if 0 <= chosen_index < len(options) else "")
        num_re = re.compile(r"(-?\d+(?:[./]\d+)?)")

        def _nums(s: str) -> list[float]:
            out = []
            for m in num_re.finditer(str(s).replace("۰۱۲۳۴۵۶۷۸۹"[-1], "9")):
                t = m.group(1).replace("٫", ".")
                if "/" in t:
                    a, _, b = t.partition("/")
                    try:
                        v = float(a) / float(b) if float(b) else float(a)
                    except Exception:
                        continue
                else:
                    try:
                        v = float(t)
                    except Exception:
                        continue
                out.append(v)
            return out

        cn, cct = _nums(correct_text), _nums(chosen_text)
        if cn and cct:
            c0, u0 = cn[0], cct[0]
            if abs(u0 - c0) == 1:
                return "off_by_one"
            if u0 == -c0 and c0 != 0:
                return "sign_flip"
        if "هیچ" in chosen_text or " none " in chosen_text.lower():
            return "none_option"
    except Exception:
        pass
    return "concept"


ERROR_TYPE_FA = {
    "off_by_one": "خطای محاسبهای یک واحد (off-by-one)",
    "sign_flip": "بی‌توجهی به علامت منفی",
    "none_option": "گریز به گزینهٔ «هیچکدام»",
    "concept": "خطای مفهومی",
    "skipped": "بی‌پاسخ",
}


def _grade_and_store(user: dict, exam: dict, client_elapsed=None) -> dict:
    """تصحیح سرورمحور: هرگز به پاسخ کلاینت اعتماد نمی‌شود."""
    from backend.gamification import _load_state, _save_state, award_xp
    from backend.learning_path import _apply_elo_results, update_quest_progress, register_activity_xp

    exam_id = exam["id"]
    served = json.loads(exam.get("served") or "[]")
    answers = json.loads(exam.get("answers") or "[]")
    q_ids = [int(s.get("qid")) for s in served]
    rows = _rows_by_id(q_ids)

    details: list[dict] = []
    topic_stats: dict[int, dict] = {}
    diff_stats: dict[str, dict] = {b: {"total": 0, "correct": 0} for b in DIFF_BUCKET_ORDER}

    for i, s_entry in enumerate(served):
        qid = int(s_entry.get("qid"))
        row = rows.get(qid)
        if not row:
            continue
        order = s_entry.get("order") or []
        opts_orig = row["options_list"]
        # بازسازی گزینه‌های جابجاشده (order[pos] = اندیس منبع)
        try:
            new_opts = [opts_orig[src] if src < len(opts_orig) else "" for src in order]
        except Exception:
            new_opts = opts_orig
        if len(new_opts) < 4:
            new_opts = opts_orig
        # اندیس درست در چیدمان جدید
        try:
            new_correct = order.index(row["correct_index"])
        except ValueError:
            new_correct = row["correct_index"]

        ans = answers[i] if i < len(answers) else None
        is_correct = ans is not None and int(ans) == int(new_correct)
        details.append(_question_review_payload(row, new_opts, new_correct, ans, is_correct))

        tid = int(row["topic_id"])
        st = topic_stats.setdefault(tid, {"topic_id": tid, "title": row.get("topic_title") or "",
                                          "total": 0, "correct": 0, "wrong": 0, "error_types": []})
        st["total"] += 1
        b = row.get("bucket") or "medium"
        diff_stats[b]["total"] += 1
        if is_correct:
            st["correct"] += 1
            diff_stats[b]["correct"] += 1
        else:
            st["wrong"] += 1
            st["error_types"].append(_error_type_heuristic(row, ans, new_opts))

    total = len(details)
    correct_n = sum(1 for d in details if d["isCorrect"])
    score20 = round((correct_n / total) * 20, 2) if total else 0.0
    percent = round((correct_n / total) * 100, 1) if total else 0.0

    # زمان آزمون
    started = exam.get("started_at")
    elapsed_sec = None
    try:
        if started:
            fmts = ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M:%S.%f", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M:%S.%f")
            st_dt = None
            for f in fmts:
                try:
                    st_dt = datetime.strptime(str(started), f)
                    break
                except ValueError:
                    continue
            if st_dt:
                # راند ۴۷: started_at با ساعتِ نشست دیتابیس نوشته می‌شود (پستگرس: محلی)؛
                # کم‌کردنِ utcnow از آن منفی و بعد صفر می‌شد («زمان: ۰:۰۰»). هر دو مبنا
                # محاسبه و تنها مقدار معتبر (نامنفی و کمتر از ۶ ساعت) پذیرفته می‌شود.
                candidates = (
                    (datetime.now(timezone.utc).replace(tzinfo=None) - st_dt).total_seconds(),
                    (datetime.now() - st_dt).total_seconds(),
                )
                valid = [int(c) for c in candidates if 0 <= c <= 6 * 3600]
                elapsed_sec = min(valid) if valid else None
        if isinstance(client_elapsed, (int, float)) and not isinstance(client_elapsed, bool):
            client_elapsed = int(client_elapsed)
            if 0 <= client_elapsed <= 6 * 3600:
                elapsed_sec = client_elapsed      # کرنومتر خودِ دانش‌آموز دقیق‌تر است
    except Exception:
        elapsed_sec = None

    # ═══ ریشه‌یابی: مباحث ضعیف (≥۱ غلط و درصد درست < ۶۰٪) ═══
    weak_topics = []
    for st in topic_stats.values():
        if st["total"] and st["wrong"] > 0 and (st["correct"] / st["total"]) < 0.6:
            agg: dict[str, int] = {}
            for et in st["error_types"]:
                agg[et] = agg.get(et, 0) + 1
            weak_topics.append({
                "topic_id": st["topic_id"],
                "title": st["title"],
                "wrong": st["wrong"],
                "total": st["total"],
                "error_types": [{"type": k, "count": v, "fa": ERROR_TYPE_FA.get(k, k)}
                                for k, v in sorted(agg.items(), key=lambda kv: -kv[1])],
            })
    weak_topics.sort(key=lambda w: -(w["wrong"] / max(1, w["total"])))

    # ═══ مسیر جبرانی: ۲ درس بعدی از مسیر یادگیری + ۲ سؤال تمرینی ═══
    remedy = _build_remedy(user, weak_topics, exclude_ids=set(q_ids))
    topic_rows = [
        {"topic_id": st["topic_id"], "title": st["title"],
         "correct": st["correct"], "wrong": st["wrong"], "total": st["total"],
         "percent": round((st["correct"] / st["total"]) * 100, 1) if st["total"] else 0}
        for st in topic_stats.values()
    ]
    topic_rows.sort(key=lambda t: t["topic_id"])

    # ═══ سنجش تطبیقی: گزارش تعویض‌ها + سطح پایانی ═══
    adaptive = {"swaps": 0, "final_level": "medium", "enabled": exam.get("mode") == "deep"}
    if exam.get("mode") == "deep":
        try:
            swaps = int(exam.get("swaps_count") or 0)
        except (TypeError, ValueError):
            swaps = 0
        adaptive["swaps"] = int(swaps)
        # سطح پایانی: سطل غالبِ سؤال‌های آخر
        last_buckets = [rows.get(int(s.get("qid")), {}).get("bucket") or "medium" for s in served[-3:]]
        if last_buckets:
            counts = {b: last_buckets.count(b) for b in set(last_buckets)}
            adaptive["final_level"] = max(counts.items(), key=lambda kv: kv[1])[0]
        else:
            adaptive["final_level"] = "medium"

    result = {
        "exam_id": exam_id,
        "mode": exam.get("mode") or "quick",
        "grade": exam.get("grade") or user["grade"],
        "total": total,
        "correct": correct_n,
        "wrong": total - correct_n,
        "score20": score20,
        "percent": percent,
        "elapsed_sec": elapsed_sec,
        "topics": topic_rows,
        "difficulty": {b: {**diff_stats[b], "label": BUCKET_LABEL_FA[b]} for b in DIFF_BUCKET_ORDER},
        "adaptive": adaptive,
        "weak_topics": weak_topics,
        "remedy": remedy,
        "details": details,
    }

    # ═══ ثبت در quizHistory (هم‌شکل submit-results تا تب «آزمون‌های من» نشانش دهد) ═══
    try:
        state = _load_state(user["id"])
        learning = state.get("learning") or {}
        # Elo per topic
        by_topic: dict[int, list[dict]] = {}
        for d in details:
            tid = d.get("topic_id")
            if tid is None:
                continue
            by_topic.setdefault(int(tid), []).append(
                {"correct": bool(d["isCorrect"]), "difficulty": d.get("difficulty")})
        for tid, items in by_topic.items():
            _apply_elo_results(learning, tid, items, k=16)
        update_quest_progress(learning, "quiz")

        now_iso = datetime.now(timezone.utc).replace(tzinfo=None).isoformat()
        gam = register_activity_xp(learning, 0)
        _alog = state.get("activityLog") if isinstance(state.get("activityLog"), list) else []
        _alog.insert(0, {"type": "quiz", "title": "ثبت آزمون هوشمند", "at": now_iso})
        state["activityLog"] = _alog[:500]

        # details هم‌شکل راند ۴۴ (history tab فیلدهای text/options/selected/correct/isCorrect می‌خواند)
        hist_details = [{
            "text": d["text"],
            "options": d["options"],
            "selected": d["selected"],
            "correct": d["correct"],
            "isCorrect": d["isCorrect"],
            "topic_id": d["topic_id"],
            "topic_title": d["topic_title"],
            "difficulty": d["difficulty"],
            "qtype": d["qtype"],
            "figure": d.get("figure"),
            "explanation": d["explanation"],
        } for d in details]
        _qh = state.get("quizHistory") if isinstance(state.get("quizHistory"), list) else []
        _qh.append({
            "at": now_iso,
            "total": total,
            "correct": correct_n,
            "score20": score20,
            "smart": True,
            "details": hist_details,
            "exam_token": exam_id,
            "mode": exam.get("mode") or "quick",
            "adaptive": adaptive,
            "weak_topics": weak_topics,
            "remedy": remedy,
        })
        state["quizHistory"] = _qh[-100:]
        _save_state(user["id"], state)
    except Exception:
        logger.exception("exam history/state write failed")

    # XP یک‌بار (سرورمحور): ۳ پایه + ۲ به‌ازای هر پاسخ درست
    xp_award = (3 if total else 0) + 2 * correct_n
    try:
        new_xp = award_xp(user["id"], xp_award, update_streak=False)
    except Exception:
        new_xp = None
        xp_award = 0
    result["xpAward"] = xp_award
    result["xp"] = new_xp

    # آزادسازی قفل AI
    try:
        from backend.exam_lock import set_exam_active
        set_exam_active(user["id"], False)
    except Exception:
        pass

    # راند ۵۳: finished_at با ساعت دیتابیس (هم‌ساعتِ started_at)؛ نسخهٔ ISO در result_json است.
    _save_exam_fields(exam_id, {
        "score": score20,
        "result_json": json.dumps(result, ensure_ascii=False),
    }, raw={"finished_at": "CURRENT_TIMESTAMP"})
    return result


def _build_remedy(user: dict, weak_topics: list[dict], exclude_ids: set[int]) -> list[dict]:
    """برای هر مبحث ضعیف: ۲ درس بعدی از مسیر یادگیری + ۲ سؤال تمرینی (خارج از این آزمون)."""
    remedy: list[dict] = []
    if not weak_topics:
        return remedy
    # درس‌ها از مسیر یادگیری پایهٔ کاربر
    lessons_by_topic: dict[int, list[dict]] = {}
    try:
        from backend.learning_path import get_path_with_progress
        from backend.gamification import _load_state
        state = _load_state(user["id"])
        path = get_path_with_progress(state, user["grade"], is_sampad=user["is_sampad"],
                                      track=("sampad" if user["is_sampad"] else "main"))
        for unit in path.get("units") or []:
            for lesson in unit.get("lessons") or []:
                # راند ۵۳: درسِ برچسب‌دار فقط زیر مبحث خودش می‌نشیند (قبلاً هر درس زیر
                # همهٔ مباحث فصل می‌رفت و جبران، درسِ بی‌ربط پیشنهاد می‌داد).
                own = lesson.get("topicId")
                for tid in ([own] if own else (unit.get("topicIds") or [])):
                    lessons_by_topic.setdefault(int(tid), []).append({
                        "id": lesson.get("id"), "title": lesson.get("title") or "",
                        "state": lesson.get("state") or "",
                        "ownTopic": bool(own),
                    })
    except Exception:
        logger.exception("remedy: learning path lookup failed")

    conn = get_db()
    try:
        for w in weak_topics[:4]:      # حداکثر ۴ مبحث ضعیف
            tid = int(w["topic_id"])
            lessons = lessons_by_topic.get(tid, [])
            # «۲ درس بعدی»: اولین درس‌های ناتمام، وگرنه دو درس اول
            next_lessons = [l for l in lessons if l.get("state") != "done"][:2] or lessons[:2]
            # ۲ سؤال تمرینی از همین مبحث (خارج از آزمون، کیفیت‌خورده)
            rows = conn.execute(
                """SELECT id FROM questions WHERE topic_id = %s
                     AND (quality IS NULL OR quality != 0)
                     AND (kind IS NULL OR kind = '' OR kind = 'mcq')
                     AND correct IN ('الف','ب','ج','د')
                     AND options LIKE '[%%'
                     ORDER BY (CASE WHEN quality = 2 THEN 0 ELSE 1 END), RANDOM() LIMIT 6""",
                (tid,),
            ).fetchall()
            practice = [int(r["id"]) for r in rows if int(r["id"]) not in exclude_ids][:2]
            remedy.append({
                "topic_id": tid,
                "title": w["title"],
                "lessons": [{"id": l["id"], "title": l["title"]} for l in next_lessons],
                "practice": practice,
            })
    except Exception:
        logger.exception("remedy build failed")
    finally:
        conn.close()
    return remedy


# ═══ راند ۴۹: نوشتن نتیجهٔ آزمون و مرورِ AI در حافظهٔ مشترک ═══

def _remember_exam_in_shared_memory(user: dict, exam: dict, result: dict) -> None:
    """پایان هر آزمون → نقاط ضعف/قوت در حافظهٔ مشترک؛ همهٔ هوش‌ها می‌بینند."""
    from backend.ai_memory import remember
    uid = int(user["id"])
    weak = (result.get("weak_topics") or [])[:3]
    for w in weak:
        remember(
            uid, "weak_topic",
            f"در آزمون {exam.get('mode') or 'quick'} در «{w.get('title')}» "
            f"{w.get('wrong')} از {w.get('total')} غلط داشت",
            context={"topic_id": w.get("topic_id"), "exam_id": exam.get("id")},
            importance=4, actor="quiz_review",
        )
    topics = result.get("topics") or []
    strong = [t for t in topics if (t.get("percent") or 0) >= 80 and (t.get("total") or 0) >= 2][:2]
    for t in strong:
        remember(
            uid, "strength",
            f"در «{t.get('title')}» قوی است ({t.get('correct')} از {t.get('total')} درست)",
            context={"topic_id": t.get("topic_id")},
            importance=3, actor="quiz_review",
        )
    pct = result.get("percent") or 0
    remember(
        uid, "event",
        f"نتیجهٔ آزمون {exam.get('mode') or 'quick'}: {pct}٪ ({result.get('correct') or 0}/{result.get('total') or 0} درست)",
        context={"exam_id": exam.get("id"), "percent": pct},
        importance=2, actor="quiz_review",
    )


def _remember_ai_review_in_shared_memory(user: dict, exam: dict, result: dict, text: str) -> None:
    """بینش مرور AI در حافظهٔ مشترک ثبت شود تا بقیهٔ هوش‌ها هم بدانند."""
    from backend.ai_memory import remember
    remember(
        int(user["id"]), "insight",
        text or "مرور آزمون ثبت شد",
        context={"exam_id": exam.get("id"), "mode": exam.get("mode")},
        importance=3, actor="quiz_review",
    )
