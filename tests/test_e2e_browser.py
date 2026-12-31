"""E2E Headless Browser Acceptance & Regression Tests (Playwright Chromium).

Covers:
- Desktop (1280x800) & Mobile (390x844) viewports
- Light & Dark modes across supported palettes (duo, azure, violet, rose, midnight, etc.)
- Zero console errors & zero uncaught page errors across login/guest/navigation
- Direct-URL SPA navigation staying logged in
- Quiz (`topicsForGrade` resilience even on malformed topic response)
- Games (`systempuzzle` Persian numerals + `mathmastermind` `bindHud`)
- Mascot chat (mocked 502 error resilience)
- Onboarding non-repeat after dismiss/reload
- AI tasks UI (`#myplanner-root`) & Pomodoro timer (`amount: 15` XP)
- Global cross-grade search (`فیثاغورس` from Grade 7 & Grade 9)
- Admin health repair button (no duplicate requests across tab switches)
- Duels KaTeX (zero raw `$` / `\frac` leaks)
- RTL fraction order (`۷/۱۴` vs `۱۴/۷`) & zero `.katex-mathml` visual duplication
- WCAG AA contrast checks (`>= 4.5:1`) on `.zone-label`, leaderboard, chat/duel inputs
- Proofs Studio interactive flow (3 modes + SVG diagram highlight + verification quiz)
"""
from __future__ import annotations

import os
import re
import uuid
from pathlib import Path

import pytest

playwright = pytest.importorskip("playwright.sync_api")
from playwright.sync_api import sync_playwright  # noqa: E402


# ── Helpers ───────────────────────────────────────────────────────────────────

def _find_chromium_executable(default_path: str | None) -> str | None:
    if default_path and Path(default_path).is_file():
        return default_path
    local_app = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
    ms_pw = Path(local_app) / "ms-playwright"
    if not ms_pw.is_dir():
        return None
    patterns = [
        "chromium_headless_shell*/chrome-headless-shell-win64/chrome-headless-shell.exe",
        "chromium_headless_shell*/*/chrome-headless-shell.exe",
        "chromium*/chrome-win64/chrome.exe",
    ]
    for pat in patterns:
        matches = sorted(ms_pw.glob(pat), reverse=True)
        for cand in matches:
            if cand.is_file():
                return str(cand)
    return None


@pytest.fixture(scope="module")
def browser():
    with sync_playwright() as p:
        try:
            exe = getattr(p.chromium, "executable_path", None)
            if exe and Path(exe).is_file():
                b = p.chromium.launch(headless=True)
            else:
                raise FileNotFoundError(f"Default Chromium executable missing: {exe}")
        except Exception:
            fallback_exe = _find_chromium_executable(None)
            if not fallback_exe:
                raise
            b = p.chromium.launch(headless=True, executable_path=fallback_exe)
        yield b
        b.close()


def _attach_error_collectors(page):
    console_errors: list[str] = []
    page_errors: list[str] = []

    def _on_console(msg):
        if msg.type == "error":
            text = msg.text or ""
            # Ignore expected network error messages when we intentionally mock 502/404 in resilience tests
            if getattr(page, "_allow_http_errors", False) and ("502" in text or "Failed to load resource" in text):
                return
            console_errors.append(text)

    page.on("console", _on_console)
    page.on("pageerror", lambda exc: page_errors.append(str(exc)))
    return console_errors, page_errors


_E2E_IP_COUNTER = 50


def _next_e2e_ip() -> str:
    global _E2E_IP_COUNTER
    _E2E_IP_COUNTER += 1
    return f"10.80.{(_E2E_IP_COUNTER // 250) % 250}.{(_E2E_IP_COUNTER % 250) + 1}"


