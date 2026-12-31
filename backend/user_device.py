"""Capture and store user device / connection metadata."""
from __future__ import annotations

import hashlib
import json
import logging
from datetime import datetime, timezone

from backend.database import get_db

logger = logging.getLogger(__name__)

_EXTRA_KEYS = (
    "cpu_cores", "device_memory", "color_depth", "pixel_ratio", "window_size",
    "languages", "vendor", "online", "max_touch_points", "connection_type",
    "window_user", "local_ips", "mac_address", "processor", "windows_edition",
    "architecture", "python_version", "device_extra",
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _client_ip(request) -> str:
    # R5: never trust the first (client-supplied) XFF entry.
    if request is None:
        return ""
    try:
        from backend.rate_limit import client_ip

        return client_ip()
    except Exception:
        return (request.remote_addr or "").strip()


def normalize_device_payload(data: dict | None, request=None) -> dict:
    payload = dict(data or {})
    base = {
        "ip": (_client_ip(request) or "—"),  # R5: observed, not client-claimed
        "os_name": (payload.get("os_name") or payload.get("os") or "—"),
        "os_version": (payload.get("os_version") or "—"),
        "hostname": (payload.get("hostname") or "—"),
        "machine": (payload.get("machine") or "—"),
        "user_agent": (payload.get("user_agent") or "—"),
        "platform": (payload.get("platform") or "—"),
        "screen": (payload.get("screen") or "—"),
        "language": (payload.get("language") or "—"),
        "timezone": (payload.get("timezone") or "—"),
        "public_ip": (_client_ip(request) or "—"),
    }
    for key in _EXTRA_KEYS:
        if payload.get(key) not in (None, "", "—"):
            base[key] = payload[key]
    extras = {k: v for k, v in payload.items() if k not in base and v not in (None, "")}
    if extras:
        base["device_extra"] = extras
    if payload.get("device_id"):
        base["device_id"] = str(payload["device_id"]).strip()
    return base


def resolve_device_fingerprint(
    device: dict | None = None,
    device_id: str | None = None,
) -> str:
    raw = (device_id or (device or {}).get("device_id") or "").strip()
    if raw:
        return raw[:128]

    d = device or {}
    extra = d.get("device_extra")
    if isinstance(extra, dict) and extra.get("device_id"):
        return str(extra["device_id"]).strip()[:128]
    parts = [
        str(d.get("hostname") or ""),
        str(d.get("mac_address") or ""),
        str(d.get("machine") or ""),
        str(d.get("platform") or ""),
        str(d.get("screen") or ""),
    ]
    if not any(p.strip() for p in parts):
        return ""
    digest = hashlib.sha256("|".join(parts).encode("utf-8")).hexdigest()[:32]
    return f"hw-{digest}"


def device_id_for_user(user_id: int) -> str:
    summary = get_user_device_summary(user_id)
    device = summary.get("device") or {}
    return resolve_device_fingerprint(device)


def count_user_sessions(user_id: int) -> int:
    conn = get_db()
    row = conn.execute(
        "SELECT COUNT(*) AS c FROM user_sessions WHERE user_id = %s",
        (user_id,),
    ).fetchone()
    conn.close()
    return int(row["c"]) if row else 0


def record_user_session(
    user_id: int,
    event_type: str,
    device: dict | None = None,
    *,
    request=None,
    conn=None,
) -> dict:
    """Record a user session/device event.
    
    Args:
        user_id: User ID (must be valid and already committed to database)
        event_type: Type of event (e.g., 'login', 'register')
        device: Device information dict
        request: Flask request object (optional)
        conn: Existing database connection (optional; if not provided, a new one is created and closed here)
    
    When conn is provided, the caller MUST commit after this function returns.
    When conn is None, this function handles commit and close.
    """
    info = normalize_device_payload(device, request)
    extra_json = json.dumps(info.get("device_extra", {}), ensure_ascii=False) if info.get("device_extra") else None
    
    # Use provided connection or create a new one
    if conn is None:
        conn = get_db()
        should_close_and_commit = True
    else:
        should_close_and_commit = False
    
    # Diagnostic logging
    is_sqlite = getattr(conn, '_is_sqlite', False)
    logger.debug(f"record_user_session: user_id={user_id}, event={event_type}, is_sqlite={is_sqlite}, "
                f"conn_id={id(conn)}, provided_conn={conn is not None}")
    
    try:
        # Verify user exists if we can
        if user_id and user_id > 0:
            verify_row = conn.execute("SELECT id FROM users WHERE id = %s", (user_id,)).fetchone()
            if verify_row:
                logger.debug(f"Verified user {user_id} exists before inserting session")
            else:
                logger.warning(f"User {user_id} NOT found in database before inserting session - foreign key will fail!")
        
        conn.execute(
            """
            INSERT INTO user_sessions(
                user_id, event_type, ip_address, os_name, os_version, hostname,
                machine, user_agent, platform, screen, language, timezone, public_ip,
                device_extra, created_at
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                user_id,
                event_type,
                info["ip"],
                info["os_name"],
                info["os_version"],
                info["hostname"],
                info["machine"],
                info["user_agent"],
                info["platform"],
                info["screen"],
                info["language"],
                info["timezone"],
                info["public_ip"],
                extra_json,
                _now_iso(),
            ),
        )
        logger.debug(f"Inserted user_session for user {user_id}")
        
        conn.execute(
            """
            UPDATE users SET
                last_ip = %s, last_os = %s, last_hostname = %s,
                last_device_json = %s, last_seen_at = %s
            WHERE id = %s
            """,
            (
                info["ip"],
                f"{info['os_name']} {info['os_version']}".strip(),
                info["hostname"],
                json.dumps(info, ensure_ascii=False),
                _now_iso(),
                user_id,
            ),
        )
        logger.debug(f"Updated user {user_id} last_* fields")
    finally:
        # Only commit and close if we created the connection
        if should_close_and_commit:
            logger.debug(f"record_user_session: Committing and closing connection (created internally)")
            conn.commit()
            conn.close()
    return info


def record_guest_session(device: dict | None, *, request=None) -> dict:
    info = normalize_device_payload(device, request)
    extra_json = json.dumps(info, ensure_ascii=False)
    conn = get_db()
    conn.execute(
        """
        INSERT INTO guest_sessions(device_extra, ip_address, hostname, os_name, created_at)
        VALUES (%s, %s, %s, %s, %s)
        """,
        (extra_json, info["ip"], info["hostname"], info["os_name"], _now_iso()),
    )
    conn.commit()
    conn.close()
    return info


def get_user_device_summary(user_id: int) -> dict:
    conn = get_db()
    row = conn.execute(
        """
        SELECT fullname, username, last_ip, last_os, last_hostname,
               last_device_json, last_seen_at
        FROM users WHERE id = %s
        """,
        (user_id,),
    ).fetchone()
    conn.close()
    if not row:
        return {}
    device = {}
    if row["last_device_json"]:
        try:
            device = json.loads(row["last_device_json"])
        except json.JSONDecodeError:
            device = {}
    return {
        "fullname": row["fullname"],
        "username": row["username"],
        "last_ip": row["last_ip"] or "—",
        "last_os": row["last_os"] or "—",
        "last_hostname": row["last_hostname"] or "—",
        "last_seen_at": row["last_seen_at"] or "—",
        "device": device,
    }
