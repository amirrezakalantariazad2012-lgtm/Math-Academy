import json
import random

from backend.database import get_db

LETTERS = ("الف", "ب", "ج", "د")


def normalize_letter(value: str) -> str:
    value = (value or "").strip()
    for letter in LETTERS:
        if value.startswith(letter):
            return letter
    return value


def option_letter(option_text: str) -> str:
    return normalize_letter(option_text.split(")")[0] if ")" in option_text else option_text)


def get_topics_with_counts():
    conn = get_db()
    rows = conn.execute(
        """
        SELECT t.id, t.title, COUNT(q.id) AS question_count
        FROM topics t
        LEFT JOIN questions q ON q.topic_id = t.id
        GROUP BY t.id, t.title
        ORDER BY t.id
        """
    ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


def generate_exam(selections: list[dict]) -> list[dict]:
    """
    selections: [{ "topic_id": int, "count": int }, ...]
    Returns shuffled questions with parsed options.
    """
    conn = get_db()
    picked = []

    for sel in selections:
        topic_id = int(sel.get("topic_id", 0))
        count = int(sel.get("count", 0))
        if count <= 0:
            continue

        rows = conn.execute(
            """
            SELECT q.*, t.title AS topic_title
            FROM questions q
            JOIN topics t ON t.id = q.topic_id
            WHERE q.topic_id = %s
            """,
            (topic_id,),
        ).fetchall()

        pool = [dict(r) for r in rows]
        if not pool:
            continue

        if count > len(pool):
            count = len(pool)

        picked.extend(random.sample(pool, count))

    conn.close()
    random.shuffle(picked)

    result = []
    for q in picked:
        result.append({
            "id": q["id"],
            "topic_id": q["topic_id"],
            "topic_title": q["topic_title"],
            "difficulty": q["difficulty"],
            "text": q["text"],
            "options": json.loads(q["options"]),
            "correct": q["correct"],
            "explanation": q["explanation"],
        })
    return result
