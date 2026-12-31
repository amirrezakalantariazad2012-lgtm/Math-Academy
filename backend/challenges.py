"""Daily/weekly challenges with admin approval and local leaderboard."""
from __future__ import annotations

import hashlib
import json
import logging
import re
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from backend.database import (
    get_admin_username,
    get_db,
    get_insert_id,
    get_last_n_days_expression,
    get_serial_primary_key,
)
from backend.gamification import award_xp

logger = logging.getLogger("challenges")

LOCAL_TZ = ZoneInfo("Asia/Tehran")
KINDS = frozenset({"daily", "weekly"})
LEVEL_IDS = ("easy", "medium", "hard")
LEVEL_META = {
    "easy": {"label": "آسان", "emoji": "🟢", "default_points": 5, "default_xp": 3},
    "medium": {"label": "متوسط", "emoji": "🟡", "default_points": 10, "default_xp": 5},
    "hard": {"label": "سخت", "emoji": "🔴", "default_points": 20, "default_xp": 10},
}
_MAX_IMAGE_LEN = 450 * 1024  # حجم داده‌رمزگشایی‌شدهٔ هر عکس پاسخ (۴۵۰ کیلوبایت)
_MAX_IMAGES_PER_QUESTION = 12
_MAX_ANSWER_IMAGES_PER_QUESTION = 6
_ANSWER_IMAGE_RE = re.compile(r"^data:image/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$")


def _json_ts(value) -> str | None:
    """Normalize DB timestamps to ISO strings for JSON responses (PostgreSQL-safe)."""
    if value is None:
        return None
    if isinstance(value, datetime):
        dt = value
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc).replace(microsecond=0).isoformat()
    text = str(value).strip()
    return text or None


def _flag_on(value) -> bool:
    """Treat INTEGER/BOOLEAN/string DB flags consistently."""
    if value is None:
        return False
    if isinstance(value, bool):
        return value
    try:
        return int(value) == 1
    except (TypeError, ValueError):
        return str(value).strip().lower() in {"1", "true", "yes", "on"}


def _validate_image(data_url: str | None, label: str = "تصویر") -> str | None:
    if not data_url:
        return None
    raw = str(data_url).strip()
    bad = f"{label} نامعتبر است (فقط PNG، JPG یا WEBP)"
    if len(raw) > _MAX_IMAGE_LEN * 4 // 3 + 64:
        raise ValueError(f"{label} بیش از حد بزرگ است (حداکثر ۴۵۰ کیلوبایت).")
    m = _ANSWER_IMAGE_RE.match(raw)
    if not m:
        raise ValueError(bad)
    try:
        import base64 as _b64

        decoded = _b64.b64decode(re.sub(r"\s+", "", m.group(2)), validate=True)
    except Exception as exc:
        raise ValueError(bad) from exc
    if not decoded or len(decoded) > _MAX_IMAGE_LEN:
        raise ValueError(f"{label} بیش از حد بزرگ است (حداکثر ۴۵۰ کیلوبایت).")
    return raw


def _validate_image_list(items, label: str = "تصویر", limit: int | None = None) -> list[str]:
    if not items:
        return []
    if not isinstance(items, list):
        items = [items]
    cap = _MAX_IMAGES_PER_QUESTION if limit is None else int(limit)
    if len(items) > cap:
        raise ValueError(f"{label}: حداکثر {cap} عکس برای هر بخش مجاز است")
    out: list[str] = []
    for i, item in enumerate(items[:cap]):
        validated = _validate_image(item, f"{label} #{i + 1}")
        if validated:
            out.append(validated)
    return out


def parse_answer_payload(answer_text: str | None) -> dict:
    """Parse stored answer_text — levels answers + optional per-question images."""
    raw = (answer_text or "").strip()
    if not raw:
        return {"levels": {}, "question_images": {}}
    if raw.startswith("{"):
        try:
            data = json.loads(raw)
            if isinstance(data, dict):
                return {
                    "levels": data.get("levels") or {},
                    "question_images": data.get("question_images") or {},
                }
        except json.JSONDecodeError:
            pass
    return {"levels": {"medium": [raw]}, "question_images": {}}


def _first_answer_image(question_images: dict) -> str | None:
    for imgs_by_q in (question_images or {}).values():
        if not isinstance(imgs_by_q, list):
            continue
        for q_imgs in imgs_by_q:
            if isinstance(q_imgs, list) and q_imgs:
                return q_imgs[0]
            if isinstance(q_imgs, str) and q_imgs:
                return q_imgs
    return None


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _safe_int(value, default: int = 0) -> int:
    try:
        return int(value or default)
    except (TypeError, ValueError):
        return default


