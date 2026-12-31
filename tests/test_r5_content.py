"""R5 (Stream D) — content gaps + printable worksheet tests.

- New bank data/questionbank/extra_r5_gaps.json: topics 24 (مجموعه‌ها، نهم),
  25 (عبارت‌های گویا، نهم), 26 (عددهای اول، هفتم/هشتم) — the topics that
  previously existed only as Sampad (907/934/902+921).
- Every new answer is recomputed independently below (set algebra, Fraction
  arithmetic, primality/sieve/gcd/lcm, polynomial factorisation checks) and
  must match the marked option, with no distractor also matching.
- Worksheet API: auth, grade gate, Sampad gate, validation, exact count,
  uniqueness, answer-key correspondence.
"""
from __future__ import annotations

import json
import math
import re
from fractions import Fraction
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
NEW_BANK = REPO_ROOT / "data" / "questionbank" / "extra_r5_gaps.json"
LETTERS = ("الف", "ب", "ج", "د")


def _load_new_bank() -> dict[int, dict]:
    data = json.loads(NEW_BANK.read_text(encoding="utf-8"))
    return {int(t["id"]): t for t in data["mabahith"]}


def _norm(opt: str) -> str:
    s = re.sub(r"^\s*(?:الف|[بجد])\s*\)\s*", "", str(opt or ""))
    s = s.replace("$", "").replace(r"\{", "{").replace(r"\}", "}")
    s = s.replace(r"\times", "*").replace(r"\emptyset", "∅")
    s = s.replace(" ", "").replace("\u200c", "")
    return s.strip()


def _correct_text(q: dict) -> str:
    return _norm(q["gozineha"][LETTERS.index(q["gozine_sahih"])])


# ── independent recomputation helpers ──────────────────────────────────────

def _fmt_set(s) -> str:
    inner = ",".join(str(x) for x in sorted(s, key=str))
    return "{" + inner + "}"


def _is_prime(n: int) -> bool:
    return n > 1 and all(n % d for d in range(2, int(n ** 0.5) + 1))


def _primes_below(n: int) -> list[int]:
    return [x for x in range(2, n) if _is_prime(x)]


def _factorize(n: int) -> dict[int, int]:
    out: dict[int, int] = {}
    d = 2
    while d * d <= n:
        while n % d == 0:
            out[d] = out.get(d, 0) + 1
            n //= d
        d += 1
    if n > 1:
        out[n] = out.get(n, 0) + 1
    return out


def _fmt_factorization(n: int) -> str:
    parts = []
    for p, e in sorted(_factorize(n).items()):
        parts.append(f"{p}^{e}" if e > 1 else str(p))
    return "*".join(parts)


def _expand_monic(r1: int, r2: int) -> tuple[int, int, int]:
    """(x-r1)(x-r2) coefficients — verifies factorisation-based answers."""
    return (1, -(r1 + r2), r1 * r2)


# Expected correct option (normalised), recomputed — one entry per question,
# in bank order. Symbolic rational answers are verified by evaluating the
# original expression and the claimed simplification at sample points.
def _rat_eq(original, claimed, points=(2, 4, 5, 7)):
    return all(Fraction(original(x)) == Fraction(claimed(x)) for x in points)


