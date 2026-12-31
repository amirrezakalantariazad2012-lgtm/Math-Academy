/**
 * Enhanced Proofs Module - Professional Educational Platform
 * Comprehensive proof learning system with interactive visualizations
 */

(function bindParallelProofGlobalEvents() {
    if (window.__parallelProofEventsBound) return;
    window.__parallelProofEventsBound = true;

    function withParallelApi(fn) {
        const api = window.__parallelProofApi;
        if (!api || !document.getElementById('parallelCanvas')) return false;
        fn(api);
        return true;
    }

    document.addEventListener('click', (e) => {
        const btn = e.target.closest('#parallelPrev, #parallelNext, #parallelReset');
        if (!btn) return;
        const handled = withParallelApi((api) => {
            if (btn.id === 'parallelPrev') api.goStep(api.lessonIndex - 1);
            else if (btn.id === 'parallelNext') api.goStep(api.lessonIndex + 1);
            else if (btn.id === 'parallelReset') api.reset();
        });
        if (handled) {
            e.preventDefault();
            e.stopPropagation();
        }
    });

    document.addEventListener('change', (e) => {
        if (e.target.id !== 'parallelRule') return;
        withParallelApi((api) => api.onRuleChange());
    });

    document.addEventListener('input', (e) => {
        if (e.target.id !== 'parallelAngle') return;
        withParallelApi((api) => api.onAngleInput());
    });
})();

