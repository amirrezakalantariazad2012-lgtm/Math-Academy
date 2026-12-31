/**
 * چت بات — گفتگو با AI + تاریخچه per-user در دیتابیس
 */
(function () {
    'use strict';

    let conversations = [];
    let activeConvId = null;
    let messages = [];
    let aiStatus = { configured: false, model: '', status_known: false };
    let sending = false;
    let initialized = false;
    let statusPollTimer = null;
    /* راند ۱۸: پیوست — تصویر {kind:'image', data} یا فایل متنی {kind:'file', name, text, size} */
    let pendingAttachment = null;
    const CHAT_IMAGE_MAX_EDGE = 2048;
    const CHAT_IMAGE_TARGET_BYTES = 4_000_000;
    const CHAT_FILE_MAX_TEXT = 14000;
    const CHAT_TEXT_EXTENSIONS = ['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'py', 'js', 'html', 'htm', 'css', 'xml', 'log', 'tex', 'svg'];

    function faNum(n) {
        return String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]);
    }

    function latinDigits(text) {
        const fa = '۰۱۲۳۴۵۶۷۸۹';
        const ar = '٠١٢٣٤٥٦٧٨٩';
        return String(text)
            .replace(/[۰-۹]/g, ch => String(fa.indexOf(ch)))
            .replace(/[٠-٩]/g, ch => String(ar.indexOf(ch)));
    }

    function modelLabelHtml(name) {
        if (!name) return '';
        const n = String(name).toLowerCase();
        /* راند ۳۳: حذف نام لاتین مدل — قانون پروژه: نام مدل/API هرگز دیده نشود.
           برچسب فارسی و آموزشی جایگزین شد (پیشنهاد کاربر: پنل باید کاملاً فارسی باشد) */
        return '<span class="chat-msg__model-name" title="پاسخ توسط معلم هوشمند ریاضی">🤖 معلم هوشمند ریاضی</span>';
    }

    /* راند ۳۳: نقشهٔ نام لاتین مدل حذف شد — UI همیشه برچسب فارسی می‌گذارد.
       (prettyModelName برای سازگاری باقی است ولی دیگر در UI استفاده نمی‌شود) */
    function prettyModelName(_slug) {
        return 'معلم هوشمند ریاضی';
    }

    function isTableSeparatorLine(line) {
        const s = String(line || '').trim().replace(/^\|/, '').replace(/\|$/, '');
        if (!s) return false;
        return /^[\s|:\-–—]+$/.test(s) && /[-–—]/.test(s);
    }

    function isTableRowLine(line) {
        const s = String(line || '').trim();
        return s.includes('|') && !isTableSeparatorLine(s);
    }

    function parseTableCells(line) {
        let s = String(line || '').trim();
        if (s.startsWith('|')) s = s.slice(1);
        if (s.endsWith('|')) s = s.slice(0, -1);
        return s.split('|').map(c => c.trim());
    }

    function formatTableCell(text) {
        const raw = String(text || '').trim();
        if (!raw) return '';
        if (raw.startsWith('**') && raw.endsWith('**')) {
            return `<strong>${escapeHtml(raw.slice(2, -2))}</strong>`;
        }
        return escapeHtml(raw);
    }

    function renderMarkdownTable(rowLines) {
        const rows = rowLines
            .filter(isTableRowLine)
            .map(parseTableCells)
            .filter(cells => cells.length >= 2);
        if (rows.length < 1) return '';

        let header = rows[0];
        let body = rows.slice(1);
        if (body.length && isTableSeparatorLine('|' + body[0].join('|') + '|')) {
            body = body.slice(1);
        }

        const thead = `<thead><tr>${header.map(c => `<th>${formatTableCell(c)}</th>`).join('')}</tr></thead>`;
        const tbody = body.length
            ? `<tbody>${body.map(cells => `<tr>${cells.map(c => `<td>${formatTableCell(c)}</td>`).join('')}</tr>`).join('')}</tbody>`
            : '';
        return `<div class="chat-table-wrap"><table class="chat-md-table">${thead}${tbody}</table></div>`;
    }

    function formatSingleLine(line) {
        if (!line.trim()) return '';
        if (/^#{1,3}\s/.test(line.trim())) {
            const level = line.trim().match(/^(#{1,3})/)[1].length;
            const title = line.trim().replace(/^#{1,3}\s*/, '');
            const tag = level === 1 ? 'h4' : level === 2 ? 'h5' : 'h6';
            return `<${tag} class="chat-md-heading">${escapeHtml(title)}</${tag}>`;
        }
        if (typeof QuizMath !== 'undefined' && QuizMath.formatText) {
            return QuizMath.formatText(line);
        }
        let html = escapeHtml(line);
        html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
        html = html.replace(/`([^`]+)`/g, '<code class="chat-inline-code">$1</code>');
        return html;
    }

    function formatPlainTextBlock(text) {
        const normalized = String(text || '').replace(/\|\|/g, '\n|');
        const lines = normalized.split('\n');
        const parts = [];
        let buf = [];

        function flushBuf() {
            if (!buf.length) return;
            const tableHtml = renderMarkdownTable(buf);
            if (tableHtml) parts.push(tableHtml);
            buf = [];
        }

        for (const line of lines) {
            if (isTableRowLine(line)) {
                buf.push(line);
            } else {
                flushBuf();
                if (line.trim()) {
                    parts.push(formatSingleLine(line));
                } else if (parts.length) {
                    parts.push('<br>');
                }
            }
        }
        flushBuf();
        return parts.join('<br>');
    }

    function getCurrentUserInfo() {
        return typeof getCurrentUser === 'function' ? getCurrentUser() : null;
    }

    function getUserDisplayName() {
        const user = getCurrentUserInfo();
        const name = (user?.fullname || user?.username || '').trim();
        return name || 'شما';
    }

    function renderUserAvatarHtml() {
        const user = getCurrentUserInfo();
        if (user?.avatar) {
            return `<img src="${user.avatar}" alt="" class="chat-msg__avatar-img">`;
        }
        return '<span class="chat-msg__avatar-fallback">👤</span>';
    }

    function renderAssistantAvatarHtml() {
        /* راند ۲۲: آواتار پرندهٔ گرم‌تر برای پیام‌های دستیار */
        return '<span class="chat-msg__avatar-parrot">🦜</span>';
    }

    function getUserId() {
        if (typeof isGuestUser === 'function' && isGuestUser()) return null;
        const user = getCurrentUserInfo();
        return user?.id > 0 ? user.id : null;
    }

    function escapeHtml(text) {
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    const PROOF_MODULES = {
        /* راند ۱۵: هر ماژول فقط برای پایه‌های سرفصل خودش پیشنهاد می‌شود (ایراد داور ۳)
           راند ۲۴: همگام با proofs_enhanced.js — هر ۹ ابزار کلاسیک پایهٔ هشتم‌اند */
        pythagorean: { icon: '📐', title: 'رابطه فیثاغورس', grades: ['8'] },
        pythLab: { icon: '🖐️', title: 'کاوشگری فیثاغورس', grades: ['8'] },
        algebra: { icon: '🔢', title: 'اثبات‌های جبری', grades: ['8'] },
        vectors: { icon: '🧭', title: 'بردار و مختصات', grades: ['8'] },
        circle: { icon: '🔵', title: 'زاویه در دایره', grades: ['8'] },
        geometry: { icon: '🔺', title: 'هم‌نهشتی و تشابه', grades: ['8'] },
        parallel: { icon: '∥', title: 'توازی و تعامد', grades: ['8'] },
        polygonAngles: { icon: '⬡', title: 'زاویه چندضلعی', grades: ['8'] },
        sieve: { icon: '🎲', title: 'غربال اراتستن', grades: ['8'] },
    };

    function chatUserGrade() {
        try {
            const st = (typeof getUserAppState === 'function') ? (getUserAppState() || {}) : {};
            const g = String((st.learning && st.learning.grade) || (st.profile && st.profile.grade) || '');
            return ['7', '8', '9'].includes(g) ? g : '8';
        } catch (_) { return '8'; }
    }

    function stripProofMarkers(text) {
        return String(text || '').replace(/\[\[PROOF:[a-zA-Z]+\]\]/g, '').trim();
    }

    function renderProofOffersHtml(msg) {
        const g = chatUserGrade();
        const offers = (msg?.meta?.proof_offers || []).filter(id => {
            const info = PROOF_MODULES[id];
            return !info || !Array.isArray(info.grades) || info.grades.includes(g);
        });
        if (!offers.length) return '';
        const buttons = offers.map(id => {
            const info = PROOF_MODULES[id] || { icon: '📐', title: id };
            return `<button type="button" class="chat-proof-btn" data-open-proof="${escapeHtml(id)}">
                ${info.icon} مشاهده اثبات: ${escapeHtml(info.title)}
            </button>`;
        }).join('');
        return `<div class="chat-proof-offers">${buttons}</div>`;
    }

    function openProofFromChat(moduleId) {
        const id = String(moduleId || '').trim();
        if (!id) return;
        // Always route through navigateToPage so the proofs page re-initializes
        // with a fresh DOM. Calling window.openProofModule directly would run an
        // old closure bound to detached DOM (page content is replaced on nav),
        // so nothing would appear when clicking from the chat page.
        window.__pendingProofModule = id;
        if (typeof navigateToPage === 'function') {
            navigateToPage('proofs', { force: true });
        } else if (typeof window.openProofModule === 'function') {
            window.openProofModule(id);
        }
    }
    window.openProofFromChat = openProofFromChat;

    function cleanHiddenGuide(s) {
        return String(s || '').replace(/\s*\(راهنمای مخفی برای تو:[\s\S]*?\)\s*/g, '').trim();
    }

    function formatMessageContent(text) {
        if (!text) return '';
        text = stripProofMarkers(text);
        text = cleanHiddenGuide(text);
        /* راند ۱۸: نشان فایل را از متن بردار — چیپ جدا در renderMessageBubble رندر می‌شود */
        text = text.replace(/\n?\[\[FILE:[^\]]*\]\]/g, '').trim();
        text = text.replace(/\[\[(?:NAV|ACTION):[^\]]+\]\]/gi, '');
        const cardHtmlList = [];
        text = text.replace(/\[\[CARD:([^\]|]+)\|([^\]|]+)(?:\|([^\]|:]+):([a-z_-]+))?\]\]/gi, (_, t, b, lbl, pg) => {
            cardHtmlList.push(`<div class="live-ai-card"><div class="live-ai-card__t">${escapeHtml(t.trim())}</div><div class="live-ai-card__b">${escapeHtml(b.trim())}</div>${pg ? `<button type="button" class="live-ai-card__btn" data-chat-nav="${escapeHtml(pg.trim())}">${escapeHtml((lbl || 'باز کردن بخش').trim())}</button>` : ''}</div>`);
            return '';
        }).trim();
        /* راند ۱۴: موتور مشترک مارک‌داون — جدول/بولد/فهرست/تیتر/کد/KaTeX
           با نگه‌داشتن فالبکِ قدیمی برای حالتِ لود‌نشدن اسکریپت */
        if (window.MDRender && typeof window.MDRender.render === 'function') {
            return window.MDRender.render(text) + cardHtmlList.join('');
        }
        const segments = [];
        const fenceRe = /```([\s\S]*?)```/g;
        let last = 0;
        let match;
        while ((match = fenceRe.exec(text)) !== null) {
            if (match.index > last) {
                segments.push({ type: 'text', value: text.slice(last, match.index) });
            }
            segments.push({
                type: 'code',
                value: match[1].replace(/^\w*\n/, '').trim(),
            });
            last = match.index + match[0].length;
        }
        if (last < text.length) {
            segments.push({ type: 'text', value: text.slice(last) });
        }
        if (!segments.length) {
            segments.push({ type: 'text', value: text });
        }

        return segments.map(seg => {
            if (seg.type === 'code') {
                return `<pre class="chat-code-block"><code>${escapeHtml(seg.value)}</code></pre>`;
            }
            return formatPlainTextBlock(seg.value);
        }).join('');
    }

    function findMessage(msgId) {
        const id = Number(msgId);
        return messages.find(m => m.id === id || String(m.id) === String(msgId));
    }

    async function copyMessageText(msgId) {
        const msg = findMessage(msgId);
        if (!msg?.content) return;
        try {
            await navigator.clipboard.writeText(msg.content);
            if (typeof showAppAlert === 'function') {
                showAppAlert('متن پیام در کلیپ‌بورد کپی شد.', 'کپی', 'success');
            }
        } catch {
            if (typeof showAppAlert === 'function') {
                showAppAlert('کپی خودکار ممکن نبود؛ متن را دستی انتخاب کنید.', 'کپی', 'warning');
            }
        }
    }

    async function renameConversation(convId) {
        const userId = getUserId();
        if (!userId) return;
        const conv = conversations.find(c => c.id === convId);
        if (!conv) return;
        const editor = typeof showAppInput === 'function' ? showAppInput : null;
        const next = editor
            ? await editor('عنوان گفتگو را وارد کنید:', conv.title, 'ویرایش عنوان')
            : prompt('عنوان گفتگو:', conv.title);
        if (next === null || next === undefined) return;
        const trimmed = String(next).trim();
        if (!trimmed || trimmed === conv.title) return;
        try {
            const data = await apiFetch(`/api/chat/conversations/${convId}`, {
                method: 'PATCH',
                body: JSON.stringify(chatDeviceBody({ user_id: userId, title: trimmed })),
            });
            const idx = conversations.findIndex(c => c.id === convId);
            if (idx >= 0) conversations[idx] = data.conversation;
            renderConversationList();
            updateEnvConvTitle();
            if (typeof showAppAlert === 'function') {
                showAppAlert('عنوان گفتگو ذخیره شد.', 'ویرایش', 'success');
            }
        } catch (err) {
            if (typeof showAppAlert === 'function') {
                showAppAlert(err.message || 'ویرایش عنوان ناموفق بود', 'خطا', 'error');
            }
        }
    }

    function formatTime(iso) {
        if (!iso) return '';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '';
        const now = new Date();
        const sameDay = d.toDateString() === now.toDateString();
        if (sameDay) {
            return d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' });
        }
        return d.toLocaleDateString('fa-IR', { month: 'short', day: 'numeric' });
    }

    function groupMessagesByDate(msgs) {
        const groups = [];
        let currentLabel = null;
        let bucket = null;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);

        msgs.forEach(msg => {
            const d = new Date(msg.created_at);
            let label = '';
            if (!Number.isNaN(d.getTime())) {
                const day = new Date(d);
                day.setHours(0, 0, 0, 0);
                if (day.getTime() === today.getTime()) label = 'امروز';
                else if (day.getTime() === yesterday.getTime()) label = 'دیروز';
                else {
                    label = d.toLocaleDateString('fa-IR', {
                        weekday: 'long',
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric',
                    });
                }
            }
            if (label !== currentLabel) {
                currentLabel = label;
                bucket = { label, items: [] };
                groups.push(bucket);
            }
            bucket.items.push(msg);
        });
        return groups;
    }

    function updateComposerAvatar() {
        const el = document.getElementById('chat-composer-avatar');
        if (!el) return;
        const user = getCurrentUserInfo();
        if (user?.avatar) {
            el.classList.add('chat-composer__avatar--photo');
            el.innerHTML = `<img src="${user.avatar}" alt="">`;
        } else {
            el.classList.remove('chat-composer__avatar--photo');
            el.innerHTML = '<span>👤</span>';
        }
    }

    function currentDeviceId() {
        return typeof getDeviceId === 'function' ? getDeviceId() : '';
    }

    function chatDeviceQuery() {
        const deviceId = currentDeviceId();
        return deviceId ? `&device_id=${encodeURIComponent(deviceId)}` : '';
    }

    function chatDeviceBody(extra = {}) {
        const deviceId = currentDeviceId();
        return deviceId ? { ...extra, device_id: deviceId } : extra;
    }

    function activeConvStorageKey() {
        const userId = getUserId();
        const deviceId = currentDeviceId();
        return userId ? `chat_active_conv_${userId}_${deviceId}` : '';
    }

    function rememberActiveConversation(convId) {
        const key = activeConvStorageKey();
        if (!key) return;
        try {
            if (convId) sessionStorage.setItem(key, String(convId));
            else sessionStorage.removeItem(key);
        } catch { /* ignore */ }
    }

    function restoreActiveConversationId() {
        const key = activeConvStorageKey();
        if (!key) return null;
        try {
            const raw = sessionStorage.getItem(key);
            const id = parseInt(raw, 10);
            return Number.isFinite(id) && id > 0 ? id : null;
        } catch {
            return null;
        }
    }

    function formatUsageLimits(usage) {
        if (!usage || !usage.daily_max) return '';
        const wh = usage.window_hours || 3;
        const wc = faNum(usage.window_count ?? 0);
        const wm = faNum(usage.window_max ?? 30);
        const dc = faNum(usage.daily_count ?? 0);
        const dm = faNum(usage.daily_max ?? 100);
        return `${faNum(wh)} ساعت گذشته: ${wc} از ${wm} · امروز: ${dc} از ${dm}`;
    }

    function formatRemainingLimits(usage) {
        if (!usage) return '';
        if (usage.unlimited) return 'اعتبار چت: نامحدود ∞ (مدیر)';
        if (!usage.daily_max) return '';
        const wh = usage.window_hours || 3;
        const wr = usage.window_remaining ?? 0;
        const dr = usage.daily_remaining ?? 0;
        // 3: متن ساده و فارسی به‌جای برچسب‌های فنی
        return `${faNum(wr)} چت در ${faNum(wh)} ساعت گذشته باقی‌مانده · امروز ${faNum(dr)} چت`;
    }

    function usagePercent(used, max) {
        if (!max) return 0;
        return Math.min(100, Math.round((used / max) * 100));
    }

    function usageLimitClass(usage) {
        if (!usage || usage.unlimited) return '';
        if (!usage.daily_max) return '';
        const windowRatio = (usage.window_count || 0) / (usage.window_max || 30);
        const dailyRatio = (usage.daily_count || 0) / (usage.daily_max || 100);
        if (windowRatio >= 1 || dailyRatio >= 1) return ' chat-usage-limits--full';
        if (windowRatio >= 0.8 || dailyRatio >= 0.8) return ' chat-usage-limits--warn';
        return '';
    }

    function renderUsageLimits() {
        let el = document.getElementById('chat-usage-limits');
        if (!el) {
            const toolbar = document.querySelector('.chat-main__toolbar');
            if (!toolbar) return;
            el = document.createElement('div');
            el.id = 'chat-usage-limits';
            el.className = 'chat-usage-limits';
            toolbar.appendChild(el);
        }

        if (aiStatus.chat_allowed === false) {
            el.hidden = true;
            const hintEl = document.getElementById('chat-remaining-hint');
            if (hintEl) hintEl.hidden = true;
            return;
        }

        const usage = aiStatus.chat_usage || {};
        if (usage.unlimited) {
            el.hidden = false;
            el.className = 'chat-usage-limits';
            el.innerHTML = `
                <div class="chat-usage-limits__head">محدودیت چت</div>
                <div class="chat-usage-limits__remaining">اعتبار نامحدود ∞ — حساب مدیر</div>`;
            const hintEl = document.getElementById('chat-remaining-hint');
            if (hintEl) {
                hintEl.hidden = false;
                hintEl.textContent = 'اعتبار چت: نامحدود';
                hintEl.className = 'chat-composer__limits';
            }
            return;
        }
        if (!usage.daily_max) {
            el.hidden = true;
            const hintEl = document.getElementById('chat-remaining-hint');
            if (hintEl) hintEl.hidden = true;
            return;
        }

        el.hidden = false;
        el.className = `chat-usage-limits${usageLimitClass(usage)}`;
        const wh = usage.window_hours || 3;
        const wr = usage.window_remaining ?? 0;
        const dr = usage.daily_remaining ?? 0;
        const wm = usage.window_max ?? 30;
        const dm = usage.daily_max ?? 100;
        const wc = usage.window_count ?? 0;
        const dc = usage.daily_count ?? 0;
        const windowPct = usagePercent(wc, wm);
        const dailyPct = usagePercent(dc, dm);
        el.innerHTML = `
            <div class="chat-usage-limits__head">محدودیت چت (این دستگاه)</div>
            <div class="chat-usage-limits__remaining">${escapeHtml(formatRemainingLimits(usage))}</div>
            <div class="chat-usage-limits__bars">
                <div class="chat-usage-bar">
                    <span class="chat-usage-bar__label">${faNum(wh)} ساعت</span>
                    <div class="chat-usage-bar__track"><div class="chat-usage-bar__fill" style="width:${windowPct}%"></div></div>
                    <span class="chat-usage-bar__meta">${faNum(wr)}/${faNum(wm)}</span>
                </div>
                <div class="chat-usage-bar">
                    <span class="chat-usage-bar__label">چت امروز</span>
                    <div class="chat-usage-bar__track"><div class="chat-usage-bar__fill chat-usage-bar__fill--daily" style="width:${dailyPct}%"></div></div>
                    <span class="chat-usage-bar__meta">${faNum(dr)}/${faNum(dm)}</span>
                </div>
            </div>`;

        const hintEl = document.getElementById('chat-remaining-hint');
        if (hintEl) {
            hintEl.hidden = false;
            if (wr === 0 || dr === 0) {
                hintEl.textContent = wr === 0 ? `سقف ${faNum(wh)} ساعت گذشته پر شده` : 'سقف روزانه چت پر شده';
                hintEl.className = 'chat-composer__limits chat-composer__limits--full';
            } else {
                hintEl.textContent = formatRemainingLimits(usage);
                hintEl.className = 'chat-composer__limits';
            }
        }
    }

    function setStatusBanner() {
        const el = document.getElementById('chat-status-banner');
        if (!el) return;

        /* راند ۲۴: امضای وضعیت — اگر هیچ تغییری نبود، بازنویسی DOM نکن (رفع چَرن پولینگ) */
        const sig = JSON.stringify([
            aiStatus.status_known, aiStatus.configured, aiStatus.model, aiStatus.chat_allowed,
            aiStatus.chat_block_reason, aiStatus.chat_usage, aiStatus.image_usage, aiStatus.exam_active,
            window.OfflineSync ? window.OfflineSync.isOnline() : true,
        ]);
        if (el.dataset.statusSig === sig) return;
        el.dataset.statusSig = sig;

        if (aiStatus.exam_active) {
            el.className = 'chat-status-banner chat-status-banner--warn';
            el.innerHTML = `<span class="chat-status-dot"></span> 🔒 آزمون در جریان است؛ اول آزمون را تمام یا خارج شو ` +
                `<button type="button" class="chat-exam-lock-btn" data-exam-lock-back style="min-height:40px">بازگشت به آزمون</button>`;
            el.querySelector('[data-exam-lock-back]')?.addEventListener('click', () => {
                if (typeof window.navigateToPage === 'function') window.navigateToPage('quiz');
            });
            renderUsageLimits();
            updateComposerAccess();
            return;
        }

        if (aiStatus.chat_allowed === false) {
            el.className = 'chat-status-banner chat-status-banner--warn';
            const reason = escapeHtml(aiStatus.chat_block_reason || 'دسترسی شما به چت بات قطع شده است');
            el.innerHTML = `<span class="chat-status-dot"></span> 🚫 ${reason}`;
            renderUsageLimits();
            updateComposerAccess();
            return;
        }

        const usageHint = formatRemainingLimits(aiStatus.chat_usage || {});
        const limitsSuffix = usageHint ? ` · ${usageHint}` : '';
        /* راند ۳۳: چیپ وضعیت — فقط برچسب فارسی، نام لاتین مدل هرگز نمایش داده نمی‌شود */
        const modelChip = aiStatus.model
            ? ` <span class="chat-model-chip" title="پاسخ‌ها توسط معلم هوشمند ریاضی تولید می‌شود">🤖 معلم هوشمند</span>`
            : '';

        if (!aiStatus.status_known) {
            el.className = 'chat-status-banner';
            el.innerHTML = `<span class="chat-status-dot"></span> ⏳ در حال بررسی وضعیت هوش مصنوعی…`;
        } else if (aiStatus.configured) {
            el.className = 'chat-status-banner chat-status-banner--ok';
            el.innerHTML = `<span class="chat-status-dot"></span> ✅ آماده${limitsSuffix}${modelChip}`;
        } else if (window.OfflineSync && !window.OfflineSync.isOnline()) {
            el.className = 'chat-status-banner chat-status-banner--warn';
            el.innerHTML = `<span class="chat-status-dot"></span> 📡 اتصال اینترنت برقرار نیست — چت بات پس از اتصال مجدد فعال می‌شود${limitsSuffix}`;
        } else {
            // بدون کلید: صادقانه بگو فعال نیست، نه «آماده» — و راه جایگزین بده
            el.className = 'chat-status-banner chat-status-banner--warn';
            el.innerHTML = `<span class="chat-status-dot"></span> 🦜 هوش مصنوعی هنوز روی سرور فعال نشده است؛ درس‌ها، آزمون‌ها، مرور و حل‌گر داخلی کامل کار می‌کنند.`;
        }
        renderUsageLimits();
        updateComposerAccess();
    }

    function updateComposerAccess() {
        const blocked = aiStatus.chat_allowed === false || sending;
        const input = document.getElementById('chat-input');
        const sendBtn = document.getElementById('chat-send-btn');
        const attachBtn = document.getElementById('chat-attach-btn');
        const imageBtn = document.getElementById('chat-image-btn');
        const attachInput = document.getElementById('chat-attach-input');
        const waitHint = document.getElementById('chat-waiting-hint');
        if (input) input.disabled = blocked;
        if (sendBtn) sendBtn.disabled = blocked;
        if (attachBtn) attachBtn.disabled = blocked;
        if (imageBtn) {
            const iu = aiStatus.image_usage || {};
            const remaining = iu.unlimited ? null : iu.image_daily_remaining;
            imageBtn.disabled = blocked || aiStatus.exam_active || remaining === 0;
            imageBtn.title = remaining === 0
                ? 'سقف امروز ساخت تصویر تمام شده (روزی ۵ تصویر)؛ فردا دوباره'
                : (remaining === null || remaining === undefined
                    ? 'ساخت شکل آموزشی (روزی ۵ تصویر)'
                    : `ساخت شکل آموزشی — امروز ${faNum(remaining)} تصویر دیگر مانده`);
            imageBtn.setAttribute('aria-label', imageBtn.title);
        }
        if (attachInput && blocked) attachInput.disabled = true;
        else if (attachInput) attachInput.disabled = false;
        if (waitHint) waitHint.hidden = !sending;
    }

    function renderConversationList() {
        const list = document.getElementById('chat-conv-list');
        if (!list) return;

        /* راند ۱۸: فیلتر جست‌وجوی سایدبار */
        const searchEl = document.getElementById('chat-conv-search-input');
        const q = String(searchEl?.value || '').trim().toLowerCase();
        const visible = q
            ? conversations.filter(c => cleanHiddenGuide(c.title || '').toLowerCase().includes(q))
            : conversations;

        if (!visible.length) {
            list.innerHTML = aiStatus.exam_active
                ? `<p class="chat-conv-empty">🔒 آزمون در جریان است؛ اول آزمون را تمام یا خارج شو<br>` +
                  `<button type="button" class="chat-exam-lock-btn" data-exam-lock-back style="min-height:40px;margin-top:8px">بازگشت به آزمون</button></p>`
                : `<p class="chat-conv-empty">${
                    q ? 'گفتگویی با این عنوان پیدا نشد.' : 'هنوز گفتگویی ندارید.<br>«گفتگوی جدید» بزنید.'
                }</p>`;
            list.querySelector('[data-exam-lock-back]')?.addEventListener('click', () => {
                if (typeof window.navigateToPage === 'function') window.navigateToPage('quiz');
            });
            return;
        }

        list.innerHTML = visible.map(c => {
            const safeTitle = cleanHiddenGuide(c.title || 'گفتگوی جدید') || 'گفتگوی جدید';
            const active = c.id === activeConvId ? ' is-active' : '';
            return `
                <button type="button" class="chat-conv-item${active}" data-conv-id="${c.id}">
                    <span class="chat-conv-item__icon">💬</span>
                    <span class="chat-conv-item__body">
                        <span class="chat-conv-item__title">${escapeHtml(safeTitle)}</span>
                        <span class="chat-conv-item__time">${formatTime(c.updated_at)}</span>
                    </span>
                    <span class="chat-conv-item__delete" data-delete-conv="${c.id}" title="حذف" aria-label="حذف گفتگو">×</span>
                    <span class="chat-conv-item__edit" data-edit-conv="${c.id}" title="ویرایش عنوان" aria-label="ویرایش عنوان">✎</span>
                </button>
            `;
        }).join('');
    }

    function scrollMessagesToBottom() {
        const box = document.getElementById('chat-messages');
        if (box) {
            requestAnimationFrame(() => {
                box.scrollTop = box.scrollHeight;
            });
        }
    }

    function renderMessages() {
        const box = document.getElementById('chat-messages');
        const empty = document.getElementById('chat-empty-state');
        const composer = document.getElementById('chat-composer');
        if (!box) return;

        if (!activeConvId) {
            box.innerHTML = '';
            if (empty) empty.hidden = false;
            if (composer) composer.hidden = true;
            return;
        }

        if (empty) empty.hidden = true;
        if (composer) composer.hidden = false;
        updateComposerAvatar();

        if (!messages.length) {
            const firstName = escapeHtml(getUserDisplayName());
            /* راند ۳۳: پیشنهادهای خوش‌آمد پایه‌محور — بر اساس پایهٔ تحصیلی کاربر */
            const gr = String((getCurrentUserInfo?.() || {}).grade || '7').replace(/[^\d]/g, '') || '7';
            const gradeSuggest = {
                '7': [
                    ['📊', 'عملکرد من در آزمون‌ها را تحلیل کن و نقاط ضعفم را بگو', 'تحلیل آزمون‌ها'],
                    ['🧮', 'عددهای صحیح و جمع و تفریق‌شان را با مثال ساده توضیح بده', 'درس عدد صحیح'],
                    ['📐', 'زاویه‌های متناظر و متبادل را با شکل توضیح بده', 'هندسهٔ زوایا'],
                ],
                '8': [
                    ['📊', 'بر اساس سوابق من یک برنامه مطالعه برای این هفته بچین', 'برنامهٔ مطالعهٔ شخصی'],
                    ['🧠', 'معادله 3x + 5 = 20 را مرحله‌به‌مرحله مثل یک معلم با من حل کن', 'حل مرحله‌به‌مرحله'],
                    ['📐', 'قضیه فیثاغورس را با یک مثال عددی ساده توضیح بده', 'قضیهٔ فیثاغورس'],
                ],
                '9': [
                    ['🔥', 'یک سؤال چالشی از تجزیه و عبارت‌های جبری بده و بعد جوابم را بررسی کن', 'تمرین چالشی'],
                    ['📊', 'عملکرد من در آزمون‌ها را تحلیل کن و نقاط ضعفم را بگو', 'تحلیل آزمون‌ها'],
                    ['🧠', 'نابرابری مرتبهٔ اول را با چند مثال قدم‌به‌قدم توضیح بده', 'نامعادله‌ها'],
                ],
            }[gr] || [];
            const commonSuggest = [
                ['📚', 'بر اساس سوابق من یک برنامه مطالعه برای این هفته بچین', 'برنامهٔ مطالعهٔ شخصی'],
                ['📐', 'قضیه فیثاغورس را با یک مثال عددی ساده و شکل ذهنی توضیح بده', 'توضیح قضیهٔ فیثاغورس'],
            ];
            const suggests = gradeSuggest.concat(gradeSuggest.length >= 3 ? [commonSuggest[1]] : commonSuggest);
            box.innerHTML = `
                <div class="chat-welcome">
                    <div class="chat-welcome__orb" aria-hidden="true">🤖</div>
                    <h3>سلام ${firstName}! من معلم ریاضی هوشمندت هستم</h3>
                    <p>هر سؤالی از درس، تمرین یا مفهوم ریاضی داری بپرس — می‌توانی تصویر یا فایل هم بفرستی تا بخوانم 📎</p>
                    <div class="chat-suggestions">
                        ${suggests.map(([icon, text, title]) => `
                            <button type="button" class="chat-suggestion" data-suggest="${escapeHtml(text)}"><span>${icon}</span><span>${escapeHtml(title)}</span></button>
                        `).join('')}
                    </div>
                </div>
            `;
            bindSuggestions();
            return;
        }

        const groups = groupMessagesByDate(messages);
        box.innerHTML = groups.map(g => `
            <div class="chat-date-divider"><span>${escapeHtml(g.label)}</span></div>
            ${g.items.map(m => renderMessageBubble(m)).join('')}
        `).join('');

        /* راند ۱۴: رندر فرمول‌های KaTeX داخل پیام‌ها */
        if (window.MDRender && typeof window.MDRender.tex === 'function') {
            window.MDRender.tex(box);
        }
        box.querySelectorAll('[data-chat-nav]').forEach(btn => {
            btn.addEventListener('click', () => {
                if (typeof window.navigateToPage === 'function') window.navigateToPage(btn.dataset.chatNav);
            });
        });
        box.querySelectorAll('[data-retry-msg]').forEach(btn => {
            btn.addEventListener('click', () => {
                if (sending) return;
                const idx = messages.findIndex(x => String(x.id) === String(btn.dataset.retryMsg));
                const prevUser = [...messages.slice(0, idx < 0 ? messages.length : idx)]
                    .reverse().find(x => x.role === 'user');
                const retryText = (prevUser?.content || '')
                    .replace(/\n?\[\[FILE:[^\]]*\]\]/g, '').trim();
                if (!retryText) return;
                btn.disabled = true;
                const input = document.getElementById('chat-input');
                if (input) input.value = retryText;
                sendCurrentMessage();
            });
        });
        box.querySelectorAll('[data-speak-msg]').forEach(btn => {
            btn.addEventListener('click', () => {
                const m = messages.find(x => String(x.id) === String(btn.dataset.speakMsg));
                if (m && typeof window.speakPersianText === 'function') {
                    window.speakPersianText(cleanHiddenGuide(m.content || ''));
                }
            });
        });
        scrollMessagesToBottom();
    }

    function fileIconFor(name) {
        const ext = String(name || '').split('.').pop().toLowerCase();
        if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg'].includes(ext)) return '🖼️';
        if (ext === 'pdf') return '📕';
        if (['csv', 'tsv'].includes(ext)) return '📑';
        if (['json', 'xml', 'log'].includes(ext)) return '🧾';
        if (['py', 'js', 'html', 'htm', 'css'].includes(ext)) return '💻';
        return '📄';
    }

    function faBytes(n) {
        const v = Number(n || 0);
        if (v >= 1024 * 1024) return faNum((v / 1024 / 1024).toFixed(1)) + ' MB';
        if (v >= 1024) return faNum(Math.round(v / 1024)) + ' KB';
        return faNum(v) + ' B';
    }

    function fileChipHtml(name, size) {
        return `<span class="chat-file-chip">
            <span class="chat-file-chip__icon">${fileIconFor(name)}</span>
            <span class="chat-file-chip__name">${escapeHtml(name || 'فایل')}</span>
            ${size !== undefined && size !== null ? `<span class="chat-file-chip__size">${faBytes(size)}</span>` : ''}
        </span>`;
    }

    function renderMessageBubble(msg) {
        const isUser = msg.role === 'user';
        const isError = !isUser && (msg.meta?.is_error || msg.is_error);
        const cls = isUser
            ? 'chat-msg chat-msg--user'
            : `chat-msg chat-msg--assistant${isError ? ' chat-msg--error' : ''}`;
        const avatarHtml = isUser ? renderUserAvatarHtml() : renderAssistantAvatarHtml();
        const avatarCls = isUser && getCurrentUserInfo()?.avatar ? ' chat-msg__avatar--photo' : '';
        const name = isUser ? escapeHtml(getUserDisplayName()) : 'دستیار ریاضی';
        const modelName = !isUser && !isError
            ? (msg.ai_model || '')
            : '';
        /* راند ۱۸: پیوست — تصویر (data-url) یا فایل متنی (نشان [[FILE:...]] یا آبجکت) */
        const markerMatch = isUser ? String(msg.content || '').match(/\[\[FILE:([^\]]+)\]\]/) : null;
        const attachSrc = (typeof msg.attachment === 'string' && msg.attachment) || '';
        const imageErrorHtml = (!isUser && msg.meta?.image_error?.message)
            ? `<div class="chat-image-error" role="alert" style="margin-top:8px;padding:8px 10px;border-radius:10px;background:rgba(245,158,11,.14)">${msg.meta.image_error.kind === 'quota' ? '🎨' : '⚠️'} ${escapeHtml(msg.meta.image_error.message)}</div>`
            : '';
        let attachHtml = '';
        if (attachSrc) {
            const generated = !isUser && (msg.meta?.generated_image_stored || msg.meta?.image_model);
            attachHtml = `<img class="chat-msg__attachment" src="${attachSrc}" alt="${generated ? 'شکل آموزشی ساخته‌شده' : 'پیوست'}">`
                + (generated ? `<div><a href="${attachSrc}" download="math-figure.png">⬇️ ذخیرهٔ شکل</a></div>` : '');
        } else if (msg.attachment && typeof msg.attachment === 'object' && msg.attachment.kind === 'file') {
            attachHtml = fileChipHtml(msg.attachment.name, msg.attachment.size);
        } else if (markerMatch) {
            attachHtml = fileChipHtml(markerMatch[1]);
        }
        const contentHtml = (msg.content && msg.content !== '📷 تصویر' && String(msg.content).replace(/\n?\[\[FILE:[^\]]*\]\]/g, '').trim())
            ? `<div class="chat-msg__content user-select-text">${formatMessageContent(msg.content)}</div>${renderProofOffersHtml(msg)}`
            : renderProofOffersHtml(msg);
        const modelFooter = modelName
            ? `<footer class="chat-msg__model">${modelLabelHtml(modelName)}</footer>`
            : '';
        return `
            <article class="${cls}" data-msg-id="${msg.id}">
                <div class="chat-msg__avatar${avatarCls}" aria-hidden="true">${avatarHtml}</div>
                <div class="chat-msg__bubble">
                    <header class="chat-msg__meta">
                        <span class="chat-msg__name">${name}</span>
                        <div class="chat-msg__meta-end">
                            <time class="chat-msg__time">${formatTime(msg.created_at)}</time>
                            <div class="chat-msg__actions">
                                ${!isUser && !isError ? `<button type="button" class="chat-msg__action" data-speak-msg="${msg.id}" title="خواندن صوتی" aria-label="خواندن صوتی">🔊</button>` : ''}
                                <button type="button" class="chat-msg__action" data-copy-msg="${msg.id}" title="کپی متن" aria-label="کپی متن">📋</button>
                            </div>
                        </div>
                    </header>
                    ${attachHtml}
                    ${imageErrorHtml}
                    ${contentHtml}
                    ${isError ? '<div class="chat-msg__retry"><button type="button" class="chat-retry-btn" data-retry-msg="' + msg.id + '">🔄 دوباره تلاش کن</button></div>' : ''}
                    ${modelFooter}
                </div>
            </article>
        `;
    }

    function renderTypingIndicator({ imagePending = false, imageGenerating = false } = {}) {
        const box = document.getElementById('chat-messages');
        if (!box) return;
        const label = imageGenerating
            ? '🎨 در حال کشیدن شکل… چند لحظه صبر کن'
            : imagePending
            ? 'در حال خواندن و بررسی تصویر پیوست… لطفاً صبر کنید'
            : 'در حال پردازش… تا دریافت پاسخ نمی‌توانید پیام بفرستید';
        const el = document.createElement('article');
        el.className = 'chat-msg chat-msg--assistant chat-msg--typing';
        el.id = 'chat-typing-indicator';
        el.innerHTML = `
            <div class="chat-msg__avatar" aria-hidden="true">${renderAssistantAvatarHtml()}</div>
            <div class="chat-msg__bubble chat-msg__bubble--typing">
                <span class="chat-typing-dots"><span></span><span></span><span></span></span>
                <span class="chat-typing-label">${label}</span>
                ${aiStatus.model
                    ? `<span class="chat-msg__model chat-msg__model--typing">${modelLabelHtml(aiStatus.model)}</span>`
                    : ''}
            </div>
        `;
        box.appendChild(el);
        scrollMessagesToBottom();
    }

    function removeTypingIndicator() {
        document.getElementById('chat-typing-indicator')?.remove();
    }

    function bindSuggestions() {
        document.querySelectorAll('.chat-suggestion').forEach(btn => {
            btn.addEventListener('click', () => {
                if (sending) return;
                const input = document.getElementById('chat-input');
                if (input) {
                    input.value = btn.dataset.suggest || '';
                    input.focus();
                }
            });
        });
    }

    async function apiFetch(url, options = {}) {
        if (typeof waitForAppReady === 'function') {
            const ready = await waitForAppReady();
            if (!ready) throw new Error('سرور هنوز آماده نیست. چند لحظه صبر کنید.');
        }
        let res;
        try {
            res = await fetch(url, {
                headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
                ...options,
            });
        } catch {
            throw new Error('سرور در دسترس نیست. برنامه را ببندید و دوباره باز کنید.');
        }
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.success === false) {
            const err = new Error(data.exam_locked
                ? 'آزمون در جریان است؛ اول آزمون را تمام یا خارج شو'
                : (data.error || 'خطا در ارتباط با سرور'));
            err.status = res.status;
            err.exam_locked = !!data.exam_locked;
            throw err;
        }
        return data;
    }

    function applyOfflineChatBlock() {
        if (window.OfflineSync && !window.OfflineSync.isOnline()) {
            aiStatus.chat_allowed = false;
            aiStatus.chat_block_reason = 'اتصال اینترنت برقرار نیست';
            aiStatus.offline_mode = true;
        } else {
            aiStatus.offline_mode = false;
        }
    }

    async function loadStatus() {
        const userId = getUserId();
        if (!userId) {
            aiStatus = { configured: false, model: '', chat_allowed: true, chat_usage: {} };
            setStatusBanner();
            return;
        }
        try {
            if (typeof waitForAppReady === 'function') {
                await waitForAppReady();
            }
            const res = await fetch(`/api/chat/status?user_id=${userId}${chatDeviceQuery()}`, { cache: 'no-store' });
            const data = await res.json().catch(() => ({}));
            if (res.status === 403 && data.access_blocked) {
                if (typeof window.kickBlockedUser === 'function') {
                    window.kickBlockedUser(data.error || 'دسترسی قطع شد');
                }
                return;
            }
            if (!res.ok || data.success === false) {
                throw new Error(data.error || 'خطا در بارگذاری وضعیت چت');
            }
            aiStatus = {
                status_known: true,
                configured: !!data.configured,
                model: data.model || '',
                chat_allowed: data.chat_allowed !== false,
                chat_block_reason: data.chat_block_reason || '',
                chat_usage: data.chat_usage || {},
                image_usage: data.image_usage || {},
                exam_active: !!data.exam_active,
            };
            applyOfflineChatBlock();
            setStatusBanner();
            if (typeof window.checkUserAccess === 'function') {
                window.checkUserAccess();
            }
        } catch {
            /* keep previous aiStatus; only refresh banner if we have data */
            if (aiStatus.chat_usage) setStatusBanner();
        }
    }

    function startStatusPolling() {
        if (statusPollTimer) return;
        loadStatus();
        statusPollTimer = setInterval(() => {
            if (document.hidden) return;
            loadStatus();
        }, 2000);
        if (!window._chatVisibilityBound) {
            window._chatVisibilityBound = true;
            document.addEventListener('visibilitychange', () => {
                if (!document.hidden) loadStatus();
            });
            window.addEventListener('online', () => loadStatus());
            window.addEventListener('offline', () => {
                applyOfflineChatBlock();
                setStatusBanner();
            });
        }
    }

    function stopStatusPolling() {
        if (statusPollTimer) {
            clearInterval(statusPollTimer);
            statusPollTimer = null;
        }
    }

    async function loadConversations() {
        const userId = getUserId();
        if (!userId) return;

        let lastError;
        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                const data = await apiFetch(
                    `/api/chat/conversations?user_id=${userId}${chatDeviceQuery()}`,
                    { cache: 'no-store' }
                );
                conversations = Array.isArray(data.conversations)
                    ? data.conversations
                    : [];
                renderConversationList();
                return;
            } catch (error) {
                lastError = error;
                await new Promise(resolve =>
                    setTimeout(resolve, 400 * (attempt + 1))
                );
            }
        }

        if (conversations.length) renderConversationList();
        throw lastError || new Error('بارگذاری تاریخچه ناموفق بود');
    }

    async function openConversation(convId) {
        const userId = getUserId();
        if (!userId) return;
        activeConvId = convId;
        rememberActiveConversation(convId);
        renderConversationList();
        updateEnvConvTitle();
        const data = await apiFetch(
            `/api/chat/conversations/${convId}/messages?user_id=${userId}${chatDeviceQuery()}`
        );
        messages = data.messages || [];
        renderMessages();
    }

    /* راند ۳۴: عنوان گفتگوی فعال در هدر یکپارچهٔ محیط چت */
    function updateEnvConvTitle() {
        const el = document.getElementById('chat-env-conv-title');
        if (!el) return;
        const conv = conversations.find(c => c.id === activeConvId);
        el.textContent = (conv && conv.title) ? conv.title : 'گفتگوی جدید';
    }

    async function startNewConversation() {
        const userId = getUserId();
        if (!userId) return;
        const data = await apiFetch('/api/chat/conversations', {
            method: 'POST',
            body: JSON.stringify(chatDeviceBody({ user_id: userId })),
        });
        conversations.unshift(data.conversation);
        await openConversation(data.conversation.id);
    }

    async function deleteConversation(convId, e) {
        if (e) e.stopPropagation();
        const userId = getUserId();
        if (!userId) return;
        const confirmed = typeof showAppConfirm === 'function'
            ? await showAppConfirm('این گفتگو و تمام پیام‌هایش حذف شود؟', 'حذف گفتگو')
            : confirm('این گفتگو و تمام پیام‌هایش حذف شود؟');
        if (!confirmed) return;
        await apiFetch(`/api/chat/conversations/${convId}?user_id=${userId}${chatDeviceQuery()}`, {
            method: 'DELETE',
        });
        conversations = conversations.filter(c => c.id !== convId);
        if (activeConvId === convId) {
            activeConvId = null;
            messages = [];
            rememberActiveConversation(null);
            try {
                const key = activeConvStorageKey();
                if (key) sessionStorage.removeItem(key);
            } catch { /* ignore */ }
            if (conversations.length) {
                await openConversation(conversations[0].id);
            } else {
                renderMessages();
            }
        }
        renderConversationList();
        updateEnvConvTitle();
    }

    async function sendCurrentMessage({ imageRequest = false } = {}) {
        if (sending) return;
        const input = document.getElementById('chat-input');
        const text = (input?.value || '').trim();
        const attachment = imageRequest ? null : pendingAttachment;
        const hasFile = !!(attachment && (attachment.kind === 'file' ? attachment.text : attachment.data));
        if (!text && !hasFile && !imageRequest) return;

        const userId = getUserId();
        if (!userId) return;

        /* راند ۱۲: حین آزمون چت «ساختاری» باز است — به‌جای بستنِ کامل،
           پرچم exam_mode به سرور می‌رود و AI فقط راهنمایی ساختاری می‌دهد */
        const examMode = document.body.dataset.examActive === '1';

        if (aiStatus.chat_allowed === false) {
            if (typeof showAppAlert === 'function') {
                showAppAlert(aiStatus.chat_block_reason || 'دسترسی چت بات قطع شده است', 'غیرفعال', 'warning');
            }
            return;
        }

        if (window.OfflineSync && !window.OfflineSync.isOnline()) {
            if (typeof showAppAlert === 'function') {
                showAppAlert('اتصال اینترنت برقرار نیست.', 'آفلاین', 'warning');
            }
            return;
        }

        if (!activeConvId) {
            await startNewConversation();
        }

        sending = true;
        updateComposerAccess();

        const isImageAtt = !!(attachment && attachment.kind === 'image');
        const isFileAtt = !!(attachment && attachment.kind === 'file');
        const optimistic = {
            id: `tmp-${Date.now()}`,
            role: 'user',
            content: isFileAtt
                ? (text || '') + `\n[[FILE:${attachment.name}]]`
                : (text || (imageRequest ? '🎨 ساخت شکل' : '📷 تصویر')),
            attachment: isImageAtt ? attachment.data : (isFileAtt ? { kind: 'file', name: attachment.name, size: attachment.size } : null),
            created_at: new Date().toISOString(),
        };
        messages.push(optimistic);
        if (input) input.value = '';
        clearAttachmentPreview();
        renderMessages();
        renderTypingIndicator({ imagePending: isImageAtt, imageGenerating: imageRequest });

        try {
            const body = chatDeviceBody({ user_id: userId, content: text });
            /* راند ۱۱: موقعیت کاربر + محتوای واقعی صفحه — از سرویس مشترک طوطی
               (mascot.js → window.PageContext) تا هوش مصنوعی بتواند متنِ همان
               صفحه‌ای که کاربر در آن است را «بخواند» و بر اساسش جواب بدهد */
            try {
                let pageCtx = '';
                if (window.PageContext && typeof window.PageContext.describe === 'function') {
                    pageCtx = window.PageContext.describe() || '';
                }
                if (!pageCtx) {
                    const rev = window.__quizReviewContext;
                    pageCtx = 'کاربر الان در بخش «چت بات» برنامه است';
                    if (rev && rev.total) {
                        pageCtx += ' — تازه آزمونش تمام شده (نمره ' + rev.percent + '٪ از ' + rev.total + ' سوال)';
                    }
                }
                body.page_context = pageCtx;
            } catch (_) { }
            /* راند ۱۲: حالت آزمون — فقط سوال ساختاری؛ سوال درسی سرور رد می‌کند */
            if (examMode) body.exam_mode = true;
            if (imageRequest) body.image_request = true;
            if (isImageAtt) body.attachment = attachment.data;
            if (isFileAtt) {
                body.file_name = attachment.name;
                body.file_text = attachment.text;
            }
            const data = await apiFetch(
                `/api/chat/conversations/${activeConvId}/messages`,
                {
                    method: 'POST',
                    body: JSON.stringify(body),
                }
            );

            messages = messages.filter(m => m.id !== optimistic.id);
            const assistantMsg = {
                ...data.assistant_message,
                is_error: Boolean(data.ai_error),
                ai_model: data.ai_error ? '' : (data.ai_model || ''),
                meta: {
                    ...(data.assistant_message?.meta || {}),
                    ...(data.ai_error ? { is_error: true, error_type: data.ai_error } : {}),
                },
            };
            messages.push(data.user_message, assistantMsg);
            if (data.image_usage) aiStatus.image_usage = data.image_usage;
            if (data.image_error && typeof showAppAlert === 'function') {
                showAppAlert(data.image_error.message || 'ساخت تصویر ناموفق بود',
                    data.image_error.kind === 'quota' ? 'سقف امروز تمام شد' : 'ساخت تصویر',
                    'warning');
            }
            if (!data.ai_error && typeof window.runAppAiTags === 'function') {
                try { window.runAppAiTags(assistantMsg.content || ''); } catch (_) {}
            }
            if (data.ai_model && !data.ai_error) {
                aiStatus.model = data.ai_model;
                setStatusBanner();
            }

            const idx = conversations.findIndex(c => c.id === activeConvId);
            if (idx >= 0) {
                conversations[idx] = data.conversation;
                conversations.sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
            }
            renderConversationList();

            if (typeof logActivity === 'function') {
                logActivity({
                    type: 'game',
                    title: 'چت بات — پیام جدید',
                    meta: { conversationId: activeConvId },
                });
            }
            await loadStatus();
        } catch (err) {
            messages = messages.filter(m => m.id !== optimistic.id);
            const inputEl0 = document.getElementById('chat-input');
            if (inputEl0 && !inputEl0.value && text) inputEl0.value = text;
            if (err && err.exam_locked && typeof window.showExamLockNotice === 'function') {
                window.showExamLockNotice();
            } else if (typeof showAppAlert === 'function') {
                showAppAlert(err.message || 'ارسال پیام ناموفق بود', 'خطا', 'error');
            }
            await loadStatus();
        } finally {
            removeTypingIndicator();
            sending = false;
            updateComposerAccess();
            const inputEl = document.getElementById('chat-input');
            if (inputEl && !inputEl.disabled) inputEl.focus();
            renderMessages();
        }
    }

    function showGuestBlock() {
        const guest = document.getElementById('chat-guest-block');
        const layout = document.getElementById('chat-layout');
        if (guest) guest.hidden = false;
        if (layout) layout.hidden = true;
    }

    function showChatLayout() {
        const guest = document.getElementById('chat-guest-block');
        const layout = document.getElementById('chat-layout');
        if (guest) guest.hidden = true;
        if (layout) layout.hidden = false;
    }

    function isChatFullscreen() {
        return document.body.classList.contains('chat-immersive');
    }

    function setChatFullscreen(active) {
        const layout = document.getElementById('chat-layout');
        const btn = document.getElementById('chat-fullscreen-btn');
        if (!layout) return;

        layout.classList.toggle('chat-layout--fullscreen', active);
        document.body.classList.toggle('chat-immersive', active);
        document.body.style.overflow = active ? 'hidden' : '';

        if (btn) {
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
            btn.title = active ? 'خروج از تمام‌صفحه' : 'تمام‌صفحه';
            btn.setAttribute('aria-label', btn.title);
            btn.textContent = active ? '✖' : '⛶';
        }
    }

    function toggleChatFullscreen() {
        setChatFullscreen(!isChatFullscreen());
    }

    function exitChatFullscreen() {
        if (isChatFullscreen()) setChatFullscreen(false);
    }

    window.exitChatFullscreen = exitChatFullscreen;

    function clearAttachmentPreview() {
        pendingAttachment = null;
        const fileInput = document.getElementById('chat-attach-input');
        if (fileInput) fileInput.value = '';
        renderAttachPreview();
    }

    function readFileAsDataUrl(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error('خواندن تصویر ناموفق بود.'));
            reader.readAsDataURL(file);
        });
    }

    function loadImageDataUrl(dataUrl) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('پردازش تصویر ناموفق بود.'));
            img.src = dataUrl;
        });
    }

    function canvasToJpeg(canvas, quality) {
        return canvas.toDataURL('image/jpeg', quality);
    }

    async function normalizeChatImage(file) {
        const original = await readFileAsDataUrl(file);
        try {
            const img = await loadImageDataUrl(original);
            const width = img.naturalWidth || img.width;
            const height = img.naturalHeight || img.height;
            if (!width || !height) return original;

            let scale = Math.min(1, CHAT_IMAGE_MAX_EDGE / Math.max(width, height));
            let best = original;
            for (const maxQuality of [0.92, 0.86, 0.8, 0.74]) {
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(width * scale));
                canvas.height = Math.max(1, Math.round(height * scale));
                const ctx = canvas.getContext('2d', { alpha: false });
                if (!ctx) return best;
                ctx.fillStyle = '#fff';
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                best = canvasToJpeg(canvas, maxQuality);
                if (best.length <= CHAT_IMAGE_TARGET_BYTES) return best;
                scale *= 0.85;
            }
            return best;
        } catch {
            return original;
        }
    }

    /* راند ۱۸: رندر پیش‌نمایش پیوست (تصویر یا چیپ فایل) */
    function renderAttachPreview() {
        const preview = document.getElementById('chat-attach-preview');
        if (!preview) return;
        if (!pendingAttachment) {
            preview.hidden = true;
            preview.innerHTML = '';
            return;
        }
        preview.hidden = false;
        if (pendingAttachment.kind === 'image') {
            preview.innerHTML = `
                <img src="${pendingAttachment.data}" alt="پیش‌نمایش">
                <button type="button" class="chat-attach-preview__remove" id="chat-attach-clear">×</button>`;
        } else {
            preview.innerHTML = `
                ${fileChipHtml(pendingAttachment.name, pendingAttachment.size)}
                <button type="button" class="chat-attach-preview__remove" id="chat-attach-clear">×</button>`;
        }
        document.getElementById('chat-attach-clear')?.addEventListener('click', clearAttachmentPreview);
    }

    function isChatTextFile(file) {
        const name = String(file.name || '').toLowerCase();
        const ext = name.split('.').pop();
        if (CHAT_TEXT_EXTENSIONS.includes(ext)) return true;
        const t = String(file.type || '').toLowerCase();
        return t.startsWith('text/') || t === 'application/json' || t === 'image/svg+xml';
    }

    function readChatAttachment(file) {
        return new Promise((resolve, reject) => {
            if (!file) {
                resolve(null);
                return;
            }
            /* راند ۱۸: تصویر → مسیر vision */
            if (file.type.startsWith('image/')) {
                normalizeChatImage(file).then(data => {
                    resolve({ kind: 'image', data, name: file.name || 'image', size: file.size || 0 });
                }).catch(() => {
                    reject(new Error('خواندن تصویر ناموفق بود.'));
                });
                return;
            }
            /* راند ۱۸: فایل متنی → متن به AI داده می‌شود */
            if (isChatTextFile(file)) {
                if (file.size > 2 * 1024 * 1024) {
                    reject(new Error('حجم فایل متنی باید کمتر از ۲ مگابایت باشد.'));
                    return;
                }
                const reader = new FileReader();
                reader.onload = () => {
                    let txt = String(reader.result || '');
                    if (txt.length > CHAT_FILE_MAX_TEXT) {
                        txt = txt.slice(0, CHAT_FILE_MAX_TEXT) + '\n… (ادامهٔ فایل برای صرفه‌جویی حذف شد)';
                    }
                    resolve({ kind: 'file', name: file.name || 'فایل', text: txt, size: file.size || 0 });
                };
                reader.onerror = () => reject(new Error('خواندن فایل ناموفق بود.'));
                reader.readAsText(file, 'utf-8');
                return;
            }
            reject(new Error('فقط تصویر یا فایل متنی (txt، md، csv، json، py و…) مجاز است.'));
        });
    }

    function bindEvents() {
        const root = document.getElementById('game-section');
        if (!root || root.dataset.chatBound === '1') return;
        root.dataset.chatBound = '1';

        root.addEventListener('click', e => {
            if (e.target.closest('#chat-hero-new')) {
                e.preventDefault();
                startNewConversation().catch(err => {
                    if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
                });
                return;
            }
            if (e.target.closest('#chat-new-btn')) {
                e.preventDefault();
                startNewConversation().catch(err => {
                    if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
                });
                return;
            }
            if (e.target.closest('#chat-fullscreen-btn')) {
                e.preventDefault();
                toggleChatFullscreen();
                return;
            }
            if (e.target.closest('#chat-sidebar-toggle')) {
                e.preventDefault();
                document.getElementById('chat-layout')?.classList.toggle('chat-layout--sidebar-open');
                return;
            }
            if (e.target.closest('#chat-send-btn')) {
                e.preventDefault();
                sendCurrentMessage();
                return;
            }
            if (e.target.closest('#chat-image-btn')) {
                e.preventDefault();
                if (sending) return;
                const iu = aiStatus.image_usage || {};
                if (!iu.unlimited && iu.image_daily_remaining === 0) {
                    if (typeof showAppAlert === 'function') {
                        showAppAlert('سقف امروز ساخت تصویر برای این دستگاه تمام شده است (روزی ۵ تصویر). فردا دوباره می‌توانم شکل بکشم. 🦜', 'سقف امروز تمام شد', 'warning');
                    }
                    return;
                }
                (async () => {
                    const input = document.getElementById('chat-input');
                    if (input && !input.value.trim() && typeof showAppPrompt === 'function') {
                        const topic = await showAppPrompt(
                            'چه شکلی بکشم؟ مثلاً: مثلث قائم‌الزاویه و قضیهٔ فیثاغورس',
                            '', '🎨 ساخت شکل آموزشی');
                        if (!topic || !String(topic).trim()) return;
                        input.value = String(topic).trim();
                    }
                    sendCurrentMessage({ imageRequest: true });
                })();
                return;
            }
            const del = e.target.closest('[data-delete-conv]');
            if (del) {
                deleteConversation(parseInt(del.dataset.deleteConv, 10), e).catch(err => {
                    if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
                });
                return;
            }
            const editConv = e.target.closest('[data-edit-conv]');
            if (editConv) {
                e.preventDefault();
                e.stopPropagation();
                renameConversation(parseInt(editConv.dataset.editConv, 10)).catch(err => {
                    if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
                });
                return;
            }
            const copyBtn = e.target.closest('[data-copy-msg]');
            if (copyBtn) {
                e.preventDefault();
                copyMessageText(copyBtn.dataset.copyMsg);
                return;
            }
            const proofBtn = e.target.closest('[data-open-proof]');
            if (proofBtn) {
                e.preventDefault();
                openProofFromChat(proofBtn.dataset.openProof);
                return;
            }
            const item = e.target.closest('[data-conv-id]');
            if (item) {
                openConversation(parseInt(item.dataset.convId, 10)).catch(err => {
                    if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
                });
            }
        });

        const attachBtn = document.getElementById('chat-attach-btn');
        const attachInput = document.getElementById('chat-attach-input');
        attachBtn?.addEventListener('click', e => {
            e.preventDefault();
            if (sending) return;
            attachInput?.click();
        });
        attachInput?.addEventListener('change', async () => {
            if (sending) return;
            const file = attachInput.files?.[0];
            if (!file) return;
            try {
                pendingAttachment = await readChatAttachment(file);
                renderAttachPreview();
            } catch (err) {
                attachInput.value = '';
                if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
            }
        });

        /* راند ۱۸: کشیدن و رهاکردن فایل روی کامپوزر */
        const composerEl = document.getElementById('chat-composer');
        if (composerEl && !composerEl.dataset.dragBound) {
            composerEl.dataset.dragBound = '1';
            ['dragenter', 'dragover'].forEach(ev => composerEl.addEventListener(ev, e => {
                e.preventDefault();
                composerEl.classList.add('cp-dragover');
            }));
            ['dragleave', 'drop'].forEach(ev => composerEl.addEventListener(ev, e => {
                e.preventDefault();
                composerEl.classList.remove('cp-dragover');
            }));
            composerEl.addEventListener('drop', async e => {
                if (sending) return;
                const file = e.dataTransfer?.files?.[0];
                if (!file) return;
                try {
                    pendingAttachment = await readChatAttachment(file);
                    renderAttachPreview();
                } catch (err) {
                    if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
                }
            });
        }

        /* راند ۱۸: چسباندن تصویر از کلیپ‌بورد + جست‌وجوی گفتگوها */
        const searchInput = document.getElementById('chat-conv-search-input');
        if (searchInput && !searchInput.dataset.searchBound) {
            searchInput.dataset.searchBound = '1';
            searchInput.addEventListener('input', () => renderConversationList());
        }

        const input = document.getElementById('chat-input');
        if (input && !input.dataset.pasteBound) {
            input.dataset.pasteBound = '1';
            input.addEventListener('paste', async e => {
                if (sending) return;
                const items = e.clipboardData?.items || [];
                for (const it of items) {
                    if (it.type && it.type.startsWith('image/')) {
                        const file = it.getAsFile();
                        if (!file) continue;
                        e.preventDefault();
                        try {
                            pendingAttachment = await readChatAttachment(file);
                            renderAttachPreview();
                        } catch (err) {
                            if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
                        }
                        return;
                    }
                }
            });
        }

        if (input && !input.dataset.chatBound) {
            input.dataset.chatBound = '1';
            input.addEventListener('keydown', e => {
                if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (sending) return;
                    sendCurrentMessage();
                }
            });
            input.addEventListener('input', () => {
                input.style.height = 'auto';
                input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
            });
        }

        if (!window._chatFsEscBound) {
            window._chatFsEscBound = true;
            document.addEventListener('keydown', e => {
                if (typeof shouldIgnoreAppShortcut === 'function' && shouldIgnoreAppShortcut(e)) return;
                if (e.key === 'Escape' && isChatFullscreen()) {
                    e.stopImmediatePropagation();
                    exitChatFullscreen();
                }
            }, true);
        }
    }

    async function refreshChatPanel() {
        if (!getUserId()) {
            stopStatusPolling();
            showGuestBlock();
            return;
        }

        showChatLayout();
        updateComposerAvatar();
        startStatusPolling();
        await loadStatus();
        await loadConversations();

        const savedConvId = restoreActiveConversationId();
        const preferredId = (activeConvId && conversations.some(c => c.id === activeConvId))
            ? activeConvId
            : (savedConvId && conversations.some(c => c.id === savedConvId))
                ? savedConvId
                : null;

        if (preferredId) {
            await openConversation(preferredId);
        } else if (conversations.length) {
            await openConversation(conversations[0].id);
        } else {
            activeConvId = null;
            messages = [];
            renderConversationList();
            renderMessages();
            updateEnvConvTitle();
        }
    }

    async function initChatbotPanel() {
        /* گارد ضد init تکراری: ورود دوباره به صفحهٔ چت نبایست رویدادها را دوباره
           ببندد (چیپ‌های پیشنهاد دو بار fire می‌شدند) */
        if (initialized) return;
        bindEvents();

        try {
            await refreshChatPanel();
        } catch (err) {
            if (typeof showAppAlert === 'function') {
                showAppAlert(err.message || 'بارگذاری چت ناموفق بود', 'خطا', 'error');
            }
        }

        initialized = true;
    }

    function refreshChatbotAvatars() {
        updateComposerAvatar();
        if (activeConvId) renderMessages();
    }

    window.initChatbotPanel = initChatbotPanel;
    window.refreshChatbotAvatars = refreshChatbotAvatars;
    window.stopChatStatusPolling = stopStatusPolling;
})();