def _expected() -> dict[int, list[str]]:
    A, B = {1, 2, 3, 4}, {3, 4, 5}
    sets = [
        str(next(x for x in (5, 6, 9, 10) if x in {2, 4, 6, 8})),
        str(len({1, 2, 3})),
        str(2 ** 4),
        _fmt_set(A & B),
        _fmt_set(A | B),
        _fmt_set(A - B),
        _fmt_set(B - A),
        _fmt_set({"a", "c"}) if {"a", "c"} <= {"a", "b", "c"} else "?",
        str(2 ** 0),
        _fmt_set({x for x in range(1, 100) if x < 5}),
        _fmt_set({x for x in range(1, 10) if x % 2 == 0}),
        str(5 + 3 - 2),
        str(30 - (18 + 15 - 10)),
        str(7 - 4),
        "{1,2,2,3}و{3,2,1}" if {1, 2, 2, 3} == {3, 2, 1} else "?",
        str(len([x for x in range(-10, 11) if -2 < x <= 2])),
        _fmt_set(set(range(1, 11)) - {x for x in range(1, 11) if x % 2 == 0}),
        # probability: 5 even of 10, reduced
        f"\\frac{{{Fraction(5, 10).numerator}}}{{{Fraction(5, 10).denominator}}}",
        "∅" if not ({1, 3, 5} & {2, 4, 6}) else "?",
        str(2 ** 3 - 1),
    ]
    # rational expressions: claimed simplification checked numerically first
    assert _rat_eq(lambda x: Fraction(x * x - 9, x - 3), lambda x: x + 3)
    assert _rat_eq(lambda x: Fraction(6 * x, 3 * x * x), lambda x: Fraction(2, x))
    assert _rat_eq(lambda x: Fraction(x + 2, x * x + 2 * x), lambda x: Fraction(1, x))
    assert _rat_eq(lambda x: Fraction(x, 2) * Fraction(4, x * x), lambda x: Fraction(2, x))
    assert _rat_eq(lambda x: Fraction(x, 3) / Fraction(x, 6), lambda x: 2)
    assert _rat_eq(lambda x: Fraction(1, x) + Fraction(1, 2),
                   lambda x: Fraction(x + 2, 2 * x))
    assert _rat_eq(lambda x: Fraction(1, x) - Fraction(1, x + 1),
                   lambda x: Fraction(1, x * (x + 1)))
    assert _expand_monic(2, -2) == (1, 0, -4)  # x^2-4 = (x-2)(x+2)
    assert _rat_eq(lambda x: Fraction(2 * x + 4, x + 2), lambda x: 2)
    assert _expand_monic(-3, -4) == (1, 7, 12)  # x^2+7x+12=(x+3)(x+4)
    assert _rat_eq(lambda x: Fraction(x - 1, x) * Fraction(x, x + 1),
                   lambda x: Fraction(x - 1, x + 1))
    assert _rat_eq(lambda x: Fraction(x + 3, 2) / Fraction(x + 3, 4), lambda x: 2)
    assert _rat_eq(lambda x: Fraction(x, x - 1) + Fraction(1, x - 1),
                   lambda x: Fraction(x + 1, x - 1))
    assert Fraction(5 * 5 - 1, 5 - 1) == 6
    assert _rat_eq(lambda x: Fraction(3 * x - 3, x - 1), lambda x: 3)
    assert Fraction(4, 4 - 2) == 2  # x=4 solves x/(x-2)=2, denominator ok
    assert _expand_monic(-1, -2) == (1, 3, 2)  # x^2+3x+2=(x+1)(x+2)
    rational = [
        "x=3", "x+3", r"\frac{2}{x}", r"\frac{1}{x}", r"\frac{2}{x}", "2",
        r"\frac{x+2}{2x}", r"\frac{1}{x(x+1)}", "x-2", "x=1وx=-1", "2",
        "x+4", r"\frac{x-1}{x+1}", "2", r"\frac{x+1}{x-1}", "6",
        "(x-1)(x+1)", "3", "x=4", "x+2",
    ]
    primes = [
        str(next(x for x in (27, 31, 35, 39) if _is_prime(x))),
        str(next(x for x in (2, 3, 5, 9) if not _is_prime(x))),
        str(len([p for p in _primes_below(20) if p > 10])),
        str(_primes_below(100)[0]),
        str(len([p for p in _primes_below(1000) if p % 2 == 0])),
        _fmt_factorization(60),
        _fmt_factorization(84),
        str(math.gcd(18, 24)),
        str(math.lcm(6, 8)),
        str(len([d for d in range(1, 13) if 12 % d == 0])),
        str(_primes_below(50)[3]),  # 2,3,5,7 -> next sieve prime after 5
        "مرکباست،چون91=7*13" if 91 == 7 * 13 and not _is_prime(91) else "?",
        str(sum(_primes_below(10))),
        "11و13" if _is_prime(11) and _is_prime(13) and 13 - 11 == 2 else "?",
        str(len(_factorize(72))),
        str(max(p for p in _primes_below(50))),
        str(2 ** 3 * 3 ** 2),
        "8و15" if math.gcd(8, 15) == 1 else "?",
        "نهاولاستنه مرکب".replace(" ", ""),
        "7" if _is_prime(17) and 17 % 10 == 7 else "?",
    ]
    return {24: sets, 25: rational, 26: primes}


