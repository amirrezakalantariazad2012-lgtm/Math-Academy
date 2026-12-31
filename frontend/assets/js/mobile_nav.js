/* Mobile navigation for the math app (viewports ≤ 720px).
   - injects a fixed bottom tab bar #mobile-nav (4 pages + «بیشتر»)
   - turns the existing sidebar into a slide-in drawer with a backdrop
     (state = body class `mnav-drawer-open`; the desktop `.collapsed` state is left alone)
   - groups the existing menu buttons under small headings (DOM nodes are moved, never cloned)
   Load after app.js. Desktop (≥ 721px) is not touched. */
(function () {
    'use strict';

    const MOBILE_QUERY = '(max-width: 720px)';
    const MAIN_TABS = ['home', 'learn', 'quiz', 'games'];
    const MORE = '__more__';
    const TABS = [
        { page: 'home', label: 'خانه', icon: '🏠' },
        { page: 'learn', label: 'مسیر یادگیری', icon: '🚀' },
        { page: 'quiz', label: 'آزمون', icon: '📝' },
        { page: 'games', label: 'بازی‌ها', icon: '🎮' },
        { page: MORE, label: 'بیشتر', icon: '☰' },
    ];
    const GROUPS = [
        { title: 'یادگیری', pages: ['learn', 'review', 'tasks', 'myplanner'] },
        { title: 'تمرین و سنجش', pages: ['quiz', 'proofs', 'prediction', 'challenges', 'olympiad'] },
        { title: 'ابزار و بازی', pages: ['solver', 'mathlab', 'games', 'game'] },
        { title: 'بیشتر', pages: ['others', 'help', 'about'] },
        { title: 'مدیریت', pages: ['teacherpanel', 'adminpanel'], auto: true },
    ];
    /* راند ۴۵: صفحات «شکلی» = دکمهٔ سایدبار data-page دارد ولی صفحهٔ واقعی با id دیگری
       رندر می‌شود (مثل olympiad). برای sync فقط همین صفحات کافی‌اند؛ دکمهٔ olympiad
       دیرتر تزریق می‌شود، پس با sweep دوباره گروه‌بندی می‌شود. */
    const VIRTUAL_PAGES = ['olympiad'];

    const mq = window.matchMedia(MOBILE_QUERY);
    let nav = null;
    let backdrop = null;
    let grouped = false;

    const isMobile = () => mq.matches;
    const isDrawerOpen = () => document.body.classList.contains('mnav-drawer-open');

    function make(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text != null) node.textContent = text;
        return node;
    }

    /* ── current page ──────────────────────────────────────────────── */
    function currentPage() {
        const active = document.querySelector('.sidebar .menu-btn.active[data-page]');
        if (active) return active.getAttribute('data-page');
        return document.body.dataset.activePage || 'home';
    }

    function sync() {
        wrapNavigate();
        if (!nav) return;
        const page = currentPage();
        nav.querySelectorAll('[data-mnav-page]').forEach((tab) => {
            const target = tab.getAttribute('data-mnav-page');
            const selected = target === MORE ? !MAIN_TABS.includes(page) : target === page;
            tab.setAttribute('aria-selected', selected ? 'true' : 'false');
            if (target === MORE) tab.setAttribute('aria-expanded', isDrawerOpen() ? 'true' : 'false');
        });
    }

    /* ── patch navigateToPage (also when it is (re)defined later) ──── */
    function wrapNavigate() {
        const current = window.navigateToPage;
        if (typeof current !== 'function' || current.__mnavWrapped) return;
        const original = current;
        const wrapped = function () {
            const result = original.apply(this, arguments);
            try { sync(); } catch (error) { /* never break navigation */ }
            return result;
        };
        wrapped.__mnavWrapped = true;
        window.navigateToPage = wrapped;
    }

    /* ── bottom tab bar ────────────────────────────────────────────── */
    function buildNav() {
        if (nav || !document.body) return;
        nav = make('nav', '');
        nav.id = 'mobile-nav';
        nav.setAttribute('role', 'tablist');
        nav.setAttribute('aria-label', 'ناوبری موبایل');
        TABS.forEach((tab) => {
            const btn = make('button', 'mnav-tab');
            btn.type = 'button';
            btn.setAttribute('role', 'tab');
            btn.setAttribute('data-mnav-page', tab.page);
            btn.setAttribute('aria-selected', 'false');
            const icon = make('span', 'mnav-tab__icon', tab.icon);
            icon.setAttribute('aria-hidden', 'true');
            btn.appendChild(icon);
            btn.appendChild(make('span', 'mnav-tab__label', tab.label));
            btn.addEventListener('click', () => {
                if (tab.page === MORE) {
                    setDrawer(!isDrawerOpen());
                    return;
                }
                setDrawer(false);
                if (typeof window.navigateToPage === 'function') window.navigateToPage(tab.page);
            });
            nav.appendChild(btn);
        });
        document.body.appendChild(nav);

        backdrop = make('button', '');
        backdrop.id = 'mobile-nav-backdrop';
        backdrop.type = 'button';
        backdrop.setAttribute('aria-label', 'بستن منو');
        backdrop.setAttribute('aria-hidden', 'true');
        backdrop.tabIndex = -1; /* بسته: خارج از ترتیب تب (QA P2-7) */
        backdrop.inert = true;
        backdrop.addEventListener('click', () => setDrawer(false));
        document.body.appendChild(backdrop);
    }

    /* ── sidebar drawer ────────────────────────────────────────────── */
    function setDrawer(open) {
        if (!isMobile()) open = false;
        document.body.classList.toggle('mnav-drawer-open', open);
        if (backdrop) {
            backdrop.setAttribute('aria-hidden', open ? 'false' : 'true');
            backdrop.tabIndex = open ? 0 : -1;
            backdrop.inert = !open;
        }
        if (open) {
            groupSidebar();
            ensureFoot(document.querySelector('.sidebar'));   // راند ۴۸: مستقل از قفل grouped
        }
        if (nav) {
            const more = nav.querySelector(`[data-mnav-page="${MORE}"]`);
            if (more) more.setAttribute('aria-expanded', open ? 'true' : 'false');
        }
        if (open) {
            window.dispatchEvent(new CustomEvent('mnav:drawer', { detail: { open: true } }));
        }
    }

    function groupSidebar() {
        const sidebar = document.querySelector('.sidebar');
        if (!sidebar || grouped) return;
        const host = sidebar.querySelector('.menu-btn[data-page]')?.parentElement;
        if (!host) return;
        grouped = true; // اول قفل، وگرنه sweep بازگشتی دوباره وارد می‌شود
        /* راند ۴۷: گروه‌ها در خود HTML هستند (.menu-group + menu_groups.js)؛
           اینجا فقط دکمهٔ بستن اضافه می‌شود و sweep گروه‌ها به menu_groups می‌رود. */
        if (sidebar.querySelector('.menu-group')) {
            if (window.MenuGroups && typeof window.MenuGroups.sweep === 'function') {
                try { window.MenuGroups.sweep(); } catch (e) { /* best-effort */ }
            }
        } else GROUPS.forEach((group) => {
            const buttons = group.pages
                .map((page) => sidebar.querySelector(`.menu-btn[data-page="${page}"]`))
                .filter(Boolean);
            if (!buttons.length) return;
            const box = make('div', 'mnav-group' + (group.auto ? ' mnav-group--auto' : ''));
            box.appendChild(make('div', 'mnav-group-title', group.title));
            buttons[0].parentNode.insertBefore(box, buttons[0]);
            buttons.forEach((btn) => box.appendChild(btn)); // moving nodes keeps their listeners
        });
        if (!sidebar.querySelector('.mnav-drawer-close')) {
            const close = make('button', 'mnav-drawer-close', '✕ بستن');
            close.type = 'button';
            close.addEventListener('click', () => setDrawer(false));
            host.insertBefore(close, host.firstChild);
        }
        ensureFoot(sidebar);
    }

    /* راند ۴۸: پانوشت جمع‌وجور کشو — «نسخه وب» و «خروج» کنار هم در یک ردیف؛
       پروفایل و لیدربورد بالای آن می‌مانند. */
    function ensureFoot(sidebar) {
        if (!sidebar) return;
        const web = sidebar.querySelector('.web-open-btn');
        const out = sidebar.querySelector('.logout-btn');
        if (!web || !out) return;
        let foot = sidebar.querySelector('.mnav-foot');
        if (!foot) {
            foot = document.createElement('div');
            foot.className = 'mnav-foot';
            // دکمه‌ها الان داخل .sidebar-scroll هستند؛ foot را هم همان‌جا، کنارشان بگذار
            const anchor = out.parentElement || sidebar;
            anchor.insertBefore(foot, out);
        }
        if (web.parentElement !== foot) foot.appendChild(web);   // جابه‌جایی گره = زنده‌ماندن listener
        if (out.parentElement !== foot) foot.appendChild(out);
    }

    /* راند ۴۵: sweep برای دکمه‌های دیرتزریق (مثل olympad) — هر بار همهٔ صفحات
       معرفی‌شده در GROUPS را دوباره در باکس گروه خودشان می‌گذارد، بدون بازسازی. */
    function sweepLateButtons() {
        const sidebar = document.querySelector('.sidebar');
        if (!sidebar || !grouped) return;
        if (sidebar.querySelector('.menu-group')) {
            // راند ۴۷: ساختار گروه‌های HTML — جابه‌جایی دیرتزریق‌ها را menu_groups انجام می‌دهد
            if (window.MenuGroups && typeof window.MenuGroups.sweep === 'function') window.MenuGroups.sweep();
            ensureFoot(sidebar);
            return;
        }
        GROUPS.forEach((group) => {
            let hostBox = null;
            Array.from(sidebar.querySelectorAll('.mnav-group')).some((g) => {
                if (g.querySelector('.mnav-group-title')?.textContent === group.title) { hostBox = g; return true; }
                return false;
            });
            ensureFoot(sidebar);
            if (!hostBox) return;
            group.pages.forEach((page) => {
                const btn = sidebar.querySelector(`.menu-btn[data-page="${page}"]`);
                if (!btn || btn.parentElement === hostBox) return; // listenerها می‌مانَد، فقط جابه‌جا
                hostBox.appendChild(btn);
            });
        });
    }

    /* ── generic 2-column / auto-fill grids → one column ──────────── */
    function collapseAutoGrids() {
        const selectors = [];
        Array.from(document.styleSheets).forEach((sheet) => {
            let rules;
            try { rules = sheet.cssRules; } catch (error) { return; } // cross-origin sheet
            if (!rules) return;
            Array.from(rules).forEach((rule) => {
                if (!(rule instanceof CSSStyleRule)) return;
                const columns = rule.style.gridTemplateColumns || '';
                if (!/repeat\(\s*(auto-(fill|fit)|2\s*,)/.test(columns)) return;
                const selector = rule.selectorText;
                if (!selector || /::|:(hover|focus|active)/.test(selector)) return;
                selectors.push(selector);
            });
        });
        if (!selectors.length) return;
        const style = document.createElement('style');
        style.id = 'mnav-grid-rules';
        style.textContent = `@media ${MOBILE_QUERY}{${selectors.join(',\n')}{grid-template-columns:1fr !important;}}`;
        document.head.appendChild(style);
    }

    /* ── observers ─────────────────────────────────────────────────── */
    function observe() {
        const sidebar = document.querySelector('.sidebar');
        if (sidebar) {
            const menuObserver = new MutationObserver(sync);
            sidebar.querySelectorAll('.menu-btn[data-page]').forEach((btn) => {
                menuObserver.observe(btn, { attributes: true, attributeFilter: ['class', 'hidden'] });
            });
        }
        const pageObserver = new MutationObserver(sync);
        pageObserver.observe(document.body, { attributes: true, attributeFilter: ['data-active-page'] });
        const content = document.getElementById('page-content');
        if (content) pageObserver.observe(content, { attributes: true, attributeFilter: ['class', 'style'] });
        window.addEventListener('fx:page', sync);
        window.addEventListener('pageshow', sync);
    }

    function wireToggle() {
        const toggle = document.getElementById('sidebar-toggle');
        if (!toggle || toggle.dataset.mnavWired === '1') return;
        toggle.dataset.mnavWired = '1';
        toggle.onclick = null; // drop the inline toggleSidebar() handler
        toggle.addEventListener('click', () => {
            if (isMobile()) setDrawer(!isDrawerOpen());
            else if (typeof window.toggleSidebar === 'function') window.toggleSidebar();
        });
    }

    function init() {
        try {
            buildNav();
            collapseAutoGrids();
            wireToggle();
            observe();
            wrapNavigate();

            // a menu button closes the drawer; navigation itself is handled by app.js
            document.addEventListener('click', (event) => {
                if (!isDrawerOpen()) return;
                if (event.target.closest('.sidebar .menu-btn[data-page]')) setDrawer(false);
            });
            document.addEventListener('keydown', (event) => {
                if (event.key === 'Escape' && isDrawerOpen()) setDrawer(false);
            });
            if (typeof mq.addEventListener === 'function') {
                mq.addEventListener('change', () => {
                    setDrawer(false);
                    if (isMobile()) { try { groupSidebar(); sweepLateButtons(); } catch (e) { /* best-effort */ } }
                    sync();
                });
            }
            if (isMobile()) {
                groupSidebar();
                ensureFoot(document.querySelector('.sidebar'));
            }
            sync();
            /* راند ۴۵: دکمه‌های دیرتزریق (olympiad و ...) را دوباره گروه‌بندی کن */
            if ('MutationObserver' in window) {
                new MutationObserver(() => { try { sweepLateButtons(); } catch (e) { /* best-effort */ } })
                    .observe(document.body, { childList: true, subtree: true });
            }
        } catch (error) {
            /* the app must keep working without the mobile layer */
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
