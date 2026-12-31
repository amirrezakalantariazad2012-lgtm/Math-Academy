"""راند ۲۱ — پیشنهادهای اختصاصی «حالت معلم» با هوش مصنوعی.

قبلاً پنل‌های معلم (حل‌گر / مسیر یادگیری / اثبات‌ها) فقط محتوای ثابت
داشتند؛ حالا برای هر کاربر، بر اساس پایه، XP، زنجیره، تسلطِ Elo مباحث
و آخرین خطاها، ۳ پیشنهادِ کوتاه و قابل‌اقدام با AI ساخته می‌شود.

* مدل: Gemini واحد برنامه (gemini_api) با سطح فکر کم
* کشِ درون‌حافظه‌ای ۱۰ دقیقه‌ای per (user, page, topic) — صرفهٔ سهمیه
* در هر خطا/آفلاین: پیشنهادهای پیش‌فرضِ فالبک (هرگز پنل را نمی‌شکند)
"""
from __future__ import annotations

import json
import logging
import re
import time

# راند ۳۳: گارد زبان فارسی — پیشنهادهای معلم هرگز انگلیسی نمی‌شوند
from backend.persian_guard import enforce as enforce_persian, looks_english, strip_english_items

logger = logging.getLogger(__name__)

_CACHE: dict[tuple, tuple[float, dict]] = {}
_CACHE_TTL_SEC = 600


def _user_level_brief(user_id: int) -> dict:
    """خلاصهٔ سطح کاربر برای پرامپت — یک پاس DB، بدون هیچ شکستی."""
    from backend.database import get_db
    from backend.user_state import get_user_state

    brief: dict = {"grade": "", "xp": 0, "streak": 0, "gems": 0, "weak_topics": [], "mastered": 0}
    try:
        conn = get_db()
        try:
            row = conn.execute(
                "SELECT grade, xp FROM users WHERE id = %s", (user_id,)
            ).fetchone()
            if row:
                brief["grade"] = str(row.get("grade") or "")
                brief["xp"] = int(row.get("xp") or 0)
        finally:
            conn.close()
    except Exception:
        pass

    try:
        state = get_user_state(user_id) or {}
        learning = state.get("learning") or {}
        brief["streak"] = int((learning.get("streak") or {}).get("count", 0) or 0)
        brief["gems"] = int(learning.get("gems", 0) or 0)

        mastery = learning.get("topicMastery") or {}
        graded = []
        for topic_id, row in mastery.items():
            try:
                graded.append((str(topic_id), float(row.get("elo", 1150)), int(row.get("attempts", 0) or 0)))
            except (TypeError, ValueError):
                continue
        # ضعیف‌ترین‌ها: کم‌ترین Elo با حداقل ۲ تلاش
        weak = [g for g in graded if g[2] >= 2]
        weak.sort(key=lambda t: t[1])
        brief["weak_topics"] = [t[0] for t in weak[:3]]

        lesson_mastery = learning.get("lessonMastery") or {}
        try:
            brief["mastered"] = sum(
                1 for v in lesson_mastery.values()
                if float((v or {}).get("elo", 0)) >= 1250
            )
        except Exception:
            brief["mastered"] = 0
    except Exception:
        pass
    return brief


_TOPIC_NAMES = {
    "1": "عددهای گویا", "2": "خطوط و زوایا", "3": "توان و ریشه",
    "4": "جبر و معادله", "5": "توان و جذر", "6": "متناسب و درصد",
    "7": "شکل‌های هندسی", "8": "مساحت و محیط", "9": "استدلال و اثبات",
    "10": "آمار و احتمال", "11": "دستگاه مختصات", "12": "نسبت و تناسب",
    "13": "الگوها و دنباله‌ها", "14": "معادله و نامعادله", "15": "فیثاغورس",
    "16": "اشکال سه‌بعدی", "17": "تشابه و مقیاس", "18": "داده و نمودار",
    "19": "احتمال", "20": "دستگاه مختصات و گراف",
}


