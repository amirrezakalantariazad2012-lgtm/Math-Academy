"""راند ۳۸ — حل‌گر هوشمند ترکیبی (Hybrid Smart Solver — Orchestrator)
=======================================================================
معماری:

  User Question
        ↓
  Question Analyzer (solver_analysis)
        ↓
  Grade Detection  →  فقط ۷ / ۸ / ۹ (grade_policy)
        ↓
  Topic / Type / Difficulty Detection
        ↓
  Smart Cache (solver_cache)  ← کلید شامل پایه
        ↓  (miss)
  AI Solver  ← فقط اگر آنلاین + پیکربندی + مهمان نباشد؛ timeout کوتاه
        ↓  validate_ai_result
  Local Algorithm Engine (local_solvers)
        ↓
  Local Database (solver_knowledge — per-grade)
        ↓
  Educational Guidance  ← هرگز خطای خام به کاربر نشان داده نمی‌شود

خروجی استاندارد (قرارداد مشترک همهٔ موتورها):
  { ok, grade, topic, topicFa, questionType, difficulty, answer, steps[],
    explanation, hints[], commonMistakes[], source, confidence, mode }

mode ∈ ai | local_algorithm | local_database | cache | guidance
"""
from __future__ import annotations

import json
import logging
import re
import socket
import time
from urllib.parse import urlparse

from backend.grade_policy import (CURRICULUM, grade_label_fa,
                                  normalize_grade)
from backend.solver_analysis import analyze_cached
from backend.solver_cache import cache_key, get as cache_get, put as cache_put

logger = logging.getLogger("hybrid.solver")

# ── تنظیمات AI برای حل‌گر: شکست سریع، بدون retry ──
SOLVER_AI_TIMEOUT_SEC = 22
SOLVER_AI_RETRIES = 0

# ── سلامت AI در حافظه: بعد از هر شکست شبکه، برای این مدت AI مستقیم skip می‌شود ──
_AI_BACKOFF_SEC = 60
_ai_state = {"last_fail": 0.0, "last_ok": 0.0, "model": ""}

# وضعیت لحظه‌ایِ درخواست فعال — برای اطلاع فرانت از مسیرِ حل
LAST_MODE: str | None = None

MSG_LOCAL_READY = "پاسخ با موتور حل داخلی آماده شد."
MSG_AI_FALLBACK_LOCAL = "اتصال به هوش مصنوعی برقرار نشد؛ از حل‌گر داخلی استفاده شد."
MSG_GUIDANCE = "فعلاً نتوانستم این سؤال را کامل حل کنم؛ این راهنمای کلی را امتحان کن."
MSG_NEED_GRADE = "برای حل سؤال، ابتدا پایهٔ تحصیلی‌ات را در پروفایل انتخاب کن (۷، ۸ یا ۹)."

# ── پرامپت AI ساخت‌یافته — خروجی JSON الزامی، پایه‌محور ──
AI_SOLVE_SYSTEM = (
    "تو معلم ریاضی پایهٔ متوسطهٔ اول (هفتم، هشتم، نهم) هستی و فقط بر اساس سرفصل "
    "کتاب درسی ایران پایهٔ مشخص‌شده پاسخ می‌دهی. هیچ محتوای خارج از سرفصل آن پایه "
    "استفاده نکن (مثلاً برای هفتم دلتا یا تابع خطی ممنوع). "
    "فقط و فقط یک JSON معتبر به زبان فارسی برگردان، بدون هیچ متن اضافه:\n"
    '{"answer": "جواب نهایی کوتاه", '
    '"steps": ["گام ۱", "گام ۲", ...], '
    '"explanation": "توضیح آموزشی ۲ تا ۴ جمله‌ای", '
    '"hints": ["راهنما ۱", "راهنما ۲", "راهنما ۳"], '
    '"commonMistakes": ["اشتباه رایج ۱", "اشتباه رایج ۲"]}\n'
    "مرحله‌ها را کامل و قابل فهم برای دانش‌آموز بنویس و محاسبات را درست انجام بده."
)