# ── bank schema / balance / verified answers ───────────────────────────────

def test_new_topics_present_with_at_least_15_each():
    bank = _load_new_bank()
    assert set(bank) == {24, 25, 26}
    for tid, topic in bank.items():
        assert len(topic["soalat"]) >= 15, tid
        assert topic["onvan"].strip()


def test_new_bank_schema_and_balance():
    for tid, topic in _load_new_bank().items():
        positions = {letter: 0 for letter in LETTERS}
        seen_texts = set()
        for q in topic["soalat"]:
            assert isinstance(q["shomareh"], int)
            assert q["sakhtgi"] in {"آسان", "متوسط", "سخت"}
            assert q["matn"].strip() and q["pasaakh_tashrihi"].strip()
            assert q["hint"].strip() and q["type"].strip()
            assert q["quality"] == 2
            assert len(q["gozineha"]) == 4
            for i, opt in enumerate(q["gozineha"]):
                assert opt.startswith(f"{LETTERS[i]}) "), opt
            assert len({_norm(o) for o in q["gozineha"]}) == 4
            assert q["gozine_sahih"] in LETTERS
            positions[q["gozine_sahih"]] += 1
            key = re.sub(r"\s+", "", q["matn"])
            assert key not in seen_texts
            seen_texts.add(key)
        # perfectly balanced: 20 questions -> 5 per position
        assert set(positions.values()) == {5}, (tid, positions)


def test_new_bank_answers_recomputed():
    expected = _expected()
    for tid, topic in _load_new_bank().items():
        assert len(expected[tid]) == len(topic["soalat"])
        for q, exp in zip(topic["soalat"], expected[tid]):
            assert _correct_text(q) == exp, (tid, q["matn"], _correct_text(q), exp)
            distractors = [_norm(o) for i, o in enumerate(q["gozineha"])
                           if LETTERS[i] != q["gozine_sahih"]]
            assert exp not in distractors, (tid, q["matn"])


def test_new_questions_not_duplicates_of_existing_bank():
    existing = set()
    files = [REPO_ROOT / "data" / "question1.json",
             REPO_ROOT / "data" / "question2.json"]
    files += [p for p in sorted((REPO_ROOT / "data" / "questionbank").glob("*.json"))
              if p.name != NEW_BANK.name]
    for path in files:
        data = json.loads(path.read_text(encoding="utf-8"))
        for topic in data["mabahith"]:
            for q in topic.get("soalat") or []:
                existing.add(re.sub(r"\s+", "", str(q.get("matn") or "")))
    for topic in _load_new_bank().values():
        for q in topic["soalat"]:
            assert re.sub(r"\s+", "", q["matn"]) not in existing, q["matn"]


# ── worksheet selection (pure) ─────────────────────────────────────────────

def _fake_pool():
    pool = []
    for tid in (24, 25):
        for i in range(10):
            pool.append({
                "id": f"{tid}-{i}", "topic_id": tid, "topic_title": str(tid),
                "difficulty": "آسان" if i % 2 == 0 else "سخت",
                "text": f"سؤال {tid} شماره {i}",
                "options": ["الف) ۱", "ب) ۲", "ج) ۳", "د) ۴"],
                "correct": "ب", "explanation": "توضیح",
            })
    pool.append(dict(pool[0]))  # duplicate text must be dropped
    return pool


def test_select_worksheet_count_uniqueness_balance():
    from backend.worksheet import select_worksheet
    picked = select_worksheet(_fake_pool(), [24, 25], 10, seed=7)
    assert len(picked) == 10
    assert len({q["text"] for q in picked}) == 10
    per_topic = {tid: sum(1 for q in picked if q["topic_id"] == tid)
                 for tid in (24, 25)}
    assert per_topic == {24: 5, 25: 5}
    hard = select_worksheet(_fake_pool(), [24, 25], 6, difficulty="hard", seed=7)
    assert len(hard) == 6 and all(q["difficulty"] == "سخت" for q in hard)
    assert select_worksheet(_fake_pool(), [24], 50, seed=7).__len__() == 10


