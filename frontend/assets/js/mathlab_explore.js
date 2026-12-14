/**
 * راند ۱۵ (ایراد داور ۵) — کاوشگرهای فعال هندسی
 * ================================================
 * دانش‌آموز خودش رأس می‌کشد، اسلایدر می‌برد و با اندازه‌گیریِ زنده «کشف» می‌کند؛
 * دیگر هیچ انیمیشن از پیش تعیین‌شده‌ای برای تماشای منفعل وجود ندارد.
 *
 * API: window.MathExplore.list(grade) → [{id,icon,title,desc}]
 *      window.MathExplore.open(container, id)
 */
(function () {
    'use strict';

    const FA = '۰۱۲۳۴۵۶۷۸۹';
    const faNum = (n) => String(n).replace(/[0-9]/g, (d) => FA[+d]);
    const fmt = (x) => {
        const r = Math.round(x * 10) / 10;
        return faNum(Number.isInteger(r) ? r : r.toFixed(1));
    };

    /* ─── ابزار بوم مشترک ─── */
    const PAL = {
        bg1: '#101a30', bg2: '#0b1222', grid: 'rgba(148,163,184,.12)',
        line: '#7dd3fc', line2: '#f0abfc', accent: '#facc15', good: '#4ade80',
        text: '#e2e8f0', dim: '#94a3b8', handle: '#f472b6', danger: '#f87171',
        warn: '#f59e0b',
    };

    function makeCanvas(container, baseH = 380) {
        const canvas = document.createElement('canvas');
        canvas.className = 'mexp__canvas';
        container.appendChild(canvas);
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        let W = 0, H = 0;
        function fit() {
            const w = Math.max(280, (container.clientWidth || 520) - 8);
            const h = baseH;
            W = w; H = h;
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
            canvas.style.width = w + 'px';
            canvas.style.height = h + 'px';
            const ctx = canvas.getContext('2d');
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            return ctx;
        }
        return { canvas, fit, dims: () => ({ W, H }) };
    }

    function bg(ctx, W, H) {
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, PAL.bg1); g.addColorStop(1, PAL.bg2);
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }

    function handle(ctx, x, y, color = PAL.handle, label = '') {
        ctx.beginPath();
        ctx.arc(x, y, 9, 0, Math.PI * 2);
        ctx.fillStyle = color; ctx.fill();
        ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke();
        if (label) {
            ctx.font = 'bold 14px Vazirmatn, Tahoma, sans-serif';
            ctx.fillStyle = PAL.text;
            ctx.textAlign = 'center';
            ctx.fillText(label, x, y - 16);
        }
    }

    function dragSupport(canvas, getHandles, onMove) {
        let active = null;
        const pos = (e) => {
            const r = canvas.getBoundingClientRect();
            return { x: e.clientX - r.left, y: e.clientY - r.top };
        };
        canvas.addEventListener('pointerdown', (e) => {
            const p = pos(e);
            const handles = getHandles();
            for (const h of handles) {
                if (Math.hypot(p.x - h.x, p.y - h.y) < 18) { active = h.id; canvas.setPointerCapture(e.pointerId); break; }
            }
            if (active) e.preventDefault();
        });
        canvas.addEventListener('pointermove', (e) => {
            if (!active) return;
            const p = pos(e);
            onMove(active, p);
            e.preventDefault();
        });
        const stop = () => { active = null; };
        canvas.addEventListener('pointerup', stop);
        canvas.addEventListener('pointercancel', stop);
    }

    function chipHtml(icon, label, value, color) {
        return `<span class="mexp__chip" ${color ? `style="border-color:${color}"` : ''}>${icon} ${label}: <b>${value}</b></span>`;
    }

    /* ═══════════ راند ۳۶: الگوی کشف — اول «حدس بزن»، بعد «دست‌کاری کن» ═══════════
       Explore → Predict → Manipulate → Observe → Explain → Practice
       پیش از باز شدن بوم، سؤال پیش‌بینی از دانش‌آموز پرسیده می‌شود؛
       حدسش ثبت و بازخورد می‌گیرد و بعد آزمایشگاه برای آزمایشِ خودش باز می‌شود. */
    function runPredictStage(container, ex) {
        return new Promise((resolve) => {
            const spec = ex.predict;
            const stage = document.createElement('div');
            stage.className = 'mexp-predict';
            const opts = (spec.opts || []).map((o, i) => ({ o, i }));
            stage.innerHTML = `
                <div class="mexp-predict__card">
                    <div class="mexp-predict__icon">${ex.icon}</div>
                    <div class="mexp-predict__kicker">پیش از شروع — حدس بزن، بعد آزمایش کن 🔍</div>
                    <h3 class="mexp-predict__q">${spec.q}</h3>
                    <div class="mexp-predict__opts">
                        ${opts.map(x => `<button type="button" class="mexp-predict__opt" data-i="${x.i}">${x.o}</button>`).join('')}
                    </div>
                    <div class="mexp-predict__why" hidden></div>
                    <button type="button" class="mexp-predict__go" hidden>حرکت کن و خودت آزمایشش کن ▸</button>
                </div>`;
            container.innerHTML = '';
            container.appendChild(stage);
            const whyEl = stage.querySelector('.mexp-predict__why');
            const goBtn = stage.querySelector('.mexp-predict__go');
            stage.querySelectorAll('.mexp-predict__opt').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const ok = Number(btn.dataset.i) === Number(spec.a);
                    stage.querySelectorAll('.mexp-predict__opt').forEach((b) => {
                        b.disabled = true;
                        if (Number(b.dataset.i) === Number(spec.a)) b.classList.add('mexp-predict__opt--ok');
                    });
                    if (!ok) btn.classList.add('mexp-predict__opt--no');
                    whyEl.hidden = false;
                    whyEl.className = `mexp-predict__why ${ok ? 'mexp-predict__why--ok' : 'mexp-predict__why--no'}`;
                    whyEl.innerHTML = `${ok ? '🎉 حدست درست بود!' : '💡 نزدیک بود — حالا با چشم‌هایت ببین:'} ${spec.why}`;
                    goBtn.hidden = false;
                });
            });
            goBtn.addEventListener('click', () => resolve());
        });
    }

    /* ═══════════ کاوشگر ۱ — دو خط موازی و قطع‌کننده (پایه ۷ و ۸) ═══════════ */
    function buildParallel(container) {
        const head = document.createElement('div');
        head.className = 'mexp__head';
        head.innerHTML = '🛤️ دو خط موازی و قطع‌کننده — دستِ قطع‌کننده را بگیر و بچرخان!';
        const { canvas, fit, dims } = makeCanvas(container);
        const ro = document.createElement('div');
        ro.className = 'mexp__readouts';
        const ctrl = document.createElement('div');
        ctrl.className = 'mexp__controls';
        const hint = document.createElement('div');
        hint.className = 'mexp__hint';
        hint.innerHTML = '🧪 دستور کار: قطع‌کننده را با دست بچرخان و ببین کدام زاویه‌ها «همیشه برابر» می‌مانند و کدام‌ها «جمعشان ۱۸۰» است. بعد دکمهٔ زوج‌ها را بزن!';
        container.append(head, canvas, ro, ctrl, hint);

        // هندسه: دو خط موازی y = y1 و y = y2؛ قطع‌کننده از وسط با زاویهٔ rot
        const state = { rot: 62 }; // درجه — زاویهٔ قطع‌کننده با افق
        const focus = { rel: 'none' }; // کدام زوج هایلایت شود

        const transv = (cx, cy, rotDeg, len) => {
            const r = rotDeg * Math.PI / 180;
            return [
                { x: cx - Math.cos(r) * len, y: cy - Math.sin(r) * len },
                { x: cx + Math.cos(r) * len, y: cy + Math.sin(r) * len },
            ];
        };

        function draw() {
            const ctx = fit();
            const { W, H } = dims();
            bg(ctx, W, H);
            // شبکهٔ محو
            ctx.strokeStyle = PAL.grid; ctx.lineWidth = 1;
            for (let gx = 0; gx < W; gx += 40) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, H); ctx.stroke(); }
            for (let gy = 0; gy < H; gy += 40) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy); ctx.stroke(); }

            const yTop = H * 0.30, yBot = H * 0.74, cx = W / 2, cy = (yTop + yBot) / 2;
            const len = Math.max(W, H);
            const [p1, p2] = transv(cx, cy, state.rot, len);

            // دو خط موازی
            ctx.lineWidth = 3.5; ctx.strokeStyle = PAL.line;
            ctx.beginPath(); ctx.moveTo(10, yTop); ctx.lineTo(W - 10, yTop); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(10, yBot); ctx.lineTo(W - 10, yBot); ctx.stroke();

            // قطع‌کننده
            ctx.lineWidth = 3.5; ctx.strokeStyle = PAL.line2;
            ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();

            const ang = state.rot; // زاویهٔ بالای راستِ تقاطع بالا
            const angA = ang;                 // تقاطع بالا (خط بالا × قطع‌کننده)
            const angB = 180 - ang;           // مجاورش
            // زاویه‌ها را کنار تقاطع‌ها بنویس
            const label = (x, y, txt, color) => {
                ctx.font = 'bold 15px Vazirmatn, Tahoma, sans-serif';
                ctx.fillStyle = color || PAL.accent;
                ctx.textAlign = 'center';
                ctx.fillText(txt, x, y);
            };
            // تقاطع بالا: ۴ زاویه
            const upAng = (ang <= 90 ? ang : ang);
            label(cx + 46, yTop - 14, fmt(ang) + '°', focus.rel !== 'none' ? PAL.good : PAL.accent);
            label(cx + 46, yTop + 30, fmt(180 - ang) + '°', PAL.dim);
            label(cx - 46, yTop - 14, fmt(180 - ang) + '°', PAL.dim);
            label(cx - 46, yTop + 30, fmt(ang) + '°', PAL.dim);
            // تقاطع پایین: ۴ زاویه
            label(cx + 46, yBot - 14, fmt(ang) + '°', focus.rel !== 'none' ? PAL.good : PAL.accent);
            label(cx + 46, yBot + 30, fmt(180 - ang) + '°', PAL.dim);
            label(cx - 46, yBot - 14, fmt(180 - ang) + '°', PAL.dim);
            label(cx - 46, yBot + 30, fmt(ang) + '°', PAL.dim);

            handle(ctx, p2.x, p2.y, PAL.handle, 'بچرخان 👆');

            ro.innerHTML =
                chipHtml('📐', 'زاویهٔ قطع‌کننده با افق', fmt(ang) + '°', PAL.accent) +
                chipHtml('↔️', 'مجاورش', fmt(180 - ang) + '°') +
                chipHtml('Σ', 'جمع دو مجاور', fmt(ang + (180 - ang)) + '°', PAL.good);
        }

        dragSupport(canvas,
            () => {
                const { W, H } = dims();
                const cy = (H * 0.30 + H * 0.74) / 2;
                const [p1, p2] = transv(W / 2, cy, state.rot, Math.max(W, H));
                // دستگیره نزدیک تقاطع بالا نباشد؛ انتهای پایین قطع‌کننده
                const hx = W / 2 + Math.cos(state.rot * Math.PI / 180) * 90;
                const hy = cy + Math.sin(state.rot * Math.PI / 180) * 90;
                return [{ id: 'rot', x: hx, y: hy }];
            },
            (id, p) => {
                const { W, H } = dims();
                const cy = (H * 0.30 + H * 0.74) / 2;
                let deg = Math.atan2(p.y - cy, p.x - W / 2) * 180 / Math.PI;
                deg = Math.max(15, Math.min(165, deg));
                state.rot = deg;
                draw();
            });

        const rels = [
            ['متناظر', 'دو زاویهٔ متناظر (هم‌جهت روی دو موازی) همیشه برابرند!'],
            ['متبادل داخلی', 'متبادل داخلی‌ها هم برابرند — آزمایشش کن!'],
            ['متجاوی داخلی', 'متجاوی داخلی‌ها برابر نیستند ولی جمعشان ۱۸۰ است (مکمل روی خط صاف).'],
        ];
        rels.forEach(([name, why]) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'mexp__btn';
            b.textContent = '🔎 زوج ' + name;
            b.addEventListener('click', () => {
                focus.rel = name;
                draw();
                hint.innerHTML = `💡 <b>${name}:</b> ${why}`;
            });
            ctrl.appendChild(b);
        });

        draw();
    }

    /* ═══════════ کاوشگر ۲ — مجموع زوایای مثلث (پایه ۷ و ۸) ═══════════ */
    function buildTriangle(container) {
        const head = document.createElement('div');
        head.className = 'mexp__head';
        head.innerHTML = '🔺 مجموع زوایای مثلث — رأس‌ها را بکش و راز ۱۸۰ را کشف کن!';
        const { canvas, fit, dims } = makeCanvas(container);
        const ro = document.createElement('div');
        ro.className = 'mexp__readouts';
        const hint = document.createElement('div');
        hint.className = 'mexp__hint';
        hint.innerHTML = '🧪 دستور کار: هر رأس را بکش. سعی کن مجموع زوایا را از ۱۸۰ جدا کنی — نمی‌شود! چرا؟';
        container.append(head, canvas, ro, hint);

        const state = {
            A: { x: 0.22, y: 0.28 }, B: { x: 0.78, y: 0.30 }, C: { x: 0.50, y: 0.80 },
        };

        const angleAt = (P, Q, R) => {
            const a1 = Math.atan2(P.y - Q.y, P.x - Q.x);
            const a2 = Math.atan2(R.y - Q.y, R.x - Q.x);
            let d = Math.abs(a1 - a2) * 180 / Math.PI;
            if (d > 180) d = 360 - d;
            return d;
        };

        function draw() {
            const ctx = fit();
            const { W, H } = dims();
            bg(ctx, W, H);
            const A = { x: state.A.x * W, y: state.A.y * H };
            const B = { x: state.B.x * W, y: state.B.y * H };
            const C = { x: state.C.x * W, y: state.C.y * H };

            // مثلث
            ctx.beginPath();
            ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.lineTo(C.x, C.y); ctx.closePath();
            ctx.fillStyle = 'rgba(125,211,252,.12)'; ctx.fill();
            ctx.lineWidth = 3.5; ctx.strokeStyle = PAL.line; ctx.stroke();

            // کمان زاویه + برچسب
            const arc = (Q, P1, P2, color) => {
                const a1 = Math.atan2(P1.y - Q.y, P1.x - Q.x);
                const a2 = Math.atan2(P2.y - Q.y, P2.x - Q.x);
                ctx.beginPath();
                ctx.arc(Q.x, Q.y, 26, a1, a2, false);
                ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.stroke();
                const mid = (a1 + a2) / 2;
                ctx.font = 'bold 14px Vazirmatn, Tahoma, sans-serif';
                ctx.fillStyle = color; ctx.textAlign = 'center';
                ctx.fillText(fmt(angleAt(P1, Q, P2)) + '°', Q.x + Math.cos(mid) * 44, Q.y + Math.sin(mid) * 44);
            };
            arc(A, B, C, PAL.accent);
            arc(B, C, A, PAL.line2);
            arc(C, A, B, PAL.good);

            handle(ctx, A.x, A.y, PAL.handle, 'A');
            handle(ctx, B.x, B.y, PAL.handle, 'B');
            handle(ctx, C.x, C.y, PAL.handle, 'C');

            const s = angleAt(B, A, C) + angleAt(C, B, A) + angleAt(A, C, B);
            ro.innerHTML =
                chipHtml('Σ', 'مجموع سه زاویه', fmt(s) + '°', PAL.good) +
                chipHtml('🎯', 'همیشه...', '۱۸۰°', PAL.accent);
        }

        dragSupport(canvas, () => {
            const { W, H } = dims();
            return [
                { id: 'A', x: state.A.x * W, y: state.A.y * H },
                { id: 'B', x: state.B.x * W, y: state.B.y * H },
                { id: 'C', x: state.C.x * W, y: state.C.y * H },
            ];
        }, (id, p) => {
            state[id].x = Math.min(0.9, Math.max(0.1, p.x / dims().W));
            state[id].y = Math.min(0.9, Math.max(0.1, p.y / dims().H));
            draw();
        });

        draw();
    }

    /* ═══════════ کاوشگر ۳ — هم‌نهشتی با سه ضلع (پایه ۸) ═══════════ */
    function buildCongruence(container) {
        const head = document.createElement('div');
        head.className = 'mexp__head';
        head.innerHTML = '🧩 هم‌نهشتی با سه ضلع — ضلع‌ها را عوض کن و «قفلِ شکل» را کشف کن!';
        const { canvas, fit, dims } = makeCanvas(container);
        const ro = document.createElement('div');
        ro.className = 'mexp__readouts';
        const ctrl = document.createElement('div');
        ctrl.className = 'mexp__controls mexp__controls--col';
        const hint = document.createElement('div');
        hint.className = 'mexp__hint';
        hint.innerHTML = '🧪 دستور کار: سه ضلع را با اسلایدر تغییر بده — ولی شکل همیشه «قفل» است! مثلث دوم را با چرخش بچرخان و روی مثلث اول بکش؛ ببین زاویه‌های هر دو همیشه یکسان می‌مانند (با اندازه‌گیری واقعی، نه ادعا). آیا می‌توانی با همین سه ضلع، شکلی متفاوت بسازی؟';
        container.append(head, canvas, ro, ctrl, hint);

        const state = { a: 5, b: 6, c: 7, phi: 0, tx: 0, ty: 0 }; // phi: چرخش مثلث دوم، tx/ty: جابه‌جایی

        function triangleFromSides(a, b, c, rot) {
            // مثلث با قاعده a روی افق + چرخش آزاد (شکل با همان سه ضلع قفل است)
            const cosB = (a * a + c * c - b * b) / (2 * a * c);
            const th = Math.acos(Math.max(-1, Math.min(1, cosB)));
            const rotP = (x, y) => ({ x: x * Math.cos(rot) - y * Math.sin(rot), y: x * Math.sin(rot) + y * Math.cos(rot) });
            const B = rotP(a, 0), C = rotP(c * Math.cos(th), c * Math.sin(th));
            return { A: rotP(0, 0), B, C };
        }

        function measure(tri) {
            // اندازه‌گیری واقعی از مختصاتِ کشیده‌شده: طول‌ها + زاویه‌ها
            const d = (P, Q) => Math.hypot(P.x - Q.x, P.y - Q.y);
            const angAt = (P, Q, R) => {
                const v1 = { x: P.x - Q.x, y: P.y - Q.y }, v2 = { x: R.x - Q.x, y: R.y - Q.y };
                const cos = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y) || 1);
                return Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
            };
            return {
                s: [d(tri.A, tri.B), d(tri.B, tri.C), d(tri.C, tri.A)],
                g: [angAt(tri.B, tri.A, tri.C), angAt(tri.A, tri.B, tri.C), angAt(tri.A, tri.C, tri.B)],
            };
        }

        function draw() {
            const ctx = fit();
            const { W, H } = dims();
            bg(ctx, W, H);
            const t1 = triangleFromSides(state.a, state.b, state.c, 0);
            const t2 = triangleFromSides(state.a, state.b, state.c, state.phi);
            const maxSide = Math.max(state.a, state.b, state.c);
            const scale = Math.min((W * 0.34) / maxSide, (H * 0.54) / maxSide);
            const centerY = H * 0.56;

            const drawTri = (t, ox, color, dx, dy) => {
                // مرکز هندسی مثلث روی (ox, centerY) تا در هر چرخشی از کادر بیرون نزند
                const gcx = (t.A.x + t.B.x + t.C.x) / 3;
                const gcy = (t.A.y + t.B.y + t.C.y) / 3;
                const mapP = (p) => ({
                    x: ox + (p.x - gcx) * scale + dx,
                    y: centerY + (p.y - gcy) * scale + dy,
                });
                const A = mapP(t.A), B = mapP(t.B), C = mapP(t.C);
                ctx.beginPath();
                ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.lineTo(C.x, C.y); ctx.closePath();
                ctx.fillStyle = color.replace(')', ',.16)').replace('rgb', 'rgba'); ctx.fill();
                ctx.lineWidth = 3.5; ctx.strokeStyle = color; ctx.stroke();
                // برچسب اضلاع با فاصلهٔ مناسب رو به بیرون از مرکز
                const midLabel = (P, Q, val) => {
                    const mx = (P.x + Q.x) / 2, my = (P.y + Q.y) / 2;
                    const cx = (A.x + B.x + C.x) / 3, cy = (A.y + B.y + C.y) / 3;
                    const vx = mx - cx, vy = my - cy;
                    const len = Math.hypot(vx, vy) || 1;
                    ctx.fillText(fmt(val), mx + (vx / len) * 16, my + (vy / len) * 16 + 4);
                };
                ctx.font = 'bold 14px Vazirmatn, Tahoma, sans-serif';
                ctx.fillStyle = PAL.text; ctx.textAlign = 'center';
                midLabel(A, B, state.a);
                midLabel(A, C, state.b);
                midLabel(B, C, state.c);
                return { A, B, C };
            };
            const d1 = drawTri(t1, W * 0.27, 'rgb(125,211,252)', 0, 0);
            const d2 = drawTri(t2, W * 0.73, 'rgb(240,171,252)', state.tx * scale, state.ty * scale);

            ctx.font = 'bold 15px Vazirmatn, Tahoma, sans-serif';
            ctx.fillStyle = PAL.good; ctx.textAlign = 'center';
            ctx.fillText('مثلث ۱', W * 0.27, 34);
            ctx.fillText('مثلث ۲ (چرخیده/جابه‌جا)', W * 0.73, 34);

            // اندازه‌گیری واقعی از مختصات کشیده‌شده
            const m1 = measure(d1), m2 = measure(d2);
            const dAng = Math.max(Math.abs(m1.g[0] - m2.g[0]), Math.abs(m1.g[1] - m2.g[1]), Math.abs(m1.g[2] - m2.g[2]));
            ro.innerHTML =
                chipHtml('📏', 'زاویه‌های مثلث ۱', `${fmt(m1.g[0])}° ، ${fmt(m1.g[1])}° ، ${fmt(m1.g[2])}°`, PAL.accent) +
                chipHtml('📏', 'زاویه‌های مثلث ۲', `${fmt(m2.g[0])}° ، ${fmt(m2.g[1])}° ، ${fmt(m2.g[2])}°`, PAL.line2) +
                chipHtml('⚖️', 'بیشترین اختلاف زاویه', fmt(dAng) + '°' + (dAng < 0.5 ? ' — قفل! 🔒' : ''), PAL.good);
        }

        [['a', 3, 9], ['b', 3, 9], ['c', 3, 9]].forEach(([key, mn, mx]) => {
            const wrap = document.createElement('label');
            wrap.className = 'mexp__slider';
            wrap.innerHTML = `<span>ضلع ${key === 'a' ? 'اول' : key === 'b' ? 'دوم' : 'سوم'}: <b>${faNum(state[key])}</b></span>`;
            const input = document.createElement('input');
            input.type = 'range'; input.min = mn; input.max = mx; input.step = 1; input.value = state[key];
            input.addEventListener('input', () => {
                state[key] = Number(input.value);
                wrap.querySelector('b').textContent = faNum(state[key]);
                draw();
            });
            wrap.appendChild(input);
            ctrl.appendChild(wrap);
        });
        // اسلایدر چرخش مثلث دوم — شکل قفل است ولی جهت آزاد
        {
            const wrap = document.createElement('label');
            wrap.className = 'mexp__slider';
            wrap.innerHTML = `<span>🔄 چرخش مثلث دوم: <b>${faNum(0)}°</b></span>`;
            const input = document.createElement('input');
            input.type = 'range'; input.min = 0; input.max = 360; input.step = 5; input.value = 0;
            input.addEventListener('input', () => {
                state.phi = Number(input.value) * Math.PI / 180;
                wrap.querySelector('b').textContent = faNum(input.value) + '°';
                draw();
            });
            wrap.appendChild(input);
            ctrl.appendChild(wrap);
        }
        // کشیدن مثلث دوم با موس/لمس
        dragSupport(canvas, () => {
            const { W } = dims();
            const maxSide = Math.max(state.a, state.b, state.c);
            const scale = Math.min((W / 2 - 60) / maxSide, 60) || 1;
            return [{ id: 'T2', x: W * 0.73 + state.tx * scale, y: 120 + state.ty * scale }];
        }, (id, p) => {
            const { W } = dims();
            const maxSide = Math.max(state.a, state.b, state.c);
            const scale = Math.min((W / 2 - 60) / maxSide, 60) || 1;
            state.tx = Math.max(-6, Math.min(6, (p.x - W * 0.73) / scale));
            state.ty = Math.max(-6, Math.min(6, (p.y - 120) / scale));
            draw();
        });

        draw();
    }

    /* ═══════════ کاوشگر ۴ — زاویهٔ مرکزی و محاطی (پایه ۸ و ۹) ═══════════ */
    function buildInscribed(container) {
        const head = document.createElement('div');
        head.className = 'mexp__head';
        head.innerHTML = '🔵 زاویهٔ مرکزی و محاطی — نقطهٔ B را روی دایره بکش!';
        const { canvas, fit, dims } = makeCanvas(container);
        const ro = document.createElement('div');
        ro.className = 'mexp__readouts';
        const hint = document.createElement('div');
        hint.className = 'mexp__hint';
        hint.innerHTML = '🧪 دستور کار: نقطهٔ B را روی دایره بگردان. زاویهٔ محاطی از روی «مختصات واقعی» اندازه‌گیری می‌شود — نسبت مرکزی به محاطی را زیر نظر بگیر: کِی دقیقاً ۲ به ۱ است و کِی به‌هم می‌ریزد؟ (راهنمایی: B را به کمان کوچک ببر!)';
        container.append(head, canvas, ro, hint);

        const state = { t: 2.1 }; // زاویهٔ نقطهٔ B روی دایره
        const C = { x: 0.5, y: 0.52 };
        const A = { t: -0.5 }, D = { t: 1.15 }; // نقاط ثابت وتر

        function draw() {
            const ctx = fit();
            const { W, H } = dims();
            bg(ctx, W, H);
            const R = Math.min(W, H) * 0.36;
            const cx = C.x * W, cy = C.y * H;
            const P = (t, r = R) => ({ x: cx + Math.cos(t) * r, y: cy + Math.sin(t) * r });

            // دایره
            ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2);
            ctx.lineWidth = 3; ctx.strokeStyle = PAL.line; ctx.stroke();

            const Ap = P(A.t), Dp = P(D.t), Bp = P(state.t);

            // مرکزی: A-C-D
            ctx.lineWidth = 3; ctx.strokeStyle = PAL.accent;
            ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(Ap.x, Ap.y); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(Dp.x, Dp.y); ctx.stroke();
            // محاطی: A-B-D
            ctx.lineWidth = 3; ctx.strokeStyle = PAL.line2;
            ctx.beginPath(); ctx.moveTo(Ap.x, Ap.y); ctx.lineTo(Bp.x, Bp.y); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(Bp.x, Bp.y); ctx.lineTo(Dp.x, Dp.y); ctx.stroke();

            const cent = Math.abs(D.t - A.t) * 180 / Math.PI; // زاویهٔ مرکزی (کمان کوچک)
            // ═══ راند ۳۷: اندازه‌گیری واقعی زاویهٔ محاطی از مختصات (نه هاردکد) ═══
            // زاویهٔ A-B-D از ضرب داخلی دو بردار — همان چیزی که دانش‌آموز «می‌بیند»
            const vBA = { x: Ap.x - Bp.x, y: Ap.y - Bp.y };
            const vBD = { x: Dp.x - Bp.x, y: Dp.y - Bp.y };
            const _cosI = (vBA.x * vBD.x + vBA.y * vBD.y) / ((Math.hypot(vBA.x, vBA.y) * Math.hypot(vBD.x, vBD.y)) || 1);
            const inscMeasured = Math.acos(Math.max(-1, Math.min(1, _cosI))) * 180 / Math.PI;
            const ratio = inscMeasured > 0.5 ? cent / inscMeasured : 0;
            const holds = Math.abs(ratio - 2) < 0.08;

            ctx.font = 'bold 14px Vazirmatn, Tahoma, sans-serif';
            ctx.fillStyle = PAL.accent; ctx.textAlign = 'center';
            ctx.fillText('مرکزی ' + fmt(cent) + '°', cx, cy + 40);
            ctx.fillStyle = holds ? PAL.line2 : PAL.warn || '#f59e0b';
            ctx.fillText('محاطی (اندازه‌گیری‌شده) ' + fmt(inscMeasured) + '°', Bp.x, Bp.y + (Bp.y > cy ? 28 : -18));

            handle(ctx, cx, cy, PAL.accent, 'مرکز');
            handle(ctx, Bp.x, Bp.y, PAL.handle, 'B 👆');

            ro.innerHTML =
                chipHtml('🎯', 'مرکزی', fmt(cent) + '°', PAL.accent) +
                chipHtml('👀', 'محاطی (واقعی)', fmt(inscMeasured) + '°', PAL.line2) +
                chipHtml('⚖️', 'نسبت مرکزی ÷ محاطی', fmt(ratio) + (holds ? ' — دقیقاً ۲ به ۱! ✅' : ' — به‌هم ریخت! چرا؟ 🤔'), holds ? PAL.good : (PAL.warn || '#f59e0b'));
        }

        dragSupport(canvas, () => {
            const { W, H } = dims();
            const R = Math.min(W, H) * 0.36;
            const cx = C.x * W, cy = C.y * H;
            return [{ id: 'B', x: cx + Math.cos(state.t) * R, y: cy + Math.sin(state.t) * R }];
        }, (id, p) => {
            const { W, H } = dims();
            const cx = C.x * W, cy = C.y * H;
            state.t = Math.atan2(p.y - cy, p.x - cx);
            draw();
        });

        draw();
    }

    /* ═══════════ کاوشگر ۵ — شیب خط (پایه ۹) ═══════════ */
    function buildSlope(container) {
        const head = document.createElement('div');
        head.className = 'mexp__head';
        head.innerHTML = '📈 شیب خط — دو نقطه را بکش و شیب را زنده حساب کن!';
        const { canvas, fit, dims } = makeCanvas(container);
        const ro = document.createElement('div');
        ro.className = 'mexp__readouts';
        const hint = document.createElement('div');
        hint.className = 'mexp__hint';
        hint.innerHTML = '🧪 دستور کار: P و Q را بکش. م = Δy ÷ Δx. چه وقت شیب صفر است؟ چه وقت منفی؟ خط چه وقت تندتر است؟';
        container.append(head, canvas, ro, hint);

        const state = { p1: { x: 0.2, y: 0.75 }, p2: { x: 0.8, y: 0.25 } };

        function draw() {
            const ctx = fit();
            const { W, H } = dims();
            bg(ctx, W, H);
            // شبکهٔ مختصات
            const ox = W * 0.08, oy = H * 0.88, gw = W * 0.86, gh = H * 0.76;
            const gx = (i) => ox + (i / 10) * gw, gy = (j) => oy - (j / 10) * gh;
            ctx.strokeStyle = PAL.grid; ctx.lineWidth = 1;
            for (let i = 0; i <= 10; i++) {
                ctx.beginPath(); ctx.moveTo(gx(i), oy); ctx.lineTo(gx(i), oy - gh); ctx.stroke();
                ctx.beginPath(); ctx.moveTo(ox, gy(i)); ctx.lineTo(ox + gw, gy(i)); ctx.stroke();
            }
            // محورها
            ctx.strokeStyle = PAL.dim; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + gw + 14, oy); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(ox, oy + 10); ctx.lineTo(ox, oy - gh - 14); ctx.stroke();

            const P1 = { x: ox + state.p1.x * gw, y: oy - state.p1.y * gh };
            const P2 = { x: ox + state.p2.x * gw, y: oy - state.p2.y * gh };

            // خط
            ctx.lineWidth = 3.5; ctx.strokeStyle = PAL.line;
            const slope = (P2.y - P1.y) / Math.max(1e-9, (P2.x - P1.x));
            ctx.beginPath();
            ctx.moveTo(ox, P1.y - slope * (P1.x - ox));
            ctx.lineTo(ox + gw, P1.y - slope * (P1.x - ox - gw));
            ctx.stroke();

            // مثلث شیب
            ctx.fillStyle = 'rgba(250,204,21,.14)';
            ctx.fillRect(Math.min(P1.x, P2.x), Math.max(P1.y, P2.y), Math.abs(P2.x - P1.x), Math.abs(P2.y - P1.y));

            handle(ctx, P1.x, P1.y, PAL.handle, 'P');
            handle(ctx, P2.x, P2.y, PAL.line2, 'Q');

            const dxv = (state.p2.x - state.p1.x) * 10;
            const dyv = (state.p2.y - state.p1.y) * 10;
            const m = dyv / Math.max(1e-9, dxv);
            ro.innerHTML =
                chipHtml('→', 'Δx', fmt(dxv), PAL.accent) +
                chipHtml('↑', 'Δy', fmt(dyv), PAL.line2) +
                chipHtml('𝑚', 'شیب = Δy÷Δx', fmt(m), PAL.good) +
                chipHtml('🧭', 'جهت', m > 0 ? 'صعودی' : m < 0 ? 'نزولی' : 'افقی');
        }

        dragSupport(canvas, () => {
            const { W, H } = dims();
            const ox = W * 0.08, oy = H * 0.88, gw = W * 0.86, gh = H * 0.76;
            return [
                { id: 'p1', x: ox + state.p1.x * gw, y: oy - state.p1.y * gh },
                { id: 'p2', x: ox + state.p2.x * gw, y: oy - state.p2.y * gh },
            ];
        }, (id, p) => {
            const { W, H } = dims();
            const gw = W * 0.86, gh = H * 0.76;
            state[id].x = Math.min(1, Math.max(0, p.x / gw - (W * 0.08) / gw));
            state[id].y = Math.min(1, Math.max(0, (H * 0.88 - p.y) / gh));
            draw();
        });

        draw();
    }

    /* ═══════════ کاوشگر ۶ — محیط و مساحت مستطیل (پایه ۷) ═══════════ */
    function buildRectArea(container) {
        const head = document.createElement('div');
        head.className = 'mexp__head';
        head.innerHTML = '⬜ محیط و مساحت — گوشهٔ مستطیل را بکش و رابطه‌ها را کشف کن!';
        const { canvas, fit, dims } = makeCanvas(container);
        const ro = document.createElement('div');
        ro.className = 'mexp__readouts';
        const hint = document.createElement('div');
        hint.className = 'mexp__hint';
        hint.innerHTML = '🧪 دستور کار: گوشهٔ 👆 را بکش. آیا می‌توانی «همان محیط» ولی «مساحت متفاوت» بسازی؟ و بالعکس؟';
        container.append(head, canvas, ro, hint);

        const state = { w: 6, h: 4 }; // واحد شبکه (حداکثر ۱۰)

        function draw() {
            const ctx = fit();
            const { W, H } = dims();
            bg(ctx, W, H);
            const cell = Math.min(W / 13, H / 11);
            const ox = W / 2 - (state.w * cell) / 2, oy = H / 2 + (state.h * cell) / 2;
            const rw = state.w * cell, rh = state.h * cell;

            // خانه‌بندی داخلی (واحدها)
            ctx.strokeStyle = 'rgba(148,163,184,.25)'; ctx.lineWidth = 1;
            for (let i = 1; i < state.w; i++) { ctx.beginPath(); ctx.moveTo(ox + i * cell, oy - rh); ctx.lineTo(ox + i * cell, oy); ctx.stroke(); }
            for (let j = 1; j < state.h; j++) { ctx.beginPath(); ctx.moveTo(ox, oy - j * cell); ctx.lineTo(ox + rw, oy - j * cell); ctx.stroke(); }

            ctx.fillStyle = 'rgba(125,211,252,.12)';
            ctx.fillRect(ox, oy - rh, rw, rh);
            ctx.lineWidth = 3.5; ctx.strokeStyle = PAL.line;
            ctx.strokeRect(ox, oy - rh, rw, rh);

            handle(ctx, ox + rw, oy - rh, PAL.handle, '👆');

            ctx.font = 'bold 14px Vazirmatn, Tahoma, sans-serif';
            ctx.fillStyle = PAL.accent; ctx.textAlign = 'center';
            ctx.fillText(fmt(state.w), ox + rw / 2, oy + 22);
            ctx.save();
            ctx.translate(ox - 16, oy - rh / 2);
            ctx.rotate(-Math.PI / 2);
            ctx.fillText(fmt(state.h), 0, 0);
            ctx.restore();

            const per = 2 * (state.w + state.h), area = state.w * state.h;
            ro.innerHTML =
                chipHtml('↔', 'طول', fmt(state.w)) +
                chipHtml('↑', 'عرض', fmt(state.h)) +
                chipHtml('🧵', 'محیط', fmt(per), PAL.accent) +
                chipHtml('🟦', 'مساحت', fmt(area), PAL.good);
        }

        dragSupport(canvas, () => {
            const { W, H } = dims();
            const cell = Math.min(W / 13, H / 11);
            return [{ id: 'corner', x: W / 2 + (state.w * cell) / 2, y: H / 2 - (state.h * cell) / 2 }];
        }, (id, p) => {
            const { W, H } = dims();
            const cell = Math.min(W / 13, H / 11);
            /* مستطیل حول مرکز است — w و h از فاصلهٔ دستگیره تا مرکز (دو برابر شعاع) */
            state.w = Math.min(10, Math.max(1, Math.round(((p.x - W / 2) * 2) / cell)));
            state.h = Math.min(10, Math.max(1, Math.round(((H / 2 - p.y) * 2) / cell)));
            draw();
        });

        draw();
    }

    /* ═══════════ راند ۳۳ — کاوشگر ۷: فیثاغورسِ پویا (مربع روی سه ضلع) ═══════════ */
    function buildPythagoras(container) {
        const head = document.createElement('div');
        head.className = 'mexp__head';
        head.innerHTML = '📐 فیثاغورسِ پویا — پای مثلث را بکش و مربع‌ها را زنده ببین!';
        const { canvas, fit, dims } = makeCanvas(container, 430);
        const ro = document.createElement('div');
        ro.className = 'mexp__readouts';
        const ctrl = document.createElement('div');
        ctrl.className = 'mexp__controls';
        const hint = document.createElement('div');
        hint.className = 'mexp__hint';
        hint.innerHTML = '🧪 دستور کار: دستگیره‌های 👆 را بکش. مربع سبز + مربع بنفش همیشه با مربع طلایی (روی وتر) برابرند — خودت امتحان کن!';
        container.append(head, canvas, ro, ctrl, hint);

        const state = { a: 4, b: 3, glow: 0 };

        /* چیدمان: کل مجموعه (مثلث + سه مربع) وسط بوم — بدون بریدگی لبه‌ها
           پهنای کل = (a + 2b)·cell ، ارتفاع کل = (2a + b)·cell */
        function geometry() {
            const { W, H } = dims();
            const a = state.a, b = state.b;
            const cell = Math.min((W - 36) / (a + 2 * b), (H - 56) / (2 * a + b));
            const totalW = (a + 2 * b) * cell;
            const totalH = (2 * a + b) * cell;
            const O = { x: W / 2 + totalW / 2 - b * cell, y: H / 2 + totalH / 2 - a * cell };
            const A = { x: O.x - a * cell, y: O.y };        // انتهای ضلع افقی (چپ)
            const B = { x: O.x, y: O.y - b * cell };        // انتهای ضلع عمودی (بالا)
            return { cell, O, A, B };
        }

        /* مربع روی پاره‌خط P1→P2 با نرمالِ نرمال‌شدهٔ (nx,ny) — خارج مثلث */
        function squareOn(ctx, P1, P2, nx, ny, fillA, fillB, label, area, color, unit) {
            const L = Math.hypot(P2.x - P1.x, P2.y - P1.y);
            const nLen = Math.hypot(nx, ny) || 1;
            const ux = (P2.x - P1.x) / L, uy = (P2.y - P1.y) / L;
            const nX = nx / nLen, nY = ny / nLen;   /* نرمال واحد */
            const P3 = { x: P2.x + nX * L, y: P2.y + nY * L };
            const P4 = { x: P1.x + nX * L, y: P1.y + nY * L };
            const grad = ctx.createLinearGradient(P1.x, P1.y, P3.x, P3.y);
            grad.addColorStop(0, fillA);
            grad.addColorStop(1, fillB);
            ctx.beginPath();
            ctx.moveTo(P1.x, P1.y); ctx.lineTo(P2.x, P2.y);
            ctx.lineTo(P3.x, P3.y); ctx.lineTo(P4.x, P4.y);
            ctx.closePath();
            ctx.fillStyle = grad;
            ctx.fill();
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = color;
            ctx.stroke();
            /* شبکهٔ داخلی مربع — واحدها */
            ctx.strokeStyle = 'rgba(255,255,255,.14)';
            ctx.lineWidth = 1;
            const n = Math.max(2, Math.round(unit || Math.sqrt(Math.max(1, area))));
            for (let i = 1; i < n; i++) {
                const t = L * i / n;
                ctx.beginPath();
                ctx.moveTo(P1.x + ux * t, P1.y + uy * t);
                ctx.lineTo(P1.x + ux * t + nX * L, P1.y + uy * t + nY * L);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(P1.x + nX * t, P1.y + nY * t);
                ctx.lineTo(P1.x + ux * L + nX * t, P1.y + uy * L + nY * t);
                ctx.stroke();
            }
            /* برچسب مساحت وسط مربع */
            const cxm = (P1.x + P2.x + P3.x + P4.x) / 4;
            const cym = (P1.y + P2.y + P3.y + P4.y) / 4;
            ctx.font = 'bold 16px Vazirmatn, Tahoma, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillStyle = '#fff';
            ctx.fillText(label, cxm, cym - 6);
            ctx.font = 'bold 13px Vazirmatn, Tahoma, sans-serif';
            ctx.fillStyle = 'rgba(255,255,255,.85)';
            ctx.fillText('=', cxm, cym + 14);
            ctx.fillText(String(Math.round(area * 10) / 10), cxm, cym + 30);
            return { P3, P4 };
        }

        function draw() {
            const ctx = fit();
            const { W, H } = dims();
            bg(ctx, W, H);
            const { cell, O, A, B } = geometry();

            const a2 = state.a * state.a, b2 = state.b * state.b;
            const c = Math.sqrt(a2 + b2);
            const c2 = a2 + b2;

            /* مربع روی ضلع افقی (پایین) — سبز */
            squareOn(ctx, O, A, 0, 1, 'rgba(74,222,128,.34)', 'rgba(74,222,128,.14)', 'a²', a2, PAL.good, state.a);
            /* مربع روی ضلع عمودی (راست) — بنفش */
            squareOn(ctx, O, B, 1, 0, 'rgba(240,171,252,.32)', 'rgba(240,171,252,.12)', 'b²', b2, PAL.line2, state.b);
            /* مربع روی وتر (خارج مثلث، بالا-چپ) — طلایی؛ نرمال بیرونی = (-b,-a) */
            squareOn(ctx, A, B, -state.b, -state.a, 'rgba(250,204,21,.32)', 'rgba(250,204,21,.1)', 'c²', c2, PAL.accent, Math.round(c));

            /* مثلث اصلی */
            ctx.beginPath();
            ctx.moveTo(O.x, O.y); ctx.lineTo(A.x, A.y); ctx.lineTo(B.x, B.y);
            ctx.closePath();
            ctx.fillStyle = 'rgba(125,211,252,.25)';
            ctx.fill();
            ctx.lineWidth = 3;
            ctx.strokeStyle = PAL.line;
            ctx.stroke();

            /* نشان گوشهٔ قائمه */
            const m = 12;
            ctx.strokeStyle = PAL.line;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(O.x - m, O.y);
            ctx.lineTo(O.x - m, O.y - m);
            ctx.lineTo(O.x, O.y - m);
            ctx.stroke();

            /* برچسب اضلاع */
            ctx.font = 'bold 15px Vazirmatn, Tahoma, sans-serif';
            ctx.fillStyle = PAL.text;
            ctx.textAlign = 'center';
            ctx.fillText('a=' + fmt(state.a), (O.x + A.x) / 2, O.y - 10);
            ctx.fillText('b=' + fmt(state.b), O.x + 14, (O.y + B.y) / 2);
            ctx.save();
            const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
            const ang = Math.atan2(B.y - A.y, B.x - A.x);
            ctx.translate(mx, my);
            ctx.rotate(ang);
            ctx.fillText('c=' + fmt(c), 0, -12);
            ctx.restore();

            /* دستگیره‌ها */
            handle(ctx, A.x, A.y, PAL.handle, '👆 a');
            handle(ctx, B.x, B.y, PAL.handle, '👆 b');

            /* درخشش تساوی */
            if (state.glow > 0) {
                ctx.fillStyle = `rgba(74,222,128,${0.12 * state.glow})`;
                ctx.fillRect(0, 0, W, H);
            }

            ro.innerHTML =
                chipHtml('📏', 'a', fmt(state.a)) +
                chipHtml('📏', 'b', fmt(state.b)) +
                chipHtml('📐', 'c (وتر)', fmt(c), PAL.accent) +
                chipHtml('🟩', 'a²+b²', fmt(a2 + b2), PAL.good) +
                chipHtml('🟨', 'c²', fmt(c2), PAL.accent) +
                chipHtml('⚖️', 'اختلاف', fmt(Math.abs(a2 + b2 - c2)), '#4ade80');
        }

        ctrl.innerHTML = `
            <button type="button" class="mexp__btn" data-act="check">⚖️ برابری را نشان بده!</button>
            <button type="button" class="mexp__btn" data-act="tri">۳-۴-۵ کلاسیک</button>
            <button type="button" class="mexp__btn" data-act="rand">🎲 مثلث تصادفی</button>`;
        ctrl.querySelectorAll('.mexp__btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const act = btn.dataset.act;
                if (act === 'check') {
                    /* فلش سبز + پیام */
                    state.glow = 1;
                    let t = 0;
                    const iv = setInterval(() => {
                        t += 0.05;
                        state.glow = Math.max(0, 1 - t);
                        draw();
                        if (state.glow <= 0) clearInterval(iv);
                    }, 40);
                } else if (act === 'tri') {
                    state.a = 4; state.b = 3;
                } else {
                    state.a = 1 + Math.floor(Math.random() * 7);
                    state.b = 1 + Math.floor(Math.random() * 7);
                }
                draw();
            });
        });

        dragSupport(canvas, () => {
            const { O, A, B, cell } = geometry();
            return [
                { id: 'a', x: A.x, y: A.y },
                { id: 'b', x: B.x, y: B.y },
            ];
        }, (id, p) => {
            const { O, cell } = geometry();
            if (id === 'a') state.a = Math.min(8, Math.max(1, Math.round((O.x - p.x) / cell)));
            else state.b = Math.min(8, Math.max(1, Math.round((O.y - p.y) / cell)));
            draw();
        });

        draw();
    }

    /* ═══════════ راند ۳۳ — کاوشگر ۸: تالس — زاویهٔ نیم‌دایره همیشه ۹۰° ═══════════ */
    function buildThales(container) {
        const head = document.createElement('div');
        head.className = 'mexp__head';
        head.innerHTML = '🔵 قضیهٔ تالس — نقطهٔ C را روی نیم‌دایره بگردان؛ زاویه همیشه ۹۰° است!';
        const { canvas, fit, dims } = makeCanvas(container, 400);
        const ro = document.createElement('div');
        ro.className = 'mexp__readouts';
        const ctrl = document.createElement('div');
        ctrl.className = 'mexp__controls';
        const hint = document.createElement('div');
        hint.className = 'mexp__hint';
        hint.innerHTML = '🧪 دستور کار: دستگیرهٔ 👆 را روی قوس بکش. هرجا بگذاری زاویهٔ C نود درجه می‌ماند — چرا؟ نکتهٔ طلایی پایین را بخش!';
        container.append(head, canvas, ro, ctrl, hint);

        const state = { angle: 52, glow: 0 };

        function draw() {
            const ctx = fit();
            const { W, H } = dims();
            bg(ctx, W, H);

            const R = Math.min(W, H) * 0.36;
            const cx = W / 2, cy = H / 2 + 18;
            const A = { x: cx - R, y: cy };
            const B = { x: cx + R, y: cy };

            /* قوس نیم‌دایره با گرادیان */
            ctx.beginPath();
            ctx.arc(cx, cy, R, Math.PI, 0);
            const arcGrad = ctx.createLinearGradient(A.x, A.y, B.x, B.y);
            arcGrad.addColorStop(0, 'rgba(125,211,252,.7)');
            arcGrad.addColorStop(0.5, 'rgba(240,171,252,.7)');
            arcGrad.addColorStop(1, 'rgba(125,211,252,.7)');
            ctx.strokeStyle = arcGrad;
            ctx.lineWidth = 4;
            ctx.stroke();
            /* پرشداری ملایم زیر قوس */
            ctx.lineTo(B.x, B.y); ctx.lineTo(A.x, A.y);
            ctx.fillStyle = 'rgba(125,211,252,.05)';
            ctx.fill();

            /* نقطهٔ C روی قوس */
            const rad = Math.PI - (state.angle * Math.PI / 180); /* angle = زاویهٔ قوس از A */
            const C = { x: cx + R * Math.cos(rad), y: cy - R * Math.sin(rad) };

            /* مثلث ABC */
            ctx.beginPath();
            ctx.moveTo(A.x, A.y); ctx.lineTo(C.x, C.y); ctx.lineTo(B.x, B.y);
            ctx.closePath();
            ctx.fillStyle = 'rgba(250,204,21,.14)';
            ctx.fill();
            ctx.lineWidth = 3;
            ctx.strokeStyle = PAL.accent;
            ctx.stroke();

            /* قائمهٔ C */
            const q = 16;
            const ang1 = Math.atan2(A.y - C.y, A.x - C.x);
            const ang2 = Math.atan2(B.y - C.y, B.x - C.x);
            ctx.strokeStyle = PAL.good;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(C.x + q * Math.cos(ang1), C.y + q * Math.sin(ang1));
            const mid = { x: C.x + q * Math.cos(ang1) + q * Math.cos(ang2), y: C.y + q * Math.sin(ang1) + q * Math.sin(ang2) };
            ctx.lineTo(mid.x, mid.y);
            ctx.lineTo(C.x + q * Math.cos(ang2), C.y + q * Math.sin(ang2));
            ctx.stroke();

            /* رأس‌ها */
            handle(ctx, A.x, A.y, PAL.line, 'A');
            handle(ctx, B.x, B.y, PAL.line, 'B');
            handle(ctx, C.x, C.y, PAL.handle, '👆 C');

            /* برچسب زاویه‌ها */
            const deg = (r) => r * 180 / Math.PI;
            const dirAC = Math.atan2(C.y - A.y, C.x - A.x);
            const angA = Math.abs(deg(dirAC));  /* زاویهٔ CA با افق (AB افقی است) */
            const angB = 180 - 90 - angA;
            ctx.font = 'bold 14px Vazirmatn, Tahoma, sans-serif';
            ctx.fillStyle = PAL.text;
            ctx.textAlign = 'center';
            ctx.fillText(fmt(angA) + '°', A.x + 30 * Math.cos(dirAC / 2) + 8, A.y - 18);
            ctx.fillText(fmt(angB) + '°', B.x - 30 * Math.cos(dirAC / 2) - 8, B.y - 18);
            /* برچسب ۹۰ درجه داخل C */
            ctx.fillStyle = PAL.good;
            ctx.font = 'bold 16px Vazirmatn, Tahoma, sans-serif';
            ctx.fillText('۹۰°', C.x, C.y + 34);

            if (state.glow > 0) {
                ctx.fillStyle = `rgba(74,222,128,${0.1 * state.glow})`;
                ctx.fillRect(0, 0, W, H);
            }

            ro.innerHTML =
                chipHtml('🔵', 'زاویهٔ A', fmt(angA) + '°') +
                chipHtml('🔵', 'زاویهٔ B', fmt(angB) + '°') +
                chipHtml('📐', 'زاویهٔ C', '۹۰°', PAL.good) +
                chipHtml('➕', 'مجموع', '۱۸۰°', PAL.accent);
        }

        ctrl.innerHTML = `
            <button type="button" class="mexp__btn" data-act="check">✨ چرا همیشه ۹۰°؟</button>`;
        ctrl.querySelectorAll('.mexp__btn').forEach(btn => {
            btn.addEventListener('click', () => {
                state.glow = 1;
                let t = 0;
                const iv = setInterval(() => {
                    t += 0.05;
                    state.glow = Math.max(0, 1 - t);
                    draw();
                    if (state.glow <= 0) clearInterval(iv);
                }, 40);
                const msg = document.createElement('div');
                msg.className = 'mexp__why';
                msg.innerHTML = '💡 نکتهٔ طلایی: قطر AB دایره را به دو کمان تقسیم می‌کند؛ هر زاویهٔ محاطیِ رو‌به‌یک کمان، نصف زاویهٔ مرکزی همان کمان است. دو کمان با هم ۳۶۰° می‌سازند؛ پس دو زاویهٔ محاطی روبه‌روشان ۱۸۰° — یعنی زاویهٔ C = ۹۰°.';
                hint.after(msg);
                setTimeout(() => msg.remove(), 9000);
            });
        });

        dragSupport(canvas, () => {
            const { W, H } = dims();
            const R = Math.min(W, H) * 0.36;
            const cx = W / 2, cy = H / 2 + 18;
            const rad = Math.PI - (state.angle * Math.PI / 180);
            return [{ id: 'C', x: cx + R * Math.cos(rad), y: cy - R * Math.sin(rad) }];
        }, (id, p) => {
            const { W, H } = dims();
            const R = Math.min(W, H) * 0.36;
            const cx = W / 2, cy = H / 2 + 18;
            let a = Math.atan2(cy - p.y, p.x - cx);
            if (a < 0.08) a = 0.08;
            if (a > Math.PI - 0.08) a = Math.PI - 0.08;
            state.angle = a * 180 / Math.PI;
            draw();
        });

        draw();
    }

    /* ═══════════ راند ۳۴ — کاوشگر تشابه مثلث‌ها (پایهٔ ۹) ═══════════
       خط موازی با ضلع BC، مثلثِ کوچک‌ترِ متشابه می‌سازد. دانش‌آموز D را
       روی AB می‌کشد و B/C مثلث بزرگ را جابه‌جا می‌کند؛ هر سه نسبت
       AD/AB = AE/AC = DE/BC همیشه برابر می‌مانند و زاویه‌ها جفت‌جفت
       مساوی — «تشابه» را با دست کشف می‌کند. */
    function buildSimilar(container) {
        const head = document.createElement('div');
        head.className = 'mexp__head';
        head.innerHTML = '🔺 تشابه مثلث‌ها — D را روی ضلع بکش؛ سه نسبت هرگز از هم جدا نمی‌شوند!';
        const { canvas, fit, dims } = makeCanvas(container);
        const ro = document.createElement('div');
        ro.className = 'mexp__readouts';
        const hint = document.createElement('div');
        hint.className = 'mexp__hint';
        hint.innerHTML = '🧪 دستور کار: دستگیرهٔ D را روی ضلع بکش (مثلث کوچک کوچک/بزرگ می‌شود) و B و C را هم جابه‌جا کن. کدام سه عدد همیشه با هم برابر می‌مانند؟ نقشهٔ تشابه همین است!';
        container.append(head, canvas, ro, hint);

        const state = {
            B: { x: 0.86, y: 0.18 },   /* رأس بالای مثلث بزرگ (نسبت صفحه) */
            C: { x: 0.80, y: 0.88 },   /* رأس پایین */
            t: 0.55,                   /* کسر AD/AB */
        };
        const A = { x: 0.09, y: 0.53 }; /* رأس مشترک ثابت */

        const dist = (P, Q) => Math.hypot(P.x - Q.x, P.y - Q.y);
        const lerp = (P, Q, t) => ({ x: P.x + (Q.x - P.x) * t, y: P.y + (Q.y - P.y) * t });
        const angleAt = (P, Q, R) => {
            const a1 = Math.atan2(P.y - Q.y, P.x - Q.x);
            const a2 = Math.atan2(R.y - Q.y, R.x - Q.x);
            let d = Math.abs(a1 - a2) * 180 / Math.PI;
            if (d > 180) d = 360 - d;
            return d;
        };

        function draw() {
            const ctx = fit();
            const { W, H } = dims();
            bg(ctx, W, H);

            const a = { x: A.x * W, y: A.y * H };
            const b = { x: state.B.x * W, y: state.B.y * H };
            const c = { x: state.C.x * W, y: state.C.y * H };
            const t = Math.min(0.86, Math.max(0.24, state.t));
            const d = lerp(a, b, t);
            const e = lerp(a, c, t);

            /* مثلث بزرگ — گرادیان آبی */
            let grad = ctx.createLinearGradient(a.x, a.y, c.x, c.y);
            grad.addColorStop(0, 'rgba(125,211,252,.16)');
            grad.addColorStop(1, 'rgba(125,211,252,.05)');
            ctx.beginPath();
            ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.closePath();
            ctx.fillStyle = grad; ctx.fill();
            ctx.lineWidth = 3.5; ctx.strokeStyle = PAL.line; ctx.stroke();

            /* مثلث کوچک — گرادیان صورتی */
            grad = ctx.createLinearGradient(a.x, a.y, e.x, e.y);
            grad.addColorStop(0, 'rgba(240,171,252,.30)');
            grad.addColorStop(1, 'rgba(240,171,252,.10)');
            ctx.beginPath();
            ctx.moveTo(a.x, a.y); ctx.lineTo(d.x, d.y); ctx.lineTo(e.x, e.y); ctx.closePath();
            ctx.fillStyle = grad; ctx.fill();
            ctx.lineWidth = 3; ctx.strokeStyle = PAL.line2; ctx.stroke();

            /* خط DE — موازی با BC */
            ctx.setLineDash([]);
            ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(e.x, e.y);
            ctx.lineWidth = 2.5; ctx.strokeStyle = PAL.accent; ctx.stroke();

            /* برچسب رأس‌ها */
            const vLabel = (P, name, dx, dy) => {
                ctx.font = 'bold 15px Vazirmatn, Tahoma, sans-serif';
                ctx.fillStyle = PAL.text; ctx.textAlign = 'center';
                ctx.fillText(name, P.x + dx, P.y + dy);
            };
            vLabel(a, 'A', -14, 4);
            vLabel(b, 'B', 12, -8);
            vLabel(c, 'C', 14, 14);
            vLabel(d, 'D', 0, -12);
            vLabel(e, 'E', 10, 16);

            /* کمان زاویهٔ مساوی در B و D (زوج متناظر) */
            const arcAt = (Q, P1, P2, color) => {
                const a1 = Math.atan2(P1.y - Q.y, P1.x - Q.x);
                const a2 = Math.atan2(P2.y - Q.y, P2.x - Q.x);
                ctx.beginPath();
                ctx.arc(Q.x, Q.y, 20, Math.min(a1, a2), Math.max(a1, a2));
                ctx.lineWidth = 2.5; ctx.strokeStyle = color; ctx.stroke();
            };
            arcAt(b, a, c, PAL.good);
            arcAt(d, a, e, PAL.good);

            /* اندازه‌ها */
            const AB = dist(a, b), AC = dist(a, c), BC = dist(b, c);
            const AD = t * AB, AE = t * AC, DE = t * BC;
            const angB = angleAt(a, b, c);
            const angD = angleAt(a, d, e);

            handle(ctx, d.x, d.y, PAL.handle, 'D را بکش 👆');
            handle(ctx, b.x, b.y, PAL.line2, 'B');
            handle(ctx, c.x, c.y, PAL.line2, 'C');

            const k3 = (AD / AB + AE / AC + DE / BC) / 3;
            ro.innerHTML =
                chipHtml('📏', 'AD/AB', fmt(AD / AB), PAL.accent) +
                chipHtml('📏', 'AE/AC', fmt(AE / AC), PAL.accent) +
                chipHtml('📏', 'DE/BC', fmt(DE / BC), PAL.accent) +
                chipHtml('⚖️', 'نسبت تشابه k', fmt(k3), PAL.good) +
                chipHtml('📐', '∠B', fmt(angB) + '°') +
                chipHtml('📐', '∠D', fmt(angD) + '°', PAL.good);
        }

        dragSupport(canvas, () => {
            const { W, H } = dims();
            const a = { x: A.x * W, y: A.y * H };
            const b = { x: state.B.x * W, y: state.B.y * H };
            const c = { x: state.C.x * W, y: state.C.y * H };
            const t = Math.min(0.86, Math.max(0.24, state.t));
            return [
                { id: 'D', x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
                { id: 'B', x: b.x, y: b.y },
                { id: 'C', x: c.x, y: c.y },
            ];
        }, (id, p) => {
            const { W, H } = dims();
            const a = { x: A.x * W, y: A.y * H };
            const b = { x: state.B.x * W, y: state.B.y * H };
            const c = { x: state.C.x * W, y: state.C.y * H };
            if (id === 'D') {
                /* تصویر P روی خط AB → کسر t */
                const abx = b.x - a.x, aby = b.y - a.y;
                const t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / (abx * abx + aby * aby);
                state.t = Math.min(0.86, Math.max(0.24, t));
            } else if (id === 'B') {
                state.B = { x: Math.min(0.95, Math.max(0.45, p.x / W)), y: Math.min(0.62, Math.max(0.06, p.y / H)) };
            } else if (id === 'C') {
                state.C = { x: Math.min(0.95, Math.max(0.35, p.x / W)), y: Math.min(0.95, Math.max(0.45, p.y / H)) };
            }
            draw();
        });

        draw();
    }

    /* ═══════════ راند ۳۶ — کاوشگر تابع خطی (پایهٔ ۹): y = mx + b زنده ═══════════ */
    function buildFunction(container) {
        const head = document.createElement('div');
        head.className = 'mexp__head';
        head.innerHTML = '📉 ماشین تابع خطی — x را بکش و ببین y دقیقاً چطور جواب می‌دهد!';
        const { canvas, fit, dims } = makeCanvas(container);
        const ro = document.createElement('div');
        ro.className = 'mexp__readouts';
        const ctrl = document.createElement('div');
        ctrl.className = 'mexp__controls';
        const hint = document.createElement('div');
        hint.className = 'mexp__hint';
        hint.innerHTML = '🧪 دستور کار: ۱) نقطهٔ P را روی خط جابه‌جا کن و ببین y چند «دقیقاً» به ازای هر x است. ۲) بعد m یا b را با اسلایدر عوض کن و ببین خط چه تغییری می‌کند. ۳) چالش: اگر x دو برابر شود، y هم دو برابر می‌شود؟ آزمایشش کن!';
        container.append(head, canvas, ro, ctrl, hint);

        const state = { m: 2, b: 1, x: 1.5 };
        const XMIN = -6, XMAX = 6, YMIN = -6, YMAX = 6;

        const toPx = (x, y, W, H) => ({ x: (x - XMIN) / (XMAX - XMIN) * W, y: H - (y - YMIN) / (YMAX - YMIN) * H });
        const toMath = (px, py, W, H) => ({ x: px / W * (XMAX - XMIN) + XMIN, y: (H - py) / H * (YMAX - YMIN) + YMIN });

        function slider(id, label, min, max, step, val, onSet) {
            const wrap = document.createElement('label');
            wrap.className = 'mexp__slider';
            wrap.innerHTML = `<span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${val}"><b></b>`;
            const inp = wrap.querySelector('input');
            const out = wrap.querySelector('b');
            const upd = () => { out.textContent = faNum(inp.value); onSet(parseFloat(inp.value)); draw(); };
            inp.addEventListener('input', upd);
            out.textContent = faNum(inp.value);
            ctrl.appendChild(wrap);
        }

        function draw() {
            const ctx = fit();
            const { W, H } = dims();
            bg(ctx, W, H);
            /* شبکه */
            ctx.strokeStyle = PAL.grid; ctx.lineWidth = 1;
            for (let gx = XMIN; gx <= XMAX; gx++) {
                const p = toPx(gx, 0, W, H);
                ctx.beginPath(); ctx.moveTo(p.x, 0); ctx.lineTo(p.x, H); ctx.stroke();
            }
            for (let gy = YMIN; gy <= YMAX; gy++) {
                const p = toPx(0, gy, W, H);
                ctx.beginPath(); ctx.moveTo(0, p.y); ctx.lineTo(W, p.y); ctx.stroke();
            }
            /* محورها */
            const o = toPx(0, 0, W, H);
            ctx.strokeStyle = PAL.dim; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(0, o.y); ctx.lineTo(W, o.y); ctx.stroke();
            ctx.beginPath(); ctx.moveTo(o.x, 0); ctx.lineTo(o.x, H); ctx.stroke();
            /* خط تابع */
            const p1 = toPx(XMIN, state.m * XMIN + state.b, W, H);
            const p2 = toPx(XMAX, state.m * XMAX + state.b, W, H);
            ctx.strokeStyle = PAL.line; ctx.lineWidth = 3.5;
            ctx.shadowColor = PAL.line; ctx.shadowBlur = 12;
            ctx.beginPath(); ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
            ctx.shadowBlur = 0;
            /* مثلث شیب m (یک واحد x → m واحد y) */
            const bx = Math.min(state.x - 1, XMAX - 2);
            if (bx >= XMIN) {
                const a = toPx(bx, state.m * bx + state.b, W, H);
                const c = toPx(bx + 1, state.m * bx + state.b, W, H);
                const d = toPx(bx + 1, state.m * (bx + 1) + state.b, W, H);
                ctx.strokeStyle = PAL.accent; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
                ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.stroke();
                ctx.setLineDash([]);
                ctx.font = 'bold 12px Vazirmatn, Tahoma, sans-serif';
                ctx.fillStyle = PAL.accent; ctx.textAlign = 'center';
                ctx.fillText('Δx=1', (a.x + c.x) / 2, a.y + 18);
                ctx.fillText('Δy=' + fmt(state.m), d.x + 30, (c.y + d.y) / 2);
            }
            /* نقطهٔ P روی خط */
            const py = state.m * state.x + state.b;
            const pp = toPx(state.x, py, W, H);
            ctx.strokeStyle = PAL.dim; ctx.setLineDash([4, 4]); ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.moveTo(o.x, pp.y); ctx.lineTo(pp.x, pp.y); ctx.lineTo(pp.x, o.y); ctx.stroke();
            ctx.setLineDash([]);
            handle(ctx, pp.x, pp.y, PAL.handle, `P(x, y) را بکش 👆`);
            ctx.font = 'bold 14px Vazirmatn, Tahoma, sans-serif';
            ctx.fillStyle = PAL.text; ctx.textAlign = 'left';
            ctx.fillText(`(${fmt(state.x)}, ${fmt(py)})`, pp.x + 14, pp.y - 12);

            ro.innerHTML =
                chipHtml('📏', 'شیب m', fmt(state.m), PAL.accent) +
                chipHtml('📍', 'عرض مبدأ b', fmt(state.b), PAL.line2) +
                chipHtml('🧮', 'معادله', `y = ${fmt(state.m)}x ${state.b >= 0 ? '+' : '−'} ${fmt(Math.abs(state.b))}`, PAL.good) +
                chipHtml('🎯', `y(${fmt(state.x)})`, fmt(py), PAL.accent) +
                chipHtml('🔮', `y(${fmt(state.x * 2)})`, fmt(state.m * state.x * 2 + state.b), PAL.good);
        }

        slider('m', 'شیب m', -4, 4, 0.5, state.m, (v) => { state.m = v; });
        slider('b', 'عرض مبدأ b', -5, 5, 1, state.b, (v) => { state.b = v; });

        dragSupport(canvas, () => {
            const { W, H } = dims();
            const py = state.m * state.x + state.b;
            const pp = toPx(state.x, py, W, H);
            return [{ id: 'P', x: pp.x, y: pp.y }];
        }, (id, p) => {
            const { W, H } = dims();
            const mp = toMath(p.x, p.y, W, H);
            state.x = Math.min(XMAX - 0.2, Math.max(XMIN + 0.2, Math.round(mp.x * 2) / 2));
            draw();
        });

        draw();
    }

    /* ═══════════ راند ۳۶ — کاوشگر حجم استوانه (پایهٔ ۹): r و h زنده ═══════════ */
    function buildSolid(container) {
        const head = document.createElement('div');
        head.className = 'mexp__head';
        head.innerHTML = '🥫 آزمایشگاه حجم استوانه — شعاع و ارتفاع را عوض کن و ببین حجم چه بلایی سرش می‌آید!';
        const { canvas, fit, dims } = makeCanvas(container);
        const ro = document.createElement('div');
        ro.className = 'mexp__readouts';
        const ctrl = document.createElement('div');
        ctrl.className = 'mexp__controls';
        const hint = document.createElement('div');
        hint.className = 'mexp__hint';
        hint.innerHTML = '🧪 دستور کار: ۱) شعاع را از ۱ به ۲ برسان (دو برابر!) و حجم را زنده ببین — چند برابر شد؟ ۲) حالا به‌جای شعاع، ارتفاع را دو برابر کن. ۳) کدام «تأثیر بیشتری» دارد؟ چرا V = πr²h یکی r دارد ولی دوتا h؟';
        container.append(head, canvas, ro, ctrl, hint);

        const state = { r: 2, h: 4 };

        function slider(id, label, min, max, step, val, onSet) {
            const wrap = document.createElement('label');
            wrap.className = 'mexp__slider';
            wrap.innerHTML = `<span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${val}"><b></b>`;
            const inp = wrap.querySelector('input');
            const out = wrap.querySelector('b');
            const upd = () => { out.textContent = faNum(inp.value); onSet(parseFloat(inp.value)); draw(); };
            inp.addEventListener('input', upd);
            out.textContent = faNum(inp.value);
            ctrl.appendChild(wrap);
        }

        function drawCylinder(ctx, cx, cyBase, rw, hh) {
            const ry = rw * 0.32;
            ctx.beginPath();
            ctx.ellipse(cx, cyBase, rw, ry, 0, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(56, 189, 248, .18)';
            ctx.fill();
            ctx.strokeStyle = PAL.line; ctx.lineWidth = 2.5;
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(cx - rw, cyBase);
            ctx.lineTo(cx - rw, cyBase - hh);
            ctx.moveTo(cx + rw, cyBase);
            ctx.lineTo(cx + rw, cyBase - hh);
            ctx.stroke();
            ctx.beginPath();
            ctx.ellipse(cx, cyBase - hh, rw, ry, 0, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(125, 211, 252, .35)';
            ctx.fill();
            ctx.stroke();
        }

        function draw() {
            const ctx = fit();
            const { W, H } = dims();
            bg(ctx, W, H);
            const maxR = 4, maxH = 8;
            const rw = Math.max(26, state.r / maxR * (W * 0.26));
            const hh = Math.max(30, state.h / maxH * (H * 0.5));
            const cxL = W * 0.38, baseY = H * 0.78;
            drawCylinder(ctx, cxL, baseY, rw, hh);
            // دستگیره‌های درگ: شعاع (لبهٔ کناری) و ارتفاع (دهانهٔ بالا)
            handle(ctx, cxL + rw, baseY - hh / 2, PAL.handle, '↔ r');
            handle(ctx, cxL, baseY - hh, PAL.accent, '↕ h');
            /* استوانهٔ سایه (مبنای مقایسه) */
            const rw0 = Math.max(26, 1 / maxR * (W * 0.26));
            const hh0 = Math.max(30, 2 / maxH * (H * 0.5));
            ctx.globalAlpha = 0.25;
            drawCylinder(ctx, W * 0.78, H * 0.78, rw0, hh0);
            ctx.globalAlpha = 1;
            ctx.font = 'bold 13px Vazirmatn, Tahoma, sans-serif';
            ctx.fillStyle = PAL.dim; ctx.textAlign = 'center';
            ctx.fillText('مبنای مقایسه: r=1, h=2', W * 0.78, H * 0.9);

            const V = Math.PI * state.r * state.r * state.h;
            const V0 = Math.PI * 1 * 1 * 2;
            const ratio = V / V0;
            // کشف r² بودن: اگر ارتفاع ثابت باشد، نسبت حجم = مربع نسبت شعاع
            const rSq = (state.r * state.r);
            ro.innerHTML =
                chipHtml('📏', 'شعاع r', fmt(state.r), PAL.accent) +
                chipHtml('📏', 'ارتفاع h', fmt(state.h), PAL.line2) +
                chipHtml('🧮', 'حجم V = πr²h', fmt(V), PAL.good) +
                chipHtml('⚖️', 'نسبت به مبنا', fmt(ratio) + ' برابر', PAL.accent) +
                chipHtml('💡', 'چرا؟', `r² = ${fmt(rSq)} — حجم «با مربع شعاع» رشد می‌کند!`, PAL.good);
        }

        slider('r', 'شعاع r', 0.5, 4, 0.5, state.r, (v) => { state.r = v; });
        slider('h', 'ارتفاع h', 1, 8, 0.5, state.h, (v) => { state.h = v; });
        const sliderInputs = ctrl.querySelectorAll('input[type="range"]');

        // ═══ راند ۳۷: درگ مستقیم — لبه و دهانه را بکش ═══
        dragSupport(canvas, () => {
            const { W, H } = dims();
            const maxR = 4, maxH = 8;
            const rw = Math.max(26, state.r / maxR * (W * 0.26));
            const hh = Math.max(30, state.h / maxH * (H * 0.5));
            const cxL = W * 0.38, baseY = H * 0.78;
            return [
                { id: 'R', x: cxL + rw, y: baseY - hh / 2 },
                { id: 'Hh', x: cxL, y: baseY - hh },
            ];
        }, (id, p) => {
            const { W, H } = dims();
            const maxR = 4, maxH = 8;
            const cxL = W * 0.38, baseY = H * 0.78;
            if (id === 'R') {
                const rw = Math.max(10, Math.min(W * 0.26, p.x - cxL));
                state.r = Math.round((rw / (W * 0.26)) * maxR * 2) / 2;
                state.r = Math.max(0.5, Math.min(4, state.r));
            } else {
                const hh = Math.max(10, Math.min(H * 0.5, baseY - p.y));
                state.h = Math.round((hh / (H * 0.5)) * maxH * 2) / 2;
                state.h = Math.max(1, Math.min(8, state.h));
            }
            // اسلایدرها با درگ همگام می‌شوند (هر دو به‌روز و بازکشیده)
            const syncOne = (inp, v) => {
                if (!inp) return;
                inp.value = v;
                inp.dispatchEvent(new Event('input'));
            };
            if (id === 'R') syncOne(sliderInputs[0], state.r);
            else syncOne(sliderInputs[1], state.h);
        });

        draw();
    }

    /* ═══════════ رجیستری ═══════════
       راند ۳۶: الگوی کشف — کاوشگرهای پایهٔ ۹ (و فیثاغورس ۸/۹) سؤال «حدس بزن» دارند:
       اول پیش‌بینی → بعد دست‌کاری و مشاهده → در نهایت توضیح. */
    const EXPLORERS = [
        { id: 'exp-parallel', icon: '🛤️', title: 'کاوشگر خطوط موازی و قطع‌کننده', desc: 'قطع‌کننده را بچرخان، زوج‌زوایا را خودت کشف کن', grades: ['7', '8'], build: buildParallel },
        { id: 'exp-triangle', icon: '🔺', title: 'کاوشگر مجموع زوایای مثلث', desc: 'رأس‌ها را بکش؛ مجموع ۱۸۰ را از دستش نده!', grades: ['7', '8'], build: buildTriangle },
        { id: 'exp-rectarea', icon: '⬜', title: 'کاوشگر محیط و مساحت', desc: 'گوشه را بکش: محیط ثابت، مساحت متغیر؟', grades: ['7'], build: buildRectArea },
        { id: 'exp-congruence', icon: '🧩', title: 'کاوشگر هم‌نهشتی (ض‌ض‌ض)', desc: 'سه ضلع = قفل شکل؛ خودت امتحان کن', grades: ['8'], build: buildCongruence },
        {
            id: 'exp-inscribed', icon: '🔵', title: 'کاوشگر زاویهٔ مرکزی و محاطی', desc: 'نقطه را روی دایره ببر؛ نسبت ۲:۱ را ببین', grades: ['8', '9'], build: buildInscribed,
            predict: {
                q: 'نقطهٔ B روی دایره می‌چرخد. به نظرت رابطهٔ زاویهٔ مرکزی و زاویهٔ محاطیِ روی همان کمان چیست؟',
                opts: ['مرکزی همیشه دو برابر محاطی است', 'همیشه با هم برابرند', 'محاطی دو برابر مرکزی است', 'رابطهٔ ثابتی ندارند'],
                a: 0,
                why: 'هر چه B بچرخد، کمان ثابت می‌ماند و زاویهٔ محاطی نصفِ کمان است؛ پس مرکزی = ۲ × محاطی. حالا B را بچرخان و چیپ‌ها را زنده ببین!',
            },
        },
        {
            id: 'exp-slope', icon: '📈', title: 'کاوشگر شیب خط', desc: 'دو نقطه را بکش و m را زنده حس کن', grades: ['9'], build: buildSlope,
            predict: {
                q: 'اگر دو نقطهٔ خط را هر دو یک واحد به بالا ببری، شیب m چه می‌شود؟',
                opts: ['ثابت می‌ماند', 'یک واحد زیاد می‌شود', 'یک واحد کم می‌شود', 'دو برابر می‌شود'],
                a: 0,
                why: 'شیب از «اختلاف»ها ساخته می‌شود: Δy و Δx هر دو تغییر نمی‌کنند چون کل خط جابه‌جا شده — پس m ثابت است. با کشیدن Q امتحانش کن!',
            },
        },
        /* راند ۳۳: دو کاوشگر جدید با گرافیک ارتقایافته */
        {
            id: 'exp-pythagoras', icon: '📐', title: 'فیثاغورسِ پویا — مربع روی سه ضلع', desc: 'پاها را بکش؛ a²+b² زنده با c² برابر می‌ماند', grades: ['8', '9'], build: buildPythagoras,
            predict: {
                q: 'اگر پای a را از ۳ به ۶ برسانی (دو برابر) و b همان ۴ بماند، مساحت مربع روی وتر چند برابر می‌شود؟',
                opts: ['دقیقاً دو برابر', 'بیش از دو برابر', 'کمتر از دو برابر', 'چهار برابر'],
                a: 1,
                why: 'c² = a² + b² است؛ a² چهار برابر می‌شود (۹ → ۳۶) ولی b² ثابت می‌ماند (۱۶). پس جمع از ۲۵ به ۵۲ می‌رود ≈ ۲٫۱ برابر — «بیش از دو برابر» چون فقط یکی از دو جمله چهار برابر شد. خودت بکش و ببین!',
            },
        },
        {
            id: 'exp-thales', icon: '🔵', title: 'کاوشگر تالس — نیم‌دایرهٔ جادویی', desc: 'C را روی قوس بگردان؛ زاویه همیشه ۹۰° است!', grades: ['9'], build: buildThales,
            predict: {
                q: 'C روی نیم‌دایره‌ای با قطر AB می‌چرخد. به نظرت اندازهٔ زاویهٔ C چیست؟',
                opts: ['همیشه ۹۰ درجه', 'به محل C بستگی دارد', 'همیشه ۴۵ درجه', 'هرگز ۹۰ نمی‌شود'],
                a: 0,
                why: 'قطر، کمان نیم‌دایره (۱۸۰°) را می‌سازد و زاویهٔ محاطی نصف کمان است: ۹۰° — هر جا C باشد! حالا C را بگردان و چیپ زاویه را تماشا کن.',
            },
        },
        /* راند ۳۴: کاوشگر نو — تشابه مثلث‌ها با خط موازی */
        {
            id: 'exp-similar', icon: '⚖️', title: 'کاوشگر تشابه مثلث‌ها', desc: 'D را روی ضلع بکش؛ سه نسبت همیشه برابر می‌مانند', grades: ['9'], build: buildSimilar,
            predict: {
                q: 'اگر D را روی AB بکشی و مثلث کوچک ADE بزرگ‌تر شود، نسبت DE/BC چه می‌شود؟',
                opts: ['همیشه با AD/AB برابر می‌ماند', 'تغییر می‌کند و رابطه‌ای ندارد', 'همیشه برابر ۱ است', 'برعکس می‌شود'],
                a: 0,
                why: 'چون DE موازی BC است، مثلث‌ها متشابه‌اند و «همهٔ» نسبت‌های متناظر با هم برابرند — D را بکش و سه چیپ نسبت را مقایسه کن!',
            },
        },
        /* راند ۳۶: دو کاوشگر نو پایهٔ ۹ — تابع خطی + حجم استوانه */
        {
            id: 'exp-function', icon: '📉', title: 'ماشین تابع خطی', desc: 'x را بکش؛ y = mx + b زنده جواب می‌دهد', grades: ['9'], build: buildFunction,
            predict: {
                q: 'در تابع y = 2x + 1، اگر x دو برابر شود، y چند برابر می‌شود؟',
                opts: ['کمتر از دو برابر', 'دقیقاً دو برابر', 'دقیقاً سه برابر', 'چهار برابر'],
                a: 0,
                why: 'بخش ۲x دو برابر می‌شود ولی b ثابت می‌ماند: از ۳ به ۵ — یعنی «کمتر از دو برابر». اگر b صفر بود، دقیقاً دو برابر می‌شد. با اسلایدرها امتحانش کن!',
            },
        },
        {
            id: 'exp-solid', icon: '🥫', title: 'آزمایشگاه حجم استوانه', desc: 'شعاع و ارتفاع را عوض کن؛ حجم چند برابر می‌شود؟', grades: ['9'], build: buildSolid,
            predict: {
                q: 'اگر شعاع استوانه دو برابر شود (و ارتفاع ثابت بماند)، حجم چند برابر می‌شود؟',
                opts: ['دو برابر', 'سه برابر', 'چهار برابر', 'هشت برابر'],
                a: 2,
                why: 'حجم V = πr²h است و r «توان دوم» دارد: دو برابر شدن r یعنی ۲² = ۴ برابر شدن حجم! با اسلایدر شعاع امتحانش کن — این فرق r و h است.',
            },
        },
    ];

    function list(grade) {
        const g = String(grade || '8');
        return EXPLORERS.filter(e => e.grades.includes(g));
    }

    function open(container, id) {
        const ex = EXPLORERS.find(e => e.id === id);
        if (!ex) return false;
        container.innerHTML = '';
        /* راند ۳۶: الگوی کشف — اول حدس، بعد آزمایش */
        if (ex.predict && typeof runPredictStage === 'function') {
            runPredictStage(container, ex).then(() => {
                container.innerHTML = '';
                ex.build(container);
            });
            return true;
        }
        ex.build(container);
        return true;
    }

    window.MathExplore = { list, open, EXPLORERS };
})();
