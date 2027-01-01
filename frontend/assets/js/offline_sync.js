/**
 * Offline queue - local first, flush pending browser changes when online.
 */
(function () {
    const QUEUE_KEY = 'math_offline_queue';
    const SYNC_INTERVAL_MS = 45000;
    let _lastSyncRev = null;

    function isOnline() {
        return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    }

    function readQueue() {
        try {
            return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
        } catch {
            return [];
        }
    }

    function writeQueue(items) {
        localStorage.setItem(QUEUE_KEY, JSON.stringify(items || []));
    }

    function enqueue(item) {
        const q = readQueue();
        q.push({ ...item, ts: Date.now() });
        writeQueue(q.slice(-200));
    }

    function updateNetworkBanner() {
        let el = document.getElementById('network-status-banner');
        if (!el) {
            el = document.createElement('div');
            el.id = 'network-status-banner';
            el.className = 'network-status-banner';
            el.setAttribute('role', 'alert');
            el.setAttribute('dir', 'rtl');
            el.style.fontFamily = "'Vazirmatn', Tahoma, sans-serif";
            document.body.prepend(el);
        }
        if (isOnline()) {
            el.hidden = true;
            el.textContent = '';
            return;
        }
        el.hidden = false;
        el.textContent = 'شما به اینترنت متصل نیستید — لیدربورد، چت هوشمند و همگام‌سازی ابری فعلاً در دسترس نیستند؛ بخش‌های آفلاین کار می‌کنند.';
    }

    async function flushQueue() {
        if (!isOnline()) return;
        const q = readQueue();
        if (!q.length) return;
        try {
            const res = await fetch('/api/offline/flush', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ items: q }),
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok && data.success) {
                writeQueue([]);
            }
        } catch {
            /* keep queue for next tick */
        }
    }

    async function syncTick(force) {
        updateNetworkBanner();
        if (!isOnline()) return;
        if (!force && typeof document !== 'undefined' && document.hidden) return;
        let curUser = null;
        try { curUser = JSON.parse(sessionStorage.getItem('user') || 'null'); } catch { curUser = null; }
        if (!curUser || !curUser.id || curUser.id <= 0 || curUser.is_guest) return;
        const q = readQueue();
        if (q.length) {
            await flushQueue();
            return;
        }
        try {
            const res = await fetch('/api/sync/tick', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
            });
            if (res.ok) {
                const data = await res.json().catch(() => ({}));
                if (data?.success) {
                    const rev = data.revision ?? data.updated_at ?? data.last_sync ?? JSON.stringify(data.counts || data.pending || '');
                    if (_lastSyncRev !== null && rev !== _lastSyncRev) {
                        window.dispatchEvent(new CustomEvent('remote-sync-complete', { detail: data }));
                    }
                    _lastSyncRev = rev;
                }
            }
        } catch {
            /* keep queue for next tick */
        }
    }

    window.addEventListener('online', () => {
        updateNetworkBanner();
        syncTick(true);
    });
    window.addEventListener('offline', updateNetworkBanner);

    window.OfflineSync = {
        isOnline,
        enqueue,
        flush: flushQueue,
        syncTick,
    };

    updateNetworkBanner();
    setInterval(syncTick, SYNC_INTERVAL_MS);
})();