def _parse_dt(value: str | None) -> datetime | None:
    raw = str(value or "").strip()
    if not raw:
        return None
    if raw.endswith("Z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
    except ValueError:
        try:
            dt = datetime.strptime(raw.split(".")[0], "%Y-%m-%d %H:%M:%S")
        except ValueError:
            return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _days_since(value: str | None) -> int | None:
    dt = _parse_dt(value)
    if not dt:
        return None
    return max(0, (datetime.now(timezone.utc) - dt).days)


def _freshness_bonus(last_activity_at: str | None) -> int:
    days = _days_since(last_activity_at)
    if days is None:
        return 0
    if days <= 1:
        return 28
    if days <= 7:
        return 18
    if days <= 30:
        return 8
    return 0


def _rank_title(score: int) -> str:
    if score >= 750:
        return "استاد آنلاین"
    if score >= 400:
        return "قهرمان چالش"
    if score >= 180:
        return "رقیب فعال"
    if score >= 60:
        return "در حال رشد"
    return "شروع مسیر"


def _compute_rank_score(profile: dict) -> int:
    xp = _safe_int(profile.get("xp"))
    challenge_points = _safe_int(profile.get("challenge_points"))
    approved = _safe_int(profile.get("approved_count"))
    recent_points = _safe_int(profile.get("recent_points"))
    active_days = _safe_int(profile.get("active_days"))
    device_count = _safe_int(profile.get("device_count"), 1)

    base = xp + challenge_points
    challenge_weight = round(challenge_points * 0.35)
    consistency = min(140, approved * 6 + active_days * 2)
    recent = min(110, round(recent_points * 0.35))
    device_bonus = min(24, max(0, device_count - 1) * 6)
    score = base + challenge_weight + consistency + recent + _freshness_bonus(profile.get("last_activity_at")) + device_bonus
    return max(0, int(score))


def _merge_rank_stats(base: dict, stats: dict | None) -> None:
    if not stats:
        return
    for key in ("approved_count", "recent_approved_count", "recent_points", "active_days", "device_count"):
        base[key] = max(_safe_int(base.get(key)), _safe_int(stats.get(key)))
    last = stats.get("last_activity_at")
    current = base.get("last_activity_at")
    if last and (not current or (_parse_dt(last) or datetime.min.replace(tzinfo=timezone.utc)) > (_parse_dt(current) or datetime.min.replace(tzinfo=timezone.utc))):
        base["last_activity_at"] = last


def _local_leaderboard_stats(conn) -> dict[str, dict]:
    stats: dict[str, dict] = {}
    cutoff_expr = get_last_n_days_expression(conn, "COALESCE(s.reviewed_at, s.created_at)", 30)
    for row in conn.execute(
        f"""
        SELECT LOWER(u.username) AS username,
               COUNT(*) AS approved_count,
               SUM(CASE WHEN {cutoff_expr} THEN 1 ELSE 0 END) AS recent_approved_count,
               SUM(CASE WHEN {cutoff_expr} THEN s.points_awarded ELSE 0 END) AS recent_points,
               COUNT(DISTINCT DATE(COALESCE(s.reviewed_at, s.created_at))) AS active_days,
               MAX(COALESCE(s.reviewed_at, s.created_at)) AS last_activity_at
        FROM challenge_submissions s
        JOIN users u ON u.id = s.user_id
        WHERE s.status = 'approved'
          AND LOWER(u.username) != LOWER(%s)
        GROUP BY LOWER(u.username)
        """,
        (get_admin_username(),),
    ).fetchall():
        stats[row["username"]] = {
            "approved_count": _safe_int(row["approved_count"]),
            "recent_approved_count": _safe_int(row["recent_approved_count"]),
            "recent_points": _safe_int(row["recent_points"]),
            "active_days": _safe_int(row["active_days"]),
            "last_activity_at": _json_ts(row["last_activity_at"]),
            "device_count": 1,
        }

    try:
        rows = conn.execute(
            """
            SELECT LOWER(u.username) AS username,
                   COUNT(DISTINCT COALESCE(NULLIF(us.device_extra, ''), NULLIF(us.hostname, ''), NULLIF(us.ip_address, ''), CAST(us.id AS TEXT))) AS device_count,
                   MAX(us.created_at) AS last_session_at
            FROM user_sessions us
            JOIN users u ON u.id = us.user_id
            WHERE LOWER(u.username) != LOWER(%s)
            GROUP BY LOWER(u.username)
            """,
            (get_admin_username(),),
        ).fetchall()
    except Exception:
        logger.exception("Failed to load device stats for leaderboard")
        rows = []
    for row in rows:
        key = row["username"]
        current = stats.setdefault(key, {
            "approved_count": 0,
            "recent_approved_count": 0,
            "recent_points": 0,
            "active_days": 0,
            "last_activity_at": None,
            "device_count": 1,
        })
        current["device_count"] = max(1, _safe_int(row["device_count"], 1))
        session_at = _json_ts(row["last_session_at"])
        if session_at and (not current.get("last_activity_at") or (_parse_dt(session_at) or datetime.min.replace(tzinfo=timezone.utc)) > (_parse_dt(current.get("last_activity_at")) or datetime.min.replace(tzinfo=timezone.utc))):
            current["last_activity_at"] = session_at
    return stats


def _period_bounds(kind: str) -> tuple[str, str]:
    now = datetime.now(LOCAL_TZ)
    if kind == "weekly":
        start = now - timedelta(days=now.weekday())
        start = start.replace(hour=0, minute=0, second=0, microsecond=0)
        end = start + timedelta(days=7)
    else:
        start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        end = start + timedelta(days=1)
    return (
        start.astimezone(timezone.utc).replace(microsecond=0).isoformat(),
        end.astimezone(timezone.utc).replace(microsecond=0).isoformat(),
    )


def deactivate_expired_challenges() -> int:
    """Mark expired challenges inactive so a new period can start."""
    now = _now_iso()
    conn = get_db()
    cur = conn.execute(
        "UPDATE challenges SET active = 0 WHERE active = 1 AND ends_at <= %s",
        (now,),
    )
    conn.commit()
    n = cur.rowcount
    conn.close()
    if n:
        try:
            _sync_challenges_to_online()
        except Exception:
            pass
    return n


def can_create_challenge(kind: str) -> tuple[bool, str]:
    """Admins can replace the current daily/weekly challenge at any time."""
    kind = (kind or "").strip().lower()
    if kind not in KINDS:
        return False, "نوع چالش نامعتبر است."
    deactivate_expired_challenges()
    return True, ""


def get_challenge_create_status() -> dict:
    deactivate_expired_challenges()
    out = {}
    for kind in ("daily", "weekly"):
        ok, msg = can_create_challenge(kind)
        starts_at, ends_at = _period_bounds(kind)
        out[kind] = {
            "can_create": ok,
            "message": msg if not ok else "",
            "next_period_starts": starts_at,
            "next_period_ends": ends_at,
        }
    return out


def ensure_challenges_schema() -> None:
    conn = get_db()
    serial_pk = get_serial_primary_key(conn)

    conn.execute(f"""
    CREATE TABLE IF NOT EXISTS challenges(
        id {serial_pk},
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        question_text TEXT NOT NULL,
        question_image TEXT,
        default_xp INTEGER NOT NULL DEFAULT 5,
        default_points INTEGER NOT NULL DEFAULT 10,
        starts_at TEXT NOT NULL,
        ends_at TEXT NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
    """)
    conn.execute(f"""
    CREATE TABLE IF NOT EXISTS challenge_submissions(
        id {serial_pk},
        challenge_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        answer_text TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        points_awarded INTEGER NOT NULL DEFAULT 0,
        xp_awarded INTEGER NOT NULL DEFAULT 0,
        reviewed_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(challenge_id, user_id),
        FOREIGN KEY (challenge_id) REFERENCES challenges(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )
    """)
    conn.execute("""
    CREATE INDEX IF NOT EXISTS idx_challenges_kind_active
    ON challenges(kind, active, ends_at)
    """)
    conn.execute("""
    CREATE INDEX IF NOT EXISTS idx_challenge_submissions_status
    ON challenge_submissions(status, created_at)
    """)
    from backend.runtime_mode import is_server_runtime
    from backend.database import get_table_columns
    if is_server_runtime():
        cols = [r["column_name"] for r in conn.execute(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema='public' AND table_name=%s",
            ("users",)
        ).fetchall()]
        if "challenge_points" not in cols:
            conn.execute("ALTER TABLE users ADD COLUMN challenge_points INTEGER NOT NULL DEFAULT 0")
        sub_cols = [r["column_name"] for r in conn.execute(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema='public' AND table_name=%s",
            ("challenge_submissions",)
        ).fetchall()]
        if "answer_image" not in sub_cols:
            conn.execute("ALTER TABLE challenge_submissions ADD COLUMN answer_image TEXT")
        ch_cols = [r["column_name"] for r in conn.execute(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema='public' AND table_name=%s",
            ("challenges",)
        ).fetchall()]
        if "levels_json" not in ch_cols:
            conn.execute("ALTER TABLE challenges ADD COLUMN levels_json TEXT")
    else:
        cols = get_table_columns(conn, "users")
        if "challenge_points" not in cols:
            conn.execute("ALTER TABLE users ADD COLUMN challenge_points INTEGER NOT NULL DEFAULT 0")
        sub_cols = get_table_columns(conn, "challenge_submissions")
        if "answer_image" not in sub_cols:
            conn.execute("ALTER TABLE challenge_submissions ADD COLUMN answer_image TEXT")
        ch_cols = get_table_columns(conn, "challenges")
        if "levels_json" not in ch_cols:
            conn.execute("ALTER TABLE challenges ADD COLUMN levels_json TEXT")
    conn.commit()
    conn.close()


def is_admin_user(user_id: int) -> bool:
    """راند ۲۱: اول ستون role چک می‌شود، بعد تطابق نام کاربری ادمین اصلی.

    ستون role ممکن است هنوز مهاجرت نشده باشد → خطا را می‌بلعیم و به روش
    قدیمی (نام کاربری) برمی‌گردیم تا هیچ مسیری نشکند.
    """
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT username, role FROM users WHERE id = %s", (user_id,)
        ).fetchone()
    except Exception:
        try:
            row = conn.execute(
                "SELECT username FROM users WHERE id = %s", (user_id,)
            ).fetchone()
        except Exception:
            return False
    finally:
        conn.close()
    if not row:
        return False
    try:
        if str(row.get("role") or "").strip().lower() == "admin":
            return True
    except (KeyError, IndexError):
        pass
    admin_name = get_admin_username().lower()
    return str(row["username"]).lower() == admin_name


