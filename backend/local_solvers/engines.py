"""راند ۳۸ — موتور حل الگوریتمی محلی (Local Algorithm Engine)
===============================================================
پارس متنِ آزاد سؤال و حل واقعی با الگوریتم — نه پاسخ hard-coded.

  ArithmeticEngine   → محاسبهٔ عبارت عددی، ب.م.م/ک.م.م، عوامل اول
  EquationEngine     → معادلهٔ خطی/درجهٔ دوم از متن آزاد
  GeometryEngine     → فیثاغورس از متن
  PercentEngine      → درصد و تناسب
  SequenceEngine     → الگو و دنباله (با استفاده از math_engineِ آزموده)
  ProofEngine        → اثبات‌های تعریف‌شده از بانک دانش (تعاملی در UI)

هر موتور فقط روی سؤال‌های قابل پردازش جواب می‌دهد؛ وگرنه None برمی‌گرداند
تا مسیر بعدی فالبک (بانک دانش / AI) فعال شود. خروجی همه: schema استاندارد.
"""
from __future__ import annotations

import ast
import math
import re
from fractions import Fraction

from backend.solver_analysis import normalize_text

from backend.local_solvers import engine_compat as _ME


# ═══ خروجی استاندارد — قرارداد مشترک AI و Local ═══

def build_result(grade: str, topic: str, topic_fa: str, question_type: str,
                 difficulty: str, answer: str, steps: list, explanation: str,
                 engine: str, hints: list | None = None,
                 common_mistakes: list | None = None,
                 confidence: float = 0.95) -> dict:
    return {
        "grade": grade,
        "topic": topic,
        "topicFa": topic_fa,
        "questionType": question_type,
        "difficulty": difficulty,
        "answer": answer,
        "steps": steps or [],
        "explanation": explanation or "",
        "hints": hints or [],
        "commonMistakes": common_mistakes or [],
        "source": "local_algorithm",
        "engine": engine,
        "confidence": confidence,
    }


# ═══ ابزارهای پایهٔ پارس ═══

_NUM_RE = re.compile(r"-?\d+(?:\.\d+)?")


def numbers_in(text: str) -> list[float]:
    return [float(m) for m in _NUM_RE.findall(text or "")]


def fa_num(x, prec: int = 6) -> str:
    """عدد → متن تمیز (بدون ۰ اضافه) — هرگز نماد علمی (1e+10) به دانش‌آموز نشان نده."""
    if isinstance(x, Fraction):
        if x.denominator == 1:
            return str(x.numerator)
        return f"{x.numerator}/{x.denominator}"
    if isinstance(x, bool):
        return str(int(x))
    if isinstance(x, int):
        return str(x)
    if isinstance(x, float):
        if x != x or x in (float("inf"), float("-inf")):
            return "—"
        if abs(x - round(x)) < 1e-9 and abs(x) < 1e15:
            return str(int(round(x)))
        # خیلی بزرگ/کوچک (نادر) — علمی؛ بقیه: اعشار معمولی با حذف صفرهای اضافه
        if x != 0 and (abs(x) >= 1e15 or abs(x) < 1e-6):
            return f"{x:.{prec}g}"
        s = f"{x:.{max(prec, 1)}f}".rstrip("0").rstrip(".")
        return s if s not in ("", "-", "-0") else "0"
    return str(x)


# ── ارزیاب امن عبارت عددی (بدون eval) ──
_TOKEN_RE = re.compile(r"\s*(?:(\d+\.\d+|\d+)|([+\-*/^()]))")

_PREC = {"+": 1, "-": 1, "*": 2, "/": 2, "^": 3, "u-": 3, "u+": 3}
# راند ۴۳: منفی یگانی با نشانگر «u-» (تقدم ۳ — سخت‌گیرانه‌تر از ‎+‎/‎−‎ دوتایی).
# قرارداد ریاضی: ‎−a^b = −(a^b)‎ یعنی توان قبل از علامت اعمال می‌شود؛
# پس «5*-2» → −۱۰، «2^-3» → ۰٫۱۲۵، «10--3» → ۱۳ (قبلاً همه غلط بود).


def _tokenize(expr: str):
    tokens, pos = [], 0
    while pos < len(expr):
        m = _TOKEN_RE.match(expr, pos)
        if not m:
            if expr[pos].isspace():
                pos += 1
                continue
            raise ValueError("کاراکتر نامعتبر در عبارت")
        if m.group(1):
            tokens.append(float(m.group(1)))
        else:
            tokens.append(m.group(2))
        pos = m.end()
    return tokens


def safe_eval_expr(expr: str) -> float:
    """ارزیابی امن + − × ÷ ^ و پرانتز — الگوریتم shunting-yard، بدون eval.
    راند ۴۳: منفی/مثبت یگانی با نشانگر u-/u+ و تقدم درست (‎5*-2=−10‎، ‎2^-3=0.125‎)."""
    tokens = _tokenize(expr.replace("×", "*").replace("÷", "/").replace("−", "-"))
    output, ops = [], []
    prev = None
    for tok in tokens:
        if isinstance(tok, float):
            output.append(tok)
        elif tok == "(":
            ops.append(tok)
        elif tok == ")":
            while ops and ops[-1] != "(":
                output.append(ops.pop())
            if not ops:
                raise ValueError("پرانتز باز نشده")
            ops.pop()
        else:
            # یگانی: بعد از هیچ/پرانتز باز/عملگر دیگر — نشانگر u- (نه 0−x)
            if tok in "+-" and prev in (None, "(", "+", "-", "*", "/", "^"):
                # تقدم ۳ مثل ^: هنگام پوشش، فقط عملگرهای سخت‌گیرانه‌تر بیرون می‌آیند (هیچ‌کدام)
                # هنگام پوشش عملگر بعدی: u- با تقدم ۳ رفتار می‌کند → ‎2^-3^2 = 2^(−9)‎
                ops.append("u-" if tok == "-" else "u+")
            else:
                while ops and ops[-1] != "(" and _PREC[ops[-1]] >= _PREC[tok] and tok != "^":
                    output.append(ops.pop())
                ops.append(tok)
        prev = tok
    while ops:
        if ops[-1] == "(":
            raise ValueError("پرانتز بسته نشده")
        output.append(ops.pop())

    stack: list = []
    for tok in output:
        if isinstance(tok, float):
            stack.append(tok)
        elif tok == "u-":
            if not stack:
                raise ValueError("عبارت ناقص")
            stack.append(-stack.pop())
        elif tok == "u+":
            if not stack:
                raise ValueError("عبارت ناقص")
        else:
            if len(stack) < 2:
                raise ValueError("عبارت ناقص")
            b, a = stack.pop(), stack.pop()
            if tok == "+":
                stack.append(a + b)
            elif tok == "-":
                stack.append(a - b)
            elif tok == "*":
                stack.append(a * b)
            elif tok == "/":
                if b == 0:
                    raise ValueError("تقسیم بر صفر")
                stack.append(a / b)
            elif tok == "^":
                stack.append(a ** b)
    if len(stack) != 1:
        raise ValueError("عبارت نامعتبر")
    return stack[0]


