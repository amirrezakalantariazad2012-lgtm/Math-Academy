"""Round-3 QA (Stream E): button-by-button inventory regression tests.

Codifies the checks from docs/qa-r3.md that PASS on the audited build, so
regressions are caught. Known-broken items are marked xfail with the exact
reason/reproduction from the QA report instead of being silently dropped.

Viewports: phone 390x844, desktop 1280x800 (RTL, fa).
"""
from __future__ import annotations

import uuid

import pytest

playwright = pytest.importorskip("playwright.sync_api")
from playwright.sync_api import sync_playwright  # noqa: E402

SECTIONS = [
    "home", "learn", "review", "tasks", "myplanner", "quiz", "proofs",
    "prediction", "challenges", "solver", "mathlab", "games", "game",
    "others", "help", "about",
]
VIEWPORTS = {
    "phone": {"width": 390, "height": 844},
    "desktop": {"width": 1280, "height": 800},
}
_ip = [200]


def _next_ip() -> str:
    _ip[0] += 1
    return f"10.90.{(_ip[0] // 250) % 250}.{(_ip[0] % 250) + 1}"


@pytest.fixture(scope="module")
def browser():
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True, args=["--no-sandbox"])
        yield b
        b.close()


def _register(page, base_url, grade="8"):
    uname = f"qa_{uuid.uuid4().hex[:8]}"
    r = page.request.post(
        f"{base_url}/register",
        data={"fullname": "تست QA", "username": uname,
              "password": "test12345", "grade": grade, "is_sampad": False},
        headers={"X-Forwarded-For": _next_ip()},
    )
    assert r.status == 200 and r.json().get("success"), r.text()
    return uname


def _login_ui(page, base_url, username, password="test12345"):
    page.context.clear_cookies()  # /register set a session cookie; force login UI
    page.goto(f"{base_url}/", wait_until="domcontentloaded")
    page.wait_for_timeout(700)
    page.fill("#username", username)
    page.fill("#password", password)
    page.evaluate("login()")
    page.wait_for_function("location.pathname.includes('dashboard')", timeout=15000)
    # First-run onboarding overlay appears a few seconds after login; skip it.
    try:
        page.wait_for_selector(".onb-overlay", timeout=9000)
        page.locator(".onb-btn.ghost").first.click(timeout=3000)
        page.wait_for_timeout(500)
    except Exception:
        pass
    page.evaluate("document.querySelector('.onb-overlay')?.remove()")


def _open(browser, live_server, vp_name):
    ctx = browser.new_context(
        bypass_csp=True,
        viewport=VIEWPORTS[vp_name],
        is_mobile=vp_name == "phone",
        has_touch=vp_name == "phone",
    )
    page = ctx.new_page()
    errors: list[str] = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.dismiss())
    uname = _register(page, live_server)
    _login_ui(page, live_server, uname)
    return ctx, page, errors


def _nav(page, name):
    page.evaluate(
        "() => { document.querySelectorAll('.ws-overlay,.onb-overlay')"
        ".forEach(e => e.remove()); }"
    )
    if name == "profile":
        page.evaluate("document.querySelector('#user-info').click()")
    else:
        page.evaluate(f"navigateToPage('{name}')")
    page.wait_for_function(f"location.hash.includes('{name}')", timeout=8000)
    page.wait_for_timeout(1400)


# ── Auth ────────────────────────────────────────────────────────────────────

def test_login_wrong_and_empty_messages(browser, live_server):
    ctx = browser.new_context(bypass_csp=True, viewport=VIEWPORTS["phone"], is_mobile=True)
    page = ctx.new_page()
    uname = _register(page, live_server)
    ctx.clear_cookies()
    page.goto(f"{live_server}/", wait_until="domcontentloaded")
    page.wait_for_timeout(700)
    page.fill("#username", uname)
    page.fill("#password", "wrong-pass-999")
    page.evaluate("login()")
    page.wait_for_timeout(1500)
    assert "اشتباه" in page.evaluate("document.querySelector('#msg').innerText")
    page.fill("#username", "")
    page.fill("#password", "")
    page.evaluate("login()")
    page.wait_for_timeout(900)
    assert "وارد کنید" in page.evaluate("document.querySelector('#msg').innerText")
    ctx.close()