def _level_line(brief: dict) -> str:
    parts = []
    if brief.get("grade"):
        parts.append(f"پایه {brief['grade']}")
    parts.append(f"{brief.get('xp', 0)} XP")
    if brief.get("streak"):
        parts.append(f"زنجیرهٔ {brief['streak']} روزه")
    if brief.get("weak_topics"):
        names = [_TOPIC_NAMES.get(t, f"مبحث {t}") for t in brief["weak_topics"]]
        parts.append("مباحث ضعیف‌تر: " + "، ".join(names))
    if brief.get("mastered"):
        parts.append(f"{brief['mastered']} درس مسلط")
    return "؛ ".join(parts) or "کاربر تازه‌وارد بدون آمار"


_PAGE_CONTEXT = {
    "solver": "صفحهٔ «ماشین حساب هوشمند مطالب» — ابزارهای گام‌به‌گام حل مسئله و حالت معلم مباحث",
    "learn": "صفحهٔ «مسیر یادگیری» — درس‌ها، تمرین‌ها، مأموریت‌های روزانه و کتاب درسی",
    "proofs": "صفحهٔ «اثبات‌ها» — اثبات‌های تعاملی و حل‌های گام‌به‌گام مطابق کتاب درسی",
}

_FALLBACK = {
    "solver": [
        {"icon": "🧭", "title": "از «شروع از اصول» برو", "body": "برای هر مبحث اول جلسهٔ معلم را ببین، بعد سراغ تمرین برو."},
        {"icon": "📝", "title": "روزی یک تمرین مبحث", "body": "با «تمرین مبحث» از همان چیزی که یاد گرفتی آزمون کوتاه بگیر."},
        {"icon": "🔁", "title": "مرور خطاها", "body": "بعد از هر پاسخ غلط، توضیح را کامل بخوان — سریع‌ترین راه رشد است."},
    ],
    "learn": [
        {"icon": "🎯", "title": "هدف روزانه را کامل کن", "body": "چند درس کوتاه امروز، زنجیره‌ات را زنده نگه می‌دارد."},
        {"icon": "🧩", "title": "درس ضعیف را دوباره", "body": "درسی که ستارهٔ کمتری دارد را یک‌بار دیگر مرور کن."},
        {"icon": "🏆", "title": "آزمون پایان واحد", "body": "واحدهای تمام‌شده را با آزمون واحد تثبیت کن."},
    ],
    "proofs": [
        {"icon": "🎬", "title": "پخش خودکار اثبات", "body": "اول اثبات را با پخش خودکار تماشا کن تا منطقش جا بیفتد."},
        {"icon": "🧭", "title": "حالت معلم اثبات", "body": "پیش از دیدن گام‌ها، خودت پیش‌بینی کن — همین کشف، یادگیری واقعی است."},
        {"icon": "✓", "title": "روزی یک اثبات", "body": "با هر اثباتِ کامل، نشان ✓ و XP می‌گیری."},
    ],
}


def _static_fallback(page: str) -> dict:
    return {"source": "default", "suggestions": _FALLBACK.get(page, _FALLBACK["solver"])}


def _extract_json(content: str) -> dict | None:
    """اولین بلوک JSON ممکن را از پاسخ مدل بیرون می‌کشد."""
    if not content:
        return None
    m = re.search(r"\{[\s\S]*\}", content)
    if not m:
        return None
    try:
        data = json.loads(m.group(0))
        return data if isinstance(data, dict) else None
    except json.JSONDecodeError:
        return None


def _clean_suggestions(items) -> list[dict]:
    out = []
    for it in (items or [])[:3]:
        if not isinstance(it, dict):
            continue
        title = str(it.get("title") or "").strip()[:60]
        body = str(it.get("body") or "").strip()[:160]
        if not title or not body:
            continue
        icon = str(it.get("icon") or "💡").strip()[:4] or "💡"
        out.append({"icon": icon, "title": title, "body": body})
    return out


