/**
 * teacher_tasks.js — پنل معلم (ساخت تسک، بررسی و تصحیح تحویل‌ها) + صفحهٔ تکالیف دانش‌آموزان
 * راند ۴۴: آپلود فایل تحویل، وضعیت بررسی، بازخورد معلم، ارسال دوباره، مهلت به شکل تاریخ
 */
(function () {
    'use strict';

    const esc = (s) => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    // راند ۴۷: ارقامِ متن عنوان تکلیف در نمای دانش‌آموز فارسی شود (قانون ارقام فارسی)
    const faDigits = (t) => String(t == null ? '' : t).replace(/[0-9]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]);

    const EXTRA_CSS = '/assets/css/features_extra.css';
    function ensureStyles() {
        try {
            if (document.getElementById('features-extra-css') || !document.head) return;
            const link = document.createElement('link');
            link.id = 'features-extra-css';
            link.rel = 'stylesheet';
            link.href = EXTRA_CSS;
            document.head.appendChild(link);
        } catch { /* noop */ }
    }

    function currentUser() {
        try {
            if (typeof window.getCurrentUser === 'function') return window.getCurrentUser();
            const raw = sessionStorage.getItem('user') || localStorage.getItem('user');
            return raw ? JSON.parse(raw) : null;
        } catch { return null; }
    }

    function isTeacherOrAdmin() {
        const u = currentUser() || {};
        const r = String(u.role || '').toLowerCase();
        return r === 'teacher' || r === 'admin' || u.is_admin === true || String(u.username || '').toLowerCase() === 'admin';
    }

    function refreshTeacherButton() {
        const btn = document.getElementById('teacher-panel-btn');
        if (btn) btn.hidden = !isTeacherOrAdmin();
    }

    function alertBox(msg, title, type) {
        try {
            if (typeof showAppAlert === 'function') { showAppAlert(msg, title, type || 'info'); return; }
        } catch { /* noop */ }
        if (type === 'error') console.warn('[teacher_tasks]', msg);
    }

    async function api(url, opts = {}) {
        const res = await fetch(url, {
            method: opts.method || 'GET',
            credentials: 'same-origin',
            headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
            body: opts.body ? JSON.stringify(opts.body) : undefined,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.success === false) {
            throw new Error(data.error || `خطای سرور (${res.status})`);
        }
        return data;
    }

    function faNum(n) {
        return String(n ?? '').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]);
    }

    function fmtSize(bytes) {
        const b = Number(bytes) || 0;
        if (b >= 1024 * 1024) return `${faNum((b / (1024 * 1024)).toFixed(1))} مگابایت`;
        if (b >= 1024) return `${faNum(Math.round(b / 1024))} کیلوبایت`;
        return `${faNum(b)} بایت`;
    }

    /** آپلود multipart با گزارش پیشرفت */
    function uploadFile(url, file, onProgress) {
        return new Promise((resolve, reject) => {
            const fd = new FormData();
            fd.append('file', file);
            const xhr = new XMLHttpRequest();
            xhr.open('POST', url);
            xhr.withCredentials = true;
            xhr.upload.onprogress = (ev) => {
                if (ev.lengthComputable && onProgress) onProgress(Math.round((ev.loaded / ev.total) * 100));
            };
            xhr.onload = () => {
                let d = {};
                try { d = JSON.parse(xhr.responseText || '{}'); } catch { d = {}; }
                if (xhr.status >= 200 && xhr.status < 300 && d.success) resolve(d);
                else reject(new Error(d.error || 'خطا در آپلود فایل'));
            };
            xhr.onerror = () => reject(new Error('ارتباط هنگام آپلود قطع شد'));
            xhr.send(fd);
        });
    }

    const STATUS_META = {
        pending: { label: 'در انتظار بررسی', cls: 'tts-review', icon: '⏳' },
        needs_review: { label: 'در انتظار بررسی', cls: 'tts-review', icon: '⏳' },
        correct: { label: 'درست', cls: 'tts-ok', icon: '✅' },
        wrong: { label: 'غلط', cls: 'tts-bad', icon: '❌' },
    };

    function statusBadge(sub) {
        if (!sub) return '';
        if (sub.returned) {
            return `<span class="tt-status tts-rework">🔁 نیازمند اصلاح — دوباره ارسال کن</span>`;
        }
        const meta = STATUS_META[sub.status] || STATUS_META.pending;
        return `<span class="tt-status ${meta.cls}">${meta.icon} ${meta.label}</span>`;
    }

    /* ─── صفحهٔ تکالیف و تسک‌ها (دانش‌آموز) ─────────────────────── */
    async function initStudentTasksPanel() {
        ensureStyles();
        const root = document.getElementById('tasks-root');
        if (!root) return;
        root.innerHTML = `<div class="adm-loading"><div class="spin"></div>در حال بارگذاری تکالیف…</div>`;
        try {
            const data = await api('/api/tasks');
            const tasks = data.tasks || [];
            if (!tasks.length) {
                root.innerHTML = `
                    <div class="tt-empty">
                        <div style="font-size:2.4rem">📚</div>
                        <h3>فعلاً تکلیف جدیدی برای پایهٔ ${esc(String(data.grade || 'شما').replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]))} ثبت نشده است</h3>
                        <p>می‌توانی از «مسیر یادگیری» یا «اثبات‌ها» به تمرین ادامه بدهی!</p>
                        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:14px">
                            <button type="button" class="tt-btn" data-tt-goto="learn" style="min-height:44px">🚀 رفتن به مسیر یادگیری</button>
                            <button type="button" class="tt-btn" data-tt-goto="proofs" style="min-height:44px">📐 رفتن به اثبات‌ها</button>
                            <button type="button" class="tt-btn" data-tt-goto="myplanner" style="min-height:44px">📅 ساخت تسک شخصی</button>
                        </div>
                    </div>`;
                root.querySelectorAll('[data-tt-goto]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        if (typeof window.navigateToPage === 'function') window.navigateToPage(btn.dataset.ttGoto);
                    });
                });
                return;
            }
            root.innerHTML = `<div class="tt-grid">${tasks.map(renderStudentTaskCard).join('')}</div>`;
            bindStudentCards(root, tasks);
        } catch (err) {
            root.innerHTML = `<div class="tt-empty">❌ ${esc(err.message)}</div>`;
        }
    }

    function canSubmit(t) {
        if (!t.submission) return true;
        const s = t.submission;
        return !!(s.can_resubmit || s.returned) && s.status !== 'correct';
    }

    function renderStudentTaskCard(t) {
        const typeLabel = t.task_type === 'exercise' ? '✍️ تمرین' : (t.task_type === 'proof' ? '📐 اثبات' : '📖 مطالعه');
        const s = t.submission;
        const open = canSubmit(t);
        const hasOpts = (t.options || []).length > 0;
        const attachment = t.attachment_url
            ? `<div class="tt-attach"><a class="tt-btn tt-btn--outline" href="${esc(t.attachment_url)}" target="_blank" rel="noopener">📎 مشاهدهٔ فایل پیوست (${esc(t.attachment_name || 'فایل')})</a></div>`
            : '';

        let answerHtml = '';
        if (hasOpts) {
            answerHtml = `<div class="tt-opts">${t.options.map((opt, idx) => `
                <label class="tt-opt">
                    <input type="radio" name="tt-opt-${t.id}" value="${idx}" ${s && s.selected_index === idx ? 'checked' : ''} ${open ? '' : 'disabled'}>
                    <span>${esc(opt)}</span>
                </label>`).join('')}</div>`;
        } else {
            answerHtml = `<textarea class="tt-textarea" id="tt-ans-${t.id}" rows="3" maxlength="1000" placeholder="پاسخ تشریحی خود را اینجا بنویسید…" ${open ? '' : 'disabled'}>${esc(s?.answer_text || '')}</textarea>`;
        }

        const fileHtml = open
            ? `<div class="tt-file">
                    <label class="tt-file-btn">
                        📎 افزودن عکس یا PDF از حل (اختیاری — تا ۵ مگابایت)
                        <input type="file" class="tt-student-file" data-task-file="${t.id}" accept=".pdf,.png,.jpg,.jpeg,.webp,.heic,.doc,.docx,.zip" hidden>
                    </label>
                    <div class="tt-file-preview" id="tt-file-preview-${t.id}" hidden></div>
               </div>`
            : (s?.has_file
                ? `<div class="tt-file-done">📎 <a href="${esc(s.file_url)}" target="_blank" rel="noopener">${esc(s.file_name || 'فایل تحویل')}</a> <small>(${fmtSize(s.file_size)})</small></div>`
                : '');

        let feedbackHtml = '';
        if (s && s.feedback) {
            feedbackHtml = `<div class="tt-feedback ${s.status === 'wrong' ? 'tt-feedback--bad' : ''}">
                <b>💬 بازخورد معلم:</b> ${esc(s.feedback)}
                ${s.score >= 0 ? ` <span class="tt-score">نمره: ${faNum(s.score)} از ۱۰۰</span>` : ''}
            </div>`;
        }

        let statusHtml = '';
        if (s) {
            statusHtml = `
                <div class="tt-status-row">
                    ${statusBadge(s)}
                    ${s.late ? '<span class="tt-status tts-late">⏰ تأخیر</span>' : ''}
                    ${s.xp_awarded > 0 ? `<span class="tt-done">+${faNum(s.xp_awarded)} XP</span>` : ''}
                    ${s.status === 'needs_review' && !s.returned ? '<small class="tt-hint">تحویل شد؛ منتظر بررسی معلم</small>' : ''}
                </div>`;
        }

        const submitLabel = s && s.returned ? 'ارسال دوبارهٔ پاسخ' : `ثبت و دریافت تا ${faNum(t.xp_reward)} XP`;

        return `
            <article class="tt-card ${s && !open ? 'is-done' : ''}" data-task-card="${t.id}">
                <div class="tt-card__head">
                    <span class="tt-badge">${typeLabel}</span>
                    <span class="tt-meta">پایه ${faDigits(esc(t.grade === 'all' ? 'همه' : t.grade))}${t.chapter ? ` · ${faDigits(esc(t.chapter))}` : ''}</span>
                    <span class="tt-xp">+${faNum(t.xp_reward)} XP</span>
                </div>
                <h3 class="tt-title">${faDigits(esc(t.title))}</h3>
                ${t.description ? `<p class="tt-desc">${esc(t.description)}</p>` : ''}
                ${attachment}
                ${t.question ? `<div class="tt-question">${esc(t.question)}</div>` : ''}
                ${answerHtml}
                ${fileHtml}
                ${feedbackHtml}
                <div class="tt-foot">
                    <small>معلم: ${esc(t.teacher_name)}${t.due_date ? ` · مهلت: ${faNum(t.due_date)}` : ''}</small>
                    ${open ? `<button type="button" class="tt-btn" data-task-submit="${t.id}">${submitLabel}</button>` : ''}
                </div>
                ${statusHtml}
            </article>`;
    }

    function bindStudentCards(root, tasks) {
        // فایل‌های انتخاب‌شدهٔ هر تکلیف: task id → { file, upload_token }
        const picked = new Map();

        root.querySelectorAll('[data-task-file]').forEach(input => {
            const tid = input.getAttribute('data-task-file');
            input.addEventListener('change', async () => {
                const file = input.files?.[0];
                const box = document.getElementById(`tt-file-preview-${tid}`);
                if (!file) return;
                try {
                    const d = await uploadFile(`/api/tasks/${tid}/submission/upload`, file);
                    picked.set(tid, { file, upload_token: d.upload_token, name: d.file_name || file.name });
                    if (box) {
                        box.hidden = false;
                        const isImg = /^image\/(png|jpe?g|webp)$/.test(file.type);
                        const thumb = isImg ? `<img class="tt-thumb" alt="پیش‌نمایش فایل" src="${URL.createObjectURL(file)}">` : '📄';
                        box.innerHTML = `${thumb}<span>${esc(d.file_name || file.name)} (${fmtSize(file.size)})</span>
                            <button type="button" class="tt-file-remove" data-file-remove="${tid}" aria-label="حذف فایل">✕</button>`;
                        box.querySelector('[data-file-remove]')?.addEventListener('click', () => {
                            picked.delete(tid);
                            input.value = '';
                            box.hidden = true;
                            box.innerHTML = '';
                            if (thumb.startsWith('<img')) { try { URL.revokeObjectURL(box.querySelector('img')?.src); } catch { /* noop */ } }
                        });
                    }
                } catch (err) {
                    input.value = '';
                    alertBox(err.message, 'آپلود فایل', 'error');
                }
            });
        });

        root.querySelectorAll('[data-task-submit]').forEach(btn => {
            btn.addEventListener('click', () => handleStudentSubmit(btn.getAttribute('data-task-submit'), root, picked, btn));
        });
    }

    async function handleStudentSubmit(taskId, root, picked, btn) {
        const checked = root.querySelector(`input[name="tt-opt-${taskId}"]:checked`);
        const txtEl = document.getElementById(`tt-ans-${taskId}`);
        const filePick = picked.get(taskId);
        const payload = {
            selected_index: checked ? Number(checked.value) : -1,
            answer_text: txtEl ? txtEl.value.trim() : '',
        };
        if (filePick) payload.upload_token = filePick.upload_token;
        const hasOpts = !!root.querySelector(`input[name="tt-opt-${taskId}"]`);
        if (hasOpts && payload.selected_index < 0) {
            alertBox('لطفاً یکی از گزینه‌ها را انتخاب کنید.', 'تکلیف', 'warning');
            return;
        }
        if (!hasOpts && !payload.answer_text && !payload.upload_token) {
            alertBox('پاسخ خالی است؛ متن پاسخ یا فایل حل را وارد کنید.', 'تکلیف', 'warning');
            return;
        }
        const old = btn.innerHTML;
        btn.disabled = true;
        btn.innerHTML = '⏳ در حال ثبت…';
        try {
            const res = await api(`/api/tasks/${taskId}/submit`, { method: 'POST', body: payload });
            alertBox(res.message, 'تکلیف ثبت شد', res.pending_review ? 'info' : (res.is_correct ? 'success' : 'info'));
            initStudentTasksPanel();
        } catch (err) {
            btn.disabled = false;
            btn.innerHTML = old;
            alertBox(err.message, 'خطا', 'error');
        }
    }

    /* ─── پنل معلم (ساخت تسک + بررسی تحویل‌ها) ─────────────────── */
    async function initTeacherPanel() {
        ensureStyles();
        const root = document.getElementById('teacher-root');
        if (!root) return;
        if (!isTeacherOrAdmin()) {
            root.innerHTML = `<div class="tt-empty">⛔ این بخش فقط برای معلم‌ها و ادمین فعال است.</div>`;
            return;
        }
        root.innerHTML = `
            <div class="tt-teacher-layout">
                <section class="tt-panel-box">
                    <h3>➕ تعریف تکلیف یا درس جدید</h3>
                    <div class="tt-ai-box">
                        <input id="tp-ai-hint" type="text" placeholder="موضوع پیشنهادی برای هوش مصنوعی (مثلاً: فیثاغورس یا معادله خط)...">
                        <button type="button" id="tp-ai-gen" class="tt-btn">✨ ساخت خودکار با AI (Gemini)</button>
                    </div>
                    <div class="tt-form">
                        <input id="tp-title" type="text" placeholder="عنوان تکلیف (مثلاً: تمرین معادله‌های درجه اول)">
                        <div class="tt-form-row">
                            <select id="tp-grade">
                                <option value="7">پایه هفتم</option>
                                <option value="8" selected>پایه هشتم</option>
                                <option value="9">پایه نهم</option>
                                <option value="all">همه پایه‌ها</option>
                            </select>
                            <select id="tp-type">
                                <option value="study">📖 مطالعه و مرور</option>
                                <option value="exercise">✍️ تمرین تشریحی/تستی</option>
                                <option value="proof">📐 اثبات و استدلال</option>
                            </select>
                            <input id="tp-chapter" type="text" placeholder="فصل (مثلاً: فصل ۴)">
                            <input id="tp-xp" type="number" min="5" max="200" value="30" placeholder="XP">
                        </div>
                        <textarea id="tp-desc" rows="2" placeholder="توضیحات یا راهنمای مطالعه برای دانش‌آموز…"></textarea>
                        <input id="tp-q" type="text" placeholder="پرسش اصلی (اختیاری)">
                        <div class="tt-form-row">
                            <input id="tp-opt0" type="text" placeholder="گزینه ۱ (اختیاری — برای سؤال تستی)">
                            <input id="tp-opt1" type="text" placeholder="گزینه ۲">
                            <input id="tp-opt2" type="text" placeholder="گزینه ۳">
                            <input id="tp-opt3" type="text" placeholder="گزینه ۴">
                        </div>
                        <div class="tt-form-row">
                            <select id="tp-correct">
                                <option value="-1">بدون کلید تستی (پاسخ تشریحی/مطالعه — معلم بررسی می‌کند)</option>
                                <option value="0">گزینه ۱ درست است</option>
                                <option value="1">گزینه ۲ درست است</option>
                                <option value="2">گزینه ۳ درست است</option>
                                <option value="3">گزینه ۴ درست است</option>
                            </select>
                            <label class="tt-due">
                                <span>مهلت تحویل (تاریخ میلادی)</span>
                                <input id="tp-due" type="date">
                            </label>
                        </div>
                        <label class="tt-file-label">
                            📎 پیوست فایل (حداکثر ۱۰ مگابایت — PDF، عکس، Word یا ZIP)
                            <input id="tp-file" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.heic,.doc,.docx,.zip">
                        </label>
                        <span id="tp-file-status" style="font-size:.82rem;font-weight:700"></span>
                        <button type="button" id="tp-create" class="tt-btn">ارسال تکلیف برای دانش‌آموزان</button>
                    </div>
                </section>
                <section class="tt-panel-box">
                    <h3>📋 تکالیف فعال و آمار تحویل</h3>
                    <div id="tp-tasks-list"><div class="adm-loading"><div class="spin"></div>در حال بارگذاری…</div></div>
                </section>
                <section class="tt-panel-box">
                    <h3>🎓 وضعیت دانش‌آموزان</h3>
                    <div id="tp-students-list"><div class="adm-loading"><div class="spin"></div>در حال بارگذاری…</div></div>
                </section>
            </div>`;

        document.getElementById('tp-ai-gen')?.addEventListener('click', async () => {
            const btn = document.getElementById('tp-ai-gen');
            if (btn) { btn.disabled = true; btn.textContent = '⏳ در حال تولید با AI…'; }
            try {
                const res = await api('/api/teacher/tasks/ai-generate', {
                    method: 'POST',
                    body: {
                        grade: document.getElementById('tp-grade')?.value || '8',
                        task_type: document.getElementById('tp-type')?.value || 'exercise',
                        chapter: (document.getElementById('tp-chapter')?.value || '').trim(),
                        topic_hint: (document.getElementById('tp-ai-hint')?.value || '').trim(),
                    },
                });
                const t = res.task || {};
                const setVal = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined && v !== null) el.value = String(v); };
                setVal('tp-title', t.title || '');
                setVal('tp-chapter', t.chapter || '');
                setVal('tp-xp', t.xp_reward || 30);
                setVal('tp-desc', t.description || '');
                setVal('tp-q', t.question || '');
                const opts = Array.isArray(t.options) ? t.options : [];
                [0, 1, 2, 3].forEach(i => setVal(`tp-opt${i}`, opts[i] || ''));
                setVal('tp-correct', t.correct_index != null ? t.correct_index : -1);
                alertBox(
                    res.source === 'ai' ? 'تکلیف با هوش مصنوعی تولید و در فرم قرار داده شد!' : 'قالب استاندارد تکلیف در فرم قرار داده شد (برای تولید با Gemini کلید AI را تنظیم کنید).',
                    'ساخت تسک هوشمند', 'success'
                );
            } catch (err) {
                alertBox(err.message, 'خطا', 'error');
            } finally {
                if (btn) { btn.disabled = false; btn.textContent = '✨ ساخت خودکار با AI (Gemini)'; }
            }
        });

        let uploadedAttachment = { name: '', path: '' };
        let uploadingFile = false;
        document.getElementById('tp-file')?.addEventListener('change', async (e) => {
            const file = e.target.files?.[0];
            const st = document.getElementById('tp-file-status');
            if (!file) {
                uploadedAttachment = { name: '', path: '' };
                if (st) st.textContent = '';
                return;
            }
            uploadingFile = true;
            if (st) st.textContent = '⏳ در حال ارسال فایل…';
            try {
                const d = await uploadFile('/api/teacher/tasks/upload', file, (pct) => {
                    if (st) st.textContent = `⏳ در حال آپلود: ${faNum(pct)}٪`;
                });
                uploadedAttachment = { name: d.attachment_name || file.name, path: d.attachment_path || '' };
                if (st) st.textContent = `✅ پیوست شد: ${uploadedAttachment.name}`;
            } catch (err) {
                uploadedAttachment = { name: '', path: '' };
                e.target.value = '';
                if (st) st.textContent = `❌ ${err.message}`;
            } finally {
                uploadingFile = false;
            }
        });

        document.getElementById('tp-create')?.addEventListener('click', async () => {
            if (uploadingFile) {
                alertBox('لطفاً صبر کنید تا آپلود فایل کامل شود.', 'پنل معلم', 'warning');
                return;
            }
            const opts = ['tp-opt0', 'tp-opt1', 'tp-opt2', 'tp-opt3']
                .map(id => (document.getElementById(id)?.value || '').trim())
                .filter(Boolean);
            const payload = {
                title: (document.getElementById('tp-title')?.value || '').trim(),
                grade: document.getElementById('tp-grade')?.value || '8',
                task_type: document.getElementById('tp-type')?.value || 'study',
                chapter: (document.getElementById('tp-chapter')?.value || '').trim(),
                xp_reward: Number(document.getElementById('tp-xp')?.value || 30),
                description: (document.getElementById('tp-desc')?.value || '').trim(),
                question: (document.getElementById('tp-q')?.value || '').trim(),
                options: opts,
                correct_index: Number(document.getElementById('tp-correct')?.value ?? -1),
                due_date: (document.getElementById('tp-due')?.value || '').trim(),
                attachment_name: uploadedAttachment.name,
                attachment_path: uploadedAttachment.path,
            };
            if (!payload.title) {
                alertBox('عنوان تکلیف را وارد کنید.', 'پنل معلم', 'warning');
                return;
            }
            try {
                const res = await api('/api/teacher/tasks', { method: 'POST', body: payload });
                alertBox(res.message, 'پنل معلم', 'success');
                initTeacherPanel();
            } catch (err) {
                alertBox(err.message, 'خطا', 'error');
            }
        });

        await Promise.all([loadTeacherTasks(), loadTeacherStudents()]);
    }

    async function loadTeacherTasks() {
        const box = document.getElementById('tp-tasks-list');
        if (!box) return;
        try {
            const data = await api('/api/teacher/tasks');
            const list = data.tasks || [];
            if (!list.length) {
                box.innerHTML = '<p style="opacity:.75">هنوز تکلیفی ثبت نشده است.</p>';
                return;
            }
            box.innerHTML = list.map(t => `
                <div class="tt-row">
                    <div>
                        <b>${faDigits(esc(t.title))}</b>
                        <small style="display:block;opacity:.8">پایه ${esc(t.grade)} · ${esc(t.chapter || 'عمومی')} · تحویل: ${faNum(t.submission_count)} (درست: ${faNum(t.correct_count)}${t.pending_count ? ` · <span class="tt-pending">در انتظار بررسی: ${faNum(t.pending_count)}</span>` : ''})${t.due_date ? ` · مهلت: ${faNum(t.due_date)}` : ''}${t.has_attachment ? ' · 📎 پیوست' : ''}</small>
                    </div>
                    <div style="display:flex;gap:8px">
                        <button type="button" class="tt-btn ghost" data-tp-subs="${t.id}">مشاهده و بررسی پاسخ‌ها</button>
                        <button type="button" class="tt-btn danger" data-tp-del="${t.id}">حذف</button>
                    </div>
                </div>
                <div id="tp-subs-${t.id}" class="tt-subs-box" hidden></div>
            `).join('');

            box.querySelectorAll('[data-tp-del]').forEach(btn => {
                btn.addEventListener('click', async () => {
                    try {
                        await api(`/api/teacher/tasks/${btn.getAttribute('data-tp-del')}`, { method: 'DELETE' });
                        loadTeacherTasks();
                    } catch (err) {
                        alertBox(err.message, 'خطا', 'error');
                    }
                });
            });
            box.querySelectorAll('[data-tp-subs]').forEach(btn => {
                btn.addEventListener('click', () => openSubmissions(btn.getAttribute('data-tp-subs')));
            });
        } catch (err) {
            box.innerHTML = `<p>❌ ${esc(err.message)}</p>`;
        }
    }

    /* ─── مودال بررسی تحویل‌ها ───────────────────────────────────── */
    function closeSubmissionsModal() {
        document.getElementById('tp-subs-modal')?.remove();
        document.removeEventListener('keydown', tpModalEsc);
    }

    function tpModalEsc(e) {
        if (e.key === 'Escape') closeSubmissionsModal();
    }

    async function openSubmissions(taskId) {
        closeSubmissionsModal();
        const wrap = document.createElement('div');
        wrap.id = 'tp-subs-modal';
        wrap.className = 'tp-modal';
        wrap.innerHTML = `
            <div class="tp-modal__backdrop" data-tp-close></div>
            <div class="tp-modal__panel" role="dialog" aria-modal="true" aria-label="بررسی تحویل‌ها">
                <div class="tp-modal__head">
                    <h3>📥 تحویل‌های تکلیف</h3>
                    <button type="button" class="tp-modal__close" data-tp-close aria-label="بستن">✕</button>
                </div>
                <div class="tp-modal__body" id="tp-modal-body"><div class="adm-loading"><div class="spin"></div>در حال بارگذاری…</div></div>
            </div>`;
        document.body.appendChild(wrap);
        wrap.querySelectorAll('[data-tp-close]').forEach(el => el.addEventListener('click', closeSubmissionsModal));
        document.addEventListener('keydown', tpModalEsc);
        await renderSubmissions(taskId);
    }

    async function renderSubmissions(taskId) {
        const body = document.getElementById('tp-modal-body');
        if (!body) return;
        let subs;
        try {
            const res = await api(`/api/teacher/tasks/${taskId}/submissions`);
            subs = res.submissions || [];
        } catch (err) {
            body.innerHTML = `<div class="tt-empty">❌ ${esc(err.message)}</div>`;
            return;
        }
        if (!subs.length) {
            body.innerHTML = '<div class="tt-empty">هنوز دانش‌آموزی تحویل نداده است.</div>';
            return;
        }
        body.innerHTML = subs.map(s => {
            const meta = STATUS_META[s.status] || STATUS_META.pending;
            const answer = s.selected_index >= 0
                ? `گزینهٔ ${faNum(s.selected_index + 1)} ${s.is_correct ? '✅' : '❌'}`
                : (s.answer_text ? esc(s.answer_text) : '<i>بدون متن پاسخ</i>');
            const isMcq = s.selected_index >= 0;
            const fileLink = s.has_file
                ? `<a class="tt-file-link" href="${esc(s.file_url)}" target="_blank" rel="noopener">📎 ${esc(s.file_name || 'فایل تحویل')} (${fmtSize(s.file_size)})</a>`
                : '';
            const history = (s.history || []).length
                ? `<details class="tt-history"><summary>سابقهٔ ${faNum((s.history || []).length)} ارسال قبلی</summary>${(s.history || []).map(h => `<div>• ${esc(h.answer_text || (h.selected_index >= 0 ? `گزینهٔ ${faNum(h.selected_index + 1)}` : 'بدون متن'))} — ${esc(h.feedback || '')}</div>`).join('')}</details>`
                : '';
            const locked = isMcq || s.status === 'correct';
            return `
                <div class="tp-sub ${s.status === 'correct' ? 'tp-sub--ok' : (s.status === 'wrong' ? 'tp-sub--bad' : '')}" data-sub-row="${s.user_id}">
                    <div class="tp-sub__head">
                        <b>${esc(s.fullname || s.username)}</b>
                        <small>پایه ${esc(s.grade)} · ${faNum(s.attempt || 1)} ارسال${s.late ? ' · ⏰ تأخیر' : ''}</small>
                        <span class="tt-status ${meta.cls}">${meta.icon} ${meta.label}</span>
                        ${s.returned ? '<span class="tt-status tts-rework">🔁 برگشت برای اصلاح</span>' : ''}
                    </div>
                    <div class="tp-sub__answer">${answer}</div>
                    ${fileLink}
                    ${s.feedback ? `<div class="tt-feedback">💬 ${esc(s.feedback)}${s.score >= 0 ? ` · نمره: ${faNum(s.score)}` : ''}</div>` : ''}
                    ${s.xp_awarded > 0 ? `<small class="tp-sub__xp">+${faNum(s.xp_awarded)} XP پرداخت شده</small>` : ''}
                    ${history}
                    ${locked ? '' : `
                    <div class="tp-review">
                        <label class="tp-review__score">نمره (۰ تا ۱۰۰)
                            <input type="number" min="0" max="100" value="${s.score >= 0 ? s.score : ''}" placeholder="اختیاری" data-review-score="${s.user_id}">
                        </label>
                        <input type="text" maxlength="1000" placeholder="بازخورد برای دانش‌آموز…" value="${esc(s.feedback || '')}" data-review-feedback="${s.user_id}">
                        <div class="tp-review__btns">
                            <button type="button" class="tt-btn" data-review="correct" data-uid="${s.user_id}">✅ تأیید (درست)</button>
                            <button type="button" class="tt-btn danger" data-review="wrong" data-uid="${s.user_id}">❌ غلط</button>
                            <button type="button" class="tt-btn ghost" data-review="needs_review" data-uid="${s.user_id}">💾 ذخیرهٔ یادداشت</button>
                            <button type="button" class="tt-btn ghost" data-return="${s.user_id}">🔁 برگشت برای اصلاح</button>
                        </div>
                    </div>`}
                </div>`;
        }).join('');

        body.querySelectorAll('[data-review]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const targetUid = Number(btn.getAttribute('data-uid'));
                const scoreRaw = body.querySelector(`[data-review-score="${targetUid}"]`)?.value;
                const feedback = body.querySelector(`[data-review-feedback="${targetUid}"]`)?.value || '';
                btn.disabled = true;
                try {
                    const res = await api(`/api/teacher/tasks/${taskId}/review`, {
                        method: 'POST',
                        body: {
                            user_id: targetUid,
                            status: btn.getAttribute('data-review'),
                            score: scoreRaw === '' ? -1 : Number(scoreRaw),
                            feedback,
                        },
                    });
                    alertBox(res.message, 'بررسی تحویل', 'success');
                    await renderSubmissions(taskId);
                    loadTeacherTasks();
                } catch (err) {
                    btn.disabled = false;
                    alertBox(err.message, 'خطا', 'error');
                }
            });
        });
        body.querySelectorAll('[data-return]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const targetUid = Number(btn.getAttribute('data-return'));
                const feedback = body.querySelector(`[data-review-feedback="${targetUid}"]`)?.value || '';
                btn.disabled = true;
                try {
                    const res = await api(`/api/teacher/tasks/${taskId}/return`, { method: 'POST', body: { user_id: targetUid, feedback } });
                    alertBox(res.message, 'برگرداندن تحویل', 'success');
                    await renderSubmissions(taskId);
                    loadTeacherTasks();
                } catch (err) {
                    btn.disabled = false;
                    alertBox(err.message, 'خطا', 'error');
                }
            });
        });
    }

    async function loadTeacherStudents() {
        const box = document.getElementById('tp-students-list');
        if (!box) return;
        try {
            const data = await api('/api/teacher/students');
            const list = data.students || [];
            if (!list.length) {
                box.innerHTML = '<p style="opacity:.75">دانش‌آموزی ثبت نشده است.</p>';
                return;
            }
            const u = currentUser() || {};
            const isAdmin = String(u.role || '').toLowerCase() === 'admin' || u.is_admin === true || String(u.username || '').toLowerCase() === 'admin';
            box.innerHTML = `<div class="tt-students-grid">${list.map(s => `
                <div class="tt-student-chip">
                    <b>${esc(s.fullname || s.username)}</b>
                    <span>پایه ${esc(s.grade || '—')} · ${faNum(s.xp || 0)} XP · ${faNum(s.tasks_done || 0)} تکلیف</span>
                    ${isAdmin ? `<select data-tp-role="${s.id}" style="margin-top:6px;width:100%;padding:4px 6px;border-radius:8px">
                        <option value="user" selected>دانش‌آموز</option>
                        <option value="teacher">معلم</option>
                        <option value="admin">ادمین</option>
                    </select>` : ''}
                </div>
            `).join('')}</div>`;
            box.querySelectorAll('[data-tp-role]').forEach(sel => {
                sel.addEventListener('change', async () => {
                    try {
                        const res = await api('/api/teacher/users/role', {
                            method: 'POST',
                            body: { user_id: Number(sel.getAttribute('data-tp-role')), role: sel.value },
                        });
                        alertBox(res.message, 'نقش کاربر', 'success');
                        loadTeacherStudents();
                    } catch (err) {
                        alertBox(err.message, 'خطا', 'error');
                    }
                });
            });
        } catch (err) {
            box.innerHTML = `<p>❌ ${esc(err.message)}</p>`;
        }
    }

    window.initStudentTasksPanel = initStudentTasksPanel;
    window.initTeacherPanel = initTeacherPanel;
    window.refreshTeacherButton = refreshTeacherButton;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', refreshTeacherButton);
    } else {
        refreshTeacherButton(); /* لود تنبل بعد از DOMContentLoaded */
    }
    window.addEventListener('user:refreshed', refreshTeacherButton);
})();
