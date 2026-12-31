/**
 * voice/tts.js — صدای طوطی روی دستگاه: Piper fa_IR-reza_ibrahim (فارسی+انگلیسی)
 *
 * زنجیرهٔ محلی: متن ← espeak-ng (WASM، واج‌نگاری) ← نگاشت واج به شناسه با
 * phoneme_id_map خود مدل ← onnxruntime-web (WASM) ← پخش صدا.
 * مدل و موتورها از سرور خودِ آموزشگاه (هم‌دامنه) فقط با اجازهٔ کاربر دانلود و روی دستگاه کش می‌شوند؛ CDN/Hugging Face در کار نیست.
 * جایگزین شفاف: speechSynthesis مرورگر تا وقتی مدل دانلود نشده یا اگر خطا بدهد.
 */
(function () {
    'use strict';
    if (window.ParrotTTS) return;
    const CFG = window.ParrotVoiceConfig;
    const Cache = window.ParrotVoiceCache;

    let ort = null, session = null, modelCfg = null, espeakFactory = null, espeakWasmBuf = null, espeakWasmUrl = null;
    let loadingPromise = null;
    let playToken = 0;
    let currentAudio = null;
    const phonemeCache = new Map();

    /* متن پاسخ را برای خواندن آماده کن: نشانه‌های ریاضی و مارک‌داون به واژه */
    function cleanForSpeech(text) {
        return String(text || '')
            .replace(/```[\s\S]*?```/g, ' ')
            .replace(/\$\$?([^$]*)\$\$?/g, ' $1 ')
            .replace(/[*#`_>~|]/g, ' ')
            .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, ' $1 تقسیم بر $2 ')
            .replace(/\\sqrt\{([^}]*)\}/g, ' جذر $1 ')
            .replace(/\\times/g, ' ضرب‌در ').replace(/\\div/g, ' تقسیم‌بر ')
            .replace(/\\pi/g, ' پی ').replace(/\\[a-zA-Z]+/g, ' ')
            .replace(/×/g, ' ضرب‌در ').replace(/÷/g, ' تقسیم‌بر ')
            .replace(/√/g, ' جذر ').replace(/π/g, ' پی ')
            .replace(/\^2\b/g, ' به توان دو ').replace(/\^3\b/g, ' به توان سه ')
            .replace(/\^/g, ' به توان ')
            .replace(/=/g, ' مساوی ').replace(/≤/g, ' کوچک‌تر یا مساوی ')
            .replace(/≥/g, ' بزرگ‌تر یا مساوی ').replace(/≠/g, ' نامساوی ')
            .replace(/</g, ' کوچک‌تر از ').replace(/>/g, ' بزرگ‌تر از ')
            .replace(/[()[\]{}]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function splitChunks(text) {
        const clean = cleanForSpeech(text);
        if (!clean) return [];
        const sentences = clean.match(/[^.!؟?؛;\n]+[.!؟?؛;]?/g) || [clean];
        const chunks = [];
        let cur = '';
        for (const s of sentences) {
            const piece = s.trim();
            if (!piece) continue;
            if ((cur + ' ' + piece).length > CFG.tts.maxCharsPerChunk && cur) {
                chunks.push(cur); cur = piece;
            } else {
                cur = cur ? cur + ' ' + piece : piece;
            }
            while (cur.length > CFG.tts.maxCharsPerChunk) {
                chunks.push(cur.slice(0, CFG.tts.maxCharsPerChunk));
                cur = cur.slice(CFG.tts.maxCharsPerChunk);
            }
        }
        if (cur) chunks.push(cur);
        return chunks;
    }

    function voiceFor(text) {
        const latin = (text.match(/[A-Za-z]/g) || []).length;
        const arabic = (text.match(/[؀-ۿ]/g) || []).length;
        return latin > arabic ? 'en-us' : 'fa';
    }

    async function phonemize(text) {
        const voice = voiceFor(text);
        const key = voice + '|' + text;
        if (phonemeCache.has(key)) return phonemeCache.get(key);
        const es = await espeakFactory({
            // باینری خودمیزبانِ سرهم‌شده؛ espeak از شبکه چیزی نمی‌گیرد.
            // locateFile لازم است چون ماژول از Blob وارد شده و
            // new URL('espeak-ng.wasm', import.meta.url) روی Blob می‌ترکد.
            wasmBinary: espeakWasmBuf,
            locateFile: () => espeakWasmUrl,
            arguments: ['--phonout', 'generated', '--sep=""', '-q', '--ipa=3', '-v', voice, '-f', 'input.txt'],
            preRun: [(mod) => { mod.FS.writeFile('input.txt', new TextEncoder().encode(text)); }],
            print: () => {}, printErr: () => {},
        });
        let ipa = es.FS.readFile('generated', { encoding: 'utf8' });
        // نشان‌های تعویض زبان espeak و نیم‌فاصله واج نیستند
        ipa = ipa.replace(/\((en|fa)\)/g, ' ').replace(/‍/g, '').replace(/\n/g, ' ').trim();
        if (phonemeCache.size > 200) phonemeCache.clear();
        phonemeCache.set(key, ipa);
        return ipa;
    }

    /* قالب Piper: BOS، هر واج + PAD، EOS — با ادغام خوشه‌های واکه‌ای مدل */
    function ipaToIds(ipa) {
        const map = modelCfg.phoneme_id_map;
        const clusters = (modelCfg.vowel_clusters || []).map((c) => c.join(''));
        const ids = [map['^'][0]];
        const chars = [...ipa];
        for (let i = 0; i < chars.length; i++) {
            const two = chars[i] + (chars[i + 1] || '');
            let sym = null;
            if (clusters.includes(two) && map[two]) { sym = two; i++; }
            else if (map[chars[i]]) sym = chars[i];
            if (sym) ids.push(map[sym][0], map['_'][0]);
        }
        ids.push(map['$'][0]);
        return ids;
    }

    async function ensureLoaded(onProgress) {
        if (session) return;
        if (loadingPromise) return loadingPromise;
        loadingPromise = (async () => {
            // همه‌چیز از سرور خودمان، تکه‌تکه و با چک‌سام (cache.js)؛
            // ترتیبی دانلود می‌شود تا روی گوشی کم‌حافظه فشار نیاید.
            const modelBuf = await Cache.getFile(CFG.tts.model, onProgress);
            const cfgBuf = await Cache.getFile(CFG.tts.modelConfig, onProgress);
            modelCfg = JSON.parse(new TextDecoder().decode(cfgBuf));
            const ortModuleUrl = await Cache.getBlobUrl(CFG.tts.ortModule, 'text/javascript', onProgress);
            const ortGlueUrl = await Cache.getBlobUrl(CFG.tts.ortGlue, 'text/javascript', onProgress);
            const ortWasmUrl = await Cache.getBlobUrl(CFG.tts.ortWasm, 'application/wasm', onProgress);
            const espeakModuleUrl = await Cache.getBlobUrl(CFG.tts.espeakModule, 'text/javascript', onProgress);
            espeakWasmBuf = await Cache.getFile(CFG.tts.espeakWasm, onProgress);
            espeakWasmUrl = URL.createObjectURL(new Blob([espeakWasmBuf], { type: 'application/wasm' }));
            if (onProgress) onProgress({ labelFa: 'آماده‌سازی موتور صدا روی دستگاه', loaded: 0, total: 0, stage: 'engine' });
            const [ortMod, espeakMod] = await Promise.all([
                import(/* webpackIgnore: true */ ortModuleUrl),
                import(/* webpackIgnore: true */ espeakModuleUrl),
            ]);
            ort = ortMod.default || ortMod;
            espeakFactory = espeakMod.default || espeakMod;
            // WASM سرهم‌شده از Blob داده می‌شود؛ ORT از شبکه چیزی نمی‌گیرد.
            // تک‌نخی: چندنخی به هدرهای COOP/COEP سرور نیاز دارد.
            ort.env.wasm.wasmPaths = { wasm: ortWasmUrl, mjs: ortGlueUrl };
            ort.env.wasm.numThreads = 1;
            ort.env.wasm.proxy = false;
            session = await ort.InferenceSession.create(modelBuf, { executionProviders: ['wasm'] });
        })();
        try { await loadingPromise; } catch (err) { loadingPromise = null; throw err; }
    }

    async function synthesizeChunk(text) {
        const ids = ipaToIds(await phonemize(text));
        const inf = modelCfg.inference || {};
        const feeds = {
            input: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
            input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
            scales: new ort.Tensor('float32', Float32Array.from([
                inf.noise_scale != null ? inf.noise_scale : 0.667,
                inf.length_scale != null ? inf.length_scale : 1.0,
                inf.noise_w != null ? inf.noise_w : 0.8,
            ]), [3]),
        };
        if (modelCfg.speaker_id_map && Object.keys(modelCfg.speaker_id_map).length) {
            feeds.sid = new ort.Tensor('int64', BigInt64Array.from([0n]), [1]);
        }
        const out = await session.run(feeds);
        return { pcm: out.output.data, sampleRate: modelCfg.audio.sample_rate };
    }

    function pcmToWavBlob(pcm, sampleRate) {
        const n = pcm.length;
        const buf = new ArrayBuffer(44 + n * 2);
        const v = new DataView(buf);
        const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
        writeStr(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); writeStr(8, 'WAVEfmt ');
        v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
        v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true);
        v.setUint16(32, 2, true); v.setUint16(34, 16, true);
        writeStr(36, 'data'); v.setUint32(40, n * 2, true);
        for (let i = 0; i < n; i++) {
            v.setInt16(44 + i * 2, Math.max(-32767, Math.min(32767, Math.round(pcm[i] * 32767))), true);
        }
        return new Blob([buf], { type: 'audio/wav' });
    }

    function playBlob(blob, token) {
        return new Promise((resolve) => {
            const url = URL.createObjectURL(blob);
            const audio = new Audio(url);
            currentAudio = audio;
            const done = () => { URL.revokeObjectURL(url); resolve(); };
            audio.onended = done;
            audio.onerror = done;
            audio.play().catch(done);
            const check = setInterval(() => {
                if (token !== playToken) { clearInterval(check); try { audio.pause(); } catch (e) {} done(); }
            }, 120);
            audio.addEventListener('ended', () => clearInterval(check));
        });
    }

    /* جایگزین مرورگر؛ برمی‌گرداند که آیا صدای فارسی پیدا شد یا نه */
    function fallbackSpeak(text) {
        return new Promise((resolve) => {
            if (!('speechSynthesis' in window)) { resolve(false); return; }
            const clean = cleanForSpeech(text).slice(0, 600);
            if (!clean) { resolve(false); return; }
            const voices = window.speechSynthesis.getVoices() || [];
            const fa = voices.find((v) => /^fa/i.test(v.lang));
            const en = voices.find((v) => /^en/i.test(v.lang));
            const voice = voiceFor(clean) === 'en-us' ? (en || fa) : (fa || en);
            if (!voice) { resolve(false); return; }
            const u = new SpeechSynthesisUtterance(clean);
            u.voice = voice;
            u.lang = voice.lang;
            u.rate = 0.98;
            u.onend = () => resolve(true);
            u.onerror = () => resolve(false);
            window.speechSynthesis.cancel();
            window.speechSynthesis.speak(u);
        });
    }

    /**
     * speak(text, {onState}) -> 'local' | 'browser' | 'none'
     * اگر مدل محلی آماده نباشد، خودش سراغ صدای مرورگر می‌رود (دانلود خودکار نمی‌کند).
     */
    async function speak(text, opts) {
        const onState = (opts && opts.onState) || (() => {});
        const chunks = splitChunks(text);
        if (!chunks.length) return 'none';
        const token = ++playToken;
        if (!session) {
            onState('speaking-browser');
            const ok = await fallbackSpeak(text);
            onState('idle');
            return ok ? 'browser' : 'none';
        }
        try {
            for (const chunk of chunks) {
                if (token !== playToken) break;
                onState('synthesizing');
                const { pcm, sampleRate } = await synthesizeChunk(chunk);
                if (token !== playToken) break;
                onState('speaking');
                await playBlob(pcmToWavBlob(pcm, sampleRate), token);
            }
            onState('idle');
            return 'local';
        } catch (err) {
            if (window.console) console.warn('Piper TTS failed, browser voice fallback:', err);
            onState('speaking-browser');
            const ok = await fallbackSpeak(text);
            onState('idle');
            return ok ? 'browser' : 'none';
        }
    }

    function stop() {
        playToken++;
        if (currentAudio) { try { currentAudio.pause(); } catch (e) {} currentAudio = null; }
        if ('speechSynthesis' in window) { try { window.speechSynthesis.cancel(); } catch (e) {} }
    }

    window.ParrotTTS = {
        ensureLoaded, speak, stop, cleanForSpeech, splitChunks,
        get localReady() { return !!session; },
        get browserHasFaVoice() {
            if (!('speechSynthesis' in window)) return false;
            return (window.speechSynthesis.getVoices() || []).some((v) => /^fa/i.test(v.lang));
        },
    };
})();
