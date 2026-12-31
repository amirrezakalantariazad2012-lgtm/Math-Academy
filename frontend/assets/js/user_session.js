/**
 * Session, UI, and per-user app state (DB for logged-in users, sessionStorage for guest).
 */

let userAppState = {};
let stateSaveTimer = null;
/* راند ۴۰: اثرانگوش آخرین وضعیت ذخیره‌شده — PUT فقط وقتی واقعاً تغییر کرده باشد
   می‌رود (در هر Navigation قبلاً یک PUT کامل می‌رفت؛ گلوی اصلی Performance) */
let _lastSavedStateHash = '';
/* راند ۴۰: صفِ دلتا — فقط بخش‌های تغییرکرده PUT می‌شوند (نه blob کامل)؛
   سمت سرور save_full_state_protected با پچِ جزئی هم درست ادغام می‌کند. */
let _pendingPatches = [];

function _stateHash(state) {
    try {
        const s = JSON.stringify(state || {});
        let h = 5381;
        for (let i = 0; i < s.length; i++) { h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; }
        return String(h) + ':' + s.length;
    } catch (e) { return String(Date.now()); }
}

/* راند ۴۰: رجیستری هوک‌های تغییر پایه — هر ماژول می‌تواند خودش را بازنشانی کند */
function onGradeChanged(fn) {
    if (typeof fn === 'function') {
        window.__gradeResetHooks = window.__gradeResetHooks || [];
        window.__gradeResetHooks.push(fn);
    }
}
window.onGradeChanged = onGradeChanged;

function emitGradeChanged(newGrade) {
    try { window.dispatchEvent(new CustomEvent('grade:changed', { detail: { grade: newGrade } })); } catch (e) { /* noop */ }
    (window.__gradeResetHooks || []).forEach(fn => { try { fn(newGrade); } catch (e) { /* noop */ } });
}

function deepMerge(base, patch) {
    const result = { ...(base || {}) };
    Object.keys(patch || {}).forEach(key => {
        if (
            result[key]
            && typeof result[key] === 'object'
            && !Array.isArray(result[key])
            && typeof patch[key] === 'object'
            && !Array.isArray(patch[key])
        ) {
            result[key] = deepMerge(result[key], patch[key]);
        } else {
            result[key] = patch[key];
        }
    });
    return result;
}

/**
 * 5.3: escapeHTML — هربار که داده‌ای از کاربر/سرور وارد innerHTML می‌شود،
 * باید از این تابع عبور کند (نام، آواتار، پیام چت و …).
 */
