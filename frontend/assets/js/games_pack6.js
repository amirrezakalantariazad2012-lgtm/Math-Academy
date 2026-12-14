/**
 * بستهٔ ۶ — بازی‌های فکری، استنتاجی و چندمرحله‌ای (سطح خوارزمی و سمپاد)
 * ۱) رمزگشای استنتاجی (Math Mastermind + سرنخ جبری)
 * ۲) معمای سیستم معادلات ۳مجهولی
 */
(function () {
    'use strict';
    const K = () => window.GamesHub._internal;
    const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
    const fa = (n) => String(n == null ? '' : n).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);

    /* ══ ۱) رمزگشای استنتاجی (Math Mastermind) ══ */
    window.GamesHub.register({
        id: 'mathmastermind',
        emoji: '🔐',
        title: 'رمزگشای استنتاجی',
        tag: 'فکری و منطقی',
        hue: '#7c3aed',
        grades: [7, 8, 9],
        desc: 'کد ۴رقمی مخفی را با سرنخ‌های جبری و بازخورد دقیق جایگاه ارقام، با استنتاج منطقی بشکن!',
        art: '🔐🧠',
        mount(box) {
            const I = K();
            const st = I.makeState({ time: 180, lives: 7 });
            const digits = I.shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]).slice(0, 4);
            const secret = digits.join('');
            const sumAll = digits.reduce((a, b) => a + b, 0);
            const sumEnds = digits[0] + digits[3];
            const diffMid = digits[1] - digits[2];
            let attempts = [];

            box.innerHTML = I.stageTemplate('mathmastermind', `
                <div style="padding:12px;border-radius:14px;background:rgba(124,58,237,.12);border:1px solid rgba(124,58,237,.3);margin-bottom:12px">
                    <div style="font-weight:900;margin-bottom:6px">🔎 سرنخ‌های جبری کد ۴رقمی (بدون رقم تکراری، ارقام ۱ تا ۹):</div>
                    <div style="display:flex;gap:10px;flex-wrap:wrap;font-size:.9rem;font-weight:700">
                        <span>• جمع کل ۴ رقم = <b>${fa(sumAll)}</b></span>
                        <span>• رقم اول + رقم چهارم = <b>${fa(sumEnds)}</b></span>
                        <span>• رقم دوم − رقم سوم = <b>${I.num(diffMid)}</b></span>
                    </div>
                </div>
                <div style="display:flex;gap:8px;justify-content:center;align-items:center;margin-bottom:12px">
                    <input type="text" id="mm-input" maxlength="4" dir="ltr" placeholder="مثلاً 1234"
                        style="width:150px;text-align:center;font-size:1.3rem;font-weight:900;padding:8px 12px;border-radius:12px;border:2px solid #7c3aed">
                    <button type="button" id="mm-try" class="gg-btn gg-btn--primary">بررسی حدس</button>
                </div>
                <div id="mm-msg" style="text-align:center;min-height:22px;font-weight:700;margin-bottom:8px"></div>
                <div id="mm-history" style="display:grid;gap:6px;max-height:220px;overflow-y:auto"></div>
            `);

            I.bindMuteBtn();
            I.updateHud(st);
            st.onOver = () => I.gameOver(
                { id: 'mathmastermind', title: 'رمزگشای استنتاجی' },
                st,
                box,
                { detail: `کد مخفی ${fa(secret)} بود.` }
            );
            I.startTimer(st);
            const stage = box.querySelector('.gg-stage');
            /* قلابِ آزمون (games_check) */
            (window.GamesCheck = window.GamesCheck || {}).mathmastermind = { secret: () => secret };

            const toAsciiDigits = (s) => String(s).replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)));
            function submitGuess() {
                /* بعد از پایان بازی هیچ حدسی پذیرفته نمی‌شود (st.over را hub در gameOver ست می‌کند) */
                if (st.over || st.gone || !st.running) return;
                const inputEl = document.getElementById('mm-input');
                /* ارقام فارسی هم پذیرفته می‌شود */
                const val = toAsciiDigits((inputEl?.value || '').trim());
                const msg = document.getElementById('mm-msg');
                if (!/^[1-9]{4}$/.test(val) || new Set(val).size !== 4) {
                    msg.textContent = '⚠️ لطفاً ۴ رقم متمایز بین ۱ تا ۹ وارد کن.';
                    return;
                }
                let bulls = 0, cows = 0;
                for (let i = 0; i < 4; i++) {
                    if (val[i] === secret[i]) bulls++;
                    else if (secret.includes(val[i])) cows++;
                }
                attempts.unshift({ val, bulls, cows });
                document.getElementById('mm-history').innerHTML = attempts.map((a, idx) => `
                    <div style="display:flex;justify-content:space-between;padding:7px 12px;border-radius:10px;background:rgba(148,163,184,.14);font-weight:700">
                        <span>حدس ${fa(attempts.length - idx)}: <b dir="ltr">${a.val}</b></span>
                        <span>🟢 جای درست: ${fa(a.bulls)} · 🟡 رقم درست: ${fa(a.cows)}</span>
                    </div>
                `).join('');
                if (inputEl) inputEl.value = '';

                if (bulls === 4) {
                    /* امتیاز از طریق onAnswer مشترک: هرچه کمتر حدس، جایزهٔ بیشتر (۱۸۰ تا ۳۰ امتیاز).
                       st.total / st.correct دیگر دستکاری نمی‌شوند (st.total تعریف‌نشده بود ⇒ NaN) */
                    I.onAnswer(st, true, stage, { x: 50, y: 40, bonus: Math.max(30, (8 - attempts.length) * 30) });
                    I.sfx.win();
                    I.confetti(stage);
                    msg.textContent = `🎉 کد ${fa(secret)} را در ${fa(attempts.length)} حدس رمزگشایی کردی!`;
                    I.gameOver(
                        { id: 'mathmastermind', title: 'رمزگشای استنتاجی' },
                        st,
                        box,
                        { detail: `آفرین! کد ${fa(secret)} را در ${fa(attempts.length)} حرکت رمزگشایی کردی!` }
                    );
                    return;
                }
                msg.textContent = `🟢 ${fa(bulls)} سر جای درست · 🟡 ${fa(cows)} رقم درست در جای غلط`;
                /* حدس غلط: یک جان کم می‌شود؛ با صفر شدن جان‌ها onAnswer خودش st.onOver را صدا می‌زند */
                I.onAnswer(st, false, stage, { x: 50, y: 40, hint: `${fa(bulls)} درست · ${fa(cows)} جای غلط` });
            }

            document.getElementById('mm-try')?.addEventListener('click', submitGuess);
            document.getElementById('mm-input')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitGuess(); });
            return () => I.stopTimer(st);
        },
    });

    /* ══ ۲) معمای سیستم معادلات ۳مجهولی ══ */
    window.GamesHub.register({
        id: 'systempuzzle',
        emoji: '⚖️',
        title: 'ترازوی ۳مجهولی',
        tag: 'جبر و استنتاج',
        hue: '#059669',
        grades: [7, 8, 9],
        desc: 'از روی ۳ معادلهٔ نمادین، مقدار مثلث و مربع و دایره را استنتاج کن و عبارت نهایی را حل کن!',
        art: '⚖️🔺',
        mount(box) {
            const I = K();
            const lv = I.difficulty().level;
            const st = I.makeState({ time: 120, lives: 3 });
            let currentAns = 0;

            box.innerHTML = I.stageTemplate('systempuzzle', `
                <div id="sp-eqs" style="display:grid;gap:8px;margin-bottom:14px"></div>
                <div id="sp-target" style="text-align:center;font-size:1.3rem;font-weight:900;padding:10px;border-radius:12px;background:rgba(5,150,105,.14);margin-bottom:12px"></div>
                <div style="display:flex;gap:8px;justify-content:center;align-items:center">
                    <input type="number" id="sp-ans" placeholder="پاسخ نهایی" style="width:140px;text-align:center;font-size:1.15rem;font-weight:800;padding:8px 12px;border-radius:12px;border:2px solid #059669">
                    <button type="button" id="sp-check" class="gg-btn gg-btn--primary">بررسی</button>
                </div>
                <div id="sp-msg" style="text-align:center;min-height:22px;font-weight:700;margin-top:8px"></div>
            `);

            I.bindMuteBtn();
            I.updateHud(st);
            st.onOver = () => I.gameOver(
                { id: 'systempuzzle', title: 'ترازوی ۳مجهولی' },
                st,
                box,
                { detail: 'زمان تمام شد!' }
            );
            I.startTimer(st);
            const stage = box.querySelector('.gg-stage');
            /* قلابِ آزمون (games_check) */
            (window.GamesCheck = window.GamesCheck || {}).systempuzzle = { answer: () => currentAns };

            function nextRound() {
                const a = I.randInt(2, 6 + lv * 3);
                const b = I.randInt(1, 5 + lv * 3);
                const c = I.randInt(2, 7 + lv * 2);
                const eq1 = a + a + b;      // 2▲ + ■
                const eq2 = b + c;          // ■ + ●
                const eq3 = a + c - b;      // ▲ + ● - ■
                const k1 = lv >= 2 ? 2 : 1;
                currentAns = k1 * a + b + 2 * c;
                document.getElementById('sp-eqs').innerHTML = `
                    <div class="sp-row">🔺 + 🔺 + 🟦 = <b>${fa(eq1)}</b></div>
                    <div class="sp-row">🟦 + 🟢 = <b>${fa(eq2)}</b></div>
                    <div class="sp-row">🔺 + 🟢 − 🟦 = <b>${fa(eq3)}</b></div>
                `;
                document.getElementById('sp-target').innerHTML =
                    `${k1 > 1 ? fa(k1) + '×' : ''}🔺 + 🟦 + ۲×🟢 = ؟`;
                document.getElementById('sp-ans').value = '';
            }

            function check() {
                /* بعد از پایان بازی پاسخی پذیرفته نمی‌شود */
                if (st.over || st.gone || !st.running) return;
                const ansEl = document.getElementById('sp-ans');
                const raw = String(ansEl?.value ?? '').trim();
                const val = Number(raw);
                const msg = document.getElementById('sp-msg');
                if (raw === '' || !Number.isFinite(val)) {
                    msg.textContent = '⚠️ اول یک عدد بنویس.';
                    return;
                }
                /* st.total دیگر افزایش نمی‌یابد (در state مشترک تعریف‌نشده بود ⇒ NaN) */
                if (val === currentAns) {
                    I.onAnswer(st, true, stage, { x: 50, y: 40, bonus: 10 });
                    msg.textContent = '✅ استنتاج دقیق! مرحلهٔ بعد…';
                    nextRound();
                } else {
                    /* حداقلِ کمبو در state مشترک ۱ است (قبلاً ۰ می‌شد)؛ با صفر شدن جان‌ها onAnswer خودش پایان را اعلام می‌کند */
                    msg.textContent = `❌ نادرست! پاسخ درست ${I.num(currentAns)} بود.`;
                    I.onAnswer(st, false, stage, { x: 50, y: 40, hint: `درست: ${I.num(currentAns)}` });
                    if (!st.over) nextRound();
                }
            }

            document.getElementById('sp-check')?.addEventListener('click', check);
            document.getElementById('sp-ans')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') check(); });
            nextRound();
            return () => I.stopTimer(st);
        },
    });
})();
