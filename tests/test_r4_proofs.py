"""R4 Proofs rebuild tests — catalog rigor, engine flow, API, frontend files.

Covers:
- data/proofs_r4 catalog: 52 textbook proofs (17/18/17), structural verifier
  (every step statement+reason, distractors/hints, diagram highlight ids,
  quiz validity, balanced LaTeX, prerequisite graph acyclic)
- named textbook coverage per grade (congruence, isosceles, parallel lines,
  Pythagoras, Thales, similarity, circle theorems, bisectors, parallelogram…)
- audited fixes stay fixed (Thales via areas — no circular AA use;
  textbook proofs no longer sampad-gated; zero-power framed as definition)
- engine: list/detail/start/step for EVERY proof, deterministic choices
  containing the correct step exactly once, wrong answer → hint
- API: list/detail/complete + XP idempotence, sampad gating
- frontend: single proof_player.js + proofs.css, old proofs_*.js removed,
  legacy entry points preserved
"""
from __future__ import annotations

import json
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
R4_DIR = REPO / "data" / "proofs_r4"


def _catalog(grade: str) -> list[dict]:
    data = json.loads((R4_DIR / f"proofs_g{grade}.json").read_text(encoding="utf-8"))
    return data["proofs"]


ALL = {g: _catalog(g) for g in ("7", "8", "9")}
BY_ID = {p["id"]: p for ps in ALL.values() for p in ps}


# ── 1. Catalog shape & coverage ─────────────────────────────────────────────

def test_catalog_counts_per_grade():
    assert {g: len(ps) for g, ps in ALL.items()} == {"7": 17, "8": 18, "9": 17}
    assert sum(len(ps) for ps in ALL.values()) == 52
    assert len(BY_ID) == 52  # ids unique across grades


def test_catalog_structural_verifier_clean():
    from backend.proof_engine import validate_catalog
    assert validate_catalog() == []


@pytest.mark.parametrize("grade,required", [
    ("7", ["g7-vertical-angles", "g7-angle-sum", "g7-exterior-angle",
           "g7-isosceles-base-angles", "g7-perp-bisector-distance",
           "g7-bisector-distance", "g7-triangle-inequality",
           "g7-parallelogram-area", "g7-triangle-area", "g7-zero-power",
           "g7-divisor-sum", "g7-parallel-postulate"]),
    ("8", ["g8-parallel-transversal", "g8-polygons-angle-sum",
           "g8-exterior-polygon-sum", "g8-parallelogram-opposite",
           "g8-parallelogram-diagonals", "g8-rectangle-diagonals",
           "g8-rhombus-diagonals", "g8-trapezoid-base-angles",
           "g8-isosceles-converse", "g8-sampad-rhs-congruence",
           "g8-isosceles-altitude", "g8-ssa-counterexample",
           "g8-pythagoras-proof", "g8-pythagoras-converse",
           "g8-inscribed-central-angle", "g8-inscribed-right-angle",
           "g8-sampad-chord-bisector", "g8-tangent-radius"]),
    ("9", ["g9-thales-proof", "g9-thales-converse", "g9-sum-angles-similar",
           "g9-similar-sas", "g9-sampad-midsegment",
           "g9-sampad-altitude-metric", "g9-altitude-leg-metric",
           "g9-inscribed-angle", "g9-cyclic-quadrilateral",
           "g9-tangent-lengths", "g9-irrational-sqrt2",
           "g9-square-identity-geo", "g9-square-diff-identity",
           "g9-diff-squares-geo", "g9-common-term-identity",
           "g9-parallel-lines-slope", "g9-perpendicular-slope"]),
])
def test_textbook_coverage(grade, required):
    ids = {p["id"] for p in ALL[grade]}
    assert set(required) <= ids


def test_every_proof_has_given_goal_steps_quiz_checkpoints():
    for p in BY_ID.values():
        assert p["given"].strip() and p["goal"].strip(), p["id"]
        assert len(p["steps"]) >= 4, p["id"]
        assert len(p["verificationQuiz"]) >= 2, p["id"]
        assert p["checkpoints"], p["id"]
        for s in p["steps"]:
            assert s["statement"].strip() and s["reason"].strip(), p["id"]
            assert s["highlightIds"], f"{p['id']}: step without figure highlight"


