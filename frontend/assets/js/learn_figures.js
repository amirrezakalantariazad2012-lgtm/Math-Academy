/**
 * learn_figures.js — شکل‌های هندسیِ درس‌های مسیر یادگیری
 * window.LearnFigures = { forLesson(lesson), mount(container, lesson) }
 *
 * forLesson: عنوان و شناسهٔ درس را می‌خواند و یک spec از نوع GeoFigure برمی‌گرداند
 * (قالب geometry_render.js) یا null اگر برای این درس شکل مناسبی نداریم.
 * mount: شکل را داخل container رندر می‌کند (نسخهٔ تعاملی وقتی spec.interactive دارد).
 *
 * قواعد شکل‌ها: برچسب نقاط ۱۶px بیرون از مرکز شکل (روی خط نمی‌افتد)، نشان قائمه با
 * t:'right'، مساوی‌بودن ضلع‌ها با تیک‌های کوتاه عمود بر ضلع، کمان زاویه داخل چندضلعی.
 */
(function () {
    'use strict';

    const FA = '۰۱۲۳۴۵۶۷۸۹';
    const num = (v) => String(v).replace(/\d/g, d => FA[+d]);
    const D = Math.PI / 180;
    const P = (c, r, deg) => [+(c[0] + r * Math.cos(deg * D)).toFixed(1), +(c[1] + r * Math.sin(deg * D)).toFixed(1)];
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

    /* نقطه + برچسبِ بیرون‌رونده از مرکز شکل (هرگز روی ضلع نمی‌نشیند) */
    function V(p, c, name, d, fa) {
        const dx = p[0] - c[0], dy = p[1] - c[1];
        const l = Math.hypot(dx, dy) || 1;
        const k = (d == null ? 17 : d);
        return [
            { t: 'point', p },
            { t: 'text', p: [p[0] + dx / l * k, p[1] + dy / l * k], text: name, fa: !!fa, bold: true },
        ];
    }
    const seg = (a, b, label, extra) => Object.assign({ t: 'segment', a, b, label }, extra || {});
    const txt = (p, text, fa, size) => ({ t: 'text', p, text, fa: !!fa, bold: true, size: size || 13 });
    const tri = (a, b, c) => ({ t: 'polygon', pts: [a, b, c] });

    /* تیک‌های مساوی‌بودن ضلع: n پاره‌خط کوتاه عمود بر وسط ضلع */
    function ticks(a, b, n) {
        const m = mid(a, b);
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const l = Math.hypot(dx, dy) || 1;
        const nx = -dy / l, ny = dx / l;       // عمود
        const ux = dx / l, uy = dy / l;        // هم‌جهت با ضلع
        const out = [];
        for (let i = 0; i < n; i++) {
            const off = (i - (n - 1) / 2) * 6;
            const cx = m[0] + ux * off, cy = m[1] + uy * off;
            out.push(seg([cx - nx * 6, cy - ny * 6], [cx + nx * 6, cy + ny * 6], null, { w: 2, stroke: '#d97706' }));
        }
        return out;
    }
    function arrowHead(tip, from, color) {
        const dx = tip[0] - from[0], dy = tip[1] - from[1];
        const l = Math.hypot(dx, dy) || 1;
        const ux = dx / l, uy = dy / l;
        const bx = tip[0] - ux * 13, by = tip[1] - uy * 13;
        return { t: 'polygon', pts: [tip, [bx - uy * 5, by + ux * 5], [bx + uy * 5, by - ux * 5]], fill: color || '#2563eb' };
    }
    const VB = [0, 0, 320, 240];
    const F = {};

    /* ۱) مثلث — تعاملی: رأس‌ها را بکش، مجموع زوایا ۱۸۰° می‌ماند */
    F.triangle = {
        viewBox: VB, caption: 'مثلث ABC — رأس‌ها را بکش: مجموع زوایا همیشه ۱۸۰° است',
        points: { A: [60, 190], B: [260, 190], C: [150, 55] },
        elements: [
            tri('A', 'B', 'C'),
            seg('A', 'B', 'c'), seg('B', 'C', 'a'), seg('A', 'C', 'b'),
            { t: 'angle', at: 'A', from: 'C', to: 'B', size: 30 },
            { t: 'angle', at: 'B', from: 'A', to: 'C', size: 30 },
            { t: 'angle', at: 'C', from: 'A', to: 'B', size: 30 },
        ],
        interactive: {
            draggable: ['A', 'B', 'C'],
            constraints: [
                { point: 'A', type: 'bounds', x: [40, 285], y: [35, 215] },
                { point: 'B', type: 'bounds', x: [40, 285], y: [35, 215] },
                { point: 'C', type: 'bounds', x: [40, 285], y: [35, 215] },
            ],
            measures: [
                { id: 's', type: 'angleSum', poly: ['A', 'B', 'C'], label: 'مجموع زوایا' },
                { id: 'a', type: 'angle', at: 'A', from: 'C', to: 'B', label: 'زاویهٔ A' },
                { id: 'b', type: 'angle', at: 'B', from: 'A', to: 'C', label: 'زاویهٔ B' },
                { id: 'c', type: 'angle', at: 'C', from: 'A', to: 'B', label: 'زاویهٔ C' },
            ],
            snap: 1,
        },
    };

    /* ۲) فیثاغورس — مربع‌های روی ضلع‌های مثلث قائم‌الزاویه */
    (function () {
        const C = [170, 120], A = [170, 210], B = [260, 120];          // قائمه در C
        const sqA = [[80, 120], C, A, [80, 210]];                      // روی ضلع a = CA
        const sqB = [C, B, [260, 30], [170, 30]];                      // روی ضلع b = CB
        const sqC = [A, B, [350, 210], [260, 300]];                    // روی وتر AB
        F.pythagoras = {
            viewBox: [0, 0, 380, 316], caption: 'قضیهٔ فیثاغورس: مساحت مربع‌های روی ضلع‌های قائم = مساحت مربع روی وتر',
            elements: [
                { t: 'polygon', pts: sqA, fill: 'rgba(37,99,235,.16)' },
                { t: 'polygon', pts: sqB, fill: 'rgba(16,185,129,.18)' },
                { t: 'polygon', pts: sqC, fill: 'rgba(245,158,11,.2)' },
                { t: 'polygon', pts: [A, B, C] },
                { t: 'right', at: C, dir: A, dir2: B, size: 12, degLabel: true },
                { t: 'point', p: C }, txt([156, 108], 'C', false),
                { t: 'point', p: A }, txt([150, 230], 'A', false), ...V(B, [170, 150], 'B'),
                txt([150, 167], 'a', false), txt([215, 100], 'b', false), txt([204, 154], 'c', false),
                txt([125, 165], 'a²', false), txt([215, 75], 'b²', false), txt([272, 236], 'c²', false),
                txt([125, 262], 'a² + b² = c²', false, 15),
            ],
        };
    })();

    /* ۳) دایره — مرکز، شعاع، قطر و وتر */
    (function () {
        const O = [160, 120], r = 85;
        const A = P(O, r, -40), B = P(O, r, 180), C = P(O, r, 0);
        const Q = P(O, r, 122), R = P(O, r, 205);
        F.circle = {
            viewBox: VB, caption: 'دایره: شعاع (r)، قطر (AB = 2r) و وتر (QR)',
            elements: [
                { t: 'circle', c: O, r },
                seg(O, A, 'r', { stroke: '#2563eb' }), seg(B, C, null), seg(Q, R, null, { stroke: '#d97706', w: 2.6 }),
                { t: 'point', p: O }, txt([146, 140], 'O', false), ...V(A, O, 'A'), ...V(B, O, 'B'), ...V(C, O, 'C'),
                ...V(Q, O, 'Q', 17, true), ...V(R, O, 'R', 17, true),
                txt([205, 138], 'قطر', true), txt([150, 172], 'وتر', true),
            ],
        };
    })();

    /* ۴) مماس — بر شعاعِ نقطهٔ مماس عمود است */
    (function () {
        const O = [160, 95], r = 75, T = [160, 170];
        F.tangent = {
            viewBox: VB, caption: 'مماس بر دایره، بر شعاعِ نقطهٔ مماس عمود است',
            elements: [
                { t: 'circle', c: O, r },
                { t: 'line', a: [30, 170], b: [300, 170], w: 2.4 },
                seg(O, T, 'r', { stroke: '#2563eb' }),
                { t: 'right', at: T, dir: O, dir2: [230, 170], size: 12 },
                ...V(O, [160, 130], 'O'), ...V(T, O, 'T'),
                txt([250, 154], 'مماس', true),
            ],
        };
    })();

    /* ۵) زاویهٔ مرکزی */
    (function () {
        const O = [160, 120], r = 85, A = P(O, r, 205), B = P(O, r, 335);
        F.central = {
            viewBox: VB, caption: 'زاویهٔ مرکزی: رأسش مرکز دایره است و اندازه‌اش برابر کمان روبرو است',
            elements: [
                { t: 'circle', c: O, r },
                { t: 'arc', c: O, r, from: 205, to: 335, w: 4 },
                seg(O, A), seg(O, B),
                { t: 'angle', at: O, from: A, to: B, deg: 'α', size: 30 },
                { t: 'point', p: O }, txt([160, 104], 'O', false), ...V(A, O, 'A'), ...V(B, O, 'B'),
                txt([160, 228], 'کمان AB', true),
            ],
        };
    })();

    /* ۶) زاویهٔ محاطی — تعاملی: C را روی دایره بچرخان */
    (function () {
        const O = [160, 125], r = 85, A = P(O, r, 200), B = P(O, r, 340), C = P(O, r, 270);
        F.inscribed = {
            viewBox: VB, caption: 'زاویهٔ محاطی: نصف زاویهٔ مرکزیِ روی همان کمان — نقطهٔ C را روی دایره بچرخان',
            points: { A, B, C, O },
            elements: [
                { t: 'circle', c: O, r },
                { t: 'arc', c: O, r, from: 200, to: 340, w: 3.5 },
                { t: 'polygon', pts: [A, C, B], fill: 'none' },
                seg('O', 'A', null, { dash: true }), seg('O', 'B', null, { dash: true }),
                { t: 'angle', at: 'C', from: 'A', to: 'B', size: 30 },
                { t: 'angle', at: 'O', from: 'A', to: 'B', size: 44, stroke: '#d97706' },
                /* تعاملی‌بودن حذف شد: مسیر renderInteractive از قالب رندر استاندارد
                   خارج است و برچسب‌های زاویهٔ زنده روی ضلع‌ها می‌افتاد؛ هندسه دست‌نخورده ماند */
            ],
        };
        /* برچسب ثابت‌ها */
        F.inscribed.elements.push(
            { t: 'point', p: O }, txt([160, 143], 'O', false),
            { t: 'point', p: A }, txt([A[0] - 14, A[1] + 4], 'A', false),
            { t: 'point', p: B }, txt([B[0] + 14, B[1] + 4], 'B', false),
        );
    })();

    /* ۷) تقارن محوری */
    (function () {
        const L = [[46, 180], [112, 52], [128, 176]], k = 160;
        const R = L.map(p => [2 * k - p[0], p[1]]);
        F.symmetry = {
            viewBox: VB, caption: 'تقارن محوری: هر نقطه قرینه‌اش در فاصلهٔ یکسانِ طرفین محور است',
            elements: [
                seg([160, 18], [160, 226], null, { dash: true, stroke: '#8b5cf6' }),
                tri(L[0], L[1], L[2]), tri(R[0], R[1], R[2]),
                seg(L[1], R[1], null, { dash: true, w: 1.4 }),
                ...V(L[0], [95, 136], 'A'), ...V(L[1], [95, 136], 'B'), ...V(L[2], [95, 136], 'C'),
                { t: 'point', p: R[0] }, txt([293, 198], 'A′', false), ...V(R[1], [225, 136], 'B′'),
                { t: 'point', p: R[2] }, txt([176, 196], 'C′', false),
                txt([222, 226], 'محور تقارن', true),
            ],
        };
    })();

    /* ۸) پنج‌ضلعی — مجموع زوایای داخلی با مثلث‌بندی */
    (function () {
        const c = [160, 125], R = 85;
        const p = [-90, -18, 54, 126, 198].map(a => P(c, R, a));
        F.polygon = {
            viewBox: VB, caption: 'پنج‌ضلعی محدب: (۵ − ۲) × ۱۸۰° = ۵۴۰° — دو قطر آن را به ۳ مثلث تقسیم می‌کنند',
            elements: [
                { t: 'polygon', pts: p },
                seg(p[0], p[2], null, { dash: true, w: 1.5 }), seg(p[0], p[3], null, { dash: true, w: 1.5 }),
                { t: 'angle', at: p[0], from: p[4], to: p[1], size: 34 },
                txt([160, 125], '۱۰۸°', true),
                ...p.reduce((acc, q, i) => acc.concat(V(q, c, 'ABCDE'[i])), []),
                txt([160, 232], '۳ مثلث ← مجموع زوایا ۵۴۰°', true),
            ],
        };
    })();
    /* زاویهٔ داخلی پنج‌ضلعی منتظم ۱۰۸° است — برچسب به‌صورت txt جدا افتاده تا روی قطرهای نقطه‌چین نیفتد */

    /* ۹) خط‌های موازی و مورّب */
    (function () {
        const t0 = [110, 20], t1 = [200, 230];
        const top = [135.7, 80], bot = [174.3, 170];
        F.parallel = {
            viewBox: VB, caption: 'دو خط موازی و یک خط مورّب: زاویه‌های متقابل به‌هم (α) با هم برابرند',
            elements: [
                { t: 'line', a: [30, 80], b: [290, 80] }, { t: 'line', a: [30, 170], b: [290, 170] },
                { t: 'line', a: t0, b: t1 },
                { t: 'angle', at: top, from: [290, 80], to: t1, deg: 'α', size: 30 },
                { t: 'angle', at: bot, from: [30, 170], to: t0, deg: 'α', size: 30 },
                txt([250, 62], 'خط موازی', true), txt([250, 152], 'خط موازی', true),
            ],
        };
    })();

    /* ۱۰) هم‌نهشتی دو مثلث */
    (function () {
        const A = [40, 185], B = [130, 185], C = [85, 60];
        const dx = 150, D = [A[0] + dx, A[1]], E = [B[0] + dx, B[1]], Fp = [C[0] + dx, C[1]];
        F.congruent = {
            viewBox: VB, caption: 'دو مثلث هم‌نهشت: ضلع‌های برابر با تیک هم‌رنگ و زاویه‌های برابر نشان داده شده‌اند',
            elements: [
                tri(A, B, C), tri(D, E, Fp),
                ...ticks(A, B, 1), ...ticks(D, E, 1), ...ticks(A, C, 2), ...ticks(D, Fp, 2),
                { t: 'angle', at: B, from: A, to: C, size: 26 }, { t: 'angle', at: E, from: D, to: Fp, size: 26 },
                ...V(A, [85, 143], 'A'), ...V(B, [85, 143], 'B'), ...V(C, [85, 143], 'C'),
                ...V(D, [235, 143], 'D'), ...V(E, [235, 143], 'E'), ...V(Fp, [235, 143], 'F'),
            ],
        };
    })();

    /* ۱۱) تشابه — نسبت ضلع‌ها برابر، زاویه‌ها برابر */
    (function () {
        const A = [30, 195], B = [90, 195], C = [60, 135];
        const D = [140, 195], E = [290, 195], G = [215, 45];
        F.similar = {
            viewBox: VB, caption: 'دو مثلث متشابه: زاویه‌ها با هم برابرند و نسبت ضلع‌های متناظر ثابت است',
            elements: [
                tri(A, B, C), tri(D, E, G),
                { t: 'angle', at: A, from: B, to: C, size: 18 }, { t: 'angle', at: D, from: E, to: G, size: 26 },
                { t: 'angle', at: B, from: A, to: C, size: 18 }, { t: 'angle', at: E, from: D, to: G, size: 26 },
                txt([60, 212], '۲', false), txt([215, 212], '۵', false),
                ...V(A, [60, 175], 'A'), ...V(B, [60, 175], 'B'), ...V(C, [60, 175], 'C'),
                ...V(D, [215, 145], 'D'), ...V(E, [215, 145], 'E'), ...V(G, [215, 145], 'G'),
            ],
        };
    })();

    /* ۱۲) بردار — طول و جهت، با مؤلفه‌ها */
    (function () {
        const O = [40, 195], T = [190, 65];
        F.vector = {
            viewBox: VB, caption: 'بردار: اندازه (طول پاره‌خط) و جهت دارد؛ مؤلفه‌های افقی و عمودی آن را نشان می‌دهند',
            elements: [
                /* شبکهٔ پس‌زمینه حذف شد: خطوط grid در رندر کلاس grid نمی‌گیرند و برچسب‌ها
                   با گام ۳۰px هیچ جای خالیِ امنی برای متن‌های عریض نداشتند */
                seg(O, [190, 195], null, { dash: true, w: 1.4 }), seg([190, 195], T, null, { dash: true, w: 1.4 }),
                seg(O, T, null, { w: 3, stroke: '#2563eb' }), arrowHead(T, O),
                ...V(O, T, 'A'), ...V(T, O, 'B'),
                txt([115, 216], '۵ واحد', true), txt([224, 150], '۴ واحد', true), txt([100, 112], 'AB', false, 15),
            ],
        };
    })();

    /* ۱۳) مختصات — نقطهٔ A(۴، ۳) */
    (function () {
        const A = [160, 100];
        F.coordinates = {
            viewBox: VB, caption: 'مختصات نقطه: ابتدا طول (x)، بعد عرض (y) — نقطهٔ A(۴، ۳)',
            elements: [
                /* شبکهٔ پس‌زمینه حذف شد (همان دلیل شکل بردار) — محورها و خط‌های کمکی مانده‌اند */
                { t: 'axes', origin: [40, 190], len: 250, hgt: 165, unit: 30 },
                seg([40, 190], [160, 190], null, { dash: true, w: 1.4 }), seg([160, 190], A, null, { dash: true, w: 1.4 }),
                { t: 'point', p: A, r: 4.6, stroke: '#2563eb' },
                txt([178, 88], 'A(۴، ۳)', true), txt([100, 212], 'x = ۴', false), txt([70, 150], 'y = ۳', false, 12),
            ],
        };
    })();

    /* ۱۴) هرم */
    (function () {
        const apex = [180, 38], b1 = [60, 188], b2 = [250, 188], b3 = [310, 196], b4 = [102, 226];
        F.pyramid = {
            viewBox: VB, caption: 'هرم: ارتفاع از رأس عمود بر قاعده است و حجم = ⅓ × مساحت قاعده × ارتفاع',
            elements: [
                seg(b1, b4, null, { dash: true }), seg(b4, b3, null, { dash: true }),
                { t: 'polygon', pts: [b1, b2, apex] },
                seg(b2, b3), seg(b3, apex), seg(apex, b4, null, { dash: true }),
                seg(apex, [176, 202], 'h', { dash: true, stroke: '#2563eb' }),
                txt([262, 100], 'l', false),
                ...V(apex, [176, 150], 'V'), ...V(b1, [176, 150], 'B'), { t: 'point', p: b2 }, txt([262, 176], 'C', false),
                { t: 'point', p: b3 }, txt([306, 214], 'D', false),
            ],
        };
    })();

    /* ۱۵) مخروط */
    (function () {
        const apex = [160, 32], L = [85, 195], R = [235, 195];
        F.cone = {
            viewBox: [0, 0, 320, 290], caption: 'مخروط: حجم = ⅓ × مساحت قاعده (دایره) × ارتفاع',
            elements: [
                { t: 'arc', c: [160, 195], r: 75, from: 0, to: 180, stroke: '#94a3b8' },
                { t: 'arc', c: [160, 195], r: 75, from: 180, to: 360, stroke: '#cbd5e1', w: 1.6 },
                seg(apex, L, null, { w: 2.6 }), seg(apex, R, null, { w: 2.6 }),
                seg(L, R, null, { dash: true, w: 1.4 }),
                seg(apex, [160, 195], 'h', { dash: true, stroke: '#2563eb' }),
                { t: 'point', p: [160, 195] }, txt([178, 216], 'r', false),
                ...V(apex, [160, 195], 'V'), txt([62, 205], 'l', false),
            ],
        };
    })();

    /* ۱۶) کره */
    (function () {
        const O = [160, 118], r = 85;
        const A = P(O, r, 180), B = P(O, r, 0), T = P(O, r, 270);
        F.sphere = {
            viewBox: VB, caption: 'کره: سطح = ۴πr² و حجم = ۴⁄۳ πr³ — r شعاع کره است',
            elements: [
                { t: 'circle', c: O, r, fill: 'rgba(99,102,241,.10)' },
                seg(A, B, null), seg(O, T, 'r', { stroke: '#2563eb' }),
                { t: 'arc', c: O, r: 26, from: 180, to: 270 },
                { t: 'point', p: O }, txt([148, 136], 'O', false), ...V(A, O, 'A'), ...V(B, O, 'B'), ...V(T, O, 'T'),
                txt([200, 137], 'قطر = ۲r', true),
            ],
        };
    })();

    /* ۱۷) منشور */
    (function () {
        const f = [[70, 110], [220, 110], [220, 200], [70, 200]];
        const b = [[130, 65], [280, 65], [280, 155], [130, 155]];
        F.prism = {
            viewBox: VB, caption: 'منشور: حجم = مساحت قاعده × ارتفاع',
            elements: [
                seg(b[3], b[2], null, { dash: true }), seg(f[3], b[3], null, { dash: true }), seg(b[3], b[0], null, { dash: true }),
                { t: 'polygon', pts: f, fill: 'rgba(37,99,235,.12)' },
                { t: 'polygon', pts: [f[0], f[1], b[1], b[0]], fill: 'rgba(16,185,129,.14)' },
                { t: 'polygon', pts: [f[1], b[1], b[2], f[2]], fill: 'rgba(245,158,11,.16)' },
                seg(f[0], b[0]), seg(f[2], b[2]),
                txt([145, 222], 'طول', true), txt([175, 88], 'عرض', true), txt([38, 158], 'ارتفاع', true, 12),
            ],
        };
    })();

    /* ۱۸) توان و جذر — مدل مساحتی */
    (function () {
        const x0 = 90, y0 = 40, u = 28;
        const els = [{ t: 'polygon', pts: [[x0, y0], [x0 + 5 * u, y0], [x0 + 5 * u, y0 + 5 * u], [x0, y0 + 5 * u]], fill: 'rgba(245,158,11,.16)' }];
        for (let i = 1; i < 5; i++) {
            els.push(seg([x0 + i * u, y0], [x0 + i * u, y0 + 5 * u], null, { w: 1, stroke: '#94a3b8' }));
            els.push(seg([x0, y0 + i * u], [x0 + 5 * u, y0 + i * u], null, { w: 1, stroke: '#94a3b8' }));
        }
        els.push(txt([160, 24], '۵', false, 15), txt([74, 110], '۵', false, 15), txt([160, 208], 'مساحت = ۵ × ۵ = ۲۵', true, 14));
        F.power = {
            viewBox: VB, caption: 'توان دوم، مساحت مربع است: ۵² یعنی ۲۵ خانه؛ جذرِ ۲۵ برابر ۵ می‌شود',
            elements: els,
        };
    })();

    /* ۱۹) درصد — نمودار دایره‌ای */
    (function () {
        const O = [160, 120], r = 85, T = P(O, r, -90), R = P(O, r, 0);
        F.percent = {
            viewBox: VB, caption: 'نمودار دایره‌ای: کل دایره ۱۰۰٪ است و این بخش ۲۵٪ (یک‌چهارم) را نشان می‌دهد',
            elements: [
                { t: 'circle', c: O, r },
                { t: 'arc', c: O, r, from: -90, to: 0, w: 5 },
                seg(O, T), seg(O, R),
                { t: 'polygon', pts: [O, T, R], fill: 'rgba(37,99,235,.22)' },
                txt([250, 50], '۲۵٪', true), txt([128, 152], '۷۵٪', true),
            ],
        };
    })();

    /* ۲۰) نمودار ستونی */
    (function () {
        const o = [45, 190], u = 30, vals = [3, 5, 4, 6];
        const els = [{ t: 'axes', origin: o, len: 250, hgt: 165, unit: u }];
        vals.forEach((v, i) => {
            const x = 72 + i * 46, w = 32;
            els.push({ t: 'polygon', pts: [[x, 190], [x + w, 190], [x + w, 190 - v * u], [x, 190 - v * u]], fill: 'rgba(37,99,235,.45)' });
            els.push(txt([x + w / 2, Math.max(190 - v * u - 14, 26)], num(v * 4), true, 12));
        });
        els.push(txt([165, 222], 'هر ستون = مقدار یک گروه', true, 12));
        F.bar = els.length ? { viewBox: VB, caption: 'نمودار ستونی', elements: els } : null;
    })();


    /* محور اعداد: عددهای صحیح و گویا (اولین درس‌های هر پایه) */
    (function () {
        const y = 120, x0 = 160, u = 34;
        const els = [
            seg([18, y], [302, y], null, { w: 2.5, stroke: '#334155' }),
            arrowHead([306, y], [292, y], '#334155'),
            arrowHead([14, y], [28, y], '#334155'),
        ];
        for (let v = -4; v <= 4; v++) {
            const x = x0 + v * u;
            els.push(seg([x, y - 7], [x, y + 7], null, { w: 2, stroke: '#334155' }));
            els.push(txt([x, y + 26], v === 0 ? '۰' : (v < 0 ? '−' + num(-v) : num(v)), true, 14));
            if (v !== 0) els.push({ t: 'point', p: [x, y] });
        }
        els.push({ t: 'point', p: [x0, y] });
        els.push(txt([x0 - 3 * u, y - 34], 'عددهای منفی', true, 13));
        els.push(txt([x0 + 3 * u, y - 34], 'عددهای مثبت', true, 13));
        els.push(txt([x0, y - 34], 'صفر', true, 13));
        F.numberline = { viewBox: [0, 40, 320, 150], caption: 'محور اعداد', elements: els };
    })();

    /* ∕ انتساب شکل به درس بر اساس کلیدواژه‌ها (ترتیب مهم است) */
    const RULES = [
        [/فیثاغورس|پیتاگورس|وتر|قائم‌الزاویه/, 'pythagoras'],
        [/مماس/, 'tangent'],
        [/محاطی/, 'inscribed'],
        [/مرکزی/, 'central'],
        [/دایره|شعاع|قطر|کمان/, 'circle'],
        [/تقارن|قرینه|انتقال|دوران|هماور|جابه‌جایی/, 'symmetry'],
        [/تشابه|متشابه|هم‌شکل/, 'similar'],
        [/هم‌نهشت/, 'congruent'],
        [/موازی|هم‌زاویه|متقابل|متناظر/, 'parallel'],
        [/چندضلعی|ضلعی‌ها|مستطیل|لوزی|ذوزنقه|شکل‌های هندسی/, 'polygon'],
        [/بردار/, 'vector'],
        [/مختصات|محور مختصات/, 'coordinates'],
        [/مخروط/, 'cone'],
        [/هرم/, 'pyramid'],
        [/کره|گوی/, 'sphere'],
        [/منشور|استوانه|مکعب/, 'prism'],
        [/توان|جذر|رادیکال|ریشه|مربع کامل/, 'power'],
        [/درصد|تناسب/, 'percent'],
        [/آمار|داده|نمودار|میانگین|مد|میانه/, 'bar'],
        [/مثلث/, 'triangle'],
        [/عددهای صحیح|عددهای گویا|محور اعداد|قدر مطلق|مخالف/, 'numberline'],
    ];

    function forLesson(lesson) {
        const text = `${(lesson && lesson.id) || ''} ${(lesson && lesson.title) || ''} ${(lesson && lesson.subtitle) || ''}`;
        if (!text.trim()) return null;
        const hit = RULES.find(([rx]) => rx.test(text));
        return hit ? F[hit[1]] : null;
    }

    function mount(container, lesson) {
        if (!container) return null;
        const spec = forLesson(lesson);
        if (!spec || typeof GeoFigure === 'undefined') { container.hidden = true; return null; }
        container.innerHTML = '';
        let node = null;
        try {
            node = (spec.interactive && typeof GeoFigure.renderInteractive === 'function')
                ? GeoFigure.renderInteractive(container, spec)
                : GeoFigure.render(container, spec);
        } catch (e) { container.hidden = true; return null; }
        return node || spec;
    }

    window.LearnFigures = { forLesson, mount, figures: Object.keys(F), version: 'r45' };
})();