# ── پارس معادلهٔ خطی ax+b=cx+d (پارس‌گر بازگشتی کامل) ──
def _expand_side(side: str) -> tuple[float, float]:
    """یک طرف معادله → (ضریب x، عدد ثابت).

    راند ۴۳: پارس‌گر بازگشتی (نه split ساده) — پشتیبانی واقعی از:
    پرانتز تو در تو «3(x-2)»، ضریب مرکب «2*3x»، تقسیم عددی «x/2»،
    علامت تکراری «-x» و ضرب ضمنی «3(x+1)». عبارت x-دار در مقسوم‌علیه/ضرب
    دو عبارت x-دار → ValueError (فالبک امن به راهنما).
    نشان‌های فارسی «× ÷ −» هم پذیرفته می‌شوند."""
    side = side.replace(" ", "").replace("×", "*").replace("÷", "/").replace("−", "-")
    if not side:
        return 0.0, 0.0
    pos = 0
    n = len(side)

    def _peek():
        return side[pos] if pos < n else None

    def parse_expr():
        nonlocal pos
        cx, cc = parse_term()
        while _peek() in ("+", "-"):
            op = side[pos]
            pos += 1
            tx, tc = parse_term()
            if op == "+":
                cx, cc = cx + tx, cc + tc
            else:
                cx, cc = cx - tx, cc - tc
        return cx, cc

    def parse_term():
        nonlocal pos
        cx, cc = parse_factor()
        while _peek() in ("*", "/", "("):
            if _peek() == "(":
                # ضرب ضمنی: 3(x+1) یا x(x+2)
                fx, fc = parse_factor()
            else:
                op = side[pos]
                pos += 1
                fx, fc = parse_factor()
                if op == "/":
                    # تقسیم فقط بر عدد ثابت مجاز است
                    if abs(fx) > 1e-12:
                        raise ValueError("تقسیم بر عبارت x-دار پشتیبانی نمی‌شود")
                    if abs(fc) < 1e-12:
                        raise ValueError("تقسیم بر صفر")
                    cx, cc = cx / fc, cc / fc
                    continue
            # ضرب (ax+b)*(cx+d) → فقط وقتی حداقل یک طرف ثابت است ساده می‌شود
            if abs(cx) > 1e-12 and abs(fx) > 1e-12:
                raise ValueError("ضرب دو عبارت x-دار پشتیبانی نمی‌شود")
            ncx = fx * cc + cx * fc
            ncc = cc * fc
            cx, cc = ncx, ncc
        return cx, cc

    def parse_factor():
        nonlocal pos
        sign = 1.0
        while _peek() in ("+", "-"):
            if side[pos] == "-":
                sign = -sign
            pos += 1
        if _peek() == "(":
            pos += 1
            cx, cc = parse_expr()
            if _peek() != ")":
                raise ValueError("پرانتز بسته نشده")
            pos += 1
            return sign * cx, sign * cc
        m = re.match(r"\d+(?:\.\d+)?", side[pos:])
        if m:
            num = float(m.group(0))
            pos += len(m.group(0))
            if _peek() == "x":  # ضریب عددی چسبیده به x مثل 3x
                pos += 1
                return sign * num, 0.0
            return 0.0, sign * num
        if _peek() == "x":
            pos += 1
            return sign, 0.0
        raise ValueError("عبارت نامعتبر")

    cx, cc = parse_expr()
    if pos != n:
        raise ValueError("عبارت ناقص")
    return cx, cc


# ── پارس معادله با sympy (مسیر اصلی) + پارس‌گر دستی (پشتیبان بدون sympy) ──
# ورودی هرگز با eval اجرا نمی‌شود: فقط نویسه‌های مجاز ریاضی (عدد، x، پرانتز، عملگر)
# به sympy می‌رسد و ضرب ضمنی (2x، )( ، 2() پیش از پارس صریح می‌شود.
_EQ_CHARS = "0-9x×÷−+\\-*/^().\\s²"
_EQ_RE = re.compile(f"[{_EQ_CHARS}]+=[{_EQ_CHARS}]+")


def _equation_sides(text: str) -> tuple[str, str] | None:
    """بلندترین دنبالهٔ مجاز شامل «=» و x → (طرف چپ، طرف راست) یا None."""
    best = ""
    for m in _EQ_RE.finditer(text or ""):
        if len(m.group(0)) > len(best):
            best = m.group(0)
    if not best or "x" not in best:
        return None
    left, _, right = best.partition("=")
    if not left.strip() or not right.strip():
        return None
    return left, right


def _sympy_side(side: str):
    """یک طرف معادله (متن پاک‌سازی‌شده) → عبارت sympy در x؛ نامعتبر → ValueError."""
    import sympy as sp

    s = str(side).replace(" ", "").replace("×", "*").replace("÷", "/").replace("−", "-")
    s = s.replace("²", "^2").replace("**", "^")
    s = re.sub(r"(?<=\d)x", "*x", s)      # 2x → 2*x
    s = re.sub(r"\)\(", ")*(", s)          # (x-1)(x-2) → (x-1)*(x-2)
    s = re.sub(r"(?<=[\dx])\(", "*(", s)   # 2( یا x( → 2*( یا x*(
    s = re.sub(r"\)(?=x)", ")*x", s)       # )x → )*x
    s = s.replace("^", "**")
    # whitelist سخت: بعد از این مرحله فقط عدد، x، پرانتز و عملگر — هیچ نام/نویسهٔ دیگر
    if not s or not re.fullmatch(r"[0-9x+\-*/().]+", s):
        raise ValueError("عبارت نامعتبر")
    try:
        expr = sp.sympify(s, locals={"x": sp.Symbol("x")})
    except Exception as exc:
        raise ValueError("عبارت نامعتبر") from exc
    if not expr.free_symbols <= {sp.Symbol("x")}:
        raise ValueError("عبارت نامعتبر")
    return expr


