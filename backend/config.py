"""
Professional configuration management for the Math Desktop Application.
Supports environment variables, .env files, and sensible defaults.
"""
import os
import sys
import logging
from pathlib import Path
from typing import Optional

try:
    from dotenv import load_dotenv as _load_dotenv
except ImportError:
    _load_dotenv = None

logger = logging.getLogger(__name__)
ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_SERVER_ENV_FILE = ROOT_DIR / ".env.server"
DEFAULT_DESKTOP_ENV_FILE = ROOT_DIR / ".env.desktop"
DEFAULT_FALLBACK_ENV_FILE = ROOT_DIR / ".env"


def _is_cwd_inside_repo() -> bool:
    try:
        cwd = Path.cwd().resolve()
        root = ROOT_DIR.resolve()
        return cwd == root or root in cwd.parents
    except Exception:
        return False


def _resolve_env_file(file_name: str) -> Path:
    cwd_path = Path.cwd() / file_name
    if cwd_path.exists():
        return cwd_path
    if _is_cwd_inside_repo():
        return ROOT_DIR / file_name
    return cwd_path


def _env_file_exists(file_name: str) -> bool:
    cwd_path = Path.cwd() / file_name
    if cwd_path.exists():
        return True
    if _is_cwd_inside_repo():
        return (ROOT_DIR / file_name).exists()
    return False


def _normalize_runtime_value(raw_value: Optional[str]) -> Optional[str]:
    if not raw_value:
        return None
    value = raw_value.strip().lower()
    if not value:
        return None
    if value in {"server", "vps", "backend", "production", "gunicorn", "wsgi"}:
        return "server"
    if value in {"client", "desktop", "local", "localhost"}:
        return "desktop"
    return None


def _load_fallback_env_file() -> None:
    cwd_env = Path.cwd() / ".env"
    if cwd_env.exists():
        load_env_file(cwd_env, override=False)
        return

    try:
        cwd = Path.cwd().resolve()
        root = ROOT_DIR.resolve()
        if cwd == root or root in cwd.parents:
            if DEFAULT_FALLBACK_ENV_FILE.exists():
                load_env_file(DEFAULT_FALLBACK_ENV_FILE, override=False)
    except Exception:
        pass


def _load_simple_env_file(path: Path, override: bool = False) -> None:
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and (override or key not in os.environ):
            os.environ[key] = value


def load_env_file(path: str | Path, override: bool = False) -> bool:
    env_path = Path(path)
    if not env_path.exists():
        return False
    if _load_dotenv is not None:
        _load_dotenv(str(env_path), override=override)
    else:
        _load_simple_env_file(env_path, override=override)
    logger.info("Loaded environment file: %s", env_path)
    os.environ["CONFIG_FILE"] = env_path.name
    return True


def get_config_file_name() -> str | None:
    return os.getenv("CONFIG_FILE")


def _is_env_truthy(raw_value: Optional[str]) -> bool:
    if not raw_value:
        return False
    return raw_value.strip().lower() in {"1", "true", "yes", "on"}


def determine_runtime_mode() -> str:
    explicit = os.getenv("APP_RUNTIME_MODE") or os.getenv("RUNTIME_MODE")
    normalized = _normalize_runtime_value(explicit)
    if normalized:
        return normalized

    # Process deployment markers beat ambient .env.desktop/.env.server files.
    for name in ("VPS_DEPLOYMENT", "SERVER_MODE"):
        raw = os.getenv(name)
        if not raw:
            continue
        normalized = _normalize_runtime_value(raw)
        if normalized:
            return normalized
        if _is_env_truthy(raw):
            return "server"

    cwd = Path.cwd()
    root = ROOT_DIR.resolve()
    cwd_resolved = cwd.resolve()
    cwd_is_inside_root = cwd_resolved == root or root in cwd_resolved.parents

    # Prefer explicit .env.server/.env.desktop in current working directory.
    cwd_server = (cwd / ".env.server").exists()
    cwd_desktop = (cwd / ".env.desktop").exists()
    if cwd_server and not cwd_desktop:
        return "server"
    if cwd_desktop and not cwd_server:
        return "desktop"

    if cwd_is_inside_root:
        # Legacy .env in cwd or repo root only counts when running inside the repo.
        if (cwd / ".env").exists() or DEFAULT_FALLBACK_ENV_FILE.exists():
            _load_fallback_env_file()
            explicit = os.getenv("APP_RUNTIME_MODE") or os.getenv("RUNTIME_MODE")
            normalized = _normalize_runtime_value(explicit)
            if normalized:
                return normalized

        server_file_exists = _env_file_exists(".env.server")
        desktop_file_exists = _env_file_exists(".env.desktop")
        if server_file_exists and not desktop_file_exists:
            return "server"
        if desktop_file_exists and not server_file_exists:
            return "desktop"
    else:
        # Outside repository, only use cwd-specific config.
        if (cwd / ".env").exists():
            _load_fallback_env_file()
            explicit = os.getenv("APP_RUNTIME_MODE") or os.getenv("RUNTIME_MODE")
            normalized = _normalize_runtime_value(explicit)
            if normalized:
                return normalized
        return "desktop"

    desktop_url = (os.getenv("DESKTOP_APP_URL") or "").strip()
    if desktop_url:
        return "desktop"

    hostname = os.getenv("HOSTNAME") or ""
    if not hostname:
        try:
            import socket
            hostname = socket.gethostname().lower()
        except Exception:
            hostname = ""
    if any(token in hostname for token in ("vps", "server", "prod", "web", "backend", "gunicorn", "wsgi")):
        return "server"

    return "desktop"


