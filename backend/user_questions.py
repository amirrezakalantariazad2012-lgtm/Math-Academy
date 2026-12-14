import json

from backend.database import get_db, get_insert_id
from backend.quiz_engine import LETTERS, normalize_letter

# ═══ راند ۳۸: نقشهٔ پایهٔ مباحث — منبع واحد شد grade_policy ═══
# (تاریخچه: راند ۱۵ نقشه را سرورمحور کرد؛ راند ۳۸ همهٔ گیت‌های پایه یکجا شدند)
from backend.grade_policy import (  # noqa: F401 — بازصادری برای سازگاری همهٔ فراخوان‌های قدیمی
    TOPIC_GRADES,
    normalize_grade as resolve_grade,
    topic_allowed as grade_allowed,
)

VALID_QTYPES = ("محاسباتی", "کلامی", "مفهومی", "استدلالی")

# ═══ راند ۲۴/۲۵: مباحث ویژهٔ سمپاد — فقط برای دانش‌آموز سمپاد سرو می‌شوند ═══
SAMPAD_TOPIC_IDS = frozenset(range(901, 940))


def _validate_images(data: dict) -> str | None:
    fields = [
        "text_image",
        "option_a_image",
        "option_b_image",
        "option_c_image",
        "option_d_image",
    ]
    for field in fields:
        value = data.get(field)
        if not value:
            return f"تصویر {field} الزامی است"
    return None


def _row_to_exam_question(row: dict) -> dict:
    letters = list(LETTERS)
    option_images = [
        row["option_a_image"],
        row["option_b_image"],
        row["option_c_image"],
        row["option_d_image"],
    ]
    options = [f"{letters[i]})" for i in range(4)]
    return {
        "id": f"u-{row['id']}",
        "question_id": row["id"],
        "topic_id": row["topic_id"],
        "topic_title": row.get("topic_title") or "",
        "difficulty": row.get("difficulty") or "ساده",
        "text": "",
        "text_image": row["text_image"],
        "options": options,
        "option_images": option_images,
        "option_a_image": row["option_a_image"],
        "option_b_image": row["option_b_image"],
        "option_c_image": row["option_c_image"],
        "option_d_image": row["option_d_image"],
        "correct": row["correct"],
        "explanation": "",
        "explanation_image": row.get("explanation_image"),
        "is_custom": True,
    }


def get_topics_with_counts(user_id: int | None = None, grade=None, is_sampad: bool = False):
    conn = get_db()
    rows = conn.execute(
        """
        SELECT t.id, t.title,
               COUNT(DISTINCT q.id) AS question_count,
               COUNT(DISTINCT uq.id) AS user_question_count
        FROM topics t
        LEFT JOIN questions q ON q.topic_id = t.id
        LEFT JOIN user_questions uq ON uq.topic_id = t.id
            AND (%s IS NOT NULL AND uq.user_id = %s)
        GROUP BY t.id, t.title
        ORDER BY t.id
        """,
        (user_id, user_id),
    ).fetchall()
    conn.close()
    topics = [dict(r) for r in rows]

    # ═══ راند ۱۵: فیلتر پایهٔ سمت سرور — مبحث خارج از سرفصل کتاب پایه اصلاً نمی‌آید
    # ═══ راند ۲۴: فیلتر سمپاد — مباحث ۹۰۱+ فقط برای دانش‌آموز سمپاد
    topics = [t for t in topics if grade_allowed(t["id"], grade, is_sampad=is_sampad)]
    for t in topics:
        if int(t["id"]) in SAMPAD_TOPIC_IDS:
            t["is_sampad"] = True

    # per-type breakdown so the UI can badge questions (کلامی/مفهومی/استدلالی)
    try:
        conn = get_db()
        type_rows = conn.execute(
            "SELECT topic_id, COALESCE(NULLIF(qtype, ''), 'محاسباتی') AS qtype, COUNT(*) AS c "
            "FROM questions GROUP BY topic_id, qtype"
        ).fetchall()
        conn.close()
        type_map: dict[int, dict[str, int]] = {}
        for r in type_rows:
            d = dict(r)
            type_map.setdefault(d["topic_id"], {})[d["qtype"]] = int(d["c"])
        for t in topics:
            t["types"] = type_map.get(t["id"], {})
    except Exception:
        for t in topics:
            t["types"] = {}
    return topics