def _poly_from_equation(text: str):
    """معادلهٔ متن → چندجمله‌ای sympy در x (بازشده) یا None (معادله نیست / نامعتبر)."""
    sides = _equation_sides(text)
    if not sides:
        return None
    try:
        import sympy as sp

        expr = sp.expand(_sympy_side(sides[0]) - _sympy_side(sides[1]))
        poly = sp.Poly(expr, sp.Symbol("x"))
    except (ValueError, ZeroDivisionError):
        return None
    except Exception:
        return None
    return poly


def parse_linear(text: str):
    """«2x+3=11» یا «3(x-2)=5x+1» یا «x/2 × 3 = 9» → (a, 0, c) به شکل ax=c یا None"""
    text = normalize_text(text)  # راند ۴۵: ارقام/ممیز/منفی فارسی همیشه نرمال
    poly = _poly_from_equation(text)
    if poly is not None and poly.degree() == 1:
        coeffs = poly.all_coeffs()  # [a, b] — constant()/coeff_monomial در sympy 1.14 خطا می‌دهند
        if coeffs[0] != 0:
            return float(coeffs[0]), 0.0, float(-coeffs[1])
    # پشتیبان: پارس‌گر دستی (محیط بدون sympy)
    m = re.search(r"([0-9x\-+*/().×÷−\s]+=[0-9x\-+*/().×÷−\s]+)", text)
    if not m or "x" not in m.group(1):
        return None
    left, _, right = m.group(1).partition("=")
    try:
        lx, lc = _expand_side(left)
        rx, rc = _expand_side(right)
    except (ValueError, ZeroDivisionError):
        return None
    a = lx - rx
    c = rc - lc  # ax = c
    if abs(a) < 1e-12:
        return None
    return a, 0.0, c


def _parse_quadratic_terms(text: str):
    """پشتیبان بدون sympy — پارس‌ترمی معادلهٔ درجهٔ دوم («x^2-5x+6=0»)."""
    m = re.search(r"([0-9x\^2\-+()\s.*]+=[0-9x\^2\-+()\s.*]+)", text)
    if not m or not re.search(r"x\^2|x²", m.group(1).replace("**", "^")):
        return None
    eq = m.group(1).replace("²", "^2").replace("**", "^").replace(" ", "")
    left, _, right = eq.partition("=")
    if not right:
        right = "0"

    def side_terms(side: str):
        side = side.replace("-", "+-")
        a = b = c = 0.0
        for term in side.split("+"):
            if not term:
                continue
            sign = -1.0 if term.startswith("-") else 1.0
            term = term.lstrip("+-")
            if not term:
                continue
            m2 = re.match(r"^(\d*\.?\d*)\*?x\^2$", term)
            m1 = re.match(r"^(\d*\.?\d*)\*?x$", term)
            if m2:
                coef = m2.group(1)
                a += sign * (float(coef) if coef not in ("", "+") else 1.0)
            elif m1:
                coef = m1.group(1)
                b += sign * (float(coef) if coef not in ("", "+") else 1.0)
            elif re.match(r"^\d+\.?\d*$", term):
                c += sign * float(term)
            else:
                return None
        return (a, b, c)

    L, R = side_terms(left), side_terms(right)
    if L is None or R is None:
        return None
    a, b, c = L[0] - R[0], L[1] - R[1], L[2] - R[2]
    if abs(a) < 1e-12:
        return None
    return a, b, c


def parse_quadratic(text: str):
    """«x^2-5x+6=0»، «(1/2)x^2+3x-4=2» یا «(x-1)(x-2)=0» → (a, b, c) یا None.
    مسیر اصلی: sympy روی متنِ پاک‌سازی‌شده (ضرایب کسری و شکل تجزیه‌شده)؛
    پشتیبان: پارس‌گر ترمی وقتی sympy در دسترس نیست."""
    poly = _poly_from_equation(normalize_text(text))
    if poly is not None and poly.degree() == 2:
        coeffs = poly.all_coeffs()  # [a, b, c] — coeff_monomial در sympy 1.14 خطا می‌دهد
        if coeffs[0] != 0:
            return (float(coeffs[0]), float(coeffs[1]), float(coeffs[2]))
    return _parse_quadratic_terms(text)


def factor_quadratic_text(a, b, c) -> str | None:
    """تجزیهٔ ax²+bx+c روی اعداد گویا → «(x − 1)(x − 2) = 0» یا None."""
    try:
        import sympy as sp

        x = sp.Symbol("x")
        expr = sp.expand(a * x ** 2 + b * x + c)
        fac = sp.factor_list(expr, x)
        factors = fac[1]
        # فقط دو عامل خطیِ مجزا (بدون عامل عددی، بدون ریشهٔ گنگ یا مضاعف)
        if fac[0] != 1 or len(factors) != 2 or any(degree != 1 for _f, degree in factors):
            return None
        parts = [str(f).replace("*", "").replace("-", "−") for f, _d in factors]
        return "(" + ")(".join(parts) + ") = 0"
    except Exception:
        return None


# ═══ موتورها ═══

