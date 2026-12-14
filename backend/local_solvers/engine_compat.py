"""engine_compat — موتور ریاضی حل‌گر (لایهٔ سازگار، بدون بستهٔ smart_math_dashboard)
===========================================================================
بستهٔ ``smart_math_dashboard.math_engine`` در این نسخه از پروژه وجود ندارد. این
ماژول ابتدا واردکردن واقعی را امتحان می‌کند؛ اگر در دسترس نبود، هر نامی که
``engines.py`` و ``math_api.py`` از آن استفاده می‌کنند با پیاده‌سازی خالص
Python (کسرهای دقیق با ``Fraction`` — بدون sympy، بدون eval) فراهم می‌شود.

قراردادها
  • ورودی کاربر فقط از پارسرهای سخت‌گیر (``parse_float`` / ``parse_int`` /
    ``parse_number_list`` / ارزیاب عبارت) می‌گذرد؛ هیچ رشتهٔ خام کاربر به HTML
    یا TeX نمی‌رسد (KaTeX با ``trust: true`` رندر می‌شود، پس داخل ``<span class="m">``
    فقط عدد/عملگرِ تأییدشده می‌نشیند).
  • متن فارسی همیشه با ``html.escape`` نوشته می‌شود.
  • شکل HTML همان چیزی است که ``smart_solver.js`` (تابع ``setResult``) انتظار دارد:
    ``format: "html"`` ← ``<div class="solver-answer solver-answer--block">`` شامل
    ``.solver-answer-fa`` (متن فارسی) و ``.solver-answer-math`` با ``<span class="m">``
    که ``renderMathInContainer`` آن را با KaTeX رندر می‌کند.
  • کسرها دقیق می‌مانند و به شکل ``3/4`` (متن) یا ``\\frac{3}{4}`` (TeX) نمایش
    داده می‌شوند.
"""
from __future__ import annotations

import html
import math
import re
from fractions import Fraction

try:  # بستهٔ اصلی اگر موجود بود، همان مبنای کار است
    from smart_math_dashboard import math_engine as _REAL  # type: ignore
except Exception:  # pragma: no cover — در این نسخه بسته موجود نیست
    _REAL = None

__all__ = [
    # پارسرها
    "normalize_digits", "parse_float", "parse_int", "parse_number_list", "_parse_seq",
    # سازنده‌های HTML
    "_html_m", "_solver_math", "_solver_answer", "_solver_block",
    # اعداد اول / ب.م.م
    "gcd_list", "lcm_list", "prime_factors", "nearest_prime", "nearest_semiprime",
    "divisors_full_html", "primes_between_html", "is_prime",
    # جبر
    "evaluate_fraction_expression", "solve_linear_html", "solve_quadratic_html",
    "factor_polynomial_html",
    # فیثاغورس / احتمال
    "pythagorean_c", "pythagorean_b", "simple_probability", "combination",
    "permutation", "union_probability",
    # بردارها
    "vector_add", "vector_sub", "vector_mag", "dot_product", "angle_degrees",
    "scale_vector", "unit_vector", "project_v1_on_v2", "parallelogram_area",
    "are_perpendicular", "are_parallel",
    # مثلث و دایره
    "can_form_triangle", "triangle_type", "triangle_angles_html",
    "central_to_inscribed", "inscribed_to_central", "arc_length",
    "tangent_chord_angle", "interior_chord_angle", "exterior_chord_angle",
    # توان و ریشه
    "power_html", "evaluate_power_expression", "sqrt_html", "nth_root_html",
    # دنباله
    "sequence_analyze", "sequence_formula", "sequence_nth_term",
    # مختصات و آمار
    "distance_points", "midpoint_points", "stats_summary", "frequency_table_html",
    # ابزارهای پایهٔ ۷ و ۹
    "percent_change", "integers_arith_html", "proportion_html", "perimeter_area_html",
    "similarity_html", "linear_function_html", "system_linear_html",
    "order_of_ops_html", "integer_analysis_html", "coordinate_point_html",
    "congruence_triangles_html", "identities_html", "rational_simplify_html",
    "line_slope_equation_html",
]

# ═════════════════════ نرمال‌سازی ورودی ═════════════════════

_DIGIT_MAP = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "0123456789" * 2)
_MAX_ABS = 10 ** 12          # سقف قدر مطلق ورودی (جلوگیری از بار سنگین محاسبه)
_MAX_LIST = 60               # بیشترین تعداد عدد در یک فهرست


def normalize_digits(text) -> str:
    """ارقام فارسی/عربی → لاتین، ممیز «٫» → نقطه، جداکنندهٔ هزارگان «٬» حذف،
    نشان‌های فارسی عملگر → لاتین. فقط نویسه‌ها را عوض می‌کند؛ چیزی محاسبه نمی‌کند."""
    s = str(text if text is not None else "")
    s = s.translate(_DIGIT_MAP)
    s = s.replace("٫", ".").replace("×", "*").replace("÷", "/").replace("\u2212", "-")
    return re.sub(r"(?<=\d)٬(?=\d)", "", s)


def parse_float(raw, name: str = "مقدار") -> float:
    """عدد سخت‌گیرانه: «۳٫۵»، «−2»، «1/2» → float. هر چیز دیگر ValueError (پیام فارسی)."""
    if isinstance(raw, bool) or raw is None:
        raise ValueError(f"{name} را وارد کن.")
    if isinstance(raw, (int, float)):
        value = float(raw)
        if not math.isfinite(value) or abs(value) > _MAX_ABS:
            raise ValueError(f"{name} عدد معتبری نیست.")
        return value
    s = normalize_digits(raw).strip().replace(" ", "")
    if not s:
        raise ValueError(f"{name} را وارد کن.")
    if len(s) > 40:
        raise ValueError(f"{name} خیلی طولانی است.")
    m = re.fullmatch(r"([+-]?(?:\d+(?:\.\d*)?|\.\d+))(?:/([+-]?(?:\d+(?:\.\d*)?|\.\d+)))?", s)
    if not m:
        raise ValueError(f"{name} باید یک عدد باشد (مثل ۳ یا ۲٫۵ یا 1/2).")
    value = float(m.group(1))
    if m.group(2):
        den = float(m.group(2))
        if den == 0:
            raise ZeroDivisionError("مخرج کسر نمی‌تواند صفر باشد.")
        value = value / den
    if not math.isfinite(value) or abs(value) > _MAX_ABS:
        raise ValueError(f"{name} عدد معتبری نیست.")
    return value


def parse_int(raw, name: str = "عدد") -> int:
    """عدد صحیح سخت‌گیرانه (ارقام فارسی هم پذیرفته می‌شود)."""
    if isinstance(raw, bool) or raw is None:
        raise ValueError(f"{name} را وارد کن.")
    if isinstance(raw, float) and raw.is_integer():
        raw = int(raw)
    if isinstance(raw, int):
        value = raw
    else:
        s = normalize_digits(raw).strip().replace(" ", "")
        if not re.fullmatch(r"[+-]?\d+", s or ""):
            raise ValueError(f"{name} باید یک عدد صحیح باشد.")
        value = int(s)
    if abs(value) > _MAX_ABS:
        raise ValueError(f"{name} خیلی بزرگ است؛ عددی کوچک‌تر وارد کن.")
    return value


def parse_number_list(raw) -> list[int]:
    """فهرست اعداد صحیح جدا شده با ویرگول/فاصله → [int, …]. خالی یا نامعتبر → ValueError."""
    if isinstance(raw, (list, tuple)):
        items: list = list(raw)
    else:
        text = normalize_digits(raw).strip()
        if not text:
            raise ValueError("دست‌کم یک عدد وارد کن.")
        items = [p for p in re.split(r"[,،;؛\s]+", text) if p]
    if not items:
        raise ValueError("دست‌کم یک عدد وارد کن.")
    if len(items) > _MAX_LIST:
        raise ValueError("تعداد اعداد خیلی زیاد است.")
    out: list[int] = []
    for i, item in enumerate(items, 1):
        if isinstance(item, float) and not item.is_integer():
            raise ValueError(f"عدد {i} صحیح نیست؛ فقط عدد صحیح وارد کن.")
        out.append(parse_int(item, f"عدد {i}"))
    return out


def _frac(x) -> Fraction:
    """float/int/Fraction → کسر دقیق (از روی نمایش دهدهی، نه باینری)."""
    if isinstance(x, Fraction):
        return x
    if isinstance(x, int):
        return Fraction(x)
    return Fraction(str(float(x)))


def _coef(x, name: str) -> Fraction:
    return _frac(parse_float(x, name))


# ═════════════════════ نمایش عدد و TeX ═════════════════════

def _esc(text) -> str:
    return html.escape(str(text if text is not None else ""), quote=True)


def _ft(x) -> str:
    """کسر/عدد → TeX؛ کسرها به شکل \\frac{3}{4}."""
    f = _frac(x)
    if f.denominator == 1:
        return str(f.numerator)
    if f.numerator < 0:
        return "-\\frac{%d}{%d}" % (-f.numerator, f.denominator)
    return "\\frac{%d}{%d}" % (f.numerator, f.denominator)


def _num(x) -> str:
    """عدد → متن ساده («3/4»، «12») — برای جواب‌های متنی."""
    f = _frac(x)
    if f.denominator == 1:
        return str(f.numerator)
    return f"{f.numerator}/{f.denominator}"


def _approx(x, digits: int = 4) -> str:
    s = f"{float(x):.{digits}f}".rstrip("0").rstrip(".")
    return s if s not in ("", "-") else "0"


def _html_m(math_text) -> str:
    """TeX → <span class="m">؛ رندر KaTeX در مرورگر (renderMathInContainer)."""
    return '<span class="m">%s</span>' % html.escape(str(math_text if math_text is not None else ""), quote=True)


def _solver_math(html_text) -> str:
    return '<div class="solver-answer-math">%s</div>' % (html_text or "")


def _solver_answer(fa=None, math=None) -> str:
    """یک «جواب» استاندارد: برچسب/متن فارسی + ریاضی (HTML از پیش ساخته‌شده با _html_m)."""
    parts = ['<div class="solver-answer solver-answer--block">']
    if fa:
        parts.append('<div class="solver-answer-fa">%s</div>' % _esc(fa))
    if math:
        parts.append(_solver_math(math))
    parts.append("</div>")
    return "".join(parts)


def _solver_block(title, body_html) -> str:
    """بلوک متن آزاد (پاسخ هوش مصنوعی): عنوان فارسی + بدنهٔ HTML از پیش امن‌شده."""
    return ('<div class="solver-answer solver-answer--block">'
            '<div class="solver-answer-fa">%s</div>'
            '<div class="solver-ai-body">%s</div>'
            '</div>') % (_esc(title), body_html or "")


def _block(fa, *tex_lines) -> str:
    """بلوک گام: یک متن فارسی + یک یا چند خط TeX."""
    lines = [_html_m(t) for t in tex_lines if t not in (None, "")]
    return _solver_answer(fa, "<br>".join(lines) if lines else None)


def _term_tex(coef, var: str = "") -> str:
    """|coef|·var با حذف ضریب ۱: 3x، x، \\frac{1}{2}x."""
    mag = abs(_frac(coef))
    if var and mag == 1:
        return var
    return _ft(mag) + var


def _polytex(terms) -> str:
    """جمع جبری مرتب: [(a, "x^2"), (b, "x"), (c, "")] → "x^2 - 3x + 2"."""
    out, first = "", True
    for coef, var in terms:
        c = _frac(coef)
        if c == 0:
            continue
        if first:
            out += ("-" if c < 0 else "") + _term_tex(c, var)
            first = False
        else:
            out += (" - " if c < 0 else " + ") + _term_tex(c, var)
    return out if out else "0"


def _par(tex: str) -> str:
    return "\\left(" + tex + "\\right)"


