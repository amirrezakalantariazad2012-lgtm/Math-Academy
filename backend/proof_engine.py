"""راند ۳۸ — موتور اثبات تعاملی (Interactive Proof Engine)
============================================================
اثبات‌های استاندارد per-grade از بانک دانش:
  GET  /api/solver/proofs/<grade>          → فهرست اثبات‌های آن پایه
  POST /api/solver/proof/start             → شروع: انتخاب‌های گام اول
  POST /api/solver/proof/step              → اعتبارسنجی گام بعدی + hint + دلیل

جریان تعاملی (بدون لو دادن جواب):
  مرحلهٔ فعلی نمایش داده می‌شود → دانش‌آموز از بین گزینه‌ها (درست + انحرافی‌ها)
  مرحلهٔ بعد را انتخاب می‌کند → غلط: hint می‌گیرد و دوباره تلاش می‌کند
  درست: دلیل درستی گام توضیح داده می‌شود → تا پایان؛ آخرش اثبات کامل.

قانون ضد نشت: دادهٔ اثبات همیشه از فایل پایهٔ درخواستی خوانده می‌شود و
پایهٔ نامعتبر خطا می‌دهد — هیچ مسیر cross-grade وجود ندارد.
"""
from __future__ import annotations

import json
import os
import random
from functools import lru_cache

from backend.grade_policy import normalize_grade

_BASE_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "solver_knowledge"
)


@lru_cache(maxsize=8)
def _load_proofs(grade: str) -> tuple:
    g = normalize_grade(grade)
    if g is None:
        return ()
    path = os.path.join(_BASE_DIR, f"proofs_g{g}.json")
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        proofs = data.get("proofs") if isinstance(data, dict) else data
        return tuple(proofs or [])
    except (OSError, json.JSONDecodeError):
        return ()


def list_proofs(grade) -> list[dict]:
    """فهرست اثبات‌های یک پایه — فقط همان پایه."""
    g = normalize_grade(grade)
    if g is None:
        return []
    out = []
    for p in _load_proofs(g):
        if normalize_grade(p.get("grade")) != g:
            continue  # گیت دفاعی
        out.append({
            "id": p.get("id"),
            "grade": g,
            "title": p.get("title"),
            "topic": p.get("topic"),
            "difficulty": p.get("difficulty"),
            "given": p.get("given"),
            "goal": p.get("goal"),
            "stepsCount": len(p.get("steps") or []),
        })
    return out


def get_proof(grade, proof_id: str) -> dict | None:
    g = normalize_grade(grade)
    if g is None:
        return None
    for p in _load_proofs(g):
        if p.get("id") == proof_id and normalize_grade(p.get("grade")) == g:
            return p
    return None


def _norm(s: str) -> str:
    import re as _re
    s = str(s or "")
    s = s.translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "0123456789" * 2))
    s = _re.sub(r"[\u200c\u200f\u200e\s]+", " ", s).strip().lower()
    return s


def _choices_for(proof: dict, step_index: int) -> list[dict]:
    """گزینه‌های گام بعدی: گام درست + انحرافی‌ها — بُر خورده."""
    steps = proof.get("steps") or []
    if step_index >= len(steps):
        return []
    correct = steps[step_index]
    items = [{
        "text": correct.get("statement"),
        "correct": True,
    }]
    for d in (correct.get("distractors") or [])[:3]:
        items.append({"text": d, "correct": False})
    random.shuffle(items)
    return items


def start_proof(grade, proof_id: str) -> dict:
    """شروع جلسهٔ اثبات — گام صفر آشکار، انتخاب‌های گام بعدی."""
    g = normalize_grade(grade)
    if g is None:
        raise ValueError("پایهٔ نامعتبر برای اثبات")
    proof = get_proof(g, proof_id)
    if not proof:
        return {"ok": False, "error": "اثبات یافت نشد در این پایه."}
    steps = proof.get("steps") or []
    return {
        "ok": True,
        "grade": g,
        "proofId": proof.get("id"),
        "title": proof.get("title"),
        "given": proof.get("given"),
        "goal": proof.get("goal"),
        "totalSteps": len(steps),
        "currentStep": 0,
        "currentStatement": steps[0].get("statement") if steps else "",
        "currentReason": "",
        "choices": _choices_for(proof, 1),
        "progress": 0,
        "finished": False,
    }


def check_step(grade, proof_id: str, step_index: int, statement: str) -> dict:
    """اعتبارسنجی انتخاب دانش‌آموز.
    قرارداد: steps[0] در شروع نمایش داده می‌شود؛ دانش‌آموز گام‌های ۱ تا L-1 را
    انتخاب می‌کند — step_index یعنی ایندکس گامِ در حالِ انتخاب در آرایهٔ steps.
    غلط → hint؛ درست → دلیل + انتخاب‌های گام بعد؛ پایان → اثبات کامل."""
    g = normalize_grade(grade)
    if g is None:
        raise ValueError("پایهٔ نامعتبر برای اثبات")
    proof = get_proof(g, proof_id)
    if not proof:
        return {"ok": False, "error": "اثبات یافت نشد."}
    steps = proof.get("steps") or []
    total = len(steps)
    # گام ۰ نمایش داده شده؛ دانش‌آموز از گام ۱ تا L-1 را انتخاب می‌کند
    if step_index < 1 or step_index >= total:
        return {"ok": False, "error": "شمارهٔ گام نامعتبر است."}

    target = steps[step_index]
    chosen_norm = _norm(statement)
    correct_norm = _norm(target.get("statement"))

    if chosen_norm != correct_norm:
        hints = list(target.get("hints") or [])
        generic = "این گام در جای درست نیست — به دلیلِ گام قبلی و هدف اثبات فکر کن."
        return {
            "ok": True,
            "correct": False,
            "hint": hints[0] if hints else generic,
            "moreHints": hints[1:] or [],
            "tryAgain": True,
            "currentStep": step_index - 1,
            "progress": int((step_index / max(total, 1)) * 100),
        }

    # گام درست — دلیلش را توضیح بده و انتخاب‌های گام بعد را بده
    next_idx = step_index + 1
    finished = next_idx >= total
    return {
        "ok": True,
        "correct": True,
        "reason": target.get("reason") or "",
        "currentStep": step_index,
        "currentStatement": target.get("statement"),
        "choices": [] if finished else _choices_for(proof, next_idx),
        "progress": int(((step_index + 1) / max(total, 1)) * 100),
        "finished": finished,
        "fullProof": {
            "steps": [
                {"i": i + 1, "statement": s.get("statement"), "reason": s.get("reason")}
                for i, s in enumerate(steps)
            ],
        } if finished else None,
    }
