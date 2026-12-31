/* SERVICE WORKER — آموزشگاه ریاضی هوشمند
 *
 * Served at  /sw.js  with scope "/"  (the backend sends `Service-Worker-Allowed: /`;
 * the file itself lives in frontend/assets/sw.js because only /assets is static).
 *
 * Strategy
 *   - Navigations (HTML pages):  network-first → cached app shell → inline offline page.
 *     Only real app-shell paths (/dashboard + SPA sections) may refresh the cached
 *     shell — the login/register/splash pages must never overwrite it (round-2 fix:
 *     visiting "/" used to poison the offline shell with login.html).
 *   - Same-origin GET /assets/*:  cache-first for versioned (?v=) and vendor/font/
 *     image assets (immutable by convention — a deploy changes the URL), and
 *     stale-while-revalidate for the rest.
 *   - Content API (curriculum / lesson / textbook / teacher topics):
 *     network-first (cache = offline fallback), and a response is stored ONLY when the server marks
 *     it `Cache-Control: public` (guest curriculum etc.). Logged-in curriculum
 *     embeds per-user progress and lesson responses are `private`/gated, so they
 *     are never written to Cache Storage. Auth/private API is never intercepted.
 *   - POST/PUT/DELETE and cross-origin requests: never intercepted.
 *
 * Deploys (round 4): nobody bumps VERSION by hand anymore. The backend
 * (backend/health.py) stamps this file with the frontend content hash
 * (`r4-<asset_version>`) and serves it `no-store`, so ANY frontend change
 * changes these bytes, the browser installs the new worker, `activate`
 * deletes every old cache, and open pages get an "update ready" toast via
 * /api/version — no hard refresh needed. HTML is served `no-cache` with
 * asset URLs rewritten to `?v=<asset_version>`, so even before the new
 * worker activates, navigations already reference the new assets.
 * On logout the page posts {type: 'CLEAR_PRIVATE'} so the shell + content
 * caches are dropped.
 */
'use strict';

/* Replaced at serve time with 'r4-<asset_version>' (backend/health.py). */
const VERSION = 'v3';
const PREFIX = 'math-app-';
const SHELL_CACHE = `${PREFIX}shell-${VERSION}`;
const ASSET_CACHE = `${PREFIX}assets-${VERSION}`;
const API_CACHE = `${PREFIX}api-${VERSION}`;
const CURRENT_CACHES = [SHELL_CACHE, ASSET_CACHE, API_CACHE];

// The dashboard shell. Only a real, non-redirected HTML answer for a shell
// path is stored under this key, so login/splash pages never poison it.
const SHELL_KEY = '/dashboard';
const SHELL_PATHS = new Set([
    '/dashboard', '/learn', '/quiz', '/proofs', '/solver', '/history',
    '/prediction', '/chatbot', '/game', '/games', '/challenges', '/others',
    '/help', '/about', '/myplanner', '/olympiad', '/tasks', '/profile',
    '/settings',
]);
const PRECACHE = [
    SHELL_KEY,
    '/manifest.webmanifest',
    '/assets/icons/icon-192.png',
    '/assets/icons/icon-512.png',
];
// Read-only content endpoints eligible for runtime caching. Eligibility is
// necessary but not sufficient: the response must also be `public` (below).
const CONTENT_API_PREFIXES = [
    '/api/learn/curriculum',
    '/api/learn/lesson/',
    '/api/textbook',
    '/api/teacher/topics',
    '/api/teacher/lesson/',
];
const NAV_TIMEOUT_MS = 8000;
const ASSET_CACHE_MAX_ENTRIES = 300;
const API_CACHE_MAX_ENTRIES = 120;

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
        // Delete every cache from previous versions (deploy invalidation).
        const keys = await caches.keys();
        await Promise.all(
            keys
                .filter((key) => key.startsWith(PREFIX) && !CURRENT_CACHES.includes(key))
                .map((key) => caches.delete(key)),
        );
        await trimCache(ASSET_CACHE, ASSET_CACHE_MAX_ENTRIES);
        await trimCache(API_CACHE, API_CACHE_MAX_ENTRIES);
        await self.clients.claim();
        // Tell open pages a new version is live; the page compares
        // /api/version and shows the update toast (never auto-reloads,
        // so an exam in progress is not interrupted).
        const clients = await self.clients.matchAll({ type: 'window' });
        clients.forEach((client) => client.postMessage({ type: 'UPDATE_READY', version: VERSION }));
    })());
});

