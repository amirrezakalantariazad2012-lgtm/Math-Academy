/* ═══════════════════════════════════════════════════════════════
   راند ۲۱ — پنل مدیریت (مرکز فرماندهی ادمین)
   - هویت فقط از نشست سرور (کوکی HttpOnly) — بدون user_id در کوئری
   - داشبورد / کاربران (رمز، آنلاین، اقدامات) / فعالیت‌ها / امنیت / هوش مصنوعی
   ═══════════════════════════════════════════════════════════════ */
(() => {
    'use strict';

    const state = {
        tab: 'dashboard',
        users: [],
        query: '',
        roleFilter: '',
        statusFilter: '',
        feedKind: 'all',
        pollTimer: null,
        booted: false,
        sortKey: 'id',
        sortDir: 'desc',
        tabSeq: 0, /* راند ۲۳: گارد رقابت تب‌ها — پاسخِ کهنه هرگز رندر نمی‌شود */
    };

    /* راند ۲۳: هر بارگذار فقط اگر آخرین نسلِ درخواست باشد اجازهٔ نوشتن دارد */
    function tabTicket() {
        state.tabSeq += 1;
        return state.tabSeq;
    }
    function tabIsCurrent(seq) {
        return seq === state.tabSeq;
    }
    /* پاک‌سازی پل چالش (پولینگ لیدربورد) — بی‌خطر اگر در حال اجرا نباشد */
    function unmountChallengeBridge() {
        if (typeof window.__challengeAdminUnmount === 'function') {
            try { window.__challengeAdminUnmount(); } catch (_) { /* noop */ }
        }
    }

    const $ = (sel, root) => (root || document).querySelector(sel);
    const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

    const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
    function faNum(n) {
        return String(n ?? '').replace(/\d/g, d => FA_DIGITS[+d]);
    }
    function esc(s) {
        return String(s ?? '')
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function fmtInt(n) { return faNum(Number(n || 0).toLocaleString('en-US')); }

    function timeAgo(iso) {
        if (!iso) return '—';
        const t = new Date(iso).getTime();
        if (!t || Number.isNaN(t)) return esc(iso);
        const diff = (Date.now() - t) / 1000;
        if (diff < 60) return 'الان';
        if (diff < 3600) return faNum(Math.floor(diff / 60)) + ' دقیقه پیش';
        if (diff < 86400) return faNum(Math.floor(diff / 3600)) + ' ساعت پیش';
        if (diff < 172800) return 'دیروز';
        try {
            return faNum(new Date(iso).toLocaleDateString('fa-IR'));
        } catch { return esc(iso).slice(0, 10); }
    }

    function fmtDuration(sec) {
        sec = Math.max(0, Math.floor(Number(sec || 0)));
        if (sec < 60) return faNum(sec) + ' ثانیه';
        const m = Math.floor(sec / 60);
        if (m < 60) return faNum(m) + ' دقیقه';
        const h = Math.floor(m / 60), rm = m % 60;
        if (h < 24) return rm ? `${faNum(h)} ساعت و ${faNum(rm)} دقیقه` : `${faNum(h)} ساعت`;
        const d = Math.floor(h / 24);
        return `${faNum(d)} روز و ${faNum(h % 24)} ساعت`;
    }

    function fmtClock(sec) {
        sec = Math.max(0, Math.floor(Number(sec || 0)));
        const m = Math.floor(sec / 60), s = sec % 60;
        const h = Math.floor(m / 60);
        if (h > 0) return `${faNum(h)}:${faNum(String(m % 60).padStart(2, '0'))}:${faNum(String(s).padStart(2, '0'))}`;
        return `${faNum(m)}:${faNum(String(s).padStart(2, '0'))}`;
    }

    function toast(msg, isErr) {
        $$('.adm-toast').forEach(t => t.remove());
        const el = document.createElement('div');
        el.className = 'adm-toast' + (isErr ? ' err' : '');
        el.textContent = msg;
        document.body.appendChild(el);
        setTimeout(() => el.remove(), 2800);
    }

    async function api(path, opts = {}) {
        const res = await fetch(path, {
            method: opts.method || 'GET',
            headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
            body: opts.body ? JSON.stringify(opts.body) : undefined,
            credentials: 'same-origin',
        });
        let data = null;
        try { data = await res.json(); } catch { /* noop */ }
        if (!res.ok || (data && data.success === false)) {
            const err = new Error((data && data.error) || `خطای سرور (${res.status})`);
            err.status = res.status;
            throw err;
        }
        return data || {};
    }

    function currentUser() {
        try { return JSON.parse(sessionStorage.getItem('user') || 'null'); } catch { return null; }
    }
    function isFrontAdmin() {
        const u = currentUser() || {};
        return u.is_admin === true || u.role === 'admin' || String(u.username || '').toLowerCase() === 'admin';
    }

    /* ─── برچسب‌ها ─────────────────────────────────────────── */
    const ACTION_LABELS = {
        login: { ico: '🔐', label: 'ورود به برنامه' },
        login_failed: { ico: '⚠️', label: 'تلاش ناموفق برای ورود' },
        logout: { ico: '🚪', label: 'خروج از برنامه' },
        register: { ico: '🎉', label: 'ثبت‌نام' },
        password_change: { ico: '🔑', label: 'تغییر رمز عبور' },
    };
    const AUDIT_LABELS = {
        'audit:block': '🚫 مسدودسازی کاربر',
        'audit:unblock': '✅ رفع مسدودی',
        'audit:chat_block': '💬 قطع چت کاربر',
        'audit:chat_unblock': '💬 وصل چت کاربر',
        'audit:delete': '🗑 حذف حساب',
        'audit:promote': '👑 ارتقا به ادمین',
        'audit:demote': '👤 سلب ادمین',
        'audit:reset_password': '🔑 تغییر رمز کاربر',
        'audit:set_grade': '🎓 تغییر پایه',
        'audit:force_logout': '🚪 خروج اجباری',
        'audit:view_user': '👁 مشاهدهٔ جزئیات کاربر',
        'audit:add_limits': '🎁 افزودن سهمیه',
        'audit:denied': '⛔ تلاش دسترسی غیرمجاز',
    };
    function activityMeta(item) {
        const a = String(item.action || '');
        if (a === 'api') return { ico: '⚡', label: 'فعالیت در برنامه', detail: item.path || '' };
        if (AUDIT_LABELS[a]) return { ico: '🛡️', label: AUDIT_LABELS[a], detail: `${item.detail || ''} ${item.path || ''}`.trim() };
        const m = ACTION_LABELS[a];
        if (m) return { ico: m.ico, label: m.label, detail: item.detail || '' };
        return { ico: '•', label: a, detail: item.detail || '' };
    }

    /* ─── ورودی اصلی ───────────────────────────────────────── */
    function initAdminPanel() {
        stopPolling();
        unmountChallengeBridge();
        const root = $('#admin-root');
        if (!root) return;
        if (!isFrontAdmin()) {
            root.innerHTML = `
                <div class="admin-denied">
                    <div class="big">🛡️</div>
                    <h3>دسترسی محدود</h3>
                    <p>این بخش فقط برای مدیر سیستم قابل مشاهده است.</p>
                </div>`;
            return;
        }
        root.innerHTML = `
            <div class="adm-root">
                <div class="adm-hero">
                    <div class="adm-hero__grid" aria-hidden="true"></div>
                    <div class="adm-hero-row">
                        <div class="adm-hero-badge">🛡️</div>
                        <div class="adm-hero-copy">
                            <h1>مرکز فرماندهی <span>— پنل مدیریت</span></h1>
                            <p>کنترل کامل کاربران، چالش‌ها، فعالیت‌ها، امنیت و هوش مصنوعی برنامه</p>
                        </div>
                        <div class="adm-live-pill"><span class="adm-live-dot"></span><span id="adm-live-txt">…</span></div>
                    </div>
                </div>
                <div class="adm-tabs" id="adm-tabs"></div>
                <div id="adm-content"></div>
            </div>`;

        const tabs = [
            ['dashboard', '📊', 'داشبورد'],
            ['users', '👥', 'کاربران'],
            ['challenges', '🎯', 'چالش‌ها'],
            ['community', '📢', 'اطلاع‌رسانی و جامعه'],
            ['activity', '⚡', 'فعالیت‌ها'],
            ['security', '🔒', 'امنیت'],
            ['ai', '🤖', 'هوش مصنوعی'],
        ];
        $('#adm-tabs').innerHTML = tabs.map(([id, ico, label]) =>
            `<button class="adm-tab${id === state.tab ? ' active' : ''}" data-tab="${id}"><span class="adm-tab__ico">${ico}</span>${label}</button>`
        ).join('');
        $$('#adm-tabs .adm-tab').forEach(btn => {
            btn.addEventListener('click', () => setTab(btn.dataset.tab));
        });
        setTab(state.tab);
    }

    function setTab(tab) {
        const prevTab = state.tab;
        state.tab = tab;
        /* راند ۲۳: هر تغییر تب، نسل جدیدی باز می‌کند و پاسخِ بارگذارِ قبلی را بی‌اعتبار می‌کند
           — ریشهٔ باگ «بخش‌ها داخل هم می‌روند» همین رقابتِ پاسخ‌های async بود */
        tabTicket();
        /* پاک‌سازی پولینگ چالش هنگام خروج از تب چالش‌ها */
        if (prevTab === 'challenges' && tab !== 'challenges') unmountChallengeBridge();
        $$('#adm-tabs .adm-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
        const content = $('#adm-content');
        if (!content) return;
        content.innerHTML = `<div class="adm-loading"><div class="spin"></div>در حال بارگذاری…</div>`;
        if (tab === 'dashboard') loadDashboard();
        else if (tab === 'users') loadUsers();
        else if (tab === 'activity') loadActivity();
        else if (tab === 'security') loadSecurity();
        else if (tab === 'ai') loadAi();
        else if (tab === 'community') loadCommunity();
        else if (tab === 'challenges') loadChallengesAdmin();
    }

    function stopPolling() {
        if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
    }

    /* ═════════ راند ۲۳: تب چالش‌ها — یکپارچه با زبان پنل مدیریت (بدون هیروی دوتایی) ═════════ */
    function loadChallengesAdmin() {
        stopPolling();
        const content = $('#adm-content');
        if (!content) return;
        content.innerHTML = `
            <div id="challenge-admin-panel" class="ch-admin ch-admin--adm">
                <div class="adm-chhead">
                    <div class="adm-chhead__copy">
                        <h2>🎯 مرکز فرماندهی چالش</h2>
                        <p>طراحی سوال با هوش مصنوعی، تأیید پاسخ کاربران و انتشار چالش روزانه/هفتگی</p>
                    </div>
                    <div class="adm-chhead__stats" id="ch-admin-stats">
                        <div class="adm-chhead__stat">
                            <span class="adm-chhead__val" id="ch-stat-pending">۰</span>
                            <span class="adm-chhead__lbl">در انتظار</span>
                        </div>
                        <div class="adm-chhead__stat">
                            <span class="adm-chhead__val" id="ch-stat-daily">—</span>
                            <span class="adm-chhead__lbl">روزانه</span>
                        </div>
                        <div class="adm-chhead__stat">
                            <span class="adm-chhead__val" id="ch-stat-weekly">—</span>
                            <span class="adm-chhead__lbl">هفتگی</span>
                        </div>
                    </div>
                </div>
                <nav class="ch-admin__tabs adm-chtabs" role="tablist">
                    <button type="button" class="ch-admin__tab ch-admin__tab--active" data-tab="create" role="tab">➕ ساخت چالش</button>
                    <button type="button" class="ch-admin__tab" data-tab="manage" role="tab">⚙️ مدیریت</button>
                    <button type="button" class="ch-admin__tab" data-tab="users" role="tab">👥 کاربران</button>
                    <button type="button" class="ch-admin__tab" data-tab="review" role="tab">
                        📥 بررسی پاسخ‌ها
                        <span class="ch-admin__tab-badge" id="ch-admin-tab-badge" hidden>۰</span>
                    </button>
                </nav>
                <div class="ch-admin__pane ch-admin__pane--active" data-pane="create" role="tabpanel">
                    <div id="ch-admin-create-hint" class="ch-admin__create-hint" hidden></div>
                    <form id="challenge-admin-form" class="ch-admin__form">
                        <input type="hidden" name="edit_id" id="ch-edit-id" value="">
                        <div class="ch-admin__form-grid ch-admin__form-grid--top">
                            <label class="ch-admin__field">
                                <span>نوع چالش</span>
                                <select name="kind" id="ch-kind-select">
                                    <option value="daily">📅 روزانه</option>
                                    <option value="weekly">📆 هفتگی</option>
                                </select>
                            </label>
                        </div>
                        <div class="ch-admin__ai-box">
                            <div class="ch-admin__ai-head"><span>🤖 طرح سوال با هوش مصنوعی</span></div>
                            <div class="ch-admin__ai-row">
                                <div class="ch-ai-level-picker" data-level="medium">
                                    <select name="ai_level" class="ch-admin__ai-level" title="سطح">
                                        <option value="easy">🟢 آسان</option>
                                        <option value="medium" selected>🟡 متوسط</option>
                                        <option value="hard">🔴 سخت</option>
                                    </select>
                                </div>
                                <input name="ai_topic" type="text" class="ch-admin__ai-topic" placeholder="موضوع: ترکیبیات، استقرا، هندسه…">
                                <input name="ai_count" type="number" min="1" max="5" value="2" class="ch-admin__ai-count" title="تعداد">
                                <button type="button" id="ch-ai-generate" class="ch-admin__ai-btn">✨ تولید</button>
                            </div>
                            <p class="ch-admin__ai-hint">سوالات ساده و فارسی — بدون کد LaTeX</p>
                        </div>
                        <div id="ch-levels-grid" class="ch-levels-grid"></div>
                        <div class="ch-admin__form-actions">
                            <button type="submit" class="ch-admin__submit" id="ch-admin-submit-btn">🚀 انتشار چالش</button>
                            <button type="button" class="ch-admin__cancel-edit" id="ch-cancel-edit" hidden>↩️ لغو ویرایش</button>
                        </div>
                    </form>
                </div>
                <div class="ch-admin__pane" data-pane="manage" role="tabpanel" hidden>
                    <div class="ch-admin__review-head">
                        <h3>چالش‌های اخیر</h3>
                        <button type="button" id="ch-manage-refresh" class="ch-admin__refresh">🔄 بروزرسانی</button>
                    </div>
                    <div id="ch-admin-manage-list" class="ch-admin__manage-list"></div>
                </div>
                <div class="ch-admin__pane" data-pane="users" role="tabpanel" hidden>
                    <div class="ch-admin__review-head">
                        <h3>مدیریت کاربران چالش</h3>
                        <div class="ch-users__global-actions">
                            <button type="button" class="ch-users__global-btn" data-global-action="chat_on">✅ چت همه</button>
                            <button type="button" class="ch-users__global-btn ch-users__global-btn--warn" data-global-action="chat_off">🚫 قطع چت همه</button>
                            <button type="button" id="ch-users-refresh" class="ch-admin__refresh">🔄</button>
                        </div>
                    </div>
                    <div id="ch-admin-users-list" class="ch-users__list"></div>
                </div>
                <div class="ch-admin__pane" data-pane="review" role="tabpanel" hidden>
                    <div class="ch-admin__review-head">
                        <h3>پاسخ‌های در انتظار تأیید</h3>
                        <button type="button" id="ch-admin-refresh" class="ch-admin__refresh">🔄 بروزرسانی</button>
                    </div>
                    <div id="ch-admin-pending-list" class="ch-admin__pending-list"></div>
                </div>
            </div>`;
        /* منطق کامل (اتصال رویدادها، پولینگ، ساخت/بررسی) در leaderboard.js است */
        if (typeof window.__challengeAdminMount === 'function') {
            window.__challengeAdminMount();
        }
    }

    function renderHealthPanel(health) {
        if (!health || !Array.isArray(health.services)) return '';
        const badge = (st) => {
            if (st === 'ok') return '<span class="adm-health-badge is-ok">🟢 متصل</span>';
            if (st === 'degraded') return '<span class="adm-health-badge is-warn">🟡 ناپایدار</span>';
            if (st === 'down') return '<span class="adm-health-badge is-down">🔴 قطع</span>';
            return '<span class="adm-health-badge is-unk">⚪ آماده</span>';
        };
        const outages = Number(health.active_outages || 0);
        const degraded = Number(health.degraded_count || 0);
        const headCls = outages ? ' is-alert' : (degraded ? ' is-warn' : '');
        const headTitle = outages
            ? `🚨 ${faNum(outages)} قطعی فعال شناسایی شد`
            : (degraded ? `⚠️ ${faNum(degraded)} سرویس ناپایدار است` : '🩺 وضعیت اتصالات و سلامت سرویس‌ها');
        const bannerHtml = outages
            ? `<div class="adm-health-banner is-alert">🚨 هشدار قطعی: ${faNum(outages)} سرویس در حال حاضر پاسخگو نیست. برای بازیابی سریع دکمهٔ «تست و ترمیم سریع» را بزنید.</div>`
            : (degraded ? `<div class="adm-health-banner is-warn">⚠️ ${faNum(degraded)} سرویس وضعیت ناپایدار دارد.</div>` : '');
        const incidents = Array.isArray(health.incidents) ? health.incidents.slice(0, 6) : [];
        return `
            <div class="adm-section adm-health-card${headCls}" id="adm-health-card">
                <div class="adm-health-head">
                    <div class="adm-section-title" style="margin:0">${headTitle}</div>
                    <div class="adm-health-actions">
                        <button type="button" class="adm-btn" id="adm-health-refresh">🔄 بررسی مجدد</button>
                        <button type="button" class="adm-btn adm-btn--primary" id="adm-health-repair">🛠️ تست و ترمیم سریع</button>
                    </div>
                </div>
                ${bannerHtml}
                <div class="adm-health-grid">
                    ${health.services.map(s => `
                        <div class="adm-health-item is-${esc(s.status || 'unknown')}">
                            <div class="adm-health-item__top">
                                <strong>${esc(s.label)}</strong>
                                ${badge(s.status)}
                            </div>
                            <div class="adm-health-item__meta">
                                ${s.latency_ms != null ? `<span>⏱️ ${faNum(s.latency_ms)}ms</span>` : ''}
                                ${s.detail ? `<span>${esc(s.detail)}</span>` : ''}
                            </div>
                            ${s.last_error ? `<div class="adm-health-item__err">⚠️ ${esc(s.last_error)}</div>` : ''}
                            ${s.last_repair_note ? `<div class="adm-health-item__rep">🔧 ${esc(s.last_repair_note)} (${timeAgo(s.last_repair_at)})</div>` : ''}
                        </div>
                    `).join('')}
                </div>
                ${incidents.length ? `
                    <div class="adm-health-incidents">
                        <div class="adm-health-incidents__title">📋 گزارش آخرین قطعی‌ها و بازیابی‌ها</div>
                        ${incidents.map(inc => `
                            <div class="adm-health-inc${inc.repaired ? ' is-repaired' : ''}">
                                <span>${inc.repaired ? '✅' : '🔴'} <b>${esc(inc.label)}</b> — ${esc(inc.error)}${inc.repair_note ? ` (${esc(inc.repair_note)})` : ''}</span>
                                <span class="hint">${timeAgo(inc.at)}</span>
                            </div>
                        `).join('')}
                    </div>
                ` : ''}
            </div>`;
    }

    function bindHealthActions(content, onlineNow) {
        const slot = $('#adm-health-slot', content);
        if (!slot) return;
        const updateSlot = (snap) => {
            if (!snap) return;
            slot.innerHTML = renderHealthPanel(snap);
            const liveEl = $('#adm-live-txt');
            if (liveEl) {
                const out = snap.active_outages ? ` · 🔴 ${faNum(snap.active_outages)} قطعی` : '';
                liveEl.textContent = `${faNum(onlineNow)} کاربر آنلاین${out}`;
            }
            bindHealthActions(content, onlineNow);
        };
        const repBtn = $('#adm-health-repair', slot);
        if (repBtn && !repBtn.dataset.bound) {
            repBtn.dataset.bound = '1';
            repBtn.addEventListener('click', async () => {
                repBtn.disabled = true;
                repBtn.textContent = '⏳ در حال تست و ترمیم…';
                try {
                    const res = await api('/api/admin/panel/health/repair', { method: 'POST', body: '{}' });
                    if (res && res.snapshot) updateSlot(res.snapshot);
                    if (res && res.all_ok) {
                        toast(res.repaired ? 'قطعی شناسایی و ترمیم شد ✅' : 'همه سرویس‌ها سالم و متصل‌اند ✅');
                    } else {
                        const bad = (res && res.results || []).find(r => !r.ok);
                        toast((bad && bad.message) || 'برخی سرویس‌ها هنوز قطع هستند', true);
                    }
                } catch (err) {
                    toast(err.message || 'خطا در اجرای ترمیم', true);
                    repBtn.disabled = false;
                    repBtn.textContent = '🛠️ تست و ترمیم سریع';
                }
            });
        }
        const refBtn = $('#adm-health-refresh', slot);
        if (refBtn && !refBtn.dataset.bound) {
            refBtn.dataset.bound = '1';
            refBtn.addEventListener('click', async () => {
                refBtn.disabled = true;
                refBtn.textContent = '⏳ در حال بررسی…';
                try {
                    const snap = await api('/api/admin/panel/health?live=1');
                    updateSlot(snap);
                    toast('وضعیت سرویس‌ها بروزرسانی شد ✅');
                } catch (err) {
                    toast(err.message || 'خطا در دریافت وضعیت سلامت', true);
                    refBtn.disabled = false;
                    refBtn.textContent = '🔄 بررسی مجدد';
                }
            });
        }
    }

    /* ─── داشبورد ──────────────────────────────────────────── */
    async function loadDashboard() {
        stopPolling();
        const seq = tabTicket();
        const content = $('#adm-content');
        try {
            const [ov, feed, health] = await Promise.all([
                api('/api/admin/panel/overview'),
                api('/api/admin/panel/activity?limit=12'),
                api('/api/admin/panel/health?live=1').catch(() => null),
            ]);
            const live = $('#adm-live-txt');
            if (live) {
                const out = health && health.active_outages ? ` · 🔴 ${faNum(health.active_outages)} قطعی` : '';
                live.textContent = `${faNum(ov.online_now)} کاربر آنلاین${out}`;
            }
            const stats = [
                ['👥', ov.users_total, 'کاربر ثبت‌شده', '#6d5ef0'],
                ['🆕', ov.new_this_week, 'عضو جدید این هفته', '#38bdf8'],
                ['👑', ov.admins_total, 'مدیر (ادمین)', '#a855f7'],
                ['🟢', ov.online_now, 'آنلاین همین حالا', '#22c55e'],
                ['🔥', ov.active_today, 'فعال امروز', '#f59e0b'],
                ['🔑', ov.logins_today, 'ورود امروز', '#0ea5e9'],
                ['🧮', ov.questions_total, 'سوال در بانک', '#f472b6'],
                ['🎯', ov.challenges_active, 'چالش فعال', '#fb923c'],
                ['📥', ov.challenges_pending, 'پاسخ در انتظار بررسی', '#eab308'],
                ['💬', ov.chats_total, 'پیام چت با هوش مصنوعی', '#ec4899'],
                ['⭐', ov.xp_total, 'مجموع XP کاربران', '#facc15'],
                ['🕐', fmtDuration((ov.online_minutes_today || 0) * 60), 'زمان آنلاین امروز (همه)', '#14b8a6'],
            ];
            const chart = Array.isArray(ov.activity_14d) ? ov.activity_14d : [];
            const maxUsers = Math.max(1, ...chart.map(d => d.users || 0));
            const dayLabel = (iso) => {
                try {
                    return new Date(iso + 'T12:00:00').toLocaleDateString('fa-IR', { weekday: 'short', day: 'numeric' });
                } catch (_) { return iso; }
            };
            if (!tabIsCurrent(seq)) return; /* راند ۲۳: پاسخِ کهنه — کاربر تب دیگر را باز کرده */
            content.innerHTML = `
                <div id="adm-health-slot">${renderHealthPanel(health)}</div>
                <div class="adm-stats adm-stats--wide">
                    ${stats.map(([ico, num, lbl, c]) => `
                        <div class="adm-stat" style="--sc:${c}">
                            <div class="ico">${ico}</div>
                            <div class="num">${typeof num === 'number' ? fmtInt(num) : esc(num)}</div>
                            <div class="lbl">${lbl}</div>
                        </div>`).join('')}
                </div>
                ${chart.length ? `
                <div class="adm-section">
                    <div class="adm-section-title">📈 فعالیت ۱۴ روز اخیر <span class="hint">تعداد کاربر فعال هر روز (دقایق در راهنما)</span></div>
                    <div class="adm-chart" role="img" aria-label="نمودار فعالیت ۱۴ روز اخیر">
                        ${chart.map(d => `
                            <div class="adm-chart__col" title="${esc(dayLabel(d.day))} — ${faNum(d.users)} کاربر فعال · ${faNum(d.minutes)} دقیقه">
                                <div class="adm-chart__bar" style="height:${Math.max(4, Math.round((d.users || 0) / maxUsers * 100))}%"><b>${d.users ? faNum(d.users) : ''}</b></div>
                                <span class="adm-chart__lbl">${esc(dayLabel(d.day))}</span>
                            </div>`).join('')}
                    </div>
                </div>` : ''}
                <div class="adm-quick">
                    <button class="adm-btn" data-quick-tab="users">👥 مدیریت کاربران</button>
                    <button class="adm-btn" data-quick-tab="challenges">🎯 مرکز چالش‌ها</button>
                    <button class="adm-btn" data-quick-tab="activity">⚡ فید فعالیت</button>
                    <button class="adm-btn" data-quick-tab="security">🔒 امنیت</button>
                </div>
                <div class="adm-section">
                    <div class="adm-section-title">⚡ آخرین فعالیت‌ها <span class="hint">۱۲ رویداد اخیر</span></div>
                    <div class="adm-tl-list">${feedBlock(feed.items || [])}</div>
                </div>`;
            $$('[data-quick-tab]', content).forEach(b => b.addEventListener('click', () => setTab(b.dataset.quickTab)));
            bindHealthActions(content, ov.online_now);
        } catch (e) {
            if (!tabIsCurrent(seq)) return;
            content.innerHTML = errBlock(e);
        }
    }

    function feedBlock(items) {
        if (!items.length) return `<div class="adm-empty">هنوز فعالیتی ثبت نشده است.</div>`;
        return items.map(it => {
            const m = activityMeta(it);
            const who = it.username ? `<span class="who">${esc(it.fullname || it.username)}</span>` : 'کاربر ناشناس';
            return `
                <div class="adm-tl-item">
                    <div class="t1">${m.ico} ${who} — ${esc(m.label)}</div>
                    <div class="t2">${esc(m.detail || '')}${it.ip ? ` · ${esc(it.ip)}` : ''} · ${timeAgo(it.created_at)}</div>
                </div>`;
        }).join('');
    }

    function errBlock(e) {
        return `<div class="admin-denied"><div class="big">😕</div><h3>${esc(e.message || 'خطا')}</h3></div>`;
    }

    /* ─── کاربران ──────────────────────────────────────────── */
    async function loadUsers() {
        const seq = tabTicket();
        const content = $('#adm-content');
        if (!content) return;
        content.innerHTML = `
            <div class="adm-section">
                <div class="adm-section-title">👥 مدیریت کاربران <span class="hint">جست‌وجو، فیلتر، انتخاب گروهی و کنترل کامل هر کاربر</span></div>
                <div class="adm-toolbar">
                    <div class="adm-search">
                        <input id="adm-q" type="text" placeholder="جست‌وجوی نام یا نام کاربری…" value="${esc(state.query)}">
                        <span class="s-ico">🔍</span>
                    </div>
                    <select class="adm-select" id="adm-role-f">
                        <option value="">همهٔ نقش‌ها</option>
                        <option value="admin"${state.roleFilter === 'admin' ? ' selected' : ''}>ادمین‌ها</option>
                        <option value="teacher"${state.roleFilter === 'teacher' ? ' selected' : ''}>معلم‌ها</option>
                        <option value="user"${state.roleFilter === 'user' ? ' selected' : ''}>کاربران عادی</option>
                    </select>
                    <select class="adm-select" id="adm-status-f">
                        <option value="">همهٔ وضعیت‌ها</option>
                        <option value="online"${state.statusFilter === 'online' ? ' selected' : ''}>آنلاین / دیده‌شده</option>
                        <option value="blocked"${state.statusFilter === 'blocked' ? ' selected' : ''}>مسدود</option>
                        <option value="chat_blocked"${state.statusFilter === 'chat_blocked' ? ' selected' : ''}>چت قطع</option>
                    </select>
                    <button class="adm-btn ghost" id="adm-refresh">🔄 بازخوانی</button>
                    <button class="adm-btn ghost" id="adm-export">⬇️ خروجی CSV</button>
                </div>
                <div class="adm-bulk-bar" id="adm-bulk-bar" hidden>
                    <span class="adm-bulk-count" id="adm-bulk-count">۰ کاربر انتخاب شده</span>
                    <div class="adm-bulk-actions">
                        <button type="button" class="adm-bulk-btn adm-bulk-btn--danger" data-bulk="delete">🗑️ حذف انتخاب‌شده‌ها</button>
                        <button type="button" class="adm-bulk-btn" data-bulk="block">🚫 مسدود</button>
                        <button type="button" class="adm-bulk-btn" data-bulk="unblock">✅ رفع مسدودی</button>
                        <button type="button" class="adm-bulk-btn" data-bulk="chat_block">💬 قطع چت</button>
                        <button type="button" class="adm-bulk-btn" data-bulk="chat_unblock">💬 وصل چت</button>
                        <button type="button" class="adm-bulk-btn adm-bulk-btn--ghost" id="adm-bulk-clear">✖️ لغو</button>
                    </div>
                </div>
                <div id="adm-users-body"><div class="adm-loading"><div class="spin"></div>در حال بارگذاری…</div></div>
            </div>`;

        $('#adm-q').addEventListener('input', debounce(() => {
            state.query = $('#adm-q').value;
            renderUsers();
        }, 350));
        $('#adm-role-f').addEventListener('change', e => { state.roleFilter = e.target.value; renderUsers(); });
        $('#adm-status-f').addEventListener('change', e => { state.statusFilter = e.target.value; renderUsers(); });
        $('#adm-refresh').addEventListener('click', renderUsers);
        state.selectedIds = state.selectedIds || new Set();
        $('#adm-bulk-clear')?.addEventListener('click', () => {
            state.selectedIds.clear();
            syncBulkUI();
        });
        $$('[data-bulk]').forEach(btn => {
            btn.addEventListener('click', () => runBulkUserAction(btn.dataset.bulk));
        });
        $('#adm-export').addEventListener('click', exportUsersCsv);

        await renderUsers();
        if (!tabIsCurrent(seq)) { stopPolling(); return; }
        stopPolling();
        state.pollTimer = setInterval(() => { if (!document.hidden && state.tab === 'users') renderUsers(true); }, 30000);
    }

    function debounce(fn, ms) {
        let t;
        return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
    }

    function syncBulkUI() {
        const sel = state.selectedIds || new Set();
        const bar = $('#adm-bulk-bar');
        const cnt = $('#adm-bulk-count');
        const body = $('#adm-users-body');
        if (cnt) cnt.textContent = `✓ ${faNum(sel.size)} کاربر انتخاب شده`;
        if (bar) bar.hidden = sel.size === 0;
        if (body) {
            $$('tr[data-uid]', body).forEach(row => {
                const uid = Number(row.dataset.uid);
                const checked = sel.has(uid);
                row.classList.toggle('adm-row-selected', checked);
                const cb = row.querySelector('.adm-chk');
                if (cb && !cb.disabled) cb.checked = checked;
            });
            const allCb = $('#adm-chk-all', body);
            const selectable = $$('.adm-chk:not(:disabled)', body);
            if (allCb) {
                allCb.checked = selectable.length > 0 && selectable.every(c => c.checked);
            }
        }
    }

    async function runBulkUserAction(action) {
        const ids = Array.from(state.selectedIds || []);
        if (!ids.length) return;
        const labels = {
            delete: `حذف دائمی ${faNum(ids.length)} کاربر`,
            block: `مسدود کردن ${faNum(ids.length)} کاربر`,
            unblock: `رفع مسدودی ${faNum(ids.length)} کاربر`,
            chat_block: `قطع چت ${faNum(ids.length)} کاربر`,
            chat_unblock: `وصل چت ${faNum(ids.length)} کاربر`,
        };
        if (action === 'delete' && !(await showAppConfirm(`آیا از ${labels[action]} مطمئن هستید؟ این کار قابل برگشت نیست.`, 'حذف دائمی کاربر'))) {
            return;
        }
        try {
            const res = await api('/api/admin/panel/users/bulk-action', {
                method: 'POST',
                body: { user_ids: ids, action },
            });
            toast(res.message || `${labels[action]} انجام شد`);
            state.selectedIds.clear();
            await renderUsers(true);
            syncBulkUI();
        } catch (e) {
            toast(e.message || 'خطا در عملیات گروهی');
        }
    }

    async function renderUsers(silent) {
        const seq = state.tabSeq;
        const body = $('#adm-users-body');
        if (!body) return;
        if (!silent) body.innerHTML = `<div class="adm-loading"><div class="spin"></div>در حال بارگذاری…</div>`;
        try {
            const params = new URLSearchParams();
            if (state.query.trim()) params.set('q', state.query.trim());
            if (state.roleFilter) params.set('role', state.roleFilter);
            if (state.statusFilter) params.set('status', state.statusFilter);
            const data = await api('/api/admin/panel/users?' + params.toString());
            if (seq !== state.tabSeq) return; /* راند ۲۳: پاسخِ کهنه */
            state.users = data.users || [];
            state.selectedIds = state.selectedIds || new Set();
            body.innerHTML = usersTable(sortUsers(state.users));
            const allCb = $('#adm-chk-all', body);
            if (allCb) {
                allCb.addEventListener('change', () => {
                    $$('.adm-chk:not(:disabled)', body).forEach(cb => {
                        const uid = Number(cb.dataset.uid);
                        if (allCb.checked) state.selectedIds.add(uid);
                        else state.selectedIds.delete(uid);
                    });
                    syncBulkUI();
                });
            }
            $$('[data-uid]', body).forEach(row => {
                const uid = Number(row.dataset.uid);
                const cb = row.querySelector('.adm-chk');
                if (cb && !cb.disabled) {
                    cb.addEventListener('change', (ev) => {
                        ev.stopPropagation();
                        if (cb.checked) state.selectedIds.add(uid);
                        else state.selectedIds.delete(uid);
                        syncBulkUI();
                    });
                }
                row.addEventListener('click', (ev) => {
                    if (ev.target.closest('button, input, a, .adm-kebab')) return;
                    if (cb && !cb.disabled) {
                        if (state.selectedIds.has(uid)) state.selectedIds.delete(uid);
                        else state.selectedIds.add(uid);
                        syncBulkUI();
                    }
                });
                row.querySelector('.adm-kebab')?.addEventListener('click', ev => {
                    ev.stopPropagation();
                    openMenu(uid, ev.currentTarget);
                });
            });
            syncBulkUI();
            $$('[data-sort]', body).forEach(th => th.addEventListener('click', () => {
                const key = th.dataset.sort;
                if (state.sortKey === key) state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
                else { state.sortKey = key; state.sortDir = 'desc'; }
                body.innerHTML = '';
                renderUsers(true);
            }));
        } catch (e) {
            body.innerHTML = errBlock(e);
        }
    }

    function sortUsers(users) {
        const key = state.sortKey || 'id';
        const dir = state.sortDir === 'asc' ? 1 : -1;
        return users.slice().sort((a, b) => {
            let va = a[key], vb = b[key];
            if (key === 'fullname' || key === 'username') {
                va = String(a.fullname || a.username || ''); vb = String(b.fullname || b.username || '');
                return dir * va.localeCompare(vb, 'fa');
            }
            if (key === 'last_seen_at') { va = Date.parse(a.last_seen_at || 0) || 0; vb = Date.parse(b.last_seen_at || 0) || 0; }
            return dir * ((Number(va) || 0) - (Number(vb) || 0));
        });
    }

    function exportUsersCsv() {
        const users = sortUsers(state.users || []);
        if (!users.length) { toast('کاربری برای خروجی نیست'); return; }
        const head = ['id', 'نام', 'نام کاربری', 'پایه', 'XP', 'نقش', 'مسدود', 'آنلاین_کل_ثانیه', 'آخرین_فعالیت'];
        const rows = users.map(u => [
            u.id, u.fullname || '', u.username || '', u.grade || '', u.xp || 0,
            u.role || 'user', u.access_blocked ? 'بله' : 'خیر', u.online_seconds_total || 0, u.last_seen_at || '',
        ]);
        const csv = [head, ...rows].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
        const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `users-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
        toast(`خروجی ${faNum(users.length)} کاربر آماده شد`);
    }

    function usersTable(users) {
        if (!users.length) return `<div class="adm-empty">کاربری یافت نشد.</div>`;
        const sk = state.sortKey || 'id';
        const arrow = k => (sk === k ? (state.sortDir === 'asc' ? ' ▲' : ' ▼') : '');
        const sel = state.selectedIds || new Set();
        return `
            <div class="adm-table-wrap"><table class="adm-table">
                <thead><tr>
                    <th class="adm-th-chk"><input type="checkbox" class="adm-chk-all" id="adm-chk-all" title="انتخاب همه"></th>
                    <th data-sort="fullname" class="adm-th-sort">کاربر${arrow('fullname')}</th><th>نقش</th><th data-sort="grade" class="adm-th-sort">پایه${arrow('grade')}</th><th data-sort="xp" class="adm-th-sort">XP${arrow('xp')}</th>
                    <th>وضعیت</th><th data-sort="online_seconds_total" class="adm-th-sort">آنلاین (کل)${arrow('online_seconds_total')}</th><th data-sort="last_seen_at" class="adm-th-sort">آخرین فعالیت${arrow('last_seen_at')}</th><th>رمز</th><th></th>
                </tr></thead>
                <tbody>
                ${users.map(u => {
                    const initial = (u.fullname || u.username || '؟').trim().charAt(0);
                    const isProtected = Boolean(u.is_primary_admin);
                    const isChecked = !isProtected && sel.has(Number(u.id));
                    const badges = [];
                    if (u.is_primary_admin) badges.push('<span class="adm-badge admin">👑 مدیر اصلی</span>');
                    else if (u.role === 'admin') badges.push('<span class="adm-badge admin">👑 ادمین</span>');
                    else if (u.role === 'teacher') badges.push('<span class="adm-badge" style="background:#0ea5e9;color:#fff">👨‍🏫 معلم</span>');
                    /* راند ۲۴: بج سمپاد */
                    if (u.is_sampad) badges.push('<span class="adm-badge sampad" title="دانش‌آموز سمپاد (تیزهوشان)">🏅 سمپاد</span>');
                    if (u.access_blocked) badges.push('<span class="adm-badge danger">🚫 مسدود</span>');
                    if (u.chat_blocked) badges.push('<span class="adm-badge warn">💬 قطع چت</span>');
                    return `
                    <tr data-uid="${u.id}" class="${isChecked ? 'adm-row-selected' : ''}">
                        <td class="adm-td-chk"><input type="checkbox" class="adm-chk" data-uid="${u.id}" ${isProtected ? 'disabled title="مدیر اصلی قابل انتخاب گروهی نیست"' : ''} ${isChecked ? 'checked' : ''}></td>
                        <td><div class="adm-user-cell">
                            <div class="adm-avatar">${esc(initial)}</div>
                            <div><div class="nm">${esc(u.fullname || '—')}</div><div class="un">@${esc(u.username)}</div></div>
                        </div></td>
                        <td>${badges.filter(b => b.includes('ادمین') || b.includes('مدیر')).join(' ') || '<span class="adm-badge">کاربر</span>'}</td>
                        <td>${u.grade ? faNum(u.grade) : '—'}</td>
                        <td>${fmtInt(u.xp)}</td>
                        <td>${badges.filter(b => !b.includes('ادمین') && !b.includes('مدیر')).join(' ') || (u.online_now ? '<span class="adm-badge ok"><span class="adm-online-dot"></span>آنلاین</span>' : '<span class="adm-badge info"><span class="adm-off-dot"></span>آفلاین</span>')}</td>
                        <td title="امروز: ${esc(fmtDuration(u.online_seconds_today))}">${fmtDuration(u.online_seconds_total)}</td>
                        <td>${timeAgo(u.last_seen_at)}</td>
                        <td>${u.has_password ? '<span class="adm-badge ok">🔑 موجود</span>' : '<span class="adm-badge warn">—</span>'}</td>
                        <td><div class="adm-actions"><button class="adm-kebab" title="اقدامات">⋯</button></div></td>
                    </tr>`;
                }).join('')}
                </tbody>
            </table></div>
            <div style="margin-top:10px;font-size:11.5px;color:var(--adm-ink-muted);font-weight:700">
                ${faNum(users.length)} کاربر · برای مشاهدهٔ رمز، جزئیات و اقدامات روی «⋯» بزنید
            </div>`;
    }

    /* منوی اقدامات */
    let openMenuEl = null;
    function closeMenu() {
        if (openMenuEl) { openMenuEl.remove(); openMenuEl = null; }
        document.removeEventListener('click', onDocClick);
        window.removeEventListener('scroll', onDocClick, true);
        window.removeEventListener('resize', onDocClick);
    }
    function onDocClick() { closeMenu(); }

    function openMenu(uid, anchor) {
        if (openMenuEl) closeMenu();
        const u = state.users.find(x => x.id === uid);
        if (!u) return;
        const isPrimary = !!u.is_primary_admin;
        const menu = document.createElement('div');
        menu.className = 'adm-menu adm-menu--fixed';
        const items = [
            ['detail', '👁 مشاهدهٔ جزئیات کامل'],
            'hr',
            ['reset_password', '🔑 تغییر رمز عبور'],
            ['force_logout', '🚪 خروج اجباری (بستن نشست‌ها)'],
            ['set_grade', '🎓 تغییر پایهٔ تحصیلی'],
            [u.is_sampad ? 'unset_sampad' : 'set_sampad', u.is_sampad ? '🎓 برداشتن نشان سمپاد' : '🏅 نشان‌گذاری سمپادی'],
            'hr',
        ];
        if (u.access_blocked) items.push(['unblock', '✅ رفع مسدودی دسترسی']);
        else if (!isPrimary) items.push(['block', '🚫 مسدودسازی دسترسی']);
        if (u.chat_blocked) items.push(['chat_unblock', '💬 وصل کردن چت']);
        else items.push(['chat_block', '💬 قطع دسترسی چت']);
        if (u.role !== 'admin' && !isPrimary) {
            items.push('hr');
            items.push(['promote', '👑 ارتقا به ادمین']);
        } else if (u.role === 'admin' && !isPrimary) {
            items.push('hr');
            items.push(['demote', '👤 سلب مدیریت']);
        }
        if (u.role !== 'teacher' && !isPrimary) {
            items.push(['promote_teacher', '👨‍🏫 ارتقا به معلم']);
        } else if (u.role === 'teacher' && !isPrimary) {
            items.push(['demote_teacher', '👤 سلب نقش معلم']);
        }
        if (!isPrimary) {
            items.push('hr');
            items.push(['delete', '🗑 حذف کامل حساب']);
        }
        menu.innerHTML = items.map(it => it === 'hr' ? '<hr>' :
            `<button data-act="${it[0]}">${it[1]}</button>`).join('');
        /* راند ۲۳: منو با position:fixed روی body سوار می‌شود —
           داخلِ سلول جدول (overflow-x:auto) کلیپ نمی‌شود و روی هیچ چیزی نمی‌افتد */
        document.body.appendChild(menu);
        const r = anchor.getBoundingClientRect();
        const mw = 230, mh = menu.offsetHeight || 320;
        let top = r.bottom + 8;
        if (top + mh > window.innerHeight - 12) top = Math.max(12, r.top - mh - 8);
        let left = Math.min(r.left, window.innerWidth - mw - 12);
        menu.style.top = `${Math.round(top)}px`;
        menu.style.left = `${Math.round(left)}px`;
        openMenuEl = menu;
        setTimeout(() => {
            document.addEventListener('click', onDocClick);
            window.addEventListener('scroll', onDocClick, true);
            window.addEventListener('resize', onDocClick);
        }, 0);
        menu.addEventListener('click', ev => {
            const btn = ev.target.closest('button[data-act]');
            if (!btn) return;
            const act = btn.dataset.act;
            closeMenu();
            if (act === 'detail') openUserDetail(uid);
            else if (act === 'reset_password') actResetPassword(u);
            else if (act === 'set_grade') actSetGrade(u);
            else if (act === 'set_sampad') doAction(uid, 'set_sampad', { new_password: '1' }, `«${u.username}» سمپادی علامت بخورد؟`);
            else if (act === 'unset_sampad') doAction(uid, 'set_sampad', { new_password: '0' }, `نشان سمپادِ «${u.username}» برداشته شود؟`);
            else doAction(uid, act, {});
        });
    }

    async function doAction(uid, action, params, confirmMsg) {
        if (confirmMsg && !(await showAppConfirm(confirmMsg, 'تأیید عملیات'))) return;
        try {
            const res = await api(`/api/admin/panel/users/${uid}/action`, {
                method: 'POST',
                body: { action, ...params },
            });
            toast(res.message || 'انجام شد ✅');
            if (state.tab === 'users') renderUsers(true);
            if (state.tab === 'dashboard') loadDashboard();
        } catch (e) {
            toast(e.message || 'خطا در انجام عملیات', true);
        }
    }

    async function actResetPassword(u) {
        const pw = await showAppInput(`رمز عبور جدید برای «${u.username}» (حداقل ۵ کاراکتر):\n⚠️ نشست‌های فعلی این کاربر بسته می‌شود.`, '', 'تنظیم رمز عبور');
        if (pw === null) return;
        if (pw.trim().length < 5) { toast('رمز باید حداقل ۵ کاراکتر باشد', true); return; }
        doAction(u.id, 'reset_password', { new_password: pw.trim() },
            `رمز «${u.username}» تغییر کند؟`);
    }

    async function actSetGrade(u) {
        const g = await showAppInput(`پایهٔ تحصیلی جدید برای «${u.username}» (۷ / ۸ / ۹):`, u.grade || '7', 'تغییر پایهٔ تحصیلی');
        if (g === null) return;
        if (!['7', '8', '9'].includes(g.trim())) { toast('پایه باید ۷، ۸ یا ۹ باشد', true); return; }
        doAction(u.id, 'set_grade', { grade: g.trim() });
    }

    /* ─── مودال جزئیات کاربر ───────────────────────────────── */
    async function openUserDetail(uid) {
        let back = $('#adm-modal-back');
        if (!back) {
            back = document.createElement('div');
            back.id = 'adm-modal-back';
            back.className = 'adm-modal-back';
            document.body.appendChild(back);
            back.addEventListener('click', ev => { if (ev.target === back) closeDetail(); });
        }
        back.innerHTML = `<div class="adm-modal"><div class="adm-loading"><div class="spin"></div>در حال بارگذاری…</div></div>`;
        back.style.display = 'grid';
        try {
            const data = await api(`/api/admin/panel/users/${uid}`);
            renderDetail(back, data.user);
        } catch (e) {
            back.innerHTML = `<div class="adm-modal">${errBlock(e)}</div>`;
        }
    }

    function closeDetail() {
        const back = $('#adm-modal-back');
        if (back) back.remove();
    }

    function renderDetail(back, d) {
        const initial = (d.fullname || d.username || '؟').trim().charAt(0);
        const avatar = d.avatar
            ? `<div class="adm-avatar"><img src="${esc(d.avatar)}" alt=""></div>`
            : `<div class="adm-avatar">${esc(initial)}</div>`;
        const roleBadge = d.is_primary_admin ? '<span class="adm-badge admin">👑 مدیر اصلی</span>'
            : d.role === 'admin' ? '<span class="adm-badge admin">👑 ادمین</span>'
            : d.role === 'teacher' ? '<span class="adm-badge" style="background:#0ea5e9;color:#fff">👨‍🏫 معلم</span>'
            : '<span class="adm-badge">کاربر عادی</span>';
        const statusBadge = d.access_blocked ? '<span class="adm-badge danger">🚫 مسدود</span>'
            : d.online_now ? '<span class="adm-badge ok"><span class="adm-online-dot"></span>آنلاین</span>'
            : '<span class="adm-badge info"><span class="adm-off-dot"></span>آفلاین</span>';

        const pwHtml = d.password_plain
            ? `<span class="pw" id="adm-pw-val">${esc(d.password_plain)}</span>
               <button class="adm-mini-btn" id="adm-pw-copy">📋 کپی</button>
               <span style="font-size:10.5px;color:var(--adm-ink-muted)">مشاهده در حسابرسی ثبت شد</span>`
            : `<span class="pw unknown">رمز این کاربر قابل نمایش نیست — با «تغییر رمز عبور» رمز جدید تنظیم کنید تا از این پس نمایش داده شود.</span>`;

        const presence = d.presence || [];
        const maxSec = Math.max(1, ...presence.map(p => p.seconds));
        const presHtml = presence.length
            ? `<div class="adm-presence">${presence.map(p => `
                <div class="bar" style="height:${Math.max(6, Math.round((p.seconds / maxSec) * 100))}%" title="${esc(p.day)} — ${esc(fmtDuration(p.seconds))}"></div>`).join('')}
               </div>
               <div style="display:flex;justify-content:space-between;font-size:10px;color:var(--adm-ink-muted);margin-top:22px">
                   <span>${esc(presence[presence.length - 1]?.day || '')}</span><span>امروز</span>
               </div>`
            : `<div class="adm-presence-empty">هنوز دادهٔ حضور ثبت نشده است.</div>`;

        const infoCells = [
            ['نام کاربری', '@' + (d.username || '')],
            ['پایه', d.grade ? faNum(d.grade) : '—'],
            ['XP', fmtInt(d.xp)],
            ['امتیاز چالش', fmtInt(d.challenge_points)],
            ['عضویت', d.created_at ? timeAgo(d.created_at) : '—'],
            ['آخرین فعالیت', timeAgo(d.last_seen_at)],
            ['آخرین IP', d.last_ip || '—'],
            ['سیستم‌عامل', d.last_os || '—'],
            ['زمان آنلاین امروز', fmtDuration(d.online_seconds_today)],
            ['زمان آنلاین کل', fmtDuration(d.online_seconds_total)],
            ['نشست‌های فعال', faNum(d.live_sessions ?? 0)],
            ['پیام‌های چت امروز', fmtInt(d.chat_usage?.messages_today ?? 0)],
        ];

        back.innerHTML = `
            <div class="adm-modal">
                <div class="adm-modal-head">
                    ${avatar}
                    <div>
                        <h3>${esc(d.fullname || d.username)} ${roleBadge} ${statusBadge}</h3>
                        <div class="sub">@${esc(d.username || '')} · شناسه #${faNum(d.id)}</div>
                    </div>
                    <button class="adm-modal-close" id="adm-detail-close">✕</button>
                </div>

                <div class="adm-pass-row">
                    <span style="font-weight:900;font-size:13px">🔑 رمز عبور:</span>
                    ${pwHtml}
                </div>

                <div class="adm-info-grid">
                    ${infoCells.map(([k, v]) => `<div class="adm-info-cell"><div class="k">${k}</div><div class="v">${esc(v)}</div></div>`).join('')}
                </div>

                <div class="adm-sub-title">🕐 حضور ۱۴ روز اخیر (به وقت ایران)</div>
                ${presHtml}

                <div class="adm-sub-title">🖥 دستگاه‌ها و ورودها</div>
                ${(d.sessions || []).length ? (d.sessions || []).map(s => `
                    <div class="adm-device">
                        <span>${s.event_type === 'login' ? '🔐' : '🎉'}</span>
                        <div>
                            <div class="os">${esc(s.os || 'نامشخص')} · ${esc(s.ip || '—')}</div>
                            <div class="meta">${esc((s.user_agent || '').slice(0, 80))} · ${timeAgo(s.created_at)}</div>
                        </div>
                    </div>`).join('') : '<div class="adm-presence-empty">ورودی ثبت نشده است.</div>'}

                <div class="adm-sub-title">⚡ تاریخچهٔ فعالیت</div>
                <div class="adm-tl-list">${(d.activity || []).length ? (d.activity || []).map(it => {
                    const m = activityMeta(it);
                    return `
                        <div class="adm-tl-item">
                            <div class="t1">${m.ico} ${esc(m.label)}</div>
                            <div class="t2">${esc(m.detail || '')}${it.ip ? ` · ${esc(it.ip)}` : ''} · ${timeAgo(it.created_at)}</div>
                        </div>`;
                }).join('') : '<div class="adm-presence-empty">فعالیتی ثبت نشده است.</div>'}</div>

                <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:18px">
                    ${d.access_blocked
                        ? `<button class="adm-btn" data-a="unblock">✅ رفع مسدودی</button>`
                        : !d.is_primary_admin ? `<button class="adm-btn danger" data-a="block">🚫 مسدودسازی</button>` : ''}
                    ${!d.is_primary_admin ? `<button class="adm-btn ghost" data-a="delete">🗑 حذف حساب</button>` : ''}
                    <button class="adm-btn ghost" data-a="force_logout">🚪 خروج اجباری</button>
                    <button class="adm-btn ghost" data-a="reset_password">🔑 تغییر رمز</button>
                </div>
            </div>`;

        $('#adm-detail-close').addEventListener('click', closeDetail);
        $('#adm-pw-copy')?.addEventListener('click', () => {
            const val = $('#adm-pw-val')?.textContent || '';
            if (navigator.clipboard?.writeText) navigator.clipboard.writeText(val).then(() => toast('رمز کپی شد 📋'));
            else toast('کپی خودکار ممکن نیست', true);
        });
        $$('#adm-modal-back [data-a]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const a = btn.dataset.a;
                if (a === 'reset_password') { actResetPassword({ id: d.id, username: d.username }); return; }
                await doAction(d.id, a, {}, a === 'delete' ? `حساب «${d.username}» برای همیشه حذف شود؟` : null);
                closeDetail();
                openUserDetail(d.id);
            });
        });
    }

    /* ─── فعالیت‌ها ────────────────────────────────────────── */
    async function loadActivity() {
        stopPolling();
        tabTicket();
        const content = $('#adm-content');
        if (!content) return;
        const chips = [
            ['all', 'همه'],
            ['login', '🔐 ورودها'],
            ['register', '🎉 ثبت‌نام‌ها'],
            ['password_change', '🔑 تغییر رمز'],
            ['api', '⚡ درون‌برنامه‌ای'],
        ];
        content.innerHTML = `
            <div class="adm-section">
                <div class="adm-section-title">⚡ جریان فعالیت کاربران <span class="hint">۳۰۰ رویداد اخیر</span></div>
                <div class="adm-feed-filters" id="adm-feed-chips">
                    ${chips.map(([id, lbl]) => `<button class="adm-chip${state.feedKind === id ? ' active' : ''}" data-k="${id}">${lbl}</button>`).join('')}
                </div>
                <div id="adm-feed-body"><div class="adm-loading"><div class="spin"></div>در حال بارگذاری…</div></div>
            </div>`;
        $$('#adm-feed-chips .adm-chip').forEach(ch => {
            ch.addEventListener('click', () => {
                state.feedKind = ch.dataset.k;
                $$('#adm-feed-chips .adm-chip').forEach(c => c.classList.toggle('active', c === ch));
                renderFeed();
            });
        });
        await renderFeed();
    }

    async function renderFeed() {
        const seq = state.tabSeq;
        const body = $('#adm-feed-body');
        if (!body) return;
        body.innerHTML = `<div class="adm-loading"><div class="spin"></div>در حال بارگذاری…</div>`;
        try {
            const kind = state.feedKind;
            const q = kind === 'all' ? '' : `&action=${encodeURIComponent(kind)}`;
            const url = '/api/admin/panel/activity?limit=200' + q;
            const data = await api(url);
            if (seq !== state.tabSeq) return; /* راند ۲۳: پاسخِ کهنه */
            let items = data.items || [];
            if (kind === 'api') items = items.filter(it => it.action === 'api');
            else if (kind !== 'all') items = items.filter(it => it.action === kind);
            body.innerHTML = `<div class="adm-tl-list">${feedBlock(items)}</div>
                <div style="margin-top:8px;font-size:11.5px;color:var(--adm-ink-muted);font-weight:700">${faNum(items.length)} رویداد</div>`;
        } catch (e) {
            body.innerHTML = errBlock(e);
        }
    }

    /* ─── امنیت ────────────────────────────────────────────── */
    async function loadSecurity() {
        stopPolling();
        const seq = tabTicket();
        const content = $('#adm-content');
        content.innerHTML = `<div class="adm-loading"><div class="spin"></div>در حال بارگذاری…</div>`;
        try {
            const [ov, audit] = await Promise.all([
                api('/api/admin/panel/overview'),
                api('/api/admin/panel/activity?kind=audit&limit=80'),
            ]);
            const live = $('#adm-live-txt');
            if (live) live.textContent = `${faNum(ov.online_now)} کاربر آنلاین`;
            content.innerHTML = `
                <div class="adm-section">
                    <div class="adm-section-title">🔒 وضعیت امنیت</div>
                    <div class="adm-sec-grid">
                        <div class="adm-sec-card">
                            <h4>🛡️ محافظت‌های فعال</h4>
                            <p>• هویت فقط از کوکی نشست HttpOnly (SameSite=Strict)<br>
                               • رمزها با pbkdf2 (۶۰۰هزار دور) هش و با Fernet رمزنگاری می‌شوند<br>
                               • کلید رمزنگاری بیرون از دیتابیس (data/secret.key)<br>
                               • تمام اقدامات ادمین در «رد حسابرسی» ثبت می‌شود<br>
                               • مشاهدهٔ رمز هر کاربر لاگ می‌شود<br>
                               • مدیر اصلی مصون از حذف/مسدودسازی است</p>
                        </div>
                        <div class="adm-sec-card">
                            <h4>📈 آمار امنیتی</h4>
                            <p>نشست‌های فعال: <b>${fmtInt(ov.live_sessions)}</b><br>
                               ورود امروز: <b>${fmtInt(ov.logins_today)}</b><br>
                               مدیران: <b>${fmtInt(ov.admins_total)}</b><br>
                               حساب‌های مسدود: <b>${fmtInt(ov.blocked_total)}</b><br>
                               رویدادهای ۲۴ساعت اخیر: <b>${fmtInt(ov.activity_today)}</b></p>
                        </div>
                        <div class="adm-sec-card">
                            <h4>💡 توصیه‌ها</h4>
                            <p>• رمز پیش‌فرض «admin» را هرچه‌زودتر عوض کنید<br>
                               • به کاربران دیگر فقط در صورت نیاز ادمین بدهید<br>
                               • حساب‌های مشکوک را موقتاً مسدود و نشست‌هایشان را ببندید<br>
                               • کلید API هوش مصنوعی را از تب مخصوصش مدیریت کنید</p>
                        </div>
                    </div>
                </div>
                <div class="adm-section">
                    <div class="adm-section-title">🛡️ ردِ حسابرسی ادمین‌ها <span class="hint">هر اقدام مدیریتی ثبت شده است</span></div>
                    <div class="adm-tl-list">${audit.items?.length ? feedBlock(audit.items) : '<div class="adm-empty">هنوز اقدام مدیریتی ثبت نشده است.</div>'}</div>
                </div>`;
        } catch (e) {
            if (!tabIsCurrent(seq)) return;
            content.innerHTML = errBlock(e);
        }
    }

    /* ─── هوش مصنوعی ───────────────────────────────────────── */
    async function loadAi() {
        stopPolling();
        const seq = tabTicket();
        const content = $('#adm-content');
        content.innerHTML = `<div class="adm-loading"><div class="spin"></div>در حال بارگذاری…</div>`;
        try {
            const me = currentUser() || {};
            const cfg = await api(`/api/admin/ai-config?user_id=${me.id || 0}`);
            if (!tabIsCurrent(seq)) return; /* راند ۲۳: پاسخِ کهنه */
            const providers = cfg.providers || {};
            /* راند ۶۰: فقط گوگل */
            const activeProv = 'google_ai_studio';
            const curMeta = providers[activeProv] || {};

            const modelOptions = (curMeta.models || [cfg.model || '']).map(m =>
                `<option value="${esc(m)}" ${m === (curMeta.selected_model || cfg.model) ? 'selected' : ''}>${esc(m)}</option>`
            ).join('');

            /* راند ۶۰: لیست کلیدهای گوگل (چرخش خودکار) */
            const gKeys = cfg.google_keys || [];
            const keyRows = gKeys.map(k => `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border:1px solid rgba(128,128,128,.25);border-radius:10px;margin-top:6px">
                    <span>🔑 <b>${esc(k.masked_key || '—')}</b> ${k.is_primary ? '<span style="opacity:.7;font-size:.78rem">(کلید اصلی)</span>' : '<span style="opacity:.7;font-size:.78rem">(پشتیبان)</span>'}</span>
                    <button class="adm-btn ghost adm-gk-del" data-key="${esc(k.masked_key || '')}" style="padding:4px 10px;font-size:.8rem">حذف</button>
                </div>`).join('') || '<div style="opacity:.6;font-size:.85rem;margin-top:6px">هیچ کلیدی ذخیره نشده است.</div>';

            content.innerHTML = `
                <div class="adm-section">
                    <div class="adm-section-title">🤖 تنظیمات هوش مصنوعی — Google AI Studio (برای همهٔ کاربران)</div>
                    <div class="adm-ai-status" id="adm-ai-status-box">
                        سرویس: <b>${esc(cfg.platform || 'Google AI Studio (Gemini)')}</b> · مدل: <b>${esc(cfg.model || '—')}</b><br>
                        کلیدهای ذخیره‌شده: <b>${gKeys.length}</b> (چرخش خودکار هنگام خطای هر کلید)
                        ${cfg.updated_at ? ` · آخرین تغییر: ${timeAgo(cfg.updated_at)}` : ''}
                    </div>
                    <div class="adm-ai-key-row" style="margin-top:12px; display:grid; grid-template-columns:1fr 1fr; gap:10px;">
                        <div>
                            <label style="display:block;font-size:.82rem;margin-bottom:4px;opacity:.85">مدل سریع (چت)</label>
                            <select id="adm-ai-model" style="width:100%;padding:8px 10px;border-radius:10px;border:1px solid rgba(128,128,128,.35);background:var(--card-bg,#fff);color:inherit">
                                ${modelOptions}
                            </select>
                        </div>
                        <div style="font-size:.8rem;opacity:.75;align-self:end">
                            مدل باهوش (حل‌گر) به‌صورت خودکار gemini-3.8-flash است و در صورت خطا به مدل سبک برمی‌گردد.
                        </div>
                    </div>
                    <div class="adm-section" style="margin-top:14px;padding:12px;border-radius:12px">
                        <div style="font-weight:600;margin-bottom:6px">🔑 کلیدهای Google AI Studio</div>
                        <div id="adm-gk-list">${keyRows}</div>
                        <div class="adm-ai-key-row" style="margin-top:10px">
                            <input id="adm-ai-key" type="text" placeholder="${esc(curMeta.placeholder || 'AIzaSy... / AQ...')}" autocomplete="off">
                            <button class="adm-btn" id="adm-ai-save">افزودن کلید و اعتبارسنجی</button>
                            <button class="adm-btn ghost" id="adm-ai-switch">فقط تغییر مدل</button>
                            <button class="adm-btn ghost" id="adm-ai-reset">پاک‌کردن همهٔ کلیدها</button>
                        </div>
                        <div class="adm-ai-status" id="adm-ai-prov-hint" style="margin-top:8px">
                            💡 می‌توانید چند کلید Google AI Studio ذخیره کنید؛ اگر یکی خطا داد (سهمیه/محدودیت)، برنامه خودکار با کلید بعدی ادامه می‌دهد.
                        </div>
                    </div>
                </div>
                <div class="adm-section" id="adm-ai-insights-wrap">
                    <div class="adm-section-title">📊 بینش هوشمند پلتفرم — آمار مصرف و توصیهٔ AI</div>
                    <div id="adm-ai-insights"><div class="adm-loading"><div class="spin"></div>در حال بارگذاری…</div></div>
                </div>`;
            /* راند ۳۹: بینش هوشمند ادمین */
            if (window.AIEverywhere) {
                const insEl = document.getElementById('adm-ai-insights');
                if (insEl) window.AIEverywhere.mountAdminInsights(insEl);
            }
            const modelSel = $('#adm-ai-model');
            const keyInp = $('#adm-ai-key');
            document.querySelectorAll('.adm-gk-del').forEach(btn => {
                btn.addEventListener('click', async () => {
                    try {
                        const res = await api('/api/admin/ai-config', {
                            method: 'POST',
                            body: { user_id: me.id, action: 'remove_key', masked_key: btn.dataset.key },
                        });
                        toast(res.message || 'کلید حذف شد ✅');
                        loadAi();
                    } catch (e) { toast(e.message || 'خطا', true); }
                });
            });
            $('#adm-ai-save').addEventListener('click', async () => {
                const key = keyInp.value.trim();
                const mod = modelSel.value;
                if (!key) {
                    toast('کلید API را وارد کنید', true);
                    return;
                }
                try {
                    const res = await api('/api/admin/ai-config', {
                        method: 'POST',
                        body: { user_id: me.id, action: 'add_key', api_key: key, model: mod },
                    });
                    toast(res.message || 'کلید ذخیره شد ✅');
                    keyInp.value = '';
                    loadAi();
                } catch (e) { toast(e.message || 'خطا', true); }
            });
            $('#adm-ai-switch').addEventListener('click', async () => {
                const mod = modelSel.value;
                try {
                    const res = await api('/api/admin/ai-config', {
                        method: 'POST',
                        body: { user_id: me.id, action: 'switch', provider: 'google_ai_studio', model: mod },
                    });
                    toast(res.message || 'تغییر یافت ✅');
                    loadAi();
                } catch (e) { toast(e.message || 'خطا', true); }
            });
            $('#adm-ai-reset').addEventListener('click', async () => {
                try {
                    const res = await api('/api/admin/ai-config', {
                        method: 'POST',
                        body: { user_id: me.id, action: 'reset', provider: 'google_ai_studio' },
                    });
                    toast(res.message || 'پاک شد ✅');
                    loadAi();
                } catch (e) { toast(e.message || 'خطا', true); }
            });
        } catch (e) {
            content.innerHTML = errBlock(e);
        }
    }

    /* ─── اطلاع‌رسانی و جامعه (دوئل، چت دوستانه، اطلاعیه‌ها) ────── */
    async function loadCommunity() {
        stopPolling();
        const seq = tabTicket();
        const content = $('#adm-content');
        content.innerHTML = `<div class="adm-loading"><div class="spin"></div>در حال بارگذاری…</div>`;
        try {
            const [setRes, annRes] = await Promise.all([
                api('/api/admin/community-settings'),
                api('/api/announcements'),
            ]);
            if (!tabIsCurrent(seq)) return;
            const s = setRes.settings || {};
            const anns = annRes.announcements || [];
            content.innerHTML = `
                <div class="adm-section">
                    <div class="adm-section-title">🎛️ کنترل قابلیت‌های اجتماعی</div>
                    <div style="display:flex;gap:16px;flex-wrap:wrap;margin-top:10px">
                        <label style="display:flex;align-items:center;gap:6px;cursor:pointer">
                            <input type="checkbox" id="adm-comm-ann" ${s.announcements_enabled !== false ? 'checked' : ''}>
                            <span>📢 نمایش اطلاعیه‌های ادمین</span>
                        </label>
                        <label style="display:flex;align-items:center;gap:6px;cursor:pointer">
                            <input type="checkbox" id="adm-comm-duels" ${s.duels_enabled !== false ? 'checked' : ''}>
                            <span>⚔️ دوئل ۱ به ۱</span>
                        </label>
                        <label style="display:flex;align-items:center;gap:6px;cursor:pointer">
                            <input type="checkbox" id="adm-comm-chat" ${s.social_chat_enabled !== false ? 'checked' : ''}>
                            <span>💬 چت دوستانه</span>
                        </label>
                        <button class="adm-btn" id="adm-comm-save">ذخیرهٔ تنظیمات</button>
                    </div>
                </div>
                <div class="adm-section">
                    <div class="adm-section-title">📢 انتشار اطلاعیه جدید (نمایش در صفحهٔ اصلی)</div>
                    <div style="display:grid;gap:8px;margin-top:10px">
                        <input id="adm-ann-title" type="text" placeholder="عنوان اطلاعیه (مثلاً: مسابقه بزرگ ریاضی این هفته)" style="padding:8px 10px;border-radius:8px;border:1px solid rgba(128,128,128,.35)">
                        <textarea id="adm-ann-body" rows="2" placeholder="متن اطلاعیه…" style="padding:8px 10px;border-radius:8px;border:1px solid rgba(128,128,128,.35)"></textarea>
                        <div style="display:flex;gap:10px;align-items:center">
                            <select id="adm-ann-level" style="padding:8px;border-radius:8px;border:1px solid rgba(128,128,128,.35)">
                                <option value="info">📢 اطلاعیه عمومی</option>
                                <option value="success">🎉 خبر خوش / مسابقه</option>
                                <option value="warn">⚠️ هشدار مهم</option>
                            </select>
                            <button class="adm-btn" id="adm-ann-post">انتشار اطلاعیه</button>
                        </div>
                    </div>
                </div>
                <div class="adm-section">
                    <div class="adm-section-title">📋 اطلاعیه‌های فعال</div>
                    <div id="adm-ann-list" style="display:grid;gap:8px;margin-top:10px">
                        ${anns.length ? anns.map(a => `
                            <div style="display:flex;justify-content:space-between;align-items:center;padding:10px;border-radius:10px;border:1px solid rgba(128,128,128,.25)">
                                <div><b>${esc(a.title)}</b><div style="font-size:.86rem;opacity:.8">${esc(a.body)}</div></div>
                                <button class="adm-btn ghost" data-ann-del="${a.id}">حذف</button>
                            </div>
                        `).join('') : '<p style="opacity:.7">اطلاعیه‌ای ثبت نشده است.</p>'}
                    </div>
                </div>`;

            $('#adm-comm-save').addEventListener('click', async () => {
                try {
                    const res = await api('/api/admin/community-settings', {
                        method: 'POST',
                        body: {
                            announcements_enabled: $('#adm-comm-ann').checked,
                            duels_enabled: $('#adm-comm-duels').checked,
                            social_chat_enabled: $('#adm-comm-chat').checked,
                        },
                    });
                    toast(res.message || 'ذخیره شد ✅');
                } catch (e) { toast(e.message || 'خطا', true); }
            });
            $('#adm-ann-post').addEventListener('click', async () => {
                const title = $('#adm-ann-title').value.trim();
                const body = $('#adm-ann-body').value.trim();
                const level = $('#adm-ann-level').value;
                if (!title || !body) { toast('عنوان و متن الزامی است', true); return; }
                try {
                    const res = await api('/api/admin/announcements', {
                        method: 'POST',
                        body: { title, body, level, pinned: true },
                    });
                    toast(res.message || 'منتشر شد ✅');
                    loadCommunity();
                } catch (e) { toast(e.message || 'خطا', true); }
            });
            content.querySelectorAll('[data-ann-del]').forEach(btn => {
                btn.addEventListener('click', async () => {
                    await api(`/api/admin/announcements/${btn.getAttribute('data-ann-del')}`, { method: 'DELETE' });
                    loadCommunity();
                });
            });
        } catch (e) {
            content.innerHTML = errBlock(e);
        }
    }

    /* ─── دکمهٔ سایدبار ─────────────────────────────────────── */
    function refreshAdminButton() {
        const btn = document.getElementById('admin-panel-btn');
        if (btn) btn.hidden = !isFrontAdmin();
    }

    window.initAdminPanel = initAdminPanel;
    window.refreshAdminButton = refreshAdminPanelButtonSafe;

    function refreshAdminPanelButtonSafe() {
        try { refreshAdminButton(); } catch { /* noop */ }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', refreshAdminPanelButtonSafe);
    } else {
        refreshAdminPanelButtonSafe(); /* لود تنبل بعد از DOMContentLoaded */
    }
    window.addEventListener('user:refreshed', refreshAdminPanelButtonSafe);
})();
