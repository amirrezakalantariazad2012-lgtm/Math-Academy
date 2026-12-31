"""
Adaptive quiz engine — Elo-based question selection with server-side grading.

The user keeps a per-topic Elo rating inside the learning state blob.
Questions are selected so their difficulty closely matches the current rating,
repeats are avoided, and grading happens on the server (the client no longer
needs the correct answer up-front in adaptive mode).
"""
from __future__ import annotations

import json
import random

from backend.database import get_db
from backend.learning_path import get_elo

# v3 bank: 5 tiers — old base-bank labels (ساده/متوسط/سخت) kept for compatibility
DIFFICULTY_ELO = {
    "خیلی آسان": 850,
    "آسان": 950,
    "ساده": 950,
    "متوسط": 1150,
    "سخت": 1350,
    "خیلی سخت": 1500,
}


LETTERS = ("الف", "ب", "ج", "د", "ه", "و")


def strip_option_prefix(text) -> str:
    """پیشوند «الف)» و مانند آن را از متن گزینه جدا می‌کند."""
    t = str(text or "").strip()
    for letter in LETTERS:
        if t.startswith(letter):
            rest = t[len(letter):].lstrip()
            if rest[:1] in (")", "）", ".", ":", "ـ"):
                return rest[1:].strip()
    return t


def _permuted_options(options: list) -> list[str]:
    """گزینه‌ها را سمت سرور جابه‌جا و با پیشوند تازه برمی‌گرداند.

    قبلاً ترتیب بانک عیناً به کلاینت می‌رفت و چون پاسخ درست در بانک
    دست‌نویس به‌شدت «الف» بود، دانش‌آموز یاد می‌گرفت همیشه الف بزند.
    تصحیح با متن گزینه انجام می‌شود، پس جابه‌جایی امن است.
    """
    texts = [strip_option_prefix(o) for o in (options or [])]
    if len(texts) < 2:
        return [f"{LETTERS[i]}) {t}" for i, t in enumerate(texts)]
    order = list(range(len(texts)))
    for _ in range(8):
        random.shuffle(order)
        if order != list(range(len(texts))):
            break
    return [f"{LETTERS[i]}) {texts[j]}" for i, j in enumerate(order)]


def letter_for_answer_text(question: dict, answer_text) -> str | None:
    """حرف گزینهٔ اصلی متناظر با متن انتخاب‌شدهٔ کاربر (پس از جابه‌جایی)."""
    if not answer_text:
        return None
    wanted = " ".join(strip_option_prefix(answer_text).split())
    for i, opt in enumerate(question.get("options") or []):
        if " ".join(strip_option_prefix(opt).split()) == wanted:
            return LETTERS[i] if i < len(LETTERS) else None
    return None


def _question_to_payload(q: dict, reveal_answer: bool) -> dict:
    figure = None
    raw_fig = q.get("figure") or ""
    if isinstance(raw_fig, str) and raw_fig.strip():
        try:
            import json as _json
            figure = _json.loads(raw_fig)
        except Exception:
            figure = None
    payload = {
        "id": q["id"],
        "topic_id": q["topic_id"],
        "topic_title": q.get("topic_title") or "",
        "difficulty": q.get("difficulty") or "متوسط",
        "text": q.get("text") or "",
        "options": (q.get("options") or []) if reveal_answer else _permuted_options(q.get("options") or []),
        "qtype": q.get("qtype") or "محاسباتی",
        "is_custom": bool(q.get("is_custom")),
        "text_image": q.get("text_image"),
        "option_images": q.get("option_images"),
        "question_id": q.get("question_id"),
        "figure": figure,  # راند ۳۶: شکل هندسی data-driven (GeoFigure)
        # راند ۳۸: نوع سؤال برای رندرر + هدف یادگیری (metadata آزمون)
        "kind": (q.get("kind") or "").strip(),
        "learning_objective": (q.get("learning_objective") or "").strip(),
    }
    if reveal_answer:
        payload["correct"] = q.get("correct")
        payload["explanation"] = q.get("explanation") or ""
        payload["explanation_image"] = q.get("explanation_image")
    return payload


def fetch_topic_pool(topic_id: int, types=None) -> list[dict]:
    conn = get_db()
    rows = conn.execute(
        """
        SELECT q.*, t.title AS topic_title
        FROM questions q
        JOIN topics t ON t.id = q.topic_id
        WHERE q.topic_id = %s
        """,
        (int(topic_id),),
    ).fetchall()
    conn.close()
    pool = []
    for r in rows:
        item = dict(r)
        item["options"] = json.loads(item["options"] or "[]")
        pool.append(item)
    # ═══ راند ۱۵ (ایراد داور ۶): فیلتر نوع سوال در مسیر تطبیقی ═══
    from backend.user_questions import VALID_QTYPES
    clean = [t for t in (types or []) if t in VALID_QTYPES]
    if clean and len(clean) < len(VALID_QTYPES):
        pool = [q for q in pool if (q.get("qtype") or "محاسباتی") in clean]
    return pool


