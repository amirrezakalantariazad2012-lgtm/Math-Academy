/* ═══ راند ۳: قفل آزمون — پیام مرکزی ═══
   هر پاسخ 403 با exam_locked از API یعنی آزمون در جریان است؛ به‌جای
   حالت‌های خالی گمراه‌کننده در هر بخش، یک بنر روشن با دکمهٔ بازگشت
   به آزمون نشان داده می‌شود. */
(function installExamLockNotice() {
    if (window.__examLockNoticeInstalled) return;
    window.__examLockNoticeInstalled = true;
    const MSG = 'آزمون در جریان است؛ اول آزمون را تمام یا خارج شو';
    window.EXAM_LOCK_MESSAGE = MSG;
    let lastShownAt = 0;

    window.showExamLockNotice = function showExamLockNotice() {
        let banner = document.getElementById('exam-lock-banner');
        if (!banner) {
            banner = document.createElement('div');
            banner.id = 'exam-lock-banner';
            banner.className = 'exam-lock-banner';
            banner.setAttribute('role', 'alert');
            banner.style.cssText = 'position:fixed;inset-inline:12px;bottom:calc(76px + env(safe-area-inset-bottom,0px));'
                + 'z-index:10050;display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:center;'
                + 'padding:12px 16px;border-radius:16px;background:#7c2d12;color:#fff;'
                + 'box-shadow:0 14px 36px rgba(0,0,0,.35);font-weight:800;text-align:center';
            const text = document.createElement('span');
            text.textContent = '🔒 ' + MSG;
            const back = document.createElement('button');
            back.type = 'button';
            back.className = 'exam-lock-banner__back';
            back.textContent = 'بازگشت به آزمون';
            back.style.cssText = 'min-height:44px;padding:8px 18px;border:0;border-radius:999px;'
                + 'background:#fff;color:#7c2d12;font-weight:900;cursor:pointer;font-family:inherit';
            back.addEventListener('click', () => {
                banner.hidden = true;
                if (typeof window.navigateToPage === 'function') window.navigateToPage('quiz');
            });
            const close = document.createElement('button');
            close.type = 'button';
            close.className = 'exam-lock-banner__close';
            close.setAttribute('aria-label', 'بستن پیام قفل آزمون');
            close.textContent = '✕';
            close.style.cssText = 'min-width:44px;min-height:44px;border:0;border-radius:999px;'
                + 'background:rgba(255,255,255,.18);color:#fff;cursor:pointer;font-family:inherit';
            close.addEventListener('click', () => { banner.hidden = true; });
            banner.append(text, back, close);
            document.body.appendChild(banner);
        }
        banner.hidden = false;
        lastShownAt = Date.now();
        return MSG;
    };

    window.hideExamLockNotice = function hideExamLockNotice() {
        const banner = document.getElementById('exam-lock-banner');
        if (banner) banner.hidden = true;
    };

    const origFetch = window.fetch.bind(window);
    window.fetch = async function examLockAwareFetch(...args) {
        const res = await origFetch(...args);
        try {
            const url = typeof args[0] === 'string' ? args[0] : (args[0] && args[0].url) || '';
            if (res.status === 403 && url.includes('/api/')
                    && document.body.dataset.activePage !== 'quiz'
                    && Date.now() - lastShownAt > 4000) {
                const data = await res.clone().json().catch(() => ({}));
                if (data && data.exam_locked) window.showExamLockNotice();
            }
        } catch (_) { /* بنر هرگز درخواست اصلی را خراب نمی‌کند */ }
        return res;
    };
})();

// ====================================
// Fullscreen & Window Management
// ====================================

async function openAppInBrowser() {
    const url = `${window.location.origin}/dashboard`;
    try {
        if (window.pywebview?.api?.open_in_browser) {
            await window.pywebview.api.open_in_browser(url);
            return;
        }
        window.open(url, '_blank', 'noopener,noreferrer');
    } catch (error) {
        console.error('Error opening browser:', error);
        window.open(url, '_blank', 'noopener,noreferrer');
    }
}

/**
 * Toggle fullscreen mode
 */
async function toggleFullscreen() {
    try {
        if (window.pywebview && window.pywebview.api) {
            await window.pywebview.api.toggle_fullscreen();
            updateFullscreenButtonState();
        } else {
            // Fallback for browser testing
            if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen().catch(err => {
                    console.log('Fullscreen request failed:', err);
                });
            } else {
                if (document.exitFullscreen) {
                    document.exitFullscreen();
                }
            }
        }
    } catch (error) {
        console.error('Error toggling fullscreen:', error);
    }
}

/**
 * Exit fullscreen mode
 */
async function exitFullscreen() {
    try {
        if (window.pywebview && window.pywebview.api) {
            await window.pywebview.api.exit_fullscreen();
        } else {
            if (document.fullscreenElement && document.exitFullscreen) {
                document.exitFullscreen();
            }
        }
        updateFullscreenButtonState();
    } catch (error) {
        console.error('Error exiting fullscreen:', error);
    }
}

/**
 * Update fullscreen button state/appearance
 */
function updateFullscreenButtonState() {
    const btn = document.getElementById('fullscreen-btn');
    if (btn) {
        const isFs = document.fullscreenElement || (window.pywebview && window.innerHeight === screen.height);
        btn.classList.toggle('active', !!isFs);
        const label = isFs ? 'خروج از تمام‌صفحه' : 'تمام‌صفحه';
        btn.innerHTML = (typeof window.DSIcon === 'function'
            ? '<span class="ds-ico-wrap">' + window.DSIcon('maximize') + '</span>' : '') + label;
        btn.dataset.dsIcon = 'maximize';
    }
}

// ====================================
// Sidebar Management
// ====================================

/**
 * Toggle sidebar visibility
 */
function toggleSidebar() {
    const _sbBtn = document.getElementById('sidebar-toggle');
    const sidebar = document.querySelector('.sidebar');
    if (sidebar) {
        sidebar.classList.toggle('collapsed');
        if (_sbBtn) _sbBtn.setAttribute('aria-expanded', String(!sidebar.classList.contains('collapsed')));
        if (typeof saveSidebarState === 'function') {
            saveSidebarState();
        }
    }
}

/**
 * Initialize sidebar state from per-user app state
 */
function initSidebarState() {
    if (typeof initSidebarFromUserState === 'function') {
        initSidebarFromUserState();
        return;
    }
    const sidebar = document.querySelector('.sidebar');
    if (sidebar) {
        const isCollapsed = localStorage.getItem('sidebar-collapsed') === 'true';
        if (isCollapsed) {
            sidebar.classList.add('collapsed');
        }
    }
}

// ====================================
// Keyboard Event Handlers
// ====================================

/**
 * Handle Escape key to toggle fullscreen (enter / exit)
 */
function handleEscapeKey(event) {
    if (typeof shouldIgnoreAppShortcut === 'function' && shouldIgnoreAppShortcut(event)) {
        return;
    }
    if (event.key === 'Escape' || event.keyCode === 27) {
        event.preventDefault();
        toggleFullscreen();
    }
}

// Initialize page state
let currentPage = 'home';

// ====================================
// فصل‌ها — دقیقاً مطابق فهرست کتاب‌های رسمی چاپ ۱۴۰۴ (راند ۷)
// عناوین با BOOKS بخش «آموزش کتب درسی» یکی است تا همهٔ پنل‌ها هم‌سرفصل باشند
// ====================================

const GRADE7_CHAPTERS = [
    { num: 1, emoji: '🧩', title: 'راهبردهای حل مسئله' },
    { num: 2, emoji: '🥶', title: 'عددهای صحیح' },
    { num: 3, emoji: '⚖️', title: 'جبر و معادله' },
    { num: 4, emoji: '📐', title: 'هندسه و استدلال' },
    { num: 5, emoji: '🔢', title: 'شمارنده‌ها و اعداد اول' },
    { num: 6, emoji: '📦', title: 'سطح و حجم' },
    { num: 7, emoji: '⚡', title: 'توان و جذر' },
    { num: 8, emoji: '🧭', title: 'بردار و مختصات' },
    { num: 9, emoji: '📊', title: 'آمار و احتمال' },
];

const GRADE8_CHAPTERS = [
    { num: 1, emoji: '🔢', title: 'عددهای گویا' },
    { num: 2, emoji: '🔑', title: 'اعداد اول' },
    { num: 3, emoji: '📐', title: 'هندسه' },
    { num: 4, emoji: '🧮', title: 'جبر' },
    { num: 5, emoji: '🧭', title: 'بردار' },
    { num: 6, emoji: '⚖️', title: 'هم‌نهشتی' },
    { num: 7, emoji: '⚡', title: 'توان و جذر' },
    { num: 8, emoji: '📊', title: 'آمار و احتمال' },
    { num: 9, emoji: '🔵', title: 'دایره' },
];

const GRADE9_CHAPTERS = [
    { num: 1, emoji: '🧺', title: 'مجموعه' },
    { num: 2, emoji: '🔢', title: 'عددهای حقیقی' },
    { num: 3, emoji: '📐', title: 'هندسه و استدلال' },
    { num: 4, emoji: '⚡', title: 'توان و رادیکال' },
    { num: 5, emoji: '🧮', title: 'جبر' },
    { num: 6, emoji: '📈', title: 'خط و معادلهٔ خط' },
    { num: 7, emoji: '🧩', title: 'عبارت‌های گویا' },
    { num: 8, emoji: '📦', title: 'حجم و مساحت' },
];

const HOME_GRADES = {
    '7': { title: 'پایه هفتم', chapters: GRADE7_CHAPTERS },
    '8': { title: 'پایه هشتم', chapters: GRADE8_CHAPTERS },
    '9': { title: 'پایه نهم', chapters: GRADE9_CHAPTERS },
};

function getHomeGrade() {
    try {
        const st = (typeof getUserAppState === 'function') ? (getUserAppState() || {}) : {};
        const g = String((st.learning && st.learning.grade) || (st.profile && st.profile.grade) || '');
        if (HOME_GRADES[g]) return g;
    } catch (e) { /* ignore */ }
    return '8';
}

function getHomeChapters() {
    return (HOME_GRADES[getHomeGrade()] || HOME_GRADES['8']).chapters;
}

window.getHomeGrade = getHomeGrade;
window.HOME_GRADES = HOME_GRADES;

/** Links from each textbook chapter to proofs / solver / quiz modules
 *  راند ۷: ناوبری پایه‌محور — هر پایه فقط لینک‌های سرفصل کتاب خودش را می‌بیند.
 *  شناسه‌های با پیشوند g7 و g9 ماژول‌های جدید اثبات (proofs_g7.js / proofs_g9.js) هستند. */
