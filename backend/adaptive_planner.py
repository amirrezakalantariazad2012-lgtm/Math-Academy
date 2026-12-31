# -*- coding: utf-8 -*-
"""راند ۲۸ — «هوشمند تطبیقی» با طراحی هوش مصنوعی.

کاربر روی «هوشمند تطبیقی» می‌زند؛ AI با نگاه به آمار واقعی کاربر
(Elo و دقت هر مبحث) تصمیم می‌گیرد:
  • چند سوال بدهد (حداکثر ۲۰ — تعداد را خود AI تعیین می‌کند)
  • سهمیهٔ هر مبحث چقدر باشد (مبحث ضعیف‌تر = سوال بیشتر)
  • با یک جملهٔ فارسی توضیح دهد چرا این جلسه را این‌طور چیده

هر خطا/آفلاین → برنامه‌ریز قطعیِ محلی (فالبک) — پنل هرگز نمی‌شکند.
"""
from __future__ import annotations

import json
import logging
import re

logger = logging.getLogger(__name__)

MAX_QUESTIONS = 20
MIN_QUESTIONS = 4
ELO_TARGET = 1150.0  # میانگین متعادل — زیر این یعنی نقطهٔ رشد


def _topic_stats(learning: dict, topic_ids: list[int]) -> list[dict]:
    """آمار هر مبحث از masteryِ کاربر: elo، تلاش، دقت."""
    from backend.learning_path import get_elo

    mastery = (learning or {}).get("topicMastery") or {}
    stats = []
    for tid in topic_ids:
        row = mastery.get(str(tid)) or {}
        try:
            attempts = int(row.get("attempts", 0) or 0)
            correct = int(row.get("correct", 0) or 0)
        except (TypeError, ValueError):
            attempts, correct = 0, 0
        stats.append({
            "topic_id": int(tid),
            "elo": round(get_elo(learning, tid), 1),
            "attempts": attempts,
            "correct": correct,
            "accuracy": round(correct / attempts, 2) if attempts else None,
        })
    return stats


def _topic_titles(topic_ids: list[int]) -> dict[int, str]:
    out: dict[int, str] = {}
    topic_ids = [int(t) for t in (topic_ids or [])]
    if not topic_ids:
        return out
    try:
        from backend.database import get_db
        marks = ",".join(str(int(t)) for t in topic_ids)  # فقط عدد صحیح — امن
        conn = get_db()
        try:
            rows = conn.execute(
                f"SELECT id, title FROM topics WHERE id IN ({marks})"
            ).fetchall()
            for r in rows:
                d = dict(r)
                out[int(d["id"])] = d.get("title") or f"مبحث {d['id']}"
        finally:
            conn.close()
    except Exception:
        pass
    return out


def _weakness(stats: dict) -> float:
    """امتیاز ضعف مبحث — هرچه بزرگ‌تر، سوال بیشتر می‌گیرد."""
    w = max(0.0, ELO_TARGET - float(stats.get("elo") or ELO_TARGET))
    acc = stats.get("accuracy")
    if acc is None:
        w += 120.0  # مبحث بکر — هنوز نمی‌دانیم؛ ارزش پروب دارد
    else:
        w += (1.0 - float(acc)) * 300.0
    if int(stats.get("attempts") or 0) < 3:
        w += 60.0
    return w


def _fallback_plan(learning: dict, topic_ids: list[int], titles: dict[int, str]) -> dict:
    """برنامه‌ریز قطعی: تمرکز روی ضعیف‌ترین مباحث، تعداد بر اساس وسعت ضعف."""
    topic_ids = [int(t) for t in topic_ids]
    if not topic_ids:
        return {"count": 8, "allocation": {}, "note": "جلسهٔ متعادل ۸ سوالی برای شروع."}
    stats = _topic_stats(learning, topic_ids)
    weights = {s["topic_id"]: _weakness(s) for s in stats}
    weak = [t for t in topic_ids if weights[t] > 0]
    n_weak = len(weak)
    count = 6 + 2 * min(n_weak, 7)
    count = max(MIN_QUESTIONS, min(MAX_QUESTIONS, count))
    total_w = sum(max(w, 20.0) for w in weights.values())
    allocation: dict[int, int] = {}
    for tid, w in weights.items():
        share = max(w, 20.0) / total_w
        allocation[tid] = max(1, int(round(share * count)))
    # تعداد را به سقف/کف برگردان
    diff = count - sum(allocation.values())
    order = sorted(topic_ids, key=lambda t: -weights[t])
    i = 0
    while diff != 0 and order:
        tid = order[i % len(order)]
        if diff > 0:
            allocation[tid] += 1
            diff -= 1
        elif allocation[tid] > 1:
            allocation[tid] -= 1
            diff += 1
        i += 1
        if i > 200:
            break
    focus = "، ".join(titles.get(t, f"مبحث {t}") for t in order[:2])
    note = (f"تمرکز این جلسه روی «{focus}» است — "
            f"مبحث‌هایی که در آن‌ها جای رشد بیشتری داری سوالِ بیشتری گرفته‌اند.")
    return {"count": count, "allocation": allocation, "note": note}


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


