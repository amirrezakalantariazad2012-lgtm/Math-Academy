"""Round-3 E2E: design system + Duolingo-grade bite-size lesson cards.

Covers:
- Neutral professional surfaces (no saturated page wash), SVG icons in chrome
  (sidebar / bottom nav), zero horizontal scroll on phone + laptop, dark mode.
- Lesson card flow: hook -> concept/example -> try-it (interleaved) -> recap,
  progress bar, gentle retry (first mistake costs no heart), scratch canvas
  (draw / undo / clear), resume after closing mid-lesson, completion screen.
"""
from __future__ import annotations

import re
import uuid

import pytest

playwright = pytest.importorskip("playwright.sync_api")
from playwright.sync_api import sync_playwright  # noqa: E402


@pytest.fixture(scope="module")
def browser():
    with sync_playwright() as p:
        b = p.chromium.launch(headless=True)
        yield b
        b.close()


def _login(page, base_url):
    uname = f"r3_{uuid.uuid4().hex[:8]}"
    r = page.request.post(
        f"{base_url}/register",
        data={"fullname": "دانش‌آموز تست", "username": uname,
              "password": "BrowserPass123!", "grade": "8", "is_sampad": False},
    )
    res = r.json()
    assert r.status == 200 and res.get("success"), f"register failed: {res}"
    user = res.get("user")
    if not user:
        user = page.request.get(f"{base_url}/api/user/profile").json()["user"]
    page.goto(f"{base_url}/", wait_until="domcontentloaded")
    page.evaluate(
        """(u) => {
            sessionStorage.setItem('user', JSON.stringify(u));
            localStorage.setItem('math_onboarding_done_v2_' + u.id,
                JSON.stringify({ status: 'done', at: Date.now() }));
        }""", user)
    page.goto(f"{base_url}/dashboard", wait_until="networkidle")
    page.wait_for_timeout(1200)
    return user


def _open_first_lesson(page):
    page.evaluate("window.navigateToPage && navigateToPage('learn')")
    page.wait_for_selector(".duo-node--active, .duo-node:not(.locked)", timeout=15000)
    page.wait_for_timeout(800)
    page.evaluate("""() => {
        const el = document.querySelector('.duo-node--active') ||
                   document.querySelector('.duo-node:not(.locked)');
        el.click();
    }""")
    page.wait_for_selector("#duo-player", timeout=15000)
    page.wait_for_timeout(600)


_STATE_JS = """() => {
    const p = window.__learnPlayer && window.__learnPlayer();
    if (!p) return { player: false, complete: !!document.getElementById('duo-complete') };
    const card = (p.cards || [])[p.cardIdx] || null;
    return {
        player: true,
        complete: !!document.getElementById('duo-complete'),
        phase: p.phase,
        cardKind: card && card.kind,
        cardIdx: p.cardIdx,
        totalCards: (p.cards || []).length,
        kinds: (p.cards || []).map(c => c.kind),
        hearts: p.hearts,
        results: (p.results || []).length,
        checkLabel: (document.getElementById('duo-check') || {}).textContent || '',
        feedback: (document.getElementById('duo-feedback') || {}).textContent || '',
        progress: document.getElementById('duo-progress')
            ? document.getElementById('duo-progress').getAttribute('aria-valuenow') : null,
    };
}"""

_ANSWER_JS = """() => {
    const p = window.__learnPlayer();
    const check = document.getElementById('duo-check');
    if (!p || !check) return 'none';
    if (p.phase !== 'check') { if (!check.disabled) check.click(); return 'advance:' + p.phase; }
    const ex = p.cfg.exercises[p.idx];
    if (!ex) return 'no-ex';
    const letters = ['الف', 'ب', 'ج', 'د', 'ه', 'و'];
    if (ex.type === 'mcq') {
        const ans = String(ex.answer == null ? '' : ex.answer).trim();
        let idx = letters.findIndex(L => ans === L || ans.startsWith(L + ')') || ans.startsWith(L + '-'));
        if (idx < 0 && /^\\d+$/.test(ans)) idx = parseInt(ans, 10);
        if (idx < 0) idx = (ex.options || []).findIndex(o => String(o).trim() === ans);
        if (idx < 0) idx = 0;
        const btn = document.querySelector(`#duo-answer-zone .duo-option[data-i="${idx}"]`);
        if (btn && !btn.disabled) btn.click();
        check.click();
        return 'mcq:' + idx;
    }
    if (ex.type === 'tf') {
        const a = ex.answer;
        const truthy = a === true || a === 1 || ['true', '1', 'درست', 'بله', 'صحیح'].includes(String(a).trim());
        const btn = document.querySelector(`#duo-answer-zone .duo-option[data-v="${truthy ? 1 : 0}"]`);
        if (btn && !btn.disabled) btn.click();
        check.click();
        return 'tf';
    }
    if (ex.type === 'input') {
        const input = document.getElementById('duo-input');
        if (input) {
            input.value = String(ex.answer == null ? '' : ex.answer);
            input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        check.click();
        return 'input';
    }
    if (ex.type === 'order') {
        const st = p.orderState;
        if (st) {
            const need = (ex.items || [])[st.chosen.length];
            const i = st.remaining.indexOf(need);
            const el = document.querySelector(`#order-pool [data-pick="${i}"]`);
            if (el) el.click();
            if (st.chosen.length >= (ex.items || []).length) check.click();
        }
        return 'order';
    }
    if (ex.type === 'steps') {
        const st = p.stepState;
        const step = st && (ex.steps || [])[st.idx];
        if (step) {
            const btn = document.querySelector(`#sstep-host .duo-option[data-i="${step.answer}"]`);
            if (btn && !btn.disabled) btn.click();
        }
        return 'steps';
    }
    return 'unknown:' + ex.type;
}"""


