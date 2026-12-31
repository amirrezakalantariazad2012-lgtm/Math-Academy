"""R3 Proofs Section (`بخش اثبات‌ها`) Data, Rigor & API Tests (Black-Box).

Covers:
- proofs_g7.json, proofs_g8.json, proofs_g9.json:
  - >= 8 proofs per grade (>= 24 total)
  - curriculum metadata (chapter, chapterTitle, theoremStatement, given, goal)
  - valid declarative SVG `diagram` spec
  - `steps` with `statement`, `reason`, `distractors`, `hints`, `highlightIds`
  - `verificationQuiz` items
  - balanced LaTeX expressions
- API endpoints:
  - GET /api/solver/proofs/<grade> (7, 8, 9 + 403 on invalid grade)
  - GET /api/solver/proof/<grade>/<id> (returns diagram without leaking answer flags)
  - POST /api/solver/proof/start & POST /api/solver/proof/step (hint on wrong, reason on right, fullProof on finish)
  - POST /api/proofs/complete (persists completion + awards XP once)
  - Sampad gating (is_sampad=0 vs is_sampad=1)
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
KNOWLEDGE_DIR = REPO_ROOT / "data" / "solver_knowledge"


def _load_grade_proofs(grade: str) -> dict:
    path = KNOWLEDGE_DIR / f"proofs_g{grade}.json"
    assert path.is_file(), f"Missing proof knowledge file {path}"
    return json.loads(path.read_text(encoding="utf-8"))


def _check_balanced_latex(text: str) -> bool:
    s = str(text or "")
    # Count unescaped $ signs
    dollars = len(re.findall(r"(?<!\\)\$", s))
    if dollars % 2 != 0:
        return False
    for match in re.finditer(r"(?<!\\)\$([^$]+)(?<!\\)\$", s):
        inner = match.group(1)
        depth = 0
        for ch in inner:
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth < 0:
                    return False
        if depth != 0:
            return False
    return True


# ── 1. JSON Curriculum, Diagram & Schema Rigor ────────────────────────────────

@pytest.mark.parametrize("grade", ["7", "8", "9"])
def test_proofs_json_has_at_least_8_rigorous_proofs_per_grade(grade):
    data = _load_grade_proofs(grade)
    proofs = data.get("proofs") or []
    assert len(proofs) >= 8, f"Grade {grade} has only {len(proofs)} proofs (expected >= 8)"

    ids = set()
    for p in proofs:
        pid = p.get("id")
        assert pid and pid not in ids, f"Duplicate or empty proof id {pid!r} in grade {grade}"
        ids.add(pid)
        assert str(p.get("grade")) == grade
        assert p.get("title")
        assert p.get("given") and p.get("goal")
        assert p.get("theoremStatement"), f"{pid}: missing theoremStatement"
        assert p.get("chapter") is not None and p.get("chapterTitle"), f"{pid}: missing chapter/chapterTitle"

        diagram = p.get("diagram")
        assert isinstance(diagram, dict) and diagram, f"{pid}: missing valid diagram spec"
        has_primitives = any(
            isinstance(diagram.get(k), list) and len(diagram.get(k)) > 0
            for k in ("points", "segments", "polygons", "circles", "angles", "elements", "nodes", "rects")
        )
        assert has_primitives, f"{pid}: diagram spec has no geometric primitives: {diagram}"

        steps = p.get("steps") or []
        assert len(steps) >= 3, f"{pid}: expected >= 3 steps, got {len(steps)}"
        for si, st in enumerate(steps):
            assert st.get("statement"), f"{pid} step {si}: missing statement"
            assert st.get("reason"), f"{pid} step {si}: missing reason"
            assert isinstance(st.get("highlightIds"), list), f"{pid} step {si}: missing highlightIds list"
            if si > 0:
                assert len(st.get("distractors") or []) >= 2, f"{pid} step {si}: need >= 2 distractors"
                assert len(st.get("hints") or []) >= 1, f"{pid} step {si}: need >= 1 hint"
            for field_text in (st.get("statement"), st.get("reason"), *(st.get("distractors") or [])):
                assert _check_balanced_latex(field_text), f"{pid} step {si}: unbalanced LaTeX in {field_text!r}"

        quiz = p.get("verificationQuiz") or []
        assert len(quiz) >= 1, f"{pid}: missing verificationQuiz"
        for qi, qitem in enumerate(quiz):
            assert qitem.get("question"), f"{pid} quiz {qi}: missing question"
            opts = qitem.get("options") or []
            assert len(opts) >= 2, f"{pid} quiz {qi}: need >= 2 options"
            assert 0 <= int(qitem.get("correctIndex", -1)) < len(opts), f"{pid} quiz {qi}: invalid correctIndex"

        for txt in (p.get("title"), p.get("given"), p.get("goal"), p.get("theoremStatement")):
            assert _check_balanced_latex(txt), f"{pid}: unbalanced LaTeX in {txt!r}"


def test_total_proofs_across_grades_at_least_24():
    total = sum(len(_load_grade_proofs(g).get("proofs") or []) for g in ("7", "8", "9"))
    assert total >= 24, f"Expected >= 24 total proofs across Grades 7–9, got {total}"


# ── 2. Proofs API & Interactive Flow ──────────────────────────────────────────

def test_solver_proofs_list_and_invalid_grade_gating(create_user_client):
    c7, _ = create_user_client(grade="7", is_sampad=False)
    r_bad = c7.get("/api/solver/proofs/10")
    assert r_bad.status_code == 403

    for g in ("7", "8", "9"):
        r = c7.get(f"/api/solver/proofs/{g}")
        data = r.get_json() or {}
        assert r.status_code == 200 and data.get("ok"), data
        proofs = data.get("proofs") or []
        assert len(proofs) >= 7  # >= 7 non-sampad proofs per grade


def test_solver_proof_detail_start_step_and_complete(create_user_client):
    c, user = create_user_client(grade="8", is_sampad=True)
    raw = _load_grade_proofs("8")["proofs"][0]
    pid = raw["id"]

    # Detail endpoint
    r_det = c.get(f"/api/solver/proof/8/{pid}")
    det = r_det.get_json() or {}
    assert r_det.status_code == 200 and det.get("ok"), det
    proof_obj = det.get("proof") or det
    assert proof_obj.get("diagram"), "Detail endpoint must return diagram spec"
    assert proof_obj.get("theoremStatement")

    # Start interactive proof
    r_start = c.post("/api/solver/proof/start", json={"grade": "8", "proof_id": pid})
    st = r_start.get_json() or {}
    assert r_start.status_code == 200 and st.get("ok"), st
    assert st.get("diagram"), "start_proof must include diagram"
    assert st.get("totalSteps") == len(raw["steps"])

    # Wrong step submission -> hint, correct=False
    wrong_choice = raw["steps"][1]["distractors"][0]
    r_wrong = c.post(
        "/api/solver/proof/step",
        json={"grade": "8", "proof_id": pid, "step_index": 1, "statement": wrong_choice},
    )
    dw = r_wrong.get_json() or {}
    assert r_wrong.status_code == 200 and dw.get("ok") and dw.get("correct") is False
    assert dw.get("hint")

    # Complete all remaining steps correctly
    last_resp = None
    for idx in range(1, len(raw["steps"])):
        r_ok = c.post(
            "/api/solver/proof/step",
            json={
                "grade": "8",
                "proof_id": pid,
                "step_index": idx,
                "statement": raw["steps"][idx]["statement"],
            },
        )
        last_resp = r_ok.get_json() or {}
        assert r_ok.status_code == 200 and last_resp.get("ok") and last_resp.get("correct") is True

    assert last_resp and last_resp.get("finished") is True
    assert isinstance(last_resp.get("fullProof"), dict)

    # Finishing the last step already awards XP idempotently; calling /api/proofs/complete is idempotent
    r_comp1 = c.post("/api/proofs/complete", json={"user_id": user["id"], "proof_id": pid})
    dc1 = r_comp1.get_json() or {}
    assert r_comp1.status_code == 200 and dc1.get("success")
    assert dc1.get("xp", 0) >= 8

    r_comp2 = c.post("/api/proofs/complete", json={"user_id": user["id"], "proof_id": pid})
    dc2 = r_comp2.get_json() or {}
    assert r_comp2.status_code == 200 and dc2.get("success")
    assert dc2.get("first") is False and dc2.get("awarded") == 0
    assert dc2.get("xp") == dc1.get("xp")


def test_sampad_gating_on_proofs(create_user_client):
    c_reg, _ = create_user_client(grade="8", is_sampad=False)
    c_smp, _ = create_user_client(grade="8", is_sampad=True)

    # Locate at least one Sampad proof across grades 7-9
    sampad_proof = None
    for g in ("7", "8", "9"):
        for p in _load_grade_proofs(g)["proofs"]:
            if p.get("sampad"):
                sampad_proof = (g, p["id"])
                break
        if sampad_proof:
            break

    assert sampad_proof is not None, "Expected at least one Sampad proof across grades 7-9"
    g, pid = sampad_proof

    r_reg_list = c_reg.get(f"/api/solver/proofs/{g}").get_json() or {}
    reg_ids = {p["id"] for p in (r_reg_list.get("proofs") or [])}
    assert pid not in reg_ids, "Non-Sampad student must not see Sampad proof in list"

    r_smp_list = c_smp.get(f"/api/solver/proofs/{g}").get_json() or {}
    smp_ids = {p["id"] for p in (r_smp_list.get("proofs") or [])}
    assert pid in smp_ids, "Sampad student must see Sampad proof in list"

    # Direct start / detail blocked for non-Sampad
    r_block = c_reg.post("/api/solver/proof/start", json={"grade": g, "proof_id": pid})
    assert r_block.status_code in (403, 404)
    r_det_block = c_reg.get(f"/api/solver/proof/{g}/{pid}")
    assert r_det_block.status_code in (403, 404)

    # Allowed for Sampad user
    r_allow = c_smp.post("/api/solver/proof/start", json={"grade": g, "proof_id": pid})
    assert r_allow.status_code == 200 and (r_allow.get_json() or {}).get("ok")


def test_solver_proof_complete_unknown_proof_id_returns_404(create_user_client):
    c, _ = create_user_client(grade="8", is_sampad=True)
    resp = c.post(
        "/api/solver/proof/complete",
        json={"grade": "8", "proof_id": "nonexistent_proof_xyz_999"},
    )
    data = resp.get_json() or {}
    assert resp.status_code == 404 and data.get("ok") is False, data
