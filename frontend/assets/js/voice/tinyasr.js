/**
 * voice/tinyasr.js — تشخیص گفتار روی دستگاه با TinyASR (تلگرام، Apache-2.0)
 *
 * موتور Rust به WebAssembly کامپایل شده و در یک Worker اجرا می‌شود؛ بستهٔ
 * en-fa (فارسی+انگلیسی) و Silero VAD یک‌بار با اجازهٔ کاربر دانلود و روی
 * همان دستگاه کش می‌شوند. صدای میکروفون فقط داخل همین صفحه پردازش می‌شود
 * و هیچ‌وقت به سرور آموزشگاه یا جای دیگری ارسال نمی‌شود.
 *
 * جایگزین شفاف: Web Speech API مرورگر (ممکن است آنلاین و وابسته به مرورگر
 * باشد) — فقط وقتی کاربر خودش انتخابش کند یا TinyASR در دسترس نباشد.
 */
(function () {
    'use strict';
    if (window.ParrotSTT) return;
    const CFG = window.ParrotVoiceConfig;
    const Cache = window.ParrotVoiceCache;

    /* ── کد Worker: فقط با API عمومی WASM حرف می‌زند ── */
    function workerMain() {
        let ex = null, MEM = null, models = 0, session = 0, vadBytes = null;
        const mem = () => new Uint8Array(MEM.buffer);
        function readStr(p) {
            if (!p) return '';
            const m = mem(); let e = p;
            while (m[e]) e++;
            return new TextDecoder().decode(m.slice(p, e));
        }
        function putBytes(u8) {
            const p = ex.tinyasr_alloc(u8.length);
            mem().set(u8, p);
            return [p, u8.length];
        }
        function parseEvents(ptr) {
            try { return JSON.parse(readStr(ptr) || '[]'); } catch (e) { return []; }
        }
        self.onmessage = async (ev) => {
            const m = ev.data;
            try {
                if (m.type === 'init') {
                    vadBytes = new Uint8Array(m.vad);
                    const instance = new WebAssembly.Instance(
                        new WebAssembly.Module(m.wasm),
                        { env: { now: () => performance.now() / 1000 } });
                    ex = instance.exports;
                    MEM = ex.memory;
                    self.postMessage({ type: 'ready' });
                } else if (m.type === 'model') {
                    if (!models) {
                        const a = putBytes(new Uint8Array(m.buf));
                        const v = putBytes(vadBytes);
                        const err = ex.tinyasr_alloc(256);
                        mem()[err] = 0;
                        models = ex.tinyasr_load(a[0], a[1], v[0], v[1], err, 256);
                        const msg = readStr(err);
                        ex.tinyasr_dealloc(a[0], a[1]);
                        ex.tinyasr_dealloc(v[0], v[1]);
                        ex.tinyasr_dealloc(err, 256);
                        if (!models) throw new Error(msg || 'مدل TinyASR بارگذاری نشد');
                    }
                    self.postMessage({ type: 'loaded' });
                } else if (m.type === 'start') {
                    if (session) { ex.tinyasr_session_free(session); session = 0; }
                    const lang = putBytes(new TextEncoder().encode((m.lang || 'fa') + '\0'));
                    const err = ex.tinyasr_alloc(512);
                    mem()[err] = 0;
                    // beam=1 (greedy) در WASM سریع‌تر است؛ VAD و پایان نوبت داخل خود کتابخانه است
                    session = ex.tinyasr_session_new(models, lang[0], ex.tinyasr_clock(), 1, 0, err, 512);
                    const msg = readStr(err);
                    ex.tinyasr_dealloc(lang[0], lang[1]);
                    ex.tinyasr_dealloc(err, 512);
                    if (!session) throw new Error(msg || 'شروع تشخیص گفتار ممکن نشد');
                    self.postMessage({ type: 'started' });
                } else if (m.type === 'audio') {
                    if (!session) return;
                    const x = m.x;
                    const p = ex.tinyasr_alloc(x.length * 4);
                    new Float32Array(MEM.buffer, p, x.length).set(x);
                    const events = parseEvents(ex.tinyasr_session_push(session, p, x.length));
                    ex.tinyasr_dealloc(p, x.length * 4);
                    if (events.length) self.postMessage({ type: 'events', ev: events });
                } else if (m.type === 'stop') {
                    if (session) {
                        const events = parseEvents(ex.tinyasr_session_finish(session));
                        ex.tinyasr_session_free(session);
                        session = 0;
                        if (events.length) self.postMessage({ type: 'events', ev: events });
                    }
                    self.postMessage({ type: 'stopped' });
                }
            } catch (err) {
                self.postMessage({ type: 'error', text: String((err && err.message) || err) });
            }
        };
    }

    function wordsToText(words) {
        if (!Array.isArray(words)) return '';
        let out = '';
        for (const w of words) {
            if (!w || !w.text || w.text === '\n' || w.text === '\n\n') continue;
            out += (out && !w.join ? ' ' : '') + w.text;
        }
        return out.trim();
    }

    class TinyAsrEngine {
        constructor() {
            this.worker = null;
            this.ready = false;
            this.loaded = false;
            this.callbacks = null;
            this.committed = '';
            this._waiters = {};
        }
        get supported() {
            return typeof WebAssembly !== 'undefined' && typeof Worker !== 'undefined' &&
                typeof DecompressionStream !== 'undefined';
        }
        _wait(type) {
            return new Promise((resolve, reject) => { this._waiters[type] = { resolve, reject }; });
        }
        _onMessage(ev) {
            const m = ev.data;
            if (m.type === 'events') {
                for (const e of m.ev || []) {
                    if (e.type === 'commit' || e.type === 'replace') {
                        const text = wordsToText(e.words);
                        this.committed = e.type === 'replace' ? text
                            : (this.committed ? this.committed + ' ' + text : text).trim();
                        if (this.callbacks) this.callbacks.onCommit(this.committed);
                    } else if (e.type === 'partial') {
                        const open = wordsToText(e.open);
                        const tail = wordsToText(e.tail);
                        if (this.callbacks) this.callbacks.onPartial([this.committed, open, tail].filter(Boolean).join(' '));
                    }
                }
                return;
            }
            const waiter = this._waiters[m.type];
            if (m.type === 'error') {
                for (const k of Object.keys(this._waiters)) this._waiters[k].reject(new Error(m.text));
                this._waiters = {};
                if (this.callbacks && this.callbacks.onError) this.callbacks.onError(new Error(m.text));
                return;
            }
            if (waiter) { delete this._waiters[m.type]; waiter.resolve(m); }
        }
        async ensureLoaded(onProgress) {
            if (this.loaded) return;
            if (!this.supported) throw new Error('مرورگر شما WebAssembly را پشتیبانی نمی‌کند.');
            if (!this.worker) {
                const src = '(' + workerMain.toString() + ')()';
                this.worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
                this.worker.onmessage = (ev) => this._onMessage(ev);
                this.worker.onerror = (e) => this._onMessage({ data: { type: 'error', text: e.message || 'خطای موتور گفتار' } });

                let wasm = null, lastErr = null;
                for (const url of CFG.tinyasr.wasmUrls) {
                    try {
                        const buf = await Cache.getFile(
                            { url, bytes: 900000, labelFa: 'موتور تشخیص گفتار (TinyASR WASM)' }, onProgress);
                        if (WebAssembly.validate(buf)) { wasm = buf; break; }
                    } catch (err) { lastErr = err; }
                }
                if (!wasm) throw lastErr || new Error('موتور TinyASR دانلود نشد.');
                const vadGz = await Cache.getFile(CFG.tinyasr.vad, onProgress);
                const vad = await Cache.gunzip(vadGz);
                const readyP = this._wait('ready');
                this.worker.postMessage({ type: 'init', wasm, vad }, [wasm, vad]);
                await readyP;
                this.ready = true;
            }
            const modelGz = await Cache.getFile(CFG.tinyasr.model, onProgress);
            const model = await Cache.gunzip(modelGz);
            const loadedP = this._wait('loaded');
            this.worker.postMessage({ type: 'model', buf: model }, [model]);
            await loadedP;
            this.loaded = true;
        }
        async start(lang, callbacks) {
            this.callbacks = callbacks;
            this.committed = '';
            const startedP = this._wait('started');
            this.worker.postMessage({ type: 'start', lang: lang || 'fa' });
            await startedP;
        }
        pushAudio(float32) {
            if (this.worker) this.worker.postMessage({ type: 'audio', x: float32 }, [float32.buffer]);
        }
        async stop() {
            if (!this.worker) return this.committed;
            const stoppedP = this._wait('stopped');
            this.worker.postMessage({ type: 'stop' });
            await stoppedP.catch(() => {});
            return this.committed;
        }
    }

    /* ── میکروفون: نمونه‌برداری مجدد به ۱۶ کیلوهرتز مونو داخل AudioWorklet ── */
    function workletSource() {
        return 'class ParrotResampler extends AudioWorkletProcessor{' +
            'constructor(){super();this.ratio=sampleRate/16000;this.pos=0;this.prev=0;this.out=[];}' +
            'process(inputs){const ch=inputs[0]&&inputs[0][0];if(!ch)return true;' +
            'let level=0;for(let i=0;i<ch.length;i++){const a=Math.abs(ch[i]);if(a>level)level=a;}' +
            'let t=this.pos;while(t<ch.length-1){const k=Math.floor(t),f=t-k;' +
            'const a=k<0?this.prev:ch[k];this.out.push(a+(ch[k+1]-a)*f);t+=this.ratio;}' +
            'this.pos=t-ch.length;this.prev=ch[ch.length-1];' +
            'if(this.out.length>=640){const o=Float32Array.from(this.out);this.out=[];' +
            'this.port.postMessage({x:o,level:level},[o.buffer]);}return true;}}' +
            'registerProcessor("parrot-resampler",ParrotResampler);';
    }

    async function startMic(onChunk, onLevel) {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            throw new Error('مرورگر شما دسترسی به میکروفون را پشتیبانی نمی‌کند.');
        }
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        try {
            await ctx.audioWorklet.addModule(
                URL.createObjectURL(new Blob([workletSource()], { type: 'text/javascript' })));
            const src = ctx.createMediaStreamSource(stream);
            const node = new AudioWorkletNode(ctx, 'parrot-resampler');
            node.port.onmessage = (ev) => {
                if (onLevel) onLevel(ev.data.level || 0);
                onChunk(ev.data.x);
            };
            src.connect(node);
            if (ctx.state === 'suspended') await ctx.resume();
        } catch (err) {
            stream.getTracks().forEach((t) => t.stop());
            ctx.close().catch(() => {});
            throw err;
        }
        return function stopMic() {
            stream.getTracks().forEach((t) => t.stop());
            ctx.close().catch(() => {});
        };
    }

    /* ── جایگزین: Web Speech API مرورگر (شفاف برچسب می‌خورد) ── */
    class WebSpeechEngine {
        get supported() { return !!(window.SpeechRecognition || window.webkitSpeechRecognition); }
        async ensureLoaded() {
            if (!this.supported) throw new Error('مرورگر شما تشخیص گفتار داخلی ندارد.');
        }
        async start(lang, callbacks) {
            const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
            this.rec = new Rec();
            this.rec.lang = lang === 'en' ? 'en-US' : 'fa-IR';
            this.rec.interimResults = true;
            this.rec.continuous = true;
            this.committed = '';
            this.rec.onresult = (ev) => {
                let interim = '';
                for (let i = ev.resultIndex; i < ev.results.length; i++) {
                    const r = ev.results[i];
                    if (r.isFinal) this.committed = (this.committed + ' ' + r[0].transcript).trim();
                    else interim += r[0].transcript;
                }
                if (interim) callbacks.onPartial((this.committed + ' ' + interim).trim());
                if (this.committed) callbacks.onCommit(this.committed);
            };
            this.rec.onerror = (ev) => {
                if (ev.error !== 'no-speech' && ev.error !== 'aborted' && callbacks.onError) {
                    callbacks.onError(new Error('تشخیص گفتار مرورگر: ' + ev.error));
                }
            };
            this.rec.start();
        }
        pushAudio() { /* مرورگر خودش میکروفون را می‌خواند */ }
        async stop() {
            if (this.rec) { try { this.rec.stop(); } catch (e) {} this.rec = null; }
            return this.committed || '';
        }
    }

    window.ParrotSTT = { TinyAsrEngine, WebSpeechEngine, startMic, wordsToText };
})();
