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
        { id: 'duo',      name: 'سبز طوطی', emoji: '🟢', h: 96,  s: 0.52, l: 0.40 },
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

        /* راند ۳ (دیزاین‌سیستم): پس‌زمینهٔ «کاغذ خنثی» — رنگ برند فقط اکسنت است،
           نه شست‌وشوی اشباع روی کل صفحه. ته‌رنگ بسیار ملایم از فام تم می‌ماند. */
        var bgTop    = dark ? hsl2rgb(h, 0.16, 0.085) : hsl2rgb(h, 0.20, 0.968);
        var bgMid    = dark ? hsl2rgb(h, 0.15, 0.075) : hsl2rgb(h, 0.18, 0.955);
        var bgDeep   = dark ? hsl2rgb(h, 0.14, 0.065) : hsl2rgb(h, 0.16, 0.940);
        var bgBottom = dark ? hsl2rgb(h, 0.13, 0.055) : hsl2rgb(h, 0.15, 0.928);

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
        var v4CardBg      = dark ? hsl2rgb(h, 0.14, 0.115) : white;
        var v4CardFg      = dark ? hsl2rgb(h, 22, 0.93) : hsl2rgb(220, 24, 0.16);
        var v4CardFgSoft  = dark ? rgba(hsl2rgb(h, 22, 0.93), 0.75) : rgba(hsl2rgb(220, 20, 0.30), 0.78);
        var v4CardBorder  = dark ? 'rgba(255,255,255,0.10)' : 'rgba(23,33,27,0.10)';
        var v4CardBorderH = dark ? rgba(lighter, 0.38) : rgba(p15, 0.45);
        var v4CardEdge    = dark ? 'rgba(0,0,0,0.30)' : rgba(mix(p15, [0, 0, 0], 0.35), 0.16);
        var v4CardShadow  = dark
            ? '0 1px 2px rgba(0,0,0,0.28), 0 12px 28px -16px rgba(0,0,0,0.55)'
            : '0 1px 2px rgba(23,33,27,0.06), 0 10px 28px -18px rgba(23,33,27,0.28)';
        var v4CardShadowH = dark
            ? '0 2px 4px rgba(0,0,0,0.30), 0 20px 40px -18px rgba(0,0,0,0.60)'
            : '0 2px 4px rgba(23,33,27,0.07), 0 18px 38px -18px rgba(23,33,27,0.32)';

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

        /* هاله/درخشش تقریباً خاموش — سطح تخت و حرفه‌ای */
        V['--aurora-body-1']  = 'rgba(0,0,0,0)';
        V['--aurora-body-2']  = 'rgba(0,0,0,0)';
        V['--aurora-float-1'] = rgba(p15, dark ? 0.05 : 0.04);
        V['--aurora-float-2'] = rgba(lighter, dark ? 0.04 : 0.03);
        V['--aurora-float-3'] = rgba(deep, dark ? 0.04 : 0.03);

        V['--glass-border']  = dark ? 'rgba(255,255,255,0.10)' : 'rgba(23,33,27,0.10)';
        V['--shadow-accent'] = 'rgba(23,33,27,0.10)';
        V['--shadow-accent-lg'] = 'rgba(23,33,27,0.14)';
        V['--glow-primary']  = rgba(p15, 0.18);
        V['--glow-intense']  = '0 1px 2px rgba(23,33,27,0.08), 0 8px 24px -12px rgba(23,33,27,0.22)';
        V['--glow-breathe-min'] = '0 1px 2px rgba(23,33,27,0.07)';
        V['--glow-breathe-max'] = '0 2px 6px rgba(23,33,27,0.10)';

        V['--badge-bg']   = rgba(p15, dark ? 0.24 : 0.14);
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
        V['--duo4-spot'] = 'rgba(0,0,0,0)';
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
        return; /* راند ۳: فلاش تمام‌صفحه حذف */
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
        return; /* راند ۳: دکمهٔ مغناطیسی حذف — حرکت فقط ظریف و معنادار */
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

