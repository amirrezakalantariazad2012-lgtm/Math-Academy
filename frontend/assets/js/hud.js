/**
 * hud.js — HUD نوار بالا (سبک دوئولینگو)
 * شعله‌ی استریک + الماس + سطح + نوار XP — همیشه جلوی چشم کاربر.
 * فقط افزودنی است: اگر topbar نبود، بی‌صدا خارج می‌شود.
 */
(function () {
    'use strict';
    if (window.__hudLoaded) return;
    window.__hudLoaded = true;

    let mounted = false;
    let lastSummary = null;

    function getUserId() {
        try {
            const u = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
            return u && u.id ? u.id : null;
        } catch (e) { return null; }
    }

    function faNum(n) {
        try {
            return String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]);
        } catch (e) { return String(n); }
    }

    function ensureMountPoint() {
        const topbar = document.querySelector('.topbar');
        if (!topbar) return null;
        let bar = topbar.querySelector('.hud-bar');
        if (!bar) {
            bar = document.createElement('div');
            bar.className = 'hud-bar';
            bar.setAttribute('role', 'status');
            bar.innerHTML = `
                <span class="hud-chip hud-chip--streak" id="hud-streak" title="استریک — روزهای پیاپی فعالیت">
                    <span class="hud-chip__icon">🔥</span><span class="hud-chip__value">۰</span>
                </span>
                <span class="hud-chip hud-chip--gems" id="hud-gems" title="الماس‌ها">
                    <span class="hud-chip__icon">💎</span><span class="hud-chip__value">۰</span>
                </span>
                <span class="hud-xpwrap" id="hud-xp" title="پیشرفت تا سطح بعد">
                    <span class="hud-level">سطح ۱</span>
                    <span class="hud-xpbar"><span class="hud-xpbar__fill"></span></span>
                </span>
            `;
            const actions = topbar.querySelector('.topbar-actions');
            if (actions && actions.nextSibling) {
                topbar.insertBefore(bar, actions.nextSibling);
            } else {
                topbar.appendChild(bar);
            }
        }
        mounted = true;
        return bar;
    }

    function paint(s) {
        if (!s) return;
        lastSummary = s;
        const streakEl = document.getElementById('hud-streak');
        const gemsEl = document.getElementById('hud-gems');
        const levelEl = document.querySelector('#hud-xp .hud-level');
        const fillEl = document.querySelector('#hud-xp .hud-xpbar__fill');
        if (!streakEl || !gemsEl) return;

        const streak = (s.streak && s.streak.count) || 0;
        const gems = s.gems || 0;
        const level = (s.level && s.level.level) || 1;
        const pct = (s.level && s.level.progressPct) || 0;

        const oldStreak = streakEl.dataset.v || '0';
        const oldGems = gemsEl.dataset.v || '0';
        streakEl.querySelector('.hud-chip__value').textContent = faNum(streak);
        gemsEl.querySelector('.hud-chip__value').textContent = faNum(gems);
        if (levelEl) levelEl.textContent = `سطح ${faNum(level)}`;
        if (fillEl) fillEl.style.width = pct + '%';

        if (oldStreak !== String(streak)) bump(streakEl);
        if (oldGems !== String(gems)) bump(gemsEl);
        streakEl.dataset.v = String(streak);
        gemsEl.dataset.v = String(gems);

        // شعله‌ی طلایی برای استریک بالا
        const icon = streakEl.querySelector('.hud-chip__icon');
        if (icon) icon.textContent = streak >= 30 ? '🌟' : streak >= 7 ? '🔥' : streak >= 3 ? '🔥' : '🕯️';
    }

    function bump(el) {
        if (!el) return;
        el.classList.remove('bump');
        void el.offsetWidth; // restart animation
        el.classList.add('bump');
    }

    async function refresh() {
        if (!mounted && !ensureMountPoint()) return;
        const uid = getUserId();
        if (!uid) return;
        try {
            const r = await fetch(`/api/learn/summary?user_id=${uid}&_=${Date.now()}`, {
                credentials: 'same-origin',
                cache: 'no-store',
            });
            const j = await r.json();
            if (j && j.success) paint(j);
        } catch (e) { /* silent — HUD is best-effort */ }
    }

    window.HUD = { refresh, paint, bump };

    // رویدادهای داخلی: هر جا XP/الماس اضافه شد، hud:refresh بزن
    window.addEventListener('hud:refresh', refresh);
    window.addEventListener('user:login', refresh);
    window.addEventListener('grade:changed', refresh);
    document.addEventListener('DOMContentLoaded', () => {
        refresh();
        setTimeout(refresh, 700);
        setInterval(refresh, 90 * 1000);
    });
})();