function escapeHTML(text) {
    return String(text == null ? '' : text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
window.escapeHTML = escapeHTML;

/**
 * 5.3 (سمت سرور هم اعمال شده): فقط data-URI تصویری یا مسیر محلی مجاز است —
 * جلوگیری از تزریق از طریق src آواتار.
 */
function isSafeImageSrc(src) {
    return /^(data:image\/(png|jpeg|jpg|webp);base64,|\/assets\/|assets\/)/i.test(String(src || '').trim());
}
window.isSafeImageSrc = isSafeImageSrc;

function getCurrentUser() {
    try {
        return JSON.parse(sessionStorage.getItem('user') || 'null');
    } catch (e) {
        /* راند ۴۳: کش خراب = مرگ init داشبورد نباشد */
        try { sessionStorage.removeItem('user'); } catch (_) { /* noop */ }
        return null;
    }
}

function setCurrentUser(user) {
    if (!user) return;
    sessionStorage.setItem('user', JSON.stringify(user));
    refreshUserSidebarUI();
}

function isGuestUser(user) {
    const u = user || getCurrentUser();
    return !!(u && (u.id === 0 || u.username === 'guest' || u.fullname === 'مهمان'));
}

function getQuizUserId() {
    const user = getCurrentUser();
    if (!user || !user.id || user.id === 0) return null;
    return user.id;
}

function getUserAppState() {
    return userAppState;
}

function persistGuestState() {
    sessionStorage.setItem('guest_app_state', JSON.stringify(userAppState));
}

function scheduleStateSave() {
    clearTimeout(stateSaveTimer);
    stateSaveTimer = setTimeout(_doStateSave, 400);
}

async function _doStateSave() {
    clearTimeout(stateSaveTimer);
    stateSaveTimer = null;
    const user = getCurrentUser();
    if (!user || !user.id || user.id === 0) {
        persistGuestState();
        /* راند ۴۳: صف پچ مهمان خالی شود — قبلاً بی‌کران رشد می‌کرد */
        _pendingPatches = [];
        return;
    }
    // راند ۴۰: اگر وضعیت نسبت به آخرین ذخیره تغییر نکرده، درخواست نفرست
    const hash = _stateHash(userAppState);
    if (hash === _lastSavedStateHash) { _pendingPatches = []; return; }
    // راند ۴۰: دلتا — ادغام پچ‌های صف‌شده در یک payload حداقلی
    const sent = _pendingPatches.splice(0);
    const delta = {};
    sent.forEach(p => {
        Object.keys(p || {}).forEach(k => {
            if (p[k] && typeof p[k] === 'object' && !Array.isArray(p[k])
                && delta[k] && typeof delta[k] === 'object' && !Array.isArray(delta[k])) {
                delta[k] = deepMerge(delta[k], p[k]);
            } else {
                delta[k] = p[k];
            }
        });
    });
    if (!Object.keys(delta).length) return;
    try {
        const res = await fetch('/api/user/state', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ user_id: user.id, state: delta }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.success) {
            _lastSavedStateHash = _stateHash(userAppState);
            // راند ۴۰: blobِ ادغام‌شدهٔ سرور (با حفظ پیشرفت) مرجع شود تا
            // PUT بعدی بر اساس وضعیت واقعی مقایسه شود
            if (data.state && typeof data.state === 'object') {
                userAppState = deepMerge(userAppState, data.state);
            }
        } else {
            /* راند ۴۳: پچ‌های ناموفق گم نشوند — به صف برمی‌گردند
               (قبلاً با splice از صف برداشته و در خطای ۵xx بی‌صدا دور ریخته می‌شدند) */
            _pendingPatches.unshift(...sent);
        }
    } catch (err) {
        console.warn('Could not save user state:', err);
        _pendingPatches.unshift(...sent);
        if (window.OfflineSync?.enqueue) {
            window.OfflineSync.enqueue({
                kind: 'user_state',
                user_id: user.id,
                payload: { mode: 'delta', state: delta, full: userAppState },
            });
        }
    }
}

function patchUserState(patch) {
    if (!patch || typeof patch !== 'object') return;
    userAppState = deepMerge(userAppState, patch);
    _pendingPatches.push(patch);
    scheduleStateSave();
}

async function refreshCurrentUserFromServer(options = {}) {
    const user = getCurrentUser();
    if (!user?.id || user.id <= 0) return null;
    /* راند ۴۳: اگر پچ معلق هست، اول ذخیره شود تا refresh بلافاصله بعد از PUT پایه
       stateِ کهنه از سرور نگیرد و با پایهٔ قدیمی دوباره grade:changed شلیک نکند */
    if (_pendingPatches.length && stateSaveTimer) {
        try { await _doStateSave(); } catch (e) { /* best-effort */ }
    }
    const mergeState = options.mergeState !== false;
    try {
        const [profileRes, stateRes] = await Promise.all([
            fetch(`/api/user/profile?user_id=${user.id}&_=${Date.now()}`, { cache: 'no-store' }),
            fetch(`/api/user/state?user_id=${user.id}&_=${Date.now()}`, { cache: 'no-store' }),
        ]);
        const profileData = await profileRes.json().catch(() => ({}));
        const stateData = await stateRes.json().catch(() => ({}));
        if (profileData.success && profileData.user) {
            setCurrentUser({ ...user, ...profileData.user });
        }
        if (stateData.success && stateData.state) {
            // راند ۷: اگر پایهٔ تحصیلی پس از لود عوض شد، صفحهٔ فعلی دوباره رندر شود
            // تا «همهٔ پنل‌ها» با پایهٔ درست بالا بیایند (خانه/مسیر/کتاب/آزمون).
            const beforeGrade = String(
                (userAppState && userAppState.learning && userAppState.learning.grade)
                || (userAppState && userAppState.profile && userAppState.profile.grade)
                || ''
            );
            userAppState = mergeState ? deepMerge(userAppState, stateData.state) : stateData.state;
            const profGrade = profileData?.success && profileData.user?.grade
                ? String(profileData.user.grade).replace(/[۷۸۹]/g, ch => ({ '۷': '7', '۸': '8', '۹': '9' }[ch])).trim()
                : '';
            if (['7', '8', '9'].includes(profGrade)) {
                userAppState.learning = userAppState.learning || {};
                userAppState.profile = userAppState.profile || {};
                userAppState.learning.grade = profGrade;
                userAppState.profile.grade = profGrade;
            }
            initSidebarFromUserState();
            const afterGrade = String(
                (userAppState.learning && userAppState.learning.grade)
                || (userAppState.profile && userAppState.profile.grade)
                || ''
            );
            if (afterGrade && beforeGrade !== afterGrade) {
                // راند ۴۰: تغییر پایه → هوک‌های همهٔ ماژول‌ها + رویداد سراسری
                emitGradeChanged(afterGrade);
                if (typeof window.getCurrentPage === 'function'
                    && typeof window.navigateToPage === 'function') {
                    const pg = window.getCurrentPage();
                    if (pg) window.navigateToPage(pg, { force: true });
                }
            }
        }
        refreshUserUI();
        try { window.dispatchEvent(new Event('hud:refresh')); } catch (_) {}
        return { profile: profileData.user || null, state: stateData.state || null };
    } catch (err) {
        console.warn('Could not refresh synced user data:', err);
        return null;
    }
}

function refreshUserSidebarUI() {
    const user = getCurrentUser();
    if (!user) return;

    const nameEl = document.getElementById('user-name');
    const gradeEl = document.getElementById('user-grade');
    const xpEl = document.getElementById('user-xp-badge');
    const avatarEl = document.getElementById('user-avatar');

    if (nameEl) nameEl.textContent = user.fullname || 'کاربر';   // راند ۴۷: ارقام فارسی برای نشان‌های سطح/زنجیره/الماس
    if (gradeEl) gradeEl.textContent = typeof formatGradeLabel === 'function' ? formatGradeLabel(user.grade) : (user.grade && user.grade !== '-' ? `پایه ${user.grade}` : '');
    if (xpEl) {
        const xp = user.xp != null ? user.xp : 0;
        xpEl.innerHTML = `<span class="user-xp-badge__icon">XP</span><span class="user-xp-badge__value">${Number(xp || 0).toLocaleString('fa-IR')}</span>`;
    }

    // راند ۴۷: عدد را با ارقام فارسی نشان بده (قانون ارقام فارسی در رابط)
    function faInt(v) {
        try { return new Intl.NumberFormat('fa-IR').format(Number(v) || 0); } catch (e) { return String(v); }
    }

    // gamification badge: level + streak (async, best-effort)
    if (user.id && user.id > 0) {
        const metaEl = document.getElementById('user-gamification');
        if (metaEl) {
            fetch(`/api/learn/summary?user_id=${user.id}`).then(r => r.json()).then(s => {
                if (!s.success) return;
                metaEl.innerHTML = `
                    <span class="user-gam-badge user-gam-badge--level" title="${s.level.title}">🎖️ سطح ${faInt(s.level.level)}</span>
                    <span class="user-gam-badge user-gam-badge--streak">🔥 ${faInt(s.streak.count)}</span>
                    <span class="user-gam-badge user-gam-badge--gems">💎 ${faInt(s.gems)}</span>
                `;
            }).catch(() => {});
        }
    }

    if (avatarEl) {
        if (!user.avatar || !isSafeImageSrc(user.avatar)) {
            avatarEl.classList.add('default-avatar');
            avatarEl.innerHTML = '<span>👤</span>';
        } else {
            avatarEl.classList.remove('default-avatar');
            // 5.3: src validated above — injection via `" onerror=` impossible
            avatarEl.innerHTML = `<img src="${escapeHTML(user.avatar)}" alt="avatar">`;
        }
    }
}

function refreshUserUI() {
    const user = getCurrentUser();
    if (!user) return;

    refreshUserSidebarUI();

    const welcomeEl = document.getElementById('welcome-text');
    if (welcomeEl) {
        welcomeEl.textContent = `سلام، ${user.fullname || 'کاربر'}! 👋`;
    }
}

function configureDashboardForUser(user) {
    const isGuest = isGuestUser(user);
    const historyEl = document.getElementById('history-section');
    const predEl = document.getElementById('prediction-section');
    const notesEl = document.getElementById('notes-section');
    const sidebarBtns = document.querySelectorAll('.sidebar .menu-btn');
    const topicCards = document.querySelectorAll('.grid .card');

    function lockEl(el) {
        if (!el) return;
        el.classList.add('locked');
        const overlay = el.querySelector('.locked-overlay');
        if (overlay) overlay.style.display = 'flex';
    }

    function unlockEl(el) {
        if (!el) return;
        el.classList.remove('locked');
        const overlay = el.querySelector('.locked-overlay');
        if (overlay) overlay.style.display = 'none';
    }

    function lockSidebarBtn(btn) {
        if (!btn) return;
        btn.classList.add('disabled');
        btn.setAttribute('aria-disabled', 'true');
    }

    function unlockSidebarBtn(btn) {
        if (!btn) return;
        btn.classList.remove('disabled');
        btn.removeAttribute('aria-disabled');
    }

    function lockCards(cards) {
        cards.forEach(card => {
            if (card.classList.contains('home-chapter-card')) return;
            card.classList.add('locked');
        });
    }

    function unlockCards(cards) {
        cards.forEach(card => card.classList.remove('locked'));
    }

    if (isGuest) {
        lockEl(historyEl);
        lockEl(predEl);
        lockEl(notesEl);
        lockCards(topicCards);
        sidebarBtns.forEach(btn => {
            const p = btn.getAttribute('data-page');
            if (p === 'history' || p === 'prediction' || p === 'notes' || p === 'game' || p === 'challenges' || p === 'games') {
                lockSidebarBtn(btn);
            }
        });
    } else {
        unlockEl(historyEl);
        unlockEl(predEl);
        unlockEl(notesEl);
        unlockCards(topicCards);
        sidebarBtns.forEach(unlockSidebarBtn);
    }
}

function initSidebarFromUserState() {
    const sidebar = document.querySelector('.sidebar');
    if (!sidebar) return;
    const collapsed = !!userAppState.sidebarCollapsed;
    sidebar.classList.toggle('collapsed', collapsed);
}

function saveSidebarState() {
    const sidebar = document.querySelector('.sidebar');
    if (!sidebar) return;
    patchUserState({ sidebarCollapsed: sidebar.classList.contains('collapsed') });
}

function initSearchPersistence() {
    if (typeof initGlobalSearch === 'function') {
        initGlobalSearch();
    }
}

async function initUserSession() {
    let raw = sessionStorage.getItem('user');
    if (!raw) {
        try {
            const pRes = await fetch('/api/user/profile', { credentials: 'same-origin', cache: 'no-store' });
            const pData = await pRes.json();
            if (pRes.ok && pData && pData.success && pData.user) {
                sessionStorage.setItem('user', JSON.stringify(pData.user));
                raw = JSON.stringify(pData.user);
            }
        } catch (_) { /* ignore */ }
    }
    if (!raw) {
        if (sessionStorage.getItem('guest_app_state')) {
            raw = JSON.stringify({ id: 0, username: 'guest', fullname: 'مهمان', role: 'guest', is_guest: true });
            sessionStorage.setItem('user', raw);
        } else {
            window.location.href = '/';
            return;
        }
    }

    let user = JSON.parse(raw);

    if (user.id && user.id > 0) {
        try {
            const [profileRes, stateRes] = await Promise.all([
                fetch(`/api/user/profile?user_id=${user.id}`),
                fetch(`/api/user/state?user_id=${user.id}`),
            ]);
            const profileData = await profileRes.json();
            const stateData = await stateRes.json();

            if (profileData.success && profileData.user) {
                user = { ...user, ...profileData.user };
                sessionStorage.setItem('user', JSON.stringify(user));
            }
            if (stateData.success && stateData.state) {
                userAppState = stateData.state;
            }
        } catch (err) {
            console.warn('Could not load user profile/state:', err);
        }
    } else {
        try {
            userAppState = JSON.parse(sessionStorage.getItem('guest_app_state') || '{}');
        } catch {
            userAppState = {};
        }
    }

    refreshUserSidebarUI();
    window.__userSessionReady = true;
    // راند ۲۱: نمایش/مخفی‌کردن دکمهٔ «پنل مدیریت» بر اساس نقش کاربر
    try {
        if (typeof window.refreshAdminButton === 'function') window.refreshAdminButton();
        window.dispatchEvent(new CustomEvent('user:refreshed'));
    } catch (_) { /* غیرحیاتی */ }
    window.applyHomeLocks = () => {
        configureDashboardForUser(getCurrentUser());
        if (typeof initHomeQuickAccessLocks === 'function') initHomeQuickAccessLocks();
    };
    configureDashboardForUser(getCurrentUser());
    if (typeof initHomeQuickAccessLocks === 'function') initHomeQuickAccessLocks();
    // راند ۷: حالا که state (و پایهٔ تحصیلی) از سرور رسید، صفحهٔ فعلی با
    // پایهٔ درست دوباره رندر می‌شود تا «همهٔ پنل‌ها» مختص همان پایه باشند.
    try {
        const g = String((userAppState.learning && userAppState.learning.grade)
            || (userAppState.profile && userAppState.profile.grade) || '');
        if (g && typeof window.getCurrentPage === 'function'
            && typeof window.navigateToPage === 'function') {
            const initialRoute = typeof window.resolveInitialRoute === 'function' ? window.resolveInitialRoute() : null;
            const pg = initialRoute || window.getCurrentPage();
            const guestOnlyLocked = ['history', 'prediction', 'game', 'challenges', 'games', 'adminpanel', 'tasks', 'teacherpanel'];
            if (pg && (!guestOnlyLocked.includes(pg) || !isGuestUser())) {
                window.navigateToPage(pg, { force: true });
            }
        }
    } catch (_) { /* غیرحیاتی */ }
    initSidebarFromUserState();
    initSearchPersistence();
}

function logoutUser() {
    // 1.3: the server session must be destroyed along with the local one
    try {
        fetch('/api/auth/logout', { method: 'POST', keepalive: true }).catch(() => {});
        try {
            if (navigator.serviceWorker && navigator.serviceWorker.controller) {
                navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_PRIVATE' });
            }
        } catch (_) {}
    } catch (_) {}
    sessionStorage.removeItem('user');
    sessionStorage.removeItem('guest_app_state');
    window.location.href = '/';
}

async function waitForAppReady(maxMs = 90000) {
    const start = Date.now();
    while (Date.now() - start < maxMs) {
        try {
            const res = await fetch(`/api/ready?_=${Date.now()}`, { cache: 'no-store' });
            const data = await res.json().catch(() => ({}));
            if (res.ok && (data.ready || data.error === 'offline-mode' || data.status === 'offline')) return true;
        } catch (_) { /* server still starting */ }
        await new Promise(r => setTimeout(r, 280));
    }
    return false;
}

window.getCurrentUser = getCurrentUser;
window.setCurrentUser = setCurrentUser;
window.getQuizUserId = getQuizUserId;
window.getUserAppState = getUserAppState;
window.patchUserState = patchUserState;
window.refreshCurrentUserFromServer = refreshCurrentUserFromServer;
window.refreshUserUI = refreshUserUI;
window.refreshUserSidebarUI = refreshUserSidebarUI;
window.initUserSession = initUserSession;
window.saveSidebarState = saveSidebarState;
window.initSidebarFromUserState = initSidebarFromUserState;
window.logout = logoutUser;
window.waitForAppReady = waitForAppReady;

let _accessPollTimer = null;
let _accessKickInProgress = false;

function kickBlockedUser(message) {
    if (_accessKickInProgress) return;
    _accessKickInProgress = true;
    if (typeof showAppAlert === 'function') {
        showAppAlert(message || 'دسترسی شما قطع شده است', 'قطع دسترسی', 'error');
    }
    logoutUser();
}

function fetchAccessStatus(userId) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', `/api/user/access?user_id=${userId}&_=${Date.now()}`);
        xhr.onload = () => {
            try {
                resolve(JSON.parse(xhr.responseText || '{}'));
            } catch (e) {
                reject(e);
            }
        };
        xhr.onerror = () => reject(new Error('network'));
        xhr.send();
    });
}

