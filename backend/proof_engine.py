"""راند ۳۸ / ۶۱ — موتور اثبات تعاملی (Interactive Proof Engine)
=================================================================
اثبات‌های استاندارد و سمپاد per-grade از بانک دانش:
  GET  /api/solver/proofs/<grade>            → فهرست اثبات‌های آن پایه
  GET  /api/solver/proof/<grade>/<proof_id>  → متادیتا، نمودار SVG و آزمونک مفهومی (بدون لو دادن گام‌ها)
  POST /api/solver/proof/start               → شروع: گام صفر + انتخاب‌های گام اول
  POST /api/solver/proof/step                → اعتبارسنجی گام بعدی + hint + دلیل + هایلایت نمودار
  POST /api/solver/proof/complete            → ثبت تکمیل و اعطای XP
"""
from __future__ import annotations

import json
import os
import random
import re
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


def list_proofs(grade, is_sampad: bool = False) -> list[dict]:
    """فهرست اثبات‌های یک پایه — با اعمال گیت سمپاد."""
    g = normalize_grade(grade)
    if g is None:
        return []
    out = []
    for p in _load_proofs(g):
        if normalize_grade(p.get("grade")) != g:
            continue
        is_sp = bool(p.get("sampad"))
        if is_sp and not is_sampad:
            continue
        out.append({
            "id": p.get("id"),
            "grade": g,
            "chapter": p.get("chapter"),
            "chapterTitle": p.get("chapterTitle") or "",
            "sampad": is_sp,
            "title": p.get("title"),
            "topic": p.get("topic"),
            "difficulty": p.get("difficulty"),
            "given": p.get("given"),
            "goal": p.get("goal"),
            "theoremStatement": p.get("theoremStatement") or "",
            "diagram": p.get("diagram") or {},
            "stepsCount": len(p.get("steps") or []),
            "verificationQuizCount": len(p.get("verificationQuiz") or []),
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


def find_proof_any_grade(proof_id: str) -> tuple[str, dict] | tuple[None, None]:
    for g in ("7", "8", "9"):
        p = get_proof(g, proof_id)
        if p:
            return g, p
    return None, None


def get_proof_public(grade, proof_id: str, is_sampad: bool = False) -> dict:
    """متادیتای کامل + نمودار + آزمونک مفهومی — بدون لو دادن پاسخ گام‌های تکمیل‌نشده."""
    g = normalize_grade(grade)
    if g is None:
        raise ValueError("پایهٔ نامعتبر برای اثبات")
    proof = get_proof(g, proof_id)
    if not proof:
        return {"ok": False, "error": "اثبات یافت نشد در این پایه."}
    if proof.get("sampad") and not is_sampad:
        return {
            "ok": False,
            "sampadLocked": True,
            "error": "این اثبات ویژهٔ دانش‌آموزان سمپاد است.",
        }
    steps = proof.get("steps") or []
    step0 = None
    if steps:
        s0 = steps[0]
        step0 = {
            "index": 0,
            "statement": s0.get("statement") or "",
            "reason": s0.get("reason") or "",
            "reasonTag": s0.get("reasonTag") or "فرض",
            "highlightIds": list(s0.get("highlightIds") or []),
        }
    step_outline = [
        {
            "index": i,
            "reasonTag": s.get("reasonTag") or "",
            "highlightIds": list(s.get("highlightIds") or []),
        }
        for i, s in enumerate(steps)
    ]
    return {
        "ok": True,
        "grade": g,
        "proof": {
            "id": proof.get("id"),
            "grade": g,
            "chapter": proof.get("chapter"),
            "chapterTitle": proof.get("chapterTitle") or "",
            "sampad": bool(proof.get("sampad")),
            "title": proof.get("title"),
            "topic": proof.get("topic"),
            "difficulty": proof.get("difficulty"),
            "given": proof.get("given"),
            "goal": proof.get("goal"),
            "theoremStatement": proof.get("theoremStatement") or "",
            "diagram": proof.get("diagram") or {},
            "visualFrames": proof.get("visualFrames") or [],
            "stepsCount": len(steps),
            "step0": step0,
            "stepOutline": step_outline,
            "verificationQuiz": proof.get("verificationQuiz") or [],
        },
    }


def _norm(s: str) -> str:
    s = str(s or "")
    s = s.translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "0123456789" * 2))
    s = re.sub(r"[\u200c\u200f\u200e\s]+", " ", s).strip().lower()
    return s


