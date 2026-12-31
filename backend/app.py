from flask import Flask, request, jsonify, send_from_directory, send_file, g, redirect
import datetime
from datetime import timezone
import gzip
import json
import logging
import os
import re
import time
import urllib.error
import urllib.request
import uuid
from urllib.parse import urlencode

from backend.config import get_config_file_name
from backend.database import get_api_server_url
from backend.runtime_mode import get_runtime_mode_details

# Ensure basic logging to console for startup diagnostics
logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(name)s: %(message)s')
app_runtime_mode, app_runtime_source = get_runtime_mode_details()
logging.info("runtime_mode=%s", app_runtime_mode)
logging.info("config_file=%s", get_config_file_name() or "<unknown>")
logging.info("API_SERVER_URL configured=%s", bool(get_api_server_url()))
logging.info("offline_sync enabled=%s", bool(get_api_server_url()) and app_runtime_mode != "server")
if app_runtime_mode == "server":
    logging.info("database=postgresql")
else:
    logging.info("database=sqlite")
from backend.database import (
    get_db,
    hash_password,
    get_insert_id,
    get_user_by_id,
    is_unique_violation,
    upgrade_user_password_hash,
    verify_user_password,
)
from backend.offline_sync import enqueue, start_background_sync
from backend.user_questions import (
    get_topics_with_counts,
    generate_exam,
    list_user_questions,
    get_user_question,
    create_user_question,
    update_user_question,
    delete_user_question,
)
from backend.user_state import (
    get_user_state,
    save_user_state,
    merge_user_state,
    get_user_profile,
    update_user_profile,
    change_user_password,
)
from backend.gamification import award_xp
from backend import auth_session
from backend.auth_session import (
    current_user_id,
    clear_session_cookie,
    create_session,
    destroy_session,
    resolve_session,
    set_session_cookie,
)
from backend.chat_access import get_global_chat_enabled, is_chat_allowed, is_app_access_allowed
from backend.health import health_bp
from backend.security import check_login_allowed, record_login_failure, clear_login_attempts
from backend.username_rules import (
    validate_username,
    validate_fullname,
    normalize_username,
    is_admin_username,
)
from backend.user_device import record_user_session, record_guest_session, normalize_device_payload, resolve_device_fingerprint
from backend.startup import is_ready, is_db_ready, get_phase, get_error, start_background, get_startup_progress
import os


def _remote_api_request(method: str, path: str, payload: dict | None = None, timeout: float = 15.0) -> dict:
    api_base = get_api_server_url()
    if not api_base:
        raise ValueError("API_SERVER_URL or DESKTOP_APP_URL is required for remote API proxy")
    base = api_base.rstrip('/')
    url = f"{base}/{path.lstrip('/')}"
    data = None
    headers = {"Content-Type": "application/json"}
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode('utf-8')
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode('utf-8')
    return json.loads(raw or '{}')


def _uses_remote_shared_data() -> bool:
    """Return true only for the desktop's local API process.

    Challenges, submissions and rankings are shared data.  They must always
    be handled by the VPS database, not by the desktop SQLite cache.  Keeping
    this check here also prevents a server request from proxying to itself.
    """
    return app_runtime_mode != "server" and bool(get_api_server_url())


def _remote_id_for_local_user(user_id):
    """Translate a desktop cache id to its authoritative server id."""
    try:
        value = int(user_id or 0)
    except (TypeError, ValueError):
        return user_id
    if value <= 0:
        return user_id
    try:
        from backend.offline_sync import _resolve_remote_user_id
        return _resolve_remote_user_id(value)
    except Exception:
        # Older local databases do not yet have sync_meta.  In that case the
        # historic id is still the best compatible fallback.
        return value


def _proxy_remote_shared_api(payload: dict | None = None):
    """Forward a shared-data API call to the VPS and preserve its response."""
    body = dict(payload or {})
    if "user_id" in body:
        body["user_id"] = _remote_id_for_local_user(body.get("user_id"))

    query = request.args.to_dict(flat=True)
    if "user_id" in query:
        query["user_id"] = _remote_id_for_local_user(query.get("user_id"))
    path = request.path
    if query:
        path = f"{path}?{urlencode(query)}"

    try:
        result = _remote_api_request(request.method, path, body if request.method != "GET" else None)
        return jsonify(result)
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", "replace")
        try:
            result = json.loads(raw or "{}")
        except json.JSONDecodeError:
            result = {"success": False, "error": "ارتباط با سرور ناموفق بود"}
        return jsonify(result), exc.code
    except Exception:
        app.logger.exception("remote shared API proxy failed: %s %s", request.method, path)
        return jsonify({"success": False, "error": "اتصال به سرور برقرار نشد. دوباره تلاش کنید."}), 503

app = Flask(__name__)
from backend.math_api import math_bp

app.register_blueprint(math_bp)

# راند ۳۰: Knowledge Base API endpoints
from backend.kb_routes import kb_bp
app.register_blueprint(kb_bp)

# راند ۳۱ (فاز ۱۷): Hint Engine API endpoints
from backend.hint_routes import hint_bp
app.register_blueprint(hint_bp)

# راند ۳۱ (فاز ۱۰-۱۳): Adaptive Engine API endpoints
from backend.adaptive_routes import adaptive_bp
app.register_blueprint(adaptive_bp)

# راند ۳۲: AI Tutor (پرامپت‌های تخصصی معلم) + Review Engine (مرور هوشمند)
from backend.tutor_routes import tutor_bp, review_bp
app.register_blueprint(tutor_bp)
app.register_blueprint(review_bp)

# راند ۵۴: دفتر اشتباه‌ها + صف مرور SM-2 + تسلط + کاربرگ چاپی
from backend.review_engine import srs_bp
app.register_blueprint(srs_bp)
from backend.worksheet import worksheet_bp
app.register_blueprint(worksheet_bp)

# ═══ راند ۳۸: حل‌گر هوشمند ترکیبی (Hybrid Smart Solver) + اثبات تعاملی ═══
from backend.solver_routes import solver_bp
app.register_blueprint(solver_bp)

# ═══ راند ۴۹: حافظهٔ مشترک همهٔ هوش‌های مصنوعی ═══
from backend.ai_memory import bp as ai_memory_bp
app.register_blueprint(ai_memory_bp)

# ═══ راند ۳۹: AI همه‌جا — هوش مصنوعی در تک‌تک بخش‌های برنامه ═══
from backend.ai_everywhere import ai_everywhere_bp
app.register_blueprint(ai_everywhere_bp)

# ═══ پنل معلم و تکالیف + جامعه (اطلاع‌رسانی، دوئل ۱ به ۱، چت دوستانه) ═══
from backend.teacher_tasks import teacher_tasks_bp
app.register_blueprint(teacher_tasks_bp)

from backend.personal_tasks import personal_tasks_bp
app.register_blueprint(personal_tasks_bp)

from backend.social_community import social_bp
app.register_blueprint(social_bp)

# ═══ راند ۴۵: جریان جدید آزمون (سنجش تطبیقی + ریشه‌یابی خطا + مسیر جبرانی) ═══
from backend.exam_service import register_exam_routes
register_exam_routes(app)


@app.errorhandler(404)
def handle_not_found(exc):
    # راند ۵۴: فایل استاتیک گمشده ۴۰۴ واقعی می‌گیرد، نه بدنهٔ login.html
    if request.path.startswith("/assets/"):
        return "Not Found", 404
    if request.path.startswith("/api/"):
        return jsonify({"success": False, "error": "مسیر یافت نشد"}), 404
    try:
        if auth_session.resolve_session():
            return redirect("/dashboard")
    except Exception:
        pass
    return send_from_directory(FRONTEND_DIR, "login.html"), 404


@app.errorhandler(Exception)
def handle_unexpected_error(exc):
    from werkzeug.exceptions import HTTPException
    # راند ۴۳: HTTPException (۴۰۰/۴۰۴/۴۰۵ و …) دیگر به ۵۰۰/صفحهٔ ورود پنهان نمی‌شود —
    # قبلاً بدنهٔ JSON خراب هم «خطای داخلی سرور ۵۰۰» می‌شد یا register → login.html با ۲۰۰
    if isinstance(exc, HTTPException):
        if request.path.startswith("/api/"):
            return jsonify({"success": False, "error": exc.description or "درخواست نامعتبر"}), exc.code
        return exc
    if request.path.startswith("/api/"):
        logging.exception("Unhandled API error")
        return jsonify({"success": False, "error": "خطای داخلی سرور"}), 500
    logging.exception("Unhandled page error")
    return send_from_directory(FRONTEND_DIR, "login.html"), 500


# ─── راند ۴۳: قرارداد ۴۰۰ — بدنهٔ نامعتبر هرگز ۵۰۰ نمی‌شود ───

def _json_body() -> dict:
    """بدنهٔ JSON را امن می‌خواند؛ نامعتبر/غایب → None (روت ۴۰۰ می‌دهد)."""
    try:
        data = request.get_json(silent=True)
    except Exception:
        return {}
    return data if isinstance(data, dict) else {}


def _safe_int(v, default: int = 0):
    """تبدیل امن (ارقام فارسی هم) — قبلاً int("many") ۵۰۰ می‌داد."""
    try:
        if isinstance(v, bool):
            return int(v)
        if isinstance(v, (int, float)):
            return int(round(v))
        return int(round(float(str(v).strip().translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹", "0123456789")))))
    except (ValueError, TypeError, OverflowError):
        return default
app.register_blueprint(health_bp)
# راند ۴۵: مرکز اعلان‌ها + سرویس PWA (sw.js با هدر Service-Worker-Allowed)
from backend.notifications import notifications_bp
app.register_blueprint(notifications_bp)
# راند ۶۰: کشف مدل OpenRouter حذف شد (فقط Google AI Studio باقی است؛
# مدل‌ها استاتیک از PROVIDERS می‌آیند)
# راند ۴۶: المپیاد ریاضی — هفته‌های المپیاد + ستاره + لیدربورد
from backend.olympiad import create_olympiad_blueprint
app.register_blueprint(create_olympiad_blueprint())
start_background()
if app_runtime_mode != "server" and get_api_server_url():
    start_background_sync()

# Optional CORS for web integrations; enable with ENABLE_CORS=1 in environment
if os.getenv('ENABLE_CORS', '').lower() in ('1', 'true', 'yes'):
    try:
        from flask_cors import CORS
        _cors_origins = [o.strip() for o in os.getenv('CORS_ORIGINS', 'http://127.0.0.1:8000,http://localhost:8000').split(',') if o.strip()]
        CORS(app, origins=_cors_origins, supports_credentials=False)
        logging.info('CORS enabled via ENABLE_CORS')
    except Exception:
        logging.warning('flask_cors not installed; skipping CORS setup')


def _chat():
    import backend.chat_service as chat_service
    return chat_service

_ACCESS_SKIP_PREFIXES = (
    "/api/user/access",
    "/api/chat/status",
    "/api/ready",
    "/assets/",
)

_STARTUP_OPEN_PATHS = frozenset({"/", "/register-page", "/splash", "/dashboard"})


_EARLY_API_PREFIXES = (
    "/api/chat/",
    "/api/chat/status",
    "/api/math/compute",
    "/api/leaderboard",
    "/api/challenges/",
    "/api/admin/users",
    "/login",
    "/register",
    "/guest-login",
)

# ─── مسیرهای عمومی API (بخش ۱.۳) — whitelist صریح؛ هر چیز دیگری /api/*
# باید با نشست معتبر (کوکی HttpOnly) صدا زده شود.
_PUBLIC_API_PREFIXES = (
    "/api/ready",
    "/api/health",
    "/api/auth/",
    "/api/math/compute",
    "/api/quiz/topics",
    "/api/leaderboard",
    "/api/challenges/active",
    "/api/challenges/league",
    "/api/learn/curriculum",   # مرور مهمان؛ اگر user_id بدهند باید با نشست بخواند
    "/api/learn/sampad",       # راند ۲۷: روتهٔ خودش گیت مهمان/سمپاد دارد (locked JSON ساختاریافته)
    "/api/teacher/topics",     # راند ۱۸: مرور مباحث حالت معلم برای مهمان
    "/api/teacher/lesson",     # راند ۱۸: جلسهٔ سقراطی درس‌ها
    "/api/kb/stats",          # راند ۳۰: آمار Knowledge Base (public برای نمایش در پنل)
    "/api/kb/chapters",       # راند ۳۰: لیست فصل‌ها (public)
    "/api/kb/chapter/",        # راند ۳۰: جزئیات یک فصل (public — فقط متن کتاب درسی)
    "/api/kb/search",         # راند ۳۰: جست‌وجو در Knowledge Base (public)
    "/api/kb/prereq/",        # راند ۳۰: زنجیره‌ی پیش‌نیاز (public)
    "/api/textbook/catalog",  # فهرست کتاب‌های PDF وزارتی و سمپاد
    "/api/textbook/stats",   # دیباگ راند ۴۵: آمار کتاب‌ها (عمومی؛ مثل /api/kb/stats — قبلاً ۴۰۱ می‌داد و با کاتالوگ ناسازگار بود)
    "/api/textbook/pdf/",     # سرو فایل PDF کتاب درسی و تکمیلی
    "/api/textbook/search",   # جست‌وجو در متن کتاب‌های درسی و تکمیلی
    "/api/ai/live-assist",    # دستیار زندهٔ صفحه (بینایی + صوتی جمنای با فالبک)
    "/api/ai/tts",            # تبدیل متن به صوت فارسی (Neural TTS)
    "/api/ai/stt",            # راند ۵۷: گفتار به متن میکروفون طوطی (عمومی، حین آزمون قفل)
    "/api/personal-tasks/ai-plan",  # پیشنهاد برنامهٔ تسک شخصی با AI (برای همه از جمله مهمان)
    "/api/tasks/attachment/", # دانلود/نمایش فایل پیوست تکالیف معلم
    "/api/hint/levels",      # راند ۳۱: سطح‌های Hint (public برای UI)
    "/api/solver/",           # راند ۳۸: حل‌گر هوشمند + اثبات تعاملی (گایت پایه/مهمان داخلی هر روت است)
    "/api/content/topic",     # راند ۴۱: جزئیات محتوای کتاب‌محور (گایت پایه/سمپاد داخل روت — خطای ۴۰۳ دوست‌داشتنی)
    "/api/olympiad/state",    # دیباگ راند ۴۵: فقط وضعیت enabled برای مهمان (گیت هفته‌ها/پیشرفت داخل خود روت)
    "/api/olympiad/leaderboard",  # دیباگ راند ۴۵: روت از نشست استفاده نمی‌کند؛ ۴۰۱ زائد بود (مثل /api/leaderboard عمومی است)
)


def _body_user_id() -> int | None:
    """Client-supplied user_id (query or JSON body) — never trusted alone."""
    return _request_user_id()


@app.before_request
def _reject_oversized_payload():
    if (request.path or "") != "/api/teacher/tasks/upload":
        cl = request.content_length
        if cl is not None and cl > 2 * 1024 * 1024:
            return jsonify({"success": False, "error": "حجم درخواست بیش از حد مجاز (۲ مگابایت) است"}), 413


@app.after_request
def no_cache_api(response):
    """پاسخ‌های API هرگز کش نشوند + هدرهای امنیتی + فشرده‌سازی سبک gzip."""
    try:
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "SAMEORIGIN"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        response.headers["Permissions-Policy"] = "camera=(self), microphone=(self), geolocation=()"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self' data: blob:; "
            "script-src 'self' 'unsafe-inline'; "
            "style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data: blob:; "
            "connect-src 'self'; "
            "font-src 'self' data:;"
        )
        response.headers["Server"] = "SmartMath"
        if (request.path or "").startswith("/api/"):
            # Routes may opt into caching (public static-ish payloads, PDFs)
            # by setting Cache-Control themselves; everything else no-store.
            if "Cache-Control" not in response.headers:
                response.headers["Cache-Control"] = "no-store, must-revalidate"
        elif (request.path or "").startswith("/assets/") and response.status_code == 200:
            if request.args.get("v"):
                response.headers["Cache-Control"] = "public, max-age=604800, immutable"
                response.headers.pop("Expires", None)
            else:
                response.headers["Cache-Control"] = "public, max-age=3600"
                response.headers.pop("Expires", None)
        if (
            response.status_code == 200
            and "Content-Encoding" not in response.headers
            and "gzip" in (request.headers.get("Accept-Encoding") or "").lower()
            and response.mimetype in (
                "text/html",
                "text/css",
                "application/javascript",
                "text/javascript",
                "application/json",
            )
        ):
            response.direct_passthrough = False
            raw = response.get_data()
            if len(raw) > 1024:
                gz = gzip.compress(raw, compresslevel=4)
                if len(gz) < len(raw):
                    response.set_data(gz)
                    response.headers["Content-Encoding"] = "gzip"
                    response.headers["Content-Length"] = str(len(gz))
                    response.headers.add("Vary", "Accept-Encoding")
    except Exception:
        pass
    return response


@app.before_request
def enforce_api_authentication():
    """IDOR guard (1.3): resolve identity from the session cookie.

    * Public endpoints (explicit whitelist) pass through.
    * Everything else under /api/* requires a valid session; otherwise 401.
    * When a session exists AND the client also sent user_id, the two must
      match — accessing another user's id returns 403.
    """
    path = request.path or ""
    if not path.startswith("/api/"):
        return None
    if any(path.startswith(p) for p in _PUBLIC_API_PREFIXES):
        is_public = True
    elif path == "/api/textbook" and request.method == "GET":
        is_public = True
    elif (
        path.startswith("/api/textbook/lesson/")
        or path.startswith("/api/textbook/chapter/")
        or path.startswith("/api/learn/lesson/")
    ) and request.method == "GET":
        is_public = True
    else:
        is_public = False

    uid = resolve_session()
    g.user_id = uid

    _TARGET_USER_ID_ROUTES = (
        re.compile(r"^/api/teacher/tasks/\d+/(review|return)$"),
        re.compile(r"^/api/teacher/users/role$"),
        re.compile(r"^/api/social/moderate$"),
        re.compile(r"^/api/admin/panel/activity$"),
    )
    if any(rx.match(path) for rx in _TARGET_USER_ID_ROUTES):
        client_uid = None
    else:
        client_uid = _body_user_id() if (is_public or uid is not None) else None
    if uid is not None and client_uid is not None and int(client_uid) != int(uid):
        return jsonify({
            "success": False,
            "error": "دسترسی به حساب کاربران دیگر مجاز نیست.",
            "auth_mismatch": True,
        }), 403

    if is_public:
        return None
    if uid is None:
        return jsonify({
            "success": False,
            "error": "برای دسترسی به این بخش باید وارد حساب کاربری شوید.",
            "auth_required": True,
        }), 401
    return None


@app.route("/api/auth/logout", methods=["POST"])
def api_auth_logout():
    uid = current_user_id()
    if uid:
        try:
            from backend.admin_security import log_activity

            log_activity(uid, "logout", ip=request.remote_addr or "")
        except Exception:
            pass
    destroy_session()
    resp = jsonify({"success": True})
    return clear_session_cookie(resp)


@app.route("/api/auth/session", methods=["GET"])
def api_auth_session():
    uid = current_user_id()
    if not uid:
        return jsonify({"success": True, "authenticated": False})
    profile = get_user_profile(uid) or {}
    return jsonify({
        "success": True,
        "authenticated": True,
        "user_id": uid,
        "user": {
            "id": uid,
            "fullname": profile.get("fullname"),
            "username": profile.get("username"),
            "grade": profile.get("grade"),
            "xp": profile.get("xp"),
            "avatar": profile.get("avatar"),
            "role": _get_user_role(uid, profile.get("username")),
            "is_admin": _is_admin_uid(uid, profile.get("username")),
        },
    })


@app.before_request
def startup_gate():
    if is_ready():
        return None
    path = request.path or ""
    if path in _STARTUP_OPEN_PATHS or path.startswith("/assets/"):
        return None
    if path == "/api/ready":
        return None
    if is_db_ready() and any(path.startswith(p) or path == p for p in _EARLY_API_PREFIXES):
        return None
    if path.startswith("/api/"):
        return jsonify({
            "success": False,
            "error": "برنامه هنوز در حال راه‌اندازی است. چند لحظه صبر کنید.",
            "starting": True,
            "phase": get_phase(),
        }), 503
    return None


# ─── راند ۲۱: حضور + لاگ خودکار فعالیت ──────────────────────────────

_R21_ACTIVITY_SKIP_PATHS = {
    "/api/ready", "/api/auth/session", "/api/user/state", "/api/user/access",
    "/api/notifications", "/api/proofs/done", "/api/challenges/league",
    "/api/leaderboard", "/api/chat/status", "/api/learn/curriculum",
    "/api/user/profile", "/api/sync/tick", "/api/ai/tts", "/api/ai/stt",
    "/api/learn/quests", "/api/learn/summary", "/api/ai/briefing",
}


# ═══ راند ۴۵: گیت ضدتقلب — حین آزمونِ در جریان، مسیرهای AI/حل‌گر قفل می‌شوند ═══
# منبع حقیقت: جدول exams (finished_at IS NULL و started_at ≤ ۲h) + قفل درون‌حافظه‌ای
# (exam_lock). شامل مسیرهای AI همه‌جا (ai_everywhere_bp)، چت، حل‌گر، حساب هندسی، هینت و
# معلم — چون همه‌شان روی blueprint هستند، این before_request تنها نقطهٔ تمیزِ گیت است.
_EXAM_LOCKED_PREFIXES = (
    "/api/ai/",
    "/api/chat",
    "/api/solve",
    "/api/solver/",
    "/api/math/compute",
    "/api/hint/",
    "/api/tutor/",
    "/api/review/",
    "/api/adaptive/",
)


@app.before_request
def r45_exam_ai_lock():
    """اگر کاربر نشست‌دار آزمونِ در جریان دارد، دسترسی AI قطع می‌شود (403 فارسی)."""
    path = request.path or ""
    # Status must stay readable during an exam so the UI can show the
    # locked state instead of treating a 403 as a chat outage.
    if path == "/api/chat/status":
        return None
    if not any(path == p or path.startswith(p) for p in _EXAM_LOCKED_PREFIXES):
        return None
    uid = getattr(g, "user_id", None)
    if not uid:
        return None
    from backend.exam_lock import require_no_active_exam
    ok, denial = require_no_active_exam(uid)
    if not ok:
        return denial
    return None


@app.before_request
def r21_track_activity_and_presence():
    """مدت‌زمان آنلاین (presence) + لاگِ خودکارِ فراخوانی‌های POST کاربران."""
    uid = getattr(g, "user_id", None)
    if not uid:
        return None
    path = request.path or ""
    if not path.startswith("/api/"):
        return None
    try:
        from backend.admin_security import log_activity, should_log_api_call, touch_presence

        touch_presence(uid)
        if request.method == "POST" and path not in _R21_ACTIVITY_SKIP_PATHS:
            if should_log_api_call(uid, path):
                log_activity(uid, "api", path=path, ip=request.remote_addr or "")
    except Exception:
        pass
    return None


def _primary_admin_name() -> str:
    from backend.database import get_admin_username

    return get_admin_username().lower()


def _get_user_role(user_id: int | None, username: str | None = None) -> str:
    if not user_id:
        return "user"
    try:
        conn = get_db()
        try:
            row = conn.execute(
                "SELECT username, role FROM users WHERE id = %s", (user_id,)
            ).fetchone()
        finally:
            conn.close()
        if not row:
            return "user"
        try:
            role = str(row.get("role") or "").strip().lower()
            if role in ("admin", "teacher"):
                return role
        except (KeyError, IndexError):
            pass
        if str(row.get("username") or "").lower() == _primary_admin_name():
            return "admin"
        return "user"
    except Exception:
        return "user"


def _is_admin_uid(user_id: int | None, username: str | None = None) -> bool:
    if not user_id:
        return False
    if _get_user_role(user_id, username) == "admin":
        return True
    try:
        from backend.challenges import is_admin_user

        return is_admin_user(int(user_id))
    except Exception:
        return False


def _request_user_id() -> int | None:
    if request.method == "GET":
        return request.args.get("user_id", type=int)
    data = request.get_json(silent=True) if request.is_json else None
    if isinstance(data, dict) and data.get("user_id") is not None:
        try:
            uid = int(data.get("user_id") or 0)
            return uid if uid > 0 else None
        except (TypeError, ValueError):
            return None
    return None


@app.before_request
def enforce_blocked_user_access():
    path = request.path or ""
    if not path.startswith("/api/"):
        return None
    for prefix in _ACCESS_SKIP_PREFIXES:
        if path.startswith(prefix):
            return None
    # Session identity first: a blocked user who simply omits user_id from
    # the request must still be blocked.
    user_id = getattr(g, "user_id", None) or _request_user_id()
    if not user_id:
        return None
    allowed, msg = is_app_access_allowed(user_id)
    if not allowed:
        return jsonify({
            "success": False,
            "error": msg,
            "access_blocked": True,
        }), 403
    return None

FRONTEND_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "frontend"))


