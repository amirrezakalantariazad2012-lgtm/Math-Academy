/**
 * mathlab_scenes.js — ۱۵ نقاشِ صحنهٔ اعلامی برای MathLab — راند ۱۰
 * امضای هر نقاش: (ctx, W, H, cfg, step, N, P, fa)
 *   step = اندیس گام جاری (۰-مبنا)، N = تعداد گام‌ها، P = پالت تم، fa = رقم فارسی.
 * همهٔ نقاش‌ها بخشنده‌اند: هر فیلد cfg غایب → پیش‌فرض امن.
 * قانون آشکارسازی (راند ۱۳): آشکارسازیِ «تناسبی» — با هر گام بخشِ بیشتری از هر
 * فهرست پیدا می‌شود و در گام آخر همهٔ آیتم‌ها دیده می‌شوند (reveal(len, step)).
 */
(function () {
    'use strict';
    const S = {};
    const TAU = Math.PI * 2;

    /* راند ۱۳: رقم‌نویسی فارسی — قبلاً «fa» تعریف نشده بود و ۶۴ بوم از ۱۵۰
       در گام آخر با ReferenceError از کار می‌افتاد! */
    const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
    const fa = (n) => String(n)
        .replace(/[0-9]/g, (d) => FA_DIGITS[+d])
        .replace(/\./g, '٫')
        .replace(/-/g, '−');

    /* راند ۱۳: آشکارسازی تناسبی — با هر گام بخشِ بیشتری از هر فهرست پیدا می‌شود
       و «همهٔ» آیتم‌ها تا گام آخر دیده می‌شوند (قبلاً فقط i < step و هر لیستِ
       بلندتر از ۲ عضو هیچ‌وقت کامل نشان داده نمی‌شد). */
    let _N = 1;
    function reveal(len, step) {
        return Math.max(0, Math.ceil((len || 0) * (step + 1) / Math.max(_N, 1)));
    }

    /* راند ۱۱: بوم‌ها جهت‌پذیری درست فارسی/لاتین — جلوگیری از جابه‌جایی حروف
       («۴ جلو / ۲ بالا» دیگر «۴ جل۲ / ۲ بالا» نمی‌شود) */
    function setDir(ctx, txt) {
        try {
            ctx.direction = /[\u0600-\u06FF]/.test(String(txt)) ? 'rtl' : 'ltr';
        } catch (_) { /* مرورگرهای قدیمی */ }
    }
    function font(P, size, w) { return (w || 600) + ' ' + size + 'px Vazirmatn, Tahoma, sans-serif'; }
    function vis(i, step) { return i < step; }

    /* ═══ راند ۲۸: کسرِ پله‌ای روی بوم — «½» و «۴/۸» خام دیگر روی بوم دیده نمی‌شود ═══
       centerTxt متن را به توکن‌های متن/کسر می‌شکند و کسر را دو طبقه با خطِ میانی
       می‌کشد — خوانا، هم‌تراز با متن، و در هر صحنه‌ای (cap/lab/مارک‌ها) خودکار. */
    const SC_FRAC_UNI = { '½': [1, 2], '⅓': [1, 3], '⅔': [2, 3], '¼': [1, 4], '¾': [3, 4],
                          '⅕': [1, 5], '⅖': [2, 5], '⅗': [3, 5], '⅘': [4, 5], '⅙': [1, 6], '⅚': [5, 6],
                          '⅐': [1, 7], '⅛': [1, 8], '⅜': [3, 8], '⅝': [5, 8], '⅞': [7, 8], '⅑': [1, 9] };
    function parseFracTokens(txt) {
        const out = [];
        const re = /[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅐⅛⅜⅝⅞⅑]|([۰-۹0-9]{1,3})\s*\/\s*([۰-۹0-9]{1,3})/g;
        const s = String(txt == null ? '' : txt);
        let last = 0, m;
        while ((m = re.exec(s)) !== null) {
            if (m.index > last) out.push({ t: 'txt', v: s.slice(last, m.index) });
            if (m[0].length === 1) {
                const nd = SC_FRAC_UNI[m[0]];
                out.push({ t: 'frac', n: String(nd[0]), d: String(nd[1]) });
            } else {
                out.push({ t: 'frac', n: m[1], d: m[2] });
            }
            last = m.index + m[0].length;
        }
        if (last < s.length) out.push({ t: 'txt', v: s.slice(last) });
        return out;
    }

    function centerTxt(ctx, P, txt, x, y, size, color, w) {
        const toks = parseFracTokens(txt);
        const hasFrac = toks.some(t => t.t === 'frac');
        if (!hasFrac) {
            setDir(ctx, txt);
            ctx.font = font(P, size, w); ctx.fillStyle = color || P.ink;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(txt, x, y);
            return;
        }
        /* چیدمان دستی توکن‌ها — عرض کل اندازه‌گیری و از مرکز پخش می‌شود */
        ctx.fillStyle = color || P.ink;
        const dims = toks.map(tk => {
            if (tk.t === 'txt') {
                ctx.font = font(P, size, w);
                return { wd: ctx.measureText(tk.v).width };
            }
            ctx.font = font(P, Math.max(9, Math.round(size * 0.68)), w);
            const nw = ctx.measureText(tk.n).width;
            const dw = ctx.measureText(tk.d).width;
            return { wd: Math.max(nw, dw) + 4, nw, dw };
        });
        const total = dims.reduce((a, d) => a + d.wd, 0);
        const rtl = /[\u0600-\u06FF]/.test(String(txt));
        let cursor = rtl ? (x + total / 2) : (x - total / 2);
        const idxs = toks.map((_, i) => i);
        if (rtl) idxs.reverse(); /* نخستین توکن منطقی در راست می‌نشیند */
        ctx.textBaseline = 'middle';
        idxs.forEach(i => {
            const tk = toks[i], dm = dims[i];
            if (tk.t === 'txt') {
                setDir(ctx, tk.v);
                ctx.font = font(P, size, w);
                ctx.textAlign = rtl ? 'right' : 'left';
                ctx.fillText(tk.v, cursor, y);
                cursor += rtl ? -dm.wd : dm.wd;
            } else {
                const cx = cursor + (rtl ? -dm.wd / 2 : dm.wd / 2);
                const fSize = Math.max(9, Math.round(size * 0.68));
                ctx.font = font(P, fSize, w);
                ctx.textAlign = 'center';
                try { ctx.direction = 'rtl'; } catch (_) {}
                ctx.fillText(tk.n, cx, y - size * 0.32);
                ctx.fillText(tk.d, cx, y + size * 0.36);
                ctx.strokeStyle = color || P.ink;
                ctx.lineWidth = Math.max(1, size * 0.055);
                ctx.beginPath();
                ctx.moveTo(cx - dm.wd / 2 + 1, y + 1);
                ctx.lineTo(cx + dm.wd / 2 - 1, y + 1);
                ctx.stroke();
                cursor += rtl ? -dm.wd : dm.wd;
            }
        });
    }

    function arrow(ctx, P, x1, y1, x2, y2, color, wgt) {
        ctx.strokeStyle = color || P.a; ctx.fillStyle = color || P.a; ctx.lineWidth = wgt || 2.4;
        /* راند ۲۸: درخشش ملایم پشت فلش‌ها — عمق بصری */
        ctx.save();
        ctx.shadowColor = color || P.a; ctx.shadowBlur = 7;
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        const a = Math.atan2(y2 - y1, x2 - x1);
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(x2 - 9 * Math.cos(a - 0.45), y2 - 9 * Math.sin(a - 0.45));
        ctx.lineTo(x2 - 9 * Math.cos(a + 0.45), y2 - 9 * Math.sin(a + 0.45));
        ctx.closePath(); ctx.fill();
        ctx.restore();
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

    /* ── ۱) محور اعداد ── */
    S.numline = function (ctx, W, H, cfg, step) {
        const min = cfg.min != null ? cfg.min : -10, max = cfg.max != null ? cfg.max : 10;
        const y = H * 0.55, x0 = 44, x1 = W - 44;
        const X = v => x0 + (v - min) / (max - min) * (x1 - x0);
        ctx.strokeStyle = P_().line; ctx.lineWidth = 2.2;
        arrow(ctx, P_(), x0 - 14, y, x1 + 8, y, P_().line, 2.2);
        const tickStep = cfg.tickStep || (max - min <= 20 ? 1 : 5);
        for (let v = Math.ceil(min / tickStep) * tickStep; v <= max; v += tickStep) {
            ctx.beginPath(); ctx.moveTo(X(v), y - 5); ctx.lineTo(X(v), y + 5); ctx.stroke();
            centerTxt(ctx, P_(), fa(v), X(v), y + 20, 12, P_().sub);
        }
        ctx.beginPath(); ctx.arc(X(0), y, 4, 0, TAU); ctx.fillStyle = P_().ink; ctx.fill();
        (cfg.marks || []).forEach((m, i) => {
            if (i >= reveal((cfg.marks || []).length, step)) return;
            const mCol = m.c === 'b' ? P_().b : m.c === 'c' ? P_().c : P_().a;
            /* راند ۲۸: نقطهٔ مارک با هالهٔ نور */
            ctx.save();
            ctx.shadowColor = mCol; ctx.shadowBlur = 10;
            ctx.beginPath(); ctx.arc(X(m.v), y, 8, 0, TAU);
            ctx.fillStyle = mCol; ctx.fill();
            ctx.restore();
            ctx.strokeStyle = P_().bg; ctx.lineWidth = 2; ctx.stroke();
            centerTxt(ctx, P_(), m.lab || fa(m.v), X(m.v), y - 22, 15, P_().ink, 700);
        });
        (cfg.hops || []).forEach((h2, i) => {
            if (i >= reveal((cfg.hops || []).length, step)) return;
            const yy = y - 14 - (h2.arc ? 26 : 0);
            arrow(ctx, P_(), X(h2.from), yy, X(h2.to), yy, h2.c === 'b' ? P_().b : P_().c, 2.6);
            centerTxt(ctx, P_(), h2.lab || '', (X(h2.from) + X(h2.to)) / 2, yy - 14, 13.5, h2.c === 'b' ? P_().b : P_().c, 700);
        });
        if (cfg.cap && step >= (cfg.capAt != null ? cfg.capAt : _N - 1)) {
            centerTxt(ctx, P_(), cfg.cap, W / 2, H - 22, 14.5, P_().ink, 700);
        }
    };

    /* ── ۲) ترازوی معادله ── */
    S.balance = function (ctx, W, H, cfg, step) {
        const ops = cfg.ops || [];
        const st = Math.min(step, ops.length);
        const state = st === 0 ? (cfg.init || { l: { x: 1, u: 4 }, r: { u: 4 } }) : ops[st - 1];
        const cx = W / 2, cy = H * 0.52;
        const tilt = state.tilt || 0;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(tilt * 0.12);
        ctx.fillStyle = P_().soft;
        roundRect(ctx, -W * 0.36, -16, W * 0.72, 26, 12); ctx.fill();
        ctx.strokeStyle = P_().line; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = P_().sub;
        ctx.fillRect(-7, 10, 14, cy * 0.62);
        ctx.beginPath(); ctx.moveTo(0, 10 + cy * 0.62); ctx.lineTo(-40, cy * 0.86); ctx.lineTo(40, cy * 0.86); ctx.closePath(); ctx.fill();
        function drawSide(xc, dir, side) {
            const b = side || { x: 0, u: 0 };
            /* راند ۱۳: بلوک‌های x از مرکز کفه به «بیرون» گسترش می‌یابند —
               قبلاً به سمت وسط ترازو رانده می‌شدند و با x≥۲ روی مرکز می‌افتادند */
            let xx = xc + dir * 26;
            for (let i = 0; i < (b.x || 0); i++) {
                ctx.fillStyle = P_().a; roundRect(ctx, xx - 15, -46, 30, 30, 7); ctx.fill();
                centerTxt(ctx, P_(), 'x', xx, -31, 15, '#fff', 700);
                xx += dir * 34;
            }
            xx = xc + dir * 26;
            for (let i = 0; i < (b.u || 0); i++) {
                ctx.fillStyle = P_().b; roundRect(ctx, xx - 11, -34, 22, 18, 5); ctx.fill();
                centerTxt(ctx, P_(), '۱', xx, -25, 11, '#5c3d00', 700);
                xx += dir * 25;
            }
        }
        drawSide(-W * 0.22, -1, state.l);
        drawSide(W * 0.22, 1, state.r);
        ctx.restore();
        if (state.cap) centerTxt(ctx, P_(), state.cap, cx, H - 20, 14.5, P_().ink, 700);
    };

    /* ── ۳) مدل مساحت ── */
    S.area = function (ctx, W, H, cfg, step) {
        const cx = W / 2, cy = H * 0.5;
        const uw = Math.min(W * 0.62 / (cfg.w || 4), (H * 0.58) / (cfg.h || 3), 56);
        const w = (cfg.w || 4) * uw, h = (cfg.h || 3) * uw;
        ctx.save(); ctx.translate(cx - w / 2, cy - h / 2);
        const shape = cfg.shape || 'rect';
        ctx.fillStyle = 'rgba(126, 192, 238, 0.25)';
        ctx.strokeStyle = P_().line; ctx.lineWidth = 2.2;
        ctx.beginPath();
        if (shape === 'tri') { ctx.moveTo(0, h); ctx.lineTo(w, h); ctx.lineTo(w * (cfg.skew || 0.35), 0); ctx.closePath(); }
        else if (shape === 'para') { ctx.moveTo(w * 0.18, h); ctx.lineTo(w, h); ctx.lineTo(w * 0.82, 0); ctx.lineTo(0, 0); ctx.closePath(); }
        else if (shape === 'trap') { ctx.moveTo(w * 0.15, h); ctx.lineTo(w * 0.85, h); ctx.lineTo(w, 0); ctx.lineTo(0, 0); ctx.closePath(); }
        else ctx.rect(0, 0, w, h);
        ctx.fill(); ctx.stroke();
        // شبکهٔ واحد
        ctx.strokeStyle = P_().grid; ctx.lineWidth = 1;
        for (let i = 1; i < (cfg.w || 4); i++) { ctx.beginPath(); ctx.moveTo(i * uw, 0); ctx.lineTo(i * uw, h); ctx.stroke(); }
        for (let j = 1; j < (cfg.h || 3); j++) { ctx.beginPath(); ctx.moveTo(0, j * uw); ctx.lineTo(w, j * uw); ctx.stroke(); }
        // نیم‌سازی مثلث → متوازی‌الاضلاع (گام دوم)
        if (shape === 'tri' && cfg.copy && step >= 1) {
            ctx.setLineDash([6, 6]);
            ctx.strokeStyle = P_().b; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(0, h); ctx.lineTo(w * (1 - (cfg.skew || 0.35)), 0); ctx.lineTo(w, 0); ctx.closePath(); ctx.stroke();
            ctx.setLineDash([]);
        }
        ctx.restore();
        const lab = cfg.labs || {};
        if (lab.w) centerTxt(ctx, P_(), lab.w, cx, cy + h / 2 + 20, 14, P_().a, 700);
        if (lab.h) centerTxt(ctx, P_(), lab.h, cx - w / 2 - 24, cy, 14, P_().a, 700);
        (cfg.notes || []).forEach((n, i) => { if (i < reveal((cfg.notes || []).length, step)) centerTxt(ctx, P_(), n, cx, 24 + i * 22, 14.5, P_().ink, 700); });
        if (cfg.formula && step >= (cfg.formulaAt != null ? cfg.formulaAt : _N - 1)) {
            centerTxt(ctx, P_(), cfg.formula, cx, H - 20, 16, P_().c, 700);
        }
    };

    /* ── ۴) شکل زاویه‌ای (مثلث/خط‌های موازی/زاویه‌های متقابل) ── */
    S.angle = function (ctx, W, H, cfg, step) {
        const cx = W / 2, cy = H * 0.54, R = Math.min(W, H) * 0.30;
        const type = cfg.type || 'triangle';
        ctx.strokeStyle = P_().line; ctx.lineWidth = 2.4;
        if (type === 'triangle') {
            const A = { x: cx, y: cy - R }, B = { x: cx - R * 1.15, y: cy + R * 0.7 }, C = { x: cx + R * 1.15, y: cy + R * 0.7 };
            ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.lineTo(C.x, C.y); ctx.closePath(); ctx.stroke();
            const angs = cfg.angles || [{ v: 60, c: 'a', lab: '۶۰°' }, { v: 60, c: 'b', lab: '۶۰°' }, { v: 60, c: 'c', lab: '۶۰°' }];
            [[A, B, C], [B, C, A], [C, A, B]].forEach((tri, i) => {
                if (i >= reveal(3, step)) return;
                const [V, P1, P2] = tri;
                const a1 = Math.atan2(P1.y - V.y, P1.x - V.x), a2 = Math.atan2(P2.y - V.y, P2.x - V.x);
                ctx.beginPath();
                ctx.arc(V.x, V.y, 24, Math.min(a1, a2), Math.max(a1, a2));
                ctx.strokeStyle = P_()[angs[i].c] || P_().a; ctx.lineWidth = 3.4; ctx.stroke();
                const mid = (a1 + a2) / 2;
                centerTxt(ctx, P_(), angs[i].lab, V.x + Math.cos(mid) * 44, V.y + Math.sin(mid) * 44, 13.5, P_()[angs[i].c] || P_().a, 700);
            });
            if (cfg.cap && step >= Math.min(3, _N - 1)) centerTxt(ctx, P_(), cfg.cap, cx, H - 20, 15, P_().c, 700);
        } else if (type === 'parallel') {
            const y1 = cy - R * 0.55, y2 = cy + R * 0.55;
            ctx.beginPath(); ctx.moveTo(cx - R * 1.4, y1); ctx.lineTo(cx + R * 1.4, y1); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(cx - R * 1.4, y2); ctx.lineTo(cx + R * 1.4, y2); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(cx - R * 0.9, y2 + R * 0.5); ctx.lineTo(cx + R * 0.9, y1 - R * 0.5); ctx.stroke();
            const pairs = cfg.pairs || [[52, 'a'], [52, 'b']];
            [['a', cx + R * 0.55, y1, 1], ['b', cx + R * 0.55, y2, -1]].forEach((pp, i) => {
                if (i >= reveal(2, step)) return;
                ctx.beginPath(); ctx.arc(pp[1], pp[2] - pp[3] * 14, 13, 0, TAU);
                ctx.strokeStyle = P_()[pairs[i][1]] || P_().a; ctx.lineWidth = 3; ctx.stroke();
                centerTxt(ctx, P_(), fa(pairs[i][0]) + '°', pp[1], pp[2] - pp[3] * 14, 11.5, P_()[pairs[i][1]] || P_().a, 700);
            });
            if (cfg.cap && step >= Math.min(2, _N - 1)) centerTxt(ctx, P_(), cfg.cap, cx, H - 20, 15, P_().c, 700);
        } else { // around — زاویه‌های دور یک نقطه
            const angs = cfg.angles || [{ v: 120, c: 'a', lab: '۱۲۰°' }, { v: 130, c: 'b', lab: '۱۳۰°' }, { v: 110, c: 'c', lab: '۱۱۰°' }];
            let a0 = -Math.PI / 2;
            angs.forEach((an, i) => {
                const a1 = a0 + (an.v / 180) * Math.PI;
                if (i < reveal(angs.length, step)) {
                    ctx.beginPath(); ctx.moveTo(cx, cy);
                    ctx.arc(cx, cy, R * 0.8, a0, a1); ctx.closePath();
                    ctx.fillStyle = (P_()[an.c] || P_().a) + '44'; ctx.fill();
                    ctx.strokeStyle = P_()[an.c] || P_().a; ctx.lineWidth = 2.4; ctx.stroke();
                    const m = (a0 + a1) / 2;
                    centerTxt(ctx, P_(), an.lab, cx + Math.cos(m) * R * 0.5, cy + Math.sin(m) * R * 0.5, 12.5, P_().ink, 700);
                }
                a0 = a1;
            });
            if (cfg.cap && step >= Math.min(angs.length, _N - 1)) centerTxt(ctx, P_(), cfg.cap, cx, H - 20, 15, P_().c, 700);
        }
    };

    /* ── ۵) دایرهٔ کسر ── */
    S.pie = function (ctx, W, H, cfg, step) {
        const cx = W / 2, cy = H * 0.52, R = Math.min(W, H) * 0.32;
        const parts = cfg.parts || 4;
        const fills = cfg.fills || [];
        let acc = 0;
        for (let i = 0; i < parts; i++) {
            const a0 = -Math.PI / 2 + i * TAU / parts, a1 = a0 + TAU / parts;
            ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, a0, a1); ctx.closePath();
            const filled = i < (fills[0] || 0) && step >= 1;
            ctx.fillStyle = filled ? 'rgba(124, 232, 181, 0.55)' : 'rgba(148, 187, 226, 0.15)';
            ctx.fill(); ctx.strokeStyle = P_().line; ctx.lineWidth = 2; ctx.stroke();
        }
        (cfg.caps || []).forEach((c, i) => { if (i < reveal((cfg.caps || []).length, step)) centerTxt(ctx, P_(), c, cx, H - 26 - ((cfg.caps.length - 1 - i) * 20), 14.5, P_().ink, 700); });
        if (cfg.title) centerTxt(ctx, P_(), cfg.title, cx, 24, 15, P_().ink, 700);
    };

    /* ── ۶) میله‌ها (نسبت/درصد/آمار) ── */
    S.bars = function (ctx, W, H, cfg, step) {
        const rows = cfg.rows || [];
        const max = cfg.max || Math.max.apply(null, rows.map(r => r.v)) || 1;
        const bw = Math.min(64, (W - 120) / Math.max(rows.length, 1) - 18);
        const base = H - 46, top = 48;
        ctx.strokeStyle = P_().line; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(40, base); ctx.lineTo(W - 30, base); ctx.stroke();
        rows.forEach((r, i) => {
            if (i >= reveal(rows.length, step)) return;
            const x = 62 + i * (bw + 26);
            const hh = (r.v / max) * (base - top);
            ctx.fillStyle = P_()[r.c] || P_().a;
            roundRect(ctx, x - bw / 2, base - hh, bw, hh, 8); ctx.fill();
            centerTxt(ctx, P_(), fa(r.v), x, base - hh - 14, 14, P_().ink, 700);
            centerTxt(ctx, P_(), r.lab, x, base + 18, 12.5, P_().sub);
        });
        if (cfg.cap && step >= Math.min(rows.length, _N - 1)) centerTxt(ctx, P_(), cfg.cap, W / 2, 24, 14.5, P_().ink, 700);
    };

    /* ── ۷) شبکهٔ نقطه‌ای (توان/ضرب/الگو) ── */
    S.grid = function (ctx, W, H, cfg, step) {
        const rows = cfg.rows || 3, cols = cfg.cols || 4;
        const cx = W / 2, cy = H * 0.5;
        const cell = Math.min(W * 0.6 / cols, H * 0.56 / rows, 44);
        const w = cols * cell, h = rows * cell;
        const upto = cfg.upTo != null ? cfg.upTo : rows * cols;
        let k = 0;
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
            const x = cx - w / 2 + c * cell, y = cy - h / 2 + r * cell;
            k++;
            const on = k <= upto && k <= step * (cfg.perStep || 1) + (cfg.base || 0);
            ctx.strokeStyle = P_().line; ctx.lineWidth = 1.6;
            roundRect(ctx, x + 3, y + 3, cell - 6, cell - 6, 6);
            if (on) { ctx.fillStyle = (r + c) % 2 ? 'rgba(255, 214, 120, 0.5)' : 'rgba(126, 192, 238, 0.42)'; ctx.fill(); }
            ctx.stroke();
            if (cell > 30) centerTxt(ctx, P_(), fa(k), x + cell / 2, y + cell / 2, 12, P_().sub);
        }
        (cfg.notes || []).forEach((n, i) => { if (i < reveal((cfg.notes || []).length, step)) centerTxt(ctx, P_(), n, cx, H - 24 - ((cfg.notes.length - 1 - i) * 20), 14.5, P_().ink, 700); });
        if (cfg.cap && step >= (cfg.capAt || 1)) centerTxt(ctx, P_(), cfg.cap, cx, 24, 15, P_().c, 700);
    };

    /* ── ۸) صفحهٔ مختصات (نقطه/بردار/خط) ── */
    S.coord = function (ctx, W, H, cfg, step) {
        const min = cfg.min != null ? cfg.min : -6, max = cfg.max != null ? cfg.max : 6;
        const ox = W / 2, oy = H / 2, u = Math.min(W, H) / (max - min + 1.6);
        const X = v => ox + v * u, Y = v => oy - v * u;
        ctx.strokeStyle = P_().grid; ctx.lineWidth = 1;
        for (let v = Math.ceil(min); v <= max; v++) {
            ctx.beginPath(); ctx.moveTo(X(v), Y(min)); ctx.lineTo(X(v), Y(max)); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(X(min), Y(v)); ctx.lineTo(X(max), Y(v)); ctx.stroke();
        }
        ctx.strokeStyle = P_().line; ctx.lineWidth = 2;
        arrow(ctx, P_(), X(min) - 6, oy, X(max) + 10, oy, P_().line, 2);
        /* راند ۱۳: پیکان محور y باید به سمت مثبت (بالا) باشد — قبلاً رو به پایین بود! */
        arrow(ctx, P_(), ox, Y(min) + 10, ox, Y(max) - 6, P_().line, 2);
        (cfg.pts || []).forEach((p, i) => {
            if (i >= reveal((cfg.pts || []).length, step)) return;
            ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), 7, 0, TAU);
            ctx.fillStyle = P_()[p.c] || P_().a; ctx.fill();
            ctx.strokeStyle = P_().bg; ctx.lineWidth = 2; ctx.stroke();
            centerTxt(ctx, P_(), p.lab || '(' + fa(p.x) + ',' + fa(p.y) + ')', X(p.x), Y(p.y) - 17, 12.5, P_()[p.c] || P_().a, 700);
        });
        (cfg.vecs || []).forEach((v2, i) => {
            if (i >= reveal((cfg.vecs || []).length, step)) return;
            arrow(ctx, P_(), X(v2.x), Y(v2.y), X(v2.x + v2.dx), Y(v2.y + v2.dy), P_()[v2.c] || P_().b, 3);
            centerTxt(ctx, P_(), v2.lab || '', X(v2.x + v2.dx / 2) + 16, Y(v2.y + v2.dy / 2) - 12, 13, P_()[v2.c] || P_().b, 700);
        });
        if (cfg.line) {
            const L = cfg.line; // {m, b} y = m x + b
            const xA = min + 0.4, xB = max - 0.4;
            ctx.strokeStyle = P_().c; ctx.lineWidth = 2.6;
            ctx.beginPath(); ctx.moveTo(X(xA), Y(L.m * xA + L.b)); ctx.lineTo(X(xB), Y(L.m * xB + L.b)); ctx.stroke();
        }
        if (cfg.cap && step >= (cfg.capAt || 1)) centerTxt(ctx, P_(), cfg.cap, W / 2, H - 18, 14.5, P_().ink, 700);
    };

    /* ── ۹) مکعب‌چینی حجم ── */
    S.cube = function (ctx, W, H, cfg, step) {
        const l = cfg.l || 3, w2 = cfg.w || 2, h = cfg.h || 2;
        const cx = W / 2, cy = H * 0.56;
        const u = Math.min(W * 0.52 / (l + w2 * 0.5), H * 0.6 / (h + 0.7), 42);
        const layers = cfg.fillLayers != null ? Math.min(cfg.fillLayers, step) : h;
        const dx = u * 0.5, dy = u * 0.3;
        function cubeAt(x, y, z, on) {
            const px = cx - (l * u) / 2 + x * u + (w2 - 1 - y) * dx;
            const py = cy + h * u * 0.5 - z * u - (w2 - 1 - y) * dy;
            const col = on ? (z % 2 ? 'rgba(255, 214, 120, 0.55)' : 'rgba(126, 192, 238, 0.45)') : 'rgba(148, 187, 226, 0.10)';
            ctx.fillStyle = col; ctx.strokeStyle = P_().line; ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(px, py - u); ctx.lineTo(px + u, py - u); ctx.lineTo(px + u, py); ctx.lineTo(px, py); ctx.closePath();
            ctx.fill(); ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(px + u, py - u); ctx.lineTo(px + u + dx, py - u - dy); ctx.lineTo(px + u + dx, py - dy); ctx.lineTo(px + u, py); ctx.closePath();
            ctx.fill(); ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(px, py - u); ctx.lineTo(px + dx, py - u - dy); ctx.lineTo(px + u + dx, py - u - dy); ctx.lineTo(px + u, py - u); ctx.closePath();
            ctx.fill(); ctx.stroke();
        }
        for (let z = 0; z < h; z++) for (let y = 0; y < w2; y++) for (let x = 0; x < l; x++) {
            cubeAt(x, y, z, z < layers);
        }
        (cfg.notes || []).forEach((n, i) => { if (i < reveal((cfg.notes || []).length, step)) centerTxt(ctx, P_(), n, cx, 24 + i * 20, 14, P_().ink, 700); });
        if (cfg.formula && step >= (cfg.formulaAt != null ? cfg.formulaAt : 2)) centerTxt(ctx, P_(), cfg.formula, cx, H - 18, 15.5, P_().c, 700);
    };

    /* ── ۱۰) درخت شمارش ── */
    S.tree = function (ctx, W, H, cfg, step) {
        const levels = cfg.levels || [{ lab: 'نوشیدنی', opts: ['چای', 'آب'] }, { lab: 'شیرینی', opts: ['کیک', 'بیسکویت'] }];
        const cx0 = W * 0.16, cy = H * 0.5;
        const colW = (W - cx0 - 60) / Math.max(levels.length, 1);
        let leafPaths = [['']];
        levels.forEach((lv, li) => {
            if (li >= reveal(levels.length, step)) return;
            const nPath = leafPaths.length;
            const spread = Math.min(H * 0.78, 46 * Math.pow(levels[li].opts.length, levels.length - li - 1) * 1.2);
            const next = [];
            leafPaths.forEach((path, pi) => {
                const py = cy + (pi - (nPath - 1) / 2) * (spread / Math.max(nPath, 1));
                levels[li].opts.forEach((o, oi) => {
                    const nPath2 = levels[li].opts.length;
                    const ny = py + (oi - (nPath2 - 1) / 2) * (spread / nPath / nPath2 * 1.35);
                    const nx = cx0 + (li + 1) * colW;
                    arrow(ctx, P_(), cx0 + li * colW + 8, py, nx - 8, ny, P_().soft, 1.6);
                    centerTxt(ctx, P_(), o, nx - 4, ny - 13, 12.5, P_()[li % 2 ? 'c' : 'a'], 700);
                    next.push(path.concat([o]));
                });
            });
            centerTxt(ctx, P_(), lv.lab, cx0 + li * colW + 4, 24, 13, P_().sub, 700);
            leafPaths = next.length ? next : leafPaths;
        });
        if (cfg.cap && step >= Math.min(levels.length, _N - 1)) {
            centerTxt(ctx, P_(), cfg.cap, W / 2, H - 18, 15, P_().b, 700);
        }
    };

    /* ── ۱۱) نمودار آمار ── */
    S.chart = function (ctx, W, H, cfg, step) {
        const data = cfg.data || [];
        const max = cfg.max || Math.max.apply(null, data.map(d => d.v)) || 1;
        if ((cfg.type || 'bar') === 'bar') { S.bars(ctx, W, H, { rows: data, max, cap: cfg.cap }, step); return; }
        const cx = W / 2, cy = H * 0.52, R = Math.min(W, H) * 0.30;
        const tot = data.reduce((s, d) => s + d.v, 0) || 1;
        let a0 = -Math.PI / 2;
        data.forEach((d, i) => {
            const a1 = a0 + (d.v / tot) * TAU;
            if (i < reveal(data.length, step)) {
                ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, a0, a1); ctx.closePath();
                ctx.fillStyle = (P_()[d.c] || P_().a) + 'aa'; ctx.fill();
                ctx.strokeStyle = P_().bg; ctx.lineWidth = 2; ctx.stroke();
                const m = (a0 + a1) / 2;
                centerTxt(ctx, P_(), d.lab, cx + Math.cos(m) * R * 0.62, cy + Math.sin(m) * R * 0.62, 12, P_().ink, 700);
            }
            a0 = a1;
        });
        if (cfg.cap && step >= Math.min(data.length, _N - 1)) centerTxt(ctx, P_(), cfg.cap, cx, H - 16, 14, P_().ink, 700);
    };

    /* ── ۱۲) کاشی‌های جبری ── */
    S.tiles = function (ctx, W, H, cfg, step) {
        const states = cfg.states || [{ x: 1, u: 3, cap: 'شروع' }];
        const st = states[Math.min(step, states.length - 1)] || states[0];
        const cx = W / 2, cy = H * 0.48;
        const uS = Math.min(46, (W * 0.4) / Math.max(st.x || 1, 1));
        let xx = cx - ((st.x || 0) * (uS + 8) + (st.u || 0) * 30) / 2;
        for (let i = 0; i < (st.x || 0); i++) {
            ctx.fillStyle = P_().a; roundRect(ctx, xx, cy - uS / 2, uS, uS, 8); ctx.fill();
            ctx.strokeStyle = P_().bg; ctx.lineWidth = 2; ctx.stroke();
            centerTxt(ctx, P_(), 'x', xx + uS / 2, cy, 17, '#fff', 700);
            xx += uS + 8;
        }
        for (let i = 0; i < (st.u || 0); i++) {
            ctx.fillStyle = P_().b; roundRect(ctx, xx, cy - 13, 24, 26, 6); ctx.fill();
            ctx.strokeStyle = P_().bg; ctx.lineWidth = 2; ctx.stroke();
            centerTxt(ctx, P_(), '۱', xx + 12, cy, 12, '#5c3d00', 700);
            xx += 30;
        }
        if (st.rhs != null) centerTxt(ctx, P_(), '= ' + fa(st.rhs), cx + W * 0.30, cy, 17, P_().ink, 700);
        if (st.cap) centerTxt(ctx, P_(), st.cap, cx, H - 20, 14.5, P_().ink, 700);
    };

    /* ── ۱۳) اویلر/مجموعه‌ها ── */
    S.venn = function (ctx, W, H, cfg, step) {
        const cx = W / 2, cy = H * 0.52, R = Math.min(W, H) * 0.28;
        /* راند ۱۳: حالت تک‌مجموعه‌ای — فقط دایرهٔ A وسط بوم (برای «مجموعه و عضو») */
        const single = !!cfg.single;
        const dx = single ? 0 : R * 0.55;
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = P_().a; ctx.fillStyle = 'rgba(126, 192, 238, 0.10)';
        ctx.beginPath(); ctx.arc(cx - dx, cy, R, 0, TAU); ctx.fill(); ctx.stroke();
        if (!single) {
            ctx.strokeStyle = P_().b; ctx.fillStyle = 'rgba(255, 214, 120, 0.10)';
            ctx.beginPath(); ctx.arc(cx + dx, cy, R, 0, TAU); ctx.fill(); ctx.stroke();
        }
        centerTxt(ctx, P_(), cfg.sa || 'A', cx - dx - R * 0.8, cy - R * 0.8, 15, P_().a, 700);
        if (!single) centerTxt(ctx, P_(), cfg.sb || 'B', cx + dx + R * 0.8, cy - R * 0.8, 15, P_().b, 700);
        const nums = cfg.n || { a: 8, ab: 3, b: 6, out: 3 };
        const vReveal = reveal(single ? 2 : 4, step);
        if (0 < vReveal) centerTxt(ctx, P_(), fa(nums.a), cx - dx - (single ? 0 : R * 0.35), cy, 16, P_().ink, 700);
        if (!single && 1 < vReveal) centerTxt(ctx, P_(), fa(nums.ab), cx, cy, 16, P_().c, 700);
        if (!single && 2 < vReveal) centerTxt(ctx, P_(), fa(nums.b), cx + dx + R * 0.35, cy, 16, P_().ink, 700);
        if (nums.out != null && (single ? 1 : 3) < vReveal) centerTxt(ctx, P_(), fa(nums.out), cx + W * 0.36, cy - R, 13, P_().sub);
        (cfg.caps || []).forEach((c, i) => { if (i < reveal((cfg.caps || []).length, step)) centerTxt(ctx, P_(), c, cx, H - 26 - ((cfg.caps.length - 1 - i) * 18), 13.5, P_().ink, 700); });
        if (cfg.cap && step >= (cfg.capAt != null ? cfg.capAt : Math.min(3, _N - 1))) centerTxt(ctx, P_(), cfg.cap, cx, 24, 14.5, P_().c, 700);
    };

    /* ── ۱۴) دایره (محیط/زاویهٔ مرکزی) ── */
    S.circle = function (ctx, W, H, cfg, step) {
        const cx = W / 2, cy = H * 0.53, R = Math.min(W, H) * 0.30;
        ctx.strokeStyle = P_().a; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
        ctx.fillStyle = 'rgba(126, 192, 238, 0.08)'; ctx.fill();
        ctx.strokeStyle = P_().line; ctx.lineWidth = 2;
        if (step >= 1 || !cfg.stepsOnly) {
            ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + R, cy); ctx.stroke();
            centerTxt(ctx, P_(), cfg.rLab || 'r', cx + R / 2, cy + 16, 13, P_().ink, 700);
        }
        if (cfg.sector && vis(cfg.sectorAt != null ? cfg.sectorAt : 2, step)) {
            const a = (cfg.sector.a || 90) * Math.PI / 180;
            ctx.beginPath(); ctx.moveTo(cx, cy);
            ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + a); ctx.closePath();
            ctx.fillStyle = 'rgba(255, 214, 120, 0.4)'; ctx.fill();
            ctx.strokeStyle = P_().b; ctx.stroke();
            centerTxt(ctx, P_(), cfg.sector.lab || fa(cfg.sector.a) + '°', cx + Math.cos(-Math.PI / 2 + a / 2) * R * 0.55, cy + Math.sin(-Math.PI / 2 + a / 2) * R * 0.55, 12.5, P_().b, 700);
        }
        if (cfg.diam && vis(cfg.diamAt != null ? cfg.diamAt : 1, step)) {
            ctx.strokeStyle = P_().c; ctx.lineWidth = 2.4;
            ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.stroke();
            centerTxt(ctx, P_(), cfg.diam, cx, cy - 14, 13, P_().c, 700);
        }
        (cfg.caps || []).forEach((c, i) => { if (i < reveal((cfg.caps || []).length, step)) centerTxt(ctx, P_(), c, cx, H - 24 - ((cfg.caps.length - 1 - i) * 20), 14, P_().ink, 700); });
        if (cfg.cap && step >= (cfg.capAt != null ? cfg.capAt : Math.min(2, _N - 1))) centerTxt(ctx, P_(), cfg.cap, cx, 22, 14.5, P_().c, 700);
    };

    /* ── ۱۵) تبدیل‌های هندسی ── */
    S.transform = function (ctx, W, H, cfg, step) {
        const cx = W / 2, cy = H * 0.52, u = Math.min(W, H) / 9;
        const X = v => cx + v * u, Y = v => cy - v * u;
        ctx.strokeStyle = P_().grid; ctx.lineWidth = 1;
        for (let v = -4; v <= 4; v++) {
            ctx.beginPath(); ctx.moveTo(X(v), Y(-4)); ctx.lineTo(X(v), Y(4)); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(X(-4), Y(v)); ctx.lineTo(X(4), Y(v)); ctx.stroke();
        }
        const pts = cfg.pts || [[-3, -1], [-1, -1], [-2, 1]];
        const tf = cfg.tf || { type: 'translate', dx: 4, dy: 1 };
        ctx.strokeStyle = P_().a; ctx.fillStyle = 'rgba(126, 192, 238, 0.25)'; ctx.lineWidth = 2.4;
        ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))); ctx.closePath();
        if (step >= 1) { ctx.fill(); }
        ctx.stroke();
        if (step >= 1) {
            const img = pts.map(p => {
                if (tf.type === 'translate') return [p[0] + tf.dx, p[1] + tf.dy];
                if (tf.type === 'reflectX') return [p[0], -p[1]];
                if (tf.type === 'reflectY') return [-p[0], p[1]];
                const a = (tf.a || 90) * Math.PI / 180;
                return [p[0] * Math.cos(a) - p[1] * Math.sin(a), p[0] * Math.sin(a) + p[1] * Math.cos(a)];
            });
            ctx.strokeStyle = P_().b; ctx.fillStyle = 'rgba(255, 214, 120, 0.35)';
            ctx.beginPath(); img.forEach((p, i) => i ? ctx.lineTo(X(p[0]), Y(p[1])) : ctx.moveTo(X(p[0]), Y(p[1]))); ctx.closePath();
            ctx.fill(); ctx.stroke();
            pts.forEach((p, i) => arrow(ctx, P_(), X(p[0]), Y(p[1]), X(img[i][0]), Y(img[i][1]), P_().soft, 1.5));
        }
        if (cfg.cap && step >= 1) centerTxt(ctx, P_(), cfg.cap, W / 2, H - 18, 14.5, P_().c, 700);
    };

    /* ── فالبک امن ── */
    S.fallback = function (ctx, W, H, cfg, step, N, P) {
        centerTxt(ctx, P, cfg && cfg.cap || '', W / 2, H / 2, 15, P.ink, 700);
    };

    // حیلهٔ کوچک: پالت به‌صورت تنبل در هر فراخوانی از MathLab.pal می‌آید
    let _P = null;
    function P_() { return _P; }
    Object.keys(S).forEach(k => {
        const raw = S[k];
        S[k] = function (ctx, W, H, cfg, step, N, P, fa2) { _P = P; _N = (typeof N === 'number' && N > 0) ? N : 1; return raw(ctx, W, H, cfg, step, N, P, fa2); };
    });

    window.MathLabScenes = S;
})();
