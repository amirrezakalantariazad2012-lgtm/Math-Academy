"""المپیاد ریاضی — هفته‌های المپیاد + ستاره + لیدربورد (راند ۴۶)
==================================================================================
جریان المپیاد (مکمل جریان آزمون راند ۴۵ — همان قرارداد‌ها):

  GET  /api/olympiad/state           وضعیت: enabled (app_settings) + هفته‌ها + پیشرفت کاربر
  GET  /api/olympiad/week/<id>       ۸ سؤال از مباحث همان هفته (بدون لو رفتن پاسخ)
  POST /api/olympiad/week/<id>/submit  تصحیح سرورمحور + ستاره (۵۰٪→۱، ۷۵٪→۲، ۹۵٪→۳)
  GET  /api/olympiad/leaderboard     ۲۰ نفر برتر بر پایهٔ مجموع ستاره‌ها
  POST /api/admin/olympiad/toggle    (ادمین) روشن/خاموش کردن المپیاد
  POST /api/admin/olympiad/weeks     (ادمین) بازنویسی هفته‌ها (عنوان/ترتیب/مباحث)

قوانین کلیدی:
  • enabled از ردیف app_settings با کلید olympiad_enabled خوانده می‌شود (پیش‌فرض '0')
  • جدول olympiad_weeks در اولین فراخوانی با ۱۰ هفته از مباحث موجود بانک seed می‌شود
    (idempotent — مثل ensure_exam_schema)
  • انتخاب سؤال همان رویهٔ exam_service است: quality != 0، چهارگزینه‌ای سالم،
    گزینه‌ها با seed سمت سرور جابجا می‌شوند و پاسخ درست هرگز پیش از تصحیح نمی‌رود
  • ستاره‌ها در olympiad_progress ذخیره می‌شوند؛ XP فقط یک‌بار برای هر هفته
  • فرمت سؤال/نتیجه هم‌شکل /api/quiz/exam/start و /api/quiz/exam/finish است
"""
from __future__ import annotations

import json
import logging
import secrets
from datetime import datetime

from flask import Blueprint, jsonify, request

from backend.database import get_db, get_upsert_query

logger = logging.getLogger(__name__)

# ═══ تنظیمات ═══
SETTING_KEY = "olympiad_enabled"
WEEK_QUESTION_COUNT = 8

# آستانه‌های ستاره (درصد)
STAR_1 = 50.0
STAR_2 = 75.0
STAR_3 = 95.0

# XP: یک‌بار برای هر هفته (۲۰ + ۵ به‌ازای هر ستاره)
XP_BASE = 20
XP_PER_STAR = 5

# ═══ seed هفته‌ها — ۱۰ هفته از مباحث عادی موجود بانک (چرخشی بین هر سه پایه)
# مباحث ۱..۲۳ همگی در بانک local.db وجود دارند (۹۰۱+ سمپاد است و عمداً کنار گذاشته شد)
_WEEK_TOPIC_POOL = [
    [1, 9, 5],        # هفته ۱ — حساب، جبر، توان
    [2, 3, 4],        # هفته ۲ — معادله، تجزیه، فیثاغورس
    [6, 20, 13],      # هفته ۳ — آمار، استدلال، الگوها
    [7, 10, 16],      # هفته ۴ — دایره، هم‌نهشتی، خطوط موازی
    [8, 19, 14],      # هفته ۵ — بردار، مختصات، مساحت
    [11, 12, 15],     # هفته ۶ — ریشه‌گیری، درصد، حجم
    [17, 18, 21],     # هفته ۷ — تشابه، نماد علمی، هندسه هفتم
    [22, 23, 9],      # هفته ۸ — هندسه هشتم/نهم، جبر
    [1, 6, 20],       # هفته ۹ — حساب، احتمال، حل مسئله
    [2, 5, 10],       # هفته ۱۰ — معادله، توان، هم‌نهشتی
]

_WEEK_TITLE_FA = [
    "هفتهٔ ۱ — گرم‌کردن: حساب و جبر",
    "هفتهٔ ۲ — معادله و هندسهٔ قائم‌زاویه",
    "هفتهٔ ۳ — داده‌ها و استدلال",
    "هفتهٔ ۴ — هندسهٔ دایره و مثلث",
    "هفتهٔ ۵ — بردار و اندازه‌ها",
    "هفتهٔ ۶ — ریشه، درصد و حجم",
    "هفتهٔ ۷ — تشابه و هندسهٔ پایه",
    "هفتهٔ ۸ — هندسهٔ پیشرفته و جبر",
    "هفتهٔ ۹ — جامع: حساب و احتمال",
    "هفتهٔ ۱۰ — فینال: معادله و مثلث",
]


