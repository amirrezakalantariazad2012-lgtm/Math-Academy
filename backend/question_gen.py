"""
مولد قطعی (Deterministic) بانک سوال — نسخه ۳ MEGA
===================================================
Upgrade round 2:
- ۵۰۰ سوال در هر مبحث (قبلاً ۱۵۰) × ۲۰ مبحث = ۱۰,۰۰۰ سوال تولیدی
- ۵ سطح سختی: خیلی آسان / آسان / متوسط / سخت / خیلی سخت
- تنوع بیان: هر الگو با زمینه‌های واقعی متفاوت (فروشگاه، ورزش، ساختمان، سفر، ...)
- ۹ مبحث جدید به ۱۱ مبحث قبلی اضافه شده (هیچ چیز حذف نشده — فقط ارتقا و افزودن)

Determinism: same code version + same seed → identical bank (hash-stable for seed.py).
"""
from __future__ import annotations

import math
import random
import re

GEN_VERSION = "v6.2"  # گزینه‌های هم‌ارزش حذف و پاسخ کسری ساده شد؛ bump برای reseed  # راند ۶۳: رفع ۱۴ باگ ریاضی و هم‌ترازی دقیق در مولد سوال؛ bump برای reseed بانک

_PER_TOPIC = 500  # questions generated per topic (upgraded from 150)
LETTERS = ("الف", "ب", "ج", "د")

# ۵ سطح سختی — سازگار با موتور آدپتیو (DIFFICULTY_ELO در adaptive_quiz.py)
TIERS = ("خیلی آسان", "آسان", "متوسط", "سخت", "خیلی سخت")
QTYPES = ("محاسباتی", "کلامی", "مفهومی", "استدلالی")


def _tier_of(i: int) -> int:
    """0..4 — هر سطح دقیقاً ۱۰۰ سوال در هر مبحث."""
    return i % 5