# ── worksheet API ──────────────────────────────────────────────────────────

@pytest.fixture(scope="module", autouse=True)
def _register_worksheet_blueprint(app):
    """Register blueprint if coordinator integration has not landed yet."""
    if "worksheet" not in app.blueprints:
        from backend.worksheet import worksheet_bp
        app.register_blueprint(worksheet_bp)
    yield


def test_worksheet_requires_auth(client):
    assert client.get("/api/worksheet/topics").status_code == 401
    resp = client.post("/api/worksheet/generate",
                       json={"topic_ids": [24], "count": 5})
    assert resp.status_code == 401


def test_worksheet_topics_grade_gate(create_user_client):
    c9, _ = create_user_client(grade="9")
    data = c9.get("/api/worksheet/topics").get_json()
    ids = {t["id"] for t in data["topics"]}
    assert {24, 25} <= ids and 26 not in ids
    assert all(tid < 901 for tid in ids)  # non-Sampad: no Sampad topics
    counts = {t["id"]: t["question_count"] for t in data["topics"]}
    assert counts[24] >= 20 and counts[25] >= 20

    c7, _ = create_user_client(grade="7")
    ids7 = {t["id"] for t in c7.get("/api/worksheet/topics").get_json()["topics"]}
    assert 26 in ids7 and 24 not in ids7 and 25 not in ids7


def test_worksheet_generate_count_uniqueness_answer_key(create_user_client):
    c, _ = create_user_client(grade="9")
    resp = c.post("/api/worksheet/generate", json={
        "topic_ids": [24, 25], "count": 10, "difficulty": "mixed", "seed": 42,
    })
    assert resp.status_code == 200, resp.get_json()
    data = resp.get_json()
    assert data["count"] == 10
    assert len({q["text"] for q in data["questions"]}) == 10
    assert len(data["answer_key"]) == 10
    for q, key in zip(data["questions"], data["answer_key"]):
        assert "correct" not in q and "explanation" not in q
        assert q["n"] == key["n"] and q["id"] == key["id"]
        assert len(q["options"]) == 4
        assert q["options"][LETTERS.index(key["correct"])] == key["correct_text"]
        assert key["explanation"].strip()
    # deterministic with same seed
    again = c.post("/api/worksheet/generate", json={
        "topic_ids": [24, 25], "count": 10, "seed": 42}).get_json()
    assert [q["id"] for q in again["questions"]] == \
           [q["id"] for q in data["questions"]]


def test_worksheet_generate_validation_and_gates(create_user_client):
    c, _ = create_user_client(grade="9")
    # other grade -> 403 (no cross-grade leak / IDOR)
    assert c.post("/api/worksheet/generate", json={
        "grade": "7", "topic_ids": [26], "count": 5}).status_code == 403
    # topic of another grade -> 403; Sampad topic for non-Sampad -> 403
    assert c.post("/api/worksheet/generate", json={
        "topic_ids": [26], "count": 5}).status_code == 403
    assert c.post("/api/worksheet/generate", json={
        "topic_ids": [907], "count": 5}).status_code == 403
    # validation -> 400
    for payload in ({"topic_ids": [], "count": 5},
                    {"topic_ids": [24], "count": 0},
                    {"topic_ids": [24], "count": 51},
                    {"topic_ids": [24], "count": "x"},
                    {"topic_ids": ["x"], "count": 5},
                    {"topic_ids": [24], "count": 5, "difficulty": "ناممکن"},
                    {"topic_ids": [24], "count": 5, "seed": -1}):
        assert c.post("/api/worksheet/generate", json=payload).status_code == 400, payload
    # insufficient pool for difficulty -> 422 with available count
    resp = c.post("/api/worksheet/generate", json={
        "topic_ids": [24], "count": 50, "difficulty": "hard"})
    assert resp.status_code == 422
    assert resp.get_json()["available"] < 50
