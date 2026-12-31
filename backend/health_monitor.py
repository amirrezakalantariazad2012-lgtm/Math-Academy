"""پایشگر زندهٔ سلامت سرویس‌ها، ثبت قطعی‌ها و ترمیم سریع (Auto-Repair).

سرویس‌های تحت پایش:
  - database   : پایگاه‌داده (PostgreSQL / SQLite)
  - ai_chat    : سرویس چت و معلم هوشمند AI
  - ai_proxy   : پروکسی محلی شبکه برای APIهای خارجی (در صورت تنظیم)
  - tts        : تبدیل متن به صوت (Edge-TTS)
  - live_audio : جمنای زندهٔ صوتی (WebSocket)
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
    "ai_proxy": "پروکسی شبکهٔ AI",
    "tts": "تبدیل متن به صوت (TTS)",
    "live_audio": "جمنای زندهٔ صوتی",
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
    proxy_url = (os.environ.get("AI_PROXY_URL") or "").strip()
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


def _resolve_ai_key_and_cfg():
    from backend.ai_settings import (
        EMBEDDED_DEFAULT_KEY,
        get_active_provider,
        get_provider_key,
        get_provider_model,
    )
    from backend.chat_ai import get_chat_config

    def _key_for(p_name: str) -> str:
        k = get_provider_key(p_name)
        if k:
            return k
        if p_name == "google_ai_studio":
            return (os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "").strip()
        if p_name == "gapgpt":
            return (os.environ.get("GAPGPT_API_KEY") or "").strip()
        if p_name == "runinfra":
            return (os.environ.get("AI_API_KEY") or os.environ.get("RUNINFRA_API_KEY") or EMBEDDED_DEFAULT_KEY or "").strip()
        return ""

    cfg = get_chat_config()
    provider = cfg.get("provider") or get_active_provider()
    model = cfg.get("model") or get_provider_model(provider)
    key = cfg.get("api_key") or _key_for(provider)
    return cfg, provider, model, key, _key_for


def check_ai_chat_config() -> dict:
    """Zero-token readiness check for AI chat configuration (no LLM API call)."""
    try:
        _cfg, provider, model, key, _key_for = _resolve_ai_key_and_cfg()
        if not key:
            record_error("ai_chat", "کلید API تنظیم نشده است", severity="degraded")
            return {"service": "ai_chat", "ok": False, "repaired": False, "message": "کلید API تنظیم نشده است"}
        detail = f"پیکربندی آماده ({provider} / {model})"
        with _LOCK:
            st = _SERVICES["ai_chat"]
            # Preserve an active 'down' state from a recent live failure until deep/repair passes
            if st["status"] in ("unknown", "ok"):
                st["status"] = "ok"
                st["detail"] = detail[:160]
                st["last_ok_at"] = _now_iso()
        return {"service": "ai_chat", "ok": True, "repaired": False, "message": detail}
    except Exception as exc:
        err = f"خطای پیکربندی AI: {exc}"
        record_error("ai_chat", err, severity="degraded")
        return {"service": "ai_chat", "ok": False, "repaired": False, "message": err}


def check_tts(*, probe_live: bool = False) -> dict:
    """Check TTS (edge_tts) readiness without wasting tokens."""
    t0 = time.monotonic()
    try:
        import edge_tts  # noqa: F401
        if probe_live:
            import asyncio

            async def _probe():
                voices = await edge_tts.list_voices()
                return any("fa-IR" in (v.get("Locale") or "") for v in (voices or []))

            has_fa = asyncio.run(_probe())
            ms = int((time.monotonic() - t0) * 1000)
            if has_fa:
                record_ok("tts", detail="Edge-TTS (fa-IR آماده)", latency_ms=ms)
                return {"service": "tts", "ok": True, "repaired": False, "message": f"سرویس صوتی فارسی آماده است ({ms}ms)"}
            record_error("tts", "صدای فارسی در Edge-TTS یافت نشد", severity="degraded")
            return {"service": "tts", "ok": False, "repaired": False, "message": "صدای فارسی در Edge-TTS یافت نشد"}

        ms = int((time.monotonic() - t0) * 1000)
        record_ok("tts", detail="ماژول edge-tts آماده", latency_ms=ms)
        return {"service": "tts", "ok": True, "repaired": False, "message": "ماژول تبدیل متن به صوت آماده است"}
    except Exception as exc:
        err = f"TTS در دسترس نیست ({exc})"
        record_error("tts", err, severity="degraded")
        return {"service": "tts", "ok": False, "repaired": False, "message": err}


def check_ai_chat(*, try_repair: bool = False) -> dict:
    from backend.ai_settings import (
        PROVIDERS,
        set_active_provider,
        set_provider_model,
    )
    from backend.chat_ai import test_api_key

    _cfg, provider, model, key, _key_for = _resolve_ai_key_and_cfg()
    if not key:
        record_error("ai_chat", "کلید API تنظیم نشده است")
        return {"service": "ai_chat", "ok": False, "repaired": False, "message": "کلید API تنظیم نشده است"}

    t0 = time.monotonic()
    ok, msg = test_api_key(key, provider=provider, model=model)
    ms = int((time.monotonic() - t0) * 1000)
    if ok:
        record_ok("ai_chat", detail=f"{provider} / {model}", latency_ms=ms)
        return {"service": "ai_chat", "ok": True, "repaired": False, "message": f"{provider} ({model}) سالم است ({ms}ms)"}

    # تلاش برای ترمیم سریع: سوییچ خودکار به ارائه‌دهنده یا مدل جایگزینِ سالم
    if try_repair:
        candidates = [provider] + [p for p in PROVIDERS.keys() if p != provider]
        for cand_p in candidates:
            cand_key = _key_for(cand_p)
            if not cand_key:
                continue
            cand_models = PROVIDERS[cand_p]["models"]
            for cand_m in cand_models:
                if cand_p == provider and cand_m == model:
                    continue
                t1 = time.monotonic()
                ok2, _ = test_api_key(cand_key, provider=cand_p, model=cand_m)
                ms2 = int((time.monotonic() - t1) * 1000)
                if ok2:
                    if cand_p != provider:
                        set_active_provider(cand_p)
                    set_provider_model(cand_p, cand_m)
                    note = f"سوییچ خودکار به {cand_p} ({cand_m})"
                    with _LOCK:
                        _SERVICES["ai_chat"]["last_repair_at"] = _now_iso()
                        _SERVICES["ai_chat"]["last_repair_note"] = note
                    record_ok("ai_chat", detail=f"{cand_p} / {cand_m}", latency_ms=ms2)
                    return {"service": "ai_chat", "ok": True, "repaired": True, "message": f"ترمیم شد: {note} ({ms2}ms)"}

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
