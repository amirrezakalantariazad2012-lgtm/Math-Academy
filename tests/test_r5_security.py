"""R5 security hardening — one test (at least) per layer.

Layers: session/JWT-absence, brute-force (pair/account/IP), XFF spoof
resistance, CSRF origin guard, CSP/headers, SQL injection, IDOR/roles
(incl. a full guest sweep of every /api route), upload validation,
secrets/error leakage, audit logging, password policy/hashing.
"""
from __future__ import annotations

import io
import re
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
_ip_seq = [100]


def _ip() -> str:
    _ip_seq[0] += 1
    return f"10.99.{_ip_seq[0] // 250}.{_ip_seq[0] % 250 + 1}"


def _register(client, username=None, password="Str0ng!pass9", ip=None):
    username = username or f"r5_{uuid.uuid4().hex[:10]}"
    resp = client.post(
        "/register",
        json={"fullname": "دانش آموز تست", "username": username,
              "password": password, "grade": "8"},
        headers={"X-Forwarded-For": ip or _ip()},
    )
    return resp, username


def _cookie_token(client) -> str:
    for c in client._cookies.values():  # werkzeug test client jar
        if c.key == "mathapp_session":
            return c.value
    raise AssertionError("session cookie missing")


# ───────────────────────── 1. session / token ─────────────────────────

def test_session_cookie_flags(app):
    c = app.test_client()
    resp, _ = _register(c)
    assert resp.status_code == 200
    set_cookie = resp.headers.get("Set-Cookie") or ""
    assert "mathapp_session=" in set_cookie
    assert "HttpOnly" in set_cookie
    assert "SameSite=Lax" in set_cookie
    # https (via loopback proxy header) -> Secure flag appears
    c2 = app.test_client()
    resp2 = c2.post(
        "/register",
        json={"fullname": "دانش آموز تست", "username": f"r5_{uuid.uuid4().hex[:10]}",
              "password": "Str0ng!pass9", "grade": "8"},
        headers={"X-Forwarded-For": _ip(), "X-Forwarded-Proto": "https"},
    )
    assert "Secure" in (resp2.headers.get("Set-Cookie") or "")


