/* ═══════════════════════════════════════════════════════════════
   راند ۳۹ — AI همه‌جا: ماژول مشترک هوش مصنوعی برای تک‌تک بخش‌ها
   ═══════════════════════════════════════════════════════════════
   قراردادها:
   • همهٔ تماس‌ها با AbortController (تایم‌اوت ۲۰ ثانیه) — UI هرگز گیر نمی‌کند
   • خروجی‌ها با MDRender (در صورت موجود بودن) رندر می‌شوند — LaTeX پشتیبانی دارد
   • حالت محلی (mode: local) با نشان «💡» و حالت AI با «✨» متمایز می‌شود
   • مهمان → کارت راهنمای ورود؛ خطا → پیام دوستانه — هرگز صفحهٔ خطای فنی
   ═══════════════════════════════════════════════════════════════ */
(() => {
    'use strict';

    const TIMEOUT_MS = 35000;  // راند ۳۹: زنجیرهٔ فالبک مدل‌ها ممکن است تا ~۳۰ ثانیه طول بکشد — اسپینر تا فالبک می‌ماند

    const esc = (s) => String(s ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    function renderMd(text) {
        const raw = String(text ?? '');
        try {
            if (window.MDRender && typeof window.MDRender.render === 'function') {
                return window.MDRender.render(raw);
            }
        } catch (_) { /* فالبک ساده */ }
        return '<p>' + esc(raw).replace(/\n+/g, '</p><p>') + '</p>';
    }

    async function call(path, { method = 'GET', body = null, timeout = TIMEOUT_MS } = {}) {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), timeout);
        try {
            const res = await fetch(path, {
                method,
                headers: body ? { 'Content-Type': 'application/json' } : undefined,
                body: body ? JSON.stringify(body) : undefined,
                credentials: 'same-origin',
                signal: ctrl.signal,
            });
            if (res.status === 401) return { _guest: true };
            return await res.json().catch(() => ({ success: false, error: 'پاسخ نامعتبر سرور' }));
        } catch (_) {
            return { success: false, error: 'اتصال برقرار نشد — بعد از اتصال دوباره امتحان کن' };
        } finally {
            clearTimeout(t);
        }
    }

    /* ── قاب کارت استاندارد ── */
    function frame({ icon, title, subtitle, badge, badgeMode, bodyHtml, cls = '' }) {
        const isAi = badgeMode === 'ai';
        return `
            <div class="aie-card aie-rise ${cls}">
                <div class="aie-card__head">
                    <span class="aie-card__icon" aria-hidden="true">${icon}</span>
                    <div class="aie-card__copy">
                        <b>${esc(title)}</b>
                        ${subtitle ? `<small>${esc(subtitle)}</small>` : ''}
                    </div>
                    <span class="aie-card__badge${isAi ? ' aie-card__badge--ai' : ''}">${badge || (isAi ? '✨ هوش مصنوعی' : '💡 راهنمای داخلی')}</span>
                </div>
                <div class="aie-card__body">${bodyHtml}</div>
            </div>`;
    }

    function guestCard(actionLabel) {
        return frame({
            icon: '🔒',
            title: 'برای این قابلیت وارد شو',
            subtitle: 'قابلیت هوشمند فقط برای کاربران واردشده فعال است',
            badge: '💡 راهنما', badgeMode: 'local',
            bodyHtml: `<p class="aie-muted">${esc(actionLabel || 'با ورود به حساب، پیشنهادها بر اساس سطح خودت ساخته می‌شوند.')}</p>`,
        });
    }

    function errorCard(msg) {
        return frame({
            icon: '🛰️',
            title: 'الان ممکن نشد',
            subtitle: 'اشکالی ندارد — کمی بعد دوباره امتحان کن',
            badge: '💡 راهنما', badgeMode: 'local',
            bodyHtml: `<p class="aie-muted">${esc(msg || 'اتصال هوش مصنوعی در دسترس نیست؛ بخش‌های محلی برنامه همچنان کار می‌کنند.')}</p>`,
        });
    }

    function loading(label) {
        return `<div class="aie-loading"><span class="aie-spin"></span>${esc(label || 'هوش مصنوعی دارد آماده می‌کند…')}</div>`;
    }

    function listHtml(items, cls = '') {
        const arr = (items || []).filter(Boolean);
        if (!arr.length) return '';
        return `<ul class="aie-list ${cls}">${arr.map((x) => `<li>${renderMd(x)}</li>`).join('')}</ul>`;
    }

    /* ═══════════ ۱) خانه — بریفینگ روزانه ═══════════ */
    async function mountBriefing(container, forceRefresh) {
        if (!container) return;
        if (!forceRefresh && container.dataset.aieBusy === '1') return;  // جلوگیری از مونت دوبل
        container.dataset.aieBusy = '1';
        container.hidden = false;  // راند ۳۹: قاب از اول مخفی است — هنگام مونت باز می‌شود
        container.innerHTML = loading('مربی هوشمند دارد داده‌های واقعی‌ات را تحلیل می‌کند…');
        const url = forceRefresh ? '/api/ai/briefing?refresh=1' : '/api/ai/briefing';
        const data = await call(url);
        if (data._guest) { container.innerHTML = ''; container.dataset.aieBusy = '0'; return; }
        if (!data || !data.success || !data.briefing) {
            container.dataset.aieBusy = '0';
            const locked = !!(data && data.exam_locked);
            container.innerHTML = frame({
                icon: locked ? '🔒' : '🌅',
                title: 'بریفینگ امروزِ مربی هوشمند',
                subtitle: locked ? 'در طول آزمون غیرفعال است' : 'الان در دسترس نیست',
                bodyHtml: `<p role="status">${locked
                    ? 'آزمون در جریان است؛ اول آزمون را تمام یا خارج شو'
                    : 'تحلیل تازه‌ای دریافت نشد — اتصال یا وضعیت هوش مصنوعی را بررسی کن و دوباره تلاش کن.'}</p>
                    <div class="aie-brief-actions">
                        ${locked
                            ? '<button type="button" class="aie-act-btn aie-act-btn--primary" data-aie-exam-back="1">بازگشت به آزمون</button>'
                            : '<button type="button" class="aie-act-btn aie-act-btn--ghost" data-aie-refresh="1">🔄 تحلیل مجدد</button>'}
                    </div>`,
            });
            container.querySelector('[data-aie-refresh]')?.addEventListener('click', (ev) => {
                ev.currentTarget.disabled = true;
                ev.currentTarget.textContent = '⏳ در حال تحلیل…';
                mountBriefing(container, true);
            });
            container.querySelector('[data-aie-exam-back]')?.addEventListener('click', () => {
                if (typeof window.navigateToPage === 'function') window.navigateToPage('quiz');
            });
            return;
        }
        const b = data.briefing;
        const st = b.stats || {};
        const fa = (n) => Number(n || 0).toLocaleString('fa-IR');
        const statsHtml = `
            <div class="aie-live-stats" style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px;">
                <span class="aie-stat-pill">⚡ XP کل: <b>${fa(st.xp)}</b></span>
                <span class="aie-stat-pill">🔥 زنجیره: <b>${fa(st.streak)}</b> روز</span>
                ${st.dailyGoal ? `<span class="aie-stat-pill">🎯 هدف امروز: <b>${fa(st.dailyXp)}/${fa(st.dailyGoal)}</b></span>` : ''}
                ${st.dueMistakes > 0 ? `<span class="aie-stat-pill aie-stat-pill--warn">🔁 مرور سررسید: <b>${fa(st.dueMistakes)}</b></span>` : ''}
                ${st.weakTopic ? `<span class="aie-stat-pill aie-stat-pill--focus">📌 مبحث ضعیف: <b>${esc(st.weakTopic)}</b>${st.weakMastery != null ? ` (${fa(st.weakMastery)}٪)` : ''}</span>` : ''}
                ${st.strongTopic ? `<span class="aie-stat-pill">💪 نقطهٔ قوت: <b>${esc(st.strongTopic)}</b>${st.strongMastery != null ? ` (${fa(st.strongMastery)}٪)` : ''}</span>` : ''}
            </div>`;
        /* راند ۴: سه اقدام ساخت‌یافتهٔ سرور (لینک عمیق را سرور ساخته)؛
           فالبک قدیمی فقط اگر سرور قدیمی بود و actions نفرستاد */
        const serverActions = Array.isArray(b.actions) ? b.actions.filter((a) => a && a.page && a.label) : [];
        let actionsHtml;
        if (serverActions.length && window.ParrotFormat) {
            actionsHtml = window.ParrotFormat.briefingActionsHtml(serverActions);
        } else if (serverActions.length) {
            actionsHtml = `<div class="aie-brief-actions">${serverActions.map((a, i) =>
                `<button type="button" class="aie-act-btn${i === 0 ? ' aie-act-btn--primary' : ''}" data-aie-go="${esc(a.page)}">${esc(a.icon || '▸')} ${esc(a.label)}</button>`).join('')}</div>`;
        } else {
            const quizLabel = st.weakTopic
                ? `📝 آزمون از «${esc(String(st.weakTopic).slice(0, 22))}»`
                : '📝 آزمون سریع هوشمند';
            actionsHtml = `
            <div class="aie-brief-actions">
                <button type="button" class="aie-act-btn aie-act-btn--primary" data-aie-go="learn">🎯 شروع تمرین مسیر یادگیری</button>
                <button type="button" class="aie-act-btn" data-aie-go="quiz">${quizLabel}</button>
                ${st.pendingTasks > 0 ? `<button type="button" class="aie-act-btn" data-aie-go="myplanner">📅 ${fa(st.pendingTasks)} تسک امروز</button>` : ''}
            </div>`;
        }
        actionsHtml += `<div class="aie-brief-actions" style="margin-top:8px">
                <button type="button" class="aie-act-btn aie-act-btn--ghost" data-aie-refresh="1">🔄 تحلیل مجدد</button>
            </div>`;
        const fallbackNote = (data.mode !== 'ai' && b.fallback_label)
            ? `<p class="aie-muted" role="status" style="font-size:12px">💡 ${esc(b.fallback_label)} — عددها و اقدام‌ها از دادهٔ واقعی خودت ساخته شده‌اند.</p>`
            : '';
        container.innerHTML = frame({
            icon: '🌅',
            title: 'بریفینگ امروزِ مربی هوشمند',
            subtitle: data.mode === 'ai'
                ? '✨ ساختهٔ هوش مصنوعی بر اساس عملکرد واقعی و زندهٔ خودت'
                : 'بر اساس عملکرد واقعی و زندهٔ خودت',
            badgeMode: data.mode,
            bodyHtml: `
                <p class="aie-greet">${renderMd(b.greeting)}</p>
                ${statsHtml}
                <div class="aie-brief-grid">
                    <div class="aie-brief-item"><span class="aie-brief-k">🎯 تمرکز امروز</span><span>${renderMd(b.focus)}</span></div>
                    <div class="aie-brief-item"><span class="aie-brief-k">❓ چرا</span><span>${renderMd(b.why)}</span></div>
                    <div class="aie-brief-item"><span class="aie-brief-k">⚡ هدف کوچک</span><span>${renderMd(b.micro_goal)}</span></div>
                    <div class="aie-brief-item"><span class="aie-brief-k">💡 نکته</span><span>${renderMd(b.tip)}</span></div>
                </div>
                ${b.encouragement ? `<p class="aie-greet" style="margin-top:10px">🌟 ${renderMd(b.encouragement)}</p>` : ''}
                ${actionsHtml}
                ${fallbackNote}`,
        });
        container.querySelectorAll('[data-aie-go]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const tab = btn.getAttribute('data-aie-go');
                if (!tab) return;
                if (typeof window.navigateToPage === 'function') {
                    window.navigateToPage(tab);
                } else {
                    const menuBtn = document.querySelector(`.menu-btn[data-page="${tab}"]`);
                    if (menuBtn) menuBtn.click();
                }
            });
        });
        const refBtn = container.querySelector('[data-aie-refresh]');
        if (refBtn) {
            refBtn.addEventListener('click', () => {
                refBtn.disabled = true;
                refBtn.textContent = '⏳ در حال تحلیل…';
                mountBriefing(container, true);
            });
        }
    }

    /* ═══════════ ۲) آزمون — تحلیل هوشمند نتیجه ═══════════ */
    async function mountExamReport(container, payload) {
        if (!container) return;
        container.hidden = false;
        container.innerHTML = loading('هوش مصنوعی دارد آزمونت را تحلیل می‌کند…');
        const data = await call('/api/ai/exam-report', { method: 'POST', body: payload });
        if (data._guest) { container.innerHTML = guestCard('با ورود، تحلیل هوشمند آزمون‌هایت را می‌بینی.'); return; }
        if (!data || !data.success || !data.report) { container.innerHTML = errorCard(); return; }
        const r = data.report;
        container.innerHTML = frame({
            icon: '🤖',
            title: 'تحلیل هوشمند این آزمون',
            subtitle: 'الگوی عملکرد و قدم‌های بعدی',
            badgeMode: r.mode,
            bodyHtml: `
                <p>${renderMd(r.verdict)}</p>
                ${r.strengths && r.strengths.length ? `<div class="aie-tags aie-tags--ok">${r.strengths.map((s) => `<span>💪 ${esc(s)}</span>`).join('')}</div>` : ''}
                ${r.weaknesses && r.weaknesses.length ? `<div class="aie-tags aie-tags--bad">${r.weaknesses.map((s) => `<span>🎯 ${esc(s)}</span>`).join('')}</div>` : ''}
                ${listHtml(r.next_actions, 'aie-list--actions')}`,
        });
    }

    /* ═══════════ ۳) پیش‌بینی — روایت هوشمند گزارش ═══════════ */
    async function mountPredictionNote(container, report) {
        if (!container) return;
        container.hidden = false;
        container.innerHTML = loading('مشی هوشمند دارد گزارش را روایت می‌کند…');
        const data = await call('/api/ai/prediction-note', { method: 'POST', body: report });
        if (data._guest) { container.innerHTML = ''; return; }
        if (!data || !data.success || !data.note) { container.innerHTML = ''; return; }
        const n = data.note;
        container.innerHTML = frame({
            icon: '🔮',
            title: 'روایت هوشمند گزارش',
            subtitle: 'عددها یعنی چه و چه باید کرد',
            badgeMode: n.mode,
            bodyHtml: `
                <p class="aie-greet"><b>${renderMd(n.headline)}</b></p>
                <p>${renderMd(n.story)}</p>
                <div class="aie-brief-grid">
                    <div class="aie-brief-item"><span class="aie-brief-k">📈 اگر ادامه بدهی</span><span>${renderMd(n.what_if)}</span></div>
                    <div class="aie-brief-item"><span class="aie-brief-k">🚀 اولین قدم</span><span>${renderMd(n.first_step)}</span></div>
                </div>`,
        });
    }

    /* ═══════════ ۴) چالش — بازخورد هوشمند ═══════════ */
    async function mountChallengeFeedback(container, payload) {
        if (!container) return;
        container.hidden = false;
        container.innerHTML = loading('مربی دارد بازخوردت را می‌نویسد…');
        const data = await call('/api/ai/challenge-feedback', { method: 'POST', body: payload });
        if (data._guest) { container.innerHTML = guestCard(); return; }
        if (!data || !data.success) { container.innerHTML = errorCard(); return; }
        container.innerHTML = frame({
            icon: '🧠',
            title: 'بازخورد هوشمند چالش',
            subtitle: 'بدون لو دادن جواب — فقط راهبرد',
            badgeMode: data.mode,
            bodyHtml: `<p>${renderMd(data.text)}</p>`,
        });
    }

    /* ═══════════ ۵) بازی‌ها — مربی بازی ═══════════ */
    async function mountGameCoach(container, action, payload) {
        if (!container) return;
        container.hidden = false;
        container.innerHTML = loading('مربی بازی دارد پیامش را می‌نویسد…');
        const data = await call('/api/ai/game-coach', { method: 'POST', body: { action, ...payload } });
        if (data._guest) { container.innerHTML = ''; return; }
        if (!data || !data.success) { container.innerHTML = ''; return; }
        container.innerHTML = frame({
            icon: action === 'feedback' ? '🏅' : '🎮',
            title: action === 'feedback' ? 'مربی بازی' : 'پیشنهاد مربی بازی',
            badgeMode: data.mode,
            bodyHtml: `<p>${renderMd(data.text)}</p>`,
        });
    }

    /* ═══════════ ۶) سؤال‌های من — توضیح تصویری ═══════════ */
    async function mountCheckAnswer(container, payload) {
        if (!container) return;
        container.hidden = false;
        container.innerHTML = loading('معلم هوشمند دارد سؤالت را حل می‌کند… (ممکن است تا ۳۰ ثانیه طول بکشد)');
        const data = await call('/api/ai/check-answer', { method: 'POST', body: payload, timeout: 45000 });
        if (data._guest) { container.innerHTML = guestCard(); return; }
        if (!data || !data.success) { container.innerHTML = errorCard(data.error); return; }
        container.innerHTML = frame({
            icon: '🧑‍🏫',
            title: 'حل آموزشی سؤال تو',
            subtitle: 'گام‌به‌گام با دلیل',
            badgeMode: data.mode,
            bodyHtml: `<div class="aie-md">${renderMd(data.text)}</div>`,
        });
    }

    /* ═══════════ ۷) پروفایل — خلاصهٔ اشتباهات ═══════════ */
    async function mountMistakeSummary(container) {
        if (!container) return;
        container.innerHTML = loading('مربی دارد الگوی اشتباه‌هایت را تحلیل می‌کند…');
        const data = await call('/api/ai/mistake-summary');
        if (data._guest) { container.innerHTML = ''; return; }
        if (!data || !data.success) {
            // راند ۵۳: کارت خالی، کاربر را گمراه می‌کند — علتِ قطعِ حین آزمون را صریح بگو
            container.innerHTML = (data && data.exam_locked)
                ? '<p style="margin:0;font-size:12px;opacity:.85" role="status">🔒 آزمون در جریان است؛ اول آزمون را تمام یا خارج شو <button type="button" class="aie-act-btn" data-aie-exam-back="1" style="min-height:40px">بازگشت به آزمون</button></p>'
                : '';
            container.querySelector('[data-aie-exam-back]')?.addEventListener('click', () => {
                if (typeof window.navigateToPage === 'function') window.navigateToPage('quiz');
            });
            return;
        }
        container.innerHTML = frame({
            icon: '🧩',
            title: 'خلاصهٔ هوشمند اشتباه‌هایت',
            subtitle: data.dueMistakes ? `${fa(data.dueMistakes)} اشتباه سررسید مرور دارد` : '',
            badgeMode: data.mode,
            bodyHtml: `
                <p class="aie-greet">${renderMd(data.headline)}</p>
                ${listHtml(data.patterns, 'aie-list--patterns')}
                ${listHtml(data.advice, 'aie-list--actions')}`,
        });
    }

    function fa(n) {
        try { return String(parseInt(n, 10) || 0).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]); }
        catch (_) { return String(n); }
    }

    /* ═══════════ ۸) اثبات‌ها — چرا این گام؟ ═══════════ */
    async function mountProofStep(container, payload) {
        if (!container) return;
        container.hidden = false;
        container.innerHTML = loading('معلم دارد چرایی گام را باز می‌کند…');
        const data = await call('/api/ai/proof-step', { method: 'POST', body: payload });
        if (data._guest) { container.innerHTML = guestCard(); return; }
        if (!data || !data.success) { container.innerHTML = errorCard(data && data.error); return; }
        container.innerHTML = frame({
            icon: '🤔',
            title: 'چرا این گام؟',
            subtitle: 'شهود + مثال کوچک',
            badgeMode: data.mode,
            bodyHtml: `<div class="aie-md">${renderMd(data.text)}</div>`,
        });
    }

    /* ═══════════ ۹) حل‌گر — تحلیل خطای گام حالت معلم ═══════════ */
    async function mountGuidedCheck(container, payload) {
        if (!container) return;
        container.hidden = false;
        container.innerHTML = loading('معلم دارد سوءبرداشتت را تحلیل می‌کند…');
        const data = await call('/api/ai/guided-check', { method: 'POST', body: payload });
        if (data._guest) { container.innerHTML = ''; return; }
        if (!data || !data.success) { container.innerHTML = errorCard(); return; }
        container.innerHTML = frame({
            icon: '🔍',
            title: 'تحلیل هوشمند خطای من',
            subtitle: 'کجا مسیر فکرم منحرف شد؟',
            badgeMode: data.mode,
            bodyHtml: `<div class="aie-md">${renderMd(data.text)}</div>`,
        });
    }

    /* ═══════════ ۱۰) یادگیری — جمع‌بندی مرور ═══════════ */
    async function mountReviewNote(container, payload) {
        if (!container) return;
        container.hidden = false;
        container.innerHTML = loading('معلم دارد جلسهٔ مرورت را جمع‌بندی می‌کند…');
        const data = await call('/api/ai/review-note', { method: 'POST', body: payload });
        if (data._guest) { container.innerHTML = ''; return; }
        if (!data || !data.success) { container.innerHTML = ''; return; }
        container.innerHTML = frame({
            icon: '📝',
            title: 'جمع‌بندی هوشمند مرور',
            badgeMode: data.mode,
            bodyHtml: `<div class="aie-md">${renderMd(data.text)}</div>`,
        });
    }

    /* ═══════════ ۱۱) ادمین — بینش مصرف ═══════════ */
    async function mountAdminInsights(container) {
        if (!container) return;
        container.innerHTML = loading('داده‌ها و بینش هوشمند در حال آماده‌سازی…');
        const data = await call('/api/admin/ai-insights');
        if (data._guest || (data && data.success === false && /ادمین/.test(data.error || ''))) {
            container.innerHTML = errorCard('این بخش فقط برای ادمین است.');
            return;
        }
        if (!data || !data.success) { container.innerHTML = errorCard(); return; }
        const rows = Object.entries(data.stats || {})
            .map(([k, v]) => `<div class="aie-brief-item"><span class="aie-brief-k">${esc(k)}</span><b>${fa(v)}</b></div>`).join('');
        container.innerHTML = frame({
            icon: '📊',
            title: 'بینش هوشمند پلتفرم',
            badgeMode: data.mode,
            bodyHtml: `
                <div class="aie-brief-grid aie-brief-grid--stats">${rows}</div>
                <div class="aie-md">${renderMd(data.narrative)}</div>`,
        });
    }

    /* ── اتصال به چت: دکمهٔ «از معلم بپرس» ── */
    function askTeacher(prefill) {
        try {
            if (typeof window.navigateToPage === 'function') window.navigateToPage('game');
            setTimeout(() => {
                const input = document.getElementById('chat-input');
                if (input && prefill) {
                    input.value = prefill;
                    input.focus();
                    input.dispatchEvent(new Event('input', { bubbles: true }));
                }
            }, 700);
        } catch (_) { /* بی‌صدا */ }
    }

    window.AIEverywhere = {
        call, frame, esc, renderMd, loading, listHtml, errorCard, guestCard, fa,
        mountBriefing, mountExamReport, mountPredictionNote, mountChallengeFeedback,
        mountGameCoach, mountCheckAnswer, mountMistakeSummary, mountProofStep,
        mountGuidedCheck, mountReviewNote, mountAdminInsights, askTeacher,
    };
})();
