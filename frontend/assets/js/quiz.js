/**
 * Quiz module — exam builder, taker, and review
 */

const LETTERS = ['الف', 'ب', 'ج', 'د'];

function quizGetAnswerStatus(ans) {
    if (!ans || ans.skipped || ans.timedOut || ans.selected == null) {
        return 'skipped';
    }
    if (ans.pending) return 'skipped';
    return ans.isCorrect ? 'correct' : 'wrong';
}

function quizAnswerStatusLabel(status) {
    if (status === 'correct') return 'پاسخ درست';
    if (status === 'wrong') return 'پاسخ غلط';
    return 'بدون پاسخ';
}

function quizAnswerStatusIcon(status) {
    if (status === 'correct') return '✓';
    if (status === 'wrong') return '✗';
    return '—';
}

function quizOptionLetter(text) {
    const t = String(text || '').trim();
    for (const l of LETTERS) {
        if (t.startsWith(l)) return l;
    }
    const before = t.split(')')[0];
    return before.trim();
}

function quizEscapeHtml(text) {
    return typeof QuizMath !== 'undefined' && QuizMath.escapeHtml
        ? QuizMath.escapeHtml(text)
        : String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
}

function quizFormatText(text) {
    return typeof QuizMath !== 'undefined' && QuizMath.formatText
        ? QuizMath.formatText(text)
        : quizEscapeHtml(text || '');
}

function quizFormatOptionHtml(opt, index) {
    let body = String(opt || '').trim();
    // حذف پیشوند حرف گزینه در صورت وجود در داده — «الف» سه‌حرفی است، نه تک‌حرف؛
    // نویسه‌های نامرئی RTL بعد از «)» هم پوشش داده می‌شود (باگ «الف) الف)»)
    body = body.replace(/^\s*(?:الف|[بجد])\s*\)\s*[\u200e\u200f\u202a-\u202e\u2066-\u2069\u00a0]?\s*/, '');
    return `<span class="quiz-option-prefix">${LETTERS[index]})</span><span class="quiz-option-body quiz-math-content">${quizFormatText(body)}</span>`;
}

function quizValidImageSrc(src) {
    const value = String(src || '').trim();
    return /^(data:image\/|https?:\/\/|\/assets\/|assets\/)/i.test(value);
}

function quizQuestionBodyHtml(q) {
    if (q.text_image) {
        return `<div class="quiz-image-block"><img src="${q.text_image}" alt="صورت سوال" class="quiz-content-image"></div>`;
    }
    return `<h3 class="quiz-question-text quiz-math-content">${quizFormatText(q.text)}</h3>`;
}

function quizOptionInnerHtml(q, opt, index) {
    const imgSrc = q.option_images && q.option_images[index];
    if (quizValidImageSrc(imgSrc)) {
        return `<span class="quiz-option-letter">${LETTERS[index]}</span><img src="${imgSrc}" alt="" class="quiz-option-image" loading="lazy" onerror="this.remove()">`;
    }
    return quizFormatOptionHtml(opt, index);
}

function quizExplanationHtml(q) {
    if (q.explanation_image) {
        return `<div class="quiz-image-block"><img src="${q.explanation_image}" alt="پاسخ تشریحی" class="quiz-content-image"></div>`;
    }
    return `<p>${quizFormatText(q.explanation)}</p>`;
}

function quizCreateStepper(container, { min = 0, max = 99, value = 0, onChange } = {}) {
    if (!container) return null;

    let current = Math.min(max, Math.max(min, value));

    container.classList.add('quiz-stepper');
    container.innerHTML = `
        <button type="button" class="quiz-stepper-btn" data-action="dec" aria-label="کاهش">−</button>
        <span class="quiz-stepper-value">${typeof faNum === 'function' ? faNum(current) : current}</span>
        <button type="button" class="quiz-stepper-btn" data-action="inc" aria-label="افزایش">+</button>
    `;

    const valueEl = container.querySelector('.quiz-stepper-value');

    function setValue(next) {
        current = Math.min(max, Math.max(min, next));
        valueEl.textContent = typeof faNum === 'function' ? faNum(current) : current;
        container.dataset.value = String(current);
        const decBtn = container.querySelector('[data-action="dec"]');
        const incBtn = container.querySelector('[data-action="inc"]');
        if (decBtn) decBtn.disabled = current <= min;
        if (incBtn) incBtn.disabled = current >= max;
        if (container._countInput) {
            container._countInput.value = String(current);
            container._countInput.max = String(max);
        }
        if (onChange) onChange(current);
    }

    container.querySelector('[data-action="dec"]').addEventListener('click', () => setValue(current - 1));
    container.querySelector('[data-action="inc"]').addEventListener('click', () => setValue(current + 1));

    setValue(current);

    container.getValue = () => current;
    container.setValue = setValue;
    container.setMax = (nextMax) => {
        max = Math.max(0, Number(nextMax) || 0);
        container.dataset.max = String(max);
        if (container._countInput) {
            container._countInput.max = String(max);
        }
        setValue(current);
    };
    return container;
}

function quizBindCountInput(stepperEl, inputEl) {
    if (!stepperEl || !inputEl) return;
    stepperEl._countInput = inputEl;
    const max = () => parseInt(stepperEl.dataset.max, 10) || 0;

    inputEl.min = '0';
    inputEl.max = String(max());
    inputEl.value = String(stepperEl.getValue ? stepperEl.getValue() : 0);

    inputEl.addEventListener('change', () => {
        let v = parseInt(inputEl.value, 10);
        if (Number.isNaN(v)) v = 0;
        stepperEl.setValue(Math.min(max(), Math.max(0, v)));
    });
    inputEl.addEventListener('blur', () => {
        inputEl.value = String(stepperEl.getValue());
    });
}

function initQuizInteractions() {
    const setupEl = document.getElementById('quiz-setup');
    const examEl = document.getElementById('quiz-exam');
    const resultsEl = document.getElementById('quiz-results');
    const reviewEl = document.getElementById('quiz-review');
    const topicsList = document.getElementById('quiz-topics-list');
    const startBtn = document.getElementById('quiz-start-btn');
    const totalLabel = document.getElementById('quiz-total-count');
    const backPanelBtn = document.getElementById('quiz-back-panel');
    const backResultsBtn = document.getElementById('quiz-back-results');
    const backReviewHeaderBtn = document.getElementById('quiz-back-review-header');
    const newExamBtn = document.getElementById('quiz-new-exam');
    const durationStepperEl = document.getElementById('quiz-duration-stepper');
    const timerEl = document.getElementById('quiz-timer');

    if (!setupEl || !topicsList) return;

    // راند ۷: هر پایه فقط مبحث‌های سرفصل کتاب خودش را در آزمون می‌بیند
    // راند ۳۷: هم‌تراز کامل با backend/user_questions.py::TOPIC_GRADES (مرجع سرور)
    const TOPIC_GRADES = {
        1: ['7', '8', '9'],   // محاسبات اعداد گویا و کسرها
        2: ['8', '9'],        // معادلات درجه اول و دوم
        3: ['8', '9'],        // تجزیه و اتحادها
        4: ['8'],             // فیثاغورس
        5: ['7', '8', '9'],   // توان و ریشه
        6: ['7', '8', '9'],   // آمار و احتمال
        7: ['8', '9'],        // هندسه و دایره‌ها
        8: ['7', '8'],        // بردار و مختصات
        9: ['7', '8', '9'],   // جبر و معادله
        10: ['8', '9'],       // هم‌نهشتی مثلث‌ها
        11: ['7', '8', '9'],  // ریشه‌گیری
        12: ['7', '8'],       // تناسب و درصد
        13: ['7'],            // الگوها و دنباله‌ها
        14: ['7', '8'],       // محیط و مساحت
        15: ['7', '9'],       // حجم و مساحت سطح
        16: ['7', '8'],       // زوایای خطوط موازی
        17: ['9'],            // تشابه و مقیاس
        18: ['9'],            // نماد علمی و توان صحیح
        19: ['8', '9'],       // مختصات و خط
        20: ['7', '8', '9'],  // استدلال و حل مسئله
        21: ['7'],            // هندسهٔ پایهٔ هفتم
        22: ['8'],            // هندسهٔ پایهٔ هشتم
        23: ['9'],            // هندسهٔ پایهٔ نهم
    };

    function quizGrade() {
        try {
            const st = (typeof getUserAppState === 'function') ? (getUserAppState() || {}) : {};
            const g = String((st.learning && st.learning.grade) || (st.profile && st.profile.grade) || '');
            return ['7', '8', '9'].includes(g) ? g : '8';
        } catch (_) { return '8'; }
    }

    let topics = [];
    let examQuestions = [];
    let currentIndex = 0;
    let answers = [];

    function topicsForGrade() {
        const g = quizGrade();
        const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
        const isAdmin = !!(user && user.username === 'admin');
        const list = Array.isArray(topics) ? topics : [];
        return list.filter(t => isAdmin || !TOPIC_GRADES[t.id] || TOPIC_GRADES[t.id].includes(g));
    }

/* ═════════ راند ۳۶: پنل آزمون بازطراحی‌شده — HUD زنده + پالت سؤال + نشان‌گذاری ═════════ */
function faExamNum(n) {
    return String(n).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]);
}

function examIsAnswered(i) {
    const a = answers[i];
    return !!(a && (a.selected || a.selectedText));
}

function updateExamHud() {
    const hud = document.getElementById('exam-hud');
    if (!hud) return;
    /* نوار وضعیت قدیمی مخفی می‌شود (جایگزین با HUD) */
    const legacy = document.getElementById('quiz-exam-top-legacy');
    if (legacy) legacy.style.display = 'none';

    const answeredN = examQuestions.reduce((s, _, i) => s + (examIsAnswered(i) ? 1 : 0), 0);
    const flaggedN = examQuestions.reduce((s, _, i) => s + (answers[i] && answers[i].flagged ? 1 : 0), 0);
    const total = examQuestions.length || 1;
    setText36('exam-hud-qnum', '📌 سؤال ' + faExamNum(currentIndex + 1) + ' از ' + faExamNum(total));
    setText36('exam-hud-answered', faExamNum(answeredN));
    setText36('exam-hud-flagged', faExamNum(flaggedN));
    const fill = document.getElementById('exam-hud-fill');
    if (fill) fill.style.width = Math.round(answeredN / total * 100) + '%';
    const flagBtn = document.getElementById('exam-flag-btn');
    if (flagBtn) {
        const on = !!(answers[currentIndex] && answers[currentIndex].flagged);
        flagBtn.classList.toggle('quiz-flag-btn--on', on);
        flagBtn.textContent = on ? '⚑ نشان‌شده — برداشتن نشان' : '⚑ نشان‌گذاری برای مرور';
    }
    renderExamPalette();
}

function setText36(id, txt) {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
}

