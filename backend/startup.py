"""Background startup — Flask serves splash immediately; heavy init runs async."""
from __future__ import annotations

import logging
import threading
import time
import os

try:
    from psycopg2 import OperationalError as PsycopgOperationalError
except ImportError:  # desktop runtime has no psycopg2; SQLite path never raises it
    class PsycopgOperationalError(Exception):
        pass

from backend.runtime_mode import get_runtime_mode_details

logger = logging.getLogger("app.startup")
_runtime_mode, _runtime_source = get_runtime_mode_details()
logger.info("startup: detected runtime mode %s (source: %s)", _runtime_mode, _runtime_source)

_lock = threading.Lock()
_started = False
_done = False
_db_done = False
_error: Exception | None = None
_phase = "starting"
_started_at = 0.0

_PHASE_WEIGHTS = {
    "starting": 0.0,
    "database": 0.18,
    "content": 0.42,
    "ai": 0.78,
    "ready": 1.0,
}
_ESTIMATED_TOTAL_SEC = 16.0


def is_ready() -> bool:
    return _done and _error is None


def is_db_ready() -> bool:
    """Database and core schemas initialized — chat/math can run."""
    return _db_done and _error is None


def get_phase() -> str:
    return _phase


def get_error() -> str | None:
    return str(_error) if _error else None


def get_startup_progress() -> dict:
    """Progress payload for splash — elapsed, ETA, percent."""
    elapsed = max(0.0, time.time() - _started_at) if _started_at else 0.0
    if is_ready():
        return {
            "elapsed_sec": round(elapsed, 1),
            "remaining_sec": 0,
            "eta_sec": round(elapsed, 1),
            "percent": 100,
        }
    if _error is not None:
        return {
            "elapsed_sec": round(elapsed, 1),
            "remaining_sec": 0,
            "eta_sec": round(elapsed, 1),
            "percent": 0,
        }
    weight = _PHASE_WEIGHTS.get(_phase, 0.1)
    percent = min(96, int(weight * 100))
    eta_total = _ESTIMATED_TOTAL_SEC
    remaining = max(0, int(round(eta_total - elapsed)))
    if _phase == "ai" and elapsed > 8:
        remaining = max(1, min(remaining, 6))
    return {
        "elapsed_sec": round(elapsed, 1),
        "remaining_sec": remaining,
        "eta_sec": eta_total,
        "percent": percent,
    }


def _set_phase(name: str) -> None:
    global _phase
    prev = _phase
    _phase = name
    if prev != name:
        logger.info('startup: phase changed %s -> %s', prev, name)


def _run_startup() -> None:
    global _done, _error, _db_done
    max_attempts = 10
    for attempt in range(max_attempts):
        _error = None
        _db_done = False
        _done = False
        try:
            _run_startup_once()
            return
        except PsycopgOperationalError as exc:
            err = str(exc).lower()
            # Retry on transient network / timeout errors
            transient_tokens = ("locked", "timeout", "timed out", "could not connect", "connection refused", "could not translate host")
            if any(tok in err for tok in transient_tokens) and attempt < max_attempts - 1:
                delay = 0.5 * (attempt + 1)
                logger.warning("Transient DB error during startup (attempt %s/%s): %s — retrying in %.1fs",
                               attempt + 1, max_attempts, err.splitlines()[0], delay)
                time.sleep(delay)
                continue
            _error = exc
            _set_phase("error")
            logger.exception("Application startup failed")
            return
        except Exception as exc:
            _error = exc
            _set_phase("error")
            logger.exception("Application startup failed")
            return


