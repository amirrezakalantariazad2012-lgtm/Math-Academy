/**
 * duo-ui.js — نسخه ۳.۲ «دوئولینگوی خیلی خفن‌تر»
 * موتور جاوااسکریپتی طراحی: صدا، تشویق، موج لمس، آسمان ریاضی،
 * توست، گالری تم زنده و ترنزیشن صفحات.
 * فقط افزودنی است — هیچ رفتار موجودی را بازنویسی نمی‌کند.
 * API عمومی: window.DuoUI
 */
(function () {
    'use strict';
    if (window.DuoUI) return;

    var REDUCED = false;
    try {
        REDUCED = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch (e) { REDUCED = false; }

    function faNum(n) {
        try { return String(n).replace(/\d/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'[d]; }); }
        catch (e) { return String(n); }
    }

    /* ═══════════════ ① موتور صدا (WebAudio — بدون فایل، آفلاین) ═══════ */
    var Sound = (function () {
        /* راند ۴۰: موتور منفرد حذف شد — همهٔ صداها از SoundFX مرجع پخش می‌شود
           (سوییچ سایدبار حالا «کل» اپ را بی‌صدا می‌کند، نه فقط این ماژول را) */
        var KEY = 'duo-sound';
        /* مهاجرت: اگر کاربر قبلاً با کلید قدیمی خاموش کرده بود → استرِ SoundFX هم خاموش */
        try {
            if (localStorage.getItem(KEY) === '0' && localStorage.getItem('sfx_muted') == null) {
                localStorage.setItem('sfx_muted', '1');
            }
        } catch (e) {}
        function fx() { return window.SoundFX || null; }
        return {
            play: function (name) {
                var s = fx();
                if (!s) return;
                try { s.play(name); } catch (e) {}
            },
            toggle: function () {
                var s = fx();
                if (!s) return true;
                var nowMuted = s.toggle(); /* برمی‌گرداند وضعیتِ جدید */
                try { localStorage.setItem(KEY, nowMuted ? '0' : '1'); } catch (e) {}
                if (!nowMuted) s.play('pop');
                return !nowMuted;
            },
            isEnabled: function () {
                var s = fx();
                return s ? !s.muted() : true;
            }
        };
    })();

    /* ═══════════════ ② جملات تشویق دوئولینگویی ═══════════════ */
    var PRAISE = [
        'ایول! 🎉', 'دقیق و بدون خطا! 🎯', 'همین‌طور ادامه بده! ⚡',
        'مغز ریاضیت روشنه! 🧠', 'عالی بود! 🌟', 'چه حلِ قشنگی! 👏',
        'تو یه قهرمانی! 🏆', 'سلامت نفس! 😎', 'درست همینه! ✅',
        'ترکوندی! 🚀', 'حسابی دقیق! 💎', 'مثل یه حرفه‌ای! 🥇'
    ];
    var ENCOURAGE = [
        'نزدیک بود! 💪', 'اشتباه، پله‌ی موفقیته! 🌱', 'یه بار دیگه بزن! 🔁',
        'اشکالی نداره، یادگیری همینطوریه! 📚', 'تمرکز کن، می‌تونی! 🌟'
    ];

    var lastPraiseAt = 0;
    function maybePraise(kind) {
        var now = Date.now();
        if (now - lastPraiseAt < 4000) return; // اسپم نشود
        lastPraiseAt = now;
        var pool = kind === 'wrong' ? ENCOURAGE : PRAISE;
        var text = pool[Math.floor(Math.random() * pool.length)];
        DuoToast.show(text, kind === 'wrong' ? 'info' : 'success');
        try {
            if (window.Hoosha) {
                if (kind === 'wrong') window.Hoosha.sad(900);
                else window.Hoosha.happy(900);
            }
        } catch (e) {}
    }

    /* ═══════════════ ③ توست ═══════════════ */
    var DuoToast = (function () {
        var host = null;
        function ensure() {
            if (host) return host;
            host = document.createElement('div');
            host.className = 'duo-toast-host';
            host.setAttribute('role', 'status');
            document.body.appendChild(host);
            return host;
        }
        return {
            show: function (text, type, ms) {
                ensure();
                while (host.children.length >= 3) host.removeChild(host.firstChild);
                var el = document.createElement('div');
                el.className = 'duo-toast duo-toast--' + (type || 'info');
                var iconName = type === 'success' ? 'check' : type === 'error' ? 'x' : type === 'gold' ? 'trophy' : 'sparkles';
                var icon = (typeof window.DSIcon === 'function') ? window.DSIcon(iconName, 'ds-ico--sm') : '';
                el.innerHTML = '<span class="duo-toast__icon">' + icon + '</span><span></span>';
                el.lastChild.textContent = text; // امن — بدون HTML کاربر
                host.appendChild(el);
                setTimeout(function () {
                    el.classList.add('is-out');
                    setTimeout(function () { el.remove(); }, 320);
                }, ms || 2400);
            }
        };
    })();

    /* ═══════════════ ④ موج لمس (Ripple) ═══════════════ */
    var RIPPLE_SELECTOR = 'button, .card, .menu-btn, .icon-btn, .quiz-option-btn, .home-quick-btn, .home-chapter-card';
    document.addEventListener('pointerdown', function (e) {
        if (REDUCED) return;
        var target = e.target && e.target.closest ? e.target.closest(RIPPLE_SELECTOR) : null;
        if (!target) return;
        var rect = target.getBoundingClientRect();
        var d = Math.max(rect.width, rect.height) * 2.1;
        var rip = document.createElement('span');
        rip.className = 'duo-ripple';
        rip.style.width = rip.style.height = d + 'px';
        rip.style.left = (e.clientX - rect.left) + 'px';
        rip.style.top = (e.clientY - rect.top) + 'px';
        var pos = getComputedStyle(target).position;
        if (pos === 'static') {
            target.classList.add('duo-ripple-host');
        } else {
            var ov = getComputedStyle(target).overflow;
            if (ov === 'visible') target.classList.add('duo-ripple-host');
        }
        target.appendChild(rip);
        setTimeout(function () { rip.remove(); }, 700);
    }, { passive: true });

    /* ═══════════════ ⑤ آسمان ریاضی — نمادهای شناور پس‌زمینه ═════════ */
    var Sky = (function () {
        var layer = null;
        var SYMBOLS = ['＋', '−', '×', '÷', 'π', '√', '∞', '＝', 'Δ', 'Σ', '∫', 'θ', '%', '≠', '≈', '∠'];
        function build() {
            if (layer || REDUCED) return;
            if (!document.body) return;
            layer = document.createElement('div');
            layer.className = 'duo-sky';
            layer.setAttribute('aria-hidden', 'true');
            for (var i = 0; i < 16; i++) {
                var s = document.createElement('span');
                s.textContent = SYMBOLS[i % SYMBOLS.length];
                s.style.left = (4 + Math.random() * 92) + '%';
                s.style.fontSize = (18 + Math.random() * 30) + 'px';
                s.style.setProperty('--rot', Math.floor(Math.random() * 70 - 35) + 'deg');
                s.style.animationDuration = (16 + Math.random() * 18) + 's';
                s.style.animationDelay = (-Math.random() * 24) + 's';
                layer.appendChild(s);
            }
            document.body.appendChild(layer);
        }
        return { build: build };
    })();

    /* ═══════════════ ⑥ ترنزیشن صفحات + صدا ═══════════════ */
    window.addEventListener('fx:page', function () {
        Sound.play('pop');
        var content = document.getElementById('page-content');
        if (!content || REDUCED) return;
        var kids = content.children;
        for (var i = 0; i < kids.length; i++) {
            kids[i].classList.remove('duo-in');
            kids[i].style.setProperty('--i', String(Math.min(i, 8)));   // راند ۵۷: سقفِ تأخیر — صفحه‌های بلند نباید چند ثانیه «خالی» بمانند
            // force restart
            void kids[i].offsetWidth;
            kids[i].classList.add('duo-in');
        }
    });

    /* ═══════════════ ⑦ قلاب آزمون: درست/غلط → صدا + تشویق ═══════════ */
    document.addEventListener('click', function (e) {
        var opt = e.target && e.target.closest ? e.target.closest('.quiz-option-btn') : null;
        if (!opt || opt.disabled) return;
        // quiz.js ممکن است بین کلیک و بازخورد، دکمه‌ها را از نو بسازد؛
        // پس اندیس دکمهٔ کلیک‌شده را نگه می‌داریم و بعداً از نو جستجو می‌کنیم.
        var allNow = document.querySelectorAll('.quiz-option-btn');
        var idx = Array.prototype.indexOf.call(allNow, opt);
        setTimeout(function () {
            var fresh = document.querySelectorAll('.quiz-option-btn');
            var mine = (idx >= 0 && idx < fresh.length) ? fresh[idx] : null;
            var hit = null;
            if (mine && mine.classList.contains('quiz-option-correct')) hit = 'correct';
            else if (mine && mine.classList.contains('quiz-option-wrong')) hit = 'wrong';
            else if (opt.isConnected && opt.classList.contains('quiz-option-correct')) hit = 'correct';
            else if (opt.isConnected && opt.classList.contains('quiz-option-wrong')) hit = 'wrong';
            if (hit === 'correct') { Sound.play('correct'); maybePraise('correct'); }
            else if (hit === 'wrong') { Sound.play('wrong'); maybePraise('wrong'); }
        }, 180);
    }, true);

    /* ═══════════════ ⑧ گالری تم — نمایش زندهٔ تم‌ها ═══════════════ */
    var ThemeStore = (function () {
        var K_ACCENT = 'math-app-accent';
        var K_MODE = 'math-app-theme-mode';
        var K_THEME = 'math-app-theme';
        var media = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

        var ACCENTS = [
            { id: 'duo',    name: 'سبز دوئولینگو', emoji: '🟢', c: '#7ab648', deep: '#69a63e' },
            { id: 'azure',  name: 'آبی آسمانی',    emoji: '🔵', c: '#6d9bc9', deep: '#5c8ab9' },
            { id: 'macaw',  name: 'آبی ماکائو',    emoji: '🦜', c: '#6fb1e0', deep: '#4b97c4' },
            { id: 'violet', name: 'بنفش رویایی',   emoji: '🟣', c: '#a678cf', deep: '#9365bd' },
            { id: 'sunset', name: 'نارنجی غروب',   emoji: '🟠', c: '#d99a4a', deep: '#c88a3e' },
            { id: 'rose',   name: 'سرخ گلی',       emoji: '🌸', c: '#d97387', deep: '#c46377' },
            { id: 'teal',   name: 'فیروزه‌ای',     emoji: '🩵', c: '#58b7bc', deep: '#4a969b' }
        ];

        function getAccent() {
            try { return localStorage.getItem(K_ACCENT) || 'duo'; } catch (e) { return 'duo'; }
        }
        function getMode() {
            try { return localStorage.getItem(K_MODE) || localStorage.getItem(K_THEME) || 'light'; } catch (e) { return 'light'; }
        }
        function systemDark() { return !!(media && media.matches); }

        function apply() {
            var mode = getMode();
            var dark = mode === 'auto' ? systemDark() : mode === 'dark';
            // سازگار با theme.js موجود — همان کلید را می‌نویسد
            try { localStorage.setItem(K_THEME, dark ? 'dark' : 'light'); } catch (e) {}
            var html = document.documentElement;
            if (dark) html.setAttribute('data-theme', 'dark');
            else html.setAttribute('data-theme', 'light');
            var accent = getAccent();
            if (accent && accent !== 'none') html.setAttribute('data-accent', accent);
            else html.removeAttribute('data-accent');
            updateMeta();
            window.dispatchEvent(new CustomEvent('themechange', { detail: { theme: dark ? 'dark' : 'light', accent: accent, mode: mode } }));
        }

        function updateMeta() {
            var dark = document.documentElement.getAttribute('data-theme') === 'dark';
            var color = dark ? '#10181c' : '#ffffff';
            var v = getComputedStyle(document.documentElement).getPropertyValue('--app-bg-mid');
            if (v) color = v.trim();
            var meta = document.querySelector('meta[name="theme-color"]');
            if (!meta) {
                meta = document.createElement('meta');
                meta.setAttribute('name', 'theme-color');
                document.head.appendChild(meta);
            }
            meta.setAttribute('content', color);
        }

        function setAccent(id) {
            try { localStorage.setItem(K_ACCENT, id); } catch (e) {}
            apply();
            Sound.play('pop');
        }
        function setMode(mode) {
            try { localStorage.setItem(K_MODE, mode); } catch (e) {}
            apply();
            Sound.play('pop');
        }

        if (media && media.addEventListener) {
            media.addEventListener('change', function () { if (getMode() === 'auto') apply(); });
        }
        /** وقتی کاربر از دکمهٔ سریع «تم تیره» استفاده می‌کند، حالت را صریح کن */
        function syncQuickToggle(themeName) {
            try { localStorage.setItem(K_MODE, themeName === 'dark' ? 'dark' : 'light'); } catch (e) {}
            try { localStorage.setItem(K_THEME, themeName === 'dark' ? 'dark' : 'light'); } catch (e) {}
        }
        return {
            getAccent: getAccent, getMode: getMode, setAccent: setAccent, setMode: setMode,
            apply: apply, updateMeta: updateMeta, ACCENTS: ACCENTS, syncQuickToggle: syncQuickToggle
        };
    })();

    var Gallery = (function () {
        var modal = null;

        function previewHTML(a) {
            var dark = document.documentElement.getAttribute('data-theme') === 'dark';
            var sideBg = a.c;
            var mainBg = dark ? '#22343c' : '#f4f6f8';
            var barBg = dark ? '#3a525c' : '#dfe4e8';
            return '' +
                '<span class="duo-prev">' +
                    '<span class="duo-prev__side" style="background:' + sideBg + '">' +
                        '<i class="on"></i><i></i><i></i><i></i>' +
                    '</span>' +
                    '<span class="duo-prev__main" style="background:' + mainBg + '">' +
                        '<span class="bar" style="background:' + barBg + '"></span>' +
                        '<span class="bar short" style="background:' + barBg + '"></span>' +
                        '<span class="duo-prev__btn" style="background:linear-gradient(135deg,' + a.c + ',' + a.deep + ')"></span>' +
                    '</span>' +
                '</span>';
        }

        function build() {
            if (modal) return modal;
            modal = document.createElement('div');
            modal.className = 'duo-tgal';
            modal.hidden = true;
            modal.setAttribute('role', 'dialog');
            modal.setAttribute('aria-label', 'گالری تم');

            var modes = [
                { id: 'light', label: 'روشن' },
                { id: 'dark',  label: 'تیره' },
                { id: 'auto',  label: 'سیستم' }
            ];
            var themesHtml = '';
            for (var i = 0; i < ThemeStore.ACCENTS.length; i++) {
                var a = ThemeStore.ACCENTS[i];
                themesHtml += '<button type="button" class="duo-tgal__theme" data-accent="' + a.id + '">' +
                    previewHTML(a) +
                    '<span class="duo-tgal__name"><i class="duo-tgal__dot" style="background:' + a.c + '"></i>' + a.name + '</span>' +
                '</button>';
            }

            modal.innerHTML =
                '<div class="duo-tgal__card">' +
                    '<div class="duo-tgal__head"><h2>گالری تم</h2>' +
                    '<button type="button" class="duo-tgal__close" title="بستن" aria-label="بستن">' +
                    ((typeof window.DSIcon === 'function') ? window.DSIcon('x') : '✕') +
                    '</button></div>' +
                    '<p class="duo-tgal__sub">حالت نمایش و رنگ موردعلاقه‌ات را انتخاب کن — همه‌چیز همان لحظه عوض می‌شود!</p>' +
                    '<div class="duo-tgal__modes">' + modes.map(function (m) {
                        return '<button type="button" class="duo-tgal__mode" data-mode="' + m.id + '">' + m.label + '</button>';
                    }).join('') + '</div>' +
                    '<div class="duo-tgal__grid">' + themesHtml + '</div>' +
                    '<p class="duo-tgal__hint">تم «سیستم» با روشن/تیره بودن ویندوز یا مرورگر تو هماهنگ می‌شود</p>' +
                '</div>';

            document.body.appendChild(modal);

            modal.addEventListener('click', function (e) {
                if (e.target === modal) { close(); return; }
                var closeEl = e.target.closest ? e.target.closest('.duo-tgal__close') : null;
                if (closeEl) { close(); return; }
                var modeBtn = e.target.closest ? e.target.closest('[data-mode]') : null;
                if (modeBtn) { ThemeStore.setMode(modeBtn.getAttribute('data-mode')); sync(); Sound.play('click'); return; }
                var accBtn = e.target.closest ? e.target.closest('[data-accent]') : null;
                if (accBtn) { ThemeStore.setAccent(accBtn.getAttribute('data-accent')); sync(); Sound.play('correct'); return; }
            });
            var directCloseBtn = modal.querySelector('.duo-tgal__close');
            if (directCloseBtn) {
                directCloseBtn.addEventListener('click', function (e) {
                    e.preventDefault();
                    e.stopPropagation();
                    close();
                });
            }
            document.addEventListener('keydown', function (e) {
                if (e.key === 'Escape' && modal && !modal.hidden) close();
            });
            return modal;
        }

        function sync() {
            if (!modal) return;
            var mode = ThemeStore.getMode();
            var accent = ThemeStore.getAccent();
            var modeBtns = modal.querySelectorAll('[data-mode]');
            for (var i = 0; i < modeBtns.length; i++) {
                modeBtns[i].classList.toggle('is-active', modeBtns[i].getAttribute('data-mode') === mode);
            }
            var accBtns = modal.querySelectorAll('[data-accent]');
            for (var j = 0; j < accBtns.length; j++) {
                accBtns[j].classList.toggle('is-active', accBtns[j].getAttribute('data-accent') === accent);
            }
        }

        function open() {
            build();
            sync();
            modal.hidden = false;
            Sound.play('pop');
            var first = modal.querySelector('.duo-tgal__close');
            if (first) try { first.focus(); } catch (e) {}
        }
        function close() { if (modal) modal.hidden = true; }

        return { open: open, close: close, sync: sync };
    })();

    /* ── سیم‌کشی سایدبار: دکمهٔ گالری تم + کلید صدا ─────────────────── */
    function wireSidebar() {
        var galleryBtn = document.getElementById('open-theme-gallery');
        if (galleryBtn && !galleryBtn.dataset.duoBound) {
            galleryBtn.dataset.duoBound = '1';
            galleryBtn.addEventListener('click', Gallery.open);
        }
        var soundBtn = document.getElementById('sound-toggle');
        if (soundBtn && !soundBtn.dataset.duoBound) {
            soundBtn.dataset.duoBound = '1';
            var paint = function () {
                var on = Sound.isEnabled();
                var label = on ? 'افکت صدا' : 'صدا خاموش';
                var done = false;
                for (var i = 0; i < soundBtn.childNodes.length; i++) {
                    var n = soundBtn.childNodes[i];
                    if (n.nodeType === 3 && n.textContent.trim()) { n.textContent = label; done = true; break; }
                }
                if (!done) soundBtn.appendChild(document.createTextNode(label));
                soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
            };
            paint();
            soundBtn.addEventListener('click', function () { Sound.toggle(); paint(); });
        }
        // کلیک روی دکمه‌ها → صدای کلیک (به‌جز گزینه‌های آزمون که قلاب خودشان را دارند)
        document.addEventListener('click', function (e) {
            var b = e.target && e.target.closest ? e.target.closest('.menu-btn, .icon-btn, .home-quick-btn') : null;
            if (b) Sound.play('click');
        }, true);
    }


    /* ═══════════════ ⑩ پولیش راند ۴ — مودال فصل، بستن‌ها، کارت فصل ═══
       مارک‌آپ مودال فصل در app.js است؛ اینجا فقط ظاهرش غنی می‌شود:
       آیکون SVG + شمارش بخش در سرگروه، چیپ آیکون و شورون در هر کارت. */
    var CHAPTER_GROUP = {
        proofs: { icon: 'ruler', tone: 'sky' },
        solver: { icon: 'calculator', tone: 'violet' },
        quiz: { icon: 'pencil', tone: 'amber' }
    };
    var CARD_EMOJI_ICON = {
        '🧩': 'sparkles', '🥶': 'zap', '⚖️': 'ruler', '📐': 'ruler',
        '🔢': 'calculator', '📦': 'book', '⚡': 'zap', '🧭': 'route',
        '📊': 'chart', '🔑': 'lock', '🧮': 'calculator', '🔵': 'target',
        '🧺': 'clipboard', '📈': 'chart', '⬡': 'atom', '➗': 'calculator',
        '🔺': 'ruler', '📗': 'book', '📘': 'book'
    };
    function dsIco(name, cls) {
        return (typeof window.DSIcon === 'function') ? window.DSIcon(name, cls) : '';
    }
    var CHEVRON = '<svg class="ds-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
        + 'stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
        + '<path d="m15 6-6 6 6 6"/></svg>';

    function enhanceChapterModal(modal) {
        if (!modal) return;
        modal.querySelectorAll('.chapter-nav-group').forEach(function (group) {
            var btns = group.querySelectorAll('.chapter-nav-btn');
            var type = btns.length ? btns[0].dataset.navType : '';
            var meta = CHAPTER_GROUP[type] || { icon: 'book', tone: 'brand' };
            group.dataset.tone = meta.tone;
            var head = group.querySelector('.chapter-nav-group__title');
            if (head && !head.dataset.enhanced) {
                head.dataset.enhanced = '1';
                var title = head.textContent.replace(/^[\s\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]+/u, '').trim();
                head.innerHTML = '<span class="chapter-nav-group__ico" aria-hidden="true">'
                    + dsIco(meta.icon) + '</span><span class="chapter-nav-group__name"></span>'
                    + '<span class="chapter-nav-group__count"></span>';
                head.querySelector('.chapter-nav-group__name').textContent = title;
                head.querySelector('.chapter-nav-group__count').textContent =
                    faNum(btns.length) + ' بخش';
            }
            btns.forEach(function (btn) {
                if (btn.dataset.enhanced) return;
                btn.dataset.enhanced = '1';
                btn.dataset.tone = meta.tone;
                var ico = document.createElement('span');
                ico.className = 'chapter-nav-btn__ico';
                ico.setAttribute('aria-hidden', 'true');
                ico.innerHTML = dsIco(meta.icon);
                btn.insertBefore(ico, btn.firstChild);
                var chev = document.createElement('span');
                chev.className = 'chapter-nav-btn__chev';
                chev.setAttribute('aria-hidden', 'true');
                chev.innerHTML = CHEVRON;
                btn.appendChild(chev);
                if (btn.disabled) {
                    var lock = document.createElement('span');
                    lock.className = 'chapter-nav-btn__lock';
                    lock.innerHTML = dsIco('lock', 'ds-ico--sm') + ' برای مهمان قفل است';
                    btn.appendChild(lock);
                }
            });
        });
    }

    /* دکمه‌های بستنِ فقط-× در همهٔ مودال‌ها → SVG یکدست (متن «بستن» دست نمی‌خورد) */
    var CLOSE_SELECTORS = '.chapter-nav-modal__close, .myq-modal-close, .adm-modal-close, '
        + '.ml-modal__close, .profile-modal__close, .scientist-modal__close, '
        + '.tp-modal__close, .duo-tutor-close, .sv-tutor__close, .tt-close, .pt-teacher__close';
    function enhanceCloseButtons(root) {
        (root || document).querySelectorAll(CLOSE_SELECTORS).forEach(function (btn) {
            if (btn.dataset.dsClose) return;
            var text = (btn.textContent || '').trim();
            if (text && text !== '×' && text !== '✕' && text !== '✖') return;
            btn.dataset.dsClose = '1';
            if (!btn.getAttribute('aria-label')) btn.setAttribute('aria-label', 'بستن');
            btn.innerHTML = dsIco('x');
        });
    }

    function enhanceHomeCards(root) {
        (root || document).querySelectorAll('.home-chapters-grid .card-emoji').forEach(function (el) {
            if (el.dataset.dsIcon || el.querySelector('svg')) return;
            var name = CARD_EMOJI_ICON[(el.textContent || '').trim()];
            if (!name) return;
            el.dataset.dsIcon = name;
            el.innerHTML = dsIco(name, 'home-chapter-ico');
        });
    }

    function polishSweep() {
        enhanceChapterModal(document.getElementById('chapter-nav-modal'));
        enhanceCloseButtons(document);
        enhanceHomeCards(document);
    }
    var polishPending = null;
    function schedulePolish() {
        if (polishPending) return;
        polishPending = setTimeout(function () {
            polishPending = null;
            try { polishSweep(); } catch (e) { /* noop */ }
        }, 60);
    }
    function bootPolish() {
        polishSweep();
        if ('MutationObserver' in window && document.body) {
            new MutationObserver(schedulePolish)
                .observe(document.body, { childList: true, subtree: true });
        }
    }

    /* ═══════════════ ⑨ راه‌اندازی ═══════════════ */
    function boot() {
        ThemeStore.apply();      // همگام‌سازی تم/اکسنت/متا (سازگار با theme.js)
        /* راند ۳: نمادهای شناور پس‌زمینه حذف — سطح تمیز و حرفه‌ای */
        wireSidebar();
        bootPolish();
        // دکمهٔ سریع قدیمی (theme.js) رویداد themechange می‌فرستد بدون mode
        window.addEventListener('themechange', function (e) {
            if (e.detail && !e.detail.mode) ThemeStore.syncQuickToggle(e.detail.theme);
            ThemeStore.updateMeta();
        });
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    /* API عمومی */
    window.DuoUI = {
        version: '4.0',
        sound: Sound,
        toast: function (text, type, ms) { DuoToast.show(text, type, ms); },
        praise: maybePraise,
        theme: ThemeStore,
        gallery: Gallery,
        updateMeta: ThemeStore.updateMeta
    };
})();
