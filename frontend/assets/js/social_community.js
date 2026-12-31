/**
 * social_community.js — اطلاعیه‌های ادمین، دوئل ۱ به ۱ و گفت‌وگوی نظارت‌شدهٔ دانش‌آموزان
 *
 * گفت‌وگو (زیر نظر معلم):
 *  - دکمهٔ «🚩 گزارش» روی هر پیام → POST /api/social/report
 *  - پیام خطای خاموش‌بودن (403) و محدودیت ارسال (429) در خود صفحه نمایش داده می‌شود
 *  - پنل نظارت برای معلم/ادمین: GET /api/social/moderation و POST /api/social/moderate
 *  - متن پیام‌ها فقط با textContent رندر می‌شود (هرگز innerHTML)
 *  - نوسازی خودکار هر ۲۰ ثانیه فقط وقتی بخش دیده می‌شود و تب فعال است؛ با خروج از صفحه تایمر پاک می‌شود
 */
(function () {
    'use strict';

    const esc = (s) => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    const CHAT_POLL_MS = 20000;
    const GRADE_LABELS = { all: 'همهٔ پایه‌ها', 7: 'پایه هفتم', 8: 'پایه هشتم', 9: 'پایه نهم' };
    const MUTE_MINUTES_LABELS = [[10, '۱۰ دقیقه'], [30, '۳۰ دقیقه'], [60, '۱ ساعت'], [240, '۴ ساعت'], [1440, '۲۴ ساعت']];
    const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

    /* ─── هویت کاربر: sessionStorage برنامه، با پشتیبان localStorage ─── */
    function readStoredUser(storeName) {
        try {
            const raw = window[storeName]?.getItem('user');
            return raw ? JSON.parse(raw) : null;
        } catch { return null; }
    }

    function currentUser() {
        try {
            if (typeof window.getCurrentUser === 'function') {
                const u = window.getCurrentUser();
                if (u && u.id != null) return u;
            }
            if (typeof window.getActiveUser === 'function') {
                const u = window.getActiveUser();
                if (u && u.id != null) return u;
            }
        } catch { /* fall through */ }
        return readStoredUser('sessionStorage') || readStoredUser('localStorage');
    }

    function roleOf(u) {
        return String((u && u.role) || '').toLowerCase();
    }

    function isAdmin() {
        const u = currentUser() || {};
        return u.is_admin === true || roleOf(u) === 'admin' || String(u.username || '').toLowerCase() === 'admin';
    }

    function isStaff(u) {
        const user = u || currentUser() || {};
        return isAdmin() || roleOf(user) === 'teacher';
    }

    async function api(url, opts = {}) {
        const res = await fetch(url, {
            method: opts.method || 'GET',
            credentials: 'same-origin',
            headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
            body: opts.body ? JSON.stringify(opts.body) : undefined,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.success === false) {
            const err = new Error(data.error || `خطای سرور (${res.status})`);
            err.status = res.status;
            throw err;
        }
        return data;
    }

    function notify(text, kind) {
        if (typeof showAppAlert === 'function') showAppAlert(text, kind === 'success' ? 'انجام شد' : 'خطا', kind || 'error');
    }

    /* ─── بارگذاری یک‌بارهٔ استایل گفت‌وگو (بدون نیاز به ویرایش index.html) ─── */
    function ensureChatCss() {
        if (document.getElementById('soc-chat-css')) return;
        const link = document.createElement('link');
        link.id = 'soc-chat-css';
        link.rel = 'stylesheet';
        link.href = '/assets/css/social_chat.css?v=2';
        document.head.appendChild(link);
    }

    /* ─── بنر اطلاع‌رسانی ادمین در صفحهٔ اصلی ──────────────────── */
    async function mountAnnouncementsBanner() {
        const host = document.getElementById('home-announcements-banner');
        if (!host) return;
        try {
            const data = await api('/api/announcements');
            const list = data.announcements || [];
            if (!list.length) {
                host.innerHTML = '';
                host.hidden = true;
                return;
            }
            host.hidden = false;
            host.innerHTML = list.slice(0, 3).map(a => `
                <div class="ann-banner ann-${esc(a.level || 'info')}">
                    <div class="ann-banner__icon">${a.level === 'warn' ? '⚠️' : (a.level === 'success' ? '🎉' : '📢')}</div>
                    <div class="ann-banner__body">
                        <strong>${esc(a.title)}</strong>
                        <p>${esc(a.body)}</p>
                    </div>
                </div>
            `).join('');
        } catch {
            host.hidden = true;
        }
    }

    /* ─── هاب دوئل ۱ به ۱ و گفت‌وگوی دانش‌آموزان ────────────────── */
    async function mountSocialHub(host) {
        if (!host) return;
        teardownChat();
        ensureChatCss();
        host.innerHTML = `
            <div class="soc-hub">
                <div class="soc-tabs">
                    <button type="button" class="soc-tab is-active" data-soc-tab="duels">⚔️ دوئل ۱ به ۱</button>
                    <button type="button" class="soc-tab" data-soc-tab="chat">💬 گفت‌وگوی دانش‌آموزان</button>
                </div>
                <div id="soc-pane-duels" class="soc-pane"></div>
                <div id="soc-pane-chat" class="soc-pane" hidden></div>
            </div>`;

        host.querySelectorAll('.soc-tab').forEach(btn => {
            btn.addEventListener('click', () => {
                const target = btn.getAttribute('data-soc-tab');
                host.querySelectorAll('.soc-tab').forEach(b => b.classList.toggle('is-active', b === btn));
                const duelsPane = document.getElementById('soc-pane-duels');
                const chatPane = document.getElementById('soc-pane-chat');
                if (duelsPane) duelsPane.hidden = target !== 'duels';
                if (chatPane) chatPane.hidden = target !== 'chat';
                if (target === 'duels') {
                    stopChatPolling();
                    loadDuels();
                } else {
                    openChatPane();
                }
            });
        });

        await loadDuels();
    }

    async function loadDuels() {
        const pane = document.getElementById('soc-pane-duels');
        if (!pane) return;
        pane.innerHTML = `<div class="adm-loading"><div class="spin"></div>در حال بارگذاری دوئل‌ها…</div>`;
        try {
            const data = await api('/api/duels');
            if (data.enabled === false) {
                pane.innerHTML = `<div class="tt-empty">⚔️ بخش دوئل موقتاً توسط مدیر غیرفعال شده است.</div>`;
                return;
            }
            const me = currentUser() || {};
            const st = (typeof getUserAppState === 'function') ? (getUserAppState() || {}) : {};
            const activeGrade = String((st.learning && st.learning.grade) || (st.profile && st.profile.grade) || me.grade || '8');
            const duels = data.duels || [];
            pane.innerHTML = `
                <div class="soc-duel-bar">
                    <input id="duel-title-inp" type="text" aria-label="عنوان دوئل" placeholder="عنوان دوئل (اختیاری — مثلاً نبرد جبر)">
                    <select id="duel-grade-sel" aria-label="پایهٔ دوئل">
                        <option value="7" ${activeGrade === '7' ? 'selected' : ''}>پایه هفتم</option>
                        <option value="8" ${activeGrade === '8' || !['7', '9'].includes(activeGrade) ? 'selected' : ''}>پایه هشتم</option>
                        <option value="9" ${activeGrade === '9' ? 'selected' : ''}>پایه نهم</option>
                    </select>
                    <button type="button" id="duel-create-btn" class="tt-btn">⚔️ ساخت دوئل جدید (۵ سؤال)</button>
                </div>
                <div id="duel-play-area"></div>
                <div class="soc-duel-list">
                    ${duels.length ? duels.map(d => renderDuelCard(d, me)).join('') : '<p style="opacity:.75">هنوز دوئلی ساخته نشده — اولین نفر باش!</p>'}
                </div>`;

            document.getElementById('duel-create-btn')?.addEventListener('click', async () => {
                const title = (document.getElementById('duel-title-inp')?.value || '').trim();
                const grade = document.getElementById('duel-grade-sel')?.value || '8';
                try {
                    const res = await api('/api/duels/create', { method: 'POST', body: { title, grade } });
                    if (typeof showAppAlert === 'function') showAppAlert(res.message, 'دوئل ۱ به ۱', 'success');
                    loadDuels();
                } catch (err) {
                    if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
                }
            });

            pane.querySelectorAll('[data-duel-join]').forEach(btn => {
                btn.addEventListener('click', async () => {
                    try {
                        await api(`/api/duels/${btn.getAttribute('data-duel-join')}/join`, { method: 'POST', body: {} });
                        loadDuels();
                    } catch (err) {
                        if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
                    }
                });
            });

            pane.querySelectorAll('[data-duel-play]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const did = Number(btn.getAttribute('data-duel-play'));
                    const duel = duels.find(x => x.id === did);
                    if (duel) openDuelArena(duel);
                });
            });
        } catch (err) {
            pane.innerHTML = `<div class="tt-empty">❌ ${esc(err.message)}</div>`;
        }
    }

    function renderDuelCard(d, me) {
        const myId = Number(me.id || 0);
        let statusText = '⏳ در انتظار حریف';
        if (d.status === 'active') statusText = '🔥 در حال رقابت';
        else if (d.status === 'finished') {
            if (!d.winner_id) statusText = '🤝 مساوی';
            else if (d.winner_id === myId) statusText = '🏆 شما برنده شدید!';
            else statusText = '🏁 پایان‌یافته';
        }

        let actionBtn = '';
        if (!d.is_participant && d.status === 'open') {
            actionBtn = `<button type="button" class="tt-btn" data-duel-join="${d.id}">⚔️ قبول چالش و ورود</button>`;
        } else if (d.is_participant && !d.my_submitted && d.questions && d.questions.length) {
            actionBtn = `<button type="button" class="tt-btn" data-duel-play="${d.id}">▶️ پاسخ به ۵ سؤال</button>`;
        } else if (d.is_participant && d.my_submitted && d.status !== 'finished') {
            actionBtn = `<span class="tt-badge">پاسخ شما ثبت شد (منتظر حریف)</span>`;
        }

        const scoreLine = (d.creator_score !== null || d.opponent_score !== null)
            ? `<div class="soc-duel-score">${esc(d.creator_name)}: <b>${esc(d.creator_score ?? '؟')}</b> — ${esc(d.opponent_name || '…')}: <b>${esc(d.opponent_score ?? '؟')}</b></div>`
            : '';

        return `
            <div class="soc-duel-card">
                <div>
                    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
                        <strong>${esc(d.title)}</strong>
                        <span class="tt-badge">پایه ${esc(d.grade)}</span>
                        <span class="tt-meta">${statusText}</span>
                    </div>
                    <small style="opacity:.8">سازنده: ${esc(d.creator_name)}${d.opponent_name ? ` · حریف: ${esc(d.opponent_name)}` : ''}</small>
                    ${scoreLine}
                </div>
                <div>${actionBtn}</div>
            </div>`;
    }

    function fmtMath(t) {
        const raw = String(t ?? '');
        try {
            if (typeof QuizMath !== 'undefined' && typeof QuizMath.formatText === 'function') {
                return QuizMath.formatText(raw);
            }
        } catch (_) {}
        return esc(raw);
    }

    function openDuelArena(duel) {
        const arena = document.getElementById('duel-play-area');
        if (!arena) return;
        const qs = duel.questions || [];
        arena.innerHTML = `
            <div class="soc-arena">
                <h4>⚔️ ${fmtMath(duel.title)} — ۵ سؤال سریع</h4>
                ${qs.map((q, qi) => `
                    <div class="soc-q">
                        <p><b>${qi + 1}.</b> ${fmtMath(q.text)}</p>
                        <div class="tt-opts">
                            ${(q.options || []).map((opt, oi) => `
                                <label class="tt-opt">
                                    <input type="radio" name="duel-q-${qi}" value="${oi}">
                                    <span>${fmtMath(opt)}</span>
                                </label>
                            `).join('')}
                        </div>
                    </div>
                `).join('')}
                <div style="display:flex;gap:10px;margin-top:12px">
                    <button type="button" id="duel-submit-btn" class="tt-btn">ثبت پاسخ‌های دوئل ✅</button>
                    <button type="button" id="duel-cancel-btn" class="tt-btn ghost">بستن</button>
                </div>
            </div>`;
        try {
            if (typeof renderMathInContainer === 'function') renderMathInContainer(arena);
            if (typeof renderMathInElement === 'function') {
                renderMathInElement(arena, {
                    delimiters: [
                        { left: '$$', right: '$$', display: true },
                        { left: '$', right: '$', display: false },
                        { left: '\\(', right: '\\)', display: false },
                        { left: '\\[', right: '\\]', display: true },
                    ],
                    output: 'html',
                    throwOnError: false,
                    ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code', 'option'],
                });
            }
        } catch (_) {}
        document.getElementById('duel-cancel-btn')?.addEventListener('click', () => { arena.innerHTML = ''; });
        document.getElementById('duel-submit-btn')?.addEventListener('click', async () => {
            const answers = qs.map((_, qi) => {
                const chk = arena.querySelector(`input[name="duel-q-${qi}"]:checked`);
                return chk ? Number(chk.value) : -1;
            });
            try {
                const res = await api(`/api/duels/${duel.id}/submit`, { method: 'POST', body: { answers } });
                if (typeof showAppAlert === 'function') showAppAlert(res.message, 'نتیجهٔ دوئل', 'success');
                arena.innerHTML = '';
                loadDuels();
            } catch (err) {
                if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
            }
        });
    }

    /* ═══ گفت‌وگوی دانش‌آموزان — زیر نظر معلم ═════════════════════════ */

    let chat = null; // وضعیت زندهٔ بخش گفت‌وگو (تازه روی هر بارگذاری صفحه ساخته می‌شود)

    function h(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = String(text);
        return node;
    }

    function faNum(n) {
        return String(n ?? '').replace(/\d/g, (d) => FA_DIGITS[+d]);
    }

    function fmtTime(iso) {
        try {
            const d = new Date(iso);
            if (Number.isNaN(d.getTime())) return '';
            return d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
        } catch { return ''; }
    }

    function fmtDateTime(iso) {
        try {
            const d = new Date(iso);
            if (Number.isNaN(d.getTime())) return '';
            return d.toLocaleString('fa-IR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
        } catch { return ''; }
    }

    function chatPane() {
        return document.getElementById('soc-pane-chat');
    }

    function chatIsVisible() {
        const pane = chatPane();
        return !!(chat && pane && pane.isConnected && !pane.hidden);
    }

    function buildChatShell(pane) {
        pane.innerHTML = `
            <div class="soc-chat">
                <div class="soc-chat__head">
                    <h3 class="soc-chat__title">💬 گفت‌وگوی دانش‌آموزان — زیر نظر معلم</h3>
                    <div class="soc-chat-tools">
                        <label class="soc-chat-tools__field">
                            <span>نمایش</span>
                            <select id="soc-chat-grade">
                                <option value="all">همهٔ پایه‌ها</option>
                                <option value="7">پایه هفتم</option>
                                <option value="8">پایه هشتم</option>
                                <option value="9">پایه نهم</option>
                            </select>
                        </label>
                        <button type="button" id="soc-chat-refresh" class="tt-btn ghost">🔄 بروزرسانی</button>
                        <button type="button" id="soc-mod-toggle" class="tt-btn ghost" hidden>🛡️ پنل نظارت</button>
                    </div>
                </div>
                <div class="soc-chat-notice" role="note">
                    👁️ <b>این گفت‌وگو زیر نظر معلم و مدیر است.</b>
                    پیام‌ها پیش از انتشار با قواعد ادب بررسی می‌شوند و معلم می‌تواند پیام بی‌ادبانه را حذف یا فرستندهٔ آن را موقتاً خاموش کند.
                    شمارهٔ تلفن، لینک و راه ارتباطی خارج از برنامه مجاز نیست. اگر پیامی ناراحت‌کننده دیدی روی «🚩 گزارش» بزن.
                </div>
                <div class="soc-chat-error" id="soc-chat-error" role="alert" hidden></div>
                <div class="soc-chat-mute" id="soc-chat-mute" role="status" hidden></div>
                <div class="soc-chat-box" id="soc-chat-box" aria-live="polite"></div>
                <div class="soc-chat-send">
                    <input id="soc-chat-inp" type="text" maxlength="400" autocomplete="off"
                           placeholder="پیام دوستانه یا سؤال درسی خود را بنویس…">
                    <button type="button" id="soc-chat-send-btn" class="tt-btn">ارسال</button>
                </div>
                <p class="soc-chat-hint" id="soc-chat-hint"></p>
                <section class="soc-mod" id="soc-mod-panel" aria-label="پنل نظارت بر گفت‌وگو" hidden></section>
            </div>`;

        document.getElementById('soc-chat-grade')?.addEventListener('change', (e) => {
            if (!chat) return;
            chat.grade = e.target.value;
            refreshChat({ scroll: true });
        });
        document.getElementById('soc-chat-refresh')?.addEventListener('click', () => refreshChat({ scroll: false }));
        document.getElementById('soc-mod-toggle')?.addEventListener('click', () => toggleModerationPanel());

        const send = () => sendChatMessage();
        document.getElementById('soc-chat-send-btn')?.addEventListener('click', send);
        document.getElementById('soc-chat-inp')?.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); send(); }
        });

        // نمای واحد رویداد برای گزارش/مدیریت — بدون innerHTML با دادهٔ کاربر
        pane.addEventListener('click', onChatClick);
    }

    function showChatError(text, kind) {
        const box = document.getElementById('soc-chat-error');
        if (!box) return;
        box.textContent = text || '';
        box.dataset.kind = kind || 'error';
        box.hidden = !text;
    }

    function setMutedState(data) {
        const box = document.getElementById('soc-chat-mute');
        const inp = document.getElementById('soc-chat-inp');
        const btn = document.getElementById('soc-chat-send-btn');
        const muted = !!data?.i_am_muted;
        const until = muted ? fmtDateTime(data.muted_until) : '';
        if (box) {
            box.textContent = muted
                ? `🔇 توسط معلم موقتاً در گفت‌وگو خاموش شده‌ای${until ? ` (تا ${until})` : ''}. در این مدت نمی‌توانی پیام بفرستی، اما می‌توانی پیام‌ها را بخوانی.`
                : '';
            box.hidden = !muted;
        }
        if (inp) inp.disabled = muted;
        if (btn) btn.disabled = muted;
        if (chat) chat.muted = muted;
    }

    function setHint(data) {
        const el = document.getElementById('soc-chat-hint');
        if (!el) return;
        const maxLen = Number(data?.max_len || 400);
        const gap = Number(data?.min_interval_sec || 3);
        el.textContent = `حداکثر ${faNum(maxLen)} نویسه · بین دو پیام ${faNum(gap)} ثانیه فاصله · هر دقیقه حداکثر ${faNum(5)} پیام · نوسازی خودکار هر ${faNum(CHAT_POLL_MS / 1000)} ثانیه`;
    }

    /* ─── رندر پیام‌ها: فقط textContent ─── */
    function messageSignature(list) {
        return list.map((m) => `${m.id}:${m.user_id}`).join('|');
    }

    function renderMessages(list, me, options = {}) {
        const box = document.getElementById('soc-chat-box');
        if (!box) return;
        const wasAtBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 48;
        box.innerHTML = '';
        if (!list.length) {
            box.appendChild(h('p', 'soc-chat-empty', 'هنوز پیامی ارسال نشده است — سلام کن! 👋'));
        }
        const mod = !!(chat && chat.modOpen);
        list.forEach((m) => {
            const mine = Number(m.user_id) === Number(me?.id);
            const row = h('div', `soc-msg${mine ? ' soc-msg--mine' : ''}`);
            row.dataset.msgId = String(m.id);
            const meta = h('div', 'soc-msg__meta');
            meta.appendChild(h('b', '', m.author || 'کاربر'));
            const role = String(m.role || '');
            if (role === 'teacher') meta.appendChild(h('span', 'tt-badge', 'معلم'));
            else if (role === 'admin') meta.appendChild(h('span', 'tt-badge', 'مدیر'));
            meta.appendChild(h('small', '', GRADE_LABELS[String(m.grade)] || `پایه ${m.grade}`));
            const time = fmtTime(m.created_at);
            if (time) meta.appendChild(h('small', 'soc-msg__time', time));

            const actions = h('div', 'soc-msg__actions');
            if (me && me.id && !mine && !mod) {
                const rep = h('button', 'soc-report-btn', '🚩 گزارش');
                rep.type = 'button';
                rep.title = 'گزارش این پیام به معلم';
                rep.setAttribute('aria-label', 'گزارش این پیام به معلم');
                rep.dataset.report = String(m.id);
                if (chat && chat.reported.has(Number(m.id))) {
                    rep.disabled = true;
                    rep.classList.add('is-done');
                    rep.textContent = '✓ گزارش شد';
                    rep.title = 'این پیام را گزارش کرده‌ای';
                }
                actions.appendChild(rep);
            }
            meta.appendChild(actions);
            row.appendChild(meta);
            row.appendChild(h('div', 'soc-msg__text', m.message));
            box.appendChild(row);
        });
        if (options.scroll || wasAtBottom) box.scrollTop = box.scrollHeight;
    }

    function onChatClick(e) {
        const rep = e.target.closest('[data-report]');
        if (rep) {
            e.preventDefault();
            reportMessage(Number(rep.dataset.report), rep);
            return;
        }
        const modBtn = e.target.closest('[data-mod-action]');
        if (modBtn) {
            e.preventDefault();
            runModeration(modBtn);
        }
    }

    async function reportMessage(messageId, btn) {
        if (!chat || chat.reporting.has(messageId)) return;
        chat.reporting.add(messageId);
        btn.disabled = true;
        try {
            const res = await api('/api/social/report', { method: 'POST', body: { message_id: messageId, reason: '' } });
            chat.reported.add(messageId);
            showChatError(res.message || 'گزارشت برای معلم ارسال شد', 'success');
        } catch (err) {
            btn.disabled = false;
            if (err.status === 409) {
                chat.reported.add(messageId);
            } else if (err.status === 429) {
                showChatError(err.message, 'rate');
            } else {
                showChatError(err.message || 'گزارش ارسال نشد؛ دوباره تلاش کن', 'error');
            }
        } finally {
            chat.reporting.delete(messageId);
            if (chat) renderMessages(chat.messages, currentUser(), { scroll: false });
        }
    }

    async function sendChatMessage() {
        const inp = document.getElementById('soc-chat-inp');
        const btn = document.getElementById('soc-chat-send-btn');
        if (!chat || !inp || chat.sending) return;
        const text = inp.value.trim();
        if (!text) return;
        chat.sending = true;
        if (btn) btn.disabled = true;
        showChatError('');
        try {
            await api('/api/social/chat', { method: 'POST', body: { message: text, grade: chat.grade } });
            inp.value = '';
            await refreshChat({ scroll: true });
        } catch (err) {
            const msg = err.message || 'خطا در ارسال پیام';
            if (err.status === 403) {
                if (/خاموش/.test(msg)) {
                    setMutedState({ i_am_muted: true, muted_until: '' });
                }
                showChatError(msg, 'muted');
            } else if (err.status === 429) {
                showChatError(msg, 'rate');
            } else {
                showChatError(msg, 'error');
            }
        } finally {
            chat.sending = false;
            const stillMuted = !!(chat && chat.muted);
            if (btn) btn.disabled = stillMuted;
            if (inp) inp.disabled = stillMuted;
        }
    }

    /* ─── بارگذاری، نوسازی خودکار و پاک‌سازی ─── */
    async function fetchChat(grade) {
        const data = await api(`/api/social/chat?grade=${encodeURIComponent(grade)}`);
        return data;
    }

    async function refreshChat(opts = {}) {
        if (!chat || chat.loading) return false;
        const pane = chatPane();
        if (!pane || !pane.isConnected) { teardownChat(); return false; }
        chat.loading = true;
        try {
            const data = await fetchChat(chat.grade);
            if (!chat) return false;
            if (data.enabled === false) {
                chat.enabled = false;
                const box = document.getElementById('soc-chat-box');
                if (box) {
                    box.innerHTML = '';
                    box.appendChild(h('p', 'soc-chat-empty', '💬 گفت‌وگو موقتاً توسط مدیر غیرفعال شده است.'));
                }
                const inp = document.getElementById('soc-chat-inp');
                const btn = document.getElementById('soc-chat-send-btn');
                if (inp) inp.disabled = true;
                if (btn) btn.disabled = true;
                const toggle = document.getElementById('soc-mod-toggle');
                if (toggle) toggle.hidden = true;
                return false;
            }
            chat.enabled = true;
            const changed = messageSignature(data.messages || []) !== messageSignature(chat.messages);
            chat.messages = data.messages || [];
            setMutedState(data);
            setHint(data);
            const me = currentUser();
            const canModerate = !!data.can_moderate || isStaff(me);
            chat.canModerate = canModerate;
            const toggle = document.getElementById('soc-mod-toggle');
            if (toggle) toggle.hidden = !canModerate;
            if (changed || opts.force) renderMessages(chat.messages, me, { scroll: !!opts.scroll });
            if (chat.modOpen) await refreshModeration();
            return true;
        } catch (err) {
            if (err.status === 401) {
                showChatError('برای دیدن گفت‌وگو باید وارد حساب کاربری شوی', 'error');
            } else {
                showChatError(err.message || 'بارگذاری گفت‌وگو ناموفق بود', 'error');
            }
            return false;
        } finally {
            if (chat) chat.loading = false;
        }
    }

    function chatPollTick() {
        if (!chatIsVisible()) {
            if (chat && !chatPane()?.isConnected) teardownChat();
            return;
        }
        if (document.hidden) return;
        refreshChat({ scroll: false });
    }

    function startChatPolling() {
        if (!chat) return;
        stopChatPolling();
        chat.timer = setInterval(chatPollTick, CHAT_POLL_MS);
    }

    function stopChatPolling() {
        if (chat && chat.timer) {
            clearInterval(chat.timer);
            chat.timer = null;
        }
    }

    function watchUnmount() {
        if (!chat || typeof MutationObserver !== 'function') return;
        const host = document.getElementById('page-content');
        if (!host) return;
        chat.observer = new MutationObserver(() => {
            const pane = chatPane();
            if (!pane || !pane.isConnected) teardownChat();
        });
        chat.observer.observe(host, { childList: true });
    }

    function teardownChat() {
        if (!chat) return;
        stopChatPolling();
        if (chat.observer) {
            try { chat.observer.disconnect(); } catch { /* noop */ }
            chat.observer = null;
        }
        chat = null;
    }

    function openChatPane() {
        const pane = chatPane();
        if (!pane) return;
        if (!chat || chat.pane !== pane) {
            teardownChat();
            chat = {
                pane,
                grade: 'all',
                messages: [],
                reported: new Set(),
                reporting: new Set(),
                muted: false,
                enabled: true,
                canModerate: false,
                modOpen: false,
                loading: false,
                sending: false,
                timer: null,
                observer: null,
                modLoading: false,
                modQuery: '',
                modGrade: 'all',
                modData: null,
            };
            buildChatShell(pane);
            watchUnmount();
        }
        startChatPolling();
        refreshChat({ scroll: true, force: true });
    }

    /* ─── پنل نظارت (معلم/ادمین) ─── */
    function toggleModerationPanel(force) {
        if (!chat) return;
        const next = typeof force === 'boolean' ? force : !chat.modOpen;
        chat.modOpen = next;
        const panel = document.getElementById('soc-mod-panel');
        if (panel) panel.hidden = !next;
        const toggle = document.getElementById('soc-mod-toggle');
        if (toggle) {
            toggle.textContent = next ? '🛡️ بستن پنل نظارت' : '🛡️ پنل نظارت';
        }
        renderMessages(chat.messages, currentUser(), { scroll: false });
        if (next) refreshModeration();
    }

    async function refreshModeration() {
        if (!chat || chat.modLoading) return;
        const panel = document.getElementById('soc-mod-panel');
        if (!panel) return;
        chat.modLoading = true;
        try {
            const qs = new URLSearchParams({ q: chat.modQuery || '', grade: chat.modGrade || 'all' });
            const data = await api(`/api/social/moderation?${qs.toString()}`);
            if (!chat) return;
            chat.modData = data;
            renderModeration(panel, data);
        } catch (err) {
            if (err.status === 401 || err.status === 403) {
                chat.canModerate = false;
                chat.modOpen = false;
                panel.hidden = true;
                const toggle = document.getElementById('soc-mod-toggle');
                if (toggle) toggle.hidden = true;
                return;
            }
            panel.innerHTML = '';
            panel.appendChild(h('p', 'soc-mod__status', `بارگذاری پنل نظارت ناموفق بود: ${err.message || ''}`));
        } finally {
            if (chat) chat.modLoading = false;
        }
    }

    function modButton(label, action, msg, user, cls) {
        const b = h('button', `soc-mod-btn${cls ? ` ${cls}` : ''}`, label);
        b.type = 'button';
        b.dataset.modAction = action;
        b.dataset.msg = String(msg || '');
        b.dataset.user = String(user || '');
        return b;
    }

    function gradeLabel(g) {
        return GRADE_LABELS[String(g)] || (g ? `پایه ${g}` : '');
    }

    function renderModeration(panel, data) {
        panel.innerHTML = '';
        const me = currentUser() || {};
        const head = h('div', 'soc-mod__bar');

        const searchLabel = h('label', 'soc-chat-tools__field');
        searchLabel.appendChild(h('span', '', 'جستجو'));
        const search = h('input', 'soc-mod__search');
        search.type = 'search';
        search.placeholder = 'جستجو در متن پیام‌ها…';
        search.value = chat.modQuery || '';
        search.addEventListener('input', () => { if (chat) chat.modQuery = search.value; });
        search.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); refreshModeration(); }
        });
        searchLabel.appendChild(search);
        head.appendChild(searchLabel);

        const gradeField = h('label', 'soc-chat-tools__field');
        gradeField.appendChild(h('span', '', 'پایه'));
        const gradeSel = document.createElement('select');
        gradeSel.id = 'soc-mod-grade';
        Object.entries(GRADE_LABELS).forEach(([v, label]) => {
            const o = h('option', '', label);
            o.value = v;
            gradeSel.appendChild(o);
        });
        gradeSel.value = String(chat.modGrade || 'all');
        gradeSel.addEventListener('change', () => { if (chat) chat.modGrade = gradeSel.value; refreshModeration(); });
        gradeField.appendChild(gradeSel);
        head.appendChild(gradeField);

        const minsLabel = h('label', 'soc-chat-tools__field');
        minsLabel.appendChild(h('span', '', 'مدت خاموشی'));
        const minsSel = document.createElement('select');
        minsSel.id = 'soc-mod-minutes';
        MUTE_MINUTES_LABELS.forEach(([v, label]) => {
            const o = h('option', '', label);
            o.value = String(v);
            minsSel.appendChild(o);
        });
        minsSel.value = '10';
        minsLabel.appendChild(minsSel);
        head.appendChild(minsLabel);

        const refreshBtn = modButton('🔄 بروزرسانی', 'refresh');
        head.appendChild(refreshBtn);
        const msgs = data.messages || [];
        head.appendChild(h('span', 'soc-mod__count', `${faNum(msgs.length)} پیام · ${faNum(msgs.filter((m) => !m.deleted).length)} فعال · ${faNum(msgs.filter((m) => Number(m.reports) > 0).length)} گزارش‌شده`));

        const body = h('div', 'soc-mod__body');

        const mutedList = h('div', 'soc-mod__muted');
        const muted = data.muted_users || [];
        mutedList.appendChild(h('b', '', `🔇 دانش‌آموزهای خاموش‌شده (${faNum(muted.length)})`));
        if (!muted.length) mutedList.appendChild(h('span', 'soc-mod__status', 'در حال حاضر کسی خاموش نیست.'));
        muted.forEach((u) => {
            const chip = h('span', 'soc-mod__chip');
            chip.appendChild(h(
                'span', 'soc-mod__chip-name',
                `${u.fullname || u.username || 'کاربر'} · ${gradeLabel(u.grade)} · تا ${fmtDateTime(u.muted_until)}`,
            ));
            if (Number(u.id) !== Number(me.id)) chip.appendChild(modButton('برداشتن خاموشی', 'unmute', '', u.id, 'is-ok'));
            mutedList.appendChild(chip);
        });
        body.appendChild(mutedList);

        const list = h('ol', 'soc-mod__list');
        if (!msgs.length) list.appendChild(h('li', 'soc-mod__status', 'پیامی با این فیلتر پیدا نشد.'));
        msgs.forEach((m) => {
            const li = h('li', 'soc-mod-item');
            if (m.deleted) li.classList.add('is-deleted');
            if (Number(m.reports) > 0) li.classList.add('is-reported');
            const mine = Number(m.user_id) === Number(me.id);

            const meta = h('div', 'soc-mod-item__meta');
            meta.appendChild(h('b', '', m.author || 'کاربر'));
            const role = String(m.role || '');
            if (role === 'teacher') meta.appendChild(h('span', 'tt-badge', 'معلم'));
            else if (role === 'admin') meta.appendChild(h('span', 'tt-badge', 'مدیر'));
            if (Number(m.reports) > 0) meta.appendChild(h('span', 'soc-mod-item__flag', `🚩 ${faNum(m.reports)} گزارش`));
            if (m.deleted) meta.appendChild(h('span', 'soc-mod-item__flag is-del', 'حذف‌شده'));
            meta.appendChild(h('small', '', gradeLabel(m.grade)));
            const when = fmtDateTime(m.created_at);
            if (when) meta.appendChild(h('small', '', when));
            li.appendChild(meta);

            li.appendChild(h('div', 'soc-mod-item__text', m.message));

            const actions = h('div', 'soc-mod-item__actions');
            if (m.deleted) actions.appendChild(modButton('↩ بازیابی', 'restore', m.id));
            else actions.appendChild(modButton('🗑 حذف', 'delete', m.id, '', 'is-danger'));
            if (!mine) {
                if (m.muted) actions.appendChild(modButton('برداشتن خاموشی', 'unmute', m.id, m.user_id, 'is-ok'));
                else actions.appendChild(modButton('🔇 خاموش کردن', 'mute', m.id, m.user_id));
            }
            li.appendChild(actions);
            list.appendChild(li);
        });
        body.appendChild(list);
        panel.appendChild(head);
        panel.appendChild(body);
    }

    async function runModeration(btn) {
        const action = btn.dataset.modAction;
        if (action === 'refresh') { refreshModeration(); return; }
        if (!chat || chat.modBusy) return;
        chat.modBusy = true;
        btn.disabled = true;
        try {
            const minutes = Number(document.getElementById('soc-mod-minutes')?.value || 10);
            const body = {
                action,
                message_id: Number(btn.dataset.msg) || 0,
                user_id: Number(btn.dataset.user) || 0,
            };
            if (action === 'mute') body.minutes = minutes;
            const res = await api('/api/social/moderate', { method: 'POST', body });
            showChatError(res.message || 'انجام شد', 'success');
            await refreshChat({ scroll: false, force: true });
            await refreshModeration();
        } catch (err) {
            showChatError(err.message || 'عملیات ناموفق بود', 'error');
        } finally {
            if (chat) chat.modBusy = false;
            btn.disabled = false;
        }
    }

    /* ─── رویدادهای سراسری (یک‌بار ثبت می‌شوند) ─── */
    if (!window.__socChatGlobalBound) {
        window.__socChatGlobalBound = true;
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                stopChatPolling();
            } else if (chat && chatPane()?.isConnected) {
                startChatPolling();
                refreshChat({ scroll: false });
            }
        });
        window.addEventListener('pagehide', teardownChat);
        window.addEventListener('beforeunload', teardownChat);
    }

    window.mountAnnouncementsBanner = mountAnnouncementsBanner;
    window.mountSocialHub = mountSocialHub;
    window.socChatTeardown = teardownChat;
})();
