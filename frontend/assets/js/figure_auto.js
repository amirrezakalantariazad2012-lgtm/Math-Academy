/**
 * AutoFigure — راند ۵۷: شکلِ خودکار برای سؤال‌های آزمون و تمرین
 * ════════════════════════════════════════════════════════════════
 * بانک سؤال‌ها تقریباً هیچ فیلد `figure` نداشت، پس در آزمون هیچ سؤالی شکل
 * نداشت. این ماژول از «متن خودِ سؤال» یک spec از نوع GeoFigure می‌سازد:
 * زاویه، مثلث، دایره، چهارضلعی‌ها، خط/نیم‌خط/پاره‌خط، زاویه‌های متقاطع،
 * مکعب/استوانه/کره، تابع خطی، سهمی، قدر مطلق و نقطه‌های مختصاتی.
 *
 * قاعدهٔ ایمنی: هر عدد یا برچسبی که روی شکل می‌آید از متن سؤال برداشته شده
 * است؛ چیزی که در سؤال نیست (اندازهٔ ضلع، نام رأس، درجهٔ زاویه) حدس زده
 * نمی‌شود و شکل فقط «طرح‌وار» رسم می‌شود. اگر سؤال از قبل figure داشته باشد
 * یا هیچ الگویی نخورد، دخالتی نمی‌شود.
 *
 *   AutoFigure.specFor(question)            → spec یا null
 *   AutoFigure.render(container, question)  → رندر (figure موجود یا شکل خودکار)
 */