def find_user_by_username(conn, username: str):
    return conn.execute(
        "SELECT * FROM users WHERE LOWER(username) = LOWER(%s)",
        (username,),
    ).fetchone()


# ─── صفحات ───────────────────────────────────────────────

@app.route("/api/ready")
def api_ready():
    err = get_error()
    # Log ready checks for debugging the desktop client
    try:
        logging.getLogger('app.api_ready').info('api_ready called — phase=%s ready=%s error=%s', get_phase(), is_ready(), err)
    except Exception:
        pass
    if err:
        # return an error payload when startup errored
        logging.error("api_ready reporting startup error: %s", err)
        payload = {
            "status": "error",
            "ready": False,
            "startup_complete": False,
            "phase": get_phase(),
            "error": "خطا در راه‌اندازی برنامه",
            **get_startup_progress(),
        }
        r = jsonify(payload)
        return r, 500
    resp = {
        "status": "ready" if is_ready() else "starting",
        "ready": is_ready(),
        "startup_complete": is_ready(),
        "database": is_db_ready(),
        "phase": get_phase(),
    }
    return jsonify(resp)


@app.route("/splash")
def splash_page():
    return send_from_directory(FRONTEND_DIR, "splash.html")


@app.route("/")
def login_page():
    try:
        if auth_session.resolve_session():
            return redirect("/dashboard")
    except Exception:
        pass
    return send_from_directory(FRONTEND_DIR, "login.html")


@app.route("/register-page")
def register_page():
    try:
        if auth_session.resolve_session():
            return redirect("/dashboard")
    except Exception:
        pass
    return send_from_directory(FRONTEND_DIR, "register.html")


@app.route("/dashboard")
def dashboard():
    return send_from_directory(FRONTEND_DIR, "index.html")


@app.route("/<any(learn,review,mathlab,quiz,proofs,solver,history,prediction,chatbot,game,games,challenges,others,help,about,myplanner,olympiad,admin,adminpanel,teacher,teacherpanel,tasks,profile,settings):section>")
def spa_section_route(section):
    if section in ("admin", "adminpanel", "teacher", "teacherpanel"):
        try:
            if not auth_session.resolve_session():
                return redirect("/")
        except Exception:
            return redirect("/")
    return send_from_directory(FRONTEND_DIR, "index.html")


# ─── فایل‌های استاتیک (css / js / icons) ────────────────

@app.route("/assets/<path:filename>")
def assets(filename):
    assets_dir = os.path.join(FRONTEND_DIR, "assets")
    long_cache = filename.startswith(("vendor/", "fonts/", "images/")) or bool(request.args.get("v"))
    return send_from_directory(
        assets_dir,
        filename,
        max_age=604800 if long_cache else 3600,
    )


# ─── ثبت نام ─────────────────────────────────────────────

_AVATAR_DATA_RE = re.compile(r"^data:image/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$", re.I)
_REG_IP_TIMES: dict[str, list[float]] = {}
_LOGIN_IP_FAILS: dict[str, list[float]] = {}


def _real_client_ip() -> str:
    ra = (request.remote_addr or "").strip()
    if ra in ("127.0.0.1", "::1", ""):
        # Behind the local reverse proxy / Cloudflare tunnel only.
        # CF-Connecting-IP is overwritten by the Cloudflare edge, so a
        # client cannot spoof it through the tunnel.
        cf_ip = (request.headers.get("CF-Connecting-IP") or "").strip()
        if cf_ip:
            return cf_ip
        # X-Forwarded-For: the LAST entry is the address our proxy actually
        # saw; earlier entries are client-supplied and spoofable (they used
        # to defeat the login/register rate limits).
        xff_parts = [p.strip() for p in (request.headers.get("X-Forwarded-For") or "").split(",") if p.strip()]
        if xff_parts:
            return xff_parts[-1]
    return ra or "unknown"


# ─── ریت‌لیمیت سبک برای مسیرهای عمومیِ پرهزینه (AI/TTS/STT) ───
from backend.rate_limit import rate_limited as _rate_limited


def _public_ai_rate_guard(kind: str, limit: int, window_sec: float = 60.0):
    """429 response for unauthenticated-cost endpoints, else None.

    Logged-in users get a higher allowance keyed by account; guests by IP.
    """
    uid = current_user_id()
    if uid:
        key, lim = f"{kind}:u{uid}", limit * 3
    else:
        key, lim = f"{kind}:ip{_real_client_ip()}", limit
    if _rate_limited(key, lim, window_sec):
        return jsonify({
            "success": False,
            "error": "درخواست‌ها پشت سر هم زیاد شد؛ کمی صبر کن و دوباره تلاش کن.",
            "rate_limited": True,
        }), 429
    return None


def _validate_avatar_value(raw) -> tuple[str | None, str | None]:
    if raw is None or str(raw).strip() == "":
        return "", None
    s = str(raw).strip()
    if len(s) > 280_000:
        return None, "حجم عکس پروفایل بیش از حد مجاز (۲۸۰ کیلوبایت) است"
    if not _AVATAR_DATA_RE.match(s):
        return None, "فرمت عکس پروفایل نامعتبر است"
    return s, None


@app.route("/register", methods=["POST"])
def register():
    data = request.json or {}
    cip = _real_client_ip()
    now_ts = time.time()
    recent_regs = [t for t in _REG_IP_TIMES.get(cip, []) if now_ts - t < 3600]
    if len(_REG_IP_TIMES) > 5000:
        for _k in [k for k, v in _REG_IP_TIMES.items() if not v or now_ts - v[-1] > 3600]:
            _REG_IP_TIMES.pop(_k, None)
    if len(recent_regs) >= 5:
        return jsonify({"success": False, "error": "تعداد ثبت‌نام‌های اخیر از این آی‌پی بیش از حد مجاز است؛ کمی بعد تلاش کنید"}), 429

    raw_fullname = data.get("fullname")
    username = normalize_username(data.get("username"))
    password = data.get("password") if isinstance(data.get("password"), str) else ""
    grade    = str(data.get("grade") or "").strip()

    if not all([(raw_fullname or "").strip(), username, password, grade]):
        return jsonify({"success": False, "error": "همه فیلدها الزامی هستند"}), 400
    fullname, fn_err = validate_fullname(raw_fullname)
    if fn_err:
        return jsonify({"success": False, "error": fn_err}), 400

    # راند ۷: فقط پایه‌های کتاب درسی ۷/۸/۹ (نرمال‌سازی ارقام فارسی)
    _FA2EN = str.maketrans("۰۱۲۳۴۵۶۷۸۹", "0123456789")
    grade = grade.translate(_FA2EN)
    if grade not in ("7", "8", "9"):
        return jsonify({"success": False, "error": "پایه تحصیلی باید هفتم، هشتم یا نهم باشد"}), 400

    ok_name, name_err = validate_username(username, check_reserved=True)
    if not ok_name:
        return jsonify({"success": False, "error": name_err}), 400

    if len(password) < 5:
        return jsonify({"success": False, "error": "رمز عبور باید حداقل ۵ کاراکتر باشد"}), 400

    avatar, av_err = _validate_avatar_value(data.get("avatar"))
    if av_err:
        return jsonify({"success": False, "error": av_err}), 400

    session_token = None
    conn = get_db()
    try:
        if find_user_by_username(conn, username):
            return jsonify({"success": False, "error": "این نام کاربری قبلاً ثبت شده است؛ نام دیگری انتخاب کنید"}), 409

        # Insert user and get the ID immediately to avoid transaction isolation issues
        is_sqlite = getattr(conn, '_is_sqlite', False)
        new_hash = hash_password(password)
        from datetime import datetime as _dt
        from backend.admin_security import seal_password

        created_now = _dt.now(timezone.utc).replace(tzinfo=None).isoformat(sep=" ", timespec="seconds")
        # راند ۲۴: فلگ سمپاد — محتوای ویژهٔ مدارس سمپاد (تیزهوشان)
        is_sampad = 1 if (data.get("is_sampad") in (True, 1, "1", "true", "True")) else 0
        insert_sql = (
            "INSERT INTO users(fullname, username, password, password_hash, grade, avatar, "
            "created_at, password_enc, role, is_sampad) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'user', %s)"
        )
        if not getattr(conn, "_is_sqlite", False):
            insert_sql += " RETURNING id"

        cursor = conn.execute(
            insert_sql,
            (fullname, username, new_hash, new_hash, grade, avatar, created_now, seal_password(password), is_sampad),
        )
        user_id = get_insert_id(cursor, conn)
        
        device = normalize_device_payload(data.get("device"), request)
        if user_id and user_id > 0:
            # Pass the same connection to record_user_session
            # This function will insert into user_sessions without committing
            record_user_session(user_id, "register", device, request=request, conn=conn)
            # Now commit both the user insert and session insert in one transaction
            conn.commit()
            try:
                from backend.admin_security import log_activity
                log_activity(
                    int(user_id),
                    "register",
                    detail=f"ثبت‌نام پایه {grade}" + (" (سمپاد)" if is_sampad else ""),
                    path="/register",
                    ip=cip,
                )
            except Exception:
                pass
            # Auto-login: mint an HttpOnly session cookie right away (1.3)
            try:
                session_token = create_session(user_id)
            except Exception:
                logging.exception("could not create auth session after register")
                session_token = None
            if get_api_server_url() and app_runtime_mode != "server":
                enqueue(
                    'register_user',
                    {
                        "fullname": fullname,
                        "username": username,
                        "password": password,  # encrypted at rest by offline_sync.enqueue (1.4)
                        "grade": grade,
                        "avatar": avatar,
                        "device": data.get("device"),
                        "is_sampad": bool(is_sampad),
                    },
                    user_id,
                )
                enqueue(
                    'user_profile',
                    {
                        "fullname": fullname,
                        "grade": grade,
                        "avatar": avatar,
                    },
                    user_id,
                )
                enqueue('sync_user_state', {}, user_id)
            _REG_IP_TIMES[cip] = [t for t in _REG_IP_TIMES.get(cip, []) if now_ts - t < 3600] + [now_ts]
        else:
            conn.rollback()
            user_id = None
        response = jsonify({"success": True, "user_id": user_id})
        if user_id and session_token:
            response = set_session_cookie(response, session_token)
        return response

    except Exception as exc:
        conn.rollback()
        if is_unique_violation(exc):
            return jsonify({"success": False, "error": "این نام کاربری قبلاً ثبت شده است؛ نام دیگری انتخاب کنید"}), 409
        logging.exception("register failed for username=%s", (data or {}).get("username"))
        return jsonify({"success": False, "error": "خطا در ثبت نام. دوباره تلاش کنید."}), 500

    finally:
        conn.close()


# ─── ورود ────────────────────────────────────────────────

@app.route("/login", methods=["GET"])
def login_page_redirect():
    # FIX: GET /login قبلا 405 مي داد - حالا صفحه ورود نشان داده مي شود
    try:
        if auth_session.resolve_session():
            return redirect("/dashboard")
    except Exception:
        pass
    return send_from_directory(FRONTEND_DIR, "login.html")


@app.route("/login", methods=["POST"])
def login():
    data = request.json or {}

    username = normalize_username(data.get("username"))
    password = data.get("password") if isinstance(data.get("password"), str) else ""

    if not username or not password:
        return jsonify({"success": False, "error": "نام کاربری و رمز عبور الزامی هستند"})

    ok_name, name_err = validate_username(username)
    if not ok_name:
        return jsonify({"success": False, "error": name_err})

    client_ip = _real_client_ip()
    fail_key = f"{client_ip}:{username.lower()}"
    now_ts = time.time()
    recent_fails = [t for t in _LOGIN_IP_FAILS.get(fail_key, []) if now_ts - t < 900]
    if len(_LOGIN_IP_FAILS) > 5000:
        for _k in [k for k, v in _LOGIN_IP_FAILS.items() if not v or now_ts - v[-1] > 900]:
            _LOGIN_IP_FAILS.pop(_k, None)
    if len(recent_fails) >= 5:
        return jsonify({"success": False, "error": "تعداد تلاش‌های ناموفق زیاد است؛ ۱۵ دقیقه دیگر امتحان کنید"}), 429
    allowed, rate_msg = check_login_allowed(client_ip, username)
    if not allowed:
        return jsonify({"success": False, "error": rate_msg}), 429

    conn = get_db()
    try:
        user = find_user_by_username(conn, username)
        if not user:
            # Same KDF cost as a wrong password: response timing must not
            # reveal whether the username exists.
            from backend.database import verify_dummy_password
            verify_dummy_password(password)
            recent_fails.append(now_ts)
            _LOGIN_IP_FAILS[fail_key] = recent_fails
            record_login_failure(client_ip, username)
            # 1.7: one unified message — no username-existence disclosure
            return jsonify({"success": False, "error": "نام کاربری یا رمز عبور اشتباه است"})

        ok, needs_upgrade = verify_user_password(user, password)
        if not ok:
            recent_fails.append(now_ts)
            _LOGIN_IP_FAILS[fail_key] = recent_fails
            record_login_failure(client_ip, username)
            try:
                from backend.admin_security import log_activity

                log_activity(None, "login_failed", detail=username, ip=client_ip)
            except Exception:
                pass
            return jsonify({"success": False, "error": "نام کاربری یا رمز عبور اشتباه است"})
        if needs_upgrade:
            # 1.1 lazy migration: legacy unsalted SHA-256 → salted pbkdf2
            upgrade_user_password_hash(int(user["id"]), password)

        access_ok, access_msg = is_app_access_allowed(user["id"])
        if not access_ok:
            return jsonify({"success": False, "error": access_msg, "access_blocked": True}), 403

        device = normalize_device_payload(data.get("device"), request)

        # ادمین مثل بقیه مستقیم وارد می‌شود (تأیید بات بله حذف شد)
        clear_login_attempts(client_ip, username)
        record_user_session(user["id"], "login", device, request=request)

        # راند ۲۱: گاوصندوق رمز (بک‌فیل کاربران قدیمی) + تاریخ عضویت + لاگ ورود
        try:
            from datetime import datetime as _dt2
            from backend.admin_security import log_activity, store_password_enc

            _c = get_db()
            try:
                _row = _c.execute(
                    "SELECT password_enc, created_at FROM users WHERE id = %s",
                    (user["id"],),
                ).fetchone()
                if _row and not _row.get("password_enc"):
                    store_password_enc(int(user["id"]), password)
                if _row and not _row.get("created_at"):
                    _c.execute(
                        "UPDATE users SET created_at = %s WHERE id = %s",
                        (_dt2.now(timezone.utc).replace(tzinfo=None).isoformat(sep=" ", timespec="seconds"), user["id"]),
                    )
                _c.commit()
            finally:
                _c.close()
            log_activity(int(user["id"]), "login", detail=username, ip=client_ip)
        except Exception:
            logging.exception("r21 login bookkeeping failed (non-fatal)")

        if get_api_server_url() and app_runtime_mode != "server":
            enqueue('sync_user_state', {}, user['id'])
            # Establish remote id mapping once for existing accounts.
            try:
                from backend.offline_sync import (
                    _get_sync_meta,
                    _remote_login_user_id,
                    _store_remote_user_id,
                )
                if not _get_sync_meta(f"remote_uid:{int(user['id'])}"):
                    remote_id = _remote_login_user_id(username, password)
                    if remote_id:
                        _store_remote_user_id(int(user["id"]), int(remote_id))
            except Exception:
                # 4.1: never swallow silently — log the sync failure with traceback
                logging.exception("post-login remote id mapping failed for user %s", user["id"])

        response = jsonify({
            "success": True,
            "user": {
                "id":       user["id"],
                "fullname": user["fullname"],
                "username": user["username"],
                "grade":    user["grade"],
                "xp":       user["xp"],
                "avatar":   user["avatar"],
                "role":     _get_user_role(int(user["id"]), user["username"]),
                "is_admin": _is_admin_uid(int(user["id"]), user["username"]),
                # راند ۲۴: فلگ سمپاد (تیزهوشان)
                "is_sampad": bool(int(user["is_sampad"] or 0)) if user.get("is_sampad") is not None else False,
            }
        })
        # 1.3: HttpOnly session cookie — identity now comes from the server
        try:
            response = set_session_cookie(response, create_session(int(user["id"])))
        except Exception:
            logging.exception("could not create auth session after login")
        return response

    finally:
        conn.close()


# ─── ورود مهمان ──────────────────────────────────────────

@app.route("/guest-login", methods=["POST"])
def guest_login():
    data = request.json or {}
    device = normalize_device_payload(data.get("device"), request)
    record_guest_session(device, request=request)
    return jsonify({"success": True})


def _build_access_status_payload(user_id: int | None = None) -> dict:
    if not user_id:
        return {"success": True, "access_allowed": True, "access_block_reason": ""}
    allowed, reason = is_app_access_allowed(user_id)
    return {
        "success": True,
        "access_allowed": allowed,
        "access_block_reason": reason or "",
    }


@app.route("/api/user/access", methods=["GET"])
def user_access_status():
    # 1.3: identity comes from the session, not the querystring
    user_id = current_user_id() or request.args.get("user_id", type=int)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    if _uses_remote_shared_data():
        return _proxy_remote_shared_api()
    return jsonify(_build_access_status_payload(user_id))


# ─── پروفایل و وضعیت کاربر ───────────────────────────────

@app.route("/api/user/profile", methods=["GET"])
def user_profile():
    # 1.3: session identity wins; client user_id is ignored
    user_id = current_user_id() or request.args.get("user_id", type=int)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400

    user = get_user_profile(user_id)
    if not user:
        return jsonify({"success": False, "error": "کاربر یافت نشد"}), 404
    user["role"] = _get_user_role(user_id, user.get("username"))
    user["is_admin"] = user["role"] == "admin"
    # راند ۲۴: فلگ سمپاد در پروفایل هم منتشر شود
    user["is_sampad"] = bool(int(user.get("is_sampad") or 0))
    return jsonify({"success": True, "user": user})


@app.route("/api/user/profile-stats", methods=["GET"])
def user_profile_stats():
    """راند ۵۳ — آمار کامل پروفایل (منطق در backend/profile_stats.py)."""
    user_id = current_user_id() or request.args.get("user_id", type=int)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400

    from backend.profile_stats import build_profile_stats

    try:
        stats = build_profile_stats(int(user_id))
    except Exception:
        app.logger.exception("profile-stats failed for user %s", user_id)
        return jsonify({"success": False, "error": "آمار پروفایل در دسترس نیست"}), 500
    if stats is None:
        return jsonify({"success": False, "error": "کاربر یافت نشد"}), 404
    return jsonify({"success": True, "stats": stats})


def _is_pg(conn) -> bool:
    """راند ۲۳: تشخیص PostgreSQL در پوشهٔ DatabaseConnection (واقعی: `_is_sqlite`)."""
    return not bool(getattr(conn, "_is_sqlite", True))


@app.route("/api/user/profile", methods=["PUT"])
def user_profile_update():
    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400

    if "avatar" in data and data.get("avatar") is not None:
        clean_av, av_err = _validate_avatar_value(data.get("avatar"))
        if av_err:
            return jsonify({"success": False, "error": av_err}), 400
        data["avatar"] = clean_av
    if "fullname" in data and data.get("fullname") is not None:
        fn, fn_err = validate_fullname(data.get("fullname"))
        if fn_err:
            return jsonify({"success": False, "error": fn_err}), 400
        data["fullname"] = fn

    user, err = update_user_profile(user_id, data)
    if err:
        return jsonify({"success": False, "error": err}), 400

    if get_api_server_url() and app_runtime_mode != "server":
        enqueue('user_profile', data, user_id)

    return jsonify({"success": True, "user": user})


@app.route("/api/user/change-password", methods=["POST"])
def user_change_password():
    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    # Brute-forcing the current password through a hijacked session must
    # not be unlimited.
    if _rate_limited(f"chpw:u{user_id}", 5, 900):
        return jsonify({"success": False, "error": "تلاش‌های زیاد؛ ۱۵ دقیقه دیگر امتحان کنید"}), 429
    err = change_user_password(
        user_id,
        data.get("current_password") if isinstance(data.get("current_password"), str) else "",
        data.get("new_password") if isinstance(data.get("new_password"), str) else "",
    )
    if err:
        return jsonify({"success": False, "error": err}), 400
    # A password change must kick out every other session (stolen-cookie
    # containment); the current session stays alive.
    try:
        auth_session.destroy_user_sessions(int(user_id), keep_current=True)
    except Exception:
        logging.exception("could not invalidate other sessions after password change")
    try:
        from backend.admin_security import log_activity, store_password_enc

        store_password_enc(user_id, data.get("new_password") or "")
        log_activity(user_id, "password_change", ip=request.remote_addr or "")
    except Exception:
        pass
    return jsonify({"success": True})


@app.route("/api/user/state", methods=["GET"])
def user_state_get():
    # 1.3: session identity wins
    user_id = current_user_id() or request.args.get("user_id", type=int)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400

    conn = get_db()
    try:
        row = conn.execute(
            "SELECT updated_at, version FROM user_app_state WHERE user_id = %s",
            (user_id,),
        ).fetchone()
        # راند ۷: از get_user_state استفاده می‌کنیم تا learning.grade از
        # users.grade پُر شود — پایه روی همهٔ پنل‌ها/دستگاه‌ها یکسان بماند.
        state = get_user_state(user_id)
        return jsonify({
            "success": True,
            "state": state,
            "updated_at": row["updated_at"] if row else None,
            "version": int(row["version"] or 0) if row else 0,
        })
    finally:
        conn.close()


@app.route("/api/user/state", methods=["PUT"])
def user_state_put():
    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    state = data.get("state")
    if not isinstance(state, dict):
        return jsonify({"success": False, "error": "فرمت وضعیت نامعتبر است"}), 400
    # راند ۴۰: PUT کاملِ کلاینت دیگر پیشرفتِ نوشته‌شدهٔ سرور (تکمیل درس/آزمون/تطبیقی)
    # را پاک نمی‌کند — ریشهٔ باگ «مرحلهٔ بعدی Unlock نمی‌شود» همین clobber بود.
    from backend.user_state import save_full_state_protected
    state = save_full_state_protected(user_id, state)

    conn = get_db()
    try:
        row = conn.execute(
            "SELECT updated_at, version FROM user_app_state WHERE user_id = %s",
            (user_id,),
        ).fetchone()
        return jsonify({
            "success": True,
            "state": state,
            "updated_at": row["updated_at"] if row else None,
            "version": int(row["version"] or 0) if row else 0,
        })
    finally:
        conn.close()