def build_suggestions(user_id: int, page: str = "solver", topic: str = "") -> dict:
    page = (page or "solver").strip().lower()
    if page not in _PAGE_CONTEXT:
        page = "solver"
    topic = (topic or "").strip()[:80]

    key = (int(user_id), page, topic)
    now = time.time()
    hit = _CACHE.get(key)
    if hit and hit[0] > now:
        return hit[1]

    brief = _user_level_brief(user_id)
    level_line = _level_line(brief)
    topic_line = f"مبحث/بخش بازِ فعلی: «{topic}»" if topic else "کاربر تازه صفحه را باز کرده"

    system = enforce_persian(
        "تو معلم ریاضی مهربان و باهوشِ برنامهٔ آموزشی «آموزشگاه ریاضی هوشمند» برای دانش‌آموزان پایهٔ هفتم تا نهم ایرانی هستی. "
        "وظیفه‌ات: دقیقاً ۳ پیشنهاد کوتاه، شخصی‌سازی‌شده و قابل‌اقدام برای ادامهٔ یادگیریِ همین دانش‌آموز بدهی. "
        "پاسخ را «فقط» به‌صورت JSON معتبر با این ساختار بده، بدون هیچ توضیح اضافه:\n"
        '{"suggestions":[{"icon":"یک ایموجی","title":"حداکثر ۶ کلمه","body":"یک جملهٔ صمیمی و مشخص حداکثر ۲۰ کلمه"}]}\n'
        "قواعد: به سطح واقعی دانش‌آموز احترام بگذار؛ روی نقطه‌ضعف‌ها تمرکز کن اما لحن تشویقی داشته باش؛ "
        "پیشنهادها باید مربوط به همین صفحهٔ برنامه باشند (درس/تمرین/اثبات/آزمون)؛ از عدد و مبحثِ مشخص استفاده کن.\n"
        "نمونهٔ درست (فقط برای سبک، کپی نکن):\n"
        '{"suggestions":[{"icon":"📐","title":"مرور فیثاغورس","body":"در فیثاغورس دو جواب غلط داشتی؛ امشب دو تمرین ساده‌اش را بزن."},{"icon":"🎯","title":"هدف روزانه","body":"۳۰ امتیاز مانده؛ یک درس کوتاه امروز کافی است."},{"icon":"🔁","title":"مرور هوشمند","body":"۳ اشتباه قدیمی سررسید شده؛ جلسهٔ مرور را شروع کن."}]}'
    )
    user_msg = (
        f"وضعیت دانش‌آموز: {level_line}.\n"
        f"صفحه: {_PAGE_CONTEXT[page]}.\n"
        f"{topic_line}.\n"
        "سه پیشنهاد JSON بده."
    )

    payload: dict | None = None
    try:
        from backend.chat_ai import _ai_chat

        # راند ۳۳: تا ۲ تلاش — اگر AI انگلیسی/نامعتبر جواب داد یک‌بار دیگر با تأکید
        for attempt in range(2):
            content, err, _model = _ai_chat(
                [
                    {"role": "system", "content": system},
                    {"role": "user", "content": user_msg},
                ],
                reasoning_effort="low", feature="explain",
                max_tokens=900,  # راند ۴۰: پیشنهادهای کوتاه
            )
            if err:
                break
            data = _extract_json(content)
            if not data:
                continue
            items = _clean_suggestions(data.get("suggestions"))
            items = strip_english_items(items)
            if items:
                payload = {"source": "ai", "suggestions": items}
                break
            if attempt == 0:
                user_msg = user_msg + "\nیادت باشد: پاسخ فقط فارسی و فقط JSON باشد."
    except Exception:
        logger.exception("teacher_suggest failed (non-fatal)")

    result = payload or _static_fallback(page)
    _CACHE[key] = (now + _CACHE_TTL_SEC, result)
    if len(_CACHE) > 500:
        for k in [k for k, v in _CACHE.items() if v[0] < now][:100]:
            _CACHE.pop(k, None)
    return result
