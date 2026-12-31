"""سلامت، نسخه و کش‌باستینگ فرانت (راند ۴ — دیپلوی/سینک).

* ``GET /api/version`` — نسخهٔ برنامه/محتوا/اسکیما/اسِت + SHA کامیت و
  مهرهای داخل دیتابیس؛ با همین یک دستور روی سرور معلوم می‌شود آپدیت
  واقعاً اعمال شده یا نه (``curl …/api/version``).
* ``GET /api/health`` / ``/health`` / ``/healthz`` — سلامت دقیق: دیتابیس،
  فاز استارت‌آپ و نسخه‌ها. خطای استارت‌آپ یا دیتابیس = 503؛ در حال
  استارت = 200 با ``ready:false`` تا ارکستریتور وسط سید پروسه را نکشد.
* هوک‌های کش‌باستینگ (بدون دست‌کاری app.py/index.html):
  - HTML همیشه تازه سرو می‌شود (``Cache-Control: no-cache`` و حذف
    هدرهای شرطی) و URL همهٔ ``/assets/*.js|css`` با ``?v=<asset_version>``
    بازنویسی می‌شود؛ asset_version هش محتوای فرانت است، پس هر دیپلوی
    خودکار URL تازه می‌سازد و کش قدیمی دور زده می‌شود.
  - بدنهٔ ``/sw.js`` با همان asset_version مهر می‌شود؛ تغییر هر فایل
    فرانت یعنی بایت‌های SW عوض شده، مرورگر SW تازه نصب می‌کند، کش‌های
    قدیمی در activate پاک می‌شوند و کاربر بدون هارد-رفرش به‌روز می‌شود.
  - به HTML یک نشان نسخه (فوتر) و اسکریپت بررسی آپدیت تزریق می‌شود:
    اگر نسخهٔ سرور عوض شده باشد، توست فارسی «نسخهٔ جدید آماده است»
    با دکمهٔ بارگذاری مجدد نشان داده می‌شود (وسط آزمون خودکار رفرش
    نمی‌کند).
"""
from __future__ import annotations

import gzip
import logging
import re

from flask import Blueprint, jsonify, request

from backend.database import get_db
from backend.startup import get_error, get_phase, is_db_ready, is_ready
from backend.version import asset_version, version_payload

logger = logging.getLogger("app.health")

health_bp = Blueprint("health", __name__)


def _db_status() -> dict:
    conn = None
    try:
        conn = get_db()
        conn.execute("SELECT 1").fetchone()
        return {"status": "ok"}
    except Exception:
        logger.exception("db health check failed")
        return {"status": "error"}
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass


def _db_version_stamps() -> dict:
    """مهرهای نسخه از داخل دیتابیس؛ اگر دیتابیس آماده نیست، خالی."""
    conn = None
    try:
        from backend.migrations import (
            META_APP_VERSION,
            META_LAST_MIGRATED_AT,
            get_schema_version,
            read_meta,
        )
        from backend.seed import seed_status

        conn = get_db()
        seed = seed_status(conn)
        return {
            "schema_version_applied": get_schema_version(conn),
            "db_app_version": read_meta(conn, META_APP_VERSION),
            "last_migrated_at": read_meta(conn, META_LAST_MIGRATED_AT),
            "questions_count": seed["questions_count"],
            "content_digest": (seed["digest"] or "")[:12] or None,
            "content_version_applied": seed["content_version"],
            "content_seeded_at": seed["seeded_at"],
        }
    except Exception:
        logger.exception("db version stamps unavailable")
        return {}
    finally:
        if conn is not None:
            try:
                conn.close()
            except Exception:
                pass


@health_bp.route("/api/version")
@health_bp.route("/version")
def version():
    payload = version_payload()
    payload.update(_db_version_stamps())
    payload.update({
        "ready": is_ready(),
        "db_ready": is_db_ready(),
        "phase": get_phase(),
    })
    resp = jsonify(payload)
    resp.headers["Cache-Control"] = "no-store"
    return resp


@health_bp.route("/health")
@health_bp.route("/api/health")
def health():
    db = _db_status()
    error = get_error()
    status = {
        "status": "ok",
        "ready": is_ready(),
        "db_ready": is_db_ready(),
        "phase": get_phase(),
        "error": bool(error),
        "database": db,
        **version_payload(),
        **_db_version_stamps(),
    }
    if db["status"] != "ok" or error:
        status["status"] = "error"
        return jsonify(status), 503
    return jsonify(status)