def test_login_enter_key_submits(browser, live_server):
    ctx = browser.new_context(bypass_csp=True, viewport=VIEWPORTS["desktop"])
    page = ctx.new_page()
    uname = _register(page, live_server)
    ctx.clear_cookies()
    page.goto(f"{live_server}/", wait_until="domcontentloaded")
    page.wait_for_timeout(700)
    page.fill("#username", uname)
    page.fill("#password", "test12345")
    page.press("#password", "Enter")
    page.wait_for_function("location.pathname.includes('dashboard')", timeout=15000)
    ctx.close()


def test_register_validation_and_sampad_toggle(browser, live_server):
    ctx = browser.new_context(bypass_csp=True, viewport=VIEWPORTS["phone"], is_mobile=True)
    page = ctx.new_page()
    page.goto(f"{live_server}/register-page", wait_until="domcontentloaded")
    page.wait_for_timeout(800)
    page.fill("#fullname", "تست")
    page.fill("#username", "نام فارسی")
    page.fill("#password", "test12345")
    page.select_option("#grade", index=2)
    assert page.evaluate("document.querySelector('#is-sampad').checked") is False
    page.locator("text=دانش‌آموز سمپاد هستم").first.click(timeout=3000)
    assert page.evaluate("document.querySelector('#is-sampad').checked") is True
    page.evaluate("register()")
    page.wait_for_timeout(1500)
    assert "انگلیسی" in page.evaluate("document.querySelector('#msg').innerText")
    assert "register" in page.url
    ctx.close()


# ── Section inventory: render, no h-scroll, no page errors ─────────────────

@pytest.mark.parametrize("vp_name", ["phone", "desktop"])
def test_every_section_renders_without_hscroll_or_pageerror(browser, live_server, vp_name):
    ctx, page, errors = _open(browser, live_server, vp_name)
    for name in SECTIONS:
        _nav(page, name)
        state = page.evaluate(
            """() => ({
                hscroll: document.documentElement.scrollWidth - innerWidth,
                textLen: document.querySelector('#page-content')?.innerText.trim().length || 0,
                interactive: document.querySelectorAll(
                    '#page-content button, #page-content a[href], #page-content input,'
                    + ' #page-content select, #page-content textarea').length,
            })"""
        )
        assert state["hscroll"] <= 0, f"{vp_name}/{name}: horizontal scroll {state['hscroll']}px"
        assert state["textLen"] > 20, f"{vp_name}/{name}: empty content"
        if name != "tasks":  # teacher-tasks empty state has no controls by design
            assert state["interactive"] > 0, f"{vp_name}/{name}: no interactive elements"
    assert errors == [], f"{vp_name}: page errors {errors}"
    ctx.close()


@pytest.mark.parametrize("vp_name", ["phone", "desktop"])
def test_admin_and_teacher_gates_for_student(browser, live_server, vp_name):
    ctx, page, _ = _open(browser, live_server, vp_name)
    _nav(page, "teacherpanel")
    assert "فقط برای معلم" in page.evaluate(
        "document.querySelector('#page-content').innerText")
    _nav(page, "adminpanel")
    assert "دسترسی محدود" in page.evaluate(
        "document.querySelector('#page-content').innerText")
    ctx.close()


# ── Chrome: nav, theme, search ──────────────────────────────────────────────

def test_sidebar_menu_buttons_navigate_desktop(browser, live_server):
    ctx, page, _ = _open(browser, live_server, "desktop")
    for target in ["learn", "quiz", "proofs", "games", "help", "home"]:
        page.locator(f".menu-btn[data-page='{target}']").first.click(timeout=4000)
        page.wait_for_function(f"location.hash.includes('{target}')", timeout=8000)
        page.wait_for_timeout(600)
    ctx.close()


def test_bottom_nav_navigates_phone(browser, live_server):
    ctx, page, _ = _open(browser, live_server, "phone")
    for target in ["learn", "quiz", "games", "home"]:
        page.locator(f".mnav-tab[data-mnav-page='{target}']").click(timeout=4000)
        page.wait_for_function(f"location.hash.includes('{target}')", timeout=8000)
        page.wait_for_timeout(600)
    ctx.close()