def _row_challenge(row) -> dict:
    keys = set(row.keys()) if hasattr(row, "keys") else set()
    out = {
        "id": row["id"],
        "kind": row["kind"],
        "title": row["title"],
        "question_text": row["question_text"],
        "question_image": row["question_image"],
        "default_xp": int(row["default_xp"] or 0),
        "default_points": int(row["default_points"] or 0),
        "starts_at": _json_ts(row["starts_at"]) or "",
        "ends_at": _json_ts(row["ends_at"]) or "",
        "active": _flag_on(row["active"]),
        "created_at": _json_ts(row["created_at"]),
        "levels_json": row["levels_json"] if "levels_json" in keys else None,
    }
    out["levels"] = parse_challenge_levels(out)
    return out


def sanitize_plain_text(text: str) -> str:
    import re

    raw = (text or "").strip()
    if not raw:
        return ""
    raw = re.sub(r"```[\s\S]*?```", " ", raw)
    raw = raw.replace("`", "")
    raw = raw.replace("\\(", "").replace("\\)", "").replace("\\[", "").replace("\\]", "")
    raw = re.sub(r"\\frac\{([^{}]+)\}\{([^{}]+)\}", r"(\1)/(\2)", raw)
    raw = re.sub(r"\\sqrt\{([^{}]+)\}", r"√(\1)", raw)
    raw = re.sub(r"\\cdot", "×", raw)
    raw = re.sub(r"\\times", "×", raw)
    raw = re.sub(r"\\left|\\right", "", raw)
    raw = re.sub(r"\\[a-zA-Z]+\*?", "", raw)
    raw = raw.replace("$", "").replace("{", "").replace("}", "")
    raw = re.sub(r"(\))\s*-\s*(?=\d|[a-zA-Z])", r"\1 = ", raw, count=1)
    raw = re.sub(r"([a-zA-Z]\([^)]*\))\s*-\s*(?=\d|[a-zA-Z])", r"\1 = ", raw, count=1)

    def _pow_sub(m: re.Match) -> str:
        base, exp = m.group(1), m.group(2)
        supers = str.maketrans("0123456789", "⁰¹²³⁴⁵⁶⁷⁸⁹")
        if exp.isdigit() and len(exp) <= 2:
            return f"{base}{exp.translate(supers)}"
        return f"{base}^{exp}"

    raw = re.sub(r"([\w\d\)])\^(\d+)", _pow_sub, raw)
    raw = re.sub(r"\s+", " ", raw).strip()
    return raw


def normalize_level_payload(level: dict) -> dict | None:
    lid = str(level.get("id") or "").strip().lower()
    if lid not in LEVEL_META:
        return None
    meta = LEVEL_META[lid]
    questions = [
        sanitize_plain_text(q)
        for q in (level.get("questions") or [])
        if sanitize_plain_text(str(q))
    ]
    if not questions:
        return None
    image = None
    if level.get("image"):
        try:
            image = _validate_image(str(level.get("image")), "عکس مبحث")
        except ValueError:
            image = None
    out = {
        "id": lid,
        "label": meta["label"],
        "emoji": meta["emoji"],
        "points": max(0, int(level.get("points") if level.get("points") is not None else meta["default_points"])),
        "xp": max(0, int(level.get("xp") if level.get("xp") is not None else meta["default_xp"])),
        "questions": questions,
    }
    if image:
        out["image"] = image
    return out


def parse_challenge_levels(ch: dict) -> list[dict]:
    raw = ch.get("levels_json")
    if raw:
        try:
            data = json.loads(raw) if isinstance(raw, str) else raw
            levels = data.get("levels") if isinstance(data, dict) else None
            if isinstance(levels, list):
                out = []
                for item in levels:
                    norm = normalize_level_payload(item)
                    if norm:
                        out.append(norm)
                if out:
                    return out
        except (json.JSONDecodeError, TypeError, ValueError):
            pass
    text = (ch.get("question_text") or "").strip()
    if not text:
        return []
    return [{
        "id": "medium",
        "label": "متوسط",
        "emoji": "🟡",
        "points": int(ch.get("default_points") or 10),
        "xp": int(ch.get("default_xp") or 5),
        "questions": [text],
    }]


def format_levels_display(levels: list[dict]) -> str:
    parts = []
    for level in levels:
        header = f"{level['emoji']} {level['label']} (+{level['points']} امتیاز · +{level['xp']} XP)"
        parts.append(header)
        for i, q in enumerate(level["questions"], 1):
            parts.append(f"  {i}. {q}")
        parts.append("")
    return "\n".join(parts).strip()


def calc_level_rewards(ch: dict, answers: dict) -> tuple[int, int]:
    pts = xp = 0
    for level in parse_challenge_levels(ch):
        lid = level["id"]
        level_answers = answers.get(lid) or []
        if any(str(a or "").strip() for a in level_answers):
            pts += int(level.get("points") or 0)
            xp += int(level.get("xp") or 0)
    return pts, xp


def parse_submission_answers(answer_text: str) -> dict:
    raw = (answer_text or "").strip()
    if not raw:
        return {}
    if raw.startswith("{"):
        try:
            data = json.loads(raw)
            if isinstance(data, dict) and isinstance(data.get("levels"), dict):
                return data["levels"]
        except json.JSONDecodeError:
            pass
    return {"medium": [raw]}


def format_answers_display(answer_text: str) -> str:
    answers = parse_submission_answers(answer_text)
    if not answers:
        return "—"
    lines = []
    for lid in LEVEL_IDS:
        if lid not in answers:
            continue
        meta = LEVEL_META.get(lid, {})
        label = meta.get("label", lid)
        emoji = meta.get("emoji", "")
        items = answers[lid] or []
        if not any(str(a or "").strip() for a in items):
            continue
        lines.append(f"{emoji} {label}:")
        for i, ans in enumerate(items, 1):
            text = str(ans or "").strip()
            if text:
                lines.append(f"  {i}. {text[:200]}")
    return "\n".join(lines) if lines else (answer_text or "—")[:400]


def _row_submission(row) -> dict:
    keys = set(row.keys()) if hasattr(row, "keys") else set()
    parsed = parse_answer_payload(row["answer_text"] if "answer_text" in keys else "")
    return {
        "id": row["id"],
        "challenge_id": row["challenge_id"],
        "user_id": row["user_id"],
        "answer_text": row["answer_text"],
        "answer_image": row["answer_image"] if "answer_image" in keys else None,
        "question_images": parsed.get("question_images") or {},
        "status": row["status"],
        "points_awarded": int(row["points_awarded"] or 0),
        "xp_awarded": int(row["xp_awarded"] or 0),
        "reviewed_at": _json_ts(row["reviewed_at"]),
        "created_at": _json_ts(row["created_at"]),
        "fullname": row["fullname"] if "fullname" in keys else None,
        "username": row["username"] if "username" in keys else None,
        "grade": row["grade"] if "grade" in keys else None,
        "xp": int(row["xp"] or 0) if "xp" in keys else None,
        "avatar": row["avatar"] if "avatar" in keys else None,
        "default_xp": int(row["default_xp"] or 0) if "default_xp" in keys else None,
        "default_points": int(row["default_points"] or 0) if "default_points" in keys else None,
        "challenge_title": row["challenge_title"] if "challenge_title" in keys else None,
        "challenge_kind": row["challenge_kind"] if "challenge_kind" in keys else None,
    }