def _type_of(i: int) -> str:
    """هر ترکیب سطح×نوع دقیقاً ۲۵ سوال دارد (۵×۴=۲۰ ترکیب × ۲۵ = ۵۰۰)."""
    return QTYPES[(i // 5) % 4]


def _fa_num(n) -> str:
    """Latin digits for math expressions (KaTeX-friendly)."""
    return str(n)


def _fmt(x) -> str:
    """Format a float cleanly (strip trailing zeros)."""
    if isinstance(x, float):
        if abs(x - round(x)) < 1e-9:
            return str(int(round(x)))
        s = f"{x:.4f}".rstrip("0").rstrip(".")
        return s
    return str(x)


def _synth_extra_distractors(correct: str, existing: set[str], rng: random.Random) -> list[str]:
    """Generate mathematically distinct fallback distractors when raw distractors collide."""
    out: list[str] = []
    # Case 1: \frac{a}{b}
    mf = re.fullmatch(r"(-?)\\frac\{(\d+)\}\{(\d+)\}", correct.strip())
    if mf:
        sign, a_s, b_s = mf.group(1), int(mf.group(2)), int(mf.group(3))
        candidates = [
            f"{sign}\\frac{{{a_s + 1}}}{{{b_s}}}",
            f"{sign}\\frac{{{max(1, a_s - 1)}}}{{{b_s}}}",
            f"{sign}\\frac{{{a_s}}}{{{b_s + 1}}}",
            f"{sign}\\frac{{{a_s}}}{{{max(1, b_s - 1)}}}",
            f"{sign}\\frac{{{a_s + 2}}}{{{b_s + 1}}}",
            f"{sign}\\frac{{{a_s + 1}}}{{{b_s + 2}}}",
            f"\\frac{{{b_s + 1}}}{{{a_s + 1}}}",
        ]
        for c in candidates:
            if c not in existing and c not in out:
                out.append(c)
                if len(out) >= 6:
                    break
        return out
    # Case 2: $k\pi$
    mp = re.fullmatch(r"\$(-?\d+)\\pi\$", correct.strip())
    if mp:
        k = int(mp.group(1))
        for delta in (2, -2, 3, -1, 5, 10, 12):
            nk = k + delta
            if nk > 0:
                c = f"${nk}\\pi$"
                if c not in existing and c not in out:
                    out.append(c)
        return out
    # Case 3: plain integer (with optional leading $)
    mi = re.fullmatch(r"(\$?)(-?\d+)(\$?)", correct.strip())
    if mi and mi.group(1) == mi.group(3):
        wrap, val = mi.group(1), int(mi.group(2))
        for delta in (1, -1, 2, -2, 3, -3, 5, -5, 4, 6):
            c = f"{wrap}{val + delta}{wrap}"
            if c not in existing and c not in out:
                out.append(c)
        return out
    # Generic fallback
    for k in range(1, 10):
        c = f"{correct} (گزینه {k})" if not any(ch.isdigit() for ch in correct) else f"{k * 3 + 1}"
        if c not in existing and c not in out:
            out.append(c)
    return out


def _option_value(text: str):
    """مقدار عددی گزینه اگر قابل محاسبه باشد (کسر/توان/رادیکال/درصد/عدد)، وگرنه None.

    برای حذف گزینه‌های «هم‌ارزش» لازم است: مثلاً \\frac{18}{12} و \\frac{3}{2}
    یا 2^6 و 64 از نظر رشته متفاوت‌اند ولی هر دو درست‌اند و سؤال را مبهم می‌کنند.
    """
    t = text.strip().strip("$").strip()
    t = t.translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹", "0123456789")).replace("٪", "%").replace(",", "")
    m = re.fullmatch(r"(-?)\\frac\{(-?\d+)\}\{(-?\d+)\}", t)
    if m and int(m.group(3)) != 0:
        from fractions import Fraction
        v = Fraction(int(m.group(2)), int(m.group(3)))
        return -v if m.group(1) else v
    m = re.fullmatch(r"(-?\d+(?:\.\d+)?)\s*%", t)
    if m:
        from fractions import Fraction
        return Fraction(m.group(1)) / 100
    m = re.fullmatch(r"(-?\d+)\^\{?(-?\d+)\}?", t)
    if m and abs(int(m.group(2))) <= 12:
        from fractions import Fraction
        return Fraction(int(m.group(1))) ** int(m.group(2))
    m = re.fullmatch(r"\\sqrt\{(\d+)\}", t)
    if m:
        r = int(int(m.group(1)) ** 0.5)
        return r if r * r == int(m.group(1)) else ("sqrt", int(m.group(1)))
    m = re.fullmatch(r"-?\d+(?:\.\d+)?", t)
    if m:
        from fractions import Fraction
        return Fraction(t)
    return None


def _simplify_correct(correct_s: str) -> str:
    """پاسخ کسری ساده‌نشده (مثل \\frac{9}{6}) به ساده‌ترین شکل برگردد."""
    m = re.fullmatch(r"(-?)\\frac\{(\d+)\}\{(\d+)\}", correct_s.strip())
    if not m:
        return correct_s
    a, b = int(m.group(2)), int(m.group(3))
    if b == 0:
        return correct_s
    g = math.gcd(a, b)
    a, b = a // g, b // g
    if b == 1:
        return f"{m.group(1)}{a}"
    return f"{m.group(1)}\\frac{{{a}}}{{{b}}}"


def _mk_options(rng: random.Random, correct, distractors: list) -> tuple[list, str]:
    """Shuffle correct + 3 unique distractors into 4 options; return (options, letter)."""
    correct_s = _simplify_correct(str(correct))
    seen = {correct_s.strip()}
    seen_values = set()
    cv = _option_value(correct_s)
    if cv is not None:
        seen_values.add(cv)
    uniq_d: list[str] = []

    def _accept(ds: str) -> bool:
        key = ds.strip()
        if not key or key in seen:
            return False
        v = _option_value(ds)
        if v is not None and v in seen_values:
            return False  # گزینهٔ هم‌ارزش با پاسخ/گزینهٔ دیگر = سؤال مبهم
        seen.add(key)
        if v is not None:
            seen_values.add(v)
        uniq_d.append(ds)
        return True

    for d in distractors:
        _accept(str(d))
        if len(uniq_d) >= 3:
            break
    if len(uniq_d) < 3:
        for extra in _synth_extra_distractors(correct_s, seen, rng):
            _accept(extra)
            if len(uniq_d) >= 3:
                break
    opts = [correct_s] + uniq_d[:3]
    rng.shuffle(opts)
    idx = opts.index(correct_s)
    labels = []
    for i, o in enumerate(opts):
        labels.append(f"{LETTERS[i]}) {o}")
    return labels, LETTERS[idx]


def _q(rng: random.Random, matn, options, letter, expl, difficulty, qtype, hint="") -> dict:
    return {
        "sakhtgi": difficulty,
        "matn": matn,
        "gozineha": options,
        "gozine_sahih": letter,
        "pasaakh_tashrihi": expl,
        "type": qtype,
        "hint": hint,
    }


def _num_distractors(rng, value, spread=None):
    """Generate 3 numeric distractors near the value (supports negatives/floats)."""
    out = []
    seen = {str(value)}
    tries = 0
    base_step = spread or max(2, int(abs(value) ** 0.5) + 1)
    while len(out) < 3 and tries < 60:
        tries += 1
        mode = rng.choice(["plus", "minus", "times", "typo"])
        cand = None
        if mode == "plus":
            cand = value + rng.randint(1, base_step)
        elif mode == "minus":
            cand = value - rng.randint(1, base_step)
        elif mode == "times":
            cand = value * 2 if abs(value) < 500 else value + rng.randint(1, base_step)
        elif mode == "typo":
            cand = value + rng.choice([-2, -1, 1, 2])
        if cand is not None and cand != value and str(cand) not in seen and cand > -500:
            out.append(_fmt(cand) if isinstance(cand, float) else cand)
            seen.add(str(out[-1]))
    filler = 1
    while len(out) < 3:
        cand = value + filler * (base_step * 2) + rng.randint(1, 9)
        if str(cand) not in seen:
            out.append(cand)
            seen.add(str(cand))
        filler += 1
    return out[:3]


def _lcm(a, b):
    return a * b // math.gcd(a, b)


def _gcd(a, b):
    return math.gcd(a, b)


def _pick(rng, pack, i):
    """Deterministic context rotation: guarantees every variant appears."""
    return pack[i % len(pack)] if len(pack) <= 5 else rng.choice(pack)


# ══════════════════════════════════════════════════════════════════
# Topic generators — each returns a list of 500 question dicts
# ══════════════════════════════════════════════════════════════════

def _gen_topic1(rng) -> list:  # کسرها و اعداد گویا
    out = []
    RR = [(2, 4), (3, 6), (4, 10), (6, 14), (8, 20)]
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        lo, hi = RR[_tier_of(i)]
        b = rng.randint(lo, hi)
        a = rng.randint(1, b - 1)
        if t == "کلامی":
            tmpl = _pick(rng, [
                "یک کیک به {b} برش مساوی تقسیم شده و {a} برش آن خورده شده است. چه کسری از کیک باقی مانده است؟",
                "بطری آبی {b} لیوان دارد؛ {a} لیوان آن نوشیده شده. چه کسری از آب بطری باقی مانده است؟",
                "علی {a} بخش از {b} بخش مسیر مدرسه تا خانه را طی کرده است. چه کسری از مسیر باقی مانده است؟",
                "پول‌توجیبی سارا {b} قسمت است که {a} قسمتش را خرج کرده. چه کسری از پولش باقی مانده است؟",
            ], i)
            matn = tmpl.format(b=b, a=a)
            correct = f"\\frac{{{b - a}}}{{{b}}}"
            opts, letter = _mk_options(rng, correct, [f"\\frac{{{a}}}{{{b}}}", f"\\frac{{{b}}}{{{b - a}}}", f"\\frac{{{b - 1}}}{{{b}}}"])
            out.append(_q(rng, matn, opts, letter,
                          f"باقی‌مانده: \\frac{{{b}}}{{{b}}}-\\frac{{{a}}}{{{b}}}=\\frac{{{b - a}}}{{{b}}}", d, t,
                          "مخرج همان تعداد قسمت‌های کل است."))
        elif t == "مفهومی":
            kind = i % 3
            if kind == 0:
                n = rng.randint(2, 9)
                opts, letter = _mk_options(rng, "\\frac{1}{2}", [f"\\frac{{{n}}}{{{n * 2}}}", f"\\frac{{{n * 2}}}{{{n}}}", "\\frac{1}{4}"])
                out.append(_q(rng, f"کسر \\frac{{{n}}}{{{2 * n}}} ساده‌شده کدام است؟", opts, letter,
                               f"صورت و مخرج بر {n} تقسیم می‌شوند: \\frac{{1}}{{2}}", d, t, "بر عدد مشترک تقسیم کن."))
            elif kind == 1:
                n = rng.randint(2, 9)
                opts, letter = _mk_options(rng, "کوچک‌تر", ["برابر", "بزرگ‌تر", "نامعین"])
                out.append(_q(rng, f"کسر \\frac{{{n}}}{{{n + 1}}} نسبت به ۱ چگونه است؟", opts, letter,
                               "وقتی صورت از مخرج کوچک‌تر است، کسر کوچک‌تر از ۱ است.", d, t, "صورت را با مخرج مقایسه کن."))
            else:
                n = rng.randint(2, 8)
                opts, letter = _mk_options(rng, f"\\frac{{{n * 2}}}{{{n * 3}}}", [f"\\frac{{{n}}}{{{n * 3}}}", f"\\frac{{{n * 2}}}{{{n}}}", f"\\frac{{{n + 1}}}{{{n + 2}}}"])
                out.append(_q(rng, f"کسر \\frac{{{2 * n}}}{{{3 * n}}} هم‌ارز کدام کسر است؟", opts, letter,
                               f"صورت و مخرج بر {n} بخش‌پذیرند: \\frac{{2}}{{3}}", d, t, "عامل مشترک صورت و مخرج را پیدا کن."))
        elif t == "استدلالی":
            kind = i % 3
            if kind == 0:
                b1, b2 = rng.choice([(4, 6), (5, 10), (3, 9), (8, 12), (6, 8)])
                f1, f2 = rng.randint(1, b1 - 1), rng.randint(1, b2 - 1)
                v1, v2 = f1 / b1, f2 / b2
                s1, s2 = f"\\frac{{{f1}}}{{{b1}}}", f"\\frac{{{f2}}}{{{b2}}}"
                if abs(v1 - v2) < 1e-9:
                    correct = "برابرند"
                    distractors = [s1, s2, "نمی‌توان مقایسه کرد"]
                elif v1 > v2:
                    correct = s1
                    distractors = [s2, "برابرند", "نمی‌توان مقایسه کرد"]
                else:
                    correct = s2
                    distractors = [s1, "برابرند", "نمی‌توان مقایسه کرد"]
                opts, letter = _mk_options(rng, correct, distractors)
                out.append(_q(rng, f"کدام کسر بزرگ‌تر است: \\frac{{{f1}}}{{{b1}}} یا \\frac{{{f2}}}{{{b2}}}؟",
                               opts, letter, "با مخرج مشترک یا اعشار مقایسه کن.", d, t, "مخرج‌ها را هم‌مخرج کن."))
            elif kind == 1:
                n = rng.randint(2, 9)
                k = rng.randint(2, 5)
                val = n * k * k
                correct = _fa_num(val)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, val))
                out.append(_q(rng, f"\\frac{{{k}}}{{{k}}} از عدد {val} چند می‌شود؟", opts, letter,
                               f"\\frac{{{k}}}{{{k}}}=1 پس کل عدد است — اینجا {val}", d, t, "کسر برابر ۱ است."))
            else:
                b1, b2 = rng.choice([(2, 5), (3, 7), (4, 9), (5, 12), (3, 8)])
                correct = f"\\frac{{{b2 - 1}}}{{{b2}}}"
                opts, letter = _mk_options(rng, correct, ["1", f"\\frac{{1}}{{{b2 * 2}}}", f"\\frac{{{b2}}}{{{b2 - 1}}}"])
                out.append(_q(rng, f"کدام کسر بین \\frac{{{b1}}}{{{b2}}} و ۱ قرار دارد؟",
                               opts, letter, f"\\frac{{{b2 - 1}}}{{{b2}}} از ۱ کوچک‌تر و از \\frac{{{b1}}}{{{b2}}} بزرگ‌تر است.", d, t, "کسر نزدیک به ۱ ولی نه خود ۱"))
        else:
            op_kind = i % 3
            b1, b2 = rng.choice([(4, 8), (6, 9), (5, 10), (3, 6), (8, 12), (10, 15), (6, 4), (9, 12)])
            n1, n2 = rng.randint(1, b1 - 1), rng.randint(1, b2 - 1)
            lcm = _lcm(b1, b2)
            if op_kind == 0:  # جمع
                s = n1 * (lcm // b1) + n2 * (lcm // b2)
                g = _gcd(s, lcm)
                correct = f"\\frac{{{s}}}{{{lcm}}}"
                opts, letter = _mk_options(rng, correct, [f"\\frac{{{n1 + n2}}}{{{b1 + b2}}}", f"\\frac{{{s}}}{{{b1 * b2}}}", f"\\frac{{{n1 * n2}}}{{{b1 * b2}}}"])
                out.append(_q(rng, f"حاصل \\frac{{{n1}}}{{{b1}}} + \\frac{{{n2}}}{{{b2}}} کدام است؟", opts, letter,
                               f"مخرج مشترک {lcm}: \\frac{{{n1 * (lcm // b1)}}}{{{lcm}}} + \\frac{{{n2 * (lcm // b2)}}}{{{lcm}}} = \\frac{{{s}}}{{{lcm}}}", d, t, "اول مخرج مشترک، بعد جمع صورت‌ها."))
            elif op_kind == 1:  # تفریق
                if n1 * (lcm // b1) < n2 * (lcm // b2):
                    n1, n2 = n2, n1
                    b1, b2 = b2, b1
                s = n1 * (lcm // b1) - n2 * (lcm // b2)
                correct = f"\\frac{{{s}}}{{{lcm}}}"
                opts, letter = _mk_options(rng, correct, [f"\\frac{{{n1 - n2}}}{{{b1 + b2}}}", f"\\frac{{{s}}}{{{b1 * b2}}}", f"\\frac{{{n1 * n2}}}{{{b1 * b2}}}"])
                out.append(_q(rng, f"حاصل \\frac{{{n1}}}{{{b1}}} - \\frac{{{n2}}}{{{b2}}} کدام است؟", opts, letter,
                               f"مخرج مشترک {lcm} و تفریق صورت‌ها.", d, t, "تفریق صورت‌ها بعد از هم‌مخرج کردن."))
            else:  # ضرب
                s = n1 * n2
                m = b1 * b2
                g = _gcd(s, m)
                correct = f"\\frac{{{s}}}{{{m}}}"
                opts, letter = _mk_options(rng, correct, [f"\\frac{{{s + 1}}}{{{m}}}", f"\\frac{{{n1 + n2}}}{{{b1 + b2}}}", f"\\frac{{{s}}}{{{b1 + b2}}}"])
                out.append(_q(rng, f"حاصل \\frac{{{n1}}}{{{b1}}} × \\frac{{{n2}}}{{{b2}}} کدام است؟", opts, letter,
                               f"صورت در صورت و مخرج در مخرج: \\frac{{{n1}×{n2}}}{{{b1}×{b2}}}=\\frac{{{s}}}{{{m}}}", d, t, "ضرب کسرها مستقیم است."))
    return out


def _gen_topic2(rng) -> list:  # معادلات درجه اول و دوم
    out = []
    RR = [(2, 6), (3, 9), (4, 12), (5, 15), (8, 20)]
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        lo, hi = RR[_tier_of(i)]
        if t == "کلامی":
            # ═══ راند ۱۵ (ایراد داور ۶): مسئلهٔ کلامیِ واقعی چندقدمی — نه «عددی را n برابر کن» ═══
            if _tier_of(i) >= 3:
                # سطوح سخت: مدل‌سازی دو مرحله‌ای a(x+b)=c یا ax+b=cx+d
                if i % 2 == 0:
                    a = rng.randint(2, 5)
                    b = rng.randint(1, 4)
                    x = rng.randint(lo, hi)
                    c = a * (x + b)
                    correct = _fa_num(x)
                    opts, letter = _mk_options(rng, correct, _num_distractors(rng, x))
                    matn = (f"«تعداد جعبه‌های لوازم‌تحریر» را x بگیر: هر جعبه {a} مداد دارد و فروشگاه {b} مداد جداگانه هم دارد؛ "
                            f"در کل {c} مداد. x چند است؟")
                    out.append(_q(rng, matn, opts, letter,
                                  f"{a}(x+{b})={c} \\Rightarrow x+{b}={c // a} \\Rightarrow x={x}", d, t,
                                  "اول پرانتز را باز کن یا بر {a} تقسیم کن.".replace("{a}", str(a))))
                else:
                    # مقایسهٔ دو طرح قیمت: ax+b = sx+rhs → (s−a)x = b−rhs
                    a = rng.randint(2, 5)
                    s = a + rng.randint(1, 3)
                    x = rng.randint(max(2, lo // 2), max(4, hi // 2))
                    rhs = rng.randint(2, 15)
                    b = rhs + (s - a) * x
                    correct = _fa_num(x)
                    opts, letter = _mk_options(rng, correct, _num_distractors(rng, x))
                    matn = (f"دو طرح اینترنت مقایسه شده‌اند: طرح اول هر گیگابایت {a} هزار تومان و ثبت‌نام {b} هزار تومان؛ "
                            f"طرح دوم هر گیگابایت {s} هزار تومان و ثبت‌نام {rhs} هزار تومان. "
                            f"در چه حجم مصرفی هر دو طرح هم‌قیمت می‌شوند؟")
                    out.append(_q(rng, matn, opts, letter,
                                  f"{a}x+{b}={s}x+{rhs} \\Rightarrow {s - a}x={b - rhs} \\Rightarrow x={x}", d, t,
                                  "دو عبارت قیمت را مساوی بگذار و جمله‌های x را یک سمت بفرست."))
            else:
                a = rng.randint(2, 6)
                x = rng.randint(lo, hi)
                c = rng.randint(1, 20)
                total = a * x + c
                correct = _fa_num(x)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, x))
                ctx = _pick(rng, [
                    f"کرایهٔ تاکسی اینترنتی {c} هزار تومان پایه دارد و هر کیلومتر {a} هزار تومان. اگر راننده {total} هزار تومان گرفت، مسیر چند کیلومتر بوده است؟",
                    f"قبض بستهٔ اینترنت {c} هزار تومان هزینهٔ ثابت دارد و هر گیگابایت {a} هزار تومان. با پرداخت {total} هزار تومان، چند گیگ مصرف شده؟",
                    f"اجارهٔ سالن جشن {c} هزار تومان ثابت است و هر مهمان {a} هزار تومان. اگر فاکتور {total} هزار تومان شده باشد، چند مهمان دعوت شده است؟",
                    f"تعمیرکار موبایل {c} هزار تومان دستمزد بازدید می‌گیرد و هر ساعت کار {a} هزار تومان. صورتحساب {total} هزار تومان شد؛ کارش چند ساعت طول کشیده؟",
                ], i)
                out.append(_q(rng, ctx, opts, letter,
                              f"{a}x+{c}={total} \\Rightarrow {a}x={total - c} \\Rightarrow x={x}", d, t,
                              "اول مدل کن: به‌ازای هر واحد ×a به‌علاوهٔ ثابت c = کل"))
        elif t == "استدلالی":
            kind = i % 3
            if kind == 0:
                r1 = rng.randint(2, 9 + _tier_of(i) * 2)
                r2 = rng.choice([k for k in range(2, 10) if k != r1])
                correct = f"x={r1} یا x={-r2}"
                opts, letter = _mk_options(rng, correct, [f"x={-r1} یا x={r2}", f"x={r1} یا x={r2}", f"x={-r1} یا x={-r2}"])
                out.append(_q(rng, f"جواب‌های معادله (x - {r1})(x + {r2}) = 0 کدام‌اند؟", opts, letter,
                               f"هر عامل صفر: x={r1} یا x={-r2}", d, t, "حاصل‌ضرب صفر ← حداقل یک عامل صفر."))
            elif kind == 1:
                k = rng.randint(lo, hi)
                sq = k * k
                correct = f"x={k} یا x={-k}"
                opts, letter = _mk_options(rng, correct, [f"x={k} فقط", f"x={sq} یا x={-sq}", f"x={k + 1} یا x={-(k + 1)}"])
                out.append(_q(rng, f"جواب‌های معادله x^2 = {sq} کدام‌اند؟", opts, letter,
                               f"جذر و قرینه: x=\\pm\\sqrt{{{sq}}}=\\pm {k}", d, t, "دو جواب: مثبت و منفی."))
            else:
                s = rng.randint(3, 9)
                p = rng.choice([k for k in range(2, 9) if k != s])
                # x^2 - (s+p)x + sp = 0 → roots s, p
                correct = f"x={s} یا x={p}"
                opts, letter = _mk_options(rng, correct, [f"x={s + p} یا x={p}", f"x={s} یا x={-p}", f"x={-s} یا x={p}"])
                out.append(_q(rng, f"جواب‌های معادله x^2 - {s + p}x + {s * p} = 0 کدام‌اند؟", opts, letter,
                               f"دو عددی که جمعشان {s + p} و حاصل‌ضربشان {s * p} است: {s} و {p}", d, t, "جمع و ضرب ریشه‌ها را چک کن."))
        elif t == "مفهومی":
            x = rng.randint(2, 12)
            a = rng.randint(2, 9)
            b = rng.randint(1, 15)
            if i % 2 == 0:
                correct = f"هر دو طرف {b} را کم کن"
                opts, letter = _mk_options(rng, correct, [f"هر دو طرف را بر {a} تقسیم کن", f"هر دو طرف {b} را جمع کن", f"هر دو طرف را در {a} ضرب کن"])
                out.append(_q(rng, f"برای حل {a}x + {b} = {a * x + b} اولین گام چیست؟", opts, letter,
                               "اول جمله‌ی ثابت را حذف می‌کنیم تا ax تنها بماند.", d, t, "عملیات معکوس ثابت اول است."))
            else:
                correct = f"x = {x}"
                opts, letter = _mk_options(rng, correct, [f"x = {x + 1}", f"x = {a * x}", f"x = {x - 1}"])
                out.append(_q(rng, f"در معادله {a}x = {a * x} مقدار x چند است؟", opts, letter,
                               f"هر دو طرف را بر {a} تقسیم کن: x={x}", d, t, "تقسیم بر ضریب x"))
        else:
            x = rng.randint(2, 12 + _tier_of(i) * 2)
            a = rng.randint(2, 9)
            b = rng.randint(1, 15)
            total = a * x + b
            correct = _fa_num(x)
            opts, letter = _mk_options(rng, correct, _num_distractors(rng, x))
            out.append(_q(rng, f"جواب معادله {a}x + {b} = {total} چیست؟", opts, letter,
                           f"x = \\frac{{{total}-{b}}}{{{a}}} = {x}", d, t, "اول ثابت را جابه‌جا کن، بعد تقسیم."))
    return out


def _gen_topic3(rng) -> list:  # تجزیه عبارت‌های جبری و اتحادها
    out = []
    RR = [(4, 9), (6, 12), (8, 15), (10, 20), (12, 30)]
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        lo, hi = RR[_tier_of(i)]
        if t == "کلامی":
            b = rng.randint(10, 40)
            a = b + rng.randint(5, 25 + _tier_of(i) * 5)
            correct = _fa_num(a * a - b * b)
            opts, letter = _mk_options(rng, correct, _num_distractors(rng, a * a - b * b))
            ctx = _pick(rng, [
                f"باغبان زمینِ مربعی به ضلع {a} متر دارد و چمن‌زارِ مربعی به ضلع {b} متر را جدا می‌کند. مساحت باقی‌مانده چند متر مربع است؟ (با اتحاد مکمل ذهنی)",
                f"کاشی‌کار مربعی {a}×{a} کاشی چیده و مربعِ مرکزی {b}×{b} را با کاشی آبی پر می‌کند. تعداد کاشی‌های حاشیه چند تا است؟ (اتحاد مکمل)",
                f"در مسابقهٔ محاسبهٔ ذهنی: حاصل {a} × {a} منهای {b} × {b} را با اتحاد مکمل حساب کن.",
            ], i)
            out.append(_q(rng, ctx, opts, letter,
                           f"({a}-{b})({a}+{b}) = {a * a - b * b}", d, t, "a²−b² = (a−b)(a+b)"))
        elif t == "مفهومی":
            kind = i % 3
            if kind == 0:
                n = rng.choice([4, 9, 16, 25, 36, 49, 64, 81])
                r = int(n ** 0.5)
                correct = f"(x+{r})(x-{r})"
                opts, letter = _mk_options(rng, correct, [f"(x+{r})^2", f"(x-{r})^2", f"(x+{r})(x+{r})"])
                out.append(_q(rng, f"تجزیه‌ی x^2 - {n} کدام است؟", opts, letter,
                               f"دو مربع با تفاضل: (x+{r})(x-{r})", d, t, "اتحاد مکمل‌ها: a²−b²=(a+b)(a−b)"))
            elif kind == 1:
                r = rng.randint(2, 9)
                correct = f"x^2 + {2 * r}x + {r * r}"
                opts, letter = _mk_options(rng, correct, [f"x^2 + {r}x + {r * r}", f"x^2 + {2 * r}x + {r}", f"x^2 - {2 * r}x + {r * r}"])
                out.append(_q(rng, f"باز کردن (x + {r})^2 کدام است؟", opts, letter,
                               f"اتحاد مربع دوجمله‌ای: x^2+2·{r}x+{r}^2", d, t, "(a+b)²=a²+2ab+b²"))
            else:
                k = rng.randint(2, 9)
                correct = f"{k}(x + {k + 1})"
                opts, letter = _mk_options(rng, correct, [f"{k}x + {k + 1}", f"{k}(x) + {k + 1}", f"{k + 1}(x + {k})"])
                out.append(_q(rng, f"تجزیه‌ی عبارت {k}x + {k * (k + 1)} کدام است؟", opts, letter,
                               f"عامل مشترک {k}: {k}(x+{k + 1})", d, t, "عامل مشترک را بیرون بکش."))
        else:
            kind = i % 2
            if kind == 0:
                r = rng.randint(2, 9 + _tier_of(i))
                correct = f"(x+{r})(x-{r})"
                opts, letter = _mk_options(rng, correct, [f"(x+{r})^2", f"(x-{r})^2", f"(x+{r * r})(x-1)"])
                out.append(_q(rng, f"تجزیه‌ی x^2 - {r * r} کدام است؟", opts, letter,
                               f"x^2-{r}^2=(x+{r})(x-{r})", d, t, "مربع تفاضل"))
            else:
                a = rng.randint(2, 7)
                b = rng.randint(2, 7)
                correct = f"x^2 + {a + b}x + {a * b}"
                opts, letter = _mk_options(rng, correct, [f"x^2 + {a * b}x + {a + b}", f"x^2 + {a + b}x + {a + b}", f"x^2 - {a + b}x - {a * b}"])
                out.append(_q(rng, f"(x + {a})(x + {b}) را باز کن.", opts, letter,
                               f"x^2+({a}+{b})x+{a}×{b}=x^2+{a + b}x+{a * b}", d, t, "جملات وسط از ضرب‌های متقاطع."))
    return out


_TRIPLES = [(3, 4, 5), (6, 8, 10), (5, 12, 13), (9, 12, 15), (8, 15, 17), (12, 16, 20),
            (7, 24, 25), (10, 24, 26), (20, 21, 29), (9, 40, 41), (15, 20, 25), (18, 24, 30),
            (21, 28, 35), (12, 35, 37), (15, 36, 39), (24, 32, 40), (27, 36, 45), (30, 40, 50)]


def _gen_topic4(rng) -> list:  # فیثاغورس
    out = []
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        a, b, c = rng.choice(_TRIPLES)
        mult = rng.choice([1, 1, 2]) if _tier_of(i) < 3 else rng.choice([1, 2, 3])
        a, b, c = a * mult, b * mult, c * mult
        if t == "کلامی":
            v_kind = i % 5
            if v_kind == 0:
                ctx = f"نردبانی به طول {c} متر به دیوار تکیه داده و پایه‌اش {a} متر از دیوار فاصله دارد. سرِ نردبان تا چه ارتفاعی از زمین می‌رسد؟"
                correct = _fa_num(b)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, b))
                expl = f"b^2 = {c}^2 - {a}^2 = {c * c - a * a} \\Rightarrow b = {b}"
                hint = "ساق = جذر(وتر² − ساق دیگر²)"
            elif v_kind == 4:
                ctx = f"کابلی به طول {c} متر از بالای یک تیر عمودی به نقطه‌ای روی زمین در فاصلهٔ {a} متری پایهٔ تیر کشیده شده است. ارتفاع تیر چند متر است؟"
                correct = _fa_num(b)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, b))
                expl = f"b^2 = {c}^2 - {a}^2 = {c * c - a * a} \\Rightarrow b = {b}"
                hint = "ساق = جذر(وتر² − ساق دیگر²)"
            else:
                ctx = [
                    f"زمینی مستطیلی {a} در {b} متر است. قطرش چند متر است؟",
                    f"قایقی {a} کیلومتر شرق و {b} کیلومتر شمال رفته. فاصله‌ی مستقیمش از مبدأ؟",
                    f"مورچه‌ای روی یک مستطیل {a}×{b} از یک گوشه به گوشه‌ی قطری می‌رود. مسافتش چند است؟",
                ][v_kind - 1]
                correct = _fa_num(c)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, c))
                expl = f"c^2 = {a}^2 + {b}^2 = {a * a + b * b} \\Rightarrow c = {c}"
                hint = "وتر = جذر مجموع مربع‌های ساق‌ها"
            out.append(_q(rng, ctx, opts, letter, expl, d, t, hint))
        elif t == "مفهومی":
            kind = i % 3
            if kind == 0:
                correct = "وتر"
                opts, letter = _mk_options(rng, correct, ["ساق بزرگ‌تر", "قطر", "ارتفاع"])
                out.append(_q(rng, "در مثلث قائم‌الزاویه، بلندترین ضلع چه نام دارد؟", opts, letter,
                               "وتر روبه‌روی زاویه‌ی قائمه و بلندترین ضلع است.", d, t, "روبه‌روی ۹۰ درجه"))
            elif kind == 1:
                correct = "نه"
                opts, letter = _mk_options(rng, correct, ["بله", "فقط وقتی متساوی‌الساقین باشد", "فقط وقتی متساوی‌الاضلاع باشد"])
                out.append(_q(rng, "آیا وترِ مثلث قائم‌الزاویه می‌تواند از یکی از ساق‌ها کوچک‌تر باشد؟", opts, letter,
                               "وتر همیشه بلندترین ضلع است؛ چون روبه‌روی بزرگ‌ترین زاویه است.", d, t, "بزرگ‌ترین زاویه ← بزرگ‌ترین ضلع"))
            else:
                correct = f"b^2 = c^2 - a^2"
                opts, letter = _mk_options(rng, correct, ["b^2 = a^2 - c^2", "b^2 = c^2 + a^2", "b = c + a"])
                out.append(_q(rng, "رابطه‌ی فیثاغورس برای پیدا کردن ساق b کدام است؟", opts, letter,
                               "مربع وتر منهای مربع ساق دیگر.", d, t, "وتر در سمت «مساوی» است."))
        elif t == "استدلالی":
            kind = i % 2
            if kind == 0:
                is_right = rng.random() < 0.55
                if is_right:
                    x, y, z = a, b, c
                    correct = "بله، قائم‌الزاویه است"
                else:
                    x, y, z = a, b, c + 1
                    correct = "نه، قائم‌الزاویه نیست"
                opts, letter = _mk_options(rng, correct, ["نه، قائم‌الزاویه نیست" if is_right else "بله، قائم‌الزاویه است",
                                                           "بستگی به زاویه دارد", "داده کافی نیست"])
                out.append(_q(rng, f"سه ضلع مثلث {x}، {y} و {z} است. آیا این مثلث قائم‌الزاویه است؟", opts, letter,
                               f"بزرگ‌ترین ضلع را وتر فرض کن و فیثاغورس را چک کن: {x}^2+{y}^2 {'=' if is_right else '≠'} {z}^2", d, t, "عکس قضیه فیثاغورس"))
            else:
                correct = _fa_num(a + b + c)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, a + b + c))
                out.append(_q(rng, f"محیط مثلث قائم‌الزاویه با ساق‌های {a} و {b} چند است؟", opts, letter,
                               f"اول وتر: {c}؛ محیط = {a}+{b}+{c} = {a + b + c}", d, t, "اول وتر، بعد مجموع سه ضلع"))
        else:
            if i % 2 == 0:
                correct = _fa_num(c)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, c))
                out.append(_q(rng, f"ساق‌های مثلث قائم‌الزاویه {a} و {b} هستند. وتر چند است؟", opts, letter,
                               f"\\sqrt{{{a * a}+{b * b}}} = \\sqrt{{{a * a + b * b}}} = {c}", d, t, "a²+b²=c²"))
            else:
                correct = _fa_num(b)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, b))
                out.append(_q(rng, f"وتر {c} و یک ساق {a} است. ساق دیگر چند است؟", opts, letter,
                               f"\\sqrt{{{c * c}-{a * a}}}=\\sqrt{{{c * c - a * a}}}={b}", d, t, "b²=c²−a²"))
    return out


