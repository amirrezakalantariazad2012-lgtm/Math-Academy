/**
 * بستهٔ ۵ — بازی استراتژیک و سرعتی «هدف‌ساز عدد» (Target Master)
 * ۴ کارت عدد + عملگرهای ریاضی را ترکیب کن تا دقیقاً به عدد هدف برسی!
 */
(function () {
    'use strict';
    const K = () => window.GamesHub._internal;

    window.GamesHub.register({
        id: 'targetmaster',
        emoji: '🎯',
        title: 'هدف‌ساز عدد',
        tag: 'استراتژی و سرعت',
        hue: '#0ea5e9',
        grades: [7, 8, 9],
        desc: 'با ترکیب کارت‌های عدد و عملگرهای + − × ÷ دقیقاً به عدد هدف برس! هر هدف حل‌شده = امتیاز و کمبو.',
        art: '🎯🔢',
        mount(box) {
            const I = K();
            const lv = I.difficulty().level;
            const st = I.makeState({ time: 75, lives: 3 });

            box.innerHTML = I.stageTemplate('targetmaster', `
                <div style="text-align:center;padding:8px 0;color:#f8fafc">
                    <div style="font-size:.9rem;color:#cbd5e1">عدد هدف</div>
                    <div id="tm-target" style="font-size:2.4rem;font-weight:900;color:#38bdf8;margin:4px 0">۰</div>
                    <div id="tm-expr" style="min-height:38px;padding:8px 14px;border-radius:12px;background:rgba(148,163,184,.18);color:#f8fafc;font-size:1.25rem;font-weight:800;direction:ltr;display:inline-flex;align-items:center;justify-content:center;min-width:220px">…</div>
                </div>
                <div id="tm-cards" style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin:14px 0"></div>
                <div id="tm-ops" style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-bottom:12px;color:#f8fafc">
                    <button type="button" class="tt-btn" data-op="+">+</button>
                    <button type="button" class="tt-btn" data-op="-">−</button>
                    <button type="button" class="tt-btn" data-op="*">×</button>
                    <button type="button" class="tt-btn" data-op="/">÷</button>
                    <button type="button" class="tt-btn ghost" id="tm-undo" style="color:#f8fafc">↩️ برگشت</button>
                    <button type="button" class="tt-btn ghost" id="tm-skip" style="color:#f8fafc">⏭️ هدف بعدی</button>
                </div>
                <div id="tm-msg" style="text-align:center;font-weight:700;min-height:24px;color:#f8fafc"></div>
            `);
            I.bindMuteBtn();
            I.updateHud(st);

            const stage = box.querySelector('.gg-stage');
            const targetEl = document.getElementById('tm-target');
            const exprEl = document.getElementById('tm-expr');
            const cardsEl = document.getElementById('tm-cards');
            const msgEl = document.getElementById('tm-msg');

            let target = 10;
            let cards = []; // [{val, used}]
            let tokens = []; // [{type:'num'|'op', val, cardIdx}]
            let transitioning = false;
            let nextTimer = 0;
            let plan = []; /* ترتیبِ تضمینیِ حل (برای آزمون خودکار) */

            function genPuzzle() {
                I.cancelLater(st, nextTimer); /* زمان‌سنجِ قبلی هرگز بعد از پایان/خروج اجرا نمی‌شود */
                nextTimer = 0;
                transitioning = false;
                const maxN = lv === 1 ? 9 : (lv === 2 ? 12 : 15);
                const nums = [
                    I.randInt(2, maxN),
                    I.randInt(2, maxN),
                    I.randInt(1, maxN - 1),
                    I.randInt(2, 9),
                ];
                // ساخت یک هدف تضمینی قابل حل با ترتیب چپ‌به‌راست
                const a = nums[0], b = nums[1], c = nums[2], d = nums[3];
                const mode = I.randInt(0, 3);
                if (mode === 0) { target = a * b + c; plan = [a, '*', b, '+', c]; }
                else if (mode === 1) {
                    if (a * b > c) { target = a * b - c; plan = [a, '*', b, '-', c]; }
                    else { target = a * b + c; plan = [a, '*', b, '+', c]; }
                } else if (mode === 2) { target = (a + b) * d; plan = [a, '+', b, '*', d]; }
                else { target = a + b + c + d; plan = [a, '+', b, '+', c, '+', d]; }

                cards = I.shuffle(nums).map(v => ({ val: v, used: false }));
                tokens = [];
                render();
            }

            function evalTokens() {
                if (!tokens.length) return null;
                if (tokens[tokens.length - 1].type === 'op') return null;
                let acc = tokens[0].val;
                for (let i = 1; i < tokens.length; i += 2) {
                    const op = tokens[i].val;
                    const rhs = tokens[i + 1].val;
                    if (op === '+') acc += rhs;
                    else if (op === '-') acc -= rhs;
                    else if (op === '*') acc *= rhs;
                    else if (op === '/') {
                        if (rhs === 0 || acc % rhs !== 0) return NaN;
                        acc = acc / rhs;
                    }
                }
                return acc;
            }

            function render() {
                targetEl.textContent = I.faNum(target);
                const val = evalTokens();
                const exprStr = tokens.map(t => t.type === 'num' ? I.faNum(t.val) : (t.val === '*' ? '×' : t.val === '/' ? '÷' : t.val === '-' ? '−' : '+')).join(' ');
                exprEl.textContent = exprStr ? (val !== null && !Number.isNaN(val) ? `${exprStr} = ${I.faNum(val)}` : exprStr) : 'یک کارت انتخاب کن…';

                cardsEl.innerHTML = cards.map((c, idx) => `
                    <button type="button" class="tt-btn" data-card="${idx}" ${c.used ? 'disabled style="opacity:.35;cursor:not-allowed"' : 'style="min-width:58px;font-size:1.25rem"'}>${I.faNum(c.val)}</button>
                `).join('');

                cardsEl.querySelectorAll('[data-card]').forEach(btn => {
                    btn.addEventListener('click', () => {
                        if (!st.running || transitioning) return;
                        const idx = Number(btn.getAttribute('data-card'));
                        if (cards[idx].used) return;
                        if (tokens.length > 0 && tokens[tokens.length - 1].type === 'num') {
                            msgEl.textContent = 'اول یک عملگر (+ − × ÷) انتخاب کن!';
                            return;
                        }
                        cards[idx].used = true;
                        tokens.push({ type: 'num', val: cards[idx].val, cardIdx: idx });
                        msgEl.textContent = '';
                        checkWin();
                        render();
                    });
                });
            }

            function checkWin() {
                if (transitioning) return;
                const val = evalTokens();
                if (val === target && tokens.filter(t => t.type === 'num').length >= 2) {
                    transitioning = true;
                    /* امتیاز/کمبو/دقت فقط از طریق onAnswer مشترک (۱۰×کمبو + ۱۰ امتیاز جایزه) */
                    I.onAnswer(st, true, stage, { x: 50, y: 40, bonus: 10 });
                    const pts = 10 * st.combo + 10; /* امتیازی که همین حالا گرفته شد (کمبو بعد از جایزه یکی رفته است) */
                    /* جایزهٔ زمان: نوار/HUD هرگز از زمان کل بازی فراتر نمی‌رود (قبلاً می‌توانست به ۹۰ برسد درحالی‌که کل = ۷۵) */
                    st.timeLeft = Math.min(st.timeTotal, st.timeLeft + 4);
                    I.flash(stage, 'rgba(16, 185, 129, 0.22)');
                    I.confetti(stage);
                    msgEl.textContent = `آفرین! +${I.faNum(pts)} امتیاز و +۴ ثانیه 🎯`;
                    I.updateHud(st);
                    /* زمان‌سنج ردیابی‌شده روی state */
                    nextTimer = I.later(st, () => { nextTimer = 0; if (st.running) genPuzzle(); }, 550);
                }
            }

            box.querySelectorAll('[data-op]').forEach(btn => {
                btn.addEventListener('click', () => {
                    if (!st.running || transitioning) return;
                    if (!tokens.length || tokens[tokens.length - 1].type === 'op') {
                        msgEl.textContent = 'اول یک کارت عدد انتخاب کن!';
                        return;
                    }
                    tokens.push({ type: 'op', val: btn.getAttribute('data-op') });
                    msgEl.textContent = '';
                    render();
                });
            });

            document.getElementById('tm-undo')?.addEventListener('click', () => {
                if (!st.running || transitioning || !tokens.length) return;
                const last = tokens.pop();
                if (last.type === 'num') cards[last.cardIdx].used = false;
                msgEl.textContent = '';
                render();
            });

            document.getElementById('tm-skip')?.addEventListener('click', () => {
                if (!st.running) return;
                st.combo = 1;
                st.wrongN += 1;
                I.updateHud(st);
                genPuzzle();
            });

            /* شناسهٔ بازی صریح داده می‌شود: در حالت strict، this داخل arrow-function یعنی thisِ mount که
               هنگام صدازدنِ hub تعریف‌نشده است ⇒ پایان زمان هیچ صفحه‌ای نشان نمی‌داد */
            st.onOver = () => I.gameOver({ id: 'targetmaster', title: 'هدف‌ساز عدد' }, st, box, { detail: `· ${I.faNum(st.correctN)} هدف` });
            /* قلابِ آزمون (games_check) */
            (window.GamesCheck = window.GamesCheck || {}).targetmaster = {
                target: () => target,
                plan: () => plan.slice(),
                timeLeft: () => st.timeLeft,
            };
            I.startTimer(st);
            I.updateHud(st);
            genPuzzle();

            return () => {
                I.cancelLater(st, nextTimer);
                I.stopTimer(st);
            };
        },
    });
})();