def stars_for_percent(percent: float) -> int:
    """درصد → ستاره: ≥۹۵→۳، ≥۷۵→۲، ≥۵۰→۱، کمتر→۰."""
    if percent >= STAR_3:
        return 3
    if percent >= STAR_2:
        return 2
    if percent >= STAR_1:
        return 1
    return 0


# ═══ schema — lazy + idempotent (مثل ensure_exam_schema) ═══
_SCHEMA_READY = False


def ensure_olympiad_schema() -> None:
    """ساخت idempotent جدول‌های olympiad_weeks/olympiad_progress + seed هفته‌ها."""
    global _SCHEMA_READY
    if _SCHEMA_READY:
        return
    # دیباگ R45-4: پیش‌نیاز — ستون questions.quality را می‌سازد (روی بانک تازهٔ
    # سرور، مسیر exam هنوز اجرا نشده و _fetch_question_rows بدون این ستون 500 می‌دهد)
    from backend.exam_service import ensure_exam_schema
    ensure_exam_schema()
    from backend.database import get_serial_primary_key
    conn = get_db()
    serial_pk = get_serial_primary_key(conn)
    try:
        conn.execute(f"""
        CREATE TABLE IF NOT EXISTS olympiad_weeks(
            id {serial_pk},
            title TEXT NOT NULL,
            topic_ids TEXT DEFAULT '[]',
            active INTEGER DEFAULT 1
        )
        """)
        conn.execute(f"""
        CREATE TABLE IF NOT EXISTS olympiad_progress(
            id {serial_pk},
            user_id INTEGER NOT NULL,
            week_id INTEGER NOT NULL,
            score REAL,
            stars INTEGER DEFAULT 0,
            finished_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        """)
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_olympiad_progress_user ON olympiad_progress(user_id)")
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_olympiad_progress_week ON olympiad_progress(user_id, week_id)")
        conn.commit()
        _seed_weeks(conn)
        _SCHEMA_READY = True
        logger.info("olympiad schema ensured (weeks + progress tables)")
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        logger.exception("ensure_olympiad_schema failed")
        raise
        raise
    finally:
        conn.close()


def _seed_weeks(conn) -> None:
    """seed تنبل: فقط وقتی جدول هفته‌ها خالی است، ۱۰ هفته از مباحث موجود بانک."""
    row = conn.execute("SELECT COUNT(*) AS n FROM olympiad_weeks").fetchone()
    if row and int(row["n"]) > 0:
        return
    # فقط مباحثی که واقعاً در بانک سؤال دارند
    try:
        existing = {int(r["id"]) for r in
                    conn.execute("SELECT id FROM topics").fetchall()}
    except Exception:
        existing = set()
    for i, topics in enumerate(_WEEK_TOPIC_POOL, start=1):
        usable = [t for t in topics if not existing or t in existing]
        if not usable:                       # بانک خالی/ناشناخته — همان seed اولیه
            usable = list(topics)
        conn.execute(
            "INSERT INTO olympiad_weeks(id, title, topic_ids, active) VALUES (%s, %s, %s, 1)",
            (i, _WEEK_TITLE_FA[i - 1], json.dumps(usable)),
        )
    conn.commit()
    logger.info("olympiad weeks seeded (%d weeks)", len(_WEEK_TOPIC_POOL))


# ═══ ابزار: تنظیمات + کاربر جاری ═══

def _get_setting(key: str, default: str = "") -> str:
    try:
        conn = get_db()
        try:
            row = conn.execute("SELECT value FROM app_settings WHERE key = %s", (key,)).fetchone()
        finally:
            conn.close()
        return (row["value"] if row else default) or default
    except Exception:
        logger.debug("app_settings read failed for key=%s", key, exc_info=True)
        return default


