"""Shared pytest fixtures for Smart Math Academy.

CRITICAL ISOLATION RULE:
`backend.database` evaluates `LOCAL_SQLITE_PATH` and `DATABASE_URL` at import time,
and `backend.app` starts `backend.startup.start_background()` at import time.
Therefore, this conftest configures `APP_RUNTIME_MODE=desktop` and points
`LOCAL_SQLITE_PATH` to an ephemeral temporary directory BEFORE importing any
`backend.*` modules, guaranteeing `desktop/local.db` and `data/smartmath.db`
are never read or mutated during tests.
"""
from __future__ import annotations

import atexit
import os
import shutil
import sys
import tempfile
import threading
import time
import urllib.request
import uuid
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

# ── Step 1: Isolate environment BEFORE any backend import ─────────────────────
_TEST_TMP_DIR = Path(tempfile.mkdtemp(prefix="smartmath_pytest_"))
_TEST_DB_PATH = _TEST_TMP_DIR / "test_math.db"
_TEST_HASH_PATH = _TEST_TMP_DIR / ".questions_json.sha256"

os.environ["APP_RUNTIME_MODE"] = "desktop"
os.environ["RUNTIME_MODE"] = "desktop"
os.environ.pop("DATABASE_URL", None)
os.environ.pop("REMOTE_DATABASE_URL", None)
os.environ.pop("API_SERVER_URL", None)
os.environ["LOCAL_SQLITE_PATH"] = str(_TEST_DB_PATH)
# No default admin password exists anymore; tests provide their own.
os.environ["ADMIN_USERNAME"] = "admin"
os.environ["ADMIN_PASSWORD"] = "test-admin-pass-123"


def _cleanup_tmp_dir() -> None:
    shutil.rmtree(_TEST_TMP_DIR, ignore_errors=True)


atexit.register(_cleanup_tmp_dir)

# Reset runtime_mode cache if anything imported it early, then import DB & seed.
from backend import runtime_mode as _runtime_mode  # noqa: E402

_runtime_mode.reset_runtime_mode()

from backend import database as _db  # noqa: E402

# Double-check / enforce isolation on backend.database module attributes
_db.DATABASE_URL = None
_db.LOCAL_SQLITE_PATH = str(_TEST_DB_PATH)
_db.reset_pg_pools()

from backend import seed as _seed  # noqa: E402

_seed.QUESTIONS_HASH_PATH = str(_TEST_HASH_PATH)

# Now import Flask app (triggers start_background on the isolated temp DB)
from backend.app import app as _flask_app  # noqa: E402
from backend import startup as _startup  # noqa: E402


def _wait_for_startup(timeout: float = 45.0) -> None:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if _startup.is_ready():
            return
        err = _startup.get_error()
        if err:
            raise RuntimeError(f"App startup failed in test environment: {err}")
        time.sleep(0.05)
    raise TimeoutError(
        f"App startup did not complete within {timeout}s (phase={_startup.get_phase()})"
    )


_wait_for_startup()
_db.seed_admin_user()
_flask_app.config["TESTING"] = True


# ── Step 2: Verification & Fixtures ───────────────────────────────────────────

_IP_COUNTER = 10


def _next_test_ip() -> str:
    global _IP_COUNTER
    _IP_COUNTER += 1
    third = (_IP_COUNTER // 250) % 250
    fourth = (_IP_COUNTER % 250) + 1
    return f"10.20.{third}.{fourth}"


@pytest.fixture(scope="session", autouse=True)
def verify_isolated_database():
    """Ensure tests run strictly against the temporary SQLite file."""
    assert _db.DATABASE_URL is None, "DATABASE_URL must be None in tests"
    resolved = Path(_db.LOCAL_SQLITE_PATH).resolve()
    assert resolved == _TEST_DB_PATH.resolve()
    assert resolved != (REPO_ROOT / "desktop" / "local.db").resolve()
    assert resolved != (REPO_ROOT / "data" / "smartmath.db").resolve()
    yield


@pytest.fixture(scope="session")
def app():
    return _flask_app


@pytest.fixture()
def client(app):
    return app.test_client()


@pytest.fixture()
def create_user_client(app):
    """Factory creating an isolated authenticated student client via /register."""

    def _create(
        grade: str = "8",
        is_sampad: bool = False,
        fullname: str | None = None,
        username: str | None = None,
        password: str = "TestPass123!",
    ):
        c = app.test_client()
        ip = _next_test_ip()
        uname = username or f"usr_{uuid.uuid4().hex[:10]}"
        fname = fullname or f"دانش آموز {uname[-4:]}"
        resp = c.post(
            "/register",
            json={
                "fullname": fname,
                "username": uname,
                "password": password,
                "grade": grade,
                "is_sampad": is_sampad,
            },
            headers={"X-Forwarded-For": ip},
        )
        data = resp.get_json() or {}
        assert resp.status_code == 200 and data.get("success"), (
            f"User registration failed ({resp.status_code}): {data}"
        )
        user = data.get("user") or {
            "id": data["user_id"],
            "username": uname,
            "fullname": fname,
            "grade": grade,
            "is_sampad": bool(is_sampad),
        }
        return c, user

    return _create


@pytest.fixture()
def admin_client(app):
    """Authenticated admin client logged in as ADMIN_USERNAME / ADMIN_PASSWORD."""
    c = app.test_client()
    ip = _next_test_ip()
    username = _db.get_admin_username()
    password = os.getenv("ADMIN_PASSWORD") or _db.ADMIN_PASSWORD
    resp = c.post(
        "/login",
        json={"username": username, "password": password},
        headers={"X-Forwarded-For": ip},
    )
    data = resp.get_json() or {}
    assert resp.status_code == 200 and data.get("success"), (
        f"Admin login failed ({resp.status_code}): {data}"
    )
    return c, data["user"]


@pytest.fixture(scope="session")
def live_server(app):
    """Run the isolated Flask app on a local ephemeral port for Playwright E2E tests."""
    from werkzeug.serving import make_server

    server = make_server("127.0.0.1", 0, app, threaded=True)
    port = server.server_port
    thread = threading.Thread(target=server.serve_forever, name="PytestLiveServer", daemon=True)
    thread.start()

    base_url = f"http://127.0.0.1:{port}"
    deadline = time.monotonic() + 15.0
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(f"{base_url}/api/ready", timeout=2.0) as r:
                if r.status == 200:
                    break
        except Exception:
            time.sleep(0.1)
    else:
        server.shutdown()
        raise RuntimeError("Live test server failed to respond on /api/ready")

    try:
        yield base_url
    finally:
        server.shutdown()
        thread.join(timeout=5.0)
