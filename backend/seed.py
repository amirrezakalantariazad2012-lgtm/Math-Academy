import hashlib
import json
import logging
import os
import re

from backend.database import get_db, get_upsert_query, init_db

logger = logging.getLogger("backend.seed")

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "..", "data")
# راند ۵۲: فایل‌های «دست‌نویسِ باکیفیت» (quality=2 در دیتابیس می‌گیرند) —
# موتورهای انتخاب سؤال (آزمون/تمرین تطبیقی/جبرانی) این‌ها را با وزن بالا ترجیح می‌دهند
# تا کاربر به‌جای سؤال‌های تولیدیِ تصادفی، سؤال کتاب‌محورِ زمینه‌دار ببیند.
HANDWRITTEN_BANK_FILES = [
    os.path.join(DATA_DIR, "question1.json"),
    os.path.join(DATA_DIR, "question2.json"),
    os.path.join(DATA_DIR, "questionbank", "extra_verbal.json"),
    os.path.join(DATA_DIR, "questionbank", "extra_conceptual.json"),
    os.path.join(DATA_DIR, "questionbank", "extra_reasoning.json"),
    # راند ۱۵ (ایراد داور ۶): بانک استدلالی دست‌نویس پایه هشتم (هم‌نهشتی + خطوط موازی)
    os.path.join(DATA_DIR, "questionbank", "extra_g8_reasoning.json"),
    # راند ۲۴: بانک سوال ویژهٔ سمپاد (مباحث ۹۰۱+ — فقط برای دانش‌آموز سمپاد)
    os.path.join(DATA_DIR, "questionbank", "extra_sampad.json"),
    # راند ۴۵: بانک سؤال‌های تازهٔ دست‌نویس (کلامی/استدلالی/چالشی برای همهٔ مباحث)
    os.path.join(DATA_DIR, "questionbank", "extra_r45_fresh.json"),
    # راند ۵۲: بانک سؤال‌های باکیفیت کتاب‌محور (مباحث کم‌پشت ۱۲-۲۳ + تقویت ۱-۱۱ و سمپاد)
    os.path.join(DATA_DIR, "questionbank", "extra_r52_p1.json"),
    os.path.join(DATA_DIR, "questionbank", "extra_r52_p2.json"),
    os.path.join(DATA_DIR, "questionbank", "extra_r52_p3.json"),
    # راند ۶۱: بانک تخصصی هندسه و سمپاد (پایه‌های ۷، ۸ و ۹ — ۲۳۲ سؤال راستی‌آزمایی‌شده)
    os.path.join(DATA_DIR, "questionbank", "extra_r61_geometry_sampad.json"),
    # راند ۵۴: مباحث گمشدهٔ عادی — مجموعه‌ها/عبارت‌های گویا (نهم) و عددهای اول (۷/۸)
    os.path.join(DATA_DIR, "questionbank", "extra_r5_gaps.json"),
]
# همهٔ فایل‌های فعلی دست‌نویس‌اند؛ سؤال‌های قالبی فقط از question_gen.py می‌آیند (quality=1).
QUESTION_JSON_FILES = HANDWRITTEN_BANK_FILES
QUESTIONS_HASH_PATH = os.path.join(DATA_DIR, ".questions_json.sha256")
QUESTIONS_PER_TOPIC = 60  # legacy reference size; the bank now exceeds it


def _repair_question_json(raw: str) -> str:
    """Fix concatenated JSON chunks in question bank files."""
    return re.sub(
        r"\}\s*\n\s*\]\s*\n\}\s*\n,\s*\n",
        "},\n    ",
        raw,
    )


def _load_single_question_file(path: str) -> dict:
    with open(path, encoding="utf-8") as fh:
        raw = fh.read()
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return json.loads(_repair_question_json(raw))


def _merge_question_banks(files: list[str]) -> dict:
    """Merge question1 + question2 so each topic has up to 60 questions."""
    merged_topics: dict[int, dict] = {}
    number_offset = 0

    for path in files:
        if not os.path.isfile(path):
            raise FileNotFoundError(f"فایل بانک سوال یافت نشد: {path}")

        data = _load_single_question_file(path)
        file_max_number = 0

        for topic in data.get("mabahith", []):
            topic_id = int(topic["id"])
            title = topic.get("onvan") or ""
            questions = list(topic.get("soalat") or [])

            if topic_id not in merged_topics:
                merged_topics[topic_id] = {
                    "id": topic_id,
                    "onvan": title,
                    "soalat": [],
                }
            elif title and not merged_topics[topic_id].get("onvan"):
                merged_topics[topic_id]["onvan"] = title

            for q in questions:
                item = dict(q)
                base_number = int(item.get("shomareh") or 0)
                file_max_number = max(file_max_number, base_number)
                item["shomareh"] = number_offset + base_number
                merged_topics[topic_id]["soalat"].append(item)

        number_offset += file_max_number

    topics = [merged_topics[k] for k in sorted(merged_topics)]
    return {"mabahith": topics}


def _question_bank_version_digest() -> str:
    """Include the deterministic generator version in the bank digest."""
    try:
        from backend.question_gen import GEN_VERSION
        return GEN_VERSION + ":dedupe54"
    except Exception:
        return "none"