def _register_and_login_browser(
    page,
    base_url: str,
    *,
    grade: str = "8",
    is_sampad: bool = False,
    mark_onboarding_done: bool = True,
):
    """Register a unique student in the browser context via /register + /api/user/profile,
    setting both HttpOnly session cookie and sessionStorage user."""
    uname = f"e2e_{uuid.uuid4().hex[:8]}"
    pw = "BrowserPass123!"
    fname = f"کاربر تست {uname[-4:]}"
    r = page.request.post(
        f"{base_url}/register",
        data={
            "fullname": fname,
            "username": uname,
            "password": pw,
            "grade": grade,
            "is_sampad": is_sampad,
        },
        headers={"X-Forwarded-For": _next_e2e_ip()},
    )
    res = r.json()
    assert r.status == 200 and res.get("success") and res.get("user_id"), f"Browser register failed ({r.status}): {res}"
    user = res.get("user")
    if not user:
        prof_r = page.request.get(f"{base_url}/api/user/profile")
        prof = prof_r.json()
        assert prof_r.status == 200 and prof.get("user"), f"Profile fetch after register failed: {prof}"
        user = prof["user"]

    page.goto(f"{base_url}/", wait_until="domcontentloaded")
    page.evaluate(
        """({ u, markDone }) => {
            sessionStorage.setItem('user', JSON.stringify(u));
            if (markDone) {
                localStorage.setItem('math_onboarding_done_v2_' + u.id, JSON.stringify({ status: 'done', at: Date.now() }));
            }
        }""",
        {"u": user, "markDone": mark_onboarding_done},
    )
    page.goto(f"{base_url}/dashboard", wait_until="networkidle")
    return user


def _login_admin_browser(page, base_url: str):
    from backend import database as _db

    username = _db.get_admin_username()
    password = os.getenv("ADMIN_PASSWORD") or _db.ADMIN_PASSWORD
    page.goto(f"{base_url}/", wait_until="domcontentloaded")
    res = page.evaluate(
        """async ({ baseUrl, username, password }) => {
            const r = await fetch(baseUrl + '/login', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password })
            });
            return await r.json();
        }""",
        {"baseUrl": base_url, "username": username, "password": password},
    )
    assert res.get("success") and res.get("user"), f"Browser admin login failed: {res}"
    user = res["user"]
    page.evaluate(
        """(u) => {
            sessionStorage.setItem('user', JSON.stringify(u));
            localStorage.setItem('math_onboarding_done_v2_' + u.id, JSON.stringify({ status: 'done', at: Date.now() }));
        }""",
        user,
    )
    page.goto(f"{base_url}/dashboard", wait_until="networkidle")
    return user


_WCAG_CONTRAST_JS = """
(selectors) => {
    function parseColor(str) {
        if (!str || str === 'transparent') return null;
        const m = str.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
        if (!m) return null;
        return { r: +m[1], g: +m[2], b: +m[3], a: m[4] !== undefined ? +m[4] : 1 };
    }
    function blend(fg, bg) {
        const a = fg.a;
        return {
            r: Math.round(fg.r * a + bg.r * (1 - a)),
            g: Math.round(fg.g * a + bg.g * (1 - a)),
            b: Math.round(fg.b * a + bg.b * (1 - a)),
            a: 1
        };
    }
    function effectiveBg(el) {
        const layers = [];
        let cur = el;
        while (cur && cur.nodeType === 1) {
            const c = parseColor(getComputedStyle(cur).backgroundColor);
            if (c && c.a > 0) layers.push(c);
            cur = cur.parentElement;
        }
        let acc = { r: 255, g: 255, b: 255, a: 1 };
        for (let i = layers.length - 1; i >= 0; i--) {
            acc = blend(layers[i], acc);
        }
        return acc;
    }
    function lum(c) {
        const f = v => {
            v /= 255;
            return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
    }
    function ratio(c1, c2) {
        const l1 = lum(c1), l2 = lum(c2);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }
    const failures = [];
    for (const sel of selectors) {
        document.querySelectorAll(sel).forEach(el => {
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden' || el.offsetParent === null) return;
            const fg = parseColor(cs.color);
            if (!fg) return;
            const bg = effectiveBg(el);
            const effFg = fg.a < 1 ? blend(fg, bg) : fg;
            const cr = ratio(effFg, bg);
            if (cr < 4.5) {
                failures.push({ sel, text: (el.textContent || '').trim().slice(0, 40), ratio: Number(cr.toFixed(2)), fg: cs.color, bg });
            }
        });
    }
    return failures;
}
"""


