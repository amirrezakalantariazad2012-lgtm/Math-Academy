"""Embedded credential — REMOVED (security fix 1.2 + راند ۱۱).

This module previously contained an obfuscated (XOR + base64) API key baked
into the source.  That key leaked publicly the moment the repo was shared and
must be treated as compromised — revoke it from the provider dashboard.

From راند ۱۱ the app talks to **OpenRouter** (https://openrouter.ai). The API
key is read ONLY from the environment / external config file:

  * env var  OPENROUTER_API_KEY  (preferred)
  * env var  AI_API_KEY          (legacy alias)
  * data/chat_config.json        (local file outside git, see chat_config.example.json)

Default model is «openrouter/free» → the best free model is picked automatically.
See backend/chat_ai.py:get_chat_config() for the loading order.
"""
from __future__ import annotations


def decode_embedded_api_key() -> str:
    """Kept for backward compatibility — always returns an empty string."""
    return ""
