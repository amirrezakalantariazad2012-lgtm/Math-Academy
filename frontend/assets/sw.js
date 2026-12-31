/* SERVICE WORKER — آموزشگاه ریاضی هوشمند
 *
 * Served at  /sw.js  with scope "/"  (the backend sends `Service-Worker-Allowed: /`;
 * the file itself lives in frontend/assets/sw.js because only /assets is static).
 *
 * Strategy
 *   - Navigations (HTML pages):  network-first → cached app shell → inline offline page.
 *   - Same-origin GET /assets/*:  cache-first for versioned (?v=) and vendor/font/
 *     image assets (immutable by convention — a deploy changes the URL), and
 *     stale-while-revalidate for the rest. Revalidating every asset on every
 *     load re-downloaded megabytes in the background for no benefit.
 *   - /api/*:                     NEVER cached, never intercepted (always the network).
 *   - POST/PUT/DELETE and cross-origin requests: never intercepted.
 *
 * Deploys: bump VERSION when you ship. The old cache is deleted on `activate`.
 * A new worker stays in the "waiting" state until the page posts
 * {type: 'SKIP_WAITING'} (notifications.js does this automatically).
 */
'use strict';

const VERSION = 'v2';
const PREFIX = 'math-app-';
const SHELL_CACHE = `${PREFIX}shell-${VERSION}`;
const ASSET_CACHE = `${PREFIX}assets-${VERSION}`;
const CURRENT_CACHES = [SHELL_CACHE, ASSET_CACHE];

// The dashboard shell. Only a real, non-redirected HTML answer is stored under this key,
// so an anonymous visitor (redirect to the login page) never poisons the shell.
const SHELL_KEY = '/dashboard';
const PRECACHE = [
    SHELL_KEY,
    '/manifest.webmanifest',
    '/assets/icons/icon-192.png',
    '/assets/icons/icon-512.png',
];
const NAV_TIMEOUT_MS = 8000;

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(SHELL_CACHE);
        // One-by-one with try/catch: a single failing URL must not abort the whole install.
        await Promise.all(PRECACHE.map(async (url) => {
            try {
                const response = await fetch(new Request(url, { credentials: 'same-origin', cache: 'reload' }));
                if (isFreshShellResponse(url, response)) {
                    await cache.put(url, response);
                }
            } catch (error) {
                /* offline during install — the asset is cached later on demand */
            }
        }));
        await self.skipWaiting().catch(() => {});
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        // Delete every cache from previous versions.
        const keys = await caches.keys();
        await Promise.all(
            keys
                .filter((key) => key.startsWith(PREFIX) && !CURRENT_CACHES.includes(key))
                .map((key) => caches.delete(key)),
        );
        await self.clients.claim();
    })());
});

self.addEventListener('message', (event) => {
    const data = event && event.data;
    if (data && data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});

self.addEventListener('fetch', (event) => {
    const request = event.request;

    // Only plain same-origin GET requests are handled. Everything else (POST, …) passes through.
    if (request.method !== 'GET') return;

    let url;
    try {
        url = new URL(request.url);
    } catch (error) {
        return;
    }
    // Cross-origin: never touched (avoids opaque responses).
    if (url.origin !== self.location.origin) return;
    // API: never cached, never answered from the cache.
    if (url.pathname.startsWith('/api/')) return;

    if (request.mode === 'navigate') {
        event.respondWith(handleNavigation(request));
        return;
    }

    if (url.pathname.startsWith('/assets/')) {
        // Range requests (audio / video) and streaming are left to the browser.
        if (request.headers.has('range')) return;
        const immutable = url.searchParams.has('v')
            || url.pathname.startsWith('/assets/vendor/')
            || url.pathname.startsWith('/assets/fonts/')
            || url.pathname.startsWith('/assets/images/')
            || url.pathname.startsWith('/assets/icons/');
        event.respondWith(immutable
            ? cacheFirst(request)
            : staleWhileRevalidate(request, event));
    }
});

/* ── helpers ─────────────────────────────────────────────────────────── */

function isFreshShellResponse(url, response) {
    if (!response || !response.ok || response.status !== 200 || response.redirected) return false;
    if (response.type !== 'basic') return false;
    const type = (response.headers.get('content-type') || '').toLowerCase();
    if (url === SHELL_KEY) return type.includes('text/html');
    return true;
}

async function handleNavigation(request) {
    const shellCache = await caches.open(SHELL_CACHE);
    try {
        const response = await fetchWithTimeout(request, NAV_TIMEOUT_MS);
        if (isFreshShellResponse(SHELL_KEY, response)) {
            // Remember the newest app shell for the next offline start.
            await shellCache.put(SHELL_KEY, response.clone());
        }
        // A real server answer (even an error page) wins over the offline fallback.
        return response;
    } catch (error) {
        const shell = await shellCache.match(SHELL_KEY);
        return shell || offlinePage();
    }
}

async function fetchWithTimeout(request, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(request, { signal: controller.signal });
    } finally {
        clearTimeout(timer);
    }
}

async function cacheFirst(request) {
    const cache = await caches.open(ASSET_CACHE);
    const cached = await cache.match(request);
    if (cached) return cached;
    try {
        const response = await fetch(request);
        if (response && response.ok && response.type === 'basic') {
            try { await cache.put(request, response.clone()); } catch (error) { /* quota */ }
        }
        return response;
    } catch (error) {
        return new Response('آفلاین هستید و این فایل هنوز ذخیره نشده است.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        });
    }
}

async function staleWhileRevalidate(request, event) {
    const cache = await caches.open(ASSET_CACHE);
    const cached = await cache.match(request);
    const network = fetch(request)
        .then(async (response) => {
            if (response && response.ok && response.type === 'basic') {
                try {
                    await cache.put(request, response.clone());
                } catch (error) {
                    /* quota exceeded — keep serving */
                }
            }
            return response;
        })
        .catch(() => null);
    if (cached) {
        // Answer instantly, refresh the cache in the background.
        if (event && typeof event.waitUntil === 'function') {
            event.waitUntil(network.catch(() => {}));
        }
        return cached;
    }
    const response = await network;
    if (response) return response;
    return new Response('آفلاین هستید و این فایل هنوز ذخیره نشده است.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
}

function offlinePage() {
    const html = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>آفلاین — ریاضی هوشمند</title>
<style>
  body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
       font-family:Tahoma,'Segoe UI',sans-serif;background:#6d9bc9;color:#fff;text-align:center;padding:24px;box-sizing:border-box}
  .card{background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.35);border-radius:20px;padding:28px 22px;max-width:360px;width:100%}
  h1{font-size:22px;margin:0 0 8px} p{margin:0 0 18px;line-height:1.8}
  button{border:0;border-radius:12px;padding:12px 20px;font-size:16px;font-weight:700;background:#fff;color:#2b4e84;cursor:pointer}
</style>
</head>
<body>
  <div class="card">
    <h1>به اینترنت وصل نیستید</h1>
    <p>برای ادامهٔ یادگیری، اینترنت را وصل کنید و دوباره تلاش کنید.</p>
    <button type="button" onclick="location.reload()">تلاش دوباره</button>
  </div>
</body>
</html>`;
    return new Response(html, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
}
