"""راند ۵۲ — تزریق سؤال‌های باکیفیت (quality=2) به تمرین‌های درس‌ها.

مسیر یادگیری تا این راند فقط تمرین‌های قالبیِ lesson_gen را نشان می‌داد.
این ماژول هنگام سرو شدن درس (get_lesson)، تا ۳ سؤالِ دست‌نویسِ باکیفیتِ
همان مبحث (topic_id) از بانک سؤال‌ها به انتهای exercises اضافه می‌کند.

قرارداد تمرین فرانت‌اند (learn.js):
  {type:'mcq', q, options:['الف) …', …], answer:'الف', explain, mis, difficulty}
- گریدینگ mcq چندلایه است: حرفِ «الف/ب/ج/د» → اندیس عددی → متن گزینه؛
  سؤال‌های بانک پاسخ حرفی دارند پس مستقیم گرید می‌شوند.
- رندرر گزینه‌ها پیشوند «الف) » را می‌شکند — بانک هم همین قالب را دارد.

انتخاب deterministic است (seed = lesson_id|topic_id) تا همهٔ دستگاه‌ها و
بارها یک درسِ یکسان را یکسان ببینند (like build.py hash-stable).
"""
import logging
import random

logger = logging.getLogger("backend.lesson_quality_inject")

LETTERS = ("الف", "ب", "ج", "د")
MAX_INJECT = 3


def _convert_question(row) -> dict | None:
    """سطر بانک (dict با options/correct/explanation) → تمرین فرانت‌اند؛
    نامعتبرها None."""
    import json as _json

    raw = row.get("options")
    if isinstance(raw, str):
        try:
            raw = _json.loads(raw)
        except Exception:
            return None
    opts = list(raw or [])
    if len(opts) != 4:
        return None
    opts = [str(o).strip() for o in opts]
    if len(set(opts)) != 4 or not all(opts):
        return None
    ans = str(row.get("correct") or "").strip()
    if ans not in LETTERS:
        return None
    return {
        "type": "mcq",
        "q": str(row.get("text") or "").strip(),
        "options": opts,
        "answer": ans,
        "explain": str(row.get("explanation") or "").strip(),
        "mis": "misc",
        "difficulty": str(row.get("difficulty") or "متوسط"),
        "_quality": 2,  # نشانِ تزریق این راند (برای دیباگ/نمایش در UI آینده)
    }


def _fetch_quality_pool(topic_id: int) -> list[dict]:
    """سؤال‌های باکیفیتِ مبحث از دیتابیس runtime (سرور: Postgres، دسکتاپ: sqlite)."""
    from backend.database import get_db

    conn = get_db()
    try:
        rows = conn.execute(
            """SELECT id, text, options, correct, explanation, difficulty
               FROM questions
               WHERE topic_id = %s AND quality = 2
                 AND (kind IS NULL OR kind = '' OR kind = 'mcq')
                 AND correct IN ('الف','ب','ج','د')
               ORDER BY id""",
            (int(topic_id),),
        ).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def inject_quality_exercises(info: dict) -> dict:
    """درس info (خروجی get_lesson) را درجا غنی می‌کند؛ هرگز خطا نمی‌دهد."""
    try:
        lesson = (info or {}).get("lesson") or {}
        topic_id = ((info or {}).get("skill") or {}).get("topic_id")
        if not topic_id or not lesson.get("exercises"):
            return info
        pool = _fetch_quality_pool(int(topic_id))
        if not pool:
            return info
        rng = random.Random(f"r52|{lesson.get('id')}|{topic_id}")
        take = min(MAX_INJECT, len(pool))
        picked = rng.sample(pool, take)
        existing = {str(e.get("q") or "").strip()
                    for e in lesson.get("exercises") or [] if isinstance(e, dict)}
        added = []
        for row in picked:
            ex = _convert_question(row)
            if ex and ex["q"] not in existing:
                existing.add(ex["q"])
                added.append(ex)
        if added:
            lesson.setdefault("exercises", []).extend(added)
            logger.debug(
                "quality-inject: lesson=%s topic=%s +%d (pool=%d)",
                lesson.get("id"), topic_id, len(added), len(pool),
            )
        return info
    except Exception as exc:  # تزریق هرگز نباید سرو درس را بشکند
        logger.warning("quality-inject skipped: %s", exc)
        return info
