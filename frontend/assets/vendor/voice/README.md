# Self-hosted voice assets (round 4)

Downloaded once at build time from upstream (TinyASR Apache-2.0, Piper model
CC0 data, onnxruntime-web MIT, espeak-ng GPL-3.0 — see LICENSE-*.txt), then
split into <=8,000,000-byte parts for the GitHub-API push. `manifest.json`
lists every part with size + SHA-256 and the whole-file SHA-256. The client
(`frontend/assets/js/voice/cache.js`) fetches parts same-origin only on user
opt-in, concatenates, verifies SHA-256, and caches the assembled file on the
device. No runtime request leaves the school's own server. See docs/voice.md.