/* ═══════════════════════════════════════════════════════════════════
   راند ۳ — سیستم آیکون SVG (جایگزین ایموجی در پوستهٔ برنامه)
   آیکون خطی یکدست ۲۴×۲۴، stroke=currentColor. ایموجی فقط داخل محتوای
   آموزشی/جشن می‌ماند؛ ناوبری و کروم برنامه حرفه‌ای و یکدست می‌شود.
   API: window.DSIcon(name, cls) → رشتهٔ SVG
   ═══════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';
    if (window.__dsIconsLoaded) return;
    window.__dsIconsLoaded = true;

    var P = {
        home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/>',
        route: '<circle cx="6" cy="19" r="3"/><circle cx="18" cy="5" r="3"/><path d="M9 19h7a3 3 0 0 0 0-6H8a3 3 0 0 1 0-6h1"/>',
        refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/>',
        clipboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4a3 3 0 0 1 6 0"/><path d="m9 14 2 2 4-4"/>',
        calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
        pencil: '<path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
        ruler: '<path d="M3 17 17 3l4 4L7 21Z"/><path d="m8 16 1.5 1.5M11 13l1.5 1.5M14 10l1.5 1.5"/>',
        chart: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
        trophy: '<path d="M8 21h8M12 17v4M7 4h10v6a5 5 0 0 1-10 0Z"/><path d="M7 6H4a2 2 0 0 0 2 4h1M17 6h3a2 2 0 0 1-2 4h-1"/>',
        calculator: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M8 6h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 19h.01M12 19h.01M16 19h.01"/>',
        flask: '<path d="M10 2v6L4.5 18a2 2 0 0 0 1.8 3h11.4a2 2 0 0 0 1.8-3L14 8V2"/><path d="M8.5 2h7M7 15h10"/>',
        gamepad: '<rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 11v4M5 13h4"/><circle cx="16" cy="11.5" r=".6" fill="currentColor"/><circle cx="18.5" cy="14" r=".6" fill="currentColor"/>',
        message: '<path d="M21 12a8 8 0 0 1-8 8H4l-1 1V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8Z"/><path d="M8.5 11h.01M12.5 11h.01M16.5 11h.01"/>',
        atom: '<circle cx="12" cy="12" r="1.6"/><ellipse cx="12" cy="12" rx="10" ry="4.2"/><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4.2" transform="rotate(120 12 12)"/>',
        help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5A2.5 2.5 0 1 1 12 12.5V14"/><path d="M12 17h.01"/>',
        info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
        users: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-3.3 2.7-5 6-5s6 1.7 6 5"/><path d="M16 5a3.5 3.5 0 0 1 0 6.6M18.5 15.3c1.6.7 2.5 2.2 2.5 4.7"/>',
        shield: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6Z"/><path d="m9 12 2 2 4-4"/>',
        moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z"/>',
        palette: '<circle cx="12" cy="12" r="9"/><circle cx="8" cy="10" r="1" fill="currentColor"/><circle cx="12" cy="7.5" r="1" fill="currentColor"/><circle cx="16" cy="10" r="1" fill="currentColor"/><path d="M12 21c4 0 9-2.5 9-7"/>',
        volume: '<path d="M4 9v6h4l5 4V5L8 9Z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
        globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
        logout: '<path d="M9 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3"/><path d="m16 17 5-5-5-5M21 12H9"/>',
        menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
        maximize: '<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>',
        bell: '<path d="M18 9a6 6 0 1 0-12 0c0 6-2 7-2 7h16s-2-1-2-7"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>',
        flame: '<path d="M12 22c4.4 0 7-2.8 7-6.8 0-3-1.8-5-3.2-6.7C14.3 6.7 13 5 13 2c-3 2-5 4.8-5 8-1-.6-1.8-1.5-2.3-2.8C4.7 8.9 5 10.6 5 12.5 5 18 8 22 12 22Z"/>',
        star: '<path d="m12 3 2.7 5.6 6.1.8-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.4l6.1-.8Z"/>',
        gem: '<path d="M7 3h10l4 6-9 12L3 9Z"/><path d="M3 9h18M12 21 8.5 9 12 3l3.5 6Z"/>',
        target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
        lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
        book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5Z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
        medal: '<circle cx="12" cy="14" r="5"/><path d="m8.5 9.5-3-7h4l2.5 4 2.5-4h4l-3 7"/><path d="m10.5 14 1.2 1.2 2-2.2"/>',
        x: '<path d="M5 5l14 14M19 5L5 19"/>',
        check: '<path d="m4 12.5 5 5L20 6.5"/>',
        pen: '<path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
        eraser: '<path d="m7 21-4.3-4.3a2 2 0 0 1 0-2.8L12 4.6a2 2 0 0 1 2.8 0l5.6 5.6a2 2 0 0 1 0 2.8L13 20.4"/><path d="M7 21h13"/>',
        undo: '<path d="M8 5 4 9l4 4"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
        trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
        heart: '<path d="M12 20.5C7 16.5 3.5 13.3 3.5 9.6A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8.5 2.9c0 3.7-3.5 6.9-8.5 10.9Z"/>',
        zap: '<path d="M13 2 4 14h6l-1 8 9-12h-6Z"/>',
        sparkles: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z"/><path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8Z"/>',
        eye: '<path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7Z"/><circle cx="12" cy="12" r="3"/>',
        timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5M9 2h6"/>',
        download: '<path d="M12 3v12m0 0 4.5-4.5M12 15 7.5 10.5"/><path d="M4 19h16"/>',
        send: '<path d="M21 3 10 14M21 3l-7 18-4-7-7-4Z"/>'
    };

    function icon(name, cls) {
        var body = P[name] || P.sparkles;
        return '<svg class="ds-ico' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" ' +
            'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ' +
            'aria-hidden="true" focusable="false">' + body + '</svg>';
    }
    window.DSIcon = icon;

    var PAGE_ICON = {
        home: 'home', learn: 'route', review: 'refresh', tasks: 'clipboard',
        myplanner: 'calendar', quiz: 'pencil', proofs: 'ruler', prediction: 'chart',
        challenges: 'trophy', solver: 'calculator', mathlab: 'flask', games: 'gamepad',
        game: 'message', others: 'atom', help: 'help', about: 'info',
        teacherpanel: 'users', adminpanel: 'shield', olympiad: 'medal', worksheet: 'clipboard'
    };
    var ID_ICON = {
        'theme-toggle': 'moon', 'open-theme-gallery': 'palette', 'sound-toggle': 'volume',
        'open-web-btn': 'globe', 'install-app-btn': 'download',
        'sidebar-toggle': 'menu', 'fullscreen-btn': 'maximize',
        'pomo-toggle-btn': 'timer', 'live-gemini-btn': 'message'
    };
    /* ایموجی آغازین متن دکمه را حذف می‌کند (متن فارسی می‌ماند) */
    var EMOJI_LEAD = /^[\s\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}\u{2139}☰⛶✖✔]+/u;

    function stripLeadEmoji(btn) {
        for (var i = 0; i < btn.childNodes.length; i++) {
            var n = btn.childNodes[i];
            if (n.nodeType === 3 && n.textContent.trim()) {
                n.textContent = n.textContent.replace(EMOJI_LEAD, '');
                return;
            }
            if (n.nodeType === 1 && !n.classList.contains('menu-sub') && !n.classList.contains('ds-ico-wrap')) {
                /* متن داخل اسپن برچسب */
                if (n.textContent.trim()) { n.textContent = n.textContent.replace(EMOJI_LEAD, ''); return; }
            }
        }
    }

    function decorateBtn(btn) {
        if (!btn || btn.dataset.dsIcon) return;
        var name = PAGE_ICON[btn.dataset.page] || ID_ICON[btn.id] ||
            (btn.classList.contains('logout-btn') ? 'logout' : null);
        if (!name) return;
        btn.dataset.dsIcon = name;
        stripLeadEmoji(btn);
        var wrap = document.createElement('span');
        wrap.className = 'ds-ico-wrap';
        wrap.innerHTML = icon(name);
        btn.insertBefore(wrap, btn.firstChild);
    }

    function sweep() {
        document.querySelectorAll('.sidebar .menu-btn, .topbar .icon-btn').forEach(decorateBtn);
        /* نوار پایین موبایل */
        document.querySelectorAll('#mobile-nav .mnav-tab').forEach(function (tab) {
            var slot = tab.querySelector('.mnav-tab__icon');
            if (!slot || slot.dataset.dsIcon) return;
            var page = tab.getAttribute('data-mnav-page');
            var name = page === '__more__' ? 'menu' : (PAGE_ICON[page] || 'home');
            slot.dataset.dsIcon = name;
            slot.innerHTML = icon(name);
        });
        /* تب‌ها و آمار مسیر یادگیری */
        document.querySelectorAll('.learn-tab').forEach(function (tab) {
            if (tab.dataset.dsIcon) return;
            var name = tab.classList.contains('learn-tab--sampad') ? 'medal'
                : tab.classList.contains('learn-tab--book') ? 'book' : 'route';
            tab.dataset.dsIcon = name;
            stripLeadEmoji(tab);
            var lock = tab.querySelector('.learn-tab__lock');
            if (lock) lock.innerHTML = icon('lock', 'ds-ico--sm');
            tab.insertAdjacentHTML('afterbegin', '<span class="ds-ico-wrap">' + icon(name) + '</span>');
        });
        document.querySelectorAll('.hud-chip__icon').forEach(function (el) {
            if (el.dataset.dsIcon) return;
            var chip = el.closest('.hud-chip');
            var name = chip && chip.classList.contains('hud-chip--gems') ? 'gem' : 'flame';
            el.dataset.dsIcon = name;
            el.innerHTML = icon(name);
        });
        var bell = document.getElementById('notif-bell-btn');
        if (bell && !bell.dataset.dsIcon) {
            bell.dataset.dsIcon = 'bell';
            var slot = bell.querySelector('span[aria-hidden="true"]');
            if (slot) slot.innerHTML = icon('bell');
            else bell.insertAdjacentHTML('afterbegin', '<span class="ds-ico-wrap">' + icon('bell') + '</span>');
        }
        document.querySelectorAll('.learn-stat .ico').forEach(function (el) {
            if (el.dataset.dsIcon) return;
            var parent = el.closest('.learn-stat');
            var name = !parent ? 'star'
                : parent.classList.contains('learn-stat--streak') ? 'flame'
                : parent.classList.contains('learn-stat--xp') ? 'star'
                : parent.classList.contains('learn-stat--gems') ? 'gem' : 'target';
            el.dataset.dsIcon = name;
            el.innerHTML = icon(name);
        });
    }

    var pending = null;
    function schedule() {
        if (pending) return;
        pending = setTimeout(function () { pending = null; try { sweep(); } catch (e) { /* noop */ } }, 120);
    }
    function boot() {
        sweep();
        if ('MutationObserver' in window && document.body) {
            new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });
        }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();
})();
