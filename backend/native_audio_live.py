# -*- coding: utf-8 -*-
"""
backend/native_audio_live.py — اتصال مستقیم و پرسرعت به Gemini Live API
از طریق WebSocket (bidiGenerateContent) برای تولید هم‌زمان صوت بومی فارسی + متن + دستورات اپ.

راند ۴۵ (جابجایی مدل‌های جمنای): مدل اصلی از «نسل ۲.۵ Native Audio» به
«gemini-4-live» ارتقا یافت (مدل مرجع فعلی Live API در مستندات AI Studio).
مدل قبلی به‌عنوان پشتیبان باقی می‌ماند؛ اگر setup با مدل جدید رد شد،
همان کانال بدون قطع سرویس با مدل قبلی ادامه می‌دهد.
"""
from __future__ import annotations

import asyncio
import base64
import io
import json
import logging
import os
import wave

import aiohttp

logger = logging.getLogger("app.native_audio")

# زنجیرهٔ مدل‌های Live API — اولی مدل اصلی، دومی پشتیبانِ نسل قبل
_LIVE_MODELS = ("gemini-4-live", "gemini-2.5-flash-native-audio")
_WS_BASE = (
    "wss://generativelanguage.googleapis.com/ws/"
    "google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent"
)


def _http_proxy_from_env() -> str | None:
    raw = (
        os.environ.get("AI_PROXY_URL")
        or os.environ.get("HTTPS_PROXY")
        or os.environ.get("https_proxy")
        or os.environ.get("HTTP_PROXY")
        or os.environ.get("http_proxy")
        or ""
    ).strip()
    if not raw:
        return None
    # پورت 10808 در سرور هم SOCKS5 و هم HTTP CONNECT را پشتیبانی می‌کند
    if raw.startswith("socks5h://") or raw.startswith("socks5://"):
        host_port = raw.split("://", 1)[1]
        return f"http://{host_port}"
    return raw


def _pcm24k_to_wav_b64(pcm_bytes: bytes) -> str:
    if not pcm_bytes:
        return ""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)  # 16-bit PCM
        wf.setframerate(24000)
        wf.writeframes(pcm_bytes)
    return base64.b64encode(buf.getvalue()).decode("ascii")


async def _ws_turn_once(
    sess: aiohttp.ClientSession,
    url: str,
    proxy: str | None,
    model_id: str,
    system_prompt: str,
    turns: list[dict],
    timeout_sec: float,
) -> dict | None:
    """یک تلاش کامل روی «یک» مدل: اتصال جدید → setup → گفتگو → نتیجه.

    دیباگ راند ۴۵: تلاش قبلی setup دوم را روی همان WebSocket می‌فرستاد؛
    پروتکل Live API این را نمی‌پذیرد و سرور بعد از خطای setup کانال را
    می‌بندد (ConnectionReset). حالا هر مدل اتصال «جدید» خودش را می‌گیرد؛
    رد شدن setup یک مدل فقط همان تلاش را None می‌کند و زنجیره ادامه می‌یابد.
    """
    try:
        async with sess.ws_connect(url, proxy=proxy, timeout=min(10.0, max(3.0, timeout_sec))) as ws:
            await ws.send_json(
                {
                    "setup": {
                        "model": f"models/{model_id}",
                        "generationConfig": {
                            "responseModalities": ["AUDIO"],
                            "speechConfig": {
                                "voiceConfig": {
                                    "prebuiltVoiceConfig": {"voiceName": "Aoede"}
                                }
                            },
                        },
                        "outputAudioTranscription": {},
                        "systemInstruction": {"parts": [{"text": system_prompt}]},
                    }
                }
            )
            ack = await asyncio.wait_for(ws.receive(), timeout=8.0)
            if ack.type not in (aiohttp.WSMsgType.TEXT, aiohttp.WSMsgType.BINARY):
                return None
            raw_ack = ack.data.decode("utf-8", "replace") if isinstance(ack.data, bytes) else ack.data
            try:
                ack_json = json.loads(raw_ack) if isinstance(raw_ack, str) and raw_ack.strip().startswith("{") else {}
            except Exception:
                ack_json = {}
            if ack_json.get("error"):
                logger.debug("live setup rejected for %s: %s", model_id, ack_json["error"])
                return None  # ردِ setup این مدل — زنجیره در _bidi_turn ادامه می‌یابد

            await ws.send_json({"clientContent": {"turns": turns, "turnComplete": True}})

            pcm_chunks: list[bytes] = []
            transcript_parts: list[str] = []
            text_parts: list[str] = []

            while True:
                msg = await asyncio.wait_for(ws.receive(), timeout=timeout_sec)
                if msg.type not in (aiohttp.WSMsgType.TEXT, aiohttp.WSMsgType.BINARY):
                    break
                raw = msg.data.decode("utf-8", "replace") if isinstance(msg.data, bytes) else msg.data
                try:
                    data = json.loads(raw) if isinstance(raw, str) and raw.strip().startswith("{") else {}
                except Exception:
                    continue
                sc = data.get("serverContent") or {}
                ot = sc.get("outputTranscription") or {}
                if ot.get("text"):
                    transcript_parts.append(ot["text"])
                for p in (sc.get("modelTurn") or {}).get("parts", []):
                    if "text" in p and p["text"]:
                        text_parts.append(p["text"])
                    inline = p.get("inlineData") or {}
                    if inline.get("data"):
                        try:
                            pcm_chunks.append(base64.b64decode(inline["data"]))
                        except Exception:
                            pass
                if sc.get("turnComplete"):
                    break

            transcript = "".join(transcript_parts).strip() or "".join(text_parts).strip()
            wav_b64 = _pcm24k_to_wav_b64(b"".join(pcm_chunks))
            if not transcript and not wav_b64:
                return None
            return {
                "reply": transcript or "پاسخ صوتی آماده شد.",
                "audio_wav_b64": wav_b64,
                "model": model_id,
            }
    except (aiohttp.WSServerHandshakeError, asyncio.TimeoutError, ConnectionError, OSError) as exc:
        logger.debug("live turn %s failed: %s", model_id, exc)
        return None


