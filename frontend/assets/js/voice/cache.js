/**
 * voice/cache.js — دانلود تنبل مدل‌ها با پیشرفت فارسی، راستی‌آزمایی SHA-256
 * و نگهداری در Cache Storage دستگاه کاربر. هیچ داده‌ای از کاربر ارسال نمی‌شود؛
 * فقط فایل مدل از منبع رسمی (Hugging Face / GitHub Pages) گرفته می‌شود.
 */
(function () {
    'use strict';
    if (window.ParrotVoiceCache) return;
    const CFG = window.ParrotVoiceConfig;

    async function sha256Hex(buf) {
        if (!window.crypto || !crypto.subtle) return null;
        const digest = await crypto.subtle.digest('SHA-256', buf);
        return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    }

    async function openCache() {
        if (!('caches' in window)) return null;
        try { return await caches.open(CFG.cacheName); } catch (e) { return null; }
    }

    /* آیا این فایل همین حالا روی دستگاه هست؟ (بدون دانلود) */
    async function isCached(url) {
        const cache = await openCache();
        if (!cache) return false;
        try { return !!(await cache.match(url)); } catch (e) { return false; }
    }

    async function download(url, expectedBytes, onProgress) {
        const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
        if (!res.ok) throw new Error('دانلود ناموفق بود (' + res.status + ')');
        const total = Number(res.headers.get('content-length')) || expectedBytes || 0;
        if (!res.body || !res.body.getReader) {
            const buf = await res.arrayBuffer();
            if (onProgress) onProgress(buf.byteLength, total || buf.byteLength);
            return buf;
        }
        const reader = res.body.getReader();
        const parts = [];
        let got = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            parts.push(value);
            got += value.length;
            if (onProgress) onProgress(got, total);
        }
        const out = new Uint8Array(got);
        let off = 0;
        for (const p of parts) { out.set(p, off); off += p.length; }
        return out.buffer;
    }

    /**
     * فایل را از کش دستگاه می‌دهد یا دانلود می‌کند.
     * spec: {url, bytes, sha256, labelFa} — onProgress({loaded,total,fromCache,labelFa})
     */
    async function getFile(spec, onProgress) {
        const cache = await openCache();
        if (cache) {
            const hit = await cache.match(spec.url).catch(() => null);
            if (hit) {
                const buf = await hit.arrayBuffer();
                if (!spec.sha256 || (await sha256Hex(buf)) === spec.sha256) {
                    if (onProgress) onProgress({ loaded: buf.byteLength, total: buf.byteLength, fromCache: true, labelFa: spec.labelFa });
                    return buf;
                }
                await cache.delete(spec.url).catch(() => {}); // کش خراب؛ دوباره بگیر
            }
        }
        const buf = await download(spec.url, spec.bytes, (loaded, total) => {
            if (onProgress) onProgress({ loaded, total, fromCache: false, labelFa: spec.labelFa });
        });
        if (spec.sha256) {
            const hex = await sha256Hex(buf);
            if (hex && hex !== spec.sha256) {
                throw new Error('فایل دانلودشده سالم نیست (چک‌سام نمی‌خواند). دوباره تلاش کنید.');
            }
        }
        if (cache) {
            try {
                await cache.put(spec.url, new Response(buf.slice(0), {
                    headers: { 'Content-Type': 'application/octet-stream' },
                }));
                if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
            } catch (e) { /* فضای دستگاه پر است؛ همین جلسه بدون کش ادامه می‌دهیم */ }
        }
        return buf;
    }

    async function gunzip(buf) {
        const head = new Uint8Array(buf, 0, Math.min(2, buf.byteLength));
        if (head[0] !== 0x1f || head[1] !== 0x8b) return buf;
        if (typeof DecompressionStream === 'undefined') {
            throw new Error('مرورگر شما بازکردن فایل فشردهٔ مدل را پشتیبانی نمی‌کند.');
        }
        const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
        return new Response(stream).arrayBuffer();
    }

    async function clearAll() {
        if ('caches' in window) await caches.delete(CFG.cacheName).catch(() => {});
    }

    function mbFa(bytes) {
        const mb = bytes / 1048576;
        const s = mb >= 10 ? mb.toFixed(0) : mb.toFixed(1);
        return s.replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]).replace('.', '٫') + ' مگابایت';
    }

    window.ParrotVoiceCache = { getFile, isCached, gunzip, clearAll, mbFa };
})();
