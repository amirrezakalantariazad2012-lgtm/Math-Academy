"""راند ۵ — رلهٔ Gemini و ساخت تصویر چت (همه‌چیز mock، بدون کلید واقعی)."""
from __future__ import annotations

import base64
import json
import logging
import subprocess
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
import requests

from backend import gemini_api
from backend.chat_image_limits import (
    count_device_images_today,
    get_image_usage,
    tehran_day,
    try_reserve_image_slot,
)

REPO = Path(__file__).resolve().parent.parent
PNG_1PX = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=")


@pytest.fixture(autouse=True)
def _clean_env(monkeypatch):
    for name in ("GEMINI_API_KEY", "GEMINI_API_BASE", "GEMINI_RELAY_SECRET"):
        monkeypatch.delenv(name, raising=False)
    gemini_api.clear_cache()
    gemini_api._CALL_TIMES.clear()
    gemini_api._DAY.update(date="", count=0)
    yield


class _Resp:
    def __init__(self, status_code=200, body=None):
        self.status_code = status_code
        self._body = body or {}
        self.text = json.dumps(self._body)
        self.headers = {}

    def json(self):
        return self._body


def _text_body(text="سلام"):
    return {"candidates": [{"content": {"parts": [{"text": text}]},
                            "finishReason": "STOP"}]}


def _image_body(raw=PNG_1PX, mime="image/png"):
    return {"candidates": [{"content": {"parts": [
        {"text": "figure"},
        {"inlineData": {"mimeType": mime,
                        "data": base64.b64encode(raw).decode("ascii")}},
    ]}, "finishReason": "STOP"}]}


def _mock_post(monkeypatch, handler):
    calls = []

    def fake_post(url, json=None, headers=None, timeout=None):
        calls.append({"url": url, "json": json, "headers": headers})
        return handler(url, json, headers)

    monkeypatch.setattr(requests, "post", fake_post)
    return calls


# ─── رله ────────────────────────────────────────────────────────────────

