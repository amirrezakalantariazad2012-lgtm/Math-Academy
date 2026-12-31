/**
 * proof_player.js — پلیر اثبات‌ها (راند ۴، بازنویسی کامل بخش اثبات‌ها)
 * =====================================================================
 * جایگزین همهٔ ماژول‌های قدیمی proofs_*.js می‌شود؛ یک فایل، یک مسئولیت:
 *   • فهرست اثبات‌های پایه‌های ۷ تا ۹ با جست‌وجو و فیلتر پایه/فصل/سطح/وضعیت
 *   • حالت «یادگیری»: آشکارسازی گام‌به‌گام با دلیل، هایلایت شکل و
 *     نقطهٔ بررسی فهم وسط اثبات؛ پایان با جشن QED و ثبت XP
 *   • حالت «چالش»: انتخاب گام بعدی از گزینه‌ها، اعتبارسنجی سمت سرور
 *     (/api/solver/proof/start و /step) با راهنما
 *   • حالت «آزمونک»: سؤال‌های مفهومی و مثال نقض هر قضیه
 *   • نمودار SVG از مشخصات اعلامی داده (data/proofs_r4) با هایلایت هر گام
 *   • صفحه‌کلید (← گام بعد، → گام قبل در RTL)، لمس/سوایپ، موبایل و دسکتاپ
 *
 * قراردادهای قدیمی که حفظ می‌شوند تا بقیهٔ برنامه نشکند:
 *   window.initProofsInteractions()  ← app.js هنگام ورود به صفحه صدا می‌زند
 *   window.openProofModule(id)       ← چت‌بات و لینک‌های فصل (شناسه‌های قدیمی)
 *   window.ProofsStudio.openProof()  ← جست‌وجوی سراسری
 *   window.__pendingProofModule / sessionStorage.pending_proof_studio
 *   رویداد proofs:indexed            ← ایندکس جست‌وجوی سراسری
 */
