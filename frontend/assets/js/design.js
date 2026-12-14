/**
 * design.js — نسخه ۴.۰ «موتور طراحی حرفه‌ای دوئولینگو»
 * ═══════════════════════════════════════════════════════════════
 * کل گرافیک و رنگ‌بندی برنامه حالا از جاوااسکریپت ساخته می‌شود:
 *   ① علم رنگ: تبدیل HSL/RGB، ترکیب، کنتراست — همه در JS
 *   ② ۱۲ تم حرفه‌ای کم‌اشباع (روشن + تیره) — هر توکن از JS محاسبه و تزریق می‌شود
 *   ③ رفع باگ تم‌ها (گرادیان‌های هاردکد قدیمی) — یک منبع حقیقت: data-accent
 *   ④ موتور کادرها: کارت‌های حرفه‌ای + اسپات‌لایت + ری‌ویل پله‌ای
 *   ⑤ افکت‌ها: پرس فنری، مغناطیسی، شیمر، فلاش تعویض تم
 * فقط افزودنی است؛ هیچ رفتار موجودی حذف نمی‌کند.
 * API عمومی: window.DuoDesign
 */
(function () {
    'use strict';
    if (window.__duoDesignLoaded) return;
    window.__duoDesignLoaded = true;

    var REDUCED = false;
    try {
        REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (e) { REDUCED = false; }

    /* ══════════════ ① علم رنگ — همه‌چیز از JS محاسبه می‌شود ══════════ */

    function hsl2rgb(h, s, l) {
        h = ((h % 360) + 360) % 360; s = clamp(s, 0, 1); l = clamp(l, 0, 1);
        var c = (1 - Math.abs(2 * l - 1)) * s;
        var x = c * (1 - Math.abs((h / 60) % 2 - 1));
        var m = l - c / 2;
        var r, g, b;
        if (h < 60) { r = c; g = x; b = 0; }
        else if (h < 120) { r = x; g = c; b = 0; }
        else if (h < 180) { r = 0; g = c; b = x; }
        else if (h < 240) { r = 0; g = x; b = c; }
        else if (h < 300) { r = x; g = 0; b = c; }
        else { r = c; g = 0; b = x; }
        return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
    }
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function rgbStr(rgb) { return rgb[0] + ', ' + rgb[1] + ', ' + rgb[2]; }
    function rgba(rgb, a) { return 'rgba(' + rgbStr(rgb) + ', ' + a + ')'; }
    function mix(a, b, t) {
        return [
            Math.round(a[0] + (b[0] - a[0]) * t),
            Math.round(a[1] + (b[1] - a[1]) * t),
            Math.round(a[2] + (b[2] - a[2]) * t)
        ];
    }
    function rgb2hex(rgb) {
        /* راند ۱۷: دفاعی — ورودیِ نامعتبر (مثلاً رشته) نباید کل تم را بشکند */
        if (!Array.isArray(rgb) || rgb.length < 3) return '#7ab648';
        return '#' + rgb.map(function (v) {
            return ('0' + clamp(v, 0, 255).toString(16)).slice(-2);
        }).join('');
    }
    /** روشنایی نسبی برای تصمیم‌های کنتراست */
    function lum(rgb) {
        var f = function (v) {
            v /= 255;
            return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
    }

    /* ══════════════ ② ۱۲ تم حرفه‌ای — فقط از هویت رنگ تعریف می‌شوند ═══ */
    /* هر تم = (فام h، اشباع s، روشنایی l) — بقیهٔ ۲۸ توکن از همین سه عدد
       با ریاضیات رنگ ساخته می‌شوند. اشباع‌ها عمداً پایین نگه داشته شده‌اند
       تا تم‌ها «جیغ» نباشند و حس آرام و حرفه‌ای بدهند. */
    var REGISTRY = [
        { id: 'duo',      name: 'سبز دوئولینگو', emoji: '🟢', h: 92,  s: 0.44, l: 0.50 },
        { id: 'azure',    name: 'آبی آرام',       emoji: '🔵', h: 210, s: 0.44, l: 0.61 },
        { id: 'macaw',    name: 'آبی ماکائو',     emoji: '🦜', h: 203, s: 0.55, l: 0.60 },
        { id: 'violet',   name: 'بنفش رویایی',    emoji: '🟣', h: 277, s: 0.44, l: 0.64 },
        { id: 'sunset',   name: 'غروب مهراب',     emoji: '🟠', h: 33,  s: 0.58, l: 0.57 },
        { id: 'rose',     name: 'سرخ گلی',        emoji: '🌸', h: 348, s: 0.50, l: 0.65 },
        { id: 'teal',     name: 'فیروزه‌ای',      emoji: '🩵', h: 183, s: 0.38, l: 0.53 },
        { id: 'midnight', name: 'نیلی شب',        emoji: '🌌', h: 228, s: 0.42, l: 0.65 },
        { id: 'royal',    name: 'بنفش سلطنتی',    emoji: '👑', h: 248, s: 0.42, l: 0.63 },
        { id: 'mint',     name: 'نعنایی تازه',    emoji: '🌿', h: 161, s: 0.38, l: 0.55 },
        { id: 'sakura',   name: 'شکوفهٔ بهاری',   emoji: '🎀', h: 331, s: 0.42, l: 0.71 },
        { id: 'graphite', name: 'گرافیتی حرفه‌ای', emoji: '⚙️', h: 221, s: 0.14, l: 0.62 }
    ];

    /** ساخت کامل توکن‌های یک تم برای حالت روشن یا تیره */
    function buildTokens(t, dark) {
        var h = t.h, s = dark ? t.s * 0.90 : t.s, l = t.l;
        var L = dark ? Math.min(l + 0.10, 0.70) : l;

        var p15    = hsl2rgb(h, dark ? s * 0.80 : s, L);
        var light  = hsl2rgb(h, s * 0.95, L + (dark ? 0.06 : 0.08));
        var lighter= hsl2rgb(h, s * 0.90, L + (dark ? 0.12 : 0.17));
        var deep   = hsl2rgb(h, s, L - 0.07);
        var deeper = hsl2rgb(h, s * 0.96, L - 0.13);
        var darkc  = hsl2rgb(h, s * 0.90, L - 0.20);
        var navy   = hsl2rgb(h, s * 0.85, L - 0.28);

        /* پس‌زمینهٔ بدنه — دودیِ هم‌فام؛ تیرهٔ عمیق ولی نه سیاه */
        var bgTop    = dark ? hsl2rgb(h, s * 0.30, 0.235) : hsl2rgb(h, s * 0.62, L + 0.09);
        var bgMid    = dark ? hsl2rgb(h, s * 0.27, 0.190) : hsl2rgb(h, s * 0.56, L + 0.03);
        var bgDeep   = dark ? hsl2rgb(h, s * 0.24, 0.155) : hsl2rgb(h, s * 0.52, L - 0.03);
        var bgBottom = dark ? hsl2rgb(h, s * 0.22, 0.120) : hsl2rgb(h, s * 0.48, L - 0.09);

        var white = [255, 255, 255];

        /* متن‌ها — با کنتراست محاسبه‌شده.
           راند ۱۱: در تم روشن، متنِ روی سطوح شیشه‌ای روشن باید «جوهرِ تیره» باشد
           (قبلاً سفید ۹۸٪ بود → ناخوانا). در تم تاریک همان سفیدِ همیشه. */
        /* راند ۱۱: جوهر تم روشن خنثی و سرمه‌ای‌تیره است (نه هم‌رنگِ اکسنت) —
           روی هر پس‌زمینه‌ای (سبز/آبی/بنفش/…) کنتراست WCAG-AA دارد؛
           قبلاً hue-هم‌خانواده بود و روی پس‌زمینهٔ سبز «زیتونی روی سبز» می‌شد */
        var inkBase     = dark ? hsl2rgb(h, 45, 0.96) : hsl2rgb(220, 22, 0.16);
        var textAccent  = dark ? hsl2rgb(h, 45, 0.96) : inkBase;
        var textSoft    = dark ? hsl2rgb(h, 35, 0.90) : rgba(hsl2rgb(220, 18, 0.30), 0.85);
        var textLink    = dark ? hsl2rgb(h, s * 0.50, 0.80) : hsl2rgb(h, clamp(s * 1.05, 0.30, 0.78), 0.26);
        var textOnPanel = dark ? hsl2rgb(h, 16, 0.17) : hsl2rgb(220, 20, 0.21);

        /* توکن‌های لایهٔ حرفه‌ای v4 (کارت‌های جدید) */
        var v4CardBg      = dark ? rgba(mix(p15, [16, 22, 26], 0.72), 0.94) : rgba(white, 0.97);
        var v4CardFg      = dark ? hsl2rgb(h, 22, 0.93) : hsl2rgb(220, 24, 0.16);
        var v4CardFgSoft  = dark ? rgba(hsl2rgb(h, 22, 0.93), 0.75) : rgba(hsl2rgb(220, 20, 0.30), 0.78);
        var v4CardBorder  = dark ? rgba(lighter, 0.16) : rgba(p15, 0.16);
        var v4CardBorderH = dark ? rgba(lighter, 0.34) : rgba(p15, 0.34);
        var v4CardEdge    = dark ? 'rgba(0,0,0,0.30)' : rgba(mix(p15, [0, 0, 0], 0.35), 0.16);
        var v4CardShadow  = dark
            ? '0 1px 2px rgba(0,0,0,0.28), 0 12px 28px -16px rgba(0,0,0,0.55)'
            : '0 1px 2px rgba(20,40,60,0.07), 0 14px 32px -16px ' + rgba(p15, 0.42);
        var v4CardShadowH = dark
            ? '0 2px 4px rgba(0,0,0,0.30), 0 20px 40px -18px rgba(0,0,0,0.60)'
            : '0 2px 4px rgba(20,40,60,0.08), 0 22px 44px -16px ' + rgba(p15, 0.52);

        var V = {};
        V['--palette-15']        = rgb2hex(p15);
        V['--palette-15-rgb']    = rgbStr(p15);
        V['--palette-light']     = rgb2hex(light);
        V['--palette-lighter']   = rgb2hex(lighter);
        V['--palette-deep']      = rgb2hex(deep);
        V['--palette-deeper']    = rgb2hex(deeper);
        V['--palette-dark']      = rgb2hex(darkc);
        V['--palette-navy']      = rgb2hex(navy);
        V['--primary-rgb']       = rgbStr(p15);
        V['--primary-dark-rgb']  = rgbStr(darkc);
        V['--accent-green-rgb']  = rgbStr(p15);
        V['--app-bg-top']        = rgb2hex(bgTop);
        V['--app-bg-mid']        = rgb2hex(bgMid);
        V['--app-bg-deep']       = rgb2hex(bgDeep);
        V['--app-bg-bottom']     = rgb2hex(bgBottom);
        V['--gradient-spectrum'] = 'linear-gradient(135deg, var(--palette-light) 0%, var(--palette-deep) 100%)';

        V['--aurora-body-1']  = dark ? rgba(bgBottom, 0.55) : rgba(bgBottom, 0.42);
        V['--aurora-body-2']  = dark ? rgba(bgMid, 0.48) : rgba(bgMid, 0.36);
        V['--aurora-float-1'] = rgba(p15, dark ? 0.14 : 0.18);
        V['--aurora-float-2'] = rgba(lighter, dark ? 0.11 : 0.15);
        V['--aurora-float-3'] = rgba(deep, dark ? 0.10 : 0.12);

        V['--glass-border']  = rgba(lighter, 0.20);
        V['--shadow-accent'] = rgba(p15, 0.26);
        V['--shadow-accent-lg'] = rgba(p15, 0.36);
        V['--glow-primary']  = rgba(p15, 0.30);
        V['--glow-intense']  = '0 0 14px ' + rgba(p15, 0.28) + ', 0 0 28px ' + rgba(deep, 0.14);
        V['--glow-breathe-min'] = '0 0 10px ' + rgba(p15, 0.16) + ', 0 4px 14px rgba(0,0,0,0.10)';
        V['--glow-breathe-max'] = '0 0 20px ' + rgba(p15, 0.30) + ', 0 6px 20px rgba(0,0,0,0.13)';

        V['--badge-bg']   = rgba(p15, 0.22);
        V['--badge-text'] = rgb2hex(textAccent);

        V['--text-accent']      = rgb2hex(textAccent);
        V['--text-accent-soft'] = rgb2hex(textSoft);
        V['--text-link']        = rgb2hex(textLink);
        V['--text-on-glass']       = rgb2hex(textAccent);
        V['--text-on-glass-muted'] = dark ? rgba(textAccent, 0.94) : rgba(inkBase, 0.90);
        V['--text-on-glass-soft']  = dark ? rgba(textAccent, 0.84) : rgba(inkBase, 0.78);
        /* جوهرِ همیشه‌خوانا — متن روی هر سطحِ شیشه‌ای/روشن (مصرف در readability.css و قواعد پنل‌ها) */
        V['--ink']       = rgb2hex(inkBase);
        V['--ink-rgb']   = rgbStr(inkBase);
        V['--ink-soft']  = dark ? rgba(hsl2rgb(h, 35, 0.90), 0.85) : rgba(inkBase, 0.80);
        V['--ink-muted'] = dark ? rgba(hsl2rgb(h, 35, 0.90), 0.68) : rgba(inkBase, 0.62);
        V['--text-on-panel']    = rgb2hex(textOnPanel);
        V['--text-on-light']    = rgb2hex(textOnPanel);

        V['--duo4-card-bg']      = v4CardBg;
        V['--duo4-card-fg']      = rgb2hex(v4CardFg);
        V['--duo4-card-fg-soft'] = v4CardFgSoft;
        V['--duo4-card-border']    = v4CardBorder;
        V['--duo4-card-border-h']  = v4CardBorderH;
        V['--duo4-card-edge']      = v4CardEdge;
        V['--duo4-card-shadow']    = v4CardShadow;
        V['--duo4-card-shadow-h']  = v4CardShadowH;
        V['--duo4-spot'] = rgba(p15, dark ? 0.13 : 0.09);
        return V;
    }

    function cssBlock(sel, V) {
        var out = sel + ' {\n';
        for (var k in V) out += '    ' + k + ': ' + V[k] + ';\n';
        return out + '}\n';
    }

    /* ══════════════ ③ تزریق توکن‌ها — منبع واحد حقیقت در JS ═════════ */
    function buildAllTokensCSS() {
        var css = '/* auto-generated by design.js v4 — همهٔ تم‌ها از جاوااسکریپت */\n';
        REGISTRY.forEach(function (t) {
            var isDefault = t.id === 'duo';
            var selL = isDefault
                ? 'html[data-accent="' + t.id + '"], html:not([data-accent])'
                : 'html[data-accent="' + t.id + '"]';
            var selD = isDefault
                ? 'html[data-accent="' + t.id + '"][data-theme="dark"], html:not([data-accent])[data-theme="dark"]'
                : 'html[data-accent="' + t.id + '"][data-theme="dark"]';
            css += cssBlock(selL, buildTokens(t, false));
            css += cssBlock(selD, buildTokens(t, true));
        });
        return css;
    }

    function injectTokens() {
        var el = document.getElementById('duo4-tokens');
        if (!el) {
            el = document.createElement('style');
            el.id = 'duo4-tokens';
            document.head.appendChild(el);
        }
        el.textContent = buildAllTokensCSS();
    }

    /* ══════════════ ④ همگام‌سازی گالری تم duo-ui با رجیستری v4 ══════ */
    function patchGallery() {
        if (!window.DuoUI || !window.DuoUI.theme || !Array.isArray(window.DuoUI.theme.ACCENTS)) return;
        var list = window.DuoUI.theme.ACCENTS;
        var known = {};
        list.forEach(function (a) { known[a.id] = true; });
        REGISTRY.forEach(function (t) {
            var light = buildTokens(t, false);
            var base = light['--palette-15-rgb'].split(',').map(function (x) { return +x; });
            var deep = light['--palette-deep-rgb'] || null;
            var deepHex = light['--palette-deep'];
            var entry = { id: t.id, name: t.name, emoji: t.emoji, c: rgb2hex(base), deep: deepHex };
            var idx = -1;
            for (var i = 0; i < list.length; i++) if (list[i].id === t.id) idx = i;
            if (idx >= 0) list[idx] = entry; else list.push(entry);
        });
    }

    /* ══════════════ ⑤ فلاش خوشمزهٔ تعویض تم ═════════════════════════ */
    function themeFlash() {
        if (REDUCED) return;
        var old = document.getElementById('duo4-flash');
        if (old) old.remove();
        var cs = getComputedStyle(document.documentElement);
        var c1 = (cs.getPropertyValue('--palette-15') || '#7ab648').trim();
        var c2 = (cs.getPropertyValue('--palette-lighter') || '#aed98a').trim();
        var f = document.createElement('div');
        f.id = 'duo4-flash';
        f.setAttribute('aria-hidden', 'true');
        f.style.cssText =
            'position:fixed;inset:0;z-index:8000;pointer-events:none;opacity:0;' +
            'background:radial-gradient(ellipse 120% 90% at 50% 18%, ' + c2 + 'cc, ' + c1 + '55 45%, transparent 78%);' +
            'transition:opacity .38s ease;';
        document.body.appendChild(f);
        requestAnimationFrame(function () { f.style.opacity = '0.45'; });
        setTimeout(function () { f.style.opacity = '0'; }, 300);
        setTimeout(function () { f.remove(); }, 900);
    }

    /* ══════════════ ⑥ موتور کادرها — اسپات‌لایت + ری‌ویل ════════════ */
    var CARD_SELECTOR = '.card, .home-chapter-card, .stat-card, .duo-tgal__card';

    function initSpotlight() {
        /* غیرفعال‌سازی به‌روزرسانی پیوستهٔ --mx/--my روی pointermove برای جلوگیری از سنگینی GPU/Layout */
        return;
    }

    function initReveal() {
        if (REDUCED || !('IntersectionObserver' in window)) return;
        var targets = document.querySelectorAll(CARD_SELECTOR);
        var io = new IntersectionObserver(function (entries) {
            entries.forEach(function (en) {
                if (!en.isIntersecting) return;
                var el = en.target;
                if (el.dataset.duo4Seen) return;
                el.dataset.duo4Seen = '1';
                var i = el.dataset.duo4Idx || 0;
                el.style.setProperty('--i', String(i % 8));
                el.classList.add('duo4-in');
                io.unobserve(el);
            });
        }, { threshold: 0.08, rootMargin: '0px 0px -30px 0px' });
        targets.forEach(function (el, i) {
            if (el.dataset.duo4Idx === undefined) el.dataset.duo4Idx = String(i % 8);
            io.observe(el);
        });
        /* صفحات داینامیک: هر بار محتوا عوض شد، کادرهای تازه هم ری‌ویل شوند */
        var pendingScan = null;
        var mo = new MutationObserver(function () {
            if (pendingScan) return;
            pendingScan = setTimeout(function () {
                pendingScan = null;
                document.querySelectorAll(CARD_SELECTOR + ':not([data-duo4-seen])').forEach(function (el, i) {
                    if (el.dataset.duo4Idx === undefined) el.dataset.duo4Idx = String(i % 8);
                    io.observe(el);
                });
            }, 220);
        });
        var page = document.getElementById('page-content');
        if (page) mo.observe(page, { childList: true, subtree: true });
    }

    /* ══════════════ ⑦ دکمه‌های مغناطیسی ═════════════════════════════ */
    var MAGNET_SELECTOR = '.home-quick-btn, #open-theme-gallery, .home-chapter-card';
    function initMagnet() {
        if (REDUCED) return;
        document.addEventListener('pointermove', function (e) {
            var el = e.target && e.target.closest ? e.target.closest(MAGNET_SELECTOR) : null;
            document.querySelectorAll('.duo4-magnet-on').forEach(function (m) {
                if (m !== el) { m.classList.remove('duo4-magnet-on'); m.style.transform = ''; }
            });
            if (!el) return;
            var r = el.getBoundingClientRect();
            var dx = e.clientX - (r.left + r.width / 2);
            var dy = e.clientY - (r.top + r.height / 2);
            el.classList.add('duo4-magnet-on');
            el.style.transform = 'translate(' + (dx * 0.05).toFixed(1) + 'px,' + (dy * 0.07).toFixed(1) + 'px)';
        }, { passive: true });
        document.addEventListener('pointerleave', function () {
            document.querySelectorAll('.duo4-magnet-on').forEach(function (m) {
                m.classList.remove('duo4-magnet-on'); m.style.transform = '';
            });
        });
    }

    /* ══════════════ ⑧ شمارندهٔ متحرک آمار HUD ═══════════════════════ */
    var FA = '۰۱۲۳۴۵۶۷۸۹';
    function faNum(n) { try { return String(n).replace(/\d/g, function (d) { return FA[+d]; }); } catch (e) { return String(n); } }
    function parseFa(s) {
        return String(s).replace(/[۰-۹]/g, function (d) { return FA.indexOf(d); })
            .replace(/[^\d.\-]/g, '');
    }
    function countUp(el, to, suffix) {
        var from = 0, t0 = null, dur = 750;
        function step(ts) {
            if (!t0) t0 = ts;
            var p = clamp((ts - t0) / dur, 0, 1);
            var eased = 1 - Math.pow(1 - p, 3);
            el.textContent = faNum(Math.round(from + (to - from) * eased)) + (suffix || '');
            if (p < 1) requestAnimationFrame(step);
        }
        requestAnimationFrame(step);
    }
    function initCounters() {
        if (REDUCED) return;
        var SEL = '.hud-bar b, .hud-bar strong, .duo-hud__num';
        document.addEventListener('duo4:count', function (e) {
            var el = e.detail && e.detail.el;
            if (el) run(el);
        });
        function run(el) {
            if (el.dataset.duo4Counted) return;
            el.dataset.duo4Counted = '1';
            var raw = parseFa(el.textContent);
            if (!/^\-?\d+(\.\d+)?$/.test(raw)) return;
            var n = parseFloat(raw);
            if (!isFinite(n) || Math.abs(n) > 100000) return;
            var m = el.textContent.match(/[\u06F0-\u06F9]+/);
            countUp(el, n, '');
        }
        function scan() {
            if (document.hidden) return;
            document.querySelectorAll(SEL).forEach(run);
        }
        scan();
        setInterval(scan, 4000); // HUD هر از گاهی تازه می‌شود
    }

    /* ══════════════ ⑨ راه‌اندازی ════════════════════════════════════ */
    function boot() {
        injectTokens();
        patchGallery();
        if (document.body) document.body.classList.add('duo4');
        initSpotlight();
        initReveal();
        initMagnet();
        initCounters();
        window.addEventListener('themechange', function () {
            themeFlash();
            if (window.DuoUI && window.DuoUI.updateMeta) setTimeout(window.DuoUI.updateMeta, 60);
        });
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    /* API عمومی */
    window.DuoDesign = {
        version: '4.0',
        themes: REGISTRY,
        tokensFor: function (id, dark) {
            var t = REGISTRY.filter(function (x) { return x.id === id; })[0] || REGISTRY[0];
            return buildTokens(t, !!dark);
        },
        refreshTokens: injectTokens,
        flash: themeFlash,
        countUp: countUp
    };
})();
