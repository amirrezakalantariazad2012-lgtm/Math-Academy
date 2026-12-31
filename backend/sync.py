from __future__ import annotations

import os
from typing import TYPE_CHECKING

if TYPE_CHECKING:  # flask_socketio is optional and not in requirements.txt
    from flask_socketio import SocketIO

_socketio: "SocketIO | None" = None


def init_socketio(app) -> "SocketIO":
    global _socketio
    if _socketio is None:
        from flask_socketio import SocketIO, emit

        # No CORS_ORIGINS configured -> same-origin only (None). The old
        # "*" allowed any website to open a socket; a localhost-only list
        # would break the production origin. Set CORS_ORIGINS explicitly
        # only for a separate-origin frontend.
        raw = os.getenv("CORS_ORIGINS", "").strip()
        origins = [o.strip() for o in raw.split(",") if o.strip()] or None
        _socketio = SocketIO(app, cors_allowed_origins=origins, async_mode="threading")

        @_socketio.on("connect")
        def _handle_connect():
            emit("connected", {"status": "ok"})

    return _socketio


def broadcast_sync(event_type: str, payload: dict | None = None) -> None:
    if _socketio is None:
        return
    _socketio.emit(
        "sync",
        {"event": event_type, "payload": payload or {}},
        broadcast=True,
    )
