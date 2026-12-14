/**
 * راند ۳۳ — بستهٔ ۴: سه بازی گرافیک‌محور جدید
 * ۱۳) دژ ریاضی — دفاع از قلعه با پاسخ درست (Tower Defense روی canvas)
 * ۱۴) ماراتن ریاضی — دوندهٔ سه‌خطی، دروازهٔ جواب درست را رد کن (Runner)
 * ۱۵) آشپزخانهٔ کسرها — سفارش کسری را با بشقاب درست تحویل بده (کسر تصویری)
 *
 * همه‌چیز با GameKit مشترک (HUD/امتیاز/کمبو/جان/صدا/جوس) — بدون وابستگی جدید.
 */
(function () {
    'use strict';
    const K = () => window.GamesHub._internal;
    const FA = '۰۱۲۳۴۵۶۷۸۹';
    const fa = (n) => String(n).replace(/[0-9]/g, (d) => FA[+d]);
    const esc = (s) => String(s ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const rnd = (a, b) => Math.floor(Math.random() * (b - a + 1)) + a;
    const pick = (arr) => arr[rnd(0, arr.length - 1)];

    /* ═══════════════════════════════════════════════════════════
       ۱۳) دژ ریاضی — Tower Defense
       هیولاها از راست به قلعه (چپ) می‌آیند؛ هر پاسخ درست = شلیک
       برج جادو به نزدیک‌ترین هیولا؛ پاسخ غلط = هیولا تندتر می‌دود.
       ═══════════════════════════════════════════════════════════ */
    window.GamesHub.register({
        id: 'tower', emoji: '🏰', title: 'دژ ریاضی', tag: 'دفاع', hue: '#8b5cf6', grades: [7, 8, 9],
        desc: 'قلعه را از هیولاهای ریاضی نجات بده! هر پاسخ درست = شلیک برج جادو. موج‌ها تندتر و تندتر…',
        art: '🏰🐉',
        mount(box) {
            const I = K();
            const st = I.makeState({ time: -1, lives: 3 });
            const lvBase = I.difficulty().level;

            box.innerHTML = I.stageTemplate('tower', `
                <div class="tw-wrap">
                    <div class="tw-top">
                        <span class="tw-wave" id="tw-wave">موج ۱</span>
                        <span class="tw-castle" id="tw-castle">🏰</span>
                    </div>
                    <canvas id="tw-canvas" class="tw-canvas" width="720" height="330"></canvas>
                    <div class="tw-q" id="tw-q">…</div>
                    <div class="tw-opts" id="tw-opts"></div>
                </div>
                <div class="gg-note">پاسخ درست = شلیک برج · پاسخ غلط = هیولا تند می‌دود · ۳ جان قلعه</div>
            `, '');
            I.bindMuteBtn();
            I.updateHud(st);

            const stage = box.querySelector('.gg-stage');
            const canvas = box.querySelector('#tw-canvas');
            const ctx = canvas.getContext('2d');
            const qEl = box.querySelector('#tw-q');
            const optsEl = box.querySelector('#tw-opts');
            const waveEl = box.querySelector('#tw-wave');

            /* مختصات منطقی نقشه همیشه ۷۲۰×۳۳۰ است؛ بیت‌مپِ canvas با عرضِ ظرف مقیاس می‌شود (واکنش‌گرا، بدون بیرون‌زدگی در ۳۶۰px) */
            const LW = 720, LH = 330;
            function fit() {
                let hostW = 0;
                const host = canvas.parentElement || stage;
                if (host) hostW = host.clientWidth || 0;
                const w = Math.max(240, Math.min(LW, hostW || LW));
                const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
                const bw = Math.round(w * dpr), bh = Math.round(w * dpr * LH / LW);
                if (canvas.width !== bw) canvas.width = bw;
                if (canvas.height !== bh) canvas.height = bh;
                ctx.setTransform(bw / LW, 0, 0, bh / LH, 0, 0);
            }

            /* مسیر: از راست به چپ با پیچ‌وتاب */
            const PATH = [
                [720, 70], [560, 70], [560, 170], [400, 170], [400, 60],
                [250, 60], [250, 240], [110, 240], [110, 120], [40, 120],
            ];
            const CASTLE = { x: 36, y: 120 };
            const TOWER = { x: 360, y: 250 };

            let enemies = [];      /* {seg, t, hp, maxHp, emoji, fast} */
            let bolts = [];        /* {x, y, tx, ty, target} */
            let wave = 1;
            let spawnTimer = 0;
            let spawnLeft = 4;
            let kills = 0;
            let raf = 0;
            let alive = true;
            let current = null;    /* سؤال فعلی */
            let locked = false;    /* تا سؤال بعدی، کلیک دوم پذیرفته نمی‌شود */

            function onResize() { if (alive) fit(); }
            window.addEventListener('resize', onResize);

            const MONSTERS = ['👾', '👺', '🦇', '🕷️', '🧟', '👹'];
            const BOSSES = ['🐉', '🦖', '👹'];

            function pathPos(p) {
                /* موقعیت روی مسیر بر اساس پیشرفت نسبی p (۰..۱) */
                const pts = PATH;
                let total = 0;
                const segLen = [];
                for (let i = 0; i < pts.length - 1; i++) {
                    const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
                    segLen.push(d); total += d;
                }
                let dist = p * total;
                for (let i = 0; i < segLen.length; i++) {
                    if (dist <= segLen[i]) {
                        const k = segLen[i] ? dist / segLen[i] : 0;
                        return {
                            x: pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k,
                            y: pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k,
                        };
                    }
                    dist -= segLen[i];
                }
                const last = pts[pts.length - 1];
                return { x: last[0], y: last[1] };
            }

            function draw() {
                const W = LW, H = LH;
                /* آسمان شب */
                const sky = ctx.createLinearGradient(0, 0, 0, H);
                sky.addColorStop(0, '#1a1440');
                sky.addColorStop(0.6, '#241b52');
                sky.addColorStop(1, '#2d2158');
                ctx.fillStyle = sky;
                ctx.fillRect(0, 0, W, H);

                /* ستاره‌ها */
                ctx.fillStyle = 'rgba(255,255,255,0.5)';
                for (let i = 0; i < 40; i++) {
                    const x = (i * 97 + 31) % W;
                    const y = (i * 53 + 17) % (H - 60);
                    const tw = (Math.sin(Date.now() / 500 + i) + 1) / 2;
                    ctx.globalAlpha = 0.2 + tw * 0.5;
                    ctx.fillRect(x, y, 2, 2);
                }
                ctx.globalAlpha = 1;

                /* مسیر */
                ctx.beginPath();
                ctx.moveTo(PATH[0][0], PATH[0][1]);
                for (let i = 1; i < PATH.length; i++) ctx.lineTo(PATH[i][0], PATH[i][1]);
                ctx.strokeStyle = '#4c3d8f';
                ctx.lineWidth = 44;
                ctx.lineCap = 'round';
                ctx.stroke();
                ctx.strokeStyle = '#6d5ac4';
                ctx.lineWidth = 34;
                ctx.stroke();
                /* خط‌چین وسط مسیر */
                ctx.setLineDash([12, 14]);
                ctx.strokeStyle = 'rgba(255,255,255,0.35)';
                ctx.lineWidth = 3;
                ctx.stroke();
                ctx.setLineDash([]);

                /* برج جادو */
                const pulse = 1 + Math.sin(Date.now() / 300) * 0.06;
                ctx.save();
                ctx.translate(TOWER.x, TOWER.y);
                const halo = ctx.createRadialGradient(0, -10, 4, 0, -10, 40 * pulse);
                halo.addColorStop(0, 'rgba(167,139,250,0.55)');
                halo.addColorStop(1, 'rgba(167,139,250,0)');
                ctx.fillStyle = halo;
                ctx.fillRect(-44, -54, 88, 88);
                ctx.font = '34px serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('🧙', 0, -4);
                ctx.restore();

                /* قلعه */
                ctx.font = '40px serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText('🏰', CASTLE.x + 6, CASTLE.y);

                /* هیولاها */
                for (const e of enemies) {
                    const pos = pathPos(e.t);
                    ctx.save();
                    ctx.translate(pos.x, pos.y);
                    /* سایه */
                    ctx.fillStyle = 'rgba(0,0,0,0.35)';
                    ctx.beginPath();
                    ctx.ellipse(0, 16, 14, 5, 0, 0, Math.PI * 2);
                    ctx.fill();
                    /* بدنه با bounce */
                    const bob = Math.sin(Date.now() / 140 + e.seed) * 3;
                    ctx.font = (e.boss ? '32px' : '26px') + ' serif';
                    ctx.fillText(e.emoji, 0, bob);
                    /* نوار جان */
                    const w = 34;
                    ctx.fillStyle = 'rgba(0,0,0,0.55)';
                    ctx.fillRect(-w / 2, -26, w, 6);
                    ctx.fillStyle = '#f87171';
                    ctx.fillRect(-w / 2, -26, w * (e.hp / e.maxHp), 6);
                    ctx.restore();
                }

                /* شلیک‌ها */
                for (const b of bolts) {
                    ctx.save();
                    const grad = ctx.createRadialGradient(b.x, b.y, 1, b.x, b.y, 12);
                    grad.addColorStop(0, '#fff');
                    grad.addColorStop(0.4, '#a78bfa');
                    grad.addColorStop(1, 'rgba(167,139,250,0)');
                    ctx.fillStyle = grad;
                    ctx.beginPath();
                    ctx.arc(b.x, b.y, 12, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();
                }
            }

            function spawn() {
                const boss = kills > 0 && kills % 8 === 0;
                const hp = boss ? 3 : 1;
                enemies.push({
                    t: 0, hp, maxHp: hp, boss,
                    emoji: boss ? pick(BOSSES) : pick(MONSTERS),
                    speed: (0.00042 + wave * 0.00006) * (boss ? 0.8 : 1),
                    seed: Math.random() * 10,
                });
            }

            function nextWave() {
                wave += 1;
                st.level = wave;
                spawnLeft = 3 + Math.floor(wave * 1.4);
                waveEl.textContent = `موج ${fa(wave)}`;
                I.updateHud(st);
                I.sfx.power();
                I.floater(stage, 50, 46, `موج ${fa(wave)}!`, 'gg-floater--gold');
            }

            function newQuestion() {
                const kinds = ['arith', 'algebra'];
                current = I.makeQuestion(pick(kinds), Math.min(3, lvBase + Math.floor(wave / 3)));
                qEl.textContent = current.text;
                /* گزینه‌ها از خودِ سؤال (مقایسهٔ مقداری، بدون تکرار، همیشه شامل جواب) — جواب کسری هم درست نشان داده می‌شود */
                const opts = I.answerOptions(current, 4);
                optsEl.innerHTML = opts.map(o => `<button type="button" class="tw-opt" data-v="${esc(o)}">${I.ansText(o)}</button>`).join('');
                optsEl.querySelectorAll('.tw-opt').forEach(b => b.addEventListener('click', () => answer(b)));
                locked = false;
            }

            function answer(btn) {
                if (!alive || !current || locked) return;
                locked = true; /* دوبار کلیک سریع ⇒ دو بار شلیک/جان‌گیری نمی‌شود */
                const ok = I.isAns(current, btn.dataset.v);
                btn.classList.add(ok ? 'is-ok' : 'is-bad');
                if (ok) {
                    /* شلیک به جلوترین هیولا */
                    let front = null;
                    for (const e of enemies) { if (!front || e.t > front.t) front = e; }
                    if (front) {
                        const pos = pathPos(front.t);
                        bolts.push({ x: TOWER.x, y: TOWER.y - 10, tx: pos.x, ty: pos.y, target: front });
                        I.sfx.shoot();
                    }
                    I.onAnswer(st, true, stage, { x: 55, y: 30, bonus: wave });
                    kills += 1;
                } else {
                    /* همهٔ هیولاها تندتر */
                    for (const e of enemies) e.speed *= 1.16;
                    I.onAnswer(st, false, stage, { hint: `درست: ${I.ansText(current.ans)}` });
                }
                I.later(st, () => {
                    optsEl.querySelectorAll('.tw-opt').forEach(b => b.classList.remove('is-ok', 'is-bad'));
                    if (alive) newQuestion();
                }, ok ? 300 : 800);
            }

            function loop() {
                if (!alive) return;
                const now = Date.now();
                /* تولد هیولا */
                if (spawnLeft > 0 && now - spawnTimer > Math.max(900, 2400 - wave * 180)) {
                    spawn(); spawnLeft -= 1; spawnTimer = now;
                }
                /* حرکت هیولاها */
                for (const e of enemies) {
                    e.t += e.speed * (e.boss ? 0.8 : 1) * 1.2;
                    if (e.t >= 1) {
                        /* رسید به قلعه */
                        e.dead = true;
                        I.shake(stage, 1);
                        I.sfx.boom();
                        I.onAnswer(st, false, stage, { x: 20, y: 45, hint: 'قلعه آسیب دید!' });
                    }
                }
                /* حرکت شلیک‌ها */
                for (const b of bolts) {
                    const dx = b.tx - b.x, dy = b.ty - b.y;
                    const d = Math.hypot(dx, dy);
                    if (d < 14) {
                        b.hit = true;
                        if (b.target && !b.target.dead) {
                            b.target.hp -= 1;
                            I.burst(stage, (b.tx / 720) * 100, (b.ty / 330) * 62 + 8, { count: 12, colors: ['#a78bfa', '#f472b6', '#fbbf24'] });
                            if (b.target.hp <= 0) {
                                b.target.dead = true;
                                I.sfx.boom();
                            }
                        }
                    } else {
                        const sp = Math.min(d, 9);
                        b.x += dx / d * sp; b.y += dy / d * sp;
                    }
                }
                bolts = bolts.filter(b => !b.hit && !b.target?.dead);
                enemies = enemies.filter(e => !e.dead);
                if (st.lives <= 0) {
                    /* onAnswer خودش هنگام صفر شدن جان st.onOver را صدا زده است؛ اینجا فقط اگر به دلیلی نشده باشد */
                    if (!st.over) { alive = false; st.onOver && st.onOver('lives'); }
                    return;
                }
                draw();
                if (alive && spawnLeft === 0 && enemies.length === 0) nextWave();
                raf = requestAnimationFrame(loop);
            }

            st.onOver = () => {
                alive = false;
                cancelAnimationFrame(raf);
                I.gameOver({ id: 'tower', title: 'دژ ریاضی' }, st, box, { detail: `· موج ${fa(wave)} · ${fa(kills)} هیولا نابود شد` });
            };

            spawnTimer = Date.now();
            fit();
            newQuestion();
            I.startTimer(st); /* بی‌زمان (time: -1): فقط st.running روشن می‌شود */
            raf = requestAnimationFrame(loop);
            return () => {
                alive = false;
                cancelAnimationFrame(raf);
                window.removeEventListener('resize', onResize);
                I.stopTimer(st);
            };
        },
    });

    /* ═══════════════════════════════════════════════════════════
       ۱۴) ماراتن ریاضی — دوندهٔ سه‌خطی
       سؤال بالای صفحه است؛ سه دروازه با اعداد به سمت تو می‌آیند.
       با ← → بین خط‌ها جابه‌جا شو و از دروازهٔ جواب درست رد شو!
       ═══════════════════════════════════════════════════════════ */
    window.GamesHub.register({
        id: 'runner', emoji: '🏃', title: 'ماراتن ریاضی', tag: 'سرعتی', hue: '#f59e0b', grades: [7, 8, 9],
        desc: 'بدو! سؤال را حل کن و با کلیدهای ← → از دروازهٔ جواب درست عبور کن — سرعت هر مرحله بیشتر می‌شود!',
        art: '🏃💨',
        mount(box) {
            const I = K();
            const st = I.makeState({ time: -1, lives: 3 });
            const lvBase = I.difficulty().level;

            box.innerHTML = I.stageTemplate('runner', `
                <div class="rn-wrap">
                    <div class="rn-q" id="rn-q">…</div>
                    <canvas id="rn-canvas" class="rn-canvas" width="720" height="300"></canvas>
                    <div class="rn-hint">⬅️ ➡️ حرکت بین خط‌ها (یا لمس خط‌ها)</div>
                </div>
            `, '');
            I.bindMuteBtn();
            I.updateHud(st);

            const stage = box.querySelector('.gg-stage');
            const canvas = box.querySelector('#rn-canvas');
            const ctx = canvas.getContext('2d');
            const qEl = box.querySelector('#rn-q');

            /* مختصات منطقی صحنه همیشه ۷۲۰×۳۰۰ است؛ بیت‌مپ با عرضِ ظرف مقیاس می‌شود (واکنش‌گرا) */
            const W = 720, H = 300;
            function fit() {
                let hostW = 0;
                const host = canvas.parentElement || stage;
                if (host) hostW = host.clientWidth || 0;
                const w = Math.max(240, Math.min(W, hostW || W));
                const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
                const bw = Math.round(w * dpr), bh = Math.round(w * dpr * H / W);
                if (canvas.width !== bw) canvas.width = bw;
                if (canvas.height !== bh) canvas.height = bh;
                ctx.setTransform(bw / W, 0, 0, bh / H, 0, 0);
            }
            function onResize() { if (alive) fit(); }
            window.addEventListener('resize', onResize);
            const LANES = [W * 0.22, W * 0.5, W * 0.78]; /* در مختصات canvas: اندیس ۰ = چپ بصری */
            let lane = 1;
            let gates = [];       /* {lane, y, val, passed} */
            let speed = 2.2;
            let current = null;
            let raf = 0;
            let alive = true;
            let groundOffset = 0;
            let stars = Array.from({ length: 26 }, () => ({ x: Math.random() * W, y: Math.random() * H, s: Math.random() * 1.6 + 0.6 }));
            let particles = [];

            function newRound() {
                current = I.makeQuestion(pick(['arith', 'arith', 'algebra']), Math.min(3, lvBase + Math.floor(st.level / 4)));
                qEl.textContent = current.text;
                /* سه دروازه از گزینه‌های خودِ سؤال: مقداری، بدون تکرار، همیشه شامل جواب */
                const opts = I.answerOptions(current, 3);
                gates = I.shuffle(opts.map((v) => ({ val: v, passed: false })))
                    .map((g, i) => ({ ...g, lane: i, y: -40 }));
            }

            function draw() {
                /* پس‌زمینهٔ شب گرادیانی */
                const sky = ctx.createLinearGradient(0, 0, 0, H);
                sky.addColorStop(0, '#0f172a');
                sky.addColorStop(1, '#1e293b');
                ctx.fillStyle = sky;
                ctx.fillRect(0, 0, W, H);
                /* ستاره‌ها */
                ctx.fillStyle = '#e2e8f0';
                for (const s of stars) {
                    ctx.globalAlpha = 0.25 + (s.s / 2.2) * 0.5;
                    ctx.fillRect(s.x, s.y, s.s, s.s);
                }
                ctx.globalAlpha = 1;
                /* زمین متحرک */
                groundOffset = (groundOffset + speed) % 46;
                ctx.fillStyle = '#0b1220';
                ctx.fillRect(0, H - 40, W, 40);
                ctx.strokeStyle = 'rgba(148,163,184,0.35)';
                ctx.lineWidth = 3;
                ctx.setLineDash([26, 20]);
                ctx.lineDashOffset = -groundOffset;
                ctx.beginPath();
                ctx.moveTo(0, H - 20); ctx.lineTo(W, H - 20);
                ctx.stroke();
                ctx.setLineDash([]);

                /* خط‌ها */
                for (let i = 0; i < LANES.length; i++) {
                    ctx.strokeStyle = i === lane ? 'rgba(245,158,11,0.5)' : 'rgba(255,255,255,0.08)';
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.moveTo(LANES[i], 34);
                    ctx.lineTo(LANES[i], H - 40);
                    ctx.stroke();
                }

                /* دروازه‌ها */
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                for (const g of gates) {
                    const x = LANES[g.lane];
                    /* بدنهٔ دروازه */
                    ctx.save();
                    const isAns = I.isAns(current, g.val);
                    ctx.fillStyle = g.passed
                        ? (isAns ? 'rgba(34,197,94,0.28)' : 'rgba(148,163,184,0.15)')
                        : 'rgba(99,102,241,0.22)';
                    ctx.strokeStyle = g.passed
                        ? (isAns ? 'rgba(34,197,94,0.8)' : 'rgba(148,163,184,0.4)')
                        : 'rgba(167,139,250,0.75)';
                    ctx.lineWidth = 3;
                    roundRect(ctx, x - 52, g.y - 26, 104, 52, 14);
                    ctx.fill(); ctx.stroke();
                    ctx.fillStyle = '#f1f5f9';
                    ctx.font = '700 24px Vazirmatn, sans-serif';
                    ctx.fillText(I.ansText(g.val), x, g.y + 1);
                    ctx.restore();
                }

                /* ذرات */
                for (const p of particles) {
                    ctx.globalAlpha = Math.max(0, p.life / 30);
                    ctx.fillStyle = p.color;
                    ctx.fillRect(p.x, p.y, p.size, p.size);
                }
                ctx.globalAlpha = 1;

                /* دونده */
                const px = LANES[lane];
                const py = H - 62;
                const bob = Math.sin(Date.now() / 110) * 4;
                ctx.save();
                ctx.fillStyle = 'rgba(0,0,0,0.35)';
                ctx.beginPath();
                ctx.ellipse(px, py + 24, 16, 5, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.font = '36px serif';
                ctx.fillText('🏃', px, py + bob);
                ctx.restore();
            }

            function roundRect(c, x, y, w, h, r) {
                c.beginPath();
                c.moveTo(x + r, y);
                c.arcTo(x + w, y, x + w, y + h, r);
                c.arcTo(x + w, y + h, x, y + h, r);
                c.arcTo(x, y + h, x, y, r);
                c.arcTo(x, y, x + w, y, r);
                c.closePath();
            }

            function burstAt(x, y, color) {
                for (let i = 0; i < 14; i++) {
                    particles.push({
                        x, y, color,
                        vx: (Math.random() - 0.5) * 6,
                        vy: (Math.random() - 0.5) * 6 - 1,
                        size: Math.random() * 5 + 2,
                        life: 30,
                    });
                }
            }

            function loop() {
                if (!alive) return;
                for (const g of gates) {
                    g.y += speed;
                    if (!g.passed && g.y > H - 78 && g.y - speed <= H - 78) {
                        /* عبور از دروازه */
                        const isAns = I.isAns(current, g.val);
                        if (g.lane === lane) {
                            g.passed = true;
                            const x = LANES[g.lane];
                            if (isAns) {
                                I.onAnswer(st, true, stage, { x: 50, y: 60, bonus: Math.floor(st.level) });
                                burstAt(x, H - 90, '#4ade80');
                            } else {
                                I.onAnswer(st, false, stage, { x: 50, y: 60, hint: `اشتباه! درست: ${I.ansText(current.ans)}` });
                                burstAt(x, H - 90, '#f87171');
                            }
                        }
                    }
                    if (g.y > H + 40 && !g.passed && g.lane === lane) {
                        /* از دروازهٔ خودش رد نشد — بدون امتیاز */
                        g.passed = true;
                    }
                }
                for (const p of particles) { p.x += p.vx; p.y += p.vy; p.vy += 0.12; p.life -= 1; }
                particles = particles.filter(p => p.life > 0);
                if (st.lives <= 0) {
                    /* onAnswer خودش هنگام صفر شدن جان st.onOver را صدا زده است؛ فقط اگر به دلیلی نشده باشد */
                    if (!st.over) { alive = false; st.onOver && st.onOver('lives'); }
                    return;
                }
                const allPassed = gates.length && gates.every(g => g.y > H + 40 || g.passed);
                if (allPassed) {
                    st.level += 1;
                    speed = Math.min(7.5, 2.2 + st.level * 0.28);
                    I.updateHud(st);
                    newRound();
                }
                draw();
                raf = requestAnimationFrame(loop);
            }

            /* خط‌ها در مختصات canvas از چپ به راست شماره می‌گیرند (اندیس ۰ = چپ)، پس فلشِ چپ باید اندیس را کم کند */
            function move(dir) {
                if (!alive) return;
                const nv = Math.max(0, Math.min(LANES.length - 1, lane + dir));
                if (nv === lane) return;
                lane = nv;
                I.sfx.step();
            }

            function onKey(e) {
                if (!alive) return;
                if (e.key === 'ArrowLeft') { move(-1); e.preventDefault(); }
                else if (e.key === 'ArrowRight') { move(1); e.preventDefault(); }
            }
            function onPointer(e) {
                if (!alive) return;
                const rect = canvas.getBoundingClientRect();
                const x = ((e.clientX - rect.left) / rect.width) * W;
                const dists = LANES.map((lx, i) => ({ i, d: Math.abs(lx - x) }));
                dists.sort((a, b) => a.d - b.d);
                lane = dists[0].i;
                I.sfx.step();
            }

            st.onOver = () => {
                alive = false;
                cancelAnimationFrame(raf);
                I.gameOver({ id: 'runner', title: 'ماراتن ریاضی' }, st, box, { detail: `· مرحلهٔ ${fa(st.level)} · دقت ${fa(Math.round(100 * st.correctN / Math.max(1, st.correctN + st.wrongN)))}٪` });
            };

            window.addEventListener('keydown', onKey);
            canvas.addEventListener('pointerdown', onPointer);
            fit();
            newRound();
            I.startTimer(st); /* بی‌زمان (time: -1): فقط st.running روشن می‌شود */
            raf = requestAnimationFrame(loop);
            return () => {
                alive = false;
                cancelAnimationFrame(raf);
                window.removeEventListener('keydown', onKey);
                window.removeEventListener('resize', onResize);
                canvas.removeEventListener('pointerdown', onPointer);
                I.stopTimer(st);
            };
        },
    });

    /* ═══════════════════════════════════════════════════════════
       ۱۵) آشپزخانهٔ کسرها — سفارش کسری با بشقاب تصویری
       سفارش می‌آید (جمع/مقایسه/هم‌ارزی کسر)؛ چهار بشقاب با
       دایرهٔ کسریِ رنگی — بشقاب درست را بزن. هر راند ۹ ثانیه.
       ═══════════════════════════════════════════════════════════ */
    window.GamesHub.register({
        id: 'chef', emoji: '👨‍🍳', title: 'آشپزخانهٔ کسرها', tag: 'کسر تصویری', hue: '#ec4899', grades: [7, 8, 9],
        desc: 'سفارش‌های کسری را با بشقاب‌های پیتزای رنگی تحویل بده — کسرها را با چشم ببین و هم‌ارزها را پیدا کن!',
        art: '🍕👨‍🍳',
        mount(box) {
            const I = K();
            const st = I.makeState({ time: 90, lives: 3 });
            const lvBase = I.difficulty().level;

            box.innerHTML = I.stageTemplate('chef', `
                <div class="ch-wrap">
                    <div class="ch-kitchen" aria-hidden="true">
                        <span class="ch-deco">🍅</span><span class="ch-deco">🧄</span>
                        <span class="ch-deco">🧀</span><span class="ch-deco">🌿</span>
                    </div>
                    <div class="ch-order" id="ch-order">
                        <span class="ch-order__icon">🧾</span>
                        <span class="ch-order__q" id="ch-q">…</span>
                    </div>
                    <div class="ch-plates" id="ch-plates"></div>
                </div>
                <div class="gg-note">بشقاب درست را قبل از پایان زمان انتخاب کن — هر سفارش درست = امتیاز + کمبو</div>
            `, '');
            I.bindMuteBtn();
            I.updateHud(st);

            const stage = box.querySelector('.gg-stage');
            const qEl = box.querySelector('#ch-q');
            const platesEl = box.querySelector('#ch-plates');
            const orderEl = box.querySelector('#ch-order');

            /* دایرهٔ کسری SVG — n/d برش، k برش رنگی */
            function pizzaSVG(d, n, color) {
                const R = 44, C = 50;
                let slices = '';
                for (let i = 0; i < d; i++) {
                    const a0 = (i / d) * Math.PI * 2 - Math.PI / 2;
                    const a1 = ((i + 1) / d) * Math.PI * 2 - Math.PI / 2;
                    const x0 = C + R * Math.cos(a0), y0 = C + R * Math.sin(a0);
                    const x1 = C + R * Math.cos(a1), y1 = C + R * Math.sin(a1);
                    const large = (a1 - a0) > Math.PI ? 1 : 0;
                    const filled = i < n;
                    slices += `<path d="M${C},${C} L${x0.toFixed(1)},${y0.toFixed(1)} A${R},${R} 0 ${large} 1 ${x1.toFixed(1)},${y1.toFixed(1)} Z"
                        fill="${filled ? color : 'rgba(255,255,255,0.10)'}"
                        stroke="rgba(255,255,255,0.5)" stroke-width="1.4"/>`;
                }
                return `<svg viewBox="0 0 100 100" class="ch-pizza" role="img" aria-label="${n} از ${d}"><circle cx="50" cy="50" r="46" fill="rgba(0,0,0,0.28)"/>${slices}</svg>`;
            }

            function gcd(a, b) { return b ? gcd(b, a % b) : a; }

            /* ساخت یک راند: سفارش + ۴ بشقاب (یکی درست) */
            function newRound() {
                const L = Math.min(3, lvBase + Math.floor(st.correctN / 5));
                const mode = L === 1 ? pick(['add', 'eq']) : L === 2 ? pick(['add', 'eq', 'cmp']) : pick(['add', 'eq', 'sub']);
                let q, correct, plates;

                if (mode === 'add' || mode === 'sub') {
                    const d = pick([4, 5, 6, 8]);
                    let n1 = rnd(1, d - 2);
                    let n2 = rnd(1, d - n1 <= 0 ? 1 : d - n1);
                    if (mode === 'add') {
                        n2 = Math.min(n2, d - n1) || 1;
                        const sum = n1 + n2;
                        q = `${fa(n1)}/${fa(d)} + ${fa(n2)}/${fa(d)} کدام بشقاب است؟`;
                        correct = { n: sum, d };
                    } else {
                        if (n2 >= n1) { const t = n1; n1 = n2; n2 = t; }
                        if (n1 === n2) n1 = Math.min(d, n1 + 1);
                        const diff = n1 - n2;
                        q = `${fa(n1)}/${fa(d)} − ${fa(n2)}/${fa(d)} کدام بشقاب است؟`;
                        correct = { n: diff, d };
                    }
                } else if (mode === 'eq') {
                    const d = pick([3, 4, 5, 6]);
                    const k = rnd(2, 3);
                    const n = rnd(1, d - 1);
                    q = `هم‌ارزِ ${fa(n)}/${fa(d)} کدام بشقاب است؟`;
                    correct = { n: n * k, d: d * k };
                } else {
                    const d1 = pick([3, 4, 6]), d2 = pick([3, 4, 6]);
                    const n1 = rnd(1, d1 - 1), n2 = rnd(1, d2 - 1);
                    if (n1 / d1 === n2 / d2) { newRound(); return; }
                    const big = n1 / d1 > n2 / d2;
                    q = `کدام بشقاب بزرگ‌تر از ${big ? `${fa(n2)}/${fa(d2)}` : `${fa(n1)}/${fa(d1)}`} است؟`;
                    correct = big ? { n: n1, d: d1 } : { n: n2, d: d2 };
                }

                /* سه بشقاب انحرافی متمایز از جواب (به‌علاوهٔ یک پرکردنِ قطعی برای حالت کم‌شانسیِ حلقه) */
                const seenVal = new Set([correct.n / correct.d]);
                const seenKey = new Set([`${correct.n}/${correct.d}`]);
                plates = [{ n: correct.n, d: correct.d, ok: true }];
                let guard = 0;
                while (plates.length < 4 && guard++ < 80) {
                    const d = pick([2, 3, 4, 5, 6, 8, 10, 12]);
                    const n = rnd(1, d);
                    const key = `${n}/${d}`;
                    if (seenKey.has(key)) continue;
                    seenKey.add(key);
                    /* هم‌ارز جواب را انحراف نگیریم */
                    if (seenVal.has(n / d)) continue;
                    seenVal.add(n / d);
                    plates.push({ n, d, ok: false });
                }
                for (const d of [2, 3, 4, 5, 6, 7, 8, 9, 10, 12]) {
                    for (let n = 1; n <= d && plates.length < 4; n++) {
                        if (seenVal.has(n / d)) continue;
                        seenVal.add(n / d);
                        plates.push({ n, d, ok: false });
                    }
                }
                plates = I.shuffle(plates);

                qEl.textContent = q;
                orderEl.classList.remove('ch-order--pop');
                void orderEl.offsetWidth;
                orderEl.classList.add('ch-order--pop');

                const COLORS = ['#f472b6', '#fbbf24', '#34d399', '#60a5fa', '#f87171', '#a78bfa'];
                platesEl.innerHTML = plates.map((p, i) => `
                    <button type="button" class="ch-plate" data-i="${i}" style="--chc:${COLORS[i % COLORS.length]};--chd:${i * 0.06}s">
                        ${pizzaSVG(p.d, p.n, COLORS[i % COLORS.length])}
                        <span class="ch-plate__frac">${fa(p.n)}/${fa(p.d)}</span>
                    </button>
                `).join('');
                platesEl.querySelectorAll('.ch-plate').forEach(btn => {
                    btn.addEventListener('click', () => pick2(btn, plates));
                });

                let busy = false; /* تا راند بعدی، بشقاب دوم پذیرفته نمی‌شود */
                function pick2(btn, list) {
                    if (!st.running || busy) return;
                    busy = true;
                    const p = list[Number(btn.dataset.i)];
                    const ok = !!p.ok;
                    btn.classList.add(ok ? 'is-ok' : 'is-bad');
                    /* امتیاز/کمبو/جان فقط از طریق onAnswer (قبلاً st.onScore دوباره صدا زده می‌شد) */
                    I.onAnswer(st, ok, stage, { x: 50, y: 42, bonus: ok ? 4 : 0, hint: 'بشقاب درست را پیدا کن!' });
                    /* زمان‌سنج ردیابی‌شده: بعد از پایان بازی/خروج از صفحه اجرا نمی‌شود */
                    I.later(st, () => { if (st.running) newRound(); }, ok ? 560 : 1000);
                }
            }

            st.onOver = (reason) => {
                I.gameOver({ id: 'chef', title: 'آشپزخانهٔ کسرها' }, st, box, { detail: `· ${fa(st.correctN)} سفارش موفق${reason === 'time' ? ' · پایان زمان' : ''}` });
            };

            I.startTimer(st);
            newRound();
            return () => I.stopTimer(st);
        },
    });
})();