class ArithmeticEngine:
    name = "arithmetic"

    @classmethod
    def try_solve(cls, text: str, profile: dict) -> dict | None:
        g = profile.get("grade") or ""
        text = normalize_text(text)  # راند ۴۳: دفاع — ارقام/ممیز فارسی همیشه نرمال
        nums = numbers_in(text)
        if _ME and ("ب.م.م" in text or "ب م م" in text) and nums:
            nums_int = [int(n) for n in nums if n == int(n)][:6]
            if len(nums_int) >= 2:
                val = _ME.gcd_list(nums_int)
                return build_result(
                    g, "gcd_lcm", "ب.م.م", "numeric", profile.get("difficulty") or "easy",
                    fa_num(val),
                    [f"عددها: {'، '.join(map(str, nums_int))}",
                     "هر عدد را به عوامل اول تجزیه کن.",
                     "عوامل مشترک را با کم‌ترین توان ضرب کن."],
                    "ب.م.م بزرگ‌ترین عددی است که همهٔ عددها بر آن بخش‌پذیرند.",
                    cls.name, hints=["تجزیه کن، بعد عوامل مشترک را بردار."],
                    common_mistakes=["جابه‌جا کردن ب.م.م و ک.م.م."],
                )
        if _ME and ("ک.م.م" in text or "ک م م" in text) and nums:
            nums_int = [int(n) for n in nums if n == int(n)][:6]
            if len(nums_int) >= 2:
                val = _ME.lcm_list(nums_int)
                return build_result(
                    g, "gcd_lcm", "ک.م.م", "numeric", profile.get("difficulty") or "easy",
                    fa_num(val),
                    [f"عددها: {'، '.join(map(str, nums_int))}",
                     "هر عدد را به عوامل اول تجزیه کن.",
                     "همهٔ عوامل را با بیش‌ترین توان ضرب کن."],
                    "ک.م.م کوچک‌ترین عددی است که بر همهٔ عددها بخش‌پذیر است.",
                    cls.name,
                )
        if _ME and ("عوامل اول" in text or "تجزیه" in text) and len(nums) >= 1:
            n = nums[0]
            if n >= 2 and n == int(n):
                factors = _ME.prime_factors(int(n))
                return build_result(
                    g, "primes", "عوامل اول", "numeric", profile.get("difficulty") or "easy",
                    " × ".join(map(str, factors)),
                    [f"عدد: {int(n)}",
                     "کوچک‌ترین اولِ تقسیم‌کننده را پیدا کن و تقسیم کن.",
                     "تکرار کن تا به ۱ برسی."],
                    "تجزیه به عوامل اول یعنی نوشتن عدد به شکل ضرب عددهای اول.",
                    cls.name,
                )
        # عبارت ریاضی خالص یا داخل متن («حاصل ۱۲×۱۲ چند است؟»)
        expr_like = re.fullmatch(r"[\d\s+\-*/^().×÷−]+", (text or "").strip())
        if expr_like and any(op in text for op in "+-*/^×÷") and any(c.isdigit() for c in text):
            try:
                val = safe_eval_expr(text)
            except ValueError:
                return None
            return build_result(
                g, "arithmetic", "محاسبهٔ عبارت", "numeric", profile.get("difficulty") or "easy",
                fa_num(val),
                ["ترتیب عملیات: پرانتز → توان → ضرب و تقسیم → جمع و تفریق.",
                 "گام‌به‌گام با ترتیب درست محاسبه کن."],
                "جواب با ترتیب درستِ عملیات محاسبه شد.",
                cls.name, confidence=0.99,
            )
        # عبارت داخل جملهٔ فارسی: طولانی‌ترین دنبالهٔ عدد/عملگر را بیرون بکش
        if any(op in text for op in "+-*/^×÷") and any(c.isdigit() for c in text):
            candidates = re.findall(r"[\d][\d\s+\-*/^().×÷−]*[\d)]", text)
            candidates = sorted(candidates, key=len, reverse=True)
            for cand in candidates[:3]:
                cand = cand.strip()
                if not any(op in cand for op in "+-*/^×÷"):
                    continue
                try:
                    val = safe_eval_expr(cand)
                except ValueError:
                    continue
                return build_result(
                    g, "arithmetic", "محاسبهٔ عبارت", "numeric", profile.get("difficulty") or "easy",
                    fa_num(val),
                    [f"عبارت: {cand}",
                     "ترتیب عملیات: پرانتز → توان → ضرب و تقسیم → جمع و تفریق.",
                     f"نتیجه: {fa_num(val)}"],
                    "عبارت ریاضی داخل سؤال با ترتیب درستِ عملیات محاسبه شد.",
                    cls.name, confidence=0.9,
                )
        return None


class EquationEngine:
    name = "equation"

    @classmethod
    def try_solve(cls, text: str, profile: dict) -> dict | None:
        g = profile.get("grade") or ""
        diff = profile.get("difficulty") or "easy"
        topic = profile.get("topic")
        text = normalize_text(text)  # راند ۴۳: دفاع — ارقام/ممیز فارسی همیشه نرمال
        # راند ۴۳ — گیت ضدنشت (دفاع عمقی، نه هاردکد):
        # ۱) حل درجهٔ دوم فقط وقتی مبحثِ شناسایی‌شده واقعاً equation_quadratic باشد.
        #    قبلاً «معادله x^2-5x+6=0» در پایهٔ ۷ با برچسب equation_linear
        #    حل‌شده و گام‌های Δ به دانش‌آموز هفتم تدریس می‌شد (نشت سرفصل).
        # ۲) بدون «=» این موتور معنا ندارد (مثلاً «ضلع مجهول» هندسی را حل نکن).
        if "=" not in text:
            return None
        q = parse_quadratic(text)
        if q:
            if topic != "equation_quadratic":
                return None
            a, b, c = q
            delta = b * b - 4 * a * c
            steps = [
                f"معادلهٔ استاندارد: {fa_num(a)}x² + {fa_num(b)}x + {fa_num(c)} = 0",
                f"مبیّن: Δ = b² − 4ac = ({fa_num(b)})² − 4×({fa_num(a)})×({fa_num(c)}) = {fa_num(delta)}",
            ]
            if delta < 0:
                return build_result(
                    g, "equation_quadratic", "معادلهٔ درجه دوم", "equation", diff,
                    "ریشهٔ حقیقی ندارد",
                    steps + ["چون Δ < 0 است، این معادله ریشهٔ حقیقی ندارد."],
                    "علامت مبیّن تعداد ریشه‌های حقیقی را می‌گوید.", cls.name)
            r1 = (-b + math.sqrt(delta)) / (2 * a)
            r2 = (-b - math.sqrt(delta)) / (2 * a)
            if abs(delta) < 1e-12:
                steps.append(f"Δ = 0 → یک ریشهٔ مضاعف: x = −b/(2a) = {fa_num(r1)}")
                ans = f"x = {fa_num(r1)} (مضاعف)"
            else:
                steps.append(
                    f"فرمول ریشه‌ها: x = (−b ± √Δ)/(2a) → x₁ = {fa_num(r1)} و x₂ = {fa_num(r2)}")
                factored = factor_quadratic_text(a, b, c)
                if factored:
                    # تجزیه — راه دوم (پایهٔ نهم): هر عامل را جدا صفر بگذار
                    steps.append(f"راه دیگر (تجزیه): {factored} → هر عامل را جدا صفر بگذار؛ همان ریشه‌ها به‌دست می‌آیند.")
                ans = f"x = {fa_num(r1)} یا x = {fa_num(r2)}"
            steps.append("چک: مجموع ریشه‌ها باید −b/a و حاصل‌ضربشان c/a باشد.")
            return build_result(
                g, "equation_quadratic", "معادلهٔ درجه دوم", "equation", diff,
                ans, steps,
                "با مبیّن حل شد — علامت Δ تعداد ریشه‌ها را می‌گوید.", cls.name)
        lin = parse_linear(text)
        if lin:
            a, _b, c = lin
            x = c / a
            steps = [
                f"معادله: {fa_num(a)}x = {fa_num(c)}",
                "جمله‌های ثابت را انتقال بده و جمله‌های x را جمع کن.",
                f"دو طرف را بر {fa_num(a)} تقسیم کن: x = {fa_num(c)} ÷ {fa_num(a)} = {fa_num(x)}",
                f"چک: {fa_num(a)} × {fa_num(x)} = {fa_num(a * x)} ✓",
            ]
            return build_result(
                g, "equation_linear", "معادلهٔ خطی", "equation", diff,
                f"x = {fa_num(x)}", steps,
                "قانون تعادل: هر عملی روی یک طرف، روی طرف دیگر هم انجام می‌شود.", cls.name)
        return None


