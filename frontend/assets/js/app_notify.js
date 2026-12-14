/**
 * Custom in-app notification panel — replaces native alert() / confirm().
 */
(function () {
    const ICONS = {
        info: 'ℹ️',
        success: '✅',
        warning: '⚠️',
        error: '❌',
        question: '❓',
    };

    function ensurePanel() {
        if (document.getElementById('app-notify-panel')) return;
        const el = document.createElement('div');
        el.id = 'app-notify-panel';
        el.className = 'app-notify-panel';
        el.hidden = true;
        el.innerHTML = `
            <div class="app-notify-backdrop" data-notify-dismiss></div>
            <div class="app-notify-dialog" role="alertdialog" aria-modal="true">
                <div class="app-notify-icon" id="appNotifyIcon">${ICONS.info}</div>
                <h3 class="app-notify-title" id="appNotifyTitle">اعلان</h3>
                <p class="app-notify-message" id="appNotifyMessage"></p>
                <div class="app-notify-actions" id="appNotifyActions"></div>
            </div>`;
        document.body.appendChild(el);
    }

    function closePanel() {
        const panel = document.getElementById('app-notify-panel');
        if (panel) panel.hidden = true;
    }

    /* راند ۴۹: پرامیس معلق دیالوگ قبلی — اگر پنل جدید باز شود، دیالوگ
       قبلی باید با false حل شود وگرنه await آن برای همیشه معلق می‌ماند
       (باگ: کلیک دوبار روی «ثبت و پایان آزمون» قفل می‌کرد آزمون را). */
    let pendingResolve = null;
    function settlePending(result) {
        if (pendingResolve) {
            const r = pendingResolve;
            pendingResolve = null;
            try { r(result); } catch (_) { /* noop */ }
        }
    }

    let keyHandler = null;

    /* متن دکمهٔ تأیید بر اساس عنوان دیالوگ (پیش‌فرض: «بله، مطمئنم») */
    const confirmLabels = {
        'خروج از آزمون': 'بله، بیرون برو',
        'پایان آزمون': 'بله، ثبت کن',
        'حذف گفتگو': 'بله، حذف کن',
        'تأیید': 'بله، مطمئنم',
    };

    function showPanel({ message, title, type, confirm, prompt, defaultValue, multiline }) {
        ensurePanel();
        settlePending(false);          // دیالوگ قبلی معلق را ببند
        if (keyHandler) { document.removeEventListener('keydown', keyHandler); keyHandler = null; }
        const panel = document.getElementById('app-notify-panel');
        const iconEl = document.getElementById('appNotifyIcon');
        const titleEl = document.getElementById('appNotifyTitle');
        const msgEl = document.getElementById('appNotifyMessage');
        const actionsEl = document.getElementById('appNotifyActions');
        let okBtn = null;
        let cancelBtn = null;

        iconEl.textContent = ICONS[type] || ICONS.info;
        titleEl.textContent = title || (confirm ? 'تأیید' : 'اعلان');
        msgEl.innerHTML = '';
        let field = null;
        if (prompt) {
            if (message) {
                const hint = document.createElement('p');
                hint.className = 'app-notify-message-hint';
                hint.textContent = message;
                msgEl.appendChild(hint);
            }
            field = document.createElement(multiline ? 'textarea' : 'input');
            field.className = 'app-notify-field';
            if (!multiline) field.type = 'text';
            field.value = defaultValue || '';
            msgEl.appendChild(field);
        } else {
            msgEl.textContent = message || '';
        }
        panel.className = `app-notify-panel app-notify-panel--${type || 'info'}`;
        panel.hidden = false;

        return new Promise(resolve => {
            actionsEl.innerHTML = '';
            pendingResolve = resolve;   // راند ۴۹: برای بستن توسط پنل بعدی

            function done(value) {
                pendingResolve = null;
                if (keyHandler) { document.removeEventListener('keydown', keyHandler); keyHandler = null; }
                closePanel();
                resolve(value);
            }

            if (confirm || prompt) {
                cancelBtn = document.createElement('button');
                cancelBtn.type = 'button';
                cancelBtn.className = 'app-notify-btn app-notify-btn--ghost';
                cancelBtn.textContent = 'انصراف';
                cancelBtn.addEventListener('click', () => done(prompt ? null : false));

                okBtn = document.createElement('button');
                okBtn.type = 'button';
                okBtn.className = 'app-notify-btn app-notify-btn--primary';
                okBtn.textContent = prompt ? 'ذخیره' : (confirmLabels[title] || 'بله، مطمئنم');
                okBtn.addEventListener('click', () => {
                    if (prompt && field) done(field.value);
                    else done(true);
                });

                actionsEl.append(cancelBtn, okBtn);
                (field || okBtn).focus();
                if (field && multiline) {
                    field.style.height = 'auto';
                    field.style.height = `${Math.min(field.scrollHeight, 180)}px`;
                }
            } else {
                const okBtn = document.createElement('button');
                okBtn.type = 'button';
                okBtn.className = 'app-notify-btn app-notify-btn--primary';
                okBtn.textContent = 'متوجه شدم';
                okBtn.addEventListener('click', () => done(true));
                actionsEl.appendChild(okBtn);
                panel.querySelector('[data-notify-dismiss]')?.addEventListener('click', () => done(true), { once: true });
                okBtn.focus();
            }

            /* راند ۵۷: صفحه‌کلید — Enter = تأیید، Esc = انصراف، Tab داخل دیالوگ می‌ماند */
            keyHandler = (ev) => {
                if (ev.key === 'Escape') {
                    ev.preventDefault();
                    done(prompt ? null : (confirm ? false : true));
                } else if (ev.key === 'Enter') {
                    const tag = (ev.target && ev.target.tagName) || '';
                    if (tag === 'TEXTAREA' && !ev.ctrlKey && !ev.metaKey) return;   // Shift-less Enter در متن‌چندخطی = سطر جدید
                    if (tag === 'BUTTON' && ev.target !== okBtn) return;
                    ev.preventDefault();
                    if (prompt && field) done(field.value);
                    else done(true);
                } else if (ev.key === 'Tab') {
                    const focusables = Array.from(panel.querySelectorAll('button, input, textarea'));
                    const first = focusables[0], last = focusables[focusables.length - 1];
                    if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
                    else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
                }
            };
            document.addEventListener('keydown', keyHandler);
        });
    }

    window.showAppAlert = (message, title, type = 'info') =>
        showPanel({ message, title, type, confirm: false });

    window.showAppConfirm = (message, title) =>
        showPanel({ message, title: title || 'تأیید', type: 'question', confirm: true });

    window.showAppPrompt = (message, defaultValue = '', title = 'ویرایش') =>
        showPanel({
            message,
            title,
            type: 'info',
            prompt: true,
            multiline: true,
            defaultValue,
        });

    window.showAppInput = (message, defaultValue = '', title = 'ویرایش') =>
        showPanel({
            message,
            title,
            type: 'info',
            prompt: true,
            multiline: false,
            defaultValue,
        });

    /* راند ۵۷: پیام‌های خطا خودکار با نوع «خطا» نشان داده شوند (قبلاً همه آبیِ خنثی بودند) */
    function guessType(text) {
        const t = String(text || '');
        if (/(خطا|نشد|نشد:|نشده|مجاز نیست|قطع است|برقرار نشد|ناموفق|error|failed)/i.test(t)) return 'error';
        if (/(موفق|انجام شد|ذخیره شد|✅)/.test(t)) return 'success';
        if (/(هشدار|توجه|دقت کن|⚠️)/.test(t)) return 'warning';
        return 'info';
    }

    window.alert = function (message) {
        void showPanel({ message: String(message), title: 'اعلان', type: guessType(message), confirm: false });
    };
    /* اگر جایی هنوز confirm بومی صدا زده شود، دیالوگ سفارشی باز می‌شود و مقدار
       «معلق» برمی‌گردد؛ برگشتِ Promise از confirm یعنی شرط `if (!confirm())` همیشه
       منفی می‌شود (امن: هیچ عملیات خطرناکی بدون تأیید اجرا نمی‌شود). فراخوانی‌های
       هم‌گام باید به await showAppConfirm تبدیل شوند (راند ۵۷ انجام شد). */
})();
