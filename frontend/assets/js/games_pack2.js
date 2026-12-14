/**
 * راند ۲۳ — بستهٔ ۲ (بازطراحی کامل از صفر)
 * ۶) قطار مرتب‌سازی  ۷) معدن کسرها  ۸) مسیر اعداد  ۹) درست/غلط برق‌آسا  ۱۰) چشم هندسه
 */
(function () {
    'use strict';
    const K = () => window.GamesHub._internal;
    /* پل‌های محلی — بعضی بازی‌ها helperها را بدون پیشوند I صدا می‌زنند */
    let _K = null;
    const pick = (arr) => (_K || (_K = K())).pick(arr);
    const randInt = (a, b) => (_K || (_K = K())).randInt(a, b);
    const shuffle = (arr) => (_K || (_K = K())).shuffle(arr);

    /* ═══════════════ ۶) قطار مرتب‌سازی ═══════════════ */
    window.GamesHub.register({
        id: 'train', emoji: '🚂', title: 'قطار مرتب‌سازی', tag: 'منطق', hue: '#06b6d4', grades: [7, 8],
        desc: 'واگن‌های جواب را از کوچک به بزرگ سوار قطار کن — با هر مرحله قطار تندتر می‌رود!',
        art: '🚂🛤️',
        mount(box) {
            const I = K();
            const st = I.makeState({ time: -1, lives: 3 });
            const lv = I.difficulty().level;
            let roundN = 0, sorted = [], pool = [], chosenVals = [];

            box.innerHTML = I.stageTemplate('train', `
                <div class="tr-rail">
                    <div class="tr-train" id="tr-train">
                        <span class="tr-loco">🚂</span>
                        <div class="tr-wagons" id="tr-wagons"></div>
                    </div>
                </div>
                <div class="tr-q" id="tr-q">از کوچک به بزرگ به واگن‌ها بزن:</div>
                <div class="tr-pool" id="tr-pool"></div>
                <div class="tr-msg" id="tr-msg"></div>
            `);
            const stage = box.querySelector('.gg-stage');
            const wagonsEl = box.querySelector('#tr-wagons');
            const poolEl = box.querySelector('#tr-pool');
            const msgEl = box.querySelector('#tr-msg');
            const qEl = box.querySelector('#tr-q');
            I.bindMuteBtn();
            I.updateHud(st);

            function newRound() {
                roundN += 1;
                st.level = roundN;
                I.updateHud(st);
                const n = Math.min(6, 3 + Math.floor(roundN / 2));
                const set = new Set();
                /* حلقهٔ محدود: فقط جواب‌های عددی (کسرها قابل مرتب‌سازی نیستند) — اگر مولد تکرار کرد بازی معلق نمی‌شود */
                for (let guard = 0; set.size < n && guard < 200; guard++) {
                    const q = I.makeQuestion('arith', lv);
                    if (q && typeof q.ans === 'number' && Number.isFinite(q.ans)) set.add(q.ans);
                }
                /* پشتیبان قطعی: تا n عدد متمایز */
                for (let k = 0; set.size < n; k++) set.add(300 + k * 11 + roundN);
                pool = I.shuffle([...set]);
                sorted = [...set].sort((a, b) => a - b);
                chosenVals = [];
                qEl.textContent = `از کوچک به بزرگ بزن (${I.faNum(n)} واگن):`;
                paint();
                msgEl.textContent = 'کوچک‌ترین را اول سوار کن!';
            }
            function paint() {
                wagonsEl.innerHTML = chosenVals.map((v, i) => `<span class="tr-wagon ${sorted[i] === v ? 'is-ok' : 'is-bad'}">${I.faNum(v)}</span>`).join('');
                poolEl.innerHTML = pool.map((v, i) => `
                    <button type="button" class="tr-num${v === null ? ' is-used' : ''}" data-i="${i}" ${v === null ? 'disabled' : ''}>${I.faNum(v)}</button>
                `).join('');
                poolEl.querySelectorAll('.tr-num').forEach(b => b.addEventListener('click', () => tap(Number(b.dataset.i))));
            }
            function tap(i) {
                if (!st.running || pool[i] === null) return;
                const v = pool[i];
                const expected = sorted[chosenVals.length];
                pool[i] = null;
                chosenVals.push(v);
                if (v === expected) {
                    I.sfx.pop();
                    paint();
                    const pct = chosenVals.length / sorted.length * 80 + 10;
                    I.burst(stage, pct, 30, { count: 8, colors: ['#22d3ee', '#38bdf8'] });
                    if (chosenVals.length === sorted.length) {
                        I.onAnswer(st, true, stage, { x: 50, y: 40, bonus: 8 + roundN * 2 });
                        msgEl.textContent = '🎉 قطار راه افتاد! تووووت!';
                        trainGo();
                        I.later(st, () => { if (st.running) newRound(); }, 800);
                    }
                } else {
                    // برگشت واگن غلط
                    chosenVals.pop();
                    pool[i] = v;
                    I.sfx.wrong();
                    I.shake(stage, 0.8);
                    msgEl.textContent = `❌ واگن اشتباهی بود — رتبهٔ ${I.faNum(chosenVals.length + 1)} باید مقدار درستش را بگیرد`;
                    I.onAnswer(st, false, stage, { x: 50, y: 55 });
                    paint();
                }
            }
            function trainGo() {
                const t = box.querySelector('#tr-train');
                if (!t) return;
                t.classList.remove('is-go');
                void t.offsetWidth;
                t.classList.add('is-go');
            }
            st.onOver = () => I.gameOver({ id: 'train', title: 'قطار مرتب‌سازی' }, st, box, { detail: `· ${I.faNum(roundN)} قطار` });
            I.startTimer(st); /* بی‌زمان: st.running روشن می‌شود */
            newRound();
            return () => I.stopTimer(st);
        },
    });

    /* ═══════════════ ۷) معدن کسرها — کسر تصویری ═══════════════ */
    window.GamesHub.register({
        id: 'fraction', emoji: '🍕', title: 'معدن کسرها', tag: 'کسر', hue: '#ec4899', grades: [7, 8, 9],
        desc: 'با دایره‌های رنگی کسرها را ببین: مقایسه کن، مساوی پیدا کن، جمع بزن — کسر با چشم یاد گرفته می‌شود!',
        art: '🍕⚖️',
        mount(box) {
            const I = K();
            const st = I.makeState({ time: 100, lives: 3 });
            const lv = I.difficulty().level;
            let roundN = 0, answered = false;

            box.innerHTML = I.stageTemplate('fraction', `
                <div class="fr-q" id="fr-q"></div>
                <div class="fr-visual" id="fr-visual"></div>
                <div class="fr-opts" id="fr-opts"></div>
            `);
            const stage = box.querySelector('.gg-stage');
            const qEl = box.querySelector('#fr-q');
            const visEl = box.querySelector('#fr-visual');
            const optsEl = box.querySelector('#fr-opts');
            I.bindMuteBtn();
            I.updateHud(st);

            function pieSvg(n, d, color, label) {
                // دایرهٔ کسر — n بخش پر از d بخش
                const R = 44, C = 2 * Math.PI * R;
                let segs = '';
                for (let i = 0; i < d; i++) {
                    const filled = i < n;
                    const off = (C / d) * i;
                    segs += `<circle r="${R}" cx="60" cy="60" fill="none"
                        stroke="${filled ? color : 'rgba(148,163,184,0.35)'}"
                        stroke-width="15" stroke-dasharray="${(C / d - 2).toFixed(2)} ${C}"
                        stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 60 60)"/>`;
                }
                return `<svg viewBox="0 0 120 120" class="fr-pie">${segs}
                    <text x="60" y="66" text-anchor="middle" class="fr-pie__lbl">${label}</text></svg>`;
            }
            function fracTxt(s) { return I.esc(s); }
            /* چهار گزینهٔ متمایز (بر پایهٔ ارزش عددی: ۲/۴ و ۱/۲ یکی شمرده می‌شوند) که همیشه جواب را دارند */
            const opts4 = (ans, cands) => I.answerOptions({ ans, options: cands }, 4);

            function newRound() {
                roundN += 1;
                st.level = roundN;
                answered = false;
                I.updateHud(st);
                const sampad = I.difficulty().isSampad;
                const kind = lv === 1 ? pick(['cmp', 'eq']) : pick(['cmp', 'eq', 'add']);
                const kindEff = (sampad && kind === 'cmp') ? pick(['mul', 'add', 'cmp']) : kind;
                if (kindEff === 'cmp') {
                    let n1 = 1, d1 = 2, n2 = 1, d2 = 3, a = 0, b = 0;
                    /* دو کسر با ارزش‌های متفاوت (تلاش محدود + پشتیبان قطعی) */
                    for (let g = 0; g < 40; g++) {
                        d1 = I.randInt(2, 9); n1 = I.randInt(1, d1 - 1);
                        d2 = I.randInt(2, 9); n2 = I.randInt(1, d2 - 1);
                        a = n1 / d1; b = n2 / d2;
                        if (Math.abs(a - b) > 1e-9) break;
                    }
                    if (Math.abs(a - b) < 1e-9) { n1 = 1; d1 = 2; n2 = 2; d2 = 3; a = 0.5; b = 2 / 3; }
                    const fa = `${n1}/${d1}`, fb = `${n2}/${d2}`;
                    const ans = a > b ? fa : fb;
                    qEl.innerHTML = `کدام کسر بزرگ‌تر است؟`;
                    visEl.innerHTML = pieSvg(n1, d1, '#ec4899', fa) + pieSvg(n2, d2, '#8b5cf6', fb);
                    paintOpts(opts4(ans, [fa, fb, `${n1}/${d1 + 1}`, `${Math.max(1, n2 - 1)}/${d2}`, `${n1 + 1}/${d1}`, `${Math.max(1, n1 - 1)}/${d1}`]), ans);
                } else if (kindEff === 'eq') {
                    const d = I.randInt(2, 9), k = I.randInt(2, 4), n = I.randInt(1, d - 1);
                    qEl.innerHTML = `کدام کسر با <b>${n}/${d}</b> برابر است؟`;
                    visEl.innerHTML = pieSvg(n, d, '#f59e0b', `${n}/${d}`) + '<span class="fr-qmark">= ؟</span>';
                    const ans = `${n * k}/${d * k}`;
                    paintOpts(opts4(ans, [ans, `${n * k}/${d}`, `${n}/${d * k}`, `${n + k}/${d * k}`]), ans);
                } else if (kindEff === 'mul') {
                    /* راند ۲۴: ضرب کسرها — ویژهٔ سمپاد */
                    const d1 = I.randInt(2, 6), n1 = I.randInt(1, d1 - 1);
                    const d2 = I.randInt(2, 6), n2 = I.randInt(1, d2 - 1);
                    const num = n1 * n2, den = d1 * d2;
                    const g = I.gcd(num, den);
                    const ans = g > 1 ? `${num / g}/${den / g}` : `${num}/${den}`;
                    const alt = `${num}/${den}`;
                    qEl.innerHTML = `<b>${n1}/${d1}</b> × <b>${n2}/${d2}</b> = ؟`;
                    visEl.innerHTML = pieSvg(n1, d1, '#ec4899', `${n1}/${d1}`) +
                        '<span class="fr-plus">×</span>' +
                        pieSvg(n2, d2, '#8b5cf6', `${n2}/${d2}`) +
                        '<span class="fr-plus">=</span>' +
                        '<span class="fr-qmark">؟</span>';
                    paintOpts(opts4(ans, [ans, `${num + 1}/${den}`, `${n1 * n2}/${d1 + d2}`, `${n1 + n2}/${den}`]), ans);
                } else {
                    const d = I.randInt(2, 8);
                    const n1 = I.randInt(1, d - 1);
                    const n2 = Math.max(1, Math.min(d - n1 - 1, I.randInt(1, d - 1)));
                    const num = n1 + n2;
                    const g = I.gcd(num, d);
                    const ans = g > 1 ? `${num / g}/${d / g}` : `${num}/${d}`;
                    const alt = `${num}/${d}`;
                    qEl.innerHTML = `<b>${n1}/${d}</b> + <b>${n2}/${d}</b> = ؟`;
                    visEl.innerHTML = pieSvg(n1, d, '#ec4899', `${n1}/${d}`) +
                        '<span class="fr-plus">+</span>' +
                        pieSvg(n2, d, '#8b5cf6', `${n2}/${d}`) +
                        '<span class="fr-plus">=</span>' +
                        pieSvg(num, d, '#10b981', alt);
                    paintOpts(opts4(ans, [ans, `${num + 1}/${d}`, `${num}/${d + 1}`, `${Math.max(1, num - 1)}/${d}`]), ans);
                }
            }
            function paintOpts(opts, ans) {
                optsEl.innerHTML = opts.map(o => `<button type="button" class="fr-opt" data-v="${fracTxt(o)}">${fracTxt(o)}</button>`).join('');
                optsEl.querySelectorAll('.fr-opt').forEach(b => b.addEventListener('click', () => {
                    if (!st.running || answered) return;
                    answered = true;
                    const ok = I.isAns({ ans }, b.dataset.v);
                    b.classList.add(ok ? 'is-ok' : 'is-bad');
                    I.onAnswer(st, ok, stage, { x: 50, y: 55, hint: ok ? 'درسته! 🍕' : `جواب: ${I.ansText(ans)}` });
                    I.later(st, () => { if (st.running) newRound(); }, ok ? 420 : 850);
                }));
            }
            st.onOver = () => I.gameOver({ id: 'fraction', title: 'معدن کسرها' }, st, box, { detail: `· ${I.faNum(roundN)} معما` });
            st.timeTotal = 100;
            newRound();
            I.startTimer(st, { total: 100 });
            return () => I.stopTimer(st);
        },
    });

    /* ═══════════════ ۸) مسیر اعداد — خط اعداد ═══════════════ */
    window.GamesHub.register({
        id: 'numline', emoji: '🪜', title: 'مسیر اعداد', tag: 'منفی‌ها', hue: '#84cc16', grades: [7, 8],
        desc: 'شخصک روی خط اعداد راه می‌رود — عبارت را در ذهنت حل کن و روی جای درست بایست! منفی‌ها دیگر ترسناک نیستند.',
        art: '🪜➖',
        mount(box) {
            const I = K();
            const st = I.makeState({ time: -1, lives: 3 });
            const lv = I.difficulty().level;
            let span = 10, cur = 0, target = 0, exprText = '', roundN = 0, lock = false;

            box.innerHTML = I.stageTemplate('numline', `
                <div class="nl-q" id="nl-q"></div>
                <div class="nl-world" id="nl-world">
                    <div class="nl-line" id="nl-line"></div>
                    <div class="nl-player" id="nl-player">🧍</div>
                </div>
                <div class="nl-ctrls">
                    <button type="button" class="nl-move" data-d="-1">◀️ چپ</button>
                    <button type="button" class="nl-go" id="nl-go">✅ همین‌جا!</button>
                    <button type="button" class="nl-move" data-d="1">راست ▶️</button>
                </div>
                <div class="nl-msg" id="nl-msg"></div>
            `);
            const stage = box.querySelector('.gg-stage');
            const worldEl = box.querySelector('#nl-world');
            const playerEl = box.querySelector('#nl-player');
            const qEl = box.querySelector('#nl-q');
            const msgEl = box.querySelector('#nl-msg');
            I.bindMuteBtn();
            I.updateHud(st);

            /* خط اعداد همیشه چپ‌به‌راست رسم می‌شود (منفی‌ها در چپ) تا «چپ» و کلید ← همان جهتی باشند که دانش‌آموز می‌بیند */
            function paintLine() {
                const lo = -span, hi = span;
                let ticks = '';
                for (let v = lo; v <= hi; v++) {
                    const pct = (v - lo) / (hi - lo) * 100;
                    ticks += `<i class="nl-tick${v === 0 ? ' nl-tick--zero' : ''}" style="left:${pct}%"><span>${I.faNum(v)}</span></i>`;
                }
                box.querySelector('#nl-line').innerHTML = ticks;
                const pct = (cur - lo) / (hi - lo) * 100;
                playerEl.style.left = `${pct}%`;
            }
            function newRound() {
                roundN += 1;
                st.level = roundN;
                span = lv === 1 ? 8 : lv === 2 ? 12 : 16;
                const sampadNl = I.difficulty().isSampad;
                if (sampadNl) span = Math.max(span, 20);
                cur = 0;
                const kind = sampadNl ? pick(['add', 'sub', 'mul', 'mul']) : lv === 1 ? pick(['add', 'sub']) : pick(['add', 'sub', 'mul']);
                let a, b, ans;
                if (kind === 'mul') {
                    /* حاصل ضرب همیشه روی خط می‌ماند: تلاش محدود + مقدار پشتیبان قطعی */
                    a = -3; b = 2;
                    for (let g = 0; g < 60; g++) {
                        const x = I.randInt(-6, 6) || -3, y = I.randInt(-6, 6) || 2;
                        if (Math.abs(x * y) <= span) { a = x; b = y; break; }
                    }
                    ans = a * b; exprText = `(${a}) × (${b})`;
                } else if (kind === 'add') {
                    /* b طوری انتخاب می‌شود که a + b داخل [−span, span] بماند */
                    a = I.randInt(-span, span);
                    b = I.randInt(Math.max(-span, -span - a), Math.min(span, span - a));
                    ans = a + b; exprText = `(${a}) + (${b})`;
                } else {
                    /* b طوری انتخاب می‌شود که a − b داخل [−span, span] بماند */
                    a = I.randInt(-span, span);
                    b = I.randInt(Math.max(-span, a - span), Math.min(span, a + span));
                    ans = a - b; exprText = `(${a}) − (${b})`;
                }
                if (ans < -span || ans > span) { a = 0; b = 0; ans = 0; exprText = '(۰) + (۰)'; } /* هرگز رخ نمی‌دهد؛ فقط محافظ */
                target = ans;
                lock = false;
                qEl.innerHTML = `به جایِ <b>${exprText}</b> برو — جواب: ؟`;
                msgEl.textContent = 'با چپ/راست حرکت کن، بعد «همین‌جا» را بزن';
                paintLine();
            }
            function move(d) {
                if (!st.running || lock) return;
                const nv = cur + d;
                if (nv < -span || nv > span) return;
                cur = nv;
                I.sfx.step();
                paintLine();
            }
            function confirm() {
                if (!st.running || lock) return;
                lock = true; /* تا دور بعدی، دوباره‌زدنِ «همین‌جا» امتیاز/جان تکراری نمی‌دهد */
                const ok = cur === target;
                if (ok) {
                    I.onAnswer(st, true, stage, { x: 50, y: 35, bonus: 6 + roundN });
                    msgEl.textContent = '🎯 دقیقاً روی جواب ایستادی!';
                    I.later(st, () => { if (st.running) newRound(); }, 550);
                } else {
                    I.onAnswer(st, false, stage, { x: 50, y: 35, hint: `جواب درست ${I.faNum(target)} بود` });
                    msgEl.textContent = `❌ جای درست ${I.faNum(target)} بود — نشانگر می‌رود سر جایش`;
                    playerEl.classList.add('is-wrong');
                    I.later(st, () => { playerEl.classList.remove('is-wrong'); lock = false; if (st.running) { cur = 0; paintLine(); } }, 800);
                }
            }
            box.querySelectorAll('.nl-move').forEach(b => b.addEventListener('click', () => move(Number(b.dataset.d))));
            box.querySelector('#nl-go').addEventListener('click', confirm);
            function onKey(e) {
                if (!st.running) return;
                if (e.key === 'ArrowLeft') { e.preventDefault(); move(-1); }
                if (e.key === 'ArrowRight') { e.preventDefault(); move(1); }
                if (e.key === 'Enter') { e.preventDefault(); confirm(); }
            }
            document.addEventListener('keydown', onKey);
            st.onOver = () => I.gameOver({ id: 'numline', title: 'مسیر اعداد' }, st, box, { detail: `· ${I.faNum(roundN)} ایستگاه` });
            I.startTimer(st); /* بی‌زمان: st.running روشن می‌شود */
            newRound();
            return () => { document.removeEventListener('keydown', onKey); I.stopTimer(st); };
        },
    });

    /* ═══════════════ ۹) درست/غلط برق‌آسا ═══════════════ */
    window.GamesHub.register({
        id: 'blitz', emoji: '⚡', title: 'درست یا غلط؟', tag: 'برق‌آسا', hue: '#f97316', grades: [7, 8, 9],
        desc: 'هر کارت ۵ ثانیه! عبارت را ببین و فقط یکی: درست یا غلط. زنجیرهٔ آتش را زنده نگه دار!',
        art: '⚡🔥',
        mount(box) {
            const I = K();
            const st = I.makeState({ time: -1, lives: 3 });
            const lv = I.difficulty().level;
            let cardTimer = 0, barTimer = 0, roundN = 0, curCard = null, answered = false;

            box.innerHTML = I.stageTemplate('blitz', `
                <div class="bz-timer"><i id="bz-fill"></i></div>
                <div class="bz-card" id="bz-card">
                    <span class="bz-streak" id="bz-streak">🔥 ×۱</span>
                    <div class="bz-expr" id="bz-expr">—</div>
                    <div class="bz-btns">
                        <button type="button" class="bz-btn bz-btn--ok" id="bz-true">✔️ درست</button>
                        <button type="button" class="bz-btn bz-btn--no" id="bz-false">✖️ غلط</button>
                    </div>
                </div>
                <div class="bz-msg" id="bz-msg"></div>
            `);
            const stage = box.querySelector('.gg-stage');
            const cardEl = box.querySelector('#bz-card');
            const exprEl = box.querySelector('#bz-expr');
            const fillEl = box.querySelector('#bz-fill');
            const streakEl = box.querySelector('#bz-streak');
            const msgEl = box.querySelector('#bz-msg');
            I.bindMuteBtn();
            I.updateHud(st);
            const LIMIT = 5000;

            function makeCard() {
                // ۵۰٪: عبارت واقعی — ۵۰٪: عبارت با جواب دستکاری‌شده.
                // فقط عبارت محض (بدون مسئلهٔ متنى و بدون معادلهٔ x): کارت «درست/غلط» باید سریع دیده شود
                const q = I.makeQuestion('arith', Math.min(3, lv), { word: false, plain: true });
                const shown = String(q.text).replace(/-(?=\d)/g, '−'); /* منفیِ فارسی به‌جای خط تیرهٔ ASCII */
                const real = `${shown} = ${I.ansText(q.ans)}`;
                const delta = pick([-3, -2, -1, 1, 2, 3, 10]);
                const fake = `${shown} = ${I.ansText(q.ans + delta)}`;
                const truth = Math.random() < 0.5;
                return { text: truth ? real : fake, verdict: truth };
            }
            /* تایمرهای کارت همه ردیابی‌شده‌اند (I.later / I.every): بعد از پایان بازی یا خروج از صفحه هرگز اجرا نمی‌شوند */
            function clearCardTimers() {
                I.cancelLater(st, cardTimer);
                I.cancelLater(st, barTimer);
                cardTimer = 0; barTimer = 0;
            }
            function newCard() {
                if (st.over || st.gone || !st.running) return;
                clearCardTimers();
                answered = false;
                roundN += 1;
                st.level = roundN;
                I.updateHud(st);
                curCard = makeCard();
                exprEl.textContent = curCard.text;
                cardEl.classList.remove('is-ok', 'is-bad');
                streakEl.textContent = st.combo >= 5 ? `🔥🔥 ×${I.faNum(st.combo)}` : st.combo >= 3 ? `🔥 ×${I.faNum(st.combo)}` : `×۱`;
                // نوار زمان
                const t0 = Date.now();
                fillEl.style.width = '100%';
                barTimer = I.every(st, () => {
                    const left = 1 - (Date.now() - t0) / LIMIT;
                    fillEl.style.width = `${Math.max(0, Math.min(100, left * 100))}%`;
                    if (left <= 0) timeout();
                }, 80);
                cardTimer = I.later(st, timeout, LIMIT);
            }
            function timeout() {
                if (!st.running || answered) return;
                answered = true;
                clearCardTimers();
                I.onAnswer(st, false, stage, { x: 50, y: 45, hint: 'زمان تمام شد!' });
                cardEl.classList.add('is-bad');
                I.later(st, newCard, 600);
            }
            function answer(saysTrue) {
                if (!st.running || answered) return;
                answered = true;
                clearCardTimers();
                const ok = saysTrue === curCard.verdict;
                cardEl.classList.add(ok ? 'is-ok' : 'is-bad');
                I.onAnswer(st, ok, stage, { x: 50, y: 45, hint: ok ? 'درسته! ⚡' : `«${curCard.text}» ${curCard.verdict ? 'درست بود!' : 'غلط بود!'}` });
                I.later(st, newCard, ok ? 320 : 750);
            }
            box.querySelector('#bz-true').addEventListener('click', () => answer(true));
            box.querySelector('#bz-false').addEventListener('click', () => answer(false));
            function onKey(e) {
                if (!st.running) return;
                if (e.key === 'ArrowRight' || e.key === '1') answer(true);   /* دکمهٔ راست در RTL = درست */
                if (e.key === 'ArrowLeft' || e.key === '2') answer(false);
            }
            document.addEventListener('keydown', onKey);
            st.onOver = () => {
                clearCardTimers();
                I.gameOver({ id: 'blitz', title: 'درست یا غلط؟' }, st, box, { detail: `· ${I.faNum(roundN)} کارت` });
            };
            I.startTimer(st); /* بی‌زمان: st.running روشن می‌شود */
            newCard();
            return () => { clearCardTimers(); document.removeEventListener('keydown', onKey); I.stopTimer(st); };
        },
    });

    /* ═══════════════ ۱۰) چشم هندسه — شکل‌های SVG ═══════════════ */
    window.GamesHub.register({
        id: 'geo', emoji: '📐', title: 'چشم هندسه', tag: 'هندسه', hue: '#a855f7', grades: [7, 8, 9],
        desc: 'شکل را ببین، مساحت یا محیطش را حساب کن — فرمول‌ها با چشم می‌نشینند!',
        art: '📐📏',
        mount(box) {
            const I = K();
            const st = I.makeState({ time: 110, lives: 3 });
            const lv = I.difficulty().level;
            let roundN = 0;

            box.innerHTML = I.stageTemplate('geo', `
                <div class="ge-q" id="ge-q"></div>
                <div class="ge-visual" id="ge-visual"></div>
                <div class="ge-opts" id="ge-opts"></div>
            `);
            const stage = box.querySelector('.gg-stage');
            const qEl = box.querySelector('#ge-q');
            const visEl = box.querySelector('#ge-visual');
            const optsEl = box.querySelector('#ge-opts');
            I.bindMuteBtn();
            I.updateHud(st);

            function newRound() {
                roundN += 1;
                st.level = roundN;
                I.updateHud(st);
                const sampadGeo = I.difficulty().isSampad;
                const kind = sampadGeo
                    ? pick(['triA', 'circleA', 'circleC', 'trapA'])
                    : lv === 1 ? pick(['rectA', 'sqP', 'rectP']) : lv === 2 ? pick(['rectA', 'triA', 'rectP', 'sqP']) : pick(['triA', 'circleA', 'circleC', 'trapA']);
                let ans, svg = '', text = '', wrong = []; /* wrong: گزینه‌های غلط برگرفته از خطاهای رایج */
                if (kind === 'rectA') {
                    const a = I.randInt(3, 12), b = I.randInt(2, 10);
                    ans = a * b; text = `مساحتِ مستطیل؟`;
                    wrong = [2 * (a + b), a + b, a * (b + 1)]; /* محیط به‌جای مساحت، جمع به‌جای ضرب */
                    svg = `<svg viewBox="0 0 220 130">
                        <rect x="30" y="25" width="${a * 13}" height="${b * 8}" class="ge-shape"/>
                        <text x="${30 + a * 13 / 2}" y="130" class="ge-dim">${I.faNum(a)}</text>
                        <text x="14" y="${25 + b * 8 / 2}" class="ge-dim">${I.faNum(b)}</text>
                        <rect x="30" y="25" width="12" height="8" class="ge-angle"/>
                    </svg>`;
                } else if (kind === 'sqP') {
                    const a = I.randInt(3, 14);
                    ans = 4 * a; text = `محیطِ مربع؟`;
                    wrong = [a * a, a + a, 2 * a * a];
                    svg = `<svg viewBox="0 0 220 130">
                        <rect x="55" y="10" width="${a * 7}" height="${a * 7}" class="ge-shape"/>
                        <text x="${55 + a * 7 / 2}" y="${10 + a * 7 + 16}" class="ge-dim">${I.faNum(a)}</text>
                    </svg>`;
                } else if (kind === 'rectP') {
                    const a = I.randInt(4, 12), b = I.randInt(2, 8);
                    ans = 2 * (a + b); text = `محیطِ مستطیل؟`;
                    wrong = [a * b, a + b, a * b + 2];
                    svg = `<svg viewBox="0 0 220 130">
                        <rect x="30" y="25" width="${a * 13}" height="${b * 8}" class="ge-shape"/>
                        <text x="${30 + a * 13 / 2}" y="130" class="ge-dim">${I.faNum(a)}</text>
                        <text x="14" y="${25 + b * 8 / 2}" class="ge-dim">${I.faNum(b)}</text>
                    </svg>`;
                } else if (kind === 'triA') {
                    const b = pick([4, 6, 8, 10]), h = pick([3, 5, 7, 9]);
                    ans = b * h / 2; text = `مساحتِ مثلث؟`;
                    wrong = [b * h, b + h, (b + 1) * h / 2]; /* فراموش‌کردن نصف، جمع بجای ضرب، قاعده اشتباه */
                    const bw = b * 12, x0 = (220 - bw) / 2;
                    svg = `<svg viewBox="0 0 220 150">
                        <polygon points="${x0},${25 + h * 8} ${x0 + bw},${25 + h * 8} ${x0 + bw / 2},25" class="ge-shape"/>
                        <line x1="${x0 + bw / 2}" y1="25" x2="${x0 + bw / 2}" y2="${25 + h * 8}" class="ge-height" stroke-dasharray="4 3"/>
                        <text x="${x0 + bw / 2}" y="${25 + h * 8 + 16}" class="ge-dim">${I.faNum(b)}</text>
                        <text x="${x0 + bw / 2 + 6}" y="${25 + h * 4}" class="ge-dim">${I.faNum(h)}</text>
                    </svg>`;
                } else if (kind === 'circleA' || kind === 'circleC') {
                    const r = pick([2, 3, 4, 5, 6]);
                    ans = kind === 'circleA' ? 3 * r * r : 6 * r;
                    wrong = kind === 'circleA' ? [6 * r, 3 * r, r * r] : [3 * r * r, 3 * r, 3 * r * r + 6 * r];
                    text = kind === 'circleA' ? `مساحتِ دایره (π=۳)؟` : `محیطِ دایره (π=۳)؟`;
                    svg = `<svg viewBox="0 0 220 150">
                        <circle cx="110" cy="72" r="${r * 9}" class="ge-shape"/>
                        <line x1="110" y1="72" x2="${110 + r * 9}" y2="72" class="ge-height"/>
                        <text x="${110 + r * 9 / 2}" y="66" class="ge-dim">${I.faNum(r)}</text>
                    </svg>`;
                } else {
                    const a = I.randInt(6, 12), b = a - I.randInt(1, 3);
                    /* مساحت = (a+b)×h÷۲ باید عدد صحیح باشد: اگر مجموع دو قاعده فرد است، ارتفاع را زوج برمی‌داریم */
                    const h = (a + b) % 2 ? pick([4, 6]) : pick([3, 4, 5, 6]);
                    ans = (a + b) * h / 2; text = `مساحتِ ذوزنقه؟`;
                    wrong = [(a + b) * h, (a + b) / 2 + h, (a - b) * h / 2]; /* فراموش‌کردن نصف، جمع‌کردن به‌جای ضرب، تفاضل قاعده‌ها */
                    const aw = a * 11, bw = b * 11, x0 = (220 - aw) / 2;
                    const bx0 = (220 - bw) / 2;
                    svg = `<svg viewBox="0 0 220 140">
                        <polygon points="${x0},120 ${x0 + aw},120 ${bx0 + bw},20 ${bx0},20" class="ge-shape"/>
                        <text x="110" y="136" class="ge-dim">${I.faNum(a)}</text>
                        <text x="110" y="14" class="ge-dim">${I.faNum(b)}</text>
                        <text x="${x0 + aw + 6}" y="75" class="ge-dim">${I.faNum(h)}</text>
                    </svg>`;
                }
                qEl.innerHTML = text;
                visEl.innerHTML = svg;
                /* گزینه‌ها: همیشه ۴ مقدار متمایز، همیشه شامل جواب، جا‌به‌جاشده ( قبلاً «slice(0,4) + opts[0]=ans» می‌توانست گزینهٔ تکراری بسازد ) */
                const opts = I.buildOptions(ans, wrong, 4);
                optsEl.innerHTML = opts.map(o => `<button type="button" class="ge-opt" data-v="${o}">${I.ansText(o)}</button>`).join('');
                locked = false;
                optsEl.querySelectorAll('.ge-opt').forEach(btn => btn.addEventListener('click', () => {
                    if (!st.running || locked) return;
                    locked = true; /* چند کلیک سریع ⇒ چند امتیاز/جان تکراری */
                    const ok = I.isAns({ ans }, btn.dataset.v);
                    btn.classList.add(ok ? 'is-ok' : 'is-bad');
                    I.onAnswer(st, ok, stage, { x: 50, y: 60, hint: ok ? 'عالی! 📐' : `جواب: ${I.ansText(ans)}` });
                    I.later(st, () => { if (st.running) newRound(); }, ok ? 400 : 850);
                }));
            }
            let locked = false;
            st.onOver = () => I.gameOver({ id: 'geo', title: 'چشم هندسه' }, st, box, { detail: `· ${I.faNum(roundN)} شکل` });
            newRound();
            I.startTimer(st);
            return () => I.stopTimer(st);
        },
    });
})();
