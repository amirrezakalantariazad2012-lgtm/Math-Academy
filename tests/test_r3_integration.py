"""Round-3 integration fixes: dead AI hooks removed, exam-lock UX, QA P2.

Static checks pin the frontend contracts (no POST to the 410 ai-config
endpoint, no image-generation UI, browser-TTS handling, exam-lock message
with a back-to-quiz button, inert closed panels, aria labels, touch
targets); behavioral checks exercise the backend contracts the UI now
relies on (read-only ai-config, browser-TTS payload, empty review queue
is 200 not 400, exam-locked solver returns 403 exam_locked).
"""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JS = ROOT / "frontend" / "assets" / "js"
CSS = ROOT / "frontend" / "assets" / "css"

EXAM_LOCK_MSG = "آزمون در جریان است؛ اول آزمون را تمام یا خارج شو"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


# ─── ۱) هوک‌های مردهٔ AI حذف شده‌اند ────────────────────────────────────

def test_no_frontend_post_to_ai_config():
    for name in ("admin.js", "leaderboard.js"):
        src = _read(JS / name)
        assert not re.search(
            r"ai-config['\"`][\s\S]{0,120}?method:\s*['\"]POST", src
        ), f"{name} still POSTs to /api/admin/ai-config (410)"
        assert "adm-ai-key" not in src and "ch-ai-key-input" not in src
        assert "gemini-3.5-flash-lite" in src
        assert "GEMINI_API_KEY" in src


def test_admin_ai_tab_is_read_only_status():
    src = _read(JS / "admin.js")
    assert "adm-ai-refresh" in src          # دکمهٔ زندهٔ بررسی وضعیت
    assert "adm-gk-del" not in src          # حذف کلید دیگر نیست
    assert "add_key" not in src and "remove_key" not in src


def test_leaderboard_no_image_limit_button():
    src = _read(JS / "leaderboard.js")
    assert "limit_image" not in src
    assert "image_usage" not in src
    assert "ch-ai-refresh" in src


def test_live_gemini_browser_tts_contract():
    src = _read(JS / "live_gemini.js")
    assert "audio_wav_b64" not in src
    assert "use_browser_tts" in src
    assert "speechSynthesis" in src
    assert "fa-IR" in src
    mascot = _read(JS / "mascot.js")
    assert "res.audio" not in mascot        # پاسخ متنی + TTS مرورگر


def test_chatbot_no_image_generation_ui():
    src = _read(JS / "chatbot.js")
    for dead in ("image_usage", "image_model", "generated_image",
                 "imageGenerationPending", "chat-suggestion--image",
                 "ساخت تصویر آموزشی", "سقف ساخت تصویر"):
        assert dead not in src, dead
    # چت و پیوست تصویر (خواندن) همچنان هست
    assert "sendCurrentMessage" in src
    assert "attachment" in src


# ─── ۲) قفل آزمون ───────────────────────────────────────────────────────

def test_exam_lock_message_and_back_button_everywhere():
    app = _read(JS / "app.js")
    assert EXAM_LOCK_MSG in app
    assert "showExamLockNotice" in app
    assert "exam-lock-banner" in app
    assert "بازگشت به آزمون" in app
    assert "data.exam_locked" in app        # fetch wrapper مرکزی
    for name in ("smart_solver.js", "chatbot.js", "review.js",
                 "ai_everywhere.js", "live_gemini.js"):
        src = _read(JS / name)
        assert EXAM_LOCK_MSG in src, name
        assert "بازگشت به آزمون" in src or "showExamLockNotice" in src, name
    solver = _read(JS / "smart_solver.js")
    assert "exam_locked: true" in solver    # نه «هنوز در بانک ما نیست»


# ─── ۳) QA P2 ───────────────────────────────────────────────────────────

def test_closed_panels_inert():
    mascot = _read(JS / "mascot.js")
    assert "chat.inert = true" in mascot
    assert "chat.inert = false" in mascot
    mobile = _read(JS / "mobile_nav.js")
    assert "backdrop.inert" in mobile
    assert "tabIndex = -1" in mobile
    parrot = _read(JS / "voice" / "parrot.js")
    assert "els.panel.inert" in parrot


def test_chapter_cards_keyboard_accessible():
    app = _read(JS / "app.js")
    assert 'home-chapter-card" data-chapter="${ch.num}" role="button" tabindex="0"' in app
    assert "e.key !== 'Enter' && e.key !== ' '" in app