@app.route("/api/user/state", methods=["PATCH"])
def user_state_patch():
    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    patch = data.get("patch")
    if not isinstance(patch, dict):
        return jsonify({"success": False, "error": "فرمت patch نامعتبر است"}), 400
    merged = merge_user_state(user_id, patch)
    return jsonify({"success": True, "state": merged})


@app.route("/api/offline/flush", methods=["POST"])
def offline_flush_route():
    from backend.offline_sync import enqueue, flush_pending_sync

    data = _json_body()
    # راند ۴۳ — ضد IDOR: user_id هر آیتم به نشست اجباری می‌چسبد؛ قبلاً هر کاربر
    # واردشده می‌توانست state هر کاربر دیگر را با kind=user_state بازنویسی کند
    uid_session = current_user_id()
    for item in data.get("items") or []:
        if not isinstance(item, dict):
            continue
        kind = str(item.get("kind") or "")
        payload = item.get("payload") if isinstance(item.get("payload"), dict) else {}
        if kind and payload:
            enqueue(kind, payload, uid_session)
    stats = flush_pending_sync()
    return jsonify({"success": True, **stats})


@app.route("/api/sync/flush", methods=["POST"])
def sync_flush_route():
    from backend.offline_sync import flush_pending_sync

    stats = flush_pending_sync()
    return jsonify({"success": True, **stats})


@app.route("/api/sync/tick", methods=["POST"])
def sync_tick_route():
    from backend.offline_sync import flush_pending_sync

    stats = flush_pending_sync(pull_remote_states=False)
    user_id = current_user_id()
    payload = {"success": True, "remote_changes": 0, **stats}
    if user_id:
        payload["access"] = _build_access_status_payload(user_id)
    try:
        from backend.challenges import get_active_challenges

        payload["challenges"] = get_active_challenges()
    except Exception:
        payload["challenges"] = {"daily": None, "weekly": None}
    return jsonify(payload)


@app.route("/api/user/award-xp", methods=["POST"])
def user_award_xp():
    data = _json_body()
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    amount = _safe_int(data.get("amount"), 0)
    # سقف هر رویداد: بزرگ‌ترین رویداد واقعی کلاینت (activity.js) ۳۰ XP است
    # و پومودورو ۱۵ — سقف ۶۰ قبلی و نبودِ activity_id یعنی فارم نامحدود
    # (۶۰ XP در هر درخواست، بدون هیچ سقف روزانه‌ای).
    amount = max(0, min(30, amount))
    activity_id = str(data.get("activity_id") or "").strip()[:64]
    if amount <= 0 or not activity_id:
        profile = get_user_profile(user_id) or {}
        return jsonify({"success": True, "xp": int(profile.get("xp") or 0), "awarded": 0})
    from backend.user_state import state_lock
    with state_lock(user_id):
        state = get_user_state(user_id)
        learning = state.setdefault("learning", {})
        ledger = learning.get("xpEventIds")
        if not isinstance(ledger, list):
            ledger = []
        # دفتر رویدادها: ورودی قدیمی رشتهٔ شناسه بود؛ ورودی جدید
        # {id, amt, day} است تا سقف روزانه قابل اعمال باشد.
        today = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
        seen_ids = set()
        today_total = 0
        for entry in ledger:
            if isinstance(entry, dict):
                seen_ids.add(str(entry.get("id") or ""))
                if entry.get("day") == today:
                    today_total += _safe_int(entry.get("amt"), 0)
            elif isinstance(entry, str):
                seen_ids.add(entry)
        profile = get_user_profile(user_id) or {}
        current_xp = int(profile.get("xp") or 0)
        if activity_id in seen_ids:
            return jsonify({"success": True, "xp": current_xp, "awarded": 0, "duplicate": True})
        # سقف روزانهٔ این مسیر: فعالیت واقعی یک روز به‌ندرت از ۱۵۰ می‌گذرد؛
        # XP درس/آزمون از مسیرهای سروری خودش پرداخت می‌شود و اینجا نیست.
        _DAILY_CAP = 150
        if today_total >= _DAILY_CAP:
            return jsonify({"success": True, "xp": current_xp, "awarded": 0, "daily_cap": True})
        amount = min(amount, _DAILY_CAP - today_total)
        ledger.append({"id": activity_id, "amt": amount, "day": today})
        learning["xpEventIds"] = ledger[-300:]
        save_user_state(user_id, state, sync_remote=False)
    new_xp = award_xp(user_id, amount)
    return jsonify({"success": True, "xp": new_xp, "awarded": amount})


# ─── راند ۲۰: تکمیل اثبات‌ها — پیگیری + پاداش XP ─────────

PROOF_COMPLETE_XP = 8


@app.route("/api/proofs/done", methods=["GET"])
def proofs_done_list():
    """فهرست اثبات‌های تکمیل‌شدهٔ کاربر — برای نشانِ ✓ و نوار پیشرفت داشبورد اثبات‌ها."""
    user_id = current_user_id() or request.args.get("user_id", type=int)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    state = get_user_state(user_id)
    learning = state.get("learning") if isinstance(state.get("learning"), dict) else {}
    done = learning.get("proofsDone") if isinstance(learning.get("proofsDone"), dict) else {}
    return jsonify({"success": True, "done": sorted(done.keys()), "doneCount": len(done)})


@app.route("/api/proofs/complete", methods=["POST"])
def proofs_complete():
    """ثبت تکمیل یک اثبات تعاملی — اولین بار: ذخیرهٔ دائمی + پاداش XP؛ دفعات بعد: فقط تأیید."""
    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    proof_id = str(data.get("proof_id") or "").strip()[:64]
    if not proof_id:
        return jsonify({"success": False, "error": "proof_id الزامی است"}), 400
    # شناسهٔ جعلی نباید XP بدهد (قبلاً هر رشته‌ای ۸ XP می‌گرفت).
    try:
        from backend.proof_engine import find_proof_any_grade
        _grade_found, _proof = find_proof_any_grade(proof_id)
    except Exception:
        _proof = None
    if not _proof:
        return jsonify({"success": False, "error": "اثبات یافت نشد"}), 404
    if _proof.get("sampad"):
        from backend.user_state import user_is_sampad
        if not user_is_sampad(int(user_id)):
            return jsonify({"success": False, "error": "این اثبات ویژهٔ دانش‌آموزان سمپاد است 🏅"}), 403

    from backend.user_state import state_lock
    awarded = 0
    with state_lock(user_id):
        state = get_user_state(user_id)
        learning = state.get("learning") if isinstance(state.get("learning"), dict) else {}
        done = learning.get("proofsDone") if isinstance(learning.get("proofsDone"), dict) else {}
        first = proof_id not in done
        if first:
            from datetime import datetime, timezone
            done[proof_id] = datetime.now(timezone.utc).isoformat()
            learning["proofsDone"] = done
            state["learning"] = learning
            save_user_state(user_id, state)
            awarded = PROOF_COMPLETE_XP
        done_count = len(done)
    new_xp = award_xp(user_id, awarded, update_streak=False)
    return jsonify({
        "success": True,
        "first": first,
        "awarded": awarded,
        "xp": new_xp,
        "doneCount": done_count,
    })


# ─── گزارش صادقانه‌ی تسلط (جایگزین پیش‌بینی نمره) ────────

@app.route("/api/prediction/features", methods=["GET"])
def prediction_features():
    from backend.score_predictor import extract_performance_evidence, get_model_accuracy_info

    user_id = current_user_id() or request.args.get("user_id", type=int)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    state = get_user_state(user_id)
    profile = get_user_profile(user_id) or {}
    evidence = extract_performance_evidence(state, profile)
    accuracy = get_model_accuracy_info()
    return jsonify({
        "success": True,
        "app_features": evidence,
        "accuracy": accuracy,
    })


@app.route("/api/prediction/predict", methods=["POST"])
def prediction_predict():
    from backend.score_predictor import estimate_score

    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    # Lifestyle survey answers are accepted as CONTEXT only; they never feed
    # the estimate itself (per the honest-model design).
    params = data.get("params") if isinstance(data.get("params"), dict) else {}

    state = get_user_state(user_id)
    profile = get_user_profile(user_id) or {}
    result = estimate_score(state, profile)
    return jsonify({"success": True, "report": result, "context": params})


# ─── آزمون ───────────────────────────────────────────────

@app.route("/api/exam/lock", methods=["POST"])
def exam_lock_toggle():
    """راند ۱۱: قفل ضدتقلب — شروع/پایان آزمون؛ حین قفل، چت AI بسته است."""
    from backend.exam_lock import set_exam_active
    try:
        user_id = current_user_id()
        if not user_id:
            user_id = int((request.get_json(silent=True) or {}).get("user_id") or 0)
        if not user_id:
            return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
        payload = request.get_json(silent=True) or {}
        active = bool(payload.get("active"))
        set_exam_active(user_id, active)
        return jsonify({"success": True, "exam_active": active})
    except Exception:
        logging.exception("exam lock toggle failed")
        return jsonify({"success": False, "error": "خطا در قفل آزمون"}), 500


@app.route("/api/quiz/topics", methods=["GET"])
def quiz_topics():
    # هویت فقط از نشست: مهمان با user_id یک دانش‌آموز سمپاد نباید مباحث
    # سمپاد را باز کند.
    user_id = current_user_id()
    # ═══ راند ۱۵ (ایراد داور ۳): فیلتر پایهٔ سمت سرور — پایهٔ واقعی کاربر از state ═══
    grade = request.args.get("grade")
    if user_id:
        try:
            st = get_user_state(user_id)
            grade = ((st.get("learning") or {}).get("grade")) or grade
        except Exception:
            pass
    # ═══ راند ۲۴: مباحث سمپاد (۹۰۱+) فقط برای دانش‌آموز سمپاد ═══
    from backend.user_state import user_is_sampad
    resp = jsonify(get_topics_with_counts(user_id, grade=grade, is_sampad=user_is_sampad(user_id)))
    if not user_id:
        resp.headers["Cache-Control"] = "public, max-age=300"
    return resp


@app.route("/api/quiz/my-questions", methods=["GET"])
def quiz_my_questions_list():
    user_id = current_user_id() or request.args.get("user_id", type=int)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    topic_id = request.args.get("topic_id", type=int)
    return jsonify({"success": True, "questions": list_user_questions(user_id, topic_id)})


@app.route("/api/quiz/my-questions", methods=["POST"])
def quiz_my_questions_create():
    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    question, err = create_user_question(user_id, data)
    if err:
        return jsonify({"success": False, "error": err}), 400
    return jsonify({"success": True, "question": question})


@app.route("/api/quiz/my-questions/<int:question_id>", methods=["GET"])
def quiz_my_questions_get(question_id):
    user_id = current_user_id() or request.args.get("user_id", type=int)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    question = get_user_question(user_id, question_id)
    if not question:
        return jsonify({"success": False, "error": "سوال یافت نشد"}), 404
    return jsonify({"success": True, "question": question})


@app.route("/api/quiz/my-questions/<int:question_id>", methods=["PUT"])
def quiz_my_questions_update(question_id):
    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    question, err = update_user_question(user_id, question_id, data)
    if err:
        return jsonify({"success": False, "error": err}), 400
    return jsonify({"success": True, "question": question})


@app.route("/api/quiz/my-questions/<int:question_id>", methods=["DELETE"])
def quiz_my_questions_delete(question_id):
    user_id = current_user_id() or request.args.get("user_id", type=int)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    existing = get_user_question(user_id, question_id)
    if not existing:
        return jsonify({"success": False, "error": "سوال یافت نشد"}), 404
    if not delete_user_question(user_id, question_id):
        return jsonify({"success": False, "error": "سوال یافت نشد"}), 404
    return jsonify({"success": True})


_QUIZ_EXAM_TOKENS: dict[str, dict] = {}


def _prune_quiz_tokens() -> None:
    now = time.time()
    stale = [k for k, v in _QUIZ_EXAM_TOKENS.items() if (now - v.get("ts", 0)) > 14400]
    for k in stale:
        _QUIZ_EXAM_TOKENS.pop(k, None)
    if len(_QUIZ_EXAM_TOKENS) > 2000:
        for k in list(_QUIZ_EXAM_TOKENS.keys())[: len(_QUIZ_EXAM_TOKENS) - 1000]:
            _QUIZ_EXAM_TOKENS.pop(k, None)


@app.route("/api/quiz/generate", methods=["POST"])
def quiz_generate():
    data = request.json or {}
    selections = data.get("selections", [])
    if not isinstance(selections, list) or any(not isinstance(x, dict) for x in selections):
        return jsonify({"success": False, "error": "انتخاب مباحث نامعتبر است"}), 400
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0) or None
    source = data.get("source", "default")
    # راند ۲۴: گیت سمپاد سمت سرور
    from backend.user_state import user_is_sampad
    user_is_sampad_local = user_is_sampad(user_id)

    if not selections:
        return jsonify({"success": False, "error": "حداقل یک مبحث انتخاب کنید"}), 400

    total_requested = 0
    source_key = str(source or "default").lower()
    for sel in selections:
        if source_key == "mixed" and (
            _safe_int(sel.get("custom_count"), 0) or _safe_int(sel.get("default_count"), 0)
        ):
            total_requested += _safe_int(sel.get("custom_count"), 0) + _safe_int(sel.get("default_count"), 0)
        else:
            total_requested += _safe_int(sel.get("count"), 0)
    if total_requested <= 0:
        return jsonify({"success": False, "error": "تعداد سوالات باید بیشتر از صفر باشد"}), 400
    if total_requested > 50:
        return jsonify({"success": False, "error": "حداکثر ۵۰ سوال در هر آزمون قابل انتخاب است"}), 400

    questions, err = generate_exam(
        selections, user_id=user_id, source=source,
        grade=data.get("grade"), types=data.get("types"),
        is_sampad=user_is_sampad_local,
    )
    if err:
        return jsonify({"success": False, "error": err}), 400
    if not questions:
        return jsonify({"success": False, "error": "سوالی برای انتخاب‌های شما یافت نشد"}), 400

    _prune_quiz_tokens()
    exam_token = uuid.uuid4().hex
    _QUIZ_EXAM_TOKENS[exam_token] = {
        "user_id": user_id,
        "questions": questions,
        "ts": time.time(),
        "used": False,
    }
    public_questions = []
    for q in questions:
        pq = {k: v for k, v in q.items() if k not in ("correct", "correct_index", "answer", "explanation")}
        public_questions.append(pq)

    return jsonify({"success": True, "questions": public_questions, "exam_token": exam_token, "source": source})


# ─── آزمون هوشمند تطبیقی (تصحیح در سرور) ─────────────────

@app.route("/api/quiz/smart-start", methods=["POST"])
def quiz_smart_start():
    from backend.adaptive_quiz import build_smart_exam, _question_to_payload

    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    topic_ids = data.get("topic_ids") or []
    count = max(0, min(30, _safe_int(data.get("count"), 0)))
    ai_mode = bool(data.get("ai"))  # راند ۲۸: هوشمند تطبیقی با طراحی AI
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    topic_ids = [int(t) for t in topic_ids if str(t).strip().lstrip("-").isdigit()][:40]

    state = get_user_state(user_id)
    learning = state.get("learning") or {}
    # ═══ راند ۱۵: پایه از state خود کاربر (مرجع سرور) + فیلتر نوع سوال ═══
    grade = (learning or {}).get("grade") or data.get("grade")
    # ═══ راند ۲۴: گیت سمپاد ═══
    from backend.user_state import user_is_sampad
    is_sampad = user_is_sampad(user_id)

    plan = None
    if ai_mode:
        # ═══ راند ۲۸: AI تعداد (≤۲۰) و سهمیهٔ هر مبحث را از روی عملکرد کاربر تصمیم می‌گیرد ═══
        from backend.adaptive_planner import plan_smart_session
        if not topic_ids:
            # AI خودش مباحث را برمی‌گزیند: همهٔ مباحث مجازِ پایهٔ کاربر
            from backend.user_questions import TOPIC_GRADES
            topic_ids = [tid for tid, gs in TOPIC_GRADES.items()
                         if str(grade or "") in gs and (not tid >= 900 or is_sampad)]
        plan = plan_smart_session(user_id, topic_ids, grade=grade, use_ai=True)
        req_count = _safe_int(data.get("count"), 0)
        count = max(1, min(30, req_count)) if req_count > 0 else int(plan.get("count") or 10)
        questions = build_smart_exam(
            learning, topic_ids, count, grade=grade, types=data.get("types"),
            is_sampad=is_sampad, allocation=plan.get("allocation"),
        )
    else:
        if not topic_ids:
            return jsonify({"success": False, "error": "حداقل یک مبحث انتخاب کنید"}), 400
        questions = build_smart_exam(
            learning, topic_ids, count or 10, grade=grade, types=data.get("types"),
            is_sampad=is_sampad,
        )

    if not questions:
        return jsonify({"success": False, "error": "سوالی برای این مباحث یافت نشد"}), 400

    payload = [_question_to_payload(q, reveal_answer=False) for q in questions]
    resp = {"success": True, "questions": payload, "adaptive": True}
    if plan:
        titles = {}
        if plan.get("allocation"):
            conn = get_db()
            try:
                titles = {int(dict(r)["id"]): (dict(r).get("title") or "")
                          for r in conn.execute("SELECT id, title FROM topics").fetchall()}
            finally:
                conn.close()
        focus = []
        for tid, c in sorted((plan.get("allocation") or {}).items(), key=lambda kv: -kv[1])[:3]:
            if c > 0:
                focus.append(titles.get(int(tid)) or f"مبحث {tid}")
        resp["plan"] = {
            "source": plan.get("source"),
            "count": len(payload),
            "note": plan.get("note") or "",
            "focus": focus,
        }
    return jsonify(resp)



def _smart_answer_xp_once(user_id: int, question_key: str, xp_gain: int) -> int:
    """XP پاسخ هوشمند فقط بار اولِ هر سوال در روز پرداخت می‌شود.

    قبلاً تکرار یک سوالِ تستیِ معلوم، هر بار ۲ XP می‌داد (فارم نامحدود).
    دفتر در state کاربر نگه داشته می‌شود: {روز: [شناسه سؤال‌ها]}.
    """
    from backend.gamification import _load_state, _save_state
    from backend.user_state import state_lock

    today = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
    with state_lock(user_id):
        state = _load_state(user_id)
        learning = state.setdefault("learning", {})
        ledger = learning.get("smartAnsweredXp")
        if not isinstance(ledger, dict):
            ledger = {}
        # فقط امروز نگه داشته می‌شود تا state باد نکند
        ledger = {today: ledger.get(today) if isinstance(ledger.get(today), list) else []}
        if question_key in ledger[today]:
            learning["smartAnsweredXp"] = ledger
            _save_state(user_id, state)
            return 0
        ledger[today] = (ledger[today] + [question_key])[-400:]
        learning["smartAnsweredXp"] = ledger
        _save_state(user_id, state)
    return xp_gain


@app.route("/api/quiz/smart-answer", methods=["POST"])
def quiz_smart_answer():
    from backend.adaptive_quiz import grade_adaptive_answer
    from backend.adaptive_quiz import fetch_topic_pool
    from backend.learning_path import _apply_elo_results, register_activity_xp
    from backend.gamification import _load_state, _save_state

    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    question_id = data.get("question_id")
    answer = data.get("answer")
    if not user_id or question_id is None:
        return jsonify({"success": False, "error": "پارامترهای ناقص"}), 400

    # locate the question (DB id or custom u-<n>)
    qrow = None
    if str(question_id).startswith("u-"):
        try:
            from backend.user_questions import get_user_question
            uid = int(user_id)
            qrow = get_user_question(uid, int(str(question_id)[2:])) or None
            if qrow:
                qrow = {
                    "id": qrow.get("id"),
                    "topic_id": qrow.get("topic_id"),
                    "topic_title": qrow.get("topic_title"),
                    "difficulty": qrow.get("difficulty") or "ساده",
                    "correct": qrow.get("correct"),
                    "options": qrow.get("options") or [],
                    "explanation": qrow.get("explanation") or "",
                }
        except Exception:
            qrow = None
    else:
        conn = get_db()
        try:
            row = conn.execute(
                "SELECT q.*, t.title AS topic_title FROM questions q "
                "JOIN topics t ON t.id = q.topic_id WHERE q.id = %s",
                (question_id,),
            ).fetchone()
        finally:
            conn.close()
        if row:
            item = dict(row)
            item["options"] = json.loads(item["options"] or "[]")
            qrow = item

    if not qrow:
        return jsonify({"success": False, "error": "سوال یافت نشد"}), 404

    # گزینه‌ها سمت سرور جابه‌جا شده‌اند؛ تصحیح با متن گزینه است، نه حرف نمایشی
    from backend.adaptive_quiz import letter_for_answer_text
    mapped = letter_for_answer_text(qrow, data.get("answer_text"))
    if mapped:
        answer = mapped
    from backend.user_state import state_lock
    with state_lock(user_id):
        state = _load_state(user_id)
        learning = state.get("learning") or {}
        result = grade_adaptive_answer(learning, qrow, answer)

        # XP: small server-computed reward, once per question per day
        # (ledger checked inside the same lock/state so dailyXp and the
        # paid XP can never disagree, and repeats farm neither).
        xp_gain = 2 if result["correct"] else 1
        learning = (state.get("learning") or {})
        today = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
        ledger = learning.get("smartAnsweredXp")
        if not isinstance(ledger, dict):
            ledger = {}
        seen_today = ledger.get(today) if isinstance(ledger.get(today), list) else []
        qkey = f"smart:{question_id}"
        if qkey in seen_today:
            xp_gain = 0
        else:
            seen_today = (seen_today + [qkey])[-400:]
        learning["smartAnsweredXp"] = {today: seen_today}
        gam = register_activity_xp(learning, xp_gain)
        _save_state(user_id, state)
    from backend.gamification import award_xp
    new_xp = award_xp(user_id, xp_gain, update_streak=False)

    result.update({
        "success": True,
        "xpAward": xp_gain,
        "xp": new_xp,
        "streak": gam.get("streak"),
        "dailyXp": gam.get("dailyXp"),
        "dailyGoal": gam.get("dailyGoal"),
        "goalMet": gam.get("goalMet"),
    })
    return jsonify(result)


