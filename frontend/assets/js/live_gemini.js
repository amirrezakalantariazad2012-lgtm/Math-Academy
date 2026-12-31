/**
 * live_gemini.js — موتور «طوطی زنده»: دیدن صفحه، گفتار به متن، پاسخ صوتی و فرمان‌های برنامه
 *
 * راند ۵۷: دیگر دکمهٔ معلق و پنل جداگانه ندارد — همه‌چیز داخل پنل «طوطیِ دانا»
 * (mascot.js) دیده می‌شود. این فایل فقط سرویس است: window.LiveGemini
 *   ask(text, history)          → پاسخ هوشمند با دانستن صفحهٔ فعلی (+ اجرای فرمان‌ها)
 *   startListening({onText, onStatus, onState}) → ضبط صدا → گفتار به متن سمت سرور
 *   stopListening() / toggleScreen() / screenOn() / setSpeak() / speak()
 */
(function () {
    'use strict';

    const esc = (s) => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    let screenStream = null;
    let screenVideo = null;
    let speakReply = true;
    let listening = false;
    let liveHistory = [];
    let stopRecorder = null;

    function getActivePageInfo() {
        const activePage = document.querySelector('.page.active');
        const pageId = activePage ? (activePage.id || '').replace(/^page-/, '') : 'home';
        const title = activePage?.querySelector('.page-header h1, h1, h2')?.textContent?.trim() || pageId;
        const text = (activePage?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 1800);
        let grade = '8';
        try {
            const raw = sessionStorage.getItem('user') || localStorage.getItem('user');
            const u = raw ? JSON.parse(raw) : null;
            if (u && u.grade) grade = String(u.grade);
        } catch {}
        return { page: title || pageId, dom_context: text, grade };
    }

    async function toggleScreenShare(btnEl, statusEl) {
        if (screenStream) {
            screenStream.getTracks().forEach((t) => t.stop());
            screenStream = null;
            screenVideo = null;
            if (btnEl) btnEl.textContent = '📷 دیدن زندهٔ صفحه';
            if (statusEl) statusEl.textContent = 'اشتراک صفحه متوقف شد (از متن زندهٔ صفحه استفاده می‌شود).';
            return;
        }
        if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
            if (statusEl) statusEl.textContent = 'مرورگر از اشتراک صفحه پشتیبانی نمی‌کند؛ متن زندهٔ صفحه خودکار خوانده می‌شود.';
            return;
        }
        try {
            screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
            screenVideo = document.createElement('video');
            screenVideo.srcObject = screenStream;
            screenVideo.muted = true;
            await screenVideo.play();
            screenStream.getVideoTracks()[0]?.addEventListener('ended', () => {
                screenStream = null;
                screenVideo = null;
                if (btnEl) btnEl.textContent = '📷 دیدن زندهٔ صفحه';
            });
            if (btnEl) btnEl.textContent = '🟢 صفحه در حال دیده شدن';
            if (statusEl) statusEl.textContent = 'صفحهٔ زنده متصل شد — جمنای تصویر لحظه‌ای صفحه را می‌بیند!';
        } catch {
            if (statusEl) statusEl.textContent = 'اجازهٔ اشتراک صفحه داده نشد؛ متن صفحه همچنان ارسال می‌شود.';
        }
    }

    function captureFrameBase64() {
        if (!screenVideo || screenVideo.readyState < 2) return '';
        const w = Math.min(960, screenVideo.videoWidth || 960);
        const h = Math.round((screenVideo.videoHeight || 540) * (w / (screenVideo.videoWidth || 960)));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = Math.max(1, h);
        const ctx = canvas.getContext('2d');
        if (!ctx) return '';
        ctx.drawImage(screenVideo, 0, 0, w, canvas.height);
        return canvas.toDataURL('image/jpeg', 0.72);
    }

    function pickPersianVoice() {
        try {
            const voices = window.speechSynthesis.getVoices() || [];
            return voices.find((v) => /^fa/i.test(v.lang)) || null;
        } catch { return null; }
    }

    let currentTtsAudio = new Audio();
    let currentTtsUrl = null;
    let currentTtsAbort = null;
    const _ttsBlobCache = new Map();

    function stopCurrentAudio() {
        if (currentTtsAbort) {
            try { currentTtsAbort.abort(); } catch {}
            currentTtsAbort = null;
        }
        try { currentTtsAudio.pause(); currentTtsAudio.currentTime = 0; } catch {}
        if (currentTtsUrl && !Array.from(_ttsBlobCache.values()).includes(currentTtsUrl)) {
            try { URL.revokeObjectURL(currentTtsUrl); } catch {}
        }
        currentTtsUrl = null;
        try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch {}
    }

    async function speakPersian(text) {
        if (!speakReply || !text) return;
        const clean = text.replace(/[*#`$\\{}]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600);
        if (!clean) return;
        stopCurrentAudio();

        const cachedUrl = _ttsBlobCache.get(clean);
        if (cachedUrl) {
            currentTtsUrl = cachedUrl;
            currentTtsAudio.src = cachedUrl;
            try { await currentTtsAudio.play(); return; } catch {}
        }

        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        currentTtsAbort = ctrl;
        try {
            const res = await fetch('/api/ai/tts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                signal: ctrl ? ctrl.signal : undefined,
                body: JSON.stringify({ text: clean, voice: 'fa-IR-DilaraNeural' }),
            });
            if (res.ok) {
                const blob = await res.blob();
                if (blob && blob.size > 200) {
                    const url = URL.createObjectURL(blob);
                    if (_ttsBlobCache.size >= 40) {
                        const firstKey = _ttsBlobCache.keys().next().value;
                        const oldUrl = _ttsBlobCache.get(firstKey);
                        _ttsBlobCache.delete(firstKey);
                        try { URL.revokeObjectURL(oldUrl); } catch {}
                    }
                    _ttsBlobCache.set(clean, url);
                    currentTtsUrl = url;
                    currentTtsAudio.src = url;
                    await currentTtsAudio.play();
                    return;
                }
            }
        } catch (err) {
            if (err && err.name === 'AbortError') return;
        }

        // فقط اگر مرورگر صدای واقعی فارسی داشته باشد از speechSynthesis استفاده کن (نه صدای رباتیک انگلیسی)
        if (!('speechSynthesis' in window)) return;
        try {
            const faVoice = pickPersianVoice();
            if (!faVoice) return;
            if (window.speechSynthesis.paused) window.speechSynthesis.resume();
            const u = new SpeechSynthesisUtterance(clean);
            u.voice = faVoice;
            u.lang = faVoice.lang || 'fa-IR';
            u.rate = 1.0;
            window.speechSynthesis.speak(u);
        } catch {}
    }
    window.speakPersianText = speakPersian;

    const POS_KEY = 'math_live_gemini_pos_v1';

    function makeDraggable(panel, handle) {
        if (!panel || !handle) return;
        handle.style.cursor = 'grab';
        handle.style.touchAction = 'none';
        let sx = 0, sy = 0, ox = 0, oy = 0, dragging = false, activePid = null;

        const onMove = (e) => {
            if (!dragging) return;
            const nx = Math.max(8, Math.min(window.innerWidth - panel.offsetWidth - 8, ox + (e.clientX - sx)));
            const ny = Math.max(8, Math.min(window.innerHeight - panel.offsetHeight - 8, oy + (e.clientY - sy)));
            panel.style.left = `${Math.round(nx)}px`;
            panel.style.top = `${Math.round(ny)}px`;
        };

        const onStop = () => {
            if (!dragging) return;
            dragging = false;
            handle.style.cursor = 'grab';
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onStop);
            window.removeEventListener('pointercancel', onStop);
            if (activePid !== null) {
                try { handle.releasePointerCapture(activePid); } catch {}
                activePid = null;
            }
            try {
                localStorage.setItem(POS_KEY, JSON.stringify({ left: panel.style.left, top: panel.style.top }));
            } catch {}
        };

        handle.addEventListener('pointerdown', (e) => {
            if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
            if (e.target.closest('button, input, textarea, select, a, .live-ai-panel__log, .live-ai-panel__tools')) return;
            e.preventDefault();
            dragging = true;
            activePid = e.pointerId;
            handle.style.cursor = 'grabbing';
            const r = panel.getBoundingClientRect();
            sx = e.clientX; sy = e.clientY;
            ox = r.left; oy = r.top;
            panel.style.position = 'fixed';
            panel.style.left = `${Math.round(ox)}px`;
            panel.style.top = `${Math.round(oy)}px`;
            panel.style.right = 'auto';
            panel.style.bottom = 'auto';
            panel.style.insetInlineStart = 'auto';
            panel.style.insetInlineEnd = 'auto';
            panel.style.margin = '0';
            panel.style.transform = 'none';
            try { handle.setPointerCapture(e.pointerId); } catch {}
            window.addEventListener('pointermove', onMove, { passive: true });
            window.addEventListener('pointerup', onStop);
            window.addEventListener('pointercancel', onStop);
        });
    }

    const NAV_LABELS = {
        home: 'صفحه اصلی',
        learn: 'مسیر یادگیری',
        tasks: 'تکالیف معلم',
        myplanner: 'تسک‌های من و AI',
        quiz: 'آزمون',
        proofs: 'اثبات‌ها',
        solver: 'ماشین حساب هوشمند',
        prediction: 'گزارش تسلط',
        challenges: 'چالش و لیدربورد',
        games: 'بازی کن و سریع شو',
        game: 'چت بات',
        others: 'دانشمندان',
        help: 'راهنما',
        about: 'درباره ما',
    };

    function navigateToPage(page) {
        if (!page) return false;
        const p = page === 'personal-tasks' ? 'myplanner' : page;
        if (!NAV_LABELS[p]) return false;
        if (typeof window.navigateToPage === 'function') {
            window.navigateToPage(p);
            return true;
        }
        if (typeof window.loadPage === 'function') {
            window.loadPage(p);
            return true;
        }
        const btn = document.querySelector(`.menu-btn[data-page="${p}"]`);
        if (btn) { btn.click(); return true; }
        return false;
    }

    function matchLocalIntent(text) {
        const t = String(text || '').trim();
        if (!/(برو|باز|بیار|ببر|نشان|نشون|صفحه|بخش|شروع)/.test(t)) return null;
        if (/پومودورو|تایمر/.test(t)) return { type: 'action', target: 'open_pomodoro', label: 'تایمر پومودورو' };
        if (/آزمون|امتحان/.test(t)) return { type: 'nav', target: 'quiz', label: 'آزمون' };
        if (/مسیر یادگیری|دولینگو|تعیین سطح/.test(t)) return { type: 'nav', target: 'learn', label: 'مسیر یادگیری' };
        if (/اثبات/.test(t)) return { type: 'nav', target: 'proofs', label: 'اثبات‌ها' };
        if (/تسک|برنامه‌?ریزی|برنامه/.test(t)) return { type: 'nav', target: 'myplanner', label: 'تسک‌های من و AI' };
        if (/تکلیف|تکالیف/.test(t)) return { type: 'nav', target: 'tasks', label: 'تکالیف معلم' };
        if (/ماشین حساب|حل سوال|حل‌?گر/.test(t)) return { type: 'nav', target: 'solver', label: 'ماشین حساب هوشمند' };
        if (/گزارش تسلط|پیش‌?بینی/.test(t)) return { type: 'nav', target: 'prediction', label: 'گزارش تسلط' };
        if (/لیدربورد|چالش|دوئل/.test(t)) return { type: 'nav', target: 'challenges', label: 'چالش و لیدربورد' };
        if (/بازی/.test(t)) return { type: 'nav', target: 'games', label: 'بازی کن و سریع شو' };
        if (/چت\s*بات/.test(t)) return { type: 'nav', target: 'game', label: 'چت بات' };
        if (/راهنما/.test(t)) return { type: 'nav', target: 'help', label: 'راهنما' };
        if (/خانه|اصلی/.test(t)) return { type: 'nav', target: 'home', label: 'صفحه اصلی' };
        return null;
    }

    function runTagCommands(reply) {
        let clean = String(reply || '');
        const cards = [];
        clean = clean.replace(/\[\[NAV:([a-z_-]+)\]\]/gi, (_, p) => {
            navigateToPage(p.toLowerCase());
            return '';
        });
        clean = clean.replace(/\[\[ACTION:([^\]]+)\]\]/gi, (_, rawAct) => {
            const parts = String(rawAct || '').split(':');
            const act = (parts[0] || '').trim().toLowerCase();
            const arg = parts.slice(1).join(':').trim();
            if (act === 'open_pomodoro' && window.PomodoroApp?.open) {
                window.PomodoroApp.open();
            } else if (act === 'start_quiz') {
                navigateToPage('quiz');
                setTimeout(() => {
                    const smartBtn = document.querySelector('#smart-quiz-start, #start-smart-quiz-btn, .quiz-smart-start');
                    if (smartBtn) smartBtn.click();
                }, 260);
            } else if (act === 'open_proof' && arg) {
                navigateToPage('proofs');
                setTimeout(() => {
                    const card = document.querySelector(`.proof-card[data-module="${CSS.escape(arg)}"]`);
                    if (card) card.click();
                }, 260);
            } else if (act === 'solve' && arg) {
                navigateToPage('solver');
                setTimeout(() => {
                    const inp = document.querySelector('#solver-input, #smart-solver-input, #page-solver input[type="text"], #page-solver textarea');
                    const go = document.querySelector('#solver-btn, #smart-solver-btn, #page-solver button[type="submit"]');
                    if (inp) {
                        inp.value = arg;
                        inp.dispatchEvent(new Event('input', { bubbles: true }));
                    }
                    if (go) go.click();
                }, 260);
            } else if (act === 'add_task' && arg) {
                const segs = arg.split('|').map(s => s.trim());
                const title = (segs[0] || '').slice(0, 160);
                const est = Math.max(1, Math.min(12, parseInt(segs[1], 10) || 1));
                const prio = ['high', 'medium', 'low'].includes((segs[2] || '').toLowerCase())
                    ? segs[2].toLowerCase()
                    : 'medium';
                if (title) {
                    const taskObj = { title, estimated_pomodoros: est, priority: prio, ai_generated: true };
                    if (window.PersonalTasks && typeof window.PersonalTasks.addTasks === 'function') {
                        Promise.resolve(window.PersonalTasks.addTasks([taskObj])).catch(() => {});
                    } else {
                        fetch('/api/personal-tasks', {
                            method: 'POST',
                            credentials: 'same-origin',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(taskObj),
                        }).catch(() => {});
                    }
                    cards.push({
                        title: '✅ تسک جدید ثبت شد',
                        body: `${title} (${est} پومودورو)`,
                        label: 'مشاهده تسک‌های من',
                        page: 'myplanner',
                    });
                }
            }
            return '';
        });
        clean = clean.replace(/\[\[CARD:([^\]|]+)\|([^\]|]+)(?:\|([^\]|:]+):([a-z_-]+))?\]\]/gi, (_, title, body, btnLbl, targetPage) => {
            cards.push({ title: title.trim(), body: body.trim(), label: (btnLbl || '').trim(), page: (targetPage || '').trim() });
            return '';
        });
        return { text: clean.trim(), cards };
    }
    window.runAppAiTags = runTagCommands;

    /* ── گفتار به متن: ضبط با MediaRecorder → سرور (/api/ai/stt) ──
       اگر سرور ارائه‌دهندهٔ گفتار نداشت، تشخیص گفتار مرورگر پشتیبان است. */
    async function transcribe(blob) {
        const fd = new FormData();
        fd.append('audio', blob, 'speech.webm');
        const res = await fetch('/api/ai/stt', { method: 'POST', body: fd, credentials: 'same-origin' });
        const d = await res.json().catch(() => ({}));
        if (!res.ok || !d.success || !d.text) {
            const err = new Error(d.error || 'empty');
            err.fallback = d.fallback !== false;
            throw err;
        }
        return String(d.text).trim();
    }

    function startListeningBrowser({ onText, onStatus, onState }) {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SR) {
            if (onStatus) onStatus('نه سرور و نه این مرورگر تشخیص گفتار ندارند؛ سؤالت را تایپ کن.');
            return false;
        }
        stopCurrentAudio();
        const rec = new SR();
        rec.lang = 'fa-IR';
        rec.interimResults = false;
        listening = true;
        if (onState) onState(true);
        if (onStatus) onStatus('🎤 دارم گوش می‌دهم… صحبت کن');
        rec.onresult = (ev) => {
            const t = ev.results?.[0]?.[0]?.transcript || '';
            if (t && onText) onText(t);
        };
        rec.onerror = (ev) => {
            if (onStatus) onStatus(ev?.error === 'not-allowed'
                ? 'دسترسی میکروفون داده نشد — مجوز مرورگر را فعال کن.'
                : 'صدایی دریافت نشد؛ دوباره امتحان کن.');
        };
        rec.onend = () => { listening = false; if (onState) onState(false); };
        rec.start();
        stopRecorder = () => { try { rec.stop(); } catch (_) { /* noop */ } };
        return true;
    }

    async function startListening(opts) {
        const { onText, onStatus, onState } = opts || {};
        if (listening) { stopListening(); return; }
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') {
            startListeningBrowser({ onText, onStatus, onState });
            return;
        }
        let stream = null;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch {
            if (onStatus) onStatus('دسترسی میکروفون داده نشد — مجوز مرورگر را فعال کن.');
            return;
        }
        const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg']
            .find((m) => MediaRecorder.isTypeSupported(m)) || '';
        const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        const chunks = [];
        let tooLong = null;
        listening = true;
        if (onState) onState(true);
        if (onStatus) onStatus('🎤 دارم گوش می‌دهم… صحبت کن (دوباره بزن تا تمام شود)');
        rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
        rec.onstop = async () => {
            stream.getTracks().forEach((t) => t.stop());
            clearTimeout(tooLong);
            listening = false;
            stopRecorder = null;
            if (onState) onState(false);
            const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
            if (!blob.size) { if (onStatus) onStatus('صدایی ضبط نشد؛ دوباره امتحان کن.'); return; }
            if (onStatus) onStatus('⏳ دارم حرفت را می‌نویسم…');
            try {
                const text = await transcribe(blob);
                if (onStatus) onStatus('نوشته شد ✓');
                if (text && onText) onText(text);
            } catch (err) {
                // سرور تشخیص گفتار ندارد → تشخیص مرورگر برای دفعهٔ بعد
                if (onStatus) onStatus(err && err.fallback === false
                    ? 'سرور تشخیص گفتار ندارد (کلید ارائه‌دهندهٔ صوت ثبت نشده) — تایپ کن.'
                    : 'تبدیل نشد؛ دوباره بزن یا سؤالت را تایپ کن.');
            }
        };
        rec.start();
        tooLong = setTimeout(() => { try { rec.stop(); } catch (_) { /* noop */ } }, 20000);   // حداکثر ۲۰ ثانیه
        stopRecorder = () => { try { rec.stop(); } catch (_) { /* noop */ } };
    }

    function stopListening() {
        if (stopRecorder) stopRecorder();
    }

    /* ── پرس‌وجو با دانستن صفحهٔ فعلی ── */
    async function ask(qText, history) {
        const q = (qText || '').trim();
        if (!q) return { text: '', cards: [] };
        const localCmd = matchLocalIntent(q);
        if (localCmd) {
            if (localCmd.type === 'nav') navigateToPage(localCmd.target);
            else if (localCmd.target === 'open_pomodoro') window.PomodoroApp?.open?.();
        }
        const info = getActivePageInfo();
        info.dom_context = info.dom_context.slice(0, 1500);     // پاسخ سریع‌تر: متن کوتاه‌تر
        const image_base64 = captureFrameBase64();
        const hist = Array.isArray(history) ? history : liveHistory;
        const res = await fetch('/api/ai/live-assist', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...info, message: q, image_base64, history: hist.slice(-6) }),
        });
        const data = await res.json().catch(() => ({}));
        const rawReply = data.reply || data.error || 'پاسخی دریافت نشد.';
        const parsed = runTagCommands(rawReply);
        hist.push({ role: 'user', content: q }, { role: 'assistant', content: parsed.text });
        if (hist.length > 12) hist.splice(0, hist.length - 12);
        return {
            text: parsed.text,
            cards: parsed.cards,
            audio: data.audio_wav_b64 || '',
            model: data.model || '',
            source: data.source || '',
        };
    }

    function screenOn() { return Boolean(screenStream); }

    window.LiveGemini = {
        ask,
        startListening,
        stopListening,
        isListening: () => listening,
        toggleScreen: async () => {
            await toggleScreenShare(null, null);
            return screenOn();
        },
        screenOn,
        setSpeak: (on) => { speakReply = Boolean(on); if (!speakReply) stopCurrentAudio(); },
        speak: speakPersian,
        stopAudio: stopCurrentAudio,
    };

    /* بازکردن «طوطی زنده»: پنل طوطی با حالت دیدن صفحه */
    window.openLiveGemini = () => {
        if (window.Hoosha && typeof window.Hoosha.openChat === 'function') window.Hoosha.openChat({ live: true });
    };
    window.toggleLiveGemini = () => window.openLiveGemini();

    function mountLiveEntry() {
        const pomoBtn = document.getElementById('pomo-toggle-btn') || document.getElementById('sound-toggle');
        let btn = document.getElementById('live-gemini-btn');
        if (!btn && pomoBtn) {
            btn = document.createElement('button');
            btn.type = 'button';
            btn.id = 'live-gemini-btn';
            btn.className = 'menu-btn theme-toggle-btn';
            btn.textContent = '🎙️ طوطی زنده (صدا + دیدن صفحه)';
            pomoBtn.insertAdjacentElement('afterend', btn);
        }
        btn?.addEventListener('click', () => window.openLiveGemini());
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', mountLiveEntry);
    } else {
        mountLiveEntry();
    }
})();