def _gen_topic5(rng) -> list:  # توان و ریشه (جذر)
    out = []
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        if t == "کلامی":
            kind = i % 3
            if kind == 0:
                n = rng.randint(3, 9 + _tier_of(i))
                total = n ** 2
                correct = _fa_num(total)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, total))
                out.append(_q(rng, f"یک اتاق مربعی {n} متر ضلع دارد. مساحت آن چند متر مربع است؟", opts, letter,
                               f"{n}^2 = {total}", d, t, "مساحت مربع = توان ۲ ضلع"))
            elif kind == 1:
                n = rng.randint(2, 8)
                hours = rng.randint(3, 6)
                total = n ** hours
                correct = _fa_num(total)
                opts, letter = _mk_options(rng, correct, [_fa_num(n * hours), _fa_num(n ** (hours - 1)), _fa_num(n ** (hours + 1))])
                out.append(_q(rng, f"تعداد باکتری‌ها هر ساعت {n} برابر می‌شود. اگر در ابتدا ۱ باکتری داشته باشیم، بعد از {hours} ساعت چند باکتری داریم؟",
                               opts, letter, f"۱ × {n}^{{{hours}}} = {total}", d, t, "رشد چندبرابری = توان"))
            else:
                n = rng.randint(2, 9)
                val = n ** 3
                correct = _fa_num(val)
                opts, letter = _mk_options(rng, correct, [_fa_num(n * 3), _fa_num(n ** 2), _fa_num(6 * n * n)])
                out.append(_q(rng, f"یک مکعب چوبی {n} سانتی‌متر ضلع دارد. حجمش چند سانتی‌متر مکعب است؟", opts, letter,
                               f"حجم مکعب = ضلع به توان ۳: {n}^3 = {val}", d, t, "توان ۳ برای حجم مکعب"))
        elif t == "مفهومی":
            kind = i % 3
            if kind == 0:
                m, n = rng.randint(2, 6), rng.randint(2, 6)
                correct = f"{m + n}"
                opts, letter = _mk_options(rng, correct, [f"{m * n}", f"{m - n}", f"{m ** n}"])
                out.append(_q(rng, f"a^{m} \\times a^{n} = a^?  — توان نهایی؟", opts, letter,
                               "در ضرب با پایه‌ی مشترک، توان‌ها جمع می‌شوند.", d, t, "قانون جمع توان‌ها"))
            elif kind == 1:
                m, n = rng.randint(3, 8), rng.randint(2, 5)
                correct = f"{m - n}"
                opts, letter = _mk_options(rng, correct, [f"{m + n}", f"{m * n}", f"{m // n}"])
                out.append(_q(rng, f"a^{m} \\div a^{n} = a^?  — توان نهایی؟", opts, letter,
                               "در تقسیم با پایه‌ی مشترک، توان‌ها تفریق می‌شوند.", d, t, "قانون تفریق توان‌ها"))
            else:
                m = rng.randint(3, 7)
                correct = f"{2 * m}"
                opts, letter = _mk_options(rng, correct, [f"{m * m}", f"{m + 2}", f"{m ** m}"])
                out.append(_q(rng, f"(a^{m})^2 = a^? — توان نهایی؟", opts, letter,
                               f"توانِ توان: توان‌ها ضرب می‌شوند ({m} × 2 = {2 * m}).", d, t, "قانون ضرب توان‌ها"))
        else:
            kind = i % 3
            if kind == 0:
                m, n = rng.randint(2, 5), rng.randint(2, 5)
                correct = f"x^{{{m + n}}}"
                opts, letter = _mk_options(rng, correct, [f"x^{{{m * n}}}", f"x^{{{m ** n}}}", f"x^{{{abs(m - n)}}}"])
                out.append(_q(rng, f"x^{m} \\cdot x^{n} را ساده کن.", opts, letter,
                               f"x^{{{m}+{n}}}=x^{{{m + n}}}", d, t, "ضرب: جمع توان‌ها"))
            elif kind == 1:
                n = rng.randint(2, 12)
                sq = n * n
                correct = _fa_num(n)
                opts, letter = _mk_options(rng, correct, [_fa_num(2 * n), _fa_num(sq), _fa_num(n + 1)])
                out.append(_q(rng, f"\\sqrt{{{sq}}} = ?", opts, letter,
                               f"{n}×{n}={sq}", d, t, "مربع کامل‌ها را بشناس"))
            else:
                a = rng.randint(2, 9)
                b = rng.randint(2, 9)
                correct = f"{a * b}^2"
                opts, letter = _mk_options(rng, correct, [f"{a * b}", f"{a * b}^4", f"{a}^2·{b}"])
                out.append(_q(rng, f"{a}^2 \\times {b}^2 را به شکل یک توان بنویس.", opts, letter,
                               f"({a}×{b})^2 = {a * b}^2", d, t, "ضرب دو مربع = مربعِ حاصل‌ضرب"))
    return out


def _gen_topic6(rng) -> list:  # آمار و احتمال
    out = []
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        n = 3 + _tier_of(i) + rng.randint(0, 3)
        if t == "کلامی":
            kind = i % 3
            if kind == 0:
                scores = [rng.randint(10, 20) for _ in range(n)]
                mean = sum(scores) / n
                correct = _fmt(round(mean, 2))
                opts, letter = _mk_options(rng, correct, [_fmt(round(mean + 1, 2)), _fmt(round(mean - 1, 2)), str(max(scores))])
                text = _pick(rng, [
                    "میانگین این داده‌ها را حساب کن: " + "، ".join(str(s) for s in scores),
                    "نمرات {n} دانش‌آموز این است: {list} — میانگین کلاس چند است؟".format(n=n, list="، ".join(str(s) for s in scores)),
                    "دما در {n} روز متوالی: {list} (به درجه). میانگین دما؟".format(n=n, list="، ".join(str(s) for s in scores)),
                ], i)
                out.append(_q(rng, text, opts, letter, f"مجموع {sum(scores)} ÷ تعداد {n} = {correct}", d, t, "جمع همه ÷ تعداد"))
            elif kind == 1:
                red, blue = rng.randint(2, 8), rng.randint(2, 8)
                total = red + blue
                correct = f"\\frac{{{red}}}{{{total}}}"
                opts, letter = _mk_options(rng, correct, [f"\\frac{{{blue}}}{{{total}}}", f"\\frac{{{red}}}{{{blue}}}", f"\\frac{{{total}}}{{{red}}}"])
                ctx = _pick(rng, [
                    f"در کیسه {red} توپ قرمز و {blue} توپ آبی است. احتمال بیرون آمدن توپ قرمز؟",
                    f"در جعبه {red} مداد قرمز و {blue} مداد آبی داریم. احتمال انتخاب مداد قرمز؟",
                    f"یک گاوصندوق {red} سکه طلا و {blue} سکه نقره دارد. احتمال بیرون آمدن سکه طلا؟",
                ], i)
                out.append(_q(rng, ctx, opts, letter,
                               f"موارد مطلوب {red} از {total} حالت", d, t, "مطلوب ÷ کل حالت‌ها"))
            else:
                fav = rng.randint(1, 3)
                total = fav + rng.randint(2, 5)
                correct = f"\\frac{{{fav}}}{{{total}}}"
                opts, letter = _mk_options(rng, correct, [f"\\frac{{{total - fav}}}{{{total}}}", f"\\frac{{{fav}}}{{{total - fav}}}", f"\\frac{{1}}{{{total}}}"])
                out.append(_q(rng, f"در یک چرخ گردان {total} بخش مساوی است که {fav} بخش آن آبی است. احتمال توقف روی بخش آبی؟",
                               opts, letter, f"مطلوب {fav} از {total}", d, t, "بخش آبی ÷ کل بخش‌ها"))
        elif t == "مفهومی":
            kind = i % 3
            if kind == 0:
                opts, letter = _mk_options(rng, "\\frac{1}{2}", ["\\frac{1}{4}", "\\frac{1}{6}", "\\frac{2}{3}"])
                out.append(_q(rng, "احتمال آمدن عدد زوج در پرتاب یک تاس چقدر است؟", opts, letter,
                               "سه عدد زوج از شش حالت: 3/6 = 1/2", d, t, "مطلوب ÷ کل"))
            elif kind == 1:
                correct = "میانه"
                opts, letter = _mk_options(rng, correct, ["میانگین", "دامنه", "تکراری‌ترین"])
                out.append(_q(rng, "کدام شاخص آماری وقتی داده‌ی پرت (خیلی بزرگ یا کوچک) داریم، بازنمایی بهتری از مرکز داده‌ها می‌دهد؟",
                               opts, letter, "میانه به داده‌های پرت حساس نیست؛ میانگین حساس است.", d, t, "حقوق مدیرعامل را به لیست حقوق کارگران اضافه کن!"))
            else:
                correct = "دامنه"
                opts, letter = _mk_options(rng, correct, ["میانه", "میانگین", "نما"])
                out.append(_q(rng, "اختلاف بزرگ‌ترین و کوچک‌ترین داده چه نام دارد؟", opts, letter,
                               "دامنه = بیشینه − کمینه", d, t, "بیشترین منهای کمترین"))
        else:
            kind = i % 2
            if kind == 0:
                nums = sorted(rng.sample(range(1, 40), 4))
                mean = sum(nums) / 4
                new_mean = (sum(nums) + nums[-1]) / 5
                rel = "زیادتر" if new_mean > mean else "کمتر" if new_mean < mean else "برابر"
                correct = f"میانگین {rel} می‌شود"
                opts, letter = _mk_options(rng, correct, ["میانگین کم می‌شود" if rel != "کمتر" else "میانگین زیاد می‌شود",
                                                          "میانگین ثابت می‌ماند", "نمی‌توان گفت"])
                out.append(_q(rng, f"داده‌های {nums[0]}، {nums[1]}، {nums[2]} و {nums[3]} را داریم. اگر عدد {nums[-1]} را اضافه کنیم میانگین چه می‌شود؟",
                               opts, letter, f"چون {nums[-1]} از میانگین فعلی {_fmt(mean)} بزرگ‌تر است، میانگین بالا می‌رود.", d, t,
                               "با میانگین فعلی مقایسه کن."))
            else:
                sides = rng.choice([6, 8, 10, 12])
                correct = f"\\frac{{1}}{{{sides}}}"
                opts, letter = _mk_options(rng, correct, [f"\\frac{{1}}{{{sides * 2}}}", f"\\frac{{1}}{{{sides - 1}}}", f"\\frac{{2}}{{{sides}}}"])
                out.append(_q(rng, f"تاس {sides} وجهی می‌اندازیم. احتمال آمدن عدد ۱ چقدر است؟", opts, letter,
                               f"یک حالت مطلوب از {sides} حالت", d, t, "هر وجه شانس مساوی دارد"))
    return out


def _gen_topic7(rng) -> list:  # هندسه و دایره‌ها
    out = []
    names = {5: "پنج‌ضلعی", 6: "شش‌ضلعی", 7: "هفت‌ضلعی", 8: "هشت‌ضلعی", 9: "نُه‌ضلعی", 10: "ده‌ضلعی", 12: "دوازده‌ضلعی"}
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        if t == "کلامی":
            kind = i % 2
            if kind == 0:
                n = rng.choice([5, 6, 7, 8, 9, 10, 12])
                total = (n - 2) * 180
                correct = _fa_num(total)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, total))
                out.append(_q(rng, f"مجموع زوایای داخلی {names[n]} چند درجه است؟", opts, letter,
                               f"({n}-2)×180 = {total}", d, t, "فرمول (n−2)×180"))
            else:
                r = rng.choice([7, 10, 14, 21, 35, 5, 6])
                use_area = _tier_of(i) >= 2
                if use_area:
                    pi_choice = rng.choice(["3.14", "\\frac{22}{7}"])
                    if pi_choice == "3.14":
                        area = round(3.14 * r * r, 2)
                        correct = _fmt(area)
                    else:
                        area = round(22 * r * r / 7, 2)
                        correct = _fmt(area)
                    opts, letter = _mk_options(rng, correct, [_fmt(round(2 * 3.14 * r, 1)), str(r * 2), _fmt(round(3.14 * r, 1))])
                    out.append(_q(rng, f"مساحت دایره‌ای با شعاع {r} (π={pi_choice}) چند است؟", opts, letter,
                                   f"A = πr² = {correct}", d, t, "A = πr²"))
                else:
                    pi_choice = rng.choice(["3.14", "\\frac{22}{7}"])
                    if pi_choice == "3.14":
                        circ = round(2 * 3.14 * r, 2)
                        correct = _fmt(circ)
                    else:
                        circ = round(2 * 22 * r / 7, 1)
                        correct = _fmt(circ)
                    opts, letter = _mk_options(rng, correct, [_fmt(round(3.14 * r, 1)), str(r * r), str(4 * r)])
                    out.append(_q(rng, f"محیط دایره‌ای با شعاع {r} (π={pi_choice}) چند است؟", opts, letter,
                                   f"P = 2πr = {correct}", d, t, "P = 2πr"))
        elif t == "مفهومی":
            kind = i % 3
            if kind == 0:
                correct = "زاویه‌ی مرکزی"
                opts, letter = _mk_options(rng, correct, ["زاویه‌ی محاطی", "زاویه‌ی قائمه", "زاویه‌ی حاده"])
                out.append(_q(rng, "زاویه‌ای که رأسش مرکز دایره باشد چه نام دارد؟", opts, letter,
                               "رأس روی مرکز ← زاویه‌ی مرکزی", d, t, "مرکز = مرکزی"))
            elif kind == 1:
                correct = "نصف"
                opts, letter = _mk_options(rng, correct, ["دو برابر", "برابر", "یک‌سوم"])
                out.append(_q(rng, "زاویه‌ی محاطی نسبت به زاویه‌ی مرکزی همان کمان چند برابر است؟", opts, letter,
                               "محاطی نصف مرکزی است.", d, t, "محاطی = ½ مرکزی"))
            else:
                correct = "شعاع"
                opts, letter = _mk_options(rng, correct, ["قطر", "وتر", "کمان"])
                out.append(_q(rng, "مماس از هر نقطه‌ی مماس بر دایره بر چه چیزی عمود است؟", opts, letter,
                               "مماس بر شعاعِ نقطه‌ی تماس عمود است.", d, t, "مماس ⊥ شعاع"))
        elif t == "استدلالی":
            kind = i % 2
            if kind == 0:
                n = rng.choice([5, 6, 8, 10])
                each = (n - 2) * 180 // n if (n - 2) * 180 % n == 0 else round((n - 2) * 180 / n, 1)
                correct = _fmt(each)
                opts, letter = _mk_options(rng, correct, [_fmt(each + 30), _fmt(each - 15), _fmt(180 - each)])
                out.append(_q(rng, f"هر زاویه‌ی داخلی {names.get(n, f'{n}‌ضلعی')} منتظم چند درجه است؟", opts, letter,
                               f"مجموع {(n - 2) * 180} ÷ {n} = {correct}", d, t, "اول مجموع، بعد تقسیم بر تعداد"))
            else:
                ang = rng.choice([40, 50, 60, 70, 80])
                correct = _fa_num(2 * ang)
                opts, letter = _mk_options(rng, correct, [_fa_num(90 - ang), _fa_num(ang), _fa_num(180 - ang)])
                out.append(_q(rng, f"یک زاویه‌ی محاطی {ang} درجه است. زاویه‌ی مرکزی روی همان کمان چند درجه است؟",
                               opts, letter, f"مرکزی = ۲ × محاطی = 2×{ang} = {2 * ang} درجه", d, t, "محاطی نصف مرکزی است"))
        else:
            op = i % 2
            if op == 0:
                n = rng.randint(3, 8)
                avg = ((n - 2) * 180) // n
                ang = avg - rng.randint(1, 5)
                s = (n - 2) * 180
                missing = s - ang * (n - 1)
                correct = _fa_num(missing)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, missing))
                out.append(_q(rng, f"در یک {names.get(n, f'{n}‌ضلعی')}، همه‌ی زاویه‌ها {ang} درجه‌اند به‌جز یکی. زاویه‌ی ناشناخته چند درجه است؟",
                               opts, letter, f"مجموع {s}؛ {n - 1} زاویه × {ang} = {ang * (n - 1)}؛ {s} − {ang * (n - 1)} = {missing}", d, t,
                               "اول مجموع زاویه‌ها را حساب کن"))
            else:
                r = rng.choice([10, 20, 30, 40, 50])
                ang = rng.choice([60, 90, 120])
                arc = round(ang / 360 * (2 * 3.14 * r), 1)
                correct = _fmt(arc)
                opts, letter = _mk_options(rng, correct, [_fmt(arc * 2), _fmt(arc / 2), _fmt(round(3.14 * r, 1))])
                out.append(_q(rng, f"طول کمان با زاویه‌ی مرکزی {ang} درجه در دایره‌ای با شعاع {r} و π=3.14 چند است؟",
                               opts, letter, f"کمان = ({ang}/360)×2πr = {correct}", d, t, "کسر زاویه از محیط"))
    return out


def _gen_topic8(rng) -> list:  # بردار و مختصات
    out = []
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        if t == "کلامی":
            x, y = rng.randint(1, 6), rng.randint(1, 6)
            correct = f"({x}, {y})"
            opts, letter = _mk_options(rng, correct, [f"({y}, {x})", f"({-x}, {y})", f"({x}, {-y})"])
            ctx = _pick(rng, [
                f"نقطه‌ای {x} واحد از محور y به راست و {y} واحد بالای محور x است. مختصاتش؟",
                f"آقای رضایی از مبدأ {x} قدم به شرق و {y} قدم به شمال رفت. مختصات نقطه‌ی پایان؟",
                f"در یک بازی، کاراکتر {x} خانه راست و {y} خانه بالا رفت. مختصات جدیدش؟",
            ], i)
            out.append(_q(rng, ctx, opts, letter, "اول طول (x) بعد عرض (y)", d, t, "ترتیب: (x, y)"))
        elif t == "مفهومی":
            kind = i % 3
            if kind == 0:
                x1, y1 = rng.randint(-5, 5), rng.randint(-5, 5)
                correct = f"({-x1}, {-y1})"
                opts, letter = _mk_options(rng, correct, [f"({x1}, {y1})", f"({-y1}, {-x1})", f"({y1}, {x1})"])
                out.append(_q(rng, f"قرینه‌ی نقطه ({x1}, {y1}) نسبت به مبدأ کدام است؟", opts, letter,
                               "هر دو علامت عوض می‌شود.", d, t, "قرینه نسبت به مبدأ"))
            elif kind == 1:
                x1 = rng.randint(1, 7)
                y1 = rng.randint(1, 7)
                correct = "ربع اول"
                opts, letter = _mk_options(rng, correct, ["ربع دوم", "ربع سوم", "ربع چهارم"])
                out.append(_q(rng, f"نقطه ({x1}, {y1}) در کدام ربع قرار دارد؟", opts, letter,
                               "هر دو مثبت ← ربع اول", d, t, "علامت‌ها را چک کن"))
            else:
                correct = "میانگین xها و میانگین yها"
                opts, letter = _mk_options(rng, correct, ["تفاضل xها و تفاضل yها", "حاصل‌ضرب مختصات‌ها", "مجموع مختصات‌ها"])
                out.append(_q(rng, "میدپوینت (نقطه‌ی میانی) پاره‌خط دو نقطه چگونه پیدا می‌شود؟", opts, letter,
                               "میانگین مختصات x و میانگین مختصات y", d, t, "جمع ÷ ۲ برای هر مختصات"))
        elif t == "استدلالی":
            kind = i % 2
            if kind == 0:
                x1, y1 = rng.randint(-6, 6), rng.randint(-6, 6)
                dx, dy = rng.randint(-4, 4), rng.randint(-4, 4)
                correct = f"({x1 + dx}, {y1 + dy})"
                opts, letter = _mk_options(rng, correct, [f"({x1 - dx}, {y1 - dy})", f"({dx}, {dy})", f"({x1}, {y1})"])
                out.append(_q(rng, f"نقطه ({x1}, {y1}) با بردار ({dx}, {dy}) جابه‌جا می‌شود. مختصات جدید؟", opts, letter,
                               f"جمع مؤلفه‌ها: ({x1}+{dx}, {y1}+{dy}) = {correct}", d, t, "انتقال = جمع بردار"))
            else:
                x1, y1 = rng.randint(-8, 8), rng.randint(-8, 8)
                x2, y2 = x1 + rng.randint(-5, 5), y1 + rng.randint(-5, 5)
                midx, midy = (x1 + x2) / 2, (y1 + y2) / 2
                correct = f"({_fmt(midx)}, {_fmt(midy)})"
                opts, letter = _mk_options(rng, correct, [f"({x1 + x2}, {y1 + y2})", f"({_fmt(x2 - x1)}, {_fmt(y2 - y1)})", f"({y1}, {x2})"])
                out.append(_q(rng, f"نقطه‌ی میانی پاره‌خط بین ({x1}, {y1}) و ({x2}, {y2}) کدام است؟", opts, letter,
                               f"میانگین: (({x1}+{x2})/2, ({y1}+{y2})/2) = {correct}", d, t, "جمع و تقسیم بر ۲"))
        else:
            a1, b1, a2, b2 = [rng.randint(-6, 6) for _ in range(4)]
            correct = f"({a1 + a2}, {b1 + b2})"
            opts, letter = _mk_options(rng, correct, [f"({a1 - a2}, {b1 - b2})", f"({a1 * a2}, {b1 * b2})", f"({a2}, {b2})"])
            out.append(_q(rng, f"بردارهای ({a1}, {b1}) و ({a2}, {b2}) را جمع کن.", opts, letter,
                           "مؤلفه‌ها را جداگانه جمع کن.", d, t, "جمع مؤلفه‌به‌مؤلفه"))
    return out