@app.route("/api/quiz/kind-answer", methods=["POST"])
def quiz_kind_answer():
    """راند ۳۸ — تصحیح سمت سرور سؤال‌های چندنوعی (tf/numeric/fillblank/ordering/matching)
    در آزمون هوشمند. جواب درست هرگز به کلاینت لو نمی‌رود — فقط درستیِ پاسخ.
    قانون بی‌فاش: خروجی فقط {correct} بدون توضیح و بدون گزینهٔ درست."""
    import json as _json

    from backend.gamification import _load_state, _save_state, award_xp

    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    question_id = data.get("question_id")
    kind = str(data.get("kind") or "").strip().lower()
    value = data.get("value")
    if not user_id or question_id is None or not kind:
        return jsonify({"success": False, "error": "پارامترهای ناقص"}), 400

    conn = get_db()
    try:
        row = conn.execute(
            "SELECT q.*, t.title AS topic_title FROM questions q "
            "JOIN topics t ON t.id = q.topic_id WHERE q.id = %s",
            (question_id,),
        ).fetchone()
    finally:
        conn.close()
    if not row:
        return jsonify({"success": False, "error": "سوال یافت نشد"}), 404
    item = dict(row)
    q_kind = (item.get("kind") or "").strip().lower() or kind
    correct_raw = item.get("correct") or ""

    def _norm(v):
        s = str(v if v is not None else "")
        s = s.translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "0123456789" * 2))
        s = re.sub(r"[\u200c\s]+", " ", s).strip().lower()
        return s

    def _num(v):
        """عدد را از هر قالبی بخوان: 3/4، 0.75، ۷۵٪، ۱٫۵، -2 …"""
        from fractions import Fraction

        t = _norm(v).replace("٫", ".").replace(",", ".").replace("٪", "%")
        t = t.replace(" ", "")
        try:
            if t.endswith("%"):
                return float(Fraction(t[:-1])) / 100.0
            return float(Fraction(t))
        except (ValueError, ZeroDivisionError):
            return None

    is_correct = False
    try:
        if q_kind == "tf":
            is_correct = _norm(value) == _norm(correct_raw)
        elif q_kind in ("numeric", "fillblank"):
            nv, nc = _num(value), _num(correct_raw)
            if nv is not None and nc is not None:
                is_correct = abs(nv - nc) <= 1e-9 * max(1.0, abs(nc))
            else:
                is_correct = _norm(value) == _norm(correct_raw)
        elif q_kind == "ordering":
            c_arr = _json.loads(correct_raw) if str(correct_raw).strip().startswith("[") else []
            is_correct = isinstance(c_arr, list) and _json.dumps(
                [str(x) for x in (value or [])]) == _json.dumps([str(x) for x in c_arr])
        elif q_kind == "matching":
            c_arr = _json.loads(correct_raw) if str(correct_raw).strip().startswith("[") else []
            # picked: {leftId: rightId} — جفت درست یعنی متناظر اصلی (id برابر)
            picked = value if isinstance(value, dict) else {}
            is_correct = bool(c_arr) and all(
                int(picked.get(str(i), -1)) == i for i in range(len(c_arr)))
        elif q_kind == "geo_interactive":
            # راند ۴۰ — پاسخ عددی با تلورانس (کش هندسه تعاملی)
            # تلورانس داخل JSON ستون figure ذخیره می‌شود؛ جواب هرگز لو نمی‌رود.
            tol = 1.5
            try:
                fig = _json.loads(item.get("figure") or "{}")
                tol = float(fig.get("tolerance", 1.5))
            except Exception:
                tol = 1.5
            try:
                vv = float(str(value).strip().translate(
                    str.maketrans("۰۱۲۳۴۵۶۷۸۹٫", "0123456789.")).replace("٫", "."))
                cc = float(str(correct_raw).strip())
                is_correct = abs(vv - cc) <= tol
            except (TypeError, ValueError):
                is_correct = _norm(value) == _norm(correct_raw)
    except Exception:
        is_correct = False

    # XP بی‌صدا مثل مسیر هوشمند (۲ درست / ۱ تلاش) — فقط بار اول هر سوال در روز
    xp_gain = _smart_answer_xp_once(user_id, f"kind:{question_id}", 2 if is_correct else 1)
    try:
        award_xp(user_id, xp_gain, update_streak=False)
    except Exception:
        pass

    return jsonify({"success": True, "correct": bool(is_correct), "xpAward": xp_gain})


# ═══════════════ راند ۴۴ — تاریخچهٔ آزمون‌های کاربر ═══════════════
@app.route("/api/quiz/history", methods=["GET"])
def quiz_history_route():
    """آزمون‌های من — لیست آزمون‌های ثبت‌شدهٔ کاربر جاری (جدیدترین اول)."""
    from backend.gamification import _load_state
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "ابتدا وارد حساب شوید."}), 401
    state = _load_state(uid)
    qh = state.get("quizHistory") if isinstance(state.get("quizHistory"), list) else []
    out = []
    for i, e in enumerate(qh):
        if not isinstance(e, dict):
            continue
        out.append({
            "idx": i,
            "at": e.get("at"),
            "total": e.get("total") or 0,
            "correct": e.get("correct") or 0,
            "score20": e.get("score20") or 0,
            "smart": bool(e.get("smart")),
            "has_details": bool(e.get("details")),
        })
    out.reverse()  # جدیدترین اول
    return jsonify({"success": True, "exams": out})


@app.route("/api/quiz/history/<int:idx>", methods=["GET"])
def quiz_history_detail_route(idx: int):
    """جزئیات یک آزمون از تاریخچهٔ کاربر جاری."""
    from backend.gamification import _load_state
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "ابتدا وارد حساب شوید."}), 401
    state = _load_state(uid)
    qh = state.get("quizHistory") if isinstance(state.get("quizHistory"), list) else []
    if idx < 0 or idx >= len(qh) or not isinstance(qh[idx], dict):
        return jsonify({"success": False, "error": "آزمونی با این شناسه یافت نشد."}), 404
    e = dict(qh[idx])
    e["idx"] = idx
    return jsonify({"success": True, "exam": e})


# ═══════════════ راند ۴۴ — بانک سوالات ادمین ═══════════════
@app.route("/api/admin/questions", methods=["GET"])
def admin_questions_list_route():
    guard = _admin_panel_guard()
    if guard:
        return guard
    from urllib.parse import unquote
    q = (request.args.get("q") or "").strip()
    topic_id = request.args.get("topic_id") or ""
    qtype = (request.args.get("qtype") or "").strip()
    kind = (request.args.get("kind") or "").strip()      # choice | numeric
    has_fig = (request.args.get("has_figure") or "").strip()  # 1 | 0
    page = max(1, _safe_int(request.args.get("page"), 1))
    per_page = min(100, max(10, _safe_int(request.args.get("per_page"), 30)))
    conn = get_db()
    try:
        where, params = [], []
        if q:
            where.append("text LIKE %s")
            params.append(f"%{q}%")
        if topic_id.isdigit():
            where.append("topic_id = %s")
            params.append(int(topic_id))
        if qtype:
            where.append("qtype = %s")
            params.append(qtype)
        if kind == "numeric":
            where.append("kind = 'numeric'")
        elif kind == "choice":
            where.append("(kind IS NULL OR kind != 'numeric')")
        # CAST AS TEXT works on both PostgreSQL and SQLite (figure::text
        # was PostgreSQL-only and 500'd the whole list on SQLite).
        # psycopg2 needs %% for a literal %; sqlite3 wants a single %.
        _fig_pat = "'{%'" if getattr(conn, "_is_sqlite", False) else "'{%%'"
        if has_fig == "1":
            where.append(f"figure IS NOT NULL AND CAST(figure AS TEXT) LIKE {_fig_pat}")
        elif has_fig == "0":
            where.append(f"(figure IS NULL OR CAST(figure AS TEXT) NOT LIKE {_fig_pat})")
        wsql = (" WHERE " + " AND ".join(where)) if where else ""
        cur = conn.execute("SELECT count(*) AS cnt FROM questions" + wsql, tuple(params))
        total = int((cur.fetchone() or {}).get("cnt") or 0)
        cur = conn.execute(
            "SELECT id, topic_id, difficulty, text, options, correct, qtype, kind, hint,"
            f" (figure IS NOT NULL AND CAST(figure AS TEXT) LIKE {_fig_pat}) AS has_figure, learning_objective"
            " FROM questions" + wsql + " ORDER BY id DESC LIMIT %s OFFSET %s",
            tuple(params) + (per_page, (page - 1) * per_page),
        )
        rows = cur.fetchall()
        items = [dict(r) for r in rows]   # RealDictCursor → dict
        for it in items:
            # گزینه‌ها به آرایهٔ JSON تبدیل شود
            if isinstance(it.get("options"), str):
                try:
                    import json as _json
                    it["options"] = _json.loads(it["options"] or "[]")
                except Exception:
                    it["options"] = []
        # مباحث برای فیلتر:
        tcur = conn.execute("SELECT id, title FROM topics ORDER BY id")
        topics = [{"id": t["id"], "title": t["title"]} for t in tcur.fetchall()]
        return jsonify({"success": True, "items": items, "total": total,
                        "page": page, "per_page": per_page, "topics": topics})
    except Exception:
        app.logger.exception("admin/questions list failed")
        return jsonify({"success": False, "error": "خطا در خواندن بانک سوالات"}), 500
    finally:
        conn.close()


@app.route("/api/admin/questions/<int:qid>", methods=["GET"])
def admin_questions_get_route(qid: int):
    guard = _admin_panel_guard()
    if guard:
        return guard
    conn = get_db()
    try:
        cur = conn.execute(
            "SELECT id, topic_id, number_in_topic, difficulty, text, options, correct,"
            " explanation, qtype, kind, hint, figure, learning_objective FROM questions WHERE id = %s",
            (qid,),
        )
        r = cur.fetchone()
        if not r:
            return jsonify({"success": False, "error": "سوال یافت نشد"}), 404
        it = dict(r)   # RealDictCursor → dict
        if isinstance(it.get("options"), str):
            try:
                import json as _json
                it["options"] = _json.loads(it["options"] or "[]")
            except Exception:
                it["options"] = []
        if isinstance(it.get("figure"), str):
            try:
                import json as _json
                it["figure"] = _json.loads(it["figure"] or "null")
            except Exception:
                it["figure"] = None
        return jsonify({"success": True, "question": it})
    finally:
        conn.close()


def _admin_question_payload_valid(data):
    """اعتبارسنجی مشترک افزودن/ویرایش سوال."""
    text = (data.get("text") or "").strip()
    if len(text) < 5:
        return "متن سوال حداقل ۵ نویسه باشد"
    qtype = (data.get("qtype") or "choice").strip()
    kind = (data.get("kind") or ("numeric" if qtype == "numeric" else "")).strip()
    if kind == "numeric":
        correct = str(data.get("correct") or "").strip()
        if not correct:
            return "پاسخ عددی سوال الزامی است"
        options = []
    else:
        options = data.get("options")
        if not isinstance(options, list) or len(options) < 2:
            return "حداقل ۲ گزینه لازم است"
        options = [str(o).strip() for o in options if str(o).strip()]
        if len(options) < 2:
            return "حداقل ۲ گزینهٔ پر لازم است"
        try:
            ci = int(data.get("correct"))
            if ci < 0 or ci >= len(options):
                return "شمارهٔ گزینهٔ درست معتبر نیست"
        except (TypeError, ValueError):
            return "شمارهٔ گزینهٔ درست باید عدد باشد"
        correct = ci
    return None


@app.route("/api/admin/questions", methods=["POST"])
def admin_questions_create_route():
    guard = _admin_panel_guard()
    if guard:
        return guard
    data = request.json or {}
    err = _admin_question_payload_valid(data)
    if err:
        return jsonify({"success": False, "error": err}), 400
    import json as _json
    topic_id = _safe_int(data.get("topic_id"), 0)
    if not topic_id:
        return jsonify({"success": False, "error": "مبحث الزامی است"}), 400
    qtype = (data.get("qtype") or "choice").strip()
    kind = (data.get("kind") or ("numeric" if qtype == "numeric" else "")).strip()
    options = data.get("options") or []
    correct = data.get("correct")
    figure = data.get("figure")
    conn = get_db()
    try:
        cur = conn.execute(
            """INSERT INTO questions (topic_id, number_in_topic, difficulty, text, options, correct,
               explanation, qtype, hint, figure, kind, learning_objective)
               VALUES (%s, -1, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) RETURNING id""",
            (topic_id, (data.get("difficulty") or "متوسط").strip(), (data.get("text") or "").strip(),
             _json.dumps(options, ensure_ascii=False), correct,
             (data.get("explanation") or "").strip(), qtype,
             (data.get("hint") or "").strip() or None,
             _json.dumps(figure, ensure_ascii=False) if figure else None,
             kind, (data.get("learning_objective") or "افزوده‌شده توسط مدیر — راند ۴۴").strip()),
        )
        qid = (cur.fetchone() or {}).get("id")
        conn.commit()   # راند ۴۴: بدون commit، close → rollback و سوال ذخیره نمی‌شد!
        return jsonify({"success": True, "id": qid})
    except Exception:
        app.logger.exception("admin/questions create failed")
        return jsonify({"success": False, "error": "خطا در افزودن سوال"}), 500
    finally:
        conn.close()


@app.route("/api/admin/questions/<int:qid>", methods=["PUT"])
def admin_questions_update_route(qid: int):
    guard = _admin_panel_guard()
    if guard:
        return guard
    data = request.json or {}
    err = _admin_question_payload_valid(data)
    if err:
        return jsonify({"success": False, "error": err}), 400
    import json as _json
    qtype = (data.get("qtype") or "choice").strip()
    kind = (data.get("kind") or ("numeric" if qtype == "numeric" else "")).strip()
    options = data.get("options") or []
    figure = data.get("figure")
    conn = get_db()
    try:
        cur = conn.execute("SELECT id FROM questions WHERE id = %s", (qid,))
        if not cur.fetchone():
            return jsonify({"success": False, "error": "سوال یافت نشد"}), 404
        conn.execute(
            """UPDATE questions SET topic_id=%s, difficulty=%s, text=%s, options=%s, correct=%s,
               explanation=%s, qtype=%s, hint=%s, figure=%s, kind=%s, learning_objective=%s WHERE id=%s""",
            (_safe_int(data.get("topic_id"), 0), (data.get("difficulty") or "متوسط").strip(),
             (data.get("text") or "").strip(), _json.dumps(options, ensure_ascii=False),
             data.get("correct"), (data.get("explanation") or "").strip(), qtype,
             (data.get("hint") or "").strip() or None,
             _json.dumps(figure, ensure_ascii=False) if figure else None,
             kind, (data.get("learning_objective") or "").strip(), qid),
        )
        conn.commit()   # راند ۴۴
        return jsonify({"success": True})
    except Exception:
        app.logger.exception("admin/questions update failed")
        return jsonify({"success": False, "error": "خطا در ویرایش سوال"}), 500
    finally:
        conn.close()


@app.route("/api/admin/questions/<int:qid>", methods=["DELETE"])
def admin_questions_delete_route(qid: int):
    guard = _admin_panel_guard()
    if guard:
        return guard
    conn = get_db()
    try:
        cur = conn.execute("SELECT id FROM questions WHERE id = %s", (qid,))
        if not cur.fetchone():
            return jsonify({"success": False, "error": "سوال یافت نشد"}), 404
        conn.execute("DELETE FROM questions WHERE id = %s", (qid,))
        conn.commit()   # راند ۴۴
        return jsonify({"success": True})
    except Exception:
        app.logger.exception("admin/questions delete failed")
        return jsonify({"success": False, "error": "خطا در حذف سوال"}), 500
    finally:
        conn.close()


@app.route("/api/quiz/submit-results", methods=["POST"])
def quiz_submit_results():
    """Quiz finished → root-cause error diagnosis + Elo update (real records only)."""
    from backend.error_diagnosis import diagnose_wrong_answers
    from backend.learning_path import _apply_elo_results
    from backend.gamification import _load_state, _save_state

    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    results = data.get("results") or []
    if not isinstance(results, list):
        return jsonify({"success": False, "error": "نتایج نامعتبر است"}), 400

    exam_token = str(data.get("exam_token") or "").strip()
    smart_mode = bool(data.get("smart_mode"))
    graded_out = []

    if exam_token:
        rec = _QUIZ_EXAM_TOKENS.get(exam_token)
        if not rec or rec.get("used"):
            return jsonify({"success": False, "error": "نشست آزمون نامعتبر یا قبلاً ثبت شده است"}), 400
        if rec.get("user_id") and int(rec["user_id"]) != user_id:
            return jsonify({"success": False, "error": "عدم تطابق کاربر با نشست آزمون"}), 403
        rec["used"] = True
        srv_questions = rec.get("questions") or []
        results = [r if isinstance(r, dict) else {} for r in results]
        for idx, r in enumerate(results):
            sq = srv_questions[idx] if idx < len(srv_questions) else None
            if not sq:
                continue
            srv_corr = sq.get("correct")
            sel = r.get("selected_letter") if r.get("selected_letter") is not None else r.get("selected")
            is_ok = False
            if sel is not None and srv_corr is not None:
                is_ok = str(sel).strip() == str(srv_corr).strip()
            r["correct"] = bool(is_ok)
            r["correct_letter"] = srv_corr
            r["explanation"] = sq.get("explanation") or ""
            # راند ۵۴: غنی‌سازی دفتر اشتباه‌ها با متن کامل و گزینه‌ها از سرور
            r["question"] = sq.get("text") or r.get("text") or ""
            r["question_text"] = r["question"]
            r["options"] = sq.get("options") or r.get("options") or []
            r["chosen"] = sel
            r["topic_id"] = r.get("topic_id") or sq.get("topic_id")
            r["topic_title"] = r.get("topic_title") or sq.get("topic_title")
            graded_out.append({
                "index": idx,
                "correct": srv_corr,
                "explanation": r["explanation"],
                "isCorrect": bool(is_ok),
            })
    elif smart_mode:
        for idx, r in enumerate(results):
            if not isinstance(r, dict):
                continue
            graded_out.append({
                "index": idx,
                "correct": r.get("correct_letter") if r.get("correct_letter") is not None else r.get("correct"),
                "explanation": r.get("explanation") or "",
                "isCorrect": bool(r.get("correct")),
            })
    else:
        return jsonify({"success": False, "error": "توکن معتبر آزمون الزامی است"}), 400

    from backend.user_state import state_lock
    with state_lock(user_id):
        state = _load_state(user_id)
        learning = state.get("learning") or {}

        # update Elo per topic with every graded answer
        by_topic: dict = {}
        for r in results:
            if not isinstance(r, dict):
                continue
            topic_id = _safe_int(r.get("topic_id"), 0)
            if not topic_id:
                continue
            by_topic.setdefault(topic_id, []).append(
                {"correct": bool(r.get("correct")), "difficulty": r.get("difficulty")}
            )
        for topic_id, items in by_topic.items():
            _apply_elo_results(learning, topic_id, items, k=16)

        wrong_items = [r for r in results if not r.get("correct")]
        report = diagnose_wrong_answers(wrong_items, learning)

        learning["lastErrorReport"] = {
            "at": datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None).isoformat(),
            "report": report,
        }

        # راند ۳۲: ثبت دائمی اشتباهات آزمون در mistakeLog (پایه‌ی مرور هوشمند)
        try:
            from backend.mistake_log import record_mistakes
            record_mistakes(learning, wrong_items, source="quiz")
        except Exception:
            app.logger.debug("mistake_log record (quiz) failed", exc_info=True)

        # daily quests: quiz metric + xp/active registration (server-trusted XP only)
        from backend.learning_path import update_quest_progress, register_activity_xp, level_for_xp
        from backend.gamification import award_xp

        update_quest_progress(learning, "quiz")
        state["learning"] = learning
        gam = register_activity_xp(learning, 0)
        # ثبت سرور-ساید در activityLog و quizHistory برای آمار پروفایل و گزارش تسلط
        try:
            _now_iso = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None).isoformat()
            _alog = state.get("activityLog") if isinstance(state.get("activityLog"), list) else []
            _alog.insert(0, {"type": "quiz", "title": "ثبت آزمون", "at": _now_iso})
            state["activityLog"] = _alog[:500]
            _qh = state.get("quizHistory") if isinstance(state.get("quizHistory"), list) else []
            _ok_cnt = sum(1 for r in results if r.get("correct"))
            # راند ۴۴: جزئیات کامل سوال‌به‌سوال برای «آزمون‌های من»
            _details = []
            for idx, r in enumerate(results):
                if not isinstance(r, dict):
                    continue
                sq = (srv_questions[idx] if (exam_token and idx < len(srv_questions or [])) else None) or {}
                _details.append({
                    "text": r.get("text") or sq.get("text") or "",
                    "options": r.get("options") or sq.get("options") or [],
                    "selected": r.get("selected_letter") if r.get("selected_letter") is not None else r.get("selected"),
                    "correct": r.get("correct_letter") if r.get("correct_letter") is not None else r.get("correct"),
                    "isCorrect": bool(r.get("correct")),
                    "topic_id": r.get("topic_id") or sq.get("topic_id"),
                    "difficulty": r.get("difficulty") or sq.get("difficulty"),
                    "qtype": r.get("qtype") or sq.get("qtype") or "choice",
                    "figure": sq.get("figure") or None,
                    "explanation": sq.get("explanation") or r.get("explanation") or "",
                })
            _qh.append({
                "at": _now_iso,
                "total": len(results),
                "correct": _ok_cnt,
                "score20": round((_ok_cnt / len(results)) * 20, 2) if results else 0,
                "smart": bool(smart_mode),
                "details": _details,          # راند ۴۴
                "exam_token": exam_token or None,
            })
            state["quizHistory"] = _qh[-100:]
        except Exception:
            pass
        _save_state(user_id, state)

        answered_any = any(
            isinstance(r, dict) and (
                (r.get("selected_letter") is not None and str(r.get("selected_letter")).strip() != "")
                or r.get("selected") is not None
            )
            for r in results
        )
        # Smart mode already pays per-answer XP server-side; a client-
        # trusted submit bonus on top was repeatable farm (+3 per call).
        xp_bonus = 3 if (exam_token and results and answered_any) else 0
        if xp_bonus:
            new_xp = award_xp(user_id, xp_bonus, update_streak=False)
        else:
            prof = get_user_profile(user_id) or {}
            new_xp = int(prof.get("xp") or 0)

        level_up = False
        level_info = None
        try:
            before = level_for_xp(max(0, new_xp - xp_bonus))
            after = level_for_xp(new_xp)
            level_up = bool(after["level"] > before["level"])
            level_info = after
        except Exception:
            pass

    return jsonify({
        "success": True,
        "diagnosis": report,
        "graded": graded_out,
        "xpAward": xp_bonus,
        "xp": new_xp,
        "levelUp": level_up,
        "levelInfo": level_info,
        "streak": gam.get("streak"),
        "dailyXp": gam.get("dailyXp"),
        "dailyGoal": gam.get("dailyGoal"),
        "goalMet": gam.get("goalMet"),
    })


# ─── مسیر یادگیری (دوانگو-استایل) ────────────────────────

@app.route("/api/learn/curriculum", methods=["GET"])
def learn_curriculum():
    from backend.learning_path import get_path_with_progress

    # راند ۴۳ — ضد نشت: user_id فقط از نشست؛ قبلاً مرورگر ناشناس با
    # ?user_id=<قربانی> پیشرفت و جواهر هر کاربر را می‌دید (۴۰۱/۴۰۳ نمی‌گرفت)
    user_id = auth_session.resolve_session()
    grade = request.args.get("grade", type=str)
    if not user_id:
        # Guests browse the same slim path shape as logged-in users.
        # (Before: raw curriculum units with full lesson bodies — a 5.3MB
        # first-load payload, 620KB even gzipped.)
        guest_grade = grade if grade in ("7", "8", "9") else "8"
        resp = jsonify({
            "success": True,
            "guest": True,
            **get_path_with_progress({}, guest_grade),
        })
        resp.headers["Cache-Control"] = "public, max-age=600"
        resp.add_etag()
        return resp.make_conditional(request)
    # قانون دسترسی پایه: هر کاربر فقط محتوای پایهٔ خودش را می‌بیند (ادمین آزاد است)
    grade = _resolve_textbook_grade(user_id, grade)
    state = get_user_state(user_id)
    # راند ۲۷: مسیر یادگیری فقط یونیت‌های عادی — یونیت‌های 🏅 سمپاد به تب مستقل «سمپاد» منتقل شدند
    return jsonify({"success": True, **get_path_with_progress(state, grade)})


