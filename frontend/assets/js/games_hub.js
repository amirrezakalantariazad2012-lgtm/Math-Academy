/**
 * راند ۲۳ — موتور بازی‌ها «بازی کن و سریع شو» (نام جدید راند ۳۶)
 * ─ GameKit۲: HUD کامل (امتیاز/کمبو/جان/زمان/مرحله/دقت)
 * ─ جوس: ذرات، اعداد شناور، لرزش صفحه، فلاش، کانفتی
 * ─ صدا: WebAudio با افکت‌های متنوع
 * ─ سازندهٔ سوال هم‌سطح پایه (۷/۸/۹): حساب، جبر، کسر، منفی، هندسه، توان
 * ─ پایان آماری + کانفتی + رکورد + XP واقعی
 * ─ راند ۳۶: پیشنهاد ضعف‌محور — بازی‌ها به مهارت‌های ضعیف کاربر وصل شدند
 * هر بازی: register({ id, emoji, title, tag, desc, hue, mount(box)→unmount() })
 */
(function () {
    'use strict';

    const games = [];
    let activeGame = null;
    let activeBox = null;
    let activeUnmount = null;
    /* راند ۴۵: همهٔ stateهای بازیِ فعال — نه فقط آن‌هایی که در mount ساخته می‌شوند.
       collecting از لحظهٔ mount تا closeGame باز می‌ماند، پس بازی‌هایی که state را
       هنگام «شروع»/«دوباره» می‌سازند هم ردیابی می‌شوند و تایمرهایشان هنگام خروج پاک می‌شود. */
    let activeStates = [];
    let collecting = null;
    const fxTimers = new Set(); /* setTimeoutهای جلوه‌های بصری (حذف ذره/فلاش/کانفتی) */

    /** ثبت یک state نزد بازیِ فعال — همیشه همان state را برمی‌گرداند تا در تعریف const قابل زنجیره‌شدن باشد */
    function track(st) {
        if (st && collecting && !collecting.includes(st)) collecting.push(st);
        return st;
    }

    /** setTimeout برای جلوه‌های DOM که به state خاصی وصل نیستند؛ هنگام بستن بازی همه پاک می‌شوند */
    function fxLater(fn, ms) {
        const id = setTimeout(() => { fxTimers.delete(id); fn(); }, ms);
        fxTimers.add(id);
        return id;
    }

    /** بستن بازیِ فعال: unmount بازی + توقف تایمر هر state + باطل‌کردن callbackهای دیرهنگام */
    function closeGame() {
        const un = activeUnmount;
        activeUnmount = null;
        const states = activeStates.slice();
        activeStates = [];
        collecting = null;
        states.forEach((st) => { st.gone = true; });
        if (un) { try { un(); } catch (_) {} }
        states.forEach((st) => stopTimer(st));
        fxTimers.forEach(clearTimeout);
        fxTimers.clear();
        activeGame = null;
        activeBox = null;
        window.__activeGameUnmount = null;
    }

    /* ═══════════════ ابزارهای پایه ═══════════════ */

    const faNum = (n) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]);
    const faFixed = (n, d = 1) => faNum(Number(n).toFixed(d).replace(/\.0+$/, ''));
    const randInt = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
    const pick = (arr) => arr[randInt(0, arr.length - 1)];
    const shuffle = (arr) => {
        const a = arr.slice();
        for (let i = a.length - 1; i > 0; i--) {
            const j = randInt(0, i);
            [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
    };
    const gcd = (a, b) => b ? gcd(b, a % b) : a;
    const esc = (s) => String(s ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    function currentUserGrade() {
        try {
            const u = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
            const g = String(u?.grade || '7');
            if (g.includes('۸') || g === '8') return 8;
            if (g.includes('۹') || g === '9') return 9;
            return 7;
        } catch (_) { return 7; }
    }

    /** سطح عددی سختی بر پایهٔ پایهٔ کاربر (۱ تا ۳) + مسیر عادی/سمپاد (راند ۲۴) */
    function isSampadUser() {
        try {
            const u = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
            return !!(u && (u.is_sampad === true || u.is_sampad === 1 || String(u.is_sampad) === 'true'));
        } catch (_) { return false; }
    }

    function difficulty() {
        const g = currentUserGrade();
        const sampad = isSampadUser();
        return { grade: g, level: g === 9 ? 3 : g === 8 ? 2 : 1, track: sampad ? 'sampad' : 'normal', isSampad: sampad };
    }

    /* ═══════════════ صدا ═══════════════ */

    let audioCtx = null;
    let muted = false;
    try { muted = localStorage.getItem('gg_muted') === '1'; } catch (_) { muted = false; }

    function ctx() {
        if (!audioCtx) {
            try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (_) { return null; }
        }
        if (audioCtx && audioCtx.state === 'suspended') { try { audioCtx.resume(); } catch (_) {} }
        return audioCtx;
    }

    function tone(freq, dur = 0.1, type = 'sine', gain = 0.05, when = 0, slide = 0) {
        const c = ctx();
        /* راند ۴۰: سوییچ سراسری صدا مرجع است */
        const masterMuted = (window.SoundFX && window.SoundFX.muted()) || muted;
        if (!c || masterMuted) return;
        try {
            const o = c.createOscillator();
            const gn = c.createGain();
            o.type = type;
            o.frequency.setValueAtTime(freq, c.currentTime + when);
            if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), c.currentTime + when + dur);
            gn.gain.setValueAtTime(0.0001, c.currentTime + when);
            gn.gain.exponentialRampToValueAtTime(gain, c.currentTime + when + 0.012);
            gn.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + when + dur);
            o.connect(gn); gn.connect(c.destination);
            o.start(c.currentTime + when);
            o.stop(c.currentTime + when + dur + 0.03);
        } catch (_) { /* بی‌صدا */ }
    }

    function noise(dur = 0.2, gain = 0.05, when = 0) {
        if (window.SoundFX && window.SoundFX.muted()) return;
        const c = ctx();
        if (!c || muted) return;
        try {
            const len = Math.floor(c.sampleRate * dur);
            const buf = c.createBuffer(1, len, c.sampleRate);
            const data = buf.getChannelData(0);
            for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
            const src = c.createBufferSource();
            const gn = c.createGain();
            gn.gain.value = gain;
            src.buffer = buf;
            src.connect(gn); gn.connect(c.destination);
            src.start(c.currentTime + when);
        } catch (_) {}
    }

    const sfx = {
        correct() { tone(660, .09, 'triangle', .05); tone(880, .12, 'triangle', .05, .08); tone(1320, .14, 'sine', .03, .16); },
        wrong()   { tone(200, .18, 'sawtooth', .045, 0, -80); noise(.12, .02); },
        click()   { tone(540, .05, 'triangle', .03); },
        pop()     { tone(880, .07, 'sine', .045, 0, 240); },
        power()   { [440, 554, 659, 880].forEach((f, i) => tone(f, .09, 'square', .028, i * .06)); },
        win()     { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, .16, 'triangle', .05, i * .1)); },
        lose()    { [392, 330, 262, 196].forEach((f, i) => tone(f, .2, 'sawtooth', .035, i * .14)); },
        tick()    { tone(1200, .03, 'sine', .02); },
        shoot()   { tone(980, .08, 'square', .03, 0, -600); },
        boom()    { noise(.25, .06); tone(140, .22, 'sawtooth', .05, 0, -60); },
        slash()   { noise(.1, .04); tone(700, .07, 'square', .03, 0, -400); },
        step()   { tone(300, .05, 'sine', .03); },
        toggleMute() {
            /* راند ۴۰: یک سوییچ برای کل اپ */
            if (window.SoundFX) return window.SoundFX.toggle();
            muted = !muted;
            try { localStorage.setItem('gg_muted', muted ? '1' : '0'); } catch (_) {}
            return muted;
        },
        isMuted: () => (window.SoundFX ? window.SoundFX.muted() : muted),
    };

    /* ═══════════════ سازندهٔ سوال ═══════════════ */

    /** محاسبهٔ ذهنی — سه سطح. opts.plain: فقط عبارت محفت (بدون معادلهٔ x) — برای کارت‌های «درست/غلط» */
    function makeArith(level, opts) {
        const L = Math.min(3, Math.max(1, level || 1));
        if (L === 1) {
            const kind = pick(['+', '-', '×', '×']);
            if (kind === '+') { const a = randInt(6, 60), b = randInt(6, 60); return { text: `${a} + ${b}`, ans: a + b }; }
            if (kind === '-') { const a = randInt(20, 90), b = randInt(3, a - 2); return { text: `${a} − ${b}`, ans: a - b }; }
            const a = randInt(2, 9), b = randInt(2, 9); return { text: `${a} × ${b}`, ans: a * b };
        }
        if (L === 2) {
            const kind = pick(['×', '÷', 'mix', 'sq', 'mix']);
            if (kind === '×') { const a = randInt(6, 16), b = randInt(4, 15); return { text: `${a} × ${b}`, ans: a * b }; }
            if (kind === '÷') { const b = randInt(3, 12), q = randInt(3, 14); return { text: `${b * q} ÷ ${b}`, ans: q }; }
            if (kind === 'sq') { const a = randInt(4, 15); return { text: `${a}²`, ans: a * a }; }
            const a = randInt(3, 12), b = randInt(2, 9), c = randInt(2, 20);
            return { text: `${a} × ${b} + ${c}`, ans: a * b + c };
        }
        const kind = pick(opts && opts.plain ? ['neg', 'pow', 'mix2', 'sqrt'] : ['eq', 'neg', 'pow', 'mix2', 'sqrt']);
        if (kind === 'eq') { const x = randInt(3, 20), b = randInt(2, 30); return { text: `اگر x + ${b} = ${x + b} آنگاه x = ؟`, ans: x, isWord: true }; }
        if (kind === 'neg') { const a = randInt(-25, -4), b = randInt(5, 30); return { text: `(${a}) + ${b}`, ans: a + b }; }
        if (kind === 'pow') { const a = randInt(3, 13), b = randInt(2, 3); return { text: `${a}${b === 3 ? '³' : '²'}`, ans: Math.pow(a, b) }; }
        if (kind === 'sqrt') { const a = randInt(4, 14); return { text: `√${a * a}`, ans: a }; }
        const a = randInt(4, 12), b = randInt(2, 8), c = randInt(2, 9);
        return { text: `${a} × ${b} − ${c}`, ans: a * b - c };
    }

    /** جبر ساده — معادلهٔ یک‌جاهی */
    function makeAlgebra(level) {
        const L = Math.min(3, Math.max(1, level || 1));
        const forms = L === 1
            ? ['ax', 'axB']
            : L === 2 ? ['axB', 'axEqB', 'div'] : ['axEqB', 'paren', 'div', 'two'];
        const f = pick(forms);
        if (f === 'ax') { const a = randInt(2, 9), x = randInt(2, 12); return { text: `${a}x = ${a * x} ، x = ؟`, ans: x }; }
        if (f === 'axB') { const a = randInt(2, 9), x = randInt(2, 12), b = randInt(1, 20); return { text: `${a}x + ${b} = ${a * x + b} ، x = ؟`, ans: x }; }
        if (f === 'axEqB') { const a = randInt(2, 8), x = randInt(2, 12); return { text: `${a}x = ${a * x} ، x = ؟`, ans: x }; }
        if (f === 'div') { const b = randInt(2, 9), x = randInt(2, 14); return { text: `x ÷ ${b} = ${x} ، x = ؟`, ans: x * b }; }
        if (f === 'paren') { const a = randInt(2, 6), x = randInt(2, 10), c = randInt(1, 9); return { text: `${a}(x + ${c}) = ${a * (x + c)} ، x = ؟`, ans: x }; }
        const a = randInt(2, 6), x = randInt(2, 10), b = randInt(2, 8);
        return { text: `${a}x − ${b} = ${a * x - b} ، x = ؟`, ans: x };
    }

    /** کسر تصویری/عددی */
    function makeFraction(level) {
        const L = Math.min(3, Math.max(1, level || 1));
        const kind = L === 1 ? pick(['cmp', 'eq']) : L === 2 ? pick(['cmp', 'add', 'eq']) : pick(['add', 'mul', 'cmp']);
        const rn = (m) => { const d = randInt(2, m); return { n: randInt(1, d - 1), d }; };
        if (kind === 'cmp') {
            const f1 = rn(9), f2 = rn(9);
            const v1 = f1.n / f1.d, v2 = f2.n / f2.d;
            if (Math.abs(v1 - v2) < 1e-9) return makeFraction(level);
            return {
                text: `کدام کسر بزرگ‌تر است؟`,
                big: `${f1.n}/${f1.d}`,
                small: `${f2.n}/${f2.d}`,
                ans: v1 > v2 ? `${f1.n}/${f1.d}` : `${f2.n}/${f2.d}`,
                isFrac: true,
            };
        }
        if (kind === 'eq') {
            const d = randInt(2, 9), k = randInt(2, 4), n = randInt(1, d - 1);
            return {
                text: `کسر ${n}/${d} با کدام مساوی است؟`,
                ans: `${n * k}/${d * k}`,
                options: buildOptions(`${n * k}/${d * k}`, [`${n * k}/${d}`, `${n}/${d * k}`, `${n + k}/${d * k}`]),
                isFrac: true,
            };
        }
        if (kind === 'add') {
            const d = randInt(2, 8);
            const n1 = randInt(1, d - 1);
            let n2 = randInt(1, d - 1);
            if (n1 + n2 >= d) n2 = Math.max(1, d - n1 - 1) || 1;
            const num = n1 + n2;
            const g = gcd(num, d);
            return {
                text: `${n1}/${d} + ${n2}/${d} = ؟`,
                ans: g > 1 ? `${num / g}/${d / g}` : `${num}/${d}`,
                altAns: `${num}/${d}`,
                isFrac: true,
            };
        }
        const d1 = randInt(2, 6), n1 = randInt(1, d1 - 1);
        const d2 = randInt(2, 6), n2 = randInt(1, d2 - 1);
        const num = n1 * n2, den = d1 * d2;
        const g = gcd(num, den);
        return {
            text: `${n1}/${d1} × ${n2}/${d2} = ؟`,
            ans: g > 1 ? `${num / g}/${den / g}` : `${num}/${den}`,
            altAns: `${num}/${den}`,
            isFrac: true,
        };
    }

    /** اعداد منفی */
    function makeNegative(level) {
        const L = Math.min(3, Math.max(1, level || 1));
        const span = L === 1 ? 10 : L === 2 ? 20 : 40;
        const kind = pick(['add', 'sub', 'mul']);
        if (kind === 'add') { const a = randInt(-span, span), b = randInt(-span, span); return { text: `(${a}) + (${b})`, ans: a + b }; }
        if (kind === 'sub') { const a = randInt(-span, span), b = randInt(-span, span); return { text: `(${a}) − (${b})`, ans: a - b }; }
        const a = randInt(-9, 9) || 3, b = randInt(-9, 9) || -4;
        return { text: `(${a}) × (${b})`, ans: a * b };
    }

    /** هندسهٔ پایه — مساحت/محیط شکل‌های استاندارد */
    function makeGeometry(level) {
        const L = Math.min(3, Math.max(1, level || 1));
        const kind = pick(L === 1 ? ['rectA', 'sqP'] : L === 2 ? ['rectA', 'triA', 'sqP', 'rectP'] : ['triA', 'circleA', 'circleC', 'trapA']);
        if (kind === 'rectA') { const a = randInt(3, 14), b = randInt(2, 12); return { text: `مساحت مستطیلی به طول ${a} و عرض ${b}؟`, ans: a * b, unit: 'واحد مربع' }; }
        if (kind === 'sqP') { const a = randInt(3, 18); return { text: `محیط مربعی با ضلع ${a}؟`, ans: 4 * a, unit: 'واحد' }; }
        if (kind === 'rectP') { const a = randInt(3, 15), b = randInt(2, 12); return { text: `محیط مستطیلی به طول ${a} و عرض ${b}؟`, ans: 2 * (a + b), unit: 'واحد' }; }
        if (kind === 'triA') { const b = pick([4, 6, 8, 10, 12]), h = pick([3, 5, 7, 9]); return { text: `مساحت مثلثی با قاعدهٔ ${b} و ارتفاع ${h}؟`, ans: b * h / 2, unit: 'واحد مربع' }; }
        if (kind === 'circleA') { const r = pick([2, 3, 4, 5, 7]); return { text: `مساحت دایره‌ای به شعاع ${r} (π = ۳)؟`, ans: 3 * r * r, unit: 'واحد مربع' }; }
        if (kind === 'circleC') { const r = pick([2, 3, 4, 5, 6]); return { text: `محیط دایره‌ای به شعاع ${r} (π = ۳)؟`, ans: 6 * r, unit: 'واحد' }; }
        /* قاعده‌ها و ارتفاع طوری انتخاب می‌شوند که مساحت همیشه عدد صحیح باشد: (a+b)·h زوج */
        const a = randInt(4, 12), b = randInt(3, a), h = (a + b) % 2 ? pick([2, 4, 6]) : pick([3, 4, 5, 6]);
        return { text: `مساحت ذوزنقه با قاعده‌های ${a} و ${b} و ارتفاع ${h}؟`, ans: (a + b) * h / 2, unit: 'واحد مربع' };
    }

    function mcqOptions(ans, span = 12) {
        const set = new Set([ans]);
        const deltas = [1, 2, 3, 4, 5, 6, 10, -1, -2, -3, -5, -10];
        let guard = 0;
        while (set.size < 4 && guard++ < 80) {
            const d = pick(deltas);
            const base = typeof ans === 'number' ? ans : 0;
            const v = typeof ans === 'number'
                ? (Math.abs(d) <= 2 && Math.abs(ans) > 20 ? ans + d * randInt(2, 6) : ans + d)
                : ans;
            set.add(v);
        }
        return shuffle([...set]);
    }

    function makeMcq(level) {
        const d = difficulty();
        /* راند ۴۵: یک‌سوم سوال‌ها مسئلهٔ متنى چندمرحله‌ایِ هم‌پایه است */
        if (Math.random() < 0.33) {
            const w = makeWordProblem(d.grade, level);
            if (w) return w;
        }
        /* راند ۲۴: سوال سمپاد با چهارگزینه‌ای خودکار */
        if (d.isSampad) {
            const kind = pick(['identity', 'primes', 'pattern', 'fn']);
            const q = SAMPAD_GENS[kind](level);
            return { text: q.text, ans: q.ans, options: shuffle(mcqOptions(q.ans)) };
        }
        const { text, ans } = makeArith(level);
        return { text, ans, options: shuffle(mcqOptions(ans)) };
    }

    /** نمایش جواب: عدد (با منفیِ فارسی «−») یا کسر «p/q» */
    function ansText(v) {
        if (typeof v === 'number') return num(v);
        const [p, q] = String(v).split('/').map(Number);
        if (!Number.isFinite(p) || !Number.isFinite(q)) return faNum(String(v));
        return `${num(p)}/${faNum(q)}`;
    }
    /** آیا گزینهٔ v همان جواب q است؟ (بر پایهٔ ارزش عددی: ۲/۴ و ۱/۲ یکی‌اند؛ عدد یا کسر) */
    function isAns(q, v) {
        if (!q || v === undefined || v === null) return false;
        const a = valOf(q.ans), b = valOf(v);
        if (Number.isFinite(a) && Number.isFinite(b)) return Math.abs(a - b) < 1e-9;
        return String(v) === String(q.ans);
    }
    /** n گزینهٔ متمایز بر پایهٔ ارزش عددی — همیشه شامل جواب، همیشه دقیقاً n تا (در حد امکان مثبت)، ترتیب تصادفی.
        wrong = گزینه‌های خطامحور خودِ سوال؛ بعد از آن‌ها گزینه‌های نزدیک جواب پر می‌شوند */
    function buildOptions(ans, wrong, n = 4) {
        const out = [ans], seen = [valOf(ans)];
        const push = (v) => {
            if (v === undefined || v === null) return false;
            const x = valOf(v);
            if (!Number.isFinite(x) || seen.includes(x)) return false;
            seen.push(x); out.push(v);
            return true;
        };
        (Array.isArray(wrong) ? wrong : []).forEach(push);
        const isNum = typeof ans === 'number';
        if (isNum) mcqOptions(ans).forEach(push);
        const [p0, q0] = String(ans).split('/').map(Number);
        const frFill = [];
        for (let k = 1; k <= 6 && frFill.length < 14; k++) {
            if (p0 - k >= 1) frFill.push(fr(p0 - k, q0));
            frFill.push(fr(p0 + k, q0));
            frFill.push(fr(p0, q0 + k));
            if (p0 - k >= 1) frFill.push(fr(p0 - k, q0 + k));
            frFill.push(fr(p0 + k, q0 + k));
        }
        if (!isNum) frFill.forEach(push);
        for (let k = 1; out.length < n && k < 400; k++) {
            push(isNum ? (k % 2 ? ans + Math.ceil(k / 2) : ans - k / 2) : fr(p0 + k, q0));
            if (out.length < n && !isNum) push(fr(Math.max(1, p0 - k), q0 + k));
        }
        return shuffle(out.slice(0, n));
    }
    /** n گزینهٔ متمایز برای یک سوال — همیشه شامل جواب؛ مسائل متنى گزینه‌های خطامحور خودشان را دارند */
    function answerOptions(q, n = 4) {
        if (!q || q.ans === undefined || q.ans === null) return [];
        return buildOptions(q.ans, q.options, n);
    }
    /** متن سوال را با جهت درست می‌گذارد: مسئلهٔ متنى فارسی راست‌به‌چپ، عبارت ریاضی چپ‌به‌راست */
    function setQuestion(el, q) {
        if (!el || !q) return;
        el.textContent = q.text;
        el.classList.toggle('gg-word', !!q.isWord);
    }

    /* ═══════════════ راند ۲۴ — بانک سوال ویژهٔ سمپاد ═══════════════
       دانش‌آموز سمپاد به‌جای سوال‌های عادی، سوال‌های چالشیِ هم‌سو با درسنامهٔ سمپاد
       می‌گیرد: الگو/استدلال (۷)، تحلیل و ب.م.م (۷)، اتحادها (۸)، توان/ریشه (۸)،
       مجموعه‌ها (۹)، تابع/ارزیابی عبارت (۹). همه با همان شکل خروجی make*. */

    function makeSampadPattern(level) {
        const L = Math.min(3, Math.max(1, level || 1));
        const kind = pick(L === 1 ? ['arith', 'geom'] : L === 2 ? ['geom', 'fib', 'nth'] : ['nth', 'tri', 'fib']);
        if (kind === 'arith') { const a = randInt(3, 9), s = randInt(2, 6), n = randInt(6, 12); return { text: `الگو: ${a}, ${a + s}, ${a + 2 * s}, … ، جملهٔ ${n}ام؟`, ans: a + (n - 1) * s }; }
        if (kind === 'geom') { const a = randInt(2, 5), r = randInt(2, 3), n = randInt(5, 8); return { text: `الگو: ${a}, ${a * r}, ${a * r * r}, … ، جملهٔ ${n}ام؟`, ans: a * Math.pow(r, n - 1) }; }
        if (kind === 'fib') { const a = randInt(1, 4), b = randInt(2, 5), seq = [a, b]; for (let i = 2; i < 6; i++) seq.push(seq[i - 1] + seq[i - 2]); return { text: `هر جمله = جمع دو جملهٔ قبل: ${seq.join(', ')}, ؟`, ans: seq[4] + seq[5] }; }
        if (kind === 'tri') { const n = randInt(7, 12); return { text: `اعداد مثلثی: 1, 3, 6, 10, … ، جملهٔ ${n}ام؟`, ans: n * (n + 1) / 2 }; }
        const a = randInt(2, 6), s = randInt(1, 4), n = randInt(6, 10);
        return { text: `جملهٔ n ام الگو = ${a}n + ${s} است. جملهٔ ${n}ام؟`, ans: a * n + s };
    }

    function makeSampadPrimes(level) {
        const L = Math.min(3, Math.max(1, level || 1));
        const kind = pick(L === 1 ? ['gcd', 'lcm'] : L === 2 ? ['lcm', 'factors'] : ['relprime', 'gcdxyz', 'factors']);
        if (kind === 'gcd') { const a = pick([12, 18, 24, 30, 36]), b = pick([16, 20, 27, 32, 45]); return { text: `ب.م.م ${a} و ${b}؟`, ans: gcd(a, b) }; }
        if (kind === 'lcm') { const a = pick([6, 8, 9, 12, 14, 15]), b = pick([10, 16, 18, 20, 21]); return { text: `ک.م.م ${a} و ${b}؟`, ans: a * b / gcd(a, b) }; }
        if (kind === 'factors') { const n = pick([12, 18, 20, 28, 36, 40, 45, 48]); let c = 0; for (let i = 1; i <= n; i++) if (n % i === 0) c++; return { text: `عدد ${n} چند مقسوم‌علیه دارد؟`, ans: c }; }
        if (kind === 'relprime') { const n = pick([8, 9, 10, 12]); let c = 0; for (let i = 1; i <= n; i++) if (gcd(i, n) === 1) c++; return { text: `چند عدد از ۱ تا ${n} با ${n} اولِ نسبت به هم هستند؟`, ans: c }; }
        const a = pick([4, 6, 8, 9]), b = pick([12, 15, 18, 20]), c = pick([24, 30, 36]);
        return { text: `ب.م.م ${a}، ${b} و ${c}؟`, ans: gcd(gcd(a, b), c) };
    }

    function makeSampadIdentity(level) {
        const L = Math.min(3, Math.max(1, level || 1));
        const kind = pick(L === 1 ? ['conj', 'sq'] : L === 2 ? ['sq', 'conj2', 'eval'] : ['eval', 'cube', 'sumsq']);
        if (kind === 'conj') { const a = randInt(12, 30), b = randInt(1, a - 2); return { text: `${a}×${a} − ${b}×${b} = ؟ (اتحاد مزدوج)`, ans: (a - b) * (a + b) }; }
        if (kind === 'sq') { const a = randInt(10, 25), b = randInt(1, 9); return { text: `(${a} + ${b})² = ؟`, ans: a * a + 2 * a * b + b * b }; }
        if (kind === 'conj2') { const a = randInt(6, 14); return { text: `${a}² − (${a - 1})(${a + 1}) = ؟`, ans: 1 }; }
        if (kind === 'eval') { const x = randInt(2, 7), y = randInt(2, 7); return { text: `اگر x=${x} و y=${y} باشد، x² + y² = ؟`, ans: x * x + y * y }; }
        if (kind === 'cube') { const a = randInt(2, 6); return { text: `(${a} + 1)³ = ؟`, ans: a * a * a + 3 * a * a + 3 * a + 1 }; }
        const s = randInt(5, 12), p = randInt(4, 15); return { text: `اگر a+b=${s} و ab=${p} باشد، a²+b² = ؟`, ans: s * s - 2 * p };
    }

    function makeSampadSets(level) {
        const L = Math.min(3, Math.max(1, level || 1));
        const kind = pick(L === 1 ? ['union', 'inter'] : L === 2 ? ['formula', 'subset'] : ['venn', 'subset', 'formula']);
        if (kind === 'union') { const a = [1, 2, 3].map(() => randInt(2, 9)), b = [1, 2].map(() => randInt(10, 18)); const set = new Set([...a, ...b]); return { text: `A={${a.join('،')}} و B={${b.join('،')}} — اجتماع چند عضو دارد؟`, ans: set.size }; }
        if (kind === 'inter') { const sh = [2, 3, 4].map(() => randInt(2, 9)); const a = [sh[0], sh[1], randInt(10, 15)], b = [sh[1], sh[2], randInt(10, 15)]; const inter = new Set(a.filter((x) => b.includes(x))); return { text: `A={${a.join('،')}} و B={${b.join('،')}} — اشتراک چند عضو دارد؟`, ans: inter.size }; }
        if (kind === 'formula') { const A = randInt(4, 9), B = randInt(4, 9), I = randInt(1, Math.min(A, B) - 1); return { text: `|A|=${A}، |B|=${B}، |A∪B|=${A + B - I} — |A∩B| = ؟`, ans: I }; }
        if (kind === 'subset') { const n = randInt(3, 6); return { text: `مجموعه‌ای با ${n} عضو چند زیرمجموعه دارد؟`, ans: Math.pow(2, n) }; }
        const A = randInt(5, 9), B = randInt(5, 9), I = randInt(1, 4), out = randInt(0, 3); return { text: `کلاسی |A|=${A}، |B|=${B}، هر دو=${I} دارند و ${out} نفر هیچ‌کدام. کل کلاس؟`, ans: A + B - I + out };
    }

    function makeSampadFn(level) {
        const L = Math.min(3, Math.max(1, level || 1));
        const kind = pick(L === 1 ? ['eval', 'domain'] : L === 2 ? ['eval', 'compose', 'slope'] : ['compose', 'slope', 'interval']);
        if (kind === 'eval') { const a = randInt(2, 6), b = randInt(1, 9), x = randInt(2, 8); return { text: `f(x)=${a}x+${b} → f(${x}) = ؟`, ans: a * x + b }; }
        if (kind === 'domain') { const a = randInt(2, 9); return { text: `دامنهٔ f(x)=1/(x−${a}) کدام x را نمی‌پذیرد؟ جواب: آن عدد`, ans: a }; }
        if (kind === 'compose') { const a = randInt(2, 5), b = randInt(1, 6), x = randInt(1, 5); return { text: `f(x)=${a}x+${b} و g(x)=x² → g(f(${x})) = ؟`, ans: Math.pow(a * x + b, 2) }; }
        if (kind === 'slope') { const x1 = randInt(0, 4), y1 = randInt(0, 8), dx = randInt(1, 4), k = randInt(2, 5); return { text: `شیب خط از (${x1},${y1}) تا (${x1 + dx},${y1 + dx * k})؟`, ans: k }; }
        const a = randInt(2, 4), k2 = randInt(1, 6); return { text: `خط y=${a}x+${a * k2} محور x را در کدام x قطع می‌کند؟ (منفیِ جواب)`, ans: -k2 };
    }

    const SAMPAD_GENS = {
        pattern: makeSampadPattern,
        primes: makeSampadPrimes,
        identity: makeSampadIdentity,
        sets: makeSampadSets,
        fn: makeSampadFn,
    };

    const GEN_MAP = {
        arith: makeArith,
        algebra: makeAlgebra,
        fraction: makeFraction,
        negative: makeNegative,
        geometry: makeGeometry,
        mcq: makeMcq,
    };

    /** راند ۲۴: دیسپچر مرکزی — برای کاربر سمپاد از بانک سمپاد سرو می‌شود.
       alias: هر kind عادی در مسیر سمپاد به کدام ژنراتور سمپاد می‌رود؛
       null = همان محتوای خاص بازی (کسر/محور/هندسه) حفظ می‌شود. */
    const SAMPAD_ALIAS = {
        arith: ['pattern', 'primes'],
        algebra: ['identity'],
        mcq: ['identity', 'primes', 'pattern'],
        negative: null, /* راند ۴۵: بازی‌های اعداد منفی دیگر به ب.م.م/ک.م.م منحرف نمی‌شوند */
        fraction: null,
        geometry: null,
    };

    /* ═══════════ راند ۴۵ — استخر مشترک مسائل متنى چندمرحله‌ای (پایه‌محور) ═══════════
       هر قالب یک موقعیت واقعی/چندمرحله‌ای می‌سازد + سه گزینهٔ انحرافی که خطای رایج را بازتاب می‌دهند
       (عمل اشتباه، جاانداختن یک مرحله، نسبت برعکس …). جواب همیشه عدد صحیح یا کسر سادهٔ «p/q» است. */
    const WP_PYTH = [[3, 4, 5], [6, 8, 10], [5, 12, 13], [8, 15, 17], [9, 12, 15], [7, 24, 25]];
    const num = (n) => (n < 0 ? `−${faNum(-n)}` : faNum(n));
    /** کسر ساده‌شده؛ اگر صحیح شد همان عدد برمی‌گردد */
    function fr(n, d) {
        if (d < 0) { n = -n; d = -d; }
        const g = gcd(Math.abs(n), d) || 1;
        n /= g; d /= g;
        return d === 1 ? n : `${n}/${d}`;
    }
    const valOf = (v) => (typeof v === 'number' ? v : Number(String(v).split('/')[0]) / Number(String(v).split('/')[1]));
    /** گزینه‌های مسئلهٔ متنى: جواب + سه خطای رایج (ارزش‌محور، بدون تکرار) */
    function wordOptions(w) {
        return buildOptions(w.ans, w.wrong, 4);
    }

    /* ── پایهٔ هفتم ── */
    function wpShop(L) {
        const d = pick([10, 15, 20, 25, 30, 40, 50]);
        const p = randInt(6, 30 + L * 10) * 20000;
        const off = p * d / 100;
        const price = p - off;
        const pay = (Math.floor(price / 50000) + 1) * 50000;
        return {
            text: `قیمت یک کوله‌پشتی ${num(p)} تومان است و در فروش پایان هفته ${faNum(d)}٪ تخفیف دارد. نرگس ${num(pay)} تومان به فروشنده می‌دهد. چند تومان باید پس بگیرد؟`,
            ans: pay - price,
            wrong: [pay - p, pay - (p - d), pay - p - off], /* تخفیف را نادیده گرفته / خودِ عدد درصد را کم کرده / تخفیف را به‌جای کم‌کردن اضافه کرده */
        };
    }
    function wpTemp(L) {
        const t1 = randInt(-15, 5), up = randInt(6, 12 + 2 * L), down = randInt(6, 10 + 3 * L);
        return {
            text: `دمای شهر ساعت ۸ صبح ${num(t1)} درجه بود. تا ظهر ${faNum(up)} درجه گرم‌تر شد و تا ساعت ۸ شب ${faNum(down)} درجه سردتر شد. دمای شهر ساعت ۸ شب چند درجه بود؟`,
            ans: t1 + up - down,
            wrong: [t1 + up + down, -t1 + up - down, t1 - up + down], /* هر دو را جمع زده / منفیِ دمای اول را ندیده / علامت‌ها برعکس */
        };
    }
    function wpBus() {
        /* جفت‌های دارای عامل مشترک (پس ک.م.م ≠ ضرب، و اشتباه «ضرب» همیشه غلط است) — بدون حلقهٔ تصادفی */
        const pairs = [[4, 6], [6, 8], [6, 9], [8, 12], [10, 15], [12, 18], [9, 12], [8, 10], [6, 12], [10, 20], [15, 20], [12, 16]];
        const [a, b] = pick(pairs);
        const who = pick([['مینی‌بوس', 'مینی‌بوس'], ['قطار', 'قطار'], ['اتوبوس', 'اتوبوس']]);
        return {
            text: `از یک پایانه، ${who[0]} خط الف هر ${faNum(a)} دقیقه و ${who[1]} خط ب هر ${faNum(b)} دقیقه یک‌بار حرکت می‌کند. اگر الان هر دو هم‌زمان حرکت کنند، چند دقیقه بعد دوباره هم‌زمان حرکت می‌کنند؟`,
            ans: a * b / gcd(a, b),
            wrong: [a * b, gcd(a, b), a + b], /* ضرب به‌جای ک.م.م / اشتباه با ب.م.م / جمع */
        };
    }
    function wpBuy(L) {
        const c1 = randInt(2, 4), c2 = randInt(2, 5);
        const n = randInt(12, 30 + 8 * L) * 1000, m = randInt(8, 22 + 6 * L) * 1000;
        return {
            text: `برای مدرسه، سارا ${faNum(c1)} دفتر به قیمت ${num(n)} تومان و ${faNum(c2)} خودکار به قیمت ${num(m)} تومان خرید. در مجموع چند تومان پرداخت کرد؟`,
            ans: c1 * n + c2 * m,
            wrong: [c1 * n + m, c2 * n + c1 * m, c1 * c2 * n * m], /* تعداد خودکارها را فراموش کرده / تعدادها جابه‌جا / همه را در هم ضرب کرده */
        };
    }
    function wpCake() {
        const d = pick([8, 10, 12]);
        const k = randInt(1, d - 4), j = randInt(1, d - 3 - k);
        return {
            text: `کیکی به ${faNum(d)} قسمت مساوی بریده شده است. مریم ${faNum(k)} قسمت و برادرش ${faNum(j)} قسمت خوردند. چه کسری از کیک باقی مانده است؟`,
            ans: fr(d - k - j, d),
            wrong: [fr(k + j, d), fr(d - k, d), fr(d - j, d)], /* کسرِ خورده‌شده / فقط سهم مریم کم شده / فقط سهم برادر کم شده */
        };
    }
    function wpSeats(L) {
        const n = randInt(8, 12 + L), a = randInt(6, 12), d = randInt(1, 3);
        const last = a + (n - 1) * d;
        return {
            text: `سالن آمفی‌تئاتر ${faNum(n)} ردیف صندلی دارد. ردیف اول ${faNum(a)} صندلی دارد و هر ردیف ${faNum(d)} صندلی بیشتر از ردیف قبل دارد. سالن در مجموع چند صندلی دارد؟`,
            ans: n * (a + last) / 2,
            wrong: [n * a, n * last, last], /* رشد را نادیده گرفته / همهٔ ردیف‌ها را مثل ردیف آخر / فقط ردیف آخر */
        };
    }
    /* ── پایهٔ هشتم ── */
    function wpLadder() {
        const t = pick(WP_PYTH);
        const sw = Math.random() < 0.5;
        const x = sw ? t[1] : t[0], h = sw ? t[0] : t[1], Ld = t[2];
        return {
            text: `پله‌ای به طول ${faNum(Ld)} متر به دیوار تکیه داده‌ایم و پایهٔ آن ${faNum(x)} متر از دیوار دور است. بالای پله چند متر از زمین بالاتر است؟`,
            ans: h,
            wrong: [Ld - x, Ld + x, h * h], /* به‌جای فیثاغورس کم/جمع کرده / جذر را ننوشته */
        };
    }
    function wpShadow(L) {
        const p = randInt(2, 4), q = randInt(2, 5), m = randInt(2, 4 + L);
        const t = q * m;
        return {
            text: `در یک روز آفتابی، چوب‌دستیِ به بلندی ${faNum(p)} متر سایه‌ای به طول ${faNum(q)} متر روی زمین دارد. در همان ساعت، درختِ حیاط سایه‌ای به طول ${faNum(t)} متر دارد. بلندی درخت چند متر است؟ (چوب‌دستی و درخت عمود بر زمین‌اند)`,
            ans: fr(p * t, q),
            wrong: [fr(q * t, p), p + (t - q), p * t], /* نسبت برعکس / به‌جای تناسب جمع کرده / تقسیم را جا انداخته */
        };
    }
    function wpRecipe() {
        /* مقیاس با عدد گویا: ×۱٫۵، ×۲٫۵ (بیشتر) یا ×⅔ (کمتر؛ فقط ۶ و ۹ نفر تا تعداد نفرها صحیح بماند)
           جواب صحیح یا کسر ساده است */
        const mode = pick(['up', 'up', 'down']);
        const n = mode === 'down' ? pick([6, 9]) : pick([4, 6, 8]);
        const m = mode === 'down' ? n * 2 / 3 : n * pick([1.5, 2.5]);
        const c = randInt(2, 5);
        const food = pick(['برنج', 'عدس', 'نخود', 'لوبیا']);
        return {
            text: `برای پخت ${faNum(n)} نفر، ${faNum(c)} فنجان ${food} لازم است. مادر برای ${faNum(m)} نفر ${food} می‌پزد. چند فنجان ${food} لازم دارد؟`,
            ans: fr(c * m, n),
            wrong: [fr(c * n, m), c + (m - n), c * m], /* نسبت برعکس / به‌جای تناسب جمع کرده / تقسیم را جا انداخته */
        };
    }
    function wpFollow(L) {
        const f = randInt(5, 12 + 6 * L) * 20, d = randInt(2, 8) * 5, r = randInt(5, 40);
        const inc = f * d / 100;
        return {
            text: `یک کانال آموزشی ${num(f)} دنبال‌کننده داشت. پس از انتشار ویدیوی تازه ${faNum(d)}٪ دنبال‌کننده بیشتر شد، اما بعد ${faNum(r)} نفر آن را ترک کردند. کانال الان چند دنبال‌کننده دارد؟`,
            ans: f + inc - r,
            wrong: [f + d - r, f + inc, f - inc - r], /* درصد را مثل عدد کم/زیاد کرده / مرحلهٔ آخر را جا انداخته / به‌جای بیشتر، کم کرده */
        };
    }
    function wpTicket(L) {
        const n = randInt(2, 5), s = randInt(1, 3) * 5000, change = n * s;
        const p0 = randInt(10, 25 + 8 * L) * 10000;
        const pay = p0 * n + change;
        return {
            text: `پدر برای خرید ${faNum(n)} بلیت هم‌قیمت سینما ${num(pay)} تومان داد و ${num(change)} تومان باقی‌پول گرفت. قیمت هر بلیت چند تومان بود؟`,
            ans: p0,
            wrong: [pay / n, (pay + change) / n, (pay - change) * n], /* باقی‌پول را ندیده / باقی‌پول را اضافه کرده / به‌جای تقسیم ضرب کرده */
        };
    }
    /* ── پایهٔ نهم ── */
    function wpPlan(L) {
        const fa0 = randInt(4, 9) * 10000, ca = pick([3000, 4000, 5000, 6000]);
        const fb = fa0 + randInt(5, 12) * 10000, cb = pick([1000, 2000, 2500]);
        const g = randInt(8, 14 + 2 * L);
        const A = fa0 + ca * g, B = fb + cb * g;
        if (A === B) return null;
        const cheap = A < B ? 'الف' : 'ب';
        return {
            text: `یک شرکت اینترنت دو طرح دارد: طرح الف ${num(fa0)} تومان حق اشتراک ماهانه و ${num(ca)} تومان برای هر گیگابایت؛ طرح ب ${num(fb)} تومان حق اشتراک و ${num(cb)} تومان برای هر گیگابایت. خانواده‌ای در ماه ${faNum(g)} گیگابایت مصرف می‌کند. با انتخاب طرح ${cheap} در ماه چند تومان کمتر می‌پردازد؟`,
            ans: Math.abs(A - B),
            wrong: [Math.abs(fa0 - fb), Math.abs(ca - cb) * g, Math.abs((fa0 + ca) * g - (fb + cb) * g)], /* فقط حق اشتراک / فقط هزینهٔ هر گیگ / حق اشتراک را هم در گیگ ضرب کرده */
        };
    }
    /** نقطهٔ سربه‌سر دو طرح: اختلاف حق اشتراک ÷ اختلاف هزینهٔ هر گیگابایت (معادلهٔ خطی) */
    function wpPlanBreak() {
        const diff = pick([1000, 2000, 3000, 4000]);
        const k = randInt(3, 12);
        const cb = pick([1000, 2000, 2500]);
        const ca = cb + diff;
        const fa0 = randInt(4, 9) * 10000;
        const fb = fa0 + diff * k;
        return {
            text: `کافی‌نت دو طرح دارد: طرح الف ${num(fa0)} تومان حق اشتراک ماهانه و ${num(ca)} تومان برای هر گیگابایت؛ طرح ب ${num(fb)} تومان حق اشتراک و ${num(cb)} تومان برای هر گیگابایت. با چند گیگابایت مصرف در ماه، هزینهٔ دو طرح دقیقاً برابر می‌شود؟`,
            ans: k,
            wrong: [diff * k, diff, fb - fa0 - diff], /* اختلاف حق اشتراک (تومان را گیگ شمرده) / اختلاف هزینهٔ هر گیگ / به‌جای تقسیم کم کرده */
        };
    }
    function wpDiagonal(L) {
        const kind = pick(['even', 'radical', 'side']);
        if (kind === 'even' || L === 1) {
            const d = randInt(3, 9) * 2;
            return { text: `طول قطر یک مربع ${faNum(d)} سانتی‌متر است. مساحت این مربع چند سانتی‌متر مربع است؟`, ans: d * d / 2, wrong: [d * d, d * d / 4, 2 * d * d] };
        }
        if (kind === 'radical') {
            const k = pick([8, 18, 32, 50, 72, 98, 128, 200]);
            return {
                text: `طول قطر یک مربع رادیکال ${faNum(k)} سانتی‌متر است. مساحت این مربع چند سانتی‌متر مربع است؟`,
                ans: k / 2,
                wrong: [k, k / 4, 2 * k], /* نصف را جا انداخته / به‌جای نصف، یک‌چهارم / قطر را مثل ضلع گرفته */
            };
        }
        /* ضلع رادیکالی: مساحت = ضلع² */
        const k = pick([8, 18, 32, 50, 72, 98, 128, 200]);
        return {
            text: `طول ضلع یک مربع رادیکال ${faNum(k)} سانتی‌متر است. مساحت این مربع چند سانتی‌متر مربع است؟`,
            ans: k,
            wrong: [k / 2, 2 * k, k + 2], /* رابطهٔ قطر را برای ضلع به‌کار برده / دو برابر / جمع به‌جای ضرب */
        };
    }
    function wpDice() {
        const s = pick([6, 7, 8, 9, 10]);
        const n = s <= 7 ? s - 1 : 13 - s;
        return {
            text: `دو تاس را با هم می‌اندازیم. احتمال آنکه جمع عدد روی صفحهٔ دو تاس ${faNum(s)} باشد کدام است؟`,
            ans: fr(n, 36),
            wrong: [fr(Math.ceil(n / 2), 36), fr(1, 11), fr(n + 1, 36)], /* (۳و۴) و (۴و۳) را یکی گرفته / ۱۱ جمعِ هم‌احتمال / یکی کم/بیش شمرده */
        };
    }
    const WORD_POOL = {
        7: [wpShop, wpTemp, wpBus, wpBuy, wpCake, wpSeats],
        8: [wpLadder, wpShadow, wpRecipe, wpFollow, wpTicket],
        9: [wpPlan, wpPlanBreak, wpDiagonal, wpDice, wpFollow, wpTicket],
    };
    /** یک مسئلهٔ متنى چندمرحله‌ای از استخر پایه — خروجی هم‌شکل سازنده‌های دیگر + options و isWord */
    function makeWordProblem(grade, L) {
        const pool = WORD_POOL[grade] || WORD_POOL[7];
        let w = null;
        for (let i = 0; i < 12 && !w; i++) {
            try { w = pick(pool)(L); } catch (_) { w = null; }
            if (w && (!Array.isArray(w.wrong) || w.wrong.length < 3 || !Number.isFinite(valOf(w.ans)))) w = null;
        }
        if (!w) return null;
        return { text: w.text, ans: w.ans, options: wordOptions(w), isWord: true };
    }

    const WORD_KINDS = { arith: true, algebra: true };

    function makeQuestion(kind, level, opts = {}) {
        const d = difficulty();
        const L = Math.min(3, Math.max(1, level || d.level));
        const grade = opts.grade === 7 || opts.grade === 8 || opts.grade === 9 ? opts.grade : d.grade;
        /* راند ۴۵: با احتمال یک‌سوم مسئلهٔ متنى چندمرحله‌ایِ هم‌پایه (مسیر عادی و سمپاد) */
        if (opts.word !== false && WORD_KINDS[kind] && Math.random() < (opts.wordRate ?? 0.35)) {
            const w = makeWordProblem(grade, L);
            if (w && !(opts.numeric && typeof w.ans !== 'number')) return w;
        }
        if (d.isSampad || opts.forceSampad) {
            const alias = SAMPAD_ALIAS[kind];
            if (alias && alias.length) return SAMPAD_GENS[pick(alias)](L);
            if (SAMPAD_GENS[kind]) return SAMPAD_GENS[kind](L);
        }
        /* ═══ راند ۴۵: هر نوع سوال از سازندهٔ خودش می‌آید — جایگزینی تصادفی ۴۰٪ سوال‌ها با هندسه حذف شد ═══ */
        if (kind === 'geometry' && makeGradeGeometry) {
            const gq = makeGradeGeometry(grade, L);
            if (gq) return gq;
        }
        const gen = GEN_MAP[kind];
        return gen ? gen(L) : makeArith(L);
    }

    /* ═══════════════ راند ۲۸ — هندسهٔ پایه‌محور (فصل‌های کتاب ۱۴۰۴) ═══════════════
       هفتم: متمم/مکمل، مجموع زاویه‌های مثلث، تقارن، مکعب
       هشتم: فیثاغورس، n-ضلعی، محیط/مساحت دایره، منتظم
       نهم: تشابه، محاطی/مرکزی، حجم مخروط/کره، تالس
       خروجی هم‌شکل بقیهٔ سازنده‌ها: {text, ans, unit?} */
    function makeGradeGeometry(grade, L) {
        L = Math.min(3, Math.max(1, L || 1));
        const PYTH = [[3, 4, 5], [6, 8, 10], [5, 12, 13], [8, 15, 17], [9, 12, 15]];
        if (grade === 7) {
            const kind = pick(L === 1 ? ['motamem', 'triSum', 'square'] : L === 2 ? ['mokammel', 'triSum', 'cube'] : ['mokammel', 'quadSum', 'cube']);
            if (kind === 'motamem') { const a = randInt(15, 75); return { text: `متمم زاویهٔ ${a}° چند درجه است؟ (جمع متمم‌ها ۹۰°)`, ans: 90 - a, unit: 'درجه' }; }
            if (kind === 'mokammel') { const a = randInt(25, 155); return { text: `مکمل زاویهٔ ${a}° چند درجه است؟ (جمع مکمل‌ها ۱۸۰°)`, ans: 180 - a, unit: 'درجه' }; }
            if (kind === 'triSum') { const a = randInt(30, 80), b = randInt(30, Math.min(120, 170 - a)); return { text: `دو زاویهٔ مثلث ${a}° و ${b}°اند. زاویهٔ سوم؟`, ans: 180 - a - b, unit: 'درجه' }; }
            if (kind === 'quadSum') { const a = randInt(60, 110), b = randInt(60, 110), c = randInt(50, 100); return { text: `سه زاویهٔ چهارضلعی ${a}° و ${b}° و ${c}°اند. زاویهٔ چهارم؟`, ans: 360 - a - b - c, unit: 'درجه' }; }
            if (kind === 'square') { const a = randInt(2, 9); return { text: `مساحت مربعی با ضلع ${a}؟ (و چند محور تقارن دارد؟)`, ans: a * a, unit: 'واحد مربع' }; }
            const a = randInt(2, 7);
            return { text: `حجم مکعبی با یال ${a}؟`, ans: a ** 3, unit: 'واحد مکعب' };
        }
        if (grade === 8) {
            const kind = pick(L === 1 ? ['pyth', 'circleC'] : L === 2 ? ['pyth', 'circleA', 'regular'] : ['pythLeg', 'regular', 'circleA']);
            if (kind === 'pyth') { const t = pick(PYTH); return { text: `وتر مثلث قائم‌الزاویه با ساق‌های ${t[0]} و ${t[1]}؟`, ans: t[2], unit: 'واحد' }; }
            if (kind === 'pythLeg') { const t = pick(PYTH); return { text: `وتر ${t[2]} و یک ساق ${t[0]}. ساق دیگر؟`, ans: t[1], unit: 'واحد' }; }
            if (kind === 'circleC') { const r = randInt(2, 9); return { text: `محیط دایره‌ای به شعاع ${r}؟ (π = ۳)`, ans: 6 * r, unit: 'واحد' }; }
            if (kind === 'circleA') { const r = randInt(2, 8); return { text: `مساحت دایره‌ای به شعاع ${r}؟ (π = ۳)`, ans: 3 * r * r, unit: 'واحد مربع' }; }
            const n = pick([3, 4, 5, 6, 8]);
            return { text: `هر زاویهٔ داخلی ${n}-ضلعی منتظم چند درجه است؟`, ans: (n - 2) * 180 / n, unit: 'درجه' };
        }
        const kind = pick(L === 1 ? ['similar', 'inscribed'] : L === 2 ? ['cone', 'inscribed', 'similar'] : ['sphere', 'cone', 'thales']);
        if (kind === 'similar') { const k = pick([2, 3, 4, 5]), s = randInt(3, 12); return { text: `ضریب تشابه دو مثلث ${k} است. ضلع متناظرِ ضلع ${s} در مثلث بزرگ؟`, ans: k * s, unit: 'واحد' }; }
        if (kind === 'inscribed') { const a = pick([40, 60, 80, 100, 120, 140]); return { text: `زاویهٔ مرکزی کمان ${a}° است. زاویهٔ محاطی همان کمان؟`, ans: a / 2, unit: 'درجه' }; }
        if (kind === 'cone') { const r = pick([1, 2, 3, 4]), h = pick([3, 6, 9, 12]); return { text: `حجم مخروط با شعاع قاعدهٔ ${r} و ارتفاع ${h}؟ (⅓πr²h، π = ۳)`, ans: r * r * h, unit: 'واحد مکعب' }; }
        if (kind === 'sphere') { const r = pick([1, 2, 3]); return { text: `حجم کره با شعاع ${r}؟ (۴πr³÷۳، π = ۳)`, ans: 4 * r ** 3, unit: 'واحد مکعب' }; }
        const ad = pick([2, 3, 4]);
        const k = randInt(1, 3);
        const ae = ad * k;
        const db = pick([2, 4, 6]);
        const ec = k * db; /* AD/DB = AE/EC → EC همیشه صحیح */
        return { text: `تالس: AD=${ad}، DB=${db}، AE=${ae}. EC چند است؟`, ans: ec, unit: 'واحد' };
    }

    /* ═══════════════ جوس: ذرات / شناور / لرزش / فلاش ═══════════════ */

    const HUES = ['#a78bfa', '#f472b6', '#38bdf8', '#fbbf24', '#4ade80'];

    /** انفجار ذره‌ای DOM — مختصات نسبت به stage */
    function burst(stage, xPct, yPct, opts = {}) {
        const n = opts.count || 14;
        const colors = opts.colors || HUES;
        for (let i = 0; i < n; i++) {
            const p = document.createElement('i');
            p.className = 'gg-particle';
            const ang = (Math.PI * 2 * i) / n + Math.random() * 0.6;
            const dist = (opts.dist || 70) * (0.55 + Math.random() * 0.75);
            p.style.left = `${xPct}%`;
            p.style.top = `${yPct}%`;
            p.style.background = pick(colors);
            p.style.setProperty('--dx', `${Math.cos(ang) * dist}px`);
            p.style.setProperty('--dy', `${Math.sin(ang) * dist}px`);
            p.style.setProperty('--dur', `${(opts.dur || 0.62) * (0.7 + Math.random() * 0.6)}s`);
            stage.appendChild(p);
            fxLater(() => p.remove(), 1300);
        }
    }

    /** عدد/متن شناور (+۱۵، کمبو…) */
    function floater(stage, xPct, yPct, text, cls = '') {
        const f = document.createElement('b');
        f.className = `gg-floater ${cls}`;
        f.textContent = text;
        f.style.left = `${xPct}%`;
    f.style.top = `${yPct}%`;
    stage.appendChild(f);
    fxLater(() => f.remove(), 1100);
}

