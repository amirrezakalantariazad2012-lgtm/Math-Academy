/**
 * GeoFigure — رندر هندسهٔ data-driven (راند ۳۶)
 * ═══════════════════════════════════════════════
 * سیستم نمایش اختصاصی هندسه برای آزمون‌ها و درس‌ها:
 *  - SVG ضددریافت (anti-aliased) + viewBox واکنش‌پذیر (responsive)
 *  - عناصر: نقطه، پاره‌خط، نیم‌خط، زاویه (کمان + برچسب)، مثلث/چندضلعی،
 *    دایره، کمان، نشان قائمه، برچسب RTL-safe، هایلایت انیمیت
 *  - حالت تعاملی: ناحیه‌های قابل‌کلیک برای «بخش درست شکل را انتخاب کن»
 *
 * API:
 *   GeoFigure.render(container, spec)            → عنصر svg
 *   GeoFigure.renderPick(container, spec, onPick) → حالت تعاملی؛ کلیک روی ناحیه → onPick(optionIndex, id)
 *   GeoFigure.validate(spec)                     → اعتبارسنجی spec (برای سؤال‌های AI)
 *
 * قالب spec:
 *   { viewBox: [0,0,300,220],
 *     caption: 'مثلث ABC',
 *     elements: [
 *       { t:'polygon', pts:[[30,180],[270,180],[150,40]], ids:['A','B','C'], fill:'soft' },
 *       { t:'segment', a:[30,180], b:[270,180], label:'c', id:'AB' },
 *       { t:'point', p:[30,180], label:'A' },
 *       { t:'angle', at:[150,40], from:[[30,180]], to:[[270,180]], deg:'100°', id:'angA', size:34 },
 *       { t:'right', at:[150,40], dir:[30,180], dir2:[270,180] },   // نشان قائمه
 *       { t:'circle', c:[150,120], r:80, label:'O' },
 *       { t:'arc', c:[150,120], r:80, from:0, to:120, id:'arcAB' },
 *       { t:'text', p:[150,15], text:'شکل ۱', fa:true },
 *     ],
 *     pick: [ { id:'angA', option:0 }, ... ]   // فقط در حالت تعاملی
 *   }
 */
