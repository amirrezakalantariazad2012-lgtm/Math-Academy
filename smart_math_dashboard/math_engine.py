"""Secure math helpers — no eval()."""

from __future__ import annotations

import math
import re
from fractions import Fraction
from functools import reduce
from typing import Dict, Iterable, List, Optional, Sequence, Tuple, Union

try:
    import sympy as sp
    from sympy import I, Poly, Rational, factor, sqrt, symbols

    HAS_SYMPY = True
except ImportError:
    HAS_SYMPY = False

Number = Union[int, float, Fraction]

_PERSIAN = "۰۱۲۳۴۵۶۷۸۹"
_ARABIC = "٠١٢٣٤٥٦٧٨٩"
_FRAC_PATTERN = re.compile(r"^[0-9+\-*/().\s/]+$")
_NUM_LIST = re.compile(r"^[0-9,\s]+$")

def normalize_digits(text) -> str:
    # راند ۳۱: اگر text عدد است، به string تبدیل می‌شود
    if isinstance(text, (int, float)):
        return str(text)
    out = []
    for ch in text.strip():
        if ch in _PERSIAN:
            out.append(str(_PERSIAN.index(ch)))
        elif ch in _ARABIC:
            out.append(str(_ARABIC.index(ch)))
        else:
            out.append(ch)
    return "".join(out)


def _split_list_text(text: str) -> List[str]:
    """Split number lists — supports English comma, Persian comma, semicolon, whitespace."""
    s = normalize_digits(text or "")
    for sep in ("،", ";", "\n", "\r", "\t", "|"):
        s = s.replace(sep, ",")
    # Allow space-separated numbers when no comma is present.
    if "," not in s and " " in s.strip():
        s = ",".join(s.split())
    return [p.strip() for p in s.split(",") if p.strip()]


def parse_float(text) -> float:
    # راند ۳۱: پذیرش int/float مستقیم (نه فقط str) — فرانت‌اند ممکن است
    # مقادیر عددی به‌جای string بفرستد (مثل JSON.stringify(number))
    if isinstance(text, (int, float)):
        return float(text)
    s = normalize_digits(text).strip().replace(",", "")
    if not s:
        raise ValueError("مقدار خالی است.")
    try:
        return float(s)
    except ValueError as exc:
        raise ValueError("عدد معتبر وارد کنید.") from exc


def parse_int(text) -> int:
    value = parse_float(text)
    if abs(value - round(value)) > 1e-9:
        raise ValueError("یک عدد صحیح وارد کنید.")
    return int(round(value))


def parse_number_list(text: str) -> List[int]:
    parts = _split_list_text(text)
    if not parts:
        raise ValueError("حداقل یک عدد وارد کنید.")
    return [parse_int(p) for p in parts]


def gcd_list(nums: Sequence[int]) -> int:
    return abs(reduce(math.gcd, nums))


def lcm_list(nums: Sequence[int]) -> int:
    def lcm(a: int, b: int) -> int:
        return abs(a * b) // math.gcd(a, b)

    return reduce(lcm, nums)


def prime_factors(n: int) -> List[int]:
    n = abs(parse_int(str(n)))
    if n < 2:
        raise ValueError("عدد باید بزرگ‌تر از ۱ باشد.")
    factors: List[int] = []
    d = 2
    x = n
    while d * d <= x:
        while x % d == 0:
            factors.append(d)
            x //= d
        d += 1 if d == 2 else 2
    if x > 1:
        factors.append(x)
    return factors


def is_prime(n: int) -> bool:
    n = int(n)
    if n < 2:
        return False
    if n in (2, 3):
        return True
    if n % 2 == 0:
        return False
    r = int(math.isqrt(n))
    f = 3
    while f <= r:
        if n % f == 0:
            return False
        f += 2
    return True


def nearest_prime(n: int) -> int:
    n = parse_int(str(n))
    if n < 2:
        return 2
    if is_prime(n):
        return n
    lo, hi = n - 1, n + 1
    while lo >= 2 or hi < n + 10_000:
        if lo >= 2 and is_prime(lo):
            return lo
        if is_prime(hi):
            return hi
        lo -= 1
        hi += 1
    raise ValueError("عدد اول نزدیک پیدا نشد.")


def nearest_semiprime(n: int) -> int:
    """نزدیک‌ترین عدد تقریباً اول = کوچک‌ترین عدد مرکب با دقیقاً دو عامل اول (شبه‌اول)."""
    n = parse_int(str(n))

    def semiprime(x: int) -> bool:
        if x < 4:
            return False
        f = prime_factors(x)
        return len(f) == 2

    if semiprime(n):
        return n
    for d in range(1, 10_000):
        for cand in (n - d, n + d):
            if cand >= 4 and semiprime(cand):
                return cand
    raise ValueError("عدد تقریباً اول نزدیک پیدا نشد.")