const GRADE_NAV = {
    '7': {
        1: {
            proofs: [],
            solver: [{ id: 'sequences', label: 'الگوها و دنباله', hint: 'تشخیص الگو و جمله n ام' }],
            quiz: [{ id: 20, label: 'استدلال و حل مسئله' }, { id: 13, label: 'الگوها و دنباله‌ها' }],
        },
        2: {
            proofs: [{ id: 'g7intline', label: 'عددهای صحیح روی محور', hint: 'جمع و تفریق با قدم‌زدن روی محور' }],
            solver: [{ id: 'numbers', label: 'اعداد و کسرها', hint: 'ب.م.م، ک.م.م و کسرهای دقیق' }],
            quiz: [{ id: 1, label: 'محاسبات اعداد و عملیات' }],
        },
        3: {
            proofs: [
                { id: 'g7equation', label: 'معادله با ترازو', hint: 'تعادل دو کفه را حفظ کن' },
                { id: 'g7patterns', label: 'الگوهای عددی', hint: 'از الگو تا جملهٔ nام' },
            ],
            solver: [{ id: 'algebra', label: 'جبر و معادلات', hint: 'حل معادله' }],
            quiz: [{ id: 9, label: 'جبر و معادله' }],
        },
        4: {
            proofs: [
                { id: 'g7anglesum', label: 'مجموع زوایای مثلث', hint: 'اثبات ۱۸۰ درجه' },
                { id: 'parallel', label: 'توازی و تعامد', hint: 'زوایای متناظر و متبادل' },
                { id: 'polygonAngles', label: 'زاویه‌های چندضلعی', hint: 'تقارن و چندضلعی‌ها' },
            ],
            solver: [{ id: 'polygons', label: 'چندضلعی‌ها', hint: 'ویژگی‌ها و تقارن' }],
            quiz: [{ id: 16, label: 'زوایای خطوط موازی' }],
        },
        5: {
            proofs: [
                { id: 'sieve', label: 'غربال اراتستن', hint: 'یافتن اعداد اول' },
                { id: 'g7count', label: 'درخت شمارش', hint: 'شمارش بدون شمردن' },
            ],
            solver: [{ id: 'primes', label: 'اعداد اول', hint: 'مقسوم‌علیه و شمارش' }],
            quiz: [],
        },
        6: {
            proofs: [
                { id: 'g7area', label: 'مساحت مثلث و متوازی‌الاضلاع', hint: 'چرا ÷۲؟' },
                { id: 'g7volume', label: 'حجم مکعب مستطیل', hint: 'لایه‌لایه مکعب بچین' },
            ],
            solver: [],
            quiz: [{ id: 14, label: 'محیط و مساحت' }, { id: 15, label: 'حجم و مساحت سطح' }],
        },
        7: {
            proofs: [{ id: 'g7power', label: 'قوانین توان و جذر', hint: 'چرا a⁰=۱؟' }],
            solver: [{ id: 'powers', label: 'توان و ریشه', hint: 'توان و جذر' }],
            quiz: [{ id: 5, label: 'توان و ریشه (جذر)' }, { id: 11, label: 'توان و ریشه (ریشه‌گیری)' }],
        },
        8: {
            proofs: [
                { id: 'g7vector', label: 'جمع بردارها', hint: 'مسیر پرواز جعبه' },
                { id: 'vectors', label: 'بردار و مختصات', hint: 'جمع هندسی بردارها' },
            ],
            solver: [
                { id: 'vectors', label: 'بردارها و هندسه', hint: 'جمع و تصویر بردار' },
                { id: 'coordinates', label: 'مختصات و فاصله', hint: 'جابه‌جایی روی صفحه' },
            ],
            quiz: [{ id: 8, label: 'بردار و مختصات' }],
        },
        9: {
            proofs: [],
            solver: [
                { id: 'probability', label: 'احتمال و ترکیبیات', hint: 'احتمال و جایگشت' },
                { id: 'statistics', label: 'آمار', hint: 'میانگین و فراوانی' },
            ],
            quiz: [{ id: 6, label: 'آمار و احتمال' }],
        },
    },
    '8': {
        1: {
            proofs: [],
            solver: [{ id: 'numbers', label: 'اعداد و کسرها', hint: 'عملیات روی عددهای گویا' }],
            quiz: [{ id: 1, label: 'محاسبات اعداد گویا' }],
        },
        2: {
            proofs: [{ id: 'sieve', label: 'غربال اراتستن', hint: 'یافتن اعداد اول' }],
            solver: [{ id: 'primes', label: 'اعداد اول', hint: 'مقسوم‌علیه و شمارش اول' }],
            quiz: [],
        },
        3: {
            proofs: [
                { id: 'pythagorean', label: 'رابطه فیثاغورس', hint: 'اثبات‌های تعاملی' },
                { id: 'pythLab', label: 'کاوشگری فعال فیثاغورس', hint: 'قطعات را خودت جابه‌جا کن! 👐' },
                { id: 'parallel', label: 'توازی و تعامد', hint: 'قوانین خطوط موازی' },
                { id: 'polygonAngles', label: 'زاویه داخلی و خارجی', hint: 'اثبات برای چندضلعی' },
            ],
            solver: [{ id: 'polygons', label: 'چندضلعی‌ها', hint: 'ویژگی‌ها و تقارن' }],
            quiz: [
                { id: 16, label: 'زوایای خطوط موازی' },
                { id: 4, label: 'رابطه فیثاغورس' },
                { id: 14, label: 'محیط و مساحت' },
            ],
        },
        4: {
            proofs: [{ id: 'algebra', label: 'اثبات‌های جبری', hint: 'معادله و اتحاد' }],
            solver: [{ id: 'algebra', label: 'جبر و معادلات', hint: 'حل معادله' }],
            quiz: [
                { id: 2, label: 'معادلات درجه اول و دوم' },
                { id: 3, label: 'تجزیه عبارت‌های جبری و اتحادها' },
                { id: 9, label: 'جبر و معادله' },
            ],
        },
        5: {
            proofs: [{ id: 'vectors', label: 'بردار و مختصات', hint: 'جمع بردارها' }],
            solver: [
                { id: 'vectors', label: 'بردارها و هندسه', hint: 'جمع و ضرب داخلی' },
                { id: 'coordinates', label: 'مختصات و فاصله', hint: 'فاصله دو نقطه' },
            ],
            quiz: [{ id: 8, label: 'بردار و مختصات' }],
        },
        6: {
            proofs: [{ id: 'geometry', label: 'هم‌نهشتی مثلث‌ها', hint: 'حالت‌های هم‌نهشتی و قضیه‌ها' }],
            solver: [{ id: 'triangle', label: 'هندسه مثلث', hint: 'نوع مثلث و زوایا' }],
            quiz: [
                { id: 10, label: 'هم‌نهشتی مثلث‌ها و قضیه فیثاغورس' },
                { id: 12, label: 'هم‌نهشتی مثلث‌ها و استدلال هندسی' },
            ],
        },
        7: {
            proofs: [],
            solver: [{ id: 'powers', label: 'توان و ریشه', hint: 'توان و جذر' }],
            quiz: [
                { id: 5, label: 'توان و ریشه (جذر)' },
                { id: 11, label: 'توان و ریشه (ریشه‌گیری)' },
            ],
        },
        8: {
            proofs: [],
            solver: [
                { id: 'probability', label: 'احتمال و ترکیبیات', hint: 'احتمال و جایگشت' },
                { id: 'statistics', label: 'آمار', hint: 'میانگین و فراوانی' },
            ],
            quiz: [
                { id: 6, label: 'آمار و احتمال' },
                { id: 14, label: 'مسائل کلامی و کاربردی' },
            ],
        },
        9: {
            proofs: [{ id: 'circle', label: 'زاویه مرکزی و محاطی', hint: 'اثبات در دایره' }],
            solver: [{ id: 'triangle', label: 'هندسه مثلث و دایره', hint: 'زوایا و کمان' }],
            quiz: [{ id: 7, label: 'هندسه و دایره‌ها' }],
        },
    },
    '9': {
        1: {
            proofs: [{ id: 'g9sets', label: 'مجموعه‌ها و نمودار ون', hint: 'اجتماع، اشتراک و احتمال' }],
            solver: [{ id: 'probability', label: 'احتمال و ترکیبیات', hint: 'احتمال مجموعه‌ها' }],
            quiz: [{ id: 6, label: 'آمار و احتمال' }],
        },
        2: {
            proofs: [{ id: 'g9surd', label: 'عددهای گنگ روی محور', hint: 'حلزون تئودوروس و √۲' }],
            solver: [{ id: 'numbers', label: 'اعداد و کسرها', hint: 'عملیات روی گویاها' }],
            quiz: [{ id: 1, label: 'محاسبات اعداد گویا' }],
        },
        3: {
            proofs: [
                { id: 'geometry', label: 'قضایای هم‌نهشتی و تشابه', hint: 'استدلال رسمی' },
                { id: 'g9congruent', label: 'سه حالت هم‌نهشتی', hint: 'SSS، SAS و ASA' },
                { id: 'g9similar', label: 'تشابه و بزرگ‌نمایی', hint: 'نسبت ضلع‌ها حفظ می‌شود' },
            ],
            solver: [{ id: 'triangle', label: 'هندسه مثلث', hint: 'نوع مثلث و زوایا' }],
            quiz: [
                { id: 10, label: 'هم‌نهشتی مثلث‌ها' },
                { id: 17, label: 'تشابه و مقیاس' },
                { id: 20, label: 'استدلال و حل مسئله' },
            ],
        },
        4: {
            proofs: [{ id: 'g9powers', label: 'قوانین توان صحیح', hint: 'توان منفی و صفر' }],
            solver: [{ id: 'powers', label: 'توان و ریشه', hint: 'رادیکال و ریشه‌گیری' }],
            quiz: [
                { id: 5, label: 'توان و ریشه (جذر)' },
                { id: 11, label: 'توان و ریشه (ریشه‌گیری)' },
                { id: 18, label: 'نماد علمی و توان صحیح' },
            ],
        },
        5: {
            proofs: [
                { id: 'algebra', label: 'اثبات‌های جبری', hint: 'اتحاد و تجزیه' },
                { id: 'g9identity', label: 'اتحادها با مدل مساحت', hint: '(a+b)² را ببین!' },
            ],
            solver: [{ id: 'algebra', label: 'جبر و معادلات', hint: 'تجزیه و حل' }],
            quiz: [
                { id: 3, label: 'تجزیه عبارت‌های جبری و اتحادها' },
                { id: 9, label: 'جبر و معادله' },
            ],
        },
        6: {
            proofs: [{ id: 'g9line', label: 'خط و شیب', hint: 'نمودار خط را کش کن' }],
            solver: [{ id: 'coordinates', label: 'مختصات و فاصله', hint: 'خط و فاصله' }],
            quiz: [
                { id: 19, label: 'مختصات و خط' },
                { id: 2, label: 'معادلات درجه اول و دوم' },
            ],
        },
        7: {
            proofs: [{ id: 'g9rational', label: 'عبارت‌های گویا', hint: 'ساده‌سازی کسر جبری' }],
            solver: [{ id: 'algebra', label: 'جبر و معادلات', hint: 'عبارت‌های گویا' }],
            quiz: [{ id: 3, label: 'تجزیه و اتحادها' }],
        },
        8: {
            proofs: [{ id: 'g9solid', label: 'حجم هرم و استوانه', hint: 'چرا یک‌سوم؟' }],
            solver: [],
            quiz: [{ id: 15, label: 'حجم و مساحت سطح' }],
        },
    },
};

function currentGradeKey() {
    return getHomeGrade();
}

function getChapterNav(chapterNum) {
    const nav = GRADE_NAV[currentGradeKey()] || GRADE_NAV['8'];
    return nav[chapterNum] || { proofs: [], solver: [], quiz: [] };
}

/** سازگاری با global_search: ناوبری پایهٔ فعلی */
const CHAPTER_NAV_PROXY = {
    get(target, prop) { return getChapterNav(Number(prop)); },
    has(target, prop) { return true; },
    ownKeys() { return ['1', '2', '3', '4', '5', '6', '7', '8', '9']; },
    getOwnPropertyDescriptor(target, prop) { return { configurable: true, enumerable: true, value: getChapterNav(Number(prop)) }; },
};
const CHAPTER_NAV = new Proxy({}, CHAPTER_NAV_PROXY);
window.rebuildChapterNav = () => { /* Proxy است — همیشه پایهٔ فعلی را می‌دهد */ };

window.GRADE7_CHAPTERS = GRADE7_CHAPTERS;
window.GRADE8_CHAPTERS = GRADE8_CHAPTERS;
window.GRADE9_CHAPTERS = GRADE9_CHAPTERS;
window.HOME_GRADES = HOME_GRADES;
window.GRADE_NAV = GRADE_NAV;
window.CHAPTER_NAV = CHAPTER_NAV;
window.getCurrentPage = () => currentPage;

/* راند ۵۴: کارت «مرور امروز» در خانه — صف SM-2 واقعی از /api/review/due */
async function mountHomeReviewCard() {
    const card = document.getElementById('home-review-card');
    if (!card) return;
    if (typeof isGuestUser === 'function' && isGuestUser()) { card.hidden = true; return; }
    try {
        const r = await fetch('/api/review/due?limit=1', { credentials: 'same-origin' });
        if (!r.ok) { card.hidden = true; return; }
        const d = await r.json();
        const fa = (n) => (typeof faNum === 'function' ? faNum(n) : n);
        const text = document.getElementById('home-review-text');
        if (d.dueCount > 0) {
            text.textContent = fa(d.dueCount) + ' کارت از اشتباه‌هایت سررسید شده — چند دقیقه مرور، ماندگاری بیشتر';
        } else if (d.totalCards > 0) {
            text.textContent = 'صف امروز خالی است؛ اشتباه‌هایت برنامه‌ریزی شده‌اند و سر وقت برمی‌گردند';
        } else {
            text.textContent = 'هنوز اشتباهی ثبت نشده؛ بعد از اولین آزمون، مرور هوشمند از اینجا شروع می‌شود';
        }
        card.hidden = false;
        const btn = card.querySelector('[data-goto-review]');
        if (btn && !btn.dataset.bound) {
            btn.dataset.bound = '1';
            btn.addEventListener('click', () => navigateToPage('review'));
        }
    } catch (_) { card.hidden = true; }
}

