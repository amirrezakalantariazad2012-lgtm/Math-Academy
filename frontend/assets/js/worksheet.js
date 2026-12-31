/* worksheet.js — کاربرگ/آزمون چاپی (راند ۵، Stream D)
 * مکمل آزمون آنلاین: انتخاب مبحث/تعداد/سختی → برگهٔ A4 راست‌چین با
 * سربرگ نام/تاریخ/کلاس و کلید پاسخ جداگانه (قابل روشن/خاموش).
 * یکپارچه‌سازی: فقط لود این فایل + worksheet.css کافی است؛ دکمهٔ منو
 * خودش در گروه «تمرین و سنجش» تزریق می‌شود. اگر عنصری با
 * data-worksheet-root در صفحه باشد، فرم داخل همان رندر می‌شود.
 */
(function () {
  'use strict';
  if (window.__worksheetLoaded) return;
  window.__worksheetLoaded = true;

  var LETTERS = ['الف', 'ب', 'ج', 'د'];
  var state = { topics: [], gradeName: '', data: null, showKey: true };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* متن بانک: $...$ لاتک است؛ با KaTeX اگر باشد، وگرنه متن سادهٔ جهت‌دار */
  function mathHtml(text) {
    var parts = String(text == null ? '' : text).split('$');
    return parts.map(function (part, i) {
      if (i % 2 === 1) {
        if (window.katex) {
          try {
            return window.katex.renderToString(part, { throwOnError: false });
          } catch (e) { /* fall through */ }
        }
        return '<span class="ws-math" dir="ltr">' + esc(part) + '</span>';
      }
      return esc(part);
    }).join('');
  }

  function faNum(n) {
    return String(n).replace(/\d/g, function (d) { return '۰۱۲۳۴۵۶۷۸۹'[d]; });
  }

  function api(path, options) {
    return fetch(path, Object.assign({
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' }
    }, options || {})).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (body) {
        if (!r.ok || body.success === false) {
          throw new Error(body.error || 'خطایی رخ داد؛ دوباره تلاش کن.');
        }
        return body;
      });
    });
  }

  function formHtml() {
    return '' +
    '<div class="ws-panel" dir="rtl">' +
      '<div class="ws-head"><h2>🖨️ کاربرگ چاپی</h2>' +
      '<button type="button" class="ws-close" data-ws="close" aria-label="بستن">✕</button></div>' +
      '<p class="ws-sub">مبحث‌ها را انتخاب کن، برگه را بساز و چاپ بگیر. کلید پاسخ در صفحه‌ای جدا می‌آید.</p>' +
      '<div class="ws-topics" data-ws="topics"><p class="ws-loading">در حال بارگذاری مبحث‌ها…</p></div>' +
      '<div class="ws-controls">' +
        '<label>تعداد سؤال <input type="number" data-ws="count" min="1" max="50" value="10"></label>' +
        '<label>سختی <select data-ws="difficulty">' +
          '<option value="mixed">ترکیبی</option><option value="easy">آسان</option>' +
          '<option value="medium">متوسط</option><option value="hard">سخت</option>' +
        '</select></label>' +
        '<label class="ws-check"><input type="checkbox" data-ws="key" checked> کلید پاسخ هم چاپ شود</label>' +
      '</div>' +
      '<p class="ws-error" data-ws="error" hidden></p>' +
      '<div class="ws-actions">' +
        '<button type="button" class="ws-btn ws-btn--primary" data-ws="generate">ساخت کاربرگ</button>' +
        '<button type="button" class="ws-btn" data-ws="print" disabled>چاپ / ذخیرهٔ PDF</button>' +
      '</div>' +
      '<div class="ws-preview" data-ws="preview"></div>' +
    '</div>';
  }

  function sheetHtml(data, showKey) {
    var today = '';
    try {
      today = new Intl.DateTimeFormat('fa-IR').format(new Date());
    } catch (e) { today = ''; }
    var qs = data.questions.map(function (q) {
      var opts = q.options.map(function (o, i) {
        return '<li><span class="ws-opt-letter">' + LETTERS[i] + ')</span> ' +
          mathHtml(o) + '</li>';
      }).join('');
      return '<li class="ws-q"><div class="ws-q-text">' + mathHtml(q.text) +
        '</div><ol class="ws-opts">' + opts + '</ol></li>';
    }).join('');
    var html = '<section class="ws-sheet">' +
      '<header class="ws-sheet-head">' +
        '<h1>' + esc(data.title) + ' — پایهٔ ' + esc(data.grade_name) + '</h1>' +
        '<div class="ws-meta">' +
          '<span>نام و نام خانوادگی: ………………………</span>' +
          '<span>کلاس: …………</span>' +
          '<span>تاریخ: ' + esc(today) + '</span>' +
        '</div>' +
      '</header>' +
      '<ol class="ws-questions">' + qs + '</ol>' +
    '</section>';
    if (showKey) {
      var rows = data.answer_key.map(function (a) {
        return '<li><strong>' + faNum(a.n) + ' ـ ' + esc(a.correct) + ')</strong> ' +
          mathHtml(a.correct_text) +
          (a.explanation
            ? '<div class="ws-key-expl">' + mathHtml(a.explanation) + '</div>' : '') +
          '</li>';
      }).join('');
      html += '<section class="ws-sheet ws-sheet--key">' +
        '<header class="ws-sheet-head"><h1>کلید پاسخ — ' + esc(data.title) +
        '</h1></header><ol class="ws-key">' + rows + '</ol></section>';
    }
    return html;
  }

  function mount(root) {
    root.innerHTML = formHtml();
    var el = function (name) { return root.querySelector('[data-ws="' + name + '"]'); };
    var errorBox = el('error');
    function showError(msg) {
      errorBox.textContent = msg || '';
      errorBox.hidden = !msg;
    }
    el('close').addEventListener('click', closeOverlay);
    el('key').addEventListener('change', function () {
      state.showKey = el('key').checked;
      if (state.data) el('preview').innerHTML = sheetHtml(state.data, state.showKey);
    });
    el('print').addEventListener('click', function () {
      if (!state.data) return;
      var printRoot = document.getElementById('worksheet-print-root');
      if (!printRoot) {
        printRoot = document.createElement('div');
        printRoot.id = 'worksheet-print-root';
        document.body.appendChild(printRoot);
      }
      printRoot.innerHTML = sheetHtml(state.data, state.showKey);
      document.body.classList.add('ws-printing');
      window.print();
      setTimeout(function () { document.body.classList.remove('ws-printing'); }, 500);
    });
    el('generate').addEventListener('click', function () {
      showError('');
      var topicIds = Array.prototype.slice
        .call(root.querySelectorAll('input[data-ws-topic]:checked'))
        .map(function (c) { return parseInt(c.value, 10); });
      if (!topicIds.length) { showError('دست‌کم یک مبحث انتخاب کن.'); return; }
      var count = parseInt(el('count').value, 10);
      if (!(count >= 1 && count <= 50)) {
        showError('تعداد سؤال باید بین ۱ تا ۵۰ باشد.'); return;
      }
      el('generate').disabled = true;
      api('/api/worksheet/generate', {
        method: 'POST',
        body: JSON.stringify({
          topic_ids: topicIds, count: count,
          difficulty: el('difficulty').value
        })
      }).then(function (data) {
        state.data = data;
        state.showKey = el('key').checked;
        el('preview').innerHTML = sheetHtml(data, state.showKey);
        el('print').disabled = false;
      }).catch(function (e) { showError(e.message); })
        .then(function () { el('generate').disabled = false; });
    });

    api('/api/worksheet/topics').then(function (data) {
      state.topics = data.topics || [];
      state.gradeName = data.grade_name || '';
      el('topics').innerHTML = state.topics.length
        ? state.topics.map(function (t) {
            return '<label class="ws-topic"><input type="checkbox" data-ws-topic value="' +
              t.id + '"> ' + esc(t.title) +
              ' <small>(' + faNum(t.question_count) + ' سؤال)</small></label>';
          }).join('')
        : '<p class="ws-loading">مبحثی برای پایه‌ات پیدا نشد.</p>';
    }).catch(function (e) {
      el('topics').innerHTML = '';
      showError(e.message);
    });
  }

  var overlay = null;
  function openOverlay() {
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'ws-overlay';
      overlay.innerHTML = '<div class="ws-overlay-card"></div>';
      overlay.addEventListener('click', function (e) {
        if (e.target === overlay) closeOverlay();
      });
      document.body.appendChild(overlay);
    }
    overlay.hidden = false;
    mount(overlay.querySelector('.ws-overlay-card'));
  }
  function closeOverlay() { if (overlay) overlay.hidden = true; }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeOverlay();
  });
  window.addEventListener('hashchange', closeOverlay);
  document.addEventListener('click', function (e) {
    if (overlay && !overlay.hidden && e.target.closest &&
        e.target.closest('[data-page], .bottom-nav button, .menu-btn')) closeOverlay();
  }, true);

  function injectNavButton() {
    if (document.querySelector('[data-page="worksheet"]')) return;
    var group = document.querySelector('[data-menu-group="assess"]') ||
                document.querySelector('.menu-group');
    if (!group) return;
    var btn = document.createElement('button');
    btn.className = 'menu-btn';
    btn.setAttribute('data-page', 'worksheet');
    btn.textContent = '🖨️ کاربرگ چاپی';
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      openOverlay();
    }, true);
    group.appendChild(btn);
  }

  function init() {
    var root = document.querySelector('[data-worksheet-root]');
    if (root) mount(root);
    injectNavButton();
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  window.WorksheetUI = { open: openOverlay, close: closeOverlay, mount: mount };
})();
