# -*- coding: utf-8 -*-
"""Round 4 / stream D: self-hosted voice models + parrot merge.

Models/engines are vendored under frontend/assets/vendor/voice/ (split into
<=8MB parts for the GitHub-API push), served same-origin by the existing
/assets route, reassembled + SHA-256-verified on the user's device.
No Hugging Face / CDN URL may appear in the runtime voice code, and the
separate «طوطی زنده» floating button / menu entry must stay gone: voice
lives inside the big parrot (طوطی دانا) panel.
"""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
VOICE = REPO / "frontend" / "assets" / "js" / "voice"
VENDOR = REPO / "frontend" / "assets" / "vendor" / "voice"
MASCOT = REPO / "frontend" / "assets" / "js" / "mascot.js"
LIVE = REPO / "frontend" / "assets" / "js" / "live_gemini.js"

MAX_PART = 8_000_000
EXPECTED_KEYS = {
    "tinyasr-wasm-relaxed", "tinyasr-wasm", "tinyasr-model-en-fa", "silero-vad",
    "piper-model", "piper-model-config", "ort-module", "ort-glue", "ort-wasm",
    "espeak-module", "espeak-wasm",
}
# Upstream-pinned checksums (verified at download time, round 3/4).
PINNED_SHA256 = {
    "tinyasr-model-en-fa": "026ec5da9f9eede7619f2c18e1fe2766a389dd6368f998572d2edc7cb9e36411",
    "silero-vad": "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",
    "piper-model": "2651a4faf8cd2ccc3c66d2bfee165a3513e7ad65aabea99773bb756aab7b51ec",
}


def read(p: Path) -> str:
    return p.read_text(encoding="utf-8")


@pytest.fixture(scope="module")
def manifest() -> dict:
    return json.loads(read(VENDOR / "manifest.json"))


@pytest.fixture(scope="module")
def runtime_js() -> str:
    files = sorted(VOICE.glob("*.js")) + [MASCOT, LIVE]
    return "\n".join(read(p) for p in files)


def test_manifest_shape(manifest):
    assert manifest["base"] == "/assets/vendor/voice/"
    assert set(manifest["files"]) == EXPECTED_KEYS
    for key, entry in manifest["files"].items():
        assert entry["bytes"] > 0 and len(entry["sha256"]) == 64, key
        assert entry["parts"], key
        assert sum(p["bytes"] for p in entry["parts"]) == entry["bytes"], key
        for part in entry["parts"]:
            assert re.fullmatch(r"[A-Za-z0-9._-]+", part["file"]), part
            assert 0 < part["bytes"] <= MAX_PART, part  # GitHub-API blob limit
        if entry["bytes"] > MAX_PART:
            assert len(entry["parts"]) > 1, key
            for i, part in enumerate(entry["parts"]):
                assert part["file"] == f"{entry['name']}.part{i:02d}", part
    for key, sha in PINNED_SHA256.items():
        assert manifest["files"][key]["sha256"] == sha, key


def test_parts_on_disk_match_manifest_and_reassemble(manifest):
    """Every part exists with the recorded size/sha256, and the parts
    concatenated in order hash to the recorded whole-file sha256."""
    for key, entry in manifest["files"].items():
        whole = hashlib.sha256()
        for part in entry["parts"]:
            path = VENDOR / part["file"]
            assert path.is_file(), f"missing part {part['file']}"
            assert path.stat().st_size == part["bytes"], part["file"]
            part_hash = hashlib.sha256()
            with path.open("rb") as fh:
                for chunk in iter(lambda: fh.read(1 << 20), b""):
                    part_hash.update(chunk)
                    whole.update(chunk)
            assert part_hash.hexdigest() == part["sha256"], part["file"]
        assert whole.hexdigest() == entry["sha256"], key


def test_no_oversized_or_stray_vendor_files(manifest):
    listed = {p["file"] for e in manifest["files"].values() for p in e["parts"]}
    for path in VENDOR.iterdir():
        if path.is_file():
            assert path.stat().st_size <= MAX_PART, path.name
            assert path.name in listed or path.name in ("manifest.json", "README.md") \
                or path.name.startswith("LICENSE-"), path.name
    for lic in ("LICENSE-tinyasr.txt", "LICENSE-onnxruntime.txt", "LICENSE-espeak-ng.txt"):
        assert (VENDOR / lic).is_file(), lic