def get_divisors(n: int) -> List[int]:
    n = abs(int(n))
    if n < 1:
        raise ValueError("عدد باید مثبت باشد.")
    divs: List[int] = []
    r = int(math.isqrt(n))
    for i in range(1, r + 1):
        if n % i == 0:
            divs.append(i)
            if i != n // i:
                divs.append(n // i)
    return sorted(divs)


def _fmt_big_int(value: int) -> str:
    if value <= 10 ** 14:
        return str(value)
    return f"{value:.6e}"


def divisors_full_html(n: int) -> str:
    n = parse_int(str(n))
    if n < 1:
        raise ValueError("عدد باید مثبت باشد.")
    divs = get_divisors(n)
    total = sum(divs)
    product = math.prod(divs) if divs else 1
    prime_tag = " ✓ عدد اول" if is_prime(n) and n >= 2 else ""
    return (
        _solver_block("عدد", _html_m(f"{n}{prime_tag}"))
        + _solver_block(
            "تعداد مقسوم‌علیه‌ها",
            _html_m(f"τ({n}) = {len(divs)}"),
        )
        + _solver_block(
            "خود مقسوم‌علیه‌ها",
            _html_m(" ، ".join(map(str, divs))),
        )
        + _solver_block(
            "مجموع مقسوم‌علیه‌ها",
            _html_m(f"σ({n}) = {total}"),
        )
        + _solver_block(
            "حاصل‌ضرب مقسوم‌علیه‌ها",
            _html_m(_fmt_big_int(product)),
        )
    )


def primes_between_html(x: int, y: int) -> str:
    """Numbers n with gcd(n, x) = 1 and n < y."""
    x_val = parse_int(str(x))
    y_val = parse_int(str(y))
    if x_val < 1:
        raise ValueError("x باید عدد طبیعی (حداقل ۱) باشد.")
    if y_val < 2:
        raise ValueError("y باید حداقل ۲ باشد.")

    nums = [n for n in range(1, y_val) if math.gcd(n, x_val) == 1]
    count = len(nums)
    max_show = 120
    if count <= max_show:
        listing = " ، ".join(map(str, nums)) if nums else "—"
    else:
        head = " ، ".join(map(str, nums[:max_show]))
        listing = f"{head} ، … ({count - max_show} عدد دیگر)"

    return (
        _solver_block("شرط", _html_m(f"\\gcd(n,\\,{x_val}) = 1  و  n < {y_val}"))
        + _solver_block("تعداد", _html_m(str(count)))
        + _solver_block("خود اعداد", _html_m(listing))
    )


def _tokenize_fraction_expr(expr: str) -> List[str]:
    s = normalize_digits(expr).replace(" ", "")
    if not _FRAC_PATTERN.match(s):
        raise ValueError("فقط اعداد، + - * / و پرانتز مجاز است.")
    tokens: List[str] = []
    i = 0
    while i < len(s):
        ch = s[i]
        if ch in "+-*/()":
            if ch in "+-" and (i == 0 or s[i - 1] in "(+-*/"):
                j = i + 1
                while j < len(s) and (s[j].isdigit() or s[j] == "."):
                    j += 1
                if j > i + 1 or (j == i + 1 and s[i].isdigit()):
                    if j == i + 1 and s[i] in "+-":
                        tokens.append(s[i : i + 1])
                        i += 1
                        continue
                    num = s[i:j]
                    if "/" in num:
                        a, b = num.split("/", 1)
                        tokens.append(str(Fraction(a) / Fraction(b)))
                    else:
                        tokens.append(num)
                    i = j
                    continue
            tokens.append(ch)
            i += 1
        elif ch.isdigit() or ch == ".":
            j = i
            while j < len(s) and (s[j].isdigit() or s[j] == "."):
                j += 1
            if j < len(s) and s[j] == "/":
                k = j + 1
                while k < len(s) and s[k].isdigit():
                    k += 1
                tokens.append(str(Fraction(s[i:k])))
                i = k
            else:
                tokens.append(s[i:j])
                i = j
        else:
            raise ValueError("کاراکتر نامعتبر در عبارت کسری.")
    return tokens


def _prec(op: str) -> int:
    return 2 if op in "*/" else 1


def evaluate_fraction_expression(expr: str) -> Fraction:
    s = normalize_digits(expr).replace(" ", "")
    if not _FRAC_PATTERN.match(s):
        raise ValueError("فقط اعداد، + - * / و پرانتز مجاز است.")
    if HAS_SYMPY:
        from sympy.parsing.sympy_parser import parse_expr, standard_transformations

        result = parse_expr(s, transformations=standard_transformations, evaluate=True)
        return Fraction(result).limit_denominator(10**12)
    return _evaluate_fraction_manual(s)


def _evaluate_fraction_manual(expr: str) -> Fraction:
    tokens = _tokenize_fraction_expr(expr)
    output: List[str] = []
    ops: List[str] = []
    for tok in tokens:
        if tok in "+-*/":
            while ops and ops[-1] in "+-*/" and _prec(ops[-1]) >= _prec(tok):
                output.append(ops.pop())
            ops.append(tok)
        elif tok == "(":
            ops.append(tok)
        elif tok == ")":
            while ops and ops[-1] != "(":
                output.append(ops.pop())
            if not ops:
                raise ValueError("پرانتز ناهم‌خوان.")
            ops.pop()
        else:
            output.append(tok)
    while ops:
        op = ops.pop()
        if op in "()":
            raise ValueError("پرانتز ناهم‌خوان.")
        output.append(op)

    stack: List[Fraction] = []
    for tok in output:
        if tok in "+-*/":
            if len(stack) < 2:
                raise ValueError("عبارت نامعتبر است.")
            b, a = stack.pop(), stack.pop()
            if tok == "+":
                stack.append(a + b)
            elif tok == "-":
                stack.append(a - b)
            elif tok == "*":
                stack.append(a * b)
            else:
                stack.append(a / b)
        else:
            stack.append(Fraction(tok))
    if len(stack) != 1:
        raise ValueError("عبارت نامعتبر است.")
    return stack[0]


def solve_linear(a: float, b: float, c: float) -> float:
    if abs(a) < 1e-12:
        raise ValueError("ضریب a نمی‌تواند صفر باشد.")
    return (c - b) / a


def solve_quadratic(a: float, b: float, c: float) -> str:
    if abs(a) < 1e-12:
        raise ValueError("ضریب a نمی‌تواند صفر باشد.")
    delta = b * b - 4 * a * c
    if delta > 1e-12:
        r1 = (-b + math.sqrt(delta)) / (2 * a)
        r2 = (-b - math.sqrt(delta)) / (2 * a)
        return f"ریشه‌های حقیقی: x₁ = {r1:.6g} ، x₂ = {r2:.6g}"
    if abs(delta) <= 1e-12:
        x = -b / (2 * a)
        return f"ریشه مضاعف: x = {x:.6g}"
    real = -b / (2 * a)
    imag = math.sqrt(-delta) / (2 * a)
    return f"ریشه‌های مختلط: x₁ = {real:.6g} + {imag:.6g}i ، x₂ = {real:.6g} - {imag:.6g}i"


def factor_polynomial(a: float, b: float, c: float) -> str:
    if not HAS_SYMPY:
        raise ValueError("برای تجزیه جبری، sympy نصب کنید: pip install sympy")
    x = symbols("x")
    poly = a * x**2 + b * x + c
    factored = factor(poly)
    roots = sp.solve(poly, x)
    root_str = " ، ".join(str(r) for r in roots)
    return f"تجزیه: {factored}  |  ریشه‌ها: {root_str}"


def simple_probability(favorable: int, total: int) -> str:
    if total <= 0:
        raise ValueError("تعداد کل باید مثبت باشد.")
    if favorable < 0 or favorable > total:
        raise ValueError("تعداد مطلوب نامعتبر است.")
    p = favorable / total
    return f"احتمال = {p:.6g}  ({p * 100:.2f}%)"


def combination(n: int, r: int) -> int:
    if r < 0 or n < 0 or r > n:
        raise ValueError("مقادیر n و r نامعتبر است.")
    return math.comb(n, r)


def permutation(n: int, r: int) -> int:
    if r < 0 or n < 0 or r > n:
        raise ValueError("مقادیر n و r نامعتبر است.")
    return math.perm(n, r)


def union_probability(pa: float, pb: float, pab: float) -> str:
    for name, v in (("P(A)", pa), ("P(B)", pb), ("P(A∩B)", pab)):
        if v < 0 or v > 1:
            raise ValueError(f"{name} باید بین ۰ و ۱ باشد.")
    if pab > min(pa, pb) + 1e-9:
        raise ValueError("P(A∩B) نمی‌تواند بزرگ‌تر از min(P(A), P(B)) باشد.")
    pu = pa + pb - pab
    return f"P(A∪B) = {pu:.6g}  ({pu * 100:.2f}%)"


def pythagorean_c(a: float, b: float) -> float:
    if a <= 0 or b <= 0:
        raise ValueError("اضلاع باید مثبت باشند.")
    return math.hypot(a, b)


def pythagorean_b(a: float, c: float) -> float:
    if a <= 0 or c <= 0:
        raise ValueError("اضلاع باید مثبت باشند.")
    if c <= a:
        raise ValueError("وتر باید بزرگ‌تر از ضلع a باشد.")
    return math.sqrt(c * c - a * a)


def vector_add(v1: Tuple[float, float], v2: Tuple[float, float]) -> Tuple[float, float]:
    return v1[0] + v2[0], v1[1] + v2[1]


def vector_sub(v1: Tuple[float, float], v2: Tuple[float, float]) -> Tuple[float, float]:
    return v1[0] - v2[0], v1[1] - v2[1]


def vector_mag(v: Tuple[float, float]) -> float:
    return math.hypot(v[0], v[1])


def dot_product(v1: Tuple[float, float], v2: Tuple[float, float]) -> float:
    return v1[0] * v2[0] + v1[1] * v2[1]


def angle_degrees(v1: Tuple[float, float], v2: Tuple[float, float]) -> float:
    m1, m2 = vector_mag(v1), vector_mag(v2)
    if m1 < 1e-12 or m2 < 1e-12:
        raise ValueError("بردار صفرم را نمی‌توان استفاده کرد.")
    cos_t = max(-1.0, min(1.0, dot_product(v1, v2) / (m1 * m2)))
    return math.degrees(math.acos(cos_t))


def scale_vector(v: Tuple[float, float], k: float) -> Tuple[float, float]:
    return v[0] * k, v[1] * k


def unit_vector(v: Tuple[float, float]) -> Tuple[float, float]:
    m = vector_mag(v)
    if m < 1e-12:
        raise ValueError("بردار صفرم را نمی‌توان نرمال کرد.")
    return v[0] / m, v[1] / m


def project_v1_on_v2(v1: Tuple[float, float], v2: Tuple[float, float]) -> Tuple[float, float]:
    m2 = vector_mag(v2)
    if m2 < 1e-12:
        raise ValueError("بردار دوم صفر است.")
    k = dot_product(v1, v2) / (m2 * m2)
    return v2[0] * k, v2[1] * k


def parallelogram_area(v1: Tuple[float, float], v2: Tuple[float, float]) -> float:
    return abs(v1[0] * v2[1] - v1[1] * v2[0])


def are_perpendicular(v1: Tuple[float, float], v2: Tuple[float, float]) -> bool:
    return abs(dot_product(v1, v2)) < 1e-9


def are_parallel(v1: Tuple[float, float], v2: Tuple[float, float]) -> bool:
    return parallelogram_area(v1, v2) < 1e-9


def can_form_triangle(a: float, b: float, c: float) -> bool:
    if min(a, b, c) <= 0:
        return False
    return a + b > c and a + c > b and b + c > a


def triangle_type(a: float, b: float, c: float) -> str:
    if not can_form_triangle(a, b, c):
        raise ValueError("با این اضلاع مثلث تشکیل نمی‌شود.")
    sides = sorted([a, b, c])
    x, y, z = sides
    sq = x * x + y * y
    zsq = z * z
    if abs(sq - zsq) < 1e-9:
        return "مثلث قائم‌الزاویه"
    if sq > zsq:
        return "مثلث حادالزاویه"
    return "مثلث منفرجه‌الزاویه"


def central_to_inscribed(angle_c: float) -> float:
    if angle_c < 0:
        raise ValueError("زاویه نمی‌تواند منفی باشد.")
    return angle_c / 2


def inscribed_to_central(angle_i: float) -> float:
    if angle_i < 0:
        raise ValueError("زاویه نمی‌تواند منفی باشد.")
    return angle_i * 2


def arc_length(radius: float, central_angle_deg: float) -> float:
    if radius <= 0:
        raise ValueError("شعاع باید مثبت باشد.")
    return 2 * math.pi * radius * (central_angle_deg / 360)


def tangent_chord_angle(arc_deg: float) -> float:
    if arc_deg < 0:
        raise ValueError("اندازه کمان نمی‌تواند منفی باشد.")
    return arc_deg / 2


def interior_chord_angle(arc1: float, arc2: float) -> float:
    if arc1 < 0 or arc2 < 0:
        raise ValueError("اندازه کمان نمی‌تواند منفی باشد.")
    return (arc1 + arc2) / 2


def exterior_chord_angle(arc1: float, arc2: float) -> float:
    if arc1 < 0 or arc2 < 0:
        raise ValueError("اندازه کمان نمی‌تواند منفی باشد.")
    return abs(arc1 - arc2) / 2


def _html_m(text: str) -> str:
    return f'<span class="m">{text}</span>'


def _parse_optional_float(val) -> Optional[float]:
    if val is None:
        return None
    s = normalize_digits(str(val)).strip()
    if not s or s in ("-", "—", "?"):
        return None
    return parse_float(s)


def _solver_block(label: str, content: str, modifier: str = "") -> str:
    mod = f" {modifier}" if modifier else ""
    return (
        f'<div class="solver-answer solver-answer--block{mod}">'
        f'<div class="solver-answer-fa">{label}</div>'
        f'<div class="solver-answer-math">{content}</div>'
        "</div>"
    )


def _solver_answer(fa: str = "", math: str = "") -> str:
    fa = fa.strip()
    math = math.strip()
    if not fa and not math:
        return ""
    if fa and math:
        return (
            '<div class="solver-answer">'
            f'<span class="solver-answer-math">{math}</span>'
            f'<span class="solver-answer-fa">{fa}</span>'
            "</div>"
        )
    if fa:
        return (
            '<div class="solver-answer solver-answer--fa-only">'
            f'<span class="solver-answer-fa">{fa}</span>'
            "</div>"
        )
    return (
        '<div class="solver-answer solver-answer--math-only">'
        f'<span class="solver-answer-math">{math}</span>'
        "</div>"
    )


def _solver_rows(*pairs: tuple[str, str]) -> str:
    return "".join(_solver_answer(fa, math) for fa, math in pairs if fa or math)


def _solver_math(math: str) -> str:
    return _solver_answer(math=math)


def solve_linear_html(a: float, b: float, c: float) -> str:
    if abs(a) < 1e-12:
        raise ValueError("ضریب a نمی‌تواند صفر باشد.")
    x = solve_linear(a, b, c)
    rhs = c - b
    return _solver_rows(
        ("معادله", _html_m(f"{a}x + {b} = {c}")),
        ("انتقال عبارت", _html_m(f"{a}x = {rhs}")),
        ("جواب", _html_m(f"x = {x:.8g}")),
    )


def solve_quadratic_html(a: float, b: float, c: float) -> str:
    if abs(a) < 1e-12:
        raise ValueError("ضریب a نمی‌تواند صفر باشد.")
    delta = b * b - 4 * a * c
    rows: List[tuple[str, str]] = [
        ("معادله", _html_m(f"{a}x² + {b}x + {c} = 0")),
        ("دلتا (Δ)", _html_m(f"Δ = b² − 4ac = {delta:.8g}")),
    ]
    if delta > 1e-12:
        r1 = (-b + math.sqrt(delta)) / (2 * a)
        r2 = (-b - math.sqrt(delta)) / (2 * a)
        rows.append(
            ("فرمول درجه دوم", _html_m("x = (−b ± √Δ) / (2a)"))
        )
        r1_html = _html_m("x₁ = " + format(r1, ".6g"))
        r2_html = _html_m("x₂ = " + format(r2, ".6g"))
        roots = f"{r1_html} , {r2_html}"
        rows.append(("ریشه‌های حقیقی", roots))
    elif abs(delta) <= 1e-12:
        x = -b / (2 * a)
        rows.append(("ریشه مضاعف", _html_m(f"x = {x:.6g}")))
    else:
        real = -b / (2 * a)
        imag = math.sqrt(-delta) / (2 * a)
        c1_html = _html_m("x₁ = " + format(real, ".6g") + " + " + format(imag, ".6g") + "i")
        c2_html = _html_m("x₂ = " + format(real, ".6g") + " - " + format(imag, ".6g") + "i")
        roots = f"{c1_html} , {c2_html}"
        rows.append(("ریشه‌های مختلط", roots))
    return _solver_rows(*rows)


def factor_polynomial_html(a: float, b: float, c: float) -> str:
    if not HAS_SYMPY:
        raise ValueError("برای تجزیه جبری، sympy نصب کنید: pip install sympy")
    x = symbols("x")
    poly = a * x**2 + b * x + c
    factored = factor(poly)
    roots = sp.solve(poly, x)
    root_parts = " , ".join(_html_m(str(r)) for r in roots)
    return _solver_rows(
        ("چندجمله‌ای", _html_m(f"{a}x² + {b}x + {c}")),
        ("تجزیه", _html_m(str(factored))),
        ("ریشه‌ها", root_parts),
    )


def integer_power(base: float, exponent: float) -> float:
    if abs(base) < 1e-12 and exponent < 0:
        raise ValueError("توان منفی برای صفر تعریف نشده است.")
    if abs(base) < 0 and abs(exponent % 1) > 1e-9:
        raise ValueError("توان کسری برای پایه منفی در اعداد حقیقی تعریف نشده است.")
    return base ** exponent


def nth_root(x: float, n: int) -> float:
    n = parse_int(str(n))
    if n < 2:
        raise ValueError("ریشه باید حداقل ۲ باشد.")
    if x < 0 and n % 2 == 0:
        raise ValueError("ریشه زوج از عدد منفی در اعداد حقیقی تعریف نشده است.")
    return math.copysign(abs(x) ** (1 / n), x) if x < 0 and n % 2 == 1 else x ** (1 / n)


def evaluate_power_expression(expr: str) -> str:
    if not HAS_SYMPY:
        raise ValueError("برای عبارت توان‌دار، sympy نصب کنید: pip install sympy")
    raw = normalize_digits(expr).strip()
    if not raw:
        raise ValueError("عبارت خالی است.")
    s = raw.replace(" ", "").replace("^", "**")
    check = s.replace("**", "x")
    if not re.match(r"^[0-9a-zA-Z+\-*/().x]+$", check):
        raise ValueError("فقط اعداد، x، + − * / ( ) و ^ مجاز است.")
    from sympy.parsing.sympy_parser import parse_expr, standard_transformations

    x_sym = symbols("x")
    parsed = parse_expr(s, transformations=standard_transformations, evaluate=True)
    free = parsed.free_symbols
    if free and free != {x_sym}:
        raise ValueError("فقط متغیر x پشتیبانی می‌شود.")
    if not free:
        val = float(parsed.evalf())
        return _solver_rows(
            ("عبارت", _html_m(raw)),
            ("نتیجه", _html_m(f"{raw} = {val:.8g}")),
        )
    simplified = sp.simplify(parsed)
    return _solver_rows(
        ("عبارت", _html_m(raw)),
        ("ساده‌سازی", _html_m(str(simplified))),
    )


def sqrt_html(x: float) -> str:
    val = nth_root(x, 2)
    return _solver_rows(
        ("محاسبه جذر", _html_m(f"√{x} = {val:.8g}")),
    )


def nth_root_html(x: float, n: int) -> str:
    val = nth_root(x, n)
    sym = f"√[{n}]({x})" if n != 2 else f"√({x})"
    return _solver_rows(
        ("محاسبه ریشه", _html_m(f"{sym} = {val:.8g}")),
    )


def power_html(base: float, exponent: float) -> str:
    val = integer_power(base, exponent)
    return _solver_rows(
        ("محاسبه توان", _html_m(f"{base}^{exponent} = {val:.8g}")),
    )


def _freq_row_name(row: dict, index: int) -> str:
    label = str(row.get("class") or "").strip()
    return label or f"سطر {index + 1}"


def _format_class_label(low: float, high: float) -> str:
    if abs(low - round(low)) < 1e-9 and abs(high - round(high)) < 1e-9:
        return f"{int(round(low))}–{int(round(high))}"
    return f"{_fmt_num(low)}–{_fmt_num(high)}"


def _parse_class_bounds(class_text: str) -> Optional[tuple[float, float]]:
    s = normalize_digits(str(class_text or "").strip())
    if not s:
        return None
    num = r"([+-]?\d+(?:\.\d+)?)"
    patterns = [
        rf"^{num}\s*[-–—]\s*{num}$",
        rf"^{num}\s+تا\s+{num}$",
        rf"^[\[\(]\s*{num}\s*,\s*{num}\s*[\]\)]$",
        rf"^{num}\s*,\s*{num}$",
    ]
    for pattern in patterns:
        m = re.match(pattern, s, flags=re.IGNORECASE)
        if not m:
            continue
        low = parse_float(m.group(1))
        high = parse_float(m.group(2))
        if low > high:
            low, high = high, low
        if high - low > 1e-12:
            return low, high
    return None


def _infer_class_width(rows: List[dict]) -> Optional[float]:
    widths: List[float] = []
    for row in rows:
        bounds = _parse_class_bounds(row.get("class") or "")
        if bounds and row["x"] is not None:
            low, high = bounds
            width = high - low
            mid = (low + high) / 2
            if width > 1e-9 and abs(mid - row["x"]) <= width * 0.05 + 1e-9:
                widths.append(width)
    if widths:
        return sum(widths) / len(widths)
    xs = sorted(r["x"] for r in rows if r["x"] is not None)
    if len(xs) >= 2:
        diffs = [xs[i + 1] - xs[i] for i in range(len(xs) - 1)]
        if diffs and max(diffs) - min(diffs) < 1e-6:
            return diffs[0]
    return None


def _apply_class_x_inference(rows: List[dict], steps: List[str]) -> bool:
    changed = False
    for i, row in enumerate(rows):
        name = _freq_row_name(row, i)
        bounds = _parse_class_bounds(row.get("class") or "")
        if bounds and row["x"] is None:
            low, high = bounds
            row["x"] = (low + high) / 2
            steps.append(
                f"در {name}: مرکز دسته x = ({_fmt_num(low)} + {_fmt_num(high)}) ÷ 2 = {_fmt_num(row['x'])}"
            )
            changed = True

    width = _infer_class_width(rows)
    if width is not None:
        for i, row in enumerate(rows):
            if row["x"] is None or str(row.get("class") or "").strip():
                continue
            low = row["x"] - width / 2
            high = row["x"] + width / 2
            row["class"] = _format_class_label(low, high)
            steps.append(
                f"در {_freq_row_name(row, i)}: دسته = {_format_class_label(low, high)} "
                f"(از مرکز x و عرض دسته {_fmt_num(width)})"
            )
            changed = True
    return changed


def _effective_fx(row: dict) -> Optional[float]:
    if row["fx"] is not None:
        return row["fx"]
    if row["f"] is not None and row["x"] is not None:
        return row["f"] * row["x"]
    return None


def _partial_frequency_sums(rows: List[dict]) -> tuple[float, float]:
    partial_f = sum(r["f"] for r in rows if r["f"] is not None)
    partial_fx = sum(v for r in rows if (v := _effective_fx(r)) is not None)
    return partial_f, partial_fx


def _sync_global_hints(
    rows: List[dict],
    mean_hint: Optional[float],
    sum_f_hint: Optional[float],
    sum_fx_hint: Optional[float],
    steps: List[str],
) -> tuple[Optional[float], Optional[float], Optional[float], bool]:
    changed = False

    if all(r["f"] is not None for r in rows) and sum_f_hint is None:
        sum_f_hint = sum(r["f"] for r in rows)
        steps.append(f"از فراوانی‌های مشخص: Σf = {_fmt_num(sum_f_hint)}")
        changed = True

    if all(_effective_fx(r) is not None for r in rows) and sum_fx_hint is None:
        sum_fx_hint = sum(_effective_fx(r) for r in rows)
        steps.append(f"از مقادیر f×x مشخص: Σ(f×x) = {_fmt_num(sum_fx_hint)}")
        changed = True

    if (
        sum_f_hint is not None
        and sum_fx_hint is not None
        and mean_hint is None
        and abs(sum_f_hint) > 1e-12
    ):
        mean_hint = sum_fx_hint / sum_f_hint
        steps.append(
            f"میانگین = Σ(f×x) ÷ Σf = {_fmt_num(sum_fx_hint)} ÷ {_fmt_num(sum_f_hint)} = {_fmt_num(mean_hint)}"
        )
        changed = True

    if mean_hint is not None and sum_f_hint is not None and sum_fx_hint is None:
        sum_fx_hint = mean_hint * sum_f_hint
        steps.append(
            f"از میانگین و Σf: Σ(f×x) = میانگین × Σf = {_fmt_num(mean_hint)} × {_fmt_num(sum_f_hint)} = {_fmt_num(sum_fx_hint)}"
        )
        changed = True

    if (
        mean_hint is not None
        and sum_fx_hint is not None
        and sum_f_hint is None
        and abs(mean_hint) > 1e-12
    ):
        sum_f_hint = sum_fx_hint / mean_hint
        steps.append(
            f"از میانگین و Σ(f×x): Σf = {_fmt_num(sum_fx_hint)} ÷ {_fmt_num(mean_hint)} = {_fmt_num(sum_f_hint)}"
        )
        changed = True

    return mean_hint, sum_f_hint, sum_fx_hint, changed


def _apply_row_relations(rows: List[dict], steps: List[str]) -> bool:
    changed = False
    for i, row in enumerate(rows):
        name = _freq_row_name(row, i)
        f, x, fx = row["f"], row["x"], row["fx"]
        if f is not None and x is not None and fx is None:
            row["fx"] = f * x
            steps.append(f"در {name}: f×x = {_fmt_num(f)} × {_fmt_num(x)} = {_fmt_num(row['fx'])}")
            changed = True
        elif f is not None and fx is not None and x is None and abs(f) > 1e-12:
            row["x"] = fx / f
            steps.append(f"در {name}: x = (f×x) ÷ f = {_fmt_num(row['x'])}")
            changed = True
        elif x is not None and fx is not None and f is None and abs(x) > 1e-12:
            row["f"] = fx / x
            steps.append(f"در {name}: f = (f×x) ÷ x = {_fmt_num(row['f'])}")
            changed = True
    return changed


def _fill_single_missing_f(rows: List[dict], sum_f_hint: float, steps: List[str]) -> bool:
    unknown = [r for r in rows if r["f"] is None]
    if len(unknown) != 1:
        return False
    partial_f, _ = _partial_frequency_sums(rows)
    missing = sum_f_hint - partial_f
    if missing < -1e-9:
        return False
    i = rows.index(unknown[0])
    unknown[0]["f"] = missing
    steps.append(
        f"در {_freq_row_name(unknown[0], i)}: f = Σf − بقیه فراوانی‌ها = {_fmt_num(sum_f_hint)} − {_fmt_num(partial_f)} = {_fmt_num(missing)}"
    )
    return True


def _fill_single_missing_fx(rows: List[dict], sum_fx_hint: float, steps: List[str]) -> bool:
    unknown = [r for r in rows if r["fx"] is None and _effective_fx(r) is None]
    if len(unknown) != 1:
        return False
    _, partial_fx = _partial_frequency_sums(rows)
    missing = sum_fx_hint - partial_fx
    i = rows.index(unknown[0])
    unknown[0]["fx"] = missing
    steps.append(
        f"در {_freq_row_name(unknown[0], i)}: f×x = Σ(f×x) − بقیه = {_fmt_num(sum_fx_hint)} − {_fmt_num(partial_fx)} = {_fmt_num(missing)}"
    )
    return True


def _fill_one_unknown_f_from_mean(rows: List[dict], mean_hint: float, steps: List[str]) -> bool:
    unknown = [(i, r) for i, r in enumerate(rows) if r["f"] is None and r["x"] is not None]
    if len(unknown) != 1:
        return False
    i, row = unknown[0]
    partial_f, partial_fx = _partial_frequency_sums(rows)
    denom = mean_hint - row["x"]
    if abs(denom) < 1e-12:
        return False
    f_val = (partial_fx - mean_hint * partial_f) / denom
    if f_val < -1e-9:
        return False
    row["f"] = f_val
    steps.append(
        f"در {_freq_row_name(row, i)}: از معادله میانگین → f = {_fmt_num(f_val)}"
    )
    return True


def _fill_one_unknown_f_from_fx_sum(rows: List[dict], sum_fx_hint: float, steps: List[str]) -> bool:
    unknown = [(i, r) for i, r in enumerate(rows) if r["f"] is None and r["x"] is not None]
    if len(unknown) != 1:
        return False
    i, row = unknown[0]
    if abs(row["x"]) < 1e-12:
        return False
    _, partial_fx = _partial_frequency_sums(rows)
    fx_val = sum_fx_hint - partial_fx
    f_val = fx_val / row["x"]
    if f_val < -1e-9:
        return False
    row["f"] = f_val
    steps.append(
        f"در {_freq_row_name(row, i)}: f×x = {_fmt_num(fx_val)} → f = {_fmt_num(f_val)}"
    )
    return True


def _fill_two_unknown_f_system(
    rows: List[dict],
    sum_f_hint: float,
    sum_fx_hint: float,
    steps: List[str],
) -> bool:
    unknown = [(i, r) for i, r in enumerate(rows) if r["f"] is None and r["x"] is not None]
    if len(unknown) != 2:
        return False
    partial_f, partial_fx = _partial_frequency_sums(rows)
    c1 = sum_f_hint - partial_f
    c2 = sum_fx_hint - partial_fx
    (i1, r1), (i2, r2) = unknown
    x1, x2 = r1["x"], r2["x"]
    if abs(x1 - x2) < 1e-12:
        return False
    f1 = (c2 - c1 * x2) / (x1 - x2)
    f2 = c1 - f1
    if f1 < -1e-9 or f2 < -1e-9:
        return False
    r1["f"] = f1
    r2["f"] = f2
    steps.append(
        f"حل دستگاه دو معادله برای {_freq_row_name(r1, i1)} و {_freq_row_name(r2, i2)}: "
        f"f₁ = {_fmt_num(f1)} ، f₂ = {_fmt_num(f2)}"
    )
    return True


def _fill_frequency_rows(
    rows: List[dict],
    mean_hint: Optional[float],
    sum_f_hint: Optional[float],
    sum_fx_hint: Optional[float],
    steps: Optional[List[str]] = None,
) -> tuple[Optional[float], Optional[float], Optional[float]]:
    if steps is None:
        steps = []
    max_passes = len(rows) * 6 + 12
    for _ in range(max_passes):
        changed = False
        if _apply_class_x_inference(rows, steps):
            changed = True
        if _apply_row_relations(rows, steps):
            changed = True
        mean_hint, sum_f_hint, sum_fx_hint, hint_changed = _sync_global_hints(
            rows, mean_hint, sum_f_hint, sum_fx_hint, steps
        )
        if hint_changed:
            changed = True
        if sum_f_hint is not None and _fill_single_missing_f(rows, sum_f_hint, steps):
            changed = True
        if sum_fx_hint is not None and _fill_single_missing_fx(rows, sum_fx_hint, steps):
            changed = True
        if mean_hint is not None and _fill_one_unknown_f_from_mean(rows, mean_hint, steps):
            changed = True
        if sum_fx_hint is not None and _fill_one_unknown_f_from_fx_sum(rows, sum_fx_hint, steps):
            changed = True
        if (
            sum_f_hint is not None
            and sum_fx_hint is not None
            and _fill_two_unknown_f_system(rows, sum_f_hint, sum_fx_hint, steps)
        ):
            changed = True
        if not changed:
            break
    return mean_hint, sum_f_hint, sum_fx_hint


def frequency_table_html(rows_data: Sequence[dict], mean_hint=None, sum_f_hint=None, sum_fx_hint=None) -> str:
    rows: List[dict] = []
    for r in rows_data:
        rows.append({
            "class": str(r.get("class") or "").strip(),
            "f": _parse_optional_float(r.get("f")),
            "x": _parse_optional_float(r.get("x")),
            "fx": _parse_optional_float(r.get("fx")),
        })
    if not rows:
        raise ValueError("حداقل یک سطر وارد کنید.")
    mean_hint = _parse_optional_float(mean_hint)
    sum_f_hint = _parse_optional_float(sum_f_hint)
    sum_fx_hint = _parse_optional_float(sum_fx_hint)
    steps: List[str] = []
    mean_hint, sum_f_hint, sum_fx_hint = _fill_frequency_rows(
        rows, mean_hint, sum_f_hint, sum_fx_hint, steps
    )
    for row in rows:
        if row["f"] is not None and row["x"] is not None and row["fx"] is None:
            row["fx"] = row["f"] * row["x"]
    incomplete = any(row["f"] is None or row["x"] is None or row["fx"] is None for row in rows)
    if incomplete:
        missing = []
        for i, row in enumerate(rows):
            name = _freq_row_name(row, i)
            parts = []
            if row["f"] is None:
                parts.append("f")
            if row["x"] is None:
                parts.append("x")
            if row["fx"] is None and _effective_fx(row) is None:
                parts.append("f×x")
            if parts:
                missing.append(f"{name} ({'، '.join(parts)})")
        hint = "؛ ".join(missing[:4])
        if len(missing) > 4:
            hint += " …"
        raise ValueError(
            "با داده‌های فعلی همه سلول‌ها تکمیل نمی‌شود. "
            "میانگین یا Σf یا Σ(f×x) را وارد کنید، یا سلول‌های بیشتری پر کنید."
            + (f" ناقص: {hint}" if hint else "")
        )
    sum_f = sum(row["f"] for row in rows)
    sum_fx = sum(row["fx"] for row in rows)
    if abs(sum_f) < 1e-12:
        raise ValueError("مجموع فراوانی نمی‌تواند صفر باشد.")
    mean = sum_fx / sum_f
    header = (
        "<div class='stats-table-wrap'>"
        "<table class='stats-freq-table'>"
        "<thead><tr>"
        "<th>دسته</th><th>فراوانی (f)</th><th>مرکز دسته (x)</th><th>f × x</th>"
        "</tr></thead><tbody>"
    )
    body_rows = ""
    for row in rows:
        cls = row["class"] or "—"
        f_html = _html_m(format(row["f"], ".6g"))
        x_html = _html_m(format(row["x"], ".6g"))
        fx_html = _html_m(format(row["fx"], ".6g"))
        body_rows += (
            f"<tr><td>{cls}</td>"
            f"<td>{f_html}</td>"
            f"<td>{x_html}</td>"
            f"<td>{fx_html}</td></tr>"
        )
    sum_f_html = _html_m("Σf = " + format(sum_f, ".6g"))
    sum_fx_html = _html_m("Σ(f×x) = " + format(sum_fx, ".6g"))
    footer = (
        f"<tr class='stats-total-row'>"
        f"<td><strong>مجموع</strong></td>"
        f"<td>{sum_f_html}</td>"
        f"<td>—</td>"
        f"<td>{sum_fx_html}</td></tr>"
        "</tbody></table></div>"
    )
    table_html = header + body_rows + footer
    steps_html = ""
    if steps:
        items = "".join(f"<li>{step}</li>" for step in steps)
        steps_html = _solver_block(
            "مراحل تکمیل جدول",
            f"<ol class='stats-freq-steps'>{items}</ol>",
            "solver-answer--stats-steps",
        )
    return (
        steps_html
        + _solver_block("جدول فراوانی تکمیل‌شده", table_html)
        + _solver_rows(
            ("مجموع فراوانی", _html_m(f"Σf = {sum_f:.6g}")),
            ("مجموع f×x", _html_m(f"Σ(f×x) = {sum_fx:.6g}")),
            ("میانگین", _html_m(f"Σ(f×x) ÷ Σf = {mean:.6g}")),
        )
    )


def _parse_seq(text: str) -> List[float]:
    parts = _split_list_text(text)
    if len(parts) < 3:
        raise ValueError("حداقل ۳ عدد با کاما وارد کنید (مثال: 2, 5, 8, 11).")
    return [parse_float(p) for p in parts]


_SEQ_ML_CACHE: dict | None = None


def _fmt_num(v: float) -> str:
    if abs(v - round(v)) < 1e-9:
        return str(int(round(v)))
    return f"{v:.6g}"


def _fmt_formula(kind: str, simple: bool = True, **kw) -> str:
    def card(main: str, sub: str = "") -> str:
        sub_html = f'<div class="seq-formula-sub">{sub}</div>' if sub else ""
        tier = "seq-formula-card--simple" if simple else "seq-formula-card--advanced"
        return (
            f'<div class="seq-formula-card {tier}">'
            f'<div class="seq-formula-main">{main}</div>'
            f"{sub_html}"
            "</div>"
        )

    if kind == "arithmetic":
        a1, d = kw["a1"], kw["d"]
        sign = "+" if d >= 0 else "−"
        return card(
            _html_m(f"a_n = a_1 {sign} (n-1) \\cdot {_fmt_num(abs(d))}"),
            _html_m(f"a_1 = {_fmt_num(a1)}, \\quad d = {_fmt_num(d)}"),
        )
    if kind == "geometric":
        a1, r = kw["a1"], kw["r"]
        return card(
            _html_m(f"a_n = a_1 \\cdot r^{{n-1}}"),
            _html_m(f"a_1 = {_fmt_num(a1)}, \\quad r = {_fmt_num(r)}"),
        )
    if kind == "quadratic":
        a, b, c = kw["a"], kw["b"], kw["c"]
        parts = []
        if abs(a) > 1e-12:
            parts.append(f"{_fmt_num(a)}n^2")
        if abs(b) > 1e-12:
            sign = "+" if b >= 0 else "−"
            parts.append(f" {sign} {_fmt_num(abs(b))}n")
        if abs(c) > 1e-12 or not parts:
            sign = "+" if c >= 0 else "−"
            parts.append(f" {sign} {_fmt_num(abs(c))}")
        expr = "".join(parts).strip()
        return card(_html_m(f"a_n = {expr}"))
    if kind == "recurrence":
        return card(_html_m(kw["formula"]))
    if kind in ("famous", "polynomial"):
        name = kw.get("name", "")
        sub = _html_m(f"\\text{{{name}}}") if name else ""
        return card(_html_m(kw["formula"]), sub)
    return card(_html_m(kw.get("formula", "?")))


def _render_info_html(info: dict, simple: bool = True) -> str:
    kind = info["kind"]
    if kind == "arithmetic":
        return _fmt_formula("arithmetic", simple=simple, a1=info["a1"], d=info["d"])
    if kind == "geometric":
        return _fmt_formula("geometric", simple=simple, a1=info["a1"], r=info["r"])
    if kind == "quadratic":
        return _fmt_formula("quadratic", simple=simple, a=info["a"], b=info["b"], c=info["c"])
    if kind == "polynomial":
        return _fmt_formula("polynomial", simple=simple, formula=info["formula"])
    if kind in ("recurrence", "delayed_geometric"):
        return _fmt_formula("recurrence", simple=simple, formula=info["formula"])
    if kind == "famous":
        return _fmt_formula(
            "famous",
            simple=simple,
            formula=info["formula"],
            name=info.get("name", ""),
        )
    return info.get("html", "")


def _formula_signature(info: dict) -> str:
    if info.get("formula"):
        return f"{info['kind']}:{info['formula']}"
    if info["kind"] == "arithmetic":
        return f"arithmetic:{info['a1']}:{info['d']}"
    if info["kind"] == "geometric":
        return f"geometric:{info['a1']}:{info['r']}"
    if info["kind"] == "quadratic":
        return f"quadratic:{info['a']}:{info['b']}:{info['c']}"
    return info["kind"]


def _collect_advanced_formulas(nums: Sequence[float]) -> List[dict]:
    seen: set[str] = set()
    out: List[dict] = []

    def add(hit: Optional[dict]) -> None:
        if not hit:
            return
        sig = _formula_signature(hit)
        if sig in seen:
            return
        seen.add(sig)
        out.append(hit)

    for det in (
        _try_famous_sequences,
        _try_higher_arithmetic,
        _try_delayed_geometric,
        _try_geometric_from_k,
    ):
        add(det(nums))
    for deg in (2, 3, 4, 5):
        add(_try_polynomial(nums, deg))
    add(_try_linear_recurrence(nums))
    if not out:
        add(_sequence_ml_guess(nums))
    return out


def _seq_close(a: float, b: float, tol: float = 1e-4) -> bool:
    return abs(a - b) <= tol * max(1.0, abs(b))


def _seq_extend(info: dict, n: int) -> float:
    """Compute the n-th term from a detected sequence descriptor."""
    if n < 1:
        raise ValueError("شماره جمله باید عدد طبیعی باشد.")
    kind = info["kind"]
    if kind == "arithmetic":
        return info["a1"] + (n - 1) * info["d"]
    if kind == "geometric":
        return info["a1"] * (info["r"] ** (n - 1))
    if kind == "quadratic":
        return info["a"] * n * n + info["b"] * n + info["c"]
    if kind == "polynomial":
        import numpy as np
        return float(np.polyval(info["coeffs"], n))
    if kind == "recurrence":
        order = len(info["coeffs"])
        seq = list(info["seeds"])
        while len(seq) < n:
            seq.append(sum(info["coeffs"][j] * seq[-(j + 1)] for j in range(order)))
        return float(seq[n - 1])
    if kind == "delayed_geometric":
        if n <= info["start_n"]:
            return float(info["seeds"][n - 1])
        base = info["seeds"][-1]
        return float(base * (info["r"] ** (n - info["start_n"])))
    if kind == "famous":
        gen = info.get("generator")
        if gen:
            return float(gen(n))
        raise ValueError("محاسبه جمله برای این دنباله پشتیبانی نمی‌شود.")
    raise ValueError("محاسبه جمله برای این نوع دنباله پشتیبانی نمی‌شود.")


def _fib(n: int) -> float:
    if n <= 0:
        return 0
    if n <= 2:
        return 1
    a, b = 1.0, 1.0
    for _ in range(3, n + 1):
        a, b = b, a + b
    return b


def _lucas(n: int) -> float:
    if n == 1:
        return 2
    if n == 2:
        return 1
    a, b = 2.0, 1.0
    for _ in range(3, n + 1):
        a, b = b, a + b
    return b


def _tribonacci(n: int) -> float:
    if n == 1:
        return 0
    if n == 2:
        return 0
    if n == 3:
        return 1
    a, b, c = 0.0, 0.0, 1.0
    for _ in range(4, n + 1):
        a, b, c = b, c, a + b + c
    return c


def _match_generator(nums: Sequence[float], gen, formula: str, name: str) -> Optional[dict]:
    for i, v in enumerate(nums):
        try:
            expected = float(gen(i + 1))
        except (OverflowError, ValueError, ZeroDivisionError):
            return None
        if not _seq_close(v, expected):
            return None
    return {
        "kind": "famous",
        "name": name,
        "formula": formula,
        "generator": gen,
        "html": _fmt_formula("famous", formula=formula),
    }


def _build_famous_catalog() -> List[tuple]:
    """Curated catalog of well-known integer sequences."""
    catalog: List[tuple] = [
        ("اعداد طبیعی", lambda k: float(k), "n"),
        ("اعداد زوج", lambda k: 2.0 * k, "2n"),
        ("اعداد فرد", lambda k: 2.0 * k - 1, "2n-1"),
        ("مربع‌ها", lambda k: float(k * k), "n^2"),
        ("مکعب‌ها", lambda k: float(k ** 3), "n^3"),
        ("مثلثی", lambda k: k * (k + 1) / 2, "n(n+1)/2"),
        ("مربعی هرمی", lambda k: k * (k + 1) * (2 * k + 1) / 6, "n(n+1)(2n+1)/6"),
        ("شش‌ضلعی", lambda k: k * (2 * k - 1), "n(2n-1)"),
        ("پنج‌ضلعی", lambda k: k * (3 * k - 1) / 2, "n(3n-1)/2"),
        ("فیبوناچی", _fib, "F_n"),
        ("لوکاس", _lucas, "L_n"),
        ("Tribonacci", _tribonacci, "T_n"),
        ("توان ۲", lambda k: float(2 ** k), "2^n"),
        ("توان ۳", lambda k: float(3 ** k), "3^n"),
        ("توان ۵", lambda k: float(5 ** k), "5^n"),
        ("۲^n-1", lambda k: float(2 ** k - 1), "2^n-1"),
        ("۲^(n-1)-1", lambda k: float(2 ** (k - 1) - 1) if k >= 1 else 0, "2^(n-1)-1"),
        ("۲^n+1", lambda k: float(2 ** k + 1), "2^n+1"),
        ("فاکتوریل", lambda k: float(math.factorial(k)), "n!"),
        ("n^2+n", lambda k: k * k + k, "n^2+n"),
        ("n^2-n", lambda k: k * k - k, "n^2-n"),
        ("n^2+1", lambda k: float(k * k + 1), "n^2+1"),
        ("n^2-1", lambda k: float(k * k - 1), "n^2-1"),
        ("n^3-n", lambda k: float(k ** 3 - k), "n^3-n"),
        ("n(n+1)(n+2)/6", lambda k: k * (k + 1) * (k + 2) / 6, "n(n+1)(n+2)/6"),
        ("n(n+1)(n+2)(n+3)/24", lambda k: k * (k + 1) * (k + 2) * (k + 3) / 24, "C(n+3,4)"),
        ("۱/n", lambda k: 1.0 / k, "1/n"),
        ("۱/n²", lambda k: 1.0 / (k * k), "1/n^2"),
        ("(-1)^n", lambda k: (-1.0) ** k, "(-1)^n"),
        ("(-1)^n*n", lambda k: (-1.0) ** k * k, "(-1)^n*n"),
        ("n+1", lambda k: float(k + 1), "n+1"),
        ("n-1", lambda k: float(k - 1), "n-1"),
        ("2n-1", lambda k: 2.0 * k - 1, "2n-1"),
        ("3n-2", lambda k: 3.0 * k - 2, "3n-2"),
        ("4n-3", lambda k: 4.0 * k - 3, "4n-3"),
        ("5n-4", lambda k: 5.0 * k - 4, "5n-4"),
        ("⌊n²/2⌋", lambda k: float(k * k // 2), "floor(n^2/2)"),
        ("Catalan", lambda k: float(math.comb(2 * k, k) // (k + 1)) if k >= 1 else 1, "C_n"),
        ("a_n=2^(n-2), n>=2", lambda k: float(2 ** (k - 2)) if k >= 2 else 1.0, "2^(n-2) (n>=2)"),
        ("a_n=2^(n-1)", lambda k: float(2 ** (k - 1)), "2^(n-1)"),
        ("جمع ارقام n", lambda k: float(sum(int(d) for d in str(int(k)))), "digit_sum(n)"),
    ]
    primes = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47]
    catalog.append(("اعداد اول", lambda k: float(primes[k - 1]) if k <= len(primes) else float("nan"), "p_n"))
    return catalog


def _try_famous_sequences(nums: Sequence[float]) -> Optional[dict]:
    for name, gen, formula in _build_famous_catalog():
        hit = _match_generator(nums, gen, formula, name)
        if hit:
            return hit
    return None


def _try_linear_recurrence(nums: Sequence[float], max_order: int = 6) -> Optional[dict]:
    """Detect a_n = c1*a_{n-1} + ... + ck*a_{n-k} with seed values."""
    try:
        import numpy as np
    except ImportError:
        return None

    n = len(nums)
    best: Optional[dict] = None
    for order in range(1, min(max_order, n - 1) + 1):
        if n <= order:
            continue
        rows, targets = [], []
        for i in range(order, n):
            rows.append([nums[i - j - 1] for j in range(order)])
            targets.append(nums[i])
        A = np.array(rows, dtype=float)
        b = np.array(targets, dtype=float)
        coeffs, _, rank, _ = np.linalg.lstsq(A, b, rcond=1e-9)
        if rank < order:
            continue
        ok = True
        for i in range(order, n):
            pred = sum(float(coeffs[j]) * nums[i - j - 1] for j in range(order))
            if not _seq_close(pred, nums[i], 1e-3):
                ok = False
                break
        if not ok:
            continue
        int_coeffs = all(abs(c - round(c)) < 1e-6 for c in coeffs)
        seeds = [float(x) for x in nums[:order]]
        terms = []
        for j, c in enumerate(coeffs):
            if abs(c) < 1e-9:
                continue
            cv = int(round(c)) if int_coeffs else float(c)
            if j == 0:
                terms.append(f"{_fmt_num(cv)}*a_(n-1)")
            else:
                terms.append(f"{_fmt_num(cv)}*a_(n-{j + 1})")
        formula = "a_n = " + " + ".join(terms) if terms else "a_n = 0"
        candidate = {
            "kind": "recurrence",
            "order": order,
            "coeffs": [float(c) for c in coeffs],
            "seeds": seeds,
            "formula": formula,
            "html": _fmt_formula("recurrence", formula=formula),
            "_score": order,
        }
        if best is None or candidate["_score"] < best["_score"]:
            best = candidate
    if best:
        best.pop("_score", None)
    return best


def _try_delayed_geometric(nums: Sequence[float]) -> Optional[dict]:
    """Geometric tail after initial seed terms (e.g. 1,1,2,4,8)."""
    n = len(nums)
    for start in range(1, n - 1):
        tail = nums[start:]
        if any(abs(x) < 1e-12 for x in tail[:-1]):
            continue
        ratios = [tail[i + 1] / tail[i] for i in range(len(tail) - 1)]
        if not ratios:
            continue
        r = ratios[0]
        if all(_seq_close(rv, r) for rv in ratios):
            seeds = [float(x) for x in nums[: start + 1]]
            formula = (
                f"a_n = {_fmt_num(seeds[-1])} * {_fmt_num(r)}^(n-{start + 1})  (n>{start + 1})"
                if start + 1 < n
                else f"a_n = {_fmt_num(nums[0])} * {_fmt_num(r)}^(n-1)"
            )
            return {
                "kind": "delayed_geometric",
                "start_n": start + 1,
                "seeds": seeds,
                "r": float(r),
                "formula": formula,
                "html": _fmt_formula("recurrence", formula=formula),
            }
    return None


def _try_geometric_from_k(nums: Sequence[float]) -> Optional[dict]:
    """Full geometric if we skip an irregular first ratio."""
    n = len(nums)
    if n < 3 or any(abs(x) < 1e-12 for x in nums):
        return None
    ratios = [nums[i + 1] / nums[i] for i in range(n - 1)]
    for skip in range(1, n - 1):
        sub = ratios[skip:]
        if not sub:
            continue
        r = sub[0]
        if all(_seq_close(rv, r) for rv in sub):
            a_start = nums[skip]
            start_idx = skip
            if _seq_close(nums[start_idx + 1], a_start * r):
                formula = f"a_n = {_fmt_num(a_start)} * {_fmt_num(r)}^(n-{start_idx + 1})  (n>{start_idx + 1})"
                return {
                    "kind": "delayed_geometric",
                    "start_n": start_idx + 1,
                    "seeds": [float(x) for x in nums[: start_idx + 1]],
                    "r": float(r),
                    "formula": formula,
                    "html": _fmt_formula("recurrence", formula=formula),
                }
    return None


def _try_polynomial(nums: Sequence[float], degree: int) -> Optional[dict]:
    if len(nums) < degree + 2:
        return None
    try:
        import numpy as np
    except ImportError:
        return None
    x = np.arange(1, len(nums) + 1, dtype=float)
    y = np.array(nums, dtype=float)
    coeffs = np.polyfit(x, y, degree)
    for i, v in enumerate(nums):
        pred = float(np.polyval(coeffs, i + 1))
        if not _seq_close(v, pred, 1e-3):
            return None
    if degree == 2:
        a, b, c = float(coeffs[0]), float(coeffs[1]), float(coeffs[2])
        return {
            "kind": "quadratic",
            "a": a, "b": b, "c": c,
            "html": _fmt_formula("quadratic", a=a, b=b, c=c),
        }
    terms = []
    for i, coef in enumerate(coeffs):
        power = degree - i
        cval = float(coef)
        if abs(cval) < 1e-10:
            continue
        if power == 0:
            terms.append(f"{_fmt_num(cval)}")
        elif power == 1:
            terms.append(f"{_fmt_num(cval)}n")
        else:
            terms.append(f"{_fmt_num(cval)}n^{power}")
    formula = "a_n = " + " + ".join(terms).replace("+ -", "- ")
    return {
        "kind": "polynomial",
        "formula": formula,
        "coeffs": [float(c) for c in coeffs],
        "html": _fmt_formula("polynomial", formula=formula),
    }


def _try_higher_arithmetic(nums: Sequence[float]) -> Optional[dict]:
    if len(nums) < 4:
        return None
    diffs = [nums[i + 1] - nums[i] for i in range(len(nums) - 1)]
    d2 = [diffs[i + 1] - diffs[i] for i in range(len(diffs) - 1)]
    if d2 and all(_seq_close(d - d2[0], 0) for d in d2):
        a1, d1, d2v = nums[0], diffs[0], d2[0]
        return {
            "kind": "quadratic",
            "a": d2v / 2,
            "b": d1 - 3 * d2v / 2,
            "c": a1 - d1 + d2v,
            "html": _fmt_formula("quadratic", a=d2v / 2, b=d1 - 3 * d2v / 2, c=a1 - d1 + d2v),
        }
    return None


def _seq_features(nums: Sequence[float]) -> List[float]:
    import numpy as np
    arr = np.array(nums, dtype=float)
    diffs = np.diff(arr)
    ratios = np.divide(arr[1:], arr[:-1], where=np.abs(arr[:-1]) > 1e-12, out=np.zeros_like(arr[1:]))
    d2 = np.diff(diffs) if len(diffs) > 1 else np.array([0.0])
    d3 = np.diff(d2) if len(d2) > 1 else np.array([0.0])
    return [
        float(len(nums)),
        float(np.mean(arr)),
        float(np.std(arr) if len(arr) > 1 else 0),
        float(np.mean(diffs)),
        float(np.std(diffs) if len(diffs) > 1 else 0),
        float(np.mean(np.abs(diffs))),
        float(np.mean(ratios)),
        float(np.std(ratios) if len(ratios) > 1 else 0),
        float(np.mean(d2)),
        float(np.std(d2) if len(d2) > 1 else 0),
        float(np.mean(d3)) if len(d3) else 0.0,
        float(arr[-1] - arr[0]),
        float(arr[-1] / arr[0]) if abs(arr[0]) > 1e-12 else 0.0,
        float(arr[-1] / arr[-2]) if len(arr) > 1 and abs(arr[-2]) > 1e-12 else 0.0,
        float(np.max(np.abs(diffs - np.mean(diffs))) if len(diffs) > 1 else 0),
    ]


def _train_sequence_ml():
    global _SEQ_ML_CACHE
    if _SEQ_ML_CACHE is not None:
        return _SEQ_ML_CACHE
    try:
        import numpy as np
        from sklearn.ensemble import GradientBoostingClassifier
    except ImportError:
        _SEQ_ML_CACHE = {}
        return _SEQ_ML_CACHE

    rng = np.random.default_rng(42)
    X_train, y_train = [], []

    def add(seq, label):
        if len(seq) >= 3:
            X_train.append(_seq_features(seq))
            y_train.append(label)

    for _ in range(2500):
        a1, d = rng.uniform(-10, 20), rng.uniform(-10, 10)
        add([a1 + i * d for i in range(rng.integers(4, 8))], "arithmetic")
        a1, r = rng.uniform(0.5, 5), rng.uniform(-3, 3)
        if abs(r) < 0.15:
            r = 0.5
        add([a1 * (r ** i) for i in range(rng.integers(4, 8))], "geometric")
        add([float((i + 1) ** 2) for i in range(rng.integers(4, 8))], "square")
        add([float(i * (i + 1) / 2) for i in range(1, rng.integers(5, 9))], "triangular")
        add([_fib(i) for i in range(1, rng.integers(5, 9))], "fib")
        add([_lucas(i) for i in range(1, rng.integers(5, 9))], "lucas")
        add([float(2 ** i) for i in range(rng.integers(4, 8))], "pow2")
        seeds = [rng.uniform(0, 5), rng.uniform(0, 5)]
        r = rng.choice([2, 3, -2, 0.5, -0.5])
        seq = list(seeds)
        for _ in range(rng.integers(3, 6)):
            seq.append(seq[-1] * r)
        add(seq, "delayed_geo")
        c1, c2 = rng.integers(-3, 4), rng.integers(-3, 4)
        s = [rng.uniform(-3, 8), rng.uniform(-3, 8)]
        for _ in range(rng.integers(3, 6)):
            s.append(c1 * s[-1] + c2 * s[-2])
        add(s, "recurrence")
        a, b, c = rng.uniform(-2, 2), rng.uniform(-5, 5), rng.uniform(-10, 10)
        add([a * i * i + b * i + c for i in range(1, rng.integers(5, 8))], "quadratic")

    clf = GradientBoostingClassifier(
        n_estimators=200,
        max_depth=6,
        learning_rate=0.08,
        random_state=42,
    )
    clf.fit(np.array(X_train), np.array(y_train))
    _SEQ_ML_CACHE = {"clf": clf}
    return _SEQ_ML_CACHE


def _sequence_ml_guess(nums: Sequence[float]) -> Optional[dict]:
    cache = _train_sequence_ml()
    if not cache.get("clf"):
        return None

    label = cache["clf"].predict([_seq_features(nums)])[0]
    if label == "arithmetic":
        d = float(sum(nums[i + 1] - nums[i] for i in range(len(nums) - 1)) / (len(nums) - 1))
        a1 = float(nums[0])
        if all(_seq_close(nums[i], a1 + i * d) for i in range(len(nums))):
            return {"kind": "arithmetic", "a1": a1, "d": d, "html": _fmt_formula("arithmetic", a1=a1, d=d)}
    if label == "geometric" and all(abs(x) > 1e-12 for x in nums):
        import math
        logs = [math.log(abs(nums[i + 1] / nums[i])) for i in range(len(nums) - 1)]
        r = float(math.exp(sum(logs) / len(logs)) * (1 if nums[1] / nums[0] > 0 else -1))
        a1 = float(nums[0])
        if all(_seq_close(nums[i], a1 * (r ** i)) for i in range(len(nums))):
            return {"kind": "geometric", "a1": a1, "r": r, "html": _fmt_formula("geometric", a1=a1, r=r)}
    if label in ("delayed_geo", "recurrence"):
        hit = _try_linear_recurrence(nums) or _try_delayed_geometric(nums) or _try_geometric_from_k(nums)
        if hit:
            return hit
    if label == "quadratic":
        hit = _try_higher_arithmetic(nums) or _try_polynomial(nums, 2)
        if hit:
            return hit
    if label == "fib":
        hit = _match_generator(nums, _fib, "F_n", "فیبوناچی")
        if hit:
            return hit
    return _try_linear_recurrence(nums) or _try_delayed_geometric(nums)


def _try_arithmetic(nums: Sequence[float]) -> Optional[dict]:
    if len(nums) < 2:
        return None
    diffs = [nums[i + 1] - nums[i] for i in range(len(nums) - 1)]
    if all(_seq_close(d - diffs[0], 0) for d in diffs):
        a1, d = nums[0], diffs[0]
        return {
            "kind": "arithmetic",
            "a1": a1,
            "d": d,
            "html": _fmt_formula("arithmetic", a1=a1, d=d),
        }
    return None


def _try_geometric(nums: Sequence[float]) -> Optional[dict]:
    if len(nums) < 2 or any(abs(x) < 1e-12 for x in nums):
        return None
    ratios = [nums[i + 1] / nums[i] for i in range(len(nums) - 1)]
    if all(_seq_close(r - ratios[0], 0) for r in ratios):
        a1, r = nums[0], ratios[0]
        return {
            "kind": "geometric",
            "a1": a1,
            "r": r,
            "html": _fmt_formula("geometric", a1=a1, r=r),
        }
    return None


def _detect_sequence(nums: Sequence[float]) -> dict:
    simple = _try_arithmetic(nums) or _try_geometric(nums)
    if simple:
        return simple
    advanced = _collect_advanced_formulas(nums)
    if advanced:
        return advanced[0]
    raise ValueError(
        "نوع دنباله تشخیص داده نشد. موتور پیشرفتهٔ دنباله از وابستگی خطی، "
        "هندسی با بذر، چندجمله‌ای، فیبوناچی/لوکاس و ۴۰+ دنبالهٔ معروف پشتیبانی می‌کند."
    )


def sequence_formula(text: str) -> str:
    nums = _parse_seq(text)
    simple = _try_arithmetic(nums) or _try_geometric(nums)
    if simple:
        info = simple
        formula_html = _render_info_html(info, simple=True)
        tier_note = ""
    else:
        advanced = _collect_advanced_formulas(nums)
        if not advanced:
            raise ValueError(
                "نوع دنباله تشخیص داده نشد. موتور پیشرفتهٔ دنباله از وابستگی خطی، "
                "هندسی با بذر، چندجمله‌ای، فیبوناچی/لوکاس و ۴۰+ دنبالهٔ معروف پشتیبانی می‌کند."
            )
        info = advanced[0]
        cards = "".join(_render_info_html(hit, simple=False) for hit in advanced[:3])
        tier_note = (
            '<p class="seq-advanced-note">فرمول ساده (حسابی یا هندسی) یافت نشد؛ '
            "فرمول‌های پیشرفته:</p>"
            f'<div class="seq-formula-advanced-list">{cards}</div>'
        )
        formula_html = tier_note
    kind_map = {
        "arithmetic": "حسابی",
        "geometric": "هندسی",
        "quadratic": "درجه دوم (سه‌جمله‌ای)",
        "polynomial": "چندجمله‌ای",
        "recurrence": "بازگشتی",
        "delayed_geometric": "هندسی با بذر",
        "famous": info.get("name", "معروف"),
    }
    kind = kind_map.get(info["kind"], info["kind"])
    input_terms = " ، ".join(_fmt_num(v) for v in nums)
    next_val = _seq_extend(info, len(nums) + 1)
    nth_example = _seq_extend(info, min(10, len(nums) + 3))
    return (
        _solver_block("نوع دنباله", f'<span class="seq-kind-badge">{kind}</span>')
        + _solver_block("جملات ورودی", _html_m(input_terms))
        + _solver_block("فرمول جمله عمومی", formula_html)
        + _solver_block("جمله بعدی", _html_m(f"a_{len(nums)+1} = {_fmt_num(next_val)}"))
        + _solver_block(
            "نمونه محاسبه",
            _html_m(f"a_{min(10, len(nums)+3)} = {_fmt_num(nth_example)}"),
        )
    )


def sequence_nth_term(text: str, n: int) -> str:
    nums = _parse_seq(text)
    simple = _try_arithmetic(nums) or _try_geometric(nums)
    if simple:
        info = simple
        formula_html = _render_info_html(info, simple=True)
    else:
        info = _detect_sequence(nums)
        formula_html = _render_info_html(info, simple=False)
    n = parse_int(str(n))
    val = _seq_extend(info, n)
    return _solver_rows(
        (f"جمله {n} ام:", _html_m(f"a_{n} = {val:.8g}")),
        ("فرمول:", formula_html),
    )


def distance_points(x1: float, y1: float, x2: float, y2: float) -> str:
    d = math.hypot(x2 - x1, y2 - y1)
    return _solver_answer("فاصله:", _html_m(f"{d:.8g}"))


def midpoint_points(x1: float, y1: float, x2: float, y2: float) -> str:
    mx, my = (x1 + x2) / 2, (y1 + y2) / 2
    return _solver_answer("نقطه میانی:", _html_m(f"M({mx:.6g}, {my:.6g})"))


def stats_summary(text: str) -> str:
    nums = _nums_from_list(text)
    nums_sorted = sorted(nums)
    mean = sum(nums) / len(nums)
    mid = len(nums_sorted) // 2
    if len(nums_sorted) % 2:
        median = nums_sorted[mid]
    else:
        median = (nums_sorted[mid - 1] + nums_sorted[mid]) / 2
    min_html = _html_m(f"{min(nums):.6g}")
    max_html = _html_m(f"{max(nums):.6g}")
    return _solver_rows(
        ("تعداد:", _html_m(str(len(nums)))),
        ("میانگین:", _html_m(f"{mean:.6g}")),
        ("میانه:", _html_m(f"{median:.6g}")),
        (
            "کمینه / بیشینه:",
            f"{min_html} / {max_html}",
        ),
    )


def _nums_from_list(text: str) -> List[float]:
    parts = [p.strip() for p in normalize_digits(text).split(",") if p.strip()]
    if not parts:
        raise ValueError("حداقل یک عدد وارد کنید.")
    return [parse_float(p) for p in parts]


def percent_change(old: float, new: float) -> str:
    if abs(old) < 1e-12:
        raise ValueError("مقدار اولیه نمی‌تواند صفر باشد.")
    pct = (new - old) / abs(old) * 100
    sign = "افزایش" if pct >= 0 else "کاهش"
    pct_html = _html_m(f"{abs(pct):.4f}%")
    old_html = _html_m(f"{old}")
    new_html = _html_m(f"{new}")
    return _solver_answer(
        f"{sign}:",
        f"{pct_html} ({old_html} → {new_html})",
    )


def logarithm_value(x: float, base: float) -> str:
    if x <= 0 or base <= 0 or abs(base - 1) < 1e-12:
        raise ValueError("x و پایه باید مثبت باشند و پایه ≠ 1.")
    val = math.log(x, base)
    return _solver_answer("نتیجه", _html_m(f"log_{base}({x}) = {val:.8g}"))



# ═════════════════════════════════════════════════════════════════════════
# راند ۳۶ — ابزارهای اختصاصی پایهٔ ۷ و پایهٔ ۹ (تفکیک واقعی پایه‌ها)
# پایهٔ ۷: اعداد صحیح / تناسب / محیط و مساحت
# پایهٔ ۹: تشابه / تابع خطی / سیستم معادلات خطی / زوایای مثلث
# ═════════════════════════════════════════════════════════════════════════

def _r36_signed_num(tok: str) -> float:
    s = normalize_digits(tok).replace("−", "-").replace(" ", "")
    return parse_float(s)


def integers_arith_html(expr: str) -> str:
    """عملیات اعداد صحیح با گام‌به‌گام قانون علامت‌ها (پایهٔ ۷)."""
    s = normalize_digits(expr or "").replace("−", "-").replace("×", "*").replace("÷", "/").replace("،", ",").replace(" ", "")
    if not s:
        raise ValueError("عبارت را وارد کنید (مثلاً -12 + 5 × -3).")
    # توکن‌سازی: عدد (با علامت) یا عملگر
    tokens: List[str] = []
    i = 0
    while i < len(s):
        ch = s[i]
        if ch in "+-*/":
            tokens.append(ch)
            i += 1
        elif ch.isdigit() or ch == ".":
            j = i
            while j < len(s) and (s[j].isdigit() or s[j] == "."):
                j += 1
            tokens.append(s[i:j])
            i = j
        else:
            raise ValueError(f"نویسهٔ ناشناخته در عبارت: «{ch}»")
    # علامت یکانی: - عدد در ابتدا یا بعد از عملگر
    merged: List[str] = []
    k = 0
    while k < len(tokens):
        t = tokens[k]
        if t == "-" and (not merged or merged[-1] in "+-*/"):
            if k + 1 < len(tokens) and tokens[k + 1] not in "+-*/":
                merged.append("-" + tokens[k + 1])
                k += 2
                continue
        merged.append(t)
        k += 1
    # اعتبارسنجی توالی: عملگرها فقط در جایگاه فرد
    if not merged or merged[0] in "+-*/":
        raise ValueError("عبارت با عدد شروع شود.")
    for idx, t in enumerate(merged):
        if (t in "+-*/") != (idx % 2 == 1):
            raise ValueError("توالی عدد و عملگر معتبر نیست.")
    # گام ۱: ضرب و تقسیم (ترتیب عملیات) — به‌صورت پیوسته روی توکن‌ها
    vals: List[float] = []
    ops: List[str] = []
    md_steps: List[str] = []
    cur = float(_r36_signed_num(merged[0]))
    pending_op: str | None = None
    for t in merged[1:]:
        if t in "+-*/":
            pending_op = t
            continue
        v = _r36_signed_num(t)
        if pending_op == "*":
            md_steps.append(f"{_g(cur)} × ({_g(v)}) = {_g(cur * v)}")
            cur = cur * v
        elif pending_op == "/":
            if abs(v) < 1e-12:
                raise ValueError("تقسیم بر صفر تعریف نشده است.")
            md_steps.append(f"{_g(cur)} ÷ ({_g(v)}) = {_g(cur / v)}")
            cur = cur / v
        elif pending_op == "+":
            vals.append(cur)
            ops.append("+")
            cur = v
        elif pending_op == "-":
            vals.append(cur)
            ops.append("-")
            cur = v
    vals.append(cur)
    rows: List[tuple[str, str]] = [("عبارت", _html_m(expr.strip()))]
    if md_steps:
        rows.append(("گام ۱ — ضرب و تقسیم (ترتیب عملیات)", _html_m("  ،  ".join(md_steps))))
    if vals:
        acc = vals[0]
        add_steps = []
        for op, v in zip(ops, vals[1:]):
            lhs = acc
            acc = acc + v if op == "+" else acc - v
            add_steps.append(f"{_g(lhs)} {op} ({_g(v)}) = {_g(acc)}")
        if add_steps:
            rows.append(("گام ۲ — جمع و تفریق", _html_m("  ،  ".join(add_steps))))
    else:
        acc = cur
    rows.append(("نتیجهٔ نهایی", _html_m(_g(acc))))
    rows.append(("قانون علامت", "منفی × منفی = مثبت ، منفی × مثبت = منفی"))
    return _solver_rows(*rows)


def _g(v: float) -> str:
    if v == int(v):
        return str(int(v))
    return f"{v:.6g}"


def _pf(val: str) -> Optional[float]:
    """parse با پشتیبانی از «؟» برای تناسب."""
    s = normalize_digits(str(val or "")).strip().replace("؟", "?").replace("؟", "?")
    if s in ("?", "", "-", "x", "X"):
        return None
    return parse_float(s)


def proportion_html(a, b, c, d) -> str:
    """حل تناسب a/b = c/d با یک مجهول (پایهٔ ۷)."""
    vals = [_pf(a), _pf(b), _pf(c), _pf(d)]
    unknown_idx = [i for i, v in enumerate(vals) if v is None]
    if len(unknown_idx) != 1:
        raise ValueError("دقیقاً یکی از چهار جایگاه باید مجهول (؟) باشد؛ سه جایگاه دیگر را عدد بدهید.")
    if any(v is not None and abs(v) < 1e-12 for v in vals):
        raise ValueError("هیچ‌یک از عضوهای تناسب نمی‌تواند صفر باشد.")
    idx = unknown_idx[0]
    names = ["a", "b", "c", "d"]
    a_, b_, c_, d_ = vals
    # a/b = c/d → ضربدرعرضی
    if idx == 0:
        x = (b_ * c_) / d_
        eq = f"? / {b_} = {c_} / {d_}"
        work = f"? = ({b_} × {c_}) ÷ {d_} = {b_ * c_} ÷ {d_} = {_g(x)}"
    elif idx == 1:
        x = (a_ * d_) / c_
        eq = f"{a_} / ? = {c_} / {d_}"
        work = f"? = ({a_} × {d_}) ÷ {c_} = {a_ * d_} ÷ {c_} = {_g(x)}"
    elif idx == 2:
        x = (a_ * d_) / b_
        eq = f"{a_} / {b_} = ? / {d_}"
        work = f"? = ({a_} × {d_}) ÷ {b_} = {a_ * d_} ÷ {b_} = {_g(x)}"
    else:
        x = (b_ * c_) / a_
        eq = f"{a_} / {b_} = {c_} / ?"
        work = f"? = ({b_} × {c_}) ÷ {a_} = {b_ * c_} ÷ {a_} = {_g(x)}"
    ratio = None
    if a_ is not None and b_ is not None:
        ratio = a_ / b_
    rows = [
        ("تناسب", _html_m(eq)),
        ("قاعدهٔ ضربدرعرضی", "حاصل‌ضرب هر دو طرفِ متقابل با هم برابر است"),
        ("حل", _html_m(work)),
        (f"مقدار مجهول ({names[idx]})", _html_m(f"{names[idx]} = {_g(x)}")),
    ]
    if ratio is not None:
        rows.append(("نسبت ثابت", _html_m(f"k = a ÷ b = {_g(ratio)}")))
        rows.append(("معنی", "در تناسب، نسبت هر دو جفت همیشه برابر است."))
    return _solver_rows(*rows)


_R36_SHAPES = {
    "square": ("مربع", ["a"]),
    "rectangle": ("مستطیل", ["a", "b"]),
    "triangle": ("مثلث", ["a", "h", "b", "c"]),
    "parallelogram": ("متوازی‌الاضلاع", ["a", "h"]),
    "trapezoid": ("ذوزنقه", ["a", "b", "h"]),
    "circle": ("دایره", ["r"]),
    "rhombus": ("لوزی", ["a", "h"]),
}


def perimeter_area_html(shape: str, params: dict) -> str:
    """محیط و مساحت شکل‌های پایهٔ ۷ با فرمول و محاسبه."""
    key = (shape or "").strip().lower()
    if key not in _R36_SHAPES:
        raise ValueError("نوع شکل را انتخاب کنید.")
    fa_name, fields = _R36_SHAPES[key]
    p = {}
    for f_ in fields:
        raw = params.get(f_)
        if raw is None or str(raw).strip() in ("", "-", "؟", "?"):
            raise ValueError(f"اندازهٔ لازم «{f_}» را وارد کنید.")
        p[f_] = abs(_r36_signed_num(str(raw)))

    def _row(label: str, math_txt: str) -> tuple[str, str]:
        return (label, _html_m(math_txt))

    if key == "square":
        a = p["a"]
        return _solver_rows(
            _row("شکل", f"مربع با ضلع a = {a}"),
            _row("محیط", f"P = 4a = 4 × {a} = {4 * a}"),
            _row("مساحت", f"S = a² = {a}² = {a * a}"),
        )
    if key == "rectangle":
        a, b = p["a"], p["b"]
        return _solver_rows(
            _row("شکل", f"مستطیل با اضلاع a = {a} و b = {b}"),
            _row("محیط", f"P = 2(a + b) = 2 × ({a} + {b}) = {2 * (a + b)}"),
            _row("مساحت", f"S = a × b = {a} × {b} = {a * b}"),
        )
    if key == "triangle":
        a, h, b, c = p["a"], p["h"], p["b"], p["c"]
        if a + b <= c or a + c <= b or b + c <= a:
            raise ValueError("با این سه ضلع، مثلث تشکیل نمی‌شود (نابرابری مثلث).")
        return _solver_rows(
            _row("شکل", f"مثلث با قاعده a = {a}، ارتفاع h = {h}، اضلاع b = {b} و c = {c}"),
            _row("محیط", f"P = a + b + c = {a} + {b} + {c} = {a + b + c}"),
            _row("مساحت", f"S = (a × h) ÷ 2 = ({a} × {h}) ÷ 2 = {(a * h) / 2}"),
        )
    if key == "parallelogram":
        a, h = p["a"], p["h"]
        return _solver_rows(
            _row("شکل", f"متوازی‌الاضلاع با قاعده a = {a} و ارتفاع h = {h}"),
            _row("مساحت", f"S = a × h = {a} × {h} = {a * h}"),
            ("نکته", "محیط متوازی‌الاضلاع به دو ضلع مجاور وابسته است: P = 2(a + b) — در این ابزار مساحت محاسبه می‌شود"),
        )
    if key == "trapezoid":
        a, b, h = p["a"], p["b"], p["h"]
        return _solver_rows(
            _row("شکل", f"ذوزنقه با قاعده‌های a = {a} و b = {b} و ارتفاع h = {h}"),
            _row("مساحت", f"S = ((a + b) × h) ÷ 2 = (({a} + {b}) × {h}) ÷ 2 = {((a + b) * h) / 2}"),
        )
    if key == "circle":
        r = p["r"]
        circ = 2 * math.pi * r
        area = math.pi * r * r
        return _solver_rows(
            _row("شکل", f"دایره با شعاع r = {r}"),
            _row("محیط (محیط دایره)", f"C = 2πr = 2 × π × {r} ≈ {circ:.4g}"),
            _row("مساحت", f"S = πr² = π × {r}² ≈ {area:.4g}"),
            ("تقریب", "π ≈ ۳٫۱۴ — در محاسبات مدرسه‌ای معمولاً π ≈ ۳٫۱۴ به‌کار می‌رود"),
        )
    # لوزی
    a, h = p["a"], p["h"]
    return _solver_rows(
        _row("شکل", f"لوزی با قطرهای… یا قاعدهٔ مجازی a = {a} و ارتفاع h = {h}"),
        _row("مساحت", f"S = a × h = {a} × {h} = {a * h}"),
        ("فرمول دیگر", "S = (قطر بزرگ × قطر کوچک) ÷ 2"),
    )


def similarity_html(mode: str, params: dict) -> str:
    """تشابه مثلث‌ها (پایهٔ ۹): ضلع مجهول با نسبت تشابه."""
    if mode == "ratio":
        # نسبت تشابه k و یک ضلع → ضلع متناظر
        k = _r36_signed_num(str(params.get("k") or ""))
        side = _r36_signed_num(str(params.get("side") or ""))
        if abs(k) < 1e-12:
            raise ValueError("نسبت تشابه نمی‌تواند صفر باشد.")
        other = side * k
        return _solver_rows(
            ("رابطهٔ تشابه", _html_m(f"شکل دوم ÷ شکل اول = k = {k}")),
            ("ضلع متناظر", _html_m(f"x = {side} × {k} = {_g(other)}")),
            ("معنی", "اضلاع متناظرِ مثلث‌های متشابه نسبتشان همیشه k است؛ زوایا برابرند."),
        )
    # mode == "missing": سه نسبت شناخته + یک مجهول
    a1 = _pf(params.get("a1"))
    a2 = _pf(params.get("a2"))
    b1 = _pf(params.get("b1"))
    b2 = _pf(params.get("b2"))
    vals = [a1, a2, b1, b2]
    unknowns = [i for i, v in enumerate(vals) if v is None]
    if len(unknowns) != 1:
        raise ValueError("دقیقاً یکی از چهار ضلع را مجهول (؟) بگذارید.")
    if a1 is not None and a2 is not None and abs(a1) < 1e-12:
        raise ValueError("ضلع صفر معتبر نیست.")
    idx = unknowns[0]
    if idx == 0:
        k = b2 / b1
        x = a2 / k
        eq = f"? / {a2} = {b1} / {b2}"
    elif idx == 1:
        k = b2 / b1
        x = a1 * k
        eq = f"{a1} / ? = {b1} / {b2}"
    elif idx == 2:
        k = a2 / a1
        x = b2 / k
        eq = f"{a1} / {a2} = ? / {b2}"
    else:
        k = a2 / a1
        x = b1 * k
        eq = f"{a1} / {a2} = {b1} / ?"
    return _solver_rows(
        ("تناسب اضلاع متناظر", _html_m(eq)),
        ("نسبت تشابه", _html_m(f"k = {_g(k)}")),
        ("ضلع مجهول", _html_m(f"x = {_g(x)}")),
        ("نکته", "در مثلث‌های متشابه، نسبت هر جفت ضلع متناظر برابر با نسبت تشابه است."),
    )


def linear_function_html(x1, y1, x2, y2) -> str:
    """تابع خطی از دو نقطه (پایهٔ ۹): شیب، عرض مبدأ، معادله، ارزیابی."""
    x1v, y1v = _r36_signed_num(str(x1)), _r36_signed_num(str(y1))
    x2v, y2v = _r36_signed_num(str(x2)), _r36_signed_num(str(y2))
    if abs(x2v - x1v) < 1e-12:
        raise ValueError("خط عمودی تابع نیست (x۱ = x۲).")
    m = (y2v - y1v) / (x2v - x1v)
    b = y1v - m * x1v
    b_txt = f"y = {_g(m)}x + {_g(b)}" if b >= 0 else f"y = {_g(m)}x − {_g(abs(b))}"
    rows = [
        ("دو نقطه", _html_m(f"A({_g(x1v)}, {_g(y1v)}) و B({_g(x2v)}, {_g(y2v)})")),
        ("شیب (زاویهٔ تغییر)", _html_m(f"m = (y₂ − y₁) ÷ (x₂ − x₁) = ({_g(y2v)} − {_g(y1v)}) ÷ ({_g(x2v)} − {_g(x1v)}) = {_g(m)}")),
        ("عرض مبدأ", _html_m(f"b = y₁ − m·x₁ = {_g(y1v)} − ({_g(m)} × {_g(x1v)}) = {_g(b)}")),
        ("معادلهٔ تابع خطی", _html_m(b_txt)),
        ("نکته", "اگر x دو برابر شود، تغییر y برابر m × تغییر x است — همین رابطهٔ علت و معلول خط را می‌سازد."),
    ]
    return _solver_rows(*rows)


def system_linear_html(a1, b1, c1, a2, b2, c2) -> str:
    """سیستم دو معادلهٔ خطی با روش حذف (پایهٔ ۹)."""
    a1v, b1v, c1v = _r36_signed_num(str(a1)), _r36_signed_num(str(b1)), _r36_signed_num(str(c1))
    a2v, b2v, c2v = _r36_signed_num(str(a2)), _r36_signed_num(str(b2)), _r36_signed_num(str(c2))
    det = a1v * b2v - a2v * b1v
    rows = [
        ("سیستم", _html_m(f"{_g(a1v)}x + {_g(b1v)}y = {_g(c1v)}  ،  {_g(a2v)}x + {_g(b2v)}y = {_g(c2v)}")),
    ]
    if abs(det) < 1e-12:
        rows.append(("وضعیت", "دو معادله مستقل نیستند (بی‌شمار جواب یا بدون جواب)"))
        return _solver_rows(*rows)
    x = (c1v * b2v - c2v * b1v) / det
    y = (a1v * c2v - a2v * c1v) / det
    # روش حذف: ضرب معادلهٔ اول در b2 و دوم در b1
    rows.append(
        ("گام ۱ — حذف x", _html_m(f"معادلهٔ ۱ × {_g(b2v)} و معادلهٔ ۲ × {_g(b1v)} سپس تفاضل"))
    )
    rows.append(("گام ۲ — حل y", _html_m(f"y = {_g(y)}")))
    rows.append(("گام ۳ — جای‌گذاری", _html_m(f"x = ({_g(c1v)} − {_g(b1v)} × {_g(y)}) ÷ {_g(a1v)} = {_g(x)}")))
    rows.append(("جواب", _html_m(f"x = {_g(x)}  ،  y = {_g(y)}")))
    return _solver_rows(*rows)


def triangle_angles_html(a, b, c) -> str:
    """زوایای مثلث (پایهٔ ۸/۹): مجموع زوایا، زاویهٔ خارجی، نوع زاویه."""
    vals = [_pf(a), _pf(b), _pf(c)]
    unknowns = [i for i, v in enumerate(vals) if v is None]
    if len(unknowns) != 1:
        raise ValueError("دقیقاً یکی از سه زاویه را مجهول (؟) بگذارید.")
    idx = unknowns[0]
    known = [v for v in vals if v is not None]
    if any(v <= 0 for v in known):
        raise ValueError("زاویه باید مثبت باشد.")
    x = 180 - known[0] - known[1]
    if x <= 0:
        raise ValueError("مجموع دو زاویه باید کمتر از ۱۸۰ درجه باشد.")
    names = ["A", "B", "C"]
    kind = "قائمه" if abs(x - 90) < 1e-9 or any(abs(v - 90) < 1e-9 for v in known) else ("تند" if x < 90 and all(v < 90 for v in known) else "بازه")
    ext = 180 - x
    rows = [
        ("داده", _html_m(f"∠A = {_g(known[0] if idx != 0 else x)}° ، ∠B = {_g(known[1] if idx != 1 else x)}°")),
        ("قضیهٔ مجموع زوایا", _html_m("∠A + ∠B + ∠C = 180°")),
        ("زاویهٔ مجهول", _html_m(f"∠{names[idx]} = 180° − ({_g(known[0])}° + {_g(known[1])}°) = {_g(x)}°")),
        ("زاویهٔ خارجی رأس مجهول", _html_m(f"180° − {_g(x)}° = {_g(ext)}°")),
        ("نوع مثلث از نظر زاویه", kind),
    ]
    return _solver_rows(*rows)


# ═════════════════════════════════════════════════════════════════════════
# راند ۳۷ — ابزارهای نو پایهٔ ۷ و پایهٔ ۹ (تفکیک عمیق‌تر پایه‌ها)
# پایهٔ ۷: ترتیب عملیات / تحلیل عدد صحیح / تقارن و مختصات
# پایهٔ ۹: همنهشتی و استدلال / اتحادها / عبارت گویا / شیب و معادلهٔ خط
# ═════════════════════════════════════════════════════════════════════════

def _fr_tokens(expr: str) -> List[str]:
    """توکن‌سازی عمومی + - * / با پشتیبانی علامت یکانی (مشترک ابزارهای روند)."""
    s = normalize_digits(expr or "").replace("−", "-").replace("×", "*").replace("÷", "/").replace("،", ",").replace(" ", "")
    if not s:
        raise ValueError("عبارت را وارد کنید.")
    tokens: List[str] = []
    i = 0
    while i < len(s):
        ch = s[i]
        if ch in "+-*/":
            tokens.append(ch)
            i += 1
        elif ch.isdigit() or ch == ".":
            j = i
            while j < len(s) and (s[j].isdigit() or s[j] == "."):
                j += 1
            tokens.append(s[i:j])
            i = j
        else:
            raise ValueError(f"نویسهٔ ناشناخته در عبارت: «{ch}»")
    merged: List[str] = []
    k = 0
    while k < len(tokens):
        t = tokens[k]
        if t == "-" and (not merged or merged[-1] in "+-*/"):
            if k + 1 < len(tokens) and tokens[k + 1] not in "+-*/":
                merged.append("-" + tokens[k + 1])
                k += 2
                continue
        merged.append(t)
        k += 1
    if not merged or merged[0] in "+-*/":
        raise ValueError("عبارت باید با یک عدد شروع شود.")
    for idx, t in enumerate(merged):
        if (t in "+-*/") != (idx % 2 == 1):
            raise ValueError("توالی عدد و عملگر معتبر نیست.")
    return merged, merged


def order_of_ops_html(expr: str) -> str:
    """ترتیب عملیات (پایهٔ ۷): پرانتز حذف‌شده، ضرب‌وتقسیم قبل از جمع‌وتفریق — گام‌به‌گام."""
    merged, _ = _fr_tokens(expr)

    # گام ۱: ضرب و تقسیم، چپ به راست — با نمایش قدم‌ها
    md_steps: List[str] = []
    sub_values: List[float] = []   # مقدارهای ثابت‌شده
    sub_signs: List[str] = []      # علامت جمع/تفریق بین آن‌ها
    pending = None
    cur = _r36_signed_num(merged[0])
    for t in merged[1:]:
        if t in "+-*/":
            pending = t
            continue
        v = _r36_signed_num(t)
        if pending == "*":
            md_steps.append(f"{_g(cur)} × {_g(v)} = {_g(cur * v)}")
            cur = cur * v
        elif pending == "/":
            if abs(v) < 1e-12:
                raise ValueError("تقسیم بر صفر تعریف نشده است.")
            md_steps.append(f"{_g(cur)} ÷ {_g(v)} = {_g(cur / v)}")
            cur = cur / v
        elif pending == "+":
            sub_values.append(cur)
            sub_signs.append("+")
            cur = v
        elif pending == "-":
            sub_values.append(cur)
            sub_signs.append("-")
            cur = v
    sub_values.append(cur)

    # گام ۲: جمع/تفریق روی مقدارهای ثابت‌شده
    add_steps: List[str] = []
    acc = sub_values[0]
    for sign, v in zip(sub_signs, sub_values[1:]):
        lhs = acc
        acc = acc + v if sign == "+" else acc - v
        add_steps.append(f"{_g(lhs)} {sign} {_g(v)} = {_g(acc)}")

    rows: List[tuple[str, str]] = [
        ("عبارت", _html_m(expr.strip())),
        ("قاعدهٔ طلایی ترتیب عملیات", "پرانتز ← توان ← ضرب و تقسیم ← جمع و تفریق (در هر سطح از چپ به راست)"),
    ]
    if md_steps:
        rows.append(("گام ۱ — ضرب و تقسیم", _html_m("  ،  ".join(md_steps))))
    else:
        rows.append(("گام ۱ — ضرب و تقسیم", "در این عبارت ضرب/تقسیمی نیست؛ سراغ جمع و تفریق می‌رویم."))
    if add_steps:
        rows.append(("گام ۲ — جمع و تفریق", _html_m("  ،  ".join(add_steps))))
    else:
        rows.append(("گام ۲ — جمع و تفریق", "همهٔ عمل‌ها در گام ۱ انجام شد."))
    rows.append(("نتیجهٔ نهایی", _html_m(_g(acc))))
    return _solver_rows(*rows)


def _eval_fr_expr(merged: List[str]) -> float:
    """ارزیابی دقیق عبارت با اولویت ضرب/تقسیم (بدون eval)."""
    vals: List[float] = []
    ops: List[str] = []
    cur = _r36_signed_num(merged[0])
    pend = None
    for t in merged[1:]:
        if t in "+-*/":
            pend = t
            continue
        v = _r36_signed_num(t)
        if pend == "*":
            cur *= v
        elif pend == "/":
            if abs(v) < 1e-12:
                raise ValueError("تقسیم بر صفر تعریف نشده است.")
            cur /= v
        elif pend == "+":
            vals.append(cur)
            ops.append("+")
            cur = v
        elif pend == "-":
            vals.append(cur)
            ops.append("-")
            cur = v
    vals.append(cur)
    acc = vals[0]
    for op, v in zip(ops, vals[1:]):
        acc = acc + v if op == "+" else acc - v
    return acc


def integer_analysis_html(n) -> str:
    """تحلیل عدد صحیح (پایهٔ ۷): علامت، قرینه، قدر مطلق، مقایسه، مقسوم‌علیه، زوج/فرد."""
    v = _r36_signed_num(str(n))
    if v != int(v):
        raise ValueError("این ابزار برای عددهای صحیح است (بدون اعشار).")
    iv = int(v)
    sign = "مثبت" if iv > 0 else ("منفی" if iv < 0 else "صفر (نه مثبت نه منفی)")
    opp = -iv
    orig = str(iv)
    divisors = [d for d in range(1, abs(iv) + 1) if iv % d == 0] if iv != 0 else []
    div_txt = " ، ".join(str(d) for d in divisors[:12]) + (" ، …" if len(divisors) > 12 else "")
    rows = [
        ("عدد", _html_m(orig)),
        ("علامت", sign),
        ("قرینه (عدد مقابل)", _html_m(f"−({orig}) = {_g(opp)}") + (" — جمع عدد و قرینه‌اش همیشه صفر است." if True else "")),
        ("قدر مطلق", _html_m(f"|{orig}| = {abs(iv)}") + " — فاصلهٔ عدد تا صفر روی محور؛ همیشه نامنفی."),
        ("زوج یا فرد", "زوج" if iv % 2 == 0 else "فرد"),
        ("صفر یا نامنفی؟", "منفی است" if iv < 0 else ("صفر است" if iv == 0 else "مثبت است")),
    ]
    if divisors:
        rows.append(("مقسوم‌علیه‌های طبیعی", _html_m(f"{len(divisors)} عدد: {div_txt}")))
        rows.append(("عدد اول؟", "بله" if len(divisors) == 2 else "خیر"))
    return _solver_rows(*rows)


def coordinate_point_html(shape: str, params: dict) -> str:
    """تقارن و مختصات (پایهٔ ۷): قرینهٔ نقطه نسبت به محور/مبدأ/نقطه."""
    def _p(key):
        raw = params.get(key)
        if raw is None or str(raw).strip() in ("", "-", "؟", "?"):
            raise ValueError(f"مقدار «{key}» را وارد کنید.")
        return _r36_signed_num(str(raw))
    x, y = _p("x"), _p("y")
    mode = (shape or "axis-x").strip().lower()
    if mode == "axis-x":
        nx, ny = x, -y
        rule = "قرینه نسبت به محور x: عرض (y) علامتش عوض می‌شود"
    elif mode == "axis-y":
        nx, ny = -x, y
        rule = "قرینه نسبت به محور y: طول (x) علامتش عوض می‌شود"
    elif mode == "origin":
        nx, ny = -x, -y
        rule = "قرینه نسبت به مبدأ: هر دو مختصات علامتشان عوض می‌شود"
    elif mode == "y-equal-x":
        nx, ny = y, x
        rule = "قرینه نسبت به خط y = x: مختصات‌ها جابه‌جا می‌شوند"
    else:
        raise ValueError("نوع تقارن را انتخاب کنید.")
    dist = math.hypot(nx - x, ny - y)
    return _solver_rows(
        ("نقطهٔ اصلی", _html_m(f"A({orig_int(x)}, {orig_int(y)})")),
        ("قاعده", rule),
        ("نقطهٔ قرینه", _html_m(f"A′({orig_int(nx)}, {orig_int(ny)})")),
        ("فاصلهٔ دو نقطه", _html_m(f"AA′ = {_g(dist)}") + " — دو برابر فاصلهٔ نقطه تا خط/محور تقارن."),
        ("نکته", "نقطه و قرینه‌اش همیشه نسبت به خط تقارن، آینهٔ هم هستند."),
        ("نمودار", "محورهای مختصات را بکش و دو نقطه را علامت بزن؛ می‌بینی قرینه دقیقاً مقابل است."),
    )


def orig_int(x: float) -> str:
    return str(int(x)) if x == int(x) else _g(x)


def congruence_triangles_html(shape: str, params: dict) -> str:
    """هم‌نهشتی و استدلال (پایهٔ ۹): تشخیص حالت معتبر از داده‌های دو مثلث."""
    mode = (shape or "").strip().lower()
    allowed = {
        "sss": ("سه ضلع برابر", True, "اگر سه ضلع هر دو مثلث دو به دو برابر باشند، هم‌نهشت‌اند (ض‌ض‌ض)."),
        "sas": ("دو ضلع و زاویهٔ بین", True, "دو ضلع و زاویهٔ بین‌شان (زاویه باید بین همان دو ضلع باشد) ⇒ هم‌نهشتی (ض‌ز‌ض)."),
        "asa": ("دو زاویه و ضلع متناظر", True, "دو زاویه و ضلعِ بین‌شان ⇒ هم‌نهشتی (ز‌ض‌ز)."),
        "aas": ("دو زاویه و ضلع غیربین", True, "دو زاویه و ضلع مقابل یکی از آن‌ها ⇒ هم‌نهشتی (ز‌ز‌ض)."),
        "aaa": ("سه زاویه برابر", False, "سه زاویه فقط «تشابه» می‌دهد، نه هم‌نهشتی؛ اندازه‌ها می‌توانند متفاوت باشند."),
        "ssa": ("دو ضلع و زاویهٔ غیربین", False, "حالت ض‌ض‌زا (زاویهٔ غیربین) ابهام دارد و هم‌نهشتی ثابت نمی‌شود."),
    }
    if mode not in allowed:
        raise ValueError("حالت را انتخاب کنید (sss/sas/asa/aas/aaa/ssa).")
    label, ok, why = allowed[mode]
    rows = [
        ("داده‌های دو مثلث", label),
        ("حکم", "هم‌نهشت‌اند ✅" if ok else "فقط هم‌نهشتی نیست ❌"),
        ("دلیل", why),
    ]
    if mode == "aaa":
        rows.append(("مثال نقض", "دو مثلث با زوایای ۳۰-۶۰-۹۰ ولی اضلاع ۱ و ۲ برابر — متشابه‌اند اما هم‌نهشت نه."))
    if mode == "ssa":
        rows.append(("مثال نقض", "با دو ضلع و زاویهٔ غیربین می‌توان دو مثلث متفاوت ساخت («حالت مبهم»)."))
    if mode == "sas":
        rows.append(("هشدار مهم", "اگر زاویه بین دو ضلع نباشد (زاویهٔ غیربین)، به حالت مبهم SSA می‌افتیم."))
    return _solver_rows(*rows)


_IDENTITIES = {
    "square": "اتحاد مربع دوجمله‌ای",
    "conjugate": "اتحاد مزدوج",
    "cube": "اتحاد مکعب دوجمله‌ای",
    "diff-squares": "اتحاد تفاضل مربع‌ها",
}


def identities_html(expr: str, shape: str) -> str:
    """اتحادها (پایهٔ ۹): بسط/ساده‌سازی عبارت با اتحاد — گام‌به‌گام."""
    a = _r36_signed_num(str(expr)) if str(expr or "").strip() not in ("",) else None
    if a is None:
        raise ValueError("مقدار a را وارد کنید.")
    kind = (shape or "square").strip().lower()
    if kind not in _IDENTITIES:
        raise ValueError("نوع اتحاد را انتخاب کنید.")
    if kind == "square":
        val = (a + 1) ** 2
        rows = [
            ("اتحاد", _html_m("(x + a)² = x² + 2a·x + a²")),
            ("جای‌گذاری a", _html_m(f"a = {_g(a)}")),
            ("گسترش", _html_m(f"x² + {_g(2 * a)}x + {_g(a * a)}")),
            ("آزمون با عدد", _html_m(f"اگر x = ۱ باشد: ({_g(a)} + ۱)² = {_g((a + 1) ** 2)} و از فرمول هم {_g(val)}")),
        ]
    elif kind == "conjugate":
        val = (a + 1) * (a - 1)
        rows = [
            ("اتحاد", _html_m("(x + a)(x − a) = x² − a²")),
            ("جای‌گذاری a", _html_m(f"a = {_g(a)}")),
            ("نتیجه", _html_m(f"x² − {_g(a * a)}")),
            ("آزمون با عدد", _html_m(f"اگر x = ۱: ({_g(a + 1)})({_g(a - 1)}) = {_g(val)}")),
        ]
    elif kind == "diff-squares":
        rows = [
            ("اتحاد", _html_m("A² − B² = (A − B)(A + B)")),
            ("مثال با a", _html_m(f"{_g(a * a)} − x² = ({_g(a)} − x)({_g(a)} + x)")),
            ("کاربرد", "ساده‌سازی کسرها و حل معادلات درجه دوم."),
        ]
    else:  # cube
        val = (a + 1) ** 3
        rows = [
            ("اتحاد", _html_m("(x + a)³ = x³ + 3a·x² + 3a²·x + a³")),
            ("جای‌گذاری a", _html_m(f"a = {_g(a)}")),
            ("گسترش", _html_m(f"x³ + {_g(3 * a)}x² + {_g(3 * a * a)}x + {_g(a ** 3)}")),
            ("آزمون با عدد", _html_m(f"x = ۱ ⇒ ({_g(a + 1)})³ = {_g(val)}")),
        ]
    return _solver_rows(*rows)


def rational_simplify_html(p_num, p_den, q_num, q_den, op) -> str:
    """عبارت‌های گویا (پایهٔ ۹): جمع/تفریق/ضرب/تقسیم دو کسر جبری با گام."""
    op = (op or "+").strip()
    if op not in ("+", "-", "*", "/"):
        raise ValueError("عملگر را انتخاب کنید (جمع/تفریق/ضرب/تقسیم).")
    a_num = _r36_signed_num(str(p_num))
    a_den = _r36_signed_num(str(p_den))
    b_num = _r36_signed_num(str(q_num))
    b_den = _r36_signed_num(str(q_den))
    if abs(a_den) < 1e-12 or abs(b_den) < 1e-12:
        raise ValueError("مخرج نمی‌تواند صفر باشد.")
    fa = {
        "+": "جمع", "-": "تفریق", "*": "ضرب (صورت‌در‌صورت، مخرج‌در‌مخرج)", "/": "تقسیم (ضرب در وارون)",
    }[op]
    rows: List[tuple[str, str]] = [
        ("عبارت", _html_m(f"({_g(a_num)}/{_g(a_den)}) {op} ({_g(b_num)}/{_g(b_den)})")),
    ]
    common = None
    if op in ("+", "-"):
        common = a_den * b_den
        n1 = a_num * b_den
        n2 = b_num * a_den
        res_num = n1 + n2 if op == "+" else n1 - n2
        rows.append(("گام ۱ — مخرج مشترک", _html_m(f"{_g(a_den)} × {_g(b_den)} = {_g(common)}")))
        rows.append(("گام ۲ — صورت‌ها", _html_m(f"{_g(n1)} {'+' if op == '+' else '−'} {_g(n2)} = {_g(res_num)}")))
        rows.append(("نتیجهٔ خام", _html_m(f"{_g(res_num)} / {_g(common)}")))
    elif op == "*":
        res_num = a_num * b_num
        common = a_den * b_den
        rows.append(("گام ۱ — صورت‌ها در هم", _html_m(f"{_g(a_num)} × {_g(b_num)} = {_g(res_num)}")))
        rows.append(("گام ۲ — مخرج‌ها در هم", _html_m(f"{_g(a_den)} × {_g(b_den)} = {_g(common)}")))
    else:
        if abs(b_num) < 1e-12:
            raise ValueError("تقسیم بر کسر با صورت صفر مجاز نیست.")
        res_num = a_num * b_den
        common = a_den * b_num
        rows.append(("گام ۱ — ضرب در وارون", _html_m(f"({_g(a_num)}/{_g(a_den)}) × ({_g(b_den)}/{_g(b_num)})")))
        rows.append(("گام ۲", _html_m(f"صورت: {_g(res_num)} ، مخرج: {_g(common)}")))
    # ساده‌سازی با بزرگ‌ترین مقسوم‌علیه مشترک روی بخش صحیح‌نمای تقریبی
    import math as _m
    g = _m.gcd(abs(int(round(res_num))), abs(int(round(common)))) if common != 0 else 1
    if g > 1 and abs(res_num - round(res_num)) < 1e-9 and abs(common - round(common)) < 1e-9:
        rows.append(("ساده‌سازی", _html_m(f"تقسیم صورت و مخرج بر {g}: {_g(res_num / g)} / {_g(common / g)}")))
    rows.append(("نتیجهٔ نهایی", _html_m(f"{_g(res_num)} / {_g(common)}") + f"  ({_g(res_num / common) if common else '—'})"))
    rows.append(("هشدار", "همیشه مقادیری که مخرج را صفر می‌کنند از دامنه حذف کن (x ≠ ...)."))
    return _solver_rows(*rows)


def line_slope_equation_html(shape: str, params: dict) -> str:
    """شیب و معادلهٔ خط (پایهٔ ۹): موازی/عمود/معادله از نقطه."""
    def _p(k):
        raw = params.get(k)
        if raw is None or str(raw).strip() in ("", "-", "؟", "?"):
            raise ValueError(f"مقدار «{k}» را وارد کنید.")
        return _r36_signed_num(str(raw))
    mode = (shape or "slope").strip().lower()
    m = None
    if mode == "slope":
        x1, y1, x2, y2 = _p("x1"), _p("y1"), _p("x2"), _p("y2")
        if abs(x2 - x1) < 1e-12:
            raise ValueError("خط عمودی شیب تعریف‌شده ندارد (x₁ = x₂).")
        m = (y2 - y1) / (x2 - x1)
        b = y1 - m * x1
        return _solver_rows(
            ("شیب", _html_m(f"m = (y₂ − y₁)/(x₂ − x₁) = ({_g(y2)} − {_g(y1)})/({_g(x2)} − {_g(x1)}) = {_g(m)}")),
            ("معادلهٔ خط", _html_m(f"y = {_g(m)}x {'+ ' + _g(b) if b >= 0 else '− ' + _g(abs(b))}")),
            ("تفسیر شیب", "به‌ازای هر ۱ واحد حرکت افقی، ارتفاع " + _g(m) + " واحد تغییر می‌کند."),
        )
    if mode == "parallel":
        x1, y1 = _p("x1"), _p("y1")
        m = _p("m")
        b = y1 - m * x1
        return _solver_rows(
            ("خط موازی", "خطوط موازی شیب برابر دارند."),
            ("شیب خواسته‌شده", _html_m(f"m = {_g(m)}")),
            ("معادله از نقطه", _html_m(f"y − {_g(y1)} = {_g(m)}(x − {_g(x1)}) ⇒ y = {_g(m)}x {'+ ' + _g(b) if b >= 0 else '− ' + _g(abs(b))}")),
        )
    if mode == "perpendicular":
        x1, y1 = _p("x1"), _p("y1")
        m0 = _p("m")
        if abs(m0) < 1e-12:
            return _solver_rows(("خط عمود", "شیب خط عمود بر خط افقی، تعریف‌نشده (خط قائم x = عدد)."),
                                ("معادله", _html_m(f"x = {_g(x1)}")))
        m = -1.0 / m0
        b = y1 - m * x1
        return _solver_rows(
            ("رابطهٔ عمود بودن", "حاصل‌ضرب شیب دو خط عمود −۱ است: m₁ × m₂ = −۱"),
            ("شیب عمود", _html_m(f"m₂ = −۱ ÷ {_g(m0)} = {_g(m)}")),
            ("معادله", _html_m(f"y = {_g(m)}x {'+ ' + _g(b) if b >= 0 else '− ' + _g(abs(b))}")),
        )
    raise ValueError("نوع را انتخاب کنید (slope/parallel/perpendicular).")
