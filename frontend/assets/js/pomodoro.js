/**
 * pomodoro.js — تایمر شناور پومودورو با قابلیت جابه‌جایی و انتخاب هر زمان دلخواه
 */
(function () {
    'use strict';

    const STORE_KEY = 'math_pomodoro_v2';
    const MODES = {
        focus: { label: 'تمرکز عمیق', minutes: 25 },
        short: { label: 'استراحت کوتاه', minutes: 5 },
        long: { label: 'استراحت بلند', minutes: 15 },
        custom: { label: 'زمان دلخواه', minutes: 30 },
    };

    const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
    const fa = (n) => String(n).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
    const fmt = (sec) => {
        const s = Math.max(0, Math.floor(sec));
        const m = Math.floor(s / 60);
        const r = s % 60;
        return `${fa(String(m).padStart(2, '0'))}:${fa(String(r).padStart(2, '0'))}`;
    };

    function loadState() {
        try {
            const raw = localStorage.getItem(STORE_KEY);
            if (raw) {
                const st = JSON.parse(raw);
                if (st && MODES[st.mode]) return st;
            }
        } catch {}
        return {
            mode: 'focus',
            customMinutes: 30,
            remaining: MODES.focus.minutes * 60,
            running: false,
            endAt: null,
            sessions: 0,
            lastTick: Date.now(),
            pos: null,
            activeTaskId: null,
            activeTaskTitle: '',
        };
    }

    let state = loadState();
    if (state.running) {
        if (state.endAt) {
            state.remaining = Math.max(0, Math.ceil((Number(state.endAt) - Date.now()) / 1000));
        } else if (state.lastTick) {
            const elapsed = Math.floor((Date.now() - state.lastTick) / 1000);
            state.remaining = Math.max(0, state.remaining - elapsed);
            state.endAt = Date.now() + state.remaining * 1000;
        }
        if (state.remaining === 0) {
            state.running = false;
            state.endAt = null;
        }
    }

    function saveState() {
        try {
            state.lastTick = Date.now();
            localStorage.setItem(STORE_KEY, JSON.stringify(state));
        } catch {}
    }

    let timerId = null;

    async function rewardFocusSession() {
        state.sessions += 1;
        const linkedTaskId = state.activeTaskId;
        const linkedTitle = state.activeTaskTitle;
        saveState();
        if (linkedTaskId && window.PersonalTasks && typeof window.PersonalTasks.recordPomodoro === 'function') {
            try { await window.PersonalTasks.recordPomodoro(linkedTaskId); } catch {}
        }
        try {
            const u = (typeof getCurrentUser === 'function' ? getCurrentUser() : null)
                || JSON.parse(sessionStorage.getItem('user') || localStorage.getItem('user') || 'null');
            if (u && u.id > 0 && !u.is_guest && !(typeof isGuestUser === 'function' && isGuestUser(u))) {
                const res = await fetch('/api/user/award-xp', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        user_id: u.id,
                        amount: 15,
                        reason: 'pomodoro_focus',
                        activity_id: `pomo_${Date.now()}`,
                    }),
                });
                const d = await res.json().catch(() => ({}));
                if (res.ok && d && typeof d.xp === 'number') {
                    if (typeof setCurrentUser === 'function') {
                        setCurrentUser({ ...u, xp: d.xp });
                    } else {
                        u.xp = d.xp;
                        sessionStorage.setItem('user', JSON.stringify(u));
                    }
                    window.dispatchEvent(new CustomEvent('hud:refresh'));
                }
            }
        } catch {}
        if (typeof showAppAlert === 'function') {
            const extra = linkedTitle ? ` (تسک: ${linkedTitle})` : '';
            showAppAlert(`یک دور تمرکز پومودورو کامل شد!${extra} (+۱۵ XP)`, 'آفرین!', 'success');
        }
    }

    function modeMinutes(mode) {
        if (mode === 'custom') return Math.max(1, Math.min(180, Number(state.customMinutes) || 30));
        return MODES[mode]?.minutes || 25;
    }

    function tick() {
        if (!state.running) return;
        if (!state.endAt) {
            state.endAt = Date.now() + Math.max(0, state.remaining) * 1000;
        }
        state.remaining = Math.max(0, Math.ceil((state.endAt - Date.now()) / 1000));
        if (state.remaining > 0) {
            saveState();
            updateUI();
        } else {
            state.running = false;
            state.endAt = null;
            clearInterval(timerId);
            timerId = null;
            if (state.mode === 'focus' || state.mode === 'custom') {
                rewardFocusSession();
                state.mode = state.sessions % 4 === 0 ? 'long' : 'short';
            } else {
                state.mode = 'focus';
            }
            state.remaining = modeMinutes(state.mode) * 60;
            saveState();
            updateUI();
        }
    }

    function ensureTimerLoop() {
        if (state.running && !timerId) {
            if (!state.endAt) state.endAt = Date.now() + Math.max(0, state.remaining) * 1000;
            timerId = setInterval(tick, 1000);
        } else if (!state.running && timerId) {
            clearInterval(timerId);
            timerId = null;
        }
    }

    function updateUI() {
        const toggleBtn = document.getElementById('pomo-toggle-btn');
        if (toggleBtn) {
            toggleBtn.textContent = state.running
                ? `🍅 پومودورو (${fmt(state.remaining)})`
                : '🍅 تایمر پومودورو';
        }
        const mini = document.getElementById('pomo-mini-pill');
        const card = document.getElementById('pomo-card');
        if (mini && card) {
            mini.hidden = !(state.running && card.hidden);
            mini.textContent = `🍅 ${fmt(state.remaining)}`;
        }
        const timeEl = document.getElementById('pomo-time');
        const modeEl = document.getElementById('pomo-mode-label');
        const startEl = document.getElementById('pomo-start');
        const sessEl = document.getElementById('pomo-sessions');
        if (timeEl) timeEl.textContent = fmt(state.remaining);
        if (modeEl) modeEl.textContent = (MODES[state.mode] || MODES.focus).label;
        if (startEl) startEl.textContent = state.running ? '⏸ توقف' : '▶ شروع';
        if (sessEl) sessEl.textContent = `دورهای کامل‌شده: ${fa(state.sessions)}`;
        const activeLabel = document.getElementById('pomo-active-task-label');
        if (activeLabel) {
            activeLabel.textContent = state.activeTaskTitle ? `🎯 ${state.activeTaskTitle}` : 'بدون تسک متصل (آزاد)';
        }
        const sel = document.getElementById('pomo-task-select');
        if (sel) {
            sel.value = state.activeTaskId ? String(state.activeTaskId) : '';
        }
        document.querySelectorAll('[data-pomo-mode]').forEach((b) => {
            b.classList.toggle('is-active', b.getAttribute('data-pomo-mode') === state.mode);
        });
    }

    function refreshTaskOptions() {
        const sel = document.getElementById('pomo-task-select');
        if (!sel) return;
        const tasks = (window.PersonalTasks && typeof window.PersonalTasks.getTasks === 'function')
            ? window.PersonalTasks.getTasks().filter((t) => t.status !== 'done')
            : [];
        const curId = state.activeTaskId ? String(state.activeTaskId) : '';
        sel.innerHTML = `<option value="">— انتخاب تسک شخصی (اختیاری) —</option>` +
            tasks.map((t) => `<option value="${t.id}">${String(t.title).slice(0, 42)} (${fa(t.completed_pomodoros || 0)}/${fa(t.estimated_pomodoros || 1)})</option>`).join('');
        if (curId && tasks.some((t) => String(t.id) === curId)) {
            sel.value = curId;
        } else if (curId) {
            state.activeTaskId = null;
            state.activeTaskTitle = '';
            saveState();
        }
    }

    function makeDraggable(panel, handle) {
        if (!panel || !handle) return;
        handle.style.cursor = 'grab';
        let sx = 0, sy = 0, ox = 0, oy = 0, dx = 0, dy = 0, dragging = false;
        handle.addEventListener('pointerdown', (e) => {
            if (e.target.closest('button, input, select')) return;
            dragging = true;
            handle.style.cursor = 'grabbing';
            const r = panel.getBoundingClientRect();
            sx = e.clientX; sy = e.clientY;
            ox = r.left; oy = r.top;
            dx = 0; dy = 0;
            panel.style.left = `${ox}px`;
            panel.style.top = `${oy}px`;
            panel.style.right = 'auto';
            panel.style.bottom = 'auto';
            panel.style.insetInlineStart = 'auto';
            panel.style.insetInlineEnd = 'auto';
            panel.style.willChange = 'transform';
            try { handle.setPointerCapture(e.pointerId); } catch {}
        });
        handle.addEventListener('pointermove', (e) => {
            if (!dragging) return;
            const rawDx = e.clientX - sx;
            const rawDy = e.clientY - sy;
            const nx = Math.max(8, Math.min(window.innerWidth - panel.offsetWidth - 8, ox + rawDx));
            const ny = Math.max(8, Math.min(window.innerHeight - panel.offsetHeight - 8, oy + rawDy));
            dx = nx - ox;
            dy = ny - oy;
            panel.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
        });
        const stop = () => {
            if (!dragging) return;
            dragging = false;
            handle.style.cursor = 'grab';
            panel.style.transform = '';
            panel.style.willChange = 'auto';
            panel.style.left = `${Math.round(ox + dx)}px`;
            panel.style.top = `${Math.round(oy + dy)}px`;
            state.pos = { left: panel.style.left, top: panel.style.top };
            saveState();
        };
        handle.addEventListener('pointerup', stop);
        handle.addEventListener('pointercancel', stop);
    }

    function mountPomodoro() {
        const soundBtn = document.getElementById('sound-toggle');
        if (!soundBtn || document.getElementById('pomo-toggle-btn')) return;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'pomo-toggle-btn';
        btn.className = 'menu-btn theme-toggle-btn';
        btn.textContent = '🍅 تایمر پومودورو';
        soundBtn.insertAdjacentElement('afterend', btn);

        const mini = document.createElement('button');
        mini.type = 'button';
        mini.id = 'pomo-mini-pill';
        mini.className = 'pomo-mini-pill';
        mini.hidden = true;
        mini.title = 'باز کردن تایمر شناور پومودورو';
        document.body.appendChild(mini);

        const card = document.createElement('div');
        card.id = 'pomo-card';
        card.className = 'pomo-card';
        card.hidden = true;
        if (state.pos && state.pos.left && state.pos.top) {
            card.style.left = state.pos.left;
            card.style.top = state.pos.top;
            card.style.bottom = 'auto';
            card.style.insetInlineStart = 'auto';
        }
        card.innerHTML = `
            <div class="pomo-card__head" id="pomo-drag-head" title="برای جابه‌جایی بکشید">
                <span id="pomo-mode-label">تمرکز عمیق</span>
                <button type="button" class="pomo-close" id="pomo-close" aria-label="بستن">✕</button>
            </div>
            <div class="pomo-task-box">
                <div class="pomo-task-row">
                    <select id="pomo-task-select" aria-label="انتخاب تسک شخصی"></select>
                    <button type="button" id="pomo-open-planner" title="ساخت تسک با هوش مصنوعی">✨ AI</button>
                </div>
                <div class="pomo-active-task" id="pomo-active-task-label">بدون تسک متصل (آزاد)</div>
            </div>
            <div class="pomo-card__modes">
                <button type="button" data-pomo-mode="focus">۲۵د</button>
                <button type="button" data-pomo-mode="short">۵د</button>
                <button type="button" data-pomo-mode="long">۱۵د</button>
            </div>
            <div class="pomo-custom-row">
                <input type="number" id="pomo-custom-min" min="1" max="180" value="${state.customMinutes || 30}" placeholder="دقیقه دلخواه">
                <button type="button" id="pomo-custom-set">تنظیم زمان</button>
            </div>
            <div class="pomo-card__time" id="pomo-time">${fmt(state.remaining)}</div>
            <div class="pomo-card__actions">
                <button type="button" class="pomo-btn pomo-btn--primary" id="pomo-start">▶ شروع</button>
                <button type="button" class="pomo-btn" id="pomo-reset">↺ بازنشانی</button>
            </div>
            <div class="pomo-card__foot" id="pomo-sessions">دورهای کامل‌شده: ${fa(state.sessions)}</div>
        `;
        document.body.appendChild(card);

        makeDraggable(card, document.getElementById('pomo-drag-head'));

        btn.addEventListener('click', () => {
            card.hidden = !card.hidden;
            if (!card.hidden) {
                card.style.display = '';
                try {
                    const r = card.getBoundingClientRect();
                    if (r.right > window.innerWidth || r.left < 0 || r.bottom > window.innerHeight || r.top < 0) {
                        card.style.left = '';
                        card.style.top = '';
                        card.style.bottom = '20px';
                        card.style.insetInlineStart = '20px';
                    }
                } catch (_) {}
            }
            updateUI();
        });
        mini.addEventListener('click', () => { card.hidden = false; updateUI(); });
        document.getElementById('pomo-close')?.addEventListener('click', () => { card.hidden = true; updateUI(); });
        document.getElementById('pomo-start')?.addEventListener('click', () => {
            if (state.running) {
                if (state.endAt) state.remaining = Math.max(0, Math.ceil((state.endAt - Date.now()) / 1000));
                state.running = false;
                state.endAt = null;
            } else {
                state.running = true;
                state.endAt = Date.now() + Math.max(1, state.remaining) * 1000;
            }
            saveState();
            ensureTimerLoop();
            updateUI();
        });
        document.getElementById('pomo-reset')?.addEventListener('click', () => {
            state.running = false;
            state.endAt = null;
            state.remaining = modeMinutes(state.mode) * 60;
            saveState();
            ensureTimerLoop();
            updateUI();
        });
        document.getElementById('pomo-custom-set')?.addEventListener('click', () => {
            const val = Math.max(1, Math.min(180, Number(document.getElementById('pomo-custom-min')?.value || 30)));
            state.customMinutes = val;
            state.mode = 'custom';
            state.running = false;
            state.endAt = null;
            state.remaining = val * 60;
            saveState();
            ensureTimerLoop();
            updateUI();
        });
        card.querySelectorAll('[data-pomo-mode]').forEach((mBtn) => {
            mBtn.addEventListener('click', () => {
                const m = mBtn.getAttribute('data-pomo-mode');
                if (!MODES[m]) return;
                state.mode = m;
                state.running = false;
                state.endAt = null;
                state.remaining = modeMinutes(m) * 60;
                saveState();
                ensureTimerLoop();
                updateUI();
            });
        });

        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && state.running) tick();
        });

        ensureTimerLoop();
        refreshTaskOptions();
        updateUI();

        document.getElementById('pomo-task-select')?.addEventListener('change', (e) => {
            const val = e.target.value;
            if (!val) {
                state.activeTaskId = null;
                state.activeTaskTitle = '';
                saveState();
                updateUI();
                return;
            }
            const tasks = window.PersonalTasks?.getTasks?.() || [];
            const found = tasks.find((t) => String(t.id) === String(val));
            if (found) {
                state.activeTaskId = found.id;
                state.activeTaskTitle = found.title;
                const mins = Math.max(5, Math.min(180, Number(found.focus_minutes) || 25));
                state.customMinutes = mins;
                state.mode = mins === 25 ? 'focus' : 'custom';
                if (!state.running) state.remaining = mins * 60;
                saveState();
                updateUI();
            }
        });

        document.getElementById('pomo-open-planner')?.addEventListener('click', () => {
            if (typeof window.loadPage === 'function') {
                window.loadPage('myplanner');
            } else {
                document.querySelector('.menu-btn[data-page="myplanner"]')?.click();
            }
        });

        window.addEventListener('personalTasksUpdated', () => {
            refreshTaskOptions();
            updateUI();
        });
    }

    window.PomodoroApp = {
        startTask(task) {
            if (!task) return;
            const card = document.getElementById('pomo-card');
            if (card) card.hidden = false;
            state.activeTaskId = task.id;
            state.activeTaskTitle = task.title;
            const mins = Math.max(5, Math.min(180, Number(task.focus_minutes) || 25));
            state.customMinutes = mins;
            state.mode = mins === 25 ? 'focus' : 'custom';
            state.remaining = mins * 60;
            state.running = true;
            state.endAt = Date.now() + state.remaining * 1000;
            saveState();
            refreshTaskOptions();
            ensureTimerLoop();
            updateUI();
        },
        open() {
            const card = document.getElementById('pomo-card');
            if (card) card.hidden = false;
            updateUI();
        },
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mountPomodoro);
    } else {
        mountPomodoro();
    }
})();
