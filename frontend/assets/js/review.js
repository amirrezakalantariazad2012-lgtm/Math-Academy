/**
 * review.js — دفتر اشتباه‌ها + مرور روزانهٔ SM-2 + تسلط من (راند ۵۴)
 *
 * خودکفا: روی #review-root سوار می‌شود و window.initReviewPanel را می‌دهد.
 * یکپارچه‌سازی (هماهنگ‌کننده):
 *   - قالب صفحهٔ review در app.js با <div id="review-root"></div>
 *   - در animatePageSwap: if (page === 'review') window.initReviewPanel?.()
 *   - دکمهٔ سایدبار data-page="review" + افزودن 'review' به SPA_KNOWN_PAGES
 *   - باندل lazy یا تگ script/css در index.html
 * نمره‌دهی سمت سرور است؛ این فایل پاسخ درست را قبل از پاسخ نمی‌داند.
 */
(function () {
    'use strict';
    if (window.__reviewPanelLoaded) return;
    window.__reviewPanelLoaded = true;

    function fa(n) { return String(n == null ? '' : n).replace(/\d/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'[+d]; }); }
    function esc(t) {
        return String(t == null ? '' : t)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    function renderTex(root) {
        if (root && typeof window.renderMathInElement === 'function') {
            try {
                window.renderMathInElement(root, {
                    delimiters: [
                        { left: '$$', right: '$$', display: true },
                        { left: '$', right: '$', display: false },
                        { left: '\\(', right: '\\)', display: false },
                    ],
                    output: 'html', throwOnError: false,
                });
            } catch (e) { /* noop */ }
        }
    }
    async function api(url, opts) {
        var res = await fetch(url, Object.assign(
            { headers: { 'Content-Type': 'application/json' } }, opts || {}));
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) {
            var err = new Error(data.exam_locked
                ? 'آزمون در جریان است؛ اول آزمون را تمام یا خارج شو'
                : (data.error || 'خطای شبکه'));
            err.status = res.status;
            err.exam_locked = !!data.exam_locked;
            throw err;
        }
        return data;
    }
    function dueText(dueAt) {
        var days = Math.round((dueAt * 1000 - Date.now()) / 86400000);
        if (days <= 0) return 'همین حالا دوباره';
        if (days === 1) return 'فردا';
        return fa(days) + ' روز دیگر';
    }

    var root = null;
    var tab = 'today';           // today | notebook | mastery
    var session = null;          // {queue, idx, correct, xp, attempts:{}}
    var notebookFilter = 'all';
    var notebookItems = [];

    function shell(bodyHtml) {
        root.innerHTML =
            '<div class="rv-wrap" dir="rtl">' +
            '  <div class="rv-tabs" role="tablist">' +
            tabBtn('today', '🔁 مرور امروز') +
            tabBtn('notebook', '📓 دفتر اشتباه‌ها') +
            tabBtn('mastery', '🎯 تسلط من') +
            '  </div>' +
            '  <div class="rv-body">' + bodyHtml + '</div>' +
            '</div>';
        root.querySelectorAll('[data-rv-tab]').forEach(function (b) {
            b.addEventListener('click', function () {
                tab = b.getAttribute('data-rv-tab');
                session = null;
                load();
            });
        });
        renderTex(root);
    }
    function tabBtn(id, label) {
        return '<button type="button" role="tab" data-rv-tab="' + id + '"' +
            ' class="rv-tab' + (tab === id ? ' rv-tab--active' : '') + '"' +
            ' aria-selected="' + (tab === id) + '">' + label + '</button>';
    }
    function loading(msg) {
        shell('<div class="rv-empty"><div class="rv-empty__icon">⏳</div><p>' +
            esc(msg || 'در حال بارگذاری…') + '</p></div>');
    }
    function errorBox(err) {
        var locked = !!(err && err.exam_locked);
        var msg = locked
            ? 'آزمون در جریان است؛ اول آزمون را تمام یا خارج شو'
            : err && err.status === 401
                ? 'برای مرور و دفتر اشتباه‌ها اول وارد حسابت شو.'
                : (err && err.message) || 'خطایی پیش آمد.';
        shell('<div class="rv-empty"><div class="rv-empty__icon">' + (locked ? '🔒' : '⚠️') + '</div><p>' +
            esc(msg) + '</p>' +
            (locked
                ? '<button type="button" class="rv-btn rv-btn--primary" id="rv-exam-back">بازگشت به آزمون</button>'
                : '<button type="button" class="rv-btn rv-btn--primary" id="rv-retry">تلاش دوباره</button>') +
            '</div>');
        var b = root.querySelector('#rv-retry');
        if (b) b.addEventListener('click', load);
        var back = root.querySelector('#rv-exam-back');
        if (back) back.addEventListener('click', function () {
            if (typeof window.navigateToPage === 'function') window.navigateToPage('quiz');
        });
    }

    /* ───────── مرور امروز ───────── */
    async function loadToday() {
        loading('صف مرور امروزت را می‌چینم…');
        var data = await api('/api/review/due?limit=20');
        if (!data.cards || !data.cards.length) {
            var next = data.nextDueAt
                ? '<p>مرور بعدی: <b>' + esc(dueText(data.nextDueAt)) + '</b></p>' : '';
            shell('<div class="rv-empty"><div class="rv-empty__icon">🎉</div>' +
                '<h3>امروز چیزی برای مرور نداری!</h3>' + next +
                '<p class="rv-muted">دفتر اشتباه‌ها: ' + fa(data.totalCards) +
                ' کارت · مسلط‌شده: ' + fa(data.masteredCards) + '</p></div>');
            return;
        }
        session = {
            queue: data.cards.slice(), total: data.cards.length,
            done: 0, correct: 0, xp: 0, attempts: {},
            dueCount: data.dueCount, xpToday: data.xpToday, xpCap: data.xpDailyCap,
        };
        renderCard();
    }

    function progressHtml() {
        var pct = session.total ? Math.round(session.done / session.total * 100) : 0;
        return '<div class="rv-progress" aria-label="پیشرفت مرور">' +
            '<div class="rv-progress__bar" style="width:' + pct + '%"></div></div>' +
            '<div class="rv-progress__meta"><span>کارت ' + fa(Math.min(session.done + 1, session.total)) +
            ' از ' + fa(session.total) + '</span>' +
            '<span>⭐ +' + fa(session.xp) + ' XP</span></div>';
    }

    function renderCard(feedback) {
        var card = session.queue[0];
        if (!card) { renderSummary(); return; }
        var meta = [card.topicTitle, card.difficulty].filter(Boolean).join(' · ');
        var why = card.wrongCount > 1
            ? 'این سؤال را ' + fa(card.wrongCount) + ' بار اشتباه کرده‌ای'
            : 'از اشتباه‌های قبلی‌ات';
        var body = progressHtml() +
            '<article class="rv-card">' +
            (meta ? '<div class="rv-card__meta">' + esc(meta) + '</div>' : '') +
            '<div class="rv-card__why">🔁 ' + esc(why) + '</div>' +
            '<h3 class="rv-card__q">' + esc(card.question) + '</h3>';
        if (feedback) {
            body += feedbackHtml(feedback);
        } else if (card.options && card.options.length >= 2) {
            body += '<div class="rv-options">' + card.options.map(function (opt, i) {
                return '<button type="button" class="rv-option" data-rv-opt="' + i + '">' +
                    esc(opt) + '</button>';
            }).join('') + '</div>';
        } else {
            body += '<label class="rv-input-label" for="rv-answer">پاسخت را بنویس:</label>' +
                '<input id="rv-answer" class="rv-input" type="text" dir="auto" ' +
                'autocomplete="off" inputmode="text" placeholder="مثلاً ۹ یا -۳">' +
                '<button type="button" class="rv-btn rv-btn--primary rv-btn--block" id="rv-check">بررسی پاسخ</button>';
        }
        body += '</article>';
        shell(body);

        root.querySelectorAll('[data-rv-opt]').forEach(function (b) {
            b.addEventListener('click', function () {
                var idx = Number(b.getAttribute('data-rv-opt'));
                submitAnswer(card, { chosen: card.options[idx], chosen_index: idx }, b);
            });
        });
        var check = root.querySelector('#rv-check');
        if (check) {
            var input = root.querySelector('#rv-answer');
            var go = function () {
                var v = (input.value || '').trim();
                if (!v) { input.focus(); return; }
                submitAnswer(card, { chosen: v }, check);
            };
            check.addEventListener('click', go);
            input.addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
            input.focus();
        }
        var next = root.querySelector('#rv-next');
        if (next) next.addEventListener('click', function () { advance(feedback); });
        var selfOk = root.querySelector('#rv-self-ok');
        var selfNo = root.querySelector('#rv-self-no');
        if (selfOk) selfOk.addEventListener('click', function () {
            submitAnswer(card, { self_correct: true }, selfOk);
        });
        if (selfNo) selfNo.addEventListener('click', function () {
            submitAnswer(card, { self_correct: false }, selfNo);
        });
    }

    function feedbackHtml(fb) {
        var head = fb.correct
            ? '<div class="rv-feedback rv-feedback--ok">✅ آفرین! درست بود' +
              (fb.xpAward ? ' <b>+' + fa(fb.xpAward) + ' XP</b>' : '') + '</div>'
            : '<div class="rv-feedback rv-feedback--bad">❌ این بار نشد — اشکالی ندارد، همین مرور یعنی یادگیری</div>';
        var correct = fb.correctAnswer
            ? '<p class="rv-answer-line">پاسخ درست: <b>' + esc(fb.correctAnswer) + '</b></p>' : '';
        var expl = fb.explanation
            ? '<div class="rv-explain"><b>چرا؟</b> ' + esc(fb.explanation) + '</div>' : '';
        var when = '<p class="rv-muted">مرور بعدی این کارت: ' + esc(dueText(fb.nextDueAt)) + '</p>';
        return head + correct + expl + when +
            '<button type="button" class="rv-btn rv-btn--primary rv-btn--block" id="rv-next">کارت بعدی ←</button>';
    }

    async function submitAnswer(card, payload, btn) {
        if (btn) btn.disabled = true;
        root.querySelectorAll('.rv-option').forEach(function (b) { b.disabled = true; });
        try {
            var data = await api('/api/review/answer', {
                method: 'POST',
                body: JSON.stringify(Object.assign({ card_id: card.id }, payload)),
            });
            session.attempts[card.id] = (session.attempts[card.id] || 0) + 1;
            if (data.correct) { session.correct += 1; session.xp += data.xpAward || 0; }
            renderCard(data);
        } catch (err) {
            if (err.status === 400 && /خودت ارزیابی/.test(err.message || '')) {
                // کارت بدون پاسخ ثبت‌شده — خودارزیابی صادقانه (بدون XP)
                shell(progressHtml() + '<article class="rv-card">' +
                    '<h3 class="rv-card__q">' + esc(card.question) + '</h3>' +
                    '<p class="rv-muted">پاسخ این کارت ثبت نشده؛ صادقانه بگو بلد بودی؟</p>' +
                    '<div class="rv-selfgrade">' +
                    '<button type="button" class="rv-btn rv-btn--ok" id="rv-self-ok">✅ بلد بودم</button>' +
                    '<button type="button" class="rv-btn rv-btn--bad" id="rv-self-no">❌ بلد نبودم</button>' +
                    '</div></article>');
                root.querySelector('#rv-self-ok').addEventListener('click', function () {
                    submitAnswer(card, { self_correct: true }, this);
                });
                root.querySelector('#rv-self-no').addEventListener('click', function () {
                    submitAnswer(card, { self_correct: false }, this);
                });
                return;
            }
            if (err.status === 409) { session.queue.shift(); session.done += 1; renderCard(); return; }
            errorBox(err);
        }
    }

    function advance(fb) {
        var card = session.queue.shift();
        session.done += 1;
        // غلط = یک بار دیگر آخر همین جلسه (سرور هم فوراً سررسیدش کرده)
        if (fb && !fb.correct && (session.attempts[card.id] || 0) < 2) {
            session.queue.push(card);
            session.total += 1;
        }
        renderCard();
    }

    function renderSummary() {
        var acc = session.done ? Math.round(session.correct / session.done * 100) : 0;
        shell('<div class="rv-empty"><div class="rv-empty__icon">' +
            (acc >= 80 ? '🏆' : acc >= 50 ? '💪' : '🌱') + '</div>' +
            '<h3>مرور امروز تمام شد!</h3>' +
            '<p>' + fa(session.correct) + ' پاسخ درست از ' + fa(session.done) +
            ' تلاش (' + fa(acc) + '٪) · ⭐ +' + fa(session.xp) + ' XP</p>' +
            '<p class="rv-muted">فردا کارت‌های سررسیدشده دوباره این‌جا هستند؛ ' +
            'همین تکرار فاصله‌دار است که مطلب را ماندگار می‌کند.</p>' +
            '<button type="button" class="rv-btn rv-btn--primary" id="rv-again">بررسی صف مرور</button></div>');
        root.querySelector('#rv-again').addEventListener('click', load);
        session = null;
    }

    /* ───────── دفتر اشتباه‌ها ───────── */
    async function loadNotebook() {
        loading('دفتر اشتباه‌هایت را باز می‌کنم…');
        var data = await api('/api/review/mistakes?status=' +
            encodeURIComponent(notebookFilter) + '&limit=100');
        notebookItems = data.items || [];
        renderNotebook(data.total);
    }
    function renderNotebook(total) {
        var chips = [['all', 'همه'], ['due', 'سررسیدشده'], ['learning', 'در حال یادگیری'],
                     ['mastered', 'مسلط‌شده']].map(function (c) {
            return '<button type="button" class="rv-chip' +
                (notebookFilter === c[0] ? ' rv-chip--active' : '') +
                '" data-rv-filter="' + c[0] + '">' + c[1] + '</button>';
        }).join('');
        var list = notebookItems.length ? notebookItems.map(function (it, i) {
            var badge = it.mastered
                ? '<span class="rv-badge rv-badge--mastered">مسلط‌شده</span>'
                : it.due ? '<span class="rv-badge rv-badge--due">وقت مرور است</span>'
                : '<span class="rv-badge">مرور بعدی: ' + esc(dueText(it.dueAt)) + '</span>';
            return '<article class="rv-note">' +
                '<button type="button" class="rv-note__head" data-rv-note="' + i + '" aria-expanded="false">' +
                '<span class="rv-note__q">' + esc(it.question) + '</span>' + badge + '</button>' +
                '<div class="rv-note__detail" hidden>' +
                (it.topicTitle ? '<p class="rv-muted">مبحث: ' + esc(it.topicTitle) +
                    ' · ' + fa(it.wrongCount) + ' بار اشتباه</p>' : '') +
                (it.lastChosen ? '<p>پاسخ تو: <b class="rv-wrong">' + esc(it.lastChosen) + '</b></p>' : '') +
                (it.correctAnswer ? '<p>پاسخ درست: <b class="rv-right">' + esc(it.correctAnswer) + '</b></p>' : '') +
                (it.explanation ? '<div class="rv-explain"><b>چرا؟</b> ' + esc(it.explanation) + '</div>' : '') +
                '</div></article>';
        }).join('')
            : '<div class="rv-empty"><div class="rv-empty__icon">📓</div>' +
              '<p>این‌جا هنوز اشتباهی ثبت نشده — یا همه را مسلط شده‌ای. آفرین!</p></div>';
        shell('<div class="rv-chips">' + chips + '</div>' +
            '<p class="rv-muted">' + fa(total == null ? notebookItems.length : total) + ' کارت</p>' + list);
        root.querySelectorAll('[data-rv-filter]').forEach(function (b) {
            b.addEventListener('click', function () {
                notebookFilter = b.getAttribute('data-rv-filter');
                loadNotebook().catch(errorBox);
            });
        });
        root.querySelectorAll('[data-rv-note]').forEach(function (b) {
            b.addEventListener('click', function () {
                var detail = b.parentElement.querySelector('.rv-note__detail');
                var open = detail.hidden;
                detail.hidden = !open;
                b.setAttribute('aria-expanded', String(open));
                if (open) renderTex(detail);
            });
        });
    }

    /* ───────── تسلط من ───────── */
    async function loadMastery() {
        loading('نقشهٔ تسلطت را می‌کشم…');
        var data = await api('/api/review/mastery');
        var s = data.summary || {};
        var levelClass = { 'مسلط': 'mastered', 'در حال یادگیری': 'learning', 'شروع نشده': 'new' };
        var topics = (data.topics || []).map(function (t) {
            var pct = Math.round((t.score || 0) * 100);
            return '<article class="rv-topic">' +
                '<div class="rv-topic__head"><b>' + esc(t.title) + '</b>' +
                '<span class="rv-badge rv-badge--' + (levelClass[t.level] || 'learning') + '">' +
                esc(t.level) + '</span></div>' +
                '<div class="rv-bar"><div class="rv-bar__fill rv-bar__fill--' +
                (levelClass[t.level] || 'learning') + '" style="width:' + pct + '%"></div></div>' +
                '<p class="rv-muted">' + fa(t.attempts) + ' تلاش' +
                (t.accuracy != null ? ' · دقت ' + fa(Math.round(t.accuracy * 100)) + '٪' : '') +
                (t.dueCards ? ' · ⏰ ' + fa(t.dueCards) + ' کارت وقت مرور' : '') +
                (t.mistakeCards ? ' · 📓 ' + fa(t.mistakeCards) + ' اشتباه در دفتر' : '') +
                '</p></article>';
        }).join('');
        shell('<div class="rv-summary">' +
            '<div class="rv-stat"><b>' + fa(s.topicsMastered || 0) + '</b><span>مبحث مسلط</span></div>' +
            '<div class="rv-stat"><b>' + fa(s.topicsLearning || 0) + '</b><span>در حال یادگیری</span></div>' +
            '<div class="rv-stat"><b>' + fa(s.dueCards || 0) + '</b><span>کارت وقت مرور</span></div>' +
            '</div>' +
            (topics || '<div class="rv-empty"><div class="rv-empty__icon">🎯</div>' +
                '<p>هنوز تلاشی ثبت نشده؛ یک آزمون یا درس را تمام کن تا نقشهٔ تسلطت ساخته شود.</p></div>'));
    }

    function load() {
        if (!root) return;
        var p = tab === 'today' ? loadToday()
            : tab === 'notebook' ? loadNotebook() : loadMastery();
        p.catch(errorBox);
    }

    function initReviewPanel() {
        root = document.getElementById('review-root');
        if (!root) return;
        tab = 'today';
        session = null;
        load();
    }
    window.initReviewPanel = initReviewPanel;

    document.addEventListener('DOMContentLoaded', function () {
        if (document.getElementById('review-root')) initReviewPanel();
    });
    window.addEventListener('fx:page', function (e) {
        if (e.detail && e.detail.page === 'review') initReviewPanel();
    });
})();
