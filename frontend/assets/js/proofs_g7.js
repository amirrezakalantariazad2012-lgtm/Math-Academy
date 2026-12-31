/**
 * proofs_g7.js — اثبات‌های تعاملی اختصاصی پایهٔ هفتم (ریاضی هفتم چاپ ۱۴۰۴)
 * راند ۷ — پلاگین برای پنل «اثبات‌ها»؛ از طریق window.ProofsExtra بارگذاری می‌شود.
 *
 * فصل‌ها (طبق فهرست رسمی کتاب): ۱ راهبردهای حل مسئله، ۲ عددهای صحیح، ۳ جبر و معادله،
 * ۴ هندسه و استدلال، ۵ شمارنده‌ها و اعداد اول، ۶ سطح و حجم، ۷ توان و جذر،
 * ۸ بردار و مختصات، ۹ آمار و احتمال
 */

(function () {
    'use strict';

    window.ProofsExtra = window.ProofsExtra || { topics: [], renderers: {} };
    const R = window.ProofsExtra;

    /* ================================================================
     *  ابزارهای مشترک (فقط داخل همین فایل — هر renderer خودکفا از آن‌ها استفاده می‌کند)
     * ================================================================ */

    const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

    // تبدیل عدد به رقم‌های فارسی (برای بوم canvas و متن رابط کاربری)
    function fa(n) {
        return String(n)
            .replace(/[0-9]/g, d => FA_DIGITS[+d])
            .replace(/\./g, '٫')
            .replace(/-/g, '−');
    }

    // ایزوله‌سازی LTR برای برچسب‌های بوم — fillText هم الگوریتم bidi دارد و
    // بدون LRM، عبارت‌هایی مثل «۱۸۰°» یا «۳ × ۲ = ۶» وارونه رندر می‌شوند.
    const LRM = '\u200E';
    function ltr(s) { return LRM + String(s) + LRM; }

    // رندر فرمول‌های $…$ و $$…$$ با KaTeX (اگر موجب بود)
    function tex(el) {
        if (!el || typeof renderMathInElement !== 'function') return;
        try {
            renderMathInElement(el, {
                delimiters: [
                    { left: '$$', right: '$$', display: true },
                    { left: '$', right: '$', display: false },
                ],
                throwOnError: false,
                output: 'html',
            });
        } catch (e) { /* بی‌خیال — فرمول خام می‌ماند */ }
    }

    function cw(c) { return c._cssW || c.width; }
    function ch(c) { return c._cssH || c.height; }

    // اندازه‌دهی محلی بوم با پشتیبانی HiDPI (devicePixelRatio)
    function fit(canvas, baseW, baseH) {
        const parent = canvas.parentElement;
        const availW = Math.max(280, ((parent && parent.clientWidth) ? parent.clientWidth : baseW) - 20);
        const w = Math.min(baseW, availW);
        const h = Math.round(w * baseH / baseW);
        const dpr = Math.min(window.devicePixelRatio || 1, 3);
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = w + 'px';
        canvas.style.height = h + 'px';
        canvas._cssW = w;
        canvas._cssH = h;
        const ctx = canvas.getContext('2d');
        if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        return { scale: w / baseW, w, h, dpr };
    }

    // اسکلت مشترک HTML برای همهٔ ماژول‌ها (کلاس‌های آمادهٔ proofs.css)
    function shell(cfg) {
        const pfx = cfg.pfx;
        const options = (cfg.stepOptions || [])
            .map(o => '<option value="' + o[0] + '">' + o[1] + '</option>').join('');
        const intro = (cfg.intro || []).map(p => '<p>' + p + '</p>').join('');
        const summary = (cfg.summary || []).map(p => '<p>' + p + '</p>').join('');
        return '' +
            '<div class="proof-detail-container">' +
                '<div class="proof-header-detail">' +
                    '<h1>' + cfg.icon + ' ' + cfg.title + '</h1>' +
                    '<p>' + cfg.subtitle + '</p>' +
                '</div>' +
                '<div class="proof-section">' +
                    '<h2>📖 معرفی موضوع</h2>' + intro +
                '</div>' +
                '<div class="proof-visual" id="' + pfx + 'Visual">' +
                    '<canvas id="' + pfx + 'Canvas"></canvas>' +
                '</div>' +
                '<div id="' + pfx + 'Narration" class="pyth-narration">' +
                    '<div class="pyth-narration__head">' +
                        '<span class="pyth-narration__badge">توضیح مرحله</span>' +
                        '<span id="' + pfx + 'StepLabel" class="pyth-narration__method"></span>' +
                    '</div>' +
                    '<div class="pyth-progress-wrap" aria-hidden="true">' +
                        '<div id="' + pfx + 'Progress" class="pyth-progress-bar"></div>' +
                    '</div>' +
                    '<p id="' + pfx + 'StepTitle" class="pyth-step-title"></p>' +
                    '<div id="' + pfx + 'Body" class="pyth-narration__body"></div>' +
                '</div>' +
                '<div class="proof-section">' +
                    '<h2>🎮 کنترل تعاملی</h2>' +
                    '<div class="proof-controls" style="flex-wrap:wrap; gap:12px;">' +
                        '<label>مرحله:</label>' +
                        '<select id="' + pfx + 'Step" style="min-width:260px;">' + options + '</select>' +
                        (cfg.extraControls || '') +
                    '</div>' +
                    '<div class="proof-controls" style="flex-wrap:wrap; gap:10px; margin-top:10px;">' +
                        '<button type="button" id="' + pfx + 'Prev" class="proof-action-btn">⏮️ قبلی</button>' +
                        '<button type="button" id="' + pfx + 'Next" class="proof-action-btn">⏭️ بعدی</button>' +
                        '<button type="button" id="' + pfx + 'Reset" class="proof-action-btn" style="background:rgba(255,255,255,0.15);">🔄 بازنشانی</button>' +
                    '</div>' +
                '</div>' +
                '<div class="proof-section proof-symbols">' +
                    '<div id="' + pfx + 'Formula" class="formula-box"></div>' +
                '</div>' +
                '<div class="proof-section">' +
                    '<h2>🎯 جمع‌بندی</h2>' + summary +
                '</div>' +
                '<div class="proof-nav-buttons">' +
                    '<button class="proof-back-btn" onclick="document.getElementById(\'proofs-back\').click()">⬅️ بازگشت به فهرست</button>' +
                '</div>' +
            '</div>';
    }

    // پرکردن باکس روایت مرحله + نوار پیشرفت + فرمول
    function narrate(pfx, idx, STEPS, STEP_META) {
        const key = STEPS[idx];
        const meta = STEP_META[key] || {};
        const titleEl = document.getElementById(pfx + 'StepTitle');
        const labelEl = document.getElementById(pfx + 'StepLabel');
        const bodyEl = document.getElementById(pfx + 'Body');
        const progEl = document.getElementById(pfx + 'Progress');
        const formulaEl = document.getElementById(pfx + 'Formula');
        const sel = document.getElementById(pfx + 'Step');

        if (titleEl) titleEl.textContent = meta.title || '';
        if (labelEl) labelEl.textContent = 'مرحلهٔ ' + fa(idx + 1) + ' از ' + fa(STEPS.length);
        if (formulaEl) {
            formulaEl.innerHTML = (typeof meta.formula === 'function') ? meta.formula() : (meta.formula || '');
            tex(formulaEl);
        }
        if (bodyEl) {
            const lines = (typeof meta.lines === 'function') ? meta.lines() : (meta.lines || []);
            bodyEl.innerHTML = lines.map(function (l) {
                let cls = 'pyth-narration__line';
                if (l.strong) cls += ' pyth-narration__line--strong';
                if (l.accent) cls += ' pyth-narration__line--accent';
                return '<p class="' + cls + '">' + l.text + '</p>';
            }).join('');
            tex(bodyEl);
        }
        if (progEl) progEl.style.width = (((idx + 1) / STEPS.length) * 100) + '%';
        if (sel) sel.value = key;
    }

    // سیم‌کشی دکمه‌های ⏮️ ⏭️ 🔄 و انتخاب مرحله + بازترسیم در تغییر اندازهٔ پنجره
    function wireControls(pfx, api) {
        const prev = document.getElementById(pfx + 'Prev');
        const next = document.getElementById(pfx + 'Next');
        const reset = document.getElementById(pfx + 'Reset');
        const sel = document.getElementById(pfx + 'Step');
        if (prev) prev.addEventListener('click', () => api.move(-1));
        if (next) next.addEventListener('click', () => api.move(1));
        if (reset) reset.addEventListener('click', () => api.reset());
        if (sel) sel.addEventListener('change', e => api.pick(e.target.value));
        let rTimer = null;
        function onResize() {
            const c = document.getElementById(pfx + 'Canvas');
            if (!c || !document.body.contains(c)) {
                window.removeEventListener('resize', onResize);
                return;
            }
            clearTimeout(rTimer);
            rTimer = setTimeout(() => {
                if (typeof api.move === 'function') api.move(0);
            }, 90);
        }
        window.addEventListener('resize', onResize);
    }

    /* ---- کمکی‌های ترسیم ---- */
    function seg(ctx, x1, y1, x2, y2, color, lw, dash) {
        ctx.save();
        if (dash) ctx.setLineDash(dash);
        ctx.strokeStyle = color || '#cbd5e1';
        ctx.lineWidth = lw || 2;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        ctx.restore();
    }

    function dot(ctx, x, y, r, fill, stroke) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, 2 * Math.PI);
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
    }

    function lbl(ctx, text, x, y, opts) {
        opts = opts || {};
        ctx.save();
        ctx.fillStyle = opts.color || '#dbeafe';
        ctx.font = (opts.bold ? 'bold ' : '') + (opts.size || 15) + 'px Vazirmatn, Tahoma, sans-serif';
        ctx.textAlign = opts.align || 'center';
        ctx.textBaseline = opts.baseline || 'middle';
        ctx.fillText(text, x, y);
        ctx.restore();
    }

    function poly(ctx, pts, fill, stroke, lw) {
        ctx.save();
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 2; ctx.stroke(); }
        ctx.restore();
    }

    // فلش جهت‌دار (برای محورها و بردارها)
    function arrow(ctx, x1, y1, x2, y2, color, lw) {
        const head = 9, a = Math.atan2(y2 - y1, x2 - x1);
        seg(ctx, x1, y1, x2, y2, color, lw || 2.4);
        ctx.save();
        ctx.fillStyle = color || '#cbd5e1';
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - head * Math.cos(a - 0.42), y2 - head * Math.sin(a - 0.42));
        ctx.lineTo(x2 - head * Math.cos(a + 0.42), y2 - head * Math.sin(a + 0.42));
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }

    /* ================================================================
     *  ثبت موضوع‌های پایهٔ هفتم
     * ================================================================ */

    R.topics.push(
        { id: 'g7intline', icon: '➖', title: 'عددهای صحیح روی محور', description: 'جمع و تفریق عددهای علامت‌دار را با قدم‌زدن روی محور ببین؛ چرا (+۳)+(−۵) به چپ می‌رود؟', grades: ['7'], badge: 'پایهٔ هفتم' },
        { id: 'g7equation', icon: '⚖️', title: 'معادله با ترازو', description: 'ترازوی دو کفه را متعادل نگه دار و راز «ضلعین» را کشف کن؛ عددهای مساوی را از هر دو کفه بردار.', grades: ['7'], badge: 'پایهٔ هفتم' },
        { id: 'g7patterns', icon: '🔁', title: 'الگوهای عددی و شکل‌ها', description: 'با چوب‌کبریت مربع بساز، جدول را پر کن و جملهٔ nام را خودت کشف کن.', grades: ['7'], badge: 'پایهٔ هفتم' },
        { id: 'g7anglesum', icon: '📐', title: 'مجموع زوایای مثلث = ۱۸۰°', description: 'سه گوشهٔ مثلث را جدا کن و روی خط راست بچین؛ هر مثلثی، هر شکلی — همیشه ۱۸۰ درجه!', grades: ['7'], badge: 'پایهٔ هفتم' },
        { id: 'g7count', icon: '🌳', title: 'درخت شمارش', description: 'بدون شمردنِ تک‌تک، تعداد همهٔ حالت‌ها را با اصل ضرب پیدا کن.', grades: ['7'], badge: 'پایهٔ هفتم' },
        { id: 'g7area', icon: '🟦', title: 'مساحت مثلث و متوازی‌الاضلاع', description: 'دو مثلث مساوی را به هم بچسبان تا متوازی‌الاضلاع شود؛ راز «تقسیم بر ۲» را ببین!', grades: ['7'], badge: 'پایهٔ هفتم' },
        { id: 'g7volume', icon: '🧊', title: 'حجم مکعب‌مستطیل', description: 'مکعب‌های ریز را لایه‌لایه بچین و ببین چرا حجم = طول × عرض × ارتفاع است.', grades: ['7'], badge: 'پایهٔ هفتم' },
        { id: 'g7power', icon: '⚡', title: 'توان و جذر؛ راز $a^0$', description: 'از ضرب تکراری تا توان صفر: الگو را ادامه بده و خودت $a^0=1$ را کشف کن!', grades: ['7'], badge: 'پایهٔ هفتم' },
        { id: 'g7vector', icon: '🧭', title: 'جمع بردارها؛ پرواز جعبه', description: 'جعبهٔ پست دو تکه مسیر می‌رود؛ جابه‌جایی کل با «جمع مثلثی» بردارها به دست می‌آید.', grades: ['7'], badge: 'پایهٔ هفتم' },
    );

    /* ================================================================
     *  ۱) g7intline — عددهای صحیح روی محور
     * ================================================================ */

    R.renderers.g7intline = function (container) {
        const pfx = 'g7il';
        const STEPS = ['setup', 'pos', 'neg', 'ex1', 'ex2', 'ex3', 'abs'];
        const META = {
            setup: { title: 'محور، خانهٔ عددهای علامت‌دار', lines: [
                { text: 'این محور «محور اعداد» است؛ صفر در وسط، مثبت‌ها سمت راست و منفی‌ها سمت چپ.' },
                { text: 'هر عدد فقط <b>یک</b> جای مشخص روی محور دارد — مثل آدرس!' },
            ], formula: '$-3 < 0 < +3$' },
            pos: { title: 'مثبت یعنی حرکت به راست ➡️', lines: [
                { text: 'جمع کردن یک عدد مثبت یعنی همان‌قدر قدم به سمت راست بردار.' },
                { text: '«۳+» سه قدمِ راست است؛ مسیر مهم نیست، تعداد قدم مهم است.' },
            ], formula: '$+3 \\;\\Rightarrow\\; \\text{۳ قدم راست}$' },
            neg: { title: 'منفی یعنی برگشت به چپ ⬅️', lines: [
                { text: 'جمع کردن عدد منفی یعنی قدم به چپ — برعکسِ مثبت.' },
                { text: 'قرینهٔ هر عدد، همان‌قدر قدم در جهت مخالف است: قرینهٔ (+۳) یعنی (−۳).' },
            ], formula: '$-5 \\;\\Rightarrow\\; \\text{۵ قدم چپ}$' },
            ex1: { title: 'مثال ۱: $(+3)+(+5)$', lines: [
                { text: 'از صفر ۳ قدم راست، بعد ۵ قدم راست دیگر: به (+۸) می‌رسیم.' },
                { text: 'هر دو هم‌علامت بودند، پس قدم‌ها به هم اضافه شدند.' },
            ], formula: '$(+3)+(+5)=+8$' },
            ex2: { title: 'مثال ۲: $(+2)+(-6)$', lines: [
                { text: 'از صفر ۲ قدم راست، بعد ۶ قدم چپ: از صفر رد می‌شویم و به (−۴) می‌رسیم.' },
                { text: 'علامت‌ها مختلف بود؛ برنده، عددی است که قدم‌هایش بیشتر است.' },
            ], formula: '$(+2)+(-6)=-4$' },
            ex3: { title: 'مثال ۳: $(-4)+(-3)$', lines: [
                { text: '۴ قدم چپ، بعد ۳ قدم چپ دیگر: به (−۷) می‌رسیم.' },
                { text: 'دوباره هم‌علامت! جمع قدرمطلق‌ها با همان علامت.' },
            ], formula: '$(-4)+(-3)=-7$' },
            abs: { title: 'قدرمطلق یعنی «فاصله تا صفر»', lines: [
                { text: 'قدرمطلق همیشه مثبت یا صفر است، چون فاصله منفی ندارد.' },
                { text: 'برای مقایسهٔ دو عدد روی محور: هرچه راست‌تر، بزرگ‌تر — حتی اگر منفی باشد!' },
            ], formula: '$|-7|=7,\\quad -2 < 5$' },
        };

        const positions = { setup: 0, pos: 3, neg: -5, ex1: 8, ex2: -4, ex3: -7, abs: -7 };
        const jumps = { setup: [], pos: [0, 3], neg: [0, -5], ex1: [0, 3, 8], ex2: [0, 2, -4], ex3: [0, -4, -7], abs: [] };
        let current = 'setup';

        container.innerHTML = shell({
            pfx, icon: '➖', title: 'عددهای صحیح روی محور',
            subtitle: 'فصل ۲ ریاضی هفتم — عددهای صحیح',
            intro: ['در این آزمایشگاه، طوطی ما روی محور اعداد قدم می‌زند. هر عدد علامت‌دار یک دستور حرکت است. با گام‌ها جلو برو و مسیر جمع را با چشم ببین!'],
            stepOptions: STEPS.map((k, i) => [k, fa(i + 1) + '. ' + META[k].title]),
            summary: ['جمع عددهای هم‌علامت: قدرمطلق‌ها را جمع کن و همان علامت را بگذار.', 'جمع عددهای مختلف‌علامت: قدرمطلقِ بزرگ‌تر برنده است؛ علامتِ همان می‌ماند.', 'قدرمطلق = فاصله تا صفر؛ فاصله هیچ‌وقت منفی نمی‌شود.'],
        });

        const canvas = document.getElementById(pfx + 'Canvas');
        const ctx = canvas.getContext('2d');

        function draw() {
            const m = fit(canvas, 760, 260);
            const s = m.scale;
            ctx.clearRect(0, 0, cw(canvas), ch(canvas));
            const cx = cw(canvas) / 2, cy = ch(canvas) * 0.52;
            const unit = (cw(canvas) - 70) / 17;
            // محور
            arrow(ctx, 26, cy, cw(canvas) - 26, cy, '#cbd5e1', 2.6);
            for (let n = -8; n <= 8; n++) {
                const x = cx + n * unit;
                seg(ctx, x, cy - 7, x, cy + 7, '#8fa3bf', 2);
                const big = (n === 0 || n % 2 === 0);
                if (big) lbl(ctx, fa(n), x, cy + 22, { size: 13, color: n === 0 ? '#f8fafc' : '#cbd5e1', bold: n === 0 });
            }
            lbl(ctx, 'جهت مثبت', cw(canvas) - 52, cy - 22, { size: 12, color: '#86efac' });
            lbl(ctx, 'جهت منفی', 60, cy - 22, { size: 12, color: '#fca5a5' });
            // مسیر قدم‌ها
            const seq = jumps[current] || [];
            if (seq.length > 1) {
                ctx.save();
                ctx.globalAlpha = 0.9;
                for (let i = 1; i < seq.length; i++) {
                    const a = seq[i - 1], b = seq[i];
                    const x1 = cx + a * unit, x2 = cx + b * unit;
                    const up = (i % 2 === 1) ? -26 : -46;
                    const color = b >= a ? '#4ade80' : '#f87171';
                    ctx.beginPath();
                    ctx.moveTo(x1, cy - 2);
                    ctx.quadraticCurveTo((x1 + x2) / 2, cy + up * s, x2, cy - 2);
                    ctx.strokeStyle = color;
                    ctx.lineWidth = 3.2;
                    ctx.setLineDash([7, 5]);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    lbl(ctx, ltr(fa(b - a)), (x1 + x2) / 2, cy + up * s - 12, { size: 14, color, bold: true });
                }
                ctx.restore();
            }
            // طوطی روی موقعیت فعلی
            const px = cx + positions[current] * unit;
            dot(ctx, px, cy, 11, '#86efac', '#166534');
            dot(ctx, px, cy, 4.4, '#14532d');
            lbl(ctx, 'طوطی روی ' + ltr(fa(positions[current])), px, cy - 40, { size: 13, color: '#86efac', bold: true });
            // کادر نتیجه
            if (current === 'ex1' || current === 'ex2' || current === 'ex3') {
                const eq = current === 'ex1' ? '(+3)+(+5)=+8' : current === 'ex2' ? '(+2)+(−6)=−4' : '(−4)+(−3)=−7';
                lbl(ctx, ltr(eq), cw(canvas) / 2, 26, { size: 16, color: '#facc15', bold: true });
            }
        }

        function render() {
            narrate(pfx, STEPS.indexOf(current), STEPS, META);
            draw();
        }
        const api = {
            move(d) { current = STEPS[Math.min(STEPS.length - 1, Math.max(0, STEPS.indexOf(current) + d))]; render(); },
            pick(k) { if (STEPS.includes(k)) { current = k; render(); } },
            reset() { current = 'setup'; render(); },
        };
        wireControls(pfx, api);
        render();
        canvas._proofRedraw = draw; /* راند ۱۳: جای شنوندهٔ window — بدون نشتی */
    };

    /* ================================================================
     *  ۲) g7equation — معادله با ترازو
     * ================================================================ */

    R.renderers.g7equation = function (container) {
        const pfx = 'g7eq';
        const STEPS = ['balance', 'sub1', 'sub2', 'result', 'check'];
        const META = {
            balance: { title: 'ترازو متعادل است ⚖️', lines: [
                { text: 'کفهٔ چپ: یک عدد نامعلوم $x$ و ۲ وزنه. کفهٔ راست: ۷ وزنه.' },
                { text: 'چون ترازو تراز است، طرفین دقیقاً برابرند — این یعنی معادلهٔ $x+2=7$.' },
            ], formula: '$x + 2 = 7$' },
            sub1: { title: 'از هر دو کفه، ۲ وزنه بردار', lines: [
                { text: 'قانون طلایی: هر کاری با یک کفه بکنی، باید دقیقاً با کفهٔ دیگر هم بکنی.' },
                { text: '۲ وزنه از چپ برداشتیم؟ پس ۲ وزنه هم از راست بردار — تراز حفظ می‌شود.' },
            ], formula: '$x + 2 - 2 = 7 - 2$' },
            sub2: { title: 'ساده کن', lines: [
                { text: 'چپ: $x+2-2$ یعنی فقط $x$. راست: $7-2$ یعنی ۵.' },
                { text: 'معادله خیلی ساده شد — جواب توی کفه است!' },
            ], formula: '$x = 5$' },
            result: { title: 'پاسخ: $x = 5$', lines: [
                { text: 'عدد ۵ همان وزنهٔ نامعلومی است که دنبالش بودیم.' },
                { text: 'در هر معادله، هدف این است که $x$ تنها در یک کفه بماند.' },
            ], formula: '$x = 5$' },
            check: { title: 'آزمون جواب ✅', lines: [
                { text: 'جای $x$ عدد ۵ بگذار: $5+2=7$ ✔️ درست است!' },
                { text: 'همیشه جوابت را آزمون کن؛ اگر تراز برقرار بود، یعنی جواب درست است.' },
            ], formula: '$5 + 2 = 7 \\;✓$' },
        };

        let current = 'balance';
        container.innerHTML = shell({
            pfx, icon: '⚖️', title: 'معادله با ترازو',
            subtitle: 'فصل ۳ ریاضی هفتم — جبر و معادله',
            intro: ['معادله مثل یک ترازوی دو کفه‌ای است. هر تغییری در یک کفه، باید عیناً در کفهٔ دیگر هم انجام شود تا تراز از بین نرود. گام‌به‌گام جلو برو!'],
            stepOptions: STEPS.map((k, i) => [k, fa(i + 1) + '. ' + META[k].title]),
            summary: ['ضلعین معادله = دو کفهٔ ترازو؛ باید همیشه برابر بمانند.', 'برای حذف «+۲» از چپ، از هر دو طرف ۲ کم می‌کنیم (انتقال جمله با تغییر علامت).', 'آزمون جواب: عدد به‌دست‌آمده را جای $x$ بگذار و تراز را چک کن.'],
        });

        const canvas = document.getElementById(pfx + 'Canvas');
        const ctx = canvas.getContext('2d');

        function weights(cx, cy, list, color) {
            list.forEach((v, i) => {
                const w = 30, gap = 36;
                const x = cx - ((list.length - 1) * gap) / 2 + i * gap;
                ctx.save();
                ctx.fillStyle = color;
                ctx.strokeStyle = 'rgba(255,255,255,.55)';
                ctx.beginPath();
                ctx.roundRect(x - w / 2, cy - 18, w, 26, 5);
                ctx.fill(); ctx.stroke();
                ctx.restore();
                lbl(ctx, fa(v), x, cy - 5, { size: 13, color: '#0f172a', bold: true });
            });
        }

        function draw() {
            fit(canvas, 760, 300);
            ctx.clearRect(0, 0, cw(canvas), ch(canvas));
            const cx = cw(canvas) / 2, topY = 40, barY = 96, panY = 200;
            const tilt = (current === 'sub1' || current === 'sub2') ? 0 : 0; // تراز همیشه تراز می‌ماند
            // ستون و بازو
            ctx.save();
            ctx.fillStyle = '#94a3b8';
            ctx.beginPath(); ctx.roundRect(cx - 7, barY, 14, panY - barY + 40, 6); ctx.fill();
            ctx.beginPath(); ctx.arc(cx, barY, 13, 0, 2 * Math.PI); ctx.fill();
            ctx.restore();
            const armW = 240;
            ctx.save();
            ctx.translate(cx, barY); ctx.rotate(tilt);
            ctx.fillStyle = '#e2e8f0';
            ctx.beginPath(); ctx.roundRect(-armW, -7, armW * 2, 12, 6); ctx.fill();
            // بند ها
            seg(ctx, -armW + 16, 5, -armW + 16, 74, '#8fa3bf', 3);
            seg(ctx, -armW + 16, 74, -armW + 106, 74, '#8fa3bf', 3);
            seg(ctx, -armW + 16, 74, -armW + 16 - 90, 74, '#8fa3bf', 3);
            seg(ctx, armW - 16, 5, armW - 16, 74, '#8fa3bf', 3);
            seg(ctx, armW - 16, 74, armW - 16 + 90, 74, '#8fa3bf', 3);
            seg(ctx, armW - 16, 74, armW - 16 - 90, 74, '#8fa3bf', 3);
            ctx.restore();
            // کفه‌ها
            const leftItems = (current === 'balance' || current === 'sub1') ? ['x', 2, 2] : (current === 'sub2' ? ['x'] : ['x']);
            const rightCount = (current === 'balance') ? 7 : (current === 'sub1' ? 5 : (current === 'sub2' ? 5 : 5));
            // چپ
            const lx = cx - armW + 16;
            poly(ctx, [{ x: lx - 95, y: panY }, { x: lx + 95, y: panY }, { x: lx + 78, y: panY + 26 }, { x: lx - 78, y: panY + 26 }], 'rgba(148,163,184,.25)', '#8fa3bf');
            if (current === 'balance') {
                lbl(ctx, 'x', lx - 60, panY - 6, { size: 22, color: '#facc15', bold: true });
                /* راند ۱۳: دو وزنهٔ ۱ (=۲) — قبلاً ۱ و ۲ نشان داده می‌شد (مجموع ۳!) */
                weights(lx + 34, panY - 5, [1, 1], '#fbbf24');
            } else {
                lbl(ctx, 'x', lx, panY - 6, { size: 22, color: '#facc15', bold: true });
                /* راند ۱۳: بعد از کم‌کردن ۲ از هر دو کفه، چپ فقط x است */
            }
            // راست
            const rx = cx + armW - 16;
            poly(ctx, [{ x: rx - 95, y: panY }, { x: rx + 95, y: panY }, { x: rx + 78, y: panY + 26 }, { x: rx - 78, y: panY + 26 }], 'rgba(148,163,184,.25)', '#8fa3bf');
            const vals = [];
            for (let i = 0; i < rightCount; i++) vals.push(1);
            weights(rx, panY - 5, vals, '#7dd3fc');
            // برچسب مرحله
            if (current === 'sub1') {
                lbl(ctx, '۲ وزنه از هر دو کفه حذف شد!', cx, ch(canvas) - 16, { size: 15, color: '#86efac', bold: true });
            } else if (current === 'result' || current === 'check') {
                lbl(ctx, 'x = 5', cx, ch(canvas) - 16, { size: 18, color: '#86efac', bold: true });
            }
        }

        function render() {
            narrate(pfx, STEPS.indexOf(current), STEPS, META);
            draw();
        }
        const api = {
            move(d) { current = STEPS[Math.min(STEPS.length - 1, Math.max(0, STEPS.indexOf(current) + d))]; render(); },
            pick(k) { if (STEPS.includes(k)) { current = k; render(); } },
            reset() { current = 'balance'; render(); },
        };
        wireControls(pfx, api);
        render();
        canvas._proofRedraw = draw; /* راند ۱۳: جای شنوندهٔ window — بدون نشتی */
    };

    /* ================================================================
     *  ۳) g7patterns — الگوهای عددی و شکل‌ها (چوب‌کبریت)
     * ================================================================ */

    R.renderers.g7patterns = function (container) {
        const pfx = 'g7pt';
        const STEPS = ['t1', 't2', 't3', 'table', 'rule', 'nth'];
        const META = {
            t1: { title: 'شکل ۱: یک مربع', lines: [
                { text: 'برای ساختن ۱ مربع، ۴ چوب‌کبریت لازم است.' },
                { text: 'الگوها را یکی‌یکی بساز تا قاعدهٔ پنهان را پیدا کنی.' },
            ], formula: '$n=1 \\;\\Rightarrow\\; 4$ چوب‌کبریت' },
            t2: { title: 'شکل ۲: دو مربع کنار هم', lines: [
                { text: 'مربع دوم از ۳ چوب دیگر استفاده می‌کند — دیوار مشترک رایگان است!' },
                { text: 'جمعاً ۷ چوب: ۴ برای اولی + ۳ برای دومی.' },
            ], formula: '$n=2 \\;\\Rightarrow\\; 4+3=7$' },
            t3: { title: 'شکل ۳: سه مربع', lines: [
                { text: 'باز هم فقط ۳ چوب اضافه شد: $7+3=10$.' },
                { text: 'الگو پیدا شد: هر شکل جدید، دقیقاً ۳ چوب بیشتر.' },
            ], formula: '$n=3 \\;\\Rightarrow\\; 4+3+3=10$' },
            table: { title: 'جدول الگو', lines: [
                { text: 'شکل ۱←۴، شکل ۲←۷، شکل ۳←۱۰، شکل ۴←۱۳… همیشه +۳.' },
                { text: 'این یک الگوی حسابی است: اختلاف ثابت ۳، شروع از ۴.' },
            ], formula: '$4,\\;7,\\;10,\\;13,\\;\\dots$' },
            rule: { title: 'قاعده: ۳ برابر n به‌علاوهٔ ۱', lines: [
                { text: 'هر مربع سه چوب «مهم» دارد، به‌علاوهٔ ۱ چوب پایانی برای بستن آخرین مربع.' },
                { text: 'پس برای $n$ مربع: $3n+1$ چوب لازم است.' },
            ], formula: '\\text{چوب‌کبریت} = 3n + 1' },
            nth: { title: 'آزمون قاعده با شکل ۱۰', lines: [
                { text: 'برای $n=10$: $3\\times 10+1=31$ چوب — بدون اینکه ۳۱ چوب را بشماریم!' },
                { text: 'قدرت جملهٔ nام همین است: حالت‌های خیلی دور را هم فوری می‌دهد.' },
            ], formula: '$n=10 \\;\\Rightarrow\\; 3(10)+1=31$' },
        };

        let current = 't1';
        container.innerHTML = shell({
            pfx, icon: '🔁', title: 'الگوهای عددی و شکل‌ها',
            subtitle: 'فصل ۳ ریاضی هفتم — الگو و جملهٔ nام',
            intro: ['الگو یعنی قانونِ تکرارشدنی. با چوب‌کبریت مربع می‌سازیم و می‌بینیم که می‌توان بدون شمردن، تعداد چوبِ شکل صد بازی هم حساب کرد!'],
            stepOptions: STEPS.map((k, i) => [k, fa(i + 1) + '. ' + META[k].title]),
            summary: ['الگوی حسابی = شروع ثابت + گام ثابت.', 'جملهٔ nام الگوی ۴٬۷٬۱۰,… می‌شود $3n+1$.', 'همیشه قاعده را با یک مقدار آزمون کن ($n=10$ خوب است).'],
        });

        const canvas = document.getElementById(pfx + 'Canvas');
        const ctx = canvas.getContext('2d');

        function drawSquares(nTerms) {
            fit(canvas, 760, 240);
            ctx.clearRect(0, 0, cw(canvas), ch(canvas));
            const size = Math.min(52, (cw(canvas) - 80) / (nTerms + 1) / 1.25);
            let x = 50;
            for (let s = 0; s < nTerms; s++) {
                const y = ch(canvas) / 2 - size / 2;
                // سه ضلع اصلی (چپ، بالا، پایین) + ضلع راست فقط برای آخرین مربع
                const c = '#fbbf24';
                seg(ctx, x, y, x, y + size, c, 4);
                seg(ctx, x, y, x + size, y, c, 4);
                seg(ctx, x, y + size, x + size, y + size, c, 4);
                if (s === nTerms - 1) seg(ctx, x + size, y, x + size, y + size, c, 4);
                x += size + 6;
            }
            const total = 4 + (nTerms - 1) * 3;
            lbl(ctx, 'شکل ' + fa(nTerms) + ' — ' + ltr(fa(total)) + ' چوب‌کبریت', cw(canvas) / 2, 28, { size: 16, color: '#fde68a', bold: true });
            if (current === 'table' || current === 'rule' || current === 'nth') {
                // جدول کوچک
                const ty = ch(canvas) - 52;
                const nums = [1, 2, 3, 4];
                const w = 56;
                const tx = cw(canvas) / 2 - w * 2;
                nums.forEach((n, i) => {
                    const xx = tx + i * w;
                    ctx.save();
                    ctx.strokeStyle = '#475569'; ctx.lineWidth = 1.4;
                    ctx.strokeRect(xx, ty, w, 24); ctx.strokeRect(xx, ty + 24, w, 24);
                    ctx.restore();
                    lbl(ctx, fa(n), xx + w / 2, ty + 12, { size: 12, color: '#cbd5e1' });
                    lbl(ctx, fa(3 * n + 1), xx + w / 2, ty + 36, { size: 12, color: '#86efac', bold: true });
                });
                lbl(ctx, 'n', tx - 24, ty + 12, { size: 12, color: '#94a3b8' });
                lbl(ctx, 'تعداد', tx - 24, ty + 36, { size: 11, color: '#94a3b8' });
            }
        }

        function render() {
            narrate(pfx, STEPS.indexOf(current), STEPS, META);
            drawSquares(current === 't1' ? 1 : current === 't2' ? 2 : current === 't3' ? 3 : 4);
        }
        const api = {
            move(d) { current = STEPS[Math.min(STEPS.length - 1, Math.max(0, STEPS.indexOf(current) + d))]; render(); },
            pick(k) { if (STEPS.includes(k)) { current = k; render(); } },
            reset() { current = 't1'; render(); },
        };
        wireControls(pfx, api);
        render();
        window.addEventListener('resize', render);
    };

    /* ================================================================
     *  ۴) g7anglesum — مجموع زوایای مثلث = ۱۸۰ درجه
     * ================================================================ */

    R.renderers.g7anglesum = function (container) {
        const pfx = 'g7as';
        const STEPS = ['tri', 'tear', 'line', 'any'];
        const META = {
            tri: { title: 'یک مثلث دلخواه', lines: [
                { text: 'سه زاویهٔ داخلی با سه رنگ مشخص شده‌اند. با لغزنده‌ها شکل را تغییر بده.' },
                { text: 'در همهٔ شکل‌ها، مجموع سه زاویه یک عدد ثابت است — ببینیم چرا!' },
            ], formula: '$\\alpha + \\beta + \\gamma = \\;?$' },
            tear: { title: 'گوشه‌ها را جدا کن (روش کتاب)', lines: [
                { text: 'مثل کتاب: سه گوشهٔ کاغذی را بکُن و جدا کن — هر گوشه یک زاویه است.' },
                { text: 'اندازه‌ها عوض نمی‌شود؛ فقط جابه‌جا می‌شوند.' },
            ], formula: '\\alpha, \\;\\beta, \\;\\gamma \\;\\text{جدا شدند}' },
            line: { title: 'روی خط راست بچین', lines: [
                { text: 'سه گوشه را پشت سر هم روی یک نقطه بگذار: دقیقاً یک نیم‌دایره می‌سازند!' },
                { text: 'زاویهٔ نیم‌دایره ۱۸۰ درجه است؛ پس مجموع سه زاویه = ۱۸۰°.' },
            ], formula: '$\\alpha + \\beta + \\gamma = 180°$' },
            any: { title: 'هر مثلثی — همیشه همین!', lines: [
                { text: 'با لغزنده‌ها مثلث را عوض کن: مجموع همیشه ۱۸۰ می‌ماند.' },
                { text: 'این «استدلال» بود: به جای اندازه‌گیری، از قانونِ زاویهٔ نیم‌دایره استفاده کردیم.' },
            ], formula: '$\\forall \\triangle:\\quad \\alpha + \\beta + \\gamma = 180°$' },
        };

        // مثلث با دو پارامتر کنترلی
        let t = 0.42, k = 0.62;
        let current = 'tri';

        container.innerHTML = shell({
            pfx, icon: '📐', title: 'مجموع زوایای مثلث = ۱۸۰°',
            subtitle: 'فصل ۴ ریاضی هفتم — هندسه و استدلال',
            intro: ['چرا مجموع زوایای هر مثلث همیشه ۱۸۰ درجه است؟ مثل کتاب درسی، سه گوشه را جدا می‌کنیم و روی خط راست می‌چینیم. با لغزنده‌ها هم می‌توانی مثلث را هرطور که می‌خواهی عوض کنی!'],
            stepOptions: STEPS.map((s, i) => [s, fa(i + 1) + '. ' + META[s].title]),
            extraControls: '<label style="margin-inline-start:14px;">شکل مثلث ۱:</label><input type="range" id="' + pfx + 'T1" min="15" max="85" value="42" style="width:110px;">' +
                '<label style="margin-inline-start:14px;">شکل مثلث ۲:</label><input type="range" id="' + pfx + 'T2" min="15" max="85" value="62" style="width:110px;">',
            summary: ['مجموع زوایای داخلی هر مثلث ۱۸۰ درجه است.', 'دلیلش: سه زاویه کنار هم یک «زاویهٔ نیم‌دایره» می‌سازند.', 'از این نتیجه می‌شود در مسائل زاویه‌های نامعلوم مثلث را فوری پیدا کرد: $180-\\text{(دو زاویهٔ دیگر)}$.'],
        });

        const canvas = document.getElementById(pfx + 'Canvas');
        const ctx = canvas.getContext('2d');
        const COLORS = ['#f87171', '#4ade80', '#60a5fa'];

        function triangle() {
            const w = cw(canvas), h = ch(canvas);
            const A = { x: w * (0.18 + 0.1 * (1 - k)), y: h * 0.86 };
            const B = { x: w * (0.86 - 0.06 * t), y: h * 0.86 };
            const C = { x: w * (0.25 + 0.45 * t), y: h * 0.16 + (1 - k) * h * 0.18 };
            return [A, B, C];
        }

        function angleAt(V, P1, P2) {
            const a1 = Math.atan2(P1.y - V.y, P1.x - V.x);
            const a2 = Math.atan2(P2.y - V.y, P2.x - V.x);
            let d = Math.abs(a1 - a2);
            if (d > Math.PI) d = 2 * Math.PI - d;
            return d * 180 / Math.PI;
        }

        function draw() {
            fit(canvas, 760, 330);
            ctx.clearRect(0, 0, cw(canvas), ch(canvas));
            const [A, B, C] = triangle();
            const alpha = angleAt(A, B, C), beta = angleAt(B, A, C), gamma = angleAt(C, A, B);
            const deg = d => Math.round(d);

            if (current === 'line' || current === 'any' && false) { /* handled below */ }

            if (current === 'tri' || current === 'any') {
                poly(ctx, [A, B, C], 'rgba(96,165,250,.14)', '#93c5fd', 2.6);
                // قوس زاویه‌ها
                const arc = (V, P1, P2, color, r) => {
                    const a1 = Math.atan2(P1.y - V.y, P1.x - V.x);
                    const a2 = Math.atan2(P2.y - V.y, P2.x - V.x);
                    let diff = a2 - a1;
                    while (diff <= -Math.PI) diff += 2 * Math.PI;
                    while (diff > Math.PI) diff -= 2 * Math.PI;
                    ctx.save();
                    ctx.beginPath();
                    ctx.moveTo(V.x, V.y);
                    ctx.arc(V.x, V.y, r, a1, a1 + diff, diff < 0);
                    ctx.closePath();
                    ctx.fillStyle = color + '55';
                    ctx.fill();
                    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
                    ctx.restore();
                };
                arc(A, B, C, COLORS[0], 34);
                arc(B, A, C, COLORS[1], 34);
                arc(C, A, B, COLORS[2], 34);
                lbl(ctx, ltr(fa(deg(alpha)) + '°'), A.x + (B.x + C.x) / 2 * 0 + 40, A.y - 26, { size: 14, color: COLORS[0], bold: true });
                lbl(ctx, ltr(fa(deg(beta)) + '°'), B.x - 44, B.y - 26, { size: 14, color: COLORS[1], bold: true });
                lbl(ctx, ltr(fa(deg(gamma)) + '°'), C.x, C.y + 30, { size: 14, color: COLORS[2], bold: true });
                lbl(ctx, 'مجموع = ' + ltr(fa(Math.round(alpha + beta + gamma)) + '°'), cw(canvas) / 2, 24, { size: 17, color: '#facc15', bold: true });
            } else if (current === 'tear') {
                /* راند ۱۳: هر گوشه با زاویهٔ واقعی خودش رسم می‌شود —
                   قبلاً هر سه گوشه مثلث قائم‌زاویهٔ یکسان ۴۵° بودند! */
                const centers = [cw(canvas) * 0.22, cw(canvas) * 0.5, cw(canvas) * 0.78];
                const angles = [alpha, beta, gamma];
                for (let i = 0; i < 3; i++) {
                    const cx = centers[i], cy = ch(canvas) * 0.45;
                    const th = Math.max(12, Math.min(160, angles[i])) * Math.PI / 180;
                    const r = 46;
                    ctx.save();
                    ctx.translate(cx, cy);
                    ctx.beginPath();
                    ctx.moveTo(0, 0);
                    for (let k = 0; k <= 10; k++) {
                        const a = -Math.PI / 2 - th / 2 + (th * k) / 10;
                        ctx.lineTo(r * Math.cos(a), r * Math.sin(a));
                    }
                    ctx.closePath();
                    ctx.fillStyle = COLORS[i] + '66';
                    ctx.fill();
                    ctx.strokeStyle = COLORS[i]; ctx.lineWidth = 2.4; ctx.stroke();
                    ctx.restore();
                    lbl(ctx, ltr(fa(Math.round(angles[i])) + '°'), cx, cy + 30, { size: 15, color: COLORS[i], bold: true });
                }
                lbl(ctx, 'سه گوشهٔ جدا شده — اندازه‌ها همان زاویه‌های مثلث‌اند', cw(canvas) / 2, ch(canvas) - 20, { size: 14, color: '#e2e8f0' });
            } else { // line
                const cx = cw(canvas) / 2, cy = ch(canvas) * 0.62;
                seg(ctx, 40, cy, cw(canvas) - 40, cy, '#e2e8f0', 3);
                dot(ctx, cx, cy, 6, '#fff');
                // چیدن سه زاویه روی نیم‌دایره
                const angles = [alpha, beta, gamma];
                let acc = 0;
                const R0 = 86;
                for (let i = 0; i < 3; i++) {
                    const a0 = Math.PI + (acc / 180) * Math.PI * 0; // از راست به چپ
                    const start = 0, total = angles[i];
                    const aStart = acc / 180 * Math.PI;
                    const aEnd = (acc + total) / 180 * Math.PI;
                    ctx.save();
                    ctx.beginPath();
                    ctx.moveTo(cx, cy);
                    ctx.arc(cx, cy, R0 - i * 12, -aEnd, -aStart);
                    ctx.closePath();
                    ctx.fillStyle = COLORS[i] + '77';
                    ctx.fill();
                    ctx.strokeStyle = COLORS[i]; ctx.lineWidth = 2; ctx.stroke();
                    ctx.restore();
                    const midA = -(aStart + aEnd) / 2;
                    lbl(ctx, ltr(fa(Math.round(angles[i])) + '°'), cx + Math.cos(midA) * (R0 + 24), cy + Math.sin(midA) * (R0 + 24) * 0.9, { size: 13, color: COLORS[i], bold: true });
                    acc += angles[i];
                }
                lbl(ctx, 'مجموع روی خط = ' + ltr(fa(Math.round(acc)) + '°') + ' = نیم‌دایره', cw(canvas) / 2, ch(canvas) - 18, { size: 15, color: '#facc15', bold: true });
            }
        }

        function wireSliders() {
            const s1 = document.getElementById(pfx + 'T1');
            const s2 = document.getElementById(pfx + 'T2');
            if (s1) s1.addEventListener('input', () => { t = (+s1.value) / 100; draw(); });
            if (s2) s2.addEventListener('input', () => { k = (+s2.value) / 100; draw(); });
        }

        function render() {
            narrate(pfx, STEPS.indexOf(current), STEPS, META);
            draw();
        }
        const api = {
            move(d) { current = STEPS[Math.min(STEPS.length - 1, Math.max(0, STEPS.indexOf(current) + d))]; render(); },
            pick(k) { if (STEPS.includes(k)) { current = k; render(); } },
            reset() { current = 'tri'; render(); },
        };
        wireControls(pfx, api);
        wireSliders();
        render();
        canvas._proofRedraw = draw; /* راند ۱۳: جای شنوندهٔ window — بدون نشتی */
    };

    /* ================================================================
     *  ۵) g7count — درخت شمارش (اصل ضرب)
     * ================================================================ */

    R.renderers.g7count = function (container) {
        const pfx = 'g7ct';
        const STEPS = ['q', 'tree', 'count', 'mult', 'more'];
        const META = {
            q: { title: 'صورت مسئله', lines: [
                { text: 'سارا ۳ بلوز (بنفش، آبی، قرمز) و ۲ شلوار (سرمه‌ای، مشکی) دارد.' },
                { text: 'چند دست لباسِ کامل می‌تواند بپوشد؟ تک‌تک شمردن خسته‌کننده است…' },
            ], formula: '\\text{بلوز} \\times \\text{شلوار} = \\;?' },
            tree: { title: 'درخت را بکش', lines: [
                { text: 'از ریشه شروع کن؛ برای هر بلوز یک شاخه، و از هر بلوز دو شاخهٔ شلوار.' },
                { text: 'مسیر از ریشه تا هر برگ = یک دست لباس کامل.' },
            ], formula: '\\text{هر مسیر} = \\text{یک حالت}' },
            count: { title: 'برگ‌ها را بشمار', lines: [
                { text: '۶ برگ دارد: بنفش-سرمه‌ای، بنفش-مشکی، آبی-سرمه‌ای، آبی-مشکی، قرمز-سرمه‌ای، قرمز-مشکی.' },
                { text: 'پس ۶ دست لباس مختلف ممکن است.' },
            ], formula: '\\text{برگ‌ها} = 6' },
            mult: { title: 'اصل ضرب؛ شمارش بدون شمردن!', lines: [
                { text: 'به‌جای شمردن: تعداد حالت‌های هر مرحله را ضرب کن: $3\\times 2=6$.' },
                { text: 'اگر روز بعد یک بلوز دیگر بخرد؟ $4\\times 2=8$ — بدون رسم دوبارهٔ درخت!' },
            ], formula: '$3 \\times 2 = 6$' },
            more: { title: 'پسوند: سه مرحله', lines: [
                { text: 'اگر ۲ مدل کفش هم داشته باشد: $3\\times2\\times2=12$ انتخاب کامل.' },
                { text: 'قانون کلی: تعداد حالت‌های چند مرحله = حاصل‌ضرب تعداد حالت هر مرحله.' },
            ], formula: '$3 \\times 2 \\times 2 = 12$' },
        };

        let current = 'q';
        container.innerHTML = shell({
            pfx, icon: '🌳', title: 'درخت شمارش',
            subtitle: 'فصل ۹ ریاضی هفتم — آمار و احتمال (شمارش)',
            intro: ['گاهی باید تعداد همهٔ حالت‌های ممکن را بشماریم. درخت شمارش مثل نقشهٔ همهٔ انتخاب‌هاست؛ و اصل ضرب کلید میان‌بُرِ شگفت‌انگیز آن است!'],
            stepOptions: STEPS.map((k, i) => [k, fa(i + 1) + '. ' + META[k].title]),
            summary: ['هر مسیر از ریشه تا برگ = یک حالت کامل.', 'اصل ضرب: حالت‌های مرحله‌ها را در هم ضرب کن.', 'درخت برای مرحله‌های کم عالی است؛ اصل ضرب برای هر اندازه‌ای جواب می‌دهد.'],
        });

        const canvas = document.getElementById(pfx + 'Canvas');
        const ctx = canvas.getContext('2d');
        const BLOUSES = [['بنفش', '#a78bfa'], ['آبی', '#60a5fa'], ['قرمز', '#f87171']];
        const PANTS = [['سرمه‌ای', '#3b82f6'], ['مشکی', '#64748b']];

        function draw() {
            fit(canvas, 760, 330);
            ctx.clearRect(0, 0, cw(canvas), ch(canvas));
            if (current === 'q') {
                BLOUSES.forEach((b, i) => { dot(ctx, cw(canvas) * 0.25 + i * 46, 60, 17, b[1]); lbl(ctx, b[0], cw(canvas) * 0.25 + i * 46, 96, { size: 12, color: b[1] }); });
                PANTS.forEach((p, i) => { dot(ctx, cw(canvas) * 0.68 + i * 46, 60, 17, p[1]); lbl(ctx, p[0], cw(canvas) * 0.68 + i * 46, 96, { size: 12, color: p[1] }); });
                lbl(ctx, '؟', cw(canvas) / 2, ch(canvas) / 2 + 16, { size: 46, color: '#facc15', bold: true });
                return;
            }
            const rootX = 64, rootY = ch(canvas) / 2;
            const bx = cw(canvas) * 0.34, px = cw(canvas) * 0.68;
            const leaves = [];
            BLOUSES.forEach((b, i) => {
                const by = ch(canvas) * (0.22 + i * 0.28);
                seg(ctx, rootX, rootY, bx, by, b[1], 2.6);
                dot(ctx, bx, by, 14, b[1]);
                lbl(ctx, b[0], bx, by - 24, { size: 12, color: b[1] });
                PANTS.forEach((p, j) => {
                    const py = by + (j - 0.5) * 62;
                    seg(ctx, bx, by, px, py, p[1], 2);
                    dot(ctx, px, py, 11, p[1]);
                    leaves.push([b, p, py]);
                });
            });
            lbl(ctx, 'ریشه', rootX, rootY + 28, { size: 12, color: '#94a3b8' });
            const leafX = px + 70;
            if (current === 'count' || current === 'mult' || current === 'more') {
                leaves.forEach((lf, i) => {
                    seg(ctx, px, lf[2], leafX, lf[2], '#94a3b8', 1.6, [4, 4]);
                    dot(ctx, leafX, lf[2], 7, '#86efac');
                    lbl(ctx, fa(i + 1), leafX + 18, lf[2], { size: 12, color: '#86efac', bold: true });
                });
            }
            if (current === 'mult' || current === 'more') {
                lbl(ctx, ltr('۳ × ۲ = ۶'), cw(canvas) / 2, 28, { size: 20, color: '#facc15', bold: true });
            }
            if (current === 'more') {
                lbl(ctx, ltr('۳ × ۲ × ۲ = ۱۲') + ' ⇐ + ۲ کفش', cw(canvas) / 2, ch(canvas) - 16, { size: 15, color: '#86efac', bold: true });
            }
        }

        function render() {
            narrate(pfx, STEPS.indexOf(current), STEPS, META);
            draw();
        }
        const api = {
            move(d) { current = STEPS[Math.min(STEPS.length - 1, Math.max(0, STEPS.indexOf(current) + d))]; render(); },
            pick(k) { if (STEPS.includes(k)) { current = k; render(); } },
            reset() { current = 'q'; render(); },
        };
        wireControls(pfx, api);
        render();
        canvas._proofRedraw = draw; /* راند ۱۳: جای شنوندهٔ window — بدون نشتی */
    };

    /* ================================================================
     *  ۶) g7area — مساحت مثلث و متوازی‌الاضلاع
     * ================================================================ */

    R.renderers.g7area = function (container) {
        const pfx = 'g7ar';
        const STEPS = ['rect', 'para', 'tri2', 'formula', 'play'];
        const META = {
            rect: { title: 'از مستطیل شروع کن', lines: [
                { text: 'مساحت مستطیل را می‌دانیم: طول × عرض — مثل شمردن خانه‌های جدول.' },
                { text: 'حالا این دانش را به شکل‌های تازه می‌بریم!' },
            ], formula: '$S_{\\text{مستطیل}} = a \\times b$' },
            para: { title: 'متوازی‌الاضلاع = مستطیل چرخیده', lines: [
                { text: 'گوشهٔ مثلثیِ یک طرف را ببُر و به طرف دیگر بچسبان: مستطیل کامل می‌شود!' },
                { text: 'پس مساحت متوازی‌الاضلاع هم قاعده × ارتفاع است.' },
            ], formula: '$S_{\\text{متوازی‌الاضلاع}} = a \\times h$' },
            tri2: { title: 'دو مثلث = یک متوازی‌الاضلاع', lines: [
                { text: 'مثلث را با قرینه‌اش جفت کن: دقیقاً یک متوازی‌الاضلاع کامل می‌شود.' },
                { text: 'پس مساحت هر مثلث، نصفِ مساحت آن متوازی‌الاضلاع است.' },
            ], formula: '$S_{\\text{مثلث}} = \\frac{1}{2} \\times a \\times h$' },
            formula: { title: 'فرمول‌های جعبه‌گنجینت', lines: [
                { text: 'مثلث: «قاعده ضربدر ارتفاع، تقسیم بر ۲».' },
                { text: 'ارتفاع باید عمود بر قاعده باشد — از یک رأس تا امتداد قاعدهٔ روبه‌رو.' },
            ], formula: '$S = \\frac{a \\times h}{2}$' },
            play: { title: 'آزمایش کن!', lines: [
                { text: 'با لغزنده‌ها قاعده و ارتفاع را تغییر بده و مساحت زنده را ببین.' },
                { text: 'توجه: شکل را کج کنی (ارتفاع کم شود) با همان قاعده، مساحت کوچک‌تر می‌شود!' },
            ], formula: '' },
        };

        let current = 'rect';
        let base = 200, height = 110, shear = 0.45;
        container.innerHTML = shell({
            pfx, icon: '🟦', title: 'مساحت مثلث و متوازی‌الاضلاع',
            subtitle: 'فصل ۶ ریاضی هفتم — سطح و حجم',
            intro: ['چرا مساحت مثلث «تقسیم بر ۲» دارد؟ چون دو نسخهٔ مثلث، یک متوازی‌الاضلاع می‌سازند! گام‌به‌گام ببین و آخرش خودت با لغزنده‌ها آزمایش کن.'],
            stepOptions: STEPS.map((k, i) => [k, fa(i + 1) + '. ' + META[k].title]),
            extraControls: '<label style="margin-inline-start:14px;">قاعده:</label><input type="range" id="' + pfx + 'B" min="80" max="280" value="200" style="width:100px;">' +
                '<label style="margin-inline-start:10px;">ارتفاع:</label><input type="range" id="' + pfx + 'H" min="50" max="170" value="110" style="width:100px;">' +
                '<label style="margin-inline-start:10px;">کجی:</label><input type="range" id="' + pfx + 'S" min="0" max="80" value="45" style="width:100px;">',
            summary: ['$S_{\\text{متوازی‌الاضلاع}} = a\\times h$ و $S_{\\text{مثلث}} = \\frac{a\\times h}{2}$.', 'برش و چسباندن گوشه، مساحت را تغییر نمی‌دهد (اصل حفظ مساحت).', 'دو مثلث مساوی (قرینه) همیشه یک متوازی‌الاضلاع می‌سازند.'],
        });

        const canvas = document.getElementById(pfx + 'Canvas');
        const ctx = canvas.getContext('2d');

        function draw() {
            fit(canvas, 760, 320);
            ctx.clearRect(0, 0, cw(canvas), ch(canvas));
            const cx = cw(canvas) / 2, by = ch(canvas) * 0.8;
            const x0 = cx - base / 2;
            if (current === 'rect') {
                poly(ctx, [{ x: x0, y: by }, { x: x0 + base, y: by }, { x: x0 + base, y: by - height }, { x: x0, y: by - height }], 'rgba(96,165,250,.3)', '#60a5fa', 2.6);
                lbl(ctx, 'طول ' + fa(Math.round(base / 20)), cx, by + 18, { size: 13, color: '#93c5fd' });
                lbl(ctx, 'عرض ' + fa(Math.round(height / 20)), x0 - 26, by - height / 2, { size: 13, color: '#93c5fd' });
            } else if (current === 'para' || current === 'formula') {
                const sh = shear * (current === 'para' ? 1 : 0.5) * height / 110 * 60;
                poly(ctx, [{ x: x0 + sh, y: by - height }, { x: x0 + base + sh, y: by - height }, { x: x0 + base, y: by }, { x: x0, y: by }], 'rgba(74,222,128,.24)', '#4ade80', 2.6);
                // ارتفاع عمودی — از قاعده تا راستای بالای متوازی‌الاضلاع (راست‌گوشه دارد)
                seg(ctx, x0 + base / 2, by, x0 + base / 2, by - height, '#f87171', 2.4, [6, 4]);
                seg(ctx, x0 + base / 2, by, x0 + base / 2 + 10, by, '#f87171', 1.6);
                seg(ctx, x0 + base / 2 + 10, by, x0 + base / 2 + 10, by - 10, '#f87171', 1.6);
                lbl(ctx, 'h', x0 + base / 2 + 14, by - height / 2, { size: 14, color: '#f87171', bold: true });
                lbl(ctx, 'a', cx, by + 18, { size: 14, color: '#86efac', bold: true });
            } else if (current === 'tri2') {
                /* راند ۱۳: مثلث دوم = قرینهٔ ۱۸۰° مثلث اول روی قطر متوازی‌الاضلاع —
                   قبلاً دو مثلثِ نابرابر رسم می‌شد که متوازی‌الاضلاع نمی‌ساختند! */
                const sh = shear * height / 110 * 60;
                poly(ctx, [{ x: x0, y: by }, { x: x0 + base, y: by }, { x: x0 + base + sh, y: by - height }], 'rgba(248,113,113,.3)', '#f87171', 2.6);
                poly(ctx, [{ x: x0, y: by }, { x: x0 + base + sh, y: by - height }, { x: x0 + sh, y: by - height }], 'rgba(96,165,250,.3)', '#60a5fa', 2.6);
                lbl(ctx, 'مثلث ۱', x0 + base * 0.34, by - 16, { size: 13, color: '#fca5a5', bold: true });
                lbl(ctx, 'مثلث ۲ (قرینه)', x0 + base * 0.62 + sh, by - height - 14, { size: 13, color: '#93c5fd', bold: true });
            } else { // play
                const sh = shear * height / 110 * 60;
                poly(ctx, [{ x: x0 + sh, y: by - height }, { x: x0 + base + sh, y: by - height }, { x: x0 + base, y: by }, { x: x0, y: by }], 'rgba(250,204,21,.2)', '#facc15', 2.6);
                /* راند ۱۳: مثلث = نیمی از همین متوازی‌الاضلاع (روی قطر) — قبلاً رأس آن نیم‌کِش بود */
                poly(ctx, [{ x: x0, y: by }, { x: x0 + base, y: by }, { x: x0 + sh, y: by - height }], 'rgba(248,113,113,.32)', '#f87171', 2.6);
                const aV = Math.round(base / 20), hV = Math.round(height / 20);
                lbl(ctx, 'مثلث: ' + ltr(fa(aV) + ' × ' + fa(hV) + ' ÷ ۲ = ' + fa(aV * hV / 2)), cx, 30, { size: 17, color: '#facc15', bold: true });
                lbl(ctx, 'متوازی‌الاضلاع: ' + ltr(fa(aV) + ' × ' + fa(hV) + ' = ' + fa(aV * hV)), cx, 56, { size: 15, color: '#86efac', bold: true });
            }
        }

        function wireSliders() {
            const b = document.getElementById(pfx + 'B'), h = document.getElementById(pfx + 'H'), s = document.getElementById(pfx + 'S');
            if (b) b.addEventListener('input', () => { base = +b.value; draw(); });
            if (h) h.addEventListener('input', () => { height = +h.value; draw(); });
            if (s) s.addEventListener('input', () => { shear = +s.value / 100; draw(); });
        }

        function render() {
            narrate(pfx, STEPS.indexOf(current), STEPS, META);
            draw();
        }
        const api = {
            move(d) { current = STEPS[Math.min(STEPS.length - 1, Math.max(0, STEPS.indexOf(current) + d))]; render(); },
            pick(k) { if (STEPS.includes(k)) { current = k; render(); } },
            reset() { current = 'rect'; render(); },
        };
        wireControls(pfx, api);
        wireSliders();
        render();
        canvas._proofRedraw = draw; /* راند ۱۳: جای شنوندهٔ window — بدون نشتی */
    };

    /* ================================================================
     *  ۷) g7volume — حجم مکعب‌مستطیل (لایه‌لایه)
     * ================================================================ */

    R.renderers.g7volume = function (container) {
        const pfx = 'g7vl';
        const STEPS = ['cube', 'layer', 'stack', 'formula', 'play'];
        const META = {
            cube: { title: 'واحد حجم: مکعب ریز', lines: [
                { text: 'برای اندازه‌گیری سطح از مربعِ ۱×۱ استفاده می‌کنیم؛ برای حجم از مکعبِ ۱×۱×۱.' },
                { text: 'هر مکعب ریز = یک واحد حجم (مثل یک سانتی‌متر مکعب).' },
            ], formula: '1 \\times 1 \\times 1 = 1' },
            layer: { title: 'یک لایه بچین', lines: [
                { text: 'کف جعبه را با یک لایهٔ مکعب‌ها بپوشان: $a \\times b$ عدد مکعب.' },
                { text: 'این همان مساحتِ کف جعبه است!' },
            ], formula: '\\text{هر لایه} = a \\times b' },
            stack: { title: 'لایه روی لایه', lines: [
                { text: 'اگر ارتفاع جعبه $c$ مکعب باشد، دقیقاً $c$ لایه می‌چینیم.' },
                { text: 'حجم کل = تعداد مکعب هر لایه × تعداد لایه‌ها.' },
            ], formula: 'V = (a \\times b) \\times c' },
            formula: { title: 'فرمول معروف', lines: [
                { text: 'حجم مکعب‌مستطیل = طول × عرض × ارتفاع.' },
                { text: 'واحد حجم هم توان سوم دارد: سانتی‌متر مکعب، متر مکعب، لیتر…' },
            ], formula: '$V = a \\times b \\times c$' },
            play: { title: 'آزمایش کن!', lines: [
                { text: 'با سه لغزنده، طول، عرض و ارتفاع را عوض کن و حجم زنده را ببین.' },
                { text: 'به دنبال رابطه بگرد: اگر طول را ۲ برابر کنی، حجم چطور می‌شود؟' },
            ], formula: '' },
        };

        let current = 'cube';
        let a = 4, b = 3, c = 2;
        container.innerHTML = shell({
            pfx, icon: '🧊', title: 'حجم مکعب‌مستطیل',
            subtitle: 'فصل ۶ ریاضی هفتم — سطح و حجم',
            intro: ['حجم یعنی «چه مقدار جا پر می‌کند». مکعب‌های ریز را در جعبه می‌چینیم تا راز فرمول $V=a\\times b\\times c$ را با چشم ببینیم!'],
            stepOptions: STEPS.map((k, i) => [k, fa(i + 1) + '. ' + META[k].title]),
            extraControls: '<label style="margin-inline-start:14px;">طول:</label><input type="range" id="' + pfx + 'A" min="1" max="6" value="4" style="width:90px;">' +
                '<label style="margin-inline-start:10px;">عرض:</label><input type="range" id="' + pfx + 'B" min="1" max="5" value="3" style="width:90px;">' +
                '<label style="margin-inline-start:10px;">ارتفاع:</label><input type="range" id="' + pfx + 'C" min="1" max="4" value="2" style="width:90px;">',
            summary: ['حجم = تعداد مکعب‌های ریزِ جاگیری‌شده.', '$V = a\\times b\\times c$؛ هر لایه $a\\times b$ مکعب و در مجموع $c$ لایه.', 'حجم مکعب (ضلع $s$): $V=s^3$.'],
        });

        const canvas = document.getElementById(pfx + 'Canvas');
        const ctx = canvas.getContext('2d');

        function draw() {
            fit(canvas, 760, 320);
            ctx.clearRect(0, 0, cw(canvas), ch(canvas));
            const layers = (current === 'cube') ? 1 : (current === 'layer') ? 1 : (current === 'stack' || current === 'formula') ? c : c;
            const ux = Math.min(46, (cw(canvas) - 120) / (a + 1));
            const uy = ux * 0.62, uz = ux * 0.5;
            const ox = cw(canvas) / 2 - a * ux / 2, oy = ch(canvas) * 0.72;
            let count = 0;
            for (let z = 0; z < layers; z++) {
                for (let y = 0; y < b; y++) {
                    for (let x = 0; x < a; x++) {
                        count++;
                        const px = ox + x * ux + y * ux * 0.42;
                        const py = oy - z * uz - y * uy * 0.5;
                        // مکعب شبه‌سه‌بعدی: وجه بالا، وجه راست، وجه جلو
                        ctx.save();
                        ctx.fillStyle = 'rgba(96,165,250,' + (0.32 + z * 0.14) + ')';
                        ctx.strokeStyle = '#93c5fd';
                        ctx.lineWidth = 1.4;
                        ctx.beginPath();
                        ctx.moveTo(px, py);
                        ctx.lineTo(px + ux, py);
                        ctx.lineTo(px + ux + ux * 0.42, py - uy * 0.5);
                        ctx.lineTo(px + ux * 0.42, py - uy * 0.5);
                        ctx.closePath();
                        ctx.fill(); ctx.stroke();
                        ctx.fillStyle = 'rgba(59,130,246,.45)';
                        ctx.beginPath();
                        ctx.moveTo(px + ux, py);
                        ctx.lineTo(px + ux + ux * 0.42, py - uy * 0.5);
                        ctx.lineTo(px + ux + ux * 0.42, py - uy * 0.5 - uz);
                        ctx.lineTo(px + ux, py - uz);
                        ctx.closePath();
                        ctx.fill(); ctx.stroke();
                        ctx.fillStyle = 'rgba(147,197,253,.5)';
                        ctx.beginPath();
                        ctx.moveTo(px, py);
                        ctx.lineTo(px + ux, py);
                        ctx.lineTo(px + ux, py - uz);
                        ctx.lineTo(px, py - uz);
                        ctx.closePath();
                        ctx.fill(); ctx.stroke();
                        ctx.restore();
                    }
                }
            }
            const label = (current === 'cube') ? '۱ مکعب ریز = ۱ واحد حجم'
                : (current === 'layer') ? 'یک لایه: ' + ltr(fa(a) + ' × ' + fa(b) + ' = ' + fa(a * b)) + ' مکعب'
                : 'لایه‌ها: ' + fa(layers) + ' — مکعب‌ها: ' + ltr(fa(a * b * layers));
            lbl(ctx, label, cw(canvas) / 2, 26, { size: 16, color: '#93c5fd', bold: true });
            if (current === 'formula' || current === 'play') {
                lbl(ctx, ltr('V = ' + fa(a) + ' × ' + fa(b) + ' × ' + fa(c) + ' = ' + fa(a * b * c)), cw(canvas) / 2, ch(canvas) - 16, { size: 17, color: '#facc15', bold: true });
            }
        }

        function wireSliders() {
            const sa = document.getElementById(pfx + 'A'), sb = document.getElementById(pfx + 'B'), sc = document.getElementById(pfx + 'C');
            if (sa) sa.addEventListener('input', () => { a = +sa.value; draw(); });
            if (sb) sb.addEventListener('input', () => { b = +sb.value; draw(); });
            if (sc) sc.addEventListener('input', () => { c = +sc.value; draw(); });
        }

        function render() {
            narrate(pfx, STEPS.indexOf(current), STEPS, META);
            draw();
        }
        const api = {
            move(d) { current = STEPS[Math.min(STEPS.length - 1, Math.max(0, STEPS.indexOf(current) + d))]; render(); },
            pick(k) { if (STEPS.includes(k)) { current = k; render(); } },
            reset() { current = 'cube'; render(); },
        };
        wireControls(pfx, api);
        wireSliders();
        render();
        canvas._proofRedraw = draw; /* راند ۱۳: جای شنوندهٔ window — بدون نشتی */
    };

    /* ================================================================
     *  ۸) g7power — توان و جذر؛ راز توان صفر
     * ================================================================ */

    R.renderers.g7power = function (container) {
        const pfx = 'g7pw';
        const STEPS = ['repeat', 'ten', 'pattern', 'zero', 'sqrt'];
        const META = {
            repeat: { title: 'توان = ضرب تکراری', lines: [
                { text: '$2^4$ یعنی چهار تا ۲ در هم ضرب شود: $2\\times2\\times2\\times2=16$.' },
                { text: 'عدد پایین (پایه) چه چیزی ضرب می‌شود؛ عدد بالا (توان) چند بار.' },
            ], formula: '$2^4 = 2 \\times 2 \\times 2 \\times 2 = 16$' },
            ten: { title: 'توان‌های ۱۰؛ ماشین صفرها', lines: [
                { text: '$10^2=100$، $10^3=1000$… توان، تعداد صفرهای جلوی ۱ است!' },
                { text: 'برای همین اعداد بزرگ را راحت می‌نویسیم و می‌خوانیم.' },
            ], formula: '$10^n = 1\\underbrace{00\\dots0}_{n}$' },
            pattern: { title: 'جدول را ادامه بده', lines: [
                { text: 'از $3^4$ تا $3^1$: هر بار تقسیم بر ۳. جدول سمت راست را دنبال کن.' },
                { text: 'الگوی تقسیم، پایین‌تر از توان ۱ هم ادامه دارد…' },
            ], formula: '$81 \\xrightarrow{\\div 3} 27 \\xrightarrow{\\div 3} 9 \\xrightarrow{\\div 3} 3$' },
            zero: { title: 'راز $a^0=1$', lines: [
                { text: 'اگر الگوی «تقسیم بر ۳» را ادامه دهیم: $3^1=3$، پس $3^0=3\\div3=1$!' },
                { text: 'برای هر پایهٔ غیرصفر همین جواب می‌آید: $a^0=1$ — جادو نبود، الگو بود!' },
            ], formula: '$a^0 = 1 \\quad (a \\neq 0)$' },
            sqrt: { title: 'جذر؛ عمل برعکس توان ۲', lines: [
                { text: '$7^2=49$ پس جذرِ ۴۹ یعنی ۷: «چه عددی خودش را در خودش ضرب کند تا ۴۹ شود؟»' },
                { text: 'جذر عددهای ۱، ۴، ۹، ۱۶، ۲۵، ۳۶، ۴۹، ۶۴، ۸۱، ۱۰۰ را حفظ کن — کلید میان‌بُر است!' },
            ], formula: '$\\sqrt{49} = 7 \\quad \\text{چون} \\quad 7^2 = 49$' },
        };

        let current = 'repeat';
        container.innerHTML = shell({
            pfx, icon: '⚡', title: 'توان و جذر؛ راز توان صفر',
            subtitle: 'فصل ۷ ریاضی هفتم — توان و جذر',
            intro: ['توان یعنی ضربِ تکراری، و جذر یعنی برگشتن به عقب! در این آزمایشگاه با جدول زنده می‌بینیم چرا $a^0=1$ است و جذر چه ربطی به مربع‌ها دارد.'],
            stepOptions: STEPS.map((k, i) => [k, fa(i + 1) + '. ' + META[k].title]),
            summary: ['$a^n$ = ضرب $n$ بارِ $a$ در خودش.', 'توان‌های ۱۰ تعداد صفرها را می‌سازند.', '$a^0=1$ برای هر $a\\neq0$ — از روی الگوی تقسیم.', 'جذر، برعکسِ مربع کردن است: $\\sqrt{9^2}=9$.'],
        });

        const canvas = document.getElementById(pfx + 'Canvas');
        const ctx = canvas.getContext('2d');

        function draw() {
            fit(canvas, 760, 300);
            ctx.clearRect(0, 0, cw(canvas), ch(canvas));
            const cx = cw(canvas) / 2;
            if (current === 'repeat' || current === 'ten') {
                const rows = current === 'repeat'
                    ? [['2⁴', '۱۶'], ['2³', '۸'], ['2²', '۴'], ['2¹', '۲']]
                    : [['10⁴', '۱۰٬۰۰۰'], ['10³', '۱٬۰۰۰'], ['10²', '۱۰۰'], ['10¹', '۱۰']];
                rows.forEach((r, i) => {
                    const y = 50 + i * 56;
                    ctx.save();
                    ctx.strokeStyle = '#334155'; ctx.lineWidth = 1.5;
                    ctx.strokeRect(cx - 180, y, 150, 44);
                    ctx.strokeRect(cx - 30, y, 210, 44);
                    ctx.restore();
                    lbl(ctx, r[0], cx - 105, y + 22, { size: 19, color: '#facc15', bold: true });
                    lbl(ctx, r[1], cx + 75, y + 22, { size: 18, color: '#e2e8f0' });
                });
            } else {
                // الگوی تقسیم بر ۳ تا توان صفر + جذر
                const vals = [[4, 81], [3, 27], [2, 9], [1, 3], [0, 1]];
                vals.forEach((v, i) => {
                    const y = 44 + i * 52;
                    ctx.save();
                    ctx.strokeStyle = (v[0] === 0) ? '#4ade80' : '#334155';
                    ctx.lineWidth = (v[0] === 0) ? 2.4 : 1.5;
                    ctx.strokeRect(cx - 180, y, 150, 42);
                    ctx.strokeRect(cx - 30, y, 210, 42);
                    ctx.restore();
                    lbl(ctx, '3' + ['⁰', '¹', '²', '³', '⁴'][v[0]], cx - 105, y + 21, { size: 19, color: v[0] === 0 ? '#4ade80' : '#facc15', bold: true });
                    lbl(ctx, fa(v[1]), cx + 75, y + 21, { size: 18, color: v[0] === 0 ? '#4ade80' : '#e2e8f0', bold: v[0] === 0 });
                    if (i < 4) lbl(ctx, '÷۳', cx - 187, y + 47, { size: 12, color: '#94a3b8' });
                });
                if (current === 'sqrt') {
                    lbl(ctx, '√۴۹ = ۷   √۶۴ = ۸   √۱۰۰ = ۱۰', cx, ch(canvas) - 14, { size: 16, color: '#86efac', bold: true });
                } else {
                    lbl(ctx, 'الگو ادامه پیدا کند ⇒ ۳⁰ = ۱', cx, ch(canvas) - 14, { size: 16, color: '#4ade80', bold: true });
                }
            }
        }

        function render() {
            narrate(pfx, STEPS.indexOf(current), STEPS, META);
            draw();
        }
        const api = {
            move(d) { current = STEPS[Math.min(STEPS.length - 1, Math.max(0, STEPS.indexOf(current) + d))]; render(); },
            pick(k) { if (STEPS.includes(k)) { current = k; render(); } },
            reset() { current = 'repeat'; render(); },
        };
        wireControls(pfx, api);
        render();
        canvas._proofRedraw = draw; /* راند ۱۳: جای شنوندهٔ window — بدون نشتی */
    };

    /* ================================================================
     *  ۹) g7vector — جمع بردارها؛ پرواز جعبه
     * ================================================================ */

    R.renderers.g7vector = function (container) {
        const pfx = 'g7vc';
        const STEPS = ['story', 'leg1', 'leg2', 'net', 'tri', 'any'];
        const META = {
            story: { title: 'جعبهٔ پست چه مسیری می‌رود؟', lines: [
                { text: 'پیک اول جعبه را ۴۰ متر به سمت شرق می‌برد، بعد پیک دوم ۳۰ متر به سمت شمال.' },
                { text: 'جعبه در مجموع کجا نسبت به نقطهٔ شروع قرار دارد؟ این یعنی «جمع بردارها».' },
            ], formula: '\\vec{a}=(40,\\;0), \\quad \\vec{b}=(0,\\;30)' },
            leg1: { title: 'پاره‌خط جهت‌دار اول', lines: [
                { text: 'بردار یعنی پاره‌خط جهت‌دار: «چه‌قدر» و «به کدام سمت».' },
                { text: 'بردار اول: ۴۰ متر شرق — فلش افقی به راست.' },
            ], formula: '\\vec{a}: \\text{طول}=40,\\; \\text{جهت}=\\text{شرق}' },
            leg2: { title: 'پاره‌خط جهت‌دار دوم', lines: [
                { text: 'از سر فلش اول، فلش دوم را بکش: ۳۰ متر شمال (بالا).' },
                { text: 'جمع بردارها یعنی «سر به دُم» چیدن فلش‌ها.' },
            ], formula: '\\vec{b}: \\text{طول}=30,\\; \\text{جهت}=\\text{شمال}' },
            net: { title: 'جابه‌جایی کل', lines: [
                { text: 'از شروع تا پایان، یک فلش بزرگ بکش: جعبه ۵۰ متر از شروع فاصله دارد.' },
                { text: '$40^2+30^2=50^2$ — سه‌ضلعیِ مشهور ۳۰-۴۰-۵۰!' },
            ], formula: '|\\vec{a}+\\vec{b}| = \\sqrt{40^2+30^2} = 50' },
            tri: { title: 'روش مثلث', lines: [
                { text: 'دو فلش سر به دُم + فلش جمع = یک مثلث. به این می‌گویند جمع مثلثی بردارها.' },
                { text: 'جمع بردارها جابه‌جایی ندارد: $\\vec{a}+\\vec{b}=\\vec{b}+\\vec{a}$.' },
            ], formula: '\\vec{a}+\\vec{b} = \\vec{b}+\\vec{a}' },
            any: { title: 'آزمایش کن!', lines: [
                { text: 'با لغزنده‌ها مختصات دو بردار را عوض کن و نتیجه را زنده ببین.' },
                { text: 'جمع بردارها = جمع مختصات‌ها: $(x_1+x_2,\\;y_1+y_2)$.' },
            ], formula: '(a_1+a_2,\\; b_1+b_2)' },
        };

        let current = 'story';
        /* راند ۱۳: بردارها همان مقدار اولیهٔ لغزنده‌ها (شمال = مثبت) —
           قبلاً منفی بودند و هر دو پیکان رو به جنوب می‌رفتند! */
        let ax = 200, ay = 110, bx = -60, by = 160;
        container.innerHTML = shell({
            pfx, icon: '🧭', title: 'جمع بردارها؛ پرواز جعبه',
            subtitle: 'فصل ۸ ریاضی هفتم — بردار و مختصات',
            intro: ['بردار یعنی «اندازه + جهت». دو مسیر پشت سر هم را با هم جمع می‌کنیم تا جابه‌جایی کل پیدا شود — با روش مثلث که همان جمع سر به دُم است!'],
            stepOptions: STEPS.map((k, i) => [k, fa(i + 1) + '. ' + META[k].title]),
            extraControls: '<label style="margin-inline-start:14px;">بردار ۱ (افقی):</label><input type="range" id="' + pfx + 'AX" min="-220" max="220" value="200" style="width:96px;">' +
                '<label style="margin-inline-start:10px;">بردار ۱ (عمودی):</label><input type="range" id="' + pfx + 'AY" min="-160" max="160" value="110" style="width:96px;">' +
                '<label style="margin-inline-start:10px;">بردار ۲ (افقی):</label><input type="range" id="' + pfx + 'BX" min="-220" max="220" value="-60" style="width:96px;">' +
                '<label style="margin-inline-start:10px;">بردار ۲ (عمودی):</label><input type="range" id="' + pfx + 'BY" min="-160" max="160" value="160" style="width:96px;">',
            summary: ['بردار = پاره‌خط جهت‌دار: طول و جهت دارد.', 'جمع سر به دُم (روش مثلث) = جمع مختصات‌ها.', 'جمع بردارها جابه‌جایی ندارد؛ ترتیب مهم نیست.'],
        });

        const canvas = document.getElementById(pfx + 'Canvas');
        const ctx = canvas.getContext('2d');

        function draw() {
            fit(canvas, 760, 340);
            ctx.clearRect(0, 0, cw(canvas), ch(canvas));
            const ox = cw(canvas) / 2, oy = ch(canvas) / 2 + 20;
            const sx = 0.72; // مقیاس
            // شبکهٔ ملایم
            ctx.save();
            ctx.strokeStyle = 'rgba(148,163,184,.14)';
            ctx.lineWidth = 1;
            for (let gx = 20; gx < cw(canvas); gx += 40) { seg(ctx, gx, 0, gx, ch(canvas), 'rgba(148,163,184,.14)', 1); }
            for (let gy = 20; gy < ch(canvas); gy += 40) { seg(ctx, 0, gy, cw(canvas), gy, 'rgba(148,163,184,.14)', 1); }
            ctx.restore();
            // محورها
            seg(ctx, 16, oy, cw(canvas) - 16, oy, 'rgba(148,163,184,.5)', 1.6);
            seg(ctx, ox, 16, ox, ch(canvas) - 16, 'rgba(148,163,184,.5)', 1.6);
            const A = { x: ox + ax * sx, y: oy - ay * sx };
            const B = { x: A.x + bx * sx, y: A.y - by * sx };
            if (current === 'story' || current === 'leg1' || current === 'leg2' || current === 'net' || current === 'tri' || current === 'any') {
                const showA = current !== 'leg2';
                const showB = ['leg2', 'net', 'tri', 'any'].includes(current);
                if (showA) arrow(ctx, ox, oy, A.x, A.y, '#f87171', 3.2);
                if (showB) arrow(ctx, A.x, A.y, B.x, B.y, '#60a5fa', 3.2);
                // جابه‌جایی کل
                if (current === 'net' || current === 'tri' || current === 'any') {
                    arrow(ctx, ox, oy, B.x, B.y, '#4ade80', 3.6);
                }
                dot(ctx, ox, oy, 6, '#e2e8f0');
                dot(ctx, B.x, B.y, 6, '#86efac');
                lbl(ctx, 'شروع', ox - 26, oy + 16, { size: 12, color: '#cbd5e1' });
                lbl(ctx, 'پایان', B.x + 26, B.y - 12, { size: 12, color: '#86efac' });
                if (current === 'net' || current === 'any') {
                    const d = Math.round(Math.hypot(ax + bx, ay + by) / 5);
                    lbl(ctx, 'جابه‌جایی کل ≈ ' + ltr(fa(d)) + ' متر', cx, 24, { size: 15, color: '#4ade80', bold: true });
                }
            }
        }

        function wireSliders() {
            const ids = [['AX', 'ax'], ['AY', 'ay'], ['BX', 'bx'], ['BY', 'by']];
            ids.forEach(([suffix, key]) => {
                const el = document.getElementById(pfx + suffix);
                if (el) el.addEventListener('input', () => {
                    const v = +el.value;
                    if (key === 'ax') ax = v;
                    if (key === 'ay') ay = v;
                    if (key === 'bx') bx = v;
                    if (key === 'by') by = v;
                    draw();
                });
            });
        }

        function render() {
            narrate(pfx, STEPS.indexOf(current), STEPS, META);
            draw();
        }
        const api = {
            move(d) { current = STEPS[Math.min(STEPS.length - 1, Math.max(0, STEPS.indexOf(current) + d))]; render(); },
            pick(k) { if (STEPS.includes(k)) { current = k; render(); } },
            reset() { current = 'story'; render(); },
        };
        wireControls(pfx, api);
        wireSliders();
        render();
        canvas._proofRedraw = draw; /* راند ۱۳: جای شنوندهٔ window — بدون نشتی */
    };

})();
