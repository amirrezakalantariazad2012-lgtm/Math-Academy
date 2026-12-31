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

  /* متن بانک: $...$ لاتک است (KaTeX اگر باشد)؛ ریاضیِ سادهٔ بدون دلار
     (مثل «720 - 585 = 135» یا «P = 2πr») هم داخل ایزولهٔ LTR می‌رود تا
     ترتیب bidi در متن فارسی به‌هم نریزد. */
  var MATH_RUN = /[0-9۰-۹٠-٩A-Za-zπθ°√∞ΔΣ∠≤≥≠≈±×÷+\-=<>^_\\|()\[\]{},.;:%/]+(?:\s+[0-9۰-۹٠-٩A-Za-zπθ°√∞ΔΣ∠≤≥≠≈±×÷+\-=<>^_\\|()\[\]{},.;:%/]+)*/g;
  function plainHtml(text) {
    if (/[\\^_]\{/.test(text)) text = latexToClean(text); /* x^{2} → x² */
    var out = '';
    var last = 0;
    var m;
    MATH_RUN.lastIndex = 0;
    while ((m = MATH_RUN.exec(text)) !== null) {
      var run = m[0];
      /* فقط ران‌هایی که واقعاً ریاضی‌اند: عملگر/حرف لاتین/نماد، یا عدد اعشاری/کسری */
      var isMath = /[A-Za-zπθ√∞ΔΣ∠≤≥≠≈×÷=+<>^_\\|]/.test(run)
        || /[0-9۰-۹]\s*[-/]\s*[0-9۰-۹]/.test(run)
        || /[0-9۰-۹]\.[0-9۰-۹]/.test(run);
      if (!isMath) continue;
      /* نشانه‌های جمله/برابریِ لبه‌ها بیرون ایزوله می‌مانند تا جای درست بنشینند */
      var lead = run.match(/^[:=;\s]+/);
      var core = lead ? run.slice(lead[0].length) : run;
      var trail = core.match(/[.,;:]+$/);
      if (trail) core = core.slice(0, -trail[0].length);
      var suffix = trail ? trail[0] : '';
      while (core.endsWith(')')
          && (core.split(')').length > core.split('(').length)) {
        core = core.slice(0, -1); suffix = ')' + suffix;
      }
      if (!core.trim()) continue;
      out += esc(text.slice(last, m.index));
      if (lead) out += esc(lead[0]);
      out += '<bdi class="ws-math" dir="ltr">' + esc(core) + '</bdi>';
      out += esc(suffix);
      last = m.index + run.length;
    }
    out += esc(text.slice(last));
    return out;
  }

  /* QA راند ۴: لاتکِ بدون دلارِ بانک سؤال (مثل \frac{8}{16}) نباید خام
     دیده شود: اگر KaTeX باشد رندر می‌شود، وگرنه به متن تمیز (۸⁄۱۶) بدل می‌شود. */
  var LATEX_SYMBOLS = {
    times: '×', div: '÷', cdot: '·', le: '≤', leq: '≤', ge: '≥', geq: '≥',
    neq: '≠', ne: '≠', approx: '≈', pm: '±', pi: 'π', theta: 'θ',
    infty: '∞', sqrt: '√', angle: '∠', degree: '°', circ: '°',
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', sum: 'Σ'
  };
  function latexToClean(s) {
    var out = String(s);
    for (var i = 0; i < 6; i++) {
      var before = out;
      out = out.replace(/\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}/g, function (_, a, b) {
        var wrap = function (v) { return /^[0-9۰-۹.]+$/.test(v.trim()) ? v.trim() : '(' + v.trim() + ')'; };
        return wrap(a) + '⁄' + wrap(b);
      });
      out = out.replace(/\\sqrt\{([^{}]*)\}/g, '√($1)');
      if (out === before) break;
    }
    out = out.replace(/\\([a-zA-Z]+)/g, function (_, name) {
      return LATEX_SYMBOLS[name] || '';
    });
    var sup = { '0':'⁰','1':'¹','2':'²','3':'³','4':'⁴','5':'⁵','6':'⁶','7':'⁷','8':'⁸','9':'⁹','-':'⁻','+':'⁺' };
    var sub = { '0':'₀','1':'₁','2':'₂','3':'₃','4':'₄','5':'₅','6':'₆','7':'₇','8':'₈','9':'₉' };
    out = out.replace(/\^\{([0-9+-]+)\}|\^([0-9+-])/g, function (_, a, b) {
      return (a || b).split('').map(function (c) { return sup[c] || c; }).join('');
    });
    out = out.replace(/_\{([0-9]+)\}|_([0-9])/g, function (_, a, b) {
      return (a || b).split('').map(function (c) { return sub[c] || c; }).join('');
    });
    return out.replace(/[{}]/g, '').replace(/\\/g, '');
  }
  var BARE_LATEX = /(\\(?:[dt]?frac|sqrt)(?:\{[^{}]*\})+|\\[a-zA-Z]+(?:\{[^{}]*\})?)/g;
  function bareLatexHtml(part) {
    if (part.indexOf('\\') < 0) return plainHtml(part);
    var out = '', last = 0, m;
    BARE_LATEX.lastIndex = 0;
    while ((m = BARE_LATEX.exec(part)) !== null) {
      out += plainHtml(part.slice(last, m.index));
      var tex = m[0];
      if (window.katex) {
        try {
          out += '<bdi class="ws-katex" dir="ltr">'
            + window.katex.renderToString(tex, { throwOnError: false }) + '</bdi>';
          last = m.index + tex.length;
          continue;
        } catch (e) { /* متن تمیز پایین */ }
      }
      out += '<bdi class="ws-math" dir="ltr">' + esc(latexToClean(tex)) + '</bdi>';
      last = m.index + tex.length;
    }
    out += plainHtml(part.slice(last));
    return out;
  }

  function mathHtml(text) {
    var parts = String(text == null ? '' : text).split('$');
    return parts.map(function (part, i) {
      if (i % 2 === 1) {
        if (window.katex) {
          try {
            return '<bdi class="ws-katex" dir="ltr">'
              + window.katex.renderToString(part, { throwOnError: false })
              + '</bdi>';
          } catch (e) { /* fall through */ }
        }
        return '<bdi class="ws-math" dir="ltr">' + esc(latexToClean(part)) + '</bdi>';
      }
      return bareLatexHtml(part);
    }).join('');
  }

  /* شمارهٔ پیشوندی بانک («۱. …» / «1) …») حذف می‌شود؛ شماره فقط یک بار،
     از خودمان، می‌آید — دیگر «۱. ۱» نداریم. */
  function stripLeadNumber(text) {
    return String(text == null ? '' : text)
      .replace(/^\s*(?:سؤال|سوال)?\s*[0-9۰-۹]+\s*[.)\-ـ:]\s*/, '');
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
      '<div class="ws-head"><h2>کاربرگ چاپی</h2>' +
      '<button type="button" class="ws-close" data-ws="close" aria-label="بستن">' +
      ((typeof window.DSIcon === 'function') ? window.DSIcon('x') : '✕') +
      '</button></div>' +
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
    var qs = data.questions.map(function (q, qi) {
      var opts = q.options.map(function (o, i) {
        return '<li><span class="ws-opt-letter">' + LETTERS[i] + ')</span>' +
          '<span class="ws-opt-text">' + mathHtml(o) + '</span></li>';
      }).join('');
      return '<li class="ws-q">' +
        '<span class="ws-q-num" aria-hidden="true">' + faNum(q.n || qi + 1) + '</span>' +
        '<div class="ws-q-main"><div class="ws-q-text">'
        + mathHtml(stripLeadNumber(q.text)) + '</div>'
        + '<ol class="ws-opts">' + opts + '</ol></div></li>';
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
      '<footer class="ws-sheet-foot">آموزشگاه ریاضی — موفق باشی!</footer>' +
    '</section>';
    if (showKey) {
      var rows = data.answer_key.map(function (a, ai) {
        return '<li class="ws-key-row">' +
          '<span class="ws-key-num">' + faNum(a.n || ai + 1) + '</span>' +
          '<div class="ws-key-main">' +
            '<p class="ws-key-answer"><span class="ws-key-letter">گزینهٔ '
              + esc(a.correct) + '</span> ' + mathHtml(a.correct_text) + '</p>' +
            (a.explanation
              ? '<div class="ws-key-expl">' + mathHtml(stripLeadNumber(a.explanation)) + '</div>' : '') +
          '</div></li>';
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
    btn.textContent = 'کاربرگ چاپی';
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

  window.WorksheetUI = { open: openOverlay, close: closeOverlay, mount: mount, mathHtml: mathHtml };
})();
