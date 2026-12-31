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


def client_ip() -> str:
    """Real client IP behind the local proxy/tunnel (see app._real_client_ip)."""
    from flask import request

    ra = (request.remote_addr or "").strip()
    if ra in ("127.0.0.1", "::1", ""):
        cf_ip = (request.headers.get("CF-Connecting-IP") or "").strip()
        if cf_ip:
            return cf_ip
        parts = [p.strip() for p in
                 (request.headers.get("X-Forwarded-For") or "").split(",") if p.strip()]
        if parts:
            return parts[-1]
    return ra or "unknown"