def format_multi_questions(questions: list[str]) -> str:
    parts = []
    for i, q in enumerate(questions, 1):
        text = (q or "").strip()
        if text:
            parts.append(f"🔢 سوال {i}\n{text}")
    return "\n\n".join(parts)


def _parse_ai_questions_json(raw: str, expected: int) -> list[str]:
    import re

    text = (raw or "").strip()
    if not text:
        raise ValueError("پاسخ AI خالی بود.")
    fence = re.search(r"```(?:json)?\s*([\s\S]*?)```", text)
    if fence:
        text = fence.group(1).strip()
    try:
        data = json.loads(text)
    except json.JSONDecodeError:
        lines = []
        for ln in text.splitlines():
            ln = re.sub(r"^[\s\-•*]*[0-9۰-۹]{1,2}[).\-]\s*", "", ln.strip())
            ln = ln.strip('",[]{} ')
            if len(ln) >= 8 and any("\u0600" <= ch <= "\u06ff" for ch in ln) \
                    and ln not in lines:
                lines.append(ln)
        if lines:
            return lines[:expected]
        raise ValueError("فرمت پاسخ AI نامعتبر بود. دوباره تلاش کنید.")
    items = data.get("questions") if isinstance(data, dict) else data
    if not isinstance(items, list):
        raise ValueError("فرمت پاسخ AI نامعتبر بود.")
    out, seen = [], set()
    for q in items:
        text_q = sanitize_plain_text(str(q))
        # سؤال تکراری/انگلیسی/حاوی LaTeX خام به دانش‌آموز نمی‌رسد
        if not text_q or text_q in seen:
            continue
        if not any("\u0600" <= ch <= "\u06ff" for ch in text_q):
            continue
        if "$" in text_q or "\\frac" in text_q or "\\left" in text_q:
            continue
        seen.add(text_q)
        out.append(text_q)
    if not out:
        raise ValueError("AI سوالی تولید نکرد.")
    return out[: max(1, min(10, expected))]


def _fallback_ai_questions(topic: str, count: int, level: str = "medium") -> list[str]:
    subject = sanitize_plain_text(topic or "ریاضی پایه هشتم") or "ریاضی پایه هشتم"
    lid = (level or "medium").strip().lower()
    level_label = LEVEL_META.get(lid, LEVEL_META["medium"])["label"]
    templates = [
        f"یک مسئله {level_label} درباره {subject} حل کن و مراحل راه‌حل را بنویس.",
        f"برای مبحث {subject} یک مثال عددی بساز و پاسخ نهایی را با دلیل توضیح بده.",
        f"در مبحث {subject} یک سوال مفهومی طرح کن که نیاز به محاسبه کوتاه داشته باشد.",
        f"یک سوال چالشی {level_label} از {subject} بساز که دانش‌آموز باید اول داده‌ها را تشخیص دهد.",
        f"برای {subject} یک سوال چهارمرحله‌ای بنویس و از دانش‌آموز بخواه نتیجه را ساده کند.",
    ]
    n = max(1, min(10, int(count or 1)))
    return [templates[i % len(templates)] for i in range(n)]


def generate_questions_with_ai(
    topic: str,
    count: int = 3,
    *,
    kind: str = "daily",
    grade: str = "هشتم",
    level: str = "medium",
) -> list[str]:
    import queue
    import threading

    from backend.chat_ai import _ai_chat, get_chat_config

    n = max(1, min(10, int(count or 1)))
    subject = (topic or "ریاضی پایه هشتم").strip()
    if not get_chat_config()["configured"]:
        return _fallback_ai_questions(subject, n, level)
    kind_label = "روزانه" if kind == "daily" else "هفتگی"
    lid = (level or "medium").strip().lower()
    if lid not in LEVEL_META:
        lid = "medium"
    level_label = LEVEL_META[lid]["label"]
    system = (
        "تو طراح سوال حرفه‌ای ریاضی برای دانش‌آموزان ایرانی هستی و دقیقاً در حدّ سرفصل کتاب درسی همان پایه سوال می‌سازی. "
        "قانون مهم (راند ۲۱): سوال باید در سطح واقعی همان پایه باشد — سوالِ سطحِ کلاس‌های پایین‌تر (ابتدایی یا ماقبل) ممنوع است. "
        "سوال باید به تفکر نیاز داشته باشد: ترکیب دو مفهوم، تحلیل یک موقعیت، یا یک محاسبهٔ چندمرحله‌ای؛ حفظیاتِ یک‌خطی و بدیهیات ممنوع. "
        "سوالات باید کاملاً فارسی و قابل فهم برای نوجوان باشند. "
        "هرگز از LaTeX، کد، $، \\frac، \\left و هیچ دستور فنی استفاده نکن. "
        "فرمول‌ها را ساده بنویس: مثل f(x) = 3x² + 5x − 2 یا n×(n+1)/2 یا √2. "
        "از ^ برای توان استفاده نکن؛ از ² و ³ استفاده کن. "
        "فقط JSON خالص برگردان، بدون markdown."
    )
    user_msg = (
        f"موضوع: {subject}\n"
        f"پایه: {grade}\n"
        f"نوع چالش: {kind_label}\n"
        f"سطح سختی: {level_label}\n"
        f"تعداد سوال: {n}\n\n"
        f"توجه: هر سوال دقیقاً در سطح کتاب درسی پایهٔ {grade} باشد — نه ساده‌تر. "
        "ترکیب مفاهیم و چندمرحله‌ای بودن را رعایت کن.\n\n"
        'خروجی: {"questions":["سوال اول","سوال دوم",...]}'
    )
    result_q: queue.Queue = queue.Queue(maxsize=1)

    def _run_ai() -> None:
        result_q.put(_ai_chat([
            {"role": "system", "content": system},
            {"role": "user", "content": user_msg},
        ], feature="quiz_gen", reasoning_effort="medium", max_tokens=1500))

    threading.Thread(target=_run_ai, daemon=True).start()
    try:
        text, err, _model = result_q.get(timeout=8)
    except queue.Empty:
        return _fallback_ai_questions(subject, n, level)
    if err:
        return _fallback_ai_questions(subject, n, level)
    try:
        return _parse_ai_questions_json(text, n)
    except ValueError:
        return _fallback_ai_questions(subject, n, level)