# ═══ وضعیت AI ═══

def ai_configured() -> bool:
    try:
        from backend.chat_ai import get_chat_config
        return bool(get_chat_config()["configured"])
    except Exception:
        return False


def ai_recently_failed() -> bool:
    return (time.time() - _ai_state["last_fail"]) < _AI_BACKOFF_SEC


def ai_status(probe: bool = False) -> dict:
    """وضعیت دوست‌داشتنی AI برای UI — بدون هیچ جزئیات فنی."""
    configured = ai_configured()
    model = ""
    try:
        from backend.chat_ai import get_chat_config
        model = get_chat_config().get("model") or ""
    except Exception:
        pass
    available = configured and not ai_recently_failed()
    if configured and probe and not ai_recently_failed():
        ok = _probe_network()
        available = ok
        if ok:
            _ai_state["last_ok"] = time.time()
    return {
        "configured": configured,
        "available": available,
        # آفلاین از دید UI یعنی «AI در دسترس نیست» — کلید پیکربندی نشده هم همین حالت است
        "offline": not configured,
        "model": model,
        "message": "" if available else (
            "اتصال به هوش مصنوعی در دسترس نیست — حل‌گر داخلی آمادهٔ خدمت است."
        ),
    }


def _probe_network(timeout: float = 3.0) -> bool:
    """Health check واقعی شبکه (نه navigator.onLine!) — اتصال TCP به API host."""
    try:
        from backend.chat_ai import get_chat_config
        base = get_chat_config().get("api_base") or ""
        host = urlparse(base).hostname
        if not host:
            return False
        # timeout فقط برای همین اتصال — setdefaulttimeoutِ سراسری فرایند تغییر نمی‌کند
        socket.getaddrinfo(host, 443, proto=socket.IPPROTO_TCP)
        s = socket.create_connection((host, 443), timeout=timeout)
        s.close()
        return True
    except Exception:
        return False


def _mark_ai_fail() -> None:
    _ai_state["last_fail"] = time.time()


def _mark_ai_ok(model: str) -> None:
    _ai_state["last_ok"] = time.time()
    _ai_state["model"] = model or _ai_state["model"]


# ═══ مسیر AI ═══