class GeometryEngine:
    name = "geometry"

    @classmethod
    def try_solve(cls, text: str, profile: dict) -> dict | None:
        g = profile.get("grade") or ""
        diff = profile.get("difficulty") or "easy"
        text = normalize_text(text)  # راند ۴۳: دفاع — ارقام/ممیز فارسی همیشه نرمال
        nums = numbers_in(text)
        if not _ME or len(nums) < 2:
            return None
        if not ("وتر" in text or "فیثاغورس" in text or "قائم" in text):
            return None

        # راند ۴۳ — بازنویسی کامل: سؤال را «بخوان» نه اینکه همیشه وتر بساز.
        # باگ‌های قدیمی: «مساحت مثلث قائم‌الزاویه با ساق‌های ۳ و ۴» → جواب «۵» (وتر!)
        # می‌داد؛ «وتر ۱۰» نادیده گرفته می‌شد؛ مثلث ناممکن (وتر ۵، ضلع ۱۲) حل می‌شد.
        mh = re.search(r"وتر\s*(?:برابر\s*)?(\d+(?:\.\d+)?)", text)
        hyp = float(mh.group(1)) if mh else None
        legs = [n for n in nums if n > 0 and (hyp is None or abs(n - hyp) > 1e-9)]
        wants_area = "مساحت" in text
        wants_perim = "محیط" in text

        if (wants_area or wants_perim):
            a = b = None
            if len(legs) >= 2:
                a, b = legs[0], legs[1]
            elif hyp and len(legs) == 1 and hyp > legs[0]:
                a = legs[0]
                b = _ME.pythagorean_b(a, hyp)
            if a is None or b is None or a <= 0 or b <= 0:
                return None
            c = _ME.pythagorean_c(a, b)
            if wants_area:
                val = a * b / 2.0
                return build_result(
                    g, "geometry_area", "مساحت مثلث قائم‌الزاویه", "geometry", diff,
                    fa_num(val),
                    [f"دو ضلع قائمه: a = {fa_num(a)} و b = {fa_num(b)}",
                     "در مثلث قائم‌الزاویه، دو ضلع قائمه نقش قاعده و ارتفاع را دارند.",
                     f"مساحت = (قاعده × ارتفاع) ÷ ۲ = ({fa_num(a)} × {fa_num(b)}) ÷ ۲ = {fa_num(val)}"],
                    "مساحت مثلث = نصف ضرب قاعده در ارتفاع؛ برای مثلث قائم‌الزاویه دو ضلع قائمه‌اند.",
                    cls.name,
                    common_mistakes=["استفادهٔ اشتباه از فرمول فیثاغورس برای مساحت."])
            val = a + b + c
            return build_result(
                g, "geometry_area", "محیط مثلث قائم‌الزاویه", "geometry", diff,
                fa_num(val),
                [f"دو ضلع قائمه: a = {fa_num(a)} و b = {fa_num(b)}",
                 f"وتر با فیثاغورس: c = √({fa_num(a * a)} + {fa_num(b * b)}) = {fa_num(c)}",
                 f"محیط = a + b + c = {fa_num(a)} + {fa_num(b)} + {fa_num(c)} = {fa_num(val)}"],
                "محیط مجموع طول هر سه ضلع است؛ وتر را با فیثاغورس پیدا کن.", cls.name)

        if hyp is not None:
            # وتر داده‌شده — ضلع مجهول از c² − a²
            if not legs:
                return None
            s = max(legs)
            if hyp <= s:
                # مثلث ناممکن (وتر از ضلع کوچک‌تر) — هرگز نقش‌ها را عوض نکن
                return None
            val = _ME.pythagorean_b(s, hyp)
            return build_result(
                g, "pythagoras", "فیثاغورس — ضلع مجهول", "geometry", diff,
                fa_num(val),
                [f"وتر c = {fa_num(hyp)} و یک ضلع a = {fa_num(s)}",
                 "قضیه: a² + b² = c² → b² = c² − a²",
                 f"b = √({fa_num(hyp * hyp)} − {fa_num(s * s)}) = {fa_num(val)}"],
                "در مثلث قائم‌الزاویه، مربع وتر برابر مجموع مربع‌های دو قائمه است.", cls.name)

        a, b = legs[0], legs[1]
        if a <= 0 or b <= 0:
            return None
        val = _ME.pythagorean_c(a, b)
        return build_result(
            g, "pythagoras", "فیثاغورس — وتر", "geometry", diff,
            fa_num(val),
            [f"دو ضلع قائمه: a = {fa_num(a)} و b = {fa_num(b)}",
             "قضیهٔ فیثاغورس: c² = a² + b²",
             f"c = √({fa_num(a * a)} + {fa_num(b * b)}) = {fa_num(val)}"],
            "وتر روبه‌روی زاویهٔ قائمه، بلندترین ضلع است.", cls.name,
            common_mistakes=["جمع به جای مربع کردن.", "بردن ضلع کوچک به جای وتر."])


_DEC_WORDS = r"(?:تخفیف|کاهش|کمایش|ارزان|ضرر|زیان)"
_INC_WORDS = r"(?:افزایش|سود|گرانی|گران)"
_WND = 45  # پنجرهٔ جست‌وجوی کلیدواژه و عددِ پایه دورِ «N درصد»


def _base_after(seg: str):
    """اولین عددِ ساده بعد از کلیدواژه (نه خودِ درصد)."""
    m = re.search(r"(\d+(?:\.\d+)?)(?!\s*(?:درصد|٪|%))", seg)
    return float(m.group(1)) if m else None


def _base_before(seg: str):
    """آخرین عددِ قبل از «N درصد» که خودش درصد نیست (مثل ۵۰۰ در «۵۰۰ با ۲۰ درصد تخفیف»)."""
    nums = re.findall(r"(\d+(?:\.\d+)?)(?!\s*(?:درصد|٪|%))", seg)
    return float(nums[-1]) if nums else None


