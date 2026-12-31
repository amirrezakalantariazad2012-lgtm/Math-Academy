/**
 * voice/intents.js — فهم فرمان‌های محلی فارسی/انگلیسی، بدون اینترنت و بدون کلید AI.
 * خالص و بدون DOM تا در Node هم تست شود: window.ParrotIntents / module.exports
 *
 * خروجی match(text) یکی از این‌هاست یا null (یعنی سؤال است؛ برود سراغ بک‌اند):
 *   {type:'navigate', target:'quiz'}        target کلید فهرست سفید config.pages
 *   {type:'start',    target:'quiz'|'review'|'lesson'}
 *   {type:'read_aloud'}  {type:'stop'}  {type:'mute'}  {type:'unmute'}
 *   {type:'greeting'}    {type:'help'}  {type:'math', reply:'…'}
 */
(function (root) {
    'use strict';

    function normalize(text) {
        return String(text || '')
            .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/ة/g, 'ه')
            .replace(/[ً-ٰٟ]/g, '')              // اعراب
            .replace(/‌/g, ' ')                        // نیم‌فاصله
            .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
            .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
            .toLowerCase()
            .replace(/[؟?!.,،؛:«»"']/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    /* کلیدواژهٔ هر بخش؛ ترتیب مهم است (خاص‌ترها اول) */
    const SECTIONS = [
        ['review',     /مرور|دفتر اشتباه|اشتباه ها|فلش کارت/],
        ['quiz',       /آزمون|امتحان|تست بزن|کوئیز|کوییز/],
        ['lab',        /آزمایشگاه|لابراتوار|گراف بکش|رسم نمودار/],
        ['proofs',     /اثبات/],
        ['solver',     /حل گر|ماشین حساب|حل سوال|حل کن.*سوال/],
        ['chatbot',    /چت بات|گفت و گو با معلم|معلم هوش مصنوعی|چت با معلم/],
        ['challenges', /چالش|لیدربورد|رتبه بندی|دوئل/],
        ['games',      /بازی/],
        ['profile',    /پروفایل|حساب من|سرگذر|سوابق من/],
        ['tasks',      /تکلیف|تکالیف/],
        ['planner',    /برنامه ریزی|تسک|برنامه من|پومودورو/],
        ['prediction', /گزارش تسلط|تسلط من|پیش بینی نمره/],
        ['olympiad',   /المپیاد/],
        ['scientists', /دانشمند/],
        ['help',       /راهنما|کمک می خوام|چطور کار می کنه/],
        ['about',      /درباره/],
        ['learn',      /مسیر یادگیری|درس ها|یادگیری|دولینگو|تعیین سطح/],
        ['home',       /صفحه اصلی|خانه|برگرد اول|صفحه اول/],
    ];
    const SECTIONS_EN = [
        ['review', /\breview\b|\bmistakes?\b/], ['quiz', /\bquiz\b|\bexam\b|\btest\b/],
        ['lab', /\blab\b|\bgraph\b/], ['proofs', /\bproofs?\b/],
        ['solver', /\bsolver\b|\bcalculator\b/], ['chatbot', /\bchat(bot)?\b|\bteacher\b/],
        ['challenges', /\bchallenges?\b|\bleaderboard\b/], ['games', /\bgames?\b/],
        ['profile', /\bprofile\b/], ['tasks', /\bhomework\b|\btasks?\b/],
        ['learn', /\blearn(ing)?\b|\blessons?\b/], ['home', /\bhome\b/],
    ];

    const NAV_VERB = /برو|باز کن|بازش کن|بیار|ببر|نشون بده|نشان بده|بریم|می خوام برم|وارد شو|open|go to|show me|take me/;
    const START_VERB = /شروع کن|شروعش کن|بزن بریم|آغاز کن|ادامه بده|start|begin|continue/;

    function findSection(t) {
        for (const [key, re] of SECTIONS) if (re.test(t)) return key;
        for (const [key, re] of SECTIONS_EN) if (re.test(t)) return key;
        return null;
    }

    /* حساب سادهٔ آفلاین: «دوازده به علاوه هفت چنده؟» / «12 * 8» — فقط چهار عمل اصلی */
    const NUM_WORDS = {
        'صفر': 0, 'یک': 1, 'دو': 2, 'سه': 3, 'چهار': 4, 'پنج': 5, 'شش': 6, 'هفت': 7,
        'هشت': 8, 'نه': 9, 'ده': 10, 'یازده': 11, 'دوازده': 12, 'سیزده': 13, 'چهارده': 14,
        'پانزده': 15, 'شانزده': 16, 'هفده': 17, 'هجده': 18, 'نوزده': 19, 'بیست': 20,
        'سی': 30, 'چهل': 40, 'پنجاه': 50, 'شصت': 60, 'هفتاد': 70, 'هشتاد': 80, 'نود': 90, 'صد': 100,
    };
    function faNum(n) {
        const s = String(Math.round(n * 1000) / 1000);
        return s.replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]).replace('.', '٫').replace('-', 'منفی ');
    }
    function tryMath(t) {
        let s = ' ' + t + ' ';
        for (const [w, v] of Object.entries(NUM_WORDS)) s = s.split(' ' + w + ' ').join(' ' + v + ' ');
        s = s.replace(/به علاوه|جمع|\+/g, '+').replace(/منهای|تفریق|−/g, '-')
             .replace(/ضرب در|ضربدر|×|\*/g, '*').replace(/تقسیم بر|÷|\//g, '/')
             .replace(/چنده|چند می شه|مساوی|برابر|حاصل|جواب/g, ' ').trim();
        const sq = s.match(/جذر\s*(\d+(?:\.\d+)?)/);
        if (sq) {
            const n = parseFloat(sq[1]);
            return `جذر ${faNum(n)} می‌شود ${faNum(Math.sqrt(n))}.`;
        }
        const m = s.match(/^(-?\d+(?:\.\d+)?)\s*([+\-*/])\s*(-?\d+(?:\.\d+)?)$/);
        if (!m) return null;
        const a = parseFloat(m[1]), b = parseFloat(m[3]);
        if (m[2] === '/' && b === 0) return 'تقسیم بر صفر تعریف نشده است!';
        const r = m[2] === '+' ? a + b : m[2] === '-' ? a - b : m[2] === '*' ? a * b : a / b;
        const opFa = { '+': 'به‌علاوهٔ', '-': 'منهای', '*': 'ضرب‌در', '/': 'تقسیم‌بر' }[m[2]];
        return `${faNum(a)} ${opFa} ${faNum(b)} می‌شود ${faNum(r)}.`;
    }

    function match(rawText) {
        const t = normalize(rawText);
        if (!t) return null;

        if (/^(سلام|درود|هی|hello|hi|hey)( |$)/.test(t) && t.length < 30) return { type: 'greeting' };
        if (/ساکت|بس کن|دیگه نخون|صدا رو قطع کن|بی صدا|mute|be quiet|shut up/.test(t)) return { type: 'mute' };
        if (/صدا رو وصل کن|صدا دار شو|unmute/.test(t)) return { type: 'unmute' };
        if (/^(توقف|وایسا|صبر کن|stop|wait)$/.test(t)) return { type: 'stop' };
        if (/چی می تونی|چه کارایی|فرمان ها|دستورها|what can you do/.test(t)) return { type: 'help' };
        if (/بلند بخون|برام بخون|این صفحه رو بخون|متن رو بخون|read (it|this|aloud)/.test(t)) return { type: 'read_aloud' };

        const section = findSection(t);
        if (section && START_VERB.test(t)) {
            if (section === 'quiz') return { type: 'start', target: 'quiz' };
            if (section === 'review') return { type: 'start', target: 'review' };
            if (section === 'learn') return { type: 'start', target: 'lesson' };
            return { type: 'navigate', target: section };
        }
        if (/درس بعدی|ادامه درس|ادامه بده/.test(t)) return { type: 'start', target: 'lesson' };
        if (section && (NAV_VERB.test(t) ||
            (t.split(' ').length <= 5 && !/چطور|چرا|چیه|چنده|یعنی چه/.test(t)))) {
            return { type: 'navigate', target: section };
        }

        const math = tryMath(t);
        if (math) return { type: 'math', reply: math };
        return null;
    }

    const api = { match, normalize, tryMath };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.ParrotIntents = api;
})(typeof window !== 'undefined' ? window : null);