def create_challenge(
    kind: str,
    question_text: str,
    *,
    title: str | None = None,
    question_image: str | None = None,
    default_xp: int = 5,
    default_points: int = 10,
    levels: list[dict] | None = None,
) -> dict:
    kind = (kind or "").strip().lower()
    if kind not in KINDS:
        raise ValueError("نوع چالش باید daily یا weekly باشد.")

    ok, block_msg = can_create_challenge(kind)
    if not ok:
        raise ValueError(block_msg)

    normalized_levels: list[dict] = []
    if levels:
        for lv in levels:
            norm = normalize_level_payload(lv)
            if norm:
                normalized_levels.append(norm)
    if normalized_levels:
        text = format_levels_display(normalized_levels)
        total_pts = sum(l["points"] for l in normalized_levels)
        total_xp = sum(l["xp"] for l in normalized_levels)
        q_count = sum(len(l["questions"]) for l in normalized_levels)
        label = (title or "").strip() or (
            f"چالش {'روزانه' if kind == 'daily' else 'هفتگی'} ({q_count} سوال · ۳ سطح)"
        )
        levels_json = json.dumps({"levels": normalized_levels}, ensure_ascii=False)
        default_xp = total_xp
        default_points = total_pts
    else:
        text = sanitize_plain_text(question_text)
        if not text:
            raise ValueError("متن سوال الزامی است.")
        label = (title or "").strip() or ("چالش روزانه" if kind == "daily" else "چالش هفتگی")
        if not (title or "").strip() and "🔢 سوال 2" in text:
            label = f"{label} ({text.count('🔢 سوال')} سوال)"
        levels_json = None

    img = _validate_image(question_image, "عکس سوال")
    starts_at, ends_at = _period_bounds(kind)
    conn = get_db()
    conn.execute(
        "UPDATE challenges SET active = 0 WHERE kind = %s AND active = 1",
        (kind,),
    )
    is_sqlite = getattr(conn, '_is_sqlite', False)
    insert_sql = """
        INSERT INTO challenges(
            kind, title, question_text, question_image, levels_json,
            default_xp, default_points, starts_at, ends_at, active, created_at
        ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 1, %s)
        """
    if not is_sqlite:
        insert_sql += " RETURNING id"

    try:
        cursor = conn.execute(
            insert_sql,
            (
                kind,
                label,
                text,
                img,
                levels_json,
                max(0, int(default_xp)),
                max(0, int(default_points)),
                starts_at,
                ends_at,
                _now_iso(),
            ),
        )
        cid = get_insert_id(cursor, conn)
        if cid is None:
            conn.rollback()
            raise RuntimeError("Failed to create challenge")
        row = conn.execute("SELECT * FROM challenges WHERE id = %s", (cid,)).fetchone()
        conn.commit()
    except Exception:
        logger.exception("create_challenge failed kind=%s title=%s", kind, label)
        try:
            conn.rollback()
        except Exception:
            pass
        raise
    finally:
        conn.close()
    challenge = _row_challenge(row)
    _sync_challenges_to_online()
    _push_snapshot_async()
    return challenge


def get_active_challenges() -> dict:
    deactivate_expired_challenges()
    now = _now_iso()
    conn = get_db()
    rows = conn.execute(
        """
        SELECT * FROM challenges
        WHERE active = 1 AND starts_at <= %s AND ends_at > %s
        ORDER BY id DESC
        """,
        (now, now),
    ).fetchall()
    conn.close()
    out = {"daily": None, "weekly": None}
    for row in rows:
        ch = _row_challenge(row)
        if not out.get(ch["kind"]):
            out[ch["kind"]] = ch
    return out


def get_challenge(challenge_id: int) -> dict | None:
    conn = get_db()
    row = conn.execute("SELECT * FROM challenges WHERE id = %s", (challenge_id,)).fetchone()
    conn.close()
    return _row_challenge(row) if row else None


def list_admin_challenges(limit: int = 30) -> list[dict]:
    now = _now_iso()
    conn = get_db()
    rows = conn.execute(
        "SELECT * FROM challenges ORDER BY id DESC LIMIT %s",
        (limit,),
    ).fetchall()
    conn.close()
    out = []
    for row in rows:
        ch = _row_challenge(row)
        ch["is_live"] = bool(
            ch.get("active")
            and ch.get("starts_at", "") <= now < ch.get("ends_at", "")
        )
        q_count = sum(len(l.get("questions") or []) for l in ch.get("levels") or [])
        if not q_count and ch.get("question_text"):
            q_count = max(1, ch["question_text"].count("🔢 سوال") or 1)
        ch["question_count"] = q_count
        out.append(ch)
    return out


def deactivate_challenge(challenge_id: int) -> tuple[bool, str]:
    conn = get_db()
    row = conn.execute("SELECT id, title, kind FROM challenges WHERE id = %s", (challenge_id,)).fetchone()
    if not row:
        conn.close()
        return False, "چالش یافت نشد."
    conn.execute("UPDATE challenges SET active = 0 WHERE id = %s", (challenge_id,))
    conn.commit()
    conn.close()
    _sync_challenges_to_online()
    _push_snapshot_async()
    return True, f"چالش #{challenge_id} ({row['title']}) غیرفعال شد."


def deactivate_challenge_kind(kind: str) -> tuple[bool, str]:
    kind = (kind or "").strip().lower()
    if kind not in KINDS:
        return False, "نوع باید daily یا weekly باشد."
    conn = get_db()
    cur = conn.execute(
        "UPDATE challenges SET active = 0 WHERE kind = %s AND active = 1",
        (kind,),
    )
    conn.commit()
    conn.close()
    n = cur.rowcount
    _sync_challenges_to_online()
    _push_snapshot_async()
    if not n:
        return True, f"چالش {kind} فعالی نبود."
    label = "روزانه" if kind == "daily" else "هفتگی"
    return True, f"چالش {label} متوقف شد ({n} مورد)."


def delete_challenge(challenge_id: int) -> tuple[bool, str]:
    conn = get_db()
    row = conn.execute("SELECT id, title FROM challenges WHERE id = %s", (challenge_id,)).fetchone()
    if not row:
        conn.close()
        return False, "چالش یافت نشد."
    conn.execute("DELETE FROM challenge_submissions WHERE challenge_id = %s", (challenge_id,))
    conn.execute("DELETE FROM challenges WHERE id = %s", (challenge_id,))
    conn.commit()
    conn.close()
    _sync_challenges_to_online()
    _push_snapshot_async()
    return True, f"چالش #{challenge_id} ({row['title']}) حذف شد."


def update_challenge(
    challenge_id: int,
    *,
    levels: list[dict] | None = None,
    title: str | None = None,
    question_image: str | None = None,
    clear_image: bool = False,
) -> dict:
    ch = get_challenge(challenge_id)
    if not ch:
        raise ValueError("چالش یافت نشد.")
    if not ch.get("active"):
        raise ValueError("فقط چالش فعال قابل ویرایش است.")

    normalized_levels: list[dict] = []
    if levels:
        for lv in levels:
            norm = normalize_level_payload(lv)
            if norm:
                normalized_levels.append(norm)
        if not normalized_levels:
            raise ValueError("حداقل یک سوال لازم است.")

    conn = get_db()
    if normalized_levels:
        text = format_levels_display(normalized_levels)
        levels_json = json.dumps({"levels": normalized_levels}, ensure_ascii=False)
        total_pts = sum(l["points"] for l in normalized_levels)
        total_xp = sum(l["xp"] for l in normalized_levels)
        q_count = sum(len(l["questions"]) for l in normalized_levels)
        label = (title or "").strip() or ch["title"]
        if not (title or "").strip():
            label = f"چالش {'روزانه' if ch['kind'] == 'daily' else 'هفتگی'} ({q_count} سوال · ۳ سطح)"
        img = _validate_image(question_image, "عکس سوال") if question_image else ch.get("question_image")
        if clear_image:
            img = None
        conn.execute(
            """
            UPDATE challenges SET
                title = %s, question_text = %s, question_image = %s, levels_json = %s,
                default_xp = %s, default_points = %s
            WHERE id = %s
            """,
            (label, text, img, levels_json, total_xp, total_pts, challenge_id),
        )
    else:
        label = (title or "").strip() or ch["title"]
        img = ch.get("question_image")
        if question_image:
            img = _validate_image(question_image, "عکس سوال")
        if clear_image:
            img = None
        conn.execute(
            "UPDATE challenges SET title = %s, question_image = %s WHERE id = %s",
            (label, img, challenge_id),
        )
    row = conn.execute("SELECT * FROM challenges WHERE id = %s", (challenge_id,)).fetchone()
    conn.commit()
    conn.close()
    updated = _row_challenge(row)
    _sync_challenges_to_online()
    _push_snapshot_async()
    return updated


