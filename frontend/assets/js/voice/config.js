/**
 * voice/config.js — پیکربندی صدای طوطی (راند ۴، استریم D: خودمیزبان)
 *
 * همهٔ مدل‌ها و موتورها از سرور خودِ آموزشگاه گرفته می‌شوند (هم‌دامنه)،
 * نه Hugging Face و نه CDN — چون در ایران فیلترند و STT کار نمی‌کرد.
 * فایل‌های بزرگ‌تر از ۸ مگابایت در مخزن تکه‌تکه‌اند (محدودیت آپلود گیت‌هاب)؛
 * فهرست تکه‌ها و چک‌سام‌ها در manifest.json کنارشان است و cache.js آن‌ها را
 * با پیشرفت فارسی دانلود، به‌هم می‌چسباند، SHA-256 را بررسی و روی دستگاه
 * کش می‌کند. دانلود فقط با رضایت کاربر و تنبل است؛ بعدش آفلاین کار می‌کند.
 * جزئیات، مجوزها و قرارداد بک‌اند: docs/voice.md
 */
(function () {
    'use strict';
    if (window.ParrotVoiceConfig) return;

    window.ParrotVoiceConfig = {
        /* قرارداد بک‌اند: POST /api/parrot/ask {text, context:{page, grade, lang, history}}
           -> {reply, action:{type:'navigate'|'start'|'read_aloud'|'none', target}} */
        askEndpoint: '/api/parrot/ask',
        askTimeoutMs: 30000,

        /* تنها منبع مدل‌ها: سرور خودمان. هیچ نشانی بیرونی در زمان اجرا نیست. */
        vendorBase: '/assets/vendor/voice/',
        manifestUrl: '/assets/vendor/voice/manifest.json',
        cacheName: 'parrot-voice-v2',
        legacyCacheNames: ['parrot-voice-v1'],

        tinyasr: {
            // موتور WASM خودمیزبان (Apache-2.0)؛ اول relaxed-SIMD، اگر مرورگر
            // پشتیبانی نکرد نسخهٔ معمولی. تک‌نخی (چندنخی به COOP/COEP نیاز دارد).
            wasmSpecs: [
                { key: 'tinyasr-wasm-relaxed', bytes: 881201, labelFa: 'موتور تشخیص گفتار (TinyASR WASM)' },
                { key: 'tinyasr-wasm', bytes: 885977, labelFa: 'موتور تشخیص گفتار (TinyASR WASM)' },
            ],
            // بستهٔ فارسی+انگلیسی رسمی (۳۰٬۱۱۱٬۶۳۱ بایت gz، ۴ تکه) + VAD سیلرو
            model: {
                key: 'tinyasr-model-en-fa',
                bytes: 30111631,
                sha256: '026ec5da9f9eede7619f2c18e1fe2766a389dd6368f998572d2edc7cb9e36411',
                labelFa: 'مدل تشخیص گفتار فارسی و انگلیسی (TinyASR)',
            },
            vad: {
                key: 'silero-vad',
                bytes: 1936861,
                sha256: '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13',
                labelFa: 'تشخیص سکوت و پایان جمله (Silero VAD)',
            },
            sampleRate: 16000,
            endOfTurnSilenceMs: 1600,
            maxUtteranceMs: 45000,
        },

        tts: {
            // Piper fa_IR-reza_ibrahim-medium: یک مدل، فارسی+انگلیسی، ۲۲۰۵۰ هرتز (۸ تکه)
            model: {
                key: 'piper-model',
                bytes: 63221984,
                sha256: '2651a4faf8cd2ccc3c66d2bfee165a3513e7ad65aabea99773bb756aab7b51ec',
                labelFa: 'صدای طوطی فارسی و انگلیسی (Piper)',
            },
            modelConfig: {
                key: 'piper-model-config', bytes: 6481,
                sha256: 'cf082030ba08b2fa75feab74fdcd924f3a3d17e48dbfd4a47b56db645245a6ad',
                labelFa: 'تنظیمات صدای طوطی',
            },
            // موتورها هم خودمیزبان‌اند (قبلاً CDN بودند و در ایران باز نمی‌شدند)
            ortModule: { key: 'ort-module', bytes: 48904, labelFa: 'موتور صدا (ONNX Runtime)' },
            ortGlue: { key: 'ort-glue', bytes: 24618, labelFa: 'موتور صدا (ONNX Runtime)' },
            ortWasm: { key: 'ort-wasm', bytes: 11246032, labelFa: 'موتور صدا (ONNX Runtime)' },
            espeakModule: { key: 'espeak-module', bytes: 178386, labelFa: 'واج‌نگار صدای طوطی (espeak-ng)' },
            espeakWasm: { key: 'espeak-wasm', bytes: 18485010, labelFa: 'واج‌نگار صدای طوطی (espeak-ng)' },
            maxCharsPerChunk: 220,
        },

        /* فهرست سفید ناوبری: نام منطقی -> صفحهٔ واقعی برنامه (window.navigateToPage) */
        pages: {
            home:       { page: 'home',       labelFa: 'صفحهٔ اصلی' },
            learn:      { page: 'learn',      labelFa: 'مسیر یادگیری' },
            quiz:       { page: 'quiz',       labelFa: 'آزمون' },
            review:     { page: 'review',     labelFa: 'مرور و دفتر اشتباه‌ها' },
            lab:        { page: 'mathlab',    labelFa: 'آزمایشگاه ریاضی' },
            games:      { page: 'games',      labelFa: 'بازی‌ها' },
            proofs:     { page: 'proofs',     labelFa: 'اثبات‌ها' },
            solver:     { page: 'solver',     labelFa: 'حل‌گر هوشمند' },
            chatbot:    { page: 'game',       labelFa: 'گفت‌وگو با معلم' },
            profile:    { page: 'profile',    labelFa: 'پروفایل من' },
            challenges: { page: 'challenges', labelFa: 'چالش و لیدربورد' },
            tasks:      { page: 'tasks',      labelFa: 'تکالیف معلم' },
            planner:    { page: 'myplanner',  labelFa: 'برنامه و تسک‌های من' },
            prediction: { page: 'prediction', labelFa: 'گزارش تسلط' },
            olympiad:   { page: 'olympiad',   labelFa: 'المپیاد' },
            scientists: { page: 'others',     labelFa: 'دانشمندان' },
            help:       { page: 'help',       labelFa: 'راهنما' },
            about:      { page: 'about',      labelFa: 'دربارهٔ ما' },
        },
        /* فهرست سفید شروع‌ها: بعد از ناوبری، اولین دکمهٔ موجود کلیک می‌شود */
        starts: {
            quiz:   { page: 'quiz',   labelFa: 'آزمون هوشمند', selectors: ['#smart-quiz-start', '#start-smart-quiz-btn', '.quiz-smart-start'] },
            review: { page: 'review', labelFa: 'مرور امروز',   selectors: ['#review-start-btn', '.review-start-btn', '#ls-review', '#learn-review-btn'] },
            lesson: { page: 'learn',  labelFa: 'درس بعدی',     selectors: ['#duo-next-lesson', '.duo-next-lesson'] },
        },
    };
})();
