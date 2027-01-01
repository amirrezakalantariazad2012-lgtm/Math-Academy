"""backend/ai_providers.py — سیستم مدیریت چندارائه‌دهندهٔ کلیدهای هوش مصنوعی.

از هر کلید API (Google Gemini، OpenAI/ChatGPT، OpenRouter، Groq،
Anthropic Claude یا هر سرویس سازگار با OpenAI مثل DeepSeek/Together/Ollama)
پشتیبانی می‌کند و به‌صورت خودکار ارائه‌دهنده را از پیشوند کلید تشخیص می‌دهد.

کلیدهای ثبت‌شده از پنل مدیریت در ``data/ai_runtime_keys.json`` با دسترسی
``0600`` ذخیره می‌شوند (در git ثبت نمی‌شوند) و هرگز خام به کلاینت برگردانده
یا در لاگ نوشته نمی‌شوند.
"""
from __future__ import annotations

import json
import logging
import os
import re
import secrets
import threading
import time
from pathlib import Path
from urllib.parse import urlparse

import requests

logger = logging.getLogger("ai.providers")

_STORE_PATH = Path(__file__).resolve().parent.parent / "data" / "ai_runtime_keys.json"
_LOCK = threading.Lock()

PROVIDERS = {
    "gemini": {
        "label": "Google Gemini",
        "default_model": "gemini-3.5-flash-lite",
        "base_url": "https://generativelanguage.googleapis.com/v1beta",
        "protocol": "gemini",
        "env": "GEMINI_API_KEY",
    },
    "openai": {
        "label": "OpenAI (ChatGPT)",
        "default_model": "gpt-4o-mini",
        "base_url": "https://api.openai.com/v1",
        "protocol": "openai",
        "env": "OPENAI_API_KEY",
    },
    "openrouter": {
        "label": "OpenRouter",
        "default_model": "google/gemini-2.0-flash-001",
        "base_url": "https://openrouter.ai/api/v1",
        "protocol": "openai",
        "env": "OPENROUTER_API_KEY",
    },
    "groq": {
        "label": "Groq",
        "default_model": "llama-3.3-70b-versatile",
        "base_url": "https://api.groq.com/openai/v1",
        "protocol": "openai",
        "env": "GROQ_API_KEY",
    },
    "anthropic": {
        "label": "Anthropic (Claude)",
        "default_model": "claude-3-5-haiku-latest",
        "base_url": "https://api.anthropic.com/v1",
        "protocol": "anthropic",
        "env": "ANTHROPIC_API_KEY",
    },
    "custom": {
        "label": "سرویس دلخواه (OpenAI-Compatible)",
        "default_model": "gpt-4o-mini",
        "base_url": "",
        "protocol": "openai",
        "env": "CUSTOM_AI_API_KEY",
    },
}


def detect_provider(raw_key: str, base_url: str = "") -> str:
    """تشخیص خودکار ارائه‌دهنده از پیشوند کلید API."""
    k = (raw_key or "").strip()
    if k.startswith("sk-or-"):
        return "openrouter"
    if k.startswith("sk-ant-"):
        return "anthropic"
    if k.startswith("gsk_"):
        return "groq"
    if k.startswith("AIza"):
        return "gemini"
    if k.startswith("sk-"):
        return "custom" if base_url.strip() else "openai"
    if base_url.strip():
        return "custom"
    return "openai" if len(k) >= 20 else "custom"


def mask_key(raw_key: str) -> str:
    k = (raw_key or "").strip()
    if len(k) <= 8:
        return "****"
    return f"{k[:4]}••••{k[-4:]}"


def _valid_base_url(url: str) -> str:
    raw = (url or "").strip().rstrip("/")
    if not raw:
        return ""
    p = urlparse(raw)
    if not p.hostname or p.username or p.password:
        return ""
    local = p.hostname in ("localhost", "127.0.0.1", "::1")
    if p.scheme != "https" and not (local and p.scheme == "http"):
        return ""
    return raw