function renderHomePageContentHtml() {
    const gradeKey = getHomeGrade();
    const gradeInfo = HOME_GRADES[gradeKey];
    const chapters = gradeInfo.chapters;
    const cards = chapters.map(ch => `
        <div class="card home-chapter-card" data-chapter="${ch.num}" role="button" tabindex="0" aria-label="فصل ${typeof faNum === 'function' ? faNum(ch.num) : ch.num}: ${ch.title}">
            <span class="card-chapter">فصل ${typeof faNum === 'function' ? faNum(ch.num) : ch.num}</span>
            <span class="card-emoji">${ch.emoji}</span>
            <span class="card-title">${ch.title}</span>
        </div>
    `).join('');

    return `
        <div id="main-lock" class="main-lock" style="display:none;">
            <div class="lock-icon">🔒</div>
            <div class="lock-text">لطفاً با حساب کاربر وارد شوید</div>
        </div>
        <div id="home-announcements-banner" class="home-ann-wrap" hidden></div>
        <section class="home-ai-briefing" id="aie-briefing" hidden></section>
        <section class="home-learn-cta">
            <button type="button" class="home-learn-cta__btn" data-goto-learn>
                <span class="home-learn-cta__icon">🚀</span>
                <span class="home-learn-cta__text">
                    <b>مسیر یادگیری تعاملی</b>
                    <span>درس‌به‌درس یاد بگیر، تمرین کن، XP و زنجیره جمع کن — سبک دوئولینگو برای پایه هفتم تا نهم</span>
                </span>
                <span class="home-learn-cta__go">شروع یادگیری ←</span>
            </button>
        </section>
        <section class="home-learn-cta" id="home-review-card" hidden>
            <button type="button" class="home-learn-cta__btn" data-goto-review>
                <span class="home-learn-cta__icon">🔁</span>
                <span class="home-learn-cta__text">
                    <b>مرور امروز</b>
                    <span id="home-review-text">در حال بررسی صف مرور…</span>
                </span>
                <span class="home-learn-cta__go">شروع مرور ←</span>
            </button>
        </section>
        <section class="home-curriculum">
            <h2 class="home-grade-title">ریاضی ${gradeInfo.title}</h2>
            <div class="grid home-chapters-grid">${cards}</div>
        </section>
    `;
}

function getHomeHeaderHtml() {
    const gradeTitle = HOME_GRADES[getHomeGrade()].title;
    return `
        <div class="page-header-copy">
            <span class="page-badge">${gradeTitle}</span>
            <h1>ریاضی ${gradeTitle}</h1>
            <p>فهرست فصل‌ها — روی هر فصل بزنید تا به اثبات، حل هوشمند یا آزمون بروید</p>
            <div class="welcome-inline">
                <h2 id="welcome-text">خوش آمدید!</h2>
                <p class="welcome-sub">تمرین کن، تحلیل کن و پیشرفت خودت را ببین</p>
            </div>
        </div>
        <div class="page-breadcrumbs">خانه / ${gradeTitle}</div>
    `;
}

function ensureChapterNavModal() {
    if (document.getElementById('chapter-nav-modal')) return;

    const modal = document.createElement('div');
    modal.id = 'chapter-nav-modal';
    modal.className = 'chapter-nav-modal';
    modal.hidden = true;
    modal.innerHTML = `
        <div class="chapter-nav-modal__backdrop" data-dismiss-modal></div>
        <div class="chapter-nav-modal__panel" role="dialog" aria-modal="true" aria-labelledby="chapter-nav-title">
            <button type="button" class="chapter-nav-modal__close" data-dismiss-modal aria-label="بستن">×</button>
            <p class="chapter-nav-modal__badge" id="chapter-nav-badge"></p>
            <h3 class="chapter-nav-modal__title" id="chapter-nav-title"></h3>
            <p class="chapter-nav-modal__subtitle">بخش‌های موجود برای این فصل:</p>
            <div class="chapter-nav-modal__groups"></div>
            <p class="chapter-nav-modal__empty" hidden>برای این فصل هنوز محتوایی در اپ ثبت نشده است.</p>
        </div>
    `;
    document.body.appendChild(modal);

    modal.addEventListener('click', e => {
        if (e.target.matches('[data-dismiss-modal]')) closeChapterNavModal();
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape' && !modal.hidden) closeChapterNavModal();
    });

    modal.querySelector('.chapter-nav-modal__groups').addEventListener('click', e => {
        const btn = e.target.closest('[data-nav-type]');
        if (!btn || btn.disabled) return;
        handleChapterNavAction(btn.dataset.navType, btn.dataset.navId);
    });
}

function closeChapterNavModal() {
    const modal = document.getElementById('chapter-nav-modal');
    if (modal) modal.hidden = true;
}

async function openChapterNavModal(chapterNum, gradeKey) {
    ensureChapterNavModal();
    const gKey = ['7', '8', '9'].includes(String(gradeKey || '')) ? String(gradeKey) : currentGradeKey();
    const gInfo = HOME_GRADES[gKey] || HOME_GRADES['8'];
    const chapter = (gInfo.chapters || []).find(c => c.num === chapterNum);
    const nav = (GRADE_NAV[gKey] && GRADE_NAV[gKey][chapterNum]) || { proofs: [], solver: [], quiz: [] };
    const modal = document.getElementById('chapter-nav-modal');
    if (!modal || !chapter) return;

    modal.querySelector('#chapter-nav-badge').textContent = `${gInfo.title} · فصل ${typeof faNum === 'function' ? faNum(chapter.num) : chapter.num}`;
    modal.querySelector('#chapter-nav-title').textContent = chapter.title;

    const groupsEl = modal.querySelector('.chapter-nav-modal__groups');
    const emptyEl = modal.querySelector('.chapter-nav-modal__empty');
    groupsEl.innerHTML = '';

    const sections = [
        { key: 'proofs', icon: '📐', title: 'اثبات‌ها', pageLabel: 'رفتن به اثبات' },
        { key: 'solver', icon: '🧠', title: 'ماشین حساب هوشمند مطالب', pageLabel: 'رفتن به ماشین حساب مطالب' },
        { key: 'quiz', icon: '📝', title: 'آزمون', pageLabel: 'رفتن به آزمون' },
    ];

    let hasAny = false;

    sections.forEach(section => {
        const items = nav[section.key] || [];
        if (!items.length) return;
        hasAny = true;

        const group = document.createElement('div');
        group.className = 'chapter-nav-group';

        const heading = document.createElement('h4');
        heading.className = 'chapter-nav-group__title';
        heading.textContent = `${section.icon} ${section.title}`;
        group.appendChild(heading);

        items.forEach(item => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'chapter-nav-btn';
            btn.dataset.navType = section.key;
            btn.dataset.navId = String(item.id);

            if (section.key === 'quiz' && typeof isGuestUser === 'function' && isGuestUser()) {
                btn.disabled = true;
                btn.classList.add('chapter-nav-btn--locked');
            }

            btn.innerHTML = `
                <span class="chapter-nav-btn__label">${item.label}</span>
                ${item.hint ? `<span class="chapter-nav-btn__hint">${item.hint}</span>` : ''}
                <span class="chapter-nav-btn__go">${section.pageLabel} ←</span>
            `;
            group.appendChild(btn);
        });

        groupsEl.appendChild(group);
    });

    emptyEl.hidden = hasAny;
    modal.hidden = false;
}

function handleChapterNavAction(type, id) {
    closeChapterNavModal();

    if (type === 'proofs') {
        window.__pendingProofModule = id;
        navigateToPage('proofs', { force: currentPage === 'proofs' });
        return;
    }

    if (type === 'solver') {
        window.__pendingSolverModule = id;
        navigateToPage('solver', { force: currentPage === 'solver' });
        return;
    }

    if (type === 'quiz') {
        window.__pendingQuizTopicIds = [Number(id)];
        navigateToPage('quiz', { force: currentPage === 'quiz' });
        return;
    }
}

let homeChapterClickBound = false;

function initHomeChapterInteractions() {
    ensureChapterNavModal();
    if (homeChapterClickBound) return;
    homeChapterClickBound = true;

    document.addEventListener('click', e => {
        const learnCta = e.target.closest('[data-goto-learn]');
        if (learnCta) {
            navigateToPage('learn');
            return;
        }

        const card = e.target.closest('.home-chapter-card');
        if (!card) return;
        const chapterNum = parseInt(card.dataset.chapter, 10);
        if (chapterNum) openChapterNavModal(chapterNum);
    });

    document.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const card = e.target.closest && e.target.closest('.home-chapter-card');
        if (!card) return;
        e.preventDefault();
        const chapterNum = parseInt(card.dataset.chapter, 10);
        if (chapterNum) openChapterNavModal(chapterNum);
    });
}

