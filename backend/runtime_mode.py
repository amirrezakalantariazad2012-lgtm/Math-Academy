"""Runtime environment helpers for desktop and server deployments."""
from __future__ import annotations

import logging
import os
from typing import Optional

from backend.config import get_config_file_name, load_env_file_for_mode, determine_runtime_mode

logger = logging.getLogger(__name__)

_runtime_mode: str | None = None
_config_file: str | None = None
_ENV_LOADED = False
_ENV_LAST_CWD: str | None = None


def _load_runtime_mode() -> tuple[str, str | None]:
    global _runtime_mode, _config_file, _ENV_LOADED, _ENV_LAST_CWD
    cwd = os.getcwd()
    if _ENV_LOADED and _ENV_LAST_CWD == cwd and _runtime_mode is not None:
        return _runtime_mode, _config_file

    try:
        # First determine the likely runtime mode without side-effects.
        mode = determine_runtime_mode()
        # Then attempt to load the dedicated env file for that mode.
        _runtime_mode, _config_file = load_env_file_for_mode(mode)
    except Exception as exc:
        logger.warning("Failed to load dedicated environment file: %s", exc)
        # Fall back to explicit runtime mode env vars and cwd-based detection.
        _runtime_mode = determine_runtime_mode()
        _config_file = get_config_file_name()

    _ENV_LOADED = True
    _ENV_LAST_CWD = cwd
    return _runtime_mode, _config_file


def _get_source_name() -> str:
    # Prefer explicit server/deployment markers as source of truth.
    for key in ("VPS_DEPLOYMENT", "SERVER_MODE"):
        if os.getenv(key):
            return key

    # Then prefer explicit runtime mode environment variables.
    for key in ("APP_RUNTIME_MODE", "RUNTIME_MODE"):
        if os.getenv(key):
            return key

    if os.getenv("DESKTOP_APP_URL"):
        return "DESKTOP_APP_URL"

    # If a dedicated config file was loaded, that is the source; otherwise default.
    _, config_file = _load_runtime_mode()
    if config_file:
        return config_file
    return "default"


def get_runtime_mode_details() -> tuple[str, str]:
    """Return the detected runtime mode and the source used for detection."""
    mode, _ = _load_runtime_mode()
    return mode, _get_source_name()


def detect_runtime_mode() -> str:
    """Return 'server' for VPS/backend deployments and 'desktop' for desktop use."""
    mode, _ = _load_runtime_mode()
    return mode


def is_server_runtime() -> bool:
    return detect_runtime_mode() == "server"


def reset_runtime_mode() -> None:
    """Reset cached runtime mode state; useful for tests and dynamic env changes."""
    global _ENV_LOADED, _ENV_LAST_CWD, _runtime_mode, _config_file
    _ENV_LOADED = False
    _ENV_LAST_CWD = None
    _runtime_mode = None
    _config_file = None


# Backwards compatibility shim: some older modules import
# `get_runtime_mode_details` directly. Ensure the name exists and
# returns a sensible pair (mode, source) even if the helper
# implementation is not present in older checkouts.
if "get_runtime_mode_details" not in globals():
    def get_runtime_mode_details() -> tuple[str, str]:
        return detect_runtime_mode(), "detect_runtime_mode"

# Compatibility: `get_runtime_mode_details` alias is provided to support
# older imports that expect a (mode, source) tuple.
