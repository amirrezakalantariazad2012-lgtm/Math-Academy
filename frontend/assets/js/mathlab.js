/**
 * mathlab.js — موتور اعلامی (declarative) اثبات‌ها و حل گام‌به‌گام — راند ۱۰
 *
 * هر «بخش» یک شیء داده است:
 *   { id, grade:'7|8|9', ch, chTitle, icon, title, desc, kind:'proof'|'solve',
 *     scene:'numline|balance|area|angle|pie|bars|grid|coord|cube|tree|chart|tiles|venn|circle|transform',
 *     cfg:{...}, steps:[{h,t},...], check:{q, opts[3], a, why} }
 * نقاشِ صحنه در mathlab_scenes.js است؛ این فایل پخش‌کنندهٔ گام‌به‌گام، آزمونک
 * پایان‌بخش، کانفتی و مودال را می‌سازد. همه‌چیز آفلاین و KaTeX-محور است.
 */
(function () {
    'use strict';

    window.MathLabData = window.MathLabData || {
        proofs: { 7: [], 8: [], 9: [] },
        solver: { 7: [], 8: [], 9: [] }
    };
    /* راند ۱۱: بخش «جزوات» به‌طور کامل حذف شد — هر ساختار jozve قدیمی پاک می‌شود */
    if (window.MathLabData) delete window.MathLabData.jozve;

    const FA = '۰۱۲۳۴۵۶۷۸۹';
    const fa = (n) => String(n).replace(/[0-9]/g, (d) => FA[+d]).replace(/\./g, '٫').replace(/-/g, '−');
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    /* ═══ راند ۲۸: نرمال‌ساز کسر — «½ ⅔ ۴/۸» خام → کسرهای KaTeX خوانا ═══
       کاربر: کسرها زشت و سخت‌خوان‌اند. این کمکِ مشترک متنِ HTML (روایت/سوال/گزینه)
       را تمیز می‌کند: کاراکترهای یونیکدی کسر و الگوی «صورت/مخرج» به $\\dfrac{}{}$
       تبدیل می‌شوند و \\frac داخل ریاضیِ موجود به \\dfrac ارتقا می‌یابد. */
    const FRAC_UNI = { '½': [1, 2], '⅓': [1, 3], '⅔': [2, 3], '¼': [1, 4], '¾': [3, 4],
                       '⅕': [1, 5], '⅖': [2, 5], '⅗': [3, 5], '⅘': [4, 5], '⅙': [1, 6], '⅚': [5, 6],
                       '⅐': [1, 7], '⅛': [1, 8], '⅜': [3, 8], '⅝': [5, 8], '⅞': [7, 8], '⅑': [1, 9] };
    const FA2EN_MAP = { '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };

    function mapOutsideMath(s, fn) {
        /* fn فقط روی بخش‌های بیرون از $…$ اعمال می‌شود */
        return String(s).split(/(\$[^$]*\$)/g).map(function (part) {
            return (part.length > 1 && part[0] === '$') ? part : fn(part);
        }).join('');
    }

    function upgradeDfrac(mathSeg) {
        /* داخل $…$ : \\frac → \\dfrac برای خوانایی در روایت */
        return mathSeg.replace(/\\frac/g, '\\dfrac');
    }

    function fracRich(s) {
        /* ورودی: رشتهٔ خام (esc نشده) — خروجی: HTML امن با کسرهای KaTeX */
        let out = esc(s);
        out = mapOutsideMath(out, function (plain) {
            plain = plain.replace(/[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅐⅛⅜⅝⅞⅑]/g, function (ch) {
                const nd = FRAC_UNI[ch];
                return '$\\dfrac{' + nd[0] + '}{' + nd[1] + '}$';
            });
            plain = plain.replace(/([۰-۹0-9]{1,3})\s*\/\s*([۰-۹0-9]{1,3})/g, function (_m, a, b) {
                const en = (t) => String(t).replace(/[۰-۹]/g, (d) => FA2EN_MAP[d]);
                return '$\\dfrac{' + en(a) + '}{' + en(b) + '}$';
            });
            return plain;
        });
        out = out.split(/(\$[^$]*\$)/g).map(function (part) {
            return (part.length > 1 && part[0] === '$') ? upgradeDfrac(part) : part;
        }).join('');
        return out;
    }
    window.MathLabFracRich = fracRich;

    function tex(el) {
        if (!el || typeof renderMathInElement !== 'function') return;
        try {
            renderMathInElement(el, {
                delimiters: [
                    { left: '$$', right: '$$', display: true },
                    { left: '$', right: '$', display: false }
                ],
                output: 'html',
                throwOnError: false
            });
        } catch (_) { /* بی‌صدا — آفلاین */ }
    }

    /* ═══ راند ۱۸: نقشهٔ «فصل اثبات → درسنامهٔ کتاب» — درسنامهٔ خودکار برای همهٔ اثبات‌ها ═══
       منتخب‌های کرا شده از قبل tbLesson دارند؛ بقیه از /api/teacher/topics پر می‌شوند */
    window.TopicTeacherProofMap = window.TopicTeacherProofMap || {};
    window.__ttProofMapPromises = window.__ttProofMapPromises || {};
    function ensureProofLessonMap(grade) {
        const g = String(grade || '8');
        if (!window.__ttProofMapPromises[g]) {
            window.__ttProofMapPromises[g] = fetch('/api/teacher/topics?grade=' + encodeURIComponent(g))
                .then(function (r) { return r.ok ? r.json() : null; })
                .then(function (d) {
                    window.TopicTeacherProofMap[g] = (d && d.proofLessonMap) || {};
                    return window.TopicTeacherProofMap[g];
                })
                .catch(function () { window.TopicTeacherProofMap[g] = {}; return {}; });
        }
        return window.__ttProofMapPromises[g];
    }
    window.ensureProofLessonMap = ensureProofLessonMap;

    /* پالت هم‌راستا با تم روشن/تاریک اپ */
    function pal() {
        const dark = (document.documentElement.getAttribute('data-theme') === 'dark');
        return dark ? {
            bg: 'rgba(13, 30, 52, 0.97)', canvasBg: '#122a44', ink: '#f2f8ff', sub: 'rgba(226, 240, 255, 0.80)',
            line: 'rgba(210, 232, 255, 0.60)', soft: 'rgba(148, 187, 226, 0.30)',
            a: '#7EC0EE', b: '#FFD678', c: '#7CE8B5', d: '#FFA8A8', grid: 'rgba(190, 216, 245, 0.20)',
            good: '#59d98c', bad: '#ff7b7b', panel: 'rgba(8, 22, 40, 0.92)'
        } : {
            bg: '#fdfaf3', canvasBg: '#fdfaf3', ink: '#173049', sub: 'rgba(35, 62, 92, 0.80)',
            line: 'rgba(31, 64, 104, 0.60)', soft: 'rgba(64, 110, 160, 0.22)',
            a: '#1f6fb2', b: '#c9821e', c: '#12805c', d: '#c2413c', grid: 'rgba(43, 84, 130, 0.16)',
            good: '#128a52', bad: '#c03434', panel: 'rgba(255, 252, 245, 0.97)'
        };
    }

    /* ── کانفتی کوچک داخل کارت ── */
    function confetti(host) {
        /* راند ۱۳: احترام به «کاهش حرکت» سیستم‌عامل — بدون انیمیشن */
        try { if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return; } catch (_) { }
        const c = document.createElement('canvas');
        c.className = 'ml-confetti';
        const r = host.getBoundingClientRect();
        c.width = r.width; c.height = r.height;
        host.appendChild(c);
        const x = c.getContext('2d');
        const cols = ['#FFD678', '#7EC0EE', '#7CE8B5', '#FFA8A8', '#c3b3ff'];
        const ps = [];
        for (let i = 0; i < 90; i++) ps.push({
            x: r.width / 2, y: r.height * 0.42,
            vx: (Math.random() - 0.5) * 9, vy: -Math.random() * 9 - 3,
            g: 0.24 + Math.random() * 0.1, s: 3 + Math.random() * 4,
            col: cols[(Math.random() * cols.length) | 0], rot: Math.random() * 7, vr: (Math.random() - 0.5) * 0.3
        });
        let n = 0;
        (function tick() {
            x.clearRect(0, 0, c.width, c.height);
            ps.forEach(p => { p.x += p.vx; p.y += p.vy; p.vy += p.g; p.rot += p.vr; });
            ps.forEach(p => { x.save(); x.translate(p.x, p.y); x.rotate(p.rot); x.fillStyle = p.col; x.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.62); x.restore(); });
            if (++n < 120) requestAnimationFrame(tick); else c.remove();
        })();
    }

    /* ── مودال مشترک ── */
    let modal = null;
    function openModal(title, buildFn) {
        closeModal();
        modal = document.createElement('div');
        modal.className = 'ml-modal';
        modal.innerHTML =
            '<div class="ml-modal__backdrop"></div>' +
            '<div class="ml-modal__card" role="dialog" aria-modal="true" dir="rtl">' +
            '  <div class="ml-modal__head"><b>' + esc(title) + '</b>' +
            '  <button type="button" class="ml-modal__close" title="بستن">✕</button></div>' +
            '  <div class="ml-modal__body"></div>' +
            '</div>';
        document.body.appendChild(modal);
        modal.querySelector('.ml-modal__close').addEventListener('click', closeModal);
        modal.querySelector('.ml-modal__backdrop').addEventListener('click', closeModal);
        const escHandler = (e) => { if (e.key === 'Escape') closeModal(); };
        modal._esc = escHandler;
        document.addEventListener('keydown', escHandler);
        buildFn(modal.querySelector('.ml-modal__body'));
    }
    function closeModal() {
        if (!modal) return;
        document.removeEventListener('keydown', modal._esc);
        /* راند ۱۳: آزادسازی شنونده‌های resize هنگام بستن مودال (رفع نشتی حافظه) */
        try {
            const bodyEl = modal.querySelector('.ml-modal__body');
            if (bodyEl && typeof bodyEl._mlClean === 'function') bodyEl._mlClean();
        } catch (_) { }
        modal.remove(); modal = null;
        /* راند ۱۱: طوطی از بخشِ باز آگاه است — بستن مودال = پاک‌کردن زمینه */
        try { delete window.__mlContext; } catch (_) { window.__mlContext = undefined; }
    }

    /* ── راند ۲۰: ثبت تکمیل اثبات + پاداش XP ──
       کاربر واقعی: سرور (ذخیرهٔ دائمی + XP) | مهمان: localStorage (نشانِ همین دستگاه) */
    function reportProofDone(proofId, onResult) {
        if (!proofId) { if (onResult) onResult(null); return; }
        const guest = (typeof isGuestUser === 'function') && isGuestUser();
        if (guest || typeof fetch !== 'function') {
            try {
                const arr = JSON.parse(localStorage.getItem('mlProofsDone') || '[]');
                const first = arr.indexOf(proofId) === -1;
                if (first) { arr.push(proofId); localStorage.setItem('mlProofsDone', JSON.stringify(arr)); }
                if (onResult) onResult({ success: true, first: first, awarded: 0, xp: 0 });
            } catch (_) { if (onResult) onResult(null); }
            return;
        }
        fetch('/api/proofs/complete', {
            method: 'POST', credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ proof_id: proofId })
        }).then(function (r) { return r.ok ? r.json() : null; })
          .then(function (d) {
              try { window.dispatchEvent(new CustomEvent('mathlab:proof-done', { detail: { proofId: proofId, data: d } })); } catch (_) {}
              if (onResult) onResult(d);
          })
          .catch(function () { if (onResult) onResult(null); });
    }
    window.MathLabReportDone = reportProofDone;

    /* ── پخش‌کنندهٔ گام‌به‌گام ── */
    function mount(container, entry, opts) {
        opts = opts || {};
        /* راند ۱۳: اگر همین ظرف قبلاً MathLab داشته، شنونده‌های قدیمی را پاک کن */
        if (container._mlClean) { try { container._mlClean(); } catch (_) { } container._mlClean = null; }
        container.innerHTML = '';
        container.classList.add('ml-root');

        /* راند ۱۳: محافظ دادهٔ ناقص — بدون گام، پیام دوستانه به‌جای خطای نیمه‌ساخته */
        if (!entry || !Array.isArray(entry.steps) || !entry.steps.length) {
            const empty = document.createElement('div');
            empty.className = 'ml-narr';
            empty.innerHTML = '<div class="ml-narr__h">این بخش هنوز آماده نیست</div><div class="ml-narr__t">به‌زودی محتوای این اثبات اضافه می‌شود 🙏</div>';
            container.appendChild(empty);
            return;
        }

        const head = document.createElement('div');
        head.className = 'ml-head';
        head.innerHTML =
            '<div class="ml-head__row"><span class="ml-head__icon">' + esc(entry.icon || '🧩') + '</span>' +
            '<div class="ml-head__meta"><h3 class="ml-head__title">' + fracRich(entry.title) + '</h3>' +
            '<p class="ml-head__desc">' + fracRich(entry.desc || '') + '</p></div>' +
            '<span class="ml-chip ml-chip--ch">' + esc((entry.ch ? 'فصل ' + fa(entry.ch) + ' — ' : '') + (entry.chTitle || '')) + '</span></div>' +
            (entry.kind === 'solve' && entry.strategy ? '<div class="ml-strategy">🎯 راهبرد: <b>' + esc(entry.strategy) + '</b></div>' : '') +
            (entry.kind === 'proof' ? '<div class="ml-strategy ml-strategy--proof">🔍 قرار است <b>چرا درست است</b> را با هم کشف کنیم — گام‌به‌گام جلو برو!</div>' : '');
        container.appendChild(head);
        tex(head);

        /* ═══ راند ۱۶: دکمهٔ «حالت معلم» برای تک‌تک اثبات‌های اعلامی ═══
           جلسهٔ سقراطی از دادهٔ خودِ بخش ساخته می‌شود: راهبرد ← فکرکن/نمایش ←
           پیش‌بینی نهایی (آزمونک خود بخش). این زیرِ پخش‌کنندهٔ عادی می‌ماند. */
        if (entry.kind === 'proof' && window.ProofTeacher && typeof window.ProofTeacher.toggleEntry === 'function') {
            const ptRow = document.createElement('div');
            ptRow.className = 'pt-entry-row';
            const ptBtn = document.createElement('button');
            ptBtn.type = 'button';
            ptBtn.className = 'pt-entry-btn';
            ptBtn.innerHTML = '🎓 حالت معلم — این اثبات را خودت کشف کن';
            ptBtn.addEventListener('click', function () {
                window.ProofTeacher.toggleEntry(container, entry, ptRow);
            });
            ptRow.appendChild(ptBtn);
            container.appendChild(ptRow);
        }

        /* ── راند ۱۱: درسنامهٔ مختصر بالای هر بخش (اثبات و حل) ──
           عیناً از درسنامهٔ کتب درسی ۱۴۰۴ — اول فالبک آفلاین، بعد نسخهٔ کامل از API */
        /* ── راند ۱۸: درسنامهٔ خودکار از نقشهٔ فصل برای اثبات‌های غیرمنتخب ── */
        if (!entry.lesson && !entry.tbLesson && entry.chTitle) {
            const eGrade = entry.grade || (entry.grades && entry.grades[0]) || '8';
            const mapNow = window.TopicTeacherProofMap[eGrade];
            const key = String(entry.chTitle).replace(/‌|\s/g, '');
            if (mapNow) {
                const ref = mapNow[entry.chTitle] || mapNow[key];
                if (ref) entry.tbLesson = ref;
            } else {
                ensureProofLessonMap(eGrade).then(function (m) {
                    const ref = m && (m[entry.chTitle] || m[key]);
                    if (ref && !entry.tbLesson) entry.tbLesson = ref;
                });
            }
        }
        if (entry.lesson || entry.tbLesson) {
            const lsWrap = document.createElement('div');
            lsWrap.className = 'ml-lessonbox ml-anim';
            const lessonRef = entry.tbLesson || '';
            lsWrap.innerHTML =
                '<div class="ml-lessonbox__head"><span class="ml-lessonbox__icon">📖</span>' +
                '<b>درسنامهٔ مختصر</b>' +
                (lessonRef ? '<button type="button" class="ml-lessonbox__more">مطالعهٔ درسنامهٔ کامل ←</button>' : '') +
                '</div>' +
                '<div class="ml-lessonbox__body">' + esc(entry.lesson || 'در حال بارگیری از درسنامه…') + '</div>';
            container.appendChild(lsWrap);
            tex(lsWrap);
            if (lessonRef) {
                lsWrap.querySelector('.ml-lessonbox__more').addEventListener('click', function () {
                    if (typeof window.openTbLesson === 'function') {
                        window.openTbLesson(lessonRef);
                    } else if (typeof navigateToPage === 'function') {
                        window.__pendingTbLessonId = lessonRef;
                        navigateToPage('learn', { force: true });
                        return;
                    }
                    const nav = document.querySelector('[data-page="learn"]');
                    if (nav) nav.click();
                });
                /* نسخهٔ واقعی از درسنامهٔ کتب درسی — دو بخش اول درسنامه */
                fetch('/api/textbook/lesson/' + encodeURIComponent(lessonRef), { credentials: 'same-origin' })
                    .then(function (r) { return r.ok ? r.json() : null; })
                    .then(function (info) {
                        if (!info || !info.success || !info.lesson) return;
                        const secs = (info.lesson.sections || []).filter(function (s) {
                            return s && s.body && (s.heading || s.title);
                        }).slice(0, 2);
                        if (!secs.length) return;
                        const body = lsWrap.querySelector('.ml-lessonbox__body');
                        body.innerHTML = secs.map(function (s) {
                            return '<div class="ml-lessonbox__sec"><b>' + esc(s.heading || s.title || '') + ':</b> ' + esc(s.body) + '</div>';
                        }).join('');
                        tex(body);
                    }).catch(function () { /* آفلاین — فالبک می‌ماند */ });
            }
        }

        const cvWrap = document.createElement('div');
        cvWrap.className = 'ml-canvas-wrap';
        const cv = document.createElement('canvas');
        cvWrap.appendChild(cv);
        container.appendChild(cvWrap);

        const stepsRow = document.createElement('div');
        stepsRow.className = 'ml-steps-row';
        container.appendChild(stepsRow);

        const narr = document.createElement('div');
        narr.className = 'ml-narr';
        container.appendChild(narr);

        const ctrl = document.createElement('div');
        ctrl.className = 'ml-ctrl';
        /* راند ۲۰: دکمهٔ «پخش خودکار» — هر اثبات مثل یک درسِ زندهٔ چندثانیه‌ای روانشد */
        const reducedMotion = (function () { try { return window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; } })();
        /* راند ۲۸: ابزار کاوش — فقط برای صحنه‌های پارامترپذیر */
        function sceneParamSpec() {
            const cfg = entry.cfg || {};
            const spec = [];
            if (entry.scene === 'numline' && Array.isArray(cfg.marks) && cfg.marks.length) {
                const m = cfg.marks[0];
                const mn = cfg.min != null ? cfg.min : -10, mx = cfg.max != null ? cfg.max : 10;
                spec.push({ label: 'مارک اول روی محور', min: mn, max: mx, step: Math.max(0.05, (mx - mn) / 40), get: () => m.v, set: v => { m.v = Math.round(v * 100) / 100; } });
            }
            if (entry.scene === 'coord' && Array.isArray(cfg.vecs) && cfg.vecs.length) {
                const v0 = cfg.vecs[0];
                spec.push({ label: 'پرش افقی بردار', min: -6, max: 6, step: 1, get: () => v0.dx, set: x => { v0.dx = Math.round(x); } });
                spec.push({ label: 'پرش عمودی بردار', min: -6, max: 6, step: 1, get: () => v0.dy, set: y => { v0.dy = Math.round(y); } });
            }
            if (entry.scene === 'pie') {
                if (Array.isArray(cfg.fills) && cfg.fills.length && cfg.parts) {
                    spec.push({ label: 'قسمت‌های رنگی', min: 0, max: cfg.parts, step: 1, get: () => cfg.fills[0], set: x => { cfg.fills[0] = Math.round(x); } });
                }
                if (cfg.parts) {
                    spec.push({ label: 'تعداد قسمت‌ها', min: 2, max: 12, step: 1, get: () => cfg.parts, set: x => { cfg.parts = Math.round(x); } });
                }
            }
            if (entry.scene === 'area' && cfg.w && cfg.h) {
                spec.push({ label: 'ستون‌ها', min: 2, max: 8, step: 1, get: () => cfg.w, set: x => { cfg.w = Math.round(x); } });
                spec.push({ label: 'ردیف‌ها', min: 2, max: 8, step: 1, get: () => cfg.h, set: y => { cfg.h = Math.round(y); } });
            }
            if (entry.scene === 'circle' && cfg.sector && cfg.sector.a) {
                spec.push({ label: 'زاویهٔ کمان', min: 10, max: 360, step: 5, get: () => cfg.sector.a, set: a => { cfg.sector.a = Math.round(a); } });
            }
            return spec;
        }
        const exploreSpec = sceneParamSpec();
        ctrl.innerHTML =
            '<button type="button" class="ml-btn" data-act="prev">→ قبلی</button>' +
            '<button type="button" class="ml-btn ml-btn--primary" data-act="next">بعدی ←</button>' +
            '<button type="button" class="ml-btn ml-btn--ghost" data-act="reset">⟲ شروع دوباره</button>' +
            (reducedMotion ? '' : '<button type="button" class="ml-btn ml-btn--ghost" data-act="play">🎬 پخش خودکار</button>') +
            (exploreSpec.length ? '<button type="button" class="ml-btn ml-btn--ghost" data-act="explore">🧰 ابزار کاوش</button>' : '');
        container.appendChild(ctrl);

        /* راند ۲۸: پنل اسلایدرهای کاوش — تغییر پارامتر و دیدن زندهٔ اثرش */
        let exploreBox = null;
        if (exploreSpec.length) {
            exploreBox = document.createElement('div');
            exploreBox.className = 'ml-explore';
            exploreBox.hidden = true;
            exploreSpec.forEach((p) => {
                const row = document.createElement('div');
                row.className = 'ml-explore__row';
                const lab = document.createElement('label');
                lab.className = 'ml-explore__label';
                lab.textContent = p.label;
                const val = document.createElement('span');
                val.className = 'ml-explore__val';
                const input = document.createElement('input');
                input.type = 'range';
                input.className = 'ml-explore__range';
                input.min = p.min; input.max = p.max; input.step = p.step;
                input.value = p.get();
                const refresh = () => { val.textContent = fa(Math.round(p.get() * 100) / 100); };
                refresh();
                input.addEventListener('input', () => { p.set(parseFloat(input.value)); refresh(); draw(); manipCount++; });
                row.appendChild(lab); row.appendChild(input); row.appendChild(val);
                exploreBox.appendChild(row);
            });
            container.appendChild(exploreBox);
        }

        /* راند ۲۰: راهنمای کیبورد — حرکت با فلش‌ها و پرش با عدد گام */
        const kbdHint = document.createElement('div');
        kbdHint.className = 'ml-kbd-hint';
        kbdHint.innerHTML = '⌨️ با کلیدهای <b>← →</b> بین گام‌ها حرکت کن';
        container.appendChild(kbdHint);

        const checkWrap = document.createElement('div');
        checkWrap.className = 'ml-check';
        container.appendChild(checkWrap);

        const N = entry.steps.length;
        let step = 0, done = false;
        /* راند ۴۰ — حالت کشف: Observe→Manipulate→Hypothesize→Test→Discover→Explain→Prove
           جواب کامل تا وقتی لازم نیست نمایش داده نمی‌شود؛ راهنما مرحله‌ای است */
        let discoveryPhase = 'hypo';   // hypo | test | hints
        let hypothesisIdx = null;      // اندیس گزینهٔ انتخابی دانش‌آموز (در ترتیب بُرخورده)
        let wrongRounds = 0;
        let manipCount = 0;

        function fit() {
            const w = cvWrap.clientWidth || 560;
            const h = Math.max(210, Math.min(340, Math.round(w * 0.52)));
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            cv.width = w * dpr; cv.height = h * dpr;
            cv.style.width = w + 'px'; cv.style.height = h + 'px';
            const cx = cv.getContext('2d');
            cx.setTransform(dpr, 0, 0, dpr, 0, 0);
            return { cx, w, h };
        }

        function draw() {
            const { cx, w, h } = fit();
            const P = pal();
            /* راند ۱۱: بوم همیشه پس‌زمینهٔ مات و هم‌ترازِ پنل دارد تا صحنه‌ها در
               هر تم و روی هر کارتیِ شیشه‌ای، کنتراست کامل داشته باشند */
            const r = 16;
            cx.clearRect(0, 0, w, h);
            cx.save();
            cx.beginPath();
            cx.moveTo(r, 0); cx.arcTo(w, 0, w, h, r); cx.arcTo(w, h, 0, h, r);
            cx.arcTo(0, h, 0, 0, r); cx.arcTo(0, 0, w, 0, r); cx.closePath();
            /* ═══ راند ۲۸: قاب «۱۰۰۰ لول» — گرادیان + هاله‌های نور + شبکهٔ نقطه‌ای ═══ */
            const dark = (document.documentElement.getAttribute('data-theme') === 'dark');
            const bgG = cx.createLinearGradient(0, 0, w * 0.35, h);
            if (dark) { bgG.addColorStop(0, '#17395f'); bgG.addColorStop(0.55, '#122a44'); bgG.addColorStop(1, '#0d1f38'); }
            else { bgG.addColorStop(0, '#fffef9'); bgG.addColorStop(0.55, '#fdf8ec'); bgG.addColorStop(1, '#f5eddb'); }
            cx.fillStyle = bgG;
            cx.fill();
            cx.clip();
            try {
                const blob = (bx, by, rad, col, alpha) => {
                    const rg = cx.createRadialGradient(bx, by, 0, bx, by, rad);
                    rg.addColorStop(0, col.replace('ALPHA', alpha));
                    rg.addColorStop(1, col.replace('ALPHA', '0'));
                    cx.fillStyle = rg;
                    cx.fillRect(bx - rad, by - rad, rad * 2, rad * 2);
                };
                const aCol = dark ? 'rgba(126,192,238,ALPHA)' : 'rgba(31,111,178,ALPHA)';
                const bCol = dark ? 'rgba(255,214,120,ALPHA)' : 'rgba(201,130,30,ALPHA)';
                blob(w * 0.16, h * 0.22, Math.max(w, h) * 0.5, aCol, dark ? 0.14 : 0.07);
                blob(w * 0.86, h * 0.85, Math.max(w, h) * 0.45, bCol, dark ? 0.12 : 0.06);
                cx.fillStyle = dark ? 'rgba(190,216,245,0.055)' : 'rgba(43,84,130,0.055)';
                for (let gx = 14; gx < w; gx += 22) {
                    for (let gy = 14; gy < h; gy += 22) {
                        cx.beginPath(); cx.arc(gx, gy, 1.1, 0, Math.PI * 2); cx.fill();
                    }
                }
            } catch (_) { /* هاله‌ها حیاتی نیستند */ }
            cx.restore();
            const painter = (window.MathLabScenes && window.MathLabScenes[entry.scene]) || window.MathLabScenes.fallback;
            try {
                painter(cx, w, h, entry.cfg || {}, step, N, P, fa);
            } catch (err) {
                /* راند ۱۳: پیام فارسیِ خوانا + لاگ کنسول برای رفع‌اشکال */
                console.error('[MathLab] خطای نقاش صحنه «' + entry.scene + '»:', err);
                cx.fillStyle = 'rgba(200,60,60,0.9)';
                cx.font = "600 13px Vazirmatn, Tahoma, sans-serif";
                cx.textAlign = 'center';
                cx.fillText('نمایش این صحنه با خطا مواجه شد 😕', w / 2, h / 2 - 8);
                cx.font = "400 11.5px Vazirmatn, Tahoma, sans-serif";
                cx.fillStyle = 'rgba(120,60,60,0.85)';
                cx.fillText('گام‌ها و آزمونک همچنان کار می‌کنند', w / 2, h / 2 + 14);
            }
        }

        function renderStepsRow() {
            stepsRow.innerHTML = '';
            entry.steps.forEach((s, i) => {
                const b = document.createElement('button');
                b.type = 'button';
                b.className = 'ml-step-chip' + (i === step ? ' is-on' : '') + (i < step ? ' is-done' : '');
                b.textContent = fa(i + 1);
                b.title = s.h;
                b.addEventListener('click', () => { step = i; render(); });
                stepsRow.appendChild(b);
            });
        }

        function renderCheck() {
            checkWrap.innerHTML = '';
            if (step < N - 1 || !entry.check) { checkWrap.style.display = 'none'; return; }
            checkWrap.style.display = '';
            const c = entry.check;
            const whyFinal = (c.why != null ? c.why : (c.w != null ? c.w : ''));
            if (done) {
                checkWrap.innerHTML =
                    '<div class="ml-check__win">🎉 <b>آفرین! خودت کشف و اثباتش کردی.</b><br><span>' + fracRich(whyFinal) + '</span></div>' +
                    '<div class="ml-ctrl"><button type="button" class="ml-btn ml-btn--ghost" data-act="replay">🔁 یک‌بار دیگر</button></div>';
                tex(checkWrap);
                checkWrap.querySelector('[data-act="replay"]').addEventListener('click', () => { step = 0; done = false; discoveryPhase = 'hypo'; hypothesisIdx = null; wrongRounds = 0; manipCount = 0; render(); });
                return;
            }
            const rawOpts = Array.isArray(c.opts) ? c.opts : (Array.isArray(c.o) ? c.o : []);
            const mkOrder = () => rawOpts.map((o, i) => ({ o: o, correct: i === c.a }));
            const shuffleInPlace = (arr) => {
                for (let i = arr.length - 1; i > 0; i--) {
                    const j = (Math.random() * (i + 1)) | 0;
                    const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
                }
                return arr;
            };
            const box = document.createElement('div');
            box.className = 'ml-check__box ml-check--discovery';
            checkWrap.appendChild(box);

            /* پله‌های راهنما (فقط هنگام نیاز) — نپرسیدنِ مستقیم جواب */
            const hintLadder = [
                '🔍 به گام آخر برگرد و دو حالت مختلف را مقایسه کن — چه چیزی بین‌شان یکسان ماند؟',
                '💡 ' + (entry.steps && entry.steps[N - 1] ? entry.steps[N - 1].h : 'روی تغییر پارامتر تمرکز کن'),
                '🤏 شروعِ جواب: «' + String(rawOpts[c.a] || '').slice(0, 28) + '…»',
            ];

            function optButtons(container, onPick) {
                const optsRow = document.createElement('div');
                optsRow.className = 'ml-check__opts';
                const order = shuffleInPlace(mkOrder());
                order.forEach((item, idx) => {
                    const b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'ml-opt';
                    b.innerHTML = fracRich(item.o);
                    tex(b);
                    b.addEventListener('click', () => {
                        if (typeof onPick === 'function') onPick(item, idx, b, optsRow);
                    });
                    optsRow.appendChild(b);
                });
                container.appendChild(optsRow);
                return order;
            }

            /* ── فاز ۱: فرضیه‌سازی (بدون بازخورد درست/غلط) ── */
            if (discoveryPhase === 'hypo') {
                box.innerHTML = '<div class="ml-check__q">🧪 <b>آزمایشگاه کشف</b> — قبل از اعلام جواب: با 🧰 پارامترها را حداقل دو بار تغییر بده و زیر نظر بگیر چه چیزی ثابت می‌ماند.</div>';
                const status = document.createElement('div');
                status.className = 'ml-discovery__status';
                status.textContent = manipCount < 2
                    ? ('🧰 هنوز ' + fa(2 - manipCount) + ' بار دیگر پارامترها را تغییر بده…')
                    : '✅ آزمایش کردی — حالا فرضیه‌ات را انتخاب کن:';
                box.appendChild(status);
                let picked = null, pickedBtn = null;
                optButtons(box, (item, idx, b) => {
                    if (manipCount < 2) return;
                    if (pickedBtn) pickedBtn.classList.remove('is-hypo');
                    picked = item; pickedBtn = b;
                    b.classList.add('is-hypo');
                    confirmBtn.disabled = false;
                });
                const confirmBtn = document.createElement('button');
                confirmBtn.type = 'button';
                confirmBtn.className = 'ml-btn ml-btn--primary';
                confirmBtn.textContent = 'فرضیه‌ام را ثبت کردم';
                confirmBtn.disabled = true;
                confirmBtn.addEventListener('click', () => {
                    if (!picked) return;
                    hypothesisIdx = picked;
                    discoveryPhase = 'test';
                    if (window.SoundFX) try { SoundFX.reveal(); } catch (_) { }
                    renderCheck();
                });
                box.appendChild(confirmBtn);
                tex(box);
                return;
            }

            /* ── فاز ۲: آزمایشِ فرضیه (Manipulate→Test→Discover) ── */
            if (discoveryPhase === 'test' && hypothesisIdx) {
                box.innerHTML = '<div class="ml-check__q">🧪 <b>فرضیهٔ تو:</b> ' + fracRich(hypothesisIdx.o) + '</div>' +
                    '<div class="ml-discovery__status">باز هم با 🧰 آزمایش کن — فرضیه‌ات هنوز برقرار است؟</div>';
                const again = document.createElement('div');
                again.className = 'ml-check__opts';
                const rePick = shuffleInPlace(mkOrder());
                rePick.forEach((item) => {
                    const b = document.createElement('button');
                    b.type = 'button';
                    b.className = 'ml-opt';
                    b.innerHTML = fracRich(item.o);
                    tex(b);
                    b.addEventListener('click', () => {
                        if (item.correct) {
                            /* ── کشف موفق → اثبات/جشن ── */
                            b.classList.add('is-right');
                            done = true;
                            confetti(cvWrap.parentElement || container);
                            if (window.SoundFX) try { SoundFX.correct(); SoundFX.win(); } catch (_) { }
                            reportProofDone(entry.id, function (d) {
                                try {
                                    const chip = document.createElement('div');
                                    chip.className = 'ml-done-chip';
                                    if (d && d.success) {
                                        chip.innerHTML = d.first
                                            ? ('✅ ثبت شد در پروفایلت — <b>⭐ +' + fa(d.awarded || 8) + ' XP</b>')
                                            : '✅ این کشف قبلاً هم ثبت شده بود — آفرین که مرور کردی!';
                                    } else {
                                        chip.textContent = '✅ کامل شد!';
                                    }
                                    checkWrap.appendChild(chip);
                                } catch (_) { /* noop */ }
                            });
                            renderCheck();
                        } else {
                            b.classList.add('is-wrong');
                            b.disabled = true;
                            if (window.SoundFX) try { SoundFX.wrong(); } catch (_) { }
                            wrongRounds++;
                            discoveryPhase = 'hints';
                            renderCheck();
                        }
                    });
                    again.appendChild(b);
                });
                box.appendChild(again);
                tex(box);
                return;
            }

            /* ── فاز ۳: راهنمای مرحله‌ای (Hint 1 → 2 → 3 → فقط بعدش جواب) ── */
            const shown = Math.min(wrongRounds, hintLadder.length);
            box.innerHTML = '<div class="ml-check__q">🔍 هنوز دقیق کشف نکردی — با راهنما ادامه بده:</div>';
            for (let i = 0; i < shown; i++) {
                const h = document.createElement('div');
                h.className = 'ml-discovery__hint';
                h.textContent = hintLadder[i];
                box.appendChild(h);
            }
            if (shown >= hintLadder.length) {
                const exp = document.createElement('div');
                exp.className = 'ml-discovery__hint ml-discovery__hint--explain';
                exp.innerHTML = '📖 توضیح: ' + fracRich(whyFinal);
                box.appendChild(exp);
            }
            let picked = null, pickedBtn = null;
            optButtons(box, (item, idx, b) => {
                if (pickedBtn) pickedBtn.classList.remove('is-hypo');
                picked = item; pickedBtn = b;
                b.classList.add('is-hypo');
            });
            const confirmBtn = document.createElement('button');
            confirmBtn.type = 'button';
            confirmBtn.className = 'ml-btn ml-btn--primary';
            confirmBtn.textContent = shown >= hintLadder.length ? 'دیدم — این است' : 'دوباره امتحان می‌کنم';
            confirmBtn.disabled = !picked;
            box.addEventListener('click', () => { confirmBtn.disabled = !pickedBtn; }, { once: true });
            confirmBtn.addEventListener('click', () => {
                if (!picked) return;
                if (picked.correct) {
                    done = true;
                    confetti(cvWrap.parentElement || container);
                    if (window.SoundFX) try { SoundFX.correct(); SoundFX.win(); } catch (_) { }
                    reportProofDone(entry.id, function () { /* noop */ });
                    renderCheck();
                } else {
                    wrongRounds++;
                    if (window.SoundFX) try { SoundFX.wrong(); } catch (_) { }
                    renderCheck();
                }
            });
            box.appendChild(confirmBtn);
            tex(box);
        }

        function render() {
            renderStepsRow();
            const s = entry.steps[step];
            /* راند ۲۸: صدای گام — حرکت روان و محسوس */
            if (window.SoundFX) try { SoundFX.step(); } catch (_) { }
            narr.innerHTML = '<div class="ml-narr__h">گام ' + fa(step + 1) + ' از ' + fa(N) + ' — ' + fracRich(s.h) + '</div><div class="ml-narr__t">' + fracRich(s.t) + '</div>';
            tex(narr);
            ctrl.querySelector('[data-act="prev"]').disabled = (step === 0);
            const nextBtn = ctrl.querySelector('[data-act="next"]');
            nextBtn.textContent = (step === N - 1) ? 'پایان ✓' : 'بعدی ←';
            nextBtn.disabled = (step === N - 1); /* راند ۱۳: دکمهٔ پایان غیرفعال تا دوباره رندر نکند */
            draw();
            renderCheck();
        }

        /* ── راند ۲۰: پخش خودکار + کیبورد — هر اثبات یک درسِ تعاملی واقعی ── */
        let playTimer = null;
        function stopPlay() {
            if (playTimer) { clearInterval(playTimer); playTimer = null; }
            const pb = ctrl.querySelector('[data-act="play"]');
            if (pb) { pb.innerHTML = '🎬 پخش خودکار'; pb.classList.remove('ml-btn--playing'); }
        }
        function startPlay() {
            stopPlay();
            if (step >= N - 1) { step = 0; render(); }
            const pb = ctrl.querySelector('[data-act="play"]');
            if (pb) { pb.innerHTML = '⏸ توقف'; pb.classList.add('ml-btn--playing'); }
            playTimer = setInterval(function () {
                if (step >= N - 1) { stopPlay(); return; }
                step += 1; render();
            }, 2200);
        }
        function onKey(e) {
            if (!container.isConnected) { cleanupKey(); return; }
            const t = e.target;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
            /* فقط وقتی بومِ این بخش واقعاً جلوی چشم کاربر است */
            const r = container.getBoundingClientRect();
            if (r.bottom < 140 || r.top > (window.innerHeight || 800) - 140) return;
            if (e.key === 'ArrowLeft') { if (step < N - 1) { e.preventDefault(); step += 1; render(); } }
            else if (e.key === 'ArrowRight') { if (step > 0) { e.preventDefault(); step -= 1; render(); } }
            else if (/^[1-9]$/.test(e.key)) { const k = +e.key - 1; if (k < N) { step = k; render(); } }
        }
        function cleanupKey() {
            document.removeEventListener('keydown', onKey);
            stopPlay();
        }
        document.addEventListener('keydown', onKey);

        ctrl.addEventListener('click', (e) => {
            const b = e.target.closest('[data-act]');
            if (!b) return;
            const act = b.dataset.act;
            if (act === 'next' && step < N - 1) step++;
            if (act === 'prev' && step > 0) step--;
            if (act === 'reset') { step = 0; done = false; stopPlay(); }
            if (act === 'play') { if (playTimer) stopPlay(); else startPlay(); return; }
            /* راند ۲۸: باز/بسته کردن ابزار کاوش */
            if (act === 'explore') {
                if (exploreBox) {
                    exploreBox.hidden = !exploreBox.hidden;
                    b.classList.toggle('is-on', !exploreBox.hidden);
                }
                return;
            }
            render();
        });

        const onRz = () => draw();
        window.addEventListener('resize', onRz);
        container._mlClean = function () {
            window.removeEventListener('resize', onRz);
            cleanupKey();
        };
        /* ═══ راند ۳۶: اثبات تعاملی عمیق — چیدمان مراحل (Drag&Drop) + دلیل هر گام ═══ */
        if (entry.kind !== 'read' && window.ProofsInteract && typeof window.ProofsInteract.mountRow === 'function') {
            try { window.ProofsInteract.mountRow(container, entry); } catch (_) { /* بی‌خطر */ }
        }
        render();
    }

    /* ── خوانندهٔ متن بخش (نسخهٔ کامل درسنامه) ── */
    function read(container, entry) {
        container.innerHTML = '';
        container.classList.add('ml-root');
        const pts = (entry.points || []).map(p => '<li>' + esc(p) + '</li>').join('');
        container.innerHTML =
            '<div class="ml-head"><div class="ml-head__row"><span class="ml-head__icon">' + esc(entry.icon || '📘') + '</span>' +
            '<div class="ml-head__meta"><h3 class="ml-head__title">' + esc(entry.title) + '</h3>' +
            '<p class="ml-head__desc">' + esc(entry.lesson || '') + '</p></div>' +
            '<span class="ml-chip ml-chip--ch">' + esc((entry.ch ? 'فصل ' + fa(entry.ch) + ' — ' : '') + (entry.chTitle || '')) + '</span></div></div>' +
            (entry.points && entry.points.length ? '<ul class="ml-points">' + pts + '</ul>' : '') +
            (entry.formula ? '<div class="ml-formula">$' + esc(entry.formula) + '$</div>' : '') +
            (entry.example ? '<div class="ml-example"><b>مثال:</b> ' + esc(entry.example.q) + '<br><b>حل:</b> ' + esc(entry.example.s) + '</div>' : '') +
            (entry.mistake ? '<div class="ml-mistake">⚠️ <b>خطای رایج:</b> ' + esc(entry.mistake) + '</div>' : '') +
            '<div class="ml-linkrow">' +
            (entry.linkProof ? '<button type="button" class="ml-btn" data-ml-open="proof:' + esc(entry.linkProof) + '">🧩 اثبات مرتبط</button>' : '') +
            (entry.linkSolver ? '<button type="button" class="ml-btn" data-ml-open="solver:' + esc(entry.linkSolver) + '">🧠 حل گام‌به‌گام مرتبط</button>' : '') +
            '</div>';
        tex(container);
        container.querySelectorAll('[data-ml-open]').forEach(b => {
            b.addEventListener('click', () => {
                const [kind, id] = b.dataset.mlOpen.split(':');
                const pool = kind === 'proof' ? window.MathLabData.proofs[entry.grade] : window.MathLabData.solver[entry.grade];
                const e2 = (pool || []).find(x => x.id === id);
                if (e2) MathLab.play(e2);
            });
        });
    }

    /* ── پخش از مودال (برای کتابخانه‌ها) ── */
    function play(entry) {
        /* راند ۱۱: طوطی بداند کاربر دقیقاً کدام اثبات/حل را باز کرده */
        try {
            window.__mlContext = {
                kind: entry.kind || 'proof',
                id: entry.id || '', title: entry.title || '',
                ch: entry.ch || '', chTitle: entry.chTitle || '',
            };
        } catch (_) { }
        const label = (entry.kind === 'solve' ? 'حل گام‌به‌گام — ' : 'اثبات تعاملی — ') + entry.title;
        openModal(label, (body) => { mount(body, entry); });
    }
    function show(entry) {
        try {
            window.__mlContext = { kind: 'lesson', id: entry.id || '', title: entry.title || '', ch: entry.ch || '', chTitle: entry.chTitle || '' };
        } catch (_) { }
        openModal('📘 ' + entry.title, (body) => { read(body, entry); });
    }

    window.MathLab = { mount, read, play, show, pal, fa, esc, tex, openModal, closeModal };
})();
