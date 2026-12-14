/**
 * گزارش صادقانه‌ی تسلط و تخمین نمره
 * — مبتنی فقط بر عملکرد واقعی (آزمون‌ها، تمرین تطبیقی، درس‌های مسیر یادگیری)
 * — بدون داده‌ی شبیه‌سازی‌شده، بدون متغیر غیرمفهومی، با بازه‌ی اطمینان صادقانه
 * — پرسشنامه‌ی سبک زندگی فقط «زمینه‌ی توصیه‌ها» است و در تخمین نمره نقشی ندارد.
 */
(function () {
    function faNum(n) {
        return String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]);
    }

    function esc(t) {
        return String(t == null ? '' : t)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function getDefaultUserParams() {
        const st = typeof getUserAppState === 'function' ? getUserAppState() : {};
        return st.predictionParams || {};
    }

    function saveUserParams(params) {
        if (typeof patchUserState === 'function') {
            patchUserState({ predictionParams: params });
        }
    }

    function readForm() {
        return {
            weekly_study_hours: parseFloat(document.getElementById('pred-weekly-hours')?.value) || 8,
            self_confidence: parseFloat(document.getElementById('pred-confidence')?.value) || 3,
            sleep_hours: parseFloat(document.getElementById('pred-sleep')?.value) || 7,
            attends_class: document.getElementById('pred-attends')?.checked !== false,
            previous_grade: parseFloat(document.getElementById('pred-prev-grade')?.value) || 14,
            homework_pct: parseFloat(document.getElementById('pred-homework')?.value) || 70,
            exam_anxiety: parseFloat(document.getElementById('pred-anxiety')?.value) || 3,
            study_quality: parseFloat(document.getElementById('pred-quality')?.value) || 3,
            phone_distraction: parseFloat(document.getElementById('pred-phone')?.value) || 3,
            family_support: parseFloat(document.getElementById('pred-family')?.value) || 3,
            extra_hours: parseFloat(document.getElementById('pred-extra')?.value) || 2,
            has_tutor: document.getElementById('pred-tutor')?.checked === true,
        };
    }

    function fillForm(saved) {
        const s = saved || {};
        const set = (id, val) => {
            const el = document.getElementById(id);
            if (el && val != null) el.value = val;
        };
        set('pred-weekly-hours', s.weekly_study_hours ?? 8);
        set('pred-confidence', s.self_confidence ?? 3);
        set('pred-sleep', s.sleep_hours ?? 7);
        set('pred-prev-grade', s.previous_grade ?? 14);
        set('pred-homework', s.homework_pct ?? 70);
        set('pred-anxiety', s.exam_anxiety ?? 3);
        set('pred-quality', s.study_quality ?? 3);
        set('pred-phone', s.phone_distraction ?? 3);
        set('pred-family', s.family_support ?? 3);
        set('pred-extra', s.extra_hours ?? 2);
        const attends = document.getElementById('pred-attends');
        if (attends) attends.checked = s.attends_class !== false;
        const tutor = document.getElementById('pred-tutor');
        if (tutor) tutor.checked = s.has_tutor === true;
        updateRangeLabels();
    }

    function updateRangeLabels() {
        document.querySelectorAll('[data-range-label]').forEach(el => {
            const input = document.getElementById(el.dataset.rangeLabel);
            if (!input) return;
            const suffix = el.dataset.suffix || '';
            el.textContent = faNum(input.value) + suffix;
        });
    }

    function renderEvidence(ev) {
        const el = document.getElementById('pred-app-metrics');
        if (!el || !ev) return;
        const acc = ev.overallAccuracy != null ? `${faNum(ev.overallAccuracy)}٪` : '—';
        const recent = ev.recentAccuracy != null ? `${faNum(ev.recentAccuracy)}٪` : '—';
        const trend = ev.trend != null
            ? `${ev.trend > 0 ? '▲ +' : ev.trend < 0 ? '▼ ' : '• '}${faNum(Math.abs(ev.trend))}`
            : '—';
        const adaptive = ev.adaptiveAccuracy != null ? `${faNum(ev.adaptiveAccuracy)}٪` : '—';
        el.innerHTML = `
            <div class="pred-metric"><span>سوالات پاسخ‌داده‌شده</span><strong>${faNum(ev.answeredQuestions || 0)}</strong></div>
            <div class="pred-metric"><span>دقت کل آزمون‌ها</span><strong>${acc}</strong></div>
            <div class="pred-metric"><span>دقت آزمون‌های اخیر</span><strong>${recent}</strong></div>
            <div class="pred-metric"><span>روند تغییر</span><strong>${trend}</strong></div>
            <div class="pred-metric"><span>دقت تمرین تطبیقی (سرور)</span><strong>${adaptive}</strong></div>
            <div class="pred-metric"><span>درس‌های تکمیل‌شده</span><strong>${faNum(ev.completedLessons || 0)}</strong></div>
            <div class="pred-metric"><span>تعداد آزمون</span><strong>${faNum(ev.quizCount || 0)}</strong></div>
        `;
    }

    function renderInsufficient(message) {
        const box = document.getElementById('pred-results');
        if (!box) return;
        box.hidden = false;
        box.innerHTML = `
            <div class="pred-mastery-empty">
                <div style="font-size:44px">🌱</div>
                <h3>هنوز شواهد کافی نیست</h3>
                <p>${esc(message || '')}</p>
                <div class="pred-mastery-empty__actions">
                    <button type="button" class="quiz-diagnosis__remedy" data-goto="learn">🚀 شروع مسیر یادگیری</button>
                    <button type="button" class="quiz-diagnosis__remedy" data-goto="quiz">📝 یک آزمون کوتاه بده</button>
                </div>
            </div>
        `;
        box.querySelectorAll('[data-goto]').forEach(btn => {
            btn.addEventListener('click', () => {
                if (typeof navigateToPage === 'function') navigateToPage(btn.dataset.goto, { force: true });
            });
        });
    }

    function renderReport(report) {
        const box = document.getElementById('pred-results');
        if (!box) return;
        box.hidden = false;
        if (report.insufficient_data) {
            renderInsufficient(report.message);
            return;
        }
        const est = report.estimate || {};
        const low = est.low ?? 0, high = est.high ?? 0, point = est.point ?? 0;
        const bandCls = `pred-result-band--${est.band || 'average'}`;

        // range bar geometry (0..20)
        const leftPct = (low / 20) * 100;
        const widthPct = Math.max(2, ((high - low) / 20) * 100);
        const pointPct = (point / 20) * 100;

        const factors = (report.factors || []).map(f => `
            <div class="pred-factor">
                <span class="pred-factor__label">${esc(f.label)}</span>
                <span class="pred-factor__value">${f.value != null ? faNum(f.value) + '٪' : '—'}</span>
                <span class="pred-factor__weight">${faNum(f.weight || 0)}٪ وزن</span>
            </div>
        `).join('');

        const topics = (report.topicBreakdown || []).map(t => {
            const w = Math.max(4, Math.min(100, t.accuracy || 0));
            const weak = (t.accuracy || 0) < 60;
            return `
                <div class="pred-topic-row${weak ? ' pred-topic-row--weak' : ''}">
                    <span class="pred-topic-row__name">${esc(t.topic)}</span>
                    <div class="pred-topic-row__bar"><div style="width:${w}%"></div></div>
                    <span class="pred-topic-row__val">${faNum(t.accuracy)}٪</span>
                </div>
            `;
        }).join('');

        const tips = (report.tips || []).map(t => `<li>${esc(t)}</li>`).join('');

        box.innerHTML = `
            <div class="pred-mastery-card">
                <div class="pred-mastery-card__head">
                    <span class="pred-mastery-card__title">🎓 تخمین بازه‌ی نمره</span>
                    <span class="pred-mastery-card__conf">اطمینان: ${esc(est.confidence || '—')}</span>
                </div>
                <div class="pred-mastery-range">
                    <div class="pred-mastery-range__track">
                        <div class="pred-mastery-range__band" style="right:${leftPct}%; width:${widthPct}%"></div>
                        <div class="pred-mastery-range__point" style="right:${pointPct}%"></div>
                    </div>
                    <div class="pred-mastery-range__labels">
                        <span>۰</span><span>۵</span><span>۱۰</span><span>۱۵</span><span>۲۰</span>
                    </div>
                </div>
                <div class="pred-mastery-value">
                    <b>${faNum(low)} تا ${faNum(high)}</b>
                    <span>از ۲۰ — مرکز بازه: ${faNum(point)} · سطح: ${esc(est.bandFa || '')}</span>
                </div>
                <p class="pred-mastery-disclaimer">${esc(report.disclaimer || '')}</p>
            </div>

            <div class="pred-mastery-section">
                <h4>🔬 این تخمین از کجا آمد؟ (کاملاً شفاف)</h4>
                ${factors}
            </div>

            ${topics ? `
                <div class="pred-mastery-section">
                    <h4>📊 تسلط به تفکیک مبحث (ضعیف‌ترین‌ها اول)</h4>
                    ${topics}
                </div>` : ''}

            ${tips ? `
                <div class="pred-mastery-section">
                    <h4>🧭 مسیر بهبود</h4>
                    <ul class="pred-mastery-tips">${tips}</ul>
                </div>` : ''}

            <div id="aie-prediction-note" hidden></div>
        `;
        /* راند ۳۹: روایت هوشمند گزارش — فقط وقتی داده کافی است */
        if (!report.insufficient_data && window.AIEverywhere) {
            const noteEl = document.getElementById('aie-prediction-note');
            if (noteEl) {
                setTimeout(() => window.AIEverywhere.mountPredictionNote(noteEl, report), 600);
            }
        }
    }

    function renderAccuracyNote(accuracy) {
        const el = document.getElementById('pred-accuracy-note');
        if (!el || !accuracy) return;
        el.hidden = false;
        el.innerHTML = `
            <div class="pred-accuracy-note__icon">✅</div>
            <div class="pred-accuracy-note__body">
                <strong>گزارش صادقانه، بدون عدد جعلی</strong>
                <p>${accuracy.note_fa || ''}</p>
            </div>
        `;
    }

    async function runPrediction() {
        const btn = document.getElementById('pred-run-btn');
        const userId = typeof getQuizUserId === 'function' ? getQuizUserId() : null;
        if (!userId) {
            if (typeof showAppAlert === 'function') showAppAlert('برای ساخت گزارش باید با حساب کاربری وارد شوید.', 'ورود لازم است', 'warning');
            return;
        }
        const params = readForm();
        saveUserParams(params);

        if (btn) { btn.disabled = true; btn.textContent = '⏳ در حال تحلیل شواهد…'; }
        try {
            const res = await fetch('/api/prediction/predict', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ user_id: Number(userId), params }),
            });
            const data = await res.json();
            if (!data.success) {
                if (typeof showAppAlert === 'function') showAppAlert(data.error || 'خطا در ساخت گزارش', 'خطا', 'error');
                return;
            }
            renderEvidence(data.report.evidence);
            renderReport(data.report);
            if (typeof logActivity === 'function') {
                const est = data.report.estimate || {};
                const title = data.report.insufficient_data
                    ? 'گزارش تسلط — داده ناکافی'
                    : `گزارش تسلط — بازه ${est.low} تا ${est.high} از ۲۰`;
                logActivity({
                    type: 'prediction',
                    title,
                    detail: data.report.insufficient_data
                        ? 'شواهد کافی برای تخمین وجود ندارد'
                        : `اطمینان: ${est.confidence} · تسلط کل: ${est.masteryPercent}٪`,
                    meta: {
                        low: est.low, high: est.high, point: est.point,
                        mastery: est.masteryPercent, noXp: false,
                    },
                });
            }
        } catch {
            if (typeof showAppAlert === 'function') {
                showAppAlert('سرور در دسترس نیست. برنامه را ببندید و دوباره باز کنید.', 'خطا', 'error');
            }
        } finally {
            if (btn) {
                btn.disabled = false;
                btn.textContent = '🎓 ساخت گزارش تسلط';
            }
        }
    }

    async function loadAppFeatures() {
        const userId = typeof getQuizUserId === 'function' ? getQuizUserId() : null;
        if (!userId) return;
        try {
            const res = await fetch(`/api/prediction/features?user_id=${userId}`);
            const data = await res.json();
            if (data.success) {
                renderEvidence(data.app_features);
                renderAccuracyNote(data.accuracy);
            }
        } catch { /* offline */ }
    }

    function bindPredictionForm() {
        document.querySelectorAll('#prediction-section input[type="range"]').forEach(inp => {
            inp.addEventListener('input', updateRangeLabels);
        });
        const runBtn = document.getElementById('pred-run-btn');
        if (runBtn) {
            runBtn.textContent = '🎓 ساخت گزارش تسلط';
            runBtn.addEventListener('click', runPrediction);
        }
    }

    async function initPredictionPanel() {
        const root = document.getElementById('prediction-section');
        if (!root) return;

        const guest = typeof isGuestUser === 'function' && isGuestUser();
        const guestBlock = document.getElementById('pred-guest-block');
        const content = document.getElementById('pred-content');
        if (guestBlock) guestBlock.hidden = !guest;
        if (content) content.hidden = guest;
        if (guest) return;

        if (!root.dataset.bound) {
            root.dataset.bound = '1';
            bindPredictionForm();
        }

        fillForm(getDefaultUserParams());
        await loadAppFeatures();
    }

    window.initPredictionPanel = initPredictionPanel;
})();
