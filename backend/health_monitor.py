"""پایشگر زندهٔ سلامت سرویس‌ها، ثبت قطعی‌ها و ترمیم سریع (Auto-Repair).

سرویس‌های تحت پایش:
  - database   : پایگاه‌داده (PostgreSQL / SQLite)
  - ai_chat    : سرویس چت و معلم هوشمند AI
  - ai_proxy   : پروکسی شبکهٔ سرور برای Gemini (HTTPS_PROXY، در صورت تنظیم)
  - tts        : خواندن صوتی مرورگر (سمت کلاینت؛ سرویس ابری جدا نداریم)
  - live_audio : طوطی دانا (دستیار صوتی روی همان مدل Gemini)
"""
from __future__ import annotations

import logging
import os
import socket
import threading
import time
from collections import deque
from datetime import datetime, timezone
from urllib.parse import urlparse

logger = logging.getLogger("health.monitor")

_LOCK = threading.Lock()

_SERVICE_LABELS = {
    "database": "پایگاه‌داده (DB)",
    "ai_chat": "هوش مصنوعی (چت و آزمون)",
    "ai_proxy": "پروکسی شبکهٔ Gemini",
    "tts": "خواندن صوتی مرورگر",
    "live_audio": "طوطی دانا (دستیار صوتی)",
}

_SERVICES: dict[str, dict] = {
    key: {
        "id": key,
        "label": label,
        "status": "unknown",  # ok | degraded | down | unknown
        "last_ok_at": None,
        "last_error_at": None,
        "last_error": "",
        "consecutive_failures": 0,
        "latency_ms": None,
        "detail": "",
        "last_repair_at": None,
        "last_repair_note": "",
    }
    for key, label in _SERVICE_LABELS.items()
}

_INCIDENTS: deque[dict] = deque(maxlen=40)
_INCIDENT_SEQ = 0


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _push_incident(service: str, status: str, error: str, *, repaired: bool = False, note: str = "") -> None:
    global _INCIDENT_SEQ
    _INCIDENT_SEQ += 1
    _INCIDENTS.appendleft({
        "id": _INCIDENT_SEQ,
        "service": service,
        "label": _SERVICE_LABELS.get(service, service),
        "status": status,
        "error": (error or "")[:240],
        "at": _now_iso(),
        "repaired": bool(repaired),
        "repair_note": (note or "")[:200],
    })


def record_ok(service: str, *, detail: str = "", latency_ms: int | None = None) -> None:
    if service not in _SERVICES:
        return
    with _LOCK:
        st = _SERVICES[service]
        was_bad = st["status"] in ("down", "degraded")
        st["status"] = "ok"
        st["last_ok_at"] = _now_iso()
        st["consecutive_failures"] = 0
        if latency_ms is not None:
            st["latency_ms"] = int(latency_ms)
        if detail:
            st["detail"] = detail[:160]
        if was_bad:
            st["last_error"] = ""
            _push_incident(service, "recovered", "اتصال برقرار شد", repaired=True, note=detail or "بازیابی خودکار")


def record_error(service: str, error: str, *, severity: str = "down") -> None:
    if service not in _SERVICES:
        return
    msg = (str(error or "") or "خطای نامشخص").strip()[:240]
    with _LOCK:
        st = _SERVICES[service]
        st["consecutive_failures"] += 1
        st["status"] = "degraded" if severity == "degraded" and st["consecutive_failures"] < 2 else "down"
        st["last_error_at"] = _now_iso()
        st["last_error"] = msg
        # جلوگیری از تکرار پشت‌سرهم خطای یکسان در فید
        latest = _INCIDENTS[0] if _INCIDENTS else None
        if not (latest and latest["service"] == service and latest["error"] == msg and not latest["repaired"]):
            _push_incident(service, st["status"], msg, repaired=False)


def check_database(*, try_repair: bool = False) -> dict:
    from backend.database import get_db, reset_pg_pools
    t0 = time.monotonic()
    try:
        conn = get_db()
        try:
            conn.execute("SELECT 1").fetchone()
        finally:
            conn.close()
        ms = int((time.monotonic() - t0) * 1000)
        record_ok("database", detail="متصل", latency_ms=ms)
        return {"service": "database", "ok": True, "repaired": False, "message": f"پایگاه‌داده متصل است ({ms}ms)"}
    except Exception as exc:
        err = str(exc)
        if try_repair:
            try:
                reset_pg_pools()
                t1 = time.monotonic()
                conn = get_db()
                try:
                    conn.execute("SELECT 1").fetchone()
                finally:
                    conn.close()
                ms = int((time.monotonic() - t1) * 1000)
                with _LOCK:
                    _SERVICES["database"]["last_repair_at"] = _now_iso()
                    _SERVICES["database"]["last_repair_note"] = "بازنشانی استخر اتصال DB موفق بود"
                record_ok("database", detail="بازنشانی و متصل شد", latency_ms=ms)
                return {"service": "database", "ok": True, "repaired": True, "message": f"استخر اتصال DB ترمیم و وصل شد ({ms}ms)"}
            except Exception as exc2:
                err = str(exc2)
        record_error("database", err)
        return {"service": "database", "ok": False, "repaired": False, "message": f"قطعی پایگاه‌داده: {err[:140]}"}


