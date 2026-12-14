/**
 * proofs_discovery.js — آزمایشگاه جامع کشف شهودی و دست‌ورزی اثبات‌ها (پایه ۷، ۸، ۹)
 * طوری طراحی شده که هر دانش‌آموز (حتی از صفر) با دست‌ورزی و جابه‌جایی اجزا خودش کشف کند «چرا درست است».
 */
(function () {
    'use strict';

    const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
    const fa = (n) => String(n == null ? '' : n).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);

    function getUserGrade() {
        try {
            const raw = sessionStorage.getItem('user') || localStorage.getItem('user');
            const u = raw ? JSON.parse(raw) : null;
            const g = String(u?.grade || '8');
            if (g.includes('۷') || g === '7') return 7;
            if (g.includes('۹') || g === '9') return 9;
            return 8;
        } catch { return 8; }
    }

    /* ═══════════════ پایه هفتم (۵ آزمایشگاه کشف شهودی) ═══════════════ */
    function mountG7Labs(host) {
        host.innerHTML = `
            <div class="pd-tabs">
                <button type="button" class="pd-tab is-active" data-lab="tri">🔺 مجموع زوایای مثلث (۱۸۰°)</button>
                <button type="button" class="pd-tab" data-lab="area">📐 چرا مساحت مثلث نصف مستطیل است؟</button>
                <button type="button" class="pd-tab" data-lab="int">➖ منفی در منفی چرا مثبت می‌شود؟</button>
                <button type="button" class="pd-tab" data-lab="bal">⚖️ کشف ترازوی معادله</button>
                <button type="button" class="pd-tab" data-lab="pow">🔋 چرا a⁰ = ۱ است؟</button>
            </div>
            <div id="pd-stage"></div>
        `;
        const stage = document.getElementById('pd-stage');

        function labTri() {
            stage.innerHTML = `
                <p class="pd-desc">رأس‌های رنگی مثلث را بکش و شکلش را عوض کن؛ سپس اسلایدر <b>چیدمان زوایا</b> را تا ۱۰۰٪ ببر تا ببینی هر سه گوشه همیشه یک خط راست (۱۸۰°) می‌سازند!</p>
                <div class="pd-controls">
                    <label>جمع کردن زوایا کنار هم: <strong id="pd7-fv">۰٪</strong><input type="range" id="pd7-fold" min="0" max="100" value="0"></label>
                    <div id="pd7-ang" class="pd-readout"></div>
                </div>
                <canvas id="pd7-cv" width="600" height="290" class="pd-canvas"></canvas>
            `;
            const cv = document.getElementById('pd7-cv'), ctx = cv.getContext('2d'), fold = document.getElementById('pd7-fold');
            const pts = [{ x: 140, y: 235, c: '#ef4444', n: 'A' }, { x: 460, y: 235, c: '#2563eb', n: 'B' }, { x: 290, y: 75, c: '#16a34a', n: 'C' }];
            let drag = -1;
            const ang = (p, p1, p2) => {
                const v1x = p1.x - p.x, v1y = p1.y - p.y, v2x = p2.x - p.x, v2y = p2.y - p.y;
                return Math.round((Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / ((Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y)) || 1)))) * 180) / Math.PI);
            };
            function draw() {
                const t = Number(fold.value) / 100;
                document.getElementById('pd7-fv').textContent = `${fa(fold.value)}٪`;
                ctx.clearRect(0, 0, cv.width, cv.height);
                ctx.beginPath(); ctx.moveTo(pts[0].x, pts[0].y); ctx.lineTo(pts[1].x, pts[1].y); ctx.lineTo(pts[2].x, pts[2].y); ctx.closePath();
                ctx.fillStyle = 'rgba(122,182,72,.16)'; ctx.fill(); ctx.strokeStyle = '#14532d'; ctx.lineWidth = 2.5; ctx.stroke();
                const aA = ang(pts[0], pts[1], pts[2]), aB = ang(pts[1], pts[0], pts[2]), aC = Math.max(1, 180 - aA - aB);
                document.getElementById('pd7-ang').innerHTML = `<span style="color:#dc2626">∠A=${fa(aA)}°</span> + <span style="color:#2563eb">∠B=${fa(aB)}°</span> + <span style="color:#16a34a">∠C=${fa(aC)}°</span> = <b>${fa(aA + aB + aC)}°</b>`;
                if (t > 0.02) {
                    ctx.save(); ctx.globalAlpha = t;
                    const cx = 300, cy = 44, r = 36;
                    ctx.beginPath(); ctx.moveTo(cx - 100, cy); ctx.lineTo(cx + 100, cy); ctx.strokeStyle = '#334155'; ctx.setLineDash([5, 4]); ctx.stroke(); ctx.setLineDash([]);
                    const rA = (aA * Math.PI) / 180, rB = (aB * Math.PI) / 180, rC = (aC * Math.PI) / 180;
                    [[0, rA, '#ef4444'], [rA, rA + rB, '#2563eb'], [rA + rB, rA + rB + rC, '#16a34a']].forEach(([s, e, c]) => {
                        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, s, e); ctx.closePath(); ctx.fillStyle = c; ctx.fill();
                    });
                    ctx.restore();
                }
                pts.forEach((p) => {
                    ctx.beginPath(); ctx.arc(p.x, p.y, 10, 0, Math.PI * 2); ctx.fillStyle = p.c; ctx.fill();
                    ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
                    ctx.fillStyle = '#0f172a'; ctx.font = 'bold 12px Vazirmatn, sans-serif'; ctx.fillText(p.n, p.x - 4, p.y - 14);
                });
            }
            const xy = (e) => { const r = cv.getBoundingClientRect(); return { x: Math.max(24, Math.min(cv.width - 24, ((e.clientX - r.left) / r.width) * cv.width)), y: Math.max(28, Math.min(cv.height - 24, ((e.clientY - r.top) / r.height) * cv.height)) }; };
            cv.addEventListener('pointerdown', (e) => { const p = xy(e); drag = pts.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) < 22); });
            cv.addEventListener('pointermove', (e) => { if (drag < 0) return; const p = xy(e); pts[drag].x = p.x; pts[drag].y = p.y; draw(); });
            cv.addEventListener('pointerup', () => { drag = -1; });
            fold.addEventListener('input', draw);
            draw();
        }

        function labArea() {
            stage.innerHTML = `
                <p class="pd-desc">قاعده و ارتفاع مثلث را تغییر بده و اسلایدر <b>کپی و چرخش مثلث دوم</b> را بکش تا کشف کنی دو مثلث هم‌نهشت همیشه یک متوازی‌الاضلاع (به مساحت <b>قاعده × ارتفاع</b>) می‌سازند — پس مساحت یک مثلث دقیقاً <b>نصف</b> آن است!</p>
                <div class="pd-controls">
                    <label>قاعده: <strong id="ar-bv">۱۲</strong><input type="range" id="ar-b" min="80" max="200" value="140"></label>
                    <label>ارتفاع: <strong id="ar-hv">۸</strong><input type="range" id="ar-h" min="60" max="150" value="100"></label>
                    <label>چرخش مثلث هم‌نهشت: <strong id="ar-rv">۰٪</strong><input type="range" id="ar-r" min="0" max="100" value="0"></label>
                </div>
                <div id="ar-out" class="pd-readout"></div>
                <canvas id="ar-cv" width="560" height="240" class="pd-canvas"></canvas>
            `;
            const cv = document.getElementById('ar-cv'), ctx = cv.getContext('2d');
            const bEl = document.getElementById('ar-b'), hEl = document.getElementById('ar-h'), rEl = document.getElementById('ar-r');
            function draw() {
                const b = Number(bEl.value), h = Number(hEl.value), t = Number(rEl.value) / 100;
                const bu = Math.round(b / 12), hu = Math.round(h / 12);
                document.getElementById('ar-bv').textContent = fa(bu);
                document.getElementById('ar-hv').textContent = fa(hu);
                document.getElementById('ar-rv').textContent = `${fa(rEl.value)}٪`;
                document.getElementById('ar-out').innerHTML = `مساحت متوازی‌الاضلاع = <b>${fa(bu * hu)}</b> ← مساحت یک مثلث = <b>${fa((bu * hu) / 2)}</b> (نصف!)`;
                ctx.clearRect(0, 0, cv.width, cv.height);
                const ox = 170, oy = 195, shift = 45;
                // مثلث اصلی
                ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + b, oy); ctx.lineTo(ox + shift, oy - h); ctx.closePath();
                ctx.fillStyle = 'rgba(22,163,74,.45)'; ctx.fill(); ctx.strokeStyle = '#14532d'; ctx.lineWidth = 2; ctx.stroke();
                // مثلث دوم چرخان ۱۸۰ درجه حول وسط ضلع راست
                const mx = ox + (b + shift) / 2, my = oy - h / 2;
                ctx.save();
                ctx.translate(mx, my);
                ctx.rotate(t * Math.PI);
                ctx.translate(-mx, -my);
                ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + b, oy); ctx.lineTo(ox + shift, oy - h); ctx.closePath();
                ctx.fillStyle = 'rgba(59,130,246,.38)'; ctx.fill(); ctx.strokeStyle = '#1d4ed8'; ctx.lineWidth = 2; ctx.stroke();
                ctx.restore();
            }
            [bEl, hEl, rEl].forEach((e) => e.addEventListener('input', draw));
            draw();
        }

        function labInt() {
            stage.innerHTML = `
                <p class="pd-desc">عددها روی محور جهت دارند: علامت <b>+</b> یعنی رو به راست، علامت <b>−</b> یعنی <b>جهت را برعکس کن!</b> دو بار برعکس کردن جهت (منفی × منفی) تو را دوباره به سمت راست (مثبت) برمی‌گرداند!</p>
                <div class="pd-controls">
                    <label>عامل اول (a): <select id="in-a"><option value="3">+۳</option><option value="-3" selected>−۳</option></select></label>
                    <label>عامل دوم (b): <select id="in-b"><option value="2">+۲</option><option value="-2" selected>−۲</option></select></label>
                </div>
                <div id="in-out" class="pd-readout"></div>
                <canvas id="in-cv" width="560" height="150" class="pd-canvas"></canvas>
            `;
            const cv = document.getElementById('in-cv'), ctx = cv.getContext('2d');
            const aEl = document.getElementById('in-a'), bEl = document.getElementById('in-b');
            function draw() {
                const a = Number(aEl.value), b = Number(bEl.value), prod = a * b;
                const dirTxt = (a < 0 && b < 0) ? 'قدم رو به چپ را ۲ بار به سمت عقب رفتی = حرکت به راست (+)' : (prod < 0 ? 'یک‌بار برعکس شد = حرکت به چپ (−)' : 'هم‌جهت = حرکت به راست (+)');
                document.getElementById('in-out').innerHTML = `(${fa(a)}) × (${fa(b)}) = <b>${fa(prod)}</b> — ${dirTxt}`;
                ctx.clearRect(0, 0, cv.width, cv.height);
                const cy = 95, cx = 280, step = 30;
                ctx.beginPath(); ctx.moveTo(40, cy); ctx.lineTo(520, cy); ctx.strokeStyle = '#334155'; ctx.lineWidth = 2; ctx.stroke();
                for (let i = -7; i <= 7; i++) {
                    const x = cx + i * step;
                    ctx.beginPath(); ctx.moveTo(x, cy - 6); ctx.lineTo(x, cy + 6); ctx.stroke();
                    ctx.fillStyle = '#0f172a'; ctx.font = 'bold 11px Vazirmatn, sans-serif';
                    ctx.fillText(fa(i), x - 6, cy + 20);
                }
                const tx = cx + prod * step;
                ctx.beginPath(); ctx.moveTo(cx, cy - 18); ctx.quadraticCurveTo((cx + tx) / 2, 22, tx, cy - 18);
                ctx.strokeStyle = prod >= 0 ? '#16a34a' : '#dc2626'; ctx.lineWidth = 3; ctx.stroke();
                ctx.beginPath(); ctx.arc(tx, cy, 7, 0, Math.PI * 2); ctx.fillStyle = prod >= 0 ? '#16a34a' : '#dc2626'; ctx.fill();
            }
            [aEl, bEl].forEach((e) => e.addEventListener('change', draw));
            draw();
        }

        function labBal() {
            let xCount = 2, leftOnes = 3, rightOnes = 11;
            stage.innerHTML = `
                <p class="pd-desc">معادله یعنی ترازوی متعادل! هر کاری با یک کفه می‌کنی با کفهٔ دیگر هم بکن تا <b>یک x</b> تنها بماند:</p>
                <div class="pd-controls">
                    <button type="button" class="pd-ans" id="bl-sub1">➖ کم کردن ۱ واحد از دو کفه</button>
                    <button type="button" class="pd-ans" id="bl-div2">➗ نصف کردن هر دو کفه</button>
                    <button type="button" class="pd-ans" id="bl-rst">↺ شروع مجدد (2x + 3 = 11)</button>
                </div>
                <div id="bl-out" class="pd-readout"></div>
            `;
            function render() {
                const eq = `${xCount > 1 ? fa(xCount) : ''}x${leftOnes ? ' + ' + fa(leftOnes) : ''} = ${fa(rightOnes)}`;
                const solved = xCount === 1 && leftOnes === 0;
                document.getElementById('bl-out').innerHTML = `⚖️ وضعیت فعلی ترازو: <b dir="ltr">${eq}</b> ${solved ? ' ← ✅ کشف شد: x = ' + fa(rightOnes) : ''}`;
            }
            document.getElementById('bl-sub1').onclick = () => { if (leftOnes > 0 && rightOnes > 0) { leftOnes--; rightOnes--; } render(); };
            document.getElementById('bl-div2').onclick = () => { if (xCount % 2 === 0 && leftOnes % 2 === 0 && rightOnes % 2 === 0) { xCount /= 2; leftOnes /= 2; rightOnes /= 2; } render(); };
            document.getElementById('bl-rst').onclick = () => { xCount = 2; leftOnes = 3; rightOnes = 11; render(); };
            render();
        }

        function labPow() {
            stage.innerHTML = `
                <p class="pd-desc">هر بار توان را ۱ واحد کم می‌کنیم، عدد بر پایه تقسیم می‌شود! جدول زیر را تا توان ۰ پایین بیاور تا خودت کشف کنی چرا <b>a⁰ = ۱</b> است:</p>
                <div class="pd-controls">
                    <label>پایه: <select id="pw-base"><option value="2">۲</option><option value="3">۳</option><option value="5">۵</option></select></label>
                    <label>نمای فعلی: <strong id="pw-ev">۳</strong><input type="range" id="pw-exp" min="0" max="4" value="3"></label>
                </div>
                <div id="pw-out" class="pd-readout"></div>
            `;
            const bEl = document.getElementById('pw-base'), eEl = document.getElementById('pw-exp');
            function draw() {
                const b = Number(bEl.value), e = Number(eEl.value);
                document.getElementById('pw-ev').textContent = fa(e);
                const rows = [];
                for (let k = 4; k >= e; k--) {
                    rows.push(`${fa(b)}^${fa(k)} = <b>${fa(b ** k)}</b>${k > 0 ? ` <small>(÷${fa(b)} ← بعدی)</small>` : ' ← ✅ رسیدیم به ۱!'}`);
                }
                document.getElementById('pw-out').innerHTML = rows.join(' &nbsp;|&nbsp; ');
            }
            [bEl, eEl].forEach((el) => el.addEventListener('input', draw));
            draw();
        }

        const map = { tri: labTri, area: labArea, int: labInt, bal: labBal, pow: labPow };
        host.querySelectorAll('.pd-tab').forEach((b) => b.addEventListener('click', () => {
            host.querySelectorAll('.pd-tab').forEach((x) => x.classList.toggle('is-active', x === b));
            map[b.dataset.lab]?.();
        }));
        labTri();
    }

    /* ═══════════════ پایه هشتم (۵ آزمایشگاه کشف شهودی) ═══════════════ */
    function mountG8Labs(host) {
        host.innerHTML = `
            <div class="pd-tabs">
                <button type="button" class="pd-tab is-active" data-lab="pyth">📐 کشف دست‌ورزی فیثاغورس</button>
                <button type="button" class="pd-tab" data-lab="cong">🔺 هم‌نهشتی مثلث‌ها (SAS vs AAA)</button>
                <button type="button" class="pd-tab" data-lab="para">∥ خطوط موازی و مورب</button>
                <button type="button" class="pd-tab" data-lab="vec">🧭 جمع بردارها (مثلث و متوازی‌الاضلاع)</button>
                <button type="button" class="pd-tab" data-lab="sieve">🎲 غربال تعاملی اعداد اول</button>
            </div>
            <div id="pd-stage"></div>
        `;
        const stage = document.getElementById('pd-stage');

        function labPyth() {
            stage.innerHTML = `
                <p class="pd-desc">ضلع‌های <b>a</b> و <b>b</b> را تغییر بده و اسلایدر <b>لغزش ۴ مثلث</b> را از ۰٪ تا ۱۰۰٪ بکش. مساحت ۴ مثلث رنگی ثابت است — ببین چطور مساحت خالی از <b>a² + b²</b> دقیقاً به <b>c²</b> تبدیل می‌شود!</p>
                <div class="pd-controls">
                    <label>ساق a: <strong id="py-av">۸</strong><input type="range" id="py-a" min="50" max="125" value="80"></label>
                    <label>ساق b: <strong id="py-bv">۱۲</strong><input type="range" id="py-b" min="50" max="135" value="120"></label>
                    <label>لغزش مثلث‌ها: <strong id="py-sv">۰٪</strong><input type="range" id="py-s" min="0" max="100" value="0"></label>
                </div>
                <div id="py-readout" class="pd-readout"></div>
                <canvas id="py-cv" width="560" height="290" class="pd-canvas"></canvas>
            `;
            const cv = document.getElementById('py-cv'), ctx = cv.getContext('2d');
            const aEl = document.getElementById('py-a'), bEl = document.getElementById('py-b'), sEl = document.getElementById('py-s');
            function draw() {
                const a = Number(aEl.value), b = Number(bEl.value), t = Number(sEl.value) / 100;
                const aU = Math.round(a / 10), bU = Math.round(b / 10);
                document.getElementById('py-av').textContent = fa(aU);
                document.getElementById('py-bv').textContent = fa(bU);
                document.getElementById('py-sv').textContent = `${fa(sEl.value)}٪`;
                document.getElementById('py-readout').innerHTML = `a² = <b>${fa(aU * aU)}</b> · b² = <b>${fa(bU * bU)}</b> · a² + b² = <b>${fa(aU * aU + bU * bU)}</b> = c²`;
                ctx.clearRect(0, 0, cv.width, cv.height);
                const S = a + b, ox = Math.round((cv.width - S) / 2), oy = Math.round((cv.height - S) / 2);
                ctx.fillStyle = '#fef9c3'; ctx.fillRect(ox, oy, S, S);
                ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 2; ctx.strokeRect(ox, oy, S, S);
                ctx.fillStyle = '#92400e'; ctx.font = 'bold 14px Vazirmatn, sans-serif';
                if (t < 0.35) { ctx.fillText('a²', ox + a / 2 - 8, oy + a / 2); ctx.fillText('b²', ox + a + b / 2 - 8, oy + a + b / 2); }
                else if (t > 0.65) { ctx.fillText('c²', ox + S / 2 - 8, oy + S / 2 + 5); }
                const lerp = (p, q) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
                const tris = [
                    { p: [[ox + a, oy], [ox + S, oy], [ox + S, oy + b]], q: [[ox, oy], [ox + a, oy], [ox, oy + b]], col: '#3b82f6' },
                    { p: [[ox + a, oy], [ox + a, oy + b], [ox + S, oy + b]], q: [[ox + a, oy], [ox + S, oy], [ox + S, oy + b]], col: '#16a34a' },
                    { p: [[ox, oy + a], [ox + a, oy + a], [ox, oy + S]], q: [[ox + S, oy + b], [ox + S, oy + S], [ox + b, oy + S]], col: '#f59e0b' },
                    { p: [[ox + a, oy + a], [ox + a, oy + S], [ox, oy + S]], q: [[ox + b, oy + S], [ox, oy + S], [ox, oy + b]], col: '#ef4444' },
                ];
                tris.forEach((tr) => {
                    const v0 = lerp(tr.p[0], tr.q[0]), v1 = lerp(tr.p[1], tr.q[1]), v2 = lerp(tr.p[2], tr.q[2]);
                    ctx.beginPath(); ctx.moveTo(v0[0], v0[1]); ctx.lineTo(v1[0], v1[1]); ctx.lineTo(v2[0], v2[1]); ctx.closePath();
                    ctx.fillStyle = tr.col; ctx.globalAlpha = 0.85; ctx.fill(); ctx.globalAlpha = 1;
                    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
                });
            }
            [aEl, bEl, sEl].forEach((e) => e.addEventListener('input', draw));
            draw();
        }

        function labCong() {
            stage.innerHTML = `
                <p class="pd-desc">مثلث مرجع (چپ) ثابت است (ضلع‌های ۱۰ و ۹، زاویهٔ بین ۶۰°). مثلث دوم را تنظیم کن تا کشف کنی کی دو مثلث <b>هم‌نهشت</b> می‌شوند و چرا تساوی زوایا (AAA) به تنهایی کافی نیست!</p>
                <div class="pd-controls">
                    <label>ضلع ۱: <strong id="cg-1v">۱۰</strong><input type="range" id="cg-1" min="60" max="140" value="100"></label>
                    <label>ضلع ۲: <strong id="cg-2v">۹</strong><input type="range" id="cg-2" min="60" max="140" value="90"></label>
                    <label>زاویهٔ بین: <strong id="cg-av">۶۰°</strong><input type="range" id="cg-a" min="30" max="120" value="60"></label>
                </div>
                <div id="cg-st" class="pd-readout"></div>
                <canvas id="cg-cv" width="560" height="230" class="pd-canvas"></canvas>
            `;
            const cv = document.getElementById('cg-cv'), ctx = cv.getContext('2d');
            const s1 = document.getElementById('cg-1'), s2 = document.getElementById('cg-2'), ang = document.getElementById('cg-a');
            const tri = (ox, oy, a, b, d, col) => {
                const rad = (d * Math.PI) / 180;
                ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + a, oy); ctx.lineTo(ox + b * Math.cos(rad), oy - b * Math.sin(rad)); ctx.closePath();
                ctx.fillStyle = col; ctx.fill(); ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 2; ctx.stroke();
            };
            function draw() {
                const a = Number(s1.value), b = Number(s2.value), d = Number(ang.value);
                document.getElementById('cg-1v').textContent = fa(Math.round(a / 10));
                document.getElementById('cg-2v').textContent = fa(Math.round(b / 10));
                document.getElementById('cg-av').textContent = `${fa(d)}°`;
                const ok = Math.abs(a - 100) <= 5 && Math.abs(b - 90) <= 5 && Math.abs(d - 60) <= 3;
                document.getElementById('cg-st').innerHTML = ok ? '<span style="color:#15803d">✅ هم‌نهشت شدند (حالت ض‌ز‌ض / SAS)!</span>' : 'تنظیم کن تا ضلع‌ها ۱۰ و ۹ و زاویه ۶۰° شود.';
                ctx.clearRect(0, 0, cv.width, cv.height);
                tri(60, 185, 100, 90, 60, 'rgba(22,163,74,.38)');
                tri(310, 185, a, b, d, ok ? 'rgba(22,163,74,.55)' : 'rgba(59,130,246,.38)');
            }
            [s1, s2, ang].forEach((e) => e.addEventListener('input', draw));
            draw();
        }

        function labPara() {
            stage.innerHTML = `
                <p class="pd-desc">زاویهٔ خط مورب و میزان توازی را تغییر بده و ببین زوایای <b>متناظر</b> فقط وقتی خطوط کاملاً موازی‌اند برابرند!</p>
                <div class="pd-controls">
                    <label>زاویهٔ مورب: <strong id="pr-av">۶۵°</strong><input type="range" id="pr-ang" min="35" max="145" value="65"></label>
                    <label>انحراف از توازی: <strong id="pr-tv">۰°</strong><input type="range" id="pr-tilt" min="-15" max="15" value="0"></label>
                </div>
                <div id="pr-out" class="pd-readout"></div>
                <canvas id="pr-cv" width="560" height="230" class="pd-canvas"></canvas>
            `;
            const cv = document.getElementById('pr-cv'), ctx = cv.getContext('2d');
            const aE = document.getElementById('pr-ang'), tE = document.getElementById('pr-tilt');
            function draw() {
                const ang = Number(aE.value), tilt = Number(tE.value);
                document.getElementById('pr-av').textContent = `${fa(ang)}°`;
                document.getElementById('pr-tv').textContent = tilt === 0 ? '۰° (موازی)' : `${fa(tilt)}°`;
                document.getElementById('pr-out').innerHTML = `بالا: <b>${fa(ang)}°</b> · پایین: <b>${fa(ang - tilt)}°</b> · ` + (tilt === 0 ? '<span style="color:#15803d">✅ متناظرها برابرند!</span>' : '<span style="color:#dc2626">❌ توازی به‌هم خورد!</span>');
                ctx.clearRect(0, 0, cv.width, cv.height);
                ctx.lineWidth = 3; ctx.strokeStyle = '#14532d';
                ctx.beginPath(); ctx.moveTo(60, 75); ctx.lineTo(500, 75); ctx.stroke();
                const dy = Math.tan((tilt * Math.PI) / 180) * 220;
                ctx.strokeStyle = tilt === 0 ? '#14532d' : '#dc2626';
                ctx.beginPath(); ctx.moveTo(60, 165 - dy); ctx.lineTo(500, 165 + dy); ctx.stroke();
                const dx = 100 / Math.tan((ang * Math.PI) / 180);
                ctx.strokeStyle = '#2563eb'; ctx.beginPath(); ctx.moveTo(280 + dx, 20); ctx.lineTo(280 - dx, 215); ctx.stroke();
            }
            [aE, tE].forEach((e) => e.addEventListener('input', draw));
            draw();
        }

        function labVec() {
            stage.innerHTML = `
                <p class="pd-desc">نوک بردارهای آبی و سبز را بکش و ببین بردار قرمز (برآیند <b>a + b</b>) همیشه با قرار دادن دمِ دوم روی سرِ اول ساخته می‌شود!</p>
                <div id="vc-out" class="pd-readout"></div>
                <canvas id="vc-cv" width="560" height="260" class="pd-canvas"></canvas>
            `;
            const cv = document.getElementById('vc-cv'), ctx = cv.getContext('2d');
            const ox = 280, oy = 150, scale = 25;
            const v1 = { x: 3, y: -2 }, v2 = { x: 2, y: 3 };
            let drag = null;
            function arrow(x1, y1, x2, y2, col, w) {
                ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.strokeStyle = col; ctx.lineWidth = w; ctx.stroke();
                ctx.beginPath(); ctx.arc(x2, y2, 6, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
            }
            function draw() {
                ctx.clearRect(0, 0, cv.width, cv.height);
                ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 1;
                for (let x = ox % scale; x < cv.width; x += scale) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, cv.height); ctx.stroke(); }
                for (let y = oy % scale; y < cv.height; y += scale) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cv.width, y); ctx.stroke(); }
                ctx.strokeStyle = '#64748b'; ctx.lineWidth = 1.5;
                ctx.beginPath(); ctx.moveTo(0, oy); ctx.lineTo(cv.width, oy); ctx.moveTo(ox, 0); ctx.lineTo(ox, cv.height); ctx.stroke();
                const p1x = ox + v1.x * scale, p1y = oy - v1.y * scale;
                const p2x = ox + v2.x * scale, p2y = oy - v2.y * scale;
                const sx = ox + (v1.x + v2.x) * scale, sy = oy - (v1.y + v2.y) * scale;
                arrow(ox, oy, p1x, p1y, '#2563eb', 3);
                arrow(ox, oy, p2x, p2y, '#16a34a', 3);
                ctx.setLineDash([4, 4]); arrow(p1x, p1y, sx, sy, '#94a3b8', 1.5); ctx.setLineDash([]);
                arrow(ox, oy, sx, sy, '#dc2626', 3.5);
                document.getElementById('vc-out').innerHTML = `<span style="color:#2563eb">a=(${fa(v1.x)},${fa(v1.y)})</span> + <span style="color:#16a34a">b=(${fa(v2.x)},${fa(v2.y)})</span> = <b style="color:#dc2626">(${fa(v1.x + v2.x)},${fa(v1.y + v2.y)})</b>`;
            }
            const xy = (e) => { const r = cv.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * cv.width, y: ((e.clientY - r.top) / r.height) * cv.height }; };
            cv.addEventListener('pointerdown', (e) => {
                const p = xy(e);
                if (Math.hypot(p.x - (ox + v1.x * scale), p.y - (oy - v1.y * scale)) < 18) drag = v1;
                else if (Math.hypot(p.x - (ox + v2.x * scale), p.y - (oy - v2.y * scale)) < 18) drag = v2;
            });
            cv.addEventListener('pointermove', (e) => {
                if (!drag) return;
                const p = xy(e);
                drag.x = Math.max(-9, Math.min(9, Math.round((p.x - ox) / scale)));
                drag.y = Math.max(-5, Math.min(5, Math.round((oy - p.y) / scale)));
                draw();
            });
            cv.addEventListener('pointerup', () => { drag = null; });
            draw();
        }

        function labSieve() {
            const crossed = new Set([1]);
            const primes = new Set();
            stage.innerHTML = `
                <p class="pd-desc">روی کوچک‌ترین عدد خط‌نخورده (۲، ۳، ۵، …) کلیک کن تا مضرب‌هایش خط بخورند و اعداد اول ۱ تا ۳۰ را خودت کشف کنی!</p>
                <div id="sv-grid" style="display:grid;grid-template-columns:repeat(6,1fr);gap:6px;max-width:420px;margin-inline:auto"></div>
                <div id="sv-msg" class="pd-readout">روی عدد ۲ بزن تا مضرب‌هایش حذف شوند.</div>
            `;
            function render() {
                const g = document.getElementById('sv-grid');
                g.innerHTML = Array.from({ length: 30 }, (_, i) => i + 1).map((n) => {
                    const isP = primes.has(n), isX = crossed.has(n);
                    const bg = isP ? '#16a34a' : (isX ? '#e2e8f0' : '#ffffff');
                    const col = isP ? '#fff' : (isX ? '#94a3b8' : '#0f172a');
                    return `<button type="button" data-n="${n}" style="padding:8px;border-radius:10px;border:1.5px solid #cbd5e1;background:${bg};color:${col};font-weight:900;cursor:pointer;${isX ? 'text-decoration:line-through' : ''}">${fa(n)}</button>`;
                }).join('');
                g.querySelectorAll('button').forEach((b) => b.onclick = () => {
                    const n = Number(b.dataset.n);
                    if (crossed.has(n)) return;
                    primes.add(n);
                    for (let m = n * 2; m <= 30; m += n) crossed.add(m);
                    document.getElementById('sv-msg').textContent = `✅ عدد ${fa(n)} اول است و مضرب‌هایش خط خوردند!`;
                    render();
                });
            }
            render();
        }

        const map = { pyth: labPyth, cong: labCong, para: labPara, vec: labVec, sieve: labSieve };
        host.querySelectorAll('.pd-tab').forEach((b) => b.addEventListener('click', () => {
            host.querySelectorAll('.pd-tab').forEach((x) => x.classList.toggle('is-active', x === b));
            map[b.dataset.lab]?.();
        }));
        labPyth();
    }

    /* ═══════════════ پایه نهم (۴ آزمایشگاه کشف شهودی) ═══════════════ */
    function mountG9Labs(host) {
        host.innerHTML = `
            <div class="pd-tabs">
                <button type="button" class="pd-tab is-active" data-lab="binom">🟩 کشف اتحاد (a+b)²</button>
                <button type="button" class="pd-tab" data-lab="circle">⭕ زاویهٔ مرکزی و محاطی</button>
                <button type="button" class="pd-tab" data-lab="spiral">🌀 حلزون اعداد گنگ (√n)</button>
                <button type="button" class="pd-tab" data-lab="line">📈 کشف شیب و معادلهٔ خط</button>
            </div>
            <div id="pd-stage"></div>
        `;
        const stage = document.getElementById('pd-stage');

        function labBinom() {
            stage.innerHTML = `
                <p class="pd-desc">اندازهٔ <b>a</b> و <b>b</b> را تغییر بده تا ببینی مربع <b>(a+b)²</b> همیشه از ۴ قطعهٔ <b>a² + 2ab + b²</b> ساخته می‌شود.</p>
                <div class="pd-controls">
                    <label>a: <strong id="bn-av">۹</strong><input type="range" id="bn-a" min="40" max="130" value="90"></label>
                    <label>b: <strong id="bn-bv">۵</strong><input type="range" id="bn-b" min="30" max="100" value="50"></label>
                </div>
                <div id="bn-out" class="pd-readout"></div>
                <canvas id="bn-cv" width="480" height="240" class="pd-canvas"></canvas>
            `;
            const cv = document.getElementById('bn-cv'), ctx = cv.getContext('2d'), aE = document.getElementById('bn-a'), bE = document.getElementById('bn-b');
            function draw() {
                const a = Number(aE.value), b = Number(bE.value), au = Math.round(a / 10), bu = Math.round(b / 10);
                document.getElementById('bn-av').textContent = fa(au); document.getElementById('bn-bv').textContent = fa(bu);
                document.getElementById('bn-out').innerHTML = `(${fa(au)}+${fa(bu)})² = ${fa((au + bu) ** 2)} = <b>${fa(au * au)}</b> + <b>${fa(2 * au * bu)}</b> + <b>${fa(bu * bu)}</b>`;
                ctx.clearRect(0, 0, cv.width, cv.height);
                const ox = Math.round((cv.width - a - b) / 2), oy = 14;
                const box = (x, y, w, h, f, t) => { ctx.fillStyle = f; ctx.fillRect(x, y, w, h); ctx.strokeStyle = '#0f172a'; ctx.strokeRect(x, y, w, h); ctx.fillStyle = '#0f172a'; ctx.font = 'bold 13px Vazirmatn, sans-serif'; ctx.fillText(t, x + w / 2 - 10, y + h / 2 + 4); };
                box(ox, oy, a, a, '#bbf7d0', 'a²'); box(ox + a, oy, b, a, '#bfdbfe', 'ab');
                box(ox, oy + a, a, b, '#bfdbfe', 'ab'); box(ox + a, oy + a, b, b, '#fde68a', 'b²');
            }
            [aE, bE].forEach((e) => e.addEventListener('input', draw)); draw();
        }

        function labCircle() {
            stage.innerHTML = `
                <p class="pd-desc">رأس سبز (P) را روی محیط دایره جابه‌جا کن و ببین زاویهٔ محاطی همیشه دقیقاً <b>نصف زاویهٔ مرکزی</b> می‌ماند!</p>
                <div class="pd-controls">
                    <label>مرکزی: <strong id="cr-cv">۱۰۰°</strong><input type="range" id="cr-c" min="40" max="150" value="100"></label>
                    <label>مکان P: <strong id="cr-pv">۲۷۰°</strong><input type="range" id="cr-p" min="195" max="345" value="270"></label>
                </div>
                <div id="cr-out" class="pd-readout"></div>
                <canvas id="cr-cv" width="480" height="250" class="pd-canvas"></canvas>
            `;
            const cv = document.getElementById('cr-cv'), ctx = cv.getContext('2d'), cE = document.getElementById('cr-c'), pE = document.getElementById('cr-p');
            function draw() {
                const cD = Number(cE.value), pD = Number(pE.value);
                document.getElementById('cr-cv').textContent = `${fa(cD)}°`; document.getElementById('cr-pv').textContent = `${fa(pD)}°`;
                document.getElementById('cr-out').innerHTML = `مرکزی = <b>${fa(cD)}°</b> · محاطی = <b style="color:#15803d">${fa(cD / 2)}°</b>`;
                ctx.clearRect(0, 0, cv.width, cv.height);
                const cx = 240, cy = 125, r = 95;
                ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.strokeStyle = '#334155'; ctx.lineWidth = 2; ctx.stroke();
                const a1 = ((90 - cD / 2) * Math.PI) / 180, a2 = ((90 + cD / 2) * Math.PI) / 180, ap = (pD * Math.PI) / 180;
                const A = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)], B = [cx + r * Math.cos(a2), cy + r * Math.sin(a2)], P = [cx + r * Math.cos(ap), cy + r * Math.sin(ap)];
                ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(cx, cy); ctx.lineTo(B[0], B[1]); ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 2.5; ctx.stroke();
                ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(P[0], P[1]); ctx.lineTo(B[0], B[1]); ctx.strokeStyle = '#16a34a'; ctx.lineWidth = 2.5; ctx.stroke();
                ctx.beginPath(); ctx.arc(P[0], P[1], 7, 0, Math.PI * 2); ctx.fillStyle = '#16a34a'; ctx.fill();
            }
            [cE, pE].forEach((e) => e.addEventListener('input', draw)); draw();
        }

        function labSpiral() {
            stage.innerHTML = `
                <p class="pd-desc">هر بار یک ضلع عمودی به طول ۱ اضافه کن تا حلزون تئودوروس طول‌های گنگِ <b>√۲، √۳، √۴، …</b> را بسازد!</p>
                <div class="pd-controls">
                    <label>تعداد مثلث‌ها (n): <strong id="sp-nv">۵</strong><input type="range" id="sp-n" min="1" max="12" value="5"></label>
                </div>
                <div id="sp-out" class="pd-readout"></div>
                <canvas id="sp-cv" width="480" height="250" class="pd-canvas"></canvas>
            `;
            const cv = document.getElementById('sp-cv'), ctx = cv.getContext('2d'), nE = document.getElementById('sp-n');
            function draw() {
                const n = Number(nE.value);
                document.getElementById('sp-nv').textContent = fa(n);
                document.getElementById('sp-out').innerHTML = `وتر آخر = <b>√${fa(n + 1)} ≈ ${fa(Math.sqrt(n + 1).toFixed(2))}</b>`;
                ctx.clearRect(0, 0, cv.width, cv.height);
                const cx = 240, cy = 125, unit = 32;
                let angle = 0;
                for (let k = 1; k <= n; k++) {
                    const r = Math.sqrt(k) * unit;
                    const x1 = cx + r * Math.cos(angle), y1 = cy + r * Math.sin(angle);
                    const stepA = Math.atan2(1, Math.sqrt(k));
                    const r2 = Math.sqrt(k + 1) * unit;
                    const x2 = cx + r2 * Math.cos(angle + stepA), y2 = cy + r2 * Math.sin(angle + stepA);
                    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(x1, y1); ctx.lineTo(x2, y2); ctx.closePath();
                    ctx.fillStyle = `hsla(${k * 28}, 75%, 60%, 0.35)`; ctx.fill();
                    ctx.strokeStyle = '#0f172a'; ctx.lineWidth = 1.5; ctx.stroke();
                    angle += stepA;
                }
            }
            nE.addEventListener('input', draw); draw();
        }

        function labLine() {
            stage.innerHTML = `
                <p class="pd-desc">شیب (<b>m</b>) و عرض از مبدأ (<b>b</b>) را تغییر بده و ببین هر واحد حرکت به راست، خط را دقیقاً <b>m</b> واحد بالا یا پایین می‌برد!</p>
                <div class="pd-controls">
                    <label>شیب (m): <strong id="ln-mv">۱</strong><input type="range" id="ln-m" min="-3" max="3" step="0.5" value="1"></label>
                    <label>عرض از مبدأ (b): <strong id="ln-bv">۱</strong><input type="range" id="ln-b" min="-3" max="3" step="1" value="1"></label>
                </div>
                <div id="ln-out" class="pd-readout"></div>
                <canvas id="ln-cv" width="480" height="240" class="pd-canvas"></canvas>
            `;
            const cv = document.getElementById('ln-cv'), ctx = cv.getContext('2d'), mE = document.getElementById('ln-m'), bE = document.getElementById('ln-b');
            function draw() {
                const m = Number(mE.value), b = Number(bE.value);
                document.getElementById('ln-mv').textContent = fa(m); document.getElementById('ln-bv').textContent = fa(b);
                document.getElementById('ln-out').innerHTML = `معادلهٔ خط: <b dir="ltr">y = ${fa(m)}x ${b >= 0 ? '+ ' + fa(b) : '− ' + fa(Math.abs(b))}</b>`;
                ctx.clearRect(0, 0, cv.width, cv.height);
                const cx = 240, cy = 120, sc = 24;
                ctx.strokeStyle = '#cbd5e1'; ctx.lineWidth = 1;
                for (let x = cx % sc; x < cv.width; x += sc) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, cv.height); ctx.stroke(); }
                for (let y = cy % sc; y < cv.height; y += sc) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cv.width, y); ctx.stroke(); }
                ctx.strokeStyle = '#475569'; ctx.lineWidth = 1.5;
                ctx.beginPath(); ctx.moveTo(0, cy); ctx.lineTo(cv.width, cy); ctx.moveTo(cx, 0); ctx.lineTo(cx, cv.height); ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(cx - 8 * sc, cy - (m * -8 + b) * sc);
                ctx.lineTo(cx + 8 * sc, cy - (m * 8 + b) * sc);
                ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 3; ctx.stroke();
                ctx.beginPath(); ctx.arc(cx, cy - b * sc, 6, 0, Math.PI * 2); ctx.fillStyle = '#dc2626'; ctx.fill();
            }
            [mE, bE].forEach((e) => e.addEventListener('input', draw)); draw();
        }

        const map = { binom: labBinom, circle: labCircle, spiral: labSpiral, line: labLine };
        host.querySelectorAll('.pd-tab').forEach((b) => b.addEventListener('click', () => {
            host.querySelectorAll('.pd-tab').forEach((x) => x.classList.toggle('is-active', x === b));
            map[b.dataset.lab]?.();
        }));
        labBinom();
    }

    function mountProofsDiscovery() {
        const dash = document.getElementById('proofs-dashboard');
        if (!dash) return;
        let host = document.getElementById('proofs-discovery-host');
        if (!host) {
            host = document.createElement('div');
            host.id = 'proofs-discovery-host';
            dash.prepend(host);
        }
        let activeGrade = getUserGrade();

        function renderGrade(g) {
            activeGrade = g;
            host.innerHTML = `
                <div class="pd-lab">
                    <div class="pd-lab__head" style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
                        <div>
                            <span class="pd-badge">آزمایشگاه کشف شهودی خوارزمی</span>
                            <h3>🔬 خودت بساز، بکش و کشف کن این فرمول‌ها از کجا می‌آیند!</h3>
                        </div>
                        <div class="pd-grade-switch" style="display:flex;gap:6px">
                            <button type="button" class="pd-tab ${g === 7 ? 'is-active' : ''}" data-pdg="7">پایه هفتم</button>
                            <button type="button" class="pd-tab ${g === 8 ? 'is-active' : ''}" data-pdg="8">پایه هشتم</button>
                            <button type="button" class="pd-tab ${g === 9 ? 'is-active' : ''}" data-pdg="9">پایه نهم</button>
                        </div>
                    </div>
                    <div id="pd-body"></div>
                </div>
            `;
            const body = document.getElementById('pd-body');
            if (g === 7) mountG7Labs(body);
            else if (g === 9) mountG9Labs(body);
            else mountG8Labs(body);

            host.querySelectorAll('[data-pdg]').forEach((b) => b.addEventListener('click', () => {
                renderGrade(Number(b.dataset.pdg));
            }));
        }

        renderGrade(activeGrade);
    }

    window.mountProofsDiscovery = mountProofsDiscovery;
})();
