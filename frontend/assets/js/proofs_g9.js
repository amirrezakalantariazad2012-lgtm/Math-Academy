/**
 * proofs_g9.js — اثبات‌های تعاملی اختصاصی پایهٔ نهم (ریاضی نهم چاپ ۱۴۰۴)
 * راند ۷ — پلاگین برای پنل «اثبات‌ها»؛ از طریق window.ProofsExtra بارگذاری می‌شود.
 *
 * فصل‌ها: ۱ مجموعه‌ها، ۲ عددهای حقیقی، ۳ استدلال و اثبات در هندسه، ۴ توان و ریشه،
 *         ۵ عبارت‌های جبری، ۶ خط و معادلهٔ خط، ۷ عبارت‌های گویا، ۸ حجم و مساحت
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

    // ایزوله‌سازی LTR برای برچسب‌های بوم — جلوگیری از وارونه شدن فرمول‌ها و درجه‌ها
    const LRM = '\u200E';
    function ltr(s) { return LRM + String(s) + LRM; }

    function cw(c) { return c._cssW || c.width; }
    function ch(c) { return c._cssH || c.height; }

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
    function norm(x, y) { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; }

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
        let t = String(text == null ? '' : text);
        if (/[°=×÷²³π√∠△∈∉∪∩⊆]/.test(t) && t.indexOf(LRM) === -1) {
            t = ltr(t);
        }
        ctx.save();
        ctx.fillStyle = opts.color || '#dbeafe';
        ctx.font = (opts.bold ? 'bold ' : '') + (opts.size || 15) + 'px Vazirmatn, Tahoma, sans-serif';
        ctx.textAlign = opts.align || 'center';
        ctx.textBaseline = opts.baseline || 'middle';
        ctx.fillText(t, x, y);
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

    // قوس زاویه از پهلوهای v→p1 و v→p2 (زاویهٔ داخلی کوچک)
    function angleArc(ctx, v, p1, p2, radius, fill, color) {
        const a1 = Math.atan2(p1.y - v.y, p1.x - v.x);
        const a2 = Math.atan2(p2.y - v.y, p2.x - v.x);
        let diff = a2 - a1;
        while (diff <= -Math.PI) diff += 2 * Math.PI;
        while (diff > Math.PI) diff -= 2 * Math.PI;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(v.x, v.y);
        ctx.arc(v.x, v.y, radius, a1, a1 + diff, diff < 0);
        ctx.closePath();
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        if (color) { ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.stroke(); }
        ctx.restore();
        return a1 + diff / 2;
    }

    // نشان زاویهٔ قائمه در رأس v بین دو ضلع سمت p1 و p2
    function rightAngleMark(ctx, v, p1, p2, size, color) {
        const u1 = norm(p1.x - v.x, p1.y - v.y);
        const u2 = norm(p2.x - v.x, p2.y - v.y);
        poly(ctx, [
            { x: v.x + u1.x * size, y: v.y + u1.y * size },
            { x: v.x + (u1.x + u2.x) * size, y: v.y + (u1.y + u2.y) * size },
            { x: v.x + u2.x * size, y: v.y + u2.y * size },
        ], null, color || '#fde68a', 1.5);
    }

    /* ================================================================
     *  فهرست موضوع‌ها (کارت‌های پنل اثبات‌ها)
     * ================================================================ */

    R.topics.push(
        { id: 'g9sets', icon: '🧺', title: 'مجموعه‌ها و نمودار ون', description: 'عضوها را با کلیک جابه‌جا کن و اجتماع، اشتراک، تفاضل و احتمال مجموعه‌ها را زنده ببین!', grades: ['9'], badge: 'پایهٔ نهم' },
        { id: 'g9surd', icon: '🌀', title: 'عددهای گنگ روی محور', description: '√۲ را با مثلث‌های چرخان بساز؛ با اثبات نقض، گنگ بودنش را ثابت کن و حلزون تئودوروس را بچرخان.', grades: ['9'], badge: 'پایهٔ نهم' },
        { id: 'g9congruent', icon: '🔺', title: 'سه حالت هم‌نهشتی مثلث‌ها', description: 'SSS، SAS و ASA را با اسلایدر امتحان کن و کشف کن چرا SSA مثلث را یکتا نمی‌کند!', grades: ['9'], badge: 'پایهٔ نهم' },
        { id: 'g9similar', icon: '🔍', title: 'تشابه و بزرگ‌نمایی', description: 'با ضریب k بزرگش کن: ضلع‌ها ×k، محیط ×k و مساحت ×k² — همه زنده!', grades: ['9'], badge: 'پایهٔ نهم' },
        { id: 'g9powers', icon: '⚡', title: 'قوانین توان صحیح', description: 'از دسته‌های ضرب تا راز توان صفر، توان منفی و نماد علمی — با جدول‌های زنده.', grades: ['9'], badge: 'پایهٔ نهم' },
        { id: 'g9identity', icon: '🟩', title: 'اتحادها با مدل مساحت', description: 'مربع (a+b)² را رنگ‌آمیزی کن و اتحاد مزدوج را با بریدن و چیدن کاغذ ببین.', grades: ['9'], badge: 'پایهٔ نهم' },
        { id: 'g9line', icon: '📈', title: 'خط و شیب', description: 'شیب و عرض از مبدأ را با اسلایدر بکش و معادلهٔ y=mx+b را زنده بساز.', grades: ['9'], badge: 'پایهٔ نهم' },
        { id: 'g9solid', icon: '🧊', title: 'حجم هرم و استوانه', description: 'آبِ استوانهٔ پر را در ۳ هرم هم‌قاعده بریز و راز عدد ⅓ را با چشم ببین!', grades: ['9'], badge: 'پایهٔ نهم' },
    );

    /* ================================================================
     *  ماژول ۱ — g9sets: مجموعه‌ها و نمودار ون (فصل ۱)
     * ================================================================ */

    R.renderers.g9sets = function (container) {
        const pfx = 'vset';
        const BW = 640, BH = 430;

        container.innerHTML = shell({
            pfx: pfx,
            icon: '🧺',
            title: 'مجموعه‌ها و نمودار ون',
            subtitle: 'فصل ۱ کتاب ریاضی نهم — با کلیک روی عضوها، اجتماع، اشتراک، تفاضل و احتمال را کشف کن.',
            intro: [
                'مجموعه یعنی دسته‌ای از شیءهای <strong>کاملاً مشخص</strong>؛ مثلاً «اعداد زوج کوچک‌تر از ۱۰». به هر شیء، <strong>عضو</strong> می‌گوییم و می‌نویسیم $2 \\in A$ و می‌خوانیم «۲ عضو مجموعهٔ A است». اگر عضو نباشد می‌نویسیم $5 \\notin A$.',
                'برای دیدن مجموعه‌ها، هر مجموعه را یک دایره می‌کشیم؛ به این شکل <strong>نمودار ون</strong> می‌گویند. جایی که دو دایره روی هم می‌افتد، خانهٔ عضوهای مشترک است — یعنی <strong>اشتراک</strong>!',
                '🎮 در این آزمایشگاه روی هر عدد کلیک کن تا عضویتش عوض شود: فقط $A$ ← فقط $B$ ← هر دو ← بیرون از هر دو. شمارنده‌ها و رنگ‌ها همیشه با تو همگام‌اند!',
            ],
            stepOptions: [
                ['intro', '① آشنایی با مجموعه‌ها'],
                ['member', '② عضویت: ∈ و ∉'],
                ['union', '③ اجتماع: A∪B'],
                ['inter', '④ اشتراک: A∩B'],
                ['diff', '⑤ تفاضل: A−B'],
                ['prob', '⑥ احتمال مجموعه‌ها'],
                ['summary', '⑦ جمع‌بندی'],
            ],
            extraControls: '<span style="font-size:13px; opacity:.75;">👆 کلیک روی هر عدد: A ← B ← هر دو ← بیرون</span>',
            summary: [
                '<strong>اجتماع</strong> $A \\cup B$ یعنی همهٔ عضوهایی که دست‌کم در یکی از دو مجموعه‌اند؛ <strong>اشتراک</strong> $A \\cap B$ یعنی عضوهای مشترک؛ و <strong>تفاضل</strong> $A - B$ یعنی عضوهایی که در A هستند ولی در B نیستند.',
                'فرمول طلایی شمارش: $n(A \\cup B) = n(A) + n(B) - n(A \\cap B)$ — دقت کن عضوهای مشترک اگر فرمول را نبندیم دو بار شمرده می‌شوند!',
                'احتمال مجموعه‌ها: اگر یکی از عضوهای $U$ را شانسی انتخاب کنیم، $P(A \\cup B) = \\frac{n(A \\cup B)}{n(U)}$ و به‌طور کلی $P(A \\cup B) = P(A) + P(B) - P(A \\cap B)$.',
                '💡 یک چالش دوئولینگویی: طوری کلیک کن که $n(A \\cap B) = 0$ شود؛ آن‌وقت می‌گوییم دو مجموعه «مختلف‌العضو»اند و فرمول اجتماع ساده‌تر می‌شود!',
            ],
        });

        // ---------- وضعیت ----------
        const DEFAULT_MEM = { 1: 'A', 2: 'A', 3: 'both', 4: 'both', 5: 'B', 6: 'B', 7: 'none', 8: 'none' };
        const mem = Object.assign({}, DEFAULT_MEM);
        const NEXT_STATE = { A: 'B', B: 'both', both: 'none', none: 'A' };
        const SLOTS = {
            A: [[168, 138], [148, 205], [168, 272], [212, 104]],
            B: [[472, 138], [492, 205], [472, 272], [428, 104]],
            both: [[320, 158], [320, 246], [320, 202]],
            none: [[110, 386], [230, 386], [350, 386], [470, 386], [560, 386]],
        };
        const CIRC_A = { x: 240, y: 205, r: 118 };
        const CIRC_B = { x: 400, y: 205, r: 118 };

        function counts() {
            let nA = 0, nB = 0, nI = 0, nOut = 0;
            for (const k in mem) {
                if (mem[k] === 'A') nA++;
                else if (mem[k] === 'B') nB++;
                else if (mem[k] === 'both') { nA++; nB++; nI++; }
                else nOut++;
            }
            return { nA: nA, nB: nB, nI: nI, nOut: nOut, nUnion: 8 - nOut };
        }

        function elemPos(num, c) {
            const list = SLOTS[c];
            const peers = Object.keys(mem).filter(k => mem[k] === c);
            const i = peers.indexOf(String(num));
            const s = list[((i % list.length) + list.length) % list.length];
            return { x: s[0], y: s[1] };
        }

        // ---------- متن مراحل ----------
        const STEPS = ['intro', 'member', 'union', 'inter', 'diff', 'prob', 'summary'];

        const STEP_META = {
            intro: {
                title: 'آشنایی با مجموعه‌ها',
                formula: 'مجموعه = دسته‌ای از عضوهای کاملاً مشخص',
                lines: () => [
                    { text: 'هر دایره یک مجموعه است؛ نارنجی‌ها عضو $A$ و صورتی‌ها عضو $B$ هستند و بنفش‌ها عضو هر دو!', strong: true },
                    { text: 'کادر بزرگ، مجموعهٔ شمول $U$ است: همهٔ ۸ عدد داخل آن زندگی می‌کنند.', accent: true },
                    { text: 'روی هر عدد کلیک کن و ببین در نمودار ون چطور جابه‌جا می‌شود.' },
                ],
            },
            member: {
                title: 'عضویت: ∈ و ∉',
                formula: function () {
                    const c = counts();
                    return '$n(A) = ' + c.nA + '$ ، $n(B) = ' + c.nB + '$ ، $n(A \\cap B) = ' + c.nI + '$';
                },
                lines: function () {
                    const c = counts();
                    return [
                        { text: 'اگر عددی داخل دایرهٔ A باشد می‌نویسیم $x \\in A$ و اگر نباشد $x \\notin A$.', strong: true },
                        { text: 'عضوهای مشترک دقیقاً در ناحیهٔ روی‌هم‌افتادگی دو دایره می‌نشینند؛ این ناحیه همان $A \\cap B$ است.', accent: true },
                        { text: 'الان ' + fa(c.nI) + ' عضو مشترک داریم و ' + fa(c.nOut) + ' عضو هم بیرون از هر دو مجموعه است.' },
                    ];
                },
            },
            union: {
                title: 'اجتماع: A∪B',
                formula: function () {
                    const c = counts();
                    return '$n(A \\cup B) = n(A) + n(B) - n(A \\cap B) = ' + c.nA + ' + ' + c.nB + ' - ' + c.nI + ' = ' + c.nUnion + '$';
                },
                lines: function () {
                    const c = counts();
                    return [
                        { text: 'اجتماع یعنی همهٔ عضوهایی که دست‌کم در یکی از دو مجموعه‌اند: «A یا B».', strong: true },
                        { text: 'روی بوم کل دو دایره رنگی شده؛ فقط عضوهای بیرون از دایره‌ها در اجتماع نیستند.', accent: true },
                        { text: 'چرا فرمول منهای اشتراک؟ چون عضوهای مشترک در $n(A)$ و $n(B)$ دو بار شمرده شده‌اند. الان: $' + c.nA + ' + ' + c.nB + ' - ' + c.nI + ' = ' + c.nUnion + '$' },
                    ];
                },
            },
            inter: {
                title: 'اشتراک: A∩B',
                formula: function () {
                    const c = counts();
                    return '$n(A \\cap B) = ' + c.nI + '$';
                },
                lines: function () {
                    const c = counts();
                    const out = [
                        { text: 'اشتراک یعنی «A و B» با هم: فقط عضوهایی که هم در A و هم در B هستند.', strong: true },
                        { text: 'ناحیهٔ رنگی روی بوم، همان لنز وسط است؛ هر عددی که بیرون لنز باشد در اشتراک نیست.', accent: true },
                    ];
                    if (c.nI === 0) {
                        out.push({ text: 'الان اشتراک تهی است: $A \\cap B = \\varnothing$ — به چنین مجموعه‌هایی «مختلف‌العضو» می‌گوییم. 🎉', strong: true });
                    } else {
                        out.push({ text: 'اگر طوری کلیک کنی که هیچ عضوی در لنز نماند، اشتراک تهی می‌شود: $A \\cap B = \\varnothing$.' });
                    }
                    return out;
                },
            },
            diff: {
                title: 'تفاضل: A−B',
                formula: function () {
                    const c = counts();
                    return '$n(A - B) = n(A) - n(A \\cap B) = ' + c.nA + ' - ' + c.nI + ' = ' + (c.nA - c.nI) + '$ ، $n(B - A) = ' + (c.nB - c.nI) + '$';
                },
                lines: function () {
                    const c = counts();
                    return [
                        { text: 'تفاضل $A - B$ یعنی عضوهایی که در A هستند ولی در B نیستند — ناحیهٔ رنگی روی بوم.', strong: true },
                        { text: 'دقت کن $A - B$ و $B - A$ معمولاً برابر نیستند؛ آن‌ها دو ناحیهٔ روبه‌روی هم‌اند. الان: ' + fa(c.nA - c.nI) + ' عضو در $A-B$ و ' + fa(c.nB - c.nI) + ' عضو در $B-A$.', accent: true },
                        { text: 'عضوهای مشترک در هیچ‌کدام از دو تفاضل نمی‌آیند؛ آن‌ها فقط در اشتراک زندگی می‌کنند.' },
                    ];
                },
            },
            prob: {
                title: 'احتمال مجموعه‌ها',
                formula: function () {
                    const c = counts();
                    return '$P(A \\cup B) = \\frac{' + c.nUnion + '}{8} = ' + Math.round(c.nUnion / 8 * 100) + '\\\\%$';
                },
                lines: function () {
                    const c = counts();
                    return [
                        { text: 'یکی از ۸ عضو $U$ را شانسی انتخاب می‌کنیم؛ به هر عضو شانس برابر می‌دهیم.', strong: true },
                        { text: 'احتمال اینکه عدد انتخاب‌شده در $A \\cup B$ باشد، نسبت عضوهای اجتماع به کل است: $\\frac{' + c.nUnion + '}{8}$ یعنی حدود ' + fa(Math.round(c.nUnion / 8 * 100)) + '٪.', accent: true },
                        { text: 'قانون کلی احتمال: $P(A \\cup B) = P(A) + P(B) - P(A \\cap B)$. الان: $\\frac{' + c.nA + '}{8} + \\frac{' + c.nB + '}{8} - \\frac{' + c.nI + '}{8} = \\frac{' + c.nUnion + '}{8}$' },
                        { text: 'کلیک کن و ببین احتمال‌ها چطور زنده عوض می‌شوند!' },
                    ];
                },
            },
            summary: {
                title: 'جمع‌بندی نمودار ون',
                formula: '$n(A \\cup B) = n(A) + n(B) - n(A \\cap B)$',
                lines: () => [
                    { text: 'اجتماع = «یا»، اشتراک = «و»، تفاضل = «در A ولی نه در B».', strong: true },
                    { text: 'همیشه برقرار است: $n(A \\cup B) + n(A \\cap B) = n(A) + n(B)$.', accent: true },
                    { text: 'احتمال هم از همین می‌آید: $P(A \\cup B) = P(A) + P(B) - P(A \\cap B)$ — برای دو رویداد در یک آزمایش شانسی.' },
                    { text: '🏆 امتیاز گرفتی! حالا اگر دوست داری سخت‌ترش را امتحان کنی، سه مجموعه را با دو دایرهٔ تو در تو شبیه‌سازی کن.' },
                ],
            },
        };

        // ---------- ترسیم ----------
        const COLORS = {
            A: '#f59e0b', B: '#ec4899', both: '#8b5cf6', none: '#64748b',
        };

        function draw() {
            const canvas = document.getElementById(pfx + 'Canvas');
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            const sc = fit(canvas, BW, BH).scale;
            ctx.setTransform(sc, 0, 0, sc, 0, 0);
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, BW, BH);

            const step = STEPS[idx];
            const c = counts();

            // کادر مجموعهٔ شمول U
            ctx.strokeStyle = 'rgba(148,163,184,0.8)';
            ctx.lineWidth = 2;
            ctx.strokeRect(14, 14, BW - 28, BH - 28);
            lbl(ctx, 'U', BW - 34, 32, { color: '#94a3b8', bold: true, size: 18 });
            if (step === 'prob') {
                lbl(ctx, 'n(U) = ۸', 74, 32, { color: '#94a3b8', bold: true, size: 14 });
            }

            // رنگ‌آمیزی ناحیهٔ فعال
            const pathCircle = function (cc) {
                ctx.beginPath();
                ctx.arc(cc.x, cc.y, cc.r, 0, 2 * Math.PI);
            };
            if (step === 'union' || step === 'prob') {
                ctx.save();
                ctx.beginPath();
                ctx.arc(CIRC_A.x, CIRC_A.y, CIRC_A.r, 0, 2 * Math.PI);
                ctx.arc(CIRC_B.x, CIRC_B.y, CIRC_B.r, 0, 2 * Math.PI);
                ctx.fillStyle = 'rgba(99,102,241,0.32)';
                ctx.fill();
                ctx.restore();
            } else if (step === 'inter') {
                ctx.save();
                pathCircle(CIRC_A);
                ctx.clip();
                pathCircle(CIRC_B);
                ctx.fillStyle = 'rgba(168,85,247,0.5)';
                ctx.fill();
                ctx.restore();
            } else if (step === 'diff') {
                pathCircle(CIRC_A);
                ctx.fillStyle = 'rgba(45,212,191,0.4)';
                ctx.fill();
                pathCircle(CIRC_B);
                ctx.fillStyle = '#0f172a';
                ctx.fill();
            }

            // دو دایره
            pathCircle(CIRC_A);
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = 3;
            ctx.stroke();
            pathCircle(CIRC_B);
            ctx.strokeStyle = '#ec4899';
            ctx.stroke();

            lbl(ctx, 'A', CIRC_A.x - CIRC_A.r + 24, CIRC_A.y - CIRC_A.r + 18, { color: '#fbbf24', bold: true, size: 20 });
            lbl(ctx, 'B', CIRC_B.x + CIRC_B.r - 24, CIRC_B.y - CIRC_B.r + 18, { color: '#f9a8d4', bold: true, size: 20 });

            if (step === 'inter') {
                lbl(ctx, 'A∩B', 320, 118, { color: '#e9d5ff', bold: true, size: 16 });
            }
            if (step === 'union') {
                lbl(ctx, 'A∪B', 320, 62, { color: '#c7d2fe', bold: true, size: 16 });
            }
            if (step === 'diff') {
                lbl(ctx, 'A−B', 165, 62, { color: '#99f6e4', bold: true, size: 16 });
            }

            // عضوها
            for (let n = 1; n <= 8; n++) {
                const st = mem[n];
                const p = elemPos(n, st);
                const col = COLORS[st];
                dot(ctx, p.x, p.y, 15, col, '#0f172a');
                lbl(ctx, fa(n), p.x, p.y + 1, { color: '#0f172a', bold: true, size: 15 });
            }

            // شمارنده‌ها
            lbl(ctx, 'n(A) = ' + fa(c.nA) + '   n(B) = ' + fa(c.nB) + '   n(A∩B) = ' + fa(c.nI), BW / 2, BH - 14, { color: '#94a3b8', size: 14, bold: true });

            canvas._proofRedraw = draw;
        }

        // ---------- ناوبری ----------
        let idx = 0;

        function goStep(i, silent) {
            idx = Math.max(0, Math.min(STEPS.length - 1, i));
            narrate(pfx, idx, STEPS, STEP_META);
            draw();
            if (!silent) {
                const nEl = document.getElementById(pfx + 'Narration');
                if (nEl && nEl.scrollIntoView) nEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }

        wireControls(pfx, {
            move: d => goStep(idx + d),
            pick: key => { const i = STEPS.indexOf(key); if (i >= 0) goStep(i, true); },
            reset: function () {
                for (const k in DEFAULT_MEM) mem[k] = DEFAULT_MEM[k];
                goStep(0);
            },
        });

        // کلیک روی عضوها
        const canvasEl = document.getElementById(pfx + 'Canvas');
        if (canvasEl) {
            canvasEl.addEventListener('click', function (e) {
                const rect = canvasEl.getBoundingClientRect();
                const x = (e.clientX - rect.left) * (BW / rect.width);
                const y = (e.clientY - rect.top) * (BH / rect.height);
                for (let n = 1; n <= 8; n++) {
                    const p = elemPos(n, mem[n]);
                    if (Math.hypot(x - p.x, y - p.y) <= 18) {
                        mem[n] = NEXT_STATE[mem[n]];
                        draw();
                        narrate(pfx, idx, STEPS, STEP_META);
                        return;
                    }
                }
            });
        }

        goStep(0, true);
    };

    /* ================================================================
     *  ماژول ۲ — g9surd: عددهای گنگ روی محور (فصل ۲)
     * ================================================================ */

    R.renderers.g9surd = function (container) {
        const pfx = 'vsur';
        const BW = 660, BH = 470;

        container.innerHTML = shell({
            pfx: pfx,
            icon: '🌀',
            title: 'عددهای گنگ روی محور',
            subtitle: 'فصل ۲ کتاب ریاضی نهم — اثبات گنگ بودن √۲ با نقض، ساخت هندسی روی محور و حلزون تئودوروس.',
            intro: [
                'عدد گویا عددی است که بتوان آن را به شکل $\\frac{p}{q}$ نوشت؛ یعنی نسبت دو عدد صحیح (با q مخالف صفر). مبنای ده‌دهیِ عددهای گویا یا <strong>تمام</strong> می‌شود یا <strong>تکراری</strong> است.',
                'اما همهٔ اعداد گویا نیستند! عددی مثل $\\sqrt{2}$ نمی‌تواند کسر باشد؛ به این‌ها <strong>عدد گنگ</strong> می‌گوییم — اعشارشان بی‌پایان و بدون هیچ تکراری است.',
                '🎮 در این ماژول اول قدم‌به‌قدم ثابت می‌کنیم $\\sqrt{2}$ گنگ است، بعد با مثلث قائم‌الزاویه و قوس پرگار، جای دقیقش را روی محور پیدا می‌کنیم و در پایان حلزون تئودوروس را تا $\\sqrt{5}$ می‌چرخانیم!',
            ],
            stepOptions: [
                ['rational', '① گویا یا گنگ؟'],
                ['assume', '② اثبات با نقض: فرض'],
                ['pEven', '③ نتیجهٔ اول: p زوج است'],
                ['qEven', '④ نتیجهٔ دوم: q هم زوج است'],
                ['contra', '⑤ تناقض! پس √۲ گنگ است'],
                ['build', '⑥ ساخت √۲ روی محور'],
                ['spiral', '⑦ حلزون تئودوروس تا √۵'],
                ['summary', '⑧ جمع‌بندی'],
            ],
            extraControls: '<span id="vsurNGrp" class="proof-controls" style="gap:8px; display:none;"><label>تعداد مثلث‌ها:</label><input id="vsurN" type="range" min="1" max="4" step="1" value="4" style="width:110px;"><span id="vsurNVal">تا √۵</span></span>',
            summary: [
                '<strong>اثبات با نقض</strong> یعنی: فرض کن خلاف حرفت درست باشد؛ اگر به تناقض برسی، فرضت باطل و حرفت درست است. با همین روش ثابت کردیم $\\sqrt{2}$ نمی‌تواند کسر باشد.',
                'هر عدد گویا روی محور یک نقطه دارد، ولی برعکس: بعضی نقطه‌های محور (مثل $\\sqrt{2}$ و $\\sqrt{3}$ و $\\pi$) هیچ کسر معادلی ندارند.',
                'با فیثاغورس می‌توان هر $\\sqrt{n}$ (برای n صحیح) را روی محور «ساخت»؛ حلزون تئودوروس همهٔ این ساخت‌ها را مثل یک زنجیرهٔ زیبا کنار هم می‌چیند.',
                '💡 نکتهٔ دوئولینگویی: $\\sqrt{4} = 2$ گویاست! گنگ بودن مربوط به ریشه‌های «نامربعی کامل» است.',
            ],
        });

        // ---------- کنترل‌ها ----------
        const SLIDER_N = document.getElementById('vsurN');
        const N_VAL = document.getElementById('vsurNVal');
        const GRP_N = document.getElementById('vsurNGrp');

        function spiralCount() {
            return Math.max(1, Math.min(4, Number(SLIDER_N && SLIDER_N.value) || 4));
        }
        function syncControls() {
            if (GRP_N) GRP_N.style.display = (STEPS[idx] === 'spiral') ? '' : 'none';
            if (N_VAL) N_VAL.textContent = 'تا ' + (spiralCount() >= 4 ? '√۵' : '√' + fa(spiralCount() + 1));
        }
        if (SLIDER_N) SLIDER_N.addEventListener('input', function () { syncControls(); draw(); });

        // ---------- متن مراحل ----------
        const STEPS = ['rational', 'assume', 'pEven', 'qEven', 'contra', 'build', 'spiral', 'summary'];

        const STEP_META = {
            rational: {
                title: 'گویا یا گنگ؟',
                formula: 'گویا: $\\frac{p}{q}$ — گنگ: نه گویا!',
                lines: () => [
                    { text: 'گویاها: $0.75 = \\frac{3}{4}$ (اعشار تمام) و $0.\\overline{3} = \\frac{1}{3}$ (اعشار تکراری).', strong: true },
                    { text: 'گنگ‌ها: $\\sqrt{2}$ و $\\pi$ — اعشارشان نه تمام می‌شود نه تکراری؛ هیچ کس نمی‌تواند آن را کسر بنویسد!', accent: true },
                    { text: 'روی بوم، محور را ببین: چند عدد گویا نشسته‌اند و $\\sqrt{2}$ (دایرهٔ توخالی) بین آن‌ها پنهان شده است.' },
                ],
            },
            assume: {
                title: 'اثبات با نقض — فرض',
                formula: 'فرض: $\\sqrt{2} = \\frac{p}{q}$ ⟹ $p^2 = 2q^2$',
                lines: () => [
                    { text: 'می‌خواهیم ثابت کنیم $\\sqrt{2}$ گنگ است. روش «نقض»: فرض می‌کنیم برعکسش درست باشد!', strong: true },
                    { text: 'فرض: $\\sqrt{2} = \\frac{p}{q}$ که p و q صحیح‌اند و کسر «ساده‌شده» است؛ یعنی p و q هیچ عامل مشترکی ندارند (مثلاً هر دو زوج نباشند).', accent: true },
                    { text: 'دو طرف را به توان ۲ می‌رسانیم: $2 = \\frac{p^2}{q^2}$ پس $p^2 = 2q^2$. این رابطه را در گام‌های بعدی زیر ذره‌بین می‌بریم!' },
                ],
            },
            pEven: {
                title: 'نتیجهٔ اول: p زوج است',
                formula: '$p^2 = 2q^2 \\Rightarrow p^2$ زوج $\\Rightarrow p$ زوج',
                lines: () => [
                    { text: 'از $p^2 = 2q^2$ نتیجه می‌شود $p^2$ مضرب ۲ است؛ یعنی $p^2$ زوج است.', strong: true },
                    { text: 'اما مربع هر عدد فرد، فرد است: $3^2 = 9$ ، $5^2 = 25$ ، $7^2 = 49$. پس اگر $p^2$ زوج باشد، خود p هم ناچار زوج است.', accent: true },
                    { text: 'نتیجه: می‌توانیم بنویسیم $p = 2k$ برای یک عدد صحیح k.' },
                ],
            },
            qEven: {
                title: 'نتیجهٔ دوم: q هم زوج است',
                formula: '$4k^2 = 2q^2 \\Rightarrow q^2 = 2k^2$',
                lines: () => [
                    { text: '$p = 2k$ را در $p^2 = 2q^2$ جای‌گذاری می‌کنیم: $(2k)^2 = 2q^2$ یعنی $4k^2 = 2q^2$.', strong: true },
                    { text: 'دو طرف را بر ۲ تقسیم می‌کنیم: $q^2 = 2k^2$ — دقیقاً همان داستان قبلی! پس $q^2$ زوج است و در نتیجه q هم زوج است: $q = 2m$.', accent: true },
                    { text: 'آهان! الان p و q هر دو زوج‌اند… یه لحظه، این با فرضمان چه می‌کند؟ 🤔' },
                ],
            },
            contra: {
                title: 'تناقض! پس فرض باطل است',
                formula: '$p$ و $q$ هر دو زوج $\\Rightarrow$ تناقض ⟹ $\\sqrt{2}$ گنگ',
                lines: () => [
                    { text: 'p زوج است و q هم زوج؛ پس هر دو بر ۲ بخش‌پذیرند و کسر $\\frac{p}{q}$ می‌توانست ساده‌تر شود!', strong: true },
                    { text: 'این دقیقاً ضد فرض «ساده‌شده بودن کسر» است — تناقض! ✘', accent: true },
                    { text: 'پس فرض باطل بود و حرف اصلی‌مان درست: $\\sqrt{2}$ عددی گنگ است. 🎉 این الگوی اثبات را برای $\\sqrt{3}$ و $\\sqrt{5}$ هم می‌توانی تکرار کنی.' },
                ],
            },
            build: {
                title: 'ساخت √۲ روی محور',
                formula: '$1^2 + 1^2 = 2 \\Rightarrow$ وتر $= \\sqrt{2}$',
                lines: () => [
                    { text: 'روی محور، مثلث قائم‌الزاویه‌ای با دو ساق ۱ و ۱ می‌سازیم؛ فیثاغورس می‌گوید وترش برابر $\\sqrt{1+1} = \\sqrt{2}$ است.', strong: true },
                    { text: 'حالا با پرگار، مرکز را مبدأ بگیر و با شعاع $\\sqrt{2}$ قوس بزن تا محور؛ محل برخورد قوس با محور، دقیقاً عدد $\\sqrt{2}$ است.', accent: true },
                    { text: 'یعنی یک عدد گنگ هم مثل گویاها «واقعاً» روی محور جا دارد!' },
                ],
            },
            spiral: {
                title: 'حلزون تئودوروس تا √۵',
                formula: '$\\sqrt{2},\\ \\sqrt{3},\\ \\sqrt{4} = 2,\\ \\sqrt{5}$',
                lines: function () {
                    const n = spiralCount();
                    const names = { 1: '√۲', 2: '√۳', 3: '√۴ = ۲', 4: '√۵' };
                    const out = [
                        { text: 'به وتر هر مثلث، یک ساق ۱ می‌چسبانیم؛ وتر جدید می‌شود $\\sqrt{h^2 + 1}$ — این همان حلزون تئودوروس است.', strong: true },
                    ];
                    out.push({ text: 'الان ' + fa(n) + ' مثلث چیده‌ایم و آخرین وتر ' + names[n] + ' است.', accent: true });
                    out.push({ text: 'اسلایدر را حرکت بده و ببین حلزون قدم‌به‌قدم بزرگ می‌شود. دقت کن $\\sqrt{4} = 2$ گویاست؛ اما $\\sqrt{2}$، $\\sqrt{3}$ و $\\sqrt{5}$ گنگ‌اند!' });
                    return out;
                },
            },
            summary: {
                title: 'آنچه آموختیم',
                formula: '$\\sqrt{2} \\notin$ عددهای گویا',
                lines: () => [
                    { text: 'اثبات با نقض: فرض ← دو نتیجهٔ زوج بودن ← تناقض ← اثبات گنگ بودن $\\sqrt{2}$.', strong: true },
                    { text: 'ساخت هندسی: مثلث ۱-۱ و قوس پرگار، $\\sqrt{2}$ را دقیقاً روی محور نشان می‌دهد.', accent: true },
                    { text: 'حلزون تئودوروس: زنجیره‌ای از مثلث‌ها که $\\sqrt{2}$ تا $\\sqrt{5}$ (و بیشتر!) را می‌سازد.' },
                    { text: '🏅 آفرین! حالا می‌دانی چرا می‌گوییم عددهای حقیقی = گویا + گنگ؛ و محور، همهٔ آن‌ها را در خود جا می‌دهد.' },
                ],
            },
        };

        // ---------- ترسیم ----------
        function draw() {
            const canvas = document.getElementById(pfx + 'Canvas');
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            const sc = fit(canvas, BW, BH).scale;
            ctx.setTransform(sc, 0, 0, sc, 0, 0);
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, BW, BH);

            const step = STEPS[idx];

            if (step === 'rational') {
                const y0 = 235, ox = 100, u = 160;
                seg(ctx, 50, y0, 615, y0, '#94a3b8', 2);
                seg(ctx, 615, y0, 600, y0 - 7, '#94a3b8', 2);
                seg(ctx, 615, y0, 600, y0 + 7, '#94a3b8', 2);
                for (let t = 0; t <= 3; t++) {
                    seg(ctx, ox + t * u, y0 - 8, ox + t * u, y0 + 8, '#cbd5e1', 2);
                    lbl(ctx, fa(t), ox + t * u, y0 + 26, { color: '#cbd5e1', size: 15 });
                }
                dot(ctx, ox + 0.75 * u, y0, 7, '#2dd4bf');
                lbl(ctx, '۳/۴ (گویا)', ox + 0.75 * u, y0 - 30, { color: '#5eead4', size: 13, bold: true });
                dot(ctx, ox + (1 / 3) * u, y0, 7, '#f59e0b');
                lbl(ctx, '۱/۳ = ۰٫۳۳۳…', ox + (1 / 3) * u, y0 + 50, { color: '#fbbf24', size: 13, bold: true });
                dot(ctx, ox + Math.SQRT2 * u, y0, 8, null, '#ec4899');
                dot(ctx, ox + Math.SQRT2 * u, y0, 3, '#ec4899');
                lbl(ctx, '√۲ ≈ ۱٫۴۱۴… (گنگ!)', ox + Math.SQRT2 * u, y0 - 30, { color: '#f9a8d4', size: 13, bold: true });
                lbl(ctx, 'اعداد گویا مثل دانه‌های شمشیر روی محور می‌نشینند؛ اما √۲ جای دیگری است!', BW / 2, 400, { color: '#94a3b8', size: 14 });
            } else if (step === 'assume') {
                // مربعی با قطر ۲ (ضلع √۲)
                poly(ctx, [{ x: 430, y: 145 }, { x: 520, y: 235 }, { x: 430, y: 325 }, { x: 340, y: 235 }], 'rgba(99,102,241,0.25)', '#818cf8', 2.5);
                lbl(ctx, 'مساحت = ۲', 430, 240, { color: '#c7d2fe', bold: true, size: 16 });
                lbl(ctx, 'ضلع = √۲', 430, 128, { color: '#818cf8', size: 14, bold: true });
                lbl(ctx, 'فرض می‌کنیم:', 150, 160, { color: '#fde68a', size: 17, bold: true });
                lbl(ctx, '√۲ = p / q', 150, 205, { color: '#f9a8d4', size: 22, bold: true });
                lbl(ctx, '(کسر ساده‌شده)', 150, 245, { color: '#94a3b8', size: 13 });
                lbl(ctx, '⟹ p² = 2q²', 150, 295, { color: '#f9a8d4', size: 20, bold: true });
            } else if (step === 'pEven') {
                const rows = [
                    ['۳² = ۹', 'فرد × فرد = فرد', '#fbbf24'],
                    ['۵² = ۲۵', 'همیشه فرد!', '#fbbf24'],
                    ['۲² = ۴', 'زوج × زوج = زوج', '#5eead4'],
                    ['۴² = ۱۶', 'همیشه زوج', '#5eead4'],
                ];
                rows.forEach(function (r, i) {
                    lbl(ctx, r[0], 190, 140 + i * 62, { color: r[2], size: 20, bold: true, align: 'center' });
                    lbl(ctx, r[1], 400, 140 + i * 62, { color: '#94a3b8', size: 15 });
                });
                lbl(ctx, 'p² زوج ⟹ p زوج ⟹ p = 2k', 330, 415, { color: '#f9a8d4', size: 18, bold: true });
            } else if (step === 'qEven') {
                const chain = [
                    'p = 2k  (p زوج)',
                    'p² = 2q²  ⟹  (2k)² = 2q²',
                    '4k² = 2q²',
                    'q² = 2k²   ⟹   q هم زوج!',
                ];
                chain.forEach(function (t, i) {
                    lbl(ctx, t, BW / 2, 130 + i * 70, { color: i === chain.length - 1 ? '#f9a8d4' : '#e2e8f0', size: i === chain.length - 1 ? 21 : 18, bold: true });
                });
            } else if (step === 'contra') {
                const rows = [
                    ['p زوج ✓', '#5eead4'],
                    ['q زوج ✓', '#5eead4'],
                    ['هر دو بر ۲ بخش‌پذیرند ✘', '#fbbf24'],
                    ['تناقض با «کسر ساده‌شده»!', '#fb7185'],
                ];
                rows.forEach(function (r, i) {
                    lbl(ctx, r[0], BW / 2, 120 + i * 58, { color: r[1], size: 19, bold: true });
                });
                lbl(ctx, 'پس √۲ عددی گنگ است ✅', BW / 2, 370, { color: '#86efac', size: 23, bold: true });
                lbl(ctx, 'اثبات با نقض تمام شد!', BW / 2, 410, { color: '#94a3b8', size: 14 });
            } else if (step === 'build') {
                const oy = 355, ox = 90, u = 110;
                seg(ctx, 40, oy, 625, oy, '#94a3b8', 2);
                for (let t = 0; t <= 3; t++) {
                    seg(ctx, ox + t * u, oy - 8, ox + t * u, oy + 8, '#cbd5e1', 2);
                    lbl(ctx, fa(t), ox + t * u, oy + 26, { color: '#cbd5e1', size: 15 });
                }
                const P1 = { x: ox + u, y: oy };
                const P2 = { x: ox + u, y: oy - u };
                const O = { x: ox, y: oy };
                poly(ctx, [O, P1, P2], 'rgba(45,212,191,0.22)', '#2dd4bf', 2.5);
                rightAngleMark(ctx, P1, O, P2, 12, '#fde68a');
                lbl(ctx, '۱', ox + u / 2, oy + 18, { color: '#5eead4', bold: true, size: 15 });
                lbl(ctx, '۱', ox + u + 18, oy - u / 2, { color: '#5eead4', bold: true, size: 15 });
                lbl(ctx, '√۲', ox + u / 2 - 12, oy - u / 2 + 4, { color: '#f9a8d4', bold: true, size: 16 });
                ctx.save();
                ctx.strokeStyle = '#ec4899';
                ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.arc(O.x, O.y, Math.SQRT2 * u, -Math.PI / 4, 0, false);
                ctx.stroke();
                ctx.restore();
                dot(ctx, ox + Math.SQRT2 * u, oy, 6, '#ec4899');
                lbl(ctx, '√۲', ox + Math.SQRT2 * u, oy + 24, { color: '#f9a8d4', bold: true, size: 15 });
                lbl(ctx, 'قوس پرگار با شعاع √۲ — مرکز: مبدأ', 470, 130, { color: '#f9a8d4', size: 14 });
                lbl(ctx, 'فیثاغورس: ۱² + ۱² = (√۲)²', 470, 160, { color: '#94a3b8', size: 14 });
            } else if (step === 'spiral') {
                const O = { x: 205, y: 268 };
                const u = 95;
                const n = spiralCount();
                const fills = ['rgba(45,212,191,0.30)', 'rgba(99,102,241,0.30)', 'rgba(244,114,182,0.30)', 'rgba(251,191,36,0.30)'];
                const strokes = ['#2dd4bf', '#818cf8', '#f472b6', '#fbbf24'];
                const labels = ['√۲', '√۳', '√۴ = ۲', '√۵'];
                let h = 1, ang = 0;
                const pts = [{ x: O.x + u, y: O.y }];
                for (let i = 2; i <= n + 1; i++) {
                    ang -= Math.atan2(1, h);
                    h = Math.sqrt(h * h + 1);
                    pts.push({ x: O.x + h * u * Math.cos(ang), y: O.y + h * u * Math.sin(ang) });
                }
                for (let i = 0; i < pts.length - 1; i++) {
                    poly(ctx, [O, pts[i], pts[i + 1]], fills[i % 4], strokes[i % 4], 2.2);
                }
                for (let i = 0; i < pts.length - 1; i++) {
                    rightAngleMark(ctx, pts[i], O, pts[i + 1], 10, 'rgba(253,230,138,0.8)');
                }
                for (let i = 1; i < pts.length; i++) {
                    const dirv = norm(pts[i].x - O.x, pts[i].y - O.y);
                    lbl(ctx, labels[i - 1], pts[i].x + dirv.x * 24, pts[i].y + dirv.y * 24, { color: strokes[(i - 1) % 4], bold: true, size: 15 });
                }
                dot(ctx, O.x, O.y, 5, '#e2e8f0');
                lbl(ctx, 'هر مثلث: ساق‌های ۱ و وتر قبلی', BW / 2, 425, { color: '#94a3b8', size: 14 });
                lbl(ctx, 'وتر بعدی = √(h² + ۱)', BW / 2, 450, { color: '#94a3b8', size: 14 });
            }

            canvas._proofRedraw = draw;
        }

        // ---------- ناوبری ----------
        const STEPS_REF = STEPS;
        let idx = 0;

        function goStep(i, silent) {
            idx = Math.max(0, Math.min(STEPS_REF.length - 1, i));
            syncControls();
            narrate(pfx, idx, STEPS_REF, STEP_META);
            draw();
            if (!silent) {
                const nEl = document.getElementById(pfx + 'Narration');
                if (nEl && nEl.scrollIntoView) nEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }

        wireControls(pfx, {
            move: d => goStep(idx + d),
            pick: key => { const i = STEPS_REF.indexOf(key); if (i >= 0) goStep(i, true); },
            reset: () => { if (SLIDER_N) SLIDER_N.value = '4'; goStep(0); },
        });

        goStep(0, true);
    };

    /* ================================================================
     *  ماژول ۳ — g9congruent: سه حالت هم‌نهشتی مثلث‌ها (فصل ۳)
     * ================================================================ */

    R.renderers.g9congruent = function (container) {
        const pfx = 'vcgr';
        const BW = 700, BH = 460;

        container.innerHTML = shell({
            pfx: pfx,
            icon: '🔺',
            title: 'سه حالت هم‌نهشتی مثلث‌ها',
            subtitle: 'فصل ۳ کتاب ریاضی نهم — SSS و SAS و ASA را با اسلایدر بساز و دام خطرناک SSA را کشف کن.',
            intro: [
                'دو شکل <strong>هم‌نهشت</strong>‌اند اگر دقیقاً روی هم بیفتند: هم‌شکل و هم‌اندازه. برای مثلث‌ها لازم نیست هر شش عنصر (۳ ضلع و ۳ زاویه) را بررسی کنیم؛ فقط <strong>سه عنصرِ درست</strong> کافی است!',
                'کتاب ریاضی نهم سه حالت هم‌نهشتی می‌دهد: <strong>دو ضلع و زاویهٔ بین‌شان (SAS)</strong>، <strong>سه ضلع (SSS)</strong> و <strong>دو زاویه و ضلع بین‌شان (ASA)</strong>.',
                '🎮 با اسلایدرها داده‌ها را عوض کن: در هر سه حالتِ درست، شکل مثلث «قفل» می‌شود و دیگر نمی‌تواند تغییر کند. اما اگر زاویه، بین دو ضلع نباشد (حالت SSA)، همه‌چیز به‌هم می‌ریزد!',
            ],
            stepOptions: [
                ['meaning', '① هم‌نهشتی یعنی چه؟'],
                ['sss', '② حالت SSS: سه ضلع'],
                ['sas', '③ حالت SAS: دو ضلع و زاویهٔ بین'],
                ['asa', '④ حالت ASA: دو زاویه و ضلع بین'],
                ['ssa', '⑤ چرا SSA کافی نیست؟'],
                ['summary', '⑥ جمع‌بندی'],
            ],
            extraControls: '' +
                '<span id="vcgrSssCtl" style="display:none; gap:8px; align-items:center; flex-wrap:wrap;">' +
                    '<label>a:</label><input id="vcgrA" type="range" min="2" max="8" step="0.5" value="5" style="width:90px;"><span id="vcgrAVal">۵</span>' +
                    '<label>b:</label><input id="vcgrB" type="range" min="2" max="8" step="0.5" value="6" style="width:90px;"><span id="vcgrBVal">۶</span>' +
                    '<label>c:</label><input id="vcgrC" type="range" min="2" max="8" step="0.5" value="7" style="width:90px;"><span id="vcgrCVal">۷</span>' +
                '</span>' +
                '<span id="vcgrSasCtl" style="display:none; gap:8px; align-items:center; flex-wrap:wrap;">' +
                    '<label>b:</label><input id="vcgrSasB" type="range" min="2" max="8" step="0.5" value="6" style="width:90px;"><span id="vcgrSasBVal">۶</span>' +
                    '<label>c:</label><input id="vcgrSasC" type="range" min="2" max="8" step="0.5" value="7" style="width:90px;"><span id="vcgrSasCVal">۷</span>' +
                    '<label>زاویهٔ A:</label><input id="vcgrSasA" type="range" min="20" max="140" step="5" value="50" style="width:90px;"><span id="vcgrSasAVal">۵۰°</span>' +
                '</span>' +
                '<span id="vcgrAsaCtl" style="display:none; gap:8px; align-items:center; flex-wrap:wrap;">' +
                    '<label>ضلع c:</label><input id="vcgrAsaC" type="range" min="2" max="8" step="0.5" value="7" style="width:90px;"><span id="vcgrAsaCVal">۷</span>' +
                    '<label>α:</label><input id="vcgrAsaA" type="range" min="20" max="110" step="5" value="55" style="width:90px;"><span id="vcgrAsaAVal">۵۵°</span>' +
                    '<label>β:</label><input id="vcgrAsaB" type="range" min="20" max="110" step="5" value="45" style="width:90px;"><span id="vcgrAsaBVal">۴۵°</span>' +
                '</span>' +
                '<span id="vcgrSsaCtl" style="display:none; gap:8px; align-items:center; flex-wrap:wrap;">' +
                    '<label>b:</label><input id="vcgrSsaB" type="range" min="2" max="8" step="0.5" value="6" style="width:90px;"><span id="vcgrSsaBVal">۶</span>' +
                    '<label>زاویهٔ A:</label><input id="vcgrSsaA" type="range" min="20" max="80" step="5" value="50" style="width:90px;"><span id="vcgrSsaAVal">۵۰°</span>' +
                    '<label>ضلع a:</label><input id="vcgrSsaA2" type="range" min="1" max="9" step="0.5" value="5.5" style="width:90px;"><span id="vcgrSsaA2Val">۵٫۵</span>' +
                '</span>',
            summary: [
                '<strong>سه حالت هم‌نهشتی مثلث‌ها:</strong> SSS (سه ضلع)، SAS (دو ضلع و زاویهٔ بین) و ASA (دو زاویه و ضلع بین) — در هر سه، مثلث تنها با همین داده‌ها یکتاست.',
                'نکتهٔ طلایی: زاویه باید <strong>بین</strong> دو ضلع یا ضلع <strong>بین</strong> دو زاویه باشد؛ وگرنه (حالت SSA) ممکن است هیچ، یکی یا حتی دو مثلث مختلف با همان داده‌ها ساخته شود!',
                'چون جمع زاویه‌های مثلث ۱۸۰° است، در حالت ASA زاویهٔ سوم هم خودبه‌خود معلوم می‌شود: $180^\\circ - \\alpha - \\beta$.',
                '💡 تمرین: در حالت SSS سه ضلع ۲ و ۳ و ۶ بگذار — دو دایره به هم نمی‌رسند! این همان «نامساوی مثلث» است: جمع هر دو ضلع باید از ضلع سوم بزرگ‌تر باشد.',
            ],
        });

        // ---------- کنترل‌ها ----------
        const $id = s => document.getElementById(s);
        const SL = {
            a: $id('vcgrA'), b: $id('vcgrB'), c: $id('vcgrC'),
            sasB: $id('vcgrSasB'), sasC: $id('vcgrSasC'), sasA: $id('vcgrSasA'),
            asaC: $id('vcgrAsaC'), asaA: $id('vcgrAsaA'), asaB: $id('vcgrAsaB'),
            ssaB: $id('vcgrSsaB'), ssaA: $id('vcgrSsaA'), ssaA2: $id('vcgrSsaA2'),
        };
        const GROUPS = ['vcgrSssCtl', 'vcgrSasCtl', 'vcgrAsaCtl', 'vcgrSsaCtl'];

        function num(el, def) { return el ? (Number(el.value) || def) : def; }
        function showGroups(keys) {
            GROUPS.forEach(function (g) {
                const el = $id(g);
                if (el) el.style.display = (keys.indexOf(g) >= 0) ? '' : 'none';
            });
        }
        function syncVals() {
            const set = function (id, v) { const el = $id(id); if (el) el.textContent = fa(v); };
            set('vcgrAVal', num(SL.a, 5));
            set('vcgrBVal', num(SL.b, 6));
            set('vcgrCVal', num(SL.c, 7));
            set('vcgrSasBVal', num(SL.sasB, 6));
            set('vcgrSasCVal', num(SL.sasC, 7));
            set('vcgrSasAVal', fa(num(SL.sasA, 50)) + '°');
            set('vcgrAsaCVal', num(SL.asaC, 7));
            set('vcgrAsaAVal', fa(num(SL.asaA, 55)) + '°');
            set('vcgrAsaBVal', fa(num(SL.asaB, 45)) + '°');
            set('vcgrSsaBVal', num(SL.ssaB, 6));
            set('vcgrSsaAVal', fa(num(SL.ssaA, 50)) + '°');
            set('vcgrSsaA2Val', num(SL.ssaA2, 5.5));
        }
        Object.keys(SL).forEach(function (k) { if (SL[k]) SL[k].addEventListener('input', function () { syncVals(); draw(); }); });

        const U = 42;
        const A_PT = { x: 145, y: 392 };

        // ---------- متن مراحل ----------
        const STEPS = ['meaning', 'sss', 'sas', 'asa', 'ssa', 'summary'];

        const STEP_META = {
            meaning: {
                title: 'هم‌نهشتی یعنی چه؟',
                formula: '$\\triangle ABC \\cong \\triangle A\'B\'C\'$',
                lines: () => [
                    { text: 'دو مثلث هم‌نهشت‌اند اگر با جابه‌جایی، چرخش یا آینه‌کردن، دقیقاً روی هم بیفتند.', strong: true },
                    { text: 'در آن صورت هر سه ضلع و هر سه زاویه جفت‌جفت برابرند — اما برای اثبات هم‌نهشتی، فقط ۳ عنصرِ درست کافی است!', accent: true },
                    { text: 'روی بوم، مثلث سمت راست همان مثلث چپ است؛ فقط چرخیده. هم‌نهشت‌اند یا نه؟ البته که هست!' },
                ],
            },
            sss: {
                title: 'حالت اول: سه ضلع (SSS)',
                formula: function () {
                    const a = num(SL.a, 5), b = num(SL.b, 6), c = num(SL.c, 7);
                    return '$a = ' + a + '$ ، $b = ' + b + '$ ، $c = ' + c + '$';
                },
                lines: function () {
                    const a = num(SL.a, 5), b = num(SL.b, 6), c = num(SL.c, 7);
                    const ok = (a + b > c + 0.05) && (a + c > b + 0.05) && (b + c > a + 0.05);
                    const out = [
                        { text: 'اگر سه ضلع مشخص باشد، شکل مثلث دیگر نمی‌تواند تغییر کند — مثلث مثل یک سازهٔ سفت می‌ماند.', strong: true },
                        { text: 'روش ساخت: دو دایره به مرکزهای A و B با شعاع‌های b و a می‌کشیم؛ محل برخوردشان رأس C است (یا آینه‌اش، که هم‌نهشت همان است).', accent: true },
                    ];
                    if (ok) out.push({ text: 'دو دایره در یک نقطه به هم می‌رسند → فقط یک شکل ممکن! ✅' });
                    else out.push({ text: 'با این اعداد دو دایره به هم نمی‌رسند: «نامساوی مثلث» نقض شده — جمع هر دو ضلع باید از سومی بزرگ‌تر باشد. ❌', strong: true });
                    return out;
                },
            },
            sas: {
                title: 'حالت دوم: دو ضلع و زاویهٔ بین (SAS)',
                formula: function () {
                    const a = num(SL.sasA, 50), b = num(SL.sasB, 6), c = num(SL.sasC, 7);
                    return '$b = ' + b + '$ ، $c = ' + c + '$ ، $\\angle A = ' + a + '^\\circ$';
                },
                lines: () => [
                    { text: 'دو ضلع و زاویهٔ «بین» آن‌ها، مثلث را کامل می‌کند: رأس‌های A و B روی ضلع c ثابت‌اند و رأس C از انتهای ضلع b معلوم می‌شود.', strong: true },
                    { text: 'زاویهٔ بین را با اسلایدر عوض کن: هر مقدار، فقط یک شکل می‌سازد — شکل «قفل» است.', accent: true },
                    { text: 'حواست باشد زاویه دقیقاً بین دو ضلع باشد؛ زاویهٔ غیرمجاور همان حالت مشکل‌دار SSA است که بعداً می‌بینیم!' },
                ],
            },
            asa: {
                title: 'حالت سوم: دو زاویه و ضلع بین (ASA)',
                formula: function () {
                    const a = num(SL.asaA, 55), b = num(SL.asaB, 45), c = num(SL.asaC, 7);
                    return '$\\alpha = ' + a + '^\\circ$ ، $\\beta = ' + b + '^\\circ$ ، $c = ' + c + '$';
                },
                lines: function () {
                    const a = num(SL.asaA, 55), b = num(SL.asaB, 45);
                    const out = [
                        { text: 'ضلع AB را می‌گذاریم؛ از A با زاویهٔ α و از B با زاویهٔ β دو پرتو می‌کشیم — برخوردشان رأس C است و فقط یک نقطه است!', strong: true },
                        { text: 'چون جمع زاویه‌های مثلث ۱۸۰° است، زاویهٔ سوم هم خودبه‌خود معلوم است: $180^\\circ - \\alpha - \\beta$.', accent: true },
                    ];
                    if (a + b >= 175) out.push({ text: 'الان $\\alpha + \\beta \\ge 175^\\circ$ است؛ اگر به ۱۸۰° برسد پرتوها هیچ‌وقت به هم نمی‌رسند — مثلثی ساخته نمی‌شود! ❌', strong: true });
                    else out.push({ text: 'الان زاویهٔ سوم می‌شود ' + fa(Math.round(180 - a - b)) + '° و مثلث یکتاست. ✅' });
                    return out;
                },
            },
            ssa: {
                title: 'چرا SSA کافی نیست؟',
                formula: function () {
                    const b = num(SL.ssaB, 6), ang = num(SL.ssaA, 50);
                    const h = b * Math.sin(ang * Math.PI / 180);
                    return '$h = b \\cdot \\sin A = ' + (Math.round(h * 100) / 100) + '$ ، $a = ' + num(SL.ssaA2, 5.5) + '$';
                },
                lines: function () {
                    const b = num(SL.ssaB, 6), ang = num(SL.ssaA, 50), a = num(SL.ssaA2, 5.5);
                    const h = b * Math.sin(ang * Math.PI / 180);
                    const out = [
                        { text: 'اینجا زاویهٔ A «بین» a و b نیست؛ رأس B روی محور آزاد است و رأس C روی پرتو می‌چرخد — دایره‌ای به مرکز C با شعاع a محور را در چند نقطه قطع می‌کند؟', strong: true },
                    ];
                    if (a < h - 0.05) {
                        out.push({ text: 'چون $a < b\\sin A$، دایره اصلاً به محور نمی‌رسد: هیچ مثلثی ساخته نمی‌شود! ❌', strong: true });
                    } else if (Math.abs(a - h) <= 0.05) {
                        out.push({ text: 'چون $a = b\\sin A$، دایره محور را درست در یک نقطه لمس می‌کند: فقط یک مثلث قائم‌الزاویه — حالت مرزی! 📐', strong: true });
                    } else if (a < b) {
                        out.push({ text: 'چون $b\\sin A < a < b$، دایره محور را در «دو» نقطه قطع می‌کند: دو مثلث کاملاً متفاوت با همین داده‌ها! پس SSA حالت هم‌نهشتی نیست. ❌', strong: true });
                    } else {
                        out.push({ text: 'چون $a \\ge b$، فقط نقطهٔ راست جواب درست می‌دهد (نقطهٔ چپ زاویهٔ $180^\\circ - A$ می‌سازد): این‌بار یک مثلث — ولی به‌خاطر شرط خاص، نه به‌خاطر SSA!', accent: true });
                    }
                    out.push({ text: 'اسلایدر a را آرام از کم به زیاد حرکت بده: ۰ مثلث → ۱ مثلث → ۲ مثلث → ۱ مثلث. 🎢', accent: true });
                    return out;
                },
            },
            summary: {
                title: 'جمع‌بندی سه حالت',
                formula: 'SSS ✓ ، SAS ✓ ، ASA ✓ — SSA ✗',
                lines: () => [
                    { text: 'SSS: سه ضلع → شکل قفل (شرط: نامساوی مثلث رعایت شود).', strong: true },
                    { text: 'SAS: دو ضلع + زاویهٔ بین → شکل قفل.', strong: true },
                    { text: 'ASA: دو زاویه + ضلع بین → شکل قفل (جمع زاویه‌ها باید کمتر از ۱۸۰° باشد).', strong: true },
                    { text: 'SSA: زاویه بین دو ضلع نیست → ممکن است هیچ، یکی یا دو مثلث ساخته شود → حالت هم‌نهشتی نیست! ❌', accent: true },
                    { text: '🏅 عالی بود! این سه حالت، ابزار اصلی اثبات در فصل «استدلال و اثبات در هندسه» هستند.' },
                ],
            },
        };

        // ---------- ترسیم ----------
        function sideTicks(ctx, p1, p2, count, color) {
            const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
            const d = norm(p2.x - p1.x, p2.y - p1.y);
            const n = { x: -d.y, y: d.x };
            for (let i = 0; i < count; i++) {
                const off = (i - (count - 1) / 2) * 6;
                seg(ctx, mid.x + n.x * 7 + d.x * off, mid.y + n.y * 7 + d.y * off,
                    mid.x - n.x * 7 + d.x * off, mid.y - n.y * 7 + d.y * off, color, 2);
            }
        }

        function triLabels(ctx, A, B, C, la, lb, lc) {
            lbl(ctx, la, (B.x + C.x) / 2 + 16, (B.y + C.y) / 2 - 12, { color: '#fbbf24', bold: true, size: 14 });
            lbl(ctx, lb, (A.x + C.x) / 2 - 16, (A.y + C.y) / 2 - 12, { color: '#5eead4', bold: true, size: 14 });
            lbl(ctx, lc, (A.x + B.x) / 2, (A.y + B.y) / 2 + 18, { color: '#f9a8d4', bold: true, size: 14 });
            lbl(ctx, 'A', A.x - 16, A.y + 12, { color: '#e2e8f0', bold: true, size: 14 });
            lbl(ctx, 'B', B.x + 16, B.y + 12, { color: '#e2e8f0', bold: true, size: 14 });
            lbl(ctx, 'C', C.x, C.y - 18, { color: '#e2e8f0', bold: true, size: 14 });
        }

        function draw() {
            const canvas = document.getElementById(pfx + 'Canvas');
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            const sc = fit(canvas, BW, BH).scale;
            ctx.setTransform(sc, 0, 0, sc, 0, 0);
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, BW, BH);

            const step = STEPS[idx];

            if (step === 'meaning') {
                const T1 = [{ x: 170, y: 390 }, { x: 350, y: 390 }, { x: 230, y: 210 }];
                const G = { x: (T1[0].x + T1[1].x + T1[2].x) / 3, y: (T1[0].y + T1[1].y + T1[2].y) / 3 };
                const th = -0.55;
                const T2 = T1.map(function (p) {
                    const dx = p.x - G.x, dy = p.y - G.y;
                    return { x: G.x + dx * Math.cos(th) - dy * Math.sin(th) + 250, y: G.y + dx * Math.sin(th) + dy * Math.cos(th) - 40 };
                });
                poly(ctx, T1, 'rgba(45,212,191,0.25)', '#2dd4bf', 2.5);
                poly(ctx, T2, 'rgba(244,114,182,0.25)', '#f472b6', 2.5);
                lbl(ctx, 'Δ ABC', 250, 430, { color: '#5eead4', bold: true, size: 15 });
                lbl(ctx, 'Δ A′B′C′', 520, 150, { color: '#f9a8d4', bold: true, size: 15 });
                lbl(ctx, '≅', 400, 260, { color: '#fde68a', bold: true, size: 44 });
                lbl(ctx, 'چرخش + جابه‌جایی = همان مثلث!', BW / 2, 40, { color: '#94a3b8', size: 15 });
            } else if (step === 'sss') {
                const a = num(SL.a, 5), b = num(SL.b, 6), c = num(SL.c, 7);
                const B = { x: A_PT.x + c * U, y: A_PT.y };
                const ok = (a + b > c + 0.05) && (a + c > b + 0.05) && (b + c > a + 0.05);
                // دو دایره کمکی
                ctx.save();
                ctx.setLineDash([5, 6]);
                ctx.strokeStyle = 'rgba(45,212,191,0.45)';
                ctx.lineWidth = 1.6;
                ctx.beginPath(); ctx.arc(A_PT.x, A_PT.y, b * U, 0, 2 * Math.PI); ctx.stroke();
                ctx.strokeStyle = 'rgba(244,114,182,0.45)';
                ctx.beginPath(); ctx.arc(B.x, B.y, a * U, 0, 2 * Math.PI); ctx.stroke();
                ctx.restore();
                if (ok) {
                    const xRel = (b * b - a * a + c * c) / (2 * c);
                    const h = Math.sqrt(Math.max(0, b * b - xRel * xRel));
                    const C = { x: A_PT.x + xRel * U, y: A_PT.y - h * U };
                    poly(ctx, [A_PT, B, C], 'rgba(99,102,241,0.22)', '#818cf8', 2.6);
                    sideTicks(ctx, B, C, 1, '#fbbf24');
                    sideTicks(ctx, A, C, 2, '#5eead4');
                    sideTicks(ctx, A, B, 3, '#f9a8d4');
                    triLabels(ctx, A_PT, B, C, 'a=' + fa(a), 'b=' + fa(b), 'c=' + fa(c));
                    lbl(ctx, 'دو دایره فقط در یک نقطه (و آینه‌اش) به هم می‌رسند', 500, 60, { color: '#94a3b8', size: 14 });
                } else {
                    lbl(ctx, '❌ دو دایره به هم نمی‌رسند!', 430, 90, { color: '#fb7185', bold: true, size: 17 });
                    lbl(ctx, 'نامساوی مثلث: جمع هر دو ضلع > ضلع سوم', 430, 122, { color: '#fb7185', size: 14 });
                }
            } else if (step === 'sas') {
                const ang = num(SL.sasA, 50), b = num(SL.sasB, 6), c = num(SL.sasC, 7);
                const B = { x: A_PT.x + c * U, y: A_PT.y };
                const r = ang * Math.PI / 180;
                const C = { x: A_PT.x + b * U * Math.cos(r), y: A_PT.y - b * U * Math.sin(r) };
                poly(ctx, [A_PT, B, C], 'rgba(99,102,241,0.22)', '#818cf8', 2.6);
                angleArc(ctx, A_PT, B, C, 42, 'rgba(251,191,36,0.4)', '#fbbf24');
                lbl(ctx, fa(ang) + '°', A_PT.x + 62, A_PT.y - 20, { color: '#fde68a', bold: true, size: 14 });
                sideTicks(ctx, A, C, 2, '#5eead4');
                sideTicks(ctx, A, B, 3, '#f9a8d4');
                triLabels(ctx, A_PT, B, C, '', 'b=' + fa(b), 'c=' + fa(c));
                lbl(ctx, 'زاویه بین دو ضلع: مثلث قفل است ✅', 500, 60, { color: '#94a3b8', size: 14 });
            } else if (step === 'asa') {
                const angA = num(SL.asaA, 55), angB = num(SL.asaB, 45), c = num(SL.asaC, 7);
                const B = { x: A_PT.x + c * U, y: A_PT.y };
                const rA = angA * Math.PI / 180, rB = angB * Math.PI / 180;
                if (angA + angB >= 178) {
                    seg(ctx, A_PT.x, A_PT.y, A_PT.x + 420 * Math.cos(rA), A_PT.y - 420 * Math.sin(rA), '#2dd4bf', 2);
                    seg(ctx, B.x, B.y, B.x - 420 * Math.cos(rB), B.y - 420 * Math.sin(rB), '#f472b6', 2);
                    lbl(ctx, '❌ α + β = ' + fa(angA + angB) + '° → پرتوها موازی‌اند و به هم نمی‌رسند!', BW / 2, 80, { color: '#fb7185', bold: true, size: 16 });
                } else {
                    const t = c * U * Math.sin(rB) / Math.sin(rA + rB);
                    const C = { x: A_PT.x + t * Math.cos(rA), y: A_PT.y - t * Math.sin(rA) };
                    poly(ctx, [A_PT, B, C], 'rgba(99,102,241,0.22)', '#818cf8', 2.6);
                    angleArc(ctx, A_PT, B, C, 40, 'rgba(45,212,191,0.35)', '#2dd4bf');
                    angleArc(ctx, B, A_PT, C, 40, 'rgba(244,114,182,0.35)', '#f472b6');
                    lbl(ctx, 'α', A_PT.x + 52, A_PT.y - 16, { color: '#5eead4', bold: true, size: 15 });
                    lbl(ctx, 'β', B.x - 52, B.y - 16, { color: '#f9a8d4', bold: true, size: 15 });
                    sideTicks(ctx, A_PT, B, 3, '#f9a8d4');
                    triLabels(ctx, A_PT, B, C, '', '', 'c=' + fa(c));
                    lbl(ctx, 'دو پرتو فقط در یک نقطه به هم می‌رسند ✅', 490, 60, { color: '#94a3b8', size: 14 });
                }
            } else if (step === 'ssa') {
                const angA = num(SL.ssaA, 50), b = num(SL.ssaB, 6), a = num(SL.ssaA2, 5.5);
                const rA = angA * Math.PI / 180;
                const C = { x: A_PT.x + b * U * Math.cos(rA), y: A_PT.y - b * U * Math.sin(rA) };
                const hPx = b * U * Math.sin(rA);
                const aPx = a * U;
                // محور
                seg(ctx, 40, A_PT.y, BW - 40, A_PT.y, 'rgba(148,163,184,0.7)', 1.6);
                // پرتو A→C
                seg(ctx, A_PT.x, A_PT.y, A_PT.x + 480 * Math.cos(rA), A_PT.y - 480 * Math.sin(rA), 'rgba(45,212,191,0.8)', 2);
                // دایره به مرکز C با شعاع a
                ctx.save();
                ctx.setLineDash([6, 5]);
                ctx.strokeStyle = '#f472b6';
                ctx.lineWidth = 2;
                ctx.beginPath(); ctx.arc(C.x, C.y, aPx, 0, 2 * Math.PI); ctx.stroke();
                ctx.restore();
                // ارتفاع
                seg(ctx, C.x, C.y, C.x, A_PT.y, 'rgba(253,230,138,0.9)', 1.8, [4, 4]);
                rightAngleMark(ctx, { x: C.x, y: A_PT.y }, C, { x: C.x + 30, y: A_PT.y }, 10, '#fde68a');
                lbl(ctx, 'h = b·sinA ≈ ' + fa(Math.round(hPx / U * 100) / 100), C.x + 70, A_PT.y - 18, { color: '#fde68a', size: 14, bold: true });
                let msg = '', msgColor = '#94a3b8';
                if (aPx < hPx - 2) {
                    msg = 'دایره به محور نمی‌رسد: ۰ مثلث!';
                    msgColor = '#fb7185';
                } else {
                    const d = Math.sqrt(Math.max(0, aPx * aPx - hPx * hPx));
                    const B2 = { x: C.x + d, y: A_PT.y };
                    const B1 = { x: C.x - d, y: A_PT.y };
                    const twoCase = aPx > hPx + 2 && a < b && B1.x > A_PT.x + 2;
                    if (twoCase) {
                        poly(ctx, [A_PT, B1, C], 'rgba(244,114,182,0.18)', '#f472b6', 2);
                        msg = 'دو مثلث با همان داده‌ها! ❌ SSA کافی نیست';
                        msgColor = '#fbbf24';
                    } else if (Math.abs(aPx - hPx) <= 2) {
                        msg = 'حالت مرزی: یک مثلث قائم‌الزاویه 📐';
                        msgColor = '#86efac';
                    } else {
                        msg = 'فقط یک جواب معتبر (به شرط a ≥ b)';
                        msgColor = '#86efac';
                    }
                    poly(ctx, [A_PT, B2, C], 'rgba(45,212,191,0.25)', '#2dd4bf', 2.4);
                    [B1, B2].forEach(function (P, i) {
                        const valid = i === 1 || twoCase;
                        dot(ctx, P.x, P.y, 6, valid ? '#86efac' : 'rgba(148,163,184,0.5)');
                        lbl(ctx, i === 1 ? 'B₂' : 'B₁', P.x, P.y + 18, { color: valid ? '#86efac' : 'rgba(148,163,184,0.7)', size: 13, bold: true });
                    });
                    lbl(ctx, 'b', (A_PT.x + C.x) / 2 - 14, (A_PT.y + C.y) / 2, { color: '#5eead4', bold: true, size: 14 });
                }
                dot(ctx, C.x, C.y, 6, '#f472b6');
                lbl(ctx, 'C', C.x + 14, C.y - 14, { color: '#f9a8d4', bold: true, size: 14 });
                lbl(ctx, 'A', A_PT.x - 16, A_PT.y + 14, { color: '#e2e8f0', bold: true, size: 14 });
                lbl(ctx, msg, BW / 2, 50, { color: msgColor, bold: true, size: 17 });
                lbl(ctx, 'a را تغییر بده و وضعیت دایره را ببین!', BW / 2, 438, { color: '#94a3b8', size: 14 });
            } else if (step === 'summary') {
                const rows = [
                    ['SSS', 'سه ضلع', '✅ یکتا', '#5eead4'],
                    ['SAS', 'دو ضلع + زاویهٔ بین', '✅ یکتا', '#818cf8'],
                    ['ASA', 'دو زاویه + ضلع بین', '✅ یکتا', '#f9a8d4'],
                    ['SSA', 'دو ضلع + زاویهٔ غیرمجاور', '❌ نامطمئن!', '#fb7185'],
                ];
                rows.forEach(function (r, i) {
                    const y = 105 + i * 72;
                    ctx.fillStyle = 'rgba(148,163,184,0.08)';
                    ctx.fillRect(90, y - 26, 520, 56);
                    lbl(ctx, r[0], 155, y, { color: r[3], bold: true, size: 20 });
                    lbl(ctx, r[1], 350, y, { color: '#e2e8f0', size: 16 });
                    lbl(ctx, r[2], 540, y, { color: r[3], bold: true, size: 16 });
                });
                lbl(ctx, 'فقط سه حالتِ اول «قانون هم‌نهشتی» هستند', BW / 2, 415, { color: '#94a3b8', size: 14 });
            }

            canvas._proofRedraw = draw;
        }

        // ---------- ناوبری ----------
        let idx = 0;

        function goStep(i, silent) {
            idx = Math.max(0, Math.min(STEPS.length - 1, i));
            showGroups({
                sss: ['vcgrSssCtl'],
                sas: ['vcgrSasCtl'],
                asa: ['vcgrAsaCtl'],
                ssa: ['vcgrSsaCtl'],
            }[STEPS[idx]] || []);
            syncVals();
            narrate(pfx, idx, STEPS, STEP_META);
            draw();
            if (!silent) {
                const nEl = document.getElementById(pfx + 'Narration');
                if (nEl && nEl.scrollIntoView) nEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }

        wireControls(pfx, {
            move: d => goStep(idx + d),
            pick: key => { const i = STEPS.indexOf(key); if (i >= 0) goStep(i, true); },
            reset: function () {
                const defs = { vcgrA: '5', vcgrB: '6', vcgrC: '7', vcgrSasB: '6', vcgrSasC: '7', vcgrSasA: '50', vcgrAsaC: '7', vcgrAsaA: '55', vcgrAsaB: '45', vcgrSsaB: '6', vcgrSsaA: '50', vcgrSsaA2: '5.5' };
                for (const id in defs) { const el = $id(id); if (el) el.value = defs[id]; }
                goStep(0);
            },
        });

        goStep(0, true);
    };

    /* ================================================================
     *  ماژول ۴ — g9similar: تشابه و بزرگ‌نمایی (فصل ۳ — شکل‌های متشابه)
     * ================================================================ */

    R.renderers.g9similar = function (container) {
        const pfx = 'vsim';
        const BW = 680, BH = 440;

        container.innerHTML = shell({
            pfx: pfx,
            icon: '🔍',
            title: 'تشابه و بزرگ‌نمایی',
            subtitle: 'فصل ۳ کتاب ریاضی نهم — با ضریب تشابه k بازی کن و راز ضلع‌ها، محیط و مساحت را کشف کن.',
            intro: [
                'دو شکل <strong>متشابه</strong>‌اند اگر هم‌شکل باشند ولی اندازه‌شان فرق کند: زاویه‌ها دقیقاً برابرند و ضلع‌های متناظر با یک نسبت ثابت — به آن <strong>ضریب تشابه k</strong> می‌گوییم — بزرگ یا کوچک شده‌اند.',
                'عکس‌های بزرگ‌شده، نقشه‌ها، ماکت‌ها و حتی «بزرگ‌نمایی» موبایل همگی مثال تشابه‌اند. اگر هر ضلع را k برابر کنی، شکل جدید متشابه شکل اصلی است: $\\triangle ABC \\sim \\triangle A\'B\'C\'$.',
                '🎮 در این آزمایشگاه مثلث معروف ۳-۴-۵ را با اسلایدر k بزرگ و کوچک کن و دقت کن: ضلع‌ها و محیط با k رشد می‌کنند اما مساحت با $k^2$ — چرا؟ ببینیم!',
            ],
            stepOptions: [
                ['meaning', '① تشابه یعنی هم‌شکلی'],
                ['sides', '② نسبت ضلع‌ها = k'],
                ['angles', '③ زاویه‌های مساوی'],
                ['perimeter', '④ محیط ×k'],
                ['area', '⑤ مساحت ×k²'],
                ['summary', '⑥ جمع‌بندی'],
            ],
            extraControls: '<label>ضریب تشابه k:</label><input id="vsimK" type="range" min="0.5" max="3" step="0.5" value="2" style="width:130px;"><span id="vsimKVal">۲</span>',
            summary: [
                '<strong>تشابه = هم‌شکلی:</strong> زاویه‌های متناظر مساوی و نسبت ضلع‌های متناظر ثابت (برابر k).',
                '<strong>ضلع‌ها:</strong> هر ضلع k برابر می‌شود؛ پس نسبت هر جفت ضلع متناظر k است: $\\frac{a\'}{a} = \\frac{b\'}{b} = \\frac{c\'}{c} = k$.',
                '<strong>محیط:</strong> چون محیط جمع ضلع‌هاست، $P\' = kP$؛ اما <strong>مساحت</strong> حاصل‌ضرب دو بعد است، پس $S\' = k^2 S$ — دو بار k!',
                '💡 تست دوئولینگویی: اگر k = ۱۰ باشد، ضلع‌ها ۱۰ برابر ولی مساحت ۱۰۰ برابر می‌شود؛ برای همین مورچه با افتادن جای مشکلی نمی‌افتد ولی انسان می‌افتد — مقیاس مساحت و وزن با هم بازی نمی‌کند!',
            ],
        });

        // ---------- کنترل‌ها ----------
        const SL_K = document.getElementById('vsimK');
        const K_VAL = document.getElementById('vsimKVal');
        function kVal() { return SL_K ? (Number(SL_K.value) || 2) : 2; }
        function syncVals() { if (K_VAL) K_VAL.textContent = fa(kVal()); }
        if (SL_K) SL_K.addEventListener('input', function () { syncVals(); draw(); });

        // ---------- متن مراحل ----------
        const STEPS = ['meaning', 'sides', 'angles', 'perimeter', 'area', 'summary'];

        const STEP_META = {
            meaning: {
                title: 'تشابه یعنی هم‌شکلی',
                formula: '$\\triangle ABC \\sim \\triangle A\'B\'C\'$',
                lines: () => [
                    { text: 'دو مثلث متشابه‌اند اگر زاویه‌هایشان جفت‌جفت مساوی و ضلع‌هایشان با نسبت ثابت متناسب باشند.', strong: true },
                    { text: 'نماد تشابه «~» است؛ با هم‌نهشتی فرق دارد: در تشابه فقط «شکل» یکی است، اندازه نه.', accent: true },
                    { text: 'مثلث ما ۳-۴-۵ است (قائم‌الزاویه!). با اسلایدر k آن را بزرگ و کوچک کن — شکل هیچ‌وقت کج نمی‌شود!' },
                ],
            },
            sides: {
                title: 'نسبت ضلع‌ها = k',
                formula: function () {
                    const k = kVal();
                    return '$\\frac{a\'}{a} = \\frac{b\'}{b} = \\frac{c\'}{c} = ' + k + '$';
                },
                lines: function () {
                    const k = kVal();
                    return [
                        { text: 'هر ضلع مثلث بزرگ دقیقاً k برابر ضلع متناظر است: $3 \\to ' + (3 * k) + '$ ، $4 \\to ' + (4 * k) + '$ ، $5 \\to ' + (5 * k) + '$.', strong: true },
                        { text: 'روی بوم، علامت‌های هم‌شمار روی ضلع‌های متناظر، جفت‌بودنشان را نشان می‌دهند.', accent: true },
                        { text: 'چرا این‌قدر مهم؟ چون k معلوم باشد، همهٔ اندازه‌های شکل بزرگ را بدون اندازه‌گیری می‌توانی حساب کنی — راز نقشه‌ها همین است!' },
                    ];
                },
            },
            angles: {
                title: 'زاویه‌ها عین همان می‌مانند',
                formula: '$\\alpha \\approx 36.9^\\circ$ ، $\\beta \\approx 53.1^\\circ$ ، $\\gamma = 90^\\circ$',
                lines: () => [
                    { text: 'بزرگ‌کردن شکل، زاویه‌ها را عوض نمی‌کند؛ وگرنه شکل «کج» می‌شد و دیگر هم‌شکل نبود!', strong: true },
                    { text: 'در مثلث ۳-۴-۵: زاویه‌های تیز حدود $36.9^\\circ$ و $53.1^\\circ$ هستند و زاویهٔ سوم قائمه (۹۰°) — در مثلث بزرگ هم دقیقاً همین‌ها.', accent: true },
                    { text: 'روی بوم، قوس‌های هم‌رنگ روی هر دو مثلث، زاویه‌های مساوی را جفت می‌کنند.' },
                ],
            },
            perimeter: {
                title: 'محیط ×k',
                formula: function () {
                    const k = kVal();
                    return '$P\' = kP = ' + k + ' \\times 12 = ' + (12 * k) + '$';
                },
                lines: function () {
                    const k = kVal();
                    return [
                        { text: 'محیط جمع سه ضلع است: $P = 3 + 4 + 5 = 12$.', strong: true },
                        { text: 'در مثلث بزرگ: $P\' = 3k + 4k + 5k = (3+4+5)k = 12k$. الان: $P\' = ' + (12 * k) + '$.', accent: true },
                        { text: 'یعنی محیط هم دقیقاً مثل ضلع‌ها k برابر می‌شود — منطقی است، نه؟ فقط یک ضریب k از کل جمع بیرون می‌آید!' },
                    ];
                },
            },
            area: {
                title: 'مساحت ×k²',
                formula: function () {
                    const k = kVal();
                    return '$S\' = k^2 S = ' + k + '^2 \\times 6 = ' + (6 * k * k) + '$';
                },
                lines: function () {
                    const k = kVal();
                    return [
                        { text: 'مساحت مثلث: $S = \\frac{1}{2} \\times 4 \\times 3 = 6$.', strong: true },
                        { text: 'در مثلث بزرگ: $S\' = \\frac{1}{2} \\times 4k \\times 3k = 6k^2$. الان: $S\' = ' + (6 * k * k) + '$ — مساحت ' + fa(k * k) + ' برابر شده، نه ' + fa(k) + ' برابر!', strong: true },
                        { text: 'چون «دو» بعد در ضرب شرکت می‌کنند، k دو بار می‌آید: $k \\times k = k^2$. این مهم‌ترین نکتهٔ فصل تشابه است!', accent: true },
                    ];
                },
            },
            summary: {
                title: 'جمع‌بندی تشابه',
                formula: '$P\' = kP$ ، $S\' = k^2 S$',
                lines: () => [
                    { text: 'ضلع‌ها: ×k — زاویه‌ها: بدون تغییر.', strong: true },
                    { text: 'محیط: ×k (یک بعد) — مساحت: ×k² (دو بعد).', accent: true },
                    { text: 'دو مثلث متشابه‌اند اگر دو زاویه‌شان مساوی باشد (حالت AA) یا نسبت دو ضلع مساوی و زاویهٔ بین‌شان برابر و…' },
                    { text: '🚀 در پایهٔ نهم این ابزار را برای «تناسب در مثلث‌های قائم‌الزاویه» و رابطه‌های وتر و ارتفاع هم به‌کار می‌بری!' },
                ],
            },
        };

        // ---------- ترسیم ----------
        function draw() {
            const canvas = document.getElementById(pfx + 'Canvas');
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            const sc = fit(canvas, BW, BH).scale;
            ctx.setTransform(sc, 0, 0, sc, 0, 0);
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, BW, BH);

            const step = STEPS[idx];
            const k = kVal();
            const u = Math.min(56, 430 / (4 * (1 + k)));
            const ox = 70, oy = 380;
            const gap = 120;

            const A = { x: ox, y: oy }, B = { x: ox + 4 * u, y: oy }, C = { x: ox, y: oy - 3 * u };
            const ox2 = ox + 4 * u + gap;
            const A2 = { x: ox2, y: oy }, B2 = { x: ox2 + 4 * k * u, y: oy }, C2 = { x: ox2, y: oy - 3 * k * u };

            const degB = Math.atan2(3, 4) * 180 / Math.PI;
            const degC = Math.atan2(4, 3) * 180 / Math.PI;

            poly(ctx, [A, B, C], 'rgba(45,212,191,0.2)', '#2dd4bf', 2.4);
            poly(ctx, [A2, B2, C2], 'rgba(244,114,182,0.18)', '#f472b6', 2.4);
            rightAngleMark(ctx, A, B, C, Math.min(14, u * 0.35), '#fde68a');
            rightAngleMark(ctx, A2, B2, C2, Math.min(14, u * 0.35), '#fde68a');

            // قوس زاویه‌های متناظر
            angleArc(ctx, B, A, C, Math.min(26, u * 0.7), 'rgba(99,102,241,0.35)', '#818cf8');
            angleArc(ctx, B2, A2, C2, Math.min(26, u * 0.7 * k), 'rgba(99,102,241,0.35)', '#818cf8');
            angleArc(ctx, C, A, B, Math.min(26, u * 0.7), 'rgba(251,191,36,0.35)', '#fbbf24');
            angleArc(ctx, C2, A2, B2, Math.min(26, u * 0.7 * k), 'rgba(251,191,36,0.35)', '#fbbf24');

            const numFmt = function (v) { return fa(Math.round(v * 100) / 100); };

            // برچسب ضلع‌ها
            lbl(ctx, '۴', (A.x + B.x) / 2, A.y + 16, { color: '#5eead4', bold: true, size: 14 });
            lbl(ctx, '۳', A.x - 16, (A.y + C.y) / 2, { color: '#fbbf24', bold: true, size: 14 });
            lbl(ctx, '۵', (B.x + C.x) / 2 + 18, (B.y + C.y) / 2 - 12, { color: '#f9a8d4', bold: true, size: 14 });
            lbl(ctx, numFmt(4 * k), (A2.x + B2.x) / 2, B2.y + 16, { color: '#5eead4', bold: true, size: 14 });
            lbl(ctx, numFmt(3 * k), A2.x - 18, (A2.y + C2.y) / 2, { color: '#fbbf24', bold: true, size: 14 });
            lbl(ctx, numFmt(5 * k), (B2.x + C2.x) / 2 + 18, (B2.y + C2.y) / 2 - 12, { color: '#f9a8d4', bold: true, size: 14 });

            lbl(ctx, 'α ≈ ' + fa(Math.round(degB * 10) / 10) + '°', B.x + 40, B.y - 24, { color: '#a5b4fc', size: 12 });
            lbl(ctx, 'β ≈ ' + fa(Math.round(degC * 10) / 10) + '°', C.x + 34, C.y + 20, { color: '#fde68a', size: 12 });

            lbl(ctx, 'شکل اصلی', (A.x + B.x) / 2, oy + 44, { color: '#5eead4', size: 14, bold: true });
            lbl(ctx, 'شکل بزرگ‌شده (×' + fa(k) + ')', (A2.x + B2.x) / 2, oy + 44, { color: '#f9a8d4', size: 14, bold: true });

            if (step === 'meaning') {
                lbl(ctx, '~', (B.x + A2.x) / 2, (C.y + C2.y) / 2 + 60, { color: '#fde68a', bold: true, size: 52 });
                lbl(ctx, 'هم‌شکل، نه هم‌اندازه!', (B.x + A2.x) / 2, (C.y + C2.y) / 2 + 110, { color: '#94a3b8', size: 15 });
            } else if (step === 'sides') {
                // فلش‌های متناظر بین ضلع‌ها
                seg(ctx, B.x + 8, B.y - 8, B2.x - 8, B2.y - 8, 'rgba(94,234,212,0.5)', 1.6, [4, 4]);
                lbl(ctx, '×' + fa(k), (B.x + B2.x) / 2, B.y - 22, { color: '#5eead4', size: 14, bold: true });
            } else if (step === 'angles') {
                lbl(ctx, 'قوس‌های هم‌رنگ = زاویه‌های مساوی', BW / 2, 60, { color: '#94a3b8', size: 14 });
            } else if (step === 'perimeter') {
                lbl(ctx, 'P = ۱۲', (A.x + B.x) / 2, oy + 70, { color: '#5eead4', bold: true, size: 16 });
                lbl(ctx, "P′ = " + fa(12 * k), (A2.x + B2.x) / 2, oy + 70, { color: '#f9a8d4', bold: true, size: 16 });
                lbl(ctx, '(۳+۴+۵)k = ۱۲k', BW / 2, 60, { color: '#94a3b8', size: 14 });
            } else if (step === 'area') {
                lbl(ctx, 'S = ۶', A.x + u, C.y + 3 * u / 2, { color: '#5eead4', bold: true, size: 17 });
                lbl(ctx, "S′ = " + fa(6 * k * k), A2.x + 2 * k * u, C2.y + 3 * k * u / 2, { color: '#f9a8d4', bold: true, size: 17 });
                lbl(ctx, '½ × 4k × 3k = 6k²', BW / 2, 60, { color: '#94a3b8', size: 14 });
            }

            canvas._proofRedraw = draw;
        }

        // ---------- ناوبری ----------
        let idx = 0;

        function goStep(i, silent) {
            idx = Math.max(0, Math.min(STEPS.length - 1, i));
            syncVals();
            narrate(pfx, idx, STEPS, STEP_META);
            draw();
            if (!silent) {
                const nEl = document.getElementById(pfx + 'Narration');
                if (nEl && nEl.scrollIntoView) nEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }

        wireControls(pfx, {
            move: d => goStep(idx + d),
            pick: key => { const i = STEPS.indexOf(key); if (i >= 0) goStep(i, true); },
            reset: () => { if (SL_K) SL_K.value = '2'; goStep(0); },
        });

        goStep(0, true);
    };

    /* ================================================================
     *  ماژول ۵ — g9powers: قوانین توان صحیح (فصل ۴)
     * ================================================================ */

    R.renderers.g9powers = function (container) {
        const pfx = 'vpow';
        const BW = 660, BH = 470;

        container.innerHTML = shell({
            pfx: pfx,
            icon: '⚡',
            title: 'قوانین توان صحیح',
            subtitle: 'فصل ۴ کتاب ریاضی نهم — ضرب توان‌ها، راز توان صفر، معنی توان منفی و نماد علمی.',
            intro: [
                'توان یعنی ضربِ تکراری: $2^4 = 2 \\times 2 \\times 2 \\times 2 = 16$. به عدد پایین (نما) می‌گوییم چند بار پایه در خودش ضرب شده است.',
                'در این فصل قوانین توان را «کشف» می‌کنیم نه حفظ: چرا $a^m \\times a^n = a^{m+n}$؟ چرا $a^0 = 1$؟ و چرا توان منفی یعنی «یک‌روی» گرفتن؟',
                '🎮 همهٔ جدول‌ها زنده‌اند: پایه و توان‌ها را عوض کن و به الگوی «هر پله یک تقسیم» دقت کن — قوانین خودشان را نشانت می‌دهند!',
            ],
            stepOptions: [
                ['positive', '① توان مثبت: ضرب تکراری'],
                ['multiply', '② ضرب توان‌ها: aᵐ×aⁿ=aᵐ⁺ⁿ'],
                ['zero', '③ توان صفر: a⁰=1'],
                ['negative', '④ توان منفی: یک‌روی'],
                ['scientific', '⑤ نماد علمی'],
                ['summary', '⑥ جمع‌بندی'],
            ],
            extraControls: '' +
                '<span id="vpowBaseCtl" style="display:none; gap:8px; align-items:center;"><label>پایه a:</label><input id="vpowA" type="range" min="2" max="5" step="1" value="2" style="width:80px;"><span id="vpowAVal">۲</span></span>' +
                '<span id="vpowMCtl" style="display:none; gap:8px; align-items:center;"><label>m:</label><input id="vpowM" type="range" min="1" max="4" step="1" value="3" style="width:80px;"><span id="vpowMVal">۳</span></span>' +
                '<span id="vpowNCtl" style="display:none; gap:8px; align-items:center;"><label>n:</label><input id="vpowN" type="range" min="1" max="3" step="1" value="2" style="width:80px;"><span id="vpowNVal">۲</span></span>' +
                '<span id="vpowSciCtl" style="display:none; gap:8px; align-items:center; flex-wrap:wrap;">' +
                    '<label>رقم:</label><input id="vpowD" type="range" min="1" max="9" step="1" value="3" style="width:80px;"><span id="vpowDVal">۳</span>' +
                    '<label>توان ۱۰:</label><input id="vpowE" type="range" min="1" max="8" step="1" value="5" style="width:80px;"><span id="vpowEVal">۵</span>' +
                '</span>',
            summary: [
                '<strong>قوانین توان (برای a ≠ 0):</strong> ضرب توان‌ها جمع می‌شود: $a^m \\times a^n = a^{m+n}$؛ تقسیم توان‌ها کم می‌شود: $a^m \\div a^n = a^{m-n}$؛ توانِ توان ضرب می‌شود: $(a^m)^n = a^{mn}$.',
                '<strong>توان صفر:</strong> $a^0 = 1$ — از الگوی «هر پله یک تقسیم بر a» نتیجه می‌شود، نه یک قرارداد بی‌دلیل!',
                '<strong>توان منفی:</strong> $a^{-n} = \\frac{1}{a^n}$ — توان منفی یعنی یک‌روی؛ مثلاً $10^{-3} = 0.001$.',
                '<strong>نماد علمی:</strong> هر عدد را می‌توان به شکل $c \\times 10^n$ (با $1 \\le c < 10$) نوشت؛ مثل سرعت نور $3 \\times 10^8$ متر بر ثانیه.',
            ],
        });

        // ---------- کنترل‌ها ----------
        const $id = s => document.getElementById(s);
        const SL = { a: $id('vpowA'), m: $id('vpowM'), n: $id('vpowN'), d: $id('vpowD'), e: $id('vpowE') };
        const GROUPS = { base: 'vpowBaseCtl', m: 'vpowMCtl', n: 'vpowNCtl', sci: 'vpowSciCtl' };

        function val(key, def) { return SL[key] ? (Number(SL[key].value) || def) : def; }
        function showGroups(keys) {
            for (const g in GROUPS) {
                const el = $id(GROUPS[g]);
                if (el) el.style.display = (keys.indexOf(g) >= 0) ? '' : 'none';
            }
        }
        function syncVals() {
            const set = function (id, v) { const el = $id(id); if (el) el.textContent = fa(v); };
            set('vpowAVal', val('a', 2));
            set('vpowMVal', val('m', 3));
            set('vpowNVal', val('n', 2));
            set('vpowDVal', val('d', 3));
            set('vpowEVal', val('e', 5));
        }
        Object.keys(SL).forEach(function (k) { if (SL[k]) SL[k].addEventListener('input', function () { syncVals(); draw(); }); });

        // ---------- محاسبات ----------
        function p(a, m) { let r = 1; for (let i = 0; i < m; i++) r *= a; return r; }
        function chain(a, m) { const arr = []; for (let i = 0; i < m; i++) arr.push(a); return arr.join('×'); }

        // ---------- متن مراحل ----------
        const STEPS = ['positive', 'multiply', 'zero', 'negative', 'scientific', 'summary'];

        const STEP_META = {
            positive: {
                title: 'توان مثبت: ضرب تکراری',
                formula: function () {
                    const a = val('a', 2), m = val('m', 3);
                    return '$' + a + '^{' + m + '} = ' + p(a, m) + '$';
                },
                lines: function () {
                    const a = val('a', 2), m = val('m', 3);
                    return [
                        { text: 'پایه a و نمای m یعنی: m بار ضرب a در خودش. روی بوم m ردیف می‌بینی که هر ردیف a توپ دارد.', strong: true },
                        { text: '$' + a + '^{' + m + '} = ' + chain(a, m) + ' = ' + p(a, m) + '$', accent: true },
                        { text: 'دقت کن توان روی «ضرب» ساخته می‌شود؛ جمع نیست! $2^3 \\ne 2 \\times 3$.' },
                    ];
                },
            },
            multiply: {
                title: 'ضرب توان‌ها: aᵐ×aⁿ=aᵐ⁺ⁿ',
                formula: function () {
                    const a = val('a', 2), m = val('m', 3), n = val('n', 2);
                    return '$' + a + '^{' + m + '} \\times ' + a + '^{' + n + '} = ' + a + '^{' + (m + n) + '} = ' + p(a, m + n) + '$';
                },
                lines: function () {
                    const a = val('a', 2), m = val('m', 3), n = val('n', 2);
                    return [
                        { text: 'دو دسته توپ داریم: یکی ' + fa(m) + ' ردیف و یکی ' + fa(n) + ' ردیف؛ هر ردیف ' + fa(a) + ' توپ.', strong: true },
                        { text: 'روی هم که بگذاریم: $' + (m + n) + '$ ردیف! پس $' + a + '^{' + m + '} \\times ' + a + '^{' + n + '} = ' + a + '^{' + (m + n) + '}$ — نماها جمع می‌شوند چون تعداد ضرب‌ها جمع می‌شود.', accent: true },
                        { text: 'شرط قانون: پایه‌ها یکسان باشند و ضرب باشیم؛ برای جمع جواب نمی‌دهد!' },
                    ];
                },
            },
            zero: {
                title: 'توان صفر: a⁰ = 1',
                formula: function () {
                    const a = val('a', 2);
                    return '$' + a + '^0 = 1$';
                },
                lines: function () {
                    const a = val('a', 2);
                    return [
                        { text: 'از بالا شروع کن و هر پله یک بار بر a تقسیم کن: $' + a + '^4 = ' + p(a, 4) + '$ ، $' + a + '^3 = ' + p(a, 3) + '$ ، $' + a + '^2 = ' + p(a, 2) + '$ ، $' + a + '^1 = ' + a + '$…', strong: true },
                        { text: 'یک پله دیگر پایین برویم: $' + a + ' \\div ' + a + ' = 1$ — پس $' + a + '^0$ باید ۱ باشد تا الگو نشکند!', accent: true },
                        { text: 'پس $a^0 = 1$ یک «قرارداد الگویی» است: برای هر a مخالف صفر درست است.' },
                    ];
                },
            },
            negative: {
                title: 'توان منفی: یک‌روی',
                formula: function () {
                    const a = val('a', 2);
                    return '$' + a + '^{-1} = \\frac{1}{' + a + '}$ ، $' + a + '^{-2} = \\frac{1}{' + p(a, 2) + '}$';
                },
                lines: function () {
                    const a = val('a', 2);
                    return [
                        { text: 'از $a^0 = 1$ هم یک پله پایین‌تر برویم: تقسیم بر a یعنی $\\frac{1}{a}$. پس $' + a + '^{-1} = \\frac{1}{' + a + '}$.', strong: true },
                        { text: 'قانون کلی: $a^{-n} = \\frac{1}{a^n}$ — توان منفی یعنی یک‌روی همان توان مثبت.', accent: true },
                        { text: 'مثال آشنا: $10^{-1} = 0.1$ (یک‌دهم) و $10^{-3} = 0.001$ (یک‌هزارم).' },
                    ];
                },
            },
            scientific: {
                title: 'نماد علمی',
                formula: function () {
                    const d = val('d', 3), e = val('e', 5);
                    return '$' + (d * Math.pow(10, e)) + ' = ' + d + ' \\times 10^{' + e + '}$';
                },
                lines: function () {
                    const d = val('d', 3), e = val('e', 5);
                    return [
                        { text: 'اعداد خیلی بزرگ (یا خیلی کوچک) را خلاصه می‌نویسیم: یک عدد بین ۱ تا ۱۰ ضربدر توانی از ۱۰.', strong: true },
                        { text: fa(d * Math.pow(10, e)) + ' = ' + fa(d) + ' × ۱۰ به توان ' + fa(e) + ' — صفرها به توان تبدیل شدند!', accent: true },
                        { text: 'در علم همه‌جا همین شکل است: جرم زمین حدود $6 \\times 10^{24}$ کیلوگرم و قطر ویروس حدود $10^{-7}$ متر.' },
                    ];
                },
            },
            summary: {
                title: 'جمع‌بندی قوانین توان',
                formula: '$a^m \\times a^n = a^{m+n}$ ، $a^0 = 1$ ، $a^{-n} = \\frac{1}{a^n}$',
                lines: () => [
                    { text: 'ضرب توان‌ها → جمع نماها. تقسیم توان‌ها → تفریق نماها: $a^m \\div a^n = a^{m-n}$.', strong: true },
                    { text: 'توانِ توان → ضرب نماها: $(a^m)^n = a^{mn}$.', strong: true },
                    { text: 'توان صفر → ۱ (الگوی تقسیم) و توان منفی → یک‌روی.', accent: true },
                    { text: '⚡ شرط همهٔ قوانین: پایه‌ها یکسان و مخالف صفر باشند. حالا سراغ ریشه‌ها برو — توان کسری منتظرت است!' },
                ],
            },
        };

        // ---------- ترسیم ----------
        function dotGrid(ctx, x0, y0, rows, cols, gapX, gapY, r, color) {
            for (let rI = 0; rI < rows; rI++) {
                for (let cI = 0; cI < cols; cI++) {
                    dot(ctx, x0 + cI * gapX, y0 + rI * gapY, r, color);
                }
            }
        }

        function draw() {
            const canvas = document.getElementById(pfx + 'Canvas');
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            const sc = fit(canvas, BW, BH).scale;
            ctx.setTransform(sc, 0, 0, sc, 0, 0);
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, BW, BH);

            const step = STEPS[idx];
            const a = val('a', 2), m = val('m', 3), n = val('n', 2);

            if (step === 'positive') {
                const gx = 22, gy = 22, r = 7;
                const gridW = a * gx, gridH = m * gy;
                const x0 = BW / 2 - gridW / 2 + gx / 2 - r, y0 = 90 - gy / 2 + r;
                ctx.fillStyle = 'rgba(45,212,191,0.08)';
                ctx.fillRect(BW / 2 - gridW / 2 - 22, y0 - 26, gridW + 44, gridH + 52);
                dotGrid(ctx, x0, y0, m, a, gx, gy, r, '#2dd4bf');
                lbl(ctx, fa(m) + ' ردیف × ' + fa(a) + ' توپ', BW / 2, 62, { color: '#94a3b8', size: 14 });
                lbl(ctx, chain(a, m) + ' = ' + p(a, m), BW / 2, y0 + gridH + 46, { color: '#5eead4', bold: true, size: 18 });
                lbl(ctx, '= ' + fa(a) + '^' + fa(m), BW / 2, y0 + gridH + 78, { color: '#94a3b8', size: 15 });
            } else if (step === 'multiply') {
                const gx = 20, gy = 20, r = 6;
                const gridW = a * gx;
                const lx = 170, rx = 490;
                dotGrid(ctx, lx - gridW / 2 + r, 80, m, a, gx, gy, r, '#2dd4bf');
                dotGrid(ctx, rx - gridW / 2 + r, 80, n, a, gx, gy, r, '#818cf8');
                lbl(ctx, fa(a) + '^' + fa(m), lx, 80 + m * gy + 26, { color: '#5eead4', bold: true, size: 15 });
                lbl(ctx, fa(a) + '^' + fa(n), rx, 80 + n * gy + 26, { color: '#a5b4fc', bold: true, size: 15 });
                lbl(ctx, '×', (lx + rx) / 2, 130, { color: '#fde68a', bold: true, size: 34 });
                // جمع دو دسته
                const cx = BW / 2, y0 = 250;
                dotGrid(ctx, cx - gridW / 2 + r, y0, m + n, a, gx, gy, r, '#f472b6');
                lbl(ctx, fa(m + n) + ' ردیف = ' + fa(a) + '^' + fa(m + n) + ' = ' + p(a, m + n), cx, y0 + (m + n) * gy + 40, { color: '#f9a8d4', bold: true, size: 16 });
            } else if (step === 'zero' || step === 'negative') {
                const aV = a;
                const rows = [];
                if (step === 'zero') {
                    for (let e = 4; e >= 0; e--) rows.push([fa(aV) + '^' + fa(e), fa(p(aV, e))]);
                } else {
                    rows.push([fa(aV) + '^1', fa(aV)]);
                    rows.push([fa(aV) + '^0', '۱']);
                    rows.push([fa(aV) + '^(−1)', '۱/' + fa(aV)]);
                    rows.push([fa(aV) + '^(−2)', '۱/' + fa(p(aV, 2))]);
                }
                const y0 = 92, dy = 66;
                rows.forEach(function (r, i) {
                    const y = y0 + i * dy;
                    lbl(ctx, r[0], 210, y, { color: '#e2e8f0', bold: true, size: 18 });
                    lbl(ctx, '= ' + r[1], 430, y, { color: i >= (step === 'zero' ? 4 : 2) ? '#f9a8d4' : '#94a3b8', bold: true, size: 18 });
                    if (i < rows.length - 1) {
                        lbl(ctx, '↓ ÷ ' + fa(aV), 320, y + dy / 2, { color: 'rgba(253,230,138,0.75)', size: 14, bold: true });
                    }
                });
                if (step === 'zero') {
                    lbl(ctx, 'الگو را نشکن: a⁰ = ۱', 545, y0 + 4 * dy, { color: '#86efac', bold: true, size: 15 });
                } else {
                    lbl(ctx, 'یک‌روی گرفتن = توان منفی', 545, y0 + 3 * dy, { color: '#86efac', bold: true, size: 15 });
                }
            } else if (step === 'scientific') {
                const d = val('d', 3), e = val('e', 5);
                const big = d * Math.pow(10, e);
                lbl(ctx, fa(big), BW / 2, 90, { color: '#e2e8f0', bold: true, size: 30 });
                lbl(ctx, '= ' + fa(d) + ' × ۱۰^' + fa(e), BW / 2, 135, { color: '#f9a8d4', bold: true, size: 22 });
                // محور لگاریتمی
                const y0 = 300, x0 = 90, x1 = 580;
                seg(ctx, x0, y0, x1 + 20, y0, '#94a3b8', 2);
                for (let t = 0; t <= e; t++) {
                    const x = x0 + (x1 - x0) * t / e;
                    seg(ctx, x, y0 - 8, x, y0 + 8, '#cbd5e1', 2);
                    lbl(ctx, '۱۰^' + fa(t), x, y0 + 28, { color: '#cbd5e1', size: 12 });
                }
                dot(ctx, x1, y0, 9, '#ec4899');
                lbl(ctx, 'مقیاس توان‌های ۱۰ — هر پرش ×۱۰', BW / 2, y0 + 66, { color: '#94a3b8', size: 14 });
            } else if (step === 'summary') {
                const rows = [
                    'aᵐ × aⁿ = aᵐ⁺ⁿ',
                    'aᵐ ÷ aⁿ = aᵐ⁻ⁿ',
                    '(aᵐ)ⁿ = aᵐⁿ',
                    'a⁰ = ۱',
                    'a⁻ⁿ = ۱/aⁿ',
                ];
                rows.forEach(function (t, i) {
                    const y = 90 + i * 66;
                    ctx.fillStyle = 'rgba(148,163,184,0.07)';
                    ctx.fillRect(150, y - 24, 360, 50);
                    lbl(ctx, t, BW / 2, y, { color: i % 2 ? '#a5b4fc' : '#5eead4', bold: true, size: 20 });
                });
                lbl(ctx, 'شرط: پایه یکسان و a ≠ ۰', BW / 2, 425, { color: '#94a3b8', size: 14 });
            }

            canvas._proofRedraw = draw;
        }

        // ---------- ناوبری ----------
        let idx = 0;

        function goStep(i, silent) {
            idx = Math.max(0, Math.min(STEPS.length - 1, i));
            showGroups({
                positive: ['base', 'm'],
                multiply: ['base', 'm', 'n'],
                zero: ['base'],
                negative: ['base'],
                scientific: ['sci'],
                summary: [],
            }[STEPS[idx]] || []);
            syncVals();
            narrate(pfx, idx, STEPS, STEP_META);
            draw();
            if (!silent) {
                const nEl = document.getElementById(pfx + 'Narration');
                if (nEl && nEl.scrollIntoView) nEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }

        wireControls(pfx, {
            move: d => goStep(idx + d),
            pick: key => { const i = STEPS.indexOf(key); if (i >= 0) goStep(i, true); },
            reset: function () {
                const defs = { vpowA: '2', vpowM: '3', vpowN: '2', vpowD: '3', vpowE: '5' };
                for (const id in defs) { const el = $id(id); if (el) el.value = defs[id]; }
                goStep(0);
            },
        });

        goStep(0, true);
    };

    /* ================================================================
     *  ماژول ۶ — g9identity: اتحادها با مدل مساحت (فصل ۵) — راند ۱۳
     *  قبلاً کارتِ این بخش ثبت شده بود ولی renderer وجود نداشت → صفحهٔ خالی!
     * ================================================================ */

    R.renderers.g9identity = function (container) {
        const pfx = 'vidn';
        const STEPS = ['sq', 'parts', 'conj', 'check'];
        const META = {
            sq: { title: 'مربع بزرگ (a+b)²', lines: [
                { text: 'ضلع مربع بزرگ <b>a + b</b> است — پس مساحتش $(a+b)^2$ است.', strong: true },
                { text: 'با لغزنده‌ها a و b را عوض کن؛ مربع بزرگ همیشه از ۴ قطعه ساخته می‌شود.' },
            ], formula: '$(a+b)^2 = a^2 + 2ab + b^2$' },
            parts: { title: 'چهار قطعه را ببین', lines: [
                { text: 'مربع بزرگ از ۴ قطعه ساخته شده: مربع $a^2$، مربع $b^2$ و دو مستطیل $ab$.', strong: true },
                { text: 'مساحت کل = مجموع مساحت ۴ قطعه — این یعنی اتحاد مربع دوجمله‌ای!', accent: true },
            ], formula: function () {
                const a = val('A', 3), b = val('B', 2);
                return '$(' + a + '+' + b + ')^2 = ' + (a * a) + ' + 2\\times' + (a * b) + ' + ' + (b * b) + ' = ' + ((a + b) * (a + b)) + '$';
            } },
            conj: { title: 'اتحاد مزدوج با بریدن', lines: [
                { text: 'از مربع $a^2$ یک گوشهٔ $b^2$ ببر: شکل L می‌ماند که مساحتش $a^2 - b^2$ است.', strong: true },
                { text: 'همان شکل L را می‌شود مستطیلی با ضلع‌های $(a+b)$ و $(a-b)$ چید — پس هم‌مساحت‌اند!', accent: true },
            ], formula: '$(a+b)(a-b) = a^2 - b^2$' },
            check: { title: 'آزمون با عددهای خودت', lines: [
                { text: 'با همان a و b لغزنده‌ها حساب کن: دو طرف هر اتحاد باید مساوی شوند.', strong: true },
                { text: 'اتحاد یعنی تساوی برای «هر» عدد — نه فقط یک مثال.', accent: true },
            ], formula: function () {
                const a = val('A', 3), b = val('B', 2);
                return '$(a+b)(a-b) = ' + (a + b) + '\\times' + (a - b) + ' = ' + ((a + b) * (a - b)) + ' = ' + (a * a) + ' - ' + (b * b) + '$';
            } },
        };
        let idx = 0;
        container.innerHTML = shell({
            pfx, icon: '🟩', title: 'اتحادها با مدل مساحت',
            subtitle: 'فصل ۵ ریاضی نهم — عبارت‌های جبری',
            intro: ['اتحادها را حفظ نکن — ببین! مربع و مستطیل را قطعه‌قطعه می‌کنیم تا مساوی بودنِ دو طرفِ اتحاد با چشم دیده شود.'],
            stepOptions: STEPS.map((k, i) => [k, fa(i + 1) + '. ' + META[k].title]),
            extraControls: '<label style="margin-inline-start:14px;">a:</label><input type="range" id="' + pfx + 'A" min="1" max="6" value="3" style="width:96px;">' +
                '<label style="margin-inline-start:10px;">b:</label><input type="range" id="' + pfx + 'B" min="1" max="6" value="2" style="width:96px;">',
            summary: ['$(a+b)^2 = a^2 + 2ab + b^2$ — مربع بزرگ = چهار قطعه.', '$(a+b)(a-b) = a^2 - b^2$ — شکل L = مستطیلِ هم‌مساحت.', 'مدل مساحت برای هر عدد a و b درست است.'],
        });
        const canvas = document.getElementById(pfx + 'Canvas');
        const ctx = canvas.getContext('2d');
        function val(id, def) { const el = document.getElementById(pfx + id); const v = parseFloat(el && el.value); return Number.isFinite(v) ? v : def; }
        function draw() {
            fit(canvas, 760, 420);
            ctx.clearRect(0, 0, cw(canvas), ch(canvas));
            const step = STEPS[idx];
            const a = val('A', 3), b = val('B', 2);
            if (step === 'sq' || step === 'parts') {
                const u = Math.min(44, 300 / (a + b));
                const S = (a + b) * u;
                const px0 = cw(canvas) / 2 - S / 2, py0 = 350;
                if (step === 'parts') {
                    poly(ctx, [{ x: px0, y: py0 - a * u }, { x: px0 + a * u, y: py0 - a * u }, { x: px0 + a * u, y: py0 }, { x: px0, y: py0 }], 'rgba(74,222,128,.30)', '#4ade80', 2);
                    poly(ctx, [{ x: px0, y: py0 - S }, { x: px0 + a * u, y: py0 - S }, { x: px0 + a * u, y: py0 - a * u }, { x: px0, y: py0 - a * u }], 'rgba(96,165,250,.28)', '#60a5fa', 2);
                    poly(ctx, [{ x: px0 + a * u, y: py0 - a * u }, { x: px0 + S, y: py0 - a * u }, { x: px0 + S, y: py0 }, { x: px0 + a * u, y: py0 }], 'rgba(250,204,21,.26)', '#facc15', 2);
                    poly(ctx, [{ x: px0 + a * u, y: py0 - S }, { x: px0 + S, y: py0 - S }, { x: px0 + S, y: py0 - a * u }, { x: px0 + a * u, y: py0 - a * u }], 'rgba(244,114,182,.28)', '#f472b6', 2);
                    lbl(ctx, 'a² = ' + fa(a * a), px0 + a * u / 2, py0 - a * u / 2, { size: 17, color: '#86efac', bold: true });
                    lbl(ctx, 'ab = ' + fa(a * b), px0 + a * u / 2, py0 - a * u - b * u / 2, { size: 15, color: '#93c5fd', bold: true });
                    lbl(ctx, 'ab = ' + fa(a * b), px0 + a * u + b * u / 2, py0 - a * u / 2, { size: 15, color: '#fde047', bold: true });
                    lbl(ctx, 'b² = ' + fa(b * b), px0 + a * u + b * u / 2, py0 - a * u - b * u / 2, { size: 15, color: '#f9a8d4', bold: true });
                } else {
                    poly(ctx, [{ x: px0, y: py0 }, { x: px0 + S, y: py0 }, { x: px0 + S, y: py0 - S }, { x: px0, y: py0 - S }], 'rgba(74,222,128,.14)', '#4ade80', 2.6);
                }
                seg(ctx, px0, py0 + 16, px0 + a * u, py0 + 16, '#e2e8f0', 2);
                seg(ctx, px0 + a * u, py0 + 16, px0 + S, py0 + 16, '#e2e8f0', 2);
                lbl(ctx, 'a = ' + fa(a), px0 + a * u / 2, py0 + 30, { size: 14, color: '#e2e8f0' });
                lbl(ctx, 'b = ' + fa(b), px0 + a * u + b * u / 2, py0 + 30, { size: 14, color: '#e2e8f0' });
                seg(ctx, px0 + S + 16, py0, px0 + S + 16, py0 - a * u, '#e2e8f0', 2);
                seg(ctx, px0 + S + 16, py0 - a * u, px0 + S + 16, py0 - S, '#e2e8f0', 2);
                lbl(ctx, 'a', px0 + S + 28, py0 - a * u / 2, { size: 14, color: '#e2e8f0' });
                lbl(ctx, 'b', px0 + S + 28, py0 - a * u - b * u / 2, { size: 14, color: '#e2e8f0' });
                lbl(ctx, 'ضلع کل = a + b = ' + fa(a + b), cw(canvas) / 2, 26, { size: 17, color: '#facc15', bold: true });
                lbl(ctx, 'مساحت کل = ' + fa(a + b) + '² = ' + fa((a + b) * (a + b)), cw(canvas) / 2, 52, { size: 15, color: '#cbd5e1' });
            } else if (step === 'conj') {
                const u2 = Math.min(34, 130 / a, 120 / (a + b));
                const y0 = 330;
                const X1 = cw(canvas) * 0.24, X2 = cw(canvas) * 0.68;
                ctx.save(); ctx.translate(X1, y0);
                poly(ctx, [
                    { x: 0, y: 0 }, { x: a * u2, y: 0 }, { x: a * u2, y: -(a - b) * u2 }, { x: (a - b) * u2, y: -(a - b) * u2 },
                    { x: (a - b) * u2, y: -a * u2 }, { x: 0, y: -a * u2 },
                ], 'rgba(74,222,128,.30)', '#4ade80', 2.4);
                lbl(ctx, 'a² − b² = ' + fa(a * a - b * b), (a - b) * u2 / 2, -a * u2 / 2, { size: 14, color: '#86efac', bold: true });
                lbl(ctx, 'گوشهٔ بریده: b² = ' + fa(b * b), (a - b) * u2 / 2, -a * u2 - 16, { size: 12.5, color: '#f9a8d4' });
                ctx.restore();
                ctx.save(); ctx.translate(X2, y0);
                poly(ctx, [{ x: 0, y: 0 }, { x: (a + b) * u2, y: 0 }, { x: (a + b) * u2, y: -(a - b) * u2 }, { x: 0, y: -(a - b) * u2 }], 'rgba(96,165,250,.28)', '#60a5fa', 2.4);
                lbl(ctx, '(a+b)(a−b) = ' + fa((a + b) * (a - b)), (a + b) * u2 / 2, -(a - b) * u2 / 2, { size: 15, color: '#93c5fd', bold: true });
                lbl(ctx, 'طول = a+b = ' + fa(a + b), (a + b) * u2 / 2, 18, { size: 13, color: '#e2e8f0' });
                lbl(ctx, 'عرض = a−b = ' + fa(a - b), (a + b) * u2 + 52, -(a - b) * u2 / 2, { size: 13, color: '#e2e8f0' });
                ctx.restore();
                lbl(ctx, 'هر دو شکل هم‌مساحت‌اند ⇒ اتحاد مزدوج', cw(canvas) / 2, 26, { size: 17, color: '#facc15', bold: true });
            } else { // check
                const rows = [
                    ['(a+b)²', '(' + fa(a) + '+' + fa(b) + ')² = ' + fa((a + b) * (a + b))],
                    ['a² + 2ab + b²', fa(a * a) + ' + ۲×' + fa(a * b) + ' + ' + fa(b * b) + ' = ' + fa(a * a + 2 * a * b + b * b)],
                    ['(a+b)(a−b)', fa(a + b) + ' × ' + fa(a - b) + ' = ' + fa((a + b) * (a - b))],
                    ['a² − b²', fa(a * a) + ' − ' + fa(b * b) + ' = ' + fa(a * a - b * b)],
                ];
                rows.forEach((r, i) => {
                    const y = 90 + i * 62;
                    ctx.fillStyle = 'rgba(148,163,184,0.08)';
                    ctx.fillRect(140, y - 24, cw(canvas) - 280, 48);
                    lbl(ctx, r[0], 260, y, { size: 16, color: '#facc15', bold: true });
                    lbl(ctx, r[1], cw(canvas) - 300, y, { size: 16, color: '#e2e8f0' });
                });
                lbl(ctx, 'دو ردیف بالا مساوی‌اند و دو ردیف پایین هم — اتحادها با هر عددی درست‌اند ✓', cw(canvas) / 2, ch(canvas) - 24, { size: 15, color: '#4ade80', bold: true });
            }
        }
        function goStep(i, silent) {
            idx = Math.max(0, Math.min(STEPS.length - 1, i));
            narrate(pfx, idx, STEPS, META);
            draw();
            if (!silent) {
                const nEl = document.getElementById(pfx + 'Narration');
                if (nEl && nEl.scrollIntoView) nEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }
        wireControls(pfx, {
            move: d => goStep(idx + d),
            pick: key => { const i = STEPS.indexOf(key); if (i >= 0) goStep(i, true); },
            reset: () => {
                const A = document.getElementById(pfx + 'A'), B = document.getElementById(pfx + 'B');
                if (A) A.value = '3';
                if (B) B.value = '2';
                goStep(0);
            },
        });
        [pfx + 'A', pfx + 'B'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('input', () => draw());
        });
        canvas._proofRedraw = draw;
        goStep(0, true);
    };

    /* ================================================================
     *  ماژول ۷ — g9line: خط و شیب (فصل ۶) — راند ۱۳
     *  renderer غایب بود؛ از مسیر یادگیری لینک دارد و صفحهٔ خالی می‌آمد!
     * ================================================================ */

    R.renderers.g9line = function (container) {
        const pfx = 'vlin';
        const STEPS = ['slope', 'intercept', 'equation', 'plot'];
        const META = {
            slope: { title: 'شیب — سرعتِ بالارفتن خط', lines: [
                { text: 'شیب = تغییر $y$ تقسیم بر تغییر $x$. با لغزندهٔ m آن را عوض کن.', strong: true },
                { text: 'مثلث راهنما روی خط: یک پا به راست (Δx) و یک پا بالا/پایین (Δy).', accent: true },
            ], formula: function () { const m = val('M', 1.5); return '$m = \\frac{\\Delta y}{\\Delta x} = ' + fa(m) + '$'; } },
            intercept: { title: 'عرض از مبدأ b', lines: [
                { text: 'خط محور y را دقیقاً در نقطهٔ $(0, b)$ قطع می‌کند.', strong: true },
                { text: 'b را با لغزنده عوض کن: خط جابه‌جا می‌شود ولی شیبش ثابت می‌ماند.', accent: true },
            ], formula: function () { const b = val('B', 2); return '$(0,\\; ' + fa(b) + ')$'; } },
            equation: { title: 'معادلهٔ خط y = mx + b', lines: [
                { text: 'هر خط با دو عدد ساخته می‌شود: شیب <b>m</b> و عرض از مبدأ <b>b</b>.', strong: true },
                { text: 'با هر تغییر لغزنده‌ها، معادلهٔ خط هم زنده عوض می‌شود.', accent: true },
            ], formula: function () {
                const m = val('M', 1.5), b = val('B', 2);
                return '$y = ' + fa(m) + 'x ' + (b >= 0 ? '+' : '-') + ' ' + fa(Math.abs(b)) + '$';
            } },
            plot: { title: 'نقاط روی خط', lines: [
                { text: 'برای هر x مقدار y از معادله درمی‌آید: $y = mx + b$.', strong: true },
                { text: 'همهٔ نقطه‌های روشن دقیقاً روی خط‌اند — خط، مکانِ همهٔ این جواب‌هاست.', accent: true },
            ], formula: function () {
                const m = val('M', 1.5), b = val('B', 2);
                const y = Math.round((m * 2 + b) * 100) / 100;
                return '$x = 2 \\Rightarrow y = ' + fa(m) + '\\times 2 ' + (b >= 0 ? '+' : '-') + ' ' + fa(Math.abs(b)) + ' = ' + fa(y) + '$';
            } },
        };
        let idx = 0;
        container.innerHTML = shell({
            pfx, icon: '📈', title: 'خط و شیب',
            subtitle: 'فصل ۶ ریاضی نهم — خط و معادلهٔ خط',
            intro: ['خط را با دو لغزنده بساز: شیب m (تندیِ بالارفتن) و عرض از مبدأ b (محل برخورد با محور y). معادلهٔ y = mx + b را زنده ببین!'],
            stepOptions: STEPS.map((k, i) => [k, fa(i + 1) + '. ' + META[k].title]),
            extraControls: '<label style="margin-inline-start:14px;">شیب m:</label><input type="range" id="' + pfx + 'M" min="-3" max="3" step="0.5" value="1.5" style="width:96px;">' +
                '<label style="margin-inline-start:10px;">عرض از مبدأ b:</label><input type="range" id="' + pfx + 'B" min="-4" max="4" step="1" value="2" style="width:96px;">',
            summary: ['شیب = Δy ÷ Δx — هر چه بزرگ‌تر، خط تندتر.', 'عرض از مبدأ = مقدار y وقتی x = ۰.', 'هر نقطهٔ روی خط، معادلهٔ y = mx + b را ارضا می‌کند.'],
        });
        const canvas = document.getElementById(pfx + 'Canvas');
        const ctx = canvas.getContext('2d');
        function val(id, def) { const el = document.getElementById(pfx + id); const v = parseFloat(el && el.value); return Number.isFinite(v) ? v : def; }
        function draw() {
            fit(canvas, 760, 440);
            ctx.clearRect(0, 0, cw(canvas), ch(canvas));
            const step = STEPS[idx];
            const m = val('M', 1.5), b = val('B', 2);
            const u = Math.min(32, (cw(canvas) - 90) / 20);
            const ox = cw(canvas) / 2, oy = ch(canvas) / 2 + 14;
            const X = v => ox + v * u, Y = v => oy - v * u;
            const yAt = x => m * x + b;
            for (let gx = -10; gx <= 10; gx++) seg(ctx, X(gx), Y(-6), X(gx), Y(6), 'rgba(148,163,184,.14)', 1);
            for (let gy = -6; gy <= 6; gy++) seg(ctx, X(-10), Y(gy), X(10), Y(gy), 'rgba(148,163,184,.14)', 1);
            seg(ctx, X(-10) - 8, Y(0), X(10) + 14, Y(0), '#94a3b8', 2.2);
            seg(ctx, X(0), Y(-6) + 10, X(0), Y(6) - 14, '#94a3b8', 2.2);
            for (let t = -8; t <= 8; t += 2) { if (t !== 0) lbl(ctx, fa(t), X(t), Y(0) + 15, { size: 11.5, color: '#94a3b8' }); }
            for (let t = -4; t <= 4; t += 2) { if (t !== 0) lbl(ctx, fa(t), X(0) - 17, Y(t), { size: 11.5, color: '#94a3b8' }); }
            seg(ctx, X(-10), Y(yAt(-10)), X(10), Y(yAt(10)), '#7ec0ee', 3);
            // مثلث راهنمای شیب (بین x=۰ و x=۲)
            seg(ctx, X(0), Y(yAt(0)), X(2), Y(yAt(0)), '#facc15', 2.4, [6, 4]);
            seg(ctx, X(2), Y(yAt(0)), X(2), Y(yAt(2)), '#4ade80', 2.4, [6, 4]);
            lbl(ctx, 'Δx = ۲', X(1), Y(yAt(0)) + 16, { size: 13, color: '#facc15', bold: true });
            lbl(ctx, 'Δy = ' + fa(2 * m), X(2) + 42, Y((yAt(0) + yAt(2)) / 2), { size: 13, color: '#4ade80', bold: true });
            lbl(ctx, 'شیب m = Δy÷Δx = ' + fa(m), cw(canvas) / 2, 24, { size: 16, color: '#facc15', bold: true });
            if (idx >= 1) {
                dot(ctx, X(0), Y(b), 8, '#f472b6', '#ffffff');
                lbl(ctx, '(۰، ' + fa(b) + ')', X(0) + 58, Y(b) - 18, { size: 14, color: '#f9a8d4', bold: true });
                lbl(ctx, 'عرض از مبدأ b = ' + fa(b), cw(canvas) / 2, 48, { size: 14, color: '#f9a8d4' });
            }
            if (idx >= 2) {
                const lx = m >= 0 ? 6.4 : -6.4;
                lbl(ctx, 'y = ' + fa(m) + 'x ' + (b >= 0 ? '+' : '−') + ' ' + fa(Math.abs(b)), X(lx), Y(yAt(lx)) - 24, { size: 17, color: '#7ec0ee', bold: true });
            }
            if (idx >= 3) {
                for (let x = -5; x <= 5; x++) {
                    dot(ctx, X(x), Y(yAt(x)), 4.5, '#ffffff');
                }
                dot(ctx, X(2), Y(yAt(2)), 7, '#4ade80', '#ffffff');
                lbl(ctx, 'در x = ۲ ← y = ' + fa(Math.round(yAt(2) * 100) / 100), X(2), Y(yAt(2)) + 26, { size: 13, color: '#86efac', bold: true });
            }
        }
        function goStep(i, silent) {
            idx = Math.max(0, Math.min(STEPS.length - 1, i));
            narrate(pfx, idx, STEPS, META);
            draw();
            if (!silent) {
                const nEl = document.getElementById(pfx + 'Narration');
                if (nEl && nEl.scrollIntoView) nEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }
        wireControls(pfx, {
            move: d => goStep(idx + d),
            pick: key => { const i = STEPS.indexOf(key); if (i >= 0) goStep(i, true); },
            reset: () => {
                const M = document.getElementById(pfx + 'M'), B = document.getElementById(pfx + 'B');
                if (M) M.value = '1.5';
                if (B) B.value = '2';
                goStep(0);
            },
        });
        [pfx + 'M', pfx + 'B'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('input', () => draw());
        });
        canvas._proofRedraw = draw;
        goStep(0, true);
    };

    /* ================================================================
     *  ماژول ۸ — g9solid: حجم هرم و استوانه (فصل ۸) — راند ۱۳
     *  renderer غایب بود؛ لینک فصل ۸ از مسیر یادگیری صفحهٔ خالی می‌آمد!
     * ================================================================ */

    R.renderers.g9solid = function (container) {
        const pfx = 'vsol';
        const STEPS = ['cyl', 'pour', 'formula', 'check'];
        const META = {
            cyl: { title: 'استوانه و ابعادش', lines: [
                { text: 'استوانه‌ای با شعاع پایه <b>r</b> و ارتفاع <b>h</b> — پر از آب.', strong: true },
                { text: 'حجم استوانه: مساحت پایه × ارتفاع — یعنی $V = \\pi r^2 h$.', accent: true },
            ], formula: '$V_{\\text{استوانه}} = \\pi r^2 h$' },
            pour: { title: 'آب استوانه در ۳ هرم', lines: [
                { text: 'سه هرمِ <b>هم‌قاعده و هم‌ارتفاع</b> با استوانه در نظر بگیر.', strong: true },
                { text: 'آبِ استوانهٔ پر دقیقاً هر ۳ هرم را پر می‌کند — پس هر هرم ⅓ آب استوانه است!', accent: true },
            ], formula: '$V_{\\text{هرم}} = \\frac{1}{3}\\,\\pi r^2 h$' },
            formula: { title: 'راز عدد ⅓', lines: [
                { text: 'هرم = ⅓ استوانهٔ هم‌قاعده و هم‌ارتفاع — این را آزمایش هم می‌شود دید.', strong: true },
                { text: 'همین رابطه برای مخروط و هرم با هر شکل پایه (مثلثی، مربعی، …) هم برقرار است.', accent: true },
            ], formula: '$V = \\frac{1}{3} \\times \\pi r^2 h \\approx \\frac{1}{3} \\times 3.14\\, r^2 h$' },
            check: { title: 'حساب با عددهای خودت', lines: [
                { text: 'با لغزنده‌ها r و h را عوض کن و دو حجم را مقایسه کن.', strong: true },
                { text: 'همیشه Vهرم ≈ یک‌سوم Vاستوانه — با هر عددی!', accent: true },
            ], formula: function () {
                const r = val('R', 2), h = val('H', 6);
                const vc = Math.round(3.14 * r * r * h * 10) / 10;
                const vp = Math.round(vc / 3 * 10) / 10;
                return '$V = \\pi \\times ' + fa(r) + '^2 \\times ' + fa(h) + ' \\approx ' + fa(vc) + '$ و یک‌سوم: $\\approx ' + fa(vp) + '$';
            } },
        };
        let idx = 0;
        container.innerHTML = shell({
            pfx, icon: '🧊', title: 'حجم هرم و استوانه',
            subtitle: 'فصل ۸ ریاضی نهم — حجم و مساحت',
            intro: ['چرا حجم هرم یک‌سوم استوانهٔ هم‌قاعده و هم‌ارتفاع است؟ آبِ استوانهٔ پر را در سه هرم می‌ریزیم تا راز عدد ⅓ را با چشم ببینی!'],
            stepOptions: STEPS.map((k, i) => [k, fa(i + 1) + '. ' + META[k].title]),
            extraControls: '<label style="margin-inline-start:14px;">شعاع r:</label><input type="range" id="' + pfx + 'R" min="1" max="5" value="2" style="width:96px;">' +
                '<label style="margin-inline-start:10px;">ارتفاع h:</label><input type="range" id="' + pfx + 'H" min="2" max="8" value="6" style="width:96px;">',
            summary: ['$V_{استوانه} = \\pi r^2 h$', '$V_{هرم} = \\frac{1}{3}\\pi r^2 h$', 'هرم و استوانهٔ هم‌قاعده و هم‌ارتفاع: نسبت حجم همیشه ۱ به ۳.'],
        });
        const canvas = document.getElementById(pfx + 'Canvas');
        const ctx = canvas.getContext('2d');
        function val(id, def) { const el = document.getElementById(pfx + id); const v = parseFloat(el && el.value); return Number.isFinite(v) ? v : def; }
        function draw() {
            fit(canvas, 760, 420);
            ctx.clearRect(0, 0, cw(canvas), ch(canvas));
            const step = STEPS[idx];
            const r = val('R', 2), h = val('H', 6);
            const ru = 16 + r * 9;
            const hu = h * 24;
            const baseY = 350;
            const X1 = cw(canvas) * 0.26;
            // ── استوانه (چپ) ──
            ctx.save();
            ctx.fillStyle = 'rgba(126,192,238,.30)';
            ctx.fillRect(X1 - ru, baseY - hu, ru * 2, hu);
            ctx.fillStyle = 'rgba(126,192,238,.45)';
            ctx.beginPath(); ctx.ellipse(X1, baseY - hu, ru, 9, 0, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
            seg(ctx, X1 - ru, baseY - hu, X1 - ru, baseY, '#94a3b8', 2.2);
            seg(ctx, X1 + ru, baseY - hu, X1 + ru, baseY, '#94a3b8', 2.2);
            ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 2.2;
            ctx.beginPath(); ctx.ellipse(X1, baseY - hu, ru, 9, 0, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath(); ctx.ellipse(X1, baseY, ru, 9, 0, 0, Math.PI); ctx.stroke();
            lbl(ctx, 'پُر از آب', X1, baseY - hu / 2, { size: 13, color: '#7ec0ee', bold: true });
            // شعاع
            seg(ctx, X1, baseY + 26, X1 + ru, baseY + 26, '#facc15', 2.2);
            dot(ctx, X1, baseY + 26, 3, '#facc15');
            lbl(ctx, 'r = ' + fa(r), X1 + ru / 2, baseY + 40, { size: 13, color: '#facc15', bold: true });
            // ارتفاع
            seg(ctx, X1 - ru - 22, baseY, X1 - ru - 22, baseY - hu, '#f472b6', 2.2);
            lbl(ctx, 'h = ' + fa(h), X1 - ru - 40, baseY - hu / 2, { size: 13, color: '#f472b6', bold: true });
            lbl(ctx, 'V = πr²h ≈ ' + fa(Math.round(3.14 * r * r * h * 10) / 10), X1, baseY + 70, { size: 15, color: '#7ec0ee', bold: true });
            // ── سه هرم (راست) ──
            const pw = Math.min(30, ru);
            const centers = [cw(canvas) * 0.58, cw(canvas) * 0.74, cw(canvas) * 0.90];
            const cols = ['rgba(250,204,21,.35)', 'rgba(96,165,250,.35)', 'rgba(74,222,128,.35)'];
            const strokes = ['#facc15', '#60a5fa', '#4ade80'];
            centers.forEach((cx, i) => {
                poly(ctx, [{ x: cx - pw, y: baseY }, { x: cx + pw, y: baseY }, { x: cx, y: baseY - hu }], cols[i], strokes[i], 2.2);
                seg(ctx, cx - pw, baseY + 8, cx + pw, baseY + 8, strokes[i], 1.4, [4, 4]);
                lbl(ctx, '⅓', cx, baseY - hu / 2, { size: 18, color: strokes[i], bold: true });
                lbl(ctx, 'هرم ' + fa(i + 1), cx, baseY + 40, { size: 12.5, color: '#cbd5e1' });
            });
            if (step === 'pour' || step === 'formula') {
                lbl(ctx, 'آبِ استوانهٔ پر = هر ۳ هرم ⇒ هر پر = ⅓', cw(canvas) / 2, 26, { size: 17, color: '#facc15', bold: true });
            }
            if (step === 'formula') {
                lbl(ctx, 'Vهرم = ⅓ × πr²h ≈ ' + fa(Math.round(3.14 * r * r * h / 3 * 10) / 10), cw(canvas) / 2, 56, { size: 15, color: '#86efac', bold: true });
            }
            if (step === 'check') {
                const vc = Math.round(3.14 * r * r * h * 10) / 10;
                const vp = Math.round(vc / 3 * 10) / 10;
                lbl(ctx, 'Vاستوانه ≈ ' + fa(vc) + '   |   Vهرم ≈ ' + fa(vp) + '   |   نسبت = ۱ به ۳ ✓', cw(canvas) / 2, ch(canvas) - 18, { size: 15, color: '#86efac', bold: true });
            }
        }
        function goStep(i, silent) {
            idx = Math.max(0, Math.min(STEPS.length - 1, i));
            narrate(pfx, idx, STEPS, META);
            draw();
            if (!silent) {
                const nEl = document.getElementById(pfx + 'Narration');
                if (nEl && nEl.scrollIntoView) nEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        }
        wireControls(pfx, {
            move: d => goStep(idx + d),
            pick: key => { const i = STEPS.indexOf(key); if (i >= 0) goStep(i, true); },
            reset: () => {
                const Rr = document.getElementById(pfx + 'R'), H = document.getElementById(pfx + 'H');
                if (Rr) Rr.value = '2';
                if (H) H.value = '6';
                goStep(0);
            },
        });
        [pfx + 'R', pfx + 'H'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.addEventListener('input', () => draw());
        });
        canvas._proofRedraw = draw;
        goStep(0, true);
    };
})();