def _set_setting(key: str, value: str) -> None:
    conn = get_db()
    try:
        query = get_upsert_query(
            conn,
            "INSERT OR REPLACE INTO app_settings(key, value) VALUES (%s, %s)",
            "INSERT INTO app_settings(key, value) VALUES (%s, %s) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        conn.execute(query, (key, value))
        conn.commit()
    finally:
        conn.close()


def olympiad_enabled() -> bool:
    return _get_setting(SETTING_KEY, "0").strip() in ("1", "true", "True", "yes")


def _session_user() -> dict | None:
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
    return u


def _require_admin() -> tuple[dict | None, tuple | None]:
    """(user, error_response) — فقط ادمین."""
    user = _session_user()
    if not user:
        return None, (jsonify({"success": False, "error": "ابتدا وارد حساب شوید."}), 401)
    try:
        from backend.challenges import is_admin_user
        if not is_admin_user(user["id"]):
            return None, (jsonify({"success": False, "error": "فقط ادمین مجاز است."}), 403)
    except Exception:
        logger.exception("is_admin_user check failed")
        return None, (jsonify({"success": False, "error": "خطای بررسی دسترسی."}), 500)
    return user, None


# ═══ هفته‌ها و پیشرفت ═══

def _load_weeks(active_only: bool = True) -> list[dict]:
    conn = get_db()
    try:
        if active_only:
            rows = conn.execute(
                "SELECT id, title, topic_ids, active FROM olympiad_weeks WHERE active = 1 ORDER BY id"
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT id, title, topic_ids, active FROM olympiad_weeks ORDER BY id"
            ).fetchall()
    finally:
        conn.close()
    out = []
    for r in rows:
        try:
            topics = [int(t) for t in json.loads(r["topic_ids"] or "[]")]
        except Exception:
            topics = []
        out.append({"id": int(r["id"]), "title": r["title"], "topic_ids": topics,
                    "active": bool(int(r["active"] or 0))})
    return out


def _load_week(week_id: int) -> dict | None:
    weeks = _load_weeks(active_only=False)
    for w in weeks:
        if w["id"] == int(week_id) and w["active"]:
            return w
    return None


def _user_progress(user_id: int) -> list[dict]:
    """بهترین رکورد هر هفته برای کاربر."""
    conn = get_db()
    try:
        rows = conn.execute(
            """SELECT week_id, MAX(stars) AS stars, MAX(score) AS score,
                      MAX(finished_at) AS finished_at, COUNT(*) AS attempts
                 FROM olympiad_progress WHERE user_id = %s GROUP BY week_id""",
            (int(user_id),),
        ).fetchall()
    finally:
        conn.close()
    out = []
    for r in rows:
        out.append({
            "week": int(r["week_id"]),
            "stars": int(r["stars"] or 0),
            "score": float(r["score"] or 0),
            "finished_at": str(r["finished_at"] or ""),
            "attempts": int(r["attempts"] or 0),
        })
    return out


# ═══ انتخاب و جابجایی سؤال — همان رویهٔ exam_service ═══

def _clean_option_text(opt: str) -> str:
    import re
    s = str(opt or "")
    return re.sub(
        r"^\s*(?:الف|[بجد])\s*\)\s*[\u200e\u200f\u202a-\u202e\u2066-\u2069\u00a0]?\s*", "", s).strip()


def _fetch_question_rows(topic_ids: list[int]) -> list[dict]:
    """سؤال‌های سالمِ مباحث هفته (quality != 0، چهارگزینه‌ای، پاسخ در بازه)."""
    if not topic_ids:
        return []
    conn = get_db()
    try:
        marks = ",".join(["%s"] * len(topic_ids))
        rows = conn.execute(
            f"""SELECT q.id, q.topic_id, q.difficulty, q.text, q.options, q.correct,
                       q.explanation, q.qtype, q.figure, t.title AS topic_title
                FROM questions q JOIN topics t ON t.id = q.topic_id
                WHERE q.topic_id IN ({marks})
                  AND (q.quality IS NULL OR q.quality != 0)
                  AND (q.kind IS NULL OR q.kind = '' OR q.kind = 'mcq')""",
            tuple(int(t) for t in topic_ids),
        ).fetchall()
    finally:
        conn.close()
    out = []
    for r in rows:
        item = dict(r)
        try:
            opts = json.loads(item.get("options") or "[]")
        except Exception:
            continue
        if not isinstance(opts, list) or len(opts) < 4:
            continue
        opts = [_clean_option_text(o) for o in opts]
        if len(set(opts)) < 4:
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
        out.append(item)
    return out


def _permute_options(options: list[str], correct_index: int, seed: int):
    import random
    rng = random.Random(seed)
    order = list(range(len(options)))
    for _attempt in range(8):
        rng.shuffle(order)
        if order != list(range(len(options))):
            break
    new_opts = [options[i] for i in order]
    new_correct = order.index(correct_index)
    return new_opts, new_correct, order


def _question_public_payload(row: dict, new_options: list[str]) -> dict:
    """سؤال برای کلاینت — بدون correct/explanation (هم‌شکل exam_service)."""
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
        "text": row.get("text") or "",
        "options": new_options,
        "qtype": row.get("qtype") or "محاسباتی",
        "figure": figure,
    }


