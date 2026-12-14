"""Unified application entry point for desktop and VPS runtimes.

USAGE:
  python main.py                    # Auto-detect and launch (desktop or server)
  python main.py desktop            # Force desktop mode
  python main.py server             # Force server mode
  python main.py wsgi               # For WSGI servers (Gunicorn, etc.)
"""

import os
import sys


def _ensure_package_path() -> None:
    """Ensure the project root is in sys.path for proper imports."""
    root = os.path.dirname(os.path.abspath(__file__))
    if root not in sys.path:
        sys.path.insert(0, root)


def _run_server() -> None:
    """Run the Flask development server."""
    _ensure_package_path()
    host = os.getenv("FLASK_HOST", os.getenv("HOST", "0.0.0.0"))
    port = int(os.getenv("PORT", os.getenv("FLASK_PORT", "8000")))
    print(f"Runtime mode: server/vps (Flask development server)")
    print(f"Starting on {host}:{port}")
    from backend.app import app

    app.run(host=host, port=port, debug=False, use_reloader=False)


def _run_desktop() -> None:
    """Run the desktop GUI application."""
    _ensure_package_path()
    print("Runtime mode: desktop")
    from desktop.main import main as desktop_main

    desktop_main()


def _get_wsgi_app():
    """Return the WSGI application for production servers (Gunicorn, etc.)."""
    _ensure_package_path()
    from backend.app import app
    return app


def main() -> None:
    """Main entry point that auto-detects runtime or respects CLI argument."""
    # Check for explicit mode argument
    if len(sys.argv) > 1:
        mode = sys.argv[1].lower()
        if mode == "wsgi":
            print("WSGI mode: use this app object with Gunicorn or other WSGI servers")
            _ensure_package_path()
            from backend.config import load_env_file_for_mode
            load_env_file_for_mode("server")
            app = _get_wsgi_app()
            return
        if mode in ("server", "vps"):
            _ensure_package_path()
            from backend.config import load_env_file_for_mode
            load_env_file_for_mode("server")
            _run_server()
            return
        if mode in ("desktop", "client"):
            _ensure_package_path()
            from backend.config import load_env_file_for_mode
            load_env_file_for_mode("desktop")
            _run_desktop()
            return
        if mode == "help":
            print(__doc__)
            return

    # Auto-detect mode
    _ensure_package_path()
    from backend.config import load_env_file_for_mode
    load_env_file_for_mode()
    from backend.runtime_mode import detect_runtime_mode

    runtime_mode = detect_runtime_mode()
    if runtime_mode == "server":
        _run_server()
        return
    _run_desktop()


if __name__ == "__main__":
    main()