def _try_ai(grade: str, profile: dict, user_id: int) -> dict | None:
    """تماس AI با timeout کوتاه و بدون retry → خروجی استاندارد یا None.
    هر شکست (شبکه/timeout/خطا/پاسخ نامعتبر) به فالبک محلی می‌رود."""
    if user_id and int(user_id) <= 0:
        return None
    if not ai_configured() or ai_recently_failed():
        return None
    try:
        from backend.chat_ai import _api_post_json, _runinfra_headers, get_chat_config
        cfg = get_chat_config()
        url = f"{cfg['api_base']}/chat/completions"
        headers = _runinfra_headers(cfg["api_key"])

        kb_block = ""
        try:
            from backend.solver_kb_context import build_solver_kb_block, get_user_grade_and_sampad
            u_grade, is_sampad = get_user_grade_and_sampad(user_id)
            kb_block = build_solver_kb_block(
                "", {"text": profile.get("text", "")}, u_grade, is_sampad, max_chars=500)
        except Exception:
            kb_block = ""

        user_prompt = (
            f"پایهٔ دانش‌آموز: {grade_label_fa(grade)} — فقط مطابق سرفصل همین پایه حل کن.\n"
            f"سرفصل: {CURRICULUM.get(grade, '')}\n"
        )
        # راند ۴۱ — لنگرِ محتوای کتاب‌محور (شناسهٔ پایدار معنایی، همان پایه)
        try:
            from backend.content_map import resolve_context
            ctx = resolve_context(grade, profile.get("text", "")) or {}
            if ctx.get("semanticId"):
                user_prompt += (
                    f"لنگر محتوا: {ctx['semanticId']} "
                    f"(فصل {ctx.get('chapterNum')}: {ctx.get('chapterTitle')}) — "
                    f"سؤال فقط به همین مبحثِ همین پایه تعلق دارد.\n"
                )
        except Exception:
            ctx = {}
        user_prompt += f"متن سؤال: {profile.get('text', '')}\n"
        if kb_block:
            user_prompt += kb_block + "\n"
        user_prompt += "پاسخ را فقط به صورت JSON طبق قالب گفته‌شده بده."

        payload = {
            "model": cfg.get("model") or "",
            "messages": [
                {"role": "system", "content": AI_SOLVE_SYSTEM},
                {"role": "user", "content": user_prompt},
            ],
            "temperature": 0.3,
            "max_tokens": 4096,
        }
        # reasoning_effort فقط برای ارائه‌دهندهٔ runinfra معتبر است (منطق مشترک با chat_ai._ai_chat)
        if cfg.get("provider") == "runinfra":
            payload["reasoning_effort"] = "medium"
        body = _api_post_json(
            url, payload, headers,
            timeout=SOLVER_AI_TIMEOUT_SEC, retries=SOLVER_AI_RETRIES,
        )
        content = ""
        choices = body.get("choices") or []
        if choices and isinstance(choices[0], dict):
            msg = choices[0].get("message") or {}
            content = (msg.get("content") or "").strip()
        model_used = body.get("model") or cfg.get("model") or ""
        if not content:
            _mark_ai_fail()
            return None
        parsed = _parse_ai_json(content)
        if not parsed:
            _mark_ai_fail()
            return None
        result = _normalize_ai_result(parsed, grade, profile, model_used)
        if not _validate_ai_result(result, grade, profile):
            _mark_ai_fail()
            return None
        _mark_ai_ok(model_used)
        result["mode"] = "ai"
        result["source"] = "ai"
        return result
    except Exception as exc:  # شبکه/timeout/HTTP/هر چیز دیگر → فالبک محلی
        logger.warning("AI solver attempt failed → local fallback: %s", type(exc).__name__)
        _mark_ai_fail()
        return None


def _parse_ai_json(content: str) -> dict | None:
    """JSON را از پاسخ مدل بیرون می‌کشد (با حاشیه‌های احتمالی)."""
    content = content.strip()
    if content.startswith("```"):
        content = re.sub(r"^```[a-zA-Z]*\s*", "", content)
        content = re.sub(r"\s*```$", "", content).strip()
    try:
        data = json.loads(content)
        if isinstance(data, dict):
            return data
    except json.JSONDecodeError:
        pass
    # اسکن آکولاد متوازن (با درنظرگرفتن رشته‌ها) — نه regex حریصانه که متنِ بعد از JSON را هم می‌بلعید
    starts = [i for i, ch in enumerate(content) if ch == "{"]
    for start in starts:
        depth, in_str, esc = 0, False, False
        for i in range(start, len(content)):
            ch = content[i]
            if in_str:
                if esc:
                    esc = False
                elif ch == "\\":
                    esc = True
                elif ch == '"':
                    in_str = False
                continue
            if ch == '"':
                in_str = True
            elif ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    try:
                        data = json.loads(content[start:i + 1])
                        if isinstance(data, dict):
                            return data
                    except json.JSONDecodeError:
                        pass
                    break
    return None


def _normalize_ai_result(parsed: dict, grade: str, profile: dict, model: str) -> dict:
    def _as_list(val):
        if val is None:
            return []
        if isinstance(val, list):
            return [str(x) for x in val if str(x).strip()]
        return [str(val)] if str(val).strip() else []

    return {
        "grade": grade,
        "topic": profile.get("topic") or "",
        "topicFa": profile.get("topicFa") or "ریاضی",
        "questionType": profile.get("questionType") or "general",
        "difficulty": profile.get("difficulty") or "easy",
        "answer": str(parsed.get("answer") or "").strip(),
        "steps": _as_list(parsed.get("steps")),
        "explanation": str(parsed.get("explanation") or "").strip(),
        "hints": _as_list(parsed.get("hints")),
        "commonMistakes": _as_list(parsed.get("commonMistakes")),
        "source": "ai",
        "model": model,
        "confidence": 0.9,
    }