def get_env_file_for_mode(runtime_mode: str | None = None) -> Path:
    mode = _normalize_runtime_value(runtime_mode) if runtime_mode is not None else determine_runtime_mode()
    if mode == "server":
        return _resolve_env_file(".env.server")
    return _resolve_env_file(".env.desktop")


def load_env_file_for_mode(runtime_mode: str | None = None, override: bool = False) -> tuple[str, str | None]:
    mode = _normalize_runtime_value(runtime_mode) if runtime_mode is not None else determine_runtime_mode()
    if mode is None:
        raise ValueError(f"Unsupported runtime mode: {runtime_mode}")
    env_file = get_env_file_for_mode(mode)
    loaded = load_env_file(env_file, override=override)
    if not loaded:
        logger.warning("Expected environment file %s not found for runtime mode %s", env_file, mode)
    # Only enforce desktop-specific restrictions if we actually loaded
    # the desktop environment file (avoids failing when the process
    # environment already contains DATABASE_URL from other contexts).
    if mode == "desktop" and loaded:
        if os.getenv("DATABASE_URL"):
            raise ValueError(
                "DATABASE_URL must not be set in desktop runtime. Use .env.desktop without PostgreSQL credentials."
            )
        if os.getenv("REMOTE_DATABASE_URL"):
            raise ValueError(
                "REMOTE_DATABASE_URL must not be set in desktop runtime. Desktop clients sync through API_SERVER_URL only."
            )
    return mode, env_file.name if loaded else None


class Config:
    """Base configuration."""
    
    # Application
    DEBUG = False
    TESTING = False
    SECRET_KEY = os.getenv("SECRET_KEY")

    # Database Configuration - MUST be provided via environment variables
    DATABASE_URL = os.getenv("DATABASE_URL")
    
    # Connection pooling
    DB_POOL_MIN_SIZE = int(os.getenv("DB_POOL_MIN_SIZE", "2"))
    DB_POOL_MAX_SIZE = int(os.getenv("DB_POOL_MAX_SIZE", "10"))
    DB_POOL_TIMEOUT = int(os.getenv("DB_POOL_TIMEOUT", "30"))
    DB_ECHO_SQL = os.getenv("DB_ECHO_SQL", "false").lower() == "true"
    
    # Flask Configuration
    FLASK_ENV = os.getenv("FLASK_ENV", "production")
    PORT = int(os.getenv("PORT", "8000"))
    HOST = os.getenv("HOST", "0.0.0.0")
    
    # Flask-SocketIO Configuration
    SOCKETIO_MESSAGE_QUEUE = os.getenv(
        "SOCKETIO_MESSAGE_QUEUE", 
        "redis://localhost:6379/0"
    )
    
    # API Configuration
    API_PREFIX = "/api/v1"
    API_RATE_LIMIT_ENABLED = os.getenv("API_RATE_LIMIT_ENABLED", "true").lower() == "true"
    API_RATE_LIMIT_REQUESTS = int(os.getenv("API_RATE_LIMIT_REQUESTS", "100"))
    API_RATE_LIMIT_PERIOD = int(os.getenv("API_RATE_LIMIT_PERIOD", "3600"))
    
    # JWT Configuration
    JWT_SECRET = os.getenv("JWT_SECRET")
    JWT_ALGORITHM = "HS256"
    JWT_EXPIRATION_HOURS = int(os.getenv("JWT_EXPIRATION_HOURS", "24"))
    JWT_REFRESH_EXPIRATION_DAYS = int(os.getenv("JWT_REFRESH_EXPIRATION_DAYS", "7"))
    
    # Security
    CORS_ENABLED = os.getenv("CORS_ENABLED", "true").lower() == "true"
    CORS_ORIGINS = os.getenv("CORS_ORIGINS", "http://localhost:3000").split(",")
    
    # Chat & AI
    CHAT_ENABLED = os.getenv("CHAT_ENABLED", "true").lower() == "true"
    # مدل AI ثابت است (backend/gemini_api.py) و کلید فقط GEMINI_API_KEY است
    
    # Storage Configuration
    UPLOAD_FOLDER = os.path.join(os.path.dirname(os.path.dirname(__file__)), "uploads")
    MAX_UPLOAD_SIZE = int(os.getenv("MAX_UPLOAD_SIZE", str(50 * 1024 * 1024)))  # 50MB
    
    # Logging Configuration
    LOG_LEVEL = os.getenv("LOG_LEVEL", "INFO")
    LOG_FORMAT = "%(asctime)s - %(name)s - %(levelname)s - %(message)s"
    LOG_FILE = os.getenv("LOG_FILE", "/var/log/mathapp/app.log")
    
    # Performance
    WORKER_THREADS = int(os.getenv("WORKER_THREADS", "4"))
    WORKER_CONNECTIONS = int(os.getenv("WORKER_CONNECTIONS", "1000"))
    REQUEST_TIMEOUT = int(os.getenv("REQUEST_TIMEOUT", "120"))
    
    # Feature Flags
    MAINTENANCE_MODE = os.getenv("MAINTENANCE_MODE", "false").lower() == "true"
    
    @classmethod
    def from_env(cls, env: str = "production") -> "Config":
        """Load configuration based on environment."""
        if env == "development":
            return DevelopmentConfig()
        elif env == "testing":
            return TestingConfig()
        else:
            return ProductionConfig()