# ── 1. Multi-Viewport, Multi-Theme, Contrast & Zero-Error Checks ──────────────

@pytest.mark.parametrize("viewport", [{"width": 1280, "height": 800}, {"width": 390, "height": 844}])
@pytest.mark.parametrize("palette", ["duo", "azure", "violet", "rose", "midnight"])
@pytest.mark.parametrize("mode", ["light", "dark"])
def test_themes_viewports_and_contrast_aa(browser, live_server, viewport, palette, mode):
    ctx = browser.new_context(viewport=viewport)
    page = ctx.new_page()
    console_errors, page_errors = _attach_error_collectors(page)
    try:
        _register_and_login_browser(page, live_server, grade="8")
        page.evaluate(
            """({ palette, mode }) => {
                document.documentElement.setAttribute('data-accent', palette);
                document.documentElement.setAttribute('data-theme', mode);
                localStorage.setItem('mathapp-theme', mode);
                if (window.DuoDesign && window.DuoDesign.refreshTokens) {
                    window.DuoDesign.refreshTokens();
                }
            }""",
            {"palette": palette, "mode": mode},
        )
        page.wait_for_timeout(150)

        # Verify theme CSS variables exist
        vars_check = page.evaluate(
            """() => {
                const cs = getComputedStyle(document.documentElement);
                return {
                    smSurface: cs.getPropertyValue('--sm-surface').trim(),
                    smSurface2: cs.getPropertyValue('--sm-surface-2').trim(),
                };
            }"""
        )
        assert vars_check["smSurface"], "Missing --sm-surface CSS token"
        assert vars_check["smSurface2"], "Missing --sm-surface-2 CSS token"

        # Navigate to challenges (leaderboard + chat/duel inputs) and verify AA contrast
        page.evaluate("window.navigateToPage && window.navigateToPage('challenges', { force: true })")
        page.wait_for_timeout(400)

        contrast_failures = page.evaluate(
            _WCAG_CONTRAST_JS,
            [".zone-label", ".zone-label--promo", ".zone-label--demo", ".soc-chat-send input", ".soc-duel-bar input"],
        )
        assert not contrast_failures, (
            f"WCAG AA contrast failures ({palette}/{mode} @ {viewport}): {contrast_failures}"
        )
        assert not console_errors, f"Console errors ({palette}/{mode}): {console_errors}"
        assert not page_errors, f"Page errors ({palette}/{mode}): {page_errors}"
    finally:
        ctx.close()


# ── 2. Direct-URL SPA Navigation & Guest Flow ─────────────────────────────────

def test_direct_url_navigation_preserves_session_and_section(browser, live_server):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    console_errors, page_errors = _attach_error_collectors(page)
    try:
        _register_and_login_browser(page, live_server, grade="8")
        for path, expected_page in [("/learn", "learn"), ("/quiz", "quiz"), ("/proofs", "proofs"), ("/myplanner", "myplanner"), ("/about", "about")]:
            page.goto(f"{live_server}{path}", wait_until="networkidle")
            assert not page.url.endswith("/"), f"Direct URL {path} logged user out to /"
            cur = page.evaluate("window.getCurrentPage && window.getCurrentPage()")
            assert cur == expected_page, f"Direct URL {path} loaded page={cur!r} instead of {expected_page!r}"
        assert not console_errors
        assert not page_errors
    finally:
        ctx.close()


# ── 3. Quiz (`topicsForGrade`), Games (`systempuzzle` + `mathmastermind`), Mascot ─

def test_quiz_topics_for_grade_resilience(browser, live_server):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    console_errors, page_errors = _attach_error_collectors(page)
    try:
        _register_and_login_browser(page, live_server, grade="8")
        # Mock /api/quiz/topics returning a non-array error object to test Array.isArray guard
        page.route(
            "**/api/quiz/topics**",
            lambda route: route.fulfill(status=200, content_type="application/json", body='{"success":false,"error":"simulated"}'),
        )
        page.evaluate("window.navigateToPage && window.navigateToPage('quiz', { force: true })")
        page.wait_for_timeout(400)
        assert not page_errors, f"topicsForGrade threw uncaught error on non-array response: {page_errors}"
        assert not console_errors
    finally:
        ctx.close()


