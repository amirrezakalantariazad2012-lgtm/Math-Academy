"""نسخهٔ برنامه، محتوا و اسکیما — منبع واحد حقیقت برای دیپلوی/سینک (راند ۴).

سه نسخهٔ مستقل داریم و هر سه در ``GET /api/version`` دیده می‌شوند:

* ``APP_VERSION`` — نسخهٔ خود برنامه (با هر راند بالا می‌رود).
* ``CONTENT_VERSION`` — نسخهٔ محتوای آموزشی (سؤال/درس/اثبات). وقتی محتوا
  عوض می‌شود این را بالا ببرید؛ سید هنگام استارت‌آپ متوجه می‌شود و بدون
  پاک‌کردن دادهٔ کاربر، محتوای تازه را upsert می‌کند (``backend/seed.py``).
  علاوه بر این، هشِ فایل‌های بانک سؤال هم در دیتابیس ذخیره می‌شود، پس حتی
  اگر یادتان برود این را بالا ببرید، تغییر فایل‌ها خودش سید را فعال می‌کند.
* ``SCHEMA_VERSION`` — آخرین مهاجرت اسکیما (``backend/migrations.py``).

``asset_version()`` هش محتوای فایل‌های فرانت است و به‌صورت خودکار با هر
تغییر CSS/JS/HTML عوض می‌شود؛ همین هش به URL اسِت‌ها (``?v=…``) و داخل
Service Worker تزریق می‌شود تا کاربر بدون هارد-رفرش نسخهٔ تازه را بگیرد.
"""
from __future__ import annotations

import hashlib
import logging
import os

logger = logging.getLogger("backend.version")

APP_VERSION = "4.0.0"
APP_NAME = "آموزشگاه ریاضی هوشمند"

# با هر تغییر محتوای آموزشی (بانک سؤال، درس‌ها، اثبات‌ها) بالا برود.
CONTENT_VERSION = "r4-2026.12.31"

# آخرین نسخهٔ اسکیمای دیتابیس؛ مهاجرت‌ها در backend/migrations.py هستند.
SCHEMA_VERSION = 1

_PROJECT_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))

_asset_version_cache: str | None = None
_content_fingerprint_cache: str | None = None
_git_sha_cache: str | None = None


def _hash_files(paths: list[str]) -> str:
    digest = hashlib.sha256()
    for path in sorted(paths):
        rel = os.path.relpath(path, _PROJECT_ROOT)
        digest.update(rel.encode("utf-8"))
        digest.update(b"\0")
        try:
            with open(path, "rb") as fh:
                for chunk in iter(lambda: fh.read(65536), b""):
                    digest.update(chunk)
        except OSError:
            digest.update(b"<missing>")
        digest.update(b"\0")
    return digest.hexdigest()[:12]


def _walk(base: str, extensions: tuple[str, ...]) -> list[str]:
    found: list[str] = []
    if not os.path.isdir(base):
        return found
    for dirpath, dirnames, filenames in os.walk(base):
        dirnames[:] = [d for d in dirnames if d != "__pycache__"]
        for name in filenames:
            if name.lower().endswith(extensions):
                found.append(os.path.join(dirpath, name))
    return found


def asset_version() -> str:
    """هش کوتاه محتوای فرانت (HTML/CSS/JS + sw.js) — برای کش‌باستینگ خودکار.

    یک‌بار در هر پروسه حساب و کش می‌شود؛ دیپلوی = پروسهٔ تازه = هش تازه.
    """
    global _asset_version_cache
    if _asset_version_cache is None:
        frontend = os.path.join(_PROJECT_ROOT, "frontend")
        # همهٔ فرانت (حتی vendor/فونت/آیکون) تا تغییر هر فایلی کش را باطل کند.
        paths = _walk(frontend, (".html", ".css", ".js", ".json", ".webmanifest",
                                 ".png", ".jpg", ".jpeg", ".svg", ".webp", ".ico",
                                 ".woff", ".woff2", ".ttf"))
        _asset_version_cache = _hash_files(paths)
        logger.info("asset_version=%s (from %d frontend files)", _asset_version_cache, len(paths))
    return _asset_version_cache


def content_fingerprint() -> str:
    """هش محتوای آموزشی روی دیسک (درس‌ها/اثبات‌ها/بانک سؤال).

    فقط برای نمایش/تشخیص در /api/version است؛ تصمیم سید با هشِ ذخیره‌شده
    در دیتابیس گرفته می‌شود (backend/seed.py).
    """
    global _content_fingerprint_cache
    if _content_fingerprint_cache is None:
        paths: list[str] = []
        paths += _walk(os.path.join(_PROJECT_ROOT, "backend", "learning_content"), (".py", ".json"))
        paths += _walk(os.path.join(_PROJECT_ROOT, "data", "solver_knowledge"), (".py", ".json", ".md"))
        paths += _walk(os.path.join(_PROJECT_ROOT, "data", "questionbank"), (".json",))
        for name in ("question1.json", "question2.json"):
            paths.append(os.path.join(_PROJECT_ROOT, "data", name))
        _content_fingerprint_cache = _hash_files(paths)
    return _content_fingerprint_cache


def git_sha() -> str:
    """SHA کامیتِ در حال اجرا، بدون نیاز به دستور git روی سرور.

    ترتیب: متغیر محیطی (اسکریپت دیپلوی ست می‌کند) ← فایل .deploy-sha که
    اسکریپت سینک می‌نویسد ← خواندن مستقیم .git/HEAD ← "unknown".
    """
    global _git_sha_cache
    if _git_sha_cache is not None:
        return _git_sha_cache
    sha = (os.getenv("APP_GIT_SHA") or os.getenv("GIT_SHA") or "").strip()
    if not sha:
        try:
            with open(os.path.join(_PROJECT_ROOT, ".deploy-sha"), encoding="utf-8") as fh:
                sha = fh.read().strip()
        except OSError:
            sha = ""
    if not sha:
        try:
            git_dir = os.path.join(_PROJECT_ROOT, ".git")
            with open(os.path.join(git_dir, "HEAD"), encoding="utf-8") as fh:
                head = fh.read().strip()
            if head.startswith("ref:"):
                ref = head[4:].strip()
                try:
                    with open(os.path.join(git_dir, ref), encoding="utf-8") as fh:
                        sha = fh.read().strip()
                except OSError:
                    # packed-refs
                    with open(os.path.join(git_dir, "packed-refs"), encoding="utf-8") as fh:
                        for line in fh:
                            parts = line.split()
                            if len(parts) == 2 and parts[1] == ref:
                                sha = parts[0]
                                break
            else:
                sha = head
        except OSError:
            sha = ""
    _git_sha_cache = sha[:40] if sha else "unknown"
    return _git_sha_cache


def version_payload() -> dict:
    """بخش ثابتِ /api/version (بدون مراجعه به دیتابیس)."""
    return {
        "app": APP_NAME,
        "version": APP_VERSION,
        "git_sha": git_sha(),
        "content_version": CONTENT_VERSION,
        "content_fingerprint": content_fingerprint(),
        "schema_version": SCHEMA_VERSION,
        "asset_version": asset_version(),
    }
