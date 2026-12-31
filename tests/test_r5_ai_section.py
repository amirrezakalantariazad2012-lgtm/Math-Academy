"""راند ۵ — بخش AI: حالت‌های خرابی Gemini (mock) و رگرسیون نقص‌های پیدا‌شده.

هیچ شبکهٔ واقعی و هیچ کلید واقعی لازم نیست؛ HTTP روی requests.post جعل می‌شود.
پوشش: timeout، 429 (+Retry-After)، 500، JSON خراب، پاسخ خالی، بدون کلید،
MAX_TOKENS، استخراج JSON متوازن، گارد sympy (معادله ≠ برابری غلط)،
خطای معلم سقراطی، هینت، طوطی، تولید سؤال و حل‌گر.
"""
from __future__ import annotations

import json

import pytest
import requests

from backend import gemini_api


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    gemini_api.clear_cache()
    gemini_api._CALL_TIMES.clear()
    gemini_api._DAY.update(date="", count=0)
    monkeypatch.setattr(gemini_api.time, "sleep", lambda *_: None)
    yield
    gemini_api.clear_cache()


class _Resp:
    def __init__(self, status=200, body=None, headers=None, raw=None):
        self.status_code = status
        self._body = body
        self.headers = headers or {}
        self.text = raw if raw is not None else json.dumps(body or {})

    def json(self):
        if self._body is None:
            raise ValueError("not json")
        return self._body


def _ok(text="سلام! 🦜", finish="STOP"):
    return {"candidates": [{"content": {"parts": [{"text": text}]},
                            "finishReason": finish}]}


def _mock(monkeypatch, handler):
    calls = []

    def fake(url, json=None, headers=None, timeout=None):
        calls.append(url)
        return handler(len(calls))

    monkeypatch.setattr(requests, "post", fake)
    return calls


def _fa(text: str) -> bool:
    return any("\u0600" <= ch <= "\u06ff" for ch in str(text))


# ─── حالت‌های خرابی دروازه ──────────────────────────────────────────────

def test_no_key_persian_everywhere():
    with pytest.raises(gemini_api.GeminiError) as e:
        gemini_api.generate([{"role": "user", "content": "سلام"}])
    assert e.value.kind == "not_configured" and _fa(e.value.message_fa)


