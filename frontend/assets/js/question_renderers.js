/**
 * راند ۳۸ — سیستم رندر سؤال (Question Renderer Registry)
 * =========================================================
 * هر نوع سؤال رندرکنندهٔ خودش را دارد — هیچ سؤالی به‌صورت پیش‌فرض
 * Textarea نمایش داده نمی‌شود:
 *
 *   mcq        → MultipleChoiceRenderer  (چهارگزینه‌ای — الف/ب/ج/د)
 *   tf         → TrueFalseRenderer       (درست / غلط)
 *   fillblank  → FillBlankRenderer       (جای خالی متنی)
 *   numeric    → NumericRenderer         (عدد با تلورانس)
 *   ordering   → OrderingRenderer        (مرتب‌سازی گام‌ها)
 *   matching   → MatchingRenderer        (جورکردنی دوتایی)
 *   geometry   → GeometryRenderer        (شکل GeoFigure + گزینه)
 *   open       → OpenEndedRenderer       (فقط وقتی واقعاً مناسب است)
 *
 * استفاده: QuestionRenderers.render(kind, host, q, onAnswer)
 * هر رندرر: render(host, q, onAnswer) → UI می‌سازد و پاسخ را به onAnswer می‌دهد.
 */
(function () {
    'use strict';

    if (window.QuestionRenderers) return; // جلوگیری از بارگذاری دوباره

    function esc(s) {
        return String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function fmt(text) {
        return (window.QuizMath && QuizMath.formatText)
            ? QuizMath.formatText(text) : esc(text);
    }

    function tex(host) {
        if (window.renderMathInContainer) {
            try { window.renderMathInContainer(host); } catch (_) { /* noop */ }
        }
    }

    const LETTERS = ['الف', 'ب', 'ج', 'د', 'ه', 'و'];

    // ═══ MCQ ═══
    function renderMcq(host, q, onAnswer) {
        const opts = q.options || [];
        host.innerHTML = `
            <div class="qr-mcq">
                ${(opts || []).map((opt, i) => `
                    <button type="button" class="quiz-option qr-opt" data-i="${i}">
                        ${fmt(opt)}
                    </button>
                `).join('')}
            </div>`;
        host.querySelectorAll('.qr-opt').forEach(btn => {
            btn.addEventListener('click', () => {
                if (host.dataset.locked === '1') return;
                host.dataset.locked = '1';
                const i = Number(btn.dataset.i);
                host.querySelectorAll('.qr-opt').forEach((b, j) => {
                    b.disabled = true;
                    if (j === i) b.classList.add('qr-opt--picked');
                });
                onAnswer({ kind: 'mcq', index: i, text: String(opts[i] || '') });
            });
        });
        tex(host);
    }

    // ═══ True / False ═══
    function renderTf(host, q, onAnswer) {
        host.innerHTML = `
            <div class="qr-tf">
                <button type="button" class="qr-tf-btn qr-tf--true" data-v="درست">
                    <span class="qr-tf-ico">✔</span> درست
                </button>
                <button type="button" class="qr-tf-btn qr-tf--false" data-v="غلط">
                    <span class="qr-tf-ico">✖</span> غلط
                </button>
            </div>`;
        host.querySelectorAll('.qr-tf-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                if (host.dataset.locked === '1') return;
                host.dataset.locked = '1';
                const v = btn.dataset.v;
                btn.classList.add(v === 'درست' ? 'qr-tf--picked-true' : 'qr-tf--picked-false');
                host.querySelectorAll('.qr-tf-btn').forEach(b => { b.disabled = true; });
                onAnswer({ kind: 'tf', value: v });
            });
        });
    }

    // ═══ Numeric / FillBlank ═══
    function renderInput(host, q, onAnswer, kind) {
        host.innerHTML = `
            <div class="qr-input">
                <input type="text" class="qr-input-field" dir="ltr"
                       placeholder="${kind === 'numeric' ? 'عدد را وارد کن…' : 'پاسخ را بنویس…'}"
                       autocomplete="off" inputmode="${kind === 'numeric' ? 'decimal' : 'text'}">
                <button type="button" class="qr-input-submit proof-action-btn">ثبت پاسخ</button>
                <p class="qr-input-err" hidden></p>
            </div>`;
        const input = host.querySelector('.qr-input-field');
        const submit = host.querySelector('.qr-input-submit');
        const err = host.querySelector('.qr-input-err');
        const go = () => {
            const val = (input.value || '').trim();
            if (!val) {
                err.hidden = false;
                err.textContent = 'پاسخی وارد نکرده‌ای.';
                return;
            }
            if (host.dataset.locked === '1') return;
            host.dataset.locked = '1';
            submit.disabled = true; input.disabled = true; err.hidden = true;
            onAnswer({ kind, value: val });
        };
        submit.addEventListener('click', go);
        input.addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); go(); }
        });
        setTimeout(() => input.focus(), 50);
    }

    // ═══ Ordering ═══
    function renderOrdering(host, q, onAnswer) {
        let items;
        try {
            items = (typeof q.correct === 'string' && q.correct.trim().startsWith('['))
                ? JSON.parse(q.correct) : (q.correct || []);
        } catch (_) { items = []; }
        const arr = Array.isArray(items) ? items.map(String) : [];
        if (arr.length < 2) { renderOpen(host, q, onAnswer); return; }
        const shuffled = arr.slice().sort(() => Math.random() - 0.5);
        host.innerHTML = `
            <div class="qr-order">
                <p class="qr-order-hint">مراحل را به ترتیب درست بچین (با ▲▼):</p>
                <ol class="qr-order-list">
                    ${shuffled.map((s, i) => `
                        <li class="qr-order-item" data-i="${i}" data-raw="${esc(s)}">
                            <span class="qr-order-text">${fmt(s)}</span>
                            <span class="qr-order-ctrls">
                                <button type="button" class="qr-order-up" aria-label="بالا">▲</button>
                                <button type="button" class="qr-order-down" aria-label="پایین">▼</button>
                            </span>
                        </li>`).join('')}
                </ol>
                <button type="button" class="qr-order-submit proof-action-btn">ثبت ترتیب</button>
            </div>`;
        const list = host.querySelector('.qr-order-list');
        const move = (idx, dir) => {
            const j = idx + dir;
            if (j < 0 || j >= list.children.length) return;
            if (dir < 0) list.insertBefore(list.children[idx], list.children[j]);
            else list.insertBefore(list.children[j], list.children[idx]);
            syncBtns();
        };
        const syncBtns = () => {
            Array.from(list.children).forEach((li, i) => {
                li.querySelector('.qr-order-up').disabled = i === 0;
                li.querySelector('.qr-order-down').disabled = i === list.children.length - 1;
            });
        };
        list.addEventListener('click', e => {
            const li = e.target.closest('.qr-order-item');
            if (!li) return;
            if (e.target.closest('.qr-order-up')) move(Number(li.dataset.i), -1);
            else if (e.target.closest('.qr-order-down')) move(Number(li.dataset.i), +1);
            Array.from(list.children).forEach((el, i) => { el.dataset.i = String(i); });
        });
        host.querySelector('.qr-order-submit').addEventListener('click', () => {
            if (host.dataset.locked === '1') return;
            host.dataset.locked = '1';
            /* راند ۴۳ — رفع «پاسخ درستِ غلط»: قبلاً textContent بعد از رندر KaTeX
               خوانده می‌شد (متن به‌هم‌ریخته) و هیچ ترتیبی با q.correct برابر نمی‌شد.
               حالا متن خامِ آیتم‌ها (data-raw) ارسال می‌شود — دقیقاً همان مقادیر q.correct. */
            const order = Array.from(list.children).map(li => String(li.dataset.raw ?? li.textContent.trim()));
            onAnswer({ kind: 'ordering', value: order });
        });
        syncBtns(); tex(host);
    }

    // ═══ Matching ═══
    function renderMatching(host, q, onAnswer) {
        let pairs;
        try {
            pairs = (typeof q.correct === 'string' && q.correct.trim().startsWith('['))
                ? JSON.parse(q.correct) : (q.correct || []);
        } catch (_) { pairs = []; }
        if (!Array.isArray(pairs) || pairs.length < 2 || !Array.isArray(pairs[0])) {
            renderOpen(host, q, onAnswer); return;
        }
        const lefts = pairs.map((p, i) => ({ id: i, text: String(p[0]) }));
        const rights = pairs.map((p, i) => ({ id: i, text: String(p[1]) }))
            .sort(() => Math.random() - 0.5);
        const picked = {};
        host.innerHTML = `
            <div class="qr-match">
                <div class="qr-match-col">
                    <h4>ستون اول</h4>
                    ${lefts.map(l => `
                        <button type="button" class="qr-match-left" data-id="${l.id}">
                            ${fmt(l.text)} ${picked[l.id] != null ? '→ ' + esc(rights[picked[l.id]].text) : ''}
                        </button>`).join('')}
                </div>
                <div class="qr-match-col">
                    <h4>ستون دوم</h4>
                    ${rights.map(r => `
                        <button type="button" class="qr-match-right" data-id="${r.id}">
                            ${fmt(r.text)}
                        </button>`).join('')}
                </div>
                <button type="button" class="qr-match-submit proof-action-btn">ثبت جفت‌ها</button>
                <p class="qr-match-status"></p>
            </div>`;
        let selectedLeft = null;
        const status = host.querySelector('.qr-match-status');
        const redraw = () => {
            const usedRights = Object.values(picked);
            host.querySelectorAll('.qr-match-left').forEach(btn => {
                const id = Number(btn.dataset.id);
                const rid = picked[id];
                btn.classList.toggle('qr-match--paired', rid != null);
                btn.innerHTML = `${fmt(lefts[id].text)} ${rid != null ? '→ ' + esc(rights[rid].text) : ''}`;
            });
            host.querySelectorAll('.qr-match-right').forEach(btn => {
                /* راند ۴۳: آیتمِ مصرف‌شدهٔ ستون دوم دیگر انتخاب نمی‌شود — قبلاً دو
                   سمت چپ می‌توانستند به یک سمت راست وصل شوند و پاسخ ساختگی غلط می‌شد */
                btn.disabled = selectedLeft == null || usedRights.includes(Number(btn.dataset.id));
            });
            status.textContent = `جفت‌شده: ${Object.keys(picked).length} از ${pairs.length}`;
        };
        host.addEventListener('click', e => {
            const l = e.target.closest('.qr-match-left');
            const r = e.target.closest('.qr-match-right');
            if (l) {
                const id = Number(l.dataset.id);
                if (picked[id] != null) {
                    /* جفت‌شدهٔ دوباره‌کلیک‌شده → بازکردن جفت (اجازهٔ اصلاح) */
                    delete picked[id];
                    selectedLeft = null;
                } else {
                    selectedLeft = id;
                }
                host.querySelectorAll('.qr-match-left').forEach(b =>
                    b.classList.toggle('qr-match--active', b === l && picked[id] == null));
                redraw();
            } else if (r && selectedLeft != null) {
                picked[selectedLeft] = Number(r.dataset.id);
                selectedLeft = null;
                host.querySelectorAll('.qr-match-left').forEach(b =>
                    b.classList.remove('qr-match--active'));
                redraw();
            }
        });
        host.querySelector('.qr-match-submit').addEventListener('click', () => {
            if (Object.keys(picked).length !== pairs.length) {
                status.textContent = 'همهٔ سمت چپ را جفت کن.';
                return;
            }
            if (host.dataset.locked === '1') return;
            host.dataset.locked = '1';
            onAnswer({ kind: 'matching', value: picked });
        });
        redraw(); tex(host);
    }

    // ═══ Open Ended — فقط برای سؤال‌های واقعاً تشریحی ═══
    function renderOpen(host, q, onAnswer) {
        host.innerHTML = `
            <div class="qr-open">
                <textarea class="qr-open-field" rows="3" placeholder="پاسخ تشریحی‌ات را بنویس…"></textarea>
                <button type="button" class="qr-open-submit proof-action-btn">ثبت پاسخ</button>
            </div>`;
        host.querySelector('.qr-open-submit').addEventListener('click', () => {
            if (host.dataset.locked === '1') return;
            const val = (host.querySelector('.qr-open-field').value || '').trim();
            if (!val) return;
            host.dataset.locked = '1';
            onAnswer({ kind: 'open', value: val });
        });
    }

    // ═══ Geometry — شکل + MCQ ═══
    function renderGeometry(host, q, onAnswer) {
        /* راند ۴۰: رفع باگ — render(container, spec) دو آرگومان می‌گیرد؛
           قبلاً با یک آرگومان صدا زده می‌شد و به فالبک امن می‌ریخت */
        host.innerHTML = `<div class="qr-geo"><div class="qr-geo-fig"></div></div>`;
        const figHost = host.querySelector('.qr-geo-fig');
        /* راند ۵۷: بدون figure → شکل خودکار از متن سؤال */
        const figSpec = q.figure || (window.AutoFigure ? window.AutoFigure.specFor(q) : null);
        if (figSpec && window.GeoFigure) {
            try { window.GeoFigure.render(figHost, figSpec); } catch (_) { figHost.innerHTML = ''; }
        }
        const sub = document.createElement('div');
        host.querySelector('.qr-geo').appendChild(sub);
        renderMcq(sub, q, onAnswer);
    }

    // ═══ Geometry Interactive — شکل قابل‌کشیدن + اندازه‌گیری زنده + پاسخ عددی ═══
    // راند ۴۰: Figure/Given/Target/Allowed Actions/Expected Reasoning داخل figure JSON است؛
    // تصحیح سمت سرور با /api/quiz/kind-answer (با تلورانس) انجام می‌شود — جواب لو نمی‌رود.
    function renderGeoInteractive(host, q, onAnswer) {
        const spec = q.figure || {};
        host.innerHTML = `<div class="qr-geoi">
            ${spec.given ? `<div class="qr-geoi__given"><b>داده‌ها:</b> ${fmt(spec.given)}</div>` : ''}
            <div class="qr-geoi__fig"></div>
            <div class="qr-geoi__hud" dir="rtl"></div>
            <div class="qr-geoi__target">${spec.target ? `🎯 ${fmt(spec.target)}` : ''}</div>
            <div class="qr-input">
                <input type="text" class="qr-input-field" dir="ltr" inputmode="decimal"
                       placeholder="پاسخ عددی را بنویس…" autocomplete="off">
                <button type="button" class="qr-input-submit proof-action-btn">ثبت پاسخ</button>
                <p class="qr-input-err" hidden></p>
            </div>
        </div>`;
        const figHost = host.querySelector('.qr-geoi__fig');
        const hud = host.querySelector('.qr-geoi__hud');
        const fmtVal = (v, u) => `${String(Math.round(v * 10) / 10).replace(/[0-9]/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d])}${u === '°' ? '°' : ''}`;
        if (window.GeoFigure && window.GeoFigure.renderInteractive) {
            window.GeoFigure.renderInteractive(figHost, spec, {
                onChange: (st) => {
                    const parts = Object.values(st.measures || {})
                        .map(m => `${m.label}: <b>${fmtVal(m.value, m.unit)}</b>`);
                    hud.innerHTML = parts.length ? parts.join(' &nbsp;·&nbsp; ') : '';
                },
            });
        } else if (window.GeoFigure) {
            window.GeoFigure.render(figHost, spec);
        }
        const input = host.querySelector('.qr-input-field');
        const submit = host.querySelector('.qr-input-submit');
        const err = host.querySelector('.qr-input-err');
        const go = () => {
            const val = (input.value || '').trim();
            if (!val) { err.hidden = false; err.textContent = 'پاسخی وارد نکرده‌ای.'; return; }
            if (host.dataset.locked === '1') return;
            host.dataset.locked = '1';
            submit.disabled = true; input.disabled = true;
            let pts = null, ms = null;
            try {
                const ctrl = figHost.querySelector('.geo-fig--interactive');
            } catch (_) { /* noop */ }
            onAnswer({ kind: 'geo_interactive', value: val });
        };
        submit.addEventListener('click', go);
        input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
        setTimeout(() => input.focus(), 80);
    }

    // ═══ تشخیص خودکار نوع از ساختار داده ═══
    function detectKind(q) {
        if (q.kind) return String(q.kind).toLowerCase();
        const opts = q.options || [];
        const correct = q.correct;
        if (Array.isArray(correct) && (!opts.length)) return 'ordering';
        if (typeof correct === 'string' && correct.trim().startsWith('[')) {
            try {
                const arr = JSON.parse(correct);
                if (Array.isArray(arr) && Array.isArray(arr[0])) return 'matching';
                if (Array.isArray(arr)) return 'ordering';
            } catch (_) { /* noop */ }
        }
        if (opts.length === 2 && (opts[0] === 'درست' && opts[1] === 'غلط'
            || opts[0] === 'غلط' && opts[1] === 'درست')) return 'tf';
        if (!opts.length) return 'numeric';
        if (q.figure) return 'geometry';
        return 'mcq';
    }

    const RENDERERS = {
        mcq: renderMcq,
        multiple_choice: renderMcq,
        tf: renderTf,
        true_false: renderTf,
        fillblank: (host, q, onAnswer) => renderInput(host, q, onAnswer, 'fillblank'),
        fill_blank: (host, q, onAnswer) => renderInput(host, q, onAnswer, 'fillblank'),
        numeric: (host, q, onAnswer) => renderInput(host, q, onAnswer, 'numeric'),
        ordering: renderOrdering,
        matching: renderMatching,
        geometry: renderGeometry,
        geo_interactive: renderGeoInteractive,
        'geo-interactive': renderGeoInteractive,
        graph: renderMcq,
        proof: renderOpen,
        open: renderOpen,
        open_ended: renderOpen,
    };

    window.QuestionRenderers = {
        detectKind,
        render(kind, host, q, onAnswer) {
            const r = RENDERERS[String(kind || '').toLowerCase()] ||
                RENDERERS[detectKind(q)] || renderMcq;
            delete host.dataset.locked;
            try {
                r(host, q, onAnswer);
            } catch (err) {
                // فالبک امن: MCQ همیشه کار می‌کند
                host.innerHTML = '';
                renderMcq(host, { ...q, options: q.options || [] }, onAnswer);
            }
        },
        LETTERS,
        _internal: { renderMcq, renderTf, renderOrdering, renderMatching, renderOpen },
    };
})();