async function checkUserAccess() {
    const user = getCurrentUser();
    if (!user?.id || user.id <= 0) return false;
    try {
        const data = await fetchAccessStatus(user.id);
        if (data.success && data.access_allowed === false) {
            kickBlockedUser(data.access_block_reason || 'دسترسی شما قطع شده است');
            return true;
        }
    } catch (_) { /* ignore */ }
    return false;
}

function installAccessGuard() {
    if (window.__accessGuardInstalled) return;
    window.__accessGuardInstalled = true;
    const origFetch = window.fetch.bind(window);
    window.fetch = async function (...args) {
        const res = await origFetch(...args);
        try {
            const url = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
            if (url.includes('/api/') && res.status === 403) {
                const clone = res.clone();
                const data = await clone.json();
                if (data?.access_blocked) {
                    kickBlockedUser(data.error || 'دسترسی قطع شد');
                }
            }
            // 1.3: نشست منقضی/نامعتبر → خروج تمیز و هدایت به ورود (فقط برای کاربر واردشده، نه مهمان)
            if (url.includes('/api/') && res.status === 401) {
                const curUser = (() => { try { return JSON.parse(sessionStorage.getItem('user') || 'null'); } catch { return null; } })();
                if (!curUser || !curUser.id || curUser.id <= 0 || curUser.is_guest) return res;
                const clone = res.clone();
                const data = await clone.json().catch(() => ({}));
                if (data?.auth_required) {
                    sessionStorage.removeItem('user');
                    if (typeof showAppAlert === 'function') {
                        showAppAlert('نشست شما تمام شده است؛ لطفاً دوباره وارد شوید.', 'ورود مجدد', 'info');
                    }
                    setTimeout(() => { window.location.href = '/'; }, 900);
                }
            }
        } catch (_) { /* ignore */ }
        return res;
    };
}