def format_leaderboard_text(limit: int = 10) -> str:
    data = get_leaderboard(limit)
    entries = data.get("entries") or []
    if not entries:
        return "🏆 لیدربورد خالی است."
    lines = [f"🏆 لیدربورد آنلاین ({data.get('total_players', len(entries))} نفر)", ""]
    for e in entries:
        medal = {1: "🥇", 2: "🥈", 3: "🥉"}.get(e.get("rank"), f"{e.get('rank')}.")
        lines.append(
            f"{medal} {e.get('fullname')} (@{e.get('username')})\n"
            f"   قدرت:{e.get('score')} | XP:{e.get('xp')} | چالش:{e.get('challenge_points')}\n"
            f"   {e.get('rank_title')} · تأییدها:{e.get('approved_count', 0)} · دستگاه‌ها:{e.get('device_count', 1)}"
        )
    return "\n".join(lines)


def submit_answer(
    user_id: int,
    challenge_id: int,
    answer_text: str,
    *,
    answer_image: str | None = None,
    answers: dict | None = None,
    answer_images: dict | None = None,
) -> dict:
    img = _validate_image(answer_image, "عکس پاسخ")
    ch = get_challenge(challenge_id)
    if not ch or not ch.get("active"):
        raise ValueError("چالش فعال یافت نشد.")

    levels = parse_challenge_levels(ch)
    validated_question_images: dict[str, list[list[str]]] = {}
    if levels and answers:
        cleaned: dict[str, list[str]] = {}
        for level in levels:
            lid = level["id"]
            raw = answers.get(lid) or []
            if not isinstance(raw, list):
                raw = [raw]
            cleaned[lid] = [str(a or "").strip() for a in raw]
        if not any(any(a for a in arr) for arr in cleaned.values()):
            raise ValueError("حداقل یک پاسخ الزامی است.")
        for level in levels:
            lid = level["id"]
            ans = cleaned.get(lid) or []
            if not any(a.strip() for a in ans):
                # این سطح اصلاً پاسخ داده نشده — کاربر می‌تواند فقط بعضی
                # از سطح‌ها را جواب بدهد، پس این سطح را اجباری نمی‌کنیم.
                continue
            qs = level["questions"]
            for i, q in enumerate(qs):
                if not (ans[i] if i < len(ans) else "").strip():
                    raise ValueError(f"پاسخ سوال {i + 1} سطح {level['label']} الزامی است.")
        if answer_images and isinstance(answer_images, dict):
            for level in levels:
                lid = level["id"]
                raw_q_imgs = answer_images.get(lid) or []
                if not isinstance(raw_q_imgs, list):
                    continue
                q_imgs_out: list[list[str]] = []
                for q_idx, img_list in enumerate(raw_q_imgs):
                    label = f"عکس سوال {q_idx + 1} سطح {level['label']}"
                    q_imgs_out.append(_validate_image_list(img_list, label, _MAX_ANSWER_IMAGES_PER_QUESTION))
                if any(q_imgs_out):
                    validated_question_images[lid] = q_imgs_out
        payload: dict = {"levels": cleaned}
        if validated_question_images:
            payload["question_images"] = validated_question_images
        text = json.dumps(payload, ensure_ascii=False)
        if not img:
            img = _first_answer_image(validated_question_images)
    else:
        text = sanitize_plain_text(answer_text)
        legacy_imgs = _validate_image_list(
            answer_images if isinstance(answer_images, list) else ([answer_image] if answer_image else []),
            "عکس پاسخ",
            _MAX_ANSWER_IMAGES_PER_QUESTION,
        )
        if legacy_imgs:
            text = json.dumps({
                "levels": {"medium": [text] if text else [""]},
                "question_images": {"medium": [legacy_imgs]},
            }, ensure_ascii=False)
            if not img:
                img = legacy_imgs[0]
        if not text and not img and not legacy_imgs:
            raise ValueError("پاسخ متنی یا عکس الزامی است.")
    if is_admin_user(user_id):
        raise ValueError("ادمین نمی‌تواند در چالش شرکت کند.")
    now = _now_iso()
    if not (ch["starts_at"] <= now < ch["ends_at"]):
        raise ValueError("مهلت این چالش تمام شده است.")

    conn = get_db()
    existing = conn.execute(
        """
        SELECT id, status FROM challenge_submissions
        WHERE challenge_id = %s AND user_id = %s
        """,
        (challenge_id, user_id),
    ).fetchone()
    if existing:
        if existing["status"] == "approved":
            conn.close()
            raise ValueError("پاسخ شما قبلاً تأیید شده است.")
        if existing["status"] == "pending":
            conn.close()
            raise ValueError("پاسخ شما در انتظار بررسی است.")
        cur = conn.execute(
            """
            UPDATE challenge_submissions
            SET answer_text = %s, answer_image = %s, status = 'pending', points_awarded = 0,
                xp_awarded = 0, reviewed_at = NULL, created_at = %s
            WHERE id = %s AND status = 'rejected'
            """,
            (text, img, _now_iso(), existing["id"]),
        )
        if not getattr(cur, "rowcount", 1):
            conn.rollback()
            conn.close()
            raise ValueError("این پاسخ همین حالا بررسی شد؛ وضعیت را دوباره ببین.")
        sid = existing["id"]
    else:
        is_sqlite = getattr(conn, '_is_sqlite', False)
        insert_sql = """
            INSERT INTO challenge_submissions(
                challenge_id, user_id, answer_text, answer_image, status, created_at
            ) VALUES (%s, %s, %s, %s, 'pending', %s)
            """
        if not getattr(conn, "_is_sqlite", False):
            insert_sql += " RETURNING id"

        cursor = conn.execute(insert_sql, (challenge_id, user_id, text, img, _now_iso()))
        sid = get_insert_id(cursor, conn)
        if sid is None:
            conn.rollback()
            conn.close()
            raise RuntimeError("Failed to create challenge submission")
    try:
        row = conn.execute(
            """
            SELECT s.*, u.fullname, u.username, u.grade, u.xp,
                   c.title AS challenge_title, c.kind AS challenge_kind
            FROM challenge_submissions s
            JOIN users u ON u.id = s.user_id
            JOIN challenges c ON c.id = s.challenge_id
            WHERE s.id = %s
            """,
            (sid,),
        ).fetchone()
        conn.commit()
    except Exception:
        logger.exception(
            "submit_answer failed challenge_id=%s user_id=%s", challenge_id, user_id
        )
        try:
            conn.rollback()
        except Exception:
            pass
        raise
    finally:
        conn.close()
    sub = _row_submission(row)
    _sync_challenges_to_online()
    _push_snapshot_async()
    return sub