def _ai_plan(stats: list[dict], titles: dict[int, str], grade: str) -> dict | None:
    from backend.chat_ai import _ai_chat

    lines = []
    for s in stats:
        name = titles.get(s["topic_id"], f"مبحث {s['topic_id']}")
        acc = f"{int(s['accuracy'] * 100)}٪" if s.get("accuracy") is not None else "بدون سابقه"
        lines.append(f"- مبحث {s['topic_id']} «{name}»: Elo={s['elo']}، {s['attempts']} تلاش، دقت {acc}")
    system = (
        "تو برنامه‌ریز آموزشیِ هوشمندِ یک اپ ریاضی ایرانی برای دانش‌آموزان پایهٔ هفتم تا نهم هستی. "
        "با توجه به آمار مباحث دانش‌آموز (Elo بالاتر = قوی‌تر؛ دقت؛ تعداد تلاش)، یک جلسهٔ تمرین تطبیقی طراحی می‌کنی.\n"
        "قواعد:\n"
        f"- تعداد کل سوال‌ها را «خودت» تصمیم بگیر: حداکثر {MAX_QUESTIONS} و حداقل {MIN_QUESTIONS}؛ "
        "اگر دانش‌آموز ضعف‌های متعدد دارد جلسهٔ پرتر و اگر وضعیت خوبی دارد جلسهٔ کوتاه‌تر بچین.\n"
        "- سهمیهٔ بیشتر به مبحث‌های ضعیف‌تر بده (Elo پایین‌تر/دقت کمتر)؛ مبحث قوی سهمیهٔ کم برای حفظ.\n"
        "- هر مبحث حداقل ۱ سوال؛ فقط بین مباحث داده‌شده تقسیم کن.\n"
        "- پاسخ «فقط» JSON معتبر با این ساختار باشد، بدون هیچ توضیح اضافه:\n"
        '{"count":<عدد کل>,"allocation":[{"topic_id":<عدد>,"count":<عدد>}],'
        '"note":"یک جملهٔ صمیمی فارسی (حداکثر ۲۵ کلمه) که بگویی این جلسه چرا این‌طور چیده شده"}'
    )
    user_msg = (
        f"پایهٔ دانش‌آموز: {grade or 'نامشخص'}.\n"
        "آمار مباحث:\n" + "\n".join(lines) + "\n"
        "برنامهٔ جلسه را JSON بده."
    )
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
    try:
        count = int(data.get("count"))
    except (TypeError, ValueError):
        return None
    alloc: dict[int, int] = {}
    allowed = {s["topic_id"] for s in stats}
    for item in (data.get("allocation") or []):
        try:
            tid = int(item.get("topic_id"))
            c = int(item.get("count"))
        except (TypeError, ValueError):
            continue
        if tid in allowed and c > 0:
            alloc[tid] = alloc.get(tid, 0) + c
    if not alloc or count < MIN_QUESTIONS:
        return None
    count = min(count, MAX_QUESTIONS)
    # جمع سهمیه‌ها را با count تراز کن (سقف ۲۰)
    total = sum(alloc.values())
    if total > count:
        order = sorted(alloc, key=lambda t: -alloc[t])
        i = 0
        while sum(alloc.values()) > count and i < 200:
            tid = order[i % len(order)]
            if alloc[tid] > 1:
                alloc[tid] -= 1
            i += 1
    elif total < count:
        order = sorted(alloc, key=lambda t: -(_weakness(next(s for s in stats if s["topic_id"] == t))))
        i = 0
        while sum(alloc.values()) < count and i < 200:
            tid = order[i % len(order)]
            alloc[tid] += 1
            i += 1
    note = str(data.get("note") or "").strip()[:180]
    return {"count": min(count, MAX_QUESTIONS), "allocation": alloc, "note": note}


def plan_smart_session(user_id: int, topic_ids: list[int], grade=None, use_ai: bool = True) -> dict:
    """برنامهٔ جلسهٔ تطبیقی — AI اگر شد، وگرنه فالبک قطعی. هرگز exception نمی‌دهد."""
    from backend.user_state import get_user_state

    try:
        state = get_user_state(user_id) or {}
        learning = state.get("learning") or {}
        topic_ids = [int(t) for t in (topic_ids or [])]
        titles = _topic_titles(topic_ids) if topic_ids else {}
        if use_ai and topic_ids:
            stats = _topic_stats(learning, topic_ids)
            try:
                plan = _ai_plan(stats, titles, str(grade or ""))
                if plan and plan.get("allocation"):
                    plan["source"] = "ai"
                    return plan
            except Exception:
                logger.exception("adaptive_planner: AI plan failed — fallback")
        plan = _fallback_plan(learning, topic_ids, titles)
        plan["source"] = "fallback"
        return plan
    except Exception:
        logger.exception("adaptive_planner: plan crashed")
        return {"count": 8, "allocation": {}, "source": "fallback",
                "note": "جلسهٔ متعادل ۸ سوالی آماده شد."}