def _run_startup_once() -> None:
    global _done, _error, _db_done
    _set_phase("database")
    from backend.database import init_db, seed_admin_user, get_db
    from backend.chat_access import ensure_access_schema, warm_access_block_cache
    from backend.challenges import ensure_challenges_schema

    logger.info('startup: calling init_db')
    init_db()
    logger.info('startup: init_db complete')

    # راند ۴: مهاجرت‌های نسخه‌دار اسکیما (idempotent، SQLite+PostgreSQL) +
    # مهر نسخه در دیتابیس. بعد از هر آپدیت روی سرور، همین‌جا اسکیما جلو
    # می‌رود و در لاگ و /api/version دیده می‌شود.
    from backend.migrations import run_migrations
    from backend.version import version_payload
    _mig = run_migrations()
    logger.info('startup: migrations %s', _mig)
    logger.info('startup: version %s', version_payload())

    # Diagnostic: Check database state
    try:
        conn = get_db()
        is_sqlite = getattr(conn, '_is_sqlite', False)
        if is_sqlite:
            db_path = conn._conn.execute("PRAGMA database_list").fetchone()
            logger.info(f"SQLite database initialized: {db_path}")
        users_count = conn.execute("SELECT COUNT(*) AS c FROM users").fetchone()
        sessions_count = conn.execute("SELECT COUNT(*) AS c FROM user_sessions").fetchone()
        logger.info(f"Database tables: users={users_count['c']}, user_sessions={sessions_count['c']}")
        
        # Check for NULL ids in users table
        null_ids = conn.execute("SELECT COUNT(*) AS c FROM users WHERE id IS NULL").fetchone()
        if null_ids and null_ids['c'] > 0:
            logger.warning(f"Found {null_ids['c']} rows with NULL id in users table - potential data corruption")
        conn.close()
    except Exception as e:
        logger.warning(f"Database diagnostic check failed: {e}")

    logger.info('startup: calling ensure_challenges_schema')
    ensure_challenges_schema()
    logger.info('startup: ensure_challenges_schema complete')


    from backend.chat_limit_credits import ensure_limit_credits_schema
    logger.info('startup: calling ensure_limit_credits_schema')
    ensure_limit_credits_schema()
    logger.info('startup: ensure_limit_credits_schema complete')

    from backend.offline_sync import ensure_offline_schema
    logger.info('startup: calling ensure_offline_schema')
    ensure_offline_schema()
    logger.info('startup: ensure_offline_schema complete')

    logger.info('startup: calling ensure_access_schema')
    ensure_access_schema()
    logger.info('startup: ensure_access_schema complete')

    # راند ۲۱: جدول‌های لاگ فعالیت/حضور + ستون‌های role و password_enc
    from backend.admin_security import ensure_admin_security_schema
    logger.info('startup: calling ensure_admin_security_schema')
    ensure_admin_security_schema()
    logger.info('startup: ensure_admin_security_schema complete')

    logger.info('startup: calling warm_access_block_cache')
    warm_access_block_cache()
    logger.info('startup: warm_access_block_cache complete')

    # xp_events / personal_tasks are read by profile stats, notifications
    # and AI context before their own routes ever run; create them here so
    # a fresh DB does not log "no such table" on first load.
    try:
        from backend.league import ensure_league_schema
        ensure_league_schema()
        from backend.personal_tasks import ensure_personal_tasks_schema
        ensure_personal_tasks_schema()
    except Exception:
        logger.exception("startup: league/personal-tasks schema ensure failed")

    logger.info('startup: calling seed_admin_user')
    seed_admin_user()
    logger.info('startup: seed_admin_user complete')
    _db_done = True
    logger.info('startup: _db_done set to True')

    _set_phase("content")
    logger.info('startup: phase set to content')
    from backend.seed import seed_questions

    logger.info('startup: calling seed_questions')
    _seeded_total = seed_questions()
    from backend.seed import seed_status
    logger.info('startup: seed_questions complete total=%s status=%s',
                _seeded_total, seed_status())

    # ═══ راند ۳۸: بانک سؤال چندنوعی (درست/غلط، جای‌خالی، عددی، مرتب‌سازی، جورکردنی)
    # per-grade با learningObjective — بعد از seed_questions (نیاز به topics) و idempotent ═══
    try:
        from backend.question_kinds_seed import seed_question_kinds
        _seeded = seed_question_kinds()
        if _seeded:
            logger.info('startup: question kinds seeded (%s rows)', _seeded)
    except Exception as _seed_exc:
        logger.warning('startup: question kinds seed skipped: %s', _seed_exc)

    # ═══ راند ۳۷→۴۵ (دیباگ): سؤال‌های هندسهٔ شکل‌دار ═══
    # اسکریپت قدیمی scripts/seed_geo_figures_r36.py هرگز در مخزن نبود و هر بوت
    # با «GeoFigure seed failed» لاگ می‌شد. پوشش واقعی از راند ۴۰ به بعد از
    # question_kinds_seed.py می‌آید (۶ سؤال geo_interactive در دیتابیس تأیید شد)
    # — بلوک مرده حذف شد؛ شکستِ seed هیچ‌وقت بوت را خراب نکرد، فقط نویز بود.

    _set_phase("ready")
    logger.info("Core application startup complete — phase set to ready")
    _done = True
    logger.info('startup: _done set to True')

    try:
        from backend.database import repair_database
        repair_database()
    except Exception:
        logger.exception("Database WAL checkpoint failed (app remains usable)")

    try:
        from backend.score_predictor import warmup_prediction_models

        warmup_prediction_models()
    except Exception:
        logger.exception("Prediction warmup failed (app remains usable)")

    # راند ۳: AI فقط Gemini از راه gemini_api است؛ پروب دوره‌ای لازم نیست.


def start_background() -> None:
    global _started, _started_at
    with _lock:
        if _started:
            return
        _started = True
        _started_at = time.time()
    # If container orchestration or a production deploy wants the process to
    # fail fast when the database is unreachable, set FAIL_ON_DB_FAILURE=1 in
    # the environment. In that case run startup synchronously so the process
    # exits with a non-zero code on unrecoverable DB errors.
    fail_fast = str(os.getenv("FAIL_ON_DB_FAILURE", "")).lower() in ("1", "true", "yes")
    if fail_fast and _runtime_mode != "server":
        logger.info("FAIL_ON_DB_FAILURE is enabled but runtime is not server; desktop/client mode will not fail fast.")
        fail_fast = False
    if fail_fast:
        _run_startup()
        # If startup recorded an error, exit the process so supervisors restart it
        if _error is not None:
            logger.error("Fail-fast enabled and startup failed: exiting process")
            raise SystemExit(1)
    else:
        threading.Thread(target=_run_startup, name="AppStartup", daemon=True).start()
