# -*- coding: utf-8 -*-
"""راند ۲۸ — «حالت معلم» با طراحی هوش مصنوعی طبق عملکرد کاربر.

کاربر روی «حالت معلم» یک اثبات می‌زند؛ علاوه بر جلسهٔ سقراطیِ محلی (که از خودِ
اثبات ساخته می‌شود)، AI با دیدن آمار واقعی دانش‌آموز (Elo/دقت/XP/زنجیره) یک
لایهٔ شخصی‌سازی روی جلسه می‌گذارد:
  • goal      — هدف این جلسه برای «این» دانش‌آموز
  • hint      — راهنمای شروع متناسب با سطحش
  • question  — یک سؤال فکری دربارهٔ شکلِ همین اثبات
  • encourage — جملهٔ پایانی تشویقی

هر خطا/آفلاین → None ؛ جلسهٔ محلی بدون لایهٔ AI سالم می‌ماند (هرگز نمی‌شکند).
"""
from __future__ import annotations

import json
import logging
import re

# راند ۳۳: گارد زبان فارسی — لایهٔ AI اثبات‌ها هم فقط فارسی
from backend.persian_guard import (
    enforce as enforce_persian,
    looks_english,
    strip_non_persian_preamble,
)

logger = logging.getLogger(__name__)

_CACHE: dict[tuple, tuple[float, dict]] = {}
_CACHE_TTL_SEC = 600


def _extract_json(content: str) -> dict | None:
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


def build_ai_teacher_plan(user_id: int, title: str, ch_title: str, step_headers: list[str]) -> dict | None:
    import time
    key = (int(user_id), str(title)[:80])
    now = time.time()
    hit = _CACHE.get(key)
    if hit and hit[0] > now:
        return hit[1]

    from backend.teacher_suggest import _user_level_brief, _level_line

    brief = _user_level_brief(user_id)
    level_line = _level_line(brief)

    system = enforce_persian(
        "تو معلم ریاضی مهربان و باهوشِ برنامهٔ «آموزشگاه ریاضی هوشمند» برای دانش‌آموزان پایهٔ هفتم تا نهم ایرانی هستی. "
        "قرار است یک جلسهٔ کشفِ سقراطی روی «یک اثبات مشخص» برای همین دانش‌آموز طراحی کنی؛ خروجی فقط JSON است.\n"
        "پاسخ را «فقط» به‌صورت JSON معتبر با این ساختار بده، بدون هیچ توضیح اضافه:\n"
        '{"goal":"یک جمله هدفِ این جلسه برای خودِ این دانش‌آموز (حداکثر ۲۰ کلمه)",'
        '"hint":"راهنمای شروع متناسب با سطحش (حداکثر ۲۰ کلمه)",'
        '"question":"یک سؤال فکری دربارهٔ شکل/مفهوم این اثبات (حداکثر ۲۰ کلمه)",'
        '"encourage":"جملهٔ پایانی تشویقی (حداکثر ۱۲ کلمه)"}\n'
        "قواعد: لحن صمیمی و تشویقی؛ از نام مباحث و اعدادِ واقعیِ همین اثبات استفاده کن؛ "
        "اگر دانش‌آموز در این مبحث ضعیف است ساده‌تر شروع کن، اگر قوی است سؤال عمیق‌تر بپرس."
    )
    user_msg = (
        f"وضعیت دانش‌آموز: {level_line}.\n"
        f"اثبات: «{title}» — فصل: {ch_title or 'نامشخص'}.\n"
        "سرصفحه‌های گام‌های اثبات:\n" +
        "\n".join(f"- {h}" for h in (step_headers or [])[:8]) + "\n"
        "لایهٔ شخصی‌سازی جلسه را JSON بده."
    )

    try:
        from backend.chat_ai import _ai_chat
        content, err, _model = _ai_chat(
            [
                {"role": "system", "content": system},
                {"role": "user", "content": user_msg},
            ],
            reasoning_effort="low", feature="explain",
        )
        if err:
            return None
        data = _extract_json(content)
        if not data:
            return None
        # راند ۳۳: اگر JSON انگلیسی بود بی‌خیال شو — جلسهٔ محلی فارسی می‌ماند
        out = {
            "goal": str(data.get("goal") or "").strip()[:220],
            "hint": str(data.get("hint") or "").strip()[:220],
            "question": str(data.get("question") or "").strip()[:220],
            "encourage": str(data.get("encourage") or "").strip()[:140],
        }
        if looks_english(" ".join(out.values())):
            return None
        if not (out["goal"] or out["hint"] or out["question"]):
            return None
        result = {"source": "ai", **out}
        _CACHE[key] = (now + _CACHE_TTL_SEC, result)
        if len(_CACHE) > 300:
            for k in [k for k, v in _CACHE.items() if v[0] < now][:60]:
                _CACHE.pop(k, None)
        return result
    except Exception:
        logger.exception("teacher_plan failed (non-fatal)")
        return None
