/* ═══════════════ راند ۴۶ — المپیاد ریاضی ═══════════════
 * الگوی تزریق همان quiz_history.js / quiz_redesign.js (retry + MutationObserver):
 *   • دکمهٔ ناوبری «🏅 المپیاد» بعد از رندر سایدبار به DOM تزریق می‌شود (بدون دست‌زدن به app.js)
 *   • فقط وقتی /api/olympiad/state می‌گوید enabled=true دکمه دیده می‌شود
 *   • محتوای صفحه با data-page="olympiad" تزریق و مدیریت می‌شود:
 *     navigateToPage('olympiad') دکمهٔ ما را فعال می‌کند (app.js فقط کلاس active را
 *     روی دکمه‌های موجود می‌گذارد — دکمهٔ تزریقی هم data-page دارد پس هم‌خوان است)
 *   • آزمون داخل خود صفحه: تک‌سؤالی + پالت + نتایج با ستاره و نوار مبحث
 *     (لاتکس با QuizMath.formatText مثل quiz_redesign؛ شکل پشتیبانی نمی‌شود)
 */
(function () {
    'use strict';

    const NAV_PAGE = 'olympiad';
    const LETTERS = ['الف', 'ب', 'ج', 'د', 'ه', 'و'];

    /* ── وضعیت ماژول ── */
    const state = {
        enabled: null,        // null = هنوز نمی‌دانیم
        weeks: [],
        progress: [],
        totalStars: 0,
        leaderboard: [],
        // حالت آزمون جاری
        run: null,            // {weekId, weekTitle, questions, answers, current}
        result: null,
    };

    /* ── ابزار ── */
    const $ = (id) => document.getElementById(id);
    const esc = (t) => (window.QuizMath && QuizMath.escapeHtml)
        ? QuizMath.escapeHtml(t) : String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const fmt = (t) => (window.QuizMath && QuizMath.formatText)
        ? QuizMath.formatText(t) : esc(t);
    function faNum(n) {
        try { return new Intl.NumberFormat('fa-IR').format(Number(n) || 0); } catch (e) { return String(n); }
    }
    function starsHtml(n, cls) {
        let out = '';
        for (let i = 1; i <= 3; i++) out += `<span class="${i <= n ? 'on' : 'off'}">⭐</span>`;
        return `<span class="${cls || 'olympiad-stars'}" aria-label="${faNum(n)} ستاره از ۳">${out}</span>`;
    }
    function scoreColor(pct) {
        if (pct >= 80) return '#10b981';
        if (pct >= 50) return '#f59e0b';
        return '#ef4444';
    }

    /* ═══ ۱) کش enabled + دکمهٔ ناوبری ═══ */

    let navBtn = null;

    function ensureNavButton() {
        const sidebarHost = document.querySelector('.sidebar .menu-btn[data-page]')?.parentElement;
        if (!sidebarHost || document.getElementById('olympiad-nav-btn')) return;
        navBtn = document.createElement('button');
        navBtn.type = 'button';
        navBtn.className = 'menu-btn';
        navBtn.id = 'olympiad-nav-btn';
        navBtn.dataset.page = NAV_PAGE;
        navBtn.hidden = true;
        navBtn.textContent = '🏅 المپیاد';
        // بعد از دکمهٔ «چالش و لیدربورد» بگذار (اگر بود)، وگرنه آخر لیست صفحات
        const anchor = sidebarHost.querySelector('.menu-btn[data-page="challenges"]')
            || sidebarHost.querySelector('.menu-btn[data-page="games"]');
        // لنگر ممکن است در گروه دیگری از منو باشد؛ نسبت به خودِ لنگر جا می‌دهیم نه میزبانِ اولین دکمه
        if (anchor) anchor.after(navBtn);
        else sidebarHost.appendChild(navBtn);
        navBtn.addEventListener('click', () => {
            if (typeof window.navigateToPage === 'function') window.navigateToPage(NAV_PAGE, { force: true });
        });
        applyNavVisibility();
    }

    function applyNavVisibility() {
        if (!navBtn) return;
        const show = state.enabled === true;
        navBtn.hidden = !show;
        navBtn.classList.toggle('is-visible', show);
    }

    async function refreshEnabled() {
        try {
            const r = await fetch('/api/olympiad/state', { cache: 'no-store' });
            const d = await r.json();
            if (d && typeof d.enabled === 'boolean') {
                state.enabled = d.enabled;
                applyNavVisibility();
                // اگر کاربر الان روی صفحهٔ المپیاد است و خاموش شد، برگرد خانه
                if (!state.enabled && document.body.dataset.activePage === NAV_PAGE) {
                    if (typeof window.navigateToPage === 'function') window.navigateToPage('home');
                }
            }
        } catch (e) { /* آفلاین — همان حالت قبل می‌ماند */ }
    }

    /* ═══ ۲) قالب صفحه (وقتی کاربر به صفحهٔ المپیاد می‌رود) ═══ */

    function pageTemplate() {
        return {
            headerHtml: `
                <div class="page-header-copy">
                    <span class="page-badge">المپیاد</span>
                    <h1>🏅 المپیاد ریاضی</h1>
                    <p>ده هفتهٔ رقابتی — هر هفته ۸ سؤال از مباحث پایه‌های ۷ تا ۹؛ ستاره جمع کن و بالای لیدربورد بایست</p>
                    <div class="page-breadcrumbs">خانه / المپیاد</div>
                </div>
            `,
            contentHtml: `
                <section class="page-section olympiad-module" id="olympiad-section">
                    <div id="olympiad-root"><div class="oly-empty">⏳ در حال بارگذاری المپیاد…</div></div>
                </section>
            `,
        };
    }

    /* صفحات در app.js از فهرست ثابت می‌آیند؛ برای صفحهٔ المپیاد هدر/محتوا را
       خودمان در moment navigation رندر می‌کنیم (animatePageSwap به placeholder
       می‌رود چون getPageTemplate('olympiad') را نمی‌شناسد → بعد از fade آن را
       جایگزین می‌کنیم). */
    function onNavigate() {
        const pageHeader = document.getElementById('page-header');
        const pageContent = document.getElementById('page-content');
        if (!pageHeader || !pageContent) return;
        const tpl = pageTemplate();
        pageHeader.innerHTML = tpl.headerHtml;
        pageContent.innerHTML = tpl.contentHtml;
        render();
        // دکمهٔ سایدبار فعال بماند
        document.querySelectorAll('.sidebar .menu-btn').forEach((b) => {
            if (b.dataset.page) b.classList.toggle('active', b.dataset.page === NAV_PAGE);
        });
    }

    /* هوک ناوبری: وقتی صفحهٔ فعال عوض شد (app.js روی body می‌نویسد) */
    function watchNavigation() {
        const mo = new MutationObserver(() => {
            const page = document.body.dataset.activePage;
            if (page === NAV_PAGE && getCurrentVisiblePage() !== 'olympiad-rendered') {
                // بعد از animatePageSwap (تأخیر ۲۲۰ms) محتوا را بگذار
                setTimeout(() => {
                    if (document.body.dataset.activePage === NAV_PAGE) onNavigate();
                }, 280);
            }
        });
        mo.observe(document.body, { attributes: true, attributeFilter: ['data-active-page'] });
    }
    function getCurrentVisiblePage() {
        return document.getElementById('olympiad-root') ? 'olympiad-rendered' : 'other';
    }

    /* ═══ ۳) رندر صفحهٔ اصلی المپیاد ═══ */

    async function render() {
        const root = $('olympiad-root');
        if (!root) return;
        try {
            const [stateRes, lbRes] = await Promise.all([
                fetch('/api/olympiad/state', { cache: 'no-store' }).then((r) => r.json()),
                fetch('/api/olympiad/leaderboard', { cache: 'no-store' }).then((r) => r.json()),
            ]);
            if (!stateRes.success) throw new Error(stateRes.error || 'خطا');
            state.enabled = !!stateRes.enabled;
            applyNavVisibility();
            state.weeks = stateRes.weeks || [];
            state.progress = stateRes.user_progress || [];
            state.totalStars = stateRes.total_stars || 0;
            state.leaderboard = (lbRes && lbRes.entries) || [];
            state.run = null;
            state.result = null;
            renderMain();
        } catch (e) {
            root.innerHTML = '<div class="oly-empty">❌ ' + esc(e.message || 'خطا در دریافت المپیاد') +
                '<br><small>برای دیدن المپیاد باید وارد حساب کاربری شوید.</small></div>';
        }
    }

    function renderMain() {
        const root = $('olympiad-root');
        if (!root) return;
        if (!state.enabled) {
            root.innerHTML = '<div class="oly-empty">🔒 المپیاد در حال حاضر فعال نیست. بعداً سر بزن!</div>';
            return;
        }
        const weeks = state.weeks || [];
        if (!weeks.length) {
            root.innerHTML = '<div class="oly-empty">📭 هنوز هفته‌ای برای المپیاد تعریف نشده است.</div>';
            return;
        }

        const cards = weeks.map((w) => {
            const chips = (w.topic_titles && Object.values(w.topic_titles).length
                ? Object.values(w.topic_titles) : []).slice(0, 4)
                .map((t) => `<span class="olympiad-chip">${esc(t)}</span>`).join('');
            const done = w.attempts > 0;
            return `
            <div class="olympiad-week-card" data-week="${w.id}" role="button" tabindex="0"
                 aria-label="${esc(w.title)}">
                <span class="olympiad-week-card__num">هفتهٔ ${faNum(w.id)} · ${faNum(w.question_count)} سؤال</span>
                <span class="olympiad-week-card__title">${esc(w.title)}</span>
                <div class="olympiad-week-card__chips">${chips}</div>
                <div class="olympiad-week-card__foot">
                    <span>
                        ${starsHtml(w.stars)}
                        ${done && w.best_score != null ? `<span class="olympiad-week-card__score">بهترین: ${faNum(Math.round(w.best_score))} از ۲۰</span>` : ''}
                    </span>
                    <button type="button" class="olympiad-week-card__cta ${done ? 'olympiad-week-card__cta--retry' : ''}">
                        ${done ? '🔄 تلاش مجدد' : 'شروع هفته'}
                    </button>
                </div>
            </div>`;
        }).join('');

        root.innerHTML = `
            <div class="olympiad-hero">
                <span class="olympiad-hero__badge">🏅 رقابت ۱۰ هفته‌ای</span>
                <h2>المپیاد ریاضی</h2>
                <p>هر هفته ۸ سؤال از ترکیب مباحث پایه‌های هفتم، هشتم و نهم — ۵۰٪ یک ستاره، ۷۵٪ دو ستاره و ۹۵٪ سه ستاره کامل!</p>
                <div class="olympiad-hero__stats">
                    <div class="olympiad-hero__stat"><b>${faNum(state.totalStars)}</b><small>مجموع ستاره‌ها</small></div>
                    <div class="olympiad-hero__stat"><b>${faNum(state.progress.length)} / ${faNum(weeks.length)}</b><small>هفته‌های انجام‌شده</small></div>
                    <div class="olympiad-hero__stat"><b>${faNum(30)}</b><small>ستارهٔ ممکن</small></div>
                </div>
            </div>
            <h3 class="olympiad-section-title">📅 هفته‌های المپیاد</h3>
            <div class="olympiad-grid">${cards}</div>
            <h3 class="olympiad-section-title">🏆 لیدربورد المپیاد</h3>
            <div id="olympiad-lb"></div>
        `;

        renderLeaderboard();

        root.querySelectorAll('.olympiad-week-card').forEach((card) => {
            card.addEventListener('click', () => startWeek(Number(card.dataset.week)));
            card.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); startWeek(Number(card.dataset.week)); }
            });
        });
    }

    function renderLeaderboard() {
        const host = $('olympiad-lb');
        if (!host) return;
        const entries = state.leaderboard || [];
        if (!entries.length) {
            host.innerHTML = '<div class="oly-lb-wrap"><div class="oly-lb-empty">هنوز کسی ستاره نگرفته — اولین نفر باش! 🏅</div></div>';
            return;
        }
        const medal = (r) => (r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : faNum(r));
        host.innerHTML = `
        <div class="oly-lb-wrap">
            <table class="oly-lb-table">
                <thead><tr><th>رتبه</th><th>نام</th><th>هفته‌ها</th><th>ستاره‌ها</th></tr></thead>
                <tbody>
                ${entries.map((e) => `
                    <tr>
                        <td>${medal(e.rank)}</td>
                        <td class="oly-lb-name">${esc(e.fullname || e.username || 'کاربر')}<small>@${esc(e.username || '')}</small></td>
                        <td>${faNum(e.weeks_done)}</td>
                        <td class="oly-lb-stars">${faNum(e.stars)} ⭐</td>
                    </tr>`).join('')}
                </tbody>
            </table>
        </div>`;
    }

    /* ═══ ۴) آزمون یک هفته — پنل داخلی تک‌سؤالی ═══ */

    async function startWeek(weekId) {
        const root = $('olympiad-root');
        if (!root) return;
        root.innerHTML = '<div class="oly-empty">⏳ در حال آماده‌سازی سؤالات هفته…</div>';
        try {
            const r = await fetch('/api/olympiad/week/' + encodeURIComponent(weekId), { cache: 'no-store' });
            const d = await r.json();
            if (!d.success) throw new Error(d.error || 'خطا');
            state.run = {
                weekId,
                weekTitle: d.week_title || ('هفتهٔ ' + weekId),
                questions: d.questions || [],
                answers: (d.questions || []).map(() => null),
                current: 0,
            };
            state.result = null;
            renderRun();
        } catch (e) {
            root.innerHTML = '<div class="oly-empty">❌ ' + esc(e.message || 'خطا') +
                '<br><button type="button" class="oly-btn oly-btn--ghost" id="oly-back-main">بازگشت به المپیاد</button></div>';
            $('oly-back-main')?.addEventListener('click', renderMain);
        }
    }

    function answeredCount() {
        return (state.run?.answers || []).filter((a) => a !== null).length;
    }

    function renderRun() {
        const run = state.run;
        const root = $('olympiad-root');
        if (!run || !root) return;
        const q = run.questions[run.current];
        if (!q) return;

        root.innerHTML = `
        <div class="oly-exam">
            <div class="olympiad-hero" style="padding:14px 18px">
                <b>🏅 ${esc(run.weekTitle)}</b> — سؤال ${faNum(run.current + 1)} از ${faNum(run.questions.length)}
            </div>
            <div class="oly-exam-hud">
                <span class="oly-exam-hud__stat">✅ ${faNum(answeredCount())} پاسخ‌داده</span>
                <div class="oly-exam-hud__progress"><i style="width:${Math.round((answeredCount() / run.questions.length) * 100)}%"></i></div>
                <button type="button" class="oly-btn oly-btn--ghost" id="oly-exit">✖ ترک آزمون</button>
            </div>
            <div class="oly-palette" id="oly-palette"></div>
            <div class="oly-qcard" id="oly-qcard"></div>
            <div class="oly-exam-nav" id="oly-exam-nav"></div>
        </div>`;

        renderPalette();
        renderQuestion();
        renderRunNav();

        $('oly-exit')?.addEventListener('click', async () => {
            const ok = typeof showAppConfirm === 'function'
                ? await showAppConfirm('از آزمون این هفته خارج می‌شوی؟ پاسخ‌ها ثبت نمی‌شود.', 'خروج از آزمون المپیاد')
                : false;
            if (ok) renderMain();
        });
    }

    function renderPalette() {
        const run = state.run;
        const host = $('oly-palette');
        if (!run || !host) return;
        host.innerHTML = run.questions.map((_, i) => {
            const cls = ['oly-chip-btn'];
            if (run.answers[i] !== null) cls.push('is-answered');
            if (i === run.current) cls.push('is-current');
            return `<button type="button" class="${cls.join(' ')}" data-goto="${i}">${faNum(i + 1)}</button>`;
        }).join('');
        host.querySelectorAll('[data-goto]').forEach((btn) => {
            btn.addEventListener('click', () => { run.current = Number(btn.dataset.goto); renderRun(); });
        });
    }

    function renderQuestion() {
        const run = state.run;
        const card = $('oly-qcard');
        if (!run || !card) return;
        const q = run.questions[run.current];
        const sel = run.answers[run.current];

        card.innerHTML = `
            <div class="oly-qmeta">
                <span>${esc(q.topic_title || '')}</span>
                <span>${esc(q.difficulty || '')}</span>
                ${q.qtype ? `<span>${esc(q.qtype)}</span>` : ''}
            </div>
            <div class="oly-qtext quiz-math-content">${fmt(q.text || '')}</div>
            <div class="oly-options" id="oly-options"></div>`;

        const optsBox = $('oly-options');
        (q.options || []).forEach((opt, i) => {
            let body = String(opt || '').trim();
            body = body.replace(/^\s*(?:الف|[بجد])\s*\)\s*[\u200e\u200f\u202a-\u202e\u2066-\u2069\u00a0]?\s*/, '');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'oly-option quiz-math-content' + (sel === i ? ' is-selected' : '');
            btn.innerHTML = `<span class="oly-option__letter">${LETTERS[i] || faNum(i + 1)}</span>
                             <span class="quiz-math-content">${fmt(body)}</span>`;
            btn.addEventListener('click', () => selectOption(i));
            optsBox.appendChild(btn);
        });
    }

    function selectOption(i) {
        const run = state.run;
        if (!run) return;
        run.answers[run.current] = i;
        document.querySelectorAll('#oly-options .oly-option').forEach((b, idx) =>
            b.classList.toggle('is-selected', idx === i));
        // رفتار آزمون اصلی: پس از انتخاب کوتاه صبر کن و برو سؤال بعد
        setTimeout(() => {
            if (run.current < run.questions.length - 1) { run.current += 1; renderRun(); }
            else renderRun();
        }, 240);
    }

    function renderRunNav() {
        const run = state.run;
        const nav = $('oly-exam-nav');
        if (!run || !nav) return;
        const total = run.questions.length;
        nav.innerHTML = `
            <button type="button" class="oly-btn oly-btn--ghost" id="oly-prev" ${run.current <= 0 ? 'disabled' : ''}>→ قبلی</button>
            <span class="oly-exam-hud__stat">${faNum(run.current + 1)} / ${faNum(total)}</span>
            ${run.current >= total - 1
                ? '<button type="button" class="oly-btn oly-btn--primary" id="oly-finish">✅ ثبت و پایان</button>'
                : '<button type="button" class="oly-btn" id="oly-next">بعدی ←</button>'}`;
        $('oly-prev')?.addEventListener('click', () => { if (run.current > 0) { run.current -= 1; renderRun(); } });
        $('oly-next')?.addEventListener('click', () => { if (run.current < total - 1) { run.current += 1; renderRun(); } });
        $('oly-finish')?.addEventListener('click', confirmFinish);
    }

    async function confirmFinish() {
        const run = state.run;
        if (!run) return;
        const unanswered = run.questions.length - answeredCount();
        const ok = typeof showAppConfirm === 'function' && await showAppConfirm(unanswered > 0
            ? `${unanswered} سؤال بی‌پاسخ داری. ثبت نهایی شود؟`
            : 'همهٔ سؤال‌ها پاسخ داده شد. ثبت نهایی شود؟', 'پایان آزمون المپیاد');
        if (ok) finishWeek();
    }

    async function finishWeek() {
        const run = state.run;
        const root = $('olympiad-root');
        if (!run || !root) return;
        root.innerHTML = '<div class="oly-empty">⏳ در حال تصحیح…</div>';
        try {
            const r = await fetch('/api/olympiad/week/' + encodeURIComponent(run.weekId) + '/submit', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    questions: run.questions.map((q) => ({ id: q.id, options: q.options })),
                    answers: run.answers,
                }),
            });
            const d = await r.json();
            if (!d.success) throw new Error(d.error || 'خطا در تصحیح');
            state.result = d;
            try {
                if (window.SoundFX) {
                    if ((d.stars || 0) >= 2) SoundFX.win(); else SoundFX.achievement();
                }
            } catch (_) { /* noop */ }
            renderResults();
        } catch (e) {
            root.innerHTML = '<div class="oly-empty">❌ ' + esc(e.message || 'خطا') +
                '<br><button type="button" class="oly-btn oly-btn--ghost" id="oly-back-run">بازگشت به آزمون</button></div>';
            $('oly-back-run')?.addEventListener('click', renderRun);
        }
    }

    function renderResults() {
        const d = state.result;
        const root = $('olympiad-root');
        if (!d || !root) return;
        const pct = d.percent || 0;
        const color = scoreColor(pct);
        const topicRows = (d.topics || []).map((t) => {
            const tp = t.percent || 0;
            return `
            <div class="oly-topic-bar-row">
                <span class="oly-topic-bar-row__name">${esc(t.title)}</span>
                <div class="oly-topic-bar-row__bar"><i style="width:${tp}%;background:${scoreColor(tp)}"></i></div>
                <span class="oly-topic-bar-row__val">${faNum(t.correct)}/${faNum(t.total)} · ${faNum(tp)}٪</span>
            </div>`;
        }).join('');

        root.innerHTML = `
        <div class="oly-results">
            <div class="oly-results__hero">
                <div class="oly-stars-big">${starsHtml(d.stars || 0, 'oly-stars-big')}</div>
                <div>
                    <h2 style="margin:0 0 8px">نتایج ${esc(d.week_title || ('هفتهٔ ' + d.week_id))}</h2>
                    <div class="oly-results__stats">
                        <span style="color:${color};font-weight:800">${faNum(pct)}٪</span>
                        <span>نمره ${faNum(d.score20)} از ۲۰</span>
                        <span>✅ ${faNum(d.correct)} درست</span>
                        <span>❌ ${faNum(d.wrong)} غلط</span>
                        ${d.xpAward ? `<span>⭐ +${faNum(d.xpAward)} XP</span>` : ''}
                        <span>🏅 مجموع ستاره‌ها: ${faNum(d.total_stars)}</span>
                    </div>
                </div>
            </div>
            <div class="olympiad-week-card" style="cursor:default">
                <span class="olympiad-week-card__title">📊 تحلیل مبحث‌به‌مبحث</span>
                ${topicRows || '<span class="olympiad-week-card__score">داده‌ای نیست</span>'}
            </div>
            <div class="oly-exam-nav">
                <button type="button" class="oly-btn oly-btn--primary" id="oly-res-back">🏠 بازگشت به المپیاد</button>
                <button type="button" class="oly-btn oly-btn--ghost" id="oly-res-review">📖 مرور سؤال‌ها</button>
            </div>
            <div id="oly-review-box"></div>
        </div>`;

        $('oly-res-back')?.addEventListener('click', render);
        $('oly-res-review')?.addEventListener('click', renderReview);
    }

    let reviewIndex = 0;

    function renderReview() {
        const d = state.result;
        const box = $('oly-review-box');
        if (!d || !box) return;
        const qs = d.details || [];
        if (!qs.length) { box.innerHTML = '<div class="oly-empty">جزئیاتی برای مرور نیست.</div>'; return; }
        reviewIndex = Math.min(Math.max(reviewIndex, 0), qs.length - 1);
        const q = qs[reviewIndex];
        const optsHtml = (q.options || []).map((o, i) => {
            const isCorrect = i === q.correct;
            const isMine = i === q.selected;
            const cls = isCorrect ? 'is-selected' : '';
            return `<div class="oly-option ${cls}" style="${isCorrect ? 'border-color:#10b981' : ''}${isMine && !isCorrect ? ';border-color:#ef4444' : ''}">
                <span class="oly-option__letter">${LETTERS[i] || faNum(i + 1)}</span>
                <span class="quiz-math-content">${fmt(o)}</span>
                ${isCorrect ? '<span style="color:#10b981;font-weight:800">✓ درست</span>' : ''}
                ${isMine && !isCorrect ? '<span style="color:#ef4444;font-weight:800">پاسخ شما ✗</span>' : ''}
            </div>`;
        }).join('');
        box.innerHTML = `
            <div class="oly-qcard">
                <div class="oly-qmeta">
                    <span>${esc(q.topic_title || '')}</span>
                    <span>${q.isCorrect ? '✅ درست' : '❌ غلط'}</span>
                </div>
                <div class="oly-qtext quiz-math-content">${fmt(q.text || '')}</div>
                <div class="oly-options">${optsHtml}</div>
                ${q.explanation ? `<div class="oly-qtext" style="font-size:0.9rem;background:rgba(59,130,246,0.08);border-radius:10px;padding:10px">💡 ${fmt(q.explanation)}</div>` : ''}
            </div>
            <div class="oly-exam-nav" style="margin-top:10px">
                <button type="button" class="oly-btn oly-btn--ghost" id="oly-rv-prev" ${reviewIndex <= 0 ? 'disabled' : ''}>→ قبلی</button>
                <span class="oly-exam-hud__stat">${faNum(reviewIndex + 1)} / ${faNum(qs.length)}</span>
                <button type="button" class="oly-btn oly-btn--ghost" id="oly-rv-next" ${reviewIndex >= qs.length - 1 ? 'disabled' : ''}>بعدی ←</button>
            </div>`;
        $('oly-rv-prev')?.addEventListener('click', () => { reviewIndex -= 1; renderReview(); });
        $('oly-rv-next')?.addEventListener('click', () => { reviewIndex += 1; renderReview(); });
    }

    /* ═══ ۵) init — retry + MutationObserver (الگوی quiz_history) ═══ */
    function init() {
        if (window.__olympiadInit) return;
        window.__olympiadInit = true;
        let tries = 0;
        const tick = () => {
            if (document.querySelector('.sidebar')) {
                ensureNavButton();
                refreshEnabled();
                return;
            }
            if (tries++ < 60) setTimeout(tick, 500);
        };
        tick();
        watchNavigation();
        // هر بار که کاربر بین صفحات می‌رود، وضعیت enabled را تازه کن (کش در state)
        const navMo = new MutationObserver(() => {
            if (document.querySelector('.sidebar') && !document.getElementById('olympiad-nav-btn')) {
                ensureNavButton();
            }
        });
        navMo.observe(document.body, { childList: true, subtree: true });
        // بازخوانی وضعیت هنگام هر جابه‌جایی صفحه (سبک)
        document.body.addEventListener('fx:page', () => { /* placeholder */ });
        window.addEventListener('fx:page', () => {
            if (document.body.dataset.activePage !== NAV_PAGE) refreshEnabled();
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.Olympiad = { refreshEnabled, render, state };
})();
