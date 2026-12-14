/* ═══════════════ راند ۴۶ — کارت «المپیاد» در پنل مدیریت ═══════════════
 * بدون دست‌زدن به admin.js: وقتی ادمین صفحهٔ پنل مدیریت را باز می‌کند،
 * یک کارت کوچک به #adm-root (محتوای پنل که admin.js می‌سازد) تزریق می‌شود:
 *   • کلید روشن/خاموش (POST /api/admin/olympiad/toggle)
 *   • ویرایش هفته‌ها با JSON textarea (POST /api/admin/olympiad/weeks)
 * الگوی init همان quiz_history.js: retry + MutationObserver.
 */
(function () {
    'use strict';

    const CARD_ID = 'oly-admin-card';

    /* ── ابزار ── */
    const esc = (t) => String(t == null ? '' : t)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    function faNum(n) {
        try { return new Intl.NumberFormat('fa-IR').format(Number(n) || 0); } catch (e) { return String(n); }
    }

    async function api(method, path, body) {
        const r = await fetch(path, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: body ? JSON.stringify(body) : undefined,
        });
        const d = await r.json().catch(() => ({ success: false, error: 'پاسخ نامعتبر سرور' }));
        if (!r.ok || !d.success) throw new Error(d.error || ('خطای ' + r.status));
        return d;
    }

    /* ── ساخت کارت داخل پنل ادمین ── */
    async function ensureCard() {
        const root = document.getElementById('admin-root') || document.getElementById('adm-root');
        if (!root || document.getElementById(CARD_ID)) return;
        // پنل واقعاً رندر شده باشد (نه حالت loading/denied)
        if (!root.querySelector('.adm-hero') && !root.querySelector('.adm-root')) return;

        const card = document.createElement('div');
        card.id = CARD_ID;
        card.className = 'oly-admin-card';
        root.appendChild(card);

        card.innerHTML = `
            <div class="oly-admin-card__head">
                <h3>🏅 المپیاد ریاضی</h3>
                <label class="oly-admin-switch">
                    <input type="checkbox" id="oly-admin-toggle" aria-label="فعال‌سازی المپیاد">
                    <span class="oly-admin-switch__track"><span class="oly-admin-switch__knob"></span></span>
                    <span class="oly-admin-switch__state" id="oly-admin-state">خاموش</span>
                </label>
            </div>
            <p class="oly-admin-card__desc">
                المپیاد ۱۰ هفته‌ای برای همهٔ پایه‌ها — هفته‌ها و وضعیت فعال بودن را از اینجا مدیریت کن.
            </p>
            <div class="oly-admin-card__weeks">
                <div class="oly-admin-card__weeks-head">
                    <b>هفته‌های المپیاد (JSON)</b>
                    <button type="button" class="oly-admin-btn" id="oly-admin-reload">🔄 بازخوانی</button>
                </div>
                <p class="oly-admin-card__hint">
                    هر هفته: <code dir="ltr">{"id": 1, "title": "...", "topic_ids": [1, 9, 5], "active": true}</code>
                     — مباحث باید در بانک موجود باشند؛ ذخیره، فهرست قبلی را کامل جایگزین می‌کند.
                </p>
                <textarea id="oly-admin-weeks-json" dir="ltr" rows="10" spellcheck="false"
                    aria-label="ویرایش هفته‌های المپیاد به صورت JSON"></textarea>
                <div class="oly-admin-card__actions">
                    <button type="button" class="oly-admin-btn oly-admin-btn--primary" id="oly-admin-save">💾 ذخیرهٔ هفته‌ها</button>
                    <span class="oly-admin-msg" id="oly-admin-msg" role="status"></span>
                </div>
            </div>
        `;

        const toggle = card.querySelector('#oly-admin-toggle');
        const stateEl = card.querySelector('#oly-admin-state');
        const msg = card.querySelector('#oly-admin-msg');
        const ta = card.querySelector('#oly-admin-weeks-json');

        function setMsg(text, isErr) {
            msg.textContent = text || '';
            msg.classList.toggle('is-err', !!isErr);
        }

        async function loadState() {
            try {
                const d = await api('GET', '/api/admin/olympiad/weeks');
                toggle.checked = !!d.enabled;
                stateEl.textContent = d.enabled ? 'روشن' : 'خاموش';
                ta.value = JSON.stringify(d.weeks || [], null, 2);
                setMsg('✓ ' + faNum((d.weeks || []).length) + ' هفته بارگذاری شد');
            } catch (e) {
                setMsg('❌ ' + (e.message || 'خطا در بارگذاری'), true);
            }
        }

        toggle.addEventListener('change', async () => {
            const enabled = toggle.checked;
            toggle.disabled = true;
            try {
                await api('POST', '/api/admin/olympiad/toggle', { enabled });
                stateEl.textContent = enabled ? 'روشن' : 'خاموش';
                setMsg(enabled ? '✓ المپیاد فعال شد' : '✓ المپیاد خاموش شد');
            } catch (e) {
                toggle.checked = !enabled;
                setMsg('❌ ' + (e.message || 'خطا'), true);
            } finally {
                toggle.disabled = false;
            }
        });

        card.querySelector('#oly-admin-reload').addEventListener('click', loadState);
        card.querySelector('#oly-admin-save').addEventListener('click', async () => {
            let weeks;
            try {
                weeks = JSON.parse(ta.value);
            } catch (e) {
                setMsg('❌ JSON نامعتبر: ' + e.message, true);
                return;
            }
            if (!Array.isArray(weeks) || !weeks.length) {
                setMsg('❌ فهرست هفته‌ها باید آرایه‌ای غیرخالی باشد', true);
                return;
            }
            try {
                const d = await api('POST', '/api/admin/olympiad/weeks', { weeks });
                setMsg('✓ ' + faNum((d.weeks || []).length) + ' هفته ذخیره شد');
                ta.value = JSON.stringify(d.weeks || [], null, 2);
            } catch (e) {
                setMsg('❌ ' + (e.message || 'خطا در ذخیره'), true);
            }
        });

        await loadState();
    }

    /* ── init — retry + MutationObserver (الگوی quiz_history) ── */
    function init() {
        if (window.__olympiadAdminInit) return;
        window.__olympiadAdminInit = true;
        let tries = 0;
        const tick = () => {
            if (document.getElementById('admin-root') || document.getElementById('adm-root')) {
                ensureCard();
                return;
            }
            if (tries++ < 60) setTimeout(tick, 500);
        };
        tick();
        const mo = new MutationObserver(() => {
            // پنل ادمین هر بار که صفحهٔ adminpanel باز می‌شود از نو ساخته می‌شود
            if (document.body.dataset.activePage === 'adminpanel') ensureCard();
        });
        mo.observe(document.body, { childList: true, subtree: true });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.OlympiadAdmin = { ensureCard };
})();