def list_pending_submissions(limit: int = 50) -> list[dict]:
    conn = get_db()
    rows = conn.execute(
        """
        SELECT s.*, u.fullname, u.username, u.grade, u.xp, u.avatar,
               c.title AS challenge_title, c.kind AS challenge_kind,
               c.default_xp, c.default_points
        FROM challenge_submissions s
        JOIN users u ON u.id = s.user_id
        JOIN challenges c ON c.id = s.challenge_id
        WHERE s.status = 'pending'
        ORDER BY s.created_at ASC
        LIMIT %s
        """,
        (limit,),
    ).fetchall()
    conn.close()
    return [_row_submission(r) for r in rows]


def get_admin_overview() -> dict:
    pending = list_pending_submissions(100)
    active = get_active_challenges()
    return {
        "pending_count": len(pending),
        "pending": pending,
        "active": active,
        "challenges": list_admin_challenges(25),
        "create_status": get_challenge_create_status(),
    }


def approve_submission(
    submission_id: int,
    *,
    points: int | None = None,
    xp: int | None = None,
) -> tuple[bool, str, dict | None]:
    conn = get_db()
    row = conn.execute(
        """
        SELECT s.*, c.default_xp, c.default_points, c.levels_json, c.title AS challenge_title,
               u.fullname, u.username
        FROM challenge_submissions s
        JOIN challenges c ON c.id = s.challenge_id
        JOIN users u ON u.id = s.user_id
        WHERE s.id = %s
        """,
        (submission_id,),
    ).fetchone()
    if not row:
        conn.close()
        return False, "پاسخ یافت نشد.", None
    if row["status"] != "pending":
        conn.close()
        return False, "این پاسخ قبلاً بررسی شده است.", None

    ch = {
        "default_xp": row["default_xp"],
        "default_points": row["default_points"],
        "levels_json": row["levels_json"] if "levels_json" in row.keys() else None,
        "question_text": "",
    }
    calc_pts, calc_xp = calc_level_rewards(ch, parse_submission_answers(row["answer_text"]))
    pts = max(0, int(points if points is not None else (calc_pts or row["default_points"] or 0)))
    xp_amt = max(0, int(xp if xp is not None else (calc_xp or row["default_xp"] or 0)))
    reviewed = _now_iso()

    # پرداخت امتیاز فقط یک بار: ردیف با شرط status='pending' قفل می‌شود
    cur = conn.execute(
        """
        UPDATE challenge_submissions
        SET status = 'approved', points_awarded = %s, xp_awarded = %s, reviewed_at = %s
        WHERE id = %s AND status = 'pending'
        """,
        (pts, xp_amt, reviewed, submission_id),
    )
    if not getattr(cur, "rowcount", 1):
        conn.rollback()
        conn.close()
        return False, "این پاسخ قبلاً بررسی شده است.", None
    conn.execute(
        "UPDATE users SET challenge_points = COALESCE(challenge_points, 0) + %s WHERE id = %s",
        (pts, row["user_id"]),
    )
    conn.commit()
    conn.close()

    new_xp = award_xp(int(row["user_id"]), xp_amt) if xp_amt else None

    sub = get_submission(submission_id)
    _sync_challenges_to_online()
    _push_snapshot_async()
    return True, f"تأیید شد — +{pts} امتیاز، +{xp_amt} XP", sub


def reject_submission(submission_id: int) -> tuple[bool, str]:
    conn = get_db()
    row = conn.execute(
        "SELECT status FROM challenge_submissions WHERE id = %s",
        (submission_id,),
    ).fetchone()
    if not row:
        conn.close()
        return False, "پاسخ یافت نشد."
    if row["status"] != "pending":
        conn.close()
        return False, "این پاسخ قبلاً بررسی شده است."
    cur = conn.execute(
        """
        UPDATE challenge_submissions
        SET status = 'rejected', reviewed_at = %s
        WHERE id = %s AND status = 'pending'
        """,
        (_now_iso(), submission_id),
    )
    if not getattr(cur, "rowcount", 1):
        conn.rollback()
        conn.close()
        return False, "این پاسخ قبلاً بررسی شده است."
    conn.commit()
    conn.close()
    _sync_challenges_to_online()
    return True, "پاسخ رد شد."


def get_submission(submission_id: int) -> dict | None:
    conn = get_db()
    row = conn.execute(
        """
        SELECT s.*, u.fullname, u.username, c.title AS challenge_title, c.kind AS challenge_kind
        FROM challenge_submissions s
        JOIN users u ON u.id = s.user_id
        JOIN challenges c ON c.id = s.challenge_id
        WHERE s.id = %s
        """,
        (submission_id,),
    ).fetchone()
    conn.close()
    return _row_submission(row) if row else None


def get_user_submissions(user_id: int, limit: int = 20) -> list[dict]:
    conn = get_db()
    rows = conn.execute(
        """
        SELECT s.*, c.title AS challenge_title, c.kind AS challenge_kind
        FROM challenge_submissions s
        JOIN challenges c ON c.id = s.challenge_id
        WHERE s.user_id = %s
        ORDER BY s.created_at DESC
        LIMIT %s
        """,
        (user_id, limit),
    ).fetchall()
    conn.close()
    return [_row_submission(r) for r in rows]


def get_leaderboard(limit: int = 20, user_id: int | None = None) -> dict:
    """Compute a stable, activity-aware rank from the local DB."""
    ensure_challenges_schema()
    merged: dict[str, dict] = {}

    def ingest(uid, fullname, username, grade, xp, cpoints, source, stats: dict | None = None, updated_at: str | None = None):
        key = str(username or "").lower()
        if not key or key == get_admin_username().lower():
            return
        prev = merged.get(key)
        if not prev:
            prev = {
                "user_id": uid,
                "fullname": fullname or username,
                "username": username,
                "grade": grade or "—",
                "xp": 0,
                "challenge_points": 0,
                "approved_count": 0,
                "recent_approved_count": 0,
                "recent_points": 0,
                "active_days": 0,
                "device_count": 1,
                "last_activity_at": updated_at,
                "source": source,
                "sources": [source],
            }
            merged[key] = prev
        else:
            if source not in prev["sources"]:
                prev["sources"].append(source)
            prev["source"] = "+".join(prev["sources"])
            if uid and not prev.get("user_id"):
                prev["user_id"] = uid
            if fullname:
                prev["fullname"] = fullname
            if grade:
                prev["grade"] = grade

        prev["xp"] = max(_safe_int(prev.get("xp")), _safe_int(xp))
        prev["challenge_points"] = max(_safe_int(prev.get("challenge_points")), _safe_int(cpoints))
        _merge_rank_stats(prev, stats)
        if updated_at:
            _merge_rank_stats(prev, {"last_activity_at": updated_at})
        prev["base_score"] = _safe_int(prev.get("xp")) + _safe_int(prev.get("challenge_points"))
        prev["score"] = _compute_rank_score(prev)
        prev["rank_score"] = prev["score"]
        prev["rank_title"] = _rank_title(prev["score"])

    conn = get_db()
    local_stats = _local_leaderboard_stats(conn)
    for row in conn.execute(
        """
        SELECT id, fullname, username, grade, xp, COALESCE(challenge_points, 0) AS challenge_points
        FROM users
        WHERE LOWER(username) != LOWER(%s)
        ORDER BY (COALESCE(xp,0) + COALESCE(challenge_points,0)) DESC
        LIMIT %s
        """,
        (get_admin_username(), max(limit, 100)),
    ).fetchall():
        uname = str(row["username"]).lower()
        ingest(
            row["id"], row["fullname"], row["username"], row["grade"],
            row["xp"], row["challenge_points"], "local", local_stats.get(uname),
        )
    conn.close()

    ranked = sorted(
        merged.values(),
        key=lambda x: (-_safe_int(x.get("score")), -_safe_int(x.get("challenge_points")), -_safe_int(x.get("xp")), str(x.get("fullname") or "")),
    )
    for i, item in enumerate(ranked, start=1):
        item["rank"] = i

    my_rank = None
    if user_id:
        conn = get_db()
        me = conn.execute(
            "SELECT username FROM users WHERE id = %s",
            (user_id,),
        ).fetchone()
        conn.close()
        if me:
            key = str(me["username"]).lower()
            for item in ranked:
                if str(item.get("username", "")).lower() == key:
                    my_rank = item
                    break

    # 1.8: username (@handle) is account data — expose display name only.
    def _public_entry(e: dict) -> dict:
        pub = dict(e)
        pub.pop("username", None)
        return pub

    return {
        "entries": [_public_entry(e) for e in ranked[:limit]],
        "my_rank": _public_entry(my_rank) if my_rank else None,
        "total_players": len(ranked),
        "updated_at": _now_iso(),
        "ranking_model": "xp + weighted challenges + approvals + recent activity + devices",
    }