def _load_question_data() -> dict:
    """Merge base + handwritten banks, then append the deterministic
    generated bank (jury issue #6: much larger, more varied question bank).
    Nothing is deleted — the generated questions are ADDITIVE per topic."""
    merged = _merge_question_banks(QUESTION_JSON_FILES)
    try:
        from backend.question_gen import generate_bank
        titles = {t["id"]: t.get("onvan") or "" for t in merged.get("mabahith", [])}
        generated = generate_bank(titles)
        existing_ids = {t["id"] for t in merged.get("mabahith", [])}
        for g in generated.get("mabahith", []):
            tid = g["id"]
            extra = [dict(q) for q in g.get("soalat", [])]
            for q in extra:
                # keep generator numbering unique and far from base numbering
                q.setdefault("shomareh", 100000 + tid * 1000 + len(merged["mabahith"]))
                # راند ۵۲: سؤال‌های تولیدیِ قالبی quality=1 (بدون ترجیح در انتخاب)
                q["quality"] = 1
            if tid in existing_ids:
                for t in merged["mabahith"]:
                    if t["id"] == tid:
                        t["soalat"].extend(extra)
                        break
            else:
                merged["mabahith"].append({"id": tid, "onvan": g.get("onvan") or f"مبحث {tid}", "soalat": extra})
    except Exception as exc:  # generator failure must never break seeding of base files
        logger.warning("question generator skipped: %s", exc)
    # راند ۵۴: حذف تکراری‌ها — یک سؤال تا ۴۲ بار در بانک بود. کلید یکتا روی
    # متن نرمال‌شدهٔ هر مبحث؛ نسخهٔ باکیفیت‌تر (دست‌نویس) می‌ماند.
    _digits = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
    for topic in merged["mabahith"]:
        seen: dict[str, dict] = {}
        order: list[str] = []
        for q in topic.get("soalat", []):
            key = re.sub(r"\s+", " ", str(q.get("matn") or "").translate(_digits)).strip().lower()
            if not key:
                continue
            prev = seen.get(key)
            if prev is None:
                seen[key] = q
                order.append(key)
            elif int(q.get("quality") or 2) > int(prev.get("quality") or 2):
                seen[key] = q
        topic["soalat"] = [seen[k] for k in order]
    merged["mabahith"] = [t for t in merged["mabahith"] if t.get("soalat")]
    return merged


def _normalize_letter(value: str) -> str:
    for letter in ("الف", "ب", "ج", "د"):
        if value.strip().startswith(letter):
            return letter
    return value.strip()


def _questions_digest() -> str:
    digest = hashlib.sha256()
    for path in QUESTION_JSON_FILES:
        with open(path, "rb") as fh:
            digest.update(fh.read())
    digest.update(_question_bank_version_digest().encode())
    return digest.hexdigest()


def _stored_questions_digest() -> str | None:
    try:
        with open(QUESTIONS_HASH_PATH, encoding="utf-8") as fh:
            return fh.read().strip() or None
    except OSError:
        return None


def _save_questions_digest(digest: str) -> None:
    os.makedirs(os.path.dirname(QUESTIONS_HASH_PATH), exist_ok=True)
    with open(QUESTIONS_HASH_PATH, "w", encoding="utf-8") as fh:
        fh.write(digest)


def seed_questions(force: bool = False) -> int:
    digest = _questions_digest()
    stored_digest = _stored_questions_digest()

    conn = get_db()
    try:
        count = conn.execute("SELECT COUNT(*) AS c FROM questions").fetchone()["c"]
        if count > 0 and not force and stored_digest == digest:
            return count

        data = _load_question_data()
        conn.execute("DELETE FROM questions")
        conn.execute("DELETE FROM topics")

        total = 0
        insert_sql = (
            "INSERT INTO questions("
            "topic_id, number_in_topic, difficulty, text, options, correct, explanation, qtype, hint, quality) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)"
        )
        for topic in data.get("mabahith", []):
            topic_id = topic["id"]
            title = topic["onvan"]
            conn.execute(
                get_upsert_query(
                    conn,
                    "INSERT OR REPLACE INTO topics(id, title) VALUES (%s, %s)",
                    "INSERT INTO topics(id, title) VALUES (%s, %s) ON CONFLICT (id) DO UPDATE SET title = excluded.title",
                ),
                (topic_id, title),
            )
            params = []
            for q in topic.get("soalat", []):
                params.append(
                    (
                        topic_id,
                        q.get("shomareh"),
                        q.get("sakhtgi", ""),
                        q.get("matn", ""),
                        json.dumps(q.get("gozineha", []), ensure_ascii=False),
                        _normalize_letter(q.get("gozine_sahih", "")),
                        q.get("pasaakh_tashrihi", ""),
                        q.get("type", "") or "محاسباتی",
                        q.get("hint", "") or "",
                        # راند ۵۲: همهٔ فایل‌های «دست‌نویس» quality=2 می‌گیرند (ترجیح در انتخاب)؛
                        # سؤال‌های تولیدیِ question_gen (قالبی) quality=1 می‌مانند.
                        int(q.get("quality") or 2),
                    )
                )
                total += 1
            if params:
                conn.executemany(insert_sql, params)

        conn.commit()
    finally:
        conn.close()
    _save_questions_digest(digest)
    return total


if __name__ == "__main__":
    init_db()
    imported = seed_questions(force=True)
    data = _load_question_data()
    per_topic = [len(t.get("soalat", [])) for t in data.get("mabahith", [])]
    print(f"Imported {imported} questions across {len(per_topic)} topics.")
    print(f"Questions per topic: {per_topic}")
