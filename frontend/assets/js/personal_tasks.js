/**
 * personal_tasks.js — تسک‌های شخصی و برنامه‌ریز هوشمند دانش‌آموز/کاربر (جدا از تکالیف معلم)
 * + یکپارچه‌سازی مستقیم با تایمر شناور پومودورو
 */
(function () {
    'use strict';

    const LOCAL_KEY = 'math_personal_tasks_v1';
    const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
    const fa = (n) => String(n == null ? '' : n).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
    const esc = (s) => String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    let cachedTasks = [];
    let currentFilter = 'all';
    let aiSuggestions = [];

    function activeUser() {
        try {
            if (typeof window.getActiveUser === 'function') return window.getActiveUser();
            const raw = sessionStorage.getItem('user') || localStorage.getItem('user');
            return raw ? JSON.parse(raw) : null;
        } catch { return null; }
    }

    function isGuest() {
        const u = activeUser();
        return !u || !u.id || Number(u.id) <= 0 || u.is_guest === true;
    }

    function loadLocal() {
        try {
            const raw = localStorage.getItem(LOCAL_KEY);
            const arr = raw ? JSON.parse(raw) : [];
            return Array.isArray(arr) ? arr : [];
        } catch { return []; }
    }

    function saveLocal(tasks) {
        try {
            localStorage.setItem(LOCAL_KEY, JSON.stringify(tasks));
        } catch {}
    }

    function notifyUpdated() {
        window.dispatchEvent(new CustomEvent('personalTasksUpdated', { detail: { tasks: cachedTasks } }));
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

    async function loadTasks() {
        if (isGuest()) {
            cachedTasks = loadLocal();
            notifyUpdated();
            return cachedTasks;
        }
        try {
            const data = await api('/api/personal-tasks');
            cachedTasks = Array.isArray(data.tasks) ? data.tasks : [];
            notifyUpdated();
            return cachedTasks;
        } catch {
            cachedTasks = loadLocal();
            notifyUpdated();
            return cachedTasks;
        }
    }

    async function addTasks(items) {
        const list = Array.isArray(items) ? items : [items];
        if (!list.length) return [];
        if (isGuest()) {
            const cur = loadLocal();
            let maxId = cur.reduce((m, t) => Math.max(m, Number(t.id) || 0), 0);
            const created = list.map((it) => ({
                id: ++maxId,
                user_id: 0,
                title: String(it.title || '').trim(),
                description: String(it.description || '').trim(),
                grade: String(it.grade || activeUser()?.grade || '8'),
                estimated_pomodoros: Math.max(1, Number(it.estimated_pomodoros) || 1),
                completed_pomodoros: 0,
                focus_minutes: Math.max(5, Math.min(180, Number(it.focus_minutes) || 25)),
                priority: it.priority || 'normal',
                status: 'todo',
                ai_generated: it.ai_generated ? 1 : 0,
                created_at: new Date().toISOString(),
            })).filter((t) => t.title);
            cachedTasks = [...created.reverse(), ...cur];
            saveLocal(cachedTasks);
            notifyUpdated();
            return created;
        }
        const data = await api('/api/personal-tasks', { method: 'POST', body: { tasks: list } });
        await loadTasks();
        return data.tasks || [];
    }

    async function toggleTaskDone(taskId) {
        const t = cachedTasks.find((x) => Number(x.id) === Number(taskId));
        if (!t) return;
        const nextStatus = t.status === 'done' ? 'todo' : 'done';
        if (isGuest()) {
            t.status = nextStatus;
            saveLocal(cachedTasks);
            notifyUpdated();
            renderList();
            return;
        }
        await api(`/api/personal-tasks/${taskId}`, { method: 'PATCH', body: { status: nextStatus } });
        await loadTasks();
        renderList();
    }

    async function deleteTask(taskId) {
        if (isGuest()) {
            cachedTasks = cachedTasks.filter((x) => Number(x.id) !== Number(taskId));
            saveLocal(cachedTasks);
            notifyUpdated();
            renderList();
            return;
        }
        await api(`/api/personal-tasks/${taskId}`, { method: 'DELETE' });
        await loadTasks();
        renderList();
    }

    async function recordPomodoro(taskId) {
        if (!taskId) return null;
        const idNum = Number(taskId);
        if (isGuest()) {
            const t = cachedTasks.find((x) => Number(x.id) === idNum);
            if (!t) return null;
            t.completed_pomodoros = Number(t.completed_pomodoros || 0) + 1;
            t.status = t.completed_pomodoros >= Number(t.estimated_pomodoros || 1) ? 'done' : 'in_progress';
            saveLocal(cachedTasks);
            notifyUpdated();
            renderList();
            return t;
        }
        try {
            const data = await api(`/api/personal-tasks/${idNum}/pomodoro-complete`, { method: 'POST' });
            await loadTasks();
            renderList();
            return data.task || null;
        } catch {
            return null;
        }
    }

    function priorityMeta(p) {
        if (p === 'high') return { label: 'اولویت بالا', cls: 'pt-prio--high' };
        if (p === 'low') return { label: 'سبک', cls: 'pt-prio--low' };
        return { label: 'معمولی', cls: 'pt-prio--normal' };
    }

    function renderSuggestions() {
        const box = document.getElementById('pt-ai-suggestions');
        if (!box) return;
        if (!aiSuggestions.length) {
            box.hidden = true;
            box.innerHTML = '';
            return;
        }
        box.hidden = false;
        box.innerHTML = `
            <div class="pt-ai-head">
                <strong>✨ پیشنهادهای هوش مصنوعی (${fa(aiSuggestions.length)} تسک) — پیش‌نمایش و ویرایش</strong>
                <div class="pt-ai-head__actions">
                    <button type="button" class="tt-btn pt-add-all-btn" id="pt-add-all-ai">➕ افزودن همه به لیست من</button>
                    <button type="button" class="tt-btn ghost" id="pt-clear-ai">✕ بستن</button>
                </div>
            </div>
            <div class="pt-ai-list">
                ${aiSuggestions.map((s, idx) => `
                    <div class="pt-ai-item">
                        <div class="pt-ai-item__body">
                            <input type="text" class="pt-ai-item__edit" data-edit-ai-idx="${idx}" value="${esc(s.title)}" aria-label="عنوان تسک پیشنهادی">
                            ${s.description ? `<div class="pt-ai-item__desc">${esc(s.description)}</div>` : ''}
                            <div class="pt-ai-item__meta">🍅 ${fa(s.estimated_pomodoros || 1)} دور × ${fa(s.focus_minutes || 25)} دقیقه</div>
                        </div>
                        <div class="pt-ai-item__actions">
                            <button type="button" class="tt-btn ghost" data-add-ai-idx="${idx}">➕ افزودن</button>
                            <button type="button" class="pt-del-btn" data-drop-ai-idx="${idx}" title="حذف پیشنهاد">🗑️</button>
                        </div>
                    </div>
                `).join('')}
            </div>
        `;
        box.querySelectorAll('[data-edit-ai-idx]').forEach((inp) => {
            inp.addEventListener('input', () => {
                const idx = Number(inp.getAttribute('data-edit-ai-idx'));
                if (aiSuggestions[idx]) aiSuggestions[idx].title = inp.value;
            });
        });
        document.getElementById('pt-clear-ai')?.addEventListener('click', () => {
            aiSuggestions = [];
            renderSuggestions();
        });
        document.getElementById('pt-add-all-ai')?.addEventListener('click', async () => {
            const btnAll = document.getElementById('pt-add-all-ai');
            if (btnAll) btnAll.disabled = true;
            try {
                const grade = document.getElementById('pt-ai-grade')?.value || '8';
                const valid = aiSuggestions.filter((s) => String(s.title || '').trim());
                await addTasks(valid.map((s) => ({ ...s, title: String(s.title).trim(), grade, ai_generated: 1 })));
                aiSuggestions = [];
                renderSuggestions();
                renderList();
                if (typeof showAppAlert === 'function') showAppAlert('همهٔ تسک‌های پیشنهادی به لیست شما اضافه شدند!', 'برنامه آماده است', 'success');
            } catch (err) {
                if (btnAll) btnAll.disabled = false;
                if (typeof showAppAlert === 'function') showAppAlert(err.message || 'خطا در افزودن تسک‌ها', 'خطا', 'error');
            }
        });
        box.querySelectorAll('[data-add-ai-idx]').forEach((btn) => {
            btn.addEventListener('click', async () => {
                btn.disabled = true;
                try {
                    const idx = Number(btn.getAttribute('data-add-ai-idx'));
                    const item = aiSuggestions[idx];
                    if (!item) return;
                    const title = String(item.title || '').trim();
                    if (!title) {
                        if (typeof showAppAlert === 'function') showAppAlert('عنوان تسک نمی‌تواند خالی باشد.', 'توجه', 'warning');
                        btn.disabled = false;
                        return;
                    }
                    const grade = document.getElementById('pt-ai-grade')?.value || '8';
                    await addTasks([{ ...item, title, grade, ai_generated: 1 }]);
                    aiSuggestions.splice(idx, 1);
                    renderSuggestions();
                    renderList();
                } catch (err) {
                    btn.disabled = false;
                    if (typeof showAppAlert === 'function') showAppAlert(err.message || 'خطا در افزودن تسک', 'خطا', 'error');
                }
            });
        });
        box.querySelectorAll('[data-drop-ai-idx]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const idx = Number(btn.getAttribute('data-drop-ai-idx'));
                aiSuggestions.splice(idx, 1);
                renderSuggestions();
            });
        });
    }

    function renderList() {
        const listEl = document.getElementById('pt-tasks-list');
        if (!listEl) return;
        const filtered = cachedTasks.filter((t) => {
            if (currentFilter === 'active') return t.status !== 'done';
            if (currentFilter === 'done') return t.status === 'done';
            return true;
        });

        const total = cachedTasks.length;
        const doneCount = cachedTasks.filter((t) => t.status === 'done').length;
        const statsEl = document.getElementById('pt-stats-pill');
        if (statsEl) statsEl.textContent = `${fa(doneCount)} از ${fa(total)} تسک تکمیل شده`;

        if (!filtered.length) {
            listEl.innerHTML = `
                <div class="tt-empty">
                    <div style="font-size:2.2rem">🍅</div>
                    <h3>هنوز تسک شخصی در این بخش ندارید</h3>
                    <p>بالا هدفتان را به هوش مصنوعی بدهید یا دستی یک تسک بسازید و با پومودورو انجامش دهید!</p>
                </div>`;
            return;
        }

        listEl.innerHTML = filtered.map((t) => {
            const pr = priorityMeta(t.priority);
            const est = Math.max(1, Number(t.estimated_pomodoros) || 1);
            const comp = Math.max(0, Number(t.completed_pomodoros) || 0);
            const pct = Math.min(100, Math.round((comp / est) * 100));
            const isDone = t.status === 'done';
            return `
                <article class="pt-card ${isDone ? 'is-done' : ''}">
                    <div class="pt-card__top">
                        <div class="pt-badges">
                            <span class="pt-prio ${pr.cls}">${pr.label}</span>
                            ${t.ai_generated ? '<span class="pt-ai-badge">✨ هوش مصنوعی</span>' : ''}
                            <span class="pt-dur-badge">⏱ ${fa(t.focus_minutes || 25)} دقیقه</span>
                        </div>
                        <span class="pt-pomo-count">🍅 ${fa(comp)} از ${fa(est)}</span>
                    </div>
                    <h4 class="pt-card__title">${esc(t.title)}</h4>
                    ${t.description ? `<p class="pt-card__desc">${esc(t.description)}</p>` : ''}
                    <div class="pt-progress"><div class="pt-progress__bar" style="width:${pct}%"></div></div>
                    <div class="pt-card__actions">
                        ${!isDone ? `<button type="button" class="tt-btn pt-start-pomo" data-pt-pomo="${t.id}">🍅 شروع در پومودورو</button>` : ''}
                        <button type="button" class="tt-btn tt-btn--outline" data-pt-toggle="${t.id}">${isDone ? '↺ بازگردانی' : '✅ انجام شد'}</button>
                        <button type="button" class="pt-del-btn" data-pt-del="${t.id}" title="حذف تسک">🗑️</button>
                    </div>
                </article>`;
        }).join('');

        listEl.querySelectorAll('[data-pt-pomo]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const id = Number(btn.getAttribute('data-pt-pomo'));
                const task = cachedTasks.find((x) => Number(x.id) === id);
                if (!task) return;
                if (window.PomodoroApp && typeof window.PomodoroApp.startTask === 'function') {
                    window.PomodoroApp.startTask(task);
                }
            });
        });
        listEl.querySelectorAll('[data-pt-toggle]').forEach((btn) => {
            btn.addEventListener('click', () => toggleTaskDone(btn.getAttribute('data-pt-toggle')));
        });
        listEl.querySelectorAll('[data-pt-del]').forEach((btn) => {
            btn.addEventListener('click', () => deleteTask(btn.getAttribute('data-pt-del')));
        });
    }

    async function initPersonalTasksPanel() {
        const root = document.getElementById('myplanner-root');
        if (!root) return;
        const userGrade = String(activeUser()?.grade || '8');

        root.innerHTML = `
            <div class="pt-layout">
                <section class="pt-panel pt-panel--ai">
                    <div class="pt-panel__head">
                        <h3>🤖 ساخت برنامه و تسک شخصی با هوش مصنوعی</h3>
                        <span class="pt-sep-note">کاملاً مجزا از تکالیف معلم</span>
                    </div>
                    <div class="pt-ai-form">
                        <input type="text" id="pt-ai-goal" aria-label="هدف مطالعه برای ساخت برنامه با هوش مصنوعی" placeholder="مثلاً: می‌خوام فصل ۳ هندسه هشتم و قضیهٔ فیثاغورس رو جمع‌بندی کنم…">
                        <select id="pt-ai-grade" aria-label="پایه">
                            <option value="7" ${userGrade === '7' ? 'selected' : ''}>پایه هفتم</option>
                            <option value="8" ${userGrade === '8' ? 'selected' : ''}>پایه هشتم</option>
                            <option value="9" ${userGrade === '9' ? 'selected' : ''}>پایه نهم</option>
                        </select>
                        <select id="pt-ai-minutes" aria-label="زمان کل">
                            <option value="25">۲۵ دقیقه (۱ پومودورو)</option>
                            <option value="50" selected>۵۰ دقیقه (۲ پومودورو)</option>
                            <option value="75">۷۵ دقیقه (۳ پومودورو)</option>
                            <option value="120">۱۲۰ دقیقه (جمع‌بندی کامل)</option>
                        </select>
                        <button type="button" class="tt-btn" id="pt-ai-gen-btn">✨ ساخت تسک با AI</button>
                    </div>
                    <div id="pt-ai-suggestions" class="pt-ai-suggestions" hidden></div>
                </section>

                <section class="pt-panel">
                    <div class="pt-panel__head">
                        <h3>➕ افزودن سریع تسک دستی</h3>
                    </div>
                    <form id="pt-manual-form" class="pt-manual-form">
                        <input type="text" id="pt-m-title" required aria-label="عنوان تسک شخصی" placeholder="عنوان تسک شخصی شما (مثلاً: حل ۱۰ تمرین معادله خطی)">
                        <input type="number" id="pt-m-min" min="5" max="180" value="25" title="دقیقه هر پومودورو" aria-label="دقیقه هر پومودورو" placeholder="دقیقه">
                        <input type="number" id="pt-m-est" min="1" max="12" value="1" title="تعداد دور پومودورو" aria-label="تعداد دور پومودورو" placeholder="تعداد دور">
                        <select id="pt-m-prio" aria-label="اولویت">
                            <option value="high">اولویت بالا</option>
                            <option value="normal" selected>معمولی</option>
                            <option value="low">سبک</option>
                        </select>
                        <button type="submit" class="tt-btn">افزودن تسک</button>
                    </form>
                </section>

                <section class="pt-panel">
                    <div class="pt-list-head">
                        <div class="pt-filters">
                            <button type="button" class="pt-filter-btn is-active" data-pt-filter="all">همه</button>
                            <button type="button" class="pt-filter-btn" data-pt-filter="active">در حال انجام</button>
                            <button type="button" class="pt-filter-btn" data-pt-filter="done">تکمیل‌شده</button>
                        </div>
                        <span id="pt-stats-pill" class="pt-stats-pill">در حال بارگذاری…</span>
                    </div>
                    <div id="pt-tasks-list" class="pt-grid"></div>
                </section>
            </div>
        `;

        document.getElementById('pt-ai-gen-btn')?.addEventListener('click', async () => {
            const goal = document.getElementById('pt-ai-goal')?.value.trim() || '';
            const suggBox = document.getElementById('pt-ai-suggestions');
            if (!goal) {
                if (typeof showAppAlert === 'function') showAppAlert('ابتدا هدف یا مبحث مورد نظرت را بنویس.', 'هدف خالی است', 'warning');
                return;
            }
            const btn = document.getElementById('pt-ai-gen-btn');
            const prev = btn.textContent;
            btn.disabled = true;
            btn.textContent = '⏳ در حال طراحی برنامه…';
            if (suggBox) {
                suggBox.hidden = false;
                suggBox.innerHTML = '<div class="pt-ai-loading">⏳ هوش مصنوعی در حال طراحی پیشنهادهای مطالعه است…</div>';
            }
            try {
                const grade = document.getElementById('pt-ai-grade')?.value || '8';
                const data = await api('/api/personal-tasks/ai-plan', {
                    method: 'POST',
                    body: {
                        goal,
                        grade,
                        total_minutes: Number(document.getElementById('pt-ai-minutes')?.value || 50),
                    },
                });
                const generated = Array.isArray(data.tasks) ? data.tasks : [];
                if (generated.length) {
                    aiSuggestions = generated.map((s) => ({ ...s, grade, ai_generated: 1 }));
                    renderSuggestions();
                } else {
                    aiSuggestions = [];
                    if (suggBox) {
                        suggBox.hidden = false;
                        suggBox.innerHTML = '<div class="pt-ai-feedback pt-ai-feedback--warn">پیشنهادی ساخته نشد — هدف را با جزئیات بیشتری بنویسید.</div>';
                    }
                }
            } catch (err) {
                aiSuggestions = [];
                if (suggBox) {
                    suggBox.hidden = false;
                    suggBox.innerHTML = `<div class="pt-ai-feedback pt-ai-feedback--err">❌ ${esc(err.message || 'خطا در تولید برنامه')}</div>`;
                }
                if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
            } finally {
                btn.disabled = false;
                btn.textContent = prev;
            }
        });

        document.getElementById('pt-manual-form')?.addEventListener('submit', async (e) => {
            e.preventDefault();
            const title = document.getElementById('pt-m-title')?.value.trim() || '';
            if (!title) return;
            await addTasks([{
                title,
                focus_minutes: Number(document.getElementById('pt-m-min')?.value || 25),
                estimated_pomodoros: Number(document.getElementById('pt-m-est')?.value || 1),
                priority: document.getElementById('pt-m-prio')?.value || 'normal',
                grade: userGrade,
                ai_generated: 0,
            }]);
            e.target.reset();
            document.getElementById('pt-m-min').value = 25;
            document.getElementById('pt-m-est').value = 1;
            renderList();
        });

        root.querySelectorAll('[data-pt-filter]').forEach((b) => {
            b.addEventListener('click', () => {
                currentFilter = b.getAttribute('data-pt-filter') || 'all';
                root.querySelectorAll('[data-pt-filter]').forEach((x) => x.classList.toggle('is-active', x === b));
                renderList();
            });
        });

        await loadTasks();
        renderList();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            setTimeout(() => { loadTasks(); }, 350);
        });
    } /* لود تنبل: initPersonalTasksPanel هنگام ورود به بخش داده را می‌گیرد */

    window.PersonalTasks = {
        loadTasks,
        getTasks: () => cachedTasks,
        addTasks,
        recordPomodoro,
    };
    window.initPersonalTasksPanel = initPersonalTasksPanel;
})();
