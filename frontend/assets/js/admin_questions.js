/* ═══════════════ راند ۴۴ — بانک سوالات (پنل مدیریت) ═══════════════
 * مرور قشنگ سوالات بانک با فیلتر/جستجو/صفحه‌بندی + پیش‌نمایش شکل
 * + افزودن / ویرایش / حذف سوال
 */
(function () {
    'use strict';

    const st = {
        page: 1, perPage: 30, total: 0, q: '', topic: '', kind: '', hasFig: '',
        items: [], topics: [], editing: null, showForm: false, form: null,
    };

    function faNum(n) {
        try { return new Intl.NumberFormat('fa-IR').format(Number(n) || 0); } catch (e) { return String(n); }
    }
    function esc(s) { return String(s ?? '').replace(/</g, '&lt;'); }

    /* ═══ رندر ریشه در پنل ادمین ═══ */
    function rootEl() {
        let el = document.getElementById('admin-questions-root');
        return el;
    }

    function ensureRoot() {
        if (rootEl()) return true;
        // ساختار پنل ادمین: #adm-tabs + #adm-content (از admin.js)
        const tabsHost = document.getElementById('adm-tabs');
        if (!tabsHost) return false;
        if (!document.getElementById('admin-tab-questions')) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'adm-tab';
            b.dataset.tab = 'questions';
            b.id = 'admin-tab-questions';
            b.innerHTML = '<span class="adm-tab__ico">🧮</span>بانک سوالات';
            b.addEventListener('click', () => {
                // همان رفتار setTab ادمین: فقط این تب active
                tabsHost.querySelectorAll('.adm-tab').forEach(x => x.classList.toggle('active', x === b));
                activate();
            });
            tabsHost.appendChild(b);
        }
        const content = document.getElementById('adm-content');
        if (content && !rootEl()) {
            const el = document.createElement('div');
            el.id = 'admin-questions-root';
            content.appendChild(el);
        }
        // وقتی تب دیگری زده شد، محتوای ما پاک شود (چون adm-content را share می‌کنند)
        tabsHost.querySelectorAll('.adm-tab').forEach(t => {
            if (t.id === 'admin-tab-questions') return;
            t.addEventListener('click', () => {
                const r = rootEl();
                if (r) { r.innerHTML = ''; r.hidden = true; }
            });
        });
        return !!rootEl();
    }

    function activate() {
        if (!ensureRoot()) return;
        const r = rootEl();
        /* راند ۵ (موج ۲): محتوای تب قبلی پاک شود — قبلاً بانک سوالات زیر
           محتوای تب قبلی (مثلاً جامعه) رندر می‌شد و دو بخش روی هم می‌افتادند. */
        const content = document.getElementById('adm-content');
        if (content) {
            Array.from(content.children).forEach(ch => { if (ch !== r) ch.remove(); });
            if (r.parentElement !== content) content.appendChild(r);
        }
        r.hidden = false;
        document.getElementById('admin-tab-questions')?.scrollIntoView({ block: 'nearest', inline: 'center' });
        load();
    }

    /* ═══ API ═══ */
    async function api(url, opts) {
        const r = await fetch(url, opts);
        const d = await r.json().catch(() => ({ success: false, error: 'پاسخ نامعتبر' }));
        if (!d.success) throw new Error(d.error || 'خطا');
        return d;
    }

    async function load() {
        const r = rootEl();
        if (!r) return;
        r.innerHTML = '<div class="aqb-empty">⏳ در حال بارگذاری بانک سوالات…</div>';
        const params = new URLSearchParams({ page: st.page, per_page: st.perPage });
        if (st.q) params.set('q', st.q);
        if (st.topic) params.set('topic_id', st.topic);
        if (st.kind) params.set('kind', st.kind);
        if (st.hasFig) params.set('has_figure', st.hasFig);
        try {
            const d = await api('/api/admin/questions?' + params);
            st.items = d.items || [];
            st.total = d.total || 0;
            st.topics = d.topics || [];
            // اگر فرم باز است، مقادیر فعلی‌اش را قبل از بازسازی نگه دار
            if (st.showForm) snapshotForm();
            renderList();
            if (st.showForm) renderForm();
        } catch (e) {
            r.innerHTML = '<div class="aqb-empty">❌ ' + esc(e.message) + '</div>';
        }
    }

    /* ═══ لیست ═══ */
    function renderList() {
        const r = rootEl();
        const pages = Math.max(1, Math.ceil(st.total / st.perPage));
        const topicOpts = ['<option value="">همهٔ مباحث</option>']
            .concat(st.topics.map(t => `<option value="${t.id}" ${String(st.topic) === String(t.id) ? 'selected' : ''}>${esc(t.title)}</option>`)).join('');
        r.innerHTML = `
        <div class="aqb">
            <div class="aqb-toolbar">
                <input type="search" id="aqb-q" placeholder="🔍 جستجو در متن سوالات…" value="${esc(st.q)}">
                <select id="aqb-topic">${topicOpts}</select>
                <select id="aqb-kind">
                    <option value="">همهٔ انواع</option>
                    <option value="choice" ${st.kind === 'choice' ? 'selected' : ''}>چهارگزینه‌ای</option>
                    <option value="numeric" ${st.kind === 'numeric' ? 'selected' : ''}>عددی</option>
                </select>
                <select id="aqb-fig">
                    <option value="">همهٔ سوالات</option>
                    <option value="1" ${st.hasFig === '1' ? 'selected' : ''}>فقط شکل‌دار</option>
                    <option value="0" ${st.hasFig === '0' ? 'selected' : ''}>فقط بدون شکل</option>
                </select>
                <button type="button" class="aqb-btn" id="aqb-add">➕ افزودن سوال</button>
                <span class="aqb-count">📚 ${faNum(st.total)} سوال</span>
            </div>
            <div class="aqb-list" id="aqb-list"></div>
            <div class="aqb-pager">
                <button type="button" class="aqb-mini" id="aqb-prev" ${st.page <= 1 ? 'disabled' : ''}>→ قبلی</button>
                <span>صفحهٔ ${faNum(st.page)} از ${faNum(pages)}</span>
                <button type="button" class="aqb-mini" id="aqb-next" ${st.page >= pages ? 'disabled' : ''}>بعدی ←</button>
            </div>
            <div id="aqb-form-host"></div>
        </div>`;
        // رویدادها
        const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
        r.querySelector('#aqb-q').addEventListener('input', debounce(e => { st.q = e.target.value.trim(); st.page = 1; load(); }, 450));
        r.querySelector('#aqb-topic').addEventListener('change', e => { st.topic = e.target.value; st.page = 1; load(); });
        r.querySelector('#aqb-kind').addEventListener('change', e => { st.kind = e.target.value; st.page = 1; load(); });
        r.querySelector('#aqb-fig').addEventListener('change', e => { st.hasFig = e.target.value; st.page = 1; load(); });
        r.querySelector('#aqb-add').addEventListener('click', () => { st.editing = null; st.showForm = true; st.form = null; renderForm(); });
        r.querySelector('#aqb-prev').addEventListener('click', () => { if (st.page > 1) { st.page--; load(); } });
        r.querySelector('#aqb-next').addEventListener('click', () => { if (st.page < pages) { st.page++; load(); } });
        renderCards();
    }

    function renderCards() {
        const listEl = rootEl()?.querySelector('#aqb-list');
        if (!listEl) return;
        if (!st.items.length) {
            listEl.innerHTML = '<div class="aqb-empty">سوالی با این فیلترها پیدا نشد.</div>';
            return;
        }
        listEl.innerHTML = st.items.map(it => {
            const topic = st.topics.find(t => String(t.id) === String(it.topic_id));
            const isNumeric = it.kind === 'numeric';
            const opts = Array.isArray(it.options) ? it.options : [];
            const optHtml = isNumeric
                ? `<span class="aqb-chip aqb-chip--num">پاسخ عددی: ${esc(it.correct)}</span>`
                : opts.map((o, i) => {
                    const letter = ['الف', 'ب', 'ج', 'د'][i] || String(i + 1);
                    const isCorrect = String(it.correct) === letter || String(it.correct) === String(i);
                    return `<span class="aqb-opt ${isCorrect ? 'aqb-opt--correct' : ''}">${letter}) ${esc(String(o).replace(/^(?:الف|ب|ج|د)\s*\)/, '').trim())}${isCorrect ? ' ✓' : ''}</span>`;
                }).join('');
            return `
            <div class="aqb-card" data-id="${it.id}">
                <div class="aqb-card-head">
                    <span class="aqb-id">#${faNum(it.id)}</span>
                    <span class="aqb-chip">${esc(topic ? topic.title : 'مبحث ' + it.topic_id)}</span>
                    <span class="aqb-chip">${esc(it.difficulty || '')}</span>
                    ${it.has_figure ? '<span class="aqb-chip aqb-chip--fig">📐 شکل‌دار</span>' : ''}
                    ${isNumeric ? '<span class="aqb-chip aqb-chip--num">🔢 عددی</span>' : ''}
                </div>
                <div class="aqb-card-text">${esc(it.text)}</div>
                <div class="aqb-card-opts">${optHtml}</div>
                <div class="aqb-fig" data-qid="${it.id}"></div>
                <div class="aqb-card-actions">
                    <button type="button" class="aqb-mini" data-act="view">👁️ شکل و توضیح</button>
                    <button type="button" class="aqb-mini" data-act="edit">✏️ ویرایش</button>
                    <button type="button" class="aqb-mini" data-act="del">🗑️ حذف</button>
                </div>
            </div>`;
        }).join('');
        // اکشن‌ها
        listEl.querySelectorAll('.aqb-card').forEach(card => {
            const id = Number(card.dataset.id);
            card.querySelectorAll('[data-act]').forEach(btn => {
                btn.addEventListener('click', async (ev) => {
                    ev.stopPropagation();
                    const act = btn.dataset.act;
                    if (act === 'view') toggleFig(card, id);
                    else if (act === 'edit') openEdit(id);
                    else if (act === 'del') del(id, card);
                });
            });
        });
    }

    /* شکل: lazy بارگذاری فقط وقتی «شکل و توضیح» زده شد */
    async function toggleFig(card, id) {
        const box = card.querySelector('.aqb-fig');
        if (!box) return;
        if (box.innerHTML) { box.innerHTML = ''; return; }
        box.innerHTML = '<small>⏳ …</small>';
        try {
            const d = await api('/api/admin/questions/' + id);
            const q = d.question || {};
            let html = '';
            if (q.figure && window.GeoFigure) {
                const holder = document.createElement('div');
                try { window.GeoFigure.render(holder, q.figure); html += holder.innerHTML; } catch (e) { /* بدون شکل */ }
            }
            html += (q.hint ? `<div class="qhd-expl">💡 راهنما: ${esc(q.hint)}</div>` : '')
                  + (q.explanation ? `<div class="qhd-expl">📖 پاسخ: ${esc(q.explanation)}</div>` : '');
            box.innerHTML = html || '<small>—</small>';
        } catch (e) {
            box.innerHTML = '<small>❌ ' + esc(e.message) + '</small>';
        }
    }

    async function openEdit(id) {
        try {
            const d = await api('/api/admin/questions/' + id);
            st.editing = d.question;
            st.showForm = true;
            st.form = null;
            renderForm();
            rootEl()?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (e) { if (typeof showAppAlert === 'function') showAppAlert(e.message, 'بانک سوالات', 'error'); }
    }

    async function del(id, card) {
        if (!(await showAppConfirm('این سوال برای همیشه حذف شود؟ (#' + faNum(id) + ')', 'حذف سوال'))) return;
        try {
            await api('/api/admin/questions/' + id, { method: 'DELETE' });
            card.style.opacity = '.35';
            card.querySelectorAll('button').forEach(b => b.disabled = true);
            st.total = Math.max(0, st.total - 1);
            const cnt = rootEl()?.querySelector('.aqb-count');
            if (cnt) cnt.textContent = '📚 ' + faNum(st.total) + ' سوال';
        } catch (e) { if (typeof showAppAlert === 'function') showAppAlert('حذف نشد: ' + e.message, 'بانک سوالات', 'error'); }
    }

    /* ═══ فرم افزودن/ویرایش ═══ */
    function snapshotForm() {
        const host = rootEl()?.querySelector('#aqb-form');
        if (!host) return;
        st.form = {
            text: host.querySelector('#aqf-text')?.value || '',
            topic: host.querySelector('#aqf-topic')?.value || '',
            diff: host.querySelector('#aqf-diff')?.value || 'متوسط',
            type: host.querySelector('#aqf-type')?.value || 'choice',
            opts: [...host.querySelectorAll('[data-opt]')].map(i => i.value),
            correct: host.querySelector('input[name=aqf-correct]:checked')?.value ?? null,
            answer: host.querySelector('#aqf-answer')?.value || '',
            expl: host.querySelector('#aqf-expl')?.value || '',
            hint: host.querySelector('#aqf-hint')?.value || '',
        };
    }

    function renderForm() {
        const host = rootEl()?.querySelector('#aqb-form-host');
        if (!host) return;
        if (!st.showForm) { host.innerHTML = ''; return; }
        const f = st.form || {};
        const q = st.editing || {};
        const isNumeric = (f.type || (st.editing ? q.kind : '')) === 'numeric';
        const opts = (Array.isArray(f.opts) && f.opts.length) ? f.opts : (Array.isArray(q.options) ? q.options : ['', '', '', '']);
        const topicOpts = ['<option value="">— انتخاب مبحث —</option>']
            .concat(st.topics.map(t => `<option value="${t.id}" ${String(f.topic ?? q.topic_id) === String(t.id) ? 'selected' : ''}>${esc(t.title)}</option>`)).join('');
        host.innerHTML = `
        <div class="aqb-form" id="aqb-form">
            <h4>${st.editing ? '✏️ ویرایش سوال #' + faNum(q.id) : '➕ افزودن سوال جدید'}</h4>
            <div>
                <label>متن سوال *</label>
                <textarea id="aqf-text">${esc(f.text ?? q.text ?? '')}</textarea>
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap">
                <div style="flex:1;min-width:150px">
                    <label>مبحث *</label>
                    <select id="aqf-topic">${topicOpts}</select>
                </div>
                <div style="min-width:110px">
                    <label>سطح</label>
                    <select id="aqf-diff">
                        ${['آسان', 'متوسط', 'سخت'].map(d => `<option ${(f.diff || q.difficulty) === d ? 'selected' : ''}>${d}</option>`).join('')}
                    </select>
                </div>
                <div style="min-width:110px">
                    <label>نوع</label>
                    <select id="aqf-type">
                        <option value="choice" ${(f.type || (!isNumeric ? 'choice' : '')) === 'choice' ? 'selected' : ''}>چهارگزینه‌ای</option>
                        <option value="numeric" ${isNumeric ? 'selected' : ''}>عددی</option>
                    </select>
                </div>
            </div>
            <div id="aqf-opts">
                <label>گزینه‌ها (گزینهٔ درست را علامت بزنید)</label>
                <div class="aqb-opts-editor">
                    ${opts.map((o, i) => `
                    <div class="aqb-opt-row">
                        <input type="radio" name="aqf-correct" value="${i}" ${(f.correct !== null && f.correct !== undefined ? String(f.correct) : String(q.correct)) === String(i) ? 'checked' : ''}>
                        <input type="text" data-opt="${i}" value="${esc(o)}" placeholder="گزینهٔ ${faNum(i + 1)}">
                    </div>`).join('')}
                </div>
            </div>
            <div id="aqf-num" ${isNumeric ? '' : 'hidden'}>
                <label>پاسخ عددی (فقط عدد)</label>
                <input type="text" id="aqf-answer" value="${esc(f.answer ?? (isNumeric ? (q.correct ?? '') : ''))}" placeholder="مثلاً ۴۰">
            </div>
            <div>
                <label>توضیح پاسخ</label>
                <textarea id="aqf-expl">${esc(f.expl ?? q.explanation ?? '')}</textarea>
            </div>
            <div>
                <label>راهنما (اختیاری)</label>
                <input type="text" id="aqf-hint" value="${esc(f.hint ?? q.hint ?? '')}">
            </div>
            <div class="aqb-form-actions">
                <button type="button" class="aqb-btn" id="aqf-save">💾 ذخیره</button>
                <button type="button" class="aqb-btn aqb-btn--ghost" id="aqf-cancel">انصراف</button>
                ${st.editing ? '' : '<small style="opacity:.65;align-self:center">سوالهای شکل‌دار را می‌توانید بعداً با ویرایش کامل کنید.</small>'}
            </div>
        </div>`;
        const typeSel = host.querySelector('#aqf-type');
        typeSel.addEventListener('change', () => {
            host.querySelector('#aqf-opts').hidden = typeSel.value === 'numeric';
            host.querySelector('#aqf-num').hidden = typeSel.value !== 'numeric';
        });
        host.querySelector('#aqf-cancel').addEventListener('click', () => { st.showForm = false; st.editing = null; renderForm(); });
        host.querySelector('#aqf-save').addEventListener('click', save);
        host.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    async function save() {
        const host = rootEl()?.querySelector('#aqb-form');
        if (!host) return;
        const type = host.querySelector('#aqf-type').value;
        const payload = {
            text: host.querySelector('#aqf-text').value.trim(),
            topic_id: Number(host.querySelector('#aqf-topic').value || 0),
            difficulty: host.querySelector('#aqf-diff').value,
            qtype: type,
            kind: type === 'numeric' ? 'numeric' : '',
            explanation: host.querySelector('#aqf-expl').value.trim(),
            hint: host.querySelector('#aqf-hint').value.trim(),
            options: [],
            correct: null,
            figure: st.editing ? (st.editing.figure || null) : null,
        };
        if (type === 'numeric') {
            payload.correct = host.querySelector('#aqf-answer').value.trim();
        } else {
            const opts = [...host.querySelectorAll('[data-opt]')].map(i => i.value.trim()).filter(Boolean);
            const ci = host.querySelector('input[name=aqf-correct]:checked');
            payload.options = opts;
            payload.correct = ci ? Number(ci.value) : null;
        }
        try {
            if (st.editing) {
                payload.learning_objective = st.editing.learning_objective || 'ویرایش‌شده توسط مدیر';
                await api('/api/admin/questions/' + st.editing.id, {
                    method: 'PUT', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                });
            } else {
                await api('/api/admin/questions', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload),
                });
            }
            st.showForm = false; st.editing = null;
            renderForm();
            load();
        } catch (e) {
            if (typeof showAppAlert === 'function') showAppAlert('ذخیره نشد: ' + e.message, 'بانک سوالات', 'error');
        }
    }

    /* ═══ init: صبر تا پنل ادمین ساخته شود ═══ */
    let tries = 0;
    function tryInit() {
        if (window.__aqbInit) return;
        const tabs = document.getElementById('adm-tabs');
        if (tabs) {
            window.__aqbInit = 'done';
            ensureRoot();
            return;
        }
        if (tries++ < 40) setTimeout(tryInit, 500);  // تا ۲۰ ثانیه
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tryInit);
    else tryInit();
    /* اگر پنل ادمین بعداً mount شود (SPA)، دوباره تلاش کن */
    const mo = new MutationObserver(() => {
        /* پنل ادمین در هر ورود از نو ساخته می‌شود؛ تب سوالات باید دوباره بیاید */
        if (document.getElementById('adm-tabs') && !document.getElementById('admin-tab-questions')) {
            window.__aqbInit = null;
            tries = 0; tryInit();
        }
    });
    mo.observe(document.body, { childList: true, subtree: true });
    window.AdminQuestionsBank = { activate };
})();