def test_audited_math_fixes():
    # Thales must not use AA similarity (circular: AA proof uses Thales);
    # the textbook area-ratio proof is used instead.
    thales = " ".join(s["statement"] + s["reason"] for s in BY_ID["g9-thales-proof"]["steps"])
    assert "مساحت" in thales and "زا-زا" not in thales
    # AA similarity proof must contain the construction, not a hand-wave.
    aa = " ".join(s["statement"] for s in BY_ID["g9-sum-angles-similar"]["steps"])
    assert "AP = DE" in aa and "تالس" in aa
    # Slope proof must handle the sign (negative slopes).
    slope = " ".join(s["statement"] for s in BY_ID["g9-parallel-lines-slope"]["steps"])
    assert "هم‌علامت" in slope
    # Zero power is honestly framed as the consistent definition.
    assert "تعریف" in BY_ID["g7-zero-power"]["theoremStatement"]
    # Textbook proofs are not sampad-gated anymore; only enrichment is.
    for pid in ("g8-sampad-rhs-congruence", "g8-sampad-chord-bisector",
                "g9-sampad-midsegment", "g9-sampad-altitude-metric"):
        assert BY_ID[pid]["sampad"] is False, pid
    assert {p["id"] for p in BY_ID.values() if p["sampad"]} == {
        "g7-sampad-handshakes", "g7-sampad-divisibility-9"}


def test_old_proof_ids_preserved_for_xp_continuity():
    old_ids = set()
    for g in ("7", "8", "9"):
        old = json.loads((REPO / "data" / "solver_knowledge" /
                          f"proofs_g{g}.json").read_text(encoding="utf-8"))
        old_ids |= {p["id"] for p in old["proofs"]}
    assert old_ids <= set(BY_ID)


# ── 2. Engine flow for every proof ──────────────────────────────────────────

def test_engine_list_and_detail_no_distractor_leak():
    from backend.proof_engine import get_proof_public, list_proofs
    for g in ("7", "8", "9"):
        listed = list_proofs(g, is_sampad=True)
        assert len(listed) == len(ALL[g])
        assert len(list_proofs(g, is_sampad=False)) == \
            sum(1 for p in ALL[g] if not p["sampad"])
        for summary in listed:
            out = get_proof_public(g, summary["id"], is_sampad=True)
            assert out["ok"], summary["id"]
            proof = out["proof"]
            assert len(proof["steps"]) == summary["stepsCount"]
            blob = json.dumps(proof, ensure_ascii=False)
            for step in BY_ID[summary["id"]]["steps"]:
                for d in step.get("distractors") or []:
                    assert d not in blob, f"{summary['id']}: distractor leaked"


def test_engine_challenge_flow_every_proof():
    from backend.proof_engine import check_step, start_proof
    for g, proofs in ALL.items():
        for p in proofs:
            start = start_proof(g, p["id"], is_sampad=True)
            assert start["ok"] and start["totalSteps"] == len(p["steps"]), p["id"]
            # deterministic choices, correct step present exactly once
            again = start_proof(g, p["id"], is_sampad=True)
            assert start["choices"] == again["choices"], p["id"]
            texts = [c["text"] for c in start["choices"]]
            assert texts.count(p["steps"][1]["statement"]) == 1, p["id"]
            # wrong answer → hint, no progress
            wrong = check_step(g, p["id"], 1, p["steps"][1]["distractors"][0],
                               is_sampad=True)
            assert wrong["ok"] and wrong["correct"] is False and wrong["hint"], p["id"]
            # walk the whole proof correctly
            last = None
            for idx in range(1, len(p["steps"])):
                last = check_step(g, p["id"], idx, p["steps"][idx]["statement"],
                                  is_sampad=True)
                assert last["ok"] and last["correct"] is True, (p["id"], idx)
                assert last["reason"].strip(), (p["id"], idx)
            assert last["finished"] is True and last["progress"] == 100, p["id"]
            assert len(last["fullProof"]["steps"]) == len(p["steps"]), p["id"]