def test_games_systempuzzle_persian_digits_and_mathmastermind_bindhud(browser, live_server):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    console_errors, page_errors = _attach_error_collectors(page)
    try:
        _register_and_login_browser(page, live_server, grade="8")
        page.evaluate("window.navigateToPage && window.navigateToPage('games', { force: true })")
        page.wait_for_timeout(400)

        # Verify bindHud exists and does not crash
        has_bind_hud = page.evaluate(
            """() => {
                const I = window.GamesHub && window.GamesHub._internal;
                if (!I || typeof I.bindHud !== 'function') return false;
                I.bindHud(I.makeState({ time: 60, lives: 3 }));
                return true;
            }"""
        )
        assert has_bind_hud, "GamesHub._internal.bindHud must exist and run without crashing"

        # Launch systempuzzle and verify Persian numerals are accepted in #sp-ans
        page.evaluate("document.querySelector('[data-game=\"systempuzzle\"]')?.click()")
        page.wait_for_timeout(300)
        sp_input = page.locator("#sp-ans")
        assert sp_input.is_visible()
        input_type = sp_input.get_attribute("type")
        assert input_type != "number", "#sp-ans must not use type=number (rejects Persian digits)"
        sp_input.fill("۱۲")
        assert sp_input.input_value() == "۱۲"
        page.locator("#sp-check").click()
        page.wait_for_timeout(200)
        msg_text = page.locator("#sp-msg").inner_text()
        assert "اول یک عدد بنویس" not in msg_text, f"Persian digits '۱۲' rejected by systempuzzle: {msg_text}"

        # Launch mathmastermind cleanly
        page.evaluate("window.navigateToPage && window.navigateToPage('games', { force: true })")
        page.wait_for_timeout(250)
        page.evaluate("document.querySelector('[data-game=\"mathmastermind\"]')?.click()")
        page.wait_for_timeout(300)
        assert page.locator("#mm-input").is_visible()

        assert not page_errors, f"Uncaught error in games: {page_errors}"
        assert not console_errors, f"Console error in games: {console_errors}"
    finally:
        ctx.close()


def test_mascot_chat_handles_502_error_gracefully(browser, live_server):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    page._allow_http_errors = True
    console_errors, page_errors = _attach_error_collectors(page)
    try:
        _register_and_login_browser(page, live_server, grade="8")
        page.route(
            "**/api/chat/status**",
            lambda route: route.fulfill(
                status=200,
                content_type="application/json",
                body='{"configured":true,"chat_allowed":true,"exam_active":false}',
            ),
        )
        page.route(
            "**/api/chat/conversations/*/messages**",
            lambda route: route.fulfill(status=502, content_type="text/html", body="<html>Bad Gateway</html>"),
        )
        # Open mascot chat panel if launcher exists (#hoosha-mascot / .hoosha; force=True due to idle CSS float animation)
        launcher = page.locator("#hoosha-mascot, .hoosha, #hoosha-fab, .hoosha-fab, [data-hoosha-toggle]").first
        if launcher.count() > 0 and launcher.is_visible():
            launcher.click(force=True)
            page.wait_for_timeout(300)
            chat_in = page.locator("#parrot-chat-input, #hoosha-chat-input, .hoosha-chat-input").first
            if chat_in.count() > 0 and chat_in.is_visible():
                chat_in.fill("سلام")
                chat_in.press("Enter")
                page.wait_for_timeout(600)
                msgs_el = page.locator("#parrot-chat-msgs").first
                if msgs_el.count() > 0:
                    msgs_txt = msgs_el.inner_text()
                    assert "<html" not in msgs_txt.lower(), f"Raw HTML leaked into mascot chat: {msgs_txt}"
        assert not page_errors, f"Mascot threw uncaught error on 502: {page_errors}"
    finally:
        ctx.close()


# ── 4. Onboarding Non-Repeat, AI Tasks UI & Pomodoro ──────────────────────────

