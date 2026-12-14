/* =====================================================================
   ui_fix.js — راند ۵۸: رفع باگ چیدمان سایدبار
   باید در dashboard.html با «defer» بعد از بقیهٔ اسکریپت‌ها لود شود.
   ===================================================================== */
(function () {
    'use strict';

    /* app.js هنگام رفتن به صفحهٔ دیگر در عرض ≤768px کلاس collapsed را به سایدبار
       می‌افزاید، ولی وقتی پنجره دوباره بزرگ شود (چرخاندن تبلت، بزرگ‌کردن پنجره)
       آن را برنمی‌دارد؛ نتیجه: سایدبار روی دسکتاپ پنهان می‌ماند و «☰ منو»
       کلاس را برمی‌گرداند و حالت ذخیره‌شدهٔ کاربر را برعکس می‌کند.
       اینجا فقط وقتی کاربر خودش سایدبار را جمع نکرده باشد کلاس را برمی‌داریم. */
    var WIDE = window.matchMedia('(min-width: 769px)');

    function userCollapsedSidebar() {
        try {
            if (typeof userAppState !== 'undefined' && userAppState && userAppState.sidebarCollapsed === true) return true;
        } catch (e) { /* userAppState هنوز لود نشده */ }
        try {
            return localStorage.getItem('sidebar-collapsed') === 'true';
        } catch (e) {
            return false;
        }
    }

    function restoreSidebar() {
        if (!WIDE.matches) return;
        var sidebar = document.querySelector('.sidebar');
        if (!sidebar || !sidebar.classList.contains('collapsed')) return;
        if (!userCollapsedSidebar()) sidebar.classList.remove('collapsed');
    }

    if (typeof WIDE.addEventListener === 'function') WIDE.addEventListener('change', restoreSidebar);
    else if (typeof WIDE.addListener === 'function') WIDE.addListener(restoreSidebar); // سافاری قدیمی
})();