def export_challenges_snapshot() -> dict:
    conn = get_db()
    challenges = [_row_challenge(r) for r in conn.execute("SELECT * FROM challenges ORDER BY id").fetchall()]
    subs = []
    for r in conn.execute(
        """
        SELECT s.id, s.challenge_id, s.user_id, u.username, s.answer_text, s.answer_image,
               s.status, s.points_awarded, s.xp_awarded, s.reviewed_at, s.created_at
        FROM challenge_submissions s
        JOIN users u ON u.id = s.user_id
        ORDER BY s.id
        """
    ).fetchall():
        subs.append({
            "id": r["id"],
            "challenge_id": r["challenge_id"],
            "user_id": r["user_id"],
            "username": r["username"],
            "answer_text": r["answer_text"],
            "answer_image": r["answer_image"] if "answer_image" in r.keys() else None,
            "status": r["status"],
            "points_awarded": r["points_awarded"],
            "xp_awarded": r["xp_awarded"],
            "reviewed_at": _json_ts(r["reviewed_at"]),
            "created_at": _json_ts(r["created_at"]),
        })
    conn.close()
    return {"challenges": challenges, "submissions": subs}


def import_challenges_snapshot(data: dict) -> dict:
    stats = {"challenges": 0, "submissions": 0}
    if not isinstance(data, dict):
        return stats
    pending_to_notify: list[int] = []
    conn = get_db()
    for ch in data.get("challenges") or []:
        cid = int(ch.get("id") or 0)
        if not cid:
            continue
        exists = conn.execute("SELECT id FROM challenges WHERE id = %s", (cid,)).fetchone()
        if exists:
            conn.execute(
                """
                UPDATE challenges SET
                    kind = %s, title = %s, question_text = %s, question_image = %s, levels_json = %s,
                    default_xp = %s, default_points = %s, starts_at = %s, ends_at = %s,
                    active = %s, created_at = %s
                WHERE id = %s
                """,
                (
                    ch.get("kind"), ch.get("title"), ch.get("question_text"), ch.get("question_image"),
                    ch.get("levels_json"),
                    ch.get("default_xp"), ch.get("default_points"), ch.get("starts_at"), ch.get("ends_at"),
                    1 if ch.get("active") else 0, ch.get("created_at"), cid,
                ),
            )
        else:
            conn.execute(
                """
                INSERT INTO challenges(
                    id, kind, title, question_text, question_image, levels_json,
                    default_xp, default_points, starts_at, ends_at, active, created_at
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    cid, ch.get("kind"), ch.get("title"), ch.get("question_text"), ch.get("question_image"),
                    ch.get("levels_json"),
                    ch.get("default_xp"), ch.get("default_points"), ch.get("starts_at"), ch.get("ends_at"),
                    1 if ch.get("active") else 0, ch.get("created_at"),
                ),
            )
        stats["challenges"] += 1

    for sub in data.get("submissions") or []:
        sid = int(sub.get("id") or 0)
        uname = str(sub.get("username") or "").lower()
        if not sid or not uname or uname == get_admin_username().lower():
            continue
        user = conn.execute(
            "SELECT id FROM users WHERE LOWER(username) = LOWER(%s)",
            (uname,),
        ).fetchone()
        if not user:
            continue
        uid = user["id"]
        exists = conn.execute("SELECT id FROM challenge_submissions WHERE id = %s", (sid,)).fetchone()
        if exists:
            conn.execute(
                """
                UPDATE challenge_submissions SET
                    challenge_id = %s, user_id = %s, answer_text = %s, answer_image = %s, status = %s,
                    points_awarded = %s, xp_awarded = %s, reviewed_at = %s, created_at = %s
                WHERE id = %s
                """,
                (
                    sub.get("challenge_id"), uid, sub.get("answer_text"), sub.get("answer_image"),
                    sub.get("status"),
                    sub.get("points_awarded"), sub.get("xp_awarded"),
                    sub.get("reviewed_at"), sub.get("created_at"), sid,
                ),
            )
        else:
            conn.execute(
                """
                INSERT INTO challenge_submissions(
                    id, challenge_id, user_id, answer_text, answer_image, status,
                    points_awarded, xp_awarded, reviewed_at, created_at
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    sid, sub.get("challenge_id"), uid, sub.get("answer_text"), sub.get("answer_image"),
                    sub.get("status"),
                    sub.get("points_awarded"), sub.get("xp_awarded"),
                    sub.get("reviewed_at"), sub.get("created_at"),
                ),
            )
        if str(sub.get("status") or "") == "pending":
            pending_to_notify.append(sid)
        stats["submissions"] += 1
    conn.commit()
    conn.close()
    return stats


def _challenge_snapshot_signature(snapshot: dict) -> str:
    normalized = json.dumps(snapshot, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def _sync_challenges_to_online() -> None:
    """Record a fresh challenge snapshot fingerprint for remote pull consumers.

    The desktop runtime already performs periodic pulls from ``/api/challenges/active``.
    The missing piece was that the admin mutation path never recorded a new snapshot
    marker, so the state update pipeline could not confidently invalidate stale local
    challenge caches after server-side changes.
    """
    try:
        from backend.offline_sync import _set_sync_meta

        snapshot = export_challenges_snapshot()
        sig = _challenge_snapshot_signature(snapshot)
        updated_at = _now_iso()
        _set_sync_meta("challenge_snapshot_sig", sig)
        _set_sync_meta("challenge_snapshot_updated_at", updated_at)
        logger.info("challenge snapshot updated sig=%s updated_at=%s", sig, updated_at)
    except Exception:
        logger.exception("failed to update challenge snapshot sync marker")


def _push_snapshot_async() -> None:
    _sync_challenges_to_online()


