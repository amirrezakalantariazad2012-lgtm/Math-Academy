/* ═══════════════ راند ۴۴ — آزمون‌های من (تاریخچهٔ آزمون‌ها) ═══════════════
 * تب سوم پنل آزمون: لیست آزمون‌های ثبت‌شده با نمره/درصد/تاریخ + مرور کامل جزئیات
 */
(function () {
    'use strict';

    const state = { exams: [], loading: false, detail: null };

    /* ── ابزار: تاریخ فارسی خوانا ── */
    function faDate(iso) {
        try {
            const d = new Date(iso);
            if (isNaN(d)) return '—';
            return new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short' }).format(d);
        } catch (e) { return '—'; }
    }
    function faNum(n) {
        try { return new Intl.NumberFormat('fa-IR').format(Number(n) || 0); } catch (e) { return String(n); }
    }
    function scoreColor(pct) {
        if (pct >= 80) return '#10b981';
        if (pct >= 50) return '#f59e0b';
        return '#ef4444';
    }

    /* ── ساخت تب و پنل (یک‌بار) ── */
    function ensureUI() {
        if (document.getElementById('quiz-history-panel')) return;
        const tabs = document.querySelector('.quiz-tabs');
        if (!tabs) return;
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'quiz-tab';
        tab.dataset.quizTab = 'history';
        tab.id = 'quiz-history-tab';
        tab.textContent = '🗂️ آزمون‌های من';
        tabs.appendChild(tab);

        const panel = document.createElement('div');
        panel.id = 'quiz-history-panel';
        panel.className = 'quiz-panel quiz-panel-hidden';
        panel.innerHTML = `
            <div class="quiz-panel-header">
                <h2>آزمون‌های من</h2>
                <p>تاریخچهٔ آزمون‌های ثبت‌شدهٔ شما — برای دیدن جزئیات روی هر آزمون بزنید</p>
            </div>
            <div id="quiz-history-list" class="quiz-history-list"></div>
            <div id="quiz-history-detail" class="quiz-history-detail" hidden></div>
        `;
        // بعد از quiz-setup درج شود
        const setup = document.getElementById('quiz-setup');
        if (setup && setup.parentElement) setup.parentElement.insertBefore(panel, setup.nextSibling);
        else document.querySelector('.quiz-module')?.appendChild(panel);

        tab.addEventListener('click', () => activate());
        hookOtherTabs();
    }

    /* ── فعال‌سازی تب (کپی رفتار تب‌های دیگر: کلاس‌ها + سوییچ پنل‌ها) ── */
    function activate() {
        document.querySelectorAll('.quiz-tab').forEach(t => t.classList.toggle('active', t.dataset.quizTab === 'history'));
        const myQ = document.getElementById('quiz-my-questions');
        if (myQ) myQ.classList.add('quiz-panel-hidden');
        ['quiz-setup', 'quiz-exam', 'quiz-results', 'quiz-review'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.classList.add('quiz-panel-hidden');
        });
        const p = document.getElementById('quiz-history-panel');
        if (p) p.classList.remove('quiz-panel-hidden');
        const tabsEl = document.querySelector('.quiz-tabs');
        if (tabsEl) tabsEl.style.display = '';
        load();
    }

    /* ── وقتی تب دیگری فعال می‌شود، تب ما خاموش شود ── */
    function hookOtherTabs() {
        document.querySelectorAll('.quiz-tab').forEach(t => {
            if (t.dataset.quizTab === 'history') return;
            t.addEventListener('click', () => {
                const p = document.getElementById('quiz-history-panel');
                if (p) p.classList.add('quiz-panel-hidden');
            });
        }, { once: false });
    }

    /* ── دریافت لیست ── */
    async function load() {
        const listEl = document.getElementById('quiz-history-list');
        if (!listEl || state.loading) return;
        state.loading = true;
        listEl.innerHTML = '<div class="quiz-history-empty">⏳ در حال بارگذاری…</div>';
        try {
            const r = await fetch('/api/quiz/history');
            const d = await r.json();
            if (!d.success) throw new Error(d.error || 'خطا');
            state.exams = d.exams || [];
            renderList();
        } catch (e) {
            listEl.innerHTML = '<div class="quiz-history-empty">❌ ' + (e.message || 'خطا در دریافت تاریخچه') +
                '<br><small>برای دیدن تاریخچه باید وارد حساب کاربری شوید.</small></div>';
        } finally {
            state.loading = false;
        }
    }

    function renderList() {
        const listEl = document.getElementById('quiz-history-list');
        const detEl = document.getElementById('quiz-history-detail');
        if (detEl) detEl.hidden = true;
        if (listEl) listEl.hidden = false;
        if (!listEl) return;
        if (!state.exams.length) {
            listEl.innerHTML = '<div class="quiz-history-empty">📭 هنوز آزمونی ثبت نکرده‌اید.<br>اولین آزمونتان را از تب «تنظیمات آزمون» شروع کنید! 🚀</div>';
            return;
        }
        listEl.innerHTML = state.exams.map(e => {
            const pct = e.total ? Math.round((e.correct / e.total) * 100) : 0;
            const c = scoreColor(pct);
            return `
            <button type="button" class="quiz-history-card" data-idx="${e.idx}">
                <div class="qhc-main">
                    <div class="qhc-score" style="--sc:${c}">
                        <span class="qhc-pct">${faNum(pct)}٪</span>
                        <span class="qhc-score20">نمره ${faNum(e.score20)} از ${faNum(20)}</span>
                    </div>
                    <div class="qhc-info">
                        <div class="qhc-title">${e.smart ? '🤖 آزمون هوشمند تطبیقی' : '📝 آزمون دستی'}</div>
                        <div class="qhc-meta">📅 ${faDate(e.at)} · ✅ ${faNum(e.correct)} از ${faNum(e.total)} درست</div>
                        <div class="qhc-bar"><span style="width:${pct}%;background:${c}"></span></div>
                    </div>
                    <div class="qhc-go">👁️ جزئیات</div>
                </div>
            </button>`;
        }).join('');
        listEl.querySelectorAll('.quiz-history-card').forEach(btn => {
            btn.addEventListener('click', () => openDetail(Number(btn.dataset.idx)));
        });
    }

    /* ── جزئیات یک آزمون ── */
    async function openDetail(idx) {
        const listEl = document.getElementById('quiz-history-list');
        const detEl = document.getElementById('quiz-history-detail');
        if (!detEl) return;
        detEl.hidden = false;
        detEl.innerHTML = '<div class="quiz-history-empty">⏳ در حال دریافت جزئیات…</div>';
        if (listEl) listEl.hidden = true;
        try {
            const r = await fetch('/api/quiz/history/' + idx);
            const d = await r.json();
            if (!d.success) throw new Error(d.error || 'خطا');
            state.detail = d.exam;
            renderDetail();
        } catch (e) {
            detEl.innerHTML = '<div class="quiz-history-empty">❌ ' + (e.message || 'خطا') + '</div>';
        }
    }

    function renderDetail() {
        const detEl = document.getElementById('quiz-history-detail');
        if (!detEl || !state.detail) return;
        const e = state.detail;
        const pct = e.total ? Math.round((e.correct / e.total) * 100) : 0;
        const c = scoreColor(pct);
        const rows = (e.details || []).map((d, i) => {
            const opts = Array.isArray(d.options) ? d.options : [];
            const selTxt = (d.selected !== null && d.selected !== undefined) ? (opts[d.selected] ?? String(d.selected)) : '—';
            const corTxt = (d.correct !== null && d.correct !== undefined) ? (opts[d.correct] ?? String(d.correct)) : '—';
            /* راند ۴۵: متن و گزینه‌ها با فرمت‌کنندهٔ مشترک (لاتکس) — هم‌شکل مرور آزمون */
            const fmt = (t) => window.QuizMath && window.QuizMath.formatText ? window.QuizMath.formatText(String(t ?? '')) : String(t ?? '').replace(/</g, '&lt;');
            const body = fmt(d.text || '');
            const explFmt = d.explanation ? fmt(d.explanation) : '';
            return `
            <div class="qhd-q ${d.isCorrect ? 'qhd-ok' : 'qhd-bad'}">
                <div class="qhd-head">
                    <span class="qhd-badge">${d.isCorrect ? '✅' : '❌'}</span>
                    <span class="qhd-num">سوال ${faNum(i + 1)}</span>
                </div>
                <div class="qhd-text">${body}</div>
                ${d.figure ? '<div class="qhd-fig" data-fig="' + i + '"></div>' : ''}
                <div class="qhd-ans">
                    <div class="qhd-row"><span>پاسخ شما:</span><b>${fmt(selTxt)}</b></div>
                    <div class="qhd-row"><span>پاسخ درست:</span><b class="qhd-correct">${fmt(corTxt)}</b></div>
                </div>
                ${d.explanation ? '<div class="qhd-expl">💡 ' + explFmt + '</div>' : ''}
            </div>`;
        }).join('');
        detEl.innerHTML = `
            <button type="button" class="quiz-history-back" id="quiz-history-back">⬅️ بازگشت به فهرست</button>
            <div class="qhd-summary" style="--sc:${c}">
                <div class="qhd-sum-pct" style="color:${c}">${faNum(pct)}٪</div>
                <div class="qhd-sum-info">
                    <div class="qhd-sum-title">${e.smart ? '🤖 آزمون هوشمند تطبیقی' : '📝 آزمون دستی'} — ${faDate(e.at)}</div>
                    <div class="qhd-sum-meta">نمره ${faNum(e.score20)} از ${faNum(20)} · ✅ ${faNum(e.correct)} · ❌ ${faNum(e.total - e.correct)} از ${faNum(e.total)} سوال</div>
                </div>
            </div>
            ${e.details && e.details.length ? '<div class="qhd-list">' + rows + '</div>'
                : '<div class="quiz-history-empty">این آزمون قبل از راند ۴۴ ثبت شده و جزئیات سوال‌به‌سوال ندارد — فقط نمره نگه داشته شده است.</div>'}
        `;
        const back = document.getElementById('quiz-history-back');
        if (back) back.addEventListener('click', renderList);
        // رندر شکل‌ها با GeoFigure
        detEl.querySelectorAll('.qhd-fig[data-fig]').forEach(box => {
            const d = (state.detail.details || [])[Number(box.dataset.fig)];
            if (d && d.figure && window.GeoFigure) {
                try { window.GeoFigure.render(box, d.figure); } catch (err) { box.hidden = true; }
            } else if (d && d.figure) {
                box.hidden = true;
            }
        });
    }

    /* ── init ── راند ۴۴: SPA دیرتر پنل می‌سازد — با retry صبر می‌کنیم ── */
    function init() {
        if (window.__quizHistoryInit) return;
        let tries = 0;
        const tick = () => {
            if (document.querySelector('.quiz-tabs')) {
                window.__quizHistoryInit = true;
                ensureUI();
                return;
            }
            if (tries++ < 60) setTimeout(tick, 500);  // تا ۳۰ ثانیه
        };
        tick();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
    /* اگر SPA صفحهٔ quiz را دوباره بسازد (nav رفت‌وبرگشت)، تب را باز اضافه کن */
    const mo = new MutationObserver(() => {
        if (document.querySelector('.quiz-tabs') && !document.getElementById('quiz-history-tab')) {
            ensureUI();
        }
    });
    mo.observe(document.body, { childList: true, subtree: true });
    window.QuizHistory = { activate, load };
})();