@health_bp.route("/api/db-health")
def db_health():
    db_status = _db_status()
    if db_status["status"] != "ok":
        return jsonify({"status": "error", "database": db_status}), 503
    return jsonify({"status": "ok", "database": db_status})


@health_bp.route("/healthz")
def healthz():
    db = _db_status()
    ok = db.get("status") == "ok" and not get_error()
    return jsonify({
        "status": "ok" if ok else "error",
        "database": db.get("status") == "ok",
        "startup_complete": is_ready(),
        "version": version_payload()["version"],
    }), (200 if ok else 503)


# ─── کش‌باستینگ: HTML تازه + URL نسخه‌دار اسِت + SW مهرشده ──────────────────

_ASSET_URL_RE = re.compile(r'((?:/)?assets/[^"\'\s<>]+?\.(?:js|css))(\?[^"\'\s<>]*)?')
_PAGE_PATHS = frozenset({
    "/", "/register-page", "/splash", "/dashboard", "/learn", "/review",
    "/mathlab", "/quiz", "/proofs", "/solver", "/history", "/prediction",
    "/chatbot", "/game", "/games", "/challenges", "/others", "/help",
    "/about", "/myplanner", "/olympiad", "/admin", "/adminpanel",
    "/teacher", "/teacherpanel", "/tasks", "/profile", "/settings",
})
_INJECT_MARKER = "data-r4-version"


def _update_snippet() -> str:
    """نشان نسخهٔ فوتر + بررسی آپدیت (توست، بدون رفرش خودکار)."""
    payload = version_payload()
    fa_version = payload["version"].translate(str.maketrans("0123456789.", "۰۱۲۳۴۵۶۷۸۹٫"))
    return f"""
<div {_INJECT_MARKER} dir="rtl" style="position:fixed;bottom:10px;inset-inline-start:10px;z-index:60;
  font:11px/1.9 Tahoma,sans-serif;color:inherit;opacity:.75;pointer-events:none;
  background:rgba(127,127,127,.16);border-radius:99px;padding:1px 10px;backdrop-filter:blur(4px)">
  نسخهٔ {fa_version}</div>
<script {_INJECT_MARKER}>
window.APP_VERSION = {payload["version"]!r};
window.__ASSET_VERSION__ = {payload["asset_version"]!r};
(function () {{
  var current = window.__ASSET_VERSION__;
  var shown = false;
  function showToast() {{
    if (shown || !document.body) return;
    shown = true;
    var bar = document.createElement('div');
    bar.setAttribute('dir', 'rtl');
    bar.style.cssText = 'position:fixed;bottom:16px;inset-inline:16px;z-index:9999;' +
      'max-width:420px;margin:auto;background:#1f2937;color:#fff;border-radius:14px;' +
      'padding:12px 16px;font:14px Tahoma,sans-serif;display:flex;gap:12px;' +
      'align-items:center;justify-content:space-between;box-shadow:0 8px 30px rgba(0,0,0,.35)';
    var text = document.createElement('span');
    text.textContent = 'نسخهٔ جدید برنامه آماده است.';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'بارگذاری نسخهٔ جدید';
    btn.style.cssText = 'border:0;border-radius:10px;padding:8px 14px;font:inherit;' +
      'font-weight:700;background:#f59e0b;color:#111827;cursor:pointer;white-space:nowrap';
    btn.addEventListener('click', function () {{ location.reload(); }});
    bar.appendChild(text); bar.appendChild(btn);
    document.body.appendChild(bar);
  }}
  function check() {{
    fetch('/api/version', {{ credentials: 'same-origin', cache: 'no-store' }})
      .then(function (r) {{ return r.ok ? r.json() : null; }})
      .then(function (v) {{
        if (v && v.asset_version && v.asset_version !== current) showToast();
      }})
      .catch(function () {{}});
  }}
  if ('serviceWorker' in navigator) {{
    navigator.serviceWorker.addEventListener('controllerchange', function () {{
      /* SW تازه فعال شد؛ اگر این صفحه با اسِت قدیمی باز شده، توست نشان بده */
      check();
    }});
    navigator.serviceWorker.addEventListener('message', function (event) {{
      if (event.data && event.data.type === 'UPDATE_READY') check();
    }});
  }}
  document.addEventListener('visibilitychange', function () {{
    if (!document.hidden) check();
  }});
  setInterval(check, 5 * 60 * 1000);
}})();
</script>
"""