self.addEventListener('message', (event) => {
    const data = event && event.data;
    if (!data) return;
    if (data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    } else if (data.type === 'CLEAR_PRIVATE') {
        // Logout on a shared device: drop the shell + content caches so the
        // next user never sees the previous user's offline state.
        event.waitUntil(Promise.all([
            caches.delete(SHELL_CACHE),
            caches.delete(API_CACHE),
        ]));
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

    if (request.mode === 'navigate') {
        event.respondWith(handleNavigation(request, url));
        return;
    }

    if (url.pathname.startsWith('/api/')) {
        // Content API only; auth/user/chat/exam/... are never intercepted.
        if (CONTENT_API_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))) {
            event.respondWith(contentApiSWR(request, event));
        }
        return;
    }

    if (url.pathname === '/manifest.webmanifest') {
        event.respondWith(staleWhileRevalidate(request, event, SHELL_CACHE));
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
            : staleWhileRevalidate(request, event, ASSET_CACHE));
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

/* A response may enter Cache Storage only if the server explicitly marked it
 * public. `private`, `no-store` and unmarked (per-user) answers stay out. */
function isPublicCacheable(response) {
    if (!response || !response.ok || response.status !== 200) return false;
    if (response.type !== 'basic' || response.redirected) return false;
    const cc = (response.headers.get('cache-control') || '').toLowerCase();
    if (cc.includes('private') || cc.includes('no-store') || cc.includes('no-cache')) return false;
    return cc.includes('public');
}

async function handleNavigation(request, url) {
    const shellCache = await caches.open(SHELL_CACHE);
    try {
        const response = await fetchWithTimeout(request, NAV_TIMEOUT_MS);
        // Refresh the offline shell only from genuine shell paths.
        if (SHELL_PATHS.has(url.pathname) && isFreshShellResponse(SHELL_KEY, response)) {
            await shellCache.put(SHELL_KEY, response.clone());
        }
        // A real server answer (even an error page) wins over the offline fallback.
        return response;
    } catch (error) {
        // Offline: shell paths get the app shell; anything else (login etc.)
        // gets the offline page rather than a wrong cached page.
        if (SHELL_PATHS.has(url.pathname)) {
            const shell = await shellCache.match(SHELL_KEY);
            if (shell) return shell;
        }
        return offlinePage();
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
        return offlineAssetResponse();
    }
}

async function staleWhileRevalidate(request, event, cacheName) {
    const cache = await caches.open(cacheName);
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
    return offlineAssetResponse();
}

/* Content API: network-first so a logged-in user never sees the cached
 * guest shape; the cache is purely an offline fallback and only ever holds
 * server-marked `public` responses. */
async function contentApiSWR(request, event) {
    const cache = await caches.open(API_CACHE);
    try {
        const response = await fetchWithTimeout(request, 4000);
        if (isPublicCacheable(response)) {
            try {
                await cache.put(request, response.clone());
            } catch (error) {
                /* quota exceeded — keep serving */
            }
        } else {
            // Not public anymore (e.g. now logged in): evict any stale copy.
            try { await cache.delete(request); } catch (error) { /* ignore */ }
        }
        return response;
    } catch (error) {
        const cached = await cache.match(request);
        if (cached) return cached;
        return new Response(JSON.stringify({
            success: false,
            offline: true,
            error: 'آفلاین هستید و این محتوا هنوز روی دستگاه ذخیره نشده است.',
        }), {
            status: 503,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
        });
    }
}

/* Keep runtime caches bounded: evict oldest entries beyond the cap. */
async function trimCache(cacheName, maxEntries) {
    try {
        const cache = await caches.open(cacheName);
        const keys = await cache.keys();
        if (keys.length <= maxEntries) return;
        await Promise.all(keys.slice(0, keys.length - maxEntries).map((key) => cache.delete(key)));
    } catch (error) {
        /* trimming is best-effort */
    }
}

function offlineAssetResponse() {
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
  button{border:0;border-radius:12px;padding:12px 20px;font-size:16px;font-weight:700;background:#fff;color:#2b4e84;cursor:pointer;min-height:48px}
</style>
</head>
<body>
  <div class="card">
    <h1>به اینترنت وصل نیستید</h1>
    <p>برای ادامهٔ یادگیری، اینترنت را وصل کنید و دوباره تلاش کنید. بخش‌هایی که قبلاً باز کرده‌اید ممکن است آفلاین هم در دسترس باشند.</p>
    <button type="button" onclick="location.reload()">تلاش دوباره</button>
  </div>
</body>
</html>`;
    return new Response(html, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
}
