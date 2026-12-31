"""سید بانک سؤال — نسخه‌دار و upsert (راند ۴؛ جزئیات پایین فایل).

مهر هش بانک داخل خود دیتابیس است، نه فایل روی دیسک؛ سید هرگز DELETE
نمی‌کند و دادهٔ کاربر (حساب/XP/پیشرفت) دست نمی‌خورد.
"""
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
# منسوخ (راند ۴): مهر هش دیگر فایل نیست و داخل دیتابیس است؛ این ثابت فقط
# برای سازگاری با تست‌ها/ابزار قدیمی مانده و خوانده/نوشته نمی‌شود.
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


# ─── راند ۴: سیدِ نسخه‌دار و upsert (بدون حذف، بدون پاک‌شدن دادهٔ کاربر) ───
#
# باگ قدیمیِ «روی سرور آپدیت نمی‌شود»: هش بانک در فایل
# data/.questions_json.sha256 نگه داشته می‌شد. آن فایل همراه کد/حجم داده
# جابه‌جا می‌شد، پس روی سرور هشِ تازه دیده می‌شد ولی دیتابیس هنوز سؤال‌های
# قدیمی را داشت و سید رد می‌شد. حالا مهرِ هش داخل خود دیتابیس
# (app_settings) است: هرجا دیتابیس هست، مهرش هم همان‌جاست.
# علاوه بر آن، سید دیگر DELETE نمی‌کند: سؤال‌ها با کلید طبیعی
# (مبحث + متن نرمال‌شده) upsert می‌شوند تا id سؤال و ارجاع‌های
# پیشرفت/آزمون/مرور کاربر حفظ شود و کاربر/XP/پیشرفت هرگز دست نخورد.

META_QUESTIONS_DIGEST = "content.questions_digest"
META_QUESTIONS_COUNT = "content.questions_count"
META_SEEDED_AT = "content.seeded_at"
META_CONTENT_VERSION = "content.version"


def _questions_digest() -> str:
    """هش بانک سؤال روی دیسک + نسخهٔ مولد + نسخهٔ محتوا."""
    from backend.version import CONTENT_VERSION

    digest = hashlib.sha256()
    for path in QUESTION_JSON_FILES:
        with open(path, "rb") as fh:
            digest.update(fh.read())
    digest.update(_question_bank_version_digest().encode())
    digest.update(b"|content:")
    digest.update(CONTENT_VERSION.encode())
    return digest.hexdigest()