function getPageTemplate(page) {
    const pages = {
        home: {
            headerHtml: getHomeHeaderHtml(),
            contentHtml: renderHomePageContentHtml()
        },
        learn: {
            headerHtml: `
                <div class="page-header-copy">
                    <span class="page-badge">مسیر یادگیری</span>
                    <h1>مسیر یادگیری تعاملی</h1>
                    <p>درس‌به‌درس یاد بگیر، تمرین کن، جان و XP بگیر — سبک دوئولینگو، محتوای پایه هفتم تا نهم</p>
                    <div class="page-breadcrumbs">خانه / مسیر یادگیری</div>
                </div>
            `,
            contentHtml: `
                <section class="page-section learn-module" id="learn-section">
                    <div id="learn-guest-block" class="learn-loading" hidden style="text-align:center;padding:30px">
                        <div style="font-size:44px">🚀</div>
                        <h3>مسیر یادگیری</h3>
                        <p>برای ثبت پیشرفت، XP و زنجیره‌ی روزانه با حساب کاربری وارد شو.</p>
                    </div>
                    <div id="learn-root"></div>
                </section>
            `
        },
        review: {
            headerHtml: `
                <div class="page-header-copy">
                    <span class="page-badge">مرور هوشمند</span>
                    <h1>مرور و دفتر اشتباه‌ها</h1>
                    <p>اشتباه‌هایت با تکرار فاصله‌دار برمی‌گردند تا ماندگار شوند</p>
                    <div class="page-breadcrumbs">خانه / مرور</div>
                </div>
            `,
            contentHtml: `
                <section class="page-section review-module" id="review-section">
                    <div id="review-root"></div>
                </section>
            `
        },
        mathlab: {
            headerHtml: `
                <div class="page-header-copy">
                    <span class="page-badge">آزمایشگاه ریاضی</span>
                    <h1>آزمایشگاه ریاضی</h1>
                    <p>نمودار تابع، هندسهٔ مثلث و کسرها — با دست خودت کشف کن</p>
                    <div class="page-breadcrumbs">خانه / آزمایشگاه ریاضی</div>
                </div>
            `,
            contentHtml: `
                <section class="page-section mathlab-module">
                    <div id="mathlab-tools-root"></div>
                </section>
            `
        },
        proofs: {
            headerHtml: `
                <div class="page-header-copy proofs-page-header">
                    <div>
                        <span class="page-badge">اثبات‌ها</span>
                        <h1 class="proofs-main-title">اثبات‌ها</h1>
                        <p class="proofs-subtitle">مدل تعاملی اثبات‌ها — متناسب با پایه تحصیلی شما (از مسیر یادگیری)</p>
                    </div>
                    <div class="proofs-header-actions">
                        <button id="proofs-back" class="proofs-back-button">⬅️ بازگشت به فهرست</button>
                        <div class="page-breadcrumbs">خانه / اثبات‌ها</div>
                    </div>
                </div>
            `,
            contentHtml: `
                <section class="page-section proofs-module">
                    <div id="proofs-dashboard" class="proofs-dashboard">
                        <!-- cards rendered by JS -->
                    </div>
                    <div id="proofs-module-container" class="proofs-module-container" style="display:none">
                        <!-- dynamic module content renders here -->
                    </div>
                </section>
            `
        },
        solver: {
            headerHtml: `
                <div class="page-header-copy solver-page-header">
                    <div>
                        <span class="page-badge">حل هوشمند</span>
                        <h1 class="solver-main-title">ماشین حساب هوشمند مطالب</h1>
                        <p class="solver-subtitle">ابزارهای مرتبط با پایهٔ تو — پایه ← فصل ← مبحث ← ابزار</p>
                    </div>
                    <div class="solver-header-actions">
                        <button id="solver-back" class="proofs-back-button" style="display:none;">⬅️ بازگشت به فهرست</button>
                        <div class="page-breadcrumbs">خانه / ماشین حساب هوشمند مطالب</div>
                    </div>
                </div>
            `,
            contentHtml: `
                <section class="page-section solver-module">
                    <div id="solver-dashboard" class="proofs-dashboard"></div>
                    <div id="solver-module-container" class="proofs-module-container" style="display:none"></div>
                </section>
            `
        },
        quiz: {
            headerHtml: `
                <div class="page-header-copy quiz-page-header">
                    <div class="quiz-header-main">
                        <span class="page-badge">آزمون</span>
                        <h1 class="quiz-main-title">ساخت و برگزاری آزمون</h1>
                        <p class="quiz-subtitle">مباحث و تعداد سوالات را انتخاب کنید و آزمون اختصاصی بسازید</p>
                        <div class="page-breadcrumbs quiz-breadcrumbs">خانه / آزمون</div>
                    </div>
                    <div class="quiz-header-actions">
                        <button id="quiz-back-panel" class="proofs-back-button quiz-header-action-btn" style="display:none;" type="button">⬅️ بازگشت به پنل آزمون</button>
                        <button id="quiz-back-review-header" class="proofs-back-button quiz-header-action-btn" style="display:none;" type="button">⬅️ بازگشت به مرور سوالات</button>
                    </div>
                </div>
            `,
            contentHtml: `
                <section class="page-section quiz-module">
                    <div class="quiz-tabs">
                        <button type="button" class="quiz-tab active" data-quiz-tab="setup">تنظیمات آزمون</button>
                        <button type="button" class="quiz-tab" data-quiz-tab="my">سوالات من</button>
                    </div>
                    <div id="quiz-setup" class="quiz-panel">
                        <div class="quiz-panel-header">
                            <h2>تنظیمات آزمون</h2>
                            <p>برای هر مبحث تعداد سوال مورد نظر را انتخاب کنید</p>
                        </div>
                        <div class="quiz-settings-row">
                            <div class="quiz-setting-item">
                                <span class="quiz-setting-label">زمان آزمون (دقیقه)</span>
                                <span class="quiz-setting-hint">۰ = بدون محدودیت</span>
                                <div class="quiz-duration-control">
                                    <div id="quiz-duration-stepper" class="quiz-stepper" data-min="0" data-max="180" data-value="0"></div>
                                    <button type="button" id="quiz-duration-reset" class="quiz-stepper-reset" aria-label="بازنشانی زمان">بازنشانی</button>
                                </div>
                            </div>
                            <div class="quiz-setting-item quiz-source-item">
                                <span class="quiz-setting-label">منبع سوالات</span>
                                <div class="quiz-source-options">
                                    <label class="quiz-source-option"><input type="radio" name="quiz-source" value="default" checked> سوالات پیش‌فرض</label>
                                    <label class="quiz-source-option"><input type="radio" name="quiz-source" value="smart"> 🤖 هوشمند تطبیقی (سطح‌بندی خودکار)</label>
                                    <label class="quiz-source-option"><input type="radio" name="quiz-source" value="custom"> فقط سوالات من</label>
                                    <label class="quiz-source-option"><input type="radio" name="quiz-source" value="mixed"> ترکیبی (پیش‌فرض + من)</label>
                                </div>
                                <p id="quiz-source-hint" class="quiz-source-hint"></p>
                            </div>
                        </div>
                        <div id="quiz-topics-list" class="quiz-topics-list"></div>
                        <div id="quiz-custom-hint" class="quiz-custom-hint" style="display:none;"></div>
                        <div class="quiz-panel-footer">
                            <div class="quiz-footer-left">
                                <div class="quiz-total">مجموع سوالات: <strong id="quiz-total-count">0</strong></div>
                                <div class="quiz-footer-actions">
                                    <button type="button" id="quiz-random-btn" class="quiz-random-btn">🎲 انتخاب تصادفی (سوالات + زمان)</button>
                                    <button type="button" id="quiz-fill-my-btn" class="quiz-fill-my-btn" style="display:none;">انتخاب خودکار سوالات من</button>
                                </div>
                                <p id="quiz-random-feedback" class="quiz-random-feedback"></p>
                            </div>
                            <button id="quiz-start-btn" class="quiz-start-btn" type="button" disabled>شروع آزمون</button>
                        </div>
                    </div>
                    <div id="quiz-my-questions" class="quiz-panel quiz-panel-hidden">
                        <div class="quiz-panel-header">
                            <h2>سوالات من</h2>
                            <p>بانک شخصی — سوالات شما با حساب کاربری‌تان در دیتابیس ذخیره می‌شود و فقط خودتان به آن‌ها دسترسی دارید.</p>
                        </div>
                        <div id="myq-guest-msg" class="myq-guest-msg" style="display:none;">
                            برای استفاده از بانک «سوالات من» لطفاً با حساب کاربری وارد شوید.
                        </div>
                        <div id="myq-form-wrap" class="myq-form-card">
                            <div class="myq-form-intro">
                                <span class="myq-step-badge">مرحله ۱</span>
                                <h3 class="myq-form-title">اطلاعات سوال</h3>
                                <p class="myq-form-desc">مبحث و پاسخ صحیح را انتخاب کنید، سپس تصاویر را بارگذاری کنید.</p>
                            </div>
                            <div class="myq-form-grid">
                                <div class="myq-field">
                                    <label>مبحث</label>
                                    <div class="myq-picker" id="myq-topic-picker">
                                        <button type="button" class="myq-picker-trigger" aria-haspopup="listbox" aria-expanded="false">
                                            <span class="myq-picker-icon" aria-hidden="true">📚</span>
                                            <span class="myq-picker-text is-placeholder">انتخاب مبحث</span>
                                            <span class="myq-picker-arrow" aria-hidden="true"></span>
                                        </button>
                                        <ul class="myq-picker-menu" role="listbox" hidden></ul>
                                        <input type="hidden" id="myq-topic" value="">
                                    </div>
                                </div>
                                <div class="myq-field">
                                    <label>گزینه صحیح</label>
                                    <div class="myq-picker" id="myq-correct-picker">
                                        <button type="button" class="myq-picker-trigger" aria-haspopup="listbox" aria-expanded="false">
                                            <span class="myq-picker-icon" aria-hidden="true">✓</span>
                                            <span class="myq-picker-text is-placeholder">انتخاب کنید</span>
                                            <span class="myq-picker-arrow" aria-hidden="true"></span>
                                        </button>
                                        <ul class="myq-picker-menu" role="listbox" hidden></ul>
                                        <input type="hidden" id="myq-correct" value="">
                                    </div>
                                </div>
                                <!-- راند ۲۸: انتخاب سطح دشواری -->
                                <div class="myq-field">
                                    <label>سطح دشواری</label>
                                    <div class="myq-picker" id="myq-difficulty-picker">
                                        <button type="button" class="myq-picker-trigger" aria-haspopup="listbox" aria-expanded="false">
                                            <span class="myq-picker-icon" aria-hidden="true">🎚️</span>
                                            <span class="myq-picker-text is-placeholder">انتخاب سطح</span>
                                            <span class="myq-picker-arrow" aria-hidden="true"></span>
                                        </button>
                                        <ul class="myq-picker-menu" role="listbox" hidden></ul>
                                        <input type="hidden" id="myq-difficulty" value="">
                                    </div>
                                </div>
                            </div>
                            <div class="myq-upload-section">
                                <div class="myq-form-intro myq-form-intro--compact">
                                    <span class="myq-step-badge">مرحله ۲</span>
                                    <h3 class="myq-form-title">بارگذاری تصاویر</h3>
                                </div>
                            <div class="myq-upload-grid">
                                <div class="myq-upload-slot myq-upload-slot--question" id="myq-slot-question">
                                    <span class="myq-upload-label">صورت سوال</span>
                                    <div class="myq-upload-preview"><span class="myq-upload-placeholder">📷</span></div>
                                    <button type="button" class="myq-upload-btn">بارگذاری تصویر</button>
                                    <input type="file" accept="image/*" hidden>
                                </div>
                                <div class="myq-upload-slot" id="myq-slot-a">
                                    <span class="myq-upload-label"><span class="myq-option-letter">الف</span> گزینه الف</span>
                                    <div class="myq-upload-preview"><span class="myq-upload-placeholder">📷</span></div>
                                    <button type="button" class="myq-upload-btn">بارگذاری</button>
                                    <input type="file" accept="image/*" hidden>
                                </div>
                                <div class="myq-upload-slot" id="myq-slot-b">
                                    <span class="myq-upload-label"><span class="myq-option-letter">ب</span> گزینه ب</span>
                                    <div class="myq-upload-preview"><span class="myq-upload-placeholder">📷</span></div>
                                    <button type="button" class="myq-upload-btn">بارگذاری</button>
                                    <input type="file" accept="image/*" hidden>
                                </div>
                                <div class="myq-upload-slot" id="myq-slot-c">
                                    <span class="myq-upload-label"><span class="myq-option-letter">ج</span> گزینه ج</span>
                                    <div class="myq-upload-preview"><span class="myq-upload-placeholder">📷</span></div>
                                    <button type="button" class="myq-upload-btn">بارگذاری</button>
                                    <input type="file" accept="image/*" hidden>
                                </div>
                                <div class="myq-upload-slot" id="myq-slot-d">
                                    <span class="myq-upload-label"><span class="myq-option-letter">د</span> گزینه د</span>
                                    <div class="myq-upload-preview"><span class="myq-upload-placeholder">📷</span></div>
                                    <button type="button" class="myq-upload-btn">بارگذاری</button>
                                    <input type="file" accept="image/*" hidden>
                                </div>
                                <div class="myq-upload-slot myq-upload-slot--optional" id="myq-slot-explanation">
                                    <span class="myq-upload-label">توضیح <span class="myq-optional-tag">اختیاری</span></span>
                                    <div class="myq-upload-preview"><span class="myq-upload-placeholder">📷</span></div>
                                    <button type="button" class="myq-upload-btn">بارگذاری</button>
                                    <input type="file" accept="image/*" hidden>
                                </div>
                            </div>
                            </div>
                            <div class="myq-form-actions">
                                <button type="button" id="myq-save-btn" class="quiz-start-btn myq-save-btn">➕ افزودن به بانک سوالات</button>
                                <button type="button" id="myq-cancel-edit-btn" class="myq-cancel-edit-btn" style="display:none;">انصراف از ویرایش</button>
                                <p id="myq-msg" class="myq-msg"></p>
                            </div>
                            <div class="myq-list-header">سوالات ذخیره‌شده شما</div>
                            <div id="myq-list" class="myq-list"></div>
                        </div>
                    </div>
                    <div id="myq-view-modal" class="myq-modal" aria-hidden="true">
                        <div class="myq-modal-backdrop" data-myq-modal-dismiss></div>
                        <div class="myq-modal-dialog myq-modal-dialog--wide" role="dialog" aria-modal="true">
                            <div class="myq-modal-header">
                                <h3 id="myq-view-title">مشاهده سوال</h3>
                                <button type="button" class="myq-modal-close" data-myq-modal-dismiss aria-label="بستن">×</button>
                            </div>
                            <div id="myq-view-body" class="myq-modal-body"></div>
                            <div class="myq-modal-actions">
                                <button type="button" class="myq-modal-btn myq-modal-btn--ghost" data-myq-modal-dismiss>بستن</button>
                            </div>
                        </div>
                    </div>
                    <div id="myq-delete-modal" class="myq-modal" aria-hidden="true">
                        <div class="myq-modal-backdrop" data-myq-modal-dismiss></div>
                        <div class="myq-modal-dialog" role="dialog" aria-modal="true">
                            <div class="myq-modal-header">
                                <h3>حذف سوال</h3>
                                <button type="button" class="myq-modal-close" data-myq-modal-dismiss aria-label="بستن">×</button>
                            </div>
                            <p class="myq-modal-text">آیا از حذف این سوال از بانک «سوالات من» مطمئن هستید؟</p>
                            <div class="myq-modal-actions">
                                <button type="button" class="myq-modal-btn myq-modal-btn--ghost" data-myq-modal-dismiss>انصراف</button>
                                <button type="button" id="myq-delete-confirm" class="myq-modal-btn myq-modal-btn--danger">حذف</button>
                            </div>
                        </div>
                    </div>
                    <div id="quiz-exam" class="quiz-panel quiz-panel-hidden">
                        <div id="quiz-plan-banner" class="quiz-plan-banner" hidden></div>
                        <!-- راند ۴۹: HUD قدیمی (exam-hud-*) حذف شد — هرگز آپدیت نمی‌شد و
                             «۰ پاسخ‌داده» قفل می‌ماند؛ HUD زندهٔ فعال در quiz_redesign.js است (qrs-hud-*). -->
                        <span id="exam-hud" hidden></span>
                        <div class="exam-palette" id="exam-palette" hidden></div>
                        <div class="quiz-exam-top" id="quiz-exam-top-legacy">
                            <div id="quiz-progress" class="quiz-progress"></div>
                            <div id="quiz-timer" class="quiz-timer" style="display:none;"></div>
                        </div>
                        <div id="quiz-question-box" class="quiz-question-box"></div>
                        <div id="quiz-exam-nav" class="quiz-exam-nav"></div>
                    </div>
                    <div id="quiz-results" class="quiz-panel quiz-panel-hidden">
                        <div class="quiz-panel-header">
                            <h2>نتایج آزمون</h2>
                            <p>روی شماره هر سوال کلیک کنید تا پاسخ و توضیح را ببینید</p>
                        </div>
                        <div id="quiz-summary" class="quiz-summary"></div>
                        <div id="quiz-diagnosis" class="quiz-diagnosis" hidden></div>
                        <div id="quiz-result-list" class="quiz-result-list"></div>
                        <button id="quiz-new-exam" class="quiz-start-btn" type="button">آزمون جدید</button>
                    </div>
                    <div id="quiz-review" class="quiz-panel quiz-panel-hidden">
                        <div class="quiz-panel-header">
                            <button id="quiz-back-results" class="proofs-back-button" type="button">⬅️ بازگشت به نتایج</button>
                            <h2>مرور سوال</h2>
                        </div>
                        <div id="quiz-review-content" class="quiz-question-box"></div>
                        <div id="quiz-review-nav" class="quiz-review-nav"></div>
                    </div>
                    <div id="quiz-submit-modal" class="quiz-submit-modal" aria-hidden="true">
                        <div class="quiz-submit-modal-backdrop" data-quiz-modal-dismiss></div>
                        <div class="quiz-submit-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="quiz-submit-modal-title">
                            <div class="quiz-submit-modal-badge">تأیید ثبت</div>
                            <h3 id="quiz-submit-modal-title" class="quiz-submit-modal-title">تأیید ثبت آزمون</h3>
                            <div id="quiz-submit-modal-body" class="quiz-submit-modal-body"></div>
                            <div class="quiz-submit-modal-actions">
                                <button type="button" class="quiz-submit-modal-cancel" data-quiz-modal-dismiss>انصراف</button>
                                <button type="button" class="quiz-submit-modal-confirm" id="quiz-submit-modal-confirm">ثبت نهایی آزمون</button>
                            </div>
                        </div>
                    </div>
                </section>
            `
        },
        prediction: {
            headerHtml: `
                <div class="page-header-copy">
                    <span class="page-badge">گزارش تسلط</span>
                    <h1>گزارش صادقانه‌ی تسلط</h1>
                    <p>تخمین بازه‌ی نمره فقط از روی عملکرد واقعی خودت — بدون عدد جعلی، با بازه‌ی اطمینان شفاف</p>
                    <div class="page-breadcrumbs">خانه / گزارش تسلط</div>
                </div>
            `,
            contentHtml: `
                <section id="prediction-section" class="page-section prediction-module">
                    <div id="pred-guest-block" class="pred-guest-lock" hidden>
                        <span style="font-size:48px">🔒</span>
                        <h3>ورود لازم است</h3>
                        <p>برای ساخت گزارش تسلط با حساب کاربری وارد شوید.</p>
                    </div>
                    <div id="pred-content">
                        <div id="pred-accuracy-note" class="pred-accuracy-note" hidden></div>
                        <div class="pred-layout">
                            <div class="pred-card">
                                <h3>📋 اطلاعات تکمیلی <span style="font-size:11px;opacity:.6">(اختیاری — فقط برای توصیه‌ها؛ در تخمین نمره نقش ندارد)</span></h3>
                                <div class="pred-field">
                                    <label for="pred-weekly-hours">ساعات مطالعه هفتگی (خارج از اپ) <span data-range-label="pred-weekly-hours" data-suffix=" ساعت"></span></label>
                                    <input type="range" id="pred-weekly-hours" aria-label="ساعات مطالعه هفتگی خارج از اپ" min="1" max="30" step="1" value="8">
                                </div>
                                <div class="pred-field">
                                    <label for="pred-confidence">اعتماد به نفس <span data-range-label="pred-confidence" data-suffix="/۵"></span></label>
                                    <input type="range" id="pred-confidence" aria-label="اعتماد به نفس" min="1" max="5" step="1" value="3">
                                </div>
                                <div class="pred-field">
                                    <label for="pred-sleep">میانگین خواب شبانه <span data-range-label="pred-sleep" data-suffix=" ساعت"></span></label>
                                    <input type="range" id="pred-sleep" aria-label="میانگین خواب شبانه" min="4" max="10" step="0.5" value="7">
                                </div>
                                <div class="pred-field">
                                    <label for="pred-prev-grade">نمره ترم قبل (از ۲۰) <span data-range-label="pred-prev-grade"></span></label>
                                    <input type="range" id="pred-prev-grade" aria-label="نمره ترم قبل از ۲۰" min="5" max="20" step="0.5" value="14">
                                </div>
                                <div class="pred-field">
                                    <label for="pred-homework">درصد انجام تکالیف <span data-range-label="pred-homework" data-suffix="٪"></span></label>
                                    <input type="range" id="pred-homework" aria-label="درصد انجام تکالیف" min="20" max="100" step="5" value="70">
                                </div>
                                <div class="pred-field">
                                    <label for="pred-anxiety">میزان استرس امتحان (۱=کم، ۵=زیاد) <span data-range-label="pred-anxiety" data-suffix="/۵"></span></label>
                                    <input type="range" id="pred-anxiety" aria-label="میزان استرس امتحان" min="1" max="5" step="1" value="3">
                                </div>
                                <div class="pred-field">
                                    <label for="pred-quality">کیفیت مطالعه (۱=ضعیف، ۵=عالی) <span data-range-label="pred-quality" data-suffix="/۵"></span></label>
                                    <input type="range" id="pred-quality" aria-label="کیفیت مطالعه" min="1" max="5" step="1" value="3">
                                </div>
                                <div class="pred-field">
                                    <label for="pred-phone">حواس‌پرتی گوشی (۱=کم، ۵=زیاد) <span data-range-label="pred-phone" data-suffix="/۵"></span></label>
                                    <input type="range" id="pred-phone" aria-label="حواس‌پرتی گوشی" min="1" max="5" step="1" value="3">
                                </div>
                                <div class="pred-field">
                                    <label for="pred-family">حمایت خانواده در درس <span data-range-label="pred-family" data-suffix="/۵"></span></label>
                                    <input type="range" id="pred-family" aria-label="حمایت خانواده در درس" min="1" max="5" step="1" value="3">
                                </div>
                                <div class="pred-field">
                                    <label for="pred-extra">ساعات فعالیت فوق‌برنامه <span data-range-label="pred-extra" data-suffix=" ساعت"></span></label>
                                    <input type="range" id="pred-extra" aria-label="ساعات فعالیت فوق‌برنامه" min="0" max="15" step="1" value="2">
                                </div>
                                <label class="pred-check">
                                    <input type="checkbox" id="pred-attends" aria-label="در کلاس‌ها حاضر می‌شوم" checked>
                                    <span>در کلاس حضور منظم دارم</span>
                                </label>
                                <label class="pred-check">
                                    <input type="checkbox" id="pred-tutor" aria-label="معلم خصوصی دارم">
                                    <span>معلم خصوصی / کلاس تقویتی دارم</span>
                                </label>
                                <button type="button" id="pred-run-btn" class="pred-run-btn">🎓 ساخت گزارش تسلط</button>
                            </div>
                            <div class="pred-card">
                                <h3>📊 شواهد عملکرد واقعی تو</h3>
                                <p style="font-size:13px;color:rgba(255,255,255,0.55);margin:0 0 14px">فقط از داده‌های واقعی: آزمون‌ها، تمرین تطبیقی (تصحیح سرور) و درس‌های مسیر یادگیری</p>
                                <div id="pred-app-metrics" class="pred-app-metrics"></div>
                                <div id="pred-results" class="pred-results-grid" hidden></div>
                            </div>
                        </div>
                    </div>
                </section>
            `
        },
        challenges: {
            headerHtml: `
                <div class="page-header-copy">
                    <span class="page-badge">رقابت</span>
                    <h1>چالش و لیدربورد</h1>
                    <p>چالش روزانه و هفتگی — امتیاز و XP پس از تأیید ادمین</p>
                    <div class="page-breadcrumbs">خانه / چالش و لیدربورد</div>
                </div>
            `,
            contentHtml: `
                <section id="challenges-section" class="page-section challenges-module">
                    <div id="challenges-guest-block" class="challenges-guest-block" hidden>
                        <h2>ورود لازم است</h2>
                        <p>برای شرکت در چالش و دیدن لیدربورد کامل باید وارد حساب شوید.</p>
                    </div>
                    <div id="challenges-content">
                        <!-- راند ۲۲: پنل ادمین چالش به «پنل مدیریت» منتقل شد -->
                        <div id="ch-social-hub" style="margin-bottom:20px"></div>
                        <div id="league-section" class="league-section"></div>
                        <div id="achievements-section"></div>
                        <div id="challenge-cards" class="challenge-cards"></div>
                        <div class="challenge-lb-block">
                            <div class="challenge-lb-head">
                                <h3>🏆 لیدربورد <span class="challenge-lb-head__sub">(همه دستگاه‌ها)</span></h3>
                                <div class="challenge-lb-head__actions">
                                    <span class="challenge-lb-meta" id="challenge-lb-meta"></span>
                                    <button type="button" id="challenge-lb-refresh" class="ch-admin__refresh" aria-label="تازه‌سازی لیدربورد" title="تازه‌سازی لیدربورد" style="min-width:44px;min-height:44px">🔄</button>
                                </div>
                            </div>
                            <div id="challenge-leaderboard-full"></div>
                        </div>
                    </div>
                </section>
            `
        },
        game: {
            /* راند ۳۴: چت‌بات «محیط کامل داخل اپ» است — هدر استاندارد صفحه با CSS
               مخفی می‌شود (body[data-active-page="game"]) و محیط چت هدر یکپارچهٔ خودش را دارد */
            headerHtml: `
                <div class="page-header-copy">
                    <span class="page-badge">هوش مصنوعی</span>
                    <h1>معلم هوشمند ریاضی</h1>
                    <p>گفتگو با معلم هوشمند — تاریخچه برای هر کاربر ذخیره می‌شود</p>
                    <div class="page-breadcrumbs">خانه / معلم هوشمند</div>
                </div>
            `,
            contentHtml: `
                <section id="game-section" class="page-section chat-module">
                    <div id="chat-guest-block" class="chat-guest-block" hidden>
                        <span class="chat-guest-block__icon">🌐</span>
                        <h2>ورود و اتصال اینترنت لازم است</h2>
                        <p>چت بات و سایر قابلیت‌های هوش مصنوعی فقط برای کاربران ثبت‌نام‌شده با اتصال اینترنت فعال است. لطفاً وارد شوید یا ثبت‌نام کنید.</p>
                    </div>
                    <div id="chat-layout" class="chat-layout" hidden>
                        <aside class="chat-sidebar">
                            <div class="chat-sidebar__head">
                                <div class="chat-sidebar__brand">
                                    <span class="chat-sidebar__orb" aria-hidden="true">🎓</span>
                                    <span class="chat-sidebar__brand-t">
                                        <b>گفتگوهای من</b>
                                        <span>معلم ریاضیِ همیشه در دسترس</span>
                                    </span>
                                </div>
                                <button type="button" id="chat-new-btn" class="chat-new-btn">
                                    <span aria-hidden="true">＋</span>
                                    <span>گفتگوی جدید</span>
                                </button>
                                <div class="chat-conv-search">
                                    <input type="text" id="chat-conv-search-input" placeholder="جست‌وجوی گفتگوها…" autocomplete="off" aria-label="جست‌وجوی گفتگوها">
                                </div>
                            </div>
                            <div id="chat-conv-list" class="chat-conv-list"></div>
                            <div class="chat-sidebar__foot">
                                <span class="chat-foot-dot" aria-hidden="true"></span>
                                <span>معلم هوشمند همیشه در دسترس — بدون سقف کندی</span>
                            </div>
                        </aside>
                        <div class="chat-main">
                            <div class="chat-main__toolbar">
                                <div class="chat-env-head">
                                    <div class="chat-env-head__brand">
                                        <span class="chat-env-head__orb" aria-hidden="true">
                                            <span class="chat-env-head__orb-core">🤖</span>
                                        </span>
                                        <span class="chat-env-head__copy">
                                            <b class="chat-env-head__title">معلم هوشمند ریاضی</b>
                                            <span class="chat-env-head__sub" id="chat-env-conv-title">گفتگوی جدید</span>
                                        </span>
                                    </div>
                                    <div class="chat-env-head__actions">
                                        <div id="chat-status-banner" class="chat-status-banner"></div>
                                        <div id="chat-usage-limits" class="chat-usage-limits"></div>
                                        <button type="button" id="chat-sidebar-toggle" class="chat-env-icon-btn" title="فهرست گفتگوها" aria-label="فهرست گفتگوها">☰</button>
                                        <button type="button" id="chat-fullscreen-btn" class="chat-env-icon-btn" aria-pressed="false" title="تمام‌صفحه" aria-label="تمام‌صفحه">⛶</button>
                                    </div>
                                </div>
                            </div>
                            <div class="chat-messages-wrap">
                                <div id="chat-empty-state" class="chat-empty-state">
                                    <div class="chat-empty-state__inner chat-hero">
                                        <div class="chat-hero__orbs" aria-hidden="true">
                                            <span class="chat-hero__orb chat-hero__orb--1">🦜</span>
                                            <span class="chat-hero__orb chat-hero__orb--2">✨</span>
                                            <span class="chat-hero__orb chat-hero__orb--3">🧮</span>
                                        </div>
                                        <h3 class="chat-hero__title">دستیار هوشمند ریاضی</h3>
                                        <p class="chat-hero__sub">یک گفتگو را انتخاب کن یا گفتگوی تازه بساز — حل تمرین و تحلیل آزمون</p>
                                        <div class="chat-hero__feats">
                                            <span class="chat-hero__feat">🧠 حل گام‌به‌گام</span>
                                            <span class="chat-hero__feat">📐 توضیح مفهوم‌ها</span>
                                            <span class="chat-hero__feat">📎 خواندن فایل</span>
                                            <span class="chat-hero__feat">📊 تحلیل نقاط ضعف</span>
                                        </div>
                                        <button type="button" class="chat-hero__cta" id="chat-hero-new">＋ شروع گفتگوی جدید</button>
                                    </div>
                                </div>
                                <div id="chat-messages" class="chat-messages"></div>
                            </div>
                            <div id="chat-composer" class="chat-composer" hidden>
                                <div class="chat-composer__row">
                                    <div id="chat-composer-avatar" class="chat-composer__avatar" aria-hidden="true"></div>
                                    <div class="chat-composer__inner">
                                        <input type="file" id="chat-attach-input" accept="image/*,.txt,.md,.csv,.json,.py,.js,.html,.css,.xml,.log" hidden>
                                        <button type="button" id="chat-attach-btn" class="chat-attach-btn" title="پیوست تصویر یا فایل" aria-label="پیوست تصویر یا فایل">📎</button>
                                        <button type="button" id="chat-image-btn" class="chat-attach-btn" title="ساخت شکل آموزشی (روزی ۵ تصویر)" aria-label="ساخت شکل آموزشی">🎨</button>
                                        <textarea id="chat-input" class="chat-input" rows="1" aria-label="پیام به دستیار ریاضی" placeholder="سوال ریاضی‌ات را بنویس یا فایل بفرست… (Enter ارسال، Shift+Enter خط جدید)"></textarea>
                                        <button type="button" id="chat-send-btn" class="chat-send-btn" aria-label="ارسال">➤</button>
                                    </div>
                                </div>
                                <div id="chat-attach-preview" class="chat-attach-preview" hidden></div>
                                <p class="chat-composer__hint">پاسخ‌ها توسط هوش مصنوعی تولید می‌شوند · 📎 تصویر یا فایل متنی بفرست</p>
                                <p id="chat-waiting-hint" class="chat-composer__waiting" hidden>⏳ تا دریافت پاسخ هوش مصنوعی نمی‌توانید پیام بفرستید.</p>
                                <p id="chat-remaining-hint" class="chat-composer__limits" hidden></p>
                            </div>
                        </div>
                    </div>
                    <p id="chat-fs-exit-hint" class="chat-fs-exit-hint" aria-hidden="true">Esc — خروج از تمام‌صفحه</p>
                </section>
            `
        },
        others: {
            headerHtml: `
                <div class="page-header-copy">
                    <span class="page-badge">دانشمندان</span>
                    <h1>دانشمندان ریاضی</h1>
                    <p>زندگی‌نامهٔ دانشمندان ریاضی و دربارهٔ سازندگان برنامه</p>
                    <div class="page-breadcrumbs">خانه / دانشمندان</div>
                </div>
            `,
            contentHtml: `
                <section id="others-section" class="page-section others-module">
                    <div id="others-hub" class="others-subview">
                        <div class="others-grid">
                            <button type="button" class="others-card" data-others-view="scientists">
                                <span class="others-card__icon">🧑‍🔬</span>
                                <span class="others-card__title">زندگی‌نامه دانشمندان</span>
                                <span class="others-card__desc">۱۵ چهرهٔ برجسته — عکس و زندگی‌نامه کامل</span>
                            </button>
                            <button type="button" class="others-card" data-others-goto="about">
                                <span class="others-card__icon">ℹ️</span>
                                <span class="others-card__title">درباره ما</span>
                                <span class="others-card__desc">تیم سازنده، نسخه اپ و تماس</span>
                            </button>
                        </div>
                    </div>
                    <div id="others-scientists" class="others-subview" hidden>
                        <div class="others-subview__toolbar">
                            <button type="button" class="others-back-btn" id="others-scientists-back">
                                <span class="others-back-btn__icon" aria-hidden="true">→</span>
                                <span>بازگشت</span>
                            </button>
                        </div>
                        <div class="scientists-hero">
                            <span class="scientists-hero__icon">🧑‍🔬</span>
                            <h2>زندگی‌نامه دانشمندان</h2>
                            <p>روی هر کارت بزنید تا عکس و زندگی‌نامهٔ کامل را ببینید.</p>
                        </div>
                        <div id="scientists-empty" class="scientists-empty" hidden>
                            <div class="scientists-empty__icon">✨</div>
                            <h3>به‌زودی پر می‌شود</h3>
                            <p>زندگی‌نامه‌ها یکی‌یکی اینجا قرار می‌گیرند. هر کارت شامل عکس و متن کامل است.</p>
                        </div>
                        <div id="scientists-grid" class="scientists-grid"></div>
                    </div>
                </section>
            `
        },
        about: {
            headerHtml: `
                <div class="page-header-copy">
                    <span class="page-badge">درباره</span>
                    <h1>درباره ما</h1>
                    <p>تیم سازنده، منابع آموزشی و نسخهٔ اپلیکیشن</p>
                    <div class="page-breadcrumbs">خانه / درباره ما</div>
                </div>
            `,
            contentHtml: `
                <section class="page-section about-module">
                    <div class="about-hero">
                        <div class="about-hero__glow" aria-hidden="true"></div>
                        <div class="about-hero__logo"><img src="/assets/img/logo.png?v=55" alt="نشان آموزشگاه ریاضی هوشمند"></div>
                        <span class="about-hero__badge">پایه‌های هفتم تا نهم · فارسی RTL</span>
                        <h2>آموزشگاه ریاضی هوشمند</h2>
                        <p>برنامهٔ وب برای یادگیری تعاملی ریاضی پایه‌های هفتم، هشتم و نهم — طراحی و توسعه توسط محمد پارسا شریفی فرد و امیررضا کلانتری آزاد.</p>
                        <div class="about-hero__stats">
                            <div class="about-stat"><span class="about-stat__val" dir="ltr">۱۵۰۰+</span><span class="about-stat__lbl">درسنامه دوئولینگویی</span></div>
                            <div class="about-stat"><span class="about-stat__val" dir="ltr">۱۰٬۰۰۰+</span><span class="about-stat__lbl">بانک سوال</span></div>
                            <div class="about-stat"><span class="about-stat__val">🤖</span><span class="about-stat__lbl">آزمون تطبیقی</span></div>
                            <div class="about-stat"><span class="about-stat__val">🔥</span><span class="about-stat__lbl">زنجیره و XP</span></div>
                        </div>
                    </div>
                    <div class="about-grid">
                    <div class="about-sources">
                        <div class="about-block-head"><span class="about-block-head__icon">📚</span><h3>منابع و مأخذ آموزشی</h3></div>
                        <p class="about-sources__intro">محتوای آموزشی این برنامه بر پایهٔ منابع معتبر زیر تدوین شده است:</p>
                        <ul class="about-sources__list">
                            <li>
                                <span class="about-sources__icon">📖</span>
                                <div>
                                    <strong>کتاب‌های درسی ریاضی پایه‌های هفتم، هشتم و نهم</strong>
                                    <span>منتشرشده توسط وزارت آموزش و پرورش جمهوری اسلامی ایران</span>
                                </div>
                            </li>
                            <li>
                                <span class="about-sources__icon">📘</span>
                                <div>
                                    <strong>کتاب‌های تکمیلی همین پایه‌ها</strong>
                                    <span>منابع تکمیلی مصوب و مورد تأیید برای تقویت مفاهیم درسی</span>
                                </div>
                            </li>
                        </ul>
                    </div>
                    <div class="about-team">
                        <article class="about-card about-card--lead">
                            <span class="about-card__badge">توسعه‌دهنده اصلی</span>
                            <div class="about-card__avatar">👨‍💻</div>
                            <h3>محمد پارسا شریفی فرد</h3>
                            <p class="about-card__role">طراحی و توسعهٔ برنامهٔ وب · ریاضی پایه‌های ۷ تا ۹</p>
                            <a class="about-card__email" href="mailto:mohammadparsasharififard@gmail.com">✉️ mohammadparsasharififard@gmail.com</a>
                        </article>
                        <article class="about-card about-card--lead">
                            <span class="about-card__badge">توسعه‌دهنده اصلی</span>
                            <div class="about-card__avatar">🧑‍💻</div>
                            <h3>امیررضا کلانتری آزاد</h3>
                            <p class="about-card__role">طراحی و توسعهٔ برنامهٔ وب · ریاضی پایه‌های ۷ تا ۹</p>
                            <a class="about-card__email" href="mailto:amirrezakalantariazad2012@gmail.com">✉️ amirrezakalantariazad2012@gmail.com</a>
                        </article>
                    </div>
                    </div>
                    <div class="about-features">
                        <div class="about-block-head"><span class="about-block-head__icon">✨</span><h3>امکانات کلیدی</h3></div>
                        <div class="about-features__grid">
                            <div class="about-feature"><span>🚀</span><strong>مسیر یادگیری</strong><p>درس‌نامه تعاملی سبک دوئولینگو، پایه ۷ تا ۹</p></div>
                            <div class="about-feature"><span>📝</span><strong>آزمون</strong><p>بانک ۱۰٬۰۰۰+ سوال + آزمون هوشمند تطبیقی</p></div>
                            <div class="about-feature"><span>🔎</span><strong>تحلیل خطا</strong><p>ریشه‌یابی کج‌فهمی و درس جبرانی</p></div>
                            <div class="about-feature"><span>🎓</span><strong>گزارش تسلط</strong><p>تخمین صادقانه با بازه اطمینان</p></div>
                            <div class="about-feature"><span>🖐️</span><strong>کاوشگری فعال</strong><p>جابه‌جایی قطعات اثبات فیثاغورس</p></div>
                            <div class="about-feature"><span>🔥</span><strong>گیمیفیکیشن</strong><p>XP، سطح، زنجیره روزانه، جواهر و جان</p></div>
                        </div>
                    </div>
                </section>
            `
        },
        help: {
            headerHtml: `
                <div class="page-header-copy">
                    <span class="page-badge">راهنما</span>
                    <h1>راهنمای کامل اپ</h1>
                    <p>توضیح همه بخش‌ها، امکانات و نکات کاربردی — برای استفادهٔ آسان‌تر</p>
                    <div class="page-breadcrumbs">خانه / راهنما</div>
                </div>
            `,
            contentHtml: `
                <section class="page-section help-module" id="help-section">
                    <div id="help-content"></div>
                </section>
            `
        },
        /* راند ۲۱ — پنل مدیریت (فقط ادمین؛ از نشست سرور چک می‌شود) */
        adminpanel: {
            headerHtml: `
                <div class="page-header-copy">
                    <span class="page-badge">مدیریت</span>
                    <h1>پنل مدیریت</h1>
                    <p>مرکز فرماندهی — کاربران، فعالیت‌ها، امنیت و تنظیمات برنامه</p>
                    <div class="page-breadcrumbs">خانه / پنل مدیریت</div>
                </div>
            `,
            contentHtml: `
                <section class="page-section admin-module">
                    <div id="admin-root"></div>
                </section>
            `
        },
        tasks: {
            headerHtml: `
                <div class="page-header-copy">
                    <span class="page-badge">مطالعه و تمرین</span>
                    <h1>تکالیف و تسک‌های معلم</h1>
                    <p>تکالیف ارسال‌شده توسط معلم را مطالعه و حل کن و XP بگیر</p>
                    <div class="page-breadcrumbs">خانه / تکالیف معلم</div>
                </div>
            `,
            contentHtml: `
                <section class="page-section tasks-module">
                    <div id="tasks-root"></div>
                </section>
            `
        },
        myplanner: {
            headerHtml: `
                <div class="page-header-copy">
                    <span class="page-badge">برنامه‌ریزی شخصی</span>
                    <h1>تسک‌های شخصی من و هوش مصنوعی</h1>
                    <p>با کمک هوش مصنوعی برای خودت تسک بساز، زمان بگذار و با پومودورو انجامش بده (جدا از تکالیف معلم)</p>
                    <div class="page-breadcrumbs">خانه / تسک‌های من و AI</div>
                </div>
            `,
            contentHtml: `
                <section class="page-section myplanner-module">
                    <div id="myplanner-root"></div>
                </section>
            `
        },
        lms: {
            headerHtml: `
                <div class="page-header-copy">
                    <span class="page-badge">مدرسهٔ آنلاین</span>
                    <h1>کلاس‌های من</h1>
                    <p>کلاس‌ها، تکلیف‌ها، اطلاعیه‌ها و گزارش پیشرفت — برای دانش‌آموز، معلم و مدیر</p>
                    <div class="page-breadcrumbs">خانه / مدرسهٔ آنلاین</div>
                </div>
            `,
            contentHtml: `
                <section class="page-section lms-module">
                    <div id="lms-root"></div>
                </section>
            `
        },
        teacherpanel: {
            headerHtml: `
                <div class="page-header-copy">
                    <span class="page-badge">آموزگار</span>
                    <h1>پنل معلم</h1>
                    <p>تعریف تکلیف و تمرین برای پایه‌های هفتم تا نهم و پیگیری پیشرفت دانش‌آموزان</p>
                    <div class="page-breadcrumbs">خانه / پنل معلم</div>
                </div>
            `,
            contentHtml: `
                <section class="page-section teacher-module">
                    <div id="teacher-root"></div>
                </section>
            `
        },
        games: {
            headerHtml: `
                <div class="page-header-copy">
                    <span class="page-badge">سرعت · رقابت · مهارت</span>
                    <h1>بازی کن و سریع شو</h1>
                    <p>۱۵ بازی سریع و رقابتی ریاضی — رکوردت را بشکن، سریع‌تر شو؛ هر امتیاز، XP واقعی دارد</p>
                    <div class="page-breadcrumbs">خانه / بازی کن و سریع شو</div>
                </div>
            `,
            contentHtml: `
                <section id="games-section" class="page-section games-module">
                    <div id="games-guest-block" class="challenges-guest-block" hidden>
                        <h2>ورود لازم است</h2>
                        <p>برای بازی و ثبت XP باید با حساب کاربری وارد شوید.</p>
                    </div>
                    <div id="games-hub-root"></div>
                </section>
            `
        },
        placeholder: {
            headerHtml: `
                <div class="page-header-copy">
                    <span class="page-badge">به‌زودی</span>
                    <h1>درحال توسعه</h1>
                    <p>این صفحه هنوز آماده نشده است.</p>
                </div>
                <div class="page-breadcrumbs">خانه / به‌زودی</div>
            `,
            contentHtml: `
                <section class="page-section placeholder">
                    <div class="placeholder-card">
                        <h2>این بخش پس از اثبات‌ها فعال خواهد شد.</h2>
                        <p>برای استفاده بهتر از اپلیکیشن، به صفحه اثبات‌ها مراجعه کنید.</p>
                    </div>
                </section>
            `
        }
    };
    return pages[page] || pages.placeholder;
}

