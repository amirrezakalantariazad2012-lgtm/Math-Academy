/**
 * mathlab_tools.js — آزمایشگاه ریاضی تعاملی (ابزارها) — راند ۲ بازطراحی
 *
 * سه ابزار واقعی و خودکفا (بدون هیچ وابستگی، بدون eval):
 *   ۱) رسم نمودار تابع y=f(x) با تجزیه‌گر امن عبارت، چند تابع رنگی،
 *      جابه‌جایی/بزرگ‌نمایی لمسی (پینچ)، ردیابی نقطه، ریشه و رأس سهمی.
 *   ۲) زمین بازی هندسه: مثلث با رأس‌های قابل کشیدن، طول ضلع/زاویه/محیط/
 *      مساحت زنده، دایره محیطی و محاطی، مثلث میان‌نقطه‌ها، نشان قائمه.
 *   ۳) کسرها: نوار کسری، کسرهای مساوی، مقایسه با ضرب متقاطع، محور اعداد
 *      و تمرین مقایسه.
 *
 * قرارداد یکپارچه‌سازی: صفحه‌ای با <div id="mathlab-tools-root"></div>
 * کافی است؛ این فایل با رویداد fx:page (و در بارگذاری اولیه) خودش را
 * سوار می‌کند. همچنین window.MathLabTools.mount(el) دستی هم کار می‌کند.
 * بخش خالص ریاضی (تجزیه‌گر/هندسه/کسر) با module.exports برای تست Node
 * صادر می‌شود — tests/test_r5_mathlab.py آن را اجرا می‌کند.
 */
