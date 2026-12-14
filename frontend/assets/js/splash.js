(function () {
    'use strict';

    // Allow overriding API base via URL query `api_base` or global `window.API_BASE_URL`
    const urlParams = new URLSearchParams(window.location.search || '');
    const OVERRIDE = (window.API_BASE_URL || urlParams.get('api_base') || '').trim();
    // 5.4: no hardcoded port — same-origin always; file:// fallback → 8000
    const origin = window.location.origin && window.location.origin !== 'null'
        ? window.location.origin
        : 'http://127.0.0.1:8000';
    const isFileProto = window.location.protocol === 'file:';
    const DEFAULT_BASE = isFileProto ? 'http://127.0.0.1:8000' : origin;
    const BASE = OVERRIDE || DEFAULT_BASE;
    const MAX_WAIT_MS = 180000; // 3 minutes
    const POLL_MS = 700; // slightly less frequent

    const PHASE_LABELS = {
        starting: 'در حال راه‌اندازی…',
        database: 'آماده‌سازی پایگاه داده…',
        content: 'بارگذاری سوالات و محتوا…',
        ai: 'راه‌اندازی هوش مصنوعی…',
        services: 'اتصال سرویس‌ها…',
        ready: 'آماده ورود…',
        error: 'خطا در راه‌اندازی',
    };

    const bar = document.getElementById('splash-bar');
    const stepEl = document.getElementById('splash-step');
    const errorEl = document.getElementById('splash-error');
    const checklist = document.getElementById('splash-checklist');
    const countdownEl = document.getElementById('splash-countdown');
    const countdownNum = document.getElementById('splash-countdown-num');
    const countdownLabel = document.getElementById('splash-countdown-label');
    const elapsedEl = document.getElementById('splash-elapsed');
    const percentEl = document.getElementById('splash-percent');
    const startedAt = Date.now();
    let finished = false;
    let lastRemaining = null;

    function setChecklistForPhase(phase) {
        if (!checklist) return;
        const order = ['core', 'db', 'ai', 'ready'];
        const phaseToKey = {
            starting: 'core',
            database: 'db',
            content: 'db',
            ai: 'ai',
            services: 'ai',
            ready: 'ready',
        };
        const active = phaseToKey[phase] || 'core';
        const activeIdx = order.indexOf(active);
        checklist.querySelectorAll('li').forEach(li => {
            const key = li.dataset.key;
            const idx = order.indexOf(key);
            li.classList.remove('is-active', 'is-done');
            if (idx < activeIdx) li.classList.add('is-done');
            else if (key === active) li.classList.add('is-active');
        });
        if (phase === 'ready') {
            checklist.querySelectorAll('li').forEach(li => li.classList.add('is-done'));
        }
    }

    function formatSeconds(sec) {
        const n = Math.max(0, Math.round(sec));
        if (n <= 0) return 'کمتر از ۱ ثانیه';
        if (n === 1) return '۱ ثانیه';
        return `${n} ثانیه`;
    }

    function applyProgress(data) {
        const phase = data.phase || 'starting';
        const label = PHASE_LABELS[phase] || PHASE_LABELS.starting;
        const pct = data.ready ? 100 : Math.min(99, Number(data.percent) || 8);

        if (bar) bar.style.width = `${pct}%`;
        if (stepEl) stepEl.textContent = label;
        if (percentEl) percentEl.textContent = `${pct}٪`;
        setChecklistForPhase(phase);

        const remaining = data.ready ? 0 : Number(data.remaining_sec);
        if (countdownEl && countdownNum) {
            if (data.ready) {
                countdownEl.classList.add('is-done');
                countdownNum.textContent = '۰';
                if (countdownLabel) countdownLabel.textContent = 'آماده شد!';
            } else if (!Number.isNaN(remaining)) {
                countdownEl.classList.remove('is-done');
                countdownNum.textContent = String(Math.max(0, remaining));
                lastRemaining = remaining;
            }
        }

        if (elapsedEl && data.elapsed_sec != null) {
            elapsedEl.textContent = `زمان سپری‌شده: ${formatSeconds(data.elapsed_sec)}`;
        }
    }

    function tickLocalCountdown() {
        if (finished || lastRemaining == null || lastRemaining <= 0) return;
        if (countdownNum) {
            const next = Math.max(0, lastRemaining - 1);
            countdownNum.textContent = String(next);
            lastRemaining = next;
        }
    }

    function showError(msg) {
        if (errorEl) {
            errorEl.hidden = false;
            errorEl.textContent = msg;
        }
        if (stepEl) stepEl.textContent = 'خطا در راه‌اندازی';
        applyProgress({ phase: 'error', percent: 0, remaining_sec: 0 });
        // show retry control
        const retry = document.getElementById('splash-retry');
        if (retry) retry.hidden = false;
    }

    function finishAndGo() {
        if (finished) return;
        finished = true;
        document.body.classList.add('splash--ready');
        applyProgress({ phase: 'ready', ready: true, percent: 100, remaining_sec: 0, elapsed_sec: (Date.now() - startedAt) / 1000 });
        if (stepEl) stepEl.textContent = 'ورود به برنامه…';
        window.setTimeout(() => {
            window.location.replace(`${BASE}/`);
        }, 320);
    }

    function fetchReady() {
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('GET', `${BASE}/api/ready?_=${Date.now()}`);
            xhr.timeout = 6000;
            xhr.onload = () => {
                try {
                    resolve({ status: xhr.status, data: JSON.parse(xhr.responseText || '{}') });
                } catch (e) {
                    reject(e);
                }
            };
            xhr.onerror = () => reject(new Error('network'));
            xhr.ontimeout = () => reject(new Error('timeout'));
            xhr.send();
        });
    }

    async function pollReady() {
        if (finished) return;
        if (Date.now() - startedAt > MAX_WAIT_MS) {
            showError('راه‌اندازی بیش از حد طول کشید. برنامه را ببندید و دوباره باز کنید. یا تلاش مجدد را بزنید.');
            return;
        }
        try {
            const { status, data } = await fetchReady();
            applyProgress(data);
            if (data.error) {
            if (data.error === 'offline-mode') {
                stepEl.textContent = 'در حالت آفلاین راه‌اندازی شد…';
                finishAndGo();
                return;
            }
            showError(data.error);
            return;
        }
        // Be tolerant: consider ready if server reports ready OR phase==='ready' OR percent >=100
        const isReady = Boolean(data.ready) || (data.phase === 'ready') || (Number(data.percent) >= 100);
        if (status === 200 && isReady) {
            finishAndGo();
            return;
        }
        } catch (_) {
            if (stepEl && !finished) {
                stepEl.textContent = 'در انتظار سرور…';
            }
        }
        window.setTimeout(pollReady, POLL_MS);
    }

    // wire retry control
    (function wireRetry() {
        const retry = document.getElementById('splash-retry');
        const serverBox = document.getElementById('splash-server');
        if (serverBox) {
            serverBox.hidden = false;
            serverBox.textContent = `سرور: ${BASE}`;
        }
        if (!retry) return;
        retry.addEventListener('click', () => {
            errorEl.hidden = true;
            retry.hidden = true;
            // reset timers and start polling again
            lastRemaining = null;
            finished = false;
            if (stepEl) stepEl.textContent = 'در حال تلاش برای اتصال…';
            pollReady();
        });
    })();

    applyProgress({ phase: 'starting', percent: 6, remaining_sec: 16, elapsed_sec: 0 });
    window.setInterval(tickLocalCountdown, 1000);
    pollReady();
})();