def test_direct_when_no_relay_env(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("GEMINI_RELAY_SECRET", "relay-secret-xyz")
    calls = _mock_post(monkeypatch, lambda u, j, h: _Resp(200, _text_body()))
    gemini_api.generate([{"role": "user", "content": "سلام"}], retries=0)
    (call,) = calls
    assert call["url"].startswith("https://generativelanguage.googleapis.com/v1beta/")
    # رمز رله هرگز به گوگل مستقیم نمی‌رود
    assert "X-Relay-Secret" not in call["headers"]
    assert gemini_api.status()["relay"] is False


def test_relay_url_and_secret_header(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("GEMINI_API_BASE", "https://gemini-relay.example.workers.dev")
    monkeypatch.setenv("GEMINI_RELAY_SECRET", "relay-secret-xyz")
    calls = _mock_post(monkeypatch, lambda u, j, h: _Resp(200, _text_body()))
    gemini_api.generate([{"role": "user", "content": "سلام"}], retries=0)
    (call,) = calls
    assert call["url"] == ("https://gemini-relay.example.workers.dev/v1beta/models/"
                           "gemini-3.5-flash-lite:generateContent")
    assert call["headers"]["X-Relay-Secret"] == "relay-secret-xyz"
    assert call["headers"]["x-goog-api-key"] == "test-key"
    assert "relay-secret-xyz" not in call["url"]
    assert gemini_api.status()["relay"] is True
    # شکل با /v1beta هم قبول است
    monkeypatch.setenv("GEMINI_API_BASE", "https://r.example.workers.dev/v1beta/")
    assert gemini_api.api_base() == "https://r.example.workers.dev/v1beta"


def test_invalid_relay_base_falls_back_direct(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    for bad in ("http://relay.example.com", "https://user:pass@relay.example.com",
                "not-a-url", "https://relay.example.com/evil/path"):
        monkeypatch.setenv("GEMINI_API_BASE", bad)
        assert gemini_api.api_base() == gemini_api.API_BASE, bad


def test_secret_never_in_logs_or_errors(monkeypatch, caplog):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key-abc")
    monkeypatch.setenv("GEMINI_API_BASE", "https://gemini-relay.example.workers.dev")
    monkeypatch.setenv("GEMINI_RELAY_SECRET", "relay-secret-xyz")
    echo = {"error": {"message": "bad relay-secret-xyz and test-key-abc"}}
    _mock_post(monkeypatch, lambda u, j, h: _Resp(401, echo))
    with caplog.at_level(logging.WARNING, logger="gemini.api"):
        with pytest.raises(gemini_api.GeminiError) as exc:
            gemini_api.generate([{"role": "user", "content": "سلام"}], retries=0)
    assert "relay-secret-xyz" not in caplog.text
    assert "test-key-abc" not in caplog.text
    assert "relay-secret-xyz" not in exc.value.message_fa


def test_worker_logic_with_node(tmp_path):
    """خود Worker با fetch جعلی در Node اجرا می‌شود (نه فقط چک رشته‌ای)."""
    harness = tmp_path / "worker_test.mjs"
    worker = (REPO / "docs" / "gemini_relay_worker.js").as_uri()
    harness.write_text(f"""
import worker from "{worker}";
let upstream = null;
globalThis.fetch = async (url, init) => {{
  upstream = {{ url, headers: Object.fromEntries(init.headers.entries()) }};
  return new Response(JSON.stringify({{ ok: true }}),
    {{ status: 200, headers: {{ "content-type": "application/json",
                                 "set-cookie": "x=1" }} }});
}};
const env = {{ RELAY_SECRET: "s3cret" }};
const post = (path, headers = {{}}) => new Request("https://relay.example" + path,
  {{ method: "POST", headers: {{ "content-type": "application/json", ...headers }},
     body: "{{}}" }});
const good = {{ "x-relay-secret": "s3cret", "x-goog-api-key": "gkey",
                cookie: "session=abc", authorization: "Bearer nope" }};
const out = {{}};
out.health = (await worker.fetch(new Request("https://relay.example/health"), env)).status;
out.no_secret_env = (await worker.fetch(
  post("/v1beta/models/gemini-3.5-flash-lite:generateContent", good), {{}})).status;
out.wrong_secret = (await worker.fetch(
  post("/v1beta/models/gemini-3.5-flash-lite:generateContent",
       {{ ...good, "x-relay-secret": "wrong" }}), env)).status;
out.bad_path = (await worker.fetch(post("/v1beta/files", good), env)).status;
out.key_query = (await worker.fetch(
  post("/v1beta/models/m:generateContent?key=gkey", good), env)).status;
out.get_method = (await worker.fetch(new Request(
  "https://relay.example/v1beta/models/m:generateContent",
  {{ headers: good }}), env)).status;
const okResp = await worker.fetch(
  post("/v1beta/models/gemini-2.5-flash-image:generateContent", good), env);
out.ok = okResp.status;
out.upstream_url = upstream.url;
out.upstream_headers = upstream.headers;
out.cors = okResp.headers.get("access-control-allow-origin");
out.set_cookie = okResp.headers.get("set-cookie");
console.log(JSON.stringify(out));
""", encoding="utf-8")
    proc = subprocess.run(["node", str(harness)], capture_output=True,
                          text=True, timeout=60)
    assert proc.returncode == 0, proc.stderr
    out = json.loads(proc.stdout.strip().splitlines()[-1])
    assert out["health"] == 200
    assert out["no_secret_env"] == 500      # fail-closed، نه پروکسی باز
    assert out["wrong_secret"] == 401
    assert out["bad_path"] == 404
    assert out["key_query"] == 400
    assert out["get_method"] == 405
    assert out["ok"] == 200
    assert out["upstream_url"] == (
        "https://generativelanguage.googleapis.com"
        "/v1beta/models/gemini-2.5-flash-image:generateContent")
    assert out["upstream_headers"]["x-goog-api-key"] == "gkey"
    assert "x-relay-secret" not in out["upstream_headers"]
    assert "cookie" not in out["upstream_headers"]
    assert "authorization" not in out["upstream_headers"]
    assert out["cors"] is None and out["set_cookie"] is None


def test_relay_docs_exist_and_no_hardcoded_secret():
    worker = (REPO / "docs" / "gemini_relay_worker.js").read_text(encoding="utf-8")
    docs = (REPO / "docs" / "GEMINI_RELAY_SETUP.md").read_text(encoding="utf-8")
    assert "env.RELAY_SECRET" in worker and "const SECRET" not in worker
    for needle in ("RELAY_SECRET", "GEMINI_API_BASE", "GEMINI_RELAY_SECRET",
                   "curl", "/health", "X-Relay-Secret"):
        assert needle in docs, needle


# ─── ساخت تصویر: دروازه ─────────────────────────────────────────────────

def test_generate_image_success_via_relay(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("GEMINI_API_BASE", "https://gemini-relay.example.workers.dev")
    monkeypatch.setenv("GEMINI_RELAY_SECRET", "relay-secret-xyz")
    calls = _mock_post(monkeypatch, lambda u, j, h: _Resp(200, _image_body()))
    result = gemini_api.generate_image("مثلث قائم‌الزاویه")
    assert result.data_url.startswith("data:image/png;base64,")
    assert result.model == "gemini-2.5-flash-image"
    (call,) = calls
    assert call["url"].endswith("/models/gemini-2.5-flash-image:generateContent")
    assert call["headers"]["X-Relay-Secret"] == "relay-secret-xyz"
    assert call["json"]["generationConfig"]["responseModalities"] == ["TEXT", "IMAGE"]


def test_generate_image_rejects_oversized_and_non_image(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(gemini_api, "_MAX_IMAGE_BYTES", 64)
    _mock_post(monkeypatch, lambda u, j, h: _Resp(
        200, _image_body(PNG_1PX + b"\x00" * 200)))
    with pytest.raises(gemini_api.GeminiError) as exc:
        gemini_api.generate_image("شکل")
    assert exc.value.kind == "image_too_large"

    monkeypatch.setattr(gemini_api, "_MAX_IMAGE_BYTES", 8 * 1024 * 1024)
    _mock_post(monkeypatch, lambda u, j, h: _Resp(
        200, _image_body(b"<html>not image</html>", mime="text/html")))
    with pytest.raises(gemini_api.GeminiError):
        gemini_api.generate_image("شکل")
    # mime تصویری ولی بایت جعلی (magic نمی‌خواند)
    _mock_post(monkeypatch, lambda u, j, h: _Resp(
        200, _image_body(b"definitely not a png", mime="image/png")))
    with pytest.raises(gemini_api.GeminiError):
        gemini_api.generate_image("شکل")
    # پاسخ فقط متنی
    _mock_post(monkeypatch, lambda u, j, h: _Resp(200, _text_body("نمی‌تونم")))
    with pytest.raises(gemini_api.GeminiError):
        gemini_api.generate_image("شکل")


# ─── سهمیه: ۵/روز هر دستگاه، روز تهران ──────────────────────────────────

def test_quota_five_per_device_tehran_rollover():
    device = f"d-test-{uuid.uuid4().hex}"
    # 20:29 UTC = 23:59 تهران همان روز؛ دو دقیقه بعد روز تهران عوض می‌شود
    before_midnight = datetime(2026, 1, 1, 20, 29, tzinfo=timezone.utc)
    assert tehran_day(before_midnight) == "2026-01-01"
    for _ in range(5):
        ok, msg, rid = try_reserve_image_slot(0, device, now=before_midnight)
        assert ok and rid
    ok, msg, rid = try_reserve_image_slot(0, device, now=before_midnight)
    assert not ok and rid is None and "۵" in msg
    assert count_device_images_today(device, now=before_midnight) == 5
    after = before_midnight + timedelta(minutes=2)
    assert tehran_day(after) == "2026-01-02"
    ok, _, rid = try_reserve_image_slot(0, device, now=after)
    assert ok and rid
    usage = get_image_usage(0, device, now=after)
    assert usage["image_daily_max"] == 5 and usage["image_daily_remaining"] == 4


def test_failed_generation_releases_quota(monkeypatch):
    from backend.chat_image_gen import generate_chat_image
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    _mock_post(monkeypatch, lambda u, j, h: _Resp(500, {"error": {"message": "boom"}}))
    device = f"d-test-{uuid.uuid4().hex}"
    out = generate_chat_image(0, device, "دایره")
    assert out["ok"] is False and out["error_kind"] == "server"
    assert "دوباره تلاش" in out["error"]
    assert count_device_images_today(device) == 0  # سهمیه نسوخت


# ─── یکپارچه: پیام چت، ذخیره و نمایش آفلاین ─────────────────────────────

def test_chat_image_success_storage_and_display(monkeypatch, create_user_client):
    from backend import chat_service
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    calls = _mock_post(monkeypatch, lambda u, j, h: _Resp(200, _image_body()))
    _, user = create_user_client()
    device = f"d-test-{uuid.uuid4().hex}"
    conv = chat_service.create_conversation(user["id"], device_id=device)
    result = chat_service.send_message(
        user["id"], conv["id"], "شکل مثلث قائم‌الزاویه رو بکش", device)
    assert result["image_generated"] is True
    assert result["image_model"] == "gemini-2.5-flash-image"
    assert result["image_usage"]["image_daily_remaining"] == 4
    msg = result["assistant_message"]
    assert msg["attachment"].startswith("data:image/png;base64,")
    assert "شکلش" in msg["content"]
    assert len(calls) == 1 and "gemini-2.5-flash-image" in calls[0]["url"]
    # بعد از رفرش/آفلاین هم از دیتابیس برمی‌گردد
    stored = chat_service.get_messages(user["id"], conv["id"], device)
    assert stored[-1]["attachment"] == msg["attachment"]
    assert stored[-1]["meta"]["generated_image_stored"] is True
    assert "generated_image" not in stored[-1]["meta"]  # بدون تکرار ۸مگابایتی


def test_chat_image_quota_exceeded_payload(monkeypatch, create_user_client):
    from backend import chat_service
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    _mock_post(monkeypatch, lambda u, j, h: _Resp(200, _image_body()))
    monkeypatch.setattr(chat_service, "generate_ai_reply",
                        lambda *a, **k: ("توضیح متنی شکل این است.", None, "m"))
    _, user = create_user_client()
    device = f"d-test-{uuid.uuid4().hex}"
    for _ in range(5):
        assert try_reserve_image_slot(user["id"], device)[0]
    conv = chat_service.create_conversation(user["id"], device_id=device)
    result = chat_service.send_message(
        user["id"], conv["id"], "", device, image_request=True)
    assert result["image_generated"] is False
    assert result["image_error"]["kind"] == "quota"
    assert "سقف امروز" in result["image_error"]["message"]
    assert result["assistant_message"]["attachment"] if "attachment" in result[
        "assistant_message"] else True
    assert result["assistant_message"]["meta"]["image_error"]["kind"] == "quota"
    assert "توضیح متنی" in result["assistant_message"]["content"]


def test_chat_image_failure_payload(monkeypatch, create_user_client):
    from backend import chat_service
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(chat_service, "generate_ai_reply",
                        lambda *a, **k: ("توضیح متنی.", "not_configured", ""))
    _, user = create_user_client()
    device = f"d-test-{uuid.uuid4().hex}"
    conv = chat_service.create_conversation(user["id"], device_id=device)
    result = chat_service.send_message(
        user["id"], conv["id"], "نمودار سهمی رو بکش", device)
    assert result["image_generated"] is False
    assert result["image_error"]["kind"] == "not_configured"
    assert count_device_images_today(device) == 0