class PercentEngine:
    name = "percent"

    @classmethod
    def try_solve(cls, text: str, profile: dict) -> dict | None:
        g = profile.get("grade") or ""
        diff = profile.get("difficulty") or "easy"
        text = normalize_text(text)  # راند ۴۳: دفاع — ممیز فارسی «٫» و ارقام فارسی نرمال
        nums = numbers_in(text)

        # ۱) درصد تغییر: «درصد تغییر از ۲۰۰ به ۲۴۰» / «از ۲۰۰ به ۲۴۰ چند درصد افزایش یافت؟»
        mchg = re.search(
            r"(\d+(?:\.\d+)?)\D{1,24}?(?:به|تا)\s*(\d+(?:\.\d+)?)", text)
        wants_change = bool(re.search(r"درصد\s*(?:تغییر|افزایش|کاهش)", text)) or (
            "چند درصد" in text and re.search(r"افزایش|کاهش|تغییر", text) and mchg)
        if wants_change and mchg:
            a, b = float(mchg.group(1)), float(mchg.group(2))
            if a:
                pct = (b - a) / a * 100.0
                kind = "افزایش" if pct > 0 else ("کاهش" if pct < 0 else "تغییر")
                steps = [
                    f"مقدار اولیه: {fa_num(a)} و مقدار جدید: {fa_num(b)}",
                    f"مقدار تغییر: {fa_num(b)} − {fa_num(a)} = {fa_num(b - a)}",
                    f"درصد تغییر = (تغییر ÷ مقدار اولیه) × ۱۰۰ = {fa_num((b - a) / a)} × ۱۰۰ = {fa_num(abs(pct))}٪",
                ]
                return build_result(
                    g, "percent", "درصد تغییر", "numeric", diff,
                    f"{fa_num(abs(pct))}٪ {kind}", steps,
                    "درصد تغییر را نسبت به مقدار اولیه می‌سنجیم، نه نسبت به مقدار جدید.", cls.name,
                    common_mistakes=["تقسیم تغییر بر مقدار جدید به‌جای مقدار اولیه."])

        # ۲) تخفیف/افزایش (قیمت نهایی) و «N درصد از M» (بخش) — عددِ پایه با موقعیت
        #    پیدا می‌شود، نه با مقایسهٔ مقدار (باگ قدیمی: عددی برابر با خودِ درصد حذف می‌شد)
        for m in re.finditer(r"(\d+(?:\.\d+)?)\s*(?:درصد|٪|%)", text):
            p = float(m.group(1))
            after = text[m.end():m.end() + _WND]
            before = text[max(0, m.start() - _WND):m.start()]
            kw_a = re.search(_DEC_WORDS + "|" + _INC_WORDS, after)
            kw_b = re.search(_DEC_WORDS + "|" + _INC_WORDS, before)
            kw = kw_a or kw_b
            base = None
            if kw is not None:
                base = _base_after(after[kw_a.end():]) if kw is kw_a else _base_before(before[:kw_b.start()])
                if base is None:
                    base = _base_before(before)
            dec = bool(kw and re.match(_DEC_WORDS, kw.group(0)))
            inc = bool(kw and re.match(_INC_WORDS, kw.group(0)))
            if base is not None and (dec or inc):
                change = p / 100.0 * base
                final = base - change if dec else base + change
                word = "تخفیف" if dec else "افزایش"
                steps = [
                    f"مقدار اولیه: {fa_num(base)}",
                    f"مقدار {word}: {fa_num(p)}٪ از {fa_num(base)} = {fa_num(p / 100)} × {fa_num(base)} = {fa_num(change)}",
                    f"مقدار نهایی: {fa_num(base)} {'−' if dec else '+'} {fa_num(change)} = {fa_num(final)}",
                ]
                return build_result(
                    g, "percent", f"درصد {word}", "numeric", diff,
                    fa_num(final), steps,
                    f"خواستهٔ سؤال مقدار نهایی است؛ مقدار {word} ({fa_num(change)}) فقط یک گام میانی است.",
                    cls.name,
                    hints=[f"اول {fa_num(p)}٪ را به کسر/اعشار تبدیل کن.",
                           f"مقدار {word} را حساب کن، بعد آن را از مقدار اولیه {'کم ' if dec else 'جمع '}کن."],
                    common_mistakes=[f"نوشتن مقدار {word} به‌جای مقدار نهایی.",
                                     "تفریق درصد از عدد به‌جای گرفتن درصدِ عدد (۵۰۰ − ۲۰ غلط است)."])
            if not kw:
                base = _base_after(after)
                if base is not None:
                    val = p / 100.0 * base
                    return build_result(
                        g, "percent", "درصد یک مقدار", "numeric", diff,
                        fa_num(val),
                        [f"درصد را به اعشار تبدیل کن: {fa_num(p)}٪ = {fa_num(p / 100)}",
                         f"در مقدار ضرب کن: {fa_num(p / 100)} × {fa_num(base)} = {fa_num(val)}"],
                        "درصد یعنی تقسیم بر ۱۰۰ و سپس ضرب در مقدار.", cls.name)

        # ۳) درصد معکوس: «۸۰ از ۲۰۰ چند درصد است؟»
        if "چند درصد" in text and len(nums) >= 2:
            a, b = nums[0], nums[1]
            if b:
                val = a / b * 100.0
                return build_result(
                    g, "percent", "درصد معکوس", "numeric", diff,
                    fa_num(val),
                    [f"کسر بساز: {fa_num(a)} از {fa_num(b)} یعنی {fa_num(a)} ÷ {fa_num(b)}",
                     f"در ۱۰۰ ضرب کن: {fa_num(a / b)} × ۱۰۰ = {fa_num(val)}٪"],
                    "برای پیدا کردن درصد، سهم را بر کل تقسیم و در ۱۰۰ ضرب کن.", cls.name,
                    common_mistakes=["تقسیم کل بر سهم به‌جای سهم بر کل."])
        return None


class SequenceEngine:
    name = "sequence"

    @classmethod
    def try_solve(cls, text: str, profile: dict) -> dict | None:
        if not _ME:
            return None
        g = profile.get("grade") or ""
        m = re.search(r"(\d+(?:\s*(?:،|,|;)\s*\d+)+)", text)
        if not m:
            return None
        try:
            info = _ME.sequence_analyze(m.group(1))
        except Exception:
            return None
        if info.get("kind") not in ("arithmetic", "geometric"):
            return None
        if info["kind"] == "arithmetic":
            plain = ("دنبالهٔ حسابی است؛ جملهٔ اول = %s و قدر نسبت = %s؛ جملهٔ بعدی = %s"
                     % (info["a1"], info["d"], info["next"]))
        else:
            plain = ("دنبالهٔ هندسی است؛ جملهٔ اول = %s و قدر نسبت = %s؛ جملهٔ بعدی = %s"
                     % (info["a1"], info["r"], info["next"]))
        plain = re.sub(r"\s+", " ", plain).strip()
        return build_result(
            g, "sequence", "الگو و دنباله", "pattern", profile.get("difficulty") or "easy",
            plain[:180],
            ["اختلاف یا نسبت جمله‌های متوالی را حساب کن.",
             "ثابت بودن قانون را روی چند جمله چک کن.",
             "جملهٔ بعدی یا عمومی را با همان قانون بساز."],
            "دنباله‌ها با قانون ثابت بین جمله‌ها ساخته می‌شوند.", cls.name, confidence=0.85)