# ═══ اعتبارسنجی پاسخ AI — صرف پاسخ دادن کافی نیست ═══

_FORBIDDEN_HINTS: dict[str, tuple] = {
    # نشانه‌های محتوای خارج از سرفصل پایه — بررسی سبک و فقط برای رد پاسخ‌های آشکارا نامرتبط
    "7": ("دلتا", "مبیّن", "متبایه", "تابع خطی", "شیب خط", "ض‌ض‌ض", "هم‌نهشتی", "لگاریتم"),
    "8": ("لگاریتم", "دنبالهٔ هندسی پیشرفته", "حد و پیوستگی"),
    "9": ("مثلثات", "سینوس", "کسینوس", "تانژانت", "لگاریتم"),
}


def _validate_ai_result(result: dict, grade: str, profile: dict) -> bool:
    """۱) فیلدهای الزامی ۲) جواب نباید خالی باشد ۳) گام/توضیح موجود
    ۴) نشانهٔ محتوای پایهٔ دیگر ۵) چک عددی با موتور محلی وقتی ممکن است."""
    if not isinstance(result, dict):
        return False
    answer = (result.get("answer") or "").strip()
    if not answer or len(answer) > 600:
        return False
    has_body = bool(result.get("steps")) or bool(result.get("explanation"))
    if not has_body:
        return False
    for key in ("steps", "hints", "commonMistakes"):
        if not isinstance(result.get(key), list):
            return False
    # نشانهٔ محتوای پایهٔ دیگر در متن جواب (فقط ردِ آشکارا)
    forbidden = _FORBIDDEN_HINTS.get(str(grade)) or ()
    text_blob = f"{answer} {result.get('explanation') or ''}"
    for word in forbidden:
        if word in text_blob:
            return False
    # چک عددی متقاطع: اگر موتور محلی هم جواب عددی دارد، باید سازگار باشد
    try:
        from backend.local_solvers import solve_locally
        local = solve_locally(dict(profile), None)
        if local and local.get("answer"):
            nums_ai = _answer_values(result.get("answer") or "")
            nums_local = _answer_values(str(local.get("answer") or ""))
            if nums_ai and nums_local:
                # اعدادِ جواب نهایی دو طرف باید با هم بخوانند (۱e-6) — یک عدد مشترکِ هرجا کافی نیست
                if not _numbers_agree(nums_ai, nums_local):
                    logger.info("AI/local numeric mismatch → reject AI result")
                    return False
    except Exception:
        pass
    return True


_FA_NUM_MAP = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩٫", "01234567890123456789.", "٬")


def _numbers_in(text: str) -> list[float]:
    """همهٔ اعداد متن — با ارقام فارسی/عربی، «٫» ممیز و «٬» جداکنندهٔ هزارگان."""
    s = str(text or "").translate(_FA_NUM_MAP)
    # 1,250 → 1250 (گروه‌بندی)؛ 1,5 یا 0,5 → 1.5 / 0.5 (ممیز اعشار)
    s = re.sub(r"(?<=\d),(?=\d{3}(?!\d))", "", s)
    out = []
    for m in re.findall(r"-?\d+(?:[.,]\d+)?", s):
        try:
            out.append(float(m.replace(",", ".")))
        except ValueError:
            continue
    return out


def _answer_part(text: str) -> str:
    """بخشِ «جواب نهایی» متن: سمت راست تساوی، وگرنه آخرین جمله."""
    t = str(text or "")
    if "=" in t:
        return " ".join(t.split("=")[1:])
    segs = re.split(r"\n+|(?<=[.؟!؛])\s+", t)
    return segs[-1] if segs else t


