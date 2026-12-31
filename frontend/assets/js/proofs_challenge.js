/**
 * راند ۳۸ — چالش اثبات تعاملی (Interactive Proof Challenge)
 * ===========================================================
 * اثبات واقعاً تعاملی، مرحله‌به‌مرحله:
 *   ۱. گام فعلی نمایش داده می‌شود.
 *   ۲. دانش‌آموز از بین گزینه‌ها مرحلهٔ بعد را انتخاب می‌کند.
 *   ۳. گام غلط → تشخیص + hint (بدون لو دادن جواب).
 *   ۴. گام درست → دلیل درستی گام توضیح داده می‌شود.
 *   ۵. در پایان اثبات کامل با دلایل نمایش داده می‌شود.
 *
 * منبع داده: /api/solver/proofs/<grade> (گیت پایهٔ سمت سرور)
 * فالبک آفلاین: دادهٔ تعبیه‌شدهٔ همان پایه (OFFLINE_PROOFS) — بدون شبکه کار می‌کند.
 */
(function () {
    'use strict';

    if (window.ProofsChallenge) return;

    // ── فالبک آفلاین (زیرمجموعهٔ سبک از هر پایه) ──
    const OFFLINE_PROOFS = {
        7: [{
            id: 'g7-vertical-angles-offline', title: 'اثبات: زوایای مقابل رأس برابرند',
            given: 'دو خط AB و CD همدیگر را در نقطهٔ O قطع می‌کنند.',
            goal: 'نشان دهیم زاویهٔ AOC = زاویهٔ DOB',
            steps: [
                { statement: 'زاویهٔ AOC و زاویهٔ AOD روی یک خط‌اند (CD خط راست است).', reason: 'دو زاویهٔ مجاور روی یک خط مکمل هم‌اند: مجموعشان ۱۸۰ درجه.', distractors: ['این دو زاویه متساوی‌اند.'] },
                { statement: 'پس زاویهٔ AOC = ۱۸۰ − زاویهٔ AOD', reason: 'از مکمل بودن روی خط راست.', distractors: ['پس زاویهٔ AOC = زاویهٔ AOD.'] },
                { statement: 'زاویهٔ DOB و زاویهٔ AOD هم روی خط AB مکمل‌اند.', reason: 'AB خط راست است.', distractors: ['این دو زاویه ربطی به هم ندارند.'] },
                { statement: 'پس زاویهٔ DOB = ۱۸۰ − زاویهٔ AOD', reason: 'باز از مکمل بودن.', distractors: ['پس زاویهٔ DOB = زاویهٔ AOD.'] },
                { statement: 'بنابراین زاویهٔ AOC = زاویهٔ DOB ✔', reason: 'اصل تراگذری: هر دو برابر ۱۸۰ − زاویهٔ AOD.', distractors: ['نتیجه‌گیری ممکن نیست.'] },
            ],
        }],
        8: [{
            id: 'g8-pyth-offline', title: 'اثبات قضیهٔ فیثاغورس (روش مربع بزرگ)',
            given: 'مثلث قائم‌الزاویه با ساق‌های a و b و وتر c؛ چهار نسخه در مربع به ضلع a+b.',
            goal: 'نشان دهیم a² + b² = c²',
            steps: [
                { statement: 'چهار مثلث قائم‌الزاویهٔ برابر را در مربع به ضلع a+b می‌چینیم.', reason: 'هم‌نهشتی ض‌ض‌ض — مساحت‌ها برابر.', distractors: ['چهار مثلث مختلف با اندازه‌های متفاوت.'] },
                { statement: 'مساحت مربع بزرگ = (a+b)²', reason: 'مساحت مربع = ضلع².', distractors: ['مساحت = a+b.'] },
                { statement: 'مربع بزرگ = چهار مثلث + مربع مرکزی به ضلع c', reason: 'حفرهٔ مرکزی مربعِ c است.', distractors: ['حفرهٔ مرکزی مستطیل است.'] },
                { statement: 'پس (a+b)² = ۴×(½ab) + c²', reason: 'جمع مساحت‌ها.', distractors: ['پس (a+b)² = ab + c².'] },
                { statement: 'a² + 2ab + b² = 2ab + c² → حذف 2ab: a² + b² = c² ✔', reason: 'اتحاد مربع + قانون تعادل.', distractors: ['با حذف ab: a + b = c.'] },
            ],
        }],
        9: [{
            id: 'g9-thales-offline', title: 'اثبات قضیهٔ تالس',
            given: 'مثلث ABC؛ خطی موازی BC از D روی AB می‌گذرد و AC را در E قطع می‌کند.',
            goal: 'نشان دهیم AD/DB = AE/EC',
            steps: [
                { statement: 'چون DE ∥ BC، زاویهٔ ADE = زاویهٔ ABC و زاویهٔ AED = زاویهٔ ACB.', reason: 'حاده‌های خطوط موازی با خط واسطه.', distractors: ['چون DE ∥ BC، زوایا مکمل هم‌اند.'] },
                { statement: 'زاویهٔ A در هر دو مثلث مشترک است.', reason: 'رأس مشترک A.', distractors: ['زاویهٔ A برابر نیست.'] },
                { statement: 'مثلث ADE با ABC متشابه است (زا‌زا).', reason: 'سه زاویهٔ متناظر برابر.', distractors: ['هم‌نهشت‌اند (ض‌ض‌ض).'] },
                { statement: 'پس AD/AB = AE/AC', reason: 'اضلاع متناظر متناسب‌اند.', distractors: ['پس AD = AB.'] },
                { statement: 'با خواص نسبت‌ها: AD/DB = AE/EC ✔', reason: 'خصلت تقسیم نسبت‌ها.', distractors: ['از جمع نسبت‌ها می‌آید.'] },
            ],
        }],
    };

    let _cache = {}; // grade → proofs[]

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function fmtMath(s) {
        const raw = String(s == null ? '' : s);
        if (!raw) return '';
        if (window.QuizMath && typeof window.QuizMath.formatText === 'function') {
            try { return window.QuizMath.formatText(raw); } catch (_) { /* fallback */ }
        }
        return esc(raw);
    }

    async function fetchProofs(grade) {
        if (_cache[grade]) return _cache[grade];
        try {
            const res = await fetch(`/api/solver/proofs/${encodeURIComponent(grade)}`);
            const data = await res.json();
            if (data.ok && Array.isArray(data.proofs) && data.proofs.length) {
                _cache[grade] = data.proofs;
                return data.proofs;
            }
        } catch (_) { /* آفلاین → فالبک */ }
        _cache[grade] = (OFFLINE_PROOFS[grade] || []).map(p => ({
            id: p.id, title: p.title, given: p.given, goal: p.goal,
            difficulty: '—', topic: 'geometry', stepsCount: (p.steps || []).length,
            _offline: p,
        }));
        return _cache[grade];
    }

    function gradeOf() {
        try {
            const st = (typeof getUserAppState === 'function') ? (getUserAppState() || {}) : {};
            const g = String((st.learning && st.learning.grade) || (st.profile && st.profile.grade) || '');
            return ['7', '8', '9'].includes(g) ? g : '8';
        } catch (_) { return '8'; }
    }

    function mount(host) {
        if (!host) return;
        const grade = gradeOf();
        host.innerHTML = `
            <div class="pf-challenge">
                <div class="pf-challenge__head">
                    <h3>🎯 چالش اثبات تعاملی — پایهٔ ${esc(grade === '7' ? 'هفتم' : grade === '8' ? 'هشتم' : 'نهم')}</h3>
                    <p class="pf-challenge__sub">گام‌به‌گام: خودت مرحلهٔ بعد را انتخاب کن؛ اگر اشتباه بود راهنما می‌گیری و در پایان اثبات کامل را می‌بینی.</p>
                </div>
                <div class="pf-challenge__list"></div>
                <div class="pf-challenge__play"></div>
            </div>`;
        const list = host.querySelector('.pf-challenge__list');
        const play = host.querySelector('.pf-challenge__play');
        list.innerHTML = '<p class="pf-challenge__loading">در حال بارگذاری اثبات‌ها…</p>';
        fetchProofs(grade).then(proofs => {
            if (!proofs.length) {
                list.innerHTML = '<p class="pf-challenge__loading">برای این پایه فعلاً اثباتی ثبت نشده است.</p>';
                return;
            }
            const diffLabel = { hard: 'سخت', medium: 'متوسط', easy: 'ساده' };
            list.innerHTML = proofs.map(p => `
                <button type="button" class="pf-challenge__card" data-id="${esc(p.id)}">
                    <span class="pf-challenge__title">${fmtMath(p.title)}</span>
                    <span class="pf-challenge__meta">${esc(typeof faNum === 'function' ? faNum(p.stepsCount || '?') : String(p.stepsCount || '?'))} گام · ${esc(diffLabel[p.difficulty] || p.difficulty || '')}${p._offline ? ' · آفلاین' : ''}</span>
                </button>`).join('');
            list.querySelectorAll('.pf-challenge__card').forEach(card => {
                card.addEventListener('click', () => {
                    const proof = proofs.find(p => p.id === card.dataset.id);
                    if (proof) startPlay(play, grade, proof);
                });
            });
        });
    }

    async function startPlay(play, grade, proofMeta) {
        play.hidden = false;
        play.innerHTML = '<p class="pf-challenge__loading">در حال آماده‌سازی جلسهٔ اثبات…</p>';
        let state = null;
        let proof = proofMeta._offline || null;
        try {
            const res = await fetch('/api/solver/proof/start', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ grade, proof_id: proofMeta.id }),
            });
            const data = await res.json();
            if (data.ok) state = data;
        } catch (_) { /* آفلاین */ }
        if (!state) {
            if (!proof) {
                // دادهٔ آفلاین مستقیم
                proof = OFFLINE_PROOFS[grade]?.find(p => p.id === proofMeta.id || proofMeta.id.startsWith(p.id.split('-off')[0]));
            }
            if (proof) state = offlineStart(proof);
            else {
                play.innerHTML = '<p class="pf-challenge__loading">اثبات در دسترس نیست.</p>';
                return;
            }
        }
        render(play, grade, proofMeta, state);
    }

    function offlineStart(proof) {
        const steps = proof.steps || [];
        return {
            ok: true, proofId: proof.id, title: proof.title, given: proof.given,
            goal: proof.goal, totalSteps: steps.length, currentStep: 0,
            currentStatement: steps[0]?.statement || '', currentReason: '',
            choices: shuffleChoices(steps[1]), progress: 0, finished: false,
            _offlineProof: proof,
        };
    }

    function shuffleChoices(step) {
        if (!step) return [];
        const items = [{ text: step.statement, correct: true }];
        (step.distractors || []).slice(0, 3).forEach(d =>
            items.push({ text: d, correct: false }));
        for (let i = items.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [items[i], items[j]] = [items[j], items[i]];
        }
        return items;
    }

    function render(play, grade, proofMeta, state) {
        const pct = state.progress || 0;
        play.innerHTML = `
            <div class="pf-challenge__board">
                <h4>${fmtMath(state.title || proofMeta.title)}</h4>
                <p class="pf-challenge__given"><b>داده:</b> ${fmtMath(state.given || '')}</p>
                <p class="pf-challenge__goal"><b>خواسته:</b> ${fmtMath(state.goal || '')}</p>
                <div class="pf-challenge__bar"><span style="width:${pct}%"></span></div>
                <p class="pf-challenge__progress">گام ${typeof faNum === 'function' ? faNum(state.currentStep + 1) : (state.currentStep + 1)} از ${typeof faNum === 'function' ? faNum(state.totalSteps) : state.totalSteps}</p>
                <ol class="pf-challenge__done">
                    ${state.currentStep > 0 ? `<li>${fmtMath(state.currentStatement || '')}
                        ${state.currentReason ? `<span class="pf-challenge__why">— ${fmtMath(state.currentReason)}</span>` : ''}</li>` : ''}
                </ol>
                <div class="pf-challenge__choices">
                    <p class="pf-challenge__ask">حالا مرحلهٔ بعدی کدام است؟ انتخاب کن:</p>
                    <div class="pf-challenge__opts"></div>
                    <p class="pf-challenge__feedback" hidden></p>
                    <div class="pf-challenge__ai-actions">
                        <button type="button" class="aie-btn aie-btn--ghost pf-challenge__ai-why" hidden>🤔 چرا این گام؟ (هوش مصنوعی)</button>
                        <div class="pf-challenge__ai-out" hidden></div>
                    </div>
                </div>
                <button type="button" class="pf-challenge__close proof-action-btn">بستن چالش</button>
            </div>`;
        const optsBox = play.querySelector('.pf-challenge__opts');
        const fb = play.querySelector('.pf-challenge__feedback');
        const aiWhyBtn = play.querySelector('.pf-challenge__ai-why');
        const aiOut = play.querySelector('.pf-challenge__ai-out');
        if (aiWhyBtn) {
            aiWhyBtn.hidden = !(state.currentStep > 0); /* راند ۳۹: بعد از اولین گام درست در دسترس است */
            aiWhyBtn.addEventListener('click', async () => {
                if (!aiOut || !window.AIEverywhere) return;
                aiWhyBtn.disabled = true;
                await window.AIEverywhere.mountProofStep(aiOut, {
                    grade,
                    rule_title: state.title || proofMeta.title || '',
                    statement: state.currentStatement || '',
                    reason: state.currentReason || '',
                });
                aiWhyBtn.disabled = false;
            });
        }
        play.querySelector('.pf-challenge__close').addEventListener('click', () => {
            play.hidden = true; play.innerHTML = '';
        });
        (state.choices || []).forEach(choice => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'pf-challenge__opt';
            btn.innerHTML = fmtMath(choice.text);
            btn.addEventListener('click', () => pick(btn, choice, state));
            optsBox.appendChild(btn);
        });
        if (state._offlineProof) {
            // حالت آفلاین — اعتبارسنجی محلی
            play._offlineNext = (choice) => {
                const proof = state._offlineProof;
                const steps = proof.steps || [];
                const nextIdx = state.currentStep + 1;
                const target = steps[nextIdx];
                if (!target) return { correct: true, finished: true, reason: '', progress: 100, fullProof: { steps: steps.map((s, i) => ({ i: i + 1, statement: s.statement, reason: s.reason })) } };
                if (choice.text === target.statement) {
                    return {
                        correct: true, reason: target.reason, currentStatement: target.statement,
                        currentStep: nextIdx,
                        choices: nextIdx + 1 >= steps.length ? [] : shuffleChoices(steps[nextIdx + 1]),
                        progress: Math.round(((nextIdx + 1) / steps.length) * 100),
                        finished: nextIdx + 1 >= steps.length,
                    };
                }
                return { correct: false, hint: 'این گام در جای درست نیست — به دلیلِ گام قبلی و خواستهٔ اثبات فکر کن.', tryAgain: true };
            };
        }
        async function pick(btn, choice, st) {
            if (play.dataset.locked === '1') return;
            play.dataset.locked = '1';
            let out = null;
            if (st._offlineProof) {
                out = play._offlineNext(choice);
            } else {
                try {
                    const res = await fetch('/api/solver/proof/step', {
                        method: 'POST', headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            grade, proof_id: st.proofId,
                            step_index: st.currentStep + 1,
                            statement: choice.text,
                        }),
                    });
                    out = await res.json();
                } catch (_) {
                    out = { ok: false, error: 'ارتباط برقرار نشد — دوباره تلاش کن.' };
                }
            }
            play.dataset.locked = '';
            if (!out) return;
            if (out.correct === false) {
                btn.classList.add('pf-challenge__opt--wrong');
                fb.hidden = false;
                fb.className = 'pf-challenge__feedback pf-challenge__feedback--err';
                fb.innerHTML = `💡 ${fmtMath(out.hint || 'این گام درست نیست.')}`;
                /* راند ۴۰: راهنمای مرحله‌ای — moreHints از سرور (تا حالا دور ریخته می‌شد) */
                const more = Array.isArray(out.moreHints) ? out.moreHints : [];
                if (more.length) {
                    st._hintCursor = st._hintCursor || 0;
                    const moreBtn = document.createElement('button');
                    moreBtn.type = 'button';
                    moreBtn.className = 'ml-btn ml-btn--ghost pf-challenge__more-hint';
                    moreBtn.textContent = `🔍 راهنمای بیشتر (${more.length - st._hintCursor} باقی‌مانده)`;
                    moreBtn.addEventListener('click', () => {
                        if (st._hintCursor >= more.length) return;
                        const h = document.createElement('div');
                        h.className = 'pf-challenge__feedback';
                        h.innerHTML = `💡 ${fmtMath(more[st._hintCursor])}`;
                        fb.parentNode.insertBefore(h, fb.nextSibling);
                        st._hintCursor++;
                        if (st._hintCursor >= more.length) moreBtn.remove();
                        else moreBtn.textContent = `🔍 راهنمای بیشتر (${more.length - st._hintCursor} باقی‌مانده)`;
                    });
                    fb.parentNode.insertBefore(moreBtn, fb.nextSibling);
                }
                if (aiWhyBtn) { aiWhyBtn.hidden = false; }
                setTimeout(() => btn.classList.remove('pf-challenge__opt--wrong'), 900);
                return;
            }
            btn.classList.add('pf-challenge__opt--right');
            setTimeout(() => {
                const next = {
                    ...st,
                    currentStep: out.currentStep != null ? out.currentStep : st.currentStep + 1,
                    currentStatement: out.currentStatement || choice.text,
                    currentReason: out.reason || st.currentReason,
                    choices: out.choices || [],
                    progress: out.progress != null ? out.progress : st.progress,
                    finished: !!out.finished,
                    _offlineProof: st._offlineProof,
                };
                if (out.finished && out.fullProof) {
                    renderFull(play, st, out.fullProof);
                } else {
                    render(play, grade, proofMeta, next);
                }
            }, 650);
        }
    }

    function renderFull(play, st, full) {
        const proof = st._offlineProof;
        const steps = full.steps || (proof ? (proof.steps || []).map((s, i) => ({ i: i + 1, statement: s.statement, reason: s.reason })) : []);
        play.innerHTML = `
            <div class="pf-challenge__board pf-challenge__board--done">
                <h4>🎉 اثبات کامل شد!</h4>
                <p><b>${fmtMath(st.title || '')}</b></p>
                <ol class="pf-challenge__full">
                    ${steps.map(s => `
                        <li>
                            <div class="pf-challenge__full-step">${fmtMath(s.statement)}</div>
                            ${s.reason ? `<div class="pf-challenge__full-why">دلیل: ${fmtMath(s.reason)}</div>` : ''}
                        </li>`).join('')}
                </ol>
                <button type="button" class="pf-challenge__close proof-action-btn">بستن</button>
            </div>`;
        play.querySelector('.pf-challenge__close').addEventListener('click', () => {
            play.hidden = true; play.innerHTML = '';
        });
    }

    // ═══ اتصال خودکار به پنل اثبات‌ها ═══
    function tryMount() {
        const host = document.getElementById('proof-challenge-host');
        if (host && !host.dataset.mounted) {
            host.dataset.mounted = '1';
            mount(host);
        }
    }

    window.ProofsChallenge = { mount, tryMount, refresh: () => { _cache = {}; } };

    // تلاش اولیه + تلاش هنگام نمایش پنل اثبات‌ها
    document.addEventListener('DOMContentLoaded', () => {
        setTimeout(tryMount, 600);
        const target = document.body;
        if (window.MutationObserver) {
            new MutationObserver(() => tryMount()).observe(target, { childList: true, subtree: true });
        }
    });
})();
