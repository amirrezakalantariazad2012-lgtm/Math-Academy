/**
 * learn.js — مسیر یادگیری دوئولینگویی (Learning Path — Duolingo style)
 * فاز کامل: مسیر پیچ‌خورده، پلیر درس با قلب/XP، تمرین‌های تعاملی،
 * آزمون فصل، مأموریت‌های روزانه و گزارش ریشه‌یابی خطا.
 *
 * Exposes: window.initLearnPanel()
 */
(function () {
    'use strict';

    if (window.__learnPanelLoaded) return;
    window.__learnPanelLoaded = true;

    // ─────────────────────────── helpers ───────────────────────────
    function fa(n) { return String(n == null ? '' : n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]); }
    function esc(t) {
        return String(t == null ? '' : t)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    /* راند ۴: ایموجی محتوای سرور (آیکون فصل/درس) به SVG یکدست نگاشت می‌شود */
    const EMOJI_ICON = {
        '📗': 'book', '📘': 'book', '📖': 'book', '📚': 'book', '📙': 'book',
        '🔬': 'flask', '🧪': 'flask', '🧮': 'calculator', '🔢': 'calculator',
        '📐': 'ruler', '📏': 'ruler', '🧭': 'route', '🗺️': 'route',
        '⚡': 'zap', '📊': 'chart', '📈': 'chart', '🎯': 'target',
        '🏆': 'trophy', '🏅': 'medal', '🥇': 'medal', '⭐': 'star', '🌟': 'star',
        '🧩': 'sparkles', '💎': 'gem', '🔑': 'lock', '🔒': 'lock',
        '🎮': 'gamepad', '🧠': 'sparkles', '⚖️': 'ruler', '📦': 'book',
        '🔵': 'target', '🧺': 'clipboard', '🥶': 'zap', '🚀': 'route',
        '🏁': 'trophy', '✏️': 'pencil', '📝': 'pencil', '💪': 'zap', '🔁': 'refresh',
    };
    function emojiIcon(emoji, fallback) {
        const name = EMOJI_ICON[String(emoji || '').trim()] || fallback || 'book';
        return (typeof window.DSIcon === 'function') ? window.DSIcon(name) : '';
    }
    function starsHtml(n) {
        return [1, 2, 3].map(i =>
            `<span class="duo-node__star${i <= (n || 0) ? ' is-on' : ''}">${
                (typeof window.DSIcon === 'function') ? window.DSIcon('star') : '★'}</span>`).join('');
    }
    /* اسکلت هم‌چیدمان با حالت نهایی (سرمسیر + بنر فصل + ستون نودها) —
       از اولین فریم تمام‌عرض است و با رسیدن داده جابه‌جا نمی‌شود. */
    function skeletonHtml() {
        const node = (off) => `
            <div class="duo-skel-node" style="transform:translateX(${off}px)" aria-hidden="true">
                <span class="duo-skel duo-skel--orb"></span>
                <span class="duo-skel duo-skel--cap"></span>
            </div>`;
        return `
            <div class="duo-skel-wrap" role="status" aria-label="در حال بارگذاری مسیر">
                <div class="duo-skel duo-skel--head" aria-hidden="true"></div>
                <div class="duo-skel duo-skel--banner" aria-hidden="true"></div>
                <div class="duo-skel-path">${node(0)}${node(-58)}${node(0)}${node(58)}</div>
                <div class="duo-skel duo-skel--banner" aria-hidden="true"></div>
                <div class="duo-skel duo-skel--banner" aria-hidden="true"></div>
            </div>`;
    }

    function getUserId() {
        /* راند ۴۰: فقط نشست واقعی کاربر معتبر است — localStorage.user_id شبح‌وار
           (که هیچ کدی دیگر نمی‌نوشت) می‌توانست مسیر کاربر اشتباه را بار کند */
        try { return Number((typeof getQuizUserId === 'function' && getQuizUserId()) || 0) || 0; }
        catch (e) { return 0; }
    }
    async function api(url, opts) {
        const res = await fetch(url, Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts || {}));
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'خطای شبکه');
        return data;
    }
    function renderTex(root) {
        if (!root) return;
        if (typeof renderMathInElement === 'function') {
            try {
                renderMathInElement(root, {
                    delimiters: [
                        { left: '$$', right: '$$', display: true },
                        { left: '$', right: '$', display: false },
                        { left: '\\[', right: '\\]', display: true },
                        { left: '\\(', right: '\\)', display: false },
                    ],
                    output: 'html',
                    throwOnError: false,
                });
            } catch (e) { /* noop */ }
        }
    }
    function shuffle(arr, rng) {
        const a = arr.slice();
        for (let i = a.length - 1; i > 0; i--) {
            const j = Math.floor((rng ? rng() : Math.random()) * (i + 1));
            [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
    }
    function normDigits(s) {
        return String(s == null ? '' : s)
            .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
            .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
            .replace(/\u2212/g, '-')
            .replace(/\u066B/g, '.').replace(/\u066C/g, ',')
            .replace(/[٫/]/g, m => m === '٫' ? '.' : '/')
            .replace(/(\d),(\d)/g, '$1$2')
            .replace(/[٪%]/g, '')
            .replace(/\s+/g, ' ').trim().toLowerCase();
    }
    /* راند ۴۳: مقدار عددی پاسخ — «۰٫۵۰»=«۰٫۵» و «۴/۵»=«۰٫۸» (کسر) دیگر غلط شمرده نمی‌شوند */
    function numericValue(s) {
        const t = normDigits(s).replace(/\s+/g, '');
        if (!t) return null;
        let m = t.match(/^(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)$/);
        if (m) {
            const den = parseFloat(m[2]);
            if (den) return parseFloat(m[1]) / den;
            return null;
        }
        if (/^-?\d+(\.\d+)?$/.test(t)) return parseFloat(t);
        return null;
    }
    /* راند ۴۳: پاسخ‌های درست/غلط با متن فارسی/عددی دیگر Boolean() وارونه نمی‌شوند */
    function parseTf(v) {
        if (typeof v === 'boolean') return v;
        if (typeof v === 'number') return v !== 0;
        const s = normDigits(v);
        if (['true', '1', 'درست', 'درست است', 'بله', 'صحیح'].includes(s)) return true;
        if (['false', '0', 'غلط', 'غلط است', 'خیر', 'نادرست'].includes(s)) return false;
        return null;
    }
    /* راند ۴۳: پیام خطای دوستانه — «Failed to fetch» خام دیگر به دانش‌آموز نشان داده نمی‌شود */
    function faErr(e) {
        const msg = String((e && e.message) || e || '');
        if (/failed to fetch|networkerror|load failed|ERR_INTERNET/i.test(msg))
            return 'اتصال برقرار نشد — اینترنتت را چک کن و دوباره تلاش کن 📡';
        if (/timeout|aborted|timed?‌?out/i.test(msg))
            return 'پاسخ بیش از حد معطل شد — یک بار دیگر تلاش کن ⏳';
        if (/50[0-3]|internal server/i.test(msg))
            return 'سرور الان کمی مشغول است — چند لحظه بعد دوباره امتحان کن 🛠️';
        return msg || 'یک خطای پیش‌بینی‌نشده پیش آمد — دوباره تلاش کن';
    }
    const toast = (msg) => { if (typeof showAppAlert === 'function') showAppAlert(msg, 'مسیر یادگیری', 'info'); };

    // ─────────────────────────── module state ───────────────────────────
    let panelEl = null;
    let currentGrade = null;
    let pathData = null;
    let bookData = null;
    let activeTab = 'path';   // راند ۲۷: تب پیش‌فرض «مسیر یادگیری»
    let bookExpandedId = null; // lazy-expanded chapter
    let pathExpandedId = null; // lazy-expanded unit
    let sampadData = null;      // راند ۲۷: دادهٔ مسیر سمپاد
    let sampadExpandedId = null;
    let player = null; // active lesson/test player state

    // ─── راند ۴۰: بازنشانی کامل حافظهٔ ماژول هنگام تغییر پایه ───
    function resetLearnModule() {
        currentGrade = null;
        pathData = null;
        bookData = null;
        sampadData = null;
        placementInfo = null;
        pathExpandedId = null;
        bookExpandedId = null;
        sampadExpandedId = null;
        _welcomed = false;
        _pathInflight = null;
    }
    window.__learnReset = resetLearnModule;
    window.addEventListener('grade:changed', () => {
        resetLearnModule();
        const pg = (typeof window.getCurrentPage === 'function') ? window.getCurrentPage() : null;
        if (pg === 'learn') { try { initLearnPanel(); } catch (e) { /* noop */ } }
    });

    // ─────────────────────────── init ───────────────────────────
    async function initLearnPanel() {
        panelEl = document.getElementById('learn-section');
        if (!panelEl) return;

        const state = (typeof getUserAppState === 'function') ? getUserAppState() : {};
        const curUser = (typeof getCurrentUser === 'function') ? getCurrentUser() : null;
        const rawG = String(
            (state.learning && state.learning.grade)
            || (state.profile && state.profile.grade)
            || (curUser && curUser.grade)
            || '8'
        ).replace(/[۷۸۹]/g, ch => ({ '۷': '7', '۸': '8', '۹': '9' }[ch])).trim();
        currentGrade = ['7', '8', '9'].includes(rawG) ? rawG : '8';
        activeTab = 'path';

        renderShell();
        /* راند ۳۹: نوار پیشنهاد اختصاصی معلم AI — صفحهٔ مسیر یادگیری */
        const aiStrip = document.getElementById('learn-ai-suggest');
        const aiGuest = (typeof isGuestUser === 'function') && isGuestUser();
        if (aiStrip && !aiGuest && window.TeacherAI) {
            aiStrip.hidden = false;
            window.TeacherAI.load(aiStrip, 'learn', '');
        }
        await loadSection();
        await Promise.all([loadQuests(), loadErrorReport(), loadSummary()]);

        /* راند ۱۵ (ایراد داور ۲): دکمهٔ «مرور درس جبرانی» از تحلیل خطای آزمون —
           قبلاً __pendingLessonId ست می‌شد ولی هیچ‌جا خوانده نمی‌شد (دکمهٔ مرده) */
        if (window.__pendingTbLessonId) {
            const tbId = String(window.__pendingTbLessonId);
            window.__pendingTbLessonId = null;
            setTimeout(() => {
                try { openTbLesson(tbId); } catch (_) { /* noop */ }
            }, 500);
        } else if (window.__pendingLessonId) {
            const lessonId = String(window.__pendingLessonId);
            window.__pendingLessonId = null;
            setTimeout(() => {
                try { openLesson(lessonId); } catch (_) { /* noop */ }
            }, 500);
        }
    }
    window.initLearnPanel = initLearnPanel;
    /* قلاب تست E2E — وضعیت پلیر کارت‌به‌کارت (فقط خواندنی برای تست‌ها) */
    window.__learnPlayer = function () { return player; };
    /* راند ۱۱: بازکردن درسنامهٔ کامل کتب درسی از پنل‌های اثبات/حل‌گر (پیوند درسنامهٔ مختصر) */
    window.openTbLesson = function (lessonId) {
        try {
            if (document.body.getAttribute('data-active-page') !== 'learn') {
                const nav = document.querySelector('[data-page="learn"]');
                if (nav) nav.click();
            }
            /* کمی صبر تا پنل یادگیری رندر شود، بعد خوانندهٔ درسنامهٔ کتاب */
            setTimeout(function () { openTbLesson(lessonId); }, 350);
        } catch (e) { /* noop */ }
    };
    /* راند ۱۸: پلِ «درسنامهٔ کامل» از جلسهٔ حالت معلم حل‌گر → پلیر درس مسیر یادگیری */
    window.openLearnLesson = function (lessonId) {
        try {
            if (document.body.getAttribute('data-active-page') !== 'learn') {
                const nav = document.querySelector('[data-page="learn"]');
                if (nav) nav.click();
            }
            setTimeout(function () { openLesson(lessonId); }, 400);
        } catch (e) { /* noop */ }
    };

    function renderShell() {
        const uid = getUserId();
        const guest = (typeof isGuestUser === 'function') && isGuestUser();
        panelEl.innerHTML = `
            <div class="learn-panel">
                <div id="learn-ai-suggest" class="learn-ai-suggest" hidden></div>
                <div class="learn-stats" id="learn-stats">
                    <span class="learn-stat learn-stat--streak" title="زنجیرهٔ روزانه"><span class="ico">${ico('flame')}</span><span id="ls-streak">۰</span></span>
                    <span class="learn-stat learn-stat--xp" id="ls-level" title="سطح و امتیاز"><span class="ico">${ico('star')}</span><span id="ls-xp">—</span></span>
                    <span class="learn-stat learn-stat--gems" title="جواهر"><span class="ico">${ico('gem')}</span><span id="ls-gems">۰</span></span>
                    <span class="learn-stat learn-stat--goal"><span class="ico">${ico('target')}</span><span id="ls-goal">—</span></span>
                </div>
                <div class="learn-tabs" id="learn-tabs">
                    <button type="button" class="learn-tab learn-tab--path active" data-tab="path">مسیر یادگیری</button>
                    <button type="button" class="learn-tab learn-tab--sampad" data-tab="sampad">سمپاد${isSampad() ? '' : ' <span class="learn-tab__lock"></span>'}</button>
                    <button type="button" class="learn-tab learn-tab--book" data-tab="textbook">کتاب درسی</button>
                </div>
                <div class="learn-grade-row">
                    <span class="learn-grade-badge" id="learn-grade-badge" style="visibility:hidden"></span>
                </div>
                <div class="duo-goalrow">
                    <button type="button" class="duo-goal" id="learn-goal-btn" title="هدف روزانه را تغییر بده">
                        <span class="duo-goal__icon duo-goal__icon--target">${ico('target')}</span>
                        <span class="duo-goal__meta"><span>هدف روزانه</span><span class="duo-goal__val" id="ls-goalval">—</span></span>
                    </button>
                    <button type="button" class="duo-goal" id="learn-freeze-btn" title="فریز استریک چیست؟ اگر یک روز تمرین نکنید، به‌صورت خودکار یک فریز مصرف می‌شود تا زنجیرهٔ روزانهٔ شما صفر نشود. با جواهر می‌توانید فریز استریک بخرید و ذخیره کنید.">
                        <span class="duo-goal__icon duo-goal__icon--freeze">${ico('gem')}</span>
                        <span class="duo-goal__meta"><span>فریز استریک <small style="opacity:.7;font-weight:600">(محافظ ۱ روزه)</small></span><span class="duo-goal__val" id="ls-freezes">—</span></span>
                    </button>
                    <button type="button" class="duo-goal" id="learn-review-btn" title="جلسهٔ مرور شخصی‌سازی‌شده: اشتباه‌های قدیمی + مهارت‌های ضعیف + مباحث کهنه">
                        <span class="duo-goal__icon duo-goal__icon--review">${ico('refresh')}</span>
                        <span class="duo-goal__meta"><span>مرور هوشمند</span><span class="duo-goal__val" id="ls-review">—</span></span>
                    </button>
                </div>
                <div id="learn-quests"></div>
                <div id="learn-diagnosis"></div>
                <div id="learn-path">${uid || !guest ? skeletonHtml() : `
                    <div class="learn-guest">
                        <span class="learn-guest__icon">${ico('route')}</span>
                        <p class="learn-guest__title">برای ذخیرهٔ پیشرفت، وارد حساب کاربری شو.</p>
                        <p class="learn-guest__sub">می‌توانی مسیر را به‌صورت مهمان ببینی ولی پیشرفتت ذخیره نمی‌شود.</p>
                    </div>`}
                </div>
            </div>`;

        renderTex(panelEl);

        panelEl.querySelectorAll('.learn-tab').forEach(tab => {
            tab.addEventListener('click', async () => {
                activeTab = tab.dataset.tab;
                panelEl.querySelectorAll('.learn-tab').forEach(t => t.classList.toggle('active', t === tab));
                await loadSection();
            });
        });

        const goalBtn = document.getElementById('learn-goal-btn');
        if (goalBtn) goalBtn.addEventListener('click', changeDailyGoal);
        const freezeBtn = document.getElementById('learn-freeze-btn');
        if (freezeBtn) freezeBtn.addEventListener('click', buyFreeze);
        const reviewBtn = document.getElementById('learn-review-btn');
        if (reviewBtn) reviewBtn.addEventListener('click', openReview);
    }

    // ─────────────────────────── data loading ───────────────────────────

    /* راند ۲۷: تشخیص دانش‌آموز سمپاد (هماهنگ با proofs_enhanced/smart_solver) */
    function isSampad() {
        try {
            const u = (typeof getCurrentUser === 'function') ? getCurrentUser() : null;
            if (u) return !!(u.is_sampad === true || u.is_sampad === 1 || String(u.is_sampad) === 'true');
        } catch (e) {}
        try {
            const s = (typeof getUserAppState === 'function') ? getUserAppState() : null;
            return !!(s && (s.is_sampad === true || s.is_sampad === 1 || String(s.is_sampad) === 'true'));
        } catch (e) { return false; }
    }

    async function loadSection() {
        if (activeTab === 'textbook') return loadBook();
        if (activeTab === 'sampad') return loadSampad();
        return loadPath();
    }

    function setGradeBadge(data, reqGrade) {
        const el = document.getElementById('learn-grade-badge');
        if (!el) return;
        const names = { '7': 'پایه هفتم', '8': 'پایه هشتم', '9': 'پایه نهم' };
        const g = data && data.grade;
        if (g && names[g]) {
            el.style.visibility = 'visible';
            el.innerHTML = `${ico('book', 'ds-ico--sm')}<span>${esc(names[g])} — پنل مخصوص پایهٔ خودت</span>`;
        } else {
            el.style.visibility = 'hidden';
        }
        /* راند ۴۳: ضد race تغییر پایه — پاسخِ قدیمیِ پایهٔ قبل دیگر grade را
           بازنویسی نمی‌کند و به سرور هم پس‌نمی‌فرستد (پایهٔ درخواست‌شده مبناست) */
        if (g && ['7','8','9'].includes(String(g))
            && String(g) === String(reqGrade ?? currentGrade)
            && String(g) !== String(currentGrade)) {
            currentGrade = String(g);
            if (typeof patchUserState === 'function') patchUserState({ learning: { grade: currentGrade } });
        }
    }

    async function loadBook() {
        const uid = getUserId();
        const host = document.getElementById('learn-path');
        if (!host) return;
        const reqGrade = currentGrade;  /* راند ۴۳: نسل درخواست */
        if (!host.querySelector('.duo-unit, .tb-bookhead')) host.innerHTML = skeletonHtml();
        try {
            const url = uid ? `/api/textbook?user_id=${uid}&grade=${currentGrade}` : `/api/textbook?grade=${currentGrade}`;
            const [data, cat] = await Promise.all([
                api(url),
                api(`/api/textbook/catalog?grade=${currentGrade}`).catch(() => ({ books: [] })),
            ]);
            if (reqGrade !== currentGrade) return;  /* پاسخ قدیمی — دور انداخته شود */
            data.catalog = cat && Array.isArray(cat.books) ? cat.books : [];
            bookData = data;
            setGradeBadge(data, reqGrade);
            renderBook(data, host);
            renderTex(host);
        } catch (e) {
            if (reqGrade === currentGrade) {
                host.innerHTML = `<div class="learn-error" role="alert">${esc(faErr(e))}
                    <br><button type="button" class="duo-quest__claim" id="learn-retry-book">🔄 تلاش دوباره</button></div>`;
                document.getElementById('learn-retry-book')?.addEventListener('click', loadBook);
            }
        }
    }

    let _pathInflight = null;
    async function loadPath() {
        const uid = getUserId();
        const host = document.getElementById('learn-path');
        if (!host) return;
        const reqGrade = currentGrade;  /* راند ۴۳: نسل درخواست — ضد race تغییر پایه */
        try {
            /* راند ۴۰: dedupe — اگر همین مسیر در حال لود است، همان Promise برمی‌گردد
               (جلوگیری از Request تکراری هنگام رندرهای پشت‌سرهم) */
            const key = `${uid}|${currentGrade}`;
            if (_pathInflight && _pathInflight.key === key) return _pathInflight.promise;
            const url = uid ? `/api/learn/curriculum?user_id=${uid}&grade=${currentGrade}` : `/api/learn/curriculum?grade=${currentGrade}`;
        /* راند ۵۷: تا رسیدن داده، جای مسیر با اسکلت‌بندی هم‌اندازه پر می‌شود تا صفحه
           اول کوتاه نباشد و بعد نپرد (فقط وقتی چیزی برای نشان‌دادن نیست). */
        if (!host.querySelector('.duo-pathhead, .duo-skel-wrap')) host.innerHTML = skeletonHtml();
            const promise = api(url);
            _pathInflight = { key, promise };
            const data = await promise;
            _pathInflight = null;
            if (reqGrade !== currentGrade) return;  /* پایه وسط await عوض شد — پاسخ قدیمی ممنوع */
            pathData = data;
            setGradeBadge(data, reqGrade);
            /* راند ۵۷: مسیر همین حالا با اطلاعات تعیین سطحِ موجود رندر می‌شود؛ قبلی صبر
               می‌کرد تا درخواست دوم هم برسد و صفحه تا چند ثانیه کوتاه می‌ماند و بعد یک‌باره
               «بزرگ» می‌شد. فقط اگر نتیجهٔ تعیین سطح با قبل فرق کرد، دوباره رندر می‌شود. */
            const placementBefore = placementInfo ? JSON.stringify(placementInfo) : '';
            renderPath(data, host);
            loadPlacementInfo().then(() => {
                if (reqGrade !== currentGrade) return;
                const placementNow = placementInfo ? JSON.stringify(placementInfo) : '';
                if (placementNow !== placementBefore) renderPath(data, host);
            });
            /* راند ۴۵: renderTex بعد از پرشدن DOM در renderPath صدا زده می‌شود */
            hooshaWelcome();
        } catch (e) {
            _pathInflight = null;
            if (reqGrade === currentGrade) {
                host.innerHTML = `<div class="learn-error" role="alert">${esc(faErr(e))}
                    <br><button type="button" class="duo-quest__claim" id="learn-retry-path">🔄 تلاش دوباره</button></div>`;
                document.getElementById('learn-retry-path')?.addEventListener('click', loadPath);
            }
        }
    }

    let placementInfo = null;
    let placementSeed = null;
    async function loadPlacementInfo() {
        const uid = getUserId();
        if (!uid) { placementInfo = null; return; }
        try {
            const r = await api(`/api/learn/placement?user_id=${uid}`);
            placementInfo = r.success ? (r.placement || null) : null;
        } catch (e) { placementInfo = null; }
    }

    let _welcomed = false;
    function hooshaWelcome() {
        if (_welcomed) return;
        _welcomed = true;
        setTimeout(() => {
            try {
                if (!window.Hoosha) return;
                const streak = (pathData && pathData.streak && pathData.streak.count) || null;
                window.Hoosha.mood('happy', 1800);
                const msg = streak && streak >= 2
                    ? `خوش برگشتی! 🔥 <b>${fa(streak)} روز پیاپی</b> — استریک آتیشیه!`
                    : 'سلام! من <b>هوشا</b>م 🦉 راهنمای ریاضیِ تو در این ماجراجویی!';
                window.Hoosha.say(msg, 5200);
            } catch (e) {}
        }, 700);
    }

    async function loadSummary() {
        const uid = getUserId();
        if (!uid) return;
        try {
            const s = await api(`/api/learn/summary?user_id=${uid}`);
            if (s && s.success) {
                if (window.HUD && typeof window.HUD.paint === 'function') window.HUD.paint(s);
            }
            if (!s.success) return;
            setText('ls-streak', fa(s.streak.count));
            setText('ls-gems', fa(s.gems));
            setText('ls-goal', `${fa(s.dailyXp)} از ${fa(s.dailyGoal)} XP`);
            setText('ls-goalval', `${fa(s.dailyXp)} از ${fa(s.dailyGoal)} XP`);
            if (s.level) setText('ls-xp', `سطح ${fa(s.level.level)} — ${fa(s.xp)} XP`);
            setText('ls-freezes', fa(s.streak.freezes));
        } catch (e) { /* offline-safe */ }
        refreshReviewBadge(); // راند ۳۲: شمارنده‌ی مرور هوشمند
    }
    function setText(id, val) { const el = document.getElementById(id); if (el) el.textContent = val; }

    async function loadQuests() {
        const uid = getUserId();
        const host = document.getElementById('learn-quests');
        if (!host || !uid) { if (host) host.innerHTML = ''; return; }
        try {
            const data = await api(`/api/learn/quests?user_id=${uid}`);
            const quests = data.quests || [];
            if (!quests.length) { host.innerHTML = ''; return; }
            host.innerHTML = `
                <div class="duo-quests">
                    <div class="duo-quests__title">${ico('target')} مأموریت‌های امروز</div>
                    ${quests.map(q => `
                        <div class="duo-quest" data-quest="${esc(q.id)}">
                            <span class="duo-quest__icon">${emojiIcon(q.icon, 'target')}</span>
                            <div class="duo-quest__body">
                                <div class="duo-quest__name">${esc(q.title)}</div>
                                <div class="duo-quest__bar"><div style="width:${Math.min(100, Math.round(q.progress / q.target * 100))}%"></div></div>
                                <div class="duo-quest__meta">${fa(q.progress)} از ${fa(q.target)} · جایزه: ${fa(q.gems)} جواهر</div>
                            </div>
                            ${q.claimed ? '<span class="duo-quest__claimed">✓ گرفتی</span>'
                                : q.done ? '<button type="button" class="duo-quest__claim" data-claim="' + esc(q.id) + '">دریافت!</button>' : ''}
                        </div>`).join('')}
                </div>`;
            host.querySelectorAll('[data-claim]').forEach(btn => {
                btn.addEventListener('click', async () => {
                    btn.disabled = true;
                    try {
                        const r = await api('/api/learn/quests/claim', {
                            method: 'POST',
                            body: JSON.stringify({ user_id: uid, quest_id: btn.dataset.claim }),
                        });
                        if (r.success) {
                            if (window.fx) fx.gemsBurst(btn);
                            btn.outerHTML = '<span class="duo-quest__claimed">✓ گرفتی</span>';
                            await loadSummary();
                            window.dispatchEvent(new Event('hud:refresh'));
                        }
                    } catch (e) { toast(faErr(e)); btn.disabled = false; }
                });
            });
        } catch (e) { host.innerHTML = ''; }
    }

    async function loadErrorReport() {
        const uid = getUserId();
        const host = document.getElementById('learn-diagnosis');
        if (!host) return;
        if (!uid) { host.innerHTML = ''; return; }
        try {
            const data = await api(`/api/learn/error-report?user_id=${uid}`);
            const report = data.report && data.report.report;
            if (!report || !report.issues || !report.issues.length) { host.innerHTML = ''; return; }
            host.innerHTML = `
                <div class="duo-diagnosis">
                    <div class="duo-diagnosis__title">${ico('chart')} آخرین تحلیل خطاهای تو</div>
                    <div style="font-size:13px;color:var(--duo-text-dim);margin-bottom:4px">${esc(report.summary || '')}</div>
                    ${report.issues.slice(0, 3).map(it => `
                        <div class="duo-diagnosis__item">
                            <b>${it.count} × ${esc(it.title)}</b>
                            <div class="duo-diagnosis__advice">${esc(it.advice || it.hint || '')}</div>
                            ${it.remedyLesson ? `<button type="button" class="duo-diagnosis__remedy" data-remedy="${esc(it.remedyLesson)}">درس جبرانی: شروع کن</button>` : ''}
                        </div>`).join('')}
                </div>`;
            host.querySelectorAll('[data-remedy]').forEach(btn => {
                btn.addEventListener('click', () => openLesson(btn.dataset.remedy));
            });
        } catch (e) { host.innerHTML = ''; }
    }

    async function changeDailyGoal() {
        const uid = getUserId();
        if (!uid) { toast('برای تغییر هدف روزانه ابتدا وارد حساب کاربری شو 🎯'); return; }
        /* راند ۴۵: به‌جای window.prompt — انتخاب‌گر درون‌صفحه‌ای */
        const old = document.getElementById('learn-goal-pop');
        if (old) { old.remove(); return; }
        const options = [20, 30, 50, 80, 120];
        const btn = document.getElementById('learn-goal-btn');
        const pop = document.createElement('div');
        pop.id = 'learn-goal-pop';
        pop.className = 'duo-goalpop';
        pop.innerHTML = `<div class="duo-goalpop__title">هدف روزانه‌ات را انتخاب کن</div>
            <div class="duo-goalpop__opts">${options.map(v => `<button type="button" class="duo-goalopt" data-goal="${v}">${fa(v)} XP</button>`).join('')}</div>`;
        (btn && btn.parentNode ? btn.parentNode : panelEl).appendChild(pop);
        pop.querySelectorAll('[data-goal]').forEach(b => b.addEventListener('click', async () => {
            const goal = parseInt(b.dataset.goal, 10);
            pop.querySelectorAll('button').forEach(x => { x.disabled = true; });
            try {
                await api('/api/learn/goal', { method: 'POST', body: JSON.stringify({ user_id: uid, goal }) });
                toast('هدف روزانه به‌روزرسانی شد 🎯');
                pop.remove();
                await loadSummary();
            } catch (e) { toast(faErr(e)); pop.querySelectorAll('button').forEach(x => { x.disabled = false; }); }
        }));
    }

    async function buyFreeze() {
        const uid = getUserId();
        if (!uid) { toast('برای خرید فریز استریک ابتدا وارد حساب کاربری شو ❄️'); return; }
        try {
            const r = await api('/api/learn/freeze', { method: 'POST', body: JSON.stringify({ user_id: uid }) });
            toast(r.success ? (r.message || 'فریز خریداری شد ❄️') : (r.error || 'خریداری نشد'));
            await loadSummary();
        } catch (e) { toast(faErr(e)); }
    }

    // ─────────────────── path rendering (راند ۲۷: طراحی دولینگوییِ شاهکار) ───────────────────

    /* حلقهٔ پیشرفت SVG — برای بنر فصل‌ها و قهرمان تب‌ها */
    function ringSvg(pct, size = 44, stroke = 5) {
        const r = (size - stroke) / 2;
        const c = 2 * Math.PI * r;
        const off = c * (1 - Math.max(0, Math.min(100, pct)) / 100);
        return `<svg class="duo-ring" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
            <circle class="duo-ring__bg" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}"></circle>
            <circle class="duo-ring__fg" cx="${size / 2}" cy="${size / 2}" r="${r}" stroke-width="${stroke}"
                    stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"></circle>
        </svg><span class="duo-ring__label">${fa(pct)}٪</span>`;
    }

    /* شمارهٔ فصل از عنوان فصل — «فصل صفر — سرآغاز» → «فصل صفر»؛ «بونوس — …» → «بونوس»
       (ارقام فارسی ۰-۹ هم پوشش داده می‌شوند) */
    function chapterNoOf(title) {
        const m = String(title || '').match(/^(فصل صفر|فصل [۰-۹0-9]+|بونوس|پیوست[^—]*)/);
        return m ? m[1] : '';
    }

    /* یافتن درسِ جاریِ مسیر (اولین نود active) برای حباب «شروع» */
    function currentLessonIdOf(units) {
        for (const u of units) {
            if (u.state === 'locked') continue;
            const l = (u.lessons || []).find(x => x.state === 'active');
            if (l) return l.id;
            if (u.state === 'active' && u.test && !u.test.passed && (u.doneCount || 0) === (u.lessonCount || 0)) return `unit:${u.id}`;
        }
        return null;
    }

    function _unitsHtml(units, expandedId, opts = {}) {
        const currentId = currentLessonIdOf(units);
        return units.map((u, ui) => {
            const collapsed = u.id !== expandedId;
            const doneUnit = u.state === 'done' && u.doneCount === u.lessonCount;
            const pct = Math.round((u.doneCount || 0) / Math.max(1, u.lessonCount || 1) * 100);
            const chNo = opts.chapterBadges ? chapterNoOf(u.title) : '';
            const bookTag = (opts.chapterBadges && u.bookRef && u.bookRef.chapter)
                ? `<span class="duo-unit-banner__booktag" title="هم‌تراز با ${esc(u.bookRef.chapter)} کتاب سمپاد">${ico('book', 'ds-ico--sm')} ${esc(u.bookRef.chapter)}${u.bookRef.pages ? ' · ص ' + esc(u.bookRef.pages) : ''}</span>`
                : '';
            const numBadge = opts.chapterBadges
                ? (chNo ? `<span class="duo-unit-banner__num">${esc(chNo)}</span>` : '')
                : `<span class="duo-unit-banner__num">${fa(ui + 1)}</span>`;
            return `
            <div class="duo-unit ${u.state === 'locked' ? 'duo-unit--locked' : ''} ${collapsed ? 'duo-unit--collapsed' : ''} ${doneUnit ? 'duo-unit--done' : ''} ${u.isStart ? 'duo-unit--start' : ''}" data-unit="${esc(u.id)}" style="--u-c:${esc(u.color || '#7ab648')}">
                <div class="duo-unit-banner duo-unit__toggle ${doneUnit ? 'duo-unit-banner--done' : ''}" data-toggle-unit="${esc(u.id)}"
                     role="button" tabindex="0" aria-expanded="${collapsed ? 'false' : 'true'}"
                     aria-label="${esc(u.title)} — ${fa(u.doneCount || 0)} از ${fa(u.lessonCount || 0)} درس کامل شده">
                    <span class="duo-unit-banner__medal" aria-hidden="true">${emojiIcon(u.icon, 'book')}</span>
                    <div class="duo-unit-banner__titles">
                        <div class="duo-unit-banner__title">${esc(u.title)}${u.isStart ? '<span class="duo-unit-banner__start">نقطهٔ شروع تو</span>' : ''}</div>
                        <div class="duo-unit-banner__sub">${esc(u.subtitle || '')}</div>
                        ${bookTag}
                    </div>
                    ${numBadge}
                    <span class="duo-unit-banner__count">${fa(u.doneCount || 0)} از ${fa(u.lessonCount || 0)} درس</span>
                    <span class="duo-unit-banner__ring">${ringSvg(pct, 42, 5)}</span>
                    <span class="duo-unit-banner__chev" aria-hidden="true"><svg class="ds-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></span>
                    <span class="duo-unit-banner__progress"><i style="width:${pct}%"></i></span>
                </div>
                <div class="duo-path">
                    ${collapsed ? '' : (u.lessons || []).map((l, li) => nodeHtml(l, li, u, l.id === currentId)).join('')}
                    ${collapsed ? '' : testNodeHtml(u, `unit:${u.id}` === currentId)}
                </div>
            </div>`;
        }).join('');
    }

    function _wireUnits(host, getExpanded, setExpanded, rerender) {
        host.querySelectorAll('[data-toggle-unit]').forEach(el => {
            el.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); }
            });
            el.addEventListener('click', () => {
                const id = el.dataset.toggleUnit;
                const willOpen = getExpanded() !== id;
                setExpanded(willOpen ? id : null);
                rerender();
                const unit = host.querySelector(`[data-unit="${CSS.escape(id)}"]`);
                if (unit && willOpen) {
                    unit.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    try { if (window.Hoosha) window.Hoosha.say('فصل جدید! <b>بزن بریم</b> 🚀', 2600); } catch (e) {}
                }
            });
        });
        host.querySelectorAll('[data-open-lesson]').forEach(el => {
            el.addEventListener('click', () => {
                if (el.dataset.locked) {
                    try {
                        if (window.Hoosha && window.Hoosha.say) window.Hoosha.say('این درس قفل است 🔒 اول درس قبلی همین فصل را کامل کن تا باز شود.', 3200);
                        else toast('این درس قفل است 🔒 اول درس قبلی همین فصل را کامل کن تا باز شود.');
                    } catch (e) { toast('این درس قفل است 🔒'); }
                    el.classList.remove('duo-node--shake');
                    void el.offsetWidth;
                    el.classList.add('duo-node--shake');
                    return;
                }
                openLesson(el.dataset.openLesson);
            });
        });
        host.querySelectorAll('[data-open-test]').forEach(el => {
            el.addEventListener('click', () => {
                if (el.dataset.locked) {
                    try {
                        if (window.Hoosha && window.Hoosha.say) window.Hoosha.say('آزمون فصل قفل است 🔒 اول فصل قبلی را تمام کن.', 3200);
                        else toast('آزمون فصل قفل است 🔒 اول فصل قبلی را تمام کن.');
                    } catch (e) { toast('آزمون فصل قفل است 🔒'); }
                    return;
                }
                openUnitTest(el.dataset.openTest);
            });
        });
    }

    /* ── مسیر یادگیری عادی ── */
    function renderPath(data, host) {
        /* راند ۴۵: ۹ فصل کتاب درسی؛ بازی‌ها/تمرین‌های تکمیلی جداگانه بعد از فصل‌ها */
        const all = data.extraUnits ? (data.units || []).concat(data.extraUnits) : (data.units || []);
        const units = all.filter(u => !u.extra);
        const extras = all.filter(u => u.extra);
        if (!units.length) { host.innerHTML = '<p style="text-align:center;padding:30px">مسیری برای این پایه یافت نشد.</p>'; return; }

        const firstOpen = units.find(u => u.state !== 'done');
        /* راند ۳۷: فصل نقطهٔ شروعِ تعیین سطح اول باز و برجسته می‌شود */
        const startUnit = units.find(u => u.isStart && u.state !== 'done');
        const activeId = pathExpandedId || (startUnit ? startUnit.id : (firstOpen ? firstOpen.id : ((units[units.length - 1] || {}).id)));
        const doneAll = units.reduce((s, u) => s + (u.doneCount || 0), 0);
        const totalAll = units.reduce((s, u) => s + (u.lessonCount || 0), 0);
        const pctAll = Math.round(doneAll / Math.max(1, totalAll) * 100);

        host.innerHTML = `
            <div class="duo-pathhead">
                <span class="duo-pathhead__rocket" aria-hidden="true">${ico('route')}</span>
                <div class="duo-pathhead__copy">
                    <b>مسیر یادگیری ${esc(data.gradeTitle || '')}</b>
                    <small>${fa(units.length)} فصل کتاب درسی · ${fa(doneAll)} درس کامل شد — ${fa(totalAll - doneAll)} درس تا فتح قله!</small>
                </div>
                <span class="duo-pathhead__ring">${ringSvg(pctAll, 52, 6)}</span>
            </div>
            ${placementCardHtml(units)}
            ${resumeBannerHtml(units)}
            ${_unitsHtml(units, activeId, { chapterBadges: false })}
            ${extras.length ? `<div class="duo-extras-head">تمرین و بازی‌های تکمیلی</div>${_unitsHtml(extras, pathExpandedId, { chapterBadges: false })}` : ''}`;

        _wireUnits(
            host,
            () => pathExpandedId,
            (v) => { pathExpandedId = v; },
            () => renderPath(pathData, host),
        );
        _wirePlacementCard(units);
        const resumeBtn = host.querySelector('[data-resume-lesson]');
        if (resumeBtn) resumeBtn.addEventListener('click', () => openLesson(resumeBtn.dataset.resumeLesson));
        renderTex(host);
        /* یک‌بار در هر نشست، گرهٔ فعلی جلوی چشم بیاید */
        try {
            if (!sessionStorage.getItem('learn-scrolled-current')) {
                sessionStorage.setItem('learn-scrolled-current', '1');
                const cur = host.querySelector('.duo-nodewrap--current');
                if (cur) setTimeout(() => cur.scrollIntoView({ behavior: 'smooth', block: 'center' }), 450);
            }
        } catch (e) { /* noop */ }
    }

    function resumeBannerHtml(units) {
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (!key || !key.startsWith('ds-resume:lesson:')) continue;
                const lessonId = key.slice('ds-resume:lesson:'.length);
                const lesson = units.flatMap(u => u.lessons || []).find(l => l.id === lessonId);
                if (!lesson || lesson.state === 'locked') continue;
                const data = JSON.parse(localStorage.getItem(key) || 'null');
                if (!data || !(data.cardIdx > 0)) continue;
                if (Date.now() - (data.ts || 0) > 7 * 24 * 3600 * 1000) continue;
                return `<div class="r36-placement r36-placement--cta learn-resume-banner">
                    <span class="r36-placement__icon" aria-hidden="true">${ico('refresh')}</span>
                    <div class="r36-placement__body">
                        <b>درس نیمه‌کاره داری: «${esc(lesson.title)}»</b>
                        <small>از همان‌جا که ماندی ادامه بده؛ پیشرفتت حفظ شده است.</small>
                    </div>
                    <button type="button" class="r36-placement__btn" data-resume-lesson="${esc(lesson.id)}">ادامهٔ درس</button>
                </div>`;
            }
        } catch (e) { /* noop */ }
        return '';
    }

    /* ═════════ راند ۳۶: تعیین سطح — کارت و پخش‌کننده ═════════ */

    function placementCardHtml(units) {
        const uid = getUserId();
        if (!uid) return ''; /* تعیین سطح فقط برای کاربر واردشده */
        const p = placementInfo;
        if (!p || !p.done) {
            return `
                <div class="r36-placement r36-placement--cta" id="r36-placement-card">
                    <span class="r36-placement__icon" aria-hidden="true">${ico('target')}</span>
                    <div class="r36-placement__body">
                        <b>بدون تعیین سطح، کورکورانه شروع نکن!</b>
                        <small>با یک آزمون کوتاه (~${fa(12)} سؤال از کل پایه)، سطح واقعی‌ات، نقاط قوت و ضعف و بهترین نقطهٔ شروع پیدا می‌شود.</small>
                    </div>
                    <button type="button" class="r36-placement__btn" id="r36-placement-start">شروع تعیین سطح</button>
                </div>`;
        }
        const levelFa = fa(p.level || '-');
        return `
            <div class="r36-placement r36-placement--done" id="r36-placement-card">
                <span class="r36-placement__lvl">سطح ${levelFa}</span>
                <div class="r36-placement__body">
                    <b>سطح تو: ${esc(p.levelTitle || '')}</b>
                    <small>قوی: ${fa(p.strongCount || 0)} مبحث · نیازمند تمرین: ${fa(p.weakCount || 0)} مبحث
                        ${p.recommendedStartUnitTitle ? ` · شروع پیشنهادی: «${esc(p.recommendedStartUnitTitle)}»` : ''}</small>
                </div>
                <div class="r36-placement__actions">
                    <button type="button" class="r36-placement__btn" id="r36-placement-again" title="تعیین سطح مجدد">دوباره</button>
                </div>
            </div>`;
    }

    function _wirePlacementCard(units) {
        const startBtn = document.getElementById('r36-placement-start');
        if (startBtn) startBtn.addEventListener('click', () => openPlacement());
        const againBtn = document.getElementById('r36-placement-again');
        if (againBtn) againBtn.addEventListener('click', () => openPlacement());
    }

    async function openPlacement() {
        const uid = getUserId();
        if (!uid) { toast('ابتدا وارد حساب شو'); return; }
        try {
            const test = await api('/api/learn/placement/start', {
                method: 'POST',
                body: JSON.stringify({ user_id: uid, grade: currentGrade }),
            });
            if (!test.success || !test.questions) { toast(test.error || 'ساخت آزمون ممکن نشد'); return; }
            placementSeed = test.seed;
            startPlayer({
                kind: 'placement',
                title: '🎯 آزمون تعیین سطح',
                theory: [],
                examples: [],
                /* راند ۵۴: پاسخ در payload نیست؛ نمره‌دهی سمت سرور است */
                exercises: test.questions.map(q => ({
                    type: q.type, q: q.q, options: q.options || [],
                    difficulty: q.difficulty || 'متوسط',
                    _unitId: q.unitId, _unitTitle: q.unitTitle, _lessonId: q.lessonId,
                })),
            });
        } catch (e) { toast(faErr(e)); }
    }

    async function submitPlacement(results) {
        const uid = getUserId();
        if (!uid) return null;
        try {
            const r = await api('/api/learn/placement/submit', {
                method: 'POST',
                body: JSON.stringify({
                    user_id: uid,
                    seed: placementSeed,
                    results: results.map(res => ({
                        index: res.index,
                        chosen: (res.chosen !== undefined ? res.chosen : null),
                        ms: res.ms || 0, hints: res.hints || 0,
                    })),
                }),
            });
            return r.success ? (r.report || null) : null;
        } catch (e) { return null; }
    }

    /* ── راند ۲۷: مسیر درسنامهٔ «🏅 سمپاد» — فصل‌به‌فصل کتاب، طراحی دولینگویی ── */
    async function loadSampad() {
        const uid = getUserId();
        const host = document.getElementById('learn-path');
        if (!host) return;
        /* گیت سمت کلاینت — بدون درخواست اضافه و بدون نویز 403 در کنسول؛
           گیت واقعی و امن، سرور است (403 روی /api/learn/sampad) */
        if (!uid || !isSampad()) {
            sampadData = null;
            renderSampadGate(host, uid ? undefined : 'برای دیدن بخش سمپاد ابتدا وارد حساب شو.');
            return;
        }
        host.innerHTML = skeletonHtml();
        try {
            const url = `/api/learn/sampad?user_id=${uid}&grade=${currentGrade}`;
            const data = await api(url);
            sampadData = data;
            setGradeBadge(data);
            renderSampadPath(data, host);
        } catch (e) {
            sampadData = null;
            renderSampadGate(host, e && e.message);
        }
    }

    function renderSampadGate(host, msg) {
        const guest = (typeof isGuestUser === 'function') && isGuestUser();
        host.innerHTML = `
            <div class="smp-gate">
                <div class="smp-gate__medal" aria-hidden="true">${ico('medal')}</div>
                <div class="smp-gate__lock" aria-hidden="true">${ico('lock', 'ds-ico--sm')}</div>
                <b>بخش ویژهٔ سمپاد</b>
                <p>${esc(msg || 'این بخش فقط برای دانش‌آموزان سمپاد (تیزهوشان) باز می‌شود.')}</p>
                <p class="smp-gate__hint">درسنامهٔ فصل‌به‌فصل کتاب «ریاضیات — محتوای تکمیلی ویژهٔ مدارس استعدادهای درخشان» با تمرین‌های تعاملی، آزمون فصل‌ها و مسیر مخصوص — دقیقاً هم‌تراز با کتاب پایهٔ خودت.</p>
                ${guest
                    ? '<p class="smp-gate__hint">برای دسترسی، ابتدا وارد حساب کاربری شو.</p>'
                    : '<button type="button" class="smp-gate__cta" id="smp-gate-profile">فعال‌سازی نشان سمپاد از پروفایل</button>'}
            </div>`;
        const cta = host.querySelector('#smp-gate-profile');
        if (cta) cta.addEventListener('click', () => {
            if (typeof navigateToPage === 'function') navigateToPage('profile');
        });
    }

    function renderSampadPath(data, host) {
        const all = data.extraUnits ? (data.units || []).concat(data.extraUnits) : (data.units || []);
        const units = all.filter(u => !u.extra);
        const extras = all.filter(u => u.extra);
        if (!units.length) {
            renderSampadGate(host, 'هنوز درسنامه‌ای برای پایهٔ تو ثبت نشده — به‌زودی اضافه می‌شود!');
            return;
        }
        const firstOpen = units.find(u => u.state !== 'done');
        const activeId = sampadExpandedId || (firstOpen ? firstOpen.id : (units[units.length - 1] || {}).id);
        const doneAll = units.reduce((s, u) => s + (u.doneCount || 0), 0);
        const totalAll = units.reduce((s, u) => s + (u.lessonCount || 0), 0);
        const pctAll = Math.round(doneAll / Math.max(1, totalAll) * 100);
        const chaptersDone = units.filter(u => u.test && u.test.passed).length;

        host.innerHTML = `
            <div class="smp-hero">
                <div class="smp-hero__medal" aria-hidden="true">${ico('medal')}</div>
                <div class="smp-hero__copy">
                    <b>سمپاد — درسنامهٔ فصل‌به‌فصل</b>
                    <small>ریاضیات · محتوای تکمیلی ویژهٔ مدارس استعدادهای درخشان — دقیقاً هم‌تراز با فصل‌های کتابِ پایهٔ ${esc(String(data.grade || currentGrade) === '7' ? 'هفتم' : String(data.grade || currentGrade) === '9' ? 'نهم' : 'هشتم')}</small>
                    <div class="smp-hero__chips">
                        <span class="smp-chip">${fa(units.length)} فصل</span>
                        <span class="smp-chip">${fa(totalAll)} درس</span>
                        <span class="smp-chip">${fa(chaptersDone)} آزمون قبول</span>
                    </div>
                </div>
                <span class="smp-hero__ring">${ringSvg(pctAll, 64, 7)}</span>
            </div>
            ${_unitsHtml(units, activeId, { chapterBadges: true })}
            ${extras.length ? `<div class="duo-extras-head">تمرین و بازی‌های تکمیلی</div>${_unitsHtml(extras, pathExpandedId, { chapterBadges: false })}` : ''}`;

        _wireUnits(
            host,
            () => sampadExpandedId,
            (v) => { sampadExpandedId = v; },
            () => renderSampadPath(sampadData, host),
        );
        renderTex(host);
    }

    function nodeHtml(l, li, unit, isCurrent) {
        const zigzag = li % 4;
        const offset = { 0: '0px', 1: '-58px', 2: '0px', 3: '58px' }[zigzag];
        const locked = l.state === 'locked';
        const done = l.state === 'done';
        const active = l.state === 'active';
        const cls = ['duo-node', locked ? 'duo-node--locked' : '', done ? 'duo-node--done' : '', active ? 'duo-node--active' : ''].join(' ');
        const icon = locked ? ico('lock') : done ? ico('check') : emojiIcon(unit.icon, 'star');
        const stars = starsHtml(l.stars);
        return `
            <div class="duo-nodewrap ${isCurrent ? 'duo-nodewrap--current' : ''}" style="transform:translateX(${offset})">
                ${isCurrent ? '<span class="duo-node__start">شروع</span>' : ''}
                <button type="button" class="${cls}"
                        data-open-lesson="${esc(l.id)}" ${locked ? 'data-locked="1" aria-disabled="true"' : ''}
                        title="${esc(l.title)}${l.exerciseCount ? ` — ${fa(l.exerciseCount)} تمرین` : ''}${l.xp ? ` · ${fa(l.xp)} XP` : ''}"
                        ${isCurrent ? 'aria-current="step"' : ''}
                        aria-label="${esc(l.title)}${l.exerciseCount ? `، ${fa(l.exerciseCount)} تمرین` : ''}${locked ? ' — قفل است؛ اول درس قبل را کامل کن' : done ? ' — کامل شده' : isCurrent ? ' — درس فعلی' : ''}">
                    <span class="duo-node__orb" aria-hidden="true">${icon}</span>
                    ${done ? `<span class="duo-node__stars" aria-hidden="true">${stars}</span>` : ''}
                </button>
                <span class="duo-node__caption${locked ? ' duo-node__caption--locked' : ''}">${esc(l.title)}${l.exerciseCount ? `<span class="duo-node__xp">${fa(l.exerciseCount)} تمرین</span>` : ''}${done && l.xp ? `<span class="duo-node__xp">${fa(l.xp)} XP</span>` : ''}</span>
            </div>`;
    }

    function testNodeHtml(u, isCurrent) {
        const t = u.test || {};
        const passed = !!t.passed;
        const locked = u.state === 'locked';
        const cls = ['duo-node', 'duo-node--test', locked ? 'duo-node--locked' : '', passed ? 'duo-node--done duo-node--active' : 'duo-node--active'].join(' ');
        return `
            <div class="duo-nodewrap duo-nodewrap--test ${isCurrent ? 'duo-nodewrap--current' : ''}">
                ${isCurrent ? '<span class="duo-node__start">آزمون!</span>' : ''}
                <button type="button" class="${cls}" data-open-test="${esc(u.id)}" ${locked ? 'data-locked="1" aria-disabled="true"' : ''}
                        ${isCurrent ? 'aria-current="step"' : ''}
                        aria-label="${esc(t.title || 'آزمون فصل')}${locked ? ' — قفل است' : passed ? ' — قبول شده' : ''}">
                    <span class="duo-node__orb" aria-hidden="true">${ico(passed ? 'trophy' : 'medal')}</span>
                </button>
                <span class="duo-node__caption${locked ? ' duo-node__caption--locked' : ''}">${esc(t.title || 'آزمون فصل')} · ${fa(t.questionCount || 0)} سؤال</span>
            </div>`;
    }

    // ─────────────────────────── textbook (کتاب درسی) ───────────────────────────

    function openPdfModal(title, url) {
        const existing = document.getElementById('tb-pdf-modal');
        if (existing) existing.remove();
        const modal = document.createElement('div');
        modal.id = 'tb-pdf-modal';
        modal.className = 'tb-pdf-modal';
        modal.innerHTML = `
            <div class="tb-pdf-modal__box" role="dialog" aria-modal="true" aria-label="${esc(title)}">
                <div class="tb-pdf-modal__head">
                    <span>${esc(title)}</span>
                    <div style="display:flex;gap:8px;align-items:center;flex-shrink:0">
                        <a class="tb-pdf-btn tb-pdf-btn--dl" style="flex:0 0 auto;white-space:nowrap;padding:5px 12px" href="${esc(url)}?download=1" download>دانلود PDF</a>
                        <button type="button" class="tb-pdf-btn tb-pdf-btn--open" style="flex:0 0 auto;white-space:nowrap;padding:5px 12px" data-close-pdf>بستن ✕</button>
                    </div>
                </div>
                <iframe class="tb-pdf-modal__frame" src="${esc(url)}" title="${esc(title)}"></iframe>
            </div>`;
        document.body.appendChild(modal);
        const onKey = (ev) => {
            if (ev.key === 'Escape') {
                modal.remove();
                document.removeEventListener('keydown', onKey);
            }
        };
        document.addEventListener('keydown', onKey);
        modal.addEventListener('click', (ev) => {
            if (ev.target === modal || ev.target.closest('[data-close-pdf]')) {
                modal.remove();
                document.removeEventListener('keydown', onKey);
            }
        });
    }

    function renderBook(data, host) {
        const chapters = data.chapters || [];
        if (!chapters.length) { host.innerHTML = '<p style="text-align:center;padding:30px">کتابی برای این پایه یافت نشد.</p>'; return; }

        const firstOpen = chapters.find(c => c.state !== 'done');
        const activeId = bookExpandedId || (firstOpen ? firstOpen.id : (chapters[chapters.length - 1] || {}).id);
        const catalog = data.catalog || [];

        const catalogHtml = catalog.length ? `
            <div class="tb-pdf-library">
                ${catalog.map(b => {
                    const isSampad = b.kind === 'sampad';
                    const mb = ((b.file_size || 0) / (1024 * 1024)).toFixed(1);
                    return `
                    <div class="tb-pdf-card ${isSampad ? 'tb-pdf-card--sampad' : ''}">
                        <div class="tb-pdf-card__top">
                            <span class="tb-pdf-card__title">${ico(isSampad ? 'medal' : 'book', 'ds-ico--sm')} ${esc(b.title)}</span>
                        </div>
                        <div class="tb-pdf-card__meta">${fa(b.total_pages || 0)} صفحه · ${fa((b.chapters || []).length)} فصل · ${fa(mb)} مگابایت</div>
                        <div class="tb-pdf-card__actions">
                            <button type="button" class="tb-pdf-btn tb-pdf-btn--open" data-open-pdf="${esc(b.pdf_url)}" data-pdf-title="${esc(b.title)}">مطالعهٔ کتاب (PDF)</button>
                            <a class="tb-pdf-btn tb-pdf-btn--dl" href="${esc(b.pdf_url)}?download=1" download>دانلود</a>
                        </div>
                    </div>`;
                }).join('')}
            </div>
            <div class="tb-kb-search">
                <input type="search" class="tb-kb-search__input" id="tb-kb-search-input"
                       placeholder="جست‌وجوی سریع در متن واقعی کتاب وزارتی و سمپاد (مثلاً: فیثاغورس، مجموعه، رادیکال)..." />
                <div class="tb-kb-results" id="tb-kb-results" style="display:none"></div>
            </div>` : '';

        host.innerHTML = `
            <div class="tb-bookhead">
                <div class="tb-bookhead__title">${ico('book')} ${esc(data.bookTitle || '')}</div>
                ${data.sourceNote ? `<div class="tb-bookhead__src">${esc(data.sourceNote)}</div>` : ''}
                <div class="tb-bookhead__stat">درس‌های کامل‌شده: <b>${fa(data.completedLessons || 0)}</b> از ${fa(data.totalLessons || 0)}</div>
            </div>` + catalogHtml + chapters.map((c, ci) => {
            const collapsed = c.id !== activeId;
            const doneChapter = c.state === 'done';
            const pct = Math.round((c.doneCount || 0) / Math.max(1, c.lessonCount || 1) * 100);
            return `
            <div class="duo-unit tb-chapter ${c.state === 'locked' ? 'duo-unit--locked' : ''} ${collapsed ? 'duo-unit--collapsed' : ''}" data-unit="${esc(c.id)}">
                <div class="duo-unit-banner duo-unit__toggle ${doneChapter ? 'duo-unit-banner--done' : ''}" data-toggle-unit="${esc(c.id)}"
                     style="--u-c:${esc(c.color || '#4a90d9')};background:linear-gradient(135deg, ${esc(c.color)}, ${esc(c.color)}cc)">
                    <span class="duo-unit-banner__medal" aria-hidden="true">${emojiIcon(c.icon, 'book')}</span>
                    <div class="duo-unit-banner__titles">
                        <div class="duo-unit-banner__title">فصل ${fa(c.num || ci + 1)}: ${esc(c.title)}</div>
                        <div class="duo-unit-banner__sub">${esc((c.intro || '').slice(0, 74))}${(c.intro || '').length > 74 ? '…' : ''}</div>
                        <div class="tb-chapter-meta"><span class="tb-chip">صفحه ${esc(c.pages || '')}</span><span class="tb-chip">${fa(c.lessonCount || 0)} درس</span></div>
                    </div>
                    <span class="duo-unit-banner__count">${fa(c.doneCount || 0)} از ${fa(c.lessonCount || 0)} درس</span>
                    <span class="duo-unit-banner__chev" aria-hidden="true"><svg class="ds-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></span>
                    <span class="duo-unit-banner__progress"><i style="width:${pct}%"></i></span>
                </div>
                <div class="duo-path">
                    ${collapsed ? '' : (c.lessons || []).map((l, li) => tbNodeHtml(l, li, c, (c.lessons || [])[li - 1])).join('')}
                    ${collapsed ? '' : tbTestNodeHtml(c)}
                </div>
            </div>`;
        }).join('');

        host.querySelectorAll('[data-toggle-unit]').forEach(el => {
            el.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); }
            });
            el.addEventListener('click', () => {
                const id = el.dataset.toggleUnit;
                bookExpandedId = (bookExpandedId === id) ? null : id;
                renderBook(bookData, host);
                const unit = host.querySelector(`[data-unit="${CSS.escape(id)}"]`);
                if (unit && bookExpandedId === id) {
                    unit.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    try { if (window.Hoosha) window.Hoosha.say('فصل جدید کتاب! <b>بزن بریم</b> 📗', 2600); } catch (e) {}
                }
            });
        });
        host.querySelectorAll('[data-open-tb-lesson]').forEach(el => {
            el.addEventListener('click', () => openTbLesson(el.dataset.openTbLesson));
        });
        host.querySelectorAll('[data-open-tb-test]').forEach(el => {
            el.addEventListener('click', () => openChapterTest(el.dataset.openTbTest));
        });
        host.querySelectorAll('[data-open-pdf]').forEach(el => {
            el.addEventListener('click', () => openPdfModal(el.dataset.pdfTitle || 'کتاب درسی', el.dataset.openPdf));
        });
        const kbInput = host.querySelector('#tb-kb-search-input');
        const kbResults = host.querySelector('#tb-kb-results');
        if (kbInput && kbResults) {
            let kbTimer = null;
            kbInput.addEventListener('input', () => {
                clearTimeout(kbTimer);
                const q = kbInput.value.trim();
                if (q.length < 2) {
                    kbResults.style.display = 'none';
                    kbResults.innerHTML = '';
                    return;
                }
                kbTimer = setTimeout(async () => {
                    try {
                        const res = await api(`/api/textbook/search?grade=${encodeURIComponent(currentGrade)}&q=${encodeURIComponent(q)}`);
                        const items = (res && res.results) || [];
                        kbResults.style.display = 'flex';
                        if (!items.length) {
                            kbResults.innerHTML = '<div class="tb-kb-hit">موردی در متن کتاب‌های این پایه یافت نشد.</div>';
                            return;
                        }
                        kbResults.innerHTML = items.map(it => `
                            <div class="tb-kb-hit">
                                <div class="tb-kb-hit__head">
                                    <span class="tb-kb-hit__badge ${it.kind === 'sampad' ? 'tb-kb-hit__badge--sampad' : ''}">${it.kind === 'sampad' ? 'سمپاد تکمیلی' : 'وزارتی'}</span>
                                    <span>فصل ${fa(it.chapter_num)}: ${esc(it.chapter_title || '')}</span>
                                </div>
                                <div>${esc(it.snippet || '')}</div>
                            </div>`).join('');
                    } catch (err) {
                        kbResults.style.display = 'none';
                    }
                }, 260);
            });
        }
    }

    function tbNodeHtml(l, li, ch, prev) {
        const zigzag = li % 4;
        const offset = { 0: '0', 1: '-52px', 2: '0', 3: '52px' }[zigzag];
        const locked = l.state === 'locked';
        const done = l.state === 'done';
        const cls = ['duo-node', locked ? 'duo-node--locked' : '', done ? 'duo-node--done' : '', l.state === 'active' ? 'duo-node--active' : ''].join(' ');
        const icon = locked ? ico('lock') : done ? ico('check') : emojiIcon(ch.icon, 'book');
        const stars = starsHtml(l.stars);
        // راند ۷: سرصفحهٔ گروه — هر درسِ کتاب، خوشه‌ای از ریزدرس‌هاست
        const groupChanged = l.group && l.group !== (prev && prev.group);
        const groupChip = groupChanged ? `
            <div class="tb-group-head">
                <span class="tb-group-head__line"></span>
                <span class="tb-group-head__chip">${esc(l.group)}</span>
                <span class="tb-group-head__line"></span>
            </div>` : '';
        const kindIcon = { example: 'pencil', formula: 'calculator', practice: 'zap', quiz: 'trophy', summary: 'sparkles', review: 'refresh' }[l.kind] || 'pencil';
        return `${groupChip}
            <div class="duo-nodewrap" style="transform:translateX(${offset})">
            <button type="button" class="${cls}"
                    data-open-tb-lesson="${esc(l.id)}" ${locked ? 'disabled' : ''}
                    aria-label="${esc(l.title)}${locked ? ' — قفل است' : done ? ' — کامل شده' : ''}">
                <span class="duo-node__book" aria-hidden="true">${ico(kindIcon, 'ds-ico--sm')}</span>
                <span class="duo-node__orb" aria-hidden="true">${icon}</span>
                ${done ? `<span class="duo-node__stars" aria-hidden="true">${stars}</span>` : ''}
            </button>
            <span class="duo-node__caption${locked ? ' duo-node__caption--locked' : ''}">${esc(l.title)}${l.pages ? ' · ص ' + esc(l.pages) : ''}</span>
            </div>`;
    }

    function tbTestNodeHtml(c) {
        const t = c.test || {};
        const passed = !!t.passed;
        const locked = c.state === 'locked';
        const cls = ['duo-node', 'duo-node--test', locked ? 'duo-node--locked' : '', passed ? 'duo-node--done duo-node--active' : 'duo-node--active'].join(' ');
        return `
            <div class="duo-nodewrap duo-nodewrap--test">
            <button type="button" class="${cls}" data-open-tb-test="${esc(c.id)}" ${locked ? 'disabled' : ''}
                    aria-label="${esc(t.title || 'آزمون فصل')}${locked ? ' — قفل است' : passed ? ' — قبول شده' : ''}">
                <span class="duo-node__orb" aria-hidden="true">${ico(passed ? 'trophy' : 'medal')}</span>
            </button>
            <span class="duo-node__caption${locked ? ' duo-node__caption--locked' : ''}">${esc(t.title || 'آزمون پایان فصل')} · ${fa(t.questionCount || 0)} سؤال</span>
            </div>`;
    }

    async function openTbLesson(lessonId) {
        const uid = getUserId();
        try {
            const url = uid ? `/api/textbook/lesson/${encodeURIComponent(lessonId)}?user_id=${uid}` : `/api/textbook/lesson/${encodeURIComponent(lessonId)}`;
            const info = await api(url);
            if (!info.success || !info.lesson) { toast('درس یافت نشد'); return; }
            /* راند ۳: درس کتاب هم کارت‌به‌کارت است (نه طومار بلند) */
            const L = info.lesson;
            try {
                window.__tbLessonContext = {
                    id: L.id || '', title: L.title || '',
                    chTitle: (info.chapter && info.chapter.title) || '',
                };
            } catch (_) { }
            startPlayer({
                kind: 'textbook',
                lessonId: L.id,
                title: L.title,
                summary: L.summary || '',
                objectives: L.objectives || [],
                theory: (L.sections || []).map(sec => ({
                    icon: sec.icon || '', title: sec.heading || '', body: sec.body || '',
                })),
                formulas: L.formulas || [],
                mistakes: L.mistakes || [],
                examples: L.examples || [],
                exercises: L.exercises || [],
            });
        } catch (e) { toast(faErr(e)); }
    }

    function showTbReader(info) {
        closeTbReader();
        const L = info.lesson;
        /* راند ۱۱: طوطی بداند کاربر کدام درسنامه را باز کرده */
        try {
            window.__tbLessonContext = {
                id: L.id || '',
                title: L.title || '',
                chTitle: (info.chapter && info.chapter.title) || '',
            };
        } catch (_) { }
        const el = document.createElement('div');
        el.id = 'tb-reader';
        el.className = 'tb-reader';
        el.style.setProperty('--tb-accent', (info.chapter && info.chapter.color) || '#4a90d9');
        el.style.setProperty('--tb-accent-deep', shadeHex((info.chapter && info.chapter.color) || '#4a90d9', -28));
        el.style.setProperty('--tb-accent-soft', shadeHex((info.chapter && info.chapter.color) || '#4a90d9', 78));
        el.innerHTML = `
            <div class="tb-reader__head">
                <button type="button" class="tb-reader__close" id="tb-reader-close" title="بستن" aria-label="بستن درسنامه">✖</button>
                <div class="tb-reader__head-meta">
                    <span class="tb-reader__chapter">${esc(info.chapter ? `فصل ${fa(info.chapter.num)}: ${info.chapter.title}` : '')}</span>
                    <span class="tb-reader__title">${esc(L.title)}</span>
                </div>
                ${L.pages ? `<span class="tb-reader__pages">📄 ${esc(L.pages)}</span>` : ''}
            </div>
            <div class="tb-reader__body" id="tb-reader-body">
                ${L.summary ? `<div class="tb-reader__summary">💡 ${esc(L.summary)}</div>` : ''}
                <div class="duo-lesson-figure" id="tb-lesson-figure"></div>
                ${(L.objectives || []).length ? `
                <div class="tb-reader__objectives">
                    <h4>🎯 در این درس می‌آموزی:</h4>
                    <ul>${L.objectives.map(o => `<li>${esc(o)}</li>`).join('')}</ul>
                </div>` : ''}
                ${(L.sections || []).map(s => `
                <div class="tb-section">
                    <div class="tb-section__head">
                        <span class="tb-section__icon">${s.icon || '📘'}</span>
                        <span class="tb-section__heading">${esc(s.heading)}</span>
                    </div>
                    <div class="tb-section__body">${fmt(s.body)}</div>
                </div>`).join('')}
                ${(L.formulas || []).length ? `
                <div class="tb-formulas">
                    ${L.formulas.map(f => `
                    <div class="tb-formula">
                        <div class="tb-formula__title">🌟 ${esc(f.title)}</div>
                        <div class="tb-formula__latex">${fmt(f.latex)}</div>
                    </div>`).join('')}
                </div>` : ''}
                ${(L.examples || []).map((ex, i) => `
                <div class="tb-example">
                    <div class="tb-example__title">✏️ مثال حل‌شده ${fa(i + 1)}</div>
                    <div class="tb-example__q">${fmt(ex.q)}</div>
                    <ol class="tb-example__steps">${(ex.steps || []).map(s => `<li>${fmt(s.text)}</li>`).join('')}</ol>
                    ${ex.answer ? `<div class="tb-example__answer">✅ جواب: ${fmt(ex.answer)}</div>` : ''}
                    ${ex.note ? `<div class="tb-example__note">📌 ${esc(ex.note)}</div>` : ''}
                </div>`).join('')}
                ${(L.mistakes || []).length ? `
                <div style="margin-top:14px">
                    ${(L.mistakes).map(m => `<div class="tb-mistake"><span class="tb-mistake__icon">⚠️</span><span>${fmt(String(m).replace(/^⚠️\s*/, ''))}</span></div>`).join('')}
                </div>` : ''}
            </div>
            <div class="tb-reader__cta">
                <button type="button" id="tb-start-practice">فهمیدم! شروع تمرین 🎯</button>
            </div>`;
        document.body.appendChild(el);
        /* راند ۴۵: شکل هندسیِ درس بالای درسنامه */
        const tbFig = el.querySelector('#tb-lesson-figure');
        if (tbFig && window.LearnFigures) { try { window.LearnFigures.mount(tbFig, { id: L.id, title: L.title }); } catch (e) { tbFig.remove(); } }
        el.querySelector('#tb-reader-close').addEventListener('click', closeTbReader);
        el.querySelector('#tb-start-practice').addEventListener('click', () => {
            closeTbReader();
            startPlayer({
                kind: 'textbook',
                lessonId: L.id,
                title: L.title,
                theory: [],
                examples: [],
                exercises: L.exercises || [],
            });
            document.body.style.overflow = 'hidden';
        });
        renderTex(el);
        document.body.style.overflow = 'hidden';
    }

    window.closeTbReader = closeTbReader;
    function closeTbReader() {
        const el = document.getElementById('tb-reader');
        if (el) el.remove();
        /* راند ۱۱: طوطی از درسِ باز آگاه است — بستن خواننده = پاک‌کردن زمینه */
        try { delete window.__tbLessonContext; } catch (_) { window.__tbLessonContext = undefined; }
        if (!document.getElementById('duo-player')) document.body.style.overflow = '';
    }

    function shadeHex(hex, amt) {
        try {
            let h = String(hex || '').replace('#', '');
            if (h.length === 3) h = h.split('').map(c => c + c).join('');
            const num = parseInt(h, 16);
            let r = (num >> 16) + amt, g = ((num >> 8) & 0xff) + amt, b = (num & 0xff) + amt;
            r = Math.max(0, Math.min(255, r)); g = Math.max(0, Math.min(255, g)); b = Math.max(0, Math.min(255, b));
            return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
        } catch (e) { return hex; }
    }

    async function openChapterTest(chapterId) {
        const uid = getUserId();
        try {
            const test = await api(`/api/textbook/chapter/${encodeURIComponent(chapterId)}/test`);
            if (!test.success || !test.questions) { toast('آزمون یافت نشد'); return; }
            startPlayer({
                kind: 'tb-test',
                chapterId: chapterId,
                title: test.title || 'آزمون پایان فصل',
                theory: [],
                examples: [],
                exercises: test.questions || [],
                xpReward: test.xpReward || 40,
            });
        } catch (e) { toast(faErr(e)); }
    }

    // ─────────────────────────── lesson player ───────────────────────────
    const MAX_HEARTS = 5;

    /* ── راند ۳۲: مرور هوشمند — جلسه‌ی شخصی‌سازی‌شده از اشتباه‌ها/ضعف‌ها ── */
    async function openReview() {
        const uid = getUserId();
        if (!uid) { toast('برای مرور هوشمند ابتدا وارد حساب خودت شو'); return; }
        try {
            const btn = document.getElementById('learn-review-btn');
            if (btn) btn.disabled = true;
            const r = await api('/api/review/start', { method: 'POST', body: JSON.stringify({}) });
            if (!r.success || !r.exercises || !r.exercises.length) {
                toast(r.error || 'الان چیزی برای مرور فوری نداری — عالی! 🎉');
                return;
            }
            startPlayer({
                kind: 'review',
                lessonId: null,
                title: r.title || 'مرور هوشمند',
                theory: r.theory || [],
                examples: [],
                exercises: r.exercises,
                reviewProfile: r.profile || 'medium',
            });
        } catch (e) { toast(faErr(e)); }
        finally {
            const btn = document.getElementById('learn-review-btn');
            if (btn) btn.disabled = false;
        }
    }

    async function refreshReviewBadge() {
        const el = document.getElementById('ls-review');
        if (!el) return;
        const uid = getUserId();
        if (!uid) { el.textContent = '—'; return; }
        try {
            const r = await api('/api/review/plan');
            const plan = r && r.plan;
            if (!plan) { el.textContent = '—'; return; }
            if (!plan.available) { el.textContent = 'تمیز! ✨'; return; }
            const n = (plan.mistakes || []).length + (plan.weakSkills || []).length + (plan.staleTopics || []).length;
            el.textContent = n ? `${fa(n)} آیتم` : 'تمیز! ✨';
        } catch (e) { el.textContent = '—'; }
    }

    /* ── راند ۳۲: معلم AI — نوار اقدامات تدریس داخل پخش‌کننده ── */
    function tutorBarHtml() {
        return `
            <div class="duo-tutor-bar">
                <button type="button" class="duo-tutor-btn" data-act="teach">${ico('users')} از اول درسم بده</button>
                <button type="button" class="duo-tutor-btn" data-act="example">${ico('pencil')} مثال جدید بساز</button>
                <button type="button" class="duo-tutor-btn" data-act="advanced">${ico('zap')} عمیق‌ترش کن</button>
            </div>
            <div class="duo-tutor-out" id="duo-tutor-out" hidden></div>`;
    }

    function wireTutorBar() {
        const body = document.getElementById('duo-body');
        if (!body) return;
        body.querySelectorAll('.duo-tutor-btn[data-act]').forEach(btn => {
            btn.addEventListener('click', async () => {
                await runTutorAction(btn.dataset.act, btn);
            });
        });
    }

    async function runTutorAction(act, btn) {
        if (!player || !player.cfg || !player.cfg.lessonId) return;
        const out = document.getElementById('duo-tutor-out');
        const label = btn.textContent;
        btn.disabled = true;
        btn.textContent = '⏳ معلم در حال آماده‌سازی…';
        try {
            let endpoint, body;
            if (act === 'teach') {
                endpoint = '/api/tutor/teach';
                body = { lesson_id: player.cfg.lessonId };
            } else if (act === 'example') {
                endpoint = '/api/tutor/example';
                body = { lesson_id: player.cfg.lessonId, difficulty: 'متوسط' };
            } else {
                endpoint = '/api/tutor/advanced';
                body = { lesson_id: player.cfg.lessonId };
            }
            const r = await api(endpoint, { method: 'POST', body: JSON.stringify(body) });
            if (!r.success) { toast(r.error || 'الان ممکن نشد؛ کمی بعد دوباره امتحان کن'); return; }
            let html = '';
            if (act === 'example' && r.example) {
                html = `<div class="duo-example">
                    <div class="duo-example__title">✏️ مثال تازه‌ی معلم هوشمند${r.fallback ? ' (از خودِ کتاب)' : ''}</div>
                    <div class="duo-example__q">${fmt(r.example.q)}</div>
                    <ol class="duo-example__steps">${(r.example.steps || []).map(s => `<li>${fmt(s.text)}</li>`).join('')}</ol>
                    ${r.example.answer ? `<div class="duo-example__answer">✅ جواب: ${fmt(r.example.answer)}</div>` : ''}
                </div>`;
            } else {
                html = `<div class="duo-tutor-card">
                    <div class="duo-tutor-card__head">${act === 'advanced' ? '🚀 نگاه عمیق‌تر (سمپادی)' : '🧑‍🏫 درس معلم هوشمند'}</div>
                    <div class="duo-tutor-card__body">${fmt(r.text || '')}</div>
                </div>`;
            }
            if (out) {
                out.hidden = false;
                out.innerHTML = html + '<button type="button" class="duo-tutor-close" id="duo-tutor-close">بستن ✖</button>';
                renderTex(out);
                const c = document.getElementById('duo-tutor-close');
                if (c) c.addEventListener('click', () => { out.hidden = true; out.innerHTML = ''; });
                try { out.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {}
            }
        } catch (e) { toast(faErr(e)); }
        finally { btn.disabled = false; btn.textContent = label; }
    }

    /* ── راند ۳۲: تحلیل شخصی خطا — «چرا اشتباه کردم؟» بعد از پاسخ غلط ── */
    function showMistakeHelp(ex) {
        const zone = document.getElementById('duo-exercise');
        if (!zone || document.getElementById('duo-mistake-btn')) return;
        const wrap = document.createElement('div');
        wrap.className = 'duo-mistake-help';
        wrap.innerHTML = `
            <button type="button" class="duo-tutor-btn duo-tutor-btn--mistake" id="duo-mistake-btn">${ico('help')} چرا اشتباه کردم؟</button>
            <div class="duo-tutor-out" id="duo-mistake-out" hidden></div>`;
        zone.appendChild(wrap);
        const btn = document.getElementById('duo-mistake-btn');
        if (!btn) return;
        btn.addEventListener('click', async () => {
            const label = btn.textContent;
            btn.disabled = true;
            btn.textContent = '⏳ معلم در حال تحلیل خطاست…';
            try {
                let chosen = null;
                try {
                    const letterIdx = ['الف', 'ب', 'ج', 'د'];
                    if (ex.type === 'mcq' && player._picked != null) {
                        chosen = (ex.options || [])[player._picked] || letterIdx[player._picked];
                    } else if (ex.type === 'tf') {
                        chosen = player._picked ? 'درست' : 'غلط';
                    } else if (ex.type === 'input') {
                        const inp = document.getElementById('duo-input');
                        chosen = inp ? inp.value : null;
                    }
                } catch (e) {}
                const r = await api('/api/tutor/mistake', {
                    method: 'POST',
                    body: JSON.stringify({
                        lesson_id: ex._lessonId || player.cfg.lessonId || null,
                        question: ex.q || '',
                        chosen: chosen,
                        correct: String(ex.answer != null ? ex.answer : ''),
                    }),
                });
                const out = document.getElementById('duo-mistake-out');
                if (out) {
                    out.hidden = false;
                    out.innerHTML = r.success
                        ? `<div class="duo-tutor-card"><div class="duo-tutor-card__head">🧑‍🏫 تحلیل خطای معلم هوشمند</div><div class="duo-tutor-card__body">${fmt(r.text || '')}</div></div>`
                        : `<div class="duo-tutor-card"><div class="duo-tutor-card__body">${esc(r.error || 'الان ممکن نشد؛ کمی بعد دوباره امتحان کن')}</div></div>`;
                    renderTex(out);
                    try { out.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {}
                }
            } catch (e) { toast(faErr(e)); }
            finally { btn.disabled = false; btn.textContent = label; }
        });
    }

    async function openLesson(lessonId) {
        const uid = getUserId();
        try {
            const info = await api(`/api/learn/lesson/${encodeURIComponent(lessonId)}`);
            if (!info.success || !info.lesson) { toast('درس یافت نشد'); return; }
            startPlayer({
                kind: 'lesson',
                lessonId: lessonId,
                title: info.lesson.title || 'درس',
                theory: info.lesson.theory || [],
                examples: info.lesson.examples || [],
                exercises: info.lesson.exercises || [],
                skill: info.skill || {},
            });
        } catch (e) { toast(faErr(e)); }
    }

    async function openUnitTest(unitId) {
        const uid = getUserId();
        try {
            const test = await api(`/api/learn/unit/${encodeURIComponent(unitId)}/test`);
            if (!test.success || !test.questions) { toast('آزمون یافت نشد'); return; }
            startPlayer({
                kind: 'unit-test',
                unitId: unitId,
                title: test.title || 'آزمون فصل',
                theory: [],
                examples: [],
                exercises: test.questions || [],
                xpReward: test.xpReward || 40,
            });
        } catch (e) { toast(faErr(e)); }
    }

    /* ═══ راند ۳: ساخت توالی کارت‌های درس ═══
       قلاب ← (مفهوم/مثال ← «خودت امتحان کن»)… ← جمع‌بندی ← تمرین‌های باقی‌مانده.
       آزمون‌ها/مرور/تعیین سطح: فقط کارت تمرین (رفتار قبلی). */
    function splitBody(body) {
        const text = String(body || '').trim();
        if (!text) return [];
        if (text.length <= 560) return [text];
        const paras = text.split(/\n{2,}|\n/).map(t => t.trim()).filter(Boolean);
        const chunks = [];
        let cur = '';
        const push = () => { if (cur.trim()) chunks.push(cur.trim()); cur = ''; };
        (paras.length > 1 ? paras : [text]).forEach(par => {
            if (par.length > 560) {
                push();
                const sentences = par.split(/(?<=[.؟!؛])\s+/);
                sentences.forEach(sen => {
                    if ((cur + ' ' + sen).length > 520 && cur) push();
                    cur = cur ? cur + ' ' + sen : sen;
                });
                push();
            } else if ((cur + '\n' + par).length > 560 && cur) { push(); cur = par; }
            else cur = cur ? cur + '\n' + par : par;
        });
        push();
        return chunks.length ? chunks : [text];
    }

    function buildCards(cfg) {
        const exercises = cfg.exercises || [];
        const isLesson = cfg.kind === 'lesson' || cfg.kind === 'textbook';
        const theory = cfg.theory || [];
        const examples = cfg.examples || [];
        if (!isLesson || (!theory.length && !examples.length && !cfg.summary)) {
            return exercises.map((_, i) => ({ kind: 'exercise', exIdx: i }));
        }
        const cards = [{ kind: 'hook' }];
        const units = [];
        theory.forEach(card => {
            splitBody(card.body).forEach((chunk, ci) => {
                units.push({ kind: 'concept', icon: card.icon || '', title: card.title || '', body: chunk, part: ci });
            });
        });
        (cfg.formulas || []).forEach(f => units.push({ kind: 'formula', title: f.title || '', latex: f.latex || '' }));
        examples.forEach(ex => units.push({ kind: 'example', example: ex }));
        let exIdx = 0;
        units.forEach((unit, ui) => {
            cards.push(unit);
            /* بعد از هر واحد آموزشی یک «خودت امتحان کن» — تا وقتی تمرین مانده
               و برای جمع‌بندی/پایان دست‌کم چیزی نمی‌ماند، همه را پخش می‌کنیم */
            const unitsLeft = units.length - ui - 1;
            if (exIdx < exercises.length && (ui % 1 === 0) && exercises.length - exIdx > 0 && (unitsLeft === 0 || exIdx < exercises.length)) {
                if (exIdx < exercises.length && (exercises.length - exIdx) >= 1 && ui < exercises.length + unitsLeft) {
                    /* فقط وقتی تمرین‌ها از واحدها کمتر نیستند یا اوایل مسیر هستیم */
                    if (exercises.length >= units.length || ui < exercises.length) {
                        cards.push({ kind: 'exercise', exIdx: exIdx++ });
                    }
                }
            }
        });
        cards.push({ kind: 'recap' });
        while (exIdx < exercises.length) cards.push({ kind: 'exercise', exIdx: exIdx++ });
        return cards;
    }

    function resumeKey(cfg) {
        const id = cfg.lessonId || cfg.chapterId || cfg.unitId || '';
        return id ? 'ds-resume:' + cfg.kind + ':' + id : null;
    }
    function saveResume() {
        if (!player || player._finished) return;
        const key = resumeKey(player.cfg);
        const at = player.phase === 'next' ? player.cardIdx + 1 : player.cardIdx;
        if (!key || at <= 0) return;
        try {
            localStorage.setItem(key, JSON.stringify({
                v: 1, cardIdx: at, results: player.results,
                hearts: player.hearts, combo: player.combo, maxCombo: player.maxCombo,
                ts: Date.now(),
            }));
        } catch (e) { /* noop */ }
    }
    function clearResume(cfg) {
        const key = resumeKey(cfg || (player && player.cfg) || {});
        if (key) { try { localStorage.removeItem(key); } catch (e) { /* noop */ } }
    }
    function loadResume(cfg, cards) {
        const key = resumeKey(cfg);
        if (!key) return null;
        try {
            const raw = localStorage.getItem(key);
            if (!raw) return null;
            const data = JSON.parse(raw);
            if (!data || data.v !== 1 || !(data.cardIdx > 0) || data.cardIdx >= cards.length) return null;
            if (Date.now() - (data.ts || 0) > 7 * 24 * 3600 * 1000) return null;
            if (!Array.isArray(data.results)) return null;
            return data;
        } catch (e) { return null; }
    }

    function startPlayer(cfg) {
        closePlayer();
        if (Array.isArray(cfg.exercises)) {
            const seen = new Set();
            cfg = { ...cfg, exercises: cfg.exercises.filter(ex => {
                const q = String((ex && (ex.q || ex.question)) || '').trim();
                if (!q || seen.has(q)) return !q;
                seen.add(q);
                return true;
            }) };
        }
        const cards = buildCards(cfg);
        player = {
            cfg: cfg,
            cards: cards,
            cardIdx: 0,
            idx: 0,
            results: [],
            hearts: (cfg.kind === 'lesson' || cfg.kind === 'textbook') ? MAX_HEARTS : null,
            answered: false,
            orderState: null,
            stepState: null,
            lessonStartAt: Date.now(),
            combo: 0,
            maxCombo: 0,
            phase: 'card',
            _retried: false,
        };
        const saved = loadResume(cfg, cards);
        if (saved) {
            player._resume = saved;
            player.cards = [{ kind: 'resume' }].concat(cards);
        }
        renderPlayer();
        document.body.style.overflow = 'hidden';
    }

    function closePlayer() {
        /* راند ۴۳: تایمرهای معلقِ این جلسه لغو شوند — قبلاً setTimeout های گام‌ها
           پس از بستن پلیر شلیک می‌شدند و روی «جلسهٔ جدید» سؤال می‌پراندند */
        if (player) {
            player._dead = true;
            (player._timers || []).forEach(t => { try { clearTimeout(t); } catch (e) { /* noop */ } });
        }
        saveResume();
        closeScratch();
        const el = document.getElementById('duo-player');
        if (el) el.remove();
        document.querySelectorAll('#duo-complete').forEach(n => n.remove());
        document.body.style.overflow = '';
        player = null;
        /* بنر «درس نیمه‌کاره» همان لحظه روی مسیر دیده شود */
        try {
            const host = document.getElementById('learn-path');
            if (host && pathData && host.querySelector('.duo-pathhead')) renderPath(pathData, host);
        } catch (e) { /* noop */ }
    }
    /* QA راند ۴: ناوبری برنامه‌ای (هش/Back/منو) پلیر را هم ببندد */
    window.closeLessonPlayer = closePlayer;

    /* راند ۴۳: setTimeout وابسته به جلسهٔ پلیر — با بستن/تعویض پلیر لغو می‌شود */
    function playerTimer(fn, ms) {
        const p = player;
        const t = setTimeout(() => {
            if (!player || player._dead || player !== p) return;
            fn();
        }, ms);
        if (p) {
            p._timers = p._timers || [];
            p._timers.push(t);
        }
        return t;
    }

    function ico(name, cls) {
        return (typeof window.DSIcon === 'function') ? window.DSIcon(name, cls) : '';
    }

    function renderPlayer() {
        const el = document.createElement('div');
        el.id = 'duo-player';
        el.className = 'duo-player';
        el.setAttribute('role', 'dialog');
        el.setAttribute('aria-label', player.cfg.title || 'درس');
        el.innerHTML = `
            <div class="duo-player__head">
                <button type="button" class="duo-player__close" id="duo-close" title="خروج از درس" aria-label="خروج از درس">${ico('x')}</button>
                <div class="duo-progress" role="progressbar" aria-label="پیشرفت درس" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="duo-progress"><div class="duo-progress__fill" id="duo-progress-fill"></div></div>
                <span class="duo-player__counter" id="duo-counter" aria-live="polite"></span>
                <span id="duo-combo-zone"></span>
                <button type="button" class="duo-player__tool" id="duo-scratch-btn" title="چرک‌نویس" aria-label="باز و بسته کردن چرک‌نویس" aria-pressed="false">${ico('pen')}</button>
                ${player.cfg.kind === 'lesson' || player.cfg.kind === 'textbook'
                    ? `<span class="duo-player__hearts" id="duo-hearts" role="img" aria-label="قلب‌های باقی‌مانده">${heartsHtml()}</span>`
                    : (player.cfg.kind === 'placement'
                        ? `<span class="duo-badge">تعیین سطح</span>`
                        : `<span class="duo-badge">${player.cfg.kind === 'review' ? 'مرور هوشمند' : 'آزمون فصل'}</span>`)}
            </div>
            <div class="duo-player__body"><div class="duo-player__inner" id="duo-body"></div></div>
            <div class="duo-checkbar" id="duo-checkbar">
                <div class="duo-checkbar__inner">
                    <span class="duo-checkbar__feedback" id="duo-feedback" role="status" aria-live="polite"></span>
                    <button type="button" class="duo-btn" id="duo-check" disabled>ادامه</button>
                    <span class="duo-checkbar__explain" id="duo-explain"></span>
                </div>
            </div>`;
        document.body.appendChild(el);
        el.querySelector('#duo-close').addEventListener('click', closePlayer);
        el.querySelector('#duo-check').addEventListener('click', onPrimary);
        el.querySelector('#duo-scratch-btn').addEventListener('click', toggleScratch);
        document.addEventListener('keydown', playerKeys);
        renderCurrentExercise();
    }

    function playerKeys(e) {
        if (!player || !document.getElementById('duo-player')) {
            document.removeEventListener('keydown', playerKeys);
            return;
        }
        if (e.key === 'Escape') {
            if (document.getElementById('ds-scratch')) closeScratch();
            else closePlayer();
        } else if (['1', '2', '3', '4'].includes(e.key) && player.phase === 'check') {
            const opts = document.querySelectorAll('#duo-answer-zone .duo-option:not(:disabled)');
            const opt = opts[Number(e.key) - 1];
            if (opt) { e.preventDefault(); opt.click(); }
        } else if (e.key === 'Enter' && player.phase !== 'check') {
            const tag = (e.target && e.target.tagName) || '';
            if (tag !== 'TEXTAREA' && tag !== 'SELECT') {
                const btn = document.getElementById('duo-check');
                if (btn && !btn.disabled) { e.preventDefault(); onPrimary(); }
            }
        }
    }

    /* دکمهٔ اصلی پلیر — رفتار بر اساس فاز کارت جاری */
    function onPrimary() {
        if (!player) return;
        if (player.phase === 'check') { onCheck(); return; }
        if (player.phase === 'example') { revealExampleStep(); return; }
        if (player.phase === 'resume') { applyResume(); return; }
        advanceCard();
    }

    function setPrimary(label, enabled) {
        const btn = document.getElementById('duo-check');
        if (btn) { btn.textContent = label; btn.disabled = !enabled; }
    }

    function advanceCard() {
        if (!player) return;
        player.cardIdx += 1;
        saveResume();
        renderCurrentExercise();
        const body = document.querySelector('.duo-player__body');
        if (body) body.scrollTop = 0;
    }

    function applyResume() {
        const saved = player._resume;
        if (saved) {
            player.results = saved.results || [];
            if (saved.hearts != null) player.hearts = saved.hearts;
            player.combo = saved.combo || 0;
            player.maxCombo = saved.maxCombo || 0;
            updateHearts(false);
            updateCombo(false);
            /* کارت resume در ابتدای فهرست است؛ شاخص ذخیره‌شده نسبت به فهرست اصلی است */
            player.cardIdx = saved.cardIdx + 1;
        } else {
            player.cardIdx += 1;
        }
        renderCurrentExercise();
    }

    /* ═══ چرک‌نویس: بوم لمسی/ماوسی با پاک‌کن، برگشت و پاک‌کردن ═══ */
    let scratch = null;
    function toggleScratch() {
        if (document.getElementById('ds-scratch')) closeScratch();
        else openScratch();
    }
    function closeScratch() {
        const el = document.getElementById('ds-scratch');
        if (el) el.remove();
        const btn = document.getElementById('duo-scratch-btn');
        if (btn) btn.setAttribute('aria-pressed', 'false');
        scratch = null;
    }
    function openScratch() {
        closeScratch();
        const btn = document.getElementById('duo-scratch-btn');
        if (btn) btn.setAttribute('aria-pressed', 'true');
        const el = document.createElement('div');
        el.id = 'ds-scratch';
        el.className = 'ds-scratch';
        el.setAttribute('role', 'region');
        el.setAttribute('aria-label', 'چرک‌نویس');
        el.innerHTML = `
            <div class="ds-scratch__bar">
                <span class="ds-scratch__title">${ico('pen')} چرک‌نویس</span>
                <button type="button" class="ds-scratch__btn" id="ds-scratch-pen" aria-pressed="true">${ico('pen')} قلم</button>
                <button type="button" class="ds-scratch__btn" id="ds-scratch-eraser" aria-pressed="false">${ico('eraser')} پاک‌کن</button>
                <button type="button" class="ds-scratch__btn" id="ds-scratch-undo">${ico('undo')} برگشت</button>
                <button type="button" class="ds-scratch__btn" id="ds-scratch-clear">${ico('trash')} پاک کن</button>
                <button type="button" class="ds-scratch__btn" id="ds-scratch-close" aria-label="بستن چرک‌نویس">${ico('x')}</button>
            </div>
            <canvas class="ds-scratch__canvas" id="ds-scratch-canvas" aria-label="بوم چرک‌نویس؛ با انگشت یا ماوس بنویس"></canvas>`;
        document.body.appendChild(el);
        const canvas = el.querySelector('#ds-scratch-canvas');
        scratch = { canvas, strokes: [], tool: 'pen', drawing: null };
        const fit = () => {
            const r = canvas.getBoundingClientRect();
            const dpr = Math.min(2, window.devicePixelRatio || 1);
            canvas.width = Math.max(1, Math.round(r.width * dpr));
            canvas.height = Math.max(1, Math.round(r.height * dpr));
            redrawScratch();
        };
        requestAnimationFrame(fit);
        const pos = (e) => {
            const r = canvas.getBoundingClientRect();
            return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
        };
        canvas.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            try { canvas.setPointerCapture(e.pointerId); } catch (_) { }
            scratch.drawing = { tool: scratch.tool, points: [pos(e)] };
            scratch.strokes.push(scratch.drawing);
            redrawScratch();
        });
        canvas.addEventListener('pointermove', (e) => {
            if (!scratch || !scratch.drawing) return;
            e.preventDefault();
            scratch.drawing.points.push(pos(e));
            redrawScratch();
        });
        const end = () => { if (scratch) scratch.drawing = null; };
        canvas.addEventListener('pointerup', end);
        canvas.addEventListener('pointercancel', end);
        const penBtn = el.querySelector('#ds-scratch-pen');
        const eraserBtn = el.querySelector('#ds-scratch-eraser');
        const setTool = (tool) => {
            scratch.tool = tool;
            penBtn.setAttribute('aria-pressed', String(tool === 'pen'));
            eraserBtn.setAttribute('aria-pressed', String(tool === 'eraser'));
        };
        penBtn.addEventListener('click', () => setTool('pen'));
        eraserBtn.addEventListener('click', () => setTool('eraser'));
        el.querySelector('#ds-scratch-undo').addEventListener('click', () => {
            scratch.strokes.pop();
            redrawScratch();
        });
        el.querySelector('#ds-scratch-clear').addEventListener('click', () => {
            scratch.strokes = [];
            redrawScratch();
        });
        el.querySelector('#ds-scratch-close').addEventListener('click', closeScratch);
    }
    function redrawScratch() {
        if (!scratch) return;
        const { canvas, strokes } = scratch;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const dark = document.documentElement.getAttribute('data-theme') === 'dark';
        const scale = canvas.width / Math.max(1, canvas.getBoundingClientRect().width);
        strokes.forEach(stroke => {
            ctx.save();
            ctx.globalCompositeOperation = stroke.tool === 'eraser' ? 'destination-out' : 'source-over';
            ctx.strokeStyle = dark ? '#edf3ee' : '#17211b';
            ctx.lineWidth = (stroke.tool === 'eraser' ? 26 : 2.6) * scale;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            stroke.points.forEach((pt, i) => {
                const x = pt.x * canvas.width, y = pt.y * canvas.height;
                if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
            });
            if (stroke.points.length === 1) {
                const pt = stroke.points[0];
                ctx.lineTo(pt.x * canvas.width + 0.1, pt.y * canvas.height + 0.1);
            }
            ctx.stroke();
            ctx.restore();
        });
    }

    function heartsHtml() {
        let h = '';
        for (let i = 0; i < MAX_HEARTS; i++) {
            h += `<span class="duo-heart ${i >= player.hearts ? 'duo-heart--lost' : ''}">${ico('heart')}</span>`;
        }
        return h;
    }

    function updateHearts(lostNow) {
        const el = document.getElementById('duo-hearts');
        if (!el) return;
        el.innerHTML = heartsHtml();
        if (lostNow) {
            const first = el.querySelector('.duo-heart:not(.duo-heart--lost)');
            const lost = el.querySelectorAll('.duo-heart--lost');
            if (lost.length) { const target = lost[lost.length - 1]; target.classList.add('duo-heart--beat'); }
        }
    }

    function updateProgress() {
        const counter = document.getElementById('duo-counter');
        if (counter && player) {
            const totalEx = (player.cfg.exercises || []).length;
            const doneEx = (player.results || []).length;
            counter.textContent = totalEx ? `تمرین ${fa(Math.min(doneEx + 1, totalEx))} از ${fa(totalEx)}` : '';
        }
        const fill = document.getElementById('duo-progress-fill');
        if (fill) {
            const total = Math.max(1, (player.cards || []).length);
            const done = Math.min(player.cardIdx, total);
            const pct = Math.round(done / total * 100);
            fill.style.width = pct + '%';
            const bar = document.getElementById('duo-progress');
            if (bar) bar.setAttribute('aria-valuenow', String(pct));
        }
    }

    /* ═══ راند ۳: رندر کارت جاری (قلاب/مفهوم/مثال/تمرین/جمع‌بندی) ═══ */
    function kicker(kind, label) {
        const map = {
            hook: ['sparkles', ''], concept: ['book', ''], tip: ['sparkles', 'ds-card__kicker--sky'],
            warn: ['eye', 'ds-card__kicker--amber'], example: ['pencil', 'ds-card__kicker--sky'],
            formula: ['target', 'ds-card__kicker--violet'], recap: ['check', ''],
            resume: ['refresh', 'ds-card__kicker--sky'],
        };
        const m = map[kind] || map.concept;
        return `<span class="ds-card__kicker ${m[1]}">${ico(m[0])}${esc(label)}</span>`;
    }

    function renderCurrentExercise() {
        const body = document.getElementById('duo-body');
        if (!body || !player) return;
        const cfg = player.cfg;
        player.answered = false;
        player.orderState = null;
        player.stepState = null;
        player._picked = undefined;
        player._retried = false;
        player.qStartAt = Date.now();
        setFeedback('', '');
        const bar = document.getElementById('duo-checkbar');
        if (bar) bar.className = 'duo-checkbar';
        updateProgress();

        const card = (player.cards || [])[player.cardIdx];
        if (!card) { finishPlayer(); return; }

        if (card.kind === 'resume') {
            player.phase = 'resume';
            const done = (player._resume && player._resume.results || []).length;
            body.innerHTML = `<div class="ds-card">
                ${kicker('resume', 'ادامهٔ درس')}
                <h2 class="ds-card__title">${esc(cfg.title)}</h2>
                <div class="ds-card__body">دفعهٔ قبل وسط این درس ماندی${done ? ` و ${fa(done)} تمرین را حل کرده بودی` : ''}. از همان‌جا ادامه بده؛ پیشرفتت حفظ شده است.</div>
                <div class="ds-card__meta"><button type="button" class="duo-tutor-btn" id="ds-restart">${ico('refresh')} از اول شروع کن</button></div>
            </div>`;
            const restart = document.getElementById('ds-restart');
            if (restart) restart.addEventListener('click', () => {
                clearResume(cfg);
                player._resume = null;
                player.cards = player.cards.slice(1);
                player.cardIdx = 0;
                player.results = [];
                player.hearts = (cfg.kind === 'lesson' || cfg.kind === 'textbook') ? MAX_HEARTS : null;
                updateHearts(false);
                renderCurrentExercise();
            });
            setPrimary('ادامه از همین‌جا', true);
            return;
        }

        if (card.kind === 'hook') {
            player.phase = 'card';
            const totalEx = (cfg.exercises || []).length;
            const objectives = cfg.objectives || [];
            body.innerHTML = `<div class="ds-card">
                ${kicker('hook', cfg.kind === 'textbook' ? 'درس کتاب' : 'درس جدید')}
                <h2 class="ds-card__title">${esc(cfg.title)}</h2>
                ${cfg.summary ? `<div class="ds-card__body">${fmt(cfg.summary)}</div>` : ''}
                <div class="duo-lesson-figure" id="duo-lesson-figure"></div>
                ${objectives.length ? `<ul class="ds-objectives">${objectives.map(o => `<li>${ico('check')}<span>${esc(o)}</span></li>`).join('')}</ul>` : ''}
                <div class="ds-card__meta">${totalEx ? `${fa(totalEx)} تمرین کوتاه در این درس · حدود ${fa(Math.max(2, Math.round(totalEx * 0.7)))} دقیقه` : ''}${player.hearts != null ? ` · ${fa(player.hearts)} قلب` : ''}</div>
                ${(cfg.kind === 'lesson' || cfg.kind === 'textbook') && cfg.lessonId ? tutorBarHtml() : ''}
            </div>`;
            const figHost = document.getElementById('duo-lesson-figure');
            if (figHost && window.LearnFigures) {
                try { window.LearnFigures.mount(figHost, { id: cfg.lessonId, title: cfg.title }); }
                catch (e) { figHost.remove(); }
                if (figHost && !figHost.innerHTML.trim()) figHost.remove();
            } else if (figHost) figHost.remove();
            renderTex(body);
            wireTutorBar();
            setPrimary('شروع کنیم', true);
            return;
        }

        if (card.kind === 'concept') {
            player.phase = 'card';
            const isWarn = card.icon === '⚠️';
            const isTip = card.icon === '💡';
            body.innerHTML = `<div class="ds-card">
                ${kicker(isWarn ? 'warn' : isTip ? 'tip' : 'concept', isWarn ? 'مراقب این اشتباه باش' : isTip ? 'نکتهٔ کلیدی' : 'مفهوم')}
                ${card.title && !card.part ? `<h2 class="ds-card__title">${esc(card.title)}</h2>` : ''}
                <div class="ds-card__body">${fmt(card.body)}</div>
            </div>`;
            renderTex(body);
            setPrimary('فهمیدم، ادامه', true);
            return;
        }

        if (card.kind === 'formula') {
            player.phase = 'card';
            body.innerHTML = `<div class="ds-card">
                ${kicker('formula', 'فرمول مهم')}
                ${card.title ? `<h2 class="ds-card__title">${esc(card.title)}</h2>` : ''}
                <div class="ds-formula">${fmt(card.latex)}</div>
            </div>`;
            renderTex(body);
            setPrimary('فهمیدم، ادامه', true);
            return;
        }

        if (card.kind === 'example') {
            player.phase = 'example';
            const ex = card.example || {};
            const steps = ex.steps || [];
            player._exampleShown = 0;
            body.innerHTML = `<div class="ds-card">
                ${kicker('example', 'مثال حل‌شده')}
                <div class="ds-example__q">${fmt(ex.q)}</div>
                <ol class="ds-steps">${steps.map((st, i) => `
                    <li class="ds-step ds-step--hidden" data-step="${i}">
                        <span class="ds-step__num">${fa(i + 1)}</span><span>${fmt(st.text)}</span>
                    </li>`).join('')}</ol>
                ${ex.answer ? `<div class="ds-example__answer" id="ds-example-answer" hidden>${ico('check')}<span>جواب: ${fmt(ex.answer)}</span></div>` : ''}
                ${ex.note ? `<div class="ds-example__note" id="ds-example-note" hidden>${esc(ex.note)}</div>` : ''}
            </div>`;
            renderTex(body);
            setPrimary(steps.length ? 'گام اول را نشان بده' : 'ادامه', true);
            if (!steps.length) revealExampleStep();
            return;
        }

        if (card.kind === 'recap') {
            player.phase = 'card';
            const titles = [];
            (cfg.theory || []).forEach(t => { if (t.title && !titles.includes(t.title)) titles.push(t.title); });
            const formulas = cfg.formulas || [];
            const mistakes = cfg.mistakes || [];
            body.innerHTML = `<div class="ds-card">
                ${kicker('recap', 'جمع‌بندی')}
                <h2 class="ds-card__title">آنچه یاد گرفتی</h2>
                ${titles.length ? `<ul class="ds-objectives">${titles.map(t => `<li>${ico('check')}<span>${esc(t)}</span></li>`).join('')}</ul>` : ''}
                ${formulas.map(f => `<div class="ds-formula">${f.title ? `<div class="ds-formula__title">${esc(f.title)}</div>` : ''}${fmt(f.latex)}</div>`).join('')}
                ${mistakes.map(m => `<div class="ds-mistake">${ico('eye')}<span>${fmt(String(m).replace(/^⚠️\s*/, ''))}</span></div>`).join('')}
                ${!titles.length && !formulas.length && !mistakes.length && cfg.summary ? `<div class="ds-card__body">${fmt(cfg.summary)}</div>` : ''}
            </div>`;
            renderTex(body);
            const hasMore = player.cardIdx < player.cards.length - 1;
            setPrimary(hasMore ? 'حالا تمرین‌ها' : 'پایان درس', true);
            return;
        }

        /* کارت تمرین */
        player.phase = 'check';
        player.idx = card.exIdx;
        const ex = cfg.exercises[card.exIdx];
        if (!ex) { advanceCard(); return; }
        body.innerHTML = `<div class="ds-card"><div class="duo-exercise" id="duo-exercise">
            <span class="duo-badge">${exerciseBadge(ex.type)}</span>
            ${ex._reviewReason ? `<div class="duo-review-reason">${esc(ex._reviewReason)}</div>` : ''}
            <div class="duo-exercise__q">${fmt(ex.q)}</div>
            ${(ex.figure || (window.AutoFigure && window.AutoFigure.specFor(ex))) ? '<div class="duo-lesson-figure" id="duo-q-figure"></div>' : ''}
            <div id="duo-answer-zone"></div>
            <div class="duo-answer-line" id="duo-answer-line"></div>
        </div></div>`;
        const qFig = document.getElementById('duo-q-figure');
        const exFig = ex.figure || (window.AutoFigure ? window.AutoFigure.specFor(ex) : null);
        if (qFig && exFig && typeof GeoFigure !== 'undefined') {
            try { GeoFigure.render(qFig, exFig); } catch (e) { qFig.remove(); }
        }
        renderTex(body);
        setPrimary('بررسی', false);
        if (ex.type === 'mcq') renderMcq(ex);
        else if (ex.type === 'tf') renderTf(ex);
        else if (ex.type === 'input') renderInput(ex);
        else if (ex.type === 'order') renderOrder(ex);
        else if (ex.type === 'steps') renderSteps(ex);
        else renderMcq(ex);
    }

    function revealExampleStep() {
        const card = (player.cards || [])[player.cardIdx];
        if (!card || card.kind !== 'example') { advanceCard(); return; }
        const steps = (card.example && card.example.steps) || [];
        const shown = player._exampleShown || 0;
        if (shown < steps.length) {
            const el = document.querySelector(`.ds-step[data-step="${shown}"]`);
            if (el) {
                el.classList.remove('ds-step--hidden');
                try { el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) { }
            }
            player._exampleShown = shown + 1;
            if (player._exampleShown >= steps.length) {
                const ans = document.getElementById('ds-example-answer');
                const note = document.getElementById('ds-example-note');
                if (ans) ans.hidden = false;
                if (note) note.hidden = false;
                player.phase = 'card';
                setPrimary('فهمیدم، ادامه', true);
            } else {
                setPrimary('گام بعدی', true);
            }
        } else {
            player.phase = 'card';
            setPrimary('فهمیدم، ادامه', true);
        }
    }

    function exerciseBadge(type) {
        return { mcq: 'خودت امتحان کن · چهارگزینه‌ای', tf: 'خودت امتحان کن · درست یا غلط', input: 'خودت امتحان کن · جواب کوتاه', order: 'خودت امتحان کن · مرتب‌سازی', steps: 'گام‌به‌گام کشف کن' }[type] || 'خودت امتحان کن';
    }

    /* راند ۴۵: زیرمجموعهٔ امن HTML برای متن درس‌ها (کتاب درسی متنش تگ دارد) */
    const SAFE_TAGS = ['b', 'strong', 'i', 'em', 'br', 'span', 'div', 'p', 'ul', 'ol', 'li',
        'sup', 'sub', 'table', 'tr', 'td', 'th'];
    const SAFE_TAG_RX = new RegExp('&lt;(\\/?)(' + SAFE_TAGS.join('|') + ')(\\s+class="[^"&<>]*")?\\s*\\/?&gt;', 'g');

    function fmt(text) {
        let t = String(text == null ? '' : text);
        /* ۱) ریاضیِ $…$ که علامت < یا > دارد (مثل $x<25$ یا $a<b$) نباید «تگ» خوانده شود */
        t = t.replace(/\$([^$\n]{1,200})\$/g, (m, inner) => {
            const body = inner.trim();
            if (!body) return m;
            const plain = /^[\d\u06F0-\u06F9\u0660-\u0669\s+\u2212×÷*.,،٫()%°=<>-]+$/.test(body);
            return plain ? m : '$' + body.replace(/</g, '\\lt ').replace(/>/g, '\\gt ') + '$';
        });
        /* ۲) markdown: **پررنگ** */
        t = t.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
        /* ۳) پاک‌سازی: فقط تگ‌های بی‌خطر (با class) می‌مانند */
        if (typeof DOMPurify !== 'undefined' && DOMPurify.sanitize) {
            try {
                t = DOMPurify.sanitize(t, { ALLOWED_TAGS: SAFE_TAGS, ALLOWED_ATTR: ['class'] });
            } catch (e) { t = esc(t); }
        } else {
            t = esc(t).replace(SAFE_TAG_RX, (m, sl, tag, cls) => '<' + sl + tag + (cls || '') + '>');
        }
        /* ۴) ریاضیِ نمایشی $$…$$ اول محافظت می‌شود تا قاعدهٔ عددِ سادهٔ $…$ آن را نشکند */
        const display = [];
        t = t.replace(/\$\$([\s\S]+?)\$\$/g, (m, body) => {
            display.push(m);
            return '\ue000' + (display.length - 1) + '\ue001';
        });
        /* ۵) «عدد سادهٔ داخل $…$» با فونت وزیرمتن برمی‌گردد؛ بقیه برای KaTeX می‌ماند */
        t = t.replace(/\$([^$\n]{1,60})\$/g, (m, inner) => {
            const body = inner.trim();
            if (!body) return m;
            const plain = /^[\d\u06F0-\u06F9\u0660-\u0669\s+\u2212×÷*.,،٫()%°=<>\\lgt ]+$/.test(body) && !/\\l[gt]/.test(body);
            if (!plain) return m; // ریاضی واقعی — برای KaTeX
            const faBody = body.replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]);
            return `<span class="duo-num">${faBody}</span>`;
        });
        t = t.replace(/\ue000(\d+)\ue001/g, (m, i) => display[+i]);
        // عدد/علامت‌های بیرون از $…$ (مثل −۵ یا ۳<۵) bidi-ایزوله می‌شوند
        if (typeof bidiProtectEscapedHtml === 'function') t = bidiProtectEscapedHtml(t);
        return t;
    }

    function enableCheck() {
        const btn = document.getElementById('duo-check');
        if (btn) btn.disabled = false;
    }

    function setFeedback(kind, text) {
        const fb = document.getElementById('duo-feedback');
        const ex = document.getElementById('duo-explain');
        const bar = document.getElementById('duo-checkbar');
        if (bar) bar.className = 'duo-checkbar' + (kind ? ' duo-checkbar--' + kind : '');
        // 2.8: bidi-safe rendering — numbers like «-۱» / «۰/۳۰» stay intact
        if (fb) {
            fb.className = 'duo-checkbar__feedback ' + (kind || '');
            const iconName = kind === 'ok' ? 'check' : kind === 'no' ? 'x' : kind === 'retry' ? 'refresh' : '';
            if (text && /\$[^$\n]+\$/.test(text)) { fb.innerHTML = ico(iconName) + '<span>' + fmt(text) + '</span>'; renderTex(fb); }
            else if (text) fb.innerHTML = ico(iconName) + '<span>' + esc(typeof fixBidiText === 'function' ? fixBidiText(text) : text) + '</span>';
            else fb.textContent = '';
        }
        if (ex) ex.textContent = '';
    }

    function setExplain(text) {
        const ex = document.getElementById('duo-explain');
        if (!ex) return;
        if (!text) { ex.textContent = ''; return; }
        // explanations can contain $…$ LaTeX — render them properly
        ex.innerHTML = fmt(text);
        renderTex(ex);
    }

    // ---- exercise renderers ----
    function renderMcq(ex) {
        const zone = document.getElementById('duo-answer-zone');
        const letters = ['الف', 'ب', 'ج', 'د'];
        const opts = Array.isArray(ex.options) ? ex.options : [];
        zone.innerHTML = opts.map((opt, i) => `
            <button type="button" class="duo-option" data-i="${i}">
                <span class="duo-option__letter">${letters[i]}</span>
                <span>${fmt(String(opt || '').replace(/^(?:الف|ب|ج|د)\s*\)/, '').trim())}</span>
            </button>`).join('');
        // 2.3: گزینه‌های چهارگزینه‌ای هم باید KaTeX بگیرند (مثل تئوری درس)
        renderTex(zone);
        zone.querySelectorAll('.duo-option').forEach(btn => {
            btn.addEventListener('click', () => {
                if (player.answered) return;
                zone.querySelectorAll('.duo-option').forEach(b => b.classList.remove('ds-picked'));
                btn.classList.add('ds-picked');
                player._picked = Number(btn.dataset.i);
                enableCheck();
            });
        });
    }

    function renderTf(ex) {
        const zone = document.getElementById('duo-answer-zone');
        zone.innerHTML = `<div class="duo-tf">
            <button type="button" class="duo-option" data-v="1">درست</button>
            <button type="button" class="duo-option" data-v="0">غلط</button>
        </div>`;
        zone.querySelectorAll('.duo-option').forEach(btn => {
            btn.addEventListener('click', () => {
                if (player.answered) return;
                zone.querySelectorAll('.duo-option').forEach(b => b.classList.remove('ds-picked'));
                btn.classList.add('ds-picked');
                player._picked = btn.dataset.v === '1';
                enableCheck();
            });
        });
    }

    function renderInput(ex) {
        const zone = document.getElementById('duo-answer-zone');
        zone.innerHTML = `<input type="text" class="duo-input" id="duo-input" autocomplete="off"
            placeholder="جواب را اینجا بنویس…" dir="auto">`;
        const input = zone.querySelector('#duo-input');
        input.addEventListener('input', () => { if (!player.answered) enableCheck(); });
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); onCheck(); } });
        setTimeout(() => input.focus(), 60);
    }

    function renderOrder(ex) {
        const zone = document.getElementById('duo-answer-zone');
        const rng = Math.random;
        const items = shuffle(ex.items || [], rng);
        player.orderState = { remaining: items.slice(), chosen: [] };
        zone.innerHTML = `
            <div class="duo-order" id="order-chosen"></div>
            <div class="duo-order__hint">به ترتیب درست روی مراحل بزن</div>
            <div class="duo-order" id="order-pool"></div>`;
        drawOrder();
    }

    function drawOrder() {
        const st = player.orderState;
        const chosenEl = document.getElementById('order-chosen');
        const poolEl = document.getElementById('order-pool');
        if (!chosenEl || !poolEl) return;
        chosenEl.innerHTML = st.chosen.map((it, i) => `
            <div class="duo-order__item duo-order__item--placed" data-undo="${i}">
                <span class="duo-order__handle">${fa(i + 1)}</span><span>${fmt(it)}</span>
            </div>`).join('') || '';
        poolEl.innerHTML = st.remaining.map((it, i) => `
            <div class="duo-order__item" data-pick="${i}">
                <span class="duo-order__handle">☰</span><span>${fmt(it)}</span>
            </div>`).join('');
        renderTex(chosenEl);
        renderTex(poolEl);
        poolEl.querySelectorAll('[data-pick]').forEach(el => {
            el.addEventListener('click', () => {
                if (player.answered) return;
                const idx = Number(el.dataset.pick);
                st.chosen.push(st.remaining.splice(idx, 1)[0]);
                drawOrder();
                enableCheck();
            });
        });
        chosenEl.querySelectorAll('[data-undo]').forEach(el => {
            el.addEventListener('click', () => {
                if (player.answered) return;
                const idx = Number(el.dataset.undo);
                st.remaining.push(st.chosen.splice(idx, 1)[0]);
                drawOrder();
                const btn = document.getElementById('duo-check');
                if (btn && !st.chosen.length) btn.disabled = true;
            });
        });
    }

    function renderSteps(ex) {
        const zone = document.getElementById('duo-answer-zone');
        player.stepState = { idx: 0, allCorrect: true, wrongCount: 0 };
        zone.innerHTML = `<div id="sstep-host"></div>`;
        drawCurrentStep();
    }

    function drawCurrentStep() {
        const st = player.stepState;
        const ex = player.cfg.exercises[player.idx];
        const host = document.getElementById('sstep-host');
        if (!host) return;
        if (st.idx >= (ex.steps || []).length) {
            player._picked = st.allCorrect;
            player.answered = true;
            player.results.push({ index: player.idx, correct: st.allCorrect, mis: ex.mis || null, difficulty: ex.difficulty || 'متوسط' });
            if (!st.allCorrect) loseHeart();
            setFeedback(st.allCorrect ? 'ok' : 'no',
                st.allCorrect ? 'همهٔ گام‌ها را خودت کشف کردی!' : 'چند گام اشتباه شد — توضیح‌ها را بخوان');
            setExplain(ex.explain || '');
            player.phase = 'next';
            setPrimary('ادامه', true);
            return;
        }
        const step = ex.steps[st.idx];
        const letters = ['الف', 'ب', 'ج', 'د'];
        host.innerHTML = `
            <div class="duo-sstep">
                <div class="duo-sstep__prompt"><span class="duo-sstep__num">${fa(st.idx + 1)}</span>${fmt(step.prompt)}</div>
                ${step.options.map((opt, i) => `<button type="button" class="duo-option" data-i="${i}">
                    <span class="duo-option__letter">${letters[i]}</span><span>${fmt(opt)}</span></button>`).join('')}
                <div class="duo-sstep__feedback" id="sstep-fb"></div>
            </div>`;
        renderTex(host);
        host.querySelectorAll('.duo-option').forEach(btn => {
            btn.addEventListener('click', () => {
                if (player.answered) return;
                const picked = Number(btn.dataset.i);
                const fb = host.querySelector('#sstep-fb');
                host.querySelectorAll('.duo-option').forEach(b => b.disabled = true);
                const correctBtn = host.querySelector(`.duo-option[data-i="${step.answer}"]`);
                if (picked === step.answer) {
                    btn.classList.add('duo-option--correct');
                    fb.className = 'duo-sstep__feedback ok';
                    fb.textContent = 'درست بود. ' + (typeof fixBidiText === 'function' ? fixBidiText(step.explain || 'درست بود!') : (step.explain || 'درست بود!'));
                    st.idx += 1;
                    playerTimer(drawCurrentStep, 900);
                } else {
                    btn.classList.add('duo-option--wrong');
                    if (correctBtn) correctBtn.classList.add('duo-option--correct');
                    fb.className = 'duo-sstep__feedback no';
                    fb.textContent = 'نه، این قدم درست نبود. ' + (typeof fixBidiText === 'function' ? fixBidiText(step.explain || 'این قدم درست نبود.') : (step.explain || 'این قدم درست نبود.'));
                    st.allCorrect = false;
                    st.wrongCount += 1;
                    st.idx += 1;
                    playerTimer(drawCurrentStep, 1400);
                }
            });
        });
        const checkBtn = document.getElementById('duo-check');
        if (checkBtn) checkBtn.disabled = true;
    }

    // ---- grading ----
    const OPTION_LETTERS = ['الف', 'ب', 'ج', 'د', 'ه', 'و'];
    function letterOfAnswer(s) {
        /* حرف گزینه فقط وقتی که جواب واقعاً با حرف شروع شود (نه «بله» که با «ب» شروع می‌شود) */
        const t = String(s == null ? '' : s).trim();
        for (const L of OPTION_LETTERS) {
            if (t === L || t.startsWith(L + ')') || t.startsWith(L + '‌)') || t.startsWith(L + '-') || t.startsWith(L + '.')) return L;
        }
        return null;
    }
    function currentAnswerCorrect() {
        const ex = player.cfg.exercises[player.idx];
        if (!ex) return false;
        switch (ex.type) {
            case 'mcq': {
                /* راند ۴۳: تشخیص چندلایه — حرف / اندیس عددی / متن کامل گزینه.
                   قبلاً startsWith(حرف) جواب «بله» را گزینهٔ «ب» می‌گرفت! */
                const ans = String(ex.answer == null ? '' : ex.answer).trim();
                const pickedLetter = OPTION_LETTERS[player._picked];
                const ansLetter = letterOfAnswer(ans);
                if (pickedLetter && ansLetter) return ansLetter === pickedLetter;
                const asNum = /^\d+$/.test(ans) ? parseInt(ans, 10) : NaN;
                if (!isNaN(asNum)) return asNum === player._picked;
                const opts = ex.options || ex.choices || [];
                const pickedText = opts[player._picked];
                if (pickedText != null && normDigits(pickedText) === normDigits(ans)) return true;
                return false;
            }
            case 'tf': {
                /* راند ۴۳: جواب «غلط»/«0»/«false» دیگر Boolean() وارونه نمی‌شود */
                const ansV = parseTf(ex.answer);
                const pickV = parseTf(player._picked);
                if (ansV !== null && pickV !== null) return ansV === pickV;
                return Boolean(ex.answer) === Boolean(player._picked);
            }
            case 'input': {
                const input = document.getElementById('duo-input');
                const given = normDigits(input ? input.value : '');
                const accepts = [ex.answer].concat(ex.accept || []).map(normDigits);
                if (accepts.some(a => a === given)) return true;
                /* راند ۴۳: معادل‌سازی عددی — «0.50»=«0.5» و «۴/۵»=«۰٫۸» */
                const gv = numericValue(given);
                return gv != null && accepts.some(a => {
                    const av = numericValue(a);
                    return av != null && Math.abs(av - gv) < 1e-9;
                });
            }
            case 'order': {
                /* راند ۲۰: محافظ — اگر orderState هنوز ساخته نشده بود، مودول کرش نکند */
                const st = player.orderState || { chosen: [] };
                return JSON.stringify(st.chosen) === JSON.stringify(ex.items || []);
            }
            case 'steps':
                return player.stepState ? player.stepState.allCorrect : false;
            default:
                return false;
        }
    }

    function onCheck() {
        if (!player || player.answered || player.phase !== 'check') return;
        const _ex0 = player.cfg.exercises[player.idx];
        if (_ex0 && _ex0.type === 'input') {
            const _inp = document.getElementById('duo-input');
            if (!_inp || !_inp.value.trim()) return;
        }
        const ex = player.cfg.exercises[player.idx];
        if (ex.type === 'steps') return; // steps self-advance

        /* راند ۵۴: تعیین سطح بدون بازخورد درست/غلط — نمره‌دهی سمت سرور */
        if (player.cfg.kind === 'placement') {
            player.answered = true;
            let chosen = (typeof player._picked !== 'undefined' ? player._picked : null);
            if (ex.type === 'input') {
                const inp = document.getElementById('duo-input');
                chosen = inp ? inp.value : '';
                if (inp) inp.disabled = true;
            }
            document.querySelectorAll('#duo-answer-zone .duo-option').forEach(b => { b.disabled = true; });
            setFeedback('ok', 'ثبت شد');
            setExplain('');
            player.results.push({
                index: player.idx, correct: false, chosen,
                difficulty: ex.difficulty || 'متوسط',
                ms: Math.max(0, Date.now() - (player.qStartAt || Date.now())),
                q: ex.q || '',
            });
            player.phase = 'next';
            setPrimary('ادامه', true);
            return;
        }

        const correct = currentAnswerCorrect();
        /* راند ۳: تلاش دوبارهٔ مهربان — اولین اشتباه در درس قلب نمی‌سوزاند؛
           گزینهٔ غلط قفل می‌شود، راهنما می‌آید و دانش‌آموز دوباره فکر می‌کند. */
        const canRetry = !correct && !player._retried
            && (player.cfg.kind === 'lesson' || player.cfg.kind === 'textbook')
            && ['mcq', 'tf', 'input'].includes(ex.type)
            && (player.hearts == null || player.hearts > 1);
        if (canRetry) {
            player._retried = true;
            player.answered = false;
            if (ex.type === 'mcq' || ex.type === 'tf') {
                const zone = document.getElementById('duo-answer-zone');
                const picked = zone && zone.querySelector('.duo-option.ds-picked');
                if (picked) {
                    picked.disabled = true;
                    picked.classList.remove('ds-picked');
                    picked.classList.add('duo-option--retry');
                }
                player._picked = undefined;
            } else if (ex.type === 'input') {
                const input = document.getElementById('duo-input');
                if (input) { input.classList.add('duo-option--retry'); input.select(); }
            }
            setFeedback('retry', 'نزدیک بودی! یک بار دیگر فکر کن');
            const hint = ex.hint || (ex.explain ? String(ex.explain).split(/(?<=[.؟!])\s+/)[0] : '');
            setExplain(hint ? 'راهنما: ' + hint : '');
            setPrimary('بررسی دوباره', false);
            try { if (window.Hoosha) window.Hoosha.sad(700); } catch (e) { }
            return;
        }
        player.answered = true;
        if (!correct) {
            loseHeart();
            player.combo = 0;
            updateCombo(false);
        } else {
            player.combo += 1;
            player.maxCombo = Math.max(player.maxCombo, player.combo);
            updateCombo(true);
        }

        // visual marking
        markAnswer(correct, ex);

        setFeedback(correct ? 'ok' : 'no', correct ? pickPraise() : 'اشتباه شد — دلیلش را بخوان');
        setExplain(ex.explain || '');
        if (!correct) showMistakeHelp(ex); // راند ۳۲: تحلیل شخصی خطا با معلم AI

        // mascot reactions
        try {
            if (window.Hoosha) {
                if (correct) window.Hoosha.happy(900);
                else window.Hoosha.sad(1200);
            }
        } catch (e) {}

        player.phase = 'next';
        setPrimary('ادامه', true);
        player.results.push({
            index: player.idx, correct, mis: ex.mis || null,
            difficulty: ex.difficulty || 'متوسط',
            ms: Math.max(0, Date.now() - (player.qStartAt || Date.now())), /* راند ۳۶ */
            q: ex.q || '', chosen: typeof player._picked !== 'undefined' ? player._picked : null,
        });
        renderTex(document.getElementById('duo-explain'));
        /* راند ۴۵: پاسخ درستِ تمرینِ تشریحی با LaTeX رندر می‌شود (مثل $\frac{3}{4}$ یا $x^2$) */
        const ansLine = document.getElementById('duo-answer-line');
        if (ansLine && !correct && ex.answer != null && String(ex.answer) !== ''
            && ex.type !== 'order' && ex.type !== 'steps') {
            ansLine.innerHTML = 'پاسخ درست: ' + fmt(String(ex.answer));
            renderTex(ansLine);
        }
    }

    function updateCombo(grew) {
        const zone = document.getElementById('duo-combo-zone');
        if (!zone) return;
        if (player.combo >= 2) {
            const hot = player.combo >= 5 ? ' duo-combo--hot' : '';
            zone.innerHTML = `<span class="duo-combo${hot}">${ico('flame')} ${fa(player.combo)} پشت سر هم</span>`;
        } else {
            zone.innerHTML = '';
        }
    }

    function onNextClick() { advanceCard(); }

    function pickPraise() {
        const hot = player && player.combo >= 5;
        const normal = ['عالی بود!', 'درست است!', 'آفرین!', 'دقیقاً همین است!'];
        const fire = ['پنج پاسخ درست پشت سر هم!', 'بی‌نظیر!', 'داری می‌درخشی!', 'تسلط کامل!'];
        const pool = hot ? fire : normal;
        return pool[Math.floor(Math.random() * pool.length)];
    }

    function markAnswer(correct, ex) {
        if (ex.type === 'mcq') {
            const zone = document.getElementById('duo-answer-zone');
            const pickedLetter = OPTION_LETTERS[player._picked];
            /* راند ۴۳: گزینهٔ درست با همان منطق چندلایهٔ currentAnswerCorrect —
               جوابِ «بله» دیگر گزینهٔ «ب» را سبز نمی‌کرد؛ اندیس عددی/متن هم پشتیبانی */
            const ans = String(ex.answer == null ? '' : ex.answer).trim();
            const ansLetter = letterOfAnswer(ans);
            const ansNum = /^\d+$/.test(ans) ? parseInt(ans, 10) : NaN;
            const opts = ex.options || ex.choices || [];
            zone.querySelectorAll('.duo-option').forEach(b => {
                const i = Number(b.dataset.i);
                b.disabled = true;
                const isCorrectOpt = (pickedLetter && ansLetter)
                    ? (OPTION_LETTERS[i] === ansLetter)
                    : (!isNaN(ansNum) ? i === ansNum : (opts[i] != null && normDigits(opts[i]) === normDigits(ans)));
                if (isCorrectOpt) {
                    b.classList.add('duo-option--correct');
                } else if (i === player._picked && !correct) {
                    b.classList.add('duo-option--wrong');
                }
            });
        } else if (ex.type === 'tf') {
            document.querySelectorAll('#duo-answer-zone .duo-option').forEach(b => {
                b.disabled = true;
                const v = b.dataset.v === '1';
                const ansV = parseTf(ex.answer);
                const pickV = parseTf(player._picked);
                const correctBool = ansV !== null ? ansV : Boolean(ex.answer);
                const pickedBool = pickV !== null ? pickV : Boolean(player._picked);
                if (v === correctBool) b.classList.add('duo-option--correct');
                else if (v === pickedBool && !correct) b.classList.add('duo-option--wrong');
            });
        } else if (ex.type === 'input') {
            const input = document.getElementById('duo-input');
            input.disabled = true;
            input.classList.add(correct ? 'duo-input--correct' : 'duo-input--wrong');
        } else if (ex.type === 'order') {
            /* راند ۲۰ — ریشه‌یابی: «classList.add(correct ? '…' : '')» روی پاسخِ غلط
               DOMException می‌داد (token خالی) و کل onCheck می‌سوخت: بدون بازخورد،
               بدون توضیح، دکمه گیر می‌کرد و نتیجه هم ثبت نمی‌شد — همین «خرابِ» مسیر یادگیری!
               حالا: درست = نشان سبز | غلط = نمایش آموزشیِ ترتیب درست + علامت‌گذاری جای هر آیتم */
            const stOrd = player.orderState || { chosen: [] };
            const ordItems = ex.items || [];
            const chosenEl = document.getElementById('order-chosen');
            const poolEl = document.getElementById('order-pool');
            const hintEl = document.querySelector('#duo-answer-zone .duo-order__hint');
            if (poolEl) {
                poolEl.querySelectorAll('.duo-order__item').forEach(el => {
                    el.style.opacity = '.45';
                    el.style.pointerEvents = 'none';
                });
            }
            if (chosenEl) {
                if (correct) {
                    chosenEl.querySelectorAll('.duo-order__item').forEach(el => el.classList.add('duo-order__item--placed'));
                } else {
                    /* آموزشی: ترتیبِ درست رندر می‌شود و تیک/ضربدری نشان می‌دهد کدام جای کاربر درست بود */
                    const userAt = (i) => (stOrd.chosen || [])[i];
                    chosenEl.innerHTML = ordItems.map((it, i) => {
                        const userOk = userAt(i) === it;
                        return '<div class="duo-order__item duo-order__item--placed' + (userOk ? '' : ' duo-order__item--fix') + '">' +
                            '<span class="duo-order__handle">' + fa(i + 1) + '</span><span class="duo-order__text">' + fmt(it) + '</span>' +
                            '<span class="duo-order__mark">' + (userOk ? '✓' : '✖') + '</span></div>';
                    }).join('');
                    renderTex(chosenEl);
                }
            }
            if (hintEl) {
                hintEl.textContent = correct
                    ? 'ترتیب کاملاً درست بود!'
                    : 'ترتیب درست این بود — آیتم‌های علامت‌خورده سر جای خودشان نبودند';
            }
        }
    }

    function loseHeart() {
        if (player.hearts == null) return;
        player.hearts = Math.max(0, player.hearts - 1);
        updateHearts(true);
        if (player.hearts === 0) {
            /* راند ۳۶: توقف واقعی مرحله — attempt بسته می‌شود (نه ادامه با «قانون شفقت») */
            playerTimer(() => failAttemptAndShow(), 420);
        }
    }

    /* ═══ راند ۳۶: بسته‌شدن attempt پس از اتمام جان ═══ */
    async function failAttemptAndShow() {
        if (!player) return;
        const p = player;  /* راند ۴۳: snapshot جلسه — پاسخ قدیمی روی جلسهٔ جدید نمی‌رود */
        const cfg = player.cfg;
        const uid = getUserId();
        const results = player.results.slice();
        const lessonId = cfg.lessonId || '';
        const isLessonKind = cfg.kind === 'lesson';

        /* ارسال نتایج به سرور برای ثبت اشتباهات + weak skills (فقط درس‌های مسیر) */
        let serverOut = null;
        if (uid && isLessonKind && lessonId) {
            try {
                serverOut = await api('/api/learn/attempt/failed', {
                    method: 'POST',
                    body: JSON.stringify({ user_id: uid, lesson_id: lessonId, results }),
                });
            } catch (e) { serverOut = null; }
        }
        if (player !== p) return;  /* جلسه عوض شده — دیگر UI درس قبلی را نشان نده */
        showFailedScreen({ serverOut, cfg, lessonId, results, canAdaptive: isLessonKind && !!uid && !!lessonId });
    }

    function showFailedScreen(ctx) {
        const el = document.getElementById('duo-player');
        if (el) el.remove();
        document.body.style.overflow = 'hidden';

        const wrong = ctx.results.filter(r => !r.correct).length;
        const total = ctx.results.length;
        const weakMis = (ctx.serverOut && ctx.serverOut.weakMis) || [];
        document.querySelectorAll('#duo-complete').forEach(n => n.remove());
        const wrap = document.createElement('div');
        wrap.id = 'duo-complete';
        wrap.className = 'duo-complete duo-complete--fail r36-fail';
        wrap.innerHTML = `
            <div class="duo-complete__card">
                <div class="duo-complete__emoji"><span class="ds-medal">${ico('heart')}</span></div>
                <h2>جان‌های این مرحله تمام شد</h2>
                <p class="r36-fail__sub">تلاش این مرحله <b>بسته شد</b> — اشتباه‌هایت (${fa(wrong)} از ${fa(total)}) ثبت شد و دقیقاً همان‌جا تمرکز خواهیم کرد.</p>
                ${weakMis.length ? `<div class="r36-fail__chips">${weakMis.slice(0, 4).map(m => `<span class="r36-fail__chip">🎯 ${esc(m)}</span>`).join('')}</div>` : ''}
                <div class="r36-fail__hint">💡 این دفعه فقط تکرار نیست: مرحله بر اساس ضعف‌های واقعی تو <b>بازنویسی</b> می‌شود — توضیح تازه، مثال جدید و تمرین هدفمند.</div>
                <div class="duo-complete__actions">
                    ${ctx.canAdaptive ? `<button type="button" class="duo-btn duo-btn--go" id="r36-adaptive-btn">🛠️ شروع مرحلهٔ بازنویسی‌شده</button>` : ''}
                    <button type="button" class="duo-btn duo-btn--plain" id="r36-fail-exit">بازگشت به مسیر</button>
                </div>
            </div>`;
        document.body.appendChild(wrap);
        const exitBtn = wrap.querySelector('#r36-fail-exit');
        if (exitBtn) exitBtn.addEventListener('click', () => {
            wrap.remove();
            document.body.style.overflow = '';
            player = null;
            loadPath();
        });
        const adBtn = wrap.querySelector('#r36-adaptive-btn');
        const runAdaptive = async () => {
            if (adBtn) { adBtn.disabled = true; adBtn.textContent = '⏳ در حال بازنویسی هوشمند بر اساس نقاط ضعفت…'; }
            try {
                const r = await openAdaptiveLesson(ctx.lessonId);
                if (r) { wrap.remove(); }
                else { if (adBtn) { adBtn.disabled = false; adBtn.textContent = '🛠️ شروع مرحلهٔ بازنویسی‌شده'; } }
            } catch (e) {
                toast(faErr(e));
                if (adBtn) { adBtn.disabled = false; adBtn.textContent = '🛠️ شروع مرحلهٔ بازنویسی‌شده'; }
            }
        };
        if (adBtn) adBtn.addEventListener('click', runAdaptive);
        /* راند ۳۷: بازنویسی خودکار — کاربر از مرحله «بیرون» انداخته می‌شود و
           بلافاصله نسخهٔ ضعف‌محورِ بازنویسی‌شده برایش سرو می‌شود (بدون کلیک اضافه). */
        if (ctx.canAdaptive) playerTimer(runAdaptive, 1400);
    }

    /* ═══ راند ۳۶: مرحلهٔ بازنویسی‌شدهٔ تطبیقی ═══ */
    async function openAdaptiveLesson(lessonId) {
        const uid = getUserId();
        if (!uid || !lessonId) return false;
        try {
            const r = await api('/api/learn/lesson/adaptive', {
                method: 'POST',
                body: JSON.stringify({ user_id: uid, lesson_id: lessonId }),
            });
            if (!r.success || !r.lesson) { toast(r.error || 'بازنویسی ممکن نشد'); return false; }
            startPlayer({
                kind: 'lesson',
                lessonId: lessonId,
                adaptive: true,
                title: r.lesson.title || 'مرحلهٔ بازنویسی‌شده',
                theory: r.lesson.theory || [],
                examples: r.lesson.examples || [],
                exercises: r.lesson.exercises || [],
                skill: {},
            });
            return true;
        } catch (e) { toast(faErr(e)); return false; }
    }

    /* ═══ راند ۳۶: گزارش تعیین سطح — سطح + قوی/ضعیف + پیشنهاد شروع (قابل تغییر) ═══ */
    function showPlacementReport(rep) {
        const el = document.getElementById('duo-player');
        if (el) el.remove();
        document.body.style.overflow = 'hidden';
        const units = (pathData && pathData.units) || [];
        document.querySelectorAll('#duo-complete').forEach(n => n.remove());
        const wrap = document.createElement('div');
        wrap.id = 'duo-complete';
        wrap.className = 'duo-complete r36-plreport';
        const strongHtml = (rep.strongUnits || []).map(u => `<span class="r36-plreport__tag r36-plreport__tag--ok">💪 ${esc(u.unitTitle || '')}</span>`).join('');
        const weakHtml = (rep.weakUnits || []).map(u => `<span class="r36-plreport__tag r36-plreport__tag--no">🎯 ${esc(u.unitTitle || '')}</span>`).join('');
        const midHtml = (rep.mediumUnits || []).map(u => `<span class="r36-plreport__tag r36-plreport__tag--mid">⚖️ ${esc(u.unitTitle || '')}</span>`).join('');
        const gaps = rep.prereqGaps || [];
        wrap.innerHTML = `
            <div class="duo-complete__card">
                <div class="r36-plreport__lvl">سطح فعلی: ${fa(rep.level)}</div>
                <h2>${esc(rep.levelTitle || '')}</h2>
                <p class="r36-plreport__stats">${fa(rep.correct)} پاسخ درست از ${fa(rep.totalQuestions)} · دقت ${fa(Math.round((rep.accuracy || 0) * 100))}٪ · زمان میانگین ${fa(Math.round((rep.avgTimeMs || 0) / 1000))} ثانیه</p>
                ${strongHtml ? `<div class="r36-plreport__row"><b>موضوعات قوی:</b><div>${strongHtml}</div></div>` : ''}
                ${weakHtml ? `<div class="r36-plreport__row"><b>نیازمند تمرین:</b><div>${weakHtml}</div></div>` : ''}
                ${midHtml ? `<div class="r36-plreport__row"><b>نزدیک به تسلط:</b><div>${midHtml}</div></div>` : ''}
                ${gaps.length ? `<div class="r36-plreport__row r36-plreport__row--gap"><b>مهارت‌های پایه‌ای که باید تقویت شوند:</b><div>${gaps.map(g => `<span class="r36-plreport__tag r36-plreport__tag--gap">🧱 ${esc(g.unitTitle || '')}</span>`).join('')}</div></div>` : ''}
                ${rep.advice ? `<p class="r36-plreport__advice">🧑‍🏫 ${esc(rep.advice)}</p>` : ''}
                <div class="r36-plreport__start">
                    <label for="r36-pl-start">پیشنهاد شروع:</label>
                    <select id="r36-pl-start">
                        ${units.map(u => `<option value="${esc(u.id)}" ${u.id === rep.recommendedStartUnit ? 'selected' : ''}>${esc(u.title)}</option>`).join('')}
                    </select>
                    <button type="button" class="duo-btn duo-btn--go" id="r36-pl-go">شروع از این‌جا ←</button>
                </div>
                <div class="duo-complete__actions">
                    <button type="button" class="duo-btn duo-btn--plain" id="r36-pl-close">بازگشت به مسیر</button>
                </div>
            </div>`;
        document.body.appendChild(wrap);
        renderTex(wrap);
        const closeBtn = wrap.querySelector('#r36-pl-close');
        if (closeBtn) closeBtn.addEventListener('click', () => {
            wrap.remove();
            document.body.style.overflow = '';
            player = null;
            loadPath();
        });
        const goBtn = wrap.querySelector('#r36-pl-go');
        if (goBtn) goBtn.addEventListener('click', async () => {
            const sel = wrap.querySelector('#r36-pl-start');
            const unitId = sel ? sel.value : rep.recommendedStartUnit;
            goBtn.disabled = true;
            try {
                if (unitId && unitId !== rep.recommendedStartUnit) {
                    await api('/api/learn/placement/override', {
                        method: 'POST',
                        body: JSON.stringify({ user_id: getUserId(), unit_id: unitId }),
                    });
                }
            } catch (e) { /* پیشنهاد تغییر نکرد — مشکلی نیست */ }
            wrap.remove();
            document.body.style.overflow = '';
            player = null;
            loadPath();
        });
    }

    // ---- finish flow ----
    async function finishPlayer() {
        if (!player || player._finished) return;
        player._finished = true; clearResume(player.cfg);
        closeScratch();
        const fill = document.getElementById('duo-progress-fill');
        const barEl = document.getElementById('duo-progress');
        if (barEl) barEl.setAttribute('aria-valuenow', '100');
        if (fill) fill.style.width = '100%';
        const bar = document.getElementById('duo-checkbar');
        if (bar) bar.style.display = 'none';

        const uid = getUserId();
        const cfg = player.cfg;
        const results = player.results;

        if (!uid) {
            // guest: local-only celebration
            const accuracy = results.length ? results.filter(r => r.correct).length / results.length : 0;
            showComplete({ success: true, xpAward: 10, accuracy: accuracy * 100, stars: accuracy >= 0.9 ? 3 : accuracy >= 0.7 ? 2 : 1, guest: true });
            return;
        }

        /* راند ۳۶: تعیین سطح — ارسال نتایج و نمایش گزارش سطح */
        if (cfg.kind === 'placement') {
            const report = await submitPlacement(results);
            if (report) {
                await loadPlacementInfo();
                showPlacementReport(report);
            } else {
                toast('ثبت نتایج تعیین سطح ممکن نشد');
                closePlayer();
            }
            return;
        }

        try {
            if (cfg.kind === 'lesson') {
                const r = await api('/api/learn/complete', {
                    method: 'POST',
                    body: JSON.stringify({
                        user_id: uid,
                        lesson_id: cfg.lessonId,
                        results: results,
                        hearts_left: player.hearts == null ? 5 : player.hearts,
                    }),
                });
                if (!r.success) {
                    showComplete({ success: false, error: r.error, message: r.message, accuracy: r.accuracy });
                    return;
                }
                celebrate(r);
            } else if (cfg.kind === 'textbook') {
                const r = await api('/api/textbook/complete', {
                    method: 'POST',
                    body: JSON.stringify({
                        user_id: uid,
                        lesson_id: cfg.lessonId,
                        results: results,
                        hearts_left: player.hearts == null ? 5 : player.hearts,
                    }),
                });
                if (!r.success) {
                    showComplete({ success: false, error: r.error, message: r.message, accuracy: r.accuracy });
                    return;
                }
                celebrate(r);
            } else if (cfg.kind === 'tb-test') {
                const r = await api('/api/textbook/chapter/complete', {
                    method: 'POST',
                    body: JSON.stringify({ user_id: uid, chapter_id: cfg.chapterId, results: results }),
                });
                if (!r.success) { toast(r.error || 'ثبت نشد'); closePlayer(); return; }
                celebrate(r);
            } else if (cfg.kind === 'review') {
                // راند ۳۲: جلسه‌ی مرور هوشمند — نتایج با متای مرور به سرور
                const reviewResults = results.map(res => {
                    const ex = cfg.exercises[res.index] || {};
                    return {
                        question: ex.q || '',
                        correct: res.correct,
                        why: ex._reviewWhy || '',
                        mistakeId: ex._mistakeId || null,
                        lessonId: ex._lessonId || null,
                        topicId: ex._topicId || ex.topicId || null,
                        difficulty: res.difficulty || 'متوسط',
                    };
                });
                const r = await api('/api/review/complete', {
                    method: 'POST',
                    body: JSON.stringify({ user_id: uid, results: reviewResults }),
                });
                if (!r.success) { toast(r.error || 'ثبت نشد'); closePlayer(); return; }
                celebrate(r);
            } else {
                const r = await api(`/api/learn/unit/${encodeURIComponent(cfg.unitId)}/complete`, {
                    method: 'POST',
                    body: JSON.stringify({ user_id: uid, results: results }),
                });
                if (!r.success) { toast(r.error || 'ثبت نشد'); closePlayer(); return; }
                celebrate(r);
            }
        } catch (e) {
            toast(faErr(e));
            closePlayer();
        }
    }

    function celebrate(r) {
        /* راند ۴۳: snapshot پلیر — اگر کاربر وسط درخواست پلیر را بسته باشد
           (player=null)، دیگر TypeError نمی‌گیرد و mirror progressEntry هم اجرا می‌شود */
        const data = r || {};
        const cfgKind = (player && player.cfg) ? player.cfg.kind : 'lesson';
        const streakVal = (data.streak && typeof data.streak === 'object') ? data.streak.count : (typeof data.streak === 'number' ? data.streak : null);
        showComplete({
            success: true,
            xpAward: data.xpAward ?? data.xp_award ?? 0,
            accuracy: data.accuracy || 0,
            stars: data.stars || (data.passed ? 3 : 2),
            passed: data.passed,
            gems: data.gemsAward || 0,
            streak: streakVal,
            kind: cfgKind,
            nextLessonId: data.nextLessonId,
            message: data.message || '',
        });
        if (window.fx) fx.confetti(1800);
        // راند ۴۰: آینه‌کردن دلتای پیشرفت سرور در blob کلاینت —
        // با PUT بعدیِ کلاینت، تکمیلِ همین‌جا نوشته‌شده پاک نمی‌شود (رفع race)
        try {
            if (data.progressEntry && typeof patchUserState === 'function') patchUserState(data.progressEntry);
        } catch (e) { /* best-effort */ }
        try {
            if (typeof data.xp === 'number' && typeof getCurrentUser === 'function' && typeof setCurrentUser === 'function') {
                const u = getCurrentUser();
                if (u) setCurrentUser({ ...u, xp: data.xp });
            }
        } catch (e) { /* best-effort */ }
        try { loadQuests(); loadSummary(); } catch (e) { /* best-effort */ }
        // راند ۴۰: صداهای رویدادهای مهم (سیستم صوتی یکپارچه)
        try {
            if (window.SoundFX) {
                if (data.passed === true) SoundFX.unlock();          // آزمون فصل قبول → واحد بعدی باز شد
                else if (data.passed === false) SoundFX.reveal();    // نزدیک بودی
                if (data.levelUp) SoundFX.levelup();
                if (data.streakIncreased) SoundFX.streak();
                if (data.gemsAward) SoundFX.coin();
            }
        } catch (e) { /* best-effort */ }
        // سری ۲: جشن سطح‌بالا رفتن و استریک
        try {
            if (window.fx && data.levelUp) fx.levelUpBurst(data.levelInfo && data.levelInfo.title ? ('ارتقا به «' + data.levelInfo.title + '»') : null);
            if (window.fx && streakVal && data.streakIncreased) fx.streakFire(streakVal);
        } catch (e) { /* best-effort */ }
        try { window.dispatchEvent(new CustomEvent('hud:refresh')); } catch (e) {}
        // تازه‌سازی مسیر فعال (کتاب درسی یا مطالب اضافی)
        setTimeout(() => { try { loadSection(); } catch (e) {} }, 400);
    }

    function showComplete(res) {
        document.querySelectorAll('#duo-complete').forEach(n => n.remove());
        const el = document.createElement('div');
        el.id = 'duo-complete';
        el.className = 'duo-complete';
        const failed = res.success === false;
        const starsHtml = [1, 2, 3].map(i => `<span class="ds-star ${i <= (res.stars || 0) ? '' : 'star--off'}">${ico('star')}</span>`).join('');
        // client-side session stats (round 3)
        const elapsedSec = player ? Math.round((Date.now() - player.lessonStartAt) / 1000) : 0;
        const timeTxt = elapsedSec >= 60 ? `${fa(Math.floor(elapsedSec / 60))}:${fa(String(elapsedSec % 60).padStart(2, '0'))} دقیقه` : `${fa(elapsedSec)} ثانیه`;
        const maxCombo = player ? player.maxCombo : 0;
        const answeredCount = player ? player.results.length : 0;
        el.innerHTML = `
            <div class="duo-complete__card">
                <div class="duo-complete__emoji"><span class="ds-medal">${ico(failed ? 'heart' : (res.kind === 'review' ? 'refresh' : 'trophy'))}</span></div>
                <div class="duo-complete__title">${failed ? 'قلب‌ها تمام شد!' : (res.passed === false ? 'نزدیک بودی!' : (res.kind === 'review' ? 'مرور تمام شد!' : 'درس تمام شد!'))}</div>
                <div class="duo-complete__sub">${failed
                    ? esc(res.message || 'دوباره تلاش کن — این بار راهنماها را با دقت بخوان.')
                    : (res.guest ? 'برای ذخیرهٔ XP وارد شو' : `دقت تو: ${fa(Math.round(res.accuracy || 0))}٪`)}${(!failed && res.passed === false && res.message) ? `<div style="margin-top:6px;font-size:.85em;color:var(--duo-orange)">${esc(res.message)}</div>` : ''}</div>
                ${!failed ? `<div class="duo-complete__stars">${starsHtml}</div>` : ''}
                ${!failed ? `
                    <div class="duo-stats-grid">
                        <div class="duo-stat-card"><b>+${fa(res.xpAward || 0)}</b><span>XP</span></div>
                        <div class="duo-stat-card"><b>${fa(Math.round(res.accuracy || 0))}٪</b><span>دقت</span></div>
                        <div class="duo-stat-card"><b>${fa(maxCombo)}</b><span>کمبو بیشینه</span></div>
                        <div class="duo-stat-card"><b>${timeTxt}</b><span>زمان</span></div>
                        <div class="duo-stat-card"><b>${fa(answeredCount)}</b><span>تمرین</span></div>
                        ${res.resolvedMistakes ? `<div class="duo-stat-card"><b>${fa(res.resolvedMistakes)}</b><span>اشتباه رفع‌شده</span></div>` : ''}
                        ${res.remainingDue != null && res.kind === 'review' ? `<div class="duo-stat-card"><b>${fa(res.remainingDue)}</b><span>در انتظار مرور بعدی</span></div>` : ''}
                        ${res.gems ? `<div class="duo-stat-card"><b>+${fa(res.gems)}</b><span>جواهر</span></div>` : ''}
                        ${res.streak != null ? `<div class="duo-stat-card"><b>${fa(res.streak)} روز</b><span>زنجیرهٔ روزانه</span></div>` : ''}
                    </div>` : ''}
                <div style="display:flex;gap:10px;justify-content:center;margin-top:6px;flex-wrap:wrap">
                    ${!failed ? (res.nextLessonId ? `<button type="button" class="duo-btn duo-btn--blue" id="duo-next-lesson">درس بعدی</button>` : '') : ''}
                    <button type="button" class="duo-btn ${failed ? '' : 'duo-btn--ghost'}" id="duo-done">بازگشت به مسیر</button>
                </div>
                ${res.kind === 'review' && !failed ? '<div class="aie-review-slot" id="aie-review-note" hidden></div>' : ''}
            </div>`;
        document.body.appendChild(el);

        /* راند ۳۹: جمع‌بندی هوشمند جلسهٔ مرور */
        if (res.kind === 'review' && !failed && window.AIEverywhere && player) {
            const noteEl = el.querySelector('#aie-review-note');
            if (noteEl) {
                const cfg = player.cfg;
                const payload = {
                    results: (player.results || []).map((r0) => ({
                        correct: !!r0.correct,
                        topic: ((cfg.exercises || {})[r0.index] || {})._lessonId || '',
                    })),
                };
                setTimeout(() => window.AIEverywhere.mountReviewNote(noteEl, payload), 600);
            }
        }

        // mascot celebration / encouragement (round 3)
        try {
            if (window.Hoosha) {
                if (failed) {
                    window.Hoosha.sad(2000);
                    window.Hoosha.say('اشکالی نداره! <b>اشتباه = یادگیری</b> 💪 دوباره امتحان کن.', 5000);
                } else if (res.kind === 'unit-test') {
                    window.Hoosha.celebrate(2600);
                    window.Hoosha.say('🏆 <b>آزمون فصل قبول شد!</b> تو ستاره‌ای!', 5200);
                } else if ((res.stars || 0) >= 3) {
                    window.Hoosha.celebrate(2400);
                    window.Hoosha.say('⭐⭐⭐ سه ستاره‌ی کامل! خدای این درسی!', 5000);
                } else {
                    window.Hoosha.happy(1600);
                    window.Hoosha.say('آفرین! <b>ادامه بده</b>، قله نزدیکه ⛰️', 4200);
                }
            }
        } catch (e) {}

        el.querySelector('#duo-done').addEventListener('click', async () => {
            closePlayer();
            await loadSection();
            await loadSummary();
            await loadQuests();
            await loadErrorReport();
        });
        const nextBtn = el.querySelector('#duo-next-lesson');
        if (nextBtn) nextBtn.addEventListener('click', async () => {
            const nextId = res.nextLessonId;
            closePlayer();
            await loadSection();
            if (!nextId) return;
            /* راند ۴۵: پیمایش درس بعدی برای درس‌های کتاب درسی و آزمون فصل هم کار می‌کند */
            if (nextId.startsWith('unit:')) openUnitTest(nextId.slice(5));
            else if (nextId.startsWith('test:')) openChapterTest(nextId.slice(5));
            else if (res.kind === 'textbook' || res.kind === 'tb-test') openTbLesson(nextId);
            else openLesson(nextId);
        });
    }
})();