def _answer_values(text: str) -> list[float]:
    """مقدار عددی جواب نهایی: کسر a/b به عدد تبدیل و درصد به کسر از ۱۰۰ می‌شود."""
    s = str(_answer_part(text)).translate(_FA_NUM_MAP)
    vals: list[float] = []

    def _frac(m):
        try:
            b = float(m.group(2))
            if b:
                vals.append(float(m.group(1)) / b)
        except ValueError:
            pass
        return " "

    s = re.sub(r"(-?\d+(?:\.\d+)?)\s*/\s*(-?\d+(?:\.\d+)?)", _frac, s)
    for num, pct in re.findall(r"(-?\d+(?:\.\d+)?)(\s*(?:[%٪]|درصد))?", s):
        v = float(num)
        vals.append(v / 100 if pct else v)
    return sorted(set(vals))


def _numbers_agree(a: list[float], b: list[float], tol: float = 1e-6) -> bool:
    """همهٔ اعداد جواب نهاییِ دو طرف باید جفت شوند (تطابق یک‌به‌یک، تلورانس ۱e-6 نسبی)."""
    xs, ys = sorted(set(a)), sorted(set(b))
    if not xs or not ys:
        return False
    used = [False] * len(ys)
    for x in xs:
        hit = None
        for i, y in enumerate(ys):
            if not used[i] and abs(x - y) <= tol * max(1.0, abs(x), abs(y)):
                hit = i
                break
        if hit is None:
            return False
        used[hit] = True
    return all(used)


# ═══ مسیر محلی ═══

def _try_local_algorithm(profile: dict, knowledge_entry: dict | None) -> dict | None:
    try:
        from backend.local_solvers import solve_locally
        result = solve_locally(profile, knowledge_entry)
        if result:
            result["mode"] = "local_algorithm"
            result["userMessage"] = MSG_LOCAL_READY
        return result
    except Exception:
        logger.exception("local algorithm engine failed")
        return None


def _try_local_database(profile: dict) -> dict | None:
    try:
        from backend.solver_knowledge import search
        entry = search(
            profile.get("grade"), profile.get("text") or "",
            topic=profile.get("topic"), question_type=profile.get("questionType"),
        )
        if not entry:
            return None
        return {
            "grade": profile.get("grade"),
            "topic": entry.get("topic"),
            "topicFa": entry.get("subtopic") or profile.get("topicFa"),
            "questionType": entry.get("questionType") or profile.get("questionType"),
            "difficulty": entry.get("difficulty") or profile.get("difficulty"),
            "answer": entry.get("answer") or "",
            "steps": entry.get("steps") or [],
            "explanation": entry.get("explanation") or "",
            "hints": entry.get("hints") or [],
            "commonMistakes": entry.get("commonMistakes") or [],
            "source": "local_database",
            "mode": "local_database",
            "engine": "knowledge_base",
            "confidence": 0.75,
            "curriculum": entry.get("curriculum") or "",
            "userMessage": MSG_LOCAL_READY,
        }
    except Exception:
        logger.exception("local knowledge database failed")
        return None


def _guidance_result(profile: dict, grade: str) -> dict:
    """آخرین پناه — هنوز هم خروجی آموزشی استاندارد است، نه خطا."""
    return {
        "ok": True,
        "grade": grade,
        "topic": profile.get("topic") or "",
        "topicFa": profile.get("topicFa") or "ریاضی",
        "questionType": profile.get("questionType") or "general",
        "difficulty": profile.get("difficulty") or "easy",
        "answer": "",
        "steps": [
            "سؤال را دوباره بخوان و داده‌ها و خواسته را جدا بنویس.",
            "مشخص کن به کدام فصل کتاب مربوط است و فرمول‌های آن فصل را مرور کن.",
            "یک مسئلهٔ مشابه ساده‌تر از همان فصل حل کن، بعد برگرد.",
        ],
        "explanation": MSG_GUIDANCE,
        "hints": [
            "از ابزارهای تخصصی همان مبحث در همین صفحه استفاده کن — دقیق‌تر جواب می‌دهند.",
            "از معلم هوش مصنوعی در چت بپرس وقتی اینترنت برقرار است.",
        ],
        "commonMistakes": [],
        "source": "guidance",
        "mode": "guidance",
        "confidence": 0.2,
        "userMessage": MSG_GUIDANCE,
    }