def check_proxy() -> dict:
    proxy_url = (os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy") or "").strip()
    if not proxy_url:
        record_ok("ai_proxy", detail="مستقیم (بدون پروکسی)", latency_ms=0)
        return {"service": "ai_proxy", "ok": True, "repaired": False, "message": "اتصال مستقیم (پروکسی تنظیم نشده)"}
    try:
        parsed = urlparse(proxy_url if "://" in proxy_url else f"http://{proxy_url}")
        host = parsed.hostname or "127.0.0.1"
        port = parsed.port or 10808
        t0 = time.monotonic()
        with socket.create_connection((host, port), timeout=2.0):
            pass
        ms = int((time.monotonic() - t0) * 1000)
        record_ok("ai_proxy", detail=f"{host}:{port}", latency_ms=ms)
        return {"service": "ai_proxy", "ok": True, "repaired": False, "message": f"پروکسی {host}:{port} در دسترس است ({ms}ms)"}
    except Exception as exc:
        err = f"پروکسی در دسترس نیست ({exc})"
        record_error("ai_proxy", err)
        return {"service": "ai_proxy", "ok": False, "repaired": False, "message": err}


def check_ai_chat_config() -> dict:
    """Zero-token readiness check: فقط وجود GEMINI_API_KEY (بدون فراخوانی مدل)."""
    from backend import gemini_api
    if not gemini_api.is_configured():
        record_error("ai_chat", "کلید GEMINI_API_KEY تنظیم نشده است", severity="degraded")
        return {"service": "ai_chat", "ok": False, "repaired": False,
                "message": "کلید GEMINI_API_KEY روی سرور تنظیم نشده است"}
    detail = f"پیکربندی آماده (gemini / {gemini_api.MODEL})"
    with _LOCK:
        st = _SERVICES["ai_chat"]
        if st["status"] in ("unknown", "ok"):
            st["status"] = "ok"
            st["detail"] = detail[:160]
            st["last_ok_at"] = _now_iso()
    return {"service": "ai_chat", "ok": True, "repaired": False, "message": detail}


def check_tts(*, probe_live: bool = False) -> dict:
    """خواندن صوتی سمت مرورگر است (speechSynthesis) — سرویس ابری جدا نداریم."""
    record_ok("tts", detail="خواندن صوتی مرورگر (کلاینت)", latency_ms=0)
    return {"service": "tts", "ok": True, "repaired": False,
            "message": "خواندن صوتی با صدای مرورگر انجام می‌شود"}


def check_ai_chat(*, try_repair: bool = False) -> dict:
    """تست زندهٔ ارزان همان مدل واحد؛ provider/مدل جایگزینی برای ترمیم نیست."""
    from backend import gemini_api
    if not gemini_api.is_configured():
        record_error("ai_chat", "کلید GEMINI_API_KEY تنظیم نشده است", severity="degraded")
        record_error("live_audio", "طوطی بدون کلید Gemini فقط دستورهای ساده را اجرا می‌کند",
                     severity="degraded")
        return {"service": "ai_chat", "ok": False, "repaired": False,
                "message": "کلید GEMINI_API_KEY روی سرور تنظیم نشده است"}
    t0 = time.monotonic()
    ok, msg = gemini_api.ping()
    ms = int((time.monotonic() - t0) * 1000)
    if ok:
        record_ok("ai_chat", detail=f"gemini / {gemini_api.MODEL}", latency_ms=ms)
        record_ok("live_audio", detail="طوطی آماده", latency_ms=ms)
        return {"service": "ai_chat", "ok": True, "repaired": False,
                "message": f"Gemini ({gemini_api.MODEL}) سالم است ({ms}ms)"}
    record_error("ai_chat", msg)
    return {"service": "ai_chat", "ok": False, "repaired": False, "message": msg}


def repair_all() -> dict:
    """تست زنده و ترمیم سریع تمام سرویس‌های حیاتی."""
    results = [
        check_database(try_repair=True),
        check_proxy(),
        check_ai_chat(try_repair=True),
        check_tts(probe_live=False),
    ]
    repaired_any = any(r.get("repaired") for r in results)
    all_ok = all(r.get("ok") for r in results)
    return {
        "success": True,
        "all_ok": all_ok,
        "repaired": repaired_any,
        "results": results,
        "snapshot": get_health_snapshot(),
    }


def get_health_snapshot() -> dict:
    with _LOCK:
        services = [dict(v) for v in _SERVICES.values()]
        incidents = list(_INCIDENTS)
    outages = sum(1 for s in services if s["status"] == "down")
    degraded = sum(1 for s in services if s["status"] == "degraded")
    overall = "down" if outages else ("degraded" if degraded else "ok")
    return {
        "overall": overall,
        "active_outages": outages,
        "degraded_count": degraded,
        "services": services,
        "incidents": incidents,
        "checked_at": _now_iso(),
    }