class ProofEngine:
    name = "proof"
    """اثبات‌های تعریف‌شده — از بانک دانش per-grade (تعاملی در UI)."""

    @classmethod
    def try_solve(cls, text: str, profile: dict, knowledge_entry: dict | None) -> dict | None:
        if not knowledge_entry or profile.get("questionType") != "proof":
            return None
        return {
            "grade": profile.get("grade"),
            "topic": knowledge_entry.get("topic"),
            "topicFa": "اثبات و استدلال",
            "questionType": "proof",
            "difficulty": knowledge_entry.get("difficulty") or "hard",
            "answer": knowledge_entry.get("answer") or "",
            "steps": knowledge_entry.get("steps") or [],
            "explanation": knowledge_entry.get("explanation") or "",
            "hints": knowledge_entry.get("hints") or [],
            "commonMistakes": knowledge_entry.get("commonMistakes") or [],
            "source": "local_database",
            "engine": cls.name,
            "confidence": 0.8,
        }


# ═══ Grade Solvers — فقط پیکربندی، بدون تکرار کد ═══

_ENGINE_BY_TOPIC = {
    "gcd_lcm": ArithmeticEngine,
    "primes": ArithmeticEngine,
    "arithmetic": ArithmeticEngine,
    "integer_ops": ArithmeticEngine,
    "equation_linear": EquationEngine,
    "equation_quadratic": EquationEngine,
    "pythagoras": GeometryEngine,
    "geometry_area": GeometryEngine,
    "percent": PercentEngine,
    "proportion": PercentEngine,
    "sequence": SequenceEngine,
}


class GradeSolver:
    """پایهٔ مشترک — هر پایه فقط فهرست موتورهای مجاز خودش را دارد.
    هیچ فالبک بین پایه‌ای وجود ندارد: مبحثی که در CAPABILITIES پایه نیست
    اصلاً به موتور داده نمی‌شود."""
    GRADE: str = ""
    CAPABILITIES: frozenset = frozenset()

    @classmethod
    def solve(cls, profile: dict, knowledge_entry: dict | None = None) -> dict | None:
        text = profile.get("text") or ""
        topic = profile.get("topic")
        if profile.get("questionType") == "proof":
            res = ProofEngine.try_solve(text, profile, knowledge_entry)
            if res:
                return res
        engine = _ENGINE_BY_TOPIC.get(topic or "")
        if engine is None:
            return None
        # گیت سخت: مبحث باید در قابلیت‌های همین پایه باشد
        if engine.name not in cls.CAPABILITIES:
            return None
        try:
            return engine.try_solve(text, profile)
        except (ValueError, ZeroDivisionError, OverflowError):
            return None


class Grade7Solver(GradeSolver):
    """پایهٔ هفتم — فقط سرفصل هفتم: صحیح‌ها، کسر، تناسب، درصد، الگو، آمار."""
    GRADE = "7"
    CAPABILITIES = frozenset({
        "arithmetic", "equation", "percent", "sequence",
    })


class Grade8Solver(GradeSolver):
    """پایهٔ هشتم — سرفصل هشتم: فیثاغورس، معادلات، اتحاد، توان/ریشه، بردار، دایره."""
    GRADE = "8"
    CAPABILITIES = frozenset({
        "arithmetic", "equation", "geometry", "percent", "sequence",
    })


class Grade9Solver(GradeSolver):
    """پایهٔ نهم — سرفصل نهم: خط و تابع، سیستم، تشابه، ریشه، حجم، اثبات."""
    GRADE = "9"
    CAPABILITIES = frozenset({
        "arithmetic", "equation", "geometry", "percent", "sequence",
    })


_SOLVERS = {"7": Grade7Solver, "8": Grade8Solver, "9": Grade9Solver}


def get_solver(grade):
    """حل‌گر پایه — پایهٔ نامعتبر ValueError می‌دهد (هرگز حل‌گر پایهٔ دیگر!)."""
    from backend.grade_policy import normalize_grade
    g = normalize_grade(grade)
    if g is None:
        raise ValueError("پایهٔ نامعتبر — فقط پایه‌های ۷، ۸ و ۹")
    return _SOLVERS[g]


_FA_TO_EN = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩٫×÷−", "01234567890123456789.*/-")


def _eval_fraction_ast(node: ast.AST) -> Fraction:
    if isinstance(node, ast.Expression):
        return _eval_fraction_ast(node.body)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return Fraction(str(node.value))
    if isinstance(node, ast.UnaryOp):
        val = _eval_fraction_ast(node.operand)
        if isinstance(node.op, ast.USub):
            return -val
        if isinstance(node.op, ast.UAdd):
            return val
    if isinstance(node, ast.BinOp):
        left = _eval_fraction_ast(node.left)
        right = _eval_fraction_ast(node.right)
        if isinstance(node.op, ast.Pow):
            # توان: فقط عدد صحیح (مثبت یا منفی) با قدر مطلق کوچک — 2^10، 2^-3
            if right.denominator != 1 or abs(right) > 10000:
                raise ValueError("توان نامعتبر")
            if left == 0 and right < 0:
                raise ZeroDivisionError("تقسیم بر صفر")
            return left ** int(right)
        if isinstance(node.op, ast.Add):
            return left + right
        if isinstance(node.op, ast.Sub):
            return left - right
        if isinstance(node.op, ast.Mult):
            return left * right
        if isinstance(node.op, ast.Div):
            if right == 0:
                raise ZeroDivisionError("تقسیم بر صفر")
            return left / right
    raise ValueError("عبارت نامعتبر")