# ═══ ورودی اصلی ═══

def solve_question(user_id: int, grade, text: str, *,
                   allow_ai: bool = True) -> dict:
    """حل ترکیبی سؤال — همیشه ok:true با schema استاندارد برمی‌گرداند.
    هیچ مسیری از این تابع به خطای خام ختم نمی‌شود."""
    global LAST_MODE
    user_id = int(user_id or 0)
    # ۱) تشخیص پایه — فقط ۷/۸/۹؛ برای کاربر واردشده، پایهٔ DB مرجع است
    g = normalize_grade(grade)
    if g is None and user_id > 0:
        g = _grade_of_user(user_id)
    if g is None:
        profile = {"text": text, "grade": None}
        return {
            "ok": False,
            "grade": None,
            "error": MSG_NEED_GRADE,
            "mode": "guidance",
            "source": "guidance",
        }

    # ۲) تحلیل سؤال
    profile = analyze_cached(g, text or "")

    # ۳) کش هوشمند — سؤال تکراری بدون تماس AI
    key = cache_key(g, profile.get("topic"), profile.get("text") or "")
    cached = cache_get(g, key)
    if cached:
        out = dict(cached)
        out["ok"] = True
        out["userMessage"] = "پاسخ از حافظهٔ هوشمند برنامه آماده شد."
        LAST_MODE = "cache"
        return out

    # ۴) AI Solver (اولویت اول) — فقط آنلاین/پیکربندی‌شده/غیرمهمان
    ai_result = None
    if allow_ai and user_id > 0:
        ai_result = _try_ai(g, profile, user_id)

    result = None
    fallback_notice = ""
    ai_attempted = bool(allow_ai and user_id > 0)
    if ai_result:
        result = ai_result
    else:
        # ۵) Local Algorithm Engine
        kb_entry = None
        try:
            from backend.solver_knowledge import search as kb_search
            kb_entry = kb_search(
                g, profile.get("text") or "",
                topic=profile.get("topic"), question_type=profile.get("questionType"),
            )
        except Exception:
            kb_entry = None
        result = _try_local_algorithm(profile, kb_entry)
        if not result:
            # ۶) Local Database (بانک دانش per-grade)
            result = _try_local_database(profile)
        # راند ۴۳: پیام «اتصال AI برقرار نشد» فقط وقتی AI واقعاً تلاش کرده و شکست خورده —
        # نه وقتی اصلاً اجازهٔ AI نداشته (مهمان/آفلاین)
        if not result and ai_attempted and ai_configured():
            fallback_notice = MSG_AI_FALLBACK_LOCAL

    # ۷) راهنمای آموزشی — آخرین پناه (هرگز خطای خام)
    if not result:
        result = _guidance_result(profile, g)

    result["ok"] = True
    if fallback_notice and result.get("mode") != "ai":
        result["userMessage"] = fallback_notice
    elif result.get("mode") == "ai":
        result["userMessage"] = ""
    result.setdefault("userMessage", MSG_LOCAL_READY)

    # ۸) کش — فقط نتیجه‌های واقعی (نه guidance)
    try:
        cache_put(g, key, profile.get("topic"), profile.get("questionType"), result)
    except Exception:
        logger.exception("cache put failed")

    LAST_MODE = result.get("mode")
    return result


def _grade_of_user(user_id: int) -> str | None:
    """پایه از DB — مرجع سرور؛ پایهٔ نامعتبر → None (بدون فالبک به پایهٔ دیگر)."""
    try:
        from backend.math_api import _resolve_user_grade
        grade, _admin = _resolve_user_grade(int(user_id))
        return normalize_grade(grade)
    except Exception:
        return None
