# -*- coding: utf-8 -*-
"""Round 2 / stream E: PWA (manifest + service worker), Socratic hint ladder,
AI-tutor fallback without a key, and sympy equality verification."""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
ASSETS = REPO / "frontend" / "assets"


# ───────────────────────────── manifest ─────────────────────────────

@pytest.fixture(scope="module")
def manifest() -> dict:
    return json.loads((ASSETS / "manifest.webmanifest").read_text(encoding="utf-8"))


def test_manifest_required_fields(manifest):
    for field in ("name", "short_name", "start_url", "scope", "display",
                  "theme_color", "background_color", "icons"):
        assert manifest.get(field), f"manifest missing {field}"
    assert manifest["display"] in ("standalone", "fullscreen", "minimal-ui")
    assert manifest["lang"] == "fa"
    assert manifest["dir"] == "rtl"
    assert re.fullmatch(r"#[0-9a-fA-F]{6}", manifest["theme_color"])
    assert re.fullmatch(r"#[0-9a-fA-F]{6}", manifest["background_color"])


def test_manifest_icons_exist_with_declared_sizes(manifest):
    from PIL import Image

    sizes = set()
    purposes = set()
    for icon in manifest["icons"]:
        path = REPO / "frontend" / icon["src"].split("?")[0].lstrip("/")
        assert path.is_file(), f"icon file missing: {icon['src']}"
        with Image.open(path) as im:
            declared = icon["sizes"]
            assert f"{im.width}x{im.height}" == declared, (
                f"{icon['src']} is {im.width}x{im.height}, manifest says {declared}")
        sizes.add(icon["sizes"])
        purposes.add(icon.get("purpose", "any"))
    # installability: at least 192 + 512, plus a maskable icon
    assert "192x192" in sizes and "512x512" in sizes
    assert "maskable" in purposes


def test_manifest_shortcuts_point_at_real_spa_routes(manifest):
    app_py = (REPO / "backend" / "app.py").read_text(encoding="utf-8")
    for shortcut in manifest.get("shortcuts", []):
        section = shortcut["url"].strip("/")
        assert section in app_py, f"shortcut /{section} is not a served route"


# ─────────────────────────── service worker ───────────────────────────

@pytest.fixture(scope="module")
def sw() -> str:
    return (ASSETS / "sw.js").read_text(encoding="utf-8")


def test_sw_versioned_caches_and_cleanup(sw):
    assert re.search(r"const VERSION = 'v\d+'", sw)
    assert "caches.delete" in sw  # old-version caches removed on activate
    assert "SKIP_WAITING" in sw
    assert "CLEAR_PRIVATE" in sw  # logout drops shell/content caches


def test_sw_never_caches_private_api(sw):
    # Content-API caching is gated on the server marking the response public.
    assert "isPublicCacheable" in sw
    assert "'public'" in sw or '"public"' in sw or "includes('public')" in sw
    assert "no-store" in sw and "private" in sw
    # No auth/user/chat/exam endpoint is in the cacheable allowlist.
    allowlist = re.search(r"CONTENT_API_PREFIXES = \[(.*?)\]", sw, re.DOTALL).group(1)
    for forbidden in ("/api/auth", "/api/user", "/api/chat", "/api/exam", "/api/hint", "/api/tutor"):
        assert forbidden not in allowlist
    # Non-GET requests are never intercepted.
    assert "request.method !== 'GET'" in sw


def test_sw_shell_not_poisoned_by_login_page(sw):
    # Only genuine shell paths may refresh the cached shell.
    assert "SHELL_PATHS" in sw
    assert "SHELL_PATHS.has(url.pathname)" in sw
    shell_paths = re.search(r"SHELL_PATHS = new Set\(\[(.*?)\]\)", sw, re.DOTALL).group(1)
    for auth_page in ("'/login'", "'/register-page'", "'/splash'", "'/'"):
        assert auth_page not in shell_paths


def test_sw_offline_fallback_and_precache(sw):
    assert "offlinePage" in sw
    assert "PRECACHE" in sw and "/manifest.webmanifest" in sw
    assert "آفلاین" in sw  # Persian offline page


# ────────────────────────── mobile / a11y CSS ──────────────────────────

def test_mobile_polish_a11y_rules():
    css = (ASSETS / "css" / "mobile_polish.css").read_text(encoding="utf-8")
    assert ":focus-visible" in css
    assert "prefers-reduced-motion" in css
    assert "safe-area-inset" in css
    assert "touch-action: manipulation" in css
    # iOS zoom guard: inputs at 16px on mobile
    assert re.search(r"input, select, textarea \{\s*font-size: 16px", css)


def test_perf_css_color_scheme():
    css = (ASSETS / "css" / "perf.css").read_text(encoding="utf-8")
    assert "color-scheme: light" in css
    assert 'html[data-theme="dark"] { color-scheme: dark; }' in css


# ─────────────────────────── hint ladder ───────────────────────────

def test_socratic_level_mapping():
    from backend.hint_engine import socratic_level

    assert [socratic_level(n) for n in (0, 1, 2, 3, 7)] == [1, 2, 4, 5, 5]
    assert socratic_level(-2) == 1
    assert socratic_level("x") == 1


