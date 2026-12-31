# -*- coding: utf-8 -*-
"""Round 3 / stream B: on-device voice (TinyASR STT + Piper TTS + parrot live).

Static contract tests: files exist and are wired in, audio never leaves the
device (no upload endpoints / no audio payloads), the navigation whitelist is
exactly the agreed set, model downloads are pinned + checksummed, and the
local Persian intent matcher behaves (run in Node when available).
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
VOICE = REPO / "frontend" / "assets" / "js" / "voice"
CSS = REPO / "frontend" / "assets" / "css" / "voice.css"
INDEX = REPO / "frontend" / "index.html"

VOICE_FILES = ["config.js", "intents.js", "cache.js", "tinyasr.js", "tts.js", "parrot.js"]


def read(p: Path) -> str:
    return p.read_text(encoding="utf-8")


@pytest.fixture(scope="module")
def voice_js() -> str:
    return "\n".join(read(VOICE / f) for f in VOICE_FILES)


def test_voice_files_exist_and_are_wired_in():
    for name in VOICE_FILES:
        assert (VOICE / name).is_file(), f"missing voice/{name}"
    assert CSS.is_file()
    index = read(INDEX)
    assert "/assets/css/voice.css" in index
    for name in VOICE_FILES:
        assert f"/assets/js/voice/{name}" in index, f"{name} not loaded by index.html"


def test_no_model_binaries_committed():
    """34MB packs / 63MB voices are lazy-downloaded, never vendored."""
    for p in VOICE.rglob("*"):
        if p.is_file():
            assert p.suffix not in {".wasm", ".onnx", ".tzf", ".gz", ".bin"}, p
            assert p.stat().st_size < 200_000, p


def test_audio_never_leaves_device(voice_js):
    # The only app-server call is the text ask endpoint.
    fetches = re.findall(r"fetch\(\s*([^,)]+)", voice_js)
    assert fetches, "expected the ask-endpoint fetch"
    for target in fetches:
        assert "parrot/ask" in target or "CFG.askEndpoint" in target or "url" in target, target
    # No audio upload shapes anywhere in the voice module.
    for forbidden in ("FormData", "audio/webm", "audio/ogg",
                      "MediaRecorder", "/api/ai/stt", "/api/stt", "base64"):
        assert forbidden not in voice_js, forbidden
    # Mic audio goes to the local worker only.
    assert "postMessage({ type: 'audio'" in voice_js


def test_backend_contract_is_the_documented_one(voice_js):
    assert "'/api/parrot/ask'" in voice_js
    assert "JSON.stringify({ text, context: currentContext() })" in voice_js
    for field in ("page:", "grade", "lang:", "history:"):
        assert field in voice_js


def test_navigation_whitelist(voice_js):
    config = read(VOICE / "config.js")
    for target in ("home", "learn", "quiz", "review", "lab", "games", "proofs",
                   "solver", "chatbot", "profile", "challenges"):
        assert re.search(rf"^\s+{target}:\s+{{ page:", config, re.M), target
    # Admin/teacher panels are NOT voice-navigable.
    assert "adminpanel" not in config
    assert "teacherpanel" not in config
    # Backend actions pass through the whitelist filter.
    parrot = read(VOICE / "parrot.js")
    assert "CFG.pages[target]" in parrot
    assert "CFG.starts[target]" in parrot


def test_model_downloads_pinned_and_checksummed(voice_js):
    assert "TelegramMessenger/TinyASR/resolve/main/models/en-fa.tzf.gz" in voice_js
    assert "026ec5da9f9eede7619f2c18e1fe2766a389dd6368f998572d2edc7cb9e36411" in voice_js
    assert "silero_vad.onnx.gz" in voice_js
    assert "fa_IR-reza_ibrahim-medium.onnx" in voice_js
    assert "2651a4faf8cd2ccc3c66d2bfee165a3513e7ad65aabea99773bb756aab7b51ec" in voice_js
    assert "sha256" in voice_js and "crypto.subtle.digest" in voice_js
    assert "caches.open" in voice_js  # Cache Storage on the user's device


def test_fallbacks_are_labelled_in_persian(voice_js):
    assert "تشخیص گفتار مرورگر (ممکن است آنلاین باشد)" in voice_js
    assert "صدای مرورگر" in voice_js
    assert "SpeechRecognition" in voice_js
    assert "speechSynthesis" in voice_js


def test_tinyasr_wasm_api_usage(voice_js):
    for export in ("tinyasr_alloc", "tinyasr_load", "tinyasr_session_new",
                   "tinyasr_session_push", "tinyasr_session_finish", "tinyasr_clock"):
        assert export in voice_js, export
    assert "16000" in voice_js  # 16 kHz mono PCM into the session
    assert "getUserMedia" in voice_js
    assert "AudioWorklet" in voice_js


@pytest.mark.skipif(shutil.which("node") is None, reason="node not available")
def test_local_intents_in_node():
    script = """
const I = require(process.argv[1]);
const cases = {
  'برو آزمون': ['navigate', 'quiz'],
  'آزمایشگاه رو باز کن': ['navigate', 'lab'],
  'درس بعدی رو شروع کن': ['start', 'lesson'],
  'مرور شروع کن': ['start', 'review'],
  'آزمون شروع کن': ['start', 'quiz'],
  'بلند بخون': ['read_aloud', undefined],
  'ساکت شو': ['mute', undefined],
  'سلام': ['greeting', undefined],
  'open the quiz': ['navigate', 'quiz'],
  'معادله درجه دو چطور حل می شه': null,
};
for (const [text, want] of Object.entries(cases)) {
  const got = I.match(text);
  if (want === null) { if (got !== null) throw new Error(text + ' -> ' + JSON.stringify(got)); }
  else if (!got || got.type !== want[0] || got.target !== want[1]) {
    throw new Error(text + ' -> ' + JSON.stringify(got) + ' want ' + want);
  }
}
const math = I.match('دوازده ضرب در هشت چنده؟');
if (!math || !math.reply.includes('۹۶')) throw new Error('math: ' + JSON.stringify(math));
console.log('intents ok');
"""
    out = subprocess.run(
        ["node", "-e", script, str(VOICE / "intents.js")],
        capture_output=True, text=True, timeout=30,
    )
    assert out.returncode == 0, out.stderr
    assert "intents ok" in out.stdout


@pytest.mark.skipif(shutil.which("node") is None, reason="node not available")
def test_voice_js_syntax():
    for name in VOICE_FILES:
        out = subprocess.run(["node", "--check", str(VOICE / name)],
                             capture_output=True, text=True, timeout=30)
        assert out.returncode == 0, f"{name}: {out.stderr}"