(function () {
    'use strict';

    const FA = '۰۱۲۳۴۵۶۷۸۹';
    const fa = (n) => String(n).replace(/[0-9]/g, (d) => FA[+d]);

    /** نرمال‌سازی: ارقام فارسی/عربی → لاتین، منفی‌های مختلف → «-»، حذف نیم‌فاصله */
    function norm(s) {
        return String(s || '')
            .replace(/[۰-۹]/g, (d) => String(FA.indexOf(d)))
            .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
            .replace(/[−–—]/g, '-')
            .replace(/٫/g, '.')
            .replace(/[\u200c\u200e\u200f\u202a-\u202e$]/g, ' ')
            .replace(/\S*\s*متر\s*مربع/g, ' واحدمساحت ')
            .replace(/\s+/g, ' ');
    }

    /** عدد یا کسر («2/3»، «-۱٫۵») → عدد؛ نامعتبر → NaN */
    function num(raw) {
        const s = String(raw || '').replace(/\s+/g, '');
        if (!s) return NaN;
        if (s.includes('/')) {
            const p = s.split('/');
            const a = parseFloat(p[0] || '1'), b = parseFloat(p[1]);
            return b ? a / b : NaN;
        }
        return parseFloat(s);
    }

    /** «+ ۳» یا «- ۳» برای داخل معادله */
    const signed = (v) => `${v < 0 ? '-' : '+'} ${fa(Math.abs(v))}`;

    /** عددی که بعد از یک واژه آمده — تا ۱۴ نویسهٔ غیرعددی بین‌شان مجاز است */
    function after(t, word) {
        const re = new RegExp(word + '[^0-9\\n]{0,14}?(\\d+(?:\\.\\d+)?)');
        const m = t.match(re);
        return m ? m[1] : null;
    }

    /* ─── قاب مختصات مشترک برای شکل‌های تحلیلی ─── */
    const VB = [0, 0, 320, 232];
    const OX = 40, OY = 192, U = 24;          // مبدأ و طولِ یک واحد (پیکسل)
    const X = (x) => OX + U * x;
    const Y = (y) => OY - U * y;
    const XR = [-1.7, 11.7], YR = [-1.5, 7.2]; // بازهٔ دیده‌شده
    const inX = (x) => x >= XR[0] && x <= XR[1];
    const inY = (y) => y >= YR[0] && y <= YR[1];

    function frame() {
        return [
            { t: 'grid', viewBox: VB, step: U },
            { t: 'axes', origin: [OX, OY], len: 268, hgt: 170, unit: U },
            { t: 'text', p: [X(1), OY + 13], text: '1', size: 11 },
            { t: 'text', p: [OX - 11, Y(1)], text: '1', size: 11 },
        ];
    }

    /* ─────────────────── ۱) تابع خطی  y = mx + b ─────────────────── */
    function linear(t) {
        const m = t.match(/y\s*=\s*([+\-]?\s*(?:\d+(?:\.\d+)?(?:\s*\/\s*\d+)?)?)\s*[*×]?\s*x(?!\s*(?:²|\^|\*\*|\{))(?:\s*\*\*\s*1)?\s*([+\-]\s*\d+(?:\.\d+)?)?/i);
        if (!m) return null;
        const raw = (m[1] || '').replace(/\s+/g, '');
        const a = /[0-9]/.test(raw) ? num(raw) : NaN;
        const slope = Number.isNaN(a) ? (raw === '-' ? -1 : 1) : a;
        const b = m[2] ? num(m[2]) : 0;
        if (!isFinite(slope) || !isFinite(b)) return null;

        const els = frame();
        let p1, p2;
        if (Math.abs(slope) < 1e-9) {
            if (!inY(b)) return null;
            p1 = [X(XR[0]), Y(b)]; p2 = [X(XR[1]), Y(b)];
        } else {
            /* دو سرِ خط در لبه‌های پنجره: تقاطع با y=YR و x=XR */
            const cands = [];
            [YR[0], YR[1]].forEach((y) => { const x = (y - b) / slope; if (inX(x)) cands.push([x, y]); });
            [XR[0], XR[1]].forEach((x) => { const y = slope * x + b; if (inY(y)) cands.push([x, y]); });
            if (cands.length < 2) return null;
            cands.sort((u, v) => u[0] - v[0]);
            const A = cands[0], B = cands[cands.length - 1];
            if (Math.hypot(B[0] - A[0], B[1] - A[1]) < 2) return null;
            p1 = [X(A[0]), Y(A[1])]; p2 = [X(B[0]), Y(B[1])];
        }
        els.push({ t: 'segment', a: p1, b: p2, stroke: 'var(--geo-accent, #6366f1)', w: 2.6 });
        /* برچسب معادله روی یک نقطهٔ میانیِ داخل پنجره */
        els.push({ t: 'text', p: eqLabelSpot(slope, b), text: `y = ${eqText(slope)}x${b ? ` ${signed(b)}` : ''}`, bold: true, size: 14 });
        /* عرض از مبدأ و ریشه */
        if (inY(b) && b !== 0) els.push({ t: 'point', p: [X(0), Y(b)] });
        if (Math.abs(slope) > 1e-9) {
            const r = -b / slope;
            if (inX(r) && r !== 0) els.push({ t: 'point', p: [X(r), Y(0)] });
        }
        return { viewBox: VB, caption: 'نمودار تابع خطی', elements: els };
    }

    function eqText(m) {
        if (m === 1) return '';
        if (m === -1) return '-';
        return Number.isInteger(m) ? String(m) : m.toFixed(2).replace(/\.?0+$/, '');
    }

    /** همهٔ معادله‌های خطیِ متن (برای دو خط موازی/متقاطع) */
    function linearAll(t) {
        const re = /y\s*=\s*([+\-]?\s*(?:\d+(?:\.\d+)?(?:\s*\/\s*\d+)?)?)\s*[*×]?\s*x(?!\s*(?:²|\^|\*\*|\{))(?:\s*\*\*\s*1)?\s*([+\-]\s*\d+(?:\.\d+)?)?/gi;
        const found = [];
        let m;
        while ((m = re.exec(t)) && found.length < 3) {
            const raw = (m[1] || '').replace(/\s+/g, '');
            const a = /[0-9]/.test(raw) ? num(raw) : NaN;
            const slope = Number.isNaN(a) ? (raw === '-' ? -1 : 1) : a;
            const b = m[2] ? num(m[2]) : 0;
            if (!isFinite(slope) || !isFinite(b)) continue;
            if (!found.some((f) => f.m === slope && f.b === b)) found.push({ m: slope, b });
        }
        if (!found.length) return null;
        const els = frame();
        const colors = ['var(--geo-accent, #6366f1)', '#e07b39', '#0f9d8a'];
        let drawn = 0;
        const usedSpots = [];
        found.forEach((f, i) => {
            const seg = lineSegment(f.m, f.b);
            const spot = eqLabelSpot(f.m, f.b, usedSpots); usedSpots.push(spot);
            if (!seg) return;
            drawn++;
            els.push({ t: 'segment', a: seg.p1, b: seg.p2, stroke: colors[i % 3], w: 2.6 });
            els.push({ t: 'text', p: spot, text: `y = ${eqText(f.m)}x${f.b ? ` ${signed(f.b)}` : ''}`, bold: true, size: 13 });
        });
        if (!drawn) return null;
        return { viewBox: VB, caption: found.length > 1 ? 'دو خط روی محور مختصات' : 'نمودار تابع خطی', elements: els };
    }

    function lineSegment(slope, b) {
        if (Math.abs(slope) < 1e-9) {
            if (!inY(b)) return null;
            return { p1: [X(XR[0]), Y(b)], p2: [X(XR[1]), Y(b)] };
        }
        const cands = [];
        [YR[0], YR[1]].forEach((y) => { const x = (y - b) / slope; if (inX(x)) cands.push([x, y]); });
        [XR[0], XR[1]].forEach((x) => { const y = slope * x + b; if (inY(y)) cands.push([x, y]); });
        if (cands.length < 2) return null;
        cands.sort((u, v) => u[0] - v[0]);
        const A = cands[0], B = cands[cands.length - 1];
        if (Math.hypot(B[0] - A[0], B[1] - A[1]) < 2) return null;
        return { p1: [X(A[0]), Y(A[1])], p2: [X(B[0]), Y(B[1])] };
    }

    /** برچسب معادله را در گوشه‌ای می‌گذارد که خط از آن‌جا دور است (حداقل ۲۸ پیکسل فاصله) */
    const LABEL_SPOTS = [[250, 34], [72, 34], [250, 170], [72, 170], [160, 34], [160, 170]];
    function eqLabelSpot(slope, b, used) {
        let best = null, bestD = -1;
        for (const sp of LABEL_SPOTS) {
            if (used && used.some((u) => Math.abs(u[0] - sp[0]) < 60 && Math.abs(u[1] - sp[1]) < 24)) continue;
            const yu = (OY - sp[1]) / U, xu = (sp[0] - OX) / U;
            const d = Math.abs(Y(slope * xu + b) - sp[1]);
            if (d > bestD) { bestD = d; best = sp; }
        }
        return best || LABEL_SPOTS[0];
    }

    /* ─────────────────── ۲) سهمی  y = ax² + bx + c ─────────────────── */
    function parabola(t) {
        const m = t.match(/y\s*=\s*([+\-]?\s*(?:\d+(?:\.\d+)?(?:\s*\/\s*\d+)?)?)\s*[*×]?\s*x\s*(?:\^?\s*\{?\s*2\s*\}?|²)\s*([+\-]\s*(?:\d+(?:\.\d+)?(?:\s*\/\s*\d+)?)?\s*[*×]?\s*x)?\s*([+\-]\s*\d+(?:\.\d+)?)?/i);
        if (!m) return null;
        const a = m[1] && /[0-9]/.test(m[1]) ? num(m[1]) : (m[1] && m[1].trim() === '-' ? -1 : 1);
        let b = 0;
        if (m[2]) {
            const sign = m[2].trim().startsWith('-') ? -1 : 1;
            const mag = m[2].replace(/[+\-]/, '').replace(/x/g, '').trim();
            b = sign * (mag ? num(mag) : 1);
        }
        const c = m[3] ? num(m[3]) : 0;
        if (!isFinite(a) || a === 0 || !isFinite(b) || !isFinite(c)) return null;

        const els = frame();
        const pts = [];
        for (let x = XR[0]; x <= XR[1] + 1e-9; x += 0.1) {
            const y = a * x * x + b * x + c;
            if (inY(y)) pts.push([X(x), Y(y)]);
        }
        if (pts.length < 4) return null;
        els.push({ t: 'polygon', pts, fill: 'none', stroke: 'var(--geo-accent, #6366f1)', w: 2.6 });
        const vx = -b / (2 * a), vy = a * vx * vx + b * vx + c;
        if (inX(vx) && inY(vy)) els.push({ t: 'point', p: [X(vx), Y(vy)] });
        const yTxt = (v) => (v ? ` ${signed(v)}` : '');
        els.push({
            t: 'text', bold: true, size: 14,
            p: [inX(vx) ? Math.min(Math.max(X(vx) + 58, 60), 250) : 262, Math.min(Math.max((inY(vy) ? Y(vy) : 60) + 26, 20), 200)],
            text: `y = ${a === 1 ? '' : a === -1 ? '-' : eqText(a)}x²${b ? `${b < 0 ? ' - ' : ' + '}${fa(Math.abs(b))}x` : ''}${yTxt(c)}`,
        });
        return { viewBox: VB, caption: 'نمودار سهمی', elements: els };
    }

    /* ─────────────────── ۳) قدر مطلق  y = |x − h| + k ─────────────────── */
    function absValue(t) {
        const m = t.match(/y\s*=\s*\|\s*x\s*([+\-]\s*\d+(?:\.\d+)?)?\s*\|\s*([+\-]\s*\d+(?:\.\d+)?)?/);
        if (!m) return null;
        /* y = |x − h| + k → داخل قدرمطلق «x − h» است؛ علامتِ عددِ متن برعکس می‌شود */
        const h = m[1] ? -num(m[1]) : 0;
        const k = m[2] ? num(m[2]) : 0;
        if (!isFinite(h) || !isFinite(k)) return null;
        /* اگر رأس بیرونِ پنجره افتاد، پنجره را حول رأس جابه‌جا می‌کنیم */
        const ox = inX(h) ? 0 : h;
        const xx = (x) => X(x - ox);
        const w = Math.min(4.5, YR[1] - k, 4.5);
        if (w < 0.6 || !inY(k)) return null;
        const els = frame();
        els.push({
            t: 'polygon', fill: 'none', stroke: 'var(--geo-accent, #6366f1)', w: 2.6,
            pts: [[xx(h - w), Y(k + w)], [xx(h), Y(k)], [xx(h + w), Y(k + w)]],
        });
        els.push({ t: 'point', p: [xx(h), Y(k)] });
        els.push({ t: 'text', p: [Math.min(Math.max(xx(h) + 62, 60), 250), Math.min(Math.max(Y(k) - 14, 20), 200)], bold: true, size: 14, text: `y = |x${h ? ` ${signed(-h)}` : ''}|${k ? ` ${signed(k)}` : ''}` });
        return { viewBox: VB, caption: 'نمودار قدر مطلق', elements: els };
    }

    /* ─────────────────── ۴) نقطه‌های مختصاتی ─────────────────── */
    function coordPoints(t) {
        const pts = [];
        const re = /[(\[{⟨]\s*(-?\d+(?:\.\d+)?)\s*[,،;]\s*(-?\d+(?:\.\d+)?)\s*[)\]}⟩]/g;
        let m;
        while ((m = re.exec(t)) && pts.length < 6) pts.push([num(m[1]), num(m[2])]);
        if (!pts.length) return null;
        if (pts.some((p) => !inX(p[0]) || !inY(p[1]))) return null;
        const els = frame();
        if (pts.length > 1) els.push({ t: 'polygon', fill: 'none', pts: pts.map((p) => [X(p[0]), Y(p[1])]), dash: pts.length > 2 });
        pts.forEach((p) => {
            els.push({ t: 'point', p: [X(p[0]), Y(p[1])] });
            els.push({ t: 'text', p: [Math.min(Math.max(X(p[0]), 34), 286), Math.min(Math.max(Y(p[1]) + 14, 14), 214)], text: `(${p[0]}, ${p[1]})`, size: 11.5 });
        });
        return { viewBox: VB, caption: pts.length > 1 ? 'نقطه‌ها روی محور مختصات' : 'نقطه روی محور مختصات', elements: els };
    }

    /* ─────────────────── ۵) زاویه ─────────────────── */
    const rad = (d) => (d * Math.PI) / 180;
    function rayFrom(v, deg, len) {
        return [v[0] + len * Math.cos(rad(deg)), v[1] + len * Math.sin(rad(deg))];
    }

    function angle(t) {
        const degM = t.match(/(\d+(?:\.\d+)?)\s*(?:درجه|°)/);
        let d = degM ? num(degM[1]) : NaN;
        if (d === 90 && !/زاویه|قائمه/.test(t)) return null;
        if (!/زاویه|درجه|قائمه/.test(t)) return null;

        /* ۵-الف) زاویه‌های متمم: یک قائمه که با یک نیم‌خط دو تکه شده */
        if (/متمم/.test(t) && !degM) {
            const v = [78, 182], up = [78, 22], right = [300, 182], mid = rayFrom(v, -34, 230);
            return {
                viewBox: [0, 0, 320, 220], caption: 'دو زاویهٔ متمم',
                elements: [
                    { t: 'segment', a: v, b: right }, { t: 'segment', a: v, b: up }, { t: 'segment', a: v, b: mid },
                    { t: 'right', at: v, dir: right, dir2: up, size: 13 },
                    { t: 'angle', at: v, from: right, to: mid, deg: 'x', size: 46 },
                    { t: 'angle', at: v, from: mid, to: up, deg: 'y', size: 66 },
                ],
            };
        }
        /* ۵-ب) زاویه‌های مکمل: خط راست + یک نیم‌خط */
        if (/مکمل/.test(t) && !degM) {
            const v = [160, 184], l = [28, 184], r = [292, 184], up = [236, 34];
            return {
                viewBox: [0, 0, 320, 220], caption: 'دو زاویهٔ مکمل',
                elements: [
                    { t: 'segment', a: l, b: r }, { t: 'segment', a: v, b: up },
                    { t: 'angle', at: v, from: l, to: up, deg: 'x', size: 40 },
                    { t: 'angle', at: v, from: up, to: r, deg: 'y', size: 62 },
                ],
            };
        }
        /* ۵-پ) متقابل‌به‌رأس / متقاطع: دو خط برندهٔ هم */
        if (/متقابل|متجاور|متقاطع/.test(t) && !degM) {
            const a = [44, 34], b = [276, 204], c = [44, 204], d2 = [276, 34], o = [160, 119];
            return {
                viewBox: [0, 0, 320, 232], caption: 'دو خط متقاطع و زاویه‌ها',
                elements: [
                    { t: 'line', a, b }, { t: 'line', a: c, b: d2 },
                    { t: 'angle', at: o, from: a, to: d2, deg: 'x', size: 34 },
                    { t: 'angle', at: o, from: c, to: b, deg: 'x', size: 34 },
                    { t: 'angle', at: o, from: a, to: c, deg: 'y', size: 26 },
                ],
            };
        }

        /* ۵-ت) زاویه با اندازهٔ داده‌شده (یا قائمه) */
        const known = !Number.isNaN(d) && d > 0 && d < 180;
        const isRight = /قائمه/.test(t) || d === 90;
        if (!known && !isRight && !/زاویه/.test(t)) return null;
        const measure = known ? d : isRight ? 90 : 48;
        const v = [84, 186];
        const r1 = [306, 186];
        const r2 = rayFrom(v, -measure, 214);
        const els = [{ t: 'segment', a: v, b: r1 }, { t: 'segment', a: v, b: r2 }];
        if (isRight) {
            els.push({ t: 'right', at: v, dir: r1, dir2: r2, degLabel: true });
        } else {
            els.push({ t: 'angle', at: v, from: r1, to: r2, deg: known ? `${fa(measure)}°` : 'α', size: measure < 25 ? 54 : 42 });
        }
        const caption = isRight ? 'زاویهٔ قائمه' : known ? `زاویهٔ ${fa(measure)} درجه` : 'زاویه';
        return { viewBox: [0, 0, 320, 220], caption, elements: els };
    }

    /* ─────────────────── ۵-۲) دو خط موازی و یک قاطع ─────────────────── */
    function parallelLines(t) {
        if (!/موازی/.test(t) || !/قاطع|قطع /.test(t) || /مثلث|متوازی\s*الاضلاع/.test(t)) return null;
        const l1 = [40, 74], r1 = [290, 74], l2 = [40, 172], r2 = [290, 172];
        const top = [160, 28], bot = [118, 214], P1 = [150, 74], P2 = [124.2, 172];
        return {
            viewBox: [0, 0, 320, 232], caption: 'دو خط موازی و یک قاطع',
            elements: [
                { t: 'segment', a: l1, b: r1 }, { t: 'segment', a: l2, b: r2 },
                { t: 'segment', a: top, b: bot, stroke: 'var(--geo-accent, #6366f1)' },
                { t: 'angle', at: P1, from: r1, to: top, deg: 'x', size: 28 },
                { t: 'angle', at: P1, from: l1, to: bot, deg: 'y', size: 40 },
                { t: 'angle', at: P2, from: r2, to: top, deg: 'z', size: 34 },
            ],
        };
    }

    /* ─────────────────── ۶) مثلث ─────────────────── */
    function triangle(t) {
        if (!/مثلث|سه ضلعی/.test(t)) return null;

        /* ۶-الف) فیثاغورس: دو ضلع قائم‌الزاویه عدد دارند */
        if (/وتر|فیثاغورس/.test(t)) {
            const noDeg = t.replace(/\d+(?:\.\d+)?\s*(?:درجه|°)/g, ' ');
            let nums = (noDeg.match(/\d+(?:\.\d+)?/g) || []).map(num).filter((n) => n > 0 && n < 1e4);
            /* عددی که در متن کنارِ «وتر» آمده ساق نیست — از نامزدها کنار گذاشته می‌شود */
            const hypRaw = after(t, 'وتر');
            if (hypRaw) {
                const hv = num(hypRaw);
                const i = nums.indexOf(hv);
                if (i >= 0) nums.splice(i, 1);
            }
            let legs = null;
            if (nums.length >= 2 && !/بزرگ تر|بزرگتر|کمتر|کوتاه تر|کوتاه‌تر|بلندتر/.test(t)) {
                const sorted = nums.slice().sort((x, y) => x - y);
                legs = [sorted[0], sorted[1]];
            }
            let la = 200, lb = 120;
            if (legs) {
                const k = 172 / Math.max(legs[0], legs[1]);
                la = Math.max(46, Math.min(210, legs[0] * k));
                lb = Math.max(46, Math.min(160, legs[1] * k));
            }
            const A = [262 - la, 186], B = [262, 186], C = [262, 186 - lb];
            const els = [
                { t: 'polygon', pts: [A, B, C] },
                { t: 'right', at: B, dir: A, dir2: C, size: 13 },
            ];
            if (legs) {
                els.push({ t: 'segment', a: A, b: B, label: `${legs[0]}`, fa: true, dash: true });
                els.push({ t: 'segment', a: B, b: C, label: `${legs[1]}`, fa: true, dash: true });
                els.push({ t: 'segment', a: A, b: C, label: 'c', dash: true });
            }
            return { viewBox: [0, 0, 320, 220], caption: legs ? 'مثلث قائم‌الزاویه (c = وتر)' : 'مثلث قائم‌الزاویه', elements: els };
        }

        const names = (t.match(/[A-Z]/g) || []);
        const ids = names.length >= 3 ? names.slice(0, 3) : null;
        const wrap = (pts, caption, extra) => {
            const els = [{ t: 'polygon', pts, ids: ids || undefined }];
            return { viewBox: [0, 0, 320, 224], caption, elements: els.concat(extra || []) };
        };
        if (/متساوی الاضلاع/.test(t)) return wrap([[62, 192], [258, 192], [160, 22]], 'مثلث متساوی‌الاضلاع');
        if (/متساوی الساقین|AB\s*=\s*AC|AB\s*=\s*BC|AC\s*=\s*BC|CA\s*=\s*CB/.test(t)) return wrap([[66, 196], [254, 196], [160, 44]], 'مثلث متساوی‌الساقین');
        if (/قائم الزاویه|قائمه/.test(t)) {
            return wrap([[44, 194], [272, 194], [272, 54]], 'مثلث قائم‌الزاویه', [{ t: 'right', at: [272, 194], dir: [44, 194], dir2: [272, 54], degLabel: true }]);
        }
        if (/منفرجه/.test(t)) return wrap([[40, 194], [276, 194], [74, 48]], 'مثلث منفرجه‌الزاویه');
        if (/حاده/.test(t)) return wrap([[44, 194], [276, 194], [190, 46]], 'مثلث حاده‌الزاویه');
        /* تشابه/همنهشتی: دو مثلث کنار هم */
        if (/همنهشت|تشابه|تشابه دارند|متشابه/.test(t)) {
            return {
                viewBox: [0, 0, 320, 224], caption: 'دو مثلث',
                elements: [
                    { t: 'polygon', pts: [[24, 200], [148, 200], [86, 92]] },
                    { t: 'polygon', pts: [[172, 200], [298, 200], [235, 46]], dash: true },
                ],
            };
        }
        return wrap([[42, 194], [278, 194], [206, 50]], 'مثلث');
    }

    /* ─────────────────── ۷) دایره ─────────────────── */
    function circle(t) {
        if (!/دایره|شعاع|چهارضلعی.*محاط/.test(t) || /استوانه|کره|مخروط|نمودار دایره‌ای/.test(t)) return null;
        const c = [160, 122], r = 84;
        const els = [{ t: 'circle', c, r, label: 'O' }];
        if (/چهارضلعی.*محاط|محاط.*چهارضلعی/.test(t)) {
            const P = (deg) => rayFrom(c, deg, r);
            const A = P(200), B = P(282), Cc = P(28), D = P(112);
            els.push({ t: 'polygon', pts: [A, B, Cc, D], ids: ['A', 'B', 'C', 'D'] });
            return { viewBox: [0, 0, 320, 236], caption: 'چهارضلعی محاطی', elements: els };
        }
        if (/مماس/.test(t)) {
            const T = rayFrom(c, -32, r), P = rayFrom(c, -32, r + 112);
            els.push({ t: 'segment', a: [c[0], c[1]], b: P, dash: true });
            els.push({ t: 'segment', a: T, b: P, stroke: 'var(--geo-accent, #6366f1)' });
            els.push({ t: 'right', at: T, dir: [c[0], c[1]], dir2: P, size: 11 });
            els.push({ t: 'text', p: [Math.min(P[0] + 6, 306), P[1] + 14], text: 'P', bold: true, size: 13 });
            return { viewBox: [0, 0, 320, 236], caption: 'مماس و شعاع', elements: els };
        }
        let caption = 'دایره';
        const rRaw = after(t, 'شعاع') || (t.match(/\br\s*=\s*(\d+(?:\.\d+)?)/i) || [])[1];
        const dRaw = after(t, 'قطر') || (t.match(/\bd\s*=\s*(\d+(?:\.\d+)?)/i) || [])[1];
        const rM = rRaw ? [rRaw, rRaw] : null;
        const dM = dRaw && !rRaw ? [dRaw, dRaw] : null;

        if (/محاطی|مرکزی/.test(t)) {
            const P = (deg) => rayFrom(c, deg, r);
            const A = P(212), B = P(328), Cc = P(90);
            els.push({ t: 'polygon', pts: [A, B, Cc], ids: ['A', 'B', 'C'] });
            els.push({ t: 'segment', a: [c[0], c[1]], b: A, dash: true }, { t: 'segment', a: [c[0], c[1]], b: B, dash: true });
            els.push({ t: 'angle', at: Cc, from: A, to: B, deg: 'x', size: 26 });
            return { viewBox: [0, 0, 320, 236], caption: 'زاویهٔ محاطی و زاویهٔ مرکزی', elements: els };
        }
        if (dM && !rM) {
            const dv = num(dM[1]);
            const p = rayFrom(c, -38, r), q = rayFrom(c, 142, r);
            els.push({ t: 'segment', a: q, b: p, stroke: 'var(--geo-accent, #6366f1)' });
            els.push({ t: 'text', p: [c[0] + 4, c[1] - 12], text: `قطر = ${fa(dv)}`, fa: true, size: 12.5 });
            caption = `دایره با قطر ${fa(dv)}`;
        } else {
            const p = rayFrom(c, -38, r);
            els.push({ t: 'segment', a: [c[0], c[1]], b: p, stroke: 'var(--geo-accent, #6366f1)' });
            if (rM) {
                const rv = num(rM[1]);
                els.push({ t: 'text', p: [c[0] + 62, c[1] - 58], text: `r = ${fa(rv)}`, fa: true, size: 12.5 });
                caption = `دایره با شعاع ${fa(rv)}`;
            } else {
                els.push({ t: 'text', p: [c[0] + 62, c[1] - 58], text: 'r', size: 13 });
            }
        }
        if (/وتر(ی|ی را| را|های| است| به)/.test(t) && !/مثلث|قائم/.test(t)) {
            const h = 44, x0 = c[0] - Math.sqrt(r * r - h * h);
            els.push({ t: 'segment', a: [x0, c[1] - h], b: [c[0] + Math.sqrt(r * r - h * h), c[1] - h], stroke: 'var(--geo-accent, #6366f1)' });
            els.push({ t: 'text', p: [c[0], c[1] - h - 13], text: 'AB', bold: true, size: 12.5 });
        }
        return { viewBox: [0, 0, 320, 236], caption, elements: els };
    }

    /* ─────────────────── ۸) چهارضلعی‌ها ─────────────────── */
    function quad(t) {
        const geoCtx = /ضلع|محیط|مساحت|قطر|طول|عرض|شکل|ترسیم|اندازه|ارتفاع|قاعده/.test(t);
        const box = (pts, caption, extra) => ({ viewBox: [0, 0, 320, 224], caption, elements: [{ t: 'polygon', pts }].concat(extra || []) });
        if (/لوزی/.test(t)) return box([[160, 22], [278, 120], [160, 218], [42, 120]], 'لوزی');
        if (/متوازی\s*الاضلاع/.test(t)) return box([[58, 184], [252, 184], [282, 52], [88, 52]], 'متوازی‌الاضلاع');
        if (/ذوزنقه/.test(t)) {
            if (/قائم/.test(t)) return box([[52, 192], [268, 192], [268, 66], [104, 66]], 'ذوزنقه قائم‌الزاویه', [{ t: 'right', at: [268, 192], dir: [52, 192], dir2: [268, 66], size: 12 }]);
            return box([[58, 190], [262, 190], [226, 62], [94, 62]], 'ذوزنقه');
        }
        const side = after(t, 'ضلع');

        if (/مربع(ی|هایی|شکل|های|هایش)?\s*(به|با|که|است|داریم|داری|دارای|برابر|اند|ای\b|دارد)/.test(t) &&
            !/مربع کامل|اختلاف مربع|مجموع مربع|مربع بنویس|الگوی|L شکل|نقطه/.test(t) && geoCtx) {
            const ex = side ? [{ t: 'text', p: [160, 200], text: `ضلع = ${fa(num(side))}`, fa: true, size: 12.5 }] : [];
            return box([[100, 30], [220, 30], [220, 150], [100, 150]], 'مربع', ex);
        }
        if (/مستطیل(ی|هایی|شکل|های)?\s*(به|با|که|است|داریم|داری|برابر|اند|دارد|\S*×)/.test(t) &&
            !/روش مستطیل|L شکل/.test(t) && geoCtx) {
            const L = after(t, 'طول'), W = after(t, 'عرض');
            const ex = [];
            if (L) ex.push({ t: 'text', p: [160, 194], text: `طول = ${fa(num(L))}`, fa: true, size: 12.5 });
            if (W) ex.push({ t: 'text', p: [292, 116], text: `عرض = ${fa(num(W))}`, fa: true, size: 12.5 });
            return box([[44, 54], [254, 54], [254, 176], [44, 176]], 'مستطیل', ex);
        }
        if (/چهارضلعی|چهار ضلعی/.test(t) && !/محاط/.test(t)) {
            if (/قطر/.test(t) && /عمود|متعامد/.test(t) && /برابر/.test(t)) return box([[160, 22], [278, 120], [160, 218], [42, 120]], 'چهارضلعی با قطرهای عمود بر هم و برابر');
            return box([[46, 186], [278, 194], [292, 58], [86, 38]], 'چهارضلعی');
        }
        return null;
    }

    /* ─────────────────── ۹) چندضلعی منتظم ─────────────────── */
    function polygonN(t) {
        if (!/چندضلعی|چند ضلعی/.test(t)) return null;
        if (/مجموع زاویه/.test(t)) return null;   // سؤال محاسباتی، شکل کمکی ندارد
        const FA_N = { سه: 3, چهار: 4, پنج: 5, شش: 6, شش: 6, هفت: 7, هشت: 8, نه: 9, ده: 10, یازده: 11, دوازده: 12 };
        const m = t.match(/(\d+)\s*ضلعی/) || t.match(/چندضلعی\s*(?:منتظم\s*)?(\d+)/);
        let n = m ? parseInt(m[1], 10) : NaN;
        if (Number.isNaN(n)) {
            const w = t.match(/(سه|چهار|پنج|شش|هفت|هشت|نه|ده|یازده|دوازده)\s*ضلعی/);
            if (w) n = FA_N[w[1]];
        }
        if (!(n >= 3 && n <= 12)) return null;
        const c = [160, 120], r = 92, pts = [];
        for (let i = 0; i < n; i++) {
            const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
            pts.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)]);
        }
        return { viewBox: [0, 0, 320, 236], caption: `چندضلعی منتظم ${fa(n)} ضلعی`, elements: [{ t: 'polygon', pts }] };
    }

    /* ─────────────────── ۱۰) خط، نیم‌خط، پاره‌خط ─────────────────── */
    function lineKind(t) {
        if (!/نیم خط|پاره خط|خط راست|خطی که|خط مستقیم/.test(t)) return null;
        const letters = (t.match(/[A-Z]/g) || []).filter((ch, i, arr) => arr.indexOf(ch) === i).slice(0, 2);
        const a = [40, 132], b = [284, 132];
        const nM = t.match(/(\d+)\s*نقطه/);
        let els, caption;
        if (/نیم خط/.test(t)) {
            els = [{ t: 'ray', a, b: [228, 132] }]; caption = 'نیم‌خط';
        } else if (/خط راست|خطی که|خط مستقیم/.test(t)) {
            els = [{ t: 'line', a, b }]; caption = 'خط راست';
        } else {
            els = [{ t: 'segment', a, b }]; caption = 'پاره‌خط';
        }
        if (nM) {
            const n = Math.min(parseInt(nM[1], 10), 7);
            for (let i = 0; i < n; i++) {
                const p = [70 + (i * 180) / Math.max(1, n - 1), 132];
                els.push({ t: 'point', p, label: letters[i] || undefined });
            }
            caption = `${fa(parseInt(nM[1], 10))} نقطه روی ${caption}`;
        } else if (letters.length) {
            els.push({ t: 'point', p: [86, 132], label: letters[0] }, { t: 'point', p: [236, 132], label: letters[1] });
        }
        return { viewBox: [0, 0, 320, 176], caption, elements: els };
    }

    /* ─────────────────── ۱۱) حجم: مکعب، استوانه، کره ─────────────────── */
    function solid(t) {
        const ctx = /حجم|وجه|لبه|ارتفاع|شعاع/.test(t);
        if (/مکعب مستطیل|مکعبمستطیل/.test(t) && ctx) {
            return {
                viewBox: [0, 0, 320, 224], caption: 'مکعب‌مستطیل',
                elements: [
                    { t: 'polygon', pts: [[54, 92], [214, 92], [214, 204], [54, 204]] },
                    { t: 'polygon', pts: [[54, 92], [96, 40], [256, 40], [214, 92]], fill: 'none' },
                    { t: 'polygon', pts: [[214, 92], [256, 40], [256, 152], [214, 204]], fill: 'none' },
                ],
            };
        }
        if (/مکعب/.test(t) && !/مکعب کامل/.test(t) && ctx) {
            return {
                viewBox: [0, 0, 320, 224], caption: 'مکعب',
                elements: [
                    { t: 'polygon', pts: [[66, 86], [210, 86], [210, 206], [66, 206]] },
                    { t: 'polygon', pts: [[66, 86], [108, 34], [252, 34], [210, 86]], fill: 'none' },
                    { t: 'polygon', pts: [[210, 86], [252, 34], [252, 154], [210, 206]], fill: 'none' },
                ],
            };
        }
        if (/استوانه/.test(t)) {
            const ell = (cx, cy, rx, ry) => {
                const p = [];
                for (let i = 0; i < 40; i++) {
                    const a = (i * 2 * Math.PI) / 40;
                    p.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
                }
                return p;
            };
            return {
                viewBox: [0, 0, 320, 224], caption: 'استوانه',
                elements: [
                    { t: 'polygon', pts: [[82, 54], [238, 54], [238, 176], [82, 176]], fill: 'none' },
                    { t: 'polygon', pts: ell(160, 176, 78, 22), fill: 'none' },
                    { t: 'polygon', pts: ell(160, 54, 78, 22) },
                ],
            };
        }
        if (/کره/.test(t)) {
            const p = [];
            for (let i = 0; i < 48; i++) {
                const a = (i * 2 * Math.PI) / 48;
                p.push([160 + 84 * Math.cos(a), 116 + 84 * Math.sin(a)]);
            }
            const e = [];
            for (let i = 0; i < 48; i++) {
                const a = (i * 2 * Math.PI) / 48;
                e.push([160 + 84 * Math.cos(a), 116 + 22 * Math.sin(a)]);
            }
            return { viewBox: [0, 0, 320, 232], caption: 'کره', elements: [{ t: 'polygon', pts: p }, { t: 'polygon', pts: e, fill: 'none', dash: true }] };
        }
        return null;
    }

    /* ترتیب مهم است: الگوی خاص قبل از عام */
    const DETECTORS = [
        coordPoints, linearAll, parabola, absValue,       // تحلیلی
        parallelLines,
        quad, triangle, solid, circle, polygonN,      // هندسی (حجم‌ها پیش از دایرهٔ تخت)
        angle, lineKind,
    ];

    /** متن سؤال: هر فیلدی که رایج است */
    function textOf(q) {
        return norm(q && (q.text || q.question || q.matn || q.title || q.prompt || q.body) || "");
    }

    function specFor(q) {
        if (!q || q.figure) return null;
        const t = textOf(q);
        if (!t || t.length < 4) return null;
        for (const det of DETECTORS) {
            try {
                const spec = det(t);
                if (spec && spec.elements && spec.elements.length) return spec;
            } catch (_) { /* الگوی بعدی */ }
        }
        return null;
    }

    function render(container, q, onPick) {
        if (!container || !window.GeoFigure) return false;
        const spec = (q && q.figure) || specFor(q);
        if (!spec) return false;
        try {
            if (window.GeoFigure.validate && !window.GeoFigure.validate(spec).ok) return false;
            if (spec.pick && spec.pick.length && typeof onPick === 'function') window.GeoFigure.renderPick(container, spec, onPick);
            else window.GeoFigure.render(container, spec);
            return true;
        } catch (_) {
            return false;
        }
    }

    window.AutoFigure = { specFor, render, textOf, version: 'r57' };
})();
