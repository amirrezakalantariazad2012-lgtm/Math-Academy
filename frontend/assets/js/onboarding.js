/**
 * onboarding.js — تور راهنمای تعاملی خودکار (RTL Spotlight Tour)
 *
 * - پرچم پایان تور «برای هر کاربر» است: math_onboarding_done_v2_<userId> (مهمان → guest)
 * - رد کردن / بستن / Esc فقط «skipped» ثبت می‌کند (نه «done») و تور بعد از ۷ روز دوباره پیشنهاد می‌شود
 * - از بخش راهنما با دکمهٔ «شروع دوبارهٔ تور» همیشه قابل اجراست
 * - گام‌هایی که عنصرشان در صفحه نیست (زنگ اعلان، دکمهٔ نصب، المپیاد و …) بی‌صدا رد می‌شوند
 * - روی موبایل (≤۶۴۰px) کارت راهنما در پایین صفحه، بالای نوار پایین (#mobile-nav) می‌نشیند
 */
(function () {
    'use strict';

    const STORAGE_PREFIX = 'math_onboarding_done_v2_';
    const REOFFER_AFTER_MS = 7 * 24 * 60 * 60 * 1000; // ۷ روز
    const MOBILE_MAX_WIDTH = 640;
    const MOBILE_NAV_FALLBACK_HEIGHT = 76; // وقتی #mobile-nav هست ولی اندازه‌گیری نشد

    const STEPS = [
        {
            selector: '.menu-btn[data-page="home"]',
            title: '🏠 صفحه اصلی و اطلاعیه‌ها',
            text: 'اینجا نقطهٔ شروع شماست: فصل‌های کتاب درسی پایهٔ خودتان، اطلاعیه‌های مهم معلم/ادمین و دسترسی سریع به هر مبحث را می‌بینید. با کلیک روی هر فصل، راهنمای اثبات‌ها، حل هوشمند و آزمون همان فصل باز می‌شود.',
        },
        {
            selector: '#user-info',
            title: '👤 پروفایل و حساب کاربری',
            text: 'روی نام و عکس خودت در پایین منو بزن تا پروفایلت باز شود. در آن‌جا می‌توانی نام و نام خانوادگی، نام کاربری، پایه و عکست را تغییر دهی و در «سرگذر»، پیشرفت، XP و نشان‌هایت را ببینی. عکسی که انتخاب می‌کنی پیش از ذخیره کوچک می‌شود تا سریع بارگذاری شود.',
        },
        {
            selector: '#notif-bell-btn',
            title: '🔔 مرکز اعلان‌ها',
            text: 'زنگ اعلان‌ها بالای صفحه است و عدد روی آن، تعداد اعلان‌های نخوانده را نشان می‌دهد. با کلیک روی آن، یادآوری تکالیف، نتیجهٔ بررسی پاسخ‌ها و پیام‌های معلم یا مدیر را می‌بینی.',
        },
        {
            selector: '.menu-btn[data-page="learn"]',
            title: '🚀 مسیر یادگیری تعاملی (سبک دولینگو)',
            text: 'درس‌ها را گام‌به‌گام با قلب، امتیاز XP، زنجیرهٔ روزانه و تمرین‌های هوشمند یاد بگیرید و تسلط خود را بالا ببرید.',
        },
        {
            selector: '.menu-btn[data-page="tasks"]',
            title: '📋 تکالیف معلم',
            text: 'تکالیف و تمرین‌هایی که معلم برای پایه و فصل شما تعریف کرده اینجا نمایش داده می‌شوند. پاسخ متنی بنویسید یا در صورت خواستهٔ معلم، عکس حل خود را با دکمهٔ «انتخاب فایل» بفرستید؛ بعد از بررسی معلم، نمره و بازخورد را همین‌جا می‌بینید.',
        },
        {
            selector: '.menu-btn[data-page="myplanner"]',
            title: '📅 تسک‌های شخصی من و AI',
            text: 'کاملاً جدا از تکالیف معلم: هدف مطالعه‌تان را بنویسید تا هوش مصنوعی برنامه بسازد و مستقیم در تایمر پومودورو انجامش دهید!',
        },
        {
            selector: '.menu-btn[data-page="quiz"]',
            title: '📝 آزمون هوشمند',
            text: 'از مباحث کتاب درسی یا سوالات تیزهوشان آزمون بگیرید، نمرهٔ دقیق ببینید و نقاط ضعف خود را کشف کنید.',
        },
        {
            selector: '.menu-btn[data-page="proofs"]',
            title: '📐 آزمایشگاه کشف اثبات‌ها',
            text: 'قضایای پایهٔ خودتان (فیثاغورس، هم‌نهشتی، خطوط موازی، اتحادها و …) را با دست‌ورزی و جابه‌جایی اجزا خودتان کشف کنید.',
        },
        {
            selector: '.menu-btn[data-page="solver"]',
            title: '🧮 ماشین حساب هوشمند مطالب',
            text: 'معادله، کسر، فیثاغورس، بردار، آمار یا دنباله بدهید تا راه‌حل مرحله‌به‌مرحلهٔ فارسی و حالت معلم دریافت کنید.',
        },
        {
            selector: '.menu-btn[data-page="games"]',
            title: '🎮 بازی‌های فکری و سرعتی',
            text: 'با بازی‌های استنتاجی (رمزگشای جبری، ترازوی ۳مجهولی، هدف‌ساز عدد و …) قدرت تحلیل و سرعت محاسبه‌تان را تقویت کنید.',
        },
        {
            selector: '.menu-btn[data-page="challenges"]',
            title: '🏆 چالش، دوئل ۱ به ۱ و لیدربورد',
            text: 'با دوستانتان دوئل ۵ سؤاله بدهید، در لیگ هفتگی رقابت کنید و در گفت‌وگوی دانش‌آموزان (زیر نظر معلم) دربارهٔ مسائل گفتگو کنید!',
        },
        {
            selector: '[data-page="prediction"]',
            title: '🎓 گزارش تسلط',
            text: 'در گزارش تسلط می‌بینی کدام مباحث را خوب یاد گرفته‌ای و کجا به تمرین بیشتری نیاز داری. برنامه با نمره‌های آزمون‌هایت پیش‌بینی می‌کند و برای هر مبحث، مسیر مرور مناسبی پیشنهاد می‌دهد. این بخش فقط با حساب کاربری فعال است.',
        },
        {
            selector: '[data-page="others"]',
            title: '🧑‍🔬 دانشمندان — زندگی‌نامهٔ دانشمندان',
            text: 'بخش «سایر» محل مطالب تکمیلی است و اکنون زندگی‌نامهٔ دانشمندان بزرگ ریاضی را در آن می‌یابی. روی کارت هر دانشمند بزن تا عکس و داستان زندگی‌اش را بخوانی.',
        },
        {
            selector: '[data-page="olympiad"]',
            title: '🥇 المپیاد ریاضی',
            text: 'بخش المپیاد سؤال‌های سخت‌تر از سطح کلاس را برای هر پایه در خود دارد و برای آماده‌سازی مسابقات مناسب است. این بخش فقط زمانی در منو دیده می‌شود که مدیر آن را فعال کرده باشد.',
        },
        {
            selector: '#pomo-toggle-btn',
            title: '🍅 تایمر شناور پومودورو',
            text: 'تایمر قابل جابه‌جایی با زمان دلخواه و اتصال مستقیم به تسک‌های شخصی شما برای تمرکز عمیق!',
        },
        {
            selector: '#live-gemini-btn',
            title: '🎙️ دستیار زندهٔ جمنای',
            text: 'روی طوطی هوشا یا اینجا بزنید تا صفحه را ببیند، سؤالتان را بشنود و با صدای طبیعی فارسی راهنمایی‌تان کند.',
        },
        {
            selector: '.menu-btn[data-page="game"]',
            title: '💬 چت‌بات معلم هوشمند (طوطی دانا)',
            text: 'هر سؤالی از ریاضی داشتید (حتی با ارسال عکس تمرین!) از معلم هوشمند ۲۴ ساعته بپرسید.',
        },
        {
            selector: '#install-app-btn',
            title: '📱 نصب برنامه روی گوشی',
            text: 'با دکمهٔ «نصب برنامه» این برنامه را مثل یک اپ به صفحهٔ اصلی گوشی اضافه کن تا بدون مرورگر و با یک ضربه بازش کنی. اگر این دکمه را نمی‌بینی، از منوی مرورگر گزینهٔ «افزودن به صفحهٔ اصلی» را انتخاب کن.',
        },
        {
            selector: '.menu-btn[data-page="help"]',
            title: '❓ راهنمای جامع',
            text: 'هر زمان خواستید جزئیات هر بخش را بخوانید، در راهنما جستجو کنید یا با دکمهٔ «شروع دوبارهٔ تور» همین تور را دوباره ببینید.',
        },
    ];

    let activeIdx = 0;
    let overlayEl = null;
    let spotEl = null;
    let cardEl = null;

    /* ─── هویت و پرچم پایان تور (per-user) ─── */
    function currentUserId() {
        try {
            if (typeof getCurrentUser === 'function') {
                const u = getCurrentUser();
                if (u && u.id != null && Number(u.id) > 0) return String(u.id);
            }
            if (typeof window.getCurrentUser === 'function') {
                const u = window.getCurrentUser();
                if (u && u.id != null && Number(u.id) > 0) return String(u.id);
            }
        } catch { /* noop */ }
        return 'guest';
    }

    function storageKey() {
        return STORAGE_PREFIX + currentUserId();
    }

    function readTourRecord() {
        try {
            const raw = localStorage.getItem(storageKey());
            return raw ? JSON.parse(raw) : null;
        } catch { return null; }
    }

    function writeTourRecord(status) {
        try {
            localStorage.setItem(storageKey(), JSON.stringify({ status, t: Date.now() }));
        } catch { /* حافظهٔ محلی مسدود: تور دفعهٔ بعد دوباره پیشنهاد می‌شود */ }
    }

    /* آیا تور باید خودکار پیشنهاد شود؟ */
    function shouldOfferTour() {
        try {
            if (typeof getUserAppState === 'function') {
                const st = getUserAppState() || {};
                if (st.onboardingDone === true) return false;
            }
        } catch { /* noop */ }
        const rec = readTourRecord();
        if (!rec) return true;
        if (rec.status === 'done' || rec.status === 'skipped' || rec.done === true) return false;
        return true;
    }

    function cleanup() {
        if (overlayEl) { overlayEl.remove(); overlayEl = null; }
        if (spotEl) { spotEl.remove(); spotEl = null; }
        if (cardEl) { cardEl.remove(); cardEl = null; }
        window.removeEventListener('resize', positionCurrent);
        window.removeEventListener('scroll', positionCurrent, true);
        document.removeEventListener('keydown', onKeyDown);
    }

    /* completed=true فقط وقتی کاربر آخرین گام را با «پایان» ببندد؛
       در هر دو حالت (تکمیل یا رد کردن) هم در localStorage و هم در user_app_state ذخیره می‌شود */
    function finishTour(completed) {
        writeTourRecord(completed === true ? 'done' : 'skipped');
        try {
            if (typeof patchUserState === 'function') {
                patchUserState({ onboardingDone: true });
            }
        } catch { /* noop */ }
        cleanup();
    }

    function onKeyDown(e) {
        if (e.key === 'Escape') finishTour(false);
        else if (e.key === 'ArrowLeft') nextStep();
        else if (e.key === 'ArrowRight') prevStep();
    }

    /* اولین عنصر «دیده‌شونده»ای که با انتخابگر می‌خواند (روی موبایل دکمهٔ سایدبار پنهان است) */
    function findTarget(selector) {
        let nodes;
        try { nodes = document.querySelectorAll(selector); } catch { return null; }
        for (const el of nodes) {
            if (!el.hidden && el.offsetParent !== null) return el;
        }
        return null;
    }

    function visibleSteps() {
        return STEPS.filter(s => !!findTarget(s.selector));
    }

    function ensureExtraCss() {
        try {
            if (document.getElementById('features-extra-css') || !document.head) return;
            const link = document.createElement('link');
            link.id = 'features-extra-css';
            link.rel = 'stylesheet';
            link.href = '/assets/css/features_extra.css?v=2';
            document.head.appendChild(link);
        } catch { /* noop */ }
    }

    /* ارتفاع نوار پایین در موبایل؛ اگر نوار هست ولی هنوز اندازه نگرفته، ۷۶ پیکسل فرض می‌شود */
    function mobileNavHeight() {
        const nav = document.getElementById('mobile-nav');
        if (!nav) return 0;
        const rect = nav.getBoundingClientRect();
        if (nav.hidden || getComputedStyle(nav).display === 'none') return 0;
        return rect.height > 0 ? Math.round(rect.height) : MOBILE_NAV_FALLBACK_HEIGHT;
    }

    function positionCurrent(shouldScroll = false) {
        const list = visibleSteps();
        if (!list.length || !cardEl || !spotEl) return;
        const step = list[Math.min(activeIdx, list.length - 1)];
        const target = findTarget(step.selector);
        if (!target) return;

        if (shouldScroll === true) {
            target.scrollIntoView({ behavior: 'auto', block: 'center' });
        }
        const rect = target.getBoundingClientRect();
        const pad = 6;
        spotEl.style.top = Math.max(4, rect.top - pad) + 'px';
        spotEl.style.left = Math.max(4, rect.left - pad) + 'px';
        spotEl.style.width = (rect.width + pad * 2) + 'px';
        spotEl.style.height = (rect.height + pad * 2) + 'px';

        const isMobile = window.innerWidth <= MOBILE_MAX_WIDTH;
        cardEl.classList.toggle('is-docked', isMobile);
        if (isMobile) {
            // کارت در پایین صفحه، بالای نوار پایین می‌نشیند
            const bottomGap = mobileNavHeight() + 8;
            cardEl.style.width = '';
            cardEl.style.top = 'auto';
            cardEl.style.left = '8px';
            cardEl.style.right = '8px';
            cardEl.style.bottom = bottomGap + 'px';
            return;
        }

        cardEl.style.right = '';
        cardEl.style.bottom = '';
        // جایگذاری کارت راهنما کنار دکمه (با رعایت RTL و مرزهای صفحه)
        const cardW = Math.min(340, window.innerWidth - 24);
        cardEl.style.width = cardW + 'px';
        let top = rect.top;
        if (top + 220 > window.innerHeight) {
            top = Math.max(12, window.innerHeight - 235);
        }
        let left = rect.left - cardW - 18;
        if (left < 12) {
            left = rect.right + 18;
        }
        if (left + cardW > window.innerWidth - 12) {
            left = Math.max(12, (window.innerWidth - cardW) / 2);
            top = Math.min(window.innerHeight - 230, rect.bottom + 14);
        }
        cardEl.style.top = Math.max(12, top) + 'px';
        cardEl.style.left = Math.max(12, left) + 'px';
    }

    function renderStep() {
        const list = visibleSteps();
        if (!list.length) { finishTour(false); return; }
        if (activeIdx >= list.length) { finishTour(true); return; }
        if (activeIdx < 0) activeIdx = 0;

        const step = list[activeIdx];
        const isLast = activeIdx === list.length - 1;
        cardEl.innerHTML = `
            <div class="onb-head">
                <span class="onb-step">گام ${activeIdx + 1} از ${list.length}</span>
                <button type="button" class="onb-close" aria-label="بستن تور">✕</button>
            </div>
            <h3 class="onb-title">${step.title}</h3>
            <p class="onb-text">${step.text}</p>
            <div class="onb-actions">
                <button type="button" class="onb-btn ghost" data-onb="skip">رد کردن</button>
                <div style="display:flex;gap:8px">
                    ${activeIdx > 0 ? '<button type="button" class="onb-btn ghost" data-onb="prev">قبلی</button>' : ''}
                    <button type="button" class="onb-btn primary" data-onb="next">${isLast ? 'پایان و شروع یادگیری 🎉' : 'بعدی ←'}</button>
                </div>
            </div>
        `;
        cardEl.querySelector('.onb-close')?.addEventListener('click', () => finishTour(false));
        cardEl.querySelector('[data-onb="skip"]')?.addEventListener('click', () => finishTour(false));
        cardEl.querySelector('[data-onb="prev"]')?.addEventListener('click', prevStep);
        cardEl.querySelector('[data-onb="next"]')?.addEventListener('click', nextStep);
        positionCurrent(true);
    }

    function nextStep() {
        const list = visibleSteps();
        if (activeIdx >= list.length - 1) {
            finishTour(true);
        } else {
            activeIdx += 1;
            renderStep();
        }
    }

    function prevStep() {
        if (activeIdx > 0) {
            activeIdx -= 1;
            renderStep();
        }
    }

    function isExamInProgress() {
        try {
            if (document.body.dataset.examActive === '1') return true;
            const exam = document.getElementById('qrs-exam');
            const oldExam = document.getElementById('quiz-exam');
            return (!!exam && !exam.classList.contains('quiz-panel-hidden'))
                || (!!oldExam && !oldExam.classList.contains('quiz-panel-hidden'));
        } catch (_) { return false; }
    }

    /* بستن تورِ باز (بدون «انجام‌شد») — مثلاً وقتی دانش‌آموز آزمون را شروع می‌کند */
    function closeOnboardingTour() {
        if (cardEl) finishTour(false);
    }

    function isDrawerOpen() {
        return document.body.classList.contains('mnav-drawer-open');
    }

    /* راند ۴۸: تور وقتی کشوی منو باز است شروع نشود؛ کارت و نورافکن روی
       کشو می‌افتادند و «بستن» و عنوان کشو را می‌پوشاندند (باگ گزارش‌شده). */
    function hideTourForDrawer() {
        if (!cardEl) return;
        cardEl.style.display = 'none';
        if (spotEl) spotEl.style.display = 'none';
        if (overlayEl) overlayEl.style.display = 'none';
    }
    function showTourAfterDrawer() {
        if (!cardEl) return;
        cardEl.style.display = '';
        if (spotEl) spotEl.style.display = '';
        if (overlayEl) overlayEl.style.display = '';
        positionCurrent();
    }

    function startOnboardingTour(force) {
        if (cardEl) cleanup();
        if (force !== true && !shouldOfferTour()) return;
        if (!visibleSteps().length) return;
        /* راند ۴۷: تورِ خودکار وسط آزمون باز نشود (روی صفحهٔ آزمون جلوی سؤال را
           می‌گرفت)؛ با دکمهٔ راهنما (force) همچنان قابل اجراست */
        if (force !== true && isExamInProgress()) return;
        /* راند ۴۸: اگر کشوی منو باز است، تور خودکار چند ثانیه بعد دوباره
           امتحان می‌شود (وقتی کاربر کشو را بست) */
        if (force !== true && isDrawerOpen()) {
            setTimeout(() => {
                if (!cardEl && !isDrawerOpen() && !isExamInProgress() && shouldOfferTour()) {
                    startOnboardingTour(false);
                }
            }, 2400);
            return;
        }
        ensureExtraCss();
        activeIdx = 0;

        overlayEl = document.createElement('div');
        overlayEl.className = 'onb-overlay';

        spotEl = document.createElement('div');
        spotEl.className = 'onb-spotlight';

        cardEl = document.createElement('div');
        cardEl.className = 'onb-card';
        cardEl.setAttribute('role', 'dialog');
        cardEl.setAttribute('aria-label', 'تور راهنمای برنامه');

        document.body.appendChild(overlayEl);
        document.body.appendChild(spotEl);
        document.body.appendChild(cardEl);

        window.addEventListener('resize', positionCurrent);
        window.addEventListener('scroll', positionCurrent, true);
        document.addEventListener('keydown', onKeyDown);
        renderStep();
    }

    window.startOnboardingTour = startOnboardingTour;
    window.closeOnboardingTour = closeOnboardingTour;

    /* راند ۴۸: باز/بسته شدن کشوی منو — تور موقتاً کنار می‌رود تا روی کشو نیفتد */
    window.addEventListener('mnav:drawer', (ev) => {
        if (ev && ev.detail && ev.detail.open) hideTourForDrawer();
        else showTourAfterDrawer();
    });
    window.shouldOfferOnboardingTour = shouldOfferTour;
    window.onboardingStorageKey = storageKey;

    let autoOffered = false;
    function scheduleAutoOffer() {
        if (autoOffered) return;
        if (!window.__userSessionReady) return;
        autoOffered = true;
        setTimeout(() => {
            if (shouldOfferTour()) {
                startOnboardingTour(false);
            }
        }, 900);
    }

    window.addEventListener('user:refreshed', scheduleAutoOffer);
    document.addEventListener('DOMContentLoaded', () => {
        if (window.__userSessionReady) {
            scheduleAutoOffer();
        } else if (typeof initUserSession !== 'function') {
            setTimeout(() => {
                if (shouldOfferTour()) startOnboardingTour(false);
            }, 1800);
        }
    });
})();
