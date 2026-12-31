"""موتور اثبات‌ها — راند ۴ (بازنویسی کامل)
=================================================================
منبع دادهٔ canonical: data/proofs_r4/proofs_g{7,8,9}.json
(۵۲ اثبات کتابی پایه‌های ۷ تا ۹؛ هر اثبات: فرض/حکم، گام‌ها با دلیل،
نمودار SVG اعلامی با هایلایت هر گام، نقطه‌های بررسی فهم و آزمونک.)
اگر فایل راند ۴ نباشد، به دادهٔ قدیمی data/solver_knowledge برمی‌گردد تا
سرویس هیچ‌وقت خالی نماند.

قرارداد API (روت‌ها در backend/solver_routes.py — بدون تغییر):
  GET  /api/solver/proofs/<grade>            → فهرست اثبات‌های آن پایه
  GET  /api/solver/proof/<grade>/<proof_id>  → جزئیات + گام‌های حالت یادگیری
  POST /api/solver/proof/start               → شروع چالش: گام صفر + انتخاب‌ها
  POST /api/solver/proof/step                → اعتبارسنجی انتخاب گام بعدی
  POST /api/solver/proof/complete            → ثبت تکمیل و XP (در solver_routes)

حالت یادگیری گام‌ها را از جزئیات می‌خواند و یکی‌یکی آشکار می‌کند؛
حالت چالش انتخاب‌ها را از سرور می‌گیرد و سرور درستی را بررسی می‌کند.
در جزئیات، انحرافی‌ها و راهنماها لو نمی‌روند.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
from functools import lru_cache

from backend.grade_policy import normalize_grade

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_DIRS = (
    os.path.join(_ROOT, "data", "proofs_r4"),
    os.path.join(_ROOT, "data", "solver_knowledge"),
)
GRADES = ("7", "8", "9")
DIFFICULTIES = ("easy", "medium", "hard")


@lru_cache(maxsize=8)
def _load_proofs(grade: str) -> tuple:
    g = normalize_grade(grade)
    if g is None:
        return ()
    for base in _DIRS:
        path = os.path.join(base, f"proofs_g{g}.json")
        try:
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
        except (OSError, json.JSONDecodeError):
            continue
        proofs = data.get("proofs") if isinstance(data, dict) else data
        proofs = [p for p in (proofs or []) if normalize_grade(p.get("grade")) == g]
        if proofs:
            proofs.sort(key=lambda p: (p.get("order") or 999, p.get("chapter") or 99,
                                       str(p.get("id") or "")))
            return tuple(proofs)
    return ()


def _summary(p: dict, grade: str) -> dict:
    return {
        "id": p.get("id"),
        "grade": grade,
        "chapter": p.get("chapter"),
        "chapterTitle": p.get("chapterTitle") or "",
        "sampad": bool(p.get("sampad")),
        "title": p.get("title"),
        "topic": p.get("topic"),
        "difficulty": p.get("difficulty"),
        "given": p.get("given"),
        "goal": p.get("goal"),
        "theoremStatement": p.get("theoremStatement") or "",
        "keywords": list(p.get("keywords") or []),
        "prerequisites": list(p.get("prerequisites") or []),
        "diagram": p.get("diagram") or {},
        "stepsCount": len(p.get("steps") or []),
        "verificationQuizCount": len(p.get("verificationQuiz") or []),
        "order": p.get("order"),
    }


def list_proofs(grade, is_sampad: bool = False) -> list[dict]:
    """فهرست اثبات‌های یک پایه — با اعمال گیت سمپاد."""
    g = normalize_grade(grade)
    if g is None:
        return []
    return [_summary(p, g) for p in _load_proofs(g)
            if is_sampad or not p.get("sampad")]


_LEGACY_IDS = {
    "pythagorean": "g8-pythagoras-proof",
    "g8-pythagoras": "g8-pythagoras-proof",
}


def get_proof(grade, proof_id: str) -> dict | None:
    g = normalize_grade(grade)
    if g is None:
        return None
    proof_id = _LEGACY_IDS.get(str(proof_id or ""), proof_id)
    for p in _load_proofs(g):
        if p.get("id") == proof_id:
            return p
    # شناسهٔ قدیمی بدون پسوند -proof
    for p in _load_proofs(g):
        if p.get("id") == f"{proof_id}-proof":
            return p
    return None


def find_proof_any_grade(proof_id: str) -> tuple[str, dict] | tuple[None, None]:
    for g in GRADES:
        p = get_proof(g, proof_id)
        if p:
            return g, p
    return None, None


def _public_steps(proof: dict) -> list[dict]:
    """گام‌های حالت یادگیری: گزاره + دلیل + هایلایت (بدون انحرافی/راهنما)."""
    return [{
        "index": i,
        "statement": s.get("statement") or "",
        "reason": s.get("reason") or "",
        "reasonTag": s.get("reasonTag") or "",
        "highlightIds": list(s.get("highlightIds") or []),
    } for i, s in enumerate(proof.get("steps") or [])]


def get_proof_public(grade, proof_id: str, is_sampad: bool = False) -> dict:
    """جزئیات کامل برای پلیر: فرض/حکم، نمودار، گام‌های یادگیری،
    نقطه‌های بررسی فهم و آزمونک — بدون لو دادن انحرافی‌ها و راهنماها."""
    g = normalize_grade(grade)
    if g is None:
        raise ValueError("پایهٔ نامعتبر برای اثبات")
    proof = get_proof(g, proof_id)
    if not proof:
        return {"ok": False, "error": "اثبات یافت نشد در این پایه."}
    if proof.get("sampad") and not is_sampad:
        return {"ok": False, "sampadLocked": True,
                "error": "این اثبات ویژهٔ دانش‌آموزان سمپاد است."}
    steps = _public_steps(proof)
    quiz = [{
        "kind": q.get("kind") or "",
        "question": q.get("question") or q.get("q") or "",
        "options": list(q.get("options") or []),
        "correctIndex": q.get("correctIndex", q.get("answerIndex")),
        "explain": q.get("explain") or "",
    } for q in (proof.get("verificationQuiz") or [])]
    out = _summary(proof, g)
    out.update({
        "steps": steps,
        "step0": steps[0] if steps else None,
        "stepOutline": [{"index": s["index"], "reasonTag": s["reasonTag"],
                         "highlightIds": s["highlightIds"]} for s in steps],
        "checkpoints": list(proof.get("checkpoints") or []),
        "verificationQuiz": quiz,
        "visualFrames": [],
    })
    return {"ok": True, "grade": g, "proof": out}


def _norm(s: str) -> str:
    s = str(s or "")
    s = s.translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "0123456789" * 2))
    s = re.sub(r"[\u200c\u200f\u200e\s]+", " ", s).strip().lower()
    return s


def _choices_for(proof: dict, step_index: int) -> list[dict]:
    """گزینه‌های گام بعدی: گام درست + انحرافی‌ها.
    ترتیب با بذر ثابت (شناسهٔ اثبات + شمارهٔ گام) بُر می‌خورد تا هم
    جای پاسخ درست قابل حدس نباشد، هم پاسخ سرور پایدار و قابل تست باشد."""
    steps = proof.get("steps") or []
    if step_index >= len(steps):
        return []
    correct = steps[step_index]
    texts = [correct.get("statement")] + list(correct.get("distractors") or [])[:3]
    seed = int(hashlib.md5(
        f"{proof.get('id')}:{step_index}".encode("utf-8")).hexdigest(), 16)
    order = list(range(len(texts)))
    for i in range(len(order) - 1, 0, -1):          # Fisher–Yates با بذر ثابت
        seed, r = divmod(seed, i + 1)
        order[i], order[r] = order[r], order[i]
    return [{"text": texts[i]} for i in order]


def _gate(grade, proof_id, is_sampad):
    """(grade, proof, error_dict) — بررسی مشترک پایه/وجود/سمپاد."""
    g = normalize_grade(grade)
    if g is None:
        raise ValueError("پایهٔ نامعتبر برای اثبات")
    proof = get_proof(g, proof_id)
    if not proof:
        return g, None, {"ok": False, "error": "اثبات یافت نشد در این پایه."}
    if proof.get("sampad") and not is_sampad:
        return g, None, {"ok": False, "sampadLocked": True,
                         "error": "این اثبات ویژهٔ دانش‌آموزان سمپاد است."}
    return g, proof, None


def start_proof(grade, proof_id: str, is_sampad: bool = False) -> dict:
    """شروع جلسهٔ چالش — گام صفر آشکار، انتخاب‌های گام بعدی."""
    g, proof, err = _gate(grade, proof_id, is_sampad)
    if err:
        return err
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
        "progress": int(100 / max(len(steps), 1)),
        "finished": len(steps) <= 1,
    }


def check_step(grade, proof_id: str, step_index: int, statement: str,
               is_sampad: bool = False) -> dict:
    """اعتبارسنجی انتخاب دانش‌آموز در حالت چالش.
    قرارداد: steps[0] در شروع نمایش داده می‌شود؛ دانش‌آموز گام‌های
    ۱ تا L-1 را انتخاب می‌کند — step_index ایندکس گامِ در حال انتخاب است.
    غلط → راهنما؛ درست → دلیل + انتخاب‌های گام بعد؛ پایان → اثبات کامل."""
    g, proof, err = _gate(grade, proof_id, is_sampad)
    if err:
        return err
    steps = proof.get("steps") or []
    total = len(steps)
    if step_index < 1 or step_index >= total:
        return {"ok": False, "error": "شمارهٔ گام نامعتبر است."}

    target = steps[step_index]
    if _norm(statement) != _norm(target.get("statement")):
        hints = list(target.get("hints") or [])
        generic = "این گام در جای درست نیست — به دلیلِ گام قبلی و هدف اثبات فکر کن."
        return {
            "ok": True, "correct": False,
            "hint": hints[0] if hints else generic,
            "moreHints": hints[1:],
            "tryAgain": True,
            "currentStep": step_index - 1,
            "highlightIds": list(steps[step_index - 1].get("highlightIds") or []),
            "progress": int(step_index / max(total, 1) * 100),
        }

    next_idx = step_index + 1
    finished = next_idx >= total
    return {
        "ok": True, "correct": True,
        "reason": target.get("reason") or "",
        "reasonTag": target.get("reasonTag") or "",
        "highlightIds": list(target.get("highlightIds") or []),
        "currentStep": step_index,
        "currentStatement": target.get("statement"),
        "choices": [] if finished else _choices_for(proof, next_idx),
        "progress": int((step_index + 1) / max(total, 1) * 100),
        "finished": finished,
        "fullProof": {"steps": [
            {"i": i + 1, "statement": s.get("statement"),
             "reason": s.get("reason"),
             "reasonTag": s.get("reasonTag") or "",
             "highlightIds": list(s.get("highlightIds") or [])}
            for i, s in enumerate(steps)]} if finished else None,
    }


# ── اعتبارسنجی ساختاری کاتالوگ (تست و بررسی سلامت داده) ────────────────────

def _diagram_ids(diagram: dict) -> set:
    ids = set()
    for value in (diagram or {}).values():
        if isinstance(value, list):
            for el in value:
                if isinstance(el, dict) and el.get("id"):
                    ids.add(el["id"])
    return ids


def _latex_balanced(text) -> bool:
    s = str(text or "")
    if len(re.findall(r"(?<!\\)\$", s)) % 2:
        return False
    for m in re.finditer(r"(?<!\\)\$([^$]+)(?<!\\)\$", s):
        depth = 0
        for ch in m.group(1):
            depth += (ch == "{") - (ch == "}")
            if depth < 0:
                return False
        if depth:
            return False
    return True


def validate_catalog() -> list[str]:
    """خطاهای ساختاری کاتالوگ را برمی‌گرداند؛ فهرست خالی یعنی سالم.
    هر اثبات: فرض/حکم/قضیه، ≥۳ گام با گزاره+دلیل، انحرافی و راهنما برای
    گام‌های چالش، هایلایت‌های موجود در نمودار، آزمونک معتبر، LaTeX متوازن،
    پیش‌نیازهای موجود و بدون دور، شناسهٔ یکتا."""
    errors: list[str] = []
    all_ids: dict[str, str] = {}
    for g in GRADES:
        for p in _load_proofs(g):
            pid = p.get("id") or "?"
            if pid in all_ids:
                errors.append(f"{pid}: شناسهٔ تکراری")
            all_ids[pid] = g
    for g in GRADES:
        for p in _load_proofs(g):
            pid = p.get("id") or "?"
            for field in ("title", "given", "goal", "theoremStatement", "chapterTitle"):
                if not str(p.get(field) or "").strip():
                    errors.append(f"{pid}: فیلد {field} خالی است")
            if p.get("difficulty") not in DIFFICULTIES:
                errors.append(f"{pid}: difficulty نامعتبر {p.get('difficulty')!r}")
            if not isinstance(p.get("chapter"), int) or not 1 <= p["chapter"] <= 9:
                errors.append(f"{pid}: فصل نامعتبر {p.get('chapter')!r}")
            diagram = p.get("diagram") or {}
            ids = _diagram_ids(diagram)
            if not ids:
                errors.append(f"{pid}: نمودار خالی است")
            point_ids = {el["id"] for el in diagram.get("points") or []}
            for seg in diagram.get("segments") or []:
                for end in ("from", "to"):
                    if seg.get(end) not in point_ids:
                        errors.append(f"{pid}: پاره‌خط {seg.get('id')} به نقطهٔ ناموجود {seg.get(end)} وصل است")
            for poly in diagram.get("polygons") or []:
                for vtx in poly.get("points") or []:
                    if vtx not in point_ids:
                        errors.append(f"{pid}: چندضلعی {poly.get('id')} رأس ناموجود {vtx} دارد")
            for ang in diagram.get("angles") or []:
                for key in ("v", "p1", "p2"):
                    if ang.get(key) not in point_ids:
                        errors.append(f"{pid}: زاویهٔ {ang.get('id')} نقطهٔ ناموجود {ang.get(key)} دارد")
            steps = p.get("steps") or []
            if len(steps) < 3:
                errors.append(f"{pid}: کمتر از ۳ گام دارد")
            seen_statements = set()
            for i, s in enumerate(steps):
                if not str(s.get("statement") or "").strip():
                    errors.append(f"{pid} گام {i}: گزاره خالی")
                if not str(s.get("reason") or "").strip():
                    errors.append(f"{pid} گام {i}: دلیل خالی")
                if not str(s.get("reasonTag") or "").strip():
                    errors.append(f"{pid} گام {i}: برچسب دلیل خالی")
                norm = _norm(s.get("statement"))
                if norm in seen_statements:
                    errors.append(f"{pid} گام {i}: گزارهٔ تکراری")
                seen_statements.add(norm)
                for hl in s.get("highlightIds") or []:
                    if hl not in ids:
                        errors.append(f"{pid} گام {i}: هایلایت ناموجود {hl}")
                if i > 0:
                    dist = s.get("distractors") or []
                    if len(dist) < 2:
                        errors.append(f"{pid} گام {i}: کمتر از ۲ انحرافی")
                    if any(_norm(d) == norm for d in dist):
                        errors.append(f"{pid} گام {i}: انحرافی با پاسخ درست یکی است")
                    if len({_norm(d) for d in dist}) != len(dist):
                        errors.append(f"{pid} گام {i}: انحرافی تکراری")
                    if not (s.get("hints") or []):
                        errors.append(f"{pid} گام {i}: راهنما ندارد")
                for text in (s.get("statement"), s.get("reason"),
                             *(s.get("distractors") or []), *(s.get("hints") or [])):
                    if not _latex_balanced(text):
                        errors.append(f"{pid} گام {i}: LaTeX نامتوازن در {text!r}")
            quiz = p.get("verificationQuiz") or []
            if len(quiz) < 2:
                errors.append(f"{pid}: کمتر از ۲ سؤال آزمونک")
            for qi, q in enumerate(quiz):
                opts = q.get("options") or []
                ans = q.get("correctIndex", q.get("answerIndex"))
                if len(opts) < 3 or not isinstance(ans, int) or not 0 <= ans < len(opts):
                    errors.append(f"{pid} آزمونک {qi}: گزینه/پاسخ نامعتبر")
                if len({_norm(o) for o in opts}) != len(opts):
                    errors.append(f"{pid} آزمونک {qi}: گزینهٔ تکراری")
                if not str(q.get("explain") or "").strip():
                    errors.append(f"{pid} آزمونک {qi}: توضیح پاسخ خالی")
            for cp in p.get("checkpoints") or []:
                if not (0 <= cp.get("afterStep", -1) < len(steps)
                        and 0 <= cp.get("quizIndex", -1) < len(quiz)):
                    errors.append(f"{pid}: نقطهٔ بررسی نامعتبر {cp}")
            for pre in p.get("prerequisites") or []:
                if pre not in all_ids:
                    errors.append(f"{pid}: پیش‌نیاز ناموجود {pre}")
                if pre == pid:
                    errors.append(f"{pid}: پیش‌نیاز خودش است")
            for text in (p.get("title"), p.get("given"), p.get("goal"),
                         p.get("theoremStatement")):
                if not _latex_balanced(text):
                    errors.append(f"{pid}: LaTeX نامتوازن در {text!r}")
    # دور در گراف پیش‌نیازها
    graph = {p["id"]: list(p.get("prerequisites") or [])
             for g in GRADES for p in _load_proofs(g)}
    state: dict[str, int] = {}

    def visit(node, trail):
        state[node] = 1
        for nxt in graph.get(node, []):
            if state.get(nxt) == 1:
                errors.append(f"دور پیش‌نیاز: {' → '.join(trail + [node, nxt])}")
            elif state.get(nxt, 0) == 0 and nxt in graph:
                visit(nxt, trail + [node])
        state[node] = 2

    for node in graph:
        if state.get(node, 0) == 0:
            visit(node, [])
    return errors


def catalog_stats() -> dict:
    return {g: {"total": len(_load_proofs(g)),
                "sampad": sum(1 for p in _load_proofs(g) if p.get("sampad")),
                "steps": sum(len(p.get("steps") or []) for p in _load_proofs(g))}
            for g in GRADES}