function setActiveSidebarButton(page) {
    document.querySelectorAll('.sidebar .menu-btn').forEach(btn => {
        const targetPage = btn.getAttribute('data-page');
        if (!targetPage) return;
        btn.classList.toggle('active', targetPage === page);
    });
}

let _pageSwapToken = 0;

function animatePageSwap(page, pageData) {
    const pageHeader = document.getElementById('page-header');
    const pageContent = document.getElementById('page-content');
    if (!pageHeader || !pageContent) return;

    const myToken = ++_pageSwapToken;

    pageHeader.classList.add('fade-out');
    pageContent.classList.add('fade-out');

    window.setTimeout(() => {
        // If the user navigated to another page while the fade was running,
        // applying this stale template would corrupt the new view.
        if (myToken !== _pageSwapToken || currentPage !== page) return;

        pageHeader.innerHTML = pageData.headerHtml;
        pageContent.innerHTML = pageData.contentHtml;
        /* QA r4: صفحهٔ جدید از بالا باز شود؛ وگرنه اسکرول صفحهٔ قبلی
           می‌ماند و بخش کوتاه (مثل مدرسهٔ آنلاین) خالی دیده می‌شود */
        window.scrollTo(0, 0);
        pageHeader.classList.remove('fade-out');
        pageContent.classList.remove('fade-out');
        pageHeader.classList.add('fade-in');
        pageContent.classList.add('fade-in');

        window.setTimeout(() => {
            pageHeader.classList.remove('fade-in');
            pageContent.classList.remove('fade-in');
        }, 260);

        if (window.dispatchEvent) window.dispatchEvent(new CustomEvent('fx:page', { detail: { page } }));
        if (window.innerWidth <= 768) {
            document.querySelector('.sidebar')?.classList.add('collapsed');
        }

        if (page === 'learn' && typeof initLearnPanel === 'function') {
            const guestBlock = document.getElementById('learn-guest-block');
            if (guestBlock) guestBlock.hidden = true;
            initLearnPanel();
        }
        if (page === 'review' && typeof window.initReviewPanel === 'function') {
            window.initReviewPanel();
        }
        if (page === 'proofs') {
            if (typeof initProofsInteractions === 'function') initProofsInteractions();
            if (typeof window.mountProofsDiscovery === 'function') {
                setTimeout(() => window.mountProofsDiscovery(), 60);
            }
        }
        if (page === 'solver' && typeof initSmartSolverInteractions === 'function') {
            initSmartSolverInteractions();
        }
        if (page === 'quiz' && typeof initQuizInteractions === 'function') {
            initQuizInteractions();
        }
        if (page === 'quiz' && typeof initQuizTabs === 'function') {
            initQuizTabs();
        }
        /* راند ۵۷: تب «آزمون هوشمند» هم‌زمان با ساخت صفحه فعال شود — قبلاً تا اجرای
           تایمرِ retry، پنل «تنظیمات آزمون» (activeِ اولیهٔ HTML) دیده می‌شد */
        if (page === 'quiz' && window.QuizRedesign && typeof window.QuizRedesign.enterPage === 'function') {
            window.QuizRedesign.enterPage();
        }
        if (page === 'home') {
            if (typeof refreshUserUI === 'function') refreshUserUI();
            if (typeof window.applyHomeLocks === 'function') window.applyHomeLocks();
            /* راند ۳۹: بریفینگ روزانهٔ هوشمند در خانه */
            if (window.AIEverywhere) {
                const briefEl = document.getElementById('aie-briefing');
                const guestHome = typeof isGuestUser === 'function' && isGuestUser();
                if (briefEl && !guestHome) window.AIEverywhere.mountBriefing(briefEl);
            }
            if (typeof window.mountAnnouncementsBanner === 'function') {
                window.mountAnnouncementsBanner();
            }
            mountHomeReviewCard();
        }
        /* راند ۲۸: «سوابق» حالا تب داخل پروفایل است (انتقال داده شد) */
        if (page === 'prediction' && typeof initPredictionPanel === 'function') {
            initPredictionPanel();
        }
        if (page === 'others' && typeof initOthersPanel === 'function') {
            initOthersPanel();
        }
        if (page === 'challenges' && typeof initChallengesPanel === 'function') {
            initChallengesPanel();
            if (typeof window.mountSocialHub === 'function') {
                const socEl = document.getElementById('ch-social-hub');
                if (socEl) window.mountSocialHub(socEl);
            }
        }
        if (page === 'game' && typeof initChatbotPanel === 'function') {
            const guest = typeof isGuestUser === 'function' && isGuestUser();
            const guestBlock = document.getElementById('chat-guest-block');
            const layout = document.getElementById('chat-layout');
            if (guestBlock) guestBlock.hidden = !guest;
            if (layout) layout.hidden = guest;
            if (!guest) initChatbotPanel();
        }
        if (page === 'help' && typeof initHelpPanel === 'function') {
            initHelpPanel();
        }
        if (page === 'adminpanel' && typeof window.initAdminPanel === 'function') {
            window.initAdminPanel();
        }
        if (page === 'tasks' && typeof window.initStudentTasksPanel === 'function') {
            window.initStudentTasksPanel();
        }
        if (page === 'myplanner' && typeof window.initPersonalTasksPanel === 'function') {
            window.initPersonalTasksPanel();
        }
        if (page === 'teacherpanel' && typeof window.initTeacherPanel === 'function') {
            window.initTeacherPanel();
        }
        if (page === 'lms' && typeof window.initLmsPanel === 'function') {
            window.initLmsPanel();
        }
        if (page === 'games' && typeof window.initGamesHub === 'function') {
            const guest = typeof isGuestUser === 'function' && isGuestUser();
            const guestBlock = document.getElementById('games-guest-block');
            const hubRoot = document.getElementById('games-hub-root');
            if (guestBlock) guestBlock.hidden = !guest;
            if (hubRoot) hubRoot.hidden = guest;
            if (!guest) window.initGamesHub();
        }
        if (typeof window.applyGlobalSearchFilter === 'function') {
            window.applyGlobalSearchFilter();
        }
    }, 220);
}