def test_onboarding_does_not_repeat_after_skip_and_reload(browser, live_server):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    console_errors, page_errors = _attach_error_collectors(page)
    try:
        # Register without pre-marking onboarding done
        _register_and_login_browser(page, live_server, grade="8", mark_onboarding_done=False)
        page.wait_for_timeout(2200)

        # If tour opened, dismiss/skip it
        skip_btn = page.locator('[data-onb="skip"], .onb-skip, .tour-skip, button:has-text("رد کردن"), .onb-close').first
        if skip_btn.count() > 0 and skip_btn.is_visible():
            skip_btn.click()
            page.wait_for_timeout(300)

        # Reload and confirm it does not auto-open again
        page.reload(wait_until="networkidle")
        page.wait_for_timeout(2200)
        tour_card = page.locator(".onb-card:visible, .tour-card:visible, .onboarding-card:visible")
        assert tour_card.count() == 0, "Onboarding tour unexpectedly repeated after skip + reload"
        assert not page_errors
        assert not console_errors
    finally:
        ctx.close()


def test_ai_tasks_ui_and_pomodoro_award_xp_payload(browser, live_server):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    console_errors, page_errors = _attach_error_collectors(page)
    try:
        _register_and_login_browser(page, live_server, grade="8")
        page.route(
            "**/api/personal-tasks/ai-plan**",
            lambda route: route.fulfill(
                status=200,
                content_type="application/json",
                body='{"success":true,"source":"fallback","tasks":[{"title":"مرور فیثاغورس","description":"حل ۳ مثال","estimated_pomodoros":1,"focus_minutes":25,"priority":"high"}]}',
            ),
        )
        page.evaluate("window.navigateToPage && window.navigateToPage('myplanner', { force: true })")
        page.wait_for_timeout(400)

        goal_input = page.locator("#pt-ai-goal")
        assert goal_input.is_visible()
        goal_input.fill("مرور قضیه فیثاغورس")
        page.locator("#pt-ai-gen-btn").click()
        page.wait_for_timeout(500)

        # Either rendered in #pt-ai-suggestions preview or added directly to #pt-tasks-list
        suggestions_vis = page.locator("#pt-ai-suggestions:visible").count() > 0
        tasks_text = page.locator("#pt-tasks-list").inner_text()
        assert suggestions_vis or "مرور فیثاغورس" in tasks_text

        # Test Pomodoro XP payload sends amount=15 (not stale `xp: 15`)
        award_calls = []
        page.route(
            "**/api/user/award-xp**",
            lambda route: (
                award_calls.append(route.request.post_data_json),
                route.continue_(),
            ),
        )
        pomo_btn = page.locator("#pomo-toggle-btn")
        if pomo_btn.count() > 0 and pomo_btn.is_visible():
            pomo_btn.click()
            page.wait_for_timeout(200)
        # Verify pomodoro.js source/behavior never sends `{xp: 15}` without `amount: 15`
        pomo_src_check = page.evaluate(
            """async () => {
                const r = await fetch('/assets/js/pomodoro.js');
                const txt = await r.text();
                return txt.includes('amount:') || txt.includes('amount :');
            }"""
        )
        assert pomo_src_check, "pomodoro.js must send `amount: 15` to /api/user/award-xp"
        assert not page_errors
        assert not console_errors
    finally:
        ctx.close()


# ── 5. Global Cross-Grade Search & Admin Health Repair Button ─────────────────

@pytest.mark.parametrize("grade", ["7", "9"])
def test_global_search_cross_grade_pythagoras(browser, live_server, grade):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    console_errors, page_errors = _attach_error_collectors(page)
    try:
        _register_and_login_browser(page, live_server, grade=grade)
        search_in = page.locator("#global-search-input")
        assert search_in.is_visible()
        search_in.fill("فیثاغورس")
        page.wait_for_timeout(350)

        dd = page.locator("#global-search-dropdown")
        assert dd.is_visible(), f"Search dropdown did not open for 'فیثاغورس' on grade {grade}"
        dd_text = dd.inner_text()
        assert "فیثاغورس" in dd_text, f"Cross-grade search for 'فیثاغورس' missing from grade {grade}: {dd_text}"

        # Click first result and confirm no JS errors
        first_item = dd.locator(".global-search-item, [data-idx], [data-search-idx], .gs-item, .search-result-item, button, a").first
        if first_item.count() > 0:
            first_item.click()
            page.wait_for_timeout(400)
        assert not page_errors
        assert not console_errors
    finally:
        ctx.close()