def test_design_system_chrome_phone_and_laptop(browser, live_server):
    errors = []
    for width, height in [(390, 844), (1280, 800)]:
        ctx = browser.new_context(viewport={"width": width, "height": height})
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        _login(page, live_server)
        # late-injected nav buttons (olympiad) get icons via MutationObserver sweep
        page.wait_for_function(
            """() => ![...document.querySelectorAll('.sidebar .menu-btn[data-page]')]
                .some(b => /[\\u{1F000}-\\u{1FAFF}]/u.test(b.textContent))""",
            timeout=8000)
        info = page.evaluate("""() => {
            const bg = getComputedStyle(document.body).backgroundColor;
            const m = bg.match(/\\d+/g).map(Number);
            const menuBtns = [...document.querySelectorAll('.sidebar .menu-btn[data-page]')];
            return {
                bg: m,
                dsLoaded: [...document.styleSheets].some(s => (s.href || '').includes('ds.css')),
                menuIcons: menuBtns.filter(b => b.querySelector('svg.ds-ico')).length,
                menuTotal: menuBtns.length,
                menuEmoji: menuBtns.filter(b => /[\\u{1F000}-\\u{1FAFF}]/u.test(b.textContent)).length,
                overflow: document.documentElement.scrollWidth - window.innerWidth,
                bottomNavIcons: [...document.querySelectorAll('#mobile-nav .mnav-tab__icon svg')].length,
            };
        }""")
        assert info["dsLoaded"], "ds.css not loaded"
        # neutral paper: channels close together, light
        assert max(info["bg"][:3]) - min(info["bg"][:3]) <= 14, f"saturated page wash: {info['bg']}"
        assert min(info["bg"][:3]) >= 235, f"light bg too dark: {info['bg']}"
        assert info["menuIcons"] >= 10, f"sidebar SVG icons missing: {info}"
        assert info["menuEmoji"] == 0, "emoji still in sidebar chrome"
        assert info["overflow"] <= 0, f"horizontal scroll at {width}px: {info['overflow']}"
        if width <= 720:
            assert info["bottomNavIcons"] >= 5, "bottom nav icons not SVG"
        # dark mode: deep neutral background
        page.evaluate("document.documentElement.setAttribute('data-theme', 'dark')")
        page.wait_for_timeout(300)
        dark = page.evaluate("""() => getComputedStyle(document.body).backgroundColor
            .match(/\\d+/g).map(Number)""")
        assert max(dark[:3]) <= 45, f"dark bg not dark: {dark}"
        ctx.close()
    assert not errors, f"page errors: {errors}"


