from flask import Blueprint, jsonify
from backend.database import get_db
from backend.startup import is_ready, is_db_ready, get_phase, get_error
import logging

logger = logging.getLogger('app.health')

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


@health_bp.route("/health")
@health_bp.route("/api/health")
def health():
    logger.info('/api/health called — phase=%s ready=%s', get_phase(), is_ready())
    status = {
        "status": "ok",
        "ready": is_ready(),
        "db_ready": is_db_ready(),
        "phase": get_phase(),
        "error": bool(get_error()),
        "database": _db_status(),
    }
    if status["database"]["status"] != "ok":
        status["status"] = "error"
        return jsonify(status), 503
    return jsonify(status)


@health_bp.route("/api/db-health")
def db_health():
    logger.info('/api/db-health called')
    db_status = _db_status()
    if db_status["status"] != "ok":
        return jsonify({"status": "error", "database": db_status}), 503
    return jsonify({"status": "ok", "database": db_status})


@health_bp.route("/healthz")
def healthz():
    logger.info('/healthz called')
    db = _db_status()
    ok = db.get('status') == 'ok'
    return jsonify({
        "status": "ok" if ok else "error",
        "database": True if ok else False,
        "startup_complete": is_ready(),
    }), (200 if ok else 503)
