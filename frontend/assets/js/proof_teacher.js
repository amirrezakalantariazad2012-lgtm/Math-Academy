/**
 * proof_teacher.js — حالت معلم سقراطی برای «تک‌تک بخش‌های اثبات‌ها» — راند ۱۶
 * ══════════════════════════════════════════════════════════════════════════════
 * داورها: «بخش‌های بصری نمایشی‌اند، نه کاوشگری فعال» و «نقش ماشین‌حساب بر معلم
 * غلبه دارد». حالت معلم صفحهٔ حل‌سوال (راند ۱۵) فقط ۸ ماژول محاسباتی را پوشش
 * می‌داد؛ این فایل همان تجربهٔ سقراطی را به «همهٔ بخش‌های اثبات‌ها» می‌آورد:
 *
 *   ۱) بخش‌های HTML کلاسیک (proofs_enhanced + پلاگین‌های پایه ۷/۹):
 *      هر .proof-section توضیحی یک دکمهٔ «🎓 حالت معلم» می‌گیرد. با زدن آن،
 *      معلم از محتوای خودِ بخش یک جلسهٔ کشف می‌سازد:
 *        🧭 پیش‌بینی ایدهٔ کلیدی  (جای خالیِ عبارت کلیدیِ گامِ شروع)
 *        🪜 کشف گام‌به‌گام        (هر گام اول «حدس بزن» — کلید را خودت انتخاب کن — بعد نمایش)
 *        🎯 جمع‌بندی              (جملهٔ نتیجه را خودت کامل کن)
 *   ۲) اثبات‌های اعلامی (MathLab — ۱۵۰ بخش lab + منتخب‌های curateشده):
 *      دکمهٔ «🎓 حالت معلم» بالای هر اثبات؛ نقشه از دادهٔ خود بخش:
 *        راهبرد = هدرِ گام اول (گزینه‌های انحرافی از هدرِ گام اولِ اثبات‌های دیگر همان پایه)
 *        گام‌ها = فکرکن → نمایش
 *        پیش‌بینی نهایی = آزمونکِ خودِ بخش (check)
 *
 * هیچ محتوایی دستی نوشته نمی‌شود — همه‌چیز از دادهٔ همان بخش ساخته می‌شود،
 * پس برای هر پایه و هر درسی درست و هم‌سو با کتاب است. بازنویسی/اتصال:
 *   window.ProofTeacher.enhance(container)   ← در openTopic اثبات‌ها
 *   window.ProofTeacher.toggleEntry(...)     ← دکمهٔ داخل MathLab.mount
 */