def _gen_topic9(rng) -> list:  # جبر و ساده‌سازی
    out = []
    RR = [(2, 6), (2, 8), (3, 9), (4, 12), (5, 15)]
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        lo, hi = RR[_tier_of(i)]
        if t == "کلامی":
            x = rng.randint(2, 10)
            a, b = rng.randint(2, 8), rng.randint(1, 15)
            correct = _fa_num(a * x + b)
            opts, letter = _mk_options(rng, correct, _num_distractors(rng, a * x + b))
            ctx = _pick(rng, [
                f"اگر x = {x} باشد، مقدار عبارت {a}x + {b} چند است؟",
                f"قیمت هر دفتر {a} هزار تومان و کارمیز ثابت {b} هزار تومان است. برای {x} دفتر چند تومان؟",
                f"یک تاکسی به‌ازای هر کیلومتر {a} هزار تومان و پایه‌ی کرایه {b} هزار تومان می‌گیرد. کرایه‌ی {x} کیلومتر؟",
            ], i)
            out.append(_q(rng, ctx, opts, letter, f"{a}({x})+{b} = {correct}", d, t, "جای‌گذاری کن"))
        elif t == "مفهومی":
            kind = i % 3
            if kind == 0:
                a1, a2 = rng.randint(2, 9), rng.randint(2, 9)
                correct = f"{a1 + a2}x"
                opts, letter = _mk_options(rng, correct, [f"{a1 * a2}x", f"{a1 - a2}x", f"{a1}x^2"])
                out.append(_q(rng, f"{a1}x + {a2}x ساده‌شده؟", opts, letter, "جمع ضرایب جملات متشابه.", d, t, "فقط جملات متشابه جمع می‌شوند."))
            elif kind == 1:
                a, b, c = rng.randint(1, 6), rng.randint(2, 9), rng.randint(1, 9)
                correct = f"{a}x + {a * c + b}"
                opts, letter = _mk_options(rng, correct, [f"{a}x + {c + b}", f"{a + c}x + {b}", f"{a}x + {a + c + b}"])
                out.append(_q(rng, f"{a}(x + {c}) + {b} را ساده کن.", opts, letter,
                               f"توزیع: {a}x + {a}×{c} + {b} = {a}x + {a * c + b}", d, t, "ضرب در همه‌ی جمله‌ها"))
            else:
                c = rng.randint(1, 5)
                a = c + rng.randint(2, 6)
                b = rng.randint(2, 8)
                correct = f"{a - c}x + {b}"
                opts, letter = _mk_options(rng, correct, [f"{a + c}x + {b}", f"{a - c}x - {b}", f"{a}x - {b}"])
                out.append(_q(rng, f"{a}x + {b} - {c}x را ساده کن.", opts, letter,
                               f"{a}x − {c}x = {a - c}x", d, t, "جملات متشابه را با هم جمع کن"))
        else:
            kind = i % 2
            if kind == 0:
                a, b, c = rng.randint(1, 6), rng.randint(1, 9), rng.randint(1, 9)
                correct = f"{a}x + {a * c}"
                opts, letter = _mk_options(rng, correct, [f"{a}x + {c}", f"{a + c}x", f"{a}x + {a + c}"])
                out.append(_q(rng, f"{a}(x + {c}) را باز کن.", opts, letter,
                               f"توزیع: {a}x + {a}×{c} = {a}x + {a * c}", d, t, "ضرب در همه‌ی جمله‌ها"))
            else:
                x = rng.randint(2, 9)
                a, b, c = rng.randint(2, 6), rng.randint(1, 9), rng.randint(1, 9)
                val = a * x * x + b * x + c
                correct = _fa_num(val)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, val))
                out.append(_q(rng, f"اگر x = {x} باشد، مقدار {a}x^2 + {b}x + {c} چند است؟", opts, letter,
                               f"{a}({x})^2 + {b}({x}) + {c} = {a * x * x} + {b * x} + {c} = {val}", d, t, "توان را اول حساب کن"))
    return out


def _gen_topic10(rng) -> list:  # هم‌نهشتی مثلث‌ها — راند ۱۵: استدلال واقعی هم‌نهشتی
    out = []
    cases = [
        ("سه ضلع برابر", "ض‌ض‌ض"), ("دو ضلع و زاویه‌ی بین آن‌ها", "ض‌ض‌زا"),
        ("دو زاویه و ضلع متناظر", "زا‌ض‌زا"),
    ]
    # زمینه‌های دنیای واقعی برای مسائل کلامی هم‌نهشتی
    VERBAL_CTX = [
        ("دو خرپای فلزی یک پل با اضلاع {a}، {b} و {c} سانتی‌متر ساخته شده است. مهندس می‌خواهد بداند دو خرپا دقیقاً هم‌شکل‌اند؛ کدام استدلال درست است؟", "ض‌ض‌ض"),
        ("دو قطعه پارچه مثلثی برای دوخت پرچم: دو ضلع {a} و {b} سانتی‌متر و زاویهٔ بین آن‌ها {ang} درجه. هر دو پرچم هم‌نهشت‌اند؟", "ض‌ض‌زا"),
        ("دو قاب پنجره: دو زاویهٔ {ang} و {ang2} درجه و ضلع متناظر {a} سانتی‌متر. سازنده مدعی هم‌نهشتی است؛ ادعا بر چه حالتی استوار است؟", "زا‌ض‌زا"),
        ("دو پایهٔ علامت جاده‌ای مثلثی: هر دو با ضلع {a}، {b}، {c} سانتی‌متر بریده شده‌اند. پایه‌ها هم‌نهشت‌اند؟", "ض‌ض‌ض"),
    ]
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        if t == "مفهومی":
            kind = i % 4
            if kind == 0:
                correct = cases[i % 3][1]
                opts, letter = _mk_options(rng, correct, ["زا‌زا‌زا", "ض‌زا‌زا", "زا‌زا"])
                out.append(_q(rng, f"کدام حالت برای هم‌نهشتی دو مثلث کافی است؟ ({cases[i % 3][0]})", opts, letter,
                               f"حالت {correct} هم‌نهشتی را تضمین می‌کند.", d, t, "سه حالت طلایی"))
            elif kind == 1:
                ang1 = rng.randint(35, 70)
                ang2 = 180 - ang1 - rng.randint(20, 50)
                correct = "زاویهٔ سوم هم معلوم می‌شود ولی برای هم‌نهشتی باید ضلع هم بدانی"
                opts, letter = _mk_options(rng, correct,
                                           ["دو زاویه برای هم‌نهشتی کافی است", "سه زاویهٔ برابر هم‌نهشتی می‌دهد", "زاویه‌ها هیچ کمکی نمی‌کنند"])
                out.append(_q(rng, f"در دو مثلث، دو زاویهٔ متناظر {ang1} و {ang2} درجه برابر است. آیا دو مثلث هم‌نهشت‌اند؟",
                               opts, letter,
                               "زاویه‌ها فقط «هم‌شکلی» را می‌رسانند؛ برای هم‌نهشتی (اندازهٔ یکسان) باید ضلع متناظر هم برابر باشد: حالت زا‌ض‌زا.",
                               d, t, "سه زاویهٔ برابر = متشابه، نه هم‌نهشت"))
            elif kind == 2:
                a, b = rng.randint(3, 8), rng.randint(9, 14)
                correct = "خیر — زاویهٔ بین دو ضلع معلوم نیست"
                opts, letter = _mk_options(rng, correct,
                                           ["بله (ض‌ض‌زا)", "بله (ض‌ض‌ض)", "بله (زا‌ض‌زا)"])
                out.append(_q(rng, f"دو مثلث ABC و DEF: اگر AB={a}، AC={b} و ∠B (زاویهٔ روبه‌روی AC) برابر ∠E باشد، هم‌نهشتی تضمین می‌شود؟",
                               opts, letter,
                               f"زاویهٔ معلوم بین دو ضلعِ معلوم نیست (زاویهٔ B بین AB و BC است نه AB و AC)؛ پس ض‌ض‌زا برقرار نیست و داده کافی نیست.",
                               d, t, "ض‌ض‌زا فقط با زاویهٔ «بین» دو ضلع کار می‌کند"))
            else:
                correct = "زا‌ض‌زا"
                opts, letter = _mk_options(rng, correct, ["ض‌ض‌زا", "ض‌ض‌ض", "زا‌زا‌زا"])
                out.append(_q(rng, "برای اثبات هم‌نهشتی دو مثلث با «دو زاویه»، حداقل چه داده‌ای لازم است؟",
                               opts, letter,
                               "دو زاویه + یک ضلع متناظر (زا‌ض‌زا)؛ چون با دو زاویه، سومین زاویه خودش معلوم می‌شود ولی اندازهٔ مثلث بدون ضلع معلوم نیست.",
                               d, t, "زاویه‌ها شکل می‌دهند، ضلع اندازه"))
        elif t == "استدلالی":
            kind = i % 4
            if kind == 0:
                v = rng.randint(10, 70) * 2
                base = (180 - v) // 2
                correct = _fa_num(base)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, base))
                out.append(_q(rng, f"در مثلث متساوی‌الساقین زاویه‌ی رأس {v} درجه است. با استدلال «زوایای پایه‌ی مثلث متساوی‌الساقین برابرند»، هر زاویه‌ی پایه چند درجه است؟",
                               opts, letter, f"زوایای پایه برابرند: ({180}-{v})÷2 = {base}", d, t, "زوایای پایه برابر + مجموع ۱۸۰"))
            elif kind == 1:
                # زنجیرهٔ استدلال با حالت ض‌ض‌زا در شکل واقعی
                a = rng.randint(4, 9)
                ang = rng.randint(40, 80) // 5 * 5
                correct = "ض‌ض‌زا (دو ضلع و زاویهٔ بین آن‌ها مشترک است)"
                opts, letter = _mk_options(rng, correct,
                                           ["زا‌ض‌زا", "ض‌ض‌ض", "داده کافی نیست"])
                out.append(_q(rng, f"در شکل، ضلع AC مشترک دو مثلث ABC و ADC است، AB=AD={a} سانتی‌متر و ∠BAC=∠DAC={ang} درجه. "
                               f"هم‌نهشتی دو مثلث با کدام حالت اثبات می‌شود؟",
                               opts, letter,
                               f"ضلع مشترک AC، تساوی AB=AD و زاویهٔ بین آن‌ها: دقیقاً ض‌ض‌زا.",
                               d, t, "ضلع مشترک هم یک «ضلع برابر» است — در استدلال جا بگذارش!"))
            elif kind == 2:
                # تلهٔ SSA — استدلال دربارهٔ ناکافی بودن داده
                correct = "خیر؛ دو ضلع و زاویهٔ «غیر بین» برای هم‌نهشتی کافی نیست"
                opts, letter = _mk_options(rng, correct,
                                           ["بله (ض‌ض‌زا)", "بله (زا‌ض‌زا)", "بله، چون سه داده داریم"])
                out.append(_q(rng, "دانش‌آموزی می‌گوید: «دو ضلع و یک زاویهٔ معلوم همیشه دو مثلث را هم‌نهشت می‌کند.» این حرف درست است؟",
                               opts, letter,
                               "اگر زاویهٔ معلوم «بین» دو ضلع نباشد (حالت ض‌زا‌ض)، ممکن است دو مثلث متفاوت با همان داده‌ها ساخته شود؛ پس فقط ض‌ض‌زا تضمینی است.",
                               d, t, "تلهٔ ض‌زا‌ض — کلاسیک‌ترین اشتباه استدلالی"))
            else:
                ang = rng.randint(40, 100)
                base = (180 - ang) // 2 if (180 - ang) % 2 == 0 else (180 - ang) / 2
                correct = _fmt(base)
                opts, letter = _mk_options(rng, correct, [_fmt(base + 10), _fmt(ang), _fmt(180 - ang)])
                out.append(_q(rng, f"مثلثی با زاویه‌ی رأس {ang} درجه و دو زاویه‌ی پایه برابر. هر زاویه‌ی پایه چند درجه است؟",
                               opts, letter, f"({180}−{ang})÷2 = {correct}", d, t, "مجموع ۱۸۰، دوتایی تقسیم کن"))
        elif t == "کلامی":
            idx = i % len(VERBAL_CTX)
            a = rng.randint(3, 9 + _tier_of(i) * 2)
            b = a + rng.randint(2, 6)
            c = b + rng.randint(2, 6)
            ang = rng.randint(4, 14) * 5
            ang2 = 180 - ang - rng.randint(20, 50)
            tpl, tag = VERBAL_CTX[idx]
            matn = tpl.format(a=a, b=b, c=c, ang=ang, ang2=ang2)
            if tag == "ض‌ض‌زا":
                correct = "بله — حالت ض‌ض‌زا (دو ضلع و زاویهٔ بین آن‌ها برابر است)"
                opts, letter = _mk_options(rng, correct,
                                           ["نه، فقط متشابه‌اند", "بله — حالت ض‌ض‌ض", "بله — حالت زا‌ض‌زا"])
                expl = f"دو ضلع {a} و {b} و زاویهٔ {ang} درجه «بین» آن دو ضلع است؛ دقیقاً حالت ض‌ض‌زا."
            elif tag == "زا‌ض‌زا":
                correct = "بله — حالت زا‌ض‌زا (دو زاویه و ضلع متناظر بین آن‌ها برابر است)"
                opts, letter = _mk_options(rng, correct,
                                           ["نه، داده کافی نیست", "بله — حالت ض‌ض‌زا", "فقط زاویه‌ها برابرند"])
                expl = f"زاویه‌های {ang} و {ang2} درجه و ضلع {a} سانتی‌متر بین آن‌ها: زا‌ض‌زا."
            else:
                correct = "بله — حالت ض‌ض‌ض (سه ضلع برابر)"
                opts, letter = _mk_options(rng, correct,
                                           ["نه، فقط متشابه‌اند", "بله — حالت ض‌ض‌زا", "بله — حالت زا‌ض‌زا"])
                expl = f"سه ضلع {a}، {b}، {c} در هر دو قطعه یکی است: ض‌ض‌ض."
            out.append(_q(rng, matn, opts, letter, expl, d, t, "اول ببین کدام داده‌ها برابرند، بعد حالت را نام ببر"))
        else:
            kind = i % 2
            if kind == 0:
                a, b, c = rng.choice([(3, 4, 5), (6, 8, 10), (5, 12, 13), (8, 15, 17)])
                correct = "بله (ض‌ض‌ض)"
                opts, letter = _mk_options(rng, correct, ["نه، زا‌زا‌زا فقط", "نه، داده کافی نیست", "فقط متشابه‌اند"])
                out.append(_q(rng, f"دو مثلث با اضلاع {a},{b},{c} و {a},{b},{c}. هم‌نهشت‌اند؟", opts, letter,
                               "سه ضلع برابر = هم‌نهشتی تضمین‌شده.", d, t, "حالت ض‌ض‌ض"))
            else:
                ang1 = rng.randint(30, 70)
                ang2 = 180 - ang1 - rng.randint(30, 60)
                ang3 = 180 - ang1 - ang2
                correct = _fa_num(ang3)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, ang3))
                out.append(_q(rng, f"در مثلثی دو زاویه {ang1} و {ang2} درجه است. زاویه‌ی سوم چند درجه است؟",
                               opts, letter, f"{180} − {ang1} − {ang2} = {ang3}", d, t, "مجموع زوایا ۱۸۰"))
    return out


def _gen_topic11(rng) -> list:  # ریشه‌گیری
    squares = {n: n * n for n in range(4, 41)}
    out = []
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        if t == "کلامی":
            n, sq = rng.choice(list(squares.items()))
            correct = _fa_num(n)
            opts, letter = _mk_options(rng, correct, _num_distractors(rng, n))
            out.append(_q(rng, f"زمین مربعی با مساحت {sq} متر مربع. هر ضلع چند متر است؟", opts, letter,
                           f"\\sqrt{{{sq}}} = {n}", d, t, "ضلع = جذر مساحت"))
        elif t == "مفهومی":
            kind = i % 2
            n, sq = rng.choice(list(squares.items()))
            if kind == 0:
                correct = _fa_num(n)
                opts, letter = _mk_options(rng, correct, [_fa_num(-n), _fa_num(sq), _fa_num(2 * n)])
                out.append(_q(rng, f"\\sqrt{{{sq}}} = ?", opts, letter, f"{n}×{n}={sq}", d, t, "مربع کامل‌ها را بشناس"))
            else:
                lo = n - 1 if n > 1 else 1
                correct = f"بین {lo} و {n}"
                opts, letter = _mk_options(rng, correct, [f"بین {n} و {n + 1}", f"دقیقاً {n}", f"بین {lo - 1} و {lo}"])
                not_sq = n * n + rng.randint(1, 2 * n - 1)
                out.append(_q(rng, f"\\sqrt{{{not_sq}}} بین کدام دو عدد صحیح است؟", opts, letter,
                               f"{lo}^2={lo * lo} و {n}^2={n * n}؛ پس جذر بینشان است.", d, t, "دو مربع کامل اطراف را پیدا کن"))
        else:
            kind = i % 3
            n, sq = rng.choice(list(squares.items()))
            if kind == 0:
                correct = _fa_num(n + 1)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, n + 1))
                out.append(_q(rng, f"\\sqrt{{{sq}}} + 1 = ?", opts, letter, f"{n}+1={n + 1}", d, t, "اول جذر، بعد جمع"))
            elif kind == 1:
                m, m_sq = rng.choice(list(squares.items()))
                correct = _fa_num(n + m)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, n + m))
                out.append(_q(rng, f"\\sqrt{{{sq}}} + \\sqrt{{{m_sq}}} = ?", opts, letter,
                               f"{n}+{m}={n + m}", d, t, "جذرها را جدا حساب کن"))
            else:
                correct = _fa_num(n * 2)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, n * 2))
                out.append(_q(rng, f"\\sqrt{{{sq}}} × 2 = ?", opts, letter, f"{n}×2={n * 2}", d, t, "جذر سپس ضرب"))
    return out