let _pendingNavTarget = null;

function showSectionLoading(on) {
    let el = document.getElementById('section-loading');
    if (on) {
        if (!el) {
            el = document.createElement('div');
            el.id = 'section-loading';
            el.className = 'section-loading';
            el.setAttribute('role', 'status');
            el.textContent = 'در حال بارگذاری…';
            document.body.appendChild(el);
        }
        el.hidden = false;
    } else if (el) {
        el.hidden = true;
    }
}

/* پروفایل صفحهٔ جدا نیست؛ مودال است. لینک عمیق /profile و #/profile
   باید همان مودال را روی صفحهٔ فعلی باز کند (قبلاً به #/home می‌افتاد). */
function openProfileRoute(tab) {
    const open = () => {
        if (tab === 'history' && typeof window.openProfileHistory === 'function') {
            window.openProfileHistory();
        } else if (typeof window.openProfileModal === 'function') {
            window.openProfileModal();
        }
    };
    if (typeof window.openProfileModal === 'function') { open(); return; }
    if (window.LazySections) {
        showSectionLoading(true);
        window.LazySections.ensure('profile').then(() => { showSectionLoading(false); open(); });
    }
}
window.openProfileRoute = openProfileRoute;

/* QA راند ۴: هر ناوبری واقعی، لایه‌های شناور (درس/کاربرگ/کشوی موبایل)
   را می‌بندد تا روی صفحهٔ بعدی نمانند. */
