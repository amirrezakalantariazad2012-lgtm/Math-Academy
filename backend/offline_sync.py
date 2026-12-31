"""Offline queue — apply local browser changes and desktop remote sync."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone

from backend.database import (
    get_api_server_url,
    get_db,
    get_remote_db,
    get_upsert_query,
    get_serial_primary_key,
    table_has_column,
    _ensure_column_exists,
)
from backend.runtime_mode import is_server_runtime

logger = logging.getLogger("offline_sync")

_lock = threading.Lock()
_started = False
_MAX_QUEUE_ATTEMPTS = 20

# ─── 1.4: رمز خام هرگز روی دیسک ذخیره نمی‌شود ─────────────────────
# رمز عبورِ صف‌شده با کلیدی که خارج از دیتابیس (فایل .sync_secret.key با
# دسترسی 0600 و gitignore‌شده) نگه‌داری می‌شود، رمزنگاری می‌شود؛ حتی اگر
# کسی دیتابیس را بخواند، رمز قابل بازیابی نیست. هنگام ارسال به سرور،
# فقط در حافظه رمزگشایی می‌شود.
_SYNC_SECRET_PATH = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "desktop", ".sync_secret.key",
)
_sync_secret_cache: bytes | None = None


def _load_sync_secret() -> bytes:
    global _sync_secret_cache
    if _sync_secret_cache:
        return _sync_secret_cache
    os.makedirs(os.path.dirname(_SYNC_SECRET_PATH), exist_ok=True)
    if os.path.exists(_SYNC_SECRET_PATH):
        try:
            with open(_SYNC_SECRET_PATH, "rb") as fh:
                data = fh.read().strip()
            # the file stores hex(32 random bytes); accept raw bytes too
            try:
                decoded = bytes.fromhex(data.decode("ascii"))
                if len(decoded) >= 32:
                    _sync_secret_cache = decoded[:32]
            except Exception:
                if len(data) >= 32:
                    _sync_secret_cache = data[:32]
        except Exception:
            _sync_secret_cache = None
    if not _sync_secret_cache:
        _sync_secret_cache = os.urandom(32)
        try:
            with open(_SYNC_SECRET_PATH, "wb") as fh:
                fh.write(_sync_secret_cache.hex().encode())
            try:
                os.chmod(_SYNC_SECRET_PATH, 0o600)
            except OSError:
                pass
        except Exception:
            # If the file cannot be written, fall back to a process-lifetime key
            logger.warning("sync secret file not writable; using in-memory key")
    return _sync_secret_cache


def _is_hex(data: bytes) -> bool:
    try:
        bytes.fromhex(data.decode())
        return True
    except Exception:
        return False


def _encrypt_secret(plain: str) -> str:
    """HMAC-SHA256-CTR keystream + HMAC tag (encrypt-then-MAC), stdlib only."""
    key = _load_sync_secret()
    enc_key = hmac.new(key, b"enc", hashlib.sha256).digest()
    mac_key = hmac.new(key, b"mac", hashlib.sha256).digest()
    nonce = os.urandom(12)
    raw = plain.encode("utf-8")
    out = bytearray()
    counter = 0
    while len(out) < len(raw):
        block = hmac.new(enc_key, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest()
        chunk = raw[len(out):len(out) + len(block)]
        out.extend(bytes(a ^ b for a, b in zip(chunk, block)))
        counter += 1
    tag = hmac.new(mac_key, bytes(out) + nonce, hashlib.sha256).digest()
    return base64.urlsafe_b64encode(nonce + tag + bytes(out)).decode("ascii")


def _decrypt_secret(blob: str) -> str:
    key = _load_sync_secret()
    enc_key = hmac.new(key, b"enc", hashlib.sha256).digest()
    mac_key = hmac.new(key, b"mac", hashlib.sha256).digest()
    try:
        data = base64.urlsafe_b64decode(blob.encode("ascii"))
        nonce, tag, ciphertext = data[:12], data[12:44], data[44:]
        expected = hmac.new(mac_key, ciphertext + nonce, hashlib.sha256).digest()
        if not hmac.compare_digest(tag, expected):
            raise ValueError("bad tag")
        out = bytearray()
        counter = 0
        while len(out) < len(ciphertext):
            block = hmac.new(enc_key, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest()
            chunk = ciphertext[len(out):len(out) + len(block)]
            out.extend(bytes(a ^ b for a, b in zip(chunk, block)))
            counter += 1
        return bytes(out).decode("utf-8")
    except Exception:
        logger.warning("could not decrypt queued secret")
        return ""


def encrypt_queue_payload(payload: dict) -> dict:
    """Return a copy of the payload with any plaintext password encrypted."""
    if not isinstance(payload, dict) or "password" not in payload:
        return payload
    safe = dict(payload)
    password = str(safe.pop("password") or "")
    if password:
        safe["password_enc"] = _encrypt_secret(password)
    return safe


def queue_password_of(payload: dict) -> str:
    """In-memory password for a queued payload (encrypted or legacy plaintext)."""
    if not isinstance(payload, dict):
        return ""
    if "password_enc" in payload:
        return _decrypt_secret(str(payload.get("password_enc") or ""))
    return str(payload.get("password") or "")


def ensure_offline_schema() -> None:
    conn = get_db()
    serial_pk = get_serial_primary_key(conn)
    try:
        conn.execute(f"""
        CREATE TABLE IF NOT EXISTS offline_sync_queue(
            id {serial_pk},
            kind TEXT NOT NULL,
            user_id INTEGER,
            payload_json TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            attempted_at TIMESTAMP,
            attempts INTEGER NOT NULL DEFAULT 0
        )
        """)
        conn.execute("""
        CREATE TABLE IF NOT EXISTS sync_meta(
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        )
        """)
        conn.execute("""
        CREATE INDEX IF NOT EXISTS idx_offline_sync_created
        ON offline_sync_queue(created_at)
        """)
        _ensure_column_exists(conn, "offline_sync_queue", "attempts", "INTEGER NOT NULL DEFAULT 0")
        conn.commit()
    finally:
        conn.close()


def _set_sync_meta(key: str, value: str) -> None:
    conn = get_db()
    try:
        query = get_upsert_query(
            conn,
            "INSERT OR REPLACE INTO sync_meta(key, value) VALUES (%s, %s)",
            "INSERT INTO sync_meta(key, value) VALUES (%s, %s) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        conn.execute(query, (key, value))
        conn.commit()
    finally:
        conn.close()


def _get_sync_meta(key: str) -> str | None:
    conn = get_db()
    try:
        row = conn.execute("SELECT value FROM sync_meta WHERE key = %s", (key,)).fetchone()
        return row["value"] if row else None
    finally:
        conn.close()


def _store_remote_user_id(local_user_id: int, remote_user_id: int) -> None:
    if local_user_id and remote_user_id:
        _set_sync_meta(f"remote_uid:{int(local_user_id)}", str(int(remote_user_id)))


def _resolve_remote_user_id(local_user_id: int) -> int:
    mapped = _get_sync_meta(f"remote_uid:{int(local_user_id)}")
    if mapped:
        try:
            return int(mapped)
        except (TypeError, ValueError):
            pass
    return int(local_user_id)


def mark_user_dirty(user_id: int) -> None:
    return None


def enqueue(kind: str, payload: dict, user_id: int | None = None) -> None:
    ensure_offline_schema()
    # 1.4: raw passwords must never touch the disk — encrypt before INSERT
    payload = encrypt_queue_payload(payload)
    conn = get_db()
    try:
        conn.execute(
            """
            INSERT INTO offline_sync_queue(kind, user_id, payload_json)
            VALUES (%s, %s, %s)
            """,
            (kind, user_id, json.dumps(payload, ensure_ascii=False)),
        )
        conn.commit()
    finally:
        conn.close()
    if user_id:
        mark_user_dirty(int(user_id))


def _parse_timestamp(value: str | None) -> datetime | None:
    if not value:
        return None
    if isinstance(value, datetime):
        return value
    try:
        return datetime.fromisoformat(value)
    except ValueError:
        try:
            return datetime.strptime(value, "%Y-%m-%d %H:%M:%S")
        except ValueError:
            return None


def _should_remote_replace_local(local: dict, remote: dict) -> bool:
    remote_version = int(remote.get('version') or 0)
    local_version = int(local.get('version') or 0)
    if remote_version != local_version:
        return remote_version > local_version
    remote_ts = _parse_timestamp(remote.get('updated_at'))
    local_ts = _parse_timestamp(local.get('updated_at'))
    return bool(remote_ts and local_ts and remote_ts > local_ts)


def _get_remote_api_base() -> str | None:
    api_url = get_api_server_url()
    if not api_url:
        return None
    return api_url.rstrip('/')


def _is_api_sync_enabled() -> bool:
    return bool(_get_remote_api_base())


def _remote_api_request(method: str, path: str, payload: dict | None = None, timeout: float = 15.0) -> dict:
    api_url = _get_remote_api_base()
    if not api_url:
        raise ValueError("API_SERVER_URL is required for remote sync")

    url = api_url + path if path.startswith('/') else f"{api_url}/{path}"
    data = None
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode('utf-8')

    logger.info("Remote sync request method=%s url=%s", method, url)
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode('utf-8')
            return json.loads(raw or '{}')
    except urllib.error.HTTPError as exc:
        body = exc.read().decode('utf-8', 'replace')
        logger.warning("Remote sync request failed method=%s url=%s status=%s body=%s", method, url, exc.code, body)
        raise


def _fetch_remote_user_state_via_api(user_id: int) -> dict | None:
    try:
        remote_id = _resolve_remote_user_id(user_id)
        response = _remote_api_request("GET", f"/api/user/state?user_id={remote_id}&_={int(time.time())}")
        if not response.get("success"):
            return None
        return {
            'state': response.get('state') or {},
            'updated_at': response.get('updated_at'),
            'version': int(response.get('version') or 0),
        }
    except Exception as exc:
        logger.warning("Remote API unavailable for user state sync: %s", exc)
        return None


def _put_remote_user_state_via_api(user_id: int, local: dict) -> None:
    remote_id = _resolve_remote_user_id(user_id)
    payload = {
        "user_id": remote_id,
        "state": local['state'],
    }
    response = _remote_api_request("PUT", "/api/user/state", payload)
    if not response.get("success"):
        raise RuntimeError(f"Remote API failed to save user state: {response}")


def _remote_login_user_id(username: str, password: str) -> int | None:
    # 4.4: credential exchange must run over HTTPS only, with a hard timeout
    api_base = (_get_remote_api_base() or "")
    if api_base and not api_base.startswith("https://"):
        logger.warning("remote login skipped: API_SERVER_URL is not HTTPS")
        return None
    try:
        response = _remote_api_request("POST", "/login", {"username": username, "password": password}, timeout=8.0)
        if not response.get("success"):
            return None
        user = response.get("user") or {}
        uid = user.get("id")
        return int(uid) if uid else None
    except Exception as exc:
        logger.warning("Remote login for id mapping failed: %s", exc)
        return None


def _registration_already_exists(response: dict) -> bool:
    err = str(response.get("error") or "")
    err_l = err.lower()
    return ("قبلاً" in err) or ("already" in err_l) or ("exists" in err_l) or ("ثبت شده" in err)


def _sync_remote_registration(payload: dict, local_user_id: int | None = None) -> bool:
    if not _is_api_sync_enabled():
        logger.info("Skipping remote registration sync; API_SERVER_URL not configured")
        return False
    try:
        # 1.4: payload from the queue holds an encrypted password — decrypt
        # in memory only, never write it back to disk or logs.
        remote_payload = dict(payload)
        password = queue_password_of(payload)
        remote_payload.pop("password_enc", None)
        if password:
            remote_payload["password"] = password
        else:
            remote_payload.pop("password", None)

        response = _remote_api_request("POST", "/register", remote_payload)
        remote_id = response.get("user_id")
        if response.get("success"):
            if local_user_id and remote_id:
                _store_remote_user_id(int(local_user_id), int(remote_id))
            elif local_user_id and password and remote_payload.get("username"):
                mapped = _remote_login_user_id(remote_payload["username"], password)
                if mapped:
                    _store_remote_user_id(int(local_user_id), mapped)
            return True
        if _registration_already_exists(response):
            if local_user_id and password and remote_payload.get("username"):
                mapped = _remote_login_user_id(remote_payload["username"], password)
                if mapped:
                    _store_remote_user_id(int(local_user_id), mapped)
            return True
        # never log payloads that may contain credentials
        logger.warning("Remote registration sync failed: success=%s error=%s",
                       response.get("success"), str(response.get("error"))[:120])
        return False
    except Exception as exc:
        logger.warning("Remote registration sync unavailable: %s", exc)
        return False


def _fetch_remote_user_profile_via_api(user_id: int) -> dict | None:
    try:
        remote_id = _resolve_remote_user_id(user_id)
        response = _remote_api_request("GET", f"/api/user/profile?user_id={remote_id}")
        if not response.get("success"):
            return None
        return response.get("user")
    except Exception as exc:
        logger.warning("Remote API unavailable for user profile fetch: %s", exc)
        return None


def _put_remote_user_profile_via_api(user_id: int, payload: dict) -> None:
    remote_id = _resolve_remote_user_id(user_id)
    response = _remote_api_request("PUT", "/api/user/profile", {"user_id": remote_id, **payload})
    if not response.get("success"):
        raise RuntimeError(f"Remote API failed to save user profile: {response}")


def _sync_remote_user_profile(user_id: int, payload: dict) -> bool:
    if not _is_api_sync_enabled():
        logger.info("Skipping remote user profile sync; API_SERVER_URL not configured")
        return False
    try:
        _put_remote_user_profile_via_api(user_id, payload)
        return True
    except Exception as exc:
        logger.warning("Remote user profile sync failed: %s", exc)
        return False


def _remote_sync_tick_via_api() -> dict:
    if not _is_api_sync_enabled():
        raise ValueError("API_SERVER_URL is required for remote sync tick")
    return _remote_api_request("POST", "/api/sync/tick", {})


def _get_known_local_user_ids() -> list[int]:
    conn = get_db()
    try:
        rows = conn.execute("SELECT id FROM users WHERE id IS NOT NULL ORDER BY id").fetchall()
        return [int(row["id"]) for row in rows if row.get("id")]
    finally:
        conn.close()


def _apply_remote_access_state(user_id: int, response: dict) -> bool:
    from backend.chat_access import ensure_access_schema

    if not response.get("success"):
        return False
    allowed = response.get("access_allowed", True)
    blocked = not bool(allowed)
    ensure_access_schema()
    conn = get_db()
    try:
        conn.execute(
            "UPDATE users SET access_blocked = %s, chat_blocked = %s WHERE id = %s",
            (1 if blocked else 0, 1 if blocked else 0, user_id),
        )
        conn.commit()
        return True
    finally:
        conn.close()


def _apply_remote_challenges_snapshot(snapshot: dict) -> int:
    from backend.challenges import ensure_challenges_schema

    ensure_challenges_schema()
    challenges_payload = snapshot.get("challenges") if isinstance(snapshot, dict) else None
    if not isinstance(challenges_payload, dict):
        return 0

    conn = get_db()
    try:
        existing_ids = {int(row["id"]) for row in conn.execute("SELECT id FROM challenges").fetchall() if row.get("id")}
        remote_ids = set()
        for kind in ("daily", "weekly"):
            challenge = challenges_payload.get(kind)
            if not isinstance(challenge, dict):
                continue
            cid = int(challenge.get("id") or 0)
            if not cid:
                continue
            remote_ids.add(cid)
            title = str(challenge.get("title") or "")
            question_text = str(challenge.get("question_text") or "")
            question_image = challenge.get("question_image")
            levels_json = challenge.get("levels_json")
            starts_at = challenge.get("starts_at") or ""
            ends_at = challenge.get("ends_at") or ""
            active = 1 if challenge.get("active") is not False else 0
            default_xp = int(challenge.get("default_xp") or 0)
            default_points = int(challenge.get("default_points") or 0)
            created_at = challenge.get("created_at") or None
            query = get_upsert_query(
                conn,
                "INSERT OR REPLACE INTO challenges(id, kind, title, question_text, question_image, default_xp, default_points, starts_at, ends_at, active, created_at, levels_json) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
                "INSERT INTO challenges(id, kind, title, question_text, question_image, default_xp, default_points, starts_at, ends_at, active, created_at, levels_json) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, title = excluded.title, question_text = excluded.question_text, question_image = excluded.question_image, default_xp = excluded.default_xp, default_points = excluded.default_points, starts_at = excluded.starts_at, ends_at = excluded.ends_at, active = excluded.active, created_at = COALESCE(excluded.created_at, challenges.created_at), levels_json = excluded.levels_json",
            )
            conn.execute(
                query,
                (
                    cid,
                    str(challenge.get("kind") or kind),
                    title,
                    question_text,
                    question_image,
                    default_xp,
                    default_points,
                    starts_at,
                    ends_at,
                    active,
                    created_at,
                    levels_json,
                ),
            )
        for stale_id in sorted(existing_ids - remote_ids):
            conn.execute("UPDATE challenges SET active = 0 WHERE id = %s", (stale_id,))
        conn.commit()
        return len(remote_ids)
    finally:
        conn.close()


def _sync_admin_state_from_remote_via_api() -> dict:
    stats = {"access_synced": 0, "challenges_synced": 0, "errors": 0}
    if not _is_api_sync_enabled():
        return stats

    for user_id in _get_known_local_user_ids():
        try:
            remote_user_id = _resolve_remote_user_id(user_id)
            response = _remote_api_request("GET", f"/api/user/access?user_id={remote_user_id}&_={int(time.time())}")
            if response.get("success") and _apply_remote_access_state(user_id, response):
                stats["access_synced"] += 1
        except Exception as exc:
            logger.warning("Remote access sync failed for user %s: %s", user_id, exc)
            stats["errors"] += 1

    try:
        response = _remote_api_request("GET", f"/api/challenges/active?_={int(time.time())}")
        if response.get("success"):
            stats["challenges_synced"] = _apply_remote_challenges_snapshot(response)
    except Exception as exc:
        logger.warning("Remote challenges sync failed: %s", exc)
        stats["errors"] += 1

    return stats


def _sync_user_state_remote(user_id: int) -> bool:
    local = _fetch_local_user_state(user_id)
    if _is_api_sync_enabled():
        return _sync_user_state_remote_via_api(user_id, local)

    if not is_server_runtime():
        logger.warning(
            "Remote user state sync skipped in client runtime because API_SERVER_URL is not configured"
        )
        return False

    try:
        remote_conn = get_remote_db()
    except Exception as exc:
        logger.warning("Remote database unavailable for sync: %s", exc)
        return False

    try:
        remote = _fetch_remote_user_state(remote_conn, user_id)
        if not local and not remote:
            return True

        if remote and local:
            if _should_remote_replace_local(local, remote):
                _apply_remote_state_to_local(user_id, remote)
            elif _should_remote_replace_local(remote, local):
                _apply_local_state_to_remote(remote_conn, user_id, local)
        elif local:
            _apply_local_state_to_remote(remote_conn, user_id, local)
        else:
            _apply_remote_state_to_local(user_id, remote)
        remote_conn.commit()
        return True
    except Exception:
        remote_conn.rollback()
        logger.exception("sync remote user_state failed for user %s", user_id)
        return False
    finally:
        remote_conn.close()


def _sync_user_state_remote_via_api(user_id: int, local: dict | None) -> bool:
    try:
        remote = _fetch_remote_user_state_via_api(user_id)
        if not local and not remote:
            return True

        if remote and local:
            if _should_remote_replace_local(local, remote):
                _apply_remote_state_to_local(user_id, remote)
            elif _should_remote_replace_local(remote, local):
                _put_remote_user_state_via_api(user_id, local)
        elif local:
            _put_remote_user_state_via_api(user_id, local)
        else:
            _apply_remote_state_to_local(user_id, remote)
        return True
    except Exception:
        logger.exception("sync remote user_state failed for user %s via API", user_id)
        return False


def _fetch_local_user_state(user_id: int) -> dict | None:
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT state_json, updated_at, version FROM user_app_state WHERE user_id = %s",
            (user_id,),
        ).fetchone()
        if not row:
            return None
        return {
            'state': json.loads(row['state_json'] or '{}'),
            'updated_at': row['updated_at'],
            'version': int(row['version'] or 0),
        }
    finally:
        conn.close()


def _fetch_remote_user_state(conn, user_id: int) -> dict | None:
    # Ensure remote schema contains `version` column for compatibility with older DBs
    try:
        if not table_has_column(conn, "user_app_state", "version"):
            _ensure_column_exists(conn, "user_app_state", "version", "INTEGER DEFAULT 1")
    except Exception:
        # Non-fatal: we'll attempt the select and handle missing column errors downstream
        logger.exception("Could not ensure remote user_app_state.version column")

    row = conn.execute(
        "SELECT state_json, updated_at, version FROM user_app_state WHERE user_id = %s",
        (user_id,),
    ).fetchone()
    if not row:
        return None
    return {
        'state': json.loads(row['state_json'] or '{}'),
        'updated_at': row['updated_at'],
        'version': int(row['version'] or 0),
    }


def _apply_local_state_to_remote(conn, user_id: int, local: dict) -> None:
    query = get_upsert_query(
        conn,
        "INSERT OR REPLACE INTO user_app_state(user_id, state_json, updated_at, version) VALUES (%s, %s, %s, %s)",
        "INSERT INTO user_app_state(user_id, state_json, updated_at, version) VALUES (%s, %s, %s, %s) ON CONFLICT(user_id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at, version = excluded.version",
    )
    conn.execute(
        query,
        (
            user_id,
            json.dumps(local['state'], ensure_ascii=False),
            local['updated_at'] or datetime.now(timezone.utc).replace(tzinfo=None).isoformat(sep=' '),
            local['version'] or 1,
        ),
    )


def _apply_remote_state_to_local(user_id: int, remote: dict) -> None:
    conn = get_db()
    try:
        query = get_upsert_query(
            conn,
            "INSERT OR REPLACE INTO user_app_state(user_id, state_json, updated_at, version) VALUES (%s, %s, %s, %s)",
            "INSERT INTO user_app_state(user_id, state_json, updated_at, version) VALUES (%s, %s, %s, %s) ON CONFLICT(user_id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at, version = excluded.version",
        )
        conn.execute(
            query,
            (
                user_id,
                json.dumps(remote['state'], ensure_ascii=False),
                remote['updated_at'] or datetime.now(timezone.utc).replace(tzinfo=None).isoformat(sep=' '),
                remote['version'] or 1,
            ),
        )
        conn.commit()
    finally:
        conn.close()


def _queue_delete(row_id: int) -> None:
    conn = get_db()
    try:
        conn.execute('DELETE FROM offline_sync_queue WHERE id = %s', (row_id,))
        conn.commit()
    finally:
        conn.close()


def _queue_mark_attempt(row_id: int, attempts: int) -> bool:
    """Increment attempts. Returns True if the item should be dropped."""
    next_attempts = int(attempts or 0) + 1
    if next_attempts >= _MAX_QUEUE_ATTEMPTS:
        logger.error("Dropping offline_sync queue item %s after %s attempts", row_id, next_attempts)
        _queue_delete(row_id)
        return True
    conn = get_db()
    try:
        conn.execute(
            """
            UPDATE offline_sync_queue
            SET attempted_at = CURRENT_TIMESTAMP, attempts = %s
            WHERE id = %s
            """,
            (next_attempts, row_id),
        )
        conn.commit()
    finally:
        conn.close()
    return False


def flush_pending_sync(*, pull_remote_states: bool = True) -> dict:
    """Apply queued local browser changes and remote sync tasks."""
    stats = {"dirty_synced": 0, "queue_processed": 0, "errors": 0}
    if not _lock.acquire(blocking=False):
        return stats

    try:
        ensure_offline_schema()
        conn = get_db()
        try:
            rows = conn.execute(
                """
                SELECT id, kind, user_id, payload_json, COALESCE(attempts, 0) AS attempts
                FROM offline_sync_queue
                ORDER BY id ASC LIMIT 200
                """
            ).fetchall()
            # Materialize before closing so remote I/O never holds this connection.
            items = [dict(row) for row in rows]
        finally:
            conn.close()

        for row in items:
            row_id = row['id']
            kind = row['kind']
            uid = row['user_id']
            attempts = int(row.get('attempts') or 0)
            payload = json.loads(row['payload_json'] or '{}')
            try:
                if kind == 'sync_user_state' and uid:
                    if not _is_api_sync_enabled() and not is_server_runtime():
                        continue
                    if _sync_user_state_remote(int(uid)):
                        _queue_delete(row_id)
                        stats['queue_processed'] += 1
                    else:
                        if _queue_mark_attempt(row_id, attempts):
                            stats['errors'] += 1
                elif kind == 'user_state' and uid:
                    from backend.user_state import save_user_state, merge_user_state
                    # راند ۴۳: mode='delta' هم پچ است — قبلاً به شاخهٔ else می‌افتاد و
                    # save_user_state کل state را با «قطعهٔ دلتا» REPLACE می‌کرد؛
                    # یعنی همان باگ «پاک‌شدن پیشرفت» راند ۴۰ از مسیر آفلاین برمی‌گشت.
                    if payload.get('mode') in ('patch', 'delta'):
                        merge_user_state(int(uid), payload.get('patch') or payload.get('state') or {}, sync_remote=True)
                    else:
                        save_user_state(int(uid), payload.get('state') or {}, sync_remote=True)
                    _queue_delete(row_id)
                    stats['queue_processed'] += 1
                elif kind == 'user_state_patch' and uid:
                    from backend.user_state import merge_user_state
                    merge_user_state(int(uid), payload.get('patch') or {}, sync_remote=True)
                    _queue_delete(row_id)
                    stats['queue_processed'] += 1
                elif kind == 'register_user':
                    if not _is_api_sync_enabled():
                        continue
                    if _sync_remote_registration(payload, int(uid) if uid else None):
                        _queue_delete(row_id)
                        stats['queue_processed'] += 1
                    else:
                        if _queue_mark_attempt(row_id, attempts):
                            stats['errors'] += 1
                elif kind == 'user_profile' and uid:
                    if not _is_api_sync_enabled():
                        continue
                    if _sync_remote_user_profile(int(uid), payload):
                        _queue_delete(row_id)
                        stats['queue_processed'] += 1
                    else:
                        if _queue_mark_attempt(row_id, attempts):
                            stats['errors'] += 1
                else:
                    _queue_delete(row_id)
                    stats['queue_processed'] += 1
            except Exception:
                logger.exception('offline_sync queue item failed: %s', kind)
                stats['errors'] += 1
                try:
                    _queue_mark_attempt(row_id, attempts)
                except Exception:
                    logger.exception('failed to mark queue attempt for %s', row_id)

        # A browser tick uses pull_remote_states=False, but it must still pull
        # the server's access/challenge snapshot below.  Only the broad
        # user-state merge is optional here because it can be comparatively
        # expensive.
        if pull_remote_states:
            try:
                _sync_all_remote_user_states()
                stats['dirty_synced'] += 1
            except Exception:
                logger.exception('pulling remote changes failed')

        if _is_api_sync_enabled() and not is_server_runtime():
            try:
                remote_tick = _remote_sync_tick_via_api()
                stats["remote_changes"] = int(remote_tick.get("remote_changes") or 0)
                admin_sync = _sync_admin_state_from_remote_via_api()
                stats["access_synced"] = admin_sync.get("access_synced", 0)
                stats["challenges_synced"] = admin_sync.get("challenges_synced", 0)
                stats["errors"] += int(admin_sync.get("errors") or 0)
            except Exception:
                logger.exception('remote sync tick failed')
    except Exception:
        logger.exception("flush_pending_sync failed")
        stats["errors"] += 1
    finally:
        _lock.release()
    return stats


def _sync_all_remote_user_states() -> None:
    conn = get_db()
    try:
        user_ids = [
            row['user_id']
            for row in conn.execute(
                'SELECT DISTINCT user_id FROM user_app_state WHERE user_id IS NOT NULL'
            ).fetchall()
            if row['user_id']
        ]
    finally:
        conn.close()
    for user_id in user_ids:
        _sync_user_state_remote(int(user_id))


def start_background_sync(interval_sec: float = 15.0) -> None:
    global _started
    if _started:
        return
    _started = True

    def run_loop():
        while True:
            try:
                flush_pending_sync(pull_remote_states=False)
            except Exception:
                logger.exception('background sync loop failed')
            time.sleep(interval_sec)

    thread = threading.Thread(target=run_loop, name='OfflineSyncBackground', daemon=True)
    thread.start()
