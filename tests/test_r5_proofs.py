"""R5 Proofs QA regression tests — diagram geometry must match the math.

Round-5 exhaustive QA (52 proofs, phone+desktop, learn/challenge/quiz)
found figures that contradicted their own proof text: a point off the
angle side, unequal "equal" tick segments, right-angle markers on
non-right angles, quadrilateral vertices off the circle, tangent radii
not perpendicular to tangents, and perpendicular-slope lines meeting at
60 degrees. These tests pin the geometric invariants of every diagram
so the figures cannot silently drift from the statements again, plus
the direct-entry (/proofs refresh) self-init and SVG bidi fixes.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
R4_DIR = REPO / "data" / "proofs_r4"


def _catalog() -> list[dict]:
    out = []
    for g in ("7", "8", "9"):
        data = json.loads((R4_DIR / f"proofs_g{g}.json").read_text(encoding="utf-8"))
        out += data["proofs"]
    return out


ALL = _catalog()
BY_ID = {p["id"]: p for p in ALL}


def _pts(p: dict) -> dict:
    return {x["id"]: (x["x"], x["y"]) for x in p["diagram"].get("points", [])}


def _dist(a, b) -> float:
    return math.hypot(a[0] - b[0], a[1] - b[1])


def _angle_deg(v, p1, p2) -> float:
    u = (p1[0] - v[0], p1[1] - v[1])
    w = (p2[0] - v[0], p2[1] - v[1])
    cos = (u[0] * w[0] + u[1] * w[1]) / (math.hypot(*u) * math.hypot(*w))
    return math.degrees(math.acos(max(-1.0, min(1.0, cos))))


def test_tick_marked_segments_are_actually_equal():
    for p in ALL:
        pts = _pts(p)
        groups: dict[int, list] = {}
        for s in p["diagram"].get("segments", []):
            if s.get("tick"):
                groups.setdefault(s["tick"], []).append(
                    (s["id"], _dist(pts[s["from"]], pts[s["to"]])))
        for tick, segs in groups.items():
            if len(segs) > 1:
                lengths = [length for _, length in segs]
                assert max(lengths) - min(lengths) <= 6, (p["id"], tick, segs)


def test_same_parallel_mark_count_means_actually_parallel():
    for p in ALL:
        pts = _pts(p)
        groups: dict[int, list] = {}
        for s in p["diagram"].get("segments", []):
            if s.get("parallel"):
                a, b = pts[s["from"]], pts[s["to"]]
                ang = math.degrees(math.atan2(b[1] - a[1], b[0] - a[0])) % 180
                groups.setdefault(s["parallel"], []).append((s["id"], ang))
        for mark, segs in groups.items():
            if len(segs) > 1:
                angs = [ang for _, ang in segs]
                assert max(angs) - min(angs) <= 3, (p["id"], mark, segs)


def test_right_angle_markers_are_actually_right():
    for p in ALL:
        pts = _pts(p)
        for a in p["diagram"].get("angles", []):
            if a.get("right"):
                deg = _angle_deg(pts[a["v"]], pts[a["p1"]], pts[a["p2"]])
                assert abs(deg - 90) <= 4, (p["id"], a["id"], deg)


def test_same_angle_label_means_same_measure():
    for p in ALL:
        pts = _pts(p)
        groups: dict[str, list] = {}
        for a in p["diagram"].get("angles", []):
            if a.get("label") and not a.get("right"):
                deg = _angle_deg(pts[a["v"]], pts[a["p1"]], pts[a["p2"]])
                groups.setdefault(a["label"], []).append((a["id"], deg))
        for label, angs in groups.items():
            if len(angs) > 1:
                degs = [d for _, d in angs]
                assert max(degs) - min(degs) <= 5, (p["id"], label, angs)


def test_cyclic_quadrilateral_vertices_on_circle():
    p = BY_ID["g9-cyclic-quadrilateral"]
    pts = _pts(p)
    circle = p["diagram"]["circles"][0]
    centre = (circle["cx"], circle["cy"])
    for vid in ("A", "B", "C", "D"):
        assert abs(_dist(pts[vid], centre) - circle["r"]) <= 3, vid


def test_bisector_distance_figure_is_a_real_bisector():
    p = BY_ID["g7-bisector-distance"]
    pts = _pts(p)
    # OP bisects angle XOY, PH == PK, K lies on OY
    assert abs(_angle_deg(pts["O"], pts["X"], pts["P"])
               - _angle_deg(pts["O"], pts["P"], pts["Y"])) <= 3
    assert abs(_dist(pts["P"], pts["H"]) - _dist(pts["P"], pts["K"])) <= 3
    # distance from K to line OY ~ 0
    o, y, k = pts["O"], pts["Y"], pts["K"]
    area2 = abs((y[0] - o[0]) * (k[1] - o[1]) - (y[1] - o[1]) * (k[0] - o[0]))
    assert area2 / _dist(o, y) <= 3


def test_tangent_figures_are_perpendicular():
    p = BY_ID["g9-tangent-lengths"]
    pts = _pts(p)
    assert abs(_angle_deg(pts["A"], pts["O"], pts["P"]) - 90) <= 4
    assert abs(_angle_deg(pts["B"], pts["O"], pts["P"]) - 90) <= 4
    assert abs(_dist(pts["P"], pts["A"]) - _dist(pts["P"], pts["B"])) <= 4


def test_aa_similarity_construction_uses_rays_not_wlog():
    # AB >= DE does not imply AC >= DF before similarity is proven;
    # the construction must be on the rays (extensions allowed).
    steps = " ".join(s["statement"] for s in BY_ID["g9-sum-angles-similar"]["steps"])
    assert "نیم‌خط" in steps
    assert "AB \\ge DE" not in steps


def test_direct_entry_self_init_and_svg_bidi():
    player = (REPO / "frontend/assets/js/proof_player.js").read_text(encoding="utf-8")
    assert "selfInitIfDirectEntry" in player
    assert "activePage === 'proofs'" in player
    css = (REPO / "frontend/assets/css/proofs.css").read_text(encoding="utf-8")
    assert "unicode-bidi: plaintext" in css