async def _bidi_turn(
    api_key: str,
    system_prompt: str,
    user_text: str,
    image_b64: str = "",
    history: list[dict] | None = None,
    timeout_sec: float = 18.0,
    budget_sec: float = 26.0,
) -> dict | None:
    from urllib.parse import quote

    url = f"{_WS_BASE}?key={quote(api_key or '', safe='')}"
    proxy = _http_proxy_from_env()
    turns: list[dict] = []
    for h in (history or [])[-4:]:
        if isinstance(h, dict) and h.get("role") in ("user", "assistant"):
            txt = str(h.get("content") or "").strip()[:400]
            if txt:
                role = "model" if h["role"] == "assistant" else "user"
                turns.append({"role": role, "parts": [{"text": txt}]})

    parts: list[dict] = [{"text": user_text}]
    if image_b64 and image_b64.startswith("data:image/") and "," in image_b64:
        try:
            header, b64_data = image_b64.split(",", 1)
            mime = header.split(";")[0].split(":", 1)[1] or "image/jpeg"
            parts.append({"inlineData": {"mimeType": mime, "data": b64_data}})
        except Exception:
            pass
    turns.append({"role": "user", "parts": parts})

    # دیباگ راند ۴۵: ددلاین کلی — بدون آن، زنجیرهٔ چندمدلی در بدترین حالت
    # ~۱۰۰ ثانیه درخواست را معطل نگه می‌داشت. حالا کل بودجه ۲۶s تقسیم می‌شود
    # و مدل بعدی فقط تا سقف باقی‌مانده فرصت دارد.
    deadline = asyncio.get_event_loop().time() + budget_sec
    async with aiohttp.ClientSession() as sess:
        for model_id in _LIVE_MODELS:
            remaining = deadline - asyncio.get_event_loop().time()
            if remaining < 4.0:
                logger.warning("live chain budget exhausted before trying %s", model_id)
                break
            res = await _ws_turn_once(
                sess, url, proxy, model_id, system_prompt, turns,
                timeout_sec=min(timeout_sec, remaining),
            )
            if res is not None:
                return res
    logger.warning("live audio turn failed for all models in chain: %s", ", ".join(_LIVE_MODELS))
    return None


def run_native_audio_turn(
    api_key: str,
    system_prompt: str,
    user_text: str,
    image_b64: str = "",
    history: list[dict] | None = None,
) -> dict | None:
    if not api_key:
        return None
    try:
        return asyncio.run(
            _bidi_turn(
                api_key=api_key,
                system_prompt=system_prompt,
                user_text=user_text,
                image_b64=image_b64,
                history=history,
            )
        )
    except Exception as exc:
        logger.debug("native_audio_live failed: %s", exc)
        return None