function closeTransientOverlays() {
    try { if (window.WorksheetUI) window.WorksheetUI.close(); } catch (e) {}
    try { if (typeof window.closeLessonPlayer === 'function') window.closeLessonPlayer(); } catch (e) {}
    try { if (typeof window.closeTbReader === 'function') window.closeTbReader(); } catch (e) {}
    try { /* اگر باندل درس لود نشده بود، گرهٔ شناور دستی برداشته شود */
        document.querySelectorAll('#duo-player, #tb-reader, #duo-complete').forEach(n => n.remove());
        if (!document.querySelector('.profile-modal:not([hidden])')) document.body.style.overflow = '';
    } catch (e) {}
    try {
        document.body.classList.remove('mnav-drawer-open');
        const bd = document.getElementById('mobile-nav-backdrop');
        if (bd) { bd.setAttribute('aria-hidden', 'true'); bd.tabIndex = -1; bd.inert = true; }
        const more = document.querySelector('#mobile-nav [data-mnav-page="__more__"]');
        if (more) more.setAttribute('aria-expanded', 'false');
    } catch (e) {}
}
window.closeTransientOverlays = closeTransientOverlays;
window.addEventListener('hashchange', () => { closeTransientOverlays(); });

function navigateToPage(page, options = {}) {
    if (!page) return;

    /* نام‌های بیرونی بخش‌ها → نام داخلی */
    if (page === 'chatbot') page = 'game';
    if (page === 'settings') page = 'profile';
    /* بخش جزوات کامل حذف شده — هر ارجاع قدیمی به خانه هدایت می‌شود */
    if (page === 'notes') page = 'home';
    /* پروفایل و سوابق: مودال روی صفحهٔ فعلی + هش #/profile */
    if (page === 'profile' || page === 'history') {
        document.body.dataset.activePage = 'profile';
        if (!options.fromPop) {
            try {
                history.pushState({ mathPage: 'profile', t: Date.now() }, '', '#/profile');
            } catch (e) { /* قاب جاسازی‌شده */ }
        }
        openProfileRoute(page === 'history' ? 'history' : null);
        return;
    }
    /* رفتن به هر بخش دیگر، مودال پروفایل را می‌بندد (روی صفحه نماند) */
    if (typeof window.closeProfileModal === 'function'
            && !document.getElementById('profile-modal')?.hidden) {
        window.closeProfileModal();
    }

    /* باندل تنبل بخش: اولین ورود، کد آن بخش دانلود می‌شود؛ تا آماده‌شدن،
       صفحهٔ فعلی سر جایش می‌ماند (نه صفحهٔ خالی/نیمه‌کاره). */
    if (!options.__bundleReady && window.LazySections
            && window.LazySections.bundles[page]
            && !window.LazySections.isLoaded(page)) {
        _pendingNavTarget = page;
        showSectionLoading(true);
        window.LazySections.ensure(page).then(() => {
            showSectionLoading(false);
            if (_pendingNavTarget !== page) return; /* کاربر جای دیگری رفت */
            _pendingNavTarget = null;
            navigateToPage(page, Object.assign({}, options, { __bundleReady: true }));
        });
        return;
    }
    _pendingNavTarget = null;

    const guestOnlyLocked = ['history', 'prediction', 'game', 'challenges', 'games', 'adminpanel', 'tasks', 'teacherpanel', 'review', 'lms'];
    if (
        guestOnlyLocked.includes(page)
        && typeof isGuestUser === 'function'
        && isGuestUser()
        && !options.force
    ) {
        const msg = page === 'game'
            ? 'برای چت بات و هوش مصنوعی باید با حساب کاربری وارد شوید و اتصال اینترنت داشته باشید.'
            : 'برای دسترسی به این بخش باید با حساب کاربری وارد شوید.';
        if (typeof showAppAlert === 'function') showAppAlert(msg, 'دسترسی محدود', 'warning');
        return;
    }

    if (page === currentPage && !options.force) return;

    if (currentPage === 'quiz' && typeof window.persistQuizSetupState === 'function') {
        window.persistQuizSetupState();
    }
    /* راند ۴۹: خروج از صفحهٔ آزمون در وسط آزمون → بستن خودکار آزمون روی سرور
       (وگرنه آزمون زومبی می‌ماند و گیت ضدتقلب AI کاربر را برای همیشه قفل می‌کند) */
    if (currentPage === 'quiz' && page !== 'quiz'
        && window.QuizRedesign
        && QuizRedesign.state.examId
        && !QuizRedesign.state.result
        && typeof QuizRedesign.autoExitIfLeavingQuiz === 'function'
        && !window.__quizLeaving) {
        window.__quizLeaving = true;
        QuizRedesign.autoExitIfLeavingQuiz().finally(() => { window.__quizLeaving = false; });
    }
    if (currentPage === 'game' && typeof window.exitChatFullscreen === 'function') {
        window.exitChatFullscreen();
    }
    /* راند ۲۲: خروج از صفحه — توقف پولینگ پنل چالش و بازی فعال */
    if (typeof window.__challengeAdminUnmount === 'function') {
        try { window.__challengeAdminUnmount(); } catch (_) {}
    }
    if (typeof window.__activeGameUnmount === 'function') {
        try { window.__activeGameUnmount(); } catch (_) {}
    }
    if (currentPage === 'game' && typeof window.stopChatStatusPolling === 'function') {
        window.stopChatStatusPolling();
    }

    closeTransientOverlays();
    currentPage = page;
    document.body.dataset.activePage = page;  // 2.10: mascot auto-hides on dense pages
    if (page === 'quiz' && typeof window.hideExamLockNotice === 'function') {
        window.hideExamLockNotice();
    }
    if (typeof patchUserState === 'function') {
        patchUserState({ currentPage: page });
    }
    setActiveSidebarButton(page);
    animatePageSwap(page, getPageTemplate(page));
    syncHistory(options);
}