def test_lesson_card_flow_retry_scratch_resume(browser, live_server):
    ctx = browser.new_context(viewport={"width": 390, "height": 844})
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    _login(page, live_server)
    _open_first_lesson(page)

    state = page.evaluate(_STATE_JS)
    assert state["player"] and state["totalCards"] >= 5, state
    kinds = state["kinds"]
    assert kinds[0] in ("hook", "resume"), f"lesson must start with hook: {kinds}"
    assert "concept" in kinds or "example" in kinds, f"no teaching cards: {kinds}"
    assert "recap" in kinds, f"no recap card: {kinds}"
    # try-it interleaved: an exercise appears before the recap
    assert kinds.index("exercise") < kinds.index("recap"), kinds
    # no wall of theory: first exercise within first 4 cards
    assert kinds.index("exercise") <= 3, f"first try-it too late: {kinds}"

    # walk to first exercise, checking one card at a time + progress grows
    seen = []
    for _ in range(12):
        state = page.evaluate(_STATE_JS)
        seen.append(state["cardKind"])
        if state["cardKind"] == "exercise" and state["phase"] == "check":
            break
        page.evaluate(_ANSWER_JS)
        page.wait_for_timeout(250)
    assert seen[0] == "hook" and "exercise" in seen, seen

    # gentle retry: answer wrong on purpose (mcq/tf/input), hearts preserved
    state = page.evaluate(_STATE_JS)
    hearts_before = state["hearts"]
    retried = page.evaluate("""() => {
        const p = window.__learnPlayer();
        const ex = p.cfg.exercises[p.idx];
        if (!['mcq', 'tf', 'input'].includes(ex.type)) return 'skip:' + ex.type;
        if (ex.type === 'input') {
            const input = document.getElementById('duo-input');
            input.value = '۹۹۹۹۹۹';
            input.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
            const letters = ['الف', 'ب', 'ج', 'د'];
            const ans = String(ex.answer == null ? '' : ex.answer).trim();
            let correct = letters.findIndex(L => ans === L || ans.startsWith(L + ')'));
            if (ex.type === 'tf') {
                const truthy = ex.answer === true || ['true', 'درست', 'بله'].includes(ans);
                document.querySelector(`#duo-answer-zone .duo-option[data-v="${truthy ? 0 : 1}"]`).click();
            } else {
                const wrong = [...document.querySelectorAll('#duo-answer-zone .duo-option')]
                    .find(b => Number(b.dataset.i) !== correct);
                wrong.click();
            }
        }
        document.getElementById('duo-check').click();
        return 'wrong-answered';
    }""")
    page.wait_for_timeout(400)
    if retried == "wrong-answered":
        state = page.evaluate(_STATE_JS)
        assert state["hearts"] == hearts_before, f"first mistake burned a heart: {state}"
        assert "دوباره" in state["feedback"] or "دوباره" in state["checkLabel"], state
        assert state["results"] == 0, f"retry must not record a result yet: {state}"

    # scratch canvas: open, draw, undo, clear, close
    page.click("#duo-scratch-btn")
    page.wait_for_selector("#ds-scratch-canvas", timeout=5000)
    box = page.locator("#ds-scratch-canvas").bounding_box()
    page.mouse.move(box["x"] + 40, box["y"] + 40)
    page.mouse.down()
    page.mouse.move(box["x"] + 140, box["y"] + 110, steps=12)
    page.mouse.up()
    page.wait_for_timeout(200)
    page.click("#ds-scratch-undo")
    page.click("#ds-scratch-clear")
    page.click("#ds-scratch-close")
    assert page.locator("#ds-scratch").count() == 0

    # answer current exercise correctly, advance a couple of cards, then close
    for _ in range(6):
        page.evaluate(_ANSWER_JS)
        page.wait_for_timeout(300)
    state = page.evaluate(_STATE_JS)
    assert state["cardIdx"] >= 2, state
    page.click("#duo-close")
    page.wait_for_timeout(500)
    assert page.locator("#duo-player").count() == 0

    # reopen: resume card offers to continue where we left off
    _open_first_lesson(page)
    state = page.evaluate(_STATE_JS)
    assert state["cardKind"] == "resume", f"expected resume card, got {state}"
    page.click("#duo-check")  # ادامه از همین‌جا
    page.wait_for_timeout(500)
    state = page.evaluate(_STATE_JS)
    assert state["cardKind"] != "resume" and state["cardIdx"] >= 2, state
    assert not errors, f"page errors: {errors}"
    ctx.close()


def test_lesson_completion_celebration(browser, live_server):
    ctx = browser.new_context(viewport={"width": 390, "height": 844})
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    _login(page, live_server)
    _open_first_lesson(page)
    # fresh start if a resume card appears
    state = page.evaluate(_STATE_JS)
    if state["cardKind"] == "resume":
        page.click("#ds-restart")
        page.wait_for_timeout(500)
    for _ in range(160):
        state = page.evaluate(_STATE_JS)
        if state["complete"]:
            break
        page.evaluate(_ANSWER_JS)
        page.wait_for_timeout(220)
    state = page.evaluate(_STATE_JS)
    assert state["complete"], f"lesson never completed: {state}"
    text = page.locator("#duo-complete").inner_text()
    assert re.search(r"XP|درس تمام شد|قلب", text), text[:300]
    assert page.locator("#duo-complete .ds-star svg, #duo-complete .ds-medal svg").count() >= 1
    overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    assert overflow <= 0
    assert not errors, f"page errors: {errors}"
    ctx.close()
