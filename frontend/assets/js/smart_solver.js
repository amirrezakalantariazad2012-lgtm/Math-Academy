/**
 * ماشین حساب هوشمند مطالب — Smart Content Calculator (per-grade tools + Hybrid solver)
 * Uses /api/math/compute (Python math_engine, no eval).
 */
/* ═══ ابزارهای خالص (بدون DOM) — آزمون‌شده در scripts/solver_check ═══ */
function normalizeSolverDigits(text) {
    const fa = '۰۱۲۳۴۵۶۷۸۹', ar = '٠١٢٣٤٥٦٧٨٩';
    return String(text ?? '')
        .replace(/[۰-۹]/g, (ch) => String(fa.indexOf(ch)))
        .replace(/[٠-٩]/g, (ch) => String(ar.indexOf(ch)));
}

/* همهٔ پارامترهای عددی/متنی: ارقام فارسی و عربی، ممیز «٫»، جداکنندهٔ «٬»، منفی/ضرب/تقسیم فارسی */
function normalizeSolverParam(value) {
    if (typeof value !== 'string') return value;
    return normalizeSolverDigits(value)
        .replace(/٫/g, '.')
        .replace(/٬/g, '')
        .replace(/−/g, '-')
        .replace(/×/g, '*')
        .replace(/÷/g, '/')
        .replace(/[،؛]/g, ',');
}

function normalizeSolverParams(value) {
    if (typeof value === 'string') return normalizeSolverParam(value);
    if (Array.isArray(value)) return value.map(normalizeSolverParams);
    if (value && typeof value === 'object') {
        const out = {};
        Object.keys(value).forEach((k) => { out[k] = normalizeSolverParams(value[k]); });
        return out;
    }
    return value;
}