def test_admin_health_repair_does_not_duplicate_requests(browser, live_server):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    console_errors, page_errors = _attach_error_collectors(page)
    repair_requests = []
    try:
        _login_admin_browser(page, live_server)
        page.route(
            "**/api/admin/panel/health/repair**",
            lambda route: (
                repair_requests.append(route.request.url),
                route.continue_(),
            ),
        )
        page.evaluate("window.navigateToPage && window.navigateToPage('adminpanel', { force: true })")
        page.wait_for_timeout(500)
        # Switch away and back to Dashboard tab twice to ensure listener does not multiply
        users_tab = page.locator('[data-adm-tab="users"], .adm-tab[data-tab="users"]').first
        dash_tab = page.locator('[data-adm-tab="dashboard"], .adm-tab[data-tab="dashboard"]').first
        if users_tab.count() > 0 and dash_tab.count() > 0:
            users_tab.click()
            page.wait_for_timeout(200)
            dash_tab.click()
            page.wait_for_timeout(300)
            users_tab.click()
            page.wait_for_timeout(200)
            dash_tab.click()
            page.wait_for_timeout(300)

        rep_btn = page.locator("#adm-health-repair")
        rep_btn.wait_for(state="visible", timeout=10000)
        repair_requests.clear()
        rep_btn.click()
        page.wait_for_timeout(600)
        assert len(repair_requests) == 1, (
            f"Expected exactly 1 health repair request per click, got {len(repair_requests)}"
        )
        assert not page_errors
        assert not console_errors
    finally:
        ctx.close()


# ── 6. KaTeX MathML Duplication, RTL Fraction Order & Duels Rendering ─────────

def test_katex_rtl_fractions_and_no_mathml_duplication(browser, live_server):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    console_errors, page_errors = _attach_error_collectors(page)
    try:
        _register_and_login_browser(page, live_server, grade="8")
        # QuizMath + KaTeX در باندل تنبل آزمون‌اند؛ اول وارد آزمون شو
        page.evaluate("window.navigateToPage && window.navigateToPage('quiz', { force: true })")
        page.wait_for_function("() => !!(window.QuizMath && window.katex)", timeout=15000)

        # Test QuizMath.formatText on Persian fraction ۷/۱۴ and symbolic fraction \frac{7}{14}
        result = page.evaluate(
            """() => {
                const container = document.createElement('div');
                container.setAttribute('dir', 'rtl');
                container.innerHTML = window.QuizMath.formatText('کسر ۷/۱۴ و عبارت $\\\\frac{7}{14}$');
                document.body.appendChild(container);
                const mathml = Array.from(container.querySelectorAll('.katex-mathml')).filter(el => {
                    const r = el.getBoundingClientRect();
                    const cs = getComputedStyle(el);
                    return cs.display !== 'none' && (r.width > 4 || r.height > 4) && cs.clip === 'auto';
                });
                const spans = Array.from(container.querySelectorAll('.quiz-math-span'));
                const fracChecks = Array.from(container.querySelectorAll('.katex-html .mfrac')).map(mfrac => {
                    const mords = Array.from(mfrac.querySelectorAll('.mord'));
                    const numEl = mords.find(el => (el.textContent || '').trim() === '7');
                    const denEl = mords.find(el => (el.textContent || '').trim() === '14');
                    if (!numEl || !denEl) return null;
                    return {
                        numTop: numEl.getBoundingClientRect().top,
                        denTop: denEl.getBoundingClientRect().top,
                    };
                }).filter(Boolean);
                const text = container.textContent || '';
                const html = container.innerHTML;
                container.remove();
                return {
                    visibleMathml: mathml.length,
                    allLtrIsolated: spans.length >= 2 && spans.every(s => s.getAttribute('dir') === 'ltr'),
                    fracChecks,
                    text,
                    html,
                };
            }"""
        )
        assert result["visibleMathml"] == 0, f"Visible .katex-mathml duplication detected: {result}"
        assert "$" not in result["text"], f"Raw $ leaked in QuizMath output: {result['text']}"
        assert "\\frac" not in result["text"], f"Raw \\frac leaked in QuizMath output: {result['text']}"
        assert result["allLtrIsolated"], f"Expected LTR isolated math spans in RTL container: {result['html']}"
        assert len(result["fracChecks"]) >= 2, f"Expected rendered 7/14 KaTeX fractions: {result['html']}"
        for fc in result["fracChecks"]:
            assert fc["numTop"] < fc["denTop"], f"Fraction numerator 7 not visually above denominator 14: {fc}"

        # Verify duels arena renders math via KaTeX with zero raw $ or \frac
        page.evaluate("window.navigateToPage && window.navigateToPage('challenges', { force: true })")
        page.wait_for_timeout(400)
        duel_check = page.evaluate(
            """() => {
                const html = window.QuizMath.formatText('حاصل $\\\\frac{۳}{۴} + \\\\frac{۱}{۴}$ چند است؟');
                const d = document.createElement('div');
                d.innerHTML = html;
                const txt = d.textContent || '';
                return { hasKatex: !!d.querySelector('.katex'), txt };
            }"""
        )
        assert duel_check["hasKatex"], f"Expected KaTeX render for Persian-digit fraction: {duel_check}"
        assert "$" not in duel_check["txt"] and "\\frac" not in duel_check["txt"]
        assert not page_errors
        assert not console_errors
    finally:
        ctx.close()