function handleRemoteSyncRefresh() {
    if (window.location.pathname.includes('dashboard')) {
        checkUserAccess();
    }
}

const ACCESS_POLL_INTERVAL_MS = 60000;
let _lastAccessCheckTs = 0;

function throttledCheckUserAccess() {
    const now = Date.now();
    if (now - _lastAccessCheckTs < 15000) return;
    _lastAccessCheckTs = now;
    checkUserAccess();
}

function accessPollTick() {
    if (document.hidden) return;
    throttledCheckUserAccess();
}

function startAccessPolling() {
    if (_accessPollTimer) return;
    _lastAccessCheckTs = Date.now();
    checkUserAccess();
    _accessPollTimer = setInterval(accessPollTick, ACCESS_POLL_INTERVAL_MS);
    document.addEventListener('visibilitychange', onAccessVisibility);
    window.addEventListener('focus', throttledCheckUserAccess);
    window.addEventListener('remote-sync-complete', handleRemoteSyncRefresh);
}

function stopAccessPolling() {
    if (_accessPollTimer) {
        clearInterval(_accessPollTimer);
        _accessPollTimer = null;
    }
    document.removeEventListener('visibilitychange', onAccessVisibility);
    window.removeEventListener('focus', throttledCheckUserAccess);
    window.removeEventListener('remote-sync-complete', handleRemoteSyncRefresh);
}

function onAccessVisibility() {
    if (!document.hidden) throttledCheckUserAccess();
}

window.checkUserAccess = checkUserAccess;
window.kickBlockedUser = kickBlockedUser;

const _isAppShellPath = !/^\/($|login|register)/.test(window.location.pathname);
if (_isAppShellPath) {
    installAccessGuard();
    startAccessPolling();
}
window.isGuestUser = isGuestUser;