function initProofsInteractions() {
    const dashboard = document.getElementById('proofs-dashboard');
    const container = document.getElementById('proofs-module-container');
    const backBtn = document.getElementById('proofs-back');

    if (!container || !dashboard) return;

    // راند ۷: پایه‌ها دقیقاً طبق سرفصل کتاب ۱۴۰۴ — + پلاگین اثبات‌های پایه‌محور
    /* راند ۲۰: به درخواست کاربر — هر ۹ ابزارِ کلاسیکِ «اول» دقیقاً پایهٔ هشتم‌اند و
       فقط به پایهٔ هشتم تعلق دارند (قبلاً چندتایی‌پایه بودند و در داشبورد هم دیده نمی‌شدند؛
       حالا با گروه اختصاصی در داشبورد پایهٔ هشتم برمی‌گردند) */
    const topics = [
        { id: 'pythagorean', icon: '📐', title: 'رابطه فیثاغورس', description: 'اثبات قضیه فیثاغورس و کاربردهای عملی', grades: ['8'] },
        { id: 'pythLab', icon: '🖐️', title: 'کاوشگری فعال فیثاغورس', description: 'قطعات را خودت جابه‌جا کن و اثبات را کشف کن', grades: ['8'], badge: 'تعاملی' },
        { id: 'algebra', icon: '🔢', title: 'اثبات‌های جبری', description: 'معادلات، اتحادها و فرمول‌های مهم', grades: ['8'] },
        { id: 'vectors', icon: '🧭', title: 'بردار و مختصات', description: 'درک بردارها و جمع هندسی آن‌ها در صفحه', grades: ['8'] },
        { id: 'circle', icon: '🔵', title: 'زاویه مرکزی و محاطی در دایره', description: 'ارتباط بین زاویه‌های مرکزی و محاطی', grades: ['8'] },
        { id: 'geometry', icon: '🔺', title: 'قضایای هندسی (هم‌نهشتی و تشابه)', description: 'قضایای هم‌نهشتی، تشابه و هندسه مثلث‌ها', grades: ['8'] },
        { id: 'parallel', icon: '∥', title: 'توازی و تعامد', description: 'قوانین خطوط موازی، قاطع و زوایای متناظر و متبادل', grades: ['8'] },
        { id: 'polygonAngles', icon: '⬡', title: 'زاویه داخلی و خارجی چندضلعی', description: 'اثبات (n−2)×180° و مجموع زوایای خارجی 360°', grades: ['8'] },
        { id: 'sieve', icon: '🎲', title: 'غربال اراتستن', description: 'روش باستانی برای یافتن اعداد اول', grades: ['8'] },
    ];

    // پلاگین: اثبات‌های اختصاصی پایه ۷ و ۹ (proofs_g7.js / proofs_g9.js)
    const extraRegistry = window.ProofsExtra || { topics: [], renderers: {} };
    const allTopics = () => topics.concat(extraRegistry.topics || []);

    const speeds = { 'آهسته': 450, 'متوسط': 180, 'سریع': 45 };
    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

    /* راند ۱۳: شماره‌سنج نسخه — با هر بازشدنِ ماژول/داشبورد زیاد می‌شود تا
       انیمیشن‌های async (غربال، پخش خودکار) پس از جابه‌جایی ادامه نیابند */
    let proofEpoch = 0;

    /* راند ۱۳: رقم فارسی بدون جداکننده — قبلاً تعریف نشده بود و کاوشگریِ
       فیثاغورس در گام اول با ReferenceError از کار می‌افتاد! */
    const faNumPlain = (n) => String(n).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]);

    /* ═══ راند ۲۰: پیگیریِ تکمیل اثبات‌ها — نشانِ ✓ روی کارت‌ها + نوار پیشرفت ═══
       کاربر واقعی: /api/proofs/done | مهمان: localStorage (همان منبعی که mathlab.js می‌نویسد) */
    let doneSet = new Set();
    let doneSetPromise = null;
    function loadDoneSet(force) {
        if (doneSetPromise && !force) return doneSetPromise;
        const guest = (typeof isGuestUser === 'function') && isGuestUser();
        if (guest || typeof fetch !== 'function') {
            try { doneSet = new Set(JSON.parse(localStorage.getItem('mlProofsDone') || '[]')); }
            catch (_) { doneSet = new Set(); }
            doneSetPromise = Promise.resolve(doneSet);
            return doneSetPromise;
        }
        doneSetPromise = fetch('/api/proofs/done', { credentials: 'same-origin' })
            .then(r => r.ok ? r.json() : null)
            .then(d => { doneSet = new Set(((d && d.done) || [])); return doneSet; })
            .catch(() => { doneSet = new Set(); return doneSet; });
        return doneSetPromise;
    }
    window.addEventListener('mathlab:proof-done', (ev) => {
        const pid = ev && ev.detail && ev.detail.proofId;
        if (pid) {
            doneSet.add(pid);
            doneSetPromise = null;
            applyDoneBadges();
        }
    });
    function applyDoneBadges() {
        if (!dashboard) return;
        dashboard.querySelectorAll('.proof-card[data-module]').forEach(card => {
            if (!doneSet.has(card.dataset.module)) return;
            const h3 = card.querySelector('.proof-card-title');
            if (!h3 || h3.querySelector('.proof-card-badge--done')) return;
            const b = document.createElement('span');
            b.className = 'proof-card-badge proof-card-badge--done';
            b.textContent = '✓ کامل شد';
            h3.appendChild(b);
        });
    }

    /* راند ۲۴: کاربر سمپاد؟ — برای نمایش ماژول‌های ویژهٔ سمپاد */
    function userIsSampad() {
        try {
            const u = (typeof getCurrentUser === 'function') ? getCurrentUser() : null;
            return !!(u && (u.is_sampad === true || u.is_sampad === 1 || String(u.is_sampad) === 'true'));
        } catch (_) { return false; }
    }

    function showDashboard() {
        proofEpoch++; /* راند ۱۳: قطع انیمیشن‌های در حال اجرا */
        document.querySelectorAll('.proof-visual.canvas-fullscreen').forEach(closeCanvasFullscreen);
        container.style.display = 'none';
        dashboard.style.display = 'block';
        if (backBtn) backBtn.style.display = 'none';
        dashboard.innerHTML = '';

        /* راند ۱۱: قفل پایه — فقط محتوای پایهٔ ثبت‌نام‌شدهٔ کاربر نمایش داده می‌شود */
        const learningState = (typeof getUserAppState === 'function') ? (getUserAppState().learning || {}) : {};
        const userGrade = String(learningState.grade || (typeof getUserAppState === 'function' ? (getUserAppState().profile || {}).grade : '') || '8');
        const selectedGrade = ['7', '8', '9'].includes(userGrade) ? userGrade : '8';
        const gradeName = selectedGrade === '7' ? 'هفتم' : selectedGrade === '9' ? 'نهم' : 'هشتم';

        // نوار معرفی — بدون هیچ سوئیچ پایه؛ فقط اطلاع‌رسانی قفل پایه
        const infoBar = document.createElement('div');
        infoBar.className = 'proofs-grade-lock';
        infoBar.style.cssText = 'display:flex; gap:10px; align-items:center; flex-wrap:wrap; margin:2px 0 14px;';
        infoBar.innerHTML = `
            <span class="proofs-grade-lock__chip">🎓 پایهٔ ${gradeName}</span>
            <span class="proofs-grade-lock__hint">محتوای اثبات‌ها دقیقاً مطابق کتاب ${gradeName} — فهرست بخش‌ها به تفکیک فصل</span>
        `;
        dashboard.appendChild(infoBar);

        /* ═══ استودیوی اثبات‌ها (Milestone M3): جست‌وجو، فیلتر، نمودار SVG و ۳ حالت یادگیری ═══ */
        const studioRoot = document.createElement('div');
        studioRoot.id = 'proofs-studio-root';
        studioRoot.className = 'proofs-studio';
        studioRoot.style.margin = '0 0 16px';
        dashboard.appendChild(studioRoot);
        if (window.ProofsStudio && typeof window.ProofsStudio.mount === 'function') {
            window.ProofsStudio.mount(studioRoot);
        }

        /* ═══ راند ۳۸: چالش اثبات تعاملی — گام‌به‌گام انتخاب مرحله + hint + دلیل ═══
           داده از /api/solver/proofs/<grade> با گیت پایهٔ سمت سرور؛ آفلاین هم با
           دادهٔ تعبیه‌شده کار می‌کند. فقط محتوای پایهٔ خود کاربر. */
        const challengeHost = document.createElement('div');
        challengeHost.id = 'proof-challenge-host';
        challengeHost.style.margin = '0 0 14px';
        dashboard.appendChild(challengeHost);
        if (window.ProofsChallenge) window.ProofsChallenge.mount(challengeHost);

        /* راند ۲۱: پیشنهادهای اختصاصی معلم با AI — بالای داشبورد اثبات‌ها */
        const aiSuggest = document.createElement('div');
        aiSuggest.className = 'ai-suggest proofs-ai-suggest';
        aiSuggest.style.margin = '0 0 14px';
        dashboard.appendChild(aiSuggest);
        if (window.TeacherAI) window.TeacherAI.load(aiSuggest, 'proofs', 'اثبات‌های پایهٔ ' + gradeName);

        /* راند ۲۰: نوار پیشرفت اثبات‌های همین پایه — چندتا کامل کرده‌ای؟ */
        const progEl = document.createElement('div');
        progEl.className = 'proofs-progress';
        progEl.innerHTML = '<div class="proofs-progress__bar"><div class="proofs-progress__fill"></div></div>' +
            '<div class="proofs-progress__label">در حال بارگیری پیشرفت…</div>';
        dashboard.appendChild(progEl);
        loadDoneSet(true).then(() => {
            const allCards = [...dashboard.querySelectorAll('.proof-card[data-module]')];
            const total = allCards.length;
            const dn = allCards.filter(c => doneSet.has(c.dataset.module)).length;
            const fill = progEl.querySelector('.proofs-progress__fill');
            const lbl = progEl.querySelector('.proofs-progress__label');
            if (fill) fill.style.width = (total ? Math.round(dn / total * 100) : 0) + '%';
            if (lbl) lbl.innerHTML = dn > 0
                ? ('🌟 تاکنون <b>' + faNumPlain(dn) + ' از ' + faNumPlain(total) + '</b> اثبات این پایه را کامل کرده‌ای — ادامه بده!')
                : ('🚀 این پایه ' + faNumPlain(total) + ' اثبات تعاملی دارد — اولین را کامل کن و نشانِ ✓ را بگیر!');
            applyDoneBadges();
        });

        const gradeTopics = (t) => {
            const grades = t.grades || ['7', '8', '9'];
            return grades.includes(selectedGrade);
        };

        const makeCard = (topic) => {
            const card = document.createElement('button');
            card.className = 'proof-card';
            card.type = 'button';
            card.dataset.module = topic.id;
            card.innerHTML = `
                <span class="proof-card-icon">${topic.icon}</span>
                <div class="proof-card-body">
                    <h3 class="proof-card-title">${topic.title}${topic.badge ? ` <span class="proof-card-badge">${topic.badge}</span>` : ''}</h3>
                    <p class="proof-card-desc">${topic.description}</p>
                </div>
            `;
            card.addEventListener('click', () => openTopic(topic.id));
            return card;
        };

        const makeGroup = (title, variant, sub) => {
            const g = document.createElement('div');
            g.className = 'proofs-group' + (variant ? ' proofs-group--' + variant : '');
            g.innerHTML = `<div class="proofs-group__title">${title}</div>` +
                (sub ? `<div class="proofs-group__sub">${sub}</div>` : '');
            const grid = document.createElement('div');
            grid.className = 'proofs-group__grid';
            grid.style.cssText = 'display:grid; grid-template-columns:repeat(auto-fit,minmax(260px,1fr)); gap:16px;';
            g.appendChild(grid);
            dashboard.appendChild(g);
            return grid;
        };

        /* ═══ راند ۳۵: کاوشگرهای فعال — اولِ فهرست! ═══
           به درخواست صریح کاربر: کاوشگرها باید اول لیست باشند تا بیشتر به چشم بیایند؛
           «کاوشگری فعال فیثاغورس» (بخش تعاملی محبوب) هم حالا اولین کارت همین گروه است
           و از گروه کلاسیک حذف شد تا کارت تکراری نداشته باشیم. */
        const pythTopic = topics.find(t => t.id === 'pythLab');
        const exs = (window.MathExplore && typeof window.MathExplore.list === 'function')
            ? window.MathExplore.list(selectedGrade) : [];
        const pythIncluded = !!(pythTopic && gradeTopics(pythTopic));
        if (exs.length || pythIncluded) {
            const exGrid = makeGroup(
                '🖐️ کاوشگرهای فعال — بکش، بچرخان، خودت کشف کن (' + faNumPlain(exs.length + (pythIncluded ? 1 : 0)) + ')',
                'hero',
                'قبل از خواندن اثبات، خودت دست‌ورزی کن؛ هر کاوشگر زنده است و با کشیدن دستگیره‌ها جواب می‌دهد'
            );
            /* راند ۳۵: بخش تعاملی فیثاغورس — کارت ویژهٔ صدر گروه کاوشگرها */
            if (pythIncluded) {
                const featCard = document.createElement('button');
                featCard.className = 'proof-card proof-card--explore proof-card--pythfeat';
                featCard.type = 'button';
                featCard.dataset.module = 'pythLab';
                featCard.innerHTML = `
                    <span class="proof-card-icon">${pythTopic.icon}</span>
                    <div class="proof-card-body">
                        <h3 class="proof-card-title">${pythTopic.title}<span class="proof-card-badge proof-card-badge--pyth">تعاملی</span></h3>
                        <p class="proof-card-desc">${pythTopic.description}</p>
                    </div>`;
                featCard.addEventListener('click', () => openTopic('pythLab'));
                exGrid.appendChild(featCard);
            }
            exs.forEach(ex => {
                const card = document.createElement('button');
                card.className = 'proof-card proof-card--explore';
                card.type = 'button';
                card.dataset.module = ex.id;
                card.innerHTML = `
                    <span class="proof-card-icon">${ex.icon}</span>
                    <div class="proof-card-body">
                        <h3 class="proof-card-title">${ex.title}<span class="proof-card-badge proof-card-badge--live">زنده</span></h3>
                        <p class="proof-card-desc">${ex.desc}</p>
                    </div>`;
                card.addEventListener('click', () => openExplorer(ex.id));
                exGrid.appendChild(card);
            });
        }

        /* ۱) راند ۱۱: داشبورد — راند ۱۸: همهٔ اثبات‌های lab هر پایه نمایش داده می‌شوند. */
        /* راند ۲۰: ابزارهای کلاسیکِ «اول» (فیثاغورس/توازی/دایره/…) که کاربر خواست به پایهٔ هشتم
           برود — حالا به‌عنوان گروهِ رسمیِ «اثبات‌های تعاملی اصلی» در داشبوردِ همین پایه‌اند.
           راند ۳۵: pythLab از این گروه خارج شد — کارت صدر گروه کاوشگرهای بالای صفحه است. */
        const classicTopics = topics.filter(t => gradeTopics(t) && t.id !== 'pythLab' && t.id !== 'pythagorean');
        if (classicTopics.length) {
            const classicGrid = makeGroup('🧰 اثبات‌های تعاملی اصلی پایهٔ هشتم (' + faNumPlain(classicTopics.length) + ' ابزارِ زنده)');
            classicTopics.forEach(t => classicGrid.appendChild(makeCard(t)));
        }
        /* راند ۱۸: پیش‌بارگذاری نقشهٔ فصل→درسنامه تا کلیک کاربر آماده باشد */
        if (typeof window.ensureProofLessonMap === 'function') {
            try { window.ensureProofLessonMap(selectedGrade); } catch (_) { }
        }
        const labTopics = (extraRegistry.topics || []).filter(gradeTopics);
        /* راند ۲۴: جدا کردن ماژول‌های 🏅 سمپاد — فقط برای دانش‌آموز سمپاد */
        const isSamp = userIsSampad();
        const sampadTopics = isSamp ? labTopics.filter(t => t.sampad) : [];
        const normalLab = labTopics.filter(t => !t.sampad);
        if (normalLab.length) {
            const byChapter = new Map();
            normalLab.forEach(t => {
                const key = t.ch || 0;
                if (!byChapter.has(key)) byChapter.set(key, { ch: key, title: t.chTitle || 'فصل ' + faNumPlain(key), items: [] });
                byChapter.get(key).items.push(t);
            });
            [...byChapter.values()].sort((a, b) => a.ch - b.ch).forEach(g => {
                const grid = makeGroup('📗 ' + g.title + ' (' + faNumPlain(g.items.length) + ' اثبات)');
                g.items.forEach(t => grid.appendChild(makeCard(t)));
            });
        }
        /* راند ۲۴: گروه ویژهٔ سمپاد */
        if (sampadTopics.length) {
            const grid = makeGroup('🏅 ویژهٔ سمپاد — چالش‌های تیزهوشان (' + faNumPlain(sampadTopics.length) + ' اثبات)');
            sampadTopics.forEach(t => grid.appendChild(makeCard(t)));
        }

        if (!dashboard.querySelectorAll('.proof-card').length) {
            dashboard.insertAdjacentHTML('beforeend',
                '<p style="text-align:center; opacity:.75; padding:18px;">برای این پایه فعلاً اثباتی ثبت نشده است.</p>');
        }

        /* راند ۱۳: فرمول‌های $…$ داخل عنوان/توضیح کارت‌ها هم «رندر» شوند —
           قبلاً \times و \div خام روی کارت دیده می‌شد! */
        /* راند ۱۵: برچسب پیوند پایه‌ای + رندر KaTeX — بعد از ساخت کارت‌ها */
        tagSharedCards();
        if (window.MathLab && typeof window.MathLab.tex === 'function') {
            try { window.MathLab.tex(dashboard); } catch (_) { }
        }
    }

    async function openTopic(moduleId) {
        proofEpoch++; /* راند ۱۳: قطع انیمیشن‌های در حال اجرا */
        const pendingCrossGrade = window.__pendingProofGrade;
        window.__pendingProofGrade = null;
        /* راند ۱۵ (ایراد داور ۳): قفل پایه در نقطهٔ ورود — لینک‌های قدیمی/جست‌وجو/چت
           نمی‌توانند ماژولی از پایهٔ دیگر را باز کنند، مگر در پیش‌نمایش مستقیم از جست‌وجوی سراسری */
        const gateTopic = allTopics().find(t => t.id === moduleId);
        if (gateTopic && Array.isArray(gateTopic.grades)) {
            const learningState0 = (typeof getUserAppState === 'function') ? (getUserAppState().learning || {}) : {};
            const g0 = String(learningState0.grade || (typeof getUserAppState === 'function' ? (getUserAppState().profile || {}).grade : '') || '8');
            const allowCrossGrade = !!(pendingCrossGrade && gateTopic.grades.includes(String(pendingCrossGrade)));
            if (!allowCrossGrade && !gateTopic.grades.includes(['7', '8', '9'].includes(g0) ? g0 : '8')) {
                if (typeof showAppAlert === 'function') {
                    showAppAlert('این اثبات سرفصل کتاب پایهٔ شما نیست — محتوای هر پایه دقیقاً مطابق کتاب همان پایه است.', 'قفل پایه', 'warning');
                }
                return;
            }
            /* راند ۲۴: گیت سمپاد — اثبات‌های ویژهٔ سمپاد فقط برای سمپادی‌ها */
            if (gateTopic.sampad && !userIsSampad()) {
                if (typeof showAppAlert === 'function') {
                    showAppAlert('این اثبات ویژهٔ دانش‌آموزان سمپاد است 🏅', 'قفل سمپاد', 'warning');
                }
                return;
            }
        }
        document.querySelectorAll('.proof-visual.canvas-fullscreen').forEach(closeCanvasFullscreen);
        dashboard.style.display = 'none';
        container.style.display = 'block';
        if (backBtn) backBtn.style.display = 'inline-flex';
        container.innerHTML = '';
        loadModule(moduleId);
        attachCanvasFullscreen();
        /* راند ۱۶: حالت معلم برای تک‌تک بخش‌های اثبات — کلاسیک + پلاگین پایه ۷/۹.
           بعد از loadModule اجرا می‌شود تا توکن‌ها از HTML خام استخراج شوند. */
        if (window.ProofTeacher && typeof window.ProofTeacher.enhance === 'function') {
            try { window.ProofTeacher.enhance(container); } catch (_) { }
        }
        /* راند ۱۳: جست‌وجو در همهٔ موضوع‌ها (کلاسیک + پلاگین‌های پایه‌ای) —
           قبلاً فقط کلاسیک‌ها در تاریخ ثبت می‌شدند */
        const topic = allTopics().find(t => t.id === moduleId);
        if (typeof logActivity === 'function' && topic) {
            logActivity({
                type: 'proof',
                title: topic.title,
                detail: topic.description,
                meta: { moduleId },
            });
            if (typeof refreshHistoryPanel === 'function') refreshHistoryPanel();
        }
        if (container.scrollIntoView) container.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    // Shared canvas sizing: scales the drawing buffer to fill normal view or fullscreen.
    function fitProofCanvas(canvas, baseW, baseH) {
        const visual = canvas.closest('.proof-visual');
        const isFs = visual && visual.classList.contains('canvas-fullscreen');
        let maxW, maxH;
        if (isFs) {
            const vw = visual ? visual.clientWidth : window.innerWidth;
            const vh = visual ? visual.clientHeight : window.innerHeight;
            maxW = Math.max(280, vw - 40);
            maxH = Math.max(200, vh - 72);
        } else {
            const vw = visual ? visual.clientWidth : (canvas.parentElement?.clientWidth || baseW);
            maxW = Math.min(baseW, Math.max(280, vw - 20));
            maxH = baseH;
        }
        const ratio = baseW / baseH;
        let w = maxW;
        let h = w / ratio;
        if (h > maxH) { h = maxH; w = h * ratio; }
        w = Math.round(w);
        h = Math.round(h);
        canvas.width = w;
        canvas.height = h;
        canvas.style.width = w + 'px';
        canvas.style.height = h + 'px';
        canvas.style.maxWidth = 'none';
        canvas.style.maxHeight = 'none';
        return { scale: w / baseW, w, h };
    }

    function closeCanvasFullscreen(visual) {
        if (!visual || !visual.classList.contains('canvas-fullscreen')) return;
        visual.classList.remove('canvas-fullscreen');
        const btn = visual.querySelector('.canvas-fs-btn');
        if (btn) btn.innerHTML = '⛶ تمام‌صفحه';
        document.body.style.overflow = '';
        if (visual._fsPlaceholder && visual._fsOriginalParent) {
            visual._fsOriginalParent.insertBefore(visual, visual._fsPlaceholder);
            visual._fsPlaceholder.remove();
            visual._fsPlaceholder = null;
            visual._fsOriginalParent = null;
        }
        const canvas = visual.querySelector('canvas');
        if (canvas && canvas._proofRedraw) canvas._proofRedraw();
    }

    function openCanvasFullscreen(visual) {
        if (!visual || visual.classList.contains('canvas-fullscreen')) return;
        visual._fsOriginalParent = visual.parentElement;
        visual._fsPlaceholder = document.createComment('canvas-fs-placeholder');
        visual._fsOriginalParent.insertBefore(visual._fsPlaceholder, visual);
        document.body.appendChild(visual);
        visual.classList.add('canvas-fullscreen');
        const btn = visual.querySelector('.canvas-fs-btn');
        if (btn) btn.innerHTML = '✖ بستن';
        document.body.style.overflow = 'hidden';
        const canvas = visual.querySelector('canvas');
        if (canvas && canvas._proofRedraw) canvas._proofRedraw();
    }

    // #9 — fullscreen toggle on interactive canvases (sieve excluded per user request).
    function attachCanvasFullscreen() {
        container.querySelectorAll('.proof-visual').forEach(visual => {
            if (visual.id === 'sieveVisual') return;
            if (visual.querySelector('.canvas-fs-btn')) return;
            const canvas = visual.querySelector('canvas');
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'canvas-fs-btn';
            btn.innerHTML = '⛶ تمام‌صفحه';
            btn.addEventListener('click', () => {
                if (visual.classList.contains('canvas-fullscreen')) closeCanvasFullscreen(visual);
                else openCanvasFullscreen(visual);
            });
            visual.classList.add('has-fs-btn');
            visual.appendChild(btn);
        });
    }

    if (!window.__proofsCanvasResizeBound) {
        window.__proofsCanvasResizeBound = true;
        window.addEventListener('resize', () => {
            document.querySelectorAll('.proof-visual.canvas-fullscreen canvas').forEach(c => {
                if (c._proofRedraw) c._proofRedraw();
            });
        });
    }

    // Let Escape close an open canvas overlay first (bound once, capture phase so
    // it runs before the global fullscreen toggle and can stop it when consuming).
    if (!window.__proofsCanvasEscBound) {
        window.__proofsCanvasEscBound = true;
        document.addEventListener('keydown', e => {
            if (e.key !== 'Escape') return;
            const open = document.querySelector('.proof-visual.canvas-fullscreen');
            if (open) {
                closeCanvasFullscreen(open);
                e.stopPropagation();
                e.preventDefault();
            }
        }, true);
    }

    if (backBtn && !backBtn.dataset.proofsBackBound) {
        backBtn.dataset.proofsBackBound = '1';
        backBtn.addEventListener('click', showDashboard);
    }

    function loadModule(name) {
        // راند ۷: ماژول‌های پلاگین (پایه ۷ و ۹) اولویت دارند
        if (extraRegistry.renderers && typeof extraRegistry.renderers[name] === 'function') {
            extraRegistry.renderers[name](container);
            return;
        }
        /* راند ۱۵: کاوشگرهای فعال */
        if (name.startsWith('exp:') && window.MathExplore) {
            window.MathExplore.open(container, name.slice(4));
            return;
        }
        if (name === 'sieve') renderSieve();
        else if (name === 'pythagorean') renderPythagorean();
        else if (name === 'pythLab') renderPythLab();
        else if (name === 'algebra') renderAlgebra();
        else if (name === 'vectors') renderVectors();
        else if (name === 'circle') renderCircle();
        else if (name === 'geometry') renderGeometry();
        else if (name === 'parallel') renderParallelPerpendicular();
        else if (name === 'polygonAngles') renderPolygonAngles();
    }

    /* راند ۱۵: برچسب «پیوند با پایهٔ دیگر» برای ابزارهای مشترک بین دو پایه.
       راند ۲۰: به درخواست کاربر همهٔ ابزارهای کلاسیک فقط پایهٔ هشتم‌اند —
       پس نقشهٔ «مشترک با» دیگر خالی است و هیچ برچسبی رندر نمی‌شود. */
    const SHARED_WITH = {};
    const gradeSuffix = (id, grade) => {
        const other = SHARED_WITH[id];
        return other && other !== grade ? ` <span class="proof-card-badge proof-card-badge--link">پیوند با پایهٔ ${other}</span>` : '';
    };
    /* رندر مجدد عنوان کارت‌های مشترک با برچسب پایه */
    const tagSharedCards = () => {
        const learningState = (typeof getUserAppState === 'function') ? (getUserAppState().learning || {}) : {};
        const g = String(learningState.grade || (typeof getUserAppState === 'function' ? (getUserAppState().profile || {}).grade : '') || '8');
        dashboard.querySelectorAll('.proof-card[data-module]').forEach(card => {
            const id = card.dataset.module;
            const suf = gradeSuffix(id, g);
            const titleEl = card.querySelector('.proof-card-title');
            if (!titleEl || !suf) return;
            if (titleEl.querySelector('.proof-card-badge--link')) return;
            titleEl.insertAdjacentHTML('beforeend', suf);
        });
    };

    showDashboard();

    let pendingStudio = null;
    try {
        const rawStudio = sessionStorage.getItem('pending_proof_studio');
        if (rawStudio) {
            pendingStudio = JSON.parse(rawStudio);
            sessionStorage.removeItem('pending_proof_studio');
        }
    } catch (_) { /* ignore */ }

    if (pendingStudio && pendingStudio.id && window.ProofsStudio && typeof window.ProofsStudio.openProof === 'function') {
        requestAnimationFrame(() => window.ProofsStudio.openProof(pendingStudio.id, pendingStudio.grade));
    } else if (window.__pendingExploreId) {
        const exploreId = window.__pendingExploreId;
        window.__pendingExploreId = null;
        window.__pendingProofModule = null;
        window.__pendingProofGrade = null;
        requestAnimationFrame(() => openExplorer(exploreId));
    } else if (window.__pendingProofModule) {
        const moduleId = window.__pendingProofModule;
        window.__pendingProofModule = null;
        requestAnimationFrame(() => openTopic(moduleId));
    }

    /* راند ۱۵: بازکردن کاوشگر فعال در ظرف اثبات‌ها */
    function openExplorer(explorerId) {
        proofEpoch++;
        document.querySelectorAll('.proof-visual.canvas-fullscreen').forEach(closeCanvasFullscreen);
        dashboard.style.display = 'none';
        container.style.display = 'block';
        if (backBtn) backBtn.style.display = 'inline-flex';
        container.innerHTML = '';
        if (window.MathExplore && window.MathExplore.open(container, explorerId)) {
            attachCanvasFullscreen();
            if (typeof logActivity === 'function') {
                logActivity({ type: 'proof', title: 'کاوشگر فعال', detail: explorerId, meta: { explorerId } });
                if (typeof refreshHistoryPanel === 'function') refreshHistoryPanel();
            }
            if (container.scrollIntoView) container.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
            showDashboard();
        }
    }

    window.openProofModule = function (moduleId) {
        const id = String(moduleId || '').trim();
        if (!allTopics().some(t => t.id === id)) return false;
        openTopic(id);
        return true;
    };

    // ==================== SIEVE OF ERATOSTHENES ====================
    function renderSieve() {
        const html = `
            <div class="proof-detail-container">
                <div class="proof-header-detail">
                    <h1>🎲 غربال اراتستن</h1>
                    <p>روشی کهن و ساده برای یافتن تمام اعداد اول تا یک عدد مشخص. این الگوریتم توسط ریاضی‌دان یونانی اراتستن در قرن سوم میلادی ابداع شد.</p>
                </div>

                <div class="proof-section">
                    <h2>📖 معرفی موضوع</h2>
                    <p>عدد اول عددی طبیعی بزرگ‌تر از یک است که فقط دو مقسوم‌علیه دارد: یک و خودش. برای مثال، اعداد ۲، ۳، ۵، ۷ و ۱۱ اول هستند.</p>
                    <p>غربال اراتستن یک روش سیستمی است برای یافتن تمام اعداد اول تا حدی معین با حذف متوالی مضاعف‌های هر عدد.</p>
                </div>

                <div class="proof-section">
                    <h2>🔍 توضیح روش</h2>
                    <h3>مراحل الگوریتم:</h3>
                    <ol style="padding-right: 24px;">
                        <li>یک لیست از تمام اعداد طبیعی از ۲ تا <span class="m">n</span> نوشته شود.</li>
                        <li>اولین عدد غیر‌خط‌خورده (۲) اول است.</li>
                        <li>تمام مضاعف‌های آن (۴، ۶، ۸، ...) را خط بزنید.</li>
                        <li>به عدد غیر‌خط‌خورده بعدی برویم و مراحل ۳-۲ را تکرار کنید.</li>
                        <li>این کار تا <span class="m">√n</span> ادامه دهید.</li>
                        <li>اعداد باقی‌مانده همگی اول هستند.</li>
                    </ol>
                </div>

                <div class="proof-section">
                    <h2>🎮 تمرین تعاملی</h2>
                    <div class="proof-controls">
                        <label>حد بالایی N:</label>
                        <input id="sieveN" type="number" value="100" min="20" max="5000" style="width: 80px;">
                        <label>سرعت:</label>
                        <select id="sieveSpeed">
                            <option>آهسته</option>
                            <option selected>متوسط</option>
                            <option>سریع</option>
                        </select>
                        <button id="startSieve" class="proof-action-btn">▶️ شروع الگوریتم</button>
                    </div>
                    <div id="sieveGrid" class="sieve-grid"></div>
                    <div id="sieveStatus" class="step-description">آماده به‌کار: عدد را انتخاب کرده و شروع کنید</div>
                </div>

                <div class="proof-section">
                    <h2>🔎 بررسی عدد در غربال</h2>
                    <p>عددی بین ۲ و حد بالایی غربال انتخاب کنید تا ببینید اول است، خط خورده یا خارج از محدوده.</p>
                    <div class="proof-controls">
                        <label>عدد مورد نظر:</label>
                        <input id="sieveQueryNum" type="number" value="12" min="1" style="width: 80px;">
                        <button id="sieveQueryBtn" class="proof-action-btn">🔍 بررسی</button>
                    </div>
                    <div id="sieveQueryResult" class="step-description">عدد را وارد کرده و «بررسی» را بزنید.</div>
                </div>

                <div class="proof-section">
                    <h2>📈 رشد اعداد اول</h2>
                    <p>هرچه بازه‌ی اعداد بزرگ‌تر می‌شود، اعداد اول بیشتری پیدا می‌شود — اما نسبت آن‌ها به کل اعداد کم‌تر می‌شود. نمودار زیر تعداد اعداد اول تا هر حد را نشان می‌دهد.</p>
                    <div class="sieve-chart-wrap">
                        <canvas id="sievePrimeChart"></canvas>
                    </div>
                    <p class="sieve-chart-caption" id="sieveChartCaption"></p>
                </div>

                <div class="proof-section">
                    <h2>📝 مثال آموزشی</h2>
                    <div class="example-box">
                        <h4>مثال: یافتن اعداد اول تا ۳۰</h4>
                        <p><strong>ابتدا:</strong> لیست: ۲، ۳، ۴، ۵، ۶، ۷، ۸، ۹، ۱۰، ...، ۳۰</p>
                        <p><strong>گام ۱:</strong> عدد ۲ اول است. مضاعف‌های ۲ را حذف: ۴، ۶، ۸، ۱۰، ۱۲، ...</p>
                        <p><strong>گام ۲:</strong> عدد ۳ اول است. مضاعف‌های ۳ را حذف: ۹، ۱۵، ۲۱، ۲۷</p>
                        <p><strong>گام ۳:</strong> عدد ۵ اول است. مضاعف‌های ۵ را حذف: ۲۵</p>
                        <p><strong>نتیجه:</strong> اعداد اول: ۲، ۳، ۵، ۷، ۱۱، ۱۳، ۱۷، ۱۹، ۲۳، ۲۹</p>
                    </div>
                </div>

                <div class="proof-nav-buttons">
                    <button class="proof-back-btn" onclick="document.getElementById('proofs-back').click()">⬅️ بازگشت به فهرست</button>
                </div>
            </div>
        `;
        
        container.innerHTML = html;
        setupSieve();
    }

    function setupSieve() {
        const startBtn = document.getElementById('startSieve');
        const nInput = document.getElementById('sieveN');
        const speedSelect = document.getElementById('sieveSpeed');
        const grid = document.getElementById('sieveGrid');
        const status = document.getElementById('sieveStatus');
        const queryInput = document.getElementById('sieveQueryNum');
        const queryBtn = document.getElementById('sieveQueryBtn');
        const queryResult = document.getElementById('sieveQueryResult');
        const chartCanvas = document.getElementById('sievePrimeChart');
        const chartCaption = document.getElementById('sieveChartCaption');
        
        const speeds = { 'آهسته': 400, 'متوسط': 150, 'سریع': 30 };
        const highlightColors = [
            '#fb7185', '#38bdf8', '#f59e0b', '#8b5cf6', '#34d399', '#f472b6', '#7EC0EE', '#a855f7', '#f97316', '#22c55e'
        ];
        const primeColor = '#86efac';
        let isRunning = false;

        function hexToRgba(hex, a) {
            return `rgba(${parseInt(hex.slice(1, 3), 16)}, ${parseInt(hex.slice(3, 5), 16)}, ${parseInt(hex.slice(5, 7), 16)}, ${a})`;
        }

        function getSieveLimit() {
            return Math.max(20, Math.min(5000, parseInt(nInput.value) || 100));
        }

        function runSieveLogic(n) {
            const marked = new Uint8Array(n + 1);
            const crossOrder = new Map();
            let order = 0;
            for (let p = 2; p * p <= n; p++) {
                if (marked[p]) continue;
                for (let m = p * p; m <= n; m += p) {
                    if (!marked[m]) {
                        marked[m] = 1;
                        order++;
                        crossOrder.set(m, order);
                    }
                }
            }
            return { marked, crossOrder };
        }

        function analyzeSieveNumber(n, q) {
            if (q < 2 || q > n) {
                return {
                    kind: 'out_of_range',
                    text: `عدد ${q} خارج از محدودهٔ غربال است. فقط اعداد ۲ تا ${n} بررسی می‌شوند.`
                };
            }
            const { marked, crossOrder } = runSieveLogic(n);
            if (!marked[q]) {
                return {
                    kind: 'prime',
                    text: `عدد ${q} اول است و در غربال اراتستن خط نمی‌خورد.`
                };
            }
            const rank = crossOrder.get(q);
            return {
                kind: 'crossed',
                text: `عدد ${q}، ${rank} امین عددی است که طبق غربال اراتستن خط می‌خورد.`
            };
        }

        function drawPrimeGrowthChart() {
            if (!chartCanvas) return;
            const n = getSieveLimit();
            const ctx = chartCanvas.getContext('2d');
            const baseW = 640, baseH = 280;
            const dpr = window.devicePixelRatio || 1;
            chartCanvas.width = baseW * dpr;
            chartCanvas.height = baseH * dpr;
            chartCanvas.style.width = baseW + 'px';
            chartCanvas.style.height = baseH + 'px';
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

            const pad = { l: 52, r: 24, t: 24, b: 44 };
            const plotW = baseW - pad.l - pad.r;
            const plotH = baseH - pad.t - pad.b;

            const { marked } = runSieveLogic(n);
            const points = [];
            let primeCount = 0;
            const step = n > 800 ? Math.ceil(n / 120) : (n > 200 ? 5 : 1);
            for (let i = 2; i <= n; i++) {
                if (!marked[i]) primeCount++;
                if (i === 2 || i === n || i % step === 0) {
                    points.push({ x: i, y: primeCount });
                }
            }
            if (points[points.length - 1].x !== n) {
                points.push({ x: n, y: primeCount });
            }

            const maxY = primeCount;
            ctx.fillStyle = '#f0f9ff';
            ctx.fillRect(0, 0, baseW, baseH);

            ctx.strokeStyle = 'rgba(15, 23, 42, 0.12)';
            ctx.lineWidth = 1;
            for (let g = 0; g <= 4; g++) {
                const gy = pad.t + (plotH * g) / 4;
                ctx.beginPath();
                ctx.moveTo(pad.l, gy);
                ctx.lineTo(baseW - pad.r, gy);
                ctx.stroke();
            }

            ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(pad.l, pad.t);
            ctx.lineTo(pad.l, baseH - pad.b);
            ctx.lineTo(baseW - pad.r, baseH - pad.b);
            ctx.stroke();

            ctx.strokeStyle = '#4080C0';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            points.forEach((pt, idx) => {
                const x = pad.l + (pt.x / n) * plotW;
                const y = pad.t + plotH - (pt.y / Math.max(1, maxY)) * plotH;
                if (idx === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            });
            ctx.stroke();

            ctx.fillStyle = 'rgba(37, 99, 235, 0.12)';
            ctx.beginPath();
            points.forEach((pt, idx) => {
                const x = pad.l + (pt.x / n) * plotW;
                const y = pad.t + plotH - (pt.y / Math.max(1, maxY)) * plotH;
                if (idx === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            });
            ctx.lineTo(pad.l + plotW, baseH - pad.b);
            ctx.lineTo(pad.l, baseH - pad.b);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = '#1e3a8a';
            ctx.font = 'bold 12px Vazirmatn, Tahoma, sans-serif';
            ctx.direction = 'ltr';
            ctx.textAlign = 'center';
            ctx.fillText('0', pad.l, baseH - pad.b + 18);
            ctx.fillText(String(n), pad.l + plotW, baseH - pad.b + 18);
            ctx.textAlign = 'right';
            ctx.fillText('0', pad.l - 8, baseH - pad.b + 4);
            ctx.fillText(String(maxY), pad.l - 8, pad.t + 4);
            ctx.textAlign = 'left';
            ctx.fillText('حد بالایی (n)', pad.l + plotW / 2, baseH - 8);
            ctx.save();
            ctx.translate(14, pad.t + plotH / 2);
            ctx.rotate(-Math.PI / 2);
            ctx.textAlign = 'center';
            ctx.fillText('تعداد اعداد اول', 0, 0);
            ctx.restore();
            ctx.direction = 'inherit';

            if (chartCaption) {
                chartCaption.textContent =
                    `تا ${n}، ${primeCount} عدد اول وجود دارد (حدود ${(primeCount / n * 100).toFixed(1)}٪ از اعداد ۲ تا ${n}).`;
            }
        }

        function runSieveQuery() {
            const n = getSieveLimit();
            const q = parseInt(queryInput.value, 10);
            if (!Number.isFinite(q)) {
                queryResult.textContent = 'لطفاً یک عدد معتبر وارد کنید.';
                return;
            }
            queryInput.max = String(n);
            const info = analyzeSieveNumber(n, q);
            queryResult.textContent = info.text;
        }

        async function runSieve() {
            if (isRunning) return;
            isRunning = true;
            const epoch = proofEpoch; /* راند ۱۳: توقف پس از خروج از بخش */

            const n = getSieveLimit();
            const speed = speeds[speedSelect.value] || 150;
            // For large N a denser, smaller grid keeps everything on screen.
            grid.classList.toggle('dense', n > 400);

            // Build all cells in one pass with a fragment (fast even for 5000).
            grid.innerHTML = '';
            const cells = new Array(n + 1);
            const frag = document.createDocumentFragment();
            for (let i = 2; i <= n; i++) {
                const cell = document.createElement('div');
                cell.className = 'sieve-cell';
                cell.textContent = faNumPlain(i); /* راند ۱۳: رقم فارسی روی خانه‌ها */
                frag.appendChild(cell);
                cells[i] = cell;
            }
            grid.appendChild(frag);

            const marked = new Uint8Array(n + 1); // 0 = unmarked
            status.textContent = 'در حال اجرا...';

            // Optimised sieve: animate ONE step per prime (color the prime, then
            // all of its multiples at once) instead of sleeping per multiple, so
            // even N = 5000 finishes in a few visible, smooth passes.
            for (let p = 2; p * p <= n; p++) {
                if (marked[p]) continue;
                const color = highlightColors[(p - 2) % highlightColors.length];
                const cp = cells[p];
                if (cp) {
                    cp.classList.add('prime');
                    cp.style.background = 'rgba(52, 211, 153, 0.24)';
                    cp.style.borderColor = 'rgba(52, 211, 153, 0.55)';
                    cp.style.color = primeColor;
                }
                const bg = hexToRgba(color, 0.28);
                for (let m = p * p; m <= n; m += p) {
                    if (!marked[m]) {
                        marked[m] = 1;
                        const cm = cells[m];
                        if (cm) {
                            cm.classList.add('multiple');
                            cm.style.background = bg;
                            cm.style.borderColor = color;
                            cm.style.color = '#f8fafc';
                        }
                    }
                }
                await sleep(speed);
                /* راند ۱۳: اگر کاربر بخش را ترک کرده، انیمیشن را رها کن */
                if (epoch !== proofEpoch) { isRunning = false; return; }
            }

            // Everything still unmarked is prime.
            const primes = [];
            for (let i = 2; i <= n; i++) {
                if (!marked[i]) {
                    primes.push(i);
                    const ci = cells[i];
                    if (ci && !ci.classList.contains('prime')) {
                        ci.classList.add('prime');
                        ci.style.background = 'rgba(52, 211, 153, 0.24)';
                        ci.style.borderColor = 'rgba(52, 211, 153, 0.55)';
                        ci.style.color = primeColor;
                    }
                }
            }

            status.textContent = `✓ تکمیل! ${primes.length} عدد اول تا ${n}. نمونه: ${primes.slice(0, 15).join('، ')}…`;
            isRunning = false;
            drawPrimeGrowthChart();
        }

        startBtn.addEventListener('click', runSieve);
        queryBtn.addEventListener('click', runSieveQuery);
        queryInput.addEventListener('keydown', e => { if (e.key === 'Enter') runSieveQuery(); });
        nInput.addEventListener('change', () => {
            queryInput.max = String(getSieveLimit());
            drawPrimeGrowthChart();
        });
        queryInput.max = String(getSieveLimit());
        drawPrimeGrowthChart();
    }

    // ==================== PYTHAGOREAN LABORATORY ====================
    function renderPythagorean() {
        const html = `
            <div class="proof-detail-container">
                <div class="proof-header-detail">
                    <h1>🧪 آزمایشگاه فیثاغورس</h1>
                    <p>آزمایشگاهی برای کشف دلایل هندسی قضیه فیثاغورس با انیمیشن، گام‌های آموزشی و تعامل بصری.</p>
                </div>

                <div class="proof-section">
                    <h2>🔬 انتخاب اثبات</h2>
                    <p class="pyth-intro-text">قضیه فیثاغورس می‌گوید: در هر مثلث قائم‌الزاویه، مساحت مربع روی وتر (c²) برابر مجموع مساحت مربع‌های روی دو ساق (a² + b²) است. هر روش زیر همان ایده را با یک دید هندسی متفاوت نشان می‌دهد.</p>
                    <div class="proof-controls" style="justify-content: space-between; align-items: center;">
                        <label>روش اثبات:</label>
                        <select id="pythProofType" style="min-width: 240px;">
                            <option value="classic">① جابجایی مربع‌ها (گارفیلد)</option>
                            <option value="four-triangles">② چهار مثلث در مربع c² (بهاسکارا)</option>
                            <option value="similarity">③ تشابه مثلث‌ها (ارتفاع)</option>
                            <option value="decomposition">④ مربع روی هر ضلع (اقلیدس)</option>
                        </select>
                        <label>سرعت:</label>
                        <select id="pythSpeed">
                            <option>آهسته</option>
                            <option selected>متوسط</option>
                            <option>سریع</option>
                        </select>
                    </div>
                    <p id="pythProofDesc" class="pyth-proof-desc"></p>
                    <div class="pyth-legend">
                        <span class="pyth-legend-item"><i class="pyth-legend-swatch pyth-legend-swatch--a"></i><span class="mixed-line"><span class="mixed-fa">ساق و مربع</span><span class="mixed-math"><span class="m">a</span> و <span class="m">a²</span></span></span></span>
                        <span class="pyth-legend-item"><i class="pyth-legend-swatch pyth-legend-swatch--b"></i><span class="mixed-line"><span class="mixed-fa">ساق و مربع</span><span class="mixed-math"><span class="m">b</span> و <span class="m">b²</span></span></span></span>
                        <span class="pyth-legend-item"><i class="pyth-legend-swatch pyth-legend-swatch--c"></i><span class="mixed-line"><span class="mixed-fa">وتر و مربع</span><span class="mixed-math"><span class="m">c</span> و <span class="m">c²</span></span></span></span>
                        <span class="pyth-legend-item"><i class="pyth-legend-swatch pyth-legend-swatch--tri"></i><span class="mixed-fa">مثلث‌های قائم</span></span>
                    </div>
                    <div class="proof-controls" style="justify-content: flex-start; flex-wrap: wrap; gap: 12px;">
                        <button id="pythStart" class="proof-action-btn">▶️ شروع</button>
                        <button id="pythPause" class="proof-action-btn">⏸️ توقف</button>
                        <button id="pythNext" class="proof-action-btn">⏭️ مرحله بعد</button>
                        <button id="pythFull" class="proof-action-btn">🎬 نمایش کامل</button>
                        <button id="pythReset" class="proof-action-btn">🔄 بازنشانی</button>
                    </div>
                </div>

                <div class="proof-visual" id="pythVisual" style="min-height: 540px;">
                    <canvas id="pythCanvas" style="max-width: 100%; height: auto; display: block; margin: 0 auto;"></canvas>
                </div>

                <div id="pythNarration" class="pyth-narration">
                    <div class="pyth-narration__head">
                        <span class="pyth-narration__badge">توضیح مرحله</span>
                        <span id="pythNarrationMethod" class="pyth-narration__method"></span>
                    </div>
                    <div class="pyth-progress-wrap" aria-hidden="true">
                        <div id="pythProgress" class="pyth-progress-bar"></div>
                    </div>
                    <p id="pythStepTitle" class="pyth-step-title"></p>
                    <div id="pythDescription" class="pyth-narration__body"></div>
                </div>

                <div class="proof-section proof-symbols">
                    <div class="proof-controls" style="justify-content: space-between; flex-wrap: wrap; gap: 12px;">
                        <div><strong>وتر: c = </strong><span id="pythParamC">√(a² + b²)</span></div>
                        <div id="pythStepLabel" style="font-weight: 700;"></div>
                    </div>
                    <div id="pythFormula" class="formula-box">a² + b² = c²</div>
                    <p id="pythIdeaBox" class="pyth-idea-box"></p>
                </div>

                <div class="proof-section">
                    <h2>🎯 پارامترهای تعاملی</h2>
                    <div class="proof-controls">
                        <label>a:</label>
                        <input id="pythParamA" type="range" min="2" max="8" value="3" step="0.5" style="width: 120px;">
                        <span id="pythParamAVal">3.0</span>
                        <label>b:</label>
                        <input id="pythParamB" type="range" min="2" max="8" value="4" step="0.5" style="width: 120px;">
                        <span id="pythParamBVal">4.0</span>
                    </div>
                </div>

                <div class="proof-section">
                    <h2>📖 چرا این قضیه درست است؟</h2>
                    <div class="example-box pyth-summary-box">
                        <p><strong>ایده مشترک همه اثبات‌ها:</strong> مساحت شکل‌ها با جابه‌جایی قطعات عوض نمی‌شود — فقط چیدمان آن‌ها تغییر می‌کند.</p>
                        <p>وقتی ثابت کردیم مساحت <span class="m">c²</span> برابر مجموع <span class="m">a² + b²</span> است، یعنی <span class="m">a² + b² = c²</span>.</p>
                        <p class="pyth-tip">💡 با اسلایدرهای <span class="m">a</span> و <span class="m">b</span> بازی کنید؛ اعداد پایین صفحه همیشه برابری را با مقادیر واقعی نشان می‌دهند.</p>
                    </div>
                </div>

                <div class="proof-nav-buttons">
                    <button class="proof-back-btn" onclick="document.getElementById('proofs-back').click()">⬅️ بازگشت به فهرست</button>
                </div>
            </div>
        `;
        
        container.innerHTML = html;
        setupPythagorean();
    }

    function setupPythagorean() {
        const canvas = document.getElementById('pythCanvas');
        const ctx = canvas.getContext('2d');
        const proofSelect = document.getElementById('pythProofType');
        const speedSelect = document.getElementById('pythSpeed');
        const startBtn = document.getElementById('pythStart');
        const pauseBtn = document.getElementById('pythPause');
        const nextBtn = document.getElementById('pythNext');
        const fullBtn = document.getElementById('pythFull');
        const resetBtn = document.getElementById('pythReset');
        const descDiv = document.getElementById('pythDescription');
        const narrationDiv = document.getElementById('pythNarration');
        const narrationMethod = document.getElementById('pythNarrationMethod');
        const formulaDiv = document.getElementById('pythFormula');
        const stepLabel = document.getElementById('pythStepLabel');
        const paramAInput = document.getElementById('pythParamA');
        const paramBInput = document.getElementById('pythParamB');
        const paramAVal = document.getElementById('pythParamAVal');
        const paramBVal = document.getElementById('pythParamBVal');
        const paramCVal = document.getElementById('pythParamC');
        const proofDescEl = document.getElementById('pythProofDesc');
        const stepTitleEl = document.getElementById('pythStepTitle');
        const progressEl = document.getElementById('pythProgress');
        const ideaBoxEl = document.getElementById('pythIdeaBox');

        const proofDescriptions = {
            classic: '۴ مثلث هم‌اندازه را در یک مربع بزرگ (a+b) می‌چینیم. با جابه‌جایی مثلث‌ها، مربع c² به دو مربع a² و b² تبدیل می‌شود — پس مساحت‌ها برابرند.',
            'four-triangles': 'مربعی به ضلع c داریم. با چیدن ۴ مثلث قائم داخل آن، یک مربع کوچک (b−a)² باقی می‌ماند. از جمع مساحت‌ها به c² = a² + b² می‌رسیم.',
            similarity: 'از زاویهٔ قائمه، ارتفاعی به وتر می‌کشیم. سه مثلث متشابه می‌سازیم و با نسبت اضلاع ثابت، رابطه a² + b² = c² را اثبات می‌کنیم.',
            decomposition: 'روی هر ضلع مثلث یک مربع می‌کشیم. مساحت دو مربع روی ساق‌ها دقیقاً برابر مساحت مربع روی وتر است.'
        };

        const proofIdeas = {
            classic: 'مساحت مربع بزرگ ثابت است؛ فقط چیدمان قطعات عوض می‌شود.',
            'four-triangles': 'c² = مساحت ۴ مثلث + مربع وسط',
            similarity: 'از تشابه: a²/c = p و b²/c = q → a²+b² = c(p+q) = c²',
            decomposition: 'مساحت‌ها جابه‌جا می‌شوند، نه تغییر می‌کنند.'
        };

        const BASE_W = 760;
        const BASE_H = 600;
        let WIDTH = BASE_W;
        let HEIGHT = BASE_H;
        let lastProgress = 0;
        let showNarration = false;
        const speeds = { 'آهسته': 1100, 'متوسط': 650, 'سریع': 300 };

        // Triangle palette (kept consistent with the original graphic style)
        const triFill = ['rgba(174, 208, 234, 0.42)', 'rgba(99,102,241,0.42)', 'rgba(168,85,247,0.42)', 'rgba(244,114,182,0.42)'];
        const triStroke = ['#5AA8D8', '#6366f1', '#a855f7', '#f472b6'];

        const state = {
            a: 3,
            b: 4,
            c: 5,
            step: 0,
            playing: false,
            runId: 0,
            activeFrame: null,
            currentProof: 'classic'
        };

        // ---------------------------------------------------------------
        // Low level drawing helpers
        // ---------------------------------------------------------------
        function poly(points, fill, stroke, lw = 2, alpha = 1) {
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.beginPath();
            ctx.moveTo(points[0].x, points[0].y);
            for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
            ctx.closePath();
            if (fill) { ctx.fillStyle = fill; ctx.fill(); }
            if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
            ctx.restore();
        }

        function box(x, y, w, h, fill, stroke, lw = 2, alpha = 1) {
            ctx.save();
            ctx.globalAlpha = alpha;
            if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); }
            if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.strokeRect(x, y, w, h); }
            ctx.restore();
        }

        function seg(x1, y1, x2, y2, color, lw = 2, dash = null) {
            ctx.save();
            if (dash) ctx.setLineDash(dash);
            ctx.strokeStyle = color;
            ctx.lineWidth = lw;
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();
            ctx.restore();
        }

        function dot(x, y, r, color) {
            ctx.fillStyle = color;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, 2 * Math.PI);
            ctx.fill();
        }

        function label(text, x, y, align = 'center', fontSize = 16, color = '#dbeafe') {
            ctx.fillStyle = color;
            ctx.font = `bold ${fontSize}px Vazirmatn, Tahoma, sans-serif`;
            ctx.textAlign = align;
            ctx.textBaseline = 'middle';
            ctx.fillText(text, x, y);
            ctx.textBaseline = 'alphabetic';
        }

        function centroid(pts) {
            let x = 0, y = 0;
            pts.forEach(p => { x += p.x; y += p.y; });
            return { x: x / pts.length, y: y / pts.length };
        }

        function lerp(p, q, t) { return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }; }

        // Small right-angle marker at corner R, oriented towards points U and V
        function rightAngle(R, U, V, size, color) {
            const u = unit(R, U);
            const v = unit(R, V);
            const p1 = { x: R.x + u.x * size, y: R.y + u.y * size };
            const p2 = { x: R.x + u.x * size + v.x * size, y: R.y + u.y * size + v.y * size };
            const p3 = { x: R.x + v.x * size, y: R.y + v.y * size };
            ctx.save();
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.lineTo(p3.x, p3.y);
            ctx.stroke();
            ctx.restore();
        }

        function unit(from, to) {
            const dx = to.x - from.x;
            const dy = to.y - from.y;
            const len = Math.hypot(dx, dy) || 1;
            return { x: dx / len, y: dy / len };
        }

        // Step narration — rendered in the HTML box below the canvas (not on canvas).
        function mixMath(text) {
            return text.replace(/([0-9]+(?:\.[0-9]+)?|[a-z](?:²|³)?|√[^،\s]+|\([^)]+\)|[+\-×·=]+)/gi, (m) => {
                if (/[\u0600-\u06FF]/.test(m)) return m;
                return `<span class="m">${m}</span>`;
            });
        }

        function panel(lines) {
            if (!lines || !lines.length || !descDiv || !narrationDiv) return;
            narrationDiv.hidden = false;
            const proof = getCurrentProof();
            if (narrationMethod) narrationMethod.textContent = proof.title;
            descDiv.innerHTML = lines.map(line => {
                let cls = 'pyth-narration__line';
                if (line.accent) cls += ' pyth-narration__line--accent';
                if (line.strong) cls += ' pyth-narration__line--strong';
                if (line.tip) cls += ' pyth-narration__line--tip';
                const content = line.html || mixMath(line.text);
                return `<p class="${cls}">${content}</p>`;
            }).join('');
        }

        function hideNarration() {
            if (descDiv) descDiv.innerHTML = '';
        }

        function drawStepOverlay() {
            const proof = getCurrentProof();
            const step = proof.steps[state.step];
            ctx.save();
            ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
            roundRect(ctx, 14, 14, 248, 44, 10);
            ctx.fill();
            ctx.strokeStyle = 'rgba(174, 208, 234, 0.5)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
            label(`مرحله ${state.step + 1} از ${proof.steps.length}`, 138, 38, 'center', 15, '#e2e8f0');
            ctx.restore();
        }

        function roundRect(c, x, y, w, h, r) {
            c.beginPath();
            c.moveTo(x + r, y);
            c.arcTo(x + w, y, x + w, y + h, r);
            c.arcTo(x + w, y + h, x, y + h, r);
            c.arcTo(x, y + h, x, y, r);
            c.arcTo(x, y, x + w, y, r);
            c.closePath();
        }

        // ===============================================================
        // PROOF 1 - Square rearrangement  (outer square (a+b)^2)
        // ===============================================================
        function classicGeom() {
            const a = state.a, b = state.b, s = a + b;
            const scale = Math.min(330 / s, 46);
            const L = s * scale;
            const X = (WIDTH - L) / 2, Y = 110;
            return {
                a, b, c: state.c, scale, L, X, Y,
                P0: { x: X, y: Y },
                P1: { x: X + L, y: Y },
                P2: { x: X + L, y: Y + L },
                P3: { x: X, y: Y + L },
                T: { x: X + a * scale, y: Y },
                R: { x: X + L, y: Y + a * scale },
                Bt: { x: X + b * scale, y: Y + L },
                Lt: { x: X, y: Y + b * scale }
            };
        }

        function drawArrangementInner(g, alpha) {
            // four triangles around a tilted c^2 square inside the (a+b)^2 square
            box(g.X, g.Y, g.L, g.L, 'rgba(255,255,255,0.05)', 'rgba(174, 208, 234, 0.85)', 2, alpha);
            const tris = [
                [g.P0, g.T, g.Lt],
                [g.P1, g.R, g.T],
                [g.P2, g.Bt, g.R],
                [g.P3, g.Lt, g.Bt]
            ];
            tris.forEach((t, i) => poly(t, triFill[i], triStroke[i], 2, alpha));
            const inner = [g.T, g.R, g.Bt, g.Lt];
            poly(inner, 'rgba(34,197,94,0.22)', '#22c55e', 2, alpha);
            if (alpha > 0.55) {
                const cen = centroid(inner);
                label('c²', cen.x, cen.y, 'center', 18, '#dcfce7');
            }
        }

        function drawArrangementSplit(g, alpha) {
            // four triangles regrouped into two rectangles, leaving a^2 and b^2 squares
            const a = g.a, b = g.b, sc = g.scale;
            box(g.X, g.Y, g.L, g.L, 'rgba(255,255,255,0.05)', 'rgba(174, 208, 234, 0.85)', 2, alpha);
            // a^2 square (top-left)
            box(g.X, g.Y, a * sc, a * sc, 'rgba(174, 208, 234, 0.30)', '#5AA8D8', 2, alpha);
            // b^2 square (bottom-right)
            box(g.X + a * sc, g.Y + a * sc, b * sc, b * sc, 'rgba(99,102,241,0.30)', '#6366f1', 2, alpha);
            // top-right rectangle = two triangles
            const trRect = [
                { x: g.X + a * sc, y: g.Y },
                { x: g.X + g.L, y: g.Y },
                { x: g.X + g.L, y: g.Y + a * sc },
                { x: g.X + a * sc, y: g.Y + a * sc }
            ];
            poly(trRect, 'rgba(168,85,247,0.30)', '#a855f7', 1.5, alpha);
            seg(trRect[0].x, trRect[0].y, trRect[2].x, trRect[2].y, '#a855f7', 1.5);
            // bottom-left rectangle = two triangles
            const blRect = [
                { x: g.X, y: g.Y + a * sc },
                { x: g.X + a * sc, y: g.Y + a * sc },
                { x: g.X + a * sc, y: g.Y + g.L },
                { x: g.X, y: g.Y + g.L }
            ];
            poly(blRect, 'rgba(244,114,182,0.30)', '#f472b6', 1.5, alpha);
            seg(blRect[0].x, blRect[0].y, blRect[2].x, blRect[2].y, '#f472b6', 1.5);
            if (alpha > 0.55) {
                label('a²', g.X + a * sc / 2, g.Y + a * sc / 2, 'center', 18, '#dbeafe');
                label('b²', g.X + a * sc + b * sc / 2, g.Y + a * sc + b * sc / 2, 'center', 18, '#dbeafe');
            }
        }

        function drawClassicIntro() {
            const a = state.a, b = state.b, c = state.c;
            const sc = Math.min(300 / Math.max(a, b), 48);
            const O = { x: (WIDTH - a * sc) / 2, y: 440 };
            const A = { x: O.x + a * sc, y: O.y };
            const C = { x: O.x, y: O.y - b * sc };
            poly([O, A, C], 'rgba(174, 208, 234, 0.30)', '#7EC0EE', 2.5);
            rightAngle(O, A, C, 16, '#A8D8F5');
            label('a', (O.x + A.x) / 2, O.y + 22, 'center', 17, '#dbeafe');
            label('b', O.x - 20, (O.y + C.y) / 2, 'center', 17, '#dbeafe');
            label('c', (A.x + C.x) / 2 + 14, (A.y + C.y) / 2 - 14, 'center', 17, '#a5b4fc');
            panel([
                { text: 'این یک مثلث قائم‌الزاویه است — زاویهٔ ۹۰° در گوشهٔ پایین راست.', strong: true },
                { text: 'ضلع افقی = a ، ضلع عمودی = b ، وتر (مورب) = c' },
                { text: `با a=${a} و b=${b} داریم c = √(a²+b²) ≈ ${c.toFixed(2)}`, accent: true },
                { text: 'هدف: ثابت کنیم مساحت مربع روی c برابر مجموع مساحت مربع‌های روی a و b است.' }
            ]);
        }

        function drawClassicSquare() {
            const g = classicGeom();
            drawArrangementInner(g, 1);
            label('(a+b)²', g.X + g.L / 2, g.Y - 16, 'center', 16, '#a5b4fc');
            panel([
                { text: 'یک مربع بزرگ به ضلع (a+b) رسم کردیم — مساحتش (a+b)² است.', strong: true },
                { text: 'داخل آن ۴ مثلث رنگی (هر کدام مساحت ½ab) و یک مربع سبز مورب قرار دارد.' },
                { text: 'ضلع مربع سبز = c  →  مساحتش c²', accent: true },
                { text: 'پس: (a+b)² = c² + 4×(½ab) = c² + 2ab' }
            ]);
        }

        function drawClassicTransition(ctx_, a, b, c, progress) {
            const g = classicGeom();
            drawArrangementInner(g, 1 - progress);
            drawArrangementSplit(g, progress);
            panel([
                { text: 'حالا همان ۴ مثلث را جابه‌جا می‌کنیم — مساحت هر مثلث عوض نمی‌شود!', strong: true },
                { text: 'مربع c² ناپدید می‌شود و به جای آن دو مربع آبی a² و بنفش b² دیده می‌شوند.' },
                { text: 'چون مساحت کل مربع بزرگ ثابت است → c² = a² + b²', accent: true }
            ]);
        }

        function drawClassicResult() {
            const g = classicGeom();
            drawArrangementSplit(g, 1);
            label('(a+b)²', g.X + g.L / 2, g.Y - 16, 'center', 16, '#a5b4fc');
            panel([
                { text: 'از چیدمان اول: (a+b)² = c² + 2ab', strong: true },
                { text: 'از چیدمان دوم: (a+b)² = a² + b² + 2ab' },
                { text: '۲ab از هر دو طرف حذف می‌شود → c² = a² + b² ✓', accent: true },
                { text: `${(state.a*state.a).toFixed(1)} + ${(state.b*state.b).toFixed(1)} = ${(state.c*state.c).toFixed(1)}`, strong: true }
            ]);
        }

        // ===============================================================
        // PROOF 2 - Four right triangles (pinwheel, outer square c^2)
        // ===============================================================
        function fourGeom() {
            const a = state.a, b = state.b, c = state.c;
            const scale = Math.min(300 / c, 58);
            const L = c * scale;
            const X = (WIDTH - L) / 2, Y = 130;
            const corners = [
                { x: X, y: Y },
                { x: X + L, y: Y },
                { x: X + L, y: Y + L },
                { x: X, y: Y + L }
            ];
            const center = { x: X + L / 2, y: Y + L / 2 };
            const W = [];
            for (let i = 0; i < 4; i++) {
                const P = corners[i];
                const N = corners[(i + 1) % 4];
                const u = unit(P, N);
                const mid = { x: (P.x + N.x) / 2, y: (P.y + N.y) / 2 };
                const n = unit(mid, center);
                W.push({
                    x: P.x + u.x * (b * b / c) * scale + n.x * (a * b / c) * scale,
                    y: P.y + u.y * (b * b / c) * scale + n.y * (a * b / c) * scale
                });
            }
            return { a, b, c, scale, L, X, Y, corners, W };
        }

        function drawFourIntro() {
            const g = fourGeom();
            box(g.X, g.Y, g.L, g.L, 'rgba(34,197,94,0.16)', '#22c55e', 2);
            label('c²', g.X + g.L / 2, g.Y + g.L / 2, 'center', 22, '#dcfce7');
            panel([
                { text: 'مربع سبز = وتر c  →  مساحت کل آن c² است.', strong: true },
                { text: `مثلاً با c ≈ ${state.c.toFixed(2)} داریم c² ≈ ${(state.c * state.c).toFixed(1)}`, accent: true },
                { text: 'قدم بعد: ۴ مثلث قائم (ساق‌های a و b) را داخل این مربع می‌چینیم.' }
            ]);
        }

        function drawFourDissect(ctx_, a, b, c, progress) {
            const g = fourGeom();
            box(g.X, g.Y, g.L, g.L, 'rgba(34,197,94,0.10)', '#22c55e', 2);
            const tris = [
                [g.corners[0], g.corners[1], g.W[0]],
                [g.corners[1], g.corners[2], g.W[1]],
                [g.corners[2], g.corners[3], g.W[2]],
                [g.corners[3], g.corners[0], g.W[3]]
            ];
            tris.forEach((t, i) => poly(t, triFill[i], triStroke[i], 2, progress));
            poly(g.W, 'rgba(250,204,21,0.28)', '#facc15', 2, progress);
            if (progress > 0.6) {
                const cen = centroid(g.W);
                if (Math.abs(g.b - g.a) > 0.05) label('(b−a)²', cen.x, cen.y, 'center', 14, '#fef9c3');
            }
            panel([
                { text: '۴ مثلث رنگی (هر کدام مساحت ½ab) در گوشه‌های مربع c² چیده شدند.', strong: true },
                { text: 'در وسط یک مربع زرد کوچک باقی می‌ماند — ضلعش |b−a| است.', accent: true },
                { text: `مساحت زرد = (b−a)² = ${Math.pow(Math.abs(g.b - g.a), 2).toFixed(1)}` },
                { text: 'پس: c² = ۴×(½ab) + (b−a)²' }
            ]);
        }

        function drawFourEquation() {
            drawFourDissect(ctx, state.a, state.b, state.c, 1);
            panel([
                { text: 'معادلهٔ مساحت: c² = 4×(½ab) + (b−a)²', strong: true },
                { text: 'ساده می‌کنیم: c² = 2ab + (b−a)²', accent: true },
                { text: 'حالا (b−a)² را باز می‌کنیم: b² − 2ab + a²' },
                { text: '۲ab با −۲ab خنثی می‌شود → c² = a² + b²' }
            ]);
        }

        function drawFourResult() {
            drawFourDissect(ctx, state.a, state.b, state.c, 1);
            panel([
                { text: 'جمع جبری: c² = 2ab + a² − 2ab + b²', strong: true },
                { text: 'c² = a² + b² ✓', accent: true },
                { text: `${(state.c*state.c).toFixed(1)} = ${(state.a*state.a).toFixed(1)} + ${(state.b*state.b).toFixed(1)}`, strong: true }
            ]);
        }

        // ===============================================================
        // PROOF 3 - Similar triangles (altitude to the hypotenuse)
        // ===============================================================
        function similarityGeom() {
            const a = state.a, b = state.b, c = state.c;
            const sc = Math.min(270 / Math.max(a, b), 48);
            // Right angle at B, leg a = BA (horizontal), leg b = BC (vertical)
            const B = { x: (WIDTH - a * sc) / 2, y: 440 };
            const A = { x: B.x + a * sc, y: B.y };
            const C = { x: B.x, y: B.y - b * sc };
            // Foot of the altitude from B onto hypotenuse AC : H = A + (a^2/c^2)(C-A)
            const t = (a * a) / (c * c);
            const H = { x: A.x + (C.x - A.x) * t, y: A.y + (C.y - A.y) * t };
            return { a, b, c, sc, A, B, C, H };
        }

        function drawSimilarityBase(g) {
            poly([g.A, g.B, g.C], 'rgba(99,102,241,0.28)', '#A8D8F5', 2.5);
            rightAngle(g.B, g.A, g.C, 16, '#c7d2fe');
            label('a', (g.A.x + g.B.x) / 2, g.B.y + 22, 'center', 16, '#dbeafe');
            label('b', g.B.x - 20, (g.B.y + g.C.y) / 2, 'center', 16, '#dbeafe');
            label('c', (g.A.x + g.C.x) / 2 + 14, (g.A.y + g.C.y) / 2 - 12, 'center', 16, '#a5b4fc');
        }

        function drawSimilarityIntro() {
            drawSimilarityBase(similarityGeom());
            panel([
                { text: 'مثلث قائم ABC — زاویهٔ ۹۰° در B.', strong: true },
                { text: 'ساق افقی BA = a ، ساق عمودی BC = b ، وتر AC = c' },
                { text: 'قدم بعد: از B ارتفاع BH به وتر می‌کشیم — وتر به دو قطعه p و q تقسیم می‌شود.' }
            ]);
        }

        function drawSimilarityAltitude() {
            const g = similarityGeom();
            drawSimilarityBase(g);
            seg(g.B.x, g.B.y, g.H.x, g.H.y, '#f472b6', 2, [6, 5]);
            rightAngle(g.H, g.A, g.B, 12, '#f9a8d4');
            dot(g.H.x, g.H.y, 4, '#f472b6');
            label('H', g.H.x + 12, g.H.y - 10, 'center', 14, '#fbcfe8');
            label('h', (g.B.x + g.H.x) / 2 + 10, (g.B.y + g.H.y) / 2, 'center', 14, '#fbcfe8');
            panel([
                { text: 'خط صورتی BH عمود بر وتر AC است (نماد ⊥).', strong: true },
                { text: 'وتر به دو بخش تقسی شد:', accent: true },
                { text: `p (نزدیک A) ≈ ${((g.a*g.a)/g.c).toFixed(2)}  +  q (نزدیک C) ≈ ${((g.b*g.b)/g.c).toFixed(2)} = c` },
                { text: 'این دو بخش در مراحل بعد برای اثبات کلیدی هستند.' }
            ]);
        }

        function drawSimilaritySimilar() {
            const g = similarityGeom();
            drawSimilarityBase(g);
            seg(g.B.x, g.B.y, g.H.x, g.H.y, '#f472b6', 2, [6, 5]);
            dot(g.H.x, g.H.y, 4, '#f472b6');
            // highlight the two sub-triangles
            poly([g.A, g.B, g.H], 'rgba(174, 208, 234, 0.30)', '#7EC0EE', 1.5);
            poly([g.B, g.C, g.H], 'rgba(34,197,94,0.26)', '#34d399', 1.5);
            label('p', (g.A.x + g.H.x) / 2, (g.A.y + g.H.y) / 2 + 14, 'center', 14, '#bfdbfe');
            label('q', (g.C.x + g.H.x) / 2 - 12, (g.C.y + g.H.y) / 2, 'center', 14, '#bbf7d0');
            panel([
                { text: 'سه مثلث △ABC ، △ABH و △CBH هم‌شکل (متشابه) هستند.', strong: true },
                { text: 'چرا؟ زاویهٔ قائمه + یک زاویهٔ مشترک → بقیهٔ زوایا برابرند.', accent: true },
                { text: 'در مثلث‌های متشابه، نسبت اضلاع متناظر ثابت است — این پایهٔ اثبات ماست.' }
            ]);
        }

        function drawSimilarityAlgebra() {
            const g = similarityGeom();
            drawSimilaritySimilar();
            const p = (g.a * g.a) / g.c;
            const q = (g.b * g.b) / g.c;
            panel([
                { text: 'از △ABC ~ △ABH:  a/c = p/a  →  a² = c·p', strong: true },
                { text: `a² ≈ ${(g.a*g.a).toFixed(1)} = c×p ≈ ${g.c.toFixed(2)}×${p.toFixed(2)}`, accent: true },
                { text: 'از △ABC ~ △CBH:  b/c = q/b  →  b² = c·q', strong: true },
                { text: `b² ≈ ${(g.b*g.b).toFixed(1)} = c×q ≈ ${g.c.toFixed(2)}×${q.toFixed(2)}`, accent: true }
            ]);
        }

        function drawSimilarityResult() {
            drawSimilaritySimilar();
            panel([
                { text: 'دو رابطه را جمع می‌کنیم: a² + b² = c·p + c·q', strong: true },
                { text: 'عامل c را می‌گیریم: a² + b² = c·(p + q)', accent: true },
                { text: 'چون p + q = c (کل وتر) → a² + b² = c² ✓', strong: true }
            ]);
        }

        // ===============================================================
        // PROOF 4 - Squares on the sides of the right triangle (Euclid)
        // ===============================================================
        function decompositionGeom() {
            const a = state.a, b = state.b, c = state.c;
            // Build in unit coordinates (right angle at B), then scale/translate to fit.
            const Bu = { x: 0, y: 0 };
            const Au = { x: -a, y: 0 };   // leg a along -x
            const Cu = { x: 0, y: -b };   // leg b along -y
            const sqAu = [Au, Bu, { x: 0, y: a }, { x: -a, y: a }];              // square on leg a (downward)
            const sqBu = [Cu, Bu, { x: b, y: 0 }, { x: b, y: -b }];             // square on leg b (rightward)
            const n = { x: -b / c, y: -a / c };                                 // outward normal of hypotenuse AC
            const sqCu = [Au, Cu, { x: Cu.x + n.x * c, y: Cu.y + n.y * c }, { x: Au.x + n.x * c, y: Au.y + n.y * c }];
            const all = [Au, Bu, Cu, ...sqAu, ...sqBu, ...sqCu];
            let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
            all.forEach(p => { minx = Math.min(minx, p.x); miny = Math.min(miny, p.y); maxx = Math.max(maxx, p.x); maxy = Math.max(maxy, p.y); });
            const tw = 440, th = 360, ty0 = 80, tx0 = (WIDTH - tw) / 2;
            const sc = Math.min(tw / (maxx - minx), th / (maxy - miny));
            const offx = tx0 + (tw - (maxx - minx) * sc) / 2 - minx * sc;
            const offy = ty0 + (th - (maxy - miny) * sc) / 2 - miny * sc;
            const T = p => ({ x: offx + p.x * sc, y: offy + p.y * sc });
            return {
                a, b, c, sc,
                A: T(Au), B: T(Bu), C: T(Cu),
                sqA: sqAu.map(T), sqB: sqBu.map(T), sqC: sqCu.map(T)
            };
        }

        function drawDecompositionIntro() {
            const g = decompositionGeom();
            poly([g.A, g.B, g.C], 'rgba(148,163,184,0.25)', '#cbd5e1', 2);
            rightAngle(g.B, g.A, g.C, 14, '#cbd5e1');
            poly(g.sqA, 'rgba(174, 208, 234, 0.22)', '#5AA8D8', 2);
            poly(g.sqB, 'rgba(99,102,241,0.22)', '#6366f1', 2);
            poly(g.sqC, 'rgba(34,197,94,0.20)', '#22c55e', 2);
            label('a²', centroid(g.sqA).x, centroid(g.sqA).y, 'center', 16, '#dbeafe');
            label('b²', centroid(g.sqB).x, centroid(g.sqB).y, 'center', 16, '#dbeafe');
            label('c²', centroid(g.sqC).x, centroid(g.sqC).y, 'center', 16, '#dcfce7');
            panel([
                { text: 'روی هر ضلع مثلث قائم یک مربع رسم کردیم.', strong: true },
                { text: 'آبی = a² روی ساق a ، بنفش = b² روی ساق b ، سبز = c² روی وتر c', accent: true },
                { text: 'ادعا: مساحت سبز = مجموع آبی + بنفش — همان a² + b² = c².' }
            ]);
        }

        function drawDecompositionCut() {
            const g = decompositionGeom();
            drawDecompositionIntro();
            // highlight the two leg squares
            poly(g.sqA, 'rgba(174, 208, 234, 0.40)', '#7EC0EE', 2.5);
            poly(g.sqB, 'rgba(99,102,241,0.40)', '#818cf8', 2.5);
            panel([
                { text: 'دو مربع روی ساق‌ها را برجسته می‌کنیم:', strong: true },
                { text: `a² = ${(g.a*g.a).toFixed(1)}  +  b² = ${(g.b*g.b).toFixed(1)}  =  ${((g.a*g.a)+(g.b*g.b)).toFixed(1)}`, accent: true },
                { text: `مساحت مربع وتر c² = ${(g.c*g.c).toFixed(1)} — باید برابر باشند!` }
            ]);
        }

        function drawDecompositionMove(ctx_, a, b, c, progress) {
            const g = decompositionGeom();
            poly([g.A, g.B, g.C], 'rgba(148,163,184,0.25)', '#cbd5e1', 2);
            rightAngle(g.B, g.A, g.C, 14, '#cbd5e1');
            // Clean area-transfer: the two leg squares fade out as their area
            // "flows" into the hypotenuse square, which fills up proportionally.
            const legAlpha = 0.10 + 0.26 * (1 - progress);
            const hypAlpha = 0.10 + 0.32 * progress;
            poly(g.sqA, `rgba(126,192,238,${legAlpha.toFixed(3)})`, '#5AA8D8', 2);
            poly(g.sqB, `rgba(99,102,241,${legAlpha.toFixed(3)})`, '#6366f1', 2);
            poly(g.sqC, `rgba(34,197,94,${hypAlpha.toFixed(3)})`, '#22c55e', 2.5);
            label('a²', centroid(g.sqA).x, centroid(g.sqA).y, 'center', 16, '#dbeafe');
            label('b²', centroid(g.sqB).x, centroid(g.sqB).y, 'center', 16, '#dbeafe');
            label('c²', centroid(g.sqC).x, centroid(g.sqC).y, 'center', 16, '#dcfce7');
            panel([
                { text: 'مساحت a² و b² «جریان» می‌یابد و مربع c² پر می‌شود.', strong: true },
                { text: 'هیچ مساحتی از بین نمی‌رود — فقط جابه‌جا می‌شود.', accent: true },
                { text: 'نتیجه: a² + b² = c² ✓' }
            ]);
        }

        function drawDecompositionResult() {
            drawDecompositionIntro();
            panel([
                { text: 'اثبات کامل شد: مساحت مربع وتر = مجموع مساحت دو مربع ساق.', strong: true },
                { text: 'a² + b² = c² ✓', accent: true },
                { text: `${(state.a*state.a).toFixed(1)} + ${(state.b*state.b).toFixed(1)} = ${(state.c*state.c).toFixed(1)}`, strong: true }
            ]);
        }

        // ===============================================================
        // Proof definitions
        // ===============================================================
        const proofs = {
            classic: {
                title: 'اثبات جابجایی مربع‌ها',
                steps: [
                    { text: 'مرحله ۱: مثلث قائم‌الزاویه با ساق‌های a و b و وتر c.', draw: drawClassicIntro, animate: false },
                    { text: 'مرحله ۲: چهار مثلث درون مربع (a+b)² چیده می‌شوند و مربع کجِ میانی برابر c² است.', draw: drawClassicSquare, animate: false },
                    { text: 'مرحله ۳: مثلث‌ها جابه‌جا می‌شوند؛ مربع c² به دو مربع a² و b² تبدیل می‌شود.', draw: drawClassicTransition, animate: true },
                    { text: 'مرحله ۴: مساحت کل ثابت است، پس c² = a² + b².', draw: drawClassicResult, animate: false }
                ]
            },
            'four-triangles': {
                title: 'اثبات چهار مثلث قائم‌الزاویه',
                steps: [
                    { text: 'مرحله ۱: مربعی با ضلع c و مساحت c².', draw: drawFourIntro, animate: false },
                    { text: 'مرحله ۲: چهار مثلث قائم‌الزاویه درون مربع چیده می‌شوند و مربع کوچک (b−a)² در میان می‌ماند.', draw: drawFourDissect, animate: true },
                    { text: 'مرحله ۳: c² = 4·(½ab) + (b−a)² = 2ab + (b−a)².', draw: drawFourEquation, animate: false },
                    { text: 'مرحله ۴: ساده‌سازی نشان می‌دهد c² = a² + b².', draw: drawFourResult, animate: false }
                ]
            },
            similarity: {
                title: 'اثبات تشابه مثلث‌ها',
                steps: [
                    { text: 'مرحله ۱: مثلث قائم‌الزاویه ABC با زاویه قائمه در B.', draw: drawSimilarityIntro, animate: false },
                    { text: 'مرحله ۲: ارتفاع BH را از زاویه قائمه بر وتر رسم می‌کنیم.', draw: drawSimilarityAltitude, animate: false },
                    { text: 'مرحله ۳: سه مثلث پدیدآمده با هم متشابه‌اند.', draw: drawSimilaritySimilar, animate: false },
                    { text: 'مرحله ۴: از نسبت‌ها: a² = c·p و b² = c·q.', draw: drawSimilarityAlgebra, animate: false },
                    { text: 'مرحله ۵: چون p + q = c، نتیجه می‌شود a² + b² = c².', draw: drawSimilarityResult, animate: false }
                ]
            },
            decomposition: {
                title: 'اثبات تجزیه شکل‌ها',
                steps: [
                    { text: 'مرحله ۱: روی هر ضلع مثلث یک مربع رسم می‌کنیم (a²، b²، c²).', draw: drawDecompositionIntro, animate: false },
                    { text: 'مرحله ۲: دو مربع روی ساق‌ها را برجسته می‌کنیم.', draw: drawDecompositionCut, animate: false },
                    { text: 'مرحله ۳: مساحت a² و b² را به درون مربع c² منتقل می‌کنیم.', draw: drawDecompositionMove, animate: true },
                    { text: 'مرحله ۴: مساحت مربع وتر برابر مجموع مساحت مربع‌های ساق‌هاست: a² + b² = c².', draw: drawDecompositionResult, animate: false }
                ]
            }
        };

        function getCurrentProof() {
            return proofs[state.currentProof] || proofs.classic;
        }

        // ===============================================================
        // Rendering & playback engine
        // ===============================================================
        function applyProofMeta() {
            const proof = getCurrentProof();
            const key = state.currentProof;
            if (proofDescEl) proofDescEl.textContent = proofDescriptions[key] || '';
            if (ideaBoxEl) ideaBoxEl.textContent = '💡 ' + (proofIdeas[key] || '');
            if (narrationMethod) narrationMethod.textContent = proof.title;
        }

        function showWelcome() {
            panel([
                { text: '«شروع» یا «مرحله بعد» را بزنید تا توضیح هر گام زیر شکل ظاهر شود.', strong: true },
                { text: proofDescriptions[state.currentProof] || '', tip: true }
            ]);
        }

        function updateUI() {
            const proof = getCurrentProof();
            const step = proof.steps[state.step];
            paramAVal.textContent = state.a.toFixed(1);
            paramBVal.textContent = state.b.toFixed(1);
            paramCVal.textContent = state.c.toFixed(2);
            stepLabel.textContent = `مرحله ${Math.min(state.step + 1, proof.steps.length)} از ${proof.steps.length}`;
            formulaDiv.textContent = `${(state.a * state.a).toFixed(1)} + ${(state.b * state.b).toFixed(1)} = ${(state.c * state.c).toFixed(1)}  →  a² + b² = c²`;
            if (stepTitleEl && step) stepTitleEl.textContent = step.text;
            if (progressEl) {
                const pct = ((state.step + 1) / proof.steps.length) * 100;
                progressEl.style.width = `${pct}%`;
            }
        }

        function drawScene(progress = 0) {
            lastProgress = progress;
            const { scale } = fitProofCanvas(canvas, BASE_W, BASE_H);
            WIDTH = BASE_W;
            HEIGHT = BASE_H;
            const proof = getCurrentProof();
            const step = proof.steps[state.step];
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.save();
            ctx.scale(scale, scale);
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, BASE_W, BASE_H);
            step.draw(ctx, state.a, state.b, state.c, progress);
            if (showNarration) drawStepOverlay();
            ctx.restore();
            updateUI();
        }

        function animateStep(duration, render, myRun) {
            return new Promise(resolve => {
                const start = performance.now();
                function frame(timestamp) {
                    if (myRun !== state.runId || !state.playing) { resolve(); return; }
                    const progress = Math.min(1, (timestamp - start) / duration);
                    render(progress);
                    if (progress < 1) {
                        state.activeFrame = requestAnimationFrame(frame);
                    } else {
                        state.activeFrame = null;
                        resolve();
                    }
                }
                state.activeFrame = requestAnimationFrame(frame);
            });
        }

        // Cancellable dwell: polls every animation frame so "توقف" (pause) and
        // step changes take effect immediately instead of after the full delay.
        function waitRun(ms, myRun) {
            return new Promise(resolve => {
                const start = performance.now();
                function tick(now) {
                    if (myRun !== state.runId || !state.playing) { resolve(); return; }
                    if (now - start >= ms) { state.activeFrame = null; resolve(); return; }
                    state.activeFrame = requestAnimationFrame(tick);
                }
                state.activeFrame = requestAnimationFrame(tick);
            });
        }

        async function renderStep(myRun) {
            const proof = getCurrentProof();
            const step = proof.steps[state.step];
            const speed = speeds[speedSelect.value] || 650;
            if (step.animate) {
                await animateStep(speed, p => drawScene(p), myRun);
                // Hold the finished animation briefly so the result is readable.
                await waitRun(Math.max(700, speed), myRun);
            } else {
                drawScene(0);
                // Static steps dwell noticeably longer so the proof reads
                // step-by-step rather than flashing past all at once.
                await waitRun(speed + 1100, myRun);
            }
        }

        function stopPlayback() {
            state.playing = false;
            state.runId += 1;
            if (state.activeFrame) {
                cancelAnimationFrame(state.activeFrame);
                state.activeFrame = null;
            }
        }

        async function autoPlay(fromStart) {
            stopPlayback();
            const myRun = state.runId;
            const epoch = proofEpoch; /* راند ۱۳: توقف پس از خروج از بخش */
            const proof = getCurrentProof();
            if (fromStart || state.step >= proof.steps.length - 1) state.step = 0;
            state.playing = true;
            while (state.playing && myRun === state.runId && epoch === proofEpoch) {
                await renderStep(myRun);
                if (!state.playing || myRun !== state.runId) return;
                if (state.step >= getCurrentProof().steps.length - 1) break;
                state.step += 1;
            }
            state.playing = false;
        }

        function nextStep() {
            stopPlayback();
            const proof = getCurrentProof();
            if (state.step < proof.steps.length - 1) state.step += 1;
            drawScene(0);
        }

        function resetState() {
            stopPlayback();
            state.a = parseFloat(paramAInput.value);
            state.b = parseFloat(paramBInput.value);
            state.c = Math.sqrt(state.a * state.a + state.b * state.b);
            state.step = 0;
            showNarration = false;
            showWelcome();
        }

        function changeProof() {
            stopPlayback();
            state.currentProof = proofSelect.value;
            state.step = 0;
            showNarration = false;
            applyProofMeta();
            showWelcome();
            drawScene(0);
        }

        function changeParams() {
            state.a = parseFloat(paramAInput.value);
            state.b = parseFloat(paramBInput.value);
            state.c = Math.sqrt(state.a * state.a + state.b * state.b);
            if (!state.playing) drawScene(showNarration ? lastProgress : 0);
            else updateUI();
        }

        // ---------------------------------------------------------------
        // Controls
        // ---------------------------------------------------------------
        startBtn.addEventListener('click', () => { showNarration = true; autoPlay(false); });
        pauseBtn.addEventListener('click', () => stopPlayback());
        nextBtn.addEventListener('click', () => { showNarration = true; nextStep(); });
        fullBtn.addEventListener('click', () => { showNarration = true; autoPlay(true); });
        resetBtn.addEventListener('click', () => { resetState(); drawScene(0); });

        proofSelect.addEventListener('change', changeProof);
        paramAInput.addEventListener('input', changeParams);
        paramBInput.addEventListener('input', changeParams);

        applyProofMeta();
        resetState();
        drawScene(0);
        canvas._proofRedraw = () => drawScene(lastProgress);
    }

    // ==================== INTERACTIVE PYTHAGOREAN DISCOVERY LAB ====================
    function renderPythLab() {
        container.innerHTML = `
            <div class="proof-detail-container">
                <div class="proof-header-detail">
                    <h1>🖐️ کاوشگری فعال — خودت اثبات کن!</h1>
                    <p>این‌بار تو دست‌ورزی کن! قطعات را با ماوس (یا لمس) بردار و در جای درست بگذار تا راز قضیه فیثاغورس را <b>خودت کشف کنی</b>.</p>
                </div>

                <div class="proof-section" id="pythLabStatus">
                    <div class="proof-controls" style="justify-content: space-between; flex-wrap: wrap; gap: 12px;">
                        <div style="display:flex; align-items:center; gap:10px;">
                            <strong id="pythLabStageTitle">مرحله ۱: مربع بزرگ را با دو مربع کوچک و ۴ مثلث پر کن</strong>
                            <span id="pythLabProgressLabel" style="opacity:.8;"></span>
                        </div>
                        <div style="display:flex; gap:10px; align-items:center;">
                            <label style="font-size:13px;">a:</label>
                            <input id="pythLabA" type="range" min="2" max="6" value="3" step="1" style="width:100px;">
                            <label style="font-size:13px;">b:</label>
                            <input id="pythLabB" type="range" min="2" max="6" value="4" step="1" style="width:100px;">
                            <button id="pythLabReset" class="proof-action-btn" style="background: rgba(255,255,255,.15); color:#dbeafe;">🔄 شروع دوباره</button>
                        </div>
                    </div>
                    <p id="pythLabHint" style="font-size:13.5px; opacity:.85; margin:8px 0 0;">
                        💡 هر قطعه را بگیر و نزدیک محل دندانه‌دار (خط‌چین) رها کن؛ اگر جایش درست باشد، می‌چسبد!
                    </p>
                    <div id="pythLabSuccess" class="formula-box" style="display:none; margin-top:10px;"></div>
                    <div style="margin-top:10px;">
                        <button id="pythLabNextStage" class="proof-action-btn" style="display:none;">🧩 رفتن به چیدمان دوم ←</button>
                    </div>
                </div>

                <div class="proof-visual" id="pythLabVisual" style="min-height: 560px;">
                    <canvas id="pythLabCanvas" style="max-width: 100%; touch-action: none; display: block; margin: 0 auto; cursor: grab;"></canvas>
                </div>

                <div class="proof-section proof-symbols">
                    <div class="proof-controls" style="justify-content: space-between; flex-wrap: wrap; gap: 12px;">
                        <div><strong>کشف تو: </strong><span id="pythLabFormula">a² + b² = c²</span></div>
                        <div id="pythLabCheck" style="font-weight: 700; color: #dbeafe;"></div>
                    </div>
                    <p class="pyth-tip" style="font-size:13px; opacity:.8; margin:8px 0 0;">
                        چیدمان اول نشان می‌دهد مربع بزرگ = a² + b² + ۴ مثلث. چیدمان دوم نشان می‌دهد مربع بزرگ = c² + ۴ مثلث. پس چه نتیجه‌ای می‌گیری؟
                    </p>
                </div>

                <div class="proof-nav-buttons">
                    <button class="proof-back-btn" onclick="document.getElementById('proofs-back').click()">⬅️ بازگشت به فهرست</button>
                </div>
            </div>
        `;
        setupPythLab();
    }

    function setupPythLab() {
        const canvas = document.getElementById('pythLabCanvas');
        const ctx = canvas.getContext('2d');
        const statusTitle = document.getElementById('pythLabStageTitle');
        const progressLabel = document.getElementById('pythLabProgressLabel');
        const hintEl = document.getElementById('pythLabHint');
        const successEl = document.getElementById('pythLabSuccess');
        const nextStageBtn = document.getElementById('pythLabNextStage');
        const formulaEl = document.getElementById('pythLabFormula');
        const checkEl = document.getElementById('pythLabCheck');
        const aInput = document.getElementById('pythLabA');
        const bInput = document.getElementById('pythLabB');
        const resetBtn = document.getElementById('pythLabReset');

        const BASE_W = 760;
        const BASE_H = 560;

        /* راند ۱۳: قالب چندضلعی محلی — قبلاً «poly» فقط در ماژول فیثاغورسِ
           کلاسیک تعریف شده بود و بومِ کاوشگری با ReferenceError از کار می‌افتاد */
        function poly(points, fill, stroke, lw = 2, alpha = 1) {
            ctx.save();
            if (alpha != null && alpha !== 1) ctx.globalAlpha = alpha;
            ctx.beginPath();
            points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
            ctx.closePath();
            if (fill) { ctx.fillStyle = fill; ctx.fill(); }
            if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
            ctx.restore();
        }

        const triFill = ['rgba(174, 208, 234, 0.75)', 'rgba(99,102,241,0.75)', 'rgba(168,85,247,0.75)', 'rgba(244,114,182,0.75)'];
        const triStroke = ['#5AA8D8', '#6366f1', '#a855f7', '#f472b6'];
        const sqAFill = 'rgba(250,204,21,0.75)';
        const sqAStroke = '#d3a614';
        const sqBFill = 'rgba(52,211,153,0.75)';
        const sqBStroke = '#0e9f6e';
        const sqCFill = 'rgba(139,92,246,0.7)';
        const sqCStroke = '#7c3aed';

        const lab = {
            a: 3, b: 4,
            stage: 1,           // 1 = a²+b² config, 2 = c² config
            pieces: [],
            targets: [],
            bigRect: null,      // {x,y,s}
            drag: null,
            done: false,
        };

        // ---------- geometry ----------
        function layout() {
            const S = 380;
            const margin = 46;
            const Ox = margin;
            const Oy = BASE_H - margin - S;
            lab.bigRect = { x: Ox, y: Oy, s: S, u: S / (lab.a + lab.b) };
        }

        function centroid(pts) {
            let x = 0, y = 0;
            pts.forEach(p => { x += p.x; y += p.y; });
            return { x: x / pts.length, y: y / pts.length };
        }

        function translatePoly(pts, dx, dy) {
            return pts.map(p => ({ x: p.x + dx, y: p.y + dy }));
        }

        function buildTargets() {
            const r = lab.bigRect;
            const u = r.u, A = u * lab.a, B = u * lab.b, S = r.s;
            const { x: Ox, y: Oy } = r;
            const T = [];

            if (lab.stage === 1) {
                T.push({ id: 'sqA', type: 'sqA', pts: [
                    { x: Ox, y: Oy + S - A }, { x: Ox + A, y: Oy + S - A },
                    { x: Ox + A, y: Oy + S }, { x: Ox, y: Oy + S }] });
                T.push({ id: 'sqB', type: 'sqB', pts: [
                    { x: Ox + S - B, y: Oy }, { x: Ox + S, y: Oy },
                    { x: Ox + S, y: Oy + B }, { x: Ox + S - B, y: Oy + B }] });
                // bottom strip [a,s]×[0,a] → canvas y ∈ [Oy+S−A, Oy+S]
                T.push({ id: 't1', type: 'tri', pts: [
                    { x: Ox + A, y: Oy + S }, { x: Ox + S, y: Oy + S }, { x: Ox + A, y: Oy + S - A }] });
                T.push({ id: 't2', type: 'tri', pts: [
                    { x: Ox + S, y: Oy + S }, { x: Ox + S, y: Oy + S - A }, { x: Ox + A, y: Oy + S - A }] });
                // left strip [0,a]×[a,s]
                T.push({ id: 't3', type: 'tri', pts: [
                    { x: Ox, y: Oy + S - A }, { x: Ox + A, y: Oy + S - A }, { x: Ox, y: Oy }] });
                T.push({ id: 't4', type: 'tri', pts: [
                    { x: Ox + A, y: Oy + S - A }, { x: Ox + A, y: Oy }, { x: Ox, y: Oy }] });
            } else {
                // Bhaskara: 4 corner triangles + tilted central square c²
                T.push({ id: 't1', type: 'tri', pts: [
                    { x: Ox, y: Oy + S }, { x: Ox + B, y: Oy + S }, { x: Ox, y: Oy + S - A }] });
                T.push({ id: 't2', type: 'tri', pts: [
                    { x: Ox + S, y: Oy + S }, { x: Ox + S, y: Oy + S - B }, { x: Ox + B, y: Oy + S }] });
                T.push({ id: 't3', type: 'tri', pts: [
                    { x: Ox + S, y: Oy }, { x: Ox + A, y: Oy }, { x: Ox + S, y: Oy + A }] });
                T.push({ id: 't4', type: 'tri', pts: [
                    { x: Ox, y: Oy }, { x: Ox, y: Oy + S - A }, { x: Ox + A, y: Oy }] });
                T.push({ id: 'sqC', type: 'sqC', pts: [
                    { x: Ox + B, y: Oy + S }, { x: Ox + S, y: Oy + S - B },
                    { x: Ox + A, y: Oy }, { x: Ox, y: Oy + S - A }] });
            }
            T.forEach(t => { t.centroid = centroid(t.pts); t.filledBy = null; });
            lab.targets = T;
        }

        function buildPieces() {
            const r = lab.bigRect;
            const u = r.u, A = u * lab.a, B = u * lab.b;
            const trayY = 62;
            const pieces = [];
            const defs = lab.stage === 1
                ? ['tri', 'tri', 'tri', 'tri', 'sqA', 'sqB']
                : ['tri', 'tri', 'tri', 'tri', 'sqC'];

            // tray layout: pieces are displayed at a reduced scale so they fit,
            // and zoom to real size while being dragged (educational "grab-to-enlarge").
            function bboxW(local) {
                let mn = Infinity, mx = -Infinity;
                local.forEach(p => { if (p.x < mn) mn = p.x; if (p.x > mx) mx = p.x; });
                return mx - mn;
            }
            const rawLocals = defs.map(type => {
                let local;
                if (type === 'tri') {
                    local = [{ x: -B / 2, y: A / 2 }, { x: B / 2, y: A / 2 }, { x: -B / 2, y: -A / 2 }];
                } else if (type === 'sqA') {
                    local = [{ x: -A / 2, y: -A / 2 }, { x: A / 2, y: -A / 2 }, { x: A / 2, y: A / 2 }, { x: -A / 2, y: A / 2 }];
                } else if (type === 'sqB') {
                    local = [{ x: -B / 2, y: -B / 2 }, { x: B / 2, y: -B / 2 }, { x: B / 2, y: B / 2 }, { x: -B / 2, y: B / 2 }];
                } else {
                    // tilted square c² in tray: derive from the real target shape
                    const sqT = lab.targets.find(t => t.type === 'sqC');
                    if (sqT) {
                        const c0 = sqT.centroid;
                        local = sqT.pts.map(p => ({ x: p.x - c0.x, y: p.y - c0.y }));
                    } else {
                        local = [{ x: -B / 2, y: -B / 2 }, { x: B / 2, y: -B / 2 }, { x: B / 2, y: B / 2 }, { x: -B / 2, y: B / 2 }];
                    }
                }
                return { type, local };
            });
            const totalW = rawLocals.reduce((s, rl) => s + bboxW(rl.local), 0) + 14 * (rawLocals.length - 1);
            const trayScale = Math.min(0.55, 680 / Math.max(totalW, 1));
            lab.trayScale = trayScale;

            let trayX = 60;
            rawLocals.forEach(({ type, local }, i) => {
                let fill, stroke;
                if (type === 'tri') { fill = triFill[i]; stroke = triStroke[i]; }
                else if (type === 'sqA') { fill = sqAFill; stroke = sqAStroke; }
                else if (type === 'sqB') { fill = sqBFill; stroke = sqBStroke; }
                else { fill = sqCFill; stroke = sqCStroke; }
                const c0 = centroid(local);
                const centered = local.map(p => ({ x: p.x - c0.x, y: p.y - c0.y }));
                const piece = {
                    id: `p${i}`, type, local: centered, fill, stroke,
                    pos: { x: 0, y: trayY }, home: { x: 0, y: trayY },
                    snapped: false, viewScale: trayScale,
                };
                const halfW = bboxW(centered) * trayScale / 2;
                trayX += halfW;
                piece.pos = { x: trayX, y: trayY };
                piece.home = { x: trayX, y: trayY };
                trayX += halfW + 14;
                pieces.push(piece);
            });
            lab.pieces = pieces;
        }

        function scaledLocal(piece) {
            const k = piece.viewScale || 1;
            return piece.local.map(p => ({ x: p.x * k, y: p.y * k }));
        }

        // ---------- hit testing ----------
        function pointInPoly(pt, pts) {
            let inside = false;
            for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
                const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
                const intersect = ((yi > pt.y) !== (yj > pt.y))
                    && (pt.x < (xj - xi) * (pt.y - yi) / (yj - yi) + xi);
                if (intersect) inside = !inside;
            }
            return inside;
        }

        function pieceAt(pt) {
            for (let i = lab.pieces.length - 1; i >= 0; i--) {
                const p = lab.pieces[i];
                if (p.snapped) continue;
                if (pointInPoly(pt, translatePoly(scaledLocal(p), p.pos.x, p.pos.y))) return p;
            }
            return null;
        }

        // ---------- drawing ----------
        function draw() {
            const { scale } = fitProofCanvas(canvas, BASE_W, BASE_H);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            /* راند ۱۳: پس‌زمینهٔ تیرهٔ خودِ بوم — قطعه‌ها و خط‌چین‌های روشن بدون آن
               روی پنل روشن دیده نمی‌شدند */
            ctx.fillStyle = '#1e293b';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.save();
            ctx.scale(scale, scale);

            const r = lab.bigRect;
            // big square outline
            poly([{ x: r.x, y: r.y }, { x: r.x + r.s, y: r.y }, { x: r.x + r.s, y: r.y + r.s }, { x: r.x, y: r.y + r.s }],
                'rgba(255,255,255,0.05)', 'rgba(255,255,255,0.35)', 2.5);

            // side labels
            ctx.fillStyle = 'rgba(255,255,255,0.75)';
            ctx.font = '600 14px Vazirmatn, Tahoma, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(`b = ${lab.b}`, r.x + r.s / 2, r.y - 12);
            ctx.save();
            ctx.translate(r.x - 18, r.y + r.s / 2);
            ctx.rotate(-Math.PI / 2);
            ctx.fillText(`a = ${lab.a}`, 0, 0);
            ctx.restore();

            // targets (dashed) for unfilled slots
            lab.targets.forEach(t => {
                if (t.filledBy) return;
                ctx.save();
                ctx.setLineDash([7, 6]);
                ctx.strokeStyle = 'rgba(255,255,255,0.4)';
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                t.pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
                ctx.closePath();
                ctx.stroke();
                ctx.restore();
            });

            // filled targets (snapped pieces render as the correctly-oriented shape)
            lab.targets.forEach(t => {
                if (!t.filledBy) return;
                const piece = lab.pieces.find(p => p.id === t.filledBy);
                poly(t.pts, piece.fill, piece.stroke, 2);
            });

            // tray divider
            ctx.strokeStyle = 'rgba(255,255,255,0.12)';
            ctx.setLineDash([4, 7]);
            ctx.beginPath();
            ctx.moveTo(24, 132);
            ctx.lineTo(BASE_W - 24, 132);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = 'rgba(255,255,255,0.55)';
            ctx.font = '600 12px Vazirmatn, Tahoma, sans-serif';
            ctx.textAlign = 'right';
            ctx.fillText('قطعات — آن‌ها را بکش و رها کن 👇', BASE_W - 30, 30);

            // free pieces
            lab.pieces.forEach(p => {
                if (p.snapped) return;
                const pts = translatePoly(scaledLocal(p), p.pos.x, p.pos.y);
                poly(pts, p.fill, p.stroke, 2.5);
                if (lab.drag && lab.drag.piece === p) {
                    ctx.save();
                    ctx.shadowColor = 'rgba(0,0,0,0.45)';
                    ctx.shadowBlur = 16;
                    poly(pts, p.fill, '#ffffff', 2.5);
                    ctx.restore();
                }
            });

            ctx.restore();
        }

        // ---------- interaction ----------
        function canvasPoint(evt) {
            const rect = canvas.getBoundingClientRect();
            const sx = canvas.width / rect.width;
            const sy = canvas.height / rect.height;
            return {
                x: (evt.clientX - rect.left) * sx / (canvas.width / BASE_W),
                y: (evt.clientY - rect.top) * sy / (canvas.height / BASE_H),
            };
        }

        function trySnap(piece) {
            const c = piece.pos;
            const tol = 34;
            let best = null, bestDist = Infinity;
            lab.targets.forEach(t => {
                if (t.filledBy || t.type !== piece.type) return;
                const d = Math.hypot(t.centroid.x - c.x, t.centroid.y - c.y);
                if (d < tol && d < bestDist) { best = t; bestDist = d; }
            });
            if (best) {
                piece.pos = { x: best.centroid.x, y: best.centroid.y };
                piece.snapped = true;
                best.filledBy = piece.id;
                return true;
            }
            return false;
        }

        function updateProgress() {
            const total = lab.targets.length;
            const done = lab.targets.filter(t => t.filledBy).length;
            progressLabel.textContent = `${faNumPlain(done)} از ${faNumPlain(total)} قطعه`;
            if (done === total && !lab.done) {
                lab.done = true;
                onStageComplete();
            }
        }

        function onStageComplete() {
            const a = lab.a, b = lab.b, c2 = a * a + b * b;
            if (lab.stage === 1) {
                successEl.style.display = 'block';
                successEl.innerHTML = `🎉 آفرین! مربع بزرگ پر شد: <b>(${a}+${b})² = ${a}² + ${b}² + ۴×(${a * b}/2) → ${a * a + 2 * a * b + b * b} = ${a * a} + ${b * b} + ${2 * a * b}</b>`;
                nextStageBtn.style.display = 'inline-flex';
                hintEl.textContent = '💡 حالا برو چیدمان دوم: همان ۴ مثلث + یک مربع نو در وسط. ببین چه چیزی در مربع بزرگ می‌ماند!';
            } else {
                successEl.style.display = 'block';
                successEl.innerHTML = `🚀 کشف کردی! مربع بزرگ باز پر شد: <b>(${a}+${b})² = ${c2} + ${2 * a * b}</b> — و این‌بار جای a² و b² را مربع c² گرفت!`;
                formulaEl.innerHTML = `<b>${a}² + ${b}² = ${a * a} + ${b * b} = ${c2} = ${Math.sqrt(c2) % 1 === 0 ? Math.sqrt(c2) : '√' + c2}² = c²</b>`;
                checkEl.textContent = `✓ پس a² + b² = c² — تو خودت اثباتش کردی!`;
                nextStageBtn.style.display = 'none';
                hintEl.textContent = '💡 مقایسه کن: مساحت مربع بزرگ در هر دو چیدمان یکسان بود و ۴ مثلث هم همیشه حاضر بودند — پس a²+b² باید برابر c² باشد!';
                if (typeof logActivity === 'function') {
                    logActivity({
                        type: 'proof',
                        title: 'کاوشگری فیثاغورس — کشف کامل',
                        detail: `هر دو چیدمان با a=${a} و b=${b} تکمیل شد`,
                        meta: { moduleId: 'pythLab', a, b },
                    });
                }
            }
        }

        function setStage(stage) {
            lab.stage = stage;
            lab.done = false;
            successEl.style.display = 'none';
            nextStageBtn.style.display = 'none';
            checkEl.textContent = '';
            statusTitle.textContent = stage === 1
                ? 'مرحله ۱: مربع بزرگ را با دو مربع کوچک و ۴ مثلث پر کن'
                : 'مرحله ۲: با ۴ مثلث و مربع وسطی (c²) دوباره مربع بزرگ را پر کن';
            layout(); /* راند ۱۳: هندسه باید با هر تغییر a/b دوباره حساب شود —
                         قبلاً layout() هرگز صدا زده نمی‌شد و bigRect تهی می‌ماند
                         → کاوشگریِ فیثاغورس با خطای null از کار می‌افتاد! */
            buildTargets();
            buildPieces();
            draw();
            updateProgress();
        }

        // ---------- pointer events ----------
        canvas.onpointerdown = (evt) => {
            const pt = canvasPoint(evt);
            const piece = pieceAt(pt);
            if (!piece) return;
            piece.viewScale = 1.0;  // pick up: show the true size
            lab.drag = { piece, offset: { x: piece.pos.x - pt.x, y: piece.pos.y - pt.y } };
            canvas.setPointerCapture(evt.pointerId);
            canvas.style.cursor = 'grabbing';
            draw();
        };
        canvas.onpointermove = (evt) => {
            if (!lab.drag) return;
            const pt = canvasPoint(evt);
            const p = lab.drag.piece;
            p.pos = {
                x: Math.max(20, Math.min(BASE_W - 20, pt.x + lab.drag.offset.x)),
                y: Math.max(20, Math.min(BASE_H - 20, pt.y + lab.drag.offset.y)),
            };
            draw();
        };
        canvas.onpointerup = (evt) => {
            if (!lab.drag) return;
            const piece = lab.drag.piece;
            lab.drag = null;
            canvas.style.cursor = 'grab';
            const snapped = trySnap(piece);
            if (!snapped) {
                // gentle return home so the tray stays tidy
                piece.pos = { ...piece.home };
                piece.viewScale = lab.trayScale || 0.5;
            }
            draw();
            updateProgress();
        };
        canvas.onpointercancel = () => {
            if (lab.drag) {
                lab.drag.piece.pos = { ...lab.drag.piece.home };
                lab.drag.piece.viewScale = lab.trayScale || 0.5;
                lab.drag = null;
                draw();
            }
        };

        // ---------- controls ----------
        nextStageBtn.addEventListener('click', () => setStage(2));
        resetBtn.addEventListener('click', () => setStage(lab.stage));
        const onA = () => { lab.a = parseInt(aInput.value, 10) || 3; setStage(lab.stage); };
        const onB = () => { lab.b = parseInt(bInput.value, 10) || 4; setStage(lab.stage); };
        aInput.oninput = onA;
        bInput.oninput = onB;

        canvas._proofRedraw = () => draw();
        setStage(1);
    }

    // ==================== VECTORS ====================
    function renderVectors() {
        const html = `
            <div class="proof-detail-container">
                <div class="proof-header-detail">
                    <h1>🧭 بردار و مختصات</h1>
                    <p>بردارها ابزارهای قدرتمندی هستند برای نمایش جابه‌جایی، سرعت و نیرو در صفحه. درک جمع بردارها برای فیزیک و مهندسی ضروری است.</p>
                </div>

                <div class="proof-section">
                    <h2>📖 معرفی موضوع</h2>
                    <p>بردار یک کمیت ریاضی است که دارای قدر (اندازه) و جهت است. برخلاف اسکالرها که فقط اندازه دارند (مثل دما)، بردارها جهت‌دار هستند.</p>
                    <p>بردار A معمولاً به‌صورت (x، y) نشان داده می‌شود که x و y مولفه‌های افقی و عمودی هستند.</p>
                </div>

                <div class="proof-section">
                    <h2>🔍 جمع بردارها</h2>
                    <p>برای جمع دو بردار A = (a₁، a₂) و B = (b₁، b₂):</p>
                    <div class="formula-box">A + B = (a₁ + b₁، a₂ + b₂)</div>
                    <p><strong>روش هندسی:</strong> انتهای بردار اول را به ابتدای بردار دوم متصل کنید. حاصل‌جمع، برداری از ابتدای اول تا انتهای دوم است.</p>
                </div>

                <div class="proof-section">
                    <h2>✖️ ضرب داخلی و ضرب خارجی</h2>
                    <p><strong>ضرب داخلی (اسکالر):</strong> حاصل آن یک عدد است و با زاویهٔ بین دو بردار رابطه دارد.</p>
                    <div class="formula-box">A · B = a₁b₁ + a₂b₂ = |A||B| cos θ</div>
                    <p><strong>ضرب خارجی (در صفحه):</strong> اندازهٔ آن برابر مساحت متوازی‌الاضلاع ساخته‌شده با دو بردار است.</p>
                    <div class="formula-box">A × B = a₁b₂ − a₂b₁ = |A||B| sin θ</div>
                </div>

                <div class="proof-visual" id="vecVisual">
                    <canvas id="vecCanvas" style="max-width: 100%; height: auto;"></canvas>
                </div>

                <div class="proof-section">
                    <h2>🎮 تمرین تعاملی</h2>
                    <div class="proof-controls">
                        <label>عملیات:</label>
                        <select id="vecOp" style="min-width: 190px;">
                            <option value="add">جمع بردارها A + B</option>
                            <option value="dot">ضرب داخلی A · B</option>
                            <option value="cross">ضرب خارجی A × B</option>
                        </select>
                    </div>
                    <div class="proof-controls">
                        <label>A: x₁ =</label>
                        <input id="vecA1" type="number" value="3" min="-10" max="10" style="width: 50px;">
                        <label>y₁ =</label>
                        <input id="vecA2" type="number" value="2" min="-10" max="10" style="width: 50px;">
                        <label>B: x₂ =</label>
                        <input id="vecB1" type="number" value="2" min="-10" max="10" style="width: 50px;">
                        <label>y₂ =</label>
                        <input id="vecB2" type="number" value="1" min="-10" max="10" style="width: 50px;">
                        <button id="vecDraw" class="proof-action-btn">✏️ رسم</button>
                    </div>
                    <div id="vecResult" class="step-description">مقادیر را تغییر دهید و رسم بردارها را ببینید</div>
                </div>

                <div class="proof-section">
                    <h2>📝 مثال آموزشی</h2>
                    <div class="example-box">
                        <h4>مثال: جمع بردارها</h4>
                        <p>فرض کنید A = (3، 2) و B = (2، 1) باشند.</p>
                        <p>A + B = (3 + 2، 2 + 1) = (5، 3)</p>
                        <p>این بردار حاصل در صفحه از نقطه (0، 0) تا نقطه (5، 3) امتداد دارد.</p>
                    </div>
                </div>

                <div class="proof-nav-buttons">
                    <button class="proof-back-btn" onclick="document.getElementById('proofs-back').click()">⬅️ بازگشت به فهرست</button>
                </div>
            </div>
        `;
        
        container.innerHTML = html;
        setupVectors();
    }

    function setupVectors() {
        const canvas = document.getElementById('vecCanvas');
        const a1Input = document.getElementById('vecA1');
        const a2Input = document.getElementById('vecA2');
        const b1Input = document.getElementById('vecB1');
        const b2Input = document.getElementById('vecB2');
        const opSelect = document.getElementById('vecOp');
        const drawBtn = document.getElementById('vecDraw');
        const resultDiv = document.getElementById('vecResult');
        const ctx = canvas.getContext('2d');

        function drawVectors() {
            const baseW = 520, baseH = 440;
            const { scale } = fitProofCanvas(canvas, baseW, baseH);
            const a1 = parseInt(a1Input.value) || 0;
            const a2 = parseInt(a2Input.value) || 0;
            const b1 = parseInt(b1Input.value) || 0;
            const b2 = parseInt(b2Input.value) || 0;
            const op = opSelect.value;
            const sumX = a1 + b1, sumY = a2 + b2;

            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.save();
            ctx.scale(scale, scale);

            const maxC = Math.max(4, Math.abs(a1), Math.abs(a2), Math.abs(b1), Math.abs(b2), Math.abs(sumX), Math.abs(sumY)) + 1;
            const coordScale = Math.min((baseW / 2 - 30) / maxC, (baseH / 2 - 30) / maxC);
            const cx = baseW / 2, cy = baseH / 2;
            const PX = (gx) => cx + gx * coordScale;
            const PY = (gy) => cy - gy * coordScale;

            // --- grid ---
            ctx.lineWidth = 1;
            for (let i = -maxC; i <= maxC; i++) {
                ctx.strokeStyle = (i === 0) ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.09)';
                ctx.beginPath(); ctx.moveTo(PX(i), 0); ctx.lineTo(PX(i), baseH); ctx.stroke();
                ctx.beginPath(); ctx.moveTo(0, PY(i)); ctx.lineTo(baseW, PY(i)); ctx.stroke();
            }

            // --- axis tick numbers ---
            ctx.fillStyle = 'rgba(226,232,240,0.65)';
            ctx.font = '11px Vazirmatn, Tahoma, sans-serif';
            ctx.textAlign = 'center'; ctx.textBaseline = 'top';
            for (let i = -maxC + 1; i <= maxC - 1; i++) { if (i !== 0) ctx.fillText(String(i), PX(i), cy + 4); }
            ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
            for (let i = -maxC + 1; i <= maxC - 1; i++) { if (i !== 0) ctx.fillText(String(i), cx - 6, PY(i)); }
            ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
            ctx.fillStyle = 'rgba(226,232,240,0.85)';
            ctx.font = 'bold 13px Vazirmatn, Tahoma, sans-serif';
            ctx.fillText('x', baseW - 16, cy - 8);
            ctx.fillText('y', cx + 8, 14);

            function arrow(x1, y1, x2, y2, color, width, dash) {
                ctx.save();
                ctx.strokeStyle = color; ctx.fillStyle = color;
                ctx.lineWidth = width;
                ctx.setLineDash(dash || []);
                ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
                ctx.setLineDash([]);
                const ang = Math.atan2(y2 - y1, x2 - x1);
                const h = 13;
                ctx.beginPath();
                ctx.moveTo(x2, y2);
                ctx.lineTo(x2 - h * Math.cos(ang - Math.PI / 6), y2 - h * Math.sin(ang - Math.PI / 6));
                ctx.lineTo(x2 - h * Math.cos(ang + Math.PI / 6), y2 - h * Math.sin(ang + Math.PI / 6));
                ctx.closePath(); ctx.fill();
                ctx.restore();
            }
            function tag(text, gx, gy, color, dx = 10, dy = -10) {
                ctx.fillStyle = color;
                ctx.font = 'bold 14px Vazirmatn, Tahoma, sans-serif';
                ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
                ctx.fillText(text, PX(gx) + dx, PY(gy) + dy);
            }
            const mag = (x, y) => Math.sqrt(x * x + y * y).toFixed(2);
            const dot = a1 * b1 + a2 * b2;
            const cross = a1 * b2 - a2 * b1;
            const magA = Math.hypot(a1, a2), magB = Math.hypot(b1, b2);
            const theta = (magA && magB) ? Math.acos(Math.max(-1, Math.min(1, dot / (magA * magB)))) : 0;
            const thetaDeg = (theta * 180 / Math.PI).toFixed(1);

            if (op === 'add') {
                // Parallelogram guides
                arrow(PX(0), PY(0), PX(b1), PY(b2), 'rgba(167,139,250,0.45)', 1.5, [5, 5]);
                ctx.strokeStyle = 'rgba(255,255,255,0.18)';
                ctx.setLineDash([5, 5]); ctx.lineWidth = 1.5;
                ctx.beginPath(); ctx.moveTo(PX(b1), PY(b2)); ctx.lineTo(PX(sumX), PY(sumY)); ctx.stroke();
                ctx.setLineDash([]);
                arrow(PX(0), PY(0), PX(a1), PY(a2), '#7EC0EE', 3);
                arrow(PX(a1), PY(a2), PX(sumX), PY(sumY), '#a78bfa', 3);
                arrow(PX(0), PY(0), PX(sumX), PY(sumY), '#34d399', 3.5);
                tag(`A=(${a1},${a2})`, a1 / 2, a2 / 2, '#A8D8F5', 8, -8);
                tag(`B=(${b1},${b2})`, (a1 + sumX) / 2, (a2 + sumY) / 2, '#c4b5fd', 8, -8);
                tag(`A+B=(${sumX},${sumY})`, sumX, sumY, '#6ee7b7', 10, -10);
                resultDiv.innerHTML = `<span class="m">A + B = (${a1}+${b1}, ${a2}+${b2}) = (${sumX}, ${sumY}) ، |A+B| = ${mag(sumX, sumY)}</span>`;

            } else if (op === 'dot') {
                arrow(PX(0), PY(0), PX(a1), PY(a2), '#7EC0EE', 3);
                arrow(PX(0), PY(0), PX(b1), PY(b2), '#a78bfa', 3);
                // projection of B onto A
                if (magA > 0) {
                    const k = dot / (magA * magA);
                    const fx = a1 * k, fy = a2 * k;
                    ctx.strokeStyle = 'rgba(52,211,153,0.85)'; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
                    ctx.beginPath(); ctx.moveTo(PX(b1), PY(b2)); ctx.lineTo(PX(fx), PY(fy)); ctx.stroke();
                    ctx.setLineDash([]);
                    ctx.fillStyle = '#34d399';
                    ctx.beginPath(); ctx.arc(PX(fx), PY(fy), 4, 0, Math.PI * 2); ctx.fill();
                    arrow(PX(0), PY(0), PX(fx), PY(fy), 'rgba(52,211,153,0.9)', 2.5);
                }
                // angle arc at origin
                ctx.strokeStyle = '#fcd34d'; ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.arc(PX(0), PY(0), 30, Math.atan2(-a2, a1), Math.atan2(-b2, b1), cross > 0);
                ctx.stroke();
                tag(`A`, a1 / 2, a2 / 2, '#A8D8F5', 8, -8);
                tag(`B`, b1 / 2, b2 / 2, '#c4b5fd', 8, -8);
                resultDiv.innerHTML = `<span class="m">A · B = (${a1})(${b1}) + (${a2})(${b2}) = ${dot}  =  |A||B|cos θ ، θ ≈ ${thetaDeg}°</span>`;

            } else { // cross
                // parallelogram O, A, A+B, B
                ctx.fillStyle = cross >= 0 ? 'rgba(52,211,153,0.18)' : 'rgba(248,113,113,0.18)';
                ctx.beginPath();
                ctx.moveTo(PX(0), PY(0)); ctx.lineTo(PX(a1), PY(a2));
                ctx.lineTo(PX(sumX), PY(sumY)); ctx.lineTo(PX(b1), PY(b2)); ctx.closePath();
                ctx.fill();
                arrow(PX(0), PY(0), PX(a1), PY(a2), '#7EC0EE', 3);
                arrow(PX(0), PY(0), PX(b1), PY(b2), '#a78bfa', 3);
                ctx.strokeStyle = '#fcd34d'; ctx.lineWidth = 2.5;
                ctx.beginPath();
                ctx.arc(PX(0), PY(0), 30, Math.atan2(-a2, a1), Math.atan2(-b2, b1), cross > 0);
                ctx.stroke();
                tag(`A`, a1 / 2, a2 / 2, '#A8D8F5', 8, -8);
                tag(`B`, b1 / 2, b2 / 2, '#c4b5fd', 8, -8);
                tag(`مساحت=${Math.abs(cross)}`, sumX / 2, sumY / 2, '#fcd34d', 6, -6);
                resultDiv.innerHTML = `<span class="m">A × B = (${a1})(${b2}) − (${a2})(${b1}) = ${cross}</span>  (مساحت متوازی‌الاضلاع = ${Math.abs(cross)} ، θ ≈ ${thetaDeg}°)`;
            }

            // origin dot
            ctx.fillStyle = '#e2e8f0';
            ctx.beginPath(); ctx.arc(PX(0), PY(0), 3.5, 0, Math.PI * 2); ctx.fill();
            ctx.restore();
        }

        drawBtn.addEventListener('click', drawVectors);
        opSelect.addEventListener('change', drawVectors);
        [a1Input, a2Input, b1Input, b2Input].forEach(inp => inp.addEventListener('change', drawVectors));
        canvas._proofRedraw = drawVectors;
        drawVectors();
    }

    // ==================== CIRCLE ANGLES ====================
    function renderCircle() {
        const html = `
            <div class="proof-detail-container">
                <div class="proof-header-detail">
                    <h1>🔵 زاویه مرکزی و محاطی در دایره</h1>
                    <p>یکی از قضایای اساسی هندسه! این قضیه بیان می‌کند که زاویه مرکزی دو برابر زاویه محاطی است که هر دو نقطه‌های انتهایی یکسانی روی دایره دارند.</p>
                </div>

                <div class="proof-section">
                    <h2>📖 معرفی موضوع</h2>
                    <p><strong>زاویه مرکزی:</strong> زاویه‌ای است که رأس آن در مرکز دایره قرار دارد.</p>
                    <p><strong>زاویه محاطی:</strong> زاویه‌ای است که رأس آن روی محیط دایره قرار دارد.</p>
                    <p>هر دو زاویه نقطه‌های انتهایی یکسانی (کمان یکسان) روی دایره دارند.</p>
                </div>

                <div class="proof-section">
                    <h2>🔍 قضیه</h2>
                    <div class="formula-box">زاویه مرکزی = ۲ × زاویه محاطی</div>
                    <p>یا به‌صورت ریاضی:</p>
                    <div class="formula-box">∠مرکزی = 2∠محاطی</div>
                </div>

                <div class="proof-section">
                    <h2>📐 دیگر زاویه‌های دایره</h2>
                    <p><strong>زاویهٔ ظلّی (مماس و وتر):</strong> برابر نصف کمانِ روبه‌روی آن است.</p>
                    <div class="formula-box">∠(مماس، وتر) = ½ × کمان</div>
                    <p><strong>زاویهٔ داخلی (تقاطع دو وتر):</strong> برابر نصف مجموع دو کمان روبه‌رو است.</p>
                    <div class="formula-box">∠داخلی = ½ × (کمان₁ + کمان₂)</div>
                    <p><strong>زاویهٔ خارجی (دو قاطع از یک نقطهٔ بیرونی):</strong> برابر نصف تفاضل دو کمان است.</p>
                    <div class="formula-box">∠خارجی = ½ × (کمان بزرگ − کمان کوچک)</div>
                </div>

                <div class="proof-visual" id="circleVisual">
                    <canvas id="circleCanvas" style="max-width: 100%; height: auto;"></canvas>
                </div>

                <div class="proof-section">
                    <h2>🎮 تمرین تعاملی</h2>
                    <div class="proof-controls">
                        <label>نوع زاویه:</label>
                        <select id="circleType" style="min-width: 220px;">
                            <option value="inscribed">مرکزی و محاطی</option>
                            <option value="tangent">زاویهٔ ظلّی (مماس و وتر)</option>
                            <option value="interior">زاویهٔ داخلی (دو وتر)</option>
                            <option value="exterior">زاویهٔ خارجی (دو قاطع)</option>
                        </select>
                    </div>
                    <div class="proof-controls">
                        <label id="circleAngleLabel">کمان اصلی:</label>
                        <input id="circleAngle" type="range" min="40" max="160" value="120" step="5">
                        <span id="circleAngleValue">120°</span>
                        <button id="circleAnimate" class="proof-action-btn">🎬 نمایش</button>
                    </div>
                    <div id="circleResult" class="step-description">برای دیدن انیمیشن روی دکمه کلیک کنید</div>
                </div>

                <div class="proof-section">
                    <h2>📝 مثال آموزشی</h2>
                    <div class="example-box">
                        <h4>مثال: زاویه‌های ۶۰ درجه و ۱۲۰ درجه</h4>
                        <p>اگر زاویه محاطی ۶۰ درجه باشد:</p>
                        <p>زاویه مرکزی = ۲ × ۶۰° = ۱۲۰°</p>
                        <p>این دو زاویه روی یک کمان دایره ایجاد می‌شوند.</p>
                    </div>
                </div>

                <div class="proof-nav-buttons">
                    <button class="proof-back-btn" onclick="document.getElementById('proofs-back').click()">⬅️ بازگشت به فهرست</button>
                </div>
            </div>
        `;
        
        container.innerHTML = html;
        setupCircle();
    }

    function setupCircle() {
        const canvas = document.getElementById('circleCanvas');
        const animBtn = document.getElementById('circleAnimate');
        const angleInput = document.getElementById('circleAngle');
        const angleValue = document.getElementById('circleAngleValue');
        const angleLabel = document.getElementById('circleAngleLabel');
        const typeSelect = document.getElementById('circleType');
        const resultDiv = document.getElementById('circleResult');
        const ctx = canvas.getContext('2d');
        let animationFrame = null;

        const CW = 540, CH = 520, CR = 150;

        function beginDraw() {
            const { scale } = fitProofCanvas(canvas, CW, CH);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.save();
            ctx.scale(scale, scale);
        }
        function endDraw() { ctx.restore(); }

        function baseCircle() {
            const cX = CW / 2, cY = CH / 2 - 10;
            ctx.strokeStyle = '#A8D8F5'; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(cX, cY, CR, 0, 2 * Math.PI); ctx.stroke();
            return { cX, cY };
        }
        function ptAt(cX, cY, deg) {
            const a = deg * Math.PI / 180;
            return { x: cX + CR * Math.cos(a), y: cY - CR * Math.sin(a) };
        }
        function cDot(p, color, r = 6) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill(); }
        function cSeg(p, q, color, w = 3, dash) { ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = w; ctx.setLineDash(dash || []); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); ctx.restore(); }
        function cLabel(t, x, y, color, size = 15) { ctx.fillStyle = color; ctx.font = `bold ${size}px Vazirmatn, Tahoma, sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText(t, x, y); }
        // highlight an arc on the rim between two degree positions (CCW from d1 to d2)
        function cArc(cX, cY, d1, d2, color, w = 5) {
            ctx.strokeStyle = color; ctx.lineWidth = w;
            ctx.beginPath(); ctx.arc(cX, cY, CR, -d1 * Math.PI / 180, -d2 * Math.PI / 180, true); ctx.stroke();
        }
        function lineCircle(cX, cY, P, dir) {
            // intersections of the ray/line P + t·dir with the circle; returns degrees of the two hit points
            const fx = P.x - cX, fy = P.y - cY;
            const a = dir.x * dir.x + dir.y * dir.y;
            const b = 2 * (fx * dir.x + fy * dir.y);
            const cc = fx * fx + fy * fy - CR * CR;
            const disc = b * b - 4 * a * cc;
            if (disc < 0) return [];
            const sd = Math.sqrt(disc);
            const ts = [(-b - sd) / (2 * a), (-b + sd) / (2 * a)].sort((m, n) => m - n);
            return ts.map(t => {
                const x = P.x + t * dir.x, y = P.y + t * dir.y;
                let deg = Math.atan2(-(y - cY), x - cX) * 180 / Math.PI;
                if (deg < 0) deg += 360;
                return { x, y, deg };
            });
        }

        function drawInscribed(centralValue) {
            const angleDeg = Math.max(40, Math.min(160, centralValue));
            const centralAngle = (angleDeg * Math.PI) / 180;
            const inscribedAngleValue = Math.round(angleDeg / 2);

            const centerX = CW / 2;
            const centerY = CH / 2 - 10;
            const radius = CR;

            const aAngle = Math.PI * 0.8;
            const bAngle = aAngle - centralAngle;
            const cAngle = Math.PI + centralAngle / 2;

            const ax = centerX + radius * Math.cos(aAngle);
            const ay = centerY + radius * Math.sin(aAngle);
            const bx = centerX + radius * Math.cos(bAngle);
            const by = centerY + radius * Math.sin(bAngle);
            const cx = centerX + radius * Math.cos(cAngle);
            const cy = centerY + radius * Math.sin(cAngle);

            function drawPoint(x, y, color, r = 6) {
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.arc(x, y, r, 0, 2 * Math.PI);
                ctx.fill();
            }

            // Highlight the arc AB that both angles subtend (drawn brighter on the rim)
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.arc(centerX, centerY, radius, aAngle, bAngle, true);
            ctx.stroke();

            // Faint sector fill for the central angle ∠AOB
            ctx.fillStyle = 'rgba(248,113,113,0.12)';
            ctx.beginPath();
            ctx.moveTo(centerX, centerY);
            ctx.arc(centerX, centerY, radius, aAngle, bAngle, true);
            ctx.closePath();
            ctx.fill();

            // Radii OA, OB (central angle sides)
            ctx.strokeStyle = '#fca5a5';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(centerX, centerY); ctx.lineTo(ax, ay);
            ctx.moveTo(centerX, centerY); ctx.lineTo(bx, by);
            ctx.stroke();

            // Chords CA, CB (inscribed angle sides)
            ctx.strokeStyle = '#34d399';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(cx, cy); ctx.lineTo(ax, ay);
            ctx.moveTo(cx, cy); ctx.lineTo(bx, by);
            ctx.stroke();

            // Chord AB (the common base)
            ctx.strokeStyle = 'rgba(226,232,240,0.55)';
            ctx.lineWidth = 1.5;
            ctx.setLineDash([6, 5]);
            ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
            ctx.setLineDash([]);

            // Angle marker arc at O (central)
            ctx.strokeStyle = '#f87171';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(centerX, centerY, 34, aAngle, bAngle, true);
            ctx.stroke();

            // Angle marker arc at C (inscribed)
            ctx.strokeStyle = '#34d399';
            ctx.beginPath();
            ctx.arc(cx, cy, 30, Math.atan2(ay - cy, ax - cx), Math.atan2(by - cy, bx - cx), true);
            ctx.stroke();

            drawPoint(centerX, centerY, '#fca5a5');
            drawPoint(ax, ay, '#7EC0EE');
            drawPoint(bx, by, '#7EC0EE');
            drawPoint(cx, cy, '#34d399');

            ctx.fillStyle = '#e0f2fe';
            ctx.font = 'bold 16px Vazirmatn, Tahoma, sans-serif';
            ctx.fillText('O', centerX + 12, centerY - 12);
            ctx.fillText('A', ax + 12, ay + 4);
            ctx.fillText('B', bx - 24, by + 6);
            ctx.fillText('C', cx - 6, cy + 22);

            // Legend / values box
            ctx.fillStyle = '#fca5a5';
            ctx.font = 'bold 16px Vazirmatn, Tahoma, sans-serif';
            ctx.fillText(`∠AOB = ${angleDeg}°`, 18, CH - 44);
            ctx.fillStyle = '#6ee7b7';
            ctx.fillText(`∠ACB = ${inscribedAngleValue}°`, 18, CH - 20);
            ctx.fillStyle = '#fcd34d';
            ctx.textAlign = 'right';
            ctx.fillText(`∠AOB = 2 × ∠ACB`, CW - 18, CH - 20);
            ctx.textAlign = 'left';

            resultDiv.textContent = `✓ زاویه مرکزی ∠AOB = ${angleDeg}° و زاویه محاطی ∠ACB = ${inscribedAngleValue}° (مرکزی = ۲ × محاطی)`;
        }

        // ----- زاویهٔ ظلّی (tangent–chord) -----
        function drawTangent(value) {
            const arc = Math.max(40, Math.min(160, value));
            const { cX, cY } = baseCircle();
            const degA = 90 + arc / 2, degB = 90 - arc / 2;
            const A = ptAt(cX, cY, degA), B = ptAt(cX, cY, degB);
            // intercepted (top) arc
            cArc(cX, cY, degB, degA, '#fbbf24', 5);
            // tangent at A (perpendicular to radius OA)
            const ta = degA * Math.PI / 180;
            const tdir = { x: -Math.sin(ta), y: -Math.cos(ta) };
            cSeg({ x: A.x - tdir.x * 150, y: A.y - tdir.y * 150 }, { x: A.x + tdir.x * 150, y: A.y + tdir.y * 150 }, '#f472b6', 3);
            cSeg(A, B, '#34d399', 3);           // chord
            cSeg({ x: cX, y: cY }, A, 'rgba(252,165,165,0.6)', 2, [5, 4]); // radius
            cDot({ x: cX, y: cY }, '#fca5a5'); cDot(A, '#f472b6'); cDot(B, '#34d399');
            cLabel('A', A.x + 10, A.y, '#f9a8d4', 16);
            cLabel('B', B.x - 22, B.y + 4, '#6ee7b7', 16);
            cLabel('O', cX + 10, cY - 10, '#fca5a5', 15);
            cLabel(`زاویهٔ ظلّی = ${(arc / 2).toFixed(0)}°`, 18, CH - 44, '#f9a8d4', 16);
            cLabel(`کمان روبه‌رو = ${arc}°`, 18, CH - 20, '#fcd34d', 16);
            resultDiv.innerHTML = `<span class="m">∠(مماس، وتر) = ½ × ${arc}° = ${(arc / 2).toFixed(0)}°</span>`;
        }

        // ----- زاویهٔ داخلی (two chords intersecting inside) -----
        function drawInterior(value) {
            const rot = (value - 100) * 0.6;
            const { cX, cY } = baseCircle();
            const degA = 165, degB = 345, degC = 70 + rot, degD = 250 + rot;
            const A = ptAt(cX, cY, degA), B = ptAt(cX, cY, degB), C = ptAt(cX, cY, degC), D = ptAt(cX, cY, degD);
            const arcAC = Math.abs(degA - degC), arcBD = Math.abs(degB - degD);
            const angle = (arcAC + arcBD) / 2;
            cArc(cX, cY, degC, degA, '#fbbf24', 5);  // arc AC
            cArc(cX, cY, degD, degB, '#38bdf8', 5);  // arc BD
            cSeg(A, B, '#34d399', 3); cSeg(C, D, '#f472b6', 3);
            cDot(A, '#34d399'); cDot(B, '#34d399'); cDot(C, '#f472b6'); cDot(D, '#f472b6');
            cLabel('A', A.x - 22, A.y, '#6ee7b7', 15); cLabel('B', B.x + 8, B.y, '#6ee7b7', 15);
            cLabel('C', C.x + 8, C.y, '#f9a8d4', 15); cLabel('D', D.x - 22, D.y + 6, '#f9a8d4', 15);
            cLabel(`زاویهٔ داخلی = ${angle.toFixed(0)}°`, 18, CH - 44, '#e0f2fe', 16);
            cLabel(`= ½(${arcAC.toFixed(0)}° + ${arcBD.toFixed(0)}°)`, 18, CH - 20, '#fcd34d', 15);
            resultDiv.innerHTML = `<span class="m">∠داخلی = ½(${arcAC.toFixed(0)}° + ${arcBD.toFixed(0)}°) = ${angle.toFixed(0)}°</span>`;
        }

        // ----- زاویهٔ خارجی (two secants from an external point) -----
        function drawExterior(value) {
            const { cX, cY } = baseCircle();
            const beta = (5 + (value - 40) / 120 * 18) * Math.PI / 180; // half-angle between secants
            const P = { x: cX + CR * 1.5, y: cY };
            const baseDir = { x: -1, y: 0 };
            function rot(d, ang) { return { x: d.x * Math.cos(ang) - d.y * Math.sin(ang), y: d.x * Math.sin(ang) + d.y * Math.cos(ang) }; }
            const d1 = rot(baseDir, beta), d2 = rot(baseDir, -beta);
            const h1 = lineCircle(cX, cY, P, d1), h2 = lineCircle(cX, cY, P, d2);
            if (h1.length < 2 || h2.length < 2) { resultDiv.textContent = 'زاویه را کمی تغییر دهید'; return; }
            const near1 = h1[0], far1 = h1[1], near2 = h2[0], far2 = h2[1];
            const arcRaw = (x, y) => { const d = Math.abs(x - y); return Math.min(d, 360 - d); };
            const farArc = arcRaw(far1.deg, far2.deg), nearArc = arcRaw(near1.deg, near2.deg);
            const angle = (farArc - nearArc) / 2;
            cArc(cX, cY, Math.min(far1.deg, far2.deg), Math.max(far1.deg, far2.deg), '#fbbf24', 5);
            cArc(cX, cY, Math.min(near1.deg, near2.deg), Math.max(near1.deg, near2.deg), '#38bdf8', 5);
            cSeg(P, far1, '#f472b6', 2.5); cSeg(P, far2, '#f472b6', 2.5);
            cDot(P, '#f9a8d4'); cDot(near1, '#38bdf8'); cDot(far1, '#fbbf24'); cDot(near2, '#38bdf8'); cDot(far2, '#fbbf24');
            cLabel('P', P.x + 6, P.y + 4, '#f9a8d4', 16);
            cLabel(`زاویهٔ خارجی = ${angle.toFixed(0)}°`, 18, CH - 44, '#e0f2fe', 16);
            cLabel(`= ½(${farArc.toFixed(0)}° − ${nearArc.toFixed(0)}°)`, 18, CH - 20, '#fcd34d', 15);
            resultDiv.innerHTML = `<span class="m">∠خارجی = ½(${farArc.toFixed(0)}° − ${nearArc.toFixed(0)}°) = ${angle.toFixed(0)}°</span>`;
        }

        function drawCircle(value) {
            beginDraw();
            const t = typeSelect ? typeSelect.value : 'inscribed';
            if (t === 'tangent') drawTangent(value);
            else if (t === 'interior') drawInterior(value);
            else if (t === 'exterior') drawExterior(value);
            else { baseCircle(); drawInscribed(value); }
            endDraw();
        }

        function updateCircleValue(value) {
            angleValue.textContent = `${value}°`;
            drawCircle(value);
        }

        function animateCircle() {
            if (animationFrame) {
                cancelAnimationFrame(animationFrame);
                animationFrame = null;
            }
            const start = performance.now();
            const fromValue = Number(angleInput.value);
            const toValue = fromValue === 120 ? 60 : 120;
            const duration = 1000;

            function step(timestamp) {
                const progress = Math.min(1, (timestamp - start) / duration);
                const eased = 0.5 - 0.5 * Math.cos(Math.PI * progress);
                const value = Math.round(fromValue + (toValue - fromValue) * eased);
                angleInput.value = value;
                updateCircleValue(value);
                if (progress < 1) {
                    animationFrame = requestAnimationFrame(step);
                } else {
                    animationFrame = null;
                }
            }
            animationFrame = requestAnimationFrame(step);
        }

        const labelByType = {
            inscribed: 'زاویه مرکزی:', tangent: 'کمان روبه‌رو:',
            interior: 'موقعیت وترها:', exterior: 'بازشدگی قاطع‌ها:'
        };
        angleInput.addEventListener('input', () => updateCircleValue(Number(angleInput.value)));
        animBtn.addEventListener('click', animateCircle);
        if (typeSelect) {
            typeSelect.addEventListener('change', () => {
                if (angleLabel) angleLabel.textContent = labelByType[typeSelect.value] || 'مقدار:';
                updateCircleValue(Number(angleInput.value));
            });
        }
        updateCircleValue(Number(angleInput.value));
        canvas._proofRedraw = () => updateCircleValue(Number(angleInput.value));
    }

    // ==================== ALGEBRA PROOFS ====================
    function renderAlgebra() {
        const html = `
            <div class="proof-detail-container">
                <div class="proof-header-detail">
                    <h1>🔢 اثبات‌های جبری</h1>
                    <p>معادلات، اتحادهای جبری، و قوانین اعداد که پایه‌های ریاضیات هستند.</p>
                </div>

                <div class="proof-section">
                    <h2>📖 اتحادهای مهم</h2>

                    <div class="identity-name">اتحاد مربع دوجمله‌ای (مجموع)</div>
                    <div class="formula-box">(a + b)² = a² + 2ab + b²</div>
                    <p><strong>اثبات:</strong> <span class="m">(a+b)(a+b) = a·a + a·b + b·a + b·b = a² + 2ab + b²</span></p>

                    <div class="identity-name">اتحاد مربع دوجمله‌ای (تفاضل)</div>
                    <div class="formula-box">(a − b)² = a² − 2ab + b²</div>
                    <p><strong>اثبات:</strong> <span class="m">(a−b)(a−b) = a² − a·b − b·a + b² = a² − 2ab + b²</span></p>

                    <div class="identity-name">اتحاد مزدوج (تفاضل مربع‌ها)</div>
                    <div class="formula-box">a² − b² = (a − b)(a + b)</div>
                    <p><strong>اثبات:</strong> <span class="m">(a−b)(a+b) = a² + ab − ab − b² = a² − b²</span></p>

                    <div class="identity-name">اتحاد جمله مشترک</div>
                    <div class="formula-box">(x + a)(x + b) = x² + (a + b)x + ab</div>
                    <p><strong>اثبات:</strong> <span class="m">(x+a)(x+b) = x² + bx + ax + ab = x² + (a+b)x + ab</span></p>

                    <div class="identity-name">مجموع مکعب‌ها</div>
                    <div class="formula-box">a³ + b³ = (a + b)(a² − ab + b²)</div>
                    <p><strong>اثبات:</strong> بسط سمت راست دقیقاً برابر مجموع مکعب‌ها می‌شود.</p>

                    <div class="identity-name">تفاضل مکعب‌ها</div>
                    <div class="formula-box">a³ − b³ = (a − b)(a² + ab + b²)</div>
                    <p><strong>اثبات:</strong> با ضرب دو عاملِ سمت راست و ساده‌سازی، عبارت به <span class="m">a³ − b³</span> می‌رسد.</p>

                    <div class="identity-name">مکعب دوجمله‌ای</div>
                    <div class="formula-box">(a + b)³ = a³ + 3a²b + 3ab² + b³</div>
                    <div class="formula-box">(a − b)³ = a³ − 3a²b + 3ab² − b³</div>

                    <div class="identity-name">اتحاد اویلر</div>
                    <div class="formula-box">a³ + b³ + c³ − 3abc = (a + b + c)(a² + b² + c² − ab − bc − ca)</div>
                    <p><strong>اثبات:</strong> این اتحاد نشان می‌دهد هرگاه <span class="m">a + b + c = 0</span> باشد، آن‌گاه <span class="m">a³ + b³ + c³ = 3abc</span>.</p>
                </div>

                <div class="proof-section">
                    <h2>📐 نمایش هندسی تعاملی</h2>
                    <div class="proof-controls">
                        <label>انتخاب اتحاد:</label>
                        <select id="algebraType" style="min-width: 230px;">
                            <option value="square">مربع مجموع (a+b)²</option>
                            <option value="diff-squares">تفاضل مربع‌ها a² − b²</option>
                            <option value="common-term">جمله مشترک (x+a)(x+b)</option>
                            <option value="sum-cube">مجموع مکعب‌ها a³ + b³</option>
                            <option value="diff-cube">تفاضل مکعب‌ها a³ − b³</option>
                            <option value="binomial-cube">مکعب دوجمله‌ای (a+b)³</option>
                            <option value="euler">اتحاد اویلر</option>
                        </select>
                        <label>a =</label>
                        <input id="algA" type="number" value="3" min="1" max="10" style="width: 50px;">
                        <label>b =</label>
                        <input id="algB" type="number" value="2" min="1" max="10" style="width: 50px;">
                        <span id="algCGroup" style="display:none;">
                            <label id="algCLabel">c =</label>
                            <input id="algC" type="number" value="1" min="1" max="10" style="width: 50px;">
                        </span>
                        <button id="algCalc" class="proof-action-btn">🧮 محاسبه و رسم</button>
                    </div>
                    <div id="algResult" class="step-description">اتحاد را انتخاب کنید، مقادیر را وارد کنید و «محاسبه و رسم» را بزنید.</div>
                </div>

                <div class="proof-visual" id="algVisual">
                    <canvas id="algCanvas"></canvas>
                </div>

                <div class="proof-section">
                    <h2>📝 مثال‌های عملی</h2>
                    <div class="example-box">
                        <h4>مثال ۱: (3+2)²</h4>
                        <p>(3+2)² = 3² + 2(3)(2) + 2² = 9 + 12 + 4 = 25</p>
                        
                        <h4>مثال ۲: 9² - 1² = (9-1)(9+1)</h4>
                        <p>81 - 1 = 8 × 10 = 80 ✓</p>
                        
                        <h4>مثال ۳: 2³ + 3³ = (2+3)(4-6+9)</h4>
                        <p>8 + 27 = 5 × 7 = 35 ✓</p>
                    </div>
                </div>

                <div class="proof-nav-buttons">
                    <button class="proof-back-btn" onclick="document.getElementById('proofs-back').click()">⬅️ بازگشت به فهرست</button>
                </div>
            </div>
        `;
        
        container.innerHTML = html;
        setupAlgebra();
    }

    function setupAlgebra() {
        const typeSelect = document.getElementById('algebraType');
        const aInput = document.getElementById('algA');
        const bInput = document.getElementById('algB');
        const cInput = document.getElementById('algC');
        const cGroup = document.getElementById('algCGroup');
        const cLabel = document.getElementById('algCLabel');
        const calcBtn = document.getElementById('algCalc');
        const resultDiv = document.getElementById('algResult');
        const canvas = document.getElementById('algCanvas');
        const ctx = canvas.getContext('2d');

        // Show/relabel the third input only for the identities that need it.
        function syncControls() {
            const t = typeSelect.value;
            if (t === 'common-term') { cGroup.style.display = 'inline'; cLabel.textContent = 'x ='; }
            else if (t === 'euler') { cGroup.style.display = 'inline'; cLabel.textContent = 'c ='; }
            else { cGroup.style.display = 'none'; }
        }

        function drawAlgebra() {
            syncControls();
            const a = parseInt(aInput.value) || 3;
            const b = parseInt(bInput.value) || 2;
            const c = parseInt(cInput.value) || 1;
            const type = typeSelect.value;

            const baseW = 520, baseH = 420;
            const { scale: viewScale } = fitProofCanvas(canvas, baseW, baseH);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.save();
            ctx.scale(viewScale, viewScale);

            const span = (type === 'square' || type === 'common-term')
                ? (a + b + (type === 'common-term' ? c : 0))
                : Math.max(a, b, type === 'euler' ? c : 0);
            const sc = Math.min(38, Math.floor(280 / Math.max(2, type === 'common-term' ? c + a : span)));

            function centerBox(w, h) {
                return { ox: (baseW - w) / 2, oy: Math.max(44, (baseH - h) / 2) };
            }

            // Canvas-only: force LTR math + English digits so mixed expressions don't break.
            function toEnDigits(s) {
                const persian = '۰۱۲۳۴۵۶۷۸۹';
                const arabic = '٠١٢٣٤٥٦٧٨٩';
                return String(s)
                    .replace(/[۰-۹]/g, ch => {
                        const i = persian.indexOf(ch);
                        return i >= 0 ? String(i) : ch;
                    })
                    .replace(/[٠-٩]/g, ch => {
                        const i = arabic.indexOf(ch);
                        return i >= 0 ? String(i) : ch;
                    });
            }

            function lab(text, x, y, color, size = 15, align = 'center') {
                const t = '\u2066' + toEnDigits(text) + '\u2069';
                ctx.fillStyle = color;
                ctx.font = `bold ${size}px Vazirmatn, Tahoma, sans-serif`;
                ctx.direction = 'ltr';
                ctx.textAlign = align;
                ctx.textBaseline = 'middle';
                ctx.fillText(t, x, y);
                ctx.direction = 'inherit';
                ctx.textAlign = 'left';
                ctx.textBaseline = 'alphabetic';
            }

            function drawTermBars(terms, caption) {
                const total = terms.reduce((s, t) => s + Math.abs(t.value), 0) || 1;
                const w = baseW - 80, h = 78;
                const x0 = 40, y = (baseH - h) / 2;
                let cur = x0;
                terms.forEach(t => {
                    const seg = Math.abs(t.value) / total * w;
                    ctx.fillStyle = t.color;
                    ctx.fillRect(cur, y, seg, h);
                    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
                    ctx.lineWidth = 1.5;
                    ctx.strokeRect(cur, y, seg, h);
                    if (seg > 36) {
                        lab(t.label, cur + seg / 2, y + h / 2 - 11, '#0b1220', 14);
                        lab(String(t.value), cur + seg / 2, y + h / 2 + 12, '#0b1220', 13);
                    }
                    cur += seg;
                });
                lab(caption, baseW / 2, y - 26, '#dbeafe', 16);
                lab(`مجموع = ${terms.reduce((s, t) => s + t.value, 0)}`, baseW / 2, y + h + 30, '#6ee7b7', 17);
            }

            let result, formula, proof;

            if (type === 'square') {
                result = a * a + 2 * a * b + b * b;
                formula = `(${a}+${b})² = ${a}² + 2·${a}·${b} + ${b}² = ${result}`;
                proof = `${a * a} + ${2 * a * b} + ${b * b} = ${result}`;

                const S = (a + b) * sc;
                const { ox, oy } = centerBox(S, S);
                ctx.fillStyle = 'rgba(239,68,68,0.22)'; ctx.fillRect(ox, oy, a * sc, a * sc);
                ctx.fillStyle = 'rgba(34,197,94,0.22)'; ctx.fillRect(ox + a * sc, oy, b * sc, a * sc);
                ctx.fillStyle = 'rgba(34,197,94,0.22)'; ctx.fillRect(ox, oy + a * sc, a * sc, b * sc);
                ctx.fillStyle = 'rgba(168,85,247,0.22)'; ctx.fillRect(ox + a * sc, oy + a * sc, b * sc, b * sc);
                ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(ox + a * sc, oy); ctx.lineTo(ox + a * sc, oy + S);
                ctx.moveTo(ox, oy + a * sc); ctx.lineTo(ox + S, oy + a * sc);
                ctx.stroke();
                ctx.strokeStyle = '#7EC0EE'; ctx.lineWidth = 2.5; ctx.strokeRect(ox, oy, S, S);
                lab(`a²=${a * a}`, ox + a * sc / 2, oy + a * sc / 2, '#fecaca', 14);
                lab(`ab=${a * b}`, ox + a * sc + b * sc / 2, oy + a * sc / 2, '#bbf7d0', 13);
                lab(`ab=${a * b}`, ox + a * sc / 2, oy + a * sc + b * sc / 2, '#bbf7d0', 13);
                lab(`b²=${b * b}`, ox + a * sc + b * sc / 2, oy + a * sc + b * sc / 2, '#e9d5ff', 14);
                lab(`a=${a}`, ox + a * sc / 2, oy - 14, '#A8D8F5', 13);
                lab(`b=${b}`, ox + a * sc + b * sc / 2, oy - 14, '#A8D8F5', 13);
                lab(`a=${a}`, ox - 22, oy + a * sc / 2, '#A8D8F5', 13, 'right');
                lab(`b=${b}`, ox - 22, oy + a * sc + b * sc / 2, '#A8D8F5', 13, 'right');

            } else if (type === 'diff-squares') {
                result = a * a - b * b;
                formula = `${a}² − ${b}² = (${a}−${b})(${a}+${b}) = ${a - b}×${a + b} = ${result}`;
                proof = `${a * a} − ${b * b} = ${result}`;

                const S = a * sc;
                const { ox, oy } = centerBox(S, S + 40);
                ctx.fillStyle = 'rgba(174, 208, 234, 0.20)'; ctx.fillRect(ox, oy, S, S);
                ctx.strokeStyle = '#7EC0EE'; ctx.lineWidth = 2.5; ctx.strokeRect(ox, oy, S, S);
                ctx.fillStyle = '#0f172a'; ctx.fillRect(ox + (a - b) * sc, oy, b * sc, b * sc);
                ctx.fillStyle = 'rgba(239,68,68,0.25)'; ctx.fillRect(ox + (a - b) * sc, oy, b * sc, b * sc);
                ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 2; ctx.setLineDash([5, 4]);
                ctx.strokeRect(ox + (a - b) * sc, oy, b * sc, b * sc); ctx.setLineDash([]);
                lab(`a²−b²`, ox + (a - b) * sc / 2, oy + S - 16, '#bfdbfe', 14);
                lab(`−b²`, ox + (a - b) * sc + b * sc / 2, oy + b * sc / 2, '#fecaca', 12);
                lab(`a=${a}`, ox + S / 2, oy - 14, '#A8D8F5', 13);
                lab(`b=${b}`, ox + (a - b) * sc + b * sc / 2, oy - 14, '#fca5a5', 12);
                lab(`a²−b² = ${result}`, ox + S / 2, oy + S + 22, '#6ee7b7', 15);
                lab(`= (${a}−${b})(${a}+${b})`, ox + S / 2, oy + S + 44, '#A8D8F5', 13);

            } else if (type === 'common-term') {
                const x = c;
                result = (x + a) * (x + b);
                formula = `(${x}+${a})(${x}+${b}) = ${x}² + (${a}+${b})·${x} + ${a}·${b} = ${result}`;
                proof = `${x + a} × ${x + b} = ${result}`;

                const w = x + a, h = x + b;
                const scl = Math.min(38, Math.floor(280 / Math.max(2, Math.max(w, h))));
                const W = w * scl, H = h * scl;
                const { ox, oy } = centerBox(W, H);
                ctx.fillStyle = 'rgba(239,68,68,0.22)'; ctx.fillRect(ox, oy, x * scl, x * scl);
                ctx.fillStyle = 'rgba(34,197,94,0.22)'; ctx.fillRect(ox + x * scl, oy, a * scl, x * scl);
                ctx.fillStyle = 'rgba(174, 208, 234, 0.22)'; ctx.fillRect(ox, oy + x * scl, x * scl, b * scl);
                ctx.fillStyle = 'rgba(168,85,247,0.22)'; ctx.fillRect(ox + x * scl, oy + x * scl, a * scl, b * scl);
                ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(ox + x * scl, oy); ctx.lineTo(ox + x * scl, oy + H);
                ctx.moveTo(ox, oy + x * scl); ctx.lineTo(ox + W, oy + x * scl);
                ctx.stroke();
                ctx.strokeStyle = '#7EC0EE'; ctx.lineWidth = 2.5; ctx.strokeRect(ox, oy, W, H);
                lab(`x²=${x * x}`, ox + x * scl / 2, oy + x * scl / 2, '#fecaca', 14);
                lab(`ax=${a * x}`, ox + x * scl + a * scl / 2, oy + x * scl / 2, '#bbf7d0', 13);
                lab(`bx=${b * x}`, ox + x * scl / 2, oy + x * scl + b * scl / 2, '#bfdbfe', 13);
                lab(`ab=${a * b}`, ox + x * scl + a * scl / 2, oy + x * scl + b * scl / 2, '#e9d5ff', 13);
                lab(`x=${x}`, ox + x * scl / 2, oy - 14, '#A8D8F5', 13);
                lab(`a=${a}`, ox + x * scl + a * scl / 2, oy - 14, '#86efac', 13);
                lab(`b=${b}`, ox - 22, oy + x * scl + b * scl / 2, '#A8D8F5', 13, 'right');

            } else if (type === 'sum-cube') {
                result = a * a * a + b * b * b;
                formula = `${a}³ + ${b}³ = (${a}+${b})(${a}²−${a}·${b}+${b}²) = ${result}`;
                proof = `${a * a * a} + ${b * b * b} = ${result}`;
                drawTermBars([
                    { label: 'a³', value: a ** 3, color: 'rgba(174, 208, 234, 0.85)' },
                    { label: 'b³', value: b ** 3, color: 'rgba(168,85,247,0.8)' }
                ], `a³ + b³ = (a+b)(a²−ab+b²)`);

            } else if (type === 'diff-cube') {
                result = a * a * a - b * b * b;
                formula = `${a}³ − ${b}³ = (${a}−${b})(${a}²+${a}·${b}+${b}²) = ${result}`;
                proof = `${a * a * a} − ${b * b * b} = ${result}`;
                drawTermBars([
                    { label: 'a³', value: a ** 3, color: 'rgba(174, 208, 234, 0.85)' },
                    { label: '−b³', value: -(b ** 3), color: 'rgba(248,113,113,0.8)' }
                ], `a³ − b³ = (a−b)(a²+ab+b²)`);

            } else if (type === 'binomial-cube') {
                result = Math.pow(a + b, 3);
                formula = `(${a}+${b})³ = ${a}³ + 3·${a}²·${b} + 3·${a}·${b}² + ${b}³ = ${result}`;
                proof = `(${a}+${b})³ = ${result}`;
                drawTermBars([
                    { label: 'a³', value: a ** 3, color: 'rgba(174, 208, 234, 0.85)' },
                    { label: '3a²b', value: 3 * a * a * b, color: 'rgba(52,211,153,0.8)' },
                    { label: '3ab²', value: 3 * a * b * b, color: 'rgba(250,204,21,0.8)' },
                    { label: 'b³', value: b ** 3, color: 'rgba(168,85,247,0.8)' }
                ], `(a+b)³ = a³ + 3a²b + 3ab² + b³`);

            } else if (type === 'euler') {
                // a³ + b³ + c³ − 3abc = (a+b+c)(a²+b²+c² − ab − bc − ca)
                const left = a ** 3 + b ** 3 + c ** 3 - 3 * a * b * c;
                const right = (a + b + c) * (a * a + b * b + c * c - a * b - b * c - c * a);
                result = left;
                formula = `${a}³+${b}³+${c}³−3·${a}·${b}·${c} = (${a}+${b}+${c})(${a}²+${b}²+${c}²−${a}·${b}−${b}·${c}−${c}·${a}) = ${result}`;
                proof = `سمت چپ = ${left}  ،  سمت راست = ${right}  →  ${left === right ? 'برابرند ✓' : 'خطا'}`;
                drawTermBars([
                    { label: 'a³', value: a ** 3, color: 'rgba(174, 208, 234, 0.85)' },
                    { label: 'b³', value: b ** 3, color: 'rgba(52,211,153,0.8)' },
                    { label: 'c³', value: c ** 3, color: 'rgba(250,204,21,0.8)' },
                    { label: '−3abc', value: -3 * a * b * c, color: 'rgba(248,113,113,0.8)' }
                ], `a³ + b³ + c³ − 3abc = (a+b+c)(…)`);

            } else {
                result = a * a * a + b * b * b;
                formula = `${a}³ + ${b}³ = ${result}`;
                proof = `${a * a * a} + ${b * b * b} = ${result}`;
                drawTermBars([
                    { label: 'a³', value: a ** 3, color: 'rgba(174, 208, 234, 0.85)' },
                    { label: 'b³', value: b ** 3, color: 'rgba(168,85,247,0.8)' }
                ], `a³ + b³`);
            }
            
            resultDiv.innerHTML = `<strong>فرمول:</strong> <span class="m">${formula}</span><br><strong>محاسبه:</strong> ${proof}`;
            ctx.restore();
        }
        
        calcBtn.addEventListener('click', drawAlgebra);
        typeSelect.addEventListener('change', drawAlgebra);
        aInput.addEventListener('change', drawAlgebra);
        bInput.addEventListener('change', drawAlgebra);
        cInput.addEventListener('change', drawAlgebra);
        canvas._proofRedraw = drawAlgebra;
        drawAlgebra();
    }

    // ==================== GEOMETRY PROOFS ====================
    function renderGeometry() {
        const html = `
            <div class="proof-detail-container">
                <div class="proof-header-detail">
                    <h1>🔺 قضایای هندسی (هم‌نهشتی و تشابه)</h1>
                    <p>قضایایی که می‌توانند نشان دهند دو مثلث یکسان یا مشابه هستند.</p>
                </div>

                <div class="proof-section">
                    <h2>📖 حالت‌های هم‌نهشتی</h2>
                    <h3>۱. حالت (SAS) - دو ضلع و زاویه بین</h3>
                    <p>اگر دو ضلع و زاویه بین آن‌ها در یک مثلث برابر باشد، مثلث‌ها هم‌نهشتند.</p>
                    
                    <h3>۲. حالت (ASA) - دو زاویه و ضلع بین</h3>
                    <p>اگر دو زاویه و ضلع بین آن‌ها برابر باشد، مثلث‌ها هم‌نهشتند.</p>
                    
                    <h3>۳. حالت (SSS) - سه ضلع</h3>
                    <p>اگر سه ضلع متناظر برابر باشند، مثلث‌ها هم‌نهشتند.</p>
                    
                    <h3>۴. حالت (HL) - وتر و ساق (مثلث قائم)</h3>
                    <p>اگر وتر و یک ساق برابر باشند، مثلث‌های قائم هم‌نهشتند.</p>
                </div>

                <div class="proof-visual" id="geoVisual">
                    <canvas id="geoCanvas" style="max-width: 100%; height: auto;"></canvas>
                </div>

                <div class="proof-section">
                    <h2>🎮 تمرین تعاملی</h2>
                    <div class="proof-controls">
                        <label>انتخاب حالت:</label>
                        <select id="geoType" style="min-width: 200px;">
                            <option value="sas">SAS (دو ضلع و زاویه)</option>
                            <option value="asa">ASA (دو زاویه و ضلع)</option>
                            <option value="sss">SSS (سه ضلع)</option>
                            <option value="hl">HL (وتر و ساق)</option>
                        </select>
                    </div>
                </div>

                <div class="proof-section">
                    <h2>📝 قضیه تالس (تناسب در مثلث)</h2>
                    <p>اگر خطی موازی یک ضلع مثلث رسم شود، دو ضلع دیگر را به نسبت برابر تقسیم می‌کند:</p>
                    <div class="formula-box">AD / DB = AE / EC</div>
                </div>

                <div class="proof-visual" id="thalesVisual">
                    <canvas id="thalesCanvas" style="max-width: 100%; height: auto;"></canvas>
                </div>

                <div class="proof-section">
                    <h2>🎮 تمرین تعاملی تالس</h2>
                    <div class="proof-controls">
                        <label>موقعیت خط موازی (DE):</label>
                        <input id="thalesPos" type="range" min="15" max="85" value="55" step="1">
                        <span id="thalesPosValue">55٪</span>
                    </div>
                    <div id="thalesResult" class="step-description">خط موازی را جابه‌جا کنید تا برابری نسبت‌ها را ببینید</div>
                </div>

                <div class="proof-nav-buttons">
                    <button class="proof-back-btn" onclick="document.getElementById('proofs-back').click()">⬅️ بازگشت به فهرست</button>
                </div>
            </div>
        `;
        
        container.innerHTML = html;
        setupGeometry();
        setupThales();
    }

    function setupThales() {
        const canvas = document.getElementById('thalesCanvas');
        const slider = document.getElementById('thalesPos');
        const posValue = document.getElementById('thalesPosValue');
        const resultDiv = document.getElementById('thalesResult');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const A = { x: 260, y: 60 }, B = { x: 70, y: 370 }, C = { x: 450, y: 370 };
        const lerp = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
        const dist = (p, q) => Math.hypot(q.x - p.x, q.y - p.y);

        function lbl(t, x, y, color, size = 15) {
            ctx.fillStyle = color; ctx.font = `bold ${size}px Vazirmatn, Tahoma, sans-serif`;
            ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t, x, y);
            ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
        }

        function draw() {
            const t = Math.max(0.15, Math.min(0.85, Number(slider.value) / 100));
            posValue.textContent = `${Math.round(t * 100)}٪`;
            const baseW = 520, baseH = 430;
            const { scale } = fitProofCanvas(canvas, baseW, baseH);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.save();
            ctx.scale(scale, scale);

            const D = lerp(A, B, t), E = lerp(A, C, t);
            // triangle
            ctx.strokeStyle = '#7EC0EE'; ctx.lineWidth = 3; ctx.fillStyle = 'rgba(174, 208, 234, 0.10)';
            ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(B.x, B.y); ctx.lineTo(C.x, C.y); ctx.closePath();
            ctx.fill(); ctx.stroke();
            // upper sub-triangle ADE highlighted
            ctx.fillStyle = 'rgba(52,211,153,0.16)';
            ctx.beginPath(); ctx.moveTo(A.x, A.y); ctx.lineTo(D.x, D.y); ctx.lineTo(E.x, E.y); ctx.closePath(); ctx.fill();
            // DE parallel line
            ctx.strokeStyle = '#34d399'; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.moveTo(D.x, D.y); ctx.lineTo(E.x, E.y); ctx.stroke();

            ctx.fillStyle = '#e2e8f0';
            [A, B, C, D, E].forEach(p => { ctx.beginPath(); ctx.arc(p.x, p.y, 4, 0, Math.PI * 2); ctx.fill(); });
            lbl('A', A.x, A.y - 16, '#A8D8F5', 16);
            lbl('B', B.x - 16, B.y + 8, '#A8D8F5', 16);
            lbl('C', C.x + 16, C.y + 8, '#A8D8F5', 16);
            lbl('D', D.x - 18, D.y, '#6ee7b7', 15);
            lbl('E', E.x + 18, E.y, '#6ee7b7', 15);

            const AD = dist(A, D), DB = dist(D, B), AE = dist(A, E), EC = dist(E, C);
            const ratio = (t / (1 - t));
            lbl(`AD/DB = ${(AD / DB).toFixed(2)}`, 130, 410, '#6ee7b7', 15);
            lbl(`AE/EC = ${(AE / EC).toFixed(2)}`, 390, 410, '#6ee7b7', 15);
            resultDiv.innerHTML = `<span class="m">AD/DB = AE/EC = ${ratio.toFixed(2)}</span>  ←  چون DE موازی BC است، نسبت‌ها برابرند.`;
            ctx.restore();
        }

        slider.addEventListener('input', draw);
        canvas._proofRedraw = draw;
        draw();
    }

    function setupGeometry() {
        const canvas = document.getElementById('geoCanvas');
        const typeSelect = document.getElementById('geoType');
        const ctx = canvas.getContext('2d');

        const MARK = '#fbbf24'; // amber accent for "equal" markings

        function unitVec(from, to) {
            const dx = to.x - from.x, dy = to.y - from.y;
            const l = Math.hypot(dx, dy) || 1;
            return { x: dx / l, y: dy / l };
        }

        function centroid(pts) {
            return {
                x: (pts[0].x + pts[1].x + pts[2].x) / 3,
                y: (pts[0].y + pts[1].y + pts[2].y) / 3
            };
        }

        function drawTri(pts, stroke, fill) {
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            ctx.lineTo(pts[1].x, pts[1].y);
            ctx.lineTo(pts[2].x, pts[2].y);
            ctx.closePath();
            if (fill) { ctx.fillStyle = fill; ctx.fill(); }
            ctx.strokeStyle = stroke;
            ctx.lineWidth = 3;
            ctx.stroke();
        }

        function labelVerts(pts, names, color) {
            const cen = centroid(pts);
            ctx.fillStyle = color;
            ctx.font = 'bold 15px Vazirmatn, Tahoma, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            pts.forEach((p, i) => {
                const d = unitVec(cen, p);
                ctx.fillText(names[i], p.x + d.x * 18, p.y + d.y * 18);
            });
        }

        // perpendicular tick marks at the midpoint of segment p-q (count = how many)
        function ticks(p, q, count) {
            const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
            const u = unitVec(p, q);
            const n = { x: -u.y, y: u.x };
            const gap = 6, half = 7;
            ctx.strokeStyle = MARK;
            ctx.lineWidth = 2;
            for (let i = 0; i < count; i++) {
                const off = (i - (count - 1) / 2) * gap;
                const cx = mx + u.x * off, cy = my + u.y * off;
                ctx.beginPath();
                ctx.moveTo(cx - n.x * half, cy - n.y * half);
                ctx.lineTo(cx + n.x * half, cy + n.y * half);
                ctx.stroke();
            }
        }

        // small arc(s) marking the interior angle at vertex v (between rays v->p1 and v->p2)
        function angleArc(v, p1, p2, count) {
            const a1 = Math.atan2(p1.y - v.y, p1.x - v.x);
            const a2 = Math.atan2(p2.y - v.y, p2.x - v.x);
            let diff = a2 - a1;
            while (diff <= -Math.PI) diff += 2 * Math.PI;
            while (diff > Math.PI) diff -= 2 * Math.PI;
            ctx.strokeStyle = MARK;
            ctx.lineWidth = 2;
            for (let i = 0; i < count; i++) {
                const r = 17 + i * 5;
                ctx.beginPath();
                ctx.arc(v.x, v.y, r, a1, a1 + diff, diff < 0);
                ctx.stroke();
            }
        }

        function rightAngleMark(v, p1, p2) {
            const u = unitVec(v, p1), w = unitVec(v, p2);
            const s = 14;
            const a = { x: v.x + u.x * s, y: v.y + u.y * s };
            const b = { x: v.x + u.x * s + w.x * s, y: v.y + u.y * s + w.y * s };
            const c = { x: v.x + w.x * s, y: v.y + w.y * s };
            ctx.strokeStyle = MARK;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.lineTo(c.x, c.y);
            ctx.stroke();
        }

        function caption(text) {
            ctx.fillStyle = '#94a3b8';
            ctx.font = 'bold 15px Vazirmatn, Tahoma, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(text, 260, 36);
        }

        function conclusion(text) {
            ctx.fillStyle = '#dbeafe';
            ctx.font = 'bold 18px Vazirmatn, Tahoma, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(text, 260, 432);
        }

        const blueStroke = '#5AA8D8', blueFill = 'rgba(174, 208, 234, 0.16)', blueLabel = '#A8D8F5';
        const greenStroke = '#10b981', greenFill = 'rgba(16,185,129,0.16)', greenLabel = '#6ee7b7';

        function drawGeometry() {
            const type = typeSelect.value;
            const baseW = 520, baseH = 460;
            const { scale } = fitProofCanvas(canvas, baseW, baseH);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.save();
            ctx.scale(scale, scale);

            if (type === 'hl') {
                // Two congruent right triangles (right angle at B and E)
                const A = { x: 80, y: 350 }, B = { x: 210, y: 350 }, C = { x: 210, y: 195 };
                const D = { x: 330, y: 350 }, E = { x: 460, y: 350 }, F = { x: 460, y: 195 };
                const left = [A, B, C], right = [D, E, F];

                caption('حالت HL: برابری وتر و یک ساق در مثلث‌های قائم');
                drawTri(left, blueStroke, blueFill);
                drawTri(right, greenStroke, greenFill);

                rightAngleMark(B, A, C);
                rightAngleMark(E, D, F);
                // hypotenuse AC = DF (double tick)
                ticks(A, C, 2);
                ticks(D, F, 2);
                // one leg BC = EF (single tick)
                ticks(B, C, 1);
                ticks(E, F, 1);

                labelVerts(left, ['A', 'B', 'C'], blueLabel);
                labelVerts(right, ['D', 'E', 'F'], greenLabel);
                conclusion('△ABC ≅ △DEF  (HL)');
                ctx.restore();
                return;
            }

            // Generic scalene congruent pair for SAS / ASA / SSS
            const A = { x: 70, y: 350 }, B = { x: 210, y: 350 }, C = { x: 110, y: 185 };
            const D = { x: 320, y: 350 }, E = { x: 460, y: 350 }, F = { x: 360, y: 185 };
            const left = [A, B, C], right = [D, E, F];

            drawTri(left, blueStroke, blueFill);
            drawTri(right, greenStroke, greenFill);

            if (type === 'sas') {
                caption('حالت SAS: دو ضلع و زاویه بین آن‌ها');
                ticks(A, B, 1); ticks(D, E, 1);   // AB = DE
                ticks(A, C, 2); ticks(D, F, 2);   // AC = DF
                angleArc(A, B, C, 1); angleArc(D, E, F, 1); // ∠A = ∠D
                conclusion('△ABC ≅ △DEF  (SAS)');
            } else if (type === 'asa') {
                caption('حالت ASA: دو زاویه و ضلع بین آن‌ها');
                angleArc(A, B, C, 1); angleArc(D, E, F, 1); // ∠A = ∠D
                angleArc(B, A, C, 2); angleArc(E, D, F, 2); // ∠B = ∠E
                ticks(A, B, 1); ticks(D, E, 1);   // AB = DE (included side)
                conclusion('△ABC ≅ △DEF  (ASA)');
            } else if (type === 'sss') {
                caption('حالت SSS: برابری هر سه ضلع');
                ticks(A, B, 1); ticks(D, E, 1);   // AB = DE
                ticks(B, C, 2); ticks(E, F, 2);   // BC = EF
                ticks(A, C, 3); ticks(D, F, 3);   // AC = DF
                conclusion('△ABC ≅ △DEF  (SSS)');
            }

            labelVerts(left, ['A', 'B', 'C'], blueLabel);
            labelVerts(right, ['D', 'E', 'F'], greenLabel);
            ctx.restore();
        }

        typeSelect.addEventListener('change', drawGeometry);
        canvas._proofRedraw = drawGeometry;
        drawGeometry();
    }

    // ==================== PARALLEL & PERPENDICULAR ====================
    function renderParallelPerpendicular() {
        const html = `
            <div class="proof-detail-container parallel-module">
                <div class="proof-header-detail">
                    <h1>∥ توازی و تعامد</h1>
                    <p>وقتی یک <strong>قاطع</strong> دو خط <strong>موازی</strong> را قطع می‌کند، بین زوایای به‌وجودآمده قوانین دقیقی برقرار است. این پنل همهٔ قوانین را به‌صورت تعاملی نشان می‌دهد.</p>
                </div>

                <div class="proof-section">
                    <h2>📖 مفاهیم پایه</h2>
                    <p><strong>خطوط موازی (∥):</strong> در یک صفحه‌اند و هرگز به هم نمی‌رسند — فاصله‌شان همه‌جا یکسان است.</p>
                    <p><strong>خطوط متعامد (⊥):</strong> زاویهٔ بین آن‌ها ۹۰° است.</p>
                    <p><strong>قاطع:</strong> خطی که دو خط (یا بیشتر) را در نقاط مختلف قطع می‌کند.</p>
                </div>

                <div class="proof-visual" id="parallelVisual">
                    <canvas id="parallelCanvas" style="max-width: 100%; height: auto;"></canvas>
                </div>

                <div id="parallelNarration" class="pyth-narration parallel-narration">
                    <div class="pyth-narration__head">
                        <span class="pyth-narration__badge">توضیح مرحله</span>
                        <span id="parallelStepLabel" class="pyth-narration__method"></span>
                    </div>
                    <div class="pyth-progress-wrap" aria-hidden="true">
                        <div id="parallelProgress" class="pyth-progress-bar"></div>
                    </div>
                    <p id="parallelStepTitle" class="pyth-step-title"></p>
                    <div id="parallelDescription" class="pyth-narration__body"></div>
                </div>

                <div class="proof-section">
                    <h2>🎮 کنترل تعاملی</h2>
                    <div class="proof-controls" style="flex-wrap: wrap; gap: 12px;">
                        <label>قانون / حالت:</label>
                        <select id="parallelRule" style="min-width: 240px;">
                            <option value="intro">① معرفی خطوط موازی و قاطع</option>
                            <option value="corresponding">② زوایای متناظر (برابرند)</option>
                            <option value="alt-interior">③ زوایای متبادل داخلی (برابرند)</option>
                            <option value="alt-exterior">④ زوایای متبادل خارجی (برابرند)</option>
                            <option value="co-interior">⑤ زوایای هم‌نهش (مجموع ۱۸۰°)</option>
                            <option value="perpendicular">⑥ تعامد با خط موازی</option>
                            <option value="all">⑦ نمایش همهٔ زوایا</option>
                        </select>
                        <label>شیب قاطع:</label>
                        <input id="parallelAngle" type="range" min="35" max="145" value="62" step="1">
                        <span id="parallelAngleValue">62°</span>
                    </div>
                    <div class="proof-controls" style="flex-wrap: wrap; gap: 10px; margin-top: 10px;">
                        <button type="button" id="parallelPrev" class="proof-action-btn">⏮️ قبلی</button>
                        <button type="button" id="parallelNext" class="proof-action-btn">⏭️ بعدی</button>
                        <button type="button" id="parallelReset" class="proof-action-btn">🔄 بازنشانی</button>
                    </div>
                </div>

                <div class="proof-section proof-symbols">
                    <div id="parallelFormula" class="formula-box">∠۱ = ∠۵ ، ∠۲ = ∠۶ ، ∠۳ = ∠۷ ، ∠۴ = ∠۸</div>
                    <div class="parallel-legend">
                        <span><i class="parallel-swatch parallel-swatch--a"></i> زوج اول</span>
                        <span><i class="parallel-swatch parallel-swatch--b"></i> زوج دوم</span>
                        <span><i class="parallel-swatch parallel-swatch--line"></i> خطوط موازی ℓ₁ ، ℓ₂</span>
                        <span><i class="parallel-swatch parallel-swatch--trans"></i> قاطع t</span>
                    </div>
                </div>

                <div class="proof-section">
                    <h2>📋 جدول قوانین</h2>
                    <div class="example-box parallel-rules-table">
                        <p><strong>زوایای متناظر:</strong> ∠۱=∠۵ ، ∠۲=∠۶ ، ∠۳=∠۷ ، ∠۴=∠۸</p>
                        <p><strong>زوایای متبادل داخلی:</strong> ∠۲=∠۸ ، ∠۳=∠۵</p>
                        <p><strong>زوایای متبادل خارجی:</strong> ∠۱=∠۷ ، ∠۴=∠۶</p>
                        <p><strong>زوایای هم‌نهش (داخلی):</strong> ∠۲+∠۵=۱۸۰° ، ∠۳+∠۸=۱۸۰°</p>
                        <p><strong>تعامد:</strong> اگر t ⊥ ℓ₁ و ℓ₁∥ℓ₂ → t ⊥ ℓ₂ (همه زوایا ۹۰°)</p>
                    </div>
                </div>

                <div class="proof-nav-buttons">
                    <button class="proof-back-btn" onclick="document.getElementById('proofs-back').click()">⬅️ بازگشت به فهرست</button>
                </div>
            </div>
        `;
        container.innerHTML = html;
        setupParallelPerpendicular();
    }

    function setupParallelPerpendicular() {
        const BASE_W = 760;
        const BASE_H = 480;
        const Y1 = 130;
        const Y2 = 310;
        const X_MIN = 60;
        const X_MAX = 700;

        const COL = {
            line: '#A8D8F5',
            trans: '#f472b6',
            pairA: 'rgba(174, 208, 234, 0.55)',
            pairB: 'rgba(52, 211, 153, 0.55)',
            pairC: 'rgba(251, 191, 36, 0.55)',
            pairD: 'rgba(168, 85, 247, 0.55)',
            label: '#e2e8f0',
            arc: '#fbbf24',
        };

        const LESSON_STEPS = [
            'intro', 'corresponding', 'alt-interior', 'alt-exterior', 'co-interior', 'perpendicular', 'all',
        ];

        const RULE_META = {
            intro: {
                title: 'خطوط موازی ℓ₁ و ℓ₂ و قاطع t',
                formula: 'ℓ₁ ∥ ℓ₂  و  t قاطع هر دو خط است',
                lines: [
                    { text: 'دو خط آبی ℓ₁ و ℓ₂ موازی‌اند — در هیچ نقطه‌ای به هم نمی‌رسند.', strong: true },
                    { text: 'خط صورتی t قاطع است و هر دو خط موازی را در زوایای ۱ تا ۸ قطع می‌کند.', accent: true },
                    { text: 'اگر ℓ₁ و ℓ₂ موازی باشند، بین این ۸ زاویه قوانین ثابتی برقرار است.' },
                ],
                pairs: [],
            },
            corresponding: {
                title: 'زوایای متناظر — در جای یکسان نسبت به قاطع',
                formula: '∠۱=∠۵ ، ∠۲=∠۶ ، ∠۳=∠۷ ، ∠۴=∠۸',
                lines: [
                    { text: 'زوایای متناظر در دو محل برش، موقعیت یکسانی دارند (هر دو بالا-راست، پایین-چپ، …).', strong: true },
                    { text: 'وقتی ℓ₁ ∥ ℓ₂ باشد، هر زاویهٔ متناظر با زاویهٔ قرینهٔ خود برابر است.', accent: true },
                    { text: 'مثلاً ∠۱ و ∠۵ هر دو در سمت راست قاطع و بالای خطِ خودشان هستند → برابرند.' },
                ],
                pairs: [[1, 5, 'pairA'], [2, 6, 'pairB'], [3, 7, 'pairC'], [4, 8, 'pairD']],
            },
            'alt-interior': {
                title: 'زوایای متبادل داخلی — بین دو خط، طرف‌های مخالف',
                formula: '∠۲ = ∠۸  و  ∠۳ = ∠۵',
                lines: [
                    { text: 'هر دو زاویه بین خطوط موازی ℓ₁ و ℓ₂ قرار دارند (داخلی).', strong: true },
                    { text: 'در طرف‌های مخالف قاطع هستند → «متبادل داخلی».', accent: true },
                    { text: 'در خطوط موازی: ∠۲ = ∠۸ و ∠۳ = ∠۵ (مقادیر روی شکل برابرند).' },
                ],
                pairs: [[2, 8, 'pairA'], [3, 5, 'pairB']],
            },
            'alt-exterior': {
                title: 'زوایای متبادل خارجی — بیرون خطوط، طرف‌های مخالف',
                formula: '∠۱ = ∠۷  و  ∠۴ = ∠۶',
                lines: [
                    { text: 'هر دو زاویه بیرون ناحیهٔ بین ℓ₁ و ℓ₂ هستند (خارجی).', strong: true },
                    { text: 'باز هم در طرف‌های مخالف قاطع قرار دارند.', accent: true },
                    { text: 'در خطوط موازی: ∠۱ = ∠۷ و ∠۴ = ∠۶.' },
                ],
                pairs: [[1, 7, 'pairA'], [4, 6, 'pairB']],
            },
            'co-interior': {
                title: 'زوایای هم‌نهش (مکمل داخلی) — مجموع ۱۸۰°',
                formula: '∠۲ + ∠۵ = 180°  و  ∠۳ + ∠۸ = 180°',
                lines: [
                    { text: 'هر دو زاویه داخلی‌اند و در یک سمت قاطع قرار دارند.', strong: true },
                    { text: 'مجموع هر جفت ۱۸۰ درجه است (مکمل).', accent: true },
                    { text: 'این قانون برای اثبات موازی بودن خطوط هم کاربرد دارد (عکس قضیه).' },
                ],
                pairs: [[2, 5, 'pairA'], [3, 8, 'pairB']],
                sumPairs: true,
            },
            perpendicular: {
                title: 'تعامد (⊥) و خطوط موازی',
                formula: 'اگر t ⊥ ℓ₁ و ℓ₁ ∥ ℓ₂  →  t ⊥ ℓ₂',
                lines: [
                    { text: 'وقتی قاطع بر خط اول عمود باشد، همهٔ زوایا ۹۰° می‌شوند.', strong: true },
                    { text: 'چون ℓ₂ موازی ℓ₁ است، همان عمود بودن روی ℓ₂ هم برقرار است.', accent: true },
                    { text: 'اسلایدر را روی ۹۰° بگذارید — علامت ⊥ روی هر سه خط دیده می‌شود.' },
                ],
                pairs: [],
                forcePerp: true,
            },
            all: {
                title: 'همهٔ زوایا — اندازهٔ واقعی',
                formula: 'مقدار هر زاویه روی شکل نوشته شده است',
                lines: [
                    { text: 'با چرخاندن اسلایدر «شیب قاطع» ببینید زوایا عوض می‌شوند.', strong: true },
                    { text: 'اما برابری‌های متناظر و متبادل همیشه حفظ می‌شود (تا وقتی ℓ₁ ∥ ℓ₂).', accent: true },
                    { text: 'از منوی بالا هر قانون را جداگانه هم می‌توانید برجسته کنید.' },
                ],
                pairs: [],
                showAllMeasures: true,
            },
        };

        const api = {
            lessonIndex: 0,

            getRule() {
                const sel = document.getElementById('parallelRule');
                return sel ? sel.value : 'intro';
            },

            panel(meta) {
                if (!meta) return;
                const descDiv = document.getElementById('parallelDescription');
                const stepTitleEl = document.getElementById('parallelStepTitle');
                const stepLabelEl = document.getElementById('parallelStepLabel');
                const progressEl = document.getElementById('parallelProgress');
                const formulaEl = document.getElementById('parallelFormula');
                if (stepLabelEl) stepLabelEl.textContent = 'توازی و تعامد';
                if (stepTitleEl) stepTitleEl.textContent = meta.title;
                if (formulaEl) formulaEl.textContent = meta.formula;
                if (descDiv) {
                    descDiv.innerHTML = meta.lines.map(line => {
                        let cls = 'pyth-narration__line';
                        if (line.accent) cls += ' pyth-narration__line--accent';
                        if (line.strong) cls += ' pyth-narration__line--strong';
                        return `<p class="${cls}">${line.text}</p>`;
                    }).join('');
                }
                if (progressEl) {
                    const idx = Math.max(0, LESSON_STEPS.indexOf(this.getRule()));
                    progressEl.style.width = `${((idx + 1) / LESSON_STEPS.length) * 100}%`;
                }
            },

            getTransversalDeg() {
                const meta = RULE_META[this.getRule()];
                if (meta && meta.forcePerp) return 90;
                const angleInput = document.getElementById('parallelAngle');
                return Number(angleInput?.value) || 62;
            },

            intersectTransversal(yLine, degFromHorizontal) {
                const rad = (degFromHorizontal * Math.PI) / 180;
                const dx = Math.cos(rad);
                const dy = Math.sin(rad) || 0.0001;
                const cy = (Y1 + Y2) / 2;
                const cx = (X_MIN + X_MAX) / 2;
                const t = (yLine - cy) / dy;
                return { x: cx + t * dx, y: yLine };
            },

            computeSectorAngles(transDir) {
                const tUp = { x: -transDir.x, y: -transDir.y };
                const tDown = transDir;
                const right = { x: 1, y: 0 };
                const left = { x: -1, y: 0 };

                function angleBetween(v1, v2) {
                    const dot = v1.x * v2.x + v1.y * v2.y;
                    const m1 = Math.hypot(v1.x, v1.y) || 1;
                    const m2 = Math.hypot(v2.x, v2.y) || 1;
                    let c = dot / (m1 * m2);
                    c = Math.max(-1, Math.min(1, c));
                    return (Math.acos(c) * 180) / Math.PI;
                }

                return [
                    angleBetween(tUp, right),
                    angleBetween(right, tDown),
                    angleBetween(tDown, left),
                    angleBetween(left, tUp),
                ];
            },

            computeGeometry() {
                const deg = this.getTransversalDeg();
                const rad = (deg * Math.PI) / 180;
                const I1 = this.intersectTransversal(Y1, deg);
                const I2 = this.intersectTransversal(Y2, deg);
                const transDir = { x: Math.cos(rad), y: Math.sin(rad) };

                const angles1 = this.computeSectorAngles(transDir);
                const angles2 = [...angles1];
                return { deg, I1, I2, transDir, angles1, angles2 };
            },

            getAngleSectors(transDir) {
                const tUp = { x: -transDir.x, y: -transDir.y };
                const tDown = transDir;
                const right = { x: 1, y: 0 };
                const left = { x: -1, y: 0 };

                function dirAng(v) {
                    return Math.atan2(v.y, v.x);
                }

                function sector(fromV, toV) {
                    let a1 = dirAng(fromV);
                    let a2 = dirAng(toV);
                    if (a2 <= a1) a2 += Math.PI * 2;
                    return { a1, a2 };
                }

                return [
                    sector(tUp, right),
                    sector(right, tDown),
                    sector(tDown, left),
                    sector(left, tUp),
                ];
            },

            drawScene() {
                const canvas = document.getElementById('parallelCanvas');
                if (!canvas) return;
                const ctx = canvas.getContext('2d');
                const rule = this.getRule();
                const meta = RULE_META[rule] || RULE_META.intro;
                this.panel(meta);

                try {
                    const g = this.computeGeometry();
                    const { I1, I2, transDir, deg, angles1, angles2 } = g;

                    const { scale } = fitProofCanvas(canvas, BASE_W, BASE_H);
                    ctx.setTransform(1, 0, 0, 1, 0, 0);
                    ctx.fillStyle = '#0f172a';
                    ctx.fillRect(0, 0, canvas.width, canvas.height);
                    ctx.save();
                    ctx.scale(scale, scale);

                    ctx.strokeStyle = COL.line;
                    ctx.lineWidth = 3;
                    ctx.beginPath();
                    ctx.moveTo(X_MIN, Y1);
                    ctx.lineTo(X_MAX, Y1);
                    ctx.moveTo(X_MIN, Y2);
                    ctx.lineTo(X_MAX, Y2);
                    ctx.stroke();

                    const mid = (X_MIN + X_MAX) / 2;
                    ctx.lineWidth = 2;
                    for (const y of [Y1, Y2]) {
                        for (const off of [-22, 22]) {
                            const x = mid + off;
                            ctx.beginPath();
                            ctx.moveTo(x - 8, y - 6);
                            ctx.lineTo(x + 8, y + 6);
                            ctx.moveTo(x - 8, y + 6);
                            ctx.lineTo(x + 8, y - 6);
                            ctx.stroke();
                        }
                    }

                    const extend = 200;
                    const tRad = (deg * Math.PI) / 180;
                    const tx = Math.cos(tRad);
                    const ty = Math.sin(tRad);
                    const midY = (Y1 + Y2) / 2;
                    const midX = (X_MIN + X_MAX) / 2;
                    ctx.strokeStyle = COL.trans;
                    ctx.lineWidth = 3;
                    ctx.beginPath();
                    ctx.moveTo(midX - tx * extend, midY - ty * extend);
                    ctx.lineTo(midX + tx * extend, midY + ty * extend);
                    ctx.stroke();

                    const sectors1 = this.getAngleSectors(transDir);
                    const sectors2 = this.getAngleSectors(transDir);
                    const allSectors = [...sectors1, ...sectors2];
                    const allAngles = [...angles1, ...angles2];

                    const highlight = new Set();
                    (meta.pairs || []).forEach(pair => {
                        highlight.add(pair[0]);
                        highlight.add(pair[1]);
                    });

                    const colorMap = {};
                    (meta.pairs || []).forEach(pair => {
                        colorMap[pair[0]] = COL[pair[2]] || COL.pairA;
                        colorMap[pair[1]] = COL[pair[2]] || COL.pairA;
                    });

                    for (let i = 0; i < 8; i++) {
                        const num = i + 1;
                        const pt = i < 4 ? I1 : I2;
                        const sec = allSectors[i];
                        let fill = 'rgba(148, 163, 184, 0.12)';
                        if (meta.showAllMeasures || (highlight.size === 0 && rule === 'intro')) {
                            fill = 'rgba(148, 163, 184, 0.08)';
                        }
                        if (colorMap[num]) fill = colorMap[num];
                        if (highlight.size && !highlight.has(num)) fill = 'rgba(15, 23, 42, 0.01)';

                        ctx.beginPath();
                        ctx.moveTo(pt.x, pt.y);
                        ctx.arc(pt.x, pt.y, 36, sec.a1, sec.a2);
                        ctx.closePath();
                        ctx.fillStyle = fill;
                        ctx.fill();
                    }

                    for (let i = 0; i < 4; i++) {
                        const drawLbl = (num, pt, sec) => {
                            const midA = (sec.a1 + sec.a2) / 2;
                            ctx.fillStyle = COL.label;
                            ctx.font = 'bold 16px Vazirmatn, Tahoma, sans-serif';
                            ctx.textAlign = 'center';
                            ctx.textBaseline = 'middle';
                            ctx.fillText(String(num), pt.x + Math.cos(midA) * 48, pt.y + Math.sin(midA) * 48);
                        };
                        drawLbl(i + 1, I1, sectors1[i]);
                        drawLbl(i + 5, I2, sectors2[i]);
                    }

                    if (meta.showAllMeasures || meta.sumPairs) {
                        for (let i = 0; i < 8; i++) {
                            const pt = i < 4 ? I1 : I2;
                            const sec = allSectors[i];
                            const midA = (sec.a1 + sec.a2) / 2;
                            ctx.fillStyle = '#fde68a';
                            ctx.font = '12px Vazirmatn, Tahoma, sans-serif';
                            ctx.textAlign = 'center';
                            ctx.textBaseline = 'middle';
                            ctx.fillText(`${Math.round(allAngles[i])}°`, pt.x + Math.cos(midA) * 62, pt.y + Math.sin(midA) * 62);
                        }
                    }

                    if (meta.sumPairs) {
                        ctx.fillStyle = '#6ee7b7';
                        ctx.font = 'bold 14px Vazirmatn, Tahoma, sans-serif';
                        ctx.textAlign = 'left';
                        ctx.fillText(`∠۲+∠۵ = ${Math.round(angles1[1] + angles2[0])}°`, 90, 400);
                        ctx.fillText(`∠۳+∠۸ = ${Math.round(angles1[2] + angles2[3])}°`, 480, 400);
                    }

                    if (meta.forcePerp) {
                        [I1, I2].forEach(pt => {
                            ctx.strokeStyle = '#fbbf24';
                            ctx.lineWidth = 2;
                            ctx.strokeRect(pt.x - 7, pt.y - 7, 14, 14);
                            ctx.beginPath();
                            ctx.arc(pt.x, pt.y, 22, 0, Math.PI * 2);
                            ctx.stroke();
                        });
                    }

                    ctx.fillStyle = COL.line;
                    ctx.font = 'bold 16px Vazirmatn, Tahoma, sans-serif';
                    ctx.textAlign = 'left';
                    ctx.fillText('ℓ₁', X_MAX + 8, Y1 + 5);
                    ctx.fillText('ℓ₂', X_MAX + 8, Y2 + 5);
                    ctx.fillStyle = COL.trans;
                    ctx.fillText('t', midX + tx * (extend - 20), midY + ty * (extend - 20));

                    const angleValueEl = document.getElementById('parallelAngleValue');
                    if (angleValueEl) {
                        angleValueEl.textContent = (Math.abs(deg - 90) < 0.5 || meta.forcePerp)
                            ? '90° (عمود)'
                            : `${Math.round(deg)}°`;
                    }

                    ctx.restore();
                    canvas._proofRedraw = () => api.drawScene();
                } catch (err) {
                    console.error('parallel drawScene:', err);
                }
            },

            goStep(idx) {
                this.lessonIndex = Math.max(0, Math.min(LESSON_STEPS.length - 1, idx));
                const ruleSelect = document.getElementById('parallelRule');
                const angleInput = document.getElementById('parallelAngle');
                if (ruleSelect) ruleSelect.value = LESSON_STEPS[this.lessonIndex];
                if (LESSON_STEPS[this.lessonIndex] === 'perpendicular' && angleInput) {
                    angleInput.value = '90';
                    angleInput.disabled = true;
                } else if (angleInput) {
                    angleInput.disabled = false;
                }
                this.drawScene();
                document.getElementById('parallelNarration')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            },

            onRuleChange() {
                this.lessonIndex = Math.max(0, LESSON_STEPS.indexOf(this.getRule()));
                const angleInput = document.getElementById('parallelAngle');
                if (this.getRule() === 'perpendicular' && angleInput) {
                    angleInput.value = '90';
                    angleInput.disabled = true;
                } else if (angleInput) {
                    angleInput.disabled = false;
                }
                this.drawScene();
            },

            onAngleInput() {
                if (this.getRule() !== 'perpendicular') this.drawScene();
            },

            reset() {
                const angleInput = document.getElementById('parallelAngle');
                if (angleInput) {
                    angleInput.value = '62';
                    angleInput.disabled = false;
                }
                this.goStep(0);
            },
        };

        window.__parallelProofApi = api;

        /* راند ۱۳: شنونده‌های کلیک/تغییر در ابتدای فایل (delegation) ثبت شده‌اند؛
           ثبتِ دوبارهٔ محلی باعث «دو بار پریدن» با هر کلیک می‌شد — حذف شد */

        api.goStep(0);
    }

    // ==================== POLYGON INTERIOR / EXTERIOR ANGLES ====================
    function renderPolygonAngles() {
        container.innerHTML = `
            <div class="proof-detail-container polygon-angles-module">
                <div class="proof-header-detail">
                    <h1>⬡ زاویه داخلی و خارجی چندضلعی</h1>
                    <p>با <strong>سه‌گوش‌بندی</strong> ثابت می‌کنیم جمع زوایای داخلی یک n‑ضلعی محدب برابر <strong>(n−2)×180°</strong> است و جمع زوایای خارجی همیشه <strong>360°</strong> است.</p>
                </div>

                <div class="proof-visual" id="polyAngleVisual">
                    <canvas id="polyAngleCanvas"></canvas>
                </div>

                <div id="polyAngleNarration" class="pyth-narration parallel-narration">
                    <div class="pyth-narration__head">
                        <span class="pyth-narration__badge">توضیح مرحله</span>
                        <span id="polyAngleStepLabel" class="pyth-narration__method"></span>
                    </div>
                    <div class="pyth-progress-wrap" aria-hidden="true">
                        <div id="polyAngleProgress" class="pyth-progress-bar"></div>
                    </div>
                    <p id="polyAngleStepTitle" class="pyth-step-title"></p>
                    <div id="polyAngleDescription" class="pyth-narration__body"></div>
                </div>

                <div class="proof-section">
                    <h2>🎮 کنترل تعاملی</h2>
                    <div class="proof-controls" style="flex-wrap: wrap; gap: 12px;">
                        <label>مرحله:</label>
                        <select id="polyAngleStep" style="min-width: 260px;">
                            <option value="intro">① معرفی n‑ضلعی</option>
                            <option value="triangulate">② سه‌گوش‌بندی از یک رأس</option>
                            <option value="interior-sum">③ جمع زوایای داخلی (n−2)×180°</option>
                            <option value="interior-each">④ زاویه داخلی n‑ضلعی منظم</option>
                            <option value="exterior-def">⑤ تعریف زاویه خارجی</option>
                            <option value="exterior-sum">⑥ جمع زوایای خارجی = 360°</option>
                            <option value="summary">⑦ جمع‌بندی فرمول‌ها</option>
                        </select>
                        <label>تعداد ضلع n:</label>
                        <input id="polyAngleN" type="range" min="3" max="12" value="6" step="1">
                        <span id="polyAngleNValue">۶ ضلعی</span>
                    </div>
                    <div class="proof-controls" style="flex-wrap: wrap; gap: 10px; margin-top: 10px;">
                        <button type="button" id="polyAnglePrev" class="proof-action-btn">⏮️ قبلی</button>
                        <button type="button" id="polyAngleNext" class="proof-action-btn">⏭️ بعدی</button>
                        <button type="button" id="polyAngleReset" class="proof-action-btn" style="background: rgba(255,255,255,0.15);">🔄 بازنشانی</button>
                    </div>
                </div>

                <div class="proof-section proof-symbols">
                    <div id="polyAngleFormula" class="formula-box">S<sub>داخلی</sub> = (n−2)×180°</div>
                    <div class="polygon-formula-grid">
                        <span><strong>جمع داخلی:</strong> (n−2)×180°</span>
                        <span><strong>هر زاویه (منظم):</strong> (n−2)×180° ÷ n</span>
                        <span><strong>هر زاویه خارجی (منظم):</strong> 360° ÷ n</span>
                        <span><strong>جمع خارجی:</strong> همیشه 360°</span>
                    </div>
                </div>
            </div>
        `;
        setupPolygonAngles();
    }

    function setupPolygonAngles() {
        const BASE_W = 720;
        const BASE_H = 460;
        const CX = 360;
        const CY = 230;
        const R = 165;

        const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
        const fa = n => String(n).replace(/\d/g, d => FA_DIGITS[+d]);

        const STEPS = ['intro', 'triangulate', 'interior-sum', 'interior-each', 'exterior-def', 'exterior-sum', 'summary'];

        const STEP_META = {
            intro: {
                title: 'n‑ضلعی محدب با n ضلع',
                formula: 'n ≥ 3  →  n‑ضلعی',
                lines: [
                    { text: 'چندضلعی محدب: همهٔ رئوس به سمت بیرون هستند و هیچ ضلعی «فرورفته» نیست.', strong: true },
                    { text: 'اسلایدر را بکشید و ببینید از مثلث تا دوازده‌ضلعی منظم چه شکلی می‌گیریم.', accent: true },
                ],
            },
            triangulate: {
                title: 'سه‌گوش‌بندی از یک رأس',
                formula: 'تعداد مثلث‌ها = n − 2',
                lines: [
                    { text: 'از یک رأس، به همهٔ رئوس غیرمجاور وصل می‌کنیم — این‌ها قطر (قطری) هستند.', strong: true },
                    { text: 'n‑ضلعی به (n−2) مثلث تقسیم می‌شود؛ هر مثلث جمع زوایایش ۱۸۰° است.', accent: true },
                ],
                showDiagonals: true,
            },
            'interior-sum': {
                title: 'جمع زوایای داخلی',
                formula: 'S = (n−2) × 180°',
                lines: [
                    { text: '(n−2) مثلث × ۱۸۰° = (n−2)×180° — این جمع همهٔ زوایای داخلی n‑ضلعی است.', strong: true },
                    { text: 'برای شش‌ضلعی: (6−2)×180° = 720°.', accent: true },
                ],
                showDiagonals: true,
                highlightInterior: true,
            },
            'interior-each': {
                title: 'زاویه داخلی n‑ضلعی منظم',
                formula: 'α = (n−2)×180° ÷ n',
                lines: [
                    { text: 'در n‑ضلعی منظم همهٔ زوایای داخلی برابرند.', strong: true },
                    { text: 'هر زاویه داخلی = جمع کل ÷ n.', accent: true },
                ],
                highlightInterior: true,
                showInteriorMeasure: true,
            },
            'exterior-def': {
                title: 'زاویه خارجی',
                formula: 'زاویه خارجی + زاویه داخلی = 180°',
                lines: [
                    { text: 'ضلع را در یک رأس امتداد می‌دهیم؛ زاویه بین امتداد و ضلع بعدی، زاویه خارجی است.', strong: true },
                    { text: 'هر جفت داخلی–خارجی در یک رأس مکمل‌اند (مجموع ۱۸۰°).', accent: true },
                ],
                highlightExterior: true,
            },
            'exterior-sum': {
                title: 'جمع زوایای خارجی',
                formula: 'S<sub>خارجی</sub> = 360°',
                lines: [
                    { text: 'اگر در هر رأس بچرخیم، یک دور کامل (۳۶۰°) طی می‌شود — مستقل از n.', strong: true },
                    { text: 'در n‑ضلعی منظم، هر زاویه خارجی = 360° ÷ n.', accent: true },
                ],
                highlightExterior: true,
                showExteriorMeasure: true,
            },
            summary: {
                title: 'فرمول‌های کلیدی',
                formula: 'داخلی: (n−2)×180°  |  خارجی: 360°',
                lines: [
                    { text: 'مثال شش‌ضلعی منظم: جمع داخلی 720°، هر داخلی 120°، هر خارجی 60°.', strong: true },
                    { text: 'این قضایا برای هر چندضلعی محدب برقرار است.', accent: true },
                ],
                highlightInterior: true,
                highlightExterior: true,
                showInteriorMeasure: true,
                showExteriorMeasure: true,
            },
        };

        const POLYGON_NAMES = {
            3: 'مثلث', 4: 'چهارضلعی', 5: 'پنج‌ضلعی', 6: 'شش‌ضلعی',
            7: 'هفت‌ضلعی', 8: 'هشت‌ضلعی', 9: 'نه‌ضلعی', 10: 'ده‌ضلعی',
            11: 'یازده‌ضلعی', 12: 'دوازده‌ضلعی',
        };

        function regularVerts(n) {
            const pts = [];
            const start = -Math.PI / 2;
            for (let i = 0; i < n; i++) {
                const a = start + (2 * Math.PI * i) / n;
                pts.push({ x: CX + R * Math.cos(a), y: CY + R * Math.sin(a) });
            }
            return pts;
        }

        function interiorAngle(n) {
            return ((n - 2) * 180) / n;
        }

        function exteriorAngle(n) {
            return 360 / n;
        }

        let lessonIndex = 0;

        function getStep() {
            const sel = document.getElementById('polyAngleStep');
            return sel ? sel.value : 'intro';
        }

        function getN() {
            const inp = document.getElementById('polyAngleN');
            return Math.max(3, Math.min(12, Number(inp?.value) || 6));
        }

        function panel(meta) {
            if (!meta) return;
            const n = getN();
            const step = getStep();
            const sumInt = (n - 2) * 180;
            const eachInt = Math.round(interiorAngle(n));
            const eachExt = Math.round(exteriorAngle(n));

            document.getElementById('polyAngleStepTitle').textContent = meta.title;
            document.getElementById('polyAngleStepLabel').textContent = POLYGON_NAMES[n] || `${fa(n)}‑ضلعی`;
            document.getElementById('polyAngleFormula').innerHTML = meta.formula;

            const dynamicHints = {
                'interior-sum': [{ text: `برای n=${fa(n)}: (${fa(n)}−۲)×۱۸۰° = ${fa(sumInt)}°`, accent: true }],
                'interior-each': [{ text: `هر زاویه داخلی = ${fa(sumInt)}° ÷ ${fa(n)} = ${fa(eachInt)}°`, accent: true }],
                'exterior-sum': [{ text: `هر زاویه خارجی = ۳۶۰° ÷ ${fa(n)} = ${fa(eachExt)}°`, accent: true }],
                summary: [{ text: `${POLYGON_NAMES[n] || fa(n)}: جمع داخلی ${fa(sumInt)}°، هر داخلی ${fa(eachInt)}°، هر خارجی ${fa(eachExt)}°`, accent: true }],
            };

            const desc = document.getElementById('polyAngleDescription');
            if (desc) {
                const lines = [...(meta.lines || []), ...(dynamicHints[step] || [])];
                desc.innerHTML = lines.map(line => {
                    let cls = 'pyth-narration__line';
                    if (line.accent) cls += ' pyth-narration__line--accent';
                    if (line.strong) cls += ' pyth-narration__line--strong';
                    return `<p class="${cls}">${line.text}</p>`;
                }).join('');
            }
            const idx = Math.max(0, STEPS.indexOf(step));
            const prog = document.getElementById('polyAngleProgress');
            if (prog) prog.style.width = `${((idx + 1) / STEPS.length) * 100}%`;
            const nVal = document.getElementById('polyAngleNValue');
            if (nVal) nVal.textContent = `${POLYGON_NAMES[n] || fa(n) + '‑ضلعی'} (n=${fa(n)})`;
        }

        function drawAngleArc(ctx, vtx, pFrom, pTo, radius, color, label) {
            const a1 = Math.atan2(pFrom.y - vtx.y, pFrom.x - vtx.x);
            const a2 = Math.atan2(pTo.y - vtx.y, pTo.x - vtx.x);
            let diff = a2 - a1;
            while (diff <= -Math.PI) diff += 2 * Math.PI;
            while (diff > Math.PI) diff -= 2 * Math.PI;
            ctx.beginPath();
            ctx.moveTo(vtx.x, vtx.y);
            ctx.arc(vtx.x, vtx.y, radius, a1, a1 + diff, diff < 0);
            ctx.closePath();
            ctx.fillStyle = color;
            ctx.fill();
            if (label) {
                const mid = a1 + diff / 2;
                ctx.fillStyle = '#fde68a';
                ctx.font = '12px Vazirmatn, Tahoma, sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(label, vtx.x + Math.cos(mid) * (radius + 14), vtx.y + Math.sin(mid) * (radius + 14));
            }
        }

        function draw() {
            const canvas = document.getElementById('polyAngleCanvas');
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            const step = getStep();
            const meta = STEP_META[step] || STEP_META.intro;
            const n = getN();
            panel(meta);

            const { scale } = fitProofCanvas(canvas, BASE_W, BASE_H);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.save();
            ctx.scale(scale, scale);

            const verts = regularVerts(n);

            ctx.beginPath();
            verts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
            ctx.closePath();
            ctx.fillStyle = 'rgba(174, 208, 234, 0.12)';
            ctx.fill();
            ctx.strokeStyle = '#7EC0EE';
            ctx.lineWidth = 3;
            ctx.stroke();

            if (meta.showDiagonals) {
                const v0 = verts[0];
                ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
                ctx.lineWidth = 2;
                ctx.setLineDash([6, 5]);
                for (let i = 2; i < n - 1; i++) {
                    ctx.beginPath();
                    ctx.moveTo(v0.x, v0.y);
                    ctx.lineTo(verts[i].x, verts[i].y);
                    ctx.stroke();
                }
                ctx.setLineDash([]);
                ctx.fillStyle = '#6ee7b7';
                ctx.font = 'bold 14px Vazirmatn, Tahoma, sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(`${fa(n - 2)} مثلث`, CX, CY);
            }

            const showAllInterior = meta.highlightInterior && step !== 'exterior-def';
            const showExteriorAt = (i) => {
                if (!meta.highlightExterior) return false;
                if (step === 'exterior-def') return i === 0;
                return true;
            };
            const intLabel = meta.showInteriorMeasure ? `${fa(Math.round(interiorAngle(n)))}°` : null;
            const extLabel = meta.showExteriorMeasure ? `${fa(Math.round(exteriorAngle(n)))}°` : null;

            for (let i = 0; i < n; i++) {
                const prev = verts[(i + n - 1) % n];
                const cur = verts[i];
                const next = verts[(i + 1) % n];

                if (showAllInterior) {
                    let intLbl = null;
                    if (meta.showInteriorMeasure) {
                        intLbl = step === 'interior-each' ? intLabel : (i === 0 ? intLabel : null);
                    }
                    drawAngleArc(ctx, cur, prev, next, 28, 'rgba(251, 191, 36, 0.45)', intLbl);
                }

                if (showExteriorAt(i)) {
                    const dir1 = { x: cur.x - prev.x, y: cur.y - prev.y };
                    const len1 = Math.hypot(dir1.x, dir1.y) || 1;
                    const ux = dir1.x / len1;
                    const uy = dir1.y / len1;
                    const extLen = 55;
                    const ext = { x: cur.x + ux * extLen, y: cur.y + uy * extLen };
                    ctx.strokeStyle = '#f472b6';
                    ctx.lineWidth = 2;
                    ctx.setLineDash([4, 4]);
                    ctx.beginPath();
                    ctx.moveTo(cur.x, cur.y);
                    ctx.lineTo(ext.x, ext.y);
                    ctx.stroke();
                    ctx.setLineDash([]);
                    drawAngleArc(ctx, cur, ext, next, 22, 'rgba(244, 114, 182, 0.5)',
                        extLabel && (step !== 'exterior-sum' || i === 0) ? extLabel : null);
                }

                ctx.fillStyle = '#e2e8f0';
                ctx.beginPath();
                ctx.arc(cur.x, cur.y, 5, 0, Math.PI * 2);
                ctx.fill();
            }

            if (step === 'exterior-sum') {
                ctx.fillStyle = '#6ee7b7';
                ctx.font = 'bold 14px Vazirmatn, Tahoma, sans-serif';
                ctx.textAlign = 'center';
                ctx.fillText(`جمع خارجی = ${fa(360)}° (هر کدام ${fa(Math.round(exteriorAngle(n)))}°)`, CX, BASE_H - 28);
            }

            ctx.fillStyle = '#A8D8F5';
            ctx.font = 'bold 15px Vazirmatn, Tahoma, sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText(`n = ${fa(n)}`, 24, 36);
            ctx.fillStyle = '#fde68a';
            ctx.fillText(`جمع داخلی = ${fa((n - 2) * 180)}°`, 24, 58);

            ctx.restore();
            canvas._proofRedraw = draw;
        }

        function goStep(idx) {
            lessonIndex = Math.max(0, Math.min(STEPS.length - 1, idx));
            const sel = document.getElementById('polyAngleStep');
            if (sel) sel.value = STEPS[lessonIndex];
            draw();
            document.getElementById('polyAngleNarration')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }

        document.getElementById('polyAnglePrev')?.addEventListener('click', () => goStep(lessonIndex - 1));
        document.getElementById('polyAngleNext')?.addEventListener('click', () => goStep(lessonIndex + 1));
        document.getElementById('polyAngleReset')?.addEventListener('click', () => {
            const inp = document.getElementById('polyAngleN');
            if (inp) inp.value = '6';
            goStep(0);
        });
        document.getElementById('polyAngleStep')?.addEventListener('change', () => {
            lessonIndex = Math.max(0, STEPS.indexOf(getStep()));
            draw();
        });
        document.getElementById('polyAngleN')?.addEventListener('input', draw);

        goStep(0);
    }
}
