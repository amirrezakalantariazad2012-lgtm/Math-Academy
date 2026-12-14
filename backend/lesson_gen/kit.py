"""
کیت ساخت درسنامه — نسخه ۱.۰
==============================
Shared DSL for the deterministic lesson generator (round 3: 500 lessons/grade).

Skill-pack contract (used by skills_g7.py / skills_g8.py / skills_g9.py):
    SKILLS = [
        {
            "key": "g7-int-warm",              # unique skill key
            "icon": "❄️",
            "topic": 1,                         # quiz topic id (1..20) for Elo mapping
            "titles": ["عنوان ۱", "عنوان ۲", ...],   # >= 3 fun variants (auto-numbered)
            "theory": [ {"icon","title","body"}, ... ],  # >= 12 items (5 shown per lesson)
            "example": lambda lv, rng: {"q","steps":[{"text"},...],"answer"},
            "exercises": lambda lv, rng: [ 6 exercise dicts ],
        },
        ...
    ]

Exercise builders (always schema-valid or they raise ValueError):
    mcq(rng, q, correct, wrongs, explain, mis, diff)
    tf(rng, q, truth, explain, mis, diff)
    inp(rng, q, answer, accept, explain, mis, diff)
    order(rng, q, items, explain, mis, diff)      # items in CORRECT order
    steps(rng, q, [(prompt, options4, correct_idx, explain), ...], mis, diff)

Helpers:
    fa(n), fmt(x), fd(a,b) latex fraction, num_d(rng, v), diff_of(lv), xp_of(lv, lvmax)
    kind_of(lv, lvmax), rnd(*seed), gcd2, lcm2, simp, pick, ch
Determinism: every exercise/theory must only depend on (lv, rng) — rng is seeded
per lesson by build.py, so banks are hash-stable like question_gen v3.
"""
from __future__ import annotations

import math
import re
import random

LETTERS = ("الف", "ب", "ج", "د")

# ----------------------------------------------------------------------------
# formatting helpers
# ----------------------------------------------------------------------------

def fa(n) -> str:
    """Latin digits (KaTeX-friendly) for numbers inside $...$ blocks."""
    return str(n)