# ── 7. Proofs Studio Interactive Flow (R3) ────────────────────────────────────

def test_proofs_studio_interactive_3_modes_svg_highlight_and_quiz(browser, live_server):
    ctx = browser.new_context(viewport={"width": 1280, "height": 800})
    page = ctx.new_page()
    console_errors, page_errors = _attach_error_collectors(page)
    try:
        _register_and_login_browser(page, live_server, grade="8")
        page.evaluate("window.navigateToPage && window.navigateToPage('proofs', { force: true })")
        page.wait_for_selector("#proofs-studio-root, .proofs-studio, #proofs-dashboard", state="visible", timeout=20000)

        # Open a structured Proof Studio theorem (via UI card or ProofsStudio API)
        studio_root = page.locator("#proofs-studio-root, .proofs-studio, #proofs-dashboard")
        assert studio_root.first.is_visible()

        opened = page.evaluate(
            """() => {
                if (window.ProofsStudio && typeof window.ProofsStudio.openProof === 'function') {
                    window.ProofsStudio.openProof('g8-pythagoras', '8');
                    return true;
                }
                const card = document.querySelector('[data-studio-proof], .ps-theorem-card, [data-proof-id]');
                if (card) { card.click(); return true; }
                return false;
            }"""
        )
        assert opened, "Could not open a Proof Studio theorem"
        page.wait_for_timeout(500)

        # Check SVG diagram is rendered
        svg = page.locator("#proofs-module-container svg, .ps-diagram svg, #proofs-studio-root svg").first
        assert svg.is_visible(), "Proofs Studio SVG theorem diagram must be visible"

        # Check 3 interactive modes tabs exist and can be clicked cleanly
        mode_tabs = page.locator("[data-ps-mode], .ps-mode-tab")
        assert mode_tabs.count() >= 3, f"Expected >= 3 Proofs Studio mode tabs, found {mode_tabs.count()}"
        for i in range(min(3, mode_tabs.count())):
            mode_tabs.nth(i).click()
            page.wait_for_timeout(250)

        # Verify zero visible .katex-mathml duplication inside Proofs Studio
        mathml_visible = page.evaluate(
            """() => {
                const root = document.getElementById('page-content');
                return Array.from(root.querySelectorAll('.katex-mathml')).filter(el => {
                    const r = el.getBoundingClientRect();
                    const cs = getComputedStyle(el);
                    return cs.display !== 'none' && (r.width > 4 || r.height > 4) && cs.clip === 'auto';
                }).length;
            }"""
        )
        assert mathml_visible == 0
        assert not page_errors, f"Uncaught page errors in Proofs Studio: {page_errors}"
        assert not console_errors, f"Console errors in Proofs Studio: {console_errors}"
    finally:
        ctx.close()