def list_user_questions(user_id: int, topic_id: int | None = None):
    conn = get_db()
    query = """
        SELECT uq.*, t.title AS topic_title
        FROM user_questions uq
        JOIN topics t ON t.id = uq.topic_id
        WHERE uq.user_id = %s
    """
    params: list = [user_id]
    if topic_id:
        query += " AND uq.topic_id = %s"
        params.append(topic_id)
    query += " ORDER BY uq.id DESC"
    rows = conn.execute(query, params).fetchall()
    conn.close()
    return [_row_to_exam_question(dict(r)) for r in rows]


def get_user_question(user_id: int, question_id: int) -> dict | None:
    conn = get_db()
    row = conn.execute(
        """
        SELECT uq.*, t.title AS topic_title
        FROM user_questions uq
        JOIN topics t ON t.id = uq.topic_id
        WHERE uq.id = %s AND uq.user_id = %s
        """,
        (question_id, user_id),
    ).fetchone()
    conn.close()
    if not row:
        return None
    return _row_to_exam_question(dict(row))


def delete_user_question(user_id: int, question_id: int) -> bool:
    conn = get_db()
    cur = conn.execute(
        "DELETE FROM user_questions WHERE id = %s AND user_id = %s",
        (question_id, user_id),
    )
    conn.commit()
    deleted = cur.rowcount > 0
    conn.close()
    return deleted


def update_user_question(user_id: int, question_id: int, data: dict) -> tuple[dict | None, str | None]:
    existing = get_user_question(user_id, question_id)
    if not existing:
        return None, "سوال یافت نشد"

    merged = {
        "topic_id": int(data.get("topic_id") or existing["topic_id"]),
        "correct": data.get("correct") or existing["correct"],
        "difficulty": (data.get("difficulty") or existing["difficulty"] or "ساده").strip(),
        "text_image": data.get("text_image") or existing["text_image"],
        "option_a_image": data.get("option_a_image") or existing["option_a_image"],
        "option_b_image": data.get("option_b_image") or existing["option_b_image"],
        "option_c_image": data.get("option_c_image") or existing["option_c_image"],
        "option_d_image": data.get("option_d_image") or existing["option_d_image"],
        "explanation_image": data.get("explanation_image") if "explanation_image" in data else existing.get("explanation_image"),
    }

    err = _validate_images(merged)
    if err:
        return None, err

    correct = normalize_letter(merged["correct"] or "")
    if correct not in LETTERS:
        return None, "گزینه صحیح نامعتبر است"

    conn = get_db()
    topic = conn.execute("SELECT id FROM topics WHERE id = %s", (merged["topic_id"],)).fetchone()
    if not topic:
        conn.close()
        return None, "مبحث انتخاب‌شده معتبر نیست"

    conn.execute(
        """
        UPDATE user_questions SET
            topic_id = %s, difficulty = %s, text_image = %s,
            option_a_image = %s, option_b_image = %s, option_c_image = %s, option_d_image = %s,
            correct = %s, explanation_image = %s
        WHERE id = %s AND user_id = %s
        """,
        (
            merged["topic_id"],
            merged["difficulty"],
            merged["text_image"],
            merged["option_a_image"],
            merged["option_b_image"],
            merged["option_c_image"],
            merged["option_d_image"],
            correct,
            merged.get("explanation_image"),
            question_id,
            user_id,
        ),
    )
    conn.commit()
    conn.close()
    return get_user_question(user_id, question_id), None