/* متن AI/محلی پیش از رندر: نشانه‌گذاری خطرناک (script/img/onerror…) حذف می‌شود */
function sanitizeSolverText(text) {
    return normalizeSolverDigits(String(text ?? ''))
        .replace(/<\s*(script|iframe|object|embed|svg|img|style|link)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
        .replace(/<\s*\/?\s*(script|iframe|object|embed|svg|img|style|link)\b[^>]*>/gi, '')
        .replace(/\son[a-z]+\s*=/gi, ' ');
}

/* ارزیاب امن عبارت عددی (بدون eval): + - * / ^ پرانتز و sqrt/cbrt/root(x,n) */
function solverEvalNumber(src) {
    const s = String(src).replace(/\s+/g, '');
    let pos = 0;
    const bad = () => { throw new Error('bad expression'); };
    const peek = () => s[pos];
    function num() {
        const m = /^[0-9]*\.?[0-9]+/.exec(s.slice(pos));
        if (!m) bad();
        pos += m[0].length;
        return parseFloat(m[0]);
    }
    function primary() {
        if (peek() === '(') {
            pos += 1;
            const v = expr();
            if (peek() !== ')') bad();
            pos += 1;
            return v;
        }
        if (peek() === '-') { pos += 1; return -primary(); }
        const fn = /^(sqrt|cbrt|root)\(/.exec(s.slice(pos));
        if (fn) {
            pos += fn[0].length;
            const v = expr();
            let n = 2;
            if (fn[1] === 'cbrt') n = 3;
            if (fn[1] === 'root') {
                if (peek() !== ',') bad();
                pos += 1;
                n = num();
            }
            if (peek() !== ')') bad();
            pos += 1;
            if (!(n > 0)) bad();
            if (v < 0 && n % 2 === 0) bad();
            if (fn[1] === 'cbrt') return Math.cbrt(v);
            return v < 0 && n % 2 === 1 ? -Math.pow(-v, 1 / n) : Math.pow(v, 1 / n);
        }
        return num();
    }
    function pow() {
        const base = primary();
        if (peek() === '^') { pos += 1; return Math.pow(base, unary()); }
        return base;
    }
    function unary() { return peek() === '-' ? (pos += 1, -unary()) : pow(); }
    function term() {
        let v = unary();
        while (peek() === '*' || peek() === '/') {
            const op = s[pos];
            pos += 1;
            const r = unary();
            v = op === '*' ? v * r : v / r;
        }
        return v;
    }
    function expr() {
        let v = term();
        while (peek() === '+' || peek() === '-') {
            const op = s[pos];
            pos += 1;
            const r = term();
            v = op === '+' ? v + r : v - r;
        }
        return v;
    }
    const v = expr();
    if (pos !== s.length || !Number.isFinite(v)) bad();
    return v;
}

/* √(…) → sqrt(…)، ∛(…) → cbrt(…)، √9 → sqrt(9) */
function replaceRadicalSymbols(src) {
    let s = String(src);
    const names = { '√': 'sqrt', '∛': 'cbrt' };
    for (let pass = 0; pass < 12; pass += 1) {
        const i = s.search(/[√∛]/);
        if (i < 0) return s;
        const fn = names[s[i]];
        let k = i + 1;
        let token;
        if (s[k] === '(') {
            let depth = 0;
            for (; k < s.length; k += 1) {
                if (s[k] === '(') depth += 1;
                else if (s[k] === ')') { depth -= 1; if (!depth) break; }
            }
            if (depth !== 0) return null;
            token = s.slice(i + 1, k + 1);
        } else {
            const m = /^\d+(?:\.\d+)?/.exec(s.slice(k));
            if (!m) return null;
            k = i + m[0].length;
            token = '(' + m[0] + ')';
        }
        s = s.slice(0, i) + fn + token + s.slice(k + 1);
    }
    return null;
}

function parseRadicalInput(raw) {
    let shown = normalizeSolverDigits(String(raw || '').trim()).replace(/\s+/g, '');
    if (!shown) return null;
    const pretty = shown
        .replace(/sqrt\(/gi, '√(')
        .replace(/cbrt\(/gi, '∛(')
        .replace(/\*/g, '×');
    let s = replaceRadicalSymbols(shown.replace(/−/g, '-').replace(/×/g, '*').replace(/÷/g, '/'));
    if (!s) return null;
    let value;
    try { value = solverEvalNumber(s); } catch (_) { return null; }
    const steps = [];
    const m = /^(sqrt|cbrt)\(([^()]+)\)$/.exec(s);
    if (m && !/sqrt|cbrt/.test(m[2])) {
        try {
            const inner = solverEvalNumber(m[2]);
            const isCube = m[1] === 'cbrt';
            const sign = isCube ? '∛' : '√';
            const innerTxt = m[2].replace(/\*/g, '×');
            // اگر داخل رادیکال یک عدد ساده نیست (مثل 2×2)، گام «اول داخل را حساب کن» نشان داده می‌شود
            if (!/^\d+(?:\.\d+)?$/.test(m[2])) steps.push('اول داخل رادیکال را حساب کن: ' + innerTxt + ' = ' + String(inner));
            const k = isCube ? Math.cbrt(inner) : Math.sqrt(inner);
            const kr = Math.round(k);
            if (Number.isFinite(k) && Math.abs(k - kr) < 1e-9 && Math.pow(kr, isCube ? 3 : 2) === inner && kr >= 0) {
                steps.push(sign + String(inner) + ' = ' + String(kr) + '، چون ' + (isCube ? kr + ' × ' + kr + ' × ' + kr : kr + ' × ' + kr) + ' = ' + String(inner));
            } else {
                steps.push(sign + String(inner) + ' ≈ ' + value.toFixed(4));
            }
        } catch (_) { /* گام میانی ممکن نبود */ }
    }
    return { label: pretty, value, steps };
}

function parseAnswerValues(raw) {
    const s = normalizeSolverParam(String(raw ?? ''))
        .replace(/\\frac\{(-?\d+)\}\{(-?\d+)\}/g, ' $1/$2 ')
        .replace(/\$|\\text\{[^}]*\}/g, ' ');
    const vals = [];
    const rest = s.replace(/(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)/g, (m, a, b) => {
        const d = parseFloat(b);
        if (d) vals.push(parseFloat(a) / d);
        return ' ';
    });
    rest.replace(/(-?\d+(?:\.\d+)?)/g, (m, n) => { vals.push(parseFloat(n)); return m; });
    return vals;
}

function solverValuesClose(x, y, decimals) {
    if (Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(x), Math.abs(y))) return true;
    // جوابِ گردشدهٔ دانش‌آموز (حداکثر ۴ رقم اعشار) وقتی جواب دقیق در آن دقت نمی‌گنجد
    if (decimals >= 0 && decimals <= 4 && Number.isFinite(y)) {
        const half = 0.5 * Math.pow(10, -decimals) + 1e-12;
        return Math.abs(x - y) <= half && Math.abs(y - Number(y.toFixed(decimals))) > 1e-9;
    }
    return false;
}

function compareStudentAnswer(studentRaw, answerText) {
    const ans = String(answerText ?? '').trim();
    if (!ans) return { status: 'unknown' };
    const bare = ans.replace(/\\frac\{(-?\d+)\}\{(-?\d+)\}/g, ' $1/$2 ').replace(/[a-zA-Z]\s*=\s*/g, ' ');
    if (/[a-zA-Z\\]/.test(bare)) return { status: 'unknown' };
    const uniq = (arr) => arr.filter((v, i) => arr.indexOf(v) === i);
    const exp = uniq(parseAnswerValues(bare).filter(Number.isFinite));
    if (!exp.length) return { status: 'unknown' };
    const raw = String(studentRaw ?? '').trim();
    if (!raw) return { status: 'empty', expected: exp };
    const parts = normalizeSolverDigits(raw).split(/[,;،؛]|\s+یا\s+|\s+و\s+/).map((s) => s.trim()).filter(Boolean);
    const got = [];
    const dec = [];
    parts.forEach((part) => {
        const m = /^-?\d+\.(\d+)$/.exec(part);
        dec.push(m ? m[1].length : -1);
        got.push(parseAnswerValues(part)[0]);
    });
    if (!got.length || got.some((v) => !Number.isFinite(v))) return { status: 'unknown', expected: exp };
    const hit = (g, d) => exp.some((e) => solverValuesClose(g, e, d));
    const ok = got.every((g, i) => hit(g, dec[i])) && exp.every((e) => got.some((g, i) => solverValuesClose(g, e, dec[i])));
    if (ok) return { status: 'correct', expected: exp };
    if (got.some((g, i) => hit(g, dec[i]))) return { status: 'partial', expected: exp };
    return { status: 'wrong', expected: exp };
}

/* تایمرهای جلسهٔ راهنما — با خروج از صفحه/بازکردن صفحهٔ دیگر پاک می‌شوند */
const SOLVER_GUIDED_TIMERS = new Set();
function solverGuidedTimeout(fn, ms) {
    const id = setTimeout(() => { SOLVER_GUIDED_TIMERS.delete(id); fn(); }, ms);
    SOLVER_GUIDED_TIMERS.add(id);
    return id;
}
function clearSolverGuidedTimers() {
    SOLVER_GUIDED_TIMERS.forEach((id) => clearTimeout(id));
    SOLVER_GUIDED_TIMERS.clear();
}

function initSmartSolverInteractions() {
    const dashboard = document.getElementById('solver-dashboard');
    const container = document.getElementById('solver-module-container');
    const backBtn = document.getElementById('solver-back');
    if (!dashboard || !container) return;
    clearSolverGuidedTimers();
    let topicSeq = 0;

    let solverAiModel = '';
    const userIdForAi = typeof getQuizUserId === 'function' ? getQuizUserId() : null;
    if (userIdForAi) {
        fetch(`/api/chat/status?user_id=${userIdForAi}`)
            .then(r => r.json())
            .then(d => { solverAiModel = d.model || ''; })
            .catch(() => {});
    }

    const AI_GUEST_MSG = 'برای استفاده از هوش مصنوعی باید با حساب کاربری وارد شوید و اتصال اینترنت داشته باشید.';

    function isAiGuestLocked() {
        return typeof isGuestUser === 'function' && isGuestUser();
    }

    function isAiBlocked() {
        if (isAiGuestLocked()) return true;
        if (window.OfflineSync && !window.OfflineSync.isOnline()) return true;
        return false;
    }

    const AI_OFFLINE_MSG = 'اتصال اینترنت برقرار نیست. حل هوشمند دنباله پس از اتصال مجدد فعال می‌شود.';
    const SEQUENCE_ACTIONS = new Set(['sequence_formula', 'sequence_nth']);

    /* ═══════════════ راند ۳۸: ماشین حساب هوشمند مطالب — معماری Hybrid ═══════════════
       جریان: تحلیل سؤال → کش (کلاینت/سرور) → AI → موتور الگوریتمی محلی → بانک دانش
       • timeout مشخص با AbortController — UI هیچ‌وقت گیر نمی‌کند
       • آفلاین: فوراً مسیر محلی — بدون انتظار برای خطای شبکه
       • هیچ پیام فنی (500/Timeout/API Error) به دانش‌آموز نشان داده نمی‌شود */

    const SOLVER_HTTP_TIMEOUT_MS = 32000;          // سقف کل درخواست
    const CLIENT_CACHE_KEY = 'solver_client_cache_v1';
    const CLIENT_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;  // ۷ روز

    function latinDigits(text) {
        const fa = '۰۱۲۳۴۵۶۷۸۹';
        const ar = '٠١٢٣٤٥٦٧٨٩';
        return String(text)
            .replace(/[۰-۹]/g, ch => String(fa.indexOf(ch)))
            .replace(/[٠-٩]/g, ch => String(ar.indexOf(ch)));
    }

    // راند ۷: هر موضوع فقط برای پایه‌هایی که در سرفصل کتاب دارند نمایش داده می‌شود
    const topics = [
        { id: 'numbers', icon: '🔢', title: 'اعداد اول و کسرها', description: 'ب.م.م، ک.م.م، عوامل اول و کسرهای دقیق', grades: ['7', '8'] },
        { id: 'primes', icon: '🔑', title: 'اعداد اول', description: 'مقسوم‌علیه‌ها و اعداد با ب.م.م ۱ نسبت به x که کوچکتر از y', grades: ['8'] },
        { id: 'algebra', icon: '🧮', title: 'جبر و معادلات', description: 'معادلات خطی و درجه دوم و تجزیه جبری', grades: ['8', '9'] },
        { id: 'powers', icon: '⚡', title: 'توان و ریشه', description: 'عبارات توان‌دار، جذر، ریشه n ام و نمایش رادیکالی روی محور', grades: ['7', '8', '9'] }, // راند ۴۰: فصل ۷ کتاب هفتم «توان و جذر» است
        { id: 'polygons', icon: '⬡', title: 'چندضلعی‌ها', description: 'ویژگی‌ها، زیرمجموعه‌ها، تقارن و رسم شکل', grades: ['7', '8'] },
        { id: 'sequences', icon: '🔗', title: 'الگوها و دنباله', description: 'تشخیص الگوی حسابی یا هندسی و جمله n ام', aiOnly: true, grades: ['7', '9'] },
        { id: 'pythagorean', icon: '📐', title: 'قضیه فیثاغورس', description: 'محاسبه وتر و اضلاع مثلث قائم', grades: ['8'] },
        { id: 'probability', icon: '🎲', title: 'احتمال و ترکیبیات', description: 'احتمال، ترکیب، جایگشت و اجتماع', grades: ['7', '8', '9'] },
        { id: 'vectors', icon: '📍', title: 'بردارها و هندسه', description: 'جمع، ضرب داخلی، زاویه و تصویر بردار', grades: ['7', '8'] }, // راند ۴۰: فصل ۸ کتاب هفتم «بردار و مختصات» است (فقط جمع/تفریق/طول)
        { id: 'triangle', icon: '⚛️', title: 'هندسه مثلث و دایره', description: 'نوع مثلث، زوایای دایره و طول کمان', grades: ['8', '9'] },
        { id: 'coordinates', icon: '🗺️', title: 'مختصات و فاصله', description: 'فاصله دو نقطه و نقطه میانی در صفحه', grades: ['8', '9'] },
        { id: 'statistics', icon: '📊', title: 'آمار', description: 'جدول فراوانی، میانگین و تکمیل جدول ناقص', grades: ['7', '8', '9'] },
        { id: 'percent', icon: '📈', title: 'درصد و نسبت', description: 'درصد تغییر بین دو مقدار', grades: ['7'] },
        /* ═══ راند ۳۶: ابزارهای اختصاصی پایهٔ ۷ — تفکیک واقعی پایه‌ها ═══ */
        { id: 'integers', icon: '➕', title: 'اعداد صحیح', description: 'چهار عمل با عددهای علامت‌دار، گام‌به‌گام با قانون علامت‌ها', grades: ['7'] },
        { id: 'proportion', icon: '🧩', title: 'تناسب', description: 'حل تناسب با ضربدرعرضی و یک مجهول', grades: ['7'] },
        { id: 'perimeter-area', icon: '📐', title: 'محیط و مساحت', description: 'مربع، مستطیل، مثلث، ذوزنقه، متوازی‌الاضلاع و دایره با فرمول', grades: ['7'] },
        /* ═══ راند ۳۷: ابزارهای نو اختصاصی پایهٔ ۷ ═══ */
        { id: 'order-of-ops', icon: '🧭', title: 'ترتیب عملیات', description: 'پرانتز، ضرب‌وتقسیم، جمع‌وتفریق — گام‌به‌گام تا نتیجه', grades: ['7'] },
        { id: 'integer-analysis', icon: '🔎', title: 'تحلیل عدد صحیح', description: 'علامت، قرینه، قدر مطلق، مقسوم‌علیه‌ها و زوج/فرد', grades: ['7'] },
        { id: 'coordinate-point', icon: '🧷', title: 'تقارن و مختصات', description: 'قرینهٔ نقطه نسبت به محور، مبدأ و خط y = x', grades: ['7'] },
        /* ═══ راند ۳۶: ابزارهای اختصاصی پایهٔ ۹ ═══ */
        { id: 'similarity', icon: '⚖️', title: 'تشابه مثلث‌ها', description: 'نسبت تشابه و ضلع مجهول مثلث‌های متشابه', grades: ['9'] },
        { id: 'linear-func', icon: '📉', title: 'تابع خطی', description: 'شیب، عرض مبدأ و معادلهٔ خط از دو نقطه', grades: ['9'] },
        { id: 'sys-linear', icon: '🔀', title: 'سیستم معادلات خطی', description: 'دو معادله، دو مجهول با روش حذف گام‌به‌گام', grades: ['9'] },
        /* ═══ راند ۳۷: ابزارهای نو اختصاصی پایهٔ ۹ ═══ */
        { id: 'congruence', icon: '🧬', title: 'هم‌نهشتی و استدلال', description: 'حالت‌های ض‌ض‌ض، ض‌ز‌ض، ز‌ض‌ز و چرا زا‌زا فقط تشابه است', grades: ['9'] },
        { id: 'identities', icon: '🪄', title: 'اتحادها', description: 'مربع، مزدوج، مکعب و تفاضل مربع‌ها با گسترش گام‌به‌گام', grades: ['9'] },
        { id: 'rational', icon: '➗', title: 'عبارت‌های گویا', description: 'جمع، تفریق، ضرب و تقسیم کسرهای جبری با ساده‌سازی', grades: ['9'] },
        { id: 'line-slope', icon: '📏', title: 'شیب و معادلهٔ خط', description: 'شیب، خط موازی و خط عمود بر خط داده‌شده', grades: ['9'] },
        /* ═══ راند ۲۴: ابزارهای ویژهٔ سمپاد — فقط برای دانش‌آموز سمپاد ═══
           راند ۴۰: شناسه‌ها با SOLVER_MODULES سرور هم‌تراز شدند
           (sampad-patterns / sampad-identities / sampad-sets-fn) تا پنل معلم و فصل کار کند */
        { id: 'sampad-patterns', icon: '🏅', title: 'سمپاد: الگو و استدلال', description: 'کشف الگو، تحلیل عوامل اول، ب.م.م و ک.م.م پیشرفته', sampad: true, aiOnly: true, grades: ['7'] },
        { id: 'sampad-identities', icon: '🏅', title: 'سمپاد: اتحاد و توان', description: 'اتحاد مربع/مزدوج/مکعب، قانون‌های توان و محاسبات ذهنی', sampad: true, aiOnly: true, grades: ['8'] },
        { id: 'sampad-sets-fn', icon: '🏅', title: 'سمپاد: مجموعه و تابع', description: 'عمل‌های مجموعه‌ای، فرمول شمول، تابع خطی و احتمال', sampad: true, aiOnly: true, grades: ['9'] },
    ];

    /* راند ۳۴: مبحث فعال — برای معلم context-aware ابزارها */
    let activeTopicObj = null;

    // راند ۷: فیلتر پایه‌ای — کاربر فقط موضوعات پایهٔ خودش را می‌بیند (ادمین همه)
    function solverGrade() {
        try {
            const st = (typeof getUserAppState === 'function') ? (getUserAppState() || {}) : {};
            const g = String((st.learning && st.learning.grade) || (st.profile && st.profile.grade) || '');
            return ['7', '8', '9'].includes(g) ? g : '8';
        } catch (_) { return '8'; }
    }

    function topicsForGrade() {
        const g = solverGrade();
        const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
        const isAdmin = !!(user && user.username === 'admin');
        /* راند ۲۴: مبحث‌های سمپاد فقط برای دانش‌آموز سمپاد (ادمین همه را می‌بیند) */
        const isSampad = !!(user && (user.is_sampad === true || user.is_sampad === 1 || String(user.is_sampad) === 'true'));
        const list = Array.isArray(topics) ? topics : [];
        return list.filter(t => isAdmin
            || (!t.grades || t.grades.includes(g)) && (!t.sampad || isSampad || isAdmin));
    }

    function normalizeListInput(text) {
        return latinDigits(String(text || ''))
            .replace(/،/g, ',')
            .replace(/;/g, ',');
    }

    async function api(action, params, options = {}) {
        if (typeof waitForAppReady === 'function') {
            const ready = await waitForAppReady();
            if (!ready) throw new Error('برنامه هنوز در حال راه‌اندازی است. چند لحظه صبر کنید.');
        }
        const userId = typeof getQuizUserId === 'function' ? getQuizUserId() : null;
        // همهٔ پارامترها (expr، a، b، c، x، بردارها، n، text…) با یک نرمال‌ساز واحد
        const payload = normalizeSolverParams({ ...params });
        let res, data;
        try {
            /* راند ۳۸: timeout واقعی با AbortController — درخواست AI هرگز UI را گیر نمی‌اندازد.
               درخواست AI طولانی‌تر از محاسبهٔ محلی است (۲۵ ثانیه) */
            const timeoutMs = options.useAi || SEQUENCE_ACTIONS.has(action) ? 28000 : 15000;
            res = await fetchWithTimeout('/api/math/compute', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action, params: payload, user_id: userId, use_ai: !!options.useAi }),
            }, timeoutMs);
            data = await res.json();
        } catch (e) {
            // خطای شبکه/timeout — پیام دوست‌داشتنی، بدون جزئیات فنی
            throw new Error('اتصال به موتور حل برقرار نشد؛ چند لحظه بعد دوباره امتحان کن.');
        }
        if (!data.ok) throw new Error(data.error || 'خطا در محاسبه');
        return { text: data.result, format: data.format || 'text', source: data.source || 'engine', model: data.model || '', mode: data.mode || '' };
    }

    function setResult(box, out) {
        box.innerHTML = out.format === 'html'
            ? out.text
            : `<div class="solver-answer solver-answer--fa-only"><span class="solver-answer-fa"></span></div>`;
        if (out.format !== 'html') {
            box.querySelector('.solver-answer-fa').textContent = out.text;
        } else {
            box.classList.toggle('solver-result--ai', out.source === 'ai');
            box.querySelectorAll('.solver-ai-body').forEach(el => {
                const raw = el.textContent;
                if (typeof QuizMath !== 'undefined' && QuizMath.formatText && raw) {
                    el.innerHTML = QuizMath.formatText(raw);
                }
            });
            if (typeof renderMathInContainer === 'function') {
                renderMathInContainer(box);
            }
        }
    }

    /* ═══════ راند ۳۸: زیرساخت حل هوشمند آزاد ═══════ */

    // کش کلاینت — سؤال تکراری بی‌درنگ جواب می‌گیرد (حتی آفلاین)
    function clientCacheRead(key) {
        try {
            const all = JSON.parse(localStorage.getItem(CLIENT_CACHE_KEY) || '{}');
            const hit = all[key];
            if (!hit || Date.now() - hit.ts > CLIENT_CACHE_TTL_MS) return null;
            return hit.result;
        } catch (_) { return null; }
    }
    function clientCacheWrite(key, result) {
        try {
            const all = JSON.parse(localStorage.getItem(CLIENT_CACHE_KEY) || '{}');
            all[key] = { ts: Date.now(), result };
            const keys = Object.keys(all);
            while (keys.length > 120) delete all[keys.shift()];
            localStorage.setItem(CLIENT_CACHE_KEY, JSON.stringify(all));
        } catch (_) { /* storage پر یا غیرفعال — بی‌اهمیت */ }
    }
    function clientCacheKey(grade, text) {
        let h = 5381;
        const s = String(grade) + '|' + String(text || '').trim().toLowerCase();
        for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
        return String(h);
    }

    // fetch با timeout واقعی (AbortController) — UI هرگز گیر نمی‌کند
    async function fetchWithTimeout(url, options = {}, timeoutMs = SOLVER_HTTP_TIMEOUT_MS) {
        const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
        try {
            return await fetch(url, { ...options, signal: ctrl ? ctrl.signal : undefined });
        } finally {
            if (timer) clearTimeout(timer);
        }
    }

    const MSG_NETWORK_SOFT = 'ارتباط شبکه در دسترس نیست؛ پاسخ با موتور حل داخلی آماده شد.';
    const MSG_LOCAL_MODE = 'پاسخ با موتور حل داخلی آماده شد.';
    const MSG_AI_MODE = '';

    // تشخیص وضعیت — OfflineSync (نه فقط navigator.onLine) + وضعیت AI از سرور
    let aiStatusCache = { ts: 0, data: null };
    async function solverStatus(force = false) {
        const now = Date.now();
        if (!force && aiStatusCache.data && now - aiStatusCache.ts < 30000) {
            return aiStatusCache.data;
        }
        try {
            const res = await fetchWithTimeout('/api/solver/status', {}, 6000);
            const data = await res.json();
            if (data && data.ok) {
                aiStatusCache = { ts: now, data };
                return data;
            }
        } catch (_) { /* آفلاین */ }
        const fb = { ok: true, ai: { configured: false, available: false, offline: true } };
        aiStatusCache = { ts: now, data: fb };
        return fb;
    }

    function isOffline() {
        if (window.OfflineSync && typeof window.OfflineSync.isOnline === 'function') {
            return !window.OfflineSync.isOnline();
        }
        return typeof navigator !== 'undefined' && navigator.onLine === false;
    }

    // حل سؤال آزاد با معماری Hybrid — همیشه خروجی دوست‌داشتنی می‌دهد
    async function solveSmart(grade, text) {
        const offline = isOffline();
        const cKey = clientCacheKey(grade, text);
        if (offline) {
            const cached = clientCacheRead(cKey);
            if (cached) return { ...cached, mode: 'cache', offline: true };
            // آفلاین بدون کش → مستقیم محلی (سرور دسکتاپ محلی است؛ درخواست سریع)
        }
        const payload = { text, grade, user_id: (typeof getQuizUserId === 'function' ? getQuizUserId() : 0) || 0 };
        try {
            const res = await fetchWithTimeout('/api/solver/solve', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            const data = await res.json();
            if (res.status === 403 && data && data.exam_locked) {
                return { ok: false, exam_locked: true,
                    friendly: 'آزمون در جریان است؛ اول آزمون را تمام یا خارج شو' };
            }
            if (data && data.ok) {
                if (data.mode === 'ai' || data.mode === 'local_algorithm' || data.mode === 'local_database') {
                    clientCacheWrite(cKey, data);
                }
                return data;
            }
            // خطای منطقی (مثل «پایه را انتخاب کن») — پیام دوست‌داشتنی سرور
            return { ok: false, friendly: data.error || 'فعلاً نتوانستم این را حل کنم.' };
        } catch (e) {
            // شبکه/timeout — پیام نرم + تلاش برای کش
            const cached = clientCacheRead(cKey);
            if (cached) return { ...cached, mode: 'cache', offline: true };
            return { ok: false, friendly: MSG_NETWORK_SOFT };
        }
    }

    function modeBadge(mode, offline) {
        if (mode === 'ai') return '<span class="solver-mode-badge solver-mode-badge--ai">🤖 حل با هوش مصنوعی</span>';
        if (mode === 'cache') return `<span class="solver-mode-badge solver-mode-badge--cache">💾 ${offline ? 'از حافظهٔ برنامه (آفلاین)' : 'از حافظهٔ هوشمند'}</span>`;
        if (mode === 'local_database') return '<span class="solver-mode-badge solver-mode-badge--local">📚 بانک دانش داخلی</span>';
        if (mode === 'guidance') return '<span class="solver-mode-badge solver-mode-badge--local">🧭 راهنمای یادگیری</span>';
        return `<span class="solver-mode-badge solver-mode-badge--local">⚙️ ${MSG_LOCAL_MODE}</span>`;
    }

    // رندر خروجی استاندارد Hybrid — جواب + گام‌های بازشدنی + نردبان hint + اشتباهات رایج
    function renderSmartResult(host, data, opts = {}) {
        const esc = escapeHtmlStr;
        // متن‌های AI/محلی هرگز HTML خام نیستند: نشانه‌گذاری خطرناک پاک می‌شود و رندر
        // فقط از QuizMath.formatText (escape + تبدیل ریاضی) یا حداقل escape می‌گذرد.
        const fmt = (t) => {
            const clean = sanitizeSolverText(t == null ? '' : String(t));
            try {
                if (typeof QuizMath !== 'undefined' && typeof QuizMath.formatText === 'function') {
                    return QuizMath.formatText(clean);
                }
            } catch (_) { /* خروجیِ escape‌شدهٔ زیر */ }
            return esc(clean);
        };
        const faDigit = (n) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[d]);
        const steps = Array.isArray(data.steps) ? data.steps.filter(Boolean) : [];
        const hints = Array.isArray(data.hints) ? data.hints.filter(Boolean) : [];
        const mistakes = Array.isArray(data.commonMistakes) ? data.commonMistakes.filter(Boolean) : [];
        const ok = !!data.ok;
        const diffClass = ['easy', 'medium', 'hard'].includes(data.difficulty) ? data.difficulty : '';
        const diffFa = { easy: 'آسان', medium: 'متوسط', hard: 'چالشی' };
        let notice = ok ? '' : (data.exam_locked
            ? 'آزمون در جریان است؛ اول آزمون را تمام یا خارج شو'
            : (data.userMessage || data.error || data.friendly || 'این سؤال هنوز در بانک ما نیست؛ بیا با هم حلش کنیم.'));
        const badge = modeBadge(data.mode);
        if (String(notice).replace(/<[^>]+>/g, '').trim() === badge.replace(/<[^>]+>/g, '').trim()) notice = '';
        const hasSolution = ok && !!(data.answer || steps.length);
        const guided = !!(opts.guided && hasSolution);
        host.innerHTML = `
            <div class="smart-result ${ok ? '' : 'smart-result--guidance'}">
                <div class="smart-result__head">
                    <div class="smart-result__meta">
                        <span class="smart-chip">${esc(data.topicFa || data.topic || 'سؤال آزاد')}</span>
                        ${diffClass ? `<span class="smart-chip smart-chip--${esc(diffClass)}">${diffFa[diffClass]}</span>` : ''}
                        ${badge}
                    </div>
                    ${opts.offline && ok ? '<span class="smart-offline-note">این بار بدون هوش مصنوعی حل شد — با موتور دقیق داخلی.</span>' : ''}
                </div>
                ${notice ? `<div class="smart-result__notice" ${data.exam_locked ? 'role="alert"' : ''}>${esc(notice)}${data.exam_locked ? ' <button type="button" class="proof-action-btn smart-exam-lock-back" style="min-height:44px">بازگشت به آزمون</button>' : ''}</div>` : ''}
                <div class="smart-try" ${guided ? '' : 'hidden'}></div>
                <div class="smart-result__solution" ${guided ? 'hidden' : ''}></div>
            </div>`;

        host.querySelector('.smart-exam-lock-back')?.addEventListener('click', () => {
            if (typeof window.navigateToPage === 'function') window.navigateToPage('quiz');
        });
        const sol = host.querySelector('.smart-result__solution');
        sol.innerHTML = `
            ${data.answer ? '<div class="smart-result__answer"><span class="smart-result__label">جواب</span><div class="smart-result__answer-value"></div></div>' : ''}
            <div class="smart-result__steps"></div>
            ${data.explanation ? '<div class="smart-result__explain"></div>' : ''}
            ${mistakes.length ? '<details class="smart-result__mistakes"><summary>اشتباه‌های رایج</summary><ul></ul></details>' : ''}`;
        if (data.answer) sol.querySelector('.smart-result__answer-value').innerHTML = fmt(data.answer);
        const stepsBox = sol.querySelector('.smart-result__steps');
        steps.forEach((s, i) => {
            const el = document.createElement('div');
            el.className = 'smart-result__step';
            el.innerHTML = `<span class="smart-result__step-num">${faDigit(i + 1)}</span><div class="smart-result__step-text">${fmt(s)}</div>`;
            stepsBox.appendChild(el);
        });
        if (data.explanation) sol.querySelector('.smart-result__explain').innerHTML = fmt(data.explanation);
        if (mistakes.length) {
            const ul = sol.querySelector('ul');
            mistakes.forEach((m) => { const li = document.createElement('li'); li.innerHTML = fmt(m); ul.appendChild(li); });
        }
        if (typeof renderMathInContainer === 'function') {
            try { renderMathInContainer(host); } catch (_) { /* رندر ریاضی اختیاری است */ }
        }

        const tryBox = host.querySelector('.smart-try');
        const reveal = () => {
            sol.hidden = false;
            const ladder = tryBox.querySelector('.smart-try__ladder');
            if (ladder) ladder.remove();
            const inp = tryBox.querySelector('.smart-try__input');
            if (inp) inp.disabled = true;
        };
        if (!guided) return;

        /* کارتِ «اول خودت امتحان کن» — نقش معلم پیش از ماشین‌حساب */
        const hintOf = (lv) => hints[lv] || steps[lv] || hints[0] || steps[0] || '';
        const titles = ['از کجا شروع کنم؟', 'نکتهٔ کلیدی'];
        tryBox.innerHTML = `
            <div class="smart-try__head">بیا با هم حل کنیم — اول خودت!</div>
            <p class="smart-try__prompt"><b>اول خودت امتحان کن:</b> پیش از دیدن جواب، جواب خودت را بنویس (عدد یا کسر؛ برای چند جواب با ویرگول جدا کن).</p>
            <div class="smart-try__row">
                <input class="smart-try__input" dir="ltr" inputmode="text" autocomplete="off" aria-label="جواب خودت" placeholder="جواب تو؟">
                <button type="button" class="proof-action-btn smart-try__check">بررسی جواب من</button>
            </div>
            <p class="smart-try__feedback" hidden></p>
            <div class="smart-try__hints"></div>
            <div class="smart-try__ladder">
                <span class="smart-try__ladder-title">راهنمایی می‌خواهی؟ یکی‌یکی باز کن:</span>
                <button type="button" class="smart-try__hint-btn" data-lv="0" ${hintOf(0) ? '' : 'hidden'}>۱) ${titles[0]}</button>
                <button type="button" class="smart-try__hint-btn" data-lv="1" ${hintOf(1) ? '' : 'hidden'}>۲) ${titles[1]}</button>
                <button type="button" class="smart-try__hint-btn" data-lv="2">۳) نمایش گام‌ها</button>
                <button type="button" class="smart-try__fast">راه‌حل کامل و سریع (جواب و همهٔ گام‌ها)</button>
            </div>`;
        const input = tryBox.querySelector('.smart-try__input');
        const feedback = tryBox.querySelector('.smart-try__feedback');
        const hintBox = tryBox.querySelector('.smart-try__hints');
        let attempts = 0;
        const addHint = (title, text) => {
            const el = document.createElement('div');
            el.className = 'smart-try__hint';
            el.innerHTML = `<b>${esc(title)}</b><div>${fmt(text)}</div>`;
            hintBox.appendChild(el);
        };
        const check = () => {
            const res = compareStudentAnswer(input.value, data.answer);
            feedback.hidden = false;
            feedback.className = 'smart-try__feedback smart-try__feedback--' + res.status;
            if (res.status === 'correct') {
                feedback.textContent = 'آفرین، درسته! حالا گام‌ها را ببین و ببین راه‌حل تو و راه معلم چه شباهتی دارند.';
                tryBox.classList.add('smart-try--party');
                reveal();
            } else if (res.status === 'partial') {
                feedback.textContent = 'یک قسمت از جواب را پیدا کردی — آفرین! ولی جواب کامل این سؤال ' + faDigit(res.expected.length) + ' عدد دارد؛ بقیه را هم پیدا کن و با ویرگول جدا کن.';
            } else if (res.status === 'wrong') {
                attempts += 1;
                const h = hintOf(Math.min(attempts - 1, 1));
                feedback.textContent = h ? 'هنوز نه — نگران نباش، اشتباه بخشی از یادگیری است. یک نکته:' : 'هنوز نه — نگران نباش، اشتباه بخشی از یادگیری است. یک بار دیگر امتحان کن.';
                if (h) addHint(titles[Math.min(attempts - 1, 1)], h);
            } else if (res.status === 'empty') {
                feedback.textContent = 'اول جوابت را بنویس، بعد دکمهٔ بررسی را بزن.';
            } else {
                feedback.textContent = 'این سؤال یک جواب عددی ساده ندارد؛ جوابت را با گام‌ها و توضیح زیر مقایسه کن.';
                reveal();
            }
        };
        tryBox.querySelector('.smart-try__check').addEventListener('click', check);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') check(); });
        tryBox.querySelectorAll('[data-lv]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const lv = Number(btn.dataset.lv);
                if (lv >= 2 || !hintOf(lv)) { reveal(); return; }
                addHint(titles[lv], hintOf(lv));
                btn.disabled = true;
            });
        });
        tryBox.querySelector('.smart-try__fast').addEventListener('click', reveal);
        try { input.focus(); } catch (_) { /* فوکوس اختیاری */ }
    }

    // پنل «سؤالت را بنویس» — سبد بالای داشبورد حل‌گر
    function mountSmartPanelInto(mountHost) {
        if (!mountHost) return;
        const host = document.createElement('div');
        host.className = 'smart-ask solver-smart-panel';
        mountHost.appendChild(host);
        host.innerHTML = `
            <div class="smart-ask__head">
                <h3>🧮 ماشین حساب هوشمند مطالب</h3>
                <p class="smart-ask__sub">سؤال ریاضی‌ات را به زبان خودت بنویس — متناسب با سطح پایهٔ خودت با موتور محلی و هوش مصنوعی حل می‌شود؛ بدون اینترنت هم موتور داخلی جواب می‌دهد.</p>
            </div>
            <div class="smart-ask__row">
                <textarea id="smartAskText" class="smart-ask__input" rows="2" aria-label="سؤال ریاضی برای حل‌گر هوشمند"
                    placeholder="مثلاً: وتر مثلث قائم‌الزاویه با دو ضلع ۳ و ۴ چقدر است؟"></textarea>
                <button type="button" id="smartAskBtn" class="proof-action-btn smart-ask__btn">حل کن</button>
            </div>
            <div id="smartAskStatus" class="smart-ask__status"></div>
            <div id="smartAskResult"></div>`;

        const input = host.querySelector('#smartAskText');
        const btn = host.querySelector('#smartAskBtn');
        const status = host.querySelector('#smartAskStatus');
        const result = host.querySelector('#smartAskResult');

        // پیش‌نمایش تحلیل با debounce — پایه/مبحث/نوع
        let analysisTimer = null;
        input.addEventListener('input', () => {
            clearTimeout(analysisTimer);
            analysisTimer = setTimeout(async () => {
                const text = (input.value || '').trim();
                if (text.length < 4) { status.innerHTML = ''; return; }
                const st = await solverStatus();
                const offline = isOffline() || (st.ai && st.ai.offline);
                const g = solverGrade();
                status.innerHTML = `<span class="smart-ask__chip">🎓 پایهٔ ${g === '7' ? 'هفتم' : g === '8' ? 'هشتم' : 'نهم'}</span>
                    ${offline ? '<span class="smart-ask__chip smart-ask__chip--off">🔌 آفلاین — موتور داخلی</span>'
                    : (st.ai && st.ai.available) ? '<span class="smart-ask__chip smart-ask__chip--ai">🤖 هوش مصنوعی آماده</span>'
                    : '<span class="smart-ask__chip">⚙️ موتور داخلی</span>'}`;
            }, 300);
        });

        btn.addEventListener('click', async () => {
            const text = (input.value || '').trim();
            if (text.length < 3) {
                status.innerHTML = '<span class="smart-ask__chip smart-ask__chip--off" role="status">اول سؤالت را بنویس، بعد «حل کن» را بزن ✍️</span>';
                input.focus();
                return;
            }
            btn.disabled = true;
            result.innerHTML = `
                <div class="solver-loading" role="status" aria-live="polite">
                    <span class="solver-loading__spinner" aria-hidden="true"></span>
                    <span class="solver-loading__text">در حال آماده‌سازی راهنمایی…</span>
                </div>`;
            const g = solverGrade();
            const data = await solveSmart(g, text);
            btn.disabled = false;
            if (!data.ok) {
                renderSmartResult(result, data, { offline: isOffline(), guided: true });
                if (typeof logActivity === 'function') {
                    logActivity({ type: 'solver', title: 'ماشین حساب هوشمند مطالب', detail: (text || '').slice(0, 60), meta: { mode: 'error' } });
                }
                return;
            }
            renderSmartResult(result, data, { offline: isOffline(), guided: true });
            if (typeof logActivity === 'function') {
                logActivity({ type: 'solver', title: 'ماشین حساب هوشمند مطالب', detail: (text || '').slice(0, 60), meta: { mode: data.mode || 'local' } });
                if (typeof refreshHistoryPanel === 'function') refreshHistoryPanel();
            }
        });
        input.addEventListener('keydown', e => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                btn.click();
            }
        });
    }

    function showDashboard() {
        clearSolverGuidedTimers();
        container.style.display = 'none';
        dashboard.style.display = 'grid';
        if (backBtn) backBtn.style.display = 'none';
    }

    function openTopic(id) {
        clearSolverGuidedTimers();
        topicSeq += 1;
        /* راند ۱۵ (ایراد داور ۳): قفل پایهٔ سخت‌گیرانه — دیگر هیچ فالبکی به فهرست
           کامل وجود ندارد؛ مبحثی که برای پایهٔ کاربر نیست (مثل لگاریتم) اصلاً باز نمی‌شود */
        const topic = topicsForGrade().find(t => t.id === id);
        /* راند ۳۴: مبحثِ فعال برای معلم context-aware ابزارها */
        activeTopicObj = topic || null;
        if (!topic) {
            if (typeof showAppAlert === 'function') {
                showAppAlert('این ابزار برای پایهٔ تحصیلی شما نیست — فقط ابزارهای سرفصل کتاب پایهٔ خودتان فعال است.', 'قفل پایه', 'warning');
            }
            showDashboard();
            return;
        }
        if (topic?.aiOnly && isAiBlocked()) {
            if (typeof showAppAlert === 'function') {
                const msg = isAiGuestLocked() ? AI_GUEST_MSG : AI_OFFLINE_MSG;
                showAppAlert(msg, 'دسترسی محدود', 'warning');
            }
            return;
        }
        dashboard.style.display = 'none';
        container.style.display = 'block';
        if (backBtn) backBtn.style.display = 'inline-flex';
        container.innerHTML = '';
        const renderers = {
            numbers: renderNumbers,
            primes: renderPrimes,
            algebra: renderAlgebra,
            powers: renderPowers,
            polygons: renderPolygons,
            sequences: renderSequences,
            'sampad-patterns': renderSampadSolver,
            'sampad-identities': renderSampadSolver,
            'sampad-sets-fn': renderSampadSolver,
            /* راند ۴۰: سازگاری با شناسه‌های قدیمی حافظه/پیوندها */
            'sampad-pattern': renderSampadSolver,
            'sampad-identity': renderSampadSolver,
            'sampad-sets': renderSampadSolver,
            pythagorean: renderPythagorean,
            probability: renderProbability,
            vectors: renderVectors,
            triangle: renderTriangle,
            coordinates: renderCoordinates,
            statistics: renderStatistics,
            percent: renderPercent,
            /* راند ۳۶: ابزارهای اختصاصی پایهٔ ۷ و ۹ */
            integers: renderIntegers,
            proportion: renderProportion,
            'perimeter-area': renderPerimeterArea,
            similarity: renderSimilarity,
            'linear-func': renderLinearFunc,
            'sys-linear': renderSysLinear,
            /* راند ۳۷: ابزارهای نو پایهٔ ۷ و ۹ */
            'order-of-ops': renderOrderOfOps,
            'integer-analysis': renderIntegerAnalysis,
            'coordinate-point': renderCoordinatePoint,
            congruence: renderCongruence,
            identities: renderIdentities,
            rational: renderRational,
            'line-slope': renderLineSlope,
        };
        (renderers[id] || renderNumbers)(id);
        /* راند ۱۵: دکمه‌های «🎓 حالت معلم» بعد از رندر ماژول اضافه می‌شوند */
        wireTeacherMode(id);
        /* راند ۱۸: پنل «حالت معلم — گام‌به‌گام یاد بگیر» برای خودِ مبحث + زیرمبحث‌ها */
        mountTopicTeacher(id);
        if (typeof logActivity === 'function' && topic) {
            logActivity({
                type: 'solver',
                title: topic.title,
                detail: topic.description,
                meta: { moduleId: id },
            });
            if (typeof refreshHistoryPanel === 'function') refreshHistoryPanel();
        }
        container.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    }

    function persianN(text) {
        return String(text).replace(/\bn(\s*)ام/g, '<span class="en-inline">n</span>$1ام');
    }

    function section(title, html) {
        const heading = title.includes('<') ? title : persianN(title);
        return `<div class="proof-section solver-section"><h2>${heading}</h2>${html}</div>`;
    }

    function algTitle(persian, formula) {
        return `${persianN(persian)} <span class="m solver-formula">(${formula})</span>`;
    }

    function resultBox(id) {
        return `<div id="${id}" class="step-description solver-result">نتیجه اینجا نمایش داده می‌شود.</div>`;
    }

    /** 2.4: جفت برچسب + ورودی به‌صورت اتمی و LTR — مانع جابه‌جایی مقادیر در RTL */
    function field(label, inputHtml) {
        return `<span class="proof-field"><label>${label}</label>${inputHtml}</span>`;
    }

    function appendAiButton(box, resultId, action, params) {
        if (!box || SEQUENCE_ACTIONS.has(action)) return;
        const wrap = document.createElement('div');
        wrap.className = 'proof-controls solver-ai-action-row';
        wrap.style.marginTop = '10px';
        const aiBtn = document.createElement('button');
        aiBtn.type = 'button';
        aiBtn.className = 'proof-action-btn';
        aiBtn.textContent = 'محاسبه با AI';
        aiBtn.addEventListener('click', () => {
            if (isAiBlocked()) {
                const msg = isAiGuestLocked() ? AI_GUEST_MSG : 'اتصال اینترنت برقرار نیست. محاسبه با AI پس از اتصال مجدد فعال می‌شود.';
                if (typeof showAppAlert === 'function') showAppAlert(msg, 'دسترسی محدود', 'warning');
                else alert(msg);
                return;
            }
            run(aiBtn, resultId, action, () => params, { useAi: true });
        });
        wrap.appendChild(aiBtn);
        box.appendChild(wrap);
    }

    /* ═══════════════ راند ۳۴: معلم context-aware برای هر ابزار ═══════════
       قانون کاربر: معلم نباید فقط یک طوطی در گوشه باشد — باید در همه‌ی
       مراحل (فهم مسئله، ورود داده، محاسبه، نتیجه، تحلیل، خطا، سؤال بعدی)
       با کانتکستِ همان ابزار در دسترس باشد.
       داک زیر هر نتیجه ظاهر می‌شود: چیپ‌های سؤالِ همان ابزار + پرسش آزاد. */

    const TOOL_TEACHER_QUESTIONS = {
        /* راند ۴۵: کلیدها = نام واقعی عملیات در math_api.py */
        pyth_b: ['اگر وتر و یک ضلع را داشته باشیم، ضلع سوم چه می‌شود؟'],
        nearest_prime: ['نزدیک‌ترین عدد اول چه فاصله‌ای دارد؟'],
        nearest_semiprime: ['نزدیک‌ترین عدد نیمه‌اول کدام است؟'],
        primes_between: ['بین این دو عدد چند عدد اول هست؟'],
        perm: ['ترتیب چه تفاوتی با انتخاب دارد؟'],
        union_prob: ['احتمال «یا» را چطور حساب کنیم؟'],
        vec_sub: ['تفاضل دو بردار چه برداری می‌دهد؟'],
        vec_mag: ['اندازهٔ بردار را از اجزا چطور بسازیم؟'],
        vec_scale: ['ضرب بردار در عدد چه می‌کند؟'],
        vec_unit: ['بردار واحد چگونه به‌دست می‌آید؟'],
        vec_proj: ['تصویر یک بردار روی بردار دیگر چیست؟'],
        vec_area: ['مساحت با ضرب برداری چطور به‌دست می‌آید؟'],
        vec_perp: ['دو بردار عمود را چگونه تشخیص دهیم؟'],
        vec_para: ['دو بردار موازی را چگونه تشخیص دهیم؟'],
        triangle_exists: ['چه سه ضلعی مثلث می‌سازند؟'],
        circle_inscribed_to_central: ['زاویهٔ محاطی و مرکزی چه رابطه‌ای دارند؟'],
        circle_tangent: ['خط مماس چه ویژگی‌ای با شعاع دارد؟'],
        circle_interior: ['زاویهٔ داخل دایره چگونه حساب می‌شود؟'],
        circle_exterior: ['زاویهٔ خارج دایره چگونه حساب می‌شود؟'],
        power: ['توان چه معنایی دارد؟'],
        power_expr: ['قدرمت‌ها را چگونه ساده کنیم؟'],
        sqrt: ['جذر چه معنایی دارد؟'],
        nth_root: ['رادیکال n‌ام چه می‌گوید؟'],
        sequence_formula: ['الگوی دنباله را چگونه پیدا کنیم؟'],
        sequence_nth: ['جملهٔ n‌ام چطور حساب می‌شود؟'],
        primes_between: ['ب.م.م ۱ یعنی چه؟', 'چرا بعضی عدد‌ها در فهرست جواب نیستند؟', 'چطور ب.م.م دو عدد را حساب کنم؟', 'اگر x را عوض کنم چه می‌شود؟'],
        gcd: ['ب.م.م یعنی چه و به چه دردی می‌خورد؟', 'این جواب از کجا آمد؟', 'رابطهٔ ب.م.م و ک.م.م چیست؟', 'یک مثال از زندگی واقعی بزن'],
        lcm: ['ک.م.م یعنی چه؟', 'این جواب از کجا آمد؟', 'کجاها به ک.م.م نیاز داریم؟'],
        prime_factors: ['تجزیه به عوامل اول یعنی چه؟', 'چرا عدد اول مهم است؟', 'با عامل‌های اول چه کارهایی می‌شود کرد؟'],
        divisors_full: ['مقسوم‌علیه دقیقاً یعنی چه؟', 'چرا مجموع و حاصل‌ضرب مقسوم‌علیه‌ها مهم است؟'],
        nearest_prime: ['عدد اول بودن را چطور بفهمم؟', 'چرا این عدد اول است؟'],
        nearest_semiprime: ['عدد تقریباً اول یعنی چه؟', 'چرا این عدد انتخاب شد؟'],
        fraction: ['کسرها را چطور جمع کنم؟', 'ساده‌سازی کسر چطور است؟', 'مخرج مشترک چرا مهم است؟'],
        linear: ['معادلهٔ خطی یعنی چه؟', 'این جواب را چطور چک کنم؟', 'اگر a صفر شود چه می‌شود؟'],
        quadratic: ['دلتا یعنی چه؟', 'چرا این معادله دو ریشه دارد؟', 'اگر c را عوض کنم چه می‌شود؟'],
        poly_factor: ['تجزیه جبری چطور کار می‌کند؟', 'این جواب را چطور چک کنم؟'],
        pyth_c: ['قضیهٔ فیثاغورس چه می‌گوید؟', 'چرا وتر بلندترین ضلع است؟', 'یک مسئلهٔ واقعی با این ابزار بزن'],
        coords_distance: ['فرمول فاصله از کجا می‌آید؟', 'نقطهٔ میانی چطور پیدا می‌شود؟'],
        coords_midpoint: ['نقطهٔ میانی چه کاربردی دارد؟', 'این جواب را چطور چک کنم؟'],
        probability: ['احتمال دقیقاً یعنی چه؟', 'این عدد بین ۰ و ۱ است؟ چرا؟'],
        comb: ['ترکیب و جایگشت چه فرقی دارند؟', 'این جواب از کجا آمد؟'],
        vec_add: ['جمع بردارها یعنی چه؟', 'بردار چه فرقی با عدد دارد؟'],
        vec_dot: ['ضرب داخلی چه معنایی دارد؟', 'چرا نتیجه یک عدد است نه بردار؟'],
        vec_angle: ['زاویهٔ بین دو بردار چطور پیدا می‌شود؟'],
        triangle_type: ['تشخیص نوع مثلث چطور است؟', 'نامساوی مثلث چه می‌گوید؟'],
        /* ═══ راند ۳۶: ابزارهای اختصاصی پایهٔ ۷ و ۹ ═══ */
        integers_arith: ['چرا منفی در منفی مثبت می‌شود؟', 'ترتیب عملیات چه نقشی دارد؟', 'جواب را بدون ماشین‌حساب چطور حدس بزنم؟'],
        proportion: ['ضربدرعرضی یعنی چه؟', 'تناسب کجاها در زندگی استفاده می‌شود؟', 'اگر یکی از اعداد را عوض کنم چه می‌شود؟'],
        perimeter_area: ['فرمول مساحت مثلث از کجا می‌آید؟', 'محیط و مساحت چه فرقی دارند؟', 'چرا مساحت ذوزنقه نصف مجموع دو قاعده است؟'],
        similarity_missing: ['تشابه چه تفاوتی با هم‌نهشتی دارد؟', 'نسبت تشابه چطور پیدا می‌شود؟'],
        similarity_ratio: ['اگر k بزرگ‌تر از ۱ باشد یعنی چه؟', 'نسبت تشابه چه کاربردی دارد؟'],
        linear_func: ['شیب خط یعنی چه؟', 'عرض مبدأ چه معنایی دارد؟', 'اگر x دو برابر شود y چه می‌شود؟'],
        sys_linear: ['روش حذف چطور کار می‌کند؟', 'جواب سیستم را چطور چک کنم؟', 'اگر دو خط موازی باشند چه می‌شود؟'],
        triangle_angles: ['چرا مجموع زوایای مثلث ۱۸۰ است؟', 'زاویهٔ خارجی چه رابطه‌ای با زوایای داخلی دارد؟'],
        /* ═══ راند ۳۷: ابزارهای نو پایهٔ ۷ و ۹ ═══ */
        order_of_ops: ['چرا ضرب قبل از جمع است؟', 'پرانتز چه نقشی دارد؟', 'اگر ترتیب را عوض کنم چه می‌شود؟'],
        integer_analysis: ['قرینه یعنی چه؟', 'قدر مطلق چه فرقی با عدد دارد؟', 'چرا عدد اول فقط دو مقسوم‌علیه دارد؟'],
        coordinate_point: ['محور مختصات چطور کار می‌کند؟', 'تقارن نسبت به مبدأ یعنی چه؟', 'چرا قرینه روی خط y = x جابه‌جا می‌شود؟'],
        congruence_triangles: ['فرق هم‌نهشتی و تشابه چیست؟', 'چرا زا‌زا هم‌نهشتی نیست؟', 'حالت ض‌ض‌زا چرا ابهام دارد؟'],
        identities: ['اتحاد چه فرقی با معادله دارد؟', 'اتحاد مزدوج کجا استفاده می‌شود؟', 'چطور اتحادها را به‌خاطر بسپارم؟'],
        rational_simplify: ['مخرج صفر چرا مجاز نیست؟', 'چطور عبارات گویا را ساده کنم؟', 'تقسیم کسرها چرا ضرب در وارون است؟'],
        line_slope_equation: ['شیب منفی چه معنایی دارد؟', 'دو خط عمود چه رابطه‌ای بین شیب‌ها دارند؟', 'خط موازی چه مشخصه‌ای دارد؟'],
        circle_central_to_inscribed: ['زاویهٔ مرکزی و محاطی چه فرقی دارند؟', 'این جواب از کجا آمد؟'],
        circle_arc: ['کمان چطور حساب می‌شود؟', 'رابطهٔ کمان و زاویه چیست؟'],
        stats_summary: ['میانگین یعنی چه؟', 'اگر یک عدد را عوض کنم چه می‌شود؟'],
        stats_frequency_table: ['جدول فراوانی چه می‌گوید؟', 'فراوانی نسبی یعنی چه؟'],
        percent_change: ['درصد تغییر چطور حساب می‌شود؟', 'افزایش و کاهش درصدی چه فرقی دارند؟'],
    };

    /* چیپ‌های مرحله‌ای — برای همهٔ ابزارها (فهم مسئله → تحلیل → آزمایش) */
    const TOOL_STAGE_QUESTIONS = [
        'این ابزار دقیقاً چه‌کاری می‌کند؟',
        'این نتیجه را برایم تفسیر کن',
        'اگر ورودی را عوض کنم چه می‌شود؟',
    ];

    function toolQuickQuestions(action) {
        const specific = TOOL_TEACHER_QUESTIONS[action] || [];
        const merged = [...specific.slice(0, 2), ...TOOL_STAGE_QUESTIONS.slice(0, 2)];
        if (specific.length > 2) merged.push(specific[2]);
        return merged.slice(0, 5);
    }

    function summarizeResultForTeacher(out) {
        if (!out) return '';
        if (out.format !== 'html') return String(out.text || '').slice(0, 500);
        const div = document.createElement('div');
        div.innerHTML = out.text;
        return (div.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 500);
    }

    let _teacherDockSeq = 0;

    function mountToolTeacher(box, ctx) {
        if (!box) return;
        box.querySelector('.sv-ask')?.remove();
        const dock = document.createElement('div');
        dock.className = 'sv-ask';
        dock.dataset.dockId = String(++_teacherDockSeq);
        const chips = toolQuickQuestions(ctx.action).map(q =>
            `<button type="button" class="sv-ask__chip" data-q="${escapeHtmlStr(q)}">${escapeHtmlStr(q)}</button>`
        ).join('');
        dock.innerHTML = `
            <div class="sv-ask__head">
                <span class="sv-ask__avatar" aria-hidden="true">🤖</span>
                <div class="sv-ask__intro">
                    <b>معلم هوشمند — همین‌جا بپرس</b>
                    <span>جواب‌ها دقیقاً بر اساس همین ابزار و همین اعداد</span>
                </div>
                <button type="button" class="sv-ask__toggle" aria-expanded="true" aria-label="بستن">✕</button>
            </div>
            <div class="sv-ask__body">
                <div class="sv-ask__chips">${chips}</div>
                <div class="sv-ask__row">
                    <input type="text" class="sv-ask__input" placeholder="سؤالت را دربارهٔ همین محاسبه بنویس…" aria-label="پرسش از معلم">
                    <button type="button" class="sv-ask__send" aria-label="ارسال">➤</button>
                </div>
                <div class="sv-ask__out" hidden></div>
            </div>`;
        box.appendChild(dock);

        const out = dock.querySelector('.sv-ask__out');
        const input = dock.querySelector('.sv-ask__input');
        let busy = false;

        async function ask(question) {
            if (busy || !question.trim()) return;
            busy = true;
            out.hidden = false;
            out.innerHTML = `<div class="sv-ask__loading"><span class="sv-ask__spin" aria-hidden="true"></span> معلم دارد فکر می‌کند…</div>`;
            try {
                const res = await fetch('/api/tutor/tool', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        topic_title: ctx.topicTitle,
                        tool_action: ctx.action,
                        question,
                        inputs: ctx.inputs || null,
                        result_text: ctx.resultText || null,
                    }),
                });
                const r = await res.json();
                if (!r.success) throw new Error(r.error || 'الان ممکن نشد؛ کمی بعد دوباره امتحان کن');
                out.innerHTML = `<div class="sv-ask__answer"></div>`;
                const ans = out.querySelector('.sv-ask__answer');
                ans.innerHTML = window.MDRender ? window.MDRender.render(r.text || '') : escapeHtmlStr(r.text || '');
                if (window.MDRender && MDRender.tex) MDRender.tex(ans);
            } catch (e) {
                out.innerHTML = `<div class="sv-ask__err">⚠️ ${escapeHtmlStr(e.message || 'خطای ارتباط با سرور')}</div>`;
            } finally {
                busy = false;
            }
        }

        dock.addEventListener('click', e => {
            const chip = e.target.closest('.sv-ask__chip');
            if (chip) { ask(chip.dataset.q || ''); return; }
            if (e.target.closest('.sv-ask__send')) { ask(input.value); input.value = ''; return; }
            const tgl = e.target.closest('.sv-ask__toggle');
            if (tgl) { dock.remove(); }
        });
        input.addEventListener('keydown', e => {
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                const v = input.value; input.value = '';
                ask(v);
            }
        });
    }

    async function run(btn, resultId, action, getParams, options = {}) {
        const box = document.getElementById(resultId);
        if (!box) return;
        box.classList.remove('solver-result--error', 'solver-result--loading');
        /* راند ۳۳: برچسب مدل فارسی شد («Model:» انگلیسی حذف) — نام مدل هرگز نمایش داده نمی‌شود */
        const modelHtml = ''
            ;
        box.classList.add('solver-result--loading');
        box.innerHTML = `
            <div class="solver-loading" role="status" aria-live="polite">
                <span class="solver-loading__spinner" aria-hidden="true"></span>
                <span class="solver-loading__text">در حال محاسبه…</span>
                ${modelHtml}
            </div>`;
        btn.disabled = true;
        const params = getParams();
        try {
            box.classList.remove('solver-result--error');
            const out = await api(action, params, options);
            if (out.model) solverAiModel = out.model;
            box.classList.remove('solver-result--loading');
            setResult(box, out);
            if (!options.useAi) appendAiButton(box, resultId, action, params);
            /* راند ۳۴: داک معلم context-aware — بعد از هر محاسبه، با کانتکست همان نتیجه */
            mountToolTeacher(box, {
                action,
                topicTitle: activeTopicObj?.title || 'ابزار ریاضی',
                inputs: params,
                resultText: summarizeResultForTeacher(out),
            });
        } catch (e) {
            box.classList.remove('solver-result--loading');
            box.classList.add('solver-result--error');
            box.textContent = e.message || 'خطا در محاسبه';
            if (!options.useAi) appendAiButton(box, resultId, action, params);
            /* راند ۳۴: بعد از خطا هم معلم در دسترس است — «چرا خطا داد؟» */
            mountToolTeacher(box, {
                action,
                topicTitle: activeTopicObj?.title || 'ابزار ریاضی',
                inputs: params,
                resultText: `محاسبه با خطا مواجه شد: ${e.message || 'خطای نامشخص'}`,
            });
        } finally {
            btn.disabled = false;
        }
    }

    /* ═══════════════ راند ۱۵ (ایراد داور ۱): حالت معلم — سقراطی ═══════════════
       دانش‌آموز اول «روش» را انتخاب می‌کند، بعد گام‌به‌گام با سؤالِ فکری جلو می‌رود،
       در آخر باید جواب را «پیش‌بینی» کند و فقط بعدش جواب نهایی باز می‌شود. */

    function shuffleOpts(opts, aIdx) {
        // بدون ایندکس معتبر، «گزینهٔ صفر درست است» فرض نمی‌شود و بُر زدن انجام نمی‌شود
        const valid = Number.isInteger(aIdx) && aIdx >= 0 && aIdx < (opts || []).length;
        if (!valid) return (opts || []).map((text) => ({ text, correct: false }));
        const items = (opts || []).map((text, i) => ({ text, correct: i === aIdx }));
        for (let i = items.length - 1; i > 0; i -= 1) {
            const j = Math.floor(Math.random() * (i + 1));
            [items[i], items[j]] = [items[j], items[i]];
        }
        return items;
    }

    function tOptsHtml(items) {
        return items.map((it, i) =>
            `<button type="button" class="tmode__opt" data-i="${i}">${it.text}</button>`
        ).join('');
    }

    function tBindOpts(box, items, onAnswer, aiCtx) {
        box.querySelectorAll('.tmode__opt').forEach(btn => {
            btn.addEventListener('click', () => {
                if (box.classList.contains('tmode__opts--done')) return;
                box.classList.add('tmode__opts--done');
                const pick = items[Number(btn.dataset.i)];
                box.querySelectorAll('.tmode__opt').forEach((b, i) => {
                    b.disabled = true;
                    if (items[i].correct) b.classList.add('tmode__opt--correct');
                });
                if (!pick.correct) btn.classList.add('tmode__opt--wrong');
                /* راند ۳۹: تحلیل هوشمند خطا در حالت معلم — فقط برای انتخاب غلط */
                if (!pick.correct && aiCtx && window.AIEverywhere) {
                    const aiWrap = document.createElement('div');
                    aiWrap.className = 'tmode__ai-check';
                    const aiBtn = document.createElement('button');
                    aiBtn.type = 'button';
                    aiBtn.className = 'aie-btn aie-btn--ghost';
                    aiBtn.textContent = '🤖 چرا اشتباه شدم؟ (هوش مصنوعی)';
                    const aiOut = document.createElement('div');
                    aiOut.hidden = true;
                    aiWrap.appendChild(aiBtn);
                    aiWrap.appendChild(aiOut);
                    box.insertAdjacentElement('afterend', aiWrap);
                    aiBtn.addEventListener('click', async () => {
                        aiBtn.disabled = true;
                        await window.AIEverywhere.mountGuidedCheck(aiOut, aiCtx(pick));
                        aiBtn.disabled = false;
                    });
                }
                onAnswer(pick.correct);
            });
        });
    }

    function tMath(el) {
        if (!el) return;
        if (el && typeof renderMathInContainer === 'function') {
            try { renderMathInContainer(el); } catch (_) { }
        }
        /* راند ۲۸: هر $…$ خامِ باقی‌مانده در متن معلم هم رندر شود — نمایش متنِ تمیز در کل برنامه */
        if (typeof renderMathInElement === 'function') {
            try {
                renderMathInElement(el, {
                    delimiters: [
                        { left: '$$', right: '$$', display: true },
                        { left: '$', right: '$', display: false },
                    ],
                    output: 'html',
                    throwOnError: false,
                });
            } catch (_) { }
        }
    }

    async function runGuided(btn, resultId, action, getParams) {
        const box = document.getElementById(resultId);
        if (!box) return;
        const oldHtml = box.innerHTML;
        box.classList.remove('solver-result--error');
        box.classList.add('solver-result--loading');
        box.innerHTML = `<div class="solver-loading"><span class="solver-loading__spinner"></span><span class="solver-loading__text">معلم در حال آماده‌سازی نقشهٔ یادگیری…</span></div>`;
        btn.disabled = true;
        try {
            const ready = typeof waitForAppReady === 'function' ? await waitForAppReady() : true;
            if (!ready) throw new Error('برنامه هنوز در حال راه‌اندازی است.');
            const userId = typeof getQuizUserId === 'function' ? getQuizUserId() : null;
            const params = normalizeSolverParams(getParams()); // نرمال‌سازی واحد همهٔ پارامترها
            const res = await fetch('/api/math/compute', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action, params, user_id: userId, mode: 'guided' }),
            });
            const data = await res.json();
            if (!data.ok) throw new Error(data.error || 'خطا در ساخت نقشهٔ یادگیری');
            if (!data.guided || !data.plan) {
                // عملیات بدون نقشه → همان جواب سریع
                box.classList.remove('solver-result--loading');
                setResult(box, { text: data.result, format: data.format || 'text', source: 'engine' });
                return;
            }
            playGuidedPlan(box, data.plan, action, getParams);
        } catch (e) {
            box.classList.remove('solver-result--loading');
            box.innerHTML = oldHtml;
            if (typeof showAppAlert === 'function') showAppAlert(e.message || 'خطا', 'حالت معلم', 'error');
        } finally {
            btn.disabled = false;
        }
    }

    function playGuidedPlan(box, plan, action, getParams) {
        box.classList.remove('solver-result--loading');
        box.innerHTML = `
            <div class="tmode">
                <div class="tmode__head"><span class="tmode__icon">🎓</span><span>حالت معلم</span><span class="tmode__strategy">${plan.strategy || ''}</span></div>
                <div class="tmode__goal">📌 ${plan.goal || ''}</div>
                <div class="tmode__body"></div>
            </div>`;
        const body = box.querySelector('.tmode__body');
        const scrollIn = (el) => { if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };

        /* مرحلهٔ ۱ — انتخاب روش */
        const sQ = plan.strategyQ || {};
        const sItems = shuffleOpts(sQ.opts || [], sQ.a);
        if (!sItems.some((it) => it.correct)) solverGuidedTimeout(startSteps, 0); // بدون جوابِ معلوم: مرحلهٔ گزینه حذف می‌شود
        const stage1 = document.createElement('div');
        stage1.className = 'tmode__stage tmode__stage--strategy';
        stage1.innerHTML = `
            <div class="tmode__q">🧭 ${sQ.q || 'این مسئله با کدام روش حل می‌شود؟'}</div>
            <div class="tmode__opts">${tOptsHtml(sItems)}</div>
            <div class="tmode__why" hidden></div>`;
        body.appendChild(stage1);
        tMath(stage1);
        tBindOpts(stage1.querySelector('.tmode__opts'), sItems, (ok) => {
            const why = stage1.querySelector('.tmode__why');
            why.hidden = false;
            why.className = `tmode__why ${ok ? 'tmode__why--ok' : 'tmode__why--no'}`;
            why.innerHTML = `${ok ? '✅ درست است!' : '🔍 نه، دقت کن:'} ${sQ.why || ''}`;
            tMath(why);
            solverGuidedTimeout(() => { if (body.isConnected) startSteps(); }, 900);
        }, (pick) => ({
            topic_title: plan.strategy || '',
            question: sQ.q || plan.goal || '',
            step_text: 'انتخاب روش حل',
            my_answer: (pick && pick.text != null) ? String(pick.text).replace(/<[^>]*>/g, "") : "",
        }));

        /* مرحلهٔ ۲ — گام‌به‌گام با سؤال فکری */
        function startSteps() {
            let idx = 0;
            const wrap = document.createElement('div');
            wrap.className = 'tmode__steps';
            body.appendChild(wrap);
            const nextStep = () => {
                if (idx >= (plan.steps || []).length) { startFinal(); return; }
                const st = plan.steps[idx++];
                const card = document.createElement('div');
                card.className = 'tmode__step';
                card.innerHTML = `
                    <div class="tmode__think">
                        <div class="tmode__think-q">🤔 ${st.q || 'اول خودت فکر کن…'}</div>
                        <button type="button" class="tmode__reveal">نمایش گام</button>
                    </div>
                    <div class="tmode__detail" hidden>
                        <div class="tmode__step-h">${st.h || ''}</div>
                        <div class="tmode__step-t">${st.t || ''}</div>
                    </div>`;
                wrap.appendChild(card);
                scrollIn(card);
                const reveal = card.querySelector('.tmode__reveal');
                reveal.addEventListener('click', () => {
                    reveal.disabled = true;
                    card.querySelector('.tmode__think').classList.add('tmode__think--done');
                    const det = card.querySelector('.tmode__detail');
                    det.hidden = false;
                    tMath(det);
                    card.classList.add('tmode__step--open');
                    solverGuidedTimeout(() => { if (body.isConnected) nextStep(); }, 650);
                });
            };
            nextStep();
        }

        /* مرحلهٔ ۳ — پیش‌بینی جواب نهایی */
        function startFinal() {
            const fQ = plan.finalQ || {};
            const fItems = shuffleOpts(fQ.opts || [], fQ.a);
            if (!fItems.some((it) => it.correct)) { showAnswer(true); return; } // بدون جوابِ معلوم: گزینه نشان داده نمی‌شود
            const stage3 = document.createElement('div');
            stage3.className = 'tmode__stage tmode__stage--final';
            stage3.innerHTML = `
                <div class="tmode__q">🎯 ${fQ.q || 'پس جواب نهایی چیست؟'}</div>
                <div class="tmode__opts">${tOptsHtml(fItems)}</div>
                <div class="tmode__why" hidden></div>`;
            body.appendChild(stage3);
            tMath(stage3);
            scrollIn(stage3);
            tBindOpts(stage3.querySelector('.tmode__opts'), fItems, (ok) => {
                const why = stage3.querySelector('.tmode__why');
                why.hidden = false;
                why.className = `tmode__why ${ok ? 'tmode__why--ok' : 'tmode__why--no'}`;
                why.innerHTML = `${ok ? '🎉 آفرین! خودت کشفش کردی:' : '💡 نزدیک بود!'} ${fQ.why || ''}`;
                tMath(why);
                if (ok && window.fx && typeof window.fx.confetti === 'function') {
                    try { window.fx.confetti(1400); } catch (_) { }
                }
                showAnswer(ok);
            }, (pick) => ({
                topic_title: plan.strategy || '',
                question: fQ.q || plan.goal || '',
                step_text: 'پیش‌بینی جواب نهایی',
                my_answer: (pick && pick.text != null) ? String(pick.text).replace(/<[^>]*>/g, "") : "",
            }));
        }

        /* مرحلهٔ ۴ — جواب نهایی + جواب سریع برای مقایسه */
        function showAnswer(ok) {
            const ans = plan.answer || {};
            const foot = document.createElement('div');
            foot.className = `tmode__answer ${ok ? 'tmode__answer--win' : ''}`;
            foot.innerHTML = `
                <div class="tmode__answer-head">✅ ${ans.label || 'جواب نهایی'}</div>
                <div class="tmode__answer-value">${ans.value || ''}</div>
                <div class="proof-controls tmode__foot">
                    <button type="button" class="proof-action-btn tmode__quick">⚡ جواب سریع (همین ورودی‌ها)</button>
                </div>
                <div class="tmode__quickbox"></div>`;
            body.appendChild(foot);
            tMath(foot);
            scrollIn(foot);
            foot.querySelector('.tmode__quick').addEventListener('click', async (e) => {
                const qb = foot.querySelector('.tmode__quickbox');
                e.target.disabled = true;
                qb.innerHTML = `<div class="solver-loading"><span class="solver-loading__spinner"></span><span class="solver-loading__text">در حال محاسبه…</span></div>`;
                try {
                    const out = await api(action, getParams());
                    setResult(qb, out);
                } catch (err) {
                    qb.textContent = err.message || 'خطا';
                }
            });
        }
    }

    /* اتصال دکمه‌های «🎓 حالت معلم» به هر ماژول — بر اساس دکمهٔ سریعِ موجود */
    const val = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };

    const TEACHER_WIRE = {
        numbers: [
            { sel: '[data-a="gcd"]', action: 'gcd', params: () => ({ text: val('sNums') }) },
            { sel: '[data-a="lcm"]', action: 'lcm', params: () => ({ text: val('sNums') }) },
            { sel: '[data-a="prime_factors"]', action: 'prime_factors', params: () => ({ text: val('sNums') }) },
            { sel: '[data-a="fraction"]', action: 'fraction', params: () => ({ expr: val('sFrac') }) },
        ],
        primes: [
            { sel: '#btnDivFull', action: 'divisors_full', params: () => ({ n: val('prDivN') }) },
        ],
        algebra: [
            { sel: '#btnLinear', action: 'linear', params: () => ({ a: val('lA'), b: val('lB'), c: val('lC') }) },
            { sel: '#btnQuad', action: 'quadratic', params: () => ({ a: val('qA'), b: val('qB'), c: val('qC') }) },
            { sel: '#btnFactor', action: 'poly_factor', params: () => ({ a: val('fA'), b: val('fB'), c: val('fC') }) },
        ],
        pyth_c: [
            { sel: '#btnPc', action: 'pyth_c', params: () => ({ a: val('pA1'), b: val('pB1') }) },
            { sel: '#btnPb', action: 'pyth_b', params: () => ({ a: val('pA2'), c: val('pC2') }) },
        ],
        probability: [
            { sel: '#btnPr', action: 'probability', params: () => ({ fav: val('prFav'), total: val('prTot') }) },
            { sel: '#btnCr', action: 'comb', params: () => ({ n: val('prN'), r: val('prR') }) },
            { sel: '#btnPr2', action: 'perm', params: () => ({ n: val('prN'), r: val('prR') }) },
        ],
        triangle: [
            { sel: '#btnTriType', action: 'triangle_type', params: () => ({ a: val('ta'), b: val('tb'), c: val('tc') }) },
            { sel: '#btnTriAng', action: 'triangle_angles', params: () => ({ a: val('tgA'), b: val('tgB'), c: val('tgC') }) },
            {
                sel: '#btnCircle', action: () => (document.getElementById('circleMode')?.value || 'circle_central_to_inscribed'),
                params: () => ({
                    v1: val('cv1'), v2: val('cv2'),
                    _only: document.getElementById('circleMode')?.value === 'circle_central_to_inscribed',
                }),
            },
        ],
        coordinates: [
            { sel: '#btnDist', action: 'coords_distance', params: () => ({ x1: val('cx1'), y1: val('cy1'), x2: val('cx2'), y2: val('cy2') }) },
            /* راند ۱۸: پوشش نقطهٔ میانی */
            { sel: '#btnMid', action: 'coords_midpoint', params: () => ({ x1: val('cx1'), y1: val('cy1'), x2: val('cx2'), y2: val('cy2') }) },
        ],
        percent: [
            { sel: '#btnPct', action: 'percent_change', params: () => ({ old: val('pctOld'), new: val('pctNew') }) },
        ],
        /* راند ۱۸: مبحث‌هایی که قبلاً بدون حالت معلم بودند */
        powers: [
            { sel: '#btnPowerExpr', action: 'power_expr', params: () => ({ expr: val('pwExpr') }) },
            { sel: '#btnSqrt', action: 'sqrt', params: () => ({ x: val('sqrtX') }) },
            { sel: '#btnRoot', action: 'nth_root', params: () => ({ x: val('rtX'), n: val('rtN') }) },
        ],
        statistics: [
            /* راند ۱۸: جلسهٔ معلم روی خودِ داده‌ها (ستون x جدول فراوانی) */
            { sel: '#btnStatsTable', action: 'stats_frequency_table', params: statsTableParams },
        ],
        /* ═══ راند ۳۶: ابزارهای اختصاصی پایهٔ ۷ و ۹ ═══ */
        integers: [
            { sel: '#btnInt', action: 'integers_arith', params: () => ({ expr: val('intExpr') }) },
        ],
        proportion: [
            { sel: '#btnProp', action: 'proportion', params: () => ({ a: val('prA'), b: val('prB'), c: val('prC'), d: val('prD') }) },
        ],
        'perimeter-area': [
            { sel: '#btnPa', action: 'perimeter_area', params: perimeterAreaParams },
        ],
        similarity: [
            { sel: '#btnSim', action: 'similarity_missing', params: () => ({ a1: val('simA1'), a2: val('simA2'), b1: val('simB1'), b2: val('simB2') }) },
            { sel: '#btnSimK', action: 'similarity_ratio', params: () => ({ k: val('simK'), side: val('simSide') }) },
        ],
        'linear-func': [
            { sel: '#btnLf', action: 'linear_func', params: () => ({ x1: val('lfX1'), y1: val('lfY1'), x2: val('lfX2'), y2: val('lfY2') }) },
        ],
        'sys-linear': [
            { sel: '#btnSys', action: 'sys_linear', params: () => ({ a1: val('syA1'), b1: val('syB1'), c1: val('syC1'), a2: val('syA2'), b2: val('syB2'), c2: val('syC2') }) },
        ],
        /* ═══ راند ۳۷: ابزارهای نو پایهٔ ۷ و ۹ ═══ */
        'order-of-ops': [
            { sel: '#btnOop', action: 'order_of_ops', params: () => ({ expr: val('oopExpr') }) },
        ],
        'integer-analysis': [
            { sel: '#btnIa', action: 'integer_analysis', params: () => ({ n: val('iaN') }) },
        ],
        'coordinate-point': [
            { sel: '#btnCp', action: 'coordinate_point', params: () => ({ shape: val('cpMode'), x: val('cpX'), y: val('cpY') }) },
        ],
        congruence: [
            { sel: '#btnCg', action: 'congruence_triangles', params: () => ({ case: val('cgCase') }) },
        ],
        identities: [
            { sel: '#btnId', action: 'identities', params: () => ({ a: val('idA'), shape: val('idKind') }) },
        ],
        rational: [
            { sel: '#btnRq', action: 'rational_simplify', params: () => ({ p_num: val('rqPNum'), p_den: val('rqPDen'), q_num: val('rqQNum'), q_den: val('rqQDen'), op: val('rqOp') }) },
        ],
        'line-slope': [
            { sel: '#btnLs', action: 'line_slope_equation', params: () => ({ shape: 'slope', x1: val('lsX1'), y1: val('lsY1'), x2: val('lsX2'), y2: val('lsY2') }) },
        ],
    };

    /* راند ۳۶: پارامترهای پویای محیط و مساحت برای حالت معلم */
    function perimeterAreaParams() {
        const shapeEl = document.getElementById('paShape');
        const shape = shapeEl ? shapeEl.value : 'square';
        const params = { shape };
        ['a', 'b', 'c', 'h', 'r'].forEach(k => {
            const el = document.getElementById('pa_' + k);
            if (el && String(el.value).trim() !== '') params[k] = el.value;
        });
        return params;
    }

    /* راند ۱۸: استخراج عددهای دادهٔ جدول آمار (ستون x) برای حالت معلم */
    function statsTableParams() {
        const rows = [];
        document.querySelectorAll('#statsRows .st-x, .stats-input-table .st-x').forEach((inp) => {
            const fInp = inp.parentElement ? inp.parentElement.querySelector('.st-f') : null;
            const f = fInp && String(fInp.value || '').trim() !== '' ? fInp.value : '1';
            String(inp.value || '').split(/[,\s،]+/).forEach((t) => { if (t !== '') rows.push({ x: t, f }); });
        });
        return { rows };
    }

    function statsTableNumbers() {
        const xs = document.querySelectorAll('#statsRows .st-x, .stats-input-table .st-x');
        const nums = [];
        xs.forEach(inp => {
            String(inp.value || '').split(/[,\s،]+/).forEach(t => {
                if (t !== '') nums.push(t);
            });
        });
        return nums.join(',');
    }

    function wireTeacherMode(moduleId) {
        const specs = TEACHER_WIRE[moduleId] || [];
        specs.forEach(spec => {
            const quickBtn = container.querySelector(spec.sel);
            if (!quickBtn) return;
            const tBtn = document.createElement('button');
            tBtn.type = 'button';
            tBtn.className = 'proof-action-btn solver-teacher-btn';
            tBtn.textContent = '🎓 حالت معلم — گام‌به‌گام یاد بگیر';
            tBtn.addEventListener('click', (e) => {
                const params = spec.params();
                if (params._only === false) {
                    if (typeof showAppAlert === 'function') {
                        showAppAlert('حالت معلم فعلاً برای «مرکزی → محاطی» فعال است؛ حالت را از منو انتخاب کن.', 'حالت معلم', 'info');
                    }
                    return;
                }
                const box = quickBtn.closest('.solver-result');
                const rid = box ? box.id : 'sR1';
                runGuided(e.target, rid, typeof spec.action === 'function' ? spec.action() : spec.action, () => spec.params());
            });
            quickBtn.insertAdjacentElement('afterend', tBtn);
        });
    }
    /* ═══════════ راند ۱۸: حالت معلم سطح مبحث — «گام‌به‌گام یاد بگیر» ═══════════
       برای هر ۱۳ مبحث + هر زیرمبحث (یونیت‌ها و درس‌های مسیر یادگیری):
       جلسهٔ سقراطی (ایده ← گام‌به‌گام ← پیش‌بینی ← جمع‌بندی) + درسنامه + تمرین */

    function escapeHtmlStr(s) {
        return String(s ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function faNumStr(n) {
        return String(n ?? '').replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]);
    }

    let teacherTopicsCache = null;
    let teacherTopicsGrade = null;

    async function fetchTeacherTopics() {
        const g = solverGrade();
        if (teacherTopicsCache && teacherTopicsGrade === g) return teacherTopicsCache;
        const res = await fetch(`/api/teacher/topics?grade=${encodeURIComponent(g)}`, { cache: 'no-store' });
        const data = await res.json();
        if (!data.success) throw new Error(data.error || 'خطا در بارگذاری مباحث معلم');
        teacherTopicsCache = data;
        teacherTopicsGrade = g;
        return data;
    }

    function startPractice(quizTopicIds) {
        const ids = (quizTopicIds || []).filter(Number.isFinite);
        if (!ids.length) return;
        window.__pendingQuizTopicIds = ids;
        if (typeof navigateToPage === 'function') navigateToPage('quiz', { force: true });
    }

    function openLearnLessonBridge(lessonId) {
        if (!lessonId) return;
        if (typeof window.openLearnLesson === 'function') {
            window.openLearnLesson(lessonId);
            return;
        }
        window.__pendingLessonId = lessonId;
        if (typeof navigateToPage === 'function') navigateToPage('learn', { force: true });
    }

    async function openLessonTeacherSession(sessionBox, lessonId) {
        sessionBox.innerHTML = `<div class="solver-loading"><span class="solver-loading__spinner"></span><span class="solver-loading__text">معلم در حال آماده‌سازی درس…</span></div>`;
        try {
            const res = await fetch(`/api/teacher/lesson/${encodeURIComponent(lessonId)}`, { cache: 'no-store' });
            const data = await res.json();
            if (!data.success || !data.plan) throw new Error(data.error || 'درس یافت نشد');
            playTopicPlan(sessionBox, data.plan, {
                quizTopicIds: null,
                lessonId: data.lessonId,
                nextLessonId: data.nextLessonId,
                prevLessonId: data.prevLessonId,
                position: data.position,
                lessonCount: data.lessonCount,
                title: data.title,
                icon: data.icon,
            });
        } catch (err) {
            sessionBox.innerHTML = `<div class="tt-session__err">⚠️ ${err.message || 'خطا'}</div>`;
        }
    }

    function playTopicPlan(box, plan, opts = {}) {
        box.innerHTML = `
            <div class="tmode tt-session">
                <div class="tmode__head">
                    <span class="tmode__icon">🎓</span>
                    <span>${opts.icon ? opts.icon + ' ' : ''}${opts.title ? escapeHtmlStr(opts.title) : 'حالت معلم'}</span>
                    <span class="tmode__strategy">${plan.strategy || ''}</span>
                    ${opts.position !== undefined && opts.lessonCount ? `<span class="tt-pos">${faNumStr(opts.position + 1)} از ${faNumStr(opts.lessonCount)}</span>` : ''}
                    <button type="button" class="tt-close" title="بستن جلسه">✕</button>
                </div>
                <div class="tmode__goal">📌 ${plan.goal || ''}</div>
                <div class="tmode__body"></div>
            </div>`;
        const session = box.querySelector('.tmode');
        const body = box.querySelector('.tmode__body');
        box.querySelector('.tt-close').addEventListener('click', () => { box.innerHTML = ''; });
        const scrollIn = (el) => { if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };

        /* مرحلهٔ ۱ — انتخاب ایده */
        const sQ = plan.strategyQ || {};
        const sItems = shuffleOpts(sQ.opts || [], sQ.a);
        if (!sItems.some((it) => it.correct)) solverGuidedTimeout(startSteps, 0); // بدون جوابِ معلوم: مرحلهٔ گزینه حذف می‌شود
        const stage1 = document.createElement('div');
        stage1.className = 'tmode__stage tmode__stage--strategy';
        stage1.innerHTML = `
            <div class="tmode__q">🧭 ${sQ.q || 'کدام ایده پایه درست است؟'}</div>
            <div class="tmode__opts">${tOptsHtml(sItems)}</div>
            <div class="tmode__why" hidden></div>`;
        body.appendChild(stage1);
        tMath(stage1);
        tBindOpts(stage1.querySelector('.tmode__opts'), sItems, (ok) => {
            const why = stage1.querySelector('.tmode__why');
            why.hidden = false;
            why.className = `tmode__why ${ok ? 'tmode__why--ok' : 'tmode__why--no'}`;
            why.innerHTML = `${ok ? '✅ درست است!' : '🔍 نه، دقت کن:'} ${sQ.why || ''}`;
            tMath(why);
            solverGuidedTimeout(() => { if (body.isConnected) startSteps(); }, 900);
        }, (pick) => ({
            topic_title: plan.strategy || '',
            question: sQ.q || plan.goal || '',
            step_text: 'انتخاب روش حل',
            my_answer: (pick && pick.text != null) ? String(pick.text).replace(/<[^>]*>/g, "") : "",
        }));

        /* مرحلهٔ ۲ — گام‌به‌گام */
        function startSteps() {
            let idx = 0;
            const wrap = document.createElement('div');
            wrap.className = 'tmode__steps';
            body.appendChild(wrap);
            const nextStep = () => {
                if (idx >= (plan.steps || []).length) { startFinal(); return; }
                const st = plan.steps[idx++];
                const card = document.createElement('div');
                card.className = 'tmode__step';
                card.innerHTML = `
                    <div class="tmode__think">
                        <div class="tmode__think-q">🤔 ${st.q || 'اول خودت فکر کن…'}</div>
                        <button type="button" class="tmode__reveal">نمایش گام</button>
                    </div>
                    <div class="tmode__detail" hidden>
                        <div class="tmode__step-h">${st.h || ''}</div>
                        <div class="tmode__step-t">${st.t || ''}</div>
                    </div>`;
                wrap.appendChild(card);
                scrollIn(card);
                const reveal = card.querySelector('.tmode__reveal');
                reveal.addEventListener('click', () => {
                    reveal.disabled = true;
                    card.querySelector('.tmode__think').classList.add('tmode__think--done');
                    const det = card.querySelector('.tmode__detail');
                    det.hidden = false;
                    tMath(det);
                    card.classList.add('tmode__step--open');
                    solverGuidedTimeout(() => { if (body.isConnected) nextStep(); }, 500);
                });
            };
            nextStep();
        }

        /* مرحلهٔ ۳ — پیش‌بینی نهایی */
        function startFinal() {
            const fQ = plan.finalQ || {};
            if (!fQ || !Array.isArray(fQ.opts) || !fQ.opts.length) { showAnswer(true); return; }
            const fItems = shuffleOpts(fQ.opts || [], fQ.a);
            if (!fItems.some((it) => it.correct)) { showAnswer(true); return; } // بدون جوابِ معلوم: گزینه نشان داده نمی‌شود
            const stage3 = document.createElement('div');
            stage3.className = 'tmode__stage tmode__stage--final';
            stage3.innerHTML = `
                <div class="tmode__q">🎯 ${fQ.q || 'پس جمع‌بندی چیست؟'}</div>
                <div class="tmode__opts">${tOptsHtml(fItems)}</div>
                <div class="tmode__why" hidden></div>`;
            body.appendChild(stage3);
            tMath(stage3);
            scrollIn(stage3);
            tBindOpts(stage3.querySelector('.tmode__opts'), fItems, (ok) => {
                const why = stage3.querySelector('.tmode__why');
                why.hidden = false;
                why.className = `tmode__why ${ok ? 'tmode__why--ok' : 'tmode__why--no'}`;
                why.innerHTML = `${ok ? '🎉 آفرین! خودت کشفش کردی:' : '💡 نزدیک بود!'} ${fQ.why || ''}`;
                tMath(why);
                if (ok && window.fx && typeof window.fx.confetti === 'function') {
                    try { window.fx.confetti(1400); } catch (_) { }
                }
                showAnswer(ok);
            }, (pick) => ({
                topic_title: plan.strategy || '',
                question: fQ.q || plan.goal || '',
                step_text: 'پیش‌بینی جواب نهایی',
                my_answer: (pick && pick.text != null) ? String(pick.text).replace(/<[^>]*>/g, "") : "",
            }));
        }

        /* مرحلهٔ ۴ — جمع‌بندی + پیوندها */
        function showAnswer(ok) {
            const ans = plan.answer || {};
            const foot = document.createElement('div');
            foot.className = `tmode__answer ${ok ? 'tmode__answer--win' : ''}`;
            foot.innerHTML = `
                <div class="tmode__answer-head">✅ ${ans.label || 'جمع‌بندی'}</div>
                <div class="tmode__answer-value">${ans.value || ''}</div>
                <div class="proof-controls tmode__foot tt-foot"></div>`;
            body.appendChild(foot);
            tMath(foot);
            scrollIn(foot);
            const footRow = foot.querySelector('.tt-foot');

            if (opts.lessonId) {
                const lsBtn = document.createElement('button');
                lsBtn.type = 'button';
                lsBtn.className = 'proof-action-btn tt-btn tt-btn--lesson';
                lsBtn.textContent = '📖 درسنامهٔ کامل همین درس';
                lsBtn.addEventListener('click', () => openLearnLessonBridge(opts.lessonId));
                footRow.appendChild(lsBtn);
            }
            if (opts.nextLessonId) {
                const nextBtn = document.createElement('button');
                nextBtn.type = 'button';
                nextBtn.className = 'proof-action-btn tt-btn tt-btn--next';
                nextBtn.textContent = '⬅️ درس بعدی';
                nextBtn.addEventListener('click', () => openLessonTeacherSession(box, opts.nextLessonId));
                footRow.appendChild(nextBtn);
            }
            if (opts.prevLessonId) {
                const prevBtn = document.createElement('button');
                prevBtn.type = 'button';
                prevBtn.className = 'proof-action-btn tt-btn';
                prevBtn.textContent = '➡️ درس قبلی';
                prevBtn.addEventListener('click', () => openLessonTeacherSession(box, opts.prevLessonId));
                footRow.appendChild(prevBtn);
            }
            if (opts.quizTopicIds && opts.quizTopicIds.length) {
                const qBtn = document.createElement('button');
                qBtn.type = 'button';
                qBtn.className = 'proof-action-btn tt-btn tt-btn--quiz';
                qBtn.textContent = '📝 تمرین این مبحث در آزمون';
                qBtn.addEventListener('click', () => startPractice(opts.quizTopicIds));
                footRow.appendChild(qBtn);
            }
        }
    }

    /* ═══ راند ۳۳: نوار معلم AI در حل‌گر — teach/example/advanced با KB مبحث ═══ */
    function wireSolverTutorBar(panel, mod) {
        const out = panel.querySelector('.sv-tutor__out');
        if (!out) return;
        const fmt = (t) => (typeof MDRender !== 'undefined' && MDRender.render)
            ? MDRender.render(String(t || ''))
            : escapeHtmlStr(String(t || ''));
        const tex = (el) => {
            if (window.MDRender && typeof MDRender.tex === 'function') {
                try { MDRender.tex(el); } catch (_) { }
            }
        };
        panel.querySelectorAll('.sv-tutor__btn[data-svt]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const act = btn.dataset.svt;
                const label = btn.textContent;
                btn.disabled = true;
                btn.textContent = '⏳ معلم در حال آماده‌سازی…';
                try {
                    const res = await fetch('/api/tutor/solver', {
                        method: 'POST',
                        credentials: 'same-origin',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ topic_title: mod.title || '', action: act, difficulty: 'متوسط' }),
                    });
                    const r = await res.json().catch(() => ({}));
                    if (!r.success) {
                        out.hidden = false;
                        out.innerHTML = `<div class="sv-tutor__card sv-tutor__card--err">⚠️ ${escapeHtmlStr(r.error || 'الان ممکن نشد؛ کمی بعد دوباره امتحان کن')}</div>`;
                        return;
                    }
                    let html = '';
                    if (act === 'example' && r.example) {
                        html = `<div class="sv-tutor__card">
                            <div class="sv-tutor__head">✏️ مثال تازه از «${escapeHtmlStr(mod.title || '')}»</div>
                            <div class="sv-tutor__q">${fmt(r.example.q)}</div>
                            <ol class="sv-tutor__steps">${(r.example.steps || []).map(s => `<li>${fmt(s.text)}</li>`).join('')}</ol>
                            ${r.example.answer ? `<div class="sv-tutor__ans">✅ جواب: ${fmt(r.example.answer)}</div>` : ''}
                            ${r.why ? `<div class="sv-tutor__why">💡 ${fmt(r.why)}</div>` : ''}
                        </div>`;
                    } else {
                        html = `<div class="sv-tutor__card">
                            <div class="sv-tutor__head">${act === 'advanced' ? '🚀 نگاه عمیق‌تر به «' + escapeHtmlStr(mod.title || '') + '»' : '🧑‍🏫 درس معلم هوشمند — «' + escapeHtmlStr(mod.title || '') + '»'}</div>
                            <div class="sv-tutor__body">${fmt(r.text || '')}</div>
                        </div>`;
                    }
                    out.hidden = false;
                    out.innerHTML = html + '<button type="button" class="sv-tutor__close" id="sv-tutor-close">بستن ✖</button>';
                    tex(out);
                    const c = out.querySelector('#sv-tutor-close');
                    if (c) c.addEventListener('click', () => { out.hidden = true; out.innerHTML = ''; });
                    try { out.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) { }
                } catch (e) {
                    out.hidden = false;
                    out.innerHTML = `<div class="sv-tutor__card sv-tutor__card--err">⚠️ ${escapeHtmlStr(e.message || 'خطای ارتباط با سرور')}</div>`;
                } finally {
                    btn.disabled = false;
                    btn.textContent = label;
                }
            });
        });
    }

    async function mountTopicTeacher(moduleId) {
        const seq = topicSeq;
        let mod;
        try {
            const data = await fetchTeacherTopics();
            mod = (data.modules || []).find(m => m.id === moduleId);
        } catch (_) {
            return; /* بی‌صدا — پنل اصلی سالم می‌ماند */
        }
        if (!mod || seq !== topicSeq) return; // کاربر صفحه را ترک کرده است
        container.querySelector('.tt-panel')?.remove();

        const panel = document.createElement('div');
        panel.className = 'tt-panel';

        const unitsHtml = (mod.units || []).map((u, ui) => {
            const lessons = (u.lessons || []).slice(0, 24);
            const more = Math.max(0, (u.lessonCount || 0) - lessons.length);
            return `
                <details class="tt-unit" ${ui === 0 ? 'open' : ''}>
                    <summary>
                        <span class="tt-unit__icon">${u.icon || '📦'}</span>
                        <span class="tt-unit__body">
                            <b>${escapeHtmlStr(u.title || '')}</b>
                            <small>${escapeHtmlStr(u.subtitle || '')}</small>
                        </span>
                        <span class="tt-unit__count">${faNumStr(u.lessonCount || 0)} درس</span>
                    </summary>
                    <div class="tt-lessons">
                        ${lessons.map(l => `
                            <button type="button" class="tt-lesson" data-tt-lesson="${l.id}">
                                <span class="tt-lesson__icon">${l.icon || '⭐'}</span>
                                <span class="tt-lesson__title">${escapeHtmlStr(l.title || '')}</span>
                                <span class="tt-lesson__go">🎓 یاد بگیر</span>
                            </button>`).join('')}
                        ${more > 0 ? `<div class="tt-more">و ${faNumStr(more)} درس دیگر در مسیر یادگیری…</div>` : ''}
                    </div>
                </details>`;
        }).join('');

        panel.innerHTML = `
            <div class="tt-panel__head">
                <span class="tt-panel__orb">🎓</span>
                <div class="tt-panel__titles">
                    <b>حالت معلم — گام‌به‌گام یاد بگیر</b>
                    <small>${escapeHtmlStr(mod.title)} · ${faNumStr(mod.lessonCount)} درس · ${faNumStr(mod.questionCount)} سوال آمادهٔ تمرین</small>
                </div>
                <div class="tt-panel__actions">
                    <button type="button" class="proof-action-btn tt-btn tt-btn--overview">🚀 شروع از اصول</button>
                    <button type="button" class="proof-action-btn tt-btn tt-btn--quiz">📝 تمرین مبحث</button>
                </div>
            </div>
            <div class="sv-tutor">
                <div class="sv-tutor__bar">
                    <span class="sv-tutor__label">🤖 معلم هوشمند:</span>
                    <button type="button" class="sv-tutor__btn" data-svt="teach">🧑‍🏫 از اول درسم بده</button>
                    <button type="button" class="sv-tutor__btn" data-svt="example">✏️ مثال جدید بساز</button>
                    <button type="button" class="sv-tutor__btn" data-svt="advanced">🚀 عمیق‌ترش کن</button>
                </div>
                <div class="sv-tutor__out" id="sv-tutor-out" hidden></div>
            </div>
            <div class="ai-suggest tt-ai" id="tt-ai-suggest"></div>
            ${unitsHtml ? `<div class="tt-units">${unitsHtml}</div>` : '<div class="tt-units tt-units--empty">برای این مبحث هنوز زیرمبحثی ثبت نشده است.</div>'}
            <div class="tt-sessionbox"></div>`;

        wireSolverTutorBar(panel, mod);

        // راند ۲۱: پیشنهادهای اختصاصی معلم با AI — مرتبط با همین مبحث
        if (window.TeacherAI) window.TeacherAI.load(panel.querySelector('#tt-ai-suggest'), 'solver', mod.title || '');

        const sessionBox = panel.querySelector('.tt-sessionbox');
        const overviewBtn = panel.querySelector('.tt-btn--overview');
        overviewBtn.addEventListener('click', () => {
            if (mod.plan) playTopicPlan(sessionBox, mod.plan, { quizTopicIds: mod.quizTopicIds, title: mod.title, icon: mod.icon });
        });
        panel.querySelector('.tt-btn--quiz').addEventListener('click', () => startPractice(mod.quizTopicIds));
        panel.querySelectorAll('[data-tt-lesson]').forEach(btn => {
            btn.addEventListener('click', () => openLessonTeacherSession(sessionBox, btn.dataset.ttLesson));
        });

        const wrap = container.querySelector('.proof-detail-container');
        if (wrap) wrap.prepend(panel);
        else container.prepend(panel);

        /* راند ۱۸: ورود مستقیم از مسیر یادگیری — جلسهٔ مبحث خودکار باز شود */
        if (window.__pendingTeacherTopic === moduleId) {
            window.__pendingTeacherTopic = null;
            solverGuidedTimeout(() => { if (overviewBtn.isConnected) overviewBtn.click(); }, 350);
        }
    }

    /* ═══════════════════ پایان حالت معلم ═══════════════════ */

    function renderNumbers() {
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('گزینه ۱ — ب.م.م / ک.م.م / تجزیه', `
                    <div class="proof-controls">
                        <input id="sNums" type="text" placeholder="مثال: 12, 18, 24" style="min-width:200px;">
                        <button class="proof-action-btn" data-a="gcd">محاسبه ب.م.م</button>
                        <button class="proof-action-btn" data-a="lcm">محاسبه ک.م.م</button>
                        <button class="proof-action-btn" data-a="prime_factors">تجزیه به عوامل اول</button>
                    </div>
                    ${resultBox('sR1')}
                `)}
                ${section('گزینه ۲ — اعداد اول', `
                    <div class="proof-controls">
                        <input id="sPrimeN" type="number" placeholder="عدد" style="width:100px;">
                        <button class="proof-action-btn" data-a="nearest_prime">نزدیک‌ترین عدد اول</button>
                        <button class="proof-action-btn" data-a="nearest_semiprime">نزدیک‌ترین عدد تقریباً اول</button>
                    </div>
                    ${resultBox('sR2')}
                `)}
                ${section('گزینه ۳ — محاسبه دقیق کسر', `
                    <div class="proof-controls">
                        <input id="sFrac" type="text" placeholder="1/2 + 1/3" style="min-width:180px;">
                        <button class="proof-action-btn" data-a="fraction">محاسبه دقیق کسر</button>
                    </div>
                    ${resultBox('sR3')}
                `)}
            </div>`;

        container.querySelector('[data-a="gcd"]').onclick = e => run(e.target, 'sR1', 'gcd', () => ({ text: document.getElementById('sNums').value }));
        container.querySelector('[data-a="lcm"]').onclick = e => run(e.target, 'sR1', 'lcm', () => ({ text: document.getElementById('sNums').value }));
        container.querySelector('[data-a="prime_factors"]').onclick = e => run(e.target, 'sR1', 'prime_factors', () => ({ text: document.getElementById('sNums').value }));
        container.querySelector('[data-a="nearest_prime"]').onclick = e => run(e.target, 'sR2', 'nearest_prime', () => ({ n: document.getElementById('sPrimeN').value }));
        container.querySelector('[data-a="nearest_semiprime"]').onclick = e => run(e.target, 'sR2', 'nearest_semiprime', () => ({ n: document.getElementById('sPrimeN').value }));
        container.querySelector('[data-a="fraction"]').onclick = e => run(e.target, 'sR3', 'fraction', () => ({ expr: document.getElementById('sFrac').value }));
    }

    function renderPrimes() {
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('تحلیل مقسوم‌علیه‌های یک عدد', `
                    <p class="step-description" style="margin-bottom:10px;">
                        یک عدد وارد کنید — تعداد مقسوم‌علیه‌ها، خود مقسوم‌علیه‌ها، مجموع و حاصل‌ضرب همه را می‌دهد.
                    </p>
                    <div class="proof-controls">
                        <input id="prDivN" type="number" min="1" placeholder="مثال: 36" style="width:120px;">
                        <button class="proof-action-btn" id="btnDivFull">تحلیل کامل</button>
                    </div>${resultBox('sR1')}`)}
                ${section('اعداد با ب.م.م ۱ نسبت به x', `
                    <p class="step-description" style="margin-bottom:10px;">
                        <span class="m">x</span> و <span class="m">y</span> را وارد کنید — تعداد و فهرست اعداد طبیعی <span class="m">n</span> که
                        <span class="m">\\gcd(n,x)=1</span> و <span class="m">n &lt; y</span>.
                    </p>
                    <div class="proof-controls">
                        <label for="prX">x</label><input id="prX" type="number" min="0" placeholder="مثال: 10" style="width:100px;">
                        <label for="prY">y</label><input id="prY" type="number" min="2" placeholder="مثال: 50" style="width:100px;">
                        <button class="proof-action-btn" id="btnPrimesBetween">محاسبه</button>
                    </div>${resultBox('sR2')}`)}
            </div>`;
        document.getElementById('btnDivFull').onclick = e => run(e.target, 'sR1', 'divisors_full', () => ({
            n: document.getElementById('prDivN').value,
        }));
        document.getElementById('btnPrimesBetween').onclick = e => run(e.target, 'sR2', 'primes_between', () => ({
            x: document.getElementById('prX').value,
            y: document.getElementById('prY').value,
        }));
    }

    function renderAlgebra() {
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section(algTitle('معادله خطی', 'ax + b = c'), `
                    <div class="proof-controls">
                        ${field('a', '<input id="lA" type="text" inputmode="text" dir="ltr" style="width:70px;">')}
                        ${field('b', '<input id="lB" type="text" inputmode="text" dir="ltr" style="width:70px;">')}
                        ${field('c', '<input id="lC" type="text" inputmode="text" dir="ltr" style="width:70px;">')}
                        <button class="proof-action-btn" id="btnLinear">حل معادله خطی</button>
                    </div>${resultBox('sR1')}`)}
                ${section(algTitle('معادله درجه دوم', 'ax² + bx + c = 0'), `
                    <div class="proof-controls">
                        ${field('a', '<input id="qA" type="text" dir="ltr" style="width:70px;">')}
                        ${field('b', '<input id="qB" type="text" dir="ltr" style="width:70px;">')}
                        ${field('c', '<input id="qC" type="text" dir="ltr" style="width:70px;">')}
                        <button class="proof-action-btn" id="btnQuad">حل معادله درجه دوم</button>
                    </div>${resultBox('sR2')}`)}
                ${section(algTitle('تجزیه چندجمله‌ای', 'ax² + bx + c'), `
                    <div class="proof-controls">
                        ${field('a', '<input id="fA" type="text" dir="ltr" style="width:70px;">')}
                        ${field('b', '<input id="fB" type="text" dir="ltr" style="width:70px;">')}
                        ${field('c', '<input id="fC" type="text" dir="ltr" style="width:70px;">')}
                        <button class="proof-action-btn" id="btnFactor">تجزیه به عوامل جبری</button>
                    </div>${resultBox('sR3')}`)}
            </div>`;
        document.getElementById('btnLinear').onclick = e => run(e.target, 'sR1', 'linear', () => ({
            a: document.getElementById('lA').value, b: document.getElementById('lB').value, c: document.getElementById('lC').value,
        }));
        document.getElementById('btnQuad').onclick = e => run(e.target, 'sR2', 'quadratic', () => ({
            a: document.getElementById('qA').value, b: document.getElementById('qB').value, c: document.getElementById('qC').value,
        }));
        document.getElementById('btnFactor').onclick = e => run(e.target, 'sR3', 'poly_factor', () => ({
            a: document.getElementById('fA').value, b: document.getElementById('fB').value, c: document.getElementById('fC').value,
        }));
    }

    function renderPythagorean() {
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('محاسبه وتر', `
                    <div class="proof-controls">
                        ${field('a', '<input id="pA1" dir="ltr" style="width:80px;">')}
                        ${field('b', '<input id="pB1" dir="ltr" style="width:80px;">')}
                        <button class="proof-action-btn" id="btnPc">محاسبه وتر (c)</button>
                    </div>${resultBox('sR1')}`)}
                ${section('محاسبه ضلع', `
                    <div class="proof-controls">
                        ${field('a', '<input id="pA2" dir="ltr" style="width:80px;">')}
                        ${field('c', '<input id="pC2" dir="ltr" style="width:80px;">')}
                        <button class="proof-action-btn" id="btnPb">محاسبه ضلع (b)</button>
                    </div>${resultBox('sR2')}`)}
            </div>`;
        document.getElementById('btnPc').onclick = e => run(e.target, 'sR1', 'pyth_c', () => ({
            a: document.getElementById('pA1').value, b: document.getElementById('pB1').value,
        }));
        document.getElementById('btnPb').onclick = e => run(e.target, 'sR2', 'pyth_b', () => ({
            a: document.getElementById('pA2').value, c: document.getElementById('pC2').value,
        }));
    }

    function renderProbability() {
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('احتمال ساده', `
                    <div class="proof-controls">
                        ${field('مطلوب', '<input id="prFav" dir="ltr" style="width:80px;">')}
                        ${field('کل', '<input id="prTot" dir="ltr" style="width:80px;">')}
                        <button class="proof-action-btn" id="btnPr">محاسبه احتمال</button>
                    </div>${resultBox('sR1')}`)}
                ${section('ترکیب و جایگشت', `
                    <div class="proof-controls">
                        ${field('n', '<input id="prN" dir="ltr" style="width:70px;">')}
                        ${field('r', '<input id="prR" dir="ltr" style="width:70px;">')}
                        <button class="proof-action-btn" id="btnCr">nCr</button>
                        <button class="proof-action-btn" id="btnPr2">nPr</button>
                    </div>${resultBox('sR2')}`)}
                ${section('اجتماع احتمالات', `
                    <div class="proof-controls">
                        ${field('P(A)', '<input id="pa" dir="ltr" style="width:70px;">')}
                        ${field('P(B)', '<input id="pb" dir="ltr" style="width:70px;">')}
                        ${field('P(A∩B)', '<input id="pab" dir="ltr" style="width:70px;">')}
                        <button class="proof-action-btn" id="btnUnion">P(A∪B)</button>
                    </div>${resultBox('sR3')}`)}
            </div>`;
        document.getElementById('btnPr').onclick = e => run(e.target, 'sR1', 'probability', () => ({
            fav: document.getElementById('prFav').value, total: document.getElementById('prTot').value,
        }));
        document.getElementById('btnCr').onclick = e => run(e.target, 'sR2', 'comb', () => ({
            n: document.getElementById('prN').value, r: document.getElementById('prR').value,
        }));
        document.getElementById('btnPr2').onclick = e => run(e.target, 'sR2', 'perm', () => ({
            n: document.getElementById('prN').value, r: document.getElementById('prR').value,
        }));
        document.getElementById('btnUnion').onclick = e => run(e.target, 'sR3', 'union_prob', () => ({
            pa: document.getElementById('pa').value, pb: document.getElementById('pb').value, pab: document.getElementById('pab').value,
        }));
    }

    function renderVectors() {
        const fields = `
            <div class="proof-controls" style="flex-wrap:wrap;">
                ${field('x₁', '<input id="vx1" dir="ltr" style="width:70px;">')}
                ${field('y₁', '<input id="vy1" dir="ltr" style="width:70px;">')}
                ${field('x₂', '<input id="vx2" dir="ltr" style="width:70px;">')}
                ${field('y₂', '<input id="vy2" dir="ltr" style="width:70px;">')}
                ${field('k', '<input id="vk" dir="ltr" style="width:70px;">')}
            </div>`;
        const btns = [
            ['جمع برداری', 'vec_add'], ['تفاضل', 'vec_sub'], ['اندازه‌ها', 'vec_mag'],
            ['ضرب داخلی', 'vec_dot'], ['زاویه (درجه)', 'vec_angle'], ['ضرب اسکالر', 'vec_scale'],
            ['بردار واحد', 'vec_unit'], ['تصویر v₁ بر v₂', 'vec_proj'], ['مساحت', 'vec_area'],
            ['عمود بودن؟', 'vec_perp'], ['موازی بودن؟', 'vec_para'],
        ];
        const btnHtml = btns.map(([t, a]) => `<button class="proof-action-btn" data-va="${a}">${t}</button>`).join('');
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('عملیات برداری', fields + `<div class="proof-controls" style="flex-wrap:wrap;">${btnHtml}</div>${resultBox('sR1')}`)}
            </div>`;
        const params = () => ({
            x1: document.getElementById('vx1').value, y1: document.getElementById('vy1').value,
            x2: document.getElementById('vx2').value, y2: document.getElementById('vy2').value,
            k: document.getElementById('vk').value,
        });
        container.querySelectorAll('[data-va]').forEach(btn => {
            btn.onclick = e => run(e.target, 'sR1', btn.dataset.va, params);
        });
    }

    function renderTriangle() {
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('مثلث', `
                    <div class="proof-controls">
                        ${field('a', '<input id="ta" dir="ltr" style="width:70px;">')}
                        ${field('b', '<input id="tb" dir="ltr" style="width:70px;">')}
                        ${field('c', '<input id="tc" dir="ltr" style="width:70px;">')}
                        <button class="proof-action-btn" id="btnTriOk">بررسی وجود مثلث</button>
                        <button class="proof-action-btn" id="btnTriType">نوع مثلث</button>
                    </div>${resultBox('sR1')}`)}
                ${section('زوایای مثلث (پایهٔ ۹ — استدلال)', `
                    <p class="step-description" style="margin-bottom:10px;">
                        دو زاویه را بده و سومی را «؟» بگذار؛ قضیهٔ مجموع زوایا و زاویهٔ خارجی گام‌به‌گام ساخته می‌شود.
                    </p>
                    <div class="proof-controls">
                        ${field('زاویهٔ A', '<input id="tgA" dir="ltr" style="width:70px;" placeholder="50">')}
                        ${field('زاویهٔ B', '<input id="tgB" dir="ltr" style="width:70px;" placeholder="60">')}
                        ${field('زاویهٔ C', '<input id="tgC" dir="ltr" style="width:70px;" placeholder="؟">')}
                        <button class="proof-action-btn" id="btnTriAng">پیدا کردن زاویهٔ مجهول</button>
                    </div>${resultBox('sR3')}`)}
                ${section('دایره', `
                    <div class="proof-controls">
                        <select id="circleMode">
                            <option value="circle_central_to_inscribed">مرکزی → محاطی</option>
                            <option value="circle_inscribed_to_central">محاطی → مرکزی</option>
                            <option value="circle_tangent">ظلی (کمان)</option>
                            <option value="circle_interior">داخلی (دو کمان)</option>
                            <option value="circle_exterior">خارجی (دو کمان)</option>
                            <option value="circle_arc">طول کمان</option>
                        </select>
                        ${field('مقدار ۱', '<input id="cv1" dir="ltr" style="width:80px;">')}
                        ${field('مقدار ۲', '<input id="cv2" dir="ltr" style="width:80px;">')}
                        <button class="proof-action-btn" id="btnCircle">محاسبه</button>
                    </div>${resultBox('sR2')}`)}
            </div>`;
        const abc = () => ({
            a: document.getElementById('ta').value, b: document.getElementById('tb').value, c: document.getElementById('tc').value,
        });
        document.getElementById('btnTriOk').onclick = e => run(e.target, 'sR1', 'triangle_exists', abc);
        document.getElementById('btnTriType').onclick = e => run(e.target, 'sR1', 'triangle_type', abc);
        document.getElementById('btnTriAng').onclick = e => run(e.target, 'sR3', 'triangle_angles', () => ({
            a: document.getElementById('tgA').value,
            b: document.getElementById('tgB').value,
            c: document.getElementById('tgC').value,
        }));
        document.getElementById('btnCircle').onclick = e => run(e.target, 'sR2', document.getElementById('circleMode').value, () => ({
            v1: document.getElementById('cv1').value, v2: document.getElementById('cv2').value,
        }));
    }

    function fitSolverCanvas(canvas, baseW, baseH) {
        const wrap = canvas.parentElement;
        const maxW = Math.min(baseW, Math.max(280, (wrap?.clientWidth || baseW) - 16));
        const ratio = baseW / baseH;
        let w = maxW;
        let h = w / ratio;
        canvas.width = Math.round(w);
        canvas.height = Math.round(h);
        canvas.style.width = w + 'px';
        canvas.style.height = h + 'px';
        return { scale: w / baseW };
    }

    function parseRadicalInputLegacy(raw) {
        let s = String(raw || '').trim().replace(/\s+/g, '');
        if (!s) return null;
        s = s.replace(/√(\d+(?:\.\d+)?)/g, 'sqrt($1)');

        const fracPow = s.match(/^(\d+(?:\.\d+)?)\^\((\d+)\/(\d+)\)$/);
        if (fracPow) {
            const x = parseFloat(fracPow[1]);
            const p = parseFloat(fracPow[2]);
            const q = parseFloat(fracPow[3]);
            if (q) return { value: Math.pow(x, p / q), label: `${fracPow[1]}^(${fracPow[2]}/${fracPow[3]})` };
        }

        const sqrtMatch = s.match(/^sqrt\((.+)\)$/i);
        if (sqrtMatch) {
            const inner = parseFloat(sqrtMatch[1]);
            if (!Number.isNaN(inner) && inner >= 0) return { value: Math.sqrt(inner), label: `√${inner}` };
        }

        const nthMatch = s.match(/^root\((.+),(\d+)\)$/i);
        if (nthMatch) {
            const x = parseFloat(nthMatch[1]);
            const n = parseInt(nthMatch[2], 10);
            if (n >= 2 && x >= 0) return { value: Math.pow(x, 1 / n), label: `${n}√${x}` };
        }

        const num = parseFloat(s.replace(/,/g, '.'));
        if (!Number.isNaN(num)) return { value: num, label: String(num) };
        return null;
    }

    function drawRadicalAxis(canvas, points, highlight) {
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const baseW = 720;
        const baseH = 180;
        const { scale } = fitSolverCanvas(canvas, baseW, baseH);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
        grad.addColorStop(0, '#1a3a5c');
        grad.addColorStop(1, '#0f172a');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.save();
        ctx.scale(scale, scale);

        const pad = 44;
        const axisY = 96;
        const axisW = baseW - pad * 2;
        const allVals = [...points.map(p => p.value), highlight ? highlight.value : 0];
        const maxVal = Math.max(4, ...allVals) * 1.2;
        const toX = v => pad + (v / maxVal) * axisW;
        const enFont = '"Vazirmatn", Tahoma, sans-serif';

        ctx.strokeStyle = 'rgba(174, 208, 234, 0.35)';
        ctx.lineWidth = 1;
        for (let i = 0; i <= Math.ceil(maxVal); i++) {
            const x = toX(i);
            ctx.beginPath();
            ctx.moveTo(x, axisY - 28);
            ctx.lineTo(x, axisY + 28);
            ctx.stroke();
        }

        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(pad - 10, axisY);
        ctx.lineTo(baseW - pad + 14, axisY);
        ctx.stroke();

        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.moveTo(baseW - pad + 14, axisY);
        ctx.lineTo(baseW - pad + 4, axisY - 6);
        ctx.lineTo(baseW - pad + 4, axisY + 6);
        ctx.closePath();
        ctx.fill();

        const tickStep = maxVal > 8 ? 2 : 1;
        for (let i = 0; i <= Math.ceil(maxVal); i += tickStep) {
            const x = toX(i);
            ctx.strokeStyle = 'rgba(226, 232, 240, 0.85)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(x, axisY - 8);
            ctx.lineTo(x, axisY + 8);
            ctx.stroke();
            ctx.fillStyle = '#cbd5e1';
            ctx.font = `600 13px ${enFont}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            ctx.fillText(String(i), x, axisY + 14);
        }

        function drawPoint(p, isHi) {
            const x = toX(p.value);
            const color = isHi ? '#fde68a' : '#aed0ea';
            const glow = isHi ? '#fbbf24' : '#6d9bc9';

            ctx.strokeStyle = isHi ? 'rgba(251, 191, 36, 0.55)' : 'rgba(109, 155, 201, 0.45)';
            ctx.lineWidth = isHi ? 2 : 1.5;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(x, axisY - 34);
            ctx.lineTo(x, axisY + 34);
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.shadowColor = glow;
            ctx.shadowBlur = isHi ? 14 : 8;
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(x, axisY, isHi ? 8 : 6, 0, Math.PI * 2);
            ctx.fill();
            ctx.shadowBlur = 0;

            ctx.fillStyle = isHi ? '#fef9c3' : '#f0f8ff';
            ctx.font = `700 ${isHi ? 15 : 14}px ${enFont}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.fillText(p.label, x, axisY - 40);

            ctx.fillStyle = isHi ? '#fde68a' : '#94a3b8';
            ctx.font = `600 12px ${enFont}`;
            ctx.textBaseline = 'top';
            ctx.fillText(`≈ ${p.value.toFixed(3)}`, x, axisY + 32);
        }

        points.forEach(p => {
            if (highlight && p.label === highlight.label) return;
            drawPoint(p, false);
        });
        if (highlight) drawPoint(highlight, true);

        ctx.restore();
    }

    function renderPowers() {
        const presetRadicals = [
            { label: '√2', value: Math.SQRT2 },
            { label: '√3', value: Math.sqrt(3) },
            { label: '√5', value: Math.sqrt(5) },
            { label: '∛2', value: Math.pow(2, 1 / 3) },
            { label: '∛8', value: 2 },
            { label: '2^(3/2)', value: Math.pow(2, 1.5) },
        ];

        container.innerHTML = `
            <div class="proof-detail-container">
                ${section(algTitle('توان', 'a^n'), `
                    <p class="step-description" style="margin-bottom:8px;">عبارات توان‌دار: 2^5 ، (3+2)^4 ، x^2</p>
                    <div class="proof-controls">
                        <input id="pwExpr" type="text" placeholder="مثال: 2^5 یا (3+2)^4" style="min-width:200px;">
                        <button class="proof-action-btn" id="btnPowerExpr">محاسبه توان</button>
                    </div>${resultBox('sR1')}`)}
                ${section(algTitle('جذر', '√x'), `
                    <div class="proof-controls">
                        ${field('عدد', '<input id="sqrtX" dir="ltr" type="text" style="width:120px;">')}
                        <button class="proof-action-btn" id="btnSqrt">محاسبه جذر</button>
                    </div>${resultBox('sR2')}`)}
                ${section(algTitle('ریشه n ام', 'ⁿ√x'), `
                    <div class="proof-controls">
                        ${field('درجه', '<input id="rtN" dir="ltr" type="number" value="3" min="2" style="width:70px;">')}
                        ${field('عدد', '<input id="rtX" dir="ltr" type="text" style="width:120px;">')}
                        <button class="proof-action-btn" id="btnRoot">محاسبه ریشه</button>
                    </div>${resultBox('sR3')}`)}
                ${section('📏 نمایش عدد رادیکالی روی محور اعداد', `
                    <p class="step-description" style="margin-bottom:10px;">
                        عبارت رادیکالی یا توان کسری وارد کنید:
                        <span class="mixed-line"><span class="mixed-fa">مثال‌ها</span><span class="mixed-math"><span class="m">sqrt(2)</span> ، <span class="m">√3</span> ، <span class="m">2^(3/2)</span> ، <span class="m">root(8,3)</span></span></span>
                    </p>
                    <div class="proof-controls" style="flex-wrap:wrap;">
                        <input id="radicalInput" type="text" placeholder="مثال: sqrt(2) یا 5^(1/2)" style="min-width:180px;font-family:var(--font-en);">
                        <button class="proof-action-btn" id="btnPlotRadical">نمایش روی محور</button>
                    </div>
                    <div class="radical-preset-row">
                        ${presetRadicals.map((p, i) => `<button type="button" class="radical-preset-btn" data-radical-idx="${i}">${p.label}</button>`).join('')}
                    </div>
                    <div class="proof-visual solver-axis-visual">
                        <canvas id="radicalAxisCanvas"></canvas>
                    </div>
                    <div id="radicalAxisHint" class="step-description solver-axis-hint">یک عدد رادیکالی انتخاب یا وارد کنید.</div>
                `)}
            </div>`;

        document.getElementById('btnPowerExpr').onclick = e => run(e.target, 'sR1', 'power_expr', () => ({
            expr: document.getElementById('pwExpr').value,
        }));
        document.getElementById('btnSqrt').onclick = e => run(e.target, 'sR2', 'sqrt', () => ({
            x: document.getElementById('sqrtX').value,
        }));
        document.getElementById('btnRoot').onclick = e => run(e.target, 'sR3', 'nth_root', () => ({
            x: document.getElementById('rtX').value,
            n: document.getElementById('rtN').value,
        }));

        const canvas = document.getElementById('radicalAxisCanvas');
        const hint = document.getElementById('radicalAxisHint');
        let highlight = null;

        function refreshAxis() {
            drawRadicalAxis(canvas, presetRadicals, highlight);
        }

        document.getElementById('btnPlotRadical').onclick = () => {
            const parsed = parseRadicalInput(document.getElementById('radicalInput').value);
            if (!parsed) {
                hint.textContent = 'عبارت نامعتبر است. مثال: sqrt(2) یا 2^(3/2)';
                highlight = null;
            } else {
                highlight = parsed;
                hint.innerHTML = `<strong>${escapeHtmlStr(parsed.label)}</strong> ≈ ${parsed.value.toFixed(6)} روی محور اعداد نشان داده شد.`;
            }
            refreshAxis();
        };

        container.querySelectorAll('[data-radical-idx]').forEach(btn => {
            btn.addEventListener('click', () => {
                const p = presetRadicals[Number(btn.dataset.radicalIdx)];
                highlight = p;
                document.getElementById('radicalInput').value = p.label;
                hint.innerHTML = `<strong>${escapeHtmlStr(p.label)}</strong> ≈ ${p.value.toFixed(6)}`;
                refreshAxis();
            });
        });

        refreshAxis();
    }

    function renderPolygons() {
        const POLYGON_TREE = {
            triangle: {
                name: 'مثلث',
                sides: 3,
                props: ['۳ ضلع و ۳ زاویه', 'جمع زوایای داخلی ۱۸۰°'],
                children: {
                    equilateral: { name: 'متساوی‌الاضلاع', props: ['۳ ضلع برابر', '۳ زاویه ۶۰°', '۳ خط تقارن'], symmetry: 3 },
                    isosceles: { name: 'متساوی‌الساقین', props: ['۲ ضلع برابر', '۲ زاویه پایه برابر', '۱ خط تقارن'], symmetry: 1 },
                    scalene: { name: 'مختلف‌الاضلاع', props: ['همه اضلاع متفاوت', 'بدون خط تقارن'], symmetry: 0 },
                    right: { name: 'قائم‌الزاویه', props: ['یک زاویه ۹۰°', 'وتر: بزرگ‌ترین ضلع'], symmetry: 0 },
                },
            },
            quadrilateral: {
                name: 'چهارضلعی',
                sides: 4,
                props: ['۴ ضلع', 'جمع زوایای داخلی ۳۶۰°'],
                children: {
                    parallelogram: {
                        name: 'متوازی‌الاضلاع',
                        props: ['اضلاع مقابل موازی و برابر', 'زوایای مقابل برابر', 'مرکز تقارن دارد (بدون خط تقارن)'],
                        symmetry: 0,
                        centerSym: true,
                        children: {
                            rectangle: {
                                name: 'مستطیل',
                                props: ['همه زوایا ۹۰°', '۲ خط تقارن'],
                                symmetry: 2,
                                children: {
                                    square: { name: 'مربع', props: ['۴ ضلع و ۴ زاویه برابر', '۴ خط تقارن', 'نوع خاص مستطیل و لوزی'], symmetry: 4 },
                                },
                            },
                            rhombus: { name: 'لوزی', props: ['۴ ضلع برابر', '۲ خط تقارن'], symmetry: 2 },
                        },
                    },
                    trapezoid: {
                        name: 'ذوزنقه',
                        props: ['حداقل یک جفت ضلع موازی (پایه)'],
                        symmetry: 0,
                        children: {
                            isosceles_trap: { name: 'متساوی‌الساق', props: ['دو پایه موازی', 'دو ساق برابر', '۱ خط تقارن'], symmetry: 1 },
                            right_trap: { name: 'قائم‌الذوزنقه', props: ['یک زاویه ۹۰°'], symmetry: 0 },
                        },
                    },
                    kite: { name: 'متيهم‌الضلاع (بادبزنی)', props: ['دو جفت ضلع مجاور برابر', '۱ خط تقارن'], symmetry: 1 },
                },
            },
            pentagon: { name: 'پنج‌ضلعی', sides: 5, props: ['جمع زوایای داخلی ۵۴۰°'], children: { regular: { name: 'منظم', props: ['۵ ضلع و ۵ زاویه برابر', '۵ خط تقارن'], symmetry: 5 } } },
            hexagon: { name: 'شش‌ضلعی', sides: 6, props: ['جمع زوایای داخلی ۷۲۰°'], children: { regular: { name: 'منظم', props: ['۶ خط تقارن', 'هر زاویه داخلی ۱۲۰°'], symmetry: 6 } } },
            n_gon: { name: 'n‑ضلعی منظم', sides: null, props: ['n خط تقارن', 'جمع داخلی (n−2)×180°'], children: {} },
        };

        container.innerHTML = `
            <div class="proof-detail-container solver-polygons-module">
                ${section('🌳 ویژگی‌های چندضلعی و زیرمجموعه‌ها', `
                    <p class="step-description" style="margin-bottom:12px;">نوع چندضلعی را انتخاب کنید؛ درخت زیرمجموعه‌ها و ویژگی‌های هندسی نمایش داده می‌شود.</p>
                    <div class="proof-controls" style="flex-wrap:wrap;">
                        <label>دسته اصلی</label>
                        <select id="polyMainType" class="poly-select">
                            ${Object.entries(POLYGON_TREE).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('')}
                        </select>
                        <label>زیرنوع</label>
                        <select id="polySubType" class="poly-select"></select>
                        <label>نوع تخصصی</label>
                        <select id="polyLeafType" class="poly-select"></select>
                    </div>
                    <div id="polyHierarchy" class="poly-hierarchy"></div>
                    <div id="polyProps" class="poly-props-card"></div>
                `)}
                ${section('🎨 کارگاه رسم — محدب، مقعر، تقارن و مرکز', `
                    <p class="step-description" style="margin-bottom:12px;">
                        با ابزارهای زیر شکل بکشید یا انتخاب کنید. نوع <strong>محدب/مقعر</strong>،
                        <strong>خطوط تقارن</strong> (زرد) و <strong>مرکز تقارن</strong> (بنفش) نمایش داده می‌شود.
                    </p>
                    <div class="poly-draw-toolbar" id="polyDrawToolbar">
                        <button type="button" class="poly-tool-btn poly-tool-btn--active" data-tool="square" title="مربع">◼️ مربع</button>
                        <button type="button" class="poly-tool-btn" data-tool="rectangle" title="مستطیل">▭ مستطیل</button>
                        <button type="button" class="poly-tool-btn" data-tool="rhombus" title="لوزی">◇ لوزی</button>
                        <button type="button" class="poly-tool-btn" data-tool="parallelogram" title="متوازی‌الاضلاع">▱ متوازی‌الاضلاع</button>
                        <button type="button" class="poly-tool-btn" data-tool="equilateral" title="مثلث">△ مثلث</button>
                        <button type="button" class="poly-tool-btn" data-tool="regular_n" title="n‑ضلعی منظم">⬡ n‑ضلعی محدب</button>
                        <button type="button" class="poly-tool-btn" data-tool="kite" title="بادبزن">🪁 بادبزن</button>
                        <button type="button" class="poly-tool-btn" data-tool="star5" title="ستاره">⭐ ستاره (مقعر)</button>
                        <button type="button" class="poly-tool-btn" data-tool="arrow" title="پیکان">➤ پیکان (مقعر)</button>
                        <button type="button" class="poly-tool-btn" data-tool="chevron" title="گوش">◁ گوش (مقعر)</button>
                        <button type="button" class="poly-tool-btn" data-tool="circle" title="دایره">◯ دایره</button>
                        <button type="button" class="poly-tool-btn" data-tool="free" title="رسم آزاد">✏️ رسم با کلیک</button>
                    </div>
                    <div class="poly-draw-options" id="polyDrawOptions">
                        <label id="symNWrap">ضلع n: <input id="symN" type="range" min="3" max="12" value="6" style="width:100px;"><span id="symNLabel">۶‑ضلعی</span></label>
                    </div>
                    <div class="proof-controls poly-draw-actions" style="flex-wrap:wrap;margin-top:8px;">
                        <button type="button" class="proof-action-btn" id="btnSymDraw">🔄 رسم و تحلیل</button>
                        <button type="button" class="proof-action-btn" id="btnSymClose" style="display:none;background:rgba(52,211,153,0.5);">✓ بستن چندضلعی</button>
                        <button type="button" class="proof-action-btn" id="btnSymUndo" style="display:none;background:rgba(255,255,255,0.12);">↩ حذف آخرین نقطه</button>
                        <button type="button" class="proof-action-btn" id="btnSymClear" style="background:rgba(255,255,255,0.12);">🗑️ پاک کردن</button>
                    </div>
                    <div class="proof-visual solver-sym-visual poly-draw-canvas-wrap">
                        <canvas id="symCanvas"></canvas>
                        <p class="poly-draw-hint" id="polyDrawHint">روی بوم کلیک کنید یا ابزار را عوض کنید.</p>
                    </div>
                    <div class="poly-analysis-grid">
                        <div class="poly-analysis-card poly-analysis-card--type">
                            <span class="poly-analysis-label">نوع</span>
                            <span id="polyTypeBadge" class="poly-type-badge poly-type-badge--unknown">—</span>
                        </div>
                        <div class="poly-analysis-card">
                            <span class="poly-analysis-label">خط تقارن</span>
                            <span id="polyLineSymCount" class="poly-analysis-value">—</span>
                        </div>
                        <div class="poly-analysis-card">
                            <span class="poly-analysis-label">مرکز تقارن</span>
                            <span id="polyCenterSym" class="poly-analysis-value">—</span>
                        </div>
                        <div class="poly-analysis-card poly-analysis-card--wide">
                            <span class="poly-analysis-label">توضیح</span>
                            <span id="polyAnalysisDesc" class="poly-analysis-desc">ابزاری انتخاب کنید.</span>
                        </div>
                    </div>
                    <div class="poly-legend-row">
                        <span><i class="poly-legend-line poly-legend-line--axis"></i> خط تقارن</span>
                        <span><i class="poly-legend-line poly-legend-line--center"></i> مرکز تقارن (چرخش ۱۸۰°)</span>
                        <span><i class="poly-legend-line poly-legend-line--convex"></i> محدب</span>
                        <span><i class="poly-legend-line poly-legend-line--concave"></i> مقعر (فرورفتگی)</span>
                    </div>
                `)}
            </div>`;

        const FA = '۰۱۲۳۴۵۶۷۸۹';
        const faNum = n => String(n).replace(/\d/g, d => FA[+d]);
        const N_NAMES = { 3: 'مثلث', 4: 'چهارضلعی', 5: 'پنج‌ضلعی', 6: 'شش‌ضلعی', 7: 'هفت‌ضلعی', 8: 'هشت‌ضلعی', 9: 'نه‌ضلعی', 10: 'ده‌ضلعی', 11: 'یازده‌ضلعی', 12: 'دوازده‌ضلعی' };

        function buildSubOptions(parentKey) {
            const node = POLYGON_TREE[parentKey];
            const subSel = document.getElementById('polySubType');
            const children = node?.children || {};
            const keys = Object.keys(children);
            subSel.innerHTML = keys.length
                ? keys.map(k => `<option value="${k}">${children[k].name}</option>`).join('')
                : '<option value="">—</option>';
            subSel.disabled = !keys.length;
            updateLeafOptions(parentKey, subSel.value || keys[0]);
        }

        function updateLeafOptions(mainKey, subKey) {
            const leafSel = document.getElementById('polyLeafType');
            const subNode = POLYGON_TREE[mainKey]?.children?.[subKey];
            const children = subNode?.children || {};
            const keys = Object.keys(children);
            leafSel.innerHTML = keys.length
                ? keys.map(k => `<option value="${k}">${children[k].name}</option>`).join('')
                : '<option value="">—</option>';
            leafSel.disabled = !keys.length;
            renderPolyInfo(mainKey, subKey, keys[0] || '');
        }

        function collectPath(mainKey, subKey, leafKey) {
            const path = [];
            const main = POLYGON_TREE[mainKey];
            if (!main) return path;
            path.push({ name: main.name, props: main.props || [] });
            const sub = main.children?.[subKey];
            if (sub) {
                path.push({ name: sub.name, props: sub.props || [] });
                const leaf = sub.children?.[leafKey];
                if (leaf) path.push({ name: leaf.name, props: leaf.props || [] });
            }
            return path;
        }

        function renderPolyInfo(mainKey, subKey, leafKey) {
            const path = collectPath(mainKey, subKey, leafKey);
            const hier = document.getElementById('polyHierarchy');
            const propsBox = document.getElementById('polyProps');
            if (hier) {
                hier.innerHTML = path.map((p, i) => `
                    <div class="poly-hier-item" style="--depth:${i}">
                        <span class="poly-hier-name">${p.name}</span>
                        ${i < path.length - 1 ? '<span class="poly-hier-arrow">←</span>' : '<span class="poly-hier-badge">انتخاب‌شده</span>'}
                    </div>`).join('');
            }
            const last = path[path.length - 1];
            const allProps = path.flatMap(p => p.props || []);
            const symNode = leafKey && POLYGON_TREE[mainKey]?.children?.[subKey]?.children?.[leafKey]
                ? POLYGON_TREE[mainKey].children[subKey].children[leafKey]
                : POLYGON_TREE[mainKey]?.children?.[subKey] || POLYGON_TREE[mainKey];
            const sym = symNode?.symmetry;
            if (propsBox) {
                propsBox.innerHTML = `
                    <h3 class="poly-props-title">${last?.name || ''}</h3>
                    <ul class="poly-props-list">${allProps.map(t => `<li>${t}</li>`).join('') || '<li>ویژگی خاصی ثبت نشده</li>'}</ul>
                    ${sym !== undefined ? `<p class="poly-sym-note">خطوط تقارن: <strong>${sym === 0 ? 'ندارد' : sym}</strong></p>` : ''}
                    ${symNode?.centerSym ? '<p class="poly-sym-note poly-sym-note--center">مرکز تقارن: <strong>دارد</strong></p>' : ''}`;
            }
        }

        document.getElementById('polyMainType').addEventListener('change', e => buildSubOptions(e.target.value));
        document.getElementById('polySubType').addEventListener('change', e => {
            updateLeafOptions(document.getElementById('polyMainType').value, e.target.value);
        });
        document.getElementById('polyLeafType').addEventListener('change', e => {
            renderPolyInfo(
                document.getElementById('polyMainType').value,
                document.getElementById('polySubType').value,
                e.target.value
            );
        });
        buildSubOptions('triangle');

        const workshop = {
            tool: 'square',
            freeVerts: [],
            closed: false,
        };

        function centroid(verts) {
            if (!verts.length) return { x: 0, y: 0 };
            let x = 0, y = 0;
            verts.forEach(p => { x += p.x; y += p.y; });
            return { x: x / verts.length, y: y / verts.length };
        }

        function isConvex(verts) {
            const n = verts.length;
            if (n < 3) return null;
            let sign = 0;
            for (let i = 0; i < n; i++) {
                const a = verts[i];
                const b = verts[(i + 1) % n];
                const c = verts[(i + 2) % n];
                const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
                if (Math.abs(cross) < 1e-4) continue;
                const s = cross > 0 ? 1 : -1;
                if (!sign) sign = s;
                else if (s !== sign) return false;
            }
            return sign !== 0;
        }

        function detectPointSymmetry(verts, tol = 12) {
            if (verts.length < 3) return { has: false };
            const c = centroid(verts);
            for (const v of verts) {
                const mx = 2 * c.x - v.x;
                const my = 2 * c.y - v.y;
                if (!verts.some(p => Math.hypot(p.x - mx, p.y - my) < tol)) {
                    return { has: false };
                }
            }
            return { has: true, center: c };
        }

        function getCanvasPoint(canvas, e, baseW, baseH) {
            const rect = canvas.getBoundingClientRect();
            const sx = baseW / rect.width;
            const sy = baseH / rect.height;
            return {
                x: (e.clientX - rect.left) * sx,
                y: (e.clientY - rect.top) * sy,
            };
        }

        function buildPresetVerts(tool, cx, cy, R, nRegular) {
            switch (tool) {
                case 'square':
                    return [{ x: cx - 90, y: cy - 90 }, { x: cx + 90, y: cy - 90 }, { x: cx + 90, y: cy + 90 }, { x: cx - 90, y: cy + 90 }];
                case 'rectangle':
                    return [{ x: cx - 110, y: cy - 60 }, { x: cx + 110, y: cy - 60 }, { x: cx + 110, y: cy + 60 }, { x: cx - 110, y: cy + 60 }];
                case 'rhombus':
                    return [{ x: cx, y: cy - 100 }, { x: cx + 75, y: cy }, { x: cx, y: cy + 100 }, { x: cx - 75, y: cy }];
                case 'parallelogram':
                    return [{ x: cx - 120, y: cy - 55 }, { x: cx + 70, y: cy - 55 }, { x: cx + 120, y: cy + 55 }, { x: cx - 70, y: cy + 55 }];
                case 'equilateral':
                    return [{ x: cx, y: cy - 105 }, { x: cx + 95, y: cy + 75 }, { x: cx - 95, y: cy + 75 }];
                case 'kite':
                    return [{ x: cx, y: cy - 110 }, { x: cx + 55, y: cy - 10 }, { x: cx, y: cy + 95 }, { x: cx - 55, y: cy - 10 }];
                case 'star5': {
                    const pts = [];
                    for (let i = 0; i < 10; i++) {
                        const r = i % 2 === 0 ? R : R * 0.42;
                        const a = -Math.PI / 2 + (Math.PI * i) / 5;
                        pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
                    }
                    return pts;
                }
                case 'arrow':
                    return [
                        { x: cx - 120, y: cy - 50 }, { x: cx + 40, y: cy - 50 },
                        { x: cx + 40, y: cy - 90 }, { x: cx + 130, y: cy },
                        { x: cx + 40, y: cy + 90 }, { x: cx + 40, y: cy + 50 },
                        { x: cx - 120, y: cy + 50 },
                    ];
                case 'chevron':
                    return [
                        { x: cx - 110, y: cy - 70 }, { x: cx - 20, y: cy - 70 },
                        { x: cx + 30, y: cy - 110 }, { x: cx + 80, y: cy - 70 },
                        { x: cx + 110, y: cy - 70 }, { x: cx + 60, y: cy },
                        { x: cx + 110, y: cy + 70 }, { x: cx + 80, y: cy + 70 },
                        { x: cx + 30, y: cy + 110 }, { x: cx - 20, y: cy + 70 },
                        { x: cx - 110, y: cy + 70 },
                    ];
                case 'regular_n':
                default: {
                    const n = nRegular;
                    const pts = [];
                    for (let i = 0; i < n; i++) {
                        const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
                        pts.push({ x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) });
                    }
                    return pts;
                }
            }
        }

        function getSymmetrySpec(tool, verts, nRegular) {
            const specs = {
                square: { name: 'مربع', lineSym: 4, centerSym: true, convex: true,
                    axes: (cx, cy) => [
                        [cx, cy - 120, cx, cy + 120], [cx - 120, cy, cx + 120, cy],
                        [cx - 95, cy - 95, cx + 95, cy + 95], [cx + 95, cy - 95, cx - 95, cy + 95],
                    ] },
                rectangle: { name: 'مستطیل', lineSym: 2, centerSym: true, convex: true,
                    axes: (cx, cy) => [[cx, cy - 85, cx, cy + 85], [cx - 130, cy, cx + 130, cy]] },
                rhombus: { name: 'لوزی', lineSym: 2, centerSym: true, convex: true,
                    axes: (cx, cy) => {
                        const a = Math.PI / 4;
                        return [
                            [cx + Math.cos(a) * 130, cy + Math.sin(a) * 130, cx - Math.cos(a) * 130, cy - Math.sin(a) * 130],
                            [cx + Math.cos(a + Math.PI / 2) * 130, cy + Math.sin(a + Math.PI / 2) * 130, cx - Math.cos(a + Math.PI / 2) * 130, cy - Math.sin(a + Math.PI / 2) * 130],
                        ];
                    } },
                parallelogram: { name: 'متوازی‌الاضلاع', lineSym: 0, centerSym: true, convex: true,
                    axes: () => [] },
                equilateral: { name: 'مثلث متساوی‌الاضلاع', lineSym: 3, centerSym: false, convex: true,
                    axes: (cx, cy) => {
                        const lines = [];
                        for (let i = 0; i < 3; i++) {
                            const a = -Math.PI / 2 + (2 * Math.PI * i) / 3;
                            lines.push([cx, cy, cx + Math.cos(a) * 130, cy + Math.sin(a) * 130]);
                        }
                        return lines;
                    } },
                kite: { name: 'بادبزن', lineSym: 1, centerSym: false, convex: true,
                    axes: (cx, cy) => [[cx, cy - 130, cx, cy + 120]] },
                star5: { name: 'ستاره پنج‌پر', lineSym: 5, centerSym: true, convex: false,
                    axes: (cx, cy, R) => {
                        const lines = [];
                        for (let i = 0; i < 5; i++) {
                            const a = -Math.PI / 2 + (2 * Math.PI * i) / 5;
                            lines.push([cx + Math.cos(a) * (R + 30), cy + Math.sin(a) * (R + 30), cx - Math.cos(a) * (R + 30), cy - Math.sin(a) * (R + 30)]);
                        }
                        return lines;
                    } },
                arrow: { name: 'پیکان', lineSym: 1, centerSym: false, convex: false,
                    axes: (cx, cy) => [[cx, cy - 110, cx, cy + 110]] },
                chevron: { name: 'گوش', lineSym: 1, centerSym: false, convex: false,
                    axes: (cx, cy) => [[cx, cy - 130, cx, cy + 130]] },
                circle: { name: 'دایره', lineSym: Infinity, centerSym: true, convex: true, isCircle: true },
            };

            if (tool === 'regular_n') {
                const n = nRegular;
                const lines = [];
                for (let i = 0; i < n; i++) {
                    const a = -Math.PI / 2 + (Math.PI * i) / n;
                    lines.push([null, null, null, null, a]);
                }
                return {
                    name: `${N_NAMES[n] || faNum(n) + '‑ضلعی'} منظم`,
                    lineSym: n,
                    centerSym: n % 2 === 0,
                    convex: true,
                    axes: (cx, cy, R) => lines.map((_, i) => {
                        const a = -Math.PI / 2 + (Math.PI * i) / n;
                        return [cx + Math.cos(a) * (R + 35), cy + Math.sin(a) * (R + 35), cx - Math.cos(a) * (R + 35), cy - Math.sin(a) * (R + 35)];
                    }),
                };
            }

            if (tool === 'free') {
                const convex = isConvex(verts);
                const ptSym = detectPointSymmetry(verts);
                let lineSym = 0;
                if (convex && verts.length >= 3) {
                    const c = centroid(verts);
                    const tol = 15;
                    const tryAxis = (dx, dy) => {
                        let ok = true;
                        for (const v of verts) {
                            const t = ((v.x - c.x) * dx + (v.y - c.y) * dy) / (dx * dx + dy * dy || 1);
                            const px = c.x + t * dx;
                            const py = c.y + t * dy;
                            const mx = 2 * px - v.x;
                            const my = 2 * py - v.y;
                            if (!verts.some(p => Math.hypot(p.x - mx, p.y - my) < tol)) { ok = false; break; }
                        }
                        return ok;
                    };
                    if (tryAxis(0, 1)) lineSym++;
                    if (tryAxis(1, 0)) lineSym++;
                    if (tryAxis(1, 1)) lineSym++;
                    if (tryAxis(1, -1)) lineSym++;
                }
                return {
                    name: 'چندضلعی رسم‌شده',
                    lineSym,
                    centerSym: ptSym.has,
                    center: ptSym.center,
                    convex,
                    axes: () => [],
                    free: true,
                };
            }

            return specs[tool] || specs.square;
        }

        function updateToolUI() {
            const isFree = workshop.tool === 'free';
            const isRegular = workshop.tool === 'regular_n';
            document.getElementById('symNWrap').style.display = isRegular ? 'inline-flex' : 'none';
            document.getElementById('btnSymClose').style.display = isFree && workshop.freeVerts.length >= 3 && !workshop.closed ? 'inline-flex' : 'none';
            document.getElementById('btnSymUndo').style.display = isFree && workshop.freeVerts.length ? 'inline-flex' : 'none';
            document.querySelectorAll('.poly-tool-btn').forEach(btn => {
                btn.classList.toggle('poly-tool-btn--active', btn.dataset.tool === workshop.tool);
            });
            const hints = {
                free: workshop.closed
                    ? 'چندضلعی بسته شد. «رسم و تحلیل» را بزنید یا دوباره بکشید.'
                    : `نقطه ${faNum(workshop.freeVerts.length)} — حداقل ۳ نقطه، سپس «بستن چندضلعی».`,
                regular_n: 'n‑ضلعی منظم محدب — اسلایدر را تنظیم کنید.',
                star5: 'ستاره مقعر — ۵ خط تقارن و مرکز تقارن.',
                arrow: 'پیکان مقعر — ۱ خط تقارن عمودی.',
                chevron: 'گوش مقعر — ۱ خط تقارن.',
                parallelogram: 'متوازی‌الاضلاع محدب — بدون خط تقارن، با مرکز تقارن.',
                circle: 'دایره — بی‌نهایت خط تقارن.',
            };
            document.getElementById('polyDrawHint').textContent = hints[workshop.tool] || '«رسم و تحلیل» را بزنید یا ابزار دیگری انتخاب کنید.';
        }

        function drawSymmetryWorkshop() {
            const canvas = document.getElementById('symCanvas');
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            const baseW = 560;
            const baseH = 420;
            const { scale } = fitSolverCanvas(canvas, baseW, baseH);
            const cx = baseW / 2;
            const cy = baseH / 2 + 5;
            const R = 125;
            const nRegular = Number(document.getElementById('symN').value) || 6;
            const tool = workshop.tool;

            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.save();
            ctx.scale(scale, scale);

            ctx.strokeStyle = 'rgba(51,65,85,0.6)';
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 8]);
            ctx.beginPath();
            ctx.moveTo(0, cy);
            ctx.lineTo(baseW, cy);
            ctx.moveTo(cx, 0);
            ctx.lineTo(cx, baseH);
            ctx.stroke();
            ctx.setLineDash([]);

            const spec = getSymmetrySpec(tool, workshop.freeVerts, nRegular);
            let verts = tool === 'free'
                ? (workshop.closed ? workshop.freeVerts : workshop.freeVerts)
                : buildPresetVerts(tool, cx, cy, R, nRegular);

            if (tool === 'circle') {
                ctx.strokeStyle = '#7EC0EE';
                ctx.lineWidth = 3;
                ctx.beginPath();
                ctx.arc(cx, cy, R, 0, Math.PI * 2);
                ctx.stroke();
                ctx.fillStyle = 'rgba(174, 208, 234, 0.12)';
                ctx.fill();
                for (let i = 0; i < 12; i++) {
                    const a = (Math.PI * 2 * i) / 12;
                    ctx.strokeStyle = 'rgba(251,191,36,0.4)';
                    ctx.setLineDash([6, 5]);
                    ctx.lineWidth = 1.5;
                    ctx.beginPath();
                    ctx.moveTo(cx, cy);
                    ctx.lineTo(cx + Math.cos(a) * (R + 28), cy + Math.sin(a) * (R + 28));
                    ctx.stroke();
                }
                ctx.setLineDash([]);
                ctx.fillStyle = '#c084fc';
                ctx.beginPath();
                ctx.arc(cx, cy, 7, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = '#e9d5ff';
                ctx.lineWidth = 2;
                ctx.setLineDash([4, 4]);
                ctx.beginPath();
                ctx.arc(cx, cy, 14, 0, Math.PI * 2);
                ctx.stroke();
                ctx.setLineDash([]);
            } else if (verts.length) {
                const convex = spec.convex !== undefined ? spec.convex : isConvex(verts);
                const fillColor = convex === false
                    ? 'rgba(244,114,182,0.18)'
                    : 'rgba(174, 208, 234, 0.15)';
                const strokeColor = convex === false ? '#f472b6' : '#7EC0EE';

                if (workshop.tool === 'free' && !workshop.closed && verts.length >= 2) {
                    ctx.beginPath();
                    verts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
                    ctx.strokeStyle = 'rgba(148,163,184,0.8)';
                    ctx.setLineDash([5, 5]);
                    ctx.lineWidth = 2;
                    ctx.stroke();
                    ctx.setLineDash([]);
                }

                if (workshop.tool !== 'free' || workshop.closed) {
                    ctx.beginPath();
                    verts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
                    ctx.closePath();
                    ctx.fillStyle = fillColor;
                    ctx.fill();
                    ctx.strokeStyle = strokeColor;
                    ctx.lineWidth = 3;
                    ctx.stroke();

                    if (convex === false) {
                        for (let i = 0; i < verts.length; i++) {
                            const a = verts[i];
                            const b = verts[(i + 1) % verts.length];
                            const c = verts[(i + 2) % verts.length];
                            const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
                            if (cross < -1e-3) {
                                ctx.fillStyle = 'rgba(251,191,36,0.9)';
                                ctx.beginPath();
                                ctx.arc(b.x, b.y, 8, 0, Math.PI * 2);
                                ctx.fill();
                                ctx.fillStyle = '#fde68a';
                                ctx.font = 'bold 11px Vazirmatn, Tahoma, sans-serif';
                                ctx.textAlign = 'center';
                                ctx.fillText('فرورفتگی', b.x, b.y - 14);
                            }
                        }
                    }

                    const axes = typeof spec.axes === 'function' ? spec.axes(cx, cy, R) : [];
                    if (Number.isFinite(spec.lineSym) && spec.lineSym > 0 && spec.lineSym !== Infinity) {
                        axes.forEach(([x1, y1, x2, y2]) => {
                            ctx.strokeStyle = 'rgba(251,191,36,0.8)';
                            ctx.lineWidth = 2;
                            ctx.setLineDash([8, 6]);
                            ctx.beginPath();
                            ctx.moveTo(x1, y1);
                            ctx.lineTo(x2, y2);
                            ctx.stroke();
                        });
                        ctx.setLineDash([]);
                    }

                    const centerPt = spec.center || (spec.centerSym ? centroid(verts) : null);
                    if (spec.centerSym && centerPt) {
                        ctx.strokeStyle = 'rgba(192,132,252,0.9)';
                        ctx.fillStyle = '#c084fc';
                        ctx.lineWidth = 2;
                        ctx.setLineDash([4, 4]);
                        ctx.beginPath();
                        ctx.arc(centerPt.x, centerPt.y, 16, 0, Math.PI * 2);
                        ctx.stroke();
                        ctx.setLineDash([]);
                        ctx.beginPath();
                        ctx.arc(centerPt.x, centerPt.y, 6, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.fillStyle = '#e9d5ff';
                        ctx.font = 'bold 12px Vazirmatn, Tahoma, sans-serif';
                        ctx.textAlign = 'center';
                        ctx.fillText('مرکز تقارن', centerPt.x, centerPt.y + 28);
                    }
                }

                verts.forEach((p, i) => {
                    ctx.fillStyle = tool === 'free' ? '#6ee7b7' : '#e2e8f0';
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, tool === 'free' ? 6 : 4, 0, Math.PI * 2);
                    ctx.fill();
                    if (tool === 'free') {
                        ctx.fillStyle = '#a7f3d0';
                        ctx.font = '11px Vazirmatn, Tahoma, sans-serif';
                        ctx.textAlign = 'center';
                        ctx.fillText(faNum(i + 1), p.x, p.y - 10);
                    }
                });
            }

            ctx.restore();

            const typeBadge = document.getElementById('polyTypeBadge');
            const lineEl = document.getElementById('polyLineSymCount');
            const centerEl = document.getElementById('polyCenterSym');
            const descEl = document.getElementById('polyAnalysisDesc');

            if (tool === 'circle') {
                typeBadge.textContent = 'محدب';
                typeBadge.className = 'poly-type-badge poly-type-badge--convex';
                lineEl.textContent = '∞';
                centerEl.textContent = 'دارد ✓';
                centerEl.className = 'poly-analysis-value poly-analysis-value--yes';
                descEl.textContent = 'دایره: هر قطر خط تقارن است و مرکز، مرکز تقارن چرخشی هر زاویه‌ای است.';
            } else if (tool === 'free' && !workshop.closed) {
                typeBadge.textContent = '—';
                typeBadge.className = 'poly-type-badge poly-type-badge--unknown';
                lineEl.textContent = '—';
                centerEl.textContent = '—';
                descEl.textContent = `در حال رسم — ${faNum(workshop.freeVerts.length)} نقطه. حداقل ۳ نقطه لازم است.`;
            } else if (verts.length >= 3) {
                const convex = spec.convex !== undefined ? spec.convex : isConvex(verts);
                typeBadge.textContent = convex ? 'محدب' : 'مقعر';
                typeBadge.className = convex ? 'poly-type-badge poly-type-badge--convex' : 'poly-type-badge poly-type-badge--concave';
                lineEl.textContent = spec.lineSym === Infinity ? '∞' : String(spec.lineSym);
                const hasCenter = spec.centerSym;
                centerEl.textContent = hasCenter ? 'دارد ✓' : 'ندارد ✗';
                centerEl.className = hasCenter ? 'poly-analysis-value poly-analysis-value--yes' : 'poly-analysis-value poly-analysis-value--no';
                const parts = [`${spec.name}: ${convex ? 'همه زوایا به سمت بیرون' : 'حداقل یک فرورفتگی دارد'}.`];
                parts.push(spec.lineSym === Infinity
                    ? 'خطوط تقارن: بی‌نهایت.'
                    : `خط${spec.lineSym === 1 ? '' : 'وط'} تقارن: ${spec.lineSym === 0 ? 'ندارد' : faNum(spec.lineSym)}.`);
                parts.push(hasCenter
                    ? 'مرکز تقارن: با چرخش ۱۸۰° حول مرکز، شکل روی خود منطبق می‌شود.'
                    : 'مرکز تقارن: این شکل تقارن نقطه‌ای ندارد.');
                descEl.textContent = parts.join(' ');
            }

            updateToolUI();
        }

        document.querySelectorAll('.poly-tool-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                workshop.tool = btn.dataset.tool;
                if (workshop.tool !== 'free') {
                    workshop.freeVerts = [];
                    workshop.closed = false;
                }
                updateToolUI();
                drawSymmetryWorkshop();
            });
        });

        document.getElementById('btnSymDraw').addEventListener('click', drawSymmetryWorkshop);
        document.getElementById('btnSymClear').addEventListener('click', () => {
            workshop.freeVerts = [];
            workshop.closed = false;
            drawSymmetryWorkshop();
        });
        document.getElementById('btnSymClose').addEventListener('click', () => {
            if (workshop.freeVerts.length >= 3) {
                workshop.closed = true;
                drawSymmetryWorkshop();
            }
        });
        document.getElementById('btnSymUndo').addEventListener('click', () => {
            workshop.freeVerts.pop();
            workshop.closed = false;
            drawSymmetryWorkshop();
        });
        document.getElementById('symN').addEventListener('input', () => {
            const n = document.getElementById('symN').value;
            document.getElementById('symNLabel').textContent = N_NAMES[n] || `${faNum(n)}‑ضلعی`;
            if (workshop.tool === 'regular_n') drawSymmetryWorkshop();
        });

        const symCanvas = document.getElementById('symCanvas');
        symCanvas.addEventListener('click', e => {
            if (workshop.tool !== 'free' || workshop.closed) return;
            const baseW = 560, baseH = 420;
            const p = getCanvasPoint(symCanvas, e, baseW, baseH);
            if (p.x < 8 || p.y < 8 || p.x > baseW - 8 || p.y > baseH - 8) return;
            workshop.freeVerts.push(p);
            drawSymmetryWorkshop();
        });

        updateToolUI();
        drawSymmetryWorkshop();
    }

    function renderSequences() {
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('تشخیص دنباله', `
                    <div class="proof-controls">
                        <input id="seqText" type="text" placeholder="مثال: 2, 5, 8, 11" style="min-width:220px;">
                        <button class="proof-action-btn" id="btnSeqFormula">یافتن فرمول</button>
                    </div>${resultBox('sR1')}`)}
                ${section('جمله n ام', `
                    <div class="proof-controls">
                        <input id="seqText2" type="text" placeholder="همان دنباله" style="min-width:180px;">
                        <label for="seqN"><span class="en-inline en-inline--compact">n</span></label><input id="seqN" type="number" min="1" placeholder="مثلاً ۱۰" style="width:80px;">
                        <button class="proof-action-btn" id="btnSeqNth">محاسبه جمله</button>
                    </div>${resultBox('sR2')}`)}
            </div>`;
        document.getElementById('btnSeqFormula').onclick = e => run(e.target, 'sR1', 'sequence_formula', () => ({
            text: document.getElementById('seqText').value,
        }));
        document.getElementById('btnSeqNth').onclick = e => run(e.target, 'sR2', 'sequence_nth', () => ({
            text: document.getElementById('seqText2').value || document.getElementById('seqText').value,
            n: document.getElementById('seqN').value,
        }));
    }

    /* ═══ راند ۲۴: ابزارهای ویژهٔ سمپاد — حل با AI (گام‌به‌گام فارسی) ═══ */
    function renderSampadSolver(topicId) {
        const id = topicId || 'sampad-patterns';
        const isId = id === 'sampad-identities';
        const isSets = id === 'sampad-sets-fn';
        const blocks = [];
        if (!isSets) {
            blocks.push(section(isId ? 'تحلیل با اتحادها' : 'الگو و تحلیل', `
                <div class="proof-controls">
                    <input id="spText" type="text" placeholder="${isId ? 'مثال: ساده کن (x+5)² − (x−5)²' : 'مثال: الگو 3, 7, 11, 15 — جملهٔ دهم؟'}" style="min-width:260px;">
                    <button class="proof-action-btn" id="btnSpSolve">حل گام‌به‌گام 🏅</button>
                </div>${resultBox('spR1')}`));
        }
        if (!isSets && !isId) {
            blocks.push(section('ب.م.م و ک.م.م پیشرفته', `
                <div class="proof-controls">
                    <input id="spGcd" type="text" placeholder="مثال: ب.م.م و ک.م.م ۲۴، ۳۶ و ۶۰" style="min-width:260px;">
                    <button class="proof-action-btn" id="btnSpGcd">محاسبه</button>
                </div>${resultBox('spR2')}`));
        }
        if (isSets) {
            blocks.push(section('مجموعه‌ها و فرمول شمول', `
                <div class="proof-controls">
                    <input id="spText" type="text" placeholder="مثال: ۴۰ نفر، ۲۲ اسیاب، ۱۶ زنگریز، ۶ هر دو — هیچ‌کدام؟" style="min-width:260px;">
                    <button class="proof-action-btn" id="btnSpSolve">حل 🏅</button>
                </div>${resultBox('spR1')}`));
        }
        blocks.push(section(isSets ? 'تابع و احتمال' : 'چالش ترکیبی', `
            <div class="proof-controls">
                <input id="spFree" type="text" placeholder="${isSets ? 'مثال: احتمال جمع ۷ با دو تاس؟' : 'هر مسئلهٔ چالشی سمپادی — بپرس!'}" style="min-width:260px;">
                <button class="proof-action-btn" id="btnSpFree">بپرس 🤖</button>
            </div>${resultBox('spR3')}`));
        container.innerHTML = `<div class="proof-detail-container">${blocks.join('')}</div>`;

        const spAction = isSets ? 'sampad_sets' : isId ? 'sampad_identity' : 'sampad_pattern';
        document.getElementById('btnSpSolve').onclick = e => run(e.target, 'spR1', spAction, () => ({
            text: document.getElementById('spText').value,
        }), { useAi: true });
        const gcdBtn = document.getElementById('btnSpGcd');
        if (gcdBtn) gcdBtn.onclick = e => run(e.target, 'spR2', 'sampad_gcd', () => ({
            text: document.getElementById('spGcd').value,
        }), { useAi: true });
        document.getElementById('btnSpFree').onclick = e => run(e.target, 'spR3', spAction, () => ({
            text: document.getElementById('spFree').value,
        }), { useAi: true });
    }

    function renderCoordinates() {
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('نقطه‌ها در صفحه', `
                    <div class="proof-controls" style="flex-wrap:wrap;">
                        ${field('x₁', '<input id="cx1" dir="ltr" style="width:70px;">')}
                        ${field('y₁', '<input id="cy1" dir="ltr" style="width:70px;">')}
                        ${field('x₂', '<input id="cx2" dir="ltr" style="width:70px;">')}
                        ${field('y₂', '<input id="cy2" dir="ltr" style="width:70px;">')}
                        <button class="proof-action-btn" id="btnDist">فاصله</button>
                        <button class="proof-action-btn" id="btnMid">نقطه میانی</button>
                    </div>${resultBox('sR1')}`)}
            </div>`;
        const coords = () => ({
            x1: document.getElementById('cx1').value, y1: document.getElementById('cy1').value,
            x2: document.getElementById('cx2').value, y2: document.getElementById('cy2').value,
        });
        document.getElementById('btnDist').onclick = e => run(e.target, 'sR1', 'coords_distance', coords);
        document.getElementById('btnMid').onclick = e => run(e.target, 'sR1', 'coords_midpoint', coords);
    }

    function renderStatistics() {
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('جدول فراوانی', `
                    <div class="stats-table-wrap">
                        <table class="stats-input-table" id="statsInputTable">
                            <thead>
                                <tr>
                                    <th>دسته</th>
                                    <th><span class="mixed-line"><span class="mixed-fa">فراوانی</span><span class="mixed-math"><span class="m">(f)</span></span></span></th>
                                    <th><span class="mixed-line"><span class="mixed-fa">مرکز دسته</span><span class="mixed-math"><span class="m">(x)</span></span></span></th>
                                    <th></th>
                                </tr>
                            </thead>
                            <tbody id="statsRows">
                                <tr class="stats-data-row">
                                    <td><input type="text" class="st-class" placeholder="10–20"></td>
                                    <td><input type="text" class="st-f" placeholder="5"></td>
                                    <td><input type="text" class="st-x" placeholder="15"></td>
                                    <td><button type="button" class="stats-del-row" title="حذف">✕</button></td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                    <div class="stats-actions-panel">
                        <button type="button" class="proof-action-btn" id="btnAddStatRow">+ افزودن سطر</button>
                    </div>
                    <div class="stats-optional-fields">
                        ${field('میانگین (اختیاری)', '<input id="statMean" dir="ltr" type="text" placeholder="">')}
                        <label><span class="m">Σf</span> (اختیاری)</label><input id="statSumF" type="text" placeholder="">
                        <label><span class="m">Σ(f×x)</span> (اختیاری)</label><input id="statSumFx" type="text" placeholder="">
                    </div>
                    <div class="stats-calc-btn-wrap">
                        <button class="proof-action-btn" id="btnStatsTable">محاسبه جدول و میانگین</button>
                    </div>
                    ${resultBox('sR1')}`)}
            </div>`;

        const tbody = document.getElementById('statsRows');

        function addRow() {
            const tr = document.createElement('tr');
            tr.className = 'stats-data-row';
            tr.innerHTML = `
                <td><input type="text" class="st-class" placeholder=""></td>
                <td><input type="text" class="st-f" placeholder=""></td>
                <td><input type="text" class="st-x" placeholder=""></td>
                <td><button type="button" class="stats-del-row" title="حذف">✕</button></td>`;
            tbody.appendChild(tr);
        }

        tbody.addEventListener('click', e => {
            if (e.target.classList.contains('stats-del-row')) {
                const rows = tbody.querySelectorAll('.stats-data-row');
                if (rows.length <= 1) return;
                e.target.closest('tr').remove();
            }
        });

        document.getElementById('btnAddStatRow').onclick = addRow;

        document.getElementById('btnStatsTable').onclick = e => {
            const rows = [...tbody.querySelectorAll('.stats-data-row')].map(tr => ({
                class: tr.querySelector('.st-class').value,
                f: tr.querySelector('.st-f').value,
                x: tr.querySelector('.st-x').value,
            }));
            const params = { rows };
            const mean = document.getElementById('statMean').value.trim();
            const sumF = document.getElementById('statSumF').value.trim();
            const sumFx = document.getElementById('statSumFx').value.trim();
            if (mean) params.mean = mean;
            if (sumF) params.sum_f = sumF;
            if (sumFx) params.sum_fx = sumFx;
            run(e.target, 'sR1', 'stats_frequency_table', () => params);
        };
    }

    function renderPercent() {
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('درصد تغییر', `
                    <div class="proof-controls">
                        ${field('مقدار اول', '<input id="pctOld" dir="ltr" style="width:90px;">')}
                        ${field('مقدار جدید', '<input id="pctNew" dir="ltr" style="width:90px;">')}
                        <button class="proof-action-btn" id="btnPct">محاسبه درصد</button>
                    </div>${resultBox('sR1')}`)}
            </div>`;
        document.getElementById('btnPct').onclick = e => run(e.target, 'sR1', 'percent_change', () => ({
            old: document.getElementById('pctOld').value,
            new: document.getElementById('pctNew').value,
        }));
    }

    /* ═══════════════ راند ۳۶: رندررهای اختصاصی پایهٔ ۷ و پایهٔ ۹ ═══════════════ */

    /* پایهٔ ۷ — اعداد صحیح: کشف قانون علامت‌ها با مثال خودِ دانش‌آموز */
    function renderIntegers() {
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('عددهای صحیح — چهار عمل با علامت‌ها', `
                    <p class="step-description" style="margin-bottom:10px;">
                        عبارت خودت را بنویس (مثلاً <span class="m">-12 + 5 × -3</span>) و ببین قانون علامت‌ها
                        گام‌به‌گام چطور جواب را می‌سازد. اول حدس بزن، بعد محاسبه کن! 🔍
                    </p>
                    <div class="proof-controls">
                        ${field('عبارت', '<input id="intExpr" dir="ltr" style="width:220px;" placeholder="-12 + 5 × -3">')}
                        <button class="proof-action-btn" id="btnInt">محاسبه گام‌به‌گام</button>
                    </div>${resultBox('sRInt')}`)}
            </div>`;
        document.getElementById('btnInt').onclick = e => run(e.target, 'sRInt', 'integers_arith', () => ({
            expr: document.getElementById('intExpr').value,
        }));
    }

    /* پایهٔ ۷ — تناسب با یک مجهول */
    function renderProportion() {
        const f = (id, ph) => `<input id="${id}" dir="ltr" style="width:70px;" placeholder="${ph}">`;
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('تناسب — یک مجهول را پیدا کن', `
                    <p class="step-description" style="margin-bottom:10px;">
                        تناسب <span class="m">a : b = c : d</span> را کامل کن؛ دقیقاً یکی از چهار جایگاه را
                        «؟» بگذار تا سیستم همان را برایت پیدا کند.
                    </p>
                    <div class="proof-controls">
                        ${field('a', f('prA', '؟'))}
                        ${field('b', f('prB', '4'))}
                        ${field('c', f('prC', '9'))}
                        ${field('d', f('prD', '؟'))}
                        <button class="proof-action-btn" id="btnProp">حل تناسب</button>
                    </div>${resultBox('sRProp')}`)}
            </div>`;
        document.getElementById('btnProp').onclick = e => run(e.target, 'sRProp', 'proportion', () => ({
            a: document.getElementById('prA').value,
            b: document.getElementById('prB').value,
            c: document.getElementById('prC').value,
            d: document.getElementById('prD').value,
        }));
    }

    /* پایهٔ ۷ — محیط و مساحت شکل‌ها */
    function renderPerimeterArea() {
        const shapes = [
            ['square', 'مربع'], ['rectangle', 'مستطیل'], ['triangle', 'مثلث'],
            ['parallelogram', 'متوازی‌الاضلاع'], ['trapezoid', 'ذوزنقه'],
            ['circle', 'دایره'], ['rhombus', 'لوزی'],
        ];
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('محیط و مساحت', `
                    <p class="step-description" style="margin-bottom:10px;">
                        شکل را انتخاب کن و اندازه‌ها را وارد کن؛ فرمول + محاسبهٔ کامل نمایش داده می‌شود.
                    </p>
                    <div class="proof-controls">
                        ${field('شکل', '<select id="paShape" style="width:150px;">' + shapes.map(([v, t]) => `<option value="${v}">${t}</option>`).join('') + '</select>')}
                        <span id="paFields" class="proof-controls" style="gap:8px;"></span>
                        <button class="proof-action-btn" id="btnPa">محاسبه</button>
                    </div>${resultBox('sRPa')}`)}
            </div>`;
        const FIELDS = {
            square: [['a', 'ضلع a']],
            rectangle: [['a', 'طول a'], ['b', 'عرض b']],
            triangle: [['a', 'قاعده a'], ['h', 'ارتفاع h'], ['b', 'ضلع b'], ['c', 'ضلع c']],
            parallelogram: [['a', 'قاعده a'], ['h', 'ارتفاع h']],
            trapezoid: [['a', 'قاعدهٔ a'], ['b', 'قاعدهٔ b'], ['h', 'ارتفاع h']],
            circle: [['r', 'شعاع r']],
            rhombus: [['a', 'قاعدهٔ مجازی a'], ['h', 'ارتفاع h']],
        };
        const fieldsBox = document.getElementById('paFields');
        const renderFields = () => {
            const shape = document.getElementById('paShape').value;
            fieldsBox.innerHTML = (FIELDS[shape] || [])
                .map(([k, label]) => field(label, `<input id="pa_${k}" dir="ltr" style="width:64px;">`)).join('');
        };
        document.getElementById('paShape').onchange = renderFields;
        renderFields();
        document.getElementById('btnPa').onclick = e => {
            const shape = document.getElementById('paShape').value;
            const params = { shape };
            (FIELDS[shape] || []).forEach(([k]) => {
                const el = document.getElementById('pa_' + k);
                params[k] = el ? el.value : '';
            });
            run(e.target, 'sRPa', 'perimeter_area', () => params);
        };
    }

    /* پایهٔ ۹ — تشابه مثلث‌ها */
    function renderSimilarity() {
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('تشابه — نسبت اضلاع متناظر', `
                    <p class="step-description" style="margin-bottom:10px;">
                        در مثلث‌های متشابه نسبت هر جفت ضلع متناظر برابر است. یکی از چهار ضلع را «؟» بگذار.
                    </p>
                    <div class="proof-controls">
                        ${field('ضلع ۱ (مثلث اول)', '<input id="simA1" dir="ltr" style="width:70px;" placeholder="6">')}
                        ${field('ضلع ۱ متناظر', '<input id="simA2" dir="ltr" style="width:70px;" placeholder="؟">')}
                        ${field('ضلع ۲ (مثلث اول)', '<input id="simB1" dir="ltr" style="width:70px;" placeholder="4">')}
                        ${field('ضلع ۲ متناظر', '<input id="simB2" dir="ltr" style="width:70px;" placeholder="10">')}
                        <button class="proof-action-btn" id="btnSim">پیدا کردن مجهول</button>
                    </div>${resultBox('sRSim')}
                `)}
                ${section('با نسبت تشابه', `
                    <div class="proof-controls">
                        ${field('نسبت تشابه k', '<input id="simK" dir="ltr" style="width:70px;" placeholder="2">')}
                        ${field('ضلع معلوم', '<input id="simSide" dir="ltr" style="width:70px;" placeholder="3">')}
                        <button class="proof-action-btn" id="btnSimK">ضلع متناظر</button>
                    </div>${resultBox('sRSimK')}`)}
            </div>`;
        document.getElementById('btnSim').onclick = e => run(e.target, 'sRSim', 'similarity_missing', () => ({
            a1: document.getElementById('simA1').value,
            a2: document.getElementById('simA2').value,
            b1: document.getElementById('simB1').value,
            b2: document.getElementById('simB2').value,
        }));
        document.getElementById('btnSimK').onclick = e => run(e.target, 'sRSimK', 'similarity_ratio', () => ({
            k: document.getElementById('simK').value,
            side: document.getElementById('simSide').value,
        }));
    }

    /* پایهٔ ۹ — تابع خطی از دو نقطه */
    function renderLinearFunc() {
        const f = id => `<input id="${id}" dir="ltr" style="width:64px;">`;
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('تابع خطی — از دو نقطه تا معادله', `
                    <p class="step-description" style="margin-bottom:10px;">
                        مختصات دو نقطهٔ روی خط را بده؛ شیب <span class="m">m</span>، عرض مبدأ <span class="m">b</span>
                        و معادلهٔ کامل <span class="m">y = mx + b</span> ساخته می‌شود.
                    </p>
                    <div class="proof-controls">
                        ${field('x₁', f('lfX1'))}
                        ${field('y₁', f('lfY1'))}
                        ${field('x₂', f('lfX2'))}
                        ${field('y₂', f('lfY2'))}
                        <button class="proof-action-btn" id="btnLf">ساخت تابع</button>
                    </div>${resultBox('sRLf')}`)}
            </div>`;
        document.getElementById('btnLf').onclick = e => run(e.target, 'sRLf', 'linear_func', () => ({
            x1: document.getElementById('lfX1').value,
            y1: document.getElementById('lfY1').value,
            x2: document.getElementById('lfX2').value,
            y2: document.getElementById('lfY2').value,
        }));
    }

    /* پایهٔ ۹ — سیستم دو معادلهٔ خطی */
    function renderSysLinear() {
        const f = id => `<input id="${id}" dir="ltr" style="width:56px;">`;
        const eq = (n) => `
            <span class="proof-field" style="gap:4px;">
                <label style="margin-left:6px;">معادلهٔ ${faNumStr(n)}</label>
                <span class="m" style="direction:ltr;white-space:nowrap;">${f('syA' + n)}x + ${f('syB' + n)}y = ${f('syC' + n)}</span>
            </span>`;
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('سیستم دو معادلهٔ خطی — روش حذف', `
                    <p class="step-description" style="margin-bottom:10px;">
                        ضرایب دو معادله را وارد کن؛ سیستم با روش حذف، گام‌به‌گام حل می‌شود.
                    </p>
                    <div class="proof-controls">
                        ${eq(1)}
                        ${eq(2)}
                        <button class="proof-action-btn" id="btnSys">حل سیستم</button>
                    </div>${resultBox('sRSys')}`)}
            </div>`;
        document.getElementById('btnSys').onclick = e => run(e.target, 'sRSys', 'sys_linear', () => ({
            a1: document.getElementById('syA1').value,
            b1: document.getElementById('syB1').value,
            c1: document.getElementById('syC1').value,
            a2: document.getElementById('syA2').value,
            b2: document.getElementById('syB2').value,
            c2: document.getElementById('syC2').value,
        }));
    }

    /* ═══════════════ راند ۳۷: رندررهای نو پایهٔ ۷ و پایهٔ ۹ ═══════════════ */

    /* پایهٔ ۷ — ترتیب عملیات: کدام اول؟ حدس بزن، بعد ببین */
    function renderOrderOfOps() {
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('ترتیب عملیات — کدام قدم اول است؟', `
                    <p class="step-description" style="margin-bottom:10px;">
                        یک عبارت بنویس (مثل <span class="m">8 + 3 × 4</span>) و ببین چرا ضرب قبل از جمع است.
                        اول خودت حدس بزن جواب چیست، بعد گام‌ها را دنبال کن! 🧭
                    </p>
                    <div class="proof-controls">
                        ${field('عبارت', '<input id="oopExpr" dir="ltr" style="width:220px;" placeholder="8 + 3 × 4">')}
                        <button class="proof-action-btn" id="btnOop">قدم‌به‌قدم حل کن</button>
                    </div>${resultBox('sROop')}`)}
            </div>`;
        document.getElementById('btnOop').onclick = e => run(e.target, 'sROop', 'order_of_ops', () => ({
            expr: document.getElementById('oopExpr').value,
        }));
    }

    /* پایهٔ ۷ — تحلیل عدد صحیح: علامت/قرینه/قدر مطلق/مقسوم‌علیه */
    function renderIntegerAnalysis() {
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('عدد صحیح را کالبدشکافی کن', `
                    <p class="step-description" style="margin-bottom:10px;">
                        هر عدد صحیحی بده (منفی، مثبت یا صفر) و ببین علامت، قرینه، قدر مطلق و
                        مقسوم‌علیه‌هایش چه می‌گویند. 🔎
                    </p>
                    <div class="proof-controls">
                        ${field('عدد', '<input id="iaN" dir="ltr" style="width:120px;" placeholder="-12">')}
                        <button class="proof-action-btn" id="btnIa">تحلیل کن</button>
                    </div>${resultBox('sRIa')}`)}
            </div>`;
        document.getElementById('btnIa').onclick = e => run(e.target, 'sRIa', 'integer_analysis', () => ({
            n: document.getElementById('iaN').value,
        }));
    }

    /* پایهٔ ۷ — تقارن نقطه نسبت به محور/مبدأ/خط y=x */
    function renderCoordinatePoint() {
        const modes = [
            ['axis-x', 'نسبت به محور x'], ['axis-y', 'نسبت به محور y'],
            ['origin', 'نسبت به مبدأ'], ['y-equal-x', 'نسبت به خط y = x'],
        ];
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('تقارن و مختصات — قرینه را پیدا کن', `
                    <p class="step-description" style="margin-bottom:10px;">
                        مختصات یک نقطه را بده و نوع تقارن را انتخاب کن؛ ببین مختصات‌ها چطور عوض می‌شوند. 🧷
                    </p>
                    <div class="proof-controls">
                        ${field('x', '<input id="cpX" dir="ltr" style="width:70px;" placeholder="3">')}
                        ${field('y', '<input id="cpY" dir="ltr" style="width:70px;" placeholder="-2">')}
                        ${field('نوع تقارن', '<select id="cpMode" style="width:170px;">' + modes.map(([v, t]) => `<option value="${v}">${t}</option>`).join('') + '</select>')}
                        <button class="proof-action-btn" id="btnCp">محاسبه</button>
                    </div>${resultBox('sRCp')}`)}
            </div>`;
        document.getElementById('btnCp').onclick = e => run(e.target, 'sRCp', 'coordinate_point', () => ({
            shape: document.getElementById('cpMode').value,
            x: document.getElementById('cpX').value,
            y: document.getElementById('cpY').value,
        }));
    }

    /* پایهٔ ۹ — هم‌نهشتی و استدلال: کدام داده کافی است؟ */
    function renderCongruence() {
        const cases = [
            ['sss', 'سه ضلع برابر (ض‌ض‌ض)'], ['sas', 'دو ضلع و زاویهٔ بین (ض‌ز‌ض)'],
            ['asa', 'دو زاویه و ضلع بین (ز‌ض‌ز)'], ['aas', 'دو زاویه و ضلع غیربین (ز‌ز‌ض)'],
            ['aaa', 'سه زاویه برابر (زا‌زا)'], ['ssa', 'دو ضلع و زاویهٔ غیربین (ض‌ض‌زا)'],
        ];
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('هم‌نهشتی — کدام داده کافی است؟', `
                    <p class="step-description" style="margin-bottom:10px;">
                        یکی از حالت‌ها را انتخاب کن تا ببینی هم‌نهشتی را ثابت می‌کند یا نه و چرا. 🧬
                    </p>
                    <div class="proof-controls">
                        ${field('حالت دو مثلث', '<select id="cgCase" style="width:250px;">' + cases.map(([v, t]) => `<option value="${v}">${t}</option>`).join('') + '</select>')}
                        <button class="proof-action-btn" id="btnCg">بررسی استدلال</button>
                    </div>${resultBox('sRCg')}`)}
            </div>`;
        document.getElementById('btnCg').onclick = e => run(e.target, 'sRCg', 'congruence_triangles', () => ({
            case: document.getElementById('cgCase').value,
        }));
    }

    /* پایهٔ ۹ — اتحادها: گسترش گام‌به‌گام */
    function renderIdentities() {
        const kinds = [
            ['square', 'مربع دوجمله‌ای (x + a)²'], ['conjugate', 'مزدوج (x + a)(x − a)'],
            ['cube', 'مکعب دوجمله‌ای (x + a)³'], ['diff-squares', 'تفاضل مربع‌ها A² − B²'],
        ];
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('اتحادها — عبارت را باز کن', `
                    <p class="step-description" style="margin-bottom:10px;">
                        نوع اتحاد را انتخاب کن و مقدار a را بده؛ گسترش کامل را با آزمون عددی ببین. 🪄
                    </p>
                    <div class="proof-controls">
                        ${field('a', '<input id="idA" dir="ltr" style="width:70px;" placeholder="5">')}
                        ${field('نوع اتحاد', '<select id="idKind" style="width:230px;">' + kinds.map(([v, t]) => `<option value="${v}">${t}</option>`).join('') + '</select>')}
                        <button class="proof-action-btn" id="btnId">گسترش بده</button>
                    </div>${resultBox('sRId')}`)}
            </div>`;
        document.getElementById('btnId').onclick = e => run(e.target, 'sRId', 'identities', () => ({
            a: document.getElementById('idA').value,
            shape: document.getElementById('idKind').value,
        }));
    }

    /* پایهٔ ۹ — عبارت‌های گویا: جمع/تفریق/ضرب/تقسیم کسر جبری */
    function renderRational() {
        const f = (id, ph) => `<input id="${id}" dir="ltr" style="width:58px;" placeholder="${ph}">`;
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('عبارت‌های گویا — کسر روی کسر', `
                    <p class="step-description" style="margin-bottom:10px;">
                        ضرایب دو کسر را وارد کن؛ عمل را انتخاب کن و ساده‌سازی را گام‌به‌گام ببین. ➗
                    </p>
                    <div class="proof-controls">
                        ${field('صورت ۱', f('rqPNum', '3'))}
                        ${field('مخرج ۱', f('rqPDen', '4'))}
                        ${field('عمل', '<select id="rqOp" style="width:90px;"><option value="+">+</option><option value="-">−</option><option value="*">×</option><option value="/">÷</option></select>')}
                        ${field('صورت ۲', f('rqQNum', '2'))}
                        ${field('مخرج ۲', f('rqQDen', '5'))}
                        <button class="proof-action-btn" id="btnRq">محاسبه</button>
                    </div>${resultBox('sRRq')}`)}
            </div>`;
        document.getElementById('btnRq').onclick = e => run(e.target, 'sRRq', 'rational_simplify', () => ({
            p_num: document.getElementById('rqPNum').value,
            p_den: document.getElementById('rqPDen').value,
            q_num: document.getElementById('rqQNum').value,
            q_den: document.getElementById('rqQDen').value,
            op: document.getElementById('rqOp').value,
        }));
    }

    /* پایهٔ ۹ — شیب و معادلهٔ خط (شیب/موازی/عمود) */
    function renderLineSlope() {
        const f = (id, ph) => `<input id="${id}" dir="ltr" style="width:60px;" placeholder="${ph}">`;
        container.innerHTML = `
            <div class="proof-detail-container">
                ${section('شیب — قله‌ی هر خط', `
                    <p class="step-description" style="margin-bottom:10px;">
                        شیب از دو نقطه را حساب کن، یا خط موازی/عمود بر خط داده‌شده بساز. 📏
                    </p>
                    <div class="proof-controls">
                        ${field('x₁', f('lsX1', '1'))}${field('y₁', f('lsY1', '2'))}
                        ${field('x₂', f('lsX2', '3'))}${field('y₂', f('lsY2', '8'))}
                        <button class="proof-action-btn" id="btnLs">شیب و معادله</button>
                    </div>${resultBox('sRLs')}`)}
                ${section('خط موازی و خط عمود', `
                    <div class="proof-controls">
                        ${field('x نقطه', f('lsPx', '2'))}${field('y نقطه', f('lsPy', '5'))}
                        ${field('شیب خط داده‌شده m', f('lsM', '2'))}
                        <button class="proof-action-btn" id="btnLsPar">موازی</button>
                        <button class="proof-action-btn" id="btnLsPer">عمود</button>
                    </div>${resultBox('sRLs2')}`)}
            </div>`;
        document.getElementById('btnLs').onclick = e => run(e.target, 'sRLs', 'line_slope_equation', () => ({
            shape: 'slope',
            x1: document.getElementById('lsX1').value, y1: document.getElementById('lsY1').value,
            x2: document.getElementById('lsX2').value, y2: document.getElementById('lsY2').value,
        }));
        document.getElementById('btnLsPar').onclick = e => run(e.target, 'sRLs2', 'line_slope_equation', () => ({
            shape: 'parallel',
            x1: document.getElementById('lsPx').value, y1: document.getElementById('lsPy').value,
            m: document.getElementById('lsM').value,
        }));
        document.getElementById('btnLsPer').onclick = e => run(e.target, 'sRLs2', 'line_slope_equation', () => ({
            shape: 'perpendicular',
            x1: document.getElementById('lsPx').value, y1: document.getElementById('lsPy').value,
            m: document.getElementById('lsM').value,
        }));
    }

    dashboard.innerHTML = '';
    /* راند ۴۰: «ماشین حساب هوشمند مطالب» — پنل حل آزاد Hybrid بالای ابزارها */
    const smartPanelWrap = document.createElement('div');
    smartPanelWrap.style.cssText = 'grid-column: 1 / -1;';
    dashboard.appendChild(smartPanelWrap);
    mountSmartPanelInto(smartPanelWrap);

    const guestLockedAi = isAiBlocked();
    const visibleTopics = topicsForGrade();

    /* راند ۴۰: کارت‌ها در میزبان جدا رندر می‌شوند تا سلسله‌مراتب فصلی بتواند بازسازی شود */
    const cardsHost = document.createElement('div');
    cardsHost.className = 'solver-cards-host';
    dashboard.appendChild(cardsHost);

    function toolCard(t) {
        const card = document.createElement('button');
        const locked = guestLockedAi && t.aiOnly;
        card.className = `proof-card solver-card${locked ? ' solver-card--locked' : ''}`;
        card.type = 'button';
        card.dataset.module = t.id;
        if (locked) {
            card.disabled = true;
            card.setAttribute('aria-disabled', 'true');
        }
        card.innerHTML = `
            <span class="proof-card-icon">${t.icon}</span>
            <div class="proof-card-body">
                <h3 class="proof-card-title">${t.title}${locked ? ' 🔒' : ''}</h3>
                <p class="proof-card-desc">${persianN(t.description)}</p>
            </div>`;
        card.addEventListener('click', () => openTopic(t.id));
        return card;
    }

    /* رندر فوری (بدون انتظار شبکه) — ترتیب پیش‌فرض آرایه */
    visibleTopics.forEach(t => cardsHost.appendChild(toolCard(t)));

    /* ═══ راند ۴۰: سلسله‌مراتب Grade → Subject → Chapter → Topic → Tool ═══
       از نقشهٔ محتوایی پایدار سرور (/api/solver/content-map) — ابزار هر فصل زیر
       سرگروه فصلِ خودش با شناسهٔ پایدار و پیش‌نیازها؛ ابزار بی‌فصل زیر «سایر».
       هیچ ابزاری از پایهٔ دیگر در نقشه نیست (گیت سرور + فیلتر کلاینت). */
    (async function applyContentMap() {
        try {
            const uid = (typeof getQuizUserId === 'function') ? getQuizUserId() : 0;
            const res = await fetch(`/api/solver/content-map?grade=${solverGrade()}${uid ? `&user_id=${uid}` : ''}`);
            const map = await res.json().catch(() => null);
            if (!map || !map.success || !Array.isArray(map.chapters)) return;
            const chapterOf = {};
            (map.chapters || []).forEach(ch => (ch.tools || []).forEach(tl => { chapterOf[tl.toolId] = ch; }));
            if (!Object.keys(chapterOf).length) return;

            const grouped = new Map();
            const orphans = [];
            visibleTopics.forEach(t => {
                const ch = chapterOf[t.id];
                if (ch) {
                    if (!grouped.has(ch.id)) grouped.set(ch.id, { ch, tools: [] });
                    grouped.get(ch.id).tools.push(t);
                } else orphans.push(t);
            });
            if (!grouped.size) return;

            cardsHost.innerHTML = '';
            grouped.forEach(({ ch, tools }) => {
                const sec = document.createElement('div');
                sec.className = 'solver-chapter';
                const bp = (ch.book && Array.isArray(ch.book.bookPages)
                    && Number.isFinite(ch.book.bookPages[0])
                    && Number.isFinite(ch.book.bookPages[1])) ? ch.book.bookPages : null;
                const metaParts = [];
                if (bp) metaParts.push(`📖 کتاب: ص ${faNumStr(bp[0])}–${faNumStr(bp[1])}`);
                if (ch.prerequisiteLabels && ch.prerequisiteLabels.length) {
                    metaParts.push(`پیش‌نیاز: ${faNumStr(ch.prerequisiteLabels.join('، '))}`);
                }
                sec.innerHTML = `
                    <div class="solver-chapter__head">
                        <span class="solver-chapter__icon">${ch.icon || '📖'}</span>
                        <div class="solver-chapter__titles">
                            <div class="solver-chapter__title">فصل ${faNumStr(ch.num)} · ${escapeHTML(ch.title || '')}</div>
                            <div class="solver-chapter__meta">${metaParts.join(' · ')}</div>
                        </div>
                    </div>`;
                const grid = document.createElement('div');
                grid.className = 'solver-chapter__grid';
                tools.forEach(t => grid.appendChild(toolCard(t)));
                sec.appendChild(grid);
                cardsHost.appendChild(sec);
            });
            if (orphans.length) {
                const sec = document.createElement('div');
                sec.className = 'solver-chapter';
                sec.innerHTML = `<div class="solver-chapter__head"><span class="solver-chapter__icon">🧰</span>
                    <div class="solver-chapter__titles"><div class="solver-chapter__title">سایر ابزارهای پایهٔ ${faNumStr(solverGrade())}</div>
                    <div class="solver-chapter__meta">ابزارهای فرای فصل‌بندی کتاب</div></div></div>`;
                const grid = document.createElement('div');
                grid.className = 'solver-chapter__grid';
                orphans.forEach(t => grid.appendChild(toolCard(t)));
                sec.appendChild(grid);
                cardsHost.appendChild(sec);
            }
            dashboard.classList.add('solver-dashboard--chaptered');
        } catch (_) { /* چیدمان تخت می‌ماند */ }
    })();

    if (backBtn) backBtn.onclick = showDashboard;
    showDashboard();

    if (window.__pendingSolverModule) {
        const moduleId = window.__pendingSolverModule;
        window.__pendingSolverModule = null;
        requestAnimationFrame(() => openTopic(moduleId));
    }

    window.__openSolverTopic = openTopic;
}

function openSolverModule(id) {
    if (typeof window.__openSolverTopic === 'function') {
        window.__openSolverTopic(id);
        return;
    }
    window.__pendingSolverModule = id;
    if (typeof navigateToPage === 'function') {
        navigateToPage('solver', { force: true });
    }
}

window.openSolverModule = openSolverModule;