class DevelopmentConfig(Config):
    """Development configuration."""
    DEBUG = True
    TESTING = False
    DATABASE_URL = os.getenv("DATABASE_URL")
    FLASK_ENV = "development"
    DB_ECHO_SQL = True


class TestingConfig(Config):
    """Testing configuration."""
    DEBUG = True
    TESTING = True
    DATABASE_URL = os.getenv("DATABASE_URL")
    FLASK_ENV = "testing"


class ProductionConfig(Config):
    """Production configuration."""
    DEBUG = False
    TESTING = False
    FLASK_ENV = "production"


def _validate_server_production_env() -> None:
    """Validate required server secrets after env files have been loaded."""
    if determine_runtime_mode() != "server":
        logger.info("Desktop production mode detected; skipping server-only DATABASE_URL/SECRET_KEY validation")
        return
    if not os.getenv("DATABASE_URL"):
        raise ValueError(
            "DATABASE_URL environment variable is required in server production runtime. "
            "Format: postgresql://user:password@host:port/database"
        )
    if not os.getenv("SECRET_KEY") or not os.getenv("JWT_SECRET"):
        raise ValueError(
            "SECRET_KEY and JWT_SECRET must be set in server production environment"
        )
    # R5: weak secrets silently undermine every signed/encrypted artefact.
    # Warn loudly (not raise: rotating is an ops action, not a crash).
    for _name in ("SECRET_KEY", "JWT_SECRET"):
        _val = os.getenv(_name) or ""
        if len(_val) < 32 or _val.lower() in ("secret", "changeme", "password"):
            logger.warning(
                "%s is weak (<32 chars or a known placeholder); rotate it "
                "to a long random value (e.g. secrets.token_urlsafe(48))", _name,
            )
    if os.getenv("SECRET_KEY") == os.getenv("JWT_SECRET"):
        logger.warning("SECRET_KEY and JWT_SECRET are identical; use distinct values")


def get_config(env: str | None = None) -> Config:
    if env is None:
        env = os.getenv("FLASK_ENV", "production")
    try:
        if (env or "").lower() in {"production", "prod"} and determine_runtime_mode() == "server":
            # Load .env.server (and peers) before validating required vars.
            # systemd EnvironmentFile values already in os.environ are preserved.
            try:
                load_env_file_for_mode("server", override=False)
            except Exception as exc:
                logger.warning("Could not preload server env file before production validation: %s", exc)
            _validate_server_production_env()
        return Config.from_env(env)
    except ValueError:
        raise
    except Exception:
        logger.warning("Could not load full configuration for FLASK_ENV=%s, using base Config.", env)
        return Config()


# Default configuration object; loaded after helpers above are defined.
config = get_config(os.getenv("FLASK_ENV", "production"))