@pytest.mark.parametrize("vp_name", ["phone", "desktop"])
def test_theme_toggle_and_gallery(browser, live_server, vp_name):
    ctx, page, _ = _open(browser, live_server, vp_name)
    before = page.evaluate("document.documentElement.dataset.theme")
    page.evaluate("document.querySelector('#theme-toggle').click()")
    page.wait_for_timeout(600)
    assert page.evaluate("document.documentElement.dataset.theme") != before
    page.evaluate("document.querySelector('#open-theme-gallery').click()")
    page.wait_for_timeout(900)
    assert page.evaluate(
        "[...document.querySelectorAll('.duo-tgal,[role=dialog]')]"
        ".some(e => e.getBoundingClientRect().width > 200)")
    ctx.close()


def test_global_search_finds_pythagoras(browser, live_server):
    ctx, page, _ = _open(browser, live_server, "desktop")
    page.fill("#global-search-input", "فیثاغورس")
    page.wait_for_timeout(1600)
    assert "فیثاغورس" in page.evaluate(
        "document.querySelector('#global-search-dropdown')?.innerText || ''")
    ctx.close()


# ── Core flows ──────────────────────────────────────────────────────────────

def test_help_expand_all_opens_sections(browser, live_server):
    ctx, page, _ = _open(browser, live_server, "phone")
    _nav(page, "help")
    count = ("[...document.querySelectorAll('.help-section__body')]"
             ".filter(e => e.getBoundingClientRect().height > 10).length")
    before = page.evaluate(count)
    page.evaluate(
        "([...document.querySelectorAll('.help-toolbar__btn')]"
        ".find(e => e.innerText.includes('باز کردن')))?.click()")
    page.wait_for_timeout(900)
    assert page.evaluate(count) > before
    ctx.close()


def test_solver_solves_linear_equation_socratically(browser, live_server):
    ctx, page, _ = _open(browser, live_server, "desktop")
    _nav(page, "solver")
    page.evaluate(
        """() => { const i = document.querySelector('#smartAskText');
            i.focus(); document.execCommand('selectAll');
            document.execCommand('insertText', false, '2x+4=10');
            i.dispatchEvent(new Event('input', {bubbles: true})); }""")
    page.evaluate(
        "([...document.querySelectorAll('#page-content button')]"
        ".find(e => e.innerText.trim() === 'حل کن'))?.click()")
    page.wait_for_timeout(5000)
    text = page.evaluate("document.querySelector('#page-content').innerText")
    assert "معادله" in text and "بررسی جواب من" in text
    ctx.close()


def test_quiz_start_answer_exit_dialog(browser, live_server):
    ctx, page, _ = _open(browser, live_server, "phone")
    _nav(page, "quiz")
    page.evaluate(
        "([...document.querySelectorAll('#page-content button')]"
        ".find(e => e.innerText.includes('شروع آزمون هوشمند')))?.click()")
    page.wait_for_function(
        "document.querySelector('#page-content').innerText.includes('سؤال ۱ از')",
        timeout=12000)
    page.evaluate("document.querySelector('.qrs-option')?.click()")
    page.wait_for_timeout(1100)
    assert "پاسخ‌داده" in page.evaluate(
        "document.querySelector('#page-content').innerText")
    page.evaluate(
        "([...document.querySelectorAll('#page-content button')]"
        ".find(e => e.innerText.trim() === 'خروج'))?.click()")
    page.wait_for_timeout(1200)
    assert "خروج از آزمون" in page.evaluate("document.body.innerText")
    ctx.close()


def test_planner_add_task(browser, live_server):
    ctx, page, _ = _open(browser, live_server, "desktop")
    _nav(page, "myplanner")
    page.fill("#pt-m-title", "تکلیف تست QA")
    page.evaluate(
        "([...document.querySelectorAll('#page-content button')]"
        ".find(e => e.innerText.trim() === 'افزودن تسک'))?.click()")
    page.wait_for_timeout(2000)
    assert "تکلیف تست QA" in page.evaluate(
        "document.querySelector('#page-content').innerText")
    ctx.close()