def test_timeout_kind_and_persian(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")

    def boom(url, json=None, headers=None, timeout=None):
        raise requests.Timeout("slow")

    monkeypatch.setattr(requests, "post", boom)
    with pytest.raises(gemini_api.GeminiError) as e:
        gemini_api.generate([{"role": "user", "content": "x"}], retries=0)
    assert e.value.kind == "timeout" and _fa(e.value.message_fa)


def test_429_retry_after_long_no_retry(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    calls = _mock(monkeypatch, lambda n: _Resp(
        429, {"error": {"message": "quota"}}, headers={"Retry-After": "60"}))
    with pytest.raises(gemini_api.GeminiError) as e:
        gemini_api.generate([{"role": "user", "content": "x"}], retries=2)
    assert e.value.kind == "quota" and len(calls) == 1  # صبر ۶۰ث در درخواست نمی‌گنجد


def test_500_retries_then_persian(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    calls = _mock(monkeypatch, lambda n: _Resp(500, {"error": {"message": "boom"}}))
    with pytest.raises(gemini_api.GeminiError) as e:
        gemini_api.generate([{"role": "user", "content": "x"}], retries=1)
    assert e.value.kind == "server" and _fa(e.value.message_fa) and len(calls) == 2
    # بودجه به‌ازای هر تلاش واقعی شمرده می‌شود
    assert len(gemini_api._CALL_TIMES) == 2


def test_malformed_json_body_and_empty_response(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    _mock(monkeypatch, lambda n: _Resp(200, None, raw="<html>oops"))
    with pytest.raises(gemini_api.GeminiError) as e:
        gemini_api.generate([{"role": "user", "content": "x"}])
    assert e.value.kind == "bad_response" and _fa(e.value.message_fa)

    _mock(monkeypatch, lambda n: _Resp(200, {"candidates": []}))
    with pytest.raises(gemini_api.GeminiError) as e:
        gemini_api.generate([{"role": "user", "content": "x"}])
    assert e.value.kind == "bad_response"

    _mock(monkeypatch, lambda n: _Resp(200, _ok("   ")))
    with pytest.raises(gemini_api.GeminiError):
        gemini_api.generate([{"role": "user", "content": "x"}])


def test_max_tokens_truncated_flag_and_json_rejected(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    _mock(monkeypatch, lambda n: _Resp(200, _ok('{"reply":"نیمه', finish="MAX_TOKENS")))
    result = gemini_api.generate([{"role": "user", "content": "x"}])
    assert result.truncated is True
    with pytest.raises(gemini_api.GeminiError) as e:
        gemini_api.generate_json([{"role": "user", "content": "x"}],
                                 schema={"type": "OBJECT"})
    assert e.value.kind == "bad_response"


def test_parse_json_balanced_with_trailing_debris():
    assert gemini_api.parse_json_text('{"a":1} متن اضافه }') == {"a": 1}
    assert gemini_api.parse_json_text('پاسخ: {"a":{"b":"}"}} و {"c":3}') == {"a": {"b": "}"}}
    assert gemini_api.parse_json_text("بدون جیسون") is None
    assert gemini_api.parse_json_text('```json\n[1,2]\n```') == [1, 2]


def test_build_payload_preserves_system_and_last_question():
    big_history = [{"role": "user", "content": "قدیمی " * 20000},
                   {"role": "assistant", "content": "جواب " * 20000}]
    payload = gemini_api.build_payload(
        [{"role": "system", "content": "قانون مهم سیستم"}] + big_history +
        [{"role": "user", "content": "سؤال آخر من چیست؟"}],
        thinking="low", max_output_tokens=500)
    assert payload["systemInstruction"]["parts"][0]["text"] == "قانون مهم سیستم"
    last = payload["contents"][-1]["parts"][0]["text"]
    assert "سؤال آخر من چیست؟" in last
    total = sum(len(p.get("text") or "") for c in payload["contents"]
                for p in c["parts"])
    assert total <= gemini_api._MAX_INPUT_CHARS


# ─── گارد sympy: معادله غلط نیست ────────────────────────────────────────

def test_verify_equality_equations_not_false():
    from backend.ai_tutor import verify_equality, _steps_have_false_equality
    assert verify_equality("2x", "6")["verified"] is None      # معادله
    assert verify_equality("x+1", "4")["verified"] is None
    assert verify_equality("2+2", "5")["verified"] is False    # واقعاً غلط
    assert verify_equality("x+1", "x+2")["verified"] is False  # اتحاد ناممکن
    assert verify_equality("2(x+1)", "2x+2")["verified"] is True
    assert not _steps_have_false_equality([{"text": "پس 2x = 6 و x = 3"}])
    assert _steps_have_false_equality([{"text": "حاصل 2+2=5 است"}])


# ─── معلم سقراطی: خطا هرگز پاسخ موفق نیست ───────────────────────────────

def test_tutor_role_no_key_no_english_code():
    from backend.ai_tutor import _run_role
    out = _run_role("teach", "ctx", "task")
    assert out["success"] is False
    assert out["error"] != "not_configured" and _fa(out["error"])


def test_tutor_role_api_error_not_success(monkeypatch):
    from backend import ai_tutor
    monkeypatch.setattr(
        "backend.chat_ai._ai_chat",
        lambda *a, **k: ("سهمیه تمام شده؛ بعداً تلاش کن.", "api_error", ""))
    out = ai_tutor._run_role("teach", "ctx", "task")
    assert out["success"] is False and "سهمیه" in out["error"]


def test_tutor_solve_false_equality_retried_then_rejected(monkeypatch):
    from backend import ai_tutor
    replies = iter([("گام: 2+2=5 پس جواب ۵ است.", None, "m"),
                    ("باز هم 3*3=10 می‌شود.", None, "m")])
    monkeypatch.setattr("backend.chat_ai._ai_chat",
                        lambda *a, **k: next(replies))
    out = ai_tutor._run_role("solve", "ctx", "task")
    assert out["success"] is False and _fa(out["error"])


def test_socratic_offline_fallback_persian():
    from backend.ai_tutor import tutor_socratic
    out = tutor_socratic(0, "حاصل ۲+۲ چیست؟", attempt_count=0)
    assert out["success"] is True and out["stage"] == "nudge"
    assert out["text"] and _fa(out["text"]) and out["uses_ai"] is False


# ─── هینت ───────────────────────────────────────────────────────────────

def test_hint2_no_placeholder_leak():
    from backend.hint_engine import hint_2
    for i in range(1, 8):
        assert "{concept}" not in hint_2({"type": "mcq"}, None, attempt_number=i)["message"]


def test_hint_ai_false_equality_falls_back(monkeypatch):
    from backend import hint_engine
    monkeypatch.setattr(
        "backend.chat_ai._ai_chat",
        lambda *a, **k: ("قدم بعدی: 2+2=5 را حساب کن.", None, "m"))
    out = hint_engine.hint_4(
        {"q": "حاصل جمع دو عدد زوج متوالی چیست؟"}, use_ai=True)
    assert out["uses_ai"] is False and "2+2=5" not in out["message"]


def test_hint_full_solution_no_key_useful_fallback():
    from backend.hint_engine import get_hint
    out = get_hint(5, {"q": "حاصل ۳×۴ چیست؟", "type": "input"}, concept="ضرب")
    assert out["message"] and _fa(out["message"])


# ─── طوطی ───────────────────────────────────────────────────────────────

def test_parrot_question_is_not_navigation():
    from backend.parrot import deterministic_command
    assert deterministic_command("آزمون چیه؟") is None
    assert deterministic_command("مرور یعنی چی") is None
    assert deterministic_command("برو به آزمون")["action"]["type"] == "start_quiz"


def test_parrot_offline_chips_are_working_commands():
    from backend.parrot import ask_parrot, deterministic_command
    out = ask_parrot("قضیه فیثاغورس چیه؟", {"grade": "8"})
    assert out["source"] == "offline"
    assert out["chips"] and all(deterministic_command(c) for c in out["chips"][:3])


def test_parrot_structured_false_math_filtered(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    body = _ok(json.dumps({
        "reply": "ببین", "title": "جمع",
        "key_points": ["نکته درست درباره جمع", "چون 2+2=5 است"],
        "example": "مثال: 3*3=10", "next_steps": [],
        "action_type": "answer", "target": "",
    }, ensure_ascii=False))
    _mock(monkeypatch, lambda n: _Resp(200, body))
    from backend.parrot import ask_parrot
    out = ask_parrot("جمع رو توضیح بده", {"grade": "7"})
    assert "2+2=5" not in out["reply"] and "3*3=10" not in out["reply"]
    assert "نکته درست" in out["reply"]


def test_parrot_ai_failure_persian_offline(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    _mock(monkeypatch, lambda n: _Resp(503, {"error": {"message": "down"}}))
    from backend.parrot import ask_parrot
    out = ask_parrot("قضیه تالس چیه؟", {"grade": "9"})
    assert out["source"] == "offline" and _fa(out["reply"])
    assert out["action"] == {"type": "none", "target": ""}


# ─── تولید سؤال و حل‌گر ─────────────────────────────────────────────────

def test_question_gen_dedupe_english_latex_filtered():
    from backend.challenges import _parse_ai_questions_json
    out = _parse_ai_questions_json(json.dumps({"questions": [
        "حاصل ۲+۳ چیست؟", "حاصل ۲+۳ چیست؟", "What is 2+3?",
        "حاصل \\frac{1}{2} چیست؟", "عدد بعدی دنباله چیست؟",
    ]}, ensure_ascii=False), 5)
    # تکراری و انگلیسی حذف؛ \frac به شکل خوانا تبدیل شده، نه LaTeX خام
    assert out[0] == "حاصل ۲+۳ چیست؟" and out[-1] == "عدد بعدی دنباله چیست؟"
    assert len(out) == len(set(out)) and all("\\" not in q for q in out)


def test_solver_ai_english_rejected_and_markdown_rendered(monkeypatch):
    from backend import solver_ai
    monkeypatch.setattr("backend.chat_ai.get_chat_config",
                        lambda: {"configured": True})
    monkeypatch.setattr(
        "backend.chat_ai.generate_solver_ai_reply",
        lambda *a, **k: ("The answer is forty two, trust me.", None, "m"))
    html_out, err, _ = solver_ai.try_solver_ai_fallback("gcd", {}, "")
    assert html_out is None and err and _fa(err)
    rendered = solver_ai.format_ai_solver_html("**گام اول**\n- جمع کن")
    assert "<strong>گام اول</strong>" in rendered and "**" not in rendered
