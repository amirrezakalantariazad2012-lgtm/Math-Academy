"""Tiny in-process rate limiter for expensive/public endpoints.

Not a distributed limiter: with one gunicorn worker (the deployed shape)
it is exact; with several workers each gets its own bucket, which still
bounds abuse per process. Login/register have their own DB-backed limits.
"""
from __future__ import annotations

import threading
import time

_BUCKETS: dict[str, list[float]] = {}
_LOCK = threading.Lock()


def rate_limited(key: str, limit: int, window_sec: float = 60.0) -> bool:
    """Record one hit; True when `key` already used `limit` slots."""
    now = time.time()
    with _LOCK:
        bucket = [t for t in _BUCKETS.get(key, []) if now - t < window_sec]
        if len(bucket) >= limit:
            _BUCKETS[key] = bucket
            return True
        bucket.append(now)
        _BUCKETS[key] = bucket
        if len(_BUCKETS) > 5000:  # bound memory under IP churn
            for k in [k for k, v in _BUCKETS.items()
                      if not v or now - v[-1] > window_sec]:
                _BUCKETS.pop(k, None)
    return False


def _valid_ip(value: str) -> str:
    import ipaddress

    try:
        return str(ipaddress.ip_address((value or "").strip()))
    except ValueError:
        return ""


def client_ip() -> str:
    """Real client IP, resistant to X-Forwarded-For spoofing (R5).

    Forwarding headers are honoured ONLY when the direct peer is loopback
    (the local reverse proxy / Cloudflare tunnel — the deployed shape),
    and only when the value parses as a real IP address, so rotating junk
    header values cannot mint fresh rate-limit buckets. Set
    TRUST_PROXY_HEADERS=0 when the app is ever exposed directly, and
    TRUSTED_PROXY_IPS=<csv> to trust specific non-loopback proxies.
    """
    import os

    from flask import request

    ra = (request.remote_addr or "").strip()
    if os.getenv("TRUST_PROXY_HEADERS", "1").strip().lower() in ("0", "false", "no"):
        return _valid_ip(ra) or ra or "unknown"
    trusted = {"127.0.0.1", "::1", ""}
    trusted.update(
        p.strip() for p in os.getenv("TRUSTED_PROXY_IPS", "").split(",") if p.strip()
    )
    if ra in trusted:
        cf_ip = _valid_ip(request.headers.get("CF-Connecting-IP") or "")
        if cf_ip:
            return cf_ip
        # LAST entry = address our proxy actually saw; earlier entries are
        # client-supplied and spoofable.
        parts = [p.strip() for p in
                 (request.headers.get("X-Forwarded-For") or "").split(",") if p.strip()]
        if parts:
            last = _valid_ip(parts[-1])
            if last:
                return last
    return _valid_ip(ra) or ra or "unknown"
