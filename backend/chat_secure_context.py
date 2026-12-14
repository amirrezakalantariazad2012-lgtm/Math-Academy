"""Secure app-wide context for chat AI — quiz bank, challenges, leaderboard; strict redaction.

راند ۱۱: بخش «جزوات» به‌طور کامل از برنامه حذف شد؛ همهٔ منطق PDF/جزوه
(استخراج متن، رندر صفحه، یادداشت/هایلایت جزوه) نیز حذف شد.
"""
from __future__ import annotations

import logging
import os
import re

from backend.database import get_db

logger = logging.getLogger("chat.secure_context")

# ── Size limits (keep system prompt manageable) ──
MAX_NOTE_TEXT_CHARS = 200
MAX_USER_NOTES = 50
MAX_SAMPLE_QUESTIONS = 3
MAX_TOPICS_IN_CTX = 25

# Never expose these keys/fields to the model.
_FORBIDDEN_FIELD_NAMES = frozenset({
    "password", "api_key", "api_base", "token", "secret", "authorization",
    "answer_text", "answer_image", "answer_images", "correct",
    "last_ip", "last_device_json", "device_id", "meta_json",
    "pending_image_context", "chat_block_reason",
})

_REDACT_PATTERNS = [
    (re.compile(r"sk-[A-Za-z0-9_-]{10,}", re.I), "[REDACTED_API_KEY]"),
    (re.compile(r"data:image/[a-z+]+;base64,[A-Za-z0-9+/=\s]{80,}", re.I), "[REDACTED_IMAGE]"),
    (re.compile(r"\b[a-f0-9]{64}\b"), "[REDACTED_HASH]"),
]


def _sanitize_text(text: str, *, max_len: int = 2000) -> str:
    if not text:
        return ""
    out = str(text)
    for pat, repl in _REDACT_PATTERNS:
        out = pat.sub(repl, out)
    out = " ".join(out.split())
    if len(out) > max_len:
        return out[: max_len - 1] + "…"
    return out


def _build_quiz_bank_safe() -> list[str]:
    lines = ["═══ بانک سوالات آزمون (بدون جواب — فقط برای راهنمایی) ═══"]
    conn = get_db()
    topics = conn.execute("SELECT id, title FROM topics ORDER BY id").fetchall()
    if not topics:
        conn.close()
        return lines + ["بانک سوال خالی است."]
    for topic in topics[:MAX_TOPICS_IN_CTX]:
        tid = topic["id"]
        title = topic["title"]
        cnt = conn.execute(
            "SELECT COUNT(*) AS c FROM questions WHERE topic_id = %s",
            (tid,),
        ).fetchone()["c"]
        lines.append(f"• مبحث {tid}: {title} — {cnt} سوال")
        rows = conn.execute(
            """
            SELECT text, difficulty, explanation FROM questions
            WHERE topic_id = %s ORDER BY id LIMIT %s
            """,
            (tid, MAX_SAMPLE_QUESTIONS),
        ).fetchall()
        for row in rows:
            qtext = _sanitize_text(row["text"] or "", max_len=180)
            diff = row["difficulty"] or "—"
            expl = _sanitize_text(row["explanation"] or "", max_len=120)
            lines.append(f"  - [{diff}] {qtext}")
            if expl:
                lines.append(f"    توضیح (بدون افشای گزینه): {expl}")
    conn.close()
    return lines


def _build_active_challenges_safe(user_id: int) -> list[str]:
    lines = ["═══ چالش‌های فعال (متن سوال — بدون جواب رسمی) ═══"]
    try:
        from backend.challenges import get_active_challenges

        active = get_active_challenges()
        if not active.get("daily") and not active.get("weekly"):
            return lines + ["چالش فعالی نیست."]
        for kind, ch in active.items():
            if not ch:
                continue
            label = "روزانه" if kind == "daily" else "هفتگی"
            title = _sanitize_text(ch.get("title") or "", max_len=80)
            lines.append(f"• چالش {label}: {title}")
            qtext = _sanitize_text(ch.get("question_text") or "", max_len=400)
            if qtext:
                lines.append(f"  سوال: {qtext}")
            for lvl in (ch.get("levels") or [])[:4]:
                lid = lvl.get("id") or lvl.get("level") or "?"
                for i, q in enumerate((lvl.get("questions") or [])[:3], 1):
                    qt = _sanitize_text(str(q), max_len=200)
                    if qt:
                        lines.append(f"  سطح {lid} سوال {i}: {qt}")
    except Exception:
        logger.debug("challenge context skipped", exc_info=True)
    return lines


def _build_public_leaderboard_safe(user_id: int) -> list[str]:
    lines = ["═══ لیدربورد عمومی (۱۰ نفر اول — بدون اطلاعات حساس) ═══"]
    try:
        from backend.challenges import get_leaderboard

        lb = get_leaderboard(limit=10, user_id=user_id)
        for e in lb.get("entries") or []:
            rank = e.get("rank")
            name = _sanitize_text(e.get("fullname") or e.get("username") or "—", max_len=40)
            score = e.get("score", 0)
            grade = e.get("grade") or "—"
            lines.append(f"  {rank}. {name} — {score} امتیاز — پایه {grade}")
    except Exception:
        pass
    return lines


def _build_app_files_inventory() -> list[str]:
    lines = ["═══ فایل‌ها و منابع برنامه (فقط نام و نوع) ═══"]
    data_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
    for name in ("question1.json", "question2.json", "chat_config.json"):
        path = os.path.join(data_dir, name)
        if os.path.isfile(path):
            lines.append(f"• data/{name}: موجود")
    lines.append("• Local app data snapshot: questions, chat config, and persisted state files")
    return lines


def _build_app_features_guide() -> list[str]:
    return [
        "═══ راهنمای بخش‌های برنامه (برای هدایت دانش‌آموز) ═══",
        "• آزمون (quiz): آزمون موضوعی، سنجش، مرور",
        "• اثبات‌ها (proofs): ۱۵ اثبات تعاملی کتاب پایهٔ دانش‌آموز (با درسنامهٔ مختصر)",
        "• حل هوشمند (solver): ابزارهای محاسباتی + ۱۵ حل گام‌به‌گام کتاب پایهٔ دانش‌آموز",
        "• مسیر یادگیری (learn): درسنامهٔ کامل کتب درسی ۱۴۰۴ + مطالب اضافی دوئولینگویی",
        "• سوابق (history): تاریخچه آزمون‌ها و فعالیت‌ها",
        "• پیش‌بینی نمره (prediction): تخمین نمره از مطالعه و آزمون",
        "• چالش و لیدربورد (challenges): چالش روزانه/هفتگی، امتیاز، رتبه",
        "• چت بات (game): گفتگو با دستیار AI",
        "• راهنما (help): آموزش استفاده از برنامه",
        "تو نمی‌توانی مستقیم صفحه را عوض کنی؛ فقط مسیر منو را بگو.",
    ]


def build_secure_app_context(
    user_id: int,
    state: dict | None = None,
    *,
    user_message: str | None = None,
) -> str:
    """Full safe app snapshot for AI — never includes secrets or other users' private data."""
    sections: list[str] = []
    sections.extend(_build_quiz_bank_safe())
    sections.append("")
    sections.extend(_build_active_challenges_safe(user_id))
    sections.append("")
    sections.extend(_build_public_leaderboard_safe(user_id))
    sections.append("")
    sections.extend(_build_app_files_inventory())
    sections.append("")
    sections.extend(_build_app_features_guide())
    return "\n".join(sections)
