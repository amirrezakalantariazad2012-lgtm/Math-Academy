/**
 * voice/config.js — پیکربندی «طوطی زنده» (راند ۳، استریم B)
 *
 * همهٔ پردازش صدا روی دستگاه کاربر است:
 *  - STT: TinyASR (موتور Rust/WASM تلگرام) + بستهٔ en-fa — صدا هرگز به سرور نمی‌رود.
 *  - TTS: Piper fa_IR-reza_ibrahim (فارسی+انگلیسی) با onnxruntime-web + espeak-ng WASM.
 * مدل‌ها فقط با رضایت کاربر، تنبل و با نوار پیشرفت دانلود و در Cache Storage نگه داشته می‌شوند.
 * جزئیات، مجوزها و قرارداد بک‌اند: docs/voice.md
 */
(function () {
    'use strict';
    if (window.ParrotVoiceConfig) return;

    window.ParrotVoiceConfig = {
        /* قرارداد بک‌اند (استریم AI می‌سازد؛ نبودش یعنی حالت آفلاین محلی):
           POST /api/parrot/ask  {text, context:{page, grade, lang, history}}
           -> {reply, action:{type:'navigate'|'start'|'read_aloud'|'none', target}} */
        askEndpoint: '/api/parrot/ask',
        askTimeoutMs: 30000,

        tinyasr: {
            // موتور WASM از صفحهٔ رسمی پروژه (Apache-2.0)؛ تک‌نخی، چون چندنخی به
            // crossOriginIsolated (هدرهای COOP/COEP روی سرور) نیاز دارد — docs/voice.md
            wasmUrls: [
                'https://dkaraush.github.io/tinyasr/web/tinyasr-relaxed.wasm',
                'https://dkaraush.github.io/tinyasr/web/tinyasr.wasm',
            ],
            // بستهٔ فارسی+انگلیسی رسمی (۳۰٬۱۱۱٬۶۳۱ بایت gz) + VAD سیلرو (۱٬۹۳۶٬۸۶۱ بایت gz)
            model: {
                url: 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/en-fa.tzf.gz',
                bytes: 30111631,
                sha256: '026ec5da9f9eede7619f2c18e1fe2766a389dd6368f998572d2edc7cb9e36411',
                labelFa: 'مدل تشخیص گفتار فارسی و انگلیسی (TinyASR)',
            },
            vad: {
                url: 'https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/silero_vad.onnx.gz',
                bytes: 1936861,
                sha256: '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13',
                labelFa: 'تشخیص سکوت و پایان جمله (Silero VAD)',
            },
            sampleRate: 16000,
            // سکوت بعد از متن قطعی = پایان نوبت کاربر
            endOfTurnSilenceMs: 1600,
            maxUtteranceMs: 45000,
        },

        tts: {
            // Piper fa_IR-reza_ibrahim-medium: یک مدل، فارسی+انگلیسی، ۲۲۰۵۰ هرتز
            model: {
                url: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/fa/fa_IR/reza_ibrahim/medium/fa_IR-reza_ibrahim-medium.onnx',
                bytes: 63221984,
                sha256: '2651a4faf8cd2ccc3c66d2bfee165a3513e7ad65aabea99773bb756aab7b51ec',
                labelFa: 'صدای طوطی فارسی و انگلیسی (Piper)',
            },
            modelConfigUrl: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/fa/fa_IR/reza_ibrahim/medium/fa_IR-reza_ibrahim-medium.onnx.json',
            // موتورها از CDN پین‌شده؛ کش HTTP مرورگر نگهشان می‌دارد
            ortModuleUrl: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/ort.wasm.min.mjs',
            ortWasmBase: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/',
            espeakModuleUrl: 'https://cdn.jsdelivr.net/npm/espeak-ng@1.0.2/dist/espeak-ng.js',
            maxCharsPerChunk: 220,
        },

        cacheName: 'parrot-voice-v1',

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
