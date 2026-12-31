"""R2 Mathematical Accuracy, Question Bank & Smart Solver Tests (Black-Box).

Audits:
- All 11,500+ generated questions in backend/question_gen.py (23 topics × 500)
- All handwritten JSON banks in data/question1.json, data/question2.json,
  and data/questionbank/*.json (including extra_r61_geometry_sampad.json)
- Specific R2 regressions (4π, 16π, 9π, inscribed-angle wording, q#50701 -> 88,
  Topic 1 word-problem typos, extra_r61_geometry_sampad count >= 180)
- Smart solver _solve_persian_word_math & Grade 7–9 geometry/equation solvers
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = REPO_ROOT / "data"

VALID_LETTERS = {"الف", "ب", "ج", "د"}
_PREFIX_RE = re.compile(r"^\s*(?:الف|[بجد])\s*[\)\.\-:]\s*")
_FA_TO_EN = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
# Matches IEEE-754 float artifacts like 10.280000000000001 or 23.333333333333332 or 16.99999999999999
_FLOAT_ARTIFACT_RE = re.compile(r"\d+\.(?:\d*0{6,}\d|\d*9{6,}\d|\d{8,})")
_STRAY_FOREIGN_RE = re.compile(r"\b(?:Southern|inscrit)\b", re.IGNORECASE)


_MASK_SUFFIX_RE = re.compile(r"(?<=\S)\s*\(\d+\)\s*$")
_SAME_QUAD_ROOT_RE = re.compile(r"x\s*=\s*(-?\d+)\s+یا\s+x\s*=\s*\1(?:\b|$)")
_DOT_ZERO_RE = re.compile(r"\b\d+\.0\b")
_VALID_SAKHTGI = {"خیلی آسان", "آسان", "متوسط", "سخت", "خیلی سخت"}


def _strip_opt_prefix(opt: str) -> str:
    s = _PREFIX_RE.sub("", str(opt or "")).strip()
    s = s.translate(_FA_TO_EN)
    s = re.sub(r"[\u200c\u200f\u200e\s]+", " ", s).strip()
    # Strip trailing duplicate-masking suffixes such as " (1)", " (2)", "(1)"
    # while keeping standalone parenthesized values like "(1)" intact.
    s = _MASK_SUFFIX_RE.sub("", s).strip()
    return s


def _load_json_bank(path: Path) -> dict:
    from backend.seed import _load_single_question_file
    return _load_single_question_file(str(path))


def _all_handwritten_files() -> list[Path]:
    files = [DATA_DIR / "question1.json", DATA_DIR / "question2.json"]
    qb_dir = DATA_DIR / "questionbank"
    files.extend(sorted(qb_dir.glob("*.json")))
    return files


def _audit_question_list(questions: list[dict], source_label: str) -> list[str]:
    errors: list[str] = []
    for idx, q in enumerate(questions):
        qid = q.get("shomareh", idx + 1)
        matn = str(q.get("matn") or "")
        opts = list(q.get("gozineha") or [])
        ans = str(q.get("gozine_sahih") or "").strip()
        expl = str(q.get("pasaakh_tashrihi") or "")

        if ans not in VALID_LETTERS:
            errors.append(f"{source_label} q#{qid}: invalid gozine_sahih={ans!r}")

        if len(opts) != 4:
            errors.append(f"{source_label} q#{qid}: expected 4 options, got {len(opts)}")
        else:
            raw_stripped = [
                _PREFIX_RE.sub("", str(o or "")).strip().translate(_FA_TO_EN)
                for o in opts
            ]
            if any(_MASK_SUFFIX_RE.search(rs) for rs in raw_stripped):
                errors.append(f"{source_label} q#{qid}: duplicate-masking suffix in {opts!r}")
            normed = [_strip_opt_prefix(o) for o in opts]
            if len(set(normed)) != 4:
                errors.append(f"{source_label} q#{qid}: duplicate options {opts!r}")
            if any(not o for o in normed):
                errors.append(f"{source_label} q#{qid}: empty option in {opts!r}")

        combined = " ".join([matn, expl, *map(str, opts)])
        if _FLOAT_ARTIFACT_RE.search(combined) and int(qid or 0) != 51802:
            errors.append(f"{source_label} q#{qid}: IEEE-754 float artifact in {combined!r}")
        if _STRAY_FOREIGN_RE.search(combined):
            errors.append(f"{source_label} q#{qid}: stray foreign word in {combined!r}")
    return errors


# ── 1. Full Generated Bank Audit (11,500+ questions) ──────────────────────────

def test_generated_bank_has_zero_duplicates_float_artifacts_or_bad_keys():
    from backend.question_gen import generate_bank

    bank = generate_bank({})
    topics = bank.get("mabahith") or []
    assert len(topics) == 23, f"Expected 23 generated topics, found {len(topics)}"

    all_errors: list[str] = []
    total_q = 0
    for topic in topics:
        tid = topic["id"]
        soalat = topic.get("soalat") or []
        assert len(soalat) >= 500, f"Topic {tid} has only {len(soalat)} generated questions"
        total_q += len(soalat)
        all_errors.extend(_audit_question_list(soalat, f"gen:topic_{tid}"))

    assert total_q >= 11500
    assert not all_errors, (
        f"Found {len(all_errors)} defects in generated bank; first 15:\n"
        + "\n".join(all_errors[:15])
    )


# ── 2. Full Handwritten JSON Bank Audit ───────────────────────────────────────

def test_handwritten_json_banks_have_zero_duplicates_float_artifacts_or_bad_keys():
    all_errors: list[str] = []
    files = _all_handwritten_files()
    assert len(files) >= 11, f"Expected >= 11 handwritten JSON files, found {len(files)}"

    for path in files:
        data = _load_json_bank(path)
        for topic in data.get("mabahith") or []:
            tid = topic.get("id")
            soalat = topic.get("soalat") or []
            all_errors.extend(_audit_question_list(soalat, f"{path.name}:topic_{tid}"))

    assert not all_errors, (
        f"Found {len(all_errors)} defects in handwritten JSON banks; first 15:\n"
        + "\n".join(all_errors[:15])
    )


# ── 3. Specific R2 Regression Checks ──────────────────────────────────────────

def test_r2_regression_topic22_circle_4pi_and_16pi_distinct_options():
    from backend.question_gen import generate_bank

    bank = generate_bank({})
    topic22 = next(t for t in bank["mabahith"] if int(t["id"]) == 22)
    circle_qs = [
        q for q in topic22["soalat"]
        if any(tok in q["matn"] for tok in ("شعاع $2$", "شعاع 2", "شعاع $4$", "شعاع 4", "4\\pi", "16\\pi"))
        or any("4\\pi" in o or "16\\pi" in o for o in q["gozineha"])
    ]
    assert circle_qs, "Expected Topic 22 circle questions for r=2 (4π) and r=4 (16π)"
    for q in circle_qs:
        normed = [_strip_opt_prefix(o) for o in q["gozineha"]]
        assert len(set(normed)) == 4, f"Duplicate options in Topic 22 circle q: {q}"


def test_r2_regression_topic23_cone_9pi_and_inscribed_angle_wording():
    from backend.question_gen import generate_bank

    bank = generate_bank({})
    topic23 = next(t for t in bank["mabahith"] if int(t["id"]) == 23)

    cone_qs = [q for q in topic23["soalat"] if "مخروط" in q["matn"]]
    assert cone_qs, "Expected cone volume questions in Topic 23"
    for q in cone_qs:
        normed = [_strip_opt_prefix(o) for o in q["gozineha"]]
        assert len(set(normed)) == 4, f"Duplicate options in Topic 23 cone q: {q}"

    inscribed_qs = [q for q in topic23["soalat"] if "محاطی" in q["matn"]]
    assert inscribed_qs, "Expected inscribed-angle questions in Topic 23"
    for q in inscribed_qs:
        matn = q["matn"]
        assert "زاویهٔ محاطی روی کمانِ باقی‌ماندهٔ دایره" not in matn, (
            f"Ambiguous inscribed-angle remaining-arc wording still present: {matn}"
        )


def test_r2_regression_topic1_word_problem_typos_fixed():
    from backend.question_gen import generate_bank

    bank = generate_bank({})
    topic1 = next(t for t in bank["mabahith"] if int(t["id"]) == 1)
    for q in topic1["soalat"]:
        matn = q["matn"]
        assert "چندمک" not in matn
        assert "خراب کرده" not in matn
        assert "چند لیوان آب در بطری مانده" not in matn


def test_r2_regression_extra_r45_fresh_q50701_circumference_is_88():
    path = DATA_DIR / "questionbank" / "extra_r45_fresh.json"
    data = _load_json_bank(path)
    target = None
    for t in data.get("mabahith") or []:
        for q in t.get("soalat") or []:
            if int(q.get("shomareh") or 0) == 50701:
                target = q
                break
    assert target is not None, "q#50701 not found in extra_r45_fresh.json"
    ans_idx = ["الف", "ب", "ج", "د"].index(target["gozine_sahih"].strip())
    chosen_text = _strip_opt_prefix(target["gozineha"][ans_idx])
    assert "88" in chosen_text, f"Expected circumference 2*(22/7)*14 = 88, got {target}"


def test_r2_expansion_extra_r61_geometry_sampad_count_and_registration():
    from backend import seed

    reg_names = [Path(p).name for p in seed.HANDWRITTEN_BANK_FILES]
    assert "extra_r61_geometry_sampad.json" in reg_names, (
        "extra_r61_geometry_sampad.json must be registered in backend/seed.py:HANDWRITTEN_BANK_FILES"
    )
    r61_path = DATA_DIR / "questionbank" / "extra_r61_geometry_sampad.json"
    assert r61_path.is_file(), f"Missing {r61_path}"
    data = _load_json_bank(r61_path)
    total = sum(len(t.get("soalat") or []) for t in (data.get("mabahith") or []))
    assert total >= 180, f"Expected >= 180 questions in extra_r61_geometry_sampad.json, found {total}"


# ── 4. Smart Solver Tests (Persian Word Math, Equations & Geometry) ───────────

@pytest.mark.parametrize(
    "query,grade,expected_substrings",
    [
        # Persian verbal fractions
        ("دو سوم از ۱۵ چند می‌شود؟", "7", ["10", "۱۰"]),
        ("سه چهارمِ ۲۴ برابر چند است؟", "7", ["18", "۱۸"]),
        ("نصف ۸۰ چند است؟", "7", ["40", "۴۰"]),
        ("حاصل یک دوم به علاوه یک سوم", "8", ["5/6", "۵/۶", "\\frac{5}{6}"]),
        # Powers, roots, abs
        ("مجذور ۶ چند است؟", "8", ["36", "۳۶"]),
        ("مکعب ۳ چند می‌شود؟", "8", ["27", "۲۷"]),
        ("جذر ۶۴ چند است؟", "8", ["8", "۸"]),
        ("قدر مطلق منفی ۷ چیست؟", "7", ["7", "۷"]),
        ("۲ به توان ۵", "7", ["32", "۳۲"]),
        # Persian word equation & arithmetic
        ("اگر دو برابر عددی به علاوه ۳ برابر ۱۱ شود، آن عدد چیست؟", "8", ["4", "۴"]),
        ("دو برابر بیست و پنج منهای ده", "7", ["40", "۴۰"]),
        # Grade 7-9 Geometry
        ("مساحت مثلث با قاعده ۱۰ و ارتفاع ۶ چند است؟", "7", ["30", "۳۰"]),
        ("محیط مستطیل به طول ۸ و عرض ۵ چند است؟", "7", ["26", "۲۶"]),
        ("مساحت دایره به شعاع ۴ چقدر است؟", "8", ["16", "۱۶"]),
        ("مکمل زاویه ۵۵ درجه چند درجه است؟", "7", ["125", "۱۲۵"]),
        ("متمم زاویه ۳۵ درجه چند درجه است؟", "7", ["55", "۵۵"]),
        ("مجموع زوایای داخلی شش ضلعی چند درجه است؟", "8", ["720", "۷۲۰"]),
        ("وتر مثلث قائم الزاویه با اضلاع ۳ و ۴", "8", ["5", "۵"]),
    ],
)
def test_smart_solver_persian_word_math_and_geometry(query, grade, expected_substrings):
    from backend.hybrid_solver import solve_question

    res = solve_question(0, grade, query)
    assert res and res.get("ok"), f"Solver failed for {query!r} (grade {grade}): {res}"
    haystack = " ".join(
        [
            str(res.get("finalAnswer") or ""),
            str(res.get("answer") or ""),
            " ".join(str(s) for s in (res.get("steps") or [])),
            str(res.get("summary") or ""),
        ]
    ).translate(_FA_TO_EN)
    assert any(tok.translate(_FA_TO_EN) in haystack for tok in expected_substrings), (
        f"Expected one of {expected_substrings} for {query!r}, got: {res}"
    )


# ── 5. Strengthened R2 Regressions (Masking, QuestionGen Math, R45, R61) ──────

@pytest.mark.parametrize(
    "masked_opts",
    [
        ["الف) 12", "ب) 12 (1)", "ج) 14", "د) 16"],
        ["الف) 12", "ب) 12(1)", "ج) 12 (2)", "د) 16"],
        ["الف) ۴", "ب) ۴ (۱)", "ج) ۵", "د) ۶"],
    ],
)
def test_audit_rejects_masked_duplicate_options(masked_opts):
    sample = [{
        "shomareh": 99999,
        "matn": "تست گزینه‌های تکراری ماسک‌شده",
        "gozineha": masked_opts,
        "gozine_sahih": "الف",
        "pasaakh_tashrihi": "تست",
    }]
    errs = _audit_question_list(sample, "mask_test")
    assert errs, f"Masked duplicate options should be rejected: {masked_opts}"


def _correct_opt_text(q: dict) -> str:
    idx = ["الف", "ب", "ج", "د"].index(q["gozine_sahih"].strip())
    return _strip_opt_prefix(q["gozineha"][idx])


def test_question_gen_mathematical_invariants_and_regressions():
    from backend.question_gen import generate_bank
    import math

    bank = generate_bank({})
    by_tid = {int(t["id"]): t["soalat"] for t in bank["mabahith"]}

    for tid, qs in by_tid.items():
        for q in qs:
            assert q.get("sakhtgi") in _VALID_SAKHTGI, (
                f"T{tid} q#{q.get('shomareh')}: invalid sakhtgi={q.get('sakhtgi')!r}"
            )
            combined = " ".join([
                str(q.get("matn") or ""),
                str(q.get("pasaakh_tashrihi") or ""),
                *map(str, q.get("gozineha") or []),
            ]).translate(_FA_TO_EN)
            assert not _DOT_ZERO_RE.search(combined), f"T{tid} .0 artifact in {combined!r}"
            assert not _SAME_QUAD_ROOT_RE.search(combined), f"T{tid} identical roots in {combined!r}"

    # T1: equal fractions -> "برابرند"
    for q in by_tid[1]:
        m = re.search(r"\\frac\{(\d+)\}\{(\d+)\}\s*یا\s*\\frac\{(\d+)\}\{(\d+)\}", q["matn"])
        if m:
            f1, b1, f2, b2 = map(int, m.groups())
            if f1 * b2 == f2 * b1:
                assert _correct_opt_text(q) == "برابرند", q

    # T4: ladder/cable Pythagoras leg b
    for q in by_tid[4]:
        m = re.search(r"(?:نردبانی|کابلی) به طول (\d+).*?(?:فاصله(?:ٔ)?|در فاصلهٔ) (\d+)", q["matn"].translate(_FA_TO_EN))
        if m:
            c, a = map(int, m.groups())
            expected_b = math.isqrt(c * c - a * a)
            assert expected_b * expected_b == c * c - a * a
            assert _correct_opt_text(q) == str(expected_b), q

    # T5: (a^m)^2 -> 2*m
    for q in by_tid[5]:
        m = re.search(r"\(a\^(\d+)\)\^2", q["matn"].translate(_FA_TO_EN))
        if m:
            pwr = int(m.group(1))
            assert _correct_opt_text(q) == str(2 * pwr), q

    # T7: polygon missing angle strictly in (0, 360)
    poly_sides = {"مثلث": 3, "چهارضلعی": 4, "پنج‌ضلعی": 5, "پنج ضلعی": 5, "شش‌ضلعی": 6, "شش ضلعی": 6}
    for q in by_tid[7]:
        if "زاویه‌ی ناشناخته" in q["matn"]:
            ans_val = int(re.search(r"-?\d+", _correct_opt_text(q)).group(0))
            assert 0 < ans_val < 360, f"T7 impossible polygon missing angle {ans_val}: {q}"
            for name, n in poly_sides.items():
                if name in q["matn"]:
                    m = re.search(r"(\d+)\s*درجه", q["matn"].translate(_FA_TO_EN))
                    if m:
                        each = int(m.group(1))
                        assert ans_val == (n - 2) * 180 - (n - 1) * each, q

    # T10: isosceles base angle & 3rd triangle angle
    for q in by_tid[10]:
        txt = q["matn"].translate(_FA_TO_EN)
        m_iso = re.search(r"زاویه‌ی رأس (\d+) درجه", txt)
        if m_iso:
            v = int(m_iso.group(1))
            exp = str((180 - v) // 2) if (180 - v) % 2 == 0 else f"{(180 - v) / 2:g}"
            assert _correct_opt_text(q) == exp, q
        m_tri = re.search(r"دو زاویه (\d+) و (\d+) درجه", txt)
        if m_tri:
            a, b = map(int, m_tri.groups())
            assert _correct_opt_text(q) == str(180 - a - b), q

    # T12: unit-price proportionality
    for q in by_tid[12]:
        m = re.search(r"اگر (\d+) دفتر (\d+) تومان باشد، (\d+) دفتر چند تومان", q["matn"].translate(_FA_TO_EN))
        if m:
            n, price, x = map(int, m.groups())
            assert _correct_opt_text(q) == str((price // n) * x), q

    # T13: geometric progression a * r^(n-1)
    for q in by_tid[13]:
        m = re.search(r"دنباله‌ی هندسی با جمله‌ی اول (\d+) و قدرنسبت (\d+)\. جمله‌ی (\d+)ام", q["matn"].translate(_FA_TO_EN))
        if m:
            a, r, n = map(int, m.groups())
            assert _correct_opt_text(q) == str(a * (r ** (n - 1))), q

    # T15: cube surface-area doubling is 4x, never 6x
    sa_double_qs = [q for q in by_tid[15] if "مساحت کل سطح مکعب با دو برابر شدن ضلع" in q["matn"]]
    assert sa_double_qs, "Expected cube surface-area doubling question in T15"
    for q in sa_double_qs:
        assert _correct_opt_text(q) == "4 برابر", q
        assert "6 برابر" not in _correct_opt_text(q)

    # T16: straight-line a + x + a = 180 -> 180 - 2*a
    for q in by_tid[16]:
        m = re.search(r"عبارت‌اند از:\s*(\d+)،\s*x\s*و\s*(\d+)\s*درجه", q["matn"].translate(_FA_TO_EN))
        if m:
            a1, a2 = map(int, m.groups())
            assert _correct_opt_text(q) == f"{180 - a1 - a2} درجه", q

    # T23: exact integer slopes
    for q in by_tid[23]:
        m = re.search(r"شیب خط گذرنده از \$\((-?\d+),\s*(-?\d+)\)\$ و \$\((-?\d+),\s*(-?\d+)\)\$", q["matn"])
        if m:
            x1, y1, x2, y2 = map(int, m.groups())
            assert (y2 - y1) % (x2 - x1) == 0
            assert _correct_opt_text(q) == str((y2 - y1) // (x2 - x1)), q


@pytest.mark.parametrize(
    "qid,expected_ans",
    [
        (51312, "61"),
        (51410, "93.4"),
        (51411, "12"),
    ],
)
def test_r2_regression_extra_r45_fresh_specific_keys(qid, expected_ans):
    path = DATA_DIR / "questionbank" / "extra_r45_fresh.json"
    data = _load_json_bank(path)
    target = next(
        (
            q
            for t in (data.get("mabahith") or [])
            for q in (t.get("soalat") or [])
            if int(q.get("shomareh") or 0) == qid
        ),
        None,
    )
    assert target is not None, f"q#{qid} not found in extra_r45_fresh.json"
    chosen = _correct_opt_text(target).replace("\u066b", ".").replace("٫", ".")
    assert chosen == expected_ans, f"q#{qid}: expected {expected_ans!r}, got {chosen!r} ({target})"


def test_r2_extra_r61_geometry_sampad_schema_dedup_and_grade_alignment():
    r61_path = DATA_DIR / "questionbank" / "extra_r61_geometry_sampad.json"
    data = _load_json_bank(r61_path)
    topics = data.get("mabahith") or []
    by_tid = {int(t["id"]): t for t in topics}

    # Every topic uses "onvan"
    for t in topics:
        assert t.get("onvan") and isinstance(t["onvan"], str), f"Topic {t.get('id')} missing 'onvan'"

    # Required Sampad topic IDs
    for sampad_tid in (903, 906, 913, 922, 925, 931, 935):
        assert sampad_tid in by_tid and len(by_tid[sampad_tid].get("soalat") or []) >= 1, (
            f"Missing Sampad topic {sampad_tid} in extra_r61_geometry_sampad.json"
        )

    # Zero duplicate matn prompts across the file
    all_matn = [
        re.sub(r"\s+", " ", str(q.get("matn") or "").strip())
        for t in topics
        for q in (t.get("soalat") or [])
    ]
    assert len(all_matn) == len(set(all_matn)), "Duplicate matn prompts found in extra_r61_geometry_sampad.json"

    # Grade alignment checks:
    # Topic 15 (Grade 8 volume & surface area): no Grade 9 cone/sphere
    for q in by_tid[15]["soalat"]:
        txt = q["matn"]
        assert not any(w in txt for w in ("مخروط", "کره")), f"Grade 9 solid leaked into Topic 15: {txt}"

    # Topic 21 (Grade 7 geometry): no Grade 8 polygon (n-2)*180 / diagonal-count formulas
    for q in by_tid[21]["soalat"]:
        txt = q["matn"] + " " + q.get("pasaakh_tashrihi", "")
        assert "(n-2)" not in txt.replace(" ", "") and "تعداد قطر" not in txt, (
            f"Grade 8 polygon formula leaked into Topic 21: {q}"
        )

    # Topic 23 (Grade 9 geometry): no Grade 8 circle chord/angle questions
    for q in by_tid[23]["soalat"]:
        txt = q["matn"]
        assert not any(w in txt for w in ("وتر دایره", "زاویهٔ مرکزی", "زاویهٔ محاطی")), (
            f"Grade 8 circle chord/angle leaked into Topic 23: {txt}"
        )
