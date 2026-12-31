"""Server-side session tokens (1.3) — HttpOnly cookie auth for the API.

Login/register mint a random token (secrets.token_urlsafe), persist ONLY its
SHA-256 digest in the `auth_sessions` table and hand it to the client as an
HttpOnly + SameSite=Lax cookie.  A before_request guard in backend/app.py
then resolves the caller identity from that cookie instead of trusting the
client-supplied `user_id`.

Works identically in desktop/offline (SQLite) and server (PostgreSQL) modes.
"""
from __future__ import annotations

import hashlib
import logging
import os
import secrets
from datetime import datetime, timedelta, timezone

from flask import g, request

logger = logging.getLogger(__name__)

COOKIE_NAME = "mathapp_session"
SESSION_TTL_DAYS = max(1, int(os.getenv("SESSION_TTL_DAYS", "30") or 30))
# R5: a stolen cookie must not stay useful forever just because the
# absolute expiry is far away — kill sessions idle this long (0 = off).
SESSION_IDLE_DAYS = max(0, int(os.getenv("SESSION_IDLE_DAYS", "14") or 0))
# R5: bound concurrent sessions per account (oldest pruned on login).
MAX_SESSIONS_PER_USER = max(1, int(os.getenv("MAX_SESSIONS_PER_USER", "10") or 10))
_RENEW_THROTTLE_SEC = 60


def _token_digest(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def ensure_auth_schema() -> None:
    from backend.database import get_db, get_serial_primary_key

    conn = get_db()
    try:
        serial_pk = get_serial_primary_key(conn)
        conn.execute(f"""
        CREATE TABLE IF NOT EXISTS auth_sessions(
            id {serial_pk},
            token_hash TEXT UNIQUE NOT NULL,
            user_id INTEGER NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            last_seen_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            expires_at TIMESTAMP NOT NULL,
            user_agent TEXT,
            ip_address TEXT,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
        """)
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id)"
        )
        conn.commit()
    finally:
        conn.close()


