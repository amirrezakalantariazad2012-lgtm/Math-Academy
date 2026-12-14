/**
 * Theme toggle — پیش‌فرض: پالت #29 (روشن) | تم تیره: پالت سبز-آبی
 * پنل ورود (auth) این اسکریپت را لود نمی‌کند.
 */
(function initTheme() {
    const STORAGE_KEY = 'math-app-theme';
    const html = document.documentElement;

    function applyTheme(theme) {
        const isDark = theme === 'dark';
        if (isDark) {
            html.setAttribute('data-theme', 'dark');
        } else {
            html.setAttribute('data-theme', 'light');
        }
        localStorage.setItem(STORAGE_KEY, isDark ? 'dark' : 'light');

        const btn = document.getElementById('theme-toggle');
        if (btn) {
            btn.textContent = isDark ? '☀️ تم روشن' : '🌙 تم تیره';
            btn.classList.toggle('theme-toggle-btn--active', isDark);
            btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
        }

        window.dispatchEvent(new CustomEvent('themechange', { detail: { theme: isDark ? 'dark' : 'light' } }));
    }

    function toggleTheme() {
        const current = html.getAttribute('data-theme');
        applyTheme(current === 'dark' ? 'light' : 'dark');
    }

    function bind() {
        const btn = document.getElementById('theme-toggle');
        if (btn && !btn.dataset.bound) {
            btn.dataset.bound = '1';
            btn.addEventListener('click', toggleTheme);
        }
        const saved = localStorage.getItem(STORAGE_KEY) || 'light';
        applyTheme(saved === 'dark' ? 'dark' : 'light');
    }

    window.toggleAppTheme = toggleTheme;
    window.getAppTheme = () => (html.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bind);
    } else {
        bind();
    }
})();
