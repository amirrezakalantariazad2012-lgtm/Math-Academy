/* Notification centre + PWA install + service-worker registration.
   - bell button #notif-bell-btn as the FIRST child of .topbar-actions (badge = unread count)
   - panel #notif-panel under the top bar; items open their page via navigateToPage()
   - /api/notifications/count is polled every 60 s while the tab is visible
   - install prompt (beforeinstallprompt), iOS hint, service worker registration
   All server text is rendered with textContent (never innerHTML). */
(function () {
    'use strict';

    const API = {
        list: '/api/notifications',
        count: '/api/notifications/count',
        read: '/api/notifications/read',
    };
    const POLL_MS = 60000;
    const LIST_TTL_MS = 30000;
    const ICONS = {
        task: '📝',
        review: '✅',
        challenge: '🏆',
        announcement: '📢',
        goal: '🔥',
        streak: '⚡',
        reviewdue: '🔁',
        due: '⏰',
    };
    const EMPTY_TEXT = 'همه‌چیز رو به راهه! فعلاً اعلان جدیدی نداری 🎉';
    const GUEST_TEXT = 'برای دیدن اعلان‌ها وارد حساب کاربری شو.';

    let bell = null;
    let panel = null;
    let backdrop = null;
    let backdropSelf = null;
    let listEl = null;
    let markBtn = null;
    let items = [];
    let fetchedAt = 0;
    let loading = null;
    let timer = null;

    /* ── small helpers ─────────────────────────────────────────────── */
    function fa(value) {
        const n = String(value);
        return typeof window.faNum === 'function' ? window.faNum(n) : n;
    }

    function relativeTime(iso) {
        const then = new Date(iso).getTime();
        if (!then) return '';
        const minutes = Math.round((Date.now() - then) / 60000);
        if (minutes < 1) return 'همین حالا';
        if (minutes < 60) return `${fa(minutes)} دقیقه پیش`;
        const hours = Math.round(minutes / 60);
        if (hours < 24) return `${fa(hours)} ساعت پیش`;
        const days = Math.round(hours / 24);
        if (days < 7) return `${fa(days)} روز پیش`;
        return typeof window.formatFaDate === 'function' ? window.formatFaDate(iso) : `${fa(days)} روز پیش`;
    }

    function isGuest() {
        try {
            if (typeof window.isGuestUser === 'function' && window.isGuestUser()) return true;
            return !window.getCurrentUser || !window.getCurrentUser();
        } catch (error) {
            return false;
        }
    }

    async function getJson(url, options) {
        const response = await fetch(url, Object.assign({ credentials: 'same-origin', headers: { Accept: 'application/json' } }, options || {}));
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data.success === false) throw new Error((data && data.error) || `HTTP ${response.status}`);
        return data;
    }

    function toast(message) {
        let node = document.getElementById('notif-toast');
        if (!node) {
            node = document.createElement('div');
            node.id = 'notif-toast';
            node.setAttribute('role', 'status');
            document.body.appendChild(node);
        }
        node.textContent = message;
        node.classList.add('is-visible');
        clearTimeout(toast._timer);
        toast._timer = setTimeout(() => node.classList.remove('is-visible'), 2600);
    }
    window.appToast = toast;

    /* ── bell ──────────────────────────────────────────────────────── */
    function buildBell(host) {
        bell = document.createElement('button');
        bell.type = 'button';
        bell.id = 'notif-bell-btn';
        bell.className = 'icon-btn';
        bell.setAttribute('aria-label', 'اعلان‌ها');
        bell.setAttribute('aria-haspopup', 'true');
        bell.setAttribute('aria-expanded', 'false');
        const bellIcon = document.createElement('span');
        bellIcon.setAttribute('aria-hidden', 'true');
        bellIcon.textContent = '🔔';
        bell.appendChild(bellIcon);
        const badge = document.createElement('span');
        badge.className = 'notif-badge';
        badge.id = 'notif-badge';
        badge.hidden = true;
        bell.appendChild(badge);
        bell.addEventListener('click', () => (isOpen() ? close() : open()));
        host.insertBefore(bell, host.firstChild);
    }

    function setBadge(count) {
        const badge = document.getElementById('notif-badge');
        if (!badge) return;
        const n = Math.max(0, Number(count) || 0);
        badge.textContent = n > 99 ? '۹۹+' : fa(n);
        badge.hidden = n === 0;
        if (bell) bell.setAttribute('aria-label', n > 0 ? `اعلان‌ها، ${fa(n)} اعلان خوانده‌نشده` : 'اعلان‌ها');
    }

    /* ── panel ─────────────────────────────────────────────────────── */
    function buildPanel() {
        backdropSelf = document.createElement('button');
        backdropSelf.type = 'button';
        backdropSelf.className = 'notif-backdrop';
        backdropSelf.tabIndex = -1;
        backdropSelf.hidden = true;
        backdropSelf.setAttribute('aria-label', 'بستن اعلان‌ها');
        backdropSelf.addEventListener('click', close);

        panel = document.createElement('section');
        panel.id = 'notif-panel';
        panel.setAttribute('role', 'region');
        panel.setAttribute('aria-label', 'مرکز اعلان‌ها');
        panel.tabIndex = -1;
        panel.hidden = true;

        const head = document.createElement('div');
        head.className = 'notif-panel__head';
        const title = document.createElement('h2');
        title.className = 'notif-panel__title';
        title.textContent = 'اعلان‌ها';
        markBtn = document.createElement('button');
        markBtn.type = 'button';
        markBtn.className = 'notif-mark-read';
        markBtn.textContent = 'علامت‌گذاری همه به‌عنوان خوانده‌شده';
        markBtn.addEventListener('click', markAllRead);
        head.appendChild(title);
        head.appendChild(markBtn);

        listEl = document.createElement('ul');
        listEl.className = 'notif-list';
        panel.appendChild(head);
        panel.appendChild(listEl);
        document.body.appendChild(backdropSelf);
        document.body.appendChild(panel);
    }

    const isOpen = () => !!(panel && !panel.hidden);

    function positionPanel() {
        if (!panel) return;
        const anchor = (bell && bell.getBoundingClientRect().width > 0)
            ? bell
            : (document.querySelector('.top-bar') || document.querySelector('.topbar'));
        const bottom = anchor ? anchor.getBoundingClientRect().bottom : 64;
        const clampedTop = Math.min(Math.max(10, Math.round(bottom + 8)), Math.max(10, window.innerHeight - 160));
        panel.style.top = `${clampedTop}px`;
    }

    function open() {
        if (!panel) buildPanel();
        if (isGuest()) { render([]); showEmpty(GUEST_TEXT); }
        else if (!items.length) { showEmpty('در حال بارگیری اعلان‌ها…'); }
        positionPanel();
        backdropSelf.hidden = false;
        panel.hidden = false;
        bell.setAttribute('aria-expanded', 'true');
        const focusTarget = listEl.querySelector('button.notif-item') || markBtn;
        if (focusTarget) focusTarget.focus();
        if (!isGuest()) refreshList(true);
    }

    function close() {
        if (!panel || panel.hidden) return;
        panel.hidden = true;
        backdropSelf.hidden = true;
        if (bell) bell.setAttribute('aria-expanded', 'false');
        if (bell) bell.focus();
    }

    function showEmpty(text) {
        listEl.textContent = '';
        const li = document.createElement('li');
        li.className = 'notif-empty';
        li.textContent = text;
        listEl.appendChild(li);
    }

    function render(list) {
        items = list || [];
        listEl.textContent = '';
        if (!items.length) {
            showEmpty(EMPTY_TEXT);
            markBtn.disabled = true;
            return;
        }
        markBtn.disabled = !items.some((item) => item.unread);
        items.forEach((item) => {
            const li = document.createElement('li');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'notif-item';
            const page = item.link && item.link.page;
            if (!page) btn.classList.add('notif-item--static');
            btn.setAttribute('data-unread', item.unread ? 'true' : 'false');
            const icon = document.createElement('span');
            icon.className = 'notif-item__icon';
            icon.setAttribute('aria-hidden', 'true');
            icon.textContent = ICONS[item.type] || '🔔';
            const body = document.createElement('span');
            body.className = 'notif-item__body';
            const title = document.createElement('span');
            title.className = 'notif-item__title';
            title.textContent = item.title || '';
            const text = document.createElement('span');
            text.className = 'notif-item__text';
            text.textContent = item.body || '';
            const time = document.createElement('span');
            time.className = 'notif-item__time';
            time.textContent = relativeTime(item.time);
            body.append(title, text, time);
            if (item.level === 'success' || item.level === 'warning') {
                body.classList.add(`notif-item__body--${item.level}`);
            }
            btn.append(icon, body);
            btn.addEventListener('click', () => {
                close();
                if (page && typeof window.navigateToPage === 'function') window.navigateToPage(page);
            });
            li.appendChild(btn);
            listEl.appendChild(li);
        });
    }

    async function refreshList(force) {
        if (isGuest()) return;
        if (!force && Date.now() - fetchedAt < LIST_TTL_MS) return;
        if (loading) return loading;
        loading = getJson(API.list)
            .then((data) => {
                fetchedAt = Date.now();
                render(data.items || []);
                setBadge(data.unread_count != null ? data.unread_count : (data.items || []).filter((i) => i.unread).length);
            })
            .catch(() => {
                if (isOpen() && !items.length) showEmpty('اعلان‌ها بارگیری نشد. اینترنت را بررسی کن.');
            })
            .finally(() => { loading = null; });
        return loading;
    }

    async function markAllRead() {
        if (markBtn.disabled) return;
        try {
            await getJson(API.read, { method: 'POST' });
            items.forEach((item) => { item.unread = false; });
            listEl.querySelectorAll('.notif-item').forEach((node) => node.setAttribute('data-unread', 'false'));
            setBadge(0);
            markBtn.disabled = true;
        } catch (error) {
            toast('ذخیره نشد؛ دوباره تلاش کن');
        }
    }

    /* ── polling of the unread count ───────────────────────────────── */
    function fetchCount() {
        if (isGuest()) return;
        getJson(API.count)
            .then((data) => setBadge(data.count))
            .catch(() => { /* offline — keep the last badge */ });
    }

    function startPolling() {
        if (timer) return;
        fetchCount();
        timer = setInterval(() => {
            if (document.visibilityState === 'hidden') { stopPolling(); return; }
            if (isOpen()) refreshList(false);
            else fetchCount();
        }, POLL_MS);
    }

    function stopPolling() {
        clearInterval(timer);
        timer = null;
    }

    function onVisibility() {
        if (document.visibilityState === 'visible') startPolling();
        else stopPolling();
    }

    /* ── install (PWA) ─────────────────────────────────────────────── */
    let deferredPrompt = null;

    const isStandalone = () =>
        window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    const isIOS = () =>
        /iphone|ipad|ipod/i.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const canInstall = () => !!deferredPrompt || isIOS();

    function installButton() {
        let btn = document.getElementById('install-app-btn');
        if (!btn) {
            const anchor = document.getElementById('open-web-btn');
            const host = (anchor && anchor.parentNode) || document.querySelector('.sidebar');
            if (!host) return null;
            btn = document.createElement('button');
            btn.type = 'button';
            btn.id = 'install-app-btn';
            btn.className = 'menu-btn install-app-btn';
            btn.textContent = '📱 نصب برنامه روی گوشی';
            btn.addEventListener('click', promptInstall);
            host.insertBefore(btn, anchor ? anchor.nextSibling : null);
        }
        return btn;
    }

    function fillInstallCard() {
        const card = document.getElementById('install-app-card');
        if (!card || card.dataset.installReady === '1') return;
        card.dataset.installReady = '1';
        card.textContent = '';
        const title = document.createElement('p');
        title.className = 'install-app-card__title';
        title.textContent = '📱 نصب برنامه روی گوشی';
        const text = document.createElement('p');
        text.className = 'install-app-card__text';
        text.textContent = isIOS()
            ? 'در Safari روی «اشتراک‌گذاری» بزن و «افزودن به صفحهٔ اصلی» را انتخاب کن.'
            : 'با نصب، برنامه مثل یک اپ مستقیم از صفحهٔ اصلی گوشی باز می‌شود.';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'install-app-card__btn';
        btn.textContent = 'نصب برنامه';
        btn.addEventListener('click', promptInstall);
        card.append(title, text, btn);
    }

    function refreshInstallUI() {
        if (isStandalone() || window.pywebview) { hideInstallUI(); return; }
        const sidebarBtn = document.getElementById('install-app-btn');
        const card = document.getElementById('install-app-card');
        if (canInstall()) {
            const btn = installButton();
            if (btn) btn.hidden = false;
            fillInstallCard();
            if (card) card.hidden = false;
        } else {
            if (sidebarBtn) sidebarBtn.hidden = true;
            if (card) card.hidden = true;
        }
    }

    function hideInstallUI() {
        const btn = document.getElementById('install-app-btn');
        const card = document.getElementById('install-app-card');
        if (btn) btn.hidden = true;
        if (card) card.hidden = true;
    }

    async function promptInstall() {
        if (isIOS() && !deferredPrompt) {
            const msg = 'در Safari روی دکمهٔ «اشتراک‌گذاری» بزن و گزینهٔ «افزودن به صفحهٔ اصلی» را انتخاب کن.';
            if (typeof window.showAppAlert === 'function') window.showAppAlert(msg, 'نصب روی آیفون', 'info');
            else toast(msg);
            return;
        }
        const promptEvent = deferredPrompt;
        if (!promptEvent) return;
        deferredPrompt = null;
        try {
            await promptEvent.prompt();
            const choice = await promptEvent.userChoice;
            if (choice && choice.outcome === 'accepted') {
                hideInstallUI();
            } else {
                deferredPrompt = promptEvent;
            }
        } catch (error) {
            deferredPrompt = null;
        }
        refreshInstallUI();
    }

    function wireInstall() {
        window.addEventListener('beforeinstallprompt', (event) => {
            event.preventDefault();
            deferredPrompt = event;
            refreshInstallUI();
        });
        window.addEventListener('appinstalled', () => {
            deferredPrompt = null;
            hideInstallUI();
            toast('نصب شد!');
        });
    }

    /* ── service worker ────────────────────────────────────────────── */
    function registerServiceWorker() {
        if (!('serviceWorker' in navigator) || window.pywebview) return;
        const local = ['localhost', '127.0.0.1'].includes(location.hostname);
        if (location.protocol !== 'https:' && !local) return;
        const register = () => {
            navigator.serviceWorker.register('/sw.js', { scope: '/' })
                .then((registration) => {
                    const activateWaiting = () => {
                        if (registration.waiting) registration.waiting.postMessage({ type: 'SKIP_WAITING' });
                    };
                    activateWaiting();
                    registration.addEventListener('updatefound', () => {
                        const worker = registration.installing;
                        if (!worker) return;
                        worker.addEventListener('statechange', () => {
                            if (worker.state === 'installed' && navigator.serviceWorker.controller) activateWaiting();
                        });
                    });
                })
                .catch(() => { /* offline or unsupported — the app still works in the browser */ });
        };
        if (document.readyState === 'complete') register();
        else window.addEventListener('load', register);
    }

    /* ── boot ──────────────────────────────────────────────────────── */
    function boot() {
        wireInstall();
        registerServiceWorker();
        if (isStandalone() || window.pywebview) {
            /* installed already (or desktop shell): no install UI at all */
        }
        document.addEventListener('visibilitychange', onVisibility);
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && isOpen()) { event.stopPropagation(); close(); }
        });
        document.addEventListener('mousedown', (event) => {
            if (!isOpen()) return;
            if (panel.contains(event.target) || (bell && bell.contains(event.target))) return;
            close();
        });
        window.addEventListener('mnav:drawer', close);
        window.addEventListener('fx:page', (event) => {
            const page = event.detail && event.detail.page;
            if (page === 'others') setTimeout(refreshInstallUI, 300);
        });
        if (isStandalone()) hideInstallUI();

        const attach = () => {
            const host = document.querySelector('.topbar-actions');
            if (!host || document.getElementById('notif-bell-btn')) return false;
            buildBell(host);
            if (isGuest()) bell.hidden = true;
            else startPolling();
            return true;
        };
        if (!attach()) {
            const observer = new MutationObserver(() => { if (attach()) observer.disconnect(); });
            observer.observe(document.documentElement, { childList: true, subtree: true });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
})();
