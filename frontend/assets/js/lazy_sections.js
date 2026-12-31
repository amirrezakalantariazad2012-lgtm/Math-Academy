/**
 * lazy_sections.js — بارگذاری تنبل باندل هر بخش (کد تقسیم‌شده بر اساس صفحه)
 *
 * قبلاً داشبورد در اولین بارگذاری ~۷۴ اسکریپت و ۴۱ استایل همهٔ بخش‌ها را
 * می‌گرفت (بیش از ۴٫۳ مگابایت JS+CSS)؛ حالا فقط هستهٔ مشترک (سایدبار،
 * خانه، HUD، ماسکوت، اعلان‌ها) upfront است و باندل هر بخش — اثبات‌ها،
 * حل‌گر، آزمون، چت‌بات، بازی‌ها، پنل مدیریت و … — اولین بار که کاربر
 * وارد آن بخش می‌شود، به همان ترتیب قدیمی index.html لود می‌شود.
 *
 * قراردادها:
 *  - ensure(page) یک Promise برمی‌گرداند؛ لودها dedupe و ترتیبی‌اند
 *    (وابستگی‌های بین فایل‌ها حفظ می‌شود) و خطای یک فایل بقیه را نمی‌کشد.
 *  - استایل‌های تنبل قبل از لنگر #lazy-css-anchor درج می‌شوند تا ترتیب
 *    آبشاری نسبت به mobile_polish/polish/ui_fix (که باید آخر باشند) حفظ شود.
 *  - navigateToPage در app.js قبل از تعویض صفحه منتظر ensure می‌ماند؛
 *    اگر لود طول کشید، نشانگر «در حال بارگذاری…» روی محتوای فعلی می‌نشیند.
 */