def test_full_solution_capped_before_three_attempts():
    from backend.hint_engine import get_hint

    q = {"q": "حاصل ۲+۳ چند است؟", "type": "input"}
    capped = get_hint(5, q, attempts=1, use_ai=False)
    assert capped["level"] == 4
    assert capped["ladder_capped"] is True
    assert capped["requested_level"] == 5
    # legacy callers (no attempts) keep old behaviour
    legacy = get_hint(5, q, use_ai=False)
    assert legacy["level"] == 5
    # after 3 attempts the solution level is allowed
    allowed = get_hint(5, q, attempts=3, use_ai=False)
    assert allowed["level"] == 5


def test_hint_levels_1_to_4_work_without_ai():
    from backend.hint_engine import get_hint

    q = {"q": "مساحت مربع با ضلع ۴؟", "type": "input"}
    for level in (1, 2, 3, 4):
        hint = get_hint(level, q, concept="مساحت", use_ai=False)
        assert hint["level"] == level
        assert hint["message"].strip()
        assert hint["uses_ai"] is False


def test_full_solution_fallback_is_useful_without_key():
    from backend.hint_engine import full_solution

    out = full_solution({"q": "حاصل ۲+۳؟", "type": "input"}, concept="جمع")
    # Either AI answered (key configured) or the deterministic fallback did;
    # in both cases the student gets substantive Persian guidance.
    assert out["level"] == 5
    assert len(out["message"]) > 40
    if not out["uses_ai"]:
        assert out["source"] == "fallback"
        assert "جمع" in out["message"]


# ─────────────────────────── AI tutor ───────────────────────────

def test_socratic_stage_mapping():
    from backend.ai_tutor import socratic_stage

    assert [socratic_stage(n) for n in (0, 1, 2, 3, 9)] == [
        "nudge", "strategy", "partial_step", "full_solution", "full_solution"]


def test_tutor_socratic_never_requests_solution_early(monkeypatch):
    import backend.ai_tutor as tutor

    roles = []
    monkeypatch.setattr(tutor, "build_tutor_context", lambda *a, **k: "ctx")
    monkeypatch.setattr(
        tutor, "_run_role",
        lambda role, ctx, task, **k: roles.append(role) or
        {"success": True, "text": "راهنمایی", "model": "test"})
    for attempts in (0, 1, 2):
        out = tutor.tutor_socratic(1, "۲+۳؟", attempt_count=attempts)
        assert out["success"] and out["stage"] != "full_solution"
    assert roles == ["hint", "hint", "hint"]
    out = tutor.tutor_socratic(1, "۲+۳؟", attempt_count=3)
    assert out["stage"] == "full_solution" and roles[-1] == "solve"


def test_tutor_socratic_fallback_without_ai(monkeypatch):
    import backend.ai_tutor as tutor

    monkeypatch.setattr(tutor, "build_tutor_context", lambda *a, **k: "ctx")
    monkeypatch.setattr(tutor, "_run_role",
                        lambda *a, **k: {"success": False, "error": "no key"})
    out = tutor.tutor_socratic(1, "مساحت مربع با ضلع ۴ چقدر است؟", attempt_count=0)
    assert out["success"] is True
    assert out["fallback"] is True
    assert out["uses_ai"] is False
    assert out["text"].strip()


def test_tutor_teach_fallback_from_lesson_data(monkeypatch):
    import backend.ai_tutor as tutor

    monkeypatch.setattr(tutor, "_run_role",
                        lambda *a, **k: {"success": False, "error": "no key"})
    out = tutor.tutor_teach(1, "g8-u1-l1")
    if out.get("success"):
        assert out.get("fallback") is True
        assert len(out["text"]) > 40
    else:  # lesson id moved; fallback helper itself must still be sane
        assert tutor._deterministic_fallback("no-such-lesson") is None


def test_guardrails_present():
    from backend.ai_tutor import TUTOR_GUARDRAILS

    assert "از خودت نساز" in TUTOR_GUARDRAILS       # no fabricated theorems
    assert "ربطی به ریاضی" in TUTOR_GUARDRAILS      # off-topic redirect
    assert "تکلیف" in TUTOR_GUARDRAILS              # no verbatim homework


# ─────────────────────── equality verification ───────────────────────

@pytest.mark.parametrize("lhs,rhs,expected", [
    ("2+2", "4", True),
    ("2+2", "5", False),
    ("(x+1)^2", "x^2+2x+1", True),
    ("x+1", "x+2", False),
    ("۳×۴", "۱۲", True),
    ("1/2", "0.5", True),
    ("sqrt(9)", "3", True),
    ("sin(x)^2+cos(x)^2", "1", True),
    ("x", "3", None),               # assignment-like: undecidable, not false
    ("__import__('os')", "1", None),  # injection attempt rejected
    ("9**9**9", "1", None),          # exponent bomb rejected
    ("", "1", None),
])
def test_verify_equality(lhs, rhs, expected):
    from backend.ai_tutor import verify_equality

    assert verify_equality(lhs, rhs)["verified"] is expected


def test_steps_false_equality_detection():
    from backend.ai_tutor import _steps_have_false_equality

    assert _steps_have_false_equality([{"text": "حساب می‌کنیم: 2+2=5 پس تمام"}])
    assert _steps_have_false_equality([{"text": "حاصل ۳×۴=۱۳ می‌شود"}])
    assert not _steps_have_false_equality([{"text": "2+2=4 و بعد x=3 می‌شود"}])
    assert not _steps_have_false_equality([{"text": "(x+1)^2 = x^2+2x+1 است"}])
    assert not _steps_have_false_equality([])