def fw(n) -> str:
    """Persian (Farsi) digits for prose text."""
    return str(n).translate(str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹"))


def fmt(x) -> str:
    """Clean number: 4.0 -> '4' , 0.50 -> '0.5'."""
    if isinstance(x, float):
        if abs(x - round(x)) < 1e-9:
            return str(int(round(x)))
        return f"{x:.4f}".rstrip("0").rstrip(".")
    return str(x)


def fd(a, b) -> str:
    """LaTeX fraction, collapses to plain integer when b == 1."""
    a, b = int(a), int(b)
    if b == 1:
        return str(a)
    if a < 0:
        return f"$-\\frac{{{abs(a)}}}{{{b}}}$"
    return f"$\\frac{{{a}}}{{{b}}}$"


def gcd2(a: int, b: int) -> int:
    return math.gcd(abs(int(a)), abs(int(b)))


def lcm2(a: int, b: int) -> int:
    return abs(int(a) * int(b)) // gcd2(a, b)


def simp(a: int, b: int) -> tuple[int, int]:
    """Simplify fraction a/b (b != 0); sign carried by numerator."""
    g = gcd2(a, b) or 1
    a, b = int(a) // g, int(b) // g
    if b < 0:
        a, b = -a, -b
    return a, b


def pick(rng: random.Random, seq):
    return rng.choice(list(seq))


def ch(rng: random.Random, seq):
    """Alias of pick for readability in skill packs."""
    return rng.choice(list(seq))


def num_d(rng: random.Random, value, spread: int | None = None) -> list[str]:
    """3 unique numeric distractors as clean strings (negatives/floats ok)."""
    v = value
    out: list[str] = []
    seen = {fmt(v)}
    step = spread or max(2, int(abs(float(v)) ** 0.5) + 1)
    tries = 0
    while len(out) < 3 and tries < 80:
        tries += 1
        mode = rng.choice(["p1", "m1", "p2", "m2", "dup", "neg"])
        cand = None
        if mode == "p1":
            cand = v + rng.randint(1, max(1, step))
        elif mode == "m1":
            cand = v - rng.randint(1, max(1, step))
        elif mode == "p2":
            cand = v + 2 * rng.randint(1, max(1, step))
        elif mode == "m2":
            cand = v - 2 * rng.randint(1, max(1, step))
        elif mode == "dup":
            cand = v * 2 if abs(float(v)) < 200 else v + rng.randint(1, 5)
        else:
            cand = -v if abs(float(v)) > 1 else v + 3
        if cand is None or (isinstance(v, float) is False and isinstance(cand, float)):
            cand = int(cand)
        if fmt(cand) not in seen:
            out.append(fmt(cand))
            seen.add(fmt(cand))
    fill = 1
    while len(out) < 3:
        cand = v + fill * (step + 3) + rng.randint(1, 7)
        if fmt(cand) not in seen:
            out.append(fmt(cand))
            seen.add(fmt(cand))
        fill += 1
    return out[:3]


def diff_of(lv: int) -> str:
    if lv <= 3:
        return "ساده"
    if lv <= 6:
        return "متوسط"
    return "سخت"


def uniq3(correct, candidates) -> list[str]:
    """First 3 unique candidates != correct (string compare). Raise if not enough.
    Use for text/LaTeX option lists where auto-fill is impossible."""
    c = str(correct)
    out, seen = [], {c}
    for cand in list(candidates):
        s = str(cand)
        if s not in seen:
            seen.add(s)
            out.append(s)
        if len(out) == 3:
            return out
    raise ValueError(f"uniq3: only {len(out)} unique for {c!r}: {candidates!r}")


_NUM_RE = re.compile(r"^\$(-?\d+(?:\.\d+)?)\$$")
_FRAC_RE = re.compile(r"^\$\\frac\{(-?\d+)\}\{(\d+)\}\$$")


def _frac_of(correct):
    """(p, q) if correct is a LaTeX '$\\frac{p}{q}$' string, else None."""
    m = _FRAC_RE.match(str(correct))
    if m:
        return int(m.group(1)), int(m.group(2))
    return None


def _num_of(correct):
    """Numeric value of correct (int/float or LaTeX '$n$'), else None."""
    if isinstance(correct, bool):
        return None
    if isinstance(correct, (int, float)):
        return correct
    m = _NUM_RE.match(str(correct))
    if m:
        f = float(m.group(1))
        return int(f) if f == int(f) else f
    return None


def _wrap(v) -> str:
    return f"${fmt(v)}$"


def o4(rng: random.Random, correct, candidates) -> tuple[list, int]:
    """Build 4 UNIQUE options (correct + 3 distractors), shuffled.
    Returns (options, correct_index). Numeric or '$n$'-style correct auto-fills
    fallbacks. Raises ValueError if impossible — fail fast at build time."""
    c = fmt(correct) if isinstance(correct, (int, float)) else str(correct)
    seen, opts = {c}, [c]
    for cand in list(candidates):
        s = fmt(cand) if isinstance(cand, (int, float)) else str(cand)
        if s not in seen:
            seen.add(s)
            opts.append(s)
        if len(opts) == 4:
            break
    val = _num_of(correct)
    if len(opts) < 4 and val is not None:
        i = 1
        while len(opts) < 4 and i < 80:
            for cand in (val + i, val - i, val * 2 + i, -val - i):
                s = fmt(cand) if not isinstance(correct, str) else _wrap(cand)
                if s not in seen:
                    seen.add(s)
                    opts.append(s)
                if len(opts) == 4:
                    break
            i += 1
    fr = _frac_of(correct) if len(opts) < 4 else None
    if fr is not None:
        p, q = fr
        i = 1
        while len(opts) < 4 and i < 40:
            for cand in ((p + i, q), (p - i, q), (p, q + i), (p + i, q + i)):
                if cand[1] >= 1:
                    s = f"$\\frac{{{cand[0]}}}{{{cand[1]}}}$"
                    if s not in seen:
                        seen.add(s)
                        opts.append(s)
                    if len(opts) == 4:
                        break
            i += 1
    if len(opts) < 4:
        raise ValueError(f"o4: cannot build 4 unique options for {c!r}")
    rng.shuffle(opts)
    return opts, opts.index(c)


def xp_of(lv: int, lvmax: int) -> int:
    if lv == lvmax:
        return 40          # boss lesson
    return min(38, 14 + 2 * lv)


# lesson kind rotation (Duolingo flavor)
KINDS = ("آموزش", "تمرین", "کاربرد زندگی", "تمرین", "مرور", "تمرین", "کاربرد زندگی", "مرور", "چالش قهرمانی")


def kind_of(lv: int, lvmax: int) -> str:
    if lv == lvmax:
        return "چالش قهرمانی"
    return KINDS[(lv - 1) % len(KINDS)]


def rnd(*seed) -> random.Random:
    return random.Random("::".join(str(s) for s in seed))


# ----------------------------------------------------------------------------
# misconception ids (must exist in backend/error_diagnosis.py)
# ----------------------------------------------------------------------------
MIS_OK = {
    "int-order", "int-sign", "op-order", "dec-place",
    "frac-common-denom", "frac-divide-invert", "frac-mult-vs-add", "frac-simplify",
    "exp-add", "exp-negative", "exp-power", "root-meaning",
    "alg-like-terms", "alg-identity", "alg-distribute-sign", "alg-equation-balance",
    "pct-meaning", "percent", "wp-model", "wp-unit",
    "geo-angle-sum", "geo-circle-angle", "geo-congruence", "geo-parallel",
    "geo-poly-area", "pyth-apply", "pyth-hyp", "sim-ratio",
    "stat-mean", "prob-space", "coord-order", "vec-dir", "func-linear", "misc",
}


def _check_mis(mis: str) -> str:
    if mis not in MIS_OK:
        raise ValueError(f"unknown misconception id: {mis!r}")
    return mis


# ----------------------------------------------------------------------------
# exercise builders — raise ValueError on bad input (fail fast at build time)
# ----------------------------------------------------------------------------

def mcq(rng: random.Random, q: str, correct, wrongs, explain: str,
        mis: str = "misc", diff: str = "متوسط") -> dict:
    correct = fmt(correct) if isinstance(correct, (int, float)) else str(correct)
    wrongs = [fmt(w) if isinstance(w, (int, float)) else str(w) for w in wrongs]
    uniq = []
    for w in wrongs:
        if w != correct and w not in uniq:
            uniq.append(w)
    if len(uniq) < 3:
        raise ValueError(f"mcq needs 3 unique distractors (q={q[:40]}...) got {uniq}")
    opts = [correct] + uniq[:3]
    rng.shuffle(opts)
    idx = opts.index(correct)
    return {
        "type": "mcq", "q": q,
        "options": [f"{LETTERS[i]}) {o}" for i, o in enumerate(opts)],
        "answer": LETTERS[idx], "explain": explain,
        "mis": _check_mis(mis), "difficulty": diff,
    }


def tf(rng: random.Random, q: str, truth: bool, explain: str,
       mis: str = "misc", diff: str = "متوسط") -> dict:
    if not isinstance(truth, bool):
        raise ValueError(f"tf answer must be bool (q={q[:40]})")
    return {"type": "tf", "q": q, "answer": truth, "explain": explain,
            "mis": _check_mis(mis), "difficulty": diff}


def inp(rng: random.Random, q: str, answer, accept, explain: str,
        mis: str = "misc", diff: str = "متوسط") -> dict:
    answer = fmt(answer) if isinstance(answer, (int, float)) else str(answer)
    acc = [fmt(a) if isinstance(a, (int, float)) else str(a) for a in accept]
    if answer not in acc:
        acc = [answer] + acc
    if not answer.strip():
        raise ValueError("input answer cannot be empty")
    return {"type": "input", "q": q, "answer": answer, "accept": acc,
            "explain": explain, "mis": _check_mis(mis), "difficulty": diff}


def order(rng: random.Random, q: str, items, explain: str,
          mis: str = "misc", diff: str = "متوسط") -> dict:
    items = [str(i) for i in items]
    if len(items) < 3 or len(set(items)) < 3:
        raise ValueError(f"order needs >=3 unique items (q={q[:40]})")
    return {"type": "order", "q": q, "items": items, "explain": explain,
            "mis": _check_mis(mis), "difficulty": diff}


def steps(rng: random.Random, q: str, step_defs, mis: str = "misc",
          diff: str = "متوسط") -> dict:
    built = []
    for prompt, options, correct_idx, explain in step_defs:
        options = [fmt(o) if isinstance(o, (int, float)) else str(o) for o in options]
        if len(options) != 4 or len(set(options)) != 4:
            raise ValueError(f"steps need 4 unique options: {prompt[:30]}")
        if not (0 <= correct_idx < 4):
            raise ValueError(f"steps correct_idx out of range: {prompt[:30]}")
        built.append({"prompt": prompt, "options": options,
                      "answer": int(correct_idx), "explain": explain})
    if len(built) < 2:
        raise ValueError("steps exercise needs >= 2 steps")
    return {"type": "steps", "q": q, "steps": built,
            "mis": _check_mis(mis), "difficulty": diff}


# ----------------------------------------------------------------------------
# content pools (shared contexts for variety)
# ----------------------------------------------------------------------------

NAMES = ["علی", "سارا", "محمد", "زهرا", "رضا", "نرگس", "امیر", "مریم",
         "حسین", "فاطمه", "کیان", "نگار", "آرش", "یاسمن", "سینا", "پریسا"]

PLACES = ["فروشگاه", "کتاب‌فروشی", "میوه‌فروشی", "لوازم‌التحریر", "نانوایی",
          "سوپرمارکت", "بازار", "هیئت مدرسه"]

SPORTS = ["فوتبال", "والیبال", "بسکتبال", "دو و میدانی", "شنا", "شطرنج", "دوچرخه‌سواری"]

SHOP_ITEMS = [("مداد", 3), ("دفتر", 8), ("خودکار", 5), ("پاک‌کن", 2), ("خط‌کش", 4),
              ("قلم‌پاک‌کن", 6), ("گیره", 1), ("جامدادی", 12)]

FRUITS = [("سیب", 15), ("پرتقال", 12), ("موز", 20), ("انار", 25), ("هندوانه", 30),
          ("انگور", 18), ("کیوی", 22)]

SUBTITLES = [
    "قدم‌به‌قدم تا قهرمانی",
    "رازها را کشف کن!",
    "با هم، پله‌پله بالاتر",
    "چالش امروز، افتخار فردا",
    "تمرین پادزهر فراموشی است",
    "تو از این قدم قوی‌تری!",
    "مغزت را کلاس بگذار",
    "کم‌کم ولی پیوسته",
    "اینجا جادو شروع می‌شود",
    "هر پاسخ، یک پله به قله",
    "شکست دادن سختی، شیرین است",
    "حریف امروز: نسخه‌ی دیروزِ خودت",
    "آتش استریک را روشن نگه دار",
    "تمرکز، کلید گنج است",
    "یک قدم تا تسلط",
    "دقت را دوست خودت کن",
]


def title_of(variants: list[str], lv: int) -> tuple[str, str]:
    """Auto-numbered Duolingo-style title + rotating subtitle."""
    base = variants[(lv - 1) % len(variants)]
    return f"{base} {fw(lv)}", SUBTITLES[(lv - 1) % len(SUBTITLES)]


def theory_window(pool: list[dict], lv: int, n: int = 5) -> list[dict]:
    """5 theory cards rotated by level (covers whole pool across levels)."""
    if len(pool) < n:
        raise ValueError("theory pool must have >= 5 items (>=12 recommended)")
    start = ((lv - 1) * n) % len(pool)
    return [pool[(start + j) % len(pool)] for j in range(n)]


# ----------------------------------------------------------------------------
# bank-level validation (run by build.py before writing JSON)
# ----------------------------------------------------------------------------

def validate_exercise(ex: dict) -> None:
    t = ex.get("type")
    if t == "mcq":
        if len(ex["options"]) != 4:
            raise ValueError("mcq options != 4")
        if ex["answer"] not in LETTERS:
            raise ValueError("mcq answer letter invalid")
        idx = LETTERS.index(ex["answer"])
        if idx >= len(ex["options"]):
            raise ValueError("mcq answer letter out of range")
    elif t == "tf":
        if not isinstance(ex["answer"], bool):
            raise ValueError("tf answer not bool")
    elif t == "input":
        if not str(ex.get("answer", "")).strip():
            raise ValueError("input answer empty")
        if ex["answer"] not in (ex.get("accept") or []):
            raise ValueError("input answer missing from accept")
    elif t == "order":
        if len(ex["items"]) < 3:
            raise ValueError("order items < 3")
    elif t == "steps":
        for s in ex["steps"]:
            if len(s["options"]) != 4 or not (0 <= s["answer"] < 4):
                raise ValueError("steps step malformed")
    else:
        raise ValueError(f"unknown exercise type {t!r}")
    if ex.get("mis") not in MIS_OK:
        raise ValueError(f"mis {ex.get('mis')!r} not in registry")
    if ex.get("difficulty") not in ("ساده", "متوسط", "سخت"):
        raise ValueError(f"difficulty {ex.get('difficulty')!r} invalid")
