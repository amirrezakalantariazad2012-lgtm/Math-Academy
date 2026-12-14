/* ═══════════════════════════════════════════════════════════════
   راند ۲۱ — پیشنهادهای اختصاصی «حالت معلم» با هوش مصنوعی
   مشترک بین سه پنل: حل‌گر (smart_solver) / مسیر یادگیری (learn) / اثبات‌ها
   سرور: /api/teacher/suggest (بر اساس سطح واقعی کاربر) — فالبک: بی‌صدا
   ═══════════════════════════════════════════════════════════════ */
(() => {
    'use strict';

    const esc = (s) => String(s ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    async function load(container, page, topic) {
        if (!container) return;
        let curUser = null;
        try { curUser = JSON.parse(sessionStorage.getItem('user') || 'null'); } catch { curUser = null; }
        if (!curUser || !curUser.id || curUser.id <= 0 || curUser.is_guest) {
            container.innerHTML = '';
            return;
        }
        container.innerHTML = '<div class="ai-suggest__loading"><span class="ai-suggest__spin"></span>✨ معلم دارد پیشنهادهایش را برای سطح تو آماده می‌کند…</div>';
        try {
            const q = 'page=' + encodeURIComponent(page || 'solver') +
                (topic ? '&topic=' + encodeURIComponent(topic) : '');
            const res = await fetch('/api/teacher/suggest?' + q, { credentials: 'same-origin' });
            const data = await res.json().catch(() => null);
            const items = (data && data.success && Array.isArray(data.suggestions)) ? data.suggestions : [];
            if (!items.length) { container.innerHTML = ''; return; }
            const isAi = data.source === 'ai';
            const badge = isAi
                ? '✨ پیشنهاد اختصاصی هوش مصنوعی'
                : '💡 پیشنهاد معلم';
            container.innerHTML = `
                <div class="ai-suggest__head">
                    <span class="ai-suggest__badge${isAi ? ' ai-suggest__badge--ai' : ''}">${badge}</span>
                    ${isAi ? '<small class="ai-suggest__hint">بر اساس سطح فعلی خودت</small>' : ''}
                </div>
                <div class="ai-suggest__grid">
                    ${items.map((it) => `
                        <div class="ai-suggest__card">
                            <span class="ai-suggest__icon">${esc(it.icon)}</span>
                            <div class="ai-suggest__copy">
                                <b>${esc(it.title)}</b>
                                <small>${esc(it.body)}</small>
                            </div>
                        </div>`).join('')}
                </div>`;
        } catch (_) {
            container.innerHTML = '';
        }
    }

    window.TeacherAI = { load };
})();
