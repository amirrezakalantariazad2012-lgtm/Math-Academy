/**
 * auth_fx.js — موتور افکت سنگین ریاضی برای صفحات ورود/ثبت‌نام (راند ۱۰)
 * بوم تمام‌صفحه پشت کارت: صور فلکی فرمول‌ها + هندسهٔ چرخان + ذرات متصل +
 * شهابِ فرمول + پارالاکس ماوس. کاملاً محلی و آفلاین؛ با prefers-reduced-motion
 * فقط یک فریم ثابت می‌کشد.
 */
(function () {
    'use strict';
    if (document.getElementById('auth-fx')) return;

    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const cv = document.createElement('canvas');
    cv.id = 'auth-fx';
    cv.setAttribute('aria-hidden', 'true');
    document.body.prepend(cv);
    const ctx = cv.getContext('2d');

    let W = 0, H = 0, DPR = 1;
    function resize() {
        DPR = Math.min(window.devicePixelRatio || 1, 2);
        W = window.innerWidth; H = window.innerHeight;
        cv.width = W * DPR; cv.height = H * DPR;
        cv.style.width = W + 'px'; cv.style.height = H + 'px';
        ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    }
    resize();

    /* ── موجودیت‌ها ─────────────────────────────────────────────── */

    const FORMULAS = [
        '∑', 'π', '√', '∞', '÷', '×', '±', 'Δ', 'θ', '≈', '∠', '⊥', '≠', '≤',
        'x²', 'a²+b²=c²', 'y=2x+1', '½', '¾', '3.14', '|x|', 'f(x)', 'n!', 'πr²',
        'A=b×h', '180°', 'x→∞', 'S=πd', 'V=a³', '%', '7×8'
    ];
    const GLYPH_COLORS = [
        'rgba(255, 214, 120, A)',  // طلایی
        'rgba(186, 230, 253, A)',  // آبی یخی
        'rgba(255, 255, 255, A)',  // سفید
        'rgba(167, 243, 208, A)'   // سبز نعنایی
    ];

    function rnd(a, b) { return a + Math.random() * (b - a); }
    function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }

    // لایهٔ ۱: فرمول‌های شناور (عمق ۰.۴ تا ۱)
    const formulas = [];
    for (let i = 0; i < 26; i++) {
        const depth = rnd(0.4, 1);
        formulas.push({
            t: pick(FORMULAS),
            x: Math.random(), y: Math.random(),
            s: rnd(15, 40) * depth + 8,
            vx: rnd(-0.02, 0.02) * depth,
            vy: rnd(-0.014, 0.014) * depth,
            rot: rnd(-0.5, 0.5), vr: rnd(-0.0012, 0.0012),
            a: rnd(0.35, 0.8) * depth,
            c: pick(GLYPH_COLORS), depth
        });
    }

    // لایهٔ ۲: هندسهٔ بزرگ کم‌رنگ (عمق ۰.۱۵) — مثلث، دایرهٔ شعاع‌دار، مربع قطر، نقاله
    const shapes = [
        { k: 'tri',  x: 0.14, y: 0.24, r: 110, rot: 0.3,  vr: 0.00035 },
        { k: 'circ', x: 0.86, y: 0.20, r: 95,  rot: 0,    vr: -0.0005 },
        { k: 'sq',   x: 0.85, y: 0.78, r: 85,  rot: 0.5,  vr: 0.00028 },
        { k: 'prot', x: 0.12, y: 0.80, r: 100, rot: 0,    vr: 0.0002 },
        { k: 'grid', x: 0.50, y: 0.90, r: 120, rot: 0,    vr: 0 },
        { k: 'tri',  x: 0.55, y: 0.10, r: 65,  rot: 1.2,  vr: -0.0004 }
    ];

    // لایهٔ ۳: ذرات متصل (صور فلکی)
    const dots = [];
    for (let i = 0; i < 42; i++) {
        dots.push({ x: Math.random(), y: Math.random(), vx: rnd(-0.0004, 0.0004), vy: rnd(-0.0004, 0.0004), r: rnd(1, 2.4) });
    }

    // شهاب فرمول
    let comet = null;
    function spawnComet() {
        if (!comet && Math.random() < 0.006) {
            comet = { t: pick(FORMULAS), x: -0.1, y: rnd(0.1, 0.6), v: rnd(0.004, 0.007), life: 1 };
        }
    }

    // پارالاکس ماوس
    let mx = 0, my = 0, tmx = 0, tmy = 0;
    window.addEventListener('pointermove', (e) => {
        tmx = (e.clientX / W - 0.5);
        tmy = (e.clientY / H - 0.5);
    }, { passive: true });

    /* ── نقاشی ──────────────────────────────────────────────────── */

    function strokeShape(k, x, y, r, rot) {
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rot);
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        ctx.setLineDash([7, 9]);
        if (k === 'tri') {
            ctx.beginPath();
            for (let i = 0; i < 3; i++) {
                const a = -Math.PI / 2 + i * 2 * Math.PI / 3;
                const px = Math.cos(a) * r, py = Math.sin(a) * r;
                i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
            }
            ctx.closePath(); ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = 'rgba(255, 214, 120, 0.9)';
            const a0 = -Math.PI / 2;
            ctx.beginPath(); ctx.arc(Math.cos(a0) * r, Math.sin(a0) * r, 3.4, 0, 7); ctx.fill();
        } else if (k === 'circ') {
            ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.stroke();
            ctx.setLineDash([]);
            ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(r * 0.92, -r * 0.4); ctx.stroke();
            ctx.fillStyle = 'rgba(186, 230, 253, 0.95)';
            ctx.font = '600 13px Vazirmatn, Tahoma, sans-serif';
            ctx.fillText('r', r * 0.42, -r * 0.3);
            ctx.beginPath(); ctx.arc(0, 0, 3.4, 0, 7); ctx.fill();
        } else if (k === 'sq') {
            ctx.strokeRect(-r * 0.8, -r * 0.8, r * 1.6, r * 1.6);
            ctx.beginPath(); ctx.moveTo(-r * 0.8, -r * 0.8); ctx.lineTo(r * 0.8, r * 0.8); ctx.stroke();
        } else if (k === 'prot') {
            ctx.beginPath(); ctx.arc(0, 0, r, Math.PI, 2 * Math.PI); ctx.stroke();
            ctx.setLineDash([]);
            for (let d = 0; d <= 180; d += 15) {
                const a = Math.PI + (d / 180) * Math.PI;
                ctx.beginPath();
                ctx.moveTo(Math.cos(a) * r * 0.94, Math.sin(a) * r * 0.94);
                ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
                ctx.stroke();
            }
            ctx.font = '600 12px Vazirmatn, Tahoma, sans-serif';
            ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
            ctx.fillText('180°', -18, -r - 8);
        } else if (k === 'grid') {
            const n = 5, cell = r / n;
            for (let i = 0; i <= n; i++) {
                ctx.beginPath(); ctx.moveTo(-r + i * cell, -r * 0.5); ctx.lineTo(-r + i * cell, r * 0.5); ctx.stroke();
                ctx.beginPath(); ctx.moveTo(-r, -r * 0.5 + i * cell * 0.5); ctx.lineTo(r, -r * 0.5 + i * cell * 0.5); ctx.stroke();
            }
        }
        ctx.restore();
    }

    let t0 = null;
    function frame(ts) {
        if (t0 === null) t0 = ts;
        const T = (ts - t0) / 1000;
        mx += (tmx - mx) * 0.04; my += (tmy - my) * 0.04;

        ctx.clearRect(0, 0, W, H);

        // هاله‌های نرم متحرک (aurora)
        const g1 = ctx.createRadialGradient(W * 0.2 + mx * 60, H * 0.25 + my * 60, 0, W * 0.2, H * 0.25, H * 0.75);
        g1.addColorStop(0, 'rgba(255, 224, 160, 0.10)');
        g1.addColorStop(1, 'rgba(255, 224, 160, 0)');
        ctx.fillStyle = g1; ctx.fillRect(0, 0, W, H);
        const g2 = ctx.createRadialGradient(W * 0.8 - mx * 60, H * 0.7 - my * 60, 0, W * 0.8, H * 0.7, H * 0.8);
        g2.addColorStop(0, 'rgba(140, 200, 255, 0.12)');
        g2.addColorStop(1, 'rgba(140, 200, 255, 0)');
        ctx.fillStyle = g2; ctx.fillRect(0, 0, W, H);

        // هندسهٔ بزرگ
        shapes.forEach(s => {
            s.rot += s.vr * 16;
            strokeShape(s.k, s.x * W - mx * 26, s.y * H - my * 26, s.r, s.rot);
        });

        // ذرات + خطوط اتصال
        dots.forEach(d => {
            d.x += d.vx; d.y += d.vy;
            if (d.x < 0 || d.x > 1) d.vx *= -1;
            if (d.y < 0 || d.y > 1) d.vy *= -1;
        });
        ctx.lineWidth = 0.7;
        for (let i = 0; i < dots.length; i++) {
            const a = dots[i], ax = a.x * W - mx * 46 * 0.5, ay = a.y * H - my * 46 * 0.5;
            for (let j = i + 1; j < dots.length; j++) {
                const b = dots[j], bx = b.x * W - mx * 46 * 0.5, by = b.y * H - my * 46 * 0.5;
                const dist = Math.hypot(ax - bx, ay - by);
                if (dist < 120) {
                    ctx.strokeStyle = 'rgba(255, 255, 255, ' + (0.16 * (1 - dist / 120)).toFixed(3) + ')';
                    ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
                }
            }
            ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
            ctx.beginPath(); ctx.arc(ax, ay, a.r, 0, 7); ctx.fill();
        }

        // فرمول‌های شناور
        formulas.forEach(f => {
            f.x += f.vx / 100; f.y += f.vy / 100;
            if (f.x < -0.08) f.x = 1.06; if (f.x > 1.06) f.x = -0.08;
            if (f.y < -0.06) f.y = 1.1;  if (f.y > 1.08) f.y = -0.06;
            f.rot += f.vr * 16;
            const x = f.x * W - mx * 46 * f.depth;
            const y = f.y * H - my * 46 * f.depth + Math.sin(T * 0.7 + x * 0.01) * 6;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(f.rot);
            ctx.font = '700 ' + f.s + 'px Vazirmatn, Tahoma, sans-serif';
            ctx.fillStyle = f.c.replace('A', f.a.toFixed(2));
            ctx.shadowColor = 'rgba(255, 255, 255, 0.35)';
            ctx.shadowBlur = 12;
            ctx.fillText(f.t, 0, 0);
            ctx.restore();
        });

        // شهاب فرمول
        spawnComet();
        if (comet) {
            comet.x += comet.v;
            comet.life -= 0.004;
            const cx = comet.x * W, cy = comet.y * H - my * 20;
            ctx.save();
            ctx.font = '700 22px Vazirmatn, Tahoma, sans-serif';
            const grad = ctx.createLinearGradient(cx - 140, cy, cx, cy);
            grad.addColorStop(0, 'rgba(255, 214, 120, 0)');
            grad.addColorStop(1, 'rgba(255, 214, 120, 0.85)');
            ctx.strokeStyle = grad; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(cx - 140, cy + 8); ctx.lineTo(cx, cy); ctx.stroke();
            ctx.fillStyle = 'rgba(255, 230, 170, 0.95)';
            ctx.shadowColor = 'rgba(255, 214, 120, 0.9)'; ctx.shadowBlur = 16;
            ctx.fillText(comet.t, cx, cy);
            ctx.restore();
            if (comet.x > 1.15 || comet.life <= 0) comet = null;
        }

        if (!reduced) requestAnimationFrame(frame);
    }

    window.addEventListener('resize', resize);
    if (reduced) { requestAnimationFrame(frame); } else { requestAnimationFrame(frame); }
})();