def _sqrt_parts(value) -> tuple[Fraction, int]:
    """√value = coef × √inside؛ inside عدد صحیح بدون عامل مربع (√12 → 2√3)."""
    value = _frac(value)
    if value < 0:
        raise ValueError("جذر عدد منفی در اعداد حقیقی وجود ندارد.")
    if value.denominator == 1:
        n, den = value.numerator, 1
    else:  # √(p/q) = √(p·q) / q
        n, den = value.numerator * value.denominator, value.denominator
    if n == 0:
        return Fraction(0), 1
    if n > 10 ** 12:  # ساده‌سازی پرهزینه است
        return Fraction(1, den), n
    coef, inside, d = 1, 1, 2
    while d * d <= n:
        if n % d == 0:
            power = 0
            while n % d == 0:
                n //= d
                power += 1
            coef *= d ** (power // 2)
            if power % 2:
                inside *= d
        d += 1 if d == 2 else 2
    return Fraction(coef, den), inside * n


def _sqrt_tex(value) -> str:
    """√value به TeX ساده‌شده: 2√3 → "2\\sqrt{3}"، مربع کامل → "6"."""
    coef, inside = _sqrt_parts(value)
    if inside == 1:
        return _ft(coef)
    return ("" if coef == 1 else _ft(coef)) + "\\sqrt{%d}" % inside


# ═════════════════════ ارزیاب عبارت (بدون eval) ═════════════════════

_NUM_TOKEN = re.compile(r"\d+(?:\.\d*)?|\.\d+")


def _tokenize(expr: str):
    """رشته → توکن‌های [Fraction | "+" | "-" | "*" | "/" | "^" | "(" | ")"].
    فقط عدد و عملگر؛ هر نویسهٔ دیگر (حرف، _، نام تابع، backslash) رد می‌شود.
    علامت یگانی (−۳ یا 2×−۳) در خود عدد می‌نشیند."""
    s = re.sub(r"\s+", "", normalize_digits(expr))
    if not s:
        raise ValueError("عبارت را وارد کن.")
    if len(s) > 200:
        raise ValueError("عبارت خیلی طولانی است.")
    if not re.fullmatch(r"[0-9+\-*/^().]+", s):
        raise ValueError("عبارت نامعتبر است؛ فقط عدد، پرانتز و عملگرهای + − × ÷ ^ مجاز است.")
    if s.count("(") > 40 or s.count("(") != s.count(")"):
        raise ValueError("پرانتزها باز یا بسته نشده‌اند.")
    tokens: list = []
    pos, prev = 0, None
    while pos < len(s):
        ch = s[pos]
        if ch.isdigit() or (ch == "." and pos + 1 < len(s) and s[pos + 1].isdigit()):
            m = _NUM_TOKEN.match(s, pos)
            tokens.append(Fraction(m.group(0)))
            pos = m.end()
            prev = "num"
            continue
        if ch == ".":
            raise ValueError("عبارت نامعتبر است.")
        if ch in "+-":
            if prev == "num" or prev == ")":
                tokens.append(ch)
                prev = "op"
                pos += 1
                continue
            sign = -1                      # علامت یگانی؛ چند علامت پشت‌سرهم
            while pos < len(s) and s[pos] in "+-":
                if s[pos] == "-":
                    sign = -sign
                pos += 1
            m = _NUM_TOKEN.match(s, pos)
            if not m:
                raise ValueError("علامت منفی فقط قبل از یک عدد می‌نشیند؛ عبارت داخل پرانتز را اول حساب کن.")
            tokens.append(Fraction(m.group(0)) * sign)
            pos = m.end()
            prev = "num"
            continue
        tokens.append(ch)                  # * / ^ ( )
        prev = ch
        pos += 1
    if not tokens:
        raise ValueError("عبارت را وارد کن.")
    return tokens


def _eval_tokens(tokens, allow_pow: bool = True) -> Fraction:
    """پارسر بازگشتی نزولی روی توکن‌ها → Fraction دقیق. بدون eval."""
    if not allow_pow and "^" in tokens:
        raise ValueError("عبارت نامعتبر است.")
    pos = 0

    def peek():
        return tokens[pos] if pos < len(tokens) else None

    def atom():
        nonlocal pos
        tok = peek()
        if tok == "(":
            pos += 1
            value = expr()
            if peek() != ")":
                raise ValueError("پرانتز بسته نشده است.")
            pos += 1
            return value
        if isinstance(tok, Fraction):
            pos += 1
            return tok
        raise ValueError("عبارت نامعتبر است.")

    def power():
        nonlocal pos
        base = atom()
        if peek() == "^":
            pos += 1
            exp = unary()
            if exp.denominator != 1 or abs(exp) > 10000:
                raise ValueError("توان باید عدد صحیح کوچک باشد.")
            if base == 0 and exp < 0:
                raise ZeroDivisionError("صفر به توان منفی تعریف نمی‌شود.")
            result = base ** int(exp)
            _check_size(result)
            return result
        return base

    def unary():
        nonlocal pos
        if peek() in ("+", "-"):
            sign = -1 if peek() == "-" else 1
            pos += 1
            return sign * unary()
        return power()

    def term():
        nonlocal pos
        value = unary()
        while peek() in ("*", "/"):
            op = peek()
            pos += 1
            right = unary()
            if op == "/":
                if right == 0:
                    raise ZeroDivisionError("تقسیم بر صفر تعریف نمی‌شود.")
                value = value / right
            else:
                value = value * right
            _check_size(value)
        return value

    def expr():
        nonlocal pos
        value = term()
        while peek() in ("+", "-"):
            op = peek()
            pos += 1
            right = term()
            value = value + right if op == "+" else value - right
        return value

    result = expr()
    if pos != len(tokens):
        raise ValueError("عبارت نامعتبر است.")
    return result


def _check_size(value: Fraction) -> None:
    if abs(value.numerator) >= 10 ** 300 or value.denominator >= 10 ** 300:
        raise ValueError("نتیجه خیلی بزرگ است؛ توان یا عددهای کوچک‌تری انتخاب کن.")


def evaluate_fraction_expression(expr) -> Fraction:
    """«1/2 + 1/3» → Fraction(5, 6) — دقیق، بدون eval. خطا: ValueError / ZeroDivisionError."""
    return _eval_tokens(_tokenize(expr))


def _tokens_tex(tokens, wrap_negative: bool = False) -> str:
    """توکن‌ها → TeX (× و ÷ و پرانتز). عدد منفیِ سمت راستِ عملگر در پرانتز نشان داده می‌شود."""
    out = []
    for i, t in enumerate(tokens):
        if isinstance(t, Fraction):
            if wrap_negative and t < 0 and i > 0 and not isinstance(tokens[i - 1], Fraction) \
                    and tokens[i - 1] not in ("(",):
                out.append(_par(_ft(t)))
            else:
                out.append(_ft(t))
        elif t == "(":
            out.append(r"\left(")
        elif t == ")":
            out.append(r"\right)")
        elif t == "*":
            out.append(r"\times")
        elif t == "/":
            out.append(r"\div")
        else:
            out.append(t)
    return " ".join(out)


# ═════════════════════ اعداد اول / ب.م.م ═════════════════════

def gcd_list(nums) -> int:
    if not isinstance(nums, (list, tuple)) or not nums:
        raise ValueError("دست‌کم یک عدد وارد کن.")
    values = [abs(parse_int(n, "عدد")) for n in nums]
    if all(v == 0 for v in values):
        raise ValueError("ب.م.م فقط برای صفرها تعریف نمی‌شود؛ یک عدد غیرصفر وارد کن.")
    return math.gcd(*values)


def lcm_list(nums) -> int:
    if not isinstance(nums, (list, tuple)) or not nums:
        raise ValueError("دست‌کم یک عدد وارد کن.")
    values = [abs(parse_int(n, "عدد")) for n in nums]
    if any(v == 0 for v in values):
        return 0
    return math.lcm(*values)


def is_prime(n) -> bool:
    """اول بودن قطعی برای n < 3·10^24 (میلر–رابین با پایه‌های ثابت)."""
    n = int(n)
    if n < 2:
        return False
    for p in (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37):
        if n % p == 0:
            return n == p
    d, s = n - 1, 0
    while d % 2 == 0:
        d //= 2
        s += 1
    for a in (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37):
        x = pow(a, d, n)
        if x in (1, n - 1):
            continue
        for _ in range(s - 1):
            x = x * x % n
            if x == n - 1:
                break
        else:
            return False
    return True


def _semiprime(n: int) -> bool:
    """تقریباً اول: حاصل‌ضرب دقیقاً دو عدد اول (مربع یک عدد اول هم شامل است)."""
    if n < 4 or is_prime(n):
        return False
    if n % 2 == 0:
        return is_prime(n // 2)
    d = 3
    while d * d <= n:
        if n % d == 0:
            return is_prime(n // d)
        d += 2
    return False


def prime_factors(n) -> list[int]:
    """تجزیه به عوامل اول صعودی: 360 → [2, 2, 2, 3, 3, 5]."""
    n = parse_int(n)
    if n < 2:
        raise ValueError("عددهای ۰ و ۱ عامل اول ندارند؛ عددی بزرگ‌تر از ۱ وارد کن.")
    factors: list[int] = []
    m, d = n, 2
    while d * d <= m:
        while m % d == 0:
            factors.append(d)
            m //= d
        d += 1 if d == 2 else 2
    if m > 1:
        factors.append(m)
    return factors


def nearest_prime(n) -> int:
    """نزدیک‌ترین عدد اول؛ در فاصلهٔ برابر، عدد کوچک‌تر."""
    n = parse_int(n)
    if n < 0:
        raise ValueError("عدد منفی اول نیست؛ عدد مثبت یا صفر وارد کن.")
    if n <= 2:
        return 2
    if n > 10 ** 9:
        raise ValueError("برای جست‌وجوی عدد اول، عددی تا یک میلیارد وارد کن.")
    for k in range(1, 200000):
        if is_prime(n - k):
            return n - k
        if is_prime(n + k):
            return n + k
    raise ValueError("عدد اول نزدیکی پیدا نشد.")


def nearest_semiprime(n) -> int:
    """نزدیک‌ترین عدد تقریباً اول (ضرب دو عدد اول)؛ در فاصلهٔ برابر، عدد کوچک‌تر."""
    n = parse_int(n)
    if n < 0:
        raise ValueError("عدد منفی اول نیست؛ عدد مثبت یا صفر وارد کن.")
    if n <= 4:
        return 4
    if n > 10 ** 9:
        raise ValueError("برای جست‌وجو، عددی تا یک میلیارد وارد کن.")
    for k in range(0, 200000):
        if _semiprime(n - k):
            return n - k
        if _semiprime(n + k):
            return n + k
    raise ValueError("عدد تقریباً اول نزدیکی پیدا نشد.")


def _divisors(n: int) -> list[int]:
    small = [d for d in range(1, math.isqrt(n) + 1) if n % d == 0]
    for d in reversed(small):
        if d * d != n:
            small.append(n // d)
    return small


def divisors_full_html(n) -> str:
    """تحلیل کامل مقسوم‌علیه‌ها: تجزیه، تعداد، فهرست، مجموع و حاصل‌ضرب."""
    n = parse_int(n)
    if n <= 0:
        raise ValueError("عدد باید مثبت باشد.")
    if n > 10 ** 6:
        raise ValueError("برای تحلیل کامل، عددی تا یک میلیون وارد کن.")
    divs = _divisors(n)
    count, total = len(divs), sum(divs)
    # حاصل‌ضرب مقسوم‌علیه‌ها = n^(تعداد ÷ 2)
    product = n ** (count // 2) * (math.isqrt(n) if count % 2 else 1)
    factors = prime_factors(n)
    bases = sorted(set(factors))
    factored = " \\times ".join(
        str(p) if factors.count(p) == 1 else "%d^{%d}" % (p, factors.count(p)) for p in bases)
    rule = " \\times ".join("(%d + 1)" % factors.count(p) for p in bases)
    listing = ",\\ ".join(str(d) for d in divs[:40])
    if count > 40:
        listing += ",\\ \\ldots"
    if count % 2:
        product_tex = f"{n}^{{{count // 2}}} \\times \\sqrt{{{n}}} = {product}"
    else:
        product_tex = f"{n}^{{{count // 2}}} = {product}"
    return "".join([
        _block("۱) تجزیه به عوامل اول — کلید شمارش مقسوم‌علیه‌ها", f"{n} = {factored}"),
        _block("۲) تعداد مقسوم‌علیه‌ها: توان هر عامل را یکی زیاد کن و به هم ضرب کن",
               f"\\tau({n}) = {rule} = {count}"),
        _block("۳) فهرست مقسوم‌علیه‌ها (عددهایی که باقیماندهٔ تقسیم n بر آنها صفر است)",
               f"d \\mid {n}:\\quad {listing}"),
        _block("۴) مجموع مقسوم‌علیه‌ها", f"\\sigma({n}) = 1 + 2 + \\cdots + {n} = {total}"),
        _block("۵) حاصل‌ضرب همهٔ مقسوم‌علیه‌ها: هر مقسوم‌علیه جفتِ n ÷ خودش را دارد، پس هر جفت ضربشان n می‌شود",
               product_tex),
    ])


def primes_between_html(x, y) -> str:
    """اعداد طبیعی n < y که نسبت به x اول‌اند (ب.م.م(n, x) = 1): تعداد + فهرست."""
    x = parse_int(x, "عدد x")
    y = parse_int(y, "عدد y")
    if x < 0 or y < 0:
        raise ValueError("x و y باید نامنفی باشند.")
    if y == 0:
        raise ValueError("y باید دست‌کم ۱ باشد.")
    if y > 10 ** 5:
        raise ValueError("برای این ابزار y باید کمتر از ۱۰۰٬۰۰۰ باشد.")
    coprime = [v for v in range(1, y) if math.gcd(v, x) == 1]
    listing = ",\\ ".join(str(v) for v in coprime[:50])
    if len(coprime) > 50:
        listing += ",\\ \\ldots"
    out = _block("عددهای طبیعی کوچک‌تر از y که ب.م.مشان با x برابر ۱ است", f"x = {x},\\quad y = {y}")
    out += _block("تعداد این عددها", f"\\# = {len(coprime)}")
    if coprime:
        out += _block("فهرست", listing)
    return out


# ═════════════════════ جبر: معادلهٔ خطی، درجه دوم، تجزیه ═════════════════════

def solve_linear_html(a, b, c) -> str:
    """a·x + b = c را گام‌به‌گام حل می‌کند (جواب دقیق: کسر)."""
    A = _coef(a, "ضریب x")
    B = _coef(b, "عدد ثابت")
    C = _coef(c, "عدد سمت راست")
    sides = f"{_polytex([(A, 'x'), (B, '')])} = {_ft(C)}"
    if A == 0:
        if B == C:
            return _block("ضریب x صفر است و دو طرف برابرند؛ پس هر عددی جواب این تساوی است", sides)
        return _block("ضریب x صفر است و دو طرف برابر نیستند؛ پس این عبارت هرگز برقرار نمی‌شود",
                      f"{_ft(B)} \\not= {_ft(C)}")
    out = _block("۱) معادله را بنویس", sides)
    moved = C - B
    if B != 0:
        minus = "-" if B > 0 else "+"
        out += _block("۲) جملهٔ عددی را با علامت مخالف به سمت راست ببر",
                      f"{_polytex([(A, 'x'), (B, '')])} {minus} {_ft(abs(B))} = "
                      f"{_ft(C)} {minus} {_ft(abs(B))}",
                      f"{_term_tex(A, 'x')} = {_ft(moved)}")
    else:
        out += _block("۲) جملهٔ عددی در سمت چپ نیست؛ پس سمت راست همان عدد ثابت است",
                      f"{_term_tex(A, 'x')} = {_ft(C)}")
    x = moved / A
    if A == 1:
        out += _block("۳) ضریب x برابر ۱ است؛ پس جواب همان عدد سمت راست است", f"x = {_ft(x)}")
    elif A == -1:
        out += _block("۳) ضریب x برابر −۱ است؛ دو طرف را در −۱ ضرب کن تا علامت x مثبت شود",
                      f"-x = {_ft(moved)} \\;\\Rightarrow\\; x = {_ft(x)}")
    else:
        out += _block("۳) دو طرف را بر ضریب x تقسیم کن",
                      f"\\frac{{{_term_tex(A, 'x')}}}{{{_ft(A)}}} = "
                      f"\\frac{{{_ft(moved)}}}{{{_ft(A)}}}",
                      f"x = {_ft(x)}")
    # ۴) چک با جای‌گذاری در معادلهٔ اصلی
    lhs = _par(_ft(x)) if A == 1 else f"{_ft(A)} \\times {_par(_ft(x))}"
    line = f"{lhs} = {_ft(A * x)}"
    if B != 0:
        line += f" {'-' if B < 0 else '+'} {_ft(abs(B))} = {_ft(C)}"
    out += _block("۴) چک: جواب را به‌جای x در معادلهٔ اصلی بگذار", line + " \\;\\checkmark")
    return out + _block("جواب", f"x = {_ft(x)}")


def _w(tex: str) -> str:
    """کسر یا عدد منفی را در پرانتز می‌گذارد تا درون صورت/مخرج یا کنار عملگر خوانا بماند."""
    return _par(tex) if ("\\" in tex or tex.startswith("-")) else tex


def _quad_roots(A: Fraction, B: Fraction, delta: Fraction) -> dict:
    """ریشه‌های ax²+bx+c=0 برای Δ > 0:
    kind = "rational" (Δ مربع کامل؛ values = دو کسر دقیق) یا "surd" (شکل ساده‌شدهٔ (N ± K√m)/M)."""
    k, m = _sqrt_parts(delta)
    if m == 1:
        r1, r2 = (-B + k) / (2 * A), (-B - k) / (2 * A)
        return {"kind": "rational", "values": (r1, r2), "tex": (_ft(r1), _ft(r2)),
                "approx": (float(r1), float(r2))}
    den = math.lcm(B.denominator, k.denominator, A.denominator)
    N = -B.numerator * (den // B.denominator)
    K = k.numerator * (den // k.denominator)
    M = 2 * A.numerator * (den // A.denominator)
    g = math.gcd(math.gcd(abs(N), K), abs(M))
    N, K, M = N // g, K // g, M // g
    if M < 0:
        N, K, M = -N, -K, -M

    def root(sign: str) -> str:
        rad = f"{K}\\sqrt{{{m}}}" if K != 1 else f"\\sqrt{{{m}}}"
        if N == 0:
            num = rad if sign == "+" else "-" + rad
        else:
            num = f"{N} {sign} {rad}"
        return f"\\frac{{{num}}}{{{M}}}" if M != 1 else num

    s = math.sqrt(float(delta))
    approx = ((float(-B) + s) / (2 * float(A)), (float(-B) - s) / (2 * float(A)))
    return {"kind": "surd", "values": None, "tex": (root("+"), root("-")), "approx": approx}


def solve_quadratic_html(a, b, c) -> str:
    """ax² + bx + c = 0 با فرمول ریشه‌ها؛ ریشه‌های گویا دقیق، ریشه‌های گنگ به شکل ساده‌شده."""
    A = _coef(a, "ضریب x²")
    B = _coef(b, "ضریب x")
    C = _coef(c, "عدد ثابت")
    if A == 0:
        if B == 0:
            return _block("ضریب x² و ضریب x هر دو صفرند؛ باقی‌مانده یک گزارهٔ عددی است، نه معادله",
                          f"0 = {_ft(C)}" if C == 0 else f"0 \\not= {_ft(C)}")
        return (_block("ضریب x² صفر است؛ پس معادله درجه دوم نیست و خطی است",
                       f"{_polytex([(B, 'x'), (C, '')])} = 0")
                + _block("حالت خطی: جملهٔ عددی را منتقل کن و بر ضریب x تقسیم کن",
                         f"{_term_tex(B, 'x')} = {_ft(-C)}",
                         f"x = {_ft(-C / B)}"))
    out = _block("۱) شکل استاندارد را بنویس و a، b و c را بشناس",
                 f"{_polytex([(A, 'x^2'), (B, 'x'), (C, '')])} = 0",
                 f"a = {_ft(A)},\\quad b = {_ft(B)},\\quad c = {_ft(C)}")
    delta = B * B - 4 * A * C
    out += _block("۲) مبیّن (دلتا) را حساب کن: Δ = b² − 4ac",
                  f"\\Delta = ({_ft(B)})^2 - 4 \\times ({_ft(A)}) \\times ({_ft(C)}) = {_ft(delta)}")
    if delta < 0:
        return out + _solver_answer(
            "چون Δ < 0 است، جذر یک عدد منفی در اعداد حقیقی وجود ندارد؛ پس این معادله ریشهٔ حقیقی ندارد",
            _html_m(f"\\Delta = {_ft(delta)} < 0"))
    if delta == 0:
        r = -B / (2 * A)
        return out + "".join([
            _block("۳) چون Δ = 0 است، معادله فقط یک ریشه (ریشهٔ مضاعف) دارد: x = −b ÷ 2a",
                   f"x = \\frac{{{_ft(-B)}}}{{{_ft(2 * A)}}} = {_ft(r)}"),
            _block("جواب: ریشهٔ مضاعف", f"x = {_ft(r)}"),
        ])
    roots = _quad_roots(A, B, delta)
    out += _block("۳) فرمول ریشه‌ها را بنویس", "x = \\frac{-b \\pm \\sqrt{\\Delta}}{2a}")
    out += _block("۴) عددها را جای‌گذاری کن",
                  f"x = \\frac{{{_w(_ft(-B))} \\pm \\sqrt{{{_ft(delta)}}}}}{{2 \\times {_w(_ft(A))}}}")
    out += _block("۵) جذر Δ را حساب کن", f"\\sqrt{{{_ft(delta)}}} = {_sqrt_tex(delta)}")
    if roots["kind"] == "rational":
        r1, r2 = roots["values"]
        den = _w(_ft(2 * A))
        out += _block("۶) دو حالت را جدا حساب کن",
                      f"x_1 = \\frac{{{_w(_ft(-B))} + {_w(_sqrt_tex(delta))}}}{{{den}}} = {_ft(r1)}",
                      f"x_2 = \\frac{{{_w(_ft(-B))} - {_w(_sqrt_tex(delta))}}}{{{den}}} = {_ft(r2)}")
        out += _block("۷) چک: مجموع ریشه‌ها = −b/a و حاصل‌ضربشان = c/a",
                      f"x_1 + x_2 = {_ft(r1 + r2)},\\quad x_1 \\times x_2 = {_ft(r1 * r2)}")
        return out + _solver_answer("جواب: این معادله دو ریشه دارد", _html_m(
            f"x_1 = {_ft(r1)},\\quad x_2 = {_ft(r2)}"))
    a1, a2 = roots["approx"]
    out += _block("۶) صورت و مخرج را از کسرزدایی عبور بده و دو ریشه را جدا بنویس",
                  f"x_1 = {roots['tex'][0]},\\quad x_2 = {roots['tex'][1]}")
    out += _block("۷) مقدار تقریبی هر ریشه",
                  f"x_1 \\approx {_approx(a1)},\\quad x_2 \\approx {_approx(a2)}")
    return out + _solver_answer("جواب: این معادله دو ریشهٔ گنگ دارد", _html_m(
        f"x_1 = {roots['tex'][0]},\\quad x_2 = {roots['tex'][1]}"))


def factor_polynomial_html(a, b, c) -> str:
    """تجزیهٔ ax² + bx + c با روش شکستن جملهٔ وسط (فقط با عددهای گویا)."""
    A = _coef(a, "ضریب x²")
    B = _coef(b, "ضریب x")
    C = _coef(c, "عدد ثابت")
    if A == 0:
        raise ValueError("ضریب x² صفر است؛ این عبارت درجه دوم نیست.")
    out = _block("۱) شکل استاندارد", f"{_polytex([(A, 'x^2'), (B, 'x'), (C, '')])}")
    delta = B * B - 4 * A * C
    out += _block("۲) مبیّن را حساب کن", f"\\Delta = b^2 - 4ac = {_ft(delta)}")
    if delta < 0:
        return out + _solver_answer(
            "چون Δ < 0 است، این عبارت ریشهٔ حقیقی ندارد و در اعداد حقیقی به دو عامل خطی تجزیه نمی‌شود",
            _html_m("\\Delta < 0"))
    roots = _quad_roots(A, B, delta)
    if roots["kind"] == "surd":
        lead = "" if A == 1 else _w(_ft(A))
        return out + _block(
            "ریشه‌ها گنگ‌اند؛ عبارت به شکل a × (x − ریشهٔ اول) × (x − ریشهٔ دوم) نوشته می‌شود",
            f"{lead}\\left(x - \\left({roots['tex'][0]}\\right)\\right)"
            f"\\left(x - \\left({roots['tex'][1]}\\right)\\right)")
    r1, r2 = roots["values"]
    out += _block("۳) دو ریشه را پیدا کن (Δ مربع کامل است)",
                  f"x_1 = {_ft(r1)},\\quad x_2 = {_ft(r2)}")
    p = -A * r2          # جملهٔ اولِ جملهٔ وسط پس از شکستن
    c2 = -r1             # عددی که از گروه دوم بیرون می‌آید
    g1 = _polytex([(A, "x"), (p, "")])
    group2 = f"\\left({g1}\\right)" if abs(c2) == 1 else f"{_w(_ft(abs(c2)))}\\left({g1}\\right)"
    out += _block("۴) جملهٔ وسط را به دو جمله بشکن که ضربشان در هم برابر a×c باشد",
                  f"{_polytex([(A, 'x^2'), (B, 'x'), (C, '')])} = "
                  f"{_polytex([(A, 'x^2'), (p, 'x'), (B - p, 'x'), (C, '')])}")
    out += _block("۵) دو به دو گروه‌بندی کن",
                  f"{_polytex([(A, 'x^2'), (p, 'x'), (B - p, 'x'), (C, '')])} = "
                  f"x\\left({g1}\\right) {'-' if c2 < 0 else '+'} {group2}")
    op = "-" if c2 < 0 else "+"
    final = f"\\left(x {op} {_ft(abs(c2))}\\right)\\left({g1}\\right)"
    out += _block("۶) عامل مشترک را بیرون بکش", f"\\left(x {op} {_ft(abs(c2))}\\right)\\left({g1}\\right)")
    return out + _block("جواب", final)


# ═════════════════════ فیثاغورس، احتمال، بردارها ═════════════════════

def _pos(x, name: str) -> float:
    value = parse_float(x, name)
    if value <= 0:
        raise ValueError(f"{name} باید عددی مثبت باشد.")
    return value


def _deg(x, name: str) -> float:
    value = parse_float(x, name)
    if value <= 0 or value > 360:
        raise ValueError(f"{name} باید بین ۰ (خارج) و ۳۶۰ درجه باشد.")
    return value


def pythagorean_c(a, b) -> float:
    """وتر مثلث قائم‌الزاویه: √(a² + b²)."""
    return math.hypot(_pos(a, "ضلع a"), _pos(b, "ضلع b"))


def pythagorean_b(a, c) -> float:
    """ساق نامعلوم: √(c² − a²)."""
    a, c = _pos(a, "ساق معلوم a"), _pos(c, "وتر c")
    if a >= c:
        raise ValueError("ساق باید کوچک‌تر از وتر باشد؛ این اعداد مثلث قائم‌الزاویه نمی‌سازند.")
    return math.sqrt(c * c - a * a)


def simple_probability(fav, total) -> float:
    fav, total = parse_int(fav, "حالت‌های مطلوب"), parse_int(total, "همهٔ حالت‌ها")
    if total <= 0:
        raise ValueError("تعداد همهٔ حالت‌ها باید مثبت باشد.")
    if fav < 0 or fav > total:
        raise ValueError("تعداد حالت‌های مطلوب باید بین ۰ و تعداد همهٔ حالت‌ها باشد.")
    return fav / total


def _n_r(n, r) -> tuple[int, int]:
    n, r = parse_int(n, "n"), parse_int(r, "r")
    if n < 0 or r < 0 or r > n:
        raise ValueError("باید ۰ ≤ r ≤ n باشد.")
    if n > 100000:
        raise ValueError("برای این ابزار n باید تا ۱۰۰٬۰۰۰ باشد.")
    return n, r


def combination(n, r) -> int:
    return math.comb(*_n_r(n, r))


def permutation(n, r) -> int:
    return math.perm(*_n_r(n, r))


def _prob(x, name: str) -> float:
    value = parse_float(x, name)
    if value < 0 or value > 1:
        raise ValueError(f"{name} باید عددی بین ۰ و ۱ باشد.")
    return value


def union_probability(pa, pb, pab) -> str:
    """P(A ∪ B) = P(A) + P(B) − P(A ∩ B) — خروجی متن ریاضی برای نمایش."""
    pa, pb, pab = _prob(pa, "P(A)"), _prob(pb, "P(B)"), _prob(pab, "P(A و B)")
    if pab > min(pa, pb) + 1e-12:
        raise ValueError("احتمال اشتراک نمی‌تواند از احتمال هر رویداد بیشتر باشد.")
    value = pa + pb - pab
    return f"{value:.6g}  ({value * 100:.2f}\\%)"


def _vec(v, name: str = "بردار") -> tuple[float, float]:
    try:
        x, y = parse_float(v[0], name), parse_float(v[1], name)
    except (TypeError, IndexError, KeyError):
        raise ValueError(f"{name} را با دو مختصات وارد کن.") from None
    return x, y


def vector_add(v1, v2):
    a, b = _vec(v1, "بردار اول"), _vec(v2, "بردار دوم")
    return (a[0] + b[0], a[1] + b[1])


def vector_sub(v1, v2):
    a, b = _vec(v1, "بردار اول"), _vec(v2, "بردار دوم")
    return (a[0] - b[0], a[1] - b[1])


def vector_mag(v1) -> float:
    x, y = _vec(v1)
    return math.hypot(x, y)


def dot_product(v1, v2) -> float:
    a, b = _vec(v1, "بردار اول"), _vec(v2, "بردار دوم")
    return a[0] * b[0] + a[1] * b[1]


def angle_degrees(v1, v2) -> float:
    a, b = _vec(v1, "بردار اول"), _vec(v2, "بردار دوم")
    m1, m2 = math.hypot(*a), math.hypot(*b)
    if m1 == 0 or m2 == 0:
        raise ValueError("زاویهٔ بردار صفر تعریف نمی‌شود.")
    cos_t = max(-1.0, min(1.0, (a[0] * b[0] + a[1] * b[1]) / (m1 * m2)))
    return math.degrees(math.acos(cos_t))


def scale_vector(v1, k):
    x, y = _vec(v1)
    k = parse_float(k, "عدد k")
    return (k * x, k * y)


def unit_vector(v1):
    x, y = _vec(v1)
    m = math.hypot(x, y)
    if m == 0:
        raise ValueError("بردار صفر بردار واحد ندارد.")
    return (x / m, y / m)


def project_v1_on_v2(v1, v2):
    a, b = _vec(v1, "بردار اول"), _vec(v2, "بردار دوم")
    den = b[0] * b[0] + b[1] * b[1]
    if den == 0:
        raise ValueError("تصویر روی بردار صفر تعریف نمی‌شود.")
    t = (a[0] * b[0] + a[1] * b[1]) / den
    return (t * b[0], t * b[1])


def parallelogram_area(v1, v2) -> float:
    a, b = _vec(v1, "بردار اول"), _vec(v2, "بردار دوم")
    return abs(a[0] * b[1] - a[1] * b[0])


def are_perpendicular(v1, v2) -> bool:
    a, b = _vec(v1, "بردار اول"), _vec(v2, "بردار دوم")
    scale = max(1.0, abs(a[0] * b[0]), abs(a[1] * b[1]))
    return abs(a[0] * b[0] + a[1] * b[1]) <= 1e-9 * scale


def are_parallel(v1, v2) -> bool:
    a, b = _vec(v1, "بردار اول"), _vec(v2, "بردار دوم")
    scale = max(1.0, abs(a[0] * b[1]), abs(a[1] * b[0]))
    return abs(a[0] * b[1] - a[1] * b[0]) <= 1e-9 * scale


# ═════════════════════ مثلث و دایره ═════════════════════

def _sides(a, b, c) -> tuple[float, float, float]:
    return _pos(a, "ضلع a"), _pos(b, "ضلع b"), _pos(c, "ضلع c")


def can_form_triangle(a, b, c) -> bool:
    x, y, z = _sides(a, b, c)
    return x + y > z and x + z > y and y + z > x


def triangle_type(a, b, c) -> str:
    x, y, z = _sides(a, b, c)
    if not can_form_triangle(x, y, z):
        return "با این سه ضلع مثلث تشکیل نمی‌شود (مجموع دو ضلع باید از ضلع سوم بزرگ‌تر باشد)."
    scale = max(x, y, z) ** 2
    if abs(x * x + y * y - z * z) <= 1e-9 * scale or abs(x * x + z * z - y * y) <= 1e-9 * scale \
            or abs(y * y + z * z - x * x) <= 1e-9 * scale:
        return "مثلث قائم‌الزاویه است (رج‌های وتر برابر مجموع رج‌های دو ساق)."
    eq = lambda p, q: abs(p - q) <= 1e-9 * max(p, q)  # noqa: E731
    if eq(x, y) and eq(y, z):
        return "مثلث متساوی‌الاضلاع است (سه ضلع برابر)."
    if eq(x, y) or eq(y, z) or eq(x, z):
        return "مثلث متساوی‌الساقین است (دو ضلع برابر)."
    return "مثلث مختلف‌الاضلاع است (سه ضلع نابرابر)."


def central_to_inscribed(ang) -> float:
    """زاویهٔ محاطی روی یک کمان، نصف زاویهٔ مرکزی همان کمان است."""
    return _deg(ang, "زاویهٔ مرکزی") / 2


def inscribed_to_central(ang) -> float:
    value = _deg(ang, "زاویهٔ محاطی") * 2
    if value > 360:
        raise ValueError("زاویهٔ محاطی باید تا ۱۸۰ درجه باشد.")
    return value


def arc_length(r, ang) -> float:
    return 2 * math.pi * _pos(r, "شعاع") * _deg(ang, "زاویهٔ مرکزی") / 360


def tangent_chord_angle(arc) -> float:
    return _deg(arc, "کمان") / 2


def interior_chord_angle(a1, a2) -> float:
    return (_deg(a1, "کمان اول") + _deg(a2, "کمان دوم")) / 2


def exterior_chord_angle(a1, a2) -> float:
    return abs(_deg(a1, "کمان بزرگ‌تر") - _deg(a2, "کمان کوچک‌تر")) / 2


# ═════════════════════ توان و ریشه ═════════════════════

def power_html(base, exp) -> str:
    B = _coef(base, "پایه")
    e = parse_float(exp, "توان")
    if e != int(e) or abs(e) > 30:
        raise ValueError("توان باید عدد صحیح بین −۳۰ و ۳۰ باشد.")
    e = int(e)
    if B == 0 and e < 0:
        raise ZeroDivisionError("صفر به توان منفی تعریف نمی‌شود.")
    if e > 0:
        prod = " \\times ".join([_w(_ft(B))] * min(e, 10)) + (" \\times \\cdots" if e > 10 else "")
        return _block("توان یعنی ضرب مکرر پایه", f"{_w(_ft(B))}^{{{e}}} = {prod} = {_ft(B ** e)}")
    if e < 0:
        return _block("توان منفی یعنی وارون: یک تقسیم بر همان توانِ مثبت",
                      f"{_w(_ft(B))}^{{{e}}} = \\frac{{1}}{{{_w(_ft(B))}^{{{-e}}}}} = {_ft(B ** e)}")
    return _block("هر عدد ناصفر به توان صفر برابر ۱ است", f"{_w(_ft(B))}^{{0}} = 1")


def evaluate_power_expression(expr) -> str:
    tokens = _tokenize(expr)
    value = _eval_tokens(tokens)
    out = _block("عبارت را بنویس", _tokens_tex(tokens))
    lines = []
    for i, t in enumerate(tokens):
        if t == "^" and 0 < i < len(tokens) - 1 and isinstance(tokens[i - 1], Fraction) \
                and isinstance(tokens[i + 1], Fraction) and (i < 2 or tokens[i - 2] != "^"):
            b, e = tokens[i - 1], tokens[i + 1]
            if e.denominator == 1 and 2 <= e <= 8:
                prod = " \\times ".join([_w(_ft(b))] * int(e))
                lines.append(f"{_w(_ft(b))}^{{{int(e)}}} = {prod} = {_ft(b ** int(e))}")
    if lines:
        out += _block("توان‌ها را به شکل ضرب باز کن", *lines)
    return out + _block("جواب", f"{_tokens_tex(tokens)} = {_ft(value)}")


def sqrt_html(x) -> str:
    v = _coef(x, "عدد زیر رادیکال")
    if v < 0:
        raise ValueError("جذر عدد منفی در اعداد حقیقی تعریف نمی‌شود.")
    if v == 0:
        return _block("جذر صفر خودِ صفر است", "\\sqrt{0} = 0")
    coef, inside = _sqrt_parts(v)
    out = _block("جذر یعنی عددی که در خودش ضرب شود و این عدد به‌دست آید", f"\\sqrt{{{_ft(v)}}} = ?")
    if inside == 1:
        out += _block("این عدد مربع کامل است", f"{_ft(coef)} \\times {_ft(coef)} = {_ft(v)}")
    elif v.denominator == 1 and coef != 1:
        out += _block("عدد مربع کامل نیست؛ بزرگ‌ترین عامل مربع را از رادیکال بیرون بکش",
                      f"\\sqrt{{{_ft(v)}}} = \\sqrt{{{_ft(coef)}^2 \\times {inside}}} = "
                      f"{_ft(coef)}\\sqrt{{{inside}}}")
    out += _block("مقدار تقریبی", f"\\sqrt{{{_ft(v)}}} \\approx {_approx(math.sqrt(float(v)))}")
    return out + _block("جواب", f"\\sqrt{{{_ft(v)}}} = {_sqrt_tex(v)}")


def nth_root_html(x, n) -> str:
    v = _coef(x, "عدد زیر رادیکال")
    d = parse_int(n, "درجهٔ ریشه")
    if d < 2 or d > 20:
        raise ValueError("درجهٔ ریشه باید عدد صحیح بین ۲ و ۲۰ باشد.")
    if v < 0 and d % 2 == 0:
        raise ValueError("ریشهٔ زوج از عدد منفی در اعداد حقیقی وجود ندارد.")
    sym = f"\\sqrt[{d}]{{{_ft(v)}}}"
    approx = math.copysign(abs(float(v)) ** (1.0 / d), float(v))
    guess = Fraction(round(approx))
    if guess ** d == v:
        mults = " \\times ".join([_w(_ft(guess))] * d)
        return (_block("چک: رادیکال را به توان برسان؛ اگر همان عدد شد، جواب درست است",
                       f"\\left({sym}\\right)^{{{d}}} = {_ft(v)}")
                + _block("عددی که d بار در خودش ضرب شود و این عدد به‌دست آید", f"{mults} = {_ft(v)}")
                + _block("جواب", f"{sym} = {_ft(guess)}"))
    return (_block("این عدد توان کامل نیست؛ پس ریشهٔ آن گنگ است",
                   f"\\left({sym}\\right)^{{{d}}} = {_ft(v)}")
            + _block("جواب (مقدار تقریبی)", f"{sym} \\approx {_approx(approx)}"))


# ═════════════════════ دنباله ═════════════════════

def _split_list(text) -> list[str]:
    return [t for t in re.split(r"[,،;؛\s]+", normalize_digits(text).strip()) if t]


def _parse_seq(text) -> list[Fraction]:
    items = _split_list(text)
    if len(items) < 3:
        raise ValueError("دست‌کم سه جمله از دنباله را وارد کن (با ویرگول یا فاصله از هم جدا کن).")
    if len(items) > _MAX_LIST:
        raise ValueError("تعداد جمله‌ها خیلی زیاد است.")
    return [_coef(t, "جملهٔ دنباله") for t in items]


def sequence_analyze(text) -> dict:
    """الگوی دنباله: kind = arithmetic | geometric | unknown (همهٔ مقادیر کسر دقیق)."""
    terms = _parse_seq(text)
    diffs = [terms[i + 1] - terms[i] for i in range(len(terms) - 1)]
    info = {"kind": "unknown", "a1": terms[0], "d": None, "r": None, "terms": terms, "next": None}
    if all(x == diffs[0] for x in diffs):
        info.update(kind="arithmetic", d=diffs[0], next=terms[-1] + diffs[0])
        return info
    if all(x != 0 for x in terms):
        ratios = [terms[i + 1] / terms[i] for i in range(len(terms) - 1)]
        if all(x == ratios[0] for x in ratios):
            info.update(kind="geometric", r=ratios[0], next=terms[-1] * ratios[0])
    return info


def _seq_common(info) -> str:
    out = _block("جمله‌های داده‌شده", ",\\ ".join(_ft(v) for v in info["terms"][:12]))
    if info["kind"] == "arithmetic":
        diffs = ",\\ ".join(_ft(info["terms"][i + 1] - info["terms"][i])
                           for i in range(min(5, len(info["terms"]) - 1)))
        return out + _block("فاصلهٔ جمله‌های پشت‌سرهم ثابت است؛ پس دنبالهٔ حسابی است و این فاصله «قدر نسبت» d نام دارد",
                            diffs)
    ratios = ",\\ ".join(_ft(info["terms"][i + 1] / info["terms"][i])
                        for i in range(min(5, len(info["terms"]) - 1)))
    return out + _block("نسبت جملهٔ بعدی به جملهٔ قبلی ثابت است؛ پس دنبالهٔ هندسی است و این نسبت «قدر نسبت» q نام دارد",
                        ratios)


def _seq_rule(info) -> tuple[str, str]:
    a1 = info["a1"]
    if info["kind"] == "arithmetic":
        d = info["d"]
        if d == 0:
            return "قاعدهٔ جملهٔ n‌ام (همهٔ جمله‌ها برابرند)", f"a_n = {_ft(a1)}"
        return "قاعدهٔ جملهٔ n‌ام: جملهٔ اول + (n − ۱) × قدر نسبت", \
            f"a_n = {_ft(a1)} + (n - 1) \\times {_w(_ft(d))}"
    return "قاعدهٔ جملهٔ n‌ام: جملهٔ اول × قدر نسبت به توان (n − 1)", \
        f"a_n = {_w(_ft(a1))} \\times {_w(_ft(info['r']))}^{{n - 1}}"


def _seq_value(info, n: int) -> Fraction:
    if info["kind"] == "arithmetic":
        return info["a1"] + (n - 1) * info["d"]
    return info["a1"] * info["r"] ** (n - 1)


def _seq_unknown() -> str:
    return _solver_answer(
        "این جمله‌ها نه فاصلهٔ ثابت دارند و نه نسبت ثابت؛ الگوی خطی ساده‌ای پیدا نشد. "
        "سه جملهٔ پشت‌سرهم از یک دنبالهٔ حسابی یا هندسی را وارد کن")


def sequence_formula(text) -> str:
    info = sequence_analyze(text)
    if info["kind"] == "unknown":
        return _seq_common(info) + _seq_unknown()
    title, rule = _seq_rule(info)
    return (_seq_common(info) + _block(title, rule)
            + _block("چک قاعده با جملهٔ سوم (n = ۳)",
                     f"a_3 = {_ft(_seq_value(info, 3))} \\;\\checkmark")
            + _block("جملهٔ بعدی", f"a_{{{len(info['terms']) + 1}}} = {_ft(info['next'])}"))


def sequence_nth_term(text, n) -> str:
    info = sequence_analyze(text)
    n = parse_int(n, "شمارهٔ جمله")
    if n < 1:
        raise ValueError("شمارهٔ جمله باید عددی مثبت باشد.")
    if n > 1000:
        raise ValueError("شمارهٔ جمله باید تا ۱۰۰۰ باشد.")
    if info["kind"] == "unknown":
        return _seq_common(info) + _seq_unknown()
    title, rule = _seq_rule(info)
    value = _seq_value(info, n)
    if info["kind"] == "arithmetic":
        sub = (f"a_{{{n}}} = {_ft(info['a1'])} + {n - 1} \\times {_w(_ft(info['d']))}"
               if info["d"] != 0 else f"a_{{{n}}} = {_ft(info['a1'])}")
    else:
        sub = f"a_{{{n}}} = {_w(_ft(info['a1']))} \\times {_w(_ft(info['r']))}^{{{n - 1}}}"
    return (_seq_common(info) + _block(title, rule)
            + _block(f"جای‌گذاری n = {n}", f"{sub} = {_ft(value)}")
            + _block("جواب", f"a_{{{n}}} = {_ft(value)}"))


# ═════════════════════ مختصات و آمار ═════════════════════

def distance_points(x1, y1, x2, y2) -> str:
    x1, y1 = _coef(x1, "x₁"), _coef(y1, "y₁")
    x2, y2 = _coef(x2, "x₂"), _coef(y2, "y₂")
    dx, dy = x2 - x1, y2 - y1
    sq = dx * dx + dy * dy
    out = _block("فرمول فاصلهٔ دو نقطه", "d = \\sqrt{(x_2 - x_1)^2 + (y_2 - y_1)^2}")
    out += _block("اختلاف مختصات‌ها را حساب کن",
                  f"d = \\sqrt{{({_ft(x2)} - {_w(_ft(x1))})^2 + ({_ft(y2)} - {_w(_ft(y1))})^2}} = "
                  f"\\sqrt{{{_w(_ft(dx))}^2 + {_w(_ft(dy))}^2}}")
    answer = f"d = \\sqrt{{{_ft(sq)}}} = {_sqrt_tex(sq)}"
    if _sqrt_parts(sq)[1] != 1:
        answer += f" \\approx {_approx(math.sqrt(float(sq)))}"
    return out + _block("جواب", answer)


def midpoint_points(x1, y1, x2, y2) -> str:
    x1, y1 = _coef(x1, "x₁"), _coef(y1, "y₁")
    x2, y2 = _coef(x2, "x₂"), _coef(y2, "y₂")
    out = _block("فرمول نقطهٔ وسط: میانگین مختصات x و میانگین مختصات y",
                 "M = \\left(\\frac{x_1 + x_2}{2},\\ \\frac{y_1 + y_2}{2}\\right)")
    out += _block("جای‌گذاری",
                  f"M = \\left(\\frac{{{_ft(x1)} + {_w(_ft(x2))}}}{{2}},\\ "
                  f"\\frac{{{_ft(y1)} + {_w(_ft(y2))}}}{{2}}\\right)")
    return out + _block("جواب", f"M = \\left({_ft((x1 + x2) / 2)},\\ {_ft((y1 + y2) / 2)}\\right)")


def stats_summary(text) -> str:
    items = _split_list(text)
    if not items:
        raise ValueError("داده‌ها را وارد کن (با ویرگول یا فاصله از هم جدا کن).")
    if len(items) > _MAX_LIST:
        raise ValueError("تعداد داده‌ها خیلی زیاد است.")
    data = [_coef(t, "داده") for t in items]
    n = len(data)
    total = sum(data)
    mean = total / n
    ordered = sorted(data)
    mid = n // 2
    median = ordered[mid] if n % 2 else (ordered[mid - 1] + ordered[mid]) / 2
    counts: dict = {}
    for v in data:
        counts[v] = counts.get(v, 0) + 1
    best = max(counts.values())
    modes = sorted(k for k, c in counts.items() if c == best) if best > 1 else []
    out = _block("داده‌ها و تعدادشان", f"n = {n}:\\quad " + ",\\ ".join(_ft(v) for v in data))
    out += _block("میانگین = مجموع داده‌ها ÷ تعداد داده‌ها",
                  f"\\bar{{x}} = \\frac{{{_ft(total)}}}{{{_ft(n)}}} = {_ft(mean)}")
    out += _block("میانه: داده‌ها را مرتب کن؛ عدد وسط (یا میانگین دو عدد وسط) میانه است",
                  ",\\ ".join(_ft(v) for v in ordered), f"m = {_ft(median)}")
    answer = f"\\bar{{x}} = {_ft(mean)},\\quad m = {_ft(median)}"
    if modes:
        mode_tex = ",\\ ".join(_ft(v) for v in modes)
        out += _block("مد: داده‌ای که بیشترین تکرار را دارد", f"mo = {mode_tex}")
        answer += f",\\quad mo = {mode_tex}"
    out += _block("دامنه = بیشترین داده − کمترین داده",
                  f"R = {_ft(ordered[-1])} - {_ft(ordered[0])} = {_ft(ordered[-1] - ordered[0])}")
    return out + _block("جواب", answer + f",\\quad R = {_ft(ordered[-1] - ordered[0])}")


def frequency_table_html(rows, mean_hint=None, sum_f_hint=None, sum_fx_hint=None) -> str:
    """جدول فراوانی: Σf، Σ(f×x) و میانگین. حداکثر یک فراوانی مجهول، با راهنمای میانگین/جمع‌ها حل می‌شود."""
    if not isinstance(rows, (list, tuple)) or not rows:
        raise ValueError("دست‌کم یک سطر (مقدار x و فراوانی f) وارد کن.")
    if len(rows) > _MAX_LIST:
        raise ValueError("تعداد سطرها خیلی زیاد است.")
    table: list[list] = []
    for i, row in enumerate(rows, 1):
        if isinstance(row, dict):
            raw_x, raw_f = row.get("x"), row.get("f")
        else:
            raw_x, raw_f = row[0], (row[1] if len(row) > 1 else None)
        x = _coef(raw_x, f"مقدار x در سطر {i}")
        f = None if raw_f in (None, "") else _coef(raw_f, f"فراوانی سطر {i}")
        if f is not None and (f < 0 or f.denominator != 1):
            raise ValueError(f"فراوانی سطر {i} باید عدد صحیح نامنفی باشد.")
        table.append([x, f])

    def hint(v, name):
        return None if v in (None, "") else _coef(v, name)

    mean_h, sf_h, sfx_h = hint(mean_hint, "میانگین"), hint(sum_f_hint, "Σf"), hint(sum_fx_hint, "Σ(fx)")
    unknown = [r for r in table if r[1] is None]
    if len(unknown) > 1:
        raise ValueError("فقط یک خانهٔ فراوانی می‌تواند خالی بماند؛ بقیه را پر کن.")
    if unknown:
        x0 = unknown[0][0]
        known_f = sum(r[1] for r in table if r[1] is not None)
        known_fx = sum(r[1] * r[0] for r in table if r[1] is not None)
        if sf_h is not None:
            f0 = sf_h - known_f
        elif sfx_h is not None:
            if x0 == 0:
                raise ValueError("برای پیدا کردن فراوانی مجهول، مقدار x آن سطر نباید صفر باشد.")
            f0 = (sfx_h - known_fx) / x0
        elif mean_h is not None:
            if x0 == mean_h:
                raise ValueError("با این اطلاعات فراوانی مجهول مشخص نمی‌شود؛ مجموع فراوانی‌ها را هم وارد کن.")
            f0 = (mean_h * known_f - known_fx) / (x0 - mean_h)
        else:
            f0 = Fraction(1)
        if f0.denominator != 1 or f0 < 0:
            raise ValueError("با این اطلاعات، فراوانی مجهول عدد صحیح نامنفی نمی‌شود؛ عددها را بررسی کن.")
        unknown[0][1] = f0
    sum_f = sum(r[1] for r in table)
    sum_fx = sum(r[1] * r[0] for r in table)
    if sum_f == 0:
        raise ValueError("مجموع فراوانی‌ها صفر است؛ دست‌کم یک فراوانی مثبت وارد کن.")
    mean = sum_fx / sum_f
    for got, want, name in ((sum_f, sf_h, "مجموع فراوانی‌ها"), (sum_fx, sfx_h, "مجموع f×x"),
                            (mean, mean_h, "میانگین")):
        if want is not None and abs(got - want) > Fraction(1, 10 ** 9):
            raise ValueError(f"اعداد جدول با مقدار داده‌شدهٔ {name} نمی‌خواند؛ دوباره بررسی کن.")
    cells = "".join(f"<tr><td>{_esc(_num(x))}</td><td>{_esc(_num(f))}</td><td>{_esc(_num(x * f))}</td></tr>"
                    for x, f in table)
    table_html = ('<table class="stats-freq-table"><thead><tr><th>x</th><th>f</th><th>f×x</th></tr></thead>'
                  f"<tbody>{cells}</tbody>"
                  f'<tfoot><tr class="stats-total-row"><td>جمع</td><td>{_esc(_num(sum_f))}</td>'
                  f"<td>{_esc(_num(sum_fx))}</td></tr></tfoot></table>")
    terms_f = " + ".join(_num(r[1]) for r in table)
    terms_fx = " + ".join(f"{_ft(r[1])} \\times {_w(_ft(r[0]))}" for r in table)
    out = _solver_answer("جدول فراوانی", table_html)
    out += _block("مجموع فراوانی‌ها (تعداد همهٔ داده‌ها)", f"\\sum f_i = {terms_f} = {_num(sum_f)}")
    out += _block("مجمول حاصل‌ضرب فراوانی در مقدار", f"\\sum f_i x_i = {terms_fx} = {_ft(sum_fx)}")
    out += _block("میانگین از جدول فراوانی = Σ(f×x) ÷ Σf",
                  f"\\bar{{x}} = \\frac{{{_ft(sum_fx)}}}{{{_num(sum_f)}}} = {_ft(mean)}")
    top = max(table, key=lambda r: r[1])
    if top[1] > 1:
        out += _block("نما (پرتکرارترین مقدار)", f"mo = {_ft(top[0])}")
    return out + _block("جواب", f"\\bar{{x}} = {_ft(mean)}")


def percent_change(old, new) -> str:
    """درصد تغییر = (مقدار جدید − مقدار اولیه) ÷ مقدار اولیه × ۱۰۰."""
    O = _coef(old, "مقدار اولیه")
    N = _coef(new, "مقدار جدید")
    if O == 0:
        raise ZeroDivisionError("مقدار اولیه صفر است؛ درصد تغییر نسبت به صفر تعریف نمی‌شود.")
    pct = (N - O) / O * 100
    label = "درصد افزایش" if pct > 0 else ("درصد کاهش" if pct < 0 else "بدون تغییر")
    return (_block("مقدار تغییر را پیدا کن", f"{_ft(N)} - {_w(_ft(O))} = {_ft(N - O)}")
            + _block("تقسیم بر مقدار اولیه و ضرب در ۱۰۰",
                     f"\\frac{{{_ft(N - O)}}}{{{_w(_ft(O))}}} \\times 100 = {_ft(pct)}\\%")
            + _block(f"جواب: {label}", f"{_ft(pct)}\\%"))


# ═════════════════════ عملیات با اعداد صحیح / ترتیب عملیات ═════════════════════

_OPS_TEX = {"+": "+", "-": "-", "*": "\\times", "/": "\\div"}


def _render(tokens) -> str:
    out, prev = [], None
    for t in tokens:
        if isinstance(t, Fraction):
            out.append(_w(_ft(t)) if (t < 0 and prev in _OPS_TEX) else _ft(t))
        else:
            out.append({"(": "\\left(", ")": "\\right)"}.get(t, _OPS_TEX.get(t, t)))
        prev = t
    return " ".join(out)


def _reduce_steps(tokens) -> tuple[list, Fraction]:
    """یک عمل در هر گام: پرانتز ← ضرب/تقسیم ← جمع/تفریق. خروجی: [(برچسب، پیش، پس), …] و مقدار نهایی."""
    toks, steps = list(tokens), []
    while "(" in toks:
        i = toks.index("(")
        depth, j = 0, i
        for j in range(i, len(toks)):
            depth += (toks[j] == "(") - (toks[j] == ")")
            if depth == 0:
                break
        inner = toks[i + 1:j]
        if not inner:
            raise ValueError("پرانتز خالی مجاز نیست.")
        steps.append(("پرانتز را اول حساب کن", _render(toks), _ft(_eval_tokens(inner))))
        toks = toks[:i] + [_eval_tokens(inner)] + toks[j + 1:]
        steps[-1] = (steps[-1][0], steps[-1][1], _render(toks))
    for ops, label in (("*", "ضرب و تقسیم (از چپ به راست)"), ("+", "جمع و تفریق (از چپ به راست)")):
        while any(t == ops for t in toks):
            k = next(i for i, t in enumerate(toks) if t == ops)
            a, op, b = toks[k - 1], toks[k], toks[k + 1]
            if op == "/" and b == 0:
                raise ZeroDivisionError("تقسیم بر صفر تعریف نمی‌شود.")
            value = a * b if op == "*" else a / b if op == "/" else a + b if op == "+" else a - b
            steps.append((label, _render(toks), None))
            toks = toks[:k - 1] + [value] + toks[k + 2:]
            steps[-1] = (label, steps[-1][1], _render(toks))
    return steps, toks[0]


def _arith_html(expr: str, intro: str) -> str:
    tokens = _tokenize(expr)
    steps, value = _reduce_steps(tokens)
    out = _block(intro, _render(tokens))
    for label, before, after in steps:
        out += _block(label, f"{before} = {after}" if before != after else before)
    return out + _block("جواب", _ft(value))


def integers_arith_html(expr) -> str:
    return _arith_html(expr, "عبارت را بنویس؛ قرینهٔ عدد با علامت منفی نشان داده می‌شود")


def order_of_ops_html(expr) -> str:
    return _arith_html(expr, "ترتیب عملیات: ۱) پرانتز ۲) ضرب و تقسیم ۳) جمع و تفریق")


# ═════════════════════ ابزارهای پایهٔ ۷ ═════════════════════

def integer_analysis_html(n) -> str:
    """علامت، قدر مطلق، قرینه، زوج/فرد و اول بودن یک عدد صحیح."""
    n = parse_int(n, "عدد")
    out = _block("عدد", f"n = {n}")
    sign = "مثبت" if n > 0 else ("منفی" if n < 0 else "نه مثبت و نه منفی (صفر)")
    out += _solver_answer("علامت", _html_m(f"n = {n} \\;\\Rightarrow\\; {sign}"))
    out += _block("قدر مطلق: فاصلهٔ عدد تا صفر روی محور اعداد", f"|{_ft(n)}| = {abs(n)}")
    out += _block("قرینه: عددی که با آن جمع شود صفر می‌شود", f"{_ft(n)} + ({_ft(-n)}) = 0")
    if n % 2 == 0:
        k = n // 2
        out += _block("عدد زوج: برابر ۲ × عدد صحیح", f"{_ft(n)} = 2 \\times ({_ft(k)})")
    else:
        k = (n - 1) // 2
        out += _block("عدد فرد: یکی بیشتر از یک عدد زوج", f"{_ft(n)} = 2 \\times ({_ft(k)}) + 1")
    if abs(n) > 10 ** 6:
        return out + _solver_answer("برای بررسی اول بودن، عددی تا یک میلیون وارد کن")
    if n > 1:
        divs = _divisors(n)
        listing = ",\\ ".join(str(d) for d in divs)
        if len(divs) == 2:
            out += _block("عدد اول است: فقط دو مقسوم‌علیه دارد (۱ و خودش)", f"d \\mid {n}:\\quad {listing}")
        else:
            out += _block("عدد اول نیست: بیشتر از دو مقسوم‌علیه دارد", f"d \\mid {n}:\\quad {listing}")
    return out


def proportion_html(a, b, c, d) -> str:
    """a/b = c/d با یک مجهول؛ حل با ضرب در عرضی (خارج × داخل)."""
    return _cross_html([a, b, c, d], ["a", "b", "c", "d"],
                       "تناسب یعنی برابری دو نسبت؛ با ضرب در عرضی (خارج‌ضرب‌داخل) حل می‌شود")


def _cross_html(values, names, intro) -> str:
    vals = [None if v in (None, "") else _coef(v, f"مقدار {names[i]}") for i, v in enumerate(values)]
    blanks = [i for i, v in enumerate(vals) if v is None]
    if len(blanks) != 1:
        raise ValueError("دقیقاً یکی از چهار جای خالی را خالی بگذار (مجهول) و سه تای دیگر را پر کن.")
    k = blanks[0]
    v = [vals[0], vals[1], vals[2], vals[3]]
    x, y, z, w = v
    try:
        if k == 0:
            result = y * z / w
        elif k == 1:
            result = x * w / z
        elif k == 2:
            result = x * w / y
        else:
            result = y * z / x
    except ZeroDivisionError:
        raise ZeroDivisionError("یکی از عددهای سمت تقسیم صفر است؛ تناسب با مخرج صفر تعریف نمی‌شود.") from None
    shown = [names[i] if i == k else _w(_ft(v[i])) for i in range(4)]
    out = _block(intro, f"\\frac{{{shown[0]}}}{{{shown[1]}}} = \\frac{{{shown[2]}}}{{{shown[3]}}}")
    out += _block("ضرب در عرضی: خارج‌ها در هم و داخل‌ها در هم",
                  f"{shown[0]} \\times {shown[3]} = {shown[1]} \\times {shown[2]}")
    num, den = (y * z, w) if k == 0 else ((x * w, z) if k == 1 else ((x * w, y) if k == 2 else (y * z, x)))
    return out + _block(f"مقدار مجهول ({names[k]})",
                        f"{names[k]} = \\frac{{{_ft(num)}}}{{{_ft(den)}}} = {_ft(result)}")


def similarity_html(kind, p) -> str:
    """ratio: ضلع متناظر با نسبت تشابه k — missing: یک ضلع مجهول از نسبت ضلع‌های متناظر."""
    p = p if isinstance(p, dict) else {}

    def g(key):
        v = p.get(key)
        return None if v in (None, "") else v

    if kind == "ratio":
        k = _coef(g("k"), "نسبت تشابه k")
        side = _coef(g("side"), "ضلع در شکل اول")
        if k <= 0:
            raise ValueError("نسبت تشابه باید عددی مثبت باشد.")
        if side <= 0:
            raise ValueError("طول ضلع باید عددی مثبت باشد.")
        if k > 1:
            note = "بزرگ‌نمایی: ضلع‌های شکل دوم از شکل اول بلندترند"
        elif k < 1:
            note = "کوچک‌نمایی: ضلع‌های شکل دوم از شکل اول کوتاه‌ترند"
        else:
            note = "نسبت ۱ یعنی اندازه‌ها برابرند؛ دو شکل هم‌نهشت‌اند"
        return (_block("نسبت تشابه: ضلع متناظر در شکل دوم ÷ ضلع در شکل اول", f"k = {_ft(k)}")
                + _block(note, f"{_ft(k)} \\times {_ft(side)} = {_ft(k * side)}")
                + _block("طول ضلع متناظر در شکل دوم", f"{_ft(k * side)}"))
    if kind == "missing":
        return _cross_html([g("a1"), g("a2"), g("b1"), g("b2")], ["a", "a'", "b", "b'"],
                           "در مثلث‌های متشابه ضلع‌های متناظر نسبت برابر دارند")
    raise ValueError("حالت تشابه ناشناخته است.")


_SHAPE_NAMES = {"a": "طول a", "b": "طول b", "c": "ضلع c", "h": "ارتفاع h", "r": "شعاع r"}


def perimeter_area_html(shape, p) -> str:
    """محیط و مساحت: square، rectangle، triangle، parallelogram، trapezoid، rhombus، circle (π ≈ ۳٫۱۴)."""
    shape = str(shape or "square").strip().lower()
    p = p if isinstance(p, dict) else {}

    def g(key):
        v = p.get(key)
        return None if v in (None, "") else _coef(v, _SHAPE_NAMES.get(key, key))

    def positive(v, key):
        if v is None:
            raise ValueError(f"مقدار {_SHAPE_NAMES.get(key, key)} را وارد کن.")
        if v <= 0:
            raise ValueError(f"{_SHAPE_NAMES.get(key, key)} باید عددی مثبت باشد.")
        return v

    def need(key):
        return positive(g(key), key)

    def base_of():
        v = g("b")
        return v if v is not None else g("a")

    f = _ft
    out: list = []
    if shape == "square":
        a = need("a")
        out = [_block("مربع: چهار ضلع برابر — محیط = ۴ × ضلع", f"P = 4 \\times {f(a)} = {f(4 * a)}"),
               _block("مساحت = ضلع × ضلع", f"S = {f(a)}^2 = {f(a * a)}")]
    elif shape == "rectangle":
        a, b = need("a"), need("b")
        out = [_block("مستطیل: محیط = ۲ × (طول + عرض)",
                      f"P = 2 \\times ({f(a)} + {f(b)}) = {f(2 * (a + b))}"),
               _block("مساحت = طول × عرض", f"S = {f(a)} \\times {f(b)} = {f(a * b)}")]
    elif shape in ("triangle", "tri"):
        base = positive(base_of(), "b") if base_of() is not None else None
        if base is None:
            raise ValueError("طول قاعدهٔ مثلث را وارد کن.")
        h = need("h")
        out = [_block("مثلث: مساحت = نصف × قاعده × ارتفاع",
                      f"S = \\frac{{1}}{{2}} \\times {f(base)} \\times {f(h)} = {f(base * h / 2)}")]
        a, c = g("a"), g("c")
        if a is not None and c is not None:
            out.append(_block("محیط = جمع سه ضلع", f"P = {f(a)} + {f(base)} + {f(c)} = {f(a + base + c)}"))
    elif shape in ("parallelogram", "para"):
        base = base_of()
        if base is None:
            raise ValueError("طول قاعده را وارد کن.")
        base, h = positive(base, "b"), need("h")
        out = [_block("متوازی‌الاضلاع: مساحت = قاعده × ارتفاع",
                      f"S = {f(base)} \\times {f(h)} = {f(base * h)}")]
        a, b = g("a"), g("b")
        if a is not None and b is not None:
            out.append(_block("محیط = ۲ × (قاعده + ضلع کناری)",
                              f"P = 2 \\times ({f(a)} + {f(b)}) = {f(2 * (a + b))}"))
    elif shape in ("trapezoid", "trap"):
        a, b, h = need("a"), need("b"), need("h")
        out = [_block("ذوزنقه: مساحت = نصف × مجموع دو قاعده × ارتفاع",
                      f"S = \\frac{{1}}{{2}} \\times ({f(a)} + {f(b)}) \\times {f(h)} = "
                      f"{f((a + b) * h / 2)}")]
    elif shape == "rhombus":
        a, h = need("a"), need("h")
        out = [_block("لوزی: چهار ضلع برابر — محیط = ۴ × ضلع", f"P = 4 \\times {f(a)} = {f(4 * a)}"),
               _block("لوزی: مساحت = قاعده × ارتفاع", f"S = {f(a)} \\times {f(h)} = {f(a * h)}")]
    elif shape == "circle":
        r = need("r")
        pi = Fraction(314, 100)
        out = [_block("دایره: محیط = ۲ × π × شعاع (با π ≈ ۳٫۱۴)",
                      f"P = 2 \\times 3.14 \\times {f(r)} = {f(2 * pi * r)}"),
               _block("مساحت = π × شعاع²", f"S = 3.14 \\times {f(r)}^2 = {f(pi * r * r)}")]
    else:
        raise ValueError("شکل ناشناخته است؛ مربع، مستطیل، مثلث، متوازی‌الاضلاع، ذوزنقه، لوزی یا دایره را انتخاب کن.")
    return "".join(out)


def _line_from_points(x1, y1, x2, y2):
    x1, y1 = _coef(x1, "x₁"), _coef(y1, "y₁")
    x2, y2 = _coef(x2, "x₂"), _coef(y2, "y₂")
    if x1 == x2:
        raise ValueError("دو نقطه یک x دارند؛ خط عمودی است و تابع خطی نمی‌سازد. دو x متفاوت انتخاب کن.")
    m = (y2 - y1) / (x2 - x1)
    return x1, y1, x2, y2, m, y1 - m * x1


def linear_function_html(x1, y1, x2, y2) -> str:
    x1, y1, x2, y2, m, b = _line_from_points(x1, y1, x2, y2)
    out = _block("شیب = تغییر y ÷ تغییر x",
                 f"m = \\frac{{y_2 - y_1}}{{x_2 - x_1}} = "
                 f"\\frac{{{_ft(y2)} - {_w(_ft(y1))}}}{{{_ft(x2)} - {_w(_ft(x1))}}} = {_ft(m)}")
    out += _block("عرض مبدأ: مقدار y در x = ۰ (از y = m·x + b)",
                  f"b = {_ft(y1)} - {_w(_ft(m))} \\times {_w(_ft(x1))} = {_ft(b)}")
    return out + _block("معادلهٔ تابع خطی: y = m·x + b",
                        f"y = {_polytex([(m, 'x'), (b, '')])}")


def system_linear_html(a1, b1, c1, a2, b2, c2) -> str:
    """a₁x + b₁y = c₁ و a₂x + b₂y = c₂ با روش کرامر (قطعی)."""
    A1, B1, C1 = _coef(a1, "a₁"), _coef(b1, "b₁"), _coef(c1, "c₁")
    A2, B2, C2 = _coef(a2, "a₂"), _coef(b2, "b₂"), _coef(c2, "c₂")
    out = _block("دستگاه را بنویس",
                 f"\\begin{{cases}}{_polytex([(A1, 'x'), (B1, 'y')])} = {_ft(C1)} \\\\ "
                 f"{_polytex([(A2, 'x'), (B2, 'y')])} = {_ft(C2)}\\end{{cases}}")
    det = A1 * B2 - A2 * B1
    out += _block("مبیّن دستگاه: D = a₁·b₂ − a₂·b₁",
                  f"D = {_w(_ft(A1))} \\times {_w(_ft(B2))} - {_w(_ft(A2))} \\times {_w(_ft(B1))} = {_ft(det)}")
    if det == 0:
        i, j = ((0, 1) if (A1, B1) != (0, 0) else (1, 0))
        rows = [(A1, B1, C1), (A2, B2, C2)]
        Ai, Bi, Ci = rows[i]
        Aj, Bj, Cj = rows[j]
        if Aj * Bi == Ai * Bj and Cj * Bi == Ci * Bj and Cj * Ai == Ci * Aj:
            return out + _solver_answer(
                "دو معادله یکی هستند (دو خط روی هم می‌افتند)؛ این دستگاه بین‌های‌های جواب دارد")
        return out + _solver_answer(
            "دو خط موازی‌اند و هیچ نقطهٔ مشترک ندارند؛ این دستگاه جواب ندارد")
    x = (C1 * B2 - C2 * B1) / det
    y = (A1 * C2 - A1 * 0 - A2 * C1) / det
    out += _block("قاعدهٔ کرامر: D_x و D_y",
                  f"D_x = {_w(_ft(C1))} \\times {_w(_ft(B2))} - {_w(_ft(C2))} \\times {_w(_ft(B1))} = {_ft(C1 * B2 - C2 * B1)}",
                  f"D_y = {_w(_ft(A1))} \\times {_w(_ft(C2))} - {_w(_ft(A2))} \\times {_w(_ft(C1))} = {_ft(A1 * C2 - A2 * C1)}")
    out += _block("x = D_x ÷ D و y = D_y ÷ D",
                  f"x = {_ft(x)},\\quad y = {_ft(y)}")
    out += _block("چک: جواب را در معادلهٔ اول بگذار",
                  f"{_w(_ft(A1))} \\times {_w(_ft(x))} + {_w(_ft(B1))} \\times {_w(_ft(y))} = {_ft(A1 * x + B1 * y)} \\;\\checkmark")
    return out + _block("جواب", f"x = {_ft(x)},\\quad y = {_ft(y)}")


def triangle_angles_html(a, b, c) -> str:
    """دو زاویهٔ داخلی معلوم → زاویهٔ سوم و زاویهٔ خارجی."""
    vals = [None if v in (None, "") else _coef(v, "زاویه") for v in (a, b, c)]
    known = [v for v in vals if v is not None]
    if len(known) != 2:
        raise ValueError("دقیقاً دو زاویه را وارد کن تا زاویهٔ سوم حساب شود.")
    if any(v <= 0 or v >= 180 for v in known):
        raise ValueError("هر زاویهٔ داخلی مثلث باید بزرگ‌تر از ۰ و کوچک‌تر از ۱۸۰ درجه باشد.")
    if known[0] + known[1] >= 180:
        raise ValueError("مجموع دو زاویه باید کمتر از ۱۸۰ درجه باشد؛ وگرنه مثلثی وجود ندارد.")
    third = 180 - known[0] - known[1]
    return "".join([
        _block("مجموع زوایای داخلی مثلث ۱۸۰ درجه است", f"{_ft(known[0])} + {_ft(known[1])} + x = 180"),
        _block("زاویهٔ سوم را حساب کن",
               f"x = 180 - ({_ft(known[0])} + {_ft(known[1])}) = {_ft(third)}"),
        _block("زاویهٔ خارجی در همان رأس، مکمل زاویهٔ داخلی و برابر جمع دو زاویهٔ دیگر است",
               f"180 - {_ft(third)} = {_ft(180 - third)} = {_ft(known[0])} + {_ft(known[1])}"),
        _block("جواب", f"x = {_ft(third)},\\quad \\text{ext} = {_ft(known[0] + known[1])}".replace("\\text{ext}", "e")),
    ])


def coordinate_point_html(shape, x, y) -> str:
    """تقارن نقطهٔ P(x, y): axis-x، axis-y، origin، yx (قرینه روی خط y = x)."""
    shape = str(shape or "").strip().lower()
    px, py = _coef(x, "x"), _coef(y, "y")
    point = f"P({_ft(px)},\\ {_ft(py)})"
    if shape in ("axis-x", "x-axis", "x"):
        result, fa = (px, -py), "قرینه نسبت به محور xها: طول x ثابت و طول y قرینه می‌شود"
    elif shape in ("axis-y", "y-axis", "y"):
        result, fa = (-px, py), "قرینه نسبت به محور yها: طول y ثابت و طول x قرینه می‌شود"
    elif shape == "origin":
        result, fa = (-px, -py), "قرینه نسبت به مبدأ: هر دو طول قرینه می‌شوند"
    elif shape in ("yx", "y=x", "y-equal-x", "diag"):
        result, fa = (py, px), "قرینه روی خط y = x: جای x و y عوض می‌شود"
    else:
        raise ValueError("نوع تقارن ناشناخته است.")
    return (_block(f"{fa} — نقطهٔ اصلی", point)
            + _block("نقطهٔ قرینه", f"P'({_ft(result[0])},\\ {_ft(result[1])})"))


_CONGRUENCE = {
    "sss": (True, "ض‌ض‌ض: سه ضلع برابر"),
    "sas": (True, "ض‌ز‌ض: دو ضلع برابر و زاویهٔ بین آن‌ها برابر"),
    "asa": (True, "ز‌ض‌ز: دو زاویه برابر و ضلع بین آن‌ها برابر"),
    "aas": (True, "ز‌ز‌ض: دو زاویه برابر و ضلعی روبه‌روی یکی از آن‌ها برابر"),
    "aaa": (False, "زا‌زا‌زا: سه زاویهٔ برابر فقط شکل را تضمین می‌کند، نه اندازه را"),
    "ssa": (False, "ض‌ض‌زا: دو ضلع و زاویهٔ روبه‌روی یکی از آن‌ها — حالت ابهام دارد"),
}


def congruence_triangles_html(case, p) -> str:
    key = str(case or "").strip().lower()
    if key not in _CONGRUENCE:
        raise ValueError("حالت هم‌نهشتی را انتخاب کن.")
    ok, label = _CONGRUENCE[key]
    if ok:
        return _solver_answer(f"با {label} دو مثلث هم‌نهشت‌اند ✓",
                              _html_m("\\triangle ABC \\cong \\triangle DEF"))
    reason = ("در زا‌زا‌زا دو مثلث می‌توانند اندازهٔ متفاوتی داشته باشند (فقط متشابه‌اند). "
              "اندازهٔ حداقل یک ضلع هم لازم است.") if key == "aaa" else \
             ("در ض‌ض‌زا زاویه بین دو ضلع نیست و دو مثلث متفاوت ساخته می‌شود؛ "
              "اگر زاویه بین دو ضلع برابر باشد (ض‌ز‌ض) هم‌نهشتی برقرار است.")
    return _solver_answer(f"{label}: برای هم‌نهشتی کافی نیست — {reason}")


def identities_html(a, shape="square") -> str:
    """اتحادها با مثال عددی (جملهٔ دوم b = 1) و قاعدهٔ کلی."""
    A = _coef(a, "عدد a")
    B = Fraction(1)
    shape = str(shape or "square").strip().lower()
    if shape == "square":
        rule = "(a + b)^2 = a^2 + 2ab + b^2"
        fa = "اتحاد مربع دوجمله‌ای"
    elif shape == "conjugate":
        rule = "(a - b)(a + b) = a^2 - b^2"
        fa = "اتحاد مزدوج"
    elif shape == "cube":
        rule = "(a + b)^3 = a^3 + 3a^2b + 3ab^2 + b^3"
        fa = "اتحاد مکعب دوجمله‌ای"
    elif shape in ("diff-squares", "diff", "difference"):
        rule = "a^2 - b^2 = (a - b)(a + b)"
        fa = "اتحاد تفاضل مربع‌ها"
    else:
        raise ValueError("نوع اتحاد ناشناخته است.")
    x = _ft(A)
    if shape == "square":
        ex = f"({x} + 1)^2 = {x}^2 + 2 \\times {x} + 1 = {_ft(A * A)} + {_ft(2 * A)} + 1 = {_ft((A + 1) ** 2)}"
    elif shape == "conjugate":
        ex = f"({x} - 1)({x} + 1) = {x}^2 - 1 = {_ft(A * A - 1)}"
    elif shape == "cube":
        ex = f"({x} + 1)^3 = {_ft((A + 1) ** 3)}"
    else:
        ex = f"{x}^2 - 1 = ({x} - 1)({x} + 1) = {_ft(A * A - 1)}"
    return (_block(f"{fa} — قاعدهٔ کلی", rule)
            + _block("مثال عددی با a و جملهٔ دوم ۱ (می‌توانی هر جمله‌ای را جای b بگذاری)", ex))


def rational_simplify_html(p_num, p_den, q_num, q_den, op="+") -> str:
    """دو عبارت گویا (کسر) با عمل + − × ÷ و ساده‌کردن نتیجه."""
    pn = _coef(p_num, "صورت کسر اول")
    pd = _coef(p_den, "مخرج کسر اول")
    qn = _coef(q_num, "صورت کسر دوم")
    qd = _coef(q_den, "مخرج کسر دوم")
    if pd == 0 or qd == 0:
        raise ZeroDivisionError("مخرج کسر نمی‌تواند صفر باشد.")
    op = {"×": "*", "÷": "/"}.get(str(op or "+").strip(), str(op or "+").strip())
    if op not in ("+", "-", "*", "/"):
        raise ValueError("عملگر نامعتبر است.")
    P, Q = pn / pd, qn / qd
    if op == "/":
        if qn == 0:
            raise ZeroDivisionError("تقسیم بر کسری با صورت صفر تعریف نمی‌شود.")
        value = P / Q
    else:
        value = {"+": P + Q, "-": P - Q, "*": P * Q}[op]
    sign = _OPS_TEX[op]
    out = _block("دو کسر و عمل را بنویس",
                 f"\\frac{{{_ft(pn)}}}{{{_ft(pd)}}} {sign} \\frac{{{_ft(qn)}}}{{{_ft(qd)}}}")
    if op in ("+", "-"):
        common = math.lcm(pd, qd)
        k1, k2 = common // pd, common // qd
        num = pn * k1 + (qn * k2 if op == "+" else -qn * k2)
        den = common
        fa = "مخرج مشترک (ک.م.م مخرج‌ها) پیدا کن و هر صورت را در عدد مناسب ضرب کن"
        mid = (f"\\frac{{{_ft(pn)} \\times {_w(_ft(k1))} {sign} {_ft(qn)} \\times {_w(_ft(k2))}}}{{{_ft(common)}}}"
               f" = \\frac{{{_ft(num)}}}{{{_ft(den)}}}")
    elif op == "*":
        num, den = pn * qn, pd * qd
        fa = "ضرب کسرها: صورت در صورت و مخرج در مخرج"
        mid = f"\\frac{{{_ft(pn)} \\times {_ft(qn)}}}{{{_ft(pd)} \\times {_ft(qd)}}} = \\frac{{{_ft(num)}}}{{{_ft(den)}}}"
    else:
        num, den = pn * qd, pd * qn
        fa = "تقسیم: ضرب در وارون کسر دوم"
        mid = f"\\frac{{{_ft(pn)} \\times {_ft(qd)}}}{{{_ft(pd)} \\times {_ft(qn)}}} = \\frac{{{_ft(num)}}}{{{_ft(den)}}}"
    out += _block(fa, mid)
    if den < 0:
        num, den = -num, -den
    g = math.gcd(abs(num), den)
    if g > 1:
        out += _block("کسر را ساده کن: صورت و مخرج را بر ب.م.مشان تقسیم کن",
                      f"\\frac{{{_ft(num)}}}{{{_ft(den)}}} = \\frac{{{_ft(num // g)}}}{{{_ft(den // g)}}}")
    return out + _block("جواب", _ft(value))


def line_slope_equation_html(shape, p) -> str:
    """slope: شیب و معادله از دو نقطه — parallel / perpendicular: شیب خط موازی یا عمود."""
    shape = str(shape or "slope").strip().lower()
    p = p if isinstance(p, dict) else {}

    def g(key):
        v = p.get(key)
        return None if v in (None, "") else v

    if shape == "slope":
        return linear_function_html(g("x1"), g("y1"), g("x2"), g("y2"))
    raw_m = g("m") if g("m") is not None else (g("slope") if g("slope") is not None else g("k"))
    if raw_m is None:
        raw_m = _line_from_points(g("x1"), g("y1"), g("x2"), g("y2"))[4]
    m = _coef(raw_m, "شیب خط")
    if shape == "parallel":
        return (_block("دو خط موازی شیب‌های برابر دارند", f"m_1 = m_2 = {_ft(m)}")
                + _block("معادلهٔ خط موازی (با هر عرض مبدأ b)", f"y = {_polytex([(m, 'x'), (Fraction(0), '')])} + b"))
    if shape == "perpendicular":
        if m == 0:
            return _solver_answer("خط با شیب صفر افقی است؛ خط عمود بر آن عمودی می‌شود و شیب ندارد (x ثابت است)")
        m2 = -1 / m
        return (_block("دو خط عمود: حاصل‌ضرب شیب‌ها برابر −۱ است", f"m_1 \\times m_2 = -1")
                + _block("شیب خط عمود", f"m_2 = \\frac{{-1}}{{{_w(_ft(m))}}} = {_ft(m2)}")
                + _block("معادلهٔ خط عمود (با هر عرض مبدأ b)", f"y = {_polytex([(m2, 'x'), (Fraction(0), '')])} + b"))
    raise ValueError("حالت ناشناخته است.")


# ═════════════════════结尾: نسخهٔ خالص و ترجیح بستهٔ اصلی ═════════════════════
_PURE = {name: globals()[name] for name in __all__}
if _REAL is not None:
    for _name in __all__:
        if hasattr(_REAL, _name):
            globals()[_name] = getattr(_REAL, _name)