def test_token_not_accepted_from_url(app, create_user_client):
    c, _user = create_user_client()
    token = _cookie_token(c)
    anon = app.test_client()
    r = anon.get(f"/api/auth/session?token={token}")
    assert r.get_json()["authenticated"] is False
    r = anon.get("/api/user/profile", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 200  # header bearer is the API-client path


def test_expired_and_idle_sessions_rejected(app, create_user_client):
    from backend.auth_session import _token_digest, ensure_auth_schema
    from backend.database import get_db

    ensure_auth_schema()
    _c, user = create_user_client()
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    cases = {
        "expired": (now - timedelta(days=1), now),
        "idle": (now + timedelta(days=20), now - timedelta(days=20)),
    }
    for label, (expires, last_seen) in cases.items():
        token = f"r5-{label}-{uuid.uuid4().hex}"
        conn = get_db()
        try:
            conn.execute(
                "INSERT INTO auth_sessions(token_hash, user_id, expires_at, last_seen_at) "
                "VALUES (%s, %s, %s, %s)",
                (_token_digest(token), user["id"],
                 expires.isoformat(sep=" "), last_seen.isoformat(sep=" ")),
            )
            conn.commit()
        finally:
            conn.close()
        anon = app.test_client()
        anon.set_cookie("mathapp_session", token)
        assert anon.get("/api/user/profile").status_code == 401, label


def test_password_change_invalidates_other_sessions(app, create_user_client):
    c1, user = create_user_client(password="First!pass99")
    c2 = app.test_client()
    r = c2.post("/login", json={"username": user["username"], "password": "First!pass99"},
                headers={"X-Forwarded-For": _ip()})
    assert r.get_json()["success"] is True
    r = c1.post("/api/user/change-password",
                json={"current_password": "First!pass99", "new_password": "Second!pass99"})
    assert r.get_json()["success"] is True
    assert c2.get("/api/user/profile").status_code == 401  # other session dead
    assert c1.get("/api/user/profile").status_code == 200  # current survives


def test_login_rotates_session_anti_fixation(app, create_user_client):
    c, user = create_user_client(password="First!pass99")
    old_token = _cookie_token(c)
    r = c.post("/login", json={"username": user["username"], "password": "First!pass99"},
               headers={"X-Forwarded-For": _ip()})
    assert r.get_json()["success"] is True
    assert _cookie_token(c) != old_token
    anon = app.test_client()
    anon.set_cookie("mathapp_session", old_token)
    assert anon.get("/api/user/profile").status_code == 401


def test_no_jwt_surface_and_alg_pinned():
    # Auth is opaque server-side sessions; no JWT decode path exists that
    # could suffer alg=none/confusion. Config pins HS256 for any future use.
    for path in (REPO / "backend").glob("*.py"):
        src = path.read_text(encoding="utf-8", errors="ignore")
        assert "jwt.decode" not in src and "import jwt" not in src, path
    from backend.config import Config

    assert Config.JWT_ALGORITHM == "HS256"


# ─────────────────── 2. brute force / rate limiting ───────────────────

def test_login_lockout_after_repeated_failures(app, create_user_client):
    _c, user = create_user_client(password="Right!pass99")
    ip = _ip()
    attacker = app.test_client()
    codes = []
    for _ in range(6):
        r = attacker.post("/login",
                          json={"username": user["username"], "password": "Wrong!pass99"},
                          headers={"X-Forwarded-For": ip})
        codes.append(r.status_code)
    assert 429 in codes
    # audit trail recorded the lockout, without the password
    from backend.database import get_db

    conn = get_db()
    try:
        row = conn.execute(
            "SELECT detail FROM activity_log WHERE action='login_lockout' "
            "ORDER BY id DESC LIMIT 1"
        ).fetchone()
    finally:
        conn.close()
    assert row and "Wrong" not in (row["detail"] or "")


def test_account_and_ip_wide_lockout():
    from backend.security import (
        MAX_ATTEMPTS_PER_ACCOUNT,
        MAX_ATTEMPTS_PER_IP,
        check_login_allowed,
        record_login_failure,
    )

    victim = f"victim_{uuid.uuid4().hex[:8]}"
    for i in range(MAX_ATTEMPTS_PER_ACCOUNT):
        record_login_failure(f"192.0.2.{i + 1}", victim)  # rotating IPs
    allowed, _ = check_login_allowed("198.51.100.9", victim)
    assert allowed is False  # account-wide cap catches IP rotation

    spray_ip = f"203.0.113.{uuid.uuid4().int % 200 + 1}"
    for i in range(MAX_ATTEMPTS_PER_IP):
        record_login_failure(spray_ip, f"spray_{uuid.uuid4().hex[:6]}_{i}")
    allowed, _ = check_login_allowed(spray_ip, f"fresh_{uuid.uuid4().hex[:6]}")
    assert allowed is False  # IP-wide cap catches username spraying


def test_xff_spoof_resistance(app, monkeypatch):
    from backend.rate_limit import client_ip

    # Direct (non-loopback) peer: forwarding headers are ignored.
    with app.test_request_context(
        "/", environ_base={"REMOTE_ADDR": "8.8.8.8"},
        headers={"X-Forwarded-For": "1.1.1.1", "CF-Connecting-IP": "2.2.2.2"},
    ):
        assert client_ip() == "8.8.8.8"
    # Behind loopback proxy: LAST XFF entry wins (first is client-supplied).
    with app.test_request_context(
        "/", environ_base={"REMOTE_ADDR": "127.0.0.1"},
        headers={"X-Forwarded-For": "1.1.1.1, 9.9.9.9"},
    ):
        assert client_ip() == "9.9.9.9"
    # Junk header values cannot mint fresh buckets.
    with app.test_request_context(
        "/", environ_base={"REMOTE_ADDR": "127.0.0.1"},
        headers={"X-Forwarded-For": "not-an-ip"},
    ):
        assert client_ip() == "127.0.0.1"
    # Explicit kill-switch for direct exposure.
    monkeypatch.setenv("TRUST_PROXY_HEADERS", "0")
    with app.test_request_context(
        "/", environ_base={"REMOTE_ADDR": "127.0.0.1"},
        headers={"X-Forwarded-For": "9.9.9.9"},
    ):
        assert client_ip() == "127.0.0.1"


def test_register_rate_limited_per_ip(app):
    ip = _ip()
    codes = []
    for _ in range(7):
        resp, _u = _register(app.test_client(), ip=ip)
        codes.append(resp.status_code)
    assert 429 in codes


# ───────────────────────────── 3. CSRF ─────────────────────────────

def test_csrf_cross_site_origin_blocked(app, create_user_client):
    c, _user = create_user_client()
    r = c.post("/api/user/award-xp", json={"amount": 5, "activity_id": "csrf1"},
               headers={"Origin": "https://evil.example"})
    assert r.status_code == 403 and r.get_json().get("csrf_blocked")
    r = c.post("/api/user/award-xp", json={"amount": 5, "activity_id": "csrf2"},
               headers={"Sec-Fetch-Site": "cross-site"})
    assert r.status_code == 403
    # Same-origin and header-less (API/desktop) requests still work.
    r = c.post("/api/user/award-xp", json={"amount": 5, "activity_id": "csrf3"},
               headers={"Origin": "http://localhost"})
    assert r.status_code == 200
    r = c.post("/api/user/award-xp", json={"amount": 5, "activity_id": "csrf4"})
    assert r.status_code == 200


def test_csrf_bearer_client_and_login_csrf(app, create_user_client):
    c, _user = create_user_client()
    token = _cookie_token(c)
    api = app.test_client()  # no cookie: bearer clients are not CSRF-able
    r = api.post("/api/user/award-xp", json={"amount": 5, "activity_id": "csrf5"},
                 headers={"Authorization": f"Bearer {token}",
                          "Origin": "https://evil.example"})
    assert r.status_code == 200
    # Login CSRF: cross-site credential POST rejected before auth.
    anon = app.test_client()
    r = anon.post("/login", json={"username": "x_user", "password": "Whatever!99"},
                  headers={"Origin": "https://evil.example", "X-Forwarded-For": _ip()})
    assert r.status_code == 403


# ─────────────────────── 4. headers / CSP / XSS ───────────────────────

def test_security_headers_and_csp(app, client):
    r = client.get("/")
    assert r.status_code == 200
    csp = r.headers.get("Content-Security-Policy") or ""
    for directive in ("default-src 'self'", "object-src 'none'",
                      "base-uri 'self'", "frame-ancestors 'self'",
                      "form-action 'self'", "worker-src 'self' blob:",
                      "'wasm-unsafe-eval'", "font-src 'self'"):
        assert directive in csp, directive
    assert r.headers.get("X-Content-Type-Options") == "nosniff"
    assert r.headers.get("X-Frame-Options") == "SAMEORIGIN"
    assert "strict-origin" in (r.headers.get("Referrer-Policy") or "")
    assert "geolocation=()" in (r.headers.get("Permissions-Policy") or "")
    assert r.headers.get("Cross-Origin-Opener-Policy") == "same-origin"
    assert "Strict-Transport-Security" not in r.headers  # plain http
    r2 = client.get("/", headers={"X-Forwarded-Proto": "https"})
    assert "max-age=31536000" in (r2.headers.get("Strict-Transport-Security") or "")
    # App still loads its shell + a static asset under this CSP.
    assert client.get("/dashboard").status_code == 200
    assert client.get("/api/ready").status_code == 200


def test_uploaded_file_response_is_sandboxed(app, tmp_path):
    from backend.upload_guard import build_file_response

    f = tmp_path / ("a" * 32 + ".pdf")
    f.write_bytes(b"%PDF-1.4 fake")
    with app.test_request_context("/"):
        resp = build_file_response(str(f), f.name, "lesson.pdf")
    assert resp.headers.get("Content-Security-Policy") == "default-src 'none'; sandbox"
    assert resp.headers.get("X-Content-Type-Options") == "nosniff"
    assert "no-store" in (resp.headers.get("Cache-Control") or "")


def test_stored_xss_payloads_neutralised_on_write(create_user_client):
    c, _user = create_user_client()
    # Fullname with markup is rejected at the boundary.
    r = c.put("/api/user/profile", json={"fullname": "<script>alert(1)</script>"})
    assert r.status_code == 400
    # Social chat strips tags before storage.
    from backend.social_community import strip_chat_html

    cleaned = strip_chat_html("<img src=x onerror=alert(1)>سلام")
    assert "<" not in cleaned and "onerror" not in cleaned or "‹" in cleaned


# ───────────────────────── 5. SQL injection ─────────────────────────

def test_sql_injection_payloads(app, admin_client):
    anon = app.test_client()
    for payload in ("' OR '1'='1", "admin'--", "' UNION SELECT * FROM users--"):
        r = anon.post("/login", json={"username": payload, "password": "x" * 9},
                      headers={"X-Forwarded-For": _ip()})
        assert not (r.get_json() or {}).get("success"), payload
        resp, _u = _register(app.test_client(), username=payload)
        assert resp.status_code == 400, payload
    ac, _admin = admin_client
    r = ac.get("/api/admin/questions", query_string={"q": "' OR 1=1--"})
    assert r.status_code == 200 and r.get_json()["success"] is True
    r = anon.get("/api/leaderboard", query_string={"limit": "1; DROP TABLE users"})
    assert r.status_code == 200
    # users table obviously still there
    assert anon.get("/api/ready").status_code == 200


# ───────────────────────── 6. IDOR / roles ─────────────────────────

def test_guest_sweep_every_private_api_route(app, client):
    """Every non-public /api route must 401 for guests — no exceptions."""
    from backend.app import _PUBLIC_API_PREFIXES

    checked = 0
    for rule in app.url_map.iter_rules():
        path = str(rule)
        if not path.startswith("/api/"):
            continue
        if any(path.startswith(p) for p in _PUBLIC_API_PREFIXES):
            continue
        if path in ("/api/textbook",) or path.startswith(
            ("/api/textbook/lesson/", "/api/textbook/chapter/", "/api/learn/lesson/")
        ):
            continue
        concrete = re.sub(r"<[^>]+>", "1", path)
        for method in rule.methods & {"GET", "POST", "PUT", "PATCH", "DELETE"}:
            r = client.open(concrete, method=method,
                            json={} if method != "GET" else None)
            assert r.status_code == 401, f"{method} {path} -> {r.status_code}"
            checked += 1
    assert checked > 100


def test_cross_user_idor_denied(create_user_client):
    ca, user_a = create_user_client()
    cb, user_b = create_user_client()
    # Explicit other-user id in query/body -> guard 403.
    assert cb.get(f"/api/user/profile?user_id={user_a['id']}").status_code == 403
    assert cb.get(f"/api/user/state?user_id={user_a['id']}").status_code == 403
    # Chat conversation of A is invisible to B.
    conv = ca.post("/api/chat/conversations", json={"title": "خصوصی"}).get_json()
    conv_id = (conv.get("conversation") or {}).get("id")
    assert conv_id
    assert cb.get(f"/api/chat/conversations/{conv_id}/messages").status_code == 404
    assert cb.delete(f"/api/chat/conversations/{conv_id}").status_code == 404
    # R5: knowing the victim's device_id must not grant ownership either
    # (shared school PC / low-entropy fingerprint).
    conv2 = ca.post("/api/chat/conversations",
                    json={"title": "دستگاه", "device_id": "shared-pc-123"}).get_json()
    conv2_id = (conv2.get("conversation") or {}).get("id")
    r = cb.get(f"/api/chat/conversations/{conv2_id}/messages?device_id=shared-pc-123")
    assert r.status_code == 404
    r = cb.patch(f"/api/chat/conversations/{conv2_id}",
                 json={"title": "هک", "device_id": "shared-pc-123"})
    assert r.status_code == 404
    # Personal task of A cannot be edited by B.
    task = ca.post("/api/personal-tasks", json={"title": "تکلیف من"}).get_json()
    task_id = (task.get("task") or {}).get("id")
    if task_id:
        r = cb.patch(f"/api/personal-tasks/{task_id}", json={"title": "هک"})
        assert r.status_code in (403, 404)
    # AI memory of A cannot be deleted/read by B.
    mem = ca.post("/api/ai/memory", json={"kind": "note", "content": "راز"}).get_json()
    if mem.get("id"):
        cb.delete(f"/api/ai/memory/{mem['id']}")
        items = ca.get("/api/ai/memory").get_json().get("items") or []
        assert any(i["id"] == mem["id"] for i in items)
    # LMS student report of another student denied.
    assert cb.get(f"/api/lms/students/{user_a['id']}/report").status_code == 403
    # Admin/teacher surfaces denied for students.
    for method, path in (("GET", "/api/admin/panel/users"),
                         ("GET", "/api/admin/questions"),
                         ("GET", "/api/lms/admin/teachers"),
                         ("GET", "/api/teacher/students"),
                         ("POST", "/api/teacher/users/role")):
        r = cb.open(path, method=method, json={} if method != "GET" else None)
        assert r.status_code == 403, (method, path, r.status_code)


# ───────────────────────── 7. upload validation ─────────────────────────

def test_upload_validation_layers(create_user_client):
    from werkzeug.datastructures import FileStorage

    from backend.upload_guard import UploadError, ascii_display_name, read_upload

    def fs(data: bytes, name: str):
        return FileStorage(stream=io.BytesIO(data), filename=name)

    png = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
    data, ext, _disp = read_upload(fs(png, "ok.png"), max_bytes=1024)
    assert ext == "png" and data == png
    # Executable renamed to .png: magic bytes reject it.
    try:
        read_upload(fs(b"MZ\x90\x00" + b"\x00" * 64, "evil.png"), max_bytes=1024)
        raise AssertionError("exe-as-png accepted")
    except UploadError:
        pass
    # SVG (scriptable) and double extensions rejected by allowlist.
    for name in ("x.svg", "x.png.exe", "x.html"):
        try:
            read_upload(fs(png, name), max_bytes=1024)
            raise AssertionError(f"{name} accepted")
        except UploadError:
            pass
    # Oversize rejected while reading.
    try:
        read_upload(fs(png + b"\x00" * 5000, "big.png"), max_bytes=1024)
        raise AssertionError("oversize accepted")
    except UploadError:
        pass
    # Path traversal in the client filename never reaches disk naming.
    assert "/" not in ascii_display_name("../../etc/passwd.png")
    assert ".." not in ascii_display_name("..\\..\\evil.png")
    # Student cannot use the teacher upload endpoint at all.
    c, _user = create_user_client()
    r = c.post("/api/teacher/tasks/upload",
               data={"file": (io.BytesIO(png), "a.png")},
               content_type="multipart/form-data")
    assert r.status_code == 403
    # Attachment download requires auth + safe stored name.
    assert c.get("/api/tasks/attachment/../../backend/app.py").status_code in (401, 403, 404)


def test_oversized_body_rejected(app, create_user_client):
    c, _user = create_user_client()
    big = {"content": "x" * (2 * 1024 * 1024 + 100)}
    r = c.post("/api/chat/conversations", json=big)
    assert r.status_code == 413
    assert app.config["MAX_CONTENT_LENGTH"] == 12 * 1024 * 1024


# ─────────────────── 8. secrets / error leakage ───────────────────

def test_no_hardcoded_secrets_or_stack_leaks(app, client):
    pattern = re.compile(
        r"""(?i)(api[_-]?key|secret|password|token)\s*=\s*['"][A-Za-z0-9_\-]{16,}['"]"""
    )
    offenders = []
    for path in (REPO / "backend").glob("*.py"):
        for i, line in enumerate(path.read_text(encoding="utf-8", errors="ignore").splitlines(), 1):
            if pattern.search(line) and "environ" not in line and "getenv" not in line:
                offenders.append(f"{path.name}:{i}")
    assert not offenders, offenders
    r = client.post("/login", data="{not json", content_type="application/json",
                    headers={"X-Forwarded-For": _ip()})
    assert r.status_code < 500
    assert b"Traceback" not in r.get_data()
    r = client.get("/api/definitely-not-a-route")
    assert r.status_code in (401, 404) and b"Traceback" not in r.get_data()


# ─────────────────── 10/11. audit + password policy ───────────────────

def test_password_policy_and_hashing(app, create_user_client):
    for weak in ("short", "12345678", "password123", "aaaaaaaa"):
        resp, _u = _register(app.test_client(), password=weak)
        assert resp.status_code == 400, weak
    uname = f"r5_{uuid.uuid4().hex[:10]}"
    resp, _u = _register(app.test_client(), username=uname, password=uname)
    assert resp.status_code == 400  # password == username
    _c, user = create_user_client()
    from backend.database import get_db

    conn = get_db()
    try:
        row = conn.execute(
            "SELECT password_hash FROM users WHERE id = %s", (user["id"],)
        ).fetchone()
    finally:
        conn.close()
    assert row["password_hash"].startswith("pbkdf2:sha256:600000$")


def test_role_change_is_audited(admin_client, create_user_client):
    ac, _admin = admin_client
    _c, user = create_user_client()
    r = ac.post("/api/teacher/users/role",
                json={"user_id": user["id"], "role": "teacher"})
    assert r.status_code == 200
    from backend.database import get_db

    conn = get_db()
    try:
        row = conn.execute(
            "SELECT detail, path FROM activity_log WHERE action='audit:role_change' "
            "ORDER BY id DESC LIMIT 1"
        ).fetchone()
        # restore role so shared fixtures stay students
        conn.execute("UPDATE users SET role='user' WHERE id=%s", (user["id"],))
        conn.commit()
    finally:
        conn.close()
    assert row and "teacher" in (row["detail"] or "")