def _gen_topic12(rng) -> list:  # تناسب و درصد
    out = []
    RR = [(20, 60), (40, 120), (80, 250), (150, 500), (300, 900)]
    percents = [10, 15, 20, 25, 30, 40, 50, 60, 75]
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        lo, hi = RR[_tier_of(i)]
        if t == "کلامی":
            kind = i % 3
            if kind == 0:
                price = rng.randint(lo, hi) * 1000
                p = rng.choice(percents)
                disc = price * p // 100
                correct = _fa_num(disc)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, disc))
                ctx = _pick(rng, [
                    f"قیمت کالایی {price} تومان است. با {p}٪ تخفیف، چند تومان تخفیف می‌گیریم؟",
                    f"فروشگاهی روی کالای {price} تومانی {p}٪ تخفیف می‌دهد. مبلغ تخفیف؟",
                    f"یک مغازه‌دار {p}٪ از فروش {price} تومانی روزانه را اجاره می‌دهد. مبلغ اجاره؟",
                ], i)
                out.append(_q(rng, ctx, opts, letter, f"{p}٪ از {price} = {price}×{p}/100 = {disc}", d, t, "درصد ÷ ۱۰۰ × کل"))
            elif kind == 1:
                total = rng.randint(3, 12) * 100  # grams etc
                a, b = rng.randint(1, 4), rng.randint(1, 4)
                s = a + b
                share = total // s * a if total % s == 0 else round(total / s * a, 1)
                correct = _fmt(share)
                opts, letter = _mk_options(rng, correct, [_fmt(round(total / s * b, 1)), _fmt(total // s), _fmt(a * b)])
                out.append(_q(rng, f"مقدار {total} گرم آجیل بین دو نفر به نسبت {a}:{b} تقسیم می‌شود. سهم نفر اول چند گرم است؟",
                               opts, letter, f"{a}+{b}={s}؛ سهم = {total}×{a}/{s} = {correct}", d, t, "نسبت را به قسمت‌های مساوی تبدیل کن"))
            else:
                items = rng.choice([(3, 7500), (5, 12000), (2, 3000), (4, 6800)])
                n, price = items
                x = rng.choice([k for k in range(2, 11) if k != n])
                unit = price // n
                ans = unit * x
                correct = _fa_num(ans)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, ans))
                out.append(_q(rng, f"اگر {n} دفتر {price} تومان باشد، {x} دفتر چند تومان است؟", opts, letter,
                               f"قیمت واحد {unit} تومان؛ {x} دفتر = {unit}×{x} = {ans}", d, t, "اول قیمت واحد"))
        elif t == "مفهومی":
            kind = i % 3
            if kind == 0:
                p = rng.choice([25, 50, 75, 10, 20])
                correct = f"\\frac{{{p}}}{{100}}"
                opts, letter = _mk_options(rng, correct, [f"\\frac{{100}}{{{p}}}", f"\\frac{{{p}}}{{10}}", f"\\frac{{1}}{{{p}}}"])
                out.append(_q(rng, f"{p}٪ به شکل کسر کدام است؟", opts, letter, "درصد یعنی تقسیم بر ۱۰۰", d, t, "٪ = /100"))
            elif kind == 1:
                correct = "قیمت واحد"
                opts, letter = _mk_options(rng, correct, ["قیمت کل", "درصد تخفیف", "وزن بسته"])
                out.append(_q(rng, "برای مقایسه‌ی به صرفه بودن دو بسته با وزن‌های متفاوت از چه چیزی استفاده می‌کنیم؟",
                               opts, letter, "قیمت هر واحد (مثلاً هر گرم) مقایسه‌ی عادلانه می‌دهد.", d, t, "قیمت ÷ مقدار"))
            else:
                p = rng.choice(percents)
                correct = _fmt(p / 100)
                opts, letter = _mk_options(rng, correct, [_fmt(p * 100), _fmt(p / 10), f"\\frac{{1}}{{{p}}}"])
                out.append(_q(rng, f"{p}٪ به شکل عدد اعشاری چند است؟", opts, letter, f"{p}/100 = {p / 100}", d, t, "ممیز دو خانه به چپ"))
        else:
            kind = i % 2
            if kind == 0:
                price = rng.randint(50, 200) * 1000
                p1, p2 = rng.choice([10, 20]), rng.choice([10, 20, 25])
                final = price * (100 - p1) / 100 * (100 - p2) / 100
                correct = _fmt(round(final))
                opts, letter = _mk_options(rng, correct, [_fmt(round(price * (100 - p1 - p2) / 100)), _fmt(round(final * 1.05)), _fmt(round(final / 1.05))])
                out.append(_q(rng, f"کالای {price} تومانی اول {p1}٪ تخفیف و سپس روی قیمت جدید {p2}٪ تخفیف می‌خورد. قیمت نهایی؟",
                               opts, letter, f"{price}×{(100 - p1) / 100}×{(100 - p2) / 100} = {correct}", d, t, "تخفیف‌ها روی هم اعمال می‌شوند"))
            else:
                p = rng.choice([20, 25, 50])
                x = rng.choice([40, 60, 80, 120])
                whole = x * 100 / p
                correct = _fmt(round(whole))
                opts, letter = _mk_options(rng, correct, [_fmt(round(whole * 2)), _fmt(round(whole / 2)), _fmt(x * p)])
                out.append(_q(rng, f"{p}٪ یک عدد برابر {x} است. آن عدد چند است؟", opts, letter,
                               f"{x}×100/{p} = {correct}", d, t, "عدد کل = مقدار×۱۰۰÷درصد"))
    return out


def _gen_topic13(rng) -> list:  # الگوها و دنباله‌ها
    out = []
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        if t == "کلامی":
            kind = i % 2
            if kind == 0:
                start = rng.randint(2, 9)
                step = rng.randint(2, 7 + _tier_of(i))
                rows = rng.randint(4, 12)
                nth = start + (rows - 1) * step
                correct = _fa_num(nth)
                opts, letter = _mk_options(rng, correct, [_fa_num(start + rows * step), _fa_num(nth - step), _fa_num(nth + 1)])
                out.append(_q(rng, f"ردیف اول سالن {start} صندلی دارد و هر ردیف {step} صندلی بیشتر از ردیف قبل. صندلی‌های ردیف {rows} چند است؟",
                               opts, letter, f"a_{rows} = {start} + ({rows}-1)×{step} = {nth}", d, t, "اولین جمله + (n−1)×قدر نسبت"))
            else:
                a = rng.randint(2, 5)
                r = rng.choice([2, 2, 3])
                n = rng.randint(3, 6 + _tier_of(i))
                val = a * r ** (n - 1)
                correct = _fa_num(val)
                opts, letter = _mk_options(rng, correct, [_fa_num(a * r * n), _fa_num(a + r * n), _fa_num(val // r)])
                out.append(_q(rng, f"یک ورق کاغذ را هر بار {r} لایه می‌کنیم. اگر شروع {a} لایه باشد، بعد از {n} مرحله چند لایه داریم؟",
                               opts, letter, f"هندسی با قدرنسبت {r}: {a}×{r}^{{{n - 1}}} = {val}", d, t, "هر مرحله ضرب در قدرنسبت"))
        elif t == "مفهومی":
            kind = i % 3
            if kind == 0:
                step = rng.randint(2, 9)
                correct = "قدر نسبت ثابت (حسابی)"
                opts, letter = _mk_options(rng, correct, ["قدرنسبت متغیر", "هندسی با قدرنسبت ۲", "بدون الگو"])
                out.append(_q(rng, f"دنباله 3، {3 + step}، {3 + 2 * step}، {3 + 3 * step}، … چه الگویی دارد؟", opts, letter,
                               "هر جمله به اندازه‌ی ثابت اضافه می‌شود.", d, t, "اختلاف جمله‌های متوالی را چک کن"))
            elif kind == 1:
                a1 = rng.randint(2, 5)
                r = rng.randint(2, 3)
                correct = "هندسی"
                opts, letter = _mk_options(rng, correct, ["حسابی", "فیبوناچی", "بدون الگو"])
                out.append(_q(rng, f"دنباله {a1}، {a1 * r}، {a1 * r * r}، … که هر جمله {r} برابر قبلی است، چه نام دارد؟",
                               opts, letter, "ضرب ثابت ← هندسی", d, t, "تقسیم یا ضرب؟"))
            else:
                correct = f"a_n = 2n + 1"
                opts, letter = _mk_options(rng, correct, ["a_n = 2n − 1", "a_n = n + 1", "a_n = 3n"])
                out.append(_q(rng, "دنباله ۳، ۵، ۷، ۹، … با کدام فرمول داده می‌شود؟", opts, letter,
                               "جمله‌ی اول ۳ و قدرنسبت ۲: a_n = 2n+1", d, t, "n=1 بگذار و چک کن"))
        else:
            kind = i % 2
            if kind == 0:
                a = rng.randint(1, 8)
                step = rng.randint(2, 9)
                n = rng.randint(5, 15)
                nth = a + (n - 1) * step
                correct = _fa_num(nth)
                opts, letter = _mk_options(rng, correct, [_fa_num(nth + step), _fa_num(nth - step), _fa_num(a + n * step)])
                out.append(_q(rng, f"در دنباله‌ی حسابی با جمله‌ی اول {a} و قدر نسبت {step}، جمله‌ی {n}ام چند است؟", opts, letter,
                               f"{a} + ({n}-1)×{step} = {nth}", d, t, "a_n = a_1 + (n−1)d"))
            else:
                a = rng.randint(1, 6)
                r = rng.choice([2, 3])
                n = rng.randint(3, 6)
                val = a * r ** (n - 1)
                correct = _fa_num(val)
                opts, letter = _mk_options(rng, correct, [_fa_num(a * r ** n), _fa_num(a + r * n), _fa_num(val * r)])
                out.append(_q(rng, f"دنباله‌ی هندسی با جمله‌ی اول {a} و قدرنسبت {r}. جمله‌ی {n}ام؟", opts, letter,
                               f"{a}×{r}^{{{n - 1}}} = {val}", d, t, "a_n = a_1·r^(n−1)"))
    return out


def _gen_topic14(rng) -> list:  # محیط و مساحت
    out = []
    RR = [(2, 8), (3, 12), (5, 18), (8, 25), (10, 40)]
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        lo, hi = RR[_tier_of(i)]
        if t == "کلامی":
            kind = i % 3
            a, b = rng.randint(lo, hi), rng.randint(lo, hi)
            if kind == 0:
                area = a * b
                correct = _fa_num(area)
                opts, letter = _mk_options(rng, correct, [_fa_num(2 * (a + b)), _fa_num(a + b), _fa_num(area * 2)])
                out.append(_q(rng, f"یک اتاق {a} در {b} متر است. مساحتش چند متر مربع است؟", opts, letter,
                               f"{a}×{b} = {area}", d, t, "مساحت مستطیل = طول×عرض"))
            elif kind == 1:
                per = 2 * (a + b)
                cost = per * 1000
                correct = _fa_num(cost)
                opts, letter = _mk_options(rng, correct, [_fa_num((a + b) * 1000), _fa_num(per), _fa_num(cost * 2)])
                out.append(_q(rng, f"باغی {a}×{b} متر می‌خواهیم دورش حصار بکشیم؛ هر متر {1000} تومان. هزینه؟", opts, letter,
                               f"محیط = 2×({a}+{b}) = {per}؛ هزینه = {per}×1000 = {cost}", d, t, "اول محیط، بعد قیمت واحد"))
            else:
                h = rng.randint(2, 9)
                base = a
                area = base * h / 2
                correct = _fmt(area)
                opts, letter = _mk_options(rng, correct, [_fmt(base * h), _fmt(base + h), _fmt(area * 2)])
                out.append(_q(rng, f"مثلثی با قاعده {base} و ارتفاع {h} — مساحت؟", opts, letter,
                               f"{base}×{h}/2 = {correct}", d, t, "مساحت مثلث = قاعده×ارتفاع÷۲"))
        elif t == "مفهومی":
            kind = i % 3
            if kind == 0:
                correct = "متر مربع"
                opts, letter = _mk_options(rng, correct, ["متر", "متر مکعب", "لیتر"])
                out.append(_q(rng, "مساحت با چه واحدی سنجیده می‌شود؟", opts, letter, "مساحت دوبعدی است.", d, t, "دو بُعد = مربع"))
            elif kind == 1:
                correct = "همان محیط، مساحت‌های متفاوت"
                opts, letter = _mk_options(rng, correct, ["همان مساحت، محیط متفاوت", "محیط و مساحت هر دو برابر", "هیچ‌کدام"])
                out.append(_q(rng, "دو مستطیل با محیط یکسان چه رابطه‌ای در مساحت دارند؟", opts, letter,
                               "محیط ثابت ≠ مساحت ثابت؛ مثلاً 1×9 و 5×5 هر دو محیط ۲۰ دارند ولی مساحت ۹ و ۲۵.", d, t, "مثال بزن!"))
            else:
                correct = "سانتی‌متر"
                opts, letter = _mk_options(rng, correct, ["سانتی‌متر مربع", "سانتی‌متر مکعب", "بی‌واحد"])
                out.append(_q(rng, "محیط شکل با چه واحدی بیان می‌شود؟", opts, letter, "محیط طول است؛ واحد یک‌بعدی.", d, t, "محیط = طول"))
        else:
            kind = i % 2
            if kind == 0:
                a = rng.randint(lo, hi)
                b1 = rng.randint(2, 6)
                b2 = b1 + rng.randint(2, 6)
                h = rng.randint(2, 9)
                area = (b1 + b2) * h / 2
                correct = _fmt(area)
                opts, letter = _mk_options(rng, correct, [_fmt((b1 + b2) * h), _fmt(b1 * b2 * h / 2), _fmt((b1 + b2 + h) / 2)])
                out.append(_q(rng, f"مساحت ذوزنقه با قاعده‌های {b1} و {b2} و ارتفاع {h} چند است؟", opts, letter,
                               f"({b1}+{b2})×{h}/2 = {correct}", d, t, "میانگین قاعده‌ها × ارتفاع"))
            else:
                a = rng.randint(3, 12)
                correct = _fa_num(a * a)
                opts, letter = _mk_options(rng, correct, [_fa_num(4 * a), _fa_num(2 * a), _fmt(a * a / 2)])
                out.append(_q(rng, f"مساحت مربعی با ضلع {a} چند است؟", opts, letter, f"{a}^2 = {a * a}", d, t, "ضلع به توان ۲"))
    return out


def _gen_topic15(rng) -> list:  # حجم و مساحت سطح
    out = []
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        a = rng.randint(2, 6 + _tier_of(i) * 2)
        b = rng.randint(2, 6 + _tier_of(i) * 2)
        c = rng.randint(2, 6 + _tier_of(i) * 2)
        if t == "کلامی":
            kind = i % 3
            if kind == 0:
                vol = a ** 3
                correct = _fa_num(vol)
                opts, letter = _mk_options(rng, correct, [_fa_num(6 * a * a), _fa_num(a * a), _fa_num(3 * a)])
                out.append(_q(rng, f"مکعبی با ضلع {a} سانتی‌متر. حجمش چند سانتی‌متر مکعب است؟", opts, letter,
                               f"{a}^3 = {vol}", d, t, "حجم مکعب = ضلع³"))
            elif kind == 1:
                vol = a * b * c
                correct = _fa_num(vol)
                opts, letter = _mk_options(rng, correct, [_fa_num(2 * (a * b + a * c + b * c)), _fa_num(a + b + c), _fa_num(a * b)])
                ctx = _pick(rng, [
                    f"جعبه‌ای به ابعاد {a}×{b}×{c} سانتی‌متر. حجمش؟",
                    f"استخری {a}×{b} متر با عمق {c} متر. چند متر مکعب آب می‌گیرد؟",
                    f"اتاقی {a}×{b} متر با ارتفاع {c} متر. حجم هوای داخل آن؟",
                ], i)
                out.append(_q(rng, ctx, opts, letter, f"{a}×{b}×{c} = {vol}", d, t, "حجم متوازی‌السطوح = طول×عرض×ارتفاع"))
            else:
                r = rng.randint(2, 7)
                h = rng.randint(3, 10)
                vol = round(3.14 * r * r * h, 1)
                correct = _fmt(vol)
                opts, letter = _mk_options(rng, correct, [_fmt(round(3.14 * r * h, 1)), _fmt(round(2 * 3.14 * r * h, 1)), _fmt(3.14 * r * r)])
                out.append(_q(rng, f"استوانه‌ای شعاع {r} و ارتفاع {h} دارد. حجمش با π=3.14 چند است؟", opts, letter,
                               f"V = πr²h = 3.14×{r * r}×{h} = {correct}", d, t, "V = πr²h"))
        elif t == "مفهومی":
            kind = i % 3
            if kind == 0:
                correct = "متر مکعب"
                opts, letter = _mk_options(rng, correct, ["متر مربع", "متر", "لیتر"])
                out.append(_q(rng, "حجم با چه واحدی سنجیده می‌شود؟", opts, letter, "سه بُعد ← مکعب", d, t, "سه بُعد = مکعب"))
            elif kind == 1:
                correct = "۸ برابر"
                opts, letter = _mk_options(rng, correct, ["۲ برابر", "۴ برابر", "۶ برابر"])
                out.append(_q(rng, "اگر ضلع مکعب ۲ برابر شود حجمش چند برابر می‌شود؟", opts, letter,
                               "۲³ = ۸ برابر", d, t, "توان ۳ در مقیاس"))
            else:
                correct = "۴ برابر"
                opts, letter = _mk_options(rng, correct, ["۶ برابر", "۸ برابر", "۲ برابر"])
                out.append(_q(rng, "مساحت کل سطح مکعب با دو برابر شدن ضلع چند برابر می‌شود؟", opts, letter,
                               "۲² × ۶ وجه = ۴ برابر هر وجه یعنی ۴ برابر کل", d, t, "مساحت با توان ۲ رشد می‌کند"))
        else:
            kind = i % 2
            if kind == 0:
                sa = 6 * a * a
                correct = _fa_num(sa)
                opts, letter = _mk_options(rng, correct, [_fa_num(a ** 3), _fa_num(6 * a), _fa_num(a * a)])
                out.append(_q(rng, f"مساحت کل سطح مکعب با ضلع {a} چند است؟", opts, letter,
                               f"۶×{a * a} = {sa}", d, t, "۶ وجه مساوی"))
            else:
                sa = 2 * (a * b + a * c + b * c)
                correct = _fa_num(sa)
                opts, letter = _mk_options(rng, correct, [_fa_num(a * b * c), _fa_num(a * b + a * c + b * c), _fa_num(4 * (a + b + c))])
                out.append(_q(rng, f"مساحت کل سطح جعبه {a}×{b}×{c} چند است؟", opts, letter,
                               f"2({a}{b}+{a}{c}+{b}{c}) = {sa}", d, t, "۶ وجه: سه جفت مساوی"))
    return out


def _gen_topic16(rng) -> list:  # زوایای خطوط موازی — راند ۱۵: چندقدمی + زمینهٔ واقعی
    out = []
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        if t == "کلامی":
            ang = rng.randint(30, 80)
            kind = i % 3
            if kind == 0:
                # متجاوی داخلی → مکمل (جمع ۱۸۰)
                correct = _fa_num(180 - ang)
                opts, letter = _mk_options(rng, correct, [_fa_num(ang), _fa_num(90 - ang), _fa_num(2 * ang)])
                ctx = _pick(rng, [
                    f"تیرهای افقی سقف شیروانی موازی‌اند؛ تیر مورب با تیر اول زاویهٔ {ang} درجه می‌سازد. زاویهٔ متجاوی داخلیِ تیر مورب با تیر دوم چند درجه است؟",
                    f"پله‌های نردبان مثل دو خط موازی‌اند؛ بازوی متقاطع با پلهٔ اول زاویهٔ {ang} درجه دارد. زاویهٔ متجاوی داخلی آن با پلهٔ دوم چند درجه است؟",
                ], i)
                out.append(_q(rng, ctx, opts, letter,
                               f"متجاوی داخلی: جمع دو زاویه ۱۸۰ است → {180}−{ang} = {correct}", d, t, "متجاوی داخلی = مکمل"))
            elif kind == 1:
                # متناظر/متبادل → برابر، با زمینهٔ واقعی
                correct = _fa_num(ang)
                opts, letter = _mk_options(rng, correct, [_fa_num(180 - ang), _fa_num(90 - ang), _fa_num(ang + 20)])
                ctx = _pick(rng, [
                    f"ریل‌های قطار موازی با سه‌راهی بریده شده‌اند؛ زاویهٔ ریل اول با سه‌راهی {ang} درجه است. زاویهٔ متناظر آن روی ریل دوم چند درجه است؟",
                    f"دو راهروی موازی مدرسه با راهروی متقاطعی بریده شده‌اند؛ زاویهٔ تلاقی {ang} درجه است. زاویهٔ متبادل داخلی با آن چند درجه است؟",
                ], i)
                out.append(_q(rng, ctx, opts, letter,
                               "متناظر و متبادل داخلی هر دو برابرند.", d, t, "متناظر/متبادل = برابر"))
            else:
                # چندقدمی: متناظر → سپس متجاوی داخلی
                correct = _fa_num(180 - ang)
                opts, letter = _mk_options(rng, correct, [_fa_num(ang), _fa_num(180 - 2 * ang), _fa_num(90)])
                out.append(_q(rng, f"سقف شیروانی: تیر مورب با تیر افقی اول زاویهٔ {ang} درجه می‌سازد. تیر افقی دوم موازیِ اول است؛ "
                               f"زاویهٔ متجاوی داخلی تیر مورب با تیر دوم چند درجه است؟",
                               opts, letter,
                               f"اول متناظر: همان {ang} درجه؛ بعد متجاوی داخلی: {180}−{ang} = {correct}.", d, t,
                               "دو قانون پشت هم: متناظر → متجاوی داخلی"))
        elif t == "مفهومی":
            kind = i % 3
            if kind == 0:
                correct = "برابر"
                opts, letter = _mk_options(rng, correct, ["مکمل (جمع ۹۰)", "متجاوی (جمع ۱۸۰)", "هیچ رابطه‌ای"])
                out.append(_q(rng, "دو زاویه‌ی متناظر روی خطوط موازی چه رابطه‌ای دارند؟", opts, letter,
                               "متناظرها برابرند", d, t, "حالت‌های برابر: متناظر، متبادل، قرینه"))
            elif kind == 1:
                correct = "۱۸۰ درجه"
                opts, letter = _mk_options(rng, correct, ["۹۰ درجه", "۳۶۰ درجه", "بستگی به قاطع دارد"])
                out.append(_q(rng, "مجموع دو زاویه‌ی متجاوی داخلی چقدر است؟", opts, letter,
                               "متجاوی داخلی مکمل روی خط صاف‌اند: ۱۸۰", d, t, "متجاوی داخلی = ۱۸۰"))
            else:
                correct = "۹۰ درجه"
                opts, letter = _mk_options(rng, correct, ["۴۵ درجه", "۱۸۰ درجه", "۶۰ درجه"])
                out.append(_q(rng, "زاویه‌ی بین قاطع عمود بر دو خط موازی چند درجه است؟", opts, letter,
                               "عمود یعنی ۹۰", d, t, "⊥ = ۹۰"))
        elif t == "استدلالی":
            kind = i % 3
            if kind == 0:
                ang = rng.randint(35, 75)
                x = 180 - ang
                correct = f"x = {x}"
                opts, letter = _mk_options(rng, correct, [f"x = {ang}", f"x = 90 − {ang} = {90 - ang}", f"x = 2×{ang}"])
                out.append(_q(rng, f"دو خط موازی با قاطع؛ زاویه‌ی a برابر {ang} درجه و زاویه‌ی x هم‌سایه‌ی آن روی خط صاف. x چند است؟",
                               opts, letter, f"روی خط صاف: x + {ang} = 180 → x = {x}", d, t, "خط صاف = ۱۸۰"))
            elif kind == 1:
                # زنجیرهٔ استدلال جبری: متناظرها مساوی → معادلهٔ x
                x = rng.randint(15, 45)
                a1, a2 = 2, 3
                b1 = rng.randint(max(30, x + 20), 60 + x)  # b1 - b2 = x و b2 > 0
                b2 = b1 - x
                correct = f"x = {x}"
                opts, letter = _mk_options(rng, correct,
                                                           [f"x = {b1 + b2}", f"x = {x + 5}", f"x = {180 - x}"])
                out.append(_q(rng, f"دو خط موازی با قاطع: یک زاویه ({a1}x + {b1})° و زاویهٔ متناظر آن ({a2}x + {b2})° است. "
                               f"با استدلال «متناظرها برابرند»، x چند است؟",
                               opts, letter,
                               f"{a1}x+{b1}={a2}x+{b2} → x={b1}-{b2}={x}", d, t, "متناظرها را مساوی بگذار"))
            else:
                a = rng.randint(25, 65)
                b = 180 - 2 * a
                correct = f"{b} درجه"
                opts, letter = _mk_options(rng, correct, [f"{a} درجه", f"{90 - a} درجه", f"{180 - a} درجه"])
                out.append(_q(rng, f"سه زاویه روی یک خط راست عبارت‌اند از: {a}، x و {a} درجه. مقدار x چند درجه است؟",
                               opts, letter, f"x = 180 − {a} − {a} = {b}", d, t, "روی خط صاف جمع ۱۸۰"))
        else:
            ang = rng.randint(30, 85)
            correct = _fa_num(ang)
            opts, letter = _mk_options(rng, correct, [_fa_num(180 - ang), _fa_num(90 - ang), _fa_num(ang // 2)])
            out.append(_q(rng, f"دو خط موازی با قاطع: زاویه‌ی قرینه (روبه‌رو) به زاویه‌ی {ang} درجه چند درجه است؟",
                           opts, letter, "قرینه (متحاذی رأسی) برابر است", d, t, "قرینه‌ی رأسی = برابر"))
    return out


def _gen_topic17(rng) -> list:  # تشابه و مقیاس
    out = []
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        if t == "کلامی":
            kind = i % 3
            if kind == 0:
                h1 = rng.randint(2, 6)
                s1 = rng.randint(2, 6)
                ratio = rng.choice([2, 3, 4])
                h2 = h1 * ratio
                correct = _fa_num(s1 * ratio)
                opts, letter = _mk_options(rng, correct, [_fa_num(s1 + ratio), _fa_num(s1 * ratio * 2), _fa_num(ratio)])
                out.append(_q(rng, f"میله‌ای به بلندی {h1} متر سایه‌ای به طول {s1} دارد. در همان ساعت میله‌ی {h2} متری چند متر سایه دارد؟",
                               opts, letter, f"نسبت بلندی {ratio}؛ سایه هم {s1}×{ratio} = {correct}", d, t, "مثلث‌های متشابه"))
            elif kind == 1:
                real_km = rng.choice([5, 10, 20, 50])
                scale = rng.choice([100000, 200000, 500000])
                cm = real_km * 100000 / scale
                correct = _fmt(round(cm, 1))
                opts, letter = _mk_options(rng, correct, [_fmt(round(cm * 2, 1)), _fmt(round(cm / 2, 1)), _fmt(round(real_km * scale / 100000, 1))])
                out.append(_q(rng, f"روی نقشه با مقیاس 1:{scale}، فاصله‌ی دو شهر {real_km} کیلومتر است. فاصله روی نقشه چند سانتی‌متر؟",
                               opts, letter, f"{real_km}km = {real_km * 100000}cm ÷ {scale} = {correct}", d, t, "واحد‌ها را به سانتی‌متر بیاور"))
            else:
                model_r = rng.choice([10, 20, 25, 50])
                real = rng.randint(2, 8) * 100
                model = real / model_r
                correct = _fmt(round(model, 1))
                opts, letter = _mk_options(rng, correct, [_fmt(round(model * model_r / 10, 1)), _fmt(round(real * model_r / 100, 1)), _fmt(round(model / 2, 1))])
                out.append(_q(rng, f"ماکتی از ساختمانی {real} سانتی‌متری با مقیاس 1:{model_r} ساخته می‌شود. ارتفاع ماکت؟",
                               opts, letter, f"{real} ÷ {model_r} = {correct}", d, t, "مقیاس = تقسیم"))
        elif t == "مفهومی":
            kind = i % 3
            if kind == 0:
                correct = "برابر"
                opts, letter = _mk_options(rng, correct, ["مکمل", "متجاوی", "متغیر"])
                out.append(_q(rng, "در دو مثلث متشابه، زاویه‌های متناظر چگونه‌اند؟", opts, letter,
                               "تشابه: زاویه‌ها برابر، ضلع‌ها متناسب", d, t, "زاویه برابر"))
            elif kind == 1:
                k = rng.choice([2, 3, 4])
                correct = f"{k * k} برابر"
                opts, letter = _mk_options(rng, correct, [f"{k} برابر", f"{k * k * k} برابر", "برابر نمی‌شود"])
                out.append(_q(rng, f"اگر نسبت تشابه دو شکل {k} باشد، نسبت مساحتشان چند است؟", opts, letter,
                               "مساحت با توان ۲: {k}² = " + f"{k * k}", d, t, "مساحت ← مربع نسبت"))
            else:
                correct = "متناسب"
                opts, letter = _mk_options(rng, correct, ["برابر", "عمود", "موازی"])
                out.append(_q(rng, "در دو مثلث متشابه، ضلع‌های متناظر چگونه‌اند؟", opts, letter,
                               "ضلع‌ها با نسبت ثابت متناسب‌اند", d, t, "نسبت ثابت"))
        else:
            kind = i % 2
            if kind == 0:
                a1 = rng.randint(2, 8)
                k = rng.choice([2, 3, 4])
                a2 = a1 * k
                b1 = rng.randint(3, 10)
                b2 = b1 * k
                correct = _fa_num(b2)
                opts, letter = _mk_options(rng, correct, [_fa_num(b1 + k), _fa_num(b1 * k + 1), _fa_num(b2 + k)])
                out.append(_q(rng, f"دو مثلث متشابه؛ یک ضلع اولی {a1} و متناظرش در دومی {a2}. ضلع {b1} در مثلث دوم چند است؟",
                               opts, letter, f"نسبت {a2}/{a1} = {k}؛ ضلع دوم = {b1}×{k} = {b2}", d, t, "نسبت را پیدا کن"))
            else:
                h_person = rng.choice([150, 160, 170, 180])
                s_person = rng.choice([100, 120, 150])
                ratio = rng.choice([2, 3])
                s_tree = s_person * ratio
                correct = _fa_num(s_tree)
                opts, letter = _mk_options(rng, correct, [_fa_num(s_person * ratio + 10), _fa_num(s_tree // 2), _fa_num(h_person * ratio)])
                out.append(_q(rng, f"قد شخصی {h_person} سانتی‌متر و سایه‌اش {s_person} است. سایه‌ی درختی {ratio} برابر قد شخص چند است؟",
                               opts, letter, f"نسبت بلندی {ratio} → سایه {s_person}×{ratio} = {s_tree}", d, t, "مثلث‌های متشابه سایه"))
    return out


def _gen_topic18(rng) -> list:  # نماد علمی و توان صحیح
    out = []
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        if t == "کلامی":
            kind = i % 3
            if kind == 0:
                mant = rng.choice([1, 2, 3, 4, 5, 6, 8])
                exp = rng.randint(4, 9)
                val = mant * 10 ** exp
                correct = _fa_num(val)
                opts, letter = _mk_options(rng, correct, [_fa_num(mant * 10 ** (exp - 1)), _fa_num(mant * 10 ** (exp + 1)), _fa_num(val + 10 ** exp)])
                ctx = _pick(rng, [
                    f"فاصله‌ی یک ستاره {mant}×10^{exp} کیلومتر است. این عدد چند کیلومتر است؟",
                    f"جمعیت یک کشور {mant}×10^{exp} نفر است. این عدد چند نفر است؟",
                    f"یک ذره {mant}×10^{exp} اتم دارد. این عدد چند است؟",
                ], i)
                out.append(_q(rng, ctx, opts, letter, f"{mant}×10^{exp} = {val}", d, t, "ممیز را به اندازه‌ی توان جابه‌جا کن"))
            elif kind == 1:
                n = rng.randint(2, 5)
                neg = -n
                val = 10 ** n
                correct = f"\\frac{{1}}{{{val}}}"
                opts, letter = _mk_options(rng, correct, [f"10^{{{n}}}", f"\\frac{{1}}{{{n}}}", f"-{val}"])
                out.append(_q(rng, f"10^{neg} برابر است با:", opts, letter, f"توان منفی = معکوس: 1/{val}", d, t, "منفی یعنی معکوس"))
            else:
                exp = rng.randint(2, 6)
                neg = -exp
                correct = f"\\frac{{1}}{{{2 ** exp}}}"
                opts, letter = _mk_options(rng, correct, [f"\\frac{{1}}{{{exp}}}", f"{2 * exp}", f"-{2 ** exp}"])
                out.append(_q(rng, f"2^{neg} برابر است با:", opts, letter, f"2^-{exp} = 1/2^{exp} = {correct}", d, t, "توان منفی = معکوس"))
        elif t == "مفهومی":
            kind = i % 3
            if kind == 0:
                correct = "a×10^n با 1 ≤ a < 10"
                opts, letter = _mk_options(rng, correct, ["a×10^n با هر a", "a×n با a صحیح", "10^a با a دلخواه"])
                out.append(_q(rng, "شکل استاندارد نماد علمی کدام است؟", opts, letter,
                               "a بین ۱ و ۱۰ و توان ۱۰ صحیح", d, t, "a باید یک رقمی باشد"))
            elif kind == 1:
                correct = "توان ۱ واحد کم می‌شود"
                opts, letter = _mk_options(rng, correct, ["توان ۱ واحد زیاد می‌شود", "برابر ۱ می‌شود", "نیمی می‌شود"])
                out.append(_q(rng, "وقتی عددی را بر ۱۰ تقسیم می‌کنیم، در نماد علمی توان ۱۰ چه می‌شود؟", opts, letter,
                               "تقسیم بر ۱۰ = یک پله کوچک‌تر", d, t, "هر ÷۱۰ یک توان کمتر"))
            else:
                correct = "عدد بزرگ‌تر"
                opts, letter = _mk_options(rng, correct, ["عدد کوچک‌تر", "همان عدد", "قرینه‌ی عدد"])
                out.append(_q(rng, "توان مثبت ۱۰ بزرگ‌تر از ۱ چه اثری روی عدد دارد؟", opts, letter,
                               "۱۰ به توان مثبت = بزرگ‌تر از ۱", d, t, "۱۰×۱۰×..."))
        else:
            kind = i % 2
            if kind == 0:
                a1, a2 = rng.choice([2, 3, 4]), rng.choice([2, 3, 5])
                e1, e2 = rng.randint(2, 5), rng.randint(2, 5)
                mant = a1 * a2
                exp = e1 + e2
                if mant >= 10:
                    mant //= 10
                    exp += 1
                correct = f"{mant}×10^{exp}"
                opts, letter = _mk_options(rng, correct, [f"{a1 * a2}×10^{e1 + e2}", f"{mant}×10^{e1 * e2}", f"{mant}×10^{exp - 1}"])
                out.append(_q(rng, f"({a1}×10^{e1}) × ({a2}×10^{e2}) چند است؟ (استاندارد)", opts, letter,
                               f"ضرب aها و جمع توان‌ها؛ سپس استانداردسازی = {correct}", d, t, "a×a و ۱۰^e۱+e۲"))
            else:
                e1 = rng.randint(3, 8)
                correct = f"10^{e1 - 2}"
                opts, letter = _mk_options(rng, correct, [f"10^{e1 + 2}", f"10^{e1}", f"10^{2 * e1}"])
                out.append(_q(rng, f"\\frac{{10^{e1}}}{{100}} چند است؟", opts, letter,
                               f"100 = 10^2؛ تفریق توان‌ها: 10^{{{e1}−2}} = {correct}", d, t, "۱۰۰ = ۱۰²"))
    return out


def _gen_topic19(rng) -> list:  # مختصات و خط
    out = []
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        if t == "کلامی":
            kind = i % 3
            m = rng.choice([2, 3, 4, 5])
            x = rng.randint(2, 9)
            b = rng.randint(1, 12)
            y = m * x + b
            if kind == 0:
                correct = _fa_num(y)
                opts, letter = _mk_options(rng, correct, _num_distractors(rng, y))
                out.append(_q(rng, f"کرایه‌ی تاکسی {b} هزار تومان پایه و {m} هزار تومان به‌ازای هر کیلومتر است. کرایه‌ی {x} کیلومتر چند است؟",
                               opts, letter, f"y = {m}x + {b} در x={x}: {y}", d, t, "y = mx + b"))
            elif kind == 1:
                correct = f"y = {m}x + {b}"
                opts, letter = _mk_options(rng, correct, [f"y = {b}x + {m}", f"y = {m}x - {b}", f"y = {m + b}x"])
                out.append(_q(rng, f"خطی شیب {m} و عرض از مبدأ {b} دارد. معادله‌اش؟", opts, letter,
                               f"y = mx + b → y = {m}x + {b}", d, t, "شیب و عرض از مبدأ"))
            else:
                correct = _fa_num(b)
                opts, letter = _mk_options(rng, correct, [_fa_num(b + m), _fa_num(m), _fa_num(b - m)])
                out.append(_q(rng, f"خط y = {m}x + {b} محور y را در چه نقطه‌ای قطع می‌کند؟", opts, letter,
                               f"چون x=0: y = {b}", d, t, "در قطع y، مقدار x صفر است"))
        elif t == "مفهومی":
            kind = i % 3
            if kind == 0:
                correct = "خط افقی"
                opts, letter = _mk_options(rng, correct, ["خط عمودی", "خط مورب", "سهمی"])
                out.append(_q(rng, f"خط y = {rng.randint(1, 9)} چه شکلی است؟", opts, letter,
                               "y ثابت = افقی", d, t, "y ثابت → افقی"))
            elif kind == 1:
                correct = "خط عمودی"
                opts, letter = _mk_options(rng, correct, ["خط افقی", "خط مورب", "دایره"])
                out.append(_q(rng, f"خط x = {rng.randint(-5, 5)} چه شکلی است؟", opts, letter,
                               "x ثابت = عمودی", d, t, "x ثابت → عمودی"))
            else:
                correct = "شیب"
                opts, letter = _mk_options(rng, correct, ["عرض از مبدأ", "مختصات x", "دامنه"])
                out.append(_q(rng, "در معادله‌ی y = mx + b حرف m چه چیزی را نشان می‌دهد؟", opts, letter,
                               "m شیب خط است", d, t, "m = شیب"))
        elif t == "استدلالی":
            kind = i % 2
            if kind == 0:
                x1 = rng.randint(-5, 5)
                y1 = rng.randint(-5, 5)
                m = rng.choice([1, 2, 3])
                x2 = x1 + rng.randint(1, 4)
                y2 = y1 + m * (x2 - x1)
                slope = (y2 - y1) / (x2 - x1)
                correct = _fmt(slope)
                opts, letter = _mk_options(rng, correct, [_fmt(slope + 1), _fmt(slope - 1), _fmt(-slope)])
                out.append(_q(rng, f"شیب خط گذرنده از ({x1}, {y1}) و ({x2}, {y2}) چند است؟", opts, letter,
                               f"({y2}−{y1})/({x2}−{x1}) = {correct}", d, t, "شیب = Δy/Δx"))
            else:
                m = rng.choice([1, 2, 3, 4])
                correct = f"{m}"
                opts, letter = _mk_options(rng, correct, [f"{-m}", f"$\\frac{{1}}{{{m}}}$" if m != 1 else "2", "0"])
                out.append(_q(rng, f"خطی موازی y = {m}x + {rng.randint(1, 9)} شیب چند دارد؟", opts, letter,
                               "موازی‌ها شیب برابر دارند", d, t, "موازی = شیب برابر"))
        else:
            x1 = rng.randint(-5, 5)
            y1 = rng.randint(-5, 5)
            x2 = x1 + rng.randint(1, 4)
            y2 = y1 + rng.randint(-4, 4)
            if y2 == y1:
                y2 += 1
            slope = (y2 - y1) / (x2 - x1)
            correct = _fmt(slope)
            opts, letter = _mk_options(rng, correct, [_fmt(-slope), _fmt(slope * 2), _fmt(slope + 2)])
            out.append(_q(rng, f"شیب خط گذرنده از ({x1}, {y1}) و ({x2}, {y2})؟", opts, letter,
                           f"({y2}−{y1})/({x2}−{x1}) = {y2 - y1}/{x2 - x1} = {correct}", d, t, "شیب = Δy/Δx"))
    return out


def _gen_topic20(rng) -> list:  # استدلال و حل مسئله
    out = []
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        if t == "کلامی":
            # ═══ راند ۱۵ (ایراد داور ۶): حل مسئلهٔ چندقدمی با زمینهٔ واقعی ═══
            kind = i % 4
            if kind == 0:
                # دو مرحله‌ای: خرید + باقی‌مانده
                price = rng.randint(2, 9) * 1000
                qty = rng.randint(3, 8)
                pay = qty * price + rng.randint(1, 9) * 1000
                change = pay - qty * price
                correct = _fa_num(change)
                opts, letter = _mk_options(rng, correct, [_fa_num(pay), _fa_num(qty * price), _fa_num(change + 1000)])
                out.append(_q(rng, f"مادر {qty} بستهٔ شیر {price} تومانی می‌خرد و {pay} تومان می‌دهد. فروشنده چند تومان باید برگرداند؟",
                               opts, letter, f"{qty}×{price}={qty * price}؛ باقی‌مانده = {pay}−{qty * price} = {change}", d, t, "اول کل خرید، بعد تفریق"))
            elif kind == 1:
                # کرایهٔ دوچرخه: ثابت + ساعتی
                base = rng.randint(5, 15) * 1000
                hourly = rng.randint(2, 6) * 1000
                hours = rng.randint(2, 6)
                total = base + hourly * hours
                correct = _fa_num(total)
                opts, letter = _mk_options(rng, correct, [_fa_num(hourly * hours), _fa_num(total + base), _fa_num(base + hourly)])
                out.append(_q(rng, f"کرایهٔ دوچرخه {base} تومان ثابت و هر ساعت {hourly} تومان است. {hours} ساعت دوچرخه‌سواری چند تومان می‌شود؟",
                               opts, letter, f"{base} + {hours}×{hourly} = {total}", d, t, "ثابت + متغیر×تعداد"))
            elif kind == 2:
                # سفر: مسافت × مصرف
                km = rng.randint(60, 240)
                per100 = rng.choice([6, 7, 8])
                liters = km * per100 / 100
                correct = _fmt(liters)
                opts, letter = _mk_options(rng, correct, [_fmt(km // per100), _fmt(liters * 2), _fmt(liters + per100)])
                out.append(_q(rng, f"ماشینی در هر ۱۰۰ کیلومتر {per100} لیتر بنزین می‌سوزاند. برای سفر {km} کیلومتری چند لیتر بنزین لازم است؟",
                               opts, letter, f"({km}÷100)×{per100} = {correct} لیتر", d, t, "اول نسبت به ۱۰۰، بعد ضرب"))
            else:
                # کار به عقب — دو معکوس
                x = rng.randint(3, 20)
                plus = rng.randint(2, 9)
                mult = rng.randint(2, 4)
                result = (x + plus) * mult
                correct = _fa_num(x)
                opts, letter = _mk_options(rng, correct, [_fa_num(x + plus), _fa_num(x * mult), _fa_num(x - 1)])
                out.append(_q(rng, f"علی به پس‌اندازش {plus} هزار تومان اضافه کرد، بعد آن را {mult} برابر کرد و شد {result} هزار تومان. پس‌انداز اولیه‌اش چند بود؟",
                               opts, letter, f"برعکس: {result}÷{mult}={result // mult}؛ بعد −{plus}={x}", d, t, "از آخر به اول، عمل معکوس"))
        elif t == "مفهومی":
            kind = i % 3
            if kind == 0:
                correct = "بررسی حالت‌های کوچک و کشف الگو"
                opts, letter = _mk_options(rng, correct, ["حدس زدن مستقیم", "حذف مسئله", "فقط فرمول حفظ‌شده"])
                out.append(_q(rng, "برای حل مسئله‌ی «چند مربع در شکل پله‌ای n ام وجود دارد» بهترین شروع چیست؟",
                               opts, letter, "از حالت‌های کوچک شروع کن و الگو را کشف کن", d, t, "استراتژی: ساده‌سازی"))
            elif kind == 1:
                correct = "برعکس از آخر شروع کن"
                opts, letter = _mk_options(rng, correct, ["از وسط شروع کن", "همیشه از اول جمع کن", "تاس بنداز"])
                out.append(_q(rng, "مسئله‌ای که «دو برابر شد و ۳ اضافه شد و به ۱۱ رسید» — چه استراتژی‌ای جواب می‌دهد؟",
                               opts, letter, "برعکس: از ۱۱ شروع کن و عملیات معکوس بزن", d, t, "کار به عقب"))
            else:
                correct = "به‌ازای هر سمت فقط یک مسیر"
                opts, letter = _mk_options(rng, correct, ["هیچ قانونی ندارد", "همیشه زوج است", "همیشه فرد است"])
                out.append(_q(rng, "در مسئله‌ی شمارش مسیرهای شبکه‌ای (شمال/شرق)، کلید حل چیست؟",
                               opts, letter, "ترتیب شمال‌ها و شرق‌ها را بشمار", d, t, "شمارش ترکیبی"))
        else:
            kind = i % 2
            if kind == 0:
                x = rng.randint(2, 12)
                doubled = x * 2
                plus = rng.randint(1, 9)
                result = doubled + plus
                correct = _fa_num(x)
                opts, letter = _mk_options(rng, correct, [_fa_num(x + 1), _fa_num(result), _fa_num(x - 1)])
                out.append(_q(rng, f"عددی را دو برابر کن، {plus} اضافه کن، جواب {result} می‌شود. عدد اول چیست؟",
                               opts, letter, f"برعکس: ({result}−{plus})÷2 = {x}", d, t, "از جواب به عقب برو"))
            else:
                p = rng.randint(4, 12)
                q = rng.randint(2, 6)
                correct = f"{p} و {q}"
                opts, letter = _mk_options(rng, correct, [f"{p + q} و {q}", f"{p} و {p * q}", f"{p * q} و {p}"])
                out.append(_q(rng, f"حاصل‌ضرب دو عدد {p * q} و مجموعشان {p + q} است. کدام‌اند؟", opts, letter,
                               f"دو عددی که ضرب {p * q} و جمع {p + q}: {p} و {q}", d, t, "جدول ضرب را بگرد"))
    return out


# ══════════════════════════════════════════════════════════════════
# راند ۲۸ — هندسهٔ پایه‌ای: ۳ مبحث نو (۲۱/۲۲/۲۳) × ۵۰۰ سوال
# هر پایه فقط سوالات هندسهٔ همان پایه را می‌بیند (TOPIC_GRADES در user_questions)
# ══════════════════════════════════════════════════════════════════

def _gen_topic21(rng) -> list:  # هندسهٔ پایهٔ هفتم
    """فصل‌های هندسهٔ هفتم: زاویه‌ها، مثلث و چهارضلعی، تقارن، سطح و حجم."""
    out = []
    CONTEXTS = ["دفتر طراحی", "کارگاه نجاری", "زمین بازی", "شطرنج", "قاب عکس"]
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        tier = _tier_of(i)
        kind = i % 10
        ctx = _pick(rng, CONTEXTS, i)

        if kind == 0:  # زاویه‌های متمم (مجموع ۹۰ — اصطلاح کتاب درسی)
            a = rng.randint(15, 85)
            correct = 90 - a
            opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
            matn = f"دو زاویه متمم‌اند؛ اندازهٔ یکی ${a}^\\circ$ است. اندازهٔ دیگری چقدر است؟"
            expl = f"مجموع دو زاویهٔ متمم $90^\\circ$ است: $90-{a}={correct}$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "متمم: جمعش ۹۰"))

        elif kind == 1:  # زاویه روی خط (مکمل — مجموع ۱۸۰)
            a = rng.randint(20, 160)
            correct = 180 - a
            opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
            matn = f"دو زاویه روی یک خط مکمل‌اند؛ یکی ${a}^\\circ$ است. دیگری چند درجه است؟"
            expl = f"مجموع زاویه‌های مکمل روی خط $180^\\circ$: $180-{a}={correct}$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "مکمل: جمعش ۱۸۰"))

        elif kind == 2:  # متقابل به رأس
            a = rng.randint(25, 155)
            correct = a
            opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, 180 - a))
            matn = f"دو خط همدیگر را قطع کرده‌اند؛ یک زاویه ${a}^\\circ$ است. زاویهٔ متقابل به رأس آن چقدر است؟"
            expl = "زاویه‌های متقابل به رأس برابرند."
            out.append(_q(rng, matn, opts, letter, expl, d, t, "متقابل به رأس مساوی"))

        elif kind == 3:  # مجموع زاویه‌های مثلث
            a = rng.randint(30, 80)
            b = rng.randint(30, 170 - a)
            correct = 180 - a - b
            opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
            matn = f"در مثلثی دو زاویه ${a}^\\circ$ و ${b}^\\circ$ هستند. زاویهٔ سوم چند درجه است؟"
            expl = f"مجموع زاویه‌های مثلث $180^\\circ$: $180-{a}-{b}={correct}$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "جمع زاویه‌های مثلث ۱۸۰"))

        elif kind == 4:  # مجموع زاویه‌های چهارضلعی
            a, b, c = rng.randint(60, 110), rng.randint(60, 110), rng.randint(50, 100)
            correct = 360 - a - b - c
            opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
            matn = f"در چهارضلعیِ {ctx} سه زاویه ${a}^\\circ$ و ${b}^\\circ$ و ${c}^\\circ$ هستند. زاویهٔ چهارم چند درجه است؟"
            expl = f"مجموع زاویه‌های چهارضلعی $360^\\circ$: $360-{a}-{b}-{c}={correct}$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "جمع زاویه‌های چهارضلعی ۳۶۰"))

        elif kind == 5:  # محیط و مساحت مستطیل
            a = rng.randint(3, 12 + tier * 3)
            b = rng.randint(3, 12 + tier * 3)
            if t == "کلامی":
                matn = f"در {ctx} قابی مستطیلی به طول {a} متر و عرض {b} متر داریم. مساحت چقدر است؟"
            else:
                matn = f"مستطیلی با طول ${a}$ و عرض ${b}$. مساحت آن چند واحد مربع است؟"
            correct = a * b
            opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
            expl = f"مساحت مستطیل = طول × عرض = ${a}\\times{b}={correct}$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "طول × عرض"))

        elif kind == 6:  # مساحت مثلث
            b = rng.randint(4, 10 + tier * 4)
            h = rng.randint(4, 10 + tier * 4)
            correct = b * h // 2 if (b * h) % 2 == 0 else b * h / 2
            opts, letter = _mk_options(rng, _fmt(correct), _num_distractors(rng, correct))
            matn = f"مثلثی با قاعدهٔ ${b}$ و ارتفاع ${h}$. مساحتش چقدر است؟"
            expl = f"مساحت مثلث = $\\frac{{1}}{{2}}\\times{b}\\times{h}={_fmt(correct)}$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "قاعده × ارتفاع ÷ ۲"))

        elif kind == 7:  # حجم مکعب و مکعب مستطیل
            if i % 2 == 0:
                a = rng.randint(2, 6 + tier)
                correct = a ** 3
                opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
                matn = f"حجم مکعبی با یال ${a}$ چند واحد مکعب است؟"
                expl = f"حجم مکعب = $V=a^3={a}^3={correct}$"
            else:
                a, b, c = rng.randint(2, 8), rng.randint(2, 8), rng.randint(2, 8)
                correct = a * b * c
                opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
                matn = f"مکعب‌مستطیلی با ابعاد ${a}$ و ${b}$ و ${c}$. حجم؟"
                expl = f"حجم مکعب‌مستطیل = $a\\times b\\times c = {correct}$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "طول×عرض×ارتفاع"))

        elif kind == 8:  # مفهومی: تقارن و انواع مثلث
            if i % 3 == 0:
                correct = "۴"
                opts, letter = _mk_options(rng, correct, ["۲", "۱", "بی‌شمار"])
                matn = "مربع چند محور تقارن دارد؟"
                expl = "مربع ۴ محور تقارن دارد (دو قطر و دو خط وسط)."
                hint = "تقارن محوری"
            elif i % 3 == 1:
                correct = "متساوی‌الساقین"
                opts, letter = _mk_options(rng, correct, ["مختلف‌الاضلاع", "قائم‌الزاویه", "منفرجه"])
                matn = "مثلثی با دو ضلع برابر چه نوع مثلثی است؟"
                expl = "دو ضلع برابر = متساوی‌الساقین؛ سه ضلع برابر = متساوی‌الاضلاع."
                hint = "دو ضلع برابر"
            else:
                correct = "۹۰ درجه"
                opts, letter = _mk_options(rng, correct, ["کمتر از ۹۰", "بیشتر از ۹۰", "۱۸۰ درجه"])
                matn = "زاویهٔ قائمه چند درجه است؟"
                expl = "زاویهٔ قائمه دقیقاً $90^\\circ$ است."
                hint = "قائمه = ۹۰"
            out.append(_q(rng, matn, opts, letter, expl, d, t, hint))

        else:  # تبدیل واحدها
            if i % 2 == 0:
                m = rng.randint(2, 9)
                correct = m * 100
                opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
                matn = f"{m} متر چند سانتی‌متر است؟"
                expl = f"هر متر ۱۰۰ سانتی‌متر: ${m}\\times 100={correct}$"
                hint = "هر متر ۱۰۰ سانتی‌متر"
            else:
                sm = rng.randint(2, 9)
                correct = sm * sm
                opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
                matn = f"مربعی به ضلع {sm} سانتی‌متر. مساحت چند سانتی‌متر مربع است؟"
                expl = f"مساحت مربع = ضلع² = ${sm}^2={correct}$ سانتی‌متر مربع"
                hint = "ضلع به توان دو"
            out.append(_q(rng, matn, opts, letter, expl, d, t, hint))
    return out


def _gen_topic22(rng) -> list:  # هندسهٔ پایهٔ هشتم
    """فیثاغورس، چندضلعی‌ها، دایره، خطوط موازی، هم‌نهشتی — کتاب هشتم."""
    out = []
    PYTH = [(3, 4, 5), (6, 8, 10), (5, 12, 13), (8, 15, 17), (9, 12, 15), (7, 24, 25), (20, 21, 29), (12, 16, 20)]
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        tier = _tier_of(i)
        kind = i % 10

        if kind == 0:  # فیثاغورس — وتر
            a, b, c = PYTH[(i + tier) % len(PYTH)]
            scale = rng.choice([1, 1, 2, 3]) if tier >= 2 else 1
            a, b, c = a * scale, b * scale, c * scale
            correct = c
            opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
            matn = f"در مثلث قائم‌الزاویه‌ای، دو ساق ${a}$ و ${b}$ هستند. وتر چند است؟"
            expl = f"فیثاغورس: $c^2={a}^2+{b}^2={a*a+b*b}$ پس $c={correct}$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "جمع مربع ساق‌ها"))

        elif kind == 1:  # فیثاغورس — ساق مجهول
            a, b, c = PYTH[(i + tier + 3) % len(PYTH)]
            correct = b
            opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
            matn = f"وتر مثلث قائم‌الزاویه ${c}$ و یکی از ساق‌ها ${a}$ است. ساق دیگر؟"
            expl = f"$b^2={c}^2-{a}^2={c*c-a*a}$ پس $b={correct}$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "وتر² − ساق²"))

        elif kind == 2:  # عکس فیثاغورس — استدلالی
            if i % 2 == 0:
                a, b, c = PYTH[i % len(PYTH)]
                correct = "بله، چون $a^2+b^2=c^2$"
                opts, letter = _mk_options(rng, correct, ["خیر، هرگز", "فقط اگر متساوی‌الساقین باشد", "با اطلاعات داده نمی‌شود فهمید"])
                matn = f"مثلثی با اضلاع ${a}$ و ${b}$ و ${c}$ قائم‌الزاویه است؟"
                expl = f"آزمون عکس فیثاغورس: ${a}^2+{b}^2={a*a+b*b}={c}^2$ ✔"
            else:
                a, b, c = 4, 5, 8
                correct = "خیر، چون $a^2+b^2\\ne c^2$"
                opts, letter = _mk_options(rng, correct, ["بله چون $4+5>8$", "بله چون ۸ بزرگ‌ترین است", "فقط اگر متساوی‌الاضلاع باشد"])
                matn = f"مثلثی با اضلاع $4$ و $5$ و $8$ قائم‌الزاویه است؟"
                expl = f"$4^2+5^2=41\\ne 64=8^2$ پس قائم‌الزاویه نیست."
            out.append(_q(rng, matn, opts, letter, expl, d, t, "عکس قضیهٔ فیثاغورس"))

        elif kind == 3:  # مجموع زاویه‌های داخلی n-ضلعی
            n = rng.randint(3, 9 + tier * 2)
            correct = (n - 2) * 180
            opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
            matn = f"مجموع زاویه‌های داخلی یک {n}-ضلعی چند درجه است؟"
            expl = f"فرمول: $(n-2)\\times 180 = ({n}-2)\\times180={correct}$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "(n−2)×۱۸۰"))

        elif kind == 4:  # هر زاویهٔ n-ضلعی منتظم / زاویهٔ خارجی
            if i % 2 == 0:
                n = rng.choice([3, 4, 5, 6, 8, 9, 10, 12])
                total = (n - 2) * 180
                if total % n == 0:
                    correct = total // n
                    opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
                    matn = f"هر زاویهٔ داخلی {n}-ضلعی منتظم چند درجه است؟"
                    expl = f"$\\frac{{(n-2)\\times 180}}{{n}}=\\frac{{{total}}}{{{n}}}={correct}$"
                else:
                    n = 6
                    correct = 120
                    opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
                    matn = "هر زاویهٔ داخلی شش‌ضلعی منتظم چند درجه است؟"
                    expl = "$\\frac{(6-2)\\times 180}{6}=120$"
                hint = "(n−2)×۱۸۰÷n"
            else:
                n = rng.choice([3, 4, 5, 6, 8, 9, 10, 12])
                correct = 360 // n if 360 % n == 0 else 360 / n
                correct_s = _fmt(correct)
                opts, letter = _mk_options(rng, correct_s, _num_distractors(rng, correct))
                matn = f"هر زاویهٔ خارجی {n}-ضلعی منتظم چند درجه است؟"
                expl = f"مجموع زاویه‌های خارجی همیشه $360^\\circ$: $\\frac{{360}}{{{n}}}={correct_s}$"
                hint = "خارجی‌ها جمعاً ۳۶۰"
            out.append(_q(rng, matn, opts, letter, expl, d, t, hint))

        elif kind == 5:  # دایره — محیط/مساحت
            r = rng.randint(2, 7 + tier)
            if i % 2 == 0:
                correct_s = f"${2*r}\\pi$"
                opts, letter = _mk_options(rng, correct_s, [f"${r}\\pi$", f"${2*r+2}\\pi$", f"${r*r}\\pi$"])
                matn = f"محیط دایره‌ای به شعاع ${r}$ کدام است؟"
                expl = f"محیط = $2\\pi r = 2\\pi\\times{r}={2*r}\\pi$"
                hint = "۲πr"
            else:
                correct_s = f"${r*r}\\pi$"
                _raw_d = [f"${2*r}\\pi$", f"${r}\\pi$", f"${4*r}\\pi$", f"${r*r + 4}\\pi$", f"${(r+1)*(r+1)}\\pi$"]
                _uniq_d = []
                for _x in _raw_d:
                    if _x != correct_s and _x not in _uniq_d:
                        _uniq_d.append(_x)
                opts, letter = _mk_options(rng, correct_s, _uniq_d[:3])
                matn = f"مساحت دایره‌ای به شعاع {r} کدام است؟"
                expl = f"مساحت = $\\pi r^2 = \\pi\\times{r}^2={r*r}\\pi$"
                hint = "πr²"
            out.append(_q(rng, matn, opts, letter, expl, d, t, hint))

        elif kind == 6:  # زاویهٔ مرکزی/محاطی
            a = rng.choice([40, 60, 70, 80, 90, 100, 110, 120, 140])
            correct = a // 2 if a % 2 == 0 else a
            if a % 2 != 0:
                a = a + 1
                correct = a // 2
            opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
            if i % 2 == 0:
                matn = f"زاویهٔ مرکزی یک کمان ${a}^\\circ$ است. زاویهٔ محاطی همان کمان چند درجه است؟"
                expl = f"زاویهٔ محاطی نصف زاویهٔ مرکزی: $\\frac{{{a}}}{{2}}={correct}$"
            else:
                matn = f"زاویهٔ محاطی یک کمان ${correct}^\\circ$ است. زاویهٔ مرکزی چند درجه است؟"
                expl = f"زاویهٔ مرکزی دو برابر محاطی: ${correct}\\times 2={a}$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "محاطی = نصف مرکزی"))

        elif kind == 7:  # مختصات و انتقال
            x, y = rng.randint(-6, 6), rng.randint(-6, 6)
            dx, dy = rng.randint(-4, 4), rng.randint(-4, 4)
            cx, cy = x + dx, y + dy
            correct = f"({cx}, {cy})"
            opts, letter = _mk_options(rng, correct, [f"({cy}, {cx})", f"({cx+1}, {cy-1})", f"({x-dx}, {y-dy})"])
            matn = f"نقطهٔ $({x}, {y})$ را به اندازهٔ بردار $({dx}, {dy})$ جابه‌جا می‌کنیم. تصویر کدام است؟"
            expl = f"جمع بردار: $({x}+{dx}, {y}+{dy})=({cx}, {cy})$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "مختصات + بردار"))

        elif kind == 8:  # هم‌نهشتی مفهومی
            if i % 3 == 0:
                correct = "ض‌زا‌ض (SAS)"
                opts, letter = _mk_options(rng, correct, ["ض‌ض‌ض (SSS)", "زا‌زا‌زا (AAA)", "ز‌ض‌ض (AAS)"])
                matn = "دو ضلع و زاویهٔ بین آن‌های دو مثلث برابر باشد، هم‌نهشتی با کدام حالت ثابت می‌شود؟"
                expl = "ضلع-زاویه-ضلع (SAS): زاویهٔ محصور میان دو ضلع."
                hint = "زاویهٔ بین دو ضلع"
            elif i % 3 == 1:
                correct = "سه ضلع (SSS)"
                opts, letter = _mk_options(rng, correct, ["دو زاویه", "دو ضلع", "یک ضلع و یک زاویه"])
                matn = "هم‌نهشتی ض‌ض‌ض یعنی چه؟"
                expl = "هر سه ضلعِ یک مثلث با سه ضلع دیگری برابر باشد."
                hint = "هر سه ضلع"
            else:
                correct = "متبادل داخلی"
                opts, letter = _mk_options(rng, correct, ["هم‌نهشتی", "متقابل به رأس", "مکمل"])
                matn = "دو خط موازی با خط سومی قطع شده‌اند؛ زاویه‌های «Z شکل» چه نامیده می‌شوند؟"
                expl = "زاویه‌های متبادل داخلی برابرند (شکل Z)."
                hint = "شکل Z"
            out.append(_q(rng, matn, opts, letter, expl, d, t, hint))

        else:  # خطوط موازی — محاسبهٔ زاویه
            a = rng.randint(40, 140)
            if i % 2 == 0:
                correct = a
                opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, 180 - a))
                matn = f"دو خط موازی با یک خط قاطع قطع شده‌اند؛ یکی از زاویه‌های هم‌نهشت ${a}^\\circ$ است. زاویهٔ جفتش چند درجه است؟"
                expl = "زاویه‌های هم‌نهشت (F شکل) برابرند."
                hint = "F شکل مساوی"
            else:
                correct = 180 - a
                opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, a))
                matn = f"دو خط موازی با یک خط قاطع قطع شده‌اند؛ زاویه‌ای ${a}^\\circ$ است. زاویهٔ هم‌داخلیِ هم‌سمتِ آن روی قاطع چند درجه است؟"
                expl = f"زاویه‌های هم‌داخلی مکمل‌اند (C شکل): $180-{a}={correct}$"
                hint = "هم‌داخلی: جمع ۱۸۰"
            out.append(_q(rng, matn, opts, letter, expl, d, t, hint))
    return out


def _gen_topic23(rng) -> list:  # هندسهٔ پایهٔ نهم
    """تشابه، تالس، دایره، استدلال، حجم مخروط/کره/هرم، بردار و خط — کتاب نهم."""
    out = []
    for i in range(_PER_TOPIC):
        d = TIERS[_tier_of(i)]
        t = _type_of(i)
        tier = _tier_of(i)
        kind = i % 10

        if kind == 0:  # تشابه — ضریب
            k = rng.choice([2, 3, 4, 5, rng.randint(2, 6)])
            side = rng.randint(3, 12)
            correct = side * k
            opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
            matn = f"دو مثلث متشابه‌اند؛ ضریب تشابه ${k}$ است. ضلعی در مثلث کوچک ${side}$ است؛ ضلع متناظر در مثلث بزرگ چند است؟"
            expl = f"ضلع متناظر = $k\\times$ ضلع = ${k}\\times{side}={correct}$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "ضلع × ضریب"))

        elif kind == 1:  # قضیهٔ تالس
            ad = rng.randint(2, 8)
            db = rng.randint(2, 8)
            ae = rng.randint(2, 9)
            ec = ad and (ae * db) // ad
            if (ae * db) % ad != 0:
                ad = 2
                db = 4
                ae = 3
                ec = 6
            correct = ec
            opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
            matn = f"در مثلث ABC، خطی موازی BC باشد و AB را به AD={ad} و DB={db} قطع کند. اگر AE={ae} باشد EC چند است؟"
            expl = f"تالس: $\\frac{{AD}}{{DB}}=\\frac{{AE}}{{EC}}$ یعنی $EC=\\frac{{AE\\times DB}}{{AD}}=\\frac{{{ae}\\times{db}}}{{{ad}}}={correct}$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "نسبت‌های مساوی تالس"))

        elif kind == 2:  # دایره نهم — محاطی/مماس
            if i % 2 == 0:
                a = rng.choice([40, 50, 60, 70, 80, 90, 100, 120])
                correct = (360 - a) // 2
                opts, letter = _mk_options(rng, str(correct), _num_distractors(rng, correct))
                matn = f"زاویهٔ مرکزی کمان کوتاه‌تر AB برابر ${a}^\\circ$ است؛ زاویهٔ محاطی روبه‌روی کمان بلندتر (مکمل دایره) چند درجه است؟"
                expl = f"محاطی روی کمان دیگر = $\\frac{{360-{a}}}{{2}}={correct}$"
                hint = "نصف کمان دیگر"
            else:
                correct = "۹۰ درجه"
                opts, letter = _mk_options(rng, correct, ["۴۵ درجه", "۶۰ درجه", "به شعاع بستگی دارد"])
                matn = "زاویهٔ بین مماس و شعاع نقطهٔ تماس چند درجه است؟"
                expl = "مماس همیشه بر شعاع نقطهٔ تماس عمود است: $90^\\circ$."
                hint = "مماس ⊥ شعاع"
            out.append(_q(rng, matn, opts, letter, expl, d, t, hint))

        elif kind == 3:  # نابرابری مثلث — استدلالی
            a = rng.randint(2, 10)
            b = rng.randint(2, 10)
            c = a + b - rng.choice([1, 2, 3])
            if i % 2 == 0:
                correct = "بله، چون جمع هر دو ضلع از سومی بزرگ‌تر است"
                opts, letter = _mk_options(rng, correct, ["خیر چون c کوچک است", "فقط اگر قائم‌الزاویه باشد", "نمی‌توان گفت"])
                matn = f"آیا مثلثی با اضلاع ${a}$ و ${b}$ و ${c}$ وجود دارد؟"
                expl = f"آزمون: بزرگ‌ترین ضلع ${c}$ و $a+b={a+b}>{c}$ ✔ پس مثلث ساخته می‌شود."
            else:
                c2 = a + b + rng.choice([1, 2])
                correct = "خیر، چون جمع دو ضلع از سوم کوچک‌تر است"
                opts, letter = _mk_options(rng, correct, ["بله چون همه مثبت‌اند", "فقط اگر متساوی‌الاضلاع باشد", "نمی‌توان گفت"])
                matn = f"آیا مثلثی با اضلاع ${a}$ و ${b}$ و ${c2}$ وجود دارد؟"
                expl = f"$a+b={a+b} \\le {c2}$ → نقض نابرابری مثلث؛ مثلث ندارد."
            out.append(_q(rng, matn, opts, letter, expl, d, t, "جمع دو ضلع > ضلع سوم"))

        elif kind == 4:  # حجم مخروط
            r = rng.randint(2, 6 + tier // 2)
            h = rng.randint(3, 9 + tier // 2)
            v = r * r * h  # ÷3 → نمایش کسری
            if v % 3 == 0:
                correct_s = f"${v // 3}\\pi$"
            else:
                correct_s = f"$\\frac{{{v}}}{{3}}\\pi$"
            opts, letter = _mk_options(rng, correct_s, [f"${v}\\pi$", f"$\\frac{{{v}}}{{2}}\\pi$", f"${r*h}\\pi$"])
            matn = f"حجم مخروطی با شعاع قاعدهٔ {r} و ارتفاع {h} کدام است؟"
            expl = f"$V=\\frac{{1}}{{3}}\\pi r^2 h=\\frac{{1}}{{3}}\\pi\\times{r}^2\\times{h}$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "⅓πr²h"))

        elif kind == 5:  # حجم کره
            r = rng.choice([1, 2, 3, 4, 5, 6])
            v = 4 * r ** 3
            correct_s = f"$\\frac{{{v}}}{{3}}\\pi$" if v % 3 != 0 else f"${v // 3}\\pi$"
            opts, letter = _mk_options(rng, correct_s, [f"${v}\\pi$", f"$\\frac{{{r**3}}}{{3}}\\pi$", f"${r*r}\\pi$"])
            matn = f"حجم کره‌ای به شعاع {r} کدام است؟"
            expl = f"$V=\\frac{{4}}{{3}}\\pi r^3=\\frac{{4\\times{r}^3}}{{3}}\\pi$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "4/3 πr³"))

        elif kind == 6:  # حجم هرم
            B = rng.choice([12, 16, 18, 24, 30, 36])
            h = rng.randint(4, 12)
            v = B * h
            if v % 3 == 0:
                correct_s = f"${v // 3}$"
                tail = f"{v // 3}"
            else:
                correct_s = f"$\\frac{{{v}}}{{3}}$"
                tail = f"\\frac{{{v}}}{{3}}"
            opts, letter = _mk_options(rng, correct_s, [f"${v}$", f"$\\frac{{{v}}}{{2}}$", f"${B + h}$"])
            matn = f"هرمی با مساحت قاعدهٔ {B} و ارتفاع {h}، حجمش چند است؟"
            expl = f"$V=\\frac{{1}}{{3}}\\times B\\times h=\\frac{{{B}\\times{h}}}{{3}}={tail}$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "⅓ × قاعده × ارتفاع"))

        elif kind == 7:  # شیب خط
            x1, y1 = rng.randint(-5, 5), rng.randint(-5, 5)
            m = rng.choice([-3, -2, -1, 1, 2, 3])
            dx = rng.choice([1, 2, 3, 4])
            x2 = x1 + dx
            y2 = y1 + m * dx
            correct = str(m)
            opts, letter = _mk_options(rng, correct, _num_distractors(rng, m))
            matn = f"شیب خط گذرنده از $({x1}, {y1})$ و $({x2}, {y2})$ کدام است؟"
            expl = f"$m=\\frac{{y_2-y_1}}{{x_2-x_1}}=\\frac{{{y2}-({y1})}}{{{x2}-({x1})}}={m}$"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "اختلاف y تقسیم بر x"))

        elif kind == 8:  # بردار جمع/تفاضل
            a1, a2 = rng.randint(-6, 6), rng.randint(-6, 6)
            b1, b2 = rng.randint(-6, 6), rng.randint(-6, 6)
            if i % 2 == 0:
                cx, cy = a1 + b1, a2 + b2
                correct = f"({cx}, {cy})"
                expl = f"جمع مؤلفه‌ها: $({a1}+{b1}, {a2}+{b2})=({cx}, {cy})$"
                op = "جمع"
            else:
                cx, cy = a1 - b1, a2 - b2
                correct = f"({cx}, {cy})"
                expl = f"تفاضل مؤلفه‌ها: $({a1}-{b1}, {a2}-{b2})=({cx}, {cy})$"
                op = "تفاضل"
            opts, letter = _mk_options(rng, correct, [f"({cy}, {cx})", f"({b1}, {b2})", f"({cx+2}, {cy-2})"])
            matn = f"بردار $({a1}, {a2})$ و بردار $({b1}, {b2})$ — {op} آن‌ها کدام است؟"
            out.append(_q(rng, matn, opts, letter, expl, d, t, "مؤلفه به مؤلفه"))

        else:  # استدلال و اثبات مفهومی
            if i % 3 == 0:
                correct = "زاویه‌های متقابل به رأس"
                opts, letter = _mk_options(rng, correct, ["زاویه‌های مکمل", "زاویه‌های متبادل داخلی", "زاویه‌های محاطی"])
                matn = "در اثبات برابری زاویه‌های حاصل از تقاطع دو خط، از کدام قضیه استفاده می‌شود؟"
                expl = "متقابل به رأس: برابر، بدون نیاز به شرط موازی بودن."
                hint = "تقاطع دو خط"
            elif i % 3 == 1:
                correct = "ض‌زا‌ض (SAS)"
                opts, letter = _mk_options(rng, correct, ["زا‌زا‌زا (AAA)", "ض‌ض‌ض (SSS)", "ز‌ض‌ز (ASA)"])
                matn = "دو مثلث در دو ضلع و زاویهٔ محصور برابر باشند؛ هم‌نهشتی از کدام حالت است؟"
                expl = "زاویهٔ بین دو ضلع (محصور) باید برابر باشد → SAS."
                hint = "زاویهٔ محصور"
            else:
                correct = "نصف زاویهٔ مرکزی"
                opts, letter = _mk_options(rng, correct, ["دو برابر زاویهٔ مرکزی", "مساوی زاویهٔ مرکزی", "یک‌چهارم زاویهٔ مرکزی"])
                matn = "قضیهٔ زاویهٔ محاطی: زاویهٔ محاطی چند برابر زاویهٔ مرکزی همان کمان است؟"
                expl = "زاویهٔ محاطی = ½ زاویهٔ مرکزی (اثبات با قطر و مثلث متساوی‌الساقین)."
                hint = "محاطی = ½ مرکزی"
            out.append(_q(rng, matn, opts, letter, expl, d, t, hint))
    return out


_GENERATORS = {
    1: _gen_topic1, 2: _gen_topic2, 3: _gen_topic3, 4: _gen_topic4,
    5: _gen_topic5, 6: _gen_topic6, 7: _gen_topic7, 8: _gen_topic8,
    9: _gen_topic9, 10: _gen_topic10, 11: _gen_topic11,
    12: _gen_topic12, 13: _gen_topic13, 14: _gen_topic14, 15: _gen_topic15,
    16: _gen_topic16, 17: _gen_topic17, 18: _gen_topic18, 19: _gen_topic19,
    20: _gen_topic20,
    # ═══ راند ۲۸: هندسهٔ پایه‌ای — فقط مبحثِ پایهٔ خودش سرو می‌شود ═══
    21: _gen_topic21, 22: _gen_topic22, 23: _gen_topic23,
}


TOPIC_TITLES = {
    12: "تناسب و درصد",
    13: "الگوها و دنباله‌ها",
    14: "محیط و مساحت",
    15: "حجم و مساحت سطح",
    16: "زوایای خطوط موازی",
    17: "تشابه و مقیاس",
    18: "نماد علمی و توان صحیح",
    19: "مختصات و خط",
    20: "استدلال و حل مسئله",
    # ═══ راند ۲۸: هندسهٔ پایه‌ای ═══
    21: "هندسهٔ پایهٔ هفتم",
    22: "هندسهٔ پایهٔ هشتم",
    23: "هندسهٔ پایهٔ نهم",
}


def generate_bank(topic_titles: dict[int, str] | None = None) -> dict:
    """Generate the full deterministic bank: {"mabahith": [{id, onvan, soalat}]}."""
    rng = random.Random(f"zmath-{GEN_VERSION}")
    mabahith = []
    for topic_id in sorted(_GENERATORS):
        title = (topic_titles or {}).get(topic_id) or TOPIC_TITLES.get(topic_id) or f"مبحث {topic_id} — بانک توسعه‌یافته"
        soalat = []
        for i, q in enumerate(_GENERATORS[topic_id](rng)):
            q = dict(q)
            q["shomareh"] = 10000 + topic_id * 1000 + i  # stable unique numbering
            soalat.append(q)
        mabahith.append({"id": topic_id, "onvan": title, "soalat": soalat})
    return {"mabahith": mabahith}


def generated_count() -> int:
    return _PER_TOPIC * len(_GENERATORS)
