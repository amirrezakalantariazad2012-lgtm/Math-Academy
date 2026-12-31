"""راند ۱۵ — موتور «حالت معلم» (ایراد داور ۱)
================================================
برای هر عملیاتِ حل‌کننده، به‌جای «جواب آماده»، یک نقشهٔ سقراطی تولید می‌شود:

  strategyQ  → «این مسئله با کدام روش حل می‌شود؟» (انتخاب روش توسط دانش‌آموز)
  steps[]    → گام‌به‌گام؛ هر گام اول «سؤال فکری» دارد، بعد توضیح باز می‌شود
  finalQ     → «پس جواب نهایی چیست؟» (دانش‌آموز باید خودش پیش‌بینی کند)
  answer     → جواب نهایی + برچسب

همهٔ اعداد از ورودی واقعیِ همان دانش‌آموز محاسبه می‌شوند (نه مثال‌های ثابت).
"""
from __future__ import annotations

import ast
import math
import operator
import re
from fractions import Fraction


def _safe_eval_numeric(raw: str) -> float:
    """Evaluate a numeric +-*/()** expression without eval(), with size caps.

    Prevents DoS via huge exponents (e.g. 9**9**9) that the old eval() allowed.
    """
    if len(raw) > 100:
        raise ValueError("عبارت خیلی طولانی است.")
    tree = ast.parse(raw, mode="eval")
    ops = {ast.Add: operator.add, ast.Sub: operator.sub,
           ast.Mult: operator.mul, ast.Div: operator.truediv,
           ast.Pow: operator.pow, ast.USub: operator.neg, ast.UAdd: operator.pos}
    def ev(node):
        if isinstance(node, ast.Expression):
            return ev(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
            if abs(node.value) > 10**6:
                raise ValueError("عدد خیلی بزرگ است.")
            return float(node.value)
        if isinstance(node, ast.BinOp) and type(node.op) in ops:
            left, right = ev(node.left), ev(node.right)
            if isinstance(node.op, ast.Pow) and (abs(right) > 100 or abs(left) > 10**4):
                raise ValueError("توان خیلی بزرگ است.")
            result = ops[type(node.op)](left, right)
            if isinstance(result, complex) or not math.isfinite(result) or abs(result) > 10**15:
                raise ValueError("نتیجه خیلی بزرگ است.")
            return result
        if isinstance(node, ast.UnaryOp) and type(node.op) in ops:
            return ops[type(node.op)](ev(node.operand))
        raise ValueError("عبارت نامعتبر است.")
    return float(ev(tree))

_FA = "۰۱۲۳۴۵۶۷۸۹"
_DOLLAR = re.compile(r"\$([^$]+)\$")


def _md(text: str) -> str:
    """$...$ → <span class="m">…</span> — فرانت‌اند با renderMathInContainer رندر می‌کند."""
    return _DOLLAR.sub(r'<span class="m">\1</span>', str(text))


def _md_deep(obj):
    """روی همهٔ رشته‌های نقشه (تودرتو) اعمال می‌شود."""
    if isinstance(obj, str):
        return _md(obj)
    if isinstance(obj, list):
        return [_md_deep(x) for x in obj]
    if isinstance(obj, dict):
        return {k: _md_deep(v) for k, v in obj.items()}
    return obj


def fa(x) -> str:
    """عدد با رقم فارسی برای متن فارسی."""
    s = _fmt(x)
    return s.translate(str.maketrans("0123456789.,", "۰۱۲۳۴۵۶۷۸۹٫٬"))


def _fmt(x) -> str:
    if isinstance(x, float):
        if abs(x - round(x)) < 1e-9:
            return str(int(round(x)))
        return f"{x:.6g}"
    return str(x)


def _mk(correct, distractors: list) -> tuple[list, int]:
    """گزینه‌ها: گزینهٔ درست + ۳ انحرافی؛ ایندکس درست برمی‌گردد."""
    opts = [str(correct)] + [str(d) for d in distractors[:3]]
    seen, uniq = set(), []
    for o in opts:
        if o not in seen:
            seen.add(o)
            uniq.append(o)
    while len(uniq) < 4:
        uniq.append(f"{uniq[-1]}+")
    return uniq, 0


def _plan(strategy: str, goal: str, strategy_q: dict, steps: list, final_q: dict, label: str, value: str) -> dict:
    return {
        "strategy": strategy,
        "goal": goal,
        "strategyQ": strategy_q,
        "steps": steps,
        "finalQ": final_q,
        "answer": {"label": label, "value": value},
    }


# ═════════════════════════════ جبر ═════════════════════════════

def _guided_linear(eng, p) -> dict:
    a, b, c = eng.parse_float(p["a"]), eng.parse_float(p["b"]), eng.parse_float(p["c"])
    if a == 0:
        raise ValueError("در معادلهٔ خطی، ضریب a نمی‌تواند صفر باشد.")
    x = (c - b) / a
    s_opts, s_a = _mk("انتقال جمله‌ها و isolated کردن x",
                      ["حدس زدن و امتحان کردن", "ضرب کردن همهٔ جمله‌ها در ۲", "حذف ثابت c"])
    steps = [
        {
            "h": "گام ۱ — معادله را ببین",
            "q": "قبل از هر کاری، معادلهٔ ما چه شکلی است؟",
            "t": f"معادلهٔ تو این است: ${{{_fmt(a)}x {'+' if b >= 0 else '-'} {_fmt(abs(b))} = {_fmt(c)}}}$ — صورت استاندارد $ax+b=c$.",
        },
        {
            "h": "گام ۲ — جملهٔ ثابت را جابه‌جا کن",
            "q": "برای اینکه x تنها بماند، با جملهٔ " + fa(b) + " چه کنیم؟",
            "t": f"جملهٔ ${{{_fmt(b)}}}$ را از هر دو طرف کم می‌کنیم (انتقال با تغییر علامت): ${{{_fmt(a)}x = {_fmt(c - b)}}}$",
        },
        {
            "h": "گام ۳ — x را تنها کن",
            "q": "حالا ضریب " + fa(a) + " چطور حذف می‌شود؟",
            "t": f"هر دو طرف را بر ${{{_fmt(a)}}}$ تقسیم می‌کنیم: ${{x = \\frac{{{_fmt(c - b)}}}{{{_fmt(a)}}} = {_fmt(x)}}}$",
        },
        {
            "h": "گام ۴ — جای‌گذاری کن و چک کن",
            "q": "از کجا مطمئن شویم جواب درست است؟",
            "t": f"جواب را در معادلهٔ اصلی بگذار: ${{{_fmt(a)} \\times {_fmt(x)} {'+' if b >= 0 else '-'} {_fmt(abs(b))} = {_fmt(a * x + b)}}}$ ✓ برابر {_fmt(c)} شد!",
        },
    ]
    f_opts, f_a = _mk(fa(x), [fa(x + a), fa(c - b), fa(a + b + c)])
    return _plan(
        "حل معادلهٔ خطی (نقل و متعادلی)", f"حل معادلهٔ {_fmt(a)}x {'+' if b >= 0 else '−'} {_fmt(abs(b))} = {_fmt(c)}",
        {"q": "برای حل این معادله کدام روش درست است؟", "opts": s_opts, "a": s_a,
         "why": "قانون طلایی: هر عملی که روی یک طرف معادله بکنیم، باید روی طرف دیگر هم بکنیم تا تعادل حفظ شود."},
        steps,
        {"q": "پس مقدار x چند شد؟", "opts": f_opts, "a": f_a,
         "why": f"${{{_fmt(a)}x = {_fmt(c - b)}}}$ پس ${{x = {_fmt(x)}}}$."},
        "جواب معادله", f"x = {_fmt(x)}",
    )


def _guided_quadratic(eng, p) -> dict:
    a, b, c = eng.parse_float(p["a"]), eng.parse_float(p["b"]), eng.parse_float(p["c"])
    if a == 0:
        raise ValueError("در معادلهٔ درجه دوم، ضریب a نمی‌تواند صفر باشد.")
    delta = b * b - 4 * a * c
    s_opts, s_a = _mk("مبیّن (Δ) و فرمول ریشه‌ها",
                      ["تجزیه به عوامل اول", "نمودار کشیدن", "جای‌گذاری حدسی"])
    steps = [
        {"h": "گام ۱ — ضریب‌ها را شناسایی کن",
         "q": "در $ax^2+bx+c=0$، مقدار a و b و c این معادله چیست؟",
         "t": f"${{{_fmt(a)}x^2 {'+' if b >= 0 else '-'} {_fmt(abs(b))}x {'+' if c >= 0 else '-'} {_fmt(abs(c))} = 0}}$ پس ${{a = {_fmt(a)},\\; b = {_fmt(b)},\\; c = {_fmt(c)}}}$"},
        {"h": "گام ۲ — مبیّن (دلتا) را حساب کن",
         "q": "فرمول دلتا چیست و چرا مهم است؟",
         "t": f"$\\Delta = b^2 - 4ac = ({_fmt(b)})^2 - 4({_fmt(a)})({_fmt(c)}) = {_fmt(delta)}$ — علامت دلتا تعداد ریشه‌ها را می‌گوید."},
    ]
    if delta > 0:
        steps.append({"h": "گام ۳ — تفسیر دلتا", "q": "دلتای مثبت یعنی چند ریشه؟",
                      "t": "دلتای مثبت یعنی دو ریشهٔ جدا — ک.parabola محور x را دو بار قطع می‌کند."})
        r1 = (-b + math.sqrt(delta)) / (2 * a)
        r2 = (-b - math.sqrt(delta)) / (2 * a)
        steps.append({"h": "گام ۴ — فرمول ریشه‌ها", "q": "حالا ریشه‌ها را حساب کن.",
                      "t": f"${{x = \\frac{{{{-b}} \\pm \\sqrt{{\\Delta}}}}{{2a}} = \\frac{{{_fmt(-b)} \\pm \\sqrt{{{_fmt(delta)}}}}}{{{_fmt(2 * a)}}}}}$ پس ریشه‌ها: ${{x_1 = {_fmt(r1)}}}$ و ${{x_2 = {_fmt(r2)}}}$"})
        f_opts, f_a = _mk(f"x={_fmt(r1)} یا x={_fmt(r2)}", [f"x={_fmt(-r1)} یا x={_fmt(-r2)}", f"x={_fmt(r1 + 1)}", f"x={_fmt(r2 - 1)}"])
        answer = f"x₁ = {_fmt(r1)} ، x₂ = {_fmt(r2)}"
    elif delta == 0:
        r = -b / (2 * a)
        steps.append({"h": "گام ۳ — تفسیر دلتا", "q": "دلتای صفر یعنی چند ریشه؟",
                      "t": "دلتای صفر یعنی یک ریشهٔ مضاعف — سهمی فقط مماسِ محور x است."})
        steps.append({"h": "گام ۴ — ریشهٔ مضاعف", "q": "ریشه را حساب کن.",
                      "t": f"${{x = \\frac{{{-b}}}{{2a}} = {_fmt(r)}}}$"})
        f_opts, f_a = _mk(f"x={_fmt(r)} (مضاعف)", [f"x={_fmt(-r)}", "ریشه ندارد", f"x=0"])
        answer = f"x = {_fmt(r)} (ریشهٔ مضاعف)"
    else:
        steps.append({"h": "گام ۳ — تفسیر دلتا", "q": "دلتای منفی یعنی چه؟",
                      "t": f"دلتا {_fmt(delta)} منفی است یعنی در مجموعهٔ اعداد حقیقی ریشه نداریم."})
        f_opts, f_a = _mk("ریشهٔ حقیقی ندارد", ["دو ریشه", "یک ریشه", "ریشه صفر"])
        answer = "بدون ریشهٔ حقیقی (Δ < 0)"
    return _plan(
        "معادلهٔ درجه دوم با دلتا", "حل $ax^2+bx+c=0$ با مبیّن",
        {"q": "برای معادلهٔ درجه دوم کدام روش همیشه کار می‌کند؟", "opts": s_opts, "a": s_a,
         "why": "فرمول دلتا برای «هر» معادلهٔ درجه دومی جواب می‌دهد؛ حدس زدن فقط برای اعداد خاص جواب می‌دهد."},
        steps,
        {"q": "پس جواب معادله چیست؟", "opts": f_opts, "a": f_a, "why": "از فرمول ریشه‌ها با دلتای محاسبه‌شده."},
        "ریشه‌های معادله", answer,
    )


def _guided_poly_factor(eng, p) -> dict:
    a, b, c = eng.parse_float(p["a"]), eng.parse_float(p["b"]), eng.parse_float(p["c"])
    if a == 0:
        raise ValueError("ضریب x² نمی‌تواند صفر باشد.")
    delta = b * b - 4 * a * c
    s_opts, s_a = _mk("پیدا کردن ریشه‌ها و نوشتن به‌صورت ضرب",
                      ["جمع جمله‌های مشابه", "حذف جملهٔ ثابت", "تبدیل به معادلهٔ خطی"])
    if delta >= 0:
        r1 = (-b + math.sqrt(delta)) / (2 * a)
        r2 = (-b - math.sqrt(delta)) / (2 * a)
        form = f"${{{_fmt(a)}(x {'-' if r1 >= 0 else '+'} {_fmt(abs(r1))})(x {'-' if r2 >= 0 else '+'} {_fmt(abs(r2))})}}$"
        steps = [
            {"h": "گام ۱ — ریشه‌ها را پیدا کن", "q": "تجزیه با پیدا کردن چه چیزی شروع می‌شود؟",
             "t": f"ریشه‌ها جاهایی هستند که عبارت صفر می‌شود: ${{x_1 = {_fmt(r1)},\\; x_2 = {_fmt(r2)}}}$"},
            {"h": "گام ۲ — بنیاد تجزیه", "q": "ریشه و عامل چه رابطه‌ای دارند؟",
             "t": "اگر r ریشه باشد، $(x-r)$ عامل است — قضیهٔ عامل!"},
            {"h": "گام ۳ — عبارت تجزیه‌شده", "q": "حالا شکل ضربی را بنویس.",
             "t": f"پس تجزیه می‌شود: {form}"},
        ]
        f_opts, f_a = _mk(form, ["جمع ریشه‌ها", f"${{{_fmt(a)}(x^2 - {_fmt(delta)})}}$", "قابل تجزیه نیست"])
        answer = form
    else:
        steps = [
            {"h": "گام ۱ — دلتا", "q": "اول چه چیزی را چک کنیم؟",
             "t": f"$\\Delta = {_fmt(delta)}$ منفی است؛ در اعداد حقیقی عامل خطی نداریم."},
        ]
        f_opts, f_a = _mk("در اعداد حقیقی تجزیه نمی‌شود", [f"({_fmt(a)}x+1)(x+1)", "x(x-1)", f"({_fmt(b)}x+{_fmt(c)})"])
        answer = "تجزیه‌ناپذیر در اعداد حقیقی"
    return _plan(
        "تجزیه با قضیهٔ عامل", "تجزیهٔ $ax^2+bx+c$",
        {"q": "کلید تجزیهٔ یک سه‌جمله‌ای چیست؟", "opts": s_opts, "a": s_a,
         "why": "ریشه پیدا کنی، عاملش را هم داری — این پایهٔ همهٔ تجزیه‌های حرفه‌ای است."},
        steps,
        {"q": "شکل تجزیه‌شده کدام است؟", "opts": f_opts, "a": f_a, "why": "از رابطهٔ ریشه ↔ عامل."},
        "تجزیه", answer,
    )


# ═════════════════════════════ اعداد ═════════════════════════════

def _prime_fac(n: int) -> list[int]:
    factors, d = [], 2
    while d * d <= n:
        while n % d == 0:
            factors.append(d)
            n //= d
        d += 1 if d == 2 else 2
    if n > 1:
        factors.append(n)
    return factors


def _exp_str(factors: list[int]) -> str:
    out, counts = [], {}
    for f in factors:
        counts[f] = counts.get(f, 0) + 1
    for base in sorted(counts):
        e = counts[base]
        out.append(f"{base}" if e == 1 else f"{base}^{e}")
    return " × ".join(out)


def _guided_gcd(eng, p) -> dict:
    nums = eng.parse_number_list(p["text"])
    if len(nums) < 2:
        raise ValueError("برای ب.م.م حداقل دو عدد وارد کنید.")
    facs = [_prime_fac(int(n)) for n in nums]
    common = set(facs[0])
    for f in facs[1:]:
        common &= set(f)
    g = 1
    for base in common:
        e = min(f.count(base) for f in facs)
        g *= base ** e
    s_opts, s_a = _mk("اشتراک عوامل اول با کمترین توان",
                      ["ضرب همهٔ عوامل", "بیشترین توان عوامل", "تفاضل دو عدد"])
    step_txt = " و ".join(
        f"${{{_fmt(int(n))} = {_exp_str(f)}}}$" for n, f in zip(nums, facs)
    )
    steps = [
        {"h": "گام ۱ — تجزیهٔ هر عدد", "q": "اول با هر عدد چه کنیم؟",
         "t": f"تجزیه به عوامل اول: {step_txt}"},
        {"h": "گام ۲ — عوامل مشترک", "q": "کدام عوامل در «همهٔ» اعداد مشترک‌اند؟",
         "t": f"عوامل مشترک: {', '.join(fa(b) for b in sorted(common)) or 'فقط ۱'}"},
        {"h": "گام ۳ — کمترین توان", "q": "از هر عامل مشترک چند تا برداریم؟",
         "t": f"از هر عامل مشترک «کمترین» توان را برمی‌داریم: ${{ب.م.م = {_fmt(g)}}}$"},
    ]
    f_opts, f_a = _mk(fa(g), [fa(g + 1), fa(math.lcm(*[int(n) for n in nums])), fa(nums[0] * nums[-1])])
    return _plan(
        "ب.م.م با تجزیهٔ اول", f"ب.م.م اعداد {', '.join(fa(int(n)) for n in nums)}",
        {"q": "روش درست برای ب.م.م کدام است؟", "opts": s_opts, "a": s_a,
         "why": "ب.م.م = اشتراک عوامل اول با «کمترین» توان؛ ک.م.م = اجتماع با «بیشترین» توان."},
        steps,
        {"q": "پس ب.م.م چند است؟", "opts": f_opts, "a": f_a, "why": "از اشتراک عوامل اول."},
        "ب.م.م", fa(g),
    )


def _guided_lcm(eng, p) -> dict:
    nums = [int(n) for n in eng.parse_number_list(p["text"])]
    if len(nums) < 2:
        raise ValueError("برای ک.م.م حداقل دو عدد وارد کنید.")
    facs = [_prime_fac(n) for n in nums]
    all_bases = set().union(*[set(f) for f in facs])
    l = 1
    parts = []
    for base in sorted(all_bases):
        e = max(f.count(base) for f in facs)
        l *= base ** e
        parts.append(f"${{{base}^{{{e}}}}}$")
    s_opts, s_a = _mk("همهٔ عوامل اول با بیشترین توان", ["فقط عوامل مشترک", "کوچک‌ترین عدد", "مجموع اعداد"])
    steps = [
        {"h": "گام ۱ — تجزیه", "q": "هر عدد را تجزیه کن.",
         "t": " و ".join(f"${{{_fmt(n)} = {_exp_str(f)}}}$" for n, f in zip(nums, facs))},
        {"h": "گام ۲ — اجتماع عوامل", "q": "ک.م.م کدام عوامل را می‌خواهد؟",
         "t": "همهٔ عواملِ ظاهرشده با «بیشترین» توان: " + " × ".join(parts)},
        {"h": "گام ۳ — ضرب", "q": "حالا ضرب کن.",
         "t": f"ک.م.م = {fa(l)}"},
    ]
    f_opts, f_a = _mk(fa(l), [fa(l // math.gcd(*nums) if l else l), fa(math.gcd(*nums)), fa(l + nums[0])])
    return _plan(
        "ک.م.م با تجزیهٔ اول", f"ک.م.م اعداد {', '.join(fa(n) for n in nums)}",
        {"q": "فرق ک.م.م با ب.م.م در انتخاب توان چیست؟", "opts": s_opts, "a": s_a,
         "why": "ک.م.م باید همهٔ اعداد را «بپوشاند» پس بیشترین توان هر عامل را می‌خواهد."},
        steps, {"q": "پس ک.م.م چند است؟", "opts": f_opts, "a": f_a, "why": "اجتماع عوامل با بیشترین توان."},
        "ک.م.م", fa(l),
    )


def _guided_prime_factors(eng, p) -> dict:
    nums = eng.parse_number_list(p["text"])
    if len(nums) != 1:
        raise ValueError("برای تجزیه فقط یک عدد وارد کنید.")
    n = int(nums[0])
    if n < 2:
        raise ValueError("عددی بزرگ‌تر از ۱ وارد کنید.")
    facs = _prime_fac(n)
    d, m, rows = 2, n, []
    while m > 1:
        while m % d == 0:
            rows.append(f"{fa(m)} ÷ {fa(d)}")
            m //= d
        d += 1 if d == 2 else 2
    s_opts, s_a = _mk("تقسیم‌های متوالی بر اعداد اول", ["جمع مقسوم‌علیه‌ها", "جذر گرفتن", "تفریق اعداد اول"])
    steps = [
        {"h": "گام ۱ — از کوچک‌ترین اول شروع کن", "q": "اولین عدد اولی که امتحان می‌کنیم چیست؟",
         "t": f"همیشه از {fa(2)} شروع کن: {'؛ '.join(rows[:2])}..."},
        {"h": "گام ۲ — تقسیم‌های متوالی", "q": "تا کی تقسیم کنیم؟",
         "t": " تا وقتی خارج‌قسمت ۱ شود: " + " → ".join(rows)},
        {"h": "گام ۳ — جمع‌بندی", "q": "نتیجه را چطور می‌نویسیم؟",
         "t": f"${{{_fmt(n)} = {_exp_str(facs)}}}$"},
    ]
    f_opts, f_a = _mk(_exp_str(facs), [_exp_str(facs[::-1]), f"{fa(n)}×۱", _exp_str(sorted(facs, reverse=True))])
    return _plan(
        "تجزیه به عوامل اول", f"تجزیهٔ {fa(n)}",
        {"q": "روش تجزیهٔ استاندارد چیست؟", "opts": s_opts, "a": s_a,
         "why": "تقسیم متوالی بر اعداد اولِ صعودی، تضمین می‌کند به عوامل اول برسیم."},
        steps, {"q": "تجزیهٔ نهایی کدام است؟", "opts": f_opts, "a": f_a, "why": "ترتیب توان‌ها مهم است."},
        "عوامل اول", _exp_str(facs),
    )


def _guided_fraction(eng, p) -> dict:
    val = eng.evaluate_fraction_expression(p["expr"])
    fr = Fraction(val).limit_denominator(10**6)
    s_opts, s_a = _mk("مخرج مشترک و ترتیب عملیات", ["مخرج‌ها را ضرب کنیم بی‌قاعده", "صورت‌ها را جمع کنیم", "علامت‌ها را حذف کنیم"])
    steps = [
        {"h": "گام ۱ — اولویت عملیات", "q": "اول ضرب‌ها یا جمع‌ها؟",
         "t": "قانون: اول ضرب و تقسیم، بعد جمع و تفریق."},
        {"h": "گام ۲ — مخرج مشترک", "q": "برای جمع کسرها چه لازم است؟",
         "t": "مخرج‌ها را هم‌نام کن (ک.م.م مخرج‌ها)، بعد صورت‌ها را جمع/تفریق کن."},
        {"h": "گام ۳ — ساده‌سازی", "q": "آخرین کار چیست؟",
         "t": f"حاصل: ${{\\frac{{{fr.numerator}}}{{{fr.denominator}}}}}$" + (f" ≈ {fa(float(val))}" if fr.denominator != 1 else ""),
        },
    ]
    f_opts, f_a = _mk(f"\\frac{{{fr.numerator}}}{{{fr.denominator}}}",
                      [f"\\frac{{{fr.denominator}}}{{{fr.numerator}}}", f"\\frac{{{fr.numerator + 1}}}{{{fr.denominator}}}", f"{fa(float(val) + 1)}"])
    return _plan(
        "محاسبهٔ کسر با مخرج مشترک", "محاسبهٔ دقیق عبارت کسری",
        {"q": "قانون طلایی محاسبهٔ کسرها چیست؟", "opts": s_opts, "a": s_a,
         "why": "بدون مخرج مشترک، جمع صورت‌ها اشتباه رایج شمارهٔ ۱ در ریاضی است!"},
        steps, {"q": "حاصل دقیق کدام است؟", "opts": f_opts, "a": f_a, "why": "بعد از هم‌نام‌سازی و ساده‌سازی."},
        "نتیجه", f"{fa(fr.numerator)}/{fa(fr.denominator)}",
    )


def _guided_divisors(eng, p) -> dict:
    n = eng.parse_int(p["n"])
    if n < 1:
        raise ValueError("عدد مثبت وارد کنید.")
    divs = [d for d in range(1, int(math.isqrt(n)) + 1) if n % d == 0]
    all_d = sorted(set(divs + [n // d for d in divs]))
    s_opts, s_a = _mk("جفت‌های ضرب‌شونده تا جذر", ["تقسیم بر همهٔ اعداد", "فقط اعداد اول", "شمارش انگشتی"])
    steps = [
        {"h": "گام ۱ — تا جذر برو", "q": "چرا فقط تا جذر n چک می‌کنیم؟",
         "t": f"چون هر مقسوم‌علیه کوچک‌تر از $\\sqrt{{{n}}}$ جفتِ بزرگ‌تری دارد: $\\sqrt{{{n}}} ≈ {fa(math.isqrt(n))}$"},
        {"h": "گام ۲ — جفت‌سازی", "q": "d مقسوم‌علیه بود، جفتش چیست؟",
         "t": f"جفتش می‌شود ${{{n} \\div {all_d[0]} = {n // all_d[0]}}}$ — هر دو را بنویس."},
        {"h": "گام ۳ — فهرست کامل", "q": "حالا همهٔ مقسوم‌علیه‌ها را مرتب کن.",
         "t": f"مقسوم‌علیه‌های {fa(n)}: {', '.join(fa(d) for d in all_d)} (روی‌هم {fa(len(all_d))} عدد)"},
    ]
    f_opts, f_a = _mk(fa(len(all_d)), [fa(len(all_d) + 1), fa(len(all_d) - 1), fa(2)])
    return _plan(
        "شمارش مقسوم‌علیه با جفت‌سازی", f"مقسوم‌علیه‌های {fa(n)}",
        {"q": "چطور همهٔ مقسوم‌علیه‌ها را بدون از دست دادنِ هیچ‌کدام پیدا کنیم؟", "opts": s_opts, "a": s_a,
         "why": "تا جذر چک می‌کنیم چون مقسوم‌علیه‌ها همیشه دوبه‌دو می‌آیند."},
        steps, {"q": "تعداد مقسوم‌علیه‌ها؟", "opts": f_opts, "a": f_a, "why": "از فهرست جفت‌ها."},
        "تعداد مقسوم‌علیه", fa(len(all_d)),
    )


# ═════════════════════════════ هندسه ═════════════════════════════

def _guided_pyth_c(eng, p) -> dict:
    a, b = eng.parse_float(p["a"]), eng.parse_float(p["b"])
    c = math.hypot(a, b)
    s_opts, s_a = _mk("a² + b² = c² (مجموع مربع‌های ساق = مربع وتر)",
                      ["a + b = c", "a² − b² = c²", "2(a+b) = c"])
    steps = [
        {"h": "گام ۱ — نقش‌ها را تشخیص بده", "q": "کدام ضلع وتر است؟",
         "t": f"وتر بلندترین ضلع و روبه‌روی زاویهٔ قائمه است؛ ساق‌ها {fa(a)} و {fa(b)} هستند."},
        {"h": "گام ۲ — مربع‌ها بساز", "q": "قانون فیثاغورس را بنویس.",
         "t": f"${{{_fmt(a)}^2 + {_fmt(b)}^2 = {_fmt(a * a)} + {_fmt(b * b)} = {_fmt(a * a + b * b)}}}$"},
        {"h": "گام ۳ — جذر بگیر", "q": "c² معلوم است؛ c چیست؟",
         "t": f"${{c = \\sqrt{{{_fmt(a * a + b * b)}}} = {_fmt(c)}}}$"},
    ]
    f_opts, f_a = _mk(fa(c), [fa(a + b), fa(abs(a - b)), fa(c + 1)])
    return _plan(
        "قضیهٔ فیثاغورس", f"یافتن وتر با ساق‌های {fa(a)} و {fa(b)}",
        {"q": "رابطهٔ صحیح بین ساق‌ها و وتر کدام است؟", "opts": s_opts, "a": s_a,
         "why": "فیثاغورس دربارهٔ «مربع‌ها» است نه خود اضلاع — رایج‌ترین اشتباه!"},
        steps, {"q": "طول وتر چند است؟", "opts": f_opts, "a": f_a, "why": "جذر مجموع مربع‌ها."},
        "وتر", fa(c),
    )


def _guided_pyth_b(eng, p) -> dict:
    a, c = eng.parse_float(p["a"]), eng.parse_float(p["c"])
    if c <= a:
        raise ValueError("وتر (c) باید از ساق (a) بزرگ‌تر باشد.")
    b = math.sqrt(c * c - a * a)
    s_opts, s_a = _mk("c² − a² = b² (تفاضل مربع‌ها)", ["c² + a² = b²", "c − a = b", "c ÷ a = b"])
    steps = [
        {"h": "گام ۱ — چه چیز معلوم است؟", "q": "وتر و یک ساق را داریم؛ رابطه؟",
         "t": f"این حالتِ «یافتن ساق» است: ${{b^2 = c^2 - a^2}}$"},
        {"h": "گام ۲ — مربع‌ها", "q": "اول مربع‌ها را حساب کن.",
         "t": f"${{{_fmt(c)}^2 - {_fmt(a)}^2 = {_fmt(c * c)} - {_fmt(a * a)} = {_fmt(c * c - a * a)}}}$"},
        {"h": "گام ۳ — جذر", "q": "حالا b را بیاب.",
         "t": f"${{b = \\sqrt{{{_fmt(c * c - a * a)}}} = {_fmt(b)}}}$"},
    ]
    f_opts, f_a = _mk(fa(b), [fa(c - a), fa(c + a), fa(b + 1)])
    return _plan(
        "فیثاغورس — یافتن ساق", f"ساق با وتر {fa(c)} و ساق {fa(a)}",
        {"q": "وقتی وتر را داریم، جمع می‌کنیم یا تفریق؟", "opts": s_opts, "a": s_a,
         "why": "وتر همیشه بزرگ‌ترین است پس مربعش «بزرگ‌ترین» است — تفریق می‌کنیم."},
        steps, {"q": "طول ساق b؟", "opts": f_opts, "a": f_a, "why": "جذر تفاضل مربع‌ها."},
        "ساق", fa(b),
    )


def _guided_triangle_type(eng, p) -> dict:
    a, b, c = eng.parse_float(p["a"]), eng.parse_float(p["b"]), eng.parse_float(p["c"])
    eng.triangle_type(a, b, c)  # validation
    sides = sorted([a, b, c])
    is_right = abs(sides[0] ** 2 + sides[1] ** 2 - sides[2] ** 2) < 1e-9
    kind = "قائم‌الزاویه" if is_right else ("منفرج" if sides[0] ** 2 + sides[1] ** 2 < sides[2] ** 2 else "حاده")
    s_opts, s_a = _mk("مقایسهٔ مجموع مربع دو ضلع کوچک‌تر با مربع ضلع بزرگ",
                      ["جمع سه زاویه", "مقایسهٔ محیط و مساحت", "اندازه‌گیری با نقاله"])
    steps = [
        {"h": "گام ۱ — مرتب کن", "q": "اول چه کار کنیم؟",
         "t": f"اضلاع را مرتب می‌کنیم: {fa(sides[0])} ≤ {fa(sides[1])} ≤ {fa(sides[2])}"},
        {"h": "گام ۲ — آزمون مربع‌ها", "q": "قانون تشخیص نوع از روی اضلاع؟",
         "t": f"${{{_fmt(sides[0])}^2 + {_fmt(sides[1])}^2 = {_fmt(sides[0] ** 2 + sides[1] ** 2)}}}$ در برابر ${{{_fmt(sides[2])}^2 = {_fmt(sides[2] ** 2)}}}$"},
        {"h": "گام ۳ — نتیجه", "q": "پس نوع مثلث؟",
         "t": f"چون {('برابرند' if is_right else ('کوچک‌تر است' if kind == 'منفرج' else 'بزرگ‌تر است'))} → مثلث {kind} است."},
    ]
    f_opts, f_a = _mk(kind, ["متساوی‌الساقین", "متساوی‌الاضلاع", "منحنی‌الزاویه"])
    return _plan(
        "تشخیص نوع مثلث با قانون فیثاغورس معکوس", "نوع مثلث از روی اضلاع",
        {"q": "چطور از روی اضلاع نوع زاویه‌ها را بفهمیم؟", "opts": s_opts, "a": s_a,
         "why": "قضیهٔ فیثاغورس «معکوس» هم یک قضیه است — ابزار تشخیص قائمه بدون نقاله!"},
        steps, {"q": "این مثلث چه نوعی است؟", "opts": f_opts, "a": f_a, "why": "از مقایسهٔ مربع‌ها."},
        "نوع مثلث", kind,
    )


def _guided_circle_inscribed(eng, p) -> dict:
    ang = eng.parse_float(p["v1"])
    if ang <= 0 or ang >= 360:
        raise ValueError("زاویهٔ مرکزی بین ۰ و ۳۶۰ درجه باشد.")
    insc = ang / 2
    s_opts, s_a = _mk("نصف است (زاویهٔ محاطی = نصف زاویهٔ مرکزی هم‌قوس)", ["برابر است", "دو برابر است", "۴۵ درجه کمتر است"])
    steps = [
        {"h": "گام ۱ — قوس مشترک", "q": "دو زاویه چه چیزی مشترک دارند؟",
         "t": "هر دو روی یک قوس اند — کلید استفاده از قضیه همین است."},
        {"h": "گام ۲ — قضیه", "q": "رابطهٔ مرکزی و محاطی؟",
         "t": f"زاویهٔ محاطی نصف زاویهٔ مرکزی هم‌قوس است: ${{\\frac{{{_fmt(ang)}}}{{2}} = {_fmt(insc)}}}$"},
    ]
    f_opts, f_a = _mk(fa(insc), [fa(ang), fa(ang * 2), fa(ang / 4)])
    return _plan(
        "زاویهٔ محاطی و مرکزی", f"زاویهٔ محاطی برای مرکزی {fa(ang)}°",
        {"q": "زاویهٔ محاطی نسبت به مرکزیِ هم‌قوس چگونه است؟", "opts": s_opts, "a": s_a,
         "why": "قضیهٔ نصف‌بودن، ثابت‌ترین رابطهٔ دایره است — برای هر نقطه‌ای روی کمان بزرگ."},
        steps, {"q": "اندازهٔ زاویهٔ محاطی؟", "opts": f_opts, "a": f_a, "why": "نصف زاویهٔ مرکزی."},
        "زاویهٔ محاطی", fa(insc) + "°",
    )


# ═════════════════════════════ احتمال و آمار ═════════════════════════════

def _guided_probability(eng, p) -> dict:
    fav, total = eng.parse_int(p["fav"]), eng.parse_int(p["total"])
    eng.simple_probability(fav, total)
    prob = fav / total
    s_opts, s_a = _mk("تعداد مطلوب ÷ تعداد کل", ["مطلوب × کل", "کل ÷ مطلوب", "مطلوب − کل"])
    steps = [
        {"h": "گام ۱ — فضای نمونه", "q": "همهٔ حالت‌های ممکن چند تا است؟",
         "t": f"تعداد کل حالت‌ها: {fa(total)}"},
        {"h": "گام ۲ — حالت‌های مطلوب", "q": "حالت‌های مورد نظر ما چند تا است؟",
         "t": f"تعداد حالت‌های مطلوب: {fa(fav)}"},
        {"h": "گام ۳ — کسر احتمال", "q": "فرمول احتمال؟",
         "t": f"${{P = \\frac{{{fav}}}{{{total}}} = {_fmt(prob)}}}$ یعنی {fa(round(prob * 100))}٪"},
    ]
    f_opts, f_a = _mk(f"\\frac{{{fav}}}{{{total}}}", [f"\\frac{{{total}}}{{{fav}}}", f"\\frac{{{fav + 1}}}{{{total}}}", f"\\frac{{{fav}}}{{{total + 1}}}"])
    return _plan(
        "احتمال کلاسیک", f"احتمال با {fa(fav)} مطلوب از {fa(total)}",
        {"q": "احتمال چطور تعریف می‌شود؟", "opts": s_opts, "a": s_a,
         "why": "احتمال همیشه بین ۰ و ۱ است — اگر جواب بیرون این بازه شد، حتماً اشتباه داری!"},
        steps, {"q": "احتمال به‌صورت کسر؟", "opts": f_opts, "a": f_a, "why": "مطلوب بر کل."},
        "احتمال", f"{fa(fav)}/{fa(total)} ≈ {fa(round(prob * 100))}٪",
    )


def _guided_comb(eng, p) -> dict:
    n, r = eng.parse_int(p["n"]), eng.parse_int(p["r"])
    val = eng.combination(n, r)
    s_opts, s_a = _mk("ترکیب — ترتیب مهم نیست", ["جایگشت — ترتیب مهم است", "ضرب ساده", "توان‌رسانی"])
    steps = [
        {"h": "گام ۱ — تشخیص", "q": "آیا ترتیب انتخاب مهم است؟",
         "t": "اگر جابه‌جاییِ اعضا «همان انتخاب» باشد → ترکیب (nCr)."},
        {"h": "گام ۲ — فرمول", "q": "فرمول ترکیب را بنویس.",
         "t": f"${{{_fmt(n)}}}C_{{{_fmt(r)}}} = \\frac{{{n}!}}{{{r}!({n - r})!}}$"},
        {"h": "گام ۳ — محاسبه", "q": "ساده کن و حساب کن.",
         "t": f"حاصل = {fa(val)}"},
    ]
    f_opts, f_a = _mk(fa(val), [fa(val * math.factorial(max(r, 1))), fa(val + 1), fa(val // 2 if val > 2 else val)])
    return _plan(
        "ترکیب (انتخاب بدون ترتیب)", f"انتخاب {fa(r)} از {fa(n)}",
        {"q": "ترکیب و جایگشت چه فرقی دارند؟", "opts": s_opts, "a": s_a,
         "why": "ترکیب = انتخاب گروه؛ جایگشت = چیدمان با ترتیب."},
        steps, {"q": "تعداد حالت‌ها؟", "opts": f_opts, "a": f_a, "why": "از فرمول nCr."},
        "تعداد ترکیب‌ها", fa(val),
    )


def _guided_perm(eng, p) -> dict:
    n, r = eng.parse_int(p["n"]), eng.parse_int(p["r"])
    val = eng.permutation(n, r)
    s_opts, s_a = _mk("جایگشت — ترتیب مهم است", ["ترکیب — ترتیب مهم نیست", "جمع حالت‌ها", "تفاضل مجموعه‌ها"])
    steps = [
        {"h": "گام ۱ — تشخیص", "q": "ترتیب اهمیت دارد؟",
         "t": "چیدمان/صف/رتبه → ترتیب مهم است → جایگشت (nPr)."},
        {"h": "گام ۲ — فرمول", "q": "فرمول جایگشت؟",
         "t": f"${{{_fmt(n)}}}P_{{{_fmt(r)}}} = \\frac{{{n}!}}{{({n - r})!}}$"},
        {"h": "گام ۳ — محاسبه", "q": "حساب کن.",
         "t": f"حاصل = {fa(val)}"},
    ]
    f_opts, f_a = _mk(fa(val), [fa(val // max(math.factorial(max(r, 1)), 1)), fa(val + 2), fa(n * r)])
    return _plan(
        "جایگشت (چیدمان با ترتیب)", f"چیدمان {fa(r)} از {fa(n)}",
        {"q": "این مسئله ترکیب است یا جایگشت؟", "opts": s_opts, "a": s_a,
         "why": "کلمهٔ کلیدی «چیدمان/صف/ترتیب» یعنی جایگشت."},
        steps, {"q": "تعداد چیدمان‌ها؟", "opts": f_opts, "a": f_a, "why": "از فرمول nPr."},
        "تعداد جایگشت‌ها", fa(val),
    )


def _guided_stats(eng, p) -> dict:
    nums = eng.parse_number_list(p["text"])
    if not nums:
        raise ValueError("فهرست اعداد خالی است.")
    n = len(nums)
    mean = sum(nums) / n
    srt = sorted(nums)
    mid = n // 2
    median = float(srt[mid]) if n % 2 else (srt[mid - 1] + srt[mid]) / 2
    freq = {}
    for v in nums:
        freq[v] = freq.get(v, 0) + 1
    mode = max(freq, key=freq.get)
    s_opts, s_a = _mk("جمع ÷ تعداد", ["مرتب کردن و وسطی", "پرتکرارترین", "بزرگ‌ترین من کوچک‌ترین"])
    steps = [
        {"h": "گام ۱ — میانگین", "q": "میانگین چطور حساب می‌شود؟",
         "t": f"${{{' + '.join(_fmt(v) for v in nums)}}} = {_fmt(sum(nums))}$ و تقسیم بر {fa(n)} → میانگین = {_fmt(mean)}"},
        {"h": "گام ۲ — میانه", "q": "میانه یعنی چه؟",
         "t": f"مرتب: {', '.join(fa(v) for v in srt)} → عنصر وسط: {fa(median)}"},
        {"h": "گام ۳ — مود", "q": "مود چیست؟",
         "t": f"پرتکرارترین مقدار: {fa(mode)} ({fa(freq[mode])} بار)"},
    ]
    f_opts, f_a = _mk(fa(mean), [fa(median), fa(mode), fa(sum(nums))])
    return _plan(
        "سنجه‌های آماری (میانگین/میانه/مود)", f"تحلیل {fa(n)} داده",
        {"q": "میانگین با کدام عمل محاسبه می‌شود؟", "opts": s_opts, "a": s_a,
         "why": "میانگین حساس به دادهٔ پرت است؛ میانه مقاوم‌تر است — برای درآمد/قیمت‌ها میانه بهتر است."},
        steps, {"q": "میانگین این داده‌ها؟", "opts": f_opts, "a": f_a, "why": "جمع بر تعداد."},
        "میانگین", fa(round(mean, 4)),
    )


def _guided_percent(eng, p) -> dict:
    old, new = eng.parse_float(p["old"]), eng.parse_float(p["new"])
    if old == 0:
        raise ValueError("مقدار اولیه نمی‌تواند صفر باشد.")
    change = (new - old) / abs(old) * 100
    s_opts, s_a = _mk("(جدید − اول) ÷ اول × ۱۰۰", ["(اول − جدید) ÷ جدید", "جدید ÷ اول", "تفاضل × ۱۰۰"])
    steps = [
        {"h": "گام ۱ — مقدار تغییر", "q": "چقدر تغییر کرده؟",
         "t": f"${{{_fmt(new)} - ({_fmt(old)}) = {_fmt(new - old)}}}$"},
        {"h": "گام ۲ — نسبت به «اول»", "q": "تغییر را بر چه چیزی تقسیم کنیم؟",
         "t": f"همیشه بر مقدار «اولیه»: ${{\\frac{{{_fmt(new - old)}}}{{{_fmt(old)}}} = {_fmt((new - old) / old)}}}$"},
        {"h": "گام ۳ — درصد", "q": "در ۱۰۰ ضرب کن.",
         "t": f"تغییر = {fa(round(change, 2))}٪ ({'افزایش' if change >= 0 else 'کاهش'})"},
    ]
    f_opts, f_a = _mk(fa(round(change, 2)) + "٪", [fa(round(-change, 2)) + "٪", fa(round(change * 2, 2)) + "٪", fa(round(change / 2, 2)) + "٪"])
    return _plan(
        "درصد تغییر", f"از {fa(old)} به {fa(new)}",
        {"q": "مخرج فرمول درصد تغییر چیست؟", "opts": s_opts, "a": s_a,
         "why": "مقدار اولیه مبناست — اشتباه رایج: تقسیم بر مقدار جدید!"},
        steps, {"q": "درصد تغییر چند است؟", "opts": f_opts, "a": f_a, "why": "علامت مثبت = افزایش."},
        "درصد تغییر", fa(round(change, 2)) + "٪",
    )


def _guided_coords_distance(eng, p) -> dict:
    x1, y1 = eng.parse_float(p["x1"]), eng.parse_float(p["y1"])
    x2, y2 = eng.parse_float(p["x2"]), eng.parse_float(p["y2"])
    d = math.hypot(x2 - x1, y2 - y1)
    s_opts, s_a = _mk("رادیکال مربع تفاضل‌ها (فیثاغورس در مختصات)", ["جمع تفاضل‌ها", "تفاضل x بعلاوهٔ y", "میانگین نقاط"])
    steps = [
        {"h": "گام ۱ — تفاضل‌ها", "q": "اول چه چیزی را حساب کنیم؟",
         "t": f"${{\\Delta x = {_fmt(x2 - x1)},\\; \\Delta y = {_fmt(y2 - y1)}}}$"},
        {"h": "گام ۲ — مربع‌ها", "q": "این همان قانون معروف کدام است؟",
         "t": f"فیثاغورس! ${{d^2 = ({{\\Delta x}})^2 + ({{\\Delta y}})^2 = {_fmt((x2 - x1) ** 2 + (y2 - y1) ** 2)}}}$"},
        {"h": "گام ۳ — جذر", "q": "فاصله را بگیر.",
         "t": f"${{d = {_fmt(d)}}}$"},
    ]
    f_opts, f_a = _mk(fa(d), [fa(abs(x2 - x1) + abs(y2 - y1)), fa(d + 1), fa(abs(x2 - x1) - abs(y2 - y1))])
    return _plan(
        "فاصلهٔ دو نقطه", "فاصله در دستگاه مختصات",
        {"q": "فرمول فاصله در واقع نسخهٔ مختصاتیِ کدام قضیه است؟", "opts": s_opts, "a": s_a,
         "why": "تفاضل‌ها ساق‌های یک مثلث قائم‌الزاویهٔ فرضی‌اند!"},
        steps, {"q": "فاصلهٔ دو نقطه؟", "opts": f_opts, "a": f_a, "why": "جذر مجموع مربع تفاضل‌ها."},
        "فاصله", fa(d),
    )


# ═════════════════ راند ۱۸: پوشش کامل مبحث‌های بدون حالت معلم ═════════════════

def _guided_power(eng, p) -> dict:
    """عبارت توان‌دار — با قوانین توان گام‌به‌گام."""
    from smart_math_dashboard.math_engine import normalize_digits
    raw = normalize_digits(str(p.get("expr") or "")).strip().replace("^", "**")
    if not raw:
        raise ValueError("عبارت خالی است.")
    if any(ch.isalpha() for ch in raw):
        raise ValueError("فعلاً فقط عبارت عددی (بدون x) پشتیبانی می‌شود.")
    if not all(ch.isdigit() or ch in "+-*/(). " for ch in raw):
        raise ValueError("عبارت نامعتبر است — فقط اعداد، ^، *، /، +، − و پرانتز.")
    expr_fa = raw.replace("**", "^").replace(" ", "")
    try:
        val = _safe_eval_numeric(raw)
    except ZeroDivisionError:
        raise ValueError("تقسیم بر صفر!")
    except Exception:
        raise ValueError("عبارت نامعتبر است.")
    if abs(val - round(val)) < 1e-9:
        val = int(round(val))
    s_opts, s_a = _mk("ضرب با پایهٔ برابر → جمع توان‌ها", ["توان در توان → جمع", "جمع پایه‌ها", "تفاضل توان‌ها"])
    steps = [
        {"h": "گام ۱ — شناسایی پایه و توان", "q": "در $2^3$ پایه و توان کدام‌اند؟",
         "t": "عدد پایین (۲) «پایه» و عدد بالا (۳) «توان» است؛ یعنی $2 \\times 2 \\times 2$."},
        {"h": "گام ۲ — قوانین توان", "q": "$a^m \\times a^n$ چه می‌شود؟",
         "t": "با پایهٔ برابر، توان‌ها جمع می‌شوند: $a^{m+n}$؛ توانِ توان ضرب می‌شود: $(a^m)^n = a^{mn}$."},
        {"h": "گام ۳ — محاسبه", "q": "حالا عبارت را حساب کن.",
         "t": f"${{{expr_fa} = {_fmt(val)}}}$"},
    ]
    f_opts, f_a = _mk(fa(val), [fa(val + 1), fa(val * 2), fa(max(0, val - 1))])
    return _plan(
        "توان و قوانینش", f"محاسبهٔ ${expr_fa}$",
        {"q": "برای ساده‌کردن $a^m \\times a^n$ چه می‌کنیم؟", "opts": s_opts, "a": s_a,
         "why": "ضرب با پایهٔ برابر یعنی تکرارِ فاکتورها → توان‌ها جمع می‌شوند."},
        steps, {"q": f"حاصل ${expr_fa}$ چند است؟", "opts": f_opts, "a": f_a, "why": "مثل همیشه گام‌به‌گام ضرب کن."},
        "نتیجه", fa(val),
    )


def _guided_sqrt(eng, p) -> dict:
    x = eng.parse_float(p.get("x"))
    if x < 0:
        raise ValueError("جذر عدد منفی در اعداد حقیقی تعریف نشده است.")
    perfect = float(x).is_integer() and math.isqrt(int(x)) ** 2 == int(x)
    val_f = float(math.isqrt(int(x))) if perfect else math.sqrt(x)
    near = int(math.sqrt(x)) if x >= 1 else 0
    s_opts, s_a = _mk("عددی که مربعش برابر x است", ["نصف x", "x منهای یک", "دو برابر x"])
    if perfect:
        step3_t = f"$\\sqrt{{{_fmt(x)}}} = {_fmt(val_f)}$ — عدد کامل مجذور است!"
    else:
        step3_t = f"جواب دقیق: $\\sqrt{{{_fmt(x)}}} = {_fmt(round(val_f, 4))}$ (عدد گنگ — بین {fa(near)} و {fa(near + 1)})"
    steps = [
        {"h": "گام ۱ — مفهوم جذر", "q": "$\\sqrt{x}$ یعنی چه؟",
         "t": "عددی که وقتی در خودش ضرب شود، $x$ می‌دهد؛ $\\sqrt{49} = 7$ چون $7 \\times 7 = 49$."},
        {"h": "گام ۲ — تخمین", "q": "جواب بین کدام دو عدد است؟",
         "t": f"می‌دانیم ${fa(near)}^2 = {fa(near * near)}$ و ${fa(near + 1)}^2 = {fa((near + 1) * (near + 1))}$ پس جواب بین این دو است."},
        {"h": "گام ۳ — نتیجه", "q": "جذر را بگیر.",
         "t": step3_t},
    ]
    f_opts, f_a = _mk(fa(round(val_f, 4)), [fa(near), fa(near + 1), fa(round(val_f * 2, 2))])
    return _plan(
        "جذر گرفتن", f"جذر {fa(x)}",
        {"q": "$\\sqrt{x}$ یعنی چه عددی؟", "opts": s_opts, "a": s_a,
         "why": "جذر عملِ معکوسِ مربع گرفتن است."},
        steps, {"q": f"$\\sqrt{{{fa(x)}}}$ چند است؟", "opts": f_opts, "a": f_a,
         "why": "مربعِ جواب باید دقیقاً یا نزدیک x شود."},
        "جذر", fa(round(val_f, 4)),
    )


def _guided_nth_root(eng, p) -> dict:
    x = eng.parse_float(p.get("x"))
    n = int(eng.parse_float(p.get("n", 2)))
    if n < 2:
        raise ValueError("ریشه باید حداقل ۲ باشد.")
    if x < 0 and n % 2 == 0:
        raise ValueError("ریشهٔ زوج از عدد منفی در اعداد حقیقی تعریف نشده است.")
    val = math.copysign(abs(x) ** (1 / n), x) if x < 0 and n % 2 == 1 else x ** (1 / n)
    sym = f"\\sqrt[{n}]{{{fa(x)}}}" if n != 2 else f"\\sqrt{{{fa(x)}}}"
    s_opts, s_a = _mk(f"عددی که توان {fa(n)}ش برابر x است", ["عددی که n بار جمع شود x شود", "x تقسیم بر n", "n امین بخش x"])
    steps = [
        {"h": "گام ۱ — مفهوم ریشهٔ nام", "q": f"$\\sqrt[{n}]{{x}}$ یعنی چه؟",
         "t": f"عددی که به توان {fa(n)} برسد، $x$ می‌دهد؛ $\\sqrt[3]{{27}} = 3$ چون $3^3 = 27$."},
        {"h": "گام ۲ — امتحان عدد", "q": "کاندید را امتحان کن.",
         "t": f"تخمین اولیه: {_fmt(round(val, 3))} — با توان {fa(n)} گرفتن چک کن."},
        {"h": "گام ۳ — نتیجه", "q": "ریشه را بنویس.",
         "t": f"${{{sym} = {_fmt(round(val, 6))}}}$"},
    ]
    f_opts, f_a = _mk(fa(round(val, 4)), [fa(round(val + 1, 2)), fa(round(x / n, 2)), fa(round(val * n, 2))])
    return _plan(
        f"ریشهٔ {fa(n)}ام", f"محاسبهٔ {sym}",
        {"q": f"ریشهٔ {fa(n)}ام یعنی چه عددی؟", "opts": s_opts, "a": s_a,
         "why": "ریشهٔ nام معکوسِ توان n است."},
        steps, {"q": f"{sym} چند است؟", "opts": f_opts, "a": f_a, "why": "جواب را به توان n برسان تا چک کنی."},
        "ریشه", fa(round(val, 4)),
    )


def _guided_coords_midpoint(eng, p) -> dict:
    x1, y1 = eng.parse_float(p["x1"]), eng.parse_float(p["y1"])
    x2, y2 = eng.parse_float(p["x2"]), eng.parse_float(p["y2"])
    mx, my = (x1 + x2) / 2, (y1 + y2) / 2
    s_opts, s_a = _mk("میانگین هر مختصه جداگانه", ["تفاضل مختصه‌ها", "جمع همهٔ عددها", "ضرب مختصه‌ها"])
    steps = [
        {"h": "گام ۱ — میانگین xها", "q": "مختصهٔ x نقطهٔ میانی؟",
         "t": f"${{x_m = \\frac{{{_fmt(x1)} + {_fmt(x2)}}}{{2}} = {_fmt(mx)}}}$"},
        {"h": "گام ۲ — میانگین yها", "q": "مختصهٔ y نقطهٔ میانی؟",
         "t": f"${{y_m = \\frac{{{_fmt(y1)} + {_fmt(y2)}}}{{2}} = {_fmt(my)}}}$"},
        {"h": "گام ۳ — نقطهٔ میانی", "q": "چرا میانگین؟",
         "t": "نقطهٔ میانی دقیقاً وسط پاره‌خط است؛ یعنی از دو سر فاصلهٔ برابر دارد → میانگین مختصه‌ها."},
    ]
    f_opts, f_a = _mk(f"({fa(mx)}, {fa(my)})", [f"({fa(x2 - x1)}, {fa(y2 - y1)})", f"({fa(mx + 1)}, {fa(my)})", f"({fa(y1)}, {fa(x2)})"])
    return _plan(
        "نقطهٔ میانی", "نقطهٔ وسط پاره‌خط در مختصات",
        {"q": "نقطهٔ میانی چگونه حساب می‌شود؟", "opts": s_opts, "a": s_a,
         "why": "فاصلهٔ برابر از دو سر یعنی دقیقاً میانگین."},
        steps, {"q": "نقطهٔ میانی کدام است؟", "opts": f_opts, "a": f_a,
         "why": "جفت‌مرتب (میانگین xها، میانگین yها)."},
        "میانی", f"({fa(mx)}, {fa(my)})",
    )


# ═════════════════════════════ دیسپچ ═════════════════════════════

_BUILDERS = {
    "linear": _guided_linear,
    "quadratic": _guided_quadratic,
    "poly_factor": _guided_poly_factor,
    "gcd": _guided_gcd,
    "lcm": _guided_lcm,
    "prime_factors": _guided_prime_factors,
    "fraction": _guided_fraction,
    "divisors_full": _guided_divisors,
    "pyth_c": _guided_pyth_c,
    "pyth_b": _guided_pyth_b,
    "triangle_type": _guided_triangle_type,
    "circle_central_to_inscribed": _guided_circle_inscribed,
    "probability": _guided_probability,
    "comb": _guided_comb,
    "perm": _guided_perm,
    "stats_summary": _guided_stats,
    "percent_change": _guided_percent,
    "coords_distance": _guided_coords_distance,
    # راند ۱۸: پوشش کامل مبحث‌ها
    "power_expr": _guided_power,
    "sqrt": _guided_sqrt,
    "nth_root": _guided_nth_root,
    "coords_midpoint": _guided_coords_midpoint,
}


def build_guided_plan(action: str, params: dict) -> dict | None:
    """نقشهٔ سقراطی برای عملیات؛ None یعنی پشتیبانی نشده (فالبک به جواب سریع)."""
    builder = _BUILDERS.get(action)
    if builder is None:
        return None
    eng = _get_engine()
    return _md_deep(builder(eng, params or {}))


def _get_engine():
    from smart_math_dashboard import math_engine
    return math_engine
