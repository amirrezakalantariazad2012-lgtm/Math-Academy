/**
 * voice/cache.js — دانلود تنبل مدل‌های خودمیزبان (راند ۴)
 *
 * مدل‌ها و موتورها روی سرور خودِ آموزشگاه‌اند (/assets/vendor/voice/) و
 * فایل‌های بزرگ در تکه‌های حداکثر ۸ مگابایتی ذخیره شده‌اند. این ماژول:
 * manifest را از همان سرور می‌گیرد، تکه‌ها را با پیشرفت فارسی دانلود
 * می‌کند، به‌هم می‌چسباند، SHA-256 کل فایل (و هر تکه) را بررسی می‌کند و
 * فایل کامل را در Cache Storage دستگاه نگه می‌دارد تا بعدش آفلاین باشد.
 * هیچ درخواست بیرونی (Hugging Face/CDN) در کار نیست و هیچ دادهٔ کاربر
 * ارسال نمی‌شود.
 */
(function () {
    'use strict';
    if (window.ParrotVoiceCache) return;
    const CFG = window.ParrotVoiceConfig;

    let manifestPromise = null;

    async function sha256Hex(buf) {
        if (!window.crypto || !crypto.subtle) return null;
        const digest = await crypto.subtle.digest('SHA-256', buf);
        return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    }

    async function openCache() {
        if (!('caches' in window)) return null;
        try { return await caches.open(CFG.cacheName); } catch (e) { return null; }
    }

    /* کلید کش فایلِ سرهم‌شده روی دستگاه؛ بدون نیاز به manifest قابل بررسی است */
    function assembledKey(spec) {
        return CFG.vendorBase + '.assembled/' + spec.key;
    }

    async function loadManifest() {
        if (!manifestPromise) {
            manifestPromise = (async () => {
                const res = await fetch(CFG.manifestUrl, {
                    credentials: 'same-origin', cache: 'no-cache',
                });
                if (!res.ok) throw new Error('فهرست مدل‌ها از سرور آموزشگاه نیامد (' + res.status + ')');
                const data = await res.json();
                if (!data || !data.files) throw new Error('فهرست مدل‌ها سالم نیست.');
                return data;
            })();
            manifestPromise.catch(() => { manifestPromise = null; });
        }
        return manifestPromise;
    }

    /* آیا این فایل همین حالا کامل روی دستگاه هست؟ (بدون دانلود) */
    async function isCached(spec) {
        if (!spec || !spec.key) return false;
        const cache = await openCache();
        if (!cache) return false;
        try { return !!(await cache.match(assembledKey(spec))); } catch (e) { return false; }
    }

    async function downloadPart(url, onChunk) {
        const res = await fetch(url, { credentials: 'same-origin' });
        if (!res.ok) throw new Error('دانلود از سرور آموزشگاه ناموفق بود (' + res.status + ')');
        if (!res.body || !res.body.getReader) {
            const buf = await res.arrayBuffer();
            if (onChunk) onChunk(buf.byteLength);
            return new Uint8Array(buf);
        }
        const reader = res.body.getReader();
        const chunks = [];
        let got = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            got += value.length;
            if (onChunk) onChunk(value.length);
        }
        const out = new Uint8Array(got);
        let off = 0;
        for (const c of chunks) { out.set(c, off); off += c.length; }
        return out;
    }

    /**
     * فایل را از کش دستگاه می‌دهد یا تکه‌تکه از سرور خودمان دانلود می‌کند.
     * spec: {key, bytes, sha256?, labelFa}
     * onProgress({loaded,total,fromCache,labelFa,part,parts})
     */
    async function getFile(spec, onProgress) {
        const cache = await openCache();
        const key = assembledKey(spec);
        if (cache) {
            const hit = await cache.match(key).catch(() => null);
            if (hit) {
                const buf = await hit.arrayBuffer();
                if (!spec.sha256 || (await sha256Hex(buf)) === spec.sha256) {
                    if (onProgress) onProgress({ loaded: buf.byteLength, total: buf.byteLength, fromCache: true, labelFa: spec.labelFa });
                    return buf;
                }
                await cache.delete(key).catch(() => {}); // کش خراب؛ دوباره بگیر
            }
        }
        const manifest = await loadManifest();
        const entry = manifest.files[spec.key];
        if (!entry || !Array.isArray(entry.parts) || !entry.parts.length) {
            throw new Error('مدل «' + (spec.labelFa || spec.key) + '» روی سرور آموزشگاه پیدا نشد.');
        }
        const total = entry.bytes || spec.bytes || 0;
        const out = new Uint8Array(total);
        let loaded = 0;
        for (let i = 0; i < entry.parts.length; i++) {
            const part = entry.parts[i];
            // فقط نام فایل ساده از manifest پذیرفته می‌شود (هم‌دامنه و داخل پوشهٔ vendor)
            if (!/^[A-Za-z0-9._-]+$/.test(part.file)) throw new Error('فهرست مدل‌ها سالم نیست.');
            const bytes = await downloadPart(CFG.vendorBase + part.file, (n) => {
                loaded += n;
                if (onProgress) onProgress({
                    loaded, total, fromCache: false, labelFa: spec.labelFa || entry.labelFa,
                    part: i + 1, parts: entry.parts.length,
                });
            });
            if (bytes.length !== part.bytes) {
                throw new Error('تکهٔ دانلودشده کامل نیست. دوباره تلاش کنید.');
            }
            if (part.sha256) {
                const hex = await sha256Hex(bytes.buffer);
                if (hex && hex !== part.sha256) {
                    throw new Error('فایل دانلودشده سالم نیست (چک‌سام نمی‌خواند). دوباره تلاش کنید.');
                }
            }
            out.set(bytes, loaded - bytes.length);
        }
        const buf = out.buffer;
        const expectedSha = spec.sha256 || entry.sha256;
        if (expectedSha) {
            const hex = await sha256Hex(buf);
            if (hex && hex !== expectedSha) {
                throw new Error('فایل دانلودشده سالم نیست (چک‌سام نمی‌خواند). دوباره تلاش کنید.');
            }
        }
        if (cache) {
            try {
                await cache.put(key, new Response(buf.slice(0), {
                    headers: { 'Content-Type': 'application/octet-stream' },
                }));
                if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
            } catch (e) { /* فضای دستگاه پر است؛ همین جلسه بدون کش ادامه می‌دهیم */ }
        }
        return buf;
    }

    /* ماژول JS/WASM سرهم‌شده را به‌صورت Blob URL می‌دهد (برای import پویا و ORT) */
    async function getBlobUrl(spec, mime, onProgress) {
        const buf = await getFile(spec, onProgress);
        return URL.createObjectURL(new Blob([buf], { type: mime || 'application/octet-stream' }));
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
        if (!('caches' in window)) return;
        await caches.delete(CFG.cacheName).catch(() => {});
        for (const name of CFG.legacyCacheNames || []) {
            await caches.delete(name).catch(() => {});
        }
    }

    function mbFa(bytes) {
        const mb = bytes / 1048576;
        const s = mb >= 10 ? mb.toFixed(0) : mb.toFixed(1);
        return s.replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]).replace('.', '٫') + ' مگابایت';
    }

    window.ParrotVoiceCache = { getFile, getBlobUrl, isCached, loadManifest, gunzip, clearAll, mbFa };
})();