(function () {
    'use strict';

    var SVG_NS = 'http://www.w3.org/2000/svg';
    var GRADES = ['7', '8', '9'];
    var GRADE_FA = { '7': 'هفتم', '8': 'هشتم', '9': 'نهم' };
    var DIFF_FA = { easy: 'ساده', medium: 'متوسط', hard: 'سخت' };

    /* شناسه‌های ماژول‌های قدیمی (لینک فصل‌ها و چت‌بات) → اثبات متناظر راند ۴ */
    var LEGACY_MAP = {
        pythagorean: 'g8-pythagoras-proof', pythLab: 'g8-pythagoras-proof',
        circle: 'g8-inscribed-central-angle', geometry: 'g8-sampad-rhs-congruence',
        parallel: 'g8-parallel-transversal', polygonAngles: 'g8-polygons-angle-sum',
        polygons: 'g8-polygons-angle-sum', triangle: 'g8-pythagoras-proof',
        algebra: 'g9-square-identity-geo', sieve: 'g7-divisor-sum',
        primes: 'g7-divisor-sum', numbers: 'g7-divisor-sum',
        g7anglesum: 'g7-angle-sum', g7area: 'g7-triangle-area',
        g7power: 'g7-zero-power', g7count: 'g7-sampad-handshakes',
        g7equation: 'g7-odd-sum-even', g7patterns: 'g7-odd-sum-even',
        g7intline: 'g7-odd-sum-even', g7vector: 'g7-triangle-inequality',
        g7volume: 'g7-prism-volume',
        g9congruent: 'g9-thales-proof', g9similar: 'g9-sum-angles-similar',
        g9identity: 'g9-square-identity-geo', g9surd: 'g9-irrational-sqrt2',
        g9line: 'g9-parallel-lines-slope', g9powers: 'g7-zero-power',
        g9sets: 'g7-sampad-handshakes', g9rational: 'g9-common-term-identity',
        g9solid: 'g7-prism-volume'
    };

    var state = {
        lists: {},          /* grade -> [summary] */
        listsPromise: null,
        done: new Set(),
        donePromise: null,
        filters: { grade: null, chapter: '', diff: '', status: '', q: '' },
        session: null,      /* نشست پلیر باز */
        epoch: 0            /* ابطال پاسخ‌های async قدیمی */
    };

    /* ── ابزارها ─────────────────────────────────────────────────── */
    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function faNum(v) {
        return String(v == null ? '' : v).replace(/[0-9]/g, function (d) {
            return '۰۱۲۳۴۵۶۷۸۹'[+d];
        });
    }
    /* متن ریاضی‌دار: KaTeX از مسیر موجود برنامه (QuizMath)؛ متن ساده escape می‌شود */
    function math(text) {
        var raw = String(text == null ? '' : text);
        if (!raw) return '';
        if (window.QuizMath && typeof window.QuizMath.formatText === 'function') {
            try { return window.QuizMath.formatText(raw); } catch (_) { /* fallback */ }
        }
        if (window.katex && typeof window.katex.renderToString === 'function') {
            return esc(raw).replace(/\$([^$\n]+)\$/g, function (m, inner) {
                try {
                    return '<span dir="ltr" style="unicode-bidi:isolate">' +
                        window.katex.renderToString(inner, { throwOnError: false }) + '</span>';
                } catch (_) { return esc(m); }
            });
        }
        return esc(raw.replace(/\$/g, ''));
    }
    /* نرمال‌سازی فارسی برای جست‌وجو: ی/ي، ک/ك، نیم‌فاصله، ارقام، اعراب */
    function normFa(s) {
        return String(s || '')
            .replace(/ي/g, 'ی').replace(/ك/g, 'ک').replace(/ة/g, 'ه')
            .replace(/[\u200c\u200f\u200e]/g, ' ')
            .replace(/[\u064b-\u0652]/g, '')
            .replace(/[۰-۹]/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'.indexOf(d); })
            .replace(/\$/g, ' ').replace(/\\[a-zA-Z]+/g, ' ')
            .replace(/\s+/g, ' ').trim().toLowerCase();
    }
    function userGrade() {
        try {
            var st = (typeof getUserAppState === 'function') ? (getUserAppState() || {}) : {};
            var g = String((st.learning && st.learning.grade) ||
                           (st.profile && st.profile.grade) || '');
            if (GRADES.indexOf(g) >= 0) return g;
            var raw = sessionStorage.getItem('user') || localStorage.getItem('user');
            var u = raw ? JSON.parse(raw) : null;
            g = String((u && u.grade) || '');
            return GRADES.indexOf(g) >= 0 ? g : '8';
        } catch (_) { return '8'; }
    }
    function isGuest() {
        try {
            if (typeof isGuestUser === 'function') return !!isGuestUser();
            var raw = sessionStorage.getItem('user') || localStorage.getItem('user');
            var u = raw ? JSON.parse(raw) : null;
            return !(u && u.id && Number(u.id) > 0);
        } catch (_) { return true; }
    }
    function fetchJson(url, opts) {
        return fetch(url, Object.assign({ credentials: 'same-origin' }, opts || {}))
            .then(function (r) {
                return r.json().catch(function () { return {}; })
                    .then(function (d) { return { ok: r.ok, status: r.status, data: d }; });
            });
    }

    /* ── داده ────────────────────────────────────────────────────── */
    function loadLists() {
        if (state.listsPromise) return state.listsPromise;
        state.listsPromise = Promise.all(GRADES.map(function (g) {
            return fetchJson('/api/solver/proofs/' + g).then(function (r) {
                var list = (r.data && r.data.ok && Array.isArray(r.data.proofs))
                    ? r.data.proofs : [];
                state.lists[g] = list;
                if (list.length) {
                    window.dispatchEvent(new CustomEvent('proofs:indexed',
                        { detail: { proofs: list, grade: g } }));
                }
                return list;
            }).catch(function () { state.lists[g] = []; return []; });
        })).then(function () {
            /* QA راند ۵: اگر همهٔ فهرست‌ها خالی برگشتند (قطعی شبکه)،
               Promise را نگه نداریم تا ورود بعدی دوباره تلاش کند */
            if (!allProofs().length) state.listsPromise = null;
            return state.lists;
        });
        return state.listsPromise;
    }
    function loadDone(force) {
        if (state.donePromise && !force) return state.donePromise;
        if (isGuest()) {
            try { state.done = new Set(JSON.parse(localStorage.getItem('mlProofsDone') || '[]')); }
            catch (_) { state.done = new Set(); }
            state.donePromise = Promise.resolve(state.done);
            return state.donePromise;
        }
        state.donePromise = fetchJson('/api/proofs/done').then(function (r) {
            if (!r.ok) { state.donePromise = null; return state.done; }
            state.done = new Set((r.data && r.data.done) || []);
            return state.done;
        }).catch(function () { state.donePromise = null; return state.done; });
        return state.donePromise;
    }
    function allProofs() {
        return GRADES.reduce(function (acc, g) {
            return acc.concat(state.lists[g] || []);
        }, []);
    }
    function findSummary(id) {
        var all = allProofs();
        for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
        return null;
    }

    /* ── رندر نمودار SVG از مشخصات اعلامی ────────────────────────── */
    function svgEl(tag, attrs) {
        var el = document.createElementNS(SVG_NS, tag);
        Object.keys(attrs || {}).forEach(function (k) {
            if (attrs[k] != null) el.setAttribute(k, String(attrs[k]));
        });
        return el;
    }
    function renderDiagram(host, diagram, highlightIds) {
        if (!host) return;
        var d = diagram || {};
        var hl = new Set(highlightIds || []);
        var pts = {};
        (d.points || []).forEach(function (p) { pts[p.id] = p; });
        /* QA راند ۴: حاشیهٔ امن دور viewBox تا برچسب‌های لبه بریده نشوند */
        var vb = String(d.viewBox || '0 0 420 260').split(/[\s,]+/).map(Number);
        var viewBox = (vb.length === 4 && vb.every(isFinite))
            ? (vb[0] - 20) + ' ' + (vb[1] - 20) + ' ' + (vb[2] + 40) + ' ' + (vb[3] + 40)
            : (d.viewBox || '0 0 420 260');
        var svg = svgEl('svg', {
            'class': 'pp-svg', viewBox: viewBox,
            preserveAspectRatio: 'xMidYMid meet', role: 'img',
            'aria-label': 'شکل هندسی اثبات'
        });
        function cls(base, id) { return base + (hl.has(id) ? ' is-hl' : ''); }
        function label(x, y, text, klass, maxW, maxH) {
            if (!text) return;
            var t = svgEl('text', { x: x, y: y, 'class': klass || '',
                'text-anchor': 'middle', 'dominant-baseline': 'middle' });
            /* QA راند ۴: برچسب داخل جعبه جا شود — قلم به‌اندازهٔ لازم کوچک
               می‌شود و متنِ بلندِ چندکلمه‌ای روی دو خط می‌شکند (نه بیرون جعبه). */
            if (maxW) {
                var str = String(text);
                var base = klass === 'pp-lbl--rect' ? 16 : 15;
                var est = function (s, fs) { return s.length * fs * 0.62; };
                var fs = Math.min(base, (maxW - 12) / Math.max(1, str.length * 0.62));
                if (maxH) fs = Math.min(fs, maxH - 8);
                if (fs < 11 && str.indexOf(' ') > 0) {
                    var words = str.split(/\s+/), mid = Math.ceil(words.length / 2);
                    var lines = [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
                    fs = Math.max(10, Math.min(base,
                        (maxW - 12) / Math.max(1, Math.max(lines[0].length, lines[1].length) * 0.62),
                        maxH ? (maxH - 10) / 2.4 : base));
                    t.style.fontSize = fs + 'px';
                    lines.forEach(function (ln, i) {
                        var ts = svgEl('tspan', { x: x, dy: i === 0 ? (-fs * 0.62) : (fs * 1.25) });
                        ts.textContent = ln;
                        t.appendChild(ts);
                    });
                    svg.appendChild(t);
                    return;
                }
                t.style.fontSize = Math.max(9.5, fs) + 'px';
            }
            t.textContent = text;
            svg.appendChild(t);
        }
        /* چندضلعی‌ها و مستطیل‌ها زیر همه */
        (d.polygons || []).forEach(function (poly) {
            var coords = (poly.points || []).map(function (id) { return pts[id]; })
                .filter(Boolean).map(function (p) { return p.x + ',' + p.y; }).join(' ');
            if (coords) svg.appendChild(svgEl('polygon', {
                points: coords,
                'class': cls('pp-poly' + (poly.fill && poly.fill !== 'soft'
                    ? ' pp-poly--' + poly.fill : ''), poly.id)
            }));
        });
        (d.rects || []).forEach(function (r) {
            svg.appendChild(svgEl('rect', {
                x: r.x, y: r.y, width: r.w, height: r.h, rx: 8,
                'class': cls('pp-rect' + (r.fill && r.fill !== 'soft'
                    ? ' pp-rect--' + r.fill : ''), r.id)
            }));
            label(r.x + r.w / 2, r.y + r.h / 2, r.label, 'pp-lbl--rect', r.w, r.h);
        });
        (d.circles || []).forEach(function (c) {
            svg.appendChild(svgEl('circle', {
                cx: c.cx, cy: c.cy, r: c.r, 'class': cls('pp-circle', c.id)
            }));
        });
        /* زاویه‌ها: قطاع بین دو ضلع (یا نشان قائمه) */
        (d.angles || []).forEach(function (a) {
            var v = pts[a.v], p1 = pts[a.p1], p2 = pts[a.p2];
            if (!v || !p1 || !p2) return;
            var r = a.r || 26;
            function unit(p) {
                var dx = p.x - v.x, dy = p.y - v.y, len = Math.hypot(dx, dy) || 1;
                return { x: dx / len, y: dy / len };
            }
            var u1 = unit(p1), u2 = unit(p2);
            var path;
            if (a.right) {
                var s = Math.min(r, 18);
                path = 'M ' + (v.x + u1.x * s) + ' ' + (v.y + u1.y * s) +
                       ' L ' + (v.x + (u1.x + u2.x) * s) + ' ' + (v.y + (u1.y + u2.y) * s) +
                       ' L ' + (v.x + u2.x * s) + ' ' + (v.y + u2.y * s);
                svg.appendChild(svgEl('path', {
                    d: path, fill: 'none',
                    'class': cls('pp-angle pp-angle--' + (a.color || 'a'), a.id)
                }));
            } else {
                var a1 = Math.atan2(u1.y, u1.x), a2 = Math.atan2(u2.y, u2.x);
                var sweep = a2 - a1;
                while (sweep > Math.PI) sweep -= 2 * Math.PI;
                while (sweep < -Math.PI) sweep += 2 * Math.PI;
                path = 'M ' + v.x + ' ' + v.y +
                       ' L ' + (v.x + u1.x * r) + ' ' + (v.y + u1.y * r) +
                       ' A ' + r + ' ' + r + ' 0 0 ' + (sweep > 0 ? 1 : 0) + ' ' +
                       (v.x + u2.x * r) + ' ' + (v.y + u2.y * r) + ' Z';
                svg.appendChild(svgEl('path', {
                    d: path, 'class': cls('pp-angle pp-angle--' + (a.color || 'a'), a.id)
                }));
                if (a.label) {
                    var mid = a1 + sweep / 2;
                    label(v.x + Math.cos(mid) * (r + 13), v.y + Math.sin(mid) * (r + 13),
                          a.label, 'pp-lbl--angle');
                }
            }
        });
        /* پاره‌خط‌ها + نشان‌های برابری (تیک) و موازی */
        (d.segments || []).forEach(function (seg) {
            var a = pts[seg.from], b = pts[seg.to];
            if (!a || !b) return;
            var kind = seg.kind === 'dashed' ? ' pp-seg--dashed'
                     : seg.kind === 'dotted' ? ' pp-seg--dotted' : '';
            var color = seg.color && seg.color !== 'primary' ? ' pp-seg--' + seg.color : '';
            svg.appendChild(svgEl('line', {
                x1: a.x, y1: a.y, x2: b.x, y2: b.y,
                'class': cls('pp-seg' + kind + color, seg.id)
            }));
            var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
            var dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
            var ux = dx / len, uy = dy / len, px = -uy, py = ux;
            var marks = seg.tick || seg.parallel || 0;
            for (var i = 0; i < marks; i++) {
                var off = (i - (marks - 1) / 2) * 7;
                if (seg.parallel) { /* پیکان کوچک روی خط موازی */
                    var tipx = mx + ux * 7 + ux * off, tipy = my + uy * 7 + uy * off;
                    svg.appendChild(svgEl('path', {
                        d: 'M ' + (mx - ux * 7 + px * 5 + ux * off) + ' ' + (my - uy * 7 + py * 5 + uy * off) +
                           ' L ' + tipx + ' ' + tipy +
                           ' L ' + (mx - ux * 7 - px * 5 + ux * off) + ' ' + (my - uy * 7 - py * 5 + uy * off),
                        fill: 'none', 'class': cls('pp-seg-mark', seg.id)
                    }));
                } else { /* تیک برابری طول */
                    svg.appendChild(svgEl('line', {
                        x1: mx + ux * off - px * 6, y1: my + uy * off - py * 6,
                        x2: mx + ux * off + px * 6, y2: my + uy * off + py * 6,
                        'class': cls('pp-seg-mark', seg.id)
                    }));
                }
            }
            if (seg.label) label(mx + px * 16, my + py * 16, seg.label, 'pp-lbl--seg');
        });
        /* نقطه‌ها و برچسب‌ها روی همه */
        (d.points || []).forEach(function (p) {
            if (p.label) {
                svg.appendChild(svgEl('circle', {
                    cx: p.x, cy: p.y, r: 3.6, 'class': cls('pp-point', p.id)
                }));
                label(p.x + (p.dx || 0), p.y + (p.dy == null ? -14 : p.dy), p.label, '');
            }
        });
        (d.texts || []).forEach(function (t) {
            label(t.x, t.y, t.text, 'pp-lbl--text');
        });
        host.innerHTML = '';
        host.appendChild(svg);
    }

    /* ── فهرست اثبات‌ها ──────────────────────────────────────────── */
    function badgesHtml(p) {
        var h = '<span class="pp-badge pp-badge--grade">پایهٔ ' + GRADE_FA[p.grade] + '</span>' +
            '<span class="pp-badge">فصل ' + faNum(p.chapter) + ': ' + esc(p.chapterTitle) + '</span>' +
            '<span class="pp-badge pp-badge--' + esc(p.difficulty) + '">' +
                (DIFF_FA[p.difficulty] || '') + '</span>';
        if (p.sampad) h += '<span class="pp-badge pp-badge--sampad">سمپاد</span>';
        if (state.done.has(p.id)) h += '<span class="pp-badge pp-badge--done">✓ کامل شد</span>';
        return h;
    }
    function filteredProofs() {
        var f = state.filters;
        var q = normFa(f.q);
        return allProofs().filter(function (p) {
            if (f.grade && f.grade !== 'all' && p.grade !== f.grade) return false;
            if (f.chapter && String(p.chapter) !== f.chapter) return false;
            if (f.diff && p.difficulty !== f.diff) return false;
            if (f.status === 'done' && !state.done.has(p.id)) return false;
            if (f.status === 'todo' && state.done.has(p.id)) return false;
            if (q) {
                var hay = normFa([p.title, p.theoremStatement, p.topic, p.chapterTitle,
                                  (p.keywords || []).join(' ')].join(' '));
                if (q.split(' ').some(function (w) { return hay.indexOf(w) < 0; })) return false;
            }
            return true;
        });
    }
    function renderList(dashboard) {
        var f = state.filters;
        if (!f.grade) f.grade = userGrade();
        var total = allProofs().length;
        var doneCount = allProofs().filter(function (p) { return state.done.has(p.id); }).length;
        var pct = total ? Math.round(doneCount / total * 100) : 0;
        var chapters = {};
        allProofs().forEach(function (p) {
            if (f.grade === 'all' || p.grade === f.grade) {
                chapters[p.chapter] = p.chapterTitle;
            }
        });
        var chapterOpts = '<option value="">همهٔ فصل‌ها</option>' +
            Object.keys(chapters).sort(function (a, b) { return a - b; }).map(function (c) {
                return '<option value="' + c + '"' + (f.chapter === String(c) ? ' selected' : '') +
                    '>فصل ' + faNum(c) + ': ' + esc(chapters[c]) + '</option>';
            }).join('');
        function chip(value, label, group) {
            var active = String(f[group]) === String(value) ? ' is-active' : '';
            return '<button type="button" class="pp-chip' + active + '" data-pp-filter="' +
                group + '" data-pp-value="' + esc(value) + '" aria-pressed="' +
                (active ? 'true' : 'false') + '">' + label + '</button>';
        }
        dashboard.innerHTML =
            '<div class="pp-root">' +
            '<div class="pp-toolbar">' +
              '<div class="pp-toolbar__top">' +
                '<div class="pp-progress-summary">' +
                  '<div class="pp-progress-ring" style="--pp-pct:' + pct + '"><span>' +
                    faNum(pct) + '٪</span></div>' +
                  '<div class="pp-progress-text"><strong>' + faNum(doneCount) + ' از ' +
                    faNum(total) + ' اثبات</strong><br>کامل شده — هر اثبات گام‌به‌گام با دلیل و شکل</div>' +
                '</div>' +
                '<div class="pp-search"><input type="search" id="pp-search" dir="auto" ' +
                  'placeholder="جست‌وجو: فیثاغورس، تالس، مماس، اتحاد…" aria-label="جست‌وجوی اثبات" value="' +
                  esc(f.q) + '"></div>' +
              '</div>' +
              '<div class="pp-filters"><span class="pp-filters__label">پایه:</span>' +
                chip('all', 'همه', 'grade') + chip('7', 'هفتم', 'grade') +
                chip('8', 'هشتم', 'grade') + chip('9', 'نهم', 'grade') +
                '<select class="pp-select" id="pp-chapter" aria-label="فصل">' + chapterOpts + '</select>' +
              '</div>' +
              '<div class="pp-filters"><span class="pp-filters__label">سطح:</span>' +
                chip('', 'همه', 'diff') + chip('easy', 'ساده', 'diff') +
                chip('medium', 'متوسط', 'diff') + chip('hard', 'سخت', 'diff') +
                '<span class="pp-filters__label">وضعیت:</span>' +
                chip('', 'همه', 'status') + chip('todo', 'انجام‌نشده', 'status') +
                chip('done', 'کامل‌شده', 'status') +
              '</div>' +
            '</div>' +
            '<div id="pp-results"></div></div>';
        renderResults(dashboard);
        var search = dashboard.querySelector('#pp-search');
        search.addEventListener('input', function () {
            state.filters.q = search.value;
            renderResults(dashboard);
        });
        dashboard.querySelector('#pp-chapter').addEventListener('change', function (e) {
            state.filters.chapter = e.target.value;
            renderResults(dashboard);
        });
        dashboard.querySelectorAll('[data-pp-filter]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                state.filters[btn.dataset.ppFilter] = btn.dataset.ppValue;
                if (btn.dataset.ppFilter === 'grade') state.filters.chapter = '';
                renderList(dashboard);
                var s = dashboard.querySelector('#pp-search');
                if (s && state.filters.q) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
            });
        });
    }
    function renderResults(dashboard) {
        var host = dashboard.querySelector('#pp-results');
        if (!host) return;
        var list = filteredProofs();
        if (!list.length) {
            host.innerHTML = '<div class="pp-empty">اثباتی با این فیلترها پیدا نشد.<br>' +
                'جست‌وجو یا فیلترها را تغییر بده.</div>';
            return;
        }
        var groups = {};
        list.forEach(function (p) {
            var key = p.grade + ':' + p.chapter;
            (groups[key] = groups[key] || []).push(p);
        });
        host.innerHTML = Object.keys(groups).sort().map(function (key) {
            var items = groups[key];
            var first = items[0];
            return '<h3 class="pp-group-title">پایهٔ ' + GRADE_FA[first.grade] +
                ' — فصل ' + faNum(first.chapter) + ': ' + esc(first.chapterTitle) +
                ' <small>(' + faNum(items.length) + ' اثبات)</small></h3>' +
                '<div class="pp-grid">' + items.map(function (p) {
                    return '<button type="button" class="pp-card' +
                        (state.done.has(p.id) ? ' is-done' : '') + '" data-pp-open="' +
                        esc(p.id) + '" data-pp-grade="' + esc(p.grade) + '">' +
                        '<span class="pp-card__badges">' + badgesHtml(p) + '</span>' +
                        '<span class="pp-card__title">' + math(p.title) + '</span>' +
                        '<span class="pp-card__thm">' + math(p.theoremStatement) + '</span>' +
                        '<span class="pp-card__meta"><span>' + faNum(p.stepsCount) +
                        ' گام · ' + faNum(p.verificationQuizCount) + ' سؤال بررسی</span>' +
                        '<span class="pp-card__go">شروع اثبات ←</span></span></button>';
                }).join('') + '</div>';
        }).join('');
        host.querySelectorAll('[data-pp-open]').forEach(function (card) {
            card.addEventListener('click', function () {
                openProof(card.dataset.ppOpen, card.dataset.ppGrade);
            });
        });
    }

    /* ── صحنهٔ پلیر ──────────────────────────────────────────────── */
    function els() {
        return {
            dashboard: document.getElementById('proofs-dashboard'),
            container: document.getElementById('proofs-module-container'),
            backBtn: document.getElementById('proofs-back')
        };
    }
    function showList() {
        var e = els();
        state.epoch++;
        state.session = null;
        if (e.container) { e.container.style.display = 'none'; e.container.innerHTML = ''; }
        if (e.dashboard) e.dashboard.style.display = 'block';
        if (e.backBtn) e.backBtn.style.display = 'none';
        if (e.dashboard) {
            e.dashboard.innerHTML = '<div class="pp-root"><div class="pp-loading">در حال بارگذاری اثبات‌ها…</div></div>';
            Promise.all([loadLists(), loadDone()]).then(function () {
                if (!state.session && e.dashboard.style.display !== 'none') renderList(e.dashboard);
            });
        }
    }
    function openProof(id, grade) {
        var e = els();
        if (!e.container) return Promise.resolve(false);
        var epoch = ++state.epoch;
        if (e.dashboard) e.dashboard.style.display = 'none';
        e.container.style.display = 'block';
        if (e.backBtn) e.backBtn.style.display = 'inline-flex';
        e.container.innerHTML = '<div class="pp-root"><div class="pp-loading">در حال بارگذاری اثبات…</div></div>';
        return loadLists().then(function () {
            var summary = findSummary(id);
            /* پایهٔ واقعی اثبات از کاتالوگ می‌آید؛ grade ورودی ممکن است
               از لینک قدیمی/جست‌وجو اشتباه باشد و نباید ۴۰۴ بسازد */
            var g = summary ? summary.grade
                  : (grade && GRADES.indexOf(String(grade)) >= 0 ? String(grade)
                     : userGrade());
            return fetchJson('/api/solver/proof/' + g + '/' + encodeURIComponent(id))
                .then(function (r) {
                    if (epoch !== state.epoch) return false;
                    if (!r.data || !r.data.ok || !r.data.proof) {
                        e.container.innerHTML = '<div class="pp-root"><div class="pp-error">' +
                            esc((r.data && r.data.error) || 'این اثبات پیدا نشد.') +
                            '<br><button type="button" class="pp-btn" id="pp-err-back">بازگشت به فهرست</button></div></div>';
                        var b = e.container.querySelector('#pp-err-back');
                        if (b) b.addEventListener('click', showList);
                        return false;
                    }
                    startSession(r.data.proof);
                    return true;
                });
        }).catch(function () {
            if (epoch === state.epoch) {
                e.container.innerHTML = '<div class="pp-root"><div class="pp-error">ارتباط با سرور برقرار نشد؛ دوباره تلاش کن.</div></div>';
            }
            return false;
        });
    }
    function startSession(proof) {
        state.session = {
            proof: proof, mode: 'learn',
            revealed: 1,               /* گام‌های آشکارشده در حالت یادگیری */
            checkpointDone: {},        /* quizIndex -> true */
            checkpointPending: null,   /* quizIndex در انتظار پاسخ */
            finished: false, awarded: null, mistakes: 0,
            challenge: null,           /* {chain, choices, step, total, locked, feedback} */
            quizIdx: 0, quizScore: 0, quizAnswered: {}
        };
        renderStage();
        var e = els();
        if (e.container && e.container.scrollIntoView) {
            e.container.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }
    function renderStage() {
        var s = state.session, e = els();
        if (!s || !e.container) return;
        var p = s.proof;
        e.container.innerHTML =
            '<div class="pp-root pp-stage">' +
            '<div class="pp-stage__top"><div>' +
              '<div class="pp-card__badges">' + badgesHtml(p) + '</div>' +
              '<h2 class="pp-stage__title">' + math(p.title) + '</h2>' +
            '</div>' +
            '<button type="button" class="pp-btn" id="pp-back">→ بازگشت به فهرست</button></div>' +
            '<div class="pp-modes" role="tablist" aria-label="حالت‌های اثبات">' +
              modeBtn('learn', 'یادگیری گام‌به‌گام') +
              modeBtn('challenge', 'چالش: گام بعدی را انتخاب کن') +
              modeBtn('quiz', 'آزمونک فهم') +
            '</div>' +
            '<div class="pp-split">' +
              '<aside class="pp-figure">' +
                '<div class="pp-figure__cap"><span>شکل اثبات</span>' +
                '<span id="pp-figure-step"></span></div>' +
                '<div id="pp-diagram"></div>' +
                '<div class="pp-given-goal">' +
                  '<div class="pp-gg pp-gg--given"><strong>فرض</strong>' + math(p.given) + '</div>' +
                  '<div class="pp-gg pp-gg--goal"><strong>حکم</strong>' + math(p.goal) + '</div>' +
                '</div>' +
              '</aside>' +
              '<div class="pp-panel" id="pp-panel"></div>' +
            '</div></div>';
        function modeBtn(mode, label) {
            return '<button type="button" role="tab" class="pp-mode' +
                (s.mode === mode ? ' is-active' : '') + '" data-pp-mode="' + mode +
                '" aria-selected="' + (s.mode === mode) + '">' + label + '</button>';
        }
        e.container.querySelector('#pp-back').addEventListener('click', showList);
        e.container.querySelectorAll('[data-pp-mode]').forEach(function (btn) {
            btn.addEventListener('click', function () { setMode(btn.dataset.ppMode); });
        });
        paintPanel();
    }
    function setMode(mode) {
        var s = state.session;
        if (!s || s.mode === mode) return;
        s.mode = mode;
        if (mode === 'challenge' && !s.challenge) startChallenge();
        renderStage();
    }
    function syncFigure(highlightIds, stepLabel) {
        var s = state.session, e = els();
        var host = e.container && e.container.querySelector('#pp-diagram');
        if (host) renderDiagram(host, s.proof.diagram, highlightIds || []);
        var cap = e.container && e.container.querySelector('#pp-figure-step');
        if (cap) cap.textContent = stepLabel || '';
    }
    function stepsHtml(steps, currentIdx) {
        return '<ol class="pp-steps">' + steps.map(function (st, i) {
            var cls = i === currentIdx ? ' is-current' : (i < currentIdx ? ' is-done' : '');
            return '<li class="pp-step' + cls + '">' +
                '<div class="pp-step__head"><span class="pp-step__num">' + faNum(i + 1) + '</span>' +
                (st.reasonTag ? '<span class="pp-reason-tag">' + esc(st.reasonTag) + '</span>' : '') +
                '</div>' +
                '<div class="pp-step__stmt">' + math(st.statement) + '</div>' +
                (st.reason ? '<div class="pp-step__why"><strong>دلیل:</strong> ' +
                    math(st.reason) + '</div>' : '') +
                '</li>';
        }).join('') + '</ol>';
    }
    function progressHtml(done, total, label) {
        var pct = total ? Math.round(done / total * 100) : 0;
        return '<div><div class="pp-progressbar" role="progressbar" aria-valuenow="' + pct +
            '" aria-valuemin="0" aria-valuemax="100"><span style="width:' + pct + '%"></span></div>' +
            '<div class="pp-stepcount">' + label + ' — ' + faNum(pct) + '٪</div></div>';
    }
    function paintPanel() {
        var s = state.session;
        if (!s) return;
        if (s.mode === 'learn') paintLearn();
        else if (s.mode === 'challenge') paintChallenge();
        else paintQuiz();
    }

    /* ── حالت یادگیری ────────────────────────────────────────────── */
    function pendingCheckpoint() {
        var s = state.session, p = s.proof;
        var cps = p.checkpoints || [];
        for (var i = 0; i < cps.length; i++) {
            var cp = cps[i];
            if (cp.afterStep === s.revealed - 1 && !s.checkpointDone[cp.quizIndex] &&
                !(cp.afterStep === p.steps.length - 1 && s.finished)) {
                return cp;
            }
        }
        return null;
    }
    function paintLearn() {
        var s = state.session, p = s.proof, e = els();
        var panel = e.container.querySelector('#pp-panel');
        var total = p.steps.length;
        var shown = p.steps.slice(0, s.revealed);
        var current = shown[shown.length - 1];
        syncFigure(current ? current.highlightIds : [],
                   'گام ' + faNum(s.revealed) + ' از ' + faNum(total));
        var cp = s.finished ? null : pendingCheckpoint();
        var atEnd = s.revealed >= total;
        var html = progressHtml(s.revealed, total,
                                'گام ' + faNum(s.revealed) + ' از ' + faNum(total)) +
            stepsHtml(shown, s.revealed - 1);
        if (cp) {
            html += checkpointHtml(p.verificationQuiz[cp.quizIndex], cp.quizIndex);
        } else if (s.finished) {
            html += qedHtml();
        } else {
            html += '<div class="pp-controls">' +
                '<button type="button" class="pp-btn" id="pp-prev"' +
                    (s.revealed <= 1 ? ' disabled' : '') + '>→ گام قبل</button>' +
                '<span class="pp-controls__hint">کلید ← یا سوایپ: گام بعد</span>' +
                '<button type="button" class="pp-btn pp-btn--primary" id="pp-next">' +
                    (atEnd ? 'پایان اثبات ∎' : 'گام بعد ←') + '</button></div>';
        }
        panel.innerHTML = html;
        bindCheckpoint(panel);
        bindQed(panel);
        var prev = panel.querySelector('#pp-prev');
        var next = panel.querySelector('#pp-next');
        if (prev) prev.addEventListener('click', function () { learnMove(-1); });
        if (next) next.addEventListener('click', function () { learnMove(1); });
        scrollCurrentIntoView(panel);
    }
    function learnMove(dir) {
        var s = state.session;
        if (!s || s.mode !== 'learn' || s.finished) return;
        if (dir > 0) {
            if (pendingCheckpoint()) return;      /* اول به بررسی فهم پاسخ بده */
            if (s.revealed >= s.proof.steps.length) { finishProof(); return; }
            s.revealed++;
        } else {
            s.revealed = Math.max(1, s.revealed - 1);
        }
        paintLearn();
    }
    function checkpointHtml(q, quizIndex) {
        if (!q) return '';
        return '<div class="pp-checkpoint" data-pp-checkpoint="' + quizIndex + '">' +
            '<span class="pp-checkpoint__tag">بررسی فهم' +
            (q.kind ? ' — ' + esc(q.kind) : '') + '</span>' +
            '<div class="pp-ask">' + math(q.question) + '</div>' +
            '<div class="pp-choices">' + q.options.map(function (opt, i) {
                return '<button type="button" class="pp-choice" data-pp-cp-opt="' + i + '">' +
                    math(opt) + '</button>';
            }).join('') + '</div>' +
            '<div class="pp-cp-feedback"></div></div>';
    }
    function bindCheckpoint(panel) {
        var box = panel.querySelector('[data-pp-checkpoint]');
        if (!box) return;
        var s = state.session;
        var quizIndex = Number(box.dataset.ppCheckpoint);
        var q = s.proof.verificationQuiz[quizIndex];
        box.querySelectorAll('[data-pp-cp-opt]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                var i = Number(btn.dataset.ppCpOpt);
                var fb = box.querySelector('.pp-cp-feedback');
                if (i === q.correctIndex) {
                    btn.classList.add('is-right');
                    box.querySelectorAll('[data-pp-cp-opt]').forEach(function (b) { b.disabled = true; });
                    fb.innerHTML = '<div class="pp-feedback pp-feedback--ok">درست است. ' +
                        math(q.explain) + '</div>' +
                        '<div class="pp-controls" style="margin-top:10px">' +
                        '<span></span><button type="button" class="pp-btn pp-btn--primary" ' +
                        'id="pp-cp-continue">' +
                        (s.revealed >= s.proof.steps.length ? 'پایان اثبات ∎' : 'ادامهٔ اثبات ←') +
                        '</button></div>';
                    s.checkpointDone[quizIndex] = true;
                    fb.querySelector('#pp-cp-continue').addEventListener('click', function () {
                        if (s.revealed >= s.proof.steps.length) finishProof();
                        else { s.revealed++; paintLearn(); }
                    });
                } else {
                    btn.classList.add('is-wrong');
                    btn.disabled = true;
                    s.mistakes++;
                    fb.innerHTML = '<div class="pp-feedback pp-feedback--hint">' +
                        'این گزینه درست نیست؛ یک بار دیگر به گام‌های بالا نگاه کن و گزینهٔ دیگری را انتخاب کن.</div>';
                }
            });
        });
    }

    /* ── پایان و XP ──────────────────────────────────────────────── */
    function finishProof() {
        var s = state.session;
        if (!s || s.finished) return;
        s.finished = true;
        s.revealed = s.proof.steps.length;
        paintPanel();
        recordCompletion(s.proof.id).then(function (res) {
            if (state.session !== s) return;
            s.awarded = res && res.awarded ? res.awarded : 0;
            paintPanel();
        });
    }
    function recordCompletion(proofId) {
        state.done.add(proofId);
        if (isGuest()) {
            try {
                var arr = JSON.parse(localStorage.getItem('mlProofsDone') || '[]');
                if (arr.indexOf(proofId) < 0) arr.push(proofId);
                localStorage.setItem('mlProofsDone', JSON.stringify(arr));
            } catch (_) { /* noop */ }
            return Promise.resolve({ awarded: 0, guest: true });
        }
        return fetchJson('/api/proofs/complete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ proof_id: proofId })
        }).then(function (r) {
            if (typeof refreshUserUI === 'function') { try { refreshUserUI(); } catch (_) {} }
            return r.data || {};
        }).catch(function () { return {}; });
    }
    function qedHtml() {
        var s = state.session;
        var confetti = '';
        var colors = ['var(--ds-brand)', 'var(--ds-sky)', 'var(--ds-amber)', 'var(--ds-violet)'];
        for (var i = 0; i < 28; i++) {
            confetti += '<i style="left:' + (i * 37 % 100) + '%;background:' +
                colors[i % colors.length] + ';animation-delay:' + (i % 9) * 0.12 + 's"></i>';
        }
        var xpText = s.awarded == null ? 'در حال ثبت پیشرفت…'
            : s.awarded > 0 ? '+' + faNum(s.awarded) + ' امتیاز XP گرفتی'
            : isGuest() ? 'پیشرفتت روی همین دستگاه ذخیره شد'
            : 'این اثبات قبلاً کامل شده بود؛ آفرین برای مرور دوباره';
        return '<div class="pp-qed"><div class="pp-confetti" aria-hidden="true">' + confetti + '</div>' +
            '<div class="pp-qed__mark" aria-hidden="true">∎</div>' +
            '<h3>اثبات کامل شد</h3>' +
            '<p>همهٔ گام‌ها با دلیل کنار هم چیده شدند و به حکم رسیدیم. ' + esc(xpText) + '.</p>' +
            '<div class="pp-qed__actions">' +
            '<button type="button" class="pp-btn pp-btn--primary" id="pp-qed-list">اثبات بعدی ←</button>' +
            '<button type="button" class="pp-btn" id="pp-qed-challenge">حالا در حالت چالش امتحان کن</button>' +
            '<button type="button" class="pp-btn pp-btn--ghost" id="pp-qed-again">از اول مرور کن</button>' +
            '</div></div>';
    }
    function bindQed(panel) {
        var list = panel.querySelector('#pp-qed-list');
        if (!list) return;
        list.addEventListener('click', showList);
        panel.querySelector('#pp-qed-challenge').addEventListener('click', function () {
            setMode('challenge');
        });
        panel.querySelector('#pp-qed-again').addEventListener('click', function () {
            var s = state.session;
            s.finished = false; s.revealed = 1; s.checkpointDone = {}; s.awarded = null;
            if (s.mode !== 'learn') s.mode = 'learn';
            renderStage();
        });
    }
    function scrollCurrentIntoView(panel) {
        var cur = panel.querySelector('.pp-step.is-current');
        if (cur && window.innerWidth <= 860) {
            cur.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }

    /* ── حالت چالش ───────────────────────────────────────────────── */
    function startChallenge() {
        var s = state.session, p = s.proof;
        s.challenge = { loading: true, chain: [], choices: [], step: 0,
                        total: p.steps.length, locked: false, feedback: '', finished: false };
        fetchJson('/api/solver/proof/start', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ grade: p.grade, proof_id: p.id })
        }).then(function (r) {
            if (state.session !== s) return;
            var d = r.data || {};
            if (!d.ok) {
                s.challenge = { error: d.error || 'شروع چالش ممکن نشد.' };
            } else {
                s.challenge = {
                    chain: [{ statement: d.currentStatement, reason: d.currentReason,
                              reasonTag: d.reasonTag, highlightIds: d.highlightIds }],
                    choices: d.choices || [], step: d.currentStep || 0,
                    total: d.totalSteps || p.steps.length,
                    locked: false, feedback: '', finished: !!d.finished, hintsUsed: 0
                };
            }
            if (s.mode === 'challenge') paintChallenge();
        }).catch(function () {
            if (state.session === s) {
                s.challenge = { error: 'ارتباط با سرور برقرار نشد.' };
                if (s.mode === 'challenge') paintChallenge();
            }
        });
    }
    function paintChallenge() {
        var s = state.session, p = s.proof, e = els();
        var panel = e.container.querySelector('#pp-panel');
        var ch = s.challenge;
        if (!ch || ch.loading) {
            panel.innerHTML = '<div class="pp-loading">در حال شروع چالش…</div>';
            syncFigure(p.steps[0] ? p.steps[0].highlightIds : [], '');
            return;
        }
        if (ch.error) {
            panel.innerHTML = '<div class="pp-error">' + esc(ch.error) + '</div>';
            return;
        }
        var last = ch.chain[ch.chain.length - 1];
        syncFigure(last ? last.highlightIds : [],
                   'گام ' + faNum(ch.chain.length) + ' از ' + faNum(ch.total));
        var html = progressHtml(ch.chain.length, ch.total,
                                'گام ' + faNum(ch.chain.length) + ' از ' + faNum(ch.total)) +
            stepsHtml(ch.chain, ch.chain.length - 1);
        if (ch.finished) {
            html += qedHtml();
        } else {
            html += '<div class="pp-ask">گام بعدی اثبات کدام است؟</div>' +
                '<div class="pp-choices">' + ch.choices.map(function (c, i) {
                    return '<button type="button" class="pp-choice" data-pp-choice="' + i + '"' +
                        (ch.locked ? ' disabled' : '') + '>' + math(c.text) + '</button>';
                }).join('') + '</div>';
        }
        if (ch.feedback) html += ch.feedback;
        panel.innerHTML = html;
        bindQed(panel);
        panel.querySelectorAll('[data-pp-choice]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                submitChoice(ch.choices[Number(btn.dataset.ppChoice)].text, btn);
            });
        });
        scrollCurrentIntoView(panel);
    }
    function submitChoice(text, btn) {
        var s = state.session, p = s.proof, ch = s.challenge;
        if (!ch || ch.locked || ch.finished) return;
        ch.locked = true;
        fetchJson('/api/solver/proof/step', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ grade: p.grade, proof_id: p.id,
                                   step_index: ch.step + 1, statement: text })
        }).then(function (r) {
            if (state.session !== s) return;
            var d = r.data || {};
            ch.locked = false;
            if (!d.ok) {
                ch.feedback = '<div class="pp-feedback pp-feedback--err">' +
                    esc(d.error || 'خطایی رخ داد؛ دوباره تلاش کن.') + '</div>';
                paintChallenge();
                return;
            }
            if (!d.correct) {
                s.mistakes++;
                if (btn) { btn.classList.add('is-wrong'); btn.disabled = true; }
                ch.feedback = '<div class="pp-feedback pp-feedback--hint"><strong>راهنما:</strong> ' +
                    math(d.hint || '') + '</div>';
                var panel = els().container.querySelector('#pp-panel');
                var old = panel.querySelector('.pp-feedback');
                if (old) old.outerHTML = ch.feedback;
                else panel.insertAdjacentHTML('beforeend', ch.feedback);
                return;
            }
            ch.chain.push({ statement: d.currentStatement, reason: d.reason,
                            reasonTag: d.reasonTag, highlightIds: d.highlightIds });
            ch.step = d.currentStep;
            ch.choices = d.choices || [];
            ch.feedback = '';
            if (d.finished) {
                ch.finished = true;
                s.finished = true;
                state.done.add(p.id);
                s.awarded = d.completion && d.completion.awarded ? d.completion.awarded : 0;
                if (isGuest()) recordCompletion(p.id);
                if (typeof refreshUserUI === 'function') { try { refreshUserUI(); } catch (_) {} }
            }
            paintChallenge();
        }).catch(function () {
            if (state.session !== s) return;
            ch.locked = false;
            ch.feedback = '<div class="pp-feedback pp-feedback--err">ارتباط با سرور برقرار نشد.</div>';
            paintChallenge();
        });
    }

    /* ── حالت آزمونک ─────────────────────────────────────────────── */
    function paintQuiz() {
        var s = state.session, p = s.proof, e = els();
        var panel = e.container.querySelector('#pp-panel');
        var quiz = p.verificationQuiz || [];
        syncFigure([], 'آزمونک فهم');
        if (!quiz.length) {
            panel.innerHTML = '<div class="pp-empty">برای این اثبات سؤال بررسی ثبت نشده است.</div>';
            return;
        }
        if (s.quizIdx >= quiz.length) {
            panel.innerHTML = progressHtml(quiz.length, quiz.length, 'آزمونک تمام شد') +
                '<div class="pp-qed"><div class="pp-qed__mark" aria-hidden="true">✓</div>' +
                '<h3>' + faNum(s.quizScore) + ' از ' + faNum(quiz.length) + ' پاسخ درست</h3>' +
                '<p>' + (s.quizScore === quiz.length
                    ? 'مفهوم قضیه را کامل گرفته‌ای.'
                    : 'توضیح پاسخ‌ها را یک بار دیگر بخوان و دوباره امتحان کن.') + '</p>' +
                '<div class="pp-qed__actions">' +
                '<button type="button" class="pp-btn pp-btn--primary" id="pp-quiz-again">دوباره</button>' +
                '<button type="button" class="pp-btn" id="pp-quiz-learn">برگرد به اثبات</button>' +
                '</div></div>';
            panel.querySelector('#pp-quiz-again').addEventListener('click', function () {
                s.quizIdx = 0; s.quizScore = 0; s.quizAnswered = {}; paintQuiz();
            });
            panel.querySelector('#pp-quiz-learn').addEventListener('click', function () {
                setMode('learn');
            });
            return;
        }
        var q = quiz[s.quizIdx];
        var answered = s.quizAnswered[s.quizIdx];
        panel.innerHTML =
            progressHtml(s.quizIdx, quiz.length,
                         'سؤال ' + faNum(s.quizIdx + 1) + ' از ' + faNum(quiz.length)) +
            '<div class="pp-checkpoint"><span class="pp-checkpoint__tag">' +
            esc(q.kind || 'بررسی فهم') + '</span>' +
            '<div class="pp-ask">' + math(q.question) + '</div>' +
            '<div class="pp-choices">' + q.options.map(function (opt, i) {
                var cls = '';
                if (answered != null) {
                    if (i === q.correctIndex) cls = ' is-right';
                    else if (i === answered) cls = ' is-wrong';
                }
                return '<button type="button" class="pp-choice' + cls + '" data-pp-quiz-opt="' + i + '"' +
                    (answered != null ? ' disabled' : '') + '>' + math(opt) + '</button>';
            }).join('') + '</div>' +
            (answered != null
                ? '<div class="pp-feedback ' + (answered === q.correctIndex
                    ? 'pp-feedback--ok' : 'pp-feedback--hint') + '">' +
                  (answered === q.correctIndex ? 'درست است. ' : 'پاسخ درست مشخص شده است. ') +
                  math(q.explain) + '</div>' +
                  '<div class="pp-controls"><span></span>' +
                  '<button type="button" class="pp-btn pp-btn--primary" id="pp-quiz-next">' +
                  (s.quizIdx + 1 >= quiz.length ? 'دیدن نتیجه' : 'سؤال بعد ←') + '</button></div>'
                : '') +
            '</div>';
        panel.querySelectorAll('[data-pp-quiz-opt]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                var i = Number(btn.dataset.ppQuizOpt);
                s.quizAnswered[s.quizIdx] = i;
                if (i === q.correctIndex) s.quizScore++;
                paintQuiz();
            });
        });
        var next = panel.querySelector('#pp-quiz-next');
        if (next) next.addEventListener('click', function () { s.quizIdx++; paintQuiz(); });
    }

    /* ── صفحه‌کلید و لمس ─────────────────────────────────────────── */
    document.addEventListener('keydown', function (ev) {
        var s = state.session;
        if (!s || s.mode !== 'learn') return;
        var e = els();
        if (!e.container || e.container.style.display === 'none') return;
        var tag = (ev.target && ev.target.tagName) || '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (ev.key === 'ArrowLeft') { ev.preventDefault(); learnMove(1); }
        else if (ev.key === 'ArrowRight') { ev.preventDefault(); learnMove(-1); }
        else if ((ev.key === ' ' || ev.key === 'Enter') && tag !== 'BUTTON') {
            ev.preventDefault(); learnMove(1);
        }
    });
    var touchX = null;
    document.addEventListener('touchstart', function (ev) {
        touchX = ev.changedTouches && ev.changedTouches[0]
            ? ev.changedTouches[0].clientX : null;
    }, { passive: true });
    document.addEventListener('touchend', function (ev) {
        var s = state.session;
        if (!s || s.mode !== 'learn' || touchX == null) return;
        var e = els();
        if (!e.container || e.container.style.display === 'none' ||
            !e.container.contains(ev.target)) return;
        var dx = ev.changedTouches[0].clientX - touchX;
        touchX = null;
        if (dx < -55) learnMove(1);
        else if (dx > 55) learnMove(-1);
    }, { passive: true });

    /* ── ورود و سازگاری با قراردادهای قدیمی ──────────────────────── */
    function consumePending() {
        var pending = null;
        try {
            var raw = sessionStorage.getItem('pending_proof_studio');
            if (raw) { pending = JSON.parse(raw); sessionStorage.removeItem('pending_proof_studio'); }
        } catch (_) { /* noop */ }
        if (pending && pending.id) { openProof(pending.id, pending.grade); return true; }
        if (window.__pendingProofModule) {
            var id = window.__pendingProofModule;
            var grade = window.__pendingProofGrade;
            window.__pendingProofModule = null;
            window.__pendingProofGrade = null;
            window.__pendingExploreId = null;
            return openLegacy(id, grade);
        }
        return false;
    }
    function openLegacy(id, grade) {
        var target = LEGACY_MAP[id] || id;
        return loadLists().then(function () {
            if (findSummary(target)) { openProof(target, grade); return true; }
            showList();
            return false;
        });
    }
    function initProofsInteractions() {
        var e = els();
        if (!e.dashboard || !e.container) return;
        if (e.backBtn && !e.backBtn.dataset.ppBound) {
            e.backBtn.dataset.ppBound = '1';
            e.backBtn.addEventListener('click', showList);
        }
        if (!consumePending()) showList();
    }
    window.initProofsInteractions = initProofsInteractions;
    window.openProofModule = function (moduleId) {
        openLegacy(String(moduleId || '').trim());
        return true;
    };
    window.ProofsPlayer = { mount: initProofsInteractions, open: openProof, list: showList };
    window.ProofsStudio = { mount: initProofsInteractions, openProof: openProof };
    /* ماژول کشف قدیمی دیگر روی داشبورد سوار نمی‌شود */
    window.mountProofsDiscovery = function () { /* replaced by proof_player (R4) */ };
    /* QA راند ۵: ورود مستقیم/رفرش روی /proofs — قالب صفحه قبل از لود
       باندل تنبل سوار می‌شود و initProofsInteractions آن لحظه هنوز وجود
       ندارد، پس داشبورد خالی می‌ماند. اگر همین حالا روی صفحهٔ اثبات‌ها
       هستیم و داشبورد رندر نشده، خودمان را راه بیندازیم. */
    (function selfInitIfDirectEntry() {
        var e = els();
        var onProofsPage = document.body &&
            document.body.dataset.activePage === 'proofs';
        if (onProofsPage && e.dashboard && e.container &&
                !e.dashboard.querySelector('.pp-root') &&
                !e.container.querySelector('.pp-root')) {
            initProofsInteractions();
        }
    })();
})();