def test_engine_sampad_gate_and_bad_input():
    from backend.proof_engine import check_step, get_proof_public, start_proof
    pid = "g7-sampad-handshakes"
    assert get_proof_public("7", pid, is_sampad=False)["sampadLocked"] is True
    assert start_proof("7", pid, is_sampad=False)["sampadLocked"] is True
    assert start_proof("7", pid, is_sampad=True)["ok"] is True
    assert check_step("7", "nope", 1, "x")["ok"] is False
    assert check_step("7", "g7-angle-sum", 99, "x")["ok"] is False
    with pytest.raises(ValueError):
        start_proof("10", "g7-angle-sum")


# ── 3. HTTP API ─────────────────────────────────────────────────────────────

def test_api_list_detail_complete_xp_once(create_user_client):
    c, user = create_user_client(grade="8", is_sampad=False)
    r = c.get("/api/solver/proofs/8")
    data = r.get_json() or {}
    assert r.status_code == 200 and data["ok"]
    assert len(data["proofs"]) == 18  # no sampad proofs in grade 8 anymore

    pid = "g8-pythagoras-proof"
    det = c.get(f"/api/solver/proof/8/{pid}").get_json() or {}
    assert det["ok"] and det["proof"]["steps"] and det["proof"]["checkpoints"]

    r1 = c.post("/api/proofs/complete", json={"proof_id": pid})
    d1 = r1.get_json() or {}
    assert r1.status_code == 200 and d1["success"] and d1["awarded"] == 8
    r2 = c.post("/api/proofs/complete", json={"proof_id": pid})
    d2 = r2.get_json() or {}
    assert d2["first"] is False and d2["awarded"] == 0 and d2["xp"] == d1["xp"]

    done = c.get("/api/proofs/done").get_json() or {}
    assert pid in (done.get("done") or [])


def test_api_new_proof_challenge_and_sampad_gate(create_user_client):
    c, _ = create_user_client(grade="9", is_sampad=False)
    pid = "g9-similar-sas"  # new in R4
    start = c.post("/api/solver/proof/start",
                   json={"grade": "9", "proof_id": pid}).get_json() or {}
    assert start["ok"] and start["totalSteps"] == len(BY_ID[pid]["steps"])
    last = None
    for idx in range(1, len(BY_ID[pid]["steps"])):
        last = c.post("/api/solver/proof/step", json={
            "grade": "9", "proof_id": pid, "step_index": idx,
            "statement": BY_ID[pid]["steps"][idx]["statement"]}).get_json() or {}
        assert last["ok"] and last["correct"], (idx, last)
    assert last["finished"] is True
    assert (last.get("completion") or {}).get("awarded") == 8

    blocked = c.get("/api/solver/proof/7/g7-sampad-handshakes")
    assert blocked.status_code == 403


# ── 4. Frontend bundle ──────────────────────────────────────────────────────

def test_frontend_single_player_and_old_modules_removed():
    js_dir = REPO / "frontend" / "assets" / "js"
    assert (js_dir / "proof_player.js").is_file()
    assert (REPO / "frontend" / "assets" / "css" / "proofs.css").is_file()
    leftovers = sorted(p.name for p in js_dir.glob("proofs*.js"))
    assert leftovers == [], f"old proof modules still present: {leftovers}"
    player = (js_dir / "proof_player.js").read_text(encoding="utf-8")
    for hook in ("initProofsInteractions", "openProofModule", "ProofsStudio",
                 "mountProofsDiscovery", "pending_proof_studio",
                 "__pendingProofModule", "proofs:indexed",
                 "/api/solver/proof/start", "/api/solver/proof/step",
                 "/api/proofs/complete", "ArrowLeft", "touchend"):
        assert hook in player, hook
    css = (REPO / "frontend" / "assets" / "css" / "proofs.css").read_text(encoding="utf-8")
    assert "var(--ds-" in css and ".pp-" in css
    assert "overflow-x" not in css.replace("overflow-x: auto", "")  # no h-scroll hacks
