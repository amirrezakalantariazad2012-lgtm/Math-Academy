/**
 * راند ۲۳ — بستهٔ ۱ (بازطراحی کامل از صفر) — راند ۴۵: رفع اشکال‌ها + مسائل متنى چندمرحله‌ای
 * ۱) نبرد قهرمان  ۲) زنجیرهٔ حافظه  ۳) شکار عدد هدف  ۴) تیرانداز کیهانی  ۵) خطوط هوشمند
 */
(function () {
    'use strict';
    const K = () => window.GamesHub._internal;
    /* پل‌های محلی — بعضی بازی‌ها helperها را بدون پیشوند I صدا می‌زنند */
    let _K = null;
    const pick = (arr) => (_K || (_K = K())).pick(arr);
    const randInt = (a, b) => (_K || (_K = K())).randInt(a, b);
    const shuffle = (arr) => (_K || (_K = K())).shuffle(arr);
    /** عبارت ریاضی داخل متن فارسی — با جداکنندهٔ جهت‌نما تا جابه‌جا نشود */
    const iso = (s) => `\u2066${s}\u2069`;
    const esc = (s) => String(s ?? '')
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

    /* ═══════════════ ۱) نبرد قهرمان — RPG نوبتی ═══════════════ */
    window.GamesHub.register({
        id: 'hero', emoji: '⚔️', title: 'نبرد قهرمان', tag: 'ماجرایی', hue: '#ef4444', grades: [7, 8, 9],
        desc: 'هیولای ریاضی را شکست بده! هر جواب درست = حمله، کمبو = ضربهٔ بحرانی. هر ۵ مرحله یک باس!',
        art: '🗡️👹',
        mount(box) {
            const I = K();
            const st = I.makeState({ time: -1, lives: 3 });
            const lv = I.difficulty().level;
            const monsters = ['👹', '👺', '👿', '🧟', '🦇', '🕷️', '🐺', '☠️'];
            const bosses = ['🐉', '👾', '🧿'];
            let heroHp = 100, heroMax = 100, monHp = 40, monMax = 40, stageN = 1, current = null;

            box.innerHTML = I.stageTemplate('hero', `
                <div class="hh-arena">
                    <div class="hh-fighter hh-fighter--hero">
                        <div class="hh-face" id="hh-hero">🦸</div>
                        <div class="hh-hp"><i id="hh-hero-hp" style="width:100%"></i></div>
                        <span class="hh-name">تو</span>
                    </div>
                    <div class="hh-vs" id="hh-vs">VS</div>
                    <div class="hh-fighter hh-fighter--mon">
                        <div class="hh-face" id="hh-mon">👹</div>
                        <div class="hh-hp hh-hp--mon"><i id="hh-mon-hp" style="width:100%"></i></div>
                        <span class="hh-name" id="hh-mon-name">هیولا</span>
                    </div>
                </div>
                <div class="hh-q" id="hh-q"></div>
                <div class="hh-opts" id="hh-opts"></div>
                <div class="hh-log" id="hh-log">نبرد شروع شد! سوال را درست جواب بزن تا حمله کنی ⚔️</div>
            `);
            const stage = box.querySelector('.gg-stage');
            const qEl = box.querySelector('#hh-q');
            const optsEl = box.querySelector('#hh-opts');
            const log = box.querySelector('#hh-log');
            I.bindMuteBtn();
            I.updateHud(st);
            I.startTimer(st); /* بی‌زمان: فقط st.running روشن می‌شود (ورودی بازیکن مجاز است) */
            let busy = false; /* تا سوال بعدی نیاید، دوباره‌زدن روی گزینه‌ها امتیاز/جان تکراری نمی‌دهد */

            function isBoss() { return stageN % 5 === 0; }
            function newMonster() {
                monMax = isBoss() ? 70 + stageN * 6 : 30 + stageN * 5;
                monHp = monMax;
                const face = isBoss() ? pick(bosses) : pick(monsters);
                box.querySelector('#hh-mon').textContent = face;
                box.querySelector('#hh-mon-name').textContent = isBoss() ? `باسِ مرحلهٔ ${I.faNum(stageN)}` : `هیولای مرحلهٔ ${I.faNum(stageN)}`;
                box.querySelector('#hh-mon').classList.toggle('hh-face--boss', isBoss());
                paintHp();
            }
            function paintHp() {
                box.querySelector('#hh-hero-hp').style.width = `${Math.max(0, heroHp / heroMax * 100)}%`;
                box.querySelector('#hh-mon-hp').style.width = `${Math.max(0, monHp / monMax * 100)}%`;
            }
            function endGame(why) {
                I.gameOver({ id: 'hero', title: 'نبرد قهرمان' }, st, box, {
                    detail: why === 'hp' ? `· جان قهرمان تمام شد · تا مرحلهٔ ${I.faNum(stageN)}` : `· تا مرحلهٔ ${I.faNum(stageN)}`,
                });
            }
            /* راند ۴۵: چهار گزینهٔ متمایز حتی برای جواب‌های غیرعددی (کسر) و مسائل متنى */
            function nextQ() {
                busy = false;
                if (st.over || st.gone) return;
                current = I.makeQuestion(Math.random() < 0.45 ? 'algebra' : 'arith', lv);
                I.setQuestion(qEl, current);
                const opts = I.answerOptions(current, 4);
                optsEl.innerHTML = opts.map((o, i) => `<button type="button" class="hh-opt" data-i="${i}">${I.ansText(o)}</button>`).join('');
                optsEl.querySelectorAll('.hh-opt').forEach(b => b.addEventListener('click', () => hit(b, opts)));
            }
            function hit(btn, opts) {
                if (!st.running || busy) return;
                busy = true;
                const ok = I.isAns(current, opts[Number(btn.dataset.i)]);
                btn.classList.add(ok ? 'is-ok' : 'is-bad');
                const monX = 82, heroX = 18;
                if (ok) {
                    const crit = st.combo >= 4;
                    const dmg = (12 + stageN * 2) * (crit ? 2 : 1);
                    monHp = Math.max(0, monHp - dmg);
                    I.sfx.slash();
                    I.burst(stage, monX, 32, { count: crit ? 22 : 12, colors: ['#fbbf24', '#f87171', '#f472b6'] });
                    I.floater(stage, monX, 26, crit ? `ضربهٔ بحرانی! −${I.faNum(dmg)}` : `−${I.faNum(dmg)}`, 'gg-floater--good');
                    log.innerHTML = crit ? `⚡ <b>حملهٔ بحرانی!</b> ${I.faNum(dmg)} آسیب زدی!` : `⚔️ ${I.faNum(dmg)} آسیب زدی!`;
                    I.onAnswer(st, true, stage, { x: 50, y: 20, bonus: stageN });
                    paintHp();
                    if (monHp <= 0) {
                        stageN += 1;
                        st.level = stageN;
                        heroHp = Math.min(heroMax, heroHp + 18);
                        I.floater(stage, 50, 40, isBoss() ? 'باس شکست خورد! 👑' : 'پیروزی در مرحله! 🎉', 'gg-floater--gold');
                        I.sfx.power();
                        I.updateHud(st);
                        I.later(st, () => { newMonster(); nextQ(); }, 700);
                        return;
                    }
                } else {
                    const dmg = 8 + stageN;
                    heroHp = Math.max(0, heroHp - dmg);
                    I.sfx.boom();
                    I.burst(stage, heroX, 32, { count: 14, colors: ['#f87171', '#ef4444'] });
                    I.floater(stage, heroX, 26, `−${I.faNum(dmg)}`, 'gg-floater--bad');
                    log.innerHTML = `💢 هیولا حمله کرد! ${I.faNum(dmg)} آسیب خوردی — جواب درست: ${I.ansText(current.ans)}`;
                    I.onAnswer(st, false, stage);
                    paintHp();
                    /* راند ۴۵: جانِ قهرمان که صفر شود، نبرد تمام است */
                    if (heroHp <= 0 && !st.over) {
                        log.innerHTML = '💔 قهرمان از پا افتاد — هیولا پیروز شد!';
                        endGame('hp');
                    }
                }
                I.later(st, () => {
                    optsEl.querySelectorAll('.hh-opt').forEach(b => b.classList.remove('is-ok', 'is-bad'));
                    nextQ();
                }, ok ? 420 : 850);
            }
            st.onOver = endGame;
            newMonster();
            nextQ();
            return () => I.stopTimer(st);
        },
    });

    /* ═══════════════ ۲) زنجیرهٔ حافظه — ارقامِ جوابِ محاسبهٔ ذهنی ═══════════════
       راند ۴۵: زنجیره دیگر تصادفی نیست؛ ارقامِ جوابِ چند محاسبهٔ ذهنی است.
       بازیکن حاصل را حساب می‌کند، تماشا می‌کند که ارقام به ترتیب روشن می‌شوند و همان ترتیب را تکرار می‌کند. */
    window.GamesHub.register({
        id: 'simon', emoji: '🧠', title: 'زنجیرهٔ حافظه', tag: 'حافظه', hue: '#8b5cf6', grades: [7, 8, 9],
        desc: 'محاسبهٔ ذهنی را انجام بده و ارقامِ جوابش را به ترتیب روی پدها تکرار کن. هر دور زنجیره بلندتر می‌شود!',
        art: '🧠✨',
        mount(box) {
            const I = K();
            const st = I.makeState({ time: -1, lives: 3 });
            const lv = I.difficulty().level;
            let chain = [], inputIdx = 0, playingBack = false, roundN = 0, facts = [];

            box.innerHTML = I.stageTemplate('simon', `
                <div class="sm-head">
                    <div class="sm-len">طول زنجیره: <b id="sm-len">۰</b></div>
                    <div class="sm-state" id="sm-state">آماده…</div>
                </div>
                <div class="sm-pads">
                    ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(d => `
                        <button type="button" class="sm-pad sm-pad--${(d - 1) % 4}" data-d="${d}" aria-label="رقم ${I.faNum(d)}">
                            <span class="sm-pad__val">${I.faNum(d)}</span>
                            <span class="sm-pad__glow"></span>
                        </button>`).join('')}
                </div>
                <div class="sm-q" id="sm-q"></div>
            `);
            const stage = box.querySelector('.gg-stage');
            const stateEl = box.querySelector('#sm-state');
            const lenEl = box.querySelector('#sm-len');
            const qEl = box.querySelector('#sm-q');
            I.bindMuteBtn();
            I.updateHud(st);
            I.startTimer(st); /* بی‌زمان: فقط st.running روشن می‌شود */

            function padGlow(d, dur = 380) {
                const p = box.querySelector(`.sm-pad[data-d="${d}"]`);
                if (!p) return;
                p.classList.add('is-lit');
                I.sfx.pop();
                I.later(st, () => p.classList.remove('is-lit'), dur);
            }

            /** محاسبهٔ ذهنی با جوابِ دقیقاً «digits» رقمی و بدون رقم صفر (پد صفر نداریم) */
            function digitQuestion(digits) {
                for (let g = 0; g < 80; g++) {
                    let text, ans;
                    const r = Math.random();
                    if (digits === 2) {
                        if (r < 0.35) { const a = randInt(3, 9), b = randInt(3, 9); text = `${a} × ${b}`; ans = a * b; }
                        else if (r < 0.6) { const a = randInt(12, 68), b = randInt(12, 99 - a); text = `${a} + ${b}`; ans = a + b; }
                        else if (r < 0.85) { const a = randInt(30, 99), b = randInt(12, a - 10); text = `${a} − ${b}`; ans = a - b; }
                        else { const a = randInt(4, 9); text = `${a}²`; ans = a * a; }
                    } else {
                        if (r < 0.4) { const a = randInt(11, 25), b = randInt(4, 9); text = `${a} × ${b}`; ans = a * b; }
                        else if (r < 0.6) { const a = randInt(11, 31); text = `${a}²`; ans = a * a; }
                        else if (r < 0.8) { const a = randInt(110, 880), b = randInt(21, 999 - a); text = `${a} + ${b}`; ans = a + b; }
                        else { const a = randInt(250, 990), b = randInt(45, a - 105); text = `${a} − ${b}`; ans = a - b; }
                    }
                    if (String(ans).length === digits && !/0/.test(String(ans))) return { text: I.faNum(text), ans };
                }
                return digits === 2 ? { text: '۷ × ۸', ans: 56 } : { text: '۱۳ × ۱۳', ans: 169 };
            }

            function nextRound() {
                roundN += 1;
                st.level = roundN;
                const nFacts = Math.min(5, 1 + Math.floor((roundN - 1) / 2));
                facts = [];
                for (let k = 0; k < nFacts; k++) {
                    facts.push(digitQuestion(roundN >= 3 && Math.random() < 0.45 ? 3 : 2));
                }
                chain = facts.map(f => String(f.ans).split('').map(Number)).flat();
                lenEl.textContent = I.faNum(chain.length);
                I.updateHud(st);
                playBack();
            }
            const factLine = () => facts.map(f => iso(`${f.text} = ${I.faNum(f.ans)}`)).join(' ، ');

            function playBack() {
                playingBack = true;
                inputIdx = 0;
                stateEl.textContent = '👀 حساب کن و تماشا کن…';
                qEl.textContent = `ارقامِ جوابِ این‌ها را به ترتیب به‌خاطر بسپار: ${facts.map(f => iso(f.text)).join(' ، ')}`;
                chain.forEach((d, k) => I.later(st, () => padGlow(d), 700 + k * 560));
                I.later(st, () => {
                    playingBack = false;
                    stateEl.textContent = '🖐 نوبت تو!';
                    qEl.textContent = 'ارقامِ جواب‌ها را به همان ترتیب بزن';
                }, 700 + chain.length * 560);
            }

            box.querySelectorAll('.sm-pad').forEach(p => {
                p.addEventListener('click', () => {
                    if (playingBack || !st.running) return;
                    const d = Number(p.dataset.d);
                    padGlow(d, 240);
                    if (d === chain[inputIdx]) {
                        inputIdx += 1;
                        if (inputIdx >= chain.length) {
                            stateEl.textContent = '✅ کامل شد!';
                            qEl.textContent = factLine();
                            I.onAnswer(st, true, stage, { x: 50, y: 45, bonus: chain.length * 2 });
                            I.later(st, () => { if (st.running) nextRound(); }, 1100);
                        }
                    } else {
                        I.onAnswer(st, false, stage, { x: 50, y: 45, hint: 'ترتیب اشتباه بود!' });
                        if (st.running) {
                            stateEl.textContent = '🔄 دوباره تماشا کن';
                            I.later(st, playBack, 900);
                        }
                    }
                });
            });

            st.onOver = () => I.gameOver({ id: 'simon', title: 'زنجیرهٔ حافظه' }, st, box, { detail: `· زنجیرهٔ ${I.faNum(chain.length)} رقم` });
            nextRound();
            return () => I.stopTimer(st);
        },
    });

    /* ═══════════════ ۳) شکار عدد هدف — سبک کانت‌داون ═══════════════ */
    window.GamesHub.register({
        id: 'target', emoji: '🎯', title: 'شکار عدد هدف', tag: 'معما', hue: '#10b981', grades: [8, 9],
        desc: 'با اعداد داده‌شده و عملگرها به عدد هدف برس — هر هدف از یک راه‌حل تضمینی ساخته شده، پس همیشه شدنی است!',
        art: '🎯🧩',
        mount(box) {
            const I = K();
            const st = I.makeState({ time: 180, lives: 3 });
            let target = 0, nums = [], chosen = [], pickedOps = [], solved = 0, hint = '';

            box.innerHTML = I.stageTemplate('target', `
                <div class="tg-goal">🎯 هدف: <b id="tg-target">—</b> <span class="tg-solved">حل‌شده: <i id="tg-solved">۰</i></span></div>
                <div class="tg-tape" id="tg-tape"><span class="tg-tape__hint">ترکیب تو اینجا ساخته می‌شود…</span></div>
                <div class="tg-nums" id="tg-nums"></div>
                <div class="tg-ops">
                    ${['+', '−', '×', '÷'].map(o => `<button type="button" class="tg-op" data-op="${o}">${o}</button>`).join('')}
                    <button type="button" class="tg-undo" id="tg-undo">↩️ برگرد</button>
                    <button type="button" class="tg-skip" id="tg-skip">🎲 معمای جدید</button>
                </div>
                <div class="tg-msg" id="tg-msg">عدد بزن، سپس عملگر — به هدف برس!</div>
            `);
            const stage = box.querySelector('.gg-stage');
            const targetEl = box.querySelector('#tg-target');
            const solvedEl = box.querySelector('#tg-solved');
            const tapeEl = box.querySelector('#tg-tape');
            const numsEl = box.querySelector('#tg-nums');
            const msgEl = box.querySelector('#tg-msg');
            I.bindMuteBtn();
            I.updateHud(st);

            /* راند ۴۵: هدف از روی یک راه‌حل تضمینی ساخته می‌شود (۲ یا ۳ عدد + عملگرها، از چپ به راست)
               و بعد ۲ عدد پرکننده اضافه می‌شود — پس هدف هرگز دست‌نیافتنی نیست. */
            function buildPuzzle(sampad, level) {
                const k = level >= 4 ? 3 : (Math.random() < 0.5 ? 2 : 3);
                const core = [];
                for (let i = 0; i < k; i++) core.push(i === 0 || (sampad && i === 1) ? randInt(2, 99) : randInt(2, 12));
                let acc = core[0];
                for (let i = 1; i < k; i++) {
                    let b = core[i];
                    let op = pick(['+', '−', '×', '÷', '×']);
                    if (op === '÷') {
                        const divs = [];
                        for (let d = 2; d <= 12; d++) if (acc % d === 0) divs.push(d);
                        if (!divs.length || Math.abs(acc) < 8) op = '×';
                        else b = pick(divs);
                    }
                    if (op === '×' && Math.abs(acc) > 60) op = pick(['+', '−']);
                    acc = op === '+' ? acc + b : op === '−' ? acc - b : op === '×' ? acc * b : acc / b;
                    core[i] = b;
                }
                if (!(acc >= 10 && acc <= 999)) return null;
                const fillers = [];
                for (let i = 0; i < 5 - k; i++) fillers.push(Math.random() < 0.5 ? randInt(1, 9) : pick([25, 50, 75, 100]));
                return { nums: core.concat(fillers).sort(() => Math.random() - 0.5), target: acc, k };
            }
            function newPuzzle() {
                const sampad = I.difficulty().isSampad;
                let p = null;
                for (let g = 0; g < 300 && !p; g++) p = buildPuzzle(sampad, solved);
                if (!p) p = { nums: [4, 6, 3, 25, 50], target: 27, k: 3 }; /* 4 × 6 + 3 */
                nums = I.shuffle(p.nums);
                target = p.target;
                hint = `این هدف با ${I.faNum(p.k)} عدد ساخته شده است`;
                chosen = []; pickedOps = [];
                targetEl.textContent = I.faNum(target);
                paint();
                msgEl.textContent = sampad ? `نسخهٔ سمپاد 🏅 — ${hint}` : `${hint} — عدد بزن، سپس عملگر`;
            }

            function paint() {
                numsEl.innerHTML = nums.map((n, i) => `
                    <button type="button" class="tg-num${n === null ? ' is-used' : ''}" data-i="${i}" ${n === null ? 'disabled' : ''}>${n === null ? '✓' : I.faNum(n)}</button>
                `).join('');
                numsEl.querySelectorAll('.tg-num').forEach(b => b.addEventListener('click', () => pickNum(Number(b.dataset.i))));
                tapeEl.innerHTML = chosen.length
                    ? chosen.map((c, i) => `<span class="tg-tape__item">${I.faNum(c)}</span>${pickedOps[i] ? `<span class="tg-tape__op">${pickedOps[i]}</span>` : ''}`).join('')
                    : '<span class="tg-tape__hint">ترکیب تو اینجا ساخته می‌شود…</span>';
            }
            function pickNum(i) {
                if (!st.running || nums[i] === null) return;
                if (chosen.length > pickedOps.length) { msgEl.textContent = 'اول عملگر بزن!'; return; }
                chosen.push(nums[i]);
                nums[i] = null;
                I.sfx.click();
                evalTape();
            }
            function applyOp(op) {
                if (!st.running) return;
                if (chosen.length !== pickedOps.length + 1 || chosen.length === 0) { msgEl.textContent = 'اول یک عدد انتخاب کن!'; return; }
                pickedOps.push(op);
                I.sfx.click();
                evalTape();
            }
            function undo() {
                if (!st.running) return;
                if (pickedOps.length) { pickedOps.pop(); restoreNum(); }
                else if (chosen.length) { restoreNum(); }
                I.sfx.click();
                paint();
            }
            function restoreNum() {
                const v = chosen.pop();
                const slot = nums.findIndex(n => n === null);
                if (slot >= 0) nums[slot] = v;
                msgEl.textContent = 'برگشت — ادامه بده';
            }
            function evalTape() {
                paint();
                if (chosen.length === pickedOps.length + 1 && pickedOps.length) {
                    let acc = chosen[0];
                    for (let i = 0; i < pickedOps.length; i++) {
                        const b = chosen[i + 1];
                        const op = pickedOps[i];
                        if (op === '÷' && (b === 0 || acc % b !== 0)) { msgEl.textContent = 'تقسیم باید بی‌باقی باشد!'; return; }
                        acc = op === '+' ? acc + b : op === '−' ? acc - b : op === '×' ? acc * b : acc / b;
                    }
                    msgEl.textContent = `فعلاً: ${I.faNum(acc)} — هدف ${I.faNum(target)} · ${hint}`;
                    if (acc === target) solve();
                }
            }
            function solve() {
                solved += 1;
                solvedEl.textContent = I.faNum(solved);
                I.onAnswer(st, true, stage, { x: 50, y: 30, bonus: 15 + st.level * 3 });
                st.level = solved;
                I.updateHud(st);
                I.floater(stage, 50, 22, '🎯 هدف شکار شد!', 'gg-floater--gold');
                msgEl.textContent = 'آفرین! معمای بعدی…';
                I.later(st, newPuzzle, 700);
            }
            box.querySelectorAll('.tg-op').forEach(b => b.addEventListener('click', () => applyOp(b.dataset.op)));
            box.querySelector('#tg-undo').addEventListener('click', undo);
            box.querySelector('#tg-skip').addEventListener('click', () => {
                if (!st.running) return;
                I.onAnswer(st, false, stage, { x: 50, y: 30, hint: 'معما عوض شد' });
                if (st.running) newPuzzle();
            });
            st.onOver = () => I.gameOver({ id: 'target', title: 'شکار عدد هدف' }, st, box, { detail: `· ${I.faNum(solved)} هدف` });
            newPuzzle();
            I.startTimer(st);
            return () => I.stopTimer(st);
        },
    });

    /* ═══════════════ ۴) تیرانداز کیهانی — شوتر canvas ═══════════════ */
    window.GamesHub.register({
        id: 'shooter', emoji: '🚀', title: 'تیرانداز کیهانی', tag: 'اکشن', hue: '#0ea5e9', grades: [7, 8, 9],
        desc: 'با کلیدهای ←→ حرکت کن و با Space شلیک کن — فقط سیارکِ جواب درست را منفجر کن!',
        art: '🚀☄️',
        mount(box) {
            const I = K();
            const st = I.makeState({ time: 90, lives: 3 });
            const lv = I.difficulty().level;
            let mcq = null, rocks = [], bullets = [], shipX = 0.5, rafId = null, keys = {}, over = false, waveN = 0, wavePending = false;
            let W = 560, H = 380, RO = 24;

            box.innerHTML = I.stageTemplate('shooter', `
                <div class="sp2-q" id="sp2-q"></div>
                <canvas id="sp2-canvas" aria-label="فضای بازی"></canvas>
                <div class="gg-note">⬅️ ➡️ حرکت · <b>Space</b> شلیک — سیارک سبزِ جوابِ درست را بزن</div>
            `);
            const stage = box.querySelector('.gg-stage');
            const canvas = box.querySelector('#sp2-canvas');
            const qEl = box.querySelector('#sp2-q');
            const ctx2 = canvas.getContext('2d');
            I.bindMuteBtn();
            I.updateHud(st);

            /* راند ۴۵: بومِ واکنش‌گرا — ابعاد منطقی از عرض واقعی جعبه گرفته می‌شود (نه ثابت ۵۶۰×۳۸۰) */
            function fit() {
                const cw = canvas.clientWidth || box.clientWidth || 560;
                W = Math.max(250, Math.min(560, cw));
                H = Math.round(W * 380 / 560);
                RO = Math.max(16, Math.min(24, Math.round(W / 21)));
                const dpr = Math.min(2, window.devicePixelRatio || 1);
                canvas.width = Math.round(W * dpr);
                canvas.height = Math.round(H * dpr);
                ctx2.setTransform(dpr, 0, 0, dpr, 0, 0);
            }
            function queueWave(ms) {
                if (wavePending || over) return; /* راند ۴۵: موج بعدی فقط یک‌بار صف می‌شود */
                wavePending = true;
                I.later(st, () => { wavePending = false; if (!over) newWave(); }, ms);
            }
            function newWave() {
                waveN += 1;
                st.level = waveN;
                I.updateHud(st);
                mcq = I.makeMcq(lv);
                I.setQuestion(qEl, mcq);
                rocks = I.shuffle(I.answerOptions(mcq, 4)).map((v, i) => ({
                    v,
                    fx: (i + 0.5) / 4,
                    y: -30 - i * 12,
                    r: RO,
                    vy: (0.24 + waveN * 0.045 + Math.random() * 0.14) * (W / 560),
                    wob: Math.random() * Math.PI * 2,
                    dead: false,
                }));
                bullets = [];
            }
            const rockX = (rk) => rk.fx * W;
            const shipPx = () => shipX * (W - 60) + 30;
            function draw() {
                const g = ctx2.createLinearGradient(0, 0, 0, H);
                g.addColorStop(0, '#0b1030'); g.addColorStop(1, '#151a45');
                ctx2.fillStyle = g;
                ctx2.fillRect(0, 0, W, H);
                // ستاره‌ها
                ctx2.fillStyle = 'rgba(255,255,255,0.55)';
                for (let i = 0; i < 40; i++) {
                    const x = (i * 97 + (Date.now() / 90) * (0.2 + (i % 3) * 0.12)) % W;
                    const y = (i * 53) % H;
                    ctx2.fillRect(x, y, 1.6, 1.6);
                }
                // سیارک‌ها
                rocks.forEach(rk => {
                    if (rk.dead) return;
                    const pulse = 1 + Math.sin((Date.now() + rk.wob * 900) / 300) * 0.05;
                    const R = rk.r * pulse;
                    const x = rockX(rk);
                    ctx2.beginPath();
                    ctx2.arc(x, rk.y, R, 0, Math.PI * 2);
                    const good = I.isAns(mcq, rk.v);
                    ctx2.fillStyle = good ? 'rgba(34,197,94,0.92)' : 'rgba(148,163,184,0.88)';
                    ctx2.shadowColor = good ? '#22c55e' : '#94a3b8';
                    ctx2.shadowBlur = 14;
                    ctx2.fill();
                    ctx2.shadowBlur = 0;
                    ctx2.fillStyle = '#fff';
                    ctx2.font = `bold ${Math.round(R * (String(rk.v).length > 3 ? 0.55 : 0.9))}px Vazirmatn, sans-serif`;
                    ctx2.textAlign = 'center'; ctx2.textBaseline = 'middle';
                    ctx2.fillText(I.ansText(rk.v), x, rk.y);
                });
                // گلوله‌ها
                bullets.forEach(b => {
                    ctx2.fillStyle = '#fbbf24';
                    ctx2.shadowColor = '#fbbf24';
                    ctx2.shadowBlur = 12;
                    ctx2.beginPath();
                    ctx2.roundRect ? ctx2.roundRect(b.fx * (W - 60) + 30 - 2.5, b.y - 12, 5, 16, 3) : ctx2.rect(b.fx * (W - 60) + 30 - 2.5, b.y - 12, 5, 16);
                    ctx2.fill();
                    ctx2.shadowBlur = 0;
                });
                // سفینه
                ctx2.save();
                ctx2.translate(shipPx(), H - 34);
                ctx2.font = '30px serif';
                ctx2.textAlign = 'center';
                ctx2.fillText('🚀', 0, 8);
                ctx2.restore();
            }
            function step() {
                if (over) return;
                if (keys.ArrowLeft || keys.a) shipX = Math.max(0, shipX - 0.022);
                if (keys.ArrowRight || keys.d) shipX = Math.min(1, shipX + 0.022);
                bullets.forEach(b => { b.y -= 9; });
                bullets = bullets.filter(b => b.y > -20);
                // برخورد
                bullets.forEach(b => {
                    rocks.forEach(rk => {
                        if (rk.dead) return;
                        if (Math.hypot(b.fx * (W - 60) + 30 - rockX(rk), b.y - rk.y) < rk.r + 4) {
                            b.hit = true;
                            rk.dead = true;
                            const ok = I.isAns(mcq, rk.v);
                            const xp = rk.fx * 100, yp = rk.y / H * 100;
                            if (ok) {
                                I.sfx.boom();
                                I.burst(stage, xp, yp, { count: 20, colors: ['#4ade80', '#fbbf24'] });
                                I.onAnswer(st, true, stage, { x: xp, y: yp, bonus: waveN });
                                queueWave(450);
                            } else {
                                I.sfx.wrong();
                                I.onAnswer(st, false, stage, { x: xp, y: yp, hint: `جواب درست: ${I.ansText(mcq.ans)}` });
                            }
                        }
                    });
                });
                bullets = bullets.filter(b => !b.hit);
                // سیارک‌ها پایین می‌آیند
                rocks.forEach(rk => {
                    if (rk.dead) return;
                    rk.y += rk.vy;
                    if (rk.y > H + 30) {
                        rk.dead = true;
                        if (I.isAns(mcq, rk.v) && st.running) {
                            I.onAnswer(st, false, stage, { x: rk.fx * 100, y: 92, hint: 'جوابِ درست فرار کرد!' });
                            queueWave(500);
                        }
                    }
                });
                if (st.running && !wavePending && !rocks.some(rk => !rk.dead) && !bullets.length) queueWave(0);
                draw();
                rafId = requestAnimationFrame(step);
            }
            function onKey(e) {
                if (['ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
                if (e.key === ' ' && !keys[' ']) shoot();
                keys[e.key] = true;
            }
            function onKeyUp(e) { keys[e.key] = false; }
            function shoot() {
                if (!st.running || over) return;
                I.sfx.shoot();
                bullets.push({ fx: shipX, y: H - 46 });
            }
            function onCanvasClick(e) {
                const rect = canvas.getBoundingClientRect();
                const x = (e.clientX - rect.left) / rect.width;
                shipX = Math.max(0, Math.min(1, x));
                shoot();
            }
            function onResize() { fit(); }
            document.addEventListener('keydown', onKey);
            document.addEventListener('keyup', onKeyUp);
            canvas.addEventListener('pointerdown', onCanvasClick);
            window.addEventListener('resize', onResize);

            st.onOver = () => { over = true; I.gameOver({ id: 'shooter', title: 'تیرانداز کیهانی' }, st, box, { detail: `· موج ${I.faNum(waveN)}` }); };
            fit();
            newWave();
            I.startTimer(st); /* راند ۴۵: شمارش معکوس ۹۰ ثانیه‌ای واقعاً کار می‌کند */
            step();
            return () => {
                over = true;
                cancelAnimationFrame(rafId);
                document.removeEventListener('keydown', onKey);
                document.removeEventListener('keyup', onKeyUp);
                canvas.removeEventListener('pointerdown', onCanvasClick);
                window.removeEventListener('resize', onResize);
                I.stopTimer(st);
            };
        },
    });

    /* ═══════════════ ۵) خطوط هوشمند — اتصال عبارت به جواب ═══════════════ */
    window.GamesHub.register({
        id: 'lines', emoji: '🔗', title: 'خطوط هوشمند', tag: 'پازل', hue: '#f59e0b', grades: [7, 8, 9],
        desc: 'چهار عبارت را با خط به جواب درستشان وصل کن — همه درست = مرحلهٔ بعد. با کمترین خطا!',
        art: '🔗📐',
        mount(box) {
            const I = K();
            const st = I.makeState({ time: -1, lives: 3 });
            const lv = I.difficulty().level;
            let leftItems = [], rightItems = [], selL = -1, selR = -1, links = [], roundN = 0;

            box.innerHTML = I.stageTemplate('lines', `
                <div class="ln-head">مرحلهٔ <b id="ln-round">۱</b> — عبارت را بزن، بعد جوابش را</div>
                <div class="ln-board">
                    <svg class="ln-svg" id="ln-svg"></svg>
                    <div class="ln-col ln-col--l" id="ln-left"></div>
                    <div class="ln-col ln-col--r" id="ln-right"></div>
                </div>
                <div class="ln-msg" id="ln-msg"></div>
            `);
            const stage = box.querySelector('.gg-stage');
            const leftEl = box.querySelector('#ln-left');
            const rightEl = box.querySelector('#ln-right');
            const svg = box.querySelector('#ln-svg');
            const msgEl = box.querySelector('#ln-msg');
            I.bindMuteBtn();
            I.updateHud(st);
            I.startTimer(st); /* بی‌زمان: فقط st.running روشن می‌شود */

            /* ── ارزیابی عبارت: پارس کوچک و کامل (+ − × ÷، منفی یکانی، پرانتز، توان ²/³، رادیکال، x و معادلهٔ خطی) ── */
            class Parser {
                constructor(s, x) { this.s = s; this.i = 0; this.x = x; this.ok = true; }
                ws() { while (this.i < this.s.length && this.s[this.i] === ' ') this.i++; }
                parse() { return this.sum(); }
                sum() {
                    let v = this.term();
                    for (;;) {
                        this.ws();
                        const c = this.s[this.i];
                        if (c === '+') { this.i++; v += this.term(); }
                        else if (c === '-') { this.i++; v -= this.term(); }
                        else return v;
                    }
                }
                term() {
                    let v = this.pow();
                    for (;;) {
                        this.ws();
                        const c = this.s[this.i];
                        if (c === '×') { this.i++; v *= this.pow(); }
                        else if (c === '÷') {
                            this.i++;
                            const d = this.pow();
                            if (d === 0) { this.ok = false; return NaN; }
                            v /= d;
                        } else return v;
                    }
                }
                pow() {
                    let v = this.unary();
                    for (;;) {
                        this.ws();
                        const c = this.s[this.i];
                        if (c === '²') { this.i++; v = v * v; }
                        else if (c === '³') { this.i++; v = v * v * v; }
                        else return v;
                    }
                }
                unary() {
                    this.ws();
                    if (this.s[this.i] === '-') { this.i++; return -this.unary(); }
                    const v = this.atom();
                    this.ws();
                    if (this.s[this.i] === '(') return v * this.atom(); /* ضربِ نانوشته: ۲(۳ + ۴) */
                    return v;
                }
                atom() {
                    this.ws();
                    const c = this.s[this.i];
                    if (c === '(') {
                        this.i++;
                        const v = this.sum();
                        this.ws();
                        if (this.s[this.i] !== ')') { this.ok = false; return NaN; }
                        this.i++;
                        return v;
                    }
                    if (c === '√') { this.i++; return Math.sqrt(this.atom()); }
                    if (/[0-9]/.test(c)) {
                        let j = this.i;
                        while (j < this.s.length && /[0-9]/.test(this.s[j])) j++;
                        const n = Number(this.s.slice(this.i, j));
                        this.i = j;
                        this.ws();
                        if (this.s[this.i] === 'x') { this.i++; return n * this.x; } /* ۳x */
                        return n;
                    }
                    if (c === 'x') { this.i++; return this.x; }
                    this.ok = false;
                    return NaN;
                }
            }
            function evalExpr(t) {
                const src = String(t).replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d))).replace(/−/g, '-').replace(/²/g, '²').trim();
                const ev = (expr, x) => {
                    if (!expr) return NaN;
                    const p = new Parser(expr, x);
                    const v = p.parse();
                    return p.ok && p.i === p.s.length && Number.isFinite(v) ? v : NaN;
                };
                const eqM = src.match(/^(.+?)\s*=\s*(\d+)\s*،/);
                if (eqM) {
                    /* LHS = c ، x = ؟  →  LHS خطی است: x = (c − f(0)) ÷ (f(1) − f(0)) */
                    const f0 = ev(eqM[1].trim(), 0), f1 = ev(eqM[1].trim(), 1);
                    return f1 !== f0 ? (Number(eqM[2]) - f0) / (f1 - f0) : NaN;
                }
                return ev(src, 0);
            }

            /* ── سازندهٔ اختصاصی این بازی: فقط فرم‌هایی که evalExpr کامل پشتیبانی می‌کند؛
                 تقسیم همیشه بی‌باقی، پس جواب عبارت‌ها همیشه عدد صحیح است (منفی هم مجاز). ── */
            function makeItem(L) {
                const r = Math.random();
                const p = (n) => I.faNum(n);
                const neg = (n) => (n < 0 ? `(−${p(-n)})` : p(n));
                const signed = (a) => (Math.random() < 0.5 ? -a : a) || 3;
                if (L >= 2 && r < 0.12) { const a = randInt(4, 15); return { text: `${p(a)}²`, ans: a * a }; }
                if (L >= 2 && r < 0.2) { const a = randInt(3, 12); return { text: `√${p(a * a)}`, ans: a }; }
                if (L >= 2 && r < 0.32) { const a = signed(randInt(3, 9)), b = randInt(2, 9); return { text: `${neg(a)} × ${p(b)}`, ans: a * b }; }
                if (L >= 2 && r < 0.44) { const a = signed(randInt(3, 9)), b = randInt(2, 12); return { text: `${neg(a)} + ${p(b)}`, ans: a + b }; }
                if (L >= 2 && r < 0.56) {
                    const a = randInt(3, 9), b = randInt(2, 6), c = randInt(2, 20), plus = Math.random() < 0.5;
                    return { text: `${p(a)} × ${p(b)} ${plus ? '+' : '−'} ${p(c)}`, ans: plus ? a * b + c : a * b - c };
                }
                if (L >= 3 && r < 0.64) { const a = randInt(2, 5), x = randInt(2, 9), b = randInt(1, 12); return { text: `${p(a)}x + ${p(b)} = ${p(a * x + b)} ، x = ؟`, ans: x }; }
                if (L >= 3 && r < 0.72) { const a = randInt(2, 5), x = randInt(2, 9), b = randInt(1, 9); return { text: `${p(a)}x − ${p(b)} = ${p(a * x - b)} ، x = ؟`, ans: x }; }
                if (L >= 3 && r < 0.8) { const a = randInt(2, 5), x = randInt(1, 8), c = randInt(1, 6); return { text: `${p(a)}(x + ${p(c)}) = ${p(a * (x + c))} ، x = ؟`, ans: x }; }
                if (L >= 3 && r < 0.88) { const b = randInt(2, 9), x = randInt(2, 12); return { text: `x ÷ ${p(b)} = ${p(x)} ، x = ؟`, ans: x * b }; }
                if (r < 0.94) { const b = randInt(2, 9), q = randInt(2, 12); return { text: `${p(b * q)} ÷ ${p(b)}`, ans: q }; }
                if (r < 0.97) { const a = randInt(2, 9), b = randInt(2, 9); return { text: `${p(a)} × ${p(b)}`, ans: a * b }; }
                const a = randInt(5, 60), b = randInt(2, L >= 2 ? 45 : Math.max(2, a - 1));
                return Math.random() < 0.5 ? { text: `${p(a)} + ${p(b)}`, ans: a + b } : { text: `${p(a)} − ${p(b)}`, ans: a - b };
            }
            const valOf = (v) => (typeof v === 'number' ? v : Number(String(v).split('/')[0]) / Number(String(v).split('/')[1]));

            function newRound() {
                roundN += 1;
                st.level = roundN;
                I.updateHud(st);
                leftItems = [];
                const seen = [];
                const add = (item) => {
                    const v = valOf(item.ans);
                    if (seen.includes(v)) return false;
                    seen.push(v); leftItems.push(item);
                    return true;
                };
                /* با احتمال زیاد یکی از چهار عبارت یک مسئلهٔ متنى چندمرحله‌ای است (جوابش از خود سوال می‌آید) */
                const wantWord = Math.random() < 0.5;
                let guard = 0;
                while (leftItems.length < 4 && guard++ < 200) {
                    if (wantWord && leftItems.length === 0 && guard <= 10) {
                        const q = I.makeQuestion('arith', lv, { wordRate: 1 });
                        if (q.isWord) add({ text: q.text, ans: q.ans, word: true });
                        continue;
                    }
                    const item = makeItem(lv);
                    if (!Number.isInteger(item.ans)) continue;
                    if (evalExpr(item.text) !== item.ans) continue; /* تضمین: سازنده فقط فرم‌های پشتیبانی‌شده می‌دهد */
                    add(item);
                }
                for (let k = 0; leftItems.length < 4 && k < 50; k++) { const a = randInt(2, 9) + leftItems.length * 3; add({ text: `${I.faNum(a)} + ${I.faNum(4)}`, ans: a + 4 }); }
                /* پشتیبان قطعی: عددهای بزرگِ یکتا */
                for (let k = 0; leftItems.length < 4; k++) add({ text: `${I.faNum(200 + k * 37)} + ${I.faNum(5)}`, ans: 205 + k * 37 });
                rightItems = I.shuffle(leftItems.map(it => ({ v: it.ans })));
                links = [];
                selL = -1; selR = -1;
                paint();
                msgEl.textContent = 'هر عبارت را به جوابش وصل کن';
            }
            function paint() {
                leftEl.innerHTML = leftItems.map((it, i) => `
                    <button type="button" class="ln-item${it.word ? ' gg-word' : ''}${links.some(l => l.l === i) ? ' is-linked' : ''}${selL === i ? ' is-sel' : ''}" data-side="l" data-i="${i}">${esc(it.text)}</button>
                `).join('');
                rightEl.innerHTML = rightItems.map((it, i) => `
                    <button type="button" class="ln-item${links.some(l => l.r === i) ? ' is-linked' : ''}${selR === i ? ' is-sel' : ''}" data-side="r" data-i="${i}">${I.ansText(it.v)}</button>
                `).join('');
                leftEl.querySelectorAll('.ln-item').forEach(b => b.addEventListener('click', () => tap('l', Number(b.dataset.i))));
                rightEl.querySelectorAll('.ln-item').forEach(b => b.addEventListener('click', () => tap('r', Number(b.dataset.i))));
                drawLines();
            }
            function tap(side, i) {
                if (!st.running) return;
                I.sfx.click();
                if (side === 'l') selL = (selL === i ? -1 : i);
                else selR = (selR === i ? -1 : i);
                if (selL >= 0 && selR >= 0) {
                    const correct = valOf(leftItems[selL].ans) === valOf(rightItems[selR].v);
                    if (correct) {
                        links.push({ l: selL, r: selR });
                        I.sfx.pop();
                        msgEl.textContent = '✅ درست وصل شد!';
                        const r = rightEl.querySelectorAll('.ln-item')[selR]?.getBoundingClientRect();
                        if (r && stage) {
                            const sr = stage.getBoundingClientRect();
                            I.burst(stage, (r.x - sr.x + r.width / 2) / sr.width * 100, (r.y - sr.y + r.height / 2) / sr.height * 100, { count: 12 });
                        }
                        selL = -1; selR = -1;
                        paint();
                        if (links.length === 4) {
                            I.onAnswer(st, true, stage, { x: 50, y: 45, bonus: 10 + roundN * 2 });
                            msgEl.textContent = '🎉 مرحله کامل شد!';
                            I.later(st, newRound, 650);
                        }
                    } else {
                        msgEl.textContent = '❌ این دو به هم نمی‌رسند!';
                        selL = -1; selR = -1;
                        paint();
                        /* خطا یک جان کم می‌کند (هم‌قرارداد بقیهٔ بازی‌ها) — وگرنه این بازی هرگز تمام نمی‌شد */
                        I.onAnswer(st, false, stage, { x: 50, y: 45, hint: 'این دو به هم نمی‌رسند!' });
                    }
                } else {
                    paint();
                }
            }
            function drawLines() {
                const sr = stage.getBoundingClientRect();
                svg.setAttribute('viewBox', `0 0 ${sr.width || 500} ${sr.height || 300}`);
                const L = [...leftEl.querySelectorAll('.ln-item')];
                const R = [...rightEl.querySelectorAll('.ln-item')];
                svg.innerHTML = links.map(lk => {
                    const a = L[lk.l]?.getBoundingClientRect(), b = R[lk.r]?.getBoundingClientRect();
                    if (!a || !b || !sr.width) return '';
                    const x1 = a.right - sr.left, y1 = a.top + a.height / 2 - sr.top;
                    const x2 = b.left - sr.left, y2 = b.top + b.height / 2 - sr.top;
                    return `<path d="M ${x1} ${y1} C ${x1 + 46} ${y1}, ${x2 - 46} ${y2}, ${x2} ${y2}" class="ln-line"/>`;
                }).join('');
            }
            st.onOver = () => I.gameOver({ id: 'lines', title: 'خطوط هوشمند' }, st, box, { detail: `· ${I.faNum(roundN)} مرحله` });
            newRound();
            I.later(st, drawLines, 80);
            window.addEventListener('resize', drawLines);
            return () => { window.removeEventListener('resize', drawLines); I.stopTimer(st); };
        },
    });
})();