(function (global) {
    'use strict';

    /* ══════════════════════════════════════════════════════════════════
       بخش ۱ — هستهٔ خالص ریاضی (بدون DOM؛ قابل تست در Node)
       ══════════════════════════════════════════════════════════════════ */

    var FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

    /** عدد → رشتهٔ فارسی (رقم فارسی، جداکنندهٔ ٫ و علامت −) */
    function faNum(n, digits) {
        if (n === null || n === undefined || (typeof n === 'number' && !isFinite(n))) return '—';
        var s = formatNum(n, digits);
        return s.replace(/[0-9]/g, function (d) { return FA_DIGITS[+d]; })
                .replace(/\./g, '٫').replace(/-/g, '−');
    }

    /** قالب‌بندی عدد: حذف صفرهای اضافی، گرد کردن امن */
    function formatNum(n, digits) {
        if (typeof n !== 'number' || !isFinite(n)) return '—';
        var d = (digits === undefined) ? 4 : digits;
        var r = Math.round(n * Math.pow(10, d)) / Math.pow(10, d);
        if (Object.is(r, -0)) r = 0;
        if (Math.abs(r) >= 1e9 || (r !== 0 && Math.abs(r) < 1e-6)) {
            return r.toExponential(2).replace('e+', '×10^').replace('e', '×10^');
        }
        var s = r.toFixed(d);
        if (s.indexOf('.') !== -1) s = s.replace(/0+$/, '').replace(/\.$/, '');
        return s;
    }

    /* ── نرمال‌سازی ورودی کاربر: رقم فارسی/عربی، × ÷ − π √ ² ³ و… ── */
    function normalizeExpr(src) {
        var s = String(src == null ? '' : src);
        s = s.replace(/[۰-۹]/g, function (c) { return String(FA_DIGITS.indexOf(c)); });
        s = s.replace(/[٠-٩]/g, function (c) { return String(c.charCodeAt(0) - 0x660); });
        s = s.replace(/٫/g, '.').replace(/٬/g, '');
        s = s.replace(/[×✕·]/g, '*').replace(/÷/g, '/')
             .replace(/[−–—]/g, '-').replace(/\^/g, '^')
             .replace(/π/g, 'pi').replace(/√/g, 'sqrt')
             .replace(/²/g, '^2').replace(/³/g, '^3')
             .replace(/≤/g, '<=').replace(/≥/g, '>=');
        /* پیشوندهای رایج: y= ، f(x)= ، ‎y =‎ */
        s = s.replace(/^\s*(?:y|f\s*\(\s*x\s*\))\s*=\s*/i, '');
        return s.trim();
    }

    var FUNCTIONS = {
        sin: Math.sin, cos: Math.cos, tan: Math.tan,
        asin: Math.asin, acos: Math.acos, atan: Math.atan,
        sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
        sqrt: function (v) { return v < 0 ? NaN : Math.sqrt(v); },
        cbrt: Math.cbrt,
        abs: Math.abs,
        ln: function (v) { return v <= 0 ? NaN : Math.log(v); },
        log: function (v) { return v <= 0 ? NaN : Math.log10(v); },
        exp: Math.exp,
        floor: Math.floor, ceil: Math.ceil, round: Math.round
    };
    var CONSTANTS = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

    function tokenize(src) {
        var tokens = [];
        var i = 0;
        while (i < src.length) {
            var c = src[i];
            if (c === ' ' || c === '\t' || c === '\n') { i++; continue; }
            if ((c >= '0' && c <= '9') || (c === '.' && src[i + 1] >= '0' && src[i + 1] <= '9')) {
                var j = i, seenDot = false;
                while (j < src.length && ((src[j] >= '0' && src[j] <= '9') || src[j] === '.')) {
                    if (src[j] === '.') { if (seenDot) break; seenDot = true; }
                    j++;
                }
                tokens.push({ t: 'num', v: parseFloat(src.slice(i, j)), pos: i });
                i = j; continue;
            }
            if (/[a-zA-Z]/.test(c)) {
                var k = i;
                while (k < src.length && /[a-zA-Z]/.test(src[k])) k++;
                var word = src.slice(i, k).toLowerCase();
                /* «xy» یا «ex» یعنی ضرب ضمنیِ تک‌حرف‌ها؛ نام تابع/ثابت کامل مقدم است */
                if (FUNCTIONS[word] || CONSTANTS[word] || word === 'x') {
                    tokens.push({ t: 'ident', v: word, pos: i });
                } else {
                    for (var m = 0; m < word.length; m++) {
                        tokens.push({ t: 'ident', v: word[m], pos: i + m });
                    }
                }
                i = k; continue;
            }
            if ('+-*/^(),|'.indexOf(c) !== -1) {
                tokens.push({ t: 'op', v: c, pos: i }); i++; continue;
            }
            throw new Error('نویسهٔ ناشناخته «' + c + '»');
        }
        tokens.push({ t: 'end', v: '', pos: src.length });
        return tokens;
    }

    /**
     * تجزیه‌گر نزولی بازگشتی (بدون eval).
     * اولویت: جمع/تفریق < ضرب/تقسیم و ضرب ضمنی < منفی یکانی < توان (راست‌شرکت‌پذیر)
     * پس ‎-x^2 = -(x^2)‎ و ‎2^-3‎ و ‎2^3^2 = 2^(3^2)‎ درست‌اند.
     * قدر مطلق با |…| و تابع بدون پرانتز (sin x) هم پذیرفته می‌شود.
     */
    function parseExpression(src) {
        var norm = normalizeExpr(src);
        if (!norm) throw new Error('عبارت خالی است');
        if (norm.length > 200) throw new Error('عبارت بیش از حد طولانی است');
        var tokens = tokenize(norm);
        var idx = 0;
        var absDepth = 0; /* داخل |…| هستیم؟ آن‌وقت | بعدی بستن است نه ضرب ضمنی */

        function peek() { return tokens[idx]; }
        function next() { return tokens[idx++]; }
        function expect(op) {
            var tk = next();
            if (tk.t !== 'op' || tk.v !== op) throw new Error('«' + op + '» جا افتاده است');
        }
        function startsPrimary(tk) {
            return tk.t === 'num' || tk.t === 'ident' ||
                   (tk.t === 'op' && (tk.v === '(' || (tk.v === '|' && absDepth === 0)));
        }

        function parseAdd() {
            var left = parseMul();
            while (peek().t === 'op' && (peek().v === '+' || peek().v === '-')) {
                var op = next().v;
                left = { k: 'bin', op: op, a: left, b: parseMul() };
            }
            return left;
        }
        function parseMul() {
            var left = parseUnary();
            for (;;) {
                var tk = peek();
                if (tk.t === 'op' && (tk.v === '*' || tk.v === '/')) {
                    next();
                    left = { k: 'bin', op: tk.v, a: left, b: parseUnary() };
                } else if (startsPrimary(tk)) {
                    /* ضرب ضمنی: 2x ، 3(x+1) ، (x+1)(x-1) ، 2pi */
                    left = { k: 'bin', op: '*', a: left, b: parseUnary() };
                } else break;
            }
            return left;
        }
        function parseUnary() {
            var tk = peek();
            if (tk.t === 'op' && tk.v === '-') { next(); return { k: 'neg', a: parseUnary() }; }
            if (tk.t === 'op' && tk.v === '+') { next(); return parseUnary(); }
            return parsePower();
        }
        function parsePower() {
            var base = parsePrimary();
            if (peek().t === 'op' && peek().v === '^') {
                next();
                /* توان می‌تواند منفی باشد و راست‌شرکت‌پذیر است */
                return { k: 'bin', op: '^', a: base, b: parseUnary() };
            }
            return base;
        }
        function parsePrimary() {
            var tk = next();
            if (tk.t === 'num') return { k: 'num', v: tk.v };
            if (tk.t === 'op' && tk.v === '(') {
                var inner = parseAdd(); expect(')'); return inner;
            }
            if (tk.t === 'op' && tk.v === '|') {
                absDepth++;
                var arg = parseAdd();
                absDepth--;
                expect('|');
                return { k: 'call', fn: 'abs', a: arg };
            }
            if (tk.t === 'ident') {
                if (tk.v === 'x') return { k: 'var' };
                if (CONSTANTS[tk.v] !== undefined) return { k: 'num', v: CONSTANTS[tk.v] };
                if (FUNCTIONS[tk.v]) {
                    var a;
                    if (peek().t === 'op' && peek().v === '(') {
                        next(); a = parseAdd(); expect(')');
                    } else if (startsPrimary(peek())) {
                        a = parsePower(); /* sin x ، sqrt 2 */
                    } else {
                        throw new Error('برای «' + tk.v + '» آرگومان لازم است');
                    }
                    return { k: 'call', fn: tk.v, a: a };
                }
                throw new Error('نام ناشناخته «' + tk.v + '» — فقط x و توابع مجازند');
            }
            if (tk.t === 'end') throw new Error('عبارت ناتمام است');
            throw new Error('«' + tk.v + '» اینجا انتظار نمی‌رفت');
        }

        var ast = parseAdd();
        if (peek().t !== 'end') throw new Error('بخش اضافی «' + peek().v + '» در عبارت');
        return ast;
    }

    function evalAst(node, x) {
        switch (node.k) {
            case 'num': return node.v;
            case 'var': return x;
            case 'neg': return -evalAst(node.a, x);
            case 'call': return FUNCTIONS[node.fn](evalAst(node.a, x));
            case 'bin': {
                var a = evalAst(node.a, x), b = evalAst(node.b, x);
                switch (node.op) {
                    case '+': return a + b;
                    case '-': return a - b;
                    case '*': return a * b;
                    case '/': return b === 0 ? NaN : a / b;
                    case '^':
                        if (a < 0 && !Number.isInteger(b)) return NaN;
                        return Math.pow(a, b);
                }
            }
        }
        return NaN;
    }

    /** کامپایل عبارت → { ok, fn(x), error } — خطا هرگز پرتاب نمی‌شود */
    function compileFunction(src) {
        try {
            var ast = parseExpression(src);
            return {
                ok: true, ast: ast, error: null,
                fn: function (x) {
                    var y = evalAst(ast, x);
                    return (typeof y === 'number' && isFinite(y)) ? y : NaN;
                }
            };
        } catch (err) {
            return { ok: false, ast: null, fn: null, error: String(err && err.message || err) };
        }
    }

    /** گام «خوش‌فرم» شبکه برای بازهٔ داده‌شده (۱/۲/۵ × توان ۱۰) */
    function niceStep(range, targetTicks) {
        if (!(range > 0) || !isFinite(range)) return 1;
        var raw = range / (targetTicks || 8);
        var mag = Math.pow(10, Math.floor(Math.log10(raw)));
        var norm = raw / mag;
        var step = norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10;
        return step * mag;
    }

    /**
     * نمونه‌برداری تطبیقی برای رسم: بازه را تا جایی ریز می‌کند که خطای
     * درون‌یابی خطی زیر آستانهٔ پیکسلی بماند؛ ناپیوستگی/مجانب با null
     * (گسست مسیر) مشخص می‌شود تا خط عمودیِ دروغین کشیده نشود.
     * خروجی: آرایهٔ [x, y] و null برای گسست.
     */
    function sampleFunction(fn, xMin, xMax, yToPx, maxDepth) {
        var pts = [];
        var depth0 = (maxDepth === undefined) ? 11 : maxDepth;
        function push(x, y) {
            if (pts.length && pts[pts.length - 1] !== null &&
                Math.abs(pts[pts.length - 1][0] - x) < 1e-12) return;
            pts.push([x, y]);
        }
        function rec(x0, y0, x1, y1, depth) {
            var xm = (x0 + x1) / 2, ym = fn(xm);
            var finite = isFinite(y0) && isFinite(y1) && isFinite(ym);
            if (depth <= 0 || pts.length > 6000) {
                if (isFinite(y0)) push(x0, y0);
                if (!isFinite(y0) || !isFinite(y1)) pts.push(null);
                if (isFinite(y1)) push(x1, y1);
                return;
            }
            if (!finite) { rec(x0, y0, xm, ym, depth - 1); rec(xm, ym, x1, y1, depth - 1); return; }
            var devPx = Math.abs(yToPx(ym) - (yToPx(y0) + yToPx(y1)) / 2);
            var jumpPx = Math.abs(yToPx(y1) - yToPx(y0));
            if (devPx > 0.8 || (jumpPx > 400 && devPx > 0.25)) {
                rec(x0, y0, xm, ym, depth - 1); rec(xm, ym, x1, y1, depth - 1); return;
            }
            push(x0, y0); push(x1, y1);
        }
        var segments = 64, i;
        for (i = 0; i < segments; i++) {
            var xa = xMin + (xMax - xMin) * i / segments;
            var xb = xMin + (xMax - xMin) * (i + 1) / segments;
            rec(xa, fn(xa), xb, fn(xb), depth0);
        }
        /* گسست‌های تکراری/ابتدایی/انتهایی را پاک کن */
        var out = [];
        for (i = 0; i < pts.length; i++) {
            if (pts[i] === null && (out.length === 0 || out[out.length - 1] === null)) continue;
            out.push(pts[i]);
        }
        while (out.length && out[out.length - 1] === null) out.pop();
        return out;
    }

    /** ریشه‌های عددی در بازه: پویش تغییر علامت + دوبخشی (مجانب با پرش بزرگ رد می‌شود) */
    function findRoots(fn, xMin, xMax) {
        var roots = [], N = 400, i;
        var px = xMin, py = fn(px);
        for (i = 1; i <= N; i++) {
            var x = xMin + (xMax - xMin) * i / N, y = fn(x);
            if (isFinite(py) && isFinite(y)) {
                if (y === 0) roots.push(x);
                else if (py !== 0 && Math.sign(py) !== Math.sign(y) &&
                         Math.abs(py) < 1e6 && Math.abs(y) < 1e6) {
                    var lo = px, hi = x, flo = py, mid = x, fm = y, it;
                    for (it = 0; it < 60; it++) {
                        mid = (lo + hi) / 2; fm = fn(mid);
                        if (!isFinite(fm)) break;
                        if (Math.sign(fm) === Math.sign(flo)) { lo = mid; flo = fm; } else hi = mid;
                    }
                    if (isFinite(fm) && Math.abs(fm) < 1e-4) roots.push(mid);
                }
            }
            px = x; py = y;
        }
        /* ریشه‌های خیلی نزدیک را یکی کن */
        return roots.filter(function (r, j) { return j === 0 || Math.abs(r - roots[j - 1]) > 1e-6; });
    }

    /**
     * تشخیص خطی/درجه‌دو بودن از روی مقادیر (با راستی‌آزمایی در نقاط دیگر):
     * برای نمایش شیب و عرض از مبدأ، یا رأس و محور تقارن سهمی.
     */
    function analyzeFunction(fn) {
        var f0 = fn(0), f1 = fn(1), fm1 = fn(-1), f2 = fn(2), fm2 = fn(-2);
        if (![f0, f1, fm1, f2, fm2].every(isFinite)) return { kind: 'other' };
        var a = (f1 + fm1 - 2 * f0) / 2;
        var b = (f1 - fm1) / 2;
        var c = f0;
        var tol = 1e-9 + 1e-9 * Math.max(Math.abs(f2), Math.abs(fm2));
        if (Math.abs(a * 4 + b * 2 + c - f2) > tol || Math.abs(a * 4 - b * 2 + c - fm2) > tol) {
            return { kind: 'other' };
        }
        if (Math.abs(a) < 1e-12) {
            if (Math.abs(b) < 1e-12) return { kind: 'constant', c: c };
            return { kind: 'linear', slope: b, intercept: c, root: -c / b };
        }
        var vx = -b / (2 * a);
        return {
            kind: 'quadratic', a: a, b: b, c: c,
            vertex: { x: vx, y: fn(vx) }, axis: vx,
            opensUp: a > 0,
            discriminant: b * b - 4 * a * c
        };
    }

    /* ── هندسهٔ مثلث ── */
    function dist(p, q) { return Math.hypot(p.x - q.x, p.y - q.y); }

    function triangleStats(A, B, C) {
        var a = dist(B, C), b = dist(C, A), c = dist(A, B); /* a روبه‌روی A و… */
        var area2 = Math.abs((B.x - A.x) * (C.y - A.y) - (C.x - A.x) * (B.y - A.y));
        var area = area2 / 2;
        var perimeter = a + b + c;
        function angleAt(opposite, s1, s2) {
            if (s1 === 0 || s2 === 0) return NaN;
            var cos = (s1 * s1 + s2 * s2 - opposite * opposite) / (2 * s1 * s2);
            return Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
        }
        var angles = { A: angleAt(a, b, c), B: angleAt(b, a, c), C: angleAt(c, a, b) };
        var degenerate = area < 1e-9 || a === 0 || b === 0 || c === 0;

        var circum = null;
        if (!degenerate) {
            var d = 2 * ((B.x - A.x) * (C.y - A.y) - (C.x - A.x) * (B.y - A.y));
            var a2 = A.x * A.x + A.y * A.y, b2 = B.x * B.x + B.y * B.y, c2 = C.x * C.x + C.y * C.y;
            var ux = ((b2 - a2) * (C.y - A.y) - (c2 - a2) * (B.y - A.y)) / d;
            var uy = ((c2 - a2) * (B.x - A.x) - (b2 - a2) * (C.x - A.x)) / d;
            circum = { center: { x: ux, y: uy }, radius: Math.hypot(A.x - ux, A.y - uy) };
        }
        var incenter = null;
        if (!degenerate && perimeter > 0) {
            incenter = {
                center: {
                    x: (a * A.x + b * B.x + c * C.x) / perimeter,
                    y: (a * A.y + b * B.y + c * C.y) / perimeter
                },
                radius: 2 * area / perimeter
            };
        }
        var sides = [a, b, c].slice().sort(function (p, q) { return p - q; });
        var eq = function (p, q) { return Math.abs(p - q) < 1e-9; };
        var sideKind = eq(a, b) && eq(b, c) ? 'equilateral'
            : (eq(a, b) || eq(b, c) || eq(a, c)) ? 'isosceles' : 'scalene';
        var hyp2 = sides[2] * sides[2], legs2 = sides[0] * sides[0] + sides[1] * sides[1];
        var angleKind = degenerate ? 'degenerate'
            : Math.abs(hyp2 - legs2) < 1e-9 ? 'right'
            : hyp2 > legs2 ? 'obtuse' : 'acute';
        return {
            sides: { a: a, b: b, c: c }, angles: angles,
            perimeter: perimeter, area: area, degenerate: degenerate,
            centroid: { x: (A.x + B.x + C.x) / 3, y: (A.y + B.y + C.y) / 3 },
            midpoints: {
                AB: { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 },
                BC: { x: (B.x + C.x) / 2, y: (B.y + C.y) / 2 },
                CA: { x: (C.x + A.x) / 2, y: (C.y + A.y) / 2 }
            },
            circumcircle: circum, incircle: incenter,
            sideKind: sideKind, angleKind: angleKind
        };
    }

    /* ── کسرها ── */
    function gcd(p, q) {
        p = Math.abs(Math.round(p)); q = Math.abs(Math.round(q));
        while (q) { var t = p % q; p = q; q = t; }
        return p || 1;
    }
    function simplifyFraction(n, d) {
        if (d === 0) return null;
        if (d < 0) { n = -n; d = -d; }
        var g = gcd(n, d);
        return { n: n / g, d: d / g };
    }
    /** مقایسهٔ دو کسر با ضرب متقاطع: ‎-1 / 0 / 1‎ */
    function compareFractions(n1, d1, n2, d2) {
        var left = n1 * d2, right = n2 * d1;
        return left < right ? -1 : left > right ? 1 : 0;
    }
    function mixedNumber(n, d) {
        var s = simplifyFraction(n, d);
        if (!s) return null;
        var whole = Math.trunc(s.n / s.d);
        return { whole: whole, n: Math.abs(s.n - whole * s.d), d: s.d };
    }

    var Pure = {
        faNum: faNum, formatNum: formatNum, normalizeExpr: normalizeExpr,
        parseExpression: parseExpression, evalAst: evalAst,
        compileFunction: compileFunction, niceStep: niceStep,
        sampleFunction: sampleFunction, findRoots: findRoots,
        analyzeFunction: analyzeFunction, triangleStats: triangleStats,
        gcd: gcd, simplifyFraction: simplifyFraction,
        compareFractions: compareFractions, mixedNumber: mixedNumber
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = Pure;
    global.MathLabToolsPure = Pure;
    if (typeof document === 'undefined') return;

    /* ══════════════════════════════════════════════════════════════════
       بخش ۲ — رابط کاربری
       ══════════════════════════════════════════════════════════════════ */

    function el(tag, cls, text) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text !== undefined) n.textContent = text;
        return n;
    }
    function isDark() {
        return document.documentElement.getAttribute('data-theme') === 'dark';
    }
    function palette() {
        return isDark() ? {
            ink: '#eef5ff', sub: 'rgba(226,240,255,0.72)',
            grid: 'rgba(170,205,245,0.16)', gridMajor: 'rgba(170,205,245,0.30)',
            axis: 'rgba(226,240,255,0.75)', label: 'rgba(226,240,255,0.80)',
            fill: 'rgba(124,192,238,0.16)'
        } : {
            ink: '#173049', sub: 'rgba(35,62,92,0.72)',
            grid: 'rgba(43,84,130,0.13)', gridMajor: 'rgba(43,84,130,0.26)',
            axis: 'rgba(23,48,73,0.72)', label: 'rgba(35,62,92,0.85)',
            fill: 'rgba(31,111,178,0.12)'
        };
    }
    var FUNC_COLORS = ['#2563eb', '#dc2626', '#059669', '#d97706', '#7c3aed', '#db2777'];
    var FUNC_COLORS_DARK = ['#60a5fa', '#f87171', '#34d399', '#fbbf24', '#a78bfa', '#f472b6'];
    function funcColor(i) { return (isDark() ? FUNC_COLORS_DARK : FUNC_COLORS)[i % 6]; }

    /** بوم با وضوح devicePixelRatio؛ اندازه از والد گرفته می‌شود */
    function makeCanvas(wrap, cssHeight, ariaLabel) {
        var canvas = el('canvas', 'mlt-canvas');
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', ariaLabel);
        wrap.appendChild(canvas);
        var state = { canvas: canvas, ctx: canvas.getContext('2d'), w: 300, h: cssHeight };
        state.resize = function () {
            var w = Math.max(240, wrap.clientWidth || 300);
            var h = typeof cssHeight === 'function' ? cssHeight(w) : cssHeight;
            var dpr = Math.min(3, global.devicePixelRatio || 1);
            state.w = w; state.h = h;
            canvas.style.width = w + 'px';
            canvas.style.height = h + 'px';
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
            state.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        };
        state.resize();
        return state;
    }
    function watchResize(wrap, fn) {
        if (typeof ResizeObserver !== 'undefined') {
            var ro = new ResizeObserver(function () { fn(); });
            ro.observe(wrap);
            return ro;
        }
        global.addEventListener('resize', fn);
        return null;
    }
    function reducedMotion() {
        try { return global.matchMedia('(prefers-reduced-motion: reduce)').matches; }
        catch (_) { return false; }
    }

    /* ─────────────────── ابزار ۱: رسم نمودار تابع ─────────────────── */

    var PRESETS = [
        { label: 'خطی', display: '2x+1', expr: '2x+1', grade: 'پایه ۹' },
        { label: 'سهمی', display: 'x²−2x−3', expr: 'x^2-2x-3', grade: 'پایه ۹' },
        { label: 'قدر مطلق', display: '|x−1|', expr: '|x-1|', grade: 'پایه ۹' },
        { label: 'تناسب معکوس', display: '4/x', expr: '4/x', grade: 'پایه ۸' },
        { label: 'جذر', display: '√x', expr: 'sqrt(x)', grade: 'پایه ۸' },
        { label: 'سینوس', display: 'sin x', expr: 'sin(x)', grade: 'پایه ۹' }
    ];

    function buildGraphTool() {
        var root = el('div', 'mlt-tool');
        var state = {
            cx: 0, cy: 0, scale: 42, /* پیکسل بر واحد */
            funcs: [], traceX: null, selected: 0, nextId: 1
        };

        var hint = el('p', 'mlt-hint',
            'تابع را بنویس (مثلاً ‎2x+1‎ یا ‎x^2-3‎)؛ روی نمودار بکش تا جابه‌جا شود، ' +
            'با دو انگشت یا دکمه‌های + و − بزرگ‌نمایی کن و روی نمودار بزن تا مقدار تابع را ببینی.');
        root.appendChild(hint);

        var presetRow = el('div', 'mlt-chips');
        presetRow.setAttribute('role', 'group');
        presetRow.setAttribute('aria-label', 'توابع آمادهٔ کتاب درسی');
        PRESETS.forEach(function (p) {
            var b = el('button', 'mlt-chip');
            b.type = 'button';
            b.innerHTML = p.label + ': <bdi dir="ltr">' + p.display + '</bdi>';
            b.title = p.grade;
            b.addEventListener('click', function () { addFunc(p.expr, true); });
            presetRow.appendChild(b);
        });
        root.appendChild(presetRow);

        var listEl = el('div', 'mlt-func-list');
        root.appendChild(listEl);

        var addRow = el('div', 'mlt-row');
        var addBtn = el('button', 'mlt-btn mlt-btn--ghost', '＋ افزودن تابع');
        addBtn.type = 'button';
        addBtn.addEventListener('click', function () { addFunc('', true); });
        addRow.appendChild(addBtn);
        root.appendChild(addRow);

        /* صفحه‌کلید ریاضی: روی گوشی ^ و √ و π در صفحه‌کلید نیست */
        var keypad = el('div', 'mlt-keypad');
        keypad.setAttribute('aria-label', 'صفحه‌کلید ریاضی');
        ['x', '(', ')', '^', '√', 'π', '| |', 'sin', 'cos', 'tan', 'log', 'ln', '÷', '×', '−', '+', '⌫']
            .forEach(function (k) {
                var b = el('button', 'mlt-key', k);
                b.type = 'button';
                b.setAttribute('aria-label', 'درج ' + k);
                b.addEventListener('click', function () { insertKey(k); });
                keypad.appendChild(b);
            });
        root.appendChild(keypad);

        var stage = el('div', 'mlt-stage');
        var cv = makeCanvas(stage, function (w) { return Math.round(Math.max(260, Math.min(430, w * 0.92))); },
            'نمودار تابع؛ با کشیدن جابه‌جا می‌شود و با دو انگشت بزرگ‌نمایی می‌شود');
        cv.canvas.tabIndex = 0;
        cv.canvas.setAttribute('aria-describedby', 'mlt-graph-readout');

        var zoomBox = el('div', 'mlt-zoom');
        [['+', 'بزرگ‌نمایی', function () { zoomBy(1.35); }],
         ['−', 'کوچک‌نمایی', function () { zoomBy(1 / 1.35); }],
         ['⌂', 'بازنشانی نما', function () { state.cx = 0; state.cy = 0; state.scale = 42; draw(); }]]
            .forEach(function (cfg) {
                var b = el('button', 'mlt-zoom-btn', cfg[0]);
                b.type = 'button'; b.setAttribute('aria-label', cfg[1]); b.title = cfg[1];
                b.addEventListener('click', cfg[2]);
                zoomBox.appendChild(b);
            });
        stage.appendChild(zoomBox);
        root.appendChild(stage);

        var readout = el('div', 'mlt-readout');
        readout.id = 'mlt-graph-readout';
        readout.setAttribute('aria-live', 'polite');
        root.appendChild(readout);
        var analysis = el('div', 'mlt-analysis');
        root.appendChild(analysis);

        /* ── مدیریت توابع ── */
        function addFunc(expr, focus) {
            if (state.funcs.length >= 6) {
                readout.textContent = 'حداکثر شش تابع هم‌زمان رسم می‌شود؛ یکی را حذف کن.';
                return;
            }
            /* اگر ردیف خالی هست همان را پر کن (به‌جای انباشتن ردیف) */
            var empty = state.funcs.filter(function (f) { return !f.expr.trim(); })[0];
            if (empty && expr) {
                empty.expr = expr; empty.input.value = expr;
                recompile(empty); selectFunc(empty.id); draw();
                if (focus) empty.input.focus();
                return;
            }
            var f = {
                id: state.nextId++, expr: expr || '', visible: true,
                colorIdx: state.funcs.length, compiled: null, input: null, errEl: null, row: null
            };
            state.funcs.push(f);
            renderFuncRow(f);
            recompile(f);
            selectFunc(f.id);
            draw();
            if (focus && f.input) f.input.focus();
        }
        function removeFunc(id) {
            var i = state.funcs.findIndex(function (f) { return f.id === id; });
            if (i === -1) return;
            state.funcs[i].row.remove();
            state.funcs.splice(i, 1);
            if (state.selected === id && state.funcs.length) state.selected = state.funcs[0].id;
            draw();
        }
        function selectFunc(id) {
            state.selected = id;
            state.funcs.forEach(function (f) {
                f.row.classList.toggle('is-selected', f.id === id);
            });
            drawAnalysis();
        }
        function recompile(f) {
            f.compiled = f.expr.trim() ? compileFunction(f.expr) : null;
            if (f.errEl) {
                var bad = f.compiled && !f.compiled.ok;
                f.errEl.textContent = bad ? ('⚠ ' + f.compiled.error) : '';
                f.errEl.hidden = !bad;
                f.input.setAttribute('aria-invalid', bad ? 'true' : 'false');
            }
        }
        function renderFuncRow(f) {
            var row = el('div', 'mlt-func-row');
            var dot = el('button', 'mlt-func-dot');
            dot.type = 'button';
            dot.setAttribute('aria-label', 'نمایش یا پنهان‌کردن این تابع');
            dot.setAttribute('aria-pressed', 'true');
            dot.addEventListener('click', function () {
                f.visible = !f.visible;
                dot.setAttribute('aria-pressed', String(f.visible));
                row.classList.toggle('is-hidden', !f.visible);
                draw();
            });
            var label = el('span', 'mlt-func-label', 'y =');
            label.dir = 'ltr';
            var input = el('input', 'mlt-func-input');
            input.type = 'text'; input.dir = 'ltr'; input.value = f.expr;
            input.placeholder = 'مثلاً 2x+1';
            input.setAttribute('aria-label', 'عبارت تابع بر حسب x');
            input.setAttribute('autocomplete', 'off');
            input.setAttribute('autocapitalize', 'off');
            input.setAttribute('spellcheck', 'false');
            var timer = null;
            input.addEventListener('input', function () {
                f.expr = input.value;
                clearTimeout(timer);
                timer = setTimeout(function () { recompile(f); draw(); }, 110);
            });
            input.addEventListener('focus', function () { selectFunc(f.id); });
            var del = el('button', 'mlt-func-del', '✕');
            del.type = 'button';
            del.setAttribute('aria-label', 'حذف این تابع');
            del.addEventListener('click', function () { removeFunc(f.id); });
            var err = el('div', 'mlt-func-err');
            err.hidden = true;
            row.appendChild(dot); row.appendChild(label); row.appendChild(input);
            row.appendChild(del); row.appendChild(err);
            listEl.appendChild(row);
            f.row = row; f.input = input; f.errEl = err; f.dot = dot;
            paintDots();
        }
        function paintDots() {
            state.funcs.forEach(function (f) {
                if (f.dot) f.dot.style.background = funcColor(f.colorIdx);
            });
        }
        function insertKey(k) {
            var f = state.funcs.filter(function (g) { return g.id === state.selected; })[0] ||
                    state.funcs[state.funcs.length - 1];
            if (!f) { addFunc('', false); f = state.funcs[state.funcs.length - 1]; }
            var input = f.input;
            var start = (input.selectionStart == null) ? input.value.length : input.selectionStart;
            var end = (input.selectionEnd == null) ? start : input.selectionEnd;
            if (k === '⌫') {
                if (start === end && start > 0) start--;
                input.value = input.value.slice(0, start) + input.value.slice(end);
                input.setSelectionRange(start, start);
            } else {
                var ins = k === '| |' ? '||' : (k === '√' ? 'sqrt(' :
                    (['sin', 'cos', 'tan', 'log', 'ln'].indexOf(k) !== -1 ? k + '(' : k));
                input.value = input.value.slice(0, start) + ins + input.value.slice(end);
                var caret = start + ins.length - (k === '| |' ? 1 : 0);
                input.setSelectionRange(caret, caret);
            }
            f.expr = input.value;
            input.focus();
            recompile(f); draw();
        }

        /* ── مختصات ── */
        function xToPx(x) { return cv.w / 2 + (x - state.cx) * state.scale; }
        function yToPx(y) { return cv.h / 2 - (y - state.cy) * state.scale; }
        function pxToX(px) { return state.cx + (px - cv.w / 2) / state.scale; }
        function pxToY(py) { return state.cy - (py - cv.h / 2) / state.scale; }
        function zoomBy(factor, anchorPx) {
            var ax = anchorPx ? pxToX(anchorPx.x) : state.cx;
            var ay = anchorPx ? pxToY(anchorPx.y) : state.cy;
            state.scale = Math.max(4, Math.min(600, state.scale * factor));
            if (anchorPx) {
                state.cx = ax - (anchorPx.x - cv.w / 2) / state.scale;
                state.cy = ay + (anchorPx.y - cv.h / 2) / state.scale;
            }
            draw();
        }

        function draw() {
            var ctx = cv.ctx, pal = palette();
            ctx.clearRect(0, 0, cv.w, cv.h);
            var xMin = pxToX(0), xMax = pxToX(cv.w);
            var yMin = pxToY(cv.h), yMax = pxToY(0);
            var step = niceStep(xMax - xMin, 9);
            var minor = step / 5;
            ctx.lineWidth = 1;
            ctx.font = '11px Vazirmatn, Tahoma, sans-serif';
            var gx, gy, px, py;
            if (minor * state.scale >= 7) {
                ctx.strokeStyle = pal.grid; ctx.beginPath();
                for (gx = Math.ceil(xMin / minor) * minor; gx <= xMax; gx += minor) {
                    px = Math.round(xToPx(gx)) + 0.5; ctx.moveTo(px, 0); ctx.lineTo(px, cv.h);
                }
                for (gy = Math.ceil(yMin / minor) * minor; gy <= yMax; gy += minor) {
                    py = Math.round(yToPx(gy)) + 0.5; ctx.moveTo(0, py); ctx.lineTo(cv.w, py);
                }
                ctx.stroke();
            }
            ctx.strokeStyle = pal.gridMajor; ctx.beginPath();
            for (gx = Math.ceil(xMin / step) * step; gx <= xMax; gx += step) {
                px = Math.round(xToPx(gx)) + 0.5; ctx.moveTo(px, 0); ctx.lineTo(px, cv.h);
            }
            for (gy = Math.ceil(yMin / step) * step; gy <= yMax; gy += step) {
                py = Math.round(yToPx(gy)) + 0.5; ctx.moveTo(0, py); ctx.lineTo(cv.w, py);
            }
            ctx.stroke();
            /* محورها */
            ctx.strokeStyle = pal.axis; ctx.lineWidth = 1.6; ctx.beginPath();
            if (yMin <= 0 && yMax >= 0) { py = yToPx(0); ctx.moveTo(0, py); ctx.lineTo(cv.w, py); }
            if (xMin <= 0 && xMax >= 0) { px = xToPx(0); ctx.moveTo(px, 0); ctx.lineTo(px, cv.h); }
            ctx.stroke();
            /* برچسب‌ها */
            ctx.fillStyle = pal.label;
            var axisY = Math.max(14, Math.min(cv.h - 6, yToPx(0) + 15));
            var axisX = Math.max(6, Math.min(cv.w - 26, xToPx(0) + 6));
            ctx.textAlign = 'center';
            for (gx = Math.ceil(xMin / step) * step; gx <= xMax; gx += step) {
                if (Math.abs(gx) < step / 100) continue;
                ctx.fillText(faNum(gx, 6), xToPx(gx), axisY);
            }
            ctx.textAlign = 'left';
            for (gy = Math.ceil(yMin / step) * step; gy <= yMax; gy += step) {
                if (Math.abs(gy) < step / 100) continue;
                ctx.fillText(faNum(gy, 6), axisX, yToPx(gy) + 4);
            }
            if (xMin <= 0 && xMax >= 0 && yMin <= 0 && yMax >= 0) {
                ctx.fillText('۰', xToPx(0) - 12, yToPx(0) + 15);
            }

            /* منحنی‌ها */
            state.funcs.forEach(function (f) {
                if (!f.visible || !f.compiled || !f.compiled.ok) return;
                var pts = sampleFunction(f.compiled.fn, xMin, xMax, yToPx);
                ctx.strokeStyle = funcColor(f.colorIdx);
                ctx.lineWidth = f.id === state.selected ? 3 : 2.4;
                ctx.lineJoin = 'round'; ctx.lineCap = 'round';
                ctx.beginPath();
                var pen = false;
                pts.forEach(function (p) {
                    if (p === null) { pen = false; return; }
                    var X = xToPx(p[0]), Y = yToPx(p[1]);
                    if (Y < -cv.h || Y > cv.h * 2) { pen = false; return; }
                    if (!pen) { ctx.moveTo(X, Y); pen = true; } else ctx.lineTo(X, Y);
                });
                ctx.stroke();
                /* ریشه‌های تابع انتخاب‌شده روی محور x */
                if (f.id === state.selected && yMin <= 0 && yMax >= 0) {
                    findRoots(f.compiled.fn, xMin, xMax).forEach(function (r) {
                        ctx.beginPath();
                        ctx.arc(xToPx(r), yToPx(0), 4.5, 0, Math.PI * 2);
                        ctx.fillStyle = funcColor(f.colorIdx); ctx.fill();
                        ctx.lineWidth = 2; ctx.strokeStyle = isDark() ? '#0c1429' : '#fff'; ctx.stroke();
                    });
                }
            });

            /* ردیابی */
            if (state.traceX !== null && state.traceX >= xMin && state.traceX <= xMax) {
                var tx = xToPx(state.traceX);
                ctx.strokeStyle = pal.sub; ctx.lineWidth = 1;
                ctx.setLineDash([4, 4]); ctx.beginPath();
                ctx.moveTo(tx, 0); ctx.lineTo(tx, cv.h); ctx.stroke();
                ctx.setLineDash([]);
                state.funcs.forEach(function (f) {
                    if (!f.visible || !f.compiled || !f.compiled.ok) return;
                    var y = f.compiled.fn(state.traceX);
                    if (!isFinite(y)) return;
                    var Y = yToPx(y);
                    if (Y < -10 || Y > cv.h + 10) return;
                    ctx.beginPath(); ctx.arc(tx, Y, 5.5, 0, Math.PI * 2);
                    ctx.fillStyle = funcColor(f.colorIdx); ctx.fill();
                    ctx.lineWidth = 2.2; ctx.strokeStyle = isDark() ? '#0c1429' : '#fff'; ctx.stroke();
                });
            }
            drawReadout();
            drawAnalysis();
        }

        function drawReadout() {
            var lines = [];
            if (state.traceX !== null) {
                var parts = state.funcs.filter(function (f) {
                    return f.visible && f.compiled && f.compiled.ok;
                }).map(function (f) {
                    var y = f.compiled.fn(state.traceX);
                    return '<span class="mlt-trace-val" style="--c:' + funcColor(f.colorIdx) + '">' +
                        'f(' + faNum(state.traceX, 3) + ') = ' +
                        (isFinite(y) ? faNum(y, 4) : 'تعریف‌نشده') + '</span>';
                });
                if (parts.length) lines.push(parts.join(''));
            }
            readout.innerHTML = lines.length ? lines.join('')
                : '<span class="mlt-readout-empty">روی نمودار بزن تا مقدار تابع در آن نقطه را ببینی.</span>';
        }

        function drawAnalysis() {
            var f = state.funcs.filter(function (g) { return g.id === state.selected; })[0];
            if (!f || !f.compiled || !f.compiled.ok) { analysis.innerHTML = ''; return; }
            var an = analyzeFunction(f.compiled.fn);
            var xMin = pxToX(0), xMax = pxToX(cv.w);
            var roots = findRoots(f.compiled.fn, Math.max(xMin, -50), Math.min(xMax, 50));
            var bits = [];
            if (an.kind === 'linear') {
                bits.push('خط راست با شیب <bdi dir="ltr">' + faNum(an.slope, 4) +
                    '</bdi> و عرض از مبدأ <bdi dir="ltr">' + faNum(an.intercept, 4) + '</bdi>');
            } else if (an.kind === 'quadratic') {
                bits.push('سهمی ' + (an.opensUp ? 'رو به بالا' : 'رو به پایین') +
                    ' با رأس <bdi dir="ltr">(' + faNum(an.vertex.x, 3) + ' ، ' +
                    faNum(an.vertex.y, 3) + ')</bdi> و محور تقارن <bdi dir="ltr">x = ' +
                    faNum(an.axis, 3) + '</bdi>');
            } else if (an.kind === 'constant') {
                bits.push('تابع ثابت <bdi dir="ltr">y = ' + faNum(an.c, 4) + '</bdi>');
            }
            if (roots.length) {
                bits.push('ریشه‌ها (برخورد با محور x): ' + roots.map(function (r) {
                    return '<bdi dir="ltr">x = ' + faNum(r, 4) + '</bdi>';
                }).join(' ، '));
            } else if (an.kind === 'quadratic' && an.discriminant < 0) {
                bits.push('ریشهٔ حقیقی ندارد (سهمی محور x را قطع نمی‌کند).');
            }
            analysis.innerHTML = bits.length
                ? '<span class="mlt-analysis-title">تحلیل تابع انتخاب‌شده:</span> ' + bits.join(' — ')
                : '';
        }

        /* ── تعامل لمسی/ماوس: کشیدن = جابه‌جایی، دو انگشت = پینچ، ضربه = ردیابی ── */
        var pointers = new Map();
        var drag = null, pinch = null;
        function localPos(e) {
            var r = cv.canvas.getBoundingClientRect();
            return { x: e.clientX - r.left, y: e.clientY - r.top };
        }
        cv.canvas.style.touchAction = 'none';
        cv.canvas.addEventListener('pointerdown', function (e) {
            try { cv.canvas.setPointerCapture(e.pointerId); } catch (_) { /* اشاره‌گر مصنوعی/منقضی */ }
            var p = localPos(e);
            pointers.set(e.pointerId, p);
            if (pointers.size === 2) {
                var ps = Array.from(pointers.values());
                pinch = {
                    d: Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y),
                    mid: { x: (ps[0].x + ps[1].x) / 2, y: (ps[0].y + ps[1].y) / 2 },
                    scale: state.scale, cx: state.cx, cy: state.cy
                };
                drag = null;
            } else {
                drag = { start: p, cx: state.cx, cy: state.cy, moved: 0, t: Date.now() };
            }
        });
        cv.canvas.addEventListener('pointermove', function (e) {
            var p = localPos(e);
            if (e.pointerType === 'mouse' && pointers.size === 0) {
                state.traceX = pxToX(p.x); draw(); return;
            }
            if (!pointers.has(e.pointerId)) return;
            pointers.set(e.pointerId, p);
            if (pinch && pointers.size === 2) {
                var ps = Array.from(pointers.values());
                var d = Math.hypot(ps[0].x - ps[1].x, ps[0].y - ps[1].y);
                var mid = { x: (ps[0].x + ps[1].x) / 2, y: (ps[0].y + ps[1].y) / 2 };
                var anchorMath = {
                    x: pinch.cx + (pinch.mid.x - cv.w / 2) / pinch.scale,
                    y: pinch.cy - (pinch.mid.y - cv.h / 2) / pinch.scale
                };
                state.scale = Math.max(4, Math.min(600, pinch.scale * d / Math.max(1, pinch.d)));
                state.cx = anchorMath.x - (mid.x - cv.w / 2) / state.scale;
                state.cy = anchorMath.y + (mid.y - cv.h / 2) / state.scale;
                draw();
            } else if (drag) {
                var dx = p.x - drag.start.x, dy = p.y - drag.start.y;
                drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
                state.cx = drag.cx - dx / state.scale;
                state.cy = drag.cy + dy / state.scale;
                draw();
            }
        });
        function endPointer(e) {
            var wasDrag = drag;
            pointers.delete(e.pointerId);
            if (pointers.size < 2) pinch = null;
            if (pointers.size === 0) {
                if (wasDrag && wasDrag.moved < 6 && Date.now() - wasDrag.t < 400) {
                    state.traceX = pxToX(localPos(e).x);
                    draw();
                }
                drag = null;
            }
        }
        cv.canvas.addEventListener('pointerup', endPointer);
        cv.canvas.addEventListener('pointercancel', endPointer);
        cv.canvas.addEventListener('pointerleave', function (e) {
            if (e.pointerType === 'mouse' && pointers.size === 0) { state.traceX = null; draw(); }
        });
        cv.canvas.addEventListener('wheel', function (e) {
            e.preventDefault();
            zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12, localPos(e));
        }, { passive: false });
        cv.canvas.addEventListener('keydown', function (e) {
            var stepU = 40 / state.scale, handled = true;
            if (e.key === 'ArrowLeft') state.cx += stepU;
            else if (e.key === 'ArrowRight') state.cx -= stepU;
            else if (e.key === 'ArrowUp') state.cy += stepU;
            else if (e.key === 'ArrowDown') state.cy -= stepU;
            else if (e.key === '+' || e.key === '=') zoomBy(1.2);
            else if (e.key === '-') zoomBy(1 / 1.2);
            else if (e.key === '[' || e.key === ']') {
                state.traceX = (state.traceX === null ? state.cx : state.traceX) +
                    (e.key === ']' ? 0.25 : -0.25);
            } else handled = false;
            if (handled) { e.preventDefault(); draw(); }
        });

        watchResize(stage, function () { cv.resize(); draw(); });
        root._mltRefresh = function () { paintDots(); cv.resize(); draw(); drawAnalysis(); };
        addFunc('x^2-2x-3', false);
        state.traceX = 1;
        draw(); drawAnalysis();
        return root;
    }

    /* ─────────────────── ابزار ۲: زمین بازی هندسهٔ مثلث ─────────────────── */

    function buildGeometryTool() {
        var root = el('div', 'mlt-tool');
        root.appendChild(el('p', 'mlt-hint',
            'رأس‌های A و B و C را با انگشت بکش و ببین طول ضلع‌ها، زاویه‌ها، محیط و مساحت ' +
            'چطور عوض می‌شوند. مجموع زاویه‌های داخلی همیشه ۱۸۰ درجه است!'));

        var presetRow = el('div', 'mlt-chips');
        presetRow.setAttribute('aria-label', 'مثلث‌های آماده');
        var PRESETS_G = [
            { label: 'قائم‌الزاویه ۳-۴-۵', pts: [{ x: -2, y: -1.5 }, { x: 2, y: -1.5 }, { x: -2, y: 1.5 }] },
            { label: 'متساوی‌الساقین', pts: [{ x: -2.5, y: -1.8 }, { x: 2.5, y: -1.8 }, { x: 0, y: 2.2 }] },
            { label: 'متساوی‌الاضلاع', pts: [{ x: -2, y: -1.6 }, { x: 2, y: -1.6 }, { x: 0, y: 1.86 }] },
            { label: 'بازنشانی', pts: [{ x: -3, y: -2 }, { x: 3, y: -2 }, { x: 0.5, y: 2.5 }] }
        ];
        var state = {
            pts: PRESETS_G[3].pts.map(function (p) { return { x: p.x, y: p.y }; }),
            showCircum: false, showIn: false, showMid: false, snap: true,
            active: 2 /* رأس انتخاب‌شده برای صفحه‌کلید */
        };
        PRESETS_G.forEach(function (p) {
            var b = el('button', 'mlt-chip');
            b.type = 'button';
            b.innerHTML = p.label + ': <bdi dir="ltr">' + p.display + '</bdi>';
            b.addEventListener('click', function () {
                state.pts = p.pts.map(function (q) { return { x: q.x, y: q.y }; });
                draw();
            });
            presetRow.appendChild(b);
        });
        root.appendChild(presetRow);

        var stage = el('div', 'mlt-stage');
        var cv = makeCanvas(stage, function (w) { return Math.round(Math.max(270, Math.min(440, w * 0.95))); },
            'مثلث با سه رأس قابل کشیدن');
        cv.canvas.tabIndex = 0;
        cv.canvas.style.touchAction = 'none';
        root.appendChild(stage);

        var toggles = el('div', 'mlt-toggles');
        [['دایرهٔ محیطی', 'showCircum'], ['دایرهٔ محاطی', 'showIn'],
         ['مثلث میان‌نقطه‌ها', 'showMid'], ['چسبیدن به شبکه', 'snap']]
            .forEach(function (cfg) {
                var b = el('button', 'mlt-toggle', cfg[0]);
                b.type = 'button';
                b.setAttribute('aria-pressed', String(state[cfg[1]]));
                b.classList.toggle('is-on', state[cfg[1]]);
                b.addEventListener('click', function () {
                    state[cfg[1]] = !state[cfg[1]];
                    b.setAttribute('aria-pressed', String(state[cfg[1]]));
                    b.classList.toggle('is-on', state[cfg[1]]);
                    draw();
                });
                toggles.appendChild(b);
            });
        root.appendChild(toggles);

        var stats = el('div', 'mlt-stats');
        stats.setAttribute('aria-live', 'polite');
        root.appendChild(stats);

        /* نمای ثابت: x در [-6,6]؛ مقیاس از عرض بوم */
        function scale() { return cv.w / 10; }
        function xToPx(x) { return cv.w / 2 + x * scale(); }
        function yToPx(y) { return cv.h / 2 - y * scale(); }
        function pxToMath(px, py) {
            return { x: (px - cv.w / 2) / scale(), y: (cv.h / 2 - py) / scale() };
        }
        var NAMES = ['A', 'B', 'C'];
        var PT_COLORS = ['#2563eb', '#dc2626', '#059669'];
        var PT_COLORS_DARK = ['#60a5fa', '#f87171', '#34d399'];
        function ptColor(i) { return (isDark() ? PT_COLORS_DARK : PT_COLORS)[i]; }

        function draw() {
            var ctx = cv.ctx, pal = palette();
            var A = state.pts[0], B = state.pts[1], C = state.pts[2];
            var st = triangleStats(A, B, C);
            ctx.clearRect(0, 0, cv.w, cv.h);
            /* شبکهٔ یک‌واحدی */
            ctx.strokeStyle = pal.grid; ctx.lineWidth = 1; ctx.beginPath();
            var gx, gy;
            for (gx = -5; gx <= 5; gx++) { ctx.moveTo(xToPx(gx), 0); ctx.lineTo(xToPx(gx), cv.h); }
            var yRange = cv.h / scale() / 2;
            for (gy = Math.floor(-yRange); gy <= yRange; gy++) {
                ctx.moveTo(0, yToPx(gy)); ctx.lineTo(cv.w, yToPx(gy));
            }
            ctx.stroke();
            ctx.strokeStyle = pal.axis; ctx.lineWidth = 1.4; ctx.beginPath();
            ctx.moveTo(0, yToPx(0)); ctx.lineTo(cv.w, yToPx(0));
            ctx.moveTo(xToPx(0), 0); ctx.lineTo(xToPx(0), cv.h);
            ctx.stroke();

            /* دایره‌ها زیر مثلث */
            if (state.showCircum && st.circumcircle) {
                ctx.beginPath();
                ctx.arc(xToPx(st.circumcircle.center.x), yToPx(st.circumcircle.center.y),
                    st.circumcircle.radius * scale(), 0, Math.PI * 2);
                ctx.strokeStyle = isDark() ? '#fbbf24' : '#d97706';
                ctx.lineWidth = 2; ctx.setLineDash([6, 5]); ctx.stroke(); ctx.setLineDash([]);
                dot(ctx, st.circumcircle.center, isDark() ? '#fbbf24' : '#d97706', 3.5);
            }
            if (state.showIn && st.incircle) {
                ctx.beginPath();
                ctx.arc(xToPx(st.incircle.center.x), yToPx(st.incircle.center.y),
                    st.incircle.radius * scale(), 0, Math.PI * 2);
                ctx.strokeStyle = isDark() ? '#f472b6' : '#db2777';
                ctx.lineWidth = 2; ctx.setLineDash([6, 5]); ctx.stroke(); ctx.setLineDash([]);
                dot(ctx, st.incircle.center, isDark() ? '#f472b6' : '#db2777', 3.5);
            }

            /* بدنهٔ مثلث */
            ctx.beginPath();
            ctx.moveTo(xToPx(A.x), yToPx(A.y));
            ctx.lineTo(xToPx(B.x), yToPx(B.y));
            ctx.lineTo(xToPx(C.x), yToPx(C.y));
            ctx.closePath();
            ctx.fillStyle = pal.fill; ctx.fill();
            ctx.strokeStyle = pal.ink; ctx.lineWidth = 2.6; ctx.lineJoin = 'round'; ctx.stroke();

            /* مثلث میان‌نقطه‌ها */
            if (state.showMid) {
                var m = st.midpoints;
                ctx.beginPath();
                ctx.moveTo(xToPx(m.AB.x), yToPx(m.AB.y));
                ctx.lineTo(xToPx(m.BC.x), yToPx(m.BC.y));
                ctx.lineTo(xToPx(m.CA.x), yToPx(m.CA.y));
                ctx.closePath();
                ctx.strokeStyle = isDark() ? '#a78bfa' : '#7c3aed';
                ctx.lineWidth = 2; ctx.stroke();
                [m.AB, m.BC, m.CA].forEach(function (p) {
                    dot(ctx, p, isDark() ? '#a78bfa' : '#7c3aed', 4);
                });
            }

            /* کمان زاویه‌ها یا نشان قائمه */
            var verts = [A, B, C];
            verts.forEach(function (V, i) {
                var P = verts[(i + 1) % 3], Q = verts[(i + 2) % 3];
                var ang = st.angles[NAMES[i]];
                if (!isFinite(ang)) return;
                var u = norm({ x: P.x - V.x, y: P.y - V.y });
                var v = norm({ x: Q.x - V.x, y: Q.y - V.y });
                if (!u || !v) return;
                ctx.strokeStyle = ptColor(i); ctx.lineWidth = 2;
                if (Math.abs(ang - 90) < 0.6) {
                    var s = 0.42;
                    ctx.beginPath();
                    ctx.moveTo(xToPx(V.x + u.x * s), yToPx(V.y + u.y * s));
                    ctx.lineTo(xToPx(V.x + (u.x + v.x) * s), yToPx(V.y + (u.y + v.y) * s));
                    ctx.lineTo(xToPx(V.x + v.x * s), yToPx(V.y + v.y * s));
                    ctx.stroke();
                } else {
                    var a1 = Math.atan2(-u.y, u.x), a2 = Math.atan2(-v.y, v.x);
                    ctx.beginPath();
                    ctx.arc(xToPx(V.x), yToPx(V.y), 0.55 * scale(), a1, a2,
                        !isCounterClockwise(a1, a2, ang));
                    ctx.stroke();
                }
                /* برچسب زاویه در راستای نیم‌ساز */
                var bis = norm({ x: u.x + v.x, y: u.y + v.y });
                if (bis) {
                    ctx.fillStyle = ptColor(i);
                    ctx.font = 'bold 12.5px Vazirmatn, Tahoma, sans-serif';
                    ctx.textAlign = 'center';
                    ctx.fillText(faNum(ang, 1) + '°',
                        xToPx(V.x + bis.x * 0.95), yToPx(V.y + bis.y * 0.95) + 4);
                }
            });

            /* برچسب طول ضلع‌ها در میان‌نقطهٔ هر ضلع */
            ctx.font = 'bold 12.5px Vazirmatn, Tahoma, sans-serif';
            ctx.textAlign = 'center';
            [[st.midpoints.BC, st.sides.a, 'a'], [st.midpoints.CA, st.sides.b, 'b'],
             [st.midpoints.AB, st.sides.c, 'c']].forEach(function (cfg) {
                var label = cfg[2] + ' = ' + faNum(cfg[1], 2);
                var X = xToPx(cfg[0].x), Y = yToPx(cfg[0].y);
                var wpx = ctx.measureText(label).width + 10;
                ctx.fillStyle = isDark() ? 'rgba(12,20,41,0.85)' : 'rgba(255,255,255,0.88)';
                roundRect(ctx, X - wpx / 2, Y - 10, wpx, 20, 7); ctx.fill();
                ctx.fillStyle = pal.ink;
                ctx.fillText(label, X, Y + 4.5);
            });

            /* رأس‌ها (هدف لمسی بزرگ) */
            verts.forEach(function (V, i) {
                var X = xToPx(V.x), Y = yToPx(V.y);
                ctx.beginPath(); ctx.arc(X, Y, i === state.active ? 13 : 11, 0, Math.PI * 2);
                ctx.fillStyle = ptColor(i); ctx.fill();
                ctx.lineWidth = 2.6; ctx.strokeStyle = isDark() ? '#0c1429' : '#fff'; ctx.stroke();
                ctx.fillStyle = '#fff';
                ctx.font = 'bold 12px Vazirmatn, Tahoma, sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(NAMES[i], X, Y + 4.5);
            });

            renderStats(st);
        }
        function dot(ctx, p, color, r) {
            ctx.beginPath(); ctx.arc(xToPx(p.x), yToPx(p.y), r, 0, Math.PI * 2);
            ctx.fillStyle = color; ctx.fill();
        }
        function norm(v) {
            var len = Math.hypot(v.x, v.y);
            return len < 1e-9 ? null : { x: v.x / len, y: v.y / len };
        }
        function isCounterClockwise(a1, a2, angDeg) {
            var diff = (a2 - a1) % (Math.PI * 2);
            if (diff < 0) diff += Math.PI * 2;
            return Math.abs(diff * 180 / Math.PI - angDeg) < 1;
        }
        function roundRect(ctx, x, y, w, h, r) {
            ctx.beginPath();
            ctx.moveTo(x + r, y);
            ctx.arcTo(x + w, y, x + w, y + h, r);
            ctx.arcTo(x + w, y + h, x, y + h, r);
            ctx.arcTo(x, y + h, x, y, r);
            ctx.arcTo(x, y, x + w, y, r);
            ctx.closePath();
        }

        var SIDE_FA = { equilateral: 'متساوی‌الاضلاع', isosceles: 'متساوی‌الساقین', scalene: 'مختلف‌الاضلاع' };
        var ANGLE_FA = { right: 'قائم‌الزاویه', acute: 'حادّه (همهٔ زاویه‌ها تند)', obtuse: 'منفرجه (یک زاویه باز)', degenerate: 'تبدیل به پاره‌خط شده!' };
        function renderStats(st) {
            var sum = st.angles.A + st.angles.B + st.angles.C;
            var rows = [
                ['ضلع‌ها', 'a = ' + faNum(st.sides.a, 2) + ' ، b = ' + faNum(st.sides.b, 2) +
                    ' ، c = ' + faNum(st.sides.c, 2)],
                ['زاویه‌ها', 'A = ' + faNum(st.angles.A, 1) + '° ، B = ' + faNum(st.angles.B, 1) +
                    '° ، C = ' + faNum(st.angles.C, 1) + '°'],
                ['مجموع زاویه‌ها', faNum(sum, 1) + '°'],
                ['محیط', faNum(st.perimeter, 2)],
                ['مساحت', faNum(st.area, 2)],
                ['نوع مثلث', SIDE_FA[st.sideKind] + ' و ' + ANGLE_FA[st.angleKind]]
            ];
            if (state.showCircum && st.circumcircle) {
                rows.push(['شعاع دایرهٔ محیطی', faNum(st.circumcircle.radius, 2)]);
            }
            if (state.showIn && st.incircle) {
                rows.push(['شعاع دایرهٔ محاطی', faNum(st.incircle.radius, 2)]);
            }
            if (st.angleKind === 'right') {
                var s = [st.sides.a, st.sides.b, st.sides.c].sort(function (p, q) { return p - q; });
                rows.push(['فیثاغورس', faNum(s[0], 2) + '² + ' + faNum(s[1], 2) + '² = ' +
                    faNum(s[0] * s[0] + s[1] * s[1], 2) + ' = ' + faNum(s[2], 2) + '² ✓']);
            }
            stats.innerHTML = rows.map(function (r) {
                return '<div class="mlt-stat"><span class="mlt-stat-k">' + r[0] +
                    '</span><span class="mlt-stat-v">' + r[1] + '</span></div>';
            }).join('');
        }

        /* کشیدن رأس‌ها */
        var dragIdx = -1;
        function localPos(e) {
            var r = cv.canvas.getBoundingClientRect();
            return { x: e.clientX - r.left, y: e.clientY - r.top };
        }
        cv.canvas.addEventListener('pointerdown', function (e) {
            var p = localPos(e);
            var best = -1, bestD = 34; /* شعاع گرفتن سخاوتمندانه برای انگشت */
            state.pts.forEach(function (V, i) {
                var d = Math.hypot(xToPx(V.x) - p.x, yToPx(V.y) - p.y);
                if (d < bestD) { bestD = d; best = i; }
            });
            if (best !== -1) {
                dragIdx = best; state.active = best;
                try { cv.canvas.setPointerCapture(e.pointerId); } catch (_) { /* اشاره‌گر مصنوعی/منقضی */ }
                draw();
            }
        });
        cv.canvas.addEventListener('pointermove', function (e) {
            if (dragIdx === -1) return;
            var p = localPos(e);
            var m = pxToMath(p.x, p.y);
            if (state.snap) {
                m.x = Math.round(m.x * 2) / 2;
                m.y = Math.round(m.y * 2) / 2;
            }
            m.x = Math.max(-4.8, Math.min(4.8, m.x));
            m.y = Math.max(-(cv.h / scale() / 2) + 0.3, Math.min(cv.h / scale() / 2 - 0.3, m.y));
            state.pts[dragIdx] = m;
            draw();
        });
        ['pointerup', 'pointercancel'].forEach(function (ev) {
            cv.canvas.addEventListener(ev, function () { dragIdx = -1; });
        });
        cv.canvas.addEventListener('keydown', function (e) {
            var stepU = e.shiftKey ? 0.1 : 0.5, handled = true;
            var V = state.pts[state.active];
            if (e.key === 'Tab') { handled = false; }
            else if (e.key >= '1' && e.key <= '3') state.active = +e.key - 1;
            else if (e.key === 'ArrowLeft') V.x -= stepU;
            else if (e.key === 'ArrowRight') V.x += stepU;
            else if (e.key === 'ArrowUp') V.y += stepU;
            else if (e.key === 'ArrowDown') V.y -= stepU;
            else handled = false;
            if (handled) { e.preventDefault(); draw(); }
        });
        cv.canvas.setAttribute('aria-label',
            'مثلث با رأس‌های قابل کشیدن؛ با کلیدهای ۱ تا ۳ رأس را انتخاب و با جهت‌نما جابه‌جا کن');

        watchResize(stage, function () { cv.resize(); draw(); });
        root._mltRefresh = function () { cv.resize(); draw(); };
        draw();
        return root;
    }

    /* ─────────────────── ابزار ۳: کسرها و محور اعداد ─────────────────── */

    function fracHtml(n, d, cls) {
        return '<span class="mlt-frac ' + (cls || '') + '" dir="ltr">' +
            '<span class="mlt-frac-n">' + faNum(n, 0) + '</span>' +
            '<span class="mlt-frac-d">' + faNum(d, 0) + '</span></span>';
    }

    function buildFractionTool() {
        var root = el('div', 'mlt-tool');
        root.appendChild(el('p', 'mlt-hint',
            'صورت و مخرج هر کسر را با دکمه‌های + و − عوض کن؛ نوارها، کسرهای مساوی، ' +
            'مقایسه و جای کسر روی محور اعداد را هم‌زمان ببین.'));

        var state = {
            f1: { n: 3, d: 4 }, f2: { n: 5, d: 6 }, mult: 2,
            quiz: null, streak: 0, best: 0
        };
        var COLORS = ['#2563eb', '#dc2626'];
        var COLORS_DARK = ['#60a5fa', '#f87171'];
        function fColor(i) { return (isDark() ? COLORS_DARK : COLORS)[i]; }

        var cards = el('div', 'mlt-frac-cards');
        root.appendChild(cards);
        var cardEls = [0, 1].map(function (i) { return buildFracCard(i); });
        cardEls.forEach(function (c) { cards.appendChild(c.root); });

        function buildFracCard(i) {
            var card = el('div', 'mlt-frac-card');
            var title = el('div', 'mlt-frac-title', i === 0 ? 'کسر اول' : 'کسر دوم');
            title.style.color = fColor(i);
            card.appendChild(title);
            var body = el('div', 'mlt-frac-body');
            card.appendChild(body);
            var bars = el('div', 'mlt-bars');
            bars.setAttribute('aria-hidden', 'true');
            card.appendChild(bars);
            var meta = el('div', 'mlt-frac-meta');
            card.appendChild(meta);
            return { root: card, body: body, bars: bars, meta: meta, title: title };
        }

        function stepper(label, get, set, min, max) {
            var wrap = el('div', 'mlt-stepper');
            wrap.appendChild(el('span', 'mlt-stepper-label', label));
            var minus = el('button', 'mlt-step-btn', '−');
            minus.type = 'button';
            minus.setAttribute('aria-label', 'کم‌کردن ' + label);
            var val = el('span', 'mlt-stepper-val', faNum(get(), 0));
            val.setAttribute('aria-live', 'polite');
            var plus = el('button', 'mlt-step-btn', '+');
            plus.type = 'button';
            plus.setAttribute('aria-label', 'زیادکردن ' + label);
            minus.addEventListener('click', function () { set(Math.max(min, get() - 1)); });
            plus.addEventListener('click', function () { set(Math.min(max, get() + 1)); });
            wrap.appendChild(minus); wrap.appendChild(val); wrap.appendChild(plus);
            wrap._val = val;
            return wrap;
        }

        var steppers = [0, 1].map(function (i) {
            var f = i === 0 ? state.f1 : state.f2;
            var nStep = stepper('صورت', function () { return f.n; },
                function (v) { f.n = v; render(); }, 0, 24);
            var dStep = stepper('مخرج', function () { return f.d; },
                function (v) { f.d = v; render(); }, 1, 12);
            cardEls[i].body.appendChild(nStep);
            cardEls[i].body.appendChild(dStep);
            return { nStep: nStep, dStep: dStep };
        });

        /* کسرهای مساوی */
        var equiv = el('div', 'mlt-panel');
        var equivHead = el('div', 'mlt-panel-head');
        equivHead.appendChild(el('h3', 'mlt-panel-title', 'کسرهای مساوی'));
        var multStep = stepper('ضرب در', function () { return state.mult; },
            function (v) { state.mult = v; render(); }, 2, 6);
        equivHead.appendChild(multStep);
        equiv.appendChild(equivHead);
        var equivBody = el('div', 'mlt-equiv-body');
        equiv.appendChild(equivBody);
        equiv.appendChild(el('p', 'mlt-note',
            'وقتی صورت و مخرج در یک عدد ضرب شوند، مقدار کسر عوض نمی‌شود؛ فقط تکه‌ها ریزتر می‌شوند.'));
        root.appendChild(equiv);

        /* مقایسه */
        var compare = el('div', 'mlt-panel');
        compare.appendChild(el('h3', 'mlt-panel-title', 'مقایسه با ضرب متقاطع'));
        var compareBody = el('div', 'mlt-compare-body');
        compare.appendChild(compareBody);
        root.appendChild(compare);

        /* محور اعداد */
        var axisPanel = el('div', 'mlt-panel');
        axisPanel.appendChild(el('h3', 'mlt-panel-title', 'جای کسرها روی محور اعداد'));
        var stage = el('div', 'mlt-stage mlt-stage--axis');
        var cv = makeCanvas(stage, 118, 'محور اعداد با جای دو کسر');
        axisPanel.appendChild(stage);
        root.appendChild(axisPanel);

        /* تمرین مقایسه */
        var quizPanel = el('div', 'mlt-panel');
        var quizHead = el('div', 'mlt-panel-head');
        quizHead.appendChild(el('h3', 'mlt-panel-title', 'تمرین: کدام بزرگ‌تر است؟'));
        var streakEl = el('span', 'mlt-streak');
        quizHead.appendChild(streakEl);
        quizPanel.appendChild(quizHead);
        var quizBody = el('div', 'mlt-quiz-body');
        quizPanel.appendChild(quizBody);
        root.appendChild(quizPanel);

        function barsHtml(n, d, color) {
            var units = Math.max(1, Math.ceil(n / d));
            var html = '', u, s, filled = n;
            for (u = 0; u < units; u++) {
                html += '<div class="mlt-bar">';
                for (s = 0; s < d; s++) {
                    var on = filled > 0;
                    html += '<span class="mlt-bar-seg' + (on ? ' is-on' : '') + '"' +
                        (on ? ' style="background:' + color + '"' : '') + '></span>';
                    filled--;
                }
                html += '</div>';
            }
            return html;
        }

        function render() {
            [state.f1, state.f2].forEach(function (f, i) {
                steppers[i].nStep._val.textContent = faNum(f.n, 0);
                steppers[i].dStep._val.textContent = faNum(f.d, 0);
                cardEls[i].title.style.color = fColor(i);
                cardEls[i].bars.innerHTML = barsHtml(f.n, f.d, fColor(i));
                var simp = simplifyFraction(f.n, f.d);
                var mixed = mixedNumber(f.n, f.d);
                var bits = [];
                bits.push('مقدار: <bdi dir="ltr">' + faNum(f.n / f.d, 4) + '</bdi>');
                if (simp.n !== f.n || simp.d !== f.d) {
                    bits.push('ساده‌شده: ' + fracHtml(simp.n, simp.d, 'mlt-frac--sm'));
                }
                if (mixed.whole > 0 && mixed.n > 0) {
                    bits.push('عدد مخلوط: <bdi dir="ltr">' + faNum(mixed.whole, 0) + '</bdi>' +
                        fracHtml(mixed.n, mixed.d, 'mlt-frac--sm'));
                }
                cardEls[i].meta.innerHTML = bits.join(' &nbsp;·&nbsp; ');
            });

            multStep._val.textContent = faNum(state.mult, 0);
            equivBody.innerHTML = [state.f1, state.f2].map(function (f, i) {
                return '<div class="mlt-equiv-row">' +
                    fracHtml(f.n, f.d) +
                    '<span class="mlt-eq">=</span>' +
                    fracHtml(f.n * state.mult, f.d * state.mult) +
                    '<span class="mlt-equiv-note">(صورت و مخرج × ' + faNum(state.mult, 0) + ')</span>' +
                    '<div class="mlt-bars mlt-bars--equiv">' +
                    barsHtml(f.n * state.mult, f.d * state.mult, fColor(i)) + '</div></div>';
            }).join('');

            var cmp = compareFractions(state.f1.n, state.f1.d, state.f2.n, state.f2.d);
            var left = state.f1.n * state.f2.d, right = state.f2.n * state.f1.d;
            var sign = cmp < 0 ? '<' : cmp > 0 ? '>' : '=';
            var verdict = cmp === 0 ? 'دو کسر با هم برابرند.'
                : 'پس کسر ' + (cmp > 0 ? 'اول' : 'دوم') + ' بزرگ‌تر است.';
            compareBody.innerHTML =
                '<div class="mlt-compare-line" dir="ltr">' +
                fracHtml(state.f1.n, state.f1.d) +
                '<span class="mlt-compare-sign">' + sign + '</span>' +
                fracHtml(state.f2.n, state.f2.d) + '</div>' +
                '<p class="mlt-note">ضرب متقاطع: <bdi dir="ltr">' + faNum(state.f1.n, 0) + '×' +
                faNum(state.f2.d, 0) + ' = ' + faNum(left, 0) + '</bdi> و <bdi dir="ltr">' +
                faNum(state.f2.n, 0) + '×' + faNum(state.f1.d, 0) + ' = ' + faNum(right, 0) +
                '</bdi> — ' + verdict + '</p>';

            drawAxis();
        }

        function drawAxis() {
            var ctx = cv.ctx, pal = palette();
            ctx.clearRect(0, 0, cv.w, cv.h);
            var v1 = state.f1.n / state.f1.d, v2 = state.f2.n / state.f2.d;
            var maxV = Math.max(2, Math.ceil(Math.max(v1, v2) * 1.08));
            var padL = 26, padR = 26, axisY = 74;
            var plotW = cv.w - padL - padR;
            function X(v) { return padL + (v / maxV) * plotW; }
            /* تکه‌بندی بر اساس ک.م.م مخرج‌ها تا جای هر دو کسر روی خط‌های ریز بیفتد */
            var lcm = state.f1.d * state.f2.d / gcd(state.f1.d, state.f2.d);
            var sub = lcm <= 60 ? lcm : Math.max(state.f1.d, state.f2.d);
            ctx.strokeStyle = pal.gridMajor; ctx.lineWidth = 1; ctx.beginPath();
            for (var i = 0; i <= maxV * sub; i++) {
                var x = X(i / sub);
                ctx.moveTo(x, axisY - 5); ctx.lineTo(x, axisY + 5);
            }
            ctx.stroke();
            ctx.strokeStyle = pal.axis; ctx.lineWidth = 2; ctx.beginPath();
            ctx.moveTo(padL - 8, axisY); ctx.lineTo(cv.w - padR + 10, axisY);
            ctx.lineTo(cv.w - padR + 2, axisY - 5);
            ctx.moveTo(cv.w - padR + 10, axisY); ctx.lineTo(cv.w - padR + 2, axisY + 5);
            ctx.stroke();
            ctx.fillStyle = pal.label;
            ctx.font = '12px Vazirmatn, Tahoma, sans-serif';
            ctx.textAlign = 'center';
            for (var u = 0; u <= maxV; u++) {
                ctx.fillText(faNum(u, 0), X(u), axisY + 22);
                ctx.strokeStyle = pal.axis; ctx.lineWidth = 1.6; ctx.beginPath();
                ctx.moveTo(X(u), axisY - 8); ctx.lineTo(X(u), axisY + 8); ctx.stroke();
            }
            [[state.f1, v1, 0, axisY - 34], [state.f2, v2, 1, axisY - 58]].forEach(function (cfg) {
                var f = cfg[0], v = cfg[1], x = X(v), labelY = cfg[3];
                ctx.strokeStyle = fColor(cfg[2]); ctx.lineWidth = 2;
                ctx.setLineDash([3, 3]); ctx.beginPath();
                ctx.moveTo(x, labelY + 12); ctx.lineTo(x, axisY); ctx.stroke();
                ctx.setLineDash([]);
                ctx.beginPath(); ctx.arc(x, axisY, 6, 0, Math.PI * 2);
                ctx.fillStyle = fColor(cfg[2]); ctx.fill();
                ctx.lineWidth = 2; ctx.strokeStyle = isDark() ? '#0c1429' : '#fff'; ctx.stroke();
                ctx.fillStyle = fColor(cfg[2]);
                ctx.font = 'bold 13px Vazirmatn, Tahoma, sans-serif';
                ctx.fillText(faNum(f.n, 0) + '/' + faNum(f.d, 0), x, labelY);
            });
        }

        /* ── تمرین ── */
        function newQuiz() {
            function randFrac() {
                var d = 2 + Math.floor(Math.random() * 9); /* ۲ تا ۱۰ */
                var n = 1 + Math.floor(Math.random() * (d + 3));
                return { n: n, d: d };
            }
            var a = randFrac(), b = randFrac();
            /* گاهی کسر مساوی بساز تا گزینهٔ «=» هم تمرین شود */
            if (Math.random() < 0.22) {
                var k = 2 + Math.floor(Math.random() * 3);
                b = { n: a.n * k, d: a.d * k };
                if (b.d > 24) b = randFrac();
            }
            state.quiz = { a: a, b: b, answered: false };
            renderQuiz('');
        }
        function renderQuiz(feedback) {
            var q = state.quiz;
            streakEl.textContent = state.streak > 0
                ? '🔥 ' + faNum(state.streak, 0) + ' پاسخ درست پشت سر هم'
                : (state.best > 0 ? 'بهترین رکورد: ' + faNum(state.best, 0) : '');
            quizBody.innerHTML =
                '<div class="mlt-quiz-line" dir="ltr">' + fracHtml(q.a.n, q.a.d, 'mlt-frac--lg') +
                '<span class="mlt-quiz-q">؟</span>' + fracHtml(q.b.n, q.b.d, 'mlt-frac--lg') + '</div>' +
                '<div class="mlt-quiz-btns">' +
                '<button type="button" class="mlt-btn" data-ans="-1" aria-label="کسر اول کوچک‌تر است">&lt;</button>' +
                '<button type="button" class="mlt-btn" data-ans="0" aria-label="دو کسر برابرند">=</button>' +
                '<button type="button" class="mlt-btn" data-ans="1" aria-label="کسر اول بزرگ‌تر است">&gt;</button>' +
                '</div>' +
                (feedback ? '<p class="mlt-quiz-feedback" aria-live="polite">' + feedback + '</p>' : '');
            Array.prototype.forEach.call(quizBody.querySelectorAll('[data-ans]'), function (btn) {
                btn.addEventListener('click', function () { answerQuiz(+btn.dataset.ans, btn); });
            });
        }
        function answerQuiz(ans, btn) {
            var q = state.quiz;
            if (q.answered) return;
            q.answered = true;
            var correct = compareFractions(q.a.n, q.a.d, q.b.n, q.b.d);
            var left = q.a.n * q.b.d, right = q.b.n * q.a.d;
            var explain = 'ضرب متقاطع: <bdi dir="ltr">' + faNum(q.a.n, 0) + '×' + faNum(q.b.d, 0) +
                ' = ' + faNum(left, 0) + '</bdi> در برابر <bdi dir="ltr">' + faNum(q.b.n, 0) +
                '×' + faNum(q.a.d, 0) + ' = ' + faNum(right, 0) + '</bdi>.';
            if (ans === correct) {
                state.streak++;
                state.best = Math.max(state.best, state.streak);
                btn.classList.add('is-correct');
                renderQuiz('آفرین! ✓ ' + explain);
                /* دکمهٔ «=» درست را بعد از بازرندر نگه دار */
                markCorrect(correct);
                setTimeout(newQuiz, reducedMotion() ? 400 : 2100);
            } else {
                state.streak = 0;
                btn.classList.add('is-wrong');
                renderQuiz('نه، این‌طور نیست. ' + explain + ' دوباره با سؤال بعدی تلاش کن.');
                markCorrect(correct);
                setTimeout(newQuiz, reducedMotion() ? 400 : 3200);
            }
        }
        function markCorrect(correct) {
            var btn = quizBody.querySelector('[data-ans="' + correct + '"]');
            if (btn) btn.classList.add('is-correct');
            Array.prototype.forEach.call(quizBody.querySelectorAll('[data-ans]'), function (b) {
                b.disabled = true;
            });
        }

        watchResize(stage, function () { cv.resize(); drawAxis(); });
        root._mltRefresh = function () { cv.resize(); render(); };
        render();
        newQuiz();
        return root;
    }

    /* ─────────────────── پوستهٔ بخش: سه ابزار با تب ─────────────────── */

    var TOOLS = [
        { id: 'graph', label: '📈 نمودار تابع', build: buildGraphTool },
        { id: 'geometry', label: '🔺 هندسهٔ مثلث', build: buildGeometryTool },
        { id: 'fractions', label: '🍕 کسر و محور اعداد', build: buildFractionTool }
    ];

    function mount(container) {
        if (!container || container.dataset.mltMounted === '1') return null;
        container.dataset.mltMounted = '1';
        container.innerHTML = '';
        var root = el('div', 'mlt-root');
        root.dir = 'rtl';

        var head = el('div', 'mlt-head');
        head.appendChild(el('h2', 'mlt-title', '🧪 آزمایشگاه ریاضی'));
        head.appendChild(el('p', 'mlt-subtitle',
            'ابزارهای تعاملی برای کشف کردن: نمودار بکش، مثلث را بکش و کسرها را روی محور ببین.'));
        root.appendChild(head);

        var tablist = el('div', 'mlt-tabs');
        tablist.setAttribute('role', 'tablist');
        tablist.setAttribute('aria-label', 'ابزارهای آزمایشگاه ریاضی');
        var panelsWrap = el('div', 'mlt-panels');
        var tabs = [], panels = [];

        TOOLS.forEach(function (tool, i) {
            var tab = el('button', 'mlt-tab', tool.label);
            tab.type = 'button';
            tab.setAttribute('role', 'tab');
            tab.id = 'mlt-tab-' + tool.id;
            tab.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
            tab.setAttribute('aria-controls', 'mlt-panel-' + tool.id);
            tab.tabIndex = i === 0 ? 0 : -1;
            var panel = el('section', 'mlt-panel-card');
            panel.id = 'mlt-panel-' + tool.id;
            panel.setAttribute('role', 'tabpanel');
            panel.setAttribute('aria-labelledby', tab.id);
            panel.hidden = i !== 0;
            tab.addEventListener('click', function () { activate(i, false); });
            tablist.appendChild(tab);
            panelsWrap.appendChild(panel);
            tabs.push(tab); panels.push(panel);
        });
        tablist.addEventListener('keydown', function (e) {
            var cur = tabs.findIndex(function (t) { return t.getAttribute('aria-selected') === 'true'; });
            var nextIdx = null;
            /* در RTL، جهت‌نمای چپ یعنی تب بعدی */
            if (e.key === 'ArrowLeft') nextIdx = (cur + 1) % tabs.length;
            else if (e.key === 'ArrowRight') nextIdx = (cur - 1 + tabs.length) % tabs.length;
            else if (e.key === 'Home') nextIdx = 0;
            else if (e.key === 'End') nextIdx = tabs.length - 1;
            if (nextIdx !== null) { e.preventDefault(); activate(nextIdx, true); }
        });

        function activate(i, focusTab) {
            tabs.forEach(function (tab, j) {
                tab.setAttribute('aria-selected', j === i ? 'true' : 'false');
                tab.tabIndex = j === i ? 0 : -1;
                tab.classList.toggle('is-active', j === i);
                panels[j].hidden = j !== i;
            });
            /* ساخت تنبل: هر ابزار اولین بار که دیده می‌شود ساخته می‌شود تا
               اندازهٔ بوم‌ها درست اندازه‌گیری شود */
            if (!panels[i].dataset.built) {
                panels[i].dataset.built = '1';
                panels[i].appendChild(TOOLS[i].build());
            } else {
                var tool = panels[i].firstElementChild;
                if (tool && tool._mltRefresh) tool._mltRefresh();
            }
            if (focusTab) tabs[i].focus();
        }
        tabs[0].classList.add('is-active');
        root.appendChild(tablist);
        root.appendChild(panelsWrap);
        container.appendChild(root);
        activate(0, false);

        /* تغییر تم روشن/تیره → بازرسم بوم‌ها */
        if (typeof MutationObserver !== 'undefined') {
            var mo = new MutationObserver(function () {
                panels.forEach(function (panel) {
                    if (!panel.hidden && panel.firstElementChild &&
                        panel.firstElementChild._mltRefresh) {
                        panel.firstElementChild._mltRefresh();
                    }
                });
            });
            mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        }
        return root;
    }

    function init() {
        var host = document.getElementById('mathlab-tools-root');
        if (host) mount(host);
    }

    global.MathLabTools = { mount: mount, init: init, pure: Pure };
    global.initMathLabTools = init;

    /* سوارشدن خودکار: هم در بارگذاری اولیه و هم وقتی SPA صفحه را عوض می‌کند
       (app.js بعد از تعویض قالب رویداد fx:page می‌فرستد) */
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
    global.addEventListener('fx:page', function (e) {
        if (e.detail && e.detail.page === 'mathlab') init();
    });
})(typeof window !== 'undefined' ? window : globalThis);
