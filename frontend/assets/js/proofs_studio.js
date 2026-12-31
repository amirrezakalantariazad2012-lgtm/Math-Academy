/**
 * Proofs Studio (استودیوی اثبات‌ها) — Milestone M3
 * ==========================================================
 * - Filterable Theorem Explorer inside #proofs-studio-root
 * - Theme-aware SVG Diagram Renderer with highlightIds (.ps-hl)
 * - 3 Interactive Pedagogical Modes on every theorem:
 *     1. discovery (🔍 کشف شهودی و نمایش زنده)
 *     2. builder   (🧩 اثبات‌ساز گام‌به‌گام)
 *     3. quiz      (✅ آزمونک درک قضیه و مثال نقض)
 * - Cross-grade open support & sessionStorage pending_proof_studio auto-consume
 */
(function () {
    'use strict';

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
    const DIFF_LABELS = { easy: 'ساده', medium: 'متوسط', hard: 'سخت' };
    const GRADES = ['7', '8', '9'];

    const _listCache = {};
    const _detailCache = {};
    let _doneSet = new Set();
    let _doneLoaded = false;
    let _autoplayTimer = null;
    let _openEpoch = 0;
    let _lastOpenSig = '';
    let _lastOpenAt = 0;

    function faNum(v) {
        return String(v == null ? '' : v).replace(/[0-9]/g, (d) => FA_DIGITS[+d]);
    }

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function formatMath(text) {
        const raw = String(text == null ? '' : text);
        if (!raw) return '';
        if (window.QuizMath && typeof window.QuizMath.formatText === 'function') {
            try { return window.QuizMath.formatText(raw); } catch (_) { /* fallback */ }
        }
        // Fallback مستقیم با KaTeX برای جلوگیری از نمایش کد خام LaTeX
        if (window.katex && typeof window.katex.renderToString === 'function') {
            return raw.replace(/(\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\\([\s\S]*?\\\))/g, (m) => {
                const isDisplay = m.startsWith('$$');
                const inner = isDisplay ? m.slice(2, -2) : (m.startsWith('$') ? m.slice(1, -1) : m.slice(2, -2));
                try {
                    return `<span class="quiz-math-span" dir="ltr" style="unicode-bidi:isolate">${window.katex.renderToString(inner.trim(), { throwOnError: false, displayMode: isDisplay, strict: false, output: 'html' })}</span>`;
                } catch (_) {
                    return esc(m);
                }
            }).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
        }
        return esc(raw);
    }

    function normalizeGrade(g) {
        const s = String(g == null ? '' : g).trim();
        if (s === '7' || s.includes('۷') || s.includes('هفتم')) return '7';
        if (s === '8' || s.includes('۸') || s.includes('هشتم')) return '8';
        if (s === '9' || s.includes('۹') || s.includes('نهم')) return '9';
        return null;
    }

    function activeUserGrade() {
        try {
            const st = (typeof getUserAppState === 'function') ? (getUserAppState() || {}) : {};
            const g = normalizeGrade((st.learning && st.learning.grade) || (st.profile && st.profile.grade));
            if (g) return g;
            const raw = sessionStorage.getItem('user') || localStorage.getItem('user');
            const u = raw ? JSON.parse(raw) : null;
            return normalizeGrade(u && u.grade) || '8';
        } catch (_) {
            return '8';
        }
    }

    function isSampadUser() {
        try {
            const u = (typeof getCurrentUser === 'function')
                ? getCurrentUser()
                : JSON.parse(sessionStorage.getItem('user') || localStorage.getItem('user') || 'null');
            if (!u) return false;
            return u.is_sampad === true || u.is_sampad === 1 || String(u.is_sampad) === 'true'
                || u.role === 'admin' || u.username === 'admin';
        } catch (_) {
            return false;
        }
    }

    function isGuest() {
        try {
            if (typeof isGuestUser === 'function') return !!isGuestUser();
            const raw = sessionStorage.getItem('user') || localStorage.getItem('user');
            const u = raw ? JSON.parse(raw) : null;
            return !(u && u.id && Number(u.id) > 0);
        } catch (_) {
            return true;
        }
    }

    function clearAutoplay() {
        if (_autoplayTimer) {
            clearInterval(_autoplayTimer);
            _autoplayTimer = null;
        }
    }

    async function loadDoneSet(force) {
        if (_doneLoaded && !force) return _doneSet;
        if (isGuest() || typeof fetch !== 'function') {
            try {
                _doneSet = new Set(JSON.parse(localStorage.getItem('mlProofsDone') || '[]'));
            } catch (_) {
                _doneSet = new Set();
            }
            _doneLoaded = true;
            return _doneSet;
        }
        try {
            const r = await fetch('/api/proofs/done', { credentials: 'same-origin' });
            if (r.ok) {
                const d = await r.json();
                _doneSet = new Set(Array.isArray(d && d.done) ? d.done : []);
            }
        } catch (_) { /* ignore */ }
        _doneLoaded = true;
        return _doneSet;
    }

    window.addEventListener('mathlab:proof-done', (ev) => {
        const pid = ev && ev.detail && ev.detail.proofId;
        if (pid) {
            _doneSet.add(pid);
        }
    });

    async function markProofCompleted(proofId) {
        if (!proofId) return;
        _doneSet.add(proofId);
        if (isGuest()) {
            try {
                const arr = JSON.parse(localStorage.getItem('mlProofsDone') || '[]');
                if (!arr.includes(proofId)) {
                    arr.push(proofId);
                    localStorage.setItem('mlProofsDone', JSON.stringify(arr));
                }
            } catch (_) { /* ignore */ }
        } else {
            try {
                await fetch('/api/proofs/complete', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ proof_id: proofId }),
                });
            } catch (_) { /* ignore */ }
        }
        try {
            window.dispatchEvent(new CustomEvent('mathlab:proof-done', { detail: { proofId } }));
            window.dispatchEvent(new CustomEvent('hud:refresh'));
        } catch (_) { /* ignore */ }
    }

    async function fetchProofsForGrade(grade) {
        const g = normalizeGrade(grade) || '8';
        if (Array.isArray(_listCache[g])) return _listCache[g];
        try {
            const res = await fetch(`/api/solver/proofs/${encodeURIComponent(g)}`, { credentials: 'same-origin' });
            if (!res.ok) return [];
            const data = await res.json();
            const list = (data && data.ok && Array.isArray(data.proofs)) ? data.proofs : [];
            _listCache[g] = list;
            window.dispatchEvent(new CustomEvent('proofs:indexed', { detail: { proofs: list, grade: g } }));
            return list;
        } catch (_) {
            return [];
        }
    }

    async function resolveProofRef(proofId, preferredGrade) {
        const target = String(proofId || '').trim();
        if (!target) return null;
        const order = [];
        const pg = normalizeGrade(preferredGrade);
        if (pg) order.push(pg);
        const ug = activeUserGrade();
        if (!order.includes(ug)) order.push(ug);
        GRADES.forEach((g) => { if (!order.includes(g)) order.push(g); });

        for (const g of order) {
            const list = await fetchProofsForGrade(g);
            const exact = list.find((p) => p.id === target);
            if (exact) return { id: exact.id, grade: String(exact.grade || g), summary: exact };
            const withSuffix = list.find((p) => p.id === `${target}-proof`);
            if (withSuffix) return { id: withSuffix.id, grade: String(withSuffix.grade || g), summary: withSuffix };
            const prefix = list.find((p) => String(p.id).startsWith(target));
            if (prefix) return { id: prefix.id, grade: String(prefix.grade || g), summary: prefix };
        }
        return pg ? { id: target, grade: pg, summary: null } : null;
    }

    async function fetchProofDetail(grade, proofId) {
        const g = normalizeGrade(grade) || '8';
        const key = `${g}:${proofId}`;
        if (_detailCache[key]) return _detailCache[key];
        try {
            const res = await fetch(`/api/solver/proof/${encodeURIComponent(g)}/${encodeURIComponent(proofId)}`, {
                credentials: 'same-origin',
            });
            const data = await res.json();
            if (data && data.ok && data.proof) {
                _detailCache[key] = data.proof;
                return data.proof;
            }
            return { _error: (data && data.error) || 'اثبات یافت نشد.' };
        } catch (_) {
            return { _error: 'خطا در دریافت اطلاعات اثبات.' };
        }
    }

    /* ═══════════════════════════════════════════════════════════════
       Theme-aware SVG Diagram Renderer
       ═══════════════════════════════════════════════════════════════ */
    function svgEl(tag, attrs) {
        const el = document.createElementNS(SVG_NS, tag);
        if (attrs) {
            Object.keys(attrs).forEach((k) => {
                if (attrs[k] !== undefined && attrs[k] !== null) {
                    el.setAttribute(k, String(attrs[k]));
                }
            });
        }
        return el;
    }

    function renderDiagram(svgOrHost, diagram, highlightIds) {
        if (!svgOrHost) return null;
        let svg = svgOrHost;
        if (String(svgOrHost.tagName || '').toLowerCase() !== 'svg') {
            svg = svgOrHost.querySelector('svg.ps-svg');
            if (!svg) {
                svgOrHost.innerHTML = '';
                svg = svgEl('svg', { class: 'ps-svg', preserveAspectRatio: 'xMidYMid meet' });
                svgOrHost.appendChild(svg);
            }
        }
        while (svg.firstChild) svg.removeChild(svg.firstChild);

        const d = diagram || {};
        svg.setAttribute('viewBox', d.viewBox || '0 0 420 260');
        svg.setAttribute('role', 'img');
        svg.setAttribute('aria-label', 'نمودار هندسی قضیه');

        const hlSet = new Set(Array.isArray(highlightIds) ? highlightIds : []);
        const isHl = (id) => !!(id && hlSet.has(id));

        // Defs (glow filter for .ps-hl)
        const defs = svgEl('defs');
        const filter = svgEl('filter', { id: 'ps-glow', x: '-20%', y: '-20%', width: '140%', height: '140%' });
        const drop = svgEl('feDropShadow', {
            dx: '0', dy: '0', stdDeviation: '2.5',
            'flood-color': '#f59e0b', 'flood-opacity': '0.75',
        });
        filter.appendChild(drop);
        defs.appendChild(filter);
        svg.appendChild(defs);

        const ptMap = new Map();
        (d.points || []).forEach((pt) => {
            if (pt && pt.id) ptMap.set(pt.id, pt);
        });

        function resolvePt(ref) {
            if (!ref) return null;
            if (typeof ref === 'string') return ptMap.get(ref) || null;
            if (Array.isArray(ref) && ref.length >= 2) return { x: Number(ref[0]), y: Number(ref[1]) };
            if (typeof ref === 'object' && ref.x != null && ref.y != null) return { x: Number(ref.x), y: Number(ref.y) };
            return null;
        }

        // 1) Polygons
        (d.polygons || []).forEach((pg) => {
            const pts = (pg.points || []).map(resolvePt).filter(Boolean);
            if (pts.length < 3) return;
            const fillCls = `ps-fill-${pg.fill || 'soft'}`;
            const poly = svgEl('polygon', {
                points: pts.map((p) => `${p.x},${p.y}`).join(' '),
                class: `ps-poly ${fillCls}${isHl(pg.id) ? ' ps-hl' : ''}`,
                'data-id': pg.id || '',
            });
            svg.appendChild(poly);
        });

        // 2) Rects
        (d.rects || []).forEach((rc) => {
            const g = svgEl('g', {
                class: `ps-rect-grp${isHl(rc.id) ? ' ps-hl' : ''}`,
                'data-id': rc.id || '',
            });
            const fillCls = `ps-fill-${rc.fill || 'soft'}`;
            g.appendChild(svgEl('rect', {
                x: rc.x, y: rc.y, width: rc.w, height: rc.h, rx: 4,
                class: `ps-rect ${fillCls}`,
            }));
            if (rc.label) {
                const txt = svgEl('text', {
                    x: Number(rc.x) + Number(rc.w) / 2,
                    y: Number(rc.y) + Number(rc.h) / 2,
                    class: 'ps-rect-label',
                    direction: /^[A-Za-z0-9²³√π+\-×÷=()\/\s]+$/.test(rc.label) ? 'ltr' : 'rtl',
                });
                txt.textContent = rc.label;
                g.appendChild(txt);
            }
            svg.appendChild(g);
        });

        // 3) Circles
        (d.circles || []).forEach((cr) => {
            svg.appendChild(svgEl('circle', {
                cx: cr.cx, cy: cr.cy, r: cr.r,
                class: `ps-circle ps-kind-${cr.kind || 'solid'}${isHl(cr.id) ? ' ps-hl' : ''}`,
                'data-id': cr.id || '',
            }));
        });

        // 4) Angles
        (d.angles || []).forEach((ang) => {
            const v = resolvePt(ang.v);
            const p1 = resolvePt(ang.p1);
            const p2 = resolvePt(ang.p2);
            if (!v || !p1 || !p2) return;
            const r = Number(ang.r) || 24;
            const colCls = `ps-ang-${ang.color || 'a'}`;
            const hlCls = isHl(ang.id) ? ' ps-hl' : '';

            if (ang.right) {
                const d1x = p1.x - v.x, d1y = p1.y - v.y;
                const d2x = p2.x - v.x, d2y = p2.y - v.y;
                const l1 = Math.hypot(d1x, d1y) || 1;
                const l2 = Math.hypot(d2x, d2y) || 1;
                const s = Math.min(r, 16);
                const u1x = (d1x / l1) * s, u1y = (d1y / l1) * s;
                const u2x = (d2x / l2) * s, u2y = (d2y / l2) * s;
                const pathD = [
                    `M ${v.x + u1x} ${v.y + u1y}`,
                    `L ${v.x + u1x + u2x} ${v.y + u1y + u2y}`,
                    `L ${v.x + u2x} ${v.y + u2y}`,
                ].join(' ');
                svg.appendChild(svgEl('path', {
                    d: pathD,
                    class: `ps-angle ps-angle--right ${colCls}${hlCls}`,
                    'data-id': ang.id || '',
                    fill: 'none',
                }));
            } else {
                const a1 = Math.atan2(p1.y - v.y, p1.x - v.x);
                const a2 = Math.atan2(p2.y - v.y, p2.x - v.x);
                let diff = a2 - a1;
                while (diff <= -Math.PI) diff += 2 * Math.PI;
                while (diff > Math.PI) diff -= 2 * Math.PI;
                const sx = v.x + r * Math.cos(a1);
                const sy = v.y + r * Math.sin(a1);
                const ex = v.x + r * Math.cos(a1 + diff);
                const ey = v.y + r * Math.sin(a1 + diff);
                const sweep = diff >= 0 ? 1 : 0;
                const largeArc = Math.abs(diff) > Math.PI ? 1 : 0;
                const pathD = `M ${v.x} ${v.y} L ${sx} ${sy} A ${r} ${r} 0 ${largeArc} ${sweep} ${ex} ${ey} Z`;
                svg.appendChild(svgEl('path', {
                    d: pathD,
                    class: `ps-angle ${colCls}${hlCls}`,
                    'data-id': ang.id || '',
                }));
                if (ang.label) {
                    const mid = a1 + diff / 2;
                    const dist = r + 12;
                    const txt = svgEl('text', {
                        x: v.x + dist * Math.cos(mid),
                        y: v.y + dist * Math.sin(mid),
                        class: 'ps-angle-label',
                        direction: 'ltr',
                    });
                    txt.textContent = ang.label;
                    svg.appendChild(txt);
                }
            }
        });

        // 5) Segments
        (d.segments || []).forEach((seg) => {
            const p1 = resolvePt(seg.from);
            const p2 = resolvePt(seg.to);
            if (!p1 || !p2) return;
            const g = svgEl('g', {
                class: `ps-seg-grp${isHl(seg.id) ? ' ps-hl' : ''}`,
                'data-id': seg.id || '',
            });
            const kindCls = `ps-seg--${seg.kind || 'solid'}`;
            const colCls = `ps-col-${seg.color || 'primary'}`;
            g.appendChild(svgEl('line', {
                x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y,
                class: `ps-seg ${kindCls} ${colCls}`,
            }));

            const dx = p2.x - p1.x;
            const dy = p2.y - p1.y;
            const len = Math.hypot(dx, dy) || 1;
            const tx = dx / len, ty = dy / len;
            const nx = -ty, ny = tx;
            const mx = (p1.x + p2.x) / 2;
            const my = (p1.y + p2.y) / 2;

            const ticks = Number(seg.tick) || 0;
            for (let i = 0; i < ticks; i++) {
                const off = (i - (ticks - 1) / 2) * 5;
                const cx = mx + tx * off;
                const cy = my + ty * off;
                g.appendChild(svgEl('line', {
                    x1: cx - nx * 5, y1: cy - ny * 5,
                    x2: cx + nx * 5, y2: cy + ny * 5,
                    class: 'ps-seg-tick',
                }));
            }

            const par = Number(seg.parallel) || 0;
            for (let i = 0; i < par; i++) {
                const off = (i - (par - 1) / 2) * 6;
                const cx = mx + tx * off;
                const cy = my + ty * off;
                const pathD = [
                    `M ${cx - tx * 4 + nx * 4} ${cy - ty * 4 + ny * 4}`,
                    `L ${cx + tx * 2} ${cy + ty * 2}`,
                    `L ${cx - tx * 4 - nx * 4} ${cy - ty * 4 - ny * 4}`,
                ].join(' ');
                g.appendChild(svgEl('path', { d: pathD, class: 'ps-seg-arrow' }));
            }

            if (seg.label) {
                const txt = svgEl('text', {
                    x: mx + nx * 13,
                    y: my + ny * 13,
                    class: 'ps-seg-label',
                });
                txt.textContent = seg.label;
                g.appendChild(txt);
            }
            svg.appendChild(g);
        });

        // 6) Points
        (d.points || []).forEach((pt) => {
            if (!pt) return;
            const hl = isHl(pt.id);
            const hasLabel = Boolean(pt.label && String(pt.label).trim());
            const g = svgEl('g', {
                class: `ps-pt-grp${hl ? ' ps-hl' : ''}`,
                'data-id': pt.id || '',
            });
            if (hasLabel || hl) {
                g.appendChild(svgEl('circle', {
                    cx: pt.x, cy: pt.y, r: hl ? 5 : 3.5,
                    class: 'ps-pt-dot',
                }));
            }
            if (hasLabel) {
                const txt = svgEl('text', {
                    x: Number(pt.x) + Number(pt.dx || 0),
                    y: Number(pt.y) + Number(pt.dy || 0),
                    class: 'ps-pt-label',
                });
                txt.textContent = pt.label;
                g.appendChild(txt);
            }
            svg.appendChild(g);
        });

        // 7) Texts
        (d.texts || []).forEach((t) => {
            if (!t || !t.text) return;
            const txt = svgEl('text', {
                x: t.x, y: t.y,
                class: `ps-text-anno${isHl(t.id) ? ' ps-hl' : ''}`,
                'data-id': t.id || '',
                direction: t.dir || 'auto',
            });
            txt.textContent = t.text;
            svg.appendChild(txt);
        });

        return svg;
    }

    /* ═══════════════════════════════════════════════════════════════
       Filterable Theorem Explorer
       ═══════════════════════════════════════════════════════════════ */
    function renderExplorer(host, proofs, opts) {
        if (!host) return;
        const list = Array.isArray(proofs) ? proofs : [];
        const grade = (opts && opts.grade) || activeUserGrade();
        const sampadUser = isSampadUser();
        const showSampadFilter = sampadUser || list.some((p) => p && p.sampad);

        const chaptersMap = new Map();
        list.forEach((p) => {
            if (p && p.chapter != null) {
                const k = String(p.chapter);
                if (!chaptersMap.has(k)) {
                    chaptersMap.set(k, p.chapterTitle || `فصل ${faNum(k)}`);
                }
            }
        });
        const chapters = [...chaptersMap.entries()].sort((a, b) => Number(a[0]) - Number(b[0]));

        const state = {
            chapter: 'all',
            difficulty: 'all',
            status: 'all', // all | done | todo
            sampadOnly: false,
        };

        const gradeTitle = grade === '7' ? 'هفتم' : grade === '9' ? 'نهم' : 'هشتم';

        host.innerHTML = `
            <div class="ps-studio">
                <div class="ps-header">
                    <div>
                        <h3 class="ps-header__title">🏛️ استودیوی اثبات‌ها — پایهٔ ${esc(gradeTitle)}</h3>
                        <p class="ps-header__sub">۳ حالت یادگیری برای هر قضیه: کشف شهودی با شکل زنده، اثبات‌ساز گام‌به‌گام با راهنما و هوش مصنوعی، و آزمونک درک و مثال نقض</p>
                    </div>
                    <span class="ps-count-pill" id="ps-visible-count"></span>
                </div>
                <div class="ps-filters">
                    <select class="ps-filter-select" id="ps-filter-chapter" aria-label="فیلتر فصل">
                        <option value="all">📚 همهٔ فصل‌ها</option>
                        ${chapters.map(([ch, title]) => `<option value="${esc(ch)}">فصل ${faNum(ch)}: ${esc(title)}</option>`).join('')}
                    </select>
                    <div class="ps-filter-group" role="group" aria-label="فیلتر سختی">
                        <button type="button" class="ps-filter-btn is-active" data-ps-diff="all">همه</button>
                        <button type="button" class="ps-filter-btn" data-ps-diff="easy">ساده</button>
                        <button type="button" class="ps-filter-btn" data-ps-diff="medium">متوسط</button>
                        <button type="button" class="ps-filter-btn" data-ps-diff="hard">سخت</button>
                    </div>
                    <div class="ps-filter-group" role="group" aria-label="فیلتر وضعیت">
                        <button type="button" class="ps-filter-btn" data-ps-status="done">✓ کامل‌شده</button>
                    </div>
                    ${showSampadFilter ? `
                        <button type="button" class="ps-filter-btn" data-ps-sampad="1">🏅 سمپاد</button>
                    ` : ''}
                </div>
                <div class="ps-grid" id="ps-explorer-grid"></div>
            </div>
        `;

        const grid = host.querySelector('#ps-explorer-grid');
        const countEl = host.querySelector('#ps-visible-count');
        const chSel = host.querySelector('#ps-filter-chapter');

        function drawCards() {
            const filtered = list.filter((p) => {
                if (!p) return false;
                if (state.chapter !== 'all' && String(p.chapter) !== state.chapter) return false;
                if (state.difficulty !== 'all' && String(p.difficulty || '') !== state.difficulty) return false;
                if (state.status === 'done' && !_doneSet.has(p.id)) return false;
                if (state.sampadOnly && !p.sampad) return false;
                return true;
            });

            if (countEl) {
                countEl.textContent = `${faNum(filtered.length)} از ${faNum(list.length)} قضیه`;
            }

            if (!filtered.length) {
                grid.innerHTML = '<div class="ps-empty">قضیه‌ای با این فیلترها پیدا نشد — فیلترها را تغییر بده.</div>';
                return;
            }

            grid.innerHTML = filtered.map((p) => {
                const done = _doneSet.has(p.id);
                const diff = p.difficulty || 'medium';
                const diffText = DIFF_LABELS[diff] || diff;
                const stmtHtml = formatMath(p.theoremStatement || p.given || '');
                return `
                    <button type="button" class="ps-theorem-card${done ? ' is-done' : ''}"
                        data-studio-proof="${esc(p.id)}" data-proof-id="${esc(p.id)}" data-grade="${esc(p.grade || grade)}">
                        <div class="ps-card-badges">
                            ${p.chapter != null ? `<span class="ps-badge">فصل ${faNum(p.chapter)}</span>` : ''}
                            <span class="ps-badge ps-badge--diff-${esc(diff)}">${esc(diffText)}</span>
                            ${p.sampad ? '<span class="ps-badge ps-badge--sampad">🏅 سمپاد</span>' : ''}
                            ${done ? '<span class="ps-badge ps-badge--done">✓ کامل‌شده</span>' : ''}
                        </div>
                        <h4 class="ps-card-title">${formatMath(p.title)}</h4>
                        ${stmtHtml ? `<p class="ps-card-stmt">${stmtHtml}</p>` : ''}
                        <div class="ps-card-foot">
                            <span>🧩 ${faNum(p.stepsCount || 0)} گام اثبات</span>
                            <span>✅ ${faNum(p.verificationQuizCount || 0)} پرسش درک</span>
                        </div>
                    </button>
                `;
            }).join('');

            grid.querySelectorAll('.ps-theorem-card').forEach((card) => {
                card.addEventListener('click', () => {
                    openProof(card.dataset.proofId, card.dataset.grade);
                });
            });
        }

        if (chSel) {
            chSel.addEventListener('change', () => {
                state.chapter = chSel.value;
                drawCards();
            });
        }
        host.querySelectorAll('[data-ps-diff]').forEach((btn) => {
            btn.addEventListener('click', () => {
                state.difficulty = btn.dataset.psDiff;
                host.querySelectorAll('[data-ps-diff]').forEach((b) => b.classList.toggle('is-active', b === btn));
                drawCards();
            });
        });
        const statusBtn = host.querySelector('[data-ps-status]');
        if (statusBtn) {
            statusBtn.addEventListener('click', () => {
                state.status = state.status === 'done' ? 'all' : 'done';
                statusBtn.classList.toggle('is-active', state.status === 'done');
                drawCards();
            });
        }
        const sampadBtn = host.querySelector('[data-ps-sampad]');
        if (sampadBtn) {
            sampadBtn.addEventListener('click', () => {
                state.sampadOnly = !state.sampadOnly;
                sampadBtn.classList.toggle('is-active', state.sampadOnly);
                drawCards();
            });
        }

        drawCards();
    }

    /* ═══════════════════════════════════════════════════════════════
       Opened Theorem Studio: 3 Pedagogical Modes
       ═══════════════════════════════════════════════════════════════ */
    async function openProof(proofId, grade) {
        const container = document.getElementById('proofs-module-container');
        const sig = `${normalizeGrade(grade) || ''}:${String(proofId || '').trim()}`;
        if (sig && sig === _lastOpenSig && (Date.now() - _lastOpenAt) < 800
            && container && container.style.display !== 'none') {
            return;
        }
        _lastOpenSig = sig;
        _lastOpenAt = Date.now();

        clearAutoplay();
        const epoch = ++_openEpoch;

        const dashboard = document.getElementById('proofs-dashboard');
        const backBtn = document.getElementById('proofs-back');
        if (!container) return;

        if (dashboard) dashboard.style.display = 'none';
        container.style.display = 'block';
        if (backBtn) backBtn.style.display = 'inline-flex';
        container.innerHTML = '<div class="ps-workspace"><p class="ps-empty">⏳ در حال بارگذاری استودیوی اثبات…</p></div>';

        const resolved = await resolveProofRef(proofId, grade);
        if (epoch !== _openEpoch) return;

        if (!resolved) {
            container.innerHTML = `
                <div class="ps-workspace">
                    <p class="ps-empty">اثبات درخواستی پیدا نشد.</p>
                </div>`;
            return;
        }

        await loadDoneSet(false);
        const proof = await fetchProofDetail(resolved.grade, resolved.id);
        if (epoch !== _openEpoch) return;

        if (!proof || proof._error) {
            container.innerHTML = `
                <div class="ps-workspace">
                    <div class="ps-ws-top">
                        <h3>⚠️ خطا</h3>
                        <button type="button" class="ps-ws-back" id="ps-local-back">⬅️ بازگشت به فهرست</button>
                    </div>
                    <p class="ps-empty">${esc((proof && proof._error) || 'امکان بارگذاری اثبات وجود ندارد.')}</p>
                </div>`;
            container.querySelector('#ps-local-back')?.addEventListener('click', () => {
                if (backBtn) backBtn.click();
            });
            return;
        }

        renderWorkspace(container, proof, backBtn);
    }

    function renderWorkspace(container, proof, backBtn) {
        const diff = proof.difficulty || 'medium';
        const diffText = DIFF_LABELS[diff] || diff;
        const done = _doneSet.has(proof.id);
        const gradeLabel = proof.grade === '7' ? 'هفتم' : proof.grade === '9' ? 'نهم' : 'هشتم';

        container.innerHTML = `
            <div class="ps-workspace" data-proof-id="${esc(proof.id)}">
                <div class="ps-ws-top">
                    <div>
                        <div class="ps-card-badges">
                            <span class="ps-badge">پایهٔ ${esc(gradeLabel)}</span>
                            ${proof.chapter != null ? `<span class="ps-badge">فصل ${faNum(proof.chapter)}${proof.chapterTitle ? ': ' + esc(proof.chapterTitle) : ''}</span>` : ''}
                            <span class="ps-badge ps-badge--diff-${esc(diff)}">${esc(diffText)}</span>
                            ${proof.sampad ? '<span class="ps-badge ps-badge--sampad">🏅 سمپاد</span>' : ''}
                            ${done ? '<span class="ps-badge ps-badge--done" id="ps-ws-done-badge">✓ کامل‌شده</span>' : '<span class="ps-badge ps-badge--done" id="ps-ws-done-badge" hidden>✓ کامل‌شده</span>'}
                        </div>
                        <h2 class="ps-ws-title">${formatMath(proof.title)}</h2>
                    </div>
                    <button type="button" class="ps-ws-back" id="ps-ws-back-btn">⬅️ بازگشت به فهرست</button>
                </div>

                <div class="ps-mode-tabs" role="tablist" aria-label="حالت‌های یادگیری قضیه">
                    <button type="button" class="ps-mode-tab is-active" role="tab" aria-selected="true" data-ps-mode="discovery">🔍 کشف شهودی و نمایش زنده</button>
                    <button type="button" class="ps-mode-tab" role="tab" aria-selected="false" data-ps-mode="builder">🧩 اثبات‌ساز گام‌به‌گام</button>
                    <button type="button" class="ps-mode-tab" role="tab" aria-selected="false" data-ps-mode="quiz">✅ آزمونک درک قضیه و مثال نقض</button>
                </div>

                <div class="ps-split">
                    <aside class="ps-diagram-panel">
                        <div class="ps-diagram-cap">
                            <span>📐 شکل هندسی قضیه</span>
                            <span id="ps-diagram-hl-count"></span>
                        </div>
                        <div class="ps-diagram" id="ps-diagram-host"></div>
                    </aside>
                    <div class="ps-mode-body" id="ps-mode-body"></div>
                </div>
            </div>
        `;

        const diagramHost = container.querySelector('#ps-diagram-host');
        const hlCountEl = container.querySelector('#ps-diagram-hl-count');
        const modeBody = container.querySelector('#ps-mode-body');
        const tabs = container.querySelectorAll('[data-ps-mode]');

        container.querySelector('#ps-ws-back-btn')?.addEventListener('click', () => {
            clearAutoplay();
            if (backBtn) backBtn.click();
        });

        function syncDiagram(highlightIds) {
            const ids = Array.isArray(highlightIds) ? highlightIds : [];
            renderDiagram(diagramHost, proof.diagram || {}, ids);
            if (hlCountEl) {
                hlCountEl.textContent = ids.length ? `✨ ${faNum(ids.length)} بخش فعال` : '';
            }
        }

        function setMode(mode) {
            clearAutoplay();
            tabs.forEach((t) => {
                const on = t.dataset.psMode === mode;
                t.classList.toggle('is-active', on);
                t.setAttribute('aria-selected', on ? 'true' : 'false');
            });
            if (mode === 'discovery') renderDiscoveryMode(modeBody, proof, syncDiagram);
            else if (mode === 'builder') renderBuilderMode(modeBody, proof, syncDiagram, container);
            else if (mode === 'quiz') renderQuizMode(modeBody, proof, syncDiagram);
        }

        tabs.forEach((t) => {
            t.addEventListener('click', () => setMode(t.dataset.psMode));
        });

        setMode('discovery');

        if (container.scrollIntoView) {
            try { container.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) { /* ignore */ }
        }
    }

    /* ── Mode 1: Discovery & Live Visual Playback ── */
    function renderDiscoveryMode(host, proof, syncDiagram) {
        const frames = Array.isArray(proof.visualFrames) && proof.visualFrames.length
            ? proof.visualFrames
            : [{
                title: proof.title,
                caption: proof.theoremStatement || proof.given || '',
                formula: proof.goal || '',
                highlightIds: (proof.step0 && proof.step0.highlightIds) || [],
            }];

        let idx = 0;

        host.innerHTML = `
            <div class="ps-stmt-card">
                <div class="ps-stmt-box">
                    <strong>📜 صورت قضیه:</strong>
                    <div>${formatMath(proof.theoremStatement || proof.title)}</div>
                </div>
                <div class="ps-gg-grid">
                    <div class="ps-gg-item">
                        <strong>📌 فرض (داده)</strong>
                        <div>${formatMath(proof.given || '—')}</div>
                    </div>
                    <div class="ps-gg-item">
                        <strong>🎯 حکم (خواسته)</strong>
                        <div>${formatMath(proof.goal || '—')}</div>
                    </div>
                </div>
            </div>

            <div class="ps-player">
                <div class="ps-player__head">
                    <h4 class="ps-player__title" id="ps-frame-title"></h4>
                    <span class="ps-player__step-pill" id="ps-frame-counter"></span>
                </div>
                <p class="ps-player__caption" id="ps-frame-caption"></p>
                <div class="ps-player__formula" id="ps-frame-formula" hidden></div>
                <div class="ps-player__dots" id="ps-frame-dots">
                    ${frames.map((f, i) => `<button type="button" class="ps-frame-dot" data-frame-i="${i}">گام ${faNum(i + 1)}</button>`).join('')}
                </div>
                <div class="ps-player__controls">
                    <button type="button" class="ps-btn" id="ps-frame-prev">⏮️ قبلی</button>
                    <button type="button" class="ps-btn ps-btn--primary" id="ps-frame-next">⏭️ بعدی</button>
                    <button type="button" class="ps-btn" id="ps-frame-auto">▶️ پخش خودکار</button>
                </div>
            </div>
        `;

        const titleEl = host.querySelector('#ps-frame-title');
        const counterEl = host.querySelector('#ps-frame-counter');
        const capEl = host.querySelector('#ps-frame-caption');
        const formEl = host.querySelector('#ps-frame-formula');
        const prevBtn = host.querySelector('#ps-frame-prev');
        const nextBtn = host.querySelector('#ps-frame-next');
        const autoBtn = host.querySelector('#ps-frame-auto');
        const dots = host.querySelectorAll('[data-frame-i]');

        function paintFrame() {
            const f = frames[idx] || frames[0];
            if (titleEl) titleEl.innerHTML = formatMath(f.title || '');
            if (counterEl) counterEl.textContent = `صحنهٔ ${faNum(idx + 1)} از ${faNum(frames.length)}`;
            if (capEl) capEl.innerHTML = formatMath(f.caption || '');
            if (formEl) {
                if (f.formula) {
                    formEl.hidden = false;
                    formEl.innerHTML = formatMath(f.formula);
                } else {
                    formEl.hidden = true;
                    formEl.innerHTML = '';
                }
            }
            dots.forEach((d, i) => d.classList.toggle('is-active', i === idx));
            if (prevBtn) prevBtn.disabled = idx <= 0;
            if (nextBtn) nextBtn.disabled = idx >= frames.length - 1;
            syncDiagram(f.highlightIds || []);
        }

        prevBtn?.addEventListener('click', () => {
            clearAutoplay();
            if (autoBtn) autoBtn.textContent = '▶️ پخش خودکار';
            if (idx > 0) { idx--; paintFrame(); }
        });

        nextBtn?.addEventListener('click', () => {
            clearAutoplay();
            if (autoBtn) autoBtn.textContent = '▶️ پخش خودکار';
            if (idx < frames.length - 1) { idx++; paintFrame(); }
        });

        dots.forEach((d) => {
            d.addEventListener('click', () => {
                clearAutoplay();
                if (autoBtn) autoBtn.textContent = '▶️ پخش خودکار';
                idx = Number(d.dataset.frameI) || 0;
                paintFrame();
            });
        });

        autoBtn?.addEventListener('click', () => {
            if (_autoplayTimer) {
                clearAutoplay();
                autoBtn.textContent = '▶️ پخش خودکار';
                return;
            }
            autoBtn.textContent = '⏸️ توقف';
            _autoplayTimer = setInterval(() => {
                if (!document.body.contains(host)) {
                    clearAutoplay();
                    return;
                }
                idx = (idx + 1) % frames.length;
                paintFrame();
            }, 2400);
        });

        paintFrame();
    }

    /* ── Mode 2: Interactive Step Builder ── */
    async function renderBuilderMode(host, proof, syncDiagram, workspaceEl) {
        host.innerHTML = '<div class="ps-builder"><p class="ps-empty">⏳ در حال شروع جلسهٔ اثبات…</p></div>';

        let startData = null;
        try {
            const res = await fetch('/api/solver/proof/start', {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ grade: proof.grade, proof_id: proof.id }),
            });
            const d = await res.json();
            if (d && d.ok) startData = d;
        } catch (_) { /* network failure */ }

        if (!startData) {
            host.innerHTML = '<div class="ps-builder"><p class="ps-empty">امکان شروع اثبات‌ساز در حال حاضر وجود ندارد.</p></div>';
            return;
        }

        const chain = [{
            statement: startData.currentStatement || (proof.step0 && proof.step0.statement) || '',
            reason: startData.currentReason || (proof.step0 && proof.step0.reason) || '',
            reasonTag: startData.reasonTag || (proof.step0 && proof.step0.reasonTag) || 'فرض',
            highlightIds: startData.highlightIds || (proof.step0 && proof.step0.highlightIds) || [],
        }];

        let currentStep = startData.currentStep || 0;
        let totalSteps = startData.totalSteps || proof.stepsCount || 1;
        let choices = Array.isArray(startData.choices) ? startData.choices : [];
        let progress = startData.progress || 0;
        let finished = !!startData.finished;
        let locked = false;

        function paintBuilder(feedbackHtml, moreHintsList) {
            const lastItem = chain[chain.length - 1] || {};
            syncDiagram(lastItem.highlightIds || []);

            host.innerHTML = `
                <div class="ps-builder">
                    <div class="ps-player__head">
                        <strong>🧩 ساخت زنجیرهٔ اثبات</strong>
                        <span class="ps-player__step-pill">گام ${faNum(Math.min(currentStep + 1, totalSteps))} از ${faNum(totalSteps)}</span>
                    </div>
                    <div class="ps-progress-bar"><span style="width:${finished ? 100 : progress}%"></span></div>

                    <div class="ps-gg-grid">
                        <div class="ps-gg-item"><strong>📌 فرض</strong><div>${formatMath(proof.given || '')}</div></div>
                        <div class="ps-gg-item"><strong>🎯 حکم</strong><div>${formatMath(proof.goal || '')}</div></div>
                    </div>

                    <ol class="ps-chain">
                        ${chain.map((st, i) => `
                            <li class="ps-chain-item">
                                <div class="ps-chain-item__head">
                                    <span>گام ${faNum(i + 1)}</span>
                                    ${st.reasonTag ? `<span class="ps-reason-tag">${esc(st.reasonTag)}</span>` : ''}
                                </div>
                                <div class="ps-chain-item__stmt">${formatMath(st.statement)}</div>
                                ${st.reason ? `<div class="ps-chain-item__why">💡 دلیل: ${formatMath(st.reason)}</div>` : ''}
                            </li>
                        `).join('')}
                    </ol>

                    ${finished ? `
                        <div class="ps-done-banner">
                            <strong>🎉 آفرین! اثبات قضیه کامل شد</strong>
                            <span>تمامی ${faNum(totalSteps)} گام منطقی با موفقیت چیده شدند.</span>
                        </div>
                    ` : `
                        <div>
                            <p class="ps-player__caption"><strong>مرحلهٔ بعدی را انتخاب کن:</strong></p>
                            <div class="ps-choices" id="ps-builder-choices">
                                ${choices.map((c, i) => `
                                    <button type="button" class="ps-choice-btn" data-choice-i="${i}">${formatMath(c.text)}</button>
                                `).join('')}
                            </div>
                        </div>
                    `}

                    <div id="ps-builder-feedback">${feedbackHtml || ''}</div>
                    <div id="ps-builder-more-hints"></div>

                    <div class="ps-ai-box">
                        <button type="button" class="ps-btn" id="ps-ai-why-btn">🤔 چرا این گام؟</button>
                        <div class="ps-ai-out" id="ps-ai-why-out" hidden></div>
                    </div>
                </div>
            `;

            const fbEl = host.querySelector('#ps-builder-feedback');
            const moreHost = host.querySelector('#ps-builder-more-hints');
            if (Array.isArray(moreHintsList) && moreHintsList.length && moreHost) {
                let cursor = 0;
                const moreBtn = document.createElement('button');
                moreBtn.type = 'button';
                moreBtn.className = 'ps-btn';
                moreBtn.textContent = `🔍 راهنمای بیشتر (${faNum(moreHintsList.length)})`;
                moreBtn.addEventListener('click', () => {
                    if (cursor >= moreHintsList.length) return;
                    const div = document.createElement('div');
                    div.className = 'ps-hint-box';
                    div.style.marginTop = '8px';
                    div.innerHTML = `💡 ${formatMath(moreHintsList[cursor])}`;
                    moreHost.appendChild(div);
                    cursor++;
                    if (cursor >= moreHintsList.length) moreBtn.remove();
                    else moreBtn.textContent = `🔍 راهنمای بیشتر (${faNum(moreHintsList.length - cursor)} باقی‌مانده)`;
                });
                moreHost.appendChild(moreBtn);
            }

            const aiBtn = host.querySelector('#ps-ai-why-btn');
            const aiOut = host.querySelector('#ps-ai-why-out');
            aiBtn?.addEventListener('click', async () => {
                if (!aiOut) return;
                aiBtn.disabled = true;
                aiOut.hidden = false;
                const target = chain[chain.length - 1] || {};
                if (window.AIEverywhere && typeof window.AIEverywhere.mountProofStep === 'function') {
                    await window.AIEverywhere.mountProofStep(aiOut, {
                        grade: proof.grade,
                        rule_title: proof.title,
                        statement: target.statement || '',
                        reason: target.reason || '',
                    });
                    // Ensure graceful local explanation if guest/offline notice appeared
                    if (aiOut.textContent && aiOut.textContent.includes('وارد شو')) {
                        aiOut.innerHTML = `
                            <strong>💡 توضیح گام (${esc(target.reasonTag || 'منطق اثبات')}):</strong>
                            <div>${formatMath(target.reason || target.statement || '')}</div>
                            <div style="margin-top:6px;">این گام پلی است میان فرض مسئله و رسیدن به حکم: ${formatMath(proof.goal || '')}</div>
                        `;
                    }
                } else {
                    aiOut.innerHTML = `
                        <strong>💡 توضیح گام (${esc(target.reasonTag || 'منطق اثبات')}):</strong>
                        <div>${formatMath(target.reason || target.statement || '')}</div>
                    `;
                }
                aiBtn.disabled = false;
            });

            host.querySelectorAll('[data-choice-i]').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    if (locked || finished) return;
                    const idxPicked = Number(btn.dataset.choiceI);
                    const picked = choices[idxPicked];
                    if (!picked) return;
                    locked = true;

                    let out = null;
                    try {
                        const res = await fetch('/api/solver/proof/step', {
                            method: 'POST',
                            credentials: 'same-origin',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                grade: proof.grade,
                                proof_id: proof.id,
                                step_index: currentStep + 1,
                                statement: picked.text,
                            }),
                        });
                        out = await res.json();
                    } catch (_) {
                        out = { ok: false, error: 'ارتباط با سرور برقرار نشد — دوباره امتحان کن.' };
                    }
                    locked = false;

                    if (!out || out.ok === false) {
                        if (fbEl) {
                            fbEl.innerHTML = `<div class="ps-hint-box">⚠️ ${esc((out && out.error) || 'خطا در بررسی گام')}</div>`;
                        }
                        return;
                    }

                    if (out.correct === false) {
                        btn.classList.add('ps-choice-btn--wrong');
                        btn.disabled = true;
                        syncDiagram(out.highlightIds || lastItem.highlightIds || []);
                        if (fbEl) {
                            fbEl.innerHTML = `<div class="ps-hint-box">💡 ${formatMath(out.hint || 'این گام درست نیست — دوباره به فرض و حکم فکر کن.')}</div>`;
                        }
                        if (moreHost) {
                            moreHost.innerHTML = '';
                            const moreHintsList = Array.isArray(out.moreHints) ? out.moreHints : [];
                            if (moreHintsList.length) {
                                let cursor = 0;
                                const moreBtn = document.createElement('button');
                                moreBtn.type = 'button';
                                moreBtn.className = 'ps-btn';
                                moreBtn.textContent = `🔍 راهنمای بیشتر (${faNum(moreHintsList.length)})`;
                                moreBtn.addEventListener('click', () => {
                                    if (cursor >= moreHintsList.length) return;
                                    const div = document.createElement('div');
                                    div.className = 'ps-hint-box';
                                    div.style.marginTop = '8px';
                                    div.innerHTML = `💡 ${formatMath(moreHintsList[cursor])}`;
                                    moreHost.appendChild(div);
                                    cursor++;
                                    if (cursor >= moreHintsList.length) moreBtn.remove();
                                    else moreBtn.textContent = `🔍 راهنمای بیشتر (${faNum(moreHintsList.length - cursor)} باقی‌مانده)`;
                                });
                                moreHost.appendChild(moreBtn);
                            }
                        }
                        return;
                    }

                    btn.classList.add('ps-choice-btn--right');
                    currentStep = out.currentStep != null ? out.currentStep : currentStep + 1;
                    progress = out.progress != null ? out.progress : progress;
                    finished = !!out.finished;
                    choices = Array.isArray(out.choices) ? out.choices : [];
                    chain.push({
                        statement: out.currentStatement || picked.text,
                        reason: out.reason || '',
                        reasonTag: out.reasonTag || '',
                        highlightIds: Array.isArray(out.highlightIds) ? out.highlightIds : [],
                    });

                    if (finished) {
                        await markProofCompleted(proof.id);
                        const doneBadge = workspaceEl.querySelector('#ps-ws-done-badge');
                        if (doneBadge) doneBadge.hidden = false;
                    }

                    setTimeout(() => {
                        if (document.body.contains(host)) {
                            paintBuilder('', []);
                        }
                    }, 350);
                });
            });
        }

        paintBuilder('', []);
    }

    function shuffleQuizOptions(opts, rawCorrectIdx, seedStr) {
        const mapped = (Array.isArray(opts) ? opts : []).map((text, idx) => ({
            text,
            isCorrect: idx === rawCorrectIdx,
        }));
        if (mapped.length <= 1) {
            return { options: mapped, correctIdx: mapped.length ? 0 : -1 };
        }
        // Deterministic FNV-1a + Mulberry32 PRNG per question so options are evenly distributed
        let h = 2166136261 >>> 0;
        const src = String(seedStr || '');
        for (let i = 0; i < src.length; i++) {
            h ^= src.charCodeAt(i);
            h = Math.imul(h, 16777619) >>> 0;
        }
        const rand = () => {
            h = (h + 0x6D2B79F5) >>> 0;
            let t = Math.imul(h ^ (h >>> 15), 1 | h);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        for (let i = mapped.length - 1; i > 0; i--) {
            const j = Math.floor(rand() * (i + 1));
            [mapped[i], mapped[j]] = [mapped[j], mapped[i]];
        }
        return {
            options: mapped,
            correctIdx: mapped.findIndex((o) => o.isCorrect),
        };
    }

    /* ── Mode 3: Verification Quiz & Counterexamples ── */
    function renderQuizMode(host, proof, syncDiagram) {
        const items = Array.isArray(proof.verificationQuiz) ? proof.verificationQuiz : [];
        const defaultHl = (proof.step0 && proof.step0.highlightIds) || [];
        syncDiagram(defaultHl);

        if (!items.length) {
            host.innerHTML = '<div class="ps-quiz"><p class="ps-empty">برای این قضیه هنوز آزمونک مفهومی ثبت نشده است.</p></div>';
            return;
        }

        const prepared = items.map((q, qi) => {
            const rawCorrect = q.answerIndex != null ? Number(q.answerIndex) : Number(q.correctIndex || 0);
            const shuffled = shuffleQuizOptions(q.options, rawCorrect, `${proof.id}:${qi}:${q.q || q.question || ''}`);
            return {
                q,
                qText: q.q || q.question || '',
                kind: q.kind || 'درک مفهوم',
                options: shuffled.options,
                correctIdx: shuffled.correctIdx,
            };
        });

        const answers = new Map();

        host.innerHTML = `
            <div class="ps-quiz">
                <div class="ps-stmt-card">
                    <div class="ps-player__head">
                        <strong>✅ سنجش درک قضیه و مثال نقض</strong>
                        <span class="ps-player__step-pill" id="ps-quiz-score">۰ از ${faNum(items.length)} پاسخ</span>
                    </div>
                </div>
                ${prepared.map((item, qi) => `
                    <div class="ps-quiz-item" data-qi="${qi}">
                        <div><span class="ps-badge">${esc(item.kind)}</span></div>
                        <p class="ps-quiz-q">${faNum(qi + 1)}. ${formatMath(item.qText)}</p>
                        <div class="ps-quiz-opts">
                            ${item.options.map((opt, oi) => `
                                <button type="button" class="ps-quiz-opt" data-qi="${qi}" data-oi="${oi}">${formatMath(opt.text)}</button>
                            `).join('')}
                        </div>
                        <div class="ps-quiz-explain" id="ps-quiz-expl-${qi}" hidden></div>
                    </div>
                `).join('')}
            </div>
        `;

        const scoreEl = host.querySelector('#ps-quiz-score');

        host.querySelectorAll('.ps-quiz-opt').forEach((btn) => {
            btn.addEventListener('click', () => {
                const qi = Number(btn.dataset.qi);
                const oi = Number(btn.dataset.oi);
                if (answers.has(qi)) return;
                const item = prepared[qi];
                const q = item.q;
                const correctIdx = item.correctIdx;
                const isOk = oi === correctIdx;
                answers.set(qi, isOk);

                const itemEl = host.querySelector(`.ps-quiz-item[data-qi="${qi}"]`);
                itemEl?.querySelectorAll('.ps-quiz-opt').forEach((b, k) => {
                    b.disabled = true;
                    if (k === correctIdx) b.classList.add('is-correct');
                    else if (k === oi && !isOk) b.classList.add('is-wrong');
                });

                const explEl = host.querySelector(`#ps-quiz-expl-${qi}`);
                if (explEl) {
                    explEl.hidden = false;
                    explEl.innerHTML = `<strong>${isOk ? '🎉 درست است!' : '💡 نکته:'}</strong> ${formatMath(q.explain || '')}`;
                }

                if (scoreEl) {
                    const rightCount = [...answers.values()].filter(Boolean).length;
                    scoreEl.textContent = `${faNum(rightCount)} از ${faNum(items.length)} درست (${faNum(answers.size)} پاسخ‌داده‌شده)`;
                }
            });
        });
    }

    /* ═══════════════════════════════════════════════════════════════
       Mount & Pending Session Auto-Consume
       ═══════════════════════════════════════════════════════════════ */
    async function mount(host) {
        const target = host || document.getElementById('proofs-studio-root');
        if (!target) return;
        const grade = activeUserGrade();

        target.innerHTML = '<div class="ps-studio"><p class="ps-empty">⏳ در حال بارگذاری استودیوی اثبات‌ها…</p></div>';
        const [, proofs] = await Promise.all([loadDoneSet(true), fetchProofsForGrade(grade)]);
        renderExplorer(target, proofs, { grade });

        // Auto-consume pending_proof_studio from sessionStorage (e.g. Global Search)
        try {
            const rawPending = sessionStorage.getItem('pending_proof_studio');
            if (rawPending) {
                sessionStorage.removeItem('pending_proof_studio');
                const parsed = JSON.parse(rawPending);
                if (parsed && parsed.id) {
                    openProof(parsed.id, parsed.grade || grade);
                }
            }
        } catch (_) { /* ignore */ }
    }

    window.ProofsStudio = {
        mount,
        openProof,
        renderDiagram,
        renderExplorer,
    };
})();
