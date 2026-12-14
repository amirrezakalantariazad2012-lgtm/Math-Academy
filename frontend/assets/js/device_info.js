/** Collect client + desktop device metadata (no permission dialogs). */
const DEVICE_ID_KEY = 'math_app_device_id';

function getDeviceId() {
    try {
        let id = localStorage.getItem(DEVICE_ID_KEY);
        if (!id) {
            id = typeof crypto !== 'undefined' && crypto.randomUUID
                ? `d-${crypto.randomUUID()}`
                : `d-${Date.now()}-${Math.random().toString(36).slice(2)}`;
            localStorage.setItem(DEVICE_ID_KEY, id);
        }
        return id;
    } catch {
        return `d-fallback-${navigator.userAgent.length}`;
    }
}

async function collectDeviceInfo() {
    const nav = navigator;
    const scr = window.screen || {};
    const conn = nav.connection || nav.mozConnection || nav.webkitConnection;

    const info = {
        device_id: getDeviceId(),
        user_agent: nav.userAgent || '',
        platform: nav.platform || '',
        vendor: nav.vendor || '',
        language: nav.language || '',
        languages: Array.isArray(nav.languages) ? nav.languages.join(', ') : '',
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || '',
        screen: `${scr.width || 0}x${scr.height || 0}`,
        window_size: `${window.innerWidth || 0}x${window.innerHeight || 0}`,
        color_depth: scr.colorDepth || '',
        pixel_ratio: window.devicePixelRatio || 1,
        cpu_cores: nav.hardwareConcurrency || '',
        device_memory: nav.deviceMemory || '',
        max_touch_points: nav.maxTouchPoints || 0,
        online: nav.onLine ? 'بله' : 'خیر',
        connection_type: conn ? (conn.effectiveType || conn.type || '') : '',
        cookie_enabled: nav.cookieEnabled ? 'بله' : 'خیر',
        public_ip: '—',
    };

    if (nav.userAgentData) {
        try {
            const hints = await nav.userAgentData.getHighEntropyValues([
                'platform', 'platformVersion', 'architecture', 'model', 'uaFullVersion',
            ]);
            info.platform = hints.platform || info.platform;
            info.os_version = hints.platformVersion || info.os_version;
            info.architecture = hints.architecture || '';
            info.device_extra = { ua_hints: hints };
        } catch (_) { /* optional */ }
    }

    try {
        if (window.pywebview?.api?.get_device_info) {
            const native = await window.pywebview.api.get_device_info();
            if (native && typeof native === 'object') Object.assign(info, native);
        }
    } catch (e) {
        console.warn('native device info unavailable', e);
    }

    try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 2500);
        const res = await fetch('https://api.ipify.org?format=json', { signal: ctrl.signal });
        clearTimeout(timer);
        const data = await res.json();
        if (data?.ip) info.public_ip = data.ip;
    } catch (_) { /* optional */ }

    return info;
}

window.getDeviceId = getDeviceId;
window.collectDeviceInfo = collectDeviceInfo;

/**
 * نسخهٔ ایمن: جمع‌آوری مشخصات دستگاه هرگز نباید ثبت‌نام/ورود را معطل کند —
 * اگر metadata اختیاری بیش از ۳ ثانیه طول بکشد، با یک آبجکت خالی ادامه بده.
 */
async function collectDeviceInfoSafe() {
    try {
        return await Promise.race([
            collectDeviceInfo(),
            new Promise(resolve => setTimeout(() => resolve({ device_id: getDeviceId() }), 3000)),
        ]);
    } catch (_) {
        return { device_id: getDeviceId() };
    }
}
window.collectDeviceInfoSafe = collectDeviceInfoSafe;