def pick_adaptive_question(
    learning: dict, topic_id: int, exclude_ids: set | None = None, types=None
) -> dict | None:
    """Pick the question whose difficulty best matches the user's Elo."""
    pool = fetch_topic_pool(int(topic_id), types=types)
    if not pool:
        return None
    exclude = exclude_ids or set()
    pool = [q for q in pool if str(q["id"]) not in exclude]
    if not pool:
        return None

    user_elo = get_elo(learning, topic_id)
    rated = []
    for q in pool:
        q_elo = DIFFICULTY_ELO.get(q.get("difficulty") or "متوسط", 1150)
        distance = abs(q_elo - user_elo)
        # slight randomness so sessions aren't repetitive
        score = distance + random.uniform(0, 80)
        # راند ۴۲: سؤال‌های شکل‌دار (GeoFigure) بونوس اولویت می‌گیرند تا
        # در مباحث هندسی، شکل واقعی به کاربر نمایش بیفتد (بخش کوچکی از بانک شکل‌دارند)
        if str(q.get("figure") or "").strip().startswith("{"):
            score -= 220
        # راند ۵۲: سؤال‌های باکیفیتِ دست‌نویس (quality=2) بونوس بزرگ می‌گیرند
        # تا مسیر تمرین تطبیقی هم از سؤال‌های کتاب‌محور پر شود.
        if q.get("quality") == 2:
            score -= 350
        rated.append((score, q))
    rated.sort(key=lambda pair: pair[0])

    # prefer unseen questions; 20% chance to pick from top-3
    pick = rated[0][1]
    if len(rated) >= 3 and random.random() < 0.2:
        pick = random.choice(rated[:3])[1]
    return pick


def grade_adaptive_answer(learning: dict, question: dict, answer: str | None) -> dict:
    """Server-side grading for one adaptive question + Elo update."""
    from backend.learning_path import _apply_elo_results  # local import avoids cycle

    correct_letter = (question.get("correct") or "").strip()
    is_correct = bool(answer) and answer.strip() == correct_letter
    _apply_elo_results(learning, question.get("topic_id"), [
        {"correct": is_correct, "difficulty": question.get("difficulty")}
    ])
    return {
        "correct": is_correct,
        "correctLetter": correct_letter,
        "explanation": question.get("explanation") or "",
        "explanationImage": question.get("explanation_image"),
        "newElo": get_elo(learning, question.get("topic_id")),
        "questionId": question.get("id"),
        "topicId": question.get("topic_id"),
        "difficulty": question.get("difficulty"),
    }


def build_smart_exam(
    learning: dict, topic_ids: list[int], count: int, grade=None, types=None,
    is_sampad: bool = False, allocation: dict[int, int] | None = None,
) -> list[dict]:
    """Build a balanced adaptive exam across topics, graded server-side later.

    راند ۱۵: فیلتر پایه (سرفصل کتاب) + فیلتر نوع سوال.
    راند ۲۴: فیلتر سمپاد — مباحث ۹۰۱+ فقط برای دانش‌آموز سمپاد.
    راند ۲۸: allocation — سهمیهٔ هر مبحث از برنامه‌ریز AI «هوشمند تطبیقی».
    """
    if not topic_ids:
        return []
    from backend.user_questions import grade_allowed
    topic_ids = [int(t) for t in topic_ids if grade_allowed(int(t), grade, is_sampad=is_sampad)]
    if not topic_ids:
        return []
    count = max(1, min(40, int(count)))
    alloc = {int(k): int(v) for k, v in (allocation or {}).items() if int(v) > 0}

    def _quota(idx: int, topic_id: int) -> int:
        if alloc:
            return max(0, alloc.get(int(topic_id), 0))
        per_topic = max(1, count // len(topic_ids))
        return per_topic if idx < len(topic_ids) - 1 else max(1, count - per_topic * (len(topic_ids) - 1))

    questions: list[dict] = []
    used = set()
    for idx, topic_id in enumerate(topic_ids):
        take = _quota(idx, topic_id)
        if take <= 0:
            continue
        taken = 0
        attempts = 0
        while taken < take and attempts < take * 4 + 8:
            q = pick_adaptive_question(learning, topic_id, used, types=types)
            if not q:
                break
            used.add(str(q["id"]))
            questions.append(q)
            taken += 1
            attempts += 1
    random.shuffle(questions)
    return questions[:count]
