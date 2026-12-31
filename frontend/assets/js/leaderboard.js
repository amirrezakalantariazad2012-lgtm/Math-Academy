/**
 * Sidebar leaderboard + daily/weekly challenges page.
 */
(function () {
    'use strict';

    let pollTimer = null;
    let adminPollTimer = null;
    let adminActiveTab = 'create';
    let editingChallengeId = null;
    const MAX_IMAGE_BYTES = 450000;
    const MAX_IMAGES_PER_QUESTION = 12;
    const LEVEL_DEFS = [
        { id: 'easy', label: 'آسان', emoji: '🟢', points: 5, xp: 3, cls: 'easy' },
        { id: 'medium', label: 'متوسط', emoji: '🟡', points: 10, xp: 5, cls: 'medium' },
        { id: 'hard', label: 'سخت', emoji: '🔴', points: 20, xp: 10, cls: 'hard' },
    ];

    // ---------- helper ----------
    function escapeHtml(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function userInitial(name) {
        const n = String(name || '?').trim();
        return n ? n.charAt(0).toUpperCase() : '?';
    }

    function faNum(n) {
        return String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[+d]);
    }

    function getUserId() {
        if (typeof isGuestUser === 'function' && isGuestUser()) return null;
        const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
        return user?.id > 0 ? user.id : null;
    }

    function isAdminUser() {
        const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
        const name = String(user?.username || '').toLowerCase();
        return name === 'admin' || user?.is_admin === true;
    }

    function isOnlineFeature() {
        return !window.OfflineSync || window.OfflineSync.isOnline();
    }

    function medal(rank) {
        if (rank === 1) return '🥇';
        if (rank === 2) return '🥈';
        if (rank === 3) return '🥉';
        return faNum(rank);
    }

    function statusLabel(status) {
        if (status === 'approved') return '✅ تأیید شده';
        if (status === 'rejected') return '❌ رد شده';
        if (status === 'pending') return '⏳ در انتظار تأیید';
        return status || '—';
    }

    // ---------- image / upload ----------
    function readMultiImageInput(input) {
        return new Promise((resolve, reject) => {
            const files = input?.files ? Array.from(input.files) : [];
            if (!files.length) {
                resolve([]);
                return;
            }
            if (files.length > MAX_IMAGES_PER_QUESTION) {
                reject(new Error(`حداکثر ${faNum(MAX_IMAGES_PER_QUESTION)} عکس برای هر سوال مجاز است.`));
                return;
            }
            const readers = files.map(file => new Promise((res, rej) => {
                if (!file.type.startsWith('image/')) {
                    rej(new Error('فقط فایل تصویر مجاز است.'));
                    return;
                }
                if (file.size > MAX_IMAGE_BYTES) {
                    rej(new Error('حجم یکی از تصاویر بیش از حد مجاز است (حداکثر ~۴۵۰KB).'));
                    return;
                }
                const reader = new FileReader();
                reader.onload = () => res(reader.result);
                reader.onerror = () => rej(new Error('خواندن تصویر ناموفق بود.'));
                reader.readAsDataURL(file);
            }));
            Promise.all(readers).then(resolve).catch(reject);
        });
    }

    function readImageInput(input) {
        return readMultiImageInput(input).then(imgs => imgs[0] || null);
    }

    function bindImagePreview(input, previewEl) {
        if (!input || !previewEl) return;
        input.addEventListener('change', async () => {
            try {
                const dataUrl = await readImageInput(input);
                if (dataUrl) {
                    previewEl.src = dataUrl;
                    previewEl.hidden = false;
                } else {
                    previewEl.hidden = true;
                    previewEl.removeAttribute('src');
                }
            } catch (err) {
                input.value = '';
                previewEl.hidden = true;
                if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
            }
        });
    }

    function uploadZoneHtml(inputName, opts = {}) {
        const multi = opts.multi !== false;
        const label = opts.label || (multi ? 'عکس‌های پاسخ (اختیاری)' : 'انتخاب یا رها کردن تصویر پاسخ');
        const hint = opts.hint || (multi ? 'چند عکس — PNG، JPG' : 'اختیاری — PNG، JPG');
        return `
            <div class="ch-upload${multi ? ' ch-upload--multi' : ''}" data-upload data-upload-multi="${multi ? '1' : '0'}">
                <input type="file" name="${inputName}" accept="image/*"${multi ? ' multiple' : ''} hidden>
                <div class="ch-upload__zone">
                    <span class="ch-upload__icon">📷</span>
                    <div class="ch-upload__text">
                        <strong>${label}</strong>
                        <span class="ch-upload__name">${hint}</span>
                    </div>
                    <button type="button" class="ch-upload__pick">انتخاب</button>
                </div>
                <div class="ch-upload__thumbs" hidden></div>
            </div>`;
    }

    function renderUploadThumbs(zone, dataUrls) {
        const thumbs = zone?.querySelector('.ch-upload__thumbs');
        if (!thumbs) return;
        if (!dataUrls?.length) {
            thumbs.hidden = true;
            thumbs.innerHTML = '';
            return;
        }
        thumbs.hidden = false;
        thumbs.innerHTML = dataUrls.map(src =>
            `<img class="ch-upload__thumb" src="${src}" alt="پیش‌نمایش" loading="lazy">`
        ).join('');
    }

    function updateUploadLabel(zone, fileName) {
        const nameEl = zone?.querySelector('.ch-upload__name');
        if (nameEl) {
            nameEl.textContent = fileName || 'فایلی انتخاب نشده';
            nameEl.classList.toggle('ch-upload__name--ok', !!fileName);
        }
        zone?.classList.toggle('ch-upload--filled', !!fileName);
    }

    function bindUploadZones(root, previewEl) {
        const zones = [];
        if (root?.matches?.('[data-upload]')) zones.push(root);
        if (root?.querySelectorAll) zones.push(...root.querySelectorAll('[data-upload]'));
        else if (!root) zones.push(...document.querySelectorAll('[data-upload]'));
        const seen = new Set();
        zones.forEach(zone => {
            if (seen.has(zone)) return;
            seen.add(zone);
            if (zone.dataset.uploadBound === '1') return;
            zone.dataset.uploadBound = '1';
            const input = zone.querySelector('input[type="file"]');
            const pick = zone.querySelector('.ch-upload__pick');
            const open = () => input?.click();
            pick?.addEventListener('click', e => { e.preventDefault(); open(); });
            zone.querySelector('.ch-upload__zone')?.addEventListener('click', e => {
                if (e.target.closest('.ch-upload__pick')) return;
                open();
            });
            zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('ch-upload--drag'); });
            zone.addEventListener('dragleave', () => zone.classList.remove('ch-upload--drag'));
            zone.addEventListener('drop', e => {
                e.preventDefault();
                zone.classList.remove('ch-upload--drag');
                const dropped = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
                if (dropped.length && input) {
                    const dt = new DataTransfer();
                    dropped.slice(0, MAX_IMAGES_PER_QUESTION).forEach(f => dt.items.add(f));
                    input.files = dt.files;
                    input.dispatchEvent(new Event('change', { bubbles: true }));
                }
            });
            input?.addEventListener('change', async () => {
                try {
                    const files = input.files ? Array.from(input.files) : [];
                    const label = files.length > 1
                        ? `${faNum(files.length)} عکس انتخاب شد`
                        : (files[0]?.name || '');
                    updateUploadLabel(zone, label);
                    const isMulti = zone.dataset.uploadMulti === '1';
                    const dataUrls = isMulti
                        ? await readMultiImageInput(input)
                        : [await readImageInput(input)].filter(Boolean);
                    renderUploadThumbs(zone, dataUrls);
                    const localPreview = previewEl
                        || zone.closest('.ch-level')?.querySelector('.ch-level__preview')
                        || zone.closest('.ch-level__image')?.querySelector('.ch-level__preview')
                        || zone.closest('.challenge-form')?.querySelector('.challenge-form__preview');
                    if (localPreview && dataUrls[0]) {
                        localPreview.src = dataUrls[0];
                        localPreview.hidden = false;
                        localPreview.dataset.persisted = '0';
                    } else if (localPreview && !dataUrls.length) {
                        localPreview.hidden = true;
                        localPreview.removeAttribute('src');
                        delete localPreview.dataset.persisted;
                    }
                } catch (err) {
                    input.value = '';
                    updateUploadLabel(zone, '');
                    renderUploadThumbs(zone, []);
                    if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
                }
            });
        });
    }

    // ---------- admin level form ----------
    function levelQuestionRowHtml(levelId, text, index) {
        const num = faNum(index);
        return `
            <div class="ch-level__q-row" data-level="${levelId}" data-q-index="${index}">
                <span class="ch-level__q-num">${num}</span>
                <textarea class="ch-level__q-input" rows="2" placeholder="سوال ${num}…">${escapeHtml(text || '')}</textarea>
                <button type="button" class="ch-level__q-remove" title="حذف">×</button>
            </div>`;
    }

    function levelPanelHtml(def, questions, existingImage) {
        const qs = questions?.length ? questions : [];
        const rows = qs.length
            ? qs.map((q, i) => levelQuestionRowHtml(def.id, q, i + 1)).join('')
            : levelQuestionRowHtml(def.id, '', 1);
        const imgPreview = existingImage
            ? `<img class="ch-level__preview" data-level-preview="${def.id}" src="${existingImage}" data-persisted="1" alt="">`
            : `<img class="ch-level__preview" data-level-preview="${def.id}" hidden alt="">`;
        return `
            <div class="ch-level ch-level--${def.cls}" data-level-id="${def.id}">
                <header class="ch-level__head">
                    <span class="ch-level__title">${def.emoji} ${def.label}</span>
                    <div class="ch-level__rewards">
                        <label>امتیاز <input type="number" min="0" class="ch-level-pts" value="${def.points}"></label>
                        <label>XP <input type="number" min="0" class="ch-level-xp" value="${def.xp}"></label>
                    </div>
                </header>
                <div class="ch-level__image">
                    <span class="ch-level__image-label">📷 تصویر مبحث (اختیاری)</span>
                    <div class="ch-upload ch-upload--compact" data-upload>
                        <input type="file" name="level_image_${def.id}" accept="image/*" hidden>
                        <div class="ch-upload__zone">
                            <span class="ch-upload__icon">🖼️</span>
                            <div class="ch-upload__text">
                                <strong>عکس ${def.label}</strong>
                                <span class="ch-upload__name">${existingImage ? 'تصویر ذخیره‌شده' : 'PNG، JPG — حداکثر ۴۵۰KB'}</span>
                            </div>
                            <button type="button" class="ch-upload__pick">انتخاب</button>
                        </div>
                    </div>
                    ${imgPreview}
                </div>
                <div class="ch-level__questions">${rows}</div>
                <button type="button" class="ch-level__add" data-level-add="${def.id}">＋ سوال ${def.label}</button>
            </div>`;
    }

    function initAdminLevelsGrid(levelData) {
        const grid = document.getElementById('ch-levels-grid');
        if (!grid) return;
        const map = {};
        (levelData || []).forEach(l => { map[l.id] = l; });
        grid.innerHTML = LEVEL_DEFS.map(def => {
            const existing = map[def.id];
            const merged = {
                ...def,
                points: existing?.points ?? def.points,
                xp: existing?.xp ?? def.xp,
            };
            return levelPanelHtml(merged, existing?.questions || [], existing?.image || null);
        }).join('');
        bindUploadZones(grid);
    }

    function renumberLevelQuestions(levelEl) {
        levelEl?.querySelectorAll('.ch-level__q-row').forEach((row, i) => {
            const idx = i + 1;
            row.dataset.qIndex = String(idx);
            const num = row.querySelector('.ch-level__q-num');
            if (num) num.textContent = faNum(idx);
        });
    }

    function collectLevelsFromForm() {
        const levels = [];
        document.querySelectorAll('.ch-level').forEach(panel => {
            const id = panel.dataset.levelId;
            const questions = [...panel.querySelectorAll('.ch-level__q-input')]
                .map(ta => (ta.value || '').trim())
                .filter(Boolean);
            if (!questions.length) return;
            const entry = {
                id,
                points: parseInt(panel.querySelector('.ch-level-pts')?.value || '0', 10),
                xp: parseInt(panel.querySelector('.ch-level-xp')?.value || '0', 10),
                questions,
            };
            const preview = panel.querySelector('.ch-level__preview');
            if (preview?.src && preview.dataset.persisted === '1') {
                entry.image = preview.src;
            }
            levels.push(entry);
        });
        return levels;
    }

    async function collectLevelsWithImagesFromForm() {
        const levels = [];
        for (const panel of document.querySelectorAll('.ch-level')) {
            const id = panel.dataset.levelId;
            const questions = [...panel.querySelectorAll('.ch-level__q-input')]
                .map(ta => (ta.value || '').trim())
                .filter(Boolean);
            if (!questions.length) continue;
            const entry = {
                id,
                points: parseInt(panel.querySelector('.ch-level-pts')?.value || '0', 10),
                xp: parseInt(panel.querySelector('.ch-level-xp')?.value || '0', 10),
                questions,
            };
            const imgInput = panel.querySelector(`input[name="level_image_${id}"]`);
            const newImg = await readImageInput(imgInput);
            if (newImg) {
                entry.image = newImg;
            } else {
                const preview = panel.querySelector('.ch-level__preview');
                if (preview?.src && preview.dataset.persisted === '1') {
                    entry.image = preview.src;
                }
            }
            levels.push(entry);
        }
        return levels;
    }

    function appendQuestionsToLevel(levelId, questions) {
        const panel = document.querySelector(`.ch-level[data-level-id="${levelId}"]`);
        if (!panel) return;
        const list = panel.querySelector('.ch-level__questions');
        if (!list) return;
        const existing = [...list.querySelectorAll('.ch-level__q-input')]
            .map(ta => (ta.value || '').trim())
            .filter(Boolean);
        const merged = [...existing, ...(questions || []).filter(Boolean)];
        list.innerHTML = merged.length
            ? merged.map((q, i) => levelQuestionRowHtml(levelId, q, i + 1)).join('')
            : levelQuestionRowHtml(levelId, '', 1);
    }

    // ---------- display formatting ----------
    function formatAnswersForDisplay(answerText) {
        const raw = (answerText || '').trim();
        if (!raw) return '—';
        if (raw.startsWith('{')) {
            try {
                const data = JSON.parse(raw);
                const levels = data.levels || {};
                const qImages = data.question_images || {};
                const lines = [];
                LEVEL_DEFS.forEach(def => {
                    const items = levels[def.id];
                    if (!items?.length) return;
                    if (!items.some(a => String(a || '').trim())) return;
                    lines.push(`${def.emoji} ${def.label}:`);
                    items.forEach((a, i) => {
                        const t = String(a || '').trim();
                        const imgs = qImages[def.id]?.[i];
                        const imgCount = Array.isArray(imgs) ? imgs.length : (imgs ? 1 : 0);
                        if (t) lines.push(`  ${faNum(i + 1)}. ${t}${imgCount ? ` 📷×${faNum(imgCount)}` : ''}`);
                        else if (imgCount) lines.push(`  ${faNum(i + 1)}. 📷 ${faNum(imgCount)} عکس`);
                    });
                });
                if (lines.length) return lines.join('\n');
            } catch { /* fall through */ }
        }
        return raw;
    }

    function renderSubmissionImages(sub) {
        const imgs = [];
        const qImgs = sub?.question_images || {};
        Object.values(qImgs).forEach(levelArr => {
            if (!Array.isArray(levelArr)) return;
            levelArr.forEach(qList => {
                if (Array.isArray(qList)) imgs.push(...qList);
                else if (qList) imgs.push(qList);
            });
        });
        if (sub?.answer_image && !imgs.includes(sub.answer_image)) {
            imgs.unshift(sub.answer_image);
        }
        const safeImg = (s) => {
            const v = String(s || '').trim();
            if (/^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(v)) return v;
            if (/^\/(?:assets|api\/challenges\/image)\/[^\s"'<>]+$/.test(v)) return v;
            return '';
        };
        const safeImgs = imgs.map(safeImg).filter(Boolean);
        if (!safeImgs.length) return '';
        return `<div class="challenge-card__answer-imgs">${safeImgs.map(src =>
            `<img class="challenge-card__answer-img" src="${escapeHtml(src)}" alt="عکس پاسخ" loading="lazy">`
        ).join('')}</div>`;
    }

    function renderUserLevelSections(ch) {
        const levels = ch.levels?.length ? ch.levels : null;
        if (!levels) {
            return `<div class="challenge-card__question">${escapeHtml(ch.question_text || '')}</div>`;
        }
        return levels.map(level =>
            `<section class="ch-user-level ch-user-level--${level.id}">
                <header class="ch-user-level__head">
                    <span>${level.emoji || ''} ${escapeHtml(level.label)}</span>
                    <span class="ch-user-level__reward">+${faNum(level.points)} امتیاز · +${faNum(level.xp)} XP</span>
                </header>
                ${level.image ? `<img class="ch-user-level__img" src="${level.image}" alt="تصویر ${escapeHtml(level.label)}" loading="lazy">` : ''}
                <ol class="ch-user-level__qs">
                    ${(level.questions || []).map((q, i) =>
                        `<li class="ch-user-level__q">
                            <p class="ch-user-level__q-text">${escapeHtml(q)}</p>
                            <textarea name="ans_${level.id}_${i}" rows="2" placeholder="پاسخ سوال ${faNum(i + 1)}…" required></textarea>
                            ${uploadZoneHtml(`img_${level.id}_${i}`, { label: `📷 عکس‌های سوال ${faNum(i + 1)}`, hint: 'چند عکس — اختیاری' })}
                        </li>`
                    ).join('')}
                </ol>
            </section>`
        ).join('');
    }

    async function collectUserAnswerImages(form, ch) {
        const images = {};
        for (const level of (ch.levels || [])) {
            images[level.id] = [];
            for (let i = 0; i < (level.questions || []).length; i += 1) {
                const input = form.querySelector(`[name="img_${level.id}_${i}"]`);
                const imgs = input ? await readMultiImageInput(input) : [];
                images[level.id].push(imgs);
            }
        }
        return images;
    }

    function collectUserAnswers(form, ch) {
        const answers = {};
        (ch.levels || []).forEach(level => {
            answers[level.id] = (level.questions || []).map((q, i) => {
                const ta = form.querySelector(`[name="ans_${level.id}_${i}"]`);
                return (ta?.value || '').trim();
            });
        });
        return answers;
    }

    // ---------- AI ----------
    async function generateQuestionsWithAi() {
        const form = document.getElementById('challenge-admin-form');
        if (!form) return;
        const userId = getUserId();
        const topic = (form.querySelector('[name="ai_topic"]')?.value || '').trim();
        const count = parseInt(form.querySelector('[name="ai_count"]')?.value || '2', 10);
        const kind = form.querySelector('[name="kind"]')?.value || 'daily';
        const level = form.querySelector('[name="ai_level"]')?.value || 'medium';
        if (!topic) throw new Error('موضوع سوال برای AI الزامی است.');
        const btn = document.getElementById('ch-ai-generate');
        if (btn) { btn.disabled = true; btn.textContent = '⏳ …'; }
        try {
            const res = await fetch('/api/challenges/admin/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ user_id: userId, topic, count, kind, level }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) throw new Error(data.error || 'تولید AI ناموفق بود');
            appendQuestionsToLevel(data.level || level, data.questions || []);
            const def = LEVEL_DEFS.find(l => l.id === (data.level || level));
            if (typeof showAppAlert === 'function') {
                showAppAlert(`${faNum((data.questions || []).length)} سوال ${def?.label || ''} اضافه شد.`, 'AI', 'success');
            }
        } finally {
            if (btn) { btn.disabled = false; btn.textContent = '✨ تولید'; }
        }
    }

    // ---------- API ----------
    async function fetchLeaderboard(limit = 8) {
        const userId = getUserId();
        const q = userId ? `?user_id=${userId}&limit=${limit}` : `?limit=${limit}`;
        const res = await fetch(`/api/leaderboard${q}`, { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.error || 'خطا در لیدربورد');
        return data;
    }

    async function fetchAdminOverview() {
        const userId = getUserId();
        if (!userId || !isAdminUser()) return null;
        const res = await fetch(`/api/challenges/admin/overview?user_id=${userId}`, { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.error || 'خطا در بارگذاری پنل ادمین');
        return data;
    }

    async function fetchAdminUsers() {
        const userId = getUserId();
        if (!userId || !isAdminUser()) return null;
        const res = await fetch(`/api/admin/users?user_id=${userId}`, { cache: 'no-store' });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.error || 'خطا در بارگذاری کاربران');
        return data;
    }

    // ---------- render functions ----------
    function renderSidebarLeaderboard(data) {
        const el = document.getElementById('sidebar-leaderboard');
        if (!el) return;

        const entries = data.entries || [];
        if (!entries.length) {
            el.innerHTML = `
                <div class="sidebar-lb__head">🏆 لیدربورد</div>
                <p class="sidebar-lb__empty">هنوز رقابتی ثبت نشده</p>`;
            return;
        }

        el.innerHTML = `
            <div class="sidebar-lb__head">🏆 لیدربورد <span class="sidebar-lb__count">${faNum(data.total_players || entries.length)} نفر</span></div>
            <ol class="sidebar-lb__list">
                ${entries.map(e =>
                    `<li class="sidebar-lb__item">
                        <span class="sidebar-lb__rank">${medal(e.rank)}</span>
                        <span class="sidebar-lb__name" title="${escapeHtml(e.fullname || e.username)}">
                            <span>${escapeHtml(e.fullname || e.username)}</span>
                            <small>${escapeHtml(e.rank_title || 'رقیب آنلاین')}</small>
                        </span>
                        <span class="sidebar-lb__score">${faNum(e.score)}</span>
                    </li>`
                ).join('')}
            </ol>
            ${data.my_rank ? `<p class="sidebar-lb__me">رتبه شما: ${faNum(data.my_rank.rank)} — قدرت ${faNum(data.my_rank.score)} · ${escapeHtml(data.my_rank.rank_title || '')}</p>` : ''}
        `;
    }

    function renderChallengeCard(kind, ch, mySub) {
        if (!ch) {
            return `
                <article class="challenge-card challenge-card--empty">
                    <h3>${kind === 'daily' ? '📅 چالش روزانه' : '📆 چالش هفتگی'}</h3>
                    <p>چالش فعالی وجود ندارد. ادمین از پنل ادمین سوال بارگذاری می‌کند.</p>
                </article>`;
        }
        const sub = mySub || null;
        const questionImg = ch.question_image
            ? `<img class="challenge-card__img" src="${ch.question_image}" alt="تصویر سوال">`
            : '';
        const totalPts = ch.levels?.length
            ? ch.levels.reduce((s, l) => s + (l.points || 0), 0)
            : ch.default_points;
        const totalXp = ch.levels?.length
            ? ch.levels.reduce((s, l) => s + (l.xp || 0), 0)
            : ch.default_xp;
        let formHtml = '';
        if (sub) {
            const ansDisplay = formatAnswersForDisplay(sub.answer_text);
            formHtml = `
                <div class="challenge-card__status">
                    <p>${statusLabel(sub.status)}</p>
                    ${sub.status === 'approved'
                        ? `<p class="challenge-card__reward">+${faNum(sub.points_awarded)} امتیاز · +${faNum(sub.xp_awarded)} XP</p>`
                        : ''}
                    <pre class="challenge-card__answer">${escapeHtml(ansDisplay)}</pre>
                    ${renderSubmissionImages(sub)}
                    ${sub.status !== 'approved' ? `
                        <button type="button" class="aie-btn aie-btn--ghost challenge-ai-feedback-btn"
                                data-ch-title="${escapeHtml(ch.title || '')}"
                                data-ch-question="${escapeHtml(ch.question_text || '')}"
                                data-my-answer="${escapeHtml(ansDisplay)}"
                                data-sub-status="${escapeHtml(sub.status || '')}">🤖 بازخورد هوشمند</button>
                        <div class="challenge-ai-feedback-out" hidden></div>` : ''}
                </div>`;
        } else {
            const hasLevels = ch.levels?.length;
            formHtml = `
                <form class="challenge-form" data-challenge-id="${ch.id}" data-has-levels="${hasLevels ? '1' : '0'}"
                      data-levels-json="${encodeURIComponent(JSON.stringify(ch.levels || []))}">
                    ${hasLevels
                        ? renderUserLevelSections(ch)
                        : `<div class="challenge-card__question">${escapeHtml(ch.question_text || '')}</div>
                           <textarea rows="3" placeholder="پاسخ خود را بنویسید…"></textarea>
                           ${uploadZoneHtml('answer_image', { label: 'عکس‌های پاسخ', hint: 'چند عکس — اختیاری' })}
                           <img class="challenge-form__preview" hidden alt="پیش‌نمایش">`}
                    <button type="submit" class="challenge-form__btn">📤 ارسال پاسخ‌ها</button>
                </form>`;
        }
        return `
            <article class="challenge-card" data-kind="${kind}">
                <header class="challenge-card__head">
                    <h3>${kind === 'daily' ? '📅 چالش روزانه' : '📆 چالش هفتگی'}</h3>
                    <span class="challenge-card__reward-hint">تا ${faNum(totalPts)} امتیاز · ${faNum(totalXp)} XP</span>
                </header>
                <p class="challenge-card__title">${escapeHtml(ch.title)}</p>
                ${questionImg}
                ${formHtml}
            </article>`;
    }

    function renderFullLeaderboard(data) {
        const el = document.getElementById('challenge-leaderboard-full');
        const metaEl = document.getElementById('challenge-lb-meta');
        if (!el) return;
        const entries = data.entries || [];
        if (metaEl) {
            const parts = [`${faNum(data.total_players || entries.length)} نفر`];
            const myRankNum = data.my_rank?.rank ?? null;
            if (myRankNum) parts.push(`رتبه شما: ${faNum(myRankNum)}`);
            if (data.updated_at) parts.push('بروز');
            metaEl.textContent = parts.join(' · ');
        }
        if (!entries.length) {
            el.innerHTML = '<p class="challenge-lb-empty">هنوز کاربری در لیدربورد نیست.</p>';
            return;
        }
        el.innerHTML = `
            <div class="challenge-lb-wrap">
                <table class="challenge-lb-table">
                    <thead>
                        <tr>
                            <th>رتبه</th>
                            <th>نام</th>
                            <th>پایه</th>
                            <th>XP</th>
                            <th>چالش</th>
                            <th>فعالیت</th>
                            <th>دستگاه</th>
                            <th>قدرت</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${entries.map(e => {
                            const myRankNum = data.my_rank?.rank ?? null;
                            return `
                            <tr class="challenge-lb-row${e.rank <= 3 ? ` challenge-lb-row--${e.rank}` : ''}${myRankNum === e.rank ? ' challenge-lb-row--me' : ''}">
                                <td data-label="رتبه"><span class="challenge-lb-rank">${medal(e.rank)}</span></td>
                                <td data-label="نام">
                                    <span class="challenge-lb-name">
                                        <span>${escapeHtml(e.fullname || e.username || 'کاربر')}</span>
                                        <span class="challenge-lb-name__user">${escapeHtml(e.rank_title || 'رقیب آنلاین')}</span>
                                    </span>
                                </td>
                                <td data-label="پایه"><span class="challenge-lb-badge">${escapeHtml(e.grade || '—')}</span></td>
                                <td data-label="XP">${faNum(e.xp)}</td>
                                <td data-label="چالش">${faNum(e.challenge_points)}</td>
                                <td data-label="فعالیت">${faNum(e.approved_count || 0)} تأیید · ${faNum(e.active_days || 0)} روز</td>
                                <td data-label="دستگاه">${faNum(e.device_count || 1)}</td>
                                <td data-label="قدرت"><strong>${faNum(e.score)}</strong><small class="challenge-lb-base">خام ${faNum(e.base_score ?? ((e.xp || 0) + (e.challenge_points || 0)))}</small></td>
                            </tr>`;
                        }).join('')}
                    </tbody>
                </table>
            </div>`;
    }

    function renderAdminStats(overview) {
        lastAdminOverview = overview;
        const pending = overview.pending_count || 0;
        const active = overview.active || {};
        const createStatus = overview.create_status || {};
        const pendingEl = document.getElementById('ch-stat-pending');
        const dailyEl = document.getElementById('ch-stat-daily');
        const weeklyEl = document.getElementById('ch-stat-weekly');
        const hintEl = document.getElementById('ch-admin-create-hint');
        const badge = document.getElementById('ch-admin-tab-badge');
        const kindSel = document.getElementById('ch-kind-select');
        const submitBtn = document.querySelector('#challenge-admin-form button[type="submit"]');
        if (pendingEl) pendingEl.textContent = faNum(pending);
        if (dailyEl) dailyEl.textContent = active.daily ? '✓' : '—';
        if (weeklyEl) weeklyEl.textContent = active.weekly ? '✓' : '—';
        const kind = kindSel?.value || 'daily';
        const st = createStatus[kind] || {};
        if (hintEl) {
            if (st.can_create === false && st.message) {
                hintEl.hidden = false;
                hintEl.className = 'ch-admin__create-hint ch-admin__create-hint--warn';
                hintEl.textContent = st.message;
            } else if (st.can_create) {
                hintEl.hidden = false;
                hintEl.className = 'ch-admin__create-hint ch-admin__create-hint--ok';
                hintEl.textContent = kind === 'weekly'
                    ? '✅ دوره هفتگی — می‌توانید سوالات جدید بگذارید.'
                    : '✅ دوره روزانه (۲۴ ساعت) — می‌توانید سوالات جدید بگذارید.';
            } else {
                hintEl.hidden = true;
            }
        }
        if (submitBtn && !document.getElementById('ch-edit-id')?.value) {
            submitBtn.disabled = st.can_create === false;
        }
        if (badge) {
            badge.hidden = pending <= 0;
            badge.textContent = faNum(pending);
        }
    }

    function renderAdminPending(pending) {
        const el = document.getElementById('ch-admin-pending-list');
        if (!el) return;
        if (!pending?.length) {
            el.innerHTML = `
                <div class="ch-admin__empty">
                    <p>🎉 پاسخ در انتظار تأیید نیست</p>
                    <p style="font-size:0.8rem;opacity:0.7">پاسخ‌های جدید اینجا نمایش داده می‌شوند</p>
                </div>`;
            return;
        }
        el.innerHTML = pending.map(sub => {
            const name = escapeHtml(sub.fullname || sub.username);
            const user = '';  // 1.8: no raw @handle in student-facing lists
            const kind = sub.challenge_kind === 'weekly' ? '📆 هفتگی' : '📅 روزانه';
            const safeAv = (sub.avatar && /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(String(sub.avatar).trim()))
                ? String(sub.avatar).trim() : '';
            const avatar = safeAv
                ? `<img src="${escapeHtml(safeAv)}" alt="">`
                : userInitial(sub.fullname || sub.username);
            const answerImg = renderSubmissionImages(sub);
            const pts = sub.default_points ?? 10;
            const xp = sub.default_xp ?? 5;
            const answer = sub.answer_text
                ? `<pre class="ch-admin__answer">${escapeHtml(formatAnswersForDisplay(sub.answer_text))}</pre>`
                : '';
            return `
                <article class="ch-admin__card" data-submission-id="${sub.id}">
                    <div class="ch-admin__avatar">${avatar}</div>
                    <div class="ch-admin__card-body">
                        <div class="ch-admin__card-top">
                            <div>
                                <div class="ch-admin__user-name">${name}</div>
                                <div class="ch-admin__user-meta">@${user} · پایه ${escapeHtml(sub.grade || '—')} · XP ${faNum(sub.xp || 0)}</div>
                            </div>
                            <span class="ch-admin__kind-badge">${kind}</span>
                        </div>
                        <div class="ch-admin__user-meta">${escapeHtml(sub.challenge_title || '')} · #${faNum(sub.id)}</div>
                        ${answer}
                        ${answerImg}
                        <div class="ch-admin__reward-row">
                            <label>امتیاز <input type="number" min="0" class="ch-admin-pts" value="${pts}"></label>
                            <label>XP <input type="number" min="0" class="ch-admin-xp" value="${xp}"></label>
                        </div>
                        <div class="ch-admin__actions">
                            <button type="button" class="ch-admin__btn ch-admin__btn--approve" data-action="approve">✅ تأیید</button>
                            <button type="button" class="ch-admin__btn ch-admin__btn--reject" data-action="reject">❌ رد</button>
                        </div>
                    </div>
                </article>`;
        }).join('');
    }

    function renderAdminManageList(challenges) {
        const el = document.getElementById('ch-admin-manage-list');
        if (!el) return;
        if (!challenges?.length) {
            el.innerHTML = '<div class="ch-admin__empty"><p>چالشی ثبت نشده</p></div>';
            return;
        }
        el.innerHTML = challenges.map(ch => {
            const kind = ch.kind === 'weekly' ? '📆 هفتگی' : '📅 روزانه';
            const status = ch.is_live
                ? '<span class="ch-manage__live">● فعال</span>'
                : (ch.active ? '<span class="ch-manage__idle">⏸ منقضی</span>' : '<span class="ch-manage__off">⏹ متوقف</span>');
            const qn = faNum(ch.question_count || 0);
            return `
                <article class="ch-manage__card" data-challenge-id="${ch.id}">
                    <div class="ch-manage__main">
                        <div class="ch-manage__title">${escapeHtml(ch.title || '')}</div>
                        <div class="ch-manage__meta">${kind} · #${faNum(ch.id)} · ${qn} سوال · ${status}</div>
                    </div>
                    <div class="ch-manage__actions">
                        ${ch.is_live ? `<button type="button" class="ch-manage__btn" data-manage="edit">✏️ ویرایش</button>` : ''}
                        ${ch.active ? `<button type="button" class="ch-manage__btn ch-manage__btn--warn" data-manage="stop">⏹ پایان</button>` : ''}
                        <button type="button" class="ch-manage__btn ch-manage__btn--danger" data-manage="delete">🗑 حذف</button>
                    </div>
                </article>`;
        }).join('');
    }

    function renderAdminUsersList(users, globalChatEnabled) {
        const el = document.getElementById('ch-admin-users-list');
        if (!el) return;
        const globalBadge = globalChatEnabled
            ? '<span class="ch-users__global-status ch-users__global-status--on">چت سراسری: فعال</span>'
            : '<span class="ch-users__global-status ch-users__global-status--off">چت سراسری: غیرفعال</span>';
        /* راند ۱۷: کارت تنظیمات هوش مصنوعی — فقط کلید API قابل تغییر است؛
           پایه و مدل ثابت‌اند و تغییر کلید بلافاصله برای همهٔ کاربران اعمال می‌شود */
        const aiCard = `
            <div class="ch-ai-card" id="ch-ai-card">
                <div class="ch-ai-card__head">
                    <span class="ch-ai-card__title">🤖 هوش مصنوعی — RunInfra</span>
                    <span class="ch-ai-card__badge" id="ch-ai-badge">…</span>
                </div>
                <div class="ch-ai-card__grid">
                    <div class="ch-ai-card__field">
                        <label>کلید API (فعلی)</label>
                        <div class="ch-ai-card__key" id="ch-ai-key-current">—</div>
                    </div>
                    <div class="ch-ai-card__field">
                        <label>پایه (ثابت)</label>
                        <div class="ch-ai-card__fixed" id="ch-ai-base">—</div>
                    </div>
                    <div class="ch-ai-card__field">
                        <label>مدل (ثابت)</label>
                        <div class="ch-ai-card__fixed" id="ch-ai-model">—</div>
                    </div>
                    <div class="ch-ai-card__field ch-ai-card__field--wide">
                        <label>کلید جدید (برای همهٔ کاربران)</label>
                        <div class="ch-ai-card__inputrow">
                            <input type="password" id="ch-ai-key-input" placeholder="کلید API جدید را وارد کنید…" autocomplete="off">
                            <button type="button" class="ch-ai-card__eye" id="ch-ai-key-eye" title="نمایش/مخفی">👁</button>
                            <button type="button" class="ch-ai-card__save" id="ch-ai-key-save">💾 ذخیره برای همه</button>
                            <button type="button" class="ch-ai-card__reset" id="ch-ai-key-reset">↩ بازگشت به پیش‌فرض</button>
                        </div>
                        <p class="ch-ai-card__note">کلید قبل از ذخیره به‌صورت زنده تست می‌شود؛ بعد از ذخیره، همهٔ کاربران بلافاصله از کلید جدید استفاده می‌کنند. هیچ چیز دیگری (پایه، مدل و…) تغییر نمی‌کند.</p>
                    </div>
                </div>
            </div>`;
        const syncToolbar = `
            <div class="ch-users__sync-panel">
                <div class="ch-users__sync-info">
                    ${globalBadge}
                    <span>کاربران: ${faNum(users.length)}</span>
                </div>
                <div class="ch-users__sync-actions">
                    <button type="button" class="ch-users__btn" data-global-action="chat_on">✅ چت همه</button>
                    <button type="button" class="ch-users__btn ch-users__btn--warn" data-global-action="chat_off">🚫 قطع چت همه</button>
                </div>
            </div>`;
        if (!users?.length) {
            el.innerHTML = aiCard + syncToolbar + '<div class="ch-admin__empty"><p>کاربری یافت نشد.</p></div>';
            bindAdminAiCard();
            return;
        }
        el.innerHTML = aiCard + syncToolbar + users.map(u => {
            const isAdmin = String(u.username || '').toLowerCase() === 'admin';
            const flags = [];
            if (u.access_blocked) flags.push('<span class="ch-users__flag ch-users__flag--block">🚫 اپ</span>');
            else if (u.chat_blocked) flags.push('<span class="ch-users__flag ch-users__flag--chat">🚫 چت</span>');
            const usage = u.chat_usage || {};
            const imgUsage = u.image_usage || {};
            const bonus = u.limit_bonus || {};
            const usageLine = usage.unlimited
                ? 'چت: ∞'
                : `۳س: ${faNum(usage.window_remaining ?? 0)}/${faNum(usage.window_max ?? 30)} · روز: ${faNum(usage.daily_remaining ?? 0)}/${faNum(usage.daily_max ?? 100)}`;
            const imgLine = imgUsage.unlimited
                ? ''
                : ` · تصویر: ${faNum(imgUsage.image_daily_remaining ?? 0)}/${faNum(imgUsage.image_daily_max ?? 5)}`;
            const bonusLine = (bonus.window || bonus.daily || bonus.image)
                ? `<div class="ch-users__meta ch-users__meta--bonus">bonus: +${faNum(bonus.window || 0)} سه‌س · +${faNum(bonus.daily || 0)} روز · +${faNum(bonus.image || 0)} تصویر</div>`
                : '';
            const atLimit = !usage.unlimited && (
                (usage.window_remaining ?? 1) === 0 || (usage.daily_remaining ?? 1) === 0
            );
            const limitBadge = atLimit ? '<span class="ch-users__flag ch-users__flag--limit">⚠️ سقف</span>' : '';
            return `
                <article class="ch-users__card${atLimit ? ' ch-users__card--limit' : ''}" data-user-id="${u.id}">
                    <div class="ch-users__main">
                        <div class="ch-users__name">${escapeHtml(u.fullname || u.username)} ${flags.join('')} ${limitBadge}</div>
                        <div class="ch-users__meta">ID ${faNum(u.id)} · @${escapeHtml(u.username)} · پایه ${escapeHtml(u.grade || '—')} · XP ${faNum(u.xp || 0)} · چالش ${faNum(u.challenge_points || 0)}</div>
                        <div class="ch-users__meta">${usageLine}${imgLine} · ${escapeHtml(u.last_os || '—')} · ${escapeHtml(u.last_ip || '—')}</div>
                        ${bonusLine}
                    </div>
                    ${isAdmin ? '<span class="ch-users__admin-badge">ادمین</span>' :
                    `<div class="ch-users__actions">
                        <button type="button" class="ch-users__btn ch-users__btn--accent" data-user-action="limit_window_10" data-target="${u.id}">➕ +۱۰ سه‌س</button>
                        <button type="button" class="ch-users__btn ch-users__btn--accent" data-user-action="limit_daily_20" data-target="${u.id}">➕ +۲۰ روز</button>
                        <button type="button" class="ch-users__btn ch-users__btn--accent" data-user-action="limit_image_3" data-target="${u.id}">➕ +۳ تصویر</button>
                        <button type="button" class="ch-users__btn" data-user-action="chat_block" data-target="${u.id}">🚫 قطع چت</button>
                        <button type="button" class="ch-users__btn" data-user-action="chat_unblock" data-target="${u.id}">✅ وصل چت</button>
                        <button type="button" class="ch-users__btn ch-users__btn--warn" data-user-action="block" data-target="${u.id}">⛔ قطع اپ</button>
                        <button type="button" class="ch-users__btn" data-user-action="unblock" data-target="${u.id}">🔓 آزاد</button>
                        <button type="button" class="ch-users__btn ch-users__btn--danger" data-user-action="delete" data-target="${u.id}">🗑 حذف</button>
                    </div>`}
                </article>`;
        }).join('');
        bindAdminAiCard();
    }

    /* ── راند ۱۷: تنظیمات هوش مصنوعی در پنل ادمین ──
       فقط کلید API قابل تغییر است؛ پایه و مدل ثابت‌اند. کلید جدید قبل از
       ذخیره سمت سرور زنده تست می‌شود و سپس برای «همهٔ کاربران» اعمال می‌شود. */
    function bindAdminAiCard() {
        const eye = document.getElementById('ch-ai-key-eye');
        if (eye) {
            eye.onclick = () => {
                const inp = document.getElementById('ch-ai-key-input');
                if (inp) inp.type = inp.type === 'password' ? 'text' : 'password';
            };
        }
        const saveBtn = document.getElementById('ch-ai-key-save');
        if (saveBtn) {
            saveBtn.onclick = async () => {
                const inp = document.getElementById('ch-ai-key-input');
                const key = (inp?.value || '').trim();
                if (!key) {
                    if (typeof showAppAlert === 'function') showAppAlert('اول کلید جدید را وارد کنید.', 'کلید API', 'warning');
                    return;
                }
                saveBtn.disabled = true;
                saveBtn.textContent = '⏳ در حال تست و ذخیره…';
                try {
                    const userId = getUserId();
                    const res = await fetch('/api/admin/ai-config', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ user_id: userId, action: 'set', api_key: key }),
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok || !data.success) throw new Error(data.error || 'ذخیرهٔ کلید ناموفق بود');
                    if (inp) inp.value = '';
                    if (typeof showAppAlert === 'function') showAppAlert(data.message || 'کلید برای همهٔ کاربران اعمال شد ✅', 'هوش مصنوعی', 'success');
                    await loadAdminAiConfig();
                } catch (err) {
                    if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
                } finally {
                    saveBtn.disabled = false;
                    saveBtn.textContent = '💾 ذخیره برای همه';
                }
            };
        }
        const resetBtn = document.getElementById('ch-ai-key-reset');
        if (resetBtn) {
            resetBtn.onclick = async () => {
                resetBtn.disabled = true;
                try {
                    const userId = getUserId();
                    const res = await fetch('/api/admin/ai-config', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ user_id: userId, action: 'reset' }),
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok || !data.success) throw new Error(data.error || 'عملیات ناموفق بود');
                    if (typeof showAppAlert === 'function') showAppAlert(data.message || 'به کلید پیش‌فرض برگشت.', 'هوش مصنوعی', 'success');
                    await loadAdminAiConfig();
                } catch (err) {
                    if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
                } finally {
                    resetBtn.disabled = false;
                }
            };
        }
    }

    async function loadAdminAiConfig() {
        const userId = getUserId();
        if (!userId || !isAdminUser()) return;
        const badge = document.getElementById('ch-ai-badge');
        const keyEl = document.getElementById('ch-ai-key-current');
        const baseEl = document.getElementById('ch-ai-base');
        const modelEl = document.getElementById('ch-ai-model');
        try {
            const res = await fetch(`/api/admin/ai-config?user_id=${userId}`, { cache: 'no-store' });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) throw new Error(data.error || 'خطا در تنظیمات AI');
            if (badge) {
                if (data.has_custom_key) {
                    badge.textContent = 'کلیدِ اختصاصی فعال';
                    badge.className = 'ch-ai-card__badge ch-ai-card__badge--custom';
                } else {
                    badge.textContent = data.key_source === 'env' ? 'کلید از محیط سرور' : 'کلیدِ پیش‌فرضِ برنامه';
                    badge.className = 'ch-ai-card__badge ch-ai-card__badge--default';
                }
            }
            if (keyEl) keyEl.textContent = data.masked_key || '—';
            if (baseEl) baseEl.textContent = data.api_base || '—';
            if (modelEl) modelEl.textContent = data.model || '—';
        } catch (err) {
            if (badge) {
                badge.textContent = 'خطا در بارگذاری';
                badge.className = 'ch-ai-card__badge ch-ai-card__badge--default';
            }
        }
    }

    // ---------- admin actions ----------
    async function adminUserAction(action, target) {
        const userId = getUserId();
        const body = { user_id: userId, action };
        if (!['chat_on', 'chat_off'].includes(action)) {
            body.target = String(target);
        }
        const res = await fetch('/api/admin/users/action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.error || data.message || 'عملیات ناموفق بود');
        return data;
    }

    async function adminChallengeAction(action, challengeId, kind) {
        const userId = getUserId();
        const body = { user_id: userId };
        if (action === 'delete') body.challenge_id = challengeId;
        else if (action === 'stop') {
            if (challengeId) body.challenge_id = challengeId;
            else if (kind) body.kind = kind;
        }
        const url = action === 'delete'
            ? '/api/challenges/admin/delete'
            : '/api/challenges/admin/deactivate';
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.error || data.message || 'عملیات ناموفق بود');
        return data;
    }

    async function reviewSubmission(submissionId, action, cardEl) {
        const userId = getUserId();
        if (!userId) return;
        const ptsInput = cardEl?.querySelector('.ch-admin-pts');
        const xpInput = cardEl?.querySelector('.ch-admin-xp');
        const body = { user_id: userId, submission_id: submissionId, action };
        if (action === 'approve') {
            body.points = parseInt(ptsInput?.value || '0', 10);
            body.xp = parseInt(xpInput?.value || '0', 10);
        }
        const buttons = cardEl?.querySelectorAll('.ch-admin__btn');
        buttons?.forEach(b => { b.disabled = true; });
        const res = await fetch('/api/challenges/admin/review', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.error || data.message || 'عملیات ناموفق بود');
        return data;
    }

    async function adminCreateChallenge(form) {
        const userId = getUserId();
        const kind = form.querySelector('[name="kind"]')?.value || 'daily';
        const levels = await collectLevelsWithImagesFromForm();
        if (!levels.length) throw new Error('حداقل یک سوال در یکی از سطح‌ها لازم است.');
        const payload = { user_id: userId, kind, levels };
        const res = await fetch('/api/challenges/create', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.error || 'ساخت چالش ناموفق بود');
        return data;
    }

    async function adminUpdateChallenge(form) {
        const userId = getUserId();
        const challengeId = editingChallengeId || parseInt(form.querySelector('[name="edit_id"]')?.value || '0', 10);
        if (!challengeId) throw new Error('چالش برای ویرایش انتخاب نشده.');
        const levels = await collectLevelsWithImagesFromForm();
        if (!levels.length) throw new Error('حداقل یک سوال در یکی از سطح‌ها لازم است.');
        const payload = { user_id: userId, challenge_id: challengeId, levels };
        const res = await fetch('/api/challenges/admin/update', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.error || 'ویرایش چالش ناموفق بود');
        return data;
    }

    // ---------- user submission ----------
    async function submitChallengeAnswer(challengeId, answer, answerImage, answers, answerImages) {
        const userId = getUserId();
        if (!userId) return;
        const body = { user_id: userId, challenge_id: challengeId, answer: answer || '' };
        if (answerImage) body.answer_image = answerImage;
        if (answers && Object.keys(answers).length) body.answers = answers;
        if (answerImages && Object.keys(answerImages).length) body.answer_images = answerImages;
        const res = await fetch('/api/challenges/submit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.error || 'ارسال ناموفق بود');
        return data;
    }

    // ---------- loading functions ----------
    let lastAdminOverview = null;

    async function loadAdminPending() {
        if (!isAdminUser()) return;
        try {
            const overview = await fetchAdminOverview();
            if (!overview) return;
            renderAdminStats(overview);
            renderAdminPending(overview.pending || []);
        } catch (err) {
            const el = document.getElementById('ch-admin-pending-list');
            if (el) el.innerHTML = `<p class="ch-admin__empty">${escapeHtml(err.message)}</p>`;
        }
    }

    async function loadAdminManage() {
        if (!isAdminUser()) return;
        try {
            const overview = await fetchAdminOverview();
            if (!overview) return;
            renderAdminStats(overview);
            renderAdminManageList(overview.challenges || []);
        } catch (err) {
            const el = document.getElementById('ch-admin-manage-list');
            if (el) el.innerHTML = `<p class="ch-admin__empty">${escapeHtml(err.message)}</p>`;
        }
    }

    async function loadAdminUsers() {
        if (!isAdminUser()) return;
        try {
            const data = await fetchAdminUsers();
            if (!data) return;
            renderAdminUsersList(
                data.users || [],
                data.global_chat_enabled !== false
            );
            loadAdminAiConfig(); /* راند ۱۷: بعد از ساختِ DOM کارت تنظیمات */
        } catch (err) {
            const el = document.getElementById('ch-admin-users-list');
            if (el) el.innerHTML = `<p class="ch-admin__empty">${escapeHtml(err.message)}</p>`;
        }
    }

    // ---------- FIX: detect dirty form ----------
    function isChallengeFormDirty() {
        const cards = document.getElementById('challenge-cards');
        if (!cards) return false;
        const inputs = cards.querySelectorAll('input, textarea');
        for (const el of inputs) {
            if (el.type === 'file') {
                if (el.files && el.files.length > 0) return true;
            } else {
                if (el.value && el.value.trim() !== '') return true;
            }
        }
        return false;
    }

    async function loadChallengesPage() {
        const userId = getUserId();
        const guestBlock = document.getElementById('challenges-guest-block');
        const content = document.getElementById('challenges-content');
        const guest = !userId;
        if (guestBlock) guestBlock.hidden = !guest;
        if (content) content.hidden = guest;
        if (guest) return;

        if (!isOnlineFeature()) {
            const cards = document.getElementById('challenge-cards');
            const lbEl = document.getElementById('challenge-leaderboard-full');
            const offlineMsg = '<p class="ch-admin__empty">📡 اتصال اینترنت برقرار نیست. چالش و لیدربورد پس از اتصال مجدد فعال می‌شوند.</p>';
            if (cards) cards.innerHTML = offlineMsg;
            if (lbEl) lbEl.innerHTML = offlineMsg;
            return;
        }

        /* راند ۲۲: پنل ادمین چالش به «پنل مدیریت» منتقل شد — اینجا فقط کاربر */
        stopAdminPolling();

        try {
            const [lb, chRes] = await Promise.all([
                fetchLeaderboard(20),
                fetch(`/api/challenges/active?user_id=${userId}`, { cache: 'no-store' }).then(r => r.json()),
            ]);
            renderFullLeaderboard(lb);

            const cards = document.getElementById('challenge-cards');
            if (cards && chRes.success) {
                // ----- FIX: skip re-render if user is filling a form -----
                if (!isChallengeFormDirty()) {
                    const active = chRes.challenges || {};
                    const subs = chRes.my_submissions || {};
                    cards.innerHTML =
                        renderChallengeCard('daily', active.daily, subs[active.daily?.id]) +
                        renderChallengeCard('weekly', active.weekly, subs[active.weekly?.id]);
                    bindChallengeImagePreviews();
                }
                // else: keep existing DOM to preserve user input
            }
        } catch (err) {
            if (typeof showAppAlert === 'function') {
                showAppAlert(err.message || 'بارگذاری چالش ناموفق بود', 'خطا', 'error');
            }
        }
    }

    // ---------- polling ----------
    function startAdminPolling() {
        if (adminPollTimer || !isAdminUser()) return;
        adminPollTimer = setInterval(() => {
            if (document.hidden) return;
            if (adminActiveTab === 'review') loadAdminPending();
            else if (adminActiveTab === 'manage') loadAdminManage();
            else if (adminActiveTab === 'users') loadAdminUsers();
            else fetchAdminOverview().then(o => o && renderAdminStats(o)).catch(() => {});
        }, 30000);
    }

    function stopAdminPolling() {
        if (adminPollTimer) {
            clearInterval(adminPollTimer);
            adminPollTimer = null;
        }
    }

    function startLeaderboardPolling() {
        if (pollTimer) return;
        refreshSidebarLeaderboard();
        pollTimer = setInterval(() => {
            if (document.hidden) return;
            refreshSidebarLeaderboard();
        }, 60000);
    }

    async function refreshSidebarLeaderboard() {
        if (typeof isGuestUser === 'function' && isGuestUser()) {
            const el = document.getElementById('sidebar-leaderboard');
            if (el) {
                el.innerHTML = `
                    <div class="sidebar-lb__head">🏆 لیدربورد</div>
                    <p class="sidebar-lb__empty">برای مشاهده وارد شوید</p>`;
            }
            return;
        }
        if (!isOnlineFeature()) {
            const el = document.getElementById('sidebar-leaderboard');
            if (el) {
                el.innerHTML = `
                    <div class="sidebar-lb__head">🏆 لیدربورد</div>
                    <p class="sidebar-lb__empty">📡 برای لیدربورد آنلاین اینترنت لازم است</p>`;
            }
            return;
        }
        try {
            const data = await fetchLeaderboard(8);
            renderSidebarLeaderboard(data);
        } catch {
            /* keep previous */
        }
    }

    // ---------- admin UI control ----------
    function switchAdminTab(tab) {
        adminActiveTab = tab;
        document.querySelectorAll('.ch-admin__tab').forEach(btn => {
            btn.classList.toggle('ch-admin__tab--active', btn.dataset.tab === tab);
        });
        document.querySelectorAll('.ch-admin__pane').forEach(pane => {
            const active = pane.dataset.pane === tab;
            pane.classList.toggle('ch-admin__pane--active', active);
            pane.hidden = !active;
        });
        if (tab === 'review') loadAdminPending();
        if (tab === 'manage') loadAdminManage();
        if (tab === 'users') loadAdminUsers();
    }

    function setEditMode(ch) {
        editingChallengeId = ch?.id || null;
        const editInput = document.getElementById('ch-edit-id');
        const kindSelect = document.getElementById('ch-kind-select');
        const submitBtn = document.getElementById('ch-admin-submit-btn');
        const cancelBtn = document.getElementById('ch-cancel-edit');
        if (editInput) editInput.value = ch ? String(ch.id) : '';
        if (kindSelect) {
            kindSelect.disabled = !!ch;
            if (ch?.kind) kindSelect.value = ch.kind;
        }
        if (submitBtn) {
            submitBtn.textContent = ch ? '💾 ذخیره تغییرات' : '🚀 انتشار چالش';
        }
        if (cancelBtn) cancelBtn.hidden = !ch;
        if (ch?.levels?.length) {
            initAdminLevelsGrid(ch.levels);
        } else if (!ch) {
            initAdminLevelsGrid();
        }
    }

    function cancelEditChallenge() {
        const form = document.getElementById('challenge-admin-form');
        form?.reset();
        setEditMode(null);
        initAdminLevelsGrid();
    }

    function startEditChallenge(ch) {
        if (!ch?.id) return;
        switchAdminTab('create');
        setEditMode(ch);
    }

    function bindChallengeImagePreviews() {
        document.querySelectorAll('.challenge-form').forEach(form => {
            const preview = form.querySelector('.challenge-form__preview');
            bindUploadZones(form, preview);
        });
    }

    // ---------- event binding ----------
    function bindChallengeEvents() {
        const root = document.getElementById('challenges-section');
        if (!root || root.dataset.bound === '1') return;
        root.dataset.bound = '1';

        initAdminLevelsGrid();
        bindUploadZones(document.getElementById('ch-levels-grid'));

        const aiLevelSel = root.querySelector('[name="ai_level"]');
        const aiLevelWrap = root.querySelector('.ch-ai-level-picker');
        const syncAiLevelPicker = () => {
            if (aiLevelWrap && aiLevelSel) aiLevelWrap.dataset.level = aiLevelSel.value;
        };
        syncAiLevelPicker();
        aiLevelSel?.addEventListener('change', syncAiLevelPicker);

        document.getElementById('ch-kind-select')?.addEventListener('change', () => {
            if (lastAdminOverview) renderAdminStats(lastAdminOverview);
        });

        document.getElementById('ch-levels-grid')?.addEventListener('click', e => {
            const addBtn = e.target.closest('[data-level-add]');
            if (addBtn) {
                const lid = addBtn.dataset.levelAdd;
                const panel = document.querySelector(`.ch-level[data-level-id="${lid}"]`);
                const list = panel?.querySelector('.ch-level__questions');
                const n = (list?.querySelectorAll('.ch-level__q-row').length || 0) + 1;
                list?.insertAdjacentHTML('beforeend', levelQuestionRowHtml(lid, '', n));
                return;
            }
            const rm = e.target.closest('.ch-level__q-remove');
            if (rm) {
                const row = rm.closest('.ch-level__q-row');
                const panel = rm.closest('.ch-level');
                row?.remove();
                const list = panel?.querySelector('.ch-level__questions');
                if (list && !list.querySelector('.ch-level__q-row')) {
                    list.innerHTML = levelQuestionRowHtml(panel.dataset.levelId, '', 1);
                } else {
                    renumberLevelQuestions(panel);
                }
            }
        });

        document.getElementById('ch-ai-generate')?.addEventListener('click', async () => {
            try {
                await generateQuestionsWithAi();
            } catch (err) {
                if (typeof showAppAlert === 'function') showAppAlert(err.message, 'AI', 'error');
            }
        });

        document.getElementById('ch-cancel-edit')?.addEventListener('click', cancelEditChallenge);

        document.getElementById('ch-manage-refresh')?.addEventListener('click', () => loadAdminManage());

        document.getElementById('ch-users-refresh')?.addEventListener('click', () => loadAdminUsers());

        document.getElementById('ch-admin-users-list')?.addEventListener('click', async e => {
            const globalBtn = e.target.closest('[data-global-action]');
            if (globalBtn) {
                const action = globalBtn.dataset.globalAction;
                try {
                    const data = await adminUserAction(action);
                    if (typeof showAppAlert === 'function') showAppAlert(data.message || 'انجام شد', 'ادمین', 'success');
                    await loadAdminUsers();
                } catch (err) {
                    if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
                }
                return;
            }
            const btn = e.target.closest('[data-user-action]');
            if (!btn) return;
            const action = btn.dataset.userAction;
            const target = btn.dataset.target;
            if (action === 'delete') {
                const confirmed = typeof showAppConfirm === 'function'
                    ? await showAppConfirm(`کاربر ID${target} برای همیشه حذف شود؟`, 'حذف کاربر')
                    : false;
                if (!confirmed) return;
            }
            try {
                const data = await adminUserAction(action, target);
                if (typeof showAppAlert === 'function') showAppAlert(data.message || 'انجام شد', 'ادمین', 'success');
                await loadAdminUsers();
            } catch (err) {
                if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
            }
        });

        document.getElementById('ch-admin-manage-list')?.addEventListener('click', async e => {
            const btn = e.target.closest('[data-manage]');
            if (!btn) return;
            const card = btn.closest('.ch-manage__card');
            const cid = parseInt(card?.dataset.challengeId, 10);
            if (!cid) return;
            const action = btn.dataset.manage;
            try {
                if (action === 'edit') {
                    const overview = await fetchAdminOverview();
                    const ch = (overview?.challenges || []).find(c => c.id === cid);
                    if (!ch) throw new Error('چالش یافت نشد.');
                    startEditChallenge(ch);
                    return;
                }
                if (action === 'stop') {
                    const confirmed = typeof showAppConfirm === 'function'
                        ? await showAppConfirm('این چالش متوقف شود؟', 'پایان چالش')
                        : false;
                    if (!confirmed) return;
                    const data = await adminChallengeAction('stop', cid);
                    if (typeof showAppAlert === 'function') showAppAlert(data.message || 'متوقف شد', 'ادمین', 'success');
                }
                if (action === 'delete') {
                    const confirmed = typeof showAppConfirm === 'function'
                        ? await showAppConfirm('چالش و پاسخ‌هایش برای همیشه حذف شوند؟', 'حذف چالش')
                        : false;
                    if (!confirmed) return;
                    const data = await adminChallengeAction('delete', cid);
                    if (typeof showAppAlert === 'function') showAppAlert(data.message || 'حذف شد', 'ادمین', 'success');
                }
                await loadChallengesPage();
                await loadAdminManage();
            } catch (err) {
                if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
            }
        });

        document.getElementById('challenge-lb-refresh')?.addEventListener('click', async () => {
            try {
                const lb = await fetchLeaderboard(20);
                renderFullLeaderboard(lb);
                await refreshSidebarLeaderboard();
            } catch (err) {
                if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
            }
        });

        document.querySelectorAll('.ch-admin__tab').forEach(btn => {
            btn.addEventListener('click', () => switchAdminTab(btn.dataset.tab));
        });

        const refreshBtn = document.getElementById('ch-admin-refresh');
        if (refreshBtn) {
            refreshBtn.addEventListener('click', () => loadAdminPending());
        }

        root.addEventListener('click', async e => {
            /* راند ۳۹: بازخورد هوشمند چالش — رد‌شده/در انتظار */
            const aiFbBtn = e.target.closest('.challenge-ai-feedback-btn');
            if (aiFbBtn) {
                const out = aiFbBtn.parentElement?.querySelector('.challenge-ai-feedback-out');
                if (out && window.AIEverywhere) {
                    aiFbBtn.disabled = true;
                    await window.AIEverywhere.mountChallengeFeedback(out, {
                        title: aiFbBtn.dataset.chTitle || '',
                        question_text: aiFbBtn.dataset.chQuestion || '',
                        my_answer: aiFbBtn.dataset.myAnswer || '',
                        status: aiFbBtn.dataset.subStatus || 'pending',
                    });
                    aiFbBtn.disabled = false;
                }
                return;
            }
            const btn = e.target.closest('.ch-admin__btn[data-action]');
            if (!btn) return;
            const card = btn.closest('.ch-admin__card');
            const sid = parseInt(card?.dataset.submissionId, 10);
            if (!sid) return;
            const action = btn.dataset.action;
            try {
                const data = await reviewSubmission(sid, action, card);
                if (typeof showAppAlert === 'function') {
                    showAppAlert(data.message || (action === 'approve' ? 'تأیید شد' : 'رد شد'), 'ادمین', 'success');
                }
                card?.remove();
                await loadAdminPending();
                await refreshSidebarLeaderboard();
                const cards = document.getElementById('challenge-cards');
                if (cards) {
                    const chRes = await fetch(`/api/challenges/active?user_id=${getUserId()}`, { cache: 'no-store' }).then(r => r.json());
                    if (chRes.success) {
                        const active = chRes.challenges || {};
                        const subs = chRes.my_submissions || {};
                        cards.innerHTML =
                            renderChallengeCard('daily', active.daily, subs[active.daily?.id]) +
                            renderChallengeCard('weekly', active.weekly, subs[active.weekly?.id]);
                        bindChallengeImagePreviews();
                    }
                }
            } catch (err) {
                card?.querySelectorAll('.ch-admin__btn').forEach(b => { b.disabled = false; });
                if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
            }
        });

        root.addEventListener('submit', async e => {
            const form = e.target.closest('.challenge-form');
            if (form) {
                e.preventDefault();
                const cid = parseInt(form.dataset.challengeId, 10);
                const hasLevels = form.dataset.hasLevels === '1';
                let answerImage = null;
                let answerImages = null;
                let text = '';
                let answers = null;
                let levels = [];
                if (hasLevels) {
                    try {
                        levels = JSON.parse(decodeURIComponent(form.dataset.levelsJson || '%5B%5D'));
                        answers = collectUserAnswers(form, { levels });
                        answerImages = await collectUserAnswerImages(form, { levels });
                    } catch (err) {
                        if (typeof showAppAlert === 'function') {
                            showAppAlert(err.message || 'خطا در خواندن سوالات.', 'خطا', 'error');
                        }
                        return;
                    }
                } else {
                    text = (form.querySelector('textarea')?.value || '').trim();
                    const imgInput = form.querySelector('[name="answer_image"]');
                    try {
                        const legacyImgs = imgInput ? await readMultiImageInput(imgInput) : [];
                        if (legacyImgs.length) {
                            answerImages = legacyImgs;
                            answerImage = legacyImgs[0];
                        }
                    } catch (err) {
                        if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
                        return;
                    }
                }
                if (!hasLevels && !text && !answerImage) {
                    if (typeof showAppAlert === 'function') {
                        showAppAlert('پاسخ متنی یا عکس الزامی است.', 'چالش', 'warning');
                    }
                    return;
                }
                try {
                    await submitChallengeAnswer(cid, text, answerImage, answers, answerImages);
                    if (typeof showAppAlert === 'function') {
                        showAppAlert('پاسخ ارسال شد. پس از تأیید ادمین امتیاز و XP دریافت می‌کنید.', 'چالش', 'success');
                    }
                    await loadChallengesPage();
                    await refreshSidebarLeaderboard();
                } catch (err) {
                    if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
                }
                return;
            }
            const adminForm = e.target.closest('#challenge-admin-form');
            if (adminForm) {
                e.preventDefault();
                const isEdit = !!(editingChallengeId || adminForm.querySelector('[name="edit_id"]')?.value);
                try {
                    if (isEdit) await adminUpdateChallenge(adminForm);
                    else await adminCreateChallenge(adminForm);
                    cancelEditChallenge();
                    if (typeof showAppAlert === 'function') {
                        showAppAlert(isEdit ? 'چالش به‌روزرسانی شد.' : 'چالش جدید ساخته شد.', 'ادمین', 'success');
                    }
                    await loadChallengesPage();
                    await loadAdminPending();
                    if (adminActiveTab === 'manage') await loadAdminManage();
                } catch (err) {
                    if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
                }
            }
        });
    }

    // ---------- init ----------
    function initLeaderboardSidebar() {
        startLeaderboardPolling();
    }

    /* ════════ راند ۲۲: اتصال رویدادهای پنل ادمین چالش (داخل «پنل مدیریت») ════════ */
    function bindChallengeAdminEvents() {
        const root = document.getElementById('challenge-admin-panel');
        if (!root || root.dataset.bound === '1') return;
        root.dataset.bound = '1';

        initAdminLevelsGrid();
        bindUploadZones(document.getElementById('ch-levels-grid'));

        const aiLevelSel = root.querySelector('[name="ai_level"]');
        const aiLevelWrap = root.querySelector('.ch-ai-level-picker');
        const syncAiLevelPicker = () => {
            if (aiLevelWrap && aiLevelSel) aiLevelWrap.dataset.level = aiLevelSel.value;
        };
        syncAiLevelPicker();
        aiLevelSel?.addEventListener('change', syncAiLevelPicker);

        document.getElementById('ch-kind-select')?.addEventListener('change', () => {
            if (lastAdminOverview) renderAdminStats(lastAdminOverview);
        });

        document.getElementById('ch-levels-grid')?.addEventListener('click', e => {
            const addBtn = e.target.closest('[data-level-add]');
            if (addBtn) {
                const lid = addBtn.dataset.levelAdd;
                const panel = document.querySelector(`.ch-level[data-level-id="${lid}"]`);
                const list = panel?.querySelector('.ch-level__questions');
                const n = (list?.querySelectorAll('.ch-level__q-row').length || 0) + 1;
                list?.insertAdjacentHTML('beforeend', levelQuestionRowHtml(lid, '', n));
                return;
            }
            const rm = e.target.closest('.ch-level__q-remove');
            if (rm) {
                const row = rm.closest('.ch-level__q-row');
                const panel = rm.closest('.ch-level');
                row?.remove();
                const list = panel?.querySelector('.ch-level__questions');
                if (list && !list.querySelector('.ch-level__q-row')) {
                    list.innerHTML = levelQuestionRowHtml(panel.dataset.levelId, '', 1);
                } else {
                    renumberLevelQuestions(panel);
                }
            }
        });

        document.getElementById('ch-ai-generate')?.addEventListener('click', async () => {
            try {
                await generateQuestionsWithAi();
            } catch (err) {
                if (typeof showAppAlert === 'function') showAppAlert(err.message, 'AI', 'error');
            }
        });

        document.getElementById('ch-cancel-edit')?.addEventListener('click', cancelEditChallenge);
        document.getElementById('ch-manage-refresh')?.addEventListener('click', () => loadAdminManage());
        document.getElementById('ch-users-refresh')?.addEventListener('click', () => loadAdminUsers());

        document.getElementById('ch-admin-users-list')?.addEventListener('click', async e => {
            const globalBtn = e.target.closest('[data-global-action]');
            if (globalBtn) {
                const action = globalBtn.dataset.globalAction;
                try {
                    const data = await adminUserAction(action);
                    if (typeof showAppAlert === 'function') showAppAlert(data.message || 'انجام شد', 'ادمین', 'success');
                    await loadAdminUsers();
                } catch (err) {
                    if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
                }
                return;
            }
            const btn = e.target.closest('[data-user-action]');
            if (!btn) return;
            const action = btn.dataset.userAction;
            const target = btn.dataset.target;
            if (action === 'delete') {
                const confirmed = typeof showAppConfirm === 'function'
                    ? await showAppConfirm(`کاربر ID${target} برای همیشه حذف شود؟`, 'حذف کاربر')
                    : false;
                if (!confirmed) return;
            }
            try {
                const data = await adminUserAction(action, target);
                if (typeof showAppAlert === 'function') showAppAlert(data.message || 'انجام شد', 'ادمین', 'success');
                await loadAdminUsers();
            } catch (err) {
                if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
            }
        });

        document.getElementById('ch-admin-manage-list')?.addEventListener('click', async e => {
            const btn = e.target.closest('[data-manage]');
            if (!btn) return;
            const card = btn.closest('.ch-manage__card');
            const cid = parseInt(card?.dataset.challengeId, 10);
            if (!cid) return;
            const action = btn.dataset.manage;
            try {
                if (action === 'edit') {
                    const overview = await fetchAdminOverview();
                    const ch = (overview?.challenges || []).find(c => c.id === cid);
                    if (!ch) throw new Error('چالش یافت نشد.');
                    startEditChallenge(ch);
                    return;
                }
                if (action === 'stop') {
                    const confirmed = typeof showAppConfirm === 'function'
                        ? await showAppConfirm('این چالش متوقف شود؟', 'پایان چالش')
                        : false;
                    if (!confirmed) return;
                    const data = await adminChallengeAction('stop', cid);
                    if (typeof showAppAlert === 'function') showAppAlert(data.message || 'متوقف شد', 'ادمین', 'success');
                }
                if (action === 'delete') {
                    const confirmed = typeof showAppConfirm === 'function'
                        ? await showAppConfirm('چالش و پاسخ‌هایش برای همیشه حذف شوند؟', 'حذف چالش')
                        : false;
                    if (!confirmed) return;
                    const data = await adminChallengeAction('delete', cid);
                    if (typeof showAppAlert === 'function') showAppAlert(data.message || 'حذف شد', 'ادمین', 'success');
                }
                await loadAdminManage();
            } catch (err) {
                if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
            }
        });

        root.querySelectorAll('.ch-admin__tab').forEach(btn => {
            btn.addEventListener('click', () => switchAdminTab(btn.dataset.tab));
        });

        document.getElementById('ch-admin-refresh')?.addEventListener('click', () => loadAdminPending());

        root.addEventListener('click', async e => {
            const btn = e.target.closest('.ch-admin__btn[data-action]');
            if (!btn) return;
            const card = btn.closest('.ch-admin__card');
            const sid = parseInt(card?.dataset.submissionId, 10);
            if (!sid) return;
            const action = btn.dataset.action;
            try {
                const data = await reviewSubmission(sid, action, card);
                if (typeof showAppAlert === 'function') {
                    showAppAlert(data.message || (action === 'approve' ? 'تأیید شد' : 'رد شد'), 'ادمین', 'success');
                }
                card?.remove();
                await loadAdminPending();
                await refreshSidebarLeaderboard();
                const cards = document.getElementById('challenge-cards');
                if (cards) {
                    const chRes = await fetch(`/api/challenges/active?user_id=${getUserId()}`, { cache: 'no-store' }).then(r => r.json());
                    if (chRes.success) {
                        const active = chRes.challenges || {};
                        const subs = chRes.my_submissions || {};
                        cards.innerHTML =
                            renderChallengeCard('daily', active.daily, subs[active.daily?.id]) +
                            renderChallengeCard('weekly', active.weekly, subs[active.weekly?.id]);
                        bindChallengeImagePreviews();
                    }
                }
            } catch (err) {
                card?.querySelectorAll('.ch-admin__btn').forEach(b => { b.disabled = false; });
                if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
            }
        });

        root.addEventListener('submit', async e => {
            const adminForm = e.target.closest('#challenge-admin-form');
            if (!adminForm) return;
            e.preventDefault();
            const isEdit = !!(editingChallengeId || adminForm.querySelector('[name="edit_id"]')?.value);
            try {
                if (isEdit) await adminUpdateChallenge(adminForm);
                else await adminCreateChallenge(adminForm);
                cancelEditChallenge();
                if (typeof showAppAlert === 'function') {
                    showAppAlert(isEdit ? 'چالش به‌روزرسانی شد.' : 'چالش جدید ساخته شد.', 'ادمین', 'success');
                }
                await loadAdminPending();
                if (adminActiveTab === 'manage') await loadAdminManage();
            } catch (err) {
                if (typeof showAppAlert === 'function') showAppAlert(err.message, 'خطا', 'error');
            }
        });
    }

    /* راند ۲۲: پل نصب/برداشتن پنل چالش در تب «چالش‌ها»ی پنل مدیریت */
    window.__challengeAdminMount = async function () {
        stopAdminPolling();
        const panel = document.getElementById('challenge-admin-panel');
        if (!panel) return;
        if (!isAdminUser()) {
            panel.innerHTML = '<p class="ch-admin__empty">🛡️ این بخش فقط برای مدیر سیستم فعال است.</p>';
            return;
        }
        bindChallengeAdminEvents();
        try {
            const overview = await fetchAdminOverview();
            if (overview) renderAdminStats(overview);
        } catch (_) { /* ignore */ }
        switchAdminTab(adminActiveTab || 'create');
        startAdminPolling();
    };
    window.__challengeAdminUnmount = function () {
        stopAdminPolling();
    };

    function initChallengesPanel() {
        bindChallengeEvents();
        loadChallengesPage();
        if (!window._challengesNetworkBound) {
            window._challengesNetworkBound = true;
            window.addEventListener('online', () => loadChallengesPage());
            window.addEventListener('offline', () => loadChallengesPage());
            window.addEventListener('remote-sync-complete', () => {
                loadChallengesPage();
                refreshSidebarLeaderboard();
            });
        }
    }

    // expose public methods
    /* ═══════════ لیگ هفتگی + نشان‌ها (سری ۲) ═══════════ */

    let leagueTimer = null;

    function faCountdown(sec) {
        sec = Math.max(0, Math.floor(sec || 0));
        const d = Math.floor(sec / 86400);
        const h = Math.floor((sec % 86400) / 3600);
        const m = Math.floor((sec % 3600) / 60);
        return faNum(d) + ' روز و ' + faNum(h) + ' ساعت';
    }

    function renderLeague(data) {
        const el = document.getElementById('league-section');
        if (!el) return;
        if (!data || !data.success) {
            el.innerHTML = '';
            return;
        }
        const tier = data.tier || { label: 'برنز', emoji: '🥉' };
        const entries = data.entries || [];
        const me = data.me;
        const myRank = data.my_rank;
        const promoSlots = data.promoSlots || 0;
        const demoSlots = data.demoSlots || 0;
        const zone = data.zone;
        const nxt = data.nextTier;

        const ladder = Array.isArray(data.ladder) && data.ladder.length
            ? data.ladder
            : (window.__LEAGUE_TIERS_LADDER || []).map((label, i) => ({ id: String(i), label, emoji: '', min: 0, color: '' }));
        const zoneNote = zone === 'promo' ? '🎉 تو در منطقه‌ی صعود هستی! همین‌طور ادامه بده.'
            : zone === 'demo' ? '⚠️ مواظب باش! کمی تلاش کن از منطقه‌ی سقوط خارج شوی.'
            : 'این هفته فعال باش تا در لیگ بالا بروی!';

        const ladderHtml = ladder.length ? `
            <div class="league-ladder" role="list" aria-label="پله‌های لیگ">
                ${ladder.map(t => {
                    const isCurrent = tier.id && t.id ? t.id === tier.id : t.label === tier.label;
                    return `
                    <div class="league-ladder__step${isCurrent ? ' is-current' : ''}" style="--tc:${t.color || '#8b8b8b'}" role="listitem">
                        <span class="league-ladder__emoji">${t.emoji || ''}</span>
                        <span class="league-ladder__label">${escapeHtml(t.label || '')}</span>
                        <span class="league-ladder__min">${faNum(t.min || 0)}+</span>
                    </div>`;
                }).join('')}
            </div>` : '';

        let html = `
        <div class="league-hero">
            <div class="league-hero__row">
                <div class="league-emblem">${tier.emoji}</div>
                <div class="league-hero__info">
                    <h3>لیگ ${tier.label}</h3>
                    <p>${zoneNote}</p>
                </div>
                <div class="league-hero__stats">
                    <div class="league-stat"><b>${faNum(me ? me.weekly_xp : 0)}</b><span>XP این هفته</span></div>
                    <div class="league-stat"><b>${myRank ? faNum(myRank) : '—'}</b><span>رتبه‌ی تو</span></div>
                    <div class="league-stat"><b>${faNum(data.total || 0)}</b><span>رقابت‌کننده</span></div>
                </div>
            </div>
            <div class="league-countdown">⏳ ${faCountdown(data.secondsToWeekEnd)} تا پایان هفته</div>
            ${ladderHtml}
        </div>`;

        // سکوی قهرمانی
        const top3 = entries.slice(0, 3);
        if (top3.length) {
            const ordered = [];
            if (top3[1]) ordered.push({ e: top3[1], cls: 'podium__slot--2', block: '۲' });
            if (top3[0]) ordered.push({ e: top3[0], cls: 'podium__slot--1', block: '۱' });
            if (top3[2]) ordered.push({ e: top3[2], cls: 'podium__slot--3', block: '۳' });
            html += `<div class="podium">` + ordered.map(({ e, cls, block }) => `
                <div class="podium__slot ${cls}">
                    <div class="podium__avatar">${escapeHtml(userInitial(e.fullname || e.username))}</div>
                    <span class="podium__name">${escapeHtml(e.fullname || e.username)}</span>
                    <span class="podium__xp">${faNum(e.weekly_xp)} XP</span>
                    <div class="podium__block">${block}</div>
                </div>`).join('') + `</div>`;
        }

        // جدول لیگ
        if (entries.length) {
            const rows = entries.map(e => {
                let chipCls = 'league-rank-chip';
                if (promoSlots && e.rank <= promoSlots) chipCls += ' league-rank-chip--promo';
                else if (demoSlots && e.rank > entries.length - demoSlots) chipCls += ' league-rank-chip--demo';
                const isMe = me && e.user_id === me.user_id;
                const maxWeekly = Math.max(1, entries[0].weekly_xp);
                const pct = Math.round((e.weekly_xp / maxWeekly) * 100);
                return `
                <tr class="ch-lb-league-row${isMe ? ' ch-lb-league-row--me' : ''}${promoSlots && e.rank <= promoSlots ? ' ch-lb-league-row--promo' : ''}${demoSlots && e.rank > entries.length - demoSlots ? ' ch-lb-league-row--demo' : ''}">
                    <td data-label="رتبه"><span class="${chipCls}">${e.rank <= 3 ? medal(e.rank) : faNum(e.rank)}</span></td>
                    <td data-label="کاربر"><strong>${escapeHtml(e.fullname || e.username)}</strong>${isMe ? ' <span class="challenge-lb-badge">تو</span>' : ''}</td>
                    <td data-label="پایه"><span class="challenge-lb-badge">${escapeHtml(String(e.grade || '—'))}</span></td>
                    <td data-label="XP هفته">
                        <span class="league-weekly-bar">
                            <b>${faNum(e.weekly_xp)}</b>
                            <span class="league-weekly-bar__track"><span class="league-weekly-bar__fill" style="width:${pct}%"></span></span>
                        </span>
                    </td>
                </tr>`;
            }).join('');

            html += `
            <div class="challenge-lb-block">
                <div class="challenge-lb-head">
                    <h3>⚔️ رقابت این هفته</h3>
                    <span class="challenge-lb-meta">${faNum(entries.length)} نفر فعال</span>
                </div>
                <div class="zone-label zone-label--promo">🚀 منطقه‌ی صعود (${promoSlots ? faNum(promoSlots) + ' نفر اول' : 'فعال‌ترین‌ها'})</div>
                <div class="challenge-lb-wrap">
                    <table class="challenge-lb-table">
                        <thead><tr><th>رتبه</th><th>کاربر</th><th>پایه</th><th>XP هفته</th></tr></thead>
                        <tbody>${rows}</tbody>
                    </table>
                </div>
                ${demoSlots ? '<div class="zone-label zone-label--demo">🪂 منطقه‌ی سقوط — ' + faNum(demoSlots) + ' نفر آخر</div>' : ''}
            </div>`;
        } else {
            html += `
            <div class="challenge-lb-block">
                <p class="challenge-lb-empty">🌱 هفته تازه شروع شده! اولین کسی باش که XP جمع می‌کند — یک درس کامل کن.</p>
            </div>`;
        }

        el.innerHTML = html;
    }

    async function loadLeague(userId) {
        try {
            const r = await fetch(`/api/challenges/league?user_id=${userId}`, { cache: 'no-store' });
            const j = await r.json();
            renderLeague(j);
        } catch (e) {
            const el = document.getElementById('league-section');
            if (el) el.innerHTML = '';
        }
    }

    function renderAchievements(summary, lbData) {
        const el = document.getElementById('achievements-section');
        if (!el) return;
        const s = summary || {};
        const streak = (s.streak && s.streak.count) || 0;
        const gems = s.gems || 0;
        const level = (s.level && s.level.level) || 1;
        const xp = (s.level && s.level.xp) || 0;
        const mastery = s.skillsMastered || s.skills_mastered || 0;
        const lessonsDone = Object.keys((s.progress) || {}).length || 0;
        const chPts = lbData && lbData.entries && lbData.entries.find
            ? (function () { const uid = getUserId(); const me = lbData.entries.find(x => String(x.user_id) === String(uid)); return me ? (me.challenge_points || 0) : 0; })()
            : 0;

        const defs = [
            { icon: '🌱', title: 'اولین قدم', desc: 'اولین درس را کامل کن', cur: Math.min(1, lessonsDone), goal: 1 },
            { icon: '🔥', title: 'شعله‌ور', desc: 'استریک ۳ روزه', cur: Math.min(streak, 3), goal: 3 },
            { icon: '🌋', title: 'آتشفشان', desc: 'استریک ۷ روزه', cur: Math.min(streak, 7), goal: 7 },
            { icon: '🚀', title: 'تازه‌کار حرفه‌ای', desc: 'رسیدن به سطح ۳', cur: Math.min(level, 3), goal: 3 },
            { icon: '🎖️', title: 'ریاضی‌دان کوچک', desc: 'رسیدن به سطح ۵', cur: Math.min(level, 5), goal: 5 },
            { icon: '💎', title: 'کلکسیونر', desc: 'جمع‌آوری ۵۰ الماس', cur: Math.min(gems, 50), goal: 50 },
            { icon: '📚', title: 'کتاب‌خوان', desc: '۱۰ درس کامل', cur: Math.min(lessonsDone, 10), goal: 10 },
            { icon: '🏆', title: 'قهرمان چالش', desc: '۵۰ امتیاز چالش', cur: Math.min(chPts, 50), goal: 50 },
            { icon: '⭐', title: 'ستاره‌ی XP', desc: 'جمع ۱۰۰۰ XP', cur: Math.min(xp, 1000), goal: 1000 },
        ];

        el.innerHTML = `
        <div class="challenge-lb-block">
            <div class="challenge-lb-head"><h3>🎖️ نشان‌ها و دستاورد</h3><span class="challenge-lb-meta">${faNum(defs.filter(d => d.cur >= d.goal).length)} از ${faNum(defs.length)}</span></div>
            <div class="ach-grid">
                ${defs.map(d => `
                <div class="ach-card ${d.cur >= d.goal ? 'ach-card--unlocked' : 'ach-card--locked'}">
                    <span class="ach-card__icon">${d.icon}</span>
                    <div class="ach-card__title">${d.title}</div>
                    <div class="ach-card__desc">${d.desc}</div>
                    <div class="ach-card__progress"><i style="width:${Math.round(100 * d.cur / d.goal)}%"></i></div>
                </div>`).join('')}
            </div>
        </div>`;
    }

    async function loadAchievements(userId) {
        let summary = null;
        let lbData = null;
        try {
            const [sr, lr] = await Promise.all([
                fetch(`/api/learn/summary?user_id=${userId}`, { cache: 'no-store' }).then(r => r.json()).catch(() => null),
                fetchLeaderboard(50).catch(() => null),
            ]);
            summary = sr && sr.success ? sr : null;
            lbData = lr;
        } catch (e) { /* best-effort */ }
        renderAchievements(summary, lbData);
    }

    /* ═══════════ انتها: اتصال به صفحه‌ی چالش ═══════════ */

    window.__LEAGUE_TIERS_LADDER = ['برنز', 'نقره', 'طلا', 'پلاتین', 'الماس', 'یاقوت کبود', 'زمرد', 'کهربا', 'استاد', 'استاد اعظم', 'افسانه', 'اسطوره'];

    const _origLoadChallengesPage = loadChallengesPage;
    loadChallengesPage = async function () {
        await _origLoadChallengesPage();
        const userId = getUserId();
        if (!userId || !isOnlineFeature()) return;
        loadLeague(userId);
        loadAchievements(userId);
    };

    window.initLeaderboardSidebar = initLeaderboardSidebar;
    window.initChallengesPanel = initChallengesPanel;
    window.refreshSidebarLeaderboard = refreshSidebarLeaderboard;
    window.loadChallengesPage = loadChallengesPage;
})();