function shake(stage, power = 1) {
    if (!stage) return;
    stage.classList.remove('gg-shake');
    void stage.offsetWidth;
    stage.style.setProperty('--gg-shake', `${power}`);
    stage.classList.add('gg-shake');
    fxLater(() => stage.classList.remove('gg-shake'), 420);
}

    function flash(stage, color = 'rgba(255,255,255,0.16)') {
        if (!stage) return;
        const f = document.createElement('i');
        f.className = 'gg-flash';
    f.style.background = color;
    stage.appendChild(f);
    fxLater(() => f.remove(), 360);
}

    function confetti(stage) {
        for (let i = 0; i < 46; i++) {
            const c = document.createElement('i');
            c.className = 'gg-confetti';
            c.style.left = `${randInt(2, 98)}%`;
            c.style.background = pick(HUES);
            c.style.setProperty('--cdur', `${(1.4 + Math.random() * 1.4).toFixed(2)}s`);
            c.style.setProperty('--cdelay', `${(Math.random() * 0.5).toFixed(2)}s`);
            c.style.setProperty('--crot', `${randInt(-540, 540)}deg`);
            stage.appendChild(c);
            fxLater(() => c.remove(), 3400);
        }
    }

    /* ═══════════════ HUD مشترک ═══════════════ */

    function hudTemplate() {
        return `
        <div class="gg-hud">
            <div class="gg-hud__cell gg-hud__cell--score"><span class="gg-hud__val" id="gk-score">۰</span><span class="gg-hud__lbl">امتیاز</span></div>
            <div class="gg-hud__cell"><span class="gg-hud__val" id="gk-level">۱</span><span class="gg-hud__lbl">مرحله</span></div>
            <div class="gg-hud__cell"><span class="gg-hud__val" id="gk-timer">—</span><span class="gg-hud__lbl">زمان</span></div>
            <div class="gg-hud__cell"><span class="gg-hud__val gg-hud__lives" id="gk-lives">❤️❤️❤️</span><span class="gg-hud__lbl">جان</span></div>
            <div class="gg-hud__cell gg-hud__cell--combo"><span class="gg-hud__val" id="gk-combo">×۱</span><span class="gg-hud__lbl">کمبو</span></div>
            <div class="gg-hud__cell gg-hud__cell--mute"><button type="button" class="gg-mute-btn" id="gk-mute" title="صدا">🔊</button></div>
        </div>
        <div class="gg-progress"><span class="gg-progress__fill" id="gk-progress-fill" style="width:100%"></span></div>`;
    }

    /** state مشترک بازی — همیشه نزد بازیِ فعال ردیابی می‌شود (تا closeGame بعدی) */
    function makeState(cfg = {}) {
        return track({
            score: 0, combo: 1, bestCombo: 1, lives: cfg.lives ?? 3,
            maxLives: cfg.lives ?? 3,
            level: 1,
            timeLeft: cfg.time ?? 60, timeTotal: cfg.time ?? 60,
            running: false, timerId: null, onTick: null,
            onOver: null, onScore: null,
            correctN: 0, wrongN: 0, total: 0,
            over: false, gone: false, timers: [],
        });
    }

    function updateHud(st) {
        const s = document.getElementById('gk-score');
        const t = document.getElementById('gk-timer');
        const l = document.getElementById('gk-lives');
        const c = document.getElementById('gk-combo');
        const lv = document.getElementById('gk-level');
        if (s) s.textContent = faNum(st.score);
        if (lv) lv.textContent = faNum(st.level);
        if (t) t.textContent = st.timeLeft >= 0 ? faNum(st.timeLeft) : '∞';
        if (l) l.textContent = st.lives > 0 ? '❤️'.repeat(st.lives) + '🖤'.repeat(Math.max(0, st.maxLives - st.lives)) : '—';
        if (c) {
            c.textContent = '×' + faNum(st.combo);
            c.classList.toggle('is-hot', st.combo >= 3);
            c.classList.toggle('is-fire', st.combo >= 5);
        }
    }

    function updateAccuracy(st) {
        const total = st.correctN + st.wrongN;
        return total ? Math.round(100 * st.correctN / total) : 0;
    }

    function startTimer(st, opts = {}) {
        clearInterval(st.timerId);
        st.running = !st.gone;
        if (st.timeLeft < 0 || st.gone) return; /* بی‌زمان */
        const useTenth = !!opts.precise;
        /* راند ۴۵: precise یعنی نوار هر ۰٫۱ ثانیه صاف پر می‌شود، ولی زمان هنوز هر ۱ ثانیه یکی کم می‌شود
           (قبلاً هر ۱۰۰ms یک ثانیه کم می‌شد ⇒ شمارش ۱۰ برابر سریع‌تر) */
        let sub = 0;
        const fill = () => {
            const el = document.getElementById('gk-progress-fill');
            if (!el || !(st.timeTotal > 0)) return;
            const left = Math.max(0, Math.min(st.timeTotal, st.timeLeft - (useTenth ? (sub % 10) / 10 : 0)));
            el.style.width = `${(left / st.timeTotal) * 100}%`;
        };
        st.timerId = setInterval(() => {
            if (!st.running || st.over) return;
            if (useTenth && ++sub % 10 !== 0) { fill(); return; }
            st.timeLeft = Math.min(st.timeLeft, st.timeTotal) - 1;
            fill();
            updateHud(st);
            if (st.timeLeft <= 5 && st.timeLeft > 0) sfx.tick();
            if (st.timeLeft <= 0) {
                stopTimer(st);
                if (st.onOver && !st.over) st.onOver('time');
            }
        }, useTenth ? 100 : 1000);
    }

    /** توقف تایمر + پاک‌کردن همهٔ timeout/intervalهای ردیابی‌شده — در پایان بازی و هنگام خروج از صفحه */
    function stopTimer(st) {
        if (!st) return;
        st.running = false;
        clearInterval(st.timerId);
        st.timerId = null;
        if (Array.isArray(st.timers)) {
            st.timers.forEach((id) => { clearTimeout(id); clearInterval(id); });
            st.timers.length = 0;
        }
    }

    /** setTimeout ردیابی‌شده روی state: بعد از پایان بازی (st.over) یا خروج از صفحه (st.gone) هرگز اجرا نمی‌شود */
    function later(st, fn, ms) {
        if (!st || st.over || st.gone || !Array.isArray(st.timers)) return 0;
        const id = setTimeout(() => {
            const i = st.timers.indexOf(id);
            if (i >= 0) st.timers.splice(i, 1);
            if (st.over || st.gone) return;
            fn();
        }, ms);
        st.timers.push(id);
        return id;
    }
    /** لغو یک later/every ردیابی‌شده */
    function cancelLater(st, id) {
        if (!id) return;
        clearTimeout(id);
        clearInterval(id);
        if (st && Array.isArray(st.timers)) {
            const i = st.timers.indexOf(id);
            if (i >= 0) st.timers.splice(i, 1);
        }
    }
    /** setInterval ردیابی‌شده روی state: با stopTimer/پایان بازی/خروج از صفحه قطع می‌شود */
    function every(st, fn, ms) {
        if (!st || st.over || st.gone || !Array.isArray(st.timers)) return 0;
        const id = setInterval(() => {
            if (st.over || st.gone) { cancelLater(st, id); return; }
            fn();
        }, ms);
        st.timers.push(id);
        return id;
    }

    /** پاسخ درست/غلط مشترک + جوس */
    function onAnswer(st, ok, stage, opts = {}) {
        if (!st || st.over || st.gone) return false; /* راند ۴۵: بعد از پایان/خروج، هیچ امتیاز و جان‌گیری */
        if (ok) {
            st.correctN += 1;
            const pts = 10 * st.combo + (opts.bonus || 0);
            st.score += pts;
            st.combo = Math.min(9, st.combo + 1);
            st.bestCombo = Math.max(st.bestCombo, st.combo);
            sfx.correct();
            if (stage) {
                floater(stage, opts.x ?? 50, opts.y ?? 40, `+${faNum(pts)}`, 'gg-floater--good');
                burst(stage, opts.x ?? 50, opts.y ?? 40, { count: 10 + st.combo * 2, dist: 60 + st.combo * 8 });
            }
            if (st.combo === 5 || st.combo === 9) { sfx.power(); if (stage) flash(stage, 'rgba(250, 204, 21, 0.18)'); }
            st.onScore && st.onScore(st);
        } else {
            st.wrongN += 1;
            st.combo = 1;
            st.lives -= 1;
            sfx.wrong();
            if (stage) {
                shake(stage, 1);
                flash(stage, 'rgba(239, 68, 68, 0.16)');
                floater(stage, opts.x ?? 50, opts.y ?? 40, opts.hint || 'اشتباه بود!', 'gg-floater--bad');
            }
        }
        updateHud(st);
        if (st.lives <= 0 && st.onOver && !st.over) { stopTimer(st); st.onOver('lives'); }
        return ok;
    }

    /* ═══════════════ پایان بازی + XP ═══════════════ */

    function bestKey(id) { return `mg_best_${id}`; }
    function bestOf(id) { return Number(localStorage.getItem(bestKey(id)) || 0); }

    function gameOver(game, st, box, extra = {}) {
        /* راند ۴۵: فقط یک‌بار برای هر بازی — XP و مأموریت روزانه دو بار ثبت نمی‌شوند */
        if (!game || !st || st.over || st.gone) return false;
        st.over = true;
        stopTimer(st);
        const best = bestOf(game.id);
        const isRecord = st.score > best;
        if (isRecord) { try { localStorage.setItem(bestKey(game.id), String(st.score)); } catch (_) {} }
        if (isRecord) sfx.win(); else sfx.lose();
        /* راند ۳۳: مأموریت روزانه — هر بازیِ تمام‌شده یک قدم جلو */
        try { bumpDailyQuest(); } catch (_) {}
        try {
            if (typeof logActivity === 'function') {
                logActivity({
                    type: 'game',
                    title: `🎮 ${game.title} — ${faNum(st.score)} امتیاز`,
                    detail: `مرحلهٔ ${faNum(st.level)} · دقت ${faNum(updateAccuracy(st))}٪ · بهترین کمبو ×${faNum(st.bestCombo)} ${extra.detail || ''}`,
                    meta: { score: Math.min(10, Math.max(2, Math.round(st.score / 10))), game: game.id },
                });
            }
        } catch (_) { /* XP best-effort */ }

        const el = box.querySelector('.gg-stage') || box;
        const acc = updateAccuracy(st);
        const over = document.createElement('div');
        over.className = 'gg-over';
        over.innerHTML = `
            <div class="gg-over__card">
                <div class="gg-over__halo" aria-hidden="true"></div>
                <div class="gg-over__trophy">${isRecord ? '🏆' : '🎮'}</div>
                <h3>${isRecord ? 'رکورد جدید! 🎉' : 'پایان بازی'}</h3>
                <div class="gg-over__score">${faNum(st.score)}</div>
                <div class="gg-over__grid">
                    <div class="gg-over__cell"><b>${faNum(st.level)}</b><span>مرحله</span></div>
                    <div class="gg-over__cell"><b>${faNum(acc)}٪</b><span>دقت</span></div>
                    <div class="gg-over__cell"><b>${faNum(st.correctN)}</b><span>درست</span></div>
                    <div class="gg-over__cell"><b>×${faNum(st.bestCombo)}</b><span>بهترین کمبو</span></div>
                </div>
                <p class="gg-over__meta">رکورد: ${faNum(Math.max(best, st.score))}</p>
                ${isRecord ? '<p class="gg-over__xp">✨ امتیاز این بازی به XP واقعی حساب تو اضافه شد</p>' : ''}
                <div class="gg-over__btns">
                    <button type="button" class="gg-btn gg-btn--primary" data-gk-again>🔄 دوباره</button>
                    <button type="button" class="gg-btn" data-gk-back>بازگشت به بازی‌ها</button>
                </div>
            </div>`;
        el.appendChild(over);
        if (isRecord) confetti(el.querySelector('.gg-over') || el);
        over.querySelector('[data-gk-again]').addEventListener('click', () => { sfx.click(); over.remove(); openGame(game.id, true); });
        over.querySelector('[data-gk-back]').addEventListener('click', () => { sfx.click(); over.remove(); renderHub(); });
    }

    /** قالب مشترک صفحهٔ بازی: HUD + استیج */
    function stageTemplate(cls, innerHtml = '', noteText = '') {
        return `
        ${hudTemplate()}
        <div class="gg-stage gg-stage--${cls}">
            ${innerHtml}
            ${noteText ? `<div class="gg-note">${noteText}</div>` : ''}
        </div>`;
    }

    function bindMuteBtn() {
        const b = document.getElementById('gk-mute');
        if (!b) return;
        b.textContent = sfx.isMuted() ? '🔇' : '🔊';
        b.onclick = () => { const m = sfx.toggleMute(); b.textContent = m ? '🔇' : '🔊'; };
    }

    function bindHud(st) {
        bindMuteBtn();
        if (st) updateHud(st);
    }

    /* ═══════════════ هاب ═══════════════ */

    /* راند ۳۳: آیا بازی برای پایهٔ کاربر مناسب است؟ (بدون grades یعنی همهٔ پایه‌ها) */
    function fitsGrade(g, grade) {
        return !g || !Array.isArray(g.grades) || !g.grades.length || g.grades.includes(grade);
    }

    /* راند ۳۳: مأموریت روزانهٔ بازی — ۳ بازی در روز، پیشرفت در localStorage */
    function dailyQuest() {
        const KEY = 'gh_daily_quest';
        const today = new Date().toISOString().slice(0, 10);
        let q = null;
        try { q = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) { q = null; }
        if (!q || q.day !== today) {
            q = { day: today, played: 0, done: false, claimed: false };
            try { localStorage.setItem(KEY, JSON.stringify(q)); } catch (_) {}
        }
        return q;
    }
    function bumpDailyQuest() {
        const q = dailyQuest();
        if (q.claimed) return q;
        q.played += 1;
        if (q.played >= 3) q.done = true;
        try { localStorage.setItem('gh_daily_quest', JSON.stringify(q)); } catch (_) {}
        return q;
    }
    function claimDailyQuest() {
        const q = dailyQuest();
        if (!q.done || q.claimed) return q;
        q.claimed = true;
        try { localStorage.setItem('gh_daily_quest', JSON.stringify(q)); } catch (_) {}
        try {
            if (typeof logActivity === 'function') {
                logActivity({
                    type: 'game',
                    title: '🎁 پاداش مأموریت روزانهٔ بازی',
                    detail: '۳ بازی امروز — پاداش XP دریافت شد',
                    meta: { score: 8, game: 'daily-quest' },
                });
            }
        } catch (_) {}
        return q;
    }

    /* راند ۳۳: پیشنهاد روز — بازی پیشنهادیِ امروز بر اساس تاریخ (پایدار در طول روز) */
    function dailyPick(visible) {
        if (!visible.length) return null;
        const day = Math.floor(Date.now() / 86400000);
        return visible[day % visible.length];
    }

    /* ═════════ راند ۳۶: اتصال بازی‌ها به مهارت‌های ضعیف کاربر ═════════
       مهارت ضعیف (از موتور مرور هوشمند) → بازی‌های همان مهارت → پیشنهاد هدفمند */
    const SKILL_GAMES = {
        fractions: ['fraction', 'chef'],
        negative: ['numline'],
        arithmetic: ['blitz', 'runner', 'hero'],
        algebra: ['target', 'shooter'],
        geometry: ['geo', 'tower'],
        pattern: ['simon', 'lines', 'train'],
        percent: ['fraction', 'blitz'],
    };
    const SKILL_LABELS = {
        fractions: 'کسرها', negative: 'عددهای منفی', arithmetic: 'محاسبهٔ ذهنی',
        algebra: 'جبر و معادله', geometry: 'هندسه', pattern: 'الگوها', percent: 'نسبت و درصد',
    };
    const _SKILL_RULES = [
        [/کسر/, 'fractions'],
        [/صحیح|منفی/, 'negative'],
        [/جبر|معادله|عبارت|اتحاد|تجزیه|تابع|توان/, 'algebra'],
        [/هندسه|مثلث|چندضلعی|تشابه|دایره|زاویه|حجم|مساحت|محیط|تقارن|استدلال|هندسی/, 'geometry'],
        [/الگو|دنباله/, 'pattern'],
        [/نسبت|تناسب|درصد/, 'percent'],
        [/عدد|شمارنده|اول|حساب|آمار|احتمال/, 'arithmetic'],
    ];
    function skillFromTitle(title) {
        const t = String(title || '');
        for (const [re, skill] of _SKILL_RULES) if (re.test(t)) return skill;
        return null;
    }

    let _weakSuggestCache = null;
    async function computeWeakSuggestion(grade) {
        const uid = typeof getQuizUserId === 'function' ? getQuizUserId() : null;
        if (!uid) return null;
        try {
            const [planRes, currRes] = await Promise.all([
                fetch('/api/review/plan?user_id=' + uid, { cache: 'no-store' }).then((r) => r.json()).catch(() => null),
                fetch('/api/learn/curriculum?grade=' + grade, { cache: 'force-cache' }).then((r) => r.json()).catch(() => null),
            ]);
            if (!planRes || planRes.available === false) return null;
            const weak = (planRes.weakSkills || []).slice(0, 6);
            if (!weak.length) return null;
            /* lessonId (g7-u3-l2) → شناسهٔ یونیت (g7-u3) → عنوان یونیت → مهارت */
            const units = (currRes && currRes.units) || [];
            const unitTitle = {};
            units.forEach((u) => { unitTitle[u.id] = u.title || ''; });
            const skills = {};
            for (const w of weak) {
                const unitId = String(w.lessonId || '').split('-').slice(0, 2).join('-');
                const title = unitTitle[unitId] || '';
                const skill = skillFromTitle(title) || skillFromTitle(w.lessonId);
                if (skill) skills[skill] = Math.max(skills[skill] || 0, w.mastery || 0);
            }
            const ranked = Object.entries(skills).sort((a, b) => a[1] - b[1]);
            if (!ranked.length) return null;
            return ranked.slice(0, 2).map(([skill]) => ({
                skill,
                label: SKILL_LABELS[skill] || skill,
                gameIds: (SKILL_GAMES[skill] || []).filter((gid) => games.some((g) => g.id === gid && fitsGrade(g, grade) && !g.sampadOnly)),
            })).filter((s) => s.gameIds.length);
        } catch (_) { return null; }
    }

    function weakSuggestHtml(suggestions) {
        if (!suggestions || !suggestions.length) return '';
        return suggestions.map((s, i) => {
            const g = games.find((x) => x.id === s.gameIds[0]);
            if (!g) return '';
            return `
            <button type="button" class="gh-weak" data-game="${g.id}" style="--gh:${g.hue || '#6d5ef0'}">
                <span class="gh-weak__label">🎯 تمرین ضعف: ${esc(s.label)}</span>
                <span class="gh-weak__body">
                    <span class="gh-weak__art">${g.art || g.emoji}</span>
                    <span class="gh-weak__copy">
                        <b>${esc(g.title)}</b>
                        <small>چون در «${esc(s.label)}» هنوز جام نشده‌ای، این بازی دقیقاً همان‌جا سریعت می‌کند</small>
                    </span>
                </span>
            </button>`;
        }).join('');
    }

    let hubFilter = 'mine'; /* 'all' | 'mine' */

    function renderHub() {
        const root = document.getElementById('games-hub-root');
        if (!root) return;
        closeGame();

        /* راند ۲۴: بازی‌های sampadOnly فقط برای دانش‌آموز سمپاد */
        const sampad = isSampadUser();
        const grade = currentUserGrade();
        const allowed = games.filter((g) => !g.sampadOnly || sampad);

        /* راند ۳۳: فیلتر پایه + بخش سمپاد جدا + پیشنهاد روز */
        const mine = allowed.filter((g) => fitsGrade(g, grade));
        const visible = hubFilter === 'all' ? allowed : mine;
        const normal = visible.filter((g) => !g.sampadOnly);
        const sampadGames = sampad ? visible.filter((g) => g.sampadOnly) : [];

        const q = dailyQuest();
        const pick = dailyPick(mine.filter((g) => !g.sampadOnly)) || mine[0];
        const gradeFa = faNum(grade);
        const qProgress = Math.min(3, q.played);

        root.innerHTML = `
        <div class="gh-hero">
            <div class="gh-hero__gridbg" aria-hidden="true"></div>
            <div class="gh-hero__badges">
                <span class="gh-hero__badge gh-hero__badge--a">🎮 ${faNum(visible.length)} بازی برای تو</span>
                <span class="gh-hero__badge gh-hero__badge--b">✨ XP واقعی</span>
                <span class="gh-hero__badge gh-hero__badge--c">🧠 پایهٔ ${gradeFa}${sampad ? ' · 🏅 مسیر سمپاد' : ''}</span>
            </div>
            <h2>بازی کن و سریع شو ⚡</h2>
            <p>بازی‌های سریع، رقابتی و تکرارشدنی — هر دور چند دقیقه؛ رکوردت را بشکن، سریع‌تر شو و XP بگیر!</p>
            <div class="gh-filters" role="group" aria-label="فیلتر بازی‌ها بر اساس پایه">
                <button type="button" class="gh-filter${hubFilter === 'mine' ? ' is-on' : ''}" data-filter="mine" aria-pressed="${hubFilter === 'mine'}">🎯 مخصوص پایهٔ ${gradeFa} (${faNum(mine.length)})</button>
                <button type="button" class="gh-filter${hubFilter === 'all' ? ' is-on' : ''}" data-filter="all" aria-pressed="${hubFilter === 'all'}">🗂️ همهٔ بازی‌ها (${faNum(allowed.length)})</button>
            </div>
            <p class="gh-filter-note" role="status">${hubFilter === 'all'
                ? (allowed.length === mine.length
                    ? `همهٔ ${faNum(allowed.length)} بازی برای پایهٔ ${gradeFa} مناسب‌اند؛ برای همین فهرست عوض نمی‌شود.`
                    : `الان همهٔ ${faNum(allowed.length)} بازی همهٔ پایه‌ها را می‌بینی.`)
                : `الان فقط ${faNum(mine.length)} بازی مخصوص پایهٔ ${gradeFa} را می‌بینی.`}</p>
        </div>
        <div class="gh-side">
            <div class="gh-quest">
                <div class="gh-quest__head">
                    <span class="gh-quest__icon">🎯</span>
                    <b>مأموریت امروز</b>
                </div>
                <p>${q.claimed ? 'امروز مأموریت را کامل کردی — آفرین! 🎉' : `۳ بازی امروز بازی کن و پاداش XP بگیر (${faNum(qProgress)} از ۳)`}</p>
                <div class="gh-quest__bar"><i style="width:${faNum(Math.round(qProgress / 3 * 100))}%"></i></div>
                ${q.done && !q.claimed ? '<button type="button" class="gh-quest__claim" id="gh-quest-claim">🎁 دریافت پاداش</button>' : ''}
            </div>
            ${pick ? `
            <button type="button" class="gh-pick" data-game="${pick.id}" title="بازی پیشنهادی امروز">
                <span class="gh-pick__label">⭐ پیشنهاد امروز</span>
                <span class="gh-pick__body">
                    <span class="gh-pick__art">${pick.art || pick.emoji}</span>
                    <span class="gh-pick__copy">
                        <b>${esc(pick.title)}</b>
                        <small>${esc(pick.desc || '')}</small>
                    </span>
                    <span class="gh-pick__go">بازی کن ▸</span>
                </span>
            </button>` : ''}
            <div id="gh-weak-slot"></div>
        </div>
        <div class="gh-grid">
            ${normal.map((g, i) => ghCard(g, i)).join('')}
        </div>
        ${sampadGames.length ? `
        <div class="gh-sampad-head">🏅 بازی‌های ویژهٔ سمپاد</div>
        <div class="gh-grid gh-grid--sampad">
            ${sampadGames.map((g, i) => ghCard(g, i)).join('')}
        </div>` : ''}`;

        root.querySelectorAll('[data-game]').forEach((btn) => {
            btn.addEventListener('click', () => { sfx.click(); openGame(btn.dataset.game); });
        });
        root.querySelectorAll('[data-filter]').forEach((btn) => {
            btn.addEventListener('click', () => { sfx.click(); hubFilter = btn.dataset.filter; renderHub(); });
        });
        const claimBtn = root.querySelector('#gh-quest-claim');
        if (claimBtn) claimBtn.addEventListener('click', () => { claimDailyQuest(); sfx.win?.(); renderHub(); });

        /* راند ۳۶: پیشنهاد ضعف‌محور — غیرهمگام، بعد از رندر اصلی تزریق می‌شود */
        (async () => {
            const host = document.getElementById('gh-weak-slot');
            if (!host) return;
            if (!_weakSuggestCache) _weakSuggestCache = await computeWeakSuggestion(grade);
            const html = weakSuggestHtml(_weakSuggestCache);
            if (!html) return;
            host.innerHTML = html;
            host.querySelectorAll('[data-game]').forEach((btn) => {
                btn.addEventListener('click', () => { sfx.click(); openGame(btn.dataset.game); });
            });
            /* راند ۳۹: مربی هوشمند بازی — روایت شخصی‌سازی‌شدهٔ پیشنهاد */
            if (window.AIEverywhere) {
                const coach = document.createElement('div');
                coach.className = 'gh-ai-coach';
                host.appendChild(coach);
                try {
                    const planRes = await fetch('/api/review/plan?user_id=' + (typeof getQuizUserId === 'function' ? getQuizUserId() : ''), { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
                    window.AIEverywhere.mountGameCoach(coach, 'suggest', {
                        weak_skills: (_weakSuggestCache || []).map((s) => s.label),
                        games: (_weakSuggestCache || []).flatMap((s) => s.gameIds)
                            .map((gid) => (games.find((x) => x.id === gid) || {}).title).filter(Boolean),
                        weak_titles: ((planRes && planRes.weakSkills) || []).slice(0, 4).map((w) => w.lessonId || ''),
                    });
                } catch (_) { /* بی‌صدا — مربی اختیاری است */ }
            }
        })();
    }

    /* راند ۳۳: کارت بازی — با چیپ پایه‌ها، برچسب رکورد و بج سمپاد */
    function ghCard(g, i) {
        const gradeChips = (Array.isArray(g.grades) && g.grades.length && g.grades.length < 3)
            ? `<span class="gh-card__grades">${g.grades.map((x) => `پایهٔ ${faNum(x)}`).join(' · ')}</span>` : '';
        return `
        <button type="button" class="gh-card gh-card--${g.id}" style="--gh:${g.hue || '#6d5ef0'};--ghd:${i * 0.05}s" data-game="${g.id}">
            <span class="gh-card__glow" aria-hidden="true"></span>
            <span class="gh-card__art" aria-hidden="true">${g.art || g.emoji}</span>
            ${g.sampadOnly ? '<span class="gh-card__sampad" title="ویژهٔ سمپاد">🏅</span>' : ''}
            <span class="gh-card__head">
                <span class="gh-card__emoji">${g.emoji}</span>
                <span class="gh-card__title">${esc(g.title)}</span>
            </span>
            <span class="gh-card__desc">${esc(g.desc)}</span>
            <span class="gh-card__foot">
                <span class="gh-card__tag">${esc(g.tag || 'سرعتی')}</span>
                ${gradeChips}
                <span class="gh-card__best">🏆 ${faNum(bestOf(g.id))}</span>
            </span>
        </button>`;
    }

    function openGame(id, again = false) {
        const game = games.find((g) => g.id === id);
        const root = document.getElementById('games-hub-root');
        if (!game || !root) return;
        closeGame();

        root.innerHTML = `
        <div class="gh-game" style="--gh:${game.hue || '#6d5ef0'}">
            <div class="gh-game__bar">
                <button type="button" class="gh-game__back" id="gh-game-back">→ بازگشت</button>
                <div class="gh-game__title">${game.emoji} ${esc(game.title)}</div>
                <div class="gh-game__best">🏆 رکورد: <b>${faNum(bestOf(game.id))}</b></div>
            </div>
            <div class="gh-game__body" id="gh-game-body"></div>
        </div>`;
        root.querySelector('#gh-game-back').addEventListener('click', () => { sfx.click(); renderHub(); });

        activeGame = game;
        activeBox = root.querySelector('#gh-game-body');
        activeStates = [];
        collecting = activeStates; /* از این‌جا تا closeGame بعدی هر makeState/track ثبت می‌شود */
        try { activeUnmount = game.mount(activeBox, again) || null; }
        catch (err) {
            /* خطای mount بازی را به هاب نمی‌اندازد — پیام قابل‌فهم + بازگشت */
            collecting = null;
            activeStates.forEach((s) => { s.gone = true; });
            activeStates = [];
            try { console.error('[GamesHub] mount failed:', id, err); } catch (_) {}
            if (activeBox) activeBox.innerHTML = '<div class="gg-note" style="padding:18px">⚠️ این بازی الان بالا نیامد — دوباره امتحان کن.</div>';
        }
        if (activeUnmount && typeof activeUnmount !== 'function') activeUnmount = null;
        window.__activeGameUnmount = () => { if (activeUnmount) closeGame(); };
    }

    window.GamesHub = {
        register(game) { if (game && game.id && !games.some((g) => g.id === game.id)) games.push(game); },
        init() {
            if (!document.getElementById('games-hub-root')) return;
            /* راند ۳۶: لود تنبل بسته‌های بازی — فقط هنگام باز شدن هاب دانلود می‌شوند
               (به‌جای لود در شروع برنامه) ⇒ شروع اپ سریع‌تر؛ بدون حذف هیچ بازی */
            lazyLoadPacks().then(() => renderHub());
        },
        _internal: {
            faNum, faFixed, randInt, pick, shuffle, gcd, esc,
            num, fr, valOf,
            difficulty, currentUserGrade, isSampadUser,
            makeArith, makeAlgebra, makeFraction, makeNegative, makeGeometry, mcqOptions, makeMcq,
            makeQuestion, makeWordProblem, makeGradeGeometry, SAMPAD_GENS, GEN_MAP,
            later, cancelLater, every, setQuestion, answerOptions, buildOptions, ansText, isAns, closeGame, track,
            hudTemplate, stageTemplate, makeState, updateHud, updateAccuracy, startTimer, stopTimer, onAnswer,
            burst, floater, shake, flash, confetti,
            sfx, bindMuteBtn, bindHud, gameOver, bestOf, bestKey,
            states: () => activeStates.slice(), /* فقط برای تست خودکار: stateهای بازیِ فعال */
        },
    };
    window.initGamesHub = () => window.GamesHub.init();

    /* ═══ راند ۳۶: لود تنبل بسته‌های بازی ═══ */
    const PACK_SRC = [
        '/assets/js/games_pack1.js',
        '/assets/js/games_pack2.js',
        '/assets/js/games_pack3.js',
        '/assets/js/games_pack4.js',
        '/assets/js/games_pack5.js',
    ];
    let _packsPromise = null;
    function lazyLoadPacks() {
        if (_packsPromise) return _packsPromise;
        const missing = PACK_SRC.filter((src) => !document.querySelector(`script[data-gpack="${src}"]`));
        if (!missing.length) return Promise.resolve();
        _packsPromise = Promise.all(missing.map((src) => new Promise((resolve) => {
            const s = document.createElement('script');
            s.src = src;
            s.defer = true;
            s.dataset.gpack = src;
            s.onload = () => resolve();
            s.onerror = () => resolve(); /* یک بسته نشت کند، بقیه سالم می‌مانند */
            document.head.appendChild(s);
        })));
        return _packsPromise;
    }
})();