def _utcnow() -> datetime:
    """Naive UTC now (stored format is naive; utcnow() is deprecated)."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _expiry_value() -> str:
    return (_utcnow() + timedelta(days=SESSION_TTL_DAYS)).isoformat(sep=" ")


def create_session(user_id: int) -> str:
    """Mint a session token for the user and persist its digest."""
    ensure_auth_schema()
    token = secrets.token_urlsafe(32)
    from backend.database import get_db

    conn = get_db()
    try:
        conn.execute(
            "INSERT INTO auth_sessions(token_hash, user_id, expires_at, user_agent, ip_address) "
            "VALUES (%s, %s, %s, %s, %s)",
            (
                _token_digest(token),
                int(user_id),
                _expiry_value(),
                (request.user_agent.string or "")[:250] if request else "",
                (request.remote_addr or "") if request else "",
            ),
        )
        # R5: prune oldest sessions beyond the per-user cap.
        try:
            rows = conn.execute(
                "SELECT id FROM auth_sessions WHERE user_id = %s "
                "ORDER BY created_at DESC, id DESC",
                (int(user_id),),
            ).fetchall()
            for extra in rows[MAX_SESSIONS_PER_USER:]:
                conn.execute(
                    "DELETE FROM auth_sessions WHERE id = %s", (int(extra["id"]),)
                )
        except Exception:
            logger.debug("session cap prune skipped", exc_info=True)
        conn.commit()
    finally:
        conn.close()
    return token


def _cookie_secure() -> bool:
    # COOKIE_SECURE=1 forces Secure (production behind TLS-terminating proxy
    # that does not forward X-Forwarded-Proto); =0 disables for local http.
    # X-Forwarded-Proto is only trusted from a loopback proxy peer (R5):
    # a direct client must not be able to flip cookie flags by header.
    _env_secure = os.getenv("COOKIE_SECURE", "").strip().lower()
    if _env_secure in ("1", "true", "yes"):
        return True
    if _env_secure in ("0", "false", "no"):
        return False
    if not request:
        return False
    if request.is_secure:
        return True
    return (request.remote_addr or "") in ("127.0.0.1", "::1", "") and (
        request.headers.get("X-Forwarded-Proto", "") == "https"
    )


def set_session_cookie(response, token: str):
    """Attach the session cookie (Secure only on https so http desktop works)."""
    secure = _cookie_secure()
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=SESSION_TTL_DAYS * 24 * 3600,
        httponly=True,
        samesite="Lax",
        secure=secure,
        path="/",
    )
    return response


def clear_session_cookie(response):
    # Match the attributes used when setting, so browsers reliably drop it.
    response.delete_cookie(
        COOKIE_NAME, path="/", httponly=True, samesite="Lax",
        secure=_cookie_secure(),
    )
    return response


def _token_from_request() -> str | None:
    tok = request.cookies.get(COOKIE_NAME)
    if tok:
        return tok
    auth = request.headers.get("Authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip() or None
    return request.headers.get("X-Session-Token") or None


def resolve_session() -> int | None:
    """Return the logged-in user_id for the current request, or None."""
    token = _token_from_request()
    if not token:
        return None
    digest = _token_digest(token)
    # Per-request cache: several before_request hooks + routes resolve the
    # session; one DB lookup per request is enough (keyed by token digest so
    # a mid-request login/logout is never served a stale identity).
    try:
        cached = getattr(g, "_session_cache", None)
        if cached is not None and cached[0] == digest:
            return cached[1]
    except Exception:
        cached = None

    def _remember(uid: int | None) -> int | None:
        try:
            g._session_cache = (digest, uid)
        except Exception:
            pass
        return uid
    try:
        from backend.database import get_db

        conn = get_db()
        try:
            row = conn.execute(
                "SELECT id, user_id, expires_at, last_seen_at FROM auth_sessions "
                "WHERE token_hash = %s",
                (digest,),
            ).fetchone()
        finally:
            conn.close()
    except Exception:
        logger.exception("auth session lookup failed")
        return None

    if not row:
        return _remember(None)

    expires_raw = str(row.get("expires_at") or "")
    try:
        expires = datetime.fromisoformat(expires_raw)
    except ValueError:
        try:
            expires = datetime.strptime(expires_raw, "%Y-%m-%d %H:%M:%S.%f")
        except ValueError:
            expires = None
    if expires is not None and expires.tzinfo is not None:
        expires = expires.astimezone(timezone.utc).replace(tzinfo=None)
    # Unparseable expiry must not mean "never expires".
    if expires is None or expires < _utcnow():
        destroy_session(token)
        return _remember(None)

    if SESSION_IDLE_DAYS:
        try:
            last_raw = str(row.get("last_seen_at") or "")
            last_seen = datetime.fromisoformat(last_raw)
            if last_seen.tzinfo is not None:
                last_seen = last_seen.astimezone(timezone.utc).replace(tzinfo=None)
            if (_utcnow() - last_seen) > timedelta(days=SESSION_IDLE_DAYS):
                destroy_session(token)
                return _remember(None)
        except (ValueError, TypeError):
            pass  # unparseable last_seen: absolute expiry still applies
    _touch_last_seen(row)
    return _remember(int(row["user_id"]))


def _touch_last_seen(row: dict) -> None:
    try:
        last_raw = str(row.get("last_seen_at") or "")
        try:
            last = datetime.fromisoformat(last_raw)
        except ValueError:
            last = datetime.strptime(last_raw, "%Y-%m-%d %H:%M:%S.%f")
        if (_utcnow() - last.replace(tzinfo=None)).total_seconds() < _RENEW_THROTTLE_SEC:
            return
        from backend.database import get_db

        conn = get_db()
        try:
            conn.execute(
                "UPDATE auth_sessions SET last_seen_at = CURRENT_TIMESTAMP WHERE id = %s",
                (int(row["id"]),),
            )
            conn.commit()
        finally:
            conn.close()
    except Exception:
        # sliding renewal is best-effort; never break the request over it
        pass


def destroy_session(token: str | None = None) -> None:
    tok = token if token is not None else _token_from_request()
    if not tok:
        return
    try:
        from backend.database import get_db

        conn = get_db()
        try:
            conn.execute("DELETE FROM auth_sessions WHERE token_hash = %s", (_token_digest(tok),))
            conn.commit()
        finally:
            conn.close()
    except Exception:
        logger.exception("destroy_session failed")


def destroy_user_sessions(user_id: int, keep_current: bool = True) -> None:
    """Invalidate every session of a user (password change / admin reset).

    keep_current=True spares the session making this request so the user
    who just changed their own password is not logged out.
    """
    try:
        from backend.database import get_db

        conn = get_db()
        try:
            if keep_current:
                tok = _token_from_request()
                if tok:
                    conn.execute(
                        "DELETE FROM auth_sessions WHERE user_id = %s AND token_hash <> %s",
                        (int(user_id), _token_digest(tok)),
                    )
                else:
                    conn.execute(
                        "DELETE FROM auth_sessions WHERE user_id = %s", (int(user_id),)
                    )
            else:
                conn.execute(
                    "DELETE FROM auth_sessions WHERE user_id = %s", (int(user_id),)
                )
            conn.commit()
        finally:
            conn.close()
    except Exception:
        logger.exception("destroy_user_sessions failed")


def current_user_id() -> int | None:
    """user_id resolved from the session (set by the auth guard)."""
    return getattr(g, "user_id", None)


def purge_expired_sessions() -> None:
    try:
        from backend.database import get_db

        conn = get_db()
        try:
            conn.execute(
                "DELETE FROM auth_sessions WHERE expires_at < CURRENT_TIMESTAMP"
            )
            conn.commit()
        finally:
            conn.close()
    except Exception:
        logger.exception("purge_expired_sessions failed")