/* ═══ راند ۴۸: دکمهٔ Back گوشی/مرورگر → پنل قبلی ═══
 * قبلاً برنامه هیچ چیزی در history ثبت نمی‌کرد، پس Back از هر پنلی به
 * صفحهٔ ورود می‌پرید. حالا هر جابه‌جایی بین پنل‌ها یک entry می‌نویسد
 * (#/quiz) و popstate پنل قبلی را باز می‌کند؛ Back روی آخرین entry
 * کاربر را در برنامه نگه می‌دارد. */
const SPA_PATH_ALIASES = {
    chatbot: 'game',
    admin: 'adminpanel',
    teacher: 'teacherpanel',
    settings: 'profile',
};
/* نام بیرونی هر صفحه در هش: چت‌بات #/chatbot است نه #/game */
const SPA_PAGE_HASH = { game: 'chatbot' };
function pageHash(page) { return '#/' + (SPA_PAGE_HASH[page] || page); }
const SPA_KNOWN_PAGES = new Set([
    'home', 'learn', 'review', 'mathlab', 'quiz', 'proofs', 'solver', 'prediction',
    'others', 'challenges', 'games', 'game', 'about', 'help',
    'adminpanel', 'tasks', 'myplanner', 'teacherpanel', 'olympiad', 'profile', 'lms',
]);
function resolveInitialRoute() {
    const hm = (location.hash || '').match(/^#\/([a-z0-9_-]+)/i);
    if (hm) {
        const hp = SPA_PATH_ALIASES[hm[1].toLowerCase()] || hm[1].toLowerCase();
        if (SPA_KNOWN_PAGES.has(hp)) return hp;
    }
    const seg = (location.pathname || '').replace(/^\/+|\/+$/g, '').split('/')[0].toLowerCase();
    if (!seg || seg === 'dashboard' || seg === 'index.html') return null;
    const pp = SPA_PATH_ALIASES[seg] || seg;
    return SPA_KNOWN_PAGES.has(pp) ? pp : null;
}
window.resolveInitialRoute = resolveInitialRoute;

var __suppressNextPop = false;
function currentHistoryPage() {
    return resolveInitialRoute();
}
function syncHistory(options) {
    if (options && options.fromPop) return;
    try {
        if (currentHistoryPage() !== currentPage) {
            history.pushState({ mathPage: currentPage, t: Date.now() }, '', pageHash(currentPage));
        } else {
            history.replaceState({ mathPage: currentPage, t: Date.now() }, '', pageHash(currentPage));
        }
    } catch (e) { /* قاب جاسازی‌شده (pywebview و …) ممکن است history نداشته باشد */ }
}
function onPopState(ev) {
    const target = (ev && ev.state && ev.state.mathPage) || currentHistoryPage() || 'home';
    if (target === 'profile') { document.body.dataset.activePage = 'profile'; openProfileRoute(null); return; }
    if (typeof window.closeProfileModal === 'function'
            && !document.getElementById('profile-modal')?.hidden) {
        window.closeProfileModal();
    }
    if (target === currentPage) {
        closeTransientOverlays();
        // state نیست و هش همین پنل است → Back نهایی؛ یک entry نگه‌دارنده اضافه می‌کنیم
        // تا دفعهٔ بعد Back دوباره داخل برنامه بماند.
        try {
            __suppressNextPop = true;
            history.pushState({ mathPage: currentPage, t: Date.now() }, '', pageHash(currentPage));
            setTimeout(() => { __suppressNextPop = false; }, 250);
        } catch (e) {}
        return;
    }
    if (typeof navigateToPage === 'function') {
        navigateToPage(target, { force: true, fromPop: true });
    }
}

function initHistoryNavigation(initialRoute) {
    window.addEventListener('popstate', function (ev) {
        if (__suppressNextPop) { __suppressNextPop = false; return; }
        onPopState(ev);
    });
    /* ورود اولیه: اگر مسیر مستقیم (/proofs, /learn, ...) یا هش پنل داشت، همان پنل باز شود */
    const initial = initialRoute || currentHistoryPage();
    if (initial === 'profile') {
        document.body.dataset.activePage = 'profile';
        /* /profile یا #/profile: خانه زیر مودال می‌ماند، هش همان #/profile */
        try { history.replaceState({ mathPage: 'profile', t: Date.now() }, '', '#/profile'); } catch (e) {}
        return;
    }
    if (initial && initial !== currentPage) {
        const guestOnlyLocked = ['game', 'challenges', 'games', 'adminpanel', 'tasks', 'teacherpanel', 'prediction', 'history', 'review', 'lms'];
        if (!guestOnlyLocked.includes(initial) || (typeof isGuestUser === 'function' && !isGuestUser())) {
            try { navigateToPage(initial, { force: true }); } catch (e) {}
        } else {
            syncHistory({});
        }
    } else {
        syncHistory({});
    }
}

function initSidebarNavigation() {
    window.navigateToPage = navigateToPage;
    const buttons = document.querySelectorAll('.sidebar .menu-btn:not(.logout-btn):not(.theme-toggle-btn)');
    buttons.forEach(btn => {
        btn.addEventListener('click', () => {
            const page = btn.dataset.page;
            navigateToPage(page);
        });
    });
}
window.navigateToPage = navigateToPage;

/* همگام‌سازی هش با مودال پروفایل: بازشدن از سایدبار → #/profile،
   بستن → برگشت به هش صفحهٔ فعلی (Back مرورگر هم مودال را می‌بندد). */
window.addEventListener('profile:opened', () => {
    document.body.dataset.activePage = 'profile';
    if (currentHistoryPage() !== 'profile') {
        try { history.pushState({ mathPage: 'profile', t: Date.now() }, '', '#/profile'); } catch (e) {}
    }
});
window.addEventListener('profile:closed', () => {
    document.body.dataset.activePage = currentPage || 'home';
    if (currentHistoryPage() === 'profile') {
        try {
            history.replaceState({ mathPage: currentPage, t: Date.now() }, '', pageHash(currentPage));
        } catch (e) {}
    }
});

// initProofsInteractions is defined in proofs_enhanced.js

function sieveOfEratosthenes(limit) {
    const isPrime = Array(limit + 1).fill(true);
    isPrime[0] = false;
    isPrime[1] = false;
    for (let i = 2; i <= Math.sqrt(limit); i += 1) {
        if (isPrime[i]) {
            for (let j = i * i; j <= limit; j += i) {
                isPrime[j] = false;
            }
        }
    }
    return isPrime.reduce((acc, value, index) => {
        if (value) acc.push(index);
        return acc;
    }, []);
}

// Initialize event listeners when DOM is ready
document.addEventListener('DOMContentLoaded', async () => {
    document.addEventListener('keydown', handleEscapeKey);
    const initialRoute = resolveInitialRoute();

    if (typeof initUserSession === 'function') {
        await initUserSession();
    }

    initSidebarState();
    updateFullscreenButtonState();
    document.addEventListener('fullscreenchange', updateFullscreenButtonState);
    initSidebarNavigation();
    initHistoryNavigation(initialRoute);
    if (typeof initLeaderboardSidebar === 'function') initLeaderboardSidebar();
    initHomeChapterInteractions();
    if (typeof initProfileInteractions === 'function') initProfileInteractions();

    if (initialRoute === 'profile') {
        openProfileRoute(null);
    }
    const savedPage = (typeof getUserAppState === 'function' && getUserAppState().currentPage) || 'home';
    /* راند ۵۴: مسیر اولیه را initHistoryNavigation باز می‌کند؛ ناوبری دوم
       اینجا با باندل تنبل race می‌ساخت و صفحهٔ مستقیم خالی می‌ماند. */
    const targetPage = (!initialRoute && savedPage && savedPage !== 'home' && savedPage !== 'profile')
        ? savedPage : null;
    if (targetPage && targetPage !== currentPage) {
        const guestOnlyLocked = ['game', 'challenges', 'games', 'adminpanel', 'tasks', 'teacherpanel', 'prediction', 'history', 'review', 'lms'];
        if (!guestOnlyLocked.includes(targetPage) || (typeof isGuestUser === 'function' && !isGuestUser())) {
            currentPage = '';
            navigateToPage(targetPage, { force: true });
        }
    } else if ((!initialRoute || initialRoute === 'profile') && currentPage === 'home') {
        if (typeof refreshUserUI === 'function') refreshUserUI();
        if (typeof window.applyHomeLocks === 'function') window.applyHomeLocks();
        /* راند ۳۹: بریفینگ خانه در اولین بارگذاری — بعد از آماده‌شدن نشست */
        setTimeout(() => {
            const briefEl = document.getElementById('aie-briefing');
            const guestFirst = typeof isGuestUser === 'function' && isGuestUser();
            if (briefEl && !guestFirst && window.AIEverywhere) {
                window.AIEverywhere.mountBriefing(briefEl);
            }
            if (typeof window.mountAnnouncementsBanner === 'function') {
                window.mountAnnouncementsBanner();
            }
        }, 900);
    }
});

// ====================================
// Quiz Navigation
// ====================================

function openQuiz(){
    window.location.href = "quiz.html";
}
