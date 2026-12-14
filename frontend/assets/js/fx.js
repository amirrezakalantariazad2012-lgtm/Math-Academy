/**
 * fx.js — جلوه‌های بصری (celebration effects)
 * confetti | XP popups | heart loss FX | gem burst
 * هیچ وابستگی خارجی ندارد؛ سبک و بدون صدا.
 */
(function () {
    'use strict';

    if (window.__fxLoaded) return;
    window.__fxLoaded = true;

    let canvas = null;
    let ctx = null;
    let particles = [];
    let rafId = null;

    const DUO_COLORS = ['#7ab648', '#6fb1e0', '#e8c35a', '#d99a4a', '#b98ae6', '#e07a6a'];

    function ensureCanvas() {
        if (canvas) return canvas;
        canvas = document.createElement('canvas');
        canvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:999;';
        document.body.appendChild(canvas);
        ctx = canvas.getContext('2d');
        resize();
        window.addEventListener('resize', resize);
        return canvas;
    }

    function resize() {
        if (!canvas) return;
        canvas.width = window.innerWidth;
        canvas.height = window.innerHeight;
    }

    function loop() {
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        particles = particles.filter(p => p.life > 0);
        if (!particles.length) {
            cancelAnimationFrame(rafId);
            rafId = null;
            return;
        }
        for (const p of particles) {
            p.vy += p.gravity;
            p.x += p.vx;
            p.y += p.vy;
            p.rot += p.vr;
            p.life -= 1;
            ctx.save();
            ctx.globalAlpha = Math.max(0, Math.min(1, p.life / 40));
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.fillStyle = p.color;
            const w = p.w * (0.6 + 0.4 * Math.sin(p.life / 6));
            ctx.fillRect(-w / 2, -p.h / 2, w, p.h);
            ctx.restore();
        }
        rafId = requestAnimationFrame(loop);
    }

    function spawn(x, y, count, opts) {
        ensureCanvas();
        opts = opts || {};
        for (let i = 0; i < count; i++) {
            particles.push({
                x: x,
                y: y,
                vx: (Math.random() - 0.5) * (opts.spread || 11),
                vy: (Math.random() * -1) * (opts.power || 9) - 3,
                gravity: 0.32 + Math.random() * 0.12,
                rot: Math.random() * Math.PI * 2,
                vr: (Math.random() - 0.5) * 0.3,
                w: 6 + Math.random() * 8,
                h: 8 + Math.random() * 8,
                color: opts.colors ? opts.colors[i % opts.colors.length] : DUO_COLORS[i % DUO_COLORS.length],
                life: 70 + Math.random() * 50,
            });
        }
        if (!rafId) rafId = requestAnimationFrame(loop);
    }

    /** بارش کونفتی از بالای صفحه (جشن پایان درس) */
    function confetti(durationMs) {
        const dur = durationMs || 1600;
        const start = Date.now();
        (function burst() {
            if (Date.now() - start > dur) return;
            spawn(Math.random() * window.innerWidth, -10, 14, { power: 4, spread: 7 });
            setTimeout(burst, 180);
        })();
    }

    /** انفجار از یک نقطه (روی دکمه یا گره) */
    function burstAtElement(el, count) {
        if (!el) return;
        const r = el.getBoundingClientRect();
        spawn(r.left + r.width / 2, r.top + r.height / 2, count || 26, { power: 11, spread: 13 });
    }

    /** پاپ‌آپ XP: «+۲۰ XP» بالای صفحه */
    function xpPopup(text, xPct, yPct) {
        const el = document.createElement('div');
        el.className = 'fx-xp-popup';
        el.textContent = text;
        el.style.right = (xPct != null ? xPct : 50) + '%';
        el.style.top = (yPct != null ? yPct : 26) + '%';
        el.style.transform = 'translateX(50%)';
        document.body.appendChild(el);
        setTimeout(() => el.remove(), 1300);
    }

    function gemsBurst(el) {
        burstAtElement(el, 18);
        xpPopup('💎 +جواهر', 50, 34);
    }

    /* ───────────── ارتقای سری ۲ — افکت‌های جدید (فقط افزودن) ───────────── */

    /** حلقه‌ی نور شعاعی (برای Level-Up) */
    function ensureRingLayer() {
        let layer = document.getElementById('fx-ring-layer');
        if (layer) return layer;
        layer = document.createElement('div');
        layer.id = 'fx-ring-layer';
        layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:998;overflow:hidden;';
        document.body.appendChild(layer);
        return layer;
    }

    function ringBurst(xPct, yPct, color) {
        const layer = ensureRingLayer();
        const ring = document.createElement('div');
        const size = 60;
        ring.style.cssText = `position:absolute;left:${xPct}%;top:${yPct}%;width:${size}px;height:${size}px;` +
            'border-radius:50%;border:6px solid ' + (color || '#e8c35a') + ';' +
            'transform:translate(50%,-50%) scale(0.2);opacity:0.95;transition:transform 0.9s cubic-bezier(0.2,0.9,0.3,1),opacity 0.9s ease;';
        layer.appendChild(ring);
        requestAnimationFrame(() => {
            ring.style.transform = 'translate(50%,-50%) scale(9)';
            ring.style.opacity = '0';
        });
        setTimeout(() => ring.remove(), 1000);
    }

    /** انفجار سطح: حلقه + کانفتی طلایی + پاپ‌آپ بزرگ */
    function levelUpBurst(levelTitle) {
        ensureCanvas();
        ringBurst(50, 34, '#e8c35a');
        ringBurst(50, 34, '#7ab648');
        spawn(window.innerWidth / 2, window.innerHeight * 0.34, 42, { power: 7, spread: 13, colors: ['#e8c35a', '#d99a4a', '#7ab648', '#6fb1e0'] });
        xpPopup(levelTitle ? ('🎉 ' + levelTitle) : '🎉 سطح بالا!', 50, 24);
        try { window.dispatchEvent(new CustomEvent('hud:refresh')); } catch (e) {}
    }

    /** بارش الماس از بالای صفحه */
    function gemShower(count) {
        ensureCanvas();
        const n = Math.max(8, Math.min(40, count || 18));
        for (let i = 0; i < n; i++) {
            setTimeout(() => {
                spawn(Math.random() * window.innerWidth, -12, 1, { power: 2.2, spread: 3, colors: ['#6fb1e0', '#58b7bc', '#7dd3fc'] });
            }, i * 90);
        }
    }

    /** موج شعله‌ی استریک — قاب صفحه قرمز-نارنجی می‌شود */
    function streakFire(days) {
        const overlay = document.createElement('div');
        overlay.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:997;' +
            'box-shadow: inset 0 0 120px rgba(255,120,0,0.55);opacity:0;transition:opacity 0.5s ease;';
        document.body.appendChild(overlay);
        requestAnimationFrame(() => { overlay.style.opacity = '1'; });
        setTimeout(() => { overlay.style.opacity = '0'; }, 900);
        setTimeout(() => overlay.remove(), 1500);
        xpPopup((days >= 30 ? '🌟 ' : '🔥 ') + faDigits(days) + ' روز پیاپی!', 50, 18);
    }

    function faDigits(n) {
        try { return String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[d]); } catch (e) { return String(n); }
    }

    /** کانفتی بزرگ پایان درس/یونیت — چند موج پشت هم */
    function megaConfetti() {
        ensureCanvas();
        let waves = 0;
        (function wave() {
            if (waves++ >= 4) return;
            spawn(Math.random() * window.innerWidth * 0.3, -10, 16, { power: 5, spread: 9 });
            spawn(window.innerWidth * (0.6 + Math.random() * 0.4), -10, 16, { power: 5, spread: 9 });
            setTimeout(wave, 420);
        })();
    }

    window.fx = {
        confetti: confetti,
        burstAtElement: burstAtElement,
        xpPopup: xpPopup,
        gemsBurst: gemsBurst,
        spawn: spawn,
        // جدید — سری ۲
        levelUpBurst: levelUpBurst,
        gemShower: gemShower,
        streakFire: streakFire,
        megaConfetti: megaConfetti,
        ringBurst: ringBurst,
    };
})();
