/**
 * Allow OS keyboard layout shortcuts (Alt+Shift, Ctrl+Shift) inside the app.
 */
(function () {
    'use strict';

    function isKeyboardLayoutShortcut(event) {
        if (!event) return false;
        if (event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey) return true;
        if (event.ctrlKey && event.shiftKey && (event.key === 'Alt' || event.code === 'AltLeft' || event.code === 'AltRight')) {
            return true;
        }
        return false;
    }

    function shouldIgnoreAppShortcut(event) {
        return isKeyboardLayoutShortcut(event);
    }

    window.isKeyboardLayoutShortcut = isKeyboardLayoutShortcut;
    window.shouldIgnoreAppShortcut = shouldIgnoreAppShortcut;
})();