# ─── راند ۲۷: مسیر مستقل «🏅 سمپاد» — درسنامه‌های فصل‌به‌فصل کتاب ───────────

@app.route("/api/learn/sampad", methods=["GET"])
def learn_sampad_path():
    """مسیر درسنامهٔ سمپاد (فقط یونیت‌های 🏅) — گیت‌شده: فقط دانش‌آموز سمپاد."""
    from backend.learning_path import get_path_with_progress

    # راند ۴۳: user_id فقط از نشست (قبلاً ناشناس با user_id قربانی مسیرش را می‌دید)
    user_id = auth_session.resolve_session()
    if not user_id:
        return jsonify({"success": False, "locked": True, "error": "برای دیدن بخش سمپاد ابتدا وارد حساب شو."}), 401
    from backend.user_state import user_is_sampad
    if not user_is_sampad(user_id):
        return jsonify({"success": False, "locked": True, "error": "🔒 بخش سمپاد ویژهٔ دانش‌آموزان سمپاد (تیزهوشان) است."}), 403
    grade = _resolve_textbook_grade(user_id, request.args.get("grade", type=str))
    state = get_user_state(user_id)
    return jsonify({"success": True, **get_path_with_progress(state, grade, track="sampad")})


# ─── حالت معلم — گام‌به‌گام یاد بگیر (راند ۱۸) ───────────

@app.route("/api/teacher/topics", methods=["GET"])
def teacher_topics():
    """مباحث/زیرمبحث‌های دارای حالت معلم برای یک پایه + نقشهٔ فصل کتاب درسی."""
    try:
        from backend.topic_teacher import teacher_topics_payload
        from backend.user_state import user_is_sampad
        grade = request.args.get("grade", type=str) or "8"
        if not (0 < len(grade) <= 4):
            return jsonify({"success": False, "error": "پایه نامعتبر است"}), 400
        # راند ۲۴: ماژول‌های سمپاد فقط برای دانش‌آموز سمپاد
        uid = auth_session.resolve_session()
        resp = jsonify(teacher_topics_payload(grade, is_sampad=user_is_sampad(uid)))
        resp.headers["Cache-Control"] = (
            "private, max-age=300" if uid else "public, max-age=600"
        )
        resp.add_etag()
        return resp.make_conditional(request)
    except Exception:
        logging.exception("teacher_topics failed")
        return jsonify({"success": False, "error": "خطا در بارگذاری مباحث حالت معلم"}), 500


@app.route("/api/teacher/lesson/<lesson_id>", methods=["GET"])
def teacher_lesson(lesson_id):
    """جلسهٔ سقراطی یک درس (زیرمبحث) — ساخته‌شده از محتوای خود درس."""
    try:
        from backend.topic_teacher import lesson_teacher_payload
        if not (0 < len(lesson_id) <= 64):
            return jsonify({"success": False, "error": "شناسهٔ درس نامعتبر است"}), 400
        # راند ۲۴: گیت سمپاد — درس‌های ویژهٔ سمپاد فقط برای سمپادی‌ها
        if lesson_id.startswith(("s7-", "s8-", "s9-")):
            from backend.learning_content import get_lesson as _gl
            from backend.user_state import user_is_sampad
            _info = _gl(lesson_id)
            if _info and (_info.get("unit") or {}).get("sampad"):
                uid = auth_session.resolve_session()
                if not user_is_sampad(uid):
                    return jsonify({"success": False, "error": "این جلسهٔ معلم ویژهٔ دانش‌آموزان سمپاد است 🏅"}), 403
        payload = lesson_teacher_payload(lesson_id)
        if not payload:
            return jsonify({"success": False, "error": "درس یافت نشد"}), 404
        return jsonify(payload)
    except Exception:
        logging.exception("teacher_lesson failed")
        return jsonify({"success": False, "error": "خطا در ساخت جلسهٔ معلم"}), 500



def _slim_unit(unit: dict | None) -> dict | None:
    """Unit metadata only — the full unit embeds every lesson body
    (~350KB) in a single-lesson response the player never reads."""
    if not isinstance(unit, dict):
        return unit
    keep = ("id", "title", "subtitle", "icon", "color", "sampad",
            "topicIds", "chapter", "extra", "bookRef", "num")
    return {k: unit.get(k) for k in keep if k in unit}


@app.route("/api/learn/lesson/<lesson_id>", methods=["GET"])
def learn_lesson(lesson_id):
    from backend.learning_path import get_lesson

    info = get_lesson(lesson_id)
    if not info:
        return jsonify({"success": False, "error": "درس یافت نشد"}), 404
    # هویت فقط از نشست؛ مهمان هم درس سمپاد نمی‌گیرد.
    user_id = auth_session.resolve_session()
    if (info.get("unit") or {}).get("sampad") and not user_id:
        return jsonify({"success": False, "error": "این درس ویژهٔ دانش‌آموزان سمپاد است 🏅"}), 403
    if user_id:
        allowed = _resolve_textbook_grade(user_id, None)
        try:
            _u = get_user_by_id(int(user_id))
            admin_ok = bool(_u and is_admin_username(_u.get("username") or ""))
        except Exception:
            admin_ok = False
        if info["grade"] != allowed and not admin_ok:
            return jsonify({"success": False, "error": "این درس مال پایهٔ تو نیست"}), 403
        # راند ۲۴: گیت سمپاد — درس‌های یونیت‌های سمپاد فقط برای سمپادی‌ها
        if (info.get("unit") or {}).get("sampad") and not admin_ok:
            from backend.user_state import user_is_sampad
            if not user_is_sampad(int(user_id)):
                return jsonify({"success": False, "error": "این درس ویژهٔ دانش‌آموزان سمپاد است 🏅"}), 403
    resp = jsonify({"success": True, **info, "unit": _slim_unit(info.get("unit"))})
    # راند ۵۴: درس عادی عمومی است تا SW برای آفلاین کش کند؛ سمپاد خصوصی می‌ماند
    resp.headers["Cache-Control"] = (
        "private, max-age=600" if (info.get("unit") or {}).get("sampad")
        else "public, max-age=600"
    )
    resp.add_etag()
    return resp.make_conditional(request)


@app.route("/api/learn/complete", methods=["POST"])
def learn_complete():
    from backend.learning_path import complete_lesson, get_lesson
    from backend.error_diagnosis import diagnose_wrong_answers
    from backend.gamification import award_xp, _load_state, _save_state
    import datetime as _dt

    data = _json_body()
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    lesson_id = str(data.get("lesson_id") or "").strip()
    results = data.get("results") or []
    hearts_left = _safe_int(data.get("hearts_left"), 0)
    if not user_id or not lesson_id:
        return jsonify({"success": False, "error": "پارامترهای ناقص"}), 400
    # راند ۴۳: قرارداد ورودی — results باید فهرستِ دیکشنری باشد (قبلاً "abc"/[…yes] ۵۰۰ می‌داد)
    if not isinstance(results, list) or any(not isinstance(r, dict) for r in results):
        return jsonify({"success": False, "error": "قالب نتایج نامعتبر است"}), 400
    if len(results) > 200:
        return jsonify({"success": False, "error": "تعداد نتایج بیش از حد مجاز است"}), 400

    from backend.user_state import state_lock
    _rmw = state_lock(user_id)
    _rmw.acquire()
    try:
        state = _load_state(user_id)

        # راند ۳۶: اگر این درس نسخهٔ بازنویسی‌شدهٔ تطبیقی است، تمرین‌های همان نسخه مبنا قرار می‌گیرند
        adaptive_variant = None
        try:
            from backend.adaptive_lesson import get_adaptive_variant, clear_adaptive_variant
            adaptive_variant = get_adaptive_variant(state.get("learning") or {}, lesson_id)
        except Exception:
            adaptive_variant = None

        # enrich results with the exercise's misconception tag from the lesson data
        lesson_info = get_lesson(lesson_id)
        if lesson_info:
            allowed = _resolve_textbook_grade(user_id, None)
            try:
                _u = get_user_by_id(int(user_id))
                admin_ok = bool(_u and is_admin_username(_u.get("username") or ""))
            except Exception:
                admin_ok = False
            if lesson_info["grade"] != allowed and not admin_ok:
                return jsonify({"success": False, "error": "این درس مال پایهٔ تو نیست"}), 403
            # راند ۲۴: گیت سمپاد برای ثبت تکمیل درس ویژه
            if (lesson_info.get("unit") or {}).get("sampad") and not admin_ok:
                from backend.user_state import user_is_sampad
                if not user_is_sampad(int(user_id)):
                    return jsonify({"success": False, "error": "این درس ویژهٔ دانش‌آموزان سمپاد است 🏅"}), 403
        exercises = (adaptive_variant or {}).get("exercises") if adaptive_variant else None
        if exercises is None:
            exercises = (lesson_info or {}).get("lesson", {}).get("exercises", [])
        enriched = []
        for idx, r in enumerate(results):
            item = dict(r)
            if 0 <= idx < len(exercises):
                item.setdefault("mis", exercises[idx].get("mis"))
                item.setdefault("difficulty", exercises[idx].get("difficulty") or "متوسط")
            enriched.append(item)

        completion = complete_lesson(state, lesson_id, enriched, hearts_left)
        if not completion.get("success"):
            return jsonify(completion), 400

        # راند ۳۶: موفقیت در نسخهٔ بازنویسی‌شده ⇒ دیگر پیشنهاد بازنویسی نمی‌شود
        if adaptive_variant:
            try:
                clear_adaptive_variant(state.setdefault("learning", {}), lesson_id)
                completion["adaptiveCleared"] = True
            except Exception:
                pass

        # XP is computed server-side (no client trust needed)
        xp_award = int(completion.get("xpAward", 0) or 0)

        # error diagnosis for the mistakes made inside the lesson
        wrong_items = []
        for idx, r in enumerate(enriched):
            if r.get("correct"):
                continue
            ex_idx = r.get("index", idx)
            ex_obj = exercises[ex_idx] if lesson_info and isinstance(ex_idx, int) and 0 <= ex_idx < len(exercises) else {}
            correct_answer = ex_obj.get("answer") if isinstance(ex_obj, dict) else None
            wrong_items.append({
                "topic_id": lesson_info["skill"].get("topic_id") if lesson_info else None,
                "topic_title": lesson_info["skill"].get("title") if lesson_info else None,
                "difficulty": r.get("difficulty") or "متوسط",
                "question_text": ex_obj.get("q", "") if isinstance(ex_obj, dict) else "",
                "selected_letter": None,
                "correct_letter": None,
                "explanation": (ex_obj.get("explain") or "") if isinstance(ex_obj, dict) else "",
                "options": ex_obj.get("options") if isinstance(ex_obj, dict) else None,
                "mis": r.get("mis"),
                # راند ۳۲: داده‌های اضافه برای mistakeLog
                "question": ex_obj.get("q", "") if isinstance(ex_obj, dict) else "",
                "chosen": r.get("chosen"),
                "correct": str(correct_answer) if correct_answer is not None else None,
                "lesson_id": lesson_id,
                "ex_index": ex_idx if isinstance(ex_idx, int) else idx,
            })
        if wrong_items:
            report = diagnose_wrong_answers(wrong_items, state)
            state.setdefault("learning", {})["lastErrorReport"] = {
                "at": _dt.datetime.now(_dt.timezone.utc).replace(tzinfo=None).isoformat(),
                "source": "lesson",
                "lessonId": lesson_id,
                "report": report,
            }
            completion["diagnosis"] = report
            # راند ۳۲: ثبت دائمی اشتباهات در mistakeLog (پایه‌ی مرور هوشمند + معلم AI)
            try:
                from backend.mistake_log import record_mistakes
                record_mistakes(
                    state.setdefault("learning", {}), wrong_items,
                    source="lesson", lesson_id=lesson_id,
                )
            except Exception:
                app.logger.debug("mistake_log record (lesson) failed", exc_info=True)

        try:
            _alog = state.get("activityLog") if isinstance(state.get("activityLog"), list) else []
            _lesson_title = (lesson_info or {}).get("lesson", {}).get("title") or lesson_id
            _alog.insert(0, {"type": "learn", "title": f"تکمیل درس «{_lesson_title}»", "at": _dt.datetime.now(_dt.timezone.utc).replace(tzinfo=None).isoformat()})
            state["activityLog"] = _alog[:500]
        except Exception:
            pass
        _save_state(user_id, state)

        new_xp = award_xp(user_id, xp_award, update_streak=False)
        completion["xp"] = new_xp

        # سری ۲: گزارش سطح‌بالا رفتن برای افکت جشن در فرانت
        try:
            from backend.learning_path import level_for_xp
            before = level_for_xp(max(0, new_xp - xp_award))
            after = level_for_xp(new_xp)
            completion["levelUp"] = bool(after["level"] > before["level"])
            completion["levelInfo"] = after
        except Exception:
            completion["levelUp"] = False
        return jsonify(completion)
    finally:
        _rmw.release()


@app.route("/api/learn/goal", methods=["POST"])
def learn_goal():
    from backend.learning_path import set_daily_goal
    from backend.gamification import _load_state, _save_state

    data = _json_body()
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    goal = _safe_int(data.get("goal"), 30)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    state = _load_state(user_id)
    result = set_daily_goal(state, goal)
    _save_state(user_id, state)
    return jsonify(result)


@app.route("/api/learn/freeze", methods=["POST"])
def learn_freeze():
    from backend.learning_path import purchase_streak_freeze
    from backend.gamification import _load_state, _save_state

    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    state = _load_state(user_id)
    result = purchase_streak_freeze(state)
    _save_state(user_id, state)
    return jsonify(result)


# ═══════════ راند ۳۶: تعیین سطح (Placement) + سیستم جان/attempt ═══════════

@app.route("/api/learn/placement", methods=["GET"])
def learn_placement_status():
    from backend.gamification import _load_state
    from backend.placement import placement_summary

    user_id = current_user_id() or request.args.get("user_id", type=int)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    state = _load_state(user_id)
    grade = _resolve_textbook_grade(int(user_id), None)
    return jsonify({"success": True, "grade": grade, "placement": placement_summary(state.get("learning") or {})})


@app.route("/api/learn/placement/start", methods=["POST"])
def learn_placement_start():
    from backend.placement import build_placement_test

    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    # راند ۳۷: پایه را از منبع حقیقت (دیتابیس/ادمین) بگیر — به grade کلاینت اعتماد نکن
    grade = _resolve_textbook_grade(int(user_id), data.get("grade"))
    try:
        test = build_placement_test(grade)
    except ValueError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400
    return jsonify({"success": True, **test})


@app.route("/api/learn/placement/submit", methods=["POST"])
def learn_placement_submit():
    from backend.gamification import _load_state, _save_state
    from backend.placement import analyze_placement, grade_placement_results

    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    results = data.get("results") or []
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    state = _load_state(user_id)
    grade = _resolve_textbook_grade(int(user_id), None)
    learning = state.setdefault("learning", {})
    try:
        # راند ۵۴: نمره‌دهی سروری — correct کلاینت نادیده گرفته می‌شود
        if any(isinstance(r, dict) and "index" in r and "chosen" in r for r in results):
            results = grade_placement_results(grade, data.get("seed"), results)
        report = analyze_placement(learning, grade, results)
    except ValueError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400
    try:
        import datetime as _dt
        _alog = state.get("activityLog") if isinstance(state.get("activityLog"), list) else []
        _alog.insert(0, {"type": "learn", "title": "تکمیل آزمون تعیین سطح", "at": _dt.datetime.now(_dt.timezone.utc).replace(tzinfo=None).isoformat()})
        state["activityLog"] = _alog[:500]
    except Exception:
        pass
    _save_state(user_id, state)
    return jsonify({"success": True, "report": report})


@app.route("/api/learn/placement/override", methods=["POST"])
def learn_placement_override():
    from backend.gamification import _load_state, _save_state
    from backend.placement import override_start

    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    unit_id = str(data.get("unit_id") or "").strip()
    if not user_id or not unit_id:
        return jsonify({"success": False, "error": "پارامترهای ناقص"}), 400
    state = _load_state(user_id)
    grade = _resolve_textbook_grade(int(user_id), None)
    learning = state.setdefault("learning", {})
    try:
        placement = override_start(learning, grade, unit_id)
    except ValueError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400
    _save_state(user_id, state)
    return jsonify({"success": True, "placement": {
        "recommendedStartUnit": placement.get("recommendedStartUnit"),
        "recommendedStartUnitTitle": placement.get("recommendedStartUnitTitle"),
        "startOverridden": True,
    }})


@app.route("/api/learn/attempt/failed", methods=["POST"])
def learn_attempt_failed():
    """راند ۳۶: تمام‌شدن جان ⇒ بسته‌شدن attempt + ثبت اشتباهات + آماده‌سازی بازنویسی."""
    from backend.gamification import _load_state, _save_state
    from backend.adaptive_lesson import fail_lesson_attempt
    from backend.learning_path import get_lesson

    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    lesson_id = str(data.get("lesson_id") or "").strip()
    results = data.get("results") or []
    if not user_id or not lesson_id:
        return jsonify({"success": False, "error": "پارامترهای ناقص"}), 400
    lesson_info = get_lesson(lesson_id)
    if not lesson_info:
        return jsonify({"success": False, "error": "درس یافت نشد"}), 404
    allowed = _resolve_textbook_grade(int(user_id), None)
    try:
        _u = get_user_by_id(int(user_id))
        admin_ok = bool(_u and is_admin_username(_u.get("username") or ""))
    except Exception:
        admin_ok = False
    if lesson_info["grade"] != allowed and not admin_ok:
        return jsonify({"success": False, "error": "این درس مال پایهٔ تو نیست"}), 403

    # غنی‌سازی نتایج با mis/difficulty همانند complete
    exercises = lesson_info.get("lesson", {}).get("exercises", [])
    enriched = []
    for idx, r in enumerate(results):
        item = dict(r) if isinstance(r, dict) else {}
        if 0 <= idx < len(exercises):
            item.setdefault("mis", exercises[idx].get("mis"))
            item.setdefault("difficulty", exercises[idx].get("difficulty") or "متوسط")
            item.setdefault("q", exercises[idx].get("q"))
            item.setdefault("correctAnswer", exercises[idx].get("answer"))
        enriched.append(item)

    state = _load_state(user_id)
    out = fail_lesson_attempt(state, lesson_id, enriched)
    if not out.get("success"):
        return jsonify(out), 400
    _save_state(user_id, state)
    return jsonify(out)


@app.route("/api/learn/lesson/adaptive", methods=["POST"])
def learn_lesson_adaptive():
    """راند ۳۶: بازنویسی تطبیقی مرحلهٔ شکست‌خورده — ساخت نسخهٔ مخصوص کاربر."""
    from backend.gamification import _load_state, _save_state
    from backend.adaptive_lesson import build_adaptive_lesson
    from backend.learning_path import get_lesson

    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    lesson_id = str(data.get("lesson_id") or "").strip()
    if not user_id or not lesson_id:
        return jsonify({"success": False, "error": "پارامترهای ناقص"}), 400
    # راند ۳۷: گیت پایه — نسخهٔ بازنویسی نباید از پایهٔ دیگر ساخته شود
    lesson_info = get_lesson(lesson_id)
    if not lesson_info:
        return jsonify({"success": False, "error": "درس یافت نشد"}), 404
    allowed = _resolve_textbook_grade(int(user_id), None)
    try:
        _u = get_user_by_id(int(user_id))
        admin_ok = bool(_u and is_admin_username(_u.get("username") or ""))
    except Exception:
        admin_ok = False
    if lesson_info["grade"] != allowed and not admin_ok:
        return jsonify({"success": False, "error": "این درس مال پایهٔ تو نیست"}), 403
    state = _load_state(user_id)
    out = build_adaptive_lesson(state, lesson_id)
    if not out.get("success"):
        return jsonify(out), 400
    _save_state(user_id, state)
    return jsonify(out)



@app.route("/api/learn/summary", methods=["GET"])
def learn_summary():
    from backend.gamification import get_gamification_summary

    # 1.3: session identity wins
    user_id = current_user_id() or request.args.get("user_id", type=int)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    return jsonify(get_gamification_summary(user_id))


@app.route("/api/learn/error-report", methods=["GET"])
def learn_error_report():
    from backend.gamification import _load_state

    user_id = current_user_id() or request.args.get("user_id", type=int)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    state = _load_state(user_id)
    report = (state.get("learning") or {}).get("lastErrorReport")
    return jsonify({"success": True, "report": report})


# ─── آموزش کتب درسی (درسنامهٔ کتاب‌های رسمی هر پایه) ─────────────────────────

def _user_grade_from_db(user_id: int) -> str | None:
    """پایهٔ تحصیلی کاربر از جدول users (منبع حقیقت) — None اگر نبود."""
    _FA_TO_LATIN = str.maketrans("۰۱۲۳۴۵۶۷۸۹", "0123456789")
    try:
        user = get_user_by_id(int(user_id))
    except Exception:
        user = None
    if not user:
        return None
    grade = str(user.get("grade") or "").strip().translate(_FA_TO_LATIN).strip()
    return grade if grade in ("7", "8", "9") else None


def _resolve_textbook_grade(user_id: int, requested: str | None) -> str:
    """قانون دسترسی پایه: هر کاربر فقط پایهٔ خودش؛ ادمین می‌تواند پایهٔ دیگری را مرور کند."""
    grade_req = (requested or "").strip()
    if not user_id:
        return grade_req if grade_req in ("7", "8", "9") else "8"
    db_grade = _user_grade_from_db(user_id)
    is_admin = False
    try:
        user = get_user_by_id(int(user_id))
        is_admin = bool(user and is_admin_username(user.get("username") or ""))
    except Exception:
        is_admin = False
    if is_admin and grade_req in ("7", "8", "9"):
        return grade_req
    return db_grade or (grade_req if grade_req in ("7", "8", "9") else "8")


@app.route("/api/textbook", methods=["GET"])
def textbook_home():
    from backend.textbook_path import get_textbook_path

    user_id = auth_session.resolve_session()
    grade = _resolve_textbook_grade(user_id, request.args.get("grade", type=str))
    if not user_id:
        # مهمان: بدون پیشرفت، صرفاً مرور
        empty_state = {"learning": {}}
        data = get_textbook_path(empty_state, grade)
        data["guest"] = True
        resp = jsonify({"success": True, **data})
        resp.headers["Cache-Control"] = "public, max-age=600"
        resp.add_etag()
        return resp.make_conditional(request)
    from backend.gamification import _load_state
    state = _load_state(user_id)
    return jsonify({"success": True, **get_textbook_path(state, grade)})


@app.route("/api/textbook/lesson/<lesson_id>", methods=["GET"])
def textbook_lesson(lesson_id):
    from backend.textbook_path import get_tb_lesson

    info = get_tb_lesson(lesson_id)
    if not info:
        return jsonify({"success": False, "error": "درس یافت نشد"}), 404

    user_id = auth_session.resolve_session()
    if user_id:
        allowed = _resolve_textbook_grade(user_id, None)
        try:
            user = get_user_by_id(int(user_id))
            admin_ok = bool(user and is_admin_username(user.get("username") or ""))
        except Exception:
            admin_ok = False
        if info["grade"] != allowed and not admin_ok:
            return jsonify({"success": False, "error": "این درس مال پایهٔ تو نیست"}), 403
    payload = {"success": True, **info}
    if isinstance(payload.get("unit"), dict):
        payload["unit"] = _slim_unit(payload["unit"])
    if isinstance(payload.get("chapter"), dict):
        payload["chapter"] = _slim_unit(payload["chapter"])
    resp = jsonify(payload)
    resp.headers["Cache-Control"] = "private, max-age=600"
    resp.add_etag()
    return resp.make_conditional(request)