@health_bp.before_app_request
def _strip_conditional_headers():
    """صفحه و SW هرگز 304 نگیرند؛ وگرنه بعد از دیپلوی، مرورگر همان
    HTML/SW قدیمی را نگه می‌دارد و آپدیت دیده نمی‌شود."""
    if request.method != "GET":
        return None
    if (request.path or "") in _PAGE_PATHS or request.path == "/sw.js":
        request.environ.pop("HTTP_IF_NONE_MATCH", None)
        request.environ.pop("HTTP_IF_MODIFIED_SINCE", None)
    return None


@health_bp.after_app_request
def _version_stamp_response(response):
    try:
        if request.method != "GET" or response.status_code != 200:
            return response
        path = request.path or ""
        if path == "/sw.js":
            return _stamp_service_worker(response)
        if path in _PAGE_PATHS and (response.mimetype or "") == "text/html":
            return _stamp_html(response)
        if (
            path.startswith("/assets/")
            and not path.startswith("/assets/vendor/")
            and path.endswith((".js", ".css"))
        ):
            # لودرهای تنبل (lazy_sections.js و…) URL اسِت‌های بعدی را با
            # ?v= دستی قدیمی داخل خودشان دارند؛ بدون این بازنویسی، بعد از
            # دیپلوی همان فایل قدیمی از کش immutable سرو می‌شد.
            return _stamp_asset_body(response)
    except Exception:
        logger.exception("version stamping failed for %s", request.path)
    return response


def _read_body(response) -> tuple[bytes, bool]:
    """بدنهٔ پاسخ (با بازکردن gzip احتمالی app.py) + آیا gzip بود."""
    response.direct_passthrough = False
    raw = response.get_data()
    if (response.headers.get("Content-Encoding") or "").lower() == "gzip":
        try:
            return gzip.decompress(raw), True
        except Exception:
            return raw, False
    return raw, False


def _write_body(response, body: bytes, was_gzip: bool) -> None:
    if was_gzip and len(body) > 1024:
        body = gzip.compress(body, compresslevel=4)
        response.headers["Content-Encoding"] = "gzip"
        response.headers.add("Vary", "Accept-Encoding")
    else:
        response.headers.pop("Content-Encoding", None)
    response.set_data(body)
    response.headers["Content-Length"] = str(len(body))
    # ETag/Last-Modified فایل خام دیگر با بدنهٔ مهرشده نمی‌خواند.
    response.headers.pop("ETag", None)
    response.headers.pop("Last-Modified", None)
    response.headers.pop("Expires", None)


def _stamp_service_worker(response):
    body, was_gzip = _read_body(response)
    text = body.decode("utf-8", "replace")
    stamped = re.sub(
        r"const VERSION = '[^']*';",
        f"const VERSION = 'r4-{asset_version()}';",
        text,
        count=1,
    )
    _write_body(response, stamped.encode("utf-8"), was_gzip)
    response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate"
    response.headers["Service-Worker-Allowed"] = "/"
    return response


def _stamp_asset_body(response):
    body, was_gzip = _read_body(response)
    text = body.decode("utf-8", "replace")
    version = asset_version()
    stamped = _ASSET_URL_RE.sub(lambda m: f"{m.group(1)}?v={version}", text)
    if stamped != text:
        _write_body(response, stamped.encode("utf-8"), was_gzip)
    return response


def _stamp_html(response):
    body, was_gzip = _read_body(response)
    text = body.decode("utf-8", "replace")
    version = asset_version()
    # همهٔ اسِت‌های js/css با هش فعلی فرانت؛ ?v= دستی قدیمی جایگزین می‌شود.
    text = _ASSET_URL_RE.sub(lambda m: f"{m.group(1)}?v={version}", text)
    if _INJECT_MARKER not in text:
        snippet = _update_snippet()
        if "</body>" in text:
            text = text.replace("</body>", snippet + "</body>", 1)
        else:
            text += snippet
    _write_body(response, text.encode("utf-8"), was_gzip)
    # پوستهٔ HTML همیشه از سرور چک شود؛ اسِت‌ها با ?v= نسخه‌دارند و
    # immutable کش می‌شوند، پس این هزینه‌ای ندارد.
    response.headers["Cache-Control"] = "no-cache, must-revalidate"
    return response