# ═══ ساخت بلوپرینت ═══

def create_olympiad_blueprint() -> Blueprint:
    """بلوپرینت المپیاد — در app.py رجیستر می‌شود:

        from backend.olympiad import create_olympiad_blueprint
        app.register_blueprint(create_olympiad_blueprint())
    """
    bp = Blueprint("olympiad", __name__)

    # ── وضعیت: enabled + هفته‌ها + پیشرفت کاربر ──
    @bp.route("/api/olympiad/state", methods=["GET"])
    def olympiad_state():
        # دیباگ راند ۴۵: مهمان‌ها هم بدون ۴۰۱ وضعیت خام می‌گیرند.
        # داشبورد مهمان این روت را می‌خواند تا فقط بداند دکمهٔ المپیاد
        # نمایش داده شود یا نه؛ enabled عمومی است، هفته‌ها/پیشرفت
        # فقط برای کاربر واردشده.
        user = _session_user()
        try:
            ensure_olympiad_schema()
        except Exception as exc:
            return jsonify({"success": False, "error": f"خطای ساخت جدول المپیاد: {exc}"}), 500

        enabled = olympiad_enabled()
        weeks = []
        progress = []
        if enabled and user:
            weeks = _load_weeks(active_only=True)
            progress = _user_progress(user["id"])

        # عنوان مباحث برای چیپ‌های هر کارت هفته
        topic_titles: dict[int, str] = {}
        if weeks:
            all_topics = sorted({t for w in weeks for t in w["topic_ids"]})
            if all_topics:
                conn = get_db()
                try:
                    marks = ",".join(["%s"] * len(all_topics))
                    rows = conn.execute(
                        f"SELECT id, title FROM topics WHERE id IN ({marks})",
                        tuple(all_topics)).fetchall()
                    topic_titles = {int(r["id"]): r["title"] for r in rows}
                finally:
                    conn.close()

        weeks_payload = []
        for w in weeks:
            prog = next((p for p in progress if p["week"] == w["id"]), None)
            weeks_payload.append({
                "id": w["id"],
                "title": w["title"],
                "topics": w["topic_ids"],
                "topic_titles": {str(t): topic_titles.get(t, "") for t in w["topic_ids"]},
                "question_count": WEEK_QUESTION_COUNT,
                "stars": prog["stars"] if prog else 0,
                "best_score": prog["score"] if prog else None,
                "attempts": prog["attempts"] if prog else 0,
            })

        total_stars = sum(p["stars"] for p in progress)
        return jsonify({
            "success": True,
            "enabled": enabled,
            "weeks": weeks_payload,
            "user_progress": progress,
            "total_stars": total_stars,
        })

    # ── سؤالات یک هفته (۸ سؤال، بدون لو رفتن پاسخ) ──
    @bp.route("/api/olympiad/week/<int:week_id>", methods=["GET"])
    def olympiad_week(week_id: int):
        user = _session_user()
        if not user:
            return jsonify({"success": False, "error": "ابتدا وارد حساب شوید."}), 401
        if not olympiad_enabled():
            return jsonify({"success": False, "error": "المپیاد در حال حاضر فعال نیست."}), 403
        try:
            ensure_olympiad_schema()
        except Exception:
            pass

        week = _load_week(week_id)
        if not week:
            return jsonify({"success": False, "error": "هفتهٔ المپیاد یافت نشد."}), 404

        pool = _fetch_question_rows(week["topic_ids"])
        if not pool:
            return jsonify({"success": False, "error": "سؤالی برای مباحث این هفته موجود نیست."}), 400

        import random
        rng = random.Random(secrets.randbits(48))
        picked = rng.sample(pool, min(WEEK_QUESTION_COUNT, len(pool)))

        seed = secrets.randbits(31)
        questions: list[dict] = []
        for qi, row in enumerate(picked):
            new_opts, _nc, _order = _permute_options(row["options_list"], row["correct_index"], seed + qi)
            questions.append(_question_public_payload(row, new_opts))

        return jsonify({
            "success": True,
            "week_id": week["id"],
            "week_title": week["title"],
            "total": len(questions),
            "questions": questions,
        })

    # ── ثبت پاسخ‌ها + تصحیح سرورمحور + ستاره ──
    @bp.route("/api/olympiad/week/<int:week_id>/submit", methods=["POST"])
    def olympiad_week_submit(week_id: int):
        user = _session_user()
        if not user:
            return jsonify({"success": False, "error": "ابتدا وارد حساب شوید."}), 401
        if not olympiad_enabled():
            return jsonify({"success": False, "error": "المپیاد در حال حاضر فعال نیست."}), 403
        try:
            ensure_olympiad_schema()
        except Exception:
            pass

        week = _load_week(week_id)
        if not week:
            return jsonify({"success": False, "error": "هفتهٔ المپیاد یافت نشد."}), 404

        data = request.get_json(silent=True) or {}
        raw_questions = data.get("questions")
        answers = data.get("answers")

        # مسیر ۱ (API تست): خود سؤالات (id + گزینه‌ها) + answers فرستاده شده
        # مسیر ۲ (UI): فقط answers — سؤالات از سرور جداگانه آمده‌اند؛ برای تصحیح
        # امن، کاربر باید سؤالات را هم برگرداند تا ترتیب/جابجایی گزینه‌ها قابل بازبینی باشد.
        if not isinstance(answers, list):
            return jsonify({"success": False, "error": "پاسخ‌ها ارسال نشده است."}), 400
        if not isinstance(raw_questions, list) or len(raw_questions) != len(answers):
            return jsonify({"success": False, "error": "سؤالات و پاسخ‌ها با هم ارسال شوند."}), 400

        # بازخوانی سطرهای واقعی بانک (هرگز به payload کلاینت اعتماد نمی‌شود)
        q_ids: list[int] = []
        for q in raw_questions:
            try:
                q_ids.append(int(q.get("id")))
            except (TypeError, ValueError):
                return jsonify({"success": False, "error": "شناسهٔ سؤال نامعتبر است."}), 400
        if len(set(q_ids)) != len(q_ids):
            return jsonify({"success": False, "error": "سؤال تکراری ارسال شده است."}), 400

        # همهٔ سؤال باید متعلق به مباحث همین هفته باشند
        week_topic_set = set(week["topic_ids"])
        rows_map: dict[int, dict] = {}
        conn = get_db()
        try:
            marks = ",".join(["%s"] * len(q_ids))
            rows = conn.execute(
                f"""SELECT q.id, q.topic_id, q.text, q.options, q.correct, q.explanation,
                           q.qtype, q.difficulty, q.figure, t.title AS topic_title
                    FROM questions q JOIN topics t ON t.id = q.topic_id
                    WHERE q.id IN ({marks})""",
                tuple(q_ids),
            ).fetchall()
        finally:
            conn.close()
        for r in rows:
            item = dict(r)
            try:
                item["options_list"] = [_clean_option_text(o)
                                        for o in json.loads(item.get("options") or "[]")]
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
            rows_map[int(item["id"])] = item

        details: list[dict] = []
        topic_stats: dict[int, dict] = {}
        correct_n = 0
        for i, (pub, ans) in enumerate(zip(raw_questions, answers)):
            qid = q_ids[i]
            row = rows_map.get(qid)
            if not row or int(row["topic_id"]) not in week_topic_set:
                return jsonify({"success": False,
                                "error": "سؤال ارسالی متعلق به مباحث این هفته نیست."}), 400
            # گزینه‌های ارسالی باید با بانک بخوانند (جابجایی معتبر)
            pub_opts = [_clean_option_text(o) for o in (pub.get("options") or [])]
            bank_opts = row["options_list"]
            if len(pub_opts) < 4 or len(set(pub_opts) & set(bank_opts)) < 4:
                return jsonify({"success": False,
                                "error": "گزینه‌های سؤال ارسالی معتبر نیست."}), 400

            if ans is None:
                selected = None
                is_correct = False
            else:
                try:
                    selected = int(ans)
                except (TypeError, ValueError):
                    return jsonify({"success": False, "error": "پاسخ نامعتبر است."}), 400
                if not (0 <= selected < len(pub_opts)):
                    return jsonify({"success": False, "error": "پاسخ خارج از بازه است."}), 400
                # پاسخ درست = متنی که با گزینهٔ درست بانک یکی است
                correct_text = bank_opts[row["correct_index"]] if 0 <= row["correct_index"] < len(bank_opts) else None
                is_correct = correct_text is not None and pub_opts[selected] == correct_text

            det = _question_public_payload(row, pub_opts)
            det.update({
                "correct": pub_opts.index(bank_opts[row["correct_index"]])
                if (0 <= row["correct_index"] < len(bank_opts)
                    and bank_opts[row["correct_index"]] in pub_opts) else row["correct_index"],
                "selected": selected,
                "isCorrect": bool(is_correct),
                "explanation": row.get("explanation") or "",
            })
            details.append(det)
            if is_correct:
                correct_n += 1
            tid = int(row["topic_id"])
            st = topic_stats.setdefault(tid, {
                "topic_id": tid, "title": row.get("topic_title") or "",
                "total": 0, "correct": 0, "wrong": 0})
            st["total"] += 1
            st["correct" if is_correct else "wrong"] += 1

        total = len(details)
        score20 = round((correct_n / total) * 20, 2) if total else 0.0
        percent = round((correct_n / total) * 100, 1) if total else 0.0
        stars = stars_for_percent(percent)

        topic_rows = [
            {"topic_id": st["topic_id"], "title": st["title"],
             "correct": st["correct"], "wrong": st["wrong"], "total": st["total"],
             "percent": round((st["correct"] / st["total"]) * 100, 1) if st["total"] else 0}
            for st in topic_stats.values()
        ]
        topic_rows.sort(key=lambda t: t["topic_id"])

        # ═══ ثبت پیشرفت + XP یک‌بار برای هر هفته ═══
        xp_award = 0
        try:
            conn = get_db()
            try:
                prior = conn.execute(
                    "SELECT 1 FROM olympiad_progress WHERE user_id = %s AND week_id = %s LIMIT 1",
                    (user["id"], week_id)).fetchone()
                first_time = prior is None
                conn.execute(
                    """INSERT INTO olympiad_progress(user_id, week_id, score, stars, finished_at)
                       VALUES (%s, %s, %s, %s, CURRENT_TIMESTAMP)""",
                    (user["id"], week_id, score20, stars),
                )
                conn.commit()
            finally:
                conn.close()
            if first_time and stars > 0:
                from backend.gamification import award_xp
                xp_award = XP_BASE + XP_PER_STAR * stars
                try:
                    award_xp(user["id"], xp_award, update_streak=False)
                except Exception:
                    logger.exception("olympiad award_xp failed")
                    xp_award = 0
        except Exception:
            logger.exception("olympiad progress insert failed")
            # پیشرفت ثبت نشد ولی نتیجه معتبر است — به کاربر برمی‌گردد

        progress = _user_progress(user["id"])
        total_stars = sum(p["stars"] for p in progress)

        result = {
            "week_id": week_id,
            "week_title": week["title"],
            "total": total,
            "correct": correct_n,
            "wrong": total - correct_n,
            "score20": score20,
            "percent": percent,
            "stars": stars,
            "total_stars": total_stars,
            "topics": topic_rows,
            "details": details,
            "xpAward": xp_award,
        }
        return jsonify({"success": True, **result})

    # ── لیدربورد: ۲۰ نفر برتر بر پایهٔ مجموع ستاره‌ها ──
    @bp.route("/api/olympiad/leaderboard", methods=["GET"])
    def olympiad_leaderboard():
        try:
            ensure_olympiad_schema()
        except Exception:
            pass
        conn = get_db()
        try:
            try:
                from backend.database import get_admin_username
                admin_name = (get_admin_username() or "").lower()
            except Exception:
                admin_name = ""
            rows = conn.execute(
                """SELECT u.username, u.fullname, u.avatar,
                          SUM(p.stars) AS total_stars,
                          COUNT(DISTINCT p.week_id) AS weeks_done,
                          MAX(p.finished_at) AS last_at
                   FROM olympiad_progress p
                   JOIN users u ON u.id = p.user_id
                   GROUP BY p.user_id, u.username, u.fullname, u.avatar
                   ORDER BY total_stars DESC, last_at ASC
                   LIMIT 20"""
            ).fetchall()
        finally:
            conn.close()
        entries = []
        for i, r in enumerate(rows, start=1):
            if admin_name and str(r["username"] or "").lower() == admin_name:
                continue        # ادمین در لیدربورد نمی‌آید (مثل لیدربورد اصلی)
            entries.append({
                "rank": i,
                "username": r["username"] or "",
                "fullname": r["fullname"] or r["username"] or "",
                "avatar": r["avatar"] or "",
                "stars": int(r["total_stars"] or 0),
                "weeks_done": int(r["weeks_done"] or 0),
            })
        return jsonify({"success": True, "enabled": olympiad_enabled(), "entries": entries})

    # ═══ روت‌های ادمین ═══

    @bp.route("/api/admin/olympiad/toggle", methods=["POST"])
    def admin_olympiad_toggle():
        user, err = _require_admin()
        if err:
            return err
        data = request.get_json(silent=True) or {}
        enabled = data.get("enabled")
        if not isinstance(enabled, bool):
            return jsonify({"success": False,
                            "error": "مقدار enabled باید true یا false باشد."}), 400
        try:
            ensure_olympiad_schema()
        except Exception:
            pass
        _set_setting(SETTING_KEY, "1" if enabled else "0")
        logger.info("admin %s set olympiad_enabled=%s", user.get("username"), enabled)
        return jsonify({"success": True, "enabled": enabled})

    @bp.route("/api/admin/olympiad/weeks", methods=["GET", "POST"])
    def admin_olympiad_weeks():
        user, err = _require_admin()
        if err:
            return err
        try:
            ensure_olympiad_schema()
        except Exception as exc:
            return jsonify({"success": False, "error": f"خطای ساخت جدول: {exc}"}), 500

        if request.method == "GET":
            return jsonify({"success": True, "enabled": olympiad_enabled(),
                            "weeks": _load_weeks(active_only=False)})

        data = request.get_json(silent=True) or {}
        weeks = data.get("weeks")
        if not isinstance(weeks, list) or not weeks:
            return jsonify({"success": False, "error": "فهرست هفته‌ها خالی است."}), 400

        # اعتبارسنجی
        try:
            conn = get_db()
            try:
                existing_topics = {int(r["id"]) for r in conn.execute("SELECT id FROM topics").fetchall()}
            finally:
                conn.close()
        except Exception:
            existing_topics = set()

        validated = []
        for i, w in enumerate(weeks, start=1):
            if not isinstance(w, dict):
                return jsonify({"success": False, "error": f"هفتهٔ {i}: ساختار نامعتبر."}), 400
            title = str(w.get("title") or "").strip()
            if not title:
                return jsonify({"success": False, "error": f"هفتهٔ {i}: عنوان الزامی است."}), 400
            try:
                topics = [int(t) for t in (w.get("topic_ids") or w.get("topics") or [])]
            except (TypeError, ValueError):
                return jsonify({"success": False, "error": f"هفتهٔ {i}: مباحث نامعتبر."}), 400
            if not topics:
                return jsonify({"success": False, "error": f"هفتهٔ {i}: حداقل یک مبحث لازم است."}), 400
            missing = [t for t in topics if existing_topics and t not in existing_topics]
            if missing:
                return jsonify({"success": False,
                                "error": f"هفتهٔ {i}: مبحث {missing[0]} در بانک وجود ندارد."}), 400
            active = 1 if w.get("active", True) in (True, 1, "1") else 0
            try:
                wid = int(w.get("id") or i)
            except (TypeError, ValueError):
                wid = i
            validated.append({"id": wid, "title": title, "topic_ids": topics, "active": active})

        conn = get_db()
        try:
            conn.execute("DELETE FROM olympiad_weeks")
            for w in validated:
                conn.execute(
                    """INSERT INTO olympiad_weeks(id, title, topic_ids, active)
                       VALUES (%s, %s, %s, %s)""",
                    (w["id"], w["title"], json.dumps(w["topic_ids"]), w["active"]),
                )
            conn.commit()
        except Exception:
            try:
                conn.rollback()
            except Exception:
                pass
            logger.exception("admin olympiad weeks update failed")
            return jsonify({"success": False, "error": "خطا در ذخیرهٔ هفته‌ها."}), 500
        finally:
            conn.close()
        logger.info("admin %s rewrote %d olympiad weeks", user.get("username"), len(validated))
        return jsonify({"success": True, "weeks": _load_weeks(active_only=False)})

    return bp