def create_user_question(user_id: int, data: dict) -> tuple[dict | None, str | None]:
    err = _validate_images(data)
    if err:
        return None, err

    topic_id = int(data.get("topic_id") or 0)
    correct = normalize_letter(data.get("correct") or "")
    if correct not in LETTERS:
        return None, "گزینه صحیح نامعتبر است"

    conn = get_db()
    topic = conn.execute("SELECT id FROM topics WHERE id = %s", (topic_id,)).fetchone()
    if not topic:
        conn.close()
        return None, "مبحث انتخاب‌شده معتبر نیست"

    insert_sql = """
        INSERT INTO user_questions(
            user_id, topic_id, difficulty, text_image,
            option_a_image, option_b_image, option_c_image, option_d_image,
            correct, explanation_image
        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        """
    if not getattr(conn, '_is_sqlite', False):
        insert_sql += " RETURNING id"

    cursor = conn.execute(
        insert_sql,
        (
            user_id,
            topic_id,
            (data.get("difficulty") or "ساده").strip(),
            data["text_image"],
            data["option_a_image"],
            data["option_b_image"],
            data["option_c_image"],
            data["option_d_image"],
            correct,
            data.get("explanation_image"),
        ),
    )
    conn.commit()
    new_id = get_insert_id(cursor, conn)
    if new_id is None:
        conn.rollback()
        conn.close()
        raise RuntimeError("Failed to create user question")
    row = conn.execute(
        """
        SELECT uq.*, t.title AS topic_title
        FROM user_questions uq
        JOIN topics t ON t.id = uq.topic_id
        WHERE uq.id = %s
        """,
        (new_id,),
    ).fetchone()
    conn.close()
    return _row_to_exam_question(dict(row)), None


def _fetch_default_pool(conn, topic_id: int) -> list[dict]:
    rows = conn.execute(
        """
        SELECT q.*, t.title AS topic_title
        FROM questions q
        JOIN topics t ON t.id = q.topic_id
        WHERE q.topic_id = %s
        """,
        (topic_id,),
    ).fetchall()
    result = []
    for q in rows:
        item = dict(q)
        item["options"] = json.loads(item["options"])
        item["is_custom"] = False
        result.append(item)
    return result


def _fetch_user_pool(conn, user_id: int, topic_id: int) -> list[dict]:
    rows = conn.execute(
        """
        SELECT uq.*, t.title AS topic_title
        FROM user_questions uq
        JOIN topics t ON t.id = uq.topic_id
        WHERE uq.user_id = %s AND uq.topic_id = %s
        """,
        (user_id, topic_id),
    ).fetchall()
    return [_row_to_exam_question(dict(r)) for r in rows]


def count_user_questions(user_id: int) -> int:
    conn = get_db()
    row = conn.execute(
        "SELECT COUNT(*) AS c FROM user_questions WHERE user_id = %s",
        (user_id,),
    ).fetchone()
    conn.close()
    return int(row["c"]) if row else 0


