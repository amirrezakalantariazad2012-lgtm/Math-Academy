from __future__ import annotations

from flask_socketio import SocketIO, emit

_socketio: SocketIO | None = None


def init_socketio(app) -> SocketIO:
    global _socketio
    if _socketio is None:
        _socketio = SocketIO(app, cors_allowed_origins="*", async_mode="threading")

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