(function () {
    'use strict';

    const NS = 'http://www.w3.org/2000/svg';
    const FA = '۰۱۲۳۴۵۶۷۸۹';
    const faNum = (n) => String(n).replace(/[0-9]/g, (d) => FA[+d]);

    /* پالت تم‌آگاه — از متغیرهای CSS وقتی موجودند، وگرنه مقادیر امن */
    const THEME = {
        stroke: 'var(--geo-stroke, #334155)',
        softStroke: 'var(--geo-soft, #94a3b8)',
        fill: 'var(--geo-fill, rgba(99,102,241,.10))',
        text: 'var(--geo-text, #1e293b)',
        accent: 'var(--geo-accent, #6366f1)',
        pick: 'var(--geo-pick, rgba(99,102,241,.16))',
        pickOk: 'var(--geo-ok, #10b981)',
        pickNo: 'var(--geo-no, #ef4444)',
    };

    function el(name, attrs) {
        const e = document.createElementNS(NS, name);
        for (const k in attrs || {}) e.setAttribute(k, attrs[k]);
        return e;
    }

    function dist(a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1]); }
    function sub(a, b) { return [a[0] - b[0], a[1] - b[1]]; }
    function norm(v) { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; }

    /* ─── اعتبارسنجی spec (برای خوراندن به سؤال‌های AI) ─── */
    function validate(spec) {
        if (!spec || typeof spec !== 'object') return { ok: false, error: 'spec نیست' };
        if (!Array.isArray(spec.elements) || !spec.elements.length) return { ok: false, error: 'elements خالی است' };
        for (const e of spec.elements) {
            if (!e || typeof e.t !== 'string') return { ok: false, error: 'عنصر بدون t' };
            if (['point', 'text'].includes(e.t) && !Array.isArray(e.p)) return { ok: false, error: 'عنصر بدون p' };
            if (e.t === 'segment' && (!Array.isArray(e.a) || !Array.isArray(e.b))) return { ok: false, error: 'segment ناقص' };
            if (e.t === 'polygon' && (!Array.isArray(e.pts) || e.pts.length < 3)) return { ok: false, error: 'polygon ناقص' };
            if (e.t === 'circle' && (!Array.isArray(e.c) || !(+e.r > 0))) return { ok: false, error: 'circle ناقص' };
        }
        return { ok: true };
    }

    /* ─── رندر اصلی ─── */
    /* راند ۳۷: حافظهٔ رندر (memoize) — شکل‌های تکراری آزمون/مرور بدون بازسازی SVG */
    const _renderCache = new Map();
    function _specKey(spec) {
        try { return JSON.stringify(spec); } catch (_) { return null; }
    }

    function render(container, spec, opts) {
        opts = opts || {};
        const res = _build(spec, opts);
        container.innerHTML = '';
        container.appendChild(res.wrap);
        return res.wrap;
    }

    /* رندر کش‌شده: همان نود ساخته‌شده قبلی کلون می‌شود (سریع برای مرور) */
    function renderCached(container, spec, opts) {
        opts = opts || {};
        const key = _specKey(spec);
        if (key && _renderCache.has(key)) {
            container.innerHTML = '';
            container.appendChild(_renderCache.get(key).cloneNode(true));
            return container.firstChild;
        }
        const res = _build(spec, opts);
        container.innerHTML = '';
        container.appendChild(res.wrap);
        if (key) {
            try {
                _renderCache.set(key, res.wrap.cloneNode(true));
                if (_renderCache.size > 120) {
                    const first = _renderCache.keys().next().value;
                    _renderCache.delete(first);
                }
            } catch (_) { }
        }
        return res.wrap;
    }

    function renderPick(container, spec, onPick, opts) {
        opts = opts || {};
        opts.pickMode = true;
        const res = _build(spec, opts);
        container.innerHTML = '';
        container.appendChild(res.wrap);
        /* ناحیه‌های قابل‌کلیک */
        (spec.pick || []).forEach((pk) => {
            const target = res.byId[pk.id];
            if (!target) return;
            target.style.cursor = 'pointer';
            target.setAttribute('data-option', String(pk.option));
            target.classList.add('geo-pick-zone');
            target.addEventListener('click', () => {
                if (opts.disabled) return;
                res.wrap.querySelectorAll('.geo-pick-zone').forEach((z) => z.classList.remove('geo-pick-zone--sel'));
                target.classList.add('geo-pick-zone--sel');
                if (typeof onPick === 'function') onPick(Number(pk.option), pk.id);
            });
        });
        return res.wrap;
    }

    function _build(spec, opts) {
        const byId = {};
        const vb = spec.viewBox || [0, 0, 320, 240];
        const wrap = document.createElement('div');
        wrap.className = 'geo-fig' + (opts.pickMode ? ' geo-fig--pick' : '');
        const svg = el('svg', {
            viewBox: vb.join(' '),
            role: 'img',
            'aria-label': spec.caption || 'شکل هندسی',
        });
        const defs = el('defs');
        const glow = el('filter', { id: 'geofx-glow', x: '-30%', y: '-30%', width: '160%', height: '160%' });
        glow.appendChild(el('feGaussianBlur', { stdDeviation: '2.4', result: 'b' }));
        glow.appendChild(el('feMerge', {}));
        const m1 = el('feMergeNode', { in: 'b' });
        glow.appendChild(m1);
        defs.appendChild(glow);
        svg.appendChild(defs);

        const g = el('g', { 'font-family': 'Vazirmatn, Tahoma, sans-serif' });
        svg.appendChild(g);
        wrap.appendChild(svg);
        if (spec.caption) {
            const cap = document.createElement('div');
            cap.className = 'geo-fig__caption';
            cap.textContent = spec.caption;
            wrap.appendChild(cap);
        }

        const order = { grid: -2, axes: -1, polygon: 0, circle: 1, arc: 2, segment: 3, ray: 4, line: 5, angle: 6, right: 7, point: 8, text: 9 };
        const els = (spec.elements || []).slice().sort((a, b) => (order[a.t] ?? 5) - (order[b.t] ?? 5));

        /* راند ۴۱: viewBox به opts تزریق می‌شود تا drawAngle برچسب را داخل کادر نگه دارد */
        opts.vb = vb;
        for (const e of els) {
            const node = drawElement(e, g, opts);
            if (node && e.id) { byId[e.id] = node; node.setAttribute('data-geo-id', e.id); }
        }
        return { wrap, svg, byId };
    }

    function drawElement(e, g, opts) {
        switch (e.t) {
            case 'polygon': return drawPolygon(e, g);
            case 'segment': return drawSegment(e, g);
            case 'ray': return drawRay(e, g);
            case 'line': return drawLine(e, g);
            case 'point': return drawPoint(e, g);
            case 'angle': return drawAngle(e, g, opts);
            case 'right': return drawRight(e, g);
            case 'circle': return drawCircle(e, g);
            case 'arc': return drawArc(e, g, opts);
            case 'text': return drawText(e, g);
            case 'grid': return drawGrid(e, g);      /* راند ۳۷: شبکهٔ مختصات */
            case 'axes': return drawAxes(e, g);      /* راند ۳۷: محورهای مختصات */
            default: return null;
        }
    }

    function drawPolygon(e, g) {
        const d = e.pts.map(p => p.join(',')).join(' ');
        const n = el('polygon', {
            points: d,
            fill: e.fill === 'none' ? 'none' : (e.fill || THEME.fill),
            stroke: e.stroke || THEME.stroke,
            'stroke-width': e.w || 2.2,
            'stroke-linejoin': 'round',
        });
        g.appendChild(n);
        if (e.dash) n.setAttribute('stroke-dasharray', '5 4');
        /* برچسب رأس‌ها */
        (e.ids || []).forEach((label, i) => {
            const p = e.pts[i];
            if (!p) return;
            drawPoint({ p, label }, g);
        });
        return n;
    }

    function drawSegment(e, g) {
        const n = el('line', {
            x1: e.a[0], y1: e.a[1], x2: e.b[0], y2: e.b[1],
            stroke: e.stroke || THEME.stroke, 'stroke-width': e.w || 2.2,
            'stroke-linecap': 'round',
        });
        if (e.dash) n.setAttribute('stroke-dasharray', '5 4');
        g.appendChild(n);
        if (e.label) {
            const mid = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2];
            const dir = norm(sub(e.b, e.a));
            const off = [mid[0] + dir[1] * 12, mid[1] - dir[0] * 12];
            addLabel(g, off, e.label, e.fa ? 'fa' : 'math');
        }
        return n;
    }

    function drawRay(e, g) {
        const d = norm(sub(e.b, e.a));
        const far = [e.b[0] + d[0] * 500, e.b[1] + d[1] * 500];
        return drawSegment({ a: e.a, b: far, label: e.label, dash: e.dash, stroke: e.stroke }, g);
    }

    function drawLine(e, g) {
        const d = norm(sub(e.b, e.a));
        const a2 = [e.a[0] - d[0] * 500, e.a[1] - d[1] * 500];
        const b2 = [e.b[0] + d[0] * 500, e.b[1] + d[1] * 500];
        return drawSegment({ a: a2, b: b2, label: e.label, dash: e.dash, stroke: THEME.softStroke, w: 1.6 }, g);
    }

    function drawPoint(e, g) {
        const n = el('g');
        n.appendChild(el('circle', { cx: e.p[0], cy: e.p[1], r: e.r || 3.4, fill: e.stroke || THEME.accent }));
        if (e.label) addLabel(g, [e.p[0], e.p[1] - 9], e.label, 'math', 'bold');
        g.appendChild(n);
        return n;
    }

    function drawAngle(e, g, opts) {
        /* راند ۴۱: پذیرش فرمت from/to به‌صورت [[x,y]] (تک‌عضوی) یا [x,y] —
           مولدهای مختلف هر دو را تولید می‌کنند و [[x,y]] قبلاً باعث NaN می‌شد */
        const unwrap = (v) => Array.isArray(v) && Array.isArray(v[0]) && typeof v[0][0] === 'number' ? v[0] : v;
        const at = unwrap(e.at);
        const v1 = norm(sub(unwrap(e.from), at));
        const v2 = norm(sub(unwrap(e.to), at));
        const r = e.size || 30;
        const a1 = Math.atan2(v1[1], v1[0]);
        const a2 = Math.atan2(v2[1], v2[0]);
        /* کمان از a1 به a2 در جهت کوتاه */
        let delta = a2 - a1;
        while (delta > Math.PI) delta -= 2 * Math.PI;
        while (delta < -Math.PI) delta += 2 * Math.PI;
        const large = 0;
        const sweep = delta > 0 ? 1 : 0;
        const p1 = [at[0] + v1[0] * r, at[1] + v1[1] * r];
        const p2 = [at[0] + Math.cos(a1 + delta) * r, at[1] + Math.sin(a1 + delta) * r];
        const n = el('path', {
            d: `M ${p1[0]} ${p1[1]} A ${r} ${r} 0 ${large} ${sweep} ${p2[0]} ${p2[1]}`,
            fill: 'none', stroke: e.stroke || THEME.accent, 'stroke-width': 1.8,
        });
        g.appendChild(n);
        if (e.deg !== undefined && e.deg !== null && e.deg !== '') {
            const mid = a1 + delta / 2;
            let lp = [at[0] + Math.cos(mid) * (r + 13), at[1] + Math.sin(mid) * (r + 13)];
            /* راند ۴۱: برچسب زاویه داخل viewBox بماند (قبلاً در شکل‌های لبه‌ای بیرون می‌افتاد) */
            const vb = (opts && opts.vb) || null;
            if (vb) {
                lp[0] = Math.min(Math.max(lp[0], 14), vb[2] - 14);
                lp[1] = Math.min(Math.max(lp[1], 16), vb[3] - 6);
            }
            addLabel(g, lp, String(e.deg).replace(/[0-9]+/g, m => faNum(m)), 'fa');
        }
        /* ناحیهٔ نامرئی بزرگ‌تر برای کلیک‌پذیری */
        if (opts.pickMode) {
            const hit = el('path', {
                d: `M ${at[0]} ${at[1]} L ${p1[0]} ${p1[1]} A ${r} ${r} 0 ${large} ${sweep} ${p2[0]} ${p2[1]} Z`,
                fill: 'transparent', stroke: 'none',
            });
            g.appendChild(hit);
            return hit;
        }
        return n;
    }

    function drawRight(e, g) {
        const at = e.at;
        const v1 = norm(sub(e.dir, at));
        const v2 = norm(sub(e.dir2, at));
        const s = e.size || 14;
        const p1 = [at[0] + v1[0] * s, at[1] + v1[1] * s];
        const p3 = [at[0] + v2[0] * s, at[1] + v2[1] * s];
        const p2 = [at[0] + (v1[0] + v2[0]) * s, at[1] + (v1[1] + v2[1]) * s];
        const n = el('path', {
            d: `M ${p1[0]} ${p1[1]} L ${p2[0]} ${p2[1]} L ${p3[0]} ${p3[1]}`,
            fill: 'none', stroke: e.stroke || THEME.accent, 'stroke-width': 1.8,
        });
        g.appendChild(n);
        /* راند ۳۷: برچسب ۹۰° کنار نشان قائمه (اختیاری) */
        if (e.degLabel) {
            const mid = [(p2[0] + at[0]) / 2, (p2[1] + at[1]) / 2];
            const out = norm(sub(mid, at));
            addLabel(g, [mid[0] + out[0] * 14, mid[1] + out[1] * 14], '۹۰°', 'fa', 600, 12);
        }
        if (e.id) {
            n.setAttribute('data-geo-id', e.id);
        }
        return n;
    }

    function drawCircle(e, g) {
        const n = el('circle', {
            cx: e.c[0], cy: e.c[1], r: e.r,
            fill: e.fill === 'none' ? 'none' : (e.fill || 'none'),
            stroke: e.stroke || THEME.stroke, 'stroke-width': e.w || 2.2,
        });
        if (e.dash) n.setAttribute('stroke-dasharray', '5 4');
        g.appendChild(n);
        if (e.label) {
            drawPoint({ p: e.c, label: e.label }, g);
        } else if (e.center === true) {
            drawPoint({ p: e.c }, g);
        }
        if (e.radiusLabel) {
            /* برچسب شعاع روی نیم‌خط ۴۵ درجه */
            const mid = [e.c[0] + e.r * 0.707, e.c[1] - e.r * 0.707];
            addLabel(g, mid, e.radiusLabel, 'math');
        }
        /* راند ۳۷: برچسب قطر */
        if (e.diameterLabel) {
            addLabel(g, [e.c[0], e.c[1] + e.r * 0.06], e.diameterLabel, 'math');
        }
        return n;
    }

    function drawArc(e, g, opts) {
        const c = e.c, r = e.r;
        const a1 = (e.from || 0) * Math.PI / 180;
        const a2 = (e.to || 90) * Math.PI / 180;
        const p1 = [c[0] + r * Math.cos(a1), c[1] + r * Math.sin(a1)];
        const p2 = [c[0] + r * Math.cos(a2), c[1] + r * Math.sin(a2)];
        const large = Math.abs(a2 - a1) > Math.PI ? 1 : 0;
        const sweep = a2 > a1 ? 1 : 0;
        const n = el('path', {
            d: `M ${p1[0]} ${p1[1]} A ${r} ${r} 0 ${large} ${sweep} ${p2[0]} ${p2[1]}`,
            fill: 'none', stroke: e.stroke || THEME.accent, 'stroke-width': e.w || 2.4,
        });
        g.appendChild(n);
        /* راند ۳۷: برچسب کمان (طول یا درجه) وسط کمان */
        if (e.label) {
            const mid = (a1 + a2) / 2;
            const lp = [c[0] + Math.cos(mid) * (r + 15), c[1] + Math.sin(mid) * (r + 15)];
            addLabel(g, lp, String(e.label).replace(/[0-9]+/g, (m) => faNum(m)), 'fa', 600, 12);
        }
        if (opts.pickMode) {
            const hit = el('path', {
                d: `M ${c[0]} ${c[1]} L ${p1[0]} ${p1[1]} A ${r} ${r} 0 ${large} ${sweep} ${p2[0]} ${p2[1]} Z`,
                fill: 'transparent', stroke: 'none',
            });
            g.appendChild(hit);
            return hit;
        }
        return n;
    }

    /* راند ۳۷: شبکه و محور مختصات برای شکل‌های تحلیلی (شیب/تابع/مختصات) */
    function drawGrid(e, g) {
        const vb = (e.viewBox) || null;
        const step = e.step || 20;
        const n = el('g', { opacity: '0.55' });
        const w = (vb && vb[2]) || 320, h = (vb && vb[3]) || 240;
        for (let x = step; x < w; x += step) {
            n.appendChild(el('line', { x1: x, y1: 0, x2: x, y2: h, stroke: THEME.softStroke, 'stroke-width': 0.6, 'stroke-dasharray': '2 4' }));
        }
        for (let y = step; y < h; y += step) {
            n.appendChild(el('line', { x1: 0, y1: y, x2: w, y2: y, stroke: THEME.softStroke, 'stroke-width': 0.6, 'stroke-dasharray': '2 4' }));
        }
        g.appendChild(n);
        return n;
    }

    function drawAxes(e, g) {
        const n = el('g');
        const ox = (e.origin && e.origin[0]) || 40, oy = (e.origin && e.origin[1]) || 200;
        const len = e.len || 260, hgt = e.hgt || 180;
        const ax = (x1, y1, x2, y2) => n.appendChild(el('line', { x1, y1, x2, y2, stroke: THEME.stroke, 'stroke-width': 1.8, 'stroke-linecap': 'round' }));
        ax(ox - 12, oy, ox + len, oy);
        ax(ox, oy + 12, ox, oy - hgt);
        /* سرِ پیکان‌ها */
        n.appendChild(el('polygon', { points: `${ox + len},${oy} ${ox + len - 9},${oy - 4} ${ox + len - 9},${oy + 4}`, fill: THEME.stroke }));
        n.appendChild(el('polygon', { points: `${ox},${oy - hgt} ${ox - 4},${oy - hgt + 9} ${ox + 4},${oy - hgt + 9}`, fill: THEME.stroke }));
        addLabel(n, [ox + len - 6, oy + 15], 'x', 'math', 'bold', 14);
        addLabel(n, [ox - 14, oy - hgt + 8], 'y', 'math', 'bold', 14);
        /* تیک‌های واحد */
        const unit = e.unit || 30;
        for (let x = ox + unit; x <= ox + len - 6; x += unit) {
            n.appendChild(el('line', { x1: x, y1: oy - 4, x2: x, y2: oy + 4, stroke: THEME.stroke, 'stroke-width': 1.2 }));
        }
        for (let y = oy - unit; y >= oy - hgt + 6; y -= unit) {
            n.appendChild(el('line', { x1: ox - 4, y1: y, x2: ox + 4, y2: y, stroke: THEME.stroke, 'stroke-width': 1.2 }));
        }
        g.appendChild(n);
        return n;
    }

    function drawText(e, g) {
        const n = addLabel(g, e.p, e.text, e.fa ? 'fa' : 'math', e.bold ? 'bold' : 'normal', e.size);
        return n;
    }

    function addLabel(g, p, text, mode, weight, size) {
        const t = el('text', {
            x: p[0], y: p[1],
            'text-anchor': 'middle',
            'dominant-baseline': 'middle',
            fill: THEME.text,
            'font-size': (size || 13) + 'px',
            'font-weight': weight || 600,
        });
        if (mode === 'fa') {
            t.setAttribute('direction', 'rtl');
            t.textContent = String(text);
        } else {
            /* برچسب ریاضی/لاتین در جهت LTR داخل RTL-safe */
            t.setAttribute('direction', 'ltr');
            t.setAttribute('unicode-bidi', 'isolate');
            t.textContent = String(text);
        }
        g.appendChild(t);
        return t;
    }

    window.GeoFigure = { render, renderPick, renderCached, validate, renderInteractive, version: 'r41' };

    /* ═══════════════════════════════════════════════════════════════════
     * راند ۴۰ — هندسهٔ «واقعاً تعاملی» برای آزمون‌های استدلال
     * ═══════════════════════════════════════════════════════════════════
     * دانش‌آموز می‌تواند نقاط را بکشد، روابط را کشف کند و فرضیه بسازد:
     *  - draggable: نام نقاط قابل‌کشیدن (Pointer Events — موبایل + دسکتاپ)
     *  - constraints: onCircle / onLine / fixedDist / bounds / snapGrid
     *  - measures: زاویه/طول/مساحت/مجموع زوایا — به‌صورت «زنده» روی شکل
     *  - عناصر به‌جای مختصات ثابت می‌توانند «نام نقطه» باشند: {t:'segment', a:'A', b:'B'}
     *
     * قالب spec.interactive:
     *   { draggable: ['C'],
     *     constraints: [{ point:'C', type:'onCircle', c:[150,120], r:80 }],
     *     measures: [ {id:'mC', type:'angle', at:'C', from:'A', to:'B', label:'∠C'} ],
     *     snap: 4 }
     * خروجی renderInteractive: { wrap, getPoints, getMeasures, setPoint, destroy }
     * ═══════════════════════════════════════════════════════════════════ */
    function renderInteractive(container, spec, opts) {
        opts = opts || {};
        const inter = spec.interactive || {};
        const draggable = new Set(inter.draggable || []);
        const constraints = inter.constraints || [];
        const measures = inter.measures || [];
        const snap = Math.max(0, +inter.snap || 0);

        /* رجیستری نقاط: از spec.points یا نقاط عناصر point ساخته می‌شود */
        const points = {};
        Object.entries(spec.points || {}).forEach(([k, v]) => { points[k] = [v[0], v[1]]; });
        (spec.elements || []).forEach(e => {
            if (e.t === 'point' && e.label && !points[e.label]) points[e.label] = [e.p[0], e.p[1]];
            if (e.t === 'polygon' && Array.isArray(e.ids)) {
                e.ids.forEach((label, i) => { if (label && e.pts[i] && !points[label]) points[label] = [e.pts[i][0], e.pts[i][1]]; });
            }
            if (e.t === 'circle' && e.label && !points[e.label]) points[e.label] = [e.c[0], e.c[1]];
        });

        let wrap = null, svg = null, g = null, raf = 0, destroyed = false;

        function resolve(p) {
            /* مرجع نقطه: رشتهٔ نام یا مختصات ثابت */
            if (typeof p === 'string') return points[p] || [0, 0];
            return p;
        }

        function applyConstraints(name) {
            constraints.forEach(c => {
                if (c.point !== name) return;
                const p = points[name];
                if (!p) return;
                if (c.type === 'onCircle') {
                    const v = sub(p, resolve(c.c));
                    const l = Math.hypot(v[0], v[1]) || 1;
                    const cc = resolve(c.c);
                    p[0] = cc[0] + v[0] / l * c.r;
                    p[1] = cc[1] + v[1] / l * c.r;
                } else if (c.type === 'onLine') {
                    /* تصویر بر خط a→b */
                    const a = resolve(c.a), b = resolve(c.b);
                    const ab = sub(b, a);
                    const t = ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / ((ab[0] * ab[0] + ab[1] * ab[1]) || 1);
                    p[0] = a[0] + ab[0] * t;
                    p[1] = a[1] + ab[1] * t;
                } else if (c.type === 'fixedDist') {
                    const to = resolve(c.to);
                    const v = sub(p, to);
                    const l = Math.hypot(v[0], v[1]) || 1;
                    p[0] = to[0] + v[0] / l * c.d;
                    p[1] = to[1] + v[1] / l * c.d;
                } else if (c.type === 'bounds') {
                    if (c.x) p[0] = Math.min(c.x[1], Math.max(c.x[0], p[0]));
                    if (c.y) p[1] = Math.min(c.y[1], Math.max(c.y[0], p[1]));
                } else if (c.type === 'snapGrid') {
                    const st = c.step || 20;
                    p[0] = Math.round(p[0] / st) * st;
                    p[1] = Math.round(p[1] / st) * st;
                }
            });
            if (snap > 0) { points[name][0] = Math.round(points[name][0] / snap) * snap; points[name][1] = Math.round(points[name][1] / snap) * snap; }
        }

        /* ── اندازه‌گیری‌های زنده ── */
        function angleDeg(at, p1, p2) {
            const v1 = norm(sub(p1, at)), v2 = norm(sub(p2, at));
            let d = Math.acos(Math.max(-1, Math.min(1, v1[0] * v2[0] + v1[1] * v2[1])));
            return d * 180 / Math.PI;
        }
        function polygonArea(pts) {
            let s = 0;
            for (let i = 0; i < pts.length; i++) {
                const a = pts[i], b = pts[(i + 1) % pts.length];
                s += a[0] * b[1] - b[0] * a[1];
            }
            return Math.abs(s) / 2;
        }
        function polygonAngleSum(pts) {
            /* مجموع زوایای داخلی محدب/ساده با زاویهٔ امضادار رأس‌ها */
            const n = pts.length;
            let sum = 0;
            for (let i = 0; i < n; i++) {
                const prev = pts[(i - 1 + n) % n], cur = pts[i], next = pts[(i + 1) % n];
                const a1 = Math.atan2(prev[1] - cur[1], prev[0] - cur[0]);
                const a2 = Math.atan2(next[1] - cur[1], next[0] - cur[0]);
                let d = a2 - a1;
                while (d > Math.PI) d -= 2 * Math.PI;
                while (d < -Math.PI) d += 2 * Math.PI;
                sum += d;
            }
            return Math.abs(sum) * 180 / Math.PI;
        }
        function computeMeasures() {
            const out = {};
            measures.forEach(m => {
                try {
                    if (m.type === 'angle') {
                        out[m.id] = { label: m.label || 'زاویه', value: angleDeg(resolve(m.at), resolve(m.from), resolve(m.to)) * (m.scale || 1), unit: '°' };
                    } else if (m.type === 'segment') {
                        out[m.id] = { label: m.label || 'طول', value: dist(resolve(m.a), resolve(m.b)) * (m.scale || 1), unit: '' };
                    } else if (m.type === 'area') {
                        out[m.id] = { label: m.label || 'مساحت', value: polygonArea((m.poly || []).map(resolve)) * (m.scale || 1), unit: '' };
                    } else if (m.type === 'angleSum') {
                        out[m.id] = { label: m.label || 'مجموع زوایا', value: polygonAngleSum((m.poly || []).map(resolve)) * (m.scale || 1), unit: '°' };
                    } else if (m.type === 'perimeter') {
                        const ps = (m.poly || []).map(resolve);
                        let per = 0;
                        for (let i = 0; i < ps.length; i++) per += dist(ps[i], ps[(i + 1) % ps.length]);
                        out[m.id] = { label: m.label || 'محیط', value: per, unit: '' };
                    }
                } catch (_) { /* اندازه‌گیری نامعتبر → نادیده */ }
            });
            return out;
        }
        const round1 = (v) => Math.round(v * 10) / 10;

        function drawDynamic() {
            if (destroyed || !g) return;
            g.innerHTML = '';
            /* گرید/محور ثابت اول */
            (spec.elements || []).forEach(e => { if (e.t === 'grid' || e.t === 'axes') drawElement(e, g, {}); });
            /* عناصر پویا با مرجع نقطه */
            (spec.elements || []).forEach(e => {
                if (e.t === 'grid' || e.t === 'axes') return;
                let e2 = e;
                const hasRef = typeof e.a === 'string' || typeof e.b === 'string' || typeof e.at === 'string'
                    || typeof e.from === 'string' || typeof e.to === 'string' || typeof e.c === 'string'
                    || (e.t === 'polygon' && Array.isArray(e.pts) && e.pts.some(p => typeof p === 'string'));
                if (hasRef) {
                    e2 = Object.assign({}, e);
                    if (typeof e2.a === 'string') e2.a = resolve(e2.a);
                    if (typeof e2.b === 'string') e2.b = resolve(e2.b);
                    if (typeof e2.at === 'string') e2.at = resolve(e2.at);
                    if (typeof e2.from === 'string') e2.from = resolve(e2.from);
                    if (typeof e2.to === 'string') e2.to = resolve(e2.to);
                    if (typeof e2.c === 'string') e2.c = resolve(e2.c);
                    if (e2.t === 'polygon' && Array.isArray(e.pts) && e.pts.every(p => typeof p === 'string')) {
                        e2.pts = e.pts.map(resolve);
                    } else if (e2.t === 'polygon') {
                        /* pts ممکن است ترکیبی از نام و مختصات باشد */
                        e2.pts = (e.pts || []).map(p => typeof p === 'string' ? resolve(p) : p);
                    }
                    if (e2.t === 'circle' && e2.label && points[e2.label]) {
                        e2.c = points[e2.label];
                    }
                }
                drawElement(e2, g, {});
            });
            /* برچسب اندازه‌گیری‌های زنده */
            const ms = computeMeasures();
            const vb = spec.viewBox || [0, 0, 320, 240];
            let my = 16;
            measures.forEach(m => {
                const mm = ms[m.id];
                if (!mm) return;
                const txt = `${mm.label}: ${faNum(String(round1(mm.value)))}${mm.unit === '°' ? '°' : ''}`;
                /* راند ۴۱: direction=rtl + text-anchor=end در SVG متن را به «راستِ» نقطهٔ
                   anchor می‌برد و از کادر بیرون می‌زد؛ حالا خودِ x از عرض واقعی متن محاسبه می‌شود */
                const t = addLabel(g, [vb[2] - 8, my], txt, 'fa', 'bold', 12.5);
                t.setAttribute('opacity', '0.92');
                try {
                    const w = t.getComputedTextLength();
                    t.setAttribute('x', String(vb[2] - 8 - w));
                    t.setAttribute('text-anchor', 'start');
                    if (w > vb[2] - 12) t.setAttribute('font-size', String(Math.max(9, 12.5 * (vb[2] - 12) / w)));
                } catch (_) { t.setAttribute('text-anchor', 'end'); }
                my += 17;
            });
            /* دستگیره‌های کشیدن */
            /* راند ۴۱: اسامی رأس‌هایی که polygon/circle قبلاً برچسب‌شان را کشیده، دوباره ننویسیم */
            const labeledByElements = new Set();
            (spec.elements || []).forEach(e => {
                if (e.t === 'polygon' && Array.isArray(e.ids)) e.ids.forEach(l => { if (l) labeledByElements.add(l); });
                if (e.t === 'circle' && e.label) labeledByElements.add(e.label);
            });
            draggable.forEach(name => {
                const p = points[name];
                if (!p) return;
                const handle = el('circle', {
                    cx: p[0], cy: p[1], r: 13, fill: 'transparent',
                    stroke: THEME.accent, 'stroke-width': 1.4, 'stroke-dasharray': '3 3',
                    class: 'geo-drag-handle', 'data-point': name,
                });
                handle.style.cursor = 'grab';
                g.appendChild(handle);
                const dot = el('circle', { cx: p[0], cy: p[1], r: 4.6, fill: THEME.accent });
                g.appendChild(dot);
                if (!labeledByElements.has(name)) addLabel(g, [p[0], p[1] - 12], name, 'math', 'bold');
            });
        }

        function toSvg(evt) {
            const ctm = svg.getScreenCTM();
            if (!ctm) return [0, 0];
            const pt = svg.createSVGPoint();
            pt.x = evt.clientX; pt.y = evt.clientY;
            const sp = pt.matrixTransform(ctm.inverse());
            return [sp.x, sp.y];
        }

        function scheduleRedraw() {
            if (raf) return;
            raf = requestAnimationFrame(() => {
                raf = 0;
                drawDynamic();
                if (typeof opts.onChange === 'function') {
                    try { opts.onChange({ points: JSON.parse(JSON.stringify(points)), measures: computeMeasures() }); } catch (_) { }
                }
            });
        }

        function bindHandles() {
            svg.addEventListener('pointerdown', (ev) => {
                const h = ev.target.closest && ev.target.closest('.geo-drag-handle');
                if (!h || opts.disabled) return;
                ev.preventDefault();
                const name = h.getAttribute('data-point');
                h.style.cursor = 'grabbing';
                try { svg.setPointerCapture(ev.pointerId); } catch (_) { }
                const move = (e2) => {
                    const p = toSvg(e2);
                    points[name] = [p[0], p[1]];
                    applyConstraints(name);
                    scheduleRedraw();
                };
                const up = (e2) => {
                    try { svg.releasePointerCapture(e2.pointerId); } catch (_) { }
                    svg.removeEventListener('pointermove', move);
                    svg.removeEventListener('pointerup', up);
                    svg.removeEventListener('pointercancel', up);
                    h.style.cursor = 'grab';
                    if (typeof opts.onDrop === 'function') {
                        try { opts.onDrop({ points: JSON.parse(JSON.stringify(points)), measures: computeMeasures() }); } catch (_) { }
                    }
                };
                svg.addEventListener('pointermove', move);
                svg.addEventListener('pointerup', up);
                svg.addEventListener('pointercancel', up);
            });
        }

        /* ساخت اولیه */
        const vb = spec.viewBox || [0, 0, 320, 240];
        wrap = document.createElement('div');
        wrap.className = 'geo-fig geo-fig--interactive';
        svg = el('svg', { viewBox: vb.join(' '), role: 'application', 'aria-label': spec.caption || 'شکل تعاملی' });
        g = el('g', { 'font-family': 'Vazirmatn, Tahoma, sans-serif' });
        svg.appendChild(g);
        wrap.appendChild(svg);
        if (spec.caption) {
            const cap = document.createElement('div');
            cap.className = 'geo-fig__caption';
            cap.textContent = spec.caption;
            wrap.appendChild(cap);
        }
        const hint = document.createElement('div');
        hint.className = 'geo-fig__hint';
        hint.textContent = '🖱️ نقاط مشخص‌شده را بکش و روابط را کشف کن';
        wrap.appendChild(hint);
        container.innerHTML = '';
        container.appendChild(wrap);
        Array.from(draggable).forEach(applyConstraints);
        drawDynamic();
        bindHandles();
        /* راند ۴۰: HUD اندازه‌گیری‌ها از ابتدا پر شود (نه فقط بعد از اولین درگ) */
        if (typeof opts.onChange === 'function') {
            try { opts.onChange({ points: JSON.parse(JSON.stringify(points)), measures: computeMeasures() }); } catch (_) { }
        }

        return {
            wrap,
            getPoints: () => JSON.parse(JSON.stringify(points)),
            getMeasures: () => computeMeasures(),
            setPoint: (name, p) => { if (points[name]) { points[name] = [p[0], p[1]]; applyConstraints(name); scheduleRedraw(); } },
            destroy: () => { destroyed = true; if (raf) cancelAnimationFrame(raf); if (wrap && wrap.parentNode) wrap.parentNode.removeChild(wrap); },
        };
    }
})();