def _choices_for(proof: dict, step_index: int) -> list[dict]:
    """گزینه‌های گام بعدی: گام درست + انحرافی‌ها — بُر خورده و بدون لو دادن کلید."""
    steps = proof.get("steps") or []
    if step_index >= len(steps):
        return []
    correct = steps[step_index]
    items = [{"text": correct.get("statement")}]
    for d in (correct.get("distractors") or [])[:3]:
        items.append({"text": d})
    random.shuffle(items)
    return items


def start_proof(grade, proof_id: str, is_sampad: bool = False) -> dict:
    """شروع جلسهٔ اثبات — گام صفر آشکار، انتخاب‌های گام بعدی."""
    g = normalize_grade(grade)
    if g is None:
        raise ValueError("پایهٔ نامعتبر برای اثبات")
    proof = get_proof(g, proof_id)
    if not proof:
        return {"ok": False, "error": "اثبات یافت نشد در این پایه."}
    if proof.get("sampad") and not is_sampad:
        return {
            "ok": False,
            "sampadLocked": True,
            "error": "این اثبات ویژهٔ دانش‌آموزان سمپاد است.",
        }
    steps = proof.get("steps") or []
    s0 = steps[0] if steps else {}
    return {
        "ok": True,
        "grade": g,
        "proofId": proof.get("id"),
        "chapter": proof.get("chapter"),
        "chapterTitle": proof.get("chapterTitle") or "",
        "sampad": bool(proof.get("sampad")),
        "title": proof.get("title"),
        "given": proof.get("given"),
        "goal": proof.get("goal"),
        "theoremStatement": proof.get("theoremStatement") or "",
        "diagram": proof.get("diagram") or {},
        "totalSteps": len(steps),
        "currentStep": 0,
        "currentStatement": s0.get("statement") or "",
        "currentReason": s0.get("reason") or "",
        "reasonTag": s0.get("reasonTag") or "فرض",
        "highlightIds": list(s0.get("highlightIds") or []),
        "choices": _choices_for(proof, 1),
        "progress": 0,
        "finished": False,
    }


def check_step(
    grade,
    proof_id: str,
    step_index: int,
    statement: str,
    is_sampad: bool = False,
) -> dict:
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
    if proof.get("sampad") and not is_sampad:
        return {
            "ok": False,
            "sampadLocked": True,
            "error": "این اثبات ویژهٔ دانش‌آموزان سمپاد است.",
        }
    steps = proof.get("steps") or []
    total = len(steps)
    if step_index < 1 or step_index >= total:
        return {"ok": False, "error": "شمارهٔ گام نامعتبر است."}

    target = steps[step_index]
    chosen_norm = _norm(statement)
    correct_norm = _norm(target.get("statement"))

    if chosen_norm != correct_norm:
        hints = list(target.get("hints") or [])
        generic = "این گام در جای درست نیست — به دلیلِ گام قبلی و هدف اثبات فکر کن."
        prev_hl = list((steps[step_index - 1].get("highlightIds") or [])) if step_index - 1 >= 0 else []
        return {
            "ok": True,
            "correct": False,
            "hint": hints[0] if hints else generic,
            "moreHints": hints[1:] or [],
            "tryAgain": True,
            "currentStep": step_index - 1,
            "highlightIds": prev_hl,
            "progress": int((step_index / max(total, 1)) * 100),
        }

    next_idx = step_index + 1
    finished = next_idx >= total
    return {
        "ok": True,
        "correct": True,
        "reason": target.get("reason") or "",
        "reasonTag": target.get("reasonTag") or "",
        "highlightIds": list(target.get("highlightIds") or []),
        "currentStep": step_index,
        "currentStatement": target.get("statement"),
        "choices": [] if finished else _choices_for(proof, next_idx),
        "progress": int(((step_index + 1) / max(total, 1)) * 100),
        "finished": finished,
        "fullProof": {
            "steps": [
                {
                    "i": i + 1,
                    "statement": s.get("statement"),
                    "reason": s.get("reason"),
                    "reasonTag": s.get("reasonTag") or "",
                    "highlightIds": list(s.get("highlightIds") or []),
                }
                for i, s in enumerate(steps)
            ],
        } if finished else None,
    }