def test_placeholder_inputs_have_aria_labels():
    checks = {
        "personal_tasks.js": ["pt-ai-goal", "pt-m-title", "pt-m-min", "pt-m-est"],
        "social_community.js": ["duel-title-inp", "duel-grade-sel"],
        "smart_solver.js": ["smartAskText"],
        "app.js": ["chat-conv-search-input", "chat-input",
                   "pred-weekly-hours", "pred-confidence", "pred-sleep",
                   "pred-prev-grade", "pred-homework", "pred-anxiety",
                   "pred-quality", "pred-phone", "pred-family", "pred-extra"],
    }
    for name, ids in checks.items():
        src = _read(JS / name)
        for el_id in ids:
            m = re.search(rf'id="{el_id}"[^>]*', src)
            assert m, (name, el_id)
            assert "aria-label=" in m.group(0), (name, el_id)


def test_my_questions_in_quiz_bundle():
    # علت مرده‌بودن تب «سوالات من»: فایلش فقط در باندل solver بود
    lazy = _read(JS / "lazy_sections.js")
    quiz_bundle = lazy.split("quiz: {", 1)[1].split("proofs: {", 1)[0]
    assert "my_questions.js" in quiz_bundle


def test_empty_states_have_cta():
    assert "myq-empty-cta" in _read(JS / "my_questions.js")
    assert "data-tt-goto" in _read(JS / "teacher_tasks.js")
    games = _read(JS / "games_hub.js")
    assert "gh-filter-note" in games and "aria-pressed" in games
    assert "faNum(allowed.length)" in games and "faNum(mine.length)" in games


def test_buttons_give_feedback():
    lb = _read(JS / "leaderboard.js")
    assert "لیدربورد تازه شد" in lb
    aie = _read(JS / "ai_everywhere.js")
    assert "در حال تحلیل…" in aie
    assert "تحلیل تازه‌ای دریافت نشد" in aie


def test_profile_active_page():
    app = _read(JS / "app.js")
    assert app.count("dataset.activePage = 'profile'") >= 3
    assert "dataset.activePage = currentPage" in app


def test_touch_targets_and_chat_sidebar_css():
    css = _read(CSS / "mobile_polish.css")
    assert ".chat-layout:not(.chat-layout--sidebar-open) .chat-sidebar" in css
    assert "visibility: hidden" in css
    for sel in (".parrot-chat__close", ".quiz-type-chip",
                ".quiz-stepper-reset", ".pt-filter-btn", ".pred-check"):
        assert sel in css, sel
    assert "min-height: 40px" in css
    mascot_css = _read(CSS / "mascot.css")
    assert "visibility: hidden" in mascot_css


# ─── رفتاری: قراردادهای بک‌اند ──────────────────────────────────────────

def test_ai_config_read_only(admin_client):
    admin_client, _admin = admin_client
    r = admin_client.get("/api/admin/ai-config")
    assert r.status_code == 200
    data = r.get_json()
    assert data["model"] == "gemini-3.5-flash-lite"
    assert "configured" in data
    assert "GEMINI_API_KEY" in data["message"]
    r2 = admin_client.post("/api/admin/ai-config", json={"action": "set"})
    assert r2.status_code == 410


def test_tts_returns_browser_tts_payload(create_user_client):
    c, _user = create_user_client()
    r = c.post("/api/ai/tts", json={"text": "سلام، دو به‌علاوهٔ دو می‌شود چهار"})
    assert r.status_code == 200
    data = r.get_json()
    assert data["use_browser_tts"] is True
    assert data["lang"] == "fa-IR"
    assert data["text"]


def test_review_start_empty_queue_is_friendly_200(create_user_client):
    c, _user = create_user_client()
    r = c.post("/api/review/start", json={})
    assert r.status_code == 200, r.get_json()
    data = r.get_json()
    assert data["success"] is False
    assert data["empty"] is True
    assert data["exercises"] == []
    assert data["error"]  # پیام دوستانه برای toast


def test_solver_exam_locked_403(create_user_client):
    from backend.exam_lock import set_exam_active

    c, user = create_user_client()
    set_exam_active(user["id"], True)
    try:
        r = c.post("/api/solver/solve", json={"text": "2x+4=10", "grade": "8"})
        assert r.status_code == 403
        assert r.get_json()["exam_locked"] is True
    finally:
        set_exam_active(user["id"], False)


def test_chat_conversation_messages_roundtrip(create_user_client):
    c, user = create_user_client()
    r = c.post("/api/chat/conversations", json={"user_id": user["id"]})
    assert r.status_code == 200, r.get_json()
    conv_id = r.get_json()["conversation"]["id"]
    r2 = c.get(f"/api/chat/conversations/{conv_id}/messages?user_id={user['id']}")
    assert r2.status_code == 200, r2.get_json()
    assert r2.get_json()["messages"] == []