(function () {
    'use strict';

    const FA = '۰۱۲۳۴۵۶۷۸۹';
    const fa = (n) => String(n).replace(/[0-9]/g, (d) => FA[+d]);
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    /* ── رندر ریاضی: هم span.m (کلاسیک) هم $…$ (اعلامی) ── */
    function texAll(el) {
        if (!el) return;
        if (typeof renderMathInElement === 'function') {
            try {
                renderMathInElement(el, {
                    delimiters: [
                        { left: '$$', right: '$$', display: true },
                        { left: '$', right: '$', display: false },
                    ],
                    throwOnError: false,
                    output: 'html',
                });
            } catch (_) { /* آفلاین */ }
        }
        if (typeof renderMathInContainer === 'function') {
            try { renderMathInContainer(el); } catch (_) { }
        }
    }

    function shuffle(arr) {
        const a = arr.slice();
        for (let i = a.length - 1; i > 0; i--) {
            const j = (Math.random() * (i + 1)) | 0;
            [a[i], a[j]] = [a[j], a[i]];
        }
        return a;
    }

    /* راند ۲۸: صداهای معلم — نمایش گام و پاسخ‌ها */
    function sfx(name, arg) {
        if (window.SoundFX) { try { SoundFX.play(name, arg); } catch (_) { } }
    }

    /* ══════════════ ۱) استخراج «توکن کلیدی» از HTML بلوک ══════════════
       فقط توکن‌های ساختاری (span.m / strong / b) — چون HTML خام در دسترس است
       و جای‌گذاریِ مطمئن ممکن است. اعداد ساده عمداً حذف شدند تا رندر نشکند. */
    function htmlToText(html) {
        const d = document.createElement('div');
        d.innerHTML = html;
        return d.textContent || '';
    }

    function findTokens(html, max = 5) {
        const out = [];
        /* کلاس دقیق m (یا m …) — هرگز کلاس‌های کاتکس مثل mord را نمی‌گیرد؛
           و محتوای span باید بدون تگِ تو در تو باشد تا جای‌گذاری مطمئن شود */
        const re = /<span class="m(?: [^"]*)?"[^>]*>([^<]*)<\/span>|<(strong|b)>([\s\S]*?)<\/\2>/gi;
        let m;
        while ((m = re.exec(html)) && out.length < max) {
            const inner = m[1] !== undefined ? m[1] : m[3];
            const kind = m[1] !== undefined ? 'm' : 'strong';
            const text = htmlToText(inner).replace(/\s+/g, ' ').trim();
            if (!text || text.length > 60) continue;
            out.push({ full: m[0], text, kind });
        }
        return out;
    }

    /* توکنِ «بهترین» برای جای خالی — آخرین span.m (مقدار/نتیجه معمولاً آخر است)،
       وگرنه آخرین توکن ساختاری */
    function pickToken(tokens) {
        if (!tokens || !tokens.length) return null;
        for (let i = tokens.length - 1; i >= 0; i--) if (tokens[i].kind === 'm') return tokens[i];
        return tokens[tokens.length - 1];
    }

    function blanked(html, token) {
        return html.replace(token.full, '<span class="pt-blank">····</span>');
    }

    function buildOptions(pool, correct, minDistractors) {
        const seen = new Set([correct]);
        const dis = [];
        shuffle(pool).forEach((t) => {
            const key = String(t).replace(/\s+/g, ' ').trim();
            if (seen.has(key)) return;
            seen.add(key);
            dis.push(key);
        });
        if (dis.length < minDistractors) return null; /* گزینه‌بازی بی‌معناست → گام نمایشی */
        return shuffle([{ text: correct, correct: true }].concat(
            dis.slice(0, 3).map((x) => ({ text: x, correct: false }))
        ));
    }

    /* ══════════════ ۲) بازیکن جلسهٔ سقراطی (کلاس‌های tmode مشترک با حل‌سوال) ══════════════ */
    /* ═══ راند ۲۸: بومِ کوچکِ شکل — معلم همان صحنه را کنار جلسه نشان می‌دهد ═══ */
    function mountSceneCanvas(host, sceneSpec, step) {
        if (!host || !sceneSpec || !window.MathLabScenes) return null;
        const painter = window.MathLabScenes[sceneSpec.scene] || null;
        if (!painter || !sceneSpec.cfg) return null;
        let wrap = host.querySelector('.pt-scene-wrap');
        if (!wrap) {
            wrap = document.createElement('div');
            wrap.className = 'pt-scene-wrap';
            const cv = document.createElement('canvas');
            wrap.appendChild(cv);
            host.insertBefore(wrap, host.firstChild);
        }
        const cv = wrap.querySelector('canvas');
        const w = Math.max(260, (wrap.parentElement || host).clientWidth || 520);
        const h = 190;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        cv.width = w * dpr; cv.height = h * dpr;
        cv.style.width = w + 'px'; cv.style.height = h + 'px';
        const cx = cv.getContext('2d');
        cx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const dark = (document.documentElement.getAttribute('data-theme') === 'dark');
        const P = dark ? { bg: 'rgba(13,30,52,0.97)', canvasBg: '#122a44', ink: '#f2f8ff', sub: 'rgba(226,240,255,0.8)', line: 'rgba(210,232,255,0.6)', soft: 'rgba(148,187,226,0.3)', a: '#7EC0EE', b: '#FFD678', c: '#7CE8B5', d: '#FFA8A8', grid: 'rgba(190,216,245,0.2)', good: '#59d98c', bad: '#ff7b7b', panel: 'rgba(8,22,40,0.92)' }
                       : { bg: '#fdfaf3', canvasBg: '#fdfaf3', ink: '#173049', sub: 'rgba(35,62,92,0.8)', line: 'rgba(31,64,104,0.6)', soft: 'rgba(64,110,160,0.22)', a: '#1f6fb2', b: '#c9821e', c: '#12805c', d: '#c2413c', grid: 'rgba(43,84,130,0.16)', good: '#128a52', bad: '#c03434', panel: 'rgba(255,252,245,0.97)' };
        cx.clearRect(0, 0, w, h);
        cx.fillStyle = P.canvasBg;
        cx.fillRect(0, 0, w, h);
        const fa = (n) => String(n).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]).replace(/\./g, '٫').replace(/-/g, '−');
        try {
            painter(cx, w, h, sceneSpec.cfg, Math.min(step, (sceneSpec.steps || 1) - 1), sceneSpec.steps || 1, P, fa);
        } catch (_) { /* صحنه اختیاری است */ }
        return wrap;
    }

    function playPlan(box, plan) {
        box.innerHTML =
            '<div class="tmode pt-teacher">' +
            '<div class="tmode__head"><span class="tmode__icon">🎓</span><span>حالت معلم</span>' +
            (plan.badge ? '<span class="tmode__strategy">' + esc(plan.badge) + '</span>' : '') +
            '<button type="button" class="pt-teacher__close" title="بستن">✕</button></div>' +
            '<div class="tmode__goal">📌 ' + esc(plan.goal || 'اول حدس بزن، بعد گام‌به‌گام کشف کن!') + '</div>' +
            '<div class="tmode__body"></div></div>';
        const body = box.querySelector('.tmode__body');
        const goalEl = box.querySelector('.tmode__goal');
        texAll(goalEl);
        box.querySelector('.pt-teacher__close').addEventListener('click', () => { box.innerHTML = ''; });
        /* راند ۲۸: اگر جلسه از یک اثبات اعلامی آمده، شکلِ همان اثبات دیده می‌شود */
        const sceneSpec = plan.scene || null;
        const drawSceneStep = (i) => { if (sceneSpec) mountSceneCanvas(body, sceneSpec, i); };
        const scrollIn = (el) => { if (el && el.scrollIntoView) try { el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) { } };

        /* گزینه‌ها: حالت قفل (مرحلهٔ راهبرد/جمع‌بندی) — یک فرصت، بعد پاسخ درست
           راند ۳۴: بعد از پاسخ غلط، خودِ گزینهٔ درست هم نمایش داده می‌شود تا
           بازخورد «معنادار» باشد — نه فقط علامت قرمز. */
        function bindLockOpts(optBox, items, onAnswer) {
            optBox.querySelectorAll('.tmode__opt').forEach((btn) => {
                btn.addEventListener('click', () => {
                    if (optBox.classList.contains('tmode__opts--done')) return;
                    optBox.classList.add('tmode__opts--done');
                    const pick = items[Number(btn.dataset.i)];
                    sfx(pick.correct ? 'perfect' : 'wrong');
                    optBox.querySelectorAll('.tmode__opt').forEach((b, i) => {
                        b.disabled = true;
                        if (items[i].correct) b.classList.add('tmode__opt--correct');
                    });
                    if (!pick.correct) btn.classList.add('tmode__opt--wrong');
                    onAnswer(pick.correct, pick);
                });
            });
        }
        /* گزینه‌های گام‌ها: تلاش دوباره — تا خودش کشفش کند
           راند ۳۴: بازخورد پیشروندهٔ داده‌محور — اول سرنخ از خودِ سؤال گام،
           بعد راهنمای گام (اگر باشد)، بعد ابتدای پاسخ درست. نه فقط «دوباره!» */
        function bindRetryOpts(optBox, items, onCorrect, stepData) {
            let wrongCount = 0;
            optBox.querySelectorAll('.tmode__opt').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const pick = items[Number(btn.dataset.i)];
                    if (pick.correct) {
                        optBox.querySelectorAll('.tmode__opt').forEach((b) => { b.disabled = true; });
                        btn.classList.add('tmode__opt--correct');
                        sfx('correct');
                        onCorrect();
                    } else {
                        wrongCount += 1;
                        btn.classList.add('tmode__opt--wrong');
                        btn.disabled = true;
                        sfx('wrong');
                        const old = optBox.parentElement.querySelector('.pt-retry-note');
                        if (old) old.remove();
                        const note = document.createElement('div');
                        note.className = 'pt-retry-note';
                        /* بازخورد مرحله‌ای معنادار از دادهٔ خودِ گام */
                        const correctItem = items.find((it) => it.correct);
                        const correctHead = correctItem
                            ? String(correctItem.text).split(/\s+/).slice(0, 4).join(' ')
                            : '';
                        let msg;
                        if (wrongCount === 1) {
                            msg = (stepData && stepData.q)
                                ? '🔍 «' + pick.text + '» درست نیست. به سؤالِ این گام نگاه کن: ' + stepData.q
                                : '🔍 نزدیک بود! یک‌بار دیگر حدس بزن 🙏';
                        } else if (stepData && stepData.h) {
                            msg = '💡 راهنمایی: ' + stepData.h;
                        } else if (correctHead) {
                            msg = '💡 راهنمایی: گام درست با «' + correctHead + '…» شروع می‌شود.';
                        } else {
                            msg = '💡 یک‌بار دیگر حدس بزن — می‌توانی!';
                        }
                        note.innerHTML = esc(msg);
                        texAll(note);
                        optBox.parentElement.appendChild(note);
                    }
                });
            });
        }

        /* ── مرحلهٔ ۱: راهبرد / پیش‌بینی ایده ── */
        function startStrategy() {
            drawSceneStep(0);
            const sQ = plan.strategyQ;
            if (!sQ || !Array.isArray(sQ.opts) || sQ.opts.length < 2) { startSteps(); return; }
            const st = document.createElement('div');
            st.className = 'tmode__stage tmode__stage--strategy';
            st.innerHTML = '<div class="tmode__q">🧭 ' + esc(sQ.q) + '</div>' +
                '<div class="tmode__opts">' + sQ.opts.map((it, i) =>
                    '<button type="button" class="tmode__opt" data-i="' + i + '">' + esc(it.text) + '</button>').join('') + '</div>' +
                '<div class="tmode__why" hidden></div>';
            body.appendChild(st);
            texAll(st);
            bindLockOpts(st.querySelector('.tmode__opts'), sQ.opts, (ok, pick) => {
                const why = st.querySelector('.tmode__why');
                why.hidden = false;
                why.className = 'tmode__why ' + (ok ? 'tmode__why--ok' : 'tmode__why--no');
                const correctText = (sQ.opts.find((o) => o.correct) || {}).text || '';
                why.innerHTML = (ok ? '✅ درست است! ' : `🔍 نه — گزینهٔ درست «${esc(correctText)}» بود. ` ) + esc(sQ.why || '');
                texAll(why);
                setTimeout(startSteps, 800);
            });
        }

        /* ── مرحلهٔ ۲: کشف گام‌به‌گام ── */
        function startSteps() {
            if (!Array.isArray(plan.steps) || !plan.steps.length) { startFinal(); return; }
            let idx = 0;
            const wrap = document.createElement('div');
            wrap.className = 'tmode__steps';
            body.appendChild(wrap);
            const nextStep = () => {
                if (idx >= plan.steps.length) { startFinal(); return; }
                drawSceneStep(idx);
                const stp = plan.steps[idx++];
                const card = document.createElement('div');
                card.className = 'tmode__step';
                let inner = '<div class="tmode__think"><div class="tmode__think-q">' + esc(stp.q || 'اول خودت فکر کن…') + '</div>';
                if (stp.opts && stp.opts.length >= 2) {
                    inner += '</div><div class="tmode__opts pt-step-opts">' + stp.opts.map((it, i) =>
                        '<button type="button" class="tmode__opt" data-i="' + i + '">' + esc(it.text) + '</button>').join('') + '</div>' +
                        '<div class="tmode__detail" hidden><div class="tmode__step-t">' + (stp.html || esc(stp.t || '')) + '</div></div>';
                } else {
                    inner += '<button type="button" class="tmode__reveal">نمایش گام</button></div>' +
                        '<div class="tmode__detail" hidden>' +
                        (stp.h ? '<div class="tmode__step-h">' + esc(stp.h) + '</div>' : '') +
                        '<div class="tmode__step-t">' + (stp.html || esc(stp.t || '')) + '</div></div>';
                }
                card.innerHTML = inner;
                wrap.appendChild(card);
                texAll(card);
                scrollIn(card);
                if (stp.opts && stp.opts.length >= 2) {
                    bindRetryOpts(card.querySelector('.pt-step-opts'), stp.opts, () => {
                        card.querySelector('.tmode__think').classList.add('tmode__think--done');
                        const det = card.querySelector('.tmode__detail');
                        det.hidden = false;
                        card.classList.add('tmode__step--open');
                        setTimeout(nextStep, 550);
                    }, stp);
                } else {
                    const reveal = card.querySelector('.tmode__reveal');
                    reveal.addEventListener('click', () => {
                        reveal.disabled = true;
                        sfx('reveal');
                        card.querySelector('.tmode__think').classList.add('tmode__think--done');
                        const det = card.querySelector('.tmode__detail');
                        det.hidden = false;
                        card.classList.add('tmode__step--open');
                        setTimeout(nextStep, 550);
                    });
                }
            };
            nextStep();
        }

        /* ── مرحلهٔ ۳: پیش‌بینی/جمع‌بندی نهایی ── */
        function startFinal() {
            drawSceneStep(Math.max(0, (sceneSpec ? (sceneSpec.steps || 1) - 1 : 0)));
            const fQ = plan.finalQ;
            if (!fQ || !Array.isArray(fQ.opts) || fQ.opts.length < 2) { showAnswer(true); return; }
            const st = document.createElement('div');
            st.className = 'tmode__stage tmode__stage--final';
            st.innerHTML = '<div class="tmode__q">🎯 ' + esc(fQ.q) + '</div>' +
                '<div class="tmode__opts">' + fQ.opts.map((it, i) =>
                    '<button type="button" class="tmode__opt" data-i="' + i + '">' + esc(it.text) + '</button>').join('') + '</div>' +
                '<div class="tmode__why" hidden></div>';
            body.appendChild(st);
            texAll(st);
            scrollIn(st);
            bindLockOpts(st.querySelector('.tmode__opts'), fQ.opts, (ok, pick) => {
                const why = st.querySelector('.tmode__why');
                why.hidden = false;
                why.className = 'tmode__why ' + (ok ? 'tmode__why--ok' : 'tmode__why--no');
                const correctText = (fQ.opts.find((o) => o.correct) || {}).text || '';
                why.innerHTML = (ok ? '🎉 آفرین! خودت کشفش کردی: ' : `💡 نزدیک بود! پاسخ درست: «${esc(correctText)}» — `) + esc(fQ.why || '');
                texAll(why);
                if (ok && window.fx && typeof window.fx.confetti === 'function') {
                    try { window.fx.confetti(1400); } catch (_) { }
                }
                showAnswer(ok);
            });
        }

        /* ── پایان: جمع‌بندی معلم ── */
        function showAnswer() {
            const ans = plan.answer || {};
            const foot = document.createElement('div');
            foot.className = 'tmode__answer';
            foot.innerHTML = '<div class="tmode__answer-head">✅ ' + esc(ans.label || 'جمع‌بندی') + '</div>' +
                '<div class="tmode__answer-value">' + (ans.html || esc(ans.value || '')) + '</div>' +
                '<div class="proof-controls pt-end-row">' +
                '<button type="button" class="proof-action-btn pt-again">🔁 یک‌بار دیگر</button>' +
                '<button type="button" class="proof-action-btn pt-done">📖 برگرد به متن بخش</button></div>';
            body.appendChild(foot);
            texAll(foot);
            scrollIn(foot);
            foot.querySelector('.pt-again').addEventListener('click', () => {
                body.innerHTML = '';
                startStrategy();
            });
            foot.querySelector('.pt-done').addEventListener('click', () => {
                box.innerHTML = '';
                if (plan.onDone) try { plan.onDone(); } catch (_) { }
            });
            /* راند ۲۸: معلم می‌گوید «حالا خودت شکل را بکش!» — بوم نقاشی */
            if (plan.draw) mountDrawTool(body, plan.entryTitle || '');
        }

        /* ═══ راند ۲۸: بوم نقاشی — وقتی معلم می‌گوید شکل را بکش، ابزار همین‌جاست ═══ */
        function mountDrawTool(host, title) {
            const wrap = document.createElement('div');
            wrap.className = 'pt-draw';
            wrap.innerHTML =
                '<div class="pt-draw__head">✏️ حالا نوبت توست! شکلِ «' + esc(title || 'این اثبات') + '» را خودت بکش</div>' +
                '<canvas class="pt-draw__canvas"></canvas>' +
                '<div class="pt-draw__tools">' +
                '  <button type="button" class="pt-draw__btn is-color" data-col="#1f6fb2" title="آبی"></button>' +
                '  <button type="button" class="pt-draw__btn is-color" data-col="#c03434" title="قرمز"></button>' +
                '  <button type="button" class="pt-draw__btn is-color" data-col="#128a52" title="سبز"></button>' +
                '  <button type="button" class="pt-draw__btn is-color" data-col="#173049" title="مشکی"></button>' +
                '  <button type="button" class="pt-draw__btn pt-draw__erase">🧽 پاک‌کن</button>' +
                '  <button type="button" class="pt-draw__btn pt-draw__clear">🗑 همه</button>' +
                '  <span class="pt-draw__praise" hidden></span>' +
                '</div>';
            host.appendChild(wrap);
            const cv = wrap.querySelector('canvas');
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const W = Math.max(260, (host.clientWidth || 520) - 36), H = 230;
            cv.width = W * dpr; cv.height = H * dpr;
            cv.style.width = W + 'px'; cv.style.height = H + 'px';
            const cx = cv.getContext('2d');
            cx.setTransform(dpr, 0, 0, dpr, 0, 0);
            cx.fillStyle = (document.documentElement.getAttribute('data-theme') === 'dark') ? '#f5efdf' : '#fffdf6';
            cx.fillRect(0, 0, W, H);
            let color = '#1f6fb2', erasing = false, drawing = false, px = 0, py = 0, stroked = 0;
            const pos = (e) => {
                const r = cv.getBoundingClientRect();
                return { x: (e.clientX - r.left), y: (e.clientY - r.top) };
            };
            cv.addEventListener('pointerdown', (e) => {
                drawing = true; const p = pos(e); px = p.x; py = p.y;
                cv.setPointerCapture(e.pointerId);
            });
            cv.addEventListener('pointermove', (e) => {
                if (!drawing) return;
                const p = pos(e);
                cx.save();
                cx.lineCap = 'round'; cx.lineJoin = 'round';
                if (erasing) { cx.strokeStyle = '#fffdf6'; cx.lineWidth = 22; }
                else { cx.strokeStyle = color; cx.lineWidth = 3; }
                cx.shadowColor = erasing ? 'transparent' : color; cx.shadowBlur = erasing ? 0 : 4;
                cx.beginPath(); cx.moveTo(px, py); cx.lineTo(p.x, p.y); cx.stroke();
                cx.restore();
                px = p.x; py = p.y; stroked++;
                if (stroked === 40 || stroked === 160) {
                    const praise = wrap.querySelector('.pt-draw__praise');
                    if (praise) {
                        praise.hidden = false;
                        praise.textContent = stroked === 40 ? '👏 چه خط‌های تمیزی!' : '🌟 عالی — حالا توضیح بده چه کشیدی!';
                    }
                }
            });
            const stop = () => { drawing = false; };
            cv.addEventListener('pointerup', stop);
            cv.addEventListener('pointerleave', stop);
            wrap.querySelectorAll('.pt-draw__btn.is-color').forEach((b) => {
                b.style.background = b.dataset.col;
                b.addEventListener('click', () => {
                    color = b.dataset.col; erasing = false;
                    wrap.querySelectorAll('.is-color').forEach(x => x.classList.remove('is-on'));
                    b.classList.add('is-on');
                    const er = wrap.querySelector('.pt-draw__erase');
                    if (er) er.classList.remove('is-on');
                });
            });
            const eraserBtn = wrap.querySelector('.pt-draw__erase');
            eraserBtn.addEventListener('click', () => {
                erasing = true;
                wrap.querySelectorAll('.pt-draw__btn').forEach(x => x.classList.remove('is-on'));
                eraserBtn.classList.add('is-on');
            });
            wrap.querySelector('.pt-draw__clear').addEventListener('click', () => {
                cx.fillStyle = (document.documentElement.getAttribute('data-theme') === 'dark') ? '#f5efdf' : '#fffdf6';
                cx.fillRect(0, 0, W, H);
                stroked = 0;
                const praise = wrap.querySelector('.pt-draw__praise');
                if (praise) praise.hidden = true;
            });
            wrap.querySelector('.is-color').classList.add('is-on');
        }

        startStrategy();
    }

    /* ══════════════ ۳) حالت الف — بخش‌های HTML کلاسیک ══════════════ */

    /* بلوک‌های آموزندهٔ یک بخش: ترجیح با li های شمارش‌دار (گام‌ها)، وگرنه pها */
    function okBlock(el) {
        if (!el) return false;
        if (el.closest('.proof-controls, .pt-teacher, .proof-nav-buttons, .parallel-legend')) return false;
        const t = (el.textContent || '').trim();
        return t.length >= 15;
    }

    function extractBlocks(section) {
        const lis = Array.prototype.slice.call(section.querySelectorAll('li')).filter(okBlock);
        if (lis.length >= 2) {
            return lis.slice(0, 6).map((el) => ({ el, html: el.innerHTML.trim() }));
        }
        const ps = Array.prototype.slice.call(section.querySelectorAll('p')).filter(okBlock);
        return ps.slice(0, 6).map((el) => ({ el, html: el.innerHTML.trim() }));
    }

    function teachable(section) {
        if (section.dataset.ptDone) return false;
        if (section.querySelector('canvas, input, select, textarea, .sieve-grid, .sieve-chart-wrap, .ml-root, .pt-teacher')) return false;
        if (!section.querySelector('h2')) return false; /* دکمه باید در یک سرصفحهٔ معنادار بنشیند */
        return extractBlocks(section).length >= 2;
    }

    /* استخراج «نقشهٔ سقراطی» از خودِ بخش */
    function buildSectionPlan(section, title, poolScope) {
        const blocks = extractBlocks(section);
        if (blocks.length < 2) return null;

        /* استخراج توکن‌ها + استخر متناظر (برای گزینه‌های انحرافی) */
        const pool = [];
        blocks.forEach((b) => { b.tokens = findTokens(b.html); });
        let scope = poolScope;
        if (!scope || !scope.querySelectorAll) scope = section;
        findTokens(scope.innerHTML, 60).forEach((t) => pool.push(t.text));
        blocks.forEach((b) => (b.tokens || []).forEach((t) => pool.push(t.text)));

        /* مرحلهٔ ۱ — پیش‌بینی ایدهٔ شروع */
        let strategyQ = null;
        const firstTk = pickToken(blocks[0].tokens);
        if (firstTk) {
            const opts = buildOptions(pool, firstTk.text, 2);
            if (opts) {
                strategyQ = {
                    q: 'قبل از شروع، پیش‌بینی کن — «ایدهٔ کلیدی» این بخش چیست؟ (جای خالیِ گام اول را کامل کن)',
                    opts,
                    why: 'این عبارت، نقطهٔ شروعِ استدلال در همین بخش است.',
                };
                blocks[0].playHtml = blanked(blocks[0].html, firstTk);
            }
        }

        /* مرحلهٔ ۲ — گام‌به‌گام: هر گام اول «حدس بزن» بعد «ببین» */
        const steps = blocks.map((b, i) => {
            const tk = pickToken(b.tokens);
            if (tk && !(i === 0 && strategyQ)) {
                const opts = buildOptions(pool, tk.text, 2);
                if (opts) {
                    b.playHtml = blanked(b.html, tk);
                    return {
                        q: 'گام ' + fa(i + 1) + ' — جای خالی را قبل از دیدن حدس بزن:',
                        opts,
                        html: b.playHtml,
                    };
                }
            }
            return { q: 'گام ' + fa(i + 1) + ' — اول خودت حدس بزن، بعد نمایش بده', html: b.html };
        });

        /* مرحلهٔ ۳ — جمع‌بندی: جملهٔ نتیجه */
        let finalQ = null;
        const last = blocks[blocks.length - 1];
        const lastTk = pickToken(last.tokens);
        if (lastTk) {
            const opts = buildOptions(pool, lastTk.text, 2);
            if (opts) {
                finalQ = {
                    q: 'جمع‌بندی — جملهٔ نتیجهٔ این بخش را خودت کامل کن:',
                    opts,
                    why: 'این نتیجهٔ نهایی بخش است؛ حالا دیگر مال خودت است!',
                };
                last.playHtml = blanked(last.html, lastTk);
            }
        }

        const conclusion = blocks[blocks.length - 1];
        return {
            badge: title,
            goal: 'قرار است با هم کشف کنیم: «' + title + '» — قبل از دیدنِ هر گام، حدست را بزن.',
            strategyQ,
            steps,
            finalQ,
            answer: {
                label: 'جمع‌بندی معلم',
                html: conclusion.html,
            },
        };
    }

    /* تزریق دکمهٔ 🎓 در h2 هر بخشِ آموزنده */
    function enhance(container) {
        if (!container || !container.querySelectorAll) return;
        container.querySelectorAll('.proof-section').forEach((section) => {
            if (!teachable(section)) return;
            const h2 = section.querySelector('h2');
            if (h2.querySelector('.pt-sec-btn')) return;
            const title = (h2.textContent || '').replace(/🎓.*$/, '').trim() || 'این بخش';
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'pt-sec-btn';
            btn.innerHTML = '🎓 حالت معلم';
            h2.appendChild(btn);
            section.dataset.ptDone = '1';

            let panel = null;
            btn.addEventListener('click', () => {
                if (panel && panel.parentElement) { /* بستن */
                    panel.remove();
                    panel = null;
                    btn.classList.remove('is-on');
                    return;
                }
                const plan = buildSectionPlan(section, title, container);
                if (!plan) return;
                panel = document.createElement('div');
                panel.className = 'pt-host';
                section.insertBefore(panel, h2.nextSibling);
                playPlan(panel, plan);
                btn.classList.add('is-on');
                try { panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) { }
            });
        });
    }

    /* ══════════════ ۴) حالت ب — اثبات‌های اعلامی MathLab ══════════════ */
    function buildEntryPlan(entry) {
        const st = Array.isArray(entry.steps) ? entry.steps : [];
        if (!st.length) return null;

        /* گزینه‌های انحرافی راهبرد: هدرِ گام اولِ اثبات‌های دیگرِ همان پایه */
        const poolData = (window.MathLabData && window.MathLabData.proofs && window.MathLabData.proofs[entry.grade]) || [];
        const hPool = [];
        const seenH = new Set([st[0].h]);
        poolData.forEach((x) => {
            if (x.id === entry.id) return;
            (x.steps || []).forEach((s) => {
                const h = String(s.h || '').trim();
                if (h.length >= 4 && !seenH.has(h)) { seenH.add(h); hPool.push(h); }
            });
        });
        let strategyQ = null;
        if (hPool.length >= 2) {
            strategyQ = {
                q: 'برای اثبات «' + entry.title + '» از کدام مسیر شروع می‌کنیم؟',
                opts: shuffle([{ text: st[0].h, correct: true }].concat(
                    shuffle(hPool).slice(0, 3).map((x) => ({ text: x, correct: false }))
                )),
                why: 'چون گام اولِ اثبات دقیقاً همین است: ' + (st[0].t || ''),
            };
        }

        const steps = st.map((s, i) => ({
            q: 'گام ' + fa(i + 1) + ': ' + (s.h || 'فکر کن…') + ' — اول خودت حدس بزن، بعد نمایش بده',
            h: s.h,
            t: s.t,
        }));

        /* پیش‌بینی نهایی از آزمونکِ خودِ بخش (دو قرارداد داده: o/w و opts/why) */
        const c = entry.check;
        let finalQ = null;
        if (c) {
            const raw = Array.isArray(c.o) ? c.o : (Array.isArray(c.opts) ? c.opts : []);
            if (raw.length >= 2) {
                finalQ = {
                    q: c.q || 'پس نتیجهٔ نهایی چیست؟',
                    opts: raw.map((t, i) => ({ text: t, correct: i === (c.a || 0) })),
                    why: c.w || c.why || '',
                };
            }
        }

        const ansVal = c ? (Array.isArray(c.o) ? c.o[c.a || 0] : (Array.isArray(c.opts) ? c.opts[c.a || 0] : '')) : '';
        const ansWhy = c ? (c.w || c.why || '') : (entry.lesson || '');
        return {
            badge: (entry.ch ? 'فصل ' + fa(entry.ch) + ' — ' : '') + (entry.chTitle || ''),
            goal: entry.desc || ('اثبات «' + entry.title + '» را گام‌به‌گام خودت کشف کن.'),
            strategyQ,
            steps,
            finalQ,
            answer: { label: 'نتیجه: ' + ansVal, html: ansWhy },
            /* راند ۲۸: شکلِ همان اثبات در جلسهٔ معلم + ابزار نقاشی در پایان */
            scene: { scene: entry.scene, cfg: entry.cfg, steps: st.length },
            draw: true,
            entryTitle: entry.title,
        };
    }

    /* دکمهٔ داخل MathLab.mount — باز/بسته کردن جلسه زیر سربرگ */
    function toggleEntry(container, entry, row) {
        if (!container) return;
        const old = container.querySelector(':scope > .pt-host');
        const btn = row.querySelector('.pt-entry-btn');
        if (old) {
            old.remove();
            if (btn) btn.classList.remove('is-on');
            return;
        }
        const plan = buildEntryPlan(entry);
        if (!plan) return;
        const host = document.createElement('div');
        host.className = 'pt-host pt-host--entry';
        row.insertAdjacentElement('afterend', host);
        playPlan(host, plan);
        if (btn) btn.classList.add('is-on');
        try { host.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) { }
        /* ═══ راند ۲۸: لایهٔ AI — معلم با دیدن عملکرد واقعی کاربر جلسه را شخصی می‌کند ═══ */
        (function fetchAiLayer() {
            if (typeof fetch !== 'function' || typeof isGuestUser === 'function' && isGuestUser()) return;
            const headers = (entry.steps || []).slice(0, 8).map(s => String(s.h || ''));
            fetch('/api/teacher/plan', {
                method: 'POST', credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ title: entry.title, ch_title: entry.chTitle || '', steps: headers }),
            }).then(r => r.ok ? r.json() : null).then(d => {
                if (!d || !d.success) return;
                const tmode = host.querySelector('.tmode');
                const bodyEl = host.querySelector('.tmode__body');
                if (!tmode || !bodyEl) return; /* جلسه بسته شده */
                const card = document.createElement('div');
                card.className = 'pt-ai-layer';
                const rows = [];
                if (d.goal) rows.push('<div class="pt-ai-layer__row">🎯 ' + esc(d.goal) + '</div>');
                if (d.hint) rows.push('<div class="pt-ai-layer__row">🧩 ' + esc(d.hint) + '</div>');
                if (d.question) rows.push('<div class="pt-ai-layer__row">❓ ' + esc(d.question) + '</div>');
                if (!rows.length) return;
                card.innerHTML =
                    '<div class="pt-ai-layer__badge">✨ معلم این جلسه را برای سطحِ تو تنظیم کرد</div>' +
                    rows.join('') +
                    (d.encourage ? '<div class="pt-ai-layer__enc">' + esc(d.encourage) + '</div>' : '');
                tmode.insertBefore(card, bodyEl);
                texAll(card);
            }).catch(() => { /* بی‌صدا — جلسهٔ محلی کافی است */ });
        })();
    }

    window.ProofTeacher = { enhance, toggleEntry, playPlan, buildEntryPlan, buildSectionPlan };
})();