def test_config_points_only_at_own_server(manifest, runtime_js):
    config = read(VOICE / "config.js")
    assert "vendorBase: '/assets/vendor/voice/'" in config
    assert "manifestUrl: '/assets/vendor/voice/manifest.json'" in config
    for key in EXPECTED_KEYS:
        assert f"key: '{key}'" in config, key
    # Zero external model/engine URLs at runtime (filtered in Iran).
    for forbidden in ("huggingface.co", "hf.co", "jsdelivr", "github.io",
                      "unpkg", "cdnjs", "https://", "http://"):
        assert forbidden not in runtime_js, forbidden


def test_client_reassembles_verifies_and_caches(runtime_js):
    cache = read(VOICE / "cache.js")
    assert "loadManifest" in cache and "CFG.manifestUrl" in cache
    assert "CFG.vendorBase + part.file" in cache          # same-origin parts
    assert "crypto.subtle.digest" in cache                # SHA-256 verify
    assert "caches.open" in cache                         # offline after
    assert "credentials: 'same-origin'" in cache
    assert "part: i + 1" in cache                         # Persian progress
    # Lazy/opt-in only: nothing downloads at script load.
    assert "getFile(" not in read(VOICE / "config.js")


def test_parrot_merge_no_separate_live_button(runtime_js):
    parrot = read(VOICE / "parrot.js")
    assert "pv-fab" not in parrot                          # floating button gone
    assert "mountIntoParrotPanel" in parrot
    assert "document.getElementById('parrot-chat')" in parrot
    assert "Hoosha.openChat" in parrot
    assert "listenOnce" in parrot
    live = read(LIVE)
    assert "live-gemini-btn" not in live                   # menu entry gone
    assert "mountLiveEntry" not in live
    mascot = read(MASCOT)
    assert "parrot-chat-talk" in mascot                    # toggle inside panel
    assert "ParrotLive.toggle()" in mascot
    assert "ParrotLive.listenOnce" in mascot               # mic = on-device STT


def test_audio_never_uploaded(runtime_js):
    live = read(LIVE)
    assert "/api/ai/stt" not in live and "MediaRecorder" not in live
    assert "FormData" not in runtime_js
    # Honest fallbacks stay labelled.
    assert "تشخیص مرورگر، ممکن است آنلاین باشد" in runtime_js
    assert "صدای مرورگر" in runtime_js
    assert "speechSynthesis" in runtime_js


def test_same_origin_serving_of_manifest_and_parts(client, manifest):
    res = client.get("/assets/vendor/voice/manifest.json")
    assert res.status_code == 200
    served = json.loads(res.get_data(as_text=True))
    assert set(served["files"]) == EXPECTED_KEYS

    # A split part and a single-file engine, byte-identical to disk.
    for name in ("en-fa.tzf.gz.part03", "tinyasr-relaxed.wasm", "espeak-ng.js"):
        res = client.get(f"/assets/vendor/voice/{name}")
        assert res.status_code == 200, name
        assert res.get_data() == (VENDOR / name).read_bytes(), name

    # Range requests work for the big parts (resumable-friendly serving).
    res = client.get("/assets/vendor/voice/piper-model".replace(
        "piper-model", "fa_IR-reza_ibrahim-medium.onnx.part00"),
        headers={"Range": "bytes=0-99"})
    assert res.status_code in (200, 206)
    assert res.get_data()[:100] == \
        (VENDOR / "fa_IR-reza_ibrahim-medium.onnx.part00").read_bytes()[:100]


@pytest.mark.skipif(shutil.which("node") is None, reason="node not available")
def test_voice_js_syntax():
    for path in sorted(VOICE.glob("*.js")) + [MASCOT, LIVE]:
        out = subprocess.run(["node", "--check", str(path)],
                             capture_output=True, text=True, timeout=30)
        assert out.returncode == 0, f"{path.name}: {out.stderr}"
