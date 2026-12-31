/**
 * voice/parrot.js — «طوطی زنده»: همراه صوتی برنامه (راند ۳، استریم B)
 *
 * باهاش حرف بزن؛ بخش‌های برنامه را باز می‌کند، درس/آزمون/مرور را شروع می‌کند،
 * صفحه را بلند می‌خواند و به سؤال‌ها جواب می‌دهد (متن + صدا).
 *  - شنیدن: TinyASR روی دستگاه (پیش‌فرض) یا تشخیص گفتار مرورگر (انتخاب کاربر)
 *  - حرف‌زدن: Piper محلی فارسی+انگلیسی یا صدای مرورگر
 *  - فهم فرمان: اول قواعد محلی فارسی (آفلاین)، بعد POST /api/parrot/ask
 * صدا هرگز از دستگاه بیرون نمی‌رود؛ فقط متن سؤال (اگر فرمان محلی نبود) به سرور می‌رود.
 * قرارداد کامل: docs/voice.md
 */
(function () {
    'use strict';
    if (window.ParrotLive) return;
    const CFG = window.ParrotVoiceConfig;
    const Cache = window.ParrotVoiceCache;
    const Intents = window.ParrotIntents;

    const SETTINGS_KEY = 'parrot-voice-settings-v1';
    const settings = Object.assign(
        { engine: 'tinyasr', muted: false, lang: 'fa', ttsLocal: false },
        (() => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}'); } catch (e) { return {}; } })());
    function saveSettings() {
        try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) {}
    }

    const esc = (s) => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    const faDigits = (s) => String(s).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);

    let root = null, els = {};
    let state = 'idle';           // idle|downloading|listening|thinking|speaking|error
    let liveMode = false;
    let engine = null;            // TinyAsrEngine | WebSpeechEngine
    let stopMicFn = null;
    let committedText = '';
    let silenceTimer = null, utteranceTimer = null;
    let history = [];
    let busy = false;

    const PARROT_SVG =
        '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false">' +
        '<path d="M40 52c6 4 8 8 8 11-5-1-11-4-14-8z" fill="#2fa4a8"/>' +
        '<ellipse cx="32" cy="36" rx="17" ry="20" fill="#58c22e"/>' +
        '<ellipse cx="32" cy="42" rx="10" ry="12" fill="#fff3d6"/>' +
        '<path d="M18 30c-4 8-2 17 4 22 2-8 1-16-4-22z" fill="#ff8a3d"/>' +
        '<circle cx="32" cy="17" r="13" fill="#7ed63c"/>' +
        '<path d="M28 5c1-3 5-4 7-2-2 1-3 3-3 5zM35 4c2-2 6-2 7 0-2 0-4 1-5 3z" fill="#ff5d73"/>' +
        '<ellipse cx="37" cy="16" rx="7" ry="8" fill="#fff"/>' +
        '<circle cx="38" cy="15" r="3.2" fill="#223"/><circle cx="39.2" cy="13.8" r="1.1" fill="#fff"/>' +
        '<path d="M43 18c5 1 7 4 6 8-3 1-7-1-8-4z" fill="#f4a259"/>' +
        '<path d="M41 26c2 2 2 4 0 6-2-1-3-4 0-6z" fill="#d97b36"/>' +
        '</svg>';

    function buildUi() {
        root = document.createElement('div');
        root.className = 'parrot-voice';
        root.innerHTML =
            '<button type="button" class="pv-fab" aria-haspopup="dialog" aria-expanded="false" ' +
            'aria-label="طوطی زنده؛ با صدا با برنامه حرف بزن">' + PARROT_SVG +
            '<span class="pv-fab__label">طوطی زنده</span><span class="pv-fab__dot" hidden></span></button>' +
            '<section class="pv-panel" role="dialog" aria-modal="false" aria-label="طوطی زنده" hidden inert aria-hidden="true">' +
            '  <header class="pv-head">' +
            '    <span class="pv-avatar">' + PARROT_SVG + '</span>' +
            '    <div class="pv-head__text"><strong>طوطی زنده</strong>' +
            '      <span class="pv-status" role="status" aria-live="polite">آماده‌ام؛ میکروفون را بزن و حرف بزن</span></div>' +
            '    <button type="button" class="pv-icon-btn" data-act="mute" aria-pressed="false" title="قطع صدای طوطی">🔊</button>' +
            '    <button type="button" class="pv-icon-btn" data-act="close" title="بستن">✕</button>' +
            '  </header>' +
            '  <div class="pv-log" aria-live="polite" aria-label="گفت‌وگو"></div>' +
            '  <p class="pv-partial" dir="auto" hidden></p>' +
            '  <div class="pv-download" hidden>' +
            '    <p class="pv-download__label"></p>' +
            '    <div class="pv-progress"><div class="pv-progress__bar"></div></div>' +
            '    <p class="pv-download__meta"></p>' +
            '  </div>' +
            '  <div class="pv-controls">' +
            '    <button type="button" class="pv-mic" data-act="mic" aria-pressed="false">' +
            '      <span class="pv-mic__icon">🎙️</span><span class="pv-mic__text">شروع گفت‌وگوی زنده</span></button>' +
            '    <button type="button" class="pv-stop" data-act="stop" hidden>توقف</button>' +
            '  </div>' +
            '  <form class="pv-typed">' +
            '    <input type="text" dir="auto" autocomplete="off" placeholder="یا بنویس: «برو آزمون» ، «جذر ۱۴۴ چنده؟»" aria-label="فرمان یا سؤال متنی">' +
            '    <button type="submit">بفرست</button>' +
            '  </form>' +
            '  <details class="pv-settings">' +
            '    <summary>تنظیمات صدا و دانلود مدل‌ها</summary>' +
            '    <label class="pv-field">تشخیص گفتار' +
            '      <select data-set="engine">' +
            '        <option value="tinyasr">TinyASR روی همین دستگاه (پیشنهادی؛ صدا بیرون نمی‌رود)</option>' +
            '        <option value="browser">تشخیص گفتار مرورگر (ممکن است آنلاین باشد)</option>' +
            '      </select></label>' +
            '    <label class="pv-field">زبان گفتار' +
            '      <select data-set="lang"><option value="fa">فارسی</option><option value="en">English</option></select></label>' +
            '    <div class="pv-model-row"><span data-model="stt">مدل شنیدن: بررسی…</span>' +
            '      <button type="button" data-act="dl-stt">دانلود</button></div>' +
            '    <div class="pv-model-row"><span data-model="tts">صدای محلی طوطی: بررسی…</span>' +
            '      <button type="button" data-act="dl-tts">دانلود</button></div>' +
            '    <p class="pv-note">مدل‌ها فقط یک‌بار دانلود و روی همین دستگاه نگه داشته می‌شوند؛ ' +
            'بدون آن‌ها فرمان‌های ناوبری با تشخیص مرورگر و صدای مرورگر هم کار می‌کنند.</p>' +
            '    <button type="button" class="pv-clear" data-act="clear-cache">حذف مدل‌های دانلودشده از دستگاه</button>' +
            '  </details>' +
            '</section>';
        document.body.appendChild(root);
        els = {
            fab: root.querySelector('.pv-fab'),
            dot: root.querySelector('.pv-fab__dot'),
            panel: root.querySelector('.pv-panel'),
            status: root.querySelector('.pv-status'),
            log: root.querySelector('.pv-log'),
            partial: root.querySelector('.pv-partial'),
            download: root.querySelector('.pv-download'),
            dlLabel: root.querySelector('.pv-download__label'),
            dlBar: root.querySelector('.pv-progress__bar'),
            dlMeta: root.querySelector('.pv-download__meta'),
            mic: root.querySelector('.pv-mic'),
            micText: root.querySelector('.pv-mic__text'),
            stop: root.querySelector('.pv-stop'),
            form: root.querySelector('.pv-typed'),
            input: root.querySelector('.pv-typed input'),
            mute: root.querySelector('[data-act="mute"]'),
            engineSel: root.querySelector('[data-set="engine"]'),
            langSel: root.querySelector('[data-set="lang"]'),
            sttModel: root.querySelector('[data-model="stt"]'),
            ttsModel: root.querySelector('[data-model="tts"]'),
        };
        els.engineSel.value = settings.engine;
        els.langSel.value = settings.lang;
        applyMuteUi();
        addBubble('parrot', 'سلام! من طوطی زنده‌ام 🦜 بگو «برو آزمون»، «درس بعدی رو شروع کن» یا هر سؤال ریاضی داری بپرس.');

        els.fab.addEventListener('click', () => togglePanel());
        root.addEventListener('click', onActionClick);
        els.form.addEventListener('submit', (ev) => {
            ev.preventDefault();
            const text = els.input.value.trim();
            if (!text || busy) return;
            els.input.value = '';
            handleUtterance(text);
        });
        els.engineSel.addEventListener('change', () => {
            settings.engine = els.engineSel.value; saveSettings(); stopLive();
            setStatus(settings.engine === 'tinyasr'
                ? 'تشخیص گفتار روی دستگاه انتخاب شد.' : 'تشخیص گفتار مرورگر انتخاب شد (ممکن است آنلاین باشد).');
        });
        els.langSel.addEventListener('change', () => { settings.lang = els.langSel.value; saveSettings(); });
        document.addEventListener('keydown', (ev) => {
            if (ev.key === 'Escape' && !els.panel.hidden) togglePanel(false);
        });
        refreshModelRows();
    }

    function togglePanel(force) {
        const open = force != null ? force : els.panel.hidden;
        els.panel.hidden = !open;
        els.panel.inert = !open;
        els.panel.setAttribute('aria-hidden', String(!open));
        els.fab.setAttribute('aria-expanded', String(open));
        root.classList.toggle('pv-open', open);
        if (open) { refreshModelRows(); els.mic.focus({ preventScroll: true }); }
        else stopLive();
    }

    function setState(next, statusFa) {
        state = next;
        root.dataset.state = next;
        els.dot.hidden = next === 'idle';
        els.stop.hidden = !(next === 'listening' || next === 'speaking' || next === 'thinking');
        els.mic.setAttribute('aria-pressed', String(liveMode));
        els.micText.textContent = liveMode ? 'در حال گفت‌وگو… برای پایان بزن' : 'شروع گفت‌وگوی زنده';
        if (statusFa) setStatus(statusFa);
        if (window.Hoosha) {
            if (next === 'thinking') window.Hoosha.think(4000);
            else if (next === 'speaking') window.Hoosha.happy(1500);
        }
    }
    function setStatus(text) { els.status.textContent = text; }

    function addBubble(who, text) {
        const div = document.createElement('div');
        div.className = 'pv-bubble pv-bubble--' + who;
        div.dir = 'auto';
        div.innerHTML = '<span class="pv-bubble__who">' + (who === 'user' ? 'تو' : 'طوطی') + '</span>' + esc(text);
        els.log.appendChild(div);
        els.log.scrollTop = els.log.scrollHeight;
        return div;
    }

    function showProgress(p) {
        if (!p) { els.download.hidden = true; return; }
        els.download.hidden = false;
        els.dlLabel.textContent = (p.fromCache ? 'از حافظهٔ دستگاه: ' : 'در حال دانلود: ') + (p.labelFa || '');
        if (p.total > 0) {
            const pct = Math.min(100, Math.round((p.loaded / p.total) * 100));
            els.dlBar.style.width = pct + '%';
            els.dlMeta.textContent = faDigits(pct) + '٪ — ' + Cache.mbFa(p.loaded) + ' از ' + Cache.mbFa(p.total);
        } else {
            els.dlBar.style.width = '35%';
            els.dlMeta.textContent = 'کمی صبر کن…';
        }
        if (p.loaded >= p.total && p.total > 0) setTimeout(() => { els.download.hidden = true; }, 600);
    }

    async function refreshModelRows() {
        const sttBytes = CFG.tinyasr.model.bytes + CFG.tinyasr.vad.bytes;
        const [sttCached, ttsCached] = await Promise.all([
            Cache.isCached(CFG.tinyasr.model.url), Cache.isCached(CFG.tts.model.url),
        ]);
        els.sttModel.textContent = 'مدل شنیدن TinyASR: ' + (sttCached ? 'روی دستگاه آماده است ✓' : Cache.mbFa(sttBytes) + ' دانلود یک‌باره');
        els.ttsModel.textContent = 'صدای محلی طوطی (Piper): ' + (ttsCached ? 'روی دستگاه آماده است ✓' : Cache.mbFa(CFG.tts.model.bytes) + ' دانلود یک‌باره');
        root.querySelector('[data-act="dl-stt"]').hidden = sttCached;
        root.querySelector('[data-act="dl-tts"]').hidden = ttsCached;
    }

    function applyMuteUi() {
        els.mute.textContent = settings.muted ? '🔇' : '🔊';
        els.mute.setAttribute('aria-pressed', String(settings.muted));
        els.mute.title = settings.muted ? 'وصل‌کردن صدای طوطی' : 'قطع صدای طوطی';
    }

    /* ── اجرای امن فرمان‌ها (فقط فهرست سفید) ── */
    function navigate(target) {
        const entry = CFG.pages[target];
        if (!entry) return false;
        if (typeof window.navigateToPage === 'function') window.navigateToPage(entry.page);
        else {
            const btn = document.querySelector('.menu-btn[data-page="' + entry.page + '"]');
            if (btn) btn.click();
            else location.hash = '#/' + entry.page;
        }
        document.dispatchEvent(new CustomEvent('parrot:action', { detail: { type: 'navigate', target } }));
        return true;
    }
    function startThing(target) {
        const entry = CFG.starts[target];
        if (!entry) return false;
        navigate(Object.keys(CFG.pages).find((k) => CFG.pages[k].page === entry.page) || target);
        let tries = 0;
        const timer = setInterval(() => {
            tries++;
            for (const sel of entry.selectors) {
                const btn = document.querySelector(sel);
                if (btn && !btn.hidden && btn.offsetParent !== null) {
                    clearInterval(timer); btn.click(); return;
                }
            }
            if (tries > 12) clearInterval(timer);
        }, 350);
        document.dispatchEvent(new CustomEvent('parrot:action', { detail: { type: 'start', target } }));
        return true;
    }
    function pageTextForReading() {
        const main = document.querySelector('#page-content, main, .main');
        const title = (document.querySelector('#page-header h1, main h1') || {}).textContent || '';
        const text = main ? main.innerText.replace(/\s+/g, ' ').trim() : '';
        return (title.trim() + '. ' + text).slice(0, 900).trim();
    }
    /* فرمان آمده از بک‌اند هم از همین فیلتر رد می‌شود */
    function runBackendAction(action) {
        if (!action || typeof action !== 'object') return;
        const type = String(action.type || '').toLowerCase();
        const target = String(action.target || '').toLowerCase();
        if (type === 'navigate' && CFG.pages[target]) navigate(target);
        else if (type === 'start' && CFG.starts[target]) startThing(target);
        else if (type === 'start_quiz') startThing('quiz');
        else if (type === 'start_review') startThing('review');
        else if (type === 'start_lesson') startThing('lesson');
        else if (type === 'open_lab') navigate('lab');
        else if (type === 'read_aloud') speakReply(pageTextForReading());
        /* answer/none: reply text already shown and spoken by caller */
    }

    async function speakReply(text) {
        if (!text) return;
        if (settings.muted) { setState(liveMode ? 'listening' : 'idle'); return; }
        setState('speaking', 'دارم جواب می‌دم…');
        const how = await window.ParrotTTS.speak(text, {
            onState: (s) => {
                if (s === 'synthesizing') setStatus('دارم صدایم را آماده می‌کنم…');
                else if (s === 'speaking') setStatus('دارم حرف می‌زنم؛ «توقف» را بزن اگر کافی است');
                else if (s === 'speaking-browser') setStatus('با صدای مرورگر می‌خوانم (صدای محلی هنوز دانلود نشده)');
            },
        });
        if (how === 'none') setStatus('صدایی برای خواندن پیدا نشد؛ متن جواب را ببین.');
        setState(liveMode ? 'listening' : 'idle',
            liveMode ? 'گوش می‌دم؛ حرف بزن…' : 'آماده‌ام؛ میکروفون را بزن و حرف بزن');
    }

    function currentContext() {
        let grade = '';
        try {
            const u = JSON.parse(sessionStorage.getItem('user') || localStorage.getItem('user') || 'null');
            if (u && u.grade) grade = String(u.grade);
        } catch (e) {}
        return {
            page: document.body.dataset.activePage || 'home',
            grade, lang: settings.lang,
            history: history.slice(-6),
        };
    }

    async function askBackend(text) {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), CFG.askTimeoutMs) : null;
        try {
            const res = await fetch(CFG.askEndpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'same-origin',
                signal: ctrl ? ctrl.signal : undefined,
                body: JSON.stringify({ text, context: currentContext() }),
            });
            if (!res.ok) throw new Error('backend ' + res.status);
            const data = await res.json();
            return { reply: String(data.reply || '').trim(), action: data.action || null };
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    const HELP_FA = 'می‌تونم بخش‌ها را باز کنم («برو آزمون»، «آزمایشگاه را باز کن»)، ' +
        'درس و آزمون و مرور را شروع کنم، صفحه را بلند بخوانم و به سؤال‌های ریاضی جواب بدهم. ' +
        'فرمان‌های ناوبری حتی بدون اینترنت هم کار می‌کنند.';

    async function handleUtterance(rawText) {
        const text = String(rawText || '').trim();
        if (!text || busy) return;
        busy = true;
        addBubble('user', text);
        history.push({ role: 'user', text });
        try {
            const intent = Intents.match(text);
            let reply = null;
            if (intent) {
                if (intent.type === 'navigate') {
                    navigate(intent.target);
                    reply = 'چشم! ' + CFG.pages[intent.target].labelFa + ' را باز کردم.';
                } else if (intent.type === 'start') {
                    startThing(intent.target);
                    reply = 'بزن بریم! ' + CFG.starts[intent.target].labelFa + ' را شروع می‌کنم.';
                } else if (intent.type === 'read_aloud') {
                    reply = pageTextForReading() || 'متنی برای خواندن در این صفحه پیدا نکردم.';
                } else if (intent.type === 'mute') {
                    settings.muted = true; saveSettings(); applyMuteUi();
                    window.ParrotTTS.stop();
                    reply = 'باشه، ساکت می‌شم. جواب‌ها را فقط می‌نویسم.';
                } else if (intent.type === 'unmute') {
                    settings.muted = false; saveSettings(); applyMuteUi();
                    reply = 'صدایم برگشت!';
                } else if (intent.type === 'stop') {
                    window.ParrotTTS.stop();
                    reply = 'چشم، وایسادم.';
                } else if (intent.type === 'greeting') {
                    reply = 'سلام سلام! 🦜 امروز چی یاد بگیریم؟ بگو «درس بعدی» یا سؤالت را بپرس.';
                } else if (intent.type === 'help') {
                    reply = HELP_FA;
                } else if (intent.type === 'math') {
                    reply = intent.reply;
                }
            }
            if (reply == null) {
                setState('thinking', 'دارم فکر می‌کنم…');
                try {
                    const data = await askBackend(text);
                    reply = data.reply || 'جوابی نگرفتم؛ یک بار دیگر بپرس.';
                    addBubble('parrot', reply);
                    history.push({ role: 'parrot', text: reply });
                    runBackendAction(data.action);
                    await speakReply(reply);
                    return;
                } catch (err) {
                    reply = 'الان به معلم هوش مصنوعی وصل نیستم، ولی فرمان‌های ناوبری و حساب ساده آفلاین کار می‌کنند. ' +
                        'مثلاً بگو «برو مرور» یا «دوازده ضرب‌در هشت چنده؟»';
                }
            }
            addBubble('parrot', reply);
            history.push({ role: 'parrot', text: reply });
            await speakReply(reply);
        } finally {
            busy = false;
        }
    }

    /* ── حلقهٔ زنده: گوش‌دادن ← پایان نوبت ← جواب ← دوباره گوش‌دادن ── */
    function armSilenceTimer() {
        clearTimeout(silenceTimer);
        silenceTimer = setTimeout(finalizeUtterance, CFG.tinyasr.endOfTurnSilenceMs);
    }
    async function finalizeUtterance() {
        if (!liveMode || busy) return;
        const text = committedText.trim();
        committedText = '';
        els.partial.hidden = true;
        if (!text) { armSilenceTimer(); return; }
        await pauseListening();
        await handleUtterance(text);
        if (liveMode) await resumeListening();
    }
    async function pauseListening() {
        clearTimeout(silenceTimer);
        clearTimeout(utteranceTimer);
        if (stopMicFn) { stopMicFn(); stopMicFn = null; }
        if (engine) await engine.stop().catch(() => {});
    }
    async function resumeListening() {
        committedText = '';
        await engine.start(settings.lang, engineCallbacks());
        if (settings.engine === 'tinyasr') {
            stopMicFn = await window.ParrotSTT.startMic(
                (chunk) => engine.pushAudio(chunk),
                (level) => { root.style.setProperty('--pv-level', String(Math.min(1, level * 3))); });
        }
        setState('listening', 'گوش می‌دم؛ حرف بزن… (صدا روی همین دستگاه می‌ماند)');
        utteranceTimer = setTimeout(() => { if (committedText) finalizeUtterance(); }, CFG.tinyasr.maxUtteranceMs);
    }
    function engineCallbacks() {
        return {
            onPartial: (text) => {
                els.partial.hidden = !text;
                els.partial.textContent = text;
                if (committedText) armSilenceTimer();
            },
            onCommit: (text) => {
                committedText = text;
                els.partial.hidden = !text;
                els.partial.textContent = text;
                armSilenceTimer();
            },
            onError: (err) => {
                setState('error', 'خطا: ' + err.message);
            },
        };
    }

    async function startLive() {
        if (liveMode) { stopLive(); return; }
        liveMode = true;
        setState('downloading', 'دارم آماده می‌شم…');
        try {
            engine = settings.engine === 'tinyasr'
                ? new window.ParrotSTT.TinyAsrEngine()
                : new window.ParrotSTT.WebSpeechEngine();
            if (!engine.supported) {
                throw new Error(settings.engine === 'tinyasr'
                    ? 'مرورگر شما TinyASR را پشتیبانی نمی‌کند؛ از تنظیمات «تشخیص گفتار مرورگر» را انتخاب کن.'
                    : 'مرورگر شما تشخیص گفتار داخلی ندارد؛ TinyASR را انتخاب کن.');
            }
            await engine.ensureLoaded(showProgress);
            showProgress(null);
            // صدای محلی اگر قبلاً دانلود شده باشد بی‌صدا آماده شود
            if (settings.ttsLocal && !window.ParrotTTS.localReady) {
                window.ParrotTTS.ensureLoaded(showProgress).then(() => showProgress(null)).catch(() => {});
            }
            await resumeListening();
        } catch (err) {
            liveMode = false;
            showProgress(null);
            const denied = err && (err.name === 'NotAllowedError' || /permission|denied/i.test(err.message || ''));
            setState('error', denied
                ? 'اجازهٔ میکروفون داده نشد. از نوار آدرس مرورگر میکروفون را برای این سایت فعال کن، یا فرمان را تایپ کن.'
                : 'نشد شروع کنم: ' + err.message);
        }
    }
    async function stopLive() {
        liveMode = false;
        clearTimeout(silenceTimer);
        clearTimeout(utteranceTimer);
        await pauseListening();
        window.ParrotTTS.stop();
        els.partial.hidden = true;
        setState('idle', 'آماده‌ام؛ میکروفون را بزن و حرف بزن');
    }

    async function onActionClick(ev) {
        const btn = ev.target.closest('[data-act]');
        if (!btn) return;
        const act = btn.dataset.act;
        if (act === 'close') togglePanel(false);
        else if (act === 'mic') startLive();
        else if (act === 'stop') {
            window.ParrotTTS.stop();
            if (state === 'listening' && committedText) finalizeUtterance();
            else stopLive();
        } else if (act === 'mute') {
            settings.muted = !settings.muted; saveSettings(); applyMuteUi();
            if (settings.muted) window.ParrotTTS.stop();
        } else if (act === 'dl-stt') {
            btn.disabled = true;
            try {
                const eng = new window.ParrotSTT.TinyAsrEngine();
                setState('downloading', 'در حال دانلود مدل شنیدن روی دستگاه…');
                await eng.ensureLoaded(showProgress);
                showProgress(null);
                setState('idle', 'مدل شنیدن آماده است؛ حالا میکروفون را بزن.');
            } catch (err) {
                setState('error', 'دانلود مدل شنیدن نشد: ' + err.message);
            } finally { btn.disabled = false; refreshModelRows(); }
        } else if (act === 'dl-tts') {
            btn.disabled = true;
            try {
                setState('downloading', 'در حال دانلود صدای محلی طوطی روی دستگاه…');
                await window.ParrotTTS.ensureLoaded(showProgress);
                settings.ttsLocal = true; saveSettings();
                showProgress(null);
                setState('idle', 'صدای محلی آماده است!');
                speakReply('سلام! این صدای خودم است که روی دستگاه تو اجرا می‌شود.');
            } catch (err) {
                setState('error', 'دانلود صدای محلی نشد: ' + err.message);
            } finally { btn.disabled = false; refreshModelRows(); }
        } else if (act === 'clear-cache') {
            await Cache.clearAll();
            settings.ttsLocal = false; saveSettings();
            setStatus('مدل‌ها از دستگاه حذف شدند.');
            refreshModelRows();
        }
    }

    function init() {
        if (document.getElementById('main-lock') && document.body.dataset.activePage === 'login') return;
        buildUi();
        setState('idle');
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.ParrotLive = {
        open: () => togglePanel(true),
        close: () => togglePanel(false),
        ask: (text) => handleUtterance(text),
        speak: (text) => speakReply(text),
        navigate, startThing,
        get state() { return state; },
    };
})();