(function () {
    'use strict';

    var MATH = {
        css: ['/assets/vendor/katex/katex.min.css', '/assets/css/mathfrac.css?v=61'],
        js: [
            '/assets/vendor/katex/katex.min.js',
            '/assets/vendor/katex/auto-render.min.js',
            '/assets/vendor/marked/marked.umd.min.js',
            '/assets/vendor/dompurify/purify.min.js',
            '/assets/js/md_render.js?v=61',
        ],
    };

    var BUNDLES = {
        learn: {
            css: ['/assets/css/learn.css?v=90', '/assets/css/textbook.css?v=90'],
            js: ['/assets/js/geometry_render.js', '/assets/js/figure_auto.js?v=57',
                 '/assets/js/learn_figures.js?v=90', '/assets/js/learn.js?v=95'],
            needs: ['math'],
        },
        review: {
            css: ['/assets/css/review.css?v=91'],
            js: ['/assets/js/review.js?v=91'],
            needs: ['math'],
        },
        mathlab: {
            css: ['/assets/css/mathlab_tools.css?v=91'],
            js: ['/assets/js/mathlab_tools.js?v=91'],
        },
        quiz: {
            css: ['/assets/css/exam.css', '/assets/css/quiz_history.css?v=46',
                  '/assets/css/quiz_redesign.css?v=50'],
            js: ['/assets/js/quiz_math.js?v=86', '/assets/js/geometry_render.js',
                 '/assets/js/figure_auto.js?v=57', '/assets/js/question_renderers.js?v=57',
                 '/assets/js/quiz.js?v=61', '/assets/js/my_questions.js',
                 '/assets/js/quiz_history.js?v=46',
                 '/assets/js/quiz_redesign.js?v=59'],
            needs: ['math'],
        },
        proofs: {
            css: ['/assets/css/mathlab.css', '/assets/css/proofs_studio.css?v=61'],
            js: ['/assets/js/quiz_math.js?v=86', '/assets/js/proofs_enhanced.js?v=86',
                 '/assets/js/proofs_g7.js?v=61', '/assets/js/proofs_g9.js?v=61',
                 '/assets/js/mathlab.js?v=90', '/assets/js/mathlab_scenes.js',
                 '/assets/js/proofs_lab_g7.js', '/assets/js/proofs_lab_g8.js',
                 '/assets/js/proofs_lab_g9.js', '/assets/js/proofs_lab_sampad.js',
                 '/assets/js/mathlab_curated.js', '/assets/js/mathlab_explore.js?v=58',
                 '/assets/js/proof_teacher.js?v=61', '/assets/js/proofs_interact.js',
                 '/assets/js/proofs_challenge.js?v=86', '/assets/js/proofs_studio.js?v=86',
                 '/assets/js/proofs_discovery.js', '/assets/js/geometry_render.js',
                 '/assets/js/figure_auto.js?v=57'],
            needs: ['math'],
        },
        solver: {
            css: ['/assets/css/hybrid_solver.css'],
            js: ['/assets/js/geometry_render.js', '/assets/js/figure_auto.js?v=57',
                 '/assets/js/question_renderers.js?v=57',
                 '/assets/js/smart_solver.js?v=90', '/assets/js/my_questions.js'],
            needs: ['math'],
        },
        game: { /* چت‌بات معلم */
            css: ['/assets/css/chat_pro.css', '/assets/css/chat_beauty.css',
                  '/assets/css/chat_env.css?v=47'],
            js: ['/assets/js/chatbot.js?v=57'],
            needs: ['math'],
        },
        games: {
            css: ['/assets/css/games_hub.css?v=43'],
            js: ['/assets/js/games_hub.js?v=61', '/assets/js/games_pack6.js?v=61'],
        },
        challenges: {
            css: [],
            js: ['/assets/js/social_community.js?v=61'],
            needs: ['math'],
        },
        others: { /* دانشمندان */
            css: ['/assets/css/scientists.css'],
            js: ['/assets/js/scientists_bios.js', '/assets/js/scientists.js'],
        },
        help: {
            css: ['/assets/css/help.css'],
            js: ['/assets/js/help.js?v=89'],
        },
        about: {
            css: ['/assets/css/about.css?v=55'],
            js: [],
        },
        prediction: {
            css: ['/assets/css/prediction.css'],
            js: ['/assets/js/prediction.js'],
        },
        tasks: {
            css: [],
            js: ['/assets/js/teacher_tasks.js?v=90'],
        },
        teacherpanel: {
            css: [],
            js: ['/assets/js/teacher_tasks.js?v=90'],
        },
        myplanner: {
            css: [],
            js: ['/assets/js/personal_tasks.js?v=90'],
        },
        adminpanel: {
            css: ['/assets/css/admin.css'],
            js: ['/assets/js/admin.js?v=90', '/assets/js/admin_questions.js?v=57',
                 '/assets/js/admin_olympiad.js?v=47'],
        },
        olympiad: {
            css: ['/assets/css/olympiad.css?v=46a'],
            js: ['/assets/js/quiz_math.js?v=86'],
            needs: ['math'],
        },
        profile: {
            css: ['/assets/css/profile.css?v=53', '/assets/css/history.css'],
            js: ['/assets/js/history.js?v=54', '/assets/js/profile.js?v=90'],
        },
    };
    BUNDLES.math = MATH;

    var loaded = Object.create(null);   /* url → true */
    var pending = Object.create(null);  /* page → Promise */

    function loadCss(url) {
        if (loaded[url]) return Promise.resolve();
        loaded[url] = true;
        return new Promise(function (resolve) {
            var link = document.createElement('link');
            link.rel = 'stylesheet';
            link.href = url;
            link.dataset.lazySection = '1';
            link.onload = function () { resolve(); };
            link.onerror = function () { resolve(); }; /* نبود استایل، صفحه را نمی‌کشد */
            var anchor = document.getElementById('lazy-css-anchor');
            if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(link, anchor);
            else document.head.appendChild(link);
        });
    }

    function loadJs(url) {
        if (loaded[url]) return Promise.resolve();
        loaded[url] = true;
        return new Promise(function (resolve) {
            var s = document.createElement('script');
            s.src = url;
            s.dataset.lazySection = '1';
            s.onload = function () { resolve(); };
            s.onerror = function () {
                console.warn('[lazy] failed to load', url);
                resolve(); /* بقیهٔ باندل و خود صفحه همچنان کار می‌کنند (initها گارد دارند) */
            };
            document.head.appendChild(s);
        });
    }

    function ensure(page) {
        var bundle = BUNDLES[page];
        if (!bundle) return Promise.resolve(false);
        if (pending[page]) return pending[page];
        var chain = Promise.resolve();
        (bundle.needs || []).forEach(function (dep) {
            chain = chain.then(function () { return ensure(dep); });
        });
        /* استایل‌ها موازی، اسکریپت‌ها ترتیبی (ترتیب اجرا = ترتیب قدیمی index) */
        chain = chain.then(function () {
            return Promise.all((bundle.css || []).map(loadCss));
        });
        (bundle.js || []).forEach(function (url) {
            chain = chain.then(function () { return loadJs(url); });
        });
        pending[page] = chain.then(function () {
            if (page === 'profile' && typeof window.initProfileInteractions === 'function') {
                try { window.initProfileInteractions(); } catch (_) { /* noop */ }
            }
            return true;
        });
        return pending[page];
    }

    function isLoaded(page) {
        return !!pending[page];
    }

    /* پروفایل: کلیک روی کارت کاربر در سایدبار قبل از لود باندل هم کار کند */
    function bindProfileEntry() {
        var userInfo = document.getElementById('user-info');
        if (!userInfo || userInfo.dataset.lazyProfileBound) return;
        userInfo.dataset.lazyProfileBound = '1';
        userInfo.dataset.profileBound = '1'; /* profile.js دوباره bind نکند (همین هندلر کافی است) */
        userInfo.setAttribute('role', 'button');
        userInfo.setAttribute('tabindex', '0');
        userInfo.setAttribute('aria-label', 'پروفایل و سرگذر من');
        var open = function () {
            if (typeof window.openProfileModal === 'function') { window.openProfileModal(); return; }
            ensure('profile').then(function () {
                if (typeof window.openProfileModal === 'function') window.openProfileModal();
            });
        };
        userInfo.addEventListener('click', open);
        userInfo.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
        });
    }

    /* دکمه‌های پنل معلم/مدیر فقط برای نقش‌های مربوطه لازم‌اند؛
       برای دانش‌آموز عادی باندل مدیریت اصلاً دانلود نمی‌شود. */
    function maybeLoadRoleBundles() {
        try {
            var u = (typeof getCurrentUser === 'function') ? getCurrentUser() : null;
            if (!u) return;
            var role = String(u.role || '').toLowerCase();
            if (u.is_admin === true || role === 'admin'
                    || String(u.username || '').toLowerCase() === 'admin') {
                ensure('adminpanel');
            }
            if (role === 'teacher' || role === 'admin' || u.is_admin === true) {
                ensure('teacherpanel');
            }
        } catch (_) { /* noop */ }
    }

    function boot() {
        bindProfileEntry();
        maybeLoadRoleBundles();
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }
    window.addEventListener('user:refreshed', maybeLoadRoleBundles);

    window.LazySections = { ensure: ensure, isLoaded: isLoaded, bundles: BUNDLES };
})();
