/* ═══════════════ راند ۴۷ — منوی گروه‌بندی‌شدهٔ سایدبار ═══════════════
 * جایگزین nav_organizer («⋯ سایر»). همهٔ بخش‌ها همیشه دیده می‌شوند.
 *   • ساختار گروه‌ها در index.html است (.menu-group[data-menu-group]).
 *   • زیر نام هر دکمه یک خط توضیح کوتاه (.menu-sub) اضافه می‌شود؛ متن اصلیٔ
 *     دکمه دست نمی‌خورد تا کدهایی که textContent می‌خوانند/می‌نویسند خراب نشوند.
 *   • دکمه‌های دیرتزریق (المپیاد، پنل معلم/مدیر، تایمر، دستیار زنده) با sweep
 *     به گروه خودشان منتقل می‌شوند — با جابه‌جایی گره، پس listenerها زنده می‌مانند.
 *   • mobile_nav.js هم از همین گروه‌ها استفاده می‌کند (کشوی موبایل). */
(function () {
    'use strict';

    /* توضیح کوتاه هر بخش — زیر نام دکمه در منو */
    const CAPTIONS = {
        home: 'بریفینگ امروز و فصل‌های کتاب',
        learn: 'درس‌به‌درس، مطابق کتاب پایهٔ خودت',
        review: 'مرور فاصله‌دار اشتباه‌ها و تسلط',
        mathlab: 'نمودار، مثلث و کسر تعاملی',
        tasks: 'تکلیف‌هایی که معلم برایت گذاشته',
        myplanner: 'برنامهٔ درس و یادآوری‌ها',
        quiz: 'آزمون هوشمند و تمرین جبرانی',
        proofs: 'اثبات‌های گام‌به‌گام کتاب',
        prediction: 'نقشهٔ قوت و ضعفت در هر مبحث',
        challenges: 'دوئل، لیگ هفتگی و رتبه‌ها',
        olympiad: 'آزمون هفتگی و لیدربورد ستاره‌ها',
        solver: 'حل گام‌به‌گام مسئله با توضیح',
        games: 'بازی‌های تمرین ریاضی',
        game: 'پرسیدن سؤال از معلم هوشمند',
        others: 'زندگی‌نامهٔ دانشمندان ریاضی',
        help: 'راهنمای همهٔ بخش‌های برنامه',
        about: 'سازندگان، نسخه و تماس',
        teacherpanel: 'تکلیف‌گذاری و پیگیری کلاس',
        adminpanel: 'کاربران، امنیت و گزارش‌ها',
    };

    /* گروه هر صفحه؛ هر چه اینجا نباشد و دکمهٔ ناوبری باشد به «بیشتر» می‌رود */
    const PAGE_GROUP = {
        learn: 'learn', review: 'learn', tasks: 'learn', myplanner: 'learn',
        quiz: 'assess', proofs: 'assess', prediction: 'assess', challenges: 'assess', olympiad: 'assess',
        solver: 'tools', mathlab: 'tools', games: 'tools', game: 'tools',
        others: 'more', help: 'more', about: 'more',
        teacherpanel: 'manage', adminpanel: 'manage',
    };

    /* دکمه‌های غیر ناوبری که به «تنظیمات» تعلق دارند */
    /* توضیح دکمه‌های بدون data-page (پانوشت منو) بر اساس id */
    const ID_CAPTIONS = {
        'install-app-btn': 'نصب برنامه روی صفحهٔ اصلی گوشی',
        'open-web-btn': 'باز کردن همین برنامه در مرورگر',
    };

    const PREF_IDS = ['theme-toggle', 'open-theme-gallery', 'sound-toggle', 'pomo-toggle-btn', 'live-gemini-btn'];
    const KEEP_ROOT_PAGES = ['home'];
    const GROUP_ORDER = ['learn', 'assess', 'tools', 'more', 'manage', 'prefs'];

    function sidebar() {
        return document.querySelector('.sidebar');
    }

    function groupBox(name) {
        return sidebar()?.querySelector(`.menu-group[data-menu-group="${name}"]`) || null;
    }

    function addCaption(btn) {
        const page = btn.dataset.page;
        const text = page ? CAPTIONS[page] : ID_CAPTIONS[btn.id];
        if (!text) return;
        if (!page) {
            let sub = btn.querySelector(':scope > .menu-sub');
            if (!sub) {
                sub = document.createElement('small');
                sub.className = 'menu-sub';
                btn.appendChild(sub);
            }
            if (sub.textContent !== text) sub.textContent = text;
            return;
        }
        if (page === 'home') {
            let sub = btn.parentElement?.querySelector(':scope > .menu-home-sub');
            if (!sub) {
                sub = document.createElement('small');
                sub.className = 'menu-home-sub';
                sub.textContent = text;
                btn.insertAdjacentElement('afterend', sub);
            }
            return;
        }
        let sub = btn.querySelector(':scope > .menu-sub');
        if (!sub) {
            sub = document.createElement('small');
            sub.className = 'menu-sub';
            btn.appendChild(sub);
        }
        if (sub.textContent !== text) sub.textContent = text;
    }

    /* دکمه‌های تزریق‌شدهٔ دیرتر را به گروه خودشان ببر */
    function sweep() {
        const bar = sidebar();
        if (!bar) return;
        const scroll = bar.querySelector('.sidebar-scroll');
        if (!scroll) return;

        bar.querySelectorAll('.menu-btn').forEach((btn) => {
            if (btn.classList.contains('logout-btn')) return;
            if (btn.classList.contains('web-open-btn')) { addCaption(btn); return; }
            const page = btn.dataset.page || '';
            let target = null;
            if (page) {
                if (KEEP_ROOT_PAGES.includes(page)) { addCaption(btn); return; }
                target = groupBox(PAGE_GROUP[page] || 'more');
            } else if (PREF_IDS.includes(btn.id)) {
                target = groupBox('prefs');
            } else if (btn.closest('.menu-group')) {
                return;                     // دکمهٔ تنظیماتِ شناخته‌شده یا در جای خود
            } else {
                target = groupBox('prefs'); // هر دکمهٔ ابزاری دیگر (تایمر، دستیار زنده، …)
            }
            if (target && btn.parentElement !== target) target.appendChild(btn);
            addCaption(btn);
        });
    }

    function init() {
        if (window.__menuGroupsInit) return;
        window.__menuGroupsInit = true;
        sweep();
        let pending = false;
        const mo = new MutationObserver(() => {
            if (pending) return;
            pending = true;
            // یک بار در هر فریم — تزریق‌های پیاپی (المپیاد، تایمر، دستیار) ادغام می‌شوند
            requestAnimationFrame(() => { pending = false; sweep(); });
        });
        mo.observe(document.body, { childList: true, subtree: true });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();

    window.MenuGroups = { sweep, CAPTIONS, PAGE_GROUP };
})();
