/* ═══════════════════════════════════════════════════════════════
   راند ۴ — مدرسهٔ آنلاین (LMS): معلم‌ها، کلاس‌ها، تکلیف، نمره، گزارش
   ورودی‌ها:
     window.mountAdminLms(el)  ← تب «مدرسه و معلم‌ها» در پنل مدیریت
     window.initLmsPanel(el?)  ← صفحهٔ مدرسه (معلم/دانش‌آموز/ادمین)
   هویت و نقش فقط از سرور (/api/lms/me)؛ هیچ دادهٔ حساسی در کلاینت نیست.
   ═══════════════════════════════════════════════════════════════ */
(() => {
    'use strict';
    const FA = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
    const fa = n => String(n ?? '').replace(/\d/g, d => FA[+d]);
    const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const faDate = iso => {
        if (!iso) return '—';
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return esc(iso);
        try {
            return fa(d.toLocaleDateString('fa-IR')) + '، ساعت ' +
                fa(d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }));
        } catch { return fa(iso.slice(0, 16).replace('T', ' ')); }
    };
    const KIND = { homework: 'تکلیف', quiz: 'آزمونک', lesson: 'درس', exam: 'امتحان' };
    const STATUS = {
        submitted: ['⏳ در انتظار نمره', 'amber'], graded: ['✅ نمره گرفته', 'brand'],
        returned: ['↩️ برگشت برای اصلاح', 'red'],
    };

    async function api(path, opts = {}) {
        const res = await fetch(path, {
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            ...opts,
            body: opts.body ? JSON.stringify(opts.body) : undefined,
        });
        let data = null;
        try { data = await res.json(); } catch { /* noop */ }
        if (!res.ok || (data && data.success === false)) {
            throw new Error((data && data.error) || `خطای سرور (${fa(res.status)})`);
        }
        return data || {};
    }
    const post = (p, body) => api(p, { method: 'POST', body: body || {} });
    async function askConfirm(msg, title) {
        if (typeof showAppConfirm === 'function') return showAppConfirm(msg, title || 'تأیید');
        return true;
    }
    const isOverdue = a => a.due_at && new Date(a.due_at).getTime() < Date.now();
    function downloadCsv(rows, name) {
        const csv = rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
        a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
    }

    function toast(root, msg, isErr) {
        const box = root.querySelector('.lms-msg');
        if (box) {
            box.innerHTML = `<div class="${isErr ? 'lms-err' : 'lms-ok'}" role="status">${esc(msg)}</div>`;
            const r = box.getBoundingClientRect();
            if (r.top < 0 || r.bottom > window.innerHeight) {
                box.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
            setTimeout(() => { box.innerHTML = ''; }, 7000);
        }
    }
    const val = (root, id) => (root.querySelector('#' + id) || {}).value?.trim() || '';
    const field = (id, label, inner) =>
        `<label class="lms-field">${label}${inner.replace('__ID__', id)}</label>`;
    const inp = (ph, type = 'text', extra = '') =>
        `<input id="__ID__" type="${type}" placeholder="${ph}" ${extra}>`;

    /* ─── رندر اصلی ─── */
    async function render(root, adminMode) {
        root.innerHTML = `<div class="lms-root"><div class="lms-msg"></div>
            <div class="lms-loading">در حال بارگذاری مدرسهٔ آنلاین…</div></div>`;
        let me;
        try { me = await api('/api/lms/me'); } catch (e) {
            root.querySelector('.lms-root').innerHTML =
                `<div class="lms-empty"><div class="big">🏫</div>${esc(e.message)}</div>`;
            return;
        }
        const role = me.role;
        const tabs = [];
        if (role === 'admin') tabs.push(['teachers', '👩‍🏫 معلم‌ها'], ['overview', '📊 نمای کلی']);
        tabs.push(['classes', role === 'student' ? '🏫 کلاس‌های من' : '🏫 کلاس‌ها']);
        if (role === 'student') tabs.push(['myhw', '📝 تکلیف‌های من']);
        if (role !== 'student') tabs.push(['grading', '✏️ تصحیح و نمره']);
        const start = adminMode && role === 'admin' ? 'teachers' : tabs[0][0];
        root.innerHTML = `<div class="lms-root">
            <div class="lms-hero"><h2>🏫 مدرسهٔ آنلاین</h2>
            <p>${role === 'admin' ? 'تعریف معلم، ساخت کلاس و نظارت بر آموزش'
                : role === 'teacher' ? 'کلاس‌های تو، تکلیف‌گذاری، تصحیح و گزارش پیشرفت'
                : 'کلاس‌ها، تکلیف‌ها، اطلاعیه‌ها و برنامهٔ جلسات تو'} — ${esc(me.user.fullname)}</p></div>
            <div class="lms-msg"></div>
            <div class="lms-tabs">${tabs.map(([id, label]) =>
                `<button class="lms-tab${id === start ? ' active' : ''}" data-lms-tab="${id}">${label}</button>`).join('')}</div>
            <div class="lms-body"></div></div>`;
        const body = root.querySelector('.lms-body');
        const show = tab => {
            root.querySelectorAll('[data-lms-tab]').forEach(b =>
                b.classList.toggle('active', b.dataset.lmsTab === tab));
            body.innerHTML = '<div class="lms-loading">در حال بارگذاری…</div>';
            const fn = { teachers: viewTeachers, overview: viewOverview,
                classes: viewClasses, myhw: viewMyHomework, grading: viewGrading }[tab];
            fn(root, body, role).catch(e => {
                body.innerHTML = `<div class="lms-err">${esc(e.message)}</div>`;
            });
        };
        root.querySelectorAll('[data-lms-tab]').forEach(b =>
            b.addEventListener('click', () => show(b.dataset.lmsTab)));
        root._lmsShow = show;
        show(start);
    }

    /* ─── ادمین: معلم‌ها ─── */
    async function viewTeachers(root, body) {
        const { teachers } = await api('/api/lms/admin/teachers');
        body.innerHTML = `
        <form class="lms-form" id="lms-new-teacher"><h3>➕ تعریف معلم جدید</h3>
          <div class="lms-fields">
            ${field('lt-fullname', 'نام و نام خانوادگی', inp('مثلاً سارا محمدی'))}
            ${field('lt-username', 'نام کاربری (انگلیسی)', inp('sara.math', 'text', 'dir="ltr"'))}
            ${field('lt-password', 'رمز عبور (دست‌کم ۸ نویسه)', inp('••••••••', 'password', 'dir="ltr"'))}
            ${field('lt-grade', 'پایهٔ اصلی', `<select id="__ID__">
                <option value="7">هفتم</option><option value="8" selected>هشتم</option>
                <option value="9">نهم</option></select>`)}
            ${field('lt-subject', 'درس / تخصص', inp('ریاضی'))}
            ${field('lt-existing', 'یا ارتقای کاربر موجود (نام کاربری)', inp('username', 'text', 'dir="ltr"'))}
          </div>
          <div class="lms-row"><button class="lms-btn lms-btn--primary" type="submit">ساخت حساب معلم</button>
          <span style="color:var(--ds-ink-3);font-size:12.5px">اگر «ارتقای کاربر موجود» پر شود، حساب تازه ساخته نمی‌شود.</span></div>
        </form>
        <h3 class="lms-section-title">معلم‌های مدرسه (${fa(teachers.length)})</h3>
        ${teachers.length > 3 ? `<div class="lms-row" style="margin:0 0 10px">
          <input id="lt-search" type="search" placeholder="جست‌وجوی معلم (نام، نام کاربری، درس)…"
            aria-label="جست‌وجوی معلم" style="flex:1;min-height:44px;padding:9px 14px;border-radius:99px;
            border:1px solid var(--ds-line-strong);background:var(--ds-bg);color:var(--ds-ink);font-family:inherit">
        </div>` : ''}
        ${teachers.length ? `<div class="lms-table-wrap"><table class="lms-table">
          <thead><tr><th>معلم</th><th>نام کاربری</th><th>درس</th><th>کلاس‌ها</th><th>وضعیت</th><th>عملیات</th></tr></thead>
          <tbody>${teachers.map(t => `<tr>
            <td><b>${esc(t.fullname)}</b></td><td dir="ltr">${esc(t.username)}</td>
            <td>${esc(t.subject || '—')}</td><td>${fa(t.class_count)}</td>
            <td>${t.is_active ? '<span class="lms-chip lms-chip--brand">فعال</span>'
                               : '<span class="lms-chip lms-chip--red">غیرفعال</span>'}</td>
            <td><div class="lms-row" style="margin:0">
              ${t.is_active
                ? `<button class="lms-btn lms-btn--sm lms-btn--danger" data-tact="deactivate" data-id="${t.id}">غیرفعال‌کردن</button>`
                : `<button class="lms-btn lms-btn--sm" data-tact="activate" data-id="${t.id}">فعال‌کردن</button>`}
              <button class="lms-btn lms-btn--sm" data-tact="reset-password" data-id="${t.id}">ریست رمز</button>
              <button class="lms-btn lms-btn--sm lms-btn--danger" data-tact="demote" data-id="${t.id}">حذف نقش معلم</button>
            </div></td></tr>`).join('')}</tbody></table></div>`
        : '<div class="lms-empty"><div class="big">👩‍🏫</div>هنوز معلمی تعریف نشده؛ از فرم بالا اولین معلم را بساز.</div>'}`;
        body.querySelector('#lms-new-teacher').addEventListener('submit', async ev => {
            ev.preventDefault();
            try {
                const existing = val(body, 'lt-existing');
                await post('/api/lms/admin/teachers', existing
                    ? { existing_username: existing, subject: val(body, 'lt-subject') }
                    : { fullname: val(body, 'lt-fullname'), username: val(body, 'lt-username'),
                        password: val(body, 'lt-password'), grade: val(body, 'lt-grade'),
                        subject: val(body, 'lt-subject') });
                toast(root, 'حساب معلم ساخته شد ✅');
                viewTeachers(root, body);
            } catch (e) { toast(root, e.message, true); }
        });
        const tSearch = body.querySelector('#lt-search');
        if (tSearch) tSearch.addEventListener('input', () => {
            const q = tSearch.value.trim().toLowerCase();
            body.querySelectorAll('.lms-table tbody tr').forEach(tr => {
                tr.style.display = !q || tr.textContent.toLowerCase().includes(q) ? '' : 'none';
            });
        });
        body.querySelectorAll('[data-tact]').forEach(btn =>
            btn.addEventListener('click', async () => {
                const act = btn.dataset.tact;
                const msgs = {
                    deactivate: 'این معلم غیرفعال شود؟ دیگر نمی‌تواند وارد پنل معلم شود.',
                    'reset-password': 'رمز معلم ریست شود؟ رمز موقت تازه ساخته می‌شود.',
                    demote: 'نقش معلم از این کاربر گرفته شود؟ حساب او به دانش‌آموز برمی‌گردد.',
                };
                if (msgs[act] && !(await askConfirm(msgs[act], 'مدیریت معلم'))) return;
                btn.disabled = true;
                try {
                    const r = await post(`/api/lms/admin/teachers/${btn.dataset.id}/${act}`);
                    toast(root, r.temp_password
                        ? `رمز موقت جدید: ${r.temp_password} — همین حالا به معلم تحویل بده`
                        : 'انجام شد ✅');
                    viewTeachers(root, body);
                } catch (e) { btn.disabled = false; toast(root, e.message, true); }
            }));
    }

    async function viewOverview(root, body) {
        const { stats, classes } = await api('/api/lms/admin/overview');
        const cards = [['معلم', stats.teachers], ['معلم فعال', stats.teachers_active],
            ['کلاس فعال', stats.classes], ['دانش‌آموز عضو', stats.students_enrolled],
            ['تکلیف', stats.assignments], ['تحویل', stats.submissions],
            ['در انتظار نمره', stats.pending_grading], ['جلسهٔ برنامه‌ریزی‌شده', stats.sessions]];
        body.innerHTML = `<div class="lms-stats">${cards.map(([l, n]) =>
            `<div class="lms-stat"><b>${fa(n)}</b><span>${l}</span></div>`).join('')}</div>
            <div class="lms-row" style="margin:0 0 6px">
              ${stats.pending_grading ? `<button class="lms-btn lms-btn--primary" id="lms-ov-grading">
                ✏️ ${fa(stats.pending_grading)} تحویل در انتظار نمره — برو به تصحیح</button>` : ''}
              <button class="lms-btn" id="lms-ov-export">⬇️ خروجی کلاس‌ها (CSV)</button>
            </div>
            <h3 class="lms-section-title">همهٔ کلاس‌ها</h3>${classCards(classes)}`;
        bindClassCards(root, body, 'admin');
        body.querySelector('#lms-ov-grading')?.addEventListener('click', () => root._lmsShow('grading'));
        body.querySelector('#lms-ov-export')?.addEventListener('click', () => {
            downloadCsv([['کلاس', 'پایه', 'درس', 'دانش‌آموز', 'تکلیف', 'معلم‌ها', 'فعال'],
                ...classes.map(c => [c.name, c.grade, c.subject || '', c.student_count,
                    c.assignment_count, (c.teachers || []).map(t => t.fullname).join('، '),
                    c.active ? 'بله' : 'خیر'])], 'classes');
            toast(root, 'خروجی کلاس‌ها آماده شد ⬇️');
        });
    }

    /* ─── کلاس‌ها ─── */
    function classCards(classes) {
        if (!classes.length) return '<div class="lms-empty"><div class="big">🏫</div>هنوز کلاسی نیست.</div>';
        return `<div class="lms-grid">${classes.map(c => `<div class="lms-card">
            <h3>${esc(c.name)} ${c.active ? '' : '<span class="lms-chip lms-chip--red">بایگانی</span>'}</h3>
            <p>${esc(c.description || '')}</p>
            <div class="lms-meta">
              <span class="lms-chip lms-chip--sky">پایهٔ ${fa(c.grade)}</span>
              <span class="lms-chip">${esc(c.subject || 'ریاضی')}</span>
              <span class="lms-chip">👥 ${fa(c.student_count)} دانش‌آموز</span>
              <span class="lms-chip">📝 ${fa(c.assignment_count)} تکلیف</span>
              ${c.teachers.map(t => `<span class="lms-chip lms-chip--brand">👩‍🏫 ${esc(t.fullname)}</span>`).join('')}
              ${c.code ? `<span class="lms-code" title="کد ورود دانش‌آموز">${esc(c.code)}</span>` : ''}
            </div>
            <div class="lms-row"><button class="lms-btn lms-btn--primary lms-btn--sm"
              data-open-class="${c.id}">بازکردن کلاس</button>
              ${c.code ? `<button class="lms-btn lms-btn--sm" data-copy-code="${esc(c.code)}">📋 کپی کد ورود</button>` : ''}
            </div>
          </div>`).join('')}</div>`;
    }
    function bindClassCards(root, body, role) {
        body.querySelectorAll('[data-open-class]').forEach(b =>
            b.addEventListener('click', () => viewClass(root, body, +b.dataset.openClass, role)));
        body.querySelectorAll('[data-copy-code]').forEach(b =>
            b.addEventListener('click', async () => {
                try {
                    await navigator.clipboard.writeText(b.dataset.copyCode);
                    toast(root, `کد ورود «${b.dataset.copyCode}» کپی شد 📋`);
                } catch { toast(root, `کد ورود: ${b.dataset.copyCode}`); }
            }));
    }

    async function viewClasses(root, body, role) {
        const { classes } = await api('/api/lms/classes');
        let dashHtml = '';
        if (role !== 'student') {
            try {
                const d = await api('/api/lms/teacher/dashboard');
                dashHtml = `<div class="lms-stats">
                    <div class="lms-stat"><b>${fa(d.classes.length)}</b><span>کلاس</span></div>
                    <div class="lms-stat"><b>${fa(d.students_total ?? 0)}</b><span>دانش‌آموز</span></div>
                    <div class="lms-stat"><b>${fa(d.pending_grading)}</b><span>در انتظار نمره</span></div>
                    <div class="lms-stat"><b>${fa(d.overdue_assignments ?? 0)}</b><span>تکلیف سررسیدگذشته</span></div>
                  </div>
                  ${d.pending_grading ? `<div class="lms-row" style="margin:0 0 12px">
                    <button class="lms-btn lms-btn--primary" id="lms-dash-grading">✏️ تصحیح تحویل‌های در انتظار</button></div>` : ''}
                  ${(d.upcoming_sessions || []).length ? `<h3 class="lms-section-title">🗓️ جلسه‌های پیش‌رو</h3>
                    <div class="lms-meta">${d.upcoming_sessions.map(x =>
                        `<span class="lms-chip lms-chip--sky">${esc(x.title)} — ${esc(x.class_name)} · ${faDate(x.starts_at)}</span>`).join('')}</div>` : ''}`;
            } catch { dashHtml = ''; }
        }
        let head = '';
        if (role === 'student') {
            head = `<form class="lms-form" id="lms-join"><h3>🔑 پیوستن به کلاس با کد</h3>
              <div class="lms-row" style="margin:0">
                <input id="lj-code" dir="ltr" placeholder="ABC123" maxlength="12"
                  style="font-family:inherit;padding:9px 12px;border:1px solid var(--ds-line-strong);
                  border-radius:var(--ds-r-sm);background:var(--ds-bg);color:var(--ds-ink);letter-spacing:2px">
                <button class="lms-btn lms-btn--primary" type="submit">پیوستن</button></div></form>`;
        } else {
            let teacherField = '';
            if (role === 'admin') {
                const { teachers } = await api('/api/lms/admin/teachers');
                teacherField = field('lc-teacher', 'معلم کلاس', `<select id="__ID__">
                    <option value="">— بعداً تعیین می‌شود —</option>
                    ${teachers.filter(t => t.is_active).map(t =>
                        `<option value="${t.id}">${esc(t.fullname)} (${esc(t.username)})</option>`).join('')}
                    </select>`);
            }
            head = `<form class="lms-form" id="lms-new-class"><h3>➕ ساخت کلاس جدید</h3>
              <div class="lms-fields">
                ${field('lc-name', 'نام کلاس', inp('مثلاً ریاضی هشتم — گروه الف'))}
                ${field('lc-grade', 'پایه', `<select id="__ID__"><option value="7">هفتم</option>
                    <option value="8" selected>هشتم</option><option value="9">نهم</option></select>`)}
                ${field('lc-subject', 'درس', inp('ریاضی'))}
                ${teacherField}
                ${field('lc-desc', 'توضیح', inp('توضیح کوتاه کلاس'))}
              </div>
              <div class="lms-row"><button class="lms-btn lms-btn--primary" type="submit">ساخت کلاس و گرفتن کد ورود</button></div>
            </form>`;
        }
        body.innerHTML = dashHtml + head +
            (classes.length > 3 ? `<div class="lms-row" style="margin:0 0 12px">
              <input id="lc-search" type="search" placeholder="جست‌وجوی کلاس…"
                aria-label="جست‌وجوی کلاس" style="flex:1;min-height:44px;padding:9px 14px;border-radius:99px;
                border:1px solid var(--ds-line-strong);background:var(--ds-bg);color:var(--ds-ink);font-family:inherit">
            </div>` : '') + classCards(classes);
        body.querySelector('#lms-dash-grading')?.addEventListener('click', () => root._lmsShow('grading'));
        const cSearch = body.querySelector('#lc-search');
        if (cSearch) cSearch.addEventListener('input', () => {
            const q = cSearch.value.trim().toLowerCase();
            body.querySelectorAll('.lms-grid .lms-card').forEach(card => {
                card.style.display = !q || card.textContent.toLowerCase().includes(q) ? '' : 'none';
            });
        });
        bindClassCards(root, body, role);
        const join = body.querySelector('#lms-join');
        if (join) join.addEventListener('submit', async ev => {
            ev.preventDefault();
            try {
                const r = await post('/api/lms/classes/join', { code: val(body, 'lj-code') });
                toast(root, `به کلاس «${r.class.name}» پیوستی 🎉`);
                viewClasses(root, body, role);
            } catch (e) { toast(root, e.message, true); }
        });
        const nc = body.querySelector('#lms-new-class');
        if (nc) nc.addEventListener('submit', async ev => {
            ev.preventDefault();
            try {
                const r = await post('/api/lms/classes', {
                    name: val(body, 'lc-name'), grade: val(body, 'lc-grade'),
                    subject: val(body, 'lc-subject'), description: val(body, 'lc-desc'),
                    teacher_id: val(body, 'lc-teacher') ? +val(body, 'lc-teacher') : undefined,
                });
                toast(root, `کلاس ساخته شد؛ کد ورود دانش‌آموزان: ${r.class.code || ''}`);
                viewClasses(root, body, role);
            } catch (e) { toast(root, e.message, true); }
        });
    }

    /* ─── داخل یک کلاس ─── */
    async function viewClass(root, body, classId, role) {
        body.innerHTML = '<div class="lms-loading">در حال بارگذاری کلاس…</div>';
        const d = await api(`/api/lms/classes/${classId}`);
        const c = d.class, manage = d.can_manage;
        const asg = d.assignments.map(a => {
            const sub = a.my_submission;
            const st = sub ? STATUS[sub.status] : null;
            return `<div class="lms-card"><h3>${esc(a.title)}</h3>
              <p>${esc(a.description || '')}</p>
              <div class="lms-meta">
                <span class="lms-chip lms-chip--sky">${KIND[a.kind] || 'تکلیف'}</span>
                <span class="lms-chip">نمرهٔ کامل: ${fa(a.max_score)}</span>
                ${a.due_at ? `<span class="lms-chip ${isOverdue(a) && !(sub && sub.status === 'graded') ? 'lms-chip--red' : 'lms-chip--amber'}">${isOverdue(a) ? '⏰ مهلت گذشته: ' : 'مهلت: '}${faDate(a.due_at)}</span>` : ''}
                ${a.ref_id ? `<span class="lms-chip">${esc(a.ref_type || 'مرجع')}: ${esc(a.ref_id)}</span>` : ''}
                ${manage ? `<span class="lms-chip">📥 ${fa(a.submission_count || 0)} تحویل</span>` : ''}
                ${st ? `<span class="lms-chip lms-chip--${st[1]}">${st[0]}${sub.score != null ? ` — ${fa(sub.score)}/${fa(a.max_score)}` : ''}</span>` : ''}
              </div>
              ${sub && sub.feedback ? `<div class="lms-answer">💬 بازخورد معلم: ${esc(sub.feedback)}</div>` : ''}
              ${role === 'student' && (!sub || sub.status !== 'graded') ? `
                <form data-submit-asg="${a.id}">
                  <label class="lms-field">پاسخ تو<textarea id="ans-${a.id}" rows="3"
                    placeholder="حل و پاسخ تکلیف را اینجا بنویس…">${esc(sub ? sub.answer_text : '')}</textarea></label>
                  <div class="lms-row"><button class="lms-btn lms-btn--primary lms-btn--sm" type="submit">
                    ${sub ? 'ارسال دوباره' : 'تحویل تکلیف'}</button></div></form>` : ''}
              ${manage ? `<div class="lms-row">
                  <button class="lms-btn lms-btn--sm" data-grade-asg="${a.id}">مشاهدهٔ تحویل‌ها و نمره‌دهی</button>
                  <button class="lms-btn lms-btn--sm" data-edit-asg="${a.id}">✏️ ویرایش</button>
                  <button class="lms-btn lms-btn--sm lms-btn--danger" data-del-asg="${a.id}">حذف تکلیف</button></div>
                  <div data-edit-host="${a.id}"></div>` : ''}
            </div>`;
        }).join('');
        body.innerHTML = `
        <div class="lms-row" style="margin:0 0 12px">
          <button class="lms-btn lms-btn--sm" id="lms-back">→ بازگشت به کلاس‌ها</button>
          ${c.code ? `<span>کد ورود دانش‌آموز: <span class="lms-code">${esc(c.code)}</span></span>` : ''}
          ${manage ? `<button class="lms-btn lms-btn--sm" id="lms-report-btn">📊 گزارش پیشرفت کلاس</button>
          <button class="lms-btn lms-btn--sm" id="lms-edit-class-btn">⚙️ ویرایش کلاس</button>` : ''}
          ${c.code ? `<button class="lms-btn lms-btn--sm" data-copy-code="${esc(c.code)}">📋 کپی کد</button>` : ''}
        </div>
        <h3 style="margin:0">${esc(c.name)} <span class="lms-chip lms-chip--sky">پایهٔ ${fa(c.grade)}</span></h3>
        <p style="color:var(--ds-ink-2)">${esc(c.description || '')}</p>
        <div id="lms-class-report"></div>
        <div id="lms-edit-class-host"></div>
        ${manage ? `<form class="lms-form" id="lms-new-asg"><h3>📝 تکلیف جدید</h3>
          <div class="lms-fields">
            ${field('la-title', 'عنوان', inp('تمرین فصل ۳ — معادله'))}
            ${field('la-kind', 'نوع', `<select id="__ID__"><option value="homework">تکلیف</option>
                <option value="quiz">آزمونک</option><option value="lesson">درس</option>
                <option value="exam">امتحان</option></select>`)}
            ${field('la-due', 'مهلت تحویل', inp('', 'datetime-local'))}
            ${field('la-max', 'نمرهٔ کامل', inp('20', 'number', 'min="1" max="1000"'))}
            ${field('la-ref', 'مرجع درس/آزمون (اختیاری)', inp('مثلاً lesson:8-3-2', 'text', 'dir="ltr"'))}
          </div>
          <label class="lms-field" style="margin-top:10px">شرح تکلیف
            <textarea id="la-desc" rows="3" placeholder="صورت سؤال و توضیح…"></textarea></label>
          <div class="lms-row"><button class="lms-btn lms-btn--primary" type="submit">انتشار تکلیف</button></div>
        </form>
        <div class="lms-grid" style="margin-bottom:16px">
          <form class="lms-form" id="lms-new-ann" style="margin:0"><h3>📢 اطلاعیهٔ جدید</h3>
            <div class="lms-fields">${field('ln-title', 'عنوان', inp('عنوان اطلاعیه'))}</div>
            <label class="lms-field" style="margin-top:8px">متن<textarea id="ln-body" rows="2"></textarea></label>
            <label style="display:flex;gap:6px;align-items:center;margin-top:8px;font-size:13px;font-weight:700">
              <input type="checkbox" id="ln-pinned"> 📌 سنجاق شود (بالای اطلاعیه‌ها بماند)</label>
            <div class="lms-row"><button class="lms-btn lms-btn--sm lms-btn--primary" type="submit">انتشار</button></div></form>
          <form class="lms-form" id="lms-new-ses" style="margin:0"><h3>🗓️ جلسهٔ جدید</h3>
            <div class="lms-fields">
              ${field('ls-title', 'عنوان جلسه', inp('کلاس آنلاین رفع اشکال'))}
              ${field('ls-start', 'شروع', inp('', 'datetime-local'))}
              ${field('ls-loc', 'مکان / لینک', inp('لینک کلاس آنلاین یا کلاس ۱۲'))}
            </div>
            <div class="lms-row"><button class="lms-btn lms-btn--sm lms-btn--primary" type="submit">ثبت جلسه</button></div></form>
          <form class="lms-form" id="lms-enroll" style="margin:0"><h3>👤 افزودن دانش‌آموز</h3>
            <div class="lms-fields">${field('le-user', 'نام کاربری دانش‌آموز', inp('username', 'text', 'dir="ltr"'))}</div>
            <div class="lms-row"><button class="lms-btn lms-btn--sm lms-btn--primary" type="submit">افزودن به کلاس</button></div></form>
        </div>` : ''}
        <h3 class="lms-section-title">📢 اطلاعیه‌ها</h3>
        ${d.announcements.length ? d.announcements.map(a => `<div class="lms-card" style="margin-bottom:10px">
            <h3>${a.pinned ? '📌 ' : ''}${esc(a.title)}</h3><p>${esc(a.body || '')}</p>
            <div class="lms-meta"><span class="lms-chip">${esc(a.author_name)}</span>
            <span class="lms-chip">${faDate(a.created_at)}</span>
            ${manage ? `<button class="lms-btn lms-btn--sm lms-btn--danger" data-del-ann="${a.id}">حذف</button>` : ''}</div></div>`).join('')
          : '<div class="lms-empty">اطلاعیه‌ای نیست.</div>'}
        <h3 class="lms-section-title">🗓️ برنامهٔ جلسات</h3>
        ${d.sessions.length ? `<div class="lms-table-wrap"><table class="lms-table">
            <thead><tr><th>جلسه</th><th>شروع</th><th>مکان / لینک</th><th></th></tr></thead><tbody>
            ${d.sessions.map(s => `<tr${new Date(s.starts_at).getTime() < Date.now() ? ' style="opacity:.55"' : ''}><td><b>${esc(s.title)}</b>${new Date(s.starts_at).getTime() < Date.now() ? ' <span class="lms-chip">برگزار شد</span>' : ''}${s.notes ? `<br><small>${esc(s.notes)}</small>` : ''}</td>
              <td>${faDate(s.starts_at)}</td><td>${esc(s.location || '—')}</td>
              <td>${manage ? `<button class="lms-btn lms-btn--sm lms-btn--danger" data-del-ses="${s.id}">حذف</button>` : ''}</td></tr>`).join('')}
            </tbody></table></div>` : '<div class="lms-empty">جلسه‌ای برنامه‌ریزی نشده.</div>'}
        <h3 class="lms-section-title">📝 تکلیف‌ها</h3>
        ${asg ? `<div class="lms-grid">${asg}</div>` : '<div class="lms-empty">تکلیفی نیست.</div>'}
        <h3 class="lms-section-title">👥 دانش‌آموزان (${fa(d.students.length)})</h3>
        ${d.students.length ? (manage
            ? `<div class="lms-table-wrap"><table class="lms-table">
                <thead><tr><th>دانش‌آموز</th><th>نام کاربری</th><th>عملیات</th></tr></thead>
                <tbody>${d.students.map(s => `<tr>
                  <td><b>${esc(s.fullname)}</b></td><td dir="ltr">${esc(s.username || '')}</td>
                  <td><div class="lms-row" style="margin:0">
                    <button class="lms-btn lms-btn--sm" data-student-report="${s.id}">📊 گزارش</button>
                    <button class="lms-btn lms-btn--sm lms-btn--danger" data-remove-student="${s.id}"
                      data-name="${esc(s.fullname)}">حذف از کلاس</button>
                  </div></td></tr>`).join('')}</tbody></table></div>
               <div id="lms-student-report"></div>`
            : `<div class="lms-meta">${d.students.map(s =>
                `<span class="lms-chip">${esc(s.fullname)}${s.username ? ` (${esc(s.username)})` : ''}</span>`).join('')}</div>`)
          : '<div class="lms-empty">هنوز دانش‌آموزی عضو نشده؛ کد کلاس را به آن‌ها بده.</div>'}
        <div id="lms-grade-area"></div>`;
        const reload = () => viewClass(root, body, classId, role);
        body.querySelector('#lms-back').addEventListener('click', () => root._lmsShow('classes'));
        const bind = (sel, fn) => { const el = body.querySelector(sel); if (el) el.addEventListener('submit', fn); };
        bind('#lms-new-asg', async ev => {
            ev.preventDefault();
            const ref = val(body, 'la-ref');
            const [refType, ...rest] = ref.split(':');
            try {
                await post(`/api/lms/classes/${classId}/assignments`, {
                    title: val(body, 'la-title'), kind: val(body, 'la-kind'),
                    description: val(body, 'la-desc'),
                    due_at: val(body, 'la-due') ? new Date(val(body, 'la-due')).toISOString() : '',
                    max_score: +val(body, 'la-max') || 20,
                    ref_type: rest.length ? refType : '', ref_id: rest.join(':'),
                });
                toast(root, 'تکلیف منتشر شد 📝'); reload();
            } catch (e) { toast(root, e.message, true); }
        });
        bind('#lms-new-ann', async ev => {
            ev.preventDefault();
            try {
                await post(`/api/lms/classes/${classId}/announcements`,
                    { title: val(body, 'ln-title'), body: val(body, 'ln-body'),
                      pinned: !!body.querySelector('#ln-pinned')?.checked });
                toast(root, 'اطلاعیه منتشر شد 📢'); reload();
            } catch (e) { toast(root, e.message, true); }
        });
        bind('#lms-new-ses', async ev => {
            ev.preventDefault();
            try {
                await post(`/api/lms/classes/${classId}/sessions`, {
                    title: val(body, 'ls-title'), location: val(body, 'ls-loc'),
                    starts_at: val(body, 'ls-start') ? new Date(val(body, 'ls-start')).toISOString() : '',
                });
                toast(root, 'جلسه ثبت شد 🗓️'); reload();
            } catch (e) { toast(root, e.message, true); }
        });
        bind('#lms-enroll', async ev => {
            ev.preventDefault();
            try {
                await post(`/api/lms/classes/${classId}/enroll`, { username: val(body, 'le-user') });
                toast(root, 'دانش‌آموز اضافه شد ✅'); reload();
            } catch (e) { toast(root, e.message, true); }
        });
        body.querySelectorAll('[data-submit-asg]').forEach(f =>
            f.addEventListener('submit', async ev => {
                ev.preventDefault();
                const id = f.dataset.submitAsg;
                try {
                    await post(`/api/lms/assignments/${id}/submit`,
                        { answer_text: val(body, 'ans-' + id) });
                    toast(root, 'تکلیف تحویل داده شد 🎉'); reload();
                } catch (e) { toast(root, e.message, true); }
            }));
        body.querySelectorAll('[data-grade-asg]').forEach(b =>
            b.addEventListener('click', () =>
                viewSubmissions(root, body.querySelector('#lms-grade-area'), +b.dataset.gradeAsg, reload)));
        const del = (sel, path) => body.querySelectorAll(sel).forEach(b =>
            b.addEventListener('click', async () => {
                if (!(await askConfirm('این مورد حذف شود؟ این کار قابل برگشت نیست.', 'حذف'))) return;
                b.disabled = true;
                try { await api(path(b), { method: 'DELETE' }); toast(root, 'حذف شد'); reload(); }
                catch (e) { b.disabled = false; toast(root, e.message, true); }
            }));
        del('[data-del-asg]', b => `/api/lms/assignments/${b.dataset.delAsg}`);
        del('[data-del-ann]', b => `/api/lms/announcements/${b.dataset.delAnn}`);
        del('[data-del-ses]', b => `/api/lms/sessions/${b.dataset.delSes}`);
        bindClassCards(root, body, role);
        body.querySelectorAll('[data-remove-student]').forEach(b =>
            b.addEventListener('click', async () => {
                if (!(await askConfirm(`«${b.dataset.name}» از این کلاس حذف شود؟ تحویل‌هایش می‌ماند ولی دیگر عضو کلاس نیست.`, 'حذف دانش‌آموز'))) return;
                b.disabled = true;
                try {
                    await api(`/api/lms/classes/${classId}/students/${b.dataset.removeStudent}`, { method: 'DELETE' });
                    toast(root, 'دانش‌آموز از کلاس حذف شد');
                    reload();
                } catch (e) { b.disabled = false; toast(root, e.message, true); }
            }));
        body.querySelectorAll('[data-student-report]').forEach(b =>
            b.addEventListener('click', async () => {
                const area = body.querySelector('#lms-student-report');
                if (!area) return;
                area.innerHTML = '<div class="lms-loading">در حال ساخت گزارش دانش‌آموز…</div>';
                try {
                    const r = await api(`/api/lms/students/${b.dataset.studentReport}/report`);
                    const rep2 = r.report || {};
                    area.innerHTML = `<div class="lms-card" style="margin-top:12px">
                        <h3>📊 گزارش ${esc(rep2.fullname || '')}</h3>
                        <div class="lms-stats">
                          <div class="lms-stat"><b>${fa(rep2.submitted)}/${fa(rep2.assignments_total)}</b><span>تحویل تکلیف</span></div>
                          <div class="lms-stat"><b>${rep2.average_percent == null ? '—' : fa(rep2.average_percent) + '٪'}</b><span>میانگین نمره</span></div>
                          <div class="lms-stat"><b>${rep2.mastery_percent == null ? '—' : fa(rep2.mastery_percent) + '٪'}</b><span>تسلط یادگیری</span></div>
                          <div class="lms-stat"><b>${fa(rep2.xp)}</b><span>XP</span></div>
                        </div>
                        ${(rep2.weak_lessons || []).length
                            ? `<p><b>🎯 درس‌های نیازمند تمرین بیشتر:</b></p>
                               <div class="lms-meta">${rep2.weak_lessons.map(w =>
                                   `<span class="lms-chip lms-chip--amber" dir="ltr">${esc(w.lesson_id)} — ${fa(w.mastery_percent)}٪</span>`).join('')}</div>`
                            : '<p>درس ضعیفی ثبت نشده است. ✅</p>'}
                      </div>`;
                    area.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                } catch (e) { area.innerHTML = `<div class="lms-err">${esc(e.message)}</div>`; }
            }));
        body.querySelectorAll('[data-edit-asg]').forEach(b =>
            b.addEventListener('click', () => {
                const a = d.assignments.find(x => String(x.id) === b.dataset.editAsg);
                const host = body.querySelector(`[data-edit-host="${b.dataset.editAsg}"]`);
                if (!a || !host) return;
                if (host.innerHTML) { host.innerHTML = ''; return; }
                host.innerHTML = `<form class="lms-form" style="margin-top:10px"><h3>✏️ ویرایش تکلیف</h3>
                  <div class="lms-fields">
                    ${field('ea-title-' + a.id, 'عنوان', inp('عنوان تکلیف'))}
                    ${field('ea-max-' + a.id, 'نمرهٔ کامل', inp('20', 'number', 'min="1" max="1000"'))}
                  </div>
                  <label class="lms-field" style="margin-top:10px">شرح<textarea id="ea-desc-${a.id}" rows="2"></textarea></label>
                  <div class="lms-row"><button class="lms-btn lms-btn--primary lms-btn--sm" type="submit">ذخیرهٔ ویرایش</button></div>
                </form>`;
                host.querySelector('#ea-title-' + a.id).value = a.title || '';
                host.querySelector('#ea-max-' + a.id).value = a.max_score || 20;
                host.querySelector('#ea-desc-' + a.id).value = a.description || '';
                host.querySelector('form').addEventListener('submit', async ev => {
                    ev.preventDefault();
                    try {
                        await api(`/api/lms/assignments/${a.id}`, { method: 'PATCH', body: {
                            title: val(host, 'ea-title-' + a.id),
                            description: val(host, 'ea-desc-' + a.id),
                            max_score: +val(host, 'ea-max-' + a.id) || a.max_score,
                        }});
                        toast(root, 'تکلیف ویرایش شد ✅');
                        reload();
                    } catch (e) { toast(root, e.message, true); }
                });
            }));
        const editClassBtn = body.querySelector('#lms-edit-class-btn');
        if (editClassBtn) editClassBtn.addEventListener('click', () => {
            const host = body.querySelector('#lms-edit-class-host');
            if (host.innerHTML) { host.innerHTML = ''; return; }
            host.innerHTML = `<form class="lms-form"><h3>⚙️ ویرایش کلاس</h3>
              <div class="lms-fields">
                ${field('ec-name', 'نام کلاس', inp('نام کلاس'))}
                ${field('ec-desc', 'توضیح', inp('توضیح کوتاه'))}
                ${field('ec-active', 'وضعیت', `<select id="__ID__">
                    <option value="1">فعال</option><option value="0">بایگانی (غیرفعال)</option></select>`)}
              </div>
              <div class="lms-row"><button class="lms-btn lms-btn--primary" type="submit">ذخیره</button></div>
            </form>`;
            host.querySelector('#ec-name').value = c.name || '';
            host.querySelector('#ec-desc').value = c.description || '';
            host.querySelector('#ec-active').value = c.active ? '1' : '0';
            host.querySelector('form').addEventListener('submit', async ev => {
                ev.preventDefault();
                try {
                    await api(`/api/lms/classes/${classId}`, { method: 'PATCH', body: {
                        name: val(host, 'ec-name'), description: val(host, 'ec-desc'),
                        active: val(host, 'ec-active') === '1',
                    }});
                    toast(root, 'کلاس به‌روز شد ✅');
                    reload();
                } catch (e) { toast(root, e.message, true); }
            });
        });
        const repBtn = body.querySelector('#lms-report-btn');
        if (repBtn) repBtn.addEventListener('click', async () => {
            const area = body.querySelector('#lms-class-report');
            area.innerHTML = '<div class="lms-loading">در حال ساخت گزارش…</div>';
            try {
                const repData = await api(`/api/lms/classes/${classId}/report`);
                area.innerHTML = reportHtml(repData) +
                    `<div class="lms-row"><button class="lms-btn" id="lms-report-export">⬇️ خروجی گزارش کلاس (CSV)</button></div>`;
                area.querySelector('#lms-report-export')?.addEventListener('click', () => {
                    downloadCsv([['دانش‌آموز', 'نام کاربری', 'تحویل', 'کل تکلیف', 'نرخ تحویل٪', 'میانگین٪', 'XP', 'تسلط٪'],
                        ...(repData.students || []).map(st => [st.fullname || '', st.username || '',
                            st.submitted, st.assignments_total, st.completion_percent,
                            st.average_percent ?? '', st.xp, st.mastery_percent ?? ''])], 'class-report');
                    toast(root, 'خروجی گزارش آماده شد ⬇️');
                });
            }
            catch (e) { area.innerHTML = `<div class="lms-err">${esc(e.message)}</div>`; }
        });
    }

    function reportHtml(r) {
        const s = r.summary;
        return `<div class="lms-stats">
            <div class="lms-stat"><b>${fa(s.student_count)}</b><span>دانش‌آموز</span></div>
            <div class="lms-stat"><b>${s.average_percent == null ? '—' : fa(s.average_percent) + '٪'}</b><span>میانگین نمرهٔ کلاس</span></div>
            <div class="lms-stat"><b>${fa(s.completion_percent)}٪</b><span>نرخ تحویل تکلیف</span></div>
            <div class="lms-stat"><b>${fa(s.pending_grading)}</b><span>در انتظار نمره</span></div></div>
          ${r.students.length ? `<div class="lms-table-wrap"><table class="lms-table">
            <thead><tr><th>دانش‌آموز</th><th>تحویل</th><th>میانگین</th><th>XP</th><th>تسلط</th></tr></thead><tbody>
            ${r.students.map(st => `<tr><td><b>${esc(st.fullname || '')}</b><br><small dir="ltr">${esc(st.username || '')}</small></td>
              <td>${fa(st.submitted)}/${fa(st.assignments_total)}
                <div class="lms-bar"><i style="width:${Math.min(100, st.completion_percent)}%"></i></div></td>
              <td>${st.average_percent == null ? '—' : fa(st.average_percent) + '٪'}</td>
              <td>${fa(st.xp)}</td><td>${st.mastery_percent == null ? '—' : fa(st.mastery_percent) + '٪'}
                ${(st.weak_lessons || []).length ? `<br><small>🎯 ${fa(st.weak_lessons.length)} درس ضعیف</small>` : ''}</td></tr>`).join('')}
            </tbody></table></div>` : '<div class="lms-empty">دانش‌آموزی در کلاس نیست.</div>'}
          ${(r.assignments || []).length ? `<h3 class="lms-section-title">📝 عملکرد هر تکلیف</h3>
            <div class="lms-table-wrap"><table class="lms-table">
            <thead><tr><th>تکلیف</th><th>تحویل</th><th>میانگین</th><th>در انتظار نمره</th></tr></thead>
            <tbody>${r.assignments.map(a => `<tr><td><b>${esc(a.title)}</b>
                <span class="lms-chip">${KIND[a.kind] || 'تکلیف'}</span></td>
              <td>${fa(a.submitted)}/${fa(a.students_total)}
                <div class="lms-bar"><i style="width:${Math.min(100, a.completion_percent)}%"></i></div></td>
              <td>${a.average_percent == null ? '—' : fa(a.average_percent) + '٪'}</td>
              <td>${fa(a.pending)}</td></tr>`).join('')}
            </tbody></table></div>` : ''}`;
    }

    /* ─── تصحیح ─── */
    async function viewSubmissions(root, area, assignmentId, reload) {
        area.innerHTML = '<div class="lms-loading">در حال بارگذاری تحویل‌ها…</div>';
        area.scrollIntoView({ behavior: 'smooth', block: 'start' });
        const d = await api(`/api/lms/assignments/${assignmentId}/submissions`);
        area.innerHTML = `<h3 class="lms-section-title">✏️ تحویل‌های «${esc(d.assignment.title)}»
            (نمرهٔ کامل ${fa(d.assignment.max_score)})</h3>
          ${d.not_submitted.length ? `<p>تحویل نداده‌اند: ${d.not_submitted.map(s =>
              `<span class="lms-chip lms-chip--red">${esc(s.fullname)}</span>`).join(' ')}</p>` : ''}
          ${d.submissions.length ? d.submissions.map(s => `<div class="lms-card" style="margin-bottom:10px">
              <h3>${esc(s.student_name)} <span class="lms-chip lms-chip--${STATUS[s.status][1]}">${STATUS[s.status][0]}</span>
              ${s.late ? '<span class="lms-chip lms-chip--amber">با تأخیر</span>' : ''}</h3>
              <div class="lms-answer">${esc(s.answer_text || JSON.stringify(s.answers))}</div>
              <form class="lms-grade-row" data-grade="${s.id}">
                <label class="lms-field">نمره<input id="gs-${s.id}" type="number" step="0.25" min="0"
                  max="${d.assignment.max_score}" value="${s.score ?? ''}"></label>
                <label class="lms-field" style="flex:3">بازخورد<input id="gf-${s.id}"
                  value="${esc(s.feedback || '')}" placeholder="آفرین! فقط قدم آخر را چک کن…"></label>
                <button class="lms-btn lms-btn--primary lms-btn--sm" type="submit">ثبت نمره</button>
                <button class="lms-btn lms-btn--sm" type="button" data-return="${s.id}">برگرداندن برای اصلاح</button>
              </form></div>`).join('')
            : '<div class="lms-empty">هنوز تحویلی ثبت نشده.</div>'}`;
        area.querySelectorAll('[data-grade]').forEach(f =>
            f.addEventListener('submit', async ev => {
                ev.preventDefault();
                const id = f.dataset.grade;
                try {
                    await post(`/api/lms/submissions/${id}/grade`, {
                        score: +val(area, 'gs-' + id), feedback: val(area, 'gf-' + id) });
                    toast(root, 'نمره ثبت شد ✅'); viewSubmissions(root, area, assignmentId, reload);
                } catch (e) { toast(root, e.message, true); }
            }));
        area.querySelectorAll('[data-return]').forEach(b =>
            b.addEventListener('click', async () => {
                const id = b.dataset.return;
                try {
                    await post(`/api/lms/submissions/${id}/grade`,
                        { status: 'returned', feedback: val(area, 'gf-' + id) });
                    toast(root, 'برای اصلاح برگردانده شد ↩️');
                    viewSubmissions(root, area, assignmentId, reload);
                } catch (e) { toast(root, e.message, true); }
            }));
    }

    async function viewGrading(root, body, role) {
        const d = await api('/api/lms/teacher/dashboard');
        body.innerHTML = `<div class="lms-stats">
            <div class="lms-stat"><b>${fa(d.classes.length)}</b><span>کلاس</span></div>
            <div class="lms-stat"><b>${fa(d.students_total ?? 0)}</b><span>دانش‌آموز</span></div>
            <div class="lms-stat"><b>${fa(d.pending_grading)}</b><span>تحویل در انتظار نمره</span></div>
            <div class="lms-stat"><b>${fa(d.overdue_assignments ?? 0)}</b><span>تکلیف سررسیدگذشته</span></div></div>
          <div id="lms-grading-area"></div>
          <h3 class="lms-section-title">آخرین تحویل‌ها</h3>
          ${d.recent_submissions.length ? `<div class="lms-table-wrap"><table class="lms-table">
            <thead><tr><th>دانش‌آموز</th><th>تکلیف</th><th>وضعیت</th><th>نمره</th><th>زمان</th><th></th></tr></thead><tbody>
            ${d.recent_submissions.map(s => `<tr><td><b>${esc(s.student_name)}</b></td>
              <td>${esc(s.assignment_title)}</td>
              <td><span class="lms-chip lms-chip--${STATUS[s.status][1]}">${STATUS[s.status][0]}</span></td>
              <td>${s.score == null ? '—' : fa(s.score) + '/' + fa(s.max_score)}</td>
              <td>${faDate(s.submitted_at)}</td>
              <td><button class="lms-btn lms-btn--sm lms-btn--primary" data-grade-now="${s.assignment_id}">✏️ نمره‌دهی</button></td></tr>`).join('')}</tbody></table></div>`
            : '<div class="lms-empty"><div class="big">✏️</div>هنوز تحویلی ثبت نشده؛ وقتی دانش‌آموزها تکلیف تحویل بدهند، این‌جا برای تصحیح می‌آید.</div>'}`;
        body.querySelectorAll('[data-grade-now]').forEach(b =>
            b.addEventListener('click', () =>
                viewSubmissions(root, body.querySelector('#lms-grading-area'),
                    +b.dataset.gradeNow, () => viewGrading(root, body, role))));
    }

    async function viewMyHomework(root, body) {
        const d = await api('/api/lms/my/assignments');
        const r = d.report;
        body.innerHTML = `<div class="lms-stats">
            <div class="lms-stat"><b>${fa(r.submitted)}/${fa(r.assignments_total)}</b><span>تکلیف تحویل‌شده</span></div>
            <div class="lms-stat"><b>${r.average_percent == null ? '—' : fa(r.average_percent) + '٪'}</b><span>میانگین نمرهٔ من</span></div>
            <div class="lms-stat"><b>${fa(r.xp)}</b><span>XP من</span></div>
            <div class="lms-stat"><b>${r.mastery_percent == null ? '—' : fa(r.mastery_percent) + '٪'}</b><span>تسلط من</span></div></div>
          ${d.assignments.length ? `<div class="lms-grid">${d.assignments.map(a => {
              const sub = a.my_submission, st = sub ? STATUS[sub.status] : null;
              return `<div class="lms-card"><h3>${esc(a.title)}</h3>
                <p>${esc(a.description || '')}</p><div class="lms-meta">
                <span class="lms-chip lms-chip--sky">${esc(a.class_name)}</span>
                <span class="lms-chip">${KIND[a.kind] || 'تکلیف'}</span>
                ${a.due_at ? `<span class="lms-chip ${isOverdue(a) && !sub ? 'lms-chip--red' : 'lms-chip--amber'}">${isOverdue(a) && !sub ? '⏰ مهلت گذشته: ' : 'مهلت: '}${faDate(a.due_at)}</span>` : ''}
                ${st ? `<span class="lms-chip lms-chip--${st[1]}">${st[0]}${sub.score != null ? ` — ${fa(sub.score)}/${fa(a.max_score)}` : ''}</span>`
                     : '<span class="lms-chip lms-chip--red">تحویل نشده</span>'}
                </div>${sub && sub.feedback ? `<div class="lms-answer">💬 ${esc(sub.feedback)}</div>` : ''}
                <div class="lms-row"><button class="lms-btn lms-btn--sm lms-btn--primary"
                  data-open-class="${a.class_id}">رفتن به کلاس و تحویل</button></div></div>`;
          }).join('')}</div>` : '<div class="lms-empty"><div class="big">📝</div>تکلیفی نداری؛ اول با کد کلاس عضو شو.</div>'}`;
        bindClassCards(root, body, 'student');
    }

    window.mountAdminLms = el => { if (el) render(el, true); };
    window.initLmsPanel = el => {
        const root = el || document.getElementById('lms-root');
        if (root) render(root, false);
    };
})();