def _load_store() -> list[dict]:
    if not _STORE_PATH.exists():
        return []
    try:
        data = json.loads(_STORE_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except Exception:
        return []


def _save_store(items: list[dict]) -> None:
    _STORE_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = _STORE_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    tmp.replace(_STORE_PATH)
    try:
        os.chmod(_STORE_PATH, 0o600)
    except OSError:
        pass


def supported_providers() -> list[dict]:
    return [
        {
            "id": pid,
            "label": info["label"],
            "default_model": info["default_model"],
            "protocol": info["protocol"],
        }
        for pid, info in PROVIDERS.items()
    ]


def get_active_entries() -> list[dict]:
    """لیست کلیدهای فعال (اول کلیدهای پنل مدیریت، سپس متغیرهای محیطی)."""
    out: list[dict] = []
    seen: set[str] = set()
    with _LOCK:
        for item in _load_store():
            key = str(item.get("key") or "").strip()
            if not key or not item.get("enabled", True) or key in seen:
                continue
            seen.add(key)
            pid = item.get("provider") or detect_provider(key, str(item.get("base_url") or ""))
            if pid not in PROVIDERS:
                pid = "custom"
            info = PROVIDERS[pid]
            base = _valid_base_url(str(item.get("base_url") or "")) or info["base_url"]
            out.append({
                "id": item.get("id") or "",
                "source": "panel",
                "label": str(item.get("label") or info["label"]),
                "provider": pid,
                "provider_label": info["label"],
                "protocol": info["protocol"],
                "model": str(item.get("model") or info["default_model"]).strip(),
                "base_url": base,
                "key": key,
            })

    # Env keys fallback
    for pid, info in PROVIDERS.items():
        env_name = info["env"]
        key = (os.environ.get(env_name) or "").strip()
        if not key or key in seen:
            continue
        seen.add(key)
        base = info["base_url"]
        if pid == "custom":
            base = _valid_base_url(os.environ.get("CUSTOM_AI_BASE_URL") or "")
            if not base:
                continue
        model = (
            (os.environ.get("CUSTOM_AI_MODEL") or "").strip()
            if pid == "custom"
            else info["default_model"]
        )
        out.append({
            "id": f"env:{pid}",
            "source": "env",
            "label": f"{info['label']} (env)",
            "provider": pid,
            "provider_label": info["label"],
            "protocol": info["protocol"],
            "model": model or info["default_model"],
            "base_url": base,
            "key": key,
        })
    return out


def list_keys_masked() -> list[dict]:
    """فهرست امن کلیدها برای پنل مدیریت — فقط نسخهٔ ماسک‌شده."""
    entries = get_active_entries()
    with _LOCK:
        stored_meta = {i.get("id"): i for i in _load_store() if isinstance(i, dict)}
    result = []
    for e in entries:
        meta = stored_meta.get(e["id"]) or {}
        result.append({
            "id": e["id"],
            "source": e["source"],
            "label": e["label"],
            "provider": e["provider"],
            "provider_label": e["provider_label"],
            "model": e["model"],
            "base_url": e["base_url"] if e["provider"] == "custom" else "",
            "masked_key": mask_key(e["key"]),
            "created_at": meta.get("created_at") or "",
        })
    return result


def add_key(raw_key: str, *, label: str = "", provider: str = "auto",
            model: str = "", base_url: str = "") -> dict:
    key = (raw_key or "").strip()
    if len(key) < 10:
        raise ValueError("کلید API معتبر نیست (خیلی کوتاه است).")
    if any(ch.isspace() for ch in key):
        raise ValueError("کلید API نباید فاصله یا خط جدید داشته باشد.")

    cleaned_base = _valid_base_url(base_url)
    if base_url.strip() and not cleaned_base:
        raise ValueError("آدرس Base URL باید با https:// شروع شود (یا localhost برای تست).")

    pid = (provider or "auto").strip().lower()
    if pid == "auto" or pid not in PROVIDERS:
        pid = detect_provider(key, cleaned_base)
    info = PROVIDERS[pid]
    if pid == "custom" and not cleaned_base:
        raise ValueError("برای سرویس دلخواه، آدرس Base URL الزامی است (مثلاً https://api.deepseek.com/v1).")

    entry = {
        "id": secrets.token_hex(6),
        "label": (label or "").strip()[:80] or info["label"],
        "provider": pid,
        "model": (model or "").strip()[:120] or info["default_model"],
        "base_url": cleaned_base if pid == "custom" else "",
        "key": key,
        "enabled": True,
        "created_at": time.strftime("%Y-%m-%d %H:%M"),
    }
    with _LOCK:
        items = _load_store()
        # جلوگیری از ثبت تکراری دقیقاً همان کلید
        items = [x for x in items if str(x.get("key") or "").strip() != key]
        items.insert(0, entry)
        _save_store(items)
    return {
        "id": entry["id"],
        "label": entry["label"],
        "provider": pid,
        "provider_label": info["label"],
        "model": entry["model"],
        "masked_key": mask_key(key),
    }


def delete_key(key_id: str) -> bool:
    kid = (key_id or "").strip()
    if not kid or kid.startswith("env:"):
        return False
    with _LOCK:
        items = _load_store()
        new_items = [x for x in items if x.get("id") != kid]
        if len(new_items) == len(items):
            return False
        _save_store(new_items)
        return True


def _clean_text(text: str) -> str:
    text = (text or "").strip()
    text = re.sub(r"([\u0600-\u06ff])[İıĞğŞşçÇöÖüÜ一-鿿]+(?=[\u0600-\u06ff])", r"\1", text)
    text = re.sub(r"[İıĞğŞş一-鿿]+", "", text)
    return text.strip()


def _normalize_openai_messages(messages: list[dict]) -> list[dict]:
    out = []
    for msg in messages or []:
        if not isinstance(msg, dict):
            continue
        role = str(msg.get("role") or "user").lower()
        if role == "model":
            role = "assistant"
        if role not in ("system", "user", "assistant"):
            role = "user"
        content = msg.get("content")
        if isinstance(content, str):
            if content.strip():
                out.append({"role": role, "content": content})
        elif isinstance(content, list):
            parts = []
            for item in content:
                if isinstance(item, str) and item.strip():
                    parts.append({"type": "text", "text": item})
                elif isinstance(item, dict):
                    t = item.get("type")
                    if t == "text" and str(item.get("text") or "").strip():
                        parts.append({"type": "text", "text": str(item["text"])})
                    elif t in ("image_url", "image"):
                        u = item.get("image_url") or item.get("url") or ""
                        if isinstance(u, dict):
                            u = u.get("url") or ""
                        if str(u).startswith("data:image/"):
                            parts.append({"type": "image_url", "image_url": {"url": str(u)}})
            if parts:
                out.append({"role": role, "content": parts})
    return out or [{"role": "user", "content": "سلام"}]


def call_openai_compatible(entry: dict, messages: list[dict], *,
                           max_output_tokens: int = 2048,
                           timeout: float = 45.0) -> tuple[str, dict, bool]:
    base = (entry.get("base_url") or "").rstrip("/")
    url = base if base.endswith("/chat/completions") else f"{base}/chat/completions"
    headers = {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {entry['key']}",
    }
    if entry.get("provider") == "openrouter":
        headers["HTTP-Referer"] = "https://smart-math-academy.tailc6e81e.ts.net"
        headers["X-Title"] = "Smart Math Academy"
    payload = {
        "model": entry["model"],
        "messages": _normalize_openai_messages(messages),
        "max_tokens": max(16, min(int(max_output_tokens or 2048), 8192)),
    }
    resp = requests.post(url, json=payload, headers=headers, timeout=max(3.0, float(timeout)))
    if resp.status_code >= 400:
        raise RuntimeError(f"HTTP {resp.status_code}")
    body = resp.json()
    choices = body.get("choices") or []
    if not choices:
        raise RuntimeError("empty choices")
    msg = (choices[0] or {}).get("message") or {}
    text = _clean_text(str(msg.get("content") or ""))
    if not text:
        raise RuntimeError("empty content")
    truncated = str((choices[0] or {}).get("finish_reason") or "").lower() == "length"
    usage = body.get("usage") if isinstance(body.get("usage"), dict) else {}
    return text, usage, truncated


def call_anthropic(entry: dict, messages: list[dict], *,
                   max_output_tokens: int = 2048,
                   timeout: float = 45.0) -> tuple[str, dict, bool]:
    url = f"{(entry.get('base_url') or 'https://api.anthropic.com/v1').rstrip('/')}/messages"
    system_parts = []
    chat_msgs = []
    for m in _normalize_openai_messages(messages):
        if m["role"] == "system":
            if isinstance(m["content"], str):
                system_parts.append(m["content"])
        else:
            content = m["content"]
            if isinstance(content, list):
                content = "\n".join(p.get("text", "") for p in content if p.get("type") == "text")
            if str(content).strip():
                chat_msgs.append({"role": m["role"], "content": str(content)})
    if not chat_msgs:
        chat_msgs = [{"role": "user", "content": "سلام"}]
    payload: dict = {
        "model": entry["model"],
        "max_tokens": max(16, min(int(max_output_tokens or 2048), 8192)),
        "messages": chat_msgs,
    }
    if system_parts:
        payload["system"] = "\n\n".join(system_parts)
    headers = {
        "Content-Type": "application/json",
        "x-api-key": entry["key"],
        "anthropic-version": "2023-06-01",
    }
    resp = requests.post(url, json=payload, headers=headers, timeout=max(3.0, float(timeout)))
    if resp.status_code >= 400:
        raise RuntimeError(f"HTTP {resp.status_code}")
    body = resp.json()
    blocks = body.get("content") or []
    text = _clean_text("".join(str(b.get("text") or "") for b in blocks if isinstance(b, dict)))
    if not text:
        raise RuntimeError("empty content")
    truncated = str(body.get("stop_reason") or "").lower() == "max_tokens"
    usage = body.get("usage") if isinstance(body.get("usage"), dict) else {}
    return text, usage, truncated