def _pick_mixed(default_pool: list[dict], user_pool: list[dict], count: int) -> list[dict]:
    import random

    if count <= 0:
        return []
    if not default_pool and not user_pool:
        return []
    if not user_pool:
        return _stratified_sample(default_pool, min(count, len(default_pool)), random.Random())
    if not default_pool:
        return random.sample(user_pool, min(count, len(user_pool)))

    total_available = len(default_pool) + len(user_pool)
    count = min(count, total_available)

    if count == 1:
        return random.sample(default_pool + user_pool, 1)

    user_count = min(len(user_pool), max(1, count // 2))
    default_count = min(len(default_pool), count - user_count)

    if default_count == 0:
        user_count = min(count, len(user_pool))
        default_count = count - user_count
    if user_count == 0:
        default_count = min(count, len(default_pool))
        user_count = count - default_count

    remainder = count - user_count - default_count
    while remainder > 0:
        added = False
        if user_count < len(user_pool):
            user_count += 1
            remainder -= 1
            added = True
        if remainder > 0 and default_count < len(default_pool):
            default_count += 1
            remainder -= 1
            added = True
        if not added:
            break

    picked = random.sample(user_pool, user_count) + random.sample(default_pool, default_count)
    random.shuffle(picked)
    return picked


def _filter_types(pool: list[dict], types) -> list[dict]:
    """راند ۱۵: فیلتر نوع سوال (محاسباتی/کلامی/مفهومی/استدلالی)."""
    clean = [t for t in (types or []) if t in VALID_QTYPES]
    if not clean or len(clean) >= len(VALID_QTYPES):
        return pool
    return [q for q in pool if (q.get("qtype") or "محاسباتی") in clean]


def _difficulty_weighted_take(bucket: list[dict], take: int, rng) -> list[dict]:
    """راند ۲۱ (کیفیت سوالات): داخل هر نوع، سهمیهٔ سختی.

    قبلاً نمونهٔ یکنواخت از بانک ۵سطحی باعث می‌شد ~۴۰٪ آزمون «خیلی آسان/آسان»
    باشد (حسِ سوالِ کلاس ششم). حالا مرکز ثقل آزمون روی متوسط/سخت است:
    خیلی آسان ۸٪ · آسان ۱۴٪ · متوسط ۳۴٪ · سخت ۲۸٪ · خیلی سخت ۱۶٪.
    انتخاب‌شده‌ها از باکت حذف می‌شوند تا مرحلهٔ پرکردن تکراری ندهد.
    """
    if take <= 0 or not bucket:
        return []
    groups: dict[str, list[dict]] = {}
    for q in bucket:
        d = (q.get("difficulty") or "متوسط").strip() or "متوسط"
        if d == "ساده":
            d = "آسان"  # لیبل قدیمی بانک اولیه
        groups.setdefault(d, []).append(q)
    for g in groups.values():
        rng.shuffle(g)
    quota = (("خیلی آسان", 0.08), ("آسان", 0.14), ("متوسط", 0.34), ("سخت", 0.28), ("خیلی سخت", 0.16))
    picked: list[dict] = []
    for d, share in quota:
        g = groups.get(d)
        if not g:
            continue
        # بدون کف max(1,…) — کف در نمونه‌های کوچک (۲تا۴ سوال) سهمیهٔ ۸٪ را
        # به ۲۵-۵۰٪ تبدیل می‌کرد (همان باگی که سطح آزمون را پایین می‌کشید)
        want = round(take * share) if len(g) >= take * share else len(g)
        t = min(want, take - len(picked))
        if t <= 0:
            continue
        picked.extend(g[:t])
        del g[:t]
    if len(picked) < take:
        rest = [q for g in groups.values() for q in g]
        rng.shuffle(rest)
        picked.extend(rest[: take - len(picked)])
    rng.shuffle(picked)
    if picked:
        chosen = {id(q) for q in picked}
        bucket[:] = [q for q in bucket if id(q) not in chosen]
    return picked


def _stratified_sample(pool: list[dict], count: int, rng) -> list[dict]:
    """راند ۱۵ (ایراد داور ۶): سهمیهٔ نوع — دیگر آزمونِ «همه محاسباتی» نمی‌شود.

    هدف: حداکثر ۴۰٪ محاسباتی؛ حداقل ~۲۰٪ کلامی و ~۲۰٪ استدلالی/مفهومی.
    راند ۲۱: داخل هر نوع هم سهمیهٔ سختی (_difficulty_weighted_take) —
    سطح کلی آزمون به سمت متوسط/سختِ همان پایه می‌رود.
    اگر سهمی در بانک موجود نباشد، از بقیهٔ سوالات پر می‌شود.
    """
    if count <= 0 or not pool:
        return []
    buckets: dict[str, list[dict]] = {}
    for q in pool:
        buckets.setdefault(q.get("qtype") or "محاسباتی", []).append(q)
    for b in buckets.values():
        rng.shuffle(b)

    quota = {"محاسباتی": 0.40, "کلامی": 0.20, "مفهومی": 0.20, "استدلالی": 0.20}
    picked: list[dict] = []
    used_types = set()
    for qtype, share in quota.items():
        b = buckets.get(qtype)
        if not b:
            continue
        want = max(1, round(count * share)) if len(b) >= count * share else len(b)
        take = min(want, count - len(picked))
        if take <= 0:
            break
        picked.extend(_difficulty_weighted_take(b, take, rng))
        used_types.add(qtype)
    # پرکردن باقی‌مانده از هر نوعی که مانده
    rest = [q for b in buckets.values() for q in b]
    rng.shuffle(rest)
    picked.extend(rest[: max(0, count - len(picked))])
    rng.shuffle(picked)
    return picked[:count]


def generate_exam(
    selections: list[dict], user_id: int | None = None, source: str = "default",
    grade=None, types=None, is_sampad: bool = False,
) -> tuple[list[dict], str | None]:
    import random

    rng = random.Random()
    source = (source or "default").lower()
    if source not in {"default", "custom", "mixed"}:
        source = "default"
    if source in {"custom", "mixed"} and not user_id:
        if source == "custom":
            return [], "برای آزمون از «سوالات من» باید با حساب کاربری وارد شده باشید."
        return [], "برای آزمون ترکیبی باید با حساب کاربری وارد شده باشید."

    conn = get_db()
    picked = []
    available_custom = 0
    blocked_topics: list[str] = []

    for sel in selections:
        topic_id = int(sel.get("topic_id", 0))
        custom_count = int(sel.get("custom_count", 0))
        default_count = int(sel.get("default_count", 0))
        count = int(sel.get("count", 0))

        # ═══ راند ۱۵ (ایراد داور ۳): اعمال پایه در سمت سرور ═══
        # ═══ راند ۲۴: + اعمال گیت سمپاد ═══
        if not grade_allowed(topic_id, grade, is_sampad=is_sampad):
            blocked_topics.append(str(topic_id))
            continue

        if source == "mixed":
            if custom_count <= 0 and default_count <= 0 and count <= 0:
                continue
        elif count <= 0:
            continue

        default_pool = _filter_types(_fetch_default_pool(conn, topic_id), types)
        user_pool = _fetch_user_pool(conn, user_id, topic_id) if user_id else []

        if source == "default":
            if not default_pool:
                continue
            take = min(count, len(default_pool))
            base = len(picked)
            picked.extend(_stratified_sample(default_pool, take, rng))
            # ═══ راند ۳۶: سؤال‌های هندسهٔ شکل‌دار اولویت می‌گیرند ═══
            # شکل دقیق (GeoFigure) باید به چشم بیاید؛ در غیر این صورت در استخرِ
            # بزرگ شانسی نمی‌افتاد. تا ۲ سؤال شکل‌دار در هر مبحث تضمین می‌شود.
            sel = picked[base:]
            fig_in_sel = sum(1 for q in sel if isinstance(q, dict) and q.get("figure"))
            if fig_in_sel < 2:
                sel_ids = {q.get("id") for q in sel}
                fig_pool = [q for q in default_pool
                            if isinstance(q, dict) and q.get("figure")
                            and q.get("id") not in sel_ids]
                rng.shuffle(fig_pool)
                # سؤال‌های تعاملی (pick) اولویت دارند — کلیک روی شکل، تجربهٔ غنی‌تری است
                try:
                    def _has_pick(q):
                        raw = q.get("figure") or ""
                        return '"pick"' in str(raw)
                    fig_pool.sort(key=lambda q: 0 if _has_pick(q) else 1)
                except Exception:
                    pass
                # راند ۳۷ (رفع باگ): اول به‌اندازهٔ نیاز «سؤال بی‌شکل» را از انتها
                # بیرون کن، بعد شکل‌دارها را اضافه کن — وگرنه pop دوم، شکلِ
                # اضافه‌شدهٔ اول را بیرون می‌انداخت و فقط ۱ شکل می‌ماند.
                add = fig_pool[: 2 - fig_in_sel]
                rm = 0
                for i in range(len(sel) - 1, -1, -1):
                    if rm >= len(add):
                        break
                    if not (isinstance(sel[i], dict) and sel[i].get("figure")):
                        sel.pop(i)
                        rm += 1
                sel.extend(add)
                picked = picked[:base] + sel

            # ═══ راند ۳۸: تضمین حضور سؤال‌های چندنوعی (رندرر اختصاصی) ═══
            # درست/غلط، عددی، جای‌خالی، مرتب‌سازی و جورکردنی باید در آزمون‌ها
            # واقعاً دیده شوند — تا ۲ سؤال چندنوعی در هر مبحث تضمین می‌شود.
            _kind_sel = [q for q in sel
                         if isinstance(q, dict) and (q.get("kind") or "").strip()]
            if len(_kind_sel) < 2 and count >= 4:
                sel_ids2 = {q.get("id") for q in sel}
                kind_pool = [q for q in default_pool
                             if isinstance(q, dict) and (q.get("kind") or "").strip()
                             and q.get("id") not in sel_ids2]
                rng.shuffle(kind_pool)
                add2 = kind_pool[: 2 - len(_kind_sel)]
                if add2:
                    rm2 = 0
                    for i in range(len(sel) - 1, -1, -1):
                        if rm2 >= len(add2):
                            break
                        qi = sel[i]
                        if not (isinstance(qi, dict)
                                and ((qi.get("kind") or "").strip() or qi.get("figure"))):
                            sel.pop(i)
                            rm2 += 1
                    sel.extend(add2)
                    picked = picked[:base] + sel
        elif source == "custom":
            available_custom += len(user_pool)
            if not user_pool:
                continue
            take = min(count, len(user_pool))
            picked.extend(rng.sample(user_pool, take))
        else:
            available_custom += len(user_pool)

            if custom_count > 0 or default_count > 0:
                if custom_count > 0 and user_pool:
                    take = min(custom_count, len(user_pool))
                    picked.extend(rng.sample(user_pool, take))
                if default_count > 0 and default_pool:
                    take = min(default_count, len(default_pool))
                    picked.extend(_stratified_sample(default_pool, take, rng))
            elif count > 0:
                picked.extend(_pick_mixed(_filter_types(default_pool, types), user_pool, count))

    conn.close()
    random.shuffle(picked)

    if not picked:
        if blocked_topics:
            return [], "مبحث انتخابی برای پایهٔ تحصیلی شما فعال نیست — فقط مباحث سرفصل کتاب پایهٔ خودتان را انتخاب کنید."
        if source == "custom":
            if available_custom == 0:
                return [], "هنوز سوالی در بانک «سوالات من» ذخیره نکرده‌اید. از تب سوالات من سوال اضافه کنید."
            return [], "برای مباحث انتخاب‌شده سوال شخصی کافی در بانک شما وجود ندارد."
        if source == "default":
            return [], "سوال پیش‌فرضی برای مباحث انتخاب‌شده یافت نشد."
        if source == "mixed":
            return [], "برای آزمون ترکیبی، تعداد سوال مباحث دارای سوال پیش‌فرض یا شخصی را انتخاب کنید."
        return [], "سوالی برای انتخاب‌های شما یافت نشد."

    result = []
    for q in picked:
        if q.get("is_custom"):
            result.append(q)
        else:
            figure = None
            raw_fig = (q.get("figure") if isinstance(q, dict) else None) or ""
            if isinstance(raw_fig, str) and raw_fig.strip():
                try:
                    figure = json.loads(raw_fig)
                except Exception:
                    figure = None
            result.append({
                "id": q["id"],
                "topic_id": q["topic_id"],
                "topic_title": q["topic_title"],
                "difficulty": q["difficulty"],
                "text": q["text"],
                "text_image": None,
                "options": q["options"],
                "option_images": None,
                "correct": q["correct"],
                "explanation": q["explanation"],
                "explanation_image": None,
                "qtype": (q.get("qtype") if isinstance(q, dict) else None) or "محاسباتی",
                "hint": (q.get("hint") if isinstance(q, dict) else None) or "",
                "figure": figure,  # راند ۳۶: شکل هندسی data-driven
                # راند ۳۸: نوع سؤال برای رندرر اختصاصی + هدف یادگیری
                "kind": (q.get("kind") if isinstance(q, dict) else None) or "",
                "learning_objective": (q.get("learning_objective") if isinstance(q, dict) else None) or "",
                "is_custom": False,
            })
    return result, None