@app.route("/api/textbook/complete", methods=["POST"])
def textbook_complete():
    from backend.textbook_path import complete_tb_lesson, get_tb_lesson
    from backend.gamification import award_xp, _load_state, _save_state
    from backend.learning_path import level_for_xp
    from backend.user_state import state_lock

    data = _json_body()
    sess_uid = current_user_id()
    body_uid = _safe_int(data.get("user_id"), 0)
    if sess_uid is not None and body_uid and int(body_uid) != int(sess_uid):
        return jsonify({
            "success": False,
            "error": "دسترسی به حساب کاربران دیگر مجاز نیست.",
            "auth_mismatch": True,
        }), 403
    user_id = sess_uid or body_uid
    lesson_id = str(data.get("lesson_id") or "").strip()
    results = data.get("results") or []
    hearts_left = _safe_int(data.get("hearts_left"), 0)
    if not user_id or not lesson_id:
        return jsonify({"success": False, "error": "پارامترهای ناقص"}), 400
    if not isinstance(results, list) or any(not isinstance(r, dict) for r in results):
        return jsonify({"success": False, "error": "قالب نتایج نامعتبر است"}), 400

    info = get_tb_lesson(lesson_id)
    if not info:
        return jsonify({"success": False, "error": "درس یافت نشد"}), 404
    allowed = _resolve_textbook_grade(user_id, None)
    try:
        user = get_user_by_id(int(user_id))
        admin_ok = bool(user and is_admin_username(user.get("username") or ""))
    except Exception:
        admin_ok = False
    if info["grade"] != allowed and not admin_ok:
        return jsonify({"success": False, "error": "این درس مال پایهٔ تو نیست"}), 403

    with state_lock(user_id):
        state = _load_state(user_id)
        completion = complete_tb_lesson(state, lesson_id, results, hearts_left)
        if not completion.get("success"):
            return jsonify(completion), 400

        # راند ۳۲: ثبت دائمی اشتباهات درس کتاب درسی در mistakeLog
        try:
            from backend.mistake_log import record_mistakes
            lesson = info.get("lesson") or {}
            exercises = lesson.get("exercises") or []
            topic_ids = (info.get("chapter") or {}).get("topicIds") or []
            wrong_items = []
            for idx, r in enumerate(results or []):
                if r.get("correct"):
                    continue
                ex_idx = r.get("index", idx)
                ex_obj = exercises[ex_idx] if isinstance(ex_idx, int) and 0 <= ex_idx < len(exercises) else {}
                if not isinstance(ex_obj, dict):
                    continue
                wrong_items.append({
                    "question": ex_obj.get("q") or "",
                    "chosen": r.get("chosen"),
                    "correct": ex_obj.get("answer"),
                    "mis": r.get("mis") or ex_obj.get("mis"),
                    "topic_id": topic_ids[0] if topic_ids else None,
                    "topic_title": lesson.get("title"),
                    "difficulty": r.get("difficulty") or "متوسط",
                    "options": ex_obj.get("options"),
                    "explanation": ex_obj.get("explain") or "",
                    "lesson_id": lesson_id,
                    "ex_index": ex_idx if isinstance(ex_idx, int) else idx,
                })
            if wrong_items:
                learning = state.setdefault("learning", {})
                record_mistakes(learning, wrong_items, source="textbook", lesson_id=lesson_id)
        except Exception:
            app.logger.debug("mistake_log record (textbook) failed", exc_info=True)

        _save_state(user_id, state)
        xp_award = int(completion.get("xpAward", 0) or 0)
        new_xp = award_xp(user_id, xp_award, update_streak=False)
        completion["xp"] = new_xp
        try:
            before = level_for_xp(max(0, new_xp - xp_award))
            after = level_for_xp(new_xp)
            completion["levelUp"] = bool(after["level"] > before["level"])
            completion["levelInfo"] = after
        except Exception:
            completion["levelUp"] = False

        return jsonify(completion)


@app.route("/api/textbook/chapter/<chapter_id>/test", methods=["GET"])
def textbook_chapter_test(chapter_id):
    from backend.textbook_path import build_chapter_test

    test = build_chapter_test(chapter_id)
    if not test:
        return jsonify({"success": False, "error": "آزمونی برای این فصل یافت نشد"}), 404
    return jsonify({"success": True, **test})


@app.route("/api/textbook/chapter/complete", methods=["POST"])
def textbook_chapter_complete():
    from backend.textbook_path import complete_chapter_test
    from backend import textbook_content as _tb_content
    from backend.learning_path import level_for_xp
    from backend.gamification import award_xp, _load_state, _save_state
    from backend.user_state import state_lock

    data = _json_body()
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    chapter_id = str(data.get("chapter_id") or "").strip()
    results = data.get("results") or []
    if not user_id or not chapter_id:
        return jsonify({"success": False, "error": "پارامترهای ناقص"}), 400
    if not isinstance(results, list) or any(not isinstance(r, dict) for r in results):
        return jsonify({"success": False, "error": "قالب نتایج نامعتبر است"}), 400

    with state_lock(user_id):
        state = _load_state(user_id)
        completion = complete_chapter_test(state, chapter_id, results)
        if not completion.get("success"):
            return jsonify(completion), 400

        ch_obj = _tb_content.get_chapter(chapter_id) or {}
        ch_title = ch_obj.get("title") or chapter_id
        _now_iso = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None).isoformat()
        try:
            _alog = state.get("activityLog") if isinstance(state.get("activityLog"), list) else []
            _alog.insert(0, {
                "type": "quiz",
                "title": f"آزمون فصل «{ch_title}»",
                "at": _now_iso,
            })
            state["activityLog"] = _alog[:500]
            _qh = state.get("quizHistory") if isinstance(state.get("quizHistory"), list) else []
            _ok_cnt = sum(1 for r in results if r.get("correct"))
            _qh.append({
                "at": _now_iso,
                "total": len(results),
                "correct": _ok_cnt,
                "score20": round((_ok_cnt / len(results)) * 20, 2) if results else 0,
                "source": "textbook_chapter",
                "chapterId": chapter_id,
                "title": ch_title,
            })
            state["quizHistory"] = _qh[-100:]
        except Exception:
            pass

        tb_tests = ((state.get("learning") or {}).get("textbookTests") or {}).get(chapter_id) or {}
        completion["progressEntry"] = {"learning": {"textbookTests": {chapter_id: tb_tests}}}

        _save_state(user_id, state)
        xp_award = int(completion.get("xpAward", 0) or 0)
        new_xp = award_xp(user_id, xp_award, update_streak=False)
        completion["xp"] = new_xp
        try:
            before = level_for_xp(max(0, new_xp - xp_award))
            after = level_for_xp(new_xp)
            completion["levelUp"] = bool(after["level"] > before["level"])
            completion["levelInfo"] = after
        except Exception:
            completion["levelUp"] = False
        return jsonify(completion)


@app.route("/api/textbook/stats", methods=["GET"])
def textbook_stats_route():
    from backend.textbook_path import textbook_stats
    return jsonify({"success": True, "grades": textbook_stats()})


def _normalize_persian_tts(raw_text: str) -> str:
    """تبدیل علائم ریاضی و فرمول‌ها به بیان طبیعی و روان فارسی برای TTS.

    راند ۴۵ (TTS دقیق‌تر): ارقام فارسی → خوانش حروفی، اعشار «ممیز»،
    درصد/بوحه/تبدیل مبنا، فاصله‌گذاری نیم‌فاصله قبل از اعداد — خطاهای
    تلفظ رایج صوتی فارسی را حذف می‌کند.
    """
    s = str(raw_text or "")
    s = re.sub(r"\[\[NAV:[a-z]+\]\]|\[\[ACTION:[a-z_]+\]\]", " ", s, flags=re.I)
    s = re.sub(r"https?://\S+", " ", s)
    s = re.sub(r"\\frac\{([^{}]+)\}\{([^{}]+)\}", r" \1 تقسیم بر \2 ", s)
    s = re.sub(r"\\sqrt\{([^{}]+)\}", r" رادیکال \1 ", s)
    repls = (
        ("Δ", " دلتا "), ("\\Delta", " دلتا "), ("π", " پی "), ("\\pi", " پی "),
        ("√", " رادیکال "), ("≤", " کوچک‌تر یا مساوی "), ("≥", " بزرگ‌تر یا مساوی "),
        ("≠", " نامساوی با "), ("≈", " تقریباً برابر با "), ("×", " ضربدر "),
        ("÷", " تقسیم بر "), ("±", " مثبت یا منفی "), ("°", " درجه "),
        ("²", " به توان دو "), ("³", " به توان سه "), ("^2", " به توان دو "),
        ("^3", " به توان سه "), ("=", " مساوی است با "), ("+", " به علاوه "),
        ("−", " منهای "), ("*", " ضربدر "), ("٪", " درصد "), ("%", " درصد "),
        ("½", " یک دوم "), ("¼", " یک چهارم "), ("¾", " سه چهارم "),
        ("∥", " موازی با "), ("⊥", " عمود بر "), ("∠", " زاویهٔ "),
        ("△", " مثلث "), ("∴", " پس "), ("∈", " عضو است از "),
    )
    for k, v in repls:
        s = s.replace(k, v)
    s = re.sub(r"[*_#`$\\{}\[\]()]+", " ", s)
    # اعشار: 4.5 → «چهار ممیز پنج» (نقطهٔ بین ارقام، نه پایان جمله)
    s = re.sub(r"(\d)\.(\d)", r"\1 ممیز \2", s)
    # درصد جابه‌جا شده: «50 درصد» برعکس نیست؛ ولی «درصد 50» را اصلاح کن
    s = re.sub(r"درصد\s+(\d+)", r"\1 درصد", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s[:650]


_TTS_CACHE: dict[tuple[str, str], bytes] = {}
_TTS_CACHE_MAX = 250


@app.route("/api/ai/tts", methods=["POST"])
def ai_tts_route():
    """تبدیل متن فارسی به صوت طبیعی با edge-tts (کش‌شده + پروکسی مستقیم HTTP)."""
    import asyncio
    from flask import Response

    guard = _public_ai_rate_guard("tts", 30)
    if guard:
        return guard
    data = request.json or {}
    raw_text = str(data.get("text") or "").strip()
    if not raw_text:
        return jsonify({"success": False, "error": "متن خالی است"}), 400
    clean = _normalize_persian_tts(raw_text)
    if not clean:
        return jsonify({"success": False, "error": "متن خالی است"}), 400
    voice = str(data.get("voice") or "fa-IR-DilaraNeural").strip()
    if voice not in ("fa-IR-DilaraNeural", "fa-IR-FaridNeural"):
        voice = "fa-IR-DilaraNeural"

    cache_key = (voice, clean)
    cached = _TTS_CACHE.get(cache_key)
    if cached:
        return Response(cached, mimetype="audio/mpeg")

    raw_proxy = (os.environ.get("AI_PROXY_URL") or "").strip()
    http_proxy = (
        f"http://{raw_proxy.split('://', 1)[1]}"
        if raw_proxy.startswith(("socks5h://", "socks5://"))
        else (raw_proxy or None)
    )

    async def _synth() -> bytes:
        import edge_tts
        kwargs = {"rate": "+8%"}
        if http_proxy:
            kwargs["proxy"] = http_proxy
        cm = edge_tts.Communicate(clean, voice, **kwargs)
        buf = bytearray()
        async for chunk in cm.stream():
            if chunk.get("type") == "audio":
                buf.extend(chunk.get("data") or b"")
        return bytes(buf)

    try:
        audio_bytes = asyncio.run(_synth())
        if not audio_bytes:
            return jsonify({"success": False, "error": "خروجی صوتی خالی بود"}), 502
        if len(_TTS_CACHE) >= _TTS_CACHE_MAX:
            _TTS_CACHE.pop(next(iter(_TTS_CACHE)), None)
        _TTS_CACHE[cache_key] = audio_bytes
        return Response(audio_bytes, mimetype="audio/mpeg")
    except Exception as exc:
        app.logger.warning("TTS synthesis failed: %s", exc)
        return jsonify({"success": False, "error": "خطا در تولید صدا"}), 502


@app.route("/api/ai/stt", methods=["POST"])
def ai_stt_route():
    """راند ۵۷: گفتار به متن روی سرور — میکروفون «طوطیِ دانا» (فایل `audio`، multipart)."""
    guard = _public_ai_rate_guard("stt", 20)
    if guard:
        return guard
    audio = request.files.get("audio")
    blob = audio.read() if audio else b""
    if not blob:
        return jsonify({"success": False, "fallback": True, "error": "صدایی دریافت نشد"}), 400
    from backend.stt_service import transcribe
    try:
        res = transcribe(blob, filename=(audio.filename or "speech.webm"))
    except Exception as exc:            # هرگز نباید خطای سرورِ خام به کاربر برسد
        app.logger.warning("STT failed: %s", exc)
        res = {"ok": False, "text": "", "error": "خطای سرور"}
    if not res.get("ok"):
        return jsonify({
            "success": False,
            "fallback": True,
            "text": "",
            "error": "تشخیص گفتار روی سرور در دسترس نیست؛ از تشخیص صدای مرورگر استفاده می‌شود.",
        })
    return jsonify({"success": True, "fallback": False, "text": res["text"],
                    "provider": res.get("provider"), "model": res.get("model")})


@app.route("/api/ai/live-assist", methods=["POST"])
def ai_live_assist_route():
    """دستیار زندهٔ چندوجهی (متن + تصویر زندهٔ صفحه) با مدل‌های جمنای / ارائه‌دهندهٔ فعال."""
    guard = _public_ai_rate_guard("live-assist", 20)
    if guard:
        return guard
    data = request.json or {}
    user_msg = str(data.get("message") or "").strip()[:1000] or "این صفحه را توضیح بده و بگو الان چه کاری باید انجام دهم."
    page = str(data.get("page") or "home").strip()[:40]
    dom_ctx = str(data.get("dom_context") or "").strip()[:1500]
    image_b64 = str(data.get("image_base64") or "").strip()
    if len(image_b64) > 1_500_000:
        return jsonify({"success": False, "error": "تصویر بیش از حد بزرگ است"}), 413
    grade = str(data.get("grade") or "8").strip()

    from backend.chat_ai import _ai_chat, get_chat_config

    cfg = get_chat_config()
    if not cfg.get("configured"):
        return jsonify({
            "success": True,
            "source": "context_fallback",
            "reply": (
                f"الان در بخش «{page}» (پایه {grade}) هستید.\n"
                "برای فعال‌سازی پاسخ هوشمند زنده با مدل‌های Gemini، از «پنل مدیریت ← هوش مصنوعی» کلید Google AI Studio را ثبت کنید.\n\n"
                + (f"خلاصهٔ صفحهٔ فعلی:\n{dom_ctx[:400]}" if dom_ctx else "")
            ),
        })

    from backend.ai_brain import build_unified_ai_context, get_app_capabilities_prompt
    unified_ctx = build_unified_ai_context(current_user_id(), page_hint=page)
    app_caps = get_app_capabilities_prompt()
    # راند ۴۹: پاسخ نهایی دستیار زنده در حافظهٔ مشترک ثبت می‌شود تا بقیهٔ هوش‌ها بدانند
    _live_uid = current_user_id()
    history = data.get("history") if isinstance(data.get("history"), list) else []

    sys_prompt = (
        f"تو دستیار زنده، صوتی و هوشمند «آموزشگاه ریاضی هوشمند» (پایه {grade}) هستی. "
        "کاربر هم‌زمان صفحهٔ برنامه را به تو نشان می‌دهد و با تو صحبت می‌کند. "
        "همهٔ بخش‌های برنامه و وضعیت واقعی دانش‌آموز را می‌شناسی و می‌توانی هم توضیح بدهی و هم مستقیم روی بخش‌ها اقدام انجام دهی یا کارت نمایش بدهی. "
        "پاسخت کوتاه، دقیق، فارسی روان، صمیمی، قابل‌فهم برای خواندن صوتی و مرحله‌به‌مرحله باشد؛ "
        "در هر پاسخ حداکثر ۹۰ کلمه و بدون فهرست‌های طولانی — این گفت‌وگوی صوتیِ سریع است.\n"
        f"[حافظه و پروفایل واحد دانش‌آموز]\n{unified_ctx}\n\n"
        f"{app_caps}"
    )
    text_part = f"صفحهٔ فعلی: {page}\nمتن قابل مشاهده در صفحه:\n{dom_ctx}\n\nسؤال کاربر: {user_msg}"

    # اولویت با Gemini 2.5 Flash Native Audio Dialog (سریع، نامحدود، صوت بومی فارسی هم‌زمان)
    if cfg.get("provider") == "google_ai_studio" and cfg.get("api_key"):
        try:
            from backend.native_audio_live import run_native_audio_turn
            na_res = run_native_audio_turn(
                api_key=cfg["api_key"],
                system_prompt=sys_prompt,
                user_text=text_part,
                image_b64=image_b64,
                history=history,
            )
            if na_res and (na_res.get("reply") or na_res.get("audio_wav_b64")):
                return jsonify({
                    "success": True,
                    "source": "ai",
                    "model": na_res.get("model") or "gemini-2.5-flash-native-audio",
                    "reply": na_res.get("reply") or "",
                    "audio_wav_b64": na_res.get("audio_wav_b64") or "",
                })
        except Exception:
            pass

    if image_b64.startswith("data:image/"):
        user_content = [
            {"type": "text", "text": text_part},
            {"type": "image_url", "image_url": {"url": image_b64}},
        ]
    else:
        user_content = text_part

    msgs = [{"role": "system", "content": sys_prompt}]
    for h in history[-6:]:
        if isinstance(h, dict) and h.get("role") in ("user", "assistant") and str(h.get("content") or "").strip():
            msgs.append({"role": h["role"], "content": str(h["content"]).strip()[:600]})
    msgs.append({"role": "user", "content": user_content})

    # راند ۵۷: پاسخِ زنده باید سریع باشد — بودجهٔ توکنِ کوچک‌تر و بدون تلاش دوبارهٔ طولانی
    reply, err, model_used = _ai_chat(
        msgs,
        timeout=20,
        retries=1,
        max_tokens=450,
    )
    if err or not reply:
        # راند ۵۹: وقتی خطا از مسیر سرور تا سرویس AI است (بلاک IP/کلید)، reply خودِ
        # _ai_chat پیام دقیقِ فارسی است؛ برای بقیهٔ خطاها متن عمومی قبلی می‌ماند.
        fallback_reply = (
            reply if (err and reply) else
            f"در حال حاضر پاسخ زنده از سرور AI دریافت نشد؛ اما روی صفحهٔ «{page}» هستید. می‌توانید دوباره بپرسید یا کلید AI را در پنل مدیریت بررسی کنید."
        )
        return jsonify({
            "success": True,
            "source": "context_fallback",
            "reply": fallback_reply,
        })
    try:
        from backend.ai_memory import remember as _ai_remember
        if _live_uid:
            _ai_remember(
                int(_live_uid), "note",
                f"دستیار زنده در صفحهٔ «{page}» پرسید: {str(user_msg)[:120]!r} → پاسخ: {str(reply)[:160]!r}",
                context={"page": page, "model": model_used},
                importance=2, actor="live_assistant",
            )
    except Exception:
        pass   # حافظه هرگز پاسخ زنده را نشکند
    return jsonify({"success": True, "source": "ai", "model": model_used, "reply": reply})


@app.route("/api/textbook/catalog", methods=["GET"])
def textbook_catalog_route():
    """فهرست کتاب‌های PDF وزارتی و تکمیلی سمپاد ثبت‌شده در دیتابیس."""
    grade = (request.args.get("grade") or "").strip()
    conn = get_db()
    try:
        if grade in ("7", "8", "9"):
            rows = conn.execute(
                "SELECT grade, kind, title, pdf_path, total_pages, file_size, chapters_json "
                "FROM textbooks WHERE grade=%s ORDER BY kind",
                (grade,),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT grade, kind, title, pdf_path, total_pages, file_size, chapters_json "
                "FROM textbooks ORDER BY grade, kind"
            ).fetchall()
    finally:
        conn.close()

    books = []
    for r in rows:
        try:
            chapters = json.loads(r["chapters_json"] or "[]")
        except Exception:
            chapters = []
        books.append({
            "grade": r["grade"],
            "kind": r["kind"],
            "title": r["title"],
            "total_pages": r["total_pages"],
            "file_size": r["file_size"],
            "chapters": chapters,
            "pdf_url": f"/api/textbook/pdf/{r['grade']}/{r['kind']}",
        })
    return jsonify({"success": True, "books": books})


@app.route("/api/textbook/pdf/<grade>/<kind>", methods=["GET"])
def textbook_pdf_route(grade, kind):
    """سرو فایل PDF واقعی کتاب درسی یا تکمیلی سمپاد از data/textbooks/."""
    if grade not in ("7", "8", "9") or kind not in ("official", "sampad"):
        return jsonify({"success": False, "error": "کتاب درخواستی نامعتبر است"}), 400
    pdf_file = os.path.abspath(os.path.join(
        os.path.dirname(__file__), "..", "data", "textbooks", f"math_g{grade}_{kind}.pdf"
    ))
    if not os.path.isfile(pdf_file):
        return jsonify({"success": False, "error": "فایل PDF کتاب یافت نشد"}), 404
    as_dl = request.args.get("download") == "1"
    resp = send_file(
        pdf_file,
        mimetype="application/pdf",
        as_attachment=as_dl,
        download_name=os.path.basename(pdf_file),
        conditional=True,
        max_age=86400,
    )
    resp.headers["Cache-Control"] = "public, max-age=86400"
    return resp


@app.route("/api/textbook/search", methods=["GET"])
def textbook_search_route():
    """جست‌وجوی مفهومی در متن استخراج‌شدهٔ کتاب‌های درسی و تکمیلی."""
    q = (request.args.get("q") or "").strip()
    if len(q) < 2:
        return jsonify({"success": True, "results": []})
    grade = (request.args.get("grade") or "").strip() or None
    kind = (request.args.get("kind") or "").strip() or None
    if grade not in (None, "7", "8", "9"):
        grade = None
    if kind not in (None, "official", "sampad"):
        kind = None
    from backend.knowledge_base import get_kb
    results = get_kb().search(q, grade=grade, kind=kind, max_results=8)
    return jsonify({"success": True, "results": results})


# ─── آزمون واحد (Checkpoint) ─────────────────────────────

@app.route("/api/learn/unit/<unit_id>/test", methods=["GET"])
def learn_unit_test(unit_id):
    from backend.learning_path import build_unit_test

    # راند ۲۴: گیت سمپاد — آزمون یونیت سمپاد فقط برای سمپادی‌ها
    from backend.learning_content import get_unit as _get_unit
    _unit = _get_unit(unit_id)
    user_id = auth_session.resolve_session()
    if _unit and _unit.get("sampad"):
        admin_ok = False
        try:
            _u = get_user_by_id(int(user_id)) if user_id else None
            admin_ok = bool(_u and is_admin_username(_u.get("username") or ""))
        except Exception:
            admin_ok = False
        if not admin_ok:
            from backend.user_state import user_is_sampad
            if not user_is_sampad(user_id):
                return jsonify({"success": False, "error": "آزمون ویژهٔ دانش‌آموزان سمپاد است 🏅"}), 403

    # راند ۴۳ — گیت پایه: آزمون یونیت هر پایه فقط برای همان پایه
    # (قبلاً کاربر پایهٔ ۷ سوال‌های آزمون g8/g9 را می‌گرفت)
    _m = re.match(r"^g([789])[-_]", unit_id or "")
    if _m and user_id and _unit and not _unit.get("sampad"):
        try:
            _u = get_user_by_id(int(user_id))
            admin_ok = bool(_u and is_admin_username(_u.get("username") or ""))
        except Exception:
            admin_ok = False
        if not admin_ok:
            allowed = _resolve_textbook_grade(int(user_id), None)
            if allowed and _m.group(1) != allowed:
                return jsonify({"success": False, "error": "این آزمون مال پایهٔ تو نیست"}), 403

    test = build_unit_test(unit_id)
    if not test:
        return jsonify({"success": False, "error": "آزمون واحدی برای این واحد یافت نشد"}), 404
    return jsonify({"success": True, **test})


@app.route("/api/learn/unit/<unit_id>/complete", methods=["POST"])
def learn_unit_complete(unit_id):
    from backend.learning_path import complete_unit_test, level_for_xp
    from backend.gamification import award_xp, _load_state, _save_state

    data = _json_body()
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    results = data.get("results") or []
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    if not isinstance(results, list) or any(not isinstance(r, dict) for r in results):
        return jsonify({"success": False, "error": "قالب نتایج نامعتبر است"}), 400
    if len(results) > 200:
        return jsonify({"success": False, "error": "تعداد نتایج بیش از حد مجاز است"}), 400

    # راند ۲۴: گیت سمپاد برای ثبت نتیجهٔ آزمون یونیت ویژه (دفاع عمقی)
    from backend.learning_content import get_unit as _get_unit_c
    _unit_c = _get_unit_c(unit_id)
    if _unit_c and _unit_c.get("sampad"):
        admin_ok = False
        try:
            _u = get_user_by_id(int(user_id))
            admin_ok = bool(_u and is_admin_username(_u.get("username") or ""))
        except Exception:
            admin_ok = False
        if not admin_ok:
            from backend.user_state import user_is_sampad
            if not user_is_sampad(user_id):
                return jsonify({"success": False, "error": "آزمون ویژهٔ دانش‌آموزان سمپاد است 🏅"}), 403

    # راند ۴۳ — گیت پایه برای ثبت نتیجهٔ آزمون (قبلاً کاربر ۷ نتیجهٔ g8 را ثبت می‌کرد)
    _m = re.match(r"^g([789])[-_]", unit_id or "")
    if _m and _unit_c and not _unit_c.get("sampad"):
        try:
            _u = get_user_by_id(int(user_id))
            admin_ok = bool(_u and is_admin_username(_u.get("username") or ""))
        except Exception:
            admin_ok = False
        if not admin_ok:
            allowed = _resolve_textbook_grade(int(user_id), None)
            if allowed and _m.group(1) != allowed:
                return jsonify({"success": False, "error": "این آزمون مال پایهٔ تو نیست"}), 403

    from backend.user_state import state_lock
    _rmw = state_lock(user_id)
    _rmw.acquire()
    try:
        state = _load_state(user_id)
        completion = complete_unit_test(state, unit_id, results)
        if not completion.get("success"):
            return jsonify(completion), 400

        unit_title = completion.get("unitTitle") or ((_unit_c or {}).get("title") or unit_id)
        _now_iso = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None).isoformat()
        try:
            _alog = state.get("activityLog") if isinstance(state.get("activityLog"), list) else []
            _alog.insert(0, {
                "type": "quiz",
                "title": f"آزمون فصل «{unit_title}»",
                "at": _now_iso,
            })
            state["activityLog"] = _alog[:500]
            _qh = state.get("quizHistory") if isinstance(state.get("quizHistory"), list) else []
            _ok_cnt = sum(1 for r in results if r.get("correct"))
            _qh.append({
                "at": _now_iso,
                "total": len(results),
                "correct": _ok_cnt,
                "score20": round((_ok_cnt / len(results)) * 20, 2) if results else 0,
                "source": "unit_test",
                "unitId": unit_id,
                "title": unit_title,
            })
            state["quizHistory"] = _qh[-100:]
        except Exception:
            pass
        _save_state(user_id, state)

        xp_award = int(completion.get("xpAward", 0) or 0)
        new_xp = award_xp(user_id, xp_award, update_streak=False)
        completion["xp"] = new_xp
        try:
            before = level_for_xp(max(0, new_xp - xp_award))
            after = level_for_xp(new_xp)
            completion["levelUp"] = bool(after["level"] > before["level"])
            completion["levelInfo"] = after
        except Exception:
            completion["levelUp"] = False
        return jsonify(completion)
    finally:
        _rmw.release()


