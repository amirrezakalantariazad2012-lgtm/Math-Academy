/* ═══════════════ راند ۴۵ — بازطراحی کامل بخش آزمون‌ها ═══════════════
 * جریان جدید آزمون هوشمند:
 *   تب «آزمون هوشمند» (پیش‌فرض): یک دکمهٔ بزرگ — سرور تعداد و مباحث را از پایهٔ
 *   کاربر تعیین می‌کند (بدون انتخاب مبحث). حالت عمیق = سنجش تطبیقی.
 *   صفحهٔ آزمون: کارت مدرن تک‌سؤالی + نوار پیشرفت + پالت چیپی + الف/ب/ج/د
 *   نتایج: حلقهٔ نمره (SVG) + تحلیل مبحث + ریشه‌یابی خطا + مسیر جبرانی + مرور AI
 *   مرور: رندر مشترک QuizReviewRenderer (لاتکس سالم — مثل صفحهٔ آزمون)
 * تب‌های قدیمی (تنظیمات/سوالات من/آزمون‌های من) دست‌نخورده می‌مانند.
 */
(function () {
    'use strict';

    const state = {
        examId: null,
        mode: 'quick',
        total: 0,
        questions: [],
        answers: [],       // {index, selected, flagged}
        current: 0,
        startedAt: null,
        elapsedTimer: null,
        result: null,
        reviewData: null,
        aiReviewText: null,
        preview: null,
    };

    /* ── ابزار ── */
    const $ = (id) => document.getElementById(id);
    const esc = (t) => (window.QuizMath && QuizMath.escapeHtml) ? QuizMath.escapeHtml(t) : String(t);
    const fmt = (t) => (window.QuizMath && QuizMath.formatText) ? QuizMath.formatText(t) : esc(t);
    const LETTERS = ['الف', 'ب', 'ج', 'د', 'ه', 'و'];

    /* راند ۵۹: مهمان نباید به دکمهٔ شروع آزمون بربخورد و بعداً دیالوگ «خطا» بگیرد —
       پیش از هر چیز گیت دوستانه در همان UI اعمال می‌شود (سرور به هر حال ۴۰۱ می‌دهد). */
    function isGuest() {
        try {
            const u = JSON.parse(sessionStorage.getItem('user') || 'null');
            return !u || !u.id || u.id === 0;
        } catch (e) { return true; }
    }
    function guestStartNotice() {
        const msg = 'آزمون هوشمند برای ساختن پروفایل تطبیقی تو به حساب کاربری نیاز دارد. ' +
            'می‌توانی همین حالا از صفحهٔ ورود، حساب بسازی یا با دکمهٔ «⚙️ تنظیمات پیشرفته» آزمون عادی مهمان را تجربه کنی.';
        if (typeof window.showAppAlert === 'function') {
            window.showAppAlert(msg, 'دسترسی محدود', 'warning');
        } else {
            alert(msg);
        }
    }
    function lockStartButtonsForGuest() {
        if (!isGuest()) return;
        [['qrs-start-quick', '🎯 شروع آزمون هوشمند 🔒'], ['qrs-start-deep', '🧠 آزمون عمیق (تطبیقی) 🔒']]
            .forEach(([id, label]) => {
                const b = $(id);
                if (!b) return;
                b.disabled = true;
                b.title = 'برای مهمان قفل است — با ورود به حساب فعال می‌شود';
                const span = b.querySelector('.qrs-btn-ico');
                const textNode = [...b.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
                if (textNode) textNode.textContent = ' ' + label.replace(/^.*?\s/, '');
                if (span) span.textContent = '🔒';
            });
        const line = $('qrs-preview-line');
        if (line) line.textContent = 'حساب کاربری نداری؟ با ساخت حساب، آزمون هوشمند شخصی تو فعال می‌شود.';
    }

    function faNum(n) {
        try { return new Intl.NumberFormat('fa-IR').format(Number(n) || 0); } catch (e) { return String(n); }
    }
    /* راند ۴۷: ارقام یک رشته (مثل «۰۴») — faNum صفرِ ابتدایی را می‌انداخت و تایمر
       به شکل «۰:۰4» (مخلوط فارسی/لاتین) دیده می‌شد */
    function faDigits(s) {
        return String(s).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]);
    }
    function clockText(totalSec) {
        const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
        return faDigits(Math.floor(sec / 60)) + ':' + faDigits(String(sec % 60).padStart(2, '0'));
    }
    function elapsedSeconds() {
        return state.startedAt ? Math.max(0, Math.round((Date.now() - state.startedAt) / 1000)) : 0;
    }
    /* نمرهٔ بیست‌جزئی با یک رقم اعشار (۱٫۶۷ → ۱٫۷) */
    function score20Text(v) {
        const n = Number(v);
        if (!isFinite(n)) return '۰';
        return faNum(Math.round(n * 10) / 10);
    }
    function appConfirm(message, title) {
        if (typeof window.showAppConfirm === 'function') return window.showAppConfirm(message, title);
        return Promise.resolve(false);   // بدون دیالوگ سفارشی، عملیات خطرناک انجام نمی‌شود
    }
    function scoreColor(pct) {
        if (pct >= 80) return '#10b981';
        if (pct >= 50) return '#f59e0b';
        return '#ef4444';
    }
    function faDate(iso) {
        try {
            const d = new Date(iso);
            if (isNaN(d)) return '—';
            return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short' }).format(d);
        } catch (e) { return '—'; }
    }

    /* ═══ ۱) ساخت تب و پنل‌ها (الگوی quiz_history.js: retry + MutationObserver) ═══ */

    const P_SMART = 'qrs-smart';
    const P_EXAM = 'qrs-exam';
    const P_RESULTS = 'qrs-results';
    const P_REVIEW = 'qrs-review';

    function ensureUI() {
        if ($(P_SMART)) return;
        const tabs = document.querySelector('.quiz-tabs');
        if (!tabs) return;

        // ── تب «آزمون هوشمند» به‌عنوان تب اول ──
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'quiz-tab';
        tab.dataset.quizTab = 'smart';
        tab.id = 'qrs-smart-tab';
        tab.textContent = '🚀 آزمون هوشمند';
        tabs.insertBefore(tab, tabs.firstChild);

        // ── پنل‌ها قبل از quiz-setup ──
        const setup = document.getElementById('quiz-setup');
        const mount = setup && setup.parentElement
            ? setup.parentElement
            : document.querySelector('.quiz-module');
        if (!mount) return;

        const wrap = document.createElement('div');
        wrap.id = 'qrs-panels';
        wrap.innerHTML = buildPanelsHtml();
        mount.insertBefore(wrap, setup);

        tab.addEventListener('click', () => activateSmart());
        hookOtherTabs();
        bindEvents();
        loadPreview();
    }

    function buildPanelsHtml() {
        return `
        <div id="${P_SMART}" class="quiz-panel qrs-panel">
            <div class="qrs-hero">
                <div class="qrs-hero-badge">🚀 آزمون هوشمند</div>
                <h2 class="qrs-hero-title">آزمونت را با یک کلیک شروع کن</h2>
                <p class="qrs-hero-sub">تعداد سؤال‌ها، مباحث و سطح سختی خودکار از پایهٔ تحصیلی‌ات انتخاب می‌شود — از کتاب درسی، تکمیلی و ویژهٔ سمپاد.</p>
                <div class="qrs-hero-card">
                    <button type="button" id="qrs-start-quick" class="qrs-btn qrs-btn--primary">
                        <span class="qrs-btn-ico">🎯</span> شروع آزمون هوشمند
                    </button>
                    <button type="button" id="qrs-start-deep" class="qrs-btn qrs-btn--deep">
                        <span class="qrs-btn-ico">🧠</span> آزمون عمیق (تطبیقی)
                    </button>
                    <p class="qrs-preview" id="qrs-preview-line">⏳ در حال آماده‌سازی…</p>
                    <div class="qrs-hero-links">
                        <button type="button" id="qrs-goto-history" class="qrs-link">🗂️ آزمون‌های من</button>
                        <span class="qrs-dot">·</span>
                        <button type="button" id="qrs-advanced" class="qrs-link">⚙️ تنظیمات پیشرفته (انتخاب دستی مبحث)</button>
                    </div>
                </div>
                <div class="qrs-feats">
                    <div class="qrs-feat"><span class="qrs-feat-ico">🎚️</span><b>سنجش تطبیقی</b><small>در آزمون عمیق، سختی سؤال بعدی به پاسخ‌های تو تنظیم می‌شود</small></div>
                    <div class="qrs-feat"><span class="qrs-feat-ico">🔍</span><b>ریشه‌یابی خطا</b><small>نوع خطای هر سؤال تحلیل و مبحث ضعیف پیدا می‌شود</small></div>
                    <div class="qrs-feat"><span class="qrs-feat-ico">🗺️</span><b>مسیر جبرانی</b><small>درس و تمرین پیشنهادی برای هر مبحث ضعیف</small></div>
                </div>
            </div>
        </div>

        <div id="${P_EXAM}" class="quiz-panel quiz-panel-hidden">
            <div class="qrs-exam-hud">
                <div class="qrs-exam-hud-row">
                    <span class="qrs-hud-stat" id="qrs-hud-counter">📌 سؤال ۱ از ۱۲</span>
                    <span class="qrs-hud-stat" id="qrs-hud-answered">✅ ۰ پاسخ‌داده</span>
                    <span class="qrs-hud-stat qrs-hud-timer" id="qrs-hud-timer">⏱ ۰:۰۰</span>
                </div>
                <div class="qrs-progress"><i id="qrs-progress-fill"></i></div>
            </div>
            <div class="qrs-palette" id="qrs-palette"></div>
            <div class="qrs-qcard" id="qrs-qcard"></div>
            <div class="qrs-exam-nav" id="qrs-exam-nav"></div>
        </div>

        <div id="${P_RESULTS}" class="quiz-panel quiz-panel-hidden">
            <div id="qrs-results-body"></div>
        </div>

        <div id="${P_REVIEW}" class="quiz-panel quiz-panel-hidden">
            <div class="qrs-review-head">
                <button type="button" id="qrs-review-back" class="qrs-btn qrs-btn--ghost">⬅️ بازگشت به نتایج</button>
                <h3>📖 مرور سؤال‌ها</h3>
            </div>
            <div class="qrs-review-nav" id="qrs-review-nav"></div>
            <div id="qrs-review-body"></div>
        </div>`;
    }

    /* ── مدیریت تب‌ها (کپی الگوی quiz_history) ── */
    function hideAllPanels() {
        ['quiz-setup', 'quiz-exam', 'quiz-results', 'quiz-review', 'quiz-my-questions',
         'quiz-history-panel'].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.classList.add('quiz-panel-hidden');
        });
        [P_SMART, P_EXAM, P_RESULTS, P_REVIEW].forEach((id) => {
            const el = document.getElementById(id);
            if (el) el.classList.add('quiz-panel-hidden');
        });
    }

    function setTabActive(key) {
        document.querySelectorAll('.quiz-tab').forEach((t) =>
            t.classList.toggle('active', t.dataset.quizTab === key));
    }

    /* عنوان و توضیح بالای صفحه باید با پنلی که دیده می‌شود هم‌خوان باشد
       (قبلاً وسط آزمون هم «ساخت و برگزاری آزمون» می‌ماند) */
    function setHeader(title, subtitle) {
        const h = document.querySelector('.quiz-main-title');
        const p = document.querySelector('.quiz-subtitle');
        if (h && title) h.textContent = title;
        if (p && subtitle) p.textContent = subtitle;
    }

    function showQrsPanel(id) {
        hideAllPanels();
        const el = document.getElementById(id);
        if (el) el.classList.remove('quiz-panel-hidden');
        const tabsEl = document.querySelector('.quiz-tabs');
        if (tabsEl) tabsEl.style.display = (id === P_SMART) ? '' : 'none';
        const back = document.getElementById('quiz-back-panel');
        if (back) back.style.display = 'none';
        if (id === P_EXAM) setHeader('آزمون', 'سؤال‌ها را یکی‌یکی جواب بده؛ در پایان «ثبت و پایان آزمون» را بزن');
        else if (id === P_RESULTS) setHeader('نتیجهٔ آزمون', 'تحلیل عملکردت و مسیر جبرانی');
        else if (id === P_REVIEW) setHeader('مرور سؤال‌ها', 'پاسخ درست و توضیح هر سؤال');
        if (id === P_SMART) setHeader('آزمون هوشمند', 'با یک کلیک شروع کن؛ تعداد و مباحث خودکار از پایهٔ تو انتخاب می‌شود');
        if (id !== P_SMART) scrollToExam(false);
    }

    /* راند ۵۷: پنل آزمون همیشه از بالای خودش دیده شود — قبلاً بعد از «شروع»،
       صفحهٔ همان‌جا که دکمه بود (پایینِ کارت شروع) می‌مانست و کاربر باید
       اسکرول می‌کرد تا سؤال اول را ببیند.
       راند ۵۷ (پس از استقرار): هدف اسکرول کارتِ سؤال است نه کل پنل —
       چون بالای پنل (HUD/تیترها) ~۵۰۰px جا می‌گیرد و سؤال زیر دید می‌ماند. */
    function scrollToExam(smooth) {
        const target = $('qrs-qcard') || $(P_EXAM) || document.querySelector('.quiz-module');
        if (!target) return;
        const main = document.querySelector('.main');
        const behavior = smooth ? 'smooth' : 'auto';
        const mainScrolls = main && main.scrollHeight - main.clientHeight > 4 &&
            /auto|scroll/.test(getComputedStyle(main).overflowY);
        if (mainScrolls) {
            const mr = main.getBoundingClientRect();
            const tr = target.getBoundingClientRect();
            const delta = tr.top - mr.top - 14;
            // فقط وقتی لازم است جابه‌جا کن (سؤالِ در دید، پرش ندارد)
            if (Math.abs(delta) > 24 || tr.bottom > mr.bottom + 4) {
                main.scrollTo({ top: Math.max(0, main.scrollTop + delta), behavior });
            }
        } else {
            /* راند ۵۷ (پس از استقرار): در دسکتاپ .main ارتفاعِ کامل محتوا دارد و
               اسکرول در سطح پنجره است — سؤالِ «زیرِ دید» هم باید بالا بیاید،
               نه فقط وقتی بالای دید است (باگ قبلی: صفحه روی سؤال نمی‌ماند). */
            const tr = target.getBoundingClientRect();
            const delta = tr.top - 14;
            if (Math.abs(delta) > 24 || tr.bottom > window.innerHeight + 4) {
                window.scrollTo({ top: Math.max(0, window.scrollY + delta), behavior });
            }
        }
    }

    /* راند ۵۷: ورود به صفحهٔ آزمون — بدون تأخیر، تب درست فعال شود */
    function enterPage() {
        ensureUI();
        const active = document.querySelector('.quiz-tab.active');
        if (active && active.dataset.quizTab === 'setup') openSetupTab(false);
        else activateSmart();
    }

    /* راند ۵۷: بازکردن صریح تب «تنظیمات آزمون» (انتخاب دستی مبحث) —
       قبلاً فقط click روی تب زده می‌شد و پنل‌های آزمون هوشمند روش می‌ماندند */
    function openSetupTab(scroll) {
        ensureUI();
        const tab = document.querySelector('.quiz-tab[data-quiz-tab="setup"]');
        document.querySelectorAll('.quiz-tab').forEach((t) => t.classList.toggle('active', t === tab));
        [P_SMART, P_EXAM, P_RESULTS, P_REVIEW].forEach((id) => $(id)?.classList.add('quiz-panel-hidden'));
        const setup = document.getElementById('quiz-setup');
        const my = document.getElementById('quiz-my-questions');
        const history = document.getElementById('quiz-history-panel');
        setup?.classList.remove('quiz-panel-hidden');
        my?.classList.add('quiz-panel-hidden');
        history?.classList.add('quiz-panel-hidden');
        const tabsEl = document.querySelector('.quiz-tabs');
        if (tabsEl) tabsEl.style.display = '';
        setHeader('تنظیمات آزمون', 'برای هر مبحث تعداد سوال مورد نظر را انتخاب کنید');
        if (typeof window.refreshQuizTopics === 'function') {
            try { window.refreshQuizTopics(); } catch (_) { /* noop */ }
        }
        if (scroll !== false) {
            const target = document.querySelector('.quiz-module');
            const main = document.querySelector('.main');
            if (target && main) {
                const delta = target.getBoundingClientRect().top - main.getBoundingClientRect().top - 14;
                main.scrollTo({ top: Math.max(0, main.scrollTop + delta), behavior: 'smooth' });
            }
        }
    }

    function activateSmart() {
        setTabActive('smart');
        // آزمونِ نیمه‌کارهٔ همان نشست (مثلاً بعد از رفتن به صفحهٔ دیگر و برگشتن) ادامه می‌یابد
        if (state.examId && !state.result && state.questions.length) {
            showQrsPanel(P_EXAM);
            renderExam();
            if (!state.elapsedTimer) startElapsedTimer();
            return;
        }
        showQrsPanel(P_SMART);
        if (!state.preview) loadPreview();
    }

    async function autoExitIfLeavingQuiz() {
        /* اگر آزمون در جریان است و کاربر می‌خواهد صفحهٔ آزمون را ترک کند،
           خروج خودکار با یک تأیید — وگرنه آزمون روی سرور باز می‌ماند و
           گیت ضدتقلب AI کاربر را برای همیشه قفل می‌کند (آزمون زومبی). */
        if (!state.examId || state.result) return true;
        const ok = await appConfirm(
            'آزمونت در جریان است. اگر الان بروی، این آزمون بدون ثبت نمره بسته می‌شود. بروی؟',
            'خروج از آزمون',
        );
        if (!ok) return false;
        try {
            await fetch('/api/quiz/exam/abandon', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'abandon', exam_id: state.examId }),
            });
        } catch (_) { /* noop */ }
        stopElapsedTimer();
        setExamLock(false);
        state.examId = null;
        state.questions = [];
        state.answers = [];
        state.result = null;
        return true;
    }

    /* قفل ضدتقلب: در طول آزمون چت/طوطی به سؤال‌های درسی جواب نمی‌دهند (پرچم مشترک quiz.js) */
    function setExamLock(on) {
        try {
            if (on) document.body.dataset.examActive = '1';
            else delete document.body.dataset.examActive;
        } catch (_) { /* noop */ }
    }

    function hookOtherTabs() {
        document.querySelectorAll('.quiz-tab').forEach((t) => {
            if (t.dataset.quizTab === 'smart') return;
            t.addEventListener('click', () => {
                [P_SMART, P_EXAM, P_RESULTS, P_REVIEW].forEach((id) => {
                    const el = document.getElementById(id);
                    if (el) el.classList.add('quiz-panel-hidden');
                });
            });
        });
    }

    /* ═══ ۲) پیش‌نمایش (GET /api/quiz/exam/preview) ═══ */

    async function loadPreview() {
        const line = $('qrs-preview-line');
        try {
            const r = await fetch('/api/quiz/exam/preview');
            const d = await r.json();
            if (!d.success) throw new Error(d.error || 'خطا');
            state.preview = d;
            if (line) {
                line.innerHTML = `برای پایهٔ <b>${esc(d.grade_name || d.grade)}</b>: <b>${faNum(d.count)}</b> سؤال از <b>${faNum(d.topic_count)}</b> مبحث پایهٔ خودت` +
                    (d.is_sampad ? ' <span class="qrs-sampad-chip">🏅 شامل مباحث ویژهٔ سمپاد</span>' : '');
            }
        } catch (e) {
            if (line) line.textContent = 'برای شروع، وارد حساب کاربری شوید.';
        }
    }

    /* ═══ ۳) شروع آزمون ═══ */

    async function startExam(mode, topicIds) {
        if (isGuest()) { guestStartNotice(); return; }   /* راند ۵۹: گیت مهمان پیش از fetch */
        const btn = mode === 'deep' ? $('qrs-start-deep') : $('qrs-start-quick');
        if (btn) { btn.disabled = true; btn.classList.add('qrs-loading'); }
        try {
            const body = { mode };
            if (topicIds && topicIds.length) body.topic_ids = topicIds;
            const r = await fetch('/api/quiz/exam/start', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            const d = await r.json();
            if (!d.success) {
                if (typeof showAppAlert === 'function') showAppAlert(d.error || 'خطا در ساخت آزمون', 'خطا', 'error');
                return;
            }
            state.examId = d.exam_id;
            state.mode = d.mode;
            state.total = d.total;
            state.questions = d.questions || [];
            state.answers = state.questions.map(() => ({ selected: null, flagged: false }));
            state.current = 0;
            state.result = null;
            state.reviewData = null;
            state.aiReviewText = null;
            state.startedAt = Date.now();
            setExamLock(true);
            showQrsPanel(P_EXAM);
            renderExam();
            scrollToExam(false);
            startElapsedTimer();
            // تور راهنمای اولین ورود وسط آزمون باز نشود
            if (typeof window.closeOnboardingTour === 'function') {
                try { window.closeOnboardingTour(); } catch (_) { /* noop */ }
            }
        } catch (e) {
            if (typeof showAppAlert === 'function') showAppAlert('خطا در ارتباط با سرور', 'خطا', 'error');
        } finally {
            if (btn) { btn.disabled = false; btn.classList.remove('qrs-loading'); }
        }
    }

    /* ═══ ۴) صفحهٔ آزمون ═══ */

    function startElapsedTimer() {
        stopElapsedTimer();
        state.elapsedTimer = setInterval(() => {
            const el = $('qrs-hud-timer');
            if (!el || !state.startedAt) return;
            el.textContent = '⏱ ' + clockText((Date.now() - state.startedAt) / 1000);
        }, 1000);
    }
    function stopElapsedTimer() {
        if (state.elapsedTimer) { clearInterval(state.elapsedTimer); state.elapsedTimer = null; }
    }

    function answeredCount() {
        return state.answers.filter((a) => a && a.selected !== null).length;
    }

    function updateExamHud() {
        const total = state.total || 1;
        const ans = answeredCount();
        const counter = $('qrs-hud-counter');
        if (counter) counter.textContent = '📌 سؤال ' + faNum(state.current + 1) + ' از ' + faNum(total);
        const ansEl = $('qrs-hud-answered');
        if (ansEl) ansEl.textContent = '✅ ' + faNum(ans) + ' پاسخ‌داده';
        const fill = $('qrs-progress-fill');
        if (fill) fill.style.width = Math.round((ans / total) * 100) + '%';
        renderPalette();
    }

    function renderPalette() {
        const host = $('qrs-palette');
        if (!host) return;
        host.innerHTML = state.questions.map((_, i) => {
            const a = state.answers[i] || {};
            const cls = ['qrs-chip'];
            if (a.selected !== null) cls.push('qrs-chip--answered');
            if (a.flagged) cls.push('qrs-chip--flagged');
            if (i === state.current) cls.push('qrs-chip--current');
            return `<button type="button" class="${cls.join(' ')}" data-goto="${i}" title="سؤال ${faNum(i + 1)}">${faNum(i + 1)}</button>`;
        }).join('');
        host.querySelectorAll('[data-goto]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.current = Number(btn.dataset.goto);
                renderExam();
                scrollToExam(false);
            });
        });
    }

    function renderExam() {
        state.current = Math.min(Math.max(state.current, 0), state.questions.length - 1);
        const q = state.questions[state.current];
        if (!q) return;
        const card = $('qrs-qcard');
        if (!card) return;
        const a = state.answers[state.current] || { selected: null, flagged: false };

        /* راند ۵۷: سؤالِ بدون figure → شکل خودکار از متن سؤال (AutoFigure) */
        const autoFig = !q.figure && window.AutoFigure ? window.AutoFigure.specFor(q) : null;
        const figSpec = q.figure || autoFig;
        card.innerHTML = `
            <div class="qrs-qmeta">
                <span class="qrs-qmeta-topic">${esc(q.topic_title || '')}</span>
                <span class="qrs-qmeta-diff">${esc(q.difficulty || '')}</span>
                ${q.qtype ? `<span class="qrs-qmeta-type">${esc(q.qtype)}</span>` : ''}
                ${state.mode === 'deep' ? '<span class="qrs-qmeta-adaptive">🧠 تطبیقی</span>' : ''}
            </div>
            <div class="qrs-qtext quiz-math-content">${fmt(q.text || '')}</div>
            ${figSpec ? '<div class="qrs-qfig" id="qrs-qfig"></div>' : ''}
            <div class="qrs-options" id="qrs-options"></div>
            <div class="qrs-qfooter">
                <button type="button" id="qrs-flag" class="qrs-flag ${a.flagged ? 'qrs-flag--on' : ''}">
                    ${a.flagged ? '⚑ نشان‌شده' : '⚑ نشان‌گذاری'}
                </button>
            </div>`;

        // گزینه‌ها — الف/ب/ج/د + لاتکس
        const optsBox = $('qrs-options');
        (q.options || []).forEach((opt, i) => {
            let body = String(opt || '').trim();
            body = body.replace(/^\s*(?:الف|[بجد])\s*\)\s*[\u200e\u200f\u202a-\u202e\u2066-\u2069\u00a0]?\s*/, '');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'qrs-option quiz-math-content' +
                (a.selected === i ? ' qrs-option--selected' : '');
            btn.dataset.index = String(i);
            btn.innerHTML = `<span class="qrs-option-letter">${LETTERS[i] || faNum(i + 1)})</span>
                             <span class="qrs-option-body quiz-math-content">${fmt(body)}</span>`;
            btn.addEventListener('click', () => selectOption(i));
            optsBox.appendChild(btn);
        });

        // شکل هندسی
        const figBox = $('qrs-qfig');
        if (figBox && figSpec && window.GeoFigure) {
            try {
                if (window.GeoFigure.validate && !window.GeoFigure.validate(figSpec).ok) {
                    figBox.remove();
                } else if (figSpec.pick && figSpec.pick.length) {
                    window.GeoFigure.renderPick(figBox, figSpec, (idx) => selectOption(idx));
                } else {
                    window.GeoFigure.render(figBox, figSpec);
                }
            } catch (e) { try { figBox.remove(); } catch (_) { /* noop */ } }
        } else if (figBox) {
            figBox.remove();
        }

        // نشان‌گذاری
        $('qrs-flag')?.addEventListener('click', () => {
            const rec = state.answers[state.current] || (state.answers[state.current] = { selected: null, flagged: false });
            rec.flagged = !rec.flagged;
            renderExam();
        });

        renderExamNav();
        updateExamHud();
    }

    function renderExamNav() {
        const nav = $('qrs-exam-nav');
        if (!nav) return;
        const total = state.questions.length;
        nav.innerHTML = `
            <div class="qrs-nav-row">
                <button type="button" class="qrs-btn qrs-btn--nav" id="qrs-exit" title="خروج از آزمون (پاسخ‌های داده‌شده از بین می‌رود)">خروج</button>
                <span class="qrs-nav-mid">
                    <button type="button" class="qrs-btn qrs-btn--nav" id="qrs-prev" ${state.current <= 0 ? 'disabled' : ''}>→ قبلی</button>
                    <span class="qrs-nav-status">${faNum(state.current + 1)} / ${faNum(total)}</span>
                </span>
                ${state.current >= total - 1
                    ? '<button type="button" class="qrs-btn qrs-btn--finish" id="qrs-finish">✅ ثبت و پایان آزمون</button>'
                    : '<button type="button" class="qrs-btn qrs-btn--nav" id="qrs-next">بعدی ←</button>'}
            </div>
            <p class="qrs-nav-hint">${state.current >= total - 1
                ? (answeredCount() < total
                    ? `${faNum(state.total - answeredCount())} سؤال بی‌پاسخ مانده؛ با شماره‌های پالت می‌توانی به آن‌ها برگردی`
                    : 'همهٔ سؤال‌ها را جواب دادی؛ حالا آزمون را ثبت کن')
                : 'برای رفتن به سؤال بعد دکمهٔ «بعدی» را بزن یا روی شمارهٔ سؤال‌ها کلیک کن'}</p>`;
        $('qrs-exit')?.addEventListener('click', exitExam);
        $('qrs-prev')?.addEventListener('click', () => { if (state.current > 0) { state.current -= 1; renderExam(); scrollToExam(false); } });
        $('qrs-next')?.addEventListener('click', () => { if (state.current < total - 1) { state.current += 1; renderExam(); scrollToExam(false); } });
        $('qrs-finish')?.addEventListener('click', confirmFinish);
    }

    async function exitExam() {
        const ok = await appConfirm('از آزمون بیرون می‌روی؟ پاسخ‌های این آزمون ثبت نمی‌شوند.', 'خروج از آزمون');
        if (!ok) return;
        stopElapsedTimer();
        setExamLock(false);
        state.examId = null;
        state.questions = [];
        state.answers = [];
        state.result = null;
        state.reviewData = null;
        activateSmart();
    }

    async function selectOption(i) {
        const idx = state.current;
        const rec = state.answers[idx] || (state.answers[idx] = { selected: null, flagged: false });
        rec.selected = i;
        // نشان بصری فوری + ثبت بی‌صدا در سرور
        document.querySelectorAll('#qrs-options .qrs-option').forEach((b) =>
            b.classList.toggle('qrs-option--selected', Number(b.dataset.index) === i));
        try {
            fetch('/api/quiz/exam/answer', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ exam_id: state.examId, q_index: idx, answer: i }),
            }).then((r) => r.json()).then((d) => {
                // تعویض تطبیقی سؤال بعدی (حالت عمیق)
                if (d && d.success && d.adaptive_swap && d.adaptive_swap.question) {
                    const sw = d.adaptive_swap;
                    const swIdx = Number(sw.index);
                    if (swIdx > -1 && swIdx < state.questions.length && state.answers[swIdx] && state.answers[swIdx].selected === null) {
                        state.questions[swIdx] = sw.question;
                        if (swIdx === state.current) renderExam();
                        else renderPalette();
                    }
                }
            }).catch(() => { /* offline-tolerant: پاسخ محلی نگه داشته می‌شود */ });
        } catch (e) { /* noop */ }
        updateExamHud();
        // رفتن خودکار به سؤال بعدی — فقط اگر هنوز روی همان سؤالیم (راند ۴۷: اگر
        // دانش‌آموز ظرف این مدت به سؤال دیگری رفته باشد، دوباره جابه‌جا نمی‌شود)
        if (idx < state.questions.length - 1) {
            setTimeout(() => {
                if (state.current !== idx || !$('qrs-exam') || $('qrs-exam').classList.contains('quiz-panel-hidden')) return;
                state.current = idx + 1;
                renderExam();
                scrollToExam(true);
            }, 420);
        } else {
            renderExamNav();
        }
    }

    async function confirmFinish() {
        if (state.finishing) return;          // دوبار کلیک = دو دیالوگ
        state.finishing = true;
        try {
            const unanswered = state.total - answeredCount();
            const ok = await appConfirm(unanswered > 0
                ? `${faNum(unanswered)} سؤال بی‌پاسخ داری و هر کدام صفر می‌شود. ثبت نهایی شود؟`
                : 'همهٔ سؤال‌ها پاسخ داده شد. ثبت نهایی شود؟', 'پایان آزمون');
            if (!ok) return;
            finishExam();
        } finally {
            state.finishing = false;
        }
    }

    async function finishExam() {
        stopElapsedTimer();
        setExamLock(false);
        const nav = $('qrs-exam-nav');
        if (nav) nav.innerHTML = '<div class="qrs-finish-wait">⏳ در حال تصحیح… چند لحظه صبر کن.</div>';
        try {
            const r = await fetch('/api/quiz/exam/finish', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ exam_id: state.examId, elapsed_sec: elapsedSeconds() }),
            });
            const d = await r.json();
            if (!d.success) throw new Error(d.error || 'خطا در تصحیح');
            state.result = d;
            try {
                if (window.SoundFX) {
                    const pct = d.percent || 0;
                    if (pct >= 70) SoundFX.win(); else SoundFX.achievement();
                }
            } catch (_) { /* noop */ }
            renderResults();
            showQrsPanel(P_RESULTS);
        } catch (e) {
            if (typeof showAppAlert === 'function') showAppAlert(e.message || 'خطا در ارتباط با سرور', 'خطا', 'error');
            // تصحیح نشد → دانش‌آموز همان‌جا در آزمون می‌ماند و می‌تواند دوباره بزند
            state.result = null;
            setExamLock(true);
            if (!state.elapsedTimer) startElapsedTimer();
            renderExamNav();
        }
    }

    /* ═══ ۵) صفحهٔ نتایج ═══ */

    function scoreRingSvg(pct, color) {
        const r = 52;
        const c = 2 * Math.PI * r;
        const off = c * (1 - Math.min(100, Math.max(0, pct)) / 100);
        return `
        <div class="qrs-ring" style="--rc:${color}">
            <svg viewBox="0 0 120 120" class="qrs-ring-svg">
                <circle cx="60" cy="60" r="${r}" class="qrs-ring-bg"/>
                <circle cx="60" cy="60" r="${r}" class="qrs-ring-fill"
                        stroke-dasharray="${c}" stroke-dashoffset="${off}"/>
            </svg>
            <div class="qrs-ring-center">
                <b>${faNum(Math.round(pct))}٪</b>
                <small>نمره ${score20Text(state.result.score20)} از ۲۰</small>
            </div>
        </div>`;
    }

    function renderResults() {
        const d = state.result;
        if (!d) return;
        const body = $('qrs-results-body');
        if (!body) return;
        const pct = d.percent || 0;
        const color = scoreColor(pct);

        const topicRows = (d.topics || []).map((t) => {
            const tp = t.percent || 0;
            const tc = scoreColor(tp);
            return `
            <div class="qrs-tb-row">
                <span class="qrs-tb-name">${esc(t.title)}</span>
                <div class="qrs-tb-bar"><i style="width:${tp}%;background:${tc}"></i></div>
                <span class="qrs-tb-val">${faNum(t.correct)}/${faNum(t.total)} · ${faNum(tp)}٪</span>
            </div>`;
        }).join('');

        const diffRows = Object.entries(d.difficulty || {}).map(([k, v]) => {
            const p = v.total ? Math.round((v.correct / v.total) * 100) : 0;
            const dc = scoreColor(p);
            return `
            <div class="qrs-diff-row">
                <span class="qrs-diff-label">${esc(v.label || k)}</span>
                <div class="qrs-tb-bar"><i style="width:${p}%;background:${dc}"></i></div>
                <span class="qrs-diff-val">${faNum(v.correct)}/${faNum(v.total)}</span>
            </div>`;
        }).join('');

        const adaptiveChip = d.adaptive && d.adaptive.enabled
            ? `<span class="qrs-chip-info">🧠 سنجش تطبیقی: ${faNum(d.adaptive.swaps)} تعویض سختی · سطح پایانی ${esc(d.adaptive.final_level === 'easy' ? 'آسان' : d.adaptive.final_level === 'hard' ? 'سخت' : 'متوسط')}</span>`
            : '';

        const weakHtml = (d.weak_topics || []).length ? `
            <div class="qrs-card qrs-card--weak">
                <h4 class="qrs-card-title">🔍 ریشه‌یابی خطا — مباحث ضعیف</h4>
                ${(d.weak_topics || []).map((w) => `
                    <div class="qrs-weak-item">
                        <div class="qrs-weak-head">
                            <b>${esc(w.title)}</b>
                            <span>${faNum(w.wrong)} غلط از ${faNum(w.total)}</span>
                        </div>
                        <div class="qrs-weak-types">
                            ${(w.error_types || []).map((e) =>
                                `<span class="qrs-etype">${esc(e.fa || e.type)} ×${faNum(e.count)}</span>`).join('')}
                        </div>
                    </div>`).join('')}
            </div>` : '';

        const remedyHtml = (d.remedy || []).length ? `
            <div class="qrs-card qrs-card--remedy">
                <h4 class="qrs-card-title">🗺️ مسیر جبرانی پیشنهادی</h4>
                ${(d.remedy || []).map((r) => `
                    <div class="qrs-remedy-item" data-topic="${r.topic_id}">
                        <div class="qrs-remedy-title">${esc(r.title)}</div>
                        <div class="qrs-remedy-lessons">
                            ${(r.lessons || []).map((l) =>
                                `<button type="button" class="qrs-lesson-btn" data-lesson="${esc(l.id || '')}">📚 ${esc(l.title)}</button>`).join('')}
                        </div>
                        ${(r.practice || []).length
                            ? `<div class="qrs-remedy-practice">🎯 تمرین پیشنهادی: ${r.practice.map((pid) => '#' + faNum(pid)).join(' ، ')}</div>` : ''}
                    </div>`).join('')}
                <button type="button" id="qrs-start-remedy" class="qrs-btn qrs-btn--remedy">💪 شروع تمرین جبرانی (۸ سؤال از مباحث ضعیف)</button>
            </div>` : '';

        body.innerHTML = `
            <div class="qrs-results-hero">
                ${scoreRingSvg(pct, color)}
                <div class="qrs-results-stats">
                    <div class="qrs-results-title">${state.mode === 'deep' ? '🧠 آزمون عمیق تطبیقی' : state.mode === 'remedy' ? '💪 تمرین جبرانی' : '🎯 آزمون هوشمند'} — ${faDate(new Date().toISOString())}</div>
                    <div class="qrs-stat-row">
                        <span class="qrs-stat">✅ درست: <b>${faNum(d.correct)}</b></span>
                        <span class="qrs-stat">❌ غلط: <b>${faNum(d.wrong)}</b></span>
                        <span class="qrs-stat">📝 کل: <b>${faNum(d.total)}</b></span>
                        ${d.elapsed_sec != null ? `<span class="qrs-stat">⏱ زمان: <b>${clockText(d.elapsed_sec != null ? d.elapsed_sec : elapsedSeconds())}</b></span>` : ''}
                        ${d.xpAward ? `<span class="qrs-stat">⭐ XP: <b>+${faNum(d.xpAward)}</b></span>` : ''}
                    </div>
                    ${adaptiveChip}
                </div>
            </div>

            <div class="qrs-grid2">
                <div class="qrs-card">
                    <h4 class="qrs-card-title">📊 تحلیل مبحث‌به‌مبحث</h4>
                    ${topicRows || '<p class="qrs-muted">داده‌ای نیست</p>'}
                </div>
                <div class="qrs-card">
                    <h4 class="qrs-card-title">🎚️ تفکیک سطح سختی</h4>
                    ${diffRows || '<p class="qrs-muted">داده‌ای نیست</p>'}
                </div>
            </div>

            ${weakHtml}
            ${remedyHtml}

            <div class="qrs-res-actions">
                <button type="button" id="qrs-btn-review" class="qrs-btn qrs-btn--primary">📖 مرور سؤال‌ها</button>
                <button type="button" id="qrs-btn-ai" class="qrs-btn qrs-btn--ai">🤖 مرور با هوش مصنوعی</button>
                <button type="button" id="qrs-btn-new" class="qrs-btn qrs-btn--ghost">🔄 آزمون جدید</button>
            </div>
            <div id="qrs-ai-box" class="qrs-ai-box" hidden></div>`;

        // اتصال دکمه‌ها
        $('qrs-btn-review')?.addEventListener('click', openReview);
        $('qrs-btn-new')?.addEventListener('click', () => { resetToSmart(); });
        $('qrs-btn-ai')?.addEventListener('click', loadAiReview);
        $('qrs-start-remedy')?.addEventListener('click', () => {
            const tids = (state.result.weak_topics || []).map((w) => w.topic_id);
            if (!tids.length) return;
            startExam('remedy', tids);
        });
        body.querySelectorAll('.qrs-lesson-btn').forEach((btn) => {
            btn.addEventListener('click', () => openLessonById(btn.dataset.lesson));
        });
    }

    function openLessonById(lessonId) {
        if (!lessonId) return;
        // learn.js درس را با __pendingLessonId باز می‌کند
        if (typeof navigateToPage === 'function') {
            window.__pendingLessonId = lessonId;
            navigateToPage('learn', { force: true });
        } else {
            document.querySelector('.menu-btn[data-page="learn"]')?.click();
            window.__pendingLessonId = lessonId;
        }
    }

    async function loadAiReview() {
        const box = $('qrs-ai-box');
        const btn = $('qrs-btn-ai');
        if (!box || !state.examId) return;
        box.hidden = false;
        box.innerHTML = '<div class="qrs-ai-loading">🤖 معلم هوشمند دارد آزمونت را مرور می‌کند…</div>';
        if (btn) btn.disabled = true;
        try {
            const r = await fetch('/api/ai/exam-review', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ exam_id: state.examId }),
            });
            const d = await r.json();
            if (!d.success) throw new Error(d.error || 'خطا');
            state.aiReviewText = d.review;
            const html = (window.MDRender && MDRender.render)
                ? MDRender.render(String(d.review || ''))
                : `<p>${esc(d.review || '')}</p>`;
            box.innerHTML = `
                <div class="qrs-ai-card">
                    <div class="qrs-ai-head">🤖 مرور معلم هوشمند
                        <span class="qrs-ai-src">${d.source === 'ai' ? '✨ تولید هوش مصنوعی' : '📋 تحلیل بومی'}</span>
                    </div>
                    <div class="qrs-ai-body">${html}</div>
                </div>`;
            if (window.MDRender && typeof MDRender.tex === 'function') MDRender.tex(box);
        } catch (e) {
            box.innerHTML = `<div class="qrs-ai-card qrs-ai-card--err">❌ ${esc(e.message || 'الان ممکن نشد؛ دوباره تلاش کن')}</div>`;
        } finally {
            if (btn) btn.disabled = false;
        }
    }

    /* ═══ ۶) مرور سؤال‌به‌سؤال (رندرر مشترک — لاتکس سالم) ═══ */

    let reviewIndex = 0;

    async function openReview() {
        reviewIndex = 0;
        const body = $('qrs-review-body');
        if (!body) return;
        body.innerHTML = '<div class="qrs-finish-wait">⏳ در حال دریافت مرور…</div>';
        showQrsPanel(P_REVIEW);
        try {
            const r = await fetch('/api/quiz/exam/review/' + encodeURIComponent(state.examId));
            const d = await r.json();
            if (!d.success) throw new Error(d.error || 'خطا');
            state.reviewData = d.questions || [];
            renderReview();
        } catch (e) {
            body.innerHTML = `<div class="qrs-finish-wait">❌ ${esc(e.message)}</div>`;
        }
    }

    function renderReview() {
        const body = $('qrs-review-body');
        const nav = $('qrs-review-nav');
        const qs = state.reviewData || [];
        if (!body || !qs.length) return;
        reviewIndex = Math.min(Math.max(reviewIndex, 0), qs.length - 1);
        // رندرر مشترک — همان pipeline لاتکس صفحهٔ آزمون
        if (window.QuizReviewRenderer) {
            window.QuizReviewRenderer.render(body, qs[reviewIndex]);
        } else {
            body.innerHTML = `<div class="qrs-qtext">${fmt(qs[reviewIndex].text || '')}</div>`;
        }
        if (nav) {
            nav.innerHTML = `
                <div class="qrs-nav-row">
                    <button type="button" class="qrs-btn qrs-btn--nav" id="qrs-rv-prev" ${reviewIndex <= 0 ? 'disabled' : ''}>→ قبلی</button>
                    <span class="qrs-nav-status">${faNum(reviewIndex + 1)} / ${faNum(qs.length)}</span>
                    <button type="button" class="qrs-btn qrs-btn--nav" id="qrs-rv-next" ${reviewIndex >= qs.length - 1 ? 'disabled' : ''}>بعدی ←</button>
                </div>`;
            $('qrs-rv-prev')?.addEventListener('click', () => { reviewIndex -= 1; renderReview(); scrollToExam(true); });
            $('qrs-rv-next')?.addEventListener('click', () => { reviewIndex += 1; renderReview(); scrollToExam(true); });
        }
    }

    function resetToSmart() {
        stopElapsedTimer();
        state.examId = null;
        state.questions = [];
        state.answers = [];
        state.result = null;
        state.reviewData = null;
        state.aiReviewText = null;
        activateSmart();
        if (window.QuizHistory && typeof window.QuizHistory.load === 'function') {
            try { window.QuizHistory.load(); } catch (_) { /* noop */ }
        }
    }

    /* ═══ ۷) اتصال رویدادها ═══ */

    function bindEvents() {
        lockStartButtonsForGuest();   /* راند ۵۹: دکمه‌های شروع برای مهمان قفل+برچسب */
        $('qrs-start-quick')?.addEventListener('click', () => startExam('quick'));
        $('qrs-start-deep')?.addEventListener('click', () => startExam('deep'));
        $('qrs-goto-history')?.addEventListener('click', () => {
            const t = document.getElementById('quiz-history-tab');
            if (t) t.click();
        });
        $('qrs-advanced')?.addEventListener('click', () => openSetupTab(true));
        $('qrs-review-back')?.addEventListener('click', () => showQrsPanel(P_RESULTS));
    }

    /* ═══ ۸) init — SPA دیرتر پنل می‌سازد؛ retry + MutationObserver ═══ */
    function init() {
        if (window.__quizRedesignInit) return;
        let tries = 0;
        const tick = () => {
            if (document.querySelector('.quiz-tabs')) {
                window.__quizRedesignInit = true;
                try { enterPage(); } catch (_) { /* noop */ }
                return;
            }
            if (tries++ < 60) setTimeout(tick, 500);
        };
        tick();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    const mo = new MutationObserver(() => {
        if (document.querySelector('.quiz-tabs') && !document.getElementById('qrs-smart-tab')) {
            ensureUI();
        }
    });
    mo.observe(document.body, { childList: true, subtree: true });

    /* ═══ راند ۴۹: جلوگیری از «آزمون زومبی» ═══
       قبلاً اگر دانش‌آموز وسط آزمون صفحه را عوض می‌کرد یا مرورگر را می‌بست،
       رکورد آزمون روی سرور باز می‌ماند (finished_at IS NULL) و گیت ضدتقلب
       برای همیشه AI او را قفل می‌کرد. حالا:
       ۱) ترک صفحهٔ آزمون در وسط آزمون → خروج خودکار (با تأیید)
       ۲) بستن/refresh صفحه در وسط آزمون → beacon خروج فوری */
    if (window.QuizRedesign) {
        const _origNav = window.navigateToPage;
        window.QuizRedesign.__origNav = _origNav;
    }
    window.addEventListener('pagehide', () => {
        if (window.QuizRedesign && QuizRedesign.state.examId && !QuizRedesign.state.result) {
            try {
                const body = JSON.stringify({ action: 'abandon', exam_id: QuizRedesign.state.examId });
                navigator.sendBeacon('/api/quiz/exam/abandon', new Blob([body], { type: 'application/json' }));
            } catch (_) { /* noop */ }
        }
    });
    window.QuizRedesign = { activateSmart, startExam, state, enterPage, openSetupTab };
    window.QuizRedesign.autoExitIfLeavingQuiz = autoExitIfLeavingQuiz;
})();