def test_worksheet_overlay_opens_and_close_button_closes(browser, live_server):
    ctx, page, _ = _open(browser, live_server, "desktop")
    page.evaluate("document.querySelector('[data-page=worksheet]')?.click()")
    page.wait_for_timeout(1500)
    assert page.evaluate(
        "(() => { const e = document.querySelector('.ws-overlay');"
        " return !!e && e.getBoundingClientRect().width > 300; })()")
    page.locator(".ws-close").click(timeout=3000)
    page.wait_for_timeout(700)
    assert page.evaluate(
        "(() => { const e = document.querySelector('.ws-overlay');"
        " return !e || e.getBoundingClientRect().width === 0"
        " || getComputedStyle(e).display === 'none'; })()")
    ctx.close()


def test_onboarding_skip_persists_after_reload(browser, live_server):
    ctx = browser.new_context(bypass_csp=True, viewport=VIEWPORTS["phone"], is_mobile=True)
    page = ctx.new_page()
    uname = _register(page, live_server)
    _login_ui(page, live_server, uname)  # skips onboarding
    page.reload(wait_until="domcontentloaded")
    page.wait_for_timeout(4500)
    assert page.evaluate("!document.querySelector('.onb-overlay')")
    ctx.close()


# ── Known-broken (docs/qa-r3.md) ────────────────────────────────────────────

@pytest.mark.xfail(reason="QA-R3 P1: .ws-overlay survives navigateToPage() and "
                          "Escape; only .ws-close dismisses it", strict=False)
def test_worksheet_overlay_closes_on_navigation(browser, live_server):
    ctx, page, _ = _open(browser, live_server, "desktop")
    page.evaluate("document.querySelector('[data-page=worksheet]')?.click()")
    page.wait_for_timeout(1500)
    page.evaluate("navigateToPage('quiz')")
    page.wait_for_timeout(1500)
    visible = page.evaluate(
        "(() => { const e = document.querySelector('.ws-overlay');"
        " return !!e && e.getBoundingClientRect().width > 300"
        " && getComputedStyle(e).display !== 'none'; })()")
    ctx.close()
    assert not visible


@pytest.mark.xfail(reason="QA-R3 P1: .pv-fab (live parrot) is under page content "
                          "(z-index auto); elementFromPoint at its centre hits "
                          ".aie-brief-item (phone) / .menu-group-title (desktop)",
                   strict=False)
@pytest.mark.parametrize("vp_name", ["phone", "desktop"])
def test_live_parrot_fab_is_topmost(browser, live_server, vp_name):
    ctx, page, _ = _open(browser, live_server, vp_name)
    page.wait_for_timeout(800)
    hit_is_fab = page.evaluate(
        """() => { const e = document.querySelector('.pv-fab');
            if (!e) return false;
            const r = e.getBoundingClientRect();
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return !!hit && (hit === e || e.contains(hit)); }""")
    ctx.close()
    assert hit_is_fab


@pytest.mark.xfail(reason="QA-R3 P2: profile keeps body[data-active-page=home] "
                          "while hash is #/profile (nav highlight/state wrong)",
                   strict=False)
def test_profile_sets_active_page(browser, live_server):
    ctx, page, _ = _open(browser, live_server, "desktop")
    _nav(page, "profile")
    active = page.evaluate("document.body.dataset.activePage")
    ctx.close()
    assert active == "profile"


@pytest.mark.xfail(reason="QA-R3 P2: touch targets <36px: .parrot-chat__full/"
                          "__live/__close 35x35 phone & 28x28 desktop, "
                          ".quiz-stepper-reset 61x32, .quiz-type-chip h=35, "
                          ".mlt-func-dot 26x26, prediction range h=34/24",
                   strict=False)
def test_no_tiny_touch_targets_on_home(browser, live_server):
    ctx, page, _ = _open(browser, live_server, "phone")
    tiny = page.evaluate(
        """() => [...document.querySelectorAll('button')]
            .filter(e => { const r = e.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && r.x < innerWidth
                    && (r.width < 36 || r.height < 36)
                    && getComputedStyle(e).opacity !== '0'; })
            .map(e => e.id || e.className)""")
    ctx.close()
    assert tiny == []