function renderExamPalette() {
    const host = document.getElementById('exam-palette');
    if (!host) return;
    host.hidden = false;
    host.innerHTML = examQuestions.map((_, i) => {
        const cls = [
            'exam-palette__dot',
            examIsAnswered(i) ? 'exam-palette__dot--answered' : '',
            answers[i] && answers[i].flagged ? 'exam-palette__dot--flagged' : '',
            i === currentIndex ? 'exam-palette__dot--current' : '',
        ].filter(Boolean).join(' ');
        return `<button type="button" class="${cls}" data-goto="${i}" title="سؤال ${faExamNum(i + 1)}">${faExamNum(i + 1)}</button>`;
    }).join('') + `
        <div class="exam-palette__legend">
            <i><span class="sw"></span> بی‌پاسخ</i>
            <i><span class="sw sw--a"></span> پاسخ‌داده</i>
            <i><span class="sw sw--f">⚑</span> نشان‌شده برای مرور</i>
        </div>`;
    host.querySelectorAll('[data-goto]').forEach((btn) => {
        btn.addEventListener('click', () => {
            currentIndex = Number(btn.dataset.goto);
            renderQuestion();
            const qb = document.getElementById('quiz-question-box');
            if (qb && qb.scrollIntoView) qb.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
    });
}

function wireExamFlagButton() {
    const btn = document.getElementById('exam-flag-btn');
    if (!btn || btn.dataset.r36wired) return;
    btn.dataset.r36wired = '1';
    btn.addEventListener('click', () => {
        answers[currentIndex] = answers[currentIndex] || { selected: null, selectedText: null };
        answers[currentIndex].flagged = !answers[currentIndex].flagged;
        updateExamHud();
    });
}

    let reviewIndex = null;
    let examTimerInterval = null;
    let examEndTime = null;
    let examStartedAt = null;
    let examDurationMinutes = 0;
    let examSource = 'default';
    let durationStepper = null;
    const QUIZ_RANDOM_MIN = 1;
    const QUIZ_RANDOM_MAX = 60;
    let smartMode = false;
    let hintRevealed = [];      // per-question hint steps shown
    let hintsUsedCount = 0;
    /* راند ۴۳: ضد دوبله‌شدن — تایمر صفر و ثبت دستی هم‌زمان دیگر دو بار showResults
       (دو بار XP و تحلیل خطا) اجرا نمی‌کند */
    let examFinished = false;
    let resultsShown = false;
    let resultsTimeoutId = null;

    /* راند ۴۳: قفل AI با بستن تب وسط آزمون هم آزاد شود (قبلاً تا منبع خارجی قفل می‌ماند) */
    window.addEventListener('pagehide', () => {
        try {
            if (document.body.dataset.examActive === '1') examAiLock(false);
        } catch (_) { /* noop */ }
    });

    /* ── راند ۱۱: قفل ضدتقلب AI حین آزمون ──
       شروع آزمون = قفل سرور + پرچم بدنه؛ پایان/نتیجه = آزادسازی */
    function examAiLock(active) {
        try {
            if (active) document.body.dataset.examActive = '1';
            else delete document.body.dataset.examActive;
            const uid = (typeof getQuizUserId === 'function' && getQuizUserId()) || null;
            fetch('/api/exam/lock', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ user_id: uid, active: !!active }),
                keepalive: true,
            }).catch(() => { });
        } catch (_) { }
    }

    /* راند ۱۱: خلاصهٔ آزمون برای «مرور با هوش مصنوعی» پس از مشاهدهٔ نتیجه */
    function buildExamReviewContext() {
        const total = examQuestions.length;
        if (!total) return null;
        const correctCount = answers.filter(a => a && a.isCorrect).length;
        const percent = Math.round((correctCount / total) * 100);
        const topics = [...new Set(examQuestions.map(q => q.topic_title).filter(Boolean))];
        const wrongList = [];
        examQuestions.forEach((q, i) => {
            const ans = answers[i];
            const status = quizGetAnswerStatus(ans);
            if (status === 'wrong' || status === 'skipped') {
                let correctText = '';
                if (q.options) {
                    if (typeof q.correct === 'number' && q.options[q.correct] != null) {
                        correctText = String(q.options[q.correct]);
                    } else {
                        const hit = q.options.find(o => quizOptionLetter(o) === q.correct);
                        if (hit) correctText = String(hit);
                    }
                }
                wrongList.push({
                    n: i + 1,
                    q: (q.text || '').slice(0, 300),
                    topic: q.topic_title || '—',
                    chosen: ans && ans.selectedText ? String(ans.selectedText).slice(0, 80) : 'بی‌پاسخ',
                    correct: correctText.slice(0, 80),
                    explanation: (q.explanation || '').slice(0, 300),
                });
            }
        });
        return { total, correct: correctCount, percent, topics, wrong: wrongList, source: examSource };
    }


    function stopTimer() {
        if (examTimerInterval) {
            clearInterval(examTimerInterval);
            examTimerInterval = null;
        }
    }

    function formatTimer(ms) {
        const totalSec = Math.max(0, Math.ceil(ms / 1000));
        const min = Math.floor(totalSec / 60);
        const sec = totalSec % 60;
        return `${min}:${String(sec).padStart(2, '0')}`;
    }

    function updateTimerDisplay() {
        if (!timerEl || !examEndTime) return;
        const hudTimerEl = document.getElementById('exam-hud-timer');
        const remaining = examEndTime - Date.now();
        if (remaining <= 0) {
            timerEl.textContent = '۰:۰۰';
            timerEl.classList.add('quiz-timer-danger');
            stopTimer();
            finishExamByTimeout();
            return;
        }
        const txt = formatTimer(remaining);
        const warn = remaining <= 60000;
        timerEl.textContent = txt;
        timerEl.classList.toggle('quiz-timer-warning', warn);
        /* راند ۳۶: آینه‌کاری تایمر روی نوار وضعیت زندهٔ جدید */
        if (hudTimerEl) {
            hudTimerEl.style.display = 'inline-flex';
            hudTimerEl.innerHTML = '⏱ <b>' + faExamNum(txt) + '</b>';
            hudTimerEl.classList.toggle('exam-hud__timer--warn', warn && remaining > 10000);
            hudTimerEl.classList.toggle('exam-hud__timer--danger', remaining <= 10000);
        }
    }

    function startTimer(minutes) {
        stopTimer();
        if (!minutes || minutes <= 0) {
            if (timerEl) timerEl.style.display = 'none';
            examEndTime = null;
            return;
        }
        examEndTime = Date.now() + minutes * 60 * 1000;
        if (timerEl) {
            timerEl.style.display = 'inline-flex';
            timerEl.classList.remove('quiz-timer-warning', 'quiz-timer-danger');
            updateTimerDisplay();
        }
        examTimerInterval = setInterval(updateTimerDisplay, 1000);
    }

    function finishExamByTimeout() {
        if (examFinished) return;
        examFinished = true;
        examQuestions.forEach((q, i) => {
            if (!answers[i]) {
                answers[i] = {
                    selected: null,
                    selectedText: null,
                    correct: q.correct,
                    isCorrect: false,
                    timedOut: true,
                };
            }
        });
        const qBox = document.getElementById('quiz-question-box');
        const nav = document.getElementById('quiz-exam-nav');
        if (qBox) qBox.innerHTML = '<div class="quiz-end-message">زمان آزمون به پایان رسید</div>';
        if (nav) nav.style.display = 'none';
        clearTimeout(resultsTimeoutId);
        resultsTimeoutId = setTimeout(showResults, 800);
    }

    function getQuestionSource() {
        const el = document.querySelector('input[name="quiz-source"]:checked');
        return el ? el.value : 'default';
    }

    function getTopicMax(topic) {
        const def = Number(topic.question_count) || 0;
        const usr = Number(topic.user_question_count) || 0;
        const source = getQuestionSource();
        if (source === 'custom') return usr;
        if (source === 'mixed') return def + usr;
        return def;
    }

    function buildHintsFor(q) {
        // Hint ladder: explicit hint first, then strategy from the explanation
        const hints = [];
        if (q.hint) hints.push(q.hint);
        if (q.explanation) {
            const first = String(q.explanation).split(/[؛.!؟?\n]/)[0].trim();
            if (first && (!hints.length || normalizeFa(first) !== normalizeFa(hints[0]))) {
                hints.push(first);
            }
        }
        if (!hints.length) hints.push('اول داده‌های سوال را بنویس، بعد رابطه بین آن‌ها را پیدا کن.');
        return hints;
    }

    function normalizeFa(t) {
        return String(t || '').replace(/\s+/g, ' ').trim();
    }

    function getTotalUserQuestions() {
        return topics.reduce((sum, t) => sum + (Number(t.user_question_count) || 0), 0);
    }

    function quizRandomInt(min, max) {
        if (max < min) return min;
        return Math.floor(Math.random() * (max - min + 1)) + min;
    }

    function calculateDurationMinutes(totalQuestions) {
        if (totalQuestions <= 0) return 0;
        const minutes = Math.ceil(totalQuestions * 2);
        return Math.min(180, Math.max(2, minutes));
    }

    function getRandomTargetTotal(totalMax) {
        if (totalMax <= 0) return 0;
        const hi = Math.min(QUIZ_RANDOM_MAX, totalMax);
        const lo = Math.min(QUIZ_RANDOM_MIN, hi);
        return quizRandomInt(lo, hi);
    }

    function createTopicCountControl(stepperHost, max, onChange) {
        if (!stepperHost) return null;
        const input = stepperHost.parentElement?.querySelector('.quiz-count-input');
        const stepper = quizCreateStepper(stepperHost, { min: 0, max, value: 0, onChange });
        if (input) quizBindCountInput(stepper, input);
        return stepper;
    }

    function distributeRandomCounts(eligible, targetTotal) {
        const counts = new Array(eligible.length).fill(0);
        let remaining = targetTotal;
        while (remaining > 0) {
            const available = [];
            for (let i = 0; i < eligible.length; i++) {
                if (counts[i] < eligible[i].max) available.push(i);
            }
            if (!available.length) break;
            const pick = available[Math.floor(Math.random() * available.length)];
            counts[pick] += 1;
            remaining -= 1;
        }
        return counts;
    }

    function applyRandomExamSetup() {
        const feedback = document.getElementById('quiz-random-feedback');
        const source = getQuestionSource();
        const eligible = [];

        if (source === 'mixed') {
            topicsList.querySelectorAll('.quiz-topic-stepper').forEach(stepper => {
                const max = parseInt(stepper.dataset.max, 10) || 0;
                if (max > 0 && typeof stepper.setValue === 'function') {
                    eligible.push({ stepper, max });
                }
            });
        } else {
            topicsList.querySelectorAll('.quiz-topic-stepper').forEach(stepper => {
                const max = parseInt(stepper.dataset.max, 10) || 0;
                if (max > 0 && typeof stepper.setValue === 'function') {
                    eligible.push({ stepper, max });
                }
            });
        }

        if (!eligible.length) {
            const msg = 'با منبع انتخاب‌شده، سوالی برای انتخاب تصادفی موجود نیست.';
            if (feedback) feedback.textContent = msg;
            else if (typeof showAppAlert === 'function') showAppAlert(msg, 'توجه', 'warning');
            return;
        }

        eligible.forEach(item => item.stepper.setValue(0));

        const totalMax = eligible.reduce((sum, item) => sum + item.max, 0);
        const targetTotal = getRandomTargetTotal(totalMax);
        const counts = distributeRandomCounts(eligible, targetTotal);

        eligible.forEach((item, index) => item.stepper.setValue(counts[index]));

        let actualTotal = counts.reduce((sum, n) => sum + n, 0);
        if (actualTotal === 0 && totalMax > 0) {
            const idx = quizRandomInt(0, eligible.length - 1);
            const count = quizRandomInt(1, Math.min(eligible[idx].max, QUIZ_RANDOM_MAX));
            eligible[idx].stepper.setValue(count);
            actualTotal = count;
        }

        const minutes = calculateDurationMinutes(actualTotal);
        if (durationStepper) durationStepper.setValue(minutes);

        updateTotalCount();
        persistQuizSetupState();

        if (feedback) {
            feedback.textContent = `${actualTotal} سوال (بازه ${QUIZ_RANDOM_MIN}–${Math.min(QUIZ_RANDOM_MAX, totalMax)}) — زمان: ${minutes} دقیقه`;
        }
    }

    function updateSourceControls() {
        const userId = typeof getQuizUserId === 'function' ? getQuizUserId() : null;
        const totalMy = getTotalUserQuestions();
        const hint = document.getElementById('quiz-source-hint');
        const customRadio = document.querySelector('input[name="quiz-source"][value="custom"]');
        const mixedRadio = document.querySelector('input[name="quiz-source"][value="mixed"]');
        const customLabel = customRadio?.closest('.quiz-source-option');
        const mixedLabel = mixedRadio?.closest('.quiz-source-option');

        const canUseMy = Boolean(userId) && totalMy > 0;

        if (customRadio) customRadio.disabled = !canUseMy;
        if (mixedRadio) mixedRadio.disabled = !userId;
        if (customLabel) customLabel.classList.toggle('is-disabled', !canUseMy);
        if (mixedLabel) mixedLabel.classList.toggle('is-disabled', !userId);

        /* راند ۱۵ (ایراد داور ۲): «هوشمند تطبیقی» پیش‌فرضِ کاربر واردشده است —
           مگر اینکه خودش صریحاً منبع دیگری را انتخاب کرده باشد */
        let userChoseSource = false;
        try { userChoseSource = sessionStorage.getItem('quiz_source_user') === '1'; } catch (_) { }
        if (!userId && getQuestionSource() !== 'default') {
            const def = document.querySelector('input[name="quiz-source"][value="default"]');
            if (def) def.checked = true;
        } else if (!canUseMy && getQuestionSource() === 'custom') {
            const def = document.querySelector('input[name="quiz-source"][value="default"]');
            if (def) def.checked = true;
        } else if (userId && !userChoseSource) {
            const smart = document.querySelector('input[name="quiz-source"][value="smart"]');
            if (smart && !smart.checked) {
                smart.checked = true;
                renderTopicRows();
            }
        }

        if (hint) {
            if (!userId) {
                hint.textContent = 'سوالات شخصی فقط برای حساب کاربری ذخیره می‌شوند. با ورود به حساب، «فقط سوالات من» و «ترکیبی» فعال می‌شود.';
            } else if (totalMy === 0) {
                hint.textContent = 'هنوز سوالی در بانک شخصی ندارید. از تب «سوالات من» اضافه کنید — هر کاربر فقط سوالات خودش را می‌بیند.';
            } else {
                hint.textContent = `${totalMy} سوال در بانک شخصی شما ذخیره شده — می‌توانید آزمون پیش‌فرض، فقط سوالات خودتان، یا ترکیبی بدهید.`;
            }
        }
    }

    function updateCustomExamHint() {
        const hint = document.getElementById('quiz-custom-hint');
        const fillBtn = document.getElementById('quiz-fill-my-btn');
        const source = getQuestionSource();
        const totalMy = getTotalUserQuestions();

        if (fillBtn) {
            const showFill = (source === 'custom' || source === 'mixed') && (source === 'mixed' ? true : totalMy > 0);
            fillBtn.style.display = showFill ? 'inline-flex' : 'none';
            fillBtn.textContent = source === 'mixed'
                ? 'انتخاب خودکار ترکیبی'
                : 'انتخاب خودکار سوالات من';
        }
        if (!hint) return;
        if (source === 'custom' && totalMy > 0) {
            hint.style.display = 'block';
            hint.textContent = 'سوالات شما در مباحث مشخص ذخیره شده‌اند — برای همان مبحث تعداد را انتخاب کنید یا «انتخاب خودکار سوالات من» را بزنید.';
        } else if (source === 'mixed') {
            hint.style.display = 'block';
            hint.textContent = totalMy > 0
                ? 'در حالت ترکیبی، برای هر مبحث جداگانه تعداد «سوالات من» و «پیش‌فرض» را مشخص کنید.'
                : 'در حالت ترکیبی می‌توانید از سوالات پیش‌فرض استفاده کنید. برای ترکیب با سوالات شخصی، ابتدا از تب «سوالات من» سوال اضافه کنید.';
        } else {
            hint.style.display = 'none';
        }
    }

    function formatTopicAvailable(topic) {
        const def = Number(topic.question_count) || 0;
        const usr = Number(topic.user_question_count) || 0;
        const source = getQuestionSource();
        if (source === 'custom') {
            return usr > 0 ? `${usr} سوال من در این مبحث` : '— بدون سوال شخصی';
        }
        if (source === 'mixed') {
            if (usr > 0) return `${def} پیش‌فرض + ${usr} سوال من`;
            return `${def} سوال پیش‌فرض`;
        }
        return `${def} سوال پیش‌فرض`;
    }

    /* ═══════ راند ۲۸: بنر «برنامهٔ جلسه» هوشمند تطبیقی AI ═══════ */
    function hidePlanBanner() {
        const el = document.getElementById('quiz-plan-banner');
        if (el) { el.hidden = true; el.innerHTML = ''; }
    }

    function renderPlanBanner(plan, servedCount) {
        const el = document.getElementById('quiz-plan-banner');
        if (!el) return;
        if (!plan) { hidePlanBanner(); return; }
        const srcIcon = plan.source === 'ai' ? '🤖' : '🎯';
        const srcLabel = plan.source === 'ai' ? 'طراحی هوش مصنوعی' : 'طراحی تطبیقی هوشمند';
        const focus = Array.isArray(plan.focus) ? plan.focus.filter(Boolean) : [];
        const focusHtml = focus.length
            ? `<div class="quiz-plan-banner__focus">🎯 تمرکز: ${focus.map(f => quizEscapeHtml(f)).join(' · ')}</div>`
            : '';
        const note = (plan.note || '').trim();
        const noteHtml = note ? `<div class="quiz-plan-banner__note">${quizEscapeHtml(note)}</div>` : '';
        el.innerHTML = `
            <div class="quiz-plan-banner__head">
                <span class="quiz-plan-banner__icon">${srcIcon}</span>
                <div>
                    <div class="quiz-plan-banner__title">جلسهٔ تطبیقیِ ${servedCount || plan.count || '?'} سوالی — ${srcLabel}</div>
                    ${focusHtml}
                </div>
            </div>
            ${noteHtml}
        `;
        el.hidden = false;
    }

    function showPanel(name) {
        const myEl = document.getElementById('quiz-my-questions');
        const tabsEl = document.querySelector('.quiz-tabs');
        [setupEl, examEl, resultsEl, reviewEl].forEach(el => {
            if (el) el.classList.add('quiz-panel-hidden');
        });
        const map = { setup: setupEl, exam: examEl, results: resultsEl, review: reviewEl };
        if (map[name]) map[name].classList.remove('quiz-panel-hidden');
        if (name === 'setup') {
            if (tabsEl) tabsEl.style.display = '';
            if (myEl) myEl.classList.add('quiz-panel-hidden');
        } else {
            if (tabsEl) tabsEl.style.display = 'none';
            if (myEl) myEl.classList.add('quiz-panel-hidden');
        }
        if (backPanelBtn) {
            backPanelBtn.style.display = name === 'setup' ? 'none' : 'inline-flex';
        }
        if (backReviewHeaderBtn) {
            backReviewHeaderBtn.style.display = name === 'review' ? 'inline-flex' : 'none';
        }
    }

    function updateTotalCount() {
        let total = 0;
        topicsList.querySelectorAll('.quiz-topic-stepper').forEach(stepper => {
            total += parseInt(stepper.dataset.value, 10) || 0;
        });
        if (totalLabel) totalLabel.textContent = total;
        if (startBtn) {
            startBtn.disabled = total <= 0;
            // 2.7: disabled state must explain itself
            if (total <= 0) {
                startBtn.title = 'اول از لیست پایین تعداد سوال هر مبحث را انتخاب کن — بعد دکمه فعال می‌شود';
                startBtn.setAttribute('aria-disabled', 'true');
            } else {
                startBtn.title = '';
                startBtn.removeAttribute('aria-disabled');
            }
        }
        let hintEl = document.getElementById('quiz-start-hint');
        if (!hintEl && startBtn) {
            hintEl = document.createElement('p');
            hintEl.id = 'quiz-start-hint';
            hintEl.className = 'quiz-start-hint';
            hintEl.style.cssText = 'font-size:12.5px;opacity:.75;margin-top:6px;text-align:center;';
            startBtn.insertAdjacentElement('afterend', hintEl);
        }
        if (hintEl) {
            hintEl.textContent = total <= 0
                ? '💡 اول از لیست پایین تعداد سوال هر مبحث را انتخاب کن — بعد دکمه فعال می‌شود.'
                : '';
        }
    }

    function persistQuizSetupState() {
        const source = getQuestionSource();
        const topicCounts = {};
        if (source === 'mixed') {
            topicsList.querySelectorAll('.quiz-topic-row[data-topic-id]').forEach(row => {
                const topicId = row.dataset.topicId;
                const customEl = row.querySelector('.quiz-topic-stepper-custom');
                const defaultEl = row.querySelector('.quiz-topic-stepper-default');
                topicCounts[topicId] = {
                    custom_count: customEl ? (parseInt(customEl.dataset.value, 10) || 0) : 0,
                    default_count: defaultEl ? (parseInt(defaultEl.dataset.value, 10) || 0) : 0,
                };
            });
        } else {
            topicsList.querySelectorAll('.quiz-topic-stepper').forEach(stepper => {
                topicCounts[stepper.dataset.topicId] = parseInt(stepper.dataset.value, 10) || 0;
            });
        }
        const activeTabEl = document.querySelector('[data-quiz-tab].active');
        const snapshot = {
            source,
            duration: durationStepper ? durationStepper.getValue() : 0,
            activeTab: activeTabEl ? activeTabEl.getAttribute('data-quiz-tab') : 'setup',
            topicCounts,
        };
        // 2.7: mirror to sessionStorage so leaving and re-entering the panel
        // never silently resets the selection (server save is debounced).
        try { sessionStorage.setItem('quiz_setup', JSON.stringify(snapshot)); } catch (_) {}
        if (typeof patchUserState === 'function') {
            patchUserState({ quiz: snapshot });
        }
    }

    function applyPendingQuizTopics() {
        const pending = window.__pendingQuizTopicIds;
        if (!pending || !pending.length) return;
        window.__pendingQuizTopicIds = null;

        pending.forEach(topicId => {
            const row = topicsList.querySelector(`.quiz-topic-row[data-topic-id="${topicId}"]`);
            if (row) {
                const customEl = row.querySelector('.quiz-topic-stepper-custom');
                const defaultEl = row.querySelector('.quiz-topic-stepper-default');
                const singleEl = row.querySelector('.quiz-topic-stepper:not(.quiz-topic-stepper-custom):not(.quiz-topic-stepper-default)');
                if (customEl?.setValue && parseInt(customEl.dataset.max, 10) > 0) {
                    customEl.setValue(1);
                } else if (defaultEl?.setValue && parseInt(defaultEl.dataset.max, 10) > 0) {
                    defaultEl.setValue(1);
                } else if (singleEl?.setValue) {
                    singleEl.setValue(1);
                }
                return;
            }
            const stepper = topicsList.querySelector(`.quiz-topic-stepper[data-topic-id="${topicId}"]`);
            if (stepper?.setValue) stepper.setValue(1);
        });

        updateTotalCount();
        updateSourceControls();
        updateCustomExamHint();
        persistQuizSetupState();
    }

    function restoreQuizSetupState() {
        // 2.7: prefer the freshest mirror (sessionStorage), fall back to user state
        let saved = null;
        try { saved = JSON.parse(sessionStorage.getItem('quiz_setup') || 'null'); } catch (_) {}
        if (!saved && typeof getUserAppState === 'function') saved = getUserAppState().quiz;
        if (!saved) return;

        if (saved.topicCounts) {
            Object.keys(saved.topicCounts).forEach(topicId => {
                const val = saved.topicCounts[topicId];
                if (val && typeof val === 'object') {
                    const row = topicsList.querySelector(`.quiz-topic-row[data-topic-id="${topicId}"]`);
                    const customEl = row?.querySelector('.quiz-topic-stepper-custom');
                    const defaultEl = row?.querySelector('.quiz-topic-stepper-default');
                    if (customEl?.setValue) customEl.setValue(val.custom_count || 0);
                    if (defaultEl?.setValue) defaultEl.setValue(val.default_count || 0);
                } else {
                    const stepper = topicsList.querySelector(`.quiz-topic-stepper[data-topic-id="${topicId}"]`);
                    if (stepper?.setValue) stepper.setValue(Number(val) || 0);
                }
            });
        }

        if (saved.duration != null && durationStepper) {
            durationStepper.setValue(saved.duration);
        }

        updateTotalCount();
        updateSourceControls();
        updateCustomExamHint();

        if (saved.activeTab && saved.activeTab !== 'setup') {
            const tab = document.querySelector(`[data-quiz-tab="${saved.activeTab}"]`);
            if (tab) tab.click();
        }
    }

    function onQuizSetupChange() {
        updateTotalCount();
        persistQuizSetupState();
    }

    function collectSelections() {
        const source = getQuestionSource();
        const selections = [];

        if (source === 'mixed') {
            topicsList.querySelectorAll('.quiz-topic-row[data-topic-id]').forEach(row => {
                const topicId = parseInt(row.dataset.topicId, 10);
                const customEl = row.querySelector('.quiz-topic-stepper-custom');
                const defaultEl = row.querySelector('.quiz-topic-stepper-default');
                const customCount = customEl ? (parseInt(customEl.dataset.value, 10) || 0) : 0;
                const defaultCount = defaultEl ? (parseInt(defaultEl.dataset.value, 10) || 0) : 0;
                if (customCount > 0 || defaultCount > 0) {
                    selections.push({
                        topic_id: topicId,
                        custom_count: customCount,
                        default_count: defaultCount,
                    });
                }
            });
            return selections;
        }

        topicsList.querySelectorAll('.quiz-topic-stepper').forEach(stepper => {
            const count = parseInt(stepper.dataset.value, 10) || 0;
            if (count > 0) {
                selections.push({
                    topic_id: parseInt(stepper.dataset.topicId, 10),
                    count,
                });
            }
        });
        return selections;
    }

    function renderTopicRows() {
        if (!Array.isArray(topics)) { topics = []; }
        topicsList.innerHTML = '';
        const source = getQuestionSource();
        const sortedTopics = topicsForGrade(); // راند ۷: فیلتر پایه‌ای
        if (source === 'custom' || source === 'mixed') {
            sortedTopics.sort((a, b) => (b.user_question_count || 0) - (a.user_question_count || 0));
        }
        sortedTopics.forEach(topic => {
            const def = Number(topic.question_count) || 0;
            const usr = Number(topic.user_question_count) || 0;
            const max = getTopicMax(topic);
            const row = document.createElement('div');
            row.className = 'quiz-topic-row';
            row.dataset.topicId = String(topic.id);
            if (usr > 0) row.classList.add('quiz-topic-row--mine');
            if (source === 'custom' && usr === 0) row.classList.add('quiz-topic-row--empty-mine');

            if (source === 'mixed') {
                if (def === 0 && usr === 0) return;
                row.classList.add('quiz-topic-row--mixed');
                const customBlock = usr > 0 ? `
                    <div class="quiz-mixed-stepper-group">
                        <span class="quiz-mixed-stepper-label">سوالات من</span>
                        <div class="quiz-count-control">
                            <div class="quiz-topic-stepper quiz-topic-stepper-custom" data-topic-id="${topic.id}" data-max="${usr}"></div>
                            <input type="number" class="quiz-count-input" min="0" max="${usr}" value="0" aria-label="تعداد سوالات من">
                        </div>
                    </div>` : '';
                const defaultBlock = def > 0 ? `
                    <div class="quiz-mixed-stepper-group">
                        <span class="quiz-mixed-stepper-label">پیش‌فرض</span>
                        <div class="quiz-count-control">
                            <div class="quiz-topic-stepper quiz-topic-stepper-default" data-topic-id="${topic.id}" data-max="${def}"></div>
                            <input type="number" class="quiz-count-input" min="0" max="${def}" value="0" aria-label="تعداد سوالات پیش‌فرض">
                        </div>
                    </div>` : '';
                row.innerHTML = `
                    <div class="quiz-topic-info">
                        <span class="quiz-topic-title">${quizEscapeHtml(topic.title)}</span>
                        <span class="quiz-topic-available">${formatTopicAvailable(topic)}</span>
                        ${usr > 0 ? '<span class="quiz-topic-mine-badge">بانک شما</span>' : ''}
                    </div>
                    <div class="quiz-topic-control quiz-topic-control--mixed">
                        <div class="quiz-mixed-steppers">${customBlock}${defaultBlock}</div>
                        <button type="button" class="quiz-stepper-reset" aria-label="بازنشانی">بازنشانی</button>
                    </div>
                `;
                topicsList.appendChild(row);

                const customHost = row.querySelector('.quiz-topic-stepper-custom');
                if (customHost) {
                    createTopicCountControl(customHost, usr, onQuizSetupChange);
                }
                const defaultHost = row.querySelector('.quiz-topic-stepper-default');
                if (defaultHost) {
                    createTopicCountControl(defaultHost, def, onQuizSetupChange);
                }
                row.querySelector('.quiz-stepper-reset')?.addEventListener('click', () => {
                    row.querySelectorAll('.quiz-topic-stepper').forEach(el => {
                        if (typeof el.setValue === 'function') el.setValue(0);
                    });
                });
                return;
            }

            row.innerHTML = `
                <div class="quiz-topic-info">
                    <span class="quiz-topic-title">${quizEscapeHtml(topic.title)}</span>
                    <span class="quiz-topic-available">${formatTopicAvailable(topic)}</span>
                    ${usr > 0 ? '<span class="quiz-topic-mine-badge">بانک شما</span>' : ''}
                </div>
                <div class="quiz-topic-control">
                    <span class="quiz-topic-control-label">تعداد</span>
                    <div class="quiz-count-control">
                        <div class="quiz-topic-stepper" data-topic-id="${topic.id}" data-max="${max}"></div>
                        <input type="number" class="quiz-count-input" min="0" max="${max}" value="0" aria-label="تعداد سوال">
                    </div>
                    <button type="button" class="quiz-stepper-reset" aria-label="بازنشانی">بازنشانی</button>
                </div>
            `;
            topicsList.appendChild(row);

            const stepperHost = row.querySelector('.quiz-topic-stepper');
            const stepper = createTopicCountControl(stepperHost, max, onQuizSetupChange);
            row.querySelector('.quiz-stepper-reset')?.addEventListener('click', () => {
                stepper.setValue(0);
            });
        });
        updateTotalCount();
        updateSourceControls();
        updateCustomExamHint();
        const randomFeedback = document.getElementById('quiz-random-feedback');
        if (randomFeedback) randomFeedback.textContent = '';
    }

    async function loadTopics() {
        try {
            const userId = typeof getQuizUserId === 'function' ? getQuizUserId() : null;
            /* راند ۱۵ (ایراد داور ۳): پایه به سرور هم فرستاده می‌شود تا فهرست مباحث
               سمت سرور هم با سرفصل کتاب پایهٔ کاربر فیلتر شود */
            const url = userId
                ? `/api/quiz/topics?user_id=${userId}&grade=${encodeURIComponent(quizGrade())}`
                : `/api/quiz/topics?grade=${encodeURIComponent(quizGrade())}`;
            const res = await fetch(url);
            const topicsData = await res.json().catch(() => null);
            const list = Array.isArray(topicsData)
                ? topicsData
                : (topicsData && Array.isArray(topicsData.topics) ? topicsData.topics : null);
            if (!res.ok || !list) {
                topics = [];
                const errMsg = (topicsData && topicsData.error) ? topicsData.error : "خطا در بارگذاری مباحث";
                throw new Error(errMsg);
            }
            topics = list;
            const saved = typeof getUserAppState === 'function' ? getUserAppState().quiz : null;
            if (saved?.source) {
                const radio = document.querySelector(`input[name="quiz-source"][value="${saved.source}"]`);
                if (radio) radio.checked = true;
            }
            renderTopicRows();
            restoreQuizSetupState();
            applyPendingQuizTopics();
            updateSourceControls();
        } catch (e) {
            topicsList.innerHTML = '<p class="quiz-error">خطا در بارگذاری مباحث</p>';
        }
    }

    async function startExam() {
        const selections = collectSelections();

        /* راند ۲۸: در «هوشمند تطبیقی» انتخاب مبحث اختیاری است — AI خودش تصمیم می‌گیرد */
        if (!selections.length && getQuestionSource() !== 'smart') return;

        if (getQuestionSource() === 'custom') {
            const hasMine = selections.some(sel => {
                const topic = topics.find(t => t.id === sel.topic_id);
                return topic && (Number(topic.user_question_count) || 0) > 0;
            });
            if (!hasMine) {
                if (typeof showAppAlert === 'function') showAppAlert('برای آزمون از «سوالات من»، تعداد سوال مبحثی که سوال شخصی دارید را انتخاب کنید یا دکمه «انتخاب خودکار سوالات من» را بزنید.', 'توجه', 'warning');
                return;
            }
        }

        const userId = typeof getQuizUserId === 'function' ? getQuizUserId() : null;
        if (getQuestionSource() === 'mixed' && !userId) {
            if (typeof showAppAlert === 'function') showAppAlert('برای آزمون ترکیبی باید با حساب کاربری وارد شده باشید.', 'دسترسی محدود', 'warning');
            return;
        }
        if (getQuestionSource() === 'smart' && !userId) {
            if (typeof showAppAlert === 'function') showAppAlert('آزمون هوشمند برای ساخت پروفایل تطبیقی شما به حساب کاربری نیاز دارد.', 'دسترسی محدود', 'warning');
            return;
        }

        smartMode = getQuestionSource() === 'smart';
        hintRevealed = [];
        hintsUsedCount = 0;
        /* راند ۴۳: پرچم‌های ضد دوبله برای آزمون تازه ریست شوند */
        examFinished = false;
        resultsShown = false;
        clearTimeout(resultsTimeoutId);

        const durationMinutes = smartMode ? 0 : (durationStepper ? durationStepper.getValue() : 0);

        startBtn.disabled = true;
        startBtn.textContent = 'در حال ساخت آزمون...';

        try {
            if (typeof waitForAppReady === 'function') {
                const ready = await waitForAppReady();
                if (!ready) {
                    if (typeof showAppAlert === 'function') {
                        showAppAlert('سرور هنوز آماده نیست. چند لحظه صبر کنید و دوباره تلاش کنید.', 'خطا', 'error');
                    }
                    return;
                }
            }

            if (smartMode) {
                const total = selections.reduce((s, sel) => s + (Number(sel.count) || 0), 0);
                const res = await fetch('/api/quiz/smart-start', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        user_id: Number(userId),
                        topic_ids: selections.map(sel => sel.topic_id),
                        count: Math.min(30, Math.max(1, total || 8)),  /* راند ۴۳: حداقل ۱ سوال — قبلاً ۳ اجباری بود و با stepper نمی‌خواند */
                        grade: quizGrade(),
                        types: selectedTypes.slice(),
                        ai: true,
                    }),
                });
                const data = await res.json();
                if (!data.success) {
                    if (typeof showAppAlert === 'function') showAppAlert(data.error || 'خطا در ساخت آزمون هوشمند', 'خطا', 'error');
                    return;
                }
                /* راند ۲۸: بنر برنامهٔ AI — چند سوال و تمرکز روی چه مباحثی */
                renderPlanBanner(data.plan, data.questions?.length || 0);
                examQuestions = data.questions.map(q => ({ ...q, correct: null, explanation: null }));
                currentIndex = 0;
                answers = examQuestions.map(() => null);
                examStartedAt = new Date().toISOString();
                examDurationMinutes = 0;
                examSource = 'smart';
                examAiLock(true);
                showPanel('exam');
                startTimer(0);
                renderQuestion();
                return;
            }

            const res = await fetch('/api/quiz/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    selections,
                    user_id: userId != null ? Number(userId) : null,
                    source: getQuestionSource(),
                    grade: quizGrade(),
                    types: selectedTypes.slice(),
                }),
            });
            const data = await res.json();
            if (!data.success) {
                if (typeof showAppAlert === 'function') showAppAlert(data.error || 'خطا در ساخت آزمون', 'خطا', 'error');
                return;
            }
            hidePlanBanner();
            examQuestions = data.questions;
            window.__currentExamToken = data.exam_token || null;
            currentIndex = 0;
            answers = examQuestions.map(() => null);
            examStartedAt = new Date().toISOString();
            examDurationMinutes = durationMinutes;
            examSource = getQuestionSource();
            examAiLock(true);
            showPanel('exam');
            startTimer(durationMinutes);
            renderQuestion();
        } catch (e) {
            const msg = (e && e.message) || 'خطا در ارتباط با سرور';
            if (typeof showAppAlert === 'function') showAppAlert(msg, 'خطا', 'error');
        } finally {
            startBtn.disabled = false;
            startBtn.textContent = 'شروع آزمون';
            updateTotalCount();
        }
    }

    function getUnansweredCount() {
        /* راند ۴۳: هم‌راستا با examIsAnswered — رکوردِ خالیِ ساخته‌شده با کلیک راهنما
           (selected:null) هم «بدون پاسخ» شمرده می‌شود؛ قبلاً مودال «۰ بدون پاسخ» می‌گفت */
        let n = 0;
        for (let i = 0; i < examQuestions.length; i++) {
            if (!examIsAnswered(i)) n++;
        }
        return n;
    }

    let submitModalResolver = null;

    let _submitModalKeyHandler = null;

    function initSubmitModal() {
        const modal = document.getElementById('quiz-submit-modal');
        if (!modal || modal.dataset.bound === '1') return;
        modal.dataset.bound = '1';

        modal.querySelectorAll('[data-quiz-modal-dismiss]').forEach(el => {
            el.addEventListener('click', () => closeSubmitModal(false));
        });
        document.getElementById('quiz-submit-modal-confirm')?.addEventListener('click', () => closeSubmitModal(true));

        /* راند ۴۳: نشت listener — قبلاً با هر ورود به صفحهٔ آزمون یک keydown
           document-level با هندل به DOM جدا‌شده انباشته می‌شد؛ حالا یک هندلِ
           همیشگی که مودال را زنده از DOM می‌خواند */
        if (!_submitModalKeyHandler) {
            _submitModalKeyHandler = (e) => {
                if (e.key !== 'Escape') return;
                const m = document.getElementById('quiz-submit-modal');
                if (m && m.classList.contains('is-open')) closeSubmitModal(false);
            };
            document.addEventListener('keydown', _submitModalKeyHandler);
        }
    }

    function closeSubmitModal(confirmed) {
        const modal = document.getElementById('quiz-submit-modal');
        if (modal) {
            modal.classList.remove('is-open');
            modal.setAttribute('aria-hidden', 'true');
        }
        if (submitModalResolver) {
            submitModalResolver(confirmed);
            submitModalResolver = null;
        }
    }

    function showSubmitConfirmModal(unanswered) {
        initSubmitModal();
        const modal = document.getElementById('quiz-submit-modal');
        const body = document.getElementById('quiz-submit-modal-body');
        if (!modal || !body) return Promise.resolve(false);

        const total = examQuestions.length;
        const answered = total - unanswered;

        if (unanswered > 0) {
            body.innerHTML = `
                <p class="quiz-submit-modal-lead">کاربر گرامی، پیش از ثبت نهایی آزمون لطفاً توجه فرمایید:</p>
                <div class="quiz-submit-modal-stat quiz-submit-modal-stat--warn">
                    <span class="quiz-submit-modal-stat-num">${unanswered}</span>
                    <span class="quiz-submit-modal-stat-label">سوال بدون پاسخ</span>
                </div>
                <p class="quiz-submit-modal-note">
                    از مجموع <strong>${total}</strong> سوال، شما به <strong>${answered}</strong> سوال پاسخ داده‌اید
                    و <strong>${unanswered}</strong> سوال بدون پاسخ باقی مانده است.
                    سوالات بدون پاسخ در کارنامه به‌صورت «بدون پاسخ» ثبت می‌شوند.
                </p>
                <p class="quiz-submit-modal-question">آیا از ثبت نهایی آزمون اطمینان دارید؟</p>
            `;
        } else {
            body.innerHTML = `
                <p class="quiz-submit-modal-lead">کاربر گرامی، پیش از ثبت نهایی آزمون لطفاً توجه فرمایید:</p>
                <div class="quiz-submit-modal-stat quiz-submit-modal-stat--ok">
                    <span class="quiz-submit-modal-stat-num">${total}</span>
                    <span class="quiz-submit-modal-stat-label">سوال پاسخ‌داده‌شده</span>
                </div>
                <p class="quiz-submit-modal-note">
                    پس از ثبت، امکان بازگشت و ویرایش پاسخ‌ها وجود ندارد
                    و کارنامه آزمون شما به‌صورت رسمی ثبت می‌گردد.
                </p>
                <p class="quiz-submit-modal-question">آیا از ثبت نهایی آزمون اطمینان دارید؟</p>
            `;
        }

        modal.classList.add('is-open');
        modal.setAttribute('aria-hidden', 'false');

        return new Promise(resolve => {
            submitModalResolver = resolve;
        });
    }

    async function confirmFinishExam() {
        if (examFinished) return;
        const unanswered = getUnansweredCount();
        const confirmed = await showSubmitConfirmModal(unanswered);
        if (!confirmed) return;
        if (examFinished) return;  /* راند ۴۳: دوبارکلیک/تایمر هم‌زمان */
        examFinished = true;
        examQuestions.forEach((q, i) => {
            if (!answers[i]) {
                answers[i] = {
                    selected: null,
                    selectedText: null,
                    correct: q.correct,
                    isCorrect: false,
                    skipped: true,
                };
            }
        });
        finishExam();
    }

    function finishExam() {
        stopTimer();
        /* راند ۴۳: اگر نتیجه قبلاً نشان داده شده (دوبار اجرا)، دیگر XP/تحلیل دوباره ثبت نمی‌شود */
        if (resultsShown) return;
        /* راند ۴۰: صدای پایان آزمون — win اگر نمرهٔ قابل قبول، else نرم‌تر */
        try {
            if (window.SoundFX) {
                const correctCount = answers.filter(a => a && a.isCorrect).length;
                const total = examQuestions.length || 1;
                const percent = Math.round((correctCount / total) * 100);
                if (percent >= 70) SoundFX.win();
                else SoundFX.achievement();
            }
        } catch (_) { /* noop */ }
        showResults();
    }

    function renderExamNav() {
        const nav = document.getElementById('quiz-exam-nav');
        if (!nav || !examQuestions.length) return;

        const total = examQuestions.length;
        const num = currentIndex + 1;

        nav.innerHTML = `
            <div class="quiz-exam-nav-row">
                <button type="button" class="quiz-nav-btn" id="quiz-exam-prev" ${currentIndex <= 0 ? 'disabled' : ''}>سوال قبلی</button>
                <span class="quiz-exam-nav-status">${num} / ${total}</span>
                <button type="button" class="quiz-nav-btn" id="quiz-exam-next" ${currentIndex >= total - 1 ? 'disabled' : ''}>سوال بعدی</button>
            </div>
            <button type="button" class="quiz-finish-btn" id="quiz-finish-exam">ثبت آزمون</button>
        `;

        document.getElementById('quiz-exam-prev')?.addEventListener('click', () => {
            if (currentIndex > 0) {
                currentIndex -= 1;
                renderQuestion();
            }
        });
        document.getElementById('quiz-exam-next')?.addEventListener('click', () => {
            if (currentIndex < total - 1) {
                currentIndex += 1;
                renderQuestion();
            }
        });
        document.getElementById('quiz-finish-exam')?.addEventListener('click', confirmFinishExam);
    }

    function renderQuestion() {
        const qBox = document.getElementById('quiz-question-box');
        const progress = document.getElementById('quiz-progress');
        const nav = document.getElementById('quiz-exam-nav');
        if (!qBox || !examQuestions.length) return;

        currentIndex = Math.min(Math.max(currentIndex, 0), examQuestions.length - 1);

        const q = examQuestions[currentIndex];
        const num = currentIndex + 1;
        const existing = answers[currentIndex];

        if (progress) {
            progress.textContent = `سوال ${num} از ${examQuestions.length}`;
        }

        const typeBadge = q.qtype
            ? `<span class="quiz-badge quiz-badge-type" data-type="${quizEscapeHtml(q.qtype)}">${quizEscapeHtml(q.qtype)}</span>` : '';

        qBox.innerHTML = `
            <div class="quiz-question-meta">
                <span class="quiz-badge">${quizEscapeHtml(q.topic_title)}</span>
                <span class="quiz-badge quiz-badge-level">${quizEscapeHtml(q.difficulty || '')}</span>
                ${typeBadge}
                ${smartMode ? '<span class="quiz-badge quiz-badge-smart">🤖 هوشمند</span>' : ''}
            </div>
            ${quizQuestionBodyHtml(q)}
            <div class="quiz-geo-box" id="quiz-geo-box" hidden></div>
            <button type="button" class="quiz-hint-btn" id="quiz-hint-btn">💡 راهنمای گام‌به‌گام</button>
            <button type="button" class="aie-btn aie-btn--ghost quiz-hint-ai-btn" id="quiz-hint-ai-btn" title="راهنمای هوش مصنوعی — قدم بعدی و حل کامل">🤖 راهنمای هوشمند AI</button>
            <div class="quiz-hints" id="quiz-hints"></div>
            <div class="quiz-options" id="quiz-options"></div>
            <div class="quiz-smart-feedback" id="quiz-smart-feedback" hidden></div>
            <div class="exam-teacher" id="exam-teacher">
                <button type="button" class="exam-teacher__btn" id="exam-teacher-btn">🧑‍🏫 معلم — کمک مفهومی (بدون لو دادن جواب)</button>
                <div class="exam-teacher__out" id="exam-teacher-out" hidden></div>
            </div>
        `;

        /* ═══ راند ۳۶: معلم context-aware در آزمون ═══
           قانون آزمون بی‌فاش حفظ می‌شود: معلم جواب را نمی‌گوید،
           فقط مفهوم پشت سؤال را گرم باز می‌کند و راهبرد فکر می‌دهد. */
        const teacherBtn = document.getElementById('exam-teacher-btn');
        const teacherOut = document.getElementById('exam-teacher-out');
        if (teacherBtn) {
            teacherBtn.addEventListener('click', async () => {
                if (!teacherOut) return;
                teacherBtn.disabled = true;
                teacherBtn.textContent = '⏳ معلم داره فکر می‌کنه…';
                teacherOut.hidden = false;
                teacherOut.innerHTML = '<div class="exam-teacher__loading">💬 معلم دارد مفهوم را برایت آماده می‌کند…</div>';
                try {
                    const uid = typeof getQuizUserId === 'function' ? getQuizUserId() : null;
                    const body = {
                        topic_title: q.topic_title || 'ریاضی',
                        question: q.text || '',
                        difficulty: q.difficulty || '',
                    };
                    if (q.options) body.options = q.options;
                    const a = answers[currentIndex];
                    if (a && a.selectedText) body.chosen = String(a.selectedText).slice(0, 60);
                    const res = await fetch('/api/tutor/exam', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(body),
                    });
                    const data = await res.json();
                    if (data.success) {
                        const html = (window.MDRender && MDRender.render)
                            ? MDRender.render(String(data.text || ''))
                            : quizFormatText(String(data.text || ''));
                        teacherOut.innerHTML = `<div class="exam-teacher__card"><div class="exam-teacher__head">🧑‍🏫 معلم هوشمند</div><div class="exam-teacher__body">${html}</div></div>`;
                        if (window.MDRender && typeof MDRender.tex === 'function') MDRender.tex(teacherOut);
                        else if (typeof renderMathInContainer === 'function') renderMathInContainer(teacherOut);
                    } else {
                        teacherOut.innerHTML = `<div class="exam-teacher__card exam-teacher__card--err">${quizEscapeHtml(data.error || 'الان ممکن نشد؛ کمی بعد دوباره امتحان کن')}</div>`;
                    }
                } catch (err) {
                    teacherOut.innerHTML = `<div class="exam-teacher__card exam-teacher__card--err">اتصال برقرار نشد — بعد از اتصال دوباره امتحان کن</div>`;
                } finally {
                    teacherBtn.disabled = false;
                    teacherBtn.textContent = '🧑‍🏫 معلم — کمک مفهومی (بدون لو دادن جواب)';
                }
            });
        }

        /* ═══ راند ۳۶: شکل هندسی data-driven (GeoFigure) ═══
           سؤال‌های دارای figure به‌جای PNG ثابت، شکل دقیق SVG می‌گیرند؛
           اگر pick داشت، خودِ شکل قابل‌کلیک است (کلیک روی ناحیه = انتخاب گزینه). */
        const geoBox = document.getElementById('quiz-geo-box');
        /* راند ۴۰: سؤال geo_interactive شکلش را خود رندرر تعاملی می‌سازد —
           این‌جا دوباره رندر نشود (شکل تکراری/غیرتعاملی نمی‌خواهیم) */
        if (geoBox && q.figure && window.GeoFigure && q.kind !== 'geo_interactive') {
            const v = window.GeoFigure.validate(q.figure);
            if (v.ok) {
                geoBox.hidden = false;
                if (q.figure.pick && q.figure.pick.length) {
                    geoBox.innerHTML = '<div class="quiz-geo-hint">🖱️ روی بخش درستِ شکل کلیک کن (یا گزینه را انتخاب کن)</div>';
                    const holder = document.createElement('div');
                    geoBox.appendChild(holder);
                    window.GeoFigure.renderPick(holder, q.figure, (optionIndex) => {
                        const opt = q.options[optionIndex];
                        const btn = document.querySelectorAll('#quiz-options .quiz-option-btn')[optionIndex];
                        if (opt) selectAnswer(opt, btn);
                    });
                } else {
                    window.GeoFigure.render(geoBox, q.figure);
                }
                if (typeof renderMathInContainer === 'function') renderMathInContainer(geoBox);
            }
        }

        const hintBtn = document.getElementById('quiz-hint-btn');
        const qHints = buildHintsFor(q);
        if (hintBtn) {
            if (existing && existing.hintsShown) {
                hintBtn.style.display = 'none';
                const box = document.getElementById('quiz-hints');
                if (box) box.innerHTML = existing.hintsShown.map(h => `<div class="quiz-hint">💡 ${quizFormatText(h)}</div>`).join('');
            }
            hintBtn.addEventListener('click', () => {
                const shown = existing && existing.hintsShown ? existing.hintsShown.length : 0;
                if (shown >= qHints.length) { hintBtn.style.display = 'none'; return; }
                if (!existing) answers[currentIndex] = { selected: null, selectedText: null, correct: q.correct, isCorrect: false, pending: true };
                answers[currentIndex].hintsShown = answers[currentIndex].hintsShown || [];
                answers[currentIndex].hintsShown.push(qHints[shown]);
                hintsUsedCount += 1;
                const box = document.getElementById('quiz-hints');
                box.insertAdjacentHTML('beforeend', `<div class="quiz-hint">💡 ${quizFormatText(qHints[shown])}</div>`);
                if (shown + 1 >= qHints.length) hintBtn.style.display = 'none';
            });
        }

        /* ═══ راند ۳۹: راهنمای هوشمند AI در آزمون — نردبان Hint ۴→۵ ═══
           قانون بی‌فاش: سطح ۴ فقط «قدم بعدی»، سطح ۵ حل کامل — هر دو
           سمت سرور با AI ساخته می‌شوند؛ جواب گزینه‌ای هرگز فاش نمی‌شود. */
        const aiHintBtn = document.getElementById('quiz-hint-ai-btn');
        if (aiHintBtn) {
            if (existing && existing.aiHintLevel) {
                aiHintBtn.style.display = 'none';
            }
            aiHintBtn.addEventListener('click', async () => {
                aiHintBtn.disabled = true;
                const box = document.getElementById('quiz-hints');
                const prevLevel = (existing && existing.aiHintLevel) || 0;
                const nextLevel = prevLevel < 4 ? 4 : 5;
                const item = document.createElement('div');
                item.className = 'quiz-hint quiz-hint--ai';
                item.textContent = '🤖 معلم هوشمند دارد راهنمایت را می‌سازد…';
                box.appendChild(item);
                try {
                    const userId = typeof getQuizUserId === 'function' ? getQuizUserId() : null;
                    const res = await fetch('/api/hint/get', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'same-origin',
                        body: JSON.stringify({
                            question: {
                                q: q.text || '',
                                text: q.text || '',
                                topic_title: q.topic_title || '',
                                concept: q.topic_title || '',
                                grade: quizGrade(),
                            },
                            level: nextLevel,
                            use_ai: true,
                            user_id: userId,
                        }),
                    });
                    const data = await res.json();
                    if (data && data.hint && data.hint.message) {
                        item.innerHTML = (nextLevel === 5 ? '🧑‍🏫 حل کامل هوشمند:' : '🤖 قدم بعدی (AI):')
                            + ` ${quizFormatText(data.hint.message)}`;
                        answers[currentIndex] = answers[currentIndex] || { selected: null, selectedText: null, correct: q.correct, isCorrect: false, pending: true };
                        answers[currentIndex].aiHintLevel = nextLevel;
                        if (nextLevel === 5) aiHintBtn.style.display = 'none';
                    } else {
                        item.textContent = '🤖 راهنمای هوشمند الان در دسترس نیست — دوباره امتحان کن.';
                    }
                } catch (_) {
                    item.textContent = '🤖 اتصال برقرار نشد — راهنمای محلی بالای همین کادر هست.';
                } finally {
                    aiHintBtn.disabled = false;
                }
            });
        }

        const optsBox = document.getElementById('quiz-options');
        /* راند ۳۸: سیستم رندر سؤال — نوع سؤال رندرکنندهٔ خودش را دارد.
           MCQ همان UI قبلی؛ درست/غلط، جای‌خالی، عددی، مرتب‌سازی و جورکردنی
           از رندررهای اختصاصی QuestionRenderers استفاده می‌کنند. */
        const qKind = window.QuestionRenderers ? window.QuestionRenderers.detectKind(q) : 'mcq';
        const rendererKinds = ['tf', 'fillblank', 'numeric', 'ordering', 'matching', 'open', 'geo_interactive'];
        if (window.QuestionRenderers && rendererKinds.includes(qKind)) {
            optsBox.classList.add('quiz-options--renderer');
            optsBox.innerHTML = '';
            window.QuestionRenderers.render(qKind, optsBox, q, (payload) => handleNonMcqAnswer(q, payload));
        } else {
        /* راند ۲۳: در حالت هوشمند هم مثل آزمون عادی، درستی «آخر سر» اعلام می‌شود —
           حین آزمون فقط انتخاب علامت می‌خورد (بدون ✅/❌ و بدون بستن گزینه‌ها) */
        if (smartMode && existing && existing.graded) {
            /* فقط علامت انتخاب حفظ می‌شود؛ بازخورد در مرور پایان آزمون رندر می‌شود */
            void existing;
        }
        q.options.forEach((opt, i) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            const letter = quizOptionLetter(opt);
            btn.className = 'quiz-option-btn quiz-math-content';
            if (q.option_images && q.option_images[i]) {
                btn.classList.add('quiz-option-btn-image');
            }
            if (existing && letter === existing.selected) {
                /* راند ۲۲: در حین آزمون فقط انتخاب علامت می‌خورد — درستی آخر سر اعلام می‌شود */
                btn.classList.add('quiz-option-selected');
            }
            btn.innerHTML = quizOptionInnerHtml(q, opt, i);
            btn.addEventListener('click', () => selectAnswer(opt, btn));
            optsBox.appendChild(btn);
        });
        }

        /* راند ۲۳: حالت هوشمند هم بی‌فاش — بدون renderSmartFeedback و بدون disableOptions حین آزمون */

        renderExamNav();
        if (nav) nav.style.display = '';
        /* راند ۳۶: HUD زنده + پالت سؤال + نشان‌گذاری */
        updateExamHud();
        wireExamFlagButton();
    }

    function disableOptions() {
        document.querySelectorAll('.quiz-option-btn').forEach(b => { b.disabled = true; });
    }

    /* ═══ راند ۳۸: پاسخ انواع نو سؤال (غیرچهارگزینه‌ای) ═══
       قانون بی‌فاش حفظ می‌شود: حین آزمون هیچ بازخوردی؛ نتیجه در مرور آخر.
       تصحیح محلی است (سرور فقط گزینهٔ حرفی را تصحیح می‌کند). */
    function quizNormAnswerText(v) {
        const fa = '۰۱۲۳۴۵۶۷۸۹';
        const ar = '٠١٢٣٤٥٦٧٨٩';
        return String(v == null ? '' : v)
            .replace(/[۰-۹]/g, ch => String(fa.indexOf(ch)))
            .replace(/[٠-٩]/g, ch => String(ar.indexOf(ch)))
            .replace(/\u2212/g, '-')                    /* راند ۴۳: منفی ریاضی */
            .replace(/\u066B/g, '.')                    /* ممیز فارسی */
            .replace(/\u066C/g, ',')                    /* جداکنندهٔ هزارگان */
            .replace(/(\d),(\d)/g, '$1$2')               /* 1,000 → 1000 */
            .replace(/[٪%]/g, '')                       /* علامت درصد حذف */
            .replace(/[\u200c\s]+/g, ' ').trim().toLowerCase();
    }

    /* راند ۴۳: مقدار عددی یک پاسخ — کسر «۴/۵» و اعشار «۰٫۸» و «0.50» همه ۰٫۸ */
    function quizNumericValue(v) {
        const s = quizNormAnswerText(v).replace(/\s+/g, '');
        if (!s) return null;
        let m = s.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)$/);
        if (m) {
            const den = parseFloat(m[2]);
            if (den) return parseFloat(m[1]) / den;
            return null;
        }
        if (/^-?\d+(\.\d+)?$/.test(s)) return parseFloat(s);
        return null;
    }

    /* راند ۴۳: درست/غلط — «غلط»/«false»/0 دیگر Boolean() وارونه نمی‌شوند */
    function quizParseTf(v) {
        if (typeof v === 'boolean') return v;
        if (typeof v === 'number') return v !== 0;
        const s = quizNormAnswerText(v);
        if (['true', '1', 'درست', 'درست است', 'بله', 'صحیح', 't', 'yes'].includes(s)) return true;
        if (['false', '0', 'غلط', 'غلط است', 'خیر', 'نادرست', 'f', 'no'].includes(s)) return false;
        return null;
    }

    function handleNonMcqAnswer(q, payload) {
        const valueText = (payload.kind === 'ordering' || payload.kind === 'matching')
            ? JSON.stringify(payload.value)
            : String(payload.value);
        const correctVal = q.correct;
        let isCorrect = false;
        try {
            if (payload.kind === 'tf') {
                const correctStr = (typeof correctVal === 'number' && q.options)
                    ? String(q.options[correctVal] || '') : String(correctVal ?? '');
                const cB = quizParseTf(correctStr);
                const vB = quizParseTf(valueText);
                isCorrect = (cB !== null && vB !== null)
                    ? cB === vB
                    : quizNormAnswerText(valueText) === quizNormAnswerText(correctStr);
            } else if (payload.kind === 'numeric' || payload.kind === 'fillblank') {
                /* راند ۴۳: معادل‌سازی عددی — «۰٫۵۰»=«۰٫۵»، «۴/۵»=«۰٫۸»، «−۳»=«-۳» */
                const nv = quizNumericValue(valueText);
                const nc = quizNumericValue(correctVal);
                isCorrect = (nv != null && nc != null)
                    ? Math.abs(nv - nc) < 1e-9
                    : quizNormAnswerText(valueText) === quizNormAnswerText(correctVal);
            } else if (payload.kind === 'ordering') {
                const cArr = (typeof correctVal === 'string' && correctVal.trim().startsWith('['))
                    ? JSON.parse(correctVal) : correctVal;
                isCorrect = Array.isArray(cArr)
                    && JSON.stringify(payload.value) === JSON.stringify(cArr.map(String));
            } else if (payload.kind === 'matching') {
                /* picked: {leftId: rightId} — جفت درست یعنی idهای برابر (متناظر اصلی) */
                const picked = payload.value || {};
                isCorrect = Object.keys(picked).length > 0
                    && Object.entries(picked).every(([l, r]) => Number(l) === Number(r));
            } else if (payload.kind === 'geo_interactive') {
                /* راند ۴۰: فالبک محلی با تلورانس — در حالت هوشمند تصحیح سرور می‌آید */
                let tol = 1.5;
                try { tol = Number((q.figure || {}).tolerance) || 1.5; } catch (_) { tol = 1.5; }
                const vv = parseFloat(String(valueText).replace(/[۰-۹]/g, d => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d)).replace('٫', '.'));
                const cc = parseFloat(String(correctVal));
                isCorrect = !isNaN(vv) && !isNaN(cc) && Math.abs(vv - cc) <= tol;
            }
        } catch (_) { isCorrect = false; }

        answers[currentIndex] = answers[currentIndex] || {};
        answers[currentIndex].selected = valueText.slice(0, 24);
        answers[currentIndex].selectedText = valueText;
        answers[currentIndex].correct = correctVal;
        answers[currentIndex].isCorrect = isCorrect;
        answers[currentIndex].kind = payload.kind;
        if (smartMode) {
            /* بی‌فاش + سرورمحور: تصحیح سمت سرور (جواب درست هرگز به کلاینت نمی‌آید)
               نتیجه فقط در حافظه و مرور آخر — هیچ بازخوردی حین آزمون. */
            answers[currentIndex].pending = true;
            gradeKindAnswerSilent(q, payload, valueText);
        }
        renderExamNav();
        updateExamHud();
        wireExamFlagButton();
    }

    async function gradeKindAnswerSilent(q, payload, valueText) {
        const userId = typeof getQuizUserId === 'function' ? getQuizUserId() : null;
        try {
            const res = await fetch('/api/quiz/kind-answer', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    user_id: Number(userId),
                    question_id: q.id,
                    kind: payload.kind,
                    value: payload.value,
                }),
            });
            const data = await res.json();
            const rec = answers[currentIndex];
            if (!rec || rec.selectedText !== valueText) return; /* پاسخ عوض شده */
            if (!data.success) throw new Error(data.error || 'خطا در تصحیح');
            rec.graded = true;
            rec.pending = false;
            rec.isCorrect = !!data.correct;
            rec.serverXp = data.xp != null ? data.xp : null;
            rec.xpAward = data.xpAward || 0;
            rec.kindGraded = true;
        } catch (e) {
            /* خطای شبکه: فالبک محلی با correct در دسترس نیست در هوشمند — ساکت می‌مانیم؛
               مرور آخر، سؤال بی‌تصحیح را نشان می‌دهد (مثل مسیر MCQ) */
            const rec = answers[currentIndex];
            if (rec) { rec.pending = false; rec.graded = false; }
        }
    }

    async function selectAnswer(selectedText, btnEl) {
        const letter = quizOptionLetter(selectedText);
        const q = examQuestions[currentIndex];

        if (smartMode) {
            /* راند ۲۳: تصحیحِ هوشمند بی‌صدا در پس‌زمینه ثبت می‌شود (برای Elo/XP و مرور آخر)
               ولی هیچ بازخوردی — درست/غلط/توضیح — حین آزمون نشان داده نمی‌شود؛
               کاربر می‌تواند انتخابش را تا فشردن «مرحلهٔ بعد/پایان» عوض کند */
            answers[currentIndex] = answers[currentIndex] || { selected: letter, selectedText, hintsShown: [] };
            answers[currentIndex].selected = letter;
            answers[currentIndex].selectedText = selectedText;
            answers[currentIndex].pending = true;
            document.querySelectorAll('.quiz-option-btn').forEach(b => b.classList.remove('quiz-option-selected'));
            if (btnEl) {
                btnEl.classList.add('quiz-option-selected');
                btnEl.classList.remove('quiz-option-just-picked');
                void btnEl.offsetWidth;
                btnEl.classList.add('quiz-option-just-picked');
            }
            gradeSmartAnswerSilent(q, letter);
            return;
        }

        const correct = examQuestions[currentIndex].correct;
        answers[currentIndex] = answers[currentIndex] || {};
        answers[currentIndex].selected = letter;
        answers[currentIndex].selectedText = selectedText;
        answers[currentIndex].correct = correct;
        answers[currentIndex].isCorrect = letter === correct;
        /* راند ۲۲: پاسخ فاش نمی‌شود — سکوت کامل تا پایان آزمون؛
           نتیجه و گزینهٔ درست در مرور آخرِ آزمون اعلام می‌شود */
        renderQuestion();
        const chosen = document.querySelector('.quiz-option-selected');
        if (chosen) {
            chosen.classList.remove('quiz-option-just-picked');
            void chosen.offsetWidth; /* ری‌استارت انیمیشن */
            chosen.classList.add('quiz-option-just-picked');
        }
    }

    async function gradeSmartAnswerSilent(q, letter) {
        /* راند ۲۳: تصحیح هوشمندِ بی‌صدا — نتیجه فقط در حافظه ذخیره می‌شود
           و در مرور پایان آزمون اعلام می‌گردد. XP سایدبار هم آخرِ کار
           اعمال می‌شود تا تغییرِ ناگهانی XP، درستیِ پاسخ را لو ندهد. */
        const userId = typeof getQuizUserId === 'function' ? getQuizUserId() : null;
        try {
            const res = await fetch('/api/quiz/smart-answer', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    user_id: Number(userId),
                    question_id: q.id,
                    answer: letter,
                    answer_text: selectedText,
                }),
            });
            const data = await res.json();
            if (!data.success) throw new Error(data.error || 'خطا در تصحیح');
            const rec = answers[currentIndex];
            if (!rec || rec.selectedText !== undefined && rec.selected !== letter) return; /* پاسخ عوض شده — نتیجهٔ قدیمی نادیده */
            rec.graded = true;
            rec.pending = false;
            rec.isCorrect = !!data.correct;
            rec.correct = data.correctLetter;
            rec.explanation = data.explanation || '';
            rec.eloAfter = data.newElo;
            rec.xpAward = data.xpAward || 0;
            rec.eloNote = data.newElo != null
                ? `امتیاز تطبیقی شما در این مبحث: ${data.newElo}`
                : '';
            rec.serverXp = data.xp != null ? data.xp : null; /* آخرِ آزمون اعمال می‌شود */
            /* راند ۲۸: صدای تطبیقی — پاسخ درست/غلط + کمبو پیوسته */
            if (window.SoundFX) {
                try {
                    const prev = answers[currentIndex - 1];
                    if (rec.isCorrect) {
                        const combo = (prev && prev.isCorrect) ? (prev._combo || 1) + 1 : 1;
                        rec._combo = combo;
                        if (combo >= 3) SoundFX.combo(combo);
                        else SoundFX.correct();
                    } else {
                        SoundFX.wrong();
                    }
                } catch (_) { }
            }
        } catch (e) {
            /* خطای شبکه: ساکت — مرور آخر، سوال بی‌تصحیح را نشان می‌دهد */
            const rec = answers[currentIndex];
            if (rec) { rec.pending = false; rec.graded = false; }
        }
    }

    async function showResults() {
        stopTimer();
        /* راند ۴۳: دوبار اجرا (تایمر + ثبت دستی) → فقط بار اول XP/تحلیل ثبت می‌کند */
        if (resultsShown) return;
        resultsShown = true;
        /* راند ۱۱: پایان آزمون — قفل AI برداشته می‌شود و مرور آزمون فعال */
        examAiLock(false);

        let preDiagnosisData = null;
        if (!smartMode && window.__currentExamToken) {
            preDiagnosisData = await submitForDiagnosis();
        }
        /* راند ۲۳: در حالت هوشمند، XPِ ذخیره‌شدهٔ سرور همین‌جا (پس از پایان) اعمال می‌شود */
        if (smartMode) {
            const finalXp = answers.map(a => a && a.serverXp).findLast(v => v != null);
            if (finalXp != null && typeof refreshUserSidebarUI === 'function') {
                const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
                if (user) setCurrentUser({ ...user, xp: finalXp });
            }
        }
        try { window.__quizReviewContext = buildExamReviewContext(); } catch (_) { window.__quizReviewContext = null; }
        showPanel('results');
        const summary = document.getElementById('quiz-summary');
        const list = document.getElementById('quiz-result-list');
        if (!summary || !list) return;

        const correctCount = answers.filter(a => a && a.isCorrect).length;
        const total = examQuestions.length;
        const wrongCount = answers.filter(a => a && !a.isCorrect && quizGetAnswerStatus(a) === 'wrong').length;
        const blankCount = Math.max(0, total - correctCount - wrongCount);
        const pct = total ? Math.round((correctCount / total) * 100) : 0;
        const score20 = total ? ((correctCount / total) * 20).toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1') : '0';

        // تحلیل دقیق مبحث‌به‌مبحث
        const byTopic = new Map();
        examQuestions.forEach((q, i) => {
            const tName = q.topic_title || 'عمومی';
            if (!byTopic.has(tName)) byTopic.set(tName, { total: 0, ok: 0 });
            const rec = byTopic.get(tName);
            rec.total += 1;
            if (answers[i] && answers[i].isCorrect) rec.ok += 1;
        });
        const topicRowsHtml = Array.from(byTopic.entries()).map(([name, rec]) => {
            const tp = Math.round((rec.ok / rec.total) * 100);
            const cls = tp >= 75 ? 'is-good' : (tp >= 40 ? 'is-mid' : 'is-weak');
            return `
                <div class="quiz-tb-row ${cls}">
                    <span class="quiz-tb-name">${quizEscapeHtml(name)}</span>
                    <div class="quiz-tb-bar"><i style="width:${tp}%"></i></div>
                    <span class="quiz-tb-val">${faExamNum(rec.ok)}/${faExamNum(rec.total)} (${faExamNum(tp)}٪)</span>
                </div>`;
        }).join('');

        summary.innerHTML = `
            <div class="quiz-score">
                <span class="quiz-score-num">${faExamNum(correctCount)}</span>
                <span class="quiz-score-label">از ${faExamNum(total)} سوال درست</span>
            </div>
            <div class="quiz-score-badges">
                <span class="quiz-sb quiz-sb--grade">🎓 نمره از ۲۰: <b>${faExamNum(score20)}</b></span>
                <span class="quiz-sb">📊 درصد: <b>${faExamNum(pct)}٪</b></span>
                <span class="quiz-sb quiz-sb--ok">✅ درست: ${faExamNum(correctCount)}</span>
                <span class="quiz-sb quiz-sb--err">❌ غلط: ${faExamNum(wrongCount)}</span>
                <span class="quiz-sb">⬜ نزده: ${faExamNum(blankCount)}</span>
            </div>
            ${topicRowsHtml ? `<div class="quiz-tb-box"><h4>📈 تحلیل دقیق مبحث‌به‌مبحث</h4>${topicRowsHtml}</div>` : ''}
            <p class="quiz-reveal-note">🔒 پاسخ‌ها در حین آزمون مخفی نگه داشته شد — گزینهٔ درست هر سوال در مرور پایین اعلام می‌شود</p>
            <div class="quiz-res-actions">
                <button type="button" id="quiz-ai-review-btn" class="quiz-ai-review-btn">🦜 مرور این آزمون با هوش مصنوعی</button>
                <button type="button" id="quiz-plan-weak-btn" class="quiz-ai-review-btn quiz-ai-review-btn--sec">📅 ساخت برنامهٔ جبرانی با AI</button>
            </div>
        `;
        document.getElementById('quiz-plan-weak-btn')?.addEventListener('click', () => {
            if (typeof window.loadPage === 'function') window.loadPage('myplanner');
            else document.querySelector('.menu-btn[data-page="myplanner"]')?.click();
        });
        const aiBtn = document.getElementById('quiz-ai-review-btn');
        if (aiBtn) {
            aiBtn.addEventListener('click', () => {
                if (typeof window.openParrotWithExamReview === 'function') {
                    window.openParrotWithExamReview();
                } else if (typeof window.navigateToPage === 'function') {
                    window.navigateToPage('game');
                }
            });
        }

        /* راند ۳۹: تحلیل هوشمند نتیجهٔ آزمون — در همان صفحهٔ نتیجه */
        const aieReport = document.createElement('div');
        aieReport.id = 'aie-exam-report';
        aieReport.hidden = true;
        summary.insertAdjacentElement('afterend', aieReport);
        if (window.AIEverywhere) {
            const payload = {
                correct: correctCount,
                total: total,
                hints_used: hintsUsedCount,
                topics: examQuestions.map((q, i) => ({
                    title: q.topic_title || '',
                    status: quizGetAnswerStatus(answers[i]),
                })),
            };
            setTimeout(() => window.AIEverywhere.mountExamReport(aieReport, payload), 500);
        }

        list.innerHTML = '';
        examQuestions.forEach((q, i) => {
            const ans = answers[i];
            const status = quizGetAnswerStatus(ans);
            const item = document.createElement('button');
            item.type = 'button';
            item.className = `quiz-result-item ${status}`;
            item.innerHTML = `
                <span class="quiz-result-num">${i + 1}</span>
                <span class="quiz-result-status">${quizAnswerStatusIcon(status)}</span>
            `;
            item.addEventListener('click', () => openReview(i));
            list.appendChild(item);
        });

        /* راند ۲۲: مرور کامل پایین نتیجه — اعلام گزینهٔ درست + پاسخ کاربر */
        document.getElementById('quiz-reveal-list')?.remove();
        const reveal = document.createElement('div');
        reveal.id = 'quiz-reveal-list';
        reveal.className = 'quiz-reveal-list';
        reveal.innerHTML = `
            <div class="quiz-reveal-head"><h3>📖 مرور کامل — گزینهٔ درست هر سوال</h3></div>
            ${examQuestions.map((q, i) => {
                const ans = answers[i] || {};
                const status = quizGetAnswerStatus(ans);
                const correctIdx = q.options.findIndex(o => quizOptionLetter(o) === (ans.correct ?? q.correct));
                const userIdx = ans.selectedText ? q.options.findIndex(o => quizOptionLetter(o) === ans.selected) : -1;
                /* راند ۲۲: گزینه‌ها با همان رندرِ رسمی گزینه‌ها (کسر/ریاضی) نشان داده شوند */
                const correctHtml = correctIdx >= 0
                    ? quizOptionInnerHtml(q, q.options[correctIdx], correctIdx)
                    : `<span>${quizEscapeHtml('—')}</span>`;
                const yourHtml = userIdx >= 0
                    ? quizOptionInnerHtml(q, q.options[userIdx], userIdx)
                    : `<span>${quizEscapeHtml(ans.selectedText ? String(ans.selectedText).slice(0, 120) : 'بی‌پاسخ')}</span>`;
                return `
                <details class="quiz-reveal-item quiz-reveal-item--${status}">
                    <summary>
                        <span class="quiz-reveal-item__num">${i + 1}</span>
                        <span class="quiz-reveal-item__status">${quizAnswerStatusIcon(status)}</span>
                        <span class="quiz-reveal-item__topic">${quizEscapeHtml(q.topic_title || '')}</span>
                        <span class="quiz-reveal-item__chev">▾</span>
                    </summary>
                    <div class="quiz-reveal-item__body">
                        <div class="quiz-reveal-item__q quiz-math-content">${quizQuestionBodyHtml(q)}</div>
                        ${q.figure ? `<div class="quiz-reveal-fig" data-reveal-fig="${i}"></div>` : ''}
                        <div class="quiz-reveal-row quiz-reveal-row--ok"><b>✅ گزینهٔ درست:</b> <span class="quiz-math-content">${correctHtml}</span></div>
                        <div class="quiz-reveal-row ${status === 'correct' ? 'quiz-reveal-row--ok' : 'quiz-reveal-row--bad'}"><b>${status === 'correct' ? '👏 پاسخ تو' : '✍️ پاسخ تو'}:</b> <span class="quiz-math-content">${yourHtml}</span></div>
                        ${quizExplanationHtml(q) ? `<div class="quiz-reveal-row quiz-reveal-row--exp quiz-math-content"><b>💡 توضیح:</b> ${quizExplanationHtml(q)}</div>` : ''}
                    </div>
                </details>`;
            }).join('')}
        `;
        list.insertAdjacentElement('afterend', reveal);
        /* راند ۳۷: شکل‌های هندسی در مرور پاسخ‌ها هم رندر می‌شوند (فقط-خواندنی، بدون pick؛ کش‌شده برای سرعت) */
        try {
            const gf = window.GeoFigure || {};
            const renderFig = gf.renderCached || gf.render;
            reveal.querySelectorAll('[data-reveal-fig]').forEach((holder) => {
                const qi = Number(holder.getAttribute('data-reveal-fig'));
                const qq = examQuestions[qi];
                if (qq && qq.figure && window.GeoFigure && window.GeoFigure.validate(qq.figure).ok) {
                    renderFig(holder, qq.figure);
                }
            });
        } catch (_) { /* شکل اختیاری است — نبودنش مرور را نمی‌شکند */ }

        if (typeof logActivity === 'function' && examQuestions.length) {
            const topics = [...new Set(examQuestions.map(q => q.topic_title).filter(Boolean))];
            const percent = total ? Math.round((correctCount / total) * 100) : 0;
            const skipped = answers.filter(a => a && a.skipped).length;
            const wrong = total - correctCount - skipped;
            let elapsedSec = 0;
            if (examStartedAt) {
                elapsedSec = Math.floor((Date.now() - new Date(examStartedAt).getTime()) / 1000);
            }
            const sourceLabels = { default: 'بانک پیش‌فرض', custom: 'سوالات من', mixed: 'ترکیبی', smart: 'هوشمند تطبیقی' };
            const topicsLabel = topics.length ? topics.join('، ') : '—';
            const elapsedLabel = typeof formatActivityDuration === 'function'
                ? formatActivityDuration(elapsedSec)
                : `${elapsedSec}s`;

            if (smartMode) {
                // server already awarded per-answer XP — log without extra XP
                logActivity({
                    type: 'smart',
                    title: `تمرین هوشمند — ${percent}٪`,
                    detail: `${correctCount} از ${total} درست · ${wrong} غلط · راهنما: ${hintsUsedCount} · ${sourceLabels[examSource] || examSource} · مباحث: ${topicsLabel}`,
                    meta: {
                        correct: correctCount, total, percent, wrong, skipped, topics,
                        source: examSource, hintsUsed: hintsUsedCount, elapsedSec, noXp: true,
                    },
                });
                if (typeof refreshHistoryPanel === 'function') refreshHistoryPanel();
            } else {
                logActivity({
                    type: 'quiz',
                    title: `نتیجه آزمون — ${percent}٪`,
                    detail: `${correctCount} از ${total} درست · ${wrong} غلط · ${skipped} بدون پاسخ · زمان: ${elapsedLabel} · ${sourceLabels[examSource] || examSource} · مباحث: ${topicsLabel}`,
                    meta: {
                        correct: correctCount,
                        total,
                        percent,
                        wrong,
                        skipped,
                        topics,
                        source: examSource,
                        sourceLabel: sourceLabels[examSource] || examSource,
                        durationMin: examDurationMinutes,
                        elapsedSec,
                    },
                });
                if (typeof refreshHistoryPanel === 'function') refreshHistoryPanel();
            }

            if (!preDiagnosisData) {
                submitForDiagnosis();
            } else if (preDiagnosisData.diagnosis) {
                const wrongsByTopic = {};
                examQuestions.forEach((q, i) => {
                    if (!(answers[i] && answers[i].isCorrect)) {
                        const k = q.topic_title || q.topic_id;
                        wrongsByTopic[k] = (wrongsByTopic[k] || 0) + 1;
                    }
                });
                const topicSummary = Object.entries(wrongsByTopic)
                    .sort((x, y) => y[1] - x[1]).slice(0, 4)
                    .map(([topicTitle, wrongCount]) => ({ topicTitle, wrongCount }));
                renderDiagnosis(preDiagnosisData.diagnosis, topicSummary);
            }
        }
    }

    async function submitForDiagnosis() {
        const userId = typeof getQuizUserId === 'function' ? getQuizUserId() : null;
        if (!userId || !examQuestions.length) return;
        const wrongsByTopic = {};
        const resultsPayload = examQuestions.map((q, i) => {
            const a = answers[i] || {};
            const isCorrect = !!(a.isCorrect);
            if (!isCorrect) {
                const key = q.topic_title || q.topic_id;
                wrongsByTopic[key] = (wrongsByTopic[key] || 0) + 1;
            }
            return {
                topic_id: q.topic_id,
                topic_title: q.topic_title,
                difficulty: q.difficulty,
                question_text: (q.text || '').slice(0, 160),
                selected_letter: a.selected || null,
                correct_letter: a.correct || q.correct || null,
                explanation: a.explanation || q.explanation || '',
                correct: isCorrect,
            };
        });
        try {
            const res = await fetch('/api/quiz/submit-results', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    user_id: Number(userId),
                    exam_token: window.__currentExamToken || '',
                    smart_mode: !!smartMode,
                    results: resultsPayload,
                }),
            });
            const data = await res.json();
            if (data.success && Array.isArray(data.graded)) {
                data.graded.forEach((g) => {
                    const idx = Number(g.index);
                    if (examQuestions[idx]) {
                        examQuestions[idx].correct = g.correct;
                        examQuestions[idx].explanation = g.explanation || '';
                    }
                    if (answers[idx]) {
                        answers[idx].correct = g.correct;
                        answers[idx].explanation = g.explanation || '';
                        answers[idx].isCorrect = !!g.isCorrect;
                    }
                });
                window.__currentExamToken = null;
            }
            if (data.success && data.diagnosis) {
                const topicSummary = Object.entries(wrongsByTopic)
                    .sort((x, y) => y[1] - x[1]).slice(0, 4)
                    .map(([topicTitle, wrongCount]) => ({ topicTitle, wrongCount }));
                renderDiagnosis(data.diagnosis, topicSummary);
            }
            return data;
        } catch (_) { return null; /* diagnosis is best-effort */ }
    }

    /* راند ۱۵ (ایراد داور ۲): رندر کامل تحلیل خطا — نقشهٔ schema سرور:
       {summary, issues[{mis,title,count,percent,hint,advice,exampleQuestion,remedyLesson}],
        generalAdvice, severity, remedialPath[{lessonId, why}]}
       قبلاً کلاینت کلیدهای دیگری می‌خواند و هیچ ریشه‌ای نمایش داده نمی‌شد! */
    const DIAG_SEVERITY_FA = { high: 'فوری تمرین', medium: 'نیاز به مرور', low: 'خفیف', none: 'عالی' };

    function renderDiagnosis(diag, topicSummary) {
        const box = document.getElementById('quiz-diagnosis');
        if (!box) return;
        const issues = Array.isArray(diag.issues) ? diag.issues : [];
        const clean = !issues.length || diag.severity === 'none';
        const sevChip = diag.severity && DIAG_SEVERITY_FA[diag.severity]
            ? `<span class="quiz-diagnosis__severity quiz-diagnosis__severity--${diag.severity}">${DIAG_SEVERITY_FA[diag.severity]}</span>`
            : '';
        box.hidden = false;
        if (clean) {
            box.innerHTML = `
                <div class="quiz-diagnosis__head quiz-diagnosis__head--ok">🎉 تحلیل خطا ${sevChip}</div>
                <p class="quiz-diagnosis__summary">${quizEscapeHtml(diag.summary || 'هیچ الگوی کج‌فهمی پیدا نشد!')}</p>
            `;
            return;
        }
        const itemsHtml = issues.slice(0, 4).map(m => `
            <div class="quiz-diagnosis__item">
                <div class="quiz-diagnosis__item-title">${quizEscapeHtml(m.title || '')}
                    <span class="quiz-diagnosis__count">${quizEscapeHtml(String(m.count || ''))}× (${quizEscapeHtml(String(m.percent ?? ''))}٪ خطاها)</span>
                </div>
                <div class="quiz-diagnosis__item-root"><b>ریشه‌ی خطا:</b> ${quizEscapeHtml(m.hint || '')}</div>
                ${m.advice ? `<div class="quiz-diagnosis__item-tip">💡 ${quizEscapeHtml(m.advice)}</div>` : ''}
                ${m.exampleQuestion ? `<div class="quiz-diagnosis__example">نمونهٔ سوالِ اشتباه: «${quizEscapeHtml(m.exampleQuestion)}»</div>` : ''}
                ${m.remedyLesson ? `<button type="button" class="quiz-diagnosis__remedy" data-lesson="${quizEscapeHtml(String(m.remedyLesson))}">📚 مرور درس جبرانی پیشنهادی</button>` : ''}
            </div>
        `).join('');
        const topicsHtml = (Array.isArray(topicSummary) ? topicSummary : []).map(t => `
            <span class="quiz-diagnosis__topic">${quizEscapeHtml(t.topicTitle)} — ${quizEscapeHtml(String(t.wrongCount))} خطا</span>
        `).join('');
        const pathHtml = (Array.isArray(diag.remedialPath) ? diag.remedialPath : []).slice(0, 3).map(rp => `
            <button type="button" class="quiz-diagnosis__remedy" data-lesson="${quizEscapeHtml(String(rp.lessonId || ''))}">📚 ${quizEscapeHtml(rp.why || 'درس جبرانی')}</button>
        `).join('');
        box.innerHTML = `
            <div class="quiz-diagnosis__head">🔎 تحلیل خطا و ریشه‌یابی ${sevChip}</div>
            <p class="quiz-diagnosis__summary">${quizEscapeHtml(diag.summary || '')}</p>
            ${itemsHtml ? `<div class="quiz-diagnosis__list">${itemsHtml}</div>` : ''}
            ${topicsHtml ? `<div class="quiz-diagnosis__topics">${topicsHtml}</div>` : ''}
            ${diag.generalAdvice ? `<div class="quiz-diagnosis__advice">🗣️ ${quizEscapeHtml(diag.generalAdvice)}</div>` : ''}
            ${pathHtml ? `<div class="quiz-diagnosis__path">${pathHtml}</div>` : ''}
            <p class="quiz-diagnosis__note">بر اساس این تحلیل، مسیر جبرانی پیشنهاد شد. با تمرین هدفمند، دفعه‌ی بعد این خطاها را نخواهی داشت!</p>
        `;
        box.querySelectorAll('[data-lesson]').forEach(btn => {
            btn.addEventListener('click', () => {
                if (!btn.dataset.lesson) return;
                if (typeof navigateToPage === 'function') {
                    window.__pendingLessonId = btn.dataset.lesson;
                    navigateToPage('learn', { force: true });
                } else if (typeof window.LearnPath !== 'undefined' && window.LearnPath.openLesson) {
                    window.LearnPath.openLesson(btn.dataset.lesson);
                }
            });
        });
    }

    function openReview(index) {
        reviewIndex = index;
        showPanel('review');
        renderReview();
    }

    function renderReview() {
        const box = document.getElementById('quiz-review-content');
        const nav = document.getElementById('quiz-review-nav');
        if (!box || reviewIndex === null) return;

        const q = examQuestions[reviewIndex];
        const ans = answers[reviewIndex];
        const status = quizGetAnswerStatus(ans);
        const correctLetter = q.correct;

        let optionsHtml = '';
        q.options.forEach((opt, i) => {
            const letter = quizOptionLetter(opt);
            let cls = 'quiz-option-btn quiz-option-review quiz-math-content';
            if (q.option_images && q.option_images[i]) cls += ' quiz-option-btn-image';
            if (letter === correctLetter) cls += ' quiz-option-correct';
            if (status === 'wrong' && ans && letter === ans.selected) cls += ' quiz-option-wrong';
            optionsHtml += `<div class="${cls}">${quizOptionInnerHtml(q, opt, i)}</div>`;
        });

        box.innerHTML = `
            <div class="quiz-answer-status quiz-answer-status--${status}">
                ${quizAnswerStatusIcon(status)} ${quizAnswerStatusLabel(status)}
            </div>
            <div class="quiz-question-meta">
                <span class="quiz-badge">سوال ${reviewIndex + 1}</span>
                <span class="quiz-badge">${quizEscapeHtml(q.topic_title)}</span>
            </div>
            ${quizQuestionBodyHtml(q)}
            ${q.figure ? `<div class="quiz-geo-box" id="quiz-review-geo"></div>` : ''}
            <div class="quiz-options quiz-options-review">${optionsHtml}</div>
            <div class="quiz-explanation quiz-math-content">
                <h4>پاسخ تشریحی</h4>
                ${quizExplanationHtml(q)}
            </div>
        `;
        /* راند ۳۷: شکل هندسی در مرور تک‌سؤال هم دیده می‌شود */
        try {
            const rg = box.querySelector('#quiz-review-geo');
            const gf = window.GeoFigure || {};
            const renderFig = gf.renderCached || gf.render;
            if (rg && q.figure && window.GeoFigure && window.GeoFigure.validate(q.figure).ok) {
                renderFig(rg, q.figure);
                if (typeof renderMathInContainer === 'function') renderMathInContainer(rg);
            }
        } catch (_) { }

        if (nav) {
            nav.innerHTML = `
                <button type="button" class="quiz-nav-btn" id="quiz-prev" ${reviewIndex <= 0 ? 'disabled' : ''}>سوال قبلی</button>
                <span>${reviewIndex + 1} / ${examQuestions.length}</span>
                <button type="button" class="quiz-nav-btn" id="quiz-next" ${reviewIndex >= examQuestions.length - 1 ? 'disabled' : ''}>سوال بعدی</button>
            `;
            document.getElementById('quiz-prev')?.addEventListener('click', () => {
                if (reviewIndex > 0) { reviewIndex -= 1; renderReview(); }
            });
            document.getElementById('quiz-next')?.addEventListener('click', () => {
                if (reviewIndex < examQuestions.length - 1) { reviewIndex += 1; renderReview(); }
            });
        }
    }

    function resetToSetup() {
        stopTimer();
        clearTimeout(resultsTimeoutId);
        examFinished = false;   /* راند ۴۳: آزمون نو = پرچم‌های نو */
        resultsShown = false;
        examQuestions = [];
        answers = [];
        currentIndex = 0;
        reviewIndex = null;
        showPanel('setup');
        renderTopicRows();
    }

    durationStepper = quizCreateStepper(durationStepperEl, {
        min: 0,
        max: 180,
        value: 0,
        onChange: persistQuizSetupState,
    });
    document.getElementById('quiz-duration-reset')?.addEventListener('click', () => {
        durationStepper?.setValue(0);
        persistQuizSetupState();
    });

    startBtn?.addEventListener('click', startExam);
    backPanelBtn?.addEventListener('click', resetToSetup);
    backResultsBtn?.addEventListener('click', () => showPanel('results'));
    backReviewHeaderBtn?.addEventListener('click', () => showPanel('results'));
    newExamBtn?.addEventListener('click', resetToSetup);
    document.getElementById('quiz-fill-my-btn')?.addEventListener('click', () => {
        const source = getQuestionSource();
        if (source === 'mixed') {
            topicsList.querySelectorAll('.quiz-topic-row[data-topic-id]').forEach(row => {
                const topicId = parseInt(row.dataset.topicId, 10);
                const topic = topics.find(t => t.id === topicId);
                if (!topic) return;
                const usr = Number(topic.user_question_count) || 0;
                const def = Number(topic.question_count) || 0;
                const customEl = row.querySelector('.quiz-topic-stepper-custom');
                const defaultEl = row.querySelector('.quiz-topic-stepper-default');
                if (customEl?.setValue) customEl.setValue(usr);
                if (defaultEl?.setValue) {
                    defaultEl.setValue(def > 0 ? Math.min(def, Math.max(2, usr || 1)) : 0);
                }
            });
        } else {
            topicsList.querySelectorAll('.quiz-topic-stepper').forEach(stepper => {
                const topicId = parseInt(stepper.dataset.topicId, 10);
                const topic = topics.find(t => t.id === topicId);
                if (!topic || typeof stepper.setValue !== 'function') return;
                if (source === 'custom') {
                    stepper.setValue(Number(topic.user_question_count) || 0);
                }
            });
        }
        updateTotalCount();
    });
    document.getElementById('quiz-random-btn')?.addEventListener('click', applyRandomExamSetup);

    showPanel('setup');
    loadTopics();
    window.refreshQuizTopics = loadTopics;
    ensureTypeFilterRow();
    document.querySelectorAll('input[name="quiz-source"]').forEach(r => {
        r.addEventListener('change', () => {
            /* راند ۱۵: انتخاب صریح کاربر ثبت می‌شود تا «هوشمند» پیش‌فرض آن را بازنویسی نکند */
            try { sessionStorage.setItem('quiz_source_user', '1'); } catch (_) { }
            renderTopicRows();
            restoreQuizSetupState();
            updateSourceControls();
            updateCustomExamHint();
            persistQuizSetupState();
        });
    });

    /* ═══ راند ۱۵ (ایراد داور ۶): فیلتر نوع سوال — کلامی/استدلالی در دسترسِ یک کلیک ═══ */
    let selectedTypes = [];

    function ensureTypeFilterRow() {
        if (!topicsList || document.getElementById('quiz-type-filter')) return;
        const row = document.createElement('div');
        row.id = 'quiz-type-filter';
        row.className = 'quiz-type-filter';
        const types = ['محاسباتی', 'کلامی', 'مفهومی', 'استدلالی'];
        row.innerHTML = `<span class="quiz-type-filter__label">🎯 نوع سوال‌ها:</span>` +
            types.map(t => `<button type="button" class="quiz-type-chip" data-t="${t}">${t}</button>`).join('');
        topicsList.parentElement.insertBefore(row, topicsList);
        row.querySelectorAll('.quiz-type-chip').forEach(chip => {
            chip.addEventListener('click', () => {
                const t = chip.dataset.t;
                if (selectedTypes.includes(t)) {
                    selectedTypes = selectedTypes.filter(x => x !== t);
                    chip.classList.remove('is-on');
                } else {
                    selectedTypes.push(t);
                    chip.classList.add('is-on');
                }
            });
        });
    }

    window.persistQuizSetupState = persistQuizSetupState;
}
