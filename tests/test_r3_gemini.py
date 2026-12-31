"""راند ۳ — دروازهٔ واحد Gemini، طوطی و تنزل بدون کلید.

هیچ تست این فایل شبکهٔ واقعی نمی‌زند: HTTP با monkeypatch روی
``requests.post`` جعل می‌شود و کلید واقعی لازم نیست.
"""
from __future__ import annotations

import json

import pytest
import requests

from backend import gemini_api
from backend.parrot import ask_parrot, deterministic_command, validate_action


@pytest.fixture(autouse=True)
def _clean_gateway(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    gemini_api.clear_cache()
    gemini_api._CALL_TIMES.clear()
    gemini_api._DAY.update(date="", count=0)
    yield
    gemini_api.clear_cache()


class _FakeResp:
    def __init__(self, status_code=200, body=None):
        self.status_code = status_code
        self._body = body or {}
        self.text = json.dumps(self._body)

    def json(self):
        return self._body


def _ok_body(text="سلام! 🦜"):
    return {"candidates": [{"content": {"parts": [{"text": text}]},
                            "finishReason": "STOP"}],
            "usageMetadata": {"totalTokenCount": 12}}


def _mock_post(monkeypatch, handler):
    calls = []

    def fake_post(url, json=None, headers=None, timeout=None):
        calls.append({"url": url, "json": json, "headers": headers, "timeout": timeout})
        return handler(len(calls), url, json, headers)

    monkeypatch.setattr(requests, "post", fake_post)
    return calls


# ─── گیت‌وی ─────────────────────────────────────────────────────────────

def test_no_key_degradation(monkeypatch):
    assert gemini_api.is_configured() is False
    assert gemini_api.status()["model"] == "gemini-3.5-flash-lite"
    with pytest.raises(gemini_api.GeminiError) as exc:
        gemini_api.generate([{"role": "user", "content": "سلام"}])
    assert exc.value.kind == "not_configured"
    assert "فعال نشده" in exc.value.message_fa
    ok, msg = gemini_api.ping()
    assert ok is False and "GEMINI_API_KEY" in msg


def test_generate_uses_single_model_and_header_key(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key-123")
    calls = _mock_post(monkeypatch, lambda n, u, j, h: _FakeResp(200, _ok_body("پاسخ")))
    result = gemini_api.generate(
        [{"role": "system", "content": "تو معلمی"},
         {"role": "user", "content": "۲+۲؟"},
         {"role": "assistant", "content": "بگو"},
         {"role": "user", "content": "خودت بگو"}],
        feature="solver", max_output_tokens=500)
    assert result.text == "پاسخ" and result.model == "gemini-3.5-flash-lite"
    (call,) = calls
    assert call["url"].endswith("/models/gemini-3.5-flash-lite:generateContent")
    assert "test-key-123" not in call["url"]           # کلید هرگز در URL نیست
    assert call["headers"]["x-goog-api-key"] == "test-key-123"
    payload = call["json"]
    assert payload["systemInstruction"]["parts"][0]["text"] == "تو معلمی"
    assert [c["role"] for c in payload["contents"]] == ["user", "model", "user"]
    gen = payload["generationConfig"]
    assert gen["thinkingConfig"] == {"thinkingLevel": "high"}   # solver = عمیق
    assert gen["maxOutputTokens"] == 500
    for banned in ("temperature", "topP", "topK", "frequencyPenalty", "presencePenalty"):
        assert banned not in gen


def test_feature_thinking_levels(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    calls = _mock_post(monkeypatch, lambda n, u, j, h: _FakeResp(200, _ok_body()))
    for feature, level in (("parrot", "low"), ("chat", "medium"),
                           ("hint", "low"), ("stt", "minimal"), ("quiz_gen", "medium")):
        gemini_api.generate([{"role": "user", "content": "x"}], feature=feature)
        assert calls[-1]["json"]["generationConfig"]["thinkingConfig"]["thinkingLevel"] == level


def test_image_part_becomes_inline_data(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    calls = _mock_post(monkeypatch, lambda n, u, j, h: _FakeResp(200, _ok_body()))
    gemini_api.generate([{"role": "user", "content": [
        {"type": "text", "text": "این سؤال را حل کن"},
        {"type": "image_url", "image_url": {"url": "data:image/png;base64,AAAA"}},
        {"type": "image_url", "image_url": {"url": "https://example.com/x.png"}},
    ]}], feature="vision")
    parts = calls[0]["json"]["contents"][0]["parts"]
    assert parts[1] == {"inlineData": {"mimeType": "image/png", "data": "AAAA"}}
    assert len(parts) == 2  # URL خارجی حذف می‌شود


def test_structured_json_and_parse(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    schema = {"type": "OBJECT", "properties": {"reply": {"type": "STRING"}},
              "required": ["reply"]}
    calls = _mock_post(monkeypatch,
                       lambda n, u, j, h: _FakeResp(200, _ok_body('```json\n{"reply":"چشم"}\n```')))
    data = gemini_api.generate_json([{"role": "user", "content": "برو آزمون"}],
                                    schema=schema, feature="parrot")
    assert data == {"reply": "چشم"}
    gen = calls[0]["json"]["generationConfig"]
    assert gen["responseMimeType"] == "application/json"
    assert gen["responseSchema"] == schema
    assert gemini_api.parse_json_text("متن {\"a\": 1} اضافه") == {"a": 1}
    assert gemini_api.parse_json_text("بدون جیسون") is None


def test_retry_only_on_transient_and_persian_errors(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    monkeypatch.setattr(gemini_api.time, "sleep", lambda *_: None)
    seq = [_FakeResp(503, {"error": {"message": "unavailable"}}),
           _FakeResp(200, _ok_body("شد"))]
    calls = _mock_post(monkeypatch, lambda n, u, j, h: seq[n - 1])
    assert gemini_api.generate([{"role": "user", "content": "x"}], retries=1).text == "شد"
    assert len(calls) == 2

    _mock_post(monkeypatch, lambda n, u, j, h: _FakeResp(401, {"error": {"message": "API key not valid"}}))
    with pytest.raises(gemini_api.GeminiError) as exc:
        gemini_api.generate([{"role": "user", "content": "x"}], retries=2)
    assert exc.value.kind == "auth" and "GEMINI_API_KEY" in exc.value.message_fa

    _mock_post(monkeypatch, lambda n, u, j, h: _FakeResp(429, {"error": {"message": "quota"}}))
    with pytest.raises(gemini_api.GeminiError) as exc:
        gemini_api.generate([{"role": "user", "content": "x"}], retries=0)
    assert exc.value.kind == "quota"


def test_cache_and_rate_guard(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    calls = _mock_post(monkeypatch, lambda n, u, j, h: _FakeResp(200, _ok_body("کش")))
    msg = [{"role": "user", "content": "سؤال ثابت"}]
    first = gemini_api.generate(msg, feature="solver", cache_ttl=600)
    second = gemini_api.generate(msg, feature="solver", cache_ttl=600)
    assert first.cached is False and second.cached is True and len(calls) == 1

    monkeypatch.setenv("GEMINI_MAX_RPM", "1")
    gemini_api._CALL_TIMES.clear()
    gemini_api.generate([{"role": "user", "content": "یک"}])
    with pytest.raises(gemini_api.GeminiError) as exc:
        gemini_api.generate([{"role": "user", "content": "دو"}])
    assert exc.value.kind == "rate"


def test_blocked_and_empty_responses(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    _mock_post(monkeypatch, lambda n, u, j, h: _FakeResp(
        200, {"promptFeedback": {"blockReason": "SAFETY"}}))
    with pytest.raises(gemini_api.GeminiError) as exc:
        gemini_api.generate([{"role": "user", "content": "x"}])
    assert exc.value.kind == "blocked"


# ─── لایهٔ چت و فالبک سقراطی بدون کلید ──────────────────────────────────

def test_chat_layer_no_key_and_config_shape():
    from backend.chat_ai import _ai_chat, get_ai_status, get_chat_config
    cfg = get_chat_config()
    assert cfg["configured"] is False and cfg["model"] == "gemini-3.5-flash-lite"
    assert "api_key" not in cfg  # کلید هرگز از گیت‌وی بیرون نمی‌آید
    text, err, model = _ai_chat([{"role": "user", "content": "سلام"}])
    assert (text, err, model) == ("", "not_configured", "")
    assert get_ai_status()["provider"] == "gemini"


def test_socratic_offline_fallback_still_works():
    # فالبک قطعی راند ۲ بدون کلید باید زنده بماند
    from backend.ai_tutor import socratic_stage
    stage = socratic_stage(0)
    assert stage  # هر خروجی ساخت‌یافته‌ای؛ مهم این است که بدون AI کار کند


# ─── طوطی ───────────────────────────────────────────────────────────────

@pytest.mark.parametrize("text,action_type,target", [
    ("برو به آزمون", "start_quiz", "quiz"),
    ("آزمون رو شروع کن", "start_quiz", "quiz"),
    ("مرور اشتباهات رو شروع کن", "start_review", "review"),
    ("برو صفحه اصلی", "navigate", "home"),
    ("آزمایشگاه رو باز کن", "open_lab", "lab"),
    ("درس رو شروع کن", "start_lesson", "learn"),
    ("بلند بخوان", "read_aloud", ""),
    ("سلام", "answer", ""),
])
def test_parrot_deterministic_commands_no_key(text, action_type, target):
    out = ask_parrot(text, {"grade": "8", "section": "home"})
    assert out["action"] == {"type": action_type, "target": target}
    assert out["reply"] and out["source"] == "command"


def test_parrot_question_no_key_is_honest_persian():
    out = ask_parrot("قضیه فیثاغورس چیه؟", {"grade": "8"})
    assert out["source"] == "offline"
    assert out["action"] == {"type": "none", "target": ""}
    assert "فعال نشده" in out["reply"]


def test_parrot_action_whitelist():
    assert validate_action("navigate", "quiz") == {"type": "navigate", "target": "quiz"}
    assert validate_action("navigate", "admin") == {"type": "none", "target": ""}
    assert validate_action("delete_user", "1") == {"type": "none", "target": ""}
    assert validate_action("start_quiz", "fractions") == {"type": "start_quiz", "target": "fractions"}
    assert validate_action("start_quiz", "../../etc") == {"type": "start_quiz", "target": "quiz"}
    assert validate_action("open_lab", "evil") == {"type": "open_lab", "target": "lab"}
    assert deterministic_command("یه سؤال ریاضی دارم") is None


def test_parrot_ai_path_validates_model_action(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "k")
    body = _ok_body(json.dumps(
        {"reply": "بریم آزمون!", "action_type": "navigate", "target": "admin-panel"},
        ensure_ascii=False))
    calls = _mock_post(monkeypatch, lambda n, u, j, h: _FakeResp(200, body))
    out = ask_parrot("منو ببر یه جای خوب", {"grade": "۹", "section": "learn",
                                            "lesson": "کسرها", "user_id": 999})
    assert out["source"] == "ai" and out["reply"] == "بریم آزمون!"
    assert out["action"] == {"type": "none", "target": ""}  # هدف خارج از whitelist رد شد
    sent = json.dumps(calls[0]["json"], ensure_ascii=False)
    assert "999" not in sent          # شناسهٔ کاربر وارد پرامپت نمی‌شود
    assert "کسرها" in sent            # کانتکست درس می‌رود


def test_parrot_endpoint_contract(app):
    client = app.test_client()
    # بدون نشست: گیت احراز هویت برنامه باید بگیرد (طوطی عمومی نیست)
    resp = client.post("/api/parrot/ask", json={"text": "برو به آزمون"})
    assert resp.status_code in (401, 403)


def test_tts_is_browser_side(app):
    client = app.test_client()
    resp = client.post("/api/ai/tts", json={"text": "حاصل 2+2 چیست؟"})
    assert resp.status_code == 200
    data = resp.get_json()
    assert data["use_browser_tts"] is True and data["lang"] == "fa-IR"
    assert data["text"]


def test_stt_no_key_falls_back():
    from backend.stt_service import transcribe
    out = transcribe(b"\x1a\x45\xdf\xa3fake", filename="a.webm")
    assert out["ok"] is False and out["text"] == ""