# ─── مأموریت‌های روزانه ──────────────────────────────────

@app.route("/api/learn/quests", methods=["GET"])
def learn_quests():
    from backend.learning_path import get_daily_quests, extract_learning_state
    from backend.gamification import _load_state

    user_id = current_user_id() or request.args.get("user_id", type=int)
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    learning = extract_learning_state(_load_state(user_id))
    return jsonify({"success": True, "quests": get_daily_quests(learning)})


@app.route("/api/learn/quests/claim", methods=["POST"])
def learn_quests_claim():
    from backend.learning_path import claim_quest_reward
    from backend.gamification import _load_state, _save_state

    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    quest_id = str(data.get("quest_id") or "").strip()
    if not user_id or not quest_id:
        return jsonify({"success": False, "error": "پارامترهای ناقص"}), 400
    state = _load_state(user_id)
    result = claim_quest_reward(state, quest_id)
    _save_state(user_id, state)
    return jsonify(result)



# ─── لیدربورد و چالش ─────────────────────────────────────

@app.route("/api/leaderboard", methods=["GET"])
def leaderboard_route():
    if _uses_remote_shared_data():
        return _proxy_remote_shared_api()
    from backend.challenges import ensure_challenges_schema, get_leaderboard

    ensure_challenges_schema()
    user_id = current_user_id()
    limit = max(1, min(50, request.args.get("limit", default=15, type=int) or 15))
    return jsonify({"success": True, **get_leaderboard(limit, user_id)})


@app.route("/api/challenges/league", methods=["GET"])
def challenges_league_route():
    """لیگ هفتگی — رتبه‌بندی بر پایه‌ی XP واقعی هفته (سبک دوانگو)."""
    if _uses_remote_shared_data():
        return _proxy_remote_shared_api()
    try:
        from backend.league import get_weekly_league
        user_id = current_user_id()
        return jsonify(get_weekly_league(user_id))
    except Exception:
        logger.exception("league route failed")
        return jsonify({"success": False, "error": "خطا در بارگذاری لیگ هفتگی"}), 500


@app.route("/api/challenges/active", methods=["GET"])
def challenges_active_route():
    if _uses_remote_shared_data():
        return _proxy_remote_shared_api()
    from backend.challenges import ensure_challenges_schema, get_active_challenges, get_user_submissions

    try:
        ensure_challenges_schema()
        user_id = current_user_id()
        active = get_active_challenges()
        my_map = {}
        if user_id:
            for sub in get_user_submissions(user_id, limit=50):
                my_map[sub["challenge_id"]] = sub
        return jsonify({"success": True, "challenges": active, "my_submissions": my_map})
    except Exception:
        app.logger.exception("challenges/active failed")
        return jsonify({"success": False, "error": "خطا در بارگذاری چالش‌ها"}), 500


@app.route("/api/challenges/submit", methods=["POST"])
def challenges_submit_route():
    if _uses_remote_shared_data():
        return _proxy_remote_shared_api(request.json or {})
    from backend.challenges import ensure_challenges_schema, submit_answer

    ensure_challenges_schema()
    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    challenge_id = _safe_int(data.get("challenge_id"), 0)
    answer = str(data.get("answer") or "").strip()
    answer_image = data.get("answer_image")
    if not user_id:
        return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
    if not challenge_id:
        return jsonify({"success": False, "error": "شناسه چالش الزامی است"}), 400
    try:
        sub = submit_answer(
            user_id,
            challenge_id,
            answer,
            answer_image=answer_image,
            answers=data.get("answers") if isinstance(data.get("answers"), dict) else None,
            answer_images=data.get("answer_images") if isinstance(data.get("answer_images"), (dict, list)) else None,
        )
        return jsonify({"success": True, "submission": sub})
    except ValueError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400
    except Exception:
        app.logger.exception(
            "challenges/submit failed user_id=%s challenge_id=%s", user_id, challenge_id
        )
        return jsonify({"success": False, "error": "خطا در ثبت پاسخ"}), 500


@app.route("/api/challenges/admin/overview", methods=["GET"])
def challenges_admin_overview_route():
    if _uses_remote_shared_data():
        return _proxy_remote_shared_api()
    from backend.challenges import ensure_challenges_schema, get_admin_overview, is_admin_user

    try:
        ensure_challenges_schema()
        user_id = current_user_id()
        if not user_id or not is_admin_user(user_id):
            return jsonify({"success": False, "error": "فقط ادمین"}), 403
        overview = get_admin_overview()
        return jsonify({"success": True, **overview})
    except Exception:
        app.logger.exception("challenges/admin/overview failed")
        return jsonify({"success": False, "error": "خطا در بارگذاری پنل چالش"}), 500


@app.route("/api/challenges/admin/review", methods=["POST"])
def challenges_admin_review_route():
    if _uses_remote_shared_data():
        return _proxy_remote_shared_api(request.json or {})
    from backend.challenges import approve_submission, ensure_challenges_schema, is_admin_user, reject_submission

    ensure_challenges_schema()
    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    submission_id = _safe_int(data.get("submission_id"), 0)
    action = str(data.get("action") or "").strip().lower()
    if not user_id or not is_admin_user(user_id):
        return jsonify({"success": False, "error": "فقط ادمین"}), 403
    if not submission_id:
        return jsonify({"success": False, "error": "شناسه پاسخ الزامی است"}), 400
    if action == "approve":
        points = data.get("points")
        xp = data.get("xp")
        try:
            pts = int(points) if points is not None else None
        except (TypeError, ValueError):
            pts = None
        try:
            xp_amt = int(xp) if xp is not None else None
        except (TypeError, ValueError):
            xp_amt = None
        ok, msg, sub = approve_submission(submission_id, points=pts, xp=xp_amt)
        return jsonify({"success": ok, "message": msg, "submission": sub})
    if action == "reject":
        ok, msg = reject_submission(submission_id)
        return jsonify({"success": ok, "message": msg})
    return jsonify({"success": False, "error": "action باید approve یا reject باشد"}), 400


@app.route("/api/challenges/admin/generate", methods=["POST"])
def challenges_admin_generate_route():
    if _uses_remote_shared_data():
        return _proxy_remote_shared_api(request.json or {})
    from backend.challenges import ensure_challenges_schema, generate_questions_with_ai, is_admin_user

    ensure_challenges_schema()
    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    if not user_id or not is_admin_user(user_id):
        return jsonify({"success": False, "error": "فقط ادمین"}), 403
    topic = str(data.get("topic") or "").strip()
    if not topic:
        return jsonify({"success": False, "error": "موضوع سوال الزامی است"}), 400
    try:
        questions = generate_questions_with_ai(
            topic,
            max(1, min(10, _safe_int(data.get("count"), 3))),
            kind=(data.get("kind") or "daily").strip().lower(),
            grade=(data.get("grade") or "هشتم").strip(),
            level=(data.get("level") or "medium").strip().lower(),
        )
        return jsonify({"success": True, "questions": questions, "level": data.get("level") or "medium"})
    except ValueError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400


@app.route("/api/challenges/create", methods=["POST"])
def challenges_create_route():
    if _uses_remote_shared_data():
        return _proxy_remote_shared_api(request.json or {})
    from backend.challenges import create_challenge, ensure_challenges_schema, format_multi_questions, is_admin_user

    ensure_challenges_schema()
    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    if not user_id or not is_admin_user(user_id):
        return jsonify({"success": False, "error": "فقط ادمین می‌تواند چالش بسازد"}), 403
    kind = str(data.get("kind") or "").strip().lower()
    raw_levels = data.get("levels")
    if isinstance(raw_levels, list) and raw_levels:
        try:
            ch = create_challenge(
                kind,
                "",
                question_image=data.get("question_image"),
                levels=raw_levels,
            )
            return jsonify({"success": True, "challenge": ch})
        except ValueError as exc:
            return jsonify({"success": False, "error": str(exc)}), 400
    raw_questions = data.get("questions")
    if isinstance(raw_questions, list) and raw_questions:
        cleaned = [str(q).strip() for q in raw_questions if str(q).strip()]
        if not cleaned:
            return jsonify({"success": False, "error": "حداقل یک سوال لازم است"}), 400
        question = format_multi_questions(cleaned) if len(cleaned) > 1 else cleaned[0]
        auto_title = (
            f"چالش {'روزانه' if kind == 'daily' else 'هفتگی'} ({len(cleaned)} سوال)"
            if len(cleaned) > 1 else None
        )
    else:
        question = (data.get("question_text") or "").strip()
        auto_title = None
    try:
        ch = create_challenge(
            kind,
            question,
            title=(data.get("title") or "").strip() or auto_title,
            question_image=data.get("question_image"),
            default_xp=max(0, min(200, _safe_int(data.get("default_xp"), 5))),
            default_points=max(0, min(500, _safe_int(data.get("default_points"), 10))),
        )
        return jsonify({"success": True, "challenge": ch})
    except ValueError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400


@app.route("/api/challenges/admin/list", methods=["GET"])
def challenges_admin_list_route():
    if _uses_remote_shared_data():
        return _proxy_remote_shared_api()
    from backend.challenges import ensure_challenges_schema, is_admin_user, list_admin_challenges

    ensure_challenges_schema()
    user_id = request.args.get("user_id", type=int)
    if not user_id or not is_admin_user(user_id):
        return jsonify({"success": False, "error": "فقط ادمین"}), 403
    return jsonify({"success": True, "challenges": list_admin_challenges(30)})


@app.route("/api/challenges/admin/update", methods=["POST"])
def challenges_admin_update_route():
    if _uses_remote_shared_data():
        return _proxy_remote_shared_api(request.json or {})
    from backend.challenges import ensure_challenges_schema, is_admin_user, update_challenge

    ensure_challenges_schema()
    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    challenge_id = _safe_int(data.get("challenge_id"), 0)
    if not user_id or not is_admin_user(user_id):
        return jsonify({"success": False, "error": "فقط ادمین"}), 403
    if not challenge_id:
        return jsonify({"success": False, "error": "شناسه چالش الزامی است"}), 400
    raw_levels = data.get("levels")
    try:
        kwargs = {
            "title": (data.get("title") or "").strip() or None,
            "clear_image": bool(data.get("clear_image")),
        }
        if data.get("question_image"):
            kwargs["question_image"] = data.get("question_image")
        if isinstance(raw_levels, list) and raw_levels:
            kwargs["levels"] = raw_levels
        ch = update_challenge(challenge_id, **kwargs)
        return jsonify({"success": True, "challenge": ch})
    except ValueError as exc:
        return jsonify({"success": False, "error": str(exc)}), 400


@app.route("/api/challenges/admin/deactivate", methods=["POST"])
def challenges_admin_deactivate_route():
    if _uses_remote_shared_data():
        return _proxy_remote_shared_api(request.json or {})
    from backend.challenges import deactivate_challenge, deactivate_challenge_kind, ensure_challenges_schema, is_admin_user

    ensure_challenges_schema()
    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    if not user_id or not is_admin_user(user_id):
        return jsonify({"success": False, "error": "فقط ادمین"}), 403
    challenge_id = data.get("challenge_id")
    kind = str(data.get("kind") or "").strip().lower()
    if challenge_id:
        ok, msg = deactivate_challenge(_safe_int(challenge_id, 0))
    elif kind in ("daily", "weekly"):
        ok, msg = deactivate_challenge_kind(kind)
    else:
        return jsonify({"success": False, "error": "challenge_id یا kind لازم است"}), 400
    return jsonify({"success": ok, "message": msg})


@app.route("/api/challenges/admin/delete", methods=["POST"])
def challenges_admin_delete_route():
    if _uses_remote_shared_data():
        return _proxy_remote_shared_api(request.json or {})
    from backend.challenges import delete_challenge, ensure_challenges_schema, is_admin_user

    ensure_challenges_schema()
    data = request.json or {}
    user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
    challenge_id = _safe_int(data.get("challenge_id"), 0)
    if not user_id or not is_admin_user(user_id):
        return jsonify({"success": False, "error": "فقط ادمین"}), 403
    if not challenge_id:
        return jsonify({"success": False, "error": "شناسه چالش الزامی است"}), 400
    ok, msg = delete_challenge(challenge_id)
    return jsonify({"success": ok, "message": msg})


@app.route("/api/admin/users", methods=["GET"])
def admin_users_list_route():
    from backend.admin_panel import list_admin_users, admin_overview_extra
    from backend.chat_access import ensure_access_schema
    from backend.challenges import ensure_challenges_schema, is_admin_user

    try:
        ensure_access_schema()
        ensure_challenges_schema()
        user_id = current_user_id()
        if not user_id or not is_admin_user(user_id):
            return jsonify({"success": False, "error": "فقط ادمین"}), 403
        return jsonify({
            "success": True,
            "users": list_admin_users(),
            **admin_overview_extra(),
        })
    except Exception:
        app.logger.exception("admin/users list failed")
        return jsonify({"success": False, "error": "خطا در بارگذاری کاربران"}), 500


@app.route("/api/admin/users/action", methods=["POST"])
def admin_users_action_route():
    from backend.admin_panel import admin_user_action
    from backend.chat_access import ensure_access_schema
    from backend.challenges import ensure_challenges_schema, is_admin_user

    try:
        ensure_access_schema()
        ensure_challenges_schema()
        data = request.json or {}
        user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
        if not user_id or not is_admin_user(user_id):
            return jsonify({"success": False, "error": "فقط ادمین"}), 403
        action = str(data.get("action") or "").strip().lower()
        target = data.get("target") or data.get("identifier") or ""
        limit_window = _safe_int(data.get("limit_window") or data.get("window"), 0)
        limit_daily = _safe_int(data.get("limit_daily") or data.get("daily"), 0)
        limit_image = _safe_int(data.get("limit_image") or data.get("image"), 0)
        if action in ("chat_on", "chat_off"):
            ok, msg = admin_user_action(action, "global")
        else:
            if not str(target).strip():
                return jsonify({"success": False, "error": "شناسه کاربر هدف الزامی است"}), 400
            ok, msg = admin_user_action(
                action,
                str(target),
                limit_window=limit_window,
                limit_daily=limit_daily,
                limit_image=limit_image,
            )
        if not ok:
            app.logger.warning(
                "admin/users/action failed action=%s target=%s msg=%s",
                action,
                target,
                msg,
            )
        return jsonify({"success": ok, "message": msg})
    except Exception:
        app.logger.exception("admin/users/action failed")
        return jsonify({"success": False, "error": "خطا در انجام عملیات مدیریت"}), 500


# ─── تنظیمات هوش مصنوعی — پنل ادمین (راند ۱۷) ───────────────────────────
# ادمین فقط «کلید API» را عوض می‌کند؛ base URL و مدل ثابت‌اند (Google AI Studio).
# تغییر کلید در app_settings ذخیره می‌شود و چون همهٔ کاربران از همین
# سرور چت می‌کنند، بلافاصله برای «تمامی کاربران» اعمال می‌شود.

@app.route("/api/admin/ai-config", methods=["GET"])
def admin_ai_config_get():
    from backend.ai_settings import (
        get_admin_api_key,
        get_admin_key_updated_at,
        get_all_provider_configs,
        mask_key,
    )
    from backend.challenges import is_admin_user
    from backend.chat_ai import get_chat_config

    try:
        user_id = current_user_id()
        if not user_id or not is_admin_user(user_id):
            return jsonify({"success": False, "error": "فقط ادمین"}), 403
        all_cfg = get_all_provider_configs()
        active_cfg = get_chat_config()
        custom = get_admin_api_key()
        source = active_cfg.get("key_source") or "none"
        return jsonify({
            "success": True,
            # راند ۶۰: فقط گوگل
            "platform": active_cfg.get("provider_label") or "Google AI Studio (Gemini)",
            "provider": "google_ai_studio",
            "active_provider": all_cfg["active_provider"],
            "providers": all_cfg["providers"],
            "api_base": active_cfg.get("api_base") or "",
            "model": active_cfg.get("model") or "",
            "base_model_editable": True,
            "has_custom_key": bool(custom),
            "key_source": source,
            "masked_key": mask_key(active_cfg.get("api_key") or ""),
            # راند ۶۰: لیست کلیدهای چرخش گوگل (ماسک‌شده)
            "google_keys": all_cfg.get("google_keys") or [],
            "updated_at": get_admin_key_updated_at() or None,
        })
    except Exception:
        app.logger.exception("admin/ai-config get failed")
        return jsonify({"success": False, "error": "خطا در خواندن تنظیمات هوش مصنوعی"}), 500