def _solve_persian_word_math(raw_text: str, grade: str) -> dict | None:
    """حل دقیق عبارت‌های عددی، کسری و درصدی با ارقام و کلمات فارسی (بدون نیاز به AI)."""
    txt = str(raw_text or "").replace("٬", "").strip().translate(_FA_TO_EN)
    if not txt:
        return None
    # حذف عبارات دستوری رایج در ابتدا/انتها
    expr = re.sub(r"^(?:حاصل|مقدار|جواب|محاسبه\s*کن|حساب\s*کن)\s*", "", txt)
    expr = re.sub(r"[؟?＝=]+\s*$", "", expr).strip()
    # تبدیل درصد — بخش: «25 درصدِ 80» یا «25% از 80»
    expr = re.sub(
        r"(\d+(?:\.\d+)?)\s*(?:درصدِ?|%|٪)\s*(?:از|ِ)?\s*(\d+(?:\.\d+)?)",
        r"((\1/100)*\2)",
        expr,
    )
    # درصد کاهش/افزایش — مقدار نهایی: «۲۰ درصد تخفیف روی ۵۰۰»، «۵۰۰ با ۱۰ درصد سود»
    _dec = r"(?:تخفیف|کاهش|کمایش|ضرر|زیان)"
    _inc = r"(?:افزایش|سود|گرانی)"
    expr, n_dec = re.subn(
        rf"(\d+(?:\.\d+)?)\s*(?:درصد|٪|%)\s*{_dec}\s*(?:روی|بر|در|از)?\s*(\d+(?:\.\d+)?)",
        r"((1-\1/100)*\2)", expr)
    expr, n_inc = re.subn(
        rf"(\d+(?:\.\d+)?)\s*(?:درصد|٪|%)\s*{_inc}\s*(?:روی|بر|در|از)?\s*(\d+(?:\.\d+)?)",
        r"((1+\1/100)*\2)", expr)
    if not (n_dec or n_inc):
        # ترتیب برعکس: «۵۰۰ تومانی با ۲۰ درصد تخفیف» / «با ۱۵٪ سود»
        expr, n_dec = re.subn(
            rf"(\d+(?:\.\d+)?)\s*(?:تومانی|ریالی|تومان|ریال)?\s*با\s*(\d+(?:\.\d+)?)\s*(?:درصد|٪|%)\s*{_dec}",
            r"((1-\2/100)*\1)", expr)
        expr, n_inc = re.subn(
            rf"(\d+(?:\.\d+)?)\s*(?:تومانی|ریالی|تومان|ریال)?\s*با\s*(\d+(?:\.\d+)?)\s*(?:درصد|٪|%)\s*{_inc}",
            r"((1+\2/100)*\1)", expr)
    if n_dec or n_inc:
        # واژه‌های باقی‌ماندهٔ همین الگو را پاک کن تا عبارت عددی خالص بماند
        expr = re.sub(r"^(?:قیمت|مبلغ|عدد|مقدار)\s*", "", expr)
        expr = re.sub(r"\s*(?:قیمت\s+نهایی|چقدر\s+می[\s‌]*شود|چند\s+است|چقدر\s+است)\s*[؟?]*\s*$", "", expr)
        # راند ۴۵: هر واژهٔ فارسیِ باقی‌مانده (شامل نیم‌فاصلهٔ U+200C) را کنار بگذار —
        # فقط بلندترین زیررشتهٔ کاملاً ریاضی را نگه دار
        _m = re.search(r"[0-9+\-*/().\s]+", expr)
        if _m and _m.group(0).strip():
            expr = _m.group(0).strip()
    percent_note = (n_dec or n_inc) > 0
    # توان با نشان ^ (-caret) → ** (نماد توان در پایتون)
    expr = re.sub(r"\s*\^\s*", "**", expr)
    # «۲ به توان ۱۰» → 2 ** 10
    expr = re.sub(r"\s*به\s+توان\s*", " ** ", expr)
    # تبدیل عملگرهای فارسی
    expr = re.sub(r"(?:به\s+علاوهٔ?|به\s+اضافهٔ?|بعلاوهٔ?|جمع\s+با)", " + ", expr)
    expr = re.sub(r"(?:منهای|منها)", " - ", expr)
    expr = re.sub(r"(?:ضربدر|ضرب\s+در)", " * ", expr)
    expr = re.sub(r"(?:تقسیم\s+بر|تقسیم)", " / ", expr)
    expr = re.sub(r"\b(?:را\s+محاسبه\s+کن|را\s+حساب\s+کن|چند\s+می[‌ ]?شود|چقدر\s+است|کدام\s+است)\b", "", expr)
    expr = re.sub(r"\s+", " ", expr).strip()
    # فقط اگر عبارت شامل عملگر باشد و تمام کاراکترها ریاضی باشند
    if not re.search(r"[+\-*/]", expr):
        return None
    if not re.fullmatch(r"[0-9+\-*/().\s]+", expr):
        return None
    try:
        tree = ast.parse(expr, mode="eval")
        val = _eval_fraction_ast(tree)
    except Exception:
        return None

    if val.denominator == 1:
        ans_str = str(val.numerator)
        detail = f"{expr} = {ans_str}"
    else:
        dec = round(float(val), 4)
        ans_str = f"{val.numerator}/{val.denominator}"
        detail = f"{expr} = {ans_str} (≈ {dec})"

    steps = [
        f"تبدیل عبارت به فرم ریاضی: `{expr}`",
        f"محاسبهٔ دقیق با رعایت اولویت عملگرها و کسرها: `{detail}`",
    ]
    if percent_note:
        steps.insert(0, "درصد کاهش/افزایش یعنی مقدار نهایی = مقدار اولیه × (۱ ∓ درصد ÷ ۱۰۰).")
    return {
        "ok": True,
        "grade": grade,
        "topic": "arithmetic",
        "topicFa": "محاسبات عددی و کسری",
        "questionType": "compute",
        "difficulty": "ساده",
        "answer": ans_str,
        "steps": steps,
        "explanation": f"پاسخ دقیق عبارت برابر با **{ans_str}** است.",
        "hints": ["ابتدا پرانتزها، سپس ضرب و تقسیم و در نهایت جمع و تفریق را انجام دهید."],
        "commonMistakes": [],
        "source": "local_algorithm",
        "mode": "local_algorithm",
        "engine": "persian_word_math",
        "confidence": 0.98,
    }


def solve_locally(profile: dict, knowledge_entry: dict | None = None) -> dict | None:
    """ورودی اصلی موتور محلی: پروفایل سؤال → نتیجهٔ استاندارد یا None."""
    grade = profile.get("grade")
    if grade is None:
        return None
    quick = _solve_persian_word_math(profile.get("text") or "", str(grade))
    if quick:
        return quick
    solver = get_solver(grade)
    return solver.solve(profile, knowledge_entry)
