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
    s = re.sub(r"\)(?=x)", ")*", s)        # )x → )*x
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


_WORD_EQ_MULTI = {
    "دو برابر": "2*", "دوبرابر": "2*",
    "سه برابر": "3*", "سه‌برابر": "3*",
    "چهار برابر": "4*", "چهاربرابر": "4*",
    "پنج برابر": "5*", "پنج‌برابر": "5*",
    "نصف": "(1/2)*", "یک دوم": "(1/2)*",
    "ثلث": "(1/3)*", "یک سوم": "(1/3)*",
    "ربع": "(1/4)*", "یک چهارم": "(1/4)*",
}


def _persian_word_equation_to_algebra(raw_text: str) -> str | None:
    """تبدیل معادلهٔ کلامی فارسی به معادلهٔ جبری مثل 2*x + 3 = 11."""
    t = normalize_text(raw_text)
    if not re.search(r"(?:عددی|یک\s+عدد|آن\s+عدد|نصفش|برابرش)", t):
        return None
    if not re.search(r"(?:برابر|مساوی|شود|شده\s+است)", t):
        return None
    s = _replace_persian_num_words(t)
    s = re.sub(r"^(?:اگر|فرض\s+کنید|فرض\s+کن)\s+", "", s)
    # جداکردن سؤال پایانی مثل «، آن عدد چیست؟»
    s = re.split(r"[،,;؛]?\s*(?:آن\s+عدد|عدد\s+اصلی|مقدار\s+عدد|عدد\s+مورد\s+نظر)?\s*(?:چند\s+است|چیست|کدام\s+است)", s)[0].strip()
    s = re.sub(r"\s+(?:شود|می‌شود|میشود|شده\s+است|است)\s*$", "", s).strip()

    # کلمات منفی قبل از عدد
    s = re.sub(r"منفی\s+(\d+(?:\.\d+)?)", r"-\1", s)
    # «عددی که نصفش ...» → «نصفش ...» (تا دو بار x تولید نشود)
    s = re.sub(r"عددی\s+که\s+", "", s)
    # ترکیب‌های ضریبِ x (اعداد حروفی قبلاً به رقم تبدیل شده‌اند)
    s = re.sub(r"(\d+(?:\.\d+)?)\s*برابرِ?\s*عددی", r" \1*x ", s)
    s = re.sub(r"(\d+(?:\.\d+)?)\s*برابرش", r" \1*x ", s)
    for kw, prefix in (
        ("نصفِ? عددی", "(1/2)*x"), ("نصفش", "(1/2)*x"),
        ("ثلثِ? عددی", "(1/3)*x"), ("ثلثش", "(1/3)*x"),
        ("ربعِ? عددی", "(1/4)*x"), ("ربعش", "(1/4)*x"),
        ("یک عدد", "x"), ("عددی", "x"),
    ):
        s = re.sub(kw, f" {prefix} ", s)
    # کسر کلامی ساده قبل از x یا عملگر
    s = _replace_persian_fractions(s)
    # عملگرهای فارسی
    s = re.sub(r"(?:به\s+علاوهٔ?|به\s+اضافهٔ?|بعلاوهٔ?|جمع\s+با)", " + ", s)
    s = re.sub(r"(?:منهای|منها|کم\s+کنیم)", " - ", s)
    s = re.sub(r"(?:ضربدر|ضرب\s+در)", " * ", s)
    s = re.sub(r"(?:تقسیم\s+بر|تقسیم)", " / ", s)
    # علامت مساوی
    s = re.sub(r"\s+(?:برابر\s+است\s+با|برابر\s+با|مساوی\s+است\s+با|مساوی\s+با|برابرِ?|مساویِ?|می‌شود|میشود|شود)\s+", " = ", s)
    # حذف حروف ربط باقی‌مانده مثل «با» یا «را» یا «جمع شده و حاصل»
    s = re.sub(r"\s*(?:جمع\s+شده\s+و\s+حاصل|حاصل\s+آن|حاصل)\s*", " = " if "=" not in s else " ", s)
    s = re.sub(r"\b(?:با|را|و|که|از)\b", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    if s.count("=") == 1 and "x" in s and re.fullmatch(r"[0-9x+\-*/().=\s]+", s):
        return s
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
        # ۲) اگر «=» نبود، فقط معادلهٔ کلامی فارسیِ معتبر به معادلهٔ جبری تبدیل شود.
        if "=" not in text:
            word_eq = _persian_word_equation_to_algebra(text)
            if not word_eq:
                return None
            text = word_eq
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


_POLYGON_SIDES = {
    "مثلث": 3, "سه ضلعی": 3, "سه‌ضلعی": 3,
    "چهارضلعی": 4, "چهار ضلعی": 4,
    "پنج ضلعی": 5, "پنج‌ضلعی": 5,
    "شش ضلعی": 6, "شش‌ضلعی": 6,
    "هفت ضلعی": 7, "هفت‌ضلعی": 7,
    "هشت ضلعی": 8, "هشت‌ضلعی": 8,
    "نه ضلعی": 9, "نه‌ضلعی": 9,
    "ده ضلعی": 10, "ده‌ضلعی": 10,
    "دوازده ضلعی": 12, "دوازده‌ضلعی": 12,
}


class GeometryEngine:
    name = "geometry"

    @classmethod
    def _try_general_geometry(cls, text: str, g: str, diff: str) -> dict | None:
        nums = numbers_in(text)

        # ۱) زاویهٔ متمم و مکمل (هفتم تا نهم)
        if ("متمم" in text or "مکمل" in text) and nums:
            ang = nums[0]
            if "متمم" in text and 0 <= ang <= 90:
                comp = 90 - ang
                return build_result(
                    g, "geometry_angle", "زاویهٔ متمم", "geometry", diff,
                    f"{fa_num(comp)} درجه",
                    [f"مجموع دو زاویهٔ متمم ۹۰ درجه است.",
                     f"زاویهٔ متمم = ۹۰ − {fa_num(ang)} = {fa_num(comp)} درجه"],
                    "دو زاویهٔ متمم با هم زاویهٔ قائمه (۹۰°) می‌سازند.", cls.name)
            if "مکمل" in text and 0 <= ang <= 180:
                supp = 180 - ang
                return build_result(
                    g, "geometry_angle", "زاویهٔ مکمل", "geometry", diff,
                    f"{fa_num(supp)} درجه",
                    [f"مجموع دو زاویهٔ مکمل ۱۸۰ درجه است.",
                     f"زاویهٔ مکمل = ۱۸۰ − {fa_num(ang)} = {fa_num(supp)} درجه"],
                    "دو زاویهٔ مکمل روی یک خط راست ۱۸۰° می‌سازند.", cls.name)

        # ۲) مجموع و اندازهٔ زوایای داخلی/خارجی چندضلعی‌ها
        if any(k in text for k in ("زاویه", "زوایا", "ضلعی")):
            n = None
            m_n = re.search(r"(\d+)\s*[-‌ ]?\s*ضلعی", text)
            if m_n:
                n = int(m_n.group(1))
            else:
                for pname, pval in _POLYGON_SIDES.items():
                    if pname in text:
                        n = pval
                        break
            if n and n >= 3:
                if "خارجی" in text:
                    if "هر" in text and "منتظم" in text and g in ("8", "9"):
                        each = 360 / n
                        return build_result(
                            g, "geometry_angle", "زاویهٔ خارجی چندضلعی منتظم", "geometry", diff,
                            f"{fa_num(each)} درجه",
                            ["مجموع زاویه‌های خارجی هر چندضلعی محدب ۳۶۰ درجه است.",
                             f"در {n}-ضلعی منتظم: ۳۶۰ ÷ {n} = {fa_num(each)} درجه"],
                            "زاویه‌های خارجی هر چندضلعی محدب جمعاً ۳۶۰° است.", cls.name)
                    if "مجموع" in text and g in ("8", "9"):
                        return build_result(
                            g, "geometry_angle", "مجموع زوایای خارجی", "geometry", diff,
                            "360 درجه",
                            ["مجموع زوایای خارجی هر چندضلعی محدب مستقل از تعداد اضلاع برابر ۳۶۰ درجه است."],
                            "پاسخ همیشه ۳۶۰ درجه است.", cls.name)
                if "داخلی" in text or "مجموع زاویه" in text or "مجموع زوایا" in text:
                    if n <= 4 or g in ("8", "9"):
                        total = (n - 2) * 180
                        if "هر" in text and "منتظم" in text:
                            each = total / n
                            return build_result(
                                g, "geometry_angle", "زاویهٔ داخلی چندضلعی منتظم", "geometry", diff,
                                f"{fa_num(each)} درجه",
                                [f"مجموع زوایای داخلی = ({n} − ۲) × ۱۸۰ = {total} درجه",
                                 f"هر زاویه = {total} ÷ {n} = {fa_num(each)} درجه"],
                                "فرمول مجموع زوایای داخلی: (n − 2) × 180.", cls.name)
                        return build_result(
                            g, "geometry_angle", "مجموع زوایای داخلی چندضلعی", "geometry", diff,
                            f"{fa_num(total)} درجه",
                            [f"تعداد مثلث‌ها = n − ۲ = {n} − ۲ = {n - 2}",
                             f"مجموع زوایای داخلی = ({n} − ۲) × ۱۸۰ = {total} درجه"],
                            "فرمول مجموع زوایای داخلی n-ضلعی برابر (n − 2) × 180 است.", cls.name)

        # ۳) مساحت و محیط شکل‌های هندسی پایه (هفتم تا نهم)
        wants_area = "مساحت" in text
        wants_perim = "محیط" in text
        wants_vol = "حجم" in text

        if (wants_area or wants_perim) and "دایره" in text and nums:
            r = nums[0] / 2.0 if "قطر" in text else nums[0]
            if r > 0:
                if wants_area:
                    coef = r * r
                    approx = round(3.14 * coef, 2)
                    return build_result(
                        g, "geometry_area", "مساحت دایره", "geometry", diff,
                        f"{fa_num(coef)}π (≈ {fa_num(approx)})",
                        [f"شعاع دایره r = {fa_num(r)}",
                         f"مساحت = πr² = π × ({fa_num(r)})² = {fa_num(coef)}π ≈ {fa_num(approx)}"],
                        "مساحت دایره برابر π × شعاع² است.", cls.name)
                coef = 2 * r
                approx = round(3.14 * coef, 2)
                return build_result(
                    g, "geometry_area", "محیط دایره", "geometry", diff,
                    f"{fa_num(coef)}π (≈ {fa_num(approx)})",
                    [f"شعاع دایره r = {fa_num(r)}",
                     f"محیط = 2πr = 2π × {fa_num(r)} = {fa_num(coef)}π ≈ {fa_num(approx)}"],
                    "محیط دایره برابر ۲π × شعاع است.", cls.name)

        if (wants_area or wants_perim) and "مربع" in text and "مکعب" not in text and nums:
            a = nums[0]
            if a > 0:
                if wants_area:
                    val = a * a
                    return build_result(
                        g, "geometry_area", "مساحت مربع", "geometry", diff, fa_num(val),
                        [f"ضلع مربع a = {fa_num(a)}", f"مساحت = a² = {fa_num(a)} × {fa_num(a)} = {fa_num(val)}"],
                        "مساحت مربع برابر مربع ضلع است.", cls.name)
                val = 4 * a
                return build_result(
                    g, "geometry_area", "محیط مربع", "geometry", diff, fa_num(val),
                    [f"ضلع مربع a = {fa_num(a)}", f"محیط = ۴ × a = ۴ × {fa_num(a)} = {fa_num(val)}"],
                    "محیط مربع چهار برابر ضلع است.", cls.name)

        if (wants_area or wants_perim) and "مستطیل" in text and "مکعب" not in text and len(nums) >= 2:
            a, b = nums[0], nums[1]
            if a > 0 and b > 0:
                if wants_area:
                    val = a * b
                    return build_result(
                        g, "geometry_area", "مساحت مستطیل", "geometry", diff, fa_num(val),
                        [f"طول = {fa_num(a)}، عرض = {fa_num(b)}", f"مساحت = طول × عرض = {fa_num(a)} × {fa_num(b)} = {fa_num(val)}"],
                        "مساحت مستطیل برابر حاصل‌ضرب طول در عرض است.", cls.name)
                val = 2 * (a + b)
                return build_result(
                    g, "geometry_area", "محیط مستطیل", "geometry", diff, fa_num(val),
                    [f"طول = {fa_num(a)}، عرض = {fa_num(b)}", f"محیط = ۲ × (طول + عرض) = ۲ × ({fa_num(a)} + {fa_num(b)}) = {fa_num(val)}"],
                    "محیط مستطیل دو برابر مجموع طول و عرض است.", cls.name)

        if wants_area and "مثلث" in text and len(nums) >= 2:
            b, h = nums[0], nums[1]
            if b > 0 and h > 0:
                val = b * h / 2.0
                return build_result(
                    g, "geometry_area", "مساحت مثلث", "geometry", diff, fa_num(val),
                    [f"قاعده = {fa_num(b)}، ارتفاع = {fa_num(h)}",
                     f"مساحت = (قاعده × ارتفاع) ÷ ۲ = ({fa_num(b)} × {fa_num(h)}) ÷ ۲ = {fa_num(val)}"],
                    "مساحت مثلث برابر نصف حاصل‌ضرب قاعده در ارتفاع است.", cls.name)

        if wants_area and "ذوزنقه" in text and len(nums) >= 3:
            b1, b2, h = nums[0], nums[1], nums[2]
            if b1 > 0 and b2 > 0 and h > 0:
                val = (b1 + b2) * h / 2.0
                return build_result(
                    g, "geometry_area", "مساحت ذوزنقه", "geometry", diff, fa_num(val),
                    [f"قاعده‌ها: {fa_num(b1)} و {fa_num(b2)}، ارتفاع = {fa_num(h)}",
                     f"مساحت = ((قاعدهٔ بزرگ + قاعدهٔ کوچک) × ارتفاع) ÷ ۲ = {fa_num(val)}"],
                    "مساحت ذوزنقه برابر میانگین دو قاعده ضربدر ارتفاع است.", cls.name)

        if wants_area and "لوزی" in text and len(nums) >= 2:
            d1, d2 = nums[0], nums[1]
            if d1 > 0 and d2 > 0:
                val = d1 * d2 / 2.0
                return build_result(
                    g, "geometry_area", "مساحت لوزی", "geometry", diff, fa_num(val),
                    [f"قطرها: {fa_num(d1)} و {fa_num(d2)}", f"مساحت = (قطر بزرگ × قطر کوچک) ÷ ۲ = {fa_num(val)}"],
                    "مساحت لوزی نصف حاصل‌ضرب دو قطر است.", cls.name)

        # ۴) حجم احجام هندسی
        if wants_vol and nums:
            if ("مکعب مستطیل" in text or "مکعب‌مستطیل" in text or "متوازی‌السطوح" in text) and len(nums) >= 3:
                a, b, c = nums[0], nums[1], nums[2]
                if a <= 0 or b <= 0 or c <= 0:
                    return None
                val = a * b * c
                return build_result(
                    g, "solid_volume", "حجم مکعب‌مستطیل", "geometry", diff, fa_num(val),
                    [f"ابعاد: {fa_num(a)} × {fa_num(b)} × {fa_num(c)}", f"حجم = طول × عرض × ارتفاع = {fa_num(val)}"],
                    "حجم مکعب‌مستطیل حاصل‌ضرب سه بعد آن است.", cls.name)
            if "مکعب" in text and len(nums) == 1:
                a = nums[0]
                if a <= 0:
                    return None
                val = a ** 3
                return build_result(
                    g, "solid_volume", "حجم مکعب", "geometry", diff, fa_num(val),
                    [f"ضلع مکعب = {fa_num(a)}", f"حجم = a³ = {fa_num(a)}³ = {fa_num(val)}"],
                    "حجم مکعب برابر توان سوم ضلع است.", cls.name)
            if "استوانه" in text and len(nums) >= 2:
                r, h = nums[0], nums[1]
                if r <= 0 or h <= 0:
                    return None
                coef = r * r * h
                return build_result(
                    g, "solid_volume", "حجم استوانه", "geometry", diff,
                    f"{fa_num(coef)}π (≈ {fa_num(round(3.14 * coef, 2))})",
                    [f"شعاع r = {fa_num(r)}، ارتفاع h = {fa_num(h)}",
                     f"حجم = πr²h = {fa_num(coef)}π"],
                    "حجم استوانه = مساحت قاعده × ارتفاع.", cls.name)
            if "مخروط" in text and len(nums) >= 2 and g == "9":
                r, h = nums[0], nums[1]
                if r <= 0 or h <= 0:
                    return None
                coef = r * r * h / 3.0
                return build_result(
                    g, "solid_volume", "حجم مخروط", "geometry", diff,
                    f"{fa_num(coef)}π",
                    [f"شعاع r = {fa_num(r)}، ارتفاع h = {fa_num(h)}",
                     f"حجم = (۱/۳)πr²h = {fa_num(coef)}π"],
                    "حجم مخروط یک‌سوم استوانهٔ هم‌قاعده و هم‌ارتفاع است.", cls.name)
            if "کره" in text and len(nums) >= 1 and g == "9":
                r = nums[0]
                if r <= 0:
                    return None
                coef = 4 * (r ** 3) / 3.0
                return build_result(
                    g, "solid_volume", "حجم کره", "geometry", diff,
                    f"{fa_num(coef)}π",
                    [f"شعاع کره r = {fa_num(r)}",
                     f"حجم = (۴/۳)πr³ = {fa_num(coef)}π"],
                    "حجم کره از فرمول (4/3)πr³ به‌دست می‌آید.", cls.name)

        return None

    @classmethod
    def try_solve(cls, text: str, profile: dict) -> dict | None:
        g = profile.get("grade") or ""
        diff = profile.get("difficulty") or "easy"
        text = normalize_text(text)  # راند ۴۳: دفاع — ارقام/ممیز فارسی همیشه نرمال
        nums = numbers_in(text)
        if not ("وتر" in text or "فیثاغورس" in text or "قائم" in text):
            return cls._try_general_geometry(text, g, diff)
        # قضیهٔ فیثاغورس فقط در پایهٔ هشتم و نهم (کتاب هشتم) مجاز است
        if g not in ("8", "9"):
            return None
        if not _ME or len(nums) < 2:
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

        if len(legs) < 2:
            return None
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
    "fraction": ArithmeticEngine,
    "power_root": ArithmeticEngine,
    "integer_ops": ArithmeticEngine,
    "equation_linear": EquationEngine,
    "equation_quadratic": EquationEngine,
    "pythagoras": GeometryEngine,
    "geometry_area": GeometryEngine,
    "geometry_angle": GeometryEngine,
    "solid_volume": GeometryEngine,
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
    """پایهٔ هفتم — فقط سرفصل هفتم: صحیح‌ها، کسر، تناسب، درصد، الگو، هندسه و آمار."""
    GRADE = "7"
    CAPABILITIES = frozenset({
        "arithmetic", "equation", "geometry", "percent", "sequence",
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

_NUM_WORDS_CARD = {
    "صفر": 0, "یک": 1, "دو": 2, "سه": 3, "چهار": 4, "پنج": 5,
    "شش": 6, "شیش": 6, "هفت": 7, "هشت": 8, "نه": 9, "ده": 10,
    "یازده": 11, "دوازده": 12, "سیزده": 13, "چهارده": 14, "پانزده": 15,
    "شانزده": 16, "هفده": 17, "هجده": 18, "نوزده": 19, "بیست": 20,
    "سی": 30, "چهل": 40, "پنجاه": 50, "شصت": 60, "هفتاد": 70, "هشتاد": 80, "نود": 90,
    "صد": 100, "یکصد": 100, "دویست": 200, "سیصد": 300, "چهارصد": 400, "پانصد": 500,
    "ششصد": 600, "هفتصد": 700, "هشتصد": 800, "نهصد": 900, "هزار": 1000,
}

_ORD_DENOMS = {
    "دوم": 2, "سوم": 3, "چهارم": 4, "پنجم": 5, "ششم": 6,
    "هفتم": 7, "هشتم": 8, "نهم": 9, "دهم": 10, "دوازدهم": 12,
    "پانزدهم": 15, "بیستم": 20, "صدم": 100,
}


def _replace_persian_num_words(s: str) -> str:
    # اعداد مرکب مثل «بیست و پنج» / «صد و بیست»
    tens = "بیست|سی|چهل|پنجاه|شصت|هفتاد|هشتاد|نود"
    units = "یک|دو|سه|چهار|پنج|شش|شیش|هفت|هشت|نه"
    hundreds = "صد|یکصد|دویست|سیصد|چهارصد|پانصد|ششصد|هفتصد|هشتصد|نهصد"

    def _repl_compound(m):
        parts = [p.strip() for p in re.split(r"\s+و\s+", m.group(0))]
        return str(sum(_NUM_WORDS_CARD.get(p, 0) for p in parts))

    s = re.sub(
        rf"\b(?:{hundreds})\s+و\s+(?:{tens})\s+و\s+(?:{units})\b",
        _repl_compound, s,
    )
    s = re.sub(rf"\b(?:{hundreds})\s+و\s+(?:{tens}|{units})\b", _repl_compound, s)
    s = re.sub(rf"\b(?:{tens})\s+و\s+(?:{units})\b", _repl_compound, s)
    # کلمات عددی مستقل (مراقب «دو سوم» — مخرج ترتیبی «دوم/سوم/...» دست‌نخورده می‌ماند)
    for word, val in sorted(_NUM_WORDS_CARD.items(), key=lambda kv: -len(kv[0])):
        s = re.sub(rf"(?<![\u0621-\u06CC0-9]){re.escape(word)}(?![\u0621-\u06CC0-9])", str(val), s)
    return s


def _replace_persian_fractions(s: str) -> str:
    denom_pat = "|".join(sorted(_ORD_DENOMS.keys(), key=len, reverse=True))
    # «2 سوم از 15» یا «3 چهارمِ 24»
    def _frac_of(m):
        num = m.group(1)
        den = _ORD_DENOMS[m.group(2)]
        target = m.group(3)
        return f"(({num}/{den})*{target})"

    s = re.sub(
        rf"(\d+(?:\.\d+)?)\s+({denom_pat})(?:\s*ِ|\s+از|\s+)\s*(\d+(?:\.\d+)?)",
        _frac_of, s,
    )
    # «2 سوم» مستقل → (2/3)
    s = re.sub(
        rf"(\d+(?:\.\d+)?)\s+({denom_pat})(?![\u0621-\u06CC])",
        lambda m: f"({m.group(1)}/{_ORD_DENOMS[m.group(2)]})", s,
    )
    # «نصفِ 80» / «ثلثِ 30» / «ربعِ 40»
    for kw, d in (("نصف", 2), ("ثلث", 3), ("ربع", 4), ("خمس", 5)):
        s = re.sub(
            rf"{kw}ِ?\s*(?:از|ِ)?\s*(\d+(?:\.\d+)?)",
            lambda m, den=d: f"((1/{den})*{m.group(1)})", s,
        )
        s = re.sub(rf"(?<![\u0621-\u06CC]){kw}(?![\u0621-\u06CC])", f"(1/{d})", s)
    return s


def _eval_fraction_ast(node: ast.AST) -> Fraction:
    if isinstance(node, ast.Expression):
        return _eval_fraction_ast(node.body)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return Fraction(str(node.value))
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and len(node.args) == 1:
        arg = _eval_fraction_ast(node.args[0])
        if node.func.id == "abs":
            return abs(arg)
        if node.func.id == "isqrt":
            if arg < 0:
                raise ValueError("جذر منفی")
            sn = math.isqrt(arg.numerator)
            sd = math.isqrt(arg.denominator)
            if sn * sn == arg.numerator and sd * sd == arg.denominator:
                return Fraction(sn, sd)
            raise ValueError("جذر غیرگویا")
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
    # سؤالات هندسی و معادله‌های صریح توسط موتورهای تخصصی حل می‌شوند
    if re.search(r"مساحت|محیط|حجم|متمم|مکمل|زاویه|زوایای|مثلث|مستطیل|ذوزنقه|دایره|فیثاغورس|وتر|استوانه|مخروط|کره", txt):
        return None
    if re.search(r"(?:عددی|یک\s+عدد|آن\s+عدد|نصفش|برابرش)", txt) and re.search(r"(?:برابر|مساوی|شود|شده\s+است|=)", txt):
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
        _m = re.search(r"[0-9+\-*/().\s]+", expr)
        if _m and _m.group(0).strip():
            expr = _m.group(0).strip()
    percent_note = (n_dec or n_inc) > 0

    # تبدیل اعداد حروفی و کسرهای کلامی فارسی («دو سوم از ۱۵»، «نصف ۸۰»)
    expr = re.sub(r"\b(دو|سه|چهار|پنج)[\u200c]?برابر", r"\1 برابر", expr)
    expr = _replace_persian_num_words(expr)
    expr = _replace_persian_fractions(expr)
    expr = re.sub(r"\bمنفی\s+(\d+(?:\.\d+)?)", r"(-\1)", expr)

    # قدر مطلق، جذر، مجذور و مکعب فارسی
    expr = re.sub(r"قدر\s*مطلقِ?\s*\(([^()]+)\)", r"abs(\1)", expr)
    expr = re.sub(r"قدر\s*مطلقِ?\s*(-?\d+(?:\.\d+)?)", r"abs(\1)", expr)
    expr = re.sub(r"(?:جذر|ریشهٔ?\s*دوم|رادیکال)ِ?\s*\(([^()]+)\)", r"isqrt(\1)", expr)
    expr = re.sub(r"(?:جذر|ریشهٔ?\s*دوم|رادیکال)ِ?\s*(\d+(?:\.\d+)?)", r"isqrt(\1)", expr)
    expr = re.sub(r"(?:مجذور|مربع)ِ?\s*\(([^()]+)\)", r"((\1)**2)", expr)
    expr = re.sub(r"(?:مجذور|مربع)ِ?\s*(-?\d+(?:\.\d+)?)", r"((\1)**2)", expr)
    expr = re.sub(r"مکعبِ?\s*\(([^()]+)\)", r"((\1)**3)", expr)
    expr = re.sub(r"مکعبِ?\s*(-?\d+(?:\.\d+)?)", r"((\1)**3)", expr)

    # ضرب کلامی مرکب: «دو برابر ۲۵ منهای ۱۰» → «(2*25) - 10»
    expr = re.sub(
        r"(\d+(?:\.\d+)?)\s*برابرِ?\s*(?:از\s*)?((?:abs|isqrt)\([^()]+\)|\([^()]*(?:\([^()]*\)[^()]*)*\)|-?\d+(?:\.\d+)?)",
        r"(\1*\2)",
        expr,
    )

    # توان با نشان ^ (-caret) → ** (نماد توان در پایتون)
    expr = re.sub(r"\s*\^\s*", "**", expr)
    # «۲ به توان ۱۰» → 2 ** 10
    expr = re.sub(r"\s*به\s+توان\s*", " ** ", expr)
    # تبدیل عملگرهای فارسی
    expr = re.sub(r"(?:به\s+علاوهٔ?|به\s+اضافهٔ?|بعلاوهٔ?|جمع\s+با)", " + ", expr)
    expr = re.sub(r"(?:منهای|منها)", " - ", expr)
    expr = re.sub(r"(?:ضربدر|ضرب\s+در)", " * ", expr)
    expr = re.sub(r"(?:تقسیم\s+بر|تقسیم)", " / ", expr)
    expr = re.sub(r"\b(?:عدد|عبارت|برابر|چیست|چیه|را\s+محاسبه\s+کن|را\s+حساب\s+کن|چند\s+می[‌ ]?شود|چقدر\s+است|چند\s+است|کدام\s+است)\b", "", expr)
    expr = re.sub(r"\s+", " ", expr).strip()
    # فقط اگر عبارت شامل عملگر یا تابع ریاضی باشد و تمام کاراکترها مجاز باشند
    if not (re.search(r"[+\-*/]", expr) or "abs(" in expr or "isqrt(" in expr):
        return None
    if not re.fullmatch(r"(?:abs|isqrt|[0-9+\-*/().\s])+", expr):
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