@app.route("/api/admin/ai-config", methods=["POST"])
def admin_ai_config_set():
    from backend.ai_settings import (
        PROVIDERS,
        add_google_key,
        clear_provider_key,
        get_active_provider,
        get_admin_key_updated_at,
        get_all_provider_configs,
        get_google_keys_masked,
        get_provider_key,
        get_provider_model,
        mask_key,
        normalize_provider,
        remove_google_key,
        set_active_provider,
        set_provider_key,
        set_provider_model,
    )
    from backend.challenges import is_admin_user
    from backend.chat_ai import test_api_key

    try:
        data = request.json or {}
        user_id = current_user_id() or _safe_int(data.get("user_id"), 0)
        if not user_id or not is_admin_user(user_id):
            return jsonify({"success": False, "error": "فقط ادمین"}), 403
        action = (data.get("action") or "set").strip().lower()
        # راند ۶۰: normalize_provider همه را به google_ai_studio می‌برد
        provider = normalize_provider(data.get("provider") or get_active_provider())
        model = str(data.get("model") or "").strip()

        if action == "reset":
            clear_provider_key(provider)
            # لیست چرخش هم پاک شود
            from backend.ai_settings import _save_google_keys
            _save_google_keys([])
            return jsonify({
                "success": True,
                "message": "همهٔ کلیدهای گوگل پاک شدند.",
                "has_custom_key": False,
                "masked_key": "",
                "active_provider": get_active_provider(),
                "providers": get_all_provider_configs()["providers"],
                "google_keys": [],
                "updated_at": get_admin_key_updated_at() or None,
            })

        # راند ۶۰: افزودن کلید گوگل به لیست چرخش
        if action == "add_key":
            api_key = str(data.get("api_key") or "").strip()
            if len(api_key) < 8:
                return jsonify({"success": False, "error": "کلید API کوتاه‌تر از حد معمول است"}), 400
            ok, msg = test_api_key(api_key, model=model or None)
            # test_api_key فقط کلیدِ قطعاً نامعتبر (401) را رد می‌کند؛
            # خطای مسیر (403/timeout) با پیام هشدار ذخیره می‌شود.
            if not ok:
                return jsonify({"success": False, "error": msg, "validated": False}), 400
            try:
                keys = add_google_key(api_key)
            except ValueError as ve:
                return jsonify({"success": False, "error": str(ve)}), 400
            app.logger.info("admin user %s added google key #%d", user_id, len(keys))
            return jsonify({
                "success": True,
                "message": msg,
                "validated": True,
                "has_custom_key": bool(get_provider_key("google_ai_studio")),
                "masked_key": mask_key(get_provider_key("google_ai_studio")),
                "google_keys": get_google_keys_masked(),
                "active_provider": get_active_provider(),
                "model": get_provider_model("google_ai_studio"),
                "providers": get_all_provider_configs()["providers"],
                "updated_at": get_admin_key_updated_at() or None,
            })

        # راند ۶۰: حذف یک کلید از لیست چرخش (با ماسک یا مقدار کامل)
        if action == "remove_key":
            key_ref = str(data.get("api_key") or data.get("masked_key") or "").strip()
            remaining = remove_google_key(key_ref)
            return jsonify({
                "success": True,
                "message": f"کلید حذف شد؛ {len(remaining)} کلید باقی است.",
                "google_keys": get_google_keys_masked(),
                "has_custom_key": bool(get_provider_key("google_ai_studio")),
                "masked_key": mask_key(get_provider_key("google_ai_studio")),
                "active_provider": get_active_provider(),
                "providers": get_all_provider_configs()["providers"],
                "updated_at": get_admin_key_updated_at() or None,
            })

        if action == "switch":
            set_active_provider(provider)
            if model:
                set_provider_model(provider, model)
            return jsonify({
                "success": True,
                "message": f"مدل به {get_provider_model(provider)} تغییر یافت ✅",
                "active_provider": provider,
                "model": get_provider_model(provider),
                "providers": get_all_provider_configs()["providers"],
                "google_keys": get_google_keys_masked(),
                "updated_at": get_admin_key_updated_at() or None,
            })

        api_key = str(data.get("api_key") or "").strip()
        target_model = model or get_provider_model(provider)
        if api_key:
            if len(api_key) < 8:
                return jsonify({"success": False, "error": "کلید API کوتاه‌تر از حد معمول است"}), 400
            # اعتبارسنجیِ زنده قبل از ذخیره — فقط 401 قطعی رد می‌شود (راند ۶۰)
            if not data.get("skip_test"):
                ok, msg = test_api_key(api_key, provider=provider, model=target_model)
                if not ok:
                    return jsonify({"success": False, "error": msg, "validated": False}), 400
            set_provider_key(provider, api_key)
            # راند ۶۰: کلید اصلی عوض شد — در لیست چرخش هم همان کلید اول شود
            from backend.ai_settings import get_google_keys, _save_google_keys
            keys = get_google_keys()
            if api_key in keys and keys[0] != api_key:
                keys.remove(api_key)
                keys.insert(0, api_key)
                _save_google_keys(keys)
        else:
            existing = get_provider_key(provider)
            if not existing:
                return jsonify({"success": False, "error": "کلید API الزامی است"}), 400

        set_active_provider(provider)
        if model:
            set_provider_model(provider, model)
        app.logger.info("admin user %s updated AI config provider=%s model=%s", user_id, provider, target_model)
        return jsonify({
            "success": True,
            "message": f"تنظیمات {PROVIDERS[provider]['label']} تأیید و برای همهٔ کاربران اعمال شد ✅",
            "validated": bool(api_key),
            "active_provider": provider,
            "model": get_provider_model(provider),
            "has_custom_key": bool(get_provider_key(provider)),
            "masked_key": mask_key(api_key) if api_key else mask_key(get_provider_key(provider)),
            "providers": get_all_provider_configs()["providers"],
            "google_keys": get_google_keys_masked(),
            "updated_at": get_admin_key_updated_at() or None,
        })
    except Exception:
        app.logger.exception("admin/ai-config set failed")
        return jsonify({"success": False, "error": "خطا در ذخیرهٔ تنظیمات AI"}), 500


# ─── راند ۲۱: پنل ادمین کامل و امن (هویت فقط از نشست سرور) ──────────────

def _admin_panel_guard():
    """محافظ مسیرهای پنل ادمین.

    * هویت از نشست HttpOnly (g.user_id) — هرگز از پارامتر کلاینت
    * نقش از دیتابیس (role یا نام ادمین اصلی)
    * کاربر مسدودشده حتی اگر ادمین باشد رد می‌شود
    * تلاش ناموفق ثبت می‌شود (audit:denied)
    """
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "ابتدا وارد حساب شوید.", "auth_required": True}), 401
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT username, role, access_blocked FROM users WHERE id = %s", (uid,)
        ).fetchone()
    finally:
        conn.close()
    if not row:
        return jsonify({"success": False, "error": "کاربر یافت نشد"}), 401
    try:
        blocked = bool(row.get("access_blocked"))
    except (KeyError, IndexError):
        blocked = False
    if blocked:
        return jsonify({"success": False, "error": "دسترسی این حساب مسدود شده است."}), 403
    role_ok = False
    try:
        role_ok = str(row.get("role") or "").strip().lower() == "admin"
    except (KeyError, IndexError):
        role_ok = False
    if not role_ok and str(row.get("username") or "").lower() == _primary_admin_name():
        role_ok = True
    if not role_ok:
        try:
            from backend.admin_security import log_activity

            log_activity(uid, "audit:denied", detail="تلاش دسترسی به پنل ادمین", ip=request.remote_addr or "")
        except Exception:
            pass
        return jsonify({"success": False, "error": "فقط ادمین به این پنل دسترسی دارد."}), 403
    return None


@app.route("/api/admin/panel/overview", methods=["GET"])
def admin_panel_overview_route():
    guard = _admin_panel_guard()
    if guard:
        return guard
    try:
        from backend.admin_panel import admin_overview_stats

        return jsonify({"success": True, **admin_overview_stats()})
    except Exception:
        app.logger.exception("admin/panel/overview failed")
        return jsonify({"success": False, "error": "خطا در آمار داشبورد"}), 500


@app.route("/api/admin/panel/health", methods=["GET"])
def admin_panel_health_route():
    guard = _admin_panel_guard()
    if guard:
        return guard
    try:
        from backend.health_monitor import (
            check_ai_chat,
            check_ai_chat_config,
            check_database,
            check_proxy,
            check_tts,
            get_health_snapshot,
        )

        if request.args.get("deep") == "1":
            check_database(try_repair=True)
            check_proxy()
            check_ai_chat(try_repair=False)
            check_tts(probe_live=True)
        elif request.args.get("live") == "1":
            check_database(try_repair=False)
            check_proxy()
            check_ai_chat_config()
            check_tts(probe_live=False)
        return jsonify({"success": True, **get_health_snapshot()})
    except Exception:
        app.logger.exception("admin/panel/health failed")
        return jsonify({"success": False, "error": "خطا در بررسی سلامت سرویس‌ها"}), 500


@app.route("/api/admin/panel/health/repair", methods=["POST"])
def admin_panel_health_repair_route():
    guard = _admin_panel_guard()
    if guard:
        return guard
    try:
        from backend.health_monitor import repair_all

        return jsonify(repair_all())
    except Exception:
        app.logger.exception("admin/panel/health/repair failed")
        return jsonify({"success": False, "error": "خطا در ترمیم خودکار"}), 500


@app.route("/api/admin/panel/users", methods=["GET"])
def admin_panel_users_route():
    guard = _admin_panel_guard()
    if guard:
        return guard
    try:
        from backend.admin_panel import list_admin_users_rich

        q = request.args.get("q", "")
        role = request.args.get("role", "")
        status = request.args.get("status", "")
        users = list_admin_users_rich(q=q, role=role, status=status)
        return jsonify({"success": True, "users": users, "count": len(users)})
    except Exception:
        app.logger.exception("admin/panel/users failed")
        return jsonify({"success": False, "error": "خطا در بارگذاری کاربران"}), 500


@app.route("/api/admin/panel/users/<int:uid>", methods=["GET"])
def admin_panel_user_detail_route(uid):
    guard = _admin_panel_guard()
    if guard:
        return guard
    try:
        from backend.admin_panel import admin_user_detail

        detail = admin_user_detail(uid, current_user_id())
        if not detail:
            return jsonify({"success": False, "error": "کاربر یافت نشد"}), 404
        return jsonify({"success": True, "user": detail})
    except Exception:
        app.logger.exception("admin/panel/user detail failed")
        return jsonify({"success": False, "error": "خطا در بارگذاری جزئیات کاربر"}), 500


@app.route("/api/admin/panel/users/<int:uid>/action", methods=["POST"])
def admin_panel_user_action_route(uid):
    guard = _admin_panel_guard()
    if guard:
        return guard
    try:
        from backend.admin_panel import admin_panel_action

        data = request.json or {}
        ok, msg = admin_panel_action(
            current_user_id(),
            uid,
            str(data.get("action") or ""),
            new_password=str(data.get("new_password") or ""),
            grade=str(data.get("grade") or ""),
            limit_window=_safe_int(data.get("limit_window"), 0),
            limit_daily=_safe_int(data.get("limit_daily"), 0),
            limit_image=_safe_int(data.get("limit_image"), 0),
            ip=request.remote_addr or "",
        )
        return jsonify({"success": ok, "message": msg}), (200 if ok else 400)
    except Exception:
        app.logger.exception("admin/panel/user action failed")
        return jsonify({"success": False, "error": "خطا در انجام عملیات"}), 500


@app.route("/api/admin/panel/users/bulk-action", methods=["POST"])
def admin_panel_users_bulk_action_route():
    guard = _admin_panel_guard()
    if guard:
        return guard
    try:
        from backend.admin_panel import admin_panel_action

        data = request.json or {}
        action = str(data.get("action") or "").strip()
        if action not in ("delete", "block", "unblock", "chat_block", "chat_unblock", "force_logout"):
            return jsonify({"success": False, "error": "عملیات گروهی نامعتبر است"}), 400
        raw_ids = data.get("user_ids") or []
        uids = []
        for x in raw_ids[:200]:
            try:
                v = int(x)
                if v > 0 and v not in uids:
                    uids.append(v)
            except (TypeError, ValueError):
                continue
        if not uids:
            return jsonify({"success": False, "error": "هیچ کاربری انتخاب نشده است"}), 400

        admin_uid = current_user_id()
        done_cnt = 0
        fail_cnt = 0
        last_err = ""
        for uid in uids:
            ok, msg = admin_panel_action(admin_uid, uid, action, ip=request.remote_addr or "")
            if ok:
                done_cnt += 1
            else:
                fail_cnt += 1
                last_err = msg
        return jsonify({
            "success": done_cnt > 0,
            "done": done_cnt,
            "failed": fail_cnt,
            "message": f"عملیات روی {done_cnt} کاربر انجام شد" + (f" ({fail_cnt} مورد ناموفق: {last_err})" if fail_cnt else " ✅"),
        }), (200 if done_cnt > 0 else 400)
    except Exception:
        app.logger.exception("admin/panel/users bulk-action failed")
        return jsonify({"success": False, "error": "خطا در اجرای عملیات گروهی"}), 500


# ─── راند ۲۱: پیشنهادهای اختصاصی حالت معلم با AI ────────────────────────

@app.route("/api/teacher/suggest", methods=["GET"])
def teacher_suggest_route():
    """پیشنهادهای شخصی‌سازی‌شدهٔ معلم برای پنل‌های حل‌گر/یادگیری/اثبات‌ها."""
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "ابتدا وارد حساب شوید.", "auth_required": True}), 401
    try:
        from backend.teacher_suggest import build_suggestions

        page = request.args.get("page", "solver")
        topic = request.args.get("topic", "")
        data = build_suggestions(uid, page=page, topic=topic)
        return jsonify({"success": True, **data})
    except Exception:
        app.logger.exception("teacher/suggest failed")
        return jsonify({"success": False, "error": "خطا در ساخت پیشنهادها"}), 500


@app.route("/api/teacher/plan", methods=["POST"])
def teacher_plan_route():
    """راند ۲۸: لایهٔ AIِ «حالت معلم» — جلسهٔ سقراطی طبق عملکرد واقعی کاربر."""
    uid = current_user_id()
    if not uid:
        return jsonify({"success": False, "error": "ابتدا وارد حساب شوید.", "auth_required": True}), 401
    try:
        data = request.json or {}
        title = str(data.get("title") or "")[:120]
        ch_title = str(data.get("ch_title") or "")[:80]
        step_headers = [str(h)[:80] for h in (data.get("steps") or [])[:8] if str(h).strip()]
        if not title:
            return jsonify({"success": False, "error": "عنوان اثبات الزامی است"}), 400
        from backend.teacher_plan import build_ai_teacher_plan
        plan = build_ai_teacher_plan(uid, title, ch_title, step_headers)
        if not plan:
            return jsonify({"success": False, "source": "none", "error": "لایهٔ AI در دسترس نیست"}), 200
        return jsonify({"success": True, **plan})
    except Exception:
        app.logger.exception("teacher/plan failed")
        return jsonify({"success": False, "error": "خطا در طراحی جلسهٔ معلم"}), 500


@app.route("/api/admin/panel/activity", methods=["GET"])
def admin_panel_activity_route():
    guard = _admin_panel_guard()
    if guard:
        return guard
    try:
        from backend.admin_panel import admin_activity_feed, admin_audit_feed

        limit = max(1, min(_safe_int(request.args.get("limit"), 120), 300))
        kind = request.args.get("kind", "all")
        if kind == "audit":
            items = admin_audit_feed(limit=limit)
        else:
            user_id = request.args.get("user_id", type=int)
            items = admin_activity_feed(limit=limit, user_id=user_id)
        return jsonify({"success": True, "items": items})
    except Exception:
        app.logger.exception("admin/panel/activity failed")
        return jsonify({"success": False, "error": "خطا در بارگذاری فعالیت‌ها"}), 500


# ─── چت بات ───────────────────────────────────────────────

@app.route("/api/chat/status", methods=["GET"])
def chat_status():
    from backend.chat_ai import get_ai_status
    from backend.chat_image_limits import ensure_chat_image_schema, get_image_usage
    from backend.chat_limits import get_chat_usage_for_user

    ensure_chat_image_schema()
    user_id = current_user_id() or request.args.get("user_id", type=int)
    if not user_id or user_id <= 0:
        return jsonify({"success": True, "configured": False, "model": ""})
    allowed, block_reason = is_chat_allowed(user_id)

    # راند ۱۱: وضعیت قفل ضدتقلب آزمون
    from backend.exam_lock import is_exam_active
    exam_active = is_exam_active(user_id)

    device_id = resolve_device_fingerprint(device_id=request.args.get("device_id"))
    usage = get_chat_usage_for_user(user_id, device_id)
    image_usage = get_image_usage(user_id, device_id)
    return jsonify({
        "success": True,
        **get_ai_status(),
        "chat_allowed": allowed,
        "chat_block_reason": block_reason or "",
        "exam_active": exam_active,
        "chat_globally_enabled": get_global_chat_enabled(),
        "chat_usage": usage,
        "image_usage": image_usage,
    })


def _chat_device_id_from_request(*, json_body: dict | None = None) -> str:
    body = json_body if json_body is not None else (request.json or {})
    return resolve_device_fingerprint(
        body.get("device") if isinstance(body.get("device"), dict) else None,
        body.get("device_id") or request.args.get("device_id"),
    )


@app.route("/api/chat/conversations", methods=["GET"])
def chat_conversations_list():
    try:
        user_id = current_user_id() or request.args.get("user_id", type=int)
        if not user_id:
            return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
        device_id = resolve_device_fingerprint(device_id=request.args.get("device_id"))
        return jsonify({
            "success": True,
            "conversations": _chat().list_conversations(user_id, device_id),
        })
    except Exception as exc:
        logging.exception("Failed to list conversations")
        return jsonify({"success": False, "error": "خطا در بارگذاری گفتگوها"}), 500


@app.route("/api/chat/conversations", methods=["POST"])
def chat_conversations_create():
    try:
        payload = request.get_json(silent=True) or {}
        if not isinstance(payload, dict):
            return jsonify({"success": False, "error": "Payload نامعتبر است"}), 400
        user_id = current_user_id() or _safe_int(payload.get("user_id"), 0)
        if not user_id:
            return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
        title = str(payload.get("title") or "").strip() or None
        device_id = _chat_device_id_from_request(json_body=payload)
        conv = _chat().create_conversation(user_id, title, device_id)
        return jsonify({"success": True, "conversation": conv})
    except ValueError:
        return jsonify({"success": False, "error": "شناسه کاربر نامعتبر است"}), 400
    except Exception as exc:
        logging.exception("Failed to create conversation")
        return jsonify({"success": False, "error": "خطا در ایجاد گفتگو"}), 500


@app.route("/api/chat/conversations/<int:conversation_id>", methods=["DELETE"])
def chat_conversations_delete(conversation_id):
    try:
        user_id = current_user_id() or request.args.get("user_id", type=int)
        if not user_id:
            return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
        device_id = resolve_device_fingerprint(device_id=request.args.get("device_id"))
        if not _chat().delete_conversation(user_id, conversation_id, device_id):
            return jsonify({"success": False, "error": "گفتگو یافت نشد"}), 404
        return jsonify({"success": True})
    except Exception as exc:
        logging.exception("Failed to delete conversation")
        return jsonify({"success": False, "error": "خطا در حذف گفتگو"}), 500


@app.route("/api/chat/conversations/<int:conversation_id>", methods=["PATCH"])
def chat_conversations_update(conversation_id):
    try:
        payload = request.get_json(silent=True) or {}
        if not isinstance(payload, dict):
            return jsonify({"success": False, "error": "Payload نامعتبر است"}), 400
        user_id = current_user_id() or _safe_int(payload.get("user_id"), 0)
        title = str(payload.get("title") or "").strip()
        if not user_id:
            return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
        if not title:
            return jsonify({"success": False, "error": "عنوان گفتگو خالی است"}), 400
        device_id = _chat_device_id_from_request(json_body=payload)
        conv = _chat().update_conversation(user_id, conversation_id, title, device_id)
        if not conv:
            return jsonify({"success": False, "error": "گفتگو یافت نشد"}), 404
        return jsonify({"success": True, "conversation": conv})
    except ValueError:
        return jsonify({"success": False, "error": "شناسه کاربر نامعتبر است"}), 400
    except Exception as exc:
        logging.exception("Failed to update conversation")
        return jsonify({"success": False, "error": "خطا در به‌روزرسانی گفتگو"}), 500


@app.route("/api/chat/conversations/<int:conversation_id>/messages/<int:message_id>", methods=["PATCH"])
def chat_messages_update(conversation_id, message_id):
    try:
        payload = request.get_json(silent=True) or {}
        if not isinstance(payload, dict):
            return jsonify({"success": False, "error": "Payload نامعتبر است"}), 400
        user_id = current_user_id() or _safe_int(payload.get("user_id"), 0)
        content = str(payload.get("content") or "").strip()
        if len(content) > 1500:
            return jsonify({"success": False, "error": "حداکثر طول هر پیام چت ۱۵۰۰ کاراکتر است."}), 400
        if not user_id:
            return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
        if not content:
            return jsonify({"success": False, "error": "متن پیام خالی است"}), 400
        msg = _chat().update_message(user_id, message_id, content)
        if not msg or msg["conversation_id"] != conversation_id:
            return jsonify({"success": False, "error": "پیام یافت نشد"}), 404
        return jsonify({"success": True, "message": msg})
    except ValueError:
        return jsonify({"success": False, "error": "شناسه کاربر نامعتبر است"}), 400
    except Exception as exc:
        logging.exception("Failed to update message")
        return jsonify({"success": False, "error": "خطا در به‌روزرسانی پیام"}), 500


@app.route("/api/chat/conversations/<int:conversation_id>/messages", methods=["GET"])
def chat_messages_list(conversation_id):
    try:
        user_id = current_user_id() or request.args.get("user_id", type=int)
        if not user_id:
            return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
        device_id = resolve_device_fingerprint(device_id=request.args.get("device_id"))
        messages = _chat().get_messages(user_id, conversation_id, device_id)
        if messages is None:
            return jsonify({"success": False, "error": "گفتگو یافت نشد"}), 404
        return jsonify({"success": True, "messages": messages})
    except Exception as exc:
        logging.exception("Failed to list messages")
        return jsonify({"success": False, "error": "خطا در بارگذاری پیام‌ها"}), 500


@app.route("/api/chat/conversations/<int:conversation_id>/messages", methods=["POST"])
def chat_messages_send(conversation_id):
    try:
        payload = request.get_json(silent=True) or {}
        try:
            logging.getLogger('app.chat').info('chat_messages_send called conv=%s from=%s payload_keys=%s', conversation_id, request.remote_addr, list(payload.keys()) if isinstance(payload, dict) else None)
        except Exception:
            pass
        if not isinstance(payload, dict):
            return jsonify({"success": False, "error": "Payload نامعتبر است"}), 400
        user_id = current_user_id() or _safe_int(payload.get("user_id"), 0)
        content = str(payload.get("content") or "").strip()
        if len(content) > 1500:
            return jsonify({"success": False, "error": "حداکثر طول هر پیام چت ۱۵۰۰ کاراکتر است."}), 400
        attachment = payload.get("attachment")
        # راند ۱۸: پیوستِ فایل متنی (txt/md/csv/json/py/...) — متنِ فایل در پرامپت
        file_name = (str(payload.get("file_name") or "")[:120]).strip()
        file_text = str(payload.get("file_text") or "")
        if len(file_text) > 16000:
            file_text = file_text[:16000] + "\n… (ادامهٔ فایل برای صرفه‌جویی حذف شد)"
        # راند ۱۱: موقعیت فعلی کاربر در برنامه (برای پاسخ متناسب با صفحه)
        page_context = str(payload.get("page_context") or "").strip() or None
        if not user_id:
            return jsonify({"success": False, "error": "شناسه کاربر الزامی است"}), 400
        if not content and not attachment and not file_text:
            return jsonify({"success": False, "error": "متن یا فایل پیوست الزامی است"}), 400
        # راند ۱۲: حالت آزمون — به‌جای قطعِ کامل چت، سوال‌های درسی در سطح
        # پیامِ سیستم رد می‌شوند و فقط سوال‌های ساختاری جواب می‌گیرند.
        # قفل سروری (exam_lock) همیشه اولویت دارد؛ پرچم کلاینت مکمل است.
        from backend.exam_lock import is_exam_active
        exam_mode = bool(is_exam_active(user_id) or payload.get("exam_mode"))
        device_id = _chat_device_id_from_request(json_body=payload)
        result = _chat().send_message(
            user_id, conversation_id, content, device_id, attachment=attachment,
            page_context=page_context, exam_mode=exam_mode,
            file_name=file_name, file_text=file_text,
        )
        if not result:
            return jsonify({"success": False, "error": "گفتگو یافت نشد"}), 404
        if result.get("blocked"):
            code = 429 if result.get("rate_limited") else 403
            return jsonify({
                "success": False,
                "error": result.get("error") or "دسترسی چت بات قطع شده است",
                "chat_blocked": True,
                "rate_limited": bool(result.get("rate_limited")),
            }), code
        return jsonify({"success": True, **result})
    except ValueError:
        return jsonify({"success": False, "error": "شناسه کاربر نامعتبر است"}), 400
    except Exception as exc:
        logging.exception("Failed to send message")
        return jsonify({"success": False, "error": "خطا در ارسال پیام"}), 500
if __name__ == "__main__":
    app.run(host=os.getenv("HOST", "127.0.0.1"), port=int(os.getenv("PORT", "5000")))

