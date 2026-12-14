/**
 * ProofsInteract — راند ۳۶: اثبات‌های تعاملی عمیق
 * ══════════════════════════════════════════════════════
 * ۱) «چیدمان مراحل» با Drag & Drop — روی هر اثباتی با ≥۳ گام کار می‌کند:
 *    گام‌ها بُر می‌خورند، دانش‌آموز با کشیدن ترتیب درست را می‌سازد؛
 *    بازخورد تک‌تک جاها (✓/✖) + کانفتی.
 * ۲) «دلیل هر گام» (Reason Selection) — برای اثبات‌های دارای دادهٔ WHY:
 *    «این گام بر چه اساسی است؟» → دادهٔ مسئله / تعریف و مفهوم / قاعده و قضیه / نتیجهٔ گام قبل
 *    با توضیح چرایی پس از پاسخ.
 *
 * اتصال: mathlab.js زیر پخش‌کنندهٔ اثبات، دکمه‌ها را از اینجا می‌سازد.
 */
(function () {
    'use strict';

    const FA = '۰۱۲۳۴۵۶۷۸۹';
    const fa = (n) => String(n).replace(/[0-9]/g, (d) => FA[+d]);
    const esc = (s) => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    /* ─── دادهٔ «دلیل گام» برای اثبات‌های منتخب (ساخت da: دلیل درست) ─── */
    const REASONS = ['دادهٔ مسئله', 'تعریف و مفهوم', 'قاعده و قضیه', 'نتیجهٔ گام قبل'];

    const WHY = {
        'g8p02': [
            { q: 'گام ۱ می‌گوید جمع ½ و ⅓ مثل جمع سیب و پرتقال است — این بر چه اساسی است؟', a: 1, why: 'مفهومِ کسر: مخرج یعنی «اندازهٔ هر قسمت»؛ وقتی اندازه‌ها فرق دارند، شمارش مستقیم بی‌معناست.' },
            { q: 'گام ۲ هر دو کسر را به ششم تبدیل می‌کند — این تبدیل از کجا می‌آید؟', a: 2, why: 'قاعدهٔ کسر هم‌ارز: صورت و مخرج را در یک عدد یکسان ضرب کن — مقدار عوض نمی‌شود.' },
            { q: 'گام ۳ صورت‌ها را جمع می‌کند (۳+۲ از ۶) — چرا الان اجازه داریم؟', a: 2, why: 'قاعدهٔ جمع هم‌مخرج‌ها: وقتی مخرج‌ها یکی شد، فقط صورت‌ها جمع می‌شوند.' },
        ],
        'g8p03': [
            { q: 'گام ۱ مستطیل را به ۳ ستون تقسیم و ۱ ستون را رنگ می‌کند — این نمایش از کجا آمد؟', a: 1, why: 'مفهوم کسر به‌عنوان «بخشی از کل»: ⅓ یعنی کل را ۳ قسمت کن و ۱ قسمت را بردار.' },
            { q: 'گام ۲ به ۲ ردیف تقسیم و ۱ ردیف را رنگ می‌کند — باز هم همین کار؛ چرا دوباره؟', a: 2, why: 'قاعدهٔ ضرب کسر = گرفتن «کسری از کسر»: ½ از ⅓ یعنی تقسیم دوباره.' },
            { q: 'گام ۳ نتیجه می‌گیرد ۱ خانه از ۶ — این ۶ از کجا آمد؟', a: 3, why: 'نتیجهٔ دو گام قبل: ۳ ستون × ۲ ردیف = ۶ خانه — تقاطع دو رنگ ۱ خانه است.' },
        ],
        'g7p04': [
            { q: 'گام ۱ معادلهٔ x+۵=۱۷ را از مسئله می‌خواند — این چه نوع گامی است؟', a: 0, why: 'دادهٔ مسئله: معادله را صورت سؤال به ما داده است.' },
            { q: 'گام ۲ حدس را از ۱۰ به ۱۲ می‌برد — چه چیزی این تغییر را توجیه کرد؟', a: 3, why: 'نتیجهٔ گام قبل: آزمایش نشان داد ۱۰+۵=۱۵ کم است، پس حدس باید بزرگ‌تر شود.' },
            { q: 'گام ۳ با جای‌گذاری ۱۲+۵=۱۷ را چک می‌کند — این چه اساسی دارد؟', a: 2, why: 'قاعدهٔ آزمون جواب: جواب معادله را در دو طرف می‌گذاریم تا برابری را ببینیم.' },
        ],
        'g9p01': [
            { q: 'گام ۱ می‌گوید مجموعه دسته‌ای از عناصر مشخص و متمایز است — این گام چیست؟', a: 1, why: 'تعریفِ مجموعه — نقطهٔ شروع همهٔ چیزهای بعدی.' },
            { q: 'گام ۲ نماد ∈ را معرفی می‌کند — بر چه اساسی؟', a: 1, why: 'تعریف و قرارداد نمادی ریاضی: «۳ در A» با ۳ ∈ A نمایش داده می‌شود.' },
            { q: 'گام ۳ می‌گوید {۱،۲،۲} درست نیست — چرا؟', a: 1, why: 'از تعریفِ «متمایز»: عناصر مجموعه تکرار نمی‌شوند — هر عضو یک‌بار.' },
        ],
        'g9p03': [
            { q: 'گام ۱ تعریف اجتماع را می‌گوید (عضوهای A یا B) — این گام چیست؟', a: 1, why: 'تعریف اجتماع — بنیاد این اثبات.' },
            { q: 'گام ۲ کل ناحیهٔ دو دایره را رنگ می‌کند — چرا کل ناحیه؟', a: 3, why: 'نتیجهٔ تعریف گام قبل: «یا» یعنی هر خانه‌ای که در یکی از دو مجموعه باشد.' },
            { q: 'گام ۳ {۱،۲}∪{۲،۳}={۱،۲،۳} — چرا ۲ دوبار نیامد؟', a: 1, why: 'از تعریف اجتماع: عناصر تکراری فقط یک‌بار نوشته می‌شوند.' },
        ],
        'g7p06': [
            { q: 'گام ۱ از صفر شروع می‌کند و ۳ واحد به راست می‌رود — این بخش از کجا می‌آید؟', a: 0, why: 'دادهٔ مسئله: عدد اول (+۳) جهت راست و اندازهٔ ۳ واحد را مشخص می‌کند.' },
            { q: 'گام ۲ از ۳ به اندازهٔ ۵ واحد به چپ حرکت می‌کند — چرا به چپ؟', a: 1, why: 'تعریف عدد منفی روی محور: علامت منفی (−۵) یعنی حرکت در جهت چپ.' },
            { q: 'گام ۳ نتیجه می‌گیرد روی −۲ می‌ایستیم — این نتیجه بر چه اساسی است؟', a: 3, why: 'نتیجهٔ گام قبل: پایان حرکت ۵ واحدی به چپ از نقطهٔ +۳ دقیقاً روی −۲ است.' },
        ],
        'g7p07': [
            { q: 'گام ۱ حاصل‌ضرب‌های (−۳)×۲، (−۳)×۱ و (−۳)×۰ را می‌نویسد — هدف این کار چیست؟', a: 2, why: 'قاعده و الگو: برای کشف قانون علامت، ضرب را با جمع تکراری شروع می‌کنیم.' },
            { q: 'گام ۲ می‌بیند هر بار که عامل دوم ۱ واحد کم می‌شود، حاصل ۳ واحد زیاد می‌شود — این چیست؟', a: 3, why: 'نتیجهٔ گام قبل: مقایسهٔ ردیف‌های جدول نشان می‌دهد روند +۳ ثابت است.' },
            { q: 'گام ۳ ادامه می‌دهد (−۳)×(−۱)=+۳ و (−۳)×(−۲)=+۶ — این نتیجه‌گیری بر چه اساسی است؟', a: 2, why: 'قاعدهٔ حفظ الگو و سازگاری در ریاضی: ادامهٔ روند +۳ بعد از صفر به اعداد مثبت می‌رسد.' },
        ],
        'g7p08': [
            { q: 'گام ۱ قدرمطلق را «فاصله تا صفر» معرفی می‌کند — این چه نوع گامی است؟', a: 1, why: 'تعریف و مفهوم: قدرمطلق |a| دقیقاً به معنی فاصلهٔ عدد تا مبدأ صفر تعریف می‌شود.' },
            { q: 'گام ۲ می‌گوید فاصله هرگز منفی نیست — چرا؟', a: 1, why: 'از تعریف فاصله: طول و فاصله در هندسه و محور همیشه صفر یا مثبت است.' },
            { q: 'گام ۳ نتیجه می‌گیرد |−۵| = |+۵| = ۵ — چرا برابرند؟', a: 3, why: 'نتیجهٔ گام قبل: هر دو نقطه دقیقاً ۵ واحد از صفر فاصله دارند.' },
        ],
        'g8p01': [
            { q: 'گام ۱ فاصلهٔ بین ۰ و ۱ را به b قسمت مساوی تقسیم می‌کند — چرا b قسمت؟', a: 1, why: 'مفهوم مخرج کسر: مخرج نشان می‌دهد واحدِ کامل به چند قسمت مساوی تقسیم شده است.' },
            { q: 'گام ۲ از صفر به اندازهٔ a قسمت جلو می‌رود — این کار بر چه اساسی است؟', a: 1, why: 'مفهوم صورت کسر: صورت نشان می‌دهد چند قسمت از آن تقسیم‌بندی را برمی‌داریم.' },
            { q: 'گام ۳ نقطهٔ پایانی را جایگاه دقیق کسر a/b می‌نامد — این گام چیست؟', a: 3, why: 'نتیجهٔ گام‌های قبل: ترکیب تقسیم واحد و شمارش قسمت‌ها، جایگاه یکتای کسر را می‌سازد.' },
        ],
        'g8p04': [
            { q: 'گام ۱ می‌پرسد «در یک کیک، چند برش ۱/۳ وجود دارد؟» — چرا این سؤال مطرح شد؟', a: 1, why: 'تعریف تقسیم: تقسیم a ÷ b یعنی پرسیدن «چند تا b در a جا می‌گیرد؟».' },
            { q: 'گام ۲ نشان می‌دهد در هر واحد ۳ تا ۱/۳ هست، پس در ۲ واحد ۶ تا هست — این چیست؟', a: 3, why: 'نتیجهٔ گام قبل: شمارش مستقیم برش‌ها در ۲ واحد برابر ۲×۳ = ۶ است.' },
            { q: 'گام ۳ قاعدهٔ a ÷ (b/c) = a × (c/b) را نتیجه می‌گیرد — این چه نوع گامی است؟', a: 2, why: 'قاعده و قضیه: تعمیم مشاهده به قانون کلی ضرب در معکوس کسر.' },
        ],
        'g8p08': [
            { q: 'گام ۱ عدد مرکب را به دو عامل کوچک‌تر می‌شکند — چرا ادامه می‌دهیم؟', a: 1, why: 'تعریف عدد مرکب و اول: تا وقتی عاملی مرکب باشد هنوز به عامل‌های اول نرسیده‌ایم.' },
            { q: 'گام ۲ وقتی همهٔ برگ‌های درخت اول شدند متوقف می‌شود — بر چه اساسی؟', a: 1, why: 'تعریف عدد اول: عدد اول فقط بر ۱ و خودش بخش‌پذیر است و دیگر تجزیه نمی‌شود.' },
            { q: 'گام ۳ می‌گوید با هر ترتیب بشکنیم، حاصل‌ضرب عامل‌های اول یکسان است — این چیست؟', a: 2, why: 'قضیهٔ اساسی حساب: تجزیه به عامل‌های اول برای هر عدد طبیعی یکتاست.' },
        ],
        'g9p08': [
            { q: 'گام ۱ مثلث قائم‌الزاویه با دو ضلع ۱ و ۱ می‌سازد — این داده از کجاست؟', a: 0, why: 'دادهٔ ساختاری مسئله: برای ساختن طول √۲ مثلثی با اضلاع واحد می‌کشیم.' },
            { q: 'گام ۲ از رابطهٔ c² = ۱² + ۱² = ۲ طول وتر را √۲ حساب می‌کند — بر چه اساسی؟', a: 2, why: 'قضیهٔ فیثاغورس: در مثلث قائم‌الزاویه مربع وتر برابر مجموع مربعات دو ضلع قائمه است.' },
            { q: 'گام ۳ با پرگار طول وتر را روی محور منتقل می‌کند — چرا؟', a: 3, why: 'نتیجهٔ گام قبل: چون وتر دقیقاً طول √۲ دارد، انتقال آن جایگاه √۲ روی محور حقیقی را نشان می‌دهد.' },
        ],
        'g9p15': [
            { q: 'گام ۱ مربع بزرگی به ضلع (a + b) رسم می‌کند — این گام چیست؟', a: 1, why: 'مفهوم هندسی مساحت: (a+b)² مساحت مربعی به ضلع a+b است.' },
            { q: 'گام ۲ مربع را به ۴ قطعه (a²، ab، ab، b²) تقسیم می‌کند — بر چه اساسی؟', a: 3, why: 'نتیجهٔ تقسیم ضلع به دو پارهٔ a و b: دو مستطیل ab و دو مربع a² و b² پدید می‌آیند.' },
            { q: 'گام ۳ نتیجه می‌گیرد (a+b)² = a² + ۲ab + b² — چرا؟', a: 2, why: 'قاعدهٔ جمع مساحت‌ها: مساحت کل برابر مجموع مساحت‌های قطعه‌های غیرهم‌پوشان است.' },
        ],
    };

    /* ─── ۱) بازی چیدمان مراحل با Drag & Drop ─── */
    function mountOrderGame(host, entry, onWin) {
        host.innerHTML = '';
        const steps = entry.steps || [];
        if (steps.length < 3) return;

        /* بُر خوردن (تضمین می‌شود ترتیب اولیه با درست فرق دارد) */
        let order;
        do {
            order = steps.map((_, i) => i);
            for (let i = order.length - 1; i > 0; i--) {
                const j = (Math.random() * (i + 1)) | 0;
                [order[i], order[j]] = [order[j], order[i]];
            }
        } while (order.every((v, i) => v === i));

        const wrap = document.createElement('div');
        wrap.className = 'px-order';
        wrap.innerHTML = `
            <div class="px-order__head">🧩 چیدمان مراحل اثبات — کارت‌ها را بکش و ترتیب درست را بساز</div>
            <div class="px-order__slots"></div>
            <div class="px-order__actions">
                <button type="button" class="ml-btn px-order__check">بررسی چیدمان</button>
                <span class="px-order__result"></span>
            </div>`;
        host.appendChild(wrap);

        const slots = wrap.querySelector('.px-order__slots');
        let dragEl = null, dragFrom = -1;

        function chipHtml(idx) {
            const s = steps[idx];
            return `<span class="px-order__num">${fa(idx + 1)}</span><span class="px-order__txt">${esc(s.h || '')}</span>`;
        }
        function renderSlots() {
            slots.innerHTML = '';
            order.forEach((idx, pos) => {
                const chip = document.createElement('div');
                chip.className = 'px-order__chip';
                chip.draggable = false;
                chip.dataset.pos = String(pos);
                chip.innerHTML = chipHtml(idx);
                /* درگ با Pointer Events (RTL-safe، دسکتاپ + لمسی) */
                chip.addEventListener('pointerdown', (e) => {
                    dragEl = chip; dragFrom = pos;
                    chip.setPointerCapture(e.pointerId);
                    chip.classList.add('px-order__chip--drag');
                    e.preventDefault();
                });
                chip.addEventListener('pointermove', (e) => {
                    if (!dragEl || dragEl !== chip) return;
                    const after = Array.from(slots.children).find((c) => {
                        if (c === chip) return false;
                        const r = c.getBoundingClientRect();
                        return e.clientY < r.top + r.height / 2;
                    });
                    const to = after ? Array.from(slots.children).indexOf(after) : order.length;
                    const moved = order.splice(dragFrom, 1)[0];
                    const to2 = Math.max(0, Math.min(order.length, to > dragFrom ? to - 1 : to));
                    order.splice(to2, 0, moved);
                    dragFrom = to2;
                    chip.classList.add('px-order__chip--anim');
                    renderSlots();
                    const again = slots.children[dragFrom];
                    if (again) {
                        again.classList.add('px-order__chip--drag');
                        dragEl = again;
                        try { again.setPointerCapture(e.pointerId); } catch (_) { }
                    }
                });
                const endDrag = () => {
                    if (dragEl) dragEl.classList.remove('px-order__chip--drag');
                    dragEl = null;
                    slots.querySelectorAll('.px-order__chip').forEach((c) => c.classList.remove('px-order__chip--anim'));
                };
                chip.addEventListener('pointerup', endDrag);
                chip.addEventListener('pointercancel', endDrag);
                slots.appendChild(chip);
            });
        }
        renderSlots();

        wrap.querySelector('.px-order__check').addEventListener('click', () => {
            const chips = slots.querySelectorAll('.px-order__chip');
            let okCount = 0;
            order.forEach((idx, pos) => {
                const right = idx === pos;
                chips[pos].classList.toggle('px-order__chip--ok', right);
                chips[pos].classList.toggle('px-order__chip--no', !right);
                if (right) okCount++;
            });
            const res = wrap.querySelector('.px-order__result');
            if (okCount === order.length) {
                res.textContent = '🎉 چیدمان کاملاً درست بود! تو این اثبات را «ساختی»';
                res.className = 'px-order__result px-order__result--ok';
                if (window.SoundFX) try { SoundFX.correct(); SoundFX.win(); } catch (_) { }
                if (window.fx && window.fx.confetti) try { window.fx.confetti(1200); } catch (_) { }
                if (typeof onWin === 'function') onWin(true);
            } else {
                res.textContent = `${fa(okCount)} از ${fa(order.length)} جا درست است — کارت‌های ✖ را جابه‌جا کن`;
                res.className = 'px-order__result px-order__result--no';
                if (window.SoundFX) try { SoundFX.wrong(); } catch (_) { }
            }
        });
    }

    /* ─── ۲) انتخاب دلیل هر گام (Reason Selection) ─── */
    function mountWhyGame(host, entry) {
        const why = WHY[entry.id];
        host.innerHTML = '';
        if (!why || !why.length) return;
        const wrap = document.createElement('div');
        wrap.className = 'px-why';
        wrap.innerHTML = '<div class="px-why__head">❓ «چرا؟» هر گام — دلیل گام‌ها را خودت انتخاب کن</div>';
        host.appendChild(wrap);

        let solved = 0;
        why.forEach((w, i) => {
            const step = (entry.steps || [])[i] || {};
            const box = document.createElement('div');
            box.className = 'px-why__item';
            /* گزینه‌ها: دلیل درست + بقیهٔ REASONS بُر‌خورده */
            const opts = REASONS.map((r, ri) => ({ r, ri }));
            for (let k = opts.length - 1; k > 0; k--) {
                const j = (Math.random() * (k + 1)) | 0;
                [opts[k], opts[j]] = [opts[j], opts[k]];
            }
            box.innerHTML = `
                <div class="px-why__q">گام ${fa(i + 1)} «${esc(step.h || '')}»: ${esc(w.q)}</div>
                <div class="px-why__opts">
                    ${opts.map((o) => `<button type="button" class="px-why__opt" data-ri="${o.ri}">${esc(o.r)}</button>`).join('')}
                </div>
                <div class="px-why__why" hidden></div>`;
            wrap.appendChild(box);
            const whyEl = box.querySelector('.px-why__why');
            box.querySelectorAll('.px-why__opt').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const ok = Number(btn.dataset.ri) === w.a;
                    box.querySelectorAll('.px-why__opt').forEach((b) => { b.disabled = true; });
                    btn.classList.add(ok ? 'px-why__opt--ok' : 'px-why__opt--no');
                    if (!ok) {
                        const right = box.querySelector(`.px-why__opt[data-ri="${w.a}"]`);
                        if (right) right.classList.add('px-why__opt--ok');
                    } else {
                        solved++;
                        if (solved === why.length) {
                            if (window.SoundFX) try { SoundFX.win(); } catch (_) { }
                        }
                    }
                    whyEl.hidden = false;
                    whyEl.className = `px-why__why ${ok ? 'px-why__why--ok' : 'px-why__why--no'}`;
                    whyEl.textContent = (ok ? '✅ درست! ' : '💡 ') + w.why;
                    if (window.SoundFX) try { ok ? SoundFX.correct() : SoundFX.wrong(); } catch (_) { }
                });
            });
        });
    }

    /* ─── ردیف دکمه‌ها + میزبان بازی‌ها — از mathlab.js صدا زده می‌شود ─── */
    function mountRow(container, entry, opts) {
        opts = opts || {};
        const steps = entry.steps || [];
        const hasWhy = !!(WHY[entry.id] && WHY[entry.id].length);
        if (steps.length < 3 && !hasWhy) return;

        const row = document.createElement('div');
        row.className = 'px-row';
        const host = document.createElement('div');
        host.className = 'px-host';
        host.hidden = true;

        if (steps.length >= 3) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'ml-btn ml-btn--ghost px-row__btn';
            b.innerHTML = '🧩 چیدمان مراحل (کشیدنی)';
            b.addEventListener('click', () => {
                const open = !host.hidden && host.dataset.mode === 'order';
                host.hidden = open;
                host.dataset.mode = 'order';
                if (!open) mountOrderGame(host, entry, opts.onWin);
                b.classList.toggle('is-on', !open);
                row.querySelectorAll('.px-row__btn').forEach((x) => { if (x !== b) x.classList.remove('is-on'); });
            });
            row.appendChild(b);
        }
        if (hasWhy) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'ml-btn ml-btn--ghost px-row__btn';
            b.innerHTML = '❓ دلیل هر گام';
            b.addEventListener('click', () => {
                const open = !host.hidden && host.dataset.mode === 'why';
                host.hidden = open;
                host.dataset.mode = 'why';
                if (!open) mountWhyGame(host, entry);
                b.classList.toggle('is-on', !open);
                row.querySelectorAll('.px-row__btn').forEach((x) => { if (x !== b) x.classList.remove('is-on'); });
            });
            row.appendChild(b);
        }
        container.appendChild(row);
        container.appendChild(host);
    }

    window.ProofsInteract = { mountRow, WHY, mountOrderGame, mountWhyGame };
})();