def _data_digest(data: dict) -> str:
    """هش دادهٔ تزریق‌شده (تست/ابزار) — همان نقش _questions_digest."""
    from backend.version import CONTENT_VERSION

    canonical = json.dumps(data, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(
        (canonical + "|content:" + CONTENT_VERSION).encode("utf-8")
    ).hexdigest()


def seed_status(conn=None) -> dict:
    """وضعیت سید از روی مهرهای داخل دیتابیس (برای /api/version و سلامت)."""
    from backend.migrations import read_meta

    own = conn is None
    if own:
        conn = get_db()
    try:
        count = conn.execute("SELECT COUNT(*) AS c FROM questions").fetchone()["c"]
        return {
            "questions_count": int(count),
            "digest": read_meta(conn, META_QUESTIONS_DIGEST),
            "stamped_count": read_meta(conn, META_QUESTIONS_COUNT),
            "content_version": read_meta(conn, META_CONTENT_VERSION),
            "seeded_at": read_meta(conn, META_SEEDED_AT),
        }
    finally:
        if own:
            conn.close()


def _question_row(topic_id: int, q: dict) -> tuple:
    """ردیف نرمال‌شدهٔ سؤال بانک، به ترتیب ستون‌های upsert."""
    from backend.migrations import content_key_for

    text = q.get("matn", "")
    return (
        topic_id,
        q.get("shomareh"),
        q.get("sakhtgi", "") or "",
        text,
        json.dumps(q.get("gozineha", []), ensure_ascii=False),
        _normalize_letter(q.get("gozine_sahih", "") or ""),
        q.get("pasaakh_tashrihi", "") or "",
        q.get("type", "") or "محاسباتی",
        q.get("hint", "") or "",
        # راند ۵۲: دست‌نویس quality=2؛ تولیدیِ question_gen quality=1.
        int(q.get("quality") or 2),
        content_key_for(topic_id, text),
    )


def seed_questions(force: bool = False, conn=None, data: dict | None = None) -> int:
    """سید بانک سؤال به‌صورت upsert نسخه‌دار.

    * اگر مهر هش داخل دیتابیس با هش فعلی یکی باشد و تعداد سؤال‌ها کم
      نشده باشد، کاری نمی‌کند (استارت سریع).
    * وگرنه: مبحث‌ها upsert، سؤال تازه insert، سؤال موجود با همان id
      update، و سؤال بانکیِ حذف‌شده از بانک تازه quality=0 (بازنشسته،
      نه حذف) می‌شود. هیچ جدول کاربری دست نمی‌خورد.
    * ``data``/``conn`` برای تست تزریق می‌شوند؛ در تولید None هستند.

    برمی‌گرداند: تعداد سؤال‌های بانک در این نسخه.
    """
    from backend.migrations import read_meta, run_migrations, stamp_meta
    from backend.version import CONTENT_VERSION

    digest = _data_digest(data) if data is not None else _questions_digest()
    own_conn = conn is None
    if own_conn:
        conn = get_db()
    try:
        # ستون‌های content_key/source باید باشند (دیتابیس قدیمیِ قبل از راند ۴).
        run_migrations(conn)

        stored_digest = read_meta(conn, META_QUESTIONS_DIGEST)
        stamped_count = read_meta(conn, META_QUESTIONS_COUNT)
        count = int(conn.execute("SELECT COUNT(*) AS c FROM questions").fetchone()["c"])
        topics_count = int(conn.execute("SELECT COUNT(*) AS c FROM topics").fetchone()["c"])
        if (
            not force
            and stored_digest == digest
            and count > 0
            and topics_count > 0
            and (stamped_count is None or count >= int(stamped_count))
        ):
            logger.info("seed: up to date (digest %s…, %d questions)", digest[:12], count)
            return int(stamped_count) if stamped_count is not None else count

        if data is None:
            data = _load_question_data()

        # نگاشت ردیف‌های موجود با کلید طبیعی؛ ردیف‌های قدیمیِ بدون کلید
        # هم با (مبحث، متن نرمال‌شده) شناخته و کلیدشان بک‌فیل می‌شود.
        from backend.migrations import content_key_for

        existing: dict[str, dict] = {}
        for row in conn.execute(
            "SELECT id, topic_id, number_in_topic, difficulty, text, options, "
            "correct, explanation, qtype, hint, quality, content_key, source "
            "FROM questions"
        ).fetchall():
            key = row.get("content_key") or content_key_for(row["topic_id"], row["text"])
            # اگر تکراری قدیمی هست، اولین (قدیمی‌ترین id) برنده است.
            existing.setdefault(key, row)

        inserts: list[tuple] = []
        updates: list[tuple] = []
        seen_keys: set[str] = set()
        total = 0
        for topic in data.get("mabahith", []):
            topic_id = int(topic["id"])
            title = topic.get("onvan") or ""
            conn.execute(
                get_upsert_query(
                    conn,
                    "INSERT OR REPLACE INTO topics(id, title) VALUES (%s, %s)",
                    "INSERT INTO topics(id, title) VALUES (%s, %s) "
                    "ON CONFLICT (id) DO UPDATE SET title = excluded.title",
                ),
                (topic_id, title),
            )
            for q in topic.get("soalat", []):
                row = _question_row(topic_id, q)
                key = row[-1]
                if key in seen_keys:
                    continue  # تکراری داخل خود بانک (dedupe قبلاً انجام شده)
                seen_keys.add(key)
                total += 1
                old = existing.get(key)
                if old is None:
                    inserts.append(row)
                    continue
                # quality=0 یعنی «خراب» (exam_service علامت زده)؛ اگر متن/
                # گزینه/پاسخ عوض نشده، خراب بودنش را برنگردانیم.
                quality = row[9]
                content_changed = (
                    (old.get("text") or "") != row[3]
                    or (old.get("options") or "") != row[4]
                    or (old.get("correct") or "") != row[5]
                )
                if int(old.get("quality") or 1) == 0 and not content_changed:
                    quality = 0
                new_values = (
                    row[0], row[1], row[2], row[3], row[4], row[5], row[6],
                    row[7], row[8], quality, key,
                )
                old_values = (
                    old.get("topic_id"), old.get("number_in_topic"),
                    old.get("difficulty") or "", old.get("text") or "",
                    old.get("options") or "", old.get("correct") or "",
                    old.get("explanation") or "", old.get("qtype") or "",
                    old.get("hint") or "",
                    int(old.get("quality") or 1) if old.get("quality") is not None else 1,
                    old.get("content_key") or key,
                )
                if new_values != old_values or (old.get("source") or "") != "bank":
                    updates.append(new_values + (old["id"],))

        if inserts:
            conn.executemany(
                "INSERT INTO questions(topic_id, number_in_topic, difficulty, text, "
                "options, correct, explanation, qtype, hint, quality, content_key, source) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 'bank')",
                inserts,
            )
        if updates:
            conn.executemany(
                "UPDATE questions SET topic_id=%s, number_in_topic=%s, difficulty=%s, "
                "text=%s, options=%s, correct=%s, explanation=%s, qtype=%s, hint=%s, "
                "quality=%s, content_key=%s, source='bank' WHERE id=%s",
                updates,
            )
        # بازنشستگی سؤال‌های بانکی که از بانک تازه حذف شده‌اند: حذف نه،
        # quality=0 تا از آزمون/تمرین کنار بروند ولی تاریخچه نشکند.
        retired = 0
        stale_ids = [
            row["id"]
            for key, row in existing.items()
            if key not in seen_keys and (row.get("source") or "") == "bank"
            and int(row.get("quality") or 1) != 0
        ]
        if stale_ids:
            conn.executemany(
                "UPDATE questions SET quality=0 WHERE id=%s",
                [(i,) for i in stale_ids],
            )
            retired = len(stale_ids)

        stamp_meta(conn, META_QUESTIONS_DIGEST, digest)
        stamp_meta(conn, META_QUESTIONS_COUNT, str(total))
        stamp_meta(conn, META_CONTENT_VERSION, CONTENT_VERSION)
        row = conn.execute("SELECT CURRENT_TIMESTAMP AS ts").fetchone()
        stamp_meta(conn, META_SEEDED_AT, str(row["ts"]))
        conn.commit()
        logger.info(
            "seed: upsert done total=%d inserted=%d updated=%d retired=%d digest=%s…",
            total, len(inserts), len(updates), retired, digest[:12],
        )
        return total
    except Exception:
        try:
            conn.rollback()
        except Exception:
            pass
        raise
    finally:
        if own_conn:
            conn.close()


if __name__ == "__main__":
    init_db()
    imported = seed_questions(force=True)
    data = _load_question_data()
    per_topic = [len(t.get("soalat", [])) for t in data.get("mabahith", [])]
    print(f"Imported {imported} questions across {len(per_topic)} topics.")
    print(f"Questions per topic: {per_topic}")